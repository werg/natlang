/**
 * Type-checked analysis of one lambda `eval` snippet: the same plan machinery as project builds,
 * over a virtual program whose declarations describe the lambda's typed scope.
 */
import ts from 'typescript';
import { createVirtualProgram, EVAL_COMPILER_OPTIONS } from './host.js';
import { lowerTypedRefinementText } from './lower.js';
import { analyzeInlineLambdas, type InlineLambdaPlan, type InlineRebindSite, type NatlangDiagnostic } from './inline.js';
import { hexDigest } from '../native/hash.js';
import { formatTypeScript, parseTypeCached } from '../native/types.js';
import { NEURALESE_LITERAL_INTRINSIC, type GenericInstantiation, type NeuraleseLiteral, type NeuraleseReadout } from './neuralese.js';
import { ITERATE_ON_SIGNATURE, RESERVED_CALLABLE_PROPERTIES, STD_MODULE_FILE } from './intrinsics.js';

export type EvalImport = { name: string; params: { name: string; type: string; optional?: boolean; rest?: boolean }[];
  returns: string; async: boolean; kind: 'natural language' | 'TypeScript' | 'directory reducer' | 'module';
  children: EvalImport[];
  /** A representation-generic result: `returns` is its crisp instance, `constraint` what a call may instantiate it as. */
  generic?: { constraint: string } };

export type EvalScopeDeclarations = {
  /** Stable parent call identity keeps independently created inline functions distinct. */
  scopeIdentity?: string;
  types: Record<string, string>;
  /** Aliases owned by an ordinary TS module retain its exact synchronous/async contract. */
  typeScriptAliases?: readonly string[];
  inputs: { name: string; type: string }[];
  locals: { name: string; type: string; mutable: boolean }[];
  captures: { name: string; type: string; mutable: boolean }[];
  imports: EvalImport[];
  services?: string[];
  /** Known host ports excluded by this invocation’s authored service scope. */
  unavailableServices?: string[];
  /** Declarations of host services by name (TypeScript module text), so their methods and results are typed. */
  serviceDeclarations?: Record<string, string>;
  /** The call's return type: the type of the snippet's top-level return. */
  returns?: string;
  opaque?: string[];
  /** The standard library's combinators the eval has as built-ins, typed by their `@natlang/node/std` declarations. */
  std?: readonly string[];
  globals?: readonly string[];
  /** Names of native tools currently offered to this call, for targeted unbound-name recovery. */
  offeredTools?: readonly string[];
  /** Reject unknown runtime value names before executing any effects (default true). */
  checkUnknownBindings?: boolean;
  /** Reject unresolved Promise field reads before any effects (default true). */
  checkAwaitedFields?: boolean;
};

/** The snippet is checked as the body of the call it runs in, so a top-level return has the call's return type. */
const evalWrapperPrefix = (returns?: string) => `async function __natlang_scope()${returns ? `: Promise<${returns}>` : ''} {\n`;
const SCOPE_FILE = '/__natlang__/eval/scope.ts';
const SNIPPET_FILE = '/__natlang__/eval/snippet.ts';

/** Natlang type text to TypeScript declaration text. `Live<"T", ...>` keeps its TypeScript name when resolvable. */
export function typeScriptText(natlang: string, known: ReadonlySet<string>, semantic = true): string {
  // A natlang function type is awaited: its TypeScript result is a promise.
  if (semantic && natlang.includes('=>') && !natlang.includes('Live<')) {
    try { return formatTypeScript(parseTypeCached(natlang)); } catch { /* written as it is */ }
  }
  return natlang.replace(/Live<\s*"((?:[^"\\]|\\.)*)"(?:\s*,\s*"(?:[^"\\]|\\.)*")*\s*>/g, (_, text: string) => {
    const name = /^[A-Za-z_$][\w$]*/.exec(text)?.[0];
    return name && (known.has(name) || GLOBAL_TYPES.has(name)) ? text : 'any';
  });
}
const GLOBAL_TYPES = new Set(['Date', 'Map', 'Set', 'WeakMap', 'WeakSet', 'RegExp', 'Error', 'Promise', 'Uint8Array',
  'ArrayBuffer', 'Folder', 'FileHandle', 'Image', 'IterationTrajectory']);

function importType(item: EvalImport, known: ReadonlySet<string>): string {
  const params = item.params.map(parameter => `${parameter.rest ? '...' : ''}${parameter.name}${parameter.optional ? '?' : ''}: ${typeScriptText(parameter.type, known, item.kind!=='TypeScript')}`);
  const returns = typeScriptText(item.returns, known, item.kind!=='TypeScript');
  const children = item.children.map(child => `readonly ${child.name}: ${importType(child, known)}`);
  const members = children.length ? ` & { ${children.join('; ')} }` : '';
  if (item.kind === 'module') return `{ ${children.join('; ')} }`;
  if (item.kind === 'TypeScript' && !item.async) return `((${params.join(', ')}) => ${returns})${members}`;
  if (item.generic) return `NatlangGenericFunction<[${params.join(', ')}], ${typeScriptText(item.generic.constraint, known)}, ${returns}>${members}`;
  return `NatlangFunction<[${params.join(', ')}], ${returns}>${members}`;
}

/** Declarations for the virtual scope file. */
export function scopeDeclarations(scope: EvalScopeDeclarations, iterationHelper?: string): string {
  const known = new Set(Object.keys(scope.types));
  const lines: string[] = [];
  for (const [name, text] of Object.entries(scope.types)) lines.push(`type ${name} = ${typeScriptText(text, known, !scope.typeScriptAliases?.includes(name))};`);
  for (const input of scope.inputs) lines.push(`declare const ${input.name}: ${typeScriptText(input.type, known)};`);
  for (const local of scope.locals) lines.push(`declare ${local.mutable ? 'let' : 'const'} ${local.name}: ${typeScriptText(local.type, known)};`);
  for (const capture of scope.captures) lines.push(`declare ${capture.mutable ? 'let' : 'const'} ${capture.name}: ${typeScriptText(capture.type, known)};`);
  for (const item of scope.imports) lines.push(`declare const ${item.name}: ${importType(item, known)};`);
  for (const name of scope.services ?? []) {
    const declaration = scope.serviceDeclarations?.[name];
    if (name === 'neuralese') lines.push('declare const neuralese: Readonly<{ read<T>(value: Neuralese<T>): Promise<T> }>;');
    else if (declaration !== undefined) lines.push(serviceNamespace(name, declaration));
    else lines.push(`declare const ${name}: any;`);
  }
  for (const name of scope.opaque ?? []) lines.push(`declare const ${name}: any;`);
  const taken = new Set([...scope.inputs, ...scope.locals, ...scope.captures, ...scope.imports].map(item => item.name)
    .concat(scope.services ?? [], scope.opaque ?? []));
  const std = (scope.std ?? []).filter(name => /^[A-Za-z_$][\w$]*$/.test(name) && !taken.has(name));
  for (const name of std) lines.push(`declare const ${name}: typeof import(${JSON.stringify(STD_MODULE_FILE.replace(/\.d\.ts$/, ''))}).${name};`);
  const explicit = new Set([...taken, ...std]);
  for (const name of scope.globals ?? []) if (/^[A-Za-z_$][\w$]*$/.test(name) && !explicit.has(name) && !standardValueBindings().has(name))
    lines.push(`declare const ${name}: any;`);
  if (iterationHelper) lines.push(`declare function ${iterationHelper}${ITERATE_ON_SIGNATURE};`);
  const named = new Set([...explicit]);
  if (!named.has('decide')) lines.push('declare function decide<A extends unknown[], T>(fn: (...args: A) => Promise<T>, ...args: A): ' +
    'Promise<{ value: T; probabilities: { value: T; probability: number }[]; confidence: number; scored: boolean }>;');
  if (!named.has('askBatch')) lines.push('declare function askBatch(prompts: readonly unknown[], options?: { concurrency?: number; instruction?: unknown; representation?: "auto" | "text" | "crisp" | "neuralese"; onCall?: (event: any) => void }): Promise<any[]>;');
  if (!named.has('compressOutput')) lines.push('declare function compressOutput(input: unknown, query?: unknown, options?: { mode?: "auto" | "native" | "nl"; representation?: "auto" | "text" | "crisp" | "neuralese"; tool?: string; resolveHandle?: (handle: string) => unknown; chunkChars?: number; concurrency?: number; onCall?: (event: any) => void }): Promise<any>;');
  // The runtime writes a model-written Neuralese literal as this call; its contextual type types it.
  lines.push(`declare function ${NEURALESE_LITERAL_INTRINSIC}<T>(id: string, constant?: true, sourceOccurrence?: string): T;`);
  // ...and a model-written soft function body, the whole template of `nl.with({ … })`...``, as this one.
  lines.push(`declare namespace ${NEURALESE_LITERAL_INTRINSIC} { function body(id: string, constant?: true, sourceOccurrence?: string): NeuraleseBody; }`);
  return lines.join('\n') + '\n';
}

/**
 * A service's declaration as the runtime holds it (`declare namespace name { … }` or `declare const name: …`), or
 * module text, wrapped as an ambient namespace. Imports are dropped: what they name resolves in the scope file or stays
 * unresolved, which the checker treats as unknown.
 */
function serviceNamespace(name: string, declaration: string): string {
  const body = declaration.split('\n').filter(line => !/^\s*import\s/.test(line)).join('\n');
  const namespace = /^\s*declare (?:namespace|const) /.test(body) ? body.trim() :
    `declare namespace ${name} {\n${body.replace(/^(\s*export\s+)declare\s+/gm, '$1')}\n}`;
  // A declaration that exports a constant named after the service (`export const calendar: CalendarService`) says the
  // service is that value: the binding takes the constant's type, and the declaration's other names stay its types.
  const own = new RegExp(`^\\s*export\\s+(?:declare\\s+)?const\\s+${name}\\s*:`, 'm');
  if (!namespace.startsWith(`declare namespace ${name} `) || !own.test(namespace)) return namespace;
  const types = `__natlang_service_${name}`;
  return `${namespace.replace(`declare namespace ${name} `, `declare namespace ${types} `)}\ndeclare const ${name}: typeof ${types}.${name};`;
}

/**
 * The snippet with `refine<Is<T, "p">>(value)` / `assume<R>(value)` in their predicate form (lower.ts
 * lowerTypedRefinementText), typed against this call's scope; unchanged when it has none.
 */
export function lowerEvalRefinements(source: string, scope: EvalScopeDeclarations): string {
  if (!/(?<![.\w$])(?:refine|assume)\s*</.test(source)) return source;
  const prefix = evalWrapperPrefix(scope.returns === undefined ? undefined : typeScriptText(scope.returns, new Set(Object.keys(scope.types))));
  const program = createVirtualProgram({ [SCOPE_FILE]: scopeDeclarations(scope), [SNIPPET_FILE]: `${prefix}${source}\n}\n` }, EVAL_COMPILER_OPTIONS);
  return lowerTypedRefinementText(program, program.getSourceFile(SNIPPET_FILE)!, source, prefix.length);
}

/**
 * Analyze `nl` expressions in an eval snippet. Spans in the returned plans and diagnostics are
 * relative to the snippet text.
 */
export function analyzeEvalSnippet(source: string, scope: EvalScopeDeclarations): { plans: InlineLambdaPlan[];
  diagnostics: NatlangDiagnostic[]; neuralese: NeuraleseLiteral[]; readouts: NeuraleseReadout[]; rebinds: InlineRebindSite[];
  instantiations: GenericInstantiation[] } {
  const prefix = evalWrapperPrefix(scope.returns === undefined ? undefined : typeScriptText(scope.returns, new Set(Object.keys(scope.types))));
  const virtualProgram = (text: string, iterationHelper?: string) => createVirtualProgram({
    [SCOPE_FILE]: scopeDeclarations(scope, iterationHelper), [SNIPPET_FILE]: `${prefix}${text}\n}\n` }, EVAL_COMPILER_OPTIONS);
  let analyzedSource = source;
  let program = virtualProgram(analyzedSource);
  // The eval lowerer makes `fn.iterateOn(initial)` equivalent to the typed free intrinsic.
  // Mirror that equivalence for type analysis only when the receiver is a callable without its own
  // declared `iterateOn` method. A declared custom method keeps its actual result type.
  if (/\.\s*iterateOn\b/.test(source)) {
    const initialSnippet = program.getSourceFile(SNIPPET_FILE)!;
    const checker = program.getTypeChecker();
    const helperNames = new Set([...scope.inputs, ...scope.locals, ...scope.captures, ...scope.imports]
      .map(item => item.name).concat(scope.services ?? [], scope.opaque ?? [], Object.keys(scope.types)));
    let ordinal = 0, helper = '';
    do { helper = `__i${String(ordinal++).padStart(6, '0')}`; } while (source.includes(helper) || helperNames.has(helper));
    const edits: { start: number; end: number; text: string }[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) &&
          node.expression.name.text === 'iterateOn' && !ts.isTaggedTemplateExpression(node.expression.expression)) {
        const receiver = node.expression.expression;
        const declaredMethod = checker.getSymbolAtLocation(node.expression.name);
        const receiverType = checker.getTypeAtLocation(receiver);
        const isOpaque = (receiverType.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0;
        const callable = checker.getSignaturesOfType(receiverType, ts.SignatureKind.Call).length > 0;
        if (!declaredMethod && !isOpaque && callable) {
          const start = receiver.getStart(initialSnippet), end = node.arguments.pos;
          const generic = node.typeArguments?.length ? `<${node.typeArguments.map(item => item.getText(initialSnippet)).join(', ')}>` : '';
          const replacement = `${helper}${generic}(${receiver.getText(initialSnippet)},`;
          const original = source.slice(start - prefix.length, end - prefix.length);
          if (replacement.length <= original.length)
            edits.push({ start: start - prefix.length, end: end - prefix.length,
              text: replacement + ' '.repeat(original.length - replacement.length) });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(initialSnippet);
    if (edits.length) {
      for (const edit of edits.sort((a, b) => b.start - a.start))
        analyzedSource = analyzedSource.slice(0, edit.start) + edit.text + analyzedSource.slice(edit.end);
      program = virtualProgram(analyzedSource, helper);
    }
  }
  const snippet = program.getSourceFile(SNIPPET_FILE)!;
  const scopeFile = program.getSourceFile(SCOPE_FILE)!;
  const inputs = new Set(scope.inputs.map(input => input.name));
  const { plans, diagnostics, neuralese, readouts, rebinds, instantiations } = analyzeInlineLambdas(program, [snippet], {
    sourceRevision: hexDigest(`${scope.scopeIdentity ?? ''}\0${source}`),
    scopeFiles: [scopeFile], displayPath: () => 'eval', recursiveTypes: true,
    classify: declaration => declaration.getSourceFile() === scopeFile ?
      (ts.isVariableDeclaration(declaration) && ts.isIdentifier(declaration.name) && inputs.has(declaration.name.text) ? 'input' : 'local') :
      isSnippetTopLevel(declaration) ? 'local' : 'block',
  });
  const offset = prefix.length;
  const shift = <T extends { start: number; end: number; line: number }>(item: T): T =>
    ({ ...item, start: item.start - offset, end: item.end - offset, line: Math.max(1, item.line - 1) });
  return { plans: plans.map(plan => ({ ...plan, sourceSpan: shift(plan.sourceSpan),
    templateSpan: shift(plan.templateSpan),
    interpolations: plan.interpolations.map(item => ({ ...item, sourceSpan: shift(item.sourceSpan) })),
    captures: plan.captures.map(capture => ({ ...capture, mentionSpan: capture.mentionSpan - offset })) })),
    diagnostics: diagnostics.map(shift), neuralese: neuralese.map(shift), readouts: readouts.map(item => ({ ...shift(item),
      ...(item.callback ? { callback: { start: item.callback.start - offset, end: item.callback.end - offset } } : {}) })),
    rebinds: rebinds.map(site => ({ ...site, start: site.start - offset, end: site.end - offset,
      templateStart: site.templateStart - offset, templateEnd: site.templateEnd - offset })),
    instantiations: instantiations.map(shift) };
}

/**
 * Reads of a field the value's declared type does not have (`entry.content` where `EntryRecord` has no `content`).
 * Such a read is `undefined` at run time, which code then takes for "none" and acts on. Only declared types count: a
 * named type of the program, a service or the eval, or the declared type of a call input or service. A local whose
 * type the runtime inferred from its value may lack optional fields its source had, so its anonymous type is not
 * held against a read, nor is a field one member of a union declares. Writes are not checked.
 */
export function checkEvalFields(source: string, scope: EvalScopeDeclarations): NatlangDiagnostic[] {
  const prefix = evalWrapperPrefix(scope.returns === undefined ? undefined : typeScriptText(scope.returns, new Set(Object.keys(scope.types))));
  const program = createVirtualProgram({ [SCOPE_FILE]: scopeDeclarations(scope), [SNIPPET_FILE]: `${prefix}${source}\n}\n` }, EVAL_COMPILER_OPTIONS);
  const snippet = program.getSourceFile(SNIPPET_FILE)!, scopeFile = program.getSourceFile(SCOPE_FILE)!;
  const checker = program.getTypeChecker();
  const inferred = new Set([...scope.locals, ...scope.captures].map(item => item.name));
  const declared = (declaration: ts.Declaration): boolean => {
    const file = declaration.getSourceFile();
    if (file === snippet) return ts.isTypeAliasDeclaration(declaration) || ts.isInterfaceDeclaration(declaration) ||
      !!ts.findAncestor(declaration, node => ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node));
    if (file !== scopeFile) return false;
    const variable = ts.findAncestor(declaration, ts.isVariableDeclaration);
    return !(variable && ts.isIdentifier(variable.name) && inferred.has(variable.name.text));
  };
  const declaredType = (type: ts.Type): boolean => {
    const symbol = type.aliasSymbol ?? type.getSymbol();
    return !!symbol?.declarations?.length && symbol.declarations.every(declared);
  };
  const found: NatlangDiagnostic[] = [];
  const at = (node: ts.Node, code: NatlangDiagnostic['code'], message: string) => {
    const start = node.getStart(snippet), location = snippet.getLineAndCharacterOfPosition(start);
    found.push({ code, severity: 'error', file: 'eval', start: start - prefix.length, end: node.getEnd() - prefix.length,
      line: Math.max(1, location.line), column: location.character + 1, message });
  };
  // Promise is declared by the standard library, not the program's scope file. Excluding it below once
  // silently admitted `const row = readSlot(id); row.panelId`, then executed the read and branched on undefined.
  // Detect the actual checker-known awaitable without changing semantic callable types or ordinary sync values.
  const unawaited = new Set<ts.Node>();
  const visitAwaited = (node: ts.Node): void => {
    if (scope.checkAwaitedFields !== false && (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))) {
      const receiver = checker.getNonNullableType(checker.getTypeAtLocation(node.expression));
      const awaited = checker.getAwaitedType(receiver);
      const name = ts.isPropertyAccessExpression(node) ? node.name.text :
        node.argumentExpression && (ts.isStringLiteral(node.argumentExpression) || ts.isNumericLiteral(node.argumentExpression)) ? node.argumentExpression.text : undefined;
      if (awaited && awaited !== receiver && !(receiver.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) &&
          name !== undefined && !checker.getPropertyOfType(receiver, name)) {
        unawaited.add(node);
        at(node, 'undeclared-field', `${node.expression.getText(snippet)} is an unresolved Promise; await it before reading ${name === undefined ? 'a result field' : name}.`);
      }
    }
    ts.forEachChild(node, visitAwaited);
  };
  visitAwaited(snippet);
  // decide(fn, ...) answers a decision record; its answer is .value. Comparing the record itself with an answer
  // (`verb === "create_booking"`, `switch (verb) { case "create_booking": ... }`) is never true, so every branch is
  // silently skipped (held-v2 row 91: task text wrote `const verb = await decide(...)` and branched on verb).
  const isDecision = (node: ts.Expression): boolean => {
    const type = checker.getNonNullableType(checker.getTypeAtLocation(node));
    return ['value', 'probabilities', 'confidence', 'scored'].every(name => !!checker.getPropertyOfType(type, name));
  };
  const decisionCompare = (node: ts.Expression) => at(node, 'decision-compare',
    `${node.getText(snippet)} is the decision record that decide(...) returns, not its answer: compare ${node.getText(snippet)}.value.`);
  const nestedExports = new Map<string, string[]>();
  const moduleNames = new Set<string>();
  const indexImports = (items: readonly EvalImport[], prefixPath: string) => {
    for (const item of items) {
      const fullPath = prefixPath ? `${prefixPath}.${item.name}` : item.name;
      if (item.kind === 'module') moduleNames.add(fullPath);
      if (prefixPath && item.kind !== 'module') {
        const list = nestedExports.get(item.name) ?? [];
        if (!list.includes(fullPath)) list.push(fullPath);
        nestedExports.set(item.name, list);
      }
      if (item.children.length) indexImports(item.children, fullPath);
    }
  };
  indexImports(scope.imports, '');
  const comparisons = new Set<ts.Node>();
  for (const diagnostic of program.getSemanticDiagnostics(snippet)) {
    if ([2304, 2552, 18004, 2662, 2663, 2693, 1361, 1362].includes(diagnostic.code) && diagnostic.start !== undefined) {
      const node = innermostNode(snippet, diagnostic.start);
      if (node && ts.isIdentifier(node) && isRuntimeName(node)) {
        if (scope.unavailableServices?.includes(node.text))
          at(node, 'callable-scope', `${node.text} is a host service unavailable in this call's authored scope. Use the call's admitted inputs and callables instead.`);
        else if (scope.checkUnknownBindings !== false) {
          if (scope.offeredTools?.includes(node.text)) {
            const hasFolder = scope.inputs.some(input => input.name === 'folder') ||
              (scope.services ?? []).includes('folder') ||
              scope.locals.some(local => local.name === 'folder');
            at(node, 'unbound-name', hasFolder
              ? `${node.text} is a tool, not an eval function; call the ${node.text} tool directly or use await folder.file("...").readText() in eval.`
              : `${node.text} is a tool, not an eval function; call the ${node.text} tool directly.`);
          } else {
            let insideTemplate = false;
            for (let cur: ts.Node | undefined = node.parent; cur; cur = cur.parent) {
              if (ts.isTemplateSpan(cur)) { insideTemplate = true; break; }
              if (ts.isFunctionLike(cur) || ts.isBlock(cur)) break;
            }
            const isDirectCall = ts.isCallExpression(node.parent) && node.parent.expression === node;
            const qualifiedMatches = (!insideTemplate || isDirectCall) ? nestedExports.get(node.text) : undefined;
            const preferredMatch = qualifiedMatches?.slice().sort((a, b) => a.length - b.length)[0];
            at(node, 'unbound-name', preferredMatch
              ? `${node.text} is exported on a mounted helper module, not a bare global; call ${preferredMatch}(...) instead.`
              : insideTemplate
                ? `${node.text} is not bound in eval because \`\${${node.text}}\` inside a JS template literal (\`...\`) is evaluated as TypeScript; for literal shell/config text escape it as \`\\\${${node.text}}\` or join single-quoted lines with '\\n'.`
                : `${node.text} is not bound in this call's eval scope. Use its admitted inputs, callables and services, or declare the value before using it.`);
          }
        }
      }
    }
    if (diagnostic.code === 2349 && diagnostic.start !== undefined) {
      let node: ts.Node | undefined = innermostNode(snippet, diagnostic.start);
      while (node && !ts.isCallExpression(node)) node = node.parent;
      if (node && ts.isCallExpression(node)) {
        const parts: string[] = [];
        let cur: ts.Expression = node.expression;
        while (ts.isPropertyAccessExpression(cur)) {
          parts.unshift(cur.name.text);
          cur = cur.expression;
        }
        const rootId = ts.isIdentifier(cur) ? cur : undefined;
        if (rootId) {
          parts.unshift(rootId.text);
          const calleePath = parts.join('.');
          const rootSym = checker.getSymbolAtLocation(rootId);
          const fromScope = !!rootSym?.declarations?.length &&
            rootSym.declarations.every(decl => decl.getSourceFile() === scopeFile);
          if (fromScope && moduleNames.has(calleePath)) {
            const calleeType = checker.getNonNullableType(checker.getTypeAtLocation(node.expression));
            const props = checker.getPropertiesOfType(calleeType);
            const callableMembers = props
              .filter(prop => checker.getTypeOfSymbolAtLocation(prop, node.expression).getCallSignatures().length > 0)
              .map(prop => prop.name);
            if (callableMembers.length) {
              const examples = callableMembers.slice(0, 4).map(m => `${calleePath}.${m}(...)`).join(', ');
              at(node.expression, 'callable-scope',
                `${calleePath} is a helper module, not a function; call one of its exports instead: ${examples}.`);
            } else if (props.length) {
              const examples = props.slice(0, 4).map(p => `${calleePath}.${p.name}`).join(', ');
              at(node.expression, 'callable-scope',
                `${calleePath} is a helper module, not a function; call a function inside one of its exports instead: ${examples}.`);
            }
          }
        }
      }
      continue;
    }
    if ((diagnostic.code === 2367 || diagnostic.code === 2678) && diagnostic.start !== undefined) {
      let node: ts.Node | undefined = innermostNode(snippet, diagnostic.start);
      while (node && !ts.isBinaryExpression(node) && !ts.isCaseClause(node)) node = node.parent;
      if (!node) continue;
      const key = ts.isCaseClause(node) ? node.parent.parent : node;
      if (comparisons.has(key)) continue;
      const sides = ts.isBinaryExpression(node) ? [node.left, node.right] : [node.parent.parent.expression];
      const decision = sides.find(isDecision);
      if (decision) { comparisons.add(key); decisionCompare(decision); }
      continue;
    }
    if ((diagnostic.code !== 2339 && diagnostic.code !== 2551) || diagnostic.start === undefined) continue;
    const name = findNode(snippet, diagnostic.start);
    const access = name?.parent;
    if (!name || !access || !ts.isPropertyAccessExpression(access) || access.name !== name || unawaited.has(access)) continue;
    if (ts.isBinaryExpression(access.parent) && access.parent.left === access &&
        access.parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && access.parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment) continue;
    const receiver = checker.getNonNullableType(checker.getTypeAtLocation(access.expression));
    // A callable has the runtime's intrinsic members (iterateOn, in, with) whatever its declared type lists.
    if (RESERVED_CALLABLE_PROPERTIES.has(name.text) && receiver.getCallSignatures().length) continue;
    const members = receiver.isUnion() ? receiver.types : [receiver];
    if (!members.length || !members.every(declaredType)) continue;
    // A field one member of a union declares is how code tells the members apart (`if (result.error)`): reading it is
    // the test, as at run time, where the guard lets it through.
    if (members.some(member => checker.getPropertyOfType(member, name.text))) continue;
    const fields = members.map(member => {
      const names = checker.getPropertiesOfType(member).map(property => property.name);
      return `${checker.typeToString(member)} has ${names.length ? names.join(', ') : 'no fields'}`;
    }).join('; ');
    const start = access.name.getStart(snippet), end = access.name.getEnd();
    const location = snippet.getLineAndCharacterOfPosition(start);
    found.push({ code: 'undeclared-field', severity: 'error', file: 'eval', start: start - prefix.length, end: end - prefix.length,
      line: Math.max(1, location.line), column: location.character + 1,
      message: `${access.expression.getText(snippet)} has no field ${name.text}: ${fields}. Read the field that holds what you need.` });
  }
  return found;
}

/** The innermost node of any kind at `position`. */
function innermostNode(file: ts.SourceFile, position: number): ts.Node | undefined {
  let found: ts.Node | undefined;
  const visit = (node: ts.Node): void => {
    if (position < node.getStart(file) || position >= node.getEnd()) return;
    found = node;
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

/** The innermost identifier at `position`. */
function findNode(file: ts.SourceFile, position: number): ts.Identifier | undefined {
  let found: ts.Identifier | undefined;
  const visit = (node: ts.Node): void => {
    if (position < node.getStart(file) || position >= node.getEnd()) return;
    if (ts.isIdentifier(node)) found = node;
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

function isSnippetTopLevel(declaration: ts.Declaration): boolean {
  let current: ts.Node = declaration;
  while (current.parent) {
    const parent: ts.Node = current.parent;
    if (ts.isBlock(parent) && parent.parent && ts.isFunctionDeclaration(parent.parent) && parent.parent.name?.text === '__natlang_scope')
      return true;
    if (ts.isBlock(parent) || ts.isFunctionLike(parent)) return false;
    current = parent;
  }
  return false;
}

export const EVAL_OPTIONS = EVAL_COMPILER_OPTIONS;

/** Type names are erased; typeof an unbound identifier is a legal JavaScript existence probe. */
function isRuntimeName(node: ts.Identifier): boolean {
  let expression: ts.Node = node;
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (erasedTypeNode(parent)) return false;
    if (ts.isParenthesizedExpression(parent) || ts.isAsExpression(parent) || ts.isTypeAssertionExpression(parent) ||
        ts.isNonNullExpression(parent) || ts.isSatisfiesExpression(parent)) expression = parent;
    else break;
  }
  if (ts.isTypeOfExpression(expression.parent) && expression.parent.expression === expression) return false;
  return !ts.findAncestor(node, erasedTypeNode);
}

function erasedTypeNode(node: ts.Node): boolean {
  if (!ts.isTypeNode(node)) return false;
  // A class extends expression executes; interface heritage and implements clauses are erased.
  if (ts.isExpressionWithTypeArguments(node) && ts.isHeritageClause(node.parent) &&
      node.parent.token === ts.SyntaxKind.ExtendsKeyword &&
      (ts.isClassDeclaration(node.parent.parent) || ts.isClassExpression(node.parent.parent))) return false;
  return true;
}

// Keep only names, never a compiler Program/AST. Existing ES/intrinsic value declarations retain their precise types.
let standardBindings: ReadonlySet<string> | undefined;
function standardValueBindings(): ReadonlySet<string> {
  if (!standardBindings) {
    const file = '/__natlang__/eval/global-bindings.ts';
    const program = createVirtualProgram({ [file]: '' });
    standardBindings = new Set(program.getTypeChecker().getSymbolsInScope(program.getSourceFile(file)!,
      ts.SymbolFlags.Value | ts.SymbolFlags.Alias).map(symbol => symbol.name));
  }
  return standardBindings;
}
