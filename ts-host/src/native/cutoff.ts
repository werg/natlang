/**
 * How the runtime shortens what the model is shown. Every shortening leaves the same kind of note, `<<…>>`, in text
 * and in code alike: what was left out, where all of it is in the eval scope, and how to see more. The marker is
 * deliberately not TypeScript: it stands out in a listing, and a cut-off literal pasted into an eval fails to
 * compile at that spot instead of running on part of the data.
 *
 * Values are cut by structure (items, fields) by the value renderer (agent.ts renderValue); text output is cut by
 * position here, keeping its start and its end, where logs usually say how things went.
 */

import { NEURALESE_SENTINEL_DISPLAY_CHARS, displayLengthWithSentinels, hasNeuraleseSentinel, isNeuraleseRef, rawSentinelBudgetEnabled } from './neuralese.js';
import { IMAGE_SENTINEL_CLOSE, IMAGE_SENTINEL_DISPLAY_CHARS, IMAGE_SENTINEL_OPEN, hasImageSentinel, isImageValue } from './image.js';

/** The fewest characters of one output or value a message shows (the page size of a session with no context budget). */
export const SHOWN_CHARS = 2000;

/** Scope and input values may be longer than tool output; larger values remain available in eval. */
export const SCOPE_VALUE_CHARS = 4096;

/**
 * A value whose whole literal fits in this many characters is never shortened, whatever budget is left for it (a
 * `Stored local …` line, a late field of a long record): a small record shown as its field names, or a short string cut
 * after 17 characters, read as missing data.
 */
export const SMALL_VALUE_CHARS = 300;

/** Whether plain data (strings, numbers, booleans, null, arrays, plain records) has a literal of at most `limit` characters; bounded work. */
export function literalFits(value: unknown, limit: number, intrinsic = false, maxDepth = 8): boolean {
  let left = limit;
  const visit = (item: unknown, depth: number): boolean => {
    if (item === null || typeof item === 'boolean' || typeof item === 'number') { left -= String(item).length; return left >= 0; }
    if (typeof item === 'string') {
      if (item.length > left) return false;
      left -= JSON.stringify(item).length; return left >= 0;
    }
    if (typeof item !== 'object' || depth > maxDepth) return false;
    if (isNeuraleseRef(item) && !rawSentinelBudgetEnabled()) { left -= NEURALESE_SENTINEL_DISPLAY_CHARS; return left >= 0; }
    if (isImageValue(item) && !rawSentinelBudgetEnabled()) { left -= IMAGE_SENTINEL_DISPLAY_CHARS; return left >= 0; }
    if (Array.isArray(item)) {
      left -= 2;
      for (const element of intrinsic ? Array.prototype.values.call(item) : item) { left -= 2; if (left < 0 || !visit(element, depth + 1)) return false; }
      return left >= 0;
    }
    const proto = Object.getPrototypeOf(item);
    if (Object.prototype.toString.call(item) !== '[object Object]' || (proto !== null && Object.getPrototypeOf(proto) !== null)) return false;
    left -= 4;
    for (const key of Object.keys(item)) {
      left -= key.length + 4;
      if (left < 0 || !visit((item as Record<string, unknown>)[key], depth + 1)) return false;
    }
    return left >= 0;
  };
  return visit(value, 0);
}

/**
 * The share of the context budget one tool output may fill. Compaction starts past three quarters of the budget and
 * brings the prompt back under half, so an eighth leaves room for the opening, several reads and the reply.
 */
export const OUTPUT_CONTEXT_SHARE = 1 / 8;
/** Characters per prompt token for sizing pages (the agent's initial estimate, before server calibration). */
export const PAGE_CHARS_PER_TOKEN = 3.5;

/** Default upper cap on characters shown per tool output page so wide windows (e.g. 128k) do not cause context rot. */
export const DEFAULT_MAX_SHOWN_CHARS = 10_000;

/**
 * How many characters of one output a message shows, from the call's context budget in prompt tokens:
 * scales with an eighth of the context window up to `DEFAULT_MAX_SHOWN_CHARS` (10,000 chars by default;
 * override via `options.maxChars` or `NATLANG_MAX_SHOWN_CHARS`, with `<= 0` or `Infinity` disabling the cap).
 * Never below `SHOWN_CHARS`; `null` (no budget) gives that floor.
 */
export function shownCharsFor(
  contextTokens: number | null | undefined,
  options?: { maxChars?: number },
): number {
  if (contextTokens === null || contextTokens === undefined || !Number.isFinite(contextTokens)) return SHOWN_CHARS;
  const envRaw = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.NATLANG_MAX_SHOWN_CHARS;
  const envCap = envRaw !== undefined && envRaw.trim() !== '' ? Number(envRaw) : undefined;
  const rawCap =
    options?.maxChars !== undefined
      ? options.maxChars
      : envCap !== undefined && Number.isFinite(envCap)
        ? envCap
        : DEFAULT_MAX_SHOWN_CHARS;
  const cap = rawCap <= 0 || !Number.isFinite(rawCap) ? Infinity : Math.max(SHOWN_CHARS, Math.floor(rawCap));
  return Math.min(cap, Math.max(SHOWN_CHARS, Math.floor(contextTokens * OUTPUT_CONTEXT_SHARE * PAGE_CHARS_PER_TOKEN)));
}

/**
 * The display share used to plan optional native compact-params state and its text supplement. It does not measure
 * model token capacity. A finite readout without a real state for an argument receives the complete value instead
 * (agent.ts `sealedValues`); it never decides from this shortened text alone.
 */
export const SEALED_VALUES_CONTEXT_SHARE = 1 / 2;

/** The native compaction text-supplement budget; Infinity with no context budget. */
export function sealedValuesChars(contextTokens: number | null | undefined): number {
  if (contextTokens === null || contextTokens === undefined || !Number.isFinite(contextTokens)) return Infinity;
  return Math.max(SCOPE_VALUE_CHARS, Math.floor(contextTokens * SEALED_VALUES_CONTEXT_SHARE * PAGE_CHARS_PER_TOKEN));
}

/** Detect the obsolete partial-input opt-out so finite readouts can reject it with a migration message. */
export function sealedValuesEnabled(): boolean {
  return (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.NATLANG_READOUT_WHOLE_VALUES !== '0';
}

/** Parts of a note: `holder` is the scope expression that holds the complete value; `next` a call that shows the next part. */
export type Where = { holder?: string; next?: string };

/**
 * The words of a note: `cut off: …; only this display is shortened, holder holds the complete value; next shows the
 * next part`. It says that the value is whole: models read the earlier `holder holds all of it` as data that was lost.
 */
export function noteText(what: string, where: Where = {}): string {
  return [what, ...(where.holder ? [`only this display is shortened, ${where.holder} holds the complete value`] : []),
    ...(where.next ? [`${where.next} shows the next part`] : [])].join('; ');
}
/** The note, the same in text and in code: `<<cut off: …; only this display is shortened, customers holds the complete value>>`. */
export const note = (what: string, where: Where = {}) => `<<${noteText(what, where)}>>`;

/** Move a slice boundary outside any Neuralese or Image sentinel span (`\uE002...\uE003`, `\uE000...\uE001`, or `\uE004...\uE005`). */
function avoidSentinelSplit(text: string, pos: number, side: 'head' | 'tail'): number {
  if (!hasNeuraleseSentinel(text) && !hasImageSentinel(text)) return pos;
  for (const [open, close] of [['\uE002', '\uE003'], ['\uE000', '\uE001'], [IMAGE_SENTINEL_OPEN, IMAGE_SENTINEL_CLOSE]] as const) {
    const lastOpen = text.lastIndexOf(open, Math.max(0, pos - 1));
    if (lastOpen < 0) continue;
    const nextClose = text.indexOf(close, lastOpen + 1);
    if (nextClose >= pos) return side === 'head' ? lastOpen : nextClose + 1;
  }
  return pos;
}

/**
 * Where a long text is cut: it shows [0, head) and [tail, end). Cuts move to a nearby line break when there is one,
 * so lines are not split. read_page's first page is exactly the head.
 */
export function cutPoints(text: string, budget = SHOWN_CHARS): { head: number; tail: number } {
  let head = Math.floor(budget * 0.75), tail = text.length - (budget - head);
  const headBreak = text.lastIndexOf('\n', head), tailBreak = text.indexOf('\n', tail);
  if (headBreak > head - 200) head = headBreak;
  if (tailBreak >= 0 && tailBreak < tail + 200) tail = tailBreak + 1;
  head = avoidSentinelSplit(text, head, 'head');
  tail = avoidSentinelSplit(text, tail, 'tail');
  if (tail < head) tail = head;
  return { head, tail };
}

/** A text as it fits in a message: whole if short, else its head and its tail with the note between them. */
export function cutText(text: string, where: Where = {}, budget = SHOWN_CHARS): string {
  if (displayLengthWithSentinels(text) <= budget) return text;
  const { head, tail } = cutPoints(text, budget);
  if (head >= tail) return text;
  return `${text.slice(0, head)}\n${note(`cut off: ${tail - head} of ${text.length} characters not shown`, where)}\n${text.slice(tail)}`;
}
