import * as wllamaRuntime from '@wllama/wllama/esm/index.js';
import type { DecisionRequest, DecisionScorer, DecisionScores, ModelTurn, ModelTurnRequest } from '../protocol/model.js';
import { chatCompletionModelTurn, modelTools, type ChatTransport, type ChatTurnStats } from '../model/chat-completion.js';
import { probeBrowserGpu, type BrowserGpuCapability } from './gpu.js';
import { perRequestLora } from '../model/lora-scales.js';
import { nativeStateMessages } from '../model/openai-compatible.js';
import { coalescingScorer } from '../model/scoring.js';
import { batchScoreItem, scoreAll, scoresFromBatchResult, type BatchScoreResult } from '../model/decision-scoring.js';
import { autoFramedScores, decisionReplySetting, type DecisionReplySetting } from '../native/decision-frame.js';
import { archiveNeuraleseReplyArtifacts, requestNativeStateIds, restoreNativeStates,
  type NativeStateEngineStore } from '../model/neuralese-server.js';
import { decodeNativeState, encodeNativeStateWire, nativeStateBlockMeta, type NativeArtifactSource,
  type NativeStateArtifact, type NeuraleseBlockMeta, type NeuralesePort, type NeuraleseStore } from '../native/neuralese-store.js';
import { hexDigest } from '../native/hash.js';
import { inlineImagesEnabled } from '../native/image.js';
import type { NeuraleseRuntimeOptions } from '../native/neuralese.js';
import type { CapturedCall, NativeCapture } from '../native/operator-frames.js';
import { opfsWarmStateStore, pageWarmOpenings, warmTag, type PageWarmOpening, type WarmSlotEngine, type WarmStateStore } from './warm-openings.js';
import { BROWSER_MODEL_RELEASE } from '../model-default.js';

type ModelMessage = { role: 'system' | 'user' | 'assistant' | 'tool'; content?: string | unknown[] | null;
  tool_calls?: unknown[]; tool_call_id?: string };
type LoadParams = { n_ctx: number; n_parallel: number; n_gpu_layers?: number; n_threads?: number; jinja: boolean;
  reasoning: boolean; chat_template?: string; swa_full?: boolean; default_template_kwargs?: Record<string, unknown>;
  lora_adapters?: { blob: Blob; scale: number }[]; lora_init_without_apply?: boolean; lora_per_sequence?: boolean;
  shared_basis_adapters?: { path?: string; blob?: Blob }[];
  position_memory?: { path?: string; blob?: Blob; scope?: string; top_k?: number; threshold?: number };
  mmproj?: { path?: string; blob?: Blob };
  visual_lora?: { path?: string; blob?: Blob };
  native_states?: { blob: Blob }[];
  progressCallback?: (progress: { loaded: number; total: number }) => void;
  signal?: AbortSignal };

/** Multimodal vision projector GGUF (`mmproj.gguf`) loaded with a browser model (`wllama` `mmproj`). */
export type BrowserMmprojOptions = {
  readonly path?: string;
  readonly blob?: Blob;
};

/** Visual-presence-gated LoRA GGUF loaded with a browser model (`wllama` `visual_lora`). */
export type BrowserVisualLoraOptions = {
  readonly path?: string;
  readonly blob?: Blob;
};

/** Shared-Basis LoRA basis GGUF/safetensors adapter loaded with a browser model (`wllama` `shared_basis_adapters`). */
export type BrowserSharedBasisAdapter = {
  readonly id?: string;
  readonly blob?: Blob;
  readonly path?: string;
};

/** Position-Memory GGUF artifact bundle loaded with a browser model (`wllama` `position_memory`). */
export type BrowserPositionMemoryOptions = {
  readonly blob?: Blob;
  readonly path?: string;
  readonly scope?: string;
  readonly topK?: number;
  readonly top_k?: number;
  readonly threshold?: number;
};
/** Result shape returned by vendored wllama's `writeTextNativeState` / `captureNativeState` (`wllama@ce017b62c+`). */
export type BrowserProducedNativeStateResult = {
  id: string;
  state: Uint8Array;
  meta?: Record<string, unknown>;
  source_text?: string;
  source_text_sha256?: string;
  source_capture?: Record<string, unknown>;
};

/** The subset needed by natlang; applications may inject a preloaded Wllama instance. */
export type BrowserInferenceEngine = {
  isSupportWebGPU(): boolean;
  setCompat(compat: { wasm: string; worker: string }, mode?: 'safari' | 'firefox_safari'): void;
  isModelLoaded(): boolean;
  loadModelFromHF(model: { repo: string; file?: string; quant?: string }, params: LoadParams): Promise<void>;
  loadModelFromUrl(url: string, params: LoadParams): Promise<void>;
  loadModel(files: Blob[], params: LoadParams): Promise<void>;
  /** OpenAI-style chat completion; with `stream: true` an async iterator of chunks. */
  createChatCompletion(request: Record<string, unknown>): Promise<AsyncIterable<Record<string, unknown>> | Record<string, unknown>>;
  /** Decision readout: each reply's log-probability as the closed final assistant message (llama.cpp fork
   * `/v1/natlang/score`, in the vendored wllama). */
  createNatlangScore?(request: { items: Record<string, unknown>[] }): Promise<{ results: ({ log_probs: number[]; tokens: number[] } | { error: string })[] }>;
  getLoadedContextInfo?(): { n_ctx: number; n_layer: number };
  /** The GGUF's metadata as strings (`meta`), e.g. `natlang.identity.*`. */
  getModelMetadata?(): { meta: Record<string, string> };
  getWorkerResources?(): { compat: boolean; noWebGPU?: boolean };
  /** The engine's native-state store after load (llama.cpp fork PUT/GET /v1/neuralese/native-states/:id): a state's
   * bytes (natlang's store-file format) are verified, kept as received and registered; produced states read back as
   * stored. */
  putNativeState?(state: Uint8Array | Blob, id?: string): Promise<{ mode: string; meta: Record<string, unknown> }>;
  getNativeState?(id: string): Promise<{ state: Uint8Array; meta: Record<string, unknown> }>;
  /** Engine capability and native-state descriptor (`GET /v1/neuralese/info` equivalent). */
  getNeuraleseInfo?(): Promise<Record<string, unknown>>;
  /** Direct forced native-state text write (`POST /v1/neuralese/native-states/write-text` equivalent). */
  writeTextNativeState?(request: Record<string, unknown>): Promise<BrowserProducedNativeStateResult>;
  /** Direct in-context reply capture (`POST /v1/neuralese/native-states/capture` equivalent). */
  captureNativeState?(request: Record<string, unknown>): Promise<BrowserProducedNativeStateResult>;
  /** Stage a Shared-Basis LoRA core file (`.safetensors` or `.gguf`) into WASM FS and return its virtual path (`wllama` `natlang-b12102+`). */
  putSharedBasisCore?(coreBytes: Uint8Array | Blob, filename?: string): Promise<string>;
  /** Load (or replace/detach with `null`) a Position-Memory GGUF artifact bundle dynamically after model load (`wllama` `natlang-b12102+`). */
  loadPositionMemory?(
    source: Uint8Array | Blob | string | null,
    opts?: { scope?: string; top_k?: number; threshold?: number },
  ): Promise<Record<string, unknown> | null>;
  /** Toggle Position-Memory globally on/off for this loaded wllama instance (`wllama` `natlang-b12102+`). */
  setPositionMemoryEnabled?(enabled: boolean): Promise<Record<string, unknown> | null>;
  /** Feature detection of the vendored wllama build (ts-host/vendor/wllama). `slotState`: the slot save/restore calls of
   * `WarmSlotEngine` (browser/warm-openings.ts) and `id_slot` on completions; `nativeStateStore`: `putNativeState` and
   * `getNativeState`; `nativeStateWrite`: `writeTextNativeState` and `captureNativeState`; `neuraleseInfo`: `getNeuraleseInfo`;
   * `sharedBasisLora`: `shared_basis_adapters`, `putSharedBasisCore`, and per-request `shared_basis_cores`;
   * `positionMemory`: `position_memory`, `loadPositionMemory`, `setPositionMemoryEnabled`, and `x_natlang_position_memory`;
   * `mmproj` / `images`: multimodal projector loading and OpenAI `image_url` content parts; `visualLora`: visual-presence-gated LoRA. */
  readonly capabilities?: { readonly loraBlobs?: boolean; readonly nativeStates?: boolean; readonly natlangScore?: boolean;
    readonly slotState?: boolean; readonly nativeStateStore?: boolean;
    readonly nativeStateWrite?: boolean; readonly neuraleseInfo?: boolean;
    readonly sharedBasisLora?: boolean; readonly positionMemory?: boolean;
    readonly images?: boolean; readonly mmproj?: boolean; readonly visualLora?: boolean };
  exit(): Promise<void>;
} & Partial<WarmSlotEngine>;

const Wllama = (wllamaRuntime as unknown as { Wllama: new (paths: { default: string },
  options: { allowOffline: boolean }) => BrowserInferenceEngine }).Wllama;

export type BrowserModelLoadOptions = {
  contextTokens?: number;
  /** Official model tool-call template, when the GGUF embeds a reduced template. */
  chatTemplate?: string;
  /** Auto-selects all layers on a capable adapter, otherwise CPU. Set 0 for CPU. */
  gpuLayers?: number;
  threads?: number;
  /** Tuned LoRA adapters (a release's GGUF exports, `loadBrowserRelease`), loaded at scale 0 with the model; each
   * request applies only its own call's stack (ts-host/vendor/wllama). */
  loraAdapters?: readonly { readonly id: string; readonly blob: Blob }[];
  /** Shared-Basis LoRA basis GGUF adapters loaded with the model (implies `lora_per_sequence`; requires wllama `capabilities.sharedBasisLora`). */
  sharedBasisAdapters?: readonly BrowserSharedBasisAdapter[];
  /** Position-Memory GGUF artifact bundle loaded with the model (requires wllama `capabilities.positionMemory`). */
  positionMemory?: BrowserPositionMemoryOptions;
  /** Multimodal vision projector GGUF (`mmproj.gguf`) loaded with the model (enables inline `image_url` inputs; requires wllama `capabilities.mmproj` / `capabilities.images`). */
  mmproj?: BrowserMmprojOptions;
  /** Visual-presence-gated LoRA GGUF loaded with the model (scale 0.0 for text-only prompts, 1.0 when images are present; requires wllama `capabilities.visualLora`). */
  visualLora?: BrowserVisualLoraOptions;
  /** Tuned soft instruction/skill states (a release's `states/<id>.nzs` store files as Blobs, `loadBrowserRelease`): exact native state
   * spans the model consumes wherever a message carries the state's sentinel (ts-host/vendor/wllama). */
  nativeStates?: readonly { readonly id: string; readonly blob: Blob }[];
  /** The page's native-state archive (the runtime's `neuralese.store`, e.g. `openBrowserNeuraleseStore()`): states the
   * model produces are archived there after each turn as the engine stored them, and states a request names that the
   * engine does not hold are put into it from there, as `neuraleseServerModelTurn` does with a server. Needs an
   * engine with `capabilities.nativeStateStore` and a model that declares a native identity (a natlang GGUF export). */
  nativeStateStore?: NeuraleseStore;
  /** The model file's SHA-256 (a catalog entry's `sha256`). Warm openings are kept across reloads only for a model
   * known by its content. */
  modelSha256?: string;
  /** Chat-template switches every request renders with, chat and decision scoring alike (the engine's defaults, as
   * the managed server's `--chat-template-kwargs`). Default: the page release's (`BROWSER_MODEL_RELEASE.request`, LFM3
   * `preserve_thinking`) when `modelSha256` is that release's model, else none. */
  chatTemplateKwargs?: Record<string, unknown>;
  /** Where warm openings are kept across reloads (browser/warm-openings.ts): the page's OPFS by default; `false` turns
   * it off. Needs `modelSha256` and an engine with `capabilities.slotState`; off with tuned adapters or states. */
  warmOpenings?: WarmStateStore | false;
  /** Keep the whole context in the sliding-window layers' cache (llama.cpp `swa_full`; default true, as the managed server
   * serves the stock model with `--swa-full`): without it a hybrid model reuses a cached prompt only from an early
   * checkpoint, so neither a warm opening nor an earlier call's prefix is continued. */
  fullSlidingWindowCache?: boolean;
  /** The reply form decision readouts are scored in (decision-frame.ts; model/config.ts `decisionReply`): default
   * `auto`, the form the loaded model puts more probability on, so a stock or older model is read where it answers. */
  decisionReply?: DecisionReplySetting;
  onProgress?: (progress: { loaded: number; total: number }) => void;
  signal?: AbortSignal;
};

/** Slots of the in-page server (wllama's unified KV cache: every slot can use the whole context). */
const PAGE_SLOTS = 4;

export type BrowserModelDiagnostics = {
  loaded: boolean; supportsWebGPU: boolean; requestedGpuLayers: number | null;
  contextTokens: number | null; modelLayers: number | null;
  workerCompatibility: boolean | null; workerNoWebGPU: boolean | null;
  gpuCapability: BrowserGpuCapability | null; gpuSelectionReason: string | null;
  /** Wllama does not expose the actual number of offloaded layers. */
  actualGpuLayers: null;
};

/** The chat-template switches a load gives the engine (`chatTemplateKwargs`, else the page release's for its model). */
function templateDefaults(options: BrowserModelLoadOptions): Record<string, unknown> | undefined {
  if (options.chatTemplateKwargs) return Object.keys(options.chatTemplateKwargs).length ? { ...options.chatTemplateKwargs } : undefined;
  const release = BROWSER_MODEL_RELEASE as { sha256: string; request?: { chat_template_kwargs?: Record<string, unknown> } };
  return options.modelSha256 === release.sha256 && release.request?.chat_template_kwargs ? { ...release.request.chat_template_kwargs } : undefined;
}

function loadParams(options: BrowserModelLoadOptions): LoadParams {
  if (options.gpuLayers !== undefined && (!Number.isInteger(options.gpuLayers) || options.gpuLayers < 0))
    throw new RangeError('gpuLayers must be a nonnegative integer');
  return { n_ctx: options.contextTokens ?? 4096, n_parallel: PAGE_SLOTS, n_gpu_layers: options.gpuLayers ?? 99999,
    n_threads: options.threads, jinja: true, reasoning: false, chat_template: options.chatTemplate,
    swa_full: options.fullSlidingWindowCache ?? true,
    ...(templateDefaults(options) ? { default_template_kwargs: templateDefaults(options) } : {}),
    ...(options.loraAdapters?.length ? { lora_adapters: options.loraAdapters.map(adapter => ({ blob: adapter.blob, scale: 0 })),
      lora_init_without_apply: true } : {}),
    ...(options.nativeStates?.length ? { native_states: options.nativeStates.map(state => ({ blob: state.blob })) } : {}),
    progressCallback: options.onProgress, signal: options.signal };
}

/** Normalize per-request `x_natlang_adapters` entries so `sharedBasisCores` always lands on `shared_basis_cores`. */
function normalizeWllamaAdapters(raw: unknown): unknown {
  if (!Array.isArray(raw)) return raw;
  return raw.map(entry => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry;
    const rec = entry as Record<string, unknown>;
    const cores = typeof rec.shared_basis_cores === 'string' && rec.shared_basis_cores.length > 0
      ? rec.shared_basis_cores
      : typeof rec.sharedBasisCores === 'string' && rec.sharedBasisCores.length > 0
        ? rec.sharedBasisCores
        : undefined;
    if (!cores) return entry;
    const { sharedBasisCores: _drop, ...rest } = rec;
    return { ...rest, shared_basis_cores: cores };
  });
}

/** Static GGUF LoRA entries from a request (excluding entries carrying Shared-Basis `shared_basis_cores`). */
function staticLoraAdaptersOf(
  request: {
    readonly adapters?: readonly { readonly id: string; readonly scale?: number; readonly shared_basis_cores?: string; readonly sharedBasisCores?: string }[];
    readonly natlang?: { readonly shared_basis_cores?: readonly string[] };
  },
): readonly { readonly id: string; readonly scale?: number }[] | undefined {
  if (!request.adapters?.length) return undefined;
  const natlangCores = Array.isArray(request.natlang?.shared_basis_cores)
    ? request.natlang.shared_basis_cores.filter((p): p is string => typeof p === 'string' && p.length > 0)
    : [];
  const filtered = request.adapters.filter((entry, idx) => {
    const cores = entry.shared_basis_cores
      ?? entry.sharedBasisCores
      ?? natlangCores[idx]
      ?? (request.adapters!.length === 1 ? natlangCores[0] : undefined);
    return !(typeof cores === 'string' && cores.length > 0);
  });
  return filtered.length ? filtered : undefined;
}

/** Remove natlang-only schema hints before sending the public JSON Schema to llama.cpp. */
function chatMessages(messages: unknown[]): ModelMessage[] {
  return messages.map((raw, index) => {
    if (!raw || typeof raw !== 'object') throw new TypeError(`model message ${index} must be an object`);
    const message = raw as Record<string, unknown>;
    if (!['system', 'user', 'assistant', 'tool'].includes(String(message.role)))
      throw new TypeError(`model message ${index} has an invalid role`);
    if (message.role !== 'assistant' || !Array.isArray(message.tool_calls))
      return message as ModelMessage;
    // The official LFM tool template expects argument mappings in prior assistant calls.
    // OpenAI-style responses carry JSON strings, so normalize history at the adapter edge.
    return { ...message, tool_calls: message.tool_calls.map((call: unknown) => {
      if (!call || typeof call !== 'object') return call;
      const record = call as Record<string, unknown>;
      const fn = record.function as Record<string, unknown> | undefined;
      if (!fn || typeof fn.arguments !== 'string') return call;
      let args: unknown;
      try { args = JSON.parse(fn.arguments); }
      catch { return call; }
      return { ...record, function: { ...fn, arguments: args } };
    }) } as ModelMessage;
  });
}

/** Keep the scope-eval surface and names intact; remove only host-private schema annotations. */
/** Tool definitions as the model sees them (shared with every transport). */
export const compileBrowserTools = modelTools;

/**
 * The in-page transport: wllama applies the chat template itself, so earlier tool calls carry argument objects
 * (llama-server does this conversion on its side).
 */
export function wllamaChatTransport(engine: BrowserInferenceEngine, tuned?: Record<string, unknown>,
  nativeStates?: ReadonlySet<string>, beforeRequest?: (request: Record<string, unknown>) => Promise<void>): ChatTransport {
  return async (body, signal) => {
    const messages = body.messages as unknown[];
    try {
      const request: Record<string, unknown> = {
        ...tuned,
        ...body,
        messages: chatMessages(nativeStateMessages(messages, nativeStates ?? new Set())),
      };
      if (body.x_natlang_adapters !== undefined) {
        request.x_natlang_adapters = normalizeWllamaAdapters(body.x_natlang_adapters);
      }
      if (typeof body.x_natlang_position_memory === 'boolean') {
        request.x_natlang_position_memory = body.x_natlang_position_memory;
      }
      if (typeof body.x_natlang_position_memory_scope === 'string' && body.x_natlang_position_memory_scope.trim().length > 0) {
        request.x_natlang_position_memory_scope = body.x_natlang_position_memory_scope.trim();
      } else if (Array.isArray(body.x_natlang_position_memory_scope)) {
        const scopes = body.x_natlang_position_memory_scope
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .map(s => s.trim());
        if (scopes.length > 0) request.x_natlang_position_memory_scope = scopes;
      }
      await beforeRequest?.(request);
      signal?.throwIfAborted();
      return await engine.createChatCompletion({ ...request, cache_prompt: true, stream: true, abortSignal: signal });
    } catch (error) {
      if (String(error).includes('kv_cache_full'))
        throw new Error('model context is full; reduce prompt or tool schemas, or reload with a larger context', { cause: error });
      throw error;
    }
  };
}

/** Resolve explicit multimodal image capability from a `/v1/neuralese/info` descriptor, or undefined when absent. */
function explicitImagesFromInfo(info: Record<string, unknown> | undefined): boolean | undefined {
  if (!info) return undefined;
  const native = info.native as Record<string, unknown> | undefined;
  const bridge = info.vision_bridge as Record<string, unknown> | undefined;
  const hasExplicit = typeof info['native.images'] === 'boolean' ||
    typeof native?.images === 'boolean' ||
    typeof bridge?.mmproj_loaded === 'boolean';
  if (!hasExplicit) return undefined;
  return Boolean(
    info['native.images'] === true ||
    native?.images === true ||
    bridge?.mmproj_loaded === true ||
    (Array.isArray(info.capabilities) && info.capabilities.includes('native.images')),
  );
}

/** GGUF inference in a browser worker; WebGPU offloads all layers when available. */
export class BrowserLocalModel {
  readonly engine: BrowserInferenceEngine;
  private readonly ownsEngine: boolean;
  private closed = false;
  private requestedGpuLayers: number | null = null;
  private requestedContextTokens: number | null = null;
  private gpuCapability: BrowserGpuCapability | null = null;
  private gpuSelectionReason: string | null = null;
  private readonly gpuProbe: () => Promise<BrowserGpuCapability>;
  private turnQueue: Promise<void> = Promise.resolve();
  /** Loaded tuned adapters: artifact ID -> adapter index (fixed for the loaded model). */
  private readonly loraIndex = new Map<string, number>();
  /** Native states the engine holds by ID: loaded with the model, put or produced since. */
  private readonly nativeStates = new Set<string>();
  /** The page's native-state archive of this load (`BrowserModelLoadOptions.nativeStateStore`). */
  private nativeStateStore: NeuraleseStore | undefined;
  /** Cached `/v1/neuralese/info` descriptor queried from upgraded wllama builds at load. */
  private cachedNeuraleseInfo: Record<string, unknown> | undefined;
  /** Whether a multimodal vision projector (`mmproj`) is active on the currently loaded model. */
  private mmprojLoaded = false;
  /** The reply form of this load's decision readouts (`BrowserModelLoadOptions.decisionReply`). */
  private decisionReply: DecisionReplySetting = 'auto';
  /** Cached decline when an older/custom wllama engine rejects `response_format` / `json_schema`. */
  private responseFormatDeclined = false;
  lastLoadMs: number | null = null;
  lastTurn: { durationMs: number; promptTokens: number | null; cachedTokens: number | null;
    completionTokens: number | null; toolSchemaBytes: number; retries: number; tokensPerSecond: number | null } | null = null;
  readonly turnHistory: NonNullable<BrowserLocalModel['lastTurn']>[] = [];

  constructor(options: { wasmUrl?: string; compatWasmUrl?: string; compatWorkerUrl?: string;
    firefoxGpuCompatibility?: boolean; engine?: BrowserInferenceEngine; allowOffline?: boolean;
    gpuProbe?: () => Promise<BrowserGpuCapability> } = {}) {
    this.gpuProbe = options.gpuProbe ?? (() => probeBrowserGpu({
      firefoxCompatibility: options.firefoxGpuCompatibility }));
    this.ownsEngine = !options.engine;
    this.engine = options.engine ?? new Wllama({ default: options.wasmUrl ??
      new URL('./wllama.wasm', import.meta.url).href },
      { allowOffline: options.allowOffline ?? true });
    if (this.ownsEngine) this.engine.setCompat({
      wasm: options.compatWasmUrl ?? new URL('./wllama-compat.wasm', import.meta.url).href,
      worker: options.compatWorkerUrl ?? new URL('./wllama-compat.js', import.meta.url).href,
    }, options.firefoxGpuCompatibility ? 'firefox_safari' : 'safari');
    Object.defineProperty(this.turn, 'neuralese', {
      get: () => this.neuraleseRuntime() !== undefined,
      enumerable: true,
      configurable: true,
    });
    Object.defineProperty(this.turn, 'images', {
      get: () => this.images,
      enumerable: true,
      configurable: true,
    });
  }

  get loaded(): boolean { return !this.closed && this.engine.isModelLoaded(); }
  /** Whether this loaded browser model accepts inline OpenAI `image_url` content parts (`mmproj` loaded & supported, unless `NATLANG_INLINE_IMAGES=0`). */
  get images(): boolean { return this.loaded && this.mmprojLoaded && inlineImagesEnabled(); }
  /** Browser capability, not a promise that a particular model fits in VRAM. */
  get supportsWebGPU(): boolean { return !this.closed && this.engine.isSupportWebGPU(); }

  get diagnostics(): BrowserModelDiagnostics {
    const info = this.loaded ? this.engine.getLoadedContextInfo?.() : undefined;
    const worker = this.engine.getWorkerResources?.();
    return { loaded: this.loaded, supportsWebGPU: this.supportsWebGPU,
      requestedGpuLayers: this.requestedGpuLayers,
      contextTokens: info?.n_ctx ?? this.requestedContextTokens, modelLayers: info?.n_layer ?? null,
      workerCompatibility: worker?.compat ?? null, workerNoWebGPU: worker?.noWebGPU ?? null,
      gpuCapability: this.gpuCapability, gpuSelectionReason: this.gpuSelectionReason,
      actualGpuLayers: null };
  }

  private async load(options: BrowserModelLoadOptions, action: (params: LoadParams) => Promise<void>): Promise<void> {
    if (this.closed) throw new Error('local model is closed');
    const gpuLayers = options.gpuLayers;
    const params = loadParams(options);
    if (options.loraAdapters?.length && !this.engine.capabilities?.loraBlobs)
      throw new Error('weights-unavailable: this wllama build cannot load LoRA adapters; use the vendored build (ts-host/vendor/wllama)');
    if (options.nativeStates?.length && !this.engine.capabilities?.nativeStates)
      throw new Error('weights-unavailable: this wllama build cannot load native states; use the vendored build (ts-host/vendor/wllama)');
    if (options.sharedBasisAdapters?.length) {
      if (this.engine.capabilities?.sharedBasisLora) {
        params.shared_basis_adapters = options.sharedBasisAdapters.map(adapter => ({
          ...(adapter.blob ? { blob: adapter.blob } : {}),
          ...(adapter.path ? { path: adapter.path } : {}),
        }));
        params.lora_per_sequence = true;
      } else {
        console.warn('natlang: ignoring sharedBasisAdapters because this wllama build lacks capabilities.sharedBasisLora');
      }
    }
    if (options.positionMemory) {
      if (this.engine.capabilities?.positionMemory) {
        const pm = options.positionMemory;
        const topK = pm.top_k ?? pm.topK;
        params.position_memory = {
          ...(pm.blob ? { blob: pm.blob } : {}),
          ...(pm.path ? { path: pm.path } : {}),
          ...(pm.scope !== undefined ? { scope: pm.scope } : {}),
          ...(topK !== undefined ? { top_k: topK } : {}),
          ...(pm.threshold !== undefined ? { threshold: pm.threshold } : {}),
        };
      } else {
        console.warn('natlang: ignoring positionMemory because this wllama build lacks capabilities.positionMemory');
      }
    }
    let requestedMmproj = false;
    if (options.mmproj) {
      if (this.engine.capabilities?.mmproj || this.engine.capabilities?.images) {
        if (options.mmproj.blob || options.mmproj.path) {
          params.mmproj = {
            ...(options.mmproj.blob ? { blob: options.mmproj.blob } : {}),
            ...(options.mmproj.path ? { path: options.mmproj.path } : {}),
          };
          requestedMmproj = true;
        }
      } else {
        console.warn('natlang: ignoring mmproj because this wllama build lacks capabilities.mmproj / capabilities.images');
      }
    }
    if (options.visualLora) {
      if (this.engine.capabilities?.visualLora) {
        if (options.visualLora.blob || options.visualLora.path) {
          params.visual_lora = {
            ...(options.visualLora.blob ? { blob: options.visualLora.blob } : {}),
            ...(options.visualLora.path ? { path: options.visualLora.path } : {}),
          };
          params.lora_init_without_apply = true;
        }
      } else {
        console.warn('natlang: ignoring visualLora because this wllama build lacks capabilities.visualLora');
      }
    }
    this.gpuCapability = await this.gpuProbe();
    if (gpuLayers === undefined) {
      params.n_gpu_layers = this.gpuCapability.usable ? 99999 : 0;
      this.gpuSelectionReason = this.gpuCapability.usable ?
        'Automatic full GPU offload requested' : `Automatic CPU fallback: ${this.gpuCapability.reason}`;
    } else {
      this.gpuSelectionReason = gpuLayers === 0 ? 'CPU selected explicitly' :
        `${gpuLayers} GPU layers requested explicitly`;
      if (gpuLayers > 0 && !this.gpuCapability.usable)
        throw new Error(`Cannot request GPU layers: ${this.gpuCapability.reason}`);
    }
    this.requestedGpuLayers = params.n_gpu_layers ?? null;
    this.requestedContextTokens = params.n_ctx;
    const started = performance.now();
    this.loraIndex.clear();
    this.nativeStates.clear();
    if (options.nativeStateStore && !(this.engine.capabilities?.nativeStateStore && this.engine.putNativeState && this.engine.getNativeState))
      throw new Error('weights-unavailable: this wllama build cannot store native states after load; use the vendored build (ts-host/vendor/wllama)');
    this.nativeStateStore = options.nativeStateStore;
    this.cachedNeuraleseInfo = undefined;
    this.mmprojLoaded = false;
    this.decisionReply = options.decisionReply ?? 'auto';
    this.responseFormatDeclined = false;
    await action(params);
    if (typeof this.engine.getNeuraleseInfo === 'function' && this.engine.capabilities?.neuraleseInfo !== false) {
      this.cachedNeuraleseInfo = await this.engine.getNeuraleseInfo().catch(() => undefined);
    }
    const infoImages = explicitImagesFromInfo(this.cachedNeuraleseInfo);
    this.mmprojLoaded = infoImages ?? requestedMmproj;
    for (const adapter of options.loraAdapters ?? []) this.loraIndex.set(adapter.id, this.loraIndex.size);
    for (const state of options.nativeStates ?? []) this.nativeStates.add(state.id);
    this.lastLoadMs = Math.round(performance.now() - started);
    this.warm = await this.warmOpeningsFor(options, params).catch(() => null);
  }

  /** The openings this load restored or prefilled (and whether each was saved for the next load). */
  readonly warmOpenings: PageWarmOpening[] = [];
  private warm: ReturnType<typeof pageWarmOpenings> | null = null;
  /** Resolves once the warm states saved so far are written to storage. */
  warmStatesWritten(): Promise<void> { return this.warm?.flushed() ?? Promise.resolve(); }

  /** Warm openings kept across reloads, when the model is known by content, the engine can save and restore slot
   * states and no tuned adapters or states change what a slot holds (llama/server.ts makes the same exclusion). */
  private async warmOpeningsFor(options: BrowserModelLoadOptions, params: LoadParams): Promise<ReturnType<typeof pageWarmOpenings> | null> {
    const engine = this.engine;
    const engineBuild = (engine.constructor as { getLibllamaVersion?(): string }).getLibllamaVersion?.();
    if (options.warmOpenings === false || !engine.capabilities?.slotState || !engineBuild || !/^[a-f0-9]{64}$/.test(options.modelSha256 ?? '') ||
        options.loraAdapters?.length || options.nativeStates?.length || params.shared_basis_adapters?.length || params.position_memory || params.visual_lora ||
        !engine.applyTemplate || !engine.createCompletion ||
        !engine.saveSlot || !engine.restoreSlot || !engine.eraseSlot) return null;
    const store = options.warmOpenings ?? opfsWarmStateStore();
    if (!store) return null;
    const tag = await warmTag({ modelSha256: options.modelSha256!, engineBuild, compat: engine.getWorkerResources?.().compat ?? false,
      contextTokens: engine.getLoadedContextInfo?.().n_ctx ?? params.n_ctx, slots: params.n_parallel, gpu: (params.n_gpu_layers ?? 0) > 0,
      fullSlidingWindowCache: params.swa_full === true, chatTemplate: params.chat_template ?? null,
      chatTemplateKwargs: params.default_template_kwargs ?? null });
    return pageWarmOpenings(engine as WarmSlotEngine, store, tag, params.n_parallel, warm => {
      const index = this.warmOpenings.findIndex(entry => entry.sha256 === warm.sha256);
      if (index >= 0) this.warmOpenings[index] = warm; else this.warmOpenings.push(warm);
    });
  }

  async loadFromHuggingFace(model: { repo: string; file?: string; quant?: string },
    options: BrowserModelLoadOptions = {}): Promise<void> {
    await this.load(options, params => this.engine.loadModelFromHF(model, params));
  }

  async loadFromUrl(url: string, options: BrowserModelLoadOptions = {}): Promise<void> {
    await this.load(options, params => this.engine.loadModelFromUrl(url, params));
  }

  async loadFiles(files: Blob[], options: BrowserModelLoadOptions = {}): Promise<void> {
    await this.load(options, params => this.engine.loadModel(files, params));
  }

  /** The engine's store as the shared restore/archive mechanism sees a server's (model/neuralese-server.ts). */
  private readonly engineStates: NativeStateEngineStore & NativeArtifactSource = {
    hasNativeState: async id => this.nativeStates.has(id),
    putNativeStateWire: async (wire, id) => {
      const { meta } = await this.engine.putNativeState!(wire, id ?? '');
      const stored = String(meta.id);
      this.nativeStates.add(stored);
      return decodeNativeState(wire, stored);   // verified by the engine: its views, not a copy
    },
    putNativeState: async (artifact: Omit<NativeStateArtifact, 'id'>) => {
      const { id, wire } = encodeNativeStateWire(artifact);
      return this.engineStates.putNativeStateWire(wire, id);
    },
    getNativeStateWire: async id => (await this.engine.getNativeState!(id)).state,
  };

  /** Put the states a request names that the engine does not hold, from the page's archive. */
  private async restoreStates(messages: readonly unknown[]): Promise<void> {
    await this.restoreStateIds(requestNativeStateIds(messages));
  }

  private async restoreStateIds(ids: readonly string[]): Promise<void> {
    if (ids.length && this.nativeStateStore) await restoreNativeStates(this.engineStates, this.nativeStateStore, ids, this.nativeStates);
  }

  /** Query the loaded wllama engine's `/v1/neuralese/info`-equivalent descriptor when supported. */
  async getNeuraleseInfo(): Promise<Record<string, unknown> | undefined> {
    if (!this.loaded || typeof this.engine.getNeuraleseInfo !== 'function' || this.engine.capabilities?.neuraleseInfo === false)
      return undefined;
    const info = await this.queued(() => this.engine.getNeuraleseInfo!());
    this.cachedNeuraleseInfo = info;
    const infoImages = explicitImagesFromInfo(info);
    if (infoImages !== undefined) this.mmprojLoaded = infoImages;
    return info;
  }

  /** Stage a Shared-Basis LoRA core file (`.safetensors` or `.gguf`) into WASM FS and return its virtual path for `shared_basis_cores`. */
  async putSharedBasisCore(coreBytes: Uint8Array | Blob, filename?: string): Promise<string> {
    if (!this.loaded) throw new Error('load a local GGUF model before staging Shared-Basis cores');
    if (!this.engine.capabilities?.sharedBasisLora || typeof this.engine.putSharedBasisCore !== 'function')
      throw new Error('weights-unavailable: this wllama build cannot stage Shared-Basis LoRA cores; use the vendored build (ts-host/vendor/wllama)');
    return this.queued(() => this.engine.putSharedBasisCore!(coreBytes, filename));
  }

  /** Load (or replace/detach with `null`) a Position-Memory GGUF artifact bundle dynamically after model load. */
  async loadPositionMemory(
    source: Uint8Array | Blob | string | null,
    opts?: { scope?: string; topK?: number; top_k?: number; threshold?: number },
  ): Promise<Record<string, unknown> | null> {
    if (!this.loaded) throw new Error('load a local GGUF model before loading Position-Memory');
    if (!this.engine.capabilities?.positionMemory || typeof this.engine.loadPositionMemory !== 'function')
      throw new Error('weights-unavailable: this wllama build cannot load Position-Memory; use the vendored build (ts-host/vendor/wllama)');
    const topK = opts?.top_k ?? opts?.topK;
    const normalized = opts ? {
      ...(opts.scope !== undefined ? { scope: opts.scope } : {}),
      ...(topK !== undefined ? { top_k: topK } : {}),
      ...(opts.threshold !== undefined ? { threshold: opts.threshold } : {}),
    } : undefined;
    return this.queued(() => this.engine.loadPositionMemory!(source, normalized));
  }

  /** Toggle Position-Memory globally on/off for this loaded browser model. */
  async setPositionMemoryEnabled(enabled: boolean): Promise<Record<string, unknown> | null> {
    if (!this.loaded) throw new Error('load a local GGUF model before toggling Position-Memory');
    if (!this.engine.capabilities?.positionMemory || typeof this.engine.setPositionMemoryEnabled !== 'function')
      throw new Error('weights-unavailable: this wllama build cannot toggle Position-Memory; use the vendored build (ts-host/vendor/wllama)');
    return this.queued(() => this.engine.setPositionMemoryEnabled!(enabled));
  }

  /** Verify and archive a native state produced directly by `writeTextNativeState` / `captureNativeState`. */
  private async archiveProducedNativeState(
    store: NeuraleseStore,
    result: BrowserProducedNativeStateResult,
    extra: { type?: string; producer?: Record<string, unknown> } = {},
  ): Promise<NeuraleseBlockMeta> {
    if (typeof result?.id !== 'string' || !/^nzs1_[a-z2-7]{52}$/.test(result.id))
      throw new Error('neuralese-block-integrity: in-page native writer returned no exact native state ID');
    if (!(result.state instanceof Uint8Array) || result.state.byteLength === 0)
      throw new Error('neuralese-block-integrity: in-page native writer returned empty state bytes');
    let artifact: NativeStateArtifact;
    if (store.putNativeStateWire) {
      artifact = await store.putNativeStateWire(result.state, result.id);
    } else if (store.putNativeState) {
      const { id: _id, ...input } = decodeNativeState(result.state, result.id);
      artifact = await store.putNativeState(input);
    } else {
      throw new Error('neuralese-native-archive-unavailable: configure a native-capable archive before writing native state');
    }
    this.nativeStates.add(artifact.id);
    const baseMeta = nativeStateBlockMeta(artifact);
    const rawMeta = result.meta && typeof result.meta === 'object' ? result.meta : {};
    const rawSourceCapture = result.source_capture ?? rawMeta.source_capture;
    const sourceCapture = rawSourceCapture && typeof rawSourceCapture === 'object'
      ? rawSourceCapture as Record<string, unknown>
      : undefined;
    const rawSourceText = result.source_text ?? rawMeta.source_text;
    const sourceText = typeof rawSourceText === 'string' ? rawSourceText : undefined;
    const rawSourceTextSha = result.source_text_sha256 ?? rawMeta.source_text_sha256;
    const sourceTextSha = typeof rawSourceTextSha === 'string'
      ? rawSourceTextSha
      : (sourceText !== undefined ? hexDigest(sourceText) : undefined);
    return {
      ...baseMeta,
      ...(typeof extra.type === 'string' ? { type: extra.type } : {}),
      producer: {
        ...baseMeta.producer,
        ...(extra.producer ?? {}),
        ...(sourceCapture ? { native_source_capture: sourceCapture } : {}),
        ...(sourceTextSha ? { source_text_sha256: sourceTextSha } : {}),
        ...(sourceText !== undefined ? { source_text: sourceText } : {}),
      },
    };
  }

  /**
   * Runtime settings for native values on this model (`NatlangRuntime({ neuralese })`): the page's archive, the dialect
   * and the model's native identity as llama-server declares them (GET /v1/neuralese/info), read from the GGUF's
   * `natlang.identity.*` (or cached `getNeuraleseInfo().native_state`). When the loaded wllama engine exposes
   * `writeTextNativeState` / `captureNativeState` alongside `putNativeState`/`getNativeState`, also binds a real
   * `NeuralesePort` (`port`) and `NativeCapture` (`capture`) that archive produced states directly into
   * `nativeStateStore`. Gracefully omits `port`/`capture` on older vendored wllama builds without those methods, and
   * returns `undefined` for a model without native identity or a load without `nativeStateStore`.
   */
  neuraleseRuntime(): NeuraleseRuntimeOptions | undefined {
    const store = this.nativeStateStore;
    const metadata = this.loaded ? this.engine.getModelMetadata?.().meta : undefined;
    const infoNative = this.loaded ? (this.cachedNeuraleseInfo?.native_state as Record<string, unknown> | undefined) : undefined;
    const identity = Object.fromEntries(['architecture', 'checkpoint_sha256', 'tokenizer_fingerprint', 'embedding_weight_sha256']
      .map(key => [key, metadata?.[`natlang.identity.${key}`] ?? (typeof infoNative?.[key] === 'string' ? infoNative[key] as string : undefined)]));
    if (!store || Object.values(identity).some(value => typeof value !== 'string' || !value)) return undefined;
    const dialect = `native-state/${identity.architecture}`;
    const infoModes = Array.isArray(infoNative?.consumption_modes) && infoNative.consumption_modes.every(mode => typeof mode === 'string')
      ? [...infoNative.consumption_modes as string[]]
      : ['exact-native-state', 'best-effort-text-retokenization', 'in-context-text'];
    const canArchive = !!(store.putNativeStateWire || store.putNativeState);
    const canEngineStore = !!(this.engine.putNativeState && this.engine.getNativeState);
    const writeCap = this.engine.capabilities?.nativeStateWrite !== false;

    const populateCallContext = async (
      body: Record<string, unknown>,
      ctx: {
        promptSegments?: CapturedCall['promptSegments'];
        prompt?: number[];
        reply?: number[];
        messages?: unknown[];
        tools?: unknown[];
        chat_template_kwargs?: Record<string, unknown>;
      } | undefined,
      includeEmptyReplyWithTokens: boolean,
    ): Promise<void> => {
      if (!ctx) return;
      if (ctx.promptSegments?.length) {
        await this.restoreStateIds(ctx.promptSegments
          .filter((seg): seg is { kind: 'native_state'; id: string } => seg.kind === 'native_state')
          .map(seg => seg.id));
        body.prompt_segments = ctx.promptSegments;
        if (ctx.reply?.length || includeEmptyReplyWithTokens) body.reply_token_ids = ctx.reply ?? [];
      } else if (ctx.prompt?.length) {
        body.prompt_token_ids = ctx.prompt;
        if (ctx.reply?.length || includeEmptyReplyWithTokens) body.reply_token_ids = ctx.reply ?? [];
      } else if (ctx.reply?.length) {
        body.reply_token_ids = ctx.reply;
      }
      if (ctx.messages?.length) {
        await this.restoreStates(ctx.messages);
        body.messages = chatMessages(nativeStateMessages(ctx.messages, this.nativeStates));
        if (ctx.tools?.length) body.tools = ctx.tools;
      }
      if (ctx.chat_template_kwargs) body.chat_template_kwargs = ctx.chat_template_kwargs;
    };

    const port: NeuralesePort | undefined = canArchive && canEngineStore && writeCap &&
      typeof this.engine.writeTextNativeState === 'function'
      ? {
          dialect,
          forcedText: true,
          write: async (text, extra = {}) => {
            if (!this.loaded) throw new Error('load a local GGUF model before writing native state');
            const { context, ...rest } = extra;
            const rawProducerKind = typeof rest.producer?.kind === 'string' ? rest.producer.kind : undefined;
            const producerKind = rawProducerKind === 'text' || rawProducerKind === 'span' || rawProducerKind === 'capture'
              ? rawProducerKind
              : undefined;
            return this.queued(async () => {
              const body: Record<string, unknown> = { text, ...rest, ...(producerKind ? { producer_kind: producerKind } : {}) };
              await populateCallContext(body, context, true);
              const result = await this.engine.writeTextNativeState!(body);
              return this.archiveProducedNativeState(store, result, { type: extra.type, producer: extra.producer });
            });
          },
        }
      : undefined;

    const capture: NativeCapture | undefined = canArchive && canEngineStore && writeCap &&
      (typeof this.engine.captureNativeState === 'function' || typeof this.engine.writeTextNativeState === 'function')
      ? async (call: CapturedCall, extra = {}) => {
          if (!this.loaded) throw new Error('load a local GGUF model before capturing native state');
          if (call.write !== undefined) {
            if (typeof this.engine.writeTextNativeState !== 'function')
              throw new Error('neuralese-native-text-write-unavailable: in-page engine lacks writeTextNativeState');
            return this.queued(async () => {
              const body: Record<string, unknown> = { text: call.write, ...extra };
              await populateCallContext(body, call, true);
              const result = await this.engine.writeTextNativeState!(body);
              return this.archiveProducedNativeState(store, result, { type: extra.type });
            });
          }
          if (typeof this.engine.captureNativeState !== 'function')
            throw new Error('neuralese-native-capture-unavailable: in-page engine lacks captureNativeState');
          if (!(call.promptSegments?.length || call.prompt?.length || call.messages?.length))
            throw new Error('neuralese-native-capture: capture needs the call\'s prompt ids, prompt segments, or messages');
          return this.queued(async () => {
            const body: Record<string, unknown> = { ...extra };
            await populateCallContext(body, call, false);
            if (call.text !== undefined) body.text = call.text;
            if (call.reasoning !== undefined) body.reasoning = call.reasoning;
            if (call.select !== undefined) body.select = call.select;
            const result = await this.engine.captureNativeState!(body);
            return this.archiveProducedNativeState(store, result, { type: extra.type });
          });
        }
      : undefined;

    return {
      store,
      dialect,
      nativeStateConsumer: {
        architecture: identity.architecture as string,
        checkpoint_sha256: identity.checkpoint_sha256 as string,
        tokenizer_fingerprint: identity.tokenizer_fingerprint as string,
        embedding_weight_sha256: identity.embedding_weight_sha256 as string,
        consumption_modes: infoModes,
      },
      ...(port ? { port } : {}),
      ...(capture ? { capture } : {}),
    };
  }

  /** Run `work` after the turns and readouts queued before it (the in-page engine serves one request at a time). */
  private async queued<T>(work: () => Promise<T>): Promise<T> {
    const previous = this.turnQueue;
    let release!: () => void;
    this.turnQueue = new Promise<void>(resolve => { release = resolve; });
    await previous;
    try { return await work(); } finally { release(); }
  }

  /** Score decision items in one engine request; each carries its own call's adapter scales (`tuned`). */
  private readonly scoreItems = async (items: (DecisionRequest & { tuned?: Record<string, unknown> })[],
    signal?: AbortSignal): Promise<PromiseSettledResult<DecisionScores>[]> => {
    if (!this.loaded) throw new Error('load a local GGUF model before scoring a decision');
    if (!this.engine.createNatlangScore || !this.engine.capabilities?.natlangScore)
      throw new Error('decision-unsupported: this wllama build cannot score replies; use the vendored build (ts-host/vendor/wllama)');
    // The same item and result codec as the managed server's endpoint (model/decision-scoring.ts), so every field the
    // fork's /v1/natlang/score accepts or returns (cache_messages, adapters, prompt_tokens, ...) reaches the page too.
    const response = await this.queued(async () => {
      await this.restoreStates(items.map(item => item.messages));
      const body = { items: items.map(item => batchScoreItem(
        { ...item, messages: chatMessages(nativeStateMessages(item.messages, this.nativeStates)) }, item.tuned,
        { loraIndex: this.loraIndex, server: 'the in-page model' })) };
      for (const item of body.items) await this.warm?.before(item);
      signal?.throwIfAborted();
      return this.engine.createNatlangScore!(body);
    });
    return items.map((item, index): PromiseSettledResult<DecisionScores> => {
      try { return { status: 'fulfilled', value: scoresFromBatchResult(response.results[index] as BatchScoreResult, item) }; }
      catch (reason) { return { status: 'rejected', reason }; }
    });
  };

  /**
   * Decision readout (natlang `decide`): readouts arriving together are scored in one request; each item's adapter
   * scales are its own call's, read before coalescing. Carried by `turn`, so a runtime given `model.turn` scores.
   */
  readonly decide: DecisionScorer = (() => {
    const tag = (item: DecisionRequest) => {
      const tuned = perRequestLora(this.loraIndex, 'the in-page model', staticLoraAdaptersOf(item));
      return tuned ? { ...item, tuned } : item;
    };
    const many = (items: DecisionRequest[], signal?: AbortSignal) => this.scoreItems(items, signal);
    const coalesced = coalescingScorer(Object.assign(async (item: DecisionRequest, signal?: AbortSignal) => {
      const [result] = await many([item], signal);
      if (result!.status === 'rejected') throw result!.reason;
      return result!.value;
    }, { scoreMany: many }));
    const scorer: DecisionScorer = Object.assign((item: DecisionRequest, signal?: AbortSignal) => coalesced(tag(item), signal),
      { scoreMany: (items: DecisionRequest[], signal?: AbortSignal) => many(items.map(tag), signal) });
    // Each readout in the reply form of this load (decision-frame.ts `autoFramedScores`), as the managed session does.
    const framed = (item: DecisionRequest, signal?: AbortSignal) =>
      autoFramedScores(item, decisionReplySetting(this.decisionReply), items => scoreAll(scorer, items, signal));
    return Object.assign(framed, { scoreMany: (items: DecisionRequest[], signal?: AbortSignal) =>
      Promise.allSettled(items.map(item => framed(item, signal))) });
  })();

  readonly turn = Object.assign(async (request: ModelTurnRequest, signal?: AbortSignal): Promise<ModelTurn> => {
    if (!this.loaded) throw new Error('load a local GGUF model before running a natural-language lambda');
    // Training guidance is rendered and recorded by the training engines only (docs/ENGINE_PARITY.md): refused here
    // rather than dropped.
    if (request.privileged_context || request.guidance_policy)
      throw Object.assign(new Error('training-guidance-unavailable: the in-page model does not render training guidance; ' +
        'collect this run through the Python native engine or the SGLang actor'), { code: 'training-guidance-unavailable' });
    // The calling invocation's own stack (merged with any static per-request adapters), read before queueing.
    // Shared-Basis LoRA entries carrying `shared_basis_cores` flow directly through `x_natlang_adapters`.
    const tuned = perRequestLora(this.loraIndex, 'the in-page model', staticLoraAdaptersOf(request));
    return this.queued(async () => {
      const toolSchemaBytes = new TextEncoder().encode(JSON.stringify(modelTools(request.tools))).length;
      let stats: ChatTurnStats | undefined;
      await this.restoreStates(request.messages);
      const effectiveRequest = this.responseFormatDeclined && request.response_format
        ? (() => { const { response_format: _rf, ...rest } = request; return rest; })()
        : request;
      const baseTransport = wllamaChatTransport(this.engine, tuned, this.nativeStates,
        this.warm ? req => this.warm!.before(req) : undefined);
      const guardedTransport: ChatTransport = async (body, turnSignal, meta) => {
        try { return await baseTransport(body, turnSignal, meta); }
        catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (body.response_format && /response_format|json_schema|unsupported/i.test(message)) {
            this.responseFormatDeclined = true;
            const { response_format: _rf, ...withoutFormat } = body;
            return await baseTransport(withoutFormat, turnSignal, meta);
          }
          throw error;
        }
      };
      const turn = await chatCompletionModelTurn(guardedTransport,
        { onTurn: value => { stats = value; }, loraIndex: this.loraIndex,
          sharedBasis: this.engine.capabilities?.sharedBasisLora !== false })(effectiveRequest, signal);
      if (stats) {
        this.lastTurn = { ...stats, toolSchemaBytes, tokensPerSecond: stats.completionTokens !== null && stats.durationMs > 0 ?
          Math.round(stats.completionTokens * 1000 / stats.durationMs * 10) / 10 : null };
        this.turnHistory.push(this.lastTurn);
      }
      // the states this turn produced (and any it names), archived as the engine stored them
      if (this.nativeStateStore && turn.raw_response) {
        const { native } = await archiveNeuraleseReplyArtifacts(turn.raw_response, this.engineStates, this.nativeStateStore);
        for (const id of native) this.nativeStates.add(id);
      }
      return turn;
    });
  }, {
    decide: this.decide,
    neuraleseRuntime: async () => this.neuraleseRuntime(),
  });

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    if (this.ownsEngine) await this.engine.exit();
  }
}

/** `sha256`: the model file's SHA-256 (a catalog entry's), which keeps warm openings across reloads (`modelSha256`). */
type SourceCommon = { id?: string; templateUrl?: string; chatTemplate?: string; sha256?: string };
export type BrowserModelSource =
  | { kind: 'url'; url: string } & SourceCommon
  | { kind: 'files'; files: Blob[] } & SourceCommon
  | { kind: 'huggingface'; repo: string; file?: string; quant?: string } & SourceCommon;
export type BrowserModelStatus = { id: string; diagnostics: BrowserModelDiagnostics; loadMs: number | null; gpuFallbackReason: string | null };
export type LoadedBrowserModel = { model: BrowserLocalModel; status: BrowserModelStatus };

/**
 * Load a local GGUF model: fetch its chat template when one is published separately, run
 * single-threaded when the page is not cross-origin isolated, and fall back to CPU when an automatic
 * GPU load fails (unless `cpuFallback` is false or GPU layers were chosen explicitly).
 */
export async function loadBrowserLocalModel(source: BrowserModelSource,
  options: BrowserModelLoadOptions & { cpuFallback?: boolean; engine?: ConstructorParameters<typeof BrowserLocalModel>[0] } = {}): Promise<LoadedBrowserModel> {
  if (source.kind === 'files' && !source.files.length) throw new Error('select at least one GGUF file');
  const template = source.chatTemplate ?? (source.templateUrl ? await fetch(source.templateUrl).then(response => {
    if (!response.ok) throw new Error(`model template unavailable: ${source.templateUrl}`);
    return response.text();
  }) : undefined);
  const { cpuFallback = true, engine, ...given } = options;
  const loadOptions: BrowserModelLoadOptions = { ...given, ...(template ? { chatTemplate: template } : {}),
    ...(given.modelSha256 ?? source.sha256 ? { modelSha256: given.modelSha256 ?? source.sha256 } : {}),
    ...(globalThis.crossOriginIsolated ? {} : { threads: given.threads ?? 1 }) };
  if (!Number.isInteger(loadOptions.contextTokens ?? 4096) || (loadOptions.contextTokens ?? 4096) < 512)
    throw new RangeError('contextTokens must be an integer of at least 512');
  const attempt = async (override: Partial<BrowserModelLoadOptions> = {}): Promise<{ model: BrowserLocalModel | null; reason: string | null }> => {
    const candidate = new BrowserLocalModel(engine);
    try {
      const params = { ...loadOptions, ...override };
      if (source.kind === 'url') await candidate.loadFromUrl(source.url, params);
      else if (source.kind === 'files') await candidate.loadFiles(source.files, params);
      else await candidate.loadFromHuggingFace({ repo: source.repo, file: source.file, quant: source.quant }, params);
      return { model: candidate, reason: null };
    } catch (error) {
      const gpuAttempted = candidate.diagnostics.requestedGpuLayers === 99999;
      try { await candidate.close(); } catch { /* preserve the load error */ }
      if (cpuFallback && loadOptions.gpuLayers === undefined && gpuAttempted && override.gpuLayers === undefined)
        return { model: null, reason: String(error) };
      throw error;
    }
  };
  let first = await attempt(), gpuFallbackReason: string | null = null;
  if (!first.model) {
    gpuFallbackReason = first.reason;
    first = await attempt({ gpuLayers: 0 });
    if (!first.model) throw new Error('CPU model load failed');
  }
  const model = first.model;
  const id = source.id ?? (source.kind === 'url' ? source.url : source.kind === 'files' ?
    source.files.map(file => (file as File).name ?? 'GGUF').join(',') : `${source.repo}/${source.file ?? source.quant ?? ''}`);
  return { model, status: { id, diagnostics: model.diagnostics, loadMs: model.lastLoadMs, gpuFallbackReason } };
}
