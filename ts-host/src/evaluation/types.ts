import type { Candidate, ExecutorIdentity, InferencePolicy, ProgramDescriptor } from '../adaptation/types.js';
import type { NatlangRuntime, InvocationTrace, ModelDriver, NatlangRuntimeOptions } from '../runtime/runtime.js';
import type { ModelTurnRequest, ModelTurn } from '../protocol/model.js';
export type Split = 'train' | 'validation' | 'test';
export type EvaluationCase<I = unknown, E = unknown> = { id: string; group: string; split: Split; input: I; expected?: E; slices?: readonly string[] };
export type MetricResult = { quality: number; gates?: Record<string, boolean>; metrics?: Record<string, number>; feedback?: string;
  judge?: 'accepted' | 'rejected' | 'uncertain' | 'unavailable' };
export type Usage = { modelCalls: number; inputTokens: number | null; outputTokens: number | null; cost: number | null;
  /** Physical model-serving requests spent on scoring only. Missing in older results; null means unavailable.
   * modelCalls remains the logical driver-invocation count, including generation and scoring. */
  scoringRequests?: number | null };
/** A real executor exchange, captured before scoring; judge exchanges are never training targets. */
export type EvaluationModelTurn = { invocation_id: string | null; parent_call_id: string | null; turn: number;
  request: ModelTurnRequest; reply: ModelTurn };
export type FixtureEntryBinding = { export_path: string[]; input_arguments: string[]; inputs: Record<string, unknown>; service_inputs: string[] };
export type EvaluationResult = { id: string; caseId: string; split: Split; status: 'scored' | 'candidate-invalid' | 'infrastructure-error' | 'cancelled';
  quality: number | null; gates: Record<string, boolean>; metrics: Record<string, number>; feedback: string;
  outcome: { kind: 'returned' | 'threw'; value?: unknown; error?: { name: string; message: string; outcome?: string } };
  observation?: unknown; observations?: Readonly<Record<string, unknown>>;
  coverage: readonly string[]; usage: Usage; latencyMs: number; traces: readonly InvocationTrace[];
  modelTurns?: readonly EvaluationModelTurn[];
  fixtureEntry?: { calls: number; inputs: Record<string, unknown>; service_inputs: string[] } };
export type EvaluationBatch = { results: readonly EvaluationResult[]; quality: number | null; gatesPassed: boolean; digest: string };
export type BudgetLimits = { maxRollouts: number; maxProposals: number; maxModelCalls: number;
  maxInputTokens?: number; maxOutputTokens?: number; maxElapsedMs?: number; maxCost?: number;
  /** Dollar prices and provider-guaranteed upper bounds, required for hard monetary caps. */
  pricing?: { inputPerMillion: number; outputPerMillion: number };
  requestBounds?: { maxInputTokens: number; maxOutputTokens: number } };
export type FixtureContext = { runtime: NatlangRuntime; program: ProgramDescriptor; seed: number; signal: AbortSignal;
  /** Original authored program directory; fixture assets live here, not beside emitted JavaScript. */
  readonly programRoot: string;
  observations: import('./fixtures.js').FixtureObservationStore;
  judge(request: ModelTurnRequest): Promise<ModelTurn>;
  loadFreshProgram(): Promise<Record<string, unknown>> };
export type EvaluationFixture = { execute(): unknown | Promise<unknown>;
  observe?(result: unknown, outcome: EvaluationResult['outcome']): unknown | Promise<unknown>; dispose?(): unknown | Promise<unknown> };
export type EvaluationSuite<I = unknown, E = unknown> = {
  id: string; program: { root: string; id: string; entry: string; guidance?: string };
  components: readonly string[] | 'lambda-only' | 'guidance-only' | 'joint';
  cases: string | readonly EvaluationCase<I, E>[];
  teaching?: { objective: string; demonstration?: (row: EvaluationCase<I,E>) => unknown;
    memory?: { identity: string; retrieveInput(query: string, signal?: AbortSignal): Promise<unknown> };
    oracle?: { identity: string; group(input: I): string; expected(input: I): Promise<E> } };
  models?: { executor: string; reflection?: string; judge?: string; decision?: string };
  executorIdentity: ExecutorIdentity; policy?: InferencePolicy; budget: BudgetLimits;
  services?: ProgramDescriptor['services'];
  systemPrompt?: string;
  fixture: { create(testCase: EvaluationCase<I, E>, context: FixtureContext): EvaluationFixture | Promise<EvaluationFixture> };
  score(testCase: EvaluationCase<I, E>, observation: unknown, outcome: EvaluationResult['outcome']): MetricResult | Promise<MetricResult>;
  feedback?: (testCase: EvaluationCase<I, E>, result: EvaluationResult) => unknown;
  requiredGates?: readonly string[];
  selection?: { tieBreak?: 'baseline' | 'modelCalls' | 'latency' | 'cost'; maxMeanLatencyMs?: number; maxModelCalls?: number; maxCost?: number };
};
export type PreparedSuite = { suite: EvaluationSuite; moduleURL: string; cases: readonly EvaluationCase[];
  program: ProgramDescriptor; readonly programRoot: string; suiteHash: string; components: readonly string[]; compiledEntry: string };
export type ComponentRouteMeta = {
  caseId: string;
  component: string | null;
  callId: string | null;
  kind: 'turn' | 'decision';
};
export type EvaluationWeights = {
  manifest: import('../adaptation/weights/manifest.js').WeightManifest;
  available: ReadonlySet<string>; nativeState: boolean;
  executor: import('../native/neuralese-store.js').NativeModelIdentity;
};
export type EvaluateOptions = { weights?: EvaluationWeights; split?: Split; caseIds?: readonly string[]; candidate?: Candidate; seed?: number; replicate?: number;
  driver: ModelDriver; signal?: AbortSignal; timeoutMs?: number; retries?: number; runId?: string;
  /** Training only. Invoked before metering so replayed prefixes consume no provider calls. */
  trainingTurn?: (caseId: string, request: ModelTurnRequest, meta?: ComponentRouteMeta) => { replay: ModelTurn } | { teacher: ModelDriver } | undefined;
  /** Training only. Routes individual authored Natlang components (both turns and finite decisions) to an alternate driver for causal attribution. */
  componentRouting?: (meta: ComponentRouteMeta) => { driver: ModelDriver; role?: 'executor' | 'reflection' } | undefined;
  /** Set when `componentRouting` may route a decision call to a driver that supports `.decide`. */
  routingHasDecisions?: boolean;
  /** Retain exact generated executor requests/replies for verified teacher collection. */
  capture?: boolean | 'generated-only';
  /** Actual executor of this measurement, e.g. a teacher running the student's authored program. */
  executorIdentity?: ExecutorIdentity;
  /** Canonical IR fixture entry binding: checked at the actual exported function call, before execution. */
  fixtureEntry?: FixtureEntryBinding;
  calls?: false;
  judge?: ModelDriver;
  /** Separate scored-decision backend and its own readout settings, retained across worker execution. */
  decisionModel?: NatlangRuntimeOptions['decisionModel'];
  gateway?: import('./usage.js').UsageGateway };
