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
    const guidance = /^\/(?:var\/)?tmp(?:\/|$)/.test(relPath)
      ? ' Use a workspace-relative path such as ".scratch/..." or read workspace files directly via await read("context.txt").'
      : ' Use a workspace-relative path such as ".scratch/..." or read workspace files directly via await read("context.txt").';
    throw new EnvironmentSecurityError('PATH_ESCAPE', `Path "${relPath}" escapes workspace root.${guidance}`);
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

type ShellToken = {
  raw: string;
  unquoted: string;
  quoted: boolean;
};

const DELIMITER_FLAGS = new Set(['-F', '-d', '--delimiter', '--field-separator']);
const SED_EXPR_FLAGS = new Set(['-e', '--expression']);
const SED_FILE_FLAGS = new Set(['-f', '--file']);
const AWK_COMMANDS = new Set(['awk', 'gawk', 'mawk', 'nawk']);

/** Split a shell command into pipeline/statement segments respecting quotes and escapes. */
function splitShellSegments(command: string): string[] {
  const segments: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  let escape = false;
  for (let i = 0; i < command.length; i++) {
    const ch = command[i]!;
    if (escape) {
      cur += ch;
      escape = false;
      continue;
    }
    if (quote === "'") {
      cur += ch;
      if (ch === "'") quote = null;
      continue;
    }
    if (ch === '\\') {
      cur += ch;
      escape = true;
      continue;
    }
    if (quote === '"') {
      cur += ch;
      if (ch === '"') quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      cur += ch;
      quote = ch;
      continue;
    }
    if (ch === ';' || ch === '|' || ch === '&' || ch === '\n') {
      if (cur.trim()) segments.push(cur.trim());
      cur = '';
      if ((ch === '|' || ch === '&') && command[i + 1] === ch) i++;
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) segments.push(cur.trim());
  return segments;
}

/** Tokenize one simple shell command into argument tokens while preserving quote metadata. */
function tokenizeShellSegment(segment: string): ShellToken[] {
  const tokens: ShellToken[] = [];
  let raw = '';
  let unquoted = '';
  let quoted = false;
  let quote: '"' | "'" | null = null;
  let escape = false;
  const flush = () => {
    if (raw.length > 0) {
      tokens.push({ raw, unquoted, quoted });
      raw = '';
      unquoted = '';
      quoted = false;
    }
  };
  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i]!;
    if (escape) {
      raw += ch;
      unquoted += ch;
      escape = false;
      continue;
    }
    if (quote === "'") {
      raw += ch;
      if (ch === "'") quote = null;
      else unquoted += ch;
      continue;
    }
    if (ch === '\\') {
      raw += ch;
      escape = true;
      continue;
    }
    if (quote === '"') {
      raw += ch;
      if (ch === '"') quote = null;
      else unquoted += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      raw += ch;
      quote = ch;
      quoted = true;
      continue;
    }
    if (/\s/.test(ch)) {
      flush();
      continue;
    }
    raw += ch;
    unquoted += ch;
  }
  flush();
  return tokens;
}

/** Remove `sed` substitution/transliteration expressions (`s/.../.../`, `y/.../.../`) whose `/` delimiters are not paths. */
function stripSedSubstitutionDelimiters(expr: string): string {
  // Strip common slash-delimited `s/pattern/replacement/flags` and `y/src/dst/` clauses, plus `/regex/` addresses.
  return expr
    .replace(/(?:^|[;\s{}!])(?:\d+(?:,\d+)?|\/(?:\\.|[^/])*\/)?\s*[sy]\/(?:\\.|[^/])*\/(?:\\.|[^/])*\/[a-zA-Z0-9]*/g, ' ')
    .replace(/(?:^|[;\s{}!])\/(?:\\.|[^/])+\//g, ' ');
}

/** Extract real multi-segment absolute paths from an expression or compound token (ignoring bare `/` or `//` and URLs). */
function extractMultiSegmentAbsPaths(text: string): string[] {
  const withoutUrls = text.replace(/[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\s"'`;|&<>)]*/g, ' ');
  const matches = withoutUrls.match(/(?:^|[\s"'=:(<>])(\/+[^\s"'`;|&<>)\/]+(?:\/[^\s"'`;|&<>)]*)*)/g) ?? [];
  return matches
    .map((m) => m.replace(/^[\s"'=:(<>]+/, '').trim())
    .filter((p) => p.length > 1 && !/^\/+$/.test(p));
}

export function extractAbsolutePaths(command: string): string[] {
  const out: string[] = [];
  for (const segment of splitShellSegments(command)) {
    const tokens = tokenizeShellSegment(segment);
    if (!tokens.length) continue;

    // Identify the command verb (skipping leading VAR=val env assignments).
    let cmdIdx = 0;
    while (cmdIdx < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[cmdIdx]!.unquoted)) {
      const assignVal = tokens[cmdIdx]!.unquoted.slice(tokens[cmdIdx]!.unquoted.indexOf('=') + 1);
      if (/^\/+$/.test(assignVal)) out.push('/');
      else out.push(...extractMultiSegmentAbsPaths(assignVal));
      cmdIdx++;
    }
    const cmdName = cmdIdx < tokens.length ? tokens[cmdIdx]!.unquoted.replace(/^.*\//, '') : '';
    const isSed = cmdName === 'sed' || cmdName === 'gsed';
    const isAwk = AWK_COMMANDS.has(cmdName);
    let sedSawScriptFlag = false;
    let sedConsumedPositionalScript = false;
    let awkSawFileFlag = false;
    let awkConsumedPositionalScript = false;

    for (let i = cmdIdx; i < tokens.length; i++) {
      const tok = tokens[i]!;
      const prev = i > cmdIdx ? tokens[i - 1]!.unquoted : '';
      const val = tok.unquoted;

      if (i === cmdIdx) {
        if (val.startsWith('/')) out.push(...extractMultiSegmentAbsPaths(val));
        continue;
      }

      if (isSed) {
        if (SED_EXPR_FLAGS.has(val) || SED_FILE_FLAGS.has(val)) {
          sedSawScriptFlag = true;
          continue;
        }
        if (SED_EXPR_FLAGS.has(prev)) {
          out.push(...extractMultiSegmentAbsPaths(stripSedSubstitutionDelimiters(val)));
          continue;
        }
        if (
          !sedSawScriptFlag &&
          !sedConsumedPositionalScript &&
          !val.startsWith('-')
        ) {
          sedConsumedPositionalScript = true;
          out.push(...extractMultiSegmentAbsPaths(stripSedSubstitutionDelimiters(val)));
          continue;
        }
      }

      if (isAwk) {
        if (val === '-f' || val === '--file') {
          awkSawFileFlag = true;
          continue;
        }
        if (
          !awkSawFileFlag &&
          !awkConsumedPositionalScript &&
          !val.startsWith('-') &&
          !DELIMITER_FLAGS.has(prev) &&
          prev !== '-v'
        ) {
          awkConsumedPositionalScript = true;
          // Inside an awk script, only quoted string literals with real path segments can reference host files.
          for (const lit of val.matchAll(/"([^"]*)"|'([^']*)'/g)) {
            const inner = lit[1] ?? lit[2] ?? '';
            out.push(...extractMultiSegmentAbsPaths(inner));
          }
          continue;
        }
      }

      // Skip delimiter characters (e.g. `awk -F /`, `cut -d /`, `tr / _`).
      if (/^\/+$/.test(val)) {
        if (DELIMITER_FLAGS.has(prev) || cmdName === 'tr') continue;
        out.push('/');
        continue;
      }

      // Handle `--flag=/` or `KEY=/`
      if (/^[^/\s]+=\/+$/.test(val)) {
        const flagName = val.slice(0, val.indexOf('='));
        if (!DELIMITER_FLAGS.has(flagName)) out.push('/');
        continue;
      }

      // Normal argument token: extract any real multi-segment absolute paths (skipping URLs and bare `//`).
      out.push(...extractMultiSegmentAbsPaths(val));
    }
  }
  return out;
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
