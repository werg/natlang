import { checkHost, DEFAULT_DIALECT, fitsType, formatType, NATLANG_SIGNATURE, parseAliases, parseType, signatureFits, signatureOf, TypeEnv, TypeSyntaxError, UnreadableAliasError } from './types.js';
import type { Type } from './types.js';
import { FileHandle, Folder, FolderHandle, type FolderTransaction } from './scoped-fs.js';
import { isNeuraleseRef, isNativeTensorRef, neuraleseRef, soleSentinelUse, isContentParts, partsToText } from './neuralese.js';
import { asImageValue, imageMetadataDump, isImageValue, type NatlangImage } from './image.js';
import { isFusedRef } from './fusion-blocks.js';
import { isPlainObject } from '../runtime/plain-object.js';

export const MISSING = Symbol('natlang-missing');
export type Missing = typeof MISSING;
/** A live host object (Date, Map, class instance, function, ...) carried by identity. */
export interface LiveObject { readonly __natlangLive?: never }
export type Value = null | boolean | number | string | Value[] | { [key: string]: Value } |
  Pending | Missing | Folder | FolderHandle | FileHandle | NatlangImage | LiveObject;
export type Status = 'unreduced' | 'running' | 'quiesced' | 'waiting' | 'done';

/** Live captured binding of an inline lambda: read at each eval, written back when an eval succeeds. */
export type CaptureCell = { name: string; type: string; mutable: boolean; get(): unknown; set?(value: unknown): void;
  /** The bound skill that injected this binding (S2 scope injection), when one did. */
  skill?: string };

/** One natural-language function invocation: its typed scope, instructions, and progress. */
export type LambdaNode = { nodeKind: 'lambda'; type: Type; types: Record<string, Type>; typesSrc: Record<string, string>;
  status: Status; note: string; attempts: number; steps: number;
  body: string; originalBody?: string; args: Record<string, Value>; return: Value;
  let: Record<string, Value>; letTypes: Record<string, Type>;
  /** Callable context: the record tree of the function's callable folder (see runtime/loader.ts). */
  codebase: Record<string, unknown>; functionName: string;
  subtype: 'function' | 'directory-reducer'; projectTransaction?: FolderTransaction;
  /** Set when a compiled case stopped and the agent takes over: what the case already did (calls/dispatch.ts). */
  handoff?: string;
  extraTransactions?: FolderTransaction[];
  reducerMode: '' | 'apply' | 'direct';
  captures?: Record<string, CaptureCell>;
  /**
   * Skills bound in this call's context (S2 progressive disclosure): the opening's listing, and every readable
   * document by its `read_code` target (`skills.<name>`, `skills.<name>/<path>`).
   */
  skills?: { listing: string; documents: Record<string, string>; declarations: string;
    /** Exact bound project skill files; propagated only to inline children of this invocation. */
    files?: Record<string, string | Uint8Array>;
    inventory?: { name: string; revision: string }[] };
  /** Constructors for class-typed host contracts. */
  hostClasses?: ReadonlyMap<string, Function>;
  /** `decision`: answer by scoring the finite result values in one pass (native/decision.ts). `json`: direct structured
   * JSON reply without tools, validated against the declared return type. `template`: the first turn's reply is forced
   * to `return_result` with the value written as a block (a Neuralese result) or decoded. */
  readout?: 'decision' | 'instant' | 'json' | 'template';
  /** True when invoked through `decide(...)`, forbidding unscored generative fallback. */
  requireScoredDecision?: boolean;
  /** Tools this call is not offered: its definition's `withhold:` frontmatter (runtime/loader.ts WITHHOLDABLE_TOOLS). */
  withheldTools?: string[];
  /** Sources of the codebase this call can read but not edit: its definition's `protect:` frontmatter, resolved
   * (runtime/loader.ts protectedSources). */
  protectedSources?: string[];
  /** The definition's `ensures:` postconditions on a proposed result (runtime/contracts.ts): empty when they hold. */
  ensures?: (value: Value) => Promise<import('./refinement.js').RefinementFailure[]>;
  /** The definition's `writes:` type (runtime/writes.ts): the files a directory reducer's call writes, and their text. */
  writes?: string;
  /** The definition's `budget:` frontmatter (runtime/loader.ts CallBudget): per-call turn/token/context bounds. */
  budget?: { maxTurns?: number; turnTokens?: number; maxTokens?: number; contextTokens?: number } };
export type Pending = LambdaNode;
/** `text`, when set, is the whole model-facing line (a sentence without the `path: code` prefix); `code` stays for traces. */
export type Diagnostic = { path: string; code: string; expected?: string; got?: string; text?: string };

export class Reject extends Error {
  constructor(readonly diagnostics: Diagnostic[]) {
    super(diagnostics.map(d => d.text ?? [ `${d.path}: ${d.code}`, d.expected ? `expected ${d.expected}` : '',
      d.got ? `got ${d.got}` : '' ].filter(Boolean).join(', ')).join('; '));
  }
}
const reject = (path: string, code: string, expected?: string, got?: string): never => {
  throw new Reject([{ path, code, expected, got }]);
};
export const isPlainRecord = isPlainObject;
const plain = isPlainRecord;
export const isPending = (value: unknown): value is Pending => plain(value) && value.nodeKind === 'lambda';

/** A value that is carried by identity: anything other than portable data, pending nodes, folder/tree handles, and binary Image values. */
export const isLive = (value: unknown): value is LiveObject => typeof value === 'function' ||
  (value !== null && typeof value === 'object' && !Array.isArray(value) && !plain(value) &&
    !(value instanceof Folder) && !(value instanceof FolderHandle) && !(value instanceof FileHandle) && !isImageValue(value));

const liveIds = new WeakMap<object, number>();
let nextLiveId = 1;
/** Stable per-process identity for a live value, used in traces and previews. */
export function liveId(value: object): number {
  let id = liveIds.get(value);
  if (id === undefined) { id = nextLiveId++; liveIds.set(value, id); }
  return id;
}
/** Presentation identities belong to an execution, not the hosting process.
 * Keep process identities above for trace serialization; fresh replay should
 * show the same labels without losing aliases between objects in one run.
 */
export function createLiveIdentity(): (value: object) => number {
  const ids = new WeakMap<object, number>(); let next = 1;
  return value => { let id = ids.get(value); if (id === undefined) { id = next++; ids.set(value, id); } return id; };
}
const scopedLiveIdentities = new WeakMap<object, (value: object) => number>();
export function scopedLiveIdentity(scope: object): (value: object) => number {
  let identity = scopedLiveIdentities.get(scope);
  if (!identity) { identity = createLiveIdentity(); scopedLiveIdentities.set(scope, identity); }
  return identity;
}
export function liveLabel(value: object): string {
  if (typeof value === 'function') return `function ${(value as Function).name || 'anonymous'}`;
  const tag = Object.prototype.toString.call(value).slice(8, -1);
  const constructor = (value as { constructor?: { name?: string } }).constructor?.name;
  return tag !== 'Object' ? tag : constructor || 'object';
}


function wrapper(raw: unknown): string | undefined {
  if (!plain(raw)) return;
  const keys = Object.keys(raw).filter(k => k === '$lambda');
  return keys.length ? Object.keys(raw).length === 1 ? keys[0] : 'invalid' : undefined;
}

function preview(value: unknown): string {
  if (isPending(value)) return formatType(value.type);
  if (value === MISSING) return 'missing';
  const text = JSON.stringify(value);
  return (text ?? String(value)).slice(0, 45);
}

/** Rebuild plain data in this realm (eval values come from the sandbox realm); live values keep identity. */
export function hostCopy(value: unknown, seen = new Map<object, unknown>()): unknown {
  if (isImageValue(value)) return asImageValue(value);
  if (!value || typeof value !== 'object' || isLive(value) || value instanceof Folder || value instanceof FolderHandle || value instanceof FileHandle) return value;
  if (seen.has(value)) return seen.get(value);
  if (Array.isArray(value)) { const out: unknown[] = []; seen.set(value, out); for (const item of value) out.push(hostCopy(item, seen)); return out; }
  const out: Record<string, unknown> = {}; seen.set(value, out);
  for (const [key, item] of Object.entries(value)) Object.defineProperty(out, key,
    { value: hostCopy(item, seen), enumerable: true, writable: true, configurable: true });
  return out;
}
/**
 * Seeds `seen` (hostCopy's map) with each part of the inputs as eval saw them (`copied`, frozen there) mapped to the
 * host's own value at the same place (`original`), so a local that holds a part of an input keeps holding that very
 * value, as in JavaScript. Places whose shape differs (a pending call, a handle) are left out.
 */
export function mapCopiedParts(seen: Map<object, unknown>, copied: unknown, original: unknown, top = true): void {
  if (!copied || !original || typeof copied !== 'object' || typeof original !== 'object' || seen.has(copied) ||
      isLive(original) || isPending(original as Value) || original instanceof Folder || original instanceof FolderHandle ||
      original instanceof FileHandle || isImageValue(original)) return;
  if (Array.isArray(copied) !== Array.isArray(original)) return;
  if (Array.isArray(copied)) {
    const items = original as unknown[];
    if (copied.length !== items.length) return;
    seen.set(copied, original);
    for (let i = 0; i < copied.length; i++) mapCopiedParts(seen, copied[i], items[i], false);
    return;
  }
  if (!plain(original)) return;
  const keys = Object.keys(copied);
  // The top-level bag of inputs leaves out those without a value yet; a record below it has every key.
  if (!top && (keys.length !== Object.keys(original).length || keys.some(key => !Object.hasOwn(original, key)))) return;
  if (!top) seen.set(copied, original);
  for (const key of keys) if (Object.hasOwn(original, key))
    mapCopiedParts(seen, (copied as Record<string, unknown>)[key], (original as Record<string, unknown>)[key], false);
}

/**
 * `coerced` with every part that equals its `source` part replaced by the source itself. coerce builds new arrays and
 * records; an eval local keeps the objects it held (one object held by two locals, or by a local and an input, stays
 * one object), so identity checks keep their meaning in later evals.
 */
export function withSourceIdentity(source: unknown, coerced: Value): Value {
  const keep = (from: unknown, to: unknown): unknown => {
    if (Object.is(from, to) || !from || !to || typeof from !== 'object' || typeof to !== 'object') return to;
    if (Array.isArray(from) && Array.isArray(to)) {
      if (from.length !== to.length) return to;
      const items = to.map((item, i) => keep(from[i], item));
      return items.every((item, i) => item === from[i]) ? from : items.every((item, i) => item === to[i]) ? to : items;
    }
    if (Array.isArray(from) || Array.isArray(to) || !plain(from) || !plain(to) || isLive(to) || isPending(to as Value)) return to;
    const keys = Object.keys(to), fromKeys = Object.keys(from);
    const fields = keys.map(key => keep((from as Record<string, unknown>)[key], (to as Record<string, unknown>)[key]));
    if (keys.length === fromKeys.length && keys.every((key, i) => key === fromKeys[i] && fields[i] === (from as Record<string, unknown>)[key]))
      return from;
    if (fields.every((field, i) => field === (to as Record<string, unknown>)[keys[i]!])) return to;
    const out: Record<string, unknown> = {};
    keys.forEach((key, i) => Object.defineProperty(out, key, { value: fields[i], enumerable: true, writable: true, configurable: true }));
    return out;
  };
  return keep(source, coerced) as Value;
}
const depth = (path: string) => path.split('/').length;
/** Of a union's member misses, the one deepest below `path` that is a wrong field value, not a wrong variant. */
function closestMiss(misses: Reject[], path: string): Diagnostic | undefined {
  let best: Diagnostic | undefined;
  for (const miss of misses) {
    if (miss.diagnostics.length !== 1) continue;
    const diagnostic = miss.diagnostics[0]!;
    if (!['type-mismatch', 'unknown-field'].includes(diagnostic.code) || depth(diagnostic.path) <= depth(path)) continue;
    // A literal expected is a variant's tag: that member is a different variant, not a near miss.
    if (diagnostic.code === 'type-mismatch' &&
        (!diagnostic.expected || /^(".*"|-?\d[\d.e+-]*|true|false|null)$/.test(diagnostic.expected))) continue;
    if (!best || depth(diagnostic.path) > depth(best.path)) best = diagnostic;
  }
  return best;
}

/**
 * A soft value is readable only in the dialect it was written in, so the dialect its store recorded must be the one
 * the slot's type names (`DefaultDialect`: the runtime's reader dialect). Not checked: an unbound `DefaultDialect` (a
 * text-only runtime), and a block whose dialect the store cannot tell without I/O (not held locally); there the
 * reference's type text is all that is checked.
 */
function checkBlockDialect(id: string, wanted: Extract<Type, { kind: 'neuralese' }>, env: TypeEnv, path: string): void {
  const expected = env.dialect(wanted.dialect);
  if (expected === DEFAULT_DIALECT) return;
  const stored = env.dialects?.blockDialect?.(id);
  if (stored === undefined || stored === expected) return;
  if (wanted.dialect === DEFAULT_DIALECT && id.startsWith('nzs1_') && stored.startsWith('native-state/') &&
      expected.startsWith('native-state/')) {
    if (env.dialects?.nativeDefaultCompatible?.(id, stored, expected)) return;
    return reject(path, 'neuralese-native-consumer-unavailable', formatType(wanted),
      `native state from ${stored}; configure a native consumer that explicitly declares adaptation or text reencoding before passing it to ${expected}`);
  }
  reject(path, 'neuralese-dialect-mismatch', `${formatType(wanted)} in dialect ${JSON.stringify(expected)}`,
    `block ${id}, written in dialect ${JSON.stringify(stored)}; a value is read only in the dialect it was written in, so ` +
    `write it again in ${JSON.stringify(expected)} (\`convert(value, ${JSON.stringify(expected)})\` from natlang:neuralese, or a model of that ` +
    `dialect), or declare the slot as Neuralese<T, ${JSON.stringify(stored)}>`);
}

export type CoerceOptions = { /** Keep structurally compatible extra record properties (used for callable inputs only). */
  preserveRecordExtras?: boolean;
  /** `keep`: a plain function stays itself at a function-typed slot (an eval's own locals), instead of being wrapped
   * to check its calls; a natlang callable's signature is still checked. */
  functions?: 'check' | 'keep' };

export function coerce(raw: unknown, type: Type, env: TypeEnv, path = 'value', options: CoerceOptions = {}): Value {
  const wanted = env.resolve(type);
  // A block a fused hand-off wrote (runtime/fusion.ts) stands for the value its declared type names.
  if (wanted.kind !== 'neuralese' && raw !== null && typeof raw === 'object' && isFusedRef(raw)) return raw as unknown as Value;
  // A refinement is structural here (its base); the predicate is checked by native/refinement.ts where the value enters.
  if (wanted.kind === 'refined' || wanted.kind === 'untrusted') return coerce(raw, wanted.base, env, path, options);
  if (wanted.kind === 'host') {
    if (wanted.name === 'NativeTensor') {
      if (isNativeTensorRef(raw)) return raw as unknown as Value;
      return reject(path, 'type-mismatch', wanted.name, preview(raw));
    }
    if (isContentParts(raw) && raw.some(part => part.type !== 'text'))
      return reject(path, 'type-mismatch', wanted.name, preview(raw));
    if (checkHost(raw, wanted.contract, env.classes)) return raw as Value;
    return reject(path, 'type-mismatch', wanted.name, isLive(raw) ? liveLabel(raw as object) : preview(raw));
  }
  // A soft value is a reference to a stored block; its payload is never inspected here. A literal written into a tool
  // argument (return_result's value) arrives as one block marker and takes the slot's type.
  if (wanted.kind === 'neuralese') {
    const sole = typeof raw === 'string' ? soleSentinelUse(raw) :
      isContentParts(raw) && raw.some(part => part.type !== 'text') ? soleSentinelUse(partsToText(raw)) : undefined;
    if (sole) { checkBlockDialect(sole.id, wanted, env, path); return neuraleseRef(formatType(wanted), sole.id,sole.stop_gradient,sole.source_occurrence,sole.teacher_text === true) as unknown as Value; }
    if (!isNeuraleseRef(raw)) return reject(path, 'type-mismatch', formatType(wanted), preview(raw));
    let got: Type | undefined;
    try { got = parseType(raw.$neuralese.type); } catch { got = undefined; }
    let fits = false;
    try { fits = !!got && got.kind === 'neuralese' && fitsType(got, wanted, env); } catch { fits = false; }
    if (!fits) return reject(path, 'type-mismatch', formatType(wanted), raw.$neuralese.type);
    checkBlockDialect(raw.$neuralese.id, wanted, env, path);
    return raw as unknown as Value;
  }
  // A function-typed slot holds a live function (for example a natlang callable), never a pending node. A natlang
  // callable carries its signature, which must fit the slot; any other function is wrapped so that each call checks its
  // arguments and its awaited result against the slot's type.
  if (wanted.kind === 'lambda') {
    if (typeof raw !== 'function') return reject(path, 'type-mismatch', formatType(type), preview(raw));
    const signature = signatureOf(raw);
    // A natlang callable whose signature is open (an inline function saved without parameters) is checked by its call.
    if (!signature && Object.hasOwn(raw, Symbol.for('natlang.callable'))) return raw as Value;
    if (!signature) return options.functions === 'keep' ? raw as Value :
      checkedFunction(raw as (...args: unknown[]) => unknown, wanted, env, path) as unknown as Value;
    let fits: boolean;
    try { fits = signatureFits(signature, wanted, env); } catch (error) { if (!(error instanceof TypeSyntaxError)) throw error; fits = false; }
    if (!fits) throw new Reject([{ path, code: 'function-signature-mismatch',
      expected: formatType(wanted), got: formatType(signature.type),
      text: `${path}: function-signature-mismatch: this slot takes a function ${formatType(wanted)}, but the function given is ` +
        `${formatType(signature.type)}; pass a function whose parameters accept the slot's arguments and whose result fits its result.` }]);
    return raw as Value;
  }
  if (wanted.kind === 'union') {
    const misses: Reject[] = [];
    for (const member of wanted.members) {
      try { return coerce(raw, member, env, path, options); } catch (error) { if (!(error instanceof Reject)) throw error; misses.push(error); }
    }
    // The member the value came closest to names the field that is wrong: its miss lies deepest inside the value, and
    // it is not a different variant's tag (a literal) or field set. A record union ("phase": "request" | ...) then
    // reports `checkpoint/cutoff: expected number`, not the whole union.
    const closest = closestMiss(misses, path);
    if (closest) throw new Reject([{ ...closest, expected: closest.expected ? `${closest.expected} (in ${formatType(type)})` : formatType(type) }]);
    return reject(path, 'type-mismatch', formatType(type), preview(raw));
  }
  if (isContentParts(raw) && raw.some(part => part.type !== 'text')) {
    const sole = soleSentinelUse(partsToText(raw));
    if (wanted.kind === 'prim' && wanted.name === 'unknown' && sole)
      return neuraleseRef('Neuralese<unknown>', sole.id,sole.stop_gradient,sole.source_occurrence,sole.teacher_text === true) as unknown as Value;
    return reject(path, 'type-mismatch', formatType(wanted), preview(raw));
  }
  if (wanted.kind === 'prim') {
    // unknown holds any value, as in TypeScript; code narrows it before relying on a shape.
    if (wanted.name === 'unknown' && raw !== undefined) return raw as Value;
    if ((wanted.name === 'string' || wanted.name === 'Blob') && typeof raw === 'string') return raw;
    // A number is a JS number, as inferValueType and schemaOf declare it: an integer beyond 2^53 (a row id parsed
    // from JSON) is the double JS already holds, so rejecting it here would lose nothing but the value.
    if (wanted.name === 'number' && typeof raw === 'number' && Number.isFinite(raw)) return raw;
    if (wanted.name === 'boolean' && typeof raw === 'boolean') return raw;
    if (wanted.name === 'null' && raw === null) return null;
    if (wanted.name === 'Folder' && (raw instanceof Folder || raw instanceof FolderHandle)) return raw;
    if (wanted.name === 'FileHandle' && raw instanceof FileHandle) return raw;
    if (wanted.name === 'Image' && isImageValue(raw)) return asImageValue(raw);
    if (wanted.name === 'number' && typeof raw === 'string' && raw.trim() !== '' && Number.isFinite(Number(raw)))
      return reject(path, 'type-mismatch', 'number', `the string ${preview(raw)}; write the number itself, without quotes`);
    return reject(path, 'type-mismatch', wanted.name, preview(raw));
  }
  if (wanted.kind === 'lit') {
    if (raw === wanted.value) return raw as Value;
    return reject(path, 'type-mismatch', formatType(wanted), preview(raw));
  }
  if (wanted.kind === 'list') {
    if (!Array.isArray(raw)) return reject(path, 'type-mismatch', formatType(type), preview(raw));
    // Array.from builds the array in this realm even when eval produced it in its sandbox realm.
    return Array.from(raw as unknown[], (item, i) => coerce(item, wanted.element, env, `${path}/${i}`, options));
  }
  if (wanted.kind === 'tuple') {
    if (!Array.isArray(raw)) return reject(path, 'type-mismatch', formatType(type), preview(raw));
    const min = wanted.minLength ?? wanted.elements.length;
    const max = wanted.elements.length;
    let effectiveLength = raw.length;
    while (effectiveLength > min && raw[effectiveLength - 1] === undefined) effectiveLength--;
    if (effectiveLength < min || raw.length > max) {
      const expectedLength = min === max ? `${max} element${max === 1 ? '' : 's'}` : `${min}..${max} elements`;
      return reject(path, 'type-mismatch', `${formatType(type)} (${expectedLength})`, `array of length ${raw.length}`);
    }
    return Array.from({ length: effectiveLength }, (_, i) => coerce(raw[i], wanted.elements[i]!, env, `${path}/${i}`, options));
  }
  if (wanted.kind === 'dict' || wanted.kind === 'record') {
    if (!plain(raw)) return reject(path, 'type-mismatch', formatType(type), preview(raw));
    const out: Record<string, Value> = Object.create(null);
    for (const [key, value] of Object.entries(raw)) {
      if (key.startsWith('$')) return reject(`${path}/${key}`, 'reserved-key');
      if (wanted.kind === 'dict') out[key] = coerce(value, wanted.element, env, `${path}/${key}`, options);
      else {
        const field = wanted.fields.find(f => f.name === key);
        if (!field) {
          if (options.preserveRecordExtras) { out[key] = value as Value; continue; }
          return reject(`${path}/${key}`, 'unknown-field', formatType(wanted));
        }
        if (value === undefined && field.optional) continue;
        if (value === null && field.optional && !fitsType(parseType('null'), field.type, env)) continue;
        out[key] = coerce(value, field.type, env, `${path}/${key}`, options);
      }
    }
    if (wanted.kind === 'record' && options.preserveRecordExtras) {
      const missing = wanted.fields.find(field => !field.optional && !Object.hasOwn(out, field.name));
      if (missing) return reject(`${path}/${missing.name}`, 'type-mismatch', formatType(missing.type), 'missing');
    }
    return wanted.kind === 'record' && !options.preserveRecordExtras ?
      Object.fromEntries(wanted.fields.filter(f => Object.hasOwn(out, f.name)).map(f => [f.name, out[f.name]!])) :
      Object.fromEntries(Object.entries(out));
  }
  return reject(path, 'type-mismatch', formatType(type), preview(raw));
}


/** Checked wrappers of plain functions, by the slot type they were checked for, so a function keeps one identity per slot. */
const checkedFunctions = new WeakMap<Function, Map<string, Function>>();

/**
 * A plain (crisp) function at a function-typed slot: a function of that type that calls it, checks each argument against
 * the slot's parameter types and its awaited result against the slot's result type, and carries the slot's signature.
 * It is asynchronous, as every natlang function is: callers await it.
 */
function checkedFunction(raw: (...args: unknown[]) => unknown, wanted: Extract<Type, { kind: 'lambda' }>, env: TypeEnv, path: string): Function {
  const key = JSON.stringify(wanted);
  let byType = checkedFunctions.get(raw);
  const cached = byType?.get(key);
  if (cached) return cached;
  const name = raw.name || path.split('/').at(-1) || 'fn';
  const checked = async function (this: unknown, ...args: unknown[]) {
    const fields = wanted.params.fields;
    const passed = args.map((arg, index) => index < fields.length && (arg !== undefined || !fields[index]!.optional) ?
      toCallerValue(coerce(arg, fields[index]!.type, env, `${name}/${fields[index]!.name}`, { preserveRecordExtras: true })) : arg);
    const result = await raw.apply(this, passed);
    return toCallerValue(coerce(result, wanted.returns, env, `${name}/return`, { preserveRecordExtras: true }));
  };
  Object.defineProperty(checked, 'name', { value: name });
  Object.defineProperty(checked, 'length', { value: wanted.params.fields.length });
  const types: Record<string, Type> = {};
  for (let scope: TypeEnv | undefined = env; scope; scope = scope.parent)
    for (const [alias, definition] of Object.entries(scope.names)) if (!Object.hasOwn(types, alias)) types[alias] = definition;
  Object.defineProperty(checked, NATLANG_SIGNATURE, { value: { type: wanted, types } });
  if (!byType) checkedFunctions.set(raw, byType = new Map());
  byType.set(key, checked);
  return checked;
}
/** A checked value as JavaScript code receives it: the missing marker is `undefined`. */
const toCallerValue = (value: Value): unknown => value === MISSING ? undefined : value;

export function buildPending(raw: unknown, env = new TypeEnv(), path = ''): Pending {
  const key = wrapper(raw);
  if (!key || key === 'invalid') return reject(path, 'type-mismatch', 'a single pending wrapper');
  const body = (raw as Record<string, unknown>)[key];
  if (!plain(body)) return reject(path, 'type-mismatch', `a mapping for ${key}`);
  const typesSrc = structuredClone((body.types ?? {}) as Record<string, string>);
  // An alias the type grammar cannot read breaks only the signatures that use it (parseAliases).
  const types = parseAliases(typesSrc, false);
  const inner = env.child(types);
  if (typeof body.type !== 'string') return reject(path, 'type-mismatch', `${key} with a type`);
  const type = parseType(body.type);
  inner.checkNames(type);
  for (const localType of Object.values(types)) {
    try { inner.checkNames(localType); } catch (error) { if (!(error instanceof UnreadableAliasError)) throw error; }
  }
  const expected = key.slice(1);
  if (type.kind !== expected) return reject(path, 'type-mismatch', `a ${expected} type`, formatType(type));
  const lambdaKeys = new Set(['type', 'types', 'instructions', 'args', 'return', 'status', 'note',
    'continuation_note', 'codebase', 'let', 'let_types', 'function', 'marks', 'subtype']);
  const extra = Object.keys(body).filter(name => !lambdaKeys.has(name)).sort()[0];
  if (extra) return reject(`${path}/${extra}`, 'unknown-field', 'a Lambda part');
  if (type.kind === 'lambda') {
    const text = body.instructions;
    if (typeof text !== 'string') return reject(path, 'type-mismatch', 'instructions text');
    if (body.args && !plain(body.args) && !(Array.isArray(body.args) && body.args.length === 0))
      return reject(`${path}/args`, 'type-mismatch', formatType(type.params));
    const subtype = String(body.subtype ?? 'function');
    if (!['function', 'directory-reducer'].includes(subtype))
      return reject(`${path}/subtype`, 'type-mismatch', 'function or directory-reducer', subtype);
    const node: LambdaNode = { nodeKind: 'lambda', type, types, typesSrc, status: (body.status ?? 'unreduced') as Status,
      note: String(body.note ?? ''), attempts: 0, steps: 0,
      body: text && !text.endsWith('\n') ? text + '\n' : text, args: {}, return: MISSING,
      let: {}, letTypes: {},
      codebase: plain(body.codebase) ? body.codebase as Record<string, unknown> : {},
      functionName: String(body.function ?? ''),
      subtype: subtype as LambdaNode['subtype'], reducerMode: '' };
    for (const [name, value] of Object.entries((body.args ?? {}) as Record<string, unknown>)) {
      const field = type.params.fields.find(f => f.name === name);
      if (!field) return reject(`${path}/args/${name}`, 'unknown-field');
      node.args[name] = coerce(value, field.type, inner, `${path}/args/${name}`);
    }
    if (Object.hasOwn(body, 'return')) node.return = coerce(body.return, type.returns, inner, `${path}/return`);
    for (const [name, text] of Object.entries((body.let_types ?? {}) as Record<string, string>)) {
      node.letTypes[name] = parseType(text);
      if (Object.hasOwn((body.let ?? {}) as object, name))
        node.let[name] = coerce(((body.let ?? {}) as Record<string, unknown>)[name], node.letTypes[name]!, inner, `${path}/let/${name}`);
    }
    return node;
  }
  return reject(path, 'type-mismatch', `a ${expected} type`);
}

export function loadProgram(raw: unknown): Pending { return buildPending(raw); }

export function problems(value: Value, type: Type, env: TypeEnv, path: string): { holes: Diagnostic[] } {
  const holes: Diagnostic[] = [];
  function walk(item: Value, current: Type, at: string): void {
    if (item === MISSING) { holes.push({ path: at, code: 'hole', expected: formatType(current) }); return; }
    const resolved = env.resolve(current);
    if (resolved.kind === 'refined' || resolved.kind === 'untrusted') return walk(item, resolved.base, at);
    if (resolved.kind === 'union') {
      let closest: Diagnostic[] | undefined;
      for (const member of resolved.members) {
        const start = holes.length;
        try {
          coerce(item, member, env, at);
          walk(item, member, at);
          const branchHoles = holes.splice(start);
          if (!branchHoles.length) return;
          if (!closest || branchHoles.length < closest.length) closest = branchHoles;
        } catch (error) {
          holes.splice(start);
          if (!(error instanceof Reject)) throw error;
        }
      }
      if (closest) holes.push(...closest);
    } else if (resolved.kind === 'host') {
      return;
    } else if (resolved.kind === 'record' && plain(item)) {
      for (const field of resolved.fields) {
        if (!(field.name in item)) { if (!field.optional) holes.push({ path: `${at}/${field.name}`, code: 'hole', expected: field.name }); }
        else walk((item as Record<string, Value>)[field.name] as Value, field.type, `${at}/${field.name}`);
      }
    } else if (resolved.kind === 'list' && Array.isArray(item)) item.forEach((child, i) => walk(child, resolved.element, `${at}/${i}`));
    else if (resolved.kind === 'tuple' && Array.isArray(item)) {
      const min = resolved.minLength ?? resolved.elements.length;
      for (let i = 0; i < Math.max(min, Math.min(item.length, resolved.elements.length)); i++) {
        if (i >= item.length) holes.push({ path: `${at}/${i}`, code: 'hole', expected: formatType(resolved.elements[i]!) });
        else walk(item[i]!, resolved.elements[i]!, `${at}/${i}`);
      }
    }
    else if (resolved.kind === 'dict' && plain(item)) for (const [key, child] of Object.entries(item)) walk(child as Value, resolved.element, `${at}/${key}`);
  }
  walk(value, type, path);
  return { holes };
}

export function unboundParts(node: Pending, env: TypeEnv, path: string): Diagnostic[] {
  const inner = env.child(node.types), out: Diagnostic[] = [];
  if (node.nodeKind === 'lambda' && node.type.kind === 'lambda') {
    for (const field of node.type.params.fields) {
      const at = `${path}/args/${field.name}`;
      if (!(field.name in node.args)) { if (!field.optional) out.push({ path: at, code: 'unbound-param', expected: formatType(field.type) }); }
      else out.push(...problems(node.args[field.name]!, field.type, inner, at).holes.map(d => ({ ...d, code: 'unbound-param' })));
    }
  }
  return out;
}

export function dump(value: Value, full = false, shared?: Map<object, unknown>): unknown {
  if (value === MISSING) return null;
  if (value instanceof Folder || value instanceof FolderHandle || value instanceof FileHandle)
    return { $host: { kind: value instanceof FileHandle ? 'file' : 'folder',
      path: value instanceof Folder ? '' : value.relativePath, reconstructable: false } };
  if (isImageValue(value)) return imageMetadataDump(value);
  if (isLive(value)) return { $live: { type: liveLabel(value as object), id: liveId(value as object) } };
  // `shared` keeps an array or record reached twice as one copy (an eval scope's aliasing, native/runtime.ts).
  if (shared?.has(value as object)) return shared.get(value as object);
  if (Array.isArray(value)) {
    const out: unknown[] = []; shared?.set(value, out);
    for (const item of value) out.push(dump(item, full, shared));
    return out;
  }
  if (value && typeof value === 'object' && !isPending(value)) {
    const out: Record<string, unknown> = {}; shared?.set(value, out);
    for (const [key, child] of Object.entries(value))
      Object.defineProperty(out, key, { value: dump(child, full, shared), enumerable: true, writable: true, configurable: true });
    return out;
  }
  if (!isPending(value)) return value;
  const body: Record<string, unknown> = { type: formatType(value.type) };
  if (Object.keys(value.typesSrc).length) body.types = value.typesSrc;
  if (value.status !== 'unreduced') body.status = value.status;
  if (value.note) body.note = value.note;
  {
    body.instructions = value.body;
    if (Object.keys(value.args).length) body.args = dump(value.args, full);
    if (value.return !== MISSING) body.return = dump(value.return, full);
    if (Object.keys(value.let).length) body.let = dump(value.let, full);
    if (full && Object.keys(value.letTypes).length)
      body.let_types = Object.fromEntries(Object.entries(value.letTypes).map(([k, t]) => [k, formatType(t)]));
    if (full && Object.keys(value.codebase).length) body.codebase = value.codebase;
    if (value.functionName) body.function = value.functionName;
    if (value.subtype !== 'function') body.subtype = value.subtype;
  }
  return { $lambda: body };
}

export function dumpState(value: Value): unknown { return dump(value, true); }
