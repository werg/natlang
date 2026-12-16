/**
 * Resettable `EnvironmentService` types & independent crisp security policy.
 *
 * Every external observation (stdout, stderr, file contents from untrusted repos/worlds)
 * enters NatLang wrapped in `Untrusted<string>`, AND security boundaries (workspace containment,
 * read-only verifier isolation, network isolation, allowed effects) are enforced deterministically
 * in crisp runtime code independent of model judgment.
 */
import type { Untrusted } from '../runtime/surface.js';

export type EffectClass = 'read' | 'workspace_write' | 'external_side_effect' | 'irreversible';

export type SecurityPolicy = {
  /** Default false: containers run with `--network none` and host sandboxes block network commands. */
  allowNetwork: boolean;
  /** Effect classes permitted for agent-invoked actions. Defaults to `['read', 'workspace_write']`. */
  allowedEffects: readonly EffectClass[];
  /** Relative paths inside the workspace that the agent may read (or not) but NEVER modify. */
  readOnlyPaths: readonly string[];
  /** Extra command patterns blocked unconditionally before execution. */
  blockedCommandPatterns: readonly RegExp[];
  /** Per-command execution timeout in milliseconds (default 60_000). */
  maxCommandTimeoutMs: number;
  /** Max captured stdout/stderr bytes per command (default 256 KiB). */
  maxOutputBytes: number;
};

export const DEFAULT_SECURITY_POLICY: SecurityPolicy = {
  allowNetwork: false,
  allowedEffects: ['read', 'workspace_write'],
  readOnlyPaths: ['.git'],
  blockedCommandPatterns: [
    /\brm\s+-[a-zA-Z]*r[a-zA-Z]*f[a-zA-Z]*\s+\/(?:\s|$)/,
    /\bgit\s+push\b/,
    /\bmkfs\b/,
    /\bdd\s+if=/,
  ],
  maxCommandTimeoutMs: 60_000,
  maxOutputBytes: 256 * 1024,
};

export type ExecOptions = {
  effectClass?: EffectClass;
  timeoutMs?: number;
  cwd?: string;
  env?: Record<string, string>;
};

export type EnvironmentObservation = {
  exitCode: number;
  stdout: Untrusted<string>;
  stderr: Untrusted<string>;
  durationMs: number;
  timedOut?: boolean;
  blocked?: boolean;
  blockReason?: string;
};

export type EnvironmentVerifierResult = {
  passed: boolean;
  score: number;
  criticalFailure?: boolean;
  summary: string;
  exitCode?: number;
  stdout?: string;
  stderr?: string;
  details?: Record<string, unknown>;
};

/** NatLang-facing host service exposed to `.nl` functions inside `runtime.services`. */
export type WriteFileInput = string | { path?: string; relPath?: string; file?: string; content?: string | string[]; text?: string | string[] };

export type EnvironmentNatlangService = {
  readFile: (relPath: string) => Promise<Untrusted<string>>;
  writeFile: (relPath: WriteFileInput, content?: string | string[]) => Promise<{ ok: true; path: string }>;
  listFiles: (relDir?: string | { dir?: string; path?: string }) => Promise<string[]>;
  chmod?: (relPath: string, mode: number | string) => Promise<{ ok: true; path: string; mode: number }>;
  mkdir?: (relPath: string) => Promise<{ ok: true; path: string }>;
  exists?: (relPath: string) => Promise<boolean>;
  exec: (command: string, options?: ExecOptions) => Promise<EnvironmentObservation>;
  snapshot: (label?: string) => Promise<string>;
  restore: (snapshotId: string) => Promise<{ ok: true; snapshotId: string }>;
};

export interface ResettableEnvironment {
  readonly id: string;
  readonly kind: 'git-worktree' | 'docker' | 'custom';
  readonly workspaceRoot: string;
  readonly security: SecurityPolicy;

  /** Reset workspace state cleanly back to its exact initial baseline for true counterfactuals. */
  reset(): Promise<void>;
  /** Capture a restorable state snapshot and return its snapshot id. */
  snapshot(label?: string): Promise<string>;
  /** Restore workspace state cleanly to a previously captured snapshot id. */
  restore(snapshotId: string): Promise<void>;

  readFile(relPath: string): Promise<Untrusted<string>>;
  writeFile(relPath: string, content: string): Promise<void>;
  listFiles(relDir?: string | { dir?: string; path?: string }): Promise<string[]>;
  exec(command: string, options?: ExecOptions): Promise<EnvironmentObservation>;

  /** Run the independent, read-only verifier outside the agent's writable boundary. */
  verify(verifierCommand?: string): Promise<EnvironmentVerifierResult>;
  dispose(): Promise<void>;
  asNatlangService(): EnvironmentNatlangService;
}

export function mergeSecurityPolicy(partial?: Partial<SecurityPolicy>): SecurityPolicy {
  return {
    allowNetwork: partial?.allowNetwork ?? DEFAULT_SECURITY_POLICY.allowNetwork,
    allowedEffects: partial?.allowedEffects ?? DEFAULT_SECURITY_POLICY.allowedEffects,
    readOnlyPaths: [...new Set([...DEFAULT_SECURITY_POLICY.readOnlyPaths, ...(partial?.readOnlyPaths ?? [])])],
    blockedCommandPatterns: [
      ...DEFAULT_SECURITY_POLICY.blockedCommandPatterns,
      ...(partial?.blockedCommandPatterns ?? []),
    ],
    maxCommandTimeoutMs: partial?.maxCommandTimeoutMs ?? DEFAULT_SECURITY_POLICY.maxCommandTimeoutMs,
    maxOutputBytes: partial?.maxOutputBytes ?? DEFAULT_SECURITY_POLICY.maxOutputBytes,
  };
}
