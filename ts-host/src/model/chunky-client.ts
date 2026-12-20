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
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
};

export type ChunkyCreateSessionResponse = {
  session_id: string;
  [key: string]: unknown;
};

export type ChunkyForkSessionResponse = {
  session_id: string;
  parent_id: string;
  [key: string]: unknown;
};

export type ChunkyDeleteSessionResponse = {
  ok: boolean;
  [key: string]: unknown;
};

export type PrefillMegachunkTraceRequest = {
  traceText: string;
  promptText: string;
  returnTensors?: boolean;
  writeToKb?: boolean;
};

export type PrefillMegachunkEncodedRequest = {
  encodedMegachunk: EncodedMegachunk;
  returnTensors?: boolean;
  writeToKb?: boolean;
};

export type PrefillMegachunkRequest = PrefillMegachunkTraceRequest | PrefillMegachunkEncodedRequest;

export type PrefillMegachunkResponse = {
  ok: boolean;
  megachunk_id: string;
  chunks_added: number;
  compression_ratio: number;
  encoded_megachunk?: EncodedMegachunk;
};

export type ChunkyGenerateRequest = {
  userText: string;
  maxChunks?: number;
  returnTensors?: boolean;
  [key: string]: unknown;
};

export type ChunkyGenerateResponse = {
  text: string;
  tool_calls: unknown[];
  chunks_generated: number;
  stop_reason: string;
  encoded_megachunk?: EncodedMegachunk;
};

export type ChunkyKbDocumentInput = {
  text: string;
  sourceId?: string;
  source_id?: string;
  metadata?: Record<string, unknown>;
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
  async forkSession(sessionId: string, signal?: AbortSignal): Promise<ChunkyForkSessionResponse> {
    if (!sessionId) throw new ChunkyClientError('chunky-invalid-request', 'forkSession requires a non-empty sessionId');
    const result = await this.requestJson<ChunkyForkSessionResponse>(
      'POST',
      `/v1/chunky/sessions/${encodeURIComponent(sessionId)}/fork`,
      {},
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
      };
    } else if ('traceText' in req && typeof req.traceText === 'string') {
      payload = {
        trace_text: req.traceText,
        prompt_text: req.promptText ?? '',
        return_tensors: req.returnTensors === true,
        write_to_kb: req.writeToKb === true,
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

  /** `POST /v1/chunky/sessions/{id}/generate` */
  async generate(
    sessionId: string,
    req: ChunkyGenerateRequest,
    signal?: AbortSignal,
  ): Promise<ChunkyGenerateResponse> {
    if (!sessionId) throw new ChunkyClientError('chunky-invalid-request', 'generate requires a non-empty sessionId');
    const { userText, maxChunks, returnTensors, ...rest } = req;
    const payload: Record<string, unknown> = {
      ...rest,
      user_text: userText,
      ...(maxChunks !== undefined ? { max_chunks: maxChunks } : {}),
      ...(returnTensors !== undefined ? { return_tensors: returnTensors } : {}),
    };
    return this.requestJson<ChunkyGenerateResponse>(
      'POST',
      `/v1/chunky/sessions/${encodeURIComponent(sessionId)}/generate`,
      payload,
      signal,
    );
  }

  /** `POST /v1/chunky/sessions/{id}/kb/attach` -> `{"documents": [{"text": ..., "source_id": ...}]}` */
  async attachLocalKb(
    sessionId: string,
    documents: readonly ChunkyKbDocumentInput[],
    signal?: AbortSignal,
  ): Promise<ChunkyKbAttachResponse> {
    if (!sessionId) throw new ChunkyClientError('chunky-invalid-request', 'attachLocalKb requires a non-empty sessionId');
    const serialized = documents.map((doc, index) => ({
      text: doc.text,
      source_id: doc.source_id ?? doc.sourceId ?? `doc-${index + 1}`,
      ...(doc.metadata ? { metadata: doc.metadata } : {}),
    }));
    return this.requestJson<ChunkyKbAttachResponse>(
      'POST',
      `/v1/chunky/sessions/${encodeURIComponent(sessionId)}/kb/attach`,
      { documents: serialized },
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
