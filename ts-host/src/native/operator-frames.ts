/**
 * Learned Neuralese operators: the sites the runtime compacts with and how a consumer is shown their state
 * (plans/neuralese/OPERATORS_RESTORE_20261117.md; registry in training/neuralese/natlang_neuralese/model/learned_operators.py).
 * An operator write is an ordinary model call at its site plus the in-context capture of its reply (`NativeCapture`);
 * compact-history captures the model's own `compact_history` note in place.
 *
 * Whether the runtime compacts with a learned operator or keeps the crisp text cut is the `compaction` setting of the
 * native agent (a pluggable part: `crisp` keeps the cut, `nl` uses the learned operator).
 */
import { VIEW_PROMPT } from '../builtin/index.js';
import { SHOWN_CHARS, cutText, shownCharsFor } from './cutoff.js';
import { hasImageSentinel, isImageValue } from './image.js';
import { displayLengthWithSentinels, hasNeuraleseSentinel, isNativeAdapterRef, isNativeTensorRef, isNeuraleseRef, neuraleseRefSentinel, type NeuraleseRef } from './neuralese.js';
import { FileHandle, Folder, FolderHandle } from './scoped-fs.js';
import { isLive } from './values.js';

export type ValueOperator = 'compact-value' | 'compact-params' | 'extract';
export type CompactSite = { operator: ValueOperator; instructions: string; value: string; note?: string };
/** One reply of a model call to capture in its own context: its request and, when the server reported them, its exact
 * prompt and sampled token ids (else its text and reasoning). */
export type CapturedCall = { messages: unknown[]; tools: unknown[]; prompt?: number[]; reply?: number[];
  /** Instead of `prompt`: the exact prompt with the native states it imported where they stood (an operator call under
   * its soft prompt state), as the call's RL capture recorded it. */
  promptSegments?: ({ kind: 'tokens'; token_ids: number[] } | { kind: 'native_state'; id: string })[];
  text?: string; reasoning?: string;
  /** Capture the tokens of this text inside the reply (a `compact_history` note in its tool call) instead of the
   * reply's content. */
  select?: string;
  /** Write this text as the span after the whole reply (a Neuralese text write in its producing call,
   * `NeuralesePort.write`'s `context`), instead of capturing the reply's own tokens. */
  write?: string;
  /** The chat-template switches the call was rendered with (`{enable_thinking: false}` for an operator's call): a
   * capture that renders or forces the call again renders it the same way. */
  chat_template_kwargs?: Record<string, unknown> };

/**
 * The producing context of one model call (`NativeWriteContext`): the request's messages and tools and, when the
 * server reported its RL capture, the exact prompt (token ids, or segments with the states it imported) and the
 * sampled reply ids. Shared by the operator capture (agent.ts `capturedRef`) and Neuralese text writes.
 */
export function callContext(request: { messages: unknown[]; tools?: unknown[]; thinking?: false },
    response: { raw_response?: Record<string, unknown> }): import('./neuralese-store.js').NativeWriteContext {
  const sampled = response.raw_response?.x_natlang_rl_capture as { prompt?: { kind?: string; token_ids?: number[]; id?: string }[];
    generated_inputs?: { token_id?: number }[] } | undefined;
  const tokens = (segment: { kind?: string; token_ids?: number[] }) => segment.kind === 'tokens' && Array.isArray(segment.token_ids);
  const base = { messages: request.messages, tools: request.tools ?? [],
    ...(request.thinking === false ? { chat_template_kwargs: { enable_thinking: false } } : {}) };
  const exact = !!sampled?.prompt?.length && !!sampled.generated_inputs?.length &&
    sampled.prompt.every(segment => tokens(segment) || (segment.kind === 'native_state' && typeof segment.id === 'string')) &&
    sampled.generated_inputs.every(input => Number.isSafeInteger(input?.token_id));
  if (!exact) return base;
  // A prompt that imported state (an operator's soft prompt state) keeps those imports in place.
  const plain = sampled!.prompt!.every(tokens);
  return { ...base, ...(plain ? { prompt: sampled!.prompt!.flatMap(segment => segment.token_ids!) } :
    { promptSegments: sampled!.prompt!.map(segment => tokens(segment) ? { kind: 'tokens' as const, token_ids: segment.token_ids! } :
      { kind: 'native_state' as const, id: segment.id! }) }),
    reply: sampled!.generated_inputs!.map(input => input.token_id!) };
}

/** The latest producing call of each call id (bounded): a Neuralese text write of that call's value (its typed result, a
 * literal it wrote, an argument it passed to a child call) is written at the end of it. */
const PRODUCING_CALLS = new Map<string, import('./neuralese-store.js').NativeWriteContext>();
export function noteProducingCall(callId: string, context: import('./neuralese-store.js').NativeWriteContext): void {
  PRODUCING_CALLS.delete(callId);
  PRODUCING_CALLS.set(callId, context);
  while (PRODUCING_CALLS.size > 4096) PRODUCING_CALLS.delete(PRODUCING_CALLS.keys().next().value!);
}
export function producingCall(callId: string | null | undefined): import('./neuralese-store.js').NativeWriteContext | undefined {
  return callId ? PRODUCING_CALLS.get(callId) : undefined;
}
export type NativeCapture = (call: CapturedCall, options?: { type?: string }) =>
  Promise<import('./neuralese-store.js').NeuraleseBlockMeta>;

/**
 * How a consumer is shown an operator's state: open + state + close. Must equal the Python registry's
 * `consumer_open`/`consumer_close` (tests/neuralese/test_learned_operators.py checks this file).
 */
export const OPERATOR_FRAMES: Record<CompactSite['operator'] | 'compact-history', { open: string; close: string }> = {
  'compact-value': { open: 'Compacted value: ', close: '\n\n' },
  'compact-params': { open: 'Compacted argument: ', close: '\n\n' },
  'compact-history': { open: 'Earlier steps of this session, compacted: ', close: '\n\nContinue from the most recent steps.' },
  'extract': { open: 'Extracts from the documents, one per document:\n', close: '\n\n' },
};

/** The framed sentinel of an operator's state, as text the driver turns into a native-state part. */
export function framedState(operator: CompactSite['operator'] | 'compact-history', ref: NeuraleseRef): string {
  const frame = OPERATOR_FRAMES[operator];
  return frame.open + neuraleseRefSentinel(ref) + frame.close;
}

/** The operators' reply caps in tokens (learned_operators.py `seed_cap`). */
export const OPERATOR_SPAN_CAPS: Record<CompactSite['operator'] | 'compact-history', number> = {
  'compact-value': 512, 'compact-params': 384, 'compact-history': 1024, 'extract': 256 };

/** Per-invocation monotonic counter for `#operator-<n>` invocation IDs, shared across automatic and explicit operator writes. */
const OPERATOR_CALL_COUNTERS = new Map<string, number>();
export function nextOperatorIndex(callId: string): number {
  const index = (OPERATOR_CALL_COUNTERS.get(callId) ?? 0) + 1;
  OPERATOR_CALL_COUNTERS.delete(callId);
  OPERATOR_CALL_COUNTERS.set(callId, index);
  while (OPERATOR_CALL_COUNTERS.size > 4096) {
    OPERATOR_CALL_COUNTERS.delete(OPERATOR_CALL_COUNTERS.keys().next().value!);
  }
  return index;
}

/** Conservative characters-per-token density for bounding operator prompts so dense JSON/code values stay within `contextTokens`. */
export const OPERATOR_INPUT_CHARS_PER_TOKEN = 2.5;
/** Token reserve for chat template framing, role markers, and empty think tags around an operator prompt. */
export const OPERATOR_FRAMING_TOKENS = 512;

/** Maximum value characters an operator call may include under the active `contextTokens` budget (Infinity with no budget). */
export function operatorInputChars(contextTokens: number | null | undefined, operator: ValueOperator, overheadChars = 0): number {
  if (contextTokens === null || contextTokens === undefined || !Number.isFinite(contextTokens)) return Infinity;
  const promptTokens = Math.max(256, contextTokens - OPERATOR_SPAN_CAPS[operator] - OPERATOR_FRAMING_TOKENS);
  return Math.max(SHOWN_CHARS, Math.floor(promptTokens * OPERATOR_INPUT_CHARS_PER_TOKEN) - Math.max(0, overheadChars));
}

/** Bound an operator input value to the active `contextTokens` budget (head + cut-off note + tail via `cutText`),
 * leaving values that already fit untouched so compaction itself never blows past the call's context window. */
export function boundOperatorValue(value: string, operator: ValueOperator, contextTokens: number | null | undefined, instructions?: string): string {
  const promptChars = (operator === 'extract' ? EXTRACT_PROMPT.length : VIEW_PROMPT.length) +
    (instructions ? instructions.length + 32 : 16);
  const limit = operatorInputChars(contextTokens, operator, promptChars);
  if (!Number.isFinite(limit) || displayLengthWithSentinels(value) <= limit) return value;
  return cutText(value, {}, limit);
}

/**
 * Explicit compact-row character threshold (~2k tokens) used when constructing offline operator training rows
 * (`operator-site.ts`) or when explicitly passed via `compactionChars` / `NATLANG_NEURALESE_COMPACTION_CHARS`.
 * Live runtime calls use `shownCharsFor(contextTokens)` by default so values that fit in the call's context page are
 * not prematurely chopped.
 */
export const OPERATOR_COMPACT_CHARS = 8000;

/** The characters a message shows of one output: the budget's page (`shownCharsFor`), optionally lowered to an
 * explicit positive `compactionChars` cap when configured. */
export function compactionPageChars(contextTokens: number | null | undefined, compactionChars?: number): number {
  const page = shownCharsFor(contextTokens);
  if (compactionChars === undefined || !Number.isFinite(compactionChars) || compactionChars <= 0) return page;
  return Math.min(page, compactionChars);
}

/** Values shorter than this keep the text cut only: a structural cut of a small value does not spend an operator call
 * (the case floor, COMPACTION_OPERATOR_CONVERTERS.md §3b). */
export const OPERATOR_MIN_CHARS = 800;

/**
 * The write site of compact-value and compact-params: the builtin `view(value, instructions)` (one summarizer family,
 * DECISIONS.md 2026-10-09). Must equal training/neuralese/natlang_neuralese/view.py `view_site`
 * (tests/neuralese/test_learned_operators.py checks this file).
 */
export function viewSiteMessages(value: string, instructions?: string): { role: 'system' | 'user'; content: string }[] {
  return [{ role: 'system', content: VIEW_PROMPT },
    { role: 'user', content: `${instructions ? `instructions:\n${instructions}\n\n` : ''}value:\n${value}` }];
}

/**
 * The system prompt of the `extract` operator (must equal `learned_operators.py::EXTRACT_PROMPT`).
 * Writes Neuralese holding what the stated task needs from a document for a parent call.
 */
export const EXTRACT_PROMPT =
  'Write Neuralese holding what the stated task needs from the document in the next message. A parent call ' +
  'combines this from several documents to complete its task and never sees the documents. Keep the facts the ' +
  'task needs exactly, and nothing else.';

/** The write site of `extract`: matches `learned_operators.py::operator_site_messages('extract', ...)`. */
export function extractSiteMessages(document: string, instructions?: string): { role: 'system' | 'user'; content: string }[] {
  return [
    { role: 'system', content: EXTRACT_PROMPT },
    { role: 'user', content: instructions ? `${instructions}\n\n${document}` : document },
  ];
}

/** The purpose of a compact-value site: a cut-off tool or service output read for the calling function's purpose. */
export function valueInstructions(tool: string, purpose: string): string {
  return `Read this ${tool} result for: ${purpose}`;
}

/** The purpose of a compact-params site: a cut-off argument of the call that receives it. */
export function argumentInstructions(name: string, type: string, purpose: string): string {
  return `The call that receives this argument as ${name} (${type}) answers: ${purpose}`;
}

const PURPOSE_BODY_MAX_CHARS = 2000;
const PURPOSE_ARGS_MAX_CHARS = 1000;

/** Bounded plain-data check for concise call arguments included in an operator's purpose text. */
function isConcisePurposeValue(value: unknown, limit: number, maxDepth = 6): boolean {
  let left = limit;
  const seen = new Set<object>();
  const visit = (item: unknown, depth: number): boolean => {
    if (item === null || typeof item === 'boolean') { left -= String(item).length; return left >= 0; }
    if (typeof item === 'number') { if (!Number.isFinite(item)) return false; left -= String(item).length; return left >= 0; }
    if (typeof item === 'string') {
      if (item.length > left || hasNeuraleseSentinel(item) || hasImageSentinel(item)) return false;
      left -= JSON.stringify(item).length;
      return left >= 0;
    }
    if (typeof item !== 'object' || depth > maxDepth) return false;
    if (item instanceof FileHandle || item instanceof FolderHandle || item instanceof Folder ||
        isNeuraleseRef(item) || isNativeAdapterRef(item) || isNativeTensorRef(item) ||
        isImageValue(item) || isLive(item)) return false;
    if (seen.has(item)) return false;
    seen.add(item);
    try {
      if (Array.isArray(item)) {
        left -= 2;
        for (let i = 0; i < item.length; i++) {
          if (i > 0) left -= 1;
          if (left < 0 || !visit(item[i], depth + 1)) return false;
        }
        return left >= 0;
      }
      const proto = Object.getPrototypeOf(item);
      if (Object.prototype.toString.call(item) !== '[object Object]' || (proto !== null && Object.getPrototypeOf(proto) !== null))
        return false;
      if (Object.hasOwn(item, 'toJSON') && typeof (item as Record<string, unknown>).toJSON === 'function') return false;
      left -= 2;
      let first = true;
      for (const key of Object.keys(item)) {
        const entry = (item as Record<string, unknown>)[key];
        if (entry === undefined) continue;
        if (!first) left -= 1;
        first = false;
        left -= JSON.stringify(key).length + 1;
        if (left < 0 || !visit(entry, depth + 1)) return false;
      }
      return left >= 0;
    } finally { seen.delete(item); }
  };
  return visit(value, 0);
}

/** A call's instructions and concise call arguments as an operator's purpose text (bounded). */
export function operatorPurpose(body: string, args?: Readonly<Record<string, unknown>>, options?: { exclude?: string }): string {
  const raw = body.replace(/\n+$/, '');
  const text = raw.length > PURPOSE_BODY_MAX_CHARS ? raw.slice(0, PURPOSE_BODY_MAX_CHARS) : raw;
  if (!args) return text;
  const header = 'Arguments:\n';
  let remaining = PURPOSE_ARGS_MAX_CHARS - header.length;
  const lines: string[] = [];
  for (const [name, value] of Object.entries(args)) {
    if (value === undefined || name === options?.exclude) continue;
    const prefix = `${name}: `;
    const lineOverhead = prefix.length + (lines.length > 0 ? 1 : 0);
    if (lineOverhead >= remaining) continue;
    const valueLimit = remaining - lineOverhead;
    if (!isConcisePurposeValue(value, valueLimit)) continue;
    let serialized: string | undefined;
    try { serialized = JSON.stringify(value); } catch { continue; }
    if (serialized === undefined || serialized.length > valueLimit) continue;
    lines.push(prefix + serialized);
    remaining -= lineOverhead + serialized.length;
    if (remaining <= 4) break;
  }
  if (!lines.length) return text;
  const argBlock = header + lines.join('\n');
  return text ? `${text}\n${argBlock}` : argBlock;
}

