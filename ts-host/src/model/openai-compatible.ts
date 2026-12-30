/** Chat completions over HTTP: the shared adapter (chat-completion.ts) with the HTTP transport. */
import { chatCompletionModelTurn, fetchModel, httpChatTransport, limitedTransport, openAIEndpointRoot, promptLogprobDecider, requestLimit, withoutClientControls, type ChatExchange, type HttpChatOptions,
  type RequestLimit } from './chat-completion.js';
import { perRequestLora, type RequestLoraAdapter } from './lora-scales.js';
import type { ModelTurnRequest } from '../protocol/model.js';
import type { Scheduler } from './scheduler.js';
import { coalescingScorer, concurrentScoreMany, explicitBatchScoreMany } from './scoring.js';
import { nativeStateSentinelIds, runtimeTextToParts } from '../native/neuralese.js';
export { fetchModel } from './chat-completion.js';

export type OpenAICompatibleExchange = ChatExchange;
export type OpenAICompatibleOptions = HttpChatOptions & {
  toolAliases?: Record<string, string>; request?: Record<string, unknown>;
  onExchange?: (exchange: OpenAICompatibleExchange) => void | Promise<void>;
  onRequestStart?: (request: ModelTurnRequest, retryIndex: number) => void | Promise<void>;
  /**
   * Requests in flight at once, turns and decision scoring together: a number, a limit shared with other drivers, or
   * a model scheduler (model/scheduler.ts), which also orders the queue and records each request's batch.
   */
  concurrency?: number | RequestLimit | Scheduler;
  /** Optional explicit-batch scoring endpoint: a URL, or true/'discover' for {endpoint}/v1/natlang/score.
   * Only HTTP 404/405/501 without explicit score-failure evidence fall back to prompt_logprobs. Other HTTP failures
   * and malformed successful responses fail the readout; they never disable the endpoint for later requests. */
  scoreEndpoint?: string | boolean | 'discover';
  /** Decision readouts arriving within this many ms are scored together (default 0: the same tick). */
  scoreCoalesceMs?: number;
  /**
   * The score endpoint also scores single readouts and carries each item's tuned request fields (the llama.cpp fork,
   * whose chat completions have no prompt_logprobs and whose score items take `lora`).
   */
  scoreAll?: boolean;
  /**
   * Extra request fields selecting the current call's tuned weights (llama.cpp's per-request `lora` scales). Read in
   * the calling invocation's context, before any queueing or coalescing, so each request carries its own stack.
   */
  tunedRequest?: (adapters?: readonly RequestLoraAdapter[]) => Record<string, unknown> | undefined;
  /** Loaded llama.cpp LoRA adapter index (artifact ID -> slot index) for per-request `request.adapters` mapping. */
  loraIndex?: ReadonlyMap<string, number> | (() => ReadonlyMap<string, number>);
  /** Endpoint accepts per-request Shared-Basis LoRA `shared_basis_cores` via `x_natlang_adapters` (llama-server `natlang-b12102+`). */
  sharedBasis?: boolean;
  /**
   * Native state spans the server has loaded by ID (the llama.cpp fork's `--native-state`, e.g. tuned soft
   * instructions). Message text holding a state's sentinel is sent as content parts with `{type: "native_state", id}`;
   * a sentinel naming a state the server has not loaded is `weights-unavailable`.
   */
  nativeStates?: () => ReadonlySet<string>;
  /** The server continues a cut-off reply (chat-completion.ts `continuesReplies`; llama.cpp's assistant prefill). */
  continuesReplies?: boolean;
  /** Whether the endpoint accepts OpenAI-compatible `image_url` content parts (default true; set false for text-only local servers). */
  images?: boolean;
};

/** Messages whose text carries native state sentinels, as content-part arrays the llama.cpp fork consumes exactly. */
export function nativeStateMessages(messages: readonly unknown[], loaded: ReadonlySet<string>): unknown[] {
  return messages.map(message => {
    const content = (message as { content?: unknown })?.content;
    if (typeof content === 'string') {
      if (!nativeStateSentinelIds(content).length) return message;
      return { ...(message as object), content: runtimeTextToParts(content).map(part => {
        if (part.type === 'text') return { type: 'text', text: part.text };
        if (!loaded.has(part.id)) throw new Error(`weights-unavailable: native state ${part.id} is not loaded by the model server; rerun natlang tune or restart`);
        return { type: 'native_state', id: part.id };
      }) };
    }
    if (Array.isArray(content)) {
      let changed = false;
      const expanded: unknown[] = [];
      for (const item of content) {
        if (item && typeof item === 'object' && (item as { type?: unknown }).type === 'text' &&
            typeof (item as { text?: unknown }).text === 'string' &&
            nativeStateSentinelIds((item as { text: string }).text).length) {
          changed = true;
          for (const part of runtimeTextToParts((item as { text: string }).text)) {
            if (part.type === 'text') expanded.push({ type: 'text', text: part.text });
            else {
              if (!loaded.has(part.id)) throw new Error(`weights-unavailable: native state ${part.id} is not loaded by the model server; rerun natlang tune or restart`);
              expanded.push({ type: 'native_state', id: part.id });
            }
          }
        } else {
          if (item && typeof item === 'object' && (item as { type?: unknown }).type === 'native_state' &&
              typeof (item as { id?: unknown }).id === 'string' && !loaded.has((item as { id: string }).id))
            throw new Error(`weights-unavailable: native state ${(item as { id: string }).id} is not loaded by the model server; rerun natlang tune or restart`);
          expanded.push(item);
        }
      }
      return changed ? { ...(message as object), content: expanded } : message;
    }
    return message;
  });
}
const TUNED: unique symbol = Symbol('natlang.tuned-request');
const isScheduler = (value: unknown): value is Scheduler => typeof (value as Scheduler | undefined)?.transport === 'function';

/** Resolve minimum inter-request spacing (ms) for external APIs (default 1600ms on NVIDIA NIM). */
export function resolveExternalMinIntervalMs(
  endpoint?: string,
  env: Record<string, string | undefined> | undefined = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env,
): number {
  const raw = env?.NATLANG_EXTERNAL_MIN_INTERVAL_MS?.trim();
  if (raw) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return /integrate\.api\.nvidia\.com/i.test(endpoint ?? '') ? 1600 : 0;
}

/** Atomic serialized slot-reservation pacer preventing concurrent requests from racing on a shared timestamp. */
export function createExternalSlotGate(minIntervalMs: number, nowFn: () => number = Date.now) {
  let nextExternalSlotAt = 0;
  return {
    reserveDelayMs(): number {
      if (minIntervalMs <= 0) return 0;
      const now = nowFn();
      const slotAt = Math.max(now, nextExternalSlotAt);
      nextExternalSlotAt = slotAt + minIntervalMs;
      return Math.max(0, slotAt - now);
    },
  };
}

/**
 * Configurable OpenAI chat-completions transport; natlang policy stays in the runtime. Its `decide` scores finite
 * replies through `prompt_logprobs` (missing or invalid score evidence fails the call); its `contextWindow` asks
 * the server how many tokens the model's context holds (undefined when the server does not say).
 */
export function openAICompatibleModelTurn(options: OpenAICompatibleOptions) {
  const { toolAliases, request, onExchange, onRequestStart, concurrency, scoreEndpoint, scoreCoalesceMs, scoreAll, tunedRequest, loraIndex, sharedBasis, nativeStates,
    continuesReplies, images, ...http } = options;
  // A bare number keeps its plain FIFO limit; a scheduler adds priority, adjacency and batch records.
  const scheduler = isScheduler(concurrency) ? concurrency : undefined;
  const limit: RequestLimit | undefined = typeof concurrency === 'number' ? requestLimit(concurrency) : scheduler ? undefined : concurrency as RequestLimit | undefined;
  const transport = (settings: typeof http) => {
    const plain = httpChatTransport(settings);
    return scheduler ? scheduler.transport(plain) : limit ? limitedTransport(plain, limit) : plain;
  };
  let window: Promise<number | undefined> | undefined;
  // Decision readouts that arrive together are scored together: by the explicit-batch endpoint where the backend has
  // declared one, otherwise as concurrent requests that the scheduler and the server batch.
  type Tuned = { [TUNED]?: Record<string, unknown> };
  const single = promptLogprobDecider(transport({ ...http, stream: false }), { request,
    ...(tunedRequest ? { extraFor: (item: object) => (item as Tuned)[TUNED] } : {}) });
  const url = scoreEndpoint === true || scoreEndpoint === 'discover' ? openAIEndpointRoot(http.endpoint) + '/v1/natlang/score' : scoreEndpoint || undefined;
  const concurrent = concurrentScoreMany(single);
  const explicit = url ? explicitBatchScoreMany({ url, headers: { ...(http.apiKey ? { authorization: `Bearer ${http.apiKey}` } : {}), ...http.headers },
    extra: { model: http.model, ...(request ? { request: withoutClientControls(request) } : {}) }, scheduler,
    ...(scoreAll ? { minItems: 1, itemExtra: (item: object) => (item as Tuned)[TUNED] } : {}) }, concurrent) : concurrent;
  // Without per-item fields on the explicit-batch endpoint, tuned items are scored as individual requests.
  const many: typeof explicit = items => !scoreAll && items.some(item => (item as Tuned)[TUNED]) ? concurrent(items) : explicit(items);
  const coalesced = coalescingScorer(Object.assign((...args: Parameters<typeof single>) => single(...args), { scoreMany: many }),
    { windowMs: scoreCoalesceMs ?? 0 });
  const withStates = <T extends { messages?: unknown }>(item: T): T => {
    const loaded = nativeStates?.();
    return Array.isArray(item.messages) ? { ...item, messages: nativeStateMessages(item.messages, loaded ?? new Set()) } : item;
  };
  const resolveTuned = (adapters?: readonly RequestLoraAdapter[]) => {
    if (tunedRequest) return tunedRequest(adapters);
    if (!loraIndex) return undefined;
    const idx = typeof loraIndex === 'function' ? loraIndex() : loraIndex;
    return perRequestLora(idx, 'the model server', adapters);
  };
  const prepareDecision = <T extends { messages?: unknown; adapters?: readonly RequestLoraAdapter[] }>(item: T): T => {
    const tuned = resolveTuned(item.adapters);
    const states = withStates(item);
    return tuned ? Object.assign({ ...states }, { [TUNED]: tuned }) : states;
  };
  const decide: typeof coalesced = Object.assign(
    (item: Parameters<typeof coalesced>[0], signal?: AbortSignal) => coalesced(prepareDecision(item), signal),
    { scoreMany: (items: Parameters<NonNullable<typeof coalesced.scoreMany>>[0], signal?: AbortSignal) =>
      coalesced.scoreMany!(items.map(prepareDecision), signal) });
  const turns = transport(http);
  const tunedTurns: typeof turns = (body, signal, meta) => {
    const hasBodyLora = body.lora !== undefined;
    const rawAdapters = Array.isArray(body.x_natlang_adapters)
      ? (body.x_natlang_adapters as Array<RequestLoraAdapter & { shared_basis_cores?: string }>)
      : undefined;
    // Entries carrying `shared_basis_cores` are handled directly by llama-server's Shared-Basis LoRA dispatcher;
    // only static GGUF LoRA IDs map through `loraIndex` into per-request `lora` scales.
    const staticAdapters = rawAdapters?.filter(item => !(typeof item.shared_basis_cores === 'string' && item.shared_basis_cores.length > 0));
    const tuned = hasBodyLora ? undefined : resolveTuned(staticAdapters?.length ? staticAdapters : undefined);
    const states = withStates(body as { messages?: unknown }) as typeof body;
    return turns(tuned ? { ...states, ...tuned } : states, signal, meta);
  };
  const localEndpoint = /^https?:\/\/(127\.0\.0\.1|localhost|[a-z0-9-]+\.local|100\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+)(:\d+)?\b/i.test(http.endpoint ?? '');
  const isGeminiOpenAI = /generativelanguage\.googleapis\.com/i.test(http.endpoint ?? '');
  const effectiveRequest = isGeminiOpenAI
    ? {
        x_natlang_omit_seed: true,
        x_natlang_host_call_fields: { extra_content: { google: { thought_signature: 'skip_thought_signature_validator' } } },
        ...request,
      }
    : request;
  const minExternalIntervalMs = resolveExternalMinIntervalMs(http.endpoint);
  const externalSlotGate = createExternalSlotGate(minExternalIntervalMs);
  const resilientTurns: typeof tunedTurns = localEndpoint ? tunedTurns : async (body, signal, meta) => {
    const sleepAbortable = (ms: number) => new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, ms);
      if (signal) {
        const onAbort = () => { clearTimeout(timer); reject(signal.reason ?? new Error('Aborted')); };
        if (signal.aborted) { onAbort(); return; }
        signal.addEventListener('abort', onAbort, { once: true });
      }
    });
    const maxRetries = 5;
    for (let attempt = 0; ; attempt++) {
      if (signal?.aborted) throw signal.reason ?? new Error('Aborted');
      const slotDelayMs = externalSlotGate.reserveDelayMs();
      if (slotDelayMs > 0) await sleepAbortable(slotDelayMs);
      try {
        return await tunedTurns(body, signal, meta);
      } catch (err) {
        const status = (err as { status?: unknown })?.status;
        const msg = err instanceof Error ? err.message : String(err);
        // Never spin-retry daily/account quota exhaustion (e.g. Gemini FreeTier PerDay=20).
        if (status !== 429 || /PerDay|daily|GenerateRequestsPerDay/i.test(msg) || attempt >= maxRetries || signal?.aborted) throw err;
        const retryMsRaw = (err as { retry_after_ms?: unknown })?.retry_after_ms;
        const waitMs = typeof retryMsRaw === 'number' && Number.isFinite(retryMsRaw) && retryMsRaw > 0
          ? Math.min(35_000, Math.max(2_000, retryMsRaw))
          : [4_000, 8_000, 15_000, 25_000, 32_000][attempt] ?? 32_000;
        await sleepAbortable(waitMs);
      }
    }
  };
  return Object.assign(chatCompletionModelTurn(resilientTurns, { toolAliases, request: effectiveRequest, onExchange, onRequestStart, continuesReplies,
    ...(loraIndex ? { loraIndex } : {}), ...(sharedBasis ? { sharedBasis } : {}), ...(localEndpoint ? { rlCapture: true } : { positionMemory: false }) }),
    { model: http.model, decide, contextWindow: () => window ??= serverContextWindow(http), ...(continuesReplies ? { continuesReplies: true as const } : {}),
      ...(images !== false ? { images: true as const } : {}) });
}

const tokens = (value: unknown) => typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;

/** The model's context length as the server reports it: vLLM's max_model_len, llama.cpp's n_ctx, or a context_length field. */
export async function serverContextWindow(http: HttpChatOptions): Promise<number | undefined> {
  if (!http.endpoint) return undefined;
  const envCtxRaw = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.NATLANG_CONTEXT_WINDOW;
  const envCtx = envCtxRaw ? tokens(Number(envCtxRaw)) : undefined;
  if (envCtx) return envCtx;
  const base = openAIEndpointRoot(http.endpoint);
  const get = async (path: string): Promise<Record<string, unknown> | undefined> => {
    try {
      const response = await fetchModel(base + path, { signal: AbortSignal.timeout(5000),
        headers: { ...(http.apiKey ? { authorization: `Bearer ${http.apiKey}` } : {}), ...http.headers } });
      return response.ok ? await response.json() as Record<string, unknown> : undefined;
    } catch { return undefined; }
  };
  const listed = (await get('/v1/models'))?.data;
  const models = Array.isArray(listed) ? listed as Record<string, unknown>[] : [];
  const model = models.find(item => item.id === http.model) ?? (models.length === 1 ? models[0] : undefined);
  const meta = model?.meta as Record<string, unknown> | undefined;
  const reported = tokens(model?.max_model_len) ?? tokens(model?.context_length) ?? tokens(model?.context_window);
  if (reported) return reported;
  const settings = (await get('/props'))?.default_generation_settings as Record<string, unknown> | undefined;
  const propsCtx = tokens(settings?.n_ctx) ?? tokens(meta?.n_ctx_train);
  if (propsCtx) return propsCtx;
  // External hosted APIs (NVIDIA NIM, Google AI Studio, OpenRouter) often omit `max_model_len` on `/v1/models`.
  // Falling back to `undefined` triggers the 16384-token unknown-window default, which causes immediate Turn-3
  // compaction amnesia loops whenever a living-domain prompt approaches ~15K tokens.
  if (/^https:\/\/integrate\.api\.nvidia\.com\b/i.test(http.endpoint)) return 131072;
  if (/^https:\/\/generativelanguage\.googleapis\.com\b/i.test(http.endpoint)) return 131072;
  if (/^https:\/\/openrouter\.ai\b/i.test(http.endpoint)) return 65536;
  return undefined;
}
