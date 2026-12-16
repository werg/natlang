import {invokeNativeEntry} from './native-entry.js';
/**
 * Natlang callable objects. One builder turns a record tree into callables for host code and for
 * eval alike: `.nl` items are asynchronous functions invoked through the kernel; TypeScript modules
 * expose their exports (a default function export makes the module itself callable); folders are records.
 * Every natlang function also has the standard `iterateOn` method.
 */
import { RESERVED_CALLABLE_PROPERTIES, reservedNameMessage } from '../compiler/intrinsics.js';
import { APPLY_TO_FOLDER, Folder, FolderHandle } from '../native/scoped-fs.js';
import { NatlangContextError, currentFrame, runInFrame, startedCalls, type Frame } from './context.js';
import { invokeDefinition, narrowedDefinition, type CallableDefinition, type CaptureCell, type Instantiation } from './kernel.js';
import { checkRepresentation, CRISP, type Representation } from '../native/representation.js';
import { parseNatlang, PATH_ONLY, primaryModuleCallable, type ItemRecord, type ModuleRecord, type NatlangRecord } from './loader.js';
import { moduleInstance, moduleInstanceAsync, moduleRealmUsesAsync } from './modules.js';
import { resolveBoundFrame, resolveFrame } from './runtime.js';
import type { Platform } from './platform.js';
import { iterateOn, stableHash } from './iterate.js';
import { traceFor } from '../native/graph.js';
import { NATLANG_SIGNATURE, parseAliases, parseTypeCached, TypeEnv, type FunctionSignature, type Type } from '../native/types.js';
import { coerce } from '../native/values.js';

export const NATLANG_CALLABLE: unique symbol = Symbol.for('natlang.callable') as never;

export type CallableMeta = {
  definition: CallableDefinition;
  kind: 'named' | 'inline';
  /** Lexical creation frame of an inline callable; ambient calls cannot replace its authority. */
  created?: Frame;
  /** Lexical task and capability owner; dynamic caller ancestry is resolved for each invocation. */
  bound?: Frame;
  /** Capture cells an inline or soft function was created with, kept so rebinding preserves them. */
  captures?: Record<string, CaptureCell>;
  /** Invocation options other than captures (manifest, classes), kept for rebinding. */
  options?: import('./kernel.js').InvokeOptions;
  /** Instructions of an inline function, rendered per call; kept for rebinding. */
  instructions?: string | ((frame: Frame) => string);
  /** A compiler-owned inline `nl` recipe. Only these generated callables support `.with(record)`. */
  rebindInline?: (captures: Record<string, unknown>, origin?: import('./lowered.js').InlineInstructionOrigin,
    sources?: Record<string, 'input' | 'local' | 'block' | 'handle'>) => NatlangCallable;
  /** Run a call; `at` is the representation its result is used as (a compiled call site's, or a host's `invokeAt`). */
  invoke(args: unknown[], frame: Frame, at?: Instantiation, folder?: import('./kernel.js').InvokeOptions['folder']): Promise<unknown>;
  /** `fn.in(context)` for a callable derived from another (`partial`): the derivation applied to the rebound original. */
  inContext?: (context: unknown) => NatlangCallable;
};

/**
 * Installed by runtime/contexts.ts: `fn.in(context)`. Kept on a global symbol, not a module binding: contexts.ts and
 * this module import each other through the kernel, and either may finish loading first (no module bindings, no TDZ).
 */
type Rebinder = (fn: NatlangCallable, context: unknown) => NatlangCallable;
export function setRebinder(next: Rebinder): void { (globalThis as Record<symbol, unknown>)[Symbol.for('natlang.rebinder')] = next; }

/**
 * Installed by runtime/contexts.ts: scope cells for a record's default-bound data entries (`.nz` files of its companion
 * folder), with soft-function exports as callables. Same global-symbol arrangement as the rebinder.
 */
type DataCells = (data: Record<string, unknown>) => { captures: Record<string, CaptureCell>; skillFiles?: Record<string, string | Uint8Array> };
export function setDataCells(next: DataCells): void { (globalThis as Record<symbol, unknown>)[Symbol.for('natlang.data-cells')] = next; }
function dataCellsOf(record: NatlangRecord): ReturnType<DataCells> | undefined {
  if (!record.contextData) return;
  const make = (globalThis as Record<symbol, unknown>)[Symbol.for('natlang.data-cells')] as DataCells | undefined;
  if (!make) throw new Error('internal error: context data needs runtime/contexts.js to be loaded');
  return make(record.contextData);
}

/** Loader records of named callables, so a context can take a callable as an executable node. */
function records(): WeakMap<object, ItemRecord> {
  // A hoisted function, not a module constant: see REBINDER on import order.
  return (records as unknown as { map?: WeakMap<object, ItemRecord> }).map ??= new WeakMap();
}
export function recordOf(fn: unknown): ItemRecord | undefined { return typeof fn === 'function' ? records().get(fn) : undefined; }
export function rememberRecord(fn: object, record: ItemRecord): void { records().set(fn, record); }

export type NatlangCallable = ((...args: unknown[]) => Promise<unknown>) & { readonly [NATLANG_CALLABLE]: CallableMeta };

export function isNatlangCallable(value: unknown): value is NatlangCallable {
  return typeof value === 'function' && Object.hasOwn(value, NATLANG_CALLABLE);
}
export function callableMeta(value: unknown): CallableMeta | undefined {
  return isNatlangCallable(value) ? value[NATLANG_CALLABLE] : undefined;
}

/** Define a read-only child attribute, rejecting names that collide with function internals. */
export function defineChild(target: object, name: string, value: unknown): void {
  if (RESERVED_CALLABLE_PROPERTIES.has(name))
    throw new TypeError(reservedNameMessage(name, 'natlang child item'));
  Object.defineProperty(target, name, { value, enumerable: true, writable: false, configurable: false });
}

/**
 * The promise of a natlang call. Promises derived from it (`call.then(...)`) are of this class too, so the rejection
 * router of eval environments (environment.ts) knows a dropped one: the call's failure already reaches whoever started
 * it (an eval reports the calls it never awaited), and a copy of it must not end the host.
 */
class CallPromise<T> extends Promise<T> {}
Object.defineProperty(CallPromise, Symbol.for('natlang.call-promise'), { value: true });

/** Start one call of a callable in the frame it resolves to. */
function startCall(meta: CallableMeta, args: unknown[], at?: Instantiation): Promise<unknown> {
  // A call model code starts and never awaits must not end the host as an unhandled rejection (see invokeDefinition).
  let started: unknown;
  const call = CallPromise.resolve((async () => {
    const frame = meta.bound ? resolveBoundFrame(meta.bound) : resolveFrame(meta.created);
    return started = meta.invoke(args, frame, at);
  })());
  if (started && typeof started === 'object') startedCalls.set(call, started);
  call.catch(() => {});
  return call;
}

/**
 * Call a natlang function with its result at `representation` (DECISIONS.md 2026-10-09): `{ kind: "crisp" }` runs a
 * representation-generic result's crisp instance, `{ kind: "neuralese" }` its Neuralese instance as a template write.
 * Compiled call sites pass the instance their expected type picks; hosts use this to run a stored call for the
 * reader that consumes it. A function without a generic result runs only at the representation it declares.
 */
export function invokeAt(fn: unknown, args: readonly unknown[], representation: Representation, site?: string): Promise<unknown> {
  const meta = callableMeta(fn);
  if (!meta) throw new TypeError('invokeAt calls a natlang function (a named .nl function or an nl value)');
  return startCall(meta, [...args], { representation: checkRepresentation(representation), ...(site ? { site } : {}) });
}

/**
 * `fn.on({ model })`: the same function running on another of the runtime's models, the one `model:` frontmatter would
 * name. A new callable; `fn` keeps its own model. Rebinding the new one (`with`) keeps the model.
 */
function onModel(meta: CallableMeta, options: { model: string }): NatlangCallable {
  const model = options && typeof options === 'object' && typeof options.model === 'string' ? options.model.trim() : '';
  if (!model || Object.keys(options).some(key => key !== 'model'))
    throw new TypeError('on takes { model: NAME }, where NAME is a model of the runtime (as `model:` frontmatter names one)');
  const rebind = meta.rebindInline, inContext = meta.inContext;
  return makeCallable({ ...meta, definition: { ...meta.definition, model },
    invoke: (args, frame, at, folder) => meta.invoke(args, { ...frame, model }, at, folder),
    ...(rebind ? { rebindInline: (...args: Parameters<typeof rebind>) => onModel(callableMeta(rebind(...args))!, { model }) } : {}),
    ...(inContext ? { inContext: (context: unknown) => onModel(callableMeta(inContext(context))!, { model }) } : {}) });
}

/**
 * `fn.among(values)`: the same function with its result narrowed to one of `values` (two or more distinct strings,
 * numbers or booleans that fit the declared result), for a choice whose options are known only when it is made. A
 * decision readout scores exactly these values. A new callable; `fn` keeps its declared result.
 */
function amongValues(meta: CallableMeta, values: unknown): NatlangCallable {
  const list = Array.isArray(values) ? [...values] : [];
  if (list.length < 2 || !list.every(value => ['string', 'number', 'boolean'].includes(typeof value)) ||
      new Set(list.map(value => JSON.stringify(value))).size !== list.length)
    throw new TypeError('among takes an array of two or more distinct strings, numbers or booleans: the values the result may take');
  const among = list as (string | number | boolean)[];
  const definition = narrowedDefinition(meta.definition, among);
  const rebind = meta.rebindInline, inContext = meta.inContext;
  return makeCallable({ ...meta, definition,
    invoke: (args, frame, at, folder) => meta.invoke(args, frame, { ...(at ?? { representation: CRISP }), among }, folder),
    ...(rebind ? { rebindInline: (...args: Parameters<typeof rebind>) => amongValues(callableMeta(rebind(...args))!, among) } : {}),
    ...(inContext ? { inContext: (context: unknown) => amongValues(callableMeta(inContext(context))!, among) } : {}) });
}

/**
 * `fn.partial(a, b)`: the same function with its first parameters bound to `a` and `b`, as `fn.bind(null, a, b)` binds
 * them, checked against their types now. The new function takes the remaining parameters; it keeps `iterateOn`, `on`,
 * `in` and `with`, and carries the narrowed signature.
 */
function partialCallable(original: NatlangCallable, meta: CallableMeta, bound: unknown[]): NatlangCallable {
  const { definition } = meta;
  if (definition.openParameters)
    throw new TypeError(`partial binds leading parameters, and ${definition.name} declares none; give it a signature, as in nl<(rubric: string, text: string) => boolean>\`...\``);
  if (bound.length > definition.params.length)
    throw new TypeError(`partial: ${definition.name} takes ${definition.params.length} parameter${definition.params.length === 1 ? '' : 's'} (${definition.params.map(parameter => parameter.name).join(', ')}), so it cannot bind ${bound.length}`);
  const signature = definitionSignature(definition);
  if (signature) {
    const env = new TypeEnv(signature.types as Record<string, Type>);
    bound.forEach((value, index) => { const field = signature.type.params.fields[index]!;
      if (value !== undefined || !field.optional) coerce(value, field.type, env, `${definition.name}/${field.name}`, { preserveRecordExtras: true }); });
  }
  const values = [...bound];
  const rebind = meta.rebindInline;
  const isReducer = definition.subtype === 'directory-reducer';
  return makeCallable({ ...meta, definition: { ...definition, params: definition.params.slice(values.length),
      partialBindings: [...(definition.partialBindings ?? []), ...values] },
    invoke: (args, frame, at, folder) => {
      // Directory reducers take their Folder/FolderHandle first, before declared `args:`; keep it in front of bound args.
      const combined = isReducer && (folder || args[0] instanceof Folder || args[0] instanceof FolderHandle)
        ? [args[0], ...values, ...args.slice(1)] : [...values, ...args];
      return meta.invoke(combined, frame, at, folder);
    },
    inContext: context => partialOf((original as unknown as { in(context: unknown): NatlangCallable }).in(context), values),
    ...(rebind ? { rebindInline: (...args: Parameters<typeof rebind>) => partialOf(rebind(...args), values) } : {}) });
}
const partialOf = (fn: NatlangCallable, bound: unknown[]): NatlangCallable =>
  (fn as unknown as { partial(...bound: unknown[]): NatlangCallable }).partial(...bound);

/**
 * The checked signature of a definition (native/types.ts NATLANG_SIGNATURE): its parameter and result types with the
 * aliases they name. Undefined for an inline function that takes whatever each call passes, or a type text that does not
 * parse (the call reports that).
 */
export function definitionSignature(definition: CallableDefinition): FunctionSignature | undefined {
  if (definition.openParameters) return;
  try {
    const fields = definition.params.map(parameter => ({ name: parameter.name, type: parseTypeCached(parameter.type), optional: parameter.optional === true }));
    const types = parseAliases(definition.types);
    return { type: { kind: 'lambda', params: { kind: 'record', fields }, returns: parseTypeCached(definition.returns) }, types };
  } catch { return; }
}

export function makeCallable(meta: CallableMeta): NatlangCallable {
  const fn = function (...args: unknown[]) { return startCall(meta, args); };
  Object.defineProperty(fn, 'name', { value: meta.definition.name });
  Object.defineProperty(fn, NATLANG_CALLABLE, { value: meta });
  let signature: FunctionSignature | undefined | null = null;
  Object.defineProperty(fn, NATLANG_SIGNATURE, { get: () => signature === null ? (signature = definitionSignature(meta.definition)) : signature });
  Object.defineProperty(fn, 'partial', { value: (...bound: unknown[]) => partialCallable(fn as unknown as NatlangCallable, meta, bound) });
  Object.defineProperty(fn, 'iterateOn', { value: (initial: unknown, ...fixed: unknown[]) =>
    iterateOn(fn as never, initial, ...fixed).inFrame(meta.bound) });
  if (meta.rebindInline) Object.defineProperty(fn, 'with', { value: (captures: Record<string, unknown>) =>
    meta.rebindInline!(captures) });
  Object.defineProperty(fn, 'on', { value: (options: { model: string }) => onModel(meta, options) });
  Object.defineProperty(fn, 'among', { value: (values: unknown) => amongValues(meta, values) });
  Object.defineProperty(fn, 'in', { value: (context: unknown) => {
    if (meta.inContext) return meta.inContext(context);
    const rebinder = (globalThis as Record<symbol, unknown>)[Symbol.for('natlang.rebinder')] as Rebinder | undefined;
    if (!rebinder) throw new Error('contexts are not available in this runtime build');
    return rebinder(fn as unknown as NatlangCallable, context);
  } });
  if (meta.definition.subtype === 'directory-reducer')
    Object.defineProperty(fn, APPLY_TO_FOLDER, { value: async (folder: FolderHandle, args: unknown[]) =>
      meta.invoke([folder, ...args], meta.bound ? resolveBoundFrame(meta.bound) : resolveFrame(), undefined,
        { transaction: await folder.beginTransaction(true), mode: 'apply' }) });
  return fn as unknown as NatlangCallable;
}

/** The kernel definition of a `.nl` record. */
export function natlangDefinition(record: NatlangRecord): CallableDefinition {
  return { programId: record.programId, id: record.id, name: record.name, body: record.instructions,
    params: Object.entries(record.args).map(([raw, type]) => ({ name: raw.replace(/\?$/, ''), type, optional: raw.endsWith('?') })),
    returns: record.returns, ...(record.declaredParameters ? { declaredParameters: true as const } : {}), ...(record.generic ? { generic: record.generic } : {}), types: record.types, codebase: record.codebase as Record<string, unknown>,
    subtype: record.subtype, ...(record.readout ? { readout: record.readout } : {}), ...(record.model ? { model: record.model } : {}),
    ...(record.withhold ? { withhold: record.withhold } : {}), ...(record.protect ? { protect: record.protect } : {}), ...(record.budget ? { budget: record.budget } : {}),
    ...(record.recursive ? { recursive: record.recursive } : {}), ...(record.measure ? { measure: record.measure } : {}),
    ...(record.ensures ? { ensures: record.ensures } : {}), ...(record.writes ? { writes: record.writes } : {}),
    ...(record.recursive || record.measure ? { self: record } : {}),
    description: record.description, source: record.source, revision: record.revision };
}

/**
 * A callable for a named `.nl` definition, with its callable-folder children as attributes. `home` is the platform the
 * folder's TypeScript modules run on when host code uses them outside any task; inside a task, the task's runtime's wins.
 */
export function namedCallable(name: string, record: NatlangRecord, bound?: Frame, home?: Platform): NatlangCallable {
  const definition = natlangDefinition({ ...record, name });
  // Data entries of the companion folder (its .nz files) are bound by default, as read-only scope bindings.
  let cells: ReturnType<DataCells> | undefined | null = null;
  const dataBinding = () => cells === null ? (cells = dataCellsOf(record)) : cells;
  const captures = () => dataBinding()?.captures;
  const meta: CallableMeta = { definition, kind: 'named', bound,
    invoke: (args, frame, at, folder) => invokeDefinition(frame, definition, args, { ...(record.contextData ? { captures: captures()!,
      ...(dataBinding()?.skillFiles ? { skillFiles: dataBinding()!.skillFiles } : {}) } : {}), ...(at ? { at } : {}), ...(folder ? { folder } : {}) }) };
  if (record.contextData) Object.defineProperty(meta, 'captures', { get: captures, enumerable: true });
  const fn = makeCallable(meta);
  attachChildren(fn, record.codebase, bound, home);
  rememberRecord(fn, record);
  return fn;
}

/**
 * Define a natural-language function from `.nl` source text at run time: the dynamic counterpart of a
 * `.nl` file, for apps whose users author functions (notebook cells, wiki cells, generated tools).
 * `codebase` is its callable context, for example the records of a loaded callable folder.
 */
export function defineNatlang(text: string, options: { name?: string; types?: Record<string, string>;
  codebase?: Record<string, ItemRecord> } = {}): NatlangCallable {
  const name = options.name ?? 'fn';
  const record = parseNatlang(`${name}.nl`, text, options.types ?? {}, PATH_ONLY);
  return namedCallable(name, { ...record, id: `nl:defined/${name}@${record.revision}`, source: `defined:${name}`,
    codebase: options.codebase ?? {} });
}

export function attachChildren(target: object, codebase: Record<string, ItemRecord>, bound?: Frame, home?: Platform): void {
  for (const [name, child] of Object.entries(codebase)) defineChild(target, name, itemValue(child, codebase, bound, home));
}

/** The value of one item in its folder `level`. */
export function itemValue(item: ItemRecord, level: Record<string, ItemRecord>, bound?: Frame, home?: Platform): unknown {
  if (item.kind === 'natlang') return namedCallable(item.name, item, bound, home);
  if (item.kind === 'namespace') return callableTree(item.codebase, bound, home);
  return moduleValue(item, level, bound, home);
}

/** A TypeScript module: callable if it has a default function export; exports and folder children as attributes. */
function moduleValue(record: ModuleRecord, level: Record<string, ItemRecord>, bound?: Frame, home?: Platform): unknown {
  // The module's instances live in the platform of the runtime whose task calls it, else where the folder was loaded.
  const instance = () => {
    const platform = (bound?.task.runtime.platform ?? currentFrame()?.task.runtime.platform) ?? home;
    if (!platform) throw new NatlangContextError();
    return moduleRealmUsesAsync(platform) ? moduleInstanceAsync(platform, record, level) : moduleInstance(platform, record, level);
  };
  const enter = <T>(fn: () => T): T => bound ? runInFrame(resolveBoundFrame(bound), fn) : fn();
  const invoke = (exportName: string, args: unknown[]) => enter(() => {
    recordSkillHelperUse(record.source, exportName, currentFrame());
    const invokeExport = (exports: Record<string, unknown>): unknown => {
      const target = exports[exportName];
      if (typeof target !== 'function')throw new TypeError(
        `Module ${record.source} has no callable ${exportName} export`);
      return invokeNativeEntry(record,exportName,args,()=>target(...args));
    };
    const value = instance();
    const result = value instanceof Promise ? value.then(invokeExport) : invokeExport(value);
    const frame = currentFrame();
    if (!frame?.task.runtime.options.traceStepStates) return result;
    const noteState = (state: unknown) => {
      try { traceFor(frame.parentCallId)?.emit('step_state', { helper: `${record.source}#${exportName}`, state_hash: stableHash(state) }); }
      catch { /* evidence only: never affects the call */ }
      return state;
    };
    return result instanceof Promise ? result.then(noteState) : noteState(result);
  });
  const mainCallable = primaryModuleCallable(record);
  const node: object = mainCallable ?
    Object.defineProperty((...args: unknown[]) => invoke(mainCallable.exportName, args), 'name', { value: record.name }) :
    Object.create(null);
  if (typeof node === 'function') Object.defineProperty(node, 'iterateOn', { value: (initial: unknown, ...fixed: unknown[]) =>
    iterateOn(node as never, initial, ...fixed) });
  for (const [name, spec] of Object.entries(record.exports)) {
    if (name === 'default') continue;
    if (RESERVED_CALLABLE_PROPERTIES.has(name))
      throw new TypeError(reservedNameMessage(name, 'natlang child item'));
    Object.defineProperty(node, name, spec.kind === 'function' ?
      { value: (...args: unknown[]) => invoke(name, args), enumerable: true } :
      { get: () => enter(() => {
        const value = instance();
        return value instanceof Promise ? value.then(exports => exports[name]) : value[name];
      }), enumerable: true });
  }
  attachChildren(node, record.codebase, bound, home);
  return typeof node === 'function' ? node : Object.freeze(node);
}

/** Record helper invocation without arguments/results; a source path must be inside a bound skill helper tree. */
function recordSkillHelperUse(source: string, exportName: string, frame?: Frame): void {
  const normalized = source.replace(/\\/g, '/').replace(/^\.\//, '');
  const match = /(?:^|\/)skills\/([a-z0-9]+(?:-[a-z0-9]+)*)\/(helpers\/.+)$/.exec(normalized);
  if (!match) return;
  const trace = traceFor(frame?.parentCallId);
  if (!trace) return;
  const skillName = match[1]!;
  const offered = trace.events.find(event => event.kind === 'skill_use' && event.phase === 'offered' && event.skill_name === skillName);
  if (!offered || typeof offered.skill_revision !== 'string') return;
  trace.emit('skill_use', { phase: 'helper_invoked', skill_name: skillName,
    skill_revision: offered.skill_revision, invocation_id: trace.events[0]?.run_id ?? null,
    path: match[2]!, helper_export: exportName });
}

/** The callable tree for a whole callable folder (for example `natlang.d/`), as a record. */
export function callableTree(codebase: Record<string, ItemRecord>, bound?: Frame, home?: Platform): Record<string, unknown> {
  const tree = Object.create(null) as Record<string, unknown>;
  attachChildren(tree, codebase, bound, home);
  return Object.freeze(tree);
}

/** An inline `nl` instance: one source definition, a fresh instance per evaluation of the tag. */
export function inlineCallable(definition: CallableDefinition, instructions: string | ((frame: Frame) => string),
  captures: Record<string, CaptureCell>, classes?: ReadonlyMap<string, Function>, bound?: Frame, provenance: Record<string, unknown> = {},
  rebindInline?: CallableMeta['rebindInline']): NatlangCallable {
  const manifest = { ...provenance, inline: true };
  return makeCallable({ definition, kind: 'inline', created: currentFrame(), bound, captures, instructions,
    ...(rebindInline ? { rebindInline } : {}),
    options: { classes, manifest },
    invoke: (args, frame, at) => invokeDefinition(frame, definition, args, { captures, instructions: typeof instructions === 'function' ? instructions(frame) : instructions, classes,
      ...(frame.skillFiles ? { skillFiles: frame.skillFiles } : {}),
      manifest, ...(at ? { at } : {}) }) });
}
