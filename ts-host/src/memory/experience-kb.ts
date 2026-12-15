/**
 * Experience-KB policies and Stage-A formatting (`plans/NATLANG_COMPILER.md` §7, W4.1).
 *
 * Scopes: `natlang:global` | `domain:<domain>` | `pkg:<name>` | `group:<domain>` | `repo:<sha>` | `fn:<siteId>`.
 * The store, its index, held admission and retrieval (with `exclude_tasks` applied before top-k) have one
 * implementation: `ScopedExperienceKB` in `training/neuralese/natlang_neuralese/compiler/hkb_bridge.py` over
 * hindsight-kb. This module holds only the two policies, `whichScopes` and `worthRemembering`, as `pluggable` parts,
 * and the prompt formatting of what the store returned.
 */
import { pluggable, suppliedNl, type PluggableSetting } from '../runtime/pluggable.js';

export type ExperienceScope =
  | 'natlang:global'
  | `domain:${string}`
  | `pkg:${string}`
  | `group:${string}`
  | `repo:${string}`
  | `fn:${string}`;

const EXPERIENCE_SCOPE_RE = /^(?:natlang:global|(?:domain|pkg|group|repo|fn):[^\s\0]+)$/;

/** Validate whether a string is a supported Experience KB scope. */
export function isExperienceScope(scope: unknown): scope is ExperienceScope {
  return typeof scope === 'string' && EXPERIENCE_SCOPE_RE.test(scope);
}

/** True for shared scopes that affect multiple repos/workspaces (`global`, `domain`, `pkg`, `group`). */
export function isSharedExperienceScope(scope: ExperienceScope): boolean {
  return (
    scope === 'natlang:global'
    || scope.startsWith('domain:')
    || scope.startsWith('pkg:')
    || scope.startsWith('group:')
  );
}

/** One hit of `ScopedExperienceKB.retrieve` (`RetrievedExperience` there), in camelCase. */
export interface RetrievedExperience {
  recordId: string;
  scope: ExperienceScope;
  kind: 'success' | 'repair' | 'doc' | 'guidance';
  /** Demonstration or repair lesson (Stage A) or compacted summary (Stage B). */
  text: string;
  taskIds: readonly string[];
  compactedStateId?: string | null;
  similarity: number;
  /** Evidence weight normalized against the null mass. */
  weight: number;
}

export interface ScopeSelectionContext {
  siteId?: string;
  repoSha?: string;
  domain?: string;
  packages?: readonly string[];
  taskGroup?: string;
  includeGlobal?: boolean;
}

export function whichScopesCrisp(ctx: ScopeSelectionContext): ExperienceScope[] {
  const scopes: ExperienceScope[] = [];
  const push = (scope: ExperienceScope) => {
    if (!scopes.includes(scope)) scopes.push(scope);
  };
  if (ctx.includeGlobal ?? true) push('natlang:global');
  if (ctx.domain) push(`domain:${ctx.domain}`);
  if (ctx.taskGroup) push(`group:${ctx.taskGroup}`);
  if (ctx.packages?.length) {
    for (const pkg of ctx.packages) {
      const trimmed = pkg.trim();
      if (trimmed) push(`pkg:${trimmed}`);
    }
  }
  if (ctx.repoSha) push(`repo:${ctx.repoSha}`);
  if (ctx.siteId) push(`fn:${ctx.siteId}`);
  return scopes;
}

export function createWhichScopesPolicy(
  options: { mode?: PluggableSetting; nl?: (ctx: ScopeSelectionContext) => Promise<ExperienceScope[]> | ExperienceScope[] } = {},
): (ctx: ScopeSelectionContext) => Promise<ExperienceScope[]> {
  return pluggable({ crisp: whichScopesCrisp, nl: suppliedNl(options.nl, options.mode, 'crisp', 'kb:whichScopes') }, options.mode, {
    default: 'crisp',
    name: 'kb:whichScopes',
  });
}

export interface AdmissionCandidate {
  taskId: string;
  verifiedSuccess: boolean;
  wasRepairWin: boolean;
  heldExcluded: boolean;
  textLength: number;
}

export function worthRememberingCrisp(cand: AdmissionCandidate): boolean {
  if (cand.heldExcluded) return false;
  if (!cand.verifiedSuccess && !cand.wasRepairWin) return false;
  return cand.textLength > 0;
}

export function createWorthRememberingPolicy(
  options: { mode?: PluggableSetting; nl?: (cand: AdmissionCandidate) => Promise<boolean> | boolean } = {},
): (cand: AdmissionCandidate) => Promise<boolean> {
  return pluggable({ crisp: worthRememberingCrisp, nl: suppliedNl(options.nl, options.mode, 'crisp', 'kb:worthRemembering') }, options.mode, {
    default: 'crisp',
    name: 'kb:worthRemembering',
  });
}

/** Format Stage-A retrieved demonstrations and report the exact subset that fit within `maxChars`. */
export function formatStageADemonstrationsWithApplied(
  items: readonly RetrievedExperience[],
  maxChars = 4000,
): { text: string; applied: RetrievedExperience[] } {
  if (!items.length) return { text: '', applied: [] };
  const blocks: string[] = ['[RETRIEVED VERIFIED EXPERIENCE]'];
  const applied: RetrievedExperience[] = [];
  let used = blocks[0]!.length;
  for (let i = 0; i < items.length; i++) {
    const entry = items[i]!;
    const line = `\n(${i + 1}) [${entry.scope} | ${entry.kind} | w=${entry.weight.toFixed(2)}] ${entry.text}`;
    if (used + line.length > maxChars && i > 0) break;
    blocks.push(line);
    applied.push(entry);
    used += line.length;
  }
  return { text: blocks.join(''), applied };
}

/** Format Stage-A retrieved demonstrations (or Stage-B compacted references) for prompt injection. */
export function formatStageADemonstrations(items: readonly RetrievedExperience[], maxChars = 4000): string {
  return formatStageADemonstrationsWithApplied(items, maxChars).text;
}
