/**
 * Task context and its propagation.
 *
 * A frame identifies the task a natlang call belongs to and the chain of natlang definitions
 * that led to it. Node propagates frames with `AsyncLocalStorage`; browsers use a synchronous
 * slot that compiled code restores after every `await` (see `bindAwait`).
 */
import type { NatlangTask } from './runtime.js';
import type { ResolvedWeightStack } from '../adaptation/weights/binding.js';
import type { FileHandle, Folder, FolderHandle } from '../native/scoped-fs.js';

/** Root/named calls start at zero; five nested ad hoc calls may be active below them. */
export const MAX_AD_HOC_NL_DEPTH = 5;
export const canGenerateNl = (frame?: Frame): boolean => (frame?.adHocDepth ?? 0) < MAX_AD_HOC_NL_DEPTH;

/** The distribution a decision readout scored: each allowed reply (JSON text) and its probability. A record decision
 * also has `fields`: per field each value (JSON text) and its probability, the marginal of a joint readout or the
 * step's distribution of a field-by-field one (whose `options` is then the one value chosen, with its probability). */
export type DecisionReadout = { options: string[]; probabilities: number[];
  /** Index returned by this invocation, including a non-argmax sample; field-path readouts use index zero. */
  chosen: number; fields?: Record<string, { value: string; probability: number }[]>;
  /** The reasoning samples the probabilities average over (a reasoned readout); absent for an instant readout. */
  reasoned?: number };

export type Frame = Readonly<{
  task: NatlangTask;
  /** Accepted Native RPCs owned by this logical invocation, independently of recording. */
  nativeEffects?: import('../native/effects.js').NativeEffectOwner;
  /** Type aliases visible in this invocation's authored program, inherited by runtime-created typed readers. */
  typeAliases?: Readonly<Record<string, string>>;
  /** Call identities of the natural-language definitions that are currently active above this point. */
  chain: readonly string[];
  /** Actual NL/TS source ancestry for explicitly authored service scopes; not the NL recursion/budget stack. */
  serviceChain?: readonly string[];
  /** The authored TypeScript functions currently active above this point, innermost first. */
  active?: ActiveCall;
  /** The recursive `.nl` definitions (`recursive: structural` or `measure:`) active above this point, innermost first. */
  nlActive?: ActiveCall;
  /** Call ID of the natlang invocation that created this frame, if any. */
  parentCallId?: string;
  /** Authored adaptation component key of the natlang invocation that created this frame, if any. */
  componentKey?: string;
  /** In a std combinator's span (parentCallId is the span's), the call that ran the combinator: calls bound to that
   * call's frame (eval's callables and inline nl functions) started here nest under the span (callable.ts startCall). */
  spanOf?: string;
  programOwner?: string;
  /** Whether that invocation is an inline `nl` function: a judgment eval code handed over. */
  inline?: boolean;
  /** Receives the scored decision readout of the natural-language call started in this frame (`decide` in eval). */
  readout?: (scored: DecisionReadout) => void;
  /** Active ad hoc nl/delegate layers since the most recent file-backed .nl root. */
  adHocDepth?: number;
  /** Normalized instructions of the active ad hoc nl calls above this point (a child asking its own question again). */
  adHocQuestions?: readonly string[];
  /** System prompt text for the one invocation started in this frame (not inherited by its children). */
  systemAddendum?: string;
  /** The model the one invocation started in this frame runs on (`fn.on({ model })`; not inherited by its children). */
  model?: string;
  /** The call site the compiler marked for the one call started in this frame (compiler/call-flow.ts, runtime/fusion.ts). */
  fusionSite?: string;
  /** Ancestor-visible scoped handles rebased into this invocation's copy-on-write view. */
  scopedHandleReplacements?: ReadonlyMap<Folder | FolderHandle | FileHandle, Folder | FolderHandle | FileHandle>;
  /**
   * Aborts when the work running in this frame should stop: the task is cancelled, the call this frame belongs to
   * failed, or the eval that started it failed or finished without awaiting it. Child calls derive theirs from it.
   */
  signal?: AbortSignal;
  /** The controller of the natural-language call this frame belongs to (aborts its remaining children when it fails). */
  abort?: AbortController;
  /** Services seen by code running in this frame instead of the task's (a compiled case's journaled services). */
  services?: Readonly<Record<string, object>>;
  /** Skill files bound to this invocation; inline `nl` children inherit this exact scope. */
  skillFiles?: Readonly<Record<string, string | Uint8Array>>;
  /** The lexical weight stack of the invocation that created this frame, resolved from the callee's binding
   * (tuning/binding.ts). Each call replaces it; it is never inherited by a callee. */
  weights?: ResolvedWeightStack;
  /** The exact instruction and disclosed skill texts of that invocation, filled when its node is prepared; tuning
   * records them so training can put each binding's soft state at their positions (plan §3.3). */
  invocationTexts?: { instructions?: string; skills?: Readonly<Record<string, string>> };
  /** Active in-run training guidance policy governing this call and its descendants (exempt from consumer model budget). */
  guidancePolicy?: { function: 'selectGuidanceFacts' | 'writeGuidance' | 'writeHint'; sha256: string };
}>;

/** One active call of an authored TypeScript function, linked to the calls active above it. */
export type ActiveCall = {
  readonly id: string;
  readonly args: readonly unknown[];
  readonly parent?: ActiveCall;
  /** The nearest call above this one of the same function. */
  readonly same?: ActiveCall;
  /** Argument positions that got smaller at every re-entry of this function since its first call in the chain. */
  readonly descent?: readonly Descent[];
  /** Direct parts of an argument, collected the first time a re-entry is checked against it. */
  parts?: Map<number, Set<unknown>>;
  /** The canonical texts of an argument's proper parts, when it is plain acyclic data (an equal copy of a part). */
  shapes?: Map<number, Set<string> | null>;
  /** A `.nl` definition's `measure:` value for this call: a non-negative whole number that each re-entry lowers. */
  readonly measure?: number;
};
export type Descent = { readonly position: number; readonly kind: 'part' | 'length' | 'integer' };

/**
 * Natural-language call promises that eval code passed to Promise.race or Promise.any. A raced call still running when
 * its eval finishes lost the race: it is stopped without failing the eval.
 */
export const racedCalls = new WeakSet<object>();
/** The kernel's tracked call promise behind each promise a natlang callable returned. */
export const startedCalls = new WeakMap<object, object>();
/** Record that eval code raced these values (Promise.race, Promise.any). */
export function markRaced(values: readonly unknown[]): void {
  for (const value of values) if (value && (typeof value === 'object' || typeof value === 'function')) {
    racedCalls.add(value);
    const started = startedCalls.get(value);
    if (started) racedCalls.add(started);
  }
}

/**
 * Promise.race and Promise.any in an eval realm record the calls they were given: a natural-language call that lost
 * the race and is still running when its eval finishes is stopped without failing the eval (spec: Eval).
 */
export function markRaces(realmPromise: PromiseConstructor): void {
  for (const name of ['race', 'any'] as const) {
    const original = realmPromise[name] as (this: PromiseConstructor, values: unknown[]) => Promise<unknown>;
    Object.defineProperty(realmPromise, name, { configurable: true, writable: true, value: {
      [name](this: PromiseConstructor, values: Iterable<unknown>) {
        const items = Array.from(values);
        markRaced(items);
        return original.call(this, items);
      } }[name] });
  }
}

export interface ContextStore {
  current(): Frame | undefined;
  run<T>(frame: Frame | undefined, fn: () => T): T;
  /**
   * For stores that lose the frame across an `await` (a synchronous slot): compiled code turns `await x` into
   * `(await bindAwait(x))()`, which captures the frame before the suspension and restores it on resumption.
   */
  bindAwait?<T>(value: T | PromiseLike<T>): Promise<() => T>;
}

/** Synchronous slot. Compiled browser code restores it after each `await`. */
export class SlotContextStore implements ContextStore {
  private active?: Frame;
  current(): Frame | undefined { return this.active; }
  run<T>(frame: Frame | undefined, fn: () => T): T {
    const previous = this.active;
    this.active = frame;
    try { return fn(); } finally { this.active = previous; }
  }
  /** Used by the await-restoration transform. */
  restore(frame: Frame | undefined): void { this.active = frame; }
  readonly bindAwait = <T>(value: T | PromiseLike<T>): Promise<() => T> => {
    const saved = this.active;
    return Promise.resolve(value).then(
      resolved => () => { this.restore(saved); return resolved; },
      error => () => { this.restore(saved); throw error; });
  };
}

/**
 * The context stores of the runtimes created in this realm. A runtime's platform chooses its store, but code that asks
 * for the current frame (the guards of compiled functions, `nl`, the call kernel) has no runtime in hand, so it asks
 * every store a runtime has used and takes the frame entered last: a runtime started inside another's task is the
 * innermost. A realm whose runtimes share one store (the usual case) asks that store alone.
 */
const stores: ContextStore[] = [];
const entered = new WeakMap<Frame, number>();
let sequence = 0;

/** Make `store` one the current frame is looked up in; called when a runtime is created. */
export function useContextStore(store: ContextStore): void { if (!stores.includes(store)) stores.push(store); }
export function currentFrame(): Frame | undefined {
  if (stores.length === 1) return stores[0]!.current();
  let found: Frame | undefined, at = -1;
  for (const store of stores) {
    const frame = store.current();
    const order = frame && (entered.get(frame) ?? 0);
    if (frame && order! > at) { found = frame; at = order!; }
  }
  return found;
}
/** Run `fn` in `frame`, in the context store of the platform of the runtime the frame's task belongs to. */
export function runInFrame<T>(frame: Frame | undefined, fn: () => T): T {
  if (!frame) return fn();
  if (stores.length > 1) entered.set(frame, ++sequence);
  return frame.task.runtime.platform.contextStore.run(frame, fn);
}

/**
 * Browsers have no AsyncLocalStorage: a callback a promise or timer runs later would lose the task frame, and with it
 * the recursion guard's view of what is running. While a frame is current, these hand it to the callbacks they
 * schedule, as AsyncLocalStorage does in Node; with none current they behave as before. Installed once per realm.
 */
export function propagateSlotFrames(slot: SlotContextStore, realm: typeof globalThis = globalThis): void {
  const marker = Symbol.for('natlang.slotFrames');
  const target = realm as unknown as Record<symbol, unknown>;
  if (target[marker]) return;
  target[marker] = true;
  const carry = <F>(callback: F, frame: Frame): F => typeof callback !== 'function' ? callback :
    (function (this: unknown, ...args: unknown[]) {
      const previous = slot.current();
      slot.restore(frame);
      try { return (callback as (...items: unknown[]) => unknown).apply(this, args); } finally { slot.restore(previous); }
    }) as F;
  const then = realm.Promise.prototype.then;
  Object.defineProperty(realm.Promise.prototype, 'then', { configurable: true, writable: true,
    value: function (this: Promise<unknown>, fulfilled?: unknown, rejected?: unknown) {
      const frame = slot.current();
      return frame ? then.call(this, carry(fulfilled, frame) as never, carry(rejected, frame) as never) :
        then.call(this, fulfilled as never, rejected as never);
    } });
  for (const name of ['setTimeout', 'queueMicrotask', 'requestAnimationFrame'] as const) {
    const original = (realm as unknown as Record<string, unknown>)[name];
    if (typeof original !== 'function') continue;
    (realm as unknown as Record<string, unknown>)[name] = function (this: unknown, callback: unknown, ...rest: unknown[]) {
      const frame = slot.current();
      return (original as (...items: unknown[]) => unknown).call(this, frame ? carry(callback, frame) : callback, ...rest);
    };
  }
}

export class NatlangContextError extends Error {
  constructor(message = 'No natlang task is active here. Call natlang functions inside runtime.run(...), ' +
    'or wrap a callback that runs later with runtime.bind(fn).') { super(message); this.name = 'NatlangContextError'; }
}

export class NatlangRecursionError extends Error {
  constructor(readonly definitionId: string, readonly chain: readonly string[], label = definitionId, message?: string) {
    super(message ?? `${label} was called while it is already running in its own call chain; recursion is not allowed in natlang callable code.`);
    this.name = 'NatlangRecursionError';
  }
}

/**
 * The error of a self-call on nothing smaller, for eval and callable-folder functions and `.nl` functions alike. A walk
 * over a graph (claims citing claims, prerequisites) grows a visited path, which is not smaller: the shrinking form of
 * the same walk passes the nodes not yet visited (authored wave 1, 2026-11-25).
 */
export const noSmallerArgument = (name: string): string => `\`${name}\` called itself without a smaller argument. Recurse ` +
  'only on a part of the input, a shorter array or string, or a smaller non-negative integer (to walk a graph, pass the ' +
  'nodes not yet visited and recurse on fewer of them); otherwise use a bounded loop or iterateOn.';

/** The readable name in an authored callable's guard ID (`prefix#name@position`). */
export const guardName = (id: string): string => /#([^#@]+)@\d+$/.exec(id)?.[1] ?? id;

/** Retain an authored async helper's full lifetime without adding a trace call. */
export function own<T>(fn: () => T): T {
  const frame=currentFrame(), owner=frame?.nativeEffects;
  owner?.assertLive();
  const value=fn();
  if(owner?.enabled && value!==null && (typeof value==='object'||typeof value==='function') && typeof (value as {then?:unknown}).then==='function') {
    const pending=Promise.resolve(value);owner.track(pending);frame!.task.track(pending);
  }
  return value;
}

/**
 * Enter an authored function. A function already active in its own call chain may run again only on a smaller
 * argument: a part of the argument it had (reachable through its properties or elements), a shorter array or string,
 * or a smaller non-negative integer. The same position must keep getting smaller along the chain, and a part may not
 * repeat, so every chain of re-entries ends (spec: Iteration and termination).
 */
export function guard<T>(id: string, fn: () => T, args: readonly unknown[] = [], label?: string): T {
  const frame = currentFrame();
  if (!frame) return fn();
  let same = frame.active;
  while (same && same.id !== id) same = same.parent;
  let descent: Descent[] | undefined;
  if (same) {
    descent = descend(same, args);
    if (!descent.length) {
      const name = label ?? guardName(id);
      // One sentence that names the fix: small models repair from the error, and the system prompt does not teach this.
      throw new NatlangRecursionError(id, frame.chain, name, noSmallerArgument(name));
    }
  }
  return own(()=>runInFrame({ ...frame, active: { id, args, parent: frame.active, same, descent } }, fn));
}

/** The argument positions on which a re-entry is smaller than `previous`, among those still decreasing. */
export function descend(previous: ActiveCall, args: readonly unknown[]): Descent[] {
  const candidates: readonly Descent[] = previous.descent ?? Array.from({ length: Math.min(previous.args.length, args.length) },
    (_, position) => (['part', 'length', 'integer'] as const).map(kind => ({ position, kind }))).flat();
  return candidates.filter(({ position, kind }) => {
    const before = previous.args[position], now = args[position];
    if (kind === 'integer') return Number.isSafeInteger(before) && Number.isSafeInteger(now) && (now as number) >= 0 &&
      (now as number) < (before as number);
    if (kind === 'length') {
      if ((Array.isArray(before) && Array.isArray(now)) || (typeof before === 'string' && typeof now === 'string'))
        return (now as { length: number }).length < (before as { length: number }).length;
      if ((before instanceof Set && now instanceof Set) || (before instanceof Map && now instanceof Map))
        return now.size < before.size;
      return false;
    }
    // A part may be a primitive leaf (which has no parts of its own, so the chain ends there); an object part may not
    // repeat, which keeps a cyclic structure from being walked round and round.
    if (!isObject(before) || now === before) return false;
    // A part is reachable by identity, or (plain acyclic data, which a natural-language call receives as a copy) is an
    // equal copy of a proper part: its size is smaller, so a chain of such parts ends too.
    if (!partOf(previous, position, now)) return copyOfPart(previous, position, now);
    if (isObject(now)) for (let entry: ActiveCall | undefined = previous; entry; entry = entry.same) if (entry.args[position] === now) return false;
    return true;
  });
}

const isObject = (value: unknown): value is object => !!value && (typeof value === 'object' || typeof value === 'function');

/** The values directly inside a value: array elements, own enumerable properties, Map and Set entries. */
function partsOf(value: object): unknown[] {
  if (value instanceof Map) return [...value.keys(), ...value.values()];
  if (value instanceof Set) return [...value];
  return Array.isArray(value) ? value : Object.values(value);
}

/** Plain acyclic data as canonical text (keys sorted), or undefined for anything else (class instances, cycles). */
function plainText(value: unknown, path: Set<object> = new Set()): string | undefined {
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return JSON.stringify(value);
  if (!value || typeof value !== 'object') return undefined;
  if (path.has(value)) return undefined;
  // A plain object of any realm (eval code runs in its own): its prototype is that realm's Object.prototype, or null.
  const prototype = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && prototype !== null && Object.getPrototypeOf(prototype) !== null) return undefined;
  path.add(value);
  try {
    const parts: string[] = [];
    if (Array.isArray(value)) for (const item of value) { const text = plainText(item, path); if (text === undefined) return undefined; parts.push(text); }
    else for (const key of Object.keys(value).sort()) {
      const text = plainText((value as Record<string, unknown>)[key], path);
      if (text === undefined) return undefined;
      parts.push(`${JSON.stringify(key)}:${text}`);
    }
    return Array.isArray(value) ? `[${parts.join(',')}]` : `{${parts.join(',')}}`;
  } finally { path.delete(value); }
}

/** Whether `part` is plain data equal to a proper part of the argument at `position` (both plain acyclic data). */
function copyOfPart(call: ActiveCall, position: number, part: unknown): boolean {
  call.shapes ??= new Map();
  let shapes = call.shapes.get(position);
  if (shapes === undefined) {
    shapes = null;
    const whole = call.args[position];
    if (plainText(whole) !== undefined) {
      const found = new Set<string>();
      const visit = (value: unknown) => {
        if (!value || typeof value !== 'object') return;
        for (const inner of partsOf(value)) { found.add(plainText(inner)!); visit(inner); }
      };
      visit(whole);
      shapes = found;
    }
    call.shapes.set(position, shapes);
  }
  if (!shapes) return false;
  const text = plainText(part);
  return text !== undefined && shapes.has(text);
}

/** Whether `part` is reachable from the argument at `position` of an active call, checking its direct parts first. */
function partOf(call: ActiveCall, position: number, part: unknown): boolean {
  const whole = call.args[position] as object;
  call.parts ??= new Map();
  let direct = call.parts.get(position);
  if (!direct) call.parts.set(position, direct = new Set(partsOf(whole)));
  if (direct.has(part)) return true;
  const seen = new Set<object>([whole]);
  let frontier = [...direct].filter(isObject);
  while (frontier.length) {
    const next: object[] = [];
    for (const item of frontier) {
      if (seen.has(item)) continue;
      seen.add(item);
      for (const inner of partsOf(item)) {
        if (inner === part) return true;
        if (isObject(inner) && !seen.has(inner)) next.push(inner);
      }
    }
    frontier = next;
  }
  return false;
}
