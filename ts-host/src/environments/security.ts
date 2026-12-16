/**
 * Independent crisp security enforcement for resettable environments.
 * Enforces workspace confinement, read-only path protection, allowed effect classes,
 * and command policy outside model judgment.
 */
import { existsSync, realpathSync } from 'node:fs';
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

/** Resolve `relPath` strictly inside `workspaceRoot`, rejecting traversal and escaping symlinks. */
export function resolveWorkspacePath(workspaceRoot: string, relPath: string): { abs: string; rel: string } {
  if (!relPath || relPath.includes('\0')) {
    throw new EnvironmentSecurityError('PATH_ESCAPE', 'Invalid empty or null-byte path.');
  }
  const rootReal = existsSync(workspaceRoot) ? realpathSync(workspaceRoot) : resolve(workspaceRoot);
  const candidate = isAbsolute(relPath) ? resolve(relPath) : resolve(rootReal, relPath);
  const rel = relative(rootReal, candidate);
  if (rel.startsWith('..') || isAbsolute(rel)) {
    throw new EnvironmentSecurityError('PATH_ESCAPE', `Path "${relPath}" escapes workspace root.`);
  }

  // Check nearest existing ancestor via realpath so symlinks inside the workspace cannot escape root.
  let probe = candidate;
  while (!existsSync(probe)) {
    const parent = dirname(probe);
    if (parent === probe) break;
    probe = parent;
  }
  if (existsSync(probe)) {
    const probeReal = realpathSync(probe);
    const realRel = relative(rootReal, probeReal);
    if (realRel.startsWith('..') || isAbsolute(realRel)) {
      throw new EnvironmentSecurityError('PATH_ESCAPE', `Symlink in "${relPath}" escapes workspace root.`);
    }
  }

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

export type CommandPolicyOptions = {
  /** True when OS/container isolation (e.g. Docker `--network none`) enforces network denial at the kernel boundary. */
  kernelNetworkIsolated?: boolean;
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
  return null;
}
