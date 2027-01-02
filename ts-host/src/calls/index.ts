/** Call records, compilations and their runtime support (plans/TRACE_SPECIALIZATION.md). Platform-neutral part. */
export * from '../native/call-records.js';
export { snapshot, inputFeatures, tokens, VALUE_CLASSES } from './snapshot.js';
export { normalizeProgram, approachHash, inputLeaves } from './normalize.js';
export { CallCapture, definitionKey, interfaceHash, excluded, type CallStoreLike } from './recorder.js';
export { CompilationCache, specializerOutput, caseHashes, caseServices, caseSources, loadCases, type LoadedCase, type LoadedCompilation } from './compilations.js';
export { Deopt, isDeopt, admit, handoffNote } from './dispatch.js';
export { hostCaptures, type HostCapture, type CaptureSource } from '../exact-capture/host-capture.js';
export { TierEngine, TierLedger, ModelTier, SpecializedTier, CrispTier, ImplementationTier, NeuraleseTier, ladderOf, runTiered, type Tier, type TierInput,
  type TierSettings, type TierAttempt, type TierEvent, type CrispImplementation, type SpecializerOutput, type NeuraleseTierConfig } from './tiers.js';
export {
  PerCallPackageAdapterRouter,
  wrapDriverWithPackageMoERouting,
  buildSoftPromptBank,
  mergeSoftPromptBanks,
  parseDomainPackageAdapterConfig,
  inferPackageAndSiteFromRequest,
  type PackageAdapterEntry,
  type PackageMoERoute,
  type PackageMoERoutingStats,
  type ResolvedPackageRoute,
  type SoftPromptConfig,
  type SoftPromptPieceSpec,
  type MoERoutedDriver,
} from './moe-routing.js';
export {
  DEFAULT_COMPACTION_MAX_CHARS,
  ensureNeuraleseCompactionCapture,
  windowOversizedText,
  compactOversizedValue,
  wrapDriverWithLearnedCompaction,
  type CompactionMode,
  type CompactedValueResult,
  type LearnedCompactionDriver,
  type LearnedCompactionStats,
  type OffloadedOutputStore,
} from './compaction.js';
export * from './evidence.js';
