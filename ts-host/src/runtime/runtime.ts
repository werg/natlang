import type { EffectEvent } from '../native/effects.js';
import type { WeightBinding } from '../adaptation/weights/binding.js';
import { setLexicalNativeAdapterSource, setLexicalSoftStateSource, type NativeAdapterBinding } from '../native/model-recording.js';
import { ProgramView } from '../adaptation/program-view.js';
import { programGuidance as validateProgramGuidance, programGuidanceProgram } from '../guidance/program.js';
import { isAdaptationBinding, bindAdaptation } from '../adaptation/compatibility.js';
import { fingerprint } from '../adaptation/identity.js';
import type { ProgramDescriptor, AdaptationBinding, ExecutorIdentity } from '../adaptation/types.js';
import type { AuthoredTextGuidance, ProgramGuidance, ProgramGuidanceInput } from '../guidance/program.js';
import { declarationNamespace } from '../native/external.js';
import type { EvalEnvironment } from '../native/evaluator.js';
import type { DecisionScorer, ModelTurn, ModelTurnDelta, ModelTurnOptions, ModelTurnRequest } from '../protocol/model.js';
import { SYSTEM_PROMPT } from '../native/prompt.js';
import { NatlangContextError, SlotContextStore, currentFrame, runInFrame, useContextStore, type DecisionReadout, type Frame } from './context.js';
import type { Platform } from './platform.js';
import type { IterationStatisticsStore, ProgressJudgeFunction } from './iterate.js';
import type { CallStoreLike } from '../calls/recorder.js';
import { CompilationCache } from '../calls/compilations.js';
import { budgetDecisionScorer, decisionDeclined, decisionModelRequired, decisionScorer, declineScorer } from '../native/decision.js';
import { readerDialect } from '../native/neuralese.js';
import { RefinementChecker, JUDGE_CALL_CONTEXT_INSTRUCTIONS, JUDGE_CALL_INSTRUCTIONS, callJudge, decisionJudge, type RefinementJudge, type RefinementSettings, type VerdictCache } from '../native/refinement.js';
import { ModelBudget } from '../native/model-budget.js';

/** How far stored compilations may serve calls: not at all, compared in the background only, or served. */
export type SpecializationMode = 'off' | 'shadow' | 'on';
const MODE_RANK: Record<SpecializationMode, number> = { off: 0, shadow: 1, on: 2 };

export type ModelDriver = ((request: ModelTurnRequest, signal?: AbortSignal, options?: ModelTurnOptions) => Promise<ModelTurn> | ModelTurn) & {
  /**
   * Optional decision readout (`DecisionScorer`, contracts.ts): score a finite set of replies instead of generating one.
   * Without it, ordinary finite calls generate one JSON choice (`scored: false`); explicit `decide()` requires a real scorer.
   */
  decide?: DecisionScorer;
  /** The backend's complete native store, reader identity and available writer; wrappers retain this binding. */
  neuraleseRuntime?: () => Promise<import('../native/neuralese.js').NeuraleseRuntimeOptions | undefined>;
  /**
   * The backend continues a reply cut off at its length limit (`ModelTurnRequest.continue`): the agent loop resumes a
   * cut reply where it stopped instead of starting a new turn. The managed llama.cpp server does (assistant prefill).
   */
  continuesReplies?: boolean;
  /** The backend accepts inline OpenAI-compatible `image_url` content parts for `Image` values. */
  images?: boolean;
  supportsImages?: boolean;
};
export type ModelConfig = { driver: ModelDriver;
  promptRendering?: import('../native/system-prompts.js').PromptRendering;
  /** Model identity and revision, recorded in execution-graph manifests (spec/NEURALESE_GRAPH.md). */
  id?: string; revision?: string;
  /** Full sanitized configured backend identity, retained by evaluation caches independently of weight revision. */
  identity?: ExecutorIdentity;
  maxTurns?: number; maxTokens?: number; turnTokens?: number;
  temperature?: number; maxSeconds?: number;
  /** Prompt-token budget before old tool outputs are elided. By default, reserve up to half of a known model window for the reply (normally at least 2048 tokens or an eighth); use 16384 only when the window is unknown. null never compacts. */
  contextTokens?: number | null;
  /** Failed evals or rejected tool calls in a row before the call stops; unlimited unless set. */
  maxFailureRepairs?: number;
  /** `finite-returns`: every pure call with a finite result type uses a decision readout;
   * `declared` (default): only functions whose frontmatter declares a decision readout. */
  decisionReadout?: 'declared' | 'finite-returns';
  /** How an ordinary finite decision answers when scoring is unavailable: `'json'` (default: one JSON reply on the
   * readout prompt without tools) or `'tool-loop'` (fall back to the normal tool loop). */
  decisionGeneration?: 'json' | 'tool-loop';
  /** Compact argument-only finite decisions by default for generic/stock models; legacy preserves the learned tool-shaped opening. */
  decisionOpening?: 'compact' | 'legacy';
  /** Reasoning samples per `readout: decision` call before its values are scored (default 4, NATLANG_DECISION_SAMPLES;
   * 1 at temperature 0); 0 reads every decision out without reasoning, as `readout: instant` does. */
  decisionSamples?: number;
  /** Default calibrated System-1 Decision Head policy applied to any finite-return readout (per-binding
   * `compiler.compiledDecisions` and tuned manifest calibrations take precedence). */
  compiledDecision?: import('../adaptation/weights/manifest.js').DecisionCalibration;
  /** Guided generation (the `guidance` request field) on natlang's reference server and the llama.cpp fork (managed and in
   * the page). A configured runtime (`natlang run`, natlangRuntime()) turns it on for those backends unless the profile's
   * `runtime.guidance` says otherwise; set directly, it is off unless given. Other backends ignore the field. */
  guidance?: boolean | { repeat?: number; syntax?: boolean; retries?: number; tools?: string[] };
  /** Constrain `readout: json` replies with JSON-Schema `response_format` (default true). Set `false` to opt out. */
  structuredGrammar?: boolean };

/** A separate decision model may only score; it need not implement chat or tools. */
export type DecisionModel = ModelDriver | ModelConfig | {
  decide: DecisionScorer; id?: string; revision?: string; identity?: ExecutorIdentity; contextTokens?: number | null; decisionOpening?: ModelConfig['decisionOpening'];
};

/**
 * Normalize a decision role without borrowing settings from the executor. Evaluators require a declared frozen
 * identity because function names cannot identify the model behind persisted evidence, caches or resumed runs.
 * Ordinary runtime calls may leave identity unspecified.
 */
export function decisionModelConfig(value: DecisionModel, options: { requireIdentity?: boolean } = {}): ModelConfig {
  let config: ModelConfig;
  if (typeof value === 'function') config = { driver: value };
  else if ('driver' in value && typeof value.driver === 'function') config = value;
  else {
    const scorer = 'decide' in value ? value.decide : undefined;
    if (typeof scorer !== 'function') throw decisionModelRequired('The configured decisionModel must provide a real decision scorer.');
    const driver: ModelDriver = Object.assign(() => { throw decisionModelRequired('This decision model only scores choices; it cannot generate text.'); }, { decide: scorer });
    config = { driver, decisionSamples: 0,
      ...(value.id !== undefined ? { id: value.id } : {}), ...(value.revision !== undefined ? { revision: value.revision } : {}),
      ...(value.identity !== undefined ? { identity: value.identity } : {}),
      ...(value.contextTokens !== undefined ? { contextTokens: value.contextTokens } : {}),
      ...(value.decisionOpening !== undefined ? { decisionOpening: value.decisionOpening } : {}) };
  }
  if (config.decisionGeneration !== undefined && !['json', 'tool-loop'].includes(config.decisionGeneration))
    throw new TypeError('decisionGeneration must be json or tool-loop');
  if (config.decisionOpening !== undefined && !['compact', 'legacy'].includes(config.decisionOpening))
    throw new TypeError('decisionOpening must be compact or legacy');
  if (!decisionScorer(config.driver)) throw decisionModelRequired('The configured decisionModel does not support decision scoring.');
  if (config.identity !== undefined) {
    try { fingerprint(config.identity, 'natlang.decision-model-identity/v1'); }
    catch (error) { throw new TypeError('decisionModel.identity must contain only finite JSON values', { cause: error }); }
  }
  const declaredId = (id: unknown): id is string => typeof id === 'string' && id.trim().length > 0 && !id.trim().startsWith('undeclared:');
  const declaredIdentity = config.identity && declaredId(config.identity.id) &&
    config.identity.configuration !== null && typeof config.identity.configuration === 'object' && !Array.isArray(config.identity.configuration);
  if (options.requireIdentity && !declaredId(config.id) && !declaredIdentity)
    throw new TypeError('decision-model-identity-required: evaluation and saved evidence require a stable decisionModel.id or a full decisionModel.identity with id and configuration. Declare the frozen model revision and backend settings; anonymous scorers remain usable in createNatlangRuntime.');
  // Optional settings are absent in worker/cache metadata, never explicit undefined values.
  const present = Object.fromEntries(Object.entries(config).filter(([, value]) => value !== undefined)) as ModelConfig;
  const driverModel = (config.driver as { model?: unknown }).model;
  return { ...present, id: config.id ?? (declaredIdentity ? config.identity!.id : undefined) ??
    (typeof driverModel === 'string' ? driverModel : `undeclared:${config.driver.name || 'decision-model'}`) };
}

/** One natlang invocation's trace, delivered to the runtime's trace sink when the invocation ends. */
export type InvocationTrace = {
  /** Opt-in training diagnosis. Only detached JSON values cross this boundary. */
  boundary?: { inputs: Record<string, unknown>; output: unknown; signature: string };
  callId: string; parentCallId: string | null; taskId: string;
  adaptation?: Record<string, unknown>; definitionId: string; name: string; outcome: string; detail: string; events: Record<string, unknown>[] };
/** Receives each invocation's complete trace when it ends. A sink with `stream` also sees the trace as it grows (`events`
 * is the whole list so far), so a process that is stopped mid-call still leaves the calls it had in flight. */
export type TraceSink = ((trace: InvocationTrace) => void) & { stream?(callId: string, events: readonly Record<string, unknown>[]): void };
/**
 * A live event of a running task (plans/STREAMING.md §1.6), delivered while it happens so a host can show a natlang
 * function at work. `model_delta`: a piece of one of the call's model turns as it streams (`ModelTurnDelta`), tagged
 * with the call (`callId`, the caller's `parentCallId`, the function's `name` and `definitionId`) and the turn
 * (`turn`, the number its `model_request` trace events carry). A `reset` delta means the turn's request is sent
 * again: discard what the call's turn showed so far. Live events are hints: the call's trace and records are
 * unchanged by them, and a turn its driver received whole has none.
 */
type LiveCall = { taskId: string; callId: string; parentCallId: string | null; definitionId: string; name: string };
/** A call's progress as it happens: model deltas, its start and end, and its trace events (`event.kind`: model_request,
 * action, scope_failure, model_incomplete, ...; scope snapshots are left out). */
export type LiveEvent = (LiveCall & { type: 'model_delta'; turn: number; delta: ModelTurnDelta }) |
  (LiveCall & { type: 'call_start' }) | (LiveCall & { type: 'call_end'; outcome: string; detail: string }) |
  (LiveCall & { type: 'trace'; event: Record<string, unknown> });
/** Receives live events synchronously as they occur; it must be quick, and what it throws is ignored. */
export type LiveSink = (event: LiveEvent) => void;
/** A decision with its distribution (`runtime.decide`): `confidence` is the probability of the returned `value`,
 * including when an exploration scorer samples a non-argmax value. For a
 * `readout: decision` call a probability is the model's chance of answering with that value after reasoning first:
 * the mean, over `reasoned` reasoning samples, of the value's softmax after each; for `readout: instant` it is the
 * softmax of the values scored without reasoning. */
export type Decision<T> = { value: T; probabilities: { value: T; probability: number }[]; confidence: number; scored: boolean;
  /** The reasoning samples the probabilities average over; absent when the call read out without reasoning. */
  reasoned?: number;
  /** A record decision: per field, each of its values and its probability (the marginal when the records were scored
   * together; the step's distribution, given the fields chosen before it, when they were scored field by field). */
  fields?: Record<string, { value: unknown; probability: number }[]> };

export type NatlangLimits = { maxEpisodes?: number; maxDepth?: number; maxActions?: number; maxToolCalls?: number;
  /** Logical model calls and generation-token reservations across this task's invocation graph.
   * Scorer-internal requests and unused sampled tokens are reported separately after dispatch, not bounded here. */
  maxModelRequests?: number; maxModelTokens?: number;
  /** Wall-clock limit for one task. */
  timeoutMs?: number };

export type Services = Record<string, object>;

/** A verified project-local crisp fast path (`.natlang/compiled/crisp/`), falling through on `{ hit: false }`. */
export type CompiledCrispFastPath = {
  readonly siteId: string;
  readonly digest: string;
  readonly sourceDigest?: string;
  /** Repo/program-relative path of the target `.nl` function (e.g. `a/classify.nl`). */
  readonly targetPath?: string;
  /** Exact 16-char content revision (`hexDigest(nlSource).slice(0, 16)`) of the target `.nl` function when compiled. */
  readonly targetRevision?: string;
  /** Full content digest (`fingerprint(nlSource)`) of the target `.nl` function when compiled. */
  readonly targetSourceDigest?: string;
  readonly fn: (...args: unknown[]) => { hit: true; value: unknown } | { hit: false } | Promise<{ hit: true; value: unknown } | { hit: false }>;
};

/** Scoped per-site Stage-A experience retrieval source (Layer-1 `.natlang/kb/store.json` or bridged KB). */
export type ExperienceKbSource = {
  retrieve(query: {
    siteId: string;
    name: string;
    source?: string;
    queryText: string;
    scopes?: readonly string[];
    topK?: number;
  }): readonly import('../memory/experience-kb.js').RetrievedExperience[]
    | Promise<readonly import('../memory/experience-kb.js').RetrievedExperience[]>;
};

export type NatlangRuntimeOptions = {
  /** Join accepted Native operations before invocation completion (default true). */
  settleNativeEffects?: boolean;
  /** Set false to retain legacy runtime-only handling of unknown eval names. Service scopes stay enforced. */
  checkEvalBindings?: boolean;
  /** Check unresolved asynchronous values before reading their result fields (default true). */
  checkAwaitedFields?: boolean;
  /** Account for speculative source edits in the current task. */
  onFolderProposal?: () => void;
  program?: ProgramDescriptor;
  adaptation?: AdaptationBinding | null;
  /** Tuned weight releases (`natlang tune`), one per program. A function is read at each task creation, so a newly
   * activated release serves new tasks while running tasks finish on the one they pinned. */
  weights?: readonly WeightBinding[] | (() => readonly WeightBinding[]);
  /** Exact stored native guidance emitted by the memetic guidance exporter: one binding, or a list of scoped bindings
   * of one program (each call imports its function's binding, else the program-wide one). */
  nativeProgramGuidance?: ProgramGuidanceInput;
  /** Text program guidance (program-wide and/or per-function, e.g. from `guidance.json` in `natlang improve DIR`). */
  programGuidance?: AuthoredTextGuidance | { program?: string; functions?: Record<string, string>; programId?: string };
  executorIdentity?: ExecutorIdentity;
  isolateModules?: boolean;
  signal?: AbortSignal;
  evaluation?: { id: string; caseId: string; replicate: number; captureBoundaries?: boolean };
  codeEdits?: 'allow' | 'deny';
  model?: ModelDriver | ModelConfig;
  /** Optional independent scorer for finite decisions and refinement probabilities. */
  decisionModel?: DecisionModel;
  /**
   * Further models by name. A named function whose frontmatter says `model: NAME` runs on this one (a small model
   * for judgments, a large one for authoring); without an entry of that name it runs on `model`.
   */
  models?: Record<string, ModelDriver | ModelConfig>;
  /** Ordered, explicitly named model profiles available for a live invocation handoff. */
  escalation?: { models: string[]; enabled?: boolean };
  /** Drive interpreter sessions directly instead of through a model (fixtures, replay, tests). */
  agent?: import('../native/runtime.js').NativeAgent;
  /**
   * The model driver behind `agent` (the teacher collector's policy or teacher, a scripted replay). With no `model`,
   * refinement judges require its `decide` or the separate decision model; a generated boolean is not a probability.
   */
  agentDriver?: { decide?: DecisionScorer; model?: unknown; name?: string };
  /** Typed host services, available to callable-folder code via `natlang:services` and to eval as named bindings. */
  services?: Services;
  /** Optional host-supplied native tools offered alongside `eval` (e.g. sandboxed `bash`, `read_file`, `write_file`, `list_files`). */
  hostTools?: readonly import('../native/runtime.js').HostTool[];
  /**
   * What the model is shown of each service: TypeScript declarations of its members with doc comments (a `.d.ts`
   * body of `export` declarations, or a whole `declare namespace name { … }`). The model can read them with
   * read_code; without one a service is listed by its method names only.
   */
  serviceDeclarations?: Record<string, string>;
  /** Services only some functions may use, by each function's source path (`review/assess.nl`); see SPEC. */
  serviceScopes?: Record<string, string[]>;
  trace?: TraceSink;
  /** Live events of every task (`LiveEvent`); without a subscriber the runtime does no live work. */
  onLive?: LiveSink;
  /**
   * Exact host-only invocation I/O capture. Inputs use the named source allowlist;
   * captureAllOutputs explicitly includes arbitrary inline/named return values. Disabled
   * unless configured; no model-visible context or execution state changes.
   */
  exactHostTraceCapture?: { definitionSources: string[]; inputArguments: string[]; captureOutput?: boolean; captureAllOutputs?: boolean; maxBytes: number };
  /**
   * Host-only scoring evidence: each call of a program's TypeScript function records the `stableHash` of its result as a
   * `step_state` trace event (no node, so not part of the execution graph), so a plain loop over a step function shows
   * the states an `iterateOn` trace would. Off unless a scorer asks (the collector, for iteration stop markers).
   */
  traceStepStates?: boolean;
  limits?: NatlangLimits;
  seed?: { mode: 'derived' | 'backend'; root?: number };
  /**
   * What this runtime runs on (runtime/platform.ts): context propagation, the evaluator, the call store, platform modules.
   * Required by the kernel; `@natlang/node` and `@natlang/browser` supply their own when it is omitted.
   */
  platform?: Platform;
  /** Evaluator factory; the platform's evaluator by default. */
  environment?: () => EvalEnvironment;
  /** Directory whose node_modules eval imports resolve from (Node; default: the nearest package.json above cwd). */
  workspace?: string;
  /** Allow `fetch` in eval (default: true). */
  network?: boolean;
  /** Extra system prompt text appended for every invocation. */
  /** Application instructions appended to the shared runtime prompt. */
  systemPrompt?: string | (() => string);
  statistics?: IterationStatisticsStore;
  progressJudge?: ProgressJudgeFunction;
  /** Tensor store and write port for Neuralese values (S0 §3). Without it, soft literals fail the call. */
  neuralese?: import('../native/neuralese.js').NeuraleseRuntimeOptions;
  /** Law-based combinator rewrites and their measurements (spec/NEURALESE_REWRITES.md); every rule is off without it. */
  rewrites?: import('../compiler/rewrites.js').RewriteGate;
  /** Fused hand-offs between functions (plans/FUSED_PIPELINES.md); absent or mode `off`, every hand-off is text. */
  fusion?: import('./fusion.js').FusionOptions;
  /** Optional `chunky` subagent-to-megachunk Neuralese bridge; absent means zero overhead and zero behavioral change. */
  chunkyBridge?: import('./chunky-hook.js').ChunkyMegachunkHook;
  /**
   * The call record store (plans/TRACE_SPECIALIZATION.md): every call is recorded there and served from its
   * compilations. Default: the platform's (Node: the machine's store, `$NATLANG_CALL_STORE`); `false` records nothing.
   */
  calls?: CallStoreLike | false;
  /** The program's directory on this machine, recorded with each call so offline work can reload its definitions. */
  programRoot?: string;
  /** The program's `recording` settings (`natlang.json`): definitions (`dir/*.nl`) or arguments (`name.arg`) recorded by type only. */
  recording?: { exclude?: string[]; checkpoints?: boolean; nativeRoots?: boolean };
  /** How far compilations may serve this runtime's calls; the machine setting bounds it (default: the machine setting). */
  specialization?: SpecializationMode;
  /** The tiered execution engine (plans/TIERED_ENGINE.md): functions it names run on a ladder of tiers. Absent: no change. */
  tiers?: import('../calls/tiers.js').TierEngine;
  /**
   * Refinement checking for `Is<T, "predicate">` types (natlang.json `refinements`, plans/REFINEMENT_TYPES.md): the
   * threshold, uncertainty band and policy; `cache` holds verdicts by content (in memory by default) and `crisp`
   * maps a predicate to a checker that decides it (`undefined` defers to the judge).
   */
  refinements?: RefinementSettings & { cache?: VerdictCache; crisp?: Record<string, (value: unknown) => boolean | undefined> };
  /**
   * Natlang compiler runtime hooks (`plans/NATLANG_COMPILER.md` §6), off unless set:
   * - `compiledDecisions`: per definition (id or name), a calibrated single-pass `readout: decision`: the options are
   *   scored once at `temperature`; a choice at or above `fastThreshold` (and no other option at its risk floor)
   *   settles without reasoning samples, anything else takes the ordinary reasoned readout.
   * - `branchSearch`: prefix-shared `branch@N` per tool-loop turn, ranked crisp checks first, then the step verifier.
   *   The kept turn is a selection over samples, not one sample of the policy: not for on-policy collection.
   * - `hoistContracts`: hoist deterministic structural return-type directives into the call's opening notes on pass 1 (default true; set `false` or `NATLANG_HOIST_CONTRACTS=0` to opt out).
   * - `jit`: live Tier-1 JIT compiler controller binding BOTH compiled adapter and compiled soft instruction state
   *   into the invocation frame when no static tuned weight release is already bound.
   * Promoted crisp fast paths emit standard `cases.ts` modules for `runCrispCase` (`tune/crisp-promote.ts`).
   */
  compiler?: {
    compiledDecisions?: ReadonlyMap<string, import('../adaptation/weights/manifest.js').DecisionCalibration>;
    crispFastPaths?: ReadonlyMap<string, CompiledCrispFastPath>;
    experienceKb?: ExperienceKbSource;
    branchSearch?: import('../native/branch-search.js').BranchSearchOptions;
    hoistContracts?: boolean;
    jit?: import('./jit.js').JitCompilerConfig;
  };
};

export type TaskOptions = {
  /** Set false for an intentionally independent trace. A nested run otherwise links only its causal caller, never its authority or task lifetime. */
  traceParent?: boolean;
  program?: ProgramDescriptor; adaptation?: AdaptationBinding | null;
  /** Pin these weight releases instead of the runtime's current ones. */
  weights?: readonly WeightBinding[];
  services?: Services; serviceDeclarations?: Record<string, string>;
  nativeProgramGuidance?: ProgramGuidanceInput;
  programGuidance?: AuthoredTextGuidance | { program?: string; functions?: Record<string, string>; programId?: string };
  serviceScopes?: Record<string, string[]>; signal?: AbortSignal; trace?: TraceSink; name?: string;
  /** Live events of this task (`LiveEvent`), besides the runtime's `onLive`. */
  onLive?: LiveSink;
  /** Compilations for this task's calls (an audit or replay runs with `off`). */
  specialization?: SpecializationMode;
  /** Set on an audit run: the call whose inputs it re-runs through the agent. */
  auditOf?: string };

/** Host setup failed before a program could execute; this is not a model task outcome. */
export class NatlangPlatformUnavailableError extends Error {
  readonly code = 'natlang-platform-unavailable';
  constructor() {
    super('this natlang runtime has no platform: pass `platform` to createNatlangRuntime (nodePlatform() from @natlang/node, ' +
      'browserPlatform() from @natlang/browser, workerdPlatform({ realm }) from the core)');
    this.name = 'NatlangPlatformUnavailableError';
  }
}

// Model drivers read the current invocation's tuned stack from its frame (Node and browser alike). A finished task's
// frame left in the browser's slot never lends its stack to later model calls.
const liveFrame = () => {
  const frame=currentFrame(),id=frame?.parentCallId;
  return frame&&!frame.task.isClosed&&!frame.signal?.aborted&&
    (!id||frame.task.isInvocationActive(id)||frame.task.activeTraceParent(id))?frame:undefined;
};
const lexicalAdapters = new WeakMap<object, readonly NativeAdapterBinding[]>();
setLexicalNativeAdapterSource(() => {
  const stack = liveFrame()?.weights;
  if (!stack?.effective.length) return undefined;
  let adapters = lexicalAdapters.get(stack);
  if (!adapters) lexicalAdapters.set(stack, adapters = Object.freeze(stack.effective.map(({ id, scale }) => Object.freeze({ id, scale }))));
  return adapters;
});

setLexicalSoftStateSource(() => {
  const soft = liveFrame()?.weights?.soft;
  return soft ? [...(soft.instructions ? [soft.instructions.state] : []), ...Object.values(soft.skills).map(use => use.state)] : undefined;
});

let taskSequence = 0;
const activeTasks = new Set<NatlangTask>();

/** An ordinary TypeScript task in which natlang functions can be called. */
export class NatlangTask {
  readonly id: string;
  readonly services: Services;
  readonly serviceDeclarations: Record<string, string>;
  readonly serviceScopes: Record<string, string[]>;
  readonly signal: AbortSignal;
  readonly episodeBudget: { limit?: number; used: number };
  readonly modelBudget: ModelBudget;
  readonly traces: InvocationTrace[] = [];
  private readonly executionOccurrenceCounts = new Map<string, number>();
  readonly programView: ProgramView;
  /** The weight releases pinned at creation; every call of this task, inner calls included, resolves from these. */
  readonly weights: readonly WeightBinding[];
  readonly nativeProgramGuidance?: ProgramGuidance;
  readonly authoredProgramGuidance?: AuthoredTextGuidance | { program?: string; functions?: Record<string, string>; programId?: string };
  readonly specialization?: SpecializationMode;
  readonly auditOf?: string;
  /** The last failed call per caller and definition revision, so a retry can be recorded against it. */
  readonly failedCalls = new Map<string, string>();
  readonly moduleInstances = new WeakMap<import('./loader.js').ModuleRecord, { exports: Record<string, unknown>; ready: boolean }>();
  private readonly pending = new Set<Promise<unknown>>();
  private readonly cleanups = new Set<() => void>();
  /** Register a task-owned native resource; released exactly once at task close. */
  onClose(cleanup: () => void): () => void {
    if (this.closed) { cleanup(); return () => {}; }
    this.cleanups.add(cleanup);
    return () => { this.cleanups.delete(cleanup); };
  }
  private readonly pendingChildren = new Map<string, Set<Promise<unknown>>>();
  track<T>(call: Promise<T>, parentCallId?: string): Promise<T> {
    this.pending.add(call);
    if (parentCallId) {
      let children = this.pendingChildren.get(parentCallId);
      if (!children) this.pendingChildren.set(parentCallId, children = new Set());
      children.add(call);
    }
    call.finally(() => {
      this.pending.delete(call);
      if (parentCallId) {
        const children = this.pendingChildren.get(parentCallId);
        children?.delete(call);
        if (children?.size === 0) this.pendingChildren.delete(parentCallId);
      }
    }).catch(() => {});
    return call;
  }
  /** The child calls of an invocation that are still running. */
  pendingChildCalls(parentCallId: string): Promise<unknown>[] { return [...this.pendingChildren.get(parentCallId) ?? []]; }
  async drainChildren(parentCallId: string): Promise<void> {
    while (true) {
      const children = this.pendingChildren.get(parentCallId);
      if (!children?.size) return;
      await Promise.allSettled([...children]);
    }
  }
  hasPendingChildren(parentCallId: string): boolean {
    return (this.pendingChildren.get(parentCallId)?.size ?? 0) > 0;
  }
  async drain(): Promise<void> { while (this.pending.size) await Promise.allSettled([...this.pending]); }
  private readonly abort = new AbortController();
  private callSequence = 0;
  private effectSequence = 0;
  private readonly graphChildrenByParent = new Map<string, string[]>();
  private readonly liveInvocations = new Map<string, boolean>();
  private readonly effectObservers = new Map<string, (event: EffectEvent) => unknown>();
  /** Invocation liveness is shorter than task lifetime; recorded spans additionally own durable call custody. */
  beginInvocation(callId: string, recorded = false): void { this.liveInvocations.set(callId, recorded); }
  markInvocationRecorded(callId: string): void { if(this.liveInvocations.has(callId))this.liveInvocations.set(callId,true); }
  endInvocation(callId: string): void { this.liveInvocations.delete(callId); this.effectObservers.delete(callId); }
  isInvocationActive(callId: string): boolean { return !this.closed&&this.liveInvocations.has(callId); }
  isInvocationRecorded(callId: string): boolean { return this.liveInvocations.get(callId)===true; }
  /** Observation belongs to the current invocation, independently of lexical service authority. */
  setInvocationEffectObserver(callId: string, observe: (event: EffectEvent) => unknown): void {
    if (!this.isInvocationActive(callId)) throw new NatlangContextError('Effect observer needs a live invocation.');
    this.effectObservers.set(callId, observe);
  }
  invocationEffectObserver(callId: string): ((event: EffectEvent) => unknown) | undefined {
    if (this.isInvocationActive(callId)) return this.effectObservers.get(callId);
    const parent = this.activeTraceParent(callId);
    return parent?.task.invocationEffectObserver(callId);
  }

  private readonly closureTraceParents = new Map<string, Frame>();
  /** Associations are keyed by actual parent identity, never a mutable ambient parent slot. */
  retainClosureTraceParent(parent: Frame): void {
    if (authenticatedTraceParent(this.runtime,parent) !== parent)
      throw new NatlangContextError('A callable causal parent must be live and owned by its recorder.');
    for (const [id, prior] of this.closureTraceParents)
      if (!prior.task.isInvocationActive(id)) this.closureTraceParents.delete(id);
    if (parent.parentCallId) this.closureTraceParents.set(parent.parentCallId, parent);
  }
  private traceParentFor(callId: string): Frame | undefined {
    return this.closureTraceParents.get(callId) ?? (this.traceParent?.parentCallId===callId ? this.traceParent : undefined);
  }
  isExternalTraceParent(callId: string): boolean { return !!this.traceParentFor(callId); }
  activeTraceParent(callId: string): Frame|undefined {
    const parent=this.traceParentFor(callId);
    return parent?.parentCallId===callId&&!parent.signal?.aborted&&parent.task.isInvocationActive(callId)?parent:undefined;
  }

  /** Allocate a task-wide order at the actual service request boundary. */
  nextGraphEffectOrder(): number { return this.effectSequence++; }
  registerGraphCall(callId: string, parentId: string | null | undefined): void {
    if (!parentId) return;
    const children = this.graphChildrenByParent.get(parentId) ?? [];
    children.push(callId); this.graphChildrenByParent.set(parentId, children);
    const external=parentId ? this.traceParentFor(parentId) : undefined;
    if(external)external.task.registerGraphCall(callId,parentId);
  }
  discardGraphCall(callId: string, parentId: string | null | undefined): void {
    if (!parentId) return;
    const children = this.graphChildrenByParent.get(parentId);
    if (children) this.graphChildrenByParent.set(parentId, children.filter(id => id !== callId));
    const external=parentId ? this.traceParentFor(parentId) : undefined;
    if(external)external.task.discardGraphCall(callId,parentId);
  }
  graphChildren(callId: string): string[] { return [...this.graphChildrenByParent.get(callId) ?? []]; }
  private readonly definitionCalls = new Map<string, number>();
  private readonly taskOrdinal: number;
  definitionSeedId(key: string): string { const ordinal = (this.definitionCalls.get(key) ?? 0) + 1; this.definitionCalls.set(key, ordinal); return key + '/' + ordinal; }
  private closed = false;
  private timer?: ReturnType<typeof setTimeout>;
  private appPromptSnapshot?: string;

  constructor(readonly runtime: NatlangRuntime, options: TaskOptions = {}, private traceParent?: Frame) {
    let binding = options.adaptation === undefined ? runtime.options.adaptation : options.adaptation;
    const program = options.program ?? runtime.options.program ?? binding?.program;
    const guidanceBinding = options.nativeProgramGuidance ?? runtime.options.nativeProgramGuidance;
    this.nativeProgramGuidance = guidanceBinding ? validateProgramGuidance(guidanceBinding) : undefined;
    this.authoredProgramGuidance = options.programGuidance ?? runtime.options.programGuidance;
    if (this.nativeProgramGuidance) {
      if (!program) throw new Error('native program guidance requires its exact program descriptor');
      if (programGuidanceProgram(this.nativeProgramGuidance) !== program.id)
        throw new Error('native program guidance binding belongs to a different program');
    }
    if (binding) {
      const artifact = binding.artifact;
      // A package can be loaded through multiple module URLs. Revalidate foreign
      // bindings from their artifact; never trust their supplied candidate map.
      if (!isAdaptationBinding(binding)) {
        if (!program || !runtime.options.executorIdentity) throw new Error('adaptation must be created by bindAdaptation');
        binding = bindAdaptation(artifact, program, runtime.options.executorIdentity);
      }
      if (program?.buildHash !== binding.program.buildHash || program?.id !== binding.program.id) throw new Error('task program and adaptation differ');
      if (!runtime.options.executorIdentity || fingerprint(runtime.options.executorIdentity) !== fingerprint(binding.executor))
        throw new Error('runtime executor identity does not match adaptation');
      const configured = typeof runtime.options.model === 'function' ? {} : runtime.options.model ?? {};
      const { driver: _driver, ...allSettings } = configured as Partial<ModelConfig>;
      const settings = Object.fromEntries(Object.entries(allSettings).filter(([_key, value]) => value !== undefined));
      if (fingerprint(settings) !== fingerprint(binding.artifact.policy.settings))
        throw new Error('runtime inference settings differ from evaluated artifact policy; configure the evaluated profile or revalidate');
      if (runtime.options.codeEdits && runtime.options.codeEdits !== binding.artifact.policy.codeEdits)
        throw new Error('runtime code-edit policy differs from evaluated artifact');
      if (fingerprint(runtime.options.limits ?? {}) !== fingerprint(binding.artifact.policy.limits ?? {}))
        throw new Error('runtime inference limits differ from evaluated artifact policy');
      const extra = runtime.options.systemPrompt;
      this.appPromptSnapshot = typeof extra === 'function' ? extra() : extra ?? '';
      if (binding.artifact.policy.systemPromptHash !== undefined) {
        if (fingerprint(this.appPromptSnapshot, 'natlang.system-prompt/v1') !== binding.artifact.policy.systemPromptHash)
          throw new Error('application system prompt differs from evaluated artifact policy');
      } else if (this.appPromptSnapshot) throw new Error('declare evaluated systemPromptHash or use program guidance');
    }
    this.programView = new ProgramView(program, binding);
    const weights = options.weights ?? runtime.options.weights;
    this.weights = Object.freeze([...(typeof weights === 'function' ? weights() : weights ?? [])]);
    this.taskOrdinal = ++taskSequence;
    // Call IDs are persisted in a machine-wide store and can be produced by many short-lived
    // worker processes. A short Math.random suffix is not an execution namespace: independent
    // processes can reuse it, causing INSERT OR REPLACE to join unrelated call trees. Keep the
    // ordinal for readability, but give every task a cryptographically unique execution ID.
    const executionId = globalThis.crypto?.randomUUID?.();
    if (!executionId) throw new Error('a cryptographic UUID source is required for unique task call-store identities');
    this.id = `${options.name ?? 'task'}-${this.taskOrdinal}-${executionId}`;
    this.services = options.services ?? runtime.options.services ?? {};
    this.serviceDeclarations = Object.fromEntries(Object.entries(options.serviceDeclarations ?? runtime.options.serviceDeclarations ?? {})
      .map(([name, text]) => [name, /^\s*declare (?:namespace|const) /.test(text) ? text.trim() : declarationNamespace(name, text)]));
    this.serviceScopes = options.serviceScopes ?? runtime.options.serviceScopes ?? {};
    if (binding) {
      const expected = program?.services ?? { declarations: {}, scopes: {} };
      if (fingerprint({ declarations: this.serviceDeclarations, scopes: this.serviceScopes }, 'natlang.services/v1') !== fingerprint(expected, 'natlang.services/v1'))
        throw new Error('runtime service declarations/scopes differ from evaluated program contract');
      if (Object.keys(this.services).some(name => !Object.hasOwn(expected.declarations, name)))
        throw new Error('adapted tasks cannot add undeclared service capabilities');
    }
    const externalSignal = options.signal ?? runtime.options.signal;
    this.signal = externalSignal ? AbortSignal.any([externalSignal, this.abort.signal]) : this.abort.signal;
    this.episodeBudget = { limit: runtime.options.limits?.maxEpisodes, used: 0 };
    this.modelBudget = new ModelBudget(runtime.options.limits?.maxModelRequests, runtime.options.limits?.maxModelTokens);
    const timeout = runtime.options.limits?.timeoutMs;
    if (timeout !== undefined) this.timer = setTimeout(() => this.cancel(new Error('natlang task timed out')), timeout);
    this.traceSink = options.trace;
    const sinks = [options.onLive, runtime.options.onLive].filter((sink): sink is LiveSink => !!sink);
    this.live = sinks.length ? event => { for (const sink of sinks) try { sink(event); } catch { /* observers never affect the task */ } } : undefined;
    this.specialization = options.specialization;
    this.auditOf = options.auditOf;
  }
  private readonly traceSink?: TraceSink;
  /** The task's live subscribers (task and runtime `onLive`), undefined when there are none. */
  readonly live?: LiveSink;
  /** How far compilations may serve this task's calls: the machine, runtime and task settings, whichever is lowest. */
  specializationMode(): SpecializationMode {
    const store = this.runtime.callStore();
    if (!store) return 'off';
    let mode: SpecializationMode = 'on';
    try { mode = store.settings().specialization; } catch { return 'off'; }
    for (const limit of [this.runtime.options.specialization, this.specialization])
      if (limit && MODE_RANK[limit] < MODE_RANK[mode]) mode = limit;
    return mode;
  }

  get frame(): Frame { return { task: this, chain: [], signal: this.signal,
    ...(this.traceParent?.parentCallId&&this.activeTraceParent(this.traceParent.parentCallId)?{parentCallId:this.traceParent.parentCallId}:{}) }; }
  nextCallId(): string { return `${this.id}/${++this.callSequence}`; }
  reserveExecutionSiblingOrdinal(parentCallId: string | undefined, definitionId: string): number {
    const external=parentCallId ? this.traceParentFor(parentCallId) : undefined;
    if(external)return external.task.reserveExecutionSiblingOrdinal(parentCallId,definitionId);
    const key = `${parentCallId ?? ''}\u0000${definitionId}`;
    const ordinal = this.executionOccurrenceCounts.get(key) ?? 0;
    this.executionOccurrenceCounts.set(key, ordinal + 1);
    return ordinal;
  }
  checkOpen(): void {
    if (this.closed) throw new Error('this natlang task has finished');
    if (this.signal.aborted) throw this.signal.reason instanceof Error ? this.signal.reason : new Error('natlang task aborted');
  }
  record(trace: InvocationTrace): void {
    this.traces.push(trace);
    this.traceSink?.(trace);
    this.runtime.options.trace?.(trace);
  }
  /** Hands a running invocation's events to the trace sinks that stream (TraceSink.stream). */
  streamTrace(callId: string, events: readonly Record<string, unknown>[]): void {
    for (const sink of [this.traceSink, this.runtime.options.trace]) try { sink?.stream?.(callId, events); } catch { /* sinks never affect the task */ }
  }
  /** Whether any trace sink streams, so the kernel observes traces only when someone writes them as they grow. */
  get streamsTraces(): boolean { return !!(this.traceSink?.stream || this.runtime.options.trace?.stream); }
  environment(): EvalEnvironment {
    if (this.runtime.options.environment) return this.runtime.options.environment();
    return this.runtime.platform.environment(this.runtime.options);
  }
  /** Refinement events with no call to carry them (`refine`/`assume` in host code outside any natlang call). */
  readonly refinementEvents: { kind: string; data: Record<string, unknown> }[] = [];
  private readonly anonymousRefinementModels = new WeakMap<DecisionScorer, number>();
  private nextAnonymousRefinementModel = 0;
  /** The refinement checker of this task's runtime: shared settings and verdict cache. */
  refinementChecker(): RefinementChecker { return this.runtime.refinementChecker(); }
  /**
   * The judge and the escalation judge for a call running on `model`: the configured `refinements.judge` model when
   * there is one, else the separate `decisionModel` for default-actor calls, else the call's own model. Uses real
   * decision scoring when available, falling back to an ordinary `refinement:holds` call when no scorer is available
   * or scoring declines.
   */
  refinementJudges(model: ModelConfig | undefined, frame?: Frame): { judge?: RefinementJudge; escalation?: RefinementJudge } {
    const settings = this.runtime.options.refinements;
    const judgeOf = (name: string | undefined, config: ModelConfig | undefined): RefinementJudge | undefined => {
      const agentDriver = this.runtime.options.agent ? this.runtime.options.agentDriver : undefined;
      const driver: { decide?: DecisionScorer; model?: unknown; name?: string } | undefined = config?.driver ?? agentDriver;
      if (!driver) return undefined;
      const driverModel = typeof driver.model === 'string' && driver.model ? driver.model : undefined;
      const id = config?.id ?? driverModel ?? (driver.name || (config ? 'model' : 'agent'));
      const scorer = decisionScorer(driver);
      // No scoring (or declined): run `holds` as an ordinary natural-language call on that model (needs the calling frame).
      const called = frame ? callJudge(async (value, predicate, signal, context) => {
        const { invokeDefinition } = await import('./kernel.js');
        // A relational property (an `ensures:` predicate) also takes the values it names, as `context`.
        // model-call-kind: runtime-authored-call (refinement:holds without a scoring driver) -- training/model-call-kinds.json
        const result = await invokeDefinition({ ...frame, ...(signal ? { signal } : {}) }, { id: context ? 'refinement:holds-given' : 'refinement:holds', name: 'holds',
          body: context ? JUDGE_CALL_CONTEXT_INSTRUCTIONS : JUDGE_CALL_INSTRUCTIONS, params: [{ name: 'value', type: 'unknown' }, { name: 'predicate', type: 'string' },
            ...(context ? [{ name: 'context', type: 'unknown' }] : [])], returns: 'boolean',
          types: {}, codebase: {}, subtype: 'function', ...(name ? { model: name } : {}) }, context ? [value, predicate, context] : [value, predicate], { manifest: { internal: true } });
        return result === true;
      }, `call:${id}`) : undefined;
      if (!scorer) return called;
      const declared = config?.id ?? config?.identity?.id ?? driverModel;
      const anonymous = !declared || declared.startsWith('undeclared:');
      if (anonymous && !this.anonymousRefinementModels.has(scorer))
        this.anonymousRefinementModels.set(scorer, ++this.nextAnonymousRefinementModel);
      const identity = fingerprint({ id, revision: config?.revision ?? null, identity: config?.identity ?? null,
        anonymousTask: anonymous ? this.id : null,
        anonymousModel: anonymous ? this.anonymousRefinementModels.get(scorer)! : null }, 'natlang.refinement-model/v1');
      const scored = decisionJudge(budgetDecisionScorer(scorer, this.modelBudget), { id, identity });
      if (!called) return scored;
      // A driver may carry a scorer that declines (`decision-unsupported` or `systemone-decision-unsupported`). Like a
      // finite readout (agent.ts), the judge then runs as the ordinary `refinement:holds` call.
      const declined = () => decisionScorer(driver) !== scorer;
      return {
        get id() { return declined() ? called.id : scored.id; },
        get kind() { return declined() ? 'call' as const : 'scorer' as const; },
        get cacheIdentity() { return declined() ? called.cacheIdentity : scored.cacheIdentity; },
        async probability(value, predicate, signal, turn, context) {
          if (!declined()) {
            try { return await scored.probability(value, predicate, signal, turn, context); }
            catch (error) {
              if (!decisionDeclined(error)) throw error;
              if (String((error as Error)?.message).startsWith('decision-unsupported')) declineScorer(scorer);
            }
          }
          return called.probability(value, predicate, signal, turn, context);
        },
      };
    };
    const primary = this.model();
    const defaultActor = !model || (model.driver === primary?.driver && model.id === primary.id);
    const judge = settings?.judge ? judgeOf(settings.judge, this.model(settings.judge)) :
      defaultActor && this.runtime.options.decisionModel ? judgeOf(undefined, this.decisionModel()) :
      judgeOf(undefined, model);
    const escalation = settings?.escalate ? judgeOf(settings.escalate, this.model(settings.escalate)) : undefined;
    return { ...(judge ? { judge } : {}), ...(escalation ? { escalation } : {}) };
  }
  decisionModel(): ModelConfig | undefined {
    const model = this.runtime.options.decisionModel;
    return model ? decisionModelConfig(model) : undefined;
  }
  model(name?: string): ModelConfig | undefined {
    const model = (name && this.runtime.options.models?.[name]) || this.runtime.options.model;
    return typeof model === 'function' ? { driver: model } : model;
  }
  systemPrompt(): string {
    const extra = this.runtime.options.systemPrompt;
    return SYSTEM_PROMPT + (this.appPromptSnapshot ?? (typeof extra === 'function' ? extra() : extra ?? ''));
  }
  cancel(reason: unknown = new Error('natlang task cancelled')): void { this.abort.abort(reason); }
  get isClosed(): boolean { return this.closed; }
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.liveInvocations.clear();
    this.effectObservers.clear();
    this.closureTraceParents.clear();
    this.traceParent=undefined;
    if (this.timer) clearTimeout(this.timer);
    // NatlangRuntime.run drains in-flight work before closing the task. Abort
    // its derived signal now so external-signal subscriptions for this task
    // are released promptly instead of waiting for garbage collection.
    this.abort.abort(new Error('natlang task finished'));
    activeTasks.delete(this);
    const failures: unknown[] = [];
    for (const cleanup of this.cleanups) {
      try { cleanup(); } catch (error) { failures.push(error); }
    }
    this.cleanups.clear();
    if (failures.length) throw new AggregateError(failures, 'Natlang task resource cleanup failed');
  }
}

/** Project-level natlang runtime: model, services, trace sink, limits. Create tasks with `run`. */
export class NatlangRuntime {
  private closed = false;
  private store?: CallStoreLike | null;
  private compiled?: CompilationCache;
  /** The call record store this runtime records to, if any. */
  callStore(): CallStoreLike | undefined {
    if (this.store === undefined) {
      if (this.options.calls === false) this.store = null;
      else if (this.options.calls) this.store = this.options.calls;
      else {
        try { this.store = this.platform.callStore?.() ?? null; }
        catch (error) {
          console.warn(`natlang: the call record store could not be opened; calls are not recorded: ${error instanceof Error ? error.message : String(error)}`);
          this.store = null;
        }
      }
    }
    return this.store ?? undefined;
  }
  private refinements?: RefinementChecker;
  /** The checker for `Is<T, P>` slots, with this runtime's settings, crisp checkers and verdict cache. */
  refinementChecker(): RefinementChecker {
    return this.refinements ??= new RefinementChecker({ settings: this.options.refinements, cache: this.options.refinements?.cache ?? this.callStore()?.refinementVerdicts?.(),
      crisp: this.options.refinements?.crisp });
  }
  /** Loaded compilations of this runtime's store. */
  compilations(): CompilationCache | undefined {
    const store = this.callStore();
    return store ? this.compiled ??= new CompilationCache(store, this.platform) : undefined;
  }
  /**
   * Attribute a delayed post-execution verification outcome to a previously recorded call trace ID (`callId`),
   * promoting verified passes/repairs to durable JIT site support and rejecting unverified/failed returns.
   */
  async recordDelayedOutcome(
    traceId: string,
    outcome: import('./jit.js').DelayedOutcomeInput,
  ): Promise<import('./jit.js').DurableSupportRecord | null> {
    const { recordDelayedOutcome } = await import('./jit.js');
    return recordDelayedOutcome(this, traceId, outcome);
  }
  /** What this runtime runs on. */
  readonly platform: Platform;
  constructor(readonly options: NatlangRuntimeOptions = {}) {
    if (!options.platform) throw new NatlangPlatformUnavailableError();
    for (const model of [options.model, ...Object.values(options.models ?? {}), options.decisionModel])
      if (model && typeof model !== 'function' && 'decisionGeneration' in model &&
          model.decisionGeneration !== undefined && !['json', 'tool-loop'].includes(model.decisionGeneration))
        throw new TypeError('decisionGeneration must be json or tool-loop');
    this.platform = options.platform;
    useContextStore(this.platform.contextStore);
    const capture = options.exactHostTraceCapture;
    if (capture && (!Number.isSafeInteger(capture.maxBytes) || capture.maxBytes < 1 || capture.maxBytes > 8_000_000 ||
        !Array.isArray(capture.definitionSources) || (!capture.definitionSources.length && capture.captureAllOutputs !== true) ||
        (capture.captureAllOutputs !== undefined && typeof capture.captureAllOutputs !== 'boolean') ||
        capture.definitionSources.some(source => typeof source !== 'string' || !source.endsWith('.nl')) ||
        !Array.isArray(capture.inputArguments) || capture.inputArguments.some(name => typeof name !== 'string' || !name)))
      throw new RangeError('exact host trace capture requires source allowlist, argument names, and a bounded positive byte budget');
    readerDialect(options.neuralese);
  }

  /**
   * The dialect this runtime's model reads and writes, which `Neuralese<T>` (`DefaultDialect`) names: the configured
   * `neuralese.dialect`, else the write port's; null for a text-only runtime. A host checks it at startup against what
   * its consumers read (a Neuralese server's `/v1/neuralese/info` dialects), so a mismatch is found before a request.
   */
  readerDialect(): string | null { return readerDialect(this.options.neuralese); }

  /** Run `fn` as a natlang task. Natlang functions called anywhere inside it use this runtime. */
  async run<T>(fn: () => T | Promise<T>, options: TaskOptions = {}): Promise<T> {
    if (this.closed) throw new Error('natlang runtime is closed');
    const caller = currentFrame(), store = this.platform.contextStore;
    // The live local frame is causal evidence. Recorder identity prevents an edge
    // into another owner's store; no service, model, signal or budget is inherited.
    const traceParent=options.traceParent!==false ? authenticatedTraceParent(this,caller) : undefined;
    const task = new NatlangTask(this, options, traceParent);
    activeTasks.add(task);
    try { return await runInFrame(task.frame, fn); }
    finally {
      await task.drain(); task.close();
      // Browsers: compiled code leaves its last frame in the slot; the caller continues in its own.
      if (store instanceof SlotContextStore) store.restore(caller);
    }
  }

  /**
   * Call a natural-language function with a finite result type and return its answer with the probability of every
   * allowed value, so code can act on confidence (escalate below a floor, ask before an irreversible step). The
   * probabilities come from the exact target's actual decision readout (`readout: decision`, or
   * `decisionReadout: 'finite-returns'`). A missing scorer, unscored target or orchestration wrapper is an error.
   */
  async decide<A extends unknown[], T>(fn: (...args: A) => Promise<T>, ...args: A): Promise<Decision<T>> {
    return this.run(() => decideInFrame(currentFrame()!, fn, args));
  }

  /** Retain lexical task authority while resolving causal ancestry at each callback invocation. */
  bind<F extends (...args: never[]) => unknown>(fn: F): F {
    const frame = currentFrame();
    if (!frame) throw new NatlangContextError('runtime.bind(fn) must be called inside runtime.run(...).');
    return ((...args: Parameters<F>) => runInFrame(resolveBoundFrame(frame), () => fn(...args))) as F;
  }

  close(): void { this.closed = true; }
}

export function createNatlangRuntime(options: NatlangRuntimeOptions & { platform: Platform }): NatlangRuntime {
  return new NatlangRuntime(options);
}

/**
 * Call fn in frame and return its answer with the distribution its decision readout scored: runtime.decide on the
 * host, decide(...) in eval. A call without actual scoring fails instead of inventing a probability.
 */
export async function decideInFrame<A extends unknown[], T>(frame: Frame, fn: (...args: A) => T | Promise<T>, args: A): Promise<Decision<T>> {
  if (typeof fn !== 'function') throw new TypeError('decide(fn, ...args) needs a callable function in scope, such as `const verdict = nl<boolean>`...`; await decide(verdict, item)`. Pass the function first and its arguments afterward.');
  const { callableMeta } = await import('./callable.js');
  if (!callableMeta(fn)) throw decisionModelRequired('decide(...) must receive the actual finite Natlang function, not a JavaScript wrapper or orchestration function. Pass its arguments after the function.');
  let readout: DecisionReadout | undefined;
  const value = await runInFrame({ ...frame, readout: scored => {
    if (readout) throw decisionModelRequired('decide(...) received more than one decision readout for its target function.');
    readout = scored;
  } }, () => fn(...args));
  const scored = readout as DecisionReadout | undefined;
  if (!scored) throw decisionModelRequired('decide(...) requires a finite decision readout with actual model scores. Declare readout: decision or instant and configure a scoring model.');
  if (!Number.isSafeInteger(scored.chosen) || scored.chosen < 0 || scored.chosen >= scored.options.length ||
      scored.probabilities.length !== scored.options.length || !Number.isFinite(scored.probabilities[scored.chosen]))
    throw decisionModelRequired('The decision readout did not identify a valid scored option for its returned value.');
  const probabilities = scored.options.map((option, index) => ({ value: JSON.parse(option) as T, probability: scored.probabilities[index]! }));
  const fields = scored?.fields && Object.fromEntries(Object.entries(scored.fields).map(([key, items]) =>
    [key, items.map(item => ({ value: JSON.parse(item.value) as unknown, probability: item.probability }))]));
  return { value, probabilities, confidence: probabilities[scored.chosen]!.probability, scored: true,
    ...(fields ? { fields } : {}), ...(scored?.reasoned ? { reasoned: scored.reasoned } : {}) };
}

/** Admit only a live causal caller whose recorder has the same owner. */
function authenticatedTraceParent(runtime: NatlangRuntime, frame?: Frame): Frame | undefined {
  if (!frame?.parentCallId || frame.signal?.aborted) return;
  const caller=frame.task.isInvocationActive(frame.parentCallId)?frame:frame.task.activeTraceParent(frame.parentCallId);
  const recorder=runtime.callStore();
  return caller?.parentCallId && (!recorder||caller.task.isInvocationRecorded(caller.parentCallId)) &&
    (caller.task.runtime===runtime || (recorder&&recorder===caller.task.runtime.callStore())) ? caller : undefined;
}

/** Resolve a closure's lexical authority separately from its current causal caller.
 * A completed creator is not an active parent. An authenticated external caller
 * lends causal identity and graph ownership, never lexical service grants.
 */
export function resolveBoundFrame(owner: Frame): Frame {
  if (owner.task.isClosed || owner.task.signal.aborted)
    throw new NatlangContextError('The task that owns this callable has closed or been cancelled.');
  const current = currentFrame();
  const local = current?.task === owner.task && !current.task.isClosed &&
    (!current.parentCallId || current.task.isInvocationActive(current.parentCallId)) ? current : undefined;
  const caller = local ?? authenticatedTraceParent(owner.task.runtime,current);
  if (caller && caller.task !== owner.task) owner.task.retainClosureTraceParent(caller);
  return { ...owner,
    parentCallId: caller?.parentCallId, spanOf: caller?.spanOf, chain: caller?.chain ?? [],
    active: caller?.active, nlActive: caller?.nlActive,
    adHocDepth: caller?.adHocDepth, adHocQuestions: caller?.adHocQuestions,
    signal: caller?.signal && caller.signal !== owner.task.signal ? AbortSignal.any([owner.task.signal, caller.signal]) : owner.task.signal, abort: caller?.abort,
    readout: caller?.readout, systemAddendum: undefined, fusionSite: caller?.fusionSite,
  };
}

/** Resolve the frame for a natlang call: the propagated frame, the creation frame, or the only active task. */
export function resolveFrame(created?: Frame): Frame {
  if (created) return resolveBoundFrame(created);
  const frame = currentFrame();
  if (frame && !frameClosed(frame)) return checkedInvocationFrame(frame);
  if (activeTasks.size === 1) return [...activeTasks][0]!.frame;
  throw new NatlangContextError(activeTasks.size > 1 ?
    'Several natlang tasks are active and this call cannot tell which one it belongs to. ' +
    'Wrap the callback with runtime.bind(fn) inside the task that should own it.' : undefined);
}
function checkedInvocationFrame(frame: Frame): Frame {
  const id=frame.parentCallId;
  if(!id||frame.task.isInvocationActive(id))return frame;
  // A new task may await before entering its loaded program. Its old external
  // causal link expires independently; its own authority and signal stay intact.
  if(frame.task.isExternalTraceParent(id))return frame.task.activeTraceParent(id)?frame:{...frame,parentCallId:undefined};
  throw new NatlangContextError('The invocation that owns this callback has finished; start a new runtime task.');
}
const frameClosed = (frame: Frame) => frame.task.isClosed;

export { recordingServices } from '../native/effects.js';
