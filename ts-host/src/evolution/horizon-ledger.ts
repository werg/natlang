/**
 * Asynchronous Multi-Horizon Settlement Ledger, Shadow-Portfolio GRPO Grouping,
 * Cluster-Triggered Architect Detection, and Walk-Forward Multi-Regime Admission Gate
 * for `natlang evolve`.
 *
 * Enables continual live paper-trading & long-horizon agent evolution where decisions
 * are emitted at time `t`, frozen with their full trajectory / compressed Neuralese state /
 * sampling logprobs / policy version, and settled asynchronously when `t + horizonMs` passes.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { FourChannelExporter, type EvolutionSplit, type RunProvenance } from './exporter.js';

export type HorizonBucket =
  | 'intraday_15m'
  | 'intraday_1h'
  | 'intraday_4h'
  | 'swing_1d'
  | 'swing_5d'
  | 'position_20d'
  | 'position_long';

export type TradingPortfolioMetrics = {
  totalReturn: number;
  benchmarkReturn: number;
  excessReturn: number;
  maxDrawdown: number;
  windowVolatility: number;
  costDragRatio: number;
  rmsRejections?: number;
  killSwitchTriggered?: boolean;
  sharpe?: number;
  sortino?: number;
};

export type HorizonSettlementResult = {
  reward: number;
  passed: boolean;
  excessReturn: number;
  volNormalizedAlpha: number;
  drawdownPenalty: number;
  costPenalty: number;
  rmsPenalty: number;
  metrics: TradingPortfolioMetrics;
  privilegedHindsightBlock?: string;
};

export type PendingHorizonRecord = {
  schema: 'natlang.evolve.pending-horizon/1';
  decisionId: string;
  shadowGroupId: string;
  candidateIndex: number;
  isAnchorHold: boolean;
  domain: string;
  split: EvolutionSplit;
  decisionTsMs: number;
  horizonMs: number;
  settleTsMs: number;
  horizonBucket: HorizonBucket;
  policyVersion: number;
  regimeTag: string;
  strategyTag: string;
  catalystCategory?: string;
  prompt: string;
  actions?: readonly unknown[];
  activeSoftStates?: readonly string[];
  retrievedKbIds?: readonly string[];
  mountedPackages?: readonly string[];
  trajectory?: readonly Record<string, unknown>[];
  executionGraph?: readonly Record<string, unknown>[];
  samplingLogprobs?: readonly number[];
  provenance?: RunProvenance;
  settled: boolean;
  settledTsMs?: number;
  settlement?: HorizonSettlementResult;
};

export type SettledGrpoDatum = {
  decisionId: string;
  shadowGroupId: string;
  horizonBucket: HorizonBucket;
  regimeTag: string;
  policyVersion: number;
  policyLag: number;
  lagWeight: number;
  clipLow: number;
  clipHigh: number;
  reward: number;
  advantage: number;
  weightedAdvantage: number;
  isAnchorHold: boolean;
  privilegedHindsightBlock?: string;
};

export type SettledGrpoBatch = {
  currentPolicyVersion: number;
  datumCount: number;
  groupCount: number;
  skippedIneligible: number;
  skippedStale: number;
  skippedZeroSpread: number;
  datums: SettledGrpoDatum[];
};

export type SettledFailureCluster = {
  regimeTag: string;
  horizonBucket: HorizonBucket;
  strategyTag: string;
  sampleCount: number;
  meanReward: number;
  meanExcessReturn: number;
  winRate: number;
  tStat: number;
  recommendedAction: string;
};

export type WalkForwardRegimeResult = {
  regimeTag: string;
  baselineScore: number;
  candidateScore: number;
  candidateMaxDrawdown?: number;
};

export type WalkForwardAdmissionReport = {
  admitted: boolean;
  meanBaseline: number;
  meanCandidate: number;
  aggregateLift: number;
  worstRegimeDelta: number;
  maxDrawdownObserved: number;
  multipleTestingAdjustedLift: number;
  numTrials: number;
  reason: string;
  perRegime: readonly (WalkForwardRegimeResult & { delta: number })[];
};

export function classifyHorizonBucket(horizonMs: number): HorizonBucket {
  const sec = Math.max(1, Number(horizonMs) / 1000);
  if (sec <= 900 * 1.15) return 'intraday_15m';
  if (sec <= 3600 * 1.15) return 'intraday_1h';
  if (sec <= 14400 * 1.15) return 'intraday_4h';
  if (sec <= 86400 * 1.15) return 'swing_1d';
  if (sec <= 86400 * 5 * 1.15) return 'swing_5d';
  if (sec <= 86400 * 20 * 1.15) return 'position_20d';
  return 'position_long';
}

export function scoreTradingHorizonOutcome(input: {
  portfolioReturn: number;
  benchmarkReturn: number;
  windowVolatility: number;
  maxIntraHorizonDrawdown: number;
  costDragRatio: number;
  rmsRejections?: number;
  killSwitchTriggered?: boolean;
  isHoldAction?: boolean;
  drawdownPenaltyCoef?: number;
  rmsViolationPenalty?: number;
  netExposure?: number;
  grossExposure?: number;
}): Omit<HorizonSettlementResult, 'metrics' | 'privilegedHindsightBlock'> {
  const rmsRej = Math.max(0, Math.floor(input.rmsRejections ?? 0));
  const portfolioReturn = Number(input.portfolioReturn);
  const benchmarkReturn = Number(input.benchmarkReturn);
  const rawExcess = portfolioReturn - benchmarkReturn;
  const hasNet = input.netExposure !== undefined && Number.isFinite(input.netExposure);
  const betaEff = hasNet
    ? Math.max(-1.25, Math.min(1.25, Number(input.netExposure)))
    : input.isHoldAction
      ? 0
      : 1;
  const idioAlpha = portfolioReturn - betaEff * benchmarkReturn;
  const reportedExcess = hasNet ? idioAlpha : rawExcess;

  if (input.killSwitchTriggered) {
    return {
      reward: -1,
      passed: false,
      excessReturn: reportedExcess,
      volNormalizedAlpha: -4,
      drawdownPenalty: 1,
      costPenalty: 0,
      rmsPenalty: 1,
    };
  }
  const drawdownPenalty = (input.drawdownPenaltyCoef ?? 2.0) * Math.max(0, Number(input.maxIntraHorizonDrawdown));
  const costPenalty = 1.5 * Math.max(0, Number(input.costDragRatio));
  const rmsPenalty = Math.min(0.75, (input.rmsViolationPenalty ?? 0.25) * rmsRej);

  let raw: number;
  let volNormalizedAlpha: number;
  if (input.isHoldAction && rmsRej === 0) {
    const bmVol = Math.max(0.005, Number(input.windowVolatility));
    volNormalizedAlpha = -benchmarkReturn / bmVol;
    raw = Math.max(-0.2, Math.min(0.2, 0.2 * Math.tanh(0.5 * volNormalizedAlpha)));
  } else if (
    !input.isHoldAction &&
    input.grossExposure !== undefined &&
    Number.isFinite(input.grossExposure) &&
    Number(input.grossExposure) <= 1e-4
  ) {
    // Anti-hack guard: claiming action="trade" with zero deployed capital must NEVER beat HOLD.
    const bmVol = Math.max(0.005, Number(input.windowVolatility));
    const zHold = -benchmarkReturn / bmVol;
    const holdBase = Math.max(-0.2, Math.min(0.2, 0.2 * Math.tanh(0.5 * zHold)));
    volNormalizedAlpha = -1.0;
    raw = Math.min(holdBase - 0.1, -0.05) - drawdownPenalty - costPenalty - rmsPenalty;
  } else {
    const effAlpha = hasNet
      ? portfolioReturn <= 0 || idioAlpha <= 0
        ? Math.min(portfolioReturn, idioAlpha)
        : 0.5 * portfolioReturn + 0.5 * idioAlpha
      : rawExcess;
    const hasGross =
      input.grossExposure !== undefined && Number.isFinite(input.grossExposure) && Number(input.grossExposure) > 1e-6;
    const deployScale = hasGross ? Math.max(0.25, Math.min(1.5, Number(input.grossExposure))) : 1.0;
    const effVol = hasGross
      ? Math.max(0.0025, Number(input.windowVolatility) * deployScale)
      : Math.max(0.005, Number(input.windowVolatility));
    volNormalizedAlpha = effAlpha / effVol;
    raw = Math.tanh(0.8 * volNormalizedAlpha) - drawdownPenalty - costPenalty - rmsPenalty;
  }

  const reward = Math.max(-1, Math.min(1, raw));
  return {
    reward,
    passed: reward > 0 && rmsRej === 0 && !input.killSwitchTriggered,
    excessReturn: reportedExcess,
    volNormalizedAlpha,
    drawdownPenalty,
    costPenalty,
    rmsPenalty,
  };
}

function toEpochMs(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  return Math.abs(n) > 1e11 ? n : Math.round(n * 1000);
}

function normalizeSplit(raw: unknown): EvolutionSplit {
  const s = String(raw ?? 'holdout').trim().toLowerCase();
  if (s === 'train' || s === 'holdout' || s === 'sanity') return s;
  return 'holdout';
}

function normalizeHorizonBucket(raw: unknown, horizonMs: number): HorizonBucket {
  const s = String(raw ?? '').trim();
  if (
    s === 'intraday_15m' ||
    s === 'intraday_1h' ||
    s === 'intraday_4h' ||
    s === 'swing_1d' ||
    s === 'swing_5d' ||
    s === 'position_20d' ||
    s === 'position_long'
  ) {
    return s;
  }
  return classifyHorizonBucket(horizonMs);
}

function normalizeSettlementResult(
  raw: unknown,
  fallbackWindowVol: number,
): HorizonSettlementResult | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const sr = raw as Record<string, unknown>;
  const rawMetrics = (sr.metrics && typeof sr.metrics === 'object'
    ? (sr.metrics as Record<string, unknown>)
    : {}) as Record<string, unknown>;
  const totalReturn = Number(rawMetrics.totalReturn ?? rawMetrics.total_return ?? 0);
  const benchmarkReturn = Number(rawMetrics.benchmarkReturn ?? rawMetrics.benchmark_return ?? 0);
  const excessReturn = Number(
    sr.excessReturn ?? sr.excess_return ?? rawMetrics.excessReturn ?? rawMetrics.excess_return ?? (totalReturn - benchmarkReturn),
  );
  const maxDrawdown = Number(rawMetrics.maxDrawdown ?? rawMetrics.max_drawdown ?? 0);
  const windowVolatility = Number(
    rawMetrics.windowVolatility ?? rawMetrics.window_volatility ?? fallbackWindowVol ?? 0.015,
  );
  const costDragRatio = Number(
    rawMetrics.costDragRatio ?? rawMetrics.cost_drag_ratio ?? sr.costDragRatio ?? sr.cost_drag_ratio ?? 0,
  );
  const rmsRejectionsRaw = rawMetrics.rmsRejections ?? rawMetrics.rms_rejections ?? sr.rmsRejections ?? sr.rms_rejections;
  const killSwitchRaw =
    rawMetrics.killSwitchTriggered ??
    rawMetrics.kill_switch_triggered ??
    rawMetrics.kill_switch_active ??
    sr.killSwitchTriggered ??
    sr.kill_switch_triggered ??
    sr.kill_switch_active;

  const metrics: TradingPortfolioMetrics = {
    totalReturn,
    benchmarkReturn,
    excessReturn,
    maxDrawdown,
    windowVolatility,
    costDragRatio,
    ...(rmsRejectionsRaw !== undefined ? { rmsRejections: Number(rmsRejectionsRaw) } : {}),
    ...(killSwitchRaw !== undefined ? { killSwitchTriggered: Boolean(killSwitchRaw) } : {}),
    ...(rawMetrics.sharpe !== undefined ? { sharpe: Number(rawMetrics.sharpe) } : {}),
    ...(rawMetrics.sortino !== undefined ? { sortino: Number(rawMetrics.sortino) } : {}),
  };

  const hindsight = sr.privilegedHindsightBlock ?? sr.privileged_hindsight_block;
  return {
    reward: Number(sr.reward ?? 0),
    passed: Boolean(sr.passed),
    excessReturn,
    volNormalizedAlpha: Number(sr.volNormalizedAlpha ?? sr.vol_normalized_alpha ?? 0),
    drawdownPenalty: Number(sr.drawdownPenalty ?? sr.drawdown_penalty ?? 0),
    costPenalty: Number(sr.costPenalty ?? sr.cost_penalty ?? 0),
    rmsPenalty: Number(sr.rmsPenalty ?? sr.rms_penalty ?? 0),
    metrics,
    ...(typeof hindsight === 'string' && hindsight.length > 0 ? { privilegedHindsightBlock: hindsight } : {}),
  };
}

/**
 * Normalize either a camelCase TS record (`natlang.evolve.pending-horizon/1`)
 * or a snake_case Python record (`natlang.trading.pending-horizon/1`) into canonical `PendingHorizonRecord`.
 */
export function normalizePendingHorizonRecord(raw: unknown): PendingHorizonRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  if (typeof obj.decisionId === 'string') {
    const horizonMs = Number(obj.horizonMs ?? 0);
    const decisionTsMs = Number(obj.decisionTsMs ?? 0);
    const settleTsMs = obj.settleTsMs !== undefined ? Number(obj.settleTsMs) : decisionTsMs + horizonMs;
    const settlement = normalizeSettlementResult(obj.settlement, 0.015);
    return {
      ...(obj as unknown as PendingHorizonRecord),
      schema: 'natlang.evolve.pending-horizon/1',
      split: normalizeSplit(obj.split),
      decisionTsMs,
      horizonMs,
      settleTsMs,
      horizonBucket: normalizeHorizonBucket(obj.horizonBucket, horizonMs),
      settled: Boolean(obj.settled),
      ...(settlement ? { settlement } : {}),
    };
  }

  if (typeof obj.decision_id === 'string') {
    const decisionTsMs = toEpochMs(obj.decision_ts ?? 0);
    const horizonMs = Math.round(Number(obj.horizon_seconds ?? 0) * 1000);
    const settleTsMs = obj.settle_ts !== undefined ? toEpochMs(obj.settle_ts) : decisionTsMs + horizonMs;
    const settledTsMs = obj.settled_ts !== undefined && obj.settled_ts !== null ? toEpochMs(obj.settled_ts) : undefined;
    const stateRef = (obj.compressed_state_ref && typeof obj.compressed_state_ref === 'object'
      ? (obj.compressed_state_ref as Record<string, unknown>)
      : {}) as Record<string, unknown>;
    const softStates: string[] = [];
    for (const k of ['market_state_block_id', 'news_state_block_id']) {
      const v = stateRef[k];
      if (typeof v === 'string' && v.length > 0) softStates.push(v);
    }
    const prompt =
      typeof obj.prompt === 'string'
        ? obj.prompt
        : typeof stateRef.crisp_portfolio_anchor === 'string'
          ? stateRef.crisp_portfolio_anchor
          : '';
    const windowVolEst = Number(obj.window_vol_estimate ?? 0.015);
    const settlement = normalizeSettlementResult(obj.settlement_result ?? obj.settlement, windowVolEst);

    return {
      schema: 'natlang.evolve.pending-horizon/1',
      decisionId: obj.decision_id,
      shadowGroupId: String(obj.shadow_group_id ?? ''),
      candidateIndex: Number(obj.candidate_index ?? 0),
      isAnchorHold: Boolean(obj.is_anchor_hold ?? false),
      domain: String(obj.domain ?? 'trading'),
      split: normalizeSplit(obj.split),
      decisionTsMs,
      horizonMs,
      settleTsMs,
      horizonBucket: normalizeHorizonBucket(obj.horizon_bucket, horizonMs),
      policyVersion: Number(obj.policy_version ?? 0),
      regimeTag: String(obj.regime_tag ?? 'unknown'),
      strategyTag: String(obj.strategy_tag ?? 'discretionary'),
      ...(typeof obj.catalyst_category === 'string' ? { catalystCategory: obj.catalyst_category } : {}),
      prompt,
      ...(Array.isArray(obj.actions) ? { actions: obj.actions } : {}),
      ...(softStates.length > 0 ? { activeSoftStates: softStates } : {}),
      ...(Array.isArray(obj.retrieved_kb_ids)
        ? { retrievedKbIds: obj.retrieved_kb_ids.map((x) => String(x)) }
        : {}),
      ...(Array.isArray(obj.trajectory)
        ? { trajectory: obj.trajectory as Record<string, unknown>[] }
        : {}),
      ...(Array.isArray(obj.execution_graph)
        ? { executionGraph: obj.execution_graph as Record<string, unknown>[] }
        : {}),
      ...(Array.isArray(obj.sampling_logprobs)
        ? { samplingLogprobs: obj.sampling_logprobs.map((x) => Number(x)) }
        : {}),
      settled: Boolean(obj.settled ?? false),
      ...(settledTsMs !== undefined ? { settledTsMs } : {}),
      ...(settlement ? { settlement } : {}),
    };
  }

  return null;
}

export class HorizonSettlementLedger {
  readonly filePath: string;
  private readonly records = new Map<string, PendingHorizonRecord>();

  constructor(filePath: string) {
    this.filePath = resolve(filePath);
    mkdirSync(dirname(this.filePath), { recursive: true });
    this.reload();
  }

  reload(): void {
    this.records.clear();
    if (!existsSync(this.filePath)) return;
    const raw = readFileSync(this.filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        const normalized = normalizePendingHorizonRecord(parsed);
        if (normalized) {
          this.records.set(normalized.decisionId, normalized);
        }
      } catch {
        // Ignore truncated trailing line after crash
      }
    }
  }

  private persist(rec: PendingHorizonRecord): void {
    appendFileSync(this.filePath, `${JSON.stringify(rec)}\n`, 'utf8');
  }

  register(input: Omit<PendingHorizonRecord, 'schema' | 'horizonBucket' | 'settleTsMs' | 'settled'> & {
    settleTsMs?: number;
    horizonBucket?: HorizonBucket;
  }): PendingHorizonRecord {
    const rec: PendingHorizonRecord = {
      schema: 'natlang.evolve.pending-horizon/1',
      ...input,
      settleTsMs: input.settleTsMs ?? input.decisionTsMs + input.horizonMs,
      horizonBucket: input.horizonBucket ?? classifyHorizonBucket(input.horizonMs),
      settled: false,
    };
    this.records.set(rec.decisionId, rec);
    this.persist(rec);
    return rec;
  }

  get(decisionId: string): PendingHorizonRecord | undefined {
    return this.records.get(decisionId);
  }

  all(): PendingHorizonRecord[] {
    return Array.from(this.records.values());
  }

  pending(): PendingHorizonRecord[] {
    return Array.from(this.records.values()).filter((r) => !r.settled);
  }

  settled(): PendingHorizonRecord[] {
    return Array.from(this.records.values()).filter((r) => r.settled);
  }

  dueAt(nowTsMs: number): PendingHorizonRecord[] {
    return this.pending().filter((r) => r.settleTsMs <= nowTsMs);
  }

  markSettled(
    decisionId: string,
    settledTsMs: number,
    settlement: HorizonSettlementResult,
  ): PendingHorizonRecord {
    const existing = this.records.get(decisionId);
    if (!existing) {
      throw new Error(`Unknown pending horizon decisionId "${decisionId}"`);
    }
    const updated: PendingHorizonRecord = {
      ...existing,
      settled: true,
      settledTsMs,
      settlement,
    };
    this.records.set(decisionId, updated);
    this.persist(updated);
    return updated;
  }
}

export function computeHorizonStratifiedDrGrpo(
  settled: readonly PendingHorizonRecord[],
  options: {
    currentPolicyVersion: number;
    maxPolicyLag?: number;
    lagDecayGamma?: number;
    baseClipLow?: number;
    baseClipHigh?: number;
    excludedIds?: ReadonlySet<string>;
  },
): SettledGrpoBatch {
  const maxLag = options.maxPolicyLag ?? 32;
  const gamma = options.lagDecayGamma ?? 0.96;
  const baseLow = options.baseClipLow ?? 0.2;
  const baseHigh = options.baseClipHigh ?? 5.0;
  const excluded = options.excludedIds ?? new Set<string>();

  const groups = new Map<string, PendingHorizonRecord[]>();
  let skippedIneligible = 0;
  let skippedStale = 0;

  for (const rec of settled) {
    if (!rec.settled || !rec.settlement) continue;
    if (rec.split !== 'train' || excluded.has(rec.decisionId) || excluded.has(rec.shadowGroupId)) {
      skippedIneligible++;
      continue;
    }
    const lag = Math.max(0, options.currentPolicyVersion - rec.policyVersion);
    if (lag > maxLag) {
      skippedStale++;
      continue;
    }
    const key = `${rec.shadowGroupId}::${rec.horizonBucket}`;
    const list = groups.get(key) ?? [];
    list.push(rec);
    groups.set(key, list);
  }

  const datums: SettledGrpoDatum[] = [];
  let skippedZeroSpread = 0;

  for (const members of groups.values()) {
    if (members.length < 2) {
      skippedZeroSpread++;
      continue;
    }
    const rewards = members.map((m) => m.settlement!.reward);
    const minR = Math.min(...rewards);
    const maxR = Math.max(...rewards);
    if (maxR - minR < 1e-5) {
      skippedZeroSpread++;
      continue;
    }
    const mean = rewards.reduce((a, b) => a + b, 0) / rewards.length;

    for (const rec of members) {
      const lag = Math.max(0, options.currentPolicyVersion - rec.policyVersion);
      const lagWeight = gamma ** lag;
      const tighten = Math.max(0.25, lagWeight);
      const clipLow = 1 - (1 - baseLow) * tighten;
      const clipHigh = 1 + (baseHigh - 1) * tighten;
      const adv = rec.settlement!.reward - mean;
      datums.push({
        decisionId: rec.decisionId,
        shadowGroupId: rec.shadowGroupId,
        horizonBucket: rec.horizonBucket,
        regimeTag: rec.regimeTag,
        policyVersion: rec.policyVersion,
        policyLag: lag,
        lagWeight,
        clipLow,
        clipHigh,
        reward: rec.settlement!.reward,
        advantage: adv,
        weightedAdvantage: adv * lagWeight,
        isAnchorHold: rec.isAnchorHold,
        ...(rec.settlement!.privilegedHindsightBlock
          ? { privilegedHindsightBlock: rec.settlement!.privilegedHindsightBlock }
          : {}),
      });
    }
  }

  return {
    currentPolicyVersion: options.currentPolicyVersion,
    datumCount: datums.length,
    groupCount: new Set(datums.map((d) => d.shadowGroupId)).size,
    skippedIneligible,
    skippedStale,
    skippedZeroSpread,
    datums,
  };
}

export function detectSettledFailureClusters(
  settled: readonly PendingHorizonRecord[],
  options: {
    minSamples?: number;
    maxMeanReward?: number;
    minNegativeTStat?: number;
  } = {},
): SettledFailureCluster[] {
  const minSamples = options.minSamples ?? 8;
  const maxMean = options.maxMeanReward ?? -0.05;
  const minNegT = options.minNegativeTStat ?? -1.5;

  const buckets = new Map<string, PendingHorizonRecord[]>();
  for (const rec of settled) {
    if (!rec.settled || !rec.settlement || rec.isAnchorHold) continue;
    const key = `${rec.regimeTag}||${rec.horizonBucket}||${rec.strategyTag}`;
    const list = buckets.get(key) ?? [];
    list.push(rec);
    buckets.set(key, list);
  }

  const out: SettledFailureCluster[] = [];
  for (const members of buckets.values()) {
    if (members.length < minSamples) continue;
    const rews = members.map((m) => m.settlement!.reward);
    const alphas = members.map((m) => m.settlement!.excessReturn);
    const meanR = rews.reduce((a, b) => a + b, 0) / rews.length;
    const variance = rews.reduce((acc, r) => acc + (r - meanR) ** 2, 0) / Math.max(1, rews.length - 1);
    const se = Math.sqrt(Math.max(0, variance)) / Math.sqrt(rews.length);
    const tStat = se > 1e-12 ? meanR / se : meanR < 0 ? -10 : 0;
    if (meanR <= maxMean && tStat <= minNegT) {
      const first = members[0]!;
      out.push({
        regimeTag: first.regimeTag,
        horizonBucket: first.horizonBucket,
        strategyTag: first.strategyTag,
        sampleCount: members.length,
        meanReward: meanR,
        meanExcessReturn: alphas.reduce((a, b) => a + b, 0) / alphas.length,
        winRate: rews.filter((r) => r > 0).length / rews.length,
        tStat,
        recommendedAction: `Invoke living-domain Architect on ${first.strategyTag} in ${first.regimeTag} (${first.horizonBucket}): n=${members.length}, meanReward=${meanR.toFixed(3)}, t=${tStat.toFixed(2)}`,
      });
    }
  }
  return out.sort((a, b) => a.meanReward - b.meanReward);
}

export function evaluateWalkForwardRegimeGate(
  results: readonly WalkForwardRegimeResult[],
  options: {
    minAggregateLift?: number;
    maxSingleRegimeRegression?: number;
    maxAllowedDrawdown?: number;
    numTrials?: number;
  } = {},
): WalkForwardAdmissionReport {
  const minLift = options.minAggregateLift ?? 0.0;
  const maxReg = options.maxSingleRegimeRegression ?? 0.15;
  const maxDdCap = options.maxAllowedDrawdown ?? 0.2;
  const numTrials = Math.max(1, Math.floor(options.numTrials ?? 1));
  if (results.length === 0) {
    return {
      admitted: false,
      meanBaseline: 0,
      meanCandidate: 0,
      aggregateLift: 0,
      worstRegimeDelta: 0,
      maxDrawdownObserved: 0,
      multipleTestingAdjustedLift: 0,
      numTrials,
      reason: 'no walk-forward regime results supplied',
      perRegime: [],
    };
  }
  const enriched = results.map((r) => ({ ...r, delta: r.candidateScore - r.baselineScore }));
  const meanBaseline = enriched.reduce((a, r) => a + r.baselineScore, 0) / enriched.length;
  const meanCandidate = enriched.reduce((a, r) => a + r.candidateScore, 0) / enriched.length;
  const aggregateLift = meanCandidate - meanBaseline;
  const worstRegimeDelta = Math.min(...enriched.map((r) => r.delta));
  const maxDrawdownObserved = Math.max(...enriched.map((r) => r.candidateMaxDrawdown ?? 0));
  // Multiple-testing hurdle scaling conservatively with sqrt(2 * ln(numTrials)) / sqrt(n)
  const deltas = enriched.map((r) => r.delta);
  const varDelta =
    deltas.length > 1
      ? deltas.reduce((acc, d) => acc + (d - aggregateLift) ** 2, 0) / (deltas.length - 1)
      : 0;
  const seDelta = Math.sqrt(Math.max(0, varDelta)) / Math.sqrt(deltas.length);
  const selectionHaircut = numTrials > 1 ? seDelta * Math.sqrt(2 * Math.log(numTrials)) : 0;
  const multipleTestingAdjustedLift = aggregateLift - selectionHaircut;

  const reasons: string[] = [];
  if (multipleTestingAdjustedLift < minLift) {
    reasons.push(
      `multipleTestingAdjustedLift ${multipleTestingAdjustedLift.toFixed(4)} < ${minLift} (numTrials=${numTrials})`,
    );
  }
  if (worstRegimeDelta < -maxReg) reasons.push(`worstRegimeDelta ${worstRegimeDelta.toFixed(4)} < -${maxReg}`);
  if (maxDrawdownObserved > maxDdCap) reasons.push(`maxDrawdown ${maxDrawdownObserved.toFixed(4)} > ${maxDdCap}`);

  return {
    admitted: reasons.length === 0,
    meanBaseline,
    meanCandidate,
    aggregateLift,
    worstRegimeDelta,
    maxDrawdownObserved,
    multipleTestingAdjustedLift,
    numTrials,
    reason: reasons.length === 0 ? 'passed multi-regime walk-forward admission gate' : reasons.join('; '),
    perRegime: enriched,
  };
}

export async function settleDueHorizonsAndExport(options: {
  ledger: HorizonSettlementLedger;
  nowTsMs: number;
  settleFn: (rec: PendingHorizonRecord) => Promise<HorizonSettlementResult | null> | HorizonSettlementResult | null;
  exporter?: FourChannelExporter;
  currentPolicyVersion?: number;
}): Promise<{
  settledRecords: PendingHorizonRecord[];
  exportedCount: number;
  grpoBatch: SettledGrpoBatch;
  failureClusters: SettledFailureCluster[];
}> {
  const due = options.ledger.dueAt(options.nowTsMs);
  const settledRecords: PendingHorizonRecord[] = [];
  let exportedCount = 0;

  for (const rec of due) {
    const res = await options.settleFn(rec);
    if (!res) continue;
    const updated = options.ledger.markSettled(rec.decisionId, options.nowTsMs, res);
    settledRecords.push(updated);
    if (options.exporter && updated.split === 'train') {
      const ok = options.exporter.recordExecutor({
        domain: updated.domain,
        taskId: updated.decisionId,
        taskFamily: `trading_${updated.horizonBucket}`,
        sourceGroup: updated.shadowGroupId,
        split: updated.split,
        attemptId: updated.decisionId,
        attemptIndex: updated.candidateIndex,
        mountedPackages: [...(updated.mountedPackages ?? ['domain-trading'])],
        mountedCapabilities: ['multi-asset-execution', 'firehose-compression'],
        exercisedCapabilities: [updated.strategyTag],
        activeSoftStates: updated.activeSoftStates ? [...updated.activeSoftStates] : undefined,
        retrievedKbIds: updated.retrievedKbIds ? [...updated.retrievedKbIds] : undefined,
        prompt: updated.prompt,
        actions: updated.actions,
        passed: res.passed,
        reward: res.reward,
        criticalFailure: Boolean(res.metrics.killSwitchTriggered),
        strongerModelAssisted: false,
        compiledHit: false,
        turns: Math.max(1, updated.trajectory?.length ?? 1),
        tokens: 0,
        milestones: [],
        verifierSummary: `horizon=${updated.horizonBucket} excess=${res.excessReturn.toFixed(4)} reward=${res.reward.toFixed(4)}`,
        trajectory: updated.trajectory,
        executionGraph: updated.executionGraph,
        horizonMs: updated.horizonMs,
        settledAt: options.nowTsMs,
        shadowGroupId: updated.shadowGroupId,
        policyVersion: updated.policyVersion,
        regimeTag: updated.regimeTag,
        portfolioMetrics: res.metrics,
        provenance: updated.provenance,
      });
      if (ok) exportedCount++;
    }
  }

  const allSettled = options.ledger.settled();
  const maxVer =
    options.currentPolicyVersion ??
    allSettled.reduce((acc, r) => Math.max(acc, r.policyVersion), 0);
  const grpoBatch = computeHorizonStratifiedDrGrpo(allSettled, { currentPolicyVersion: maxVer });
  const failureClusters = detectSettledFailureClusters(allSettled);

  return {
    settledRecords,
    exportedCount,
    grpoBatch,
    failureClusters,
  };
}
