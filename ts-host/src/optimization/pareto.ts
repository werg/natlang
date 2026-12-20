import { fingerprint } from '../adaptation/identity.js';
import { pairedChanges } from '../evaluation/report.js';
import type { EvaluationBatch, EvaluationCase, EvaluationResult } from '../evaluation/types.js';

export type InterventionKind =
  | 'baseline'
  | 'memory-probe'
  | 'instruction'
  | 'examples'
  | 'structural'
  | 'soft-prompt'
  | 'adapter'
  | 'decision-compile'
  | 'crisp-promote'
  | 'skill-transfer'
  | 'fit';

export type PairedBootstrapCI = {
  meanDelta: number;
  lower95: number;
  upper95: number;
  groups: number;
  samples: number;
};

export type ParetoEntry = {
  id: string;
  label: string;
  interventionKind: InterventionKind;
  examplesCount: number;
  quality: number;
  gatesPassed: boolean;
  /** Serving cost relative to baseline (mean model calls ratio, or latency ratio when calls are zero). */
  servingCostMultiplier: number;
  meanModelCalls: number;
  meanLatencyMs: number;
  meanTokens: number | null;
  /** Cumulative frontier/reflection calls spent up to producing this candidate. */
  frontierCallsSpent: number;
  /** Wall-clock fitting/compilation ms spent producing this candidate. */
  trainingMs: number;
  pairedDelta: number | null;
  pairedCI95: PairedBootstrapCI | null;
  regressions: number;
  improvements: number;
  /** True when no other eligible entry dominates this candidate on quality and servingCostMultiplier. */
  paretoOptimal: boolean;
  /** Optional metadata (e.g., memory-probe diagnostic verdict or structural patch digest). */
  meta?: Readonly<Record<string, unknown>>;
};

export type ScreenSelection = {
  caseIds: readonly string[];
  failingIds: readonly string[];
  canaryIds: readonly string[];
  isFullSplit: boolean;
};

const isVerified = (r: EvaluationResult): boolean =>
  r.status === 'scored' && r.outcome.kind === 'returned' && r.quality === 1 && Object.values(r.gates).every(Boolean);

/** Deterministic PRNG (Mulberry32) for reproducible canary selection and group-level bootstrap CIs. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Two-tier sequential screening: selects all currently failing cases, any explicit focus cases,
 * plus a deterministic canary slice of currently passing cases across distinct source groups so
 * candidate screening catches regressions in a fraction of full-split cost.
 */
export function selectScreenCases(
  trainCases: readonly EvaluationCase[],
  currentBatch: EvaluationBatch,
  options: { canaryCount?: number; focusIds?: readonly string[]; minFullThreshold?: number } = {},
): ScreenSelection {
  const minFull = options.minFullThreshold ?? 6;
  const allIds = trainCases.map((c) => c.id);
  if (trainCases.length <= minFull) {
    return { caseIds: allIds, failingIds: [], canaryIds: [], isFullSplit: true };
  }
  const byId = new Map(currentBatch.results.map((r) => [r.caseId, r]));
  const failingIds: string[] = [];
  const passing: EvaluationCase[] = [];
  for (const tc of trainCases) {
    const r = byId.get(tc.id);
    if (!r || !isVerified(r)) failingIds.push(tc.id);
    else passing.push(tc);
  }
  const focusSet = new Set(options.focusIds ?? []);
  const canaryCount = Math.max(1, options.canaryCount ?? Math.min(4, Math.ceil(passing.length * 0.25)));

  // Pick passing canaries deterministically, preferring distinct source groups first.
  const orderedPassing = [...passing].sort((a, b) => fingerprint(a.id).localeCompare(fingerprint(b.id)));
  const canaryIds: string[] = [];
  const seenGroups = new Set<string>();
  for (const tc of orderedPassing) {
    if (focusSet.has(tc.id)) continue;
    if (canaryIds.length >= canaryCount) break;
    if (!seenGroups.has(tc.group)) {
      canaryIds.push(tc.id);
      seenGroups.add(tc.group);
    }
  }
  for (const tc of orderedPassing) {
    if (canaryIds.length >= canaryCount) break;
    if (!focusSet.has(tc.id) && !canaryIds.includes(tc.id)) canaryIds.push(tc.id);
  }

  const combined = [...new Set([...failingIds, ...focusSet, ...canaryIds])];
  const isFullSplit = combined.length >= trainCases.length;
  return {
    caseIds: isFullSplit ? allIds : combined,
    failingIds,
    canaryIds,
    isFullSplit,
  };
}

/**
 * Paired 95% bootstrap confidence interval resampling whole source groups (`case.group`).
 * Matches the group-clustered confirmation protocol in `plans/neuralese/TEACHING_LOCAL_MODELS.md`.
 */
export function pairedBootstrapCI(
  baseline: EvaluationBatch,
  candidate: EvaluationBatch,
  cases: readonly EvaluationCase[],
  options: { samples?: number; seed?: number } = {},
): PairedBootstrapCI | null {
  const changes = pairedChanges(baseline, candidate).filter((c) => c.delta !== null);
  return pairedGroupCI(changes, cases, options);
}
export function pairedGroupCI(
  changes: readonly { caseId: string; delta: number | null }[],
  cases: readonly EvaluationCase[],
  options: { samples?: number; seed?: number } = {},
): PairedBootstrapCI | null {
  if (changes.some((c) => c.delta === null || !Number.isFinite(c.delta))) return null;
  if (!changes.length) return null;
  const groupOf = new Map(cases.map((c) => [c.id, c.group]));
  const byGroup = new Map<string, number[]>();
  for (const ch of changes) {
    const g = groupOf.get(ch.caseId) ?? ch.caseId;
    const list = byGroup.get(g) ?? [];
    list.push(ch.delta!);
    byGroup.set(g, list);
  }
  // The evaluator reports the mean over cases. Resample whole source groups
  // while retaining every case's weight, including for unequal group sizes.
  const groups = [...byGroup.values()].map((vals) => ({ sum: vals.reduce((s, v) => s + v, 0), size: vals.length }));
  const n = groups.length;
  if (n < 2) return null;
  const meanDelta = groups.reduce((s, g) => s + g.sum, 0) / changes.length;
  const samples = Math.max(100, options.samples ?? 1000);
  const rand = mulberry32(options.seed ?? 1337);
  const means = new Float64Array(samples);
  for (let s = 0; s < samples; s++) {
    let sum = 0,
      count = 0;
    for (let i = 0; i < n; i++) {
      const group = groups[Math.floor(rand() * n)]!;
      sum += group.sum;
      count += group.size;
    }
    means[s] = sum / count;
  }
  means.sort();
  const lo = means[Math.floor(0.025 * (samples - 1))]!;
  const hi = means[Math.floor(0.975 * (samples - 1))]!;
  return {
    meanDelta: Number(meanDelta.toFixed(4)),
    lower95: Number(lo.toFixed(4)),
    upper95: Number(hi.toFixed(4)),
    groups: n,
    samples,
  };
}

function batchStats(batch: EvaluationBatch): {
  quality: number;
  meanModelCalls: number;
  meanLatencyMs: number;
  meanTokens: number | null;
} {
  const rows = batch.results;
  const n = Math.max(1, rows.length);
  const quality = batch.quality ?? 0;
  const meanModelCalls = rows.reduce((s, r) => s + r.usage.modelCalls, 0) / n;
  const meanLatencyMs = rows.reduce((s, r) => s + r.latencyMs, 0) / n;
  const allTokensKnown =
    rows.length > 0 && rows.every((r) => r.usage.inputTokens !== null && r.usage.outputTokens !== null);
  const meanTokens = allTokensKnown
    ? rows.reduce((s, r) => s + (r.usage.inputTokens ?? 0) + (r.usage.outputTokens ?? 0), 0) / n
    : null;
  return {
    quality: Number(quality.toFixed(4)),
    meanModelCalls: Number(meanModelCalls.toFixed(3)),
    meanLatencyMs: Number(meanLatencyMs.toFixed(2)),
    meanTokens: meanTokens === null ? null : Number(meanTokens.toFixed(1)),
  };
}

/**
 * Live 3-axis Pareto frontier ledger (quality, serving cost multiplier, frontier adaptation spend).
 */
export class ParetoLedger {
  private readonly entries: ParetoEntry[] = [];
  private baselineBatch: EvaluationBatch | null = null;
  private baselineCalls = 1;
  private baselineLatency = 1;

  record(input: {
    id: string;
    label: string;
    interventionKind: InterventionKind;
    batch: EvaluationBatch;
    cases: readonly EvaluationCase[];
    examplesCount?: number;
    frontierCallsSpent?: number;
    trainingMs?: number;
    meta?: Readonly<Record<string, unknown>>;
  }): ParetoEntry {
    const stats = batchStats(input.batch);
    if (!this.baselineBatch || input.interventionKind === 'baseline') {
      if (!this.baselineBatch || input.batch.results.length > this.baselineBatch.results.length) {
        this.baselineBatch = input.batch;
        this.baselineCalls = Math.max(1e-6, stats.meanModelCalls);
        this.baselineLatency = Math.max(1e-6, stats.meanLatencyMs);
      }
    }
    const servingCostMultiplier =
      stats.meanModelCalls > 0 || this.baselineCalls > 1e-5
        ? Number((stats.meanModelCalls / this.baselineCalls).toFixed(3))
        : Number((stats.meanLatencyMs / this.baselineLatency).toFixed(3));

    const isBase = input.batch === this.baselineBatch;
    const changes = isBase ? [] : pairedChanges(this.baselineBatch!, input.batch);
    const regressions = changes.filter((c) => c.delta !== null && c.delta < 0).length;
    const improvements = changes.filter((c) => c.delta !== null && c.delta > 0).length;
    const ci = isBase ? null : pairedBootstrapCI(this.baselineBatch!, input.batch, input.cases);

    const entry: ParetoEntry = {
      id: input.id,
      label: input.label,
      interventionKind: input.interventionKind,
      examplesCount: input.examplesCount ?? input.cases.filter((c) => c.split === 'train').length,
      quality: stats.quality,
      gatesPassed: input.batch.gatesPassed,
      servingCostMultiplier,
      meanModelCalls: stats.meanModelCalls,
      meanLatencyMs: stats.meanLatencyMs,
      meanTokens: stats.meanTokens,
      frontierCallsSpent: input.frontierCallsSpent ?? 0,
      trainingMs: input.trainingMs ?? 0,
      pairedDelta: ci
        ? ci.meanDelta
        : isBase
          ? 0
          : changes.length && changes.every((c) => c.delta !== null)
            ? Number((changes.reduce((sum, c) => sum + c.delta!, 0) / changes.length).toFixed(4))
            : null,
      pairedCI95: ci,
      regressions,
      improvements,
      paretoOptimal: false,
      ...(input.meta ? { meta: input.meta } : {}),
    };

    const existing = this.entries.findIndex((e) => e.id === entry.id);
    if (existing >= 0) this.entries[existing] = entry;
    else this.entries.push(entry);
    this.recomputeFrontier();
    return this.entries.find((e) => e.id === entry.id)!;
  }

  private recomputeFrontier(): void {
    for (const a of this.entries) {
      if (a.meta?.screenRejected || a.regressions || !a.gatesPassed) {
        a.paretoOptimal = false;
        continue;
      }
      let dominated = false;
      for (const b of this.entries) {
        if (a === b || b.meta?.screenRejected || b.regressions || !b.gatesPassed || a.examplesCount !== b.examplesCount)
          continue;
        // b dominates a if b has >= quality AND <= servingCostMultiplier AND <= frontier calls and fitting time, strictly better on >= 1 axis
        const geQuality = b.quality >= a.quality;
        const leCost = b.servingCostMultiplier <= a.servingCostMultiplier;
        const leSpend = b.frontierCallsSpent <= a.frontierCallsSpent && b.trainingMs <= a.trainingMs;
        const strict =
          b.quality > a.quality ||
          b.servingCostMultiplier < a.servingCostMultiplier ||
          b.frontierCallsSpent < a.frontierCallsSpent ||
          b.trainingMs < a.trainingMs;
        if (geQuality && leCost && leSpend && strict) {
          dominated = true;
          break;
        }
      }
      a.paretoOptimal = !dominated;
    }
  }

  snapshot(): readonly ParetoEntry[] {
    return this.entries.map((e) => ({ ...e }));
  }

  frontier(): readonly ParetoEntry[] {
    return this.entries.filter((e) => e.paretoOptimal).map((e) => ({ ...e }));
  }

  /** Compact markdown table for frontier agents and reports. */
  formatTable(): string {
    const lines = [
      '| Candidate | Intervention | Examples | Quality | Serving cost | Frontier calls | Regressions | Pareto |',
      '| --- | --- | ---: | ---: | ---: | ---: | ---: | :---: |',
    ];
    for (const e of this.entries) {
      lines.push(
        `| ${e.label} | ${e.interventionKind} | ${e.examplesCount} | ${(e.quality * 100).toFixed(1)}% | ${e.servingCostMultiplier.toFixed(2)}x | ${e.frontierCallsSpent} | ${e.regressions} | ${e.paretoOptimal ? 'yes' : ''} |`,
      );
    }
    return lines.join('\n');
  }
}

export type ParetoCandidateMetrics = {
  id: string;
  label?: string;
  /** Whether the candidate passed verification (when provided, passing strictly beats failing before quality/cost tie-breaks). */
  passed?: boolean;
  quality: number;
  gatesPassed: boolean;
  /** Serving cost relative to baseline (e.g. retryTokens / baselineTokens; lower is better). */
  servingCostMultiplier: number;
  /** Adaptation/architect token or call spend (lower is better). */
  frontierSpend?: number;
  regressions?: number;
  criticalFailure?: boolean;
};

export type ParetoCandidateScore = {
  id: string;
  label: string;
  passed?: boolean;
  quality: number;
  gatesPassed: boolean;
  servingCostMultiplier: number;
  frontierSpend: number;
  regressions: number;
  paretoOptimal: boolean;
};

/**
 * Compute the nondominated Pareto front over candidate edits using the exact same dominance relation
 * as `ParetoLedger`: candidate `b` dominates `a` iff `b` does not regress on `passed`, `b.quality >= a.quality`,
 * `b.servingCostMultiplier <= a.servingCostMultiplier`, and `b.frontierSpend <= a.frontierSpend`
 * with at least one strict improvement.
 *
 * Returns the full scored list, the nondominated frontier, and the recommended winning candidate
 * (passing candidates strictly preferred over failing ones, then highest quality on the frontier,
 * breaking ties by lowest serving cost multiplier, then lowest spend).
 */
export function selectParetoCandidate<T extends ParetoCandidateMetrics>(
  candidates: readonly T[],
): {
  selected: T | null;
  frontier: T[];
  scores: ParetoCandidateScore[];
} {
  const normalized = candidates.map((cand) => {
    const passRank = cand.passed === true ? 1 : 0;
    const quality = Number.isFinite(cand.quality) ? Number(cand.quality.toFixed(4)) : 0;
    const servingCostMultiplier =
      Number.isFinite(cand.servingCostMultiplier) && cand.servingCostMultiplier > 0
        ? Number(cand.servingCostMultiplier.toFixed(4))
        : 1;
    const frontierSpend =
      typeof cand.frontierSpend === 'number' && Number.isFinite(cand.frontierSpend) && cand.frontierSpend >= 0
        ? cand.frontierSpend
        : 0;
    const regressions = typeof cand.regressions === 'number' && Number.isFinite(cand.regressions) ? cand.regressions : 0;
    const eligible = Boolean(cand.gatesPassed && !cand.criticalFailure && regressions === 0);
    return { cand, passRank, quality, servingCostMultiplier, frontierSpend, regressions, eligible };
  });

  const optimal = new Set<string>();
  for (let i = 0; i < normalized.length; i++) {
    const a = normalized[i]!;
    if (!a.eligible) continue;
    let dominated = false;
    for (let j = 0; j < normalized.length; j++) {
      if (i === j) continue;
      const b = normalized[j]!;
      if (!b.eligible) continue;
      const gePassed = b.passRank >= a.passRank;
      const geQuality = b.quality >= a.quality;
      const leCost = b.servingCostMultiplier <= a.servingCostMultiplier;
      const leSpend = b.frontierSpend <= a.frontierSpend;
      const strict =
        b.passRank > a.passRank ||
        b.quality > a.quality ||
        b.servingCostMultiplier < a.servingCostMultiplier ||
        b.frontierSpend < a.frontierSpend;
      if (gePassed && geQuality && leCost && leSpend && strict) {
        dominated = true;
        break;
      }
    }
    if (!dominated) optimal.add(a.cand.id);
  }

  const scores: ParetoCandidateScore[] = normalized.map((n) => ({
    id: n.cand.id,
    label: n.cand.label ?? n.cand.id,
    ...(n.cand.passed !== undefined ? { passed: n.cand.passed } : {}),
    quality: n.quality,
    gatesPassed: n.eligible,
    servingCostMultiplier: n.servingCostMultiplier,
    frontierSpend: n.frontierSpend,
    regressions: n.regressions,
    paretoOptimal: optimal.has(n.cand.id),
  }));

  const frontierItems = normalized
    .filter((n) => optimal.has(n.cand.id))
    .sort(
      (a, b) =>
        b.passRank - a.passRank ||
        b.quality - a.quality ||
        a.servingCostMultiplier - b.servingCostMultiplier ||
        a.frontierSpend - b.frontierSpend ||
        a.cand.id.localeCompare(b.cand.id),
    );

  return {
    selected: frontierItems[0]?.cand ?? null,
    frontier: frontierItems.map((n) => n.cand),
    scores,
  };
}
