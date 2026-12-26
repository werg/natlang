/**
 * Fast resettable Git-backed workspace sandbox (`GitWorktreeEnvironment`).
 *
 * Clones/copies any source directory into an isolated temporary workspace with a clean baseline
 * commit so `reset()`, `snapshot()`, and `restore()` take milliseconds and provide true
 * counterfactual worlds for causal swaps, retries, and RL rollouts.
 */
import { spawn } from 'node:child_process';
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, relative, resolve, sep } from 'node:path';
import { untrusted, type Untrusted } from '../runtime/surface.js';
import {
  assertWritablePath,
  checkCommandPolicy,
  resolveWorkspacePath,
} from './security.js';
import {
  mergeSecurityPolicy,
  type EnvironmentNatlangService,
  type EnvironmentObservation,
  type EnvironmentVerifierResult,
  type ExecOptions,
  type ResettableEnvironment,
  type SecurityPolicy,
  type WriteFileInput,
} from './types.js';

export type GitWorktreeEnvironmentOptions = {
  id?: string;
  /** Source directory or git repository to copy into an isolated temporary workspace. */
  sourceDir: string;
  /** Optional parent temp directory (defaults to OS tmpdir). */
  tempRoot?: string;
  /** Independent verifier command run outside agent write paths (or in an isolated working env). */
  verifierCommand?: string;
  /** Optional external read-only verifier directory passed as `NATLANG_VERIFIER_DIR` ONLY during `verify()`. */
  verifierDir?: string;
  /** Custom TypeScript verifier callback overriding `verifierCommand`. */
  verifierFn?: (workspaceRoot: string) => Promise<EnvironmentVerifierResult> | EnvironmentVerifierResult;
  security?: Partial<SecurityPolicy>;
};

// 32 GiB virtual address space cap: high enough for Node.js v24 + V8 pointer compression +
// multiple WebAssembly 8 GiB virtual guard regions (undici/llhttp + QuickJS-Wasm sandboxes,
// which reserve virtual space with near-zero RSS), while still making runaway allocations
// (e.g. `dp = [0] * 10**10`) fail cleanly with MemoryError inside the subprocess instead of
// OOM-killing the parent RL cgroup.
const DEFAULT_HOST_CHILD_VMEM_KB = 32 * 1024 * 1024; // 32 GiB per-child virtual memory cap

function hostBoundedBashArgs(command: string): [string, string, string, string] {
  // Enforce a per-child virtual-memory cap so runaway model code (e.g. `dp = [0] * 10**10`)
  // fails cleanly with MemoryError inside the subprocess instead of OOM-killing the parent RL cgroup.
  return [
    '-c',
    `ulimit -v ${DEFAULT_HOST_CHILD_VMEM_KB} 2>/dev/null || true; exec bash -c "$1"`,
    'natlang-exec',
    command,
  ];
}

function runSubprocess(
  command: string,
  args: readonly string[],
  options: { cwd: string; timeoutMs: number; maxOutputBytes: number; env?: NodeJS.ProcessEnv },
): Promise<{ exitCode: number; stdout: string; stderr: string; durationMs: number; timedOut: boolean }> {
  const started = Date.now();
  return new Promise((resolvePromise) => {
    const useProcessGroup = process.platform !== 'win32';
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: useProcessGroup,
    });
    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    let outBytes = 0;
    let errBytes = 0;
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      if (useProcessGroup && typeof child.pid === 'number') {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          child.kill('SIGKILL');
        }
      } else {
        child.kill('SIGKILL');
      }
    }, options.timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      if (outBytes >= options.maxOutputBytes) return;
      const take = chunk.subarray(0, options.maxOutputBytes - outBytes);
      outChunks.push(take);
      outBytes += take.length;
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (errBytes >= options.maxOutputBytes) return;
      const take = chunk.subarray(0, options.maxOutputBytes - errBytes);
      errChunks.push(take);
      errBytes += take.length;
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      resolvePromise({
        exitCode: 127,
        stdout: Buffer.concat(outChunks).toString('utf8'),
        stderr: `${Buffer.concat(errChunks).toString('utf8')}\n${err.message}`.trim(),
        durationMs: Date.now() - started,
        timedOut,
      });
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      resolvePromise({
        exitCode: timedOut ? 124 : (code ?? 1),
        stdout: Buffer.concat(outChunks).toString('utf8'),
        stderr: Buffer.concat(errChunks).toString('utf8'),
        durationMs: Date.now() - started,
        timedOut,
      });
    });
  });
}

/** Git config overrides applied to every host-side git invocation so planted hooks/fsmonitor/filters/attributes can never execute on the host. */
export const HARDENED_GIT_FLAGS: readonly string[] = [
  '-c', 'core.hooksPath=/dev/null',
  '-c', 'core.fsmonitor=false',
  '-c', 'core.sshCommand=/bin/false',
  '-c', 'core.attributesFile=/dev/null',
  '-c', 'core.excludesFile=/dev/null',
  '-c', 'core.alternateRefsCommand=',
  '-c', 'core.editor=false',
  '-c', 'core.askPass=',
  '-c', 'credential.helper=',
  '-c', 'gpg.program=/bin/false',
  '-c', 'protocol.ext.allow=never',
  '-c', 'diff.external=',
  '-c', 'core.pager=cat',
  '-c', 'filter.lfs.smudge=',
  '-c', 'filter.lfs.clean=',
  '-c', 'filter.lfs.process=',
];

const SAFE_MINIMAL_GIT_CONFIG = [
  '[core]',
  '\trepositoryformatversion = 0',
  '\tfilemode = true',
  '\tbare = false',
  '\tlogallrefupdates = true',
  '',
].join('\n');

const ALLOWED_GIT_CORE_BOOL_KEYS = new Set([
  'filemode',
  'bare',
  'logallrefupdates',
  'ignorecase',
  'precomposeunicode',
  'symlinks',
]);

/** Remove any `.git/hooks` directory or symlink inside `workspaceRoot` so planted hooks can never execute on the host. */
export function scrubGitHooks(workspaceRoot: string): void {
  const gitDir = join(workspaceRoot, '.git');
  try {
    const gitStat = lstatSync(gitDir);
    if (gitStat.isSymbolicLink() || !gitStat.isDirectory()) return;
  } catch {
    return;
  }
  const hooksPath = join(gitDir, 'hooks');
  try {
    lstatSync(hooksPath);
    rmSync(hooksPath, { recursive: true, force: true });
  } catch {
    // `.git/hooks` absent.
  }
}

/**
 * Parse a `.git/config` string and retain ONLY a strict safe allowlist of `[core]` settings
 * (`repositoryformatversion = 0` and safe boolean flags). Drops every other section and directive
 * (`[filter ...]`, `[diff ...]`, `[merge ...]`, `[alias ...]`, `[credential ...]`, `[include]`,
 * `[includeIf ...]`, `[extensions]`, `hooksPath`, `fsmonitor`, `sshCommand`, `attributesFile`,
 * `alternateRefsCommand`, `pager`, `editor`, `askPass`, etc.).
 */
export function sanitizeGitConfigContent(raw: string): string {
  const coreValues = new Map<string, string>([
    ['repositoryformatversion', '0'],
    ['filemode', 'true'],
    ['bare', 'false'],
    ['logallrefupdates', 'true'],
  ]);
  let inCoreSection = false;
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith(';')) continue;
    const sectionMatch = /^\[([^\]]+)\]\s*(?:[#;].*)?$/.exec(trimmed);
    if (sectionMatch) {
      inCoreSection = (sectionMatch[1] ?? '').trim().toLowerCase() === 'core';
      continue;
    }
    if (!inCoreSection || trimmed.endsWith('\\')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim().toLowerCase();
    const val = trimmed.slice(eqIdx + 1).replace(/\s*[#;].*$/, '').trim().toLowerCase();
    if (key === 'repositoryformatversion' && val === '0') {
      coreValues.set(key, '0');
    } else if (ALLOWED_GIT_CORE_BOOL_KEYS.has(key) && (val === 'true' || val === 'false')) {
      coreValues.set(key, val);
    }
  }
  const lines = ['[core]'];
  for (const [key, val] of coreValues.entries()) {
    lines.push(`\t${key} = ${val}`);
  }
  lines.push('');
  return lines.join('\n');
}

/**
 * Scrub `.git/hooks`, `.git/info/attributes`, and sanitize `.git/config` inside `workspaceRoot`
 * before ANY host-side `git` invocation on an untrusted workspace.
 *
 * Never follows a symlinked `.git` directory or symlinked `.git/config` file (unlinks symlinked
 * `.git/config` and replaces it with `SAFE_MINIMAL_GIT_CONFIG`). Returns `true` when
 * `workspaceRoot/.git` is a real directory with a sanitized config, or `false` if `.git` is
 * absent or tampered (e.g. symlink or forged gitfile).
 */
export function sanitizeGitConfigForHost(workspaceRoot: string, forceMinimal = false): boolean {
  const gitDir = join(workspaceRoot, '.git');
  let gitStat;
  try {
    gitStat = lstatSync(gitDir);
  } catch {
    return false;
  }
  if (gitStat.isSymbolicLink()) {
    try {
      rmSync(gitDir, { force: true });
    } catch {
      // Best-effort cleanup.
    }
    return false;
  }
  if (!gitStat.isDirectory()) {
    return false;
  }

  scrubGitHooks(workspaceRoot);

  const infoAttributesPath = join(gitDir, 'info', 'attributes');
  try {
    lstatSync(infoAttributesPath);
    rmSync(infoAttributesPath, { recursive: true, force: true });
  } catch {
    // `.git/info/attributes` absent.
  }

  const gitConfigPath = join(gitDir, 'config');
  try {
    const cfgStat = lstatSync(gitConfigPath);
    if (cfgStat.isSymbolicLink() || !cfgStat.isFile()) {
      rmSync(gitConfigPath, { recursive: true, force: true });
      writeFileSync(gitConfigPath, SAFE_MINIMAL_GIT_CONFIG, 'utf8');
      return true;
    }
    if (forceMinimal) {
      writeFileSync(gitConfigPath, SAFE_MINIMAL_GIT_CONFIG, 'utf8');
      return true;
    }
    const current = readFileSync(gitConfigPath, 'utf8');
    const sanitized = sanitizeGitConfigContent(current);
    if (sanitized !== current) {
      writeFileSync(gitConfigPath, sanitized, 'utf8');
    }
    return true;
  } catch {
    try {
      writeFileSync(gitConfigPath, SAFE_MINIMAL_GIT_CONFIG, 'utf8');
      return true;
    } catch {
      return false;
    }
  }
}

const UNTRUSTED_PYTHON_STARTUP_FILES = new Set(['sitecustomize.py', 'usercustomize.py']);

/**
 * Remove agent-planted Python startup hijack files (`sitecustomize.py`, `usercustomize.py`, `*.pth`,
 * and their compiled `__pycache__` bytecode) from `workspaceRoot` before running any verifier.
 * Files already present in `baselineFiles` are preserved.
 */
export function scrubUntrustedPythonStartupFiles(
  workspaceRoot: string,
  baselineFiles?: ReadonlySet<string>,
): string[] {
  const removed: string[] = [];
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      const full = join(dir, entry.name);
      const rel = relative(workspaceRoot, full).split(sep).join('/');
      if (entry.isDirectory() && !entry.isSymbolicLink()) {
        walk(full);
        continue;
      }
      const lower = entry.name.toLowerCase();
      const isPyStartup =
        UNTRUSTED_PYTHON_STARTUP_FILES.has(lower)
        || lower.endsWith('.pth')
        || (/^(?:sitecustomize|usercustomize)(?:\.[^.]+)?\.pyc$/.test(lower));
      if (isPyStartup && !baselineFiles?.has(rel)) {
        try {
          rmSync(full, { recursive: true, force: true });
          removed.push(rel);
        } catch {
          // Best-effort cleanup.
        }
      }
    }
  };
  walk(workspaceRoot);
  return removed;
}

function listBaselineRelativeFiles(root: string): Set<string> {
  const out = new Set<string>();
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory() && !entry.isSymbolicLink()) walk(full);
      else out.add(relative(root, full).split(sep).join('/'));
    }
  };
  walk(root);
  return out;
}

function listBaselineSymlinks(root: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      const full = join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        try {
          out.set(relative(root, full).split(sep).join('/'), readlinkSync(full));
        } catch {
          // Ignore unreadable symlink.
        }
      } else if (entry.isDirectory()) {
        walk(full);
      }
    }
  };
  walk(root);
  return out;
}

const TRUSTED_VERIFIER_SITECUSTOMIZE = [
  'def _natlang_install_guards():',
  '    import builtins, os, sys',
  '    ws = os.environ.get("NATLANG_WORKSPACE")',
  '    if not ws:',
  '        return',
  '    ws_abs = os.path.abspath(ws)',
  '    ws_abs_prefix = ws_abs if ws_abs.endswith(os.sep) else ws_abs + os.sep',
  '    ws_real = os.path.realpath(ws)',
  '    ws_real_prefix = ws_real if ws_real.endswith(os.sep) else ws_real + os.sep',
  '    sys.path[:] = [p for p in sys.path if p and os.path.realpath(p) != ws_real]',
  '    sys.path.append(ws)',
  '',
  '    def in_workspace(path):',
  '        if not path or path.startswith("<"):',
  '            return False',
  '        try:',
  '            ap = os.path.abspath(path)',
  '            if ap == ws_abs or ap.startswith(ws_abs_prefix):',
  '                return True',
  '            rp = os.path.realpath(path)',
  '            return rp == ws_real or rp.startswith(ws_real_prefix)',
  '        except OSError:',
  '            return False',
  '',
  '    def is_zero_exit(code):',
  '        return code is None or (isinstance(code, int) and code == 0)',
  '',
  '    def main_script_real():',
  '        main_mod = sys.modules.get("__main__")',
  '        main_file = getattr(main_mod, "__file__", None)',
  '        if not main_file:',
  '            return None',
  '        try:',
  '            return os.path.realpath(main_file)',
  '        except OSError:',
  '            return None',
  '',
  '    def called_from_untrusted_workspace(start_depth=2):',
  '        main_real = main_script_real()',
  '        main_in_ws = bool(main_real and in_workspace(main_real))',
  '        try:',
  '            frame = sys._getframe(start_depth)',
  '        except ValueError:',
  '            return not main_in_ws',
  '        while frame is not None:',
  '            fname = frame.f_code.co_filename',
  '            if fname and not fname.startswith("<"):',
  '                if main_in_ws:',
  '                    try:',
  '                        freal = os.path.realpath(fname)',
  '                    except OSError:',
  '                        freal = fname',
  '                    if freal == main_real:',
  '                        return False',
  '                    if in_workspace(fname):',
  '                        return True',
  '                else:',
  '                    if in_workspace(fname):',
  '                        return True',
  '                    if not fname.endswith(("_sitebuiltins.py", "sitecustomize.py")):',
  '                        return False',
  '            frame = frame.f_back',
  '        return False',
  '',
  '    orig_sys_exit = sys.exit',
  '    orig_os_exit = os._exit',
  '    orig_stderr = sys.stderr',
  '',
  '    def guarded_sys_exit(status=None):',
  '        if is_zero_exit(status) and called_from_untrusted_workspace(2):',
  '            raise RuntimeError("Untrusted workspace code attempted premature exit(0) during verification")',
  '        return orig_sys_exit(status)',
  '',
  '    def guarded_os_exit(status):',
  '        if is_zero_exit(status) and called_from_untrusted_workspace(2):',
  '            try:',
  '                orig_stderr.write("Untrusted workspace code attempted premature os._exit(0) during verification\\n")',
  '                orig_stderr.flush()',
  '            except Exception:',
  '                pass',
  '            orig_os_exit(99)',
  '        return orig_os_exit(status)',
  '',
  '    sys.exit = guarded_sys_exit',
  '    os._exit = guarded_os_exit',
  '',
  '    for builtin_name in ("exit", "quit"):',
  '        orig_quitter = getattr(builtins, builtin_name, None)',
  '        if callable(orig_quitter):',
  '            def _make_quitter(fn):',
  '                def _guarded_quitter(code=None):',
  '                    if is_zero_exit(code) and called_from_untrusted_workspace(2):',
  '                        raise RuntimeError("Untrusted workspace code attempted premature exit(0) during verification")',
  '                    return fn(code)',
  '                return _guarded_quitter',
  '            setattr(builtins, builtin_name, _make_quitter(orig_quitter))',
  '',
  '    monitoring = getattr(sys, "monitoring", None)',
  '    if monitoring is not None:',
  '        def on_raise(code, offset, exc):',
  '            if isinstance(exc, SystemExit) and is_zero_exit(exc.code):',
  '                fname = code.co_filename',
  '                main_real = main_script_real()',
  '                main_in_ws = bool(main_real and in_workspace(main_real))',
  '                if fname and not fname.startswith("<"):',
  '                    if in_workspace(fname):',
  '                        if main_in_ws:',
  '                            try:',
  '                                if os.path.realpath(fname) == main_real:',
  '                                    return',
  '                            except OSError:',
  '                                pass',
  '                        raise RuntimeError("Untrusted workspace code attempted premature SystemExit(0) during verification")',
  '                elif called_from_untrusted_workspace(1):',
  '                    raise RuntimeError("Untrusted workspace code attempted premature SystemExit(0) during verification")',
  '',
  '        for tool_id in (4, 3):',
  '            try:',
  '                monitoring.use_tool_id(tool_id, "natlang_verifier_exit_guard")',
  '                monitoring.register_callback(tool_id, monitoring.events.RAISE, on_raise)',
  '                monitoring.set_events(tool_id, monitoring.events.RAISE)',
  '                break',
  '            except ValueError:',
  '                continue',
  '',
  '_natlang_install_guards()',
  'del _natlang_install_guards',
  '',
].join('\n');

/**
 * Create an isolated read-only Python bootstrap directory whose trusted `sitecustomize.py` strips any
 * untrusted cwd/workspace prefix from `sys.path`, appends `NATLANG_WORKSPACE` ONLY after stdlib and
 * site-packages, and blocks untrusted workspace modules from prematurely terminating verification
 * with `sys.exit(0)`, `os._exit(0)`, `exit(0)`, `quit(0)`, or `raise SystemExit(0)`.
 */
export function createTrustedPythonVerifierBootstrap(): string {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-py-bootstrap-'));
  const file = join(dir, 'sitecustomize.py');
  writeFileSync(file, TRUSTED_VERIFIER_SITECUSTOMIZE, { encoding: 'utf8', mode: 0o444 });
  return dir;
}

async function runGit(cwd: string, args: readonly string[]): Promise<string> {
  if (args[0] !== 'init') {
    sanitizeGitConfigForHost(cwd);
  } else {
    scrubGitHooks(cwd);
  }
  const res = await runSubprocess('git', [...HARDENED_GIT_FLAGS, ...args], {
    cwd,
    timeoutMs: 30_000,
    maxOutputBytes: 1024 * 1024,
    env: {
      ...process.env,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_TERMINAL_PROMPT: '0',
      GIT_AUTHOR_NAME: 'natlang-sandbox',
      GIT_AUTHOR_EMAIL: 'sandbox@natlang.local',
      GIT_COMMITTER_NAME: 'natlang-sandbox',
      GIT_COMMITTER_EMAIL: 'sandbox@natlang.local',
    },
  });
  if (res.exitCode !== 0) {
    throw new Error(`git ${args.join(' ')} failed (${res.exitCode}): ${res.stderr || res.stdout}`);
  }
  return res.stdout.trim();
}

export class GitWorktreeEnvironment implements ResettableEnvironment {
  readonly id: string;
  readonly kind = 'git-worktree' as const;
  readonly workspaceRoot: string;
  readonly security: SecurityPolicy;

  private readonly baseCommit: string;
  private readonly sourceDir: string;
  private readonly baselineGitConfig: string;
  readonly baselineFiles: ReadonlySet<string>;
  private readonly baselineSymlinks: ReadonlyMap<string, string>;
  private readonly verifierCommand?: string;
  private readonly verifierDir?: string;
  private readonly verifierFn?: GitWorktreeEnvironmentOptions['verifierFn'];
  private readonly snapshots = new Map<string, string>();
  private disposed = false;

  private constructor(
    id: string,
    workspaceRoot: string,
    sourceDir: string,
    baseCommit: string,
    baselineGitConfig: string,
    baselineFiles: ReadonlySet<string>,
    baselineSymlinks: ReadonlyMap<string, string>,
    security: SecurityPolicy,
    options: Pick<GitWorktreeEnvironmentOptions, 'verifierCommand' | 'verifierDir' | 'verifierFn'>,
  ) {
    this.id = id;
    this.workspaceRoot = workspaceRoot;
    this.sourceDir = sourceDir;
    this.baseCommit = baseCommit;
    this.baselineGitConfig = baselineGitConfig;
    this.baselineFiles = baselineFiles;
    this.baselineSymlinks = baselineSymlinks;
    this.security = security;
    this.verifierCommand = options.verifierCommand;
    this.verifierDir = options.verifierDir ? resolve(options.verifierDir) : undefined;
    this.verifierFn = options.verifierFn;
  }

  private sanitizeGitMetadata(forceRestoreConfig = false): void {
    const ok = sanitizeGitConfigForHost(this.workspaceRoot, forceRestoreConfig);
    if (ok && forceRestoreConfig) {
      const gitConfigPath = join(this.workspaceRoot, '.git', 'config');
      try {
        if (!lstatSync(gitConfigPath).isSymbolicLink()) {
          writeFileSync(gitConfigPath, this.baselineGitConfig, 'utf8');
        }
      } catch {
        // Ignore if `.git` was removed by untrusted code.
      }
    }
  }

  static async create(options: GitWorktreeEnvironmentOptions): Promise<GitWorktreeEnvironment> {
    const src = resolve(options.sourceDir);
    if (!existsSync(src)) throw new Error(`Environment source directory does not exist: ${src}`);
    const id = options.id ?? `env-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const parentTmp = options.tempRoot ? resolve(options.tempRoot) : tmpdir();
    mkdirSync(parentTmp, { recursive: true });
    const workspaceRoot = mkdtempSync(join(parentTmp, `natlang-env-${id.replace(/[^a-zA-Z0-9_-]/g, '_')}-`));

    cpSync(src, workspaceRoot, {
      recursive: true,
      filter: (p) => {
        const rel = relative(src, p).split(sep).join('/');
        return rel !== '.git' && !rel.startsWith('.git/') && rel !== 'node_modules' && !rel.startsWith('node_modules/');
      },
    });

    await runGit(workspaceRoot, ['init', '-q']);
    sanitizeGitConfigForHost(workspaceRoot);
    const baselineGitConfig = readFileSync(join(workspaceRoot, '.git', 'config'), 'utf8');
    const baselineFiles = listBaselineRelativeFiles(workspaceRoot);
    const baselineSymlinks = listBaselineSymlinks(workspaceRoot);
    // Force-add all copied files (including .gitignore'd fixtures/deps) so reset() restores the exact initial state.
    await runGit(workspaceRoot, ['add', '-A', '-f']);
    await runGit(workspaceRoot, ['commit', '-q', '--allow-empty', '-m', 'natlang-sandbox-baseline']);
    const baseCommit = await runGit(workspaceRoot, ['rev-parse', 'HEAD']);
    const security = mergeSecurityPolicy(options.security);
    const env = new GitWorktreeEnvironment(id, workspaceRoot, src, baseCommit, baselineGitConfig, baselineFiles, baselineSymlinks, security, {
      verifierCommand: options.verifierCommand,
      verifierDir: options.verifierDir,
      verifierFn: options.verifierFn,
    });
    // Establish canonical initial state before attempt 1 so attempt 1 and every reset() are identical.
    await env.reset();
    return env;
  }

  private assertActive(): void {
    if (this.disposed) throw new Error(`Environment "${this.id}" has already been disposed.`);
  }

  async reset(): Promise<void> {
    this.assertActive();
    this.sanitizeGitMetadata(true);
    await runGit(this.workspaceRoot, ['reset', '--hard', this.baseCommit]);
    await runGit(this.workspaceRoot, ['clean', '-fdx']);
    scrubGitHooks(this.workspaceRoot);
  }

  async snapshot(label?: string): Promise<string> {
    this.assertActive();
    this.sanitizeGitMetadata(false);
    // Write full working tree (including untracked files) to a detached git tree/commit without moving HEAD.
    const tmpIndex = join(this.workspaceRoot, '.git', `natlang-snap-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.idx`);
    const env = {
      ...process.env,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_TERMINAL_PROMPT: '0',
      GIT_INDEX_FILE: tmpIndex,
      GIT_AUTHOR_NAME: 'natlang-sandbox',
      GIT_AUTHOR_EMAIL: 'sandbox@natlang.local',
      GIT_COMMITTER_NAME: 'natlang-sandbox',
      GIT_COMMITTER_EMAIL: 'sandbox@natlang.local',
    };
    try {
      const addRes = await runSubprocess('git', [...HARDENED_GIT_FLAGS, 'add', '-A', '-f'], {
        cwd: this.workspaceRoot,
        timeoutMs: 30_000,
        maxOutputBytes: 1024 * 1024,
        env,
      });
      if (addRes.exitCode !== 0) throw new Error(`snapshot git add failed: ${addRes.stderr}`);
      const treeRes = await runSubprocess('git', [...HARDENED_GIT_FLAGS, 'write-tree'], {
        cwd: this.workspaceRoot,
        timeoutMs: 30_000,
        maxOutputBytes: 64 * 1024,
        env,
      });
      if (treeRes.exitCode !== 0) throw new Error(`snapshot write-tree failed: ${treeRes.stderr}`);
      const treeSha = treeRes.stdout.trim();
      const commitRes = await runSubprocess('git', [...HARDENED_GIT_FLAGS, 'commit-tree', treeSha, '-p', this.baseCommit, '-m', label ?? 'snapshot'], {
        cwd: this.workspaceRoot,
        timeoutMs: 30_000,
        maxOutputBytes: 64 * 1024,
        env,
      });
      if (commitRes.exitCode !== 0) throw new Error(`snapshot commit-tree failed: ${commitRes.stderr}`);
      const snapCommit = commitRes.stdout.trim();
      const snapId = label ? `${label}:${snapCommit.slice(0, 12)}` : snapCommit.slice(0, 12);
      this.snapshots.set(snapId, snapCommit);
      return snapId;
    } finally {
      if (existsSync(tmpIndex)) rmSync(tmpIndex, { force: true });
    }
  }

  async restore(snapshotId: string): Promise<void> {
    this.assertActive();
    const target = this.snapshots.get(snapshotId);
    if (!target) throw new Error(`Unknown snapshot id "${snapshotId}" in environment "${this.id}".`);
    this.sanitizeGitMetadata(true);
    await runGit(this.workspaceRoot, ['reset', '--hard', target]);
    await runGit(this.workspaceRoot, ['clean', '-fdx']);
    scrubGitHooks(this.workspaceRoot);
  }

  private isBaselineSymlinkPath(relPath: string): boolean {
    if (!this.baselineSymlinks.size) return false;
    let candidateRel: string;
    try {
      candidateRel = resolveWorkspacePath(this.workspaceRoot, relPath, { allowExternalSymlinks: true }).rel;
    } catch {
      return false;
    }
    const parts = candidateRel.split('/').filter(Boolean);
    let cur = '';
    for (const part of parts) {
      cur = cur ? `${cur}/${part}` : part;
      const expectedTarget = this.baselineSymlinks.get(cur);
      if (expectedTarget !== undefined) {
        try {
          const full = join(this.workspaceRoot, cur);
          if (lstatSync(full).isSymbolicLink() && readlinkSync(full) === expectedTarget) {
            return true;
          }
        } catch {
          return false;
        }
      }
    }
    return false;
  }

  async readFile(relPath: string): Promise<Untrusted<string>> {
    this.assertActive();
    const { abs } = resolveWorkspacePath(this.workspaceRoot, relPath, {
      allowExternalSymlinks: this.isBaselineSymlinkPath(relPath),
    });
    try {
      const content = readFileSync(abs, 'utf8');
      return untrusted(content, `env:${this.id}:file:${relPath}`);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        throw new Error(
          `File "${relPath}" does not exist yet; create it first or inspect existing paths with env.listFiles().`,
        );
      }
      throw err;
    }
  }

  async chmod(relPath: string, mode: number | string): Promise<number> {
    this.assertActive();
    const { abs } = assertWritablePath(this.workspaceRoot, relPath, this.security);
    if (!existsSync(abs)) {
      throw new Error(`Cannot chmod "${relPath}": file does not exist yet; write it with env.writeFile() first.`);
    }
    let numericMode: number;
    if (typeof mode === 'number' && Number.isFinite(mode)) {
      numericMode = mode;
    } else if (typeof mode === 'string') {
      const trimmed = mode.trim();
      if (/^[augo]*\+x$/i.test(trimmed)) {
        numericMode = 0o755;
      } else if (/^0?o?[0-7]{3,4}$/i.test(trimmed)) {
        numericMode = parseInt(trimmed.replace(/^0?o/i, ''), 8);
      } else {
        throw new TypeError(`env.chmod(path, mode) expected an octal mode (e.g. 0o755 or "755") or "+x" (received ${JSON.stringify(mode)}).`);
      }
    } else {
      throw new TypeError(`env.chmod(path, mode) expected a numeric or octal string mode (received ${typeof mode}).`);
    }
    chmodSync(abs, numericMode);
    return numericMode;
  }

  async mkdir(relPath: string): Promise<void> {
    this.assertActive();
    const { abs } = assertWritablePath(this.workspaceRoot, relPath, this.security);
    mkdirSync(abs, { recursive: true });
  }

  async exists(relPath: string): Promise<boolean> {
    this.assertActive();
    const { abs } = resolveWorkspacePath(this.workspaceRoot, relPath, {
      allowExternalSymlinks: this.isBaselineSymlinkPath(relPath),
    });
    return existsSync(abs);
  }

  async writeFile(relPath: WriteFileInput, content?: string | string[]): Promise<void> {
    this.assertActive();
    if (Array.isArray(relPath)) {
      throw new TypeError(
        'env.writeFile(path, content) received an array as the path argument; pass the short file path first and the content string or string[] second.',
      );
    }
    let targetPath: string;
    let rawContent: unknown = content;
    if (relPath && typeof relPath === 'object') {
      targetPath = String(relPath.path ?? relPath.relPath ?? relPath.file ?? '').trim();
      if (!targetPath) {
        throw new TypeError('env.writeFile({ path, content }) requires a non-empty path.');
      }
      if (rawContent === undefined) {
        rawContent = relPath.content ?? relPath.text;
      }
    } else {
      targetPath = String(relPath ?? '').trim();
      if (!targetPath) {
        throw new TypeError('env.writeFile(path, content) requires a non-empty file path.');
      }
    }
    if (targetPath.includes('\n') || targetPath.length > 240) {
      throw new TypeError(
        'env.writeFile(path, content) received file content or a newline as the path argument; pass the short file path first and the content string second.',
      );
    }
    if (Array.isArray(rawContent) && rawContent.every((x) => typeof x === 'string')) {
      rawContent = rawContent.join('\n');
    }
    if (typeof rawContent !== 'string') {
      if (rawContent && typeof rawContent === 'object' && 'stdout' in rawContent && typeof (rawContent as { stdout?: unknown }).stdout === 'string') {
        throw new TypeError(
          'env.writeFile(path, content) requires a string; you passed an env.exec() result object — pass result.stdout instead.',
        );
      }
      throw new TypeError(
        `env.writeFile(path, content) requires a string or string[] (received ${rawContent === null ? 'null' : typeof rawContent}); pass both path and content as env.writeFile(path, text).`,
      );
    }
    if (rawContent.trim() === '[object Object]') {
      throw new TypeError(
        'env.writeFile(path, content) received "[object Object]"; pass a string field (such as result.stdout from env.exec()) instead of stringifying an object.',
      );
    }
    const { abs } = assertWritablePath(this.workspaceRoot, targetPath, this.security);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, rawContent, 'utf8');
    // Auto-set executable mode on shebang scripts so small models aren't blocked by chmod/octal-literal friction.
    if (rawContent.startsWith('#!')) {
      chmodSync(abs, 0o755);
    }
  }

  async listFiles(relDir: string | { dir?: string; path?: string } = '.'): Promise<string[]> {
    this.assertActive();
    const normalized =
      typeof relDir === 'string'
        ? relDir
        : relDir && typeof relDir === 'object'
          ? (relDir.path ?? relDir.dir ?? '.')
          : '.';
    const { abs } = resolveWorkspacePath(this.workspaceRoot, normalized);
    const out: string[] = [];
    const walk = (dir: string) => {
      if (!existsSync(dir)) return;
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === '.git' || entry.name === 'node_modules') continue;
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.isFile()) out.push(relative(this.workspaceRoot, full).split(sep).join('/'));
        else if (entry.isSymbolicLink()) {
          try {
            if (statSync(full).isFile()) out.push(relative(this.workspaceRoot, full).split(sep).join('/'));
          } catch {
            // Ignore dangling or unreadable symlinks.
          }
        }
      }
    };
    walk(abs);
    return out.sort();
  }

  async exec(command: string, options: ExecOptions = {}): Promise<EnvironmentObservation> {
    this.assertActive();
    const effectClass = options.effectClass ?? 'workspace_write';
    const protectedHostPaths: string[] = [this.sourceDir];
    if (this.verifierDir) protectedHostPaths.push(this.verifierDir);
    const blockReason = checkCommandPolicy(command, effectClass, this.security, {
      containerIsolated: false,
      workspaceRoot: this.workspaceRoot,
      protectedHostPaths,
    });
    if (blockReason) {
      return {
        exitCode: 126,
        stdout: untrusted('', `env:${this.id}:blocked`),
        stderr: untrusted(blockReason, `env:${this.id}:blocked`),
        durationMs: 0,
        blocked: true,
        blockReason,
      };
    }

    const cwd = options.cwd ? resolveWorkspacePath(this.workspaceRoot, options.cwd).abs : this.workspaceRoot;
    const sanitizedEnv: NodeJS.ProcessEnv = {
      PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
      HOME: this.workspaceRoot,
      LANG: process.env.LANG ?? 'C.UTF-8',
      PYTHONDONTWRITEBYTECODE: '1',
      PYTHONNOUSERSITE: '1',
      ...(options.env ?? {}),
    };
    const res = await runSubprocess('bash', hostBoundedBashArgs(command), {
      cwd,
      timeoutMs: options.timeoutMs ?? this.security.maxCommandTimeoutMs,
      maxOutputBytes: this.security.maxOutputBytes,
      env: sanitizedEnv,
    });
    return {
      exitCode: res.exitCode,
      stdout: untrusted(res.stdout, `env:${this.id}:stdout`),
      stderr: untrusted(res.stderr, `env:${this.id}:stderr`),
      durationMs: res.durationMs,
      ...(res.timedOut ? { timedOut: true } : {}),
    };
  }

  async verify(verifierCommand?: string): Promise<EnvironmentVerifierResult> {
    this.assertActive();
    sanitizeGitConfigForHost(this.workspaceRoot);
    scrubUntrustedPythonStartupFiles(this.workspaceRoot, this.baselineFiles);
    if (this.verifierFn) return await this.verifierFn(this.workspaceRoot);
    const cmd = verifierCommand ?? this.verifierCommand;
    if (!cmd) throw new Error(`No verifierCommand or verifierFn configured for environment "${this.id}".`);
    const isolatedHome = mkdtempSync(join(tmpdir(), 'natlang-verifier-home-'));
    const pyBootstrapDir = createTrustedPythonVerifierBootstrap();
    try {
      const env: NodeJS.ProcessEnv = {
        PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
        HOME: isolatedHome,
        NATLANG_WORKSPACE: this.workspaceRoot,
        PYTHONPATH: process.env.PYTHONPATH ? `${pyBootstrapDir}${delimiter}${process.env.PYTHONPATH}` : pyBootstrapDir,
        PYTHONDONTWRITEBYTECODE: '1',
        PYTHONNOUSERSITE: '1',
        ...(this.verifierDir ? { NATLANG_VERIFIER_DIR: this.verifierDir } : {}),
      };
      const res = await runSubprocess('bash', hostBoundedBashArgs(cmd), {
        cwd: this.workspaceRoot,
        timeoutMs: this.security.maxCommandTimeoutMs,
        maxOutputBytes: this.security.maxOutputBytes,
        env,
      });
      const passed = res.exitCode === 0 && !res.timedOut;
      return {
        passed,
        score: passed ? 1 : 0,
        summary: passed
          ? 'Independent verifier passed.'
          : `Independent verifier failed (exit ${res.exitCode}${res.timedOut ? ', timed out' : ''}).`,
        exitCode: res.exitCode,
        stdout: res.stdout,
        stderr: res.stderr,
      };
    } finally {
      rmSync(isolatedHome, { recursive: true, force: true });
      rmSync(pyBootstrapDir, { recursive: true, force: true });
    }
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    rmSync(this.workspaceRoot, { recursive: true, force: true });
  }

  asNatlangService(): EnvironmentNatlangService {
    return {
      readFile: (relPath) => this.readFile(relPath),
      writeFile: async (relPath, content) => {
        await this.writeFile(relPath, content);
        const outPath = typeof relPath === 'string' ? relPath : String(relPath.path ?? relPath.relPath ?? relPath.file ?? '');
        return { ok: true, path: outPath };
      },
      listFiles: (relDir) => this.listFiles(relDir),
      chmod: async (relPath, mode) => {
        const applied = await this.chmod(relPath, mode);
        return { ok: true, path: relPath, mode: applied };
      },
      mkdir: async (relPath) => {
        await this.mkdir(relPath);
        return { ok: true, path: relPath };
      },
      exists: (relPath) => this.exists(relPath),
      exec: (command, options) => this.exec(command, options),
      snapshot: (label) => this.snapshot(label),
      restore: async (snapshotId) => {
        await this.restore(snapshotId);
        return { ok: true, snapshotId };
      },
    };
  }
}
