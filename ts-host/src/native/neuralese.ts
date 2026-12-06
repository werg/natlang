/**
 * Neuralese literals and references in the runtime (S0 §3, S4 §2.3, §3).
 *
 * A native state value has an opaque reference outside the model and native state parts on the wire:
 *
 * - **Reference form**, everywhere outside the model: `{ $neuralese: { type, id } }`, naming an archived `nzs1` state.
 * - **Transport form**: `native_state` content parts bind exact archived state artifacts at recorded positions.
 *
 * Between the two, the runtime's own conversation text marks a block with a private-use sentinel around its ID. The
 * agent's text handling (cut-offs, compaction, transcript) needs no special case for it; transports turn sentinels into
 * parts, and eval compilation turns them into `__neuralese("id")`, which the checker types from context.
 */
import { type NeuraleseBlockMeta, type NeuralesePort, type NeuraleseStore } from './neuralese-store.js';
import type { DialectBinding, Type, TypeEnv } from './types.js';
import { requireDataProperties, requirePlainRecordPrototype } from './value-shape.js';
import { IMAGE_SENTINEL_DISPLAY_CHARS, hasImageSentinel, inlineImagesEnabled, isImageUrlPart,
  lookupImage, replaceImageSentinelsWithText, type ImageRegistry, type ImageUrlContentPart } from './image.js';

export const NEURALESE_OPEN = '<|neuralese|>';
export const NEURALESE_CLOSE = '<|/neuralese|>';

/** Reference form of a soft value. */
export type NeuraleseRef = { readonly $neuralese: { readonly type: string; readonly id: string; readonly stop_gradient?: true; readonly source_occurrence?:string; readonly teacher_text?: true } };
/** Opaque reference to a named native coefficient artifact, never a flat Neuralese value block. */
export type NativeAdapterRef = { readonly $nativeAdapter: { readonly id: string } };
export const isNativeAdapterRef = (value: unknown): value is NativeAdapterRef => !!value && typeof value === 'object' &&
  Object.keys(value).length === 1 && '$nativeAdapter' in value &&
  !!(value as NativeAdapterRef).$nativeAdapter && /^nnt1_[a-z2-7]{52}$/.test((value as NativeAdapterRef).$nativeAdapter.id);
export function nativeAdapterRef(id: string): NativeAdapterRef {
  if (!/^nnt1_[a-z2-7]{52}$/.test(id)) throw new RangeError('native adapter references require a named nnt1 artifact ID');
  return Object.freeze({ $nativeAdapter: Object.freeze({ id }) });
}
/** Opaque typed reference to a named tensor artifact other than adapter coefficients. */
export type NativeTensorRefKind = Exclude<import('./neuralese-store.js').NativeTensorArtifactMetadata['kind'], 'adapter-coefficients'>;
export type NativeTensorRef = { readonly $nativeTensor: { readonly id: string; readonly kind: NativeTensorRefKind } };
const NATIVE_TENSOR_REF_KINDS = new Set<NativeTensorRefKind>([
  'parameter-set', 'parameter-gradient', 'parameter-update', 'state-gradient', 'optimizer-state',
  'adapter-basis', 'adapter-gradient', 'derivative-program',
]);
export const isNativeTensorRef = (value: unknown): value is NativeTensorRef => !!value && typeof value === 'object' &&
  !Array.isArray(value) && Object.keys(value).length === 1 && '$nativeTensor' in value &&
  !!(value as NativeTensorRef).$nativeTensor && Object.keys((value as NativeTensorRef).$nativeTensor).length === 2 &&
  /^nnt1_[a-z2-7]{52}$/.test((value as NativeTensorRef).$nativeTensor.id) &&
  NATIVE_TENSOR_REF_KINDS.has((value as NativeTensorRef).$nativeTensor.kind);
export function nativeTensorRef(id: string, kind: NativeTensorRefKind): NativeTensorRef {
  if (!/^nnt1_[a-z2-7]{52}$/.test(id) || !NATIVE_TENSOR_REF_KINDS.has(kind))
    throw new RangeError('native tensor references require an nnt1 artifact ID and a non-coefficient tensor kind');
  return Object.freeze({ $nativeTensor: Object.freeze({ id, kind }) });
}
export type NeuraleseTextPart = { type: 'text'; text: string };
export type NativeStateContentPart = { type: 'native_state'; id: string; stop_gradient?: true; source_occurrence?:string };
export type TeacherTextContentPart = { type: 'teacher_text'; id: string; value_type?: string; source_occurrence?: string };
export type RuntimeContentPart = NeuraleseTextPart | NativeStateContentPart | TeacherTextContentPart;
export type ContentPart = RuntimeContentPart | ImageUrlContentPart;

const NATIVE_SENTINEL_OPEN = '', NATIVE_SENTINEL_CLOSE = '';
const NATIVE_STATE_ID = /^nzs1_[a-z2-7]{52}$/;
const NATIVE_TENSOR_ID = /^nnt1_[a-z2-7]{52}$/;
const TEACHER_TEXT_ID = /^nzt1_[a-z2-7]{52}$/;
export function isNativeTensorArtifactId(value: unknown): value is string {
  return typeof value === 'string' && NATIVE_TENSOR_ID.test(value);
}
const NATIVE_SENTINEL = /(nzs1_[a-z2-7]{52})(!)?(?:@([^]+))?/g;
const TEACHER_TEXT_SENTINEL = /(nzt1_[a-z2-7]{52})(?:@([^]+))?/g;

export function isTeacherTextNeuraleseId(value: unknown): value is string { return typeof value === 'string' && TEACHER_TEXT_ID.test(value); }

export function isNativeStateId(value: unknown): value is string {
  return typeof value === 'string' && NATIVE_STATE_ID.test(value);
}

export function nativeStateSentinel(id: string, stopGradient = false, sourceOccurrence?:string): string {
  if (!isNativeStateId(id)) throw new TypeError(`not a native-state block ID: ${JSON.stringify(id)}`);
  if(sourceOccurrence!==undefined&&(typeof sourceOccurrence!=='string'||!sourceOccurrence))throw new TypeError('native source occurrence must be a nonempty string');
  return `${NATIVE_SENTINEL_OPEN}${id}${stopGradient ? '!' : ''}${sourceOccurrence ? '@'+encodeURIComponent(sourceOccurrence) : ''}${NATIVE_SENTINEL_CLOSE}`;
}

/**
 * `value` (messages, parts, sentinel text, tool-call argument JSON) with each native-state use's `source_occurrence`
 * dropped where `known(id, occurrence)` is false. A recorded trajectory names only writers it contains: a state whose
 * writer ran outside the record (an earlier task, a context item, a .nz file) is an external input
 * (spec/NEURALESE_GRAPH.md, "Record"), so the request, the server's capture and the graph events all agree on it.
 */
export function localNativeOccurrences<T>(value: T, known: (id: string, occurrence: string) => boolean): T {
  const visit = (item: unknown): unknown => {
    if (typeof item === 'string') return item.includes(NATIVE_SENTINEL_OPEN) ? item.replace(NATIVE_SENTINEL, (whole, id: string, stop?: string, occurrence?: string) =>
      occurrence !== undefined && !known(id, decodeURIComponent(occurrence)) ? nativeStateSentinel(id, !!stop) : whole) : item;
    if (Array.isArray(item)) return item.map(visit);
    if (!item || typeof item !== 'object') return item;
    const record = item as Record<string, unknown>;
    if (record.type === 'native_state' && typeof record.id === 'string' && typeof record.source_occurrence === 'string' &&
        !known(record.id, record.source_occurrence)) {
      const { source_occurrence: _dropped, ...rest } = record;
      return rest;
    }
    return Object.fromEntries(Object.entries(record).map(([key, entry]) => [key, visit(entry)]));
  };
  return visit(value) as T;
}

export function nativeStateSentinelIds(text: string): string[] {
  return [...text.matchAll(NATIVE_SENTINEL)].map(match => match[1]!);
}

export function runtimePartsToText(parts: readonly RuntimeContentPart[]): string {
  return parts.map(part => part.type === 'text' ? part.text : part.type === 'teacher_text' ? neuraleseSentinel(part.id,false,part.source_occurrence) : nativeStateSentinel(part.id,part.stop_gradient,part.source_occurrence)).join('');
}

export function runtimeTextToParts(text: string): RuntimeContentPart[] {
  const parts: RuntimeContentPart[] = [];
  const markers: { index:number; end:number; part:RuntimeContentPart }[] = [];
  for (const match of text.matchAll(/(nzs1_[a-z2-7]{52})(!)?(?:@([^]+))?/g))
    markers.push({index:match.index!,end:match.index!+match[0].length,part:{type:'native_state',id:match[1]!,
      ...(match[2]?{stop_gradient:true}:{}),...(match[3]?{source_occurrence:decodeURIComponent(match[3])}:{})}});
  for (const match of text.matchAll(/(nzt1_[a-z2-7]{52})(?:@([^]+))?/g))
    markers.push({index:match.index!,end:match.index!+match[0].length,part:{type:'teacher_text',id:match[1]!,
      ...(match[2]?{source_occurrence:decodeURIComponent(match[2])}:{})}});
  markers.sort((a,b)=>a.index-b.index);
  let last=0;
  for(const marker of markers){
    if(marker.index<last)continue;
    if(marker.index>last)parts.push({type:'text',text:text.slice(last,marker.index)});
    parts.push(marker.part);last=marker.end;
  }
  if(last<text.length||!parts.length)parts.push({type:'text',text:text.slice(last)});
  return parts;
}

export function nativeStateTextToParts(text: string): RuntimeContentPart[] {
  const parts: RuntimeContentPart[] = [];
  let last = 0;
  for (const match of text.matchAll(NATIVE_SENTINEL)) {
    if (match.index! > last) parts.push({ type: 'text', text: text.slice(last, match.index) });
    parts.push({ type: 'native_state', id: match[1]!,...(match[2]?{stop_gradient:true}:{}),...(match[3]?{source_occurrence:decodeURIComponent(match[3])}:{}) });
    last = match.index! + match[0].length;
  }
  if (last < text.length || !parts.length) parts.push({ type: 'text', text: text.slice(last) });
  return parts;
}

export function isNeuraleseId(value: unknown): value is string { return isNativeStateId(value) || isTeacherTextNeuraleseId(value); }

export function neuraleseRef(type: string, id: string, stopGradient = false, sourceOccurrence?:string, teacherText = false): NeuraleseRef {
  if (!(isNativeStateId(id) || teacherText && isTeacherTextNeuraleseId(id))) throw new TypeError(`not a Neuralese block ID: ${JSON.stringify(id)}`);
  if(sourceOccurrence!==undefined&&(typeof sourceOccurrence!=='string'||!sourceOccurrence))throw new TypeError('native source occurrence must be a nonempty string');
  return Object.freeze({ $neuralese: Object.freeze({ type, id,...(stopGradient?{stop_gradient:true as const}:{}),...(sourceOccurrence?{source_occurrence:sourceOccurrence}:{}),...(teacherText?{teacher_text:true as const}:{}) }) });
}

export function isNeuraleseRef(value: unknown): value is NeuraleseRef {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  if (keys.length !== 1 || keys[0] !== '$neuralese') return false;
  const body = (value as { $neuralese?: unknown }).$neuralese;
  return !!body && typeof body === 'object' && typeof (body as { type?: unknown }).type === 'string' &&
    (isNativeStateId((body as { id?: unknown }).id) && (body as {teacher_text?:unknown}).teacher_text === undefined ||
      isTeacherTextNeuraleseId((body as { id?: unknown }).id) && (body as {teacher_text?:unknown}).teacher_text === true) &&
    ((body as {stop_gradient?:unknown}).stop_gradient===undefined||(body as {stop_gradient?:unknown}).stop_gradient===true)&&
    ((body as {source_occurrence?:unknown}).source_occurrence===undefined||typeof (body as {source_occurrence?:unknown}).source_occurrence==='string'&&!!(body as {source_occurrence?:string}).source_occurrence)&&
    Object.keys(body).every(key => key === 'type' || key === 'id' || key === 'stop_gradient' || key === 'source_occurrence' || key === 'teacher_text');
}

/** A sealed reference cannot hide extra evidence beside the state or coefficient payload it names. */
export function requireCompleteNativeRef(value: NeuraleseRef | NativeAdapterRef, label: string): void {
  const field = '$nativeAdapter' in value ? '$nativeAdapter' : '$neuralese';
  requirePlainRecordPrototype(value, label);
  requireDataProperties(value, label, [field]);
  const body = Object.getOwnPropertyDescriptor(value, field)!.value as object;
  requirePlainRecordPrototype(body, label);
  requireDataProperties(body, label, field === '$nativeAdapter' ? ['id'] :
    ['type', 'id', 'stop_gradient', 'source_occurrence', 'teacher_text']);
}

/** The conversation-text marker for a block. */
export function neuraleseSentinel(id: string, stopGradient = false, sourceOccurrence?:string): string {
  if (isTeacherTextNeuraleseId(id)) return `${id}${sourceOccurrence ? '@'+encodeURIComponent(sourceOccurrence) : ''}`;
  if (isNativeTensorArtifactId(id)) throw new Error('neuralese-native-tensor-as-state: named tensor artifacts are not communication state; use NativeTensor for portable tensor references and NativeAdapter only for coefficient actors');
  return nativeStateSentinel(id, stopGradient, sourceOccurrence);
}

/** Per-use derivative metadata survives conversation plumbing, never model tokens. */
export function neuraleseRefSentinel(ref:NeuraleseRef):string {
  return neuraleseSentinel(ref.$neuralese.id,ref.$neuralese.stop_gradient,ref.$neuralese.source_occurrence);
}

/**
 * A Neuralese value as plain text, where no state can be shown (console output): one line that says what it is and what
 * to do with it. The reference's JSON (`{"$neuralese":{…,"id":"nzs1_…"}}`) read as garbled data, and its id as a page to read.
 */
export function neuraleseDisplayText(ref: NeuraleseRef): string {
  return `[${ref.$neuralese.type} value: opaque in code; its content is where it was given to you, so pass it on as is, ` +
    'or write await read(value) for an ordinary copy]';
}

/** The block a text consists of exactly, if it is one sentinel. */
export function soleSentinel(text: string): string | undefined {
  return soleSentinelUse(text)?.id;
}

export function soleSentinelUse(text:string):{id:string;stop_gradient?:true;source_occurrence?:string;teacher_text?:true}|undefined {
  const match=/^(nzs1_[a-z2-7]{52})(!)?(?:@([^]+))?$/.exec(text);
  if(match)return { id:match[1]!,...(match[2]?{stop_gradient:true}:{}),...(match[3]?{source_occurrence:decodeURIComponent(match[3])}:{}) };
  const teacher=/^(nzt1_[a-z2-7]{52})(?:@([^]+))?$/.exec(text);
  return teacher?{id:teacher[1]!,teacher_text:true,...(teacher[2]?{source_occurrence:decodeURIComponent(teacher[2])}:{})}:undefined;
}

export const hasNeuraleseSentinel = (text: string): boolean => text.includes(NATIVE_SENTINEL_OPEN) || /nzt1_[a-z2-7]{52}/.test(text);

/**
 * Effective display width charged to one Neuralese sentinel in preview/scope budgets.
 * Internal sentinels (`\uE002nzs1_...@...\uE003`) are ~60-110 chars of transport metadata,
 * whereas the model sees one compact native-state block. Opt out with `NATLANG_RAW_SENTINEL_BUDGET=1`.
 */
export const NEURALESE_SENTINEL_DISPLAY_CHARS = 16;

export function rawSentinelBudgetEnabled(): boolean {
  return (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.NATLANG_RAW_SENTINEL_BUDGET === '1';
}

/** Character length of conversation text for preview budgets, charging each Neuralese or Image sentinel a compact fixed width. */
export function displayLengthWithSentinels(text: string): number {
  const hasNeuralese = hasNeuraleseSentinel(text);
  const hasImage = hasImageSentinel(text);
  if ((!hasNeuralese && !hasImage) || rawSentinelBudgetEnabled()) return text.length;
  let total = 0;
  for (const part of runtimeTextToParts(text)) {
    if (part.type !== 'text') { total += NEURALESE_SENTINEL_DISPLAY_CHARS; continue; }
    if (!hasImage || !hasImageSentinel(part.text)) { total += part.text.length; continue; }
    let last = 0;
    for (const match of part.text.matchAll(/\uE004(nzi1_[a-z2-7]{52})\uE005/g)) {
      total += (match.index! - last) + IMAGE_SENTINEL_DISPLAY_CHARS;
      last = match.index! + match[0].length;
    }
    total += part.text.length - last;
  }
  return total;
}

/** Block IDs a text refers to. */
export function sentinelIds(text: string): string[] { return runtimeTextToParts(text).filter(part=>part.type!=='text').map(part=>part.id); }

export type TextToPartsOptions = {
  images?: ImageRegistry;
  inlineImages?: boolean;
  fallbackReason?: string;
  /** Sealed readouts cannot recover omitted payloads with tools; refuse every image-summary fallback. */
  requirePayloads?: boolean;
};

/** Conversation text to content parts: text runs, Neuralese blocks, and inline image_url parts. */
export function textToParts(text: string, options: TextToPartsOptions = {}): ContentPart[] {
  const inline = options.inlineImages ?? inlineImagesEnabled();
  if (!hasImageSentinel(text)) return runtimeTextToParts(text);
  if (!inline) {
    if (options.requirePayloads) throw new Error('decision-input-unrepresentable: the selected decision model cannot receive this image payload; use a model with inline image support or a tool-capable function.');
    const replaced = replaceImageSentinelsWithText(text, { images: options.images, fallbackReason: options.fallbackReason });
    return runtimeTextToParts(replaced);
  }
  const parts: ContentPart[] = [];
  const pushText = (piece: string) => {
    if (!piece) return;
    const last = parts.at(-1);
    if (last?.type === 'text') last.text += piece;
    else parts.push({ type: 'text', text: piece });
  };
  const markers: { index: number; end: number; part: ContentPart }[] = [];
  for (const match of text.matchAll(/(nzs1_[a-z2-7]{52})(!)?(?:@([^]+))?/g))
    markers.push({ index: match.index!, end: match.index! + match[0].length, part: { type: 'native_state', id: match[1]!,
      ...(match[2] ? { stop_gradient: true } : {}), ...(match[3] ? { source_occurrence: decodeURIComponent(match[3]) } : {}) } });
  for (const match of text.matchAll(/(nzt1_[a-z2-7]{52})(?:@([^]+))?/g))
    markers.push({ index: match.index!, end: match.index! + match[0].length, part: { type: 'teacher_text', id: match[1]!,
      ...(match[2] ? { source_occurrence: decodeURIComponent(match[2]) } : {}) } });
  for (const match of text.matchAll(/\uE004(nzi1_[a-z2-7]{52})\uE005/g)) {
    const id = match[1]!;
    const img = lookupImage(id, options.images);
    if (!img && options.requirePayloads) throw new Error('decision-input-unrepresentable: a registered image payload is unavailable; pass the image value again before deciding.');
    const part: ContentPart = img
      ? { type: 'image_url', image_url: { url: img.toDataUrl() } }
      : { type: 'text', text: `[Image ${id}: binary image data unavailable]` };
    markers.push({ index: match.index!, end: match.index! + match[0].length, part });
  }
  markers.sort((a, b) => a.index - b.index);
  let last = 0;
  for (const marker of markers) {
    if (marker.index < last) continue;
    if (marker.index > last) pushText(text.slice(last, marker.index));
    if (marker.part.type === 'text') pushText(marker.part.text);
    else parts.push(marker.part);
    last = marker.end;
  }
  if (last < text.length) pushText(text.slice(last));
  if (!parts.length) parts.push({ type: 'text', text: '' });
  return parts;
}

export const isContentParts = (value: unknown): value is ContentPart[] => Array.isArray(value) && value.length > 0 &&
  value.every(part => part && typeof part === 'object' && ((part.type === 'text' && typeof part.text === 'string') ||
    (part.type === 'native_state' && isNativeStateId(part.id) && (part.stop_gradient===undefined||part.stop_gradient===true)&&
      (part.source_occurrence===undefined||typeof part.source_occurrence==='string'&&!!part.source_occurrence)) ||
    (part.type === 'teacher_text' && isTeacherTextNeuraleseId(part.id) &&
      (part.source_occurrence===undefined||typeof part.source_occurrence==='string'&&!!part.source_occurrence)) ||
    isImageUrlPart(part)));

/** Content parts to conversation text. */
export function partsToText(parts: readonly ContentPart[]): string {
  return parts.map(part => {
    if (part.type === 'text') return part.text;
    if (part.type === 'image_url') return `[Image ${part.image_url.url.slice(0, 32)}...]`;
    if (part.type === 'teacher_text') return neuraleseSentinel(part.id, false, part.source_occurrence);
    return nativeStateSentinel(part.id, part.stop_gradient, part.source_occurrence);
  }).join('');
}

/**
 * Eval source with its literals as calls the checker types from their context (see compiler/neuralese.ts). A template
 * that is exactly one block is a soft function body, ``nl.with({ … })`${__neuralese.body("nzs1_…")}` ``.
 */
export function nativeLiteralArguments(id:string,constant=false,source?:string):string {
  return JSON.stringify(id)+(source?`, ${constant?'true':'undefined'}, ${JSON.stringify(source)}`:constant?', true':'');
}

export function sourceWithLiteralCalls(code: string): string {
  const pattern = /(nzs1_[a-z2-7]{52})(!)?(?:@([^]+))?/g;
  const body = new RegExp('`(?:' + pattern.source + ')`', 'g');
  const args=(native:string,stop:string|undefined,source:string|undefined)=>
    nativeLiteralArguments(native,!!stop,source?decodeURIComponent(source):undefined);
  return code.replace(body, (_, native: string, stop: string | undefined, source: string | undefined) =>
    `\`\${__neuralese.body(${args(native,stop,source)})}\``)
    .replace(pattern, (_, native: string, stop: string | undefined, source: string | undefined) => `__neuralese(${args(native,stop,source)})`);
}

/**
 * Store each block a model wrote as marker text (`<|neuralese|>…<|/neuralese|>`) through `port`, and return the text
 * with native-state sentinels in their place. Backends that write native states return parts instead. An unclosed
 * literal is written as truncated by the configured native-state port.
 */
export async function writeLiterals(text: string, port: NeuralesePort | undefined,
  producer: Record<string, unknown> = {}): Promise<{ text: string; parts: ContentPart[]; blocks: NeuraleseBlockMeta[] }> {
  if (!text.includes(NEURALESE_OPEN)) return { text, parts: [{ type: 'text', text }], blocks: [] };
  if (!port) throw new NeuraleseUnsupportedError('the model wrote a Neuralese literal, but this runtime has no Neuralese port');
  let out = '', rest = text;
  const blocks: NeuraleseBlockMeta[] = [];
  const parts: ContentPart[] = [];
  while (true) {
    const open = rest.indexOf(NEURALESE_OPEN);
    if (open < 0) { out += rest; if (rest) parts.push({ type: 'text', text: rest }); break; }
    const prefix = rest.slice(0, open);
    out += prefix; if (prefix) parts.push({ type: 'text', text: prefix });
    const body = rest.slice(open + NEURALESE_OPEN.length);
    const close = body.indexOf(NEURALESE_CLOSE);
    const inner = close < 0 ? body : body.slice(0, close);
    const block = await port.write(inner, { producer, truncated: close < 0 });
    if (!isNativeStateId(block.id) && !(isTeacherTextNeuraleseId(block.id) && block.producer?.kind === 'teacher-text-emulation'))
      throw new NeuraleseUnsupportedError('the configured write port must return an archived native state or an explicitly enabled teacher-text artifact');
    blocks.push(block);
    out += neuraleseSentinel(block.id);
    parts.push(isTeacherTextNeuraleseId(block.id) ? { type: 'teacher_text', id: block.id, ...(typeof producer.result_type==='string'?{value_type:producer.result_type}:{}) } : { type: 'native_state', id: block.id });
    if (close < 0) break;
    rest = body.slice(close + NEURALESE_CLOSE.length);
  }
  return { text: out, parts, blocks };
}

/** A backend or runtime without Neuralese support was asked to carry a soft value. No text fallback exists. */
export class NeuraleseUnsupportedError extends Error {
  readonly code = 'neuralese-unsupported-backend';
  constructor(detail: string) { super(`neuralese-unsupported-backend: ${detail}`); this.name = 'NeuraleseUnsupportedError'; }
}

/** What every no-writer fault says, so it is recognised across the eval boundary (which keeps only an error's message). */
export const NO_NEURALESE_WRITER = 'this runtime has no Neuralese writer; run it with a Neuralese port ' +
  '(a native-state server, or the literal-text transport of a remote teacher)';

/**
 * A declared Neuralese<T> boundary needs a writer and the runtime has none: a fault of the runtime's configuration that
 * no model action can repair. It ends the run instead of becoming a tool result (teacher-gen-20261119/gap-v1: models
 * fed this error retried the same return until the 40-call budget, in 1,833 of 2,191 failed teacher episodes).
 */
export class NeuraleseNoWriterError extends NeuraleseUnsupportedError {
  constructor(detail: string) { super(`${detail}: ${NO_NEURALESE_WRITER}`); this.name = 'NeuraleseNoWriterError'; }
}

/** Whether `error`, or any error in its cause chain, is a no-writer configuration fault (see NeuraleseNoWriterError). */
export function isNoNeuraleseWriterFault(error: unknown): boolean {
  for (let current = error, depth = 0; current && depth < 16; current = (current as { cause?: unknown }).cause, depth++) {
    if (current instanceof NeuraleseNoWriterError) return true;
    if (current instanceof Error && current.message.includes(NO_NEURALESE_WRITER)) return true;
  }
  return false;
}

/** A soft value met a reader or slot of another dialect. Values are never reused across dialects (NEURALESE_DIALECTS.md). */
export class NeuraleseDialectError extends Error {
  readonly code = 'neuralese-dialect-mismatch';
  constructor(detail: string) { super(`neuralese-dialect-mismatch: ${detail}`); this.name = 'NeuraleseDialectError'; }
}

/** A native reader's explicit, checkpoint-bound adaptation capabilities from /info. */
export type NativeStateConsumer = { architecture: string; checkpoint_sha256: string;
  tokenizer_fingerprint: string; embedding_weight_sha256: string; consumption_modes: string[] };

export function nativeStateConsumerFromInfo(info: Record<string, unknown>): NativeStateConsumer | undefined {
  const native = info.native_state as Record<string, unknown> | undefined;
  if (native?.enabled !== true) return undefined;
  if (typeof native.architecture !== 'string' || !native.architecture ||
      ['checkpoint_sha256', 'tokenizer_fingerprint', 'embedding_weight_sha256'].some(key =>
        typeof native[key] !== 'string' || !/^[0-9a-f]{64}$/.test(native[key] as string)) ||
      native.consumption_modes !== undefined && (!Array.isArray(native.consumption_modes) || native.consumption_modes.some(mode => typeof mode !== 'string')))
    throw new NeuraleseUnsupportedError('native consumer must declare its model identity and actual state consumption modes');
  if (!Array.isArray(native.consumption_modes)) return undefined;
  return { architecture: native.architecture, checkpoint_sha256: native.checkpoint_sha256 as string,
    tokenizer_fingerprint: native.tokenizer_fingerprint as string,
    embedding_weight_sha256: native.embedding_weight_sha256 as string,
    consumption_modes: [...native.consumption_modes] as string[] };
}

/** Runtime configuration for soft values. */
export type NeuraleseRuntimeOptions = {
  store: NeuraleseStore;
  /** Case-local exact-text sidecar for explicit teacher-only provider emulation; it contains no tensors. */
  teacherText?: { get(id: string): { id: string; type: string; dialect: 'nd:teacher-text/1'; body: string; body_sha256: string;
    producer_call_id: string; writer_node?: string; type_aliases?: Record<string, string> } | undefined;
    recordWriter(id: string, node: string): void };
  nativeStateConsumer?: NativeStateConsumer;
  /** Refresh a server-backed reader identity before binding state to a model prompt. */
  nativeStateConsumerForCall?: () => Promise<NativeStateConsumer | undefined>;
  /** Writes native state spans for literal text a model returns in a declared typed result. */
  port?: NeuralesePort;
  /**
   * The dialect the runtime's model reads and writes, which `DefaultDialect` stands for. Defaults to the port's; set it
   * when a server writes the blocks (no port in-process). Hosts check it at startup against the server's
   * `/v1/neuralese/info` (`NatlangRuntime.readerDialect()`). It must equal the port's dialect when both are set.
   */
  dialect?: string;
  /**
   * Soft forms of the runtime's prompt pieces (system-prompts.ts), used in place of their text under a Neuralese
   * driver. Their blocks must be in `store` or on the server.
   */
  systemPrompts?: ReadonlyMap<string, { readonly text: string; readonly value: NeuraleseRef }>;
  /**
   * The Neuralese instance of the builtin `view(value, instructions?)` (neuralese/view.ts `serverViewer`): the opening
   * listing shows a view of each argument it would cut off, written for the receiving call's instructions
   * (prompt.ts `listingViewInstructions`), while the variable keeps the whole value.
   */
  view?: ((site: { value: string; instructions?: string }, budget?: { maxRequests: number | null; maxTokens: number | null;
    onUsage: (usage: { requests: number; tokens: number }) => void }) => Promise<NeuraleseRef | undefined>) & { budgeted?: true };
  /**
   * The in-context capture of a sampled reply (learned operators, OPERATORS_RESTORE_20261117.md §3.1): a server with
   * `native.capture` captures the exact sampled ids; the managed llama-server and the page force the same ids as a
   * produce span with a grammar (model/native-operator.ts `grammarCapture`).
   */
  capture?: import('./operator-frames.js').NativeCapture;
  /**
   * Prime a static state from its text at its real position in a call (`native.init-body`): `call` is the call's
   * request with `placeholder` (a state written from the same text) where the text stands. Program guidance is primed
   * this way in the first call that uses it (agent.ts `runtimeProgramGuidance`), like every soft state (tune/soft.py).
   */
  prime?: (call: { messages: unknown[]; tools: unknown[] }, placeholder: string, text: string, type: string) =>
    Promise<import('./neuralese-store.js').NeuraleseBlockMeta>;
  /** The agent's `compaction` setting for hosts that configure the runtime through these options (agent.ts). */
  compaction?: import('../runtime/pluggable.js').PluggableSetting;
};

/**
 * The dialect a runtime with these options reads (DECISIONS.md 2026-10-09: dialects are static facts): the declared
 * dialect, else the port's; null for a text-only runtime.
 */
export function readerDialect(options: NeuraleseRuntimeOptions | undefined): string | null {
  const declared = options?.dialect, port = options?.port?.dialect;
  if (declared !== undefined && port !== undefined && declared !== port)
    throw new NeuraleseDialectError(`the runtime declares dialect ${JSON.stringify(declared)}, but its write port writes ` +
      `${JSON.stringify(port)}; configure a port of the declared dialect, or declare ${JSON.stringify(port)}`);
  return declared ?? port ?? null;
}

/** The dialect binding of type checks under these options (TypeEnv.dialects); undefined without Neuralese. */
export function dialectBinding(options: NeuraleseRuntimeOptions | undefined): DialectBinding | undefined {
  if (!options) return undefined;
  const dialect = readerDialect(options), store = options.store;
  return { dialect, blockDialect: id => store.peek?.(id)?.dialect,
    nativeDefaultCompatible: (id, source, target) => {
      const consumer = options.nativeStateConsumer;
      if (!isNativeStateId(id) || !consumer || !source.startsWith('native-state/')) return false;
      if (target !== `native-state/${consumer.architecture}`) return false;
      return consumer.consumption_modes.includes('best-effort-text-retokenization');
    } };
}

/** A model driver that carries content parts. Transports mark themselves by setting `neuralese: true`. */
export const supportsNeuralese = (driver: unknown): boolean =>
  typeof driver === 'function' && (driver as { neuralese?: unknown }).neuralese === true;

/** A model driver whose backend applies guided generation (the `guidance` request field): natlang's servers. The managed
 * llama.cpp fork marks itself with `guidance: true`; Neuralese transports are natlang's servers too. */
export const supportsGuidance = (driver: unknown): boolean =>
  supportsNeuralese(driver) || (typeof driver === 'function' && (driver as { guidance?: unknown }).guidance === true);

export type EncodeMessagesOptions = TextToPartsOptions & {
  /** When false, tool-call `arguments` with image sentinels stay valid JSON strings with crisp text summaries (for OpenAI-compatible endpoints). Default true. */
  toolCallPartArrays?: boolean;
};

/**
 * Request messages with sentinels turned into content parts: message `content`, and each tool call's `arguments`,
 * become part arrays where they hold Neuralese blocks or inline images. Messages without blocks/images are unchanged.
 */
export function encodeMessages(messages: readonly unknown[], options: EncodeMessagesOptions = {}): { messages: unknown[]; blocks: number; images: number } {
  let blocks = 0;
  let images = 0;
  const hasAnySentinel = (text: string) => hasNeuraleseSentinel(text) || hasImageSentinel(text);
  const encode = (text: string): string | ContentPart[] => {
    if (!hasAnySentinel(text)) return text;
    const parts = textToParts(text, options);
    const blockCount = parts.filter(part => part.type === 'native_state' || part.type === 'teacher_text').length;
    const imageCount = parts.filter(part => part.type === 'image_url').length;
    blocks += blockCount;
    images += imageCount;
    if (blockCount === 0 && imageCount === 0) return parts.map(part => (part as NeuraleseTextPart).text).join('');
    return parts;
  };
  const out = messages.map(message => {
    if (!message || typeof message !== 'object') return message;
    const record = message as Record<string, unknown>;
    let changed: Record<string, unknown> | undefined;
    if (typeof record.content === 'string' && hasAnySentinel(record.content))
      changed = { ...record, content: encode(record.content) };
    if (Array.isArray(record.tool_calls) && record.tool_calls.some(call =>
        typeof (call as { function?: { arguments?: unknown } })?.function?.arguments === 'string' &&
        hasAnySentinel((call as { function: { arguments: string } }).function.arguments)))
      changed = { ...(changed ?? record), tool_calls: record.tool_calls.map(call => {
        const fn = (call as { function?: { arguments?: unknown } }).function;
        if (typeof fn?.arguments !== 'string' || !hasAnySentinel(fn.arguments)) return call;
        if (!hasNeuraleseSentinel(fn.arguments) && options.toolCallPartArrays === false) {
          if (options.requirePayloads) throw new Error('decision-input-unrepresentable: this decision transport cannot carry an image in a captured tool-call argument; pass it as an input argument or use a compatible model.');
          return { ...(call as object), function: { ...fn, arguments: replaceImageSentinelsWithText(fn.arguments,
            { images: options.images, fallbackReason: options.fallbackReason, jsonEscape: true }) } };
        }
        return { ...(call as object), function: { ...fn, arguments: encode(fn.arguments) } };
      }) };
    return changed ?? message;
  });
  return { messages: out, blocks, images };
}

/**
 * A model turn with its native state in conversation-text form: part arrays from the native backend and source
 * markers in the reply text or call arguments become opaque runtime sentinels.
 */
type TurnValueExpectation = { type: Type; env: TypeEnv };

function expectedValueTypes(expected: TurnValueExpectation | undefined): Type[] {
  if (!expected) return [];
  const type = expected.env.resolve(expected.type);
  if (type.kind === 'refined' || type.kind === 'untrusted') return expectedValueTypes({ ...expected, type: type.base });
  if (type.kind === 'union') return type.members.flatMap(member => expectedValueTypes({ ...expected, type: member }));
  return [type];
}

function acceptsNativeStateParts(expected: TurnValueExpectation | undefined): boolean {
  if (!expected) return false;
  const type = expected.env.resolve(expected.type);
  if (type.kind === 'refined' || type.kind === 'untrusted')
    return acceptsNativeStateParts({ ...expected, type: type.base });
  if (type.kind === 'neuralese' || type.kind === 'prim' && type.name === 'unknown') return true;
  if (type.kind === 'union') return type.members.some(member => acceptsNativeStateParts({ ...expected, type: member }));
  if (type.kind === 'list' || type.kind === 'dict') return acceptsNativeStateParts({ ...expected, type: type.element });
  return false;
}

function acceptsNativeStateList(expected: TurnValueExpectation | undefined): boolean {
  return expectedValueTypes(expected).some(type => type.kind === 'list' &&
    acceptsNativeStateParts({ env: expected!.env, type: type.element }));
}

function expectedChild(expected: TurnValueExpectation | undefined, key: string, container: unknown): TurnValueExpectation | undefined {
  const candidates = expectedValueTypes(expected).filter(type => {
    if (type.kind !== 'record' || !container || typeof container !== 'object') return true;
    return type.fields.every(field => {
      if (!Object.hasOwn(container, field.name)) return true;
      const discriminants = expectedValueTypes({ env: expected!.env, type: field.type });
      return !discriminants.length || !discriminants.every(member => member.kind === 'lit') ||
        discriminants.some(member => member.kind === 'lit' &&
          member.value === (container as Record<string, unknown>)[field.name]);
    });
  });
  const members = candidates.flatMap(type => type.kind === 'record' ?
    type.fields.filter(field => field.name === key).map(field => field.type) :
    type.kind === 'list' || type.kind === 'dict' ? [type.element] : []);
  return members.length && expected ? { env: expected.env,
    type: members.length === 1 ? members[0]! : { kind: 'union', members } } : undefined;
}

export async function decodeTurnValue(value: unknown, port: NeuralesePort | undefined,
  producer: Record<string, unknown>, written?: NeuraleseBlockMeta[], expected?: TurnValueExpectation,
  nativeStateText?: (id: string) => Promise<string | undefined>): Promise<unknown> {
  const valueBoundary = producer.marker_context === 'return-result' || producer.marker_context === 'other-tool-argument';
  if (typeof value === 'string') {
    const types = expectedValueTypes(expected);
    const explicitlyNeuralese = types.some(type => type.kind === 'neuralese') &&
      !types.some(type => type.kind === 'prim' && ['string', 'Blob', 'unknown'].includes(type.name) ||
        type.kind === 'lit' && typeof type.value === 'string');
    if (!value.includes(NEURALESE_OPEN) || valueBoundary && !explicitlyNeuralese) return value;
    const { text, parts, blocks } = await writeLiterals(value, port, producer);
    written?.push(...blocks);
    return valueBoundary ? parts : text;
  }
  if (isContentParts(value)) {
    if (!valueBoundary) return decodeTurnValue(partsToText(value), port, producer, written);
    // A single actual state part is already the declared soft value when the
    // result type admits Neuralese (or unknown). Other declared result types
    // receive the state artifact's authenticated stored text in its original
    // position; they must not be handed an opaque-reference array.
    const hasNonText = value.some(part => part.type !== 'text');
    if (!hasNonText) return value.map(part => (part as NeuraleseTextPart).text).join('');
    const onlyStateReferences = value.length > 0 && value.every(part => part.type === 'native_state' || part.type === 'teacher_text');
    if (onlyStateReferences && acceptsNativeStateParts(expected)) {
      if (acceptsNativeStateList(expected))
        return value.map(part => part.type === 'teacher_text' ? neuraleseSentinel(part.id, false, part.source_occurrence) : nativeStateSentinel(part.id, part.stop_gradient, part.source_occurrence));
      return value.map(part => part.type === 'teacher_text' ? neuraleseRef(part.value_type ?? 'Neuralese<unknown>', part.id, false, part.source_occurrence, true) : ({ ...part }));
    }
    if (value.some(part => part.type === 'native_state') && expected && nativeStateText) {
      const text: string[] = [];
      for (const part of value) {
        if (part.type === 'text') text.push(part.text);
        else if (part.type === 'native_state') {
          const stored = await nativeStateText(part.id);
          if (stored === undefined) throw new NeuraleseUnsupportedError(
            `native state ${part.id} has no authenticated stored text for the declared ordinary result`);
          text.push(stored);
        } else {
          throw new NeuraleseUnsupportedError('native-state text conversion received an unsupported content part');
        }
      }
      return text.join('');
    }
    // Keep unsupported or untyped transport parts intact for the existing
    // exact value checker to reject; never coerce their IDs into ordinary data.
    return value.map(part => ({ ...part }));
  }
  if (Array.isArray(value)) return Promise.all(value.map((item, index) =>
    decodeTurnValue(item, port, producer, written, expectedChild(expected, String(index), value), nativeStateText)));
  if (value && typeof value === 'object') {
    const entries = await Promise.all(Object.entries(value).map(async ([key, item]) =>
      [key, await decodeTurnValue(item, port, producer, written, expectedChild(expected, key, value), nativeStateText)]));
    return Object.fromEntries(entries);
  }
  return value;
}
