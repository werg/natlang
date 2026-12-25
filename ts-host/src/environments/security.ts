/**
 * Independent crisp security enforcement for resettable environments.
 * Enforces workspace confinement, read-only path protection, allowed effect classes,
 * and command policy outside model judgment.
 */
import { existsSync, lstatSync, readlinkSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, normalize, relative, resolve, sep } from 'node:path';
import type { EffectClass, SecurityPolicy } from './types.js';

export class EnvironmentSecurityError extends Error {
  readonly code: 'PATH_ESCAPE' | 'READ_ONLY_PATH' | 'EFFECT_DISALLOWED' | 'COMMAND_BLOCKED';
  constructor(
    code: 'PATH_ESCAPE' | 'READ_ONLY_PATH' | 'EFFECT_DISALLOWED' | 'COMMAND_BLOCKED',
    message: string,
  ) {
    super(message);
    this.name = 'EnvironmentSecurityError';
    this.code = code;
  }
}

function normRel(p: string): string {
  return normalize(p).replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
}

function isEscapingRel(rel: string): boolean {
  return rel === '..' || rel.startsWith('../') || rel.startsWith('..\\') || isAbsolute(rel);
}

export type ResolveWorkspacePathOptions = {
  /**
   * Allow read-only resolution through pre-existing symlinks whose realpath lies outside
   * `workspaceRoot` (e.g. read-only benchmark fixtures mounted outside the workspace).
   * Lexical traversal (`..` / absolute paths outside root) and symlink loops are still rejected.
   * Never enable for write operations (`assertWritablePath` always rejects external symlinks).
   */
  allowExternalSymlinks?: boolean;
};

/** Resolve `relPath` strictly inside `workspaceRoot`, rejecting traversal and escaping symlinks. */
export function resolveWorkspacePath(
  workspaceRoot: string,
  relPath: string,
  options: ResolveWorkspacePathOptions = {},
): { abs: string; rel: string } {
  if (!relPath || relPath.includes('\0')) {
    throw new EnvironmentSecurityError('PATH_ESCAPE', 'Invalid empty or null-byte path.');
  }
  const rootReal = existsSync(workspaceRoot) ? realpathSync(workspaceRoot) : resolve(workspaceRoot);
  const candidate = isAbsolute(relPath) ? resolve(relPath) : resolve(rootReal, relPath);
  const rel = relative(rootReal, candidate);
  if (isEscapingRel(rel)) {
    throw new EnvironmentSecurityError('PATH_ESCAPE', `Path "${relPath}" escapes workspace root.`);
  }

  // Verify both existing ancestors and any dangling symlinks stay strictly inside rootReal
  // (unless read-only external symlink access is explicitly enabled for pre-existing fixtures).
  const allowExternal = options.allowExternalSymlinks === true;
  const assertWithinRoot = (targetPath: string, depth: number): void => {
    if (depth > 40) {
      throw new EnvironmentSecurityError('PATH_ESCAPE', `Symlink loop detected while resolving "${relPath}".`);
    }
    const targetRel = relative(rootReal, targetPath);
    if (!allowExternal && isEscapingRel(targetRel)) {
      throw new EnvironmentSecurityError('PATH_ESCAPE', `Symlink in "${relPath}" escapes workspace root.`);
    }
    let probe = targetPath;
    while (!existsSync(probe)) {
      try {
        if (lstatSync(probe).isSymbolicLink()) {
          const linkTarget = readlinkSync(probe);
          const resolvedLink = isAbsolute(linkTarget) ? resolve(linkTarget) : resolve(dirname(probe), linkTarget);
          assertWithinRoot(resolvedLink, depth + 1);
          return;
        }
      } catch (err) {
        if (err instanceof EnvironmentSecurityError) throw err;
        // ENOENT: keep walking up to nearest existing ancestor.
      }
      const parent = dirname(probe);
      if (parent === probe) break;
      probe = parent;
    }
    if (existsSync(probe)) {
      const probeReal = realpathSync(probe);
      const realRel = relative(rootReal, probeReal);
      if (!allowExternal && isEscapingRel(realRel)) {
        throw new EnvironmentSecurityError('PATH_ESCAPE', `Symlink in "${relPath}" escapes workspace root.`);
      }
    }
  };
  assertWithinRoot(candidate, 0);

  return { abs: candidate, rel: rel.split(sep).join('/') };
}

/** Reject writes targeting protected or read-only paths (such as `.git` or mounted verifiers). */
export function assertWritablePath(
  workspaceRoot: string,
  relPath: string,
  policy: SecurityPolicy,
): { abs: string; rel: string } {
  assertEffectAllowed('workspace_write', policy);
  const resolved = resolveWorkspacePath(workspaceRoot, relPath);
  const target = normRel(resolved.rel);
  for (const ro of policy.readOnlyPaths) {
    const protectedPrefix = normRel(ro);
    if (!protectedPrefix) continue;
    if (target === protectedPrefix || target.startsWith(`${protectedPrefix}/`)) {
      throw new EnvironmentSecurityError(
        'READ_ONLY_PATH',
        `Write to protected read-only path "${resolved.rel}" is blocked.`,
      );
    }
  }
  return resolved;
}

/** Deterministically enforce allowed effect classes outside model judgment. */
export function assertEffectAllowed(effectClass: EffectClass, policy: SecurityPolicy): void {
  if (!policy.allowedEffects.includes(effectClass)) {
    throw new EnvironmentSecurityError(
      'EFFECT_DISALLOWED',
      `Effect class "${effectClass}" is not allowed by this sandbox policy (allowed: ${policy.allowedEffects.join(', ')}).`,
    );
  }
}

const NETWORK_COMMAND_RE = /\b(?:curl|wget|nc|netcat|ssh|scp|rsync|ftp|sftp|telnet)\b/;

/** Sensitive host-side verifier / held-out path indicators blocked during host-executed git-mode commands. */
const HOST_VERIFIER_OR_HOLDOUT_PATTERNS: readonly RegExp[] = [
  /(?:^|[\s"'=:(])\/verifier(?:\/|[\s"'`):;]|$)/,
  /\bNATLANG_VERIFIER_DIR\b/,
  /(?:^|[\s"'=:(])\/proc\/(?:self|\d+)\/environ\b/,
  /(?:^|[\s"'=:(])\/(?:[^\s"'`]*\/)?(?:verifier|verifiers|heldout|held_out|holdout|test_fixtures|ground_truth|answer_key|answers|exclusions\.json)(?:\/|\.|\s|["'`)]|$)/i,
];

function extractAbsolutePaths(command: string): string[] {
  const matches = command.match(/(?:^|[\s"'=:(])(\/[^\s"'`;|&<>)]+)/g) ?? [];
  return matches.map((m) => m.replace(/^[\s"'=:(]+/, '').trim()).filter(Boolean);
}

function isWithinDirectory(targetPath: string, rootDir: string): boolean {
  const rel = relative(resolve(rootDir), resolve(targetPath));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

export type CommandPolicyOptions = {
  /** True when OS/container isolation (e.g. Docker `--network none`) enforces network denial at the kernel boundary. */
  kernelNetworkIsolated?: boolean;
  /** True when execution runs inside an isolated container filesystem rather than directly on the host. */
  containerIsolated?: boolean;
  /** Workspace root allowed for host-side git-mode commands. */
  workspaceRoot?: string;
  /** Explicit host paths (such as `verifierDir`, `sourceDir`, or held-out directories) that git-mode commands may never read or access. */
  protectedHostPaths?: readonly string[];
};

/** Inspect a shell command against policy before running it. Returns a block reason or `null` if allowed. */
export function checkCommandPolicy(
  command: string,
  effectClass: EffectClass,
  policy: SecurityPolicy,
  options: CommandPolicyOptions = {},
): string | null {
  if (!policy.allowedEffects.includes(effectClass)) {
    return `Effect class "${effectClass}" is disallowed by sandbox policy.`;
  }
  if (!policy.allowNetwork && !options.kernelNetworkIsolated && NETWORK_COMMAND_RE.test(command)) {
    return 'Network commands are blocked by sandbox policy (allowNetwork=false).';
  }
  for (const pattern of policy.blockedCommandPatterns) {
    if (pattern.test(command)) {
      return `Command matched blocked security pattern: ${pattern.source}`;
    }
  }
  if (!options.containerIsolated) {
    const protectedDirs = (options.protectedHostPaths ?? []).filter((p): p is string => Boolean(p && p.trim())).map((p) => resolve(p));
    for (const dir of protectedDirs) {
      if (command.includes(dir)) {
        return `Command references protected host path outside the task workspace ("${dir}").`;
      }
    }
    const workspaceRoot = options.workspaceRoot ? resolve(options.workspaceRoot) : undefined;
    const absPaths = extractAbsolutePaths(command);
    for (const absPath of absPaths) {
      const resolvedAbs = resolve(absPath);
      if (workspaceRoot && isWithinDirectory(resolvedAbs, workspaceRoot)) continue;
      for (const dir of protectedDirs) {
        if (isWithinDirectory(resolvedAbs, dir) || isWithinDirectory(dir, resolvedAbs)) {
          return `Command accesses protected host path "${absPath}" outside the task workspace.`;
        }
      }
    }
    for (const pat of HOST_VERIFIER_OR_HOLDOUT_PATTERNS) {
      const m = pat.exec(command);
      if (!m) continue;
      const matchedAbs = extractAbsolutePaths(m[0]);
      if (workspaceRoot && matchedAbs.length > 0 && matchedAbs.every((p) => isWithinDirectory(p, workspaceRoot))) {
        continue;
      }
      return 'Command attempts to read verifier, held-out, or host environment paths outside the task repository.';
    }
    // Block parent-directory traversal aimed at verifier/held-out/sibling host directories in git mode.
    if (/(?:^|[\s"'=:(])(?:\.\.\/)+(?:[^\s"'`]*(?:verifier|heldout|held_out|holdout|test_fixtures|ground_truth|answers|exclusions)|etc\/|proc\/)/i.test(command)) {
      return 'Command attempts parent-directory traversal outside the task workspace.';
    }
  }
  return null;
}
