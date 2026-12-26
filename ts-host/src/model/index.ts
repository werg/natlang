export { fetchModel, openAICompatibleModelTurn } from './openai-compatible.js';
export { autoModelTurn } from './auto.js';
export type { AutoModelTurnOptions, AutoModelDriver } from './auto.js';
export { DEFAULT_PROVIDER_MODELS, defaultProviderModel, detectHostedApiKey, recommendedProviderModel } from './provider-recommendations.js';
export type { DetectedHostedProvider, ProviderRecommendation } from './provider-recommendations.js';
export { chatCompletionModelTurn, httpChatTransport, assembleChatCompletion, modelTools, requestLimit, limitedTransport } from './chat-completion.js';
export type { ChatTransport, ChatCompletionOptions, ChatTurnStats, HttpChatOptions, RequestLimit } from './chat-completion.js';
export type { OpenAICompatibleOptions, OpenAICompatibleExchange } from './openai-compatible.js';
export { createManagedModelSession, createResolvedModelSession, localModelPrerequisites, managedModelSha256, ensureStockModel, stockModelPath,
  DEFAULT_LOCAL_MODEL, STOCK_MODELS, stockModel } from './local-server.js';
export type { LocalModelRelease } from './local-server.js';
export { loadModelConfiguration, resolveModelChoice } from './config.js';
export type { ManagedModelSession, ManagedModelStatus, ManagedModelRuntimeOptions } from './local-server.js';
export type { ModelProfile, ChunkyProfileSettings, ResolvedModelChoice, LoadedModelConfiguration, ModelSelectionOverrides } from './config.js';
export { LLAMA_RUNTIME_RELEASE, defaultNatlangRuntimeDirectory, discoverLlamaRuntime,
  inspectLlamaServer, installManagedLlamaRuntime, buildForkLlamaRuntime, isCompatibleLlamaVersion,
  describeLlamaRuntime } from './llama-runtime.js';
export type { LlamaRuntimeArtifact, LlamaRuntimeRelease, LlamaServerInspection,
  LlamaRuntimeDiscovery } from './llama-runtime.js';

export { executorIdentityForChoice } from './config.js';
export { createScheduler, schedulerForSettings, prefixKey } from './scheduler.js';
export type { Scheduler, SchedulerOptions, BatchingMode, BackendCapabilities, ScheduleInfo, OccupancySummary } from './scheduler.js';
export { wrapDriver, remoteDriver } from '../runtime/driver.js';
export type { DriverCall } from '../runtime/driver.js';
export { sessionDriver } from './driver.js';
export { coalescingScorer, concurrentScoreMany, explicitBatchScoreMany, postExplicitBatch, ScoreEndpointMissing } from './scoring.js';
export { planServerSlots } from '../llama/slots.js';
export type { SlotPlan } from '../llama/slots.js';
export { localSlotPlan } from './local-server.js';
export type { BatchingSettings } from './config.js';
export type { ChatRequestMeta } from './chat-completion.js';
export { neuraleseServerModelTurn, HttpNeuraleseStore, restoreNativeArtifacts, withRestoredNativeArtifacts } from './neuralese-server.js';
export { neuraleseServerInfo, checkNeuraleseReader, requireNativeReaderIdentity } from './neuralese-info.js';
export type { NeuraleseServerInfo } from './neuralese-info.js';
export type { NeuraleseServerOptions } from './neuralese-server.js';
export { toPiContext, piToolChoiceOptions, piDeltaTranslator, piAssistantContent, piAssistantToTurn, emptyPiUsage } from './pi-translation.js';
export type { PiContext, PiMessage, PiTool, PiContentBlock, PiTextBlock, PiThinkingBlock, PiToolCallBlock, PiUsage, PiAssistantMessage,
  PiStreamEvent, PiJsonValue, PiJsonObject } from './pi-translation.js';
export { ChunkySessionClient, ChunkyClientError, normalizeChunkyEndpoint, formatSubagentTraceForMegachunk } from './chunky-client.js';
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
} from './chunky-client.js';
export { ChunkyMegachunkBridge, createChunkyMegachunkBridgeFromEnv } from './chunky-megachunk-bridge.js';
export type {
  ChunkyKbStartContext,
  ChunkyInvocationEndMeta,
  ChunkyMegachunkBridgeOptions,
  ChunkyMegachunkBridgeEnvOverrides,
} from './chunky-megachunk-bridge.js';
export { createChunkyDriver } from './chunky-driver.js';
export type { ChunkyDriverOptions, ChunkyModelDriver } from './chunky-driver.js';
