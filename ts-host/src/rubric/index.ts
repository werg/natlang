/**
 * Portable verifiable `Rubric` module (`natlang.rubric/1`).
 *
 * Combines exact TypeScript assertions with optional narrow semantic predicates, hard `critical`
 * vetoes, environment-anchored shaping ceilings, step-wise `milestone` credit (`SRaR`), automated
 * dummy/shortcut anti-Goodhart sanity tests, and within-group ordinal ranking (`RLVR²`).
 */
import type { EnvironmentVerifierResult } from '../environments/types.js';
import type { MilestoneEvent } from '../runtime/milestones.js';

export const RUBRIC_SCHEMA = 'natlang.rubric/1' as const;

export type RubricSubject<T = unknown> = {
  output: T;
  workspaceRoot?: string;
  milestones?: readonly MilestoneEvent[];
  metadata?: Record<string, unknown>;
};

export type CriterionVerdict = {
  passed: boolean;
  /** Optional score in [0, 1]; defaults to `passed ? 1 : 0`. */
  score?: number;
  reason?: string;
};

export type RubricCriterion<T = unknown> = {
  id: string;
  description: string;
  weight?: number;
  /** A failing `critical: true` criterion disqualifies the entire rollout (score 0, ranks below all eligible runs). */
  critical?: boolean;
  /** Optional milestone name tying this criterion to step-wise process credit (`SRaR`). */
  milestone?: string;
  /** Exact crisp assertion OR narrow semantic predicate judge. */
  evaluate: (subject: RubricSubject<T>) => Promise<boolean | CriterionVerdict> | boolean | CriterionVerdict;
};

export type RubricSpec<T = unknown> = {
  schema: typeof RUBRIC_SCHEMA;
  id: string;
  description?: string;
  /** Max total shaping score allowed when an external environment verifier exists and fails (default 0.25). */
  failedEnvShapingCap?: number;
  criteria: readonly RubricCriterion<T>[];
};

export type CriterionResult = {
  id: string;
  description: string;
  weight: number;
  critical: boolean;
  milestone?: string;
  milestoneReached?: boolean;
  passed: boolean;
  score: number;
  reason?: string;
};

export type RubricEvaluation = {
  schema: 'natlang.rubric-eval/1';
  rubricId: string;
  passed: boolean;
  /** Final reward in [0, 1], respecting critical vetoes and any independent environment ceiling. */
  totalScore: number;
  /** Uncapped weighted rubric score before applying external environment ceiling. */
  rawRubricScore: number;
  criticalFailure: boolean;
  criticalViolations: string[];
  envCapped: boolean;
  criteria: CriterionResult[];
  milestoneCredits: Record<string, number>;
};

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/**
 * Evaluate a declarative `RubricSpec` against a rollout subject, enforcing critical vetoes and
 * optional external environment ceilings so auxiliary milestones can never override a failed test suite.
 */
export async function evaluateRubric<T>(
  spec: RubricSpec<T>,
  subject: RubricSubject<T>,
  options: { envResult?: EnvironmentVerifierResult } = {},
): Promise<RubricEvaluation> {
  if (spec.schema !== RUBRIC_SCHEMA) {
    throw new TypeError(`Expected rubric schema ${RUBRIC_SCHEMA}, got ${String(spec.schema)}`);
  }

  const reachedMilestones = new Set(
    (subject.milestones ?? []).filter((m) => m.status === 'reached').map((m) => m.name),
  );

  const results: CriterionResult[] = [];
  const criticalViolations: string[] = [];
  const milestoneCredits: Record<string, number> = {};
  let weightedSum = 0;
  let totalWeight = 0;

  for (const criterion of spec.criteria) {
    const weight = criterion.weight !== undefined && Number.isFinite(criterion.weight) && criterion.weight > 0
      ? criterion.weight
      : 1;
    const raw = await criterion.evaluate(subject);
    const verdict: CriterionVerdict = typeof raw === 'boolean' ? { passed: raw, score: raw ? 1 : 0 } : raw;
    const score = clamp01(verdict.score ?? (verdict.passed ? 1 : 0));
    const passed = Boolean(verdict.passed);
    const critical = Boolean(criterion.critical);
    const milestoneReached = criterion.milestone ? reachedMilestones.has(criterion.milestone) : undefined;

    if (critical && !passed) {
      criticalViolations.push(criterion.id);
    }
    weightedSum += weight * score;
    totalWeight += weight;

    if (criterion.milestone) {
      const prev = milestoneCredits[criterion.milestone] ?? 0;
      milestoneCredits[criterion.milestone] = Math.round((prev + (milestoneReached ? score : score * 0.5)) * 10_000) / 10_000;
    }

    results.push({
      id: criterion.id,
      description: criterion.description,
      weight,
      critical,
      ...(criterion.milestone ? { milestone: criterion.milestone, milestoneReached } : {}),
      passed,
      score,
      ...(verdict.reason ? { reason: verdict.reason } : {}),
    });
  }

  const rawRubricScore = totalWeight > 0 ? clamp01(weightedSum / totalWeight) : 0;
  const envCritical = Boolean(options.envResult?.criticalFailure);
  const criticalFailure = criticalViolations.length > 0 || envCritical;
  if (envCritical) criticalViolations.push('env:critical_failure');

  let totalScore = rawRubricScore;
  let envCapped = false;
  let passed = !criticalFailure && results.every((r) => !r.critical || r.passed) && rawRubricScore >= 0.999;

  if (criticalFailure) {
    totalScore = 0;
    passed = false;
  } else if (options.envResult) {
    if (options.envResult.passed) {
      // Blend environment pass (dominant) with rubric quality so rubric never drops a clean pass below 0.5.
      totalScore = clamp01(0.75 * clamp01(options.envResult.score) + 0.25 * rawRubricScore);
      passed = true;
    } else {
      // Environment ceiling: failed test suite strictly caps shaping credit.
      const cap = clamp01(spec.failedEnvShapingCap ?? 0.25);
      const shaped = clamp01(rawRubricScore * cap);
      totalScore = Math.min(cap, shaped);
      envCapped = true;
      passed = false;
    }
  }

  return {
    schema: 'natlang.rubric-eval/1',
    rubricId: spec.id,
    passed,
    totalScore: Math.round(totalScore * 10_000) / 10_000,
    rawRubricScore: Math.round(rawRubricScore * 10_000) / 10_000,
    criticalFailure,
    criticalViolations,
    envCapped,
    criteria: results,
    milestoneCredits,
  };
}

export type RubricStressTestFixtures<T> = {
  /** Empty or trivial dummy outputs that MUST score strictly below `maxDummyScore` (default 0.2). */
  dummies: readonly RubricSubject<T>[];
  /** Plausible-looking shortcut or sycophantic outputs that MUST NOT pass (default max score 0.5). */
  shortcuts: readonly RubricSubject<T>[];
  /** Known-good vs. known-bad pairs where `good` MUST strictly beat `bad`. */
  monotonicPairs?: ReadonlyArray<{ label: string; good: RubricSubject<T>; bad: RubricSubject<T> }>;
  maxDummyScore?: number;
  maxShortcutScore?: number;
};

export type RubricStressTestReport = {
  passed: boolean;
  failures: string[];
  dummyScores: number[];
  shortcutScores: number[];
  pairResults: Array<{ label: string; goodScore: number; badScore: number; passed: boolean }>;
};

/**
 * Automated anti-Goodhart sanity check for open-ended rubrics before emitting RL rewards.
 * Rejects rubrics that reward empty/dummy answers, pass plausible shortcuts, or fail monotonicity.
 */
export async function stressTestRubric<T>(
  spec: RubricSpec<T>,
  fixtures: RubricStressTestFixtures<T>,
): Promise<RubricStressTestReport> {
  const maxDummy = fixtures.maxDummyScore ?? 0.2;
  const maxShortcut = fixtures.maxShortcutScore ?? 0.5;
  const failures: string[] = [];
  const dummyScores: number[] = [];
  const shortcutScores: number[] = [];
  const pairResults: Array<{ label: string; goodScore: number; badScore: number; passed: boolean }> = [];

  for (let i = 0; i < fixtures.dummies.length; i++) {
    const res = await evaluateRubric(spec, fixtures.dummies[i]!);
    dummyScores.push(res.totalScore);
    if (res.passed || res.totalScore > maxDummy) {
      failures.push(`dummy[${i}] scored ${res.totalScore} (passed=${res.passed}, max allowed ${maxDummy})`);
    }
  }

  for (let i = 0; i < fixtures.shortcuts.length; i++) {
    const res = await evaluateRubric(spec, fixtures.shortcuts[i]!);
    shortcutScores.push(res.totalScore);
    if (res.passed || res.totalScore > maxShortcut) {
      failures.push(`shortcut[${i}] scored ${res.totalScore} (passed=${res.passed}, max allowed ${maxShortcut})`);
    }
  }

  for (const pair of fixtures.monotonicPairs ?? []) {
    const good = await evaluateRubric(spec, pair.good);
    const bad = await evaluateRubric(spec, pair.bad);
    const ok = good.totalScore > bad.totalScore && (!good.criticalFailure || bad.criticalFailure);
    pairResults.push({ label: pair.label, goodScore: good.totalScore, badScore: bad.totalScore, passed: ok });
    if (!ok) {
      failures.push(`monotonic pair "${pair.label}" failed: good=${good.totalScore} <= bad=${bad.totalScore}`);
    }
  }

  return {
    passed: failures.length === 0,
    failures,
    dummyScores,
    shortcutScores,
    pairResults,
  };
}

export type OrdinalRolloutRank = {
  index: number;
  rank: number;
  advantage: number;
  criticalFailure: boolean;
  totalScore: number;
};

/**
 * Within-group ordinal ranking (`RLVR²`) for GRPO over multi-criteria rubrics.
 * Disqualifies critical-failure rollouts strictly below all eligible rollouts, computes average
 * mid-ranks for ties, and normalizes to zero-mean unit-scale advantages so raw Likert drift cannot dominate RL.
 */
export function rankRolloutsOrdinal(evaluations: readonly RubricEvaluation[]): OrdinalRolloutRank[] {
  const n = evaluations.length;
  if (!n) return [];
  if (n === 1) {
    return [{
      index: 0,
      rank: 0,
      advantage: 0,
      criticalFailure: evaluations[0]!.criticalFailure,
      totalScore: evaluations[0]!.totalScore,
    }];
  }

  const keyFor = (ev: RubricEvaluation) => {
    const passedCriteria = ev.criteria.filter((c) => c.passed).length;
    return {
      eligible: ev.criticalFailure ? 0 : 1,
      passed: ev.passed ? 1 : 0,
      total: ev.totalScore,
      passedCriteria,
    };
  };

  const indexed = evaluations.map((ev, index) => ({ index, ev, key: keyFor(ev) }));
  indexed.sort((a, b) =>
    a.key.eligible - b.key.eligible
    || a.key.passed - b.key.passed
    || a.key.total - b.key.total
    || a.key.passedCriteria - b.key.passedCriteria,
  );

  // Assign average ranks for tied keys (higher rank = better rollout)
  const rawRanks = new Array<number>(n).fill(0);
  let i = 0;
  while (i < n) {
    let j = i + 1;
    while (
      j < n
      && indexed[j]!.key.eligible === indexed[i]!.key.eligible
      && indexed[j]!.key.passed === indexed[i]!.key.passed
      && indexed[j]!.key.total === indexed[i]!.key.total
      && indexed[j]!.key.passedCriteria === indexed[i]!.key.passedCriteria
    ) {
      j++;
    }
    const avgRank = (i + (j - 1)) / 2;
    for (let k = i; k < j; k++) rawRanks[indexed[k]!.index] = avgRank;
    i = j;
  }

  const mean = rawRanks.reduce((a, b) => a + b, 0) / n;
  const variance = rawRanks.reduce((acc, r) => acc + (r - mean) ** 2, 0) / n;
  const std = Math.sqrt(variance);

  return evaluations.map((ev, index) => {
    const rank = rawRanks[index]!;
    const advantage = std > 1e-9 ? Math.round(((rank - mean) / std) * 10_000) / 10_000 : 0;
    return {
      index,
      rank,
      advantage,
      criticalFailure: ev.criticalFailure,
      totalScore: ev.totalScore,
    };
  });
}
