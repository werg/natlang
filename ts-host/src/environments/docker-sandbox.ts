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
import { resolve } from 'node:path';
import { untrusted, type Untrusted } from '../runtime/surface.js';
import { GitWorktreeEnvironment } from './git-worktree.js';
import { checkCommandPolicy, resolveWorkspacePath } from './security.js';
import {
  mergeSecurityPolicy,
  type EnvironmentNatlangService,
  type EnvironmentObservation,
  type EnvironmentVerifierResult,
  type ExecOptions,
  type ResettableEnvironment,
  type SecurityPolicy,
} from './types.js';

export type DockerSandboxEnvironmentOptions = {
  id?: string;
  sourceDir: string;
  /** Docker image to run commands inside (default `'python:3.12-slim'`). */
  image?: string;
  /** Memory limit passed to `docker run --memory` (default `'1g'`). */
  memoryLimit?: string;
  /** PID limit passed to `docker run --pids-limit` (default `256`). */
  pidsLimit?: number;
  tempRoot?: string;
  verifierCommand?: string;
  /** External verifier directory mounted read-only at `/verifier` ONLY during `verify()`. */
  verifierDir?: string;
  verifierFn?: (workspaceRoot: string) => Promise<EnvironmentVerifierResult> | EnvironmentVerifierResult;
  security?: Partial<SecurityPolicy>;
};

function runDocker(
  args: readonly string[],
  options: { timeoutMs: number; maxOutputBytes: number },
): Promise<{ exitCode: number; stdout: string; stderr: string; durationMs: number; timedOut: boolean }> {
  const started = Date.now();
  return new Promise((resolvePromise) => {
    const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    let outBytes = 0;
    let errBytes = 0;
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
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

export class DockerSandboxEnvironment implements ResettableEnvironment {
  readonly id: string;
  readonly kind = 'docker' as const;
  readonly workspaceRoot: string;
  readonly security: SecurityPolicy;
  readonly image: string;

  private readonly backing: GitWorktreeEnvironment;
  private readonly memoryLimit: string;
  private readonly pidsLimit: number;
  private readonly verifierCommand?: string;
  private readonly verifierDir?: string;
  private readonly verifierFn?: DockerSandboxEnvironmentOptions['verifierFn'];

  private constructor(
    backing: GitWorktreeEnvironment,
    image: string,
    memoryLimit: string,
    pidsLimit: number,
    security: SecurityPolicy,
    options: Pick<DockerSandboxEnvironmentOptions, 'verifierCommand' | 'verifierDir' | 'verifierFn'>,
  ) {
    this.backing = backing;
    this.id = backing.id;
    this.workspaceRoot = backing.workspaceRoot;
    this.image = image;
    this.memoryLimit = memoryLimit;
    this.pidsLimit = pidsLimit;
    this.security = security;
    this.verifierCommand = options.verifierCommand;
    this.verifierDir = options.verifierDir ? resolve(options.verifierDir) : undefined;
    this.verifierFn = options.verifierFn;
  }

  static async create(options: DockerSandboxEnvironmentOptions): Promise<DockerSandboxEnvironment> {
    const security = mergeSecurityPolicy(options.security);
    const backing = await GitWorktreeEnvironment.create({
      id: options.id,
      sourceDir: options.sourceDir,
      tempRoot: options.tempRoot,
      security,
    });
    return new DockerSandboxEnvironment(
      backing,
      options.image ?? 'python:3.12-slim',
      options.memoryLimit ?? '1g',
      options.pidsLimit ?? 256,
      security,
      {
        verifierCommand: options.verifierCommand,
        verifierDir: options.verifierDir,
        verifierFn: options.verifierFn,
      },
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

  async readFile(relPath: string): Promise<Untrusted<string>> {
    return this.backing.readFile(relPath);
  }

  async writeFile(relPath: string, content: string): Promise<void> {
    return this.backing.writeFile(relPath, content);
  }

  async listFiles(relDir?: string): Promise<string[]> {
    return this.backing.listFiles(relDir);
  }

  private dockerArgs(
    command: string,
    options: { cwdRel?: string; includeVerifier: boolean; env?: Record<string, string> },
  ): string[] {
    const uid = typeof process.getuid === 'function' ? process.getuid() : 1000;
    const gid = typeof process.getgid === 'function' ? process.getgid() : 1000;
    const workdir = options.cwdRel ? `/workspace/${options.cwdRel}` : '/workspace';
    const args = [
      'run',
      '--rm',
      '--init',
      '--cap-drop',
      'ALL',
      '--pids-limit',
      String(this.pidsLimit),
      '--memory',
      this.memoryLimit,
      '--user',
      `${uid}:${gid}`,
      '--network',
      this.security.allowNetwork ? 'bridge' : 'none',
      '-v',
      `${this.workspaceRoot}:/workspace:rw`,
      '-w',
      workdir,
      '-e',
      'HOME=/tmp',
      '-e',
      'PYTHONDONTWRITEBYTECODE=1',
    ];
    if (options.includeVerifier && this.verifierDir) {
      args.push(
        '-v',
        `${this.verifierDir}:/verifier:ro`,
        '-e',
        'NATLANG_VERIFIER_DIR=/verifier',
        '-e',
        'NATLANG_WORKSPACE=/workspace',
        '-e',
        'PYTHONPATH=/workspace',
      );
    }
    for (const [k, v] of Object.entries(options.env ?? {})) {
      args.push('-e', `${k}=${v}`);
    }
    args.push(this.image, 'sh', '-lc', command);
    return args;
  }

  async exec(command: string, options: ExecOptions = {}): Promise<EnvironmentObservation> {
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

    const cwdRel = options.cwd ? resolveWorkspacePath(this.workspaceRoot, options.cwd).rel : undefined;
    const res = await runDocker(
      this.dockerArgs(command, { cwdRel, includeVerifier: false, env: options.env }),
      {
        timeoutMs: options.timeoutMs ?? this.security.maxCommandTimeoutMs,
        maxOutputBytes: this.security.maxOutputBytes,
      },
    );
    return {
      exitCode: res.exitCode,
      stdout: untrusted(res.stdout, `env:${this.id}:docker:stdout`),
      stderr: untrusted(res.stderr, `env:${this.id}:docker:stderr`),
      durationMs: res.durationMs,
      ...(res.timedOut ? { timedOut: true } : {}),
    };
  }

  async verify(verifierCommand?: string): Promise<EnvironmentVerifierResult> {
    if (this.verifierFn) return await this.verifierFn(this.workspaceRoot);
    const cmd = verifierCommand ?? this.verifierCommand;
    if (!cmd) throw new Error(`No verifierCommand or verifierFn configured for Docker environment "${this.id}".`);
    const res = await runDocker(this.dockerArgs(cmd, { includeVerifier: true }), {
      timeoutMs: this.security.maxCommandTimeoutMs,
      maxOutputBytes: this.security.maxOutputBytes,
    });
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
    await this.backing.dispose();
  }

  asNatlangService(): EnvironmentNatlangService {
    return {
      readFile: (relPath) => this.readFile(relPath),
      writeFile: async (relPath, content) => {
        await this.writeFile(relPath, content);
        return { ok: true, path: relPath };
      },
      listFiles: (relDir) => this.listFiles(relDir),
      exec: (command, options) => this.exec(command, options),
      snapshot: (label) => this.snapshot(label),
      restore: async (snapshotId) => {
        await this.restore(snapshotId);
        return { ok: true, snapshotId };
      },
    };
  }
}
