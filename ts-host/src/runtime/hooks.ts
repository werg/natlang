/** What the invocation kernel gives each interpreter run: callables, inline lambdas, iteration, guards, analysis. */
import type { NativeRuntimeHooks, NativeSession } from '../native/runtime.js';
import { formatType } from '../native/types.js';
import { analyzeEvalSnippet, checkEvalFields, lowerEvalRefinements, type EvalImport, type EvalScopeDeclarations } from '../compiler/eval-check.js';
import { guard } from './context.js';
import { callableTree } from './callable.js';
import { finite, finiteArrayIterator, finiteAsync, inline, type CaptureAccessors } from './lowered.js';
import { iterateOn } from './iterate.js';
import { primaryModuleCallable, type ItemRecord } from './loader.js';

export const kernelHooks: NativeRuntimeHooks = {
  callables: (codebase, session) => callableTree(codebase as Record<string, ItemRecord>, session.runtime.frame),
  // Inherited callable namespaces are already in the child's codebase. Capturing them again creates duplicate
  // injected bindings and competes with their declarations in the opening. Ordinary lexical captures stay live.
  inline: (session, plan, values, accessors, origin) => inline(plan, values,
    Object.fromEntries(Object.entries(accessors).filter(([name]) => !Object.hasOwn(session.lam.codebase, name))) as CaptureAccessors, session.lam.codebase,
    undefined, session.runtime.frame, origin),
  iterateOn: (session, step, initial, ...args) => iterateOn(step as never, initial, ...args).inFrame(session.runtime.frame),
  finite: (source, label) => finite(source as Iterable<unknown>, label),
  finiteArrayIterator: (source, method, label) => finiteArrayIterator(source, method, label),
  finiteAsync: (source, label) => finiteAsync(source, label),
  guard: (id, fn, args) => guard(id, fn, args),
  analyze: (session, source, bindings) => analyzeEvalSnippet(source, evalDeclarations(session, bindings)),
  checkFields: (session, source, bindings) => checkEvalFields(source, evalDeclarations(session, bindings)),
  lowerRefinements: (session, source) => lowerEvalRefinements(source, evalDeclarations(session)),
};

function importOf(name: string, record: ItemRecord, session: NativeSession): EvalImport {
  const children = Object.entries(record.codebase).map(([child, item]) => importOf(child, item, session));
  if (record.kind === 'namespace') return { name, params: [], returns: 'null', async: false, kind: 'module', children };
  const describe = (type: string) => session.analysisCallableType(record, type);
  if (record.kind === 'module') {
    const exports = Object.entries(record.exports).filter(([key, spec]) => key !== 'default' && spec.kind === 'function')
      .map(([key, spec]) => ({ name: key, params: Object.entries(spec.kind === 'function' ? spec.args : {}).map(([raw, type]) =>
        ({ name: raw.replace(/\?$/, ''), type: describe(type), optional: raw.endsWith('?'), ...(spec.kind==='function'&&spec.rest===raw?{rest:true}:{}) })), returns: spec.kind === 'function' ? describe(spec.returns) : 'null',
        async: spec.kind === 'function' && spec.async, kind: 'TypeScript' as const, children: [] }));
    const main = primaryModuleCallable(record)?.spec;
    if (main?.kind === 'function') return { name, params: Object.entries(main.args).map(([raw, type]) =>
      ({ name: raw.replace(/\?$/, ''), type: describe(type), optional: raw.endsWith('?'), ...(main.rest===raw?{rest:true}:{}) })), returns: describe(main.returns), async: main.async,
      kind: 'TypeScript', children: [...exports, ...children] };
    return { name, params: [], returns: 'null', async: false, kind: 'module', children: [...exports, ...children] };
  }
  const params = Object.entries(record.args).map(([raw, type]) => ({ name: raw.replace(/\?$/, ''), type: describe(type), optional: raw.endsWith('?') }));
  if (record.subtype === 'directory-reducer') params.unshift({ name: 'folder', type: 'Folder', optional: false });
  return { name, params, returns: record.generic ? record.returns : describe(record.returns), async: true,
    kind: record.subtype === 'directory-reducer' ? 'directory reducer' : 'natural language', children,
    ...(record.generic ? { generic: { constraint: describe(record.generic.constraint) } } : {}) };
}

/** Describe a session's typed scope for the eval checker. */
export function evalDeclarations(session: NativeSession, bindings: readonly string[] = []): EvalScopeDeclarations {
  const lam = session.lam;
  const codebase = lam.codebase as Record<string, ItemRecord>;
  const types: Record<string, string> = { ...lam.typesSrc, ...session.analysisTypeAliases() };
  // Items of the folder may each define a type of the same name differently (two modules' own `Member`). The checker
  // has one namespace, so such a name cannot stand for either definition: it is declared as `any`.
  const own = new Set(Object.keys(types)), conflicting = new Set<string>(), typeScriptAliases = new Set<string>();
  const collect = (level: Record<string, ItemRecord>) => {
    for (const record of Object.values(level)) {
      if ('types' in record) for (const [name, text] of Object.entries(record.types)) {
        if (!Object.hasOwn(types, name)) {types[name] = text;if(record.kind==='module')typeScriptAliases.add(name);}
        else if (!own.has(name) && types[name] !== text) conflicting.add(name);
      }
      collect(record.codebase);
    }
  };
  collect(codebase);
  for (const name of conflicting) types[name] = 'any';
  const inputs = lam.type.kind === 'lambda' ?
    lam.type.params.fields.map(field => ({ name: field.name, type: formatType(field.type) })) : [];
  // A directory reducer's transaction injects a real Folder capability. Declaring
  // it as opaque `any` erased folder.file()'s FileHandle type when inferring the
  // parameters of an inline NL child. Use the intrinsic contract, just as for a
  // declared Folder parameter; never infer capabilities from a value's shape.
  if (lam.projectTransaction && !inputs.some(input => input.name === 'folder'))
    inputs.push({ name: 'folder', type: 'Folder' });
  return { types, typeScriptAliases:[...typeScriptAliases], scopeIdentity: session.runtime.options.seedId ?? String(session.runtime.frame?.adHocDepth ?? 0),
    inputs,
    locals: Object.entries(lam.letTypes).filter(([name]) => Object.hasOwn(lam.let, name))
      .map(([name, type]) => ({ name, type: formatType(type), mutable: true })),
    captures: Object.values(lam.captures ?? {}).map(cell => ({ name: cell.name, type: cell.type, mutable: cell.mutable })),
    imports: Object.entries(codebase).map(([name, record]) => importOf(name, record, session)),
    services: Object.keys(session.availableServices()),
    unavailableServices: Object.keys(session.runtime.services).filter(name => !Object.hasOwn(session.availableServices(), name)),
    serviceDeclarations: session.availableServiceDeclarations(),
    returns: lam.type.kind === 'lambda' ? formatType(lam.type.returns) : undefined,
    globals: session.runtime.environment.globalBindings,
    offeredTools: session.offeredToolNames(),
    checkUnknownBindings: session.runtime.options.checkEvalBindings,
    checkAwaitedFields: session.runtime.options.checkAwaitedFields,
    std: session.evalStdBindings.filter(name => !bindings.includes(name)),
    // decide, askBatch, and compressOutput have typed intrinsic declarations in scopeDeclarations.
    opaque: bindings.filter(name => name !== 'decide' && name !== 'askBatch' && name !== 'compressOutput' &&
      !inputs.some(item => item.name === name) &&
      !Object.hasOwn(lam.let, name) && !Object.values(lam.captures ?? {}).some(cell => cell.name === name) &&
      !Object.hasOwn(codebase, name) && !Object.hasOwn(session.availableServices(), name)) };
}
