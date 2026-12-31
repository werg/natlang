/** @natlang/node: natural-language functions in TypeScript applications on Node. */
export * from './platform/node.js';
/** The standard library, also importable as `@natlang/node/std`; loading it registers it for in-memory programs. */
export * as std from './std/index.js';
export { builtin } from './runtime/builtin.js';
export { vllmLoad, waitForExecutorIdle } from './runtime/executor-load.js';
export type { ExecutorIdleWait } from './runtime/executor-load.js';
export { compileProject, formatDiagnostics, natlangDeclaration, NEUTRAL_RUNTIME_SPECIFIER } from './compiler/project.js';
export { buildProject, checkProject, nodeProjectFiles } from './compiler/node-project.js';
export type { BuildOptions, BuildResult, DefinitionManifest, ProjectFiles } from './compiler/project.js';
export { analyzeInlineLambdas } from './compiler/inline.js';
export type { InlineLambdaPlan, NatlangDiagnostic, CapturePlan } from './compiler/inline.js';
export { loadNamedFunction, loadCallableFolder, NatlangSourceError } from './runtime/loader.js';
export type { ItemRecord, NatlangRecord, ModuleRecord, NamespaceRecord } from './runtime/loader.js';
export { EventLoop, EventQueue, KeyedEventLoop } from './app/event-loop.js';
export { newPlaygroundProject, editPlaygroundProject, validatePlaygroundProject, assertPlaygroundProject,
  validProjectPath, runPlaygroundProject, projectSignature, traceFrame, admitPlaygroundRun } from './app/playground.js';
export type { PlaygroundProject, PlaygroundRun, PlaygroundDiagnostic, TraceFrame } from './app/playground.js';
export type { AppEvent, Transition, Commit, Failure, StepContext, EventLoopOptions, KeyedEventLoopOptions, WakeEvent } from './app/event-loop.js';
export { TerminalSessionStore, renderTerminalView, runTerminalShell } from './terminal/index.js';
export type { TerminalCheckpoint, TerminalBlock, TerminalView, TerminalRenderOptions, TerminalShellOptions } from './terminal/index.js';
export { Folder, FolderSnapshot, FolderHandle, FileHandle, EntryHandle, FolderTransaction, FolderBusyError, FolderConflictError, FolderScopeError } from './native/scoped-fs.js';
export type { FolderSource, FolderAccess, FileContents, EntryStat, SearchMatch, Change, ChangeSet, ChangeKind, EntryKind } from './native/scoped-fs.js';
export { folderFromData, folderToData } from './native/data-layout.js';
export type { FolderDataLayout, FolderDataResult } from './native/data-layout.js';
export { FolderFs, checkBashPolicy } from './native/folder-shell.js';
export type { FolderBashResult, FolderBashOptions } from './native/folder-shell.js';
export type { PythonHost, PythonResult } from './native/folder-python.js';
export { openFolder, openArchiveFile, saveFolder } from './native/node-files.js';
export { openArchive } from './native/archive.js';
export type { ArchiveFormat } from './native/archive.js';
export type { SavedChange } from './native/node-files.js';
export { DesktopBindings } from './desktop.js';
export type { JobState } from './desktop.js';
export { WorkspaceModules, findPackageWorkspace } from './platform/workspace-modules.js';
export { TypeEnv, TypeSyntaxError, parseType, formatType, fitsType } from './native/types.js';
export { ONCE_EFFECTS } from './native/effects.js';
export { natlangVitePlugin, natlangEsbuildPlugin } from './compiler/plugins.js';
export type { NatlangVitePluginOptions, NatlangEsbuildPluginOptions, NatlangEsbuildPlugin, EsbuildPluginBuildLike } from './compiler/plugins.js';
export type { Type as NatlangType } from './native/types.js';
export type { ModelTurn, ModelTurnRequest, ModelTurnDelta, ModelTurnOptions, ModelContentPart, DecisionRequest, DecisionScores, DecisionScorer, DecisionWork } from './protocol/model.js';
export { neuraleseServerModelTurn, HttpNeuraleseStore, restoreNativeArtifacts, withRestoredNativeArtifacts, OWNER_HEADER } from './model/neuralese-server.js';
export type { NeuraleseServerOptions } from './model/neuralese-server.js';
export { neuraleseServerInfo, checkNeuraleseReader, type NeuraleseServerInfo } from './model/neuralese-info.js';
export { supportsNeuralese, NeuraleseUnsupportedError, textToParts, hasNeuraleseSentinel, nativeStateConsumerFromInfo,
  type NativeStateConsumer } from './native/neuralese.js';
export { NeuraleseHandleTable, isNeuraleseHandleToken, dehydrateHandles, rehydrateHandles } from './native/neuralese-handles.js';
export { NatlangImage, imageFromBytes, isImageValue, asImageValue, ImageRegistry, defaultImageRegistry,
  imageSentinel, hasImageSentinel, imageSentinelIds, soleImageSentinel, imageDisplayText,
  inlineImagesEnabled, rawImageDisplayEnabled, sniffImageHeader, supportsImages, isImageUrlPart,
  IMAGE_SENTINEL_OPEN, IMAGE_SENTINEL_CLOSE, IMAGE_SENTINEL_DISPLAY_CHARS,
  type ImageValue, type PortableImageShape, type ImageUrlContentPart, type SniffedImageHeader } from './native/image.js';
export { fetchModel, openAICompatibleModelTurn, autoModelTurn, DEFAULT_PROVIDER_MODELS, defaultProviderModel, detectHostedApiKey,
  chatCompletionModelTurn, httpChatTransport, assembleChatCompletion,
  modelTools, requestLimit, limitedTransport, createManagedModelSession, createResolvedModelSession, loadModelConfiguration,
  resolveModelChoice, localModelPrerequisites,
  DEFAULT_LOCAL_MODEL, LLAMA_RUNTIME_RELEASE, defaultNatlangRuntimeDirectory,
  discoverLlamaRuntime, inspectLlamaServer, installManagedLlamaRuntime,
  isCompatibleLlamaVersion, describeLlamaRuntime } from './model/index.js';
export type { OpenAICompatibleOptions, OpenAICompatibleExchange, AutoModelTurnOptions, AutoModelDriver, DetectedHostedProvider,
  ChatTransport, ChatCompletionOptions, ChatTurnStats,
  HttpChatOptions, RequestLimit, ManagedModelSession,
  ManagedModelStatus, ManagedModelRuntimeOptions, ModelProfile, ChunkyProfileSettings, ResolvedModelChoice,
  LoadedModelConfiguration, ModelSelectionOverrides, LlamaRuntimeArtifact, LlamaRuntimeRelease,
  LlamaServerInspection, LlamaRuntimeDiscovery } from './model/index.js';
export * from './package/index.js';
export { compileVirtualProjectProduct, instantiateVirtualProjectProduct, virtualProjectFiles, virtualSourceFiles } from './runtime/virtual-project.js';
export type { VirtualProject, VirtualProjectProduct, VirtualProjectProductOptions, CompiledProject } from './runtime/virtual-project.js';

export * from './adaptation/index.js';
export { loadProgramWeights, programWeightsPath, type LoadProgramWeightsOptions } from './adaptation/weights/program-weights.js';
// A runtime configured like `natlang run`: profile, tuned release on its own checkpoint, managed servers, escalation.
export { natlangRuntime, selectModel, bindTunedModel, configuredDecisionModel, type NatlangRuntimeConfiguration,
  type ConfiguredNatlangRuntime } from './configured-runtime.js';
export { sessionDriver } from './model/driver.js';
export { codexCliTransport, type CodexCliOptions } from './model/codex-cli.js';
export { systemOneDecisionScorer, type SystemOneDecisionOptions } from './model/system-one.js';
export { storeRelease, readRelease, readActive, activateRelease, rollbackRelease, currentManifest, currentRelease, tuneStatus, activeWeights,
  tuneDirectory, tuneJobLock, ACTIVE_SCHEMA, type ActiveRecord, type TuneStatus } from './adaptation/weights/release.js';

export * from './skills/index.js';
export {
  directorySkillSource,
  loadExternalSkillFiles,
  loadShippedAuthoringSkillFiles,
  resolveShippedSkillsRoot,
  SHIPPED_AUTHORING_SKILLS,
  withBoundSkillFiles,
} from './skills/node.js';

export type { FolderProposal } from './native/scoped-fs.js';

export * from './improvement/index.js';
export { learningService, isLearningService, createLearning, objectives, stopGradient, withNativeAdapters, withNativeStates, withSystemPrompts, Loss, LearningError, LAW_NAMES, type LawName } from './neuralese/learning.js';
export { nativeGraphGradient, nativeRecordedGraphGradient, nativeOptimizerStep, nativeStateOptimizerStep, nativeAdapterCreate, nativeAdapterOptimizerStep, type NativeGraphRow, type NativeGradientTarget,
  type NativePolicyObjectiveBinding, type NativeOptimizerSpec } from './neuralese/native-learning-client.js';
export { promptPieces, renderSystemPrompt, renderPromptMessages, type PromptRendering, systemPromptBank, softenText, softenMessages, findPieces, SYSTEM_PROMPT_TYPE, type PromptPiece, type SystemPromptBank } from './native/system-prompts.js';
export { serverViewer, VIEW_TYPE, type Viewer, type ViewSite, type NativeViewTurn } from './neuralese/view.js';
export type { LearningService, Gradient, Optimizer, OptimizerState, Trajectory } from './neuralese/learning.js';
export { nativeAdapterRef, isNativeAdapterRef, type NativeAdapterRef } from './native/neuralese.js';
export { nativeTensorRef, isNativeTensorRef, type NativeTensorRef, type NativeTensorRefKind } from './native/neuralese.js';
export { COMBINATORS, createNeuraleseLibrary } from './neuralese/combinators.js';
export { buildStandardLibrary, loadStandardLibrary } from './neuralese-files.js';
export { initBodyInContext, captureCallRequest, type TextInitResult } from './neuralese/text-init.js';
export { FileNeuraleseStore, type FileNeuraleseStoreOptions } from './neuralese/node-block-store.js';
export { MemoryNeuraleseStore } from './native/neuralese-store.js';
export type { NeuraleseStore, NeuraleseBlockMeta, NativeStateArtifact, NativeStateMetadata, NativeStateTensor, NativeTensorArtifact, NativeTensorArtifactMetadata, NativeTensorValue } from './native/neuralese-store.js';
export type { StandardLibrary, CombinatorName } from './neuralese/combinators.js';
export { replayRecordSink, REPLAY_RECORD_SCHEMA } from './neuralese/replay-records.js';
export type { ReplayRecordSink, ReplaySession } from './neuralese/replay-records.js';
export * as gepa from './gepa/index.js';

export { nativeStateWritePort, nativeStateRuntimeOptions, nativeTextOperation, type NativeClientOptions, type NativeSourceCapture, type NativeTextResult } from './model/native-state-client.js';
export { archiveNativeTensorArtifact, restoreNativeTensorArtifacts } from './neuralese/native-tensor-client.js';
export { rewriteTypeModuleSpecifiers } from './compiler/type-module-links.js';
export { packageExportTarget } from './runtime/loader.js';

export {sourceTypeContextMatches} from './runtime/source-type-context.js';
export type {SourceTypeContext} from './runtime/source-type-context.js';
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
} from './runtime/jit.js';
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
} from './runtime/jit.js';
export { isDecisionHeadOptedOut, parseDecisionHeadPolicy, probeDecisionHeadEndpoint, resolveDecisionHeadFromEnv } from './runtime/decision-head.js';
export type { ResolveDecisionHeadOptions, ResolvedDecisionHead } from './runtime/decision-head.js';
export {
  ChunkySessionClient,
  ChunkyClientError,
  normalizeChunkyEndpoint,
  formatSubagentTraceForMegachunk,
  ChunkyMegachunkBridge,
  createChunkyMegachunkBridgeFromEnv,
  createChunkyDriver,
} from './model/index.js';
export type {
  ChunkyClientOptions,
  ChunkyFetch,
  ChunkyHealthResponse,
  ChunkyCreateSessionOptions,
  ChunkyCreateSessionResponse,
  ChunkyForkSessionOptions,
  ChunkyForkSessionResponse,
  ChunkyDeleteSessionResponse,
  EncodedMegachunk,
  PrefillMegachunkCommonOptions,
  PrefillMegachunkTraceRequest,
  PrefillMegachunkEncodedRequest,
  PrefillMegachunkRequest,
  PrefillMegachunkResponse,
  ChunkyToolResponseItem,
  ChunkyGenerateRequest,
  ChunkyGenerateResponse,
  ChunkyKbTelemetry,
  ChunkyKbQueryRequest,
  ChunkyKbQueryHit,
  ChunkyKbQueryResponse,
  ChunkyKbPromoteRequest,
  ChunkyKbPromoteResponse,
  ChunkyKbCalibrateRequest,
  ChunkyKbCalibrateResponse,
  ChunkyScoreOptionsRequest,
  ChunkyScoreOptionsResponse,
  ChunkyKbDocumentInput,
  ChunkyKbAttachOptions,
  ChunkyKbAttachResponse,
  ChunkyAdaptLocalRequest,
  ChunkyAdaptLocalResponse,
  SubagentTraceToolCall,
  SubagentTraceTurn,
  SubagentTraceInput,
  FormatSubagentTraceOptions,
  ChunkyKbStartContext,
  ChunkyInvocationEndMeta,
  ChunkyMegachunkBridgeOptions,
  ChunkyMegachunkBridgeEnvOverrides,
  ChunkyDriverOptions,
  ChunkyModelDriver,
} from './model/index.js';
export { interfaceMethods } from './native/external.js';
export {
  PROJECT_KB_RELATIVE_PATH,
  PROJECT_KB_SCHEMA,
  ProjectKbStore,
  entryMatchesSite,
  loadProjectKb,
  loadProjectKbFromFiles,
  openProjectKb,
  projectKbPath,
  retrieveFromProjectKbEntries,
  retrieveFromProjectKbEntriesAsync,
} from './memory/project-kb.js';
export {
  DEFAULT_LATTICE_KB_URL,
  LATTICE_STATE_RELATIVE_PATH,
  LatticeKbSidecarClient,
  createLatticeKbClient,
  isLatticeKbConfiguredOrMaybeLive,
  latticeStatePath,
  mergeArenaLattices,
  resetLatticeKbProbeCache,
  resolveActiveLatticeKbClient,
  resolveLatticeKbConfig,
} from './memory/lattice-sidecar-client.js';
export type {
  ArenaLatticeMergeReport,
  LatticeKbConfig,
  LatticeKbEntryPayload,
  LatticeKbHealthResult,
  LatticeKbHit,
  LatticeKbLoadResult,
  LatticeKbMergeRequest,
  LatticeKbMergeResult,
  LatticeKbQueryRequest,
  LatticeKbQueryResult,
  LatticeKbSaveResult,
  LatticeKbStatsResult,
  LatticeKbTelemetry,
  LatticeKbWriteRequest,
  LatticeKbWriteResult,
  LatticeMergeDiagnostics,
  LatticeMergeMode,
} from './memory/lattice-sidecar-client.js';
export type {
  GraduateSkillOptions,
  GraduateSkillResult,
  ProjectKbCurateRequest,
  ProjectKbCurateResult,
  ProjectKbEntry,
  ProjectKbFile,
  ProjectKbHistorySnapshot,
  ProjectKbKind,
  ProjectKbRetrieveOptions,
} from './memory/project-kb.js';
export {
  DEFAULT_UNIFIED_JIT_SUPPORT_RELATIVE_PATH,
  UnifiedMemoryFacade,
  openUnifiedMemory,
} from './memory/unified-store.js';
export type {
  MirrorLessonInput,
  MirrorLessonOptions,
  UnifiedCompactOptions,
  UnifiedCompactResult,
  UnifiedCurateRequest,
  UnifiedCurateResult,
  UnifiedGraduateOptions,
  UnifiedGraduateResult,
  UnifiedMemoryOptions,
  UnifiedMergeOptions,
  UnifiedMergeResult,
  UnifiedPruneCapabilitiesOptions,
  UnifiedRecordOutcomesOptions,
  UnifiedRecordOutcomesResult,
  UnifiedRetireLessonOptions,
  UnifiedRetireLessonResult,
  UnifiedRetrieveOptions,
  UnifiedRetrieveResult,
  UnifiedRollbackResult,
} from './memory/unified-store.js';
export {
  CRISP_FAST_PATH_SCHEMA,
  buildExperienceKbSource,
  clearProjectCompiledArtifacts,
  inspectProjectCompiledArtifacts,
  instantiateCrispFastPathSource,
  loadCompiledArtifactsFromFiles,
  loadProjectCompiledArtifacts,
} from './runtime/compiled-artifacts.js';
export type {
  CompiledCrispManifest,
  ExperienceKbContextFilter,
  LoadedProjectCompiledArtifacts,
  ProjectCompiledInspection,
} from './runtime/compiled-artifacts.js';
export {
  MilestoneCollector,
  activeMilestoneCollector,
  milestone,
  withMilestoneCollector,
} from './runtime/milestones.js';
export type { MilestoneEvent, MilestoneOptions, MilestoneStatus } from './runtime/milestones.js';
export {
  CAPABILITY_GRAPH_RELATIVE_PATH,
  CAPABILITY_GRAPH_SCHEMA,
  capabilityGraphPath,
  createEmptyCapabilityGraph,
  discoverDomainPackages,
  loadCapabilityGraph,
  matchDomainPackages,
  mountDomainPackages,
  rankWeakCapabilities,
  recordCapabilityObservation,
  saveCapabilityGraph,
} from './package/domain-packages.js';
export type {
  CapabilityContract,
  CapabilityGraph,
  CapabilityObservation,
  DiscoveredDomainPackage,
  MountDomainPackagesOptions,
  MountedDomainBundle,
  MountedPackageConflict,
  PackageMatchCue,
  PackageMatchResult,
  WeakCapabilitySummary,
} from './package/domain-packages.js';
export {
  DEFAULT_SECURITY_POLICY,
  DockerSandboxEnvironment,
  EnvironmentSecurityError,
  GitWorktreeEnvironment,
  assertEffectAllowed,
  assertWritablePath,
  checkCommandPolicy,
  mergeSecurityPolicy,
  resolveWorkspacePath,
} from './environments/index.js';
export type {
  DockerSandboxEnvironmentOptions,
  EffectClass,
  EnvironmentNatlangService,
  EnvironmentObservation,
  EnvironmentVerifierResult,
  ExecOptions,
  GitWorktreeEnvironmentOptions,
  ResettableEnvironment,
  SecurityPolicy,
} from './environments/index.js';
export {
  RUBRIC_SCHEMA,
  evaluateRubric,
  rankRolloutsOrdinal,
  stressTestRubric,
} from './rubric/index.js';
export type {
  CriterionResult,
  CriterionVerdict,
  OrdinalRolloutRank,
  RubricCriterion,
  RubricEvaluation,
  RubricSpec,
  RubricStressTestFixtures,
  RubricStressTestReport,
  RubricSubject,
} from './rubric/index.js';
export {
  AUDIT_SPEC_CONTRACT_NL_SOURCE,
  FourChannelExporter,
  RESOLVE_BORDERLINE_CONSENSUS_NL_SOURCE,
  SimulatedEnterpriseToolHost,
  assertPathOutsideWorkspace,
  auditSpecContract,
  collectCandidateArtifacts,
  consolidateDomainWorkspace,
  createNatlangDomainArchitect,
  createNatlangDomainConsolidator,
  createNatlangDomainExecutor,
  createSimulatedEnterpriseToolHost,
  createTaskEnvironment,
  formatCriticFeedbackForRepair,
  loadExclusionIds,
  loadMountedDomainProcedures,
  normalizeSimulatedServicesConfig,
  normalizeVerifierCommand,
  preflightDomainTask,
  reconcileBorderlineConsensus,
  resolveBorderlineLabel,
  resolveSpecCriticEnabled,
  resolveTaskEligibility,
  runAdversarialSpecCritic,
  runArchitecturalConsolidation,
  runLivingEvolutionStep,
  selectBestCandidateWithCritic,
} from './evolution/index.js';
export type {
  AdaptationEpisodeRecord,
  ArchitecturalConsolidationReport,
  ArchitectInterventionResult,
  ArchitectTrajectoryRecord,
  AuditLogEntry,
  AuditLogFilter,
  BorderlineConsensusOptions,
  BorderlineConsensusResult,
  CandidateForSelection,
  CandidateSelectionEvaluation,
  CandidateSelectionResult,
  CollectCandidateArtifactsInput,
  CollectedCandidateArtifacts,
  ConsensusItemInput,
  ConsensusResolvedItem,
  ConsolidationReport,
  DomainArchitectFn,
  DomainConsolidatorFn,
  DomainConsolidatorResult,
  DomainExecutorFn,
  DomainTaskSpec,
  EvolutionSelectionStrategy,
  EvolutionSplit,
  EvolutionStepResult,
  ExecutorRunOutput,
  ExecutorTrajectoryRecord,
  QuickSanityCheckContext,
  FourChannelExporterOptions,
  KbCurationEpisodeRecord,
  ListOptions,
  ModelRunnerConfig,
  PreflightTaskResult,
  QueryCriteria,
  RunAdversarialSpecCriticInput,
  RunProvenance,
  SeparatedLearningCosts,
  SimulatedEndpointContext,
  SimulatedEndpointSpec,
  SimulatedServiceClient,
  SimulatedServiceKind,
  SimulatedServiceSpec,
  SimulatedServicesConfig,
  SimulatedServicesInput,
  SimulatedToolsHostOptions,
  SpecCriticOptions,
  SpecCriticRunResult,
  SpecCriticVerdict,
  SpecViolation,
  TaskEligibility,
  TaskEligibilityResult,
  UpdateOptions,
} from './evolution/index.js';
