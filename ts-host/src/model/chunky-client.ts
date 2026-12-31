/**
 * Thin, typed HTTP client for `chunky`'s native session & megachunk Neuralese serving bridge,
 * plus structured subagent trace serialization for query-aware megachunk encoding.
 */
import { fetchModel } from './chat-completion.js';
import type { ChunkyEncodedMegachunk, ChunkyInvocationParam } from '../runtime/chunky-hook.js';

export type EncodedMegachunk = ChunkyEncodedMegachunk;

export type ChunkyFetch = (url: string, init?: RequestInit) => Promise<Response>;

export type ChunkyClientOptions = {
  /** Base URL of the `chunky` serving bridge (e.g. `http://127.0.0.1:8765` or `http://127.0.0.1:8765/v1`). */
  endpoint: string;
  /** Optional Bearer API key. */
  apiKey?: string;
  /** Extra HTTP headers forwarded on every request. */
  headers?: Record<string, string>;
  /** Optional per-request timeout in milliseconds. */
  timeoutMs?: number;
  /** Optional custom fetch implementation (tests / non-standard runtimes). Defaults to `fetchModel`. */
  fetchImpl?: ChunkyFetch;
};

export type ChunkyHealthResponse = {
  ok?: boolean;
  status?: string;
  [key: string]: unknown;
};

export type ChunkyCreateSessionOptions = {
  systemPrompt?: string;
  messages?: readonly unknown[];
  kbId?: string;
  kb_id?: string;
  family?: string;
  sourceId?: string;
  source_id?: string;
  taskId?: string;
  task_id?: string;
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
};

export type ChunkyCreateSessionResponse = {
  session_id: string;
  kb_attached?: boolean;
  chunks_committed?: number;
  [key: string]: unknown;
};

export type ChunkyForkSessionOptions = {
  taskId?: string;
  task_id?: string;
  family?: string;
  sourceId?: string;
  source_id?: string;
  inheritKv?: boolean;
  inherit_kv?: boolean;
};

export type ChunkyForkSessionResponse = {
  session_id: string;
  parent_id: string;
  chunks_committed?: number;
  task_id?: string | null;
  family?: string | null;
  [key: string]: unknown;
};

export type ChunkyDeleteSessionResponse = {
  ok: boolean;
  [key: string]: unknown;
};

export type PrefillMegachunkCommonOptions = {
  returnTensors?: boolean;
  writeToKb?: boolean;
  sourceId?: string;
  source_id?: string;
  taskId?: string;
  task_id?: string;
  groupId?: string;
  group_id?: string;
  compressKb?: boolean;
  compress_kb?: boolean;
  autoCalibrate?: boolean;
  auto_calibrate?: boolean;
};

export type PrefillMegachunkTraceRequest = PrefillMegachunkCommonOptions & {
  traceText: string;
  promptText: string;
};

export type PrefillMegachunkEncodedRequest = PrefillMegachunkCommonOptions & {
  encodedMegachunk: EncodedMegachunk;
};

export type PrefillMegachunkRequest = PrefillMegachunkTraceRequest | PrefillMegachunkEncodedRequest;

export type PrefillMegachunkResponse = {
  ok: boolean;
  megachunk_id: string;
  chunks_added: number;
  compression_ratio: number;
  encoded_megachunk?: EncodedMegachunk;
};

export type ChunkyToolResponseItem = {
  toolName: string;
  content: string;
};

export type ChunkyGenerateRequest = {
  messages?: readonly unknown[];
  resetConversation?: boolean;
  reset_conversation?: boolean;
  userText?: string;
  toolResponse?: string;
  toolName?: string;
  toolResponses?: readonly ChunkyToolResponseItem[];
  maxChunks?: number;
  maxTokens?: number;
  temperature?: number;
  topP?: number;
  greedy?: boolean;
  jacobi?: boolean;
  jacobiLockProb?: number;
  selfCorrect?: boolean;
  returnTensors?: boolean;
  compressToMegachunk?: boolean;
  taskId?: string;
  useTaskControls?: boolean;
  [key: string]: unknown;
};

export type ChunkyKbTelemetry = {
  kb_hits: number;
  mean_top1_score: number;
  chunks: number;
};

export type ChunkyGenerateResponse = {
  text: string;
  tool_calls: unknown[];
  reasoning_content?: string;
  token_ids?: number[];
  chunks_generated: number;
  stop_reason: string;
  session_id?: string;
  encoded_megachunk?: EncodedMegachunk;
  kb_telemetry?: ChunkyKbTelemetry;
  jacobi_iters?: number;
  jacobi_locked_frac?: number;
  revisions?: number;
  task_control_hit?: boolean;
  task_control_hits?: number;
  task_control_similarity?: number;
};

export type ChunkyKbQueryRequest = {
  queryText?: string;
  topK?: number;
  excludeSourceIds?: readonly string[];
  excludeGroupIds?: readonly string[];
  excludeTaskIds?: readonly string[];
};

export type ChunkyKbQueryHit = {
  record_id: number;
  ngram_order: number;
  score: number;
  admitted: boolean;
  source_id: string;
  group_id: string;
  task_id: string;
  source_chunk_idx: number;
  content_hash: string;
  text?: string;
  snippet?: string;
};

export type ChunkyKbQueryResponse = {
  ok: boolean;
  session_id: string;
  hits: ChunkyKbQueryHit[];
  telemetry: {
    kb_hits: number;
    admitted_hits: number;
    mean_top1_score: number;
    total_records: number;
    thresholds?: Record<string, number>;
  };
};

export type ChunkyKbPromoteRequest = {
  targetKbId?: string;
  sourceId?: string;
  groupId?: string;
  taskId?: string;
  persistPath?: string;
  rebuildIndices?: boolean;
  clearLocal?: boolean;
};

export type ChunkyKbPromoteResponse = {
  ok: boolean;
  session_id: string;
  promoted_records: number;
  target_kb_id?: string | null;
  target_total_records: number;
  persisted_path?: string;
};

export type ChunkyKbCalibrateRequest = {
  targetNegHitRate?: number;
  minThreshold?: number;
  negativeTexts?: readonly string[];
  centerProjections?: boolean;
  sampleTexts?: readonly string[];
};

export type ChunkyKbCalibrateResponse = {
  ok: boolean;
  session_id: string;
  calibrated: boolean;
  thresholds: Record<string, number>;
  site_thresholds?: Record<string, Record<string, number>>;
  report: Record<string, unknown>;
  projection_centering?: Record<string, unknown>;
};

export type ChunkyScoreOptionsRequest = {
  options: readonly string[];
  messages?: readonly unknown[];
  sessionId?: string;
  userText?: string;
  reasoning?: string;
  openReply?: boolean;
  kbId?: string;
  family?: string;
  sourceId?: string;
  taskId?: string;
  useTaskControls?: boolean;
};

export type ChunkyScoreOptionsResponse = {
  log_probs: number[];
  tokens?: number[];
  prompt_tokens?: number;
  chosen?: number;
  probabilities?: number[];
  model?: string;
  open_reply?: boolean;
  reasoning?: boolean;
};

export type ChunkyKbDocumentInput = {
  text: string;
  sourceId?: string;
  source_id?: string;
  taskId?: string;
  task_id?: string;
  groupId?: string;
  group_id?: string;
  promptText?: string;
  prompt_text?: string;
  metadata?: Record<string, unknown>;
};

export type ChunkyKbAttachOptions = {
  taskPrompt?: string;
  task_prompt?: string;
  replace?: boolean;
  compressKb?: boolean;
  compress_kb?: boolean;
  autoCalibrate?: boolean;
  auto_calibrate?: boolean;
};

export type ChunkyKbAttachResponse = {
  ok?: boolean;
  [key: string]: unknown;
};

export type ChunkyAdaptLocalRequest = {
  taskPrompt: string;
  supportEpisodes: readonly Record<string, unknown>[];
};

export type ChunkyAdaptLocalResponse = {
  ok?: boolean;
  [key: string]: unknown;
};

export class ChunkyClientError extends Error {
  readonly code: string;
  readonly status?: number;
  readonly url?: string;
  constructor(code: string, message: string, options?: { status?: number; url?: string; cause?: unknown }) {
    super(`${code}: ${message}`, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'ChunkyClientError';
    this.code = code;
    this.status = options?.status;
    this.url = options?.url;
  }
}

/** Normalize a `chunky` bridge base URL, stripping trailing slashes and any `/v1` suffix. */
export function normalizeChunkyEndpoint(endpoint: string): string {
  const trimmed = endpoint.trim().replace(/\/+$/, '').replace(/\/v1$/i, '');
  if (!trimmed) throw new ChunkyClientError('chunky-invalid-endpoint', 'chunky endpoint URL must be non-empty');
  return trimmed;
}

function isNonNegIntArray(value: unknown, minLen = 1): value is number[] {
  return Array.isArray(value)
    && value.length >= minLen
    && value.every(n => typeof n === 'number' && Number.isInteger(n) && n >= 0);
}

function isEncodedMegachunk(value: unknown): value is EncodedMegachunk {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  if (typeof obj.code_b64 !== 'string' || obj.code_b64.length === 0) return false;
  if (!isNonNegIntArray(obj.code_shape, 1)) return false;
  if (typeof obj.dtype !== 'string' || obj.dtype.length === 0) return false;
  if (obj.format !== undefined && (typeof obj.format !== 'string' || obj.format.length === 0)) return false;
  if (obj.byte_size !== undefined && (typeof obj.byte_size !== 'number' || !Number.isInteger(obj.byte_size) || obj.byte_size < 0)) return false;
  if (obj.pooled_b64 !== undefined && (typeof obj.pooled_b64 !== 'string' || obj.pooled_b64.length === 0)) return false;
  if (obj.pooled_shape !== undefined && !isNonNegIntArray(obj.pooled_shape, 1)) return false;
  return true;
}

/** Typed HTTP client for `chunky`'s native session, megachunk prefill, local KB and adaptation endpoints. */
export class ChunkySessionClient {
  readonly endpoint: string;
  private readonly apiKey?: string;
  private readonly headers?: Record<string, string>;
  private readonly timeoutMs?: number;
  private readonly fetchImpl: ChunkyFetch;

  constructor(options: ChunkyClientOptions) {
    this.endpoint = normalizeChunkyEndpoint(options.endpoint);
    this.apiKey = options.apiKey;
    this.headers = options.headers;
    this.timeoutMs = options.timeoutMs;
    this.fetchImpl = options.fetchImpl ?? fetchModel;
  }

  private buildHeaders(hasBody: boolean): Record<string, string> {
    return {
      ...(hasBody ? { 'content-type': 'application/json' } : {}),
      ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}),
      ...this.headers,
    };
  }

  private buildSignal(signal?: AbortSignal): AbortSignal | undefined {
    const timeout = this.timeoutMs !== undefined && this.timeoutMs > 0
      ? AbortSignal.timeout(this.timeoutMs)
      : undefined;
    if (signal && timeout) return AbortSignal.any([signal, timeout]);
    return signal ?? timeout;
  }

  private async requestJson<T>(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    body?: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<T> {
    const url = `${this.endpoint}${path}`;
    const hasBody = body !== undefined;
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method,
        headers: this.buildHeaders(hasBody),
        ...(hasBody ? { body: JSON.stringify(body) } : {}),
        ...(this.buildSignal(signal) ? { signal: this.buildSignal(signal) } : {}),
      });
    } catch (error) {
      throw new ChunkyClientError('chunky-transport-error', `${method} ${path} failed: ${error instanceof Error ? error.message : String(error)}`, {
        url,
        cause: error,
      });
    }
    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).slice(0, 1000);
      throw new ChunkyClientError('chunky-http-error', `${method} ${path} failed (${response.status}): ${detail || response.statusText}`, {
        status: response.status,
        url,
      });
    }
    try {
      return await response.json() as T;
    } catch (error) {
      throw new ChunkyClientError('chunky-invalid-json', `${method} ${path} returned non-JSON response`, {
        status: response.status,
        url,
        cause: error,
      });
    }
  }

  /** `GET /health` */
  async health(signal?: AbortSignal): Promise<ChunkyHealthResponse> {
    return this.requestJson<ChunkyHealthResponse>('GET', '/health', undefined, signal);
  }

  /** `POST /v1/chunky/sessions` -> `{"session_id": "..."}` */
  async createSession(opts?: ChunkyCreateSessionOptions, signal?: AbortSignal): Promise<ChunkyCreateSessionResponse> {
    const payload: Record<string, unknown> = {};
    if (opts) {
      for (const [key, value] of Object.entries(opts)) {
        if (value === undefined) continue;
        if (key === 'systemPrompt') payload.system_prompt = value;
        else if (key === 'kbId') payload.kb_id = value;
        else if (key === 'sourceId') payload.source_id = value;
        else if (key === 'taskId') payload.task_id = value;
        else payload[key] = value;
      }
    }
    const result = await this.requestJson<ChunkyCreateSessionResponse>('POST', '/v1/chunky/sessions', payload, signal);
    if (!result || typeof result.session_id !== 'string' || !result.session_id) {
      throw new ChunkyClientError('chunky-invalid-response', 'POST /v1/chunky/sessions returned no session_id');
    }
    return result;
  }

  /** `POST /v1/chunky/sessions/{id}/fork` -> `{"session_id": "...", "parent_id": "..."}` */
  async forkSession(
    sessionId: string,
    optsOrSignal?: ChunkyForkSessionOptions | AbortSignal,
    maybeSignal?: AbortSignal,
  ): Promise<ChunkyForkSessionResponse> {
    if (!sessionId) throw new ChunkyClientError('chunky-invalid-request', 'forkSession requires a non-empty sessionId');
    const isSignal = typeof AbortSignal !== 'undefined' && optsOrSignal instanceof AbortSignal;
    const opts: ChunkyForkSessionOptions | undefined = isSignal
      ? undefined
      : (optsOrSignal as ChunkyForkSessionOptions | undefined);
    const signal: AbortSignal | undefined = isSignal ? (optsOrSignal as AbortSignal) : maybeSignal;
    const payload: Record<string, unknown> = {};
    if (opts) {
      const taskId = opts.task_id ?? opts.taskId;
      const sourceId = opts.source_id ?? opts.sourceId;
      const inheritKv = opts.inherit_kv ?? opts.inheritKv;
      if (taskId !== undefined) payload.task_id = taskId;
      if (opts.family !== undefined) payload.family = opts.family;
      if (sourceId !== undefined) payload.source_id = sourceId;
      if (inheritKv !== undefined) payload.inherit_kv = inheritKv;
    }
    const result = await this.requestJson<ChunkyForkSessionResponse>(
      'POST',
      `/v1/chunky/sessions/${encodeURIComponent(sessionId)}/fork`,
      payload,
      signal,
    );
    if (!result || typeof result.session_id !== 'string' || !result.session_id) {
      throw new ChunkyClientError('chunky-invalid-response', 'forkSession returned no session_id');
    }
    return result;
  }

  /** `DELETE /v1/chunky/sessions/{id}` -> `{"ok": true}` */
  async deleteSession(sessionId: string, signal?: AbortSignal): Promise<ChunkyDeleteSessionResponse> {
    if (!sessionId) throw new ChunkyClientError('chunky-invalid-request', 'deleteSession requires a non-empty sessionId');
    return this.requestJson<ChunkyDeleteSessionResponse>(
      'DELETE',
      `/v1/chunky/sessions/${encodeURIComponent(sessionId)}`,
      undefined,
      signal,
    );
  }

  /**
   * `POST /v1/chunky/sessions/{id}/prefill_megachunk`
   *
   * Supports BOTH:
   * - Raw trace + goal encoding: `{ traceText, promptText, returnTensors?, writeToKb? }`
   * - Direct ~9 KB/megachunk latent tensor handoff: `{ encodedMegachunk, writeToKb?, returnTensors? }`
   */
  async prefillMegachunk(
    sessionId: string,
    req: PrefillMegachunkRequest,
    signal?: AbortSignal,
  ): Promise<PrefillMegachunkResponse> {
    if (!sessionId) throw new ChunkyClientError('chunky-invalid-request', 'prefillMegachunk requires a non-empty sessionId');
    const sourceId = req.source_id ?? req.sourceId;
    const taskId = req.task_id ?? req.taskId;
    const groupId = req.group_id ?? req.groupId;
    const compressKb = req.compress_kb ?? req.compressKb;
    const autoCalibrate = req.auto_calibrate ?? req.autoCalibrate;
    const extraFields: Record<string, unknown> = {
      ...(sourceId !== undefined ? { source_id: sourceId } : {}),
      ...(taskId !== undefined ? { task_id: taskId } : {}),
      ...(groupId !== undefined ? { group_id: groupId } : {}),
      ...(compressKb !== undefined ? { compress_kb: compressKb } : {}),
      ...(autoCalibrate !== undefined ? { auto_calibrate: autoCalibrate } : {}),
    };
    let payload: Record<string, unknown>;
    if ('encodedMegachunk' in req && req.encodedMegachunk !== undefined) {
      if (!isEncodedMegachunk(req.encodedMegachunk)) {
        throw new ChunkyClientError(
          'chunky-invalid-request',
          'encodedMegachunk must include code_b64, code_shape, and dtype (optional: format, byte_size, pooled_b64, pooled_shape)',
        );
      }
      payload = {
        encoded_megachunk: req.encodedMegachunk,
        write_to_kb: req.writeToKb === true,
        ...(req.returnTensors !== undefined ? { return_tensors: req.returnTensors } : {}),
        ...extraFields,
      };
    } else if ('traceText' in req && typeof req.traceText === 'string') {
      payload = {
        trace_text: req.traceText,
        prompt_text: req.promptText ?? '',
        return_tensors: req.returnTensors === true,
        write_to_kb: req.writeToKb === true,
        ...extraFields,
      };
    } else {
      throw new ChunkyClientError('chunky-invalid-request', 'prefillMegachunk requires either { traceText, promptText } or { encodedMegachunk }');
    }
    const result = await this.requestJson<PrefillMegachunkResponse>(
      'POST',
      `/v1/chunky/sessions/${encodeURIComponent(sessionId)}/prefill_megachunk`,
      payload,
      signal,
    );
    if (!result || result.ok !== true || typeof result.megachunk_id !== 'string' || typeof result.chunks_added !== 'number') {
      throw new ChunkyClientError('chunky-invalid-response', 'prefill_megachunk returned an invalid megachunk receipt');
    }
    return result;
  }

  /** `POST /v1/chunky/sessions/{id}/generate` (supports `messages`, `userText`, `toolResponse`, or `toolResponses`). */
  async generate(
    sessionId: string,
    req: ChunkyGenerateRequest,
    signal?: AbortSignal,
  ): Promise<ChunkyGenerateResponse> {
    if (!sessionId) throw new ChunkyClientError('chunky-invalid-request', 'generate requires a non-empty sessionId');
    const {
      messages,
      resetConversation,
      reset_conversation,
      userText,
      toolResponse,
      toolName,
      toolResponses,
      maxChunks,
      maxTokens,
      topP,
      jacobiLockProb,
      selfCorrect,
      returnTensors,
      compressToMegachunk,
      taskId,
      useTaskControls,
      ...rest
    } = req;
    const hasMessages = Array.isArray(messages) && messages.length > 0;
    const hasToolList = Array.isArray(toolResponses) && toolResponses.length > 0;
    const effectiveResetConversation = reset_conversation ?? resetConversation;
    if (hasMessages && (userText || toolResponse || hasToolList)) {
      throw new ChunkyClientError('chunky-invalid-request', 'generate accepts either messages or userText/toolResponse, not both');
    }
    if (userText && (toolResponse || hasToolList)) {
      throw new ChunkyClientError('chunky-invalid-request', 'generate accepts either userText or toolResponse, not both');
    }
    if (toolResponse && hasToolList) {
      throw new ChunkyClientError('chunky-invalid-request', 'generate accepts either toolResponse or toolResponses, not both');
    }
    const payload: Record<string, unknown> = {
      ...rest,
      ...(hasMessages ? { messages: [...messages] } : {}),
      ...(effectiveResetConversation !== undefined ? { reset_conversation: effectiveResetConversation } : {}),
      ...(userText !== undefined ? { user_text: userText } : {}),
      ...(toolResponse !== undefined ? { tool_response: toolResponse } : {}),
      ...(toolName !== undefined ? { tool_name: toolName } : {}),
      ...(hasToolList
        ? {
            tool_responses: toolResponses.map(item => ({
              tool_name: item.toolName || 'tool',
              content: item.content,
            })),
          }
        : {}),
      ...(maxChunks !== undefined ? { max_chunks: maxChunks } : {}),
      ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
      ...(topP !== undefined ? { top_p: topP } : {}),
      ...(jacobiLockProb !== undefined ? { jacobi_lock_prob: jacobiLockProb } : {}),
      ...(selfCorrect !== undefined ? { self_correct: selfCorrect } : {}),
      ...(returnTensors !== undefined ? { return_tensors: returnTensors } : {}),
      ...(compressToMegachunk !== undefined ? { compress_to_megachunk: compressToMegachunk } : {}),
      ...(taskId !== undefined ? { task_id: taskId } : {}),
      ...(useTaskControls !== undefined ? { use_task_controls: useTaskControls } : {}),
    };
    const raw = await this.requestJson<ChunkyGenerateResponse>(
      'POST',
      `/v1/chunky/sessions/${encodeURIComponent(sessionId)}/generate`,
      payload,
      signal,
    );
    const kbTelemetry = raw.kb_telemetry && typeof raw.kb_telemetry === 'object'
      ? {
          kb_hits: Number(raw.kb_telemetry.kb_hits ?? 0),
          mean_top1_score: Number(raw.kb_telemetry.mean_top1_score ?? 0),
          chunks: Number(raw.kb_telemetry.chunks ?? raw.chunks_generated ?? 0),
        }
      : undefined;
    return {
      ...raw,
      ...(kbTelemetry ? { kb_telemetry: kbTelemetry } : {}),
      ...(typeof raw.jacobi_iters === 'number' ? { jacobi_iters: raw.jacobi_iters } : {}),
      ...(typeof raw.jacobi_locked_frac === 'number' ? { jacobi_locked_frac: raw.jacobi_locked_frac } : {}),
    };
  }

  /** `POST /v1/chunky/sessions/{id}/kb/query` — query live local+shared differentiable KB. */
  async queryKb(
    sessionId: string,
    req: ChunkyKbQueryRequest,
    signal?: AbortSignal,
  ): Promise<ChunkyKbQueryResponse> {
    if (!sessionId) throw new ChunkyClientError('chunky-invalid-request', 'queryKb requires a non-empty sessionId');
    const payload: Record<string, unknown> = {
      ...(req.queryText !== undefined ? { query_text: req.queryText } : {}),
      ...(req.topK !== undefined ? { top_k: req.topK } : {}),
      ...(req.excludeSourceIds ? { exclude_source_ids: [...req.excludeSourceIds] } : {}),
      ...(req.excludeGroupIds ? { exclude_group_ids: [...req.excludeGroupIds] } : {}),
      ...(req.excludeTaskIds ? { exclude_task_ids: [...req.excludeTaskIds] } : {}),
    };
    return this.requestJson<ChunkyKbQueryResponse>(
      'POST',
      `/v1/chunky/sessions/${encodeURIComponent(sessionId)}/kb/query`,
      payload,
      signal,
    );
  }

  /** `POST /v1/chunky/sessions/{id}/kb/promote` — promote verified local KB into durable named/global bank. */
  async promoteKb(
    sessionId: string,
    req: ChunkyKbPromoteRequest = {},
    signal?: AbortSignal,
  ): Promise<ChunkyKbPromoteResponse> {
    if (!sessionId) throw new ChunkyClientError('chunky-invalid-request', 'promoteKb requires a non-empty sessionId');
    const payload: Record<string, unknown> = {
      ...(req.targetKbId !== undefined ? { target_kb_id: req.targetKbId } : {}),
      ...(req.sourceId !== undefined ? { source_id: req.sourceId } : {}),
      ...(req.groupId !== undefined ? { group_id: req.groupId } : {}),
      ...(req.taskId !== undefined ? { task_id: req.taskId } : {}),
      ...(req.persistPath !== undefined ? { persist_path: req.persistPath } : {}),
      ...(req.rebuildIndices !== undefined ? { rebuild_indices: req.rebuildIndices } : {}),
      ...(req.clearLocal !== undefined ? { clear_local: req.clearLocal } : {}),
    };
    return this.requestJson<ChunkyKbPromoteResponse>(
      'POST',
      `/v1/chunky/sessions/${encodeURIComponent(sessionId)}/kb/promote`,
      payload,
      signal,
    );
  }

  /** `POST /v1/chunky/sessions/{id}/kb/calibrate` — run split-conformal KB threshold calibration. */
  async calibrateKb(
    sessionId: string,
    req: ChunkyKbCalibrateRequest = {},
    signal?: AbortSignal,
  ): Promise<ChunkyKbCalibrateResponse> {
    if (!sessionId) throw new ChunkyClientError('chunky-invalid-request', 'calibrateKb requires a non-empty sessionId');
    const payload: Record<string, unknown> = {
      ...(req.targetNegHitRate !== undefined ? { target_neg_hit_rate: req.targetNegHitRate } : {}),
      ...(req.minThreshold !== undefined ? { min_threshold: req.minThreshold } : {}),
      ...(req.negativeTexts !== undefined ? { negative_texts: [...req.negativeTexts] } : {}),
      ...(req.centerProjections !== undefined ? { center_projections: req.centerProjections } : {}),
      ...(req.sampleTexts !== undefined ? { sample_texts: [...req.sampleTexts] } : {}),
    };
    return this.requestJson<ChunkyKbCalibrateResponse>(
      'POST',
      `/v1/chunky/sessions/${encodeURIComponent(sessionId)}/kb/calibrate`,
      payload,
      signal,
    );
  }

  /** `POST /v1/natlang/score` — teacher-forced option log-probability scoring for NatLang `decide`. */
  async scoreOptions(
    req: ChunkyScoreOptionsRequest,
    signal?: AbortSignal,
  ): Promise<ChunkyScoreOptionsResponse> {
    if (!Array.isArray(req.options) || req.options.length === 0) {
      throw new ChunkyClientError('chunky-invalid-request', 'scoreOptions requires a non-empty options array');
    }
    const payload: Record<string, unknown> = {
      options: [...req.options],
      ...(req.messages !== undefined ? { messages: [...req.messages] } : {}),
      ...(req.sessionId !== undefined ? { session_id: req.sessionId } : {}),
      ...(req.userText !== undefined ? { user_text: req.userText } : {}),
      ...(req.reasoning !== undefined ? { reasoning: req.reasoning } : {}),
      ...(req.openReply !== undefined ? { open_reply: req.openReply } : {}),
      ...(req.kbId !== undefined ? { kb_id: req.kbId } : {}),
      ...(req.family !== undefined ? { family: req.family } : {}),
      ...(req.sourceId !== undefined ? { source_id: req.sourceId } : {}),
      ...(req.taskId !== undefined ? { task_id: req.taskId } : {}),
      ...(req.useTaskControls !== undefined ? { use_task_controls: req.useTaskControls } : {}),
    };
    const result = await this.requestJson<ChunkyScoreOptionsResponse>('POST', '/v1/natlang/score', payload, signal);
    if (
      !result
      || !Array.isArray(result.log_probs)
      || result.log_probs.length !== req.options.length
      || !result.log_probs.every(v => typeof v === 'number' && Number.isFinite(v))
    ) {
      throw new ChunkyClientError('chunky-invalid-response', 'POST /v1/natlang/score returned invalid log_probs');
    }
    return result;
  }

  /** `POST /v1/chunky/sessions/{id}/kb/attach` -> `{"documents": [{"text": ..., "source_id": ..., "task_id"?: ..., "group_id"?: ..., "prompt_text"?: ...}], "task_prompt"?: ..., "replace"?: ...}` */
  async attachLocalKb(
    sessionId: string,
    documents: readonly ChunkyKbDocumentInput[],
    optsOrSignal?: ChunkyKbAttachOptions | AbortSignal,
    maybeSignal?: AbortSignal,
  ): Promise<ChunkyKbAttachResponse> {
    if (!sessionId) throw new ChunkyClientError('chunky-invalid-request', 'attachLocalKb requires a non-empty sessionId');
    const isSignal = typeof AbortSignal !== 'undefined' && optsOrSignal instanceof AbortSignal;
    const opts: ChunkyKbAttachOptions | undefined = isSignal
      ? undefined
      : (optsOrSignal as ChunkyKbAttachOptions | undefined);
    const signal: AbortSignal | undefined = isSignal ? (optsOrSignal as AbortSignal) : maybeSignal;
    const serialized = documents.map((doc, index) => {
      const taskId = doc.task_id ?? doc.taskId;
      const groupId = doc.group_id ?? doc.groupId;
      const promptText = doc.prompt_text ?? doc.promptText;
      return {
        text: doc.text,
        source_id: doc.source_id ?? doc.sourceId ?? `doc-${index + 1}`,
        ...(taskId !== undefined ? { task_id: taskId } : {}),
        ...(groupId !== undefined ? { group_id: groupId } : {}),
        ...(promptText !== undefined ? { prompt_text: promptText } : {}),
        ...(doc.metadata ? { metadata: doc.metadata } : {}),
      };
    });
    const taskPrompt = opts?.task_prompt ?? opts?.taskPrompt;
    const compressKb = opts?.compress_kb ?? opts?.compressKb;
    const autoCalibrate = opts?.auto_calibrate ?? opts?.autoCalibrate;
    const payload: Record<string, unknown> = {
      documents: serialized,
      ...(taskPrompt !== undefined ? { task_prompt: taskPrompt } : {}),
      ...(opts?.replace !== undefined ? { replace: opts.replace } : {}),
      ...(compressKb !== undefined ? { compress_kb: compressKb } : {}),
      ...(autoCalibrate !== undefined ? { auto_calibrate: autoCalibrate } : {}),
    };
    return this.requestJson<ChunkyKbAttachResponse>(
      'POST',
      `/v1/chunky/sessions/${encodeURIComponent(sessionId)}/kb/attach`,
      payload,
      signal,
    );
  }

  /** `POST /v1/chunky/sessions/{id}/adapt/local` -> `{"task_prompt": ..., "support_episodes": [...]}` */
  async adaptLocal(
    sessionId: string,
    req: ChunkyAdaptLocalRequest,
    signal?: AbortSignal,
  ): Promise<ChunkyAdaptLocalResponse> {
    if (!sessionId) throw new ChunkyClientError('chunky-invalid-request', 'adaptLocal requires a non-empty sessionId');
    return this.requestJson<ChunkyAdaptLocalResponse>(
      'POST',
      `/v1/chunky/sessions/${encodeURIComponent(sessionId)}/adapt/local`,
      {
        task_prompt: req.taskPrompt,
        support_episodes: req.supportEpisodes,
      },
      signal,
    );
  }
}

// ---------------------------------------------------------------------------
// Subagent Trace Formatting (for query-aware megachunk encoding)
// ---------------------------------------------------------------------------

export type SubagentTraceToolCall = {
  name: string;
  arguments?: unknown;
  outcome?: string;
  observation?: unknown;
  diagnostics?: readonly string[];
};

export type SubagentTraceTurn = {
  turn?: number;
  reasoning?: string;
  content?: string;
  toolCalls?: readonly SubagentTraceToolCall[];
  observations?: readonly string[];
  messages?: readonly { role: string; content?: unknown; name?: string }[];
};

export type SubagentTraceInput = {
  name: string;
  definitionId?: string;
  callId?: string;
  signature?: string;
  params?: readonly ChunkyInvocationParam[];
  returns?: string;
  instructions?: string;
  args?: Record<string, unknown> | readonly unknown[];
  turns?: readonly SubagentTraceTurn[];
  events?: readonly Record<string, unknown>[];
  outcome?: string;
  detail?: string;
  returnValue?: unknown;
  hasReturnValue?: boolean;
};

export type FormatSubagentTraceOptions = {
  /** Maximum total serialized character budget (default 32000). */
  maxChars?: number;
  /** Maximum characters kept per tool observation / turn text (default 2000). */
  maxStepChars?: number;
  /** Maximum characters kept for the serialized return value (default 4000). */
  maxReturnChars?: number;
};

function safeCompactValue(value: unknown, maxChars: number): string {
  if (typeof value === 'string') {
    const clean = value.trim();
    return clean.length <= maxChars ? clean : `${clean.slice(0, Math.max(0, maxChars - 15))}...[truncated]`;
  }
  let text: string;
  try {
    text = JSON.stringify(value);
  } catch {
    text = String(value);
  }
  if (text === undefined) return 'undefined';
  return text.length <= maxChars ? text : `${text.slice(0, Math.max(0, maxChars - 15))}...[truncated]`;
}

function formatSignature(childTrace: SubagentTraceInput): string {
  if (childTrace.signature && childTrace.signature.trim()) return childTrace.signature.trim();
  const params = childTrace.params
    ? childTrace.params.map(p => `${p.name}: ${p.type}`).join(', ')
    : '';
  const ret = childTrace.returns ? ` -> ${childTrace.returns}` : '';
  return `${childTrace.name}(${params})${ret}`;
}

function formatArgsBlock(childTrace: SubagentTraceInput, maxStepChars: number): string | null {
  if (childTrace.params && childTrace.params.length > 0) {
    return childTrace.params
      .map(p => `- ${p.name} (${p.type}): ${safeCompactValue(p.value, maxStepChars)}`)
      .join('\n');
  }
  if (childTrace.args !== undefined) {
    if (Array.isArray(childTrace.args)) {
      if (!childTrace.args.length) return null;
      return childTrace.args.map((v, idx) => `- arg${idx}: ${safeCompactValue(v, maxStepChars)}`).join('\n');
    }
    const entries = Object.entries(childTrace.args);
    if (!entries.length) return null;
    return entries.map(([k, v]) => `- ${k}: ${safeCompactValue(v, maxStepChars)}`).join('\n');
  }
  return null;
}

function extractEventSteps(events: readonly Record<string, unknown>[], maxStepChars: number): string[] {
  const lines: string[] = [];
  let stepIndex = 0;
  for (const event of events) {
    const kind = event.kind;
    if (kind === 'action') {
      stepIndex += 1;
      const toolName = typeof event.name === 'string' ? event.name : 'tool';
      const argsText = event.arguments !== undefined ? safeCompactValue(event.arguments, Math.min(maxStepChars, 800)) : '{}';
      const outcome = typeof event.outcome === 'string' ? event.outcome : 'ok';
      const resultText = typeof event.result_text === 'string' ? safeCompactValue(event.result_text, maxStepChars) : '';
      const diags = Array.isArray(event.diagnostics) && event.diagnostics.length
        ? ` diagnostics=${JSON.stringify(event.diagnostics)}`
        : '';
      lines.push(`Step ${stepIndex} [${toolName}] args=${argsText} -> (${outcome}${diags}) ${resultText}`.trim());
    } else if (kind === 'effect' && event.phase === 'requested') {
      stepIndex += 1;
      const cap = typeof event.capability === 'string' ? event.capability : 'effect';
      lines.push(`Step ${stepIndex} [effect:${cap}] ${safeCompactValue(event.arguments ?? event.request ?? {}, Math.min(maxStepChars, 600))}`);
    } else if (kind === 'decision_readout' && event.phase === 'scored') {
      stepIndex += 1;
      const options = Array.isArray(event.options) ? event.options : [];
      const chosen = typeof event.chosen === 'number' ? options[event.chosen] : undefined;
      lines.push(`Step ${stepIndex} [decision_readout] chosen=${safeCompactValue(chosen, 400)}`);
    } else if (kind === 'scope_failure') {
      stepIndex += 1;
      lines.push(`Step ${stepIndex} [scope_failure] ${safeCompactValue(event.failure_kind ?? event.detail ?? event, 400)}`);
    }
  }
  return lines;
}

function extractTurnSteps(turns: readonly SubagentTraceTurn[], maxStepChars: number): string[] {
  const lines: string[] = [];
  for (let i = 0; i < turns.length; i += 1) {
    const turn = turns[i]!;
    const turnNum = turn.turn ?? i + 1;
    const parts: string[] = [];
    if (turn.reasoning && turn.reasoning.trim()) {
      parts.push(`thought: ${safeCompactValue(turn.reasoning, maxStepChars)}`);
    }
    if (turn.content && turn.content.trim()) {
      parts.push(`assistant: ${safeCompactValue(turn.content, maxStepChars)}`);
    }
    if (turn.toolCalls?.length) {
      for (const call of turn.toolCalls) {
        const args = call.arguments !== undefined ? safeCompactValue(call.arguments, Math.min(maxStepChars, 800)) : '{}';
        const outcome = call.outcome ? ` (${call.outcome})` : '';
        const obs = call.observation !== undefined ? ` -> ${safeCompactValue(call.observation, maxStepChars)}` : '';
        parts.push(`tool ${call.name}(${args})${outcome}${obs}`);
      }
    }
    if (turn.observations?.length) {
      for (const obs of turn.observations) {
        parts.push(`observation: ${safeCompactValue(obs, maxStepChars)}`);
      }
    }
    if (turn.messages?.length) {
      for (const msg of turn.messages) {
        // Explicitly strip redundant host system prompt boilerplate.
        if (msg.role === 'system') continue;
        const label = msg.name ? `${msg.role}:${msg.name}` : msg.role;
        parts.push(`${label}: ${safeCompactValue(msg.content ?? '', maxStepChars)}`);
      }
    }
    if (parts.length) {
      lines.push(`Turn ${turnNum}:\n  ${parts.join('\n  ')}`);
    }
  }
  return lines;
}

/**
 * Serialize a completed NatLang child lambda/subagent invocation (signature, args, turns/tool calls/observations,
 * final typed return value) into compact structured text ready for `chunky`'s query-aware megachunk encoder,
 * excluding redundant host system boilerplate.
 */
export function formatSubagentTraceForMegachunk(
  childTrace: SubagentTraceInput,
  options: FormatSubagentTraceOptions = {},
): string {
  const maxChars = options.maxChars ?? 32_000;
  const maxStepChars = options.maxStepChars ?? 2_000;
  const maxReturnChars = options.maxReturnChars ?? 4_000;

  const sections: string[] = [];
  sections.push(`[Subagent] ${formatSignature(childTrace)}`);
  if (childTrace.definitionId && childTrace.definitionId !== childTrace.name) {
    sections.push(`[Definition] ${childTrace.definitionId}`);
  }
  if (childTrace.instructions && childTrace.instructions.trim()) {
    sections.push(`[Instructions]\n${safeCompactValue(childTrace.instructions, maxStepChars)}`);
  }
  const argsBlock = formatArgsBlock(childTrace, maxStepChars);
  if (argsBlock) {
    sections.push(`[Arguments]\n${argsBlock}`);
  }

  const traceLines: string[] = [];
  if (childTrace.turns && childTrace.turns.length > 0) {
    traceLines.push(...extractTurnSteps(childTrace.turns, maxStepChars));
  }
  if (childTrace.events && childTrace.events.length > 0) {
    traceLines.push(...extractEventSteps(childTrace.events, maxStepChars));
  }
  if (traceLines.length > 0) {
    sections.push(`[Trace]\n${traceLines.join('\n')}`);
  }

  const outcomeLabel = childTrace.outcome ?? (childTrace.hasReturnValue ? 'done' : 'completed');
  const hasValue = childTrace.hasReturnValue ?? childTrace.returnValue !== undefined;
  const returnLines: string[] = [];
  if (hasValue) {
    returnLines.push(safeCompactValue(childTrace.returnValue, maxReturnChars));
  }
  if (childTrace.detail && childTrace.detail.trim() && childTrace.detail.trim() !== outcomeLabel) {
    returnLines.push(`detail: ${safeCompactValue(childTrace.detail, 600)}`);
  }
  sections.push(`[Return] (${outcomeLabel})\n${returnLines.length ? returnLines.join('\n') : '(no return value)'}`);

  const full = sections.join('\n\n');
  if (full.length <= maxChars) return full;

  // Preserve header + return value when truncating long traces.
  const returnSection = sections[sections.length - 1]!;
  const headBudget = Math.max(256, maxChars - returnSection.length - 32);
  const head = sections.slice(0, -1).join('\n\n').slice(0, headBudget);
  return `${head}\n...[trace truncated]\n\n${returnSection}`;
}
