import { cloneData } from '../adaptation/identity.js';
import { NativeEffectOwner } from '../native/effects.js';
import { unrecordedServices } from '../native/effects.js';
import {openCrispTrace} from './crisp-trace.js';
/**
 * The shared invocation kernel. Every natlang call (a named `.nl` function, an inline `nl`, an
 * `iterateOn` step or judge) comes through `invokeDefinition`: it builds one lambda node, runs it
 * with the interpreter in the caller's task, and returns the checked value or throws `NatlangCallError`.
 */
import { authoredTextGuidance, guidanceForCall, programGuidanceProgram, type AuthoredTextGuidance } from '../guidance/program.js';
import { writesContainsRefinement, writesFields, writesProblem } from './writes.js';
import { hexDigest } from '../native/hash.js';
import { NativeToolAgent, pureDecisionValues } from '../native/agent.js';
import { decisionDomain } from '../native/decision.js';
import { NativeRuntime, inferValueType } from '../native/runtime.js';
import { Folder, FolderHandle, FileHandle, type FolderTransaction } from '../native/scoped-fs.js';
import { DEFAULT_DIALECT, formatType, TypeEnv, containsRefinement, fitsType, parseAliases, parseTypeCached, type DialectBinding, type Type } from '../native/types.js';
import { NeuraleseDialectError, NeuraleseUnsupportedError, dialectBinding, readerDialect } from '../native/neuralese.js';
import { CRISP, representationType, type GenericResult, type Representation } from '../native/representation.js';
import { containsUntrusted, scopedUntrusted } from '../native/untrusted.js';
import { RefinementError, checkServiceResults, failureError, refinementCodeOf, type RefinementCode, type RefinementFailure } from '../native/refinement.js';
import { MISSING, dump, buildPending, coerce, isLive, type CaptureCell, type LambdaNode, type Value } from '../native/values.js';
import { MAX_AD_HOC_NL_DEPTH, NatlangRecursionError, currentFrame, descend, noSmallerArgument, runInFrame, type ActiveCall, type DecisionReadout, type Descent, type Frame } from './context.js';
import { recordingServices, resolveBoundFrame, type LiveEvent, type LiveSink } from './runtime.js';
import { kernelHooks } from './hooks.js';
import { protectedSources } from './loader.js';
import { checkItems } from './ensures.js';
import { checkEnsures, measureOf } from './contracts.js';
import { compiledFastPathKey, normalizeArtifactPath } from './source-path.js';
import { engageFusion } from './fusion.js';
import { FILE_CONTEXT, graphManifest, graphNode, invocationNodeId, producerScopeForTrace, registerTrace, releaseTrace, traceFor } from '../native/graph.js';
import { CallCapture, definitionKey, interfaceHash, type CallStoreLike } from '../calls/recorder.js';
import { Deopt, admit, handoffNote, isDeopt } from '../calls/dispatch.js';
import type { LoadedCase } from '../calls/compilations.js';
import { runTiered, type TierAttempt } from '../calls/tiers.js';
import { specializerOutput } from '../calls/compilations.js';
import type { DefinitionIdentity } from '../native/call-records.js';
import { loadSkills, memorySkillSource } from '../skills/registry.js';
import { weightBindingFor, type ResolvedWeightStack } from '../adaptation/weights/binding.js';
import {
  DURABLE_SUPPORT_SCHEMA_VERSION,
  buildJitCallContextQuery,
  buildJitSupportTraceSummary,
  compileOnCreateClosure,
  jitContextStoreFor,
  jitContextStorePeek,
  recordDelayedOutcome,
  recordVerifiedJitSupport,
  resolveDurableSupportStore,
  resolveJitContextFlags,
  sha256Hex,
  type DurableSupportRecord,
  type PendingCallTraceRecord,
} from './jit.js';

export { recordDelayedOutcome, recordVerifiedJitSupport };

function extractJitToolNames(events: readonly Record<string, unknown>[]): string[] {
  const names: string[] = [];
  for (const event of events) {
    const tool = typeof event.tool === 'string' ? event.tool
      : (typeof event.action === 'string' && event.kind === 'tool_call' ? event.action : undefined);
    if (tool && tool !== 'return_result') names.push(tool);
  }
  return names;
}
import { isNativeStateId, nativeStateSentinel } from '../native/neuralese.js';
import { formatStageADemonstrationsWithApplied } from '../memory/experience-kb.js';
import { readSkillDocument, renderScopeDeclarations, renderSkillListing, scopeBindings } from '../skills/disclosure.js';

export type { CaptureCell };

/** A natlang function definition as the kernel runs it. */
export type CallableDefinition = {
  programId?: string;
  id: string;
  name: string;
  body: string;
  params: { name: string; type: string; optional?: boolean }[];
  /** Takes whatever each call passes (an inline function saved without parameters; see InlineLambdaPlan). */
  openParameters?: boolean;
  /** Compiler-authenticated fixed signature; JS callback extras are not inputs. */
  declaredParameters?: true;
  returns: string;
  types: Record<string, string>;
  /** Callable context: the record tree this definition (and its inline descendants) may call. */
  codebase: Record<string, unknown>;
  subtype: 'function' | 'directory-reducer';
  /** `decision`: the call scores its finite result values instead of running the tool loop (native/decision.ts).
   * `json`: direct structured JSON reply without tools, validated against the declared return type.
   * `template`: the call's first reply is forced to `return_result`, its value written or decoded (template readout). */
  readout?: 'decision' | 'instant' | 'json' | 'template';
  /** The runtime's model this definition runs on (`models`); the default model when absent or not configured. */
  model?: string;
  /** Tools this definition's own calls are not offered (`withhold:` frontmatter; loader WITHHOLDABLE_TOOLS). */
  withhold?: readonly string[];
  /** Items of the companion folder this definition's calls cannot edit (`protect:` frontmatter). */
  protect?: readonly string[];
  /** The model work one call may take (`budget:` frontmatter); each bound replaces its model's own. */
  budget?: import('./loader.js').CallBudget;
  /** `recursive: structural`: a call may run below itself on a smaller argument (runtime/context.ts `descend`). */
  recursive?: 'structural';
  /** `measure:`: a call may run below itself where this expression over the arguments, a non-negative whole number, falls. */
  measure?: string;
  /** `ensures:` postconditions over the result and the arguments (runtime/ensures.ts), judged before a result is accepted. */
  ensures?: readonly import('./ensures.js').EnsuresClause[];
  /** `writes:` of a directory reducer: the type of the files its calls write (runtime/writes.ts). */
  writes?: string;
  /** The record of a recursive definition: bound under its own name in its calls' eval scope. */
  self?: import('./loader.js').NatlangRecord;
  revision?: string;
  description?: string;
  /** Source path for named definitions. */
  source?: string;
  /** ID of the context the definition is bound to, when it was rebound (`fn.in(context)`) or defined in one. */
  contextId?: string;
  /** A representation-generic result (`returns` is then its crisp instance until a call instantiates it). */
  generic?: GenericResult;
  /** The instance this definition runs, once a call has instantiated its generic result (`instantiateDefinition`). */
  representation?: Representation;
  /** Bound leading argument values from `fn.partial(...)`, hashed into Tier-1 JIT provenance keys. */
  partialBindings?: readonly unknown[];
};

/** The representation a call asks for: from the compiler's annotation of its call site, or a host's `invokeAt`. */
export type Instantiation = { representation: Representation; /** The call site, for messages. */ site?: string;
  /** `fn.among(values)`: this call's result is one of these values, a finite narrowing of the declared result. */
  among?: readonly (string | number | boolean)[] };

export type InvokeOptions = {
  captures?: Record<string, CaptureCell>;
  /** Instructions after interpolation, for inline lambdas. */
  instructions?: string;
  folder?: { transaction: FolderTransaction; mode: 'apply' | 'direct' };
  /** Constructors for class-typed parameters and returns. */
  classes?: ReadonlyMap<string, Function>;
  /** The runtime's dialect binding for checking arguments and results (the kernel sets it from its Neuralese options). */
  dialects?: DialectBinding;
  manifest?: Record<string, unknown>;
  /** Files of the context's `skills/` data entries, by path (`skills/<name>/SKILL.md`, ...): the call's bound skills. */
  skillFiles?: Readonly<Record<string, string | Uint8Array>>;
  /** Set by the tiered engine (calls/tiers.ts): this call is one attempt at one tier. */
  tierAttempt?: TierAttempt;
  /** The representation this call runs the definition's result at (a generic result's crisp instance by default). */
  at?: Instantiation;
};

/**
 * The definition a call runs at a representation (DECISIONS.md 2026-10-09). A generic result's crisp instance runs as
 * written; its Neuralese instance returns the soft form, written by template readout (DECISIONS.md 44), and needs a
 * runtime with a reader dialect. A definition without a generic result runs only at the representation it declares.
 */
export function instantiateDefinition(frame: Frame, definition: CallableDefinition, at: Instantiation): CallableDefinition {
  const instance = instantiateRepresentation(frame, definition, at);
  return at.among ? narrowedDefinition(instance, at.among, at.site) : instance;
}

/** The literal union of `values` as result type text: each value JSON-quoted, in the caller's order. */
export const amongReturns = (values: readonly (string | number | boolean)[]): string =>
  values.map(value => JSON.stringify(value)).join(' | ');

/**
 * `fn.among(values)` (callable.ts): the definition with its result narrowed to the literal union of `values`, which must
 * fit the declared result. The narrowed result is finite, so a decision readout scores exactly these values and the
 * result check refuses any other.
 */
export function narrowedDefinition(definition: CallableDefinition, values: readonly (string | number | boolean)[], site?: string): CallableDefinition {
  const returns = amongReturns(values);
  const env = new TypeEnv(parseAliases(definition.types));
  if (!fitsType(parseTypeCached(returns), parseTypeCached(definition.returns), env))
    throw new TypeError(`${definition.name}${site ? ` at ${site}` : ''} returns ${definition.returns}, so among(${returns}) ` +
      'cannot narrow it: choose values of the declared result type, or declare `returns: string` for a choice the caller names.');
  return { ...definition, returns };
}

function instantiateRepresentation(frame: Frame, definition: CallableDefinition, at: Instantiation): CallableDefinition {
  const { representation, site } = at;
  const where = site ? ` at ${site}` : '';
  const generic = definition.generic;
  if (!generic) {
    let declared: Type | undefined;
    try { declared = parseTypeCached(definition.returns); } catch { declared = undefined; }
    if ((representation.kind === 'neuralese') === (declared?.kind === 'neuralese')) return definition;
    throw new TypeError(`${definition.name} returns ${definition.returns}, so it cannot run for ` +
      `${representationType(definition.returns, representation)}${where}. A function makes both forms when its result is ` +
      'representation-generic: declare `generic: { R: string | Neuralese<string> }` with `returns: R` (its crisp type in ' +
      'place of string), and each call runs the form its result is used as.');
  }
  if (representation.kind === 'crisp') return { ...definition, returns: generic.crisp, representation: CRISP };
  const reader = readerDialect(frame.task.runtime.options.neuralese);
  if (reader === null)
    throw new NeuraleseUnsupportedError(`${definition.name} is called for its ${generic.neuralese} result${where}, but this runtime ` +
      'has no Neuralese reader (configure `neuralese` with a port or a dialect), or use the result as ' + `${generic.crisp} there`);
  const declared = generic.dialect === DEFAULT_DIALECT ? reader : generic.dialect;
  const wanted = representation.dialect === undefined || representation.dialect === DEFAULT_DIALECT ? reader : representation.dialect;
  if (wanted !== declared)
    throw new NeuraleseDialectError(`${definition.name}${where} is asked for Neuralese in dialect ${JSON.stringify(wanted)}, but its ` +
      `generic result writes ${JSON.stringify(declared)}; use the result in dialect ${JSON.stringify(declared)}, or ` +
      `\`convert(value, ${JSON.stringify(wanted)})\` from natlang:neuralese`);
  return { ...definition, returns: generic.neuralese, readout: 'template',
    representation: { kind: 'neuralese', ...(representation.dialect !== undefined ? { dialect: representation.dialect } : {}) } };
}

type ScopedHandle = Folder | FolderHandle | FileHandle;
const isScopedHandle = (value: unknown): value is ScopedHandle =>
  value instanceof Folder || value instanceof FolderHandle || value instanceof FileHandle;
const isScopeRecord = (value: unknown): value is Record<string, unknown> => {
  if (value === null || typeof value !== 'object' || Array.isArray(value) || Object.prototype.toString.call(value) !== '[object Object]')
    return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === null || (Object.getPrototypeOf(prototype) === null &&
    Object.prototype.hasOwnProperty.call(prototype, 'constructor') && prototype.constructor?.name === 'Object');
};

/** Find folder capabilities nested in caller data; they still need the same copy-on-write boundary as top-level handles. */
function scopedHandles(value: unknown, found: ScopedHandle[] = [], seen = new Set<object>()): ScopedHandle[] {
  if (isScopedHandle(value)) { found.push(value); return found; }
  if (!value || typeof value !== 'object' || seen.has(value)) return found;
  seen.add(value);
  if (Array.isArray(value)) for (const item of value) scopedHandles(item, found, seen);
  else if (isScopeRecord(value)) for (const item of Object.values(value)) scopedHandles(item, found, seen);
  return found;
}

/** Rebuild traversed arrays/records while replacing capabilities; define keys safely (including `__proto__`). */
function rebaseScopedHandles(value: unknown, replacements: ReadonlyMap<ScopedHandle, ScopedHandle>, seen = new Map<object, unknown>()): unknown {
  if (isScopedHandle(value)) {
    let current = value;
    const visited = new Set<ScopedHandle>();
    while (replacements.has(current) && !visited.has(current)) {
      visited.add(current); current = replacements.get(current)!;
    }
    // FileHandle/FolderHandle values are often derived from an ancestor Folder inside an
    // eval. Replacing only the Folder identity leaves those derived handles pointing at the
    // pre-transaction snapshot. Rebase them through the most specific mapped folder while
    // retaining their path and handle kind, so a file capability never becomes a folder.
    if (current === value && (value instanceof FileHandle || value instanceof FolderHandle)) {
      const ancestor = [...replacements.entries()]
        .filter(([source, target]) => (source instanceof Folder || source instanceof FolderHandle) &&
          (target instanceof Folder || target instanceof FolderHandle) &&
          value.folder === (source instanceof Folder ? source : source.folder) &&
          (source instanceof Folder || value.path === source.path || value.path.startsWith(`${source.path}/`)))
        .sort(([a], [b]) => {
          const pathA = a instanceof Folder ? '' : a.path;
          const pathB = b instanceof Folder ? '' : b.path;
          return pathB.length - pathA.length;
        })[0];
      if (ancestor) {
        const [source, target] = ancestor;
        const sourcePath = source instanceof Folder ? '' : source.path;
        const targetFolder = target instanceof Folder ? target : target.folder;
        const targetPath = target instanceof Folder ? '' : target.path;
        const suffix = value.path.slice(sourcePath.length).replace(/^\//, '');
        const path = [targetPath, suffix].filter(Boolean).join('/');
        current = value instanceof FileHandle ? new FileHandle(targetFolder, path) : new FolderHandle(targetFolder, path);
        const chained = new Set<ScopedHandle>();
        while (replacements.has(current) && !chained.has(current)) {
          chained.add(current); current = replacements.get(current)!;
        }
      }
    }
    return current;
  }
  if (!value || typeof value !== 'object') return value;
  const previous = seen.get(value);
  if (previous !== undefined) return previous;
  if (Array.isArray(value)) {
    const copy: unknown[] = []; seen.set(value, copy);
    for (const item of value) copy.push(rebaseScopedHandles(item, replacements, seen));
    return copy;
  }
  if (isScopeRecord(value)) {
    const copy: Record<string, unknown> = Object.create(Object.getPrototypeOf(value)); seen.set(value, copy);
    for (const [key, item] of Object.entries(value)) Object.defineProperty(copy, key, {
      value: rebaseScopedHandles(item, replacements, seen), enumerable: true, configurable: true, writable: true,
    });
    return copy;
  }
  return value;
}

/** Captured handles share the caller's scope; rebase them through the same copy-on-write layers as arguments. */
function rebaseCaptureCells(captures: Record<string, CaptureCell> | undefined,
  replacements: ReadonlyMap<ScopedHandle, ScopedHandle>): Record<string, CaptureCell> | undefined {
  if (!captures || !replacements.size) return captures;
  const reverse = new Map<ScopedHandle, ScopedHandle>();
  for (const [from, to] of replacements) if (!reverse.has(to)) reverse.set(to, from);
  let changed = false;
  const result: Record<string, CaptureCell> = {};
  for (const [name, cell] of Object.entries(captures)) {
    const value = cell.get();
    const hasMappedHandle = scopedHandles(value).some(handle => replacements.has(handle));
    if (!hasMappedHandle) { result[name] = cell; continue; }
    changed = true;
    result[name] = { ...cell,
      get: () => rebaseScopedHandles(cell.get(), replacements),
      ...(cell.set ? { set: (next: unknown) => cell.set!(rebaseScopedHandles(next, reverse)) } : {}),
    };
  }
  return changed ? result : captures;
}

/**
 * Why a natlang call ended without a result, for code that branches on it (`detail` says it in words):
 * - `blocked`, `failed`: the model returned that status, with its reason;
 * - `type-mismatch`: the model kept returning a value that is not of the declared type;
 * - `repeated-failed-action`: the model kept repeating an action that failed the same way;
 * - `no-action`: the model kept replying without calling a tool or returning a result;
 * - `budget-exhausted`: the call used up its turn, token, action or graph budget;
 * - `refinement`: the result did not satisfy its refined type (`RefinementCallError`);
 * - `refused`: natlang did not run the call (a nesting limit, or an ad hoc call asking its caller's own question);
 * - `incomplete`: the call ended without a result for another reason;
 * - `cancelled`: the call's task or caller was cancelled;
 * - `error`: an error that is not the model's outcome ended it (the error's `cause`: its model driver, its arguments, the host).
 */
export type NatlangFailureReason = 'blocked' | 'failed' | 'type-mismatch' | 'repeated-failed-action' | 'no-action' |
  'budget-exhausted' | 'refinement' | 'refused' | 'incomplete' | 'cancelled' | 'error';

/**
 * The reason a call that quiesced ended, read from its trace: the last `model_incomplete` the agent loop emitted (a
 * repeated failure, a budget stop, replies without an action), or the model's own `return_result` status.
 */
export function callFailureReason(events: readonly Record<string, unknown>[]): NatlangFailureReason {
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index]!;
    if (event.kind === 'model_incomplete') {
      if (event.reason === 'budget_exhausted') return 'budget-exhausted';
      if (event.reason !== 'repeated_failed_action') return 'no-action';
      const action = events.slice(0, index).reverse().find(item => item.kind === 'action');
      return action?.name === 'return_result' && Array.isArray(action.diagnostics) && action.diagnostics.includes('type-mismatch') ?
        'type-mismatch' : 'repeated-failed-action';
    }
    if (event.kind === 'action' && event.name === 'return_result' && event.outcome === 'blocked')
      return (event.arguments as { status?: unknown } | undefined)?.status === 'blocked' ? 'blocked' : 'failed';
  }
  return 'incomplete';
}

/**
 * A natlang call that ended without a result. Every failure of a call surfaces as one, naming the call (`callId`, its
 * record); `reason` classifies it, and a failure that is not the model's outcome keeps the original error as `cause`.
 */
export class NatlangCallError extends Error {
  readonly reason: NatlangFailureReason;
  constructor(readonly definition: string, readonly outcome: string, readonly detail: string,
    readonly callId: string, readonly trace: Record<string, unknown>[], reason?: NatlangFailureReason, options?: { cause?: unknown }) {
    super(`${definition}: ${outcome}: ${detail}`, options);
    this.name = 'NatlangCallError';
    this.reason = reason ?? callFailureReason(trace);
  }
}

/** A call that ended because its result did not satisfy a refined type (`Is<T, P>`): the code is the one in `detail`. */
export class RefinementCallError extends NatlangCallError {
  constructor(readonly code: Exclude<RefinementCode, 'refinement-predicate-invalid'>, definition: string, outcome: string, detail: string,
    callId: string, trace: Record<string, unknown>[]) {
    super(definition, outcome, detail, callId, trace, 'refinement');
    this.name = 'RefinementCallError';
  }
}

/** Whether `error` is a call failure the model's work decided (not a cancellation or an error from outside the call). */
export function isModelOutcomeFailure(error: unknown): error is NatlangCallError {
  return error instanceof NatlangCallError && error.reason !== 'error' && error.reason !== 'cancelled';
}

/**
 * The parameter and result types of a definition when any of them is (or names) a refinement; undefined otherwise, which
 * is nearly always, so ordinary calls pay one regular-expression test. Unparseable types are left to the usual errors.
 */
function refinedSignature(definition: CallableDefinition): { env: TypeEnv; params: Type[]; returns: Type; refinedReturns: boolean } | undefined {
  const texts = [definition.returns, ...definition.params.map(parameter => parameter.type), ...Object.values(definition.types)];
  if (!texts.some(text => /\bIs\s*</.test(text))) return undefined;
  try {
    const env = new TypeEnv(parseAliases(definition.types));
    const params = definition.params.map(parameter => parseTypeCached(parameter.type)), returns = parseTypeCached(definition.returns);
    if (![...params, returns].some(type => containsRefinement(type, env))) return undefined;
    return { env, params, returns, refinedReturns: containsRefinement(returns, env) };
  } catch { return undefined; }
}

/**
 * The task's services with the declared refined results (`refinements.services`) checked: a service result is judged like
 * an nl return, and a failure throws to whoever called the service.
 */
function checkedServices(task: Frame['task'], frame: Frame, services: Readonly<Record<string, object>>, model: ReturnType<Frame['task']['model']>, callId: string,
  emit: (kind: string, data: Record<string, unknown>) => void, signal?: AbortSignal): Readonly<Record<string, object>> {
  const declared = task.runtime.options.refinements?.services;
  if (!declared || !Object.keys(declared).length) return services;
  const env = new TypeEnv();
  const types: Record<string, Type> = {};
  for (const [name, text] of Object.entries(declared)) {
    try { types[name] = parseTypeCached(text); } catch (error) { throw new TypeError(`refinements.services.${name}: ${(error as Error).message}`); }
  }
  const checker = task.refinementChecker();
  const registry = scopedUntrusted(task);
  return checkServiceResults(services as Record<string, unknown>, types, async (value, type, label) => {
    // Outside text enters here: its source is the service method, and the renderer shows it as data from then on.
    if (containsUntrusted(type, env)) registry.markTyped(value, type, env, label);
    if (!containsRefinement(type, env)) return;
    const context = resolveBoundFrame(frame);
    const currentId = context.parentCallId ?? callId;
    const trace = traceFor(currentId);
    const judges = task.refinementJudges(model, context);
    const failures = await checker.checkValue(value, type, env, { phase: 'service', ...judges, callId: currentId,
      signal: context.signal ?? signal, emit: trace ? (kind, data) => trace.emit(kind, data) : emit,
      trace }, label);
    if (failures.length) throw failureError(failures[0]!);
  }) as Readonly<Record<string, object>>;
}

/** Convert an interpreter value into an ordinary JavaScript value for host code. */
export function toHost(value: Value): unknown {
  if (value === MISSING) return undefined;
  if (value === null || typeof value !== 'object') return value;
  if (isLive(value) || value instanceof Folder || value instanceof FolderHandle || value instanceof FileHandle)
    return value;
  if (Array.isArray(value)) return value.map(toHost);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toHost(item as Value)]));
}

/** The pending lambda node for one invocation of `definition` with positional inputs (not yet run). */
export function definitionNode(definition: CallableDefinition, inputs: unknown[], options: InvokeOptions = {}): LambdaNode {
  const type = `(${definition.params.map(parameter => `${parameter.name}${parameter.optional ? '?' : ''}: ${parameter.type}`).join(', ')}) => ${definition.returns}`;
  const node = buildPending({ $lambda: { type, instructions: options.instructions ?? definition.body,
    types: definition.types, function: definition.name,
    ...(definition.subtype !== 'function' ? { subtype: definition.subtype } : {}) } }) as LambdaNode;
  // A recursive definition calls itself by its name; a companion item of that name keeps it.
  node.codebase = definition.self && !Object.hasOwn(definition.codebase, definition.name) ?
    { ...definition.codebase, [definition.name]: definition.self } : definition.codebase;
  node.hostClasses = options.classes;
  if (definition.readout) node.readout = definition.readout;
  if (definition.withhold?.length) node.withheldTools = [...definition.withhold];
  if (definition.writes) node.writes = definition.writes;
  if (definition.budget) node.budget = { ...definition.budget };
  if ((definition.protect?.length || definition.ensures?.length) && definition.source)
    node.protectedSources = [...protectedSources(definition.source, definition.protect),
      ...protectedSources(definition.source, checkItems(definition.ensures, definition.params.map(parameter => parameter.name), definition.codebase))];
  const env = new TypeEnv(node.types);
  env.classes = options.classes;
  env.dialects = options.dialects;
  if (node.type.kind === 'lambda') node.type.params.fields.forEach((field, index) => {
    if (inputs[index] !== undefined) node.args[field.name] = coerce(inputs[index], field.type, env,
      `${definition.name}/${field.name}`, { preserveRecordExtras: true });
  });
  if (options.captures && Object.keys(options.captures).length) node.captures = options.captures;
  return node;
}

/**
 * The `ensures:` check of one call of `definition` on `inputs` (runtime/contracts.ts). Every candidate is checked:
 * crisp checks run in `frame` (the call's own), judged predicates on the judges of `judgeFrame` (its caller's). The
 * kernel binds it to every call it runs; a host that prepares a root node itself (the collector) binds it to the root.
 */
export function ensuresGate(definition: CallableDefinition, inputs: unknown[], frame: Frame, judgeFrame: Frame,
  model: Parameters<Frame["task"]["refinementJudges"]>[0], callId: string, trace: { emit(kind: string, data: Record<string, unknown>): unknown }): NonNullable<LambdaNode['ensures']> {
  const task = frame.task;
  const input = { frame, owner: definition, inputs, checker: task.refinementChecker(), judges: task.refinementJudges(model, judgeFrame),
    callId, signal: frame.signal ?? task.signal, trace: trace as never, untrusted: scopedUntrusted(task),
    emit: (kind: string, data: Record<string, unknown>) => { trace.emit(kind, data); } };
  // The refinement checker owns complete-evidence verdict caching. A lossy whole-result memo could bypass it.
  return value => checkEnsures(input, toHost(value));
}

/**
 * Bind a context's skills to a call (S2 §2.2): the opening lists them, `read_code("skills.<name>")` discloses them, and
 * their declared scope bindings join the call's scope. A binding whose name is taken (a parameter, a capture) or that
 * fails its type is left out; invalid skills are left out by the loader.
 */
async function bindContextSkills(node: LambdaNode, files: Readonly<Record<string, string | Uint8Array>>): Promise<void> {
  const loaded = await loadSkills(memorySkillSource(files));
  const { set } = loaded;
  if (!set.size && !loaded.diagnostics.length) return;
  const reserved = [...(node.type.kind === 'lambda' ? node.type.params.fields.map(field => field.name) : []), ...Object.keys(node.captures ?? {})];
  const resolved = await scopeBindings(set, { env: new TypeEnv(node.types), reserved });
  const bindings = resolved.bindings;
  const documents: Record<string, string> = {};
  for (const skill of set.list()) for (const target of [`skills.${skill.name}`, ...skill.files.map(file => `skills.${skill.name}/${file}`)]) {
    const document = await readSkillDocument(set, target).catch(() => undefined);
    if (document?.kind === 'text') documents[target] = document.text;
  }
  node.skills = { listing: renderSkillListing(set, [...loaded.diagnostics, ...resolved.diagnostics]), documents,
    files: Object.fromEntries(Object.entries(files).map(([path, content]) =>
      [path, typeof content === 'string' ? content : Uint8Array.from(content)])),
    declarations: renderScopeDeclarations(bindings), inventory: set.list().map(skill => ({ name: skill.name, revision: skill.revision })) };
  if (bindings.length) node.captures = { ...node.captures, ...Object.fromEntries(bindings.map(binding => [binding.name,
    { name: binding.name, type: binding.typeText, mutable: false, get: () => binding.value, skill: binding.skill }])) };
}

/** Prepare the same context-bound node for public calls and direct host execution. */
export async function prepareDefinitionNode(definition: CallableDefinition, inputs: unknown[], options: InvokeOptions = {}): Promise<LambdaNode> {
  const node = definitionNode(definition, inputs, options);
  if (options.skillFiles && Object.keys(options.skillFiles).length) await bindContextSkills(node, options.skillFiles);
  return node;
}

/** Why an ad hoc nl call that asks its enclosing call's own question on the same inputs is not run (native/runtime.ts
 * recognizes it to add what to do instead). */
export const SAME_QUESTION_REFUSAL = 'not run: it has the same instructions and inputs as the call that made it, so it would only ' +
  'hand that question back; that call answers it itself';

/**
 * Replace a lambda node's body and/or disclosed skill documents with their tuned soft-state sentinels when the
 * runtime text hashes to the exact `textSha256` each state was primed from. Returns the names of any targets kept as
 * text because their text differed from the primed text.
 */
export function applySoftStates(
  node: LambdaNode,
  soft: NonNullable<ResolvedWeightStack['soft']>,
  instructions?: string,
): string[] {
  const text = instructions ?? node.body.replace(/^\n+|\n+$/g, '');
  const kept: string[] = [];
  if (soft.instructions && hexDigest(text) === soft.instructions.textSha256) node.body = nativeStateSentinel(soft.instructions.state);
  else if (soft.instructions) kept.push('instructions');
  for (const [target, use] of Object.entries(soft.skills)) {
    if (node.skills?.documents[target] !== undefined && hexDigest(node.skills.documents[target]!) === use.textSha256)
      node.skills.documents[target] = nativeStateSentinel(use.state);
    else kept.push(target);
  }
  return kept;
}

/**
 * Run one natlang definition in the given frame and return its checked value. Model code can start a call and never
 * await it (an eval that fails first, a promise left in a variable): its failure is then no one's to handle, and it must
 * not end the host process as an unhandled rejection. Whoever awaits the call still gets the failure.
 */
export function invokeDefinition(frame: Frame, definition: CallableDefinition, positional: unknown[],
  options: InvokeOptions = {}): Promise<unknown> {
  if (definition.declaredParameters && !definition.openParameters)
    positional = positional.slice(0, definition.params.length);
  // `fn.on({ model })` names the model of this one call, as `model:` frontmatter names the model of every call.
  if (frame.model !== undefined) definition = { ...definition, model: frame.model };
  // Each call can be stopped on its own (its eval failed, or finished without awaiting it) and stops with its caller.
  const abort = new AbortController();
  const signal = AbortSignal.any([frame.signal ?? frame.task.signal, abort.signal]);
  const call = runDefinition({ ...frame, signal, abort }, definition, positional, options);
  call.catch(() => {});
  return frame.task.track(call, frame.parentCallId);
}

async function runDefinition(frame: Frame, definition: CallableDefinition, positional: unknown[],
  options: InvokeOptions): Promise<unknown> {
  // Folder transactions can be acquired by the caller before invokeDefinition (for example,
  // eval's delegate and folder.apply). Most validation happens before the runtime try/catch
  // below, so keep ownership here as well and release every supplied/acquired lease on any
  // preflight or setup error.
  const transactions = new Set<FolderTransaction>();
  if (options.folder) transactions.add(options.folder.transaction);
  // A generic result runs at the representation its call site chose; a plain call runs the crisp instance.
  if (!definition.representation && (definition.generic || options.at)) {
    try { definition = instantiateDefinition(frame, definition, options.at ?? { representation: CRISP }); }
    catch (error) { if (options.folder?.transaction.open) options.folder.transaction.abort(); throw error; }
  }
  const tiered = tieredCall(frame, definition, positional, options);
  if (tiered) return tiered;
  try {
    return await runDefinitionBody(frame, definition, positional, options, transactions);
  } catch (error) {
    for (const transaction of transactions) if (transaction.open) transaction.abort();
    throw error;
  }
}

/** The tiered engine (calls/tiers.ts) serves a configured function: one attempt per tier through this same dispatch. */
function tieredCall(frame: Frame, definition: CallableDefinition, positional: unknown[], options: InvokeOptions): Promise<unknown> | undefined {
  const task = frame.task, engine = task.runtime.options.tiers;
  if (!engine || options.tierAttempt || options.folder || options.manifest?.internal || task.auditOf || definition.subtype !== 'function') return;
  const settings = engine.settingsFor(definition.name);
  if (!settings) return;
  const args = Object.fromEntries(definition.params.map((parameter, index) => [parameter.name, positional[index]]).filter(([, value]) => value !== undefined));
  let recorded = 0;
  const store = task.runtime.callStore();
  // A failed call aborts its frame's controller (runDefinitionBody), which is the caller's: each attempt gets its own,
  // following the caller's, so a deoptimized attempt stops only what it started and the next tier can still run.
  const parent = frame.signal ?? task.signal;
  const attempt = async (plan: TierAttempt) => {
    const controller = new AbortController(), follow = () => controller.abort(parent.reason);
    if (parent.aborted) follow(); else parent.addEventListener('abort', follow, { once: true });
    try { return await runDefinition({ ...frame, signal: controller.signal, abort: controller },
      plan.model ? { ...definition, model: plan.model } : definition, positional, { ...options, tierAttempt: plan }); }
    finally { parent.removeEventListener('abort', follow); }
  };
  return runTiered(engine, settings, { name: definition.name, args, store,
    ...(store ? { specialized: () => specializerOutput(store, definitionKey({ ...definition, body: options.instructions ?? definition.body }),
      interfaceHash(definition.codebase)) } : {}),
    hasModel: name => !!task.runtime.options.models?.[name],
    run: attempt,
    emit: events => {
      const id = `${task.id}/tiers-${definition.name}-${++recorded}`;
      task.record({ callId: id, parentCallId: frame.parentCallId ?? null, taskId: task.id, definitionId: `tiers:${definition.name}`,
        name: `tiers ${definition.name}`, outcome: 'done', detail: '', events: events.map(event => ({ call_id: null, ...event })) } as never);
    } }).catch(error => {
    // The ladder failed as a whole: as for any failed call, the calls its caller started stop too.
    frame.abort?.abort(new Error(`${definition.name} ended without a result`));
    throw error;
  });
}

/** Comparable key of a call's inputs; values without a JSON form compare by identity. */
const inputIdentities = new WeakMap<object, number>();
let nextInputIdentity = 0;
function inputsKey(inputs: readonly unknown[]): string {
  return JSON.stringify(inputs, (_key, value) => {
    if (typeof value === 'function' || (value !== null && typeof value === 'object' && !Array.isArray(value)
        && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
      if (!inputIdentities.has(value)) inputIdentities.set(value, nextInputIdentity++);
      return `<object ${inputIdentities.get(value)}>`;
    }
    return typeof value === 'bigint' ? `${value}n` : value;
  }) ?? '';
}

async function runDefinitionBody(frame: Frame, definition: CallableDefinition, positional: unknown[],
  options: InvokeOptions, transactions: Set<FolderTransaction>): Promise<unknown> {
  const task = frame.task;
  task.checkOpen();
  const view = task.programView;
  const replacement = view.value(definition.id, definition.programId);
  const descriptor = (!definition.programId || definition.programId === view.program?.id) ? view.component(definition.id) : undefined;
  if (view.binding && descriptor?.origin === 'named' && descriptor.source && !view.patched(descriptor.source.path)) {
    const original = view.program!.sources[descriptor.source.path]!;
    if (definition.revision !== hexDigest(original).slice(0, 16)) throw new Error('callable revision differs from adaptation build: ' + definition.name);
  }
  const patched = (!definition.programId || definition.programId === view.program?.id) && definition.source?.endsWith('.nl') && view.patched(definition.source);
  if (patched) {
    // Existing callable references resolve the committed task revision at invocation.
    const record = view.record({ kind: 'natlang', id: definition.id, source: definition.source!, name: definition.name,
      instructions: definition.body, text: '', revision: definition.revision ?? '', args: {}, returns: definition.returns,
      types: definition.types, subtype: definition.subtype, description: '', codebase: {} } as import('./loader.js').NatlangRecord);
    // An instantiated generic result keeps the instance its call site chose.
    definition = { ...definition, body: record.instructions, revision: record.revision,
      params: Object.entries(record.args).map(([name, type]) => ({ name: name.replace(/\?$/, ''), type, optional: name.endsWith('?') })),
      returns: definition.representation ? definition.returns : record.returns, types: record.types, codebase: record.codebase,
      withhold: record.withhold, protect: record.protect, budget: record.budget, recursive: record.recursive, measure: record.measure,
      ensures: record.ensures, writes: record.writes, self: record.recursive || record.measure ? record : undefined };
  } else if (replacement?.kind === 'lambda.instructions' && options.instructions === undefined)
    definition = { ...definition, body: replacement.template.segments[0]! };
  // Capture this call's source revision; later edits affect future calls only.
  definition = { ...definition, codebase: view.tree(definition.codebase as Record<string, import('./loader.js').ItemRecord>) };
  const owner = definition.programId ?? (descriptor ? view.program?.id : frame.programOwner);
  const eligibleGuidance = !!owner && (owner === view.program?.id || !!view.program?.guidanceScope.importedPrograms.includes(owner));
  // The callee's own lexical weight stack replaces the caller's (plans/HIERARCHICAL_LORA_TUNING.md §6).
  const weights = weightBindingFor(task.weights, owner)?.resolve(definition.id, descriptor?.key, definition.contextId ?? null);
  let adaptationProvenance: Record<string, unknown> | undefined = view.program || weights ? { ...(view.program ? view.provenance(definition.id, owner) : {}),
    ...(weights ? { weights: { release: weights.release, binding: weights.binding, status: weights.status, identity: weights.identity,
      requested: weights.requested, effective: weights.effective, skipped: weights.skipped, ...(weights.reason ? { reason: weights.reason } : {}) } } : {}),
    effectiveInstructionHash: hexDigest(options.instructions ?? definition.body), originalInstructionHash: descriptor?.baselineHash ?? null,
    guidanceComponent: eligibleGuidance ? view.program?.components.find(component => component.kind === 'program.guidance')?.key ?? null : null,
    ...(view.program ? { guidanceApplied: eligibleGuidance, evaluation: task.runtime.options.evaluation ?? null } : {}) } : undefined;
  const adHoc = !!(options.manifest?.inline || options.manifest?.delegate) && options.manifest?.adHoc !== false;
  const fileRoot = !adHoc && definition.source?.endsWith('.nl');
  const adHocDepth = fileRoot ? 0 : (frame.adHocDepth ?? 0) + (adHoc ? 1 : 0);
  if (adHocDepth > MAX_AD_HOC_NL_DEPTH)
    throw new NatlangCallError(definition.name, 'quiesced',
      `ad hoc nl calls are limited to ${MAX_AD_HOC_NL_DEPTH} nested layers; solve this part here or call an existing named function`, '', [], 'refused');
  // An ad hoc nl call inside an ad hoc call with the same instructions hands the same question down again: the
  // enclosing call already has that responsibility (LFM3-1.7B on the dev packet copied a prompt example into nested
  // calls until the case budget ran out, plans/neuralese/LFM3_HARNESS_ERGONOMICS_20261028.md).
  // The same instructions on different inputs (recursion on a smaller argument) are a new question.
  const question = adHoc ? (options.instructions ?? definition.body).replace(/\s+/g, ' ').trim().toLowerCase() + '\u0000' + inputsKey(positional) : '';
  if (question && !fileRoot && (frame.adHocQuestions ?? []).includes(question))
    throw new NatlangCallError(definition.name, 'quiesced', SAME_QUESTION_REFUSAL, '', [], 'refused');
  const adHocQuestions = fileRoot ? [] : question ? [...(frame.adHocQuestions ?? []), question] : frame.adHocQuestions;
  // Definitions from separate programs may share the same relative source ID.
  // Ownership scopes recursion without changing persisted component identities.
  // A definition bound to another context is another function: calls go down the context graph, so the same
  // definition rebound elsewhere may legitimately run below itself. The guard remains the runtime backstop for host
  // callbacks, where the structural rule cannot see the chain.
  const baseIdentity = definition.programId ? JSON.stringify([definition.programId, definition.id]) : definition.id;
  const callIdentity = definition.contextId ? `${baseIdentity}#${definition.contextId}` : baseIdentity;
  // A definition that declares its recursion (`recursive: structural`, `measure:`) may run below itself on a smaller
  // argument, or where its measure falls: the guard TypeScript functions use (runtime/context.ts `descend`).
  const declared = !!(definition.recursive || definition.measure);
  let same: ActiveCall | undefined;
  for (let entry = frame.nlActive; entry; entry = entry.parent) if (entry.id === callIdentity) { same = entry; break; }
  let measure: number | undefined, descent: Descent[] | undefined;
  if (definition.measure) {
    const value = await measureOf(frame, definition, positional);
    if (typeof value === 'string') throw new NatlangRecursionError(definition.id, frame.chain, definition.name, value);
    measure = value;
  }
  if (frame.chain.includes(callIdentity)) {
    const name = definition.name;
    if (!declared || !same) throw new NatlangRecursionError(definition.id, frame.chain, name, `\`${name}\` called itself, and its ` +
      'frontmatter does not declare recursion; declare `recursive: structural` to allow descent on part of an argument, or solve this part in the call itself.');
    if (measure !== undefined) {
      if (!(measure < same.measure!)) throw new NatlangRecursionError(definition.id, frame.chain, name, `\`${name}\` called itself with ` +
        `measure ${measure}, which is not smaller than ${same.measure} in the call it runs below; recurse only where ${JSON.stringify(definition.measure)} falls.`);
    } else {
      descent = descend(same, positional);
      if (!descent.length) throw new NatlangRecursionError(definition.id, frame.chain, name, noSmallerArgument(name));
    }
  }
  const nlActive: ActiveCall | undefined = declared ? { id: callIdentity, args: positional, parent: frame.nlActive, same, descent,
    ...(measure !== undefined ? { measure } : {}) } : frame.nlActive;
  const limits = task.runtime.options.limits ?? {};
  if (limits.maxDepth !== undefined && frame.chain.length >= limits.maxDepth)
    throw new NatlangCallError(definition.name, 'quiesced', `natlang calls nested deeper than ${limits.maxDepth}`, '', [], 'refused');
  let inputs = positional;
  let folder = options.folder;
  const extraTransactions: FolderTransaction[] = [];
  if (definition.subtype === 'directory-reducer') {
    const inheritedReplacements = frame.scopedHandleReplacements ?? new Map<ScopedHandle, ScopedHandle>();
    inputs = inputs.map(input => rebaseScopedHandles(input, inheritedReplacements));
    const inheritedCaptures = rebaseCaptureCells(options.captures, inheritedReplacements);
    options = { ...options, captures: inheritedCaptures };
    const handle = inputs[0];
    if (!folder) {
      if (!(handle instanceof Folder) && !(handle instanceof FolderHandle))
        throw new TypeError(`${definition.name} is a directory reducer; pass a Folder as its first argument or use folder.apply(...)`);
      folder = { transaction: await handle.beginTransaction(true), mode: 'direct' };
      transactions.add(folder.transaction);
    }
    if (handle instanceof Folder || handle instanceof FolderHandle) {
      inputs = inputs.slice(1);
      const replacements = new Map<ScopedHandle, ScopedHandle>([[handle, folder.transaction.folder.root()]]);
      inputs = inputs.map(input => rebaseScopedHandles(input, replacements));
      const combined = new Map<ScopedHandle, ScopedHandle>();
      for (const [ancestor, parent] of inheritedReplacements)
        combined.set(ancestor, rebaseScopedHandles(parent, replacements) as ScopedHandle);
      for (const [source, target] of replacements) combined.set(source, target);
      options = { ...options, captures: rebaseCaptureCells(inheritedCaptures, replacements) };
      frame = { ...frame, scopedHandleReplacements: combined };
    }
  } else {
    // A handle is a capability, not a reference to its caller's whole backing folder.
    // Give the child its own copy and merge its changes only when it completes.
    const inheritedReplacements = frame.scopedHandleReplacements ?? new Map<ScopedHandle, ScopedHandle>();
    inputs = inputs.map(input => rebaseScopedHandles(input, inheritedReplacements));
    const inheritedCaptures = rebaseCaptureCells(options.captures, inheritedReplacements);
    const capturedValues = Object.values(inheritedCaptures ?? {}).map(cell => cell.get());
    const handles = [...new Set([...inputs, ...capturedValues].flatMap(input => scopedHandles(input)))];
    if (handles.length) {
      const roots = handles.map(value => ({ value, backing: value instanceof Folder ? value :
        (value as FolderHandle | FileHandle).folder, path: value instanceof Folder ? '' :
        (value as FolderHandle | FileHandle).path }));
      for (let left = 0; left < roots.length; left++) for (let right = left + 1; right < roots.length; right++) {
        const a = roots[left]!, b = roots[right]!;
        if (a.backing === b.backing && a.backing.access !== 'read' &&
          (!a.path || !b.path || a.path === b.path || a.path.startsWith(`${b.path}/`) || b.path.startsWith(`${a.path}/`)))
          throw new TypeError('overlapping writable handles in one child call; pass disjoint roots');
      }
      const replacements = new Map<ScopedHandle, ScopedHandle>();
      try {
        for (const { value } of roots) {
          const transaction = value instanceof FileHandle ? await value.folder.beginFileTransaction(value.path) :
            await (value as Folder | FolderHandle).beginTransaction(true);
          transactions.add(transaction);
          if (!folder) folder = { transaction, mode: 'apply' };
          else extraTransactions.push(transaction);
          replacements.set(value, value instanceof FileHandle ? transaction.folder.file(value.name) : transaction.folder.root());
        }
        inputs = inputs.map(input => rebaseScopedHandles(input, replacements));
        const combined = new Map<ScopedHandle, ScopedHandle>();
        for (const [ancestor, parent] of inheritedReplacements)
          combined.set(ancestor, rebaseScopedHandles(parent, replacements) as ScopedHandle);
        for (const [handle, replacement] of replacements) combined.set(handle, replacement);
        options = { ...options, captures: rebaseCaptureCells(inheritedCaptures, replacements) };
        frame = { ...frame, scopedHandleReplacements: combined };
      } catch (error) {
        if (folder?.transaction.open) folder.transaction.abort();
        for (const transaction of extraTransactions) if (transaction.open) transaction.abort();
        throw error;
      }
    }
  }
  // An open inline function takes whatever each call passes, typed from its values (a splat).
  if (definition.openParameters) definition = { ...definition, params: inputs.map((input, index) =>
    ({ name: index ? `input${index + 1}` : 'input', type: inferValueType(input) })) };
  // An inline function called with more values than its signature names takes the rest too, as open parameters
  // (input2, …): the values are what it was asked about. Too few values cannot be made up, and stay an error.
  if (definition.name.startsWith('nl@') && inputs.length > definition.params.length) {
    const taken = new Set(definition.params.map(parameter => parameter.name));
    const extra = inputs.slice(definition.params.length).map((input, offset) => {
      let index = definition.params.length + offset, name = index ? `input${index + 1}` : 'input';
      while (taken.has(name)) name = `input${++index + 1}`;
      taken.add(name);
      return { name, type: inferValueType(input) };
    });
    definition = { ...definition, params: [...definition.params, ...extra] };
  }
  const required = definition.params.filter(parameter => !parameter.optional).length;
  if (inputs.length < required || inputs.length > definition.params.length) {
    if (folder?.transaction.open) folder.transaction.abort();
    for (const transaction of extraTransactions) if (transaction.open) transaction.abort();
    // The parameter list teaches the call's shape: a bare count left executors guessing at the missing values.
    const parameters = definition.params.map(parameter => `${parameter.name}${parameter.optional ? '?' : ''}: ${parameter.type}`).join(', ');
    throw new TypeError(`${definition.name} expects ${required === definition.params.length ? required :
      `${required} to ${definition.params.length}`} arguments (${parameters}), got ${inputs.length}`);
  }
  // Fused hand-offs (runtime/fusion.ts): a planned edge retypes this call's result or one parameter to Neuralese<T>.
  const fusion = engageFusion(frame, definition, inputs, (callFrame, fused, args) => invokeDefinition(callFrame, fused, args, options));
  if (fusion) definition = fusion.definition;
  const signature = refinedSignature(definition);
  // An argument into a refined parameter is checked at the caller; a failure leaves the callee unstarted.
  if (signature?.params.some(type => containsRefinement(type, signature.env))) {
    try {
      const checker = task.refinementChecker();
      const judges = task.refinementJudges(task.model(definition.model), frame);
      const failures = (await Promise.all(signature.params.map((type, index) => inputs[index] === undefined ? [] :
        checker.checkValue(inputs[index], type, signature.env, { phase: 'argument', ...judges, callId: frame.parentCallId ?? null, signal: frame.signal ?? task.signal,
          trace: frame.parentCallId ? traceFor(frame.parentCallId) : undefined, emit: (kind, data) => traceFor(frame.parentCallId)?.emit(kind, { ...data, callee: definition.name }) },
          definition.params[index]!.name)))).flat();
      if (failures.length) throw failureError(failures[0]!);
    } catch (error) {
      if (folder?.transaction.open) folder.transaction.abort();
      for (const transaction of extraTransactions) if (transaction.open) transaction.abort();
      throw error;
    }
  }
  const callId = task.nextCallId();
  const nativeEffects = new NativeEffectOwner(task.runtime.options.settleNativeEffects !== false);
  task.beginInvocation(callId);
  try {
  task.registerGraphCall(callId, frame.parentCallId);
  const siblingOrdinal=task.reserveExecutionSiblingOrdinal(frame.parentCallId,definition.id);
  const parentOccurrenceEvent=frame.parentCallId?traceFor(frame.parentCallId)?.events.find(event=>event.kind==='invocation'&&
    event.phase==='start'&&event.call_id===frame.parentCallId):undefined;
  const parentOccurrence=parentOccurrenceEvent?.native_occurrence;
  // A file-backed call owns the files from its own companion folder. Inline calls inherit their
  // caller's bound skill set unless one is explicitly supplied for that inline definition.
  const invocationSkillFiles = options.manifest?.inline ? (options.skillFiles ?? frame.skillFiles) : options.skillFiles;
  const componentKey = descriptor?.key ?? (typeof adaptationProvenance?.component === 'string' ? adaptationProvenance.component : undefined);
  const childFrame: Frame = { nativeEffects, task, chain: [...frame.chain, callIdentity], serviceChain: [...(frame.serviceChain ?? frame.chain), definition.id], parentCallId: callId, ...(componentKey ? { componentKey } : {}), adHocDepth, adHocQuestions, programOwner: owner,
    ...(nlActive ? { nlActive } : {}),
    typeAliases: definition.types,
    ...(frame.services ? { services: frame.services } : {}),
    signal: frame.signal, abort: frame.abort,
    ...(invocationSkillFiles ? { skillFiles: invocationSkillFiles } : {}),
    ...(weights ? { weights } : {}), invocationTexts: {},
    ...(frame.scopedHandleReplacements ? { scopedHandleReplacements: frame.scopedHandleReplacements } : {}),
    ...(options.manifest?.inline ? { inline: true } : {}),
    ...(frame.guidancePolicy ? { guidancePolicy: frame.guidancePolicy } : {}) };
  const executor = task.model(definition.model);
  // An explicitly named actor (including escalation) keeps its own scoring identity.
  const configuredDecision = definition.model ? undefined : task.runtime.options.decisionModel;
  const explicitDecision = definition.readout === 'decision' || definition.readout === 'instant';
  const decisionMode = executor?.decisionReadout ?? (configuredDecision && typeof configuredDecision !== 'function' &&
    'driver' in configuredDecision ? configuredDecision.decisionReadout : undefined);
  let implicitDecision = false;
  if (!explicitDecision && decisionMode === 'finite-returns' && definition.subtype === 'function' && !folder &&
      !Object.keys(definition.codebase).length && pureDecisionValues([...inputs, ...Object.values(options.captures ?? {}).map(cell => cell.get())])) {
    const env = signature?.env ?? new TypeEnv(parseAliases(definition.types, false));
    const domain = decisionDomain(signature?.returns ?? parseTypeCached(definition.returns), env);
    implicitDecision = !!domain && domain.size > 0;
  }
  const separateDecision = !!configuredDecision && (explicitDecision || implicitDecision);
  const model = separateDecision ? task.decisionModel() : executor;
  if (separateDecision && implicitDecision) definition = { ...definition, readout: 'decision' };
  // Native adapters and stored guidance are bound to their executor checkpoint. Never send or strip them on rerouting.
  if (separateDecision && (weights?.effective.length || task.nativeProgramGuidance))
    throw new NeuraleseUnsupportedError('the separate decision model cannot inherit native weights or stored guidance from the executor; configure compatible decision inputs explicitly');
  const decisionNative = separateDecision ? await model?.driver.neuraleseRuntime?.() : undefined;
  const store = task.runtime.callStore();
  const capture = store ? openCapture(store, task, frame, callId, definition, options, inputs, folder, model) : undefined;
  if(capture)task.markInvocationRecorded(callId);
  let handoff: string | undefined;
  let shadows: LoadedCase[] = [];
  const attempt = options.tierAttempt;
  if (capture && attempt) attempt.capture = capture;
  const mode = capture && !options.manifest?.internal && !task.auditOf && attempt?.compiled !== false ? task.specializationMode() : 'off';
  // A tier's own crisp case (calls/tiers.ts) was admitted by the tier's guard; it runs whatever the specialization mode.
  if (capture && attempt?.cases?.[0]) {
    const crisp = await runCrispCase({ task, frame, childFrame, callId, definition, options, inputs, folder, extraTransactions,
      capture, store: store!, item: attempt.cases[0], siblingOrdinal });
    if (crisp.served) return crisp.value;
    handoff = crisp.note;
  }
  if (capture && mode !== 'off') {
    const compilation = task.runtime.compilations()?.get(capture.base.definition.key, capture.base.definition.interface,
      definition.codebase, definition.types);
    if (compilation) {
      const available = frame.services ?? task.services;
      const admitted = admit(compilation, caseArguments(capture, folder), mode, name => Object.hasOwn(available, name) && !!available[name]);
      shadows = admitted.shadows;
      if (admitted.active) {
        const crisp = await runCrispCase({ task, frame, childFrame, callId, definition, options, inputs, folder, extraTransactions,
          capture, store: store!, item: admitted.active, siblingOrdinal });
        if (crisp.served) return crisp.value;
        handoff = crisp.note;
      }
    }
  }
  // A strict tier attempt serves from crisp cases only: with none, the engine goes on to the next tier and no model runs.
  if (attempt?.strict && !handoff) { capture?.discard(); task.discardGraphCall(callId, frame.parentCallId); throw new Deopt(attempt.declined ?? 'no crisp case of this tier served the call'); }
  // Compiler adapters, native states, calibration and JIT feedback belong to the executor identity.
  const compilerOpts = separateDecision ? undefined : task.runtime.options.compiler;
  // Project-local verified crisp fast paths (`.natlang/compiled/crisp/`): run before any model turn, falling through on miss/error.
  const promotedCrisp = !options.manifest?.internal && !task.auditOf && !folder && attempt?.compiled !== false
    && task.runtime.options.specialization !== 'off'
    ? lookupCrispFastPath(task.runtime.options.compiler?.crispFastPaths, definition, task.runtime.options.programRoot)
    : undefined;
  if (promotedCrisp) {
    const crispHit = await runPromotedCrispFastPath({ task, frame, childFrame, callId, definition, options, inputs, capture, fastPath: promotedCrisp, siblingOrdinal });
    if (crispHit.served) return crispHit.value;
  }
  const environment = task.environment();
  let runtime: NativeRuntime | undefined;
  const lexicalServices = unrecordedServices(frame.services ?? task.services);
  const observeEffect = ({ exact, ...event }: import('../native/effects.js').EffectEvent) => {
    const captured = { ...event, exact, ...(event.phase === 'requested' ? { graph_order: task.nextGraphEffectOrder() } : {}) };
    if(event.phase === 'requested') runtime?.trace.emit('effect', { call_id: callId, capability: `${event.service}.${event.method}`, ...event });
    else graphNode(runtime?.trace, 'effect', { call_id: callId, capability: `${event.service}.${event.method}`, ...event },[{ node: invocationNodeId(callId), port: 'caller' }]);
    return capture?.effect(captured,'agent');
  };
  task.setInvocationEffectObserver(callId, observeEffect);
  const services = recordingServices(checkedServices(task, childFrame, lexicalServices, model, callId, (kind, data) => { runtime?.trace.emit(kind, data); }, frame.signal ?? task.signal) as Record<string, object>, observeEffect, lexicalServices, {task,callId});
  // Optional project-local Layer-1 Experience KB: inject only site-matched lessons without prompt bloat.
  let kbAddendum: string | undefined;
  let kbEventPayload: { retrieved_ids: string[]; applied_ids: string[] } | undefined;
  if (compilerOpts?.experienceKb && !options.manifest?.internal && !task.auditOf) {
    try {
      const primaryInputs = inputs
        .map((v, idx) => (typeof v === 'string' ? v.slice(0, idx === 0 ? 1200 : 160) : ''))
        .filter(Boolean)
        .join(' ');
      const bodyHint = (options.instructions ?? definition.body).slice(0, 240);
      const queryText = `${definition.name} ${primaryInputs} ${bodyHint}`.trim();
      const retrieved = await compilerOpts.experienceKb.retrieve({
        siteId: definition.id,
        name: definition.name,
        ...(definition.source ? { source: definition.source } : {}),
        queryText,
        topK: 4,
      });
      if (retrieved.length) {
        const formatted = formatStageADemonstrationsWithApplied(retrieved, 2400);
        if (formatted.text) kbAddendum = formatted.text;
        kbEventPayload = {
          retrieved_ids: retrieved.map(item => item.recordId),
          applied_ids: formatted.applied.map(item => item.recordId),
        };
      }
    } catch { /* Experience KB retrieval failure never blocks a call. */ }
  }
  // A stopping predicate of iterateOn runs under its own addition to the system prompt (runtime/iterate.ts).
  const addendum = [frame.systemAddendum, attempt?.guidance, kbAddendum].filter(Boolean).join('\n\n') || undefined;
  const callNative = separateDecision ? decisionNative : task.runtime.options.neuralese;
  const nativeReader = !!(callNative?.nativeStateConsumer || callNative?.nativeStateConsumerForCall);
  // Bound stored guidance of this program replaces the view's: the call imports its function's binding, else the
  // program-wide one, else none (guidance/program.ts guidanceForCall).
  const guidanceBound = !!owner && programGuidanceProgram(task.nativeProgramGuidance) === owner;
  const selectedNativeGuidance = !eligibleGuidance ? undefined : guidanceBound ?
    guidanceForCall(task.nativeProgramGuidance, definition.name) : nativeReader ? view.nativeGuidance() : undefined;
  const resolveExplicitTextGuidance = (): AuthoredTextGuidance | undefined => {
    const raw = task.authoredProgramGuidance;
    if (!raw || nativeReader || selectedNativeGuidance) return undefined;
    if ('kind' in raw && raw.kind === 'authored-text-guidance') return raw;
    const scoped = raw as { program?: string; functions?: Record<string, string>; programId?: string };
    const fnKey = definition.source && scoped.functions && Object.hasOwn(scoped.functions, definition.source)
      ? definition.source
      : scoped.functions && Object.hasOwn(scoped.functions, definition.name) ? definition.name : undefined;
    const parts = [scoped.program?.trim(), fnKey ? scoped.functions![fnKey]?.trim() : undefined].filter((part): part is string => !!part);
    if (!parts.length) return undefined;
    return authoredTextGuidance(parts.join('\n\n'), scoped.programId ?? owner ?? 'directory-program');
  };
  const selectedAuthoredGuidance = resolveExplicitTextGuidance() ?? (eligibleGuidance && !guidanceBound && !selectedNativeGuidance && !nativeReader && view.guidance() && view.program?.id ?
    authoredTextGuidance(view.guidance(), view.program.id) : undefined);
  const handoffNames = task.runtime.options.escalation?.enabled === false ? [] : task.runtime.options.escalation?.models ?? [];
  if (new Set(handoffNames).size !== handoffNames.length) throw new Error('escalation model chain contains a cycle');
  const configuredModels = task.runtime.options.models ?? {};
  const fallbacks = handoffNames.map(name => {
    const configured = configuredModels[name];
    if (!configured) throw new Error(`escalation model ${JSON.stringify(name)} is not explicitly configured`);
    const config = typeof configured === 'function' ? { driver: configured } : configured;
    return { ...config, name, id: config.id ?? name };
  });
  if (fallbacks.some((fallback, index) => fallbacks.slice(0, index).some(previous =>
    previous.id === fallback.id || previous.driver === fallback.driver)))
    throw new Error('escalation model chain repeats an actor');
  const primaryActorId = model ? model.id ?? (model.driver as { model?: string }).model ?? (separateDecision ? 'decision-model' : executorModel(task)) ?? (model.driver.name || 'model') : undefined;  // an arrow driver's name is ''
  const currentFallback = fallbacks.findIndex(fallback => fallback.driver === model?.driver || fallback.id === primaryActorId);
  const remainingFallbacks = fallbacks.slice(currentFallback + 1).filter(fallback => fallback.driver !== model?.driver && fallback.id !== primaryActorId);
  const nativeOptions = callNative;
  const nativePort = nativeOptions?.port;
  const boundedModels = !frame.guidancePolicy && (task.modelBudget.maxRequests !== undefined || task.modelBudget.maxTokens !== undefined);
  const budgetedNeuralese = nativePort && boundedModels && !nativeOptions.teacherText ? { ...nativeOptions,
    port: { dialect: nativePort.dialect, ...(nativePort.forcedText ? { forcedText: true as const } : {}),
      write: async (...args: Parameters<typeof nativePort.write>) => {
        // In-run training guidance policy materializations are exempt from the consumer's task modelBudget.
        if (currentFrame()?.guidancePolicy) return nativePort.write(...args);
        if (!nativePort.forcedText) throw new Error('graph model budget cannot bound this Neuralese writer: it does not declare forced text');
        if (!await task.modelBudget.reserveForcedText(frame.signal ?? task.signal)) throw new Error('graph model request budget exhausted before Neuralese text writer');
        runtime?.trace.emit('model_auxiliary_request', { call_id: callId, kind: 'forced-text-writer', completion_tokens: 0 });
        return nativePort.write(...args);
      } } } : nativeOptions;
  const agent = model ? new NativeToolAgent(model.driver, {
    actor: { id: primaryActorId!,
      revision: model.revision ?? null },
    fallbacks: separateDecision ? [] : remainingFallbacks,
    ...(frame.guidancePolicy ? {} : { modelBudget: task.modelBudget }),
    systemPrompt: () => task.systemPrompt(), callAddendum: addendum,
    neuralese: budgetedNeuralese,
    programGuidance: selectedNativeGuidance,
    authoredTextGuidance: selectedAuthoredGuidance,
    maxTurns: definition.budget?.maxTurns ?? model.maxTurns, maxTokens: definition.budget?.maxTokens ?? model.maxTokens,
    turnTokens: definition.budget?.turnTokens ?? model.turnTokens, temperature: model.temperature,
    maxSeconds: model.maxSeconds, contextTokens: definition.budget?.contextTokens ?? model.contextTokens,
    maxFailureRepairs: model.maxFailureRepairs, decisionReadout: model.decisionReadout, decisionGeneration: model.decisionGeneration,
    decisionSamples: model.decisionSamples, decisionOpening: model.decisionOpening, requireScoredDecision: !!frame.readout,
    guidance: model.guidance, structuredGrammar: model.structuredGrammar, promptRendering: model.promptRendering,
    ...(task.runtime.options.hostTools?.length ? { hostTools: task.runtime.options.hostTools } : {}),
    ...(() => {
      const fromOpts = lookupSiteArtifact(compilerOpts?.compiledDecisions, definition, task.runtime.options.programRoot);
      let fromManifest: import('../adaptation/weights/manifest.js').DecisionCalibration | undefined;
      for (const binding of task.weights ?? []) {
        const hit = binding.manifest.decisionCalibration?.[definition.id]
          ?? binding.manifest.decisionCalibration?.[definition.name]
          ?? (definition.source ? binding.manifest.decisionCalibration?.[definition.source] : undefined);
        if (hit) { fromManifest = hit; break; }
      }
      const cal = separateDecision ? model.compiledDecision : fromOpts ?? fromManifest ?? model.compiledDecision;
      return cal ? { compiledDecision: cal } : {};
    })(),
    ...(compilerOpts?.branchSearch ? { branchSearch: compilerOpts.branchSearch } : {}),
    ...(compilerOpts?.hoistContracts !== undefined ? { hoistContracts: compilerOpts.hoistContracts } : {}),
    // Live events (plans/STREAMING.md §1.6): the call's model deltas, tagged with the call; nothing without a subscriber.
    ...(task.live ? { onDelta: liveDeltas(task.live, { taskId: task.id, callId, parentCallId: frame.parentCallId ?? null,
      definitionId: definition.id, name: definition.name }) } : {}),
    ...(signature?.refinedReturns || definition.ensures?.length ||
      (definition.writes && writesContainsRefinement(definition.writes, signature?.env ?? new TypeEnv(parseAliases(definition.types, false))))
      ? { refinement: { checker: task.refinementChecker(), ...task.refinementJudges(model, frame) } } : {}),
  }) : undefined;
  runtime = new NativeRuntime({ environment, hooks: kernelHooks,
    checkEvalBindings: task.runtime.options.checkEvalBindings,
      checkAwaitedFields: task.runtime.options.checkAwaitedFields,
      settleNativeEffects: task.runtime.options.settleNativeEffects,
    agent: separateDecision ? (agent ? session => agent.run(session) : undefined) : task.runtime.options.agent ?? (agent ? session => agent.run(session) : undefined),
    maxActions: limits.maxActions, maxToolCalls: limits.maxToolCalls,
    sharedEpisodeBudget: task.episodeBudget,
    sharedProducerScope: producerScopeForTrace(traceFor(frame.parentCallId)),
    seedPolicy: task.runtime.options.seed, runId: callId,
    exactHostTraceCapture: task.runtime.options.exactHostTraceCapture,
    seedId: task.definitionSeedId(descriptor?.key ?? (owner ?? '') + ':' + definition.id),
    sourceRevision: definition.revision, parentCallId: frame.parentCallId, signal: frame.signal ?? task.signal,
    frame: childFrame, services, declarations: task.serviceDeclarations, serviceScopes: task.serviceScopes,
    ...(task.runtime.options.hostTools?.length ? { hostTools: task.runtime.options.hostTools } : {}),
    neuralese: budgetedNeuralese, returnErrorText: task.runtime.platform.returnErrorText,
    manifest: { definition_id: definition.id, definition_name: definition.name, task_id: task.id,
      sibling_ordinal:siblingOrdinal,
      ...(parentOccurrence&&typeof parentOccurrence==='object'?{parent_occurrence:structuredClone(parentOccurrence)}:{}),
      ...(definition.representation ? { representation: definition.representation } : {}),
      context_id: definition.contextId ?? FILE_CONTEXT,
      graph: graphManifest({ model: model ? { id: model.id ?? (model.driver as { model?: string }).model ?? (model.driver.name || null),
        revision: model.revision ?? null } : undefined, dialect: readerDialect(callNative),
        rewrites: task.runtime.options.rewrites?.enabledRules() ?? [], rootContext: frame.parentCallId ? undefined : definition.contextId,
        seeds: { policy: task.runtime.options.seed ?? null } }),
      ...(definition.source ? { definition_source: definition.source } : {}),
      ...(weights ? { weight_stack: { release: weights.release, binding: weights.binding, identity: weights.identity, status: weights.status,
        effective: weights.effective.map(({ id, scale }) => ({ id, scale })) } } : {}), ...(options.manifest ?? {}),
      ...(options.manifest?.inline_instruction_site ? { inline_instruction_site: {
        ...(options.manifest.inline_instruction_site as Record<string, unknown>),
        realized_instruction: options.instructions ?? definition.body } } : {}) } });
  let outcome = 'failed', detail = '';
  let hostValue: unknown, hasValue = false;
  let boundaryInputs: Record<string, unknown> | undefined;
  if (task.runtime.options.evaluation?.captureBoundaries && adaptationProvenance?.component) {
    try {
      if (pureDecisionValues(inputs)) boundaryInputs = cloneData(Object.fromEntries(
        definition.params.map((p, i) => [p.name, inputs[i]]).filter(([, value]) => value !== undefined)));
    } catch { /* Live and non-JSON arguments cannot supply a portable example. */ }
  }
  let jitInstructions = '';
  let jitLiveArgs: Array<{ name: string; value: unknown }> = [];
  let jitQueryText = '';
  let jitHeaderHash = '';
  let jitModelIdentity = '';
  let jitPendingRecorded = false;
  const chunkyBridge = task.runtime.options.chunkyBridge;
  let chunkyParams: Array<{ name: string; type: string; value: unknown }> = [];
  let verifiedByOracle = false;
  registerTrace(callId, runtime.trace, producerScopeForTrace(runtime.trace));
  const liveCall = task.live && { taskId: task.id, callId, parentCallId: frame.parentCallId ?? null, definitionId: definition.id, name: definition.name };
  if (liveCall) task.live!({ type: 'call_start', ...liveCall });
  const streams = task.streamsTraces, trace = runtime.trace;
  if (streams) task.streamTrace(callId, trace.events as Record<string, unknown>[]);
  if (liveCall || streams) trace.observer = event => {
    if (streams) task.streamTrace(callId, trace.events as Record<string, unknown>[]);
    if (liveCall && event.kind !== 'state' && event.kind !== 'reduction') task.live!({ type: 'trace', ...liveCall, event });
  };
  capture?.watch(() => runtime!.trace.events as Record<string, unknown>[]);
  if (kbEventPayload) trace.emit('experience_kb', { call_id: callId, ...kbEventPayload });
  try {
    const normalizedInputs = await runtime.materializeSoftStringArguments(definition, inputs, frame.parentCallId);
    const node = await prepareDefinitionNode(definition, normalizedInputs,
      { ...options, dialects: dialectBinding(task.runtime.options.neuralese) });
    // The instruction text as the call's opening message shows it (agent.ts `callHeading` trims its newlines): the text a
    // soft instruction state is primed from in training and stands for at serving.
    const instructions = node.body.replace(/^\n+|\n+$/g, '');
    jitInstructions = instructions;
    Object.assign(childFrame.invocationTexts!, { instructions, ...(node.skills ? { skills: { ...node.skills.documents } } : {}) });
    jitLiveArgs = definition.params.map((param, index) => ({ name: param.name, value: normalizedInputs[index] }));
    if (compilerOpts?.jit) {
      jitHeaderHash = sha256Hex(instructions);
      jitModelIdentity = compilerOpts.jit.modelIdentity ?? compilerOpts.jit.policySha;
    }
    const jitConfig = compilerOpts?.jit;
    const { includeCallContext, includeSupportTraces } = resolveJitContextFlags(jitConfig ?? {});
    const partialArgsJson = definition.partialBindings?.length ? JSON.stringify(definition.partialBindings) : undefined;
    jitQueryText = includeCallContext ? buildJitCallContextQuery({
      siteId: definition.id, name: definition.name, resolvedHeaderText: instructions,
      args: jitLiveArgs, partialArgsJson, callChain: frame.chain, handoff,
      recentError: jitContextStorePeek(task.runtime)?.getRecentError(definition.id),
      maxChars: jitConfig?.maxQueryChars,
    }) : partialArgsJson && !instructions.includes(partialArgsJson)
      ? `${instructions}\n\nBound arguments: ${partialArgsJson}` : instructions;
    // Keep the exact pre-call query on the invocation, including calls collected without a compiler.
    runtime.trace.emit('call_retrieval_query', { call_id: callId, query_text: jitQueryText });
    if (chunkyBridge) {
      chunkyParams = definition.params.map((param, index) => ({ name: param.name, type: param.type, value: normalizedInputs[index] }));
      const driverFn = typeof model === 'function' ? model : model?.driver;
      const isChunkyNative = Boolean(
        (driverFn && (driverFn as { chunkyNative?: boolean }).chunkyNative === true)
        || (typeof model === 'object' && model !== null && (model as { chunkyNative?: boolean }).chunkyNative === true)
      );
      try {
        const startFn = chunkyBridge.onInvocationStart as
          | ((ctx: {
              callId: string;
              parentCallId: string | null;
              taskId: string;
              definitionId: string;
              name: string;
              instructions: string;
              params: readonly { name: string; type: string; value: unknown }[];
              returns: string;
              queryText?: string;
              family?: string;
              chunkyNative?: boolean;
            }) => void | Promise<void>)
          | undefined;
        await startFn?.call(chunkyBridge, {
          callId, parentCallId: frame.parentCallId ?? null, taskId: task.id,
          definitionId: definition.id, name: definition.name, instructions,
          params: chunkyParams, returns: definition.returns,
          queryText: jitQueryText,
          ...(jitConfig?.sourceGroup ? { family: jitConfig.sourceGroup } : {}),
          chunkyNative: isChunkyNative,
        });
        const getKbCtx = (chunkyBridge as { getInvocationKbContext?: (id: string) => { sessionId: string; hits: readonly unknown[]; telemetry: unknown; contextText: string; hasTextSnippets?: boolean } | undefined }).getInvocationKbContext;
        const kbCtx = getKbCtx?.call(chunkyBridge, callId);
        if (kbCtx) {
          runtime.trace.emit('chunky_kb_query', {
            call_id: callId, session_id: kbCtx.sessionId, hits: kbCtx.hits, telemetry: kbCtx.telemetry,
          });
          if (kbCtx.contextText && (kbCtx.hasTextSnippets === true || isChunkyNative)) {
            handoff = handoff ? `${handoff}\n\n${kbCtx.contextText}` : kbCtx.contextText;
          }
        }
      } catch (error) {
        runtime.trace.emit('chunky_megachunk_error', {
          call_id: callId, phase: 'start', error: String((error as Error)?.message ?? error).slice(0, 300),
        });
      }
    }
    let effectiveWeights = weights;
    if (compilerOpts?.jit) {
      // Tier-1/T3 JIT (plans/NATLANG_COMPILER.md §6): the compiled site serves as a tuned stack, its adapter and its
      // instruction state together, composing cleanly with any package/release LoRAs already bound on the call frame
      // (both are read from the invocation frame: `activeNativeAdapters`, `activeSoftStates` -> same-base-adapter-state).
      const jit = compilerOpts.jit;
      const queryText = includeCallContext ? jitQueryText : undefined;
      const siteContextStore = (includeCallContext || includeSupportTraces)
        ? jitContextStoreFor(task.runtime, jit.maxSupportTraces)
        : undefined;
      const durableStore = resolveDurableSupportStore(task.runtime);
      let durableSupportCount = 0;
      let supportTraces: readonly string[] | undefined;
      if (includeSupportTraces) {
        const excludeTaskIds = [
          ...(jit.excludeTaskIds ?? []),
          ...(jit.taskId ? [jit.taskId] : []),
        ];
        const excludeSourceGroups = [
          ...(jit.excludeSourceGroups ?? []),
          ...(jit.sourceGroup ? [jit.sourceGroup] : []),
        ];
        const durableRecords = durableStore?.loadVerified({
          siteId: definition.id,
          modelIdentity: jitModelIdentity || undefined,
          excludeTaskIds: excludeTaskIds.length ? excludeTaskIds : undefined,
          excludeSourceGroups: excludeSourceGroups.length ? excludeSourceGroups : undefined,
          limit: jit.maxSupportTraces,
        }) ?? [];
        const durableTraces = durableRecords
          .map(rec => (rec.lesson_text || rec.verified_result).trim())
          .filter(Boolean);
        durableSupportCount = durableTraces.length;
        const sessionTraces = siteContextStore?.getTraces(definition.id, jit.maxSupportTraces) ?? [];
        const merged = [...durableTraces, ...sessionTraces];
        if (merged.length) {
          const cap = jit.maxSupportTraces !== undefined
            ? Math.max(1, Math.min(8, Math.floor(jit.maxSupportTraces)))
            : 3;
          const seen = new Set<string>();
          const dedupedReversed: string[] = [];
          for (let i = merged.length - 1; i >= 0; i -= 1) {
            const item = merged[i]!;
            if (seen.has(item)) continue;
            seen.add(item);
            dedupedReversed.push(item);
          }
          const finalTraces = dedupedReversed.reverse().slice(-cap);
          if (finalTraces.length) supportTraces = finalTraces;
        }
      }
      const stochasticJit = Boolean(jit.sampleVariational || jit.sampleRetrieval);
      const callSampleSeed = stochasticJit
        ? parseInt(hexDigest(`${jit.sampleSeed ?? Date.now()}:${callId}:${definition.id}`).slice(0, 8), 16) & 0x7fffffff
        : undefined;
      const stochasticArgs = stochasticJit
        ? {
          ...(jit.sampleVariational !== undefined ? { sampleVariational: jit.sampleVariational } : {}),
          ...(jit.sampleRetrieval !== undefined ? { sampleRetrieval: jit.sampleRetrieval } : {}),
          ...(jit.retrievalTemperature !== undefined ? { retrievalTemperature: jit.retrievalTemperature } : {}),
          sampleSeed: callSampleSeed,
        }
        : {};
      const site = {
        siteId: definition.id,
        resolvedHeaderText: instructions,
        ...(partialArgsJson ? { partialArgsJson } : {}),
        ...(queryText ? { queryText } : {}),
        ...(supportTraces ? { supportTraces } : {}),
        ...stochasticArgs,
      };
      try {
        const entry = await compileOnCreateClosure(jit.cache,
          { ...site, compilerSha: jit.compilerSha, policySha: jit.policySha, ...(jit.baseGgufSha256 ? { baseGgufSha256: jit.baseGgufSha256 } : {}) },
          () => jit.compile(site));
        if (entry.nativeStateId && !isNativeStateId(entry.nativeStateId))
          throw new TypeError(`the JIT compiler returned ${JSON.stringify(entry.nativeStateId)}, not a native-state block ID`);
        if (entry.adapterId || entry.nativeStateId) {
          const jitEntries = entry.adapterId ? [{ id: entry.adapterId, scale: 1.0, node: `jit:${definition.id}` }] : [];
          const baseWeights = effectiveWeights;
          const mergedRequested = baseWeights
            ? [...baseWeights.requested, ...jitEntries.filter(j => !baseWeights.requested.some(b => b.id === j.id))]
            : jitEntries;
          const mergedEffective = baseWeights
            ? [...baseWeights.effective, ...jitEntries.filter(j => !baseWeights.effective.some(b => b.id === j.id))]
            : jitEntries;
          const mergedSoft = entry.nativeStateId
            ? {
                instructions: { state: entry.nativeStateId, textSha256: hexDigest(instructions) },
                skills: { ...(baseWeights?.soft?.skills ?? {}) },
              }
            : baseWeights?.soft;
          const jitStack: ResolvedWeightStack = {
            release: baseWeights ? `${baseWeights.release}+jit:${entry.cacheKey.slice(0, 16)}` : `jit:${entry.cacheKey.slice(0, 16)}`,
            program: baseWeights?.program ?? owner ?? definition.programId ?? 'jit',
            binding: baseWeights?.binding ?? definition.id,
            requested: mergedRequested,
            effective: mergedEffective,
            skipped: baseWeights ? [...baseWeights.skipped] : [],
            identity: baseWeights ? `${baseWeights.identity}+${entry.cacheKey}` : entry.cacheKey,
            baseIdentity: baseWeights?.baseIdentity ?? jit.baseGgufSha256 ?? jit.policySha,
            status: 'ready',
            ...(mergedSoft ? { soft: mergedSoft } : {}),
          };
          effectiveWeights = jitStack;
          // The model calls read the stack from the frame: this call's own, and the copy its runtime keeps
          // (`session.runtime.frame`, which the agent's driver calls run in).
          (childFrame as { weights?: ResolvedWeightStack }).weights = jitStack;
          if (runtime.frame) runtime.frame = { ...runtime.frame, weights: jitStack };
          const recorded = { release: jitStack.release, binding: jitStack.binding, identity: jitStack.identity, status: jitStack.status,
            effective: mergedEffective.map(({ id, scale }) => ({ id, scale })) };
          const manifestEvent = runtime.trace.events[0] as Record<string, unknown> | undefined;
          if (manifestEvent?.kind === 'manifest') manifestEvent.weight_stack = recorded;
          adaptationProvenance = { ...(adaptationProvenance ?? {}), weights: { ...recorded, requested: mergedRequested, skipped: jitStack.skipped } };
          runtime.trace.emit('jit_compile_bound', { call_id: callId, trace_id: callId, site_id: definition.id, cache_key: entry.cacheKey,
            ...(entry.rolloutId ? { rollout_id: entry.rolloutId } : {}),
            adapter_id: entry.adapterId, native_state_id: entry.nativeStateId, cache_hits: entry.hits,
            ...(entry.provenance.querySha ? { query_sha: entry.provenance.querySha } : {}),
            ...(supportTraces?.length ? { support_traces_count: supportTraces.length } : {}),
            ...(durableSupportCount > 0 ? { durable_support_count: durableSupportCount } : {}),
            ...(callSampleSeed !== undefined ? { sample_seed: callSampleSeed } : {}),
            ...(entry.variationalRollout !== undefined ? { variational_rollout: entry.variationalRollout } : {}) });
        }
      } catch (error) {
        // The call runs uncompiled; the failure is recorded, never swallowed.
        runtime.trace.emit('jit_compile_error', { call_id: callId, site_id: definition.id,
          error: String((error as Error)?.message ?? error).slice(0, 300) });
      }
    }
    if (effectiveWeights?.soft) {
      // Each tuned instruction/skill state replaces exactly the text it was primed from; any other text stays text under
      // the same stack, as training kept it (tune/soft.py `place_states`: an interpolating lambda's other renderings).
      const kept = applySoftStates(node, effectiveWeights.soft, instructions);
      if (kept.length) runtime.trace.emit('soft_state_text', { call_id: callId, binding: effectiveWeights.binding,
        text: kept, reason: 'the text differs from the one its soft state was primed from; it stays text' });
    }
    if (handoff) node.handoff = handoff;
    if (frame.readout) node.requireScoredDecision = true;
    // Postconditions over the result and the arguments (`ensures:`): the executor's return gate asks them like refined
    // slots, and so does the check below whatever path produced the value.
    if (definition.ensures?.length) node.ensures = ensuresGate(definition, inputs, childFrame, frame, model, callId, runtime.trace);
    if (folder) { node.projectTransaction = folder.transaction; node.reducerMode = folder.mode; }
    if (extraTransactions.length) node.extraTransactions = extraTransactions;
    const result = await runInFrame(childFrame, () => runtime!.run(node));
    outcome = result.outcome.kind; detail = result.outcome.detail;
    const scored = frame.readout && runtime.trace.events.find(item => item.kind === 'decision_readout' && item.phase === 'scored' && item.call_id === callId);
    if (scored) frame.readout!({ options: scored.options as string[], probabilities: scored.probabilities as number[], chosen: scored.chosen as number,
      ...(scored.fields ? { fields: scored.fields as NonNullable<DecisionReadout['fields']> } : {}),
      ...(Array.isArray(scored.reasoning) ? { reasoned: scored.reasoning.length } : {}) });
    if (outcome !== 'done') {
      const code = refinementCodeOf(detail);
      if (code) throw new RefinementCallError(code, definition.name, outcome, detail, callId, runtime.trace.events as Record<string, unknown>[]);
      throw new NatlangCallError(definition.name, outcome, detail, callId, runtime.trace.events as Record<string, unknown>[]);
    }
    // Whatever path produced the value (an eval that finished it, a scripted agent), a refined result is judged here.
    // The agent's own check has cached its verdicts, so this costs no further scoring pass.
    if (signature?.refinedReturns) {
      const failures = await task.refinementChecker().checkValue(result.value, signature.returns, signature.env,
        { phase: 'return', ...task.refinementJudges(model, frame), callId, signal: frame.signal ?? task.signal,
          trace: runtime!.trace, emit: (kind, data) => { runtime!.trace.emit(kind, data); } });
      if (failures.length) {
        outcome = 'failed'; detail = `${failures[0]!.code}: ${failures[0]!.message}`;
        throw new RefinementCallError(failures[0]!.code, definition.name, outcome, detail, callId, runtime.trace.events as Record<string, unknown>[]);
      }
    }
    if (node.ensures) {
      const failures = await node.ensures(result.value);
      if (failures.length) {
        outcome = 'failed'; detail = `${failures[0]!.code}: ${failures[0]!.message}`;
        throw new RefinementCallError(failures[0]!.code, definition.name, outcome, detail, callId, runtime.trace.events as Record<string, unknown>[]);
      }
      verifiedByOracle = Boolean(definition.ensures && definition.ensures.length > 0);
    }
    hostValue = toHost(result.value); hasValue = true;
    if (compilerOpts?.jit) {
      try {
        const jit = compilerOpts.jit;
        const { includeCallContext, includeSupportTraces, supportTracePolicy } = resolveJitContextFlags(jit);
        const passedEnsuresOracle = Boolean(definition.ensures && definition.ensures.length > 0);
        const allowAutoRecord = includeSupportTraces && (
          supportTracePolicy === 'typed_return'
          || passedEnsuresOracle
        );
        const toolNames = extractJitToolNames(runtime.trace.events as Record<string, unknown>[]);
        const summary = buildJitSupportTraceSummary({
          siteId: definition.id,
          name: definition.name,
          resolvedHeaderText: instructions,
          args: jitLiveArgs,
          output: hostValue,
          hasOutput: true,
          toolNames,
        });
        const siteStore = jitContextStoreFor(task.runtime, jit.maxSupportTraces);
        const durableStore = resolveDurableSupportStore(task.runtime);
        const pendingTrace: PendingCallTraceRecord = {
          schema_version: DURABLE_SUPPORT_SCHEMA_VERSION,
          trace_id: callId,
          site_id: definition.id,
          name: definition.name,
          header_hash: jitHeaderHash || sha256Hex(instructions),
          model_identity: jitModelIdentity || jit.modelIdentity || jit.policySha,
          query_text: jitQueryText,
          default_summary: summary,
          outcome: 'done',
          ...(jit.taskId ? { task_id: jit.taskId } : {}),
          ...(jit.sourceGroup ? { source_group: jit.sourceGroup } : {}),
          timestamp: new Date().toISOString(),
        };
        siteStore.recordPendingTrace(pendingTrace);
        durableStore?.recordPendingTrace?.(pendingTrace);
        jitPendingRecorded = true;
        if (allowAutoRecord) {
          siteStore.recordSuccess(definition.id, summary);
          // Persist ONLY verified postcondition passes to durable support (never unverified bare typed returns).
          if (passedEnsuresOracle && durableStore) {
            const durableRecord: DurableSupportRecord = {
              schema_version: DURABLE_SUPPORT_SCHEMA_VERSION,
              trace_id: callId,
              site_id: definition.id,
              header_hash: pendingTrace.header_hash,
              model_identity: pendingTrace.model_identity,
              evidence_source: 'postcondition',
              query_text: pendingTrace.query_text,
              verified_result: summary,
              lesson_text: summary,
              verification_outcome: 'passed',
              ...(jit.taskId ? { task_id: jit.taskId } : {}),
              ...(jit.sourceGroup ? { source_group: jit.sourceGroup } : {}),
              timestamp: pendingTrace.timestamp,
            };
            durableStore.append(durableRecord);
            if (jit.recordSupportRemote && jit.syncSupportToKb) {
              void Promise.resolve(jit.recordSupportRemote(durableRecord)).catch(() => { /* never fail a call */ });
            }
          }
        } else if (includeCallContext) {
          jitContextStorePeek(task.runtime)?.clearError(definition.id);
        }
      } catch { /* JIT trace recording never fails a call */ }
    }
    fusion?.produced?.(hostValue);
    if (chunkyBridge && frame.parentCallId) {
      try {
        const megachunk = await chunkyBridge.onChildComplete({
          callId, parentCallId: frame.parentCallId, taskId: task.id,
          definitionId: definition.id, name: definition.name, instructions,
          params: chunkyParams, returns: definition.returns,
          outcome, detail, returnValue: hostValue, hasReturnValue: hasValue,
          events: runtime.trace.events as Record<string, unknown>[],
        });
        if (megachunk) {
          runtime.trace.emit('chunky_megachunk_prefill', megachunk);
          traceFor(frame.parentCallId)?.emit('chunky_megachunk_received', megachunk);
        }
      } catch (error) {
        runtime.trace.emit('chunky_megachunk_error', {
          call_id: callId, parent_call_id: frame.parentCallId, phase: 'child_complete',
          error: String((error as Error)?.message ?? error).slice(0, 300),
        });
      }
    }
    return hostValue;
  } catch (error) {
    const own = error instanceof NatlangCallError && error.callId === callId;
    // Read before the abort below, which aborts this frame's own signal.
    const cancelled = (frame.signal ?? task.signal).aborted;
    if (!own) detail = error instanceof Error ? error.message : String(error);
    // A failed call stops the calls it started that are still running.
    frame.abort?.abort(new Error(`${definition.name} ended without a result`));
    if (folder?.transaction.open) folder.transaction.abort();
    for (const transaction of extraTransactions) if (transaction.open) transaction.abort();
    if (own) throw error;
    // Whatever else ended the call (its model driver, its arguments, a cancellation) is this call's failure too, so its
    // caller learns which call failed; the original error is the cause.
    throw new NatlangCallError(definition.name, outcome, detail, callId, runtime.trace.events as Record<string, unknown>[],
      cancelled ? 'cancelled' : 'error', { cause: error });
  } finally {
    await task.drainChildren(callId);
    await childFrame.nativeEffects?.drain();
    if (chunkyBridge?.onInvocationEnd) {
      try {
        const endFn = chunkyBridge.onInvocationEnd as (
          id: string,
          parentId: string | null,
          meta?: { outcome?: string; verified?: boolean; taskId?: string; definitionId?: string },
        ) => void | Promise<void>;
        await endFn.call(chunkyBridge, callId, frame.parentCallId ?? null, {
          outcome, verified: verifiedByOracle, taskId: task.id, definitionId: definition.id,
        });
      }
      catch { /* chunky session cleanup never fails a call */ }
    }
    releaseTrace(callId);
    if (liveCall) task.live!({ type: 'call_end', ...liveCall, outcome, detail });
    let boundary;
    if (boundaryInputs && hasValue && outcome === 'done') {
      try {
        if (pureDecisionValues([hostValue])) boundary = { inputs: boundaryInputs, output: cloneData(hostValue),
          signature: '(' + definition.params.map(p => p.name + ': ' + p.type).join(', ') + ') => ' + definition.returns };
      } catch { /* A nonportable output remains available only to its caller. */ }
    }
    task.record({ ...(boundary ? { boundary } : {}), callId, parentCallId: frame.parentCallId ?? null, taskId: task.id, definitionId: definition.id,
      name: definition.name, outcome, detail, adaptation: adaptationProvenance, events: runtime.trace.events as Record<string, unknown>[] });
    if (!compilerOpts?.jit && resolveJitContextFlags({}).includeCallContext) {
      if (outcome === 'done') jitContextStorePeek(task.runtime)?.clearError(definition.id);
      else jitContextStoreFor(task.runtime).recordFailure(definition.id, detail || outcome);
    }
    if (outcome !== 'done' && compilerOpts?.jit) {
      try {
        const jit = compilerOpts.jit;
        const siteStore = jitContextStoreFor(task.runtime, jit.maxSupportTraces);
        if (resolveJitContextFlags(jit).includeCallContext) {
          siteStore.recordFailure(definition.id, detail || outcome);
        }
        if (!jitPendingRecorded) {
          const durableStore = resolveDurableSupportStore(task.runtime);
          const failedTrace: PendingCallTraceRecord = {
            schema_version: DURABLE_SUPPORT_SCHEMA_VERSION,
            trace_id: callId,
            site_id: definition.id,
            name: definition.name,
            header_hash: jitHeaderHash || (jitInstructions ? sha256Hex(jitInstructions) : ''),
            model_identity: jitModelIdentity || jit.modelIdentity || jit.policySha,
            query_text: jitQueryText,
            default_summary: '',
            outcome,
            detail: detail || outcome,
            ...(jit.taskId ? { task_id: jit.taskId } : {}),
            ...(jit.sourceGroup ? { source_group: jit.sourceGroup } : {}),
            timestamp: new Date().toISOString(),
          };
          siteStore.recordPendingTrace(failedTrace);
          durableStore?.recordPendingTrace?.(failedTrace);
          jitPendingRecorded = true;
        }
      } catch { /* JIT error recording never fails a call */ }
    }
    environment.close();
    if (capture) {
      capture.finish({ outcome, detail, output: hostValue, hasOutput: hasValue, events: runtime.trace.events as Record<string, unknown>[], graphChildren: task.graphChildren(callId) });
      if (outcome !== 'done') task.failedCalls.set(`${frame.parentCallId ?? ''}|${capture.base.definition.key}`, callId);
      if (outcome === 'done' && capture.executor.kind === 'agent')
        for (const item of shadows) { try { store!.enqueue('shadow', item.hash, callId); } catch { /* recording never fails a call */ } }
    }
  }
  } finally { nativeEffects.close(); task.endInvocation(callId); }
}

/** Open the record of a call (§3.1); recording never fails the call. */
function openCapture(store: CallStoreLike, task: Frame['task'], frame: Frame, callId: string, definition: CallableDefinition,
  options: InvokeOptions, inputs: unknown[], folder: InvokeOptions['folder'], model: ReturnType<Frame['task']['model']>): CallCapture | undefined {
  try {
    const settings = store.settings();
    const site = options.manifest?.internal ? 'internal' : options.manifest?.inline || options.manifest?.delegate ? 'inline' :
      frame.systemAddendum !== undefined ? 'iterate' : 'named';
    const inlineSite = options.manifest?.inline_instruction_site as { template_segments?: unknown } | undefined;
    const body = options.instructions ?? definition.body;
    const identity: DefinitionIdentity = { id: definition.id, name: definition.name, source: definition.source ?? null,
      key: definitionKey({ ...definition, body }), interface: interfaceHash(definition.codebase), site,
      ...(inlineSite?.template_segments ? { template: hexDigest(JSON.stringify(inlineSite.template_segments)).slice(0, 24) } : {}),
      subtype: definition.subtype, params: definition.params, returns: definition.returns,
      ...(definition.declaredParameters ? { declaredParameters: true as const } : {}),
      instructions: { complete: false, reason: 'excluded' }, types: definition.types, ...(definition.readout ? { readout: definition.readout } : {}),
      ...(definition.generic && definition.representation ? { generic: { name: definition.generic.name, constraint: definition.generic.constraint },
        representation: definition.representation } : {}) };
    const parentTrace = traceFor(frame.parentCallId);
    const view = task.programView;
    const capture = new CallCapture(store, settings, { checkpoints: task.runtime.options.recording?.checkpoints, callId, parentCallId: frame.parentCallId ?? null,
      parentActionIndex: parentTrace ? parentTrace.events.filter(event => event.kind === 'action').length : null,
      taskId: task.id, programId: view.program?.id ?? null, buildHash: view.program?.buildHash ?? null,
      programRoot: task.runtime.options.programRoot ?? null, definition: identity,
      model: { id: model ? model.id ?? (model.driver as { model?: string }).model ?? executorModel(task) ?? undeclaredExecutor(model.driver.name) : null,
        revision: model?.revision ?? null },
      exclude: task.runtime.options.recording?.exclude });
    identity.instructions = capture.ref(body);
    if (task.auditOf && !frame.parentCallId) capture.auditOf = task.auditOf;
    // A caller that runs the same function again after a failure is evidence about the failed call (§3.6).
    const retryKey = `${frame.parentCallId ?? ''}|${identity.key}`;
    const failed = task.failedCalls.get(retryKey);
    if (failed) { task.failedCalls.delete(retryKey); store.annotate?.(failed, 'retried', { by: callId }, 'runtime', false); }
    const named = Object.fromEntries(definition.params.map((parameter, index) => [parameter.name, inputs[index]])
      .filter(([, value]) => value !== undefined));
    const captures = Object.fromEntries(Object.values(options.captures ?? {}).filter(cell => !cell.skill)
      .map(cell => { try { return [cell.name, cell.get()]; } catch { return [cell.name, undefined]; } })
      .filter(([, value]) => typeof value !== 'function'));
    capture.setInputs(named, captures);
    if (folder) capture.setFolderInput(folder.transaction.folder);
    capture.announce();
    return capture;
  } catch (error) {
    console.warn(`natlang: call recording failed for ${definition.name}: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
}

/** The agent's delta observer for one call: each delta of turn `turn` as a `model_delta` live event of the call. */
function liveDeltas(live: LiveSink, call: Omit<Extract<LiveEvent, { type: 'model_delta' }>, 'type' | 'turn' | 'delta'>):
  (turn: number, delta: import('../protocol/model.js').ModelTurnDelta) => void {
  return (turn, delta) => live({ type: 'model_delta', ...call, turn, delta });
}

/** The model named by the runtime's executor identity (the CLI's profile), when there is one. */
/**
 * A driver that declares no model (a scripted test agent, an ad-hoc function) is recorded by its function name under
 * `undeclared:`, so mining never learns from it as if a model had run (native/call-records.ts isModelEvidence).
 */
function undeclaredExecutor(name: string): string {
  return `undeclared:${name || 'anonymous'}`;
}

function executorModel(task: Frame['task']): string | undefined {
  const identity = task.runtime.options.executorIdentity;
  const configured = identity?.configuration?.model;
  return typeof configured === 'string' && configured ? configured : identity?.id || undefined;
}

/** The one argument a case's guard and body receive: the call's parameters and captures by name (and `folder`). */
function caseArguments(capture: CallCapture, folder: InvokeOptions['folder']): Record<string, unknown> {
  return { ...capture.hostInputs, ...(folder ? { folder: folder.transaction.folder.root() } : {}) };
}

/**
 * Run an admitted case (§6.4). Served: its value, after the type check, folder commit and capture writes. Otherwise
 * (it threw, or returned a value of the wrong type) the call goes to the agent with a note of what already happened (§6.5).
 */
async function runCrispCase(input: { task: Frame['task']; frame: Frame; childFrame: Frame; callId: string; definition: CallableDefinition;
  options: InvokeOptions; inputs: unknown[]; folder: InvokeOptions['folder']; extraTransactions: FolderTransaction[];
  capture: CallCapture; store: CallStoreLike; item: LoadedCase; siblingOrdinal:number }): Promise<{ served: true; value: unknown } | { served: false; note?: string }> {
  const { task, frame, childFrame, callId, definition, options, inputs, folder, capture, store, item } = input;
  const args = caseArguments(capture, folder);
  const original = { ...args };
  const observeEffect = (event: import('../native/effects.js').EffectEvent) => capture.effect({ ...event, ...(event.phase === 'requested' ? { graph_order: task.nextGraphEffectOrder() } : {}) }, 'crisp');
  task.setInvocationEffectObserver(callId, observeEffect);
  const services = recordingServices(frame.services ?? task.services, observeEffect, undefined, {task,callId});
  let error: unknown;
  let nativeTrace:ReturnType<typeof openCrispTrace>|undefined;
  try {
    const dialects = dialectBinding(task.runtime.options.neuralese);
    const node = definitionNode(definition, inputs, { ...options, dialects });
    nativeTrace=openCrispTrace({frame:input.frame,callId,definition:{id:definition.id,name:definition.name,revision:definition.revision??'',source:definition.source},
      signature:formatType(node.type),arguments:dump(node.args,true),ordinal:input.siblingOrdinal});
    capture.watch(()=>nativeTrace!.trace.events);
    const raw = await runInFrame({ ...childFrame, services }, () => item.run(args));
    await task.drainChildren(callId);
    await childFrame.nativeEffects?.drain();
    if (node.type.kind !== 'lambda') throw new Error('not a function');
    const env = new TypeEnv(node.types);
    env.classes = options.classes;
    env.dialects = dialects;
    const structural = coerce(raw as Value, node.type.returns, env, 'return');
    // A compiled case's result must satisfy refinements too; if not, the case fails and the agent takes the call.
    if (containsRefinement(node.type.returns, env)) {
      const failures = await task.refinementChecker().checkValue(structural, node.type.returns, env,
        { phase: 'return', ...task.refinementJudges(task.model(definition.model), input.frame), callId, signal: input.frame.signal ?? task.signal,
          trace: traceFor(callId), emit: (kind, data) => { traceFor(callId)?.emit(kind, data); } });
      if (failures.length) throw failureError(failures[0]!);
    }
    const value = toHost(structural);
    // A compiled case must satisfy `ensures:` postconditions and `writes:` constraints before committing side effects.
    if (definition.ensures?.length) {
      const gate = ensuresGate(definition, inputs, childFrame, input.frame, task.model(definition.model), callId, nativeTrace.trace);
      const ensureFailures = await gate(structural);
      if (ensureFailures.length) throw failureError(ensureFailures[0]!);
    }
    if (folder?.transaction.open) {
      const changes = folder.transaction.folder.diffSync().changes;
      if (node.writes) {
        const problem = writesProblem(writesFields(node.writes, env), env, definition.name, changes);
        if (problem) throw new Error(problem);
      }
      if (folder.mode === 'apply') {
        folder.transaction.validateSync();
        for (const transaction of input.extraTransactions) transaction.validateSync();
        folder.transaction.commitSync();
        for (const transaction of input.extraTransactions) if (transaction.open) transaction.commitSync();
      } else {
        folder.transaction.abort();
        for (const transaction of input.extraTransactions) if (transaction.open) transaction.abort();
      }
      capture.folder = { mode: folder.mode, changes: changes.map(change => ({ path: change.path, kind: change.kind,
        ...(change.after ? { after: capture.ref(new TextDecoder().decode(change.after)) } : {}) })) };
    }
    for (const cell of Object.values(options.captures ?? {})) {
      if (!cell.mutable || !cell.set || cell.skill || !(cell.name in args) || Object.is(args[cell.name], original[cell.name])) continue;
      cell.set(args[cell.name]);
      capture.captureWrites.push({ name: cell.name, after: capture.ref(args[cell.name]) });
    }
    capture.executor = { ...capture.executor, kind: 'crisp', case_hash: item.hash };
    nativeTrace.finish('done');
    task.record({ callId, parentCallId: input.frame.parentCallId ?? null, taskId: task.id, definitionId: definition.id, name: definition.name,
      outcome: 'done', detail: `served by compiled case ${item.hash}`, events: nativeTrace.trace.events });
    capture.finish({ outcome: 'done', detail: `served by compiled case ${item.hash}`, output: value, hasOutput: true, events: nativeTrace.trace.events, graphChildren: task.graphChildren(callId) });
    try {
      store.caseServed(item.hash, callId, false);
      if (!item.hash.startsWith('tier:') && Math.random() < capture.settings.auditRate) store.enqueue('audit', item.hash, callId);
    } catch { /* recording never fails a call */ }
    return { served: true, value };
  } catch (caught) { error = caught; }
  await task.drainChildren(callId);
    await childFrame.nativeEffects?.drain();
  nativeTrace?.finish('error');
  const effects = capture.completedEffects('crisp');
  const files = folder?.transaction.open ? folder.transaction.folder.diffSync().changes.map(change => ({ path: change.path, kind: change.kind })) : [];
  const calls = task.traces.filter(trace => trace.parentCallId === callId).map(trace => ({ name: trace.name, outcome: trace.outcome }));
  // A case that declines before doing anything is a guard that did not apply: the agent runs as if it had not admitted.
  if (isDeopt(error) && !effects.length && !files.length && !calls.length) return { served: false };
  const message = error instanceof Error ? `${error.name === 'Error' ? '' : `${error.name}: `}${error.message}` : String(error);
  capture.executor = { ...capture.executor, kind: 'crisp-agent', case_hash: item.hash, case_error: message.slice(0, 2000) };
  try { store.caseServed(item.hash, callId, true); } catch { /* recording never fails a call */ }
  const valueOf = (ref: { complete: boolean; hash?: string }) => ref.complete && ref.hash ? JSON.parse(capture.blobs.get(ref.hash) ?? 'null') : undefined;
  if (!effects.length && !files.length && !calls.length)
    return { served: false, note: handoffNote({ error: message, effects: [], files: [], calls: [] }) };
  return { served: false, note: handoffNote({ error: message, files, calls,
    effects: effects.map(effect => ({ effect, args: valueOf(effect.args), result: effect.result ? valueOf(effect.result) : undefined })) }) };
}

/** Resolve a compiled site artifact strictly by repo/program-relative path (never collapsing path-qualified sites to bare basenames). */
function lookupSiteArtifact<T>(
  map: ReadonlyMap<string, T> | undefined,
  definition: Pick<CallableDefinition, 'id' | 'name' | 'source'>,
  programRoot?: string,
): T | undefined {
  if (!map || !map.size) return undefined;
  const rawSource = definition.source;
  const isFileSource = Boolean(rawSource && !rawSource.startsWith('defined:') && !rawSource.startsWith('inline:'));
  const relSource = isFileSource && rawSource ? normalizeArtifactPath(rawSource, programRoot) : undefined;
  const isNestedSource = Boolean(relSource && relSource.includes('/'));

  // 1. Exact ID or normalized repo-relative source path match
  const exactId = map.get(definition.id);
  if (exactId !== undefined) return exactId;
  if (relSource) {
    const byRel = map.get(relSource) ?? map.get(relSource.replace(/\.nl$/, '')) ?? map.get(`nl:${relSource}`);
    if (byRel !== undefined) return byRel;
    if (rawSource && rawSource !== relSource) {
      const byRaw = map.get(rawSource) ?? map.get(rawSource.replace(/\.nl$/, ''));
      if (byRaw !== undefined) return byRaw;
    }
  }
  // 2. For path-qualified nested `.nl` files (e.g. `b/classify.nl`), NEVER fall back to bare filename/basename!
  if (isNestedSource) return undefined;
  // 3. Root-level or inline definitions may match by bare name.
  const byName = map.get(definition.name);
  if (byName !== undefined) return byName;
  const nameNoExt = definition.name.replace(/\.nl$/, '');
  return nameNoExt !== definition.name ? map.get(nameNoExt) : undefined;
}

/**
 * Resolve a compiled crisp fast path keyed by full repo/program-relative path + `.nl` content hash.
 * Guarantees `b/classify.nl` NEVER hits `a/classify.nl`'s fast path and editing `a/classify.nl`
 * immediately invalidates any previously compiled fast path.
 */
function lookupCrispFastPath(
  map: ReadonlyMap<string, import('./runtime.js').CompiledCrispFastPath> | undefined,
  definition: Pick<CallableDefinition, 'id' | 'name' | 'source' | 'revision'>,
  programRoot?: string,
): import('./runtime.js').CompiledCrispFastPath | undefined {
  if (!map || !map.size) return undefined;
  const rawSource = definition.source;
  const isFileSource = Boolean(rawSource && !rawSource.startsWith('defined:') && !rawSource.startsWith('inline:'));
  const relSource = isFileSource && rawSource ? normalizeArtifactPath(rawSource, programRoot) : undefined;

  let candidate: import('./runtime.js').CompiledCrispFastPath | undefined;
  // 1. Prefer exact `(relativePath, contentHash)` key first.
  if (relSource && definition.revision) {
    candidate = map.get(compiledFastPathKey(relSource, definition.revision));
  }
  if (!candidate) {
    candidate = lookupSiteArtifact(map, definition, programRoot);
  }
  if (!candidate) return undefined;

  // 2. Enforce path identity when targetPath is known on the artifact or source is a file path.
  if (candidate.targetPath && relSource) {
    if (normalizeArtifactPath(candidate.targetPath, programRoot) !== relSource) {
      return undefined;
    }
  }
  // 3. Enforce `.nl` content hash match when targetRevision is recorded on the artifact.
  if (candidate.targetRevision) {
    if (!definition.revision || definition.revision !== candidate.targetRevision) {
      return undefined;
    }
  }
  return candidate;
}

/** Run a promoted project-local crisp fast path (`.natlang/compiled/crisp/`), falling through on miss/error/contract violation. */
async function runPromotedCrispFastPath(input: {
  task: Frame['task'];
  frame: Frame;
  childFrame: Frame;
  callId: string;
  definition: CallableDefinition;
  options: InvokeOptions;
  inputs: unknown[];
  capture?: CallCapture;
  fastPath: import('./runtime.js').CompiledCrispFastPath;
  siblingOrdinal: number;
}): Promise<{ served: true; value: unknown } | { served: false }> {
  const { task, frame, childFrame, callId, definition, options, inputs, capture, fastPath, siblingOrdinal } = input;
  let nativeTrace: ReturnType<typeof openCrispTrace> | undefined;
  try {
    const raw = await fastPath.fn(...inputs);
    if (!raw || typeof raw !== 'object' || raw.hit !== true) return { served: false };
    const dialects = dialectBinding(task.runtime.options.neuralese);
    const node = definitionNode(definition, inputs, { ...options, dialects });
    if (node.type.kind !== 'lambda') return { served: false };
    nativeTrace = openCrispTrace({
      frame,
      callId,
      definition: { id: definition.id, name: definition.name, revision: definition.revision ?? '', source: definition.source },
      signature: formatType(node.type),
      arguments: dump(node.args, true),
      ordinal: siblingOrdinal,
    });
    nativeTrace.trace.emit('crisp_fast_path', {
      call_id: callId,
      site_id: fastPath.siteId,
      digest: fastPath.digest,
      hit: true,
    });
    capture?.watch(() => nativeTrace!.trace.events);
    const env = new TypeEnv(node.types);
    env.classes = options.classes;
    env.dialects = dialects;
    const structural = coerce(raw.value as Value, node.type.returns, env, 'return');
    if (containsRefinement(node.type.returns, env)) {
      const failures = await task.refinementChecker().checkValue(structural, node.type.returns, env, {
        phase: 'return',
        ...task.refinementJudges(task.model(definition.model), frame),
        callId,
        signal: frame.signal ?? task.signal,
        trace: nativeTrace.trace,
        emit: (kind, data) => { nativeTrace!.trace.emit(kind, data); },
      });
      if (failures.length) return { served: false };
    }
    if (definition.ensures?.length) {
      const gate = ensuresGate(definition, inputs, childFrame, frame, task.model(definition.model), callId, nativeTrace.trace);
      const ensureFailures = await gate(structural);
      if (ensureFailures.length) return { served: false };
    }
    const value = toHost(structural);
    const detail = `served by promoted crisp fast path ${fastPath.digest.slice(0, 12)}`;
    nativeTrace.finish('done');
    task.record({
      callId,
      parentCallId: frame.parentCallId ?? null,
      taskId: task.id,
      definitionId: definition.id,
      name: definition.name,
      outcome: 'done',
      detail,
      events: nativeTrace.trace.events,
    });
    if (capture) {
      capture.executor = { ...capture.executor, kind: 'crisp', case_hash: `crisp:${fastPath.digest.slice(0, 16)}` };
      capture.finish({
        outcome: 'done',
        detail,
        output: value,
        hasOutput: true,
        events: nativeTrace.trace.events,
        graphChildren: task.graphChildren(callId),
      });
    }
    return { served: true, value };
  } catch {
    nativeTrace?.finish('error');
    return { served: false };
  }
}
