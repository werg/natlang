/** Platform-neutral natlang runtime API. A runtime runs on the `Platform` it is created with (runtime/platform.ts). */
import * as lowered from './lowered.js';
export { createNatlangRuntime, NatlangRuntime, NatlangTask, NatlangPlatformUnavailableError, recordingServices, resolveFrame, decisionModelConfig } from './runtime.js';
export { realmPlatform } from './platform.js';
export type { Platform } from './platform.js';
export { RealmEnvironment, constructorRealm } from '../native/realm.js';
export type { Realm, RealmEnvironmentOptions, EvalImports } from '../native/realm.js';
export { ModuleUnavailableError } from './modules.js';
export type { ModelDriver, ModelConfig, DecisionModel, NatlangRuntimeOptions, NatlangLimits, TaskOptions, TraceSink, Decision,
  InvocationTrace, LiveEvent, LiveSink, Services, SpecializationMode } from './runtime.js';
export { modelTurnsSoFar } from '../native/agent.js';
export { NatlangContextError, NatlangRecursionError, SlotContextStore, currentFrame } from './context.js';
export type { ContextStore, Frame } from './context.js';
export { NatlangCallError, RefinementCallError, invokeDefinition, callFailureReason, isModelOutcomeFailure } from './kernel.js';
export type { NatlangFailureReason } from './kernel.js';
export { RefinementError, RefinementChecker, MemoryVerdictCache, decisionJudge, parseRefinementSettings } from '../native/refinement.js';
export type { RefinementSettings, RefinementJudge, VerdictCache, RefinementVerdict, RefinementCode } from '../native/refinement.js';
export { refinements } from '../native/types.js';
export type { CallableDefinition, CaptureCell } from './kernel.js';
export { isNatlangCallable, namedCallable, callableTree, defineNatlang, invokeAt } from './callable.js';
export type { Representation, GenericResult } from '../native/representation.js';
export { Iteration, IterationDivergedError, IterationStepError, IterationLimitError, MemoryIterationStatistics,
  defaultProgressJudge } from './iterate.js';
export type { IterationStatisticsStore, SiteStatistics, ProgressJudgeFunction, StepRecord } from './iterate.js';
export { nl, iterateOn, refine, assume, untrusted, decide } from './surface.js';
export { builtin, builtinDefinition, builtinRecords } from './builtin.js';
export { builtinNames } from '../builtin/index.js';
export { pluggable, pluggableMode } from './pluggable.js';
export { canonicalValue } from '../native/refinement.js';
export { promotionPolicy, reviewPromotions, sanitizeDecision, type PolicyFunction, type ReviewedSubject } from './promotion.js';
export type { PluggableMode, PluggableSetting, LegacyPluggableMode, PluggableImplementations, PluggableOptions } from './pluggable.js';
export type { Is, Untrusted, NatlangFunction, NatlangGenericFunction, NlResult, IterationEvent, IterationTrajectory, ProgressVerdict } from './surface.js';
/** Support functions targeted by compiled modules. Not an application API. */
export const __natlang = lowered;

export { Context, ContextError, contextInterface, live, nzExports, rebind, save, softFunction, softFunctionOf } from './contexts.js';
export { loadNz, loadNzSync, saveNz, decodeNz, encodeNz, NzFileError } from '../native/nz-file.js';
export type { LoadedNz, NzHeader } from '../native/nz-file.js';
export { importedNativeArtifacts } from './lowered.js';

export { FolderIteration } from './folder-iteration.js';
export type { FolderIterationResult } from './folder-iteration.js';

export { Folder, FolderHandle, FileHandle, FolderSnapshot } from '../native/scoped-fs.js';
export { NatlangImage, imageFromBytes, isImageValue, asImageValue, ImageRegistry, supportsImages,
  type ImageValue, type PortableImageShape, type ImageUrlContentPart, type SniffedImageHeader } from '../native/image.js';
export { SelectedEventQueue, foldSelectedEvents, mapSelectedEvents } from './selected-events.js';
export type { SelectedEvent, EventReceipt, EventQueueSnapshot } from './selected-events.js';
export {
  CompiledSiteCache,
  DURABLE_SUPPORT_SCHEMA_VERSION,
  MemoryDurableJitSupportStore,
  SiteSupportTraceBuffer,
  buildJitCallContextQuery,
  buildJitSupportTraceSummary,
  createHttpJitCompiler,
  createHttpJitConfig,
  createHttpSupportRecorder,
  isValidDurableSupportRecord,
  parseCompileSiteEnv,
  parseDurableSupportStoreEnv,
  recordDelayedOutcome,
  recordDomainRuleRevision,
  recordVerifiedJitSupport,
  resolveDurableSupportStore,
  resolveHttpJitConfigFromEnv,
  resolveJitContextFlags,
  selectActiveVerifiedSupportRecords,
} from './jit.js';
export type {
  CompileSiteEnvConfig,
  DelayedOutcomeInput,
  DomainRuleRevisionInput,
  DurableJitSupportStore,
  DurableSupportQuery,
  DurableSupportRecord,
  EvidenceSource,
  HttpJitCompilerOptions,
  HttpJitConfigOptions,
  JitCallContextInput,
  JitCompilerConfig,
  JitSupportTraceInput,
  PendingCallTraceRecord,
  RecordRemoteSupportResult,
  RecordVerifiedSupportOptions,
  SupportTracePolicy,
  VerificationOutcome,
} from './jit.js';
export { isDecisionHeadOptedOut, parseDecisionHeadPolicy, probeDecisionHeadEndpoint, resolveDecisionHeadFromEnv } from './decision-head.js';
export type { ResolveDecisionHeadOptions, ResolvedDecisionHead } from './decision-head.js';
export type {
  ChunkyChildCompleteContext,
  ChunkyEncodedMegachunk,
  ChunkyEncodedMegachunkMeta,
  ChunkyInvocationParam,
  ChunkyInvocationStartContext,
  ChunkyMegachunkHook,
  ChunkyMegachunkTelemetry,
} from './chunky-hook.js';
export { selectReference, bindRoles, bindQuotation, evidenceAt, type ReferenceResult } from './references.js';
export {
  askBatch,
  compressOutput,
  createPortCaptureAdapter,
  ensureNativeCompactionCapture,
  splitTextIntoChunks,
  supportsNativeCompaction,
  DEFAULT_COMPRESS_CHUNK_CHARS,
  DEFAULT_CONTEXT_HELPER_CONCURRENCY,
} from './context-helpers.js';
export type {
  AskBatchCallTelemetry,
  AskBatchOptions,
  CompressOutputCallTelemetry,
  CompressOutputHandleObject,
  CompressOutputMode,
  CompressOutputOptions,
  ContextHelperRepresentation,
} from './context-helpers.js';
