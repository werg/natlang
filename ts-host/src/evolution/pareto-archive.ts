/**
 * Multi-Task GEPA / MIPROv2 Population Pareto Archive & Minibatch Regression Gate for NatLang Evolve.
 *
 * Bridges the gap between single-task greedy domain edits and DSPy's strongest population optimizers
 * (GEPA + MIPROv2) directly inside `ts-host/src/evolution/`:
 *  - Maintains a persistent population archive of candidate domain versions (`pareto-archive.json`)
 *    scored across a **per-task pass vector** (`perTaskScores`), NOT just a single scalar on 1 task.
 *  - Computes the exact **per-task Pareto frontier**: a candidate stays on the frontier if it achieves
 *    the best observed score on at least one task OR is nondominated on `(meanScore, -meanTurns, -meanTokens)`.
 *    This prevents a fix for SQL joins from wiping out an earlier fix for legal citations!
 *  - Implements **GEPA frequency-weighted parent selection** (sampling frontier candidates proportionally
 *    to how many tasks they uniquely lead on, with exploration smoothing so no single incumbent starves
 *    specialist branches).
 *  - Implements **Stratified Minibatch Regression Screening** (`selectRegressionMinibatch` +
 *    `evaluateMinibatchGate`): every candidate domain edit is evaluated on the failing target task PLUS
 *    previously-passing regression guards and sibling tasks from the same family — rejecting any edit
 *    that causes net regressions or degrades previously solved tasks beyond tolerance.
 *  - Implements **Complementary Non-Conflicting Crossover Merge** (`planComplementaryMerge`): combines
 *    two Pareto-frontier domain variants that improved disjoint task sets via disjoint files/packages!
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const PARETO_ARCHIVE_SCHEMA = 'natlang.evolve-pareto-archive/v1';

export type ArchiveCandidate = {
  id: string;
  parentIds: string[];
  createdAt: string;
  summary: string;
  changedFiles: string[];
  /** Per-task verified score in [0, 1] observed on minibatch / regression screening. */
  perTaskScores: Record<string, number>;
  /** Mean score across all evaluated tasks in `perTaskScores`. */
  meanScore: number;
  meanTurns: number;
  meanTokens: number;
  /** Optional relative snapshot directory or git ref if materialized on disk. */
  snapshotPath?: string;
};

export type ParetoArchiveState = {
  schema: typeof PARETO_ARCHIVE_SCHEMA;
  domain: string;
  incumbentId: string | null;
  candidates: ArchiveCandidate[];
};

export type MinibatchGateResult = {
  admitted: boolean;
  reason: string;
  baselineMean: number;
  candidateMean: number;
  deltaMean: number;
  improvedTasks: string[];
  regressedTasks: string[];
  maintainedTasks: string[];
};

export type ComplementaryMergePlan = {
  feasible: boolean;
  reason: string;
  parentA: string;
  parentB: string;
  filesFromA: string[];
  filesFromB: string[];
  conflictingFiles: string[];
  predictedTaskCoverageGain: number;
};

export function computeMeanScore(perTaskScores: Record<string, number>): number {
  const vals = Object.values(perTaskScores).filter((v) => Number.isFinite(v));
  if (!vals.length) return 0;
  return Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(6));
}

export function createEmptyParetoArchive(domain: string): ParetoArchiveState {
  return {
    schema: PARETO_ARCHIVE_SCHEMA,
    domain,
    incumbentId: null,
    candidates: [],
  };
}

export function loadParetoArchive(archivePath: string, domain: string): ParetoArchiveState {
  if (!existsSync(archivePath)) return createEmptyParetoArchive(domain);
  try {
    const parsed = JSON.parse(readFileSync(archivePath, 'utf8')) as Partial<ParetoArchiveState>;
    if (parsed && parsed.schema === PARETO_ARCHIVE_SCHEMA && Array.isArray(parsed.candidates)) {
      return {
        schema: PARETO_ARCHIVE_SCHEMA,
        domain: parsed.domain || domain,
        incumbentId: typeof parsed.incumbentId === 'string' ? parsed.incumbentId : null,
        candidates: parsed.candidates as ArchiveCandidate[],
      };
    }
  } catch {
    // Fall back to fresh archive if corrupted.
  }
  return createEmptyParetoArchive(domain);
}

export function saveParetoArchive(archivePath: string, state: ParetoArchiveState): void {
  mkdirSync(dirname(archivePath), { recursive: true });
  writeFileSync(archivePath, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
}

export function archivePathForDomain(domainRoot: string): string {
  return join(domainRoot, '.natlang', 'pareto-archive.json');
}

function strictlyDominatesScalar(a: ArchiveCandidate, b: ArchiveCandidate): boolean {
  const eps = 1e-6;
  const betterOrEq =
    a.meanScore >= b.meanScore - eps &&
    a.meanTurns <= b.meanTurns + eps &&
    a.meanTokens <= b.meanTokens + eps;
  const strictlyBetter =
    a.meanScore > b.meanScore + eps ||
    a.meanTurns < b.meanTurns - eps ||
    a.meanTokens < b.meanTokens - eps;
  return betterOrEq && strictlyBetter;
}

/**
 * Compute the GEPA per-task Pareto frontier:
 *  - Union of candidates achieving the maximum observed score on at least one evaluated task, PLUS
 *  - Any candidate nondominated in scalar `(meanScore, -meanTurns, -meanTokens)`.
 */
export function computePerTaskParetoFrontier(candidates: readonly ArchiveCandidate[]): {
  frontier: ArchiveCandidate[];
  taskWins: Record<string, number>;
} {
  if (candidates.length === 0) return { frontier: [], taskWins: {} };

  const allTasks = new Set<string>();
  for (const c of candidates) {
    for (const tid of Object.keys(c.perTaskScores)) allTasks.add(tid);
  }

  const frontierIds = new Set<string>();
  const taskWins: Record<string, number> = Object.fromEntries(candidates.map((c) => [c.id, 0]));

  for (const tid of allTasks) {
    let bestScore = -Infinity;
    for (const c of candidates) {
      const s = c.perTaskScores[tid];
      if (typeof s === 'number' && Number.isFinite(s) && s > bestScore) {
        bestScore = s;
      }
    }
    if (!Number.isFinite(bestScore)) continue;
    for (const c of candidates) {
      const s = c.perTaskScores[tid];
      if (typeof s === 'number' && s >= bestScore - 1e-6) {
        frontierIds.add(c.id);
        taskWins[c.id] = (taskWins[c.id] ?? 0) + 1;
      }
    }
  }

  // Also preserve scalar nondominated candidates (e.g., faster/cheaper at equal meanScore).
  for (const c of candidates) {
    const dominated = candidates.some((other) => other.id !== c.id && strictlyDominatesScalar(other, c));
    if (!dominated) frontierIds.add(c.id);
  }

  const frontier = candidates.filter((c) => frontierIds.has(c.id));
  return { frontier, taskWins };
}

/**
 * GEPA parent selection: sample a frontier parent weighted by `(taskWins + 1)` so candidates that
 * hold unique wins across tasks are revisited frequently while preserving exploration diversity.
 */
export function selectGepaParent(
  candidates: readonly ArchiveCandidate[],
  rng: () => number = Math.random,
): ArchiveCandidate | null {
  const { frontier, taskWins } = computePerTaskParetoFrontier(candidates);
  if (frontier.length === 0) return null;
  if (frontier.length === 1) return frontier[0]!;

  const weights = frontier.map((c) => Math.max(1, (taskWins[c.id] ?? 0) + 1));
  const total = weights.reduce((a, b) => a + b, 0);
  let target = rng() * total;
  for (let i = 0; i < frontier.length; i += 1) {
    target -= weights[i]!;
    if (target <= 0) return frontier[i]!;
  }
  return frontier[frontier.length - 1]!;
}

/**
 * Register a newly screened candidate in the Pareto archive, updating `incumbentId` when it
 * achieves strictly higher meanScore (or equal meanScore with fewer turns) and pruning dominated
 * non-frontier members when `candidates.length > maxPopulation`.
 */
export function registerArchiveCandidate(
  state: ParetoArchiveState,
  candidate: ArchiveCandidate,
  options: { maxPopulation?: number } = {},
): ParetoArchiveState {
  const maxPopulation = Math.max(4, options.maxPopulation ?? 16);
  const normalized: ArchiveCandidate = {
    ...candidate,
    meanScore: computeMeanScore(candidate.perTaskScores),
  };
  const nextCandidates = [...state.candidates.filter((c) => c.id !== normalized.id), normalized];

  // Select best incumbent by (meanScore DESC, taskCount DESC, meanTurns ASC, meanTokens ASC).
  const sortedByIncumbent = [...nextCandidates].sort((a, b) => {
    if (Math.abs(b.meanScore - a.meanScore) > 1e-6) return b.meanScore - a.meanScore;
    const countDiff = Object.keys(b.perTaskScores).length - Object.keys(a.perTaskScores).length;
    if (countDiff !== 0) return countDiff;
    if (Math.abs(a.meanTurns - b.meanTurns) > 1e-6) return a.meanTurns - b.meanTurns;
    return a.meanTokens - b.meanTokens;
  });
  const incumbentId = sortedByIncumbent[0]?.id ?? null;

  let pruned = nextCandidates;
  if (pruned.length > maxPopulation) {
    const { frontier, taskWins } = computePerTaskParetoFrontier(pruned);
    const frontierSet = new Set(frontier.map((c) => c.id));
    pruned = [...pruned]
      .sort((a, b) => {
        const aInc = a.id === incumbentId ? 1 : 0;
        const bInc = b.id === incumbentId ? 1 : 0;
        if (bInc !== aInc) return bInc - aInc;
        const aFr = frontierSet.has(a.id) ? 1 : 0;
        const bFr = frontierSet.has(b.id) ? 1 : 0;
        if (bFr !== aFr) return bFr - aFr;
        const winDiff = (taskWins[b.id] ?? 0) - (taskWins[a.id] ?? 0);
        if (winDiff !== 0) return winDiff;
        return b.meanScore - a.meanScore;
      })
      .slice(0, maxPopulation);
  }

  return {
    schema: PARETO_ARCHIVE_SCHEMA,
    domain: state.domain,
    incumbentId,
    candidates: pruned,
  };
}

/**
 * Select a stratified minibatch for screening a candidate edit (MIPROv2 / GEPA minibatch screening):
 *  - Always includes the target failing task (`targetTaskId`)
 *  - Adds up to `siblingCount` tasks from the same `taskFamily`
 *  - Adds up to `regressionGuardCount` previously-passed tasks to catch cross-task regressions!
 */
export function selectRegressionMinibatch<T extends { id: string; taskFamily?: string }>(options: {
  targetTask: T;
  pool: readonly T[];
  passedTaskIds: ReadonlySet<string>;
  siblingCount?: number;
  regressionGuardCount?: number;
}): T[] {
  const siblingCount = Math.max(0, options.siblingCount ?? 2);
  const guardCount = Math.max(0, options.regressionGuardCount ?? 2);

  const selected: T[] = [options.targetTask];
  const seen = new Set<string>([options.targetTask.id]);
  const targetPrefix = options.targetTask.taskFamily?.split(':')[0];

  if (siblingCount > 0 && targetPrefix) {
    for (const t of options.pool) {
      if (seen.has(t.id)) continue;
      if (t.taskFamily && t.taskFamily.split(':')[0] === targetPrefix) {
        selected.push(t);
        seen.add(t.id);
        if (selected.length >= 1 + siblingCount) break;
      }
    }
  }

  if (guardCount > 0) {
    let addedGuards = 0;
    for (const t of options.pool) {
      if (seen.has(t.id)) continue;
      if (!options.passedTaskIds.has(t.id)) continue;
      selected.push(t);
      seen.add(t.id);
      addedGuards += 1;
      if (addedGuards >= guardCount) break;
    }
  }

  return selected;
}

/**
 * Evaluate whether a candidate domain edit passes the multi-task minibatch regression gate.
 * Rejects edits that regress previously-passing tasks (beyond `maxAllowedRegressions`, default 0)
 * or fail to improve mean minibatch score over baseline.
 */
export function evaluateMinibatchGate(options: {
  baselineScores: Record<string, number>;
  candidateScores: Record<string, number>;
  minMeanGain?: number;
  maxAllowedRegressions?: number;
  regressionThreshold?: number;
}): MinibatchGateResult {
  const minMeanGain = options.minMeanGain ?? 1e-4;
  const maxAllowedRegressions = Math.max(0, options.maxAllowedRegressions ?? 0);
  const regThresh = options.regressionThreshold ?? 0.05;

  const taskIds = Object.keys(options.candidateScores).filter((id) => id in options.baselineScores);
  if (taskIds.length === 0) {
    return {
      admitted: false,
      reason: 'rejected: empty overlapping minibatch between baseline and candidate',
      baselineMean: 0,
      candidateMean: 0,
      deltaMean: 0,
      improvedTasks: [],
      regressedTasks: [],
      maintainedTasks: [],
    };
  }

  const improvedTasks: string[] = [];
  const regressedTasks: string[] = [];
  const maintainedTasks: string[] = [];
  let baseSum = 0;
  let candSum = 0;

  for (const tid of taskIds) {
    const b = Number(options.baselineScores[tid] ?? 0);
    const c = Number(options.candidateScores[tid] ?? 0);
    baseSum += b;
    candSum += c;
    if (c > b + regThresh) improvedTasks.push(tid);
    else if (c < b - regThresh) regressedTasks.push(tid);
    else maintainedTasks.push(tid);
  }

  const baselineMean = Number((baseSum / taskIds.length).toFixed(6));
  const candidateMean = Number((candSum / taskIds.length).toFixed(6));
  const deltaMean = Number((candidateMean - baselineMean).toFixed(6));

  if (regressedTasks.length > maxAllowedRegressions) {
    return {
      admitted: false,
      reason: `rejected: regressed ${regressedTasks.length} minibatch task(s) (${regressedTasks.join(', ')})`,
      baselineMean,
      candidateMean,
      deltaMean,
      improvedTasks,
      regressedTasks,
      maintainedTasks,
    };
  }
  if (deltaMean < minMeanGain && improvedTasks.length === 0) {
    return {
      admitted: false,
      reason: `rejected: minibatch mean delta ${deltaMean.toFixed(4)} < ${minMeanGain}`,
      baselineMean,
      candidateMean,
      deltaMean,
      improvedTasks,
      regressedTasks,
      maintainedTasks,
    };
  }
  return {
    admitted: true,
    reason: `admitted: minibatch +${deltaMean.toFixed(4)} (${improvedTasks.length} improved, ${regressedTasks.length} regressed, ${maintainedTasks.length} maintained)`,
    baselineMean,
    candidateMean,
    deltaMean,
    improvedTasks,
    regressedTasks,
    maintainedTasks,
  };
}

/**
 * GEPA complementary crossover planner: checks whether two Pareto-frontier candidates improved
 * complementary task subsets via non-overlapping file edits so they can be merged cleanly.
 */
export function planComplementaryMerge(
  candA: ArchiveCandidate,
  candB: ArchiveCandidate,
): ComplementaryMergePlan {
  const filesA = new Set(candA.changedFiles);
  const filesB = new Set(candB.changedFiles);
  const conflictingFiles = [...filesA].filter((f) => filesB.has(f)).sort();

  const allTasks = new Set([...Object.keys(candA.perTaskScores), ...Object.keys(candB.perTaskScores)]);
  let aWins = 0;
  let bWins = 0;
  let predictedGain = 0;
  const maxSingle = Math.max(candA.meanScore, candB.meanScore);
  let mergedSum = 0;
  let mergedCount = 0;

  for (const tid of allTasks) {
    const sa = candA.perTaskScores[tid] ?? 0;
    const sb = candB.perTaskScores[tid] ?? 0;
    if (sa > sb + 0.05) aWins += 1;
    if (sb > sa + 0.05) bWins += 1;
    mergedSum += Math.max(sa, sb);
    mergedCount += 1;
  }
  if (mergedCount > 0) {
    predictedGain = Number(Math.max(0, mergedSum / mergedCount - maxSingle).toFixed(6));
  }

  if (conflictingFiles.length > 0) {
    return {
      feasible: false,
      reason: `file conflict on ${conflictingFiles.join(', ')}`,
      parentA: candA.id,
      parentB: candB.id,
      filesFromA: [...filesA].sort(),
      filesFromB: [...filesB].sort(),
      conflictingFiles,
      predictedTaskCoverageGain: predictedGain,
    };
  }
  if (aWins === 0 || bWins === 0) {
    return {
      feasible: false,
      reason: 'candidates are not mutually complementary on evaluated tasks',
      parentA: candA.id,
      parentB: candB.id,
      filesFromA: [...filesA].sort(),
      filesFromB: [...filesB].sort(),
      conflictingFiles: [],
      predictedTaskCoverageGain: predictedGain,
    };
  }
  return {
    feasible: true,
    reason: `complementary merge (${aWins} wins from ${candA.id} + ${bWins} wins from ${candB.id}, disjoint files)`,
    parentA: candA.id,
    parentB: candB.id,
    filesFromA: [...filesA].sort(),
    filesFromB: [...filesB].sort(),
    conflictingFiles: [],
    predictedTaskCoverageGain: predictedGain,
  };
}
