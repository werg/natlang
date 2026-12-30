import { modelConnectionAttemptTimeout } from './node-connection-policy.js';
import { modelTools, publicSchema } from './tool-schema.js';
export { modelTools, publicSchema } from './tool-schema.js';
/**
 * The one chat-completions adapter between the runtime's model turns and an OpenAI-style chat endpoint, shared by
 * every host. A transport only moves a request body to a model and yields what comes back: streamed chunks, or one
 * whole response from an endpoint that does not stream. Everything else lives here: request building, tool-name
 * aliases, assembling streamed deltas into one response, decoding tool calls, truncation, the malformed-call retry,
 * and token accounting.
 */
import type { DecisionScorer, ModelContentPart, ModelTurn, ModelTurnDelta, ModelTurnOptions, ModelTurnRequest } from '../protocol/model.js';
import { nativeProtocolFailure } from '../native/native-protocol.js';
import { runtimePartsToText, type RuntimeContentPart } from '../native/neuralese.js';
import { SECOND_THINK_CLOSE, secondThinkClose, TOOL_MARKUP } from '../native/tool-markup.js';
import { parseNativeXmlCalls } from './native-xml-calls.js';
import { promptLogprobRequest, scoresFromPromptLogprobs, type PromptLogprobResponse } from './decision-scoring.js';
import { perRequestLora } from './lora-scales.js';
import { NATIVE_XML_POLICY_SHA256 } from './native-xml-policy.js';

type Json = Record<string, unknown>;
/** Streamed chunks (`chat.completion.chunk`), or a single complete `chat.completion` body. */
/** Unwrap exact provider error records shared by completion and native services. */
export function providerErrorBody(body: unknown): Record<string, unknown> | undefined {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return undefined;
  const root=body as Record<string, unknown>, nested=root.error;
  return nested && typeof nested === 'object' && !Array.isArray(nested) ? nested as Record<string, unknown> : root;
}

/** One HTTP failure shape for chat and scoring, including the provider's operational identifiers. */
export function modelHttpError(status: number, headers: Headers, text: string, label = 'model'): Error {
  let body: unknown;
  try { body = JSON.parse(text); } catch { body = undefined; }
  const errorBody = providerErrorBody(body) ?? {};
  return Object.assign(new Error(label + ' HTTP ' + status + ': ' + text.slice(0, 2000)), {
    status, headers,
    ...(typeof errorBody.code === 'string' ? { providerCode: errorBody.code } : {}),
    ...(typeof errorBody.provider_retryable === 'boolean' ? { providerRetryable: errorBody.provider_retryable } :
      typeof errorBody.providerRetryable === 'boolean' ? { providerRetryable: errorBody.providerRetryable } : {}),
    ...(Number.isFinite(errorBody.retry_after_ms) ? { retry_after_ms: errorBody.retry_after_ms } : {}),
    ...(Number.isFinite(errorBody.retry_after) ? { retry_after: errorBody.retry_after } : {}),
  });
}

export type ChatTransport = (body: Json, signal?: AbortSignal, meta?: ChatRequestMeta) => Promise<AsyncIterable<Json> | Json>;
/**
 * What a scheduling transport (model/scheduler.ts) may know about a request without reading its body: the call it
 * belongs to, and a hook for what the scheduler decided. Never sent to the model. A plain transport ignores it.
 */
export type ChatRequestMeta = { invocation_id?: string; /** Re-sends of one turn count up from 0. */ retry?: number;
  /** The turn samples a reasoned decision readout's reasoning (`ModelTurnRequest.decision_reasoning`): recorders keep it. */
  decision_reasoning?: { index: number; samples: number };
  /** Turn number within the invocation, when the caller knows it (the scheduler counts requests otherwise). */ turn?: number;
  /** Requests with the same group are sent next to each other (default: the request's system message). */ group?: string;
  onScheduled?: (info: ScheduledInfo) => void;
  /**
   * The turn's delta observer (`ModelTurnOptions.onDelta`, tool aliases already undone). A transport that returns a
   * stream leaves it alone (the adapter assembles the stream and emits); a transport that assembles a stream itself, to
   * post-process the body, passes it to `assembleChatCompletion`.
   */
  onDelta?: (delta: ModelTurnDelta) => void };
/** A scheduler's record of one request (see `ScheduleInfo` in scheduler.ts). */
export type ScheduledInfo = { batch_id: string; batch_size: number; in_flight: number; queue_wait_ms: number;
  priority: 'running' | 'new' };

export type ChatExchange = { request: ModelTurnRequest; wireRequest: Json; wireResponse: Json };
export type ChatTurnStats = { durationMs: number; promptTokens: number | null; completionTokens: number | null;
  cachedTokens: number | null; retries: number; scheduling?: TurnScheduling };
/** How the scheduler handled a turn's requests: the last request's batch, queue wait summed over retries. */
export type TurnScheduling = { batch_id: string; batch_size: number; in_flight: number; queue_wait_ms: number; priority: 'running' | 'new' };
export type ChatCompletionOptions = {
  /** Extra request fields (sampling settings, template arguments). */
  request?: Json;
  /** Runtime tool name -> name the model is shown. */
  toolAliases?: Record<string, string>;
  /** Called with detached snapshots of each request and its (assembled) response. */
  onExchange?: (exchange: ChatExchange) => void | Promise<void>;
  /** Called immediately before every underlying ChatTransport invocation, including malformed-call retries. */
  onRequestStart?: (request: ModelTurnRequest, retryIndex: number) => void | Promise<void>;
  /** Called once per turn with its token counts and duration. */
  onTurn?: (stats: ChatTurnStats) => void;
  /**
   * The transport carries weight adapters (`x_natlang_adapters`, a native-state server). Other transports refuse a
   * request that names adapters instead of sending a field the server would ignore, unless `loraIndex` maps them
   * to llama.cpp per-request `lora` scales.
   */
  adapters?: boolean;
  /** Loaded llama.cpp LoRA adapter index (artifact ID -> slot index) for per-request `request.adapters` mapping. */
  loraIndex?: ReadonlyMap<string, number> | (() => ReadonlyMap<string, number>);
  /** The transport accepts per-request Shared-Basis LoRA `shared_basis_cores` via `x_natlang_adapters` (llama-server / wllama `natlang-b12102+`). */
  sharedBasis?: boolean | (() => boolean);
  /** The transport accepts `x_natlang_rl_capture` (local/LAN SGLang & Tinker proxies) when `request.exact_ids` is set. */
  rlCapture?: boolean;
  /** Whether the transport accepts `x_natlang_position_memory` and `x_natlang_position_memory_scope` (default true; set false for external hosted APIs). */
  positionMemory?: boolean;
  /**
   * The server continues a final assistant message (llama.cpp's assistant prefill, reasoning included) and, asked
   * without streaming, answers with the whole message parsed from what it was given and what it generated. A request
   * with `continue` is sent that way; other adapters refuse it.
   */
  continuesReplies?: boolean;
  /**
   * A reply that closed its reasoning a second time (`secondThinkClose`): 'error' (default) answers it with
   * `SECOND_THINK_CLOSE` as a malformed turn, nothing run; 'content' reads it as before 2026-11-19 (its calls run, the
   * close stays in the text). Default from `NATLANG_SECOND_THINK_CLOSE` where the host has an environment.
   */
  secondThinkClose?: 'error' | 'content';
};

function secondThinkCloseSetting(options: ChatCompletionOptions): 'error' | 'content' {
  const configured = options.secondThinkClose ??
    (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.NATLANG_SECOND_THINK_CLOSE;
  if (configured === undefined || configured === '' || configured === 'error') return 'error';
  if (configured === 'content') return 'content';
  throw new RangeError(`NATLANG_SECOND_THINK_CLOSE must be error or content, not ${JSON.stringify(configured)}`);
}

/** Tool-call markup (Qwen-style XML or <tool_call> tags, LFM2's pythonic call markers) left in a reply's text. */
export { SECOND_THINK_CLOSE, secondThinkClose, TOOL_MARKUP } from '../native/tool-markup.js';
class LeakedCall extends Error {}

/**
 * Safely close 1-2 missing trailing `}` braces on a complete, non-truncated JSON object when all quotes and `[]`
 * brackets are balanced (e.g. a model dropping the 3rd `}` on nested `return_result{"name":"return_result","args":{"status":"success","value":{...}}`).
 */
function parseJsonWithOptionalTrailingBraceRepair(raw: string, allowRepair: boolean): unknown {
  try { return JSON.parse(raw); } catch {
    if (!allowRepair || !raw.startsWith('{')) return undefined;
  }
  let inStr = false, escaped = false, braceDepth = 0, bracketDepth = 0;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!;
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') braceDepth++;
    else if (ch === '}') { if (--braceDepth < 0) return undefined; }
    else if (ch === '[') bracketDepth++;
    else if (ch === ']') { if (--bracketDepth < 0) return undefined; }
  }
  if (inStr || bracketDepth !== 0 || braceDepth < 1 || braceDepth > 2) return undefined;
  try { return JSON.parse(raw + '}'.repeat(braceDepth)); } catch { return undefined; }
}

/**
 * The one offered tool whose call or arguments a reply's whole text is:
 *  1) an explicit `{ name, args | arguments | parameters }` envelope (optionally prefixed with `tool_name`, e.g.
 *     `return_result{"name":"return_result","args":{...}}`) naming an offered tool, or
 *  2) a bare JSON object whose keys include every required parameter of exactly one offered tool and name no
 *     parameter it lacks.
 * When `allowMissingBraceRepair` is true (non-truncated EOS reply only), up to 2 missing trailing `}` braces on an
 * explicit envelope with balanced quotes and brackets are closed cleanly.
 */
export function callWrittenAsText(
  text: string,
  tools: Array<{ function: { name: string } & Json }>,
  allowMissingBraceRepair = false,
): [string, Json] | undefined {
  let body = text.trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n?```$/, '$1').trim();
  const prefixed = /^([A-Za-z_][A-Za-z0-9_.-]*)\s*(\{[\s\S]*)$/.exec(body);
  let prefixName: string | undefined;
  if (prefixed) {
    prefixName = prefixed[1];
    body = prefixed[2]!.trim();
  }
  if (!body.startsWith('{')) return undefined;
  const value = parseJsonWithOptionalTrailingBraceRepair(body, allowMissingBraceRepair);
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const record = value as Json;

  // Form 1: explicit tool-call envelope `{ name, args | arguments | parameters }` (optionally prefixed by tool name).
  const envName = typeof record.name === 'string' ? record.name.trim() : '';
  const rawArgs = Object.hasOwn(record, 'arguments') ? record.arguments
    : Object.hasOwn(record, 'args') ? record.args
    : Object.hasOwn(record, 'parameters') ? record.parameters
    : undefined;
  if (envName && rawArgs !== undefined && (!prefixName || prefixName === envName)) {
    const matched = tools.find(tool => tool.function.name === envName);
    if (matched) {
      let argsObj: unknown = rawArgs;
      if (typeof rawArgs === 'string') {
        try { argsObj = JSON.parse(rawArgs); } catch { argsObj = undefined; }
      }
      if (argsObj && typeof argsObj === 'object' && !Array.isArray(argsObj)) {
        const parameters = matched.function.parameters as { required?: string[] } | undefined;
        const reqKeys = parameters?.required ?? [];
        if (reqKeys.every(k => Object.hasOwn(argsObj as Json, k))) {
          return [matched.function.name, argsObj as Json];
        }
      }
    }
  }
  if (prefixName) return undefined;

  // Form 2: bare arguments object matching exactly one offered tool.
  const keys = Object.keys(record);
  const matches = tools.filter(tool => {
    const parameters = tool.function.parameters as { properties?: Json; required?: string[] } | undefined;
    const properties = Object.keys(parameters?.properties ?? {});
    return keys.length > 0 && keys.every(key => properties.includes(key)) &&
      (parameters?.required ?? []).every(key => keys.includes(key));
  });
  return matches.length === 1 ? [matches[0]!.function.name, record] : undefined;
}

const MALFORMED_RETRY = 'The last tool call was malformed. Call one offered tool with valid JSON object arguments. ' +
  'Do not change the task or invent a new tool.';

/** One sentence on why the tool-call markup of a reply is no call (`ModelTurn.malformed_call`). */
function leakedCallFeedback(text: string, tools: Array<{ function: { name: string } & Json }>): string {
  const at = text.indexOf('<tool_call>');
  let problem = 'could not be read';
  if (at >= 0) try { parseNativeXmlCalls(text.slice(at), tools); } catch (error) {
    const message = error instanceof Error ? error.message : '';
    problem = /function frame/.test(message) ? 'did not name its function on the line after the opening tag' :
      /not offered/.test(message) ? 'named a tool this call does not offer' :
      /duplicate parameter/.test(message) ? 'left a parameter open or gave one twice' :
      /unknown parameter/.test(message) ? 'gave a parameter its tool does not have' :
      /incomplete tool frame/.test(message) ? 'was not closed after its last parameter' :
      /mixed prose/.test(message) ? 'was followed by text that is not a call' :
      /declared|schema/.test(message) ? 'gave an argument that is not of its declared type' : problem;
  }
  return `The tool call in your last reply ${problem}, so nothing ran; send the call again, complete.`;
}

/** The fields of a streamed tool call that natlang itself assembles; any other field is provider-opaque and kept as sent. */
const TOOL_CALL_FIELDS = new Set(['index', 'id', 'type', 'function']);

/** Whether a transport answered with streamed chunks rather than one whole body. */
export function isStream(value: AsyncIterable<Json> | Json): value is AsyncIterable<Json> {
  return typeof (value as AsyncIterable<Json>)[Symbol.asyncIterator] === 'function';
}

/**
 * Fold streamed chunks into the `chat.completion` body a non-streaming request would have returned: content,
 * reasoning, and tool calls are concatenated per index; usage and timings come from the chunk that carries them.
 * Content deltas may be arrays of native state parts; then
 * the content is the parts in order, adjacent text merged. A chunk with `x_natlang_message` (natlang's servers: the
 * complete parsed message) is final and authoritative: the body's message is that message, and its other top-level
 * fields (`neuralese`, `x_natlang_…`) are the body's.
 *
 * This is the one place streamed replies are assembled, so it is also where a turn's deltas come from: `onDelta`
 * receives each piece as it is folded in (`ModelTurnDelta`, contracts.ts). A throwing observer is ignored.
 */
export async function assembleChatCompletion(chunks: AsyncIterable<Json>, onDelta?: (delta: ModelTurnDelta) => void): Promise<Json> {
  let head: Json = {}, finish: unknown = null, reasoning = '', sawContent = false, sawReasoning = false;
  let final: Json | undefined;
  const parts: ModelContentPart[] = [];
  let partsOnly = true;
  const calls: Array<{ id?: string; type: string; function: { name: string; arguments: string }; [field: string]: unknown }> = [];
  const extra: Json = {};
  const emit = (delta: ModelTurnDelta) => { try { onDelta?.(delta); } catch { /* observers never affect the turn */ } };
  const addText = (text: string) => {
    const last = parts[parts.length - 1];
    if (last?.type === 'text') last.text += text; else parts.push({ type: 'text', text });
    if (text) emit({ type: 'text', text });
  };
  const blockFor = (chunk: Json, id: string) => {
    for (const key of ['native_state']) {
      const block = (chunk[key] as Json | undefined)?.block as Json | undefined;
      if (block?.id === id) return block;
    }
    return undefined;
  };
  for await (const chunk of chunks) {
    if (!Object.keys(head).length) head = { id: chunk.id, model: chunk.model, created: chunk.created };
    for (const key of ['usage', 'timings', 'system_fingerprint', 'x_natlang_position_memory'] as const) if (chunk[key] != null) extra[key] = chunk[key];
    if (chunk.x_natlang_message && typeof chunk.x_natlang_message === 'object') {
      final = chunk.x_natlang_message as Json;
      for (const [key, value] of Object.entries(chunk))
        if (!['id', 'object', 'created', 'model', 'choices', 'x_natlang_message'].includes(key)) extra[key] = value;
    }
    const choice = (chunk.choices as Json[] | undefined)?.[0];
    if (!choice) continue;
    if (choice.finish_reason != null) finish = choice.finish_reason;
    const delta = (choice.delta ?? {}) as Json;
    if (typeof delta.content === 'string') { addText(delta.content); sawContent = true; }
    else if (Array.isArray(delta.content)) {
      sawContent = true; partsOnly = false;
      for (const part of delta.content as ModelContentPart[]) {
        if (part?.type === 'text') addText(part.text);
        else if (part?.type === 'native_state') {
          parts.push({ ...part });
          const block = blockFor(chunk, part.id);
          emit({ type: 'native_state', part: { ...part }, ...(block ? { block } : {}) });
        }
      }
    }
    const reasoningDelta = delta.reasoning_content ?? delta.reasoning;
    if (typeof reasoningDelta === 'string') {
      reasoning += reasoningDelta; sawReasoning = true;
      if (reasoningDelta) emit({ type: 'reasoning', text: reasoningDelta });
    }
    for (const part of (delta.tool_calls ?? []) as Json[]) {
      const index = typeof part.index === 'number' ? part.index : calls.length;
      const call = calls[index] ??= { type: 'function', function: { name: '', arguments: '' } };
      if (typeof part.id === 'string') call.id = part.id;
      if (typeof part.type === 'string') call.type = part.type;
      const fn = (part.function ?? {}) as Json;
      if (typeof fn.name === 'string') call.function.name += fn.name;
      if (typeof fn.arguments === 'string') call.function.arguments += fn.arguments;
      // Provider-opaque fields of a call (Gemini's `extra_content.google.thought_signature`) are part of the call: the
      // provider rejects the next turn when the history sends the call back without them.
      for (const [key, value] of Object.entries(part)) if (!TOOL_CALL_FIELDS.has(key)) call[key] = value;
      const fragment = { ...(typeof part.id === 'string' ? { id: part.id } : {}),
        ...(typeof fn.name === 'string' && fn.name ? { name: fn.name } : {}),
        ...(typeof fn.arguments === 'string' && fn.arguments ? { arguments: fn.arguments } : {}) };
      if (Object.keys(fragment).length) emit({ type: 'tool_call', index, ...fragment });
    }
  }
  const content = !sawContent ? null : partsOnly ? parts.map(part => (part as { text: string }).text).join('') : parts;
  const message: Json = final ? structuredClone(final) : { role: 'assistant', content,
    ...(sawReasoning ? { reasoning_content: reasoning } : {}),
    ...(calls.length ? { tool_calls: calls.filter(Boolean) } : {}) };
  return { ...head, object: 'chat.completion', choices: [{ index: 0, message, finish_reason: finish }], ...extra };
}

/** A reply whose text opens with a <think>...</think> block (Gemini's thought summary under `include_thoughts`; Gemma's
 * own thinking comes as <thought>...</thought>): the block
 * becomes `reasoning_content` (after any reasoning the server already split off) and the rest is the reply text. */
export function thoughtsFromContent(message: Json | undefined): Json | undefined {
  const content = message?.content;
  if (typeof content !== 'string') return message;
  const match = /^\s*<(think|thought)>([\s\S]*?)<\/\1>\s*/.exec(content);
  if (!match) return message;
  const earlier = message!.reasoning_content ?? message!.reasoning;
  const thought = (match[2] ?? '').trim();
  const { reasoning: _drop, ...rest } = message!;
  return { ...rest, content: content.slice(match[0].length),
    reasoning_content: typeof earlier === 'string' && earlier.trim() ? `${earlier}\n\n${thought}` : thought };
}

function contentText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && value.every(part => part && typeof part === 'object' &&
      (part.type === 'text' && typeof part.text === 'string' ||
       part.type === 'native_state' && typeof part.id === 'string')))
    return runtimePartsToText(value as RuntimeContentPart[]);
  if (value == null) return '';
  throw new Error('model content contains unsupported structured parts');
}


function decodeArguments(value: unknown): Json {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Json;
  if (typeof value !== 'string') throw new Error('tool arguments are neither JSON text nor an object');
  const parsed = JSON.parse(value);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('tool arguments must be an object');
  return parsed as Json;
}

/** Transports/endpoints observed rejecting `response_format` with HTTP 400/422; subsequent turns skip it directly. */
const declinedResponseFormatTransports = new WeakSet<ChatTransport>();

/** Whether `error` is an HTTP 400 or 422 refusal indicating the endpoint declines `response_format` / `json_schema`. */
function isResponseFormatDeclineError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const status = (error as { status?: unknown }).status;
  const message = error instanceof Error ? error.message : String(error);
  const isClientRefusal = status === 400 || status === 422 || /\bHTTP\s+(?:400|422)\b/i.test(message);
  if (!isClientRefusal) return false;
  return /response_format|json_schema|unsupported/i.test(message);
}

/** A model-turn driver over a chat transport. */
export function chatCompletionModelTurn(transport: ChatTransport, options: ChatCompletionOptions = {}) {
  const forward = options.toolAliases ?? {};
  const reverse = Object.fromEntries(Object.entries(forward).map(([source, target]) => [target, source]));
  const rejectSecondClose = secondThinkCloseSetting(options) === 'error';
  let responseFormatDeclined = false;
  return async (request: ModelTurnRequest, signal?: AbortSignal, turnOptions: ModelTurnOptions = {}): Promise<ModelTurn> => {
    // Deltas carry the runtime's tool names; a re-sent request first voids the deltas of the attempt before it.
    const observer = turnOptions.onDelta;
    let emitted = false;
    const onDelta = observer && ((delta: ModelTurnDelta) => {
      emitted = true;
      try { observer(delta.type === 'tool_call' && delta.name ? { ...delta, name: reverse[delta.name] ?? delta.name } : delta); }
      catch { /* observers never affect the turn */ }
    });
    const recordedRequest = options.onExchange ? structuredClone(request) : undefined;
    const tools = modelTools(request.tools);
    for (const tool of tools) tool.function.name = forward[tool.function.name] ?? tool.function.name;
    const responseTools = request.response_tools ? modelTools(request.response_tools) : undefined;
    if (responseTools && tools.length) throw new Error('out-of-band response tools require an empty prompt tool list');
    for (const tool of responseTools ?? []) tool.function.name = forward[tool.function.name] ?? tool.function.name;
    const messages = structuredClone(request.messages) as Array<Json & { tool_calls?: Array<{ function?: { name?: string } }> }>;
    // This marker is internal provenance used by adapters that need to render host-supplied context differently.
    // It is never part of the chat-completions wire schema.
    // `x_natlang_host_call_fields` (a collection control) are provider fields for the calls the runtime wrote itself: Gemini
    // rejects a history whose function calls carry no thought signature, and a call the model never sampled has none.
    const hostCallFields = options.request?.x_natlang_host_call_fields;
    for (const message of messages) {
      if (hostCallFields) {
        for (const call of message.tool_calls ?? []) {
          if (message.natlang_host_generated || !('extra_content' in call)) {
            Object.assign(call, structuredClone(hostCallFields));
          }
        }
      }
      delete message.natlang_host_generated;
    }
    // Modern vLLM reads `reasoning`; older compatible servers use `reasoning_content`.
    // Carry both exact aliases so interleaved history is retained by either parser. Servers that parse the two as one
    // field reject the pair as a duplicate (NIM's Mistral Large 4 and MiniMax M3.1): the `x_natlang_history_reasoning`
    // collection control sends only the one they read (or none).
    const historyReasoning = options.request?.x_natlang_history_reasoning ?? 'both';
    for (const message of messages) {
      if (message.role !== 'assistant') continue;
      const legacy = message.reasoning_content, current = message.reasoning;
      if (typeof legacy === 'string' && typeof current === 'string' && legacy !== current)
        throw new Error('conflicting reasoning history aliases');
      const reasoning = typeof legacy === 'string' ? legacy : current;
      if (typeof reasoning !== 'string') continue;
      delete message.reasoning; delete message.reasoning_content;
      if (historyReasoning === 'both' || historyReasoning === 'reasoning') message.reasoning = reasoning;
      if (historyReasoning === 'both' || historyReasoning === 'reasoning_content') message.reasoning_content = reasoning;
    }
    for (const message of messages) for (const call of message.tool_calls ?? [])
      if (call.function?.name && forward[call.function.name]) call.function.name = forward[call.function.name];
    // A continued reply is sent as the final assistant message, which the server extends. Streamed, llama.cpp sends
    // only what it generated; whole, the message it parsed from both. So the request is not streamed, and what the
    // continuation added reaches the observer once the message is back.
    const continued = request.continue;
    if (continued && !options.continuesReplies)
      throw new Error('continuation-unsupported: this model backend cannot continue a cut-off reply');
    let attemptMessages: unknown[] = continued ? [...messages, { role: 'assistant', content: continued.text,
      ...(continued.reasoning ? { reasoning: continued.reasoning, reasoning_content: continued.reasoning } : {}) }] : messages;
    let retries = 0;
    let droppedResponseFormat = false;
    let promptTokens = 0, completionTokens = 0, cachedTokens = 0, prefillMs = 0, generationMs = 0;
    let hasPrompt = false, hasCompletion = false, hasCached = false, hasTimings = false;
    const started = Date.now();
    const counts = () => ({ ...(hasCompletion ? { completion_tokens: completionTokens } : {}),
      ...(hasPrompt ? { prompt_tokens: promptTokens } : {}) });
    let scheduling: TurnScheduling | undefined;
    const finish = (turn: ModelTurn): ModelTurn => {
      options.onTurn?.({ durationMs: Date.now() - started, promptTokens: hasPrompt ? promptTokens : null,
        completionTokens: hasCompletion ? completionTokens : null, cachedTokens: hasCached ? cachedTokens : null, retries,
        ...(scheduling ? { scheduling } : {}) });
      const counted = { ...turn, ...(hasCached ? { cached_tokens: cachedTokens } : {}),
        ...(hasTimings ? { prefill_ms: Math.round(prefillMs), generation_ms: Math.round(generationMs) } : {}) };
      return scheduling ? { ...counted, scheduling } : counted;
    };
    while (true) {
      if (signal?.aborted) throw new Error('model turn aborted');
      const wireRequest: Json = { ...options.request, messages: attemptMessages, ...(tools.length ? { tools, tool_choice: request.tool_choice ?? 'auto' } : {}),
        ...(continued && !retries ? { stream: false } : {}) };
      if (!tools.length) { delete wireRequest.tools; delete wireRequest.tool_choice; }
      const includeResponseFormat = !!request.response_format && !droppedResponseFormat && !responseFormatDeclined && !declinedResponseFormatTransports.has(transport);
      if (includeResponseFormat) {
        wireRequest.response_format = publicSchema(request.response_format) as Json;
      } else if (droppedResponseFormat || responseFormatDeclined || declinedResponseFormatTransports.has(transport)) {
        delete wireRequest.response_format;
      }
      if (request.temperature !== undefined) wireRequest.temperature = request.temperature;
      if (request.top_p !== undefined) wireRequest.top_p = request.top_p;
      // Weight adapters bound by the calling function's context:
      // - Native servers (`options.adapters`) receive all entries in `x_natlang_adapters` (including `shared_basis_cores`).
      // - llama.cpp / wllama (`options.sharedBasis` or `options.loraIndex`) receive entries carrying `shared_basis_cores`
      //   in `x_natlang_adapters`, while plain static GGUF LoRAs map through `loraIndex` into per-request `lora` scales.
      const rawNatlang = (request as {
        natlang?: {
          shared_basis_cores?: unknown;
          position_memory?: unknown;
          positionMemory?: unknown;
          position_memory_scope?: unknown;
          positionMemoryScope?: unknown;
        };
        position_memory?: unknown;
        positionMemory?: unknown;
        x_natlang_position_memory?: unknown;
        position_memory_scope?: unknown;
        positionMemoryScope?: unknown;
        x_natlang_position_memory_scope?: unknown;
      });
      const natlangCores = Array.isArray(rawNatlang.natlang?.shared_basis_cores)
        ? rawNatlang.natlang.shared_basis_cores.filter((p): p is string => typeof p === 'string' && p.length > 0)
        : [];
      const normalizedAdapters: Array<{ id?: string; scale: number; adapter_id?: number; shared_basis_cores?: string }> =
        request.adapters?.length
          ? request.adapters.map((entry, idx) => {
              const rec = entry as { id: string; scale: number; adapter_id?: number; shared_basis_cores?: string; sharedBasisCores?: string };
              const cores = rec.shared_basis_cores
                ?? rec.sharedBasisCores
                ?? natlangCores[idx]
                ?? (request.adapters!.length === 1 ? natlangCores[0] : undefined);
              if (!cores) return entry;
              const { sharedBasisCores: _dropCamel, ...rest } = rec;
              return { ...rest, shared_basis_cores: cores };
            })
          : natlangCores.map(cores => ({ shared_basis_cores: cores, scale: 1 }));
      if (normalizedAdapters.length) {
        const resolvedLoraIndex = typeof options.loraIndex === 'function' ? options.loraIndex() : options.loraIndex;
        if (options.adapters) {
          wireRequest.x_natlang_adapters = normalizedAdapters;
        } else {
          const sharedBasisEntries = normalizedAdapters.filter(entry => typeof entry.shared_basis_cores === 'string' && entry.shared_basis_cores.length > 0);
          const staticEntries = normalizedAdapters.filter(entry => !(typeof entry.shared_basis_cores === 'string' && entry.shared_basis_cores.length > 0)) as Array<{ id: string; scale: number }>;
          if (sharedBasisEntries.length) {
            const sharedBasisEnabled = typeof options.sharedBasis === 'function'
              ? options.sharedBasis()
              : Boolean(options.sharedBasis);
            if (!sharedBasisEnabled && !resolvedLoraIndex) {
              throw Object.assign(new Error('neuralese-native-adapters-unavailable: this call binds Shared-Basis weight ' +
                'adapters, which require a native-state server or llama.cpp / wllama with --shared-basis'),
                { code: 'neuralese-native-adapters-unavailable' });
            }
            wireRequest.x_natlang_adapters = sharedBasisEntries;
            if (staticEntries.length) {
              if (!resolvedLoraIndex) {
                throw Object.assign(new Error('neuralese-native-adapters-unavailable: this call binds weight ' +
                  'adapters, which only a native-state model server applies; call it through that server'),
                  { code: 'neuralese-native-adapters-unavailable' });
              }
              const lora = perRequestLora(resolvedLoraIndex, 'the model server', staticEntries);
              if (lora) wireRequest.lora = lora.lora;
            } else if (resolvedLoraIndex && resolvedLoraIndex.size > 0) {
              const lora = perRequestLora(resolvedLoraIndex, 'the model server', []);
              if (lora) wireRequest.lora = lora.lora;
            }
          } else if (resolvedLoraIndex) {
            const lora = perRequestLora(resolvedLoraIndex, 'the model server', staticEntries);
            if (lora) wireRequest.lora = lora.lora;
          } else {
            throw Object.assign(new Error('neuralese-native-adapters-unavailable: this call binds weight ' +
              'adapters, which only a native-state model server applies; call it through that server'),
              { code: 'neuralese-native-adapters-unavailable' });
          }
        }
      }
      if (options.positionMemory !== false) {
        const positionMemory = typeof rawNatlang.x_natlang_position_memory === 'boolean'
          ? rawNatlang.x_natlang_position_memory
          : typeof rawNatlang.position_memory === 'boolean'
            ? rawNatlang.position_memory
            : typeof rawNatlang.positionMemory === 'boolean'
              ? rawNatlang.positionMemory
              : typeof rawNatlang.natlang?.position_memory === 'boolean'
                ? rawNatlang.natlang.position_memory
                : typeof rawNatlang.natlang?.positionMemory === 'boolean'
                  ? rawNatlang.natlang.positionMemory
                  : undefined;
        if (positionMemory !== undefined) wireRequest.x_natlang_position_memory = positionMemory;
        const rawPmScope = rawNatlang.x_natlang_position_memory_scope
          ?? rawNatlang.position_memory_scope
          ?? rawNatlang.positionMemoryScope
          ?? rawNatlang.natlang?.position_memory_scope
          ?? rawNatlang.natlang?.positionMemoryScope;
        if (typeof rawPmScope === 'string' && rawPmScope.trim().length > 0) {
          wireRequest.x_natlang_position_memory_scope = rawPmScope.trim();
        } else if (Array.isArray(rawPmScope)) {
          const scopes = rawPmScope
            .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
            .map(s => s.trim());
          if (scopes.length > 0) wireRequest.x_natlang_position_memory_scope = scopes;
        }
      }
      if (request.guidance) wireRequest.guidance = request.guidance;
      // A call rendered without reasoning (a learned operator's): the template switch, merged into the profile's own.
      if (request.thinking === false && options.adapters)
        wireRequest.chat_template_kwargs = { ...(wireRequest.chat_template_kwargs as Json | undefined), enable_thinking: false };
      // A call whose reply is captured from its exact ids (a learned operator's) asks a native server for them.
      // Engines report them only for a sampled reply (a capture at temperature 0 is refused: native-rl-sampling-law),
      // and default top-k log-prob receipts are rejected when top_p < 1 unless x_natlang_rl_top_k: 0 opts out.
      if (request.exact_ids && (options.adapters || options.rlCapture) && wireRequest.x_natlang_rl_capture === undefined &&
          typeof wireRequest.temperature === 'number' && wireRequest.temperature > 0) {
        wireRequest.x_natlang_rl_capture = true;
        if (wireRequest.x_natlang_rl_top_k === undefined) wireRequest.x_natlang_rl_top_k = 0;
      }
      if (request.x_natlang_phase && (options.adapters || options.rlCapture) && wireRequest.x_natlang_phase === undefined) {
        wireRequest.x_natlang_phase = request.x_natlang_phase;
      }
      // Training guidance and its policy turns are rendered and recorded by the native engine only.
      if (request.privileged_context || request.guidance_policy) {
        if (!options.adapters) throw Object.assign(new Error('training-guidance-unavailable: training guidance runs on a ' +
          'native-state model server; collect this run through that server'), { code: 'training-guidance-unavailable' });
        if (request.privileged_context) wireRequest.x_natlang_privileged_context = request.privileged_context;
        if (request.guidance_policy) wireRequest.x_natlang_guidance_policy = request.guidance_policy;
      }
      if (request.native_teacher_forced_turn) {
        wireRequest.x_natlang_forced_message = request.native_teacher_forced_turn;
        wireRequest.x_natlang_native_recording = true;
      }
      if (request.template) {
        const template = request.template;
        wireRequest.neuralese_template = { ...template, call: forward[template.call] ?? template.call };
      }
      // Hosted servers that reject a `seed` field (Gemini's OpenAI endpoint) opt out with the x_natlang_omit_seed control.
      const omitSeed = wireRequest.x_natlang_omit_seed === true;
      delete wireRequest.x_natlang_omit_seed;
      delete wireRequest.x_natlang_host_call_fields;
      delete wireRequest.x_natlang_history_reasoning;
      // Gemini on Vertex/AI Studio returns its thought *summaries* only when asked (`include_thoughts`), and then inside
      // the reply text as a leading <think>...</think>: `x_natlang_include_thoughts` asks, and the reply's block moves
      // to `reasoning_content` (thoughtsFromContent) so it is the turn's reasoning, never its answer.
      const includeThoughts = wireRequest.x_natlang_include_thoughts === true;
      delete wireRequest.x_natlang_include_thoughts;
      if (includeThoughts) wireRequest.extra_body = { ...(wireRequest.extra_body as Json | undefined),
        google: { ...((wireRequest.extra_body as Json | undefined)?.google as Json | undefined),
          thinking_config: { include_thoughts: true } } };
      if (request.seed !== null && !omitSeed) wireRequest.seed = request.seed;
      // The configured collection cap and the runtime's remaining allowance
      // both apply. A per-turn allowance must not erase a smaller explicit cap.
      const configuredMax = options.request?.max_tokens;
      if (configuredMax !== undefined &&
          (typeof configuredMax !== 'number' || !Number.isSafeInteger(configuredMax) || configuredMax < 1))
        throw new Error('configured max_tokens must be a positive integer');
      if (request.max_tokens != null)
        wireRequest.max_tokens = typeof configuredMax === 'number' ?
          Math.min(configuredMax, request.max_tokens) : request.max_tokens;
      await options.onRequestStart?.(request, retries);
      if (onDelta && emitted) { onDelta({ type: 'reset' }); emitted = false; }
      let reply: AsyncIterable<Json> | Json;
      try {
        reply = await transport(wireRequest, signal, { ...(request.invocation_id ? { invocation_id: request.invocation_id } : {}),
          ...(request.decision_reasoning ? { decision_reasoning: { ...request.decision_reasoning } } : {}), retry: retries, onScheduled: info => { scheduling = { ...info, queue_wait_ms: (scheduling?.queue_wait_ms ?? 0) + info.queue_wait_ms }; },
          ...(onDelta ? { onDelta } : {}) });
      } catch (error) {
        if (includeResponseFormat && isResponseFormatDeclineError(error)) {
          responseFormatDeclined = true;
          declinedResponseFormatTransports.add(transport);
          droppedResponseFormat = true;
          continue;
        }
        throw error;
      }
      const body = isStream(reply) ? await assembleChatCompletion(reply, onDelta) : reply;
      if (options.onExchange) await options.onExchange(structuredClone({ request: recordedRequest!, wireRequest, wireResponse: body }));
      const choice = (body.choices as Json[] | undefined)?.[0];
      const message = options.request?.x_natlang_include_thoughts === true
        ? thoughtsFromContent(choice?.message as Json | undefined) : choice?.message as Json | undefined;
      const rawCalls = message?.tool_calls as Json[] | undefined;
      const usage = body.usage as Json | undefined;
      if (typeof usage?.prompt_tokens === 'number') { promptTokens += usage.prompt_tokens; hasPrompt = true; }
      if (typeof usage?.completion_tokens === 'number') { completionTokens += usage.completion_tokens; hasCompletion = true; }
      const cached = (usage?.prompt_tokens_details as Json | undefined)?.cached_tokens ?? (body.timings as Json | undefined)?.cache_n;
      if (typeof cached === 'number') { cachedTokens += cached; hasCached = true; }
      const timings = body.timings as Json | undefined;
      if (typeof timings?.prompt_ms === 'number' && typeof timings.predicted_ms === 'number') {
        prefillMs += timings.prompt_ms; generationMs += timings.predicted_ms; hasTimings = true;
      }
      const truncated = choice?.finish_reason === 'length';
      if (continued && !retries) {
        const text = contentText(message?.content), reasoning = message?.reasoning_content ?? message?.reasoning;
        const thought = typeof reasoning === 'string' ? reasoning : '';
        if (!text.startsWith(continued.text) || !thought.startsWith(continued.reasoning ?? ''))
          throw new Error('continuation-mismatch: the server did not answer with the whole continued reply');
        if (onDelta) {
          if (thought.length > (continued.reasoning ?? '').length) onDelta({ type: 'reasoning', text: thought.slice((continued.reasoning ?? '').length) });
          if (text.length > continued.text.length) onDelta({ type: 'text', text: text.slice(continued.text.length) });
        }
      }
      const protocolFailure=nativeProtocolFailure(body);
      if(protocolFailure)return finish({calls:[],text:contentText(message?.content),
        protocol_failure:protocolFailure,...counts(),raw_response:body});
      // A complete reply that closed its reasoning twice is malformed output, whatever it holds after: nothing runs, it
      // keeps its text and sampled calls for the history and is answered with one sentence (`SECOND_THINK_CLOSE`). A
      // reply cut off at its length limit is still in progress; its continuation is checked whole.
      if (rejectSecondClose && !truncated) {
        const reasoning = message?.reasoning_content ?? message?.reasoning;
        if (secondThinkClose(contentText(message?.content), reasoning))
          return finish({ calls: [], text: contentText(message?.content), malformed_call: SECOND_THINK_CLOSE,
            ...(rawCalls?.length ? { raw_calls: rawCalls } : {}),
            ...(typeof reasoning === 'string' && reasoning.trim() ? { reasoning } : {}), ...counts(), raw_response: body });
      }
      try {
        const calls: [string, Json][] = (rawCalls ?? []).map((raw, index) => {
          const fn = raw.function as Json | undefined;
          const wireName = String(fn?.name ?? '');
          if (!wireName) throw new Error(`tool call ${index} has no function name`);
          return [reverse[wireName] ?? wireName, decodeArguments(fn?.arguments)];
        });
        // A tool call the server could not parse arrives as markup in the text: it is a malformed call, not a reply.
        const replyText = contentText(message?.content);
        let parsedNative = false;
        if (TOOL_MARKUP.test(replyText)) {
          if (!calls.length && responseTools && !truncated) {
            try {
              calls.push(...parseNativeXmlCalls(replyText, responseTools).map(([name,args]) => [reverse[name] ?? name,args] as [string,Json]));
              parsedNative = true;
            } catch { throw new LeakedCall(leakedCallFeedback(replyText, responseTools)); }
          } else throw new LeakedCall(leakedCallFeedback(replyText, responseTools ?? tools));
        }
        // A reply that is nothing but one offered tool's envelope or arguments, written out as JSON, is that call.
        const written = calls.length ? undefined : callWrittenAsText(replyText, tools, !truncated);
        if (written) calls.push([reverse[written[0]] ?? written[0], written[1]]);
        const reasoning = message?.reasoning_content ?? message?.reasoning;
        return finish({ calls, text: parsedNative ? '' : replyText, raw_calls: rawCalls,
          ...(parsedNative ? {tool_parse: {schema:'natlang.native-xml-tool-parse/1' as const, source:'assistant-content' as const, schema_custody:'response_tools' as const, policy_sha256:NATIVE_XML_POLICY_SHA256, wire_tool_aliases:structuredClone(forward)}} : {}),
          ...(typeof reasoning === 'string' && reasoning.trim() ? { reasoning } : {}),
          ...(truncated ? { truncated: true } : {}), ...counts(), raw_response: body });
      } catch (error) {
        // A reply cut off mid tool call is a truncated turn, not a transport failure.
        if (truncated) {
          const reasoning = message?.reasoning_content ?? message?.reasoning;
          return finish({ calls: [], text: contentText(message?.content), truncated: true, raw_calls: rawCalls,
            ...(typeof reasoning === 'string' && reasoning.trim() ? { reasoning } : {}), ...counts(), raw_response: body });
        }
        // Tool-call markup that is no call: the turn carries the reply as sampled and what was wrong with it, so the
        // caller keeps it in the history. `malformed_call` marks it: the markup must never read as the answer.
        if (error instanceof LeakedCall) {
          const reasoning = message?.reasoning_content ?? message?.reasoning;
          return finish({ calls: [], text: contentText(message?.content), malformed_call: error.message,
            ...(typeof reasoning === 'string' && reasoning.trim() ? { reasoning } : {}), ...counts(), raw_response: body });
        }
        if (retries >= 1 || signal?.aborted)
          throw new Error(`model returned malformed tool arguments after ${retries + 1} attempt${retries ? 's' : ''}: ` +
            `${error instanceof Error ? error.message : String(error)}`, { cause: error });
        retries++;
        attemptMessages = [...messages, { role: 'assistant', content: contentText(message?.content) },
          { role: 'user', content: MALFORMED_RETRY }];
      }
    }
  };
}

/**
 * Decision readout over chat completions: each option is sent as the closed final assistant message and scored from
 * the server's `prompt_logprobs` (vLLM; one prefill per option, sharing the server's prefix cache). Tokens every
 * option shares at the start are left out, so the score covers where the options differ through the end of message.
 */
/**
 * A limit on model requests in flight, shared by every transport it wraps (`limitedTransport`). A streamed reply holds
 * its slot until it has been read to the end.
 */
export type RequestLimit = { readonly size: number; acquire(signal?: AbortSignal): Promise<() => void> };
export function requestLimit(size: number): RequestLimit {
  if (!Number.isSafeInteger(size) || size < 1) throw new RangeError('a request limit needs an integer size of at least 1');
  let active = 0;
  const waiting: (() => void)[] = [];
  return { size, async acquire(signal) {
    while (active >= size) {
      signal?.throwIfAborted();
      await new Promise<void>((resolve, reject) => {
        const wake = () => { signal?.removeEventListener('abort', abort); resolve(); };
        const abort = () => { const at = waiting.indexOf(wake); if (at >= 0) waiting.splice(at, 1); reject(signal!.reason); };
        waiting.push(wake);
        signal?.addEventListener('abort', abort, { once: true });
      });
    }
    active++;
    let held = true;
    return () => { if (!held) return; held = false; active--; waiting.shift()?.(); };
  } };
}
export function limitedTransport(transport: ChatTransport, limit: RequestLimit): ChatTransport {
  return async (body, signal, meta) => {
    const release = await limit.acquire(signal);
    let result: AsyncIterable<Json> | Json;
    try { result = await transport(body, signal, meta); } catch (error) { release(); throw error; }
    if (!isStream(result)) { release(); return result; }
    const stream = result;
    return (async function* () { try { yield* stream; } finally { release(); } })();
  };
}

/** Collection controls the HTTP chat transport applies itself (chatCompletionModelTurn): never wire fields. Every request
 * built from a collection's `request` controls leaves them out (a hosted server rejects unknown fields: NIM "Unsupported
 * parameter", Gemini "Unknown name"). */
export const CLIENT_REQUEST_CONTROLS = ['x_natlang_omit_seed', 'x_natlang_host_call_fields', 'x_natlang_history_reasoning',
  'x_natlang_include_thoughts'] as const;

export function withoutClientControls<T extends Json>(request: T): T {
  const out = { ...request };
  for (const key of CLIENT_REQUEST_CONTROLS) delete out[key];
  return out;
}

export function promptLogprobDecider(transport: ChatTransport, options: { request?: Json;
  /** Per-decision request fields (a tuned call's weight selection) carried on the decision item itself. */
  extraFor?: (item: object) => Json | undefined } = {}): DecisionScorer {
  const { max_tokens: _max, temperature: _temperature, stream: _stream, ...extra } = withoutClientControls(options.request ?? {});
  return async (item, signal) => {
    const { messages, options: replies } = item;
    if (!replies.length) throw new Error('a decision needs at least one option');
    const itemExtra = options.extraFor?.(item);
    const responses = await Promise.all(replies.map(async reply => {
      let raw;
      try {
        raw = await transport(promptLogprobRequest(messages, reply, { ...extra, ...itemExtra }, item.open_reply === true, item.reasoning), signal);
      } catch (error) {
        // A hosted server without prompt scoring refuses the request itself (unknown `prompt_logprobs` or
        // `continue_final_message`: 400/404/422) rather than answering with scores: treat ordinary 4xx refusals
        // (excluding explicit post-dispatch `decision-score-failed` operational errors, 408 and 429) as a capability
        // decline so ordinary calls can fall back to generation. Rate limits, overload and transport faults stay errors.
        const status = (error as { status?: unknown }).status;
        const message = error instanceof Error ? error.message : String(error);
        if (typeof status === 'number' && status >= 400 && status < 500 && status !== 408 && status !== 429 &&
            !message.includes('decision-score-failed'))
          throw new Error(`decision-unsupported: the server refused prompt scoring (${message.slice(0, 300)})`);
        throw error;
      }
      return (isStream(raw) ? await assembleChatCompletion(raw) : raw) as PromptLogprobResponse;
    }));
    return scoresFromPromptLogprobs(responses);
  };
}

/**
 * Under Node, fetch (undici) fails a request whose response headers take more than five minutes, and a model server
 * with several slots can queue a request and then reason for minutes. Model requests there go through a dispatcher
 * without header or body timeouts; callers bound calls with their own deadlines. Elsewhere this is plain fetch.
 */
let longDispatcher: Promise<unknown> | undefined;
/** In-process endpoints: a base URL whose requests a handler answers instead of the network (e.g. a test's fake
 * provider). */
const localEndpoints = new Map<string, (url: string, init: RequestInit) => Promise<Response>>();

/** Answer requests under `base` (such as `http://neuralese.local`) with `handler`; returns the unregistration. */
export function registerLocalEndpoint(base: string, handler: (url: string, init: RequestInit) => Promise<Response>): () => void {
  const key = base.replace(/\/$/, '');
  localEndpoints.set(key, handler);
  return () => { if (localEndpoints.get(key) === handler) localEndpoints.delete(key); };
}

export async function fetchModel(url: string, init: RequestInit = {}): Promise<Response> {
  for (const [base, handler] of localEndpoints) if (url === base || url.startsWith(base + '/')) return handler(url, init);
  if (typeof process !== 'undefined' && process.versions?.node) {
    longDispatcher ??= import(/* @vite-ignore */ 'undici').then(({ Agent }) =>
      new Agent({ headersTimeout: 0, bodyTimeout: 0, connect: {
        ...(modelConnectionAttemptTimeout(process.env) === undefined ? {} :
          { autoSelectFamilyAttemptTimeout: modelConnectionAttemptTimeout(process.env) })
      } }), () => undefined);
    const dispatcher = await longDispatcher;
    if (dispatcher) return fetch(url, { ...init, dispatcher } as RequestInit);
  }
  return fetch(url, init);
}

/** Server-sent events of a streaming chat completion, one parsed chunk per `data:` line. */
async function* serverSentChunks(body: ReadableStream<Uint8Array>): AsyncIterable<Json> {
  const decoder = new TextDecoder();
  let buffer = '';
  const reader = body.getReader();
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      let newline: number;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).replace(/\r$/, '');
        buffer = buffer.slice(newline + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') return;
        const chunk = JSON.parse(data) as Json;
        if (chunk.error) throw new Error(`model stream error: ${JSON.stringify(chunk.error).slice(0, 2000)}`);
        yield chunk;
      }
      if (done) return;
    }
  } finally { reader.releaseLock(); }
}

export type HttpChatOptions = { endpoint: string; model: string; apiKey?: string; headers?: Record<string, string>;
  /** Exact chat-completions URL for APIs whose route is not `{endpoint}/v1/chat/completions`. */
  chatCompletionsUrl?: string;
  /** Stream responses (default). Streaming sends headers at once, so no idle timeout on the way can fire. */
  stream?: boolean;
  /** Forward `meta.invocation_id` as `X-NatLang-Session-ID` for server-side append-only prefix caching.
   * Defaults to `true` in Node (non-browser) runtimes and `false` in browsers to avoid third-party CORS preflight issues. */
  sendSessionHeader?: boolean };

/** Accept a server root, the conventional OpenAI `/v1` API base, or a full `/chat/completions` URL. */
export function openAIEndpointRoot(endpoint: string): string {
  return endpoint.replace(/\/+$/, '').replace(/\/chat\/completions$/, '').replace(/\/v1$/, '');
}

/** Chat completions over HTTP, in Node and in browsers. */
export function httpChatTransport(options: HttpChatOptions): ChatTransport {
  if (!options.endpoint || !options.model) throw new Error('model endpoint and ID are required');
  const trimmedEndpoint = options.endpoint.replace(/\/+$/, '');
  const url = options.chatCompletionsUrl ?? (
    /\/chat\/completions$/.test(trimmedEndpoint)
      ? trimmedEndpoint
      : /\/(v\d+[a-z]*\/openai|openai)$/i.test(trimmedEndpoint)
        ? `${trimmedEndpoint}/chat/completions`
        : openAIEndpointRoot(options.endpoint) + '/v1/chat/completions'
  );
  const streams = options.stream ?? true;
  const sendSessionHeader = options.sendSessionHeader ?? !(typeof globalThis !== 'undefined' && 'window' in globalThis);
  return async (body, signal, meta) => {
    // A request may ask for one whole body (`stream: false`, a continued reply); otherwise the transport's setting holds.
    const stream = streams && body.stream !== false;
    let response: Response;
    try {
      response = await fetchModel(url, { method: 'POST', signal, headers: { 'content-type': 'application/json',
        ...(options.apiKey ? { authorization: `Bearer ${options.apiKey}` } : {}),
        ...(sendSessionHeader && meta?.invocation_id ? { 'x-natlang-session-id': meta.invocation_id } : {}),
        ...options.headers },
        body: JSON.stringify({ ...body, model: options.model,
          ...(stream ? { stream: true, stream_options: { include_usage: true } } : {}) }) });
    } catch (error) {
      const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
      throw new Error(`model request to ${url} failed: ${cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause)}`,
        { cause: error });
    }
    if (!response.ok) throw modelHttpError(response.status, response.headers, await response.text());
    // A server that ignores `stream` answers with one JSON body.
    if (stream && response.body && /text\/event-stream/.test(response.headers.get('content-type') ?? ''))
      return serverSentChunks(response.body);
    return await response.json() as Json;
  };
}
