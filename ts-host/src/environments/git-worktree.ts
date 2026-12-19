/**
 * Fast resettable Git-backed workspace sandbox (`GitWorktreeEnvironment`).
 *
 * Clones/copies any source directory into an isolated temporary workspace with a clean baseline
 * commit so `reset()`, `snapshot()`, and `restore()` take milliseconds and provide true
 * counterfactual worlds for causal swaps, retries, and RL rollouts.
 */
import { spawn } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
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

async function runGit(cwd: string, args: readonly string[]): Promise<string> {
  const res = await runSubprocess('git', args, {
    cwd,
    timeoutMs: 30_000,
    maxOutputBytes: 1024 * 1024,
    env: {
      ...process.env,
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
  private readonly verifierCommand?: string;
  private readonly verifierDir?: string;
  private readonly verifierFn?: GitWorktreeEnvironmentOptions['verifierFn'];
  private readonly snapshots = new Map<string, string>();
  private disposed = false;

  private constructor(
    id: string,
    workspaceRoot: string,
    baseCommit: string,
    security: SecurityPolicy,
    options: Pick<GitWorktreeEnvironmentOptions, 'verifierCommand' | 'verifierDir' | 'verifierFn'>,
  ) {
    this.id = id;
    this.workspaceRoot = workspaceRoot;
    this.baseCommit = baseCommit;
    this.security = security;
    this.verifierCommand = options.verifierCommand;
    this.verifierDir = options.verifierDir ? resolve(options.verifierDir) : undefined;
    this.verifierFn = options.verifierFn;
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
    // Force-add all copied files (including .gitignore'd fixtures/deps) so reset() restores the exact initial state.
    await runGit(workspaceRoot, ['add', '-A', '-f']);
    await runGit(workspaceRoot, ['commit', '-q', '--allow-empty', '-m', 'natlang-sandbox-baseline']);
    const baseCommit = await runGit(workspaceRoot, ['rev-parse', 'HEAD']);
    const security = mergeSecurityPolicy(options.security);
    const env = new GitWorktreeEnvironment(id, workspaceRoot, baseCommit, security, {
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
    await runGit(this.workspaceRoot, ['reset', '--hard', this.baseCommit]);
    await runGit(this.workspaceRoot, ['clean', '-fdx']);
  }

  async snapshot(label?: string): Promise<string> {
    this.assertActive();
    // Write full working tree (including untracked files) to a detached git tree/commit without moving HEAD.
    const tmpIndex = join(this.workspaceRoot, '.git', `natlang-snap-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.idx`);
    const env = {
      ...process.env,
      GIT_INDEX_FILE: tmpIndex,
      GIT_AUTHOR_NAME: 'natlang-sandbox',
      GIT_AUTHOR_EMAIL: 'sandbox@natlang.local',
      GIT_COMMITTER_NAME: 'natlang-sandbox',
      GIT_COMMITTER_EMAIL: 'sandbox@natlang.local',
    };
    try {
      const addRes = await runSubprocess('git', ['add', '-A', '-f'], {
        cwd: this.workspaceRoot,
        timeoutMs: 30_000,
        maxOutputBytes: 1024 * 1024,
        env,
      });
      if (addRes.exitCode !== 0) throw new Error(`snapshot git add failed: ${addRes.stderr}`);
      const treeRes = await runSubprocess('git', ['write-tree'], {
        cwd: this.workspaceRoot,
        timeoutMs: 30_000,
        maxOutputBytes: 64 * 1024,
        env,
      });
      if (treeRes.exitCode !== 0) throw new Error(`snapshot write-tree failed: ${treeRes.stderr}`);
      const treeSha = treeRes.stdout.trim();
      const commitRes = await runSubprocess('git', ['commit-tree', treeSha, '-p', this.baseCommit, '-m', label ?? 'snapshot'], {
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
    await runGit(this.workspaceRoot, ['reset', '--hard', target]);
    await runGit(this.workspaceRoot, ['clean', '-fdx']);
  }

  async readFile(relPath: string): Promise<Untrusted<string>> {
    this.assertActive();
    const { abs } = resolveWorkspacePath(this.workspaceRoot, relPath);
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
    const { abs } = resolveWorkspacePath(this.workspaceRoot, relPath);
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
      }
    };
    walk(abs);
    return out.sort();
  }

  async exec(command: string, options: ExecOptions = {}): Promise<EnvironmentObservation> {
    this.assertActive();
    const effectClass = options.effectClass ?? 'workspace_write';
    const blockReason = checkCommandPolicy(command, effectClass, this.security);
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
      ...(options.env ?? {}),
    };
    const res = await runSubprocess('bash', ['-c', command], {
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
    if (this.verifierFn) return await this.verifierFn(this.workspaceRoot);
    const cmd = verifierCommand ?? this.verifierCommand;
    if (!cmd) throw new Error(`No verifierCommand or verifierFn configured for environment "${this.id}".`);
    const env: NodeJS.ProcessEnv = {
      PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
      HOME: this.workspaceRoot,
      NATLANG_WORKSPACE: this.workspaceRoot,
      PYTHONPATH: this.workspaceRoot,
      PYTHONDONTWRITEBYTECODE: '1',
      ...(this.verifierDir ? { NATLANG_VERIFIER_DIR: this.verifierDir } : {}),
    };
    const res = await runSubprocess('bash', ['-c', cmd], {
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
