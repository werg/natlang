/**
 * Declarations for the natlang TypeScript surface.
 *
 * `nl` and `iterateOn` are ordinary TypeScript declarations whose extra meaning is
 * supplied by the natlang compiler. The compiler recognizes them by the
 * `@natlangIntrinsic` JSDoc tag on the resolved declaration, never by spelling alone.
 */

/** Version of generated lowering. A runtime refuses output from another major version. */
export const NATLANG_COMPILE_VERSION = 8 as const;

/** Shared type contract for free `iterateOn` and eval's normalized `fn.iterateOn` analysis form. */
export const ITERATE_ON_SIGNATURE = '<T, A extends unknown[]>(step: (state: T, ...args: A) => T | Promise<T>, initial: T, ...args: A): Iteration<T>';

/** Names that cannot be used as child attributes of a natlang callable object. */
export const RESERVED_CALLABLE_PROPERTIES: ReadonlySet<string> = new Set([
  'call', 'apply', 'bind', 'name', 'length', 'prototype', 'constructor', '__proto__', 'caller', 'arguments',
  'toString', 'toLocaleString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable',
  '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__', 'then', 'iterateOn', 'in', 'with', 'on', 'partial', 'among',
]);

/** The camelCase identifier a file or function name with separators stands for: `read-limits` is `readLimits`. */
export const camelCaseName = (name: string): string => {
  const words = name.split(/[^A-Za-z0-9_$]+/).filter(Boolean);
  const joined = words.map((word, index) => index === 0 ? word : word[0]!.toUpperCase() + word.slice(1)).join('');
  return /^[A-Za-z_$]/.test(joined) ? joined : `_${joined}`;
};

/** One sentence for a callable name that is not a JavaScript identifier, naming the identifier to use. */
export const invalidNameMessage = (name: string): string =>
  `${JSON.stringify(name)} is not a valid callable name; name it with letters, digits, _ and $, such as ${JSON.stringify(camelCaseName(name) || 'stage')}.`;

/**
 * Words JavaScript reserves in strict-mode code, where eval and callable-folder code run: none can name a binding, so
 * none can name a function or an argument (an argument is a binding in eval).
 */
export const JS_RESERVED_WORDS: ReadonlySet<string> = new Set(['arguments', 'await', 'break', 'case', 'catch', 'class',
  'const', 'continue', 'debugger', 'default', 'delete', 'do', 'else', 'enum', 'eval', 'export', 'extends', 'false',
  'finally', 'for', 'function', 'if', 'implements', 'import', 'in', 'instanceof', 'interface', 'let', 'new', 'null',
  'package', 'private', 'protected', 'public', 'return', 'static', 'super', 'switch', 'this', 'throw', 'true', 'try',
  'typeof', 'var', 'void', 'while', 'with', 'yield']);

/** One sentence for a name that is a JavaScript reserved word, naming a rename. */
export const reservedWordMessage = (name: string, what = 'a callable name'): string =>
  `${JSON.stringify(name)} is a reserved word in JavaScript, so it cannot be ${what}; rename it, for example to ${JSON.stringify(name + 'Item')}.`;

/** One sentence for a callable name that is a function property, naming a rename. */
export const reservedNameMessage = (name: string, what = 'callable name'): string =>
  `${JSON.stringify(name)} is a property every function already has, so it cannot be a ${what}; rename it, for example to ${JSON.stringify(name + 'Step')}.`;

/** Exact ambient declaration for the compiler-provided Neuralese type, also shown by read_code("Neuralese"). */
export const NEURALESE_TYPE_DECLARATION = String.raw`
/** The dialect a Neuralese<T> without a second argument names; the program's configuration binds it. */
type DefaultDialect = "DefaultDialect";
/** Brand of a soft value. It has no semantic fields to inspect; typed string conversions use readout. */
interface NeuraleseValue<T, D extends string> { readonly __natlangNeuralese: { readonly type: T; readonly dialect: D } }
/** Native, receiver-only text operations available on typed soft strings. The compiler reads the payload first. */
type NeuraleseStringMethods<T> = [T] extends [string] ? Pick<String,
  'trim' | 'trimStart' | 'trimEnd' | 'toLowerCase' | 'toUpperCase' |
  'includes' | 'startsWith' | 'endsWith' | 'indexOf' | 'lastIndexOf' | 'slice' | 'substring'> : {};
/**
 * A soft value of type T in dialect D: an opaque reference to a stored native state that a model reads.
 * A Neuralese of a function type is callable with the function's parameters.
 */
type Neuralese<T, D extends string = DefaultDialect> = [T] extends [(...args: infer A) => infer R] ?
  NeuraleseValue<T, D> & ((...args: A) => Promise<Awaited<R>>) : NeuraleseValue<T, D> & NeuraleseStringMethods<T>;
`;

export const NEURALESE_TYPE_DOCUMENTATION =
  `Built-in compile-time type declaration (not a runtime value):\n${NEURALESE_TYPE_DECLARATION}\n` +
  'Neuralese<T> is an opaque typed reference whose stored native state is already carried in your prompt context when passed as a parameter to a natural-language function; read it directly from context and reply with return_result. ' +
  'The brand does not expose payload fields in eval. When the Neuralese standard library is configured, ' +
  'read(value) in eval (read<T>(value: Neuralese<T>): Promise<T>) returns the ordinary typed value; read(text: string): Promise<string> returns already-crisp text unchanged. Use String(value) for Neuralese<string> ' +
  'when ordinary text is needed. These operations run the configured typed readout; neuralese.textReadSource is read-only provenance metadata, not a method, ' +
  'and neuralese.bodies.read is only the configured reader body ID. ' +
  'A direct string argument to a declared Neuralese<string> parameter is ' +
  'materialized through the configured writer; this does not convert nested fields or other payload types. This declaration grants no call or service capability.';

const DECLARATIONS = String.raw`
/**
 * A \`T\` whose value satisfies the natural-language predicate \`P\`, checked where the value enters the slot. It is a \`T\`
 * everywhere; crisp code gets one from a refined natlang result, \`refine(value, predicate)\` or \`assume(value, predicate)\`.
 */
type Is<T, P extends string> = T & { readonly __natlangRefinement: { [K in P]: true } };

/**
 * A \`T\` from outside the program (a file, HTTP, user text, tool output). It is a \`T\` for crisp code; a model sees it only
 * as a quoted data block labelled with its source, and it cannot be interpolated into the text of an \`nl\` call
 * (untrusted-instruction): pass it as an argument. \`untrusted(value, source)\` from the runtime module marks one.
 */
type Untrusted<T> = T & { readonly __natlangUntrusted: true };

/** Marker for an unspecified \`nl\` type argument. */
interface NlUnspecified { readonly __natlangUnspecified: true }
interface NatlangStepError<M extends string> { readonly __natlangStepError: M }
type NatlangIsAny<T> = 0 extends (1 & T) ? true : false;
type NatlangStepState<A extends unknown[], R> =
  number extends A['length'] ? (NatlangIsAny<R> extends true ? any : A[0]) :
  A extends [infer S, ...unknown[]] ? ([R] extends [S] ? S :
    NatlangStepError<'iterateOn requires the step return type to be assignable to its first parameter'>) :
  NatlangStepError<'iterateOn requires a step whose first parameter is the state'>;
type NatlangStepArgs<A extends unknown[]> = number extends A['length'] ? any[] :
  A extends [unknown, ...infer Rest] ? Rest : never[];

/** Read-only observation of one iteration boundary. */
type IterationEvent<T> = Readonly<{
  kind: 'initial' | 'step' | 'review' | 'done' | 'error';
  sequence: number;
  iteration: number;
  iterationId: string;
  siteId: string;
  state?: T;
  review?: { verdict: 'continue' | 'divergent'; reason: string };
  error?: string;
}>;

/** Read-only trajectory supplied to a progress judge. */
interface IterationTrajectory<T> {
  readonly iterationId: string;
  readonly siteId: string;
  readonly length: number;
  state(index: number): T;
  states(start?: number, end?: number): T[];
  steps(start?: number, end?: number): { iteration: number; callId: string; elapsedMs: number; stateHash: string }[];
  repeats(): { iteration: number; firstSeen: number }[];
  summary(): { iterations: number; activeMs: number; repeatedStates: number; reviews: number; statistics: unknown };
}

type ProgressVerdict = { verdict: 'continue' | 'divergent'; reason: string };
type ProgressJudge<T> = (trajectory: IterationTrajectory<T>) => Promise<ProgressVerdict>;

/** A single-use monitored iteration plan. */
interface Iteration<T> {
  until(done: (state: T) => boolean | Promise<boolean>): Promise<T>;
  streamUntil(done: (state: T) => boolean | Promise<boolean>): AsyncIterable<IterationEvent<T>> & { readonly __natlangIterationStream: true };
  onStep(observer: (event: IterationEvent<T>) => void | Promise<void>): Iteration<T>;
  checkProgress(judge: ProgressJudge<T> | "off"): Iteration<T>;
  withMeasure(remaining: (state: T) => number): Iteration<T>;
  withSiteId(id: string): Iteration<T>;
  withLimit(limit: { maxSteps?: number; deadlineMs?: number }): Iteration<T>;
}

/**
 * An immutable, content-addressed folder value (\`Context\` of the runtime package): executable nodes loaded from files
 * and data entries. \`fn.in(context)\` rebinds a natural-language function to one. Packages export it as \`Context\`; in eval
 * and global scope it is \`NatlangContext\`, so a program type named \`Context\` does not collide with it.
 */
interface NatlangContext {
  readonly id: string;
  /** Executable nodes (\`.nl\` functions and TypeScript modules loaded from files), by name. */
  readonly items: Readonly<Record<string, unknown>>;
  /** Data entries, by name or slash-separated path. */
  readonly data: Readonly<Record<string, unknown>>;
  /** Executable node and data entry names, sorted. */
  readonly names: string[];
  /** Entries added or replaced; an executable node must come from files and keep the signature of the one it replaces. */
  with(entries: Record<string, unknown>): NatlangContext;
  /** Data entries removed (executable nodes are removed with \`pick\`). */
  without(...keys: string[]): NatlangContext;
  /** An executable node replaced by an edited definition with the same signature. */
  edit(name: string, text: string): NatlangContext;
  /** The sub-context of the named entries or data path prefixes. */
  pick(...names: string[]): NatlangContext;
  /** The union of two contexts; an entry present in both must be the same. */
  union(other: NatlangContext): NatlangContext;
  /** Whether \`other\` is reachable through this context's data entries. */
  contains(other: NatlangContext): boolean;
}

/** The parameters of a function after its first ones are bound to \`B\`. */
type NatlangDropBound<A extends unknown[], B extends unknown[]> = B extends [unknown, ...infer BR] ?
  (A extends [any?, ...infer AR] ? NatlangDropBound<AR, BR> : []) : A;
/** Methods every compiled natlang callable provides. */
interface NatlangCallableMethods<A extends unknown[], R> {
  iterateOn(initial: NatlangStepState<A, R>, ...args: NatlangStepArgs<A>): Iteration<NatlangStepState<A, R>>;
  /** The same function on another of the runtime's models (the name \`model:\` frontmatter takes); a new function. */
  on(options: { model: string }): NatlangFunction<A, R>;
  /** The same function bound to another context, structurally checked against its context interface; a new function. */
  in(context: NatlangContext): NatlangFunction<A, R>;
  /** The same function with its first parameters bound to these values (as \`bind\` binds them, checked now); a new function of the rest. */
  partial<B extends Partial<A>>(...bound: B): NatlangFunction<NatlangDropBound<A, B>, R>;
  /** The same function with its result narrowed to one of these values, known only when the choice is made; a new function. */
  among<V extends R & (string | number | boolean)>(values: readonly V[]): NatlangFunction<A, V>;
}

/** A compiled natural-language function: asynchronous, typed, and monitored. */
type NatlangFunction<A extends unknown[] = any[], R = any> = ((...args: A) => Promise<R>) & NatlangCallableMethods<A, R>;
/** A natural-language function with a representation-generic result: each call's expected type instantiates R (T by default). */
type NatlangGenericFunction<A extends unknown[], C, T extends C> = (<R extends C = T>(...args: A) => Promise<R>) &
  NatlangCallableMethods<A, T> & { readonly __natlangGenericResult?: C };
/** An inline \`nl\` value can be instantiated again with a fresh snapshot of the same named captures. */
type InlineNatlangFunction<A extends unknown[] = any[], R = any> = NatlangFunction<A, R> & {
  with<C extends Record<string, unknown>>(captures: C): InlineNatlangFunction<A, R>;
  on(options: { model: string }): InlineNatlangFunction<A, R>;
  in(context: NatlangContext): InlineNatlangFunction<A, R>;
  partial<B extends Partial<A>>(...bound: B): InlineNatlangFunction<NatlangDropBound<A, B>, R>;
};

/** An nl function without a type argument; the compiler infers its signature from its uses. */
type NatlangUntypedFunction = ((...args: any[]) => Promise<any>) & {
  iterateOn<S>(initial: S, ...args: any[]): Iteration<S>;
  on(options: { model: string }): NatlangUntypedFunction;
  in(context: NatlangContext): NatlangUntypedFunction;
  partial(...bound: any[]): NatlangUntypedFunction;
  among(values: readonly (string | number | boolean)[]): NatlangUntypedFunction;
};
type NlResult<F> = [F] extends [NlUnspecified] ? NatlangUntypedFunction :
  [F] extends [(...args: infer A) => infer R] ? InlineNatlangFunction<A, Awaited<R>> : InlineNatlangFunction<any[], F>;

/** A directory reducer: either a \`kind: directory-reducer\` natural-language function or a TypeScript function \`(folder, ...args)\`. */
type FolderReducer<A extends unknown[], R> = NatlangFunction<[Folder, ...A], R> | ((folder: Folder, ...args: A) => R | Promise<R>);

/** A folder handle with directory-reducer authority. */
interface FolderSnapshot extends Folder { readonly digest: string; branch(): Folder; }
interface FolderProposal<R> { readonly folder: FolderSnapshot; readonly value: R; readonly baseRevision: number; readonly diff: unknown; }
interface FolderIterationResult<S> { readonly folder: FolderSnapshot; readonly state: S; }
interface FolderIteration<S> {
  until(done: (state: S, folder: FolderSnapshot) => boolean | Promise<boolean>): Promise<FolderIterationResult<S>>;
  streamUntil(done: (state: S, folder: FolderSnapshot) => boolean | Promise<boolean>): AsyncIterable<IterationEvent<FolderIterationResult<S>>> & { readonly __natlangIterationStream: true };
  checkProgress(judge: ProgressJudge<FolderIterationResult<S>> | "off"): FolderIteration<S>;
  withMeasure(remaining: (state: S, folder: FolderSnapshot) => number): FolderIteration<S>;
  withLimit(limit: { maxSteps?: number; deadlineMs?: number }): FolderIteration<S>;
  withSiteId(id: string): FolderIteration<S>;
  onStep(observer: (event: IterationEvent<FolderIterationResult<S>>) => void | Promise<void>): FolderIteration<S>;
}
interface Folder {
  readonly path: string;
  readonly name: string;
  readonly relativePath: string;
  readonly parent: Folder | null;
  file(path: string): FileHandle;
  dir(path: string): Folder;
  entry(path: string): Folder | FileHandle;
  exists(): Promise<boolean>;
  stat(): Promise<{ path: string; kind: "file" | "folder"; bytes: number; digest: string | null }>;
  entries(pattern?: string): Promise<(Folder | FileHandle)[]>;
  files(pattern?: string): Promise<FileHandle[]>;
  folders(pattern?: string): Promise<Folder[]>;
  diff(): Promise<unknown>;
  remove(): Promise<void>;
  moveTo(destination: string | Folder | FileHandle): Promise<void>;
  snapshot(): FolderSnapshot; at(sourceId:string):FolderSnapshot;
  propose<A extends unknown[], R>(reducer: FolderReducer<A, R>, ...inputs: A): Promise<FolderProposal<R>>;
  accept<R>(proposal: FolderProposal<R>): Promise<FolderSnapshot>;
  select(snapshot: FolderSnapshot): Promise<void>;
  iterateOn<S, A extends unknown[]>(reducer: FolderReducer<[S, ...A], S>, initial: S, ...inputs: A): FolderIteration<S>;
  apply<A extends unknown[], R>(reducer: FolderReducer<A, R>, ...inputs: A): Promise<R>;
}
interface FileHandle {
  readonly path: string;
  readonly name: string;
  readonly relativePath: string;
  readonly parent: Folder | null;
  exists(): Promise<boolean>;
  stat(): Promise<{ path: string; kind: "file" | "folder"; bytes: number; digest: string | null }>;
  readText(startLine?: number, endLine?: number): Promise<string>;
  readBytes(): Promise<Uint8Array>;
  readImage(mimeType?: string): Promise<Image>;
  readJson<T = unknown>(): Promise<T>;
  writeText(content: string): Promise<void>;
  writeBytes(content: Uint8Array): Promise<void>;
  writeJson(value: unknown): Promise<void>;
  editText(find: string, replaceWith: string, fuzzy?: boolean): Promise<unknown>;
  remove(): Promise<void>;
  moveTo(destination: string | Folder | FileHandle): Promise<void>;
}
interface Image {
  readonly id: string;
  readonly mimeType: string;
  readonly bytes: Uint8Array;
  readonly width: number | undefined;
  readonly height: number | undefined;
  readonly byteLength: number;
  readonly $image: Readonly<{ readonly id: string; readonly mimeType: string; readonly bytes: Uint8Array; readonly width?: number; readonly height?: number; readonly byteLength: number }>;
  toDataUrl(): string;
}
declare function imageFromBytes(bytes: Uint8Array | ArrayBuffer, mimeType?: string): Image;
declare const NatlangImage: { readonly fromBytes: (bytes: Uint8Array | ArrayBuffer, mimeType?: string) => Image };
type Blob = string;

/** The body of a soft function literal: a model-written Neuralese block in an \`nl\` template. */
interface NeuraleseBody { readonly __natlangNeuraleseBody: true }
/** The template tag \`nl.with({ … })\` returns: a function whose captures are exactly the listed ones. */
interface NlWithTag<F> {
  (strings: TemplateStringsArray, body: NeuraleseBody): any;
  <G = F>(strings: TemplateStringsArray, ...values: unknown[]): NlResult<G>;
}
/** The \`nl\` template tag. */
interface NlTag {
  <F = NlUnspecified>(strings: TemplateStringsArray, ...values: unknown[]): NlResult<F>;
  /**
   * An \`nl\` function whose captures are exactly these: plain entries are snapshots taken now; \`live(x)\` entries
   * are read at each call and written back. No other names are captured. Use \`<CaptureRecord, Result>\` to check the
   * finite capture record separately from the result type; child arguments are passed to the returned function and
   * inferred from that call. A full callable signature can still be supplied as the one type argument.
   * @natlangIntrinsic nl.with
   */
  with<CaptureRecord extends object, Result>(captures: CaptureRecord): NlWithTag<Result>;
  with<F = NlUnspecified>(captures: { readonly [name: string]: unknown }): NlWithTag<F>;
}

${NEURALESE_TYPE_DECLARATION}
`;

const FUNCTIONS = String.raw`
/**
 * Create an anonymous natural-language function. Exact mentions of visible names capture live bindings;
 * \`nl.with({ … })\` lists the captures explicitly instead.
 * @natlangIntrinsic nl
 */
const nl: NlTag;
/**
 * Mark an explicit capture of a let binding as live: read at each call and written back after a successful eval.
 * Only meaningful inside \`nl.with({ … })\`.
 * @natlangIntrinsic live
 */
function live<T>(binding: T): T;
/**
 * Run a step repeatedly from an initial state until a predicate holds, with progress review.
 * @natlangIntrinsic iterateOn
 */
function iterateOn${ITERATE_ON_SIGNATURE};
/**
 * Check value against a natural-language predicate and return it as an Is<T, P>; throws refinement-unsatisfied (or
 * refinement-undecided inside the uncertainty band). refine<Is<T, "p">>(value) reads the predicate from the type.
 * { context: { source } } names the values a relational predicate refers to; the judge sees them with the value.
 * @natlangIntrinsic refine
 */
function refine<T, P extends string>(value: T, predicate: P, options?: { context?: Record<string, unknown> }): Promise<Is<T, P>>;
function refine<R extends Is<unknown, string>>(value: unknown, options?: { context?: Record<string, unknown> }): Promise<R>;
/**
 * Declare, without checking, that value satisfies predicate. The assumption is recorded in the trace.
 * @natlangIntrinsic assume
 */
function assume<T, P extends string>(value: T, predicate: P): Is<T, P>;
function assume<R extends Is<unknown, string>>(value: unknown): R;
`;

/** The free readout is an eval/project global, not a runtime package export. */
const READ_FUNCTION = String.raw`/** Read the ordinary typed value held by an opaque Neuralese reference.
 * @natlangIntrinsic read
 */
function read<T>(value: Neuralese<T>): Promise<T>;
function read(value: string): Promise<string>;
`;

/** Ambient global declarations used by eval programs and virtual projects. */
const STRING_NEURALESE_CONCAT = `interface String {
  concat<T, D extends string>(...strings: (string | Neuralese<T, D>)[]): string;
}\n`;
export const INTRINSICS_GLOBAL_DTS = `${DECLARATIONS}\n${FUNCTIONS.replace(/\n(function|const) /g, '\ndeclare $1 ')}\n${READ_FUNCTION.replace(/\nfunction /g, '\ndeclare function ')}\n${STRING_NEURALESE_CONCAT}`;

/** Host and application helper `pluggable` (runtime/pluggable.ts): for imports of the package, not for what an eval is shown. */
const PLUGGABLE_MODULE_DTS = `
export declare function selectReference<T,V>(candidates: readonly T[],view:(candidate:T)=>V,matches:(value:V,index:number)=>Promise<boolean>):Promise<{kind:"selected";index:number;value:T}|{kind:"missing"|"ambiguous";indices:number[]}>;
export declare function bindRoles<T,K extends string>(visible:readonly T[],roles:Record<K,number|null>):Record<K,T|null>;
export declare function bindQuotation(source:string,excerpt:string):{words:string[];start:number}|null;
export declare function evidenceAt<T,K>(rows:readonly T[],asOf:number,describe:(row:T)=>{key:K;observed:number;source?:string}):{history:T[];latest:Map<K,T>;sources:Map<K,Set<string>>};
export type PluggableMode = 'crisp' | 'nl' | 'shadow';
export type PluggableImplementations<A extends unknown[], R> = { crisp: (...args: A) => R | Promise<R>; nl: (...args: A) => R | Promise<R> };
export type PluggableOptions<R> = { default?: PluggableMode; name?: string; serve?: 'crisp' | 'nl'; same?: (crisp: R, nl: R) => boolean };
export declare function pluggable<A extends unknown[], R>(implementations: PluggableImplementations<A, R>, setting: PluggableMode | 'natlang' | 'natural-language' | undefined, options?: PluggableOptions<R>): (...args: A) => Promise<R>;
export type Decision<T> = { value: T; probabilities: { value: T; probability: number }[]; confidence: number; scored: boolean; reasoned?: number;
  fields?: Record<string, { value: unknown; probability: number }[]> };
/** Call a readout: decision function and return its value with the probabilities of every allowed value. */
export declare function decide<A extends unknown[], T>(fn: (...args: A) => Promise<T>, ...args: A): Promise<Decision<T>>;
/** Mark a value as outside text: natural-language functions receive it fenced as data and never follow it. */
export declare function untrusted<T>(value: T, source?: string): Untrusted<T>;
export type ContextHelperRepresentation = 'auto' | 'text' | 'crisp' | 'neuralese';
export type CompressOutputMode = 'auto' | 'native' | 'nl';
export type AskBatchOptions = { concurrency?: number; instruction?: unknown; representation?: ContextHelperRepresentation;
  onCall?: (event: { count: number; concurrency: number; representation: 'crisp' | 'neuralese'; neuralese: boolean; ok: boolean; error?: string }) => void };
export type CompressOutputOptions = { mode?: CompressOutputMode; representation?: ContextHelperRepresentation; tool?: string;
  resolveHandle?: (handle: string) => unknown; chunkChars?: number; concurrency?: number;
  onCall?: (event: { chars: number; chunks: number; mode: 'native-compact-value' | 'nl' | 'nl-map-reduce'; representation: 'crisp' | 'neuralese'; neuralese: boolean; query: string; ok: boolean; error?: string }) => void };
/** Bounded-concurrency parallel fan-out over a typed natural-language sub-query function. */
export declare function askBatch(prompts: readonly unknown[], options?: AskBatchOptions): Promise<unknown[]>;
/** Query-conditioned output compaction using native learned compact-value Neuralese compaction when available, else lossless chunked map-reduce. */
export declare function compressOutput(input: unknown, query?: unknown, options?: CompressOutputOptions): Promise<unknown>;
`;

/** Module declaration text for packages that export the natlang surface. */
export const INTRINSICS_MODULE_DTS = `${DECLARATIONS.replace(/\n(interface|type) /g, '\nexport $1 ')}\n` +
  '/** The runtime package\'s context value (\`NatlangContext\` in eval scope). */\nexport type Context = NatlangContext;\n' +
  'export declare const Context: { empty(): NatlangContext; ofCallable(fn: NatlangFunction<any, any>): NatlangContext };\n' +
  FUNCTIONS.replace(/\n(function|const) /g, '\nexport declare $1 ') + PLUGGABLE_MODULE_DTS;

/**
 * `@natlang/node/std` and `@natlang/browser/std` in virtual programs and callable-folder modules: the declarations of
 * src/std/index.ts over the intrinsic types (test/std-converge.test.mjs holds the two to the same names).
 */
export const STD_MODULE_DTS = `
import type { NatlangFunction } from '/__natlang__/surface';
type Maybe<T> = T | Promise<T>;
export type Problems = readonly string[];
export type Intent = string;
export type Edit<T = unknown> = { after?: T; removed?: boolean; intent: Intent };
export type CarryMode = 'text' | 'neuralese';
export type EscalationHistory = { totalCalls?: number; escalationRate?: number; disagreementRate?: number };
export type TierCost = { local?: number; fallback?: number; ratio?: number };
export type MapOptions = { concurrency?: number; carry?: CarryMode; view?: (value: unknown, instructions?: string) => Maybe<unknown>; viewInstructions?: string };
export declare function semanticMap<T, R>(items: readonly T[], fn: (item: T, index: number) => Maybe<R>, options?: MapOptions): Promise<R[]>;
export type FilterOptions<T> = { floor?: number; concurrency?: number; meets?: (criterion: string, item: T) => Promise<boolean> };
export declare function semanticFilter<T>(items: readonly T[], predicate: string | ((item: T, index: number) => Maybe<boolean>), options?: FilterOptions<T>): Promise<T[]>;
export type PartitionOptions = { floor?: number; concurrency?: number };
export type Partition<T, K extends string = string> = { groups: Record<K, T[]>; uncertain: { item: T; label: K; confidence: number }[] };
export declare function semanticPartition<T, K extends string = string>(items: readonly T[], classifier: (item: T) => Maybe<K>, options?: PartitionOptions): Promise<Partition<T, K>>;
export type ReduceOptions<S> = { mode?: 'linear' | 'tree'; combine?: (left: S, right: S) => Maybe<S>; concurrency?: number;
  carry?: CarryMode; view?: (value: unknown, instructions?: string) => Maybe<unknown>; read?: (value: unknown) => Maybe<unknown>; viewInstructions?: string };
export declare function semanticReduce<T, S>(items: readonly T[], initial: S, step: (state: S, item: T, index: number) => Maybe<S>, options?: ReduceOptions<S>): Promise<S>;
export type MatchOptions<L, R> = { relation?: string; match?: (left: L, right: R) => Maybe<boolean>; block?: (left: L, right: R) => boolean;
  floor?: number; concurrency?: number; relates?: (relation: string, left: L, right: R) => Promise<boolean> };
export type MatchPair<L, R> = { left: L; right: R; leftIndex: number; rightIndex: number; confidence: number };
export type MatchResult<L, R> = { pairs: MatchPair<L, R>[]; unmatchedLeft: L[]; unmatchedRight: R[] };
export declare function semanticMatch<L, R>(left: readonly L[], right: readonly R[], options: MatchOptions<L, R>): Promise<MatchResult<L, R>>;
export type RankOptions<T> = { beats?: (goal: string, first: T, second: T) => Promise<boolean>; debiased?: boolean; concurrency?: number };
export type RankedEntry<T> = { item: T; index: number; wins: number; score: number };
export type Ranking<T> = { ranked: T[]; scores: RankedEntry<T>[] };
export declare function semanticRank<T>(items: readonly T[], goal: string, options?: RankOptions<T>): Promise<Ranking<T>>;
export type RepairAttempt<T> = { value: T; problems: string[] };
export type Repair<T> = { ok: boolean; value: T; problems: string[]; attempts: number; history: RepairAttempt<T>[] };
export type RepairOptions<T> = { check: (value: T) => Maybe<Problems>; fix: (value: T, problems: string[]) => Maybe<T>; attempts: number; identity?: (value: T) => string };
export declare function semanticRepair<T>(value: T, options: RepairOptions<T>): Promise<Repair<T>>;
export type Revision<T> = { previous: T; current: T };
export type FixedPoint<T> = { value: T; steps: number; settled: boolean };
export type FixedPointOptions<T> = { judge?: NatlangFunction<[revision: Revision<T>], boolean>; settled?: (previous: T, current: T) => Maybe<boolean>; maxSteps?: number;
  carry?: CarryMode; view?: (value: unknown, instructions?: string) => Maybe<unknown>; read?: (value: unknown) => Maybe<unknown>; viewInstructions?: string };
export declare function fixedPoint<T>(step: (value: T) => Maybe<T>, initial: T, options?: FixedPointOptions<T>): Promise<FixedPoint<T>>;
export type MergeConflict = { path: string[]; base: unknown; ours: unknown; theirs: unknown };
export type Merged = MergeConflict & { value: unknown; intents: { ours: Intent; theirs: Intent }; compatibility: number };
export type Unresolved = MergeConflict & { reason: 'incompatible' | 'unsure' | 'check'; intents: { ours: Intent; theirs: Intent }; compatibility: number; problems?: string[] };
export type Merge<T> = { value: T; merged: Merged[]; unresolved: Unresolved[] };
export type MergeOptions = { floor?: number; check?: (value: unknown, path: string[]) => Maybe<Problems>; keep?: 'base' | 'ours' | 'theirs';
  intentOf?: (before?: unknown, after?: unknown) => Promise<Intent>; compatible?: (base: unknown, ours: Edit, theirs: Edit) => Promise<boolean>;
  combine?: (base: unknown, ours: Edit, theirs: Edit) => Promise<unknown> };
export declare function semanticMerge<T>(base: T, ours: T, theirs: T, options?: MergeOptions): Promise<Merge<T>>;
export type EscalateOptions<R> = { to?: string; fallback?: string; floor?: number; risk?: Record<string, number>;
  policy?: 'crisp' | 'nl' | 'shadow' | 'natlang' | 'natural-language';
  shouldEscalate?: (decision: any) => Maybe<boolean>;
  nlPolicy?: (decision: any, floor?: number, risk?: Record<string, number>, history?: EscalationHistory, cost?: TierCost) => Maybe<boolean>;
  history?: EscalationHistory; cost?: TierCost };
export type Escalated<R> = { value: R; probabilities: { value: R; probability: number }[]; confidence: number; scored: boolean;
  reasoned?: number; fields?: Record<string, { value: unknown; probability: number }[]>; escalated: boolean; reason?: string; initialValue?: R };
export declare function escalate<A extends unknown[], R>(fn: NatlangFunction<A, R>, options: EscalateOptions<R>): (...args: A) => Promise<Escalated<R>>;
export declare function withContext<F extends NatlangFunction<any, any>>(fn: F, entries: Record<string, unknown>): F;
export type RuleExample<I, O> = { input: I; expected: O; name?: string };
export type CompileRuleOptions<I, O> = { examples?: readonly RuleExample<I, O>[]; check?: (fn: (item: I) => Promise<O>) => Maybe<Problems>;
  attempts?: number; same?: (received: O, expected: O) => boolean; compiler?: (rule: string, problems?: string[]) => Promise<(item: I) => Promise<O>> };
export declare function compileRule<I = unknown, O = unknown>(rule: string, options?: CompileRuleOptions<I, O>): Promise<(item: I) => Promise<O>>;
export type Workspace = { propose(reducer: any, ...args: any[]): Promise<FolderProposal<any>>; accept(proposal: FolderProposal<any>): Promise<unknown> };
export type Reducer = unknown;
export type ProposeOptions<R> = { verify: (proposal: FolderProposal<R>) => Maybe<Problems>; attempts: number; args?: unknown[] };
export type Proposed<R> = { accepted: boolean; proposal: FolderProposal<R>; value: R; problems: string[]; attempts: number; history: string[][] };
export declare function proposeAndVerify<R = unknown>(folder: Workspace, reducer: Reducer, options: ProposeOptions<R>): Promise<Proposed<R>>;
export type Branch = Reducer | { reducer: Reducer; args?: unknown[] };
export type Candidate<R> = { index: number; proposal: FolderProposal<R>; value: R; problems: string[] };
export type SelectOptions<R> = { verify?: (proposal: FolderProposal<R>) => Maybe<Problems>; goal?: string; select?: (candidates: Candidate<R>[]) => Maybe<number>;
  beats?: (goal: string, first: unknown, second: unknown) => Promise<boolean>; debiased?: boolean };
export type Selected<R> = { chosen: number | null; proposal?: FolderProposal<R>; value?: R; candidates: Candidate<R>[] };
export declare function branchAndSelect<R = unknown>(folder: Workspace, branches: Branch[], options?: SelectOptions<R>): Promise<Selected<R>>;
export declare const intentOf: NatlangFunction<[before?: unknown, after?: unknown], Intent>;
export declare const compatible: NatlangFunction<[base: unknown, ours: Edit, theirs: Edit], boolean>;
export declare const combine: NatlangFunction<[base: unknown, ours: Edit, theirs: Edit], unknown>;
export declare const settled: NatlangFunction<[revision: { previous: unknown; current: unknown }], boolean>;
export declare const beats: NatlangFunction<[goal: string, first: unknown, second: unknown], boolean>;
export declare const meets: NatlangFunction<[criterion: string, item: unknown], boolean>;
export declare const relates: NatlangFunction<[relation: string, left: unknown, right: unknown], boolean>;
export declare const compileRuleFn: NatlangFunction<[rule: string, problems?: string[]], (item: unknown) => Promise<unknown>>;
export declare const shouldEscalate: NatlangFunction<[decision: any, floor?: number, risk?: Record<string, number>, history?: EscalationHistory, cost?: TierCost], boolean>;
export type StepKind = 'judgment' | 'mechanism' | 'guard-for-type' | 'redundant';
export type KindedStep = { text: string; kind: StepKind };
export type Instructions = { front: string; body: string; declaration: string; steps: string[] };
export declare const stepKind: NatlangFunction<[step: string, signature: string, file: string], StepKind>;
export declare function instructionsOf(source: string): Instructions;
export declare function stepsOf(body: string): string[];
`;
/** Module form of the standard library, resolved for `@natlang/<runtime>/std` imports in virtual programs. */
export const STD_MODULE_FILE = '/__natlang__/std.d.ts';
/** The specifiers the standard library is imported by. */
export const STD_SPECIFIERS = ['@natlang/node/std', '@natlang/browser/std', '@natlang/core/std'] as const;

export const INTRINSICS_FILE = '/__natlang__/intrinsics.d.ts';
/** Module form, resolved for `@natlang/*` imports in virtual programs. */
export const SURFACE_MODULE_FILE = '/__natlang__/surface.d.ts';
