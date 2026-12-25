/**
 * Containerized resettable sandbox (`DockerSandboxEnvironment`).
 *
 * Uses a fast GitWorktreeEnvironment on the host for millisecond `reset()`, `snapshot()`, and `restore()`,
 * while executing agent commands inside an isolated Docker container with:
 *  - `--network none` by default (enforced by Docker regardless of model output),
 *  - `--cap-drop ALL` and `--pids-limit` resource caps,
 *  - `/workspace` mounted cleanly from the resettable working copy,
 *  - Optional independent verifier directory mounted `:ro` ONLY during `verify()` (invisible to agent `exec()`).
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs';
import { basename, join, relative, resolve, sep } from 'node:path';
import { untrusted, type Untrusted } from '../runtime/surface.js';
import {
  createTrustedPythonVerifierBootstrap,
  GitWorktreeEnvironment,
  sanitizeGitConfigForHost,
  scrubUntrustedPythonStartupFiles,
} from './git-worktree.js';
import { checkCommandPolicy, resolveWorkspacePath } from './security.js';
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

export type DockerSandboxEnvironmentOptions = {
  id?: string;
  sourceDir: string;
  /** Docker image to run commands inside (default `'python:3.12-slim'`). */
  image?: string;
  /** Mount point inside the container for the workspace (default `'/workspace'`; Harbor tasks use `'/app'`). */
  containerWorkdir?: string;
  /** Memory limit passed to `docker run --memory` (default `'1g'`). */
  memoryLimit?: string;
  /** CPU limit passed to `docker run --cpus` (default `'2'`). */
  cpusLimit?: string;
  /** PID limit passed to `docker run --pids-limit` (default `256`). */
  pidsLimit?: number;
  tempRoot?: string;
  verifierCommand?: string;
  /** External verifier directory mounted read-only at `/verifier` ONLY during `verify()`. */
  verifierDir?: string;
  verifierFn?: (workspaceRoot: string) => Promise<EnvironmentVerifierResult> | EnvironmentVerifierResult;
  security?: Partial<SecurityPolicy>;
};

export type DockerVerifierReadOnlyMount = {
  hostPath: string;
  containerPath: string;
};

const CONTAINER_SYSTEM_PATH_PREFIXES = [
  '/bin/',
  '/dev/',
  '/etc/',
  '/lib/',
  '/lib64/',
  '/proc/',
  '/sys/',
  '/usr/',
  '/var/',
  '/verifier/',
  '/natlang-py-bootstrap/',
  '/natlang-verifier-assets/',
];

const HOST_PYTHON_BIN_RE = /^\/(?:home|Users|root|opt|srv|mnt)\/.+\/python(?:\d+(?:\.\d+)*)?$/;

const BLOCKED_EXTERNAL_SYMLINK_RE =
  /(?:^|\/)(?:_oracle|_verifiers|\.git|\.ssh|\.config|\.aws|\.gnupg|etc|proc|sys|root)(?:\/|$)|\/exclusions\.json$/i;

/**
 * Inspect a trusted task `sourceDir` ONCE at sandbox creation time and collect read-only
 * Docker bind mounts for any pre-existing symlinks pointing to regular files outside `sourceDir`
 * (for example large read-only SQLite databases on `/mnt/external/...`).
 *
 * Security invariants:
 *  - Runs strictly against `sourceDir` BEFORE any untrusted agent code runs (never re-scanned).
 *  - Only mounts regular files (never directories) outside `sourceDir`.
 *  - Rejects oracle, verifier, credential, and OS system paths.
 */
export function collectExternalSymlinkReadOnlyMounts(
  sourceDir: string,
  options: { maxDepth?: number; maxEntries?: number } = {},
): DockerVerifierReadOnlyMount[] {
  const maxDepth = options.maxDepth ?? 6;
  const maxEntries = options.maxEntries ?? 5000;
  let rootReal: string;
  try {
    rootReal = realpathSync(resolve(sourceDir));
  } catch {
    return [];
  }
  const rootPrefix = rootReal.endsWith(sep) ? rootReal : `${rootReal}${sep}`;
  const seen = new Set<string>();
  const mounts: DockerVerifierReadOnlyMount[] = [];
  let visited = 0;

  const walk = (dir: string, depth: number) => {
    if (depth > maxDepth || visited >= maxEntries) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (visited >= maxEntries) return;
      visited += 1;
      if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '__pycache__') {
        continue;
      }
      const full = join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        try {
          const target = realpathSync(full);
          if (target === rootReal || target.startsWith(rootPrefix)) continue;
          if (BLOCKED_EXTERNAL_SYMLINK_RE.test(target)) continue;
          if (!statSync(target).isFile()) continue;
          if (!seen.has(target)) {
            seen.add(target);
            mounts.push({ hostPath: target, containerPath: target });
          }
        } catch {
          // Ignore broken symlinks or inaccessible targets.
        }
      } else if (entry.isDirectory()) {
        walk(full, depth + 1);
      }
    }
  };

  walk(rootReal, 0);
  return mounts;
}

function shellQuoteSingle(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * Translate host-only verifier commands (e.g., `/home/.../.venv/bin/python /host/_verifiers/v.py /host/_oracle/t.json`)
 * so they execute cleanly inside an isolated Docker verifier container without ever exposing host paths to agent `exec()`.
 *
 * - Host-local Python virtualenv executables are rewritten to `python3` (the container's Python).
 * - Regular files referenced by absolute host paths outside the workspace are individually bind-mounted `:ro`
 *   under `/natlang-verifier-assets/` ONLY for the verifier container.
 */
export function prepareDockerVerifierCommand(
  command: string,
  workspaceRoot: string,
  containerWorkdir: string,
): { command: string; extraReadOnlyMounts: DockerVerifierReadOnlyMount[] } {
  const tokenRe = /'([^']*)'|"((?:\\.|[^"\\])*)"|(\S+)/g;
  const resolvedWs = resolve(workspaceRoot);
  const workdirPrefix = containerWorkdir.endsWith('/') ? containerWorkdir : `${containerWorkdir}/`;
  const mountByHost = new Map<string, string>();
  const extraReadOnlyMounts: DockerVerifierReadOnlyMount[] = [];

  let seenExecutable = false;
  let lastIndex = 0;
  let rewritten = '';

  for (const match of command.matchAll(tokenRe)) {
    const start = match.index ?? 0;
    const raw = match[0];
    const single = match[1];
    const dbl = match[2];
    const bare = match[3];
    const unquoted =
      single !== undefined
        ? single
        : dbl !== undefined
          ? dbl.replace(/\\(["\\$`])/g, '$1')
          : (bare ?? '');

    rewritten += command.slice(lastIndex, start);
    lastIndex = start + raw.length;

    const isEnvAssign = !seenExecutable && /^[A-Za-z_][A-Za-z0-9_]*=/.test(unquoted);
    if (!seenExecutable && !isEnvAssign) {
      seenExecutable = true;
      if (HOST_PYTHON_BIN_RE.test(unquoted)) {
        rewritten += 'python3';
        continue;
      }
    }

    if (
      unquoted.startsWith('/') &&
      unquoted !== containerWorkdir &&
      !unquoted.startsWith(workdirPrefix) &&
      !CONTAINER_SYSTEM_PATH_PREFIXES.some((p) => unquoted.startsWith(p))
    ) {
      const resolvedHost = resolve(unquoted);
      const relToWs = relative(resolvedWs, resolvedHost);
      const insideWs = relToWs === '' || (!relToWs.startsWith('..') && !relToWs.startsWith('/'));
      if (!insideWs && existsSync(resolvedHost)) {
        try {
          if (statSync(resolvedHost).isFile()) {
            let containerPath = mountByHost.get(resolvedHost);
            if (!containerPath) {
              const safeBase = basename(resolvedHost).replace(/[^A-Za-z0-9._-]/g, '_') || 'asset';
              containerPath = `/natlang-verifier-assets/${extraReadOnlyMounts.length}_${safeBase}`;
              mountByHost.set(resolvedHost, containerPath);
              extraReadOnlyMounts.push({ hostPath: resolvedHost, containerPath });
            }
            rewritten += single !== undefined || dbl !== undefined ? shellQuoteSingle(containerPath) : containerPath;
            continue;
          }
        } catch {
          // Ignore stat failures and preserve the original token.
        }
      }
    }

    rewritten += raw;
  }

  rewritten += command.slice(lastIndex);
  return { command: rewritten, extraReadOnlyMounts };
}

function forceRemoveContainer(containerName: string): Promise<void> {
  return new Promise((resolvePromise) => {
    const killer = spawn('docker', ['rm', '-f', containerName], { stdio: 'ignore' });
    const guard = setTimeout(() => {
      killer.kill('SIGKILL');
      resolvePromise();
    }, 5_000);
    killer.on('error', () => {
      clearTimeout(guard);
      resolvePromise();
    });
    killer.on('close', () => {
      clearTimeout(guard);
      resolvePromise();
    });
  });
}

function runDocker(
  args: readonly string[],
  options: { timeoutMs: number; maxOutputBytes: number; containerName: string },
): Promise<{ exitCode: number; stdout: string; stderr: string; durationMs: number; timedOut: boolean }> {
  const started = Date.now();
  return new Promise((resolvePromise) => {
    const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    let outBytes = 0;
    let errBytes = 0;
    let timedOut = false;
    let cleanupPromise: Promise<void> | undefined;

    const ensureRemoved = () => {
      if (!cleanupPromise) {
        cleanupPromise = forceRemoveContainer(options.containerName);
      }
      return cleanupPromise;
    };

    const timer = setTimeout(() => {
      timedOut = true;
      // Killing the docker CLI client does NOT stop the container in dockerd;
      // remove the named container first so runaway loops cannot orphan or fill disk.
      void ensureRemoved();
      child.kill('SIGKILL');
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
      void ensureRemoved().finally(() => {
        resolvePromise({
          exitCode: 127,
          stdout: Buffer.concat(outChunks).toString('utf8'),
          stderr: `${Buffer.concat(errChunks).toString('utf8')}\n${err.message}`.trim(),
          durationMs: Date.now() - started,
          timedOut,
        });
      });
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      const finish = () => {
        resolvePromise({
          exitCode: timedOut ? 124 : (code ?? 1),
          stdout: Buffer.concat(outChunks).toString('utf8'),
          stderr: Buffer.concat(errChunks).toString('utf8'),
          durationMs: Date.now() - started,
          timedOut,
        });
      };
      if (timedOut) {
        void ensureRemoved().finally(finish);
      } else {
        finish();
      }
    });
  });
}

export class DockerSandboxEnvironment implements ResettableEnvironment {
  readonly id: string;
  readonly kind = 'docker' as const;
  readonly workspaceRoot: string;
  readonly security: SecurityPolicy;
  readonly image: string;

  private readonly backing: GitWorktreeEnvironment;
  private readonly containerWorkdir: string;
  private readonly memoryLimit: string;
  private readonly cpusLimit: string;
  private readonly pidsLimit: number;
  private readonly activeContainers = new Set<string>();
  private readonly verifierCommand?: string;
  private readonly verifierDir?: string;
  private readonly verifierFn?: DockerSandboxEnvironmentOptions['verifierFn'];
  private readonly workspaceSymlinkMounts: readonly DockerVerifierReadOnlyMount[];

  private constructor(
    backing: GitWorktreeEnvironment,
    image: string,
    containerWorkdir: string,
    memoryLimit: string,
    cpusLimit: string,
    pidsLimit: number,
    security: SecurityPolicy,
    options: Pick<DockerSandboxEnvironmentOptions, 'verifierCommand' | 'verifierDir' | 'verifierFn'>,
    workspaceSymlinkMounts: readonly DockerVerifierReadOnlyMount[],
  ) {
    this.backing = backing;
    this.id = backing.id;
    this.workspaceRoot = backing.workspaceRoot;
    this.image = image;
    this.containerWorkdir = containerWorkdir.replace(/\/+$/, '') || '/workspace';
    this.memoryLimit = memoryLimit;
    this.cpusLimit = cpusLimit;
    this.pidsLimit = pidsLimit;
    this.security = security;
    this.verifierCommand = options.verifierCommand;
    this.verifierDir = options.verifierDir ? resolve(options.verifierDir) : undefined;
    this.verifierFn = options.verifierFn;
    this.workspaceSymlinkMounts = workspaceSymlinkMounts;
  }

  static async create(options: DockerSandboxEnvironmentOptions): Promise<DockerSandboxEnvironment> {
    const security = mergeSecurityPolicy(options.security);
    const workspaceSymlinkMounts = collectExternalSymlinkReadOnlyMounts(options.sourceDir);
    const backing = await GitWorktreeEnvironment.create({
      id: options.id,
      sourceDir: options.sourceDir,
      tempRoot: options.tempRoot,
      security,
    });
    return new DockerSandboxEnvironment(
      backing,
      options.image ?? 'python:3.12-slim',
      options.containerWorkdir ?? '/workspace',
      options.memoryLimit ?? '1g',
      options.cpusLimit ?? '2',
      options.pidsLimit ?? 256,
      security,
      {
        verifierCommand: options.verifierCommand,
        verifierDir: options.verifierDir,
        verifierFn: options.verifierFn,
      },
      workspaceSymlinkMounts,
    );
  }

  async reset(): Promise<void> {
    await this.backing.reset();
  }

  async snapshot(label?: string): Promise<string> {
    return this.backing.snapshot(label);
  }

  async restore(snapshotId: string): Promise<void> {
    await this.backing.restore(snapshotId);
  }

  /** Translate container-rooted paths (e.g. `/app/foo` when containerWorkdir is `/app`) into workspace-relative paths. */
  private normalizeContainerPath(
    pathArg: string | { dir?: string; path?: string } | undefined,
    defaultToDot = false,
  ): string {
    let raw: string;
    if (pathArg === undefined) return defaultToDot ? '.' : '';
    if (typeof pathArg === 'string') {
      raw = pathArg;
    } else if (pathArg && typeof pathArg === 'object' && !Array.isArray(pathArg)) {
      const picked = pathArg.path ?? pathArg.dir;
      if (picked === undefined) return defaultToDot ? '.' : '';
      if (typeof picked !== 'string') throw new TypeError('Path argument must be a string (e.g. "task_file/input" or "/app/task_file/input").');
      raw = picked;
    } else {
      throw new TypeError('Path argument must be a string (e.g. "task_file/input" or "/app/task_file/input").');
    }
    const trimmed = raw.trim();
    if (!trimmed) return defaultToDot ? '.' : '';
    if (trimmed === this.containerWorkdir || trimmed === `${this.containerWorkdir}/`) return defaultToDot ? '.' : '';
    if (trimmed.startsWith(`${this.containerWorkdir}/`)) {
      return trimmed.slice(this.containerWorkdir.length + 1) || (defaultToDot ? '.' : '');
    }
    return trimmed;
  }

  async readFile(relPath: string): Promise<Untrusted<string>> {
    return this.backing.readFile(this.normalizeContainerPath(relPath, false));
  }

  async writeFile(relPath: WriteFileInput, content?: string | string[]): Promise<void> {
    if (Array.isArray(relPath)) {
      return this.backing.writeFile(relPath, content);
    }
    if (relPath && typeof relPath === 'object') {
      const target = String(relPath.path ?? relPath.relPath ?? relPath.file ?? '');
      return this.backing.writeFile(
        { ...relPath, path: this.normalizeContainerPath(target, false) },
        content,
      );
    }
    return this.backing.writeFile(this.normalizeContainerPath(relPath, false), content);
  }

  async listFiles(relDir?: string | { dir?: string; path?: string }): Promise<string[]> {
    return this.backing.listFiles(this.normalizeContainerPath(relDir, true));
  }

  async chmod(relPath: string, mode: number | string): Promise<number> {
    return this.backing.chmod(this.normalizeContainerPath(relPath, false), mode);
  }

  async mkdir(relPath: string): Promise<void> {
    return this.backing.mkdir(this.normalizeContainerPath(relPath, false));
  }

  async exists(relPath: string): Promise<boolean> {
    return this.backing.exists(this.normalizeContainerPath(relPath, false));
  }

  private dockerArgs(
    command: string,
    options: {
      containerName: string;
      cwdRel?: string;
      includeVerifier: boolean;
      pyBootstrapDir?: string;
      extraReadOnlyMounts?: readonly DockerVerifierReadOnlyMount[];
      env?: Record<string, string>;
    },
  ): string[] {
    const uid = typeof process.getuid === 'function' ? process.getuid() : 1000;
    const gid = typeof process.getgid === 'function' ? process.getgid() : 1000;
    const workdir = options.cwdRel ? `${this.containerWorkdir}/${options.cwdRel}` : this.containerWorkdir;
    const args = [
      'run',
      '--rm',
      '--init',
      '--name',
      options.containerName,
      '--log-driver',
      'none',
      '--cap-drop',
      'ALL',
      '--pids-limit',
      String(this.pidsLimit),
      '--memory',
      this.memoryLimit,
      '--cpus',
      this.cpusLimit,
      '--user',
      `${uid}:${gid}`,
      '--network',
      this.security.allowNetwork ? 'bridge' : 'none',
      '-v',
      `${this.workspaceRoot}:${this.containerWorkdir}:rw`,
      '-w',
      workdir,
      '-e',
      'HOME=/tmp',
      '-e',
      'PYTHONDONTWRITEBYTECODE=1',
      '-e',
      'PYTHONNOUSERSITE=1',
    ];
    if (options.includeVerifier) {
      args.push('-e', `NATLANG_WORKSPACE=${this.containerWorkdir}`);
    }
    if (options.includeVerifier && this.verifierDir) {
      args.push(
        '-v',
        `${this.verifierDir}:/verifier:ro`,
        '-e',
        'NATLANG_VERIFIER_DIR=/verifier',
      );
    }
    if (options.includeVerifier && options.pyBootstrapDir) {
      args.push(
        '-v',
        `${options.pyBootstrapDir}:/natlang-py-bootstrap:ro`,
      );
    }
    const mountedContainerPaths = new Set<string>();
    for (const mount of this.workspaceSymlinkMounts) {
      if (mountedContainerPaths.has(mount.containerPath)) continue;
      mountedContainerPaths.add(mount.containerPath);
      args.push('-v', `${mount.hostPath}:${mount.containerPath}:ro`);
    }
    if (options.includeVerifier && options.extraReadOnlyMounts) {
      for (const mount of options.extraReadOnlyMounts) {
        if (mountedContainerPaths.has(mount.containerPath)) continue;
        mountedContainerPaths.add(mount.containerPath);
        args.push('-v', `${mount.hostPath}:${mount.containerPath}:ro`);
      }
    }
    for (const [k, v] of Object.entries(options.env ?? {})) {
      args.push('-e', `${k}=${v}`);
    }
    const pyBootstrapPrefix =
      options.includeVerifier && options.pyBootstrapDir
        ? 'export PYTHONPATH="/natlang-py-bootstrap${PYTHONPATH:+:$PYTHONPATH}"; '
        : '';
    args.push(
      this.image,
      'sh',
      '-c',
      `${pyBootstrapPrefix}if command -v bash >/dev/null 2>&1; then exec bash -c "$1"; else exec sh -c "$1"; fi`,
      'natlang-exec',
      command,
    );
    return args;
  }

  async exec(command: string, options: ExecOptions = {}): Promise<EnvironmentObservation> {
    const effectClass = options.effectClass ?? 'workspace_write';
    const blockReason = checkCommandPolicy(command, effectClass, this.security, {
      kernelNetworkIsolated: !this.security.allowNetwork,
      containerIsolated: true,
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

    const cwdRel = options.cwd
      ? resolveWorkspacePath(this.workspaceRoot, this.normalizeContainerPath(options.cwd, true)).rel
      : undefined;
    const containerName = `natlang-sbx-${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    this.activeContainers.add(containerName);
    let res;
    try {
      res = await runDocker(
        this.dockerArgs(command, { containerName, cwdRel, includeVerifier: false, env: options.env }),
        {
          timeoutMs: options.timeoutMs ?? this.security.maxCommandTimeoutMs,
          maxOutputBytes: this.security.maxOutputBytes,
          containerName,
        },
      );
    } finally {
      this.activeContainers.delete(containerName);
    }
    return {
      exitCode: res.exitCode,
      stdout: untrusted(res.stdout, `env:${this.id}:docker:stdout`),
      stderr: untrusted(res.stderr, `env:${this.id}:docker:stderr`),
      durationMs: res.durationMs,
      ...(res.timedOut ? { timedOut: true } : {}),
    };
  }

  async verify(verifierCommand?: string): Promise<EnvironmentVerifierResult> {
    sanitizeGitConfigForHost(this.workspaceRoot);
    scrubUntrustedPythonStartupFiles(this.workspaceRoot, this.backing.baselineFiles);
    if (this.verifierFn) return await this.verifierFn(this.workspaceRoot);
    const rawCmd = verifierCommand ?? this.verifierCommand;
    if (!rawCmd) throw new Error(`No verifierCommand or verifierFn configured for Docker environment "${this.id}".`);
    const prepared = prepareDockerVerifierCommand(rawCmd, this.workspaceRoot, this.containerWorkdir);
    const containerName = `natlang-sbx-${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const pyBootstrapDir = createTrustedPythonVerifierBootstrap();
    this.activeContainers.add(containerName);
    let res;
    try {
      res = await runDocker(
        this.dockerArgs(prepared.command, {
          containerName,
          includeVerifier: true,
          pyBootstrapDir,
          extraReadOnlyMounts: prepared.extraReadOnlyMounts,
        }),
        {
          timeoutMs: this.security.maxCommandTimeoutMs,
          maxOutputBytes: this.security.maxOutputBytes,
          containerName,
        },
      );
    } finally {
      this.activeContainers.delete(containerName);
      rmSync(pyBootstrapDir, { recursive: true, force: true });
    }
    const passed = res.exitCode === 0 && !res.timedOut;
    return {
      passed,
      score: passed ? 1 : 0,
      summary: passed
        ? 'Independent Docker verifier passed.'
        : `Independent Docker verifier failed (exit ${res.exitCode}${res.timedOut ? ', timed out' : ''}).`,
      exitCode: res.exitCode,
      stdout: res.stdout,
      stderr: res.stderr,
    };
  }

  async dispose(): Promise<void> {
    const active = [...this.activeContainers];
    this.activeContainers.clear();
    await Promise.all(active.map((name) => forceRemoveContainer(name)));
    await this.backing.dispose();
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
