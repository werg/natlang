/**
 * The evaluator over a realm. A platform supplies only a `Realm`, a way to run JavaScript with named bindings in its
 * global environment (a `node:vm` context, the Function constructor, a host-provided function constructor); everything
 * else an evaluator does is shared: TypeScript compilation (eval-compile.ts), the portable scope snapshot, the console,
 * the result checks and the failure reports.
 */
import { EvalFailure, consoleWriter, withinTimeout, type EnvironmentMode, type EvalEnvironment, type EvalRequest,
  type EvalResult, type HostEvent } from './evaluator.js';
import { PRELUDE_BINDINGS, compileEval, evalRealmBody } from './eval-compile.js';
import { isNeuraleseRef, neuraleseDisplayText, neuraleseRef, type NeuraleseRef } from './neuralese.js';
import { imageDisplayText, isImageValue, rawImageDisplayEnabled } from './image.js';
import { MEMORY_CHECK, combinedGuard, instrumentMemoryChecks, memoryGuard, segmentGuard, syncGuard, syncLimitMessage,
  type HeapProbe } from './eval-memory.js';

/** How console output shows a promise: what it is and the fix, never `[object Promise]`. */
export const UNAWAITED_DISPLAY = '[a Promise: not awaited yet; write await before the call to get its value]';

function isThenable(value: unknown): boolean {
  return value !== null && (typeof value === 'object' || typeof value === 'function')
    && typeof (value as { then?: unknown }).then === 'function';
}

function isPlainObject(value: object): boolean {
  if (Object.prototype.toString.call(value) !== '[object Object]') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === null || (Object.getPrototypeOf(proto) === null && proto.constructor?.name === 'Object');
}

function collectLoggedNeuralese(
  value: unknown,
  out: NeuraleseRef[],
  seenKeys: Set<string>,
  visited = new Set<object>(),
): void {
  if (isNeuraleseRef(value)) {
    const body = value.$neuralese;
    const key = `${body.id}\0${body.stop_gradient ? '1' : '0'}\0${body.source_occurrence ?? ''}\0${body.teacher_text ? '1' : '0'}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      out.push(neuraleseRef(body.type, body.id, Boolean(body.stop_gradient), body.source_occurrence, Boolean(body.teacher_text)));
    }
    return;
  }
  if (!value || typeof value !== 'object' || isThenable(value) || visited.has(value)) return;
  if (Array.isArray(value)) {
    visited.add(value);
    for (const item of value) collectLoggedNeuralese(item, out, seenKeys, visited);
    visited.delete(value);
    return;
  }
  if (isPlainObject(value)) {
    visited.add(value);
    for (const item of Object.values(value)) collectLoggedNeuralese(item, out, seenKeys, visited);
    visited.delete(value);
  }
}

function sanitizeForDisplay(value: unknown, seen = new Set<object>()): unknown {
  if (isThenable(value)) return UNAWAITED_DISPLAY;
  if (isNeuraleseRef(value)) return neuraleseDisplayText(value);
  if (!rawImageDisplayEnabled() && isImageValue(value)) return imageDisplayText(value);
  if (!value || typeof value !== 'object') return value;
  if (seen.has(value)) return value;
  if (Array.isArray(value)) {
    seen.add(value);
    const out = value.map(item => sanitizeForDisplay(item, seen));
    seen.delete(value);
    return out;
  }
  if (isPlainObject(value)) {
    seen.add(value);
    const out: Record<string, unknown> = Object.create(null);
    for (const [k, v] of Object.entries(value)) out[k] = sanitizeForDisplay(v, seen);
    seen.delete(value);
    return out;
  }
  return value;
}

function rawEvalJsonOptOut(): boolean {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return proc?.env?.NATLANG_RAW_EVAL_JSON === '1';
}

const EVAL_SAFE_JSON = Object.freeze({
  [Symbol.toStringTag]: 'JSON',
  parse: JSON.parse,
  stringify(value: unknown, replacer?: ((this: unknown, key: string, value: unknown) => unknown) | (string | number)[] | null, space?: string | number): string | undefined {
    const sanitizeImage = !rawImageDisplayEnabled();
    if (isThenable(value)) return JSON.stringify(UNAWAITED_DISPLAY);
    if (isNeuraleseRef(value)) return JSON.stringify(neuraleseDisplayText(value));
    if (sanitizeImage && isImageValue(value)) return JSON.stringify(imageDisplayText(value));
    if (typeof replacer === 'function') {
      return JSON.stringify(value, function (this: unknown, key: string, item: unknown) {
        if (isThenable(item)) return UNAWAITED_DISPLAY;
        if (isNeuraleseRef(item)) return neuraleseDisplayText(item);
        if (sanitizeImage && isImageValue(item)) return imageDisplayText(item);
        return replacer.call(this, key, item);
      }, space);
    }
    if (Array.isArray(replacer)) {
      return JSON.stringify(sanitizeForDisplay(value), replacer, space);
    }
    return JSON.stringify(value, (_key, item) => {
      if (isThenable(item)) return UNAWAITED_DISPLAY;
      if (isNeuraleseRef(item)) return neuraleseDisplayText(item);
      if (sanitizeImage && isImageValue(item)) return imageDisplayText(item);
      return item;
    }, space);
  },
});

/** Where compiled eval code runs: a JavaScript realm's global environment. */
export interface Realm {
  /** Additional globals supplied by this realm, for eval preflight. */
  readonly globalBindings?: readonly string[];
  /**
   * Run `body` as the body of a strict-mode function whose parameters are `parameters`, called with `args`, with this
   * realm's global object as its global scope (the Function constructor's contract, strict), and return what it returns.
   * A promise it returns is the caller's to await.
   *
   * `timeoutMs` bounds the synchronous part of the call where the realm can interrupt running code (a `node:vm`
   * context can); a realm that cannot ignores it, and the caller bounds the asynchronous result itself.
   */
  call(body: string, parameters: readonly string[], args: readonly unknown[], options?: { timeoutMs?: number }): unknown;
}

/** Global binding names without invoking any property's getter. */
export function globalBindingNames(value: object): string[] {
  const names = new Set<string>(), seen = new Set<object>();
  for (let object: object | null = value; object && !seen.has(object); object = Object.getPrototypeOf(object)) {
    seen.add(object);
    for (const name of Object.getOwnPropertyNames(object)) names.add(name);
  }
  return [...names];
}

/** A realm over a host-provided function constructor: `newFunction(body, name, ...parameterNames)`. */
export function constructorRealm(newFunction: (body: string, name: string, ...parameters: string[]) => (...args: unknown[]) => unknown,
    name = 'natlang'): Realm {
  return { call: (body, parameters, args) => newFunction(`"use strict";\n${body}`, name, ...parameters)(...args) };
}

/**
 * A copy of plain data that holds only what eval may receive or return. `shared`, when given, keeps an object reached
 * twice (by two names or two paths) as one copy, so the scope's aliasing survives the copy.
 */
export function portable(value: unknown, seen = new Set<object>(), path = '$', scope = false, shared?: Map<object, unknown>): unknown {
  if (scope && value === undefined) return value;
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value))) return value;
  if (!value || typeof value !== 'object' || ArrayBuffer.isView(value) || value instanceof ArrayBuffer)
    throw new TypeError(`eval result ${path} contains an unsupported or inexact ${typeof value} value`);
  if (typeof (value as Promise<unknown>).then === 'function')
    throw new TypeError('await the asynchronous imported function call');
  if (seen.has(value)) throw new TypeError('eval result contains a cycle');
  if (shared?.has(value)) return shared.get(value);
  seen.add(value);
  if (Array.isArray(value)) {
    const out = value.map((item, index) => portable(item, seen, `${path}[${index}]`, scope, shared));
    shared?.set(value, out);
    seen.delete(value); return out;
  }
  if (Object.prototype.toString.call(value) !== '[object Object]')
    throw new TypeError('eval result contains a native object');
  const proto = Object.getPrototypeOf(value);
  if (proto !== null && (Object.getPrototypeOf(proto) !== null || proto.constructor?.name !== 'Object'))
    throw new TypeError('eval result contains a native class instance');
  const out: Record<string, unknown> = Object.create(null);
  for (const [key, child] of Object.entries(value)) out[key] = portable(child, seen, `${path}.${key}`, scope, shared);
  shared?.set(value, out);
  seen.delete(value); return out;
}

/** Eval scope follows TypeScript: an absent optional property may be undefined. Published results use `portable`. */
export function snapshot(value: unknown): unknown {
  const copy = portable(value, new Set(), '$', true, new Map());
  function freeze(item: unknown): void {
    if (item && typeof item === 'object') { for (const child of Object.values(item)) freeze(child); Object.freeze(item); }
  }
  freeze(copy); return copy;
}

/** Static configuration of a `RealmEnvironment`; what depends on the instance is a protected method a subclass overrides. */
export type RealmEnvironmentOptions = {
  authority: string;
  globalBindings?: readonly string[];
  mode?: EnvironmentMode;
  /** The realm eval code runs in: asked for each evaluation in `fresh` mode, once in `retained` mode. */
  realm?: () => Realm;
  /** Synchronous run time allowed per eval where the realm can interrupt; unlimited unless set. */
  timeoutMs?: number;
  /**
   * The memory bound of each eval (native/eval-memory.ts): the heap growth in MB an eval may keep, read through the
   * platform's `probe`. Absent or a limit of 0: unbounded (a platform that cannot read its heap).
   */
  memory?: { limitMb: number; probe: HeapProbe };
  /**
   * The run-time bound in seconds of one synchronous stretch of eval and callable-folder module code (native/eval-memory.ts
   * `syncGuard`; the realm's own interrupt bounds the first stretch too, builtins included). Absent or 0: unbounded.
   */
  syncLimitSeconds?: number;
  scopeCapabilities?: { allowModules: boolean; allowNetwork: boolean };
  observe?: (event: HostEvent) => void;
  /** Restores the natlang task after each `await` in eval code (platforms whose context store cannot follow promises). */
  bindAwait?: <T>(value: T | PromiseLike<T>) => Promise<() => T>;
  /** A new environment of the same kind, for `fork()`. */
  fork?: () => EvalEnvironment;
};

/** Package imports in eval: validates a specifier (throws for one that may not be imported) and loads it. */
export type EvalImports = { validate(specifier: string): void; load(specifier: string): Promise<unknown> };

/**
 * The evaluator over a realm. Portable scope data arrives as a frozen snapshot (`self`); live objects, callables,
 * captures and the output sink arrive by reference (`__live`). A subclass adds what its realm needs around that: its
 * own realm, package imports, extra bindings, host events and cleanup.
 */
export class RealmEnvironment implements EvalEnvironment {
  readonly authority: string;
  readonly mode: EnvironmentMode;
  readonly timeoutMs?: number;
  readonly scopeCapabilities: { allowModules: boolean; allowNetwork: boolean };
  protected disposed = false;
  private retained?: Realm;

  constructor(protected readonly options: RealmEnvironmentOptions) {
    this.authority = options.authority;
    this.mode = options.mode ?? 'fresh';
    this.timeoutMs = options.timeoutMs;
    this.scopeCapabilities = options.scopeCapabilities ?? { allowModules: false, allowNetwork: false };
    if (this.timeoutMs !== undefined && (!Number.isInteger(this.timeoutMs) || this.timeoutMs < 1)) throw new RangeError('timeoutMs must be positive');
    const limit = options.memory?.limitMb;
    if (limit !== undefined && !(Number.isFinite(limit) && limit >= 0)) throw new RangeError('memory limitMb must be a non-negative number');
  }

  /** Names eval code may use besides its scope: the crisp prelude every eval here compiles with, and the realm's globals. */
  get globalBindings(): readonly string[] { return [...PRELUDE_BINDINGS, ...(this.options.globalBindings ?? [])]; }

  /** The eval memory bound in MB, or undefined when evals are unbounded. */
  get memoryLimitMb(): number | undefined { return this.options.memory?.limitMb || undefined; }
  /** The run-time bound of one synchronous stretch in seconds, or undefined when unbounded. */
  get syncLimitSeconds(): number | undefined { return this.options.syncLimitSeconds || undefined; }

  fork(): EvalEnvironment {
    if (!this.options.fork) throw new Error(`${this.authority} cannot fork`);
    return this.options.fork();
  }

  /** A realm for one evaluation (`fresh`) or for the environment's life (`retained`). */
  protected makeRealm(): Realm {
    if (!this.options.realm) throw new Error(`${this.authority} has no realm`);
    return this.options.realm();
  }
  /** The realm callable-folder modules run in; by default the eval realm. */
  protected moduleRealm(): Realm { return this.realm(); }
  /** Package imports for async evals, if the platform has packages. */
  protected importer(): EvalImports | undefined { return undefined; }
  /** Names the realm binds for eval code besides the standard ones (timers, for example). */
  protected extraBindings(): Record<string, unknown> { return {}; }
  /** Events the realm's host side recorded since the last eval (callback errors, unhandled rejections, fetches). */
  protected hostEvents(): HostEvent[] { return []; }
  /** Called when an asynchronous eval fails: cancel what the eval scheduled. */
  protected abandon(): void {}
  /** Called by `close()`: release what the environment owns. */
  protected release(): void {}

  private realm(): Realm { return this.mode === 'retained' ? (this.retained ??= this.makeRealm()) : this.makeRealm(); }

  private capture(request: EvalRequest, status: string): HostEvent[] {
    const events = this.hostEvents();
    for (const event of events) this.options.observe?.(event);
    const evalEvent = { operation: 'typescript.eval', mode: this.mode, body: request.body, status };
    this.options.observe?.(evalEvent);
    return [...events, evalEvent];
  }

  private failure(request: EvalRequest, error: unknown, logs: string[]): EvalFailure {
    return new EvalFailure(error instanceof Error ? error.message : String(error), this.capture(request, 'failed'),
      { sourceStack: error && typeof error === 'object' && 'stack' in error && typeof error.stack === 'string' ?
        error.stack : undefined, logs });
  }

  private run(request: EvalRequest, asyncBody: boolean, logs: string[], loggedNeuralese: NeuraleseRef[]): unknown {
    if (this.disposed) throw new Error('TypeScript environment is disposed');
    if (typeof request.code !== 'string' || typeof request.scope !== 'object' || request.scope === null)
      throw new TypeError('invalid eval request');
    const imports = asyncBody ? this.importer() : undefined;
    const memory = this.memoryLimitMb ? this.options.memory : undefined;
    const syncSeconds = this.syncLimitSeconds, syncMessage = syncSeconds && syncLimitMessage('eval', syncSeconds);
    const check = combinedGuard(memory && memoryGuard(memory.limitMb, memory.probe),
      syncSeconds && syncGuard(syncSeconds, syncMessage as string));
    const compiled = compileEval(request.code, { body: request.body, asyncBody, imports: imports?.validate.bind(imports),
      restoreAfterAwait: !!this.options.bindAwait, memoryChecks: !!check });
    const realm = this.realm();
    // A Neuralese value prints as one plain line, at any depth, never as its reference JSON (including via JSON.stringify
    // inside eval), while its live NeuraleseRef handle is preserved in `loggedNeuralese` so the runtime can emit the
    // native latent block into the parent model's next turn even when not stored in a local or returned.
    // A promise prints as what it is at any depth: `read(x)` or `items.map(async ...)` without await
    // printed [object Promise] and the call kept probing (held-v3 after sft-v5; contract_nli_audit 2026-12-03).
    const seenLoggedRefs = new Set<string>();
    const baseWrite = consoleWriter(logs, value => {
      if (isThenable(value)) return UNAWAITED_DISPLAY;
      if (isNeuraleseRef(value)) return neuraleseDisplayText(value);
      if (!rawImageDisplayEnabled() && isImageValue(value)) return imageDisplayText(value);
      try {
        const sanitized = sanitizeForDisplay(value);
        const data = portable(sanitized);
        return JSON.stringify(data);
      } catch {
        try {
          return EVAL_SAFE_JSON.stringify(value) ?? String(value);
        } catch { return String(value); }
      }
    });
    const write = (...values: unknown[]) => {
      for (const value of values) collectLoggedNeuralese(value, loggedNeuralese, seenLoggedRefs);
      baseWrite(...values);
    };
    const logger = Object.freeze({ log: write, info: write, warn: write, error: write });
    const bound = { self: snapshot(request.scope), __live: request.live ?? {}, __natlang_import: (specifier: string) => {
      if (!imports) throw new Error(`cannot import ${specifier}: eval has no package imports here`);
      return imports.load(specifier);
    }, console: logger, ...(rawEvalJsonOptOut() ? {} : { JSON: EVAL_SAFE_JSON }),
      ...(this.options.bindAwait ? { __natlang_bindAwait: this.options.bindAwait } : {}),
      ...(check ? { [MEMORY_CHECK]: check } : {}), ...this.extraBindings() };
    // The realm's interrupt bounds the first synchronous stretch, a long builtin call included (a backtracking regex);
    // the guard calls bound every later one.
    const requested = request.timeoutMs ?? this.timeoutMs, syncMs = syncSeconds ? Math.ceil(syncSeconds * 1000) : undefined;
    const interrupt = requested === undefined ? syncMs : syncMs === undefined ? requested : Math.min(requested, syncMs);
    try {
      return realm.call(evalRealmBody(compiled, request.body), Object.keys(bound), Object.values(bound), { timeoutMs: interrupt });
    } catch (error) {
      if (syncMs !== undefined && interrupt === syncMs && (requested === undefined || syncMs < requested) &&
          (error as { code?: unknown })?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw new RangeError(syncMessage as string);
      throw error;
    }
  }

  execute(request: EvalRequest): EvalResult {
    const logs: string[] = [];
    const loggedNeuralese: NeuraleseRef[] = [];
    try {
      const value = this.run(request, false, logs, loggedNeuralese);
      if (value && typeof value === 'object' && typeof (value as Promise<unknown>).then === 'function')
        throw new TypeError('an asynchronous result needs executeAsync');
      return {
        result: value === undefined ? null : value,
        events: this.capture(request, 'completed'),
        logs,
        ...(loggedNeuralese.length ? { loggedNeuralese } : {}),
      };
    } catch (error) { throw this.failure(request, error, logs); }
  }

  async executeAsync(request: EvalRequest): Promise<EvalResult> {
    const logs: string[] = [];
    const loggedNeuralese: NeuraleseRef[] = [];
    try {
      const timeout = request.timeoutMs ?? this.timeoutMs;
      const value = await withinTimeout(Promise.resolve(this.run(request, request.body, logs, loggedNeuralese)), timeout);
      return {
        result: value === undefined ? null : value,
        events: this.capture(request, 'completed'),
        logs,
        ...(loggedNeuralese.length ? { loggedNeuralese } : {}),
      };
    } catch (error) { this.abandon(); throw this.failure(request, error, logs); }
  }

  /** Evaluate a callable-folder module body; bindings are passed by reference. */
  evaluateModule(code: string, bindings: Record<string, unknown>): unknown {
    if (this.disposed) throw new Error('TypeScript environment is disposed');
    // Module functions run for many callers at unknown times: each synchronous run of them is bounded (segmentGuard).
    const memory = this.memoryLimitMb ? this.options.memory : undefined, syncSeconds = this.syncLimitSeconds;
    const check = combinedGuard(memory && segmentGuard(memory.limitMb, memory.probe),
      syncSeconds && syncGuard(syncSeconds, syncLimitMessage('callable-folder code', syncSeconds), false));
    if (check) { code = instrumentMemoryChecks(code, MEMORY_CHECK, 'js'); bindings = { ...bindings, [MEMORY_CHECK]: check }; }
    return this.moduleRealm().call(code, Object.keys(bindings), Object.values(bindings));
  }

  close(): void { this.disposed = true; this.retained = undefined; this.release(); }
}
