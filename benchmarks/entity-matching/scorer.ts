/**
 * Crisp exact scorer for Entity Matching:
 * - Classification metrics (TP, FP, FN, TN, Precision, Recall, F1, Accuracy) with explicit duplicate,
 *   swapped-pair, and empty-set handling.
 * - Decision probability calibration (ECE, top-class Confidence ECE, Brier score, exact Mann-Whitney AUROC).
 * - Confidence-threshold escalation curve (coverage, escalation rate, local F1, oracle hybrid F1).
 * - Latency percentiles (p50, p95).
 */
import type {
  CalibrationMetrics,
  ClassificationMetrics,
  EscalationPoint,
  FailureCategory,
  PairPrediction,
} from './types.js';

export const DEFAULT_ESCALATION_THRESHOLDS: readonly number[] = [
  0.50, 0.55, 0.60, 0.65, 0.70, 0.75, 0.80, 0.85, 0.90, 0.95,
];

export const ALL_FAILURE_CATEGORIES: readonly FailureCategory[] = [
  'type_check_rejection',
  'verifier_rejection',
  'model_error',
  'timeout',
  'parse_error',
  'crash',
];

export type PairScoringOptions = {
  /** Treat `(leftId, rightId)` and `(rightId, leftId)` as the same pair when deduplicating/matching (default `false`). */
  unorderedPairs?: boolean;
  /** Decision probability threshold for predicting match when deriving binary decision from `pTrue` (default `0.5`). */
  threshold?: number;
};

/** Canonical key for pair matching/deduplication. */
export function canonicalPairKey(leftId: string, rightId: string, unordered = false): string {
  if (!unordered) return `${leftId}#${rightId}`;
  return leftId <= rightId ? `${leftId}#${rightId}` : `${rightId}#${leftId}`;
}

/**
 * Deduplicate predictions by canonical pair key, retaining the last occurrence in input order
 * (deterministic, reporting how many duplicates were dropped).
 */
export function deduplicatePredictions(
  predictions: readonly PairPrediction[],
  unordered = false,
): { unique: PairPrediction[]; duplicatesDropped: number } {
  const byKey = new Map<string, PairPrediction>();
  let duplicatesDropped = 0;
  for (const pred of predictions) {
    const key = canonicalPairKey(pred.leftId, pred.rightId, unordered);
    if (byKey.has(key)) duplicatesDropped++;
    byKey.set(key, pred);
  }
  return { unique: [...byKey.values()], duplicatesDropped };
}

/** Exact binary classification metrics over paired predictions and gold labels. */
export function scoreClassification(
  predictions: readonly PairPrediction[],
  options: PairScoringOptions = {},
): ClassificationMetrics {
  const unordered = options.unorderedPairs ?? false;
  const { unique, duplicatesDropped } = deduplicatePredictions(predictions, unordered);

  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;

  for (const item of unique) {
    const gold = item.label === 1;
    const pred = Boolean(item.predicted);
    if (gold && pred) tp++;
    else if (!gold && pred) fp++;
    else if (gold && !pred) fn++;
    else tn++;
  }

  const total = tp + fp + fn + tn;
  const positives = tp + fn;
  const negatives = tn + fp;
  const predictedPositives = tp + fp;

  // Empty-set convention: if both gold positives and predicted positives are empty, P=R=F1=1; if one is empty, 0.
  let precision: number;
  let recall: number;
  let f1: number;
  if (positives === 0 && predictedPositives === 0) {
    precision = 1;
    recall = 1;
    f1 = 1;
  } else {
    precision = predictedPositives > 0 ? tp / predictedPositives : 0;
    recall = positives > 0 ? tp / positives : 0;
    f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  }
  const accuracy = total > 0 ? (tp + tn) / total : 1;

  return {
    tp,
    fp,
    fn,
    tn,
    total,
    positives,
    negatives,
    predictedPositives,
    duplicatesDropped,
    precision,
    recall,
    f1,
    accuracy,
  };
}

/**
 * Score predicted positive pairs against an independent gold positive set (supporting swapped pairs and duplicates).
 * Useful when comparing arbitrary predicted pair lists against a gold positive set without full negative enumeration.
 */
export function scorePairSets(
  goldPositivePairs: readonly [string, string][],
  predictedPositivePairs: readonly [string, string][],
  unordered = false,
): { tp: number; fp: number; fn: number; precision: number; recall: number; f1: number; duplicatesDropped: number } {
  const gold = new Set(goldPositivePairs.map(([l, r]) => canonicalPairKey(l, r, unordered)));
  const pred = new Set<string>();
  let duplicatesDropped = 0;
  for (const [l, r] of predictedPositivePairs) {
    const key = canonicalPairKey(l, r, unordered);
    if (pred.has(key)) duplicatesDropped++;
    pred.add(key);
  }
  let tp = 0;
  for (const key of pred) {
    if (gold.has(key)) tp++;
  }
  const fp = pred.size - tp;
  const fn = gold.size - tp;
  if (gold.size === 0 && pred.size === 0) {
    return { tp: 0, fp: 0, fn: 0, precision: 1, recall: 1, f1: 1, duplicatesDropped };
  }
  const precision = pred.size > 0 ? tp / pred.size : 0;
  const recall = gold.size > 0 ? tp / gold.size : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  return { tp, fp, fn, precision, recall, f1, duplicatesDropped };
}

/** Exact Mann-Whitney U AUROC with average-rank tie handling; returns null when only one class is present. */
export function computeAuroc(labels: readonly (0 | 1)[], probs: readonly number[]): number | null {
  const n = labels.length;
  let nPos = 0;
  let nNeg = 0;
  for (const y of labels) {
    if (y === 1) nPos++;
    else nNeg++;
  }
  if (nPos === 0 || nNeg === 0) return null;

  const indexed = Array.from({ length: n }, (_, i) => ({ p: probs[i]!, y: labels[i]! }));
  indexed.sort((a, b) => a.p - b.p);

  let sumPosRanks = 0;
  let i = 0;
  while (i < n) {
    let j = i + 1;
    while (j < n && indexed[j]!.p === indexed[i]!.p) j++;
    // 1-based average rank for ties across [i, j)
    const avgRank = (i + 1 + j) / 2;
    for (let k = i; k < j; k++) {
      if (indexed[k]!.y === 1) sumPosRanks += avgRank;
    }
    i = j;
  }

  const u = sumPosRanks - (nPos * (nPos + 1)) / 2;
  return u / (nPos * nNeg);
}

/** Compute ECE, top-class confidence ECE, Brier score, and exact AUROC on `pTrue`. */
export function scoreCalibration(
  predictions: readonly PairPrediction[],
  options: { numBins?: number; unorderedPairs?: boolean } = {},
): CalibrationMetrics {
  const numBins = options.numBins ?? 10;
  const { unique } = deduplicatePredictions(predictions, options.unorderedPairs ?? false);
  const n = unique.length;
  if (n === 0) {
    return { ece: 0, confidenceEce: 0, brier: 0, auroc: null, bins: [] };
  }

  const probs = unique.map(item => Math.min(1, Math.max(0, Number.isFinite(item.pTrue) ? item.pTrue : 0)));
  const labels = unique.map(item => item.label);

  let brierSum = 0;
  for (let i = 0; i < n; i++) {
    const diff = probs[i]! - labels[i]!;
    brierSum += diff * diff;
  }
  const brier = brierSum / n;

  const binSumsP = new Array<number>(numBins).fill(0);
  const binSumsY = new Array<number>(numBins).fill(0);
  const binCounts = new Array<number>(numBins).fill(0);

  const confSumsC = new Array<number>(numBins).fill(0);
  const confSumsAcc = new Array<number>(numBins).fill(0);
  const confCounts = new Array<number>(numBins).fill(0);

  for (let i = 0; i < n; i++) {
    const p = probs[i]!;
    const y = labels[i]!;
    const bIdx = Math.min(numBins - 1, Math.floor(p * numBins));
    binCounts[bIdx]! += 1;
    binSumsP[bIdx]! += p;
    binSumsY[bIdx]! += y;

    const conf = Math.max(p, 1 - p);
    const pred = p >= 0.5 ? 1 : 0;
    const correct = pred === y ? 1 : 0;
    const cIdx = Math.min(numBins - 1, Math.floor(conf * numBins));
    confCounts[cIdx]! += 1;
    confSumsC[cIdx]! += conf;
    confSumsAcc[cIdx]! += correct;
  }

  let ece = 0;
  const bins: CalibrationMetrics['bins'] = [];
  for (let b = 0; b < numBins; b++) {
    const count = binCounts[b]!;
    const lower = b / numBins;
    const upper = (b + 1) / numBins;
    if (count > 0) {
      const meanProbability = binSumsP[b]! / count;
      const empiricalPositiveRate = binSumsY[b]! / count;
      const gap = Math.abs(empiricalPositiveRate - meanProbability);
      ece += (count / n) * gap;
      bins.push({ binIndex: b, lower, upper, count, meanProbability, empiricalPositiveRate, gap });
    } else {
      bins.push({ binIndex: b, lower, upper, count: 0, meanProbability: 0, empiricalPositiveRate: 0, gap: 0 });
    }
  }

  let confidenceEce = 0;
  for (let b = 0; b < numBins; b++) {
    const count = confCounts[b]!;
    if (count > 0) {
      const meanConf = confSumsC[b]! / count;
      const meanAcc = confSumsAcc[b]! / count;
      confidenceEce += (count / n) * Math.abs(meanAcc - meanConf);
    }
  }

  const auroc = computeAuroc(labels, probs);
  return { ece, confidenceEce, brier, auroc, bins };
}

/**
 * Compute confidence-threshold escalation curve over `thresholds`.
 * A pair is handled locally when its confidence `max(pTrue, 1 - pTrue) >= threshold` (blocked pairs have confidence 1.0);
 * otherwise it is escalated to a frontier model or human reviewer.
 */
export function computeEscalationCurve(
  predictions: readonly PairPrediction[],
  thresholds: readonly number[] = DEFAULT_ESCALATION_THRESHOLDS,
  unorderedPairs = false,
): EscalationPoint[] {
  const { unique } = deduplicatePredictions(predictions, unorderedPairs);
  const total = unique.length;

  return thresholds.map(threshold => {
    const local: PairPrediction[] = [];
    let hybridTp = 0;
    let hybridFp = 0;
    let hybridFn = 0;
    let hybridTn = 0;

    for (const item of unique) {
      const p = Math.min(1, Math.max(0, Number.isFinite(item.pTrue) ? item.pTrue : 0));
      const conf = item.blocked ? 1.0 : Math.max(p, 1 - p);
      if (conf >= threshold) {
        local.push(item);
        const gold = item.label === 1;
        const pred = Boolean(item.predicted);
        if (gold && pred) hybridTp++;
        else if (!gold && pred) hybridFp++;
        else if (gold && !pred) hybridFn++;
        else hybridTn++;
      } else {
        // Oracle frontier/human escalation resolves uncertain items accurately.
        if (item.label === 1) hybridTp++;
        else hybridTn++;
      }
    }

    const localMetrics = scoreClassification(local, { unorderedPairs });
    const handledLocally = local.length;
    const escalated = total - handledLocally;
    const coverage = total > 0 ? handledLocally / total : 1;
    const escalationRate = total > 0 ? escalated / total : 0;

    const hybridPos = hybridTp + hybridFn;
    const hybridPredPos = hybridTp + hybridFp;
    const oracleHybridPrecision =
      hybridPos === 0 && hybridPredPos === 0 ? 1 : hybridPredPos > 0 ? hybridTp / hybridPredPos : 0;
    const oracleHybridRecall =
      hybridPos === 0 && hybridPredPos === 0 ? 1 : hybridPos > 0 ? hybridTp / hybridPos : 0;
    const oracleHybridF1 =
      oracleHybridPrecision + oracleHybridRecall > 0
        ? (2 * oracleHybridPrecision * oracleHybridRecall) / (oracleHybridPrecision + oracleHybridRecall)
        : 0;
    const oracleHybridAccuracy = total > 0 ? (hybridTp + hybridTn) / total : 1;

    return {
      threshold,
      handledLocally,
      escalated,
      coverage,
      escalationRate,
      localPrecision: localMetrics.precision,
      localRecall: localMetrics.recall,
      localF1: localMetrics.f1,
      localAccuracy: localMetrics.accuracy,
      oracleHybridPrecision,
      oracleHybridRecall,
      oracleHybridF1,
      oracleHybridAccuracy,
    };
  });
}

/** Exact linear-interpolated percentile (p in [0, 100]) over non-empty latencies. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0]!;
  const rank = (Math.min(100, Math.max(0, p)) / 100) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  const frac = rank - lo;
  return sorted[lo]! * (1 - frac) + sorted[hi]! * frac;
}

/** Initialize zeroed failure-category map. */
export function emptyFailureCounts(): Record<FailureCategory, number> {
  return {
    type_check_rejection: 0,
    verifier_rejection: 0,
    model_error: 0,
    timeout: 0,
    parse_error: 0,
    crash: 0,
  };
}
