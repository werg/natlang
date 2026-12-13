/** Canonical product catalog record normalized across Abt-Buy, Amazon-Google, and WDC Products. */
export type ProductRecord = {
  id: string;
  name: string;
  description?: string;
  brand?: string;
  price?: string;
  currency?: string;
};

/** One labeled reference pair retrieved from the official training split during runtime adaptation. */
export type ReferencePair = {
  left: ProductRecord;
  right: ProductRecord;
  sameProduct: boolean;
  note?: string;
};

/** One labeled pair from an official benchmark split (train, valid, or test). */
export type LabeledPair = {
  pairId: string;
  leftId: string;
  rightId: string;
  left: ProductRecord;
  right: ProductRecord;
  label: 0 | 1;
  isHardNegative?: boolean;
};

/** Supported official entity-matching datasets. */
export type DatasetName = 'abt-buy' | 'amazon-google' | 'wdc-hard';

/** WDC Products gold-standard unseen-entity test variants. */
export type WdcTestVariant = '050un' | '100un' | '000un';

/** Loaded dataset bundle with tables (when available) and official splits. */
export type LoadedDataset = {
  name: DatasetName;
  dataDir: string;
  manifestSha256: string | null;
  sourceUrl: string | null;
  archiveSha256: string | null;
  tableA?: Map<string, ProductRecord>;
  tableB?: Map<string, ProductRecord>;
  train: LabeledPair[];
  valid: LabeledPair[];
  test: LabeledPair[];
  wdcVariant?: WdcTestVariant;
};

/** Failure categories required by BENCHMARK_SPEC.md Common Protocol. */
export type FailureCategory =
  | 'type_check_rejection'
  | 'verifier_rejection'
  | 'model_error'
  | 'timeout'
  | 'parse_error'
  | 'crash';

/** Per-pair prediction and telemetry record emitted by the benchmark engine. */
export type PairPrediction = {
  pairId: string;
  leftId: string;
  rightId: string;
  label: 0 | 1;
  predicted: boolean;
  pTrue: number;
  confidence: number;
  blocked: boolean;
  scored: boolean;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  modelCalls: number;
  retrievedExamples: number;
  failureCategory?: FailureCategory;
  error?: string;
};

/** Exact binary classification metrics. */
export type ClassificationMetrics = {
  tp: number;
  fp: number;
  fn: number;
  tn: number;
  total: number;
  positives: number;
  negatives: number;
  predictedPositives: number;
  duplicatesDropped: number;
  precision: number;
  recall: number;
  f1: number;
  accuracy: number;
};

/** Calibration metrics computed over predicted match probabilities `pTrue`. */
export type CalibrationMetrics = {
  ece: number;
  confidenceEce: number;
  brier: number;
  auroc: number | null;
  bins: Array<{
    binIndex: number;
    lower: number;
    upper: number;
    count: number;
    meanProbability: number;
    empiricalPositiveRate: number;
    gap: number;
  }>;
};

/** One operating point along the confidence-threshold escalation curve. */
export type EscalationPoint = {
  threshold: number;
  handledLocally: number;
  escalated: number;
  coverage: number;
  escalationRate: number;
  localPrecision: number;
  localRecall: number;
  localF1: number;
  localAccuracy: number;
  oracleHybridPrecision: number;
  oracleHybridRecall: number;
  oracleHybridF1: number;
  oracleHybridAccuracy: number;
};

/** Exact blocking statistics for both split-level pre-filtering and optional full-table blocking. */
export type BlockingStats = {
  enabled: boolean;
  splitPairs: number;
  passedPairs: number;
  blockedPairs: number;
  splitReductionRatio: number;
  splitPositiveRecall: number;
  splitPositivesTotal: number;
  splitPositivesPassed: number;
  tableCartesianPairs?: number;
  tableCandidatePairs?: number;
  tableReductionRatio?: number;
  tableBlockingRecall?: number;
};

/** Evaluation summary for one correction count (k = 0 for frozen, or k in [0, 20, 50, 100, 200]). */
export type CorrectionStepReport = {
  corrections: number;
  correctionPositives: number;
  correctionNegatives: number;
  domainNotes: string[];
  classification: ClassificationMetrics;
  calibration: CalibrationMetrics;
  blocking: BlockingStats;
  escalationCurve: EscalationPoint[];
  calls: number;
  scoredPairs: number;
  unscoredModelPairs: number;
  blockedPairs: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  costUsdPer1kPairs: number | null;
  wallSeconds: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  failuresTotal: number;
  failuresByCategory: Record<FailureCategory, number>;
};

/** Full provenance receipt JSON written by `run_benchmark`. */
export type BenchmarkReceipt = {
  schema: 'natlang.benchmark.entity-matching/v1';
  timestampUtc: string;
  gitCommit: string | null;
  gitDirty: boolean | null;
  programSha256: string;
  dataset: DatasetName;
  adaptDataset: DatasetName;
  crossDomainTransfer: boolean;
  wdcTestVariant?: WdcTestVariant;
  split: 'valid' | 'test';
  datasetManifestSha256: string | null;
  datasetSourceUrl: string | null;
  datasetArchiveSha256: string | null;
  adaptDatasetArchiveSha256: string | null;
  arm: 'frozen' | 'adapting';
  model: string;
  endpoint: string | null;
  profile: string | null;
  adaptationArtifactPath: string | null;
  adaptationArtifactDigest: string | null;
  blockingEnabled: boolean;
  maxPairs: number | null;
  seed: number;
  topKExamples: number;
  temperature: number;
  decisionSamples: number;
  concurrency: number;
  zeroLeakageVerified: boolean;
  steps: CorrectionStepReport[];
};
