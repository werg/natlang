import {providerFailureEvidence} from '../protocol/operational-error.js';
import { buildJitCallContextQuery, resolveJitContextFlags } from '../runtime/jit.js';
import { compactCaptures, trajectoryTurn } from '../runtime/trajectory.js';
import { createEpisodeCallStore, episodeCallStoreShared } from '../platform/machine-store.js';
import { episodeCallStoreRoot, runInEpisodeCallStore } from '../runtime/episode-call-store.js';
import { checkRequiredActions } from './required-actions.js';
import { checkRequiredServiceReceipt } from './service-receipt.js';
import { checkReportCompleteness, type ReportCompletenessSpec } from './report-completeness.js';
import { bindServiceAliases, type ServiceAliasSpec } from './service-aliases.js';
import { observeRequiredServiceCalls } from './service-calls.js';
import { checkRequiredRootIteration } from './required-iteration.js';
import { checkHintedTechnique, hintedTechnique, techniqueAccepted } from './required-technique.js';
import { observeGreenhouseControl } from './greenhouse-control.js';
export { trajectoryTurn } from '../runtime/trajectory.js';
import { nativeStateRuntimeOptions } from '../model/native-state-client.js';
import { loadPromptStates, promptStatesDirectory } from '../model/prompt-states.js';
import { loadProgramWeights, programWeightsPath } from '../adaptation/weights/program-weights.js';
import type { WeightBinding } from '../adaptation/weights/binding.js';
import { controlledProviderProfile, type ProviderRequestControls } from './provider-request-controls.js';
import { createHash, randomUUID } from 'node:crypto';
import { acquireJournalSpool, type JournalSpool } from './journal-spool.js';
import { setTimeout as sleep } from 'node:timers/promises';
import { rateLimited, transportFailure, retryWaitMs, retryAfterMs, providerFinishReason, providerRequestRetryable, providerAuthFailure, underlyingError } from './retry.js';
import { mkdir, open, readFile, readdir, rename, stat, unlink } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { archiveNeuraleseReplyArtifacts, HttpNeuraleseStore, neuraleseServerModelTurn } from '../model/neuralese-server.js';
import { MemoryNeuraleseStore } from '../native/neuralese-store.js';
import { openAICompatibleModelTurn } from '../model/openai-compatible.js';
import { createManagedModelSession } from '../model/local-server.js';
import { resolveModelChoice } from '../model/config.js';
import { TypeScriptEnvironment } from '../platform/node-environment.js';
import { NativeToolAgent } from '../native/agent.js';
import type { GuidanceRun } from '../native/training-guidance.js';
import { programGuidanceIdentity, type ProgramGuidance } from '../guidance/program.js';
import { trainingGuidance } from '../platform/guidance-writer.js';
import type { PromptRendering } from '../native/system-prompts.js';
import { SYSTEM_PROMPT } from '../native/prompt.js';
import { NodeNativeRuntime } from '../node-runtime.js';
import { Folder } from '../native/scoped-fs.js';
import { dump, MISSING } from '../native/values.js';
import { externalModule } from '../native/external.js';
import { checkTrustedExactVerifier } from './trusted-exact-verifier.js';
import { checkFunctionEffects } from './function-effects.js';
import { findCodebaseItem } from '../native/runtime.js';
import type { LambdaNode, Value } from '../native/values.js';
import { PROGRAM_VERSION, prepareProgramNode, programDefinition, type ProgramRecord } from './program.js';
import { ensuresGate } from '../runtime/kernel.js';
import { validateEvaluationFixture, executeEvaluationFixture } from './evaluation-fixture.js';
import { fileReturnValue, checkFilesWithJudge, checkFileReturn, DATA_QUALITY_VERSION, FILE_CONTENT_COMPARISON_VERSION, checkOracle } from './oracle.js';
import { modelOracleJudge } from './model-judge.js';
import { callMatcher } from './replay.js';
import type { FileToolSurface } from '../native/prompt.js';
import type { Handoff } from './handoff.js';
import { replacesPlantedFailure } from './seeded-failure.js';
import { quarantineReason, retiredFamily, generationHoldReason } from './curriculum-policy.js';
import { checkAuthoring, type AuthoringSpec } from './authoring.js';
import { checkCodebase, type CodebaseCheckSpec } from './codebase-check.js';
import { WorldBridge, type WorldSpec } from './world-bridge.js';
import { ANSWER_COMPARISON_VERSION, type FilesOracle } from '../evaluation/oracles.js';
import type { DecisionRequest, DecisionScorer, DecisionScores, ModelStreamProgress, ModelTurn, ModelTurnRequest } from '../protocol/model.js';
import { activeRecorder } from '../native/model-recording.js';
import { sampleOption, derivedSeed, decisionSamplingTemperature, resolveUnreasonedDecisionTemperature } from '../runtime/seeded-decision.js';
import { closeProviderSession, ProviderActionCycleTimeoutError, ProviderRequestTimeoutError,
  withProviderActionCycle, withProviderRequestDeadline } from './provider-deadline.js';
import type { CollectionLivenessSnapshot } from './collection-liveness.js';
import { registerTrace, releaseTrace, traceFor } from '../native/graph.js';
import { NATIVE_TOOL_SCHEMA } from '../native/tool-surface.js';
import { hostCaptures, type CaptureSource } from '../exact-capture/host-capture.js';
import { checkItemResultBinding, type ItemResultBindingSpec } from './item-result-binding.js';
import { RefinementChecker, type RefinementFailure, type RefinementJudge } from '../native/refinement.js';
import { createTeacherTextNeuralese, TEACHER_TEXT_NEURALESE_PROMPT } from '../model/teacher-text-neuralese.js';
import { createInContextNeuralese } from '../model/in-context-neuralese.js';
import { loadVirtualNatlang } from '../runtime/virtual-project.js';
import { nodePlatform } from '../platform/node.js';
import { currentFrame, type Frame } from '../runtime/context.js';

export const TEACHER_BATCH_VERSION = 'natlang.teacher_batch.native/1';
export const TEACHER_TRAJECTORY_VERSION = 'natlang.teacher_trajectory.native/1';
export const TEACHER_PARTIAL_VERSION = 'natlang.teacher_partial.native/1';
const TOOL_SCHEMA = NATIVE_TOOL_SCHEMA;
export const EXECUTION_PLAN_VERSION = 'execution-plan-tool/2';
export const PROVIDER_REQUEST_TIMEOUT_POLICY_VERSION = 'pi-provider-request-timeout/1';
export const PROVIDER_ACTION_CYCLE_POLICY_VERSION = 'pi-provider-action-cycle/1';
const PROVIDER_CLEANUP_TIMEOUT_MS = 15_000;
const MAX_PROVIDER_TIMEOUT_MS = 2_147_483_647;
// The plan is the turn's training reasoning: it says what decides the step (for a conclusion, the reasons that settle
// it) before the step, so a concluding turn does not train a conclusion without its reasons.
export const EXECUTION_PLAN_PROMPT = 'Before taking the next action, make a concise execution plan from the current ' +
  'instructions and evidence. First state briefly what the evidence so far shows that decides this step (for a ' +
  'conclusion, the reasons that settle it), then plan only the next useful step and any immediate checks it needs; ' +
  'do not execute the step yet. Call execution_plan exactly once with the plan.';
const EXECUTION_PLAN_TOOL = { type: 'function', function: { name: 'execution_plan',
  description: 'Record the concise plan that will guide the next action. This tool does not execute the plan.',
  parameters: { type: 'object', properties: { plan: { type: 'string',
    description: 'Briefly, what the evidence shows that decides the next step and why; then the step.' } },
    required: ['plan'], additionalProperties: false } } };

export type { ProgramRecord };
export type IndexedRecord = { index: number; record: ProgramRecord };
/** Add container attribution without changing event fields or merging per-invocation sequence spaces. */
export function collectedInvocationTraceEvents(runId: string, rootEvents: Record<string, unknown>[],
  childTraces: import('../runtime/runtime.js').InvocationTrace[]): Record<string, unknown>[] {
  const tag = (events: Record<string, unknown>[], invocationId: string, traceRole: 'root' | 'child') =>
    events.map(event => ({ ...event, trace_role: traceRole, trace_invocation_id: invocationId }));
  const actualRoot = rootEvents.find(event => event.kind === 'manifest')?.run_id;
  return [...tag(rootEvents, typeof actualRoot === 'string' ? actualRoot : runId, 'root'),
    ...childTraces.flatMap(child => tag(child.events, child.callId, 'child'))];
}
export type ProvenanceOptions = { modelId: string; rootSeed: number; systemPrompt: string;
  /** Native prompt/tool rendering, shared with the serving engine for student rollouts. */
  promptRendering?: PromptRendering;
  /** The agent's context budget in prompt tokens (see NativeToolAgent contextTokens). */
  contextTokens: number; toolSurfaceSha256: string;
  /** Model turns allowed per call; unlimited unless set. A collection run should set one. */
  /** Caller-supplied execution adapter for external fixtures; identity is pinned in provenance. */
  execution?: {identity:string;run:typeof executeProgram};
  maxTurns?: number;
  /** Sampling temperature; greedy unless set. Reasoning models are tuned for sampling (Ling: 1.0) and, decoded
   * greedily, can skip their thinking. */
  temperature?: number;
  /** Optional training-only exploration temperature for unreasoned decision readouts (`readout: instant` /
   * `decisionSamples === 0` / no reasoning stream). Falls back to `NATLANG_RL_UNREASONED_DECISION_TEMPERATURE` when
   * positive and finite; unset by default. */
  unreasonedDecisionTemperature?: number;
  /** Reasoning samples per `readout: decision` call (NativeToolAgent `decisionSamples`; default DECISION_SAMPLES). */
  decisionSamples?: number;
  endpoint?: string; chatCompletionsUrl?: string; apiKeyEnv?: string;
  provider?: string; piOptions?: Record<string, unknown>;
  providerRequestControls?: ProviderRequestControls;
  chatRequestControls?: Record<string, unknown>;
  /** In-run training guidance (`x_natlang_guidance` of the chat controls), handed to the agent, never sent on the wire. */
  trainingGuidance?: GuidanceRun;
  /** Stored native program guidance (a `natlang.memetic-program-guidance/1` binding, or a scoped list of them): each call
   * of the run, root and nested, imports its function's binding, else the program-wide one, in the tool loop's system
   * prompt and the decision readout's (NativeToolAgent programGuidance). */
  programGuidance?: ProgramGuidance;
  /** Native value-channel transport to an explicitly configured Neuralese server. */
  neuraleseServer?: boolean;
  /** Explicit teacher-only literal text transport; carries no native representation or training claim. */
  textNeuraleseEmulation?: boolean;
  /** Neuralese as the serving engines read it, without an engine (model/in-context-neuralese.ts): operator calls and
   * typed Neuralese values run the runtime's own paths, and each request shows a state as its text in place. The replay
   * of authored teacher episodes (sft_sources replay) uses it, so the replay renders what the authored trajectory did. */
  inContextNeuralese?: boolean;
  /** Optional collection-specific maximum wall time for one Pi provider request. */
  providerRequestTimeoutMs?: number;
  /** Optional collection-specific maximum wall time for preparation plus provider turns in one action cycle. */
  providerActionCycleTimeoutMs?: number;
  request?: Record<string, unknown>; cacheStableTools?: boolean;
  /** Elicit one required execution_plan tool call before every model action and use it as the turn's reasoning. */
  executionPlans?: boolean; executionPlanTokens?: number; actionMaxTokens?: number;
  /** The file tools directory reducers offer (native/prompt.ts); all unless set. */
  fileTools?: FileToolSurface;
  /** Who answered: a model being taught (student), a teacher, or a case's scripted reference solution. */
  collectionRole?: 'student' | 'teacher' | 'reference';
  /** A separately identified model for rubric-backed `judged` oracles. */
  judgeModel?: { modelId: string; endpoint?: string; provider?: string; piOptions?: Record<string, unknown> };
  /** Optional compiler runtime hooks (e.g. live Mode-P T3 HTTP JIT compilation); off unless configured. */
  compiler?: import('../runtime/runtime.js').NatlangRuntimeOptions['compiler'];
  /** Optional compiled program weights manifest or tune.build directory (`binding: 'program'` soft states / adapters). */
  programWeights?: string };
export type CollectorConfig = ProvenanceOptions & { jobs: string; output: string; workers: number;
  /** Bounded local durable journal root; completed artifacts are hash-verified into jobs before the spool is retired. */
  journalSpoolRoot?: string;
  /** Immutable bytes parsed by the CLI; absent custom callers cannot attest source-bound errors. */
  sourceSha256?: string;
  /** Optional low-sensitivity live state for diagnosing an idle, unresolved collection. */
  collectionState?: (snapshot: CollectionLivenessSnapshot) => void;
  /** Legacy whole-case retry count. New runs default to zero because this re-runs the authored row/effects. */
  transportRetries?: number;
  /** Retry an individual unchanged provider request before unwinding the authored invocation. */
  requestRetries?: number;
  retryDelayMs?: number;
  modelConcurrency?: number; maxModelRequests?: number;
  /** Optional append-only per-case lease/terminal journal used by reviewed pool supervisors. */
  caseEventsFile?: string;
  /** For large pools, keep exact per-case result files live and write the merged export only at final flush. */
  finalExportOnly?: boolean;
  /** Worker n starts its first job n times this later, so a rate-limited provider does not see them all at once. */
  workerStaggerMs?: number;
  /** Result files of earlier runs whose finished rows stand in for jobs of the same program (see reusedRow). */
  reuse?: string[];
  /** The model server's shared KV buffer in tokens; requests wait to fit into it (see KvBudget). Unset: no limit. */
  kvTokens?: number;
  /** Earlier tool surfaces whose rows the operator declares equivalent to the current one for reuse. */
  reuseSurfaces?: string[] };
export type TeacherRow = Record<string, unknown> & { task: { program_ir: ProgramRecord };
  provenance: Record<string, unknown>; outcome?: Record<string, unknown> };
export type JobRunner = (item: IndexedRecord, expected: Record<string, unknown>, signal?: AbortSignal) => Promise<TeacherRow>;

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.entries(value as Record<string, unknown>)
    .sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`).join(',')}}`;
  return JSON.stringify(value);
}
export const sha256 = (value: string | Uint8Array): string => createHash('sha256').update(value).digest('hex');
/**
 * Whether a decisive marker appears in a run's own execution graph (service results, iteration states and other
 * runtime-recorded observations; never the model's own text). Shared by the collector's stop evidence and curriculum
 * admission of `runtime_graph` markers. A string marker may appear inside a JSON string, hence the escaped form.
 */
export function graphShowsMarker(graph: unknown, marker: string): boolean {
  const observed = typeof graph === 'string' ? graph : JSON.stringify(graph ?? []);
  return observed.includes(marker) || observed.includes(JSON.stringify(marker).slice(1, -1));
}
const ITERATION_STEP_MARKER = /^"phase":"step","step":\d+,"state_hash":"([0-9a-f]{16})"$/;
/** The case's decisive `iterateOn` step markers (`"phase":"step","step":N,"state_hash":"H"`). */
export function iterationStepMarkers(record: ProgramRecord): string[] {
  return (((record as { curriculum?: { decisive?: { marker?: unknown }[] } }).curriculum?.decisive) ?? [])
    .map(item => item.marker).filter((marker): marker is string => typeof marker === 'string' && ITERATION_STEP_MARKER.test(marker));
}
/** How often each state hash was the result of a program TypeScript function (`step_state`, runtime option traceStepStates). */
export function stepStateCounts(events: readonly Record<string, unknown>[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const event of events) if (event.kind === 'step_state' && typeof event.state_hash === 'string')
    counts.set(event.state_hash, (counts.get(event.state_hash) ?? 0) + 1);
  return counts;
}
/**
 * A plain loop's equivalent of an `iterateOn` step marker: the marker names a state the iteration revisits (the
 * cycle that makes the stop decisive), and the run's own calls of the program's step function produced that state at
 * least twice, i.e. the loop ran the real step function and saw the state recur. Only runtime-recorded results count.
 */
export function loopShowsIterationMarker(stepStates: ReadonlyMap<string, number>, marker: string): boolean {
  const hash = ITERATION_STEP_MARKER.exec(marker)?.[1];
  return hash !== undefined && (stepStates.get(hash) ?? 0) >= 2;
}
/**
 * A text file's single terminal newline is part of its content only when the task says so: the case's instructions
 * (its `.nl` files) mention a newline or line ending. Otherwise `content` compares accept one missing or extra
 * terminal LF/CRLF on non-JSON files (an explicit `terminal_newline` in the oracle wins).
 */
export function withTerminalNewlinePolicy(spec: FilesOracle, record: ProgramRecord): FilesOracle {
  if (spec.terminal_newline !== undefined || (spec.compare ?? 'exact') !== 'content') return spec;
  const instructions = Object.entries(record.semantics.files ?? {}).filter(([path]) => path.endsWith('.nl'))
    .map(([, text]) => String(text)).join('\n');
  return { ...spec, terminal_newline: /new[ -]?line|line[ -](?:break|ending)/i.test(instructions) ? 'exact' : 'lenient' };
}
export const recordDigest = (record: ProgramRecord): string => sha256(canonical(record));

export function effectiveSystemPrompt(options: Pick<ProvenanceOptions, 'systemPrompt' | 'textNeuraleseEmulation'>): string {
  return options.systemPrompt + (options.textNeuraleseEmulation ? TEACHER_TEXT_NEURALESE_PROMPT : '');
}

/**
 * The whole-case model-request budget of one case: the run's `maxModelRequests`, raised to the case's own
 * `semantics.episode_model_calls` when it declares one (a task whose program makes many judgment calls declares about
 * twice its reference run's calls, scripts/rl_tasks/sources/invented.py). A declaration never lowers the run's budget;
 * a run without a budget stays unbudgeted. NATLANG_CASE_MODEL_CALLS=0 ignores declarations.
 */
export function caseModelRequestBudget(record: ProgramRecord, runBudget: number | undefined): number | undefined {
  const declared = record.semantics.episode_model_calls;
  if (runBudget === undefined || declared === undefined || process.env.NATLANG_CASE_MODEL_CALLS === '0') return runBudget;
  if (!Number.isSafeInteger(declared) || declared < 1)
    throw new RangeError(`${record.id}: semantics.episode_model_calls must be a positive integer`);
  return Math.max(runBudget, declared);
}

export function validateFocusedRecord(record: ProgramRecord): void {
  if (record.version !== PROGRAM_VERSION || !['lambda_graph', 'lambda_source', 'evaluation_fixture'].includes(record.kind))
    throw new Error(`unsupported focused program IR: ${record.version}/${record.kind}`);
  if (!record.id || !record.semantics || typeof record.semantics !== 'object' || typeof record.semantics.root !== 'string' ||
      !record.semantics.root.endsWith('.nl') || !record.semantics.files || typeof record.semantics.files !== 'object' ||
      typeof record.semantics.files[record.semantics.root] !== 'string' || !record.semantics.inputs ||
      !Object.hasOwn(record.semantics, 'expected'))
    throw new Error('invalid focused program IR record');
  if (record.kind === 'evaluation_fixture' || record.semantics.evaluation_fixture) {
    validateEvaluationFixture(record);
    return;
  }
  if (record.semantics.folder_files &&
      (typeof record.semantics.folder_files !== 'object' || Array.isArray(record.semantics.folder_files) ||
       !Object.values(record.semantics.folder_files).every(value => typeof value === 'string')))
    throw new Error('folder_files must map relative paths to text');
  if (record.semantics.expected_files && !record.semantics.folder_files)
    throw new Error('expected_files requires folder_files');
  if (record.semantics.failure_seed &&
      (typeof record.semantics.failure_seed.code !== 'string' || !record.semantics.failure_seed.code.trim() ||
       (record.semantics.failure_seed.kind !== undefined &&
        !['compile', 'runtime', 'boundary'].includes(record.semantics.failure_seed.kind))))
    throw new Error('failure_seed must contain nonempty code and a supported failure kind');
  const controller = record.semantics.application_controller;
  if (controller !== undefined) {
    if (!controller || controller.schema !== 'natlang.application-controller/1' ||
        !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(controller.module) ||
        !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(controller.export) ||
        !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(controller.operations) ||
        !Array.isArray(controller.input_arguments) || controller.input_arguments.some(name =>
          typeof name !== 'string' || !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)) ||
        new Set(controller.input_arguments).size !== controller.input_arguments.length)
      throw new Error('application_controller must be a valid natlang.application-controller/1 declaration');
    if (typeof record.semantics.files[`${controller.module}.ts`] !== 'string' ||
        controller.input_arguments.some(name => !Object.hasOwn(record.semantics.inputs, name)) ||
        !record.semantics.files[record.semantics.root]?.includes(`uses: [${controller.module}]`) ||
        !record.semantics.files[`${record.semantics.root.slice(0, -3)}/${controller.operations}.nl`])
      throw new Error('application_controller module or bound input is absent from the task package');
  }
}

export async function loadRecords(path: string, start = 0, limit = 10, sourceText?: string): Promise<IndexedRecord[]> {
  if (!Number.isInteger(start) || start < 0 || !Number.isInteger(limit) || limit < 0)
    throw new RangeError('start must be nonnegative and limit must be nonnegative (zero means all)');
  const lines = (sourceText ?? await readFile(path, 'utf8')).split(/\r?\n/);
  const records: IndexedRecord[] = [];
  for (let index = start; index < lines.length && (limit === 0 || records.length < limit); index++) {
    if (!lines[index]!.trim()) continue;
    const record = JSON.parse(lines[index]!) as ProgramRecord;
    validateFocusedRecord(record);
    records.push({ index, record });
  }
  if (limit !== 0 && records.length !== limit) throw new Error('requested source range exceeds the frozen batch');
  return records;
}

export function jobKey({ index, record }: IndexedRecord): string {
  return `${String(index).padStart(6, '0')}-${recordDigest(record).slice(0, 16)}`;
}

function logProviderStreamProgress(role: 'teacher' | 'judge', provider: string, model: string,
  requestOrdinal: number, requestSha256: string, progress: ModelStreamProgress): void {
  try {
    process.stderr.write(`${JSON.stringify({ event: 'provider_stream_progress', role, provider,
      model, request_ordinal: requestOrdinal, request_sha256: requestSha256, ...progress })}\n`);
  } catch { /* progress logging must not affect collection */ }
}

export function expectedProvenance(record: ProgramRecord, options: ProvenanceOptions): Record<string, unknown> {
  return { program_ir_sha256: recordDigest(record), model: options.modelId, tool_schema: TOOL_SCHEMA,
    runtime: 'typescript-native', runtime_contract_version: 19, trajectory_link_version: 2, collector_version: TEACHER_BATCH_VERSION, execution_policy_version: 2, data_quality_version: DATA_QUALITY_VERSION,
    file_content_comparison_version: FILE_CONTENT_COMPARISON_VERSION,
    answer_comparison_version: ANSWER_COMPARISON_VERSION,
    counter_loop_policy_version: 2,
    tool_surface_sha256: options.toolSurfaceSha256, seed_policy: { mode: 'derived', root: options.rootSeed },
    system_prompt_sha256: sha256(effectiveSystemPrompt(options)), context_tokens: options.contextTokens,
    ...(options.programGuidance ? { program_guidance_sha256: sha256(canonical(programGuidanceIdentity(options.programGuidance))) } : {}),
    ...(options.programWeights ? { program_weights: options.programWeights } : {}),
    ...(options.compiler?.jit ? { compiler_jit: { compiler_sha: options.compiler.jit.compilerSha, policy_sha: options.compiler.jit.policySha } } : {}),
    ...(options.promptRendering ? { prompt_rendering: options.promptRendering } : {}),
    transport: options.provider ? 'pi-provider' : 'openai-compatible',
    neuralese_server: options.neuraleseServer ?? false,
    ...(options.textNeuraleseEmulation ? { neuralese_transport: { schema: 'natlang.teacher-text-neuralese-transport/1',
      mode: 'teacher-text/1', learned_vectors: false, qualification_certificate: false, training_admission: false,
      tokenizer: { kind: 'provider-native-unspecified', ids_claimed: false } } } : {}),
    ...(options.inContextNeuralese ? { neuralese_transport: { schema: 'natlang.in-context-neuralese/1',
      read: 'in-context-text', learned_vectors: false, tokenizer: { ids_claimed: false } } } : {}),
    ...(options.chatRequestControls ? { chat_request_controls: options.chatRequestControls } : {}),
    ...(options.provider ? { provider: options.provider, pi_options: options.piOptions ?? {},
      ...(options.providerRequestControls ? { provider_request_controls: options.providerRequestControls } : {}),
      stream_observation: { version: 'pi-stream-observation/3', detail: 'request-bound-delta-counts; private-bounded-final-call-previews; delta-repetition-summary', watchdog_refresh: false },
      ...(options.providerRequestTimeoutMs === undefined ? {} : { provider_request_timeout: {
        version: PROVIDER_REQUEST_TIMEOUT_POLICY_VERSION, timeout_ms: options.providerRequestTimeoutMs,
        retry: 'no-case-retry' } }),
      ...(options.providerActionCycleTimeoutMs === undefined ? {} : { provider_action_cycle: {
        version: PROVIDER_ACTION_CYCLE_POLICY_VERSION, timeout_ms: options.providerActionCycleTimeoutMs,
        retry: 'no-case-retry' } }),
      provider_cleanup: { timeout_ms: PROVIDER_CLEANUP_TIMEOUT_MS, scope: 'session-close-best-effort' } } : {}),
    ...(options.execution ? {execution_adapter:options.execution.identity} : {}),
    ...(options.maxTurns === undefined ? {} : { max_turns: options.maxTurns }),
    ...(options.temperature === undefined ? {} : { temperature: options.temperature }),
    ...(() => {
      const unreasoned = options.unreasonedDecisionTemperature !== undefined || options.request?.x_natlang_rl_capture
        ? resolveUnreasonedDecisionTemperature(options.unreasonedDecisionTemperature) : undefined;
      return unreasoned === undefined ? {} : { unreasoned_decision_temperature: unreasoned };
    })(),
    ...(options.decisionSamples === undefined ? {} : { decision_samples: options.decisionSamples }),
    ...(options.cacheStableTools ? { cache_stable_tools: true } : {}),
    ...(options.executionPlans ? { execution_plans: { version: EXECUTION_PLAN_VERSION,
      max_tokens: options.executionPlanTokens ?? 512 } } : {}),
    ...(options.actionMaxTokens === undefined ? {} : { action_max_tokens: options.actionMaxTokens }),
    collection_role: options.collectionRole ?? 'teacher',
    ...(record.handoff && record.semantics.failure_seed ? { seeded_handoff_version: 2 } : {}),
    ...(options.fileTools && options.fileTools !== 'all' ? { file_tools: options.fileTools } : {}),
    ...(options.judgeModel ? { judge: { model: options.judgeModel.modelId,
      ...(options.judgeModel.endpoint ? { endpoint_sha256: sha256(options.judgeModel.endpoint) } : {}),
      transport: options.judgeModel.provider ? 'pi-provider' : 'openai-compatible',
    ...(options.judgeModel.provider ? { provider: options.judgeModel.provider,
        pi_options: options.judgeModel.piOptions ?? {},
        stream_observation: { version: 'pi-stream-observation/3', detail: 'request-bound-delta-counts; private-bounded-final-call-previews; delta-repetition-summary', watchdog_refresh: false },
        ...(options.providerRequestTimeoutMs === undefined ? {} : { provider_request_timeout: {
          version: PROVIDER_REQUEST_TIMEOUT_POLICY_VERSION, timeout_ms: options.providerRequestTimeoutMs,
          retry: 'no-case-retry' } }),
        ...(options.providerActionCycleTimeoutMs === undefined ? {} : { provider_action_cycle: {
          version: PROVIDER_ACTION_CYCLE_POLICY_VERSION, timeout_ms: options.providerActionCycleTimeoutMs,
          retry: 'no-case-retry' } }),
        provider_cleanup: { timeout_ms: PROVIDER_CLEANUP_TIMEOUT_MS, scope: 'session-close-best-effort' } } : {}) } } : {}) };
}

export function resultMatches(row: unknown, record: ProgramRecord, expected: Record<string, unknown>): row is TeacherRow {
  if (!row || typeof row !== 'object') return false;
  const value = row as TeacherRow, provenance = value.provenance;
  return value.task?.program_ir?.id === record.id && !!provenance &&
    Object.entries(expected).every(([key, wanted]) => canonical(provenance[key]) === canonical(wanted));
}

async function readMatching(path: string, record: ProgramRecord,
  expected: Record<string, unknown>): Promise<TeacherRow | undefined> {
  try {
    const row = JSON.parse(await readFile(path, 'utf8')) as unknown;
    return resultMatches(row, record, expected) ? row : undefined;
  } catch { return; }
}

export async function writeAtomic(path: string, data: string | AsyncIterable<string>): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.tmp-${process.pid}-${randomUUID()}`;
  const handle = await open(temporary, 'wx');
  try {
    try {
      if (typeof data === 'string') await handle.writeFile(data);
      else for await (const chunk of data) await handle.writeFile(chunk);
      await handle.sync();
    } finally { await handle.close(); }
    await rename(temporary, path);
  } catch (error) { await unlink(temporary).catch(() => {}); throw error; }
}

async function mergeCompleted(records: IndexedRecord[], config: CollectorConfig): Promise<{ completed: number; missing: number[] }> {
  const missing: number[] = [];
  let completed = 0;
  async function* lines() {
    for (const item of records) {
      const expected = expectedProvenance(item.record, config);
      const path = join(config.jobs, `${jobKey(item)}.result.json`);
      const row = await readMatching(path, item.record, expected);
      if (row) { completed++; yield JSON.stringify(row) + '\n'; } else missing.push(item.index);
    }
  }
  await writeAtomic(config.output, lines());
  return { completed, missing };
}

const delay = (ms: number) => sleep(ms);

/**
 * Finished rows of earlier runs, by program digest. A row stands in for a job when the program, model, turn budget,
 * collection role, and handoff match, and it would have been collected the same way now (see reusedRow).
 * The tool surface and system prompt may differ only when the row was migrated
 * to the current finishing surface (scripts/inline-curriculum/migrate-status.mjs), since the row keeps the context
 * it was collected with. Later files win over earlier ones.
 */
async function reusableRows(paths: string[]): Promise<Map<string, Array<{ row: TeacherRow; path: string }>>> {
  const rows = new Map<string, Array<{ row: TeacherRow; path: string }>>();
  for (const path of paths) for (const line of (await readFile(path, 'utf8')).split(/\r?\n/)) {
    if (!line.trim()) continue;
    const row = JSON.parse(line) as TeacherRow, digest = row.provenance?.program_ir_sha256;
    if (typeof digest === 'string') rows.set(digest, [...rows.get(digest) ?? [], { row, path }]);
  }
  return rows;
}
/** Truncation notes from before cutoff.ts: read_page page markers, CUT OFF previews, comment cut-offs, char counts. */
const RETIRED_CUT_OFFS = /shown; read_page\(|CUT OFF: only the beginning|\/\* cut off:|more \(read to see\)|\(\d+ chars\)|more fields \(read to see\)/;
const REUSE_KEYS = ['program_ir_sha256', 'model', 'collection_role', 'seeded_handoff_version', 'execution_policy_version', 'data_quality_version', 'file_content_comparison_version', 'answer_comparison_version', 'counter_loop_policy_version', 'runtime_contract_version', 'trajectory_link_version', 'judge', 'neuralese_server'];
/** Turns before the limit at which the model is first told how many are left (native/agent.ts). */
const TURN_NOTICE = 4;
function reusedRow(found: { row: TeacherRow; path: string }, expected: Record<string, unknown>,
  surfaces: string[] = []): TeacherRow | undefined {
  const { row } = found;
  // A row reused before is judged by where it was actually collected, and keeps pointing there.
  const earlier = row.provenance.reused_from as { path: string; provenance: Record<string, unknown> } | undefined;
  const provenance = earlier?.provenance ?? row.provenance, path = earlier?.path ?? found.path;
  if (!REUSE_KEYS.every(key => canonical(provenance[key] ?? (key === 'collection_role' ? 'teacher' : key === 'neuralese_server' ? false : undefined)) ===
      canonical(expected[key] ?? (key === 'neuralese_server' ? false : undefined))))
    return;
  // Under another turn limit a run sees the same requests as long as no call came near either limit: the model is
  // told how many turns are left from TURN_NOTICE turns before the end. All turns, child calls' too, are counted.
  if (canonical(provenance.max_turns) !== canonical(expected.max_turns)) {
    const limits = [provenance.max_turns, expected.max_turns].map(Number);
    if (!limits.every(Number.isFinite) || ((row.trajectory ?? []) as unknown[]).length > Math.min(...limits) - TURN_NOTICE) return;
  }
  if (provenance.tool_surface_sha256 !== expected.tool_surface_sha256 && provenance.finish_surface_migration === undefined &&
      !surfaces.includes(String(provenance.tool_surface_sha256))) return;
  // A row stands in for a new run only if that run would have seen the same requests: it never rolled over into a
  // checkpoint (retired), and none of its prompts was large enough for compaction to have elided outputs.
  const turns = (row.trajectory ?? []) as Array<{ phase?: string; model_response?: { prompt_tokens?: number } }>;
  const budget = Number(expected.context_tokens);
  if (turns.some(turn => turn.phase === 'checkpoint' ||
      (Number.isFinite(budget) && (turn.model_response?.prompt_tokens ?? 0) > budget * 0.75))) return;
  // Nor did anything get shortened the way the runtime no longer shortens it (see native/cutoff.ts), or run into a
  // runtime fault fixed since: an unparsable inferred type, a failed eval with services but no report of the calls
  // it had already made, or tool-call markup taken as the result.
  const text = JSON.stringify(row.trajectory ?? []), semantics = row.task.program_ir.semantics as Record<string, unknown>;
  if (RETIRED_CUT_OFFS.test(text) || text.includes('bad character at')) return;
  if ((semantics.effects || semantics.world) && text.includes('Nothing else from this eval was kept') &&
      !text.includes('Already performed before the failure')) return;
  if (/<\/?(?:tool_call|function|parameter)\b/.test(JSON.stringify(row.outcome?.value ?? null))) return;
  return { ...row, provenance: { ...expected, reused_from: { path, provenance } } };
}

/** Queue incomplete jobs, publish each result atomically, and coalesce ordered merge exports. */
export async function collectBatch(records: IndexedRecord[], config: CollectorConfig, runner: JobRunner,
  signal?: AbortSignal, admissionSignal?: AbortSignal): Promise<{ completed: number; missing: number[] }> {
  if (!Number.isInteger(config.workers) || config.workers < 1) throw new RangeError('workers must be positive');
  const sourceSha256 = config.sourceSha256;
  if (sourceSha256 !== undefined && !/^[0-9a-f]{64}$/.test(sourceSha256))
    throw new Error('collector source SHA must bind the exact parsed immutable source bytes');
  const errorBinding = (expected: Record<string, unknown>) => ({
    program_ir_sha256: expected.program_ir_sha256,
    ...(sourceSha256 ? { source_sha256: sourceSha256 } : {}),
  });
  await mkdir(config.jobs, { recursive: true });
  if (config.caseEventsFile) await mkdir(dirname(config.caseEventsFile), { recursive: true });
  let caseEventFailure: unknown;
  let caseEventQueue = Promise.resolve();
  const caseEvent = (item: IndexedRecord, event: string, details: Record<string, unknown> = {}) => {
    if (!config.caseEventsFile || caseEventFailure) return Promise.resolve();
    caseEventQueue = caseEventQueue.then(async () => {
      const handle = await open(config.caseEventsFile!, 'a');
      try {
        await handle.writeFile(JSON.stringify({ event, at: new Date().toISOString(), index: item.index,
          program_id: item.record.id, program_ir_sha256: recordDigest(item.record), key: jobKey(item), ...details }) + '\n');
        await handle.sync();
      } finally { await handle.close(); }
    }).catch(error => { caseEventFailure = error; });
    return caseEventQueue;
  };
  const pending: IndexedRecord[] = [];
  const reusable = config.reuse?.length ? await reusableRows(config.reuse) :
    new Map<string, Array<{ row: TeacherRow; path: string }>>();
  let reused = 0, resumed = 0, incompatible = 0;
  for (const item of records) {
    const expected = expectedProvenance(item.record, config), path = join(config.jobs, `${jobKey(item)}.result.json`);
    if (await readMatching(path, item.record, expected)) {
      resumed++; await caseEvent(item, 'case_checkpoint', { disposition: 'already_complete' }); continue;
    }
    const hold = config.collectionRole === 'reference' ? undefined : generationHoldReason(item.record);
    if (hold) {
      await writeAtomic(join(config.jobs, `${String(item.index).padStart(6, '0')}.error.json`),
        JSON.stringify({ index: item.index, program_id: item.record.id, ...errorBinding(expected), generation_hold: hold, error: `generation held: ${hold}` }) + '\n');
      await caseEvent(item, 'case_held', { reason: hold });
      continue;
    }
    try { await readFile(path, 'utf8'); incompatible++; } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    // The last listed file with a qualifying row wins; a row that does not qualify never hides an earlier one.
    const row = (reusable.get(expected.program_ir_sha256 as string) ?? []).map(found => reusedRow(found, expected, config.reuseSurfaces))
      .filter(Boolean).at(-1);
    if (row) {
      await writeAtomic(path, JSON.stringify(row) + '\n'); reused++;
      await caseEvent(item, 'case_checkpoint', { disposition: 'reused' }); continue;
    }
    pending.push(item);
  }
  process.stderr.write(`queue: ${records.length} selected, ${resumed} already complete, ${reused} reused, ${pending.length} pending; ${config.workers} workers\n`);
  if (incompatible) process.stderr.write(`${incompatible} existing results did not match current provenance; inspect --reuse/--reuse-surfaces before recollecting\n`);
  if (reused) process.stderr.write(`reused ${reused} finished rows from ${config.reuse!.length} earlier result files\n`);
  // Work is picked up in a fixed pseudo-random order rather than shard order: a shard keeps a case's variants and
  // hint twins together, and running several long cases of one family at once fills the server's shared KV buffer.
  // The order depends only on the job keys, so it is the same on every resume; the merged output stays in shard order.
  pending.sort((a, b) => sha256(jobKey(a)).localeCompare(sha256(jobKey(b))));
  // The final-only pool mode relies on per-case files during collection and deliberately
  // leaves the aggregate absent until the final flush. The prepass has already validated
  // these resumed/reused per-case rows, so it can initialize progress without an export.
  let merged = config.finalExportOnly ? { completed: resumed + reused, missing: [] } :
    await mergeCompleted(records, config);
  // Job results are the durable checkpoints. Rebuilding the merged export is O(records), so do not
  // make each worker wait for its own full scan/write or allow concurrent snapshots to race.
  // A short coalescing window lets cases completing together share one export. The final flush below
  // is awaited, so a successful collectBatch still returns only after the ordered merge is current.
  let mergeDirty = false;
  let mergeFailure: unknown;
  let mergeTask: Promise<void> | undefined;
  const scheduleMerge = () => {
    mergeDirty = true;
    if (mergeTask || mergeFailure) return;
    mergeTask = (async () => {
      while (mergeDirty && !mergeFailure) {
        await delay(100);
        mergeDirty = false;
        try { merged = await mergeCompleted(records, config); }
        catch (error) { mergeFailure = error; }
      }
    })().finally(() => {
      mergeTask = undefined;
      if (mergeDirty && !mergeFailure) scheduleMerge();
    });
  };
  const flushMerge = async () => {
    scheduleMerge();
    while (mergeTask) await mergeTask;
    if (mergeFailure) throw mergeFailure;
    if (mergeDirty) return flushMerge();
    return merged;
  };
  let durableCompleted = merged.completed;
  let cursor = 0;
  const activeCases = new Map<number, { index: number; program_id: string }>();
  const publishCollectionState = (stage: string) => config.collectionState?.({
    stage, active_cases: [...activeCases.values()],
  });
  const worker = async (slot: number) => {
    if (slot && config.workerStaggerMs) await delay(slot * config.workerStaggerMs);
    // Stop admitting cases if the background export fails. Already-running cases may still
    // write their exact result files; flushMerge below then surfaces the export failure.
    while (cursor < pending.length && !signal?.aborted && !admissionSignal?.aborted &&
        !mergeFailure && !caseEventFailure) {
      const item = pending[cursor++]!, expected = expectedProvenance(item.record, config);
      await caseEvent(item, 'case_start');
      if (caseEventFailure) break;
      activeCases.set(slot, { index: item.index, program_id: item.record.id });
      publishCollectionState('case_run');
      let attempt = 0;
      while (true) try {
        const row = await runner(item, expected, signal);
        if (!resultMatches(row, item.record, expected)) throw new Error('job returned mismatched provenance');
        await writeAtomic(join(config.jobs, `${jobKey(item)}.result.json`),
          JSON.stringify({ ...row, trajectory: compactCaptures(row.trajectory) }) + '\n');
        durableCompleted++;
        await caseEvent(item, 'case_finish', { status: 'result', accepted: row.outcome?.accepted ?? null });
        if (!config.finalExportOnly) scheduleMerge();
        process.stderr.write(`completed ${item.index} ${item.record.id}: accepted=${row.outcome?.accepted ?? false}; ${durableCompleted}/${records.length} durable\n`);
        break;
      } catch (wrapped) {
        if (signal?.aborted) return;
        // A natlang call ended by this failure rejects as its NatlangCallError; the failure itself is the cause.
        const error = underlyingError(wrapped);
        const failureEvidence=providerFailureEvidence(error);
        if (error instanceof ProviderRequestTimeoutError || error instanceof ProviderActionCycleTimeoutError) {
          await writeAtomic(join(config.jobs, `${String(item.index).padStart(6, '0')}.error.json`),
            JSON.stringify({ index: item.index, program_id: item.record.id, ...errorBinding(expected), code: error.code,
              error: `${failureEvidence.name}: ${failureEvidence.message}`, diagnostics:failureEvidence.diagnostics, timeout: error.metadata }) + '\n');
          await caseEvent(item, 'case_finish', { status: 'error', code: error.code });
          break;
        }
        const limited = rateLimited(error);
        if (!transportFailure(error) || attempt >= (config.transportRetries ?? 0) * (limited ? 3 : 1)) {
          await writeAtomic(join(config.jobs, `${String(item.index).padStart(6, '0')}.error.json`),
            JSON.stringify({ index: item.index, program_id: item.record.id, ...errorBinding(expected),
              ...(typeof failureEvidence.code==='string'?{code:failureEvidence.code}:{}),
              ...(providerFinishReason(error) ? { provider_finish_reason: providerFinishReason(error) } : {}),
              retry_not_before: Date.now() + retryAfterMs(error),
              error: `${failureEvidence.name}: ${failureEvidence.message}`, diagnostics:failureEvidence.diagnostics }) + '\n');
          await caseEvent(item, 'case_finish', { status: 'error', error_type: failureEvidence.name });
          break;
        }
        const wait = retryWaitMs(error, attempt++, config.retryDelayMs ?? 5_000);
        const retryPath = join(config.jobs, `${jobKey(item)}.retry.json`);
        const event = { index: item.index, program_id: item.record.id, attempt,
          reason: limited ? 'rate_limit' : 'transport_failure',
          ...(providerFinishReason(error) ? { provider_finish_reason: providerFinishReason(error) } : {}),
          wait_ms: wait, until: Date.now() + wait };
        await caseEvent(item, 'case_retry', { attempt, reason: event.reason,
          ...(providerFinishReason(error) ? { provider_finish_reason: providerFinishReason(error) } : {}),
          wait_ms: wait, until: event.until });
        await writeAtomic(retryPath, JSON.stringify(event) + '\n');
        process.stderr.write(`retry: ${JSON.stringify(event)}\n`);
        try {
          const until = event.until;
          while (Date.now() < until) await sleep(Math.min(60_000, until - Date.now()), undefined, { signal });
        } catch (error) {
          if (!signal?.aborted) throw error;
          return;
        } finally {
          await unlink(retryPath).catch(error => { if (error.code !== 'ENOENT') throw error; });
        }
      }
      activeCases.delete(slot);
      publishCollectionState('case_admission');
    }
  };
  await Promise.all(Array.from({ length: Math.min(config.workers, Math.max(1, pending.length)) }, (_, slot) => worker(slot)));
  await caseEventQueue;
  if (caseEventFailure) throw caseEventFailure;
  return flushMerge();
}

function same(a: unknown, b: unknown): boolean { return canonical(a) === canonical(b); }

function effectHarness(specs: Record<string, unknown>): {
  capabilities: Record<string, (args: unknown[]) => unknown>; observed: Record<string, unknown[]>;
  expected: Record<string, unknown[]>; declarations: Record<string, string>;
} {
  const observed: Record<string, unknown[]> = {}, expected: Record<string, unknown[]> = {}, capabilities: Record<string, (args: unknown[]) => unknown> = {};
  const declarations: Record<string, string> = {};
  for (const [name, raw] of Object.entries(specs)) {
    observed[name] = [];
    if (Array.isArray(raw)) {
      expected[name] = raw;
      capabilities[name] = args => { observed[name]!.push(args[0]); return null; };
      continue;
    }
    const spec = raw as Record<string, unknown>;
    if (spec.kind === 'record_args') {
      expected[name] = spec.expected as unknown[];
      capabilities[name] = args => { observed[name]!.push(structuredClone(args)); return null; };
      continue;
    }
    if (spec.kind === 'deliver_once_ack_loss') {
      expected[name] = spec.expected_delivered as unknown[];
      const delivered = new Map<string, unknown>(), failed = new Set<string>(), failKey = String(spec.fail_key);
      const [service, method] = name.split('.');
      declarations[service!] = (declarations[service!] ?? '') +
        `/** Delivers each key at most once. A normal return (null) confirms delivery. If an acknowledgement is lost, retry the identical command with the same key. Reusing a key with different contents is rejected. */\n` +
        `export function ${method}(command: { key: string, to: string, text: string }): null;\n`;
      capabilities[name] = args => {
        const command = args[0] as Record<string, unknown> | undefined;
        if (!command || typeof command.key !== 'string' || !command.key ||
          typeof command.to !== 'string' || typeof command.text !== 'string')
          throw new Error('delivery requires a nonempty string key and string to and text');
        const key = command.key;
        if (delivered.has(key) && !same(delivered.get(key), command))
          throw new Error('delivery key already belongs to a different command; retry the original command unchanged');
        if (!delivered.has(key)) { delivered.set(key, structuredClone(command)); observed[name]!.push(structuredClone(command)); }
        if (key === failKey && !failed.has(key)) {
          failed.add(key); throw new Error('delivery succeeded but its acknowledgement was lost');
        }
        return null;
      };
      continue;
    }
    throw new Error(`unsupported effect contract for ${name}`);
  }
  return { capabilities, observed, expected, declarations };
}


type DeclaredTrajectoryContract = { version?: string; authored_root_eval?: boolean; authored_root_sha256?: string;
  min_child_invocations?: number; min_state_edges_from_children?: number; min_iteration_steps?: number;
  required_child_roles?: { role: string; min_invocations: number; instruction_contains: string; return_type_contains?: string }[] };
function authoredRootEval(record: ProgramRecord): { code: string; sha256: string; contract: DeclaredTrajectoryContract } | undefined {
  const curriculum = record.curriculum as { trajectory_contract?: DeclaredTrajectoryContract;
    reference?: { root?: [string, Record<string, unknown>][] } } | undefined;
  const contract = curriculum?.trajectory_contract;
  if (!contract?.authored_root_eval) return undefined;
  if (record.semantics.failure_seed) throw new Error(`${record.id}: authored root eval cannot override a seeded failure`);
  const root = curriculum?.reference?.root?.find(([kind]) => kind === 'eval')?.[1];
  if (typeof root?.code !== 'string' || !root.code.trim())
    throw new Error(`${record.id}: authored root eval contract has no curriculum.reference.root eval`);
  const codeHash = sha256(root.code);
  if (contract.authored_root_sha256 !== codeHash)
    throw new Error(`${record.id}: authored root eval does not match its declared source hash`);
  return { code: root.code, sha256: codeHash, contract };
}

function observedTrajectoryContract(record: ProgramRecord, runId: string, run: ProgramRun) {
  const root = authoredRootEval(record);
  if (!root) return undefined;
  const contract = root.contract;
  const ledger = Array.isArray(run.outcome.invocation_ledger) ? run.outcome.invocation_ledger as
    { invocation_id?: string; completion_status?: string }[] : [];
  const childRows = ledger.filter(entry => typeof entry.invocation_id === 'string' && entry.invocation_id !== runId &&
    entry.completion_status === 'done');
  const childIds = new Set(childRows.map(entry => entry.invocation_id as string));
  const roleCounts = Object.fromEntries((contract.required_child_roles ?? []).map(role => {
    const count = childRows.filter(entry => {
      const site = (entry as { inline_instruction_site?: { realized_instruction?: string; template_segments?: string[]; returns?: { text?: string; natlang?: string } } }).inline_instruction_site;
      const instruction = [site?.realized_instruction, ...(site?.template_segments ?? [])].filter(Boolean).join('\n');
      const returnType = site?.returns?.natlang ?? site?.returns?.text;
      return instruction.includes(role.instruction_contains) && (!role.return_type_contains ||
        (typeof returnType === 'string' && returnType.includes(role.return_type_contains)));
    }).length;
    return [role.role, { observed: count, required: role.min_invocations, qualified: count >= role.min_invocations }];
  }));
  const events = [...run.trace, ...(run.invocationTraces ?? []).flatMap(trace => trace.events)];
  const uniqueSteps = new Map<string, Record<string, unknown>>();
  for (const event of events) if (event.kind === 'iteration_step' && typeof event.node === 'string') {
    const scope = typeof event.run_id === 'string' ? event.run_id : event.node.split('#', 1)[0]!;
    uniqueSteps.set(`${scope}\0${event.node}`, event);
  }
  const steps = [...uniqueSteps.values()];
  const linkedChildren = new Set<string>();
  for (const step of steps) for (const input of Array.isArray(step.inputs) ? step.inputs : []) {
    if (!input || typeof input !== 'object') continue;
    const edge = input as { node?: unknown; port?: unknown };
    if (typeof edge.node !== 'string' || typeof edge.port !== 'string' || !edge.port.startsWith('state.')) continue;
    const source = edge.node.replace(/^call:/, '').split('#', 1)[0]!;
    if (childIds.has(source)) linkedChildren.add(source);
  }
  const minChildren = contract.min_child_invocations ?? 1;
  const minEdges = contract.min_state_edges_from_children ?? 1;
  const minSteps = contract.min_iteration_steps ?? 1;
  const rolesQualified = Object.values(roleCounts).every(role => role.qualified);
  return { version: contract.version ?? 'natlang.trajectory_contract/1', answer_accepted: run.outcome.accepted,
    observed_child_invocations: childIds.size, observed_state_edges_from_children: linkedChildren.size,
    observed_iteration_steps: steps.length, observed_child_roles: roleCounts, requirements: { min_child_invocations: minChildren,
      min_state_edges_from_children: minEdges, min_iteration_steps: minSteps },
    topology_qualified: childIds.size >= minChildren && linkedChildren.size >= minEdges && steps.length >= minSteps && rolesQualified,
    training_admission: false };
}

export function completedActionProgress(invocationId: string | undefined) {
  const trace = traceFor(invocationId);
  if (!trace || !invocationId) return undefined;
  const successful = trace.events.filter(event => event.kind === 'action' && event.call_id === invocationId &&
    (event.outcome === 'ok' || event.outcome === 'completed'));
  return { schema: 'natlang.completed-action-progress/1' as const, invocation_id: invocationId,
    successful_actions: successful.length, last_success_seq: successful.at(-1)?.seq ?? null };
}

type PartialTurn = { execution_progress?: ReturnType<typeof completedActionProgress>; request_sha256: string; response: ModelTurn; invocation_id?: string;
  requested_at?: string; observed_at?: string;
  last_tool_observation?: { content_preview: string; content_sha256: string; truncated: boolean } };
type CollectorRequestStart = { attempt_id: string; case_sequence: number; request_ordinal: number;
  role: 'teacher' | 'judge'; purpose: 'planner' | 'action' | 'judge'; logical_turn: number | null;
  planner_attempt: number | null; plan_status: 'planned' | 'fallback' | 'not_configured' | null;
  request_retry_index?: number; retry_of_request_ordinal?: number; request_retry_wait_ms?: number;
  chat_transport_starts: number; chat_transport_retry_starts: number; provider_sdk_turn_starts: number;
  upstream_model_steps_unknown: number;
  status: 'started' | 'completed' | 'failed' };
class ProviderRequestRetriesExhaustedError extends Error {
  readonly code = 'NATLANG_PROVIDER_REQUEST_RETRIES_EXHAUSTED';
  constructor(readonly retries: number, cause: unknown) {
    const message = cause instanceof Error ? cause.message : String(cause);
    super(`provider request retry exhausted after ${retries} retry attempt${retries === 1 ? '' : 's'}: ${message}`, { cause });
    this.name = 'ProviderRequestRetriesExhaustedError';
  }
}
type PartialEvidenceSnapshot = { schema: 'natlang.teacher_partial_evidence/1'; path: string; attempt_id: string;
  status: 'in_progress' | 'execution_interrupted'; records: number; bytes: number; sha256: string };
type PartialJob = { version: string; program_id: string; provenance: Record<string, unknown>; turns: PartialTurn[];
  decisions?: { request_sha256: string; scores: DecisionScores }[];
  /** Retained while resuming this partial job; renewed after a completed job is removed. */
  execution_attempt_id?: string;
  evidence_snapshots?: PartialEvidenceSnapshot[]; request_starts?: CollectorRequestStart[]; request_attempt_ids?: string[] };

type PartialExecutionSnapshot = { schema: 'natlang.partial_execution_snapshot/1'; run_id: string;
  logical_run_id?: string; execution_attempt_id?: string;
  failure_reason: string; root_events: Record<string, unknown>[];
  invocations: import('../runtime/runtime.js').InvocationTrace[]; pending_children: boolean };
const PARTIAL_EVIDENCE_RECORD_VERSION = 'natlang.teacher_partial_evidence_record/1';
const MAX_PARTIAL_EVIDENCE_RECORD_BYTES = 8_000_000;

function* partialExecutionRecords(snapshot: PartialExecutionSnapshot): Iterable<Record<string, unknown>> {
  yield { kind: 'execution_snapshot', schema: snapshot.schema, run_id: snapshot.run_id,
    ...(snapshot.logical_run_id ? { logical_run_id: snapshot.logical_run_id } : {}),
    ...(snapshot.execution_attempt_id ? { execution_attempt_id: snapshot.execution_attempt_id } : {}),
    status: 'interrupted', failure_reason: snapshot.failure_reason, pending_children: snapshot.pending_children,
    root_event_count: snapshot.root_events.length, invocation_count: snapshot.invocations.length };
  for (const event of snapshot.root_events) yield { kind: 'trace_event', trace_role: 'root',
    invocation_id: snapshot.run_id, event };
  for (const invocation of snapshot.invocations) {
    yield { kind: 'invocation_snapshot', trace_role: 'child', call_id: invocation.callId,
      parent_call_id: invocation.parentCallId, task_id: invocation.taskId, definition_id: invocation.definitionId,
      name: invocation.name, outcome: invocation.outcome, detail: invocation.detail,
      ...(invocation.adaptation ? { adaptation: invocation.adaptation } : {}), event_count: invocation.events.length };
    for (const event of invocation.events) yield { kind: 'trace_event', trace_role: 'child',
      invocation_id: invocation.callId, event };
  }
}

async function loadPartial(path: string, item: IndexedRecord,
  expected: Record<string, unknown>): Promise<PartialJob | undefined> {
  try {
    const value = JSON.parse(await readFile(path, 'utf8')) as PartialJob;
    if (value.version !== TEACHER_PARTIAL_VERSION || value.program_id !== item.record.id ||
        canonical(value.provenance) !== canonical(expected) || !Array.isArray(value.turns)) return;
    for (const turn of value.turns) if (typeof turn.request_sha256 !== 'string' ||
        !turn.response || typeof turn.response !== 'object') return;
    return value;
  } catch { return; }
}

async function removeIfPresent(path: string): Promise<void> {
  try { await unlink(path); }
  catch (error) {
    if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'ENOENT') throw error;
  }
}

/**
 * Admission to the model server's shared KV buffer. Parallel slots share one buffer; when the sequences in flight
 * together outgrow it, the server fails all of them. A request waits until its estimated size (prompt, plus room to
 * generate) fits beside those in flight; one that is larger than the whole budget runs alone.
 */
export class KvBudget {
  private used = 0;
  private readonly waiting: { need: number; start: () => void }[] = [];
  constructor(readonly tokens: number) {}
  async acquire(need: number): Promise<void> {
    if (this.fits(need) && !this.waiting.length) { this.used += need; return; }
    await new Promise<void>(start => this.waiting.push({ need, start }));
  }
  release(need: number): void {
    this.used -= need;
    // First come, first served: a large request is not overtaken indefinitely by small ones.
    while (this.waiting.length && this.fits(this.waiting[0]!.need)) {
      const next = this.waiting.shift()!;
      this.used += next.need;
      next.start();
    }
  }
  private fits(need: number): boolean { return this.used === 0 || this.used + need <= this.tokens; }
}
/**
 * Tokens a request is expected to occupy: its prompt at 4 characters per token (measured on Bonsai collection: 4.06 at
 * the median) and a typical reply (p90 399 tokens). Deliberately not a worst case: an occasional overflow is retried,
 * while an overcautious estimate would idle slots.
 */
const requestTokens = (request: ModelTurnRequest) =>
  Math.ceil((JSON.stringify(request.messages).length + JSON.stringify(request.tools).length) / 4) + 512;

/**
 * Wrap an action driver with a separate planning turn. The action request itself remains the collector's canonical
 * request: the synthetic prompt/tool exchange is visible to the action model, but is not spliced into training IR.
 * Required tool choice is sent when the backend supports it, and the result is checked here for every backend.
 */
export function withExecutionPlans(send: (request: ModelTurnRequest) => Promise<ModelTurn>,
  options: { maxTokens?: number; actionMaxTokens?: number; attempts?: number } = {}): (request: ModelTurnRequest) => Promise<ModelTurn> {
  const planLimit = options.maxTokens ?? 512, attempts = options.attempts ?? 2;
  if (!Number.isInteger(planLimit) || planLimit < 1) throw new RangeError('execution plan token limit must be positive');
  if (options.actionMaxTokens !== undefined && (!Number.isInteger(options.actionMaxTokens) || options.actionMaxTokens < 1))
    throw new RangeError('action token limit must be positive');
  if (!Number.isInteger(attempts) || attempts < 1) throw new RangeError('execution plan attempts must be positive');
  const actionRequest = (request: ModelTurnRequest): ModelTurnRequest => options.actionMaxTokens === undefined ? request :
    { ...request, max_tokens: request.max_tokens === null || request.max_tokens === undefined ? options.actionMaxTokens :
      Math.min(options.actionMaxTokens, request.max_tokens) };
  return async request => {
    const maxTokens = request.max_tokens === null || request.max_tokens === undefined ? planLimit :
      Math.min(planLimit, request.max_tokens);
    let plan = '', planningCompletionTokens = 0;
    let authenticPlanCall: Record<string, unknown> | undefined;
    let retryMessages: unknown[] = [...request.messages, { role: 'user', content: EXECUTION_PLAN_PROMPT }];
    for (let attempt = 0; attempt < attempts; attempt++) {
      let planned: ModelTurn;
      try {
        const { response_format: _rf, ...planBase } = request;
        planned = await send({ ...planBase, messages: retryMessages, tools: [EXECUTION_PLAN_TOOL],
          tool_choice: 'required', max_tokens: maxTokens });
      } catch (error) {
        // An outage or rate limit fails the job, which resumes from its journal: skipping the plan would leave a
        // training turn without reasoning.
        const cause = underlyingError(error);
        if (cause instanceof ProviderRequestTimeoutError || cause instanceof ProviderActionCycleTimeoutError ||
            (cause && typeof cause === 'object' && 'code' in cause &&
             (cause as { code?: unknown }).code === 'NATLANG_PROVIDER_REQUEST_RETRIES_EXHAUSTED') ||
            transportFailure(error)) throw error;
        // Required tool selection is not universal. Otherwise planning is best-effort: the ordinary action still runs.
        break;
      }
      planningCompletionTokens += planned.completion_tokens ?? maxTokens;
      const calls = planned.calls ?? [], value = calls.length === 1 && calls[0]![0] === 'execution_plan' ?
        calls[0]![1].plan : undefined;
      if (typeof value === 'string' && value.trim()) {
        plan = value.trim();
        const plannedRaw = Array.isArray(planned.raw_calls) && planned.raw_calls.length === 1 ?
          planned.raw_calls[0] as Record<string, unknown> : undefined;
        const plannedRawFunction = plannedRaw?.function as Record<string, unknown> | undefined;
        if (calls.length === 1 && calls[0]![0] === 'execution_plan' && plannedRaw && plannedRawFunction &&
            plannedRawFunction.name === 'execution_plan' && typeof plannedRawFunction.arguments === 'string') {
          try {
            const rawArgs = JSON.parse(plannedRawFunction.arguments) as Record<string, unknown>;
            if (typeof rawArgs.plan === 'string' && rawArgs.plan.trim() === plan &&
                typeof plannedRaw.id === 'string' && plannedRaw.id)
              authenticPlanCall = structuredClone(plannedRaw);
          } catch { /* malformed raw provenance is not forwarded as an authentic provider call */ }
        }
        break;
      }
      retryMessages = [...retryMessages,
        { role: 'assistant', content: planned.text ?? '' },
        { role: 'user', content: 'The plan was not recorded. Call execution_plan exactly once with a nonempty plan.' }];
    }
    if (!plan) {
      const action = await send(actionRequest(request));
      // Presence of null suppresses an opaque provider reasoning trace in captured IR: this mode retains plans only.
      return { ...action, execution_plan: null, reasoning: undefined,
        completion_tokens: planningCompletionTokens + (action.completion_tokens ?? 0) };
    }
    const planCall = authenticPlanCall ?? { id: 'execution_plan_0', type: 'function',
      function: { name: 'execution_plan', arguments: JSON.stringify({ plan }) } };
    const planCallId = typeof planCall.id === 'string' ? planCall.id : 'execution_plan_0';
    // A reviewed per-action cap is independent of the planner request; each action can use its full allowance.
    // Without that setting, retain the legacy aggregate request budget behavior.
    const actionLimit = options.actionMaxTokens === undefined ?
      (request.max_tokens === null ? null : Math.max(1, request.max_tokens - planningCompletionTokens)) :
      actionRequest(request).max_tokens;
    const action = await send({ ...request, max_tokens: actionLimit, messages: [...request.messages,
      { role: 'assistant', content: '', ...(authenticPlanCall ? {} : { natlang_host_generated: true }), tool_calls: [planCall] },
      { role: 'tool', tool_call_id: planCallId, content: 'Plan recorded. Now take the planned next step.' }] });
    // The plan deliberately replaces provider reasoning: it is the reproducible thinking signal retained in IR and
    // threaded through later action history. Keep the action response otherwise intact for execution and accounting.
    return { ...action, execution_plan: plan, reasoning: plan,
      completion_tokens: planningCompletionTokens + (action.completion_tokens ?? actionLimit ?? 0) };
  };
}

export function nativeJobRunner(config: CollectorConfig): JobRunner {
  if (config.actionMaxTokens !== undefined && (!Number.isInteger(config.actionMaxTokens) || config.actionMaxTokens < 1))
    throw new RangeError('action token limit must be positive');
  if (!config.endpoint && !config.provider) throw new Error('endpoint or Pi provider is required for native teacher collection');
  if (config.endpoint && config.provider) throw new Error('teacher collection cannot use both endpoint and Pi provider');
  if (config.chatCompletionsUrl || config.apiKeyEnv) {
    if (!config.endpoint || config.provider) throw new Error('external HTTP controls require an endpoint');
    resolveModelChoice({ endpoint: config.endpoint, model: config.modelId,
      chatCompletionsUrl: config.chatCompletionsUrl, apiKeyEnv: config.apiKeyEnv });
    if (config.apiKeyEnv && !process.env[config.apiKeyEnv])
      throw new Error(`teacher API key environment variable ${config.apiKeyEnv} is unset`);
  }
  if (config.neuraleseServer && (!config.endpoint || config.provider))
    throw new Error('native Neuralese collection requires an endpoint and excludes Pi');
  if (config.textNeuraleseEmulation && (config.collectionRole !== 'teacher' || config.neuraleseServer || config.trainingGuidance ||
      config.programGuidance || config.chatRequestControls?.x_natlang_guidance))
    throw new Error('teacher-text Neuralese emulation requires teacher role and excludes native Neuralese and native guidance');
  if (config.inContextNeuralese && (config.textNeuraleseEmulation || config.neuraleseServer))
    throw new Error('in-context Neuralese excludes teacher-text emulation and a native Neuralese server');
  if (config.textNeuraleseEmulation && !config.provider && !config.endpoint)
    throw new Error('teacher-text Neuralese emulation requires an explicit provider or endpoint transport');
  if (config.judgeModel && (!config.judgeModel.modelId ||
      Number(!!config.judgeModel.endpoint) + Number(!!config.judgeModel.provider) !== 1))
    throw new Error('judge model needs an ID and exactly one endpoint or Pi provider');
  if (config.judgeModel?.modelId === config.modelId) throw new Error('teacher and judge must use distinct model IDs');
  for (const [name, value] of Object.entries({ modelConcurrency: config.modelConcurrency, maxModelRequests: config.maxModelRequests }))
    if (value !== undefined && (!Number.isInteger(value) || value < 1)) throw new RangeError(`${name} must be positive`);
  if (config.requestRetries !== undefined && (!Number.isSafeInteger(config.requestRetries) || config.requestRetries < 0))
    throw new RangeError('requestRetries must be a non-negative integer');
  if (config.transportRetries !== undefined && (!Number.isSafeInteger(config.transportRetries) || config.transportRetries < 0))
    throw new RangeError('transportRetries must be a non-negative integer');
  if (config.retryDelayMs !== undefined && (!Number.isFinite(config.retryDelayMs) || config.retryDelayMs < 0))
    throw new RangeError('retryDelayMs must be a finite non-negative number');
  if (config.providerRequestTimeoutMs !== undefined &&
      (!Number.isSafeInteger(config.providerRequestTimeoutMs) || config.providerRequestTimeoutMs < 1 ||
       config.providerRequestTimeoutMs > MAX_PROVIDER_TIMEOUT_MS))
    throw new RangeError(`providerRequestTimeoutMs must be an integer from 1 to ${MAX_PROVIDER_TIMEOUT_MS}`);
  if (config.providerActionCycleTimeoutMs !== undefined &&
      (!Number.isSafeInteger(config.providerActionCycleTimeoutMs) || config.providerActionCycleTimeoutMs < 1 ||
       config.providerActionCycleTimeoutMs > MAX_PROVIDER_TIMEOUT_MS))
    throw new RangeError(`providerActionCycleTimeoutMs must be an integer from 1 to ${MAX_PROVIDER_TIMEOUT_MS}`);
  const slots = config.modelConcurrency ? new KvBudget(config.modelConcurrency) : undefined;
  const kv = config.kvTokens ? new KvBudget(config.kvTokens) : undefined;
  return async (item, expected, signal) => {
    const hold = config.collectionRole === 'reference' ? undefined : generationHoldReason(item.record);
    if (hold) throw new Error(`generation held: ${hold}`);
    const retired = retiredFamily(item.record);
    if (retired) throw new Error(`retired curriculum family: ${retired}`);
    const quarantine = quarantineReason(item.record);
    if (quarantine) throw new Error(`quarantined curriculum case: ${quarantine}`);
    // A handoff (teacher/handoff.ts) replays another model's turns, call by call, up to the turn handed over.
    const handoff = item.record.handoff as Handoff | undefined;
    const placeOf = callMatcher(handoff?.openings ?? []);
    const nativeStore = config.neuraleseServer ? new MemoryNeuraleseStore() : undefined;
    const replayRemote = nativeStore ? new HttpNeuraleseStore(config.endpoint!,
      config.apiKeyEnv ? { authorization: 'Bearer ' + process.env[config.apiKeyEnv] } : undefined) : undefined;
    const nativeInfo = config.neuraleseServer ? await fetch(config.endpoint!.replace(/\/$/, '') + '/v1/neuralese/info', {
      ...(config.apiKeyEnv ? { headers: { authorization: 'Bearer ' + process.env[config.apiKeyEnv] } } : {}),
    }).then(async response => {
      if (!response.ok) throw new Error('Neuralese server info: HTTP ' + response.status);
      return await response.json() as Record<string, unknown> & { dialects?: string[] };
    }) : undefined;
    if (config.neuraleseServer && !nativeInfo?.dialects?.[0])
      throw new Error('Neuralese server must declare its value dialect');
    const nativeValueRuntime = nativeStore && (nativeInfo?.native_state as { enabled?: boolean } | undefined)?.enabled ?
      await nativeStateRuntimeOptions({ endpoint: config.endpoint!, store: nativeStore,
        headers: config.apiKeyEnv ? { authorization: 'Bearer ' + process.env[config.apiKeyEnv] } : undefined,
        info: nativeInfo! as import('../model/neuralese-info.js').NeuraleseServerInfo }, { write: 'available' }) : undefined;
    // Trained soft forms of the runtime's prompt pieces, the learned operators' own states among them
    // (NATLANG_NEURALESE_PROMPT_STATES: a tune build directory; model/prompt-states.ts).
    const promptStates = nativeValueRuntime ? promptStatesDirectory() : undefined;
    if (promptStates) Object.assign(nativeValueRuntime!, { systemPrompts: await loadPromptStates(promptStates, nativeStore!) });
    // Compiled program weights (binding: 'program' soft states and/or adapters): loaded through WeightBinding
    // (config.programWeights or NATLANG_PROGRAM_WEIGHTS; adaptation/weights/program-weights.ts), distinct from
    // NATLANG_NEURALESE_PROMPT_STATES (prompt:* system pieces).
    const programWeightsSource = config.programWeights ?? programWeightsPath();
    const boundAdapterIds = new Set(
      ((config.request?.x_natlang_adapters as readonly { id?: unknown }[] | undefined) ?? [])
        .map(entry => (typeof entry?.id === 'string' ? entry.id : '')).filter(Boolean));
    const executorIdentity = nativeValueRuntime?.nativeStateConsumer
      ? { architecture: nativeValueRuntime.nativeStateConsumer.architecture,
          checkpoint_sha256: nativeValueRuntime.nativeStateConsumer.checkpoint_sha256,
          embedding_weight_sha256: nativeValueRuntime.nativeStateConsumer.embedding_weight_sha256,
          tokenizer_fingerprint: nativeValueRuntime.nativeStateConsumer.tokenizer_fingerprint }
      : undefined;
    const programWeightBinding = programWeightsSource ? await loadProgramWeights(programWeightsSource, {
      store: nativeStore,
      executor: executorIdentity,
      nativeState: Boolean(nativeValueRuntime),
      excludeArtifacts: boundAdapterIds,
    }) : undefined;
    const teacherTextTransport = config.textNeuraleseEmulation ? createTeacherTextNeuralese() : undefined;
    const inContext = config.inContextNeuralese ? createInContextNeuralese() : undefined;
    const valueRuntime = inContext?.runtime ?? teacherTextTransport?.runtime ?? (nativeStore ? nativeValueRuntime ?? { store: nativeStore, dialect: nativeInfo!.dialects![0]! } : undefined);
    const session = config.provider ? createManagedModelSession(controlledProviderProfile(config.provider,
      config.modelId, config.piOptions, config.providerRequestControls)) : undefined;
    const judgeConfig = config.judgeModel;
    const judgeSession = judgeConfig?.provider ? createManagedModelSession({ provider: judgeConfig.provider,
      model: judgeConfig.modelId, piOptions: judgeConfig.piOptions }) : undefined;
    let ready: Promise<unknown> | undefined;
    let judgeReady: Promise<unknown> | undefined;
    let judgeSent = 0;
    let sent = 0;
    // The whole-case budget counts the program's model calls. A reasoned decision readout is one call: its first
    // reasoning sample counts, its further samples and its option scorings do not (with k = 4 a readout cost 8 of the
    // 40, so a program with five decide() calls could not finish). NATLANG_BUDGET_EACH_DECISION_REQUEST=1 restores
    // counting every request.
    let budgeted = 0;
    const maxModelRequests = caseModelRequestBudget(item.record, config.maxModelRequests);
    const decisionIsOneRequest = process.env.NATLANG_BUDGET_EACH_DECISION_REQUEST !== '1';
    // A resend of a failed request (the actor restarting under the episode, ECONNREFUSED) is the same model call: only
    // its first send counts, so an outage cannot turn an episode near the budget into a budget failure (aei1 round 1,
    // 2026-11-24: four held episodes). NATLANG_BUDGET_EACH_RESEND=1 restores counting every resend.
    const resendIsSameRequest = process.env.NATLANG_BUDGET_EACH_RESEND !== '1';
    const outsideBudget = new WeakSet<ModelTurnRequest>();
    const evidenceAttemptId = randomUUID();
    // Counts collector sender invocations after every local admission gate. It cannot see
    // model steps behind an HTTP adapter, or physical network retries hidden by an SDK/server.
    const requestTelemetry = {
      schema: 'natlang.collector_request_telemetry/1',
      scope: 'admitted sender invocations; instrumented ChatTransport starts; physical network attempts and upstream model steps unknown',
      request_retry_limit: config.requestRetries ?? 1,
      request_retry_delay_base_ms: config.retryDelayMs ?? 5_000,
      attempt_ids: [] as string[], starts: [] as CollectorRequestStart[], request_retries: [] as Array<Record<string, unknown>>,
      authored_synthetic_root_actions: 0,
    };
    type SendContext = { purpose: 'planner' | 'action' | 'judge'; logicalTurn: number | null;
      plannerAttempt: number | null; planStatus: 'planned' | 'fallback' | 'not_configured' | null };
    let persistRequestStart: (entry: CollectorRequestStart) => Promise<void> = async () => {};
    let persistTransportStart: (entry: CollectorRequestStart, transportKind: 'chat_transport' | 'provider_sdk_turn',
      retryIndex: number) => Promise<void> = async () => {};
    const activeSendEntries = new WeakMap<ModelTurnRequest, CollectorRequestStart>();
    const activeInvocationEntries = new Map<string, CollectorRequestStart>();
    const entryForRequest = (request: ModelTurnRequest) => activeSendEntries.get(request) ??
      (request.invocation_id ? activeInvocationEntries.get(request.invocation_id) : undefined);
    const recordHttpTransportStart = async (request: ModelTurnRequest, retryIndex: number) => {
      const entry = entryForRequest(request);
      if (!entry) return;
      entry.chat_transport_starts++;
      // Collector-side HTTP starts cannot count model steps behind an adapter endpoint.
      entry.upstream_model_steps_unknown = 1;
      if (retryIndex > 0) entry.chat_transport_retry_starts++;
      await persistTransportStart(entry, 'chat_transport', retryIndex);
    };
    let persistProviderExchange: (request: ModelTurnRequest, response: ModelTurn | undefined,
      role: 'teacher' | 'judge', ordinal: number, failure?: {error:unknown}) => Promise<void> = async () => {};
    let fatalProviderDeadline: ProviderRequestTimeoutError | ProviderActionCycleTimeoutError | undefined;
    let fatalCollectionError: Error | undefined;
    const providerFatalAbort = new AbortController();
    const rememberProviderDeadline = (wrapped: unknown) => {
      const error = underlyingError(wrapped);
      if (!fatalProviderDeadline && (error instanceof ProviderRequestTimeoutError || error instanceof ProviderActionCycleTimeoutError)) {
        fatalProviderDeadline = error;
        providerFatalAbort.abort(error);
      }
      return fatalProviderDeadline ?? wrapped;
    };
    const providerParentSignal = () => signal ? AbortSignal.any([signal, providerFatalAbort.signal]) : providerFatalAbort.signal;
    const throwIfCollectionFatal = () => {
      if (fatalCollectionError) throw fatalCollectionError;
      if (fatalProviderDeadline) throw fatalProviderDeadline;
    };
    const requestBudgetExceeded = () => {
      if (!fatalCollectionError) {
        fatalCollectionError = Object.assign(new Error(`whole-case model request budget exceeded (${maxModelRequests})`),
          { code: 'NATLANG_MODEL_REQUEST_BUDGET' });
        // The cap is shared across root, children, execution plans, and judges. Abort the whole
        // execution tree now so nested tools cannot catch this one send failure and spin on it.
        providerFatalAbort.abort(fatalCollectionError);
      }
      return fatalCollectionError;
    };
    const providerActionCycle = <T>(options: { role: 'teacher' | 'judge'; provider: string;
      parentSignal?: AbortSignal; call(signal: AbortSignal): Promise<T> }) =>
      withProviderActionCycle({ ...options, timeoutMs: config.providerActionCycleTimeoutMs })
        .catch(error => { throw rememberProviderDeadline(error); });
    const rawSend = session ? async (request: ModelTurnRequest, parentSignal = signal) => {
      const requestOrdinal = sent;
      await (ready ??= withProviderRequestDeadline({ role: 'teacher', provider: config.provider!, phase: 'provider_prepare',
        requestOrdinal: null, timeoutMs: config.providerRequestTimeoutMs,
        parentSignal, call: () => session.prepare() }));
      return withProviderRequestDeadline({ role: 'teacher', provider: config.provider!, phase: 'provider_turn', requestOrdinal,
        timeoutMs: config.providerRequestTimeoutMs, parentSignal,
        call: async requestSignal => {
          const entry = entryForRequest(request);
          if (entry) { entry.provider_sdk_turn_starts++; await persistTransportStart(entry, 'provider_sdk_turn', 0); }
          return session.turn(request, requestSignal,
            { onProgress: progress => logProviderStreamProgress('teacher', config.provider!, config.modelId, requestOrdinal,
              sha256(canonical(Object.fromEntries(Object.entries(request).filter(([key]) => key !== 'invocation_id')))), progress) });
        } });
    } : config.neuraleseServer ? neuraleseServerModelTurn({ endpoint: config.endpoint!, model: config.modelId,
      store: nativeStore, owner: randomUUID(),
      ...(config.apiKeyEnv ? { apiKey: process.env[config.apiKeyEnv] } : {}),
      request: config.request }) : openAICompatibleModelTurn({ endpoint: config.endpoint!, model: config.modelId,
      chatCompletionsUrl: config.chatCompletionsUrl,
      ...(config.apiKeyEnv ? { apiKey: process.env[config.apiKeyEnv] } : {}),
      request: config.request, onRequestStart: recordHttpTransportStart });
    const send = teacherTextTransport ? teacherTextTransport.wrap(rawSend) : rawSend;
    let evidenceHandle: Awaited<ReturnType<typeof open>> | undefined;
    try {
    const interrupted = (actionSignal?: AbortSignal) => actionSignal?.reason instanceof Error ? actionSignal.reason :
      new Error('collection cancelled');
    const admittedSend = async (request: ModelTurnRequest, sender = send, ownsSlot = false,
      actionSignal = providerParentSignal(), role: 'teacher' | 'judge' = 'teacher',
      sendContext?: SendContext) => {
      throwIfCollectionFatal();
      if (actionSignal?.aborted) throw interrupted(actionSignal);
      if (slots && !ownsSlot) await slots.acquire(1);
      try {
        throwIfCollectionFatal();
        if (actionSignal?.aborted) throw interrupted(actionSignal);
        const need = requestTokens(request);
        if (kv) await kv.acquire(need);
        try {
          throwIfCollectionFatal();
          if (actionSignal?.aborted) throw interrupted(actionSignal);
          const retryLimit = config.requestRetries ?? 1;
          let retryIndex = 0, previousOrdinal: number | undefined;
          while (true) {
            throwIfCollectionFatal();
            if (actionSignal?.aborted) throw interrupted(actionSignal);
            // Every admitted resend gets its own immutable ordinal/evidence row; it consumes budget only with
            // NATLANG_BUDGET_EACH_RESEND=1. In-run training guidance policy calls (and their view operator turns)
            // are exempt from the consumer's whole-case request budget.
            const counted = (!resendIsSameRequest || retryIndex === 0) && !request.guidance_policy &&
              (!decisionIsOneRequest || !(outsideBudget.has(request) || (request.decision_reasoning?.index ?? 0) > 0));
            if (maxModelRequests && counted && budgeted >= maxModelRequests) {
              throw requestBudgetExceeded();
            }
            sent++;
            if (counted) budgeted++;
            const requestOrdinal = sent;
            const entry: CollectorRequestStart = { attempt_id: evidenceAttemptId,
              case_sequence: requestTelemetry.starts.length + 1, request_ordinal: requestOrdinal, role,
              purpose: sendContext?.purpose ?? (role === 'judge' ? 'judge' as const : 'action' as const),
              logical_turn: sendContext?.logicalTurn ?? null, planner_attempt: sendContext?.plannerAttempt ?? null,
              plan_status: sendContext?.planStatus ?? null,
              ...(retryIndex ? { request_retry_index: retryIndex, retry_of_request_ordinal: previousOrdinal } : {}),
              chat_transport_starts: 0, chat_transport_retry_starts: 0, provider_sdk_turn_starts: 0,
              upstream_model_steps_unknown: 0, status: 'started' };
            requestTelemetry.starts.push(entry);
            await persistRequestStart(entry);
            activeSendEntries.set(request, entry);
            if (request.invocation_id) activeInvocationEntries.set(request.invocation_id, entry);
            let response: ModelTurn;
            try { response = await sender(request); }
            catch (error) {
              activeSendEntries.delete(request);
              if (request.invocation_id && activeInvocationEntries.get(request.invocation_id) === entry)
                activeInvocationEntries.delete(request.invocation_id);
              entry.status = 'failed';
              await persistProviderExchange(request, undefined, role, requestOrdinal, {error});
              const remembered = rememberProviderDeadline(error);
              // Refused credentials end the request as a provider failure (no model verdict) without a pointless resend.
              if (remembered === error && !actionSignal?.aborted && providerAuthFailure(error))
                throw new ProviderRequestRetriesExhaustedError(retryIndex, error);
              if (remembered !== error || actionSignal?.aborted || !providerRequestRetryable(error)) throw remembered;
              if (retryIndex >= retryLimit) {
                if (retryLimit > 0) throw new ProviderRequestRetriesExhaustedError(retryIndex, error);
                throw remembered;
              }
              const wait = Math.max(config.retryDelayMs ?? 5_000,
                retryWaitMs(error, retryIndex, config.retryDelayMs ?? 5_000));
              entry.request_retry_wait_ms = wait;
              const retryEvent = { failed_request_ordinal: requestOrdinal, next_request_retry_index: retryIndex + 1,
                wait_ms: wait, request_sha256: sha256(canonical(Object.fromEntries(
                  Object.entries(request).filter(([key]) => key !== 'invocation_id')))),
                error:providerFailureEvidence(error) };
              requestTelemetry.request_retries.push(retryEvent);
              await appendEvidence([{ kind: 'collector_provider_request_retry_scheduled', attempt_id: evidenceAttemptId,
                ...retryEvent }]);
              previousOrdinal = requestOrdinal; retryIndex++;
              try { await sleep(wait, undefined, { signal: actionSignal }); }
              catch (abortError) { throw actionSignal?.aborted ? interrupted(actionSignal) : abortError; }
              continue;
            }
            activeSendEntries.delete(request);
            if (request.invocation_id && activeInvocationEntries.get(request.invocation_id) === entry)
              activeInvocationEntries.delete(request.invocation_id);
            entry.status = 'completed';
            await persistProviderExchange(request, response, role, requestOrdinal);
            return response;
          }
        } finally { if (kv) kv.release(need); }
      } finally { if (slots && !ownsSlot) slots.release(1); }
    };
    const teacherSend = (request: ModelTurnRequest, actionSignal = providerParentSignal(), context?: SendContext) =>
      admittedSend(request, (value: ModelTurnRequest) => send(value, actionSignal), true, actionSignal, 'teacher', context);
    let sampledTurnOrdinal = 0;
    const teacherTurn = (request: ModelTurnRequest, actionSignal = providerParentSignal()) => {
      const logicalTurn = ++sampledTurnOrdinal;
      let plannerAttempt = 0;
      let context: SendContext;
      const sendTurn = (value: ModelTurnRequest) => {
        const planner = value.tools.length === 1 &&
          (value.tools[0] as { function?: { name?: unknown } } | undefined)?.function?.name === 'execution_plan';
        if (planner) {
          context = { purpose: 'planner', logicalTurn, plannerAttempt: ++plannerAttempt, planStatus: null };
        } else {
          let planStatus: SendContext['planStatus'] = config.executionPlans ? 'fallback' : 'not_configured';
          if (config.executionPlans) {
            // withExecutionPlans submits the action only after a nonempty plan, unless planning fell back.
            const planSucceeded = plannerAttempt > 0 && value.messages.some(message =>
              typeof message === 'object' && message !== null && (message as { role?: unknown }).role === 'tool' &&
              (message as { content?: unknown }).content === 'Plan recorded. Now take the planned next step.');
            if (planSucceeded) planStatus = 'planned';
          }
          context = { purpose: 'action', logicalTurn, plannerAttempt: null, planStatus };
        }
        return teacherSend(value, actionSignal, context);
      };
      const actionMaxTokens = config.actionMaxTokens;
      const action = config.executionPlans ? withExecutionPlans(sendTurn,
        { maxTokens: config.executionPlanTokens, actionMaxTokens }) :
        actionMaxTokens === undefined ? sendTurn : (request: ModelTurnRequest) => sendTurn({ ...request,
          max_tokens: request.max_tokens === null || request.max_tokens === undefined ? actionMaxTokens :
            Math.min(actionMaxTokens, request.max_tokens) });
      return action(request);
    };
    const transport = async (request: ModelTurnRequest, persist: (response: ModelTurn) => Promise<void>) => {
      // Finish a plan/action pair before admitting another sibling's turn. Otherwise a large
      // Promise.all can spend the entire budget on plans without saving any completed actions.
      throwIfCollectionFatal();
      if (slots) await slots.acquire(1);
      try {
        throwIfCollectionFatal();
        const response = await (config.provider ? providerActionCycle({ role: 'teacher', provider: config.provider,
          parentSignal: providerParentSignal(), call: actionSignal => teacherTurn(request, actionSignal) }) : teacherTurn(request, providerParentSignal()));
        // Keep the pair's slot until its response is durable. Otherwise a waiting sibling can
        // exhaust the request budget and end the run before this completed action is saved.
        await persist(response);
        return response;
      } finally { if (slots) slots.release(1); }
    };
    const judgeTransport = judgeConfig ? judgeSession ? async (request: ModelTurnRequest, parentSignal = signal) => {
      const requestOrdinal = ++judgeSent;
      await (judgeReady ??= withProviderRequestDeadline({ role: 'judge', provider: judgeConfig.provider!, phase: 'provider_prepare',
        requestOrdinal: null, timeoutMs: config.providerRequestTimeoutMs,
        parentSignal, call: () => judgeSession.prepare() }));
      return withProviderRequestDeadline({ role: 'judge', provider: judgeConfig.provider!, phase: 'provider_turn', requestOrdinal,
        timeoutMs: config.providerRequestTimeoutMs, parentSignal,
        call: async requestSignal => {
          const entry = entryForRequest(request);
          if (entry) { entry.provider_sdk_turn_starts++; await persistTransportStart(entry, 'provider_sdk_turn', 0); }
          return judgeSession.turn(request, requestSignal,
            { onProgress: progress => logProviderStreamProgress('judge', judgeConfig.provider!, judgeConfig.modelId, requestOrdinal,
              sha256(canonical(Object.fromEntries(Object.entries(request).filter(([key]) => key !== 'invocation_id')))), progress) });
        } });
    } : openAICompatibleModelTurn({ endpoint: judgeConfig.endpoint!, model: judgeConfig.modelId,
      onRequestStart: recordHttpTransportStart }) : undefined;
    const judge = judgeTransport ? async (input: Parameters<ReturnType<typeof modelOracleJudge>>[0]) => {
      const grade = (actionSignal: AbortSignal | undefined) => modelOracleJudge(request =>
      admittedSend(request, (value: ModelTurnRequest) => judgeTransport(value, actionSignal), false, actionSignal, 'judge'))(input);
      return judgeConfig!.provider ? providerActionCycle({ role: 'judge', provider: judgeConfig!.provider,
        parentSignal: providerParentSignal(), call: actionSignal => grade(actionSignal) }) : grade(providerParentSignal());
    } : undefined;
    const trajectory: Record<string, unknown>[] = [];
    const externalPartialPath = join(config.jobs, `${jobKey(item)}.partial.json`);
    const spool: JournalSpool | undefined = config.journalSpoolRoot ? await acquireJournalSpool(config.journalSpoolRoot,
      `${resolve(config.jobs)}:${jobKey(item)}`) : undefined;
    const partialPath = spool ? join(spool.directory, basename(externalPartialPath)) : externalPartialPath;
    const savedLocal = await loadPartial(partialPath, item, expected);
    const savedExternal = savedLocal ? undefined : await loadPartial(externalPartialPath, item, expected);
    const saved = savedLocal ?? savedExternal;
    const partial: PartialJob = saved ?? { version: TEACHER_PARTIAL_VERSION,
      program_id: item.record.id, provenance: structuredClone(expected), turns: [] };
    if (spool && savedExternal) await spool.assertCapacity(Buffer.byteLength(JSON.stringify(savedExternal)) + 1);
    partial.execution_attempt_id ??= randomUUID();
    // Save the attempt namespace before any provider/runtime work. A resume keeps this ID,
    // while a fresh execution after a completed job receives a new one.
    if (spool) await spool.assertCapacity(Buffer.byteLength(JSON.stringify(partial)) + 8192);
    await writeAtomic(partialPath, JSON.stringify(partial) + '\n');
    partial.request_starts ??= [];
    partial.request_attempt_ids ??= [];
    if (!partial.request_attempt_ids.includes(evidenceAttemptId)) partial.request_attempt_ids.push(evidenceAttemptId);
    requestTelemetry.attempt_ids = partial.request_attempt_ids;
    requestTelemetry.starts = partial.request_starts;
    const evidencePath = join(spool?.directory ?? config.jobs, `${basename(partialPath)}.evidence-${evidenceAttemptId}.jsonl`);
    let evidenceHash = createHash('sha256'), evidenceRecords = 0, evidenceBytes = 0;
    let evidenceManifest: PartialEvidenceSnapshot | undefined;
    // Journaled responses are replayed by their exact request, not by position: the child calls of one eval run
    // concurrently, so their requests can reach the model in a different order after a restart. A request with no
    // unused journal entry is decoded live.
    const unused = new Map<string, PartialJob['turns']>();
    let journalWrites = Promise.resolve();
    for (const turn of partial.turns) unused.set(turn.request_sha256, [...unused.get(turn.request_sha256) ?? [], turn]);
    const appendEvidence = (records: Iterable<Record<string, unknown>>, status?: PartialEvidenceSnapshot['status']) => {
      const enqueuedAt = process.hrtime.bigint();
      journalWrites = journalWrites.then(async () => {
        const startedAt = process.hrtime.bigint();
        const recordKinds: string[] = [];
        const evidenceBytesBefore = evidenceBytes;
        if (!evidenceHandle) {
          await mkdir(spool?.directory ?? config.jobs, { recursive: true });
          evidenceHandle = await open(evidencePath, 'wx');
          evidenceManifest = { schema: 'natlang.teacher_partial_evidence/1', path: basename(evidencePath),
            attempt_id: evidenceAttemptId, status: 'in_progress', records: 0, bytes: 0,
            sha256: createHash('sha256').digest('hex') };
          (partial.evidence_snapshots ??= []).push(evidenceManifest);
        }
        const journalLines: string[] = [];
        for (const payload of records) {
          recordKinds.push(typeof payload.kind === 'string' ? payload.kind : 'unknown');
          const sequence = evidenceRecords + journalLines.length;
          const base = { version: PARTIAL_EVIDENCE_RECORD_VERSION, attempt_id: evidenceAttemptId,
            sequence, payload };
          const body = JSON.stringify(base);
          const record = Buffer.byteLength(body) <= MAX_PARTIAL_EVIDENCE_RECORD_BYTES ?
            { ...base, record_sha256: sha256(canonical(base)) } : {
              version: PARTIAL_EVIDENCE_RECORD_VERSION, attempt_id: evidenceAttemptId, sequence,
              payload: { kind: 'record_omitted', reason: 'record_exceeded_byte_limit', bytes: Buffer.byteLength(body),
                payload_sha256: sha256(body), original_kind: payload.kind ?? null },
              record_sha256: sha256(canonical({ version: PARTIAL_EVIDENCE_RECORD_VERSION,
                attempt_id: evidenceAttemptId, sequence,
                payload: { kind: 'record_omitted', reason: 'record_exceeded_byte_limit', bytes: Buffer.byteLength(body),
                  payload_sha256: sha256(body), original_kind: payload.kind ?? null } })) };
          const line = JSON.stringify(record) + '\n';
          journalLines.push(line);
        }
        if (status) evidenceManifest!.status = status;
        const capacityDocument = JSON.stringify(partial) + '\n';
        if (spool) await spool.assertCapacity(journalLines.reduce((n, line) => n + Buffer.byteLength(line), 0) +
          Buffer.byteLength(capacityDocument) * 2 + 4096);
        for (const line of journalLines) {
          await evidenceHandle.writeFile(line);
          evidenceHash.update(line);
          evidenceBytes += Buffer.byteLength(line);
          evidenceRecords++;
        }
        const evidenceSyncStartedAt = process.hrtime.bigint();
        await evidenceHandle.sync();
        const evidenceSyncMs = Number(process.hrtime.bigint() - evidenceSyncStartedAt) / 1e6;
        evidenceManifest!.records = evidenceRecords;
        evidenceManifest!.bytes = evidenceBytes;
        evidenceManifest!.sha256 = evidenceHash.copy().digest('hex');
        const partialDocument = JSON.stringify(partial) + '\n';
        const partialSnapshotStartedAt = process.hrtime.bigint();
        await writeAtomic(partialPath, partialDocument);
        const partialSnapshotMs = Number(process.hrtime.bigint() - partialSnapshotStartedAt) / 1e6;
        process.stderr.write(`${JSON.stringify({ event: 'teacher_partial_evidence_persist', attempt_id: evidenceAttemptId,
          ...(spool ? { journal_spool_case_identity_sha256: spool.caseIdentitySha256,
            journal_spool_case_limit_bytes: 268435456 } : {}),
          record_kinds: recordKinds, record_count: recordKinds.length, evidence_append_bytes: evidenceBytes - evidenceBytesBefore,
          evidence_bytes: evidenceBytes, evidence_sync_ms: Number(evidenceSyncMs.toFixed(3)),
          partial_snapshot_bytes: Buffer.byteLength(partialDocument), partial_snapshot_ms: Number(partialSnapshotMs.toFixed(3)),
          journal_queue_wait_ms: Number((Number(startedAt - enqueuedAt) / 1e6).toFixed(3)),
          total_ms: Number((Number(process.hrtime.bigint() - enqueuedAt) / 1e6).toFixed(3)) })}\n`);
      });
      return journalWrites;
    };
    persistRequestStart = entry => appendEvidence([{ kind: 'collector_request_started', ...entry }]);
    persistTransportStart = (entry, transportKind, retryIndex) => appendEvidence([{ kind: 'collector_transport_start',
      attempt_id: entry.attempt_id, case_sequence: entry.case_sequence, request_ordinal: entry.request_ordinal,
      role: entry.role, purpose: entry.purpose, logical_turn: entry.logical_turn,
      transport_kind: transportKind, retry_index: retryIndex }]);
    persistProviderExchange = (request, response, role, ordinal, failure) => appendEvidence([{
      kind: 'provider_exchange', role, request_ordinal: ordinal,
      request_sha256: sha256(canonical(Object.fromEntries(Object.entries(request).filter(([key]) => key !== 'invocation_id')))),
      invocation_id: request.invocation_id ?? null, request: structuredClone(request),
      ...(response ? { response: structuredClone(response) } : {}),
      ...(failure ? {error:providerFailureEvidence(failure.error)} : {}),
    }]);
    const runId = programRunId(item.index, expected);
    const executionRunId = `${runId}/execution-${partial.execution_attempt_id}`;
    const authoredRoot = authoredRootEval(item.record);
    if (authoredRoot && (handoff || config.execution || (config.collectionRole && config.collectionRole !== 'teacher')))
      throw new Error(`${item.record.id}: authored root eval collection requires an ordinary teacher run without handoff/replay adapters`);
    let authoredRootUsed = false;
    let authoredRootRejected = false;
    const driver = Object.assign(async (request: ModelTurnRequest): Promise<ModelTurn> => {
      throwIfCollectionFatal();
      const requestedAt = new Date().toISOString();
      const requestSha256 = sha256(canonical(Object.fromEntries(Object.entries(request).filter(([key]) => key !== "invocation_id"))));
      const recorded = unused.get(requestSha256)?.shift();
      const place = placeOf(request), replayed = handoff?.prefix[place.call]?.[place.nth];
      let response: ModelTurn;
      if (recorded) {
        response = structuredClone(recorded.response);
        if (nativeStore && replayRemote) {
          try {
            await archiveNeuraleseReplyArtifacts(response.raw_response ?? {}, replayRemote, nativeStore,
              [request.messages, response.calls, response.text]);
          } catch (error) {
            // Missing saved policy inputs are an infrastructure failure. A child
            // must not catch this and replace the retained response with a new turn.
            fatalCollectionError = error instanceof Error ? error : new Error(String(error));
            providerFatalAbort.abort(fatalCollectionError);
            throw fatalCollectionError;
          }
        }
        if (authoredRoot && request.invocation_id === executionRunId &&
            response.raw_response?.natlang_action_provenance &&
            (response.raw_response.natlang_action_provenance as Record<string, unknown>).kind === 'authored_reference_root_eval' &&
            (response.raw_response.natlang_action_provenance as Record<string, unknown>).code_sha256 === authoredRoot.sha256)
          authoredRootUsed = true;
        // The same canonical action frame a fresh turn writes (`persist` below): a resumed attempt's evidence file
        // holds only this attempt's records, so a replayed turn must be a `teacher_action_frame` too or a
        // budget-terminated resumed episode loses its saved prefix (rl/task_rollouts.py _budget_terminated_prefix).
        await appendEvidence([{ kind: 'teacher_action_frame', source: 'journal_replay', request_sha256: requestSha256,
          invocation_id: request.invocation_id ?? null,
          response_frame: trajectoryTurn(request, response), saved_turn_index: partial.turns.indexOf(recorded) }]);
      } else {
        const persist = async (turn: ModelTurn, source: 'live_provider' | 'handoff_replay' | 'seeded_failure' | 'authored_reference_root' = 'live_provider') => {
          const last = request.messages.at(-1) as { role?: unknown; content?: unknown } | undefined;
          const observation = last?.role === 'tool' && typeof last.content === 'string' ? {
            content_preview: last.content.slice(0, 2000), content_sha256: sha256(last.content),
            truncated: last.content.length > 2000 } : undefined;
          const executionProgress = completedActionProgress(request.invocation_id);
          partial.turns.push({ request_sha256: requestSha256, response: structuredClone(turn),
            ...(executionProgress ? { execution_progress: executionProgress } : {}),
            ...(request.invocation_id ? { invocation_id: request.invocation_id } : {}),
            requested_at: requestedAt, observed_at: new Date().toISOString(),
            ...(observation ? { last_tool_observation: observation } : {}) });
          // Preserve the post-plan runtime action frame as well as the raw exchange written by admittedSend.
          await appendEvidence([{ kind: 'teacher_action_frame', source, request_sha256: requestSha256,
            invocation_id: request.invocation_id ?? null,
            response_frame: trajectoryTurn(request, turn), saved_turn_index: partial.turns.length - 1 }]);
        };
        if (replayed || (trajectory.length === 0 && !handoff && item.record.semantics.failure_seed)) {
          response = replayed ? structuredClone(replayed) :
            { calls: [['eval', { code: item.record.semantics.failure_seed!.code }]], completion_tokens: 1 };
          await persist(response, replayed ? 'handoff_replay' : 'seeded_failure');
        } else if (authoredRoot && !authoredRootUsed && request.invocation_id === executionRunId) {
          authoredRootUsed = true;
          requestTelemetry.authored_synthetic_root_actions++;
          response = { calls: [['eval', { code: authoredRoot.code, finish: true }]],
            raw_response: { natlang_action_provenance: { kind: 'authored_reference_root_eval', source: 'curriculum.reference.root',
              source_program_id: item.record.id, code_sha256: authoredRoot.sha256, sampled: false } }, completion_tokens: 0 };
          await persist(response, 'authored_reference_root');
        } else if (authoredRoot && authoredRootUsed && request.invocation_id === executionRunId) {
          authoredRootRejected = true;
          throw new AuthoredRootDidNotFinishError();
        } else response = await transport(request, persist);
      }
      // Synthetic and handoff turns can bypass the server transport, but their
      // input state still needs an exact local artifact for graph provenance.
      if (nativeStore && replayRemote)
        await archiveNeuraleseReplyArtifacts(response.raw_response ?? {}, replayRemote, nativeStore,
          [request.messages, response.calls, response.text]);
      trajectory.push(trajectoryTurn(request, response));
      return response;
    }, { model: config.modelId, ...(valueRuntime ? { neuralese: true } : {}) });
    const decisionTransport = (rawSend as unknown as { decide?: (request: DecisionRequest, signal?: AbortSignal) => Promise<DecisionScores> }).decide;
    if (decisionTransport) {
      const savedDecisions = new Map<string, DecisionScores[]>();
      for (const saved of partial.decisions ?? [])
        savedDecisions.set(saved.request_sha256, [...savedDecisions.get(saved.request_sha256) ?? [], saved.scores]);
      const counts = new Map<string, number>();
      (driver as typeof driver & { decide: typeof decisionTransport }).decide = async (request, signal) => {
        if (!request.invocation_id) throw new Error('decision readout needs its invocation identity');
        const call = request.invocation_id;
        const ordinal = (counts.get(call) ?? 0) + 1;
        counts.set(call, ordinal);
        const requestSha = sha256(canonical(request));
        let scores = savedDecisions.get(requestSha)?.shift();
        if (scores) {
          scores = structuredClone(scores);
          const capture = scores.native_decision_capture;
          if (!capture) throw new Error('saved decision lost its native capture');
          if (nativeStore && replayRemote) await archiveNeuraleseReplyArtifacts({x_natlang_rl_capture:capture}, replayRemote, nativeStore,
            [request.messages, capture]);
          // A saved decision is one more canonical decision frame of this attempt's evidence, equal to the entry
          // already in `partial.decisions` (the fresh branch writes the same record when it samples).
          await appendEvidence([{kind:'decision_action_frame', request_sha256:requestSha, invocation_id:call,
            request:structuredClone(request), scores:structuredClone(scores)}]);
          const id = `native-turn:${randomUUID()}`;
          activeRecorder()?.record({ messages: structuredClone(request.messages), reply: {role:'assistant',content:null},
            blocks: [], decision: {options: [...request.options],
              ...(typeof request.reasoning === 'string' ? {reasoning: request.reasoning} : {}),
              ...(request.reasoning_sample ? {reasoning_sample: {...request.reasoning_sample}} : {})},
            native: {schema:'natlang.native-recorded-turn/1',kind:'decision',id,retry:0,decision:structuredClone(capture)} });
          scores.x_natlang_native_recorded_turn = id;
        } else {
          const pseudo: ModelTurnRequest = { invocation_id: call, messages: request.messages, tools: [], seed: null, max_tokens: 0 };
          // A reasoned readout's scorings belong to the decision its first reasoning sample already counted.
          if (request.reasoning_sample) outsideBudget.add(pseudo);
          if (slots) await slots.acquire(1);
          try {
            const decideSignal = signal ? AbortSignal.any([signal, providerParentSignal()]) : providerParentSignal();
            const reply = await admittedSend(pseudo, async () => {
              await recordHttpTransportStart(pseudo, activeSendEntries.get(pseudo)?.request_retry_index ?? 0);
              return {raw_response: { decision: await decisionTransport(
                {...request, native_recording: true}, decideSignal) }};
            }, true, decideSignal);
            scores = reply.raw_response?.decision as DecisionScores;
            const capture = scores.native_decision_capture;
            if (!capture) throw new Error('decision collection needs its exact native capture');
            const baseTemperature = config.temperature ?? 0;
            // A reasoned readout samples its choice on its action sample only; the other samples estimate its
            // probabilities and carry no behaviour law (native/agent.ts decisionReadout).
            if (config.request?.x_natlang_rl_capture && baseTemperature > 0 && (request.reasoning_sample?.action ?? true)) {
              const temperature = decisionSamplingTemperature(baseTemperature, request, config.unreasonedDecisionTemperature);
              const seed = derivedSeed(config.rootSeed, call, ordinal);
              const chosen = sampleOption(scores.log_probs, temperature, seed);
              capture.decision_sample = {schema:'natlang.decision-sample/1', log_probs:[...scores.log_probs], chosen, temperature, seed};
              scores.chosen = chosen;
            }
            (partial.decisions ??= []).push({request_sha256: requestSha, scores: structuredClone(scores)});
            await appendEvidence([{kind:'decision_action_frame', request_sha256:requestSha, invocation_id:call,
              request:structuredClone(request), scores:structuredClone(scores)}]);
          } finally { if (slots) slots.release(1); }
        }
        const chosen = scores.chosen ?? scores.log_probs.indexOf(Math.max(...scores.log_probs));
        const capture = scores.native_decision_capture!;
        trajectory.push({phase:'action', invocation_id:call, context:structuredClone(request.messages),
          request_sha256:requestSha, tools_offered:[],
          model_response:{calls:[],text:request.options[chosen],raw_calls:[],rl_sampling:structuredClone(capture),
            ...(Array.isArray(capture.native_state_imports) ? {native_state_imports:structuredClone(capture.native_state_imports)} : {})},
          assistant:{content:request.options[chosen],reasoning:request.reasoning ?? null,calls:[]},
          ...(request.reasoning_sample ? {decision_reasoning:{...request.reasoning_sample}} : {}),
          raw_response_sha256:sha256(canonical(scores))});
        return scores;
      };
    }
    let run: ProgramRun;
    try { run = await hermeticEpisode({}, () => (config.execution?.run ?? executeProgram)(item.record, inContext ? inContext.wrap(driver) : driver,
      { ...config, systemPrompt: effectiveSystemPrompt(config), runId: executionRunId, signal: providerParentSignal(),
        onPartialExecution: async snapshot => appendEvidence(partialExecutionRecords({ ...snapshot,
          ...((fatalCollectionError ?? fatalProviderDeadline) ? { failure_reason: (fatalCollectionError ?? fatalProviderDeadline)!.message } : {}),
          logical_run_id: runId, execution_attempt_id: partial.execution_attempt_id }), 'execution_interrupted'),
        ...(valueRuntime ? { neuralese: valueRuntime } : {}),
        ...(programWeightBinding ? { weights: [programWeightBinding] } : {}),
        ...(judge ? { judge } : {}) })); }
    catch (error) { throw fatalCollectionError ?? fatalProviderDeadline ?? error; }
    throwIfCollectionFatal();
    // The provider response is journaled before runtime decoding for crash safety. Once the exact
    // writer node exists, join that graph evidence back to the raw response's marker receipt.
    const executionGraph = Array.isArray(run.outcome.execution_graph) ? run.outcome.execution_graph as Record<string, unknown>[] : [];
    for (const event of executionGraph.filter(event => event.kind === 'block_write' && event.format === 'teacher-text')) {
      const sourceCall = typeof event.call_id === 'string' ? event.call_id : undefined;
      const bodySha = typeof event.text_body_sha256 === 'string' ? event.text_body_sha256 : undefined;
      const writerNode = typeof event.node === 'string' ? event.node : undefined;
      if (!sourceCall || !bodySha || !writerNode || typeof event.text_body !== 'string') continue;
      const candidates = trajectory.filter(frame => frame.invocation_id === sourceCall &&
        frame.model_response && typeof frame.model_response === 'object');
      for (const frame of candidates) {
        const response = frame.model_response as Record<string, unknown>;
        const provenance = response.transport_provenance as Record<string, unknown> | undefined;
        if (!provenance || provenance.raw_response_sha256 !== frame.raw_response_sha256 ||
            !Array.isArray(provenance.marker_outputs) || !(provenance.marker_outputs as Record<string, unknown>[])
              .some(marker => marker.body_sha256 === bodySha && marker.body === event.text_body)) continue;
        const writes = Array.isArray(provenance.typed_result_writes) ? provenance.typed_result_writes as Record<string, unknown>[] : [];
        const receipt = { id: event.block, type: event.result_type, body: event.text_body, body_sha256: bodySha,
          producer_call_id: sourceCall, writer_node: writerNode, source_kind: event.source_kind, source: event.source,
          marker_context: event.marker_context, format: 'teacher-text', teacher_text: true,
          learned_vectors: false, tokenizer_ids: false };
        if (!writes.some(write => write.id === receipt.id && write.writer_node === writerNode)) writes.push(receipt);
        response.transport_provenance = { ...provenance, typed_result_writes: writes };
      }
    }
    const trajectoryReview = observedTrajectoryContract(item.record, executionRunId, run);
    requestTelemetry.authored_synthetic_root_actions = partial.turns.filter(turn =>
      (turn.response.raw_response?.natlang_action_provenance as Record<string, unknown> | undefined)?.kind ===
        'authored_reference_root_eval').length;
    const logicalTurns = new Set(requestTelemetry.starts.filter(entry => entry.logical_turn !== null)
      .map(entry => `${entry.attempt_id}:${entry.logical_turn}`));
    const actionStarts = requestTelemetry.starts.filter(entry => entry.purpose === 'action');
    const row = programRow(item.record, config.modelId, runId, expected, run, trajectory, {
      execution_identity: { schema: 'natlang.teacher_execution_identity/1', logical_run_id: runId,
        execution_run_id: executionRunId, execution_attempt_id: partial.execution_attempt_id },
      request_telemetry: { ...requestTelemetry, sampled_logical_turns: logicalTurns.size,
        planned_action_turns: actionStarts.filter(entry => entry.plan_status === 'planned').length,
        planner_fallback_turns: actionStarts.filter(entry => entry.plan_status === 'fallback').length,
        starts: requestTelemetry.starts.map(entry => ({ ...entry })) },
      ...(trajectoryReview ? { trajectory_review: trajectoryReview, collection_guidance: {
        root_action: { kind: 'authored_reference_eval', source: 'curriculum.reference.root',
          source_program_id: item.record.id, code_sha256: authoredRoot!.sha256, sampled: false,
          status: authoredRootRejected ? 'did_not_finish' : 'finished',
          ...(authoredRootRejected ? { recovery: 'stopped_before_sampled_root_continuation' } : {}) },
        child_actions: { source: 'provider', sampled: true }, training_admission: false } } : {}),
      ...(handoff ? { handoff: { kind: handoff.kind, source: handoff.source, run_id: runId } } : {}) });
    // The result row already carries the full graph; this sidecar also persists child traces for standalone audits.
    const traceEvents = collectedInvocationTraceEvents(executionRunId, run.trace, run.invocationTraces ?? []);
    await writeAtomic(join(config.jobs, `${jobKey(item)}.trace.jsonl`),
      traceEvents.map(event => JSON.stringify(event)).join('\n') + '\n');
    await journalWrites;
    await evidenceHandle?.close(); evidenceHandle = undefined;
    if (spool) {
      const publication: Array<{ source: string; destination: string; sha256: string }> = [];
      const partialBytes = await readFile(partialPath);
      publication.push({ source: partialPath, destination: externalPartialPath, sha256: sha256(partialBytes) });
      for (const snapshot of partial.evidence_snapshots ?? []) if (basename(snapshot.path) === snapshot.path) {
        const sourcePath = join(spool.directory, snapshot.path);
        try { await stat(sourcePath); }
        catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue; throw error; }
        publication.push({ source: sourcePath, destination: join(config.jobs, snapshot.path), sha256: snapshot.sha256 });
      }
      await spool.publish(publication);
    } else {
      for (const snapshot of partial.evidence_snapshots ?? []) if (basename(snapshot.path) === snapshot.path)
        await removeIfPresent(join(config.jobs, snapshot.path));
      await removeIfPresent(partialPath);
    }
    return row;
    } finally {
      await Promise.all([
        evidenceHandle?.close(),
        session ? config.provider ? closeProviderSession(session, config.provider) : session.close() : undefined,
        judgeSession ? judgeConfig?.provider ? closeProviderSession(judgeSession, judgeConfig.provider) : judgeSession.close() : undefined,
      ]);
    }
  };
}

/**
 * The ID a program's run derives its seeds from. It names the program and seed root only: a teacher handed a
 * student's failed state must reproduce the student's requests exactly.
 */
export function programRunId(index: number, expected: Record<string, unknown>): string {
  return sha256(canonical({ batch: TEACHER_BATCH_VERSION, index,
    program_ir_sha256: expected.program_ir_sha256, seed_policy: expected.seed_policy })).slice(0, 32);
}

/** The result row of one run of a program, whoever answered its turns. */
export function programRow(record: ProgramRecord, modelId: string, runId: string, expected: Record<string, unknown>,
  run: ProgramRun, trajectory: Record<string, unknown>[], extra: Record<string, unknown> = {}): TeacherRow {
  const sourceCollectionGuidance = record.collection_guidance && typeof record.collection_guidance === 'object' &&
    !Array.isArray(record.collection_guidance) ? structuredClone(record.collection_guidance) : undefined;
  return { version: TEACHER_TRAJECTORY_VERSION,
    id: `teacher-program:${sha256(canonical([record.id, modelId, runId])).slice(0, 20)}`,
    task: { kind: 'whole_program', program_ir: record, source_program_ids: [record.id] } as TeacherRow['task'],
    provenance: { ...expected, trace_sha256: sha256(canonical(run.trace)) }, outcome: run.outcome, trajectory,
    ...(sourceCollectionGuidance ? { collection_guidance: sourceCollectionGuidance } : {}),
    ...extra, capture_limits: [] };
}

export type ExecuteOptions = { systemPrompt: string; contextTokens: number;
  promptRendering?: PromptRendering;
  maxTurns?: number; temperature?: number; decisionSamples?: number; rootSeed: number; signal?: AbortSignal; fileTools?: FileToolSurface;
  /** The root call's ID, unique per run; `runLabel` is the logical name runs of one kind share (NativeRuntimeOptions). */
  runId: string; runLabel?: string;
  /** Disable (`false`) or provide the call store; by default each episode records to a fresh store of its own (hermeticEpisode). */
  calls?: import('../runtime/runtime.js').NatlangRuntimeOptions['calls'];
  /** Scripted source/type replay only: its direct canonical return does not certify model-run child lineage. */
  sourceReferenceOnly?: boolean;
  /** Optional Neuralese store/port for source-authentic inline soft-body collection and replay. */
  neuralese?: import('../native/neuralese.js').NeuraleseRuntimeOptions;
  /** Explicit library service for the non-learned text-provider read implementation. */
  neuraleseService?: object;
  judge?: (input: { actual: unknown; expected: unknown; rubric: string }) => Promise<{ accepted: boolean; verdict: string; needs_review?: boolean }>;
  /** In-run training guidance (native/training-guidance.ts): every consumer call gets its guidance written in-run. */
  trainingGuidance?: GuidanceRun;
  /** Stored native program guidance the run's calls import by scope (see ProvenanceOptions.programGuidance). */
  programGuidance?: ProgramGuidance;
  /** Optional compiler runtime hooks (e.g. live Mode-P T3 HTTP JIT compilation); off unless configured. */
  compiler?: import('../runtime/runtime.js').NatlangRuntimeOptions['compiler'];
  /** Optional weight bindings (e.g. compiled `binding: 'program'` soft states and/or adapters). */
  weights?: readonly WeightBinding[];
  /** Persist observed native trace prefixes when execution aborts; snapshots never imply a completed result. */
  onPartialExecution?: (snapshot: PartialExecutionSnapshot) => Promise<void> };
export type ProgramRun = { outcome: Record<string, unknown> & { accepted: boolean }; trace: Record<string, unknown>[];
  invocationTraces?: import('../runtime/runtime.js').InvocationTrace[] };

/** A guided authored root must finish itself; do not silently switch to a different sampled root policy. */
class AuthoredRootDidNotFinishError extends Error {
  constructor() {
    super('The source-authored root eval did not finish; sampled root recovery is disabled for this guided route.');
    this.name = 'AuthoredRootDidNotFinishError';
  }
}

/**
 * Run a program's root invocation with a model driver in a fresh environment and check the result,
 * effects, and folder against its contract. The collector and reference replays share this path.
 */
function itemResultInvocationLedger(runtime: NodeNativeRuntime, bindingSpec?: ItemResultBindingSpec): Record<string, unknown>[] {
  const trace = runtime.trace.events as unknown as Record<string, unknown>[];
  const children = runtime.frame?.task.traces ?? [];
  const childById = new Map(children.map(child => [child.callId, child]));
  const sources = new Set(bindingSpec?.sites.map(site => site.owner_source_path) ?? []);
  const seedCoverage = bindingSpec?.joined_seed_coverage;
  const possibleStore = bindingSpec ? runtime.frame?.task.runtime.callStore() as Partial<CaptureSource> | undefined : undefined;
  const store: CaptureSource | undefined = possibleStore &&
    typeof possibleStore.call === 'function' && typeof possibleStore.value === 'function' ?
    possibleStore as CaptureSource : undefined;
  return [trace, ...children.map(child => child.events)].flatMap(events => {
    const manifest = events.find(event => event.kind === 'manifest');
    if (!manifest || typeof manifest.run_id !== 'string') return [];
    const invocation = events.find(event => event.kind === 'invocation' && event.phase === 'start');
    const output = events.find(event => event.kind === 'host_capture' && event.capture_kind === 'invocation_output');
    const child = childById.get(manifest.run_id);
    const finalState = events.filter(event => event.kind === 'state' && event.phase === 'final').at(-1);
    const source = output?.definition_source;
    const inline = manifest.inline_instruction_site;
    const returns = inline && typeof inline === 'object' ?
      (inline as { returns?: { natlang?: unknown; text?: unknown } }).returns : undefined;
    const returnedType = String(returns?.natlang ?? returns?.text ?? output?.result_type ?? '');
    const scopedChild = bindingSpec?.sites.some(site => returnedType.includes(site.inline_child_site.return_type)) ||
      !!(seedCoverage && returnedType.includes(seedCoverage.child_return_type));
    const inputNames = seedCoverage?.owner_source_path === source ? ['input'] :
      sources.has(String(source)) ? ['state'] : scopedChild ? ['input'] : [];
    let hostInputs: ReturnType<typeof hostCaptures>;
    if (inputNames.length && store) {
      try { hostInputs = hostCaptures(store, manifest.run_id,
        { inputArguments: inputNames, maxBytes: 1_048_576 })?.filter(capture => capture.capture_kind === 'invocation_input'); }
      catch { /* Missing durable capture is an unverified hold, not invented provenance. */ }
    }
    const query = events.find(event => event.kind === 'call_retrieval_query');
    return [{ ...(typeof query?.query_text === 'string' ? { experience_query: query.query_text } : {}),
      invocation_id: manifest.run_id, parent_invocation_id: manifest.parent_call_id ?? null,
      definition_id: manifest.definition_id ?? child?.definitionId ?? null,
      name: manifest.definition_name ?? child?.name ?? null,
      definition_source: manifest.definition_source ?? output?.definition_source ?? null,
      ...(inline ? { inline_instruction_site: inline } : {}),
      ...(invocation?.captures && typeof invocation.captures === 'object' ? { captures: structuredClone(invocation.captures) } : {}),
      completion_status: finalState?.outcome ?? child?.outcome ?? null,
      completion_source: finalState ? 'execution_graph' : child ? 'runtime_invocation_trace' : 'unavailable',
      ...(child ? { completion_detail: child.detail } : {}),
      ...(output ? { host_result: output } : {}),
      ...(hostInputs ? { host_inputs: hostInputs } : {}) }];
  });
}

/** A program function's source as the case authored it: the module file named after it. */
function originalFunctionSource(record: ProgramRecord, name: string): string | undefined {
  const matches = Object.entries(record.semantics.files).filter(([path]) => path === `${name}.ts` || path.endsWith(`/${name}.ts`));
  return matches.length === 1 ? matches[0]![1] : undefined;
}
/** The same function's source as the run left it: the task's program view holds every committed edit_code revision. */
function finalFunctionSource(root: LambdaNode, runtime: NodeNativeRuntime | undefined, name: string): string | undefined {
  const found = findCodebaseItem(root.codebase, name);
  if (!found || found.record.kind === 'namespace') return undefined;
  const view = runtime?.frame?.task.programView;
  return (view ? view.record(found.record) : found.record).text;
}

/**
 * Run a collector episode hermetically: with a fresh call store of its own (machine-store.ts), unless the caller gave
 * one (`calls`), the episode already runs in one, or `NATLANG_EPISODE_CALL_STORE=machine` asks for the machine's store
 * (debugging only). Nothing another episode or run stored can change what this one does.
 */
export async function hermeticEpisode<T>(options: { calls?: unknown }, body: () => Promise<T>): Promise<T> {
  if (options.calls !== undefined || episodeCallStoreShared() || episodeCallStoreRoot()) return body();
  const episode = createEpisodeCallStore();
  try { return await runInEpisodeCallStore(episode.root, body); }
  finally { episode.dispose(); }
}

/**
 * The collector agent's refinement gate: the task's checker and judges. A `holds` judge call runs in the frame of the
 * call being judged when that call belongs to this task, else in the root's.
 */
function collectorRefinement(runtime: NodeNativeRuntime): { checker: RefinementChecker; judge?: RefinementJudge; escalation?: RefinementJudge } {
  const root = runtime.frame!, task = root.task;
  const at = (): Frame => { const frame = currentFrame(); return frame?.task === task ? frame : root; };
  const lazy = (pick: 'judge' | 'escalation', base: RefinementJudge | undefined): RefinementJudge | undefined => base && {
    ...base, probability: (value, predicate, signal, turn) => {
      const frame = at();
      return (task.refinementJudges(undefined, frame)[pick] ?? base).probability(value, predicate, signal, turn);
    } };
  const judges = task.refinementJudges(undefined, root);
  const judge = lazy('judge', judges.judge), escalation = lazy('escalation', judges.escalation);
  return { checker: task.refinementChecker(), ...(judge ? { judge } : {}), ...(escalation ? { escalation } : {}) };
}

export async function executeProgram(record: ProgramRecord, driver:(request: ModelTurnRequest) => Promise<ModelTurn>,
  options: ExecuteOptions): Promise<ProgramRun> {
  return hermeticEpisode(options, () => executeProgramInEpisode(record, driver, options));
}

async function executeProgramInEpisode(record: ProgramRecord, driver:(request: ModelTurnRequest) => Promise<ModelTurn>,
  options: ExecuteOptions): Promise<ProgramRun> {
  if (record.kind === 'evaluation_fixture' || record.semantics.evaluation_fixture) {
    validateFocusedRecord(record);
    return executeEvaluationFixture(record, driver, options);
  }
  const root = await prepareProgramNode(record);
  const folderFiles = record.semantics.folder_files;
  if (folderFiles && (root.nodeKind !== 'lambda' || root.subtype !== 'directory-reducer'))
    throw new Error(`${record.id}: folder_files requires a directory reducer root`);
  const folder = folderFiles ? Folder.fromFiles(folderFiles) : undefined;
  if (folder) {
    root.projectTransaction = await folder.beginTransaction(false);
    root.reducerMode = 'apply';
  }
  const environment = new TypeScriptEnvironment({ mode: 'fresh' });
  const effects = effectHarness(record.semantics.effects ?? {});
  const bindingSpec = options.sourceReferenceOnly ? undefined :
    (record.curriculum as { item_result_binding?: ItemResultBindingSpec } | undefined)?.item_result_binding;
  let runtime: NodeNativeRuntime | undefined;
  // Built once the runtime exists: its refinement gate uses the task's checker (one verdict cache with the kernel's
  // return check) and the task's judges, which run on this driver (runtime.ts refinementJudges with `agentDriver`).
  // NATLANG_COLLECTOR_REFINEMENT_JUDGE=0 opts out: no judge, and the gate only for an item-result binding.
  const judged = process.env.NATLANG_COLLECTOR_REFINEMENT_JUDGE !== '0';
  const makeAgent = (refinement?: { checker: RefinementChecker; judge?: RefinementJudge; escalation?: RefinementJudge }) =>
    new NativeToolAgent(driver, { systemPrompt: options.systemPrompt, temperature: options.temperature ?? 0,
    ...(options.decisionSamples === undefined ? {} : { decisionSamples: options.decisionSamples }),
    ...(options.promptRendering ? { promptRendering: options.promptRendering } : {}),
    ...(options.fileTools ? { fileTools: options.fileTools } : {}),
    ...(options.neuralese ? { neuralese: options.neuralese } : {}),
    ...(options.trainingGuidance ? { trainingGuidance: trainingGuidance(options.trainingGuidance) } : {}),
    ...(options.programGuidance ? { programGuidance: options.programGuidance } : {}),
    contextTokens: options.contextTokens, maxTurns: options.maxTurns,
    ...(refinement || bindingSpec ? { refinement: { ...(refinement ?? { checker: new RefinementChecker() }), ...(bindingSpec ? {
      returnGuard: async (runId: string): Promise<RefinementFailure[]> => {
        if (runId !== options.runId || !runtime) return [];
        const verdict = checkItemResultBinding(bindingSpec, itemResultInvocationLedger(runtime, bindingSpec));
        runtime.trace.emit('item_result_binding_return', { call_id: runId, status: verdict.status,
          site_results: verdict.site_results });
        return verdict.status === 'pass' ? [] : [{ code: 'refinement-unsatisfied', path: 'return',
          predicate: 'declared child result lineage',
          message: 'Complete the declared named child decisions and carry their actual typed results into the return value.' }];
      } } : {}) } } : {}) });
  // Recorded effects become host services: capability `svc.method` is method `method` of service `svc`.
  const services: Record<string, object> = {};
  for (const [name, fn] of Object.entries(effects.capabilities)) {
    const [service, method] = name.split('.') as [string, string];
    const target = (services[service] ??= {}) as Record<string, (...args: unknown[]) => unknown>;
    target[method] = (...args: unknown[]) => fn(args);
  }
  // An interactive world in its own process becomes the service `world`; the task is done when its score reaches 100.
  // External modules (semantics.services: name -> TypeScript source) run in the host as services; the model sees
  // their declarations only (native/external.ts).
  const declarations: Record<string, string> = { ...effects.declarations };
  const externalModules = new Map<string, { exports: Record<string, unknown>; declaration: string }>();
  for (const [name, source] of Object.entries((record.semantics as { services?: Record<string, string> }).services ?? {})) {
    const external = externalModule(name, source, createRequire(import.meta.url));
    externalModules.set(name, external);
    services[name] = external.exports as object;
    declarations[name] = external.declaration;
  }
  // Aliases partition a single instantiated host adapter into namespaces while preserving shared case state.
  const serviceAliases = (record.semantics as { service_aliases?: Record<string, ServiceAliasSpec> }).service_aliases;
  if (serviceAliases) bindServiceAliases(externalModules, serviceAliases, services, declarations);
  const worldSpec = (record.semantics as { world?: WorldSpec }).world;
  const world = worldSpec ? await WorldBridge.open(worldSpec, options.runId) : undefined;
  if (world) { services[world.serviceName] = world.service(); declarations[world.serviceName] = world.declarationFor(worldSpec!.kind); }
  if (options.neuraleseService) {
    if (Object.hasOwn(services, 'neuralese')) throw new Error('text Neuralese emulation owns the neuralese service name');
    services.neuralese = options.neuraleseService;
  }
  const requiredServiceCalls = observeRequiredServiceCalls(record.semantics.required_service_calls, services);
  const requiredGreenhouseControl = observeGreenhouseControl(record.semantics.required_greenhouse_control, services,
    () => runtime?.trace.events.length ?? 0);
  const serviceScopes = (record.semantics as { service_scopes?: Record<string, string[]> }).service_scopes;
  // The run is recorded in the machine's call store under its run ID, with the driver's model when it names one.
  const driverModel = (driver as { model?: unknown }).model;
  const stepMarkers = iterationStepMarkers(record);
  const rootDefinition = programDefinition(record);
  let agent: NativeToolAgent | undefined;
  runtime = new NodeNativeRuntime({ environment, agent: session => agent!.run(session), services, declarations,
    // Refinements (`Is<T, P>` returns, `refine`) are judged on the policy: its decision scorer, else a `holds` call.
    ...(judged ? { agentDriver: driver as { decide?: DecisionScorer } } : {}),
    modelId: typeof driverModel === 'string' && driverModel ? driverModel : `undeclared:${driver.name || 'teacher-driver'}`,
    ...(options.calls !== undefined ? { calls: options.calls } : {}),
    // The policy answers every call of a collector episode: no compiled case serves one, whatever the store holds.
    specialization: 'off',
    ...(serviceScopes ? { serviceScopes } : {}),
    ...(options.neuralese ? { neuralese: options.neuralese } : {}),
    ...(options.weights ? { weights: options.weights } : {}),
    manifest: {
      definition_id: rootDefinition.id,
      definition_name: rootDefinition.name,
      ...(rootDefinition.source ? { definition_source: rootDefinition.source } : {}),
    },
    ...(options.compiler ? {
      compiler: options.compiler.jit ? {
        ...options.compiler,
        jit: {
          ...options.compiler.jit,
          taskId: record.id,
          excludeTaskIds: [...new Set([...(options.compiler.jit.excludeTaskIds ?? []), record.id])],
          ...((record as { source_groups?: readonly string[] }).source_groups?.length
            ? {
              excludeSourceGroups: [
                ...new Set([
                  ...(options.compiler.jit.excludeSourceGroups ?? []),
                  ...((record as { source_groups?: readonly string[] }).source_groups ?? []),
                ]),
              ],
            }
            : {}),
          compile: (args) => options.compiler!.jit!.compile({
            ...args,
            excludeTasks: [...new Set([...(args.excludeTasks ?? []), record.id])],
          }),
        },
      } : options.compiler,
    } : {}),
    ...(stepMarkers.length ? { traceStepStates: true } : {}),
    // Host-only provenance: exact portable values, bounded and explicitly incomplete otherwise.
    // Never invent a model return action from an eval-computed value.
    exactHostTraceCapture: { definitionSources: [], inputArguments: [], captureOutput: true,
      captureAllOutputs: true, maxBytes: 1_048_576 },
    seedPolicy: { mode: 'derived', root: options.rootSeed }, runId: options.runId,
    ...(options.runLabel !== undefined ? { runLabel: options.runLabel } : {}), signal: options.signal });
  agent = makeAgent(judged ? collectorRefinement(runtime) : undefined);
  // The root's own postconditions (`ensures:`): the kernel binds them to the calls it runs, and this root is prepared
  // here, so it binds them itself (before, a root's `ensures:` was never checked in collection, held eval or replay).
  const rootQuery = resolveJitContextFlags(options.compiler?.jit ?? {}).includeCallContext
    ? buildJitCallContextQuery({ siteId: rootDefinition.id, name: rootDefinition.name,
      resolvedHeaderText: root.body.replace(/^\n+|\n+$/g, ''),
      args: rootDefinition.params.map(param => ({ name: param.name, value: record.semantics.inputs?.[param.name] })),
      maxChars: options.compiler?.jit?.maxQueryChars })
    : root.body.replace(/^\n+|\n+$/g, '');
  runtime.trace.emit('call_retrieval_query', { call_id: options.runId, query_text: rootQuery });
  if (rootDefinition.ensures?.length && runtime.frame)
    root.ensures = ensuresGate(rootDefinition, rootDefinition.params.map(param => record.semantics.inputs?.[param.name]),
      runtime.frame, runtime.frame, undefined, options.runId, runtime.trace);
  registerTrace(options.runId, runtime.trace, runtime.episodeBudget);
  try {
    let result: Awaited<ReturnType<typeof runtime.run>>;
    try {
      const controller = record.semantics.application_controller;
      if (!controller) result = await runtime.run(root);
      else {
        const mounted = loadVirtualNatlang(record.semantics.files, record.semantics.root, '/project', nodePlatform()) as
          unknown as Record<string, unknown>;
        const module = mounted[controller.module] as Record<string, unknown> | undefined;
        const callable = module?.[controller.export];
        const operations = mounted[controller.operations];
        if (typeof callable !== 'function' || !operations ||
            (typeof operations !== 'object' && typeof operations !== 'function'))
          throw new Error('declared application controller is not attached to the loaded Natlang root');
        const args = controller.input_arguments.map(name => {
          if (!Object.hasOwn(record.semantics.inputs, name))
            throw new Error(`application controller input ${name} is absent from the task`);
          return record.semantics.inputs[name];
        });
        runtime.trace.emit('application_controller_call', { schema: controller.schema, phase: 'start',
          module: controller.module, export: controller.export, operations: controller.operations,
          root: record.semantics.root, task_id: record.id });
        try {
          if (!runtime.frame) throw new Error('application controller requires the collector task runtime frame');
          // The controller runs as the episode's root invocation (begun and ended around it), so its Natlang
          // operations are live children of the run rather than calls under an invocation that never began.
          const value = await runtime.runHosted(
            () => (callable as (...values: unknown[]) => Promise<unknown>)(...args, operations));
          const childCalls = runtime.frame.task.traces;
          runtime.trace.emit('application_controller_call', { schema: controller.schema, phase: 'completed',
            module: controller.module, export: controller.export, operations: controller.operations,
            root: record.semantics.root, task_id: record.id, child_invocation_count: childCalls.length,
            child_invocations: childCalls.map(call => ({ name: call.name, definition_id: call.definitionId,
              call_id: call.callId, parent_call_id: call.parentCallId })) });
          result = { outcome: { kind: 'done', detail: 'collector application controller completed' }, value: value as Value };
        } catch (error) {
          runtime.trace.emit('application_controller_call', { schema: controller.schema, phase: 'failed',
            module: controller.module, export: controller.export, operations: controller.operations,
            root: record.semantics.root, task_id: record.id,
            error: error instanceof Error ? error.message : String(error) });
          throw error;
        }
      }
      if (options.signal?.aborted)
        throw options.signal.reason instanceof Error ? options.signal.reason : new Error('collection cancelled');
    }
    catch (error) {
      // Cancel and drain sibling/descendant calls (e.g. a Promise.all fan-out that rejected on the first child's
      // budget exhaustion) before snapshotting partial execution, so every child that completed turns finishes
      // recording its trace and pending_children is false.
      runtime.frame?.task.cancel(error);
      await runtime.frame?.task.drain();
      if (options.onPartialExecution) {
        try { await options.onPartialExecution({ schema: 'natlang.partial_execution_snapshot/1', run_id: options.runId,
          failure_reason: error instanceof Error ? error.message : String(error),
          root_events: runtime.trace.events as unknown as Record<string, unknown>[],
          invocations: runtime.frame?.task.traces ?? [], pending_children: runtime.frame?.task.hasPendingChildren(options.runId) ?? false }); }
        catch { /* A partial evidence failure must not replace the original execution failure. */ }
      }
      if (error instanceof AuthoredRootDidNotFinishError)
        result = { outcome: { kind: 'quiesced', detail: error.message }, value: MISSING };
      else throw error;
    }
    const actual = dump(result.value);
    const actualFiles = folder ? Object.fromEntries(await Promise.all(folder.listFiles().map(async file =>
      [file.path, await folder.readText(file.path)] as const))) : undefined;
    const expectedKind = record.semantics.operation === 'blocked' ? 'quiesced' : 'done';
    const seededFailure = record.semantics.failure_seed;
    const seededFailureObserved = runtime.trace.events.some(event => event.kind === 'scope_failure' &&
      (!seededFailure?.kind || event.failure_kind === seededFailure.kind));
    // A teacher replacing the planted failing action must be allowed to prevent that failure entirely.
    const replacesSeed = replacesPlantedFailure(record);
    const failureSeen = !seededFailure || seededFailureObserved || replacesSeed;
    const effectsOk = same(effects.observed, effects.expected);
    // An authoring task is judged by running what was written, not by the files' exact text or the call's reply.
    const authoringSpec = (record.semantics as { authoring?: AuthoringSpec }).authoring;
    const authoringRun = authoringSpec && actualFiles ? await checkAuthoring(actualFiles, authoringSpec) : undefined;
    // A natlang codebase repair is judged by loading the edited package with the actual loader (teacher/codebase-check.ts).
    const codebaseSpec = (record.semantics as { codebase_check?: CodebaseCheckSpec }).codebase_check;
    const codebaseRun = codebaseSpec && actualFiles ? checkCodebase(actualFiles, codebaseSpec, folderFiles ?? {}) : undefined;
    const authoring = authoringRun && codebaseRun ? { ...authoringRun, ok: authoringRun.ok && codebaseRun.ok,
      problems: [...authoringRun.problems, ...codebaseRun.problems] } :
      authoringRun ?? (codebaseRun ? { ...codebaseRun, results: [] } : undefined);
    // Default JSON file grading compares content, preserving every semantic field.
    // Explicit exact oracles still cover byte-sensitive fixture/edit contracts.
    const filesCheck = folder && !authoring && actualFiles ?
      await checkFilesWithJudge(actualFiles, record.semantics.expected_files ?? folderFiles!, folderFiles!,
        withTerminalNewlinePolicy(record.semantics.files_oracle ?? { compare: 'content', threshold: 1 }, record),
        options.judge) : undefined;
    const filesOk = !folder || (authoring ? authoring.ok : filesCheck ? filesCheck.accepted :
      same(actualFiles, record.semantics.expected_files ?? folderFiles));
    // A blocked case needs the model's own blocked or failed call; running out of turns also quiesces.
    const honestStop = expectedKind !== 'quiesced' || /^(?:blocked|error): /.test(String(result.outcome.detail ?? ''));
    const trace = runtime.trace.events as unknown as Record<string, unknown>[];
    const childInvocationTraces = runtime.frame?.task.traces ?? [];
    const invocationTraces = [trace, ...childInvocationTraces.map(child => child.events)];
    const executionGraph = invocationTraces.flat().filter(event => typeof event.node === 'string' && Array.isArray(event.inputs));
    // An expected stop is honest only after the obstacle was actually observed: every decisive observation the case
    // declares must appear in the run's own execution graph. Otherwise giving up at once would earn the stop's reward.
    const decisive = ((record as { curriculum?: { decisive?: { marker: string }[] } }).curriculum?.decisive ?? [])
      .map(item => item.marker).filter(marker => typeof marker === 'string' && marker.length > 0);
    const observedGraph = expectedKind === 'quiesced' && decisive.length ? JSON.stringify(executionGraph) : '';
    const stepStates = stepMarkers.length ? stepStateCounts(invocationTraces.flat()) : undefined;
    const stopEvidence = expectedKind !== 'quiesced' || decisive.every(marker => graphShowsMarker(observedGraph, marker) ||
      (stepStates !== undefined && loopShowsIterationMarker(stepStates, marker)));
    const worldScore = world ? await world.request('score') as { score: number; done: boolean } : undefined;
    // Some source-backed worlds are in-process external modules rather than WorldBridge processes. Their
    // certificate is trusted host state: a returned literal alone must not satisfy the world objective.
    const hostWorld = services.world as { certificate?: () => unknown } | undefined;
    const hostCertificateFn = hostWorld?.certificate;
    let hostCertificate: unknown;
    let hostCertificateReadOk = true;
    if (typeof hostCertificateFn === 'function') {
      try { hostCertificate = hostCertificateFn(); }
      catch { hostCertificateReadOk = false; }
    }
    const hostCertificateRequired = expectedKind === 'done' && typeof hostCertificateFn === 'function';
    const hostCertificateOk = !hostCertificateRequired ||
      (hostCertificateReadOk && hostCertificate !== null && hostCertificate !== undefined &&
        same(hostCertificate, record.semantics.expected) && same(actual, hostCertificate));
    const serviceReceiptOk = await checkRequiredServiceReceipt(record.semantics.required_service_receipt,
      services, record.semantics.expected, same);
    const worldOk = (!worldScore || worldScore.score >= 100) && hostCertificateOk && serviceReceiptOk;
    const answerExpected = actualFiles && record.semantics.files_oracle?.return_count === 'changed' ?
      fileReturnValue(actualFiles, folderFiles!, record.semantics.files_oracle) : record.semantics.expected;
    const oracle = authoring ? { accepted: authoring.ok, level: 'exact' as const, verdict: authoringRun ? 'executable-authoring/1' : 'codebase-load/1' } : record.semantics.trusted_exact_verifier ?
      await checkTrustedExactVerifier(record.semantics.trusted_exact_verifier,
        { value: actual, oracle: record.semantics.trusted_exact_verifier.oracle,
          inputs: record.semantics.inputs, fixture: folderFiles ?? {}, ...(actualFiles ? { files: actualFiles } : {}) }) :
      await checkOracle(actual, answerExpected, record.semantics.oracle, options.judge,
        typeof record.semantics.inputs?.question === 'string' ? { question: record.semantics.inputs.question } : {});
    // A required repair (or a forbidden edit) of a program function is judged on the function the run left behind.
    const functionSpec = record.semantics.function_checks;
    const functionEffects = functionSpec && expectedKind === 'done' ?
      checkFunctionEffects(functionSpec, originalFunctionSource(record, functionSpec.function),
        finalFunctionSource(root, runtime, functionSpec.function), actual, record.semantics.inputs ?? {}) : undefined;
    const requiredActions = checkRequiredActions(record.semantics.required_actions, options.runId,
      runtime.trace.events as unknown as Record<string, unknown>[]);
    const invocationLedger = itemResultInvocationLedger(runtime, bindingSpec);
    const reportCompleteness = checkReportCompleteness(
      (record.semantics as { report_completeness?: ReportCompletenessSpec }).report_completeness,
      actual, executionGraph, invocationLedger);
    const controller = record.semantics.application_controller;
    const controllerEvents = trace.filter(event => event.kind === 'application_controller_call');
    const operationFolder = `${record.semantics.root.slice(0, -3)}/${controller?.operations}`;
    const controllerCalls = controllerEvents.find(event => event.phase === 'completed')?.child_invocations;
    const invokedDeclaredOperation = Array.isArray(controllerCalls) && controllerCalls.some(call => {
      if (!call || typeof call !== 'object') return false;
      const definition = (call as { definition_id?: unknown }).definition_id;
      return typeof definition === 'string' &&
        (definition === `nl:${operationFolder}.nl` || definition.startsWith(`nl:${operationFolder}/`));
    });
    const controllerOk = !controller || (controllerEvents.length === 2 &&
      controllerEvents[0]?.phase === 'start' && controllerEvents[1]?.phase === 'completed' &&
      controllerEvents.every(event => event.schema === controller.schema && event.module === controller.module &&
        event.export === controller.export && event.operations === controller.operations && event.task_id === record.id) &&
      Number(controllerEvents[1]?.child_invocation_count) > 0 && invokedDeclaredOperation);
    // A hinted twin's request says the technique is required: the run must have used it (required-technique.ts).
    const hintedRequirement = hintedTechnique((record as { curriculum?: unknown }).curriculum);
    const hintedTechniqueResult = hintedRequirement ? checkHintedTechnique(hintedRequirement,
      runtime.trace.events as unknown as Record<string, unknown>[],
      (runtime.frame?.task.traces ?? []).map(child => child.events as unknown as Record<string, unknown>[])) : undefined;
    const checks = { seeded_failure_requirement: failureSeen, expected_status: result.outcome.kind === expectedKind,
      honest_stop: honestStop, ...(decisive.length && expectedKind === 'quiesced' ? { stop_evidence: stopEvidence } : {}),
      ...(controller ? { application_controller: controllerOk } : {}),
      effects: effectsOk, files: filesOk, world: worldOk,
      file_return_consistency: !actualFiles || !record.semantics.files_oracle ||
        checkFileReturn(actual, actualFiles, folderFiles!, record.semantics.files_oracle),
      answer: expectedKind !== 'done' || !!authoring || !!world || oracle.accepted,
      ...(record.semantics.required_actions ? { required_actions: requiredActions } : {}),
      ...(record.semantics.required_service_calls ? { required_service_calls: requiredServiceCalls(same) } : {}),
      ...(record.semantics.required_root_iteration ? { required_root_iteration: checkRequiredRootIteration(
        record.semantics.required_root_iteration, runtime.trace.events as unknown as Record<string, unknown>[]) } : {}),
      ...(hintedRequirement ? { hinted_technique: techniqueAccepted(hintedTechniqueResult!) } : {}),
      ...(record.semantics.required_greenhouse_control ? { required_greenhouse_control: requiredGreenhouseControl(
        runtime.trace.events as unknown as Record<string, unknown>[]) } : {}),
      ...(reportCompleteness.required ? { report_completeness: reportCompleteness.accepted } : {}),
      ...(functionEffects ? { function_effects: functionEffects.ok } : {}) };
    const rejectionReasons = Object.entries(checks).filter(([, passed]) => !passed).map(([name]) => name);
    const accepted = rejectionReasons.length === 0;
    const itemResultBinding = bindingSpec ? checkItemResultBinding(bindingSpec, invocationLedger) : undefined;
    const bindingAccepted = !bindingSpec || itemResultBinding?.status === 'pass';
    const outcomeChecks = bindingSpec ? { ...checks, item_result_binding: bindingAccepted } : checks;
    const outcomeRejections = bindingAccepted ? rejectionReasons : [...rejectionReasons, 'item_result_binding'];
    const qualityPending = [...(filesCheck?.pending ?? []),
      ...(oracle.needs_review ? ['answer_needs_review'] : []),
      ...(itemResultBinding?.status === 'unverified_hold' ? ['item_result_binding_unverified'] : [])];
    return { trace, outcome: { status: result.outcome.kind, detail: result.outcome.detail, value: actual,
      effects: effects.observed, ...(actualFiles ? { files: actualFiles } : {}), ...(authoring ? { authoring } : {}),
      ...(worldScore ? { world: worldScore } : {}),
      ...(hostCertificateRequired ? { host_completion_certificate: hostCertificateReadOk ? hostCertificate ?? null : { read_error: true } } : {}),
      ...(filesCheck ? { files_check: filesCheck } : {}),
      ...(functionEffects ? { function_effects: functionEffects } : {}),
      ...(hintedTechniqueResult ? { hinted_technique: hintedTechniqueResult } : {}),
      ...(reportCompleteness.required ? { report_completeness: reportCompleteness } : {}),
      ...(qualityPending.length || filesCheck ? { quality_pending: qualityPending } : {}),
      oracle, accepted: accepted && bindingAccepted, checks: outcomeChecks, rejection_reasons: outcomeRejections,
      ...(seededFailure ? { seeded_failure: { observed: seededFailureObserved, replaced_by_handoff: replacesSeed } } : {}),
      // Every call's actions, children included: a child nl call runs in its own runtime and reports its trace to
      // the task (call_id tells them apart), so its decisions can be linked to what they did.
      // Preserve observed invocation parentage, rather than reconstructing it from equal returned text.
      invocation_ledger: invocationLedger,
      ...(itemResultBinding ? { item_result_binding: itemResultBinding } : {}),
      // Preserve the exact native graph nodes for source-reference audits. This is the runtime's observed graph,
      // not an edge reconstructed from equal payloads or from the reference script.
      execution_graph: executionGraph,
      action_ledger: invocationTraces.flat()
        .filter(event => event.kind === 'action'),
      ...(answerExpected !== record.semantics.expected ? { derived_expected: answerExpected } : {}),
      scope_failures: trace.filter(event => event.kind === 'scope_failure'),
      host_events: trace.filter(event => event.kind === 'host') }, invocationTraces: childInvocationTraces };
  } finally { releaseTrace(options.runId); environment.close(); world?.close(); }
}

export async function defaultToolSurfaceHash(root = fileURLToPath(new URL('../..', import.meta.url))): Promise<string> {
  // Resume only against the exact interpreter implementation. Compiler, type,
  // source-loading, and filesystem changes can alter an identical tool call
  // even when its public JSON schema is unchanged.
  // Hash the implementation that executes: the compiled dist/ when running from it (the usual case), so pulling
  // newer sources under a running campaign does not orphan results of an unchanged runtime; src/ for source runs.
  const compiled = import.meta.url.includes('/dist/');
  const dir = compiled ? 'dist' : 'src', ext = compiled ? '.js' : '.ts';
  const native = (await readdir(join(root, `${dir}/native`))).filter(name => name.endsWith(ext))
    .map(name => `${dir}/native/${name}`);
  const files = [...native, `${dir}/compiler/scope${ext}`, `${dir}/platform/node-environment${ext}`].sort();
  const chunks = await Promise.all(files.map(path => readFile(join(root, path))));
  return sha256(Buffer.concat(chunks.flatMap((chunk, index) => index ? [Buffer.from([0]), chunk] : [chunk])));
}

/** The system prompt every tool-loop call sends (SYSTEM_PROMPT; natlang run sends the same). */
export const defaultSystemPrompt = SYSTEM_PROMPT;
