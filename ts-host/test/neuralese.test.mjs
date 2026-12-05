import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createNativeStateFixturePort } from './fixtures/native-state-port.mjs';
import { nativeStateFixture } from './fixtures/native-state.mjs';
import { parseType, formatType, fitsType, TypeEnv, TypeSyntaxError } from '../dist/native/types.js';
import { coerce, Reject } from '../dist/native/values.js';
import { MemoryNeuraleseStore } from '../dist/native/neuralese-store.js';
import { hexDigest } from '../dist/native/hash.js';
import { decodeTurnValue, encodeMessages, isNeuraleseRef, neuraleseRef, neuraleseSentinel, partsToText,
  sourceWithLiteralCalls, textToParts, writeLiterals } from '../dist/native/neuralese.js';
import { analyzeEvalSnippet } from '../dist/compiler/eval-check.js';
import { createVirtualProgram } from '../dist/compiler/host.js';
import { compileScopeSnippet, SCOPE_RUNTIME_PRELUDE } from '../dist/compiler/scope.js';
import ts from 'typescript';
import { compileModule } from '../dist/runtime/modules.js';
import { arrayToStringNeuralese, concatNeuralese, joinNeuralese, mapNeuraleseReadout, readNeuraleseIfReference } from '../dist/runtime/lowered.js';
import { readNeuraleseForCurrentTask } from '../dist/neuralese/combinators.js';

// These coercion fixtures stub snapshot/output handling to observe exact object
// identity and effects. Use the runtime's real promise observer for emitted calls.
const preludeFile = ts.createSourceFile('scope-prelude.ts', SCOPE_RUNTIME_PRELUDE, ts.ScriptTarget.ES2022, true);
const ownershipStatement = preludeFile.statements.find(statement => ts.isVariableStatement(statement) &&
  statement.declarationList.declarations.some(declaration => ts.isIdentifier(declaration.name) && declaration.name.text === '__natlang_own'));
assert.ok(ownershipStatement);
const ownershipPrelude = ts.transpileModule(ownershipStatement.getText(preludeFile),
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
function scopeFunction(...parameters) {
  const body = parameters.pop();
  return new Function(...parameters, `${ownershipPrelude}\n${body}`);
}
import { NativeToolAgent } from '../dist/native/agent.js';
import { createNatlangRuntime, iterateOn } from '../dist/platform/node.js';
import { defineNatlang } from '../dist/runtime/callable.js';
import { IterationLimitError } from '../dist/runtime/iterate.js';
import { session as open } from './support/natlang.mjs';

const standIn = (width = 8) => {
  const store = new MemoryNeuraleseStore();
  return { store, port: createNativeStateFixturePort(store) };
};

test('Neuralese<T> parses, formats and fits by element and dialect', () => {
  const plan = parseType('Neuralese<{ steps: string[] }>');
  assert.deepEqual(plan, { kind: 'neuralese', dialect: 'DefaultDialect',
    element: { kind: 'record', fields: [{ name: 'steps', optional: false, type: { kind: 'list', element: { kind: 'prim', name: 'string' } } }] } });
  assert.equal(formatType(plan), 'Neuralese<{ steps: string[] }>');
  const tagged = parseType('Neuralese<string, "nd:natlang@1">');
  assert.equal(tagged.dialect, 'nd:natlang@1');
  assert.equal(formatType(tagged), 'Neuralese<string, "nd:natlang@1">');
  assert.equal(formatType(parseType('Neuralese<(t: string) => number>')), 'Neuralese<(t: string) => number>');
  assert.ok(fitsType(parseType('Neuralese<"a">'), parseType('Neuralese<string>')));
  assert.ok(!fitsType(parseType('Neuralese<string>'), parseType('string')), 'a soft value is not a T');
  assert.ok(!fitsType(parseType('string'), parseType('Neuralese<string>')), 'a T is not a soft value');
  assert.ok(!fitsType(tagged, parseType('Neuralese<string>')), 'dialects do not unify');
});

test('nested Neuralese types and recursive function types are rejected; recursive data is not', () => {
  assert.throws(() => parseType('Neuralese<Neuralese<string>>'), /neuralese-nested/);
  const env = new TypeEnv({ Soft: parseType('Neuralese<string>') });
  assert.throws(() => env.checkNames(parseType('Neuralese<Soft>')), /neuralese-nested/);
  assert.throws(() => new TypeEnv({ F: parseType('(f: F) => string') }), error =>
    error instanceof TypeSyntaxError && /type-recursive-function/.test(error.message));
  assert.throws(() => new TypeEnv({ A: parseType('(b: B) => string'), B: parseType('{ f: A }') }), /type-recursive-function/);
  assert.doesNotThrow(() => new TypeEnv({ Tree: parseType('{ label: string, children: Tree[] }') }));
});

test('callable input records use structural views while result and capture records stay closed', () => {
  const env = new TypeEnv();
  const view = parseType('{ question: { instructions: string }, state: { conversation: { speaker: string; text: string }[] } }');
  const supplied = { question: { instructions: 'Judge.', type: 'noul' },
    state: { conversation: [{ speaker: 'customer', text: 'Help.' }], account_summary: { open: true } }, source_path: 'jobs/question.json' };
  assert.deepEqual(coerce(supplied, view, env, 'input', { preserveRecordExtras: true }), supplied,
    'a callable receives the complete object value the caller passed');
  assert.throws(() => coerce(supplied, view, env, 'input'), /unknown-field/,
    'closed output/capture coercion remains the default');
  assert.throws(() => coerce({ question: { instructions: 'Judge.' } }, view, env, 'input', { preserveRecordExtras: true }), /type-mismatch/,
    'required declared nested fields are still checked');
  assert.throws(() => coerce({ question: { instructions: 7, type: 'noul' },
    state: { conversation: [] } }, view, env, 'input', { preserveRecordExtras: true }), /type-mismatch/,
  'declared field types are still checked');
  assert.equal(coerce(5, parseType('number'), env, 'input', { preserveRecordExtras: true }), 5,
    'the input policy does not alter primitive arguments');
  let getterCalls = 0;
  const withGetter = { question: { instructions: 'Judge.' }, state: { conversation: [] } };
  Object.defineProperty(withGetter, 'source_path', { enumerable: true, get() { getterCalls++; return 'jobs/question.json'; } });
  const copied = coerce(withGetter, view, env, 'input', { preserveRecordExtras: true });
  assert.equal(getterCalls, 1, 'each enumerable input property is read once during coercion');
  assert.equal(copied.source_path, 'jobs/question.json');
  assert.equal(getterCalls, 1, 'the copied extra is a value, not the original getter');
});

test('two-generic nl.with schemas compile through eval and module paths without typing child inputs', () => {
  const source = `const integration = nl.with<CaptureRecord, string>({ notes: input.priorNotes, text: input.text,
    context: input.decisionContext, pass: input.passName, constraint: input.passConstraint })\`Integrate.\`;
    return integration({ notes: input.priorNotes, text: input.text, context: input.decisionContext,
      pass: input.passName, constraint: input.passConstraint });`;
  const inputType = '{ priorNotes: Neuralese<string>; text: string; decisionContext: string; passName: string; passConstraint: string }';
  const captureType = '{ notes: Neuralese<string>; text: string; context: string; pass: string; constraint: string }';
  const scope = { types: { CaptureRecord: captureType }, inputs: [{ name: 'input', type: inputType }],
    locals: [], captures: [], imports: [], returns: 'Promise<string>' };
  const evalAnalysis = analyzeEvalSnippet(source, scope);
  assert.deepEqual(evalAnalysis.diagnostics, []);
  assert.equal(evalAnalysis.plans.length, 1);
  assert.deepEqual(evalAnalysis.plans[0].parameters.map(parameter => parameter.name), ['input']);
  assert.deepEqual(evalAnalysis.plans[0].captures.map(capture => capture.name), ['notes', 'text', 'context', 'pass', 'constraint']);
  const compiledEval = compileScopeSnippet(source, { inputBindings: ['input'], neuralese: true,
    analyze: text => analyzeEvalSnippet(text, scope) });
  assert.equal(compiledEval.ok, true, JSON.stringify(compiledEval.diagnostics));
  assert.match(compiledEval.program, /integration/);

  const module = compileModule({ kind: 'module', id: 'two-generic-nl-with', name: 'captureSchema', source: 'captureSchema.ts', revision: 'r1',
    text: `type CaptureRecord = ${captureType};
      export async function integrate(input: ${inputType}) {
        const integration = nl.with<CaptureRecord, string>({ notes: input.priorNotes, text: input.text,
          context: input.decisionContext, pass: input.passName, constraint: input.passConstraint })\`Integrate.\`;
        return integration({ notes: input.priorNotes, text: input.text, context: input.decisionContext,
          pass: input.passName, constraint: input.passConstraint });
      }`, types: {}, exports: {}, imports: [], codebase: {} }, {});
  assert.match(module, /integration/);
  assert.match(module, /priorNotes/);
});

test('native state references check against Neuralese types without touching the payload', () => {
  const env = new TypeEnv({ Plan: parseType('{ steps: string[] }') });
  const id = 'nzs1_' + 'a'.repeat(52);
  const ref = neuraleseRef('Neuralese<Plan>', id);
  assert.equal(coerce(ref, parseType('Neuralese<Plan>'), env), ref);
  assert.throws(() => coerce(ref, parseType('Neuralese<string>'), env), Reject);
  assert.throws(() => coerce(ref, parseType('Plan'), env), Reject, 'a reference is not the value');
  assert.throws(() => coerce({ steps: [] }, parseType('Neuralese<Plan>'), env), Reject);
  const fromMarker = coerce(neuraleseSentinel(id), parseType('Neuralese<Plan>'), env);
  assert.ok(isNeuraleseRef(fromMarker));
  assert.deepEqual(fromMarker.$neuralese, { type: 'Neuralese<Plan>', id });
});

test('the native archive store deduplicates state, pins and collects its exact artifact', async () => {
  const { store, port } = standIn();
  const a = await port.write('remember the plan');
  const b = await port.write('remember the plan');
  assert.match(a.id, /^nzs1_[a-z2-7]{52}$/);
  assert.equal(a.id, b.id);
  const artifact = await store.getNativeState(a.id);
  assert.equal(artifact.metadata.text, 'remember the plan');
  assert.deepEqual(artifact.tensors.embeddings.shape, [2, 2]);
  const other = await port.write('something else');
  await store.pin(other.id);
  assert.deepEqual(await store.collect(new Set()), [a.id]);
  assert.ok(await store.has(other.id));
  await store.unpin(other.id);
  assert.deepEqual(await store.collect(new Set()), [other.id]);
  await assert.rejects(() => store.putNativeState({ ...nativeStateFixture(), tensors: {
    ...nativeStateFixture().tensors, embeddings: { dtype: 'F32', shape: [2, 2], data: new Uint8Array(3) } } }), /tensor/);
});

test('literals move between marker text, conversation text, content parts and compiled source', async () => {
  const { port } = standIn();
  const written = await writeLiterals('const p: Neuralese<Plan> = <|neuralese|>keep it short<|/neuralese|>; return p;', port);
  assert.equal(written.blocks.length, 1);
  const id = written.blocks[0].id;
  assert.equal(written.text, `const p: Neuralese<Plan> = ${neuraleseSentinel(id)}; return p;`);
  const parts = textToParts(written.text);
  assert.deepEqual(parts.map(part => part.type), ['text', 'native_state', 'text']);
  assert.equal(partsToText(parts), written.text);
  assert.equal(sourceWithLiteralCalls(written.text), `const p: Neuralese<Plan> = __neuralese(${JSON.stringify(id)}); return p;`);
  const unclosed = await writeLiterals('x = <|neuralese|>never closed', port);
  assert.equal(unclosed.blocks[0].truncated, true);
  await assert.rejects(() => writeLiterals('<|neuralese|>x<|/neuralese|>', undefined), /neuralese-unsupported-backend/);
  // Requests carry blocks as parts in content and in tool-call arguments; a reply's parts decode back to markers.
  const { messages, blocks } = encodeMessages([{ role: 'user', content: 'plain' }, { role: 'assistant', content: '',
    tool_calls: [{ id: '1', type: 'function', function: { name: 'eval', arguments: JSON.stringify({ code: written.text }) } }] }]);
  assert.equal(blocks, 1);
  assert.equal(messages[0].content, 'plain');
  assert.deepEqual(messages[1].tool_calls[0].function.arguments.map(part => part.type), ['text', 'native_state', 'text']);
  const decoded = await decodeTurnValue([['eval', { code: [{ type: 'text', text: 'const q: Neuralese<Plan> = ' }, { type: 'native_state', id }] }]],
    port, {});
  assert.equal(decoded[0][1].code, `const q: Neuralese<Plan> = ${neuraleseSentinel(id)}`);
});

const SCOPE = { types: { Plan: '{ steps: string[] }' }, inputs: [{ name: 'plan', type: 'Neuralese<Plan>' }], locals: [], captures: [],
  imports: [], returns: 'Neuralese<Plan>' };
const codes = source => analyzeEvalSnippet(source, SCOPE).diagnostics.map(item => item.code);
const readouts = source => analyzeEvalSnippet(source, SCOPE).readouts.map(item => source.slice(item.start, item.end));
const READ_SCOPE = { ...SCOPE, locals: [{ name: 'read', type: '(value: Neuralese<Plan>) => Promise<Plan>', mutable: false }] };

const TEXT_SCOPE = { types: {}, inputs: [{ name: 'text', type: 'Neuralese<string>' },
  { name: 'numberText', type: 'Neuralese<number>' }, { name: 'nullText', type: 'Neuralese<null>' },
  { name: 'values', type: '(Neuralese<string> | Neuralese<null> | string | number | { toString(): string } | null | undefined)[]' }], locals: [], captures: [], imports: [], returns: 'string' };
const analyzeText = source => analyzeEvalSnippet(source, TEXT_SCOPE);
const textReadouts = source => analyzeText(source).readouts.map(item => source.slice(item.start, item.end));
const SOFT_STRING_UNION_SCOPE = { ...SCOPE, inputs: [{ name: 'value', type: 'Neuralese<string> | Neuralese<number> | string' }] };

test('eval code cannot inspect or branch on a soft value, while text conversions request typed readout', () => {
  assert.deepEqual(codes('plan.steps'), ['neuralese-opaque-access']);
  assert.deepEqual(codes('plan["steps"]'), ['neuralese-opaque-access']);
  assert.deepEqual(codes('if (plan) { console.log(1); }'), ['neuralese-condition']);
  assert.deepEqual(codes('const ok = plan ? 1 : 2;'), ['neuralese-condition']);
  assert.deepEqual(codes('const t = `plan: ${plan}`;'), []);
  assert.deepEqual(readouts('const t = `plan: ${plan}`;'), ['plan']);
  assert.deepEqual(codes('const t = "plan: " + plan;'), []);
  assert.deepEqual(readouts('const t = "plan: " + plan;'), ['plan']);
  assert.deepEqual(codes('const t = String(plan);'), []);
  assert.deepEqual(readouts('const t = String(plan);'), ['plan']);
  const erasedString = analyzeEvalSnippet('return String(((plan as any))!);', { ...SCOPE, returns: 'string' });
  assert.deepEqual(erasedString.diagnostics, []);
  assert.deepEqual(erasedString.readouts.map(item => ['return String(((plan as any))!);'.slice(item.start, item.end), item.conditional]),
    [['((plan as any))!', true]], 'an explicit local assertion cannot hide the known soft operand from String readout');
  const unknownString = analyzeEvalSnippet('return String(opaque as any);', {
    ...SCOPE, inputs: [{ name: 'opaque', type: 'unknown' }], returns: 'string',
  });
  assert.deepEqual(unknownString.diagnostics, []);
  assert.deepEqual(unknownString.readouts, [], 'an explicit assertion does not make an unknown value safe to read');
  const allSoftUnion = analyzeEvalSnippet('return `value=${String(value)}`;', {
    ...SCOPE, inputs: [{ name: 'value', type: 'Neuralese<string> | Neuralese<number>' }], returns: 'string',
  });
  assert.deepEqual(allSoftUnion.diagnostics, []);
  assert.deepEqual(allSoftUnion.readouts.map(item => ['return `value=${String(value)}`;'.slice(item.start, item.end), item.conditional]),
    [['value', true]]);
  const mixedUnion = analyzeEvalSnippet('return `value=${String(value)}`;', { ...SOFT_STRING_UNION_SCOPE, returns: 'string' });
  assert.deepEqual(mixedUnion.diagnostics, []);
  assert.equal(mixedUnion.readouts.length, 1);
  assert.equal(mixedUnion.readouts[0].conditional, true);
  assert.deepEqual(analyzeEvalSnippet('return value.toString();', { ...SOFT_STRING_UNION_SCOPE, returns: 'string' }).diagnostics, []);
  assert.deepEqual(analyzeEvalSnippet('return "" + value;', { ...SOFT_STRING_UNION_SCOPE, returns: 'string' }).readouts.map(item => item.conditional), [true]);
  assert.deepEqual(codes('let text = ""; text += plan;'), []);
  assert.deepEqual(readouts('let text = ""; text += plan;'), ['plan']);
  assert.deepEqual(codes('function show() { return String(plan); }'), ['neuralese-readout-sync']);
  assert.deepEqual(codes('function show(String: (x: unknown) => string) { return String(plan); }'), []);
  assert.deepEqual(codes('const same = plan === plan;'), ['neuralese-opaque-access']);
  assert.deepEqual(codes('JSON.stringify(plan)'), []);
  const typedJson = analyzeEvalSnippet('return JSON.stringify(value);', {
    ...SCOPE, inputs: [{ name: 'value', type: 'Neuralese<string> | Neuralese<number>' }], returns: 'string',
  });
  assert.deepEqual(typedJson.diagnostics, []);
  assert.deepEqual(typedJson.readouts.map(item => [item.kind, item.conditional]), [['json', true]]);
  const crispJson = analyzeEvalSnippet('return JSON.stringify(value);', {
    ...SOFT_STRING_UNION_SCOPE, returns: 'string',
  });
  assert.deepEqual(crispJson.diagnostics, []);
  assert.deepEqual(crispJson.readouts.map(item => [item.kind, item.conditional]), [['json', true]]);
  const directJson = analyzeEvalSnippet('return JSON.stringify(plan, (_key, value) => value, 2);', { ...SCOPE, returns: 'string' });
  assert.deepEqual(directJson.diagnostics, []);
  assert.deepEqual(directJson.readouts.map(item => [item.kind, item.conditional]), [['json', undefined]]);
  assert.deepEqual(directJson.readouts.map(item => 'return JSON.stringify(plan, (_key, value) => value, 2);'.slice(item.start, item.end)),
    ['JSON.stringify(plan, (_key, value) => value, 2)']);
  assert.deepEqual(codes('function show(JSON: any) { return JSON.stringify(plan); }'), []);
  assert.deepEqual(codes('const copy = { ...plan };'), ['neuralese-opaque-access']);
  assert.deepEqual(codes('for (const key in plan) {}'), ['neuralese-opaque-access']);
  assert.deepEqual(analyzeEvalSnippet('for (const key in await read(plan)) {}', READ_SCOPE).diagnostics.map(item => item.code), []);
  assert.deepEqual(codes('const keep: Neuralese<Plan> = plan; return keep;'), []);
  assert.deepEqual(codes('let nested: Neuralese<Neuralese<Plan>>;'), ['neuralese-nested']);
  assert.deepEqual(codes('type F = (f: F) => string;'), ['type-recursive-function']);
  assert.deepEqual(codes('type Tree = { children: Tree[] };'), []);
});

test('scope type analysis infers ordinary step.iterateOn state and keeps declared custom methods intact', () => {
  const source = `type State = { notes: Neuralese<string>; cursor: number };
    const step = async (state: State, increment: number): Promise<State> => ({ ...state, cursor: state.cursor + increment });
    const final = await step.iterateOn({ notes: input, cursor: 0 }, 1).withLimit({ maxSteps: 1 }).until(state => state.cursor > 0);
    return String(final.notes);`;
  const ordinary = analyzeEvalSnippet(source, { types: {}, inputs: [{ name: 'input', type: 'Neuralese<string>' },
    { name: 'iterateOn', type: 'unknown' }], locals: [], captures: [], imports: [], returns: 'string' });
  assert.deepEqual(ordinary.diagnostics, []);
  assert.deepEqual(ordinary.readouts.map(item => source.slice(item.start, item.end)), ['final.notes'],
    'the lowered method form keeps the generic state type even if the name iterateOn is shadowed');

  const inlineSource = `type State = { notes: Neuralese<string>; cursor: number };
    const final = await nl<(state: State) => Promise<State>>\`Update the carried state.\`
      .iterateOn({ notes: input, cursor: 0 }).withLimit({ maxSteps: 1 }).until(state => state.cursor > 0);
    return String(final.notes);`;
  const inline = analyzeEvalSnippet(inlineSource, { types: {}, inputs: [{ name: 'input', type: 'Neuralese<string>' }],
    locals: [], captures: [], imports: [], returns: 'string' });
  assert.deepEqual(inline.diagnostics, []);
  assert.deepEqual(inline.readouts.map(item => inlineSource.slice(item.start, item.end)), ['final.notes'],
    'direct nl-template steps are already typed by inline-call analysis and keep their state type');

  const customSource = 'const final = await step.iterateOn(0); return String(final);';
  const custom = analyzeEvalSnippet(customSource, {
    types: { CustomStep: '((state: number) => number) & { iterateOn(initial: number): Promise<Neuralese<string>> }' },
    inputs: [{ name: 'step', type: 'CustomStep' }], locals: [], captures: [], imports: [], returns: 'string' });
  assert.deepEqual(custom.readouts.map(item => customSource.slice(item.start, item.end)), ['final'],
    'an explicitly declared custom iterateOn method retains its own result type');
});

test('typed readout in an inline Array.map callback is awaited with native sparse-array semantics', async () => {
  const scope = { types: {}, inputs: [{ name: 'values', type: 'Neuralese<string>[]' },
    { name: 'events', type: 'string[]' }, { name: 'context', type: '{ suffix: string }' }],
    locals: [], captures: [], imports: [], returns: 'string[]' };
  const source = `const source = (events.push('receiver'), values);
    const result = source.map(function(this: { suffix: string }, value, index, original) {
      events.push('callback:' + index + ':' + String(original.length));
      return String(value) + this.suffix;
    }, (events.push('thisArg'), context));
    return result;`;
  const analysis = analyzeEvalSnippet(source, scope);
  assert.deepEqual(analysis.diagnostics, []);
  assert.deepEqual(analysis.readouts.filter(item => item.kind === 'array-map').map(item => source.slice(item.start, item.end)),
    ["source.map(function(this: { suffix: string }, value, index, original) {\n      events.push('callback:' + index + ':' + String(original.length));\n      return String(value) + this.suffix;\n    }, (events.push('thisArg'), context))"],
    'the compiler marks just the native map call whose inline callback needs typed readout');
  assert.deepEqual(analysis.readouts.filter(item => !item.kind).map(item => source.slice(item.start, item.end)), ['value']);
  const compiled = compileScopeSnippet(source, { inputBindings: ['values', 'events', 'context'], neuralese: true,
    analyze: text => analyzeEvalSnippet(text, scope) });
  assert.equal(compiled.ok, true, JSON.stringify(compiled.diagnostics));
  const events = [];
  const values = [neuraleseRef('Neuralese<string>', 'nzs1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'), ,
    neuraleseRef('Neuralese<string>', 'nzs1_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb')];
  Object.defineProperty(values, 'map', { configurable: true, get() { events.push('map-get'); return Array.prototype.map; } });
  const run = scopeFunction('__natlang_frozen', '__natlang_copy', '__natlang_settle', '__natlang_output', '__live',
    `const __natlang_guard = (id, fn, args) => __live.guard(id, fn, args); ${compiled.program}; return __natlang_scope;`)(value => value, value => value, async value => value,
    output => output.result, { mapNeuraleseReadout, guard: (_id, fn, args) => fn(...(args ?? [])), readNeuralese: async value => {
      events.push('read:' + value.$neuralese.id);
      return value.$neuralese.id === 'nzs1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' ? 'first' : 'second';
    } });
  const mapped = await run({ values, events, context: { suffix: '!' } }, {}, {});
  assert.equal(mapped.length, 3);
  assert.equal(0 in mapped, true);
  assert.equal(1 in mapped, false, 'Array.map holes remain holes after the readout promises settle');
  assert.deepEqual([mapped[0], mapped[2]], ['first!', 'second!']);
  assert.deepEqual(events, ['receiver', 'map-get', 'thisArg', 'callback:0:3', 'read:nzs1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    'callback:2:3', 'read:nzs1_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'],
    'receiver, one method lookup and thisArg evaluation precede native ordered callback invocation');

  const nestedSource = 'return Object.fromEntries(items.map((item, index) => [item.key, String(values[index])]));';
  const nestedScope = { ...scope, inputs: [{ name: 'items', type: '{ key: string }[]' },
    { name: 'values', type: 'Neuralese<string>[]' }], returns: 'Record<string, string>' };
  const nestedAnalysis = analyzeEvalSnippet(nestedSource, nestedScope);
  assert.deepEqual(nestedAnalysis.diagnostics, [], 'typed readout also works when map creates entries for Object.fromEntries');
  const nestedCompiled = compileScopeSnippet(nestedSource, { inputBindings: ['items', 'values'], neuralese: true,
    analyze: text => analyzeEvalSnippet(text, nestedScope) });
  assert.equal(nestedCompiled.ok, true, JSON.stringify(nestedCompiled.diagnostics));
  const nestedRun = scopeFunction('__natlang_frozen', '__natlang_copy', '__natlang_settle', '__natlang_output', '__live',
    `const __natlang_guard = (id, fn, args) => __live.guard(id, fn, args); ${nestedCompiled.program}; return __natlang_scope;`)(
    value => value, value => value, async value => value, output => output.result,
    { mapNeuraleseReadout, guard: (_id, fn) => fn(), readNeuralese: async value => value.$neuralese.id ===
      'nzs1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' ? 'A' : 'B' });
  assert.deepEqual(await nestedRun({ items: [{ key: 'q1' }, { key: 'q2' }], values: [
    neuraleseRef('Neuralese<string>', 'nzs1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'),
    neuraleseRef('Neuralese<string>', 'nzs1_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb')],
  }, {}, {}), { q1: 'A', q2: 'B' }, 'the enclosing native operation sees resolved entries after one map call');

  const unchanged = compileScopeSnippet('return values.map(value => value.toUpperCase());', {
    inputBindings: ['values'], analyze: text => analyzeEvalSnippet(text, { ...scope, inputs: [{ name: 'values', type: 'string[]' }] }),
  });
  assert.equal(unchanged.ok, true, JSON.stringify(unchanged.diagnostics));
  assert.doesNotMatch(unchanged.program, /mapNeuraleseReadout/);

  const overridden = [neuraleseRef('Neuralese<string>', 'nzs1_cccccccccccccccccccccccccccccccccccccccccccccccccccc')];
  Object.defineProperty(overridden, 'map', { value: () => ['custom'] });
  const error = await run({ values: overridden, events: [], context: { suffix: '!' } }, {}, {}).catch(item => item);
  assert.match(error.message, /native map method and ordinary Array species/,
    'an overridden method is reported instead of being bypassed or receiving an unawaited callback');

  const customSpecies = [neuraleseRef('Neuralese<string>', 'nzs1_dddddddddddddddddddddddddddddddddddddddddddddddddddd')];
  Object.defineProperty(customSpecies, 'constructor', { value: { [Symbol.species]: class extends Array {} } });
  const speciesError = await run({ values: customSpecies, events: [], context: { suffix: '!' } }, {}, {}).catch(item => item);
  assert.match(speciesError.message, /native map method and ordinary Array species/,
    'custom species is rejected before callback execution rather than changing its result contract');

  const module = compileModule({ kind: 'module', id: 'async-map-readout', name: 'asyncMapReadout',
    source: 'asyncMapReadout.ts', revision: 'r1', text: `export async function mapText(values: Neuralese<string>[], suffix: string) {
      return values.map(value => String(value) + suffix);
    }`, types: {}, exports: {}, imports: [], codebase: {} }, {});
  const moduleFns = new Function('exports', '__natlang', `${module}; return exports;`)({}, {
    guard: (_id, fn) => fn(), mapNeuraleseReadout, readNeuralese: async value => value.$neuralese.id ===
      'nzs1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' ? 'module' : 'other',
  });
  assert.deepEqual(await moduleFns.mapText([neuraleseRef('Neuralese<string>', 'nzs1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')], '?'), ['module?']);
});

test('computed member and object keys read soft values at the key position', async () => {
  const keyType = 'Neuralese<string> | string | symbol';
  const scope = { types: {}, inputs: [
    { name: 'record', type: 'Record<PropertyKey, string>' }, { name: 'key', type: keyType },
    { name: 'events', type: 'string[]' }], locals: [], captures: [], imports: [], returns: 'string' };
  const accessSource = 'const result = record[(events.push("key"), key)]; return result;';
  const access = analyzeEvalSnippet(accessSource, scope);
  assert.deepEqual(access.diagnostics, []);
  assert.deepEqual(access.readouts.map(item => [accessSource.slice(item.start, item.end), item.conditional]),
    [['(events.push("key"), key)', true]]);
  const objectSource = 'const result = { [(events.push("key"), key)]: (events.push("value"), "created") }; return result[key];';
  const object = analyzeEvalSnippet(objectSource, scope);
  assert.deepEqual(object.diagnostics, []);
  assert.deepEqual(object.readouts.map(item => [objectSource.slice(item.start, item.end), item.conditional]), [
    ['(events.push("key"), key)', true], ['key', true],
  ]);

  const compileScope = source => compileScopeSnippet(source, { inputBindings: ['record', 'key', 'events'], neuralese: true,
    analyze: text => analyzeEvalSnippet(text, scope) });
  const runScope = (compiled, live, values) => {
    assert.equal(compiled.ok, true, JSON.stringify(compiled.diagnostics));
    const fn = scopeFunction('__natlang_frozen', '__natlang_copy', '__natlang_settle', '__natlang_output', '__live',
      `${compiled.program}; return __natlang_scope;`)(value => value, value => value, async value => value,
      output => output.result, live);
    return fn(values, {}, {});
  };
  const softKey = neuraleseRef('Neuralese<string>', 'nzs1_ssssssssssssssssssssssssssssssssssssssssssssssssssss');
  const scopeEvents = [];
  const proxy = new Proxy({ alpha: 'found' }, { get(target, property, receiver) {
    scopeEvents.push(`lookup:${typeof property === 'symbol' ? 'symbol' : String(property)}`);
    return Reflect.get(target, property, receiver);
  } });
  const readKey = async value => {
    if (!isNeuraleseRef(value)) return value;
    scopeEvents.push('read:key');
    return 'alpha';
  };
  assert.equal(await runScope(compileScope(accessSource), { readNeuraleseIfReference: readKey },
    { record: proxy, key: softKey, events: scopeEvents }), 'found');
  assert.deepEqual(scopeEvents, ['key', 'read:key', 'lookup:alpha']);
  const readFailureEvents = [];
  await assert.rejects(runScope(compileScope(accessSource), { readNeuraleseIfReference: async () => {
    readFailureEvents.push('read:key'); throw new Error('key read failed');
  } }, { record: proxy, key: softKey, events: readFailureEvents }), /key read failed/);
  assert.deepEqual(readFailureEvents, ['key', 'read:key']);

  const objectScope = { ...scope, returns: 'Record<PropertyKey, string>' };
  const buildSource = 'return { [(events.push("key"), key)]: (events.push("value"), "created") };';
  const built = compileScopeSnippet(buildSource, { inputBindings: ['key', 'events'], neuralese: true,
    analyze: text => analyzeEvalSnippet(text, objectScope) });
  const buildEvents = [];
  const builtObject = await runScope(built, { readNeuraleseIfReference: async value => {
    if (!isNeuraleseRef(value)) return value;
    buildEvents.push('read:key'); return 'alpha';
  } }, { key: softKey, events: buildEvents });
  assert.deepEqual(builtObject, { alpha: 'created' });
  assert.deepEqual(buildEvents, ['key', 'read:key', 'value']);
  const symbol = Symbol('native key');
  const symbolObject = await runScope(built, { readNeuraleseIfReference: async value => value }, { key: symbol, events: [] });
  assert.equal(symbolObject[symbol], 'created');

  const keyModule = compileModule({ kind: 'module', id: 'computed-soft-keys', name: 'computedKeys', source: 'computedKeys.ts', revision: 'r1',
    text: `export async function lookup(getRecord: () => Record<PropertyKey, string>, key: Neuralese<string> | string | symbol,
      events: string[]) {
      return (events.push('base'), getRecord())[(events.push('key'), key)];
    }
    export async function make(key: Neuralese<string> | string | symbol, events: string[]) {
      return { [(events.push('key'), key)]: (events.push('value'), 'created') };
    }
    export async function nested(keys: (Neuralese<string> | string | symbol)[][]) {
      const output: Record<PropertyKey, number> = {};
      for (const row of keys) for (const key of row) output[key] = (output[key] ?? 0) + 1;
      return output;
    }`, types: {}, exports: {}, imports: [], codebase: {} }, {});
  assert.match(keyModule, /readNeuraleseIfReference/);
  const keyModuleExports = {};
  const keyModuleFns = new Function('exports', '__natlang', `${keyModule}; return exports;`)(keyModuleExports, {
    guard: (_id, fn) => fn(), finite: iterable => iterable, readNeuraleseIfReference: async value => {
      if (!isNeuraleseRef(value)) return value;
      moduleEvents.push('read:key');
      return 'alpha';
    },
  });
  const moduleEvents = [];
  const moduleSoftKey = neuraleseRef('Neuralese<string>', 'nzs1_tttttttttttttttttttttttttttttttttttttttttttttttttttt');
  const moduleRecord = new Proxy({ alpha: 'module found' }, { get(target, property, receiver) {
    moduleEvents.push(`lookup:${typeof property === 'symbol' ? 'symbol' : String(property)}`);
    return Reflect.get(target, property, receiver);
  } });
  assert.equal(await keyModuleFns.lookup(() => moduleRecord, moduleSoftKey, moduleEvents), 'module found');
  assert.deepEqual(moduleEvents, ['base', 'key', 'read:key', 'lookup:alpha']);
  moduleEvents.length = 0;
  assert.equal(await keyModuleFns.lookup(() => moduleRecord, 'alpha', moduleEvents), 'module found');
  assert.deepEqual(moduleEvents, ['base', 'key', 'lookup:alpha']);
  const moduleSymbol = Symbol('module key');
  const symbolRecord = { [moduleSymbol]: 'symbol found' };
  assert.equal(await keyModuleFns.lookup(() => symbolRecord, moduleSymbol, []), 'symbol found');

  moduleEvents.length = 0;
  const moduleBuilt = await keyModuleFns.make(moduleSoftKey, moduleEvents);
  assert.deepEqual(moduleBuilt, { alpha: 'created' });
  assert.deepEqual(moduleEvents, ['key', 'read:key', 'value']);
  const moduleSymbolObject = await keyModuleFns.make(moduleSymbol, []);
  assert.equal(moduleSymbolObject[moduleSymbol], 'created');

  const nestedCount = await keyModuleFns.nested([[moduleSoftKey, 'beta'], [moduleSoftKey, moduleSymbol]]);
  assert.deepEqual({ alpha: nestedCount.alpha, beta: nestedCount.beta, symbol: nestedCount[moduleSymbol] },
    { alpha: 2, beta: 1, symbol: 1 });
});

test('explicit Number and Boolean read only scalar Neuralese alternatives after native arguments evaluate', async () => {
  const scope = { types: {}, inputs: [
    { name: 'numberValue', type: 'Neuralese<number> | number' },
    { name: 'textValue', type: 'Neuralese<string> | string' },
    { name: 'events', type: 'string[]' },
  ], locals: [], captures: [], imports: [], returns: 'number' };
  const source = `return Number((events.push('number'), numberValue), (events.push('extra'), 9)) +
    (Boolean((events.push('boolean'), textValue)) ? 100 : 0);`;
  const analysis = analyzeEvalSnippet(source, scope);
  assert.deepEqual(analysis.diagnostics, []);
  assert.deepEqual(analysis.readouts.map(item => [item.kind, item.argument, item.conversion, item.conditional]), [
    ['scalar-conversion', 0, 'Number', true], ['scalar-conversion', 0, 'Boolean', true],
  ]);
  const compiled = compileScopeSnippet(source, { inputBindings: ['numberValue', 'textValue', 'events'], neuralese: true,
    analyze: text => analyzeEvalSnippet(text, scope) });
  const events = [];
  let failReads = false;
  const readNeuraleseIfReference = async value => {
    if (!isNeuraleseRef(value)) return value;
    events.push(`read:${value.$neuralese.id}`);
    if (failReads) throw new Error('scalar read failed');
    return value.$neuralese.id === 'nzs1_nnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnn' ? 17 : 'false';
  };
  const run = scopeFunction('__natlang_frozen', '__natlang_copy', '__natlang_settle', '__natlang_output', '__live',
    `${compiled.program}; return __natlang_scope;`)(value => value, value => value, async value => value,
    output => output.result, { readNeuraleseIfReference });
  const softResult = await run({ numberValue: neuraleseRef('Neuralese<number>', 'nzs1_nnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnn'),
    textValue: neuraleseRef('Neuralese<string>', 'nzs1_tttttttttttttttttttttttttttttttttttttttttttttttttttt'), events }, {}, {});
  assert.equal(softResult, 117, 'Boolean uses native truthiness of the exact read text');
  assert.deepEqual(events, ['number', 'extra', 'read:nzs1_nnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnn', 'boolean', 'read:nzs1_tttttttttttttttttttttttttttttttttttttttttttttttttttt']);

  events.length = 0;
  const crispResult = await run({ numberValue: 3, textValue: '', events }, {}, {});
  assert.equal(crispResult, 3);
  assert.deepEqual(events, ['number', 'extra', 'boolean'], 'crisp alternatives go directly to native constructors');

  events.length = 0;
  failReads = true;
  await assert.rejects(() => run({ numberValue: neuraleseRef('Neuralese<number>', 'nzs1_nnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnn'),
    textValue: 'unused', events }, {}, {}), /scalar read failed/);
  assert.deepEqual(events, ['number', 'extra', 'read:nzs1_nnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnn'],
    'a failed trained read propagates after native argument evaluation and before later expressions');
  failReads = false;

  const module = compileModule({ kind: 'module', id: 'scalar-readout', name: 'scalarReadout', source: 'scalarReadout.ts', revision: 'r1',
    text: `export async function convert(numberValue: Neuralese<number> | number, textValue: Neuralese<string> | string) {
      return Number(numberValue) + (Boolean(textValue) ? 100 : 0);
    }`, types: {}, exports: {}, imports: [], codebase: {} }, {});
  const exports = {};
  const moduleFns = new Function('exports', '__natlang', `${module}; return exports;`)(exports, {
    guard: (_id, fn) => fn(), readNeuraleseIfReference: async value =>
      isNeuraleseRef(value) ? (value.$neuralese.id === 'nzs1_nnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnn' ? 17 : 'false') : value,
  });
  assert.equal(await moduleFns.convert(neuraleseRef('Neuralese<number>', 'nzs1_nnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnn'),
    neuraleseRef('Neuralese<string>', 'nzs1_tttttttttttttttttttttttttttttttttttttttttttttttttttt')), 117);

  const opaque = analyzeEvalSnippet('Number(value);', { ...scope,
    inputs: [{ name: 'value', type: 'Neuralese<{ amount: number }>' }], returns: 'number' });
  assert.ok(opaque.diagnostics.some(item => item.code === 'neuralese-opaque-access'));
  const condition = analyzeEvalSnippet('if (flag) return 1;', { ...scope,
    inputs: [{ name: 'flag', type: 'Neuralese<boolean> | boolean' }], returns: 'number' });
  assert.deepEqual(condition.diagnostics, []);
  assert.deepEqual(condition.readouts.map(item => item.conditional), [true],
    'mixed soft/crisp boolean guards read references and preserve crisp truthiness');
  const shadowed = analyzeEvalSnippet('function f(Number: (x: unknown) => number) { return Number(value); }', {
    ...scope, inputs: [{ name: 'value', type: 'Neuralese<number>' }], returns: 'number' });
  assert.deepEqual(shadowed.readouts, [], 'shadowed constructors keep their declared call semantics');
});

test('boolean Neuralese is read only at actual asynchronous control-flow guards', async () => {
  const scope = { types: {}, inputs: [
    { name: 'flag', type: 'Neuralese<boolean> | boolean' }, { name: 'events', type: 'string[]' },
  ], locals: [], captures: [], imports: [], returns: 'number' };
  const source = `let result = 0;
    if (flag && (events.push('rhs'), true)) { events.push('body'); result = 1; }
    return result;`;
  const analysis = analyzeEvalSnippet(source, scope);
  assert.deepEqual(analysis.diagnostics, []);
  assert.deepEqual(analysis.readouts.map(item => [source.slice(item.start, item.end), item.conditional]), [['flag', true]]);
  const compiled = compileScopeSnippet(source, { inputBindings: ['flag', 'events'], neuralese: true,
    analyze: text => analyzeEvalSnippet(text, scope) });
  const events = [];
  let flagValue = false;
  const run = scopeFunction('__natlang_frozen', '__natlang_copy', '__natlang_settle', '__natlang_output', '__live',
    `${compiled.program}; return __natlang_scope;`)(value => value, value => value, async value => value,
    output => output.result, { readNeuraleseIfReference: async value => {
      if (!isNeuraleseRef(value)) return value;
      events.push('read'); return flagValue;
    } });
  assert.equal(await run({ flag: neuraleseRef('Neuralese<boolean>', 'nzs1_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'), events }, {}, {}), 0);
  assert.deepEqual(events, ['read'], 'a false soft left operand short-circuits before the right side');
  events.length = 0;
  flagValue = true;
  assert.equal(await run({ flag: neuraleseRef('Neuralese<boolean>', 'nzs1_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'), events }, {}, {}), 1);
  assert.deepEqual(events, ['read', 'rhs', 'body']);

  const escaped = analyzeEvalSnippet('const value = flag && true; return 1;', scope);
  assert.ok(escaped.diagnostics.some(item => item.code === 'neuralese-condition'));
  assert.deepEqual(escaped.readouts, [], 'value-producing logical expressions keep their existing boundary');
  const wrongPayload = analyzeEvalSnippet('if (text) return 1;', { ...scope,
    inputs: [{ name: 'text', type: 'Neuralese<string>' }] });
  assert.ok(wrongPayload.diagnostics.some(item => item.code === 'neuralese-condition'),
    'no boolean meaning is inferred for soft text');
  const sync = analyzeEvalSnippet('function sync(flag: Neuralese<boolean>) { if (flag) return 1; return 0; }', scope);
  assert.ok(sync.diagnostics.some(item => item.code === 'neuralese-readout-sync'));
  for (const loopSource of ['while (flag) {}', 'for (let i = 0; flag && i < 3; i++) {}']) {
    const loopGuards = analyzeEvalSnippet(loopSource, scope);
    assert.deepEqual(loopGuards.diagnostics, []);
    assert.deepEqual(loopGuards.readouts.map(item => loopSource.slice(item.start, item.end)), ['flag']);
  }

  const module = compileModule({ kind: 'module', id: 'boolean-guard-readout', name: 'booleanGuards', source: 'booleanGuards.ts', revision: 'r1',
    text: `export async function andGuard(first: Neuralese<boolean> | boolean, second: Neuralese<boolean>, events: string[]) {
      if (first && (events.push('rhs'), second)) { events.push('body'); return 1; }
      return 0;
    }
    export async function choose(flag: Neuralese<boolean> | boolean, events: string[]) {
      return flag ? (events.push('yes'), 1) : (events.push('no'), 0);
    }
    export async function nestedGuard(first: Neuralese<boolean> | boolean, second: Neuralese<boolean>,
      third: Neuralese<boolean>, events: string[]) {
      if (first && (events.push('middle'), second || (events.push('third'), third))) { events.push('nestedBody'); return 1; }
      return 0;
    }`, types: {}, exports: {}, imports: [], codebase: {} }, {});
  const moduleEvents = [];
  const moduleFns = new Function('exports', '__natlang', `${module}; return exports;`)({}, {
    guard: (_id, fn) => fn(),
    readNeuraleseIfReference: async value => {
      if (!isNeuraleseRef(value)) return value;
      moduleEvents.push(`read:${value.$neuralese.id}`);
      return value.$neuralese.id.endsWith('c') ? false : true;
    },
    readNeuralese: async value => {
      moduleEvents.push(`read:${value.$neuralese.id}`); return !value.$neuralese.id.endsWith('c');
    },
  });
  assert.equal(await moduleFns.andGuard(neuraleseRef('Neuralese<boolean>', 'nzs1_cccccccccccccccccccccccccccccccccccccccccccccccccccc'),
    neuraleseRef('Neuralese<boolean>', 'nzs1_dddddddddddddddddddddddddddddddddddddddddddddddddddd'), moduleEvents), 0);
  assert.deepEqual(moduleEvents, ['read:nzs1_cccccccccccccccccccccccccccccccccccccccccccccccccccc'], 'false short-circuit skips the right soft operand');
  moduleEvents.length = 0;
  assert.equal(await moduleFns.andGuard(true, neuraleseRef('Neuralese<boolean>', 'nzs1_dddddddddddddddddddddddddddddddddddddddddddddddddddd'), moduleEvents), 1);
  assert.deepEqual(moduleEvents, ['rhs', 'read:nzs1_dddddddddddddddddddddddddddddddddddddddddddddddddddd', 'body']);
  moduleEvents.length = 0;
  assert.equal(await moduleFns.choose(neuraleseRef('Neuralese<boolean>', 'nzs1_dddddddddddddddddddddddddddddddddddddddddddddddddddd'), moduleEvents), 1);
  assert.deepEqual(moduleEvents, ['read:nzs1_dddddddddddddddddddddddddddddddddddddddddddddddddddd', 'yes']);
  moduleEvents.length = 0;
  assert.equal(await moduleFns.choose(false, moduleEvents), 0);
  assert.deepEqual(moduleEvents, ['no'], 'crisp union arms keep native truthiness without a read');
  moduleEvents.length = 0;
  assert.equal(await moduleFns.nestedGuard(neuraleseRef('Neuralese<boolean>', 'nzs1_dddddddddddddddddddddddddddddddddddddddddddddddddddd'),
    neuraleseRef('Neuralese<boolean>', 'nzs1_cccccccccccccccccccccccccccccccccccccccccccccccccccc'),
    neuraleseRef('Neuralese<boolean>', 'nzs1_eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'), moduleEvents), 1);
  assert.deepEqual(moduleEvents, ['read:nzs1_dddddddddddddddddddddddddddddddddddddddddddddddddddd', 'middle', 'read:nzs1_cccccccccccccccccccccccccccccccccccccccccccccccccccc',
    'third', 'read:nzs1_eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', 'nestedBody']);
});

test('discarded unary negation in a guard comma expression reads only soft booleans', async () => {
  const scope = { types: {}, inputs: [
    { name: 'flag', type: 'Neuralese<boolean>' }, { name: 'text', type: 'Neuralese<string>' },
    { name: 'events', type: 'string[]' },
  ], locals: [], captures: [], imports: [], returns: 'number' };
  const source = `if ((events.push('before'), !flag, (events.push('after'), true))) events.push('body'); return events.length;`;
  const analysis = analyzeEvalSnippet(source, scope);
  assert.deepEqual(analysis.diagnostics, []);
  assert.deepEqual(analysis.readouts.map(item => source.slice(item.start, item.end)), ['flag']);

  const compiled = compileScopeSnippet(source, { inputBindings: ['flag', 'text', 'events'], neuralese: true,
    analyze: text => analyzeEvalSnippet(text, scope) });
  const events = [];
  let reads = 0;
  const run = scopeFunction('__natlang_frozen', '__natlang_copy', '__natlang_settle', '__natlang_output', '__live',
    `${compiled.program}; return __natlang_scope;`)(value => value, value => value, async value => value,
    output => output.result, { readNeuraleseIfReference: async value => {
      if (!isNeuraleseRef(value)) return value;
      reads++;
      events.push('read');
      return false;
    }, readNeuralese: async value => {
      if (!isNeuraleseRef(value)) return value;
      reads++;
      events.push('read');
      return false;
    } });
  assert.equal(await run({ flag: neuraleseRef('Neuralese<boolean>', 'nzs1_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'),
    text: neuraleseRef('Neuralese<string>', 'nzs1_tttttttttttttttttttttttttttttttttttttttttttttttttttt'), events }, {}, {}), 4);
  assert.deepEqual(events, ['before', 'read', 'after', 'body']);
  assert.equal(reads, 1, 'the discarded ! operand is read once at its native evaluation point');

  const wrongPayload = analyzeEvalSnippet('if ((!text, true)) return 1;', scope);
  assert.ok(wrongPayload.diagnostics.some(item => item.code === 'neuralese-condition'),
    'a comma expression cannot hide unsupported opaque-text truthiness behind discarded !');
  assert.deepEqual(wrongPayload.readouts, [], 'invalid discarded conditions are not partially rewritten');
});

test('string conversions read typed Neuralese values with native method ordering', async () => {
  const toString = analyzeText('return text.toString();');
  assert.deepEqual(toString.diagnostics, []);
  assert.deepEqual(textReadouts('return text.toString();'), ['text']);
  const numberToString = analyzeText('return numberText.toString();');
  assert.deepEqual(numberToString.diagnostics, []);
  assert.deepEqual(numberToString.readouts.map(item => 'numberText'), ['numberText']);
  const concatSource = `return ''.concat('prefix', text, 'suffix');`;
  const concat = analyzeText(concatSource);
  assert.deepEqual(concat.diagnostics, []);
  assert.deepEqual(textReadouts(concatSource), ["''.concat('prefix', text, 'suffix')"]);
  const numericConcat = analyzeText(`return ''.concat(numberText);`);
  assert.deepEqual(numericConcat.diagnostics, []);
  assert.deepEqual(numericConcat.readouts.map(item => item.kind), ['concat']);
  const join = analyzeText(`return values.join('|');`);
  assert.deepEqual(join.diagnostics, []);
  assert.deepEqual(join.readouts.map(item => [item.kind, "values.join('|')"]), [['join', "values.join('|')"]]);
  const arrayString = analyzeText('return values.toString();');
  assert.deepEqual(arrayString.diagnostics, []);
  assert.deepEqual(arrayString.readouts.map(item => [item.kind, 'values.toString()']), [['array-string', 'values.toString()']]);
  const analyzeJoinType = type => analyzeEvalSnippet('return values.join("|");', {
    ...TEXT_SCOPE, inputs: [{ name: 'values', type }],
  });
  for (const type of ['Neuralese<string>[] | string[]', 'readonly Neuralese<string>[] | readonly string[]',
    'readonly [Neuralese<string>] | readonly [string]']) {
    const unionJoin = analyzeJoinType(type);
    assert.deepEqual(unionJoin.diagnostics, [], type);
    assert.equal(unionJoin.readouts[0]?.kind, 'join', type);
  }
  const unionConcat = analyzeEvalSnippet('return "".concat(...values);', {
    ...TEXT_SCOPE, inputs: [{ name: 'values', type: 'Neuralese<string>[] | string[]' }],
  });
  assert.deepEqual(unionConcat.diagnostics, []);
  assert.equal(unionConcat.readouts[0]?.kind, 'concat');
  const plainUnionJoin = analyzeJoinType('string[] | number[]');
  assert.deepEqual(plainUnionJoin.diagnostics, []);
  assert.deepEqual(plainUnionJoin.readouts, []);
  const spreadConcat = analyzeText(`return ''.concat(...values);`);
  assert.deepEqual(spreadConcat.diagnostics, []);
  assert.deepEqual(spreadConcat.readouts.map(item => [item.kind, "''.concat(...values)"]), [['concat', "''.concat(...values)"]]);
  assert.deepEqual(analyzeText('function show() { return text.toString(); }').diagnostics.map(item => item.code),
    ['neuralese-readout-sync']);
  const planString = analyzeEvalSnippet('return plan.toString();', SCOPE);
  assert.deepEqual(planString.diagnostics, []);
  assert.deepEqual(planString.readouts.map(item => 'plan'), ['plan']);
  const mixedJoin = analyzeText("return ['label', numberText, nullText, 3, null].join('|');");
  assert.deepEqual(mixedJoin.diagnostics, []);
  assert.equal(mixedJoin.readouts[0].kind, 'join');

  const program = createVirtualProgram({ '/scope/main.ts': `async function show(text: Neuralese<number>) {
    return ''.concat('prefix', text, 'suffix');
  }` });
  assert.deepEqual(program.getSemanticDiagnostics(program.getSourceFile('/scope/main.ts')).map(item => item.code), []);

  const compiled = compileScopeSnippet(`return values.join('|');`, { inputBindings: ['values'], neuralese: true,
    analyze: source => analyzeText(source) });
  assert.equal(compiled.ok, true, JSON.stringify(compiled.diagnostics));
  assert.match(compiled.program, /joinNeuralese\(__natlang_join_receiver_[^,]+, __natlang_join_method_[^,]+, __natlang_join_args_[^,]+, async/);
  const arrayStringCompiled = compileScopeSnippet('return values.toString();', { inputBindings: ['values'], neuralese: true,
    analyze: source => analyzeText(source) });
  assert.equal(arrayStringCompiled.ok, true, JSON.stringify(arrayStringCompiled.diagnostics));
  assert.match(arrayStringCompiled.program, /arrayToStringNeuralese/);
  const scopeArrayStringEvents = [];
  const runArrayStringScope = scopeFunction('__natlang_frozen', '__natlang_copy', '__natlang_settle', '__natlang_output', '__live',
    `${arrayStringCompiled.program}; return __natlang_scope;`)(value => value, value => value, async value => value,
    output => output.result, { arrayToStringNeuralese, readNeuralese: async ref => {
      scopeArrayStringEvents.push(`read:${ref.$neuralese.id}`); return 'scope soft';
    } });
  assert.equal(await runArrayStringScope({ values: [neuraleseRef('Neuralese<string>', 'nzs1_qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq'), 'crisp'] }, {}, {}),
    'scope soft,crisp');
  assert.deepEqual(scopeArrayStringEvents, ['read:nzs1_qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq']);
  const spreadCompiled = compileScopeSnippet(`return ''.concat(...values);`, { inputBindings: ['values'], neuralese: true,
    analyze: source => analyzeText(source) });
  assert.equal(spreadCompiled.ok, true, JSON.stringify(spreadCompiled.diagnostics));
  assert.match(spreadCompiled.program, /concatNeuralese/);
  assert.match(spreadCompiled.program, /__values = \[\.\.\.values\]/);
  const unionCompiled = compileScopeSnippet('return String(value);', { inputBindings: ['value'], neuralese: true,
    analyze: source => analyzeEvalSnippet(source, { ...SOFT_STRING_UNION_SCOPE, returns: 'string' }) });
  assert.equal(unionCompiled.ok, true, JSON.stringify(unionCompiled.diagnostics));
  assert.match(unionCompiled.program, /readNeuraleseIfReference/);
  assert.equal(await readNeuraleseIfReference('plain'), 'plain');

  const jsonScope = { ...SCOPE, inputs: [{ name: 'value', type: 'Neuralese<string> | Neuralese<number> | string' }], returns: 'string' };
  const jsonCompiled = compileScopeSnippet('return JSON.stringify(value);', { inputBindings: ['value'], neuralese: true,
    analyze: source => analyzeEvalSnippet(source, jsonScope) });
  assert.equal(jsonCompiled.ok, true, JSON.stringify(jsonCompiled.diagnostics));
  assert.match(jsonCompiled.program, /readNeuraleseIfReference/);
  assert.match(jsonCompiled.program, /\.stringify\], \[value\]\)/);
  let scopeJsonReads = 0;
  const runJsonScope = scopeFunction('__natlang_frozen', '__natlang_copy', '__natlang_settle', '__natlang_output', '__live',
    `${jsonCompiled.program}; return __natlang_scope;`)(value => value, value => value, async value => value,
    output => output.result, { readNeuraleseIfReference: async value => {
      if (!isNeuraleseRef(value)) return value;
      scopeJsonReads++;
      return value.$neuralese.type === 'Neuralese<number>' ? 17 : 'scope payload';
    } });
  assert.equal(await runJsonScope({ value: neuraleseRef('Neuralese<string>', 'nzs1_qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq') }, {}, {}), '"scope payload"');
  assert.equal(await runJsonScope({ value: 'crisp scope value' }, {}, {}), '"crisp scope value"');
  assert.equal(scopeJsonReads, 1);
  const runJsonScopeSource = async (source, value) => {
    const compiled = compileScopeSnippet(source, { inputBindings: ['value'], neuralese: true,
      analyze: text => analyzeEvalSnippet(text, jsonScope) });
    assert.equal(compiled.ok, true, JSON.stringify(compiled.diagnostics));
    const scope = scopeFunction('__natlang_frozen', '__natlang_copy', '__natlang_settle', '__natlang_output', '__live',
      `${compiled.program}; return __natlang_scope;`)(item => item, item => item, async item => item,
      output => output.result, { readNeuraleseIfReference: async item => isNeuraleseRef(item) ? 'scope payload' : item });
    return scope({ value }, {}, {});
  };
  const scopeSoftValue = neuraleseRef('Neuralese<string>', 'nzs1_rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr');
  assert.equal(await runJsonScopeSource('const serialized = JSON.stringify(value); return typeof serialized;', scopeSoftValue), 'string');
  assert.equal(await runJsonScopeSource(`return 'json=' + JSON.stringify(value);`, scopeSoftValue), 'json="scope payload"');
  assert.equal(await runJsonScopeSource('return JSON.stringify({ nested: JSON.stringify(value) });', scopeSoftValue),
    '{"nested":"\\"scope payload\\""}');
  assert.equal(await runJsonScopeSource('const serialized = JSON.stringify(value); return typeof serialized;', 'crisp'), 'string');
  assert.equal(await runJsonScopeSource(`return 'json=' + JSON.stringify(value);`, 'crisp'), 'json="crisp"');
  assert.equal(await runJsonScopeSource('return JSON.stringify({ nested: JSON.stringify(value) });', 'crisp'),
    '{"nested":"\\"crisp\\""}');

  const assertedTextScope = { types: {}, inputs: [{ name: 'ev', type: 'Neuralese<string>' }, { name: 'events', type: 'string[]' }],
    locals: [], captures: [], imports: [], returns: 'string' };
  const assertedTextSource = 'const parsed = JSON.parse(String((events.push("argument"), ev) as any)); return parsed.answer;';
  const assertedTextCompiled = compileScopeSnippet(assertedTextSource, { inputBindings: ['ev', 'events'], neuralese: true,
    analyze: source => analyzeEvalSnippet(source, assertedTextScope) });
  assert.equal(assertedTextCompiled.ok, true, JSON.stringify(assertedTextCompiled.diagnostics));
  assert.match(assertedTextCompiled.program, /readNeuraleseIfReference/);
  const assertedTextScopeFn = scopeFunction('__natlang_frozen', '__natlang_copy', '__natlang_settle', '__natlang_output', '__live',
    `${assertedTextCompiled.program}; return __natlang_scope;`)(value => value, value => value, async value => value,
    output => output.result, { readNeuraleseIfReference: async value => {
      assert.ok(isNeuraleseRef(value));
      eventsLog.push(`read:${value.$neuralese.id}`);
      return '{"answer":"recovered text"}';
    } });
  const eventsLog = [];
  assert.equal(await assertedTextScopeFn({ ev: neuraleseRef('Neuralese<string>', 'nzs1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'), events: eventsLog }, {}, {}),
    'recovered text');
  assert.deepEqual(eventsLog, ['argument', 'read:nzs1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'],
    'the asserted operand is evaluated once before its typed readout');

  const module = compileModule({ kind: 'module', id: 'module-join', name: 'joiner', source: 'joiner.ts', revision: 'r1',
    text: `export async function show(text: Neuralese<number>, values: (Neuralese<string> | string | number | { toString(): string } | null | undefined)[]) {
      return text.toString() + ''.concat(text) + values.join('|');
    }
    export async function arrayString(values: (Neuralese<string> | string)[]) { return values.toString(); }
    export async function arrayStringOrder(values: (Neuralese<string> | string)[], events: string[], empty: []) {
      return (events.push('receiver'), values).toString(...(events.push('argument'), empty));
    }`, types: {}, exports: {}, imports: [], codebase: {} }, {});
  assert.match(module, /\(await __natlang\.readNeuralese\(text\)\)\.toString\(\)/);
  assert.match(module, /concatNeuralese/);
  assert.match(module, /joinNeuralese\(__natlang_join_receiver_[^,]+, __natlang_join_method_[^,]+, __natlang_join_args_[^,]+, async/);
  assert.match(module, /arrayToStringNeuralese\(__natlang_array_string_receiver_[^,]+, __natlang_array_string_method_[^,]+/);
  const moduleJoinEvents = [];
  const joinModuleExports = {};
  const moduleStringFns = new Function('exports', '__natlang', `${module}; return exports;`)(joinModuleExports, {
    guard: (_id, fn) => fn(), concatNeuralese, joinNeuralese, arrayToStringNeuralese,
    readNeuralese: async ref => { moduleJoinEvents.push(`read:${ref.$neuralese.id}`); return 'module soft'; },
  });
  const arrayTextRef = neuraleseRef('Neuralese<string>', 'nzs1_eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee');
  assert.equal(await moduleStringFns.arrayString([arrayTextRef, 'ordinary']), 'module soft,ordinary');
  assert.equal(await moduleStringFns.arrayString(['crisp', 'only']), 'crisp,only');
  moduleJoinEvents.length = 0;
  const orderedArray = new Proxy([arrayTextRef, 'ordinary'], { get(target, property, receiver) {
    if (property === 'toString') moduleJoinEvents.push('method');
    if (property === 'join') moduleJoinEvents.push('join');
    if (property === 'length') moduleJoinEvents.push('length');
    if (property === '0' || property === '1') moduleJoinEvents.push(`item:${property}`);
    return Reflect.get(target, property, receiver);
  } });
  assert.equal(await moduleStringFns.arrayStringOrder(orderedArray, moduleJoinEvents, []), 'module soft,ordinary');
  assert.deepEqual(moduleJoinEvents, ['receiver', 'method', 'argument', 'join', 'length', 'item:0',
    'read:nzs1_eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', 'item:1']);
  const customToStringEvents = [];
  const customToStringValues = new Proxy([arrayTextRef], { get(target, property, receiver) {
    if (property === 'toString') {
      customToStringEvents.push('method');
      return function (...args) {
        customToStringEvents.push(`call:${this === customToStringValues}:${args.length}`);
        return 'custom text';
      };
    }
    customToStringEvents.push(`get:${String(property)}`);
    return Reflect.get(target, property, receiver);
  } });
  assert.equal(await moduleStringFns.arrayString(customToStringValues), 'custom text');
  assert.deepEqual(customToStringEvents, ['method', 'call:true:0']);

  const unionStringModule = compileModule({ kind: 'module', id: 'soft-union-string', name: 'unionString', source: 'unionString.ts', revision: 'r1',
    text: `export async function showAllSoft(value: Neuralese<string> | Neuralese<number>) {
      return \`value=\${value}\`;
    }
    export async function showMixed(value: Neuralese<string> | Neuralese<number> | string) {
      return \`value=\${String(value)}\`;
    }`, types: {}, exports: {}, imports: [], codebase: {} }, {});
  assert.match(unionStringModule, /readNeuraleseIfReference/);
  const unionStringExports = {};
  const unionStringModuleExports = new Function('exports', '__natlang', `${unionStringModule}; return exports;`)(unionStringExports, {
    guard: (_id, fn) => fn(), readNeuraleseIfReference: async value => isNeuraleseRef(value) ? `read:${value.$neuralese.id}` : value,
  });
  const showAllSoft = unionStringModuleExports.showAllSoft;
  const showMixed = unionStringModuleExports.showMixed;
  assert.equal(await showAllSoft(neuraleseRef('Neuralese<string>', 'nzs1_kkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkk')),
    'value=read:nzs1_kkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkk');
  assert.equal(await showMixed('ordinary'), 'value=ordinary');
  assert.equal(await showMixed(neuraleseRef('Neuralese<string>', 'nzs1_llllllllllllllllllllllllllllllllllllllllllllllllllll')),
    'value=read:nzs1_llllllllllllllllllllllllllllllllllllllllllllllllllll');

  const jsonModule = compileModule({ kind: 'module', id: 'json-soft-union', name: 'jsonSoftUnion', source: 'jsonSoftUnion.ts', revision: 'r1',
    text: `export async function show(value: Neuralese<string> | Neuralese<number> | string) {
      return JSON.stringify(value);
    }
    export async function ordered(value: Neuralese<string> | string, events: string[]) {
      return JSON.stringify((events.push('value'), value),
        (events.push('replacer-argument'), (key, item) => (events.push('replacer:' + key), item)),
        (events.push('space'), 0));
    }`, types: {}, exports: {}, imports: [], codebase: {} }, {});
  assert.match(jsonModule, /readNeuraleseIfReference/);
  const jsonEvents = [];
  const orderedEvents = [];
  const jsonExports = {};
  const jsonFns = new Function('exports', '__natlang', `${jsonModule}; return exports;`)(jsonExports, {
    guard: (_id, fn) => fn(), readNeuraleseIfReference: async value => {
      if (!isNeuraleseRef(value)) return value;
      jsonEvents.push(`read:${value.$neuralese.type}`);
      orderedEvents.push(`read:${value.$neuralese.type}`);
      if (value.$neuralese.type === 'Neuralese<number>') return 17;
      return { answer: 'soft payload' };
    },
  });
  assert.equal(await jsonFns.show(neuraleseRef('Neuralese<string>', 'nzs1_mmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmm')), '{"answer":"soft payload"}');
  assert.equal(await jsonFns.show(neuraleseRef('Neuralese<number>', 'nzs1_nnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnn')), '17');
  assert.equal(await jsonFns.show('crisp'), '"crisp"');
  jsonEvents.length = 0;
  orderedEvents.length = 0;
  assert.equal(await jsonFns.ordered(neuraleseRef('Neuralese<string>', 'nzs1_oooooooooooooooooooooooooooooooooooooooooooooooooooo'), orderedEvents),
    '{"answer":"soft payload"}');
  assert.deepEqual(orderedEvents, ['value', 'replacer-argument', 'space', 'read:Neuralese<string>', 'replacer:', 'replacer:answer']);
  assert.deepEqual(jsonEvents, ['read:Neuralese<string>']);
  const failedJson = new Function('exports', '__natlang', `${jsonModule}; return exports.show;`)({}, {
    guard: (_id, fn) => fn(), readNeuraleseIfReference: async () => { throw new Error('typed JSON read failed'); },
  });
  await assert.rejects(() => failedJson(neuraleseRef('Neuralese<string>', 'nzs1_pppppppppppppppppppppppppppppppppppppppppppppppppppp')),
    /typed JSON read failed/);

  const orderedModule = compileModule({ kind: 'module', id: 'concat-order', name: 'ordered', source: 'ordered.ts', revision: 'r1',
    text: `export async function show(text: Neuralese<number>, events: string[], receiver: () => string, later: () => Promise<string>) {
      return receiver().concat(text, (events.push('later-argument'), await later()), text);
    }`, types: {}, exports: {}, imports: [], codebase: {} }, {});
  const moduleExports = {};
  const show = new Function('exports', '__natlang', `${orderedModule}; return exports.show;`)(moduleExports, {
    guard: (_id, fn) => fn(), concatNeuralese,
    readNeuralese: async ref => { events.push(`read:${ref.$neuralese.id}`); return 'value'; },
  });
  const events = [];
  const result = await show(neuraleseRef('Neuralese<number>', 'nzs1_cccccccccccccccccccccccccccccccccccccccccccccccccccc'), events, () => {
    events.push('receiver'); return '';
  }, async () => 'later-value');
  assert.equal(result, 'valuelater-valuevalue');
  assert.deepEqual(events, ['receiver', 'later-argument', 'read:nzs1_cccccccccccccccccccccccccccccccccccccccccccccccccccc', 'read:nzs1_cccccccccccccccccccccccccccccccccccccccccccccccccccc']);

  const unionJoinModule = compileModule({ kind: 'module', id: 'union-join', name: 'unionJoin', source: 'unionJoin.ts', revision: 'r1',
    text: `export async function show(values: Neuralese<string>[] | string[]) { return values.join('|'); }
    export async function separator(values: Neuralese<string>[], delimiter: Neuralese<string> | string) { return values.join(delimiter as any); }
    export async function custom(values: Neuralese<string>[], args: string[], events: string[]) {
      return (events.push('receiver'), values).join(...(events.push('spread'), args));
    }`,
    types: {}, exports: {}, imports: [], codebase: {} }, {});
  assert.match(unionJoinModule, /joinNeuralese/);
  const unionJoinExports = {};
  const unionJoinFns = new Function('exports', '__natlang', `${unionJoinModule}; return exports;`)(unionJoinExports, {
    guard: (_id, fn) => fn(), joinNeuralese,
    readNeuralese: async ref => { events.push(`union-read:${ref.$neuralese.id}`);
      return ref.$neuralese.id === 'nzs1_llllllllllllllllllllllllllllllllllllllllllllllllllll' ? ' / ' : 'read value'; },
  });
  const showUnionJoin = unionJoinFns.show;
  const unionJoinAnswer = await showUnionJoin([
    neuraleseRef('Neuralese<string>', 'nzs1_jjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjj'), 'ordinary',
  ]);
  assert.equal(unionJoinAnswer, 'read value|ordinary');
  assert.deepEqual(events.slice(-1), ['union-read:nzs1_jjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjj']);
  const softDelimiter = neuraleseRef('Neuralese<string>', 'nzs1_llllllllllllllllllllllllllllllllllllllllllllllllllll');
  const joinedWithSoftDelimiter = await unionJoinFns.separator([
    neuraleseRef('Neuralese<string>', 'nzs1_mmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmm'),
    neuraleseRef('Neuralese<string>', 'nzs1_nnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnn'),
  ], softDelimiter);
  assert.equal(joinedWithSoftDelimiter, 'read value / read value');
  assert.deepEqual(events.slice(-3), [
    'union-read:nzs1_llllllllllllllllllllllllllllllllllllllllllllllllllll',
    'union-read:nzs1_mmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmm',
    'union-read:nzs1_nnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnn',
  ]);
  assert.equal(await unionJoinFns.separator(['plain', 'strings'], '|'), 'plain|strings');
  const customJoinEvents = [];
  const customJoinValues = [neuraleseRef('Neuralese<string>', 'nzs1_kkklllllllllllllllllllllllllllllllllllllllllllllllll')];
  let customJoinProxy;
  customJoinValues.join = function (...args) {
    customJoinEvents.push(`custom:${this === customJoinProxy}:${args.join('|')}`);
    return 'custom join';
  };
  customJoinProxy = new Proxy(customJoinValues, { get(target, property, receiver) {
    if (property === 'join') customJoinEvents.push('method');
    return Reflect.get(target, property, receiver);
  } });
  assert.equal(await unionJoinFns.custom(customJoinProxy, ['first', 'second'], customJoinEvents), 'custom join');
  assert.deepEqual(customJoinEvents, ['receiver', 'method', 'spread', 'custom:true:first|second']);
  const customSoftSeparatorEvents = [];
  const customSoftSeparatorValues = [neuraleseRef('Neuralese<string>', 'nzs1_oooooooooooooooooooooooooooooooooooooooooooooooooooo')];
  const customSoftSeparator = neuraleseRef('Neuralese<string>', 'nzs1_pppppppppppppppppppppppppppppppppppppppppppppppppppp');
  customSoftSeparatorValues.join = function (delimiter) {
    customSoftSeparatorEvents.push(`custom:${this === customSoftSeparatorValues}:${delimiter === customSoftSeparator}`);
    return 'custom soft separator';
  };
  assert.equal(await unionJoinFns.separator(customSoftSeparatorValues, customSoftSeparator), 'custom soft separator');
  assert.deepEqual(customSoftSeparatorEvents, ['custom:true:true'], 'custom joins receive the original typed separator without implicit readout');

  const spreadModule = compileModule({ kind: 'module', id: 'concat-spread-order', name: 'spreadOrder', source: 'spreadOrder.ts', revision: 'r1',
    text: `export async function show(values: (Neuralese<string> | string)[], events: string[], receiver: () => string) {
      return receiver().concat(...(events.push('spread'), values), (events.push('tail'), 'end'));
    }`, types: {}, exports: {}, imports: [], codebase: {} }, {});
  const spreadExports = {};
  const showSpread = new Function('exports', '__natlang', `${spreadModule}; return exports.show;`)(spreadExports, {
    guard: (_id, fn) => fn(), concatNeuralese,
    readNeuralese: async ref => { events.push(`read:${ref.$neuralese.id}`); return 'soft'; },
  });
  events.length = 0;
  const spreadAnswer = await showSpread([
    neuraleseRef('Neuralese<string>', 'nzs1_hhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhh'), 'middle',
    neuraleseRef('Neuralese<string>', 'nzs1_iiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiii'),
  ], events, () => { events.push('receiver'); return 'start'; });
  assert.equal(spreadAnswer, 'startsoftmiddlesoftend');
  assert.deepEqual(events, ['receiver', 'spread', 'tail', 'read:nzs1_hhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhh', 'read:nzs1_iiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiii']);

  const spreadOrder = [];
  const spreadValues = ['before', neuraleseRef('Neuralese<number>', 'nzs1_gggggggggggggggggggggggggggggggggggggggggggggggggggg'), null,
    { toString() { spreadOrder.push('ordinary-coercion'); return 'after'; } }];
  const spreadResult = await concatNeuralese('', ''.concat, [...spreadValues], async ref => {
    spreadOrder.push(`typed-read:${ref.$neuralese.id}`); return 7;
  });
  assert.equal(spreadResult, 'before7nullafter');
  assert.deepEqual(spreadOrder, ['typed-read:nzs1_gggggggggggggggggggggggggggggggggggggggggggggggggggg', 'ordinary-coercion']);

  const order = [];
  const items = ['label', 2, neuraleseRef('Neuralese<string>', 'nzs1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'), , null,
    neuraleseRef('Neuralese<string>', 'nzs1_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'), neuraleseRef('Neuralese<null>', 'nzs1_dddddddddddddddddddddddddddddddddddddddddddddddddddd')];
  const joined = (await joinNeuralese(items, Array.prototype.join, [':'], async ref => {
    order.push(ref.$neuralese.id);
    if (ref.$neuralese.type === 'Neuralese<null>') return null;
    return ref.$neuralese.id.includes('aaaa') ? 'first' : 'last';
  })).value;
  assert.equal(joined, 'label:2:first:::last:');
  assert.deepEqual(order, ['nzs1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'nzs1_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'nzs1_dddddddddddddddddddddddddddddddddddddddddddddddddddd']);
  const separatorOrder = [];
  const separatorItems = new Proxy([neuraleseRef('Neuralese<string>', 'nzs1_cccccccccccccccccccccccccccccccccccccccccccccccccccc'), 'plain'], {
    get(target, property, receiver) {
      if (property === 'length') separatorOrder.push('length');
      if (property === '0' || property === '1') separatorOrder.push(`item:${property}`);
      return Reflect.get(target, property, receiver);
    },
  });
  const softSeparator = neuraleseRef('Neuralese<string>', 'nzs1_dddddddddddddddddddddddddddddddddddddddddddddddddddd');
  const softSeparated = await joinNeuralese(separatorItems, Array.prototype.join, [softSeparator], async ref => {
    separatorOrder.push(`read:${ref.$neuralese.id}`);
    return ref.$neuralese.id === softSeparator.$neuralese.id ? ' / ' : 'resolved';
  });
  assert.equal(softSeparated.value, 'resolved / plain');
  assert.deepEqual(separatorOrder, ['length', 'read:nzs1_dddddddddddddddddddddddddddddddddddddddddddddddddddd', 'item:0', 'read:nzs1_cccccccccccccccccccccccccccccccccccccccccccccccccccc', 'item:1']);
  const crispSeparator = await joinNeuralese(['a', 'b'], Array.prototype.join, ['|'], async () => {
    assert.fail('crisp separators do not need typed readout');
  });
  assert.equal(crispSeparator.value, 'a|b');
  const chunkBoundaryValues = new Array(65537).fill('x');
  assert.equal((await joinNeuralese(chunkBoundaryValues, Array.prototype.join, ['|'], async () => 'unused')).value,
    chunkBoundaryValues.join('|'), 'chunked assembly preserves separators across the scratch boundary');
  assert.equal((await joinNeuralese(new Array(65536).fill(null), Array.prototype.join, [''], async () => 'unused')).value,
    '', 'empty chunks with an empty separator contribute no output');
  const failedSeparatorOrder = [];
  const failedSeparatorItems = new Proxy(['first', 'second'], {
    get(target, property, receiver) {
      if (property === 'length') failedSeparatorOrder.push('length');
      if (property === '0' || property === '1') failedSeparatorOrder.push(`item:${property}`);
      return Reflect.get(target, property, receiver);
    },
  });
  await assert.rejects(() => joinNeuralese(failedSeparatorItems, Array.prototype.join, [softSeparator], async () => {
    failedSeparatorOrder.push('separator-read'); throw new Error('separator unavailable');
  }), /separator unavailable/);
  assert.deepEqual(failedSeparatorOrder, ['length', 'separator-read'], 'a failed separator read precedes all indexed gets');

  for (const [reportedLength, expected, expectedIndices] of [
    [2.9, 'one|two', ['0', '1']], ['2', 'one|two', ['0', '1']],
    [undefined, '', []], [-3, '', []],
  ]) {
    const lengthEvents = [];
    const lengthProxy = new Proxy([
      neuraleseRef('Neuralese<string>', 'nzs1_llllllllllllllllllllllllllllllllllllllllllllllllllll'),
      neuraleseRef('Neuralese<string>', 'nzs1_mmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmm'),
    ], {
      get(target, property, receiver) {
        if (property === 'length') { lengthEvents.push('length'); return reportedLength; }
        if (property === '0' || property === '1') lengthEvents.push(`item:${property}`);
        return Reflect.get(target, property, receiver);
      },
    });
    const joinedLength = await joinNeuralese(lengthProxy, Array.prototype.join, [softSeparator], async () => {
      lengthEvents.push('read');
      const id = lengthEvents.at(-2);
      return id === 'length' ? '|' : id === 'item:0' ? 'one' : 'two';
    });
    assert.equal(joinedLength.value, expected);
    const expectedEvents = ['length', 'read'];
    for (const index of expectedIndices) expectedEvents.push(`item:${index}`, 'read');
    assert.deepEqual(lengthEvents, expectedEvents);
  }

  for (const invalidLength of [1n, Symbol('length'), Object(1n), { valueOf() { return 1n; } }]) {
    const invalidLengthEvents = [];
    const invalidLengthProxy = new Proxy(['one'], {
      get(target, property, receiver) {
        if (property === 'length') { invalidLengthEvents.push('length'); return invalidLength; }
        if (property === '0') invalidLengthEvents.push('item:0');
        return Reflect.get(target, property, receiver);
      },
    });
    await assert.rejects(() => joinNeuralese(invalidLengthProxy, Array.prototype.join, [softSeparator], async () => {
      invalidLengthEvents.push('separator-read'); return '|';
    }), TypeError);
    assert.deepEqual(invalidLengthEvents, ['length'], 'ToLength errors happen before separator or indexed gets');
  }

  const coercionOrder = [];
  const customJoined = (await joinNeuralese([{ toString() { coercionOrder.push('object-before'); return 'before'; } },
    neuraleseRef('Neuralese<number>', 'nzs1_eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'),
    { toString() { coercionOrder.push('object-after'); return 'after'; } }], Array.prototype.join, ['|'], async () => {
    coercionOrder.push('typed-read'); return 7;
  })).value;
  assert.equal(customJoined, 'before|7|after');
  assert.deepEqual(coercionOrder, ['object-before', 'typed-read', 'object-after']);
  const nestedCycle = [];
  nestedCycle.push(nestedCycle);
  assert.equal((await joinNeuralese([neuraleseRef('Neuralese<string>', 'nzs1_ffffffffffffffffffffffffffffffffffffffffffffffffffff'), ['nested', 'array'], nestedCycle],
    Array.prototype.join, ['|'], async () => 'soft')).value, 'soft|nested,array|');
  const customEvents = [];
  const customArray = [neuraleseRef('Neuralese<string>', 'nzs1_gggggggggggggggggggggggggggggggggggggggggggggggggggg')];
  const customMethod = function (...args) {
    customEvents.push(`call:${this === customArray}:${args.join('|')}`);
    return Promise.resolve('custom result');
  };
  customArray.join = customMethod;
  const customValue = await joinNeuralese(customArray, customMethod, ['separator', 'extra'], async () => {
    customEvents.push('unexpected read'); return 'payload';
  });
  assert.ok(customValue.value instanceof Promise, 'a custom join thenable is not assimilated by async readout');
  assert.deepEqual(await customValue.value, 'custom result');
  assert.deepEqual(customEvents, ['call:true:separator|extra']);

  let hasCount = 0;
  let lengthReads = 0;
  const indexReads = [];
  const inherited = Object.create(Array.prototype);
  inherited[1] = 'inherited';
  const proxy = new Proxy(Object.setPrototypeOf(['first', , 'last'], inherited), {
    has(target, property) { hasCount++; return Reflect.has(target, property); },
    get(target, property, receiver) {
      if (property === 'length') lengthReads++;
      if (property === '0' || property === '1' || property === '2') indexReads.push(property);
      return Reflect.get(target, property, receiver);
    },
  });
  assert.equal((await joinNeuralese(proxy, Array.prototype.join, ['|'], async value => value)).value, 'first|inherited|last');
  assert.equal(hasCount, 0, 'native join reads indexed values without a separate has trap');
  assert.equal(lengthReads, 1);
  assert.deepEqual(indexReads, ['0', '1', '2']);
});

test('receiver-only String methods read declared soft strings before native lookup', async () => {
  const scope = { types: {}, inputs: [
    { name: 'text', type: 'Neuralese<string> | string' }, { name: 'events', type: 'unknown[]' },
  ], locals: [], captures: [], imports: [], returns: 'number' };
  for (const method of ['trim', 'trimStart', 'trimEnd', 'toLowerCase', 'toUpperCase',
    'includes', 'startsWith', 'endsWith', 'indexOf', 'lastIndexOf', 'slice', 'substring']) {
    const args = ['includes', 'startsWith', 'endsWith', 'indexOf', 'lastIndexOf'].includes(method) ? "'soft'" : '0, 4';
    const source = `events.push(text.${method}(${args})); return events.length;`;
    const analysis = analyzeEvalSnippet(source, scope);
    assert.deepEqual(analysis.diagnostics, [], method);
    assert.deepEqual(analysis.readouts.map(item => source.slice(item.start, item.end)), ['text'], method);
  }
  const sync = analyzeEvalSnippet('function sync(text: Neuralese<string>) { return text.trim(); }', scope);
  assert.ok(sync.diagnostics.some(item => item.code === 'neuralese-readout-sync'));
  const opaque = analyzeEvalSnippet('return text.trim();', { ...scope,
    inputs: [{ name: 'text', type: 'Neuralese<{ value: string }>' }, { name: 'events', type: 'unknown[]' }] });
  assert.ok(opaque.diagnostics.some(item => item.code === 'neuralese-opaque-access'));

  const source = 'events.push(text.trim()); return events.length;';
  const compiled = compileScopeSnippet(source, { inputBindings: ['text', 'events'], neuralese: true,
    analyze: text => analyzeEvalSnippet(text, scope) });
  assert.equal(compiled.ok, true, JSON.stringify(compiled.diagnostics));
  assert.match(compiled.program, /readNeuraleseIfReference/);
  const module = compileModule({ kind: 'module', id: 'soft-string-receiver', name: 'softStringReceiver',
    source: 'softStringReceiver.ts', revision: 'r1',
    text: `export async function apply(text: Neuralese<string> | string, events: unknown[]) {
      events.push(text.trim()); return events.length;
    }`, types: {}, exports: {}, imports: [], codebase: {} }, {});
  assert.match(module, /readNeuraleseIfReference/);
  let observed = [];
  const moduleExports = {};
  const moduleFunctions = new Function('exports', '__natlang', `${module}; return exports;`)(moduleExports, {
    guard: (_id, fn) => fn(), readNeuraleseIfReference: async value => {
      if (!isNeuraleseRef(value)) return value;
      observed.push('read'); return '  soft text  ';
    },
  });

  const sentinel = {};
  Object.defineProperty(sentinel, 'then', { get() { observed.push('then-get'); return undefined; } });
  const original = Object.getOwnPropertyDescriptor(String.prototype, 'trim');
  try {
    const runScope = scopeFunction('__natlang_frozen', '__natlang_copy', '__natlang_settle', '__natlang_output', '__live',
      `${compiled.program}; return __natlang_scope;`)(value => value, value => value, async value => value,
      output => output.result, { readNeuraleseIfReference: async value => {
        if (!isNeuraleseRef(value)) return value;
        observed.push('read'); return '  soft text  ';
      }, readNeuralese: async value => value });
    const normalEvents = [], normalTrace = [];
    observed = normalTrace;
    const normalScope = scopeFunction('__natlang_frozen', '__natlang_copy', '__natlang_settle', '__natlang_output', '__live',
      `${compiled.program}; return __natlang_scope;`)(value => value, value => value, async value => value,
      output => output.result, { readNeuraleseIfReference: async value => {
        if (!isNeuraleseRef(value)) return value;
        observed.push('read'); return '  Soft Text  ';
      }, readNeuralese: async value => value });
    assert.equal(await normalScope({ text: neuraleseRef('Neuralese<string>', 'nzs1_wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww'),
      events: normalEvents }, {}, {}), 1);
    assert.deepEqual(normalEvents, ['Soft Text']);
    assert.deepEqual(normalTrace, ['read']);

    Object.defineProperty(String.prototype, 'trim', { configurable: true, get() {
      observed.push('lookup');
      return function () { observed.push(`call:${String(this)}`); return sentinel; };
    } });

    const softEvents = [], softTrace = [];
    observed = softTrace;
    assert.equal(await runScope({ text: neuraleseRef('Neuralese<string>', 'nzs1_tttttttttttttttttttttttttttttttttttttttttttttttttttt'), events: softEvents }, {}, {}), 1);
    assert.deepEqual(softEvents, [sentinel]);
    assert.deepEqual(softTrace, ['read', 'lookup', 'call:  soft text  ']);

    const moduleEvents = [], moduleTrace = [];
    observed = moduleTrace;
    const moduleRefs = moduleFunctions.apply(neuraleseRef('Neuralese<string>', 'nzs1_uuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuu'), moduleEvents);
    assert.equal(await moduleRefs, 1);
    assert.deepEqual(moduleEvents, [sentinel]);
    assert.deepEqual(moduleTrace, ['read', 'lookup', 'call:  soft text  ']);

    const crispEvents = [], crispTrace = [];
    observed = crispTrace;
    const crispScope = scopeFunction('__natlang_frozen', '__natlang_copy', '__natlang_settle', '__natlang_output', '__live',
      `${compiled.program}; return __natlang_scope;`)(value => value, value => value, async value => value,
      output => output.result, { readNeuraleseIfReference: async value => {
        if (!isNeuraleseRef(value)) return value;
        crispEvents.push('read'); return 'unexpected';
      }, readNeuralese: async value => value });
    assert.equal(await crispScope({ text: 'ordinary', events: crispEvents }, {}, {}), 1);
    assert.deepEqual(crispEvents, [sentinel]);
    assert.deepEqual(crispTrace, ['lookup', 'call:ordinary'], 'crisp union arms keep native string dispatch without a trained read');

    const failedEvents = [], failedTrace = [];
    observed = failedTrace;
    const failedScope = scopeFunction('__natlang_frozen', '__natlang_copy', '__natlang_settle', '__natlang_output', '__live',
      `${compiled.program}; return __natlang_scope;`)(value => value, value => value, async value => value,
      output => output.result, { readNeuraleseIfReference: async () => {
        observed.push('read'); throw new Error('string receiver read failed');
      }, readNeuralese: async value => value });
    await assert.rejects(() => failedScope({ text: neuraleseRef('Neuralese<string>', 'nzs1_vvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvv'),
      events: failedEvents }, {}, {}), /string receiver read failed/);
    assert.deepEqual(failedEvents, []);
    assert.deepEqual(failedTrace, ['read'], 'a failed receiver read stops before native method lookup');
  } finally {
    Object.defineProperty(String.prototype, 'trim', original);
  }
});

test('argument-taking String receivers preserve typed readout and native call order', async () => {
  const scope = { types: {}, inputs: [
    { name: 'text', type: 'Neuralese<string> | string' }, { name: 'events', type: 'unknown[]' },
  ], locals: [], captures: [], imports: [], returns: 'number' };
  const source = "events.push(text.includes((events.push('arg'), trace.push('arg'), 'Soft'))); return events.length;";
  scope.inputs.push({ name: 'trace', type: 'unknown[]' });
  const analysis = analyzeEvalSnippet(source, scope);
  assert.deepEqual(analysis.diagnostics, []);
  assert.deepEqual(analysis.readouts.map(item => source.slice(item.start, item.end)), ['text']);
  const softArgument = analyzeEvalSnippet('return text.includes(term);', { ...scope,
    inputs: [...scope.inputs, { name: 'term', type: 'Neuralese<string>' }] });
  assert.ok(softArgument.diagnostics.some(item => item.code === 'neuralese-opaque-access'),
    'this receiver convenience does not add an implicit readout for search arguments');
  const compiled = compileScopeSnippet(source, { inputBindings: ['text', 'events', 'trace'], neuralese: true,
    analyze: text => analyzeEvalSnippet(text, scope) });
  assert.equal(compiled.ok, true, JSON.stringify(compiled.diagnostics));

  const events = [], trace = [];
  const sentinel = {};
  const scopeFn = scopeFunction('__natlang_frozen', '__natlang_copy', '__natlang_settle', '__natlang_output', '__live',
    `${compiled.program}; return __natlang_scope;`)(value => value, value => value, async value => value,
    output => output.result, { readNeuraleseIfReference: async value => {
      if (!isNeuraleseRef(value)) return value;
      trace.push('read'); return 'Soft text';
    }, readNeuralese: async value => value });
  const original = Object.getOwnPropertyDescriptor(String.prototype, 'includes');
  try {
    Object.defineProperty(String.prototype, 'includes', { configurable: true, get() {
      trace.push('lookup');
      return function (...args) { trace.push(`call:${String(this)}:${args.join('|')}`); return sentinel; };
    } });
    assert.equal(await scopeFn({ text: neuraleseRef('Neuralese<string>', 'nzs1_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'), events, trace }, {}, {}), 2);
    assert.deepEqual(trace, ['read', 'lookup', 'arg', 'call:Soft text:Soft']);
    assert.deepEqual(events, ['arg', sentinel]);
  } finally {
    Object.defineProperty(String.prototype, 'includes', original);
  }

  const module = compileModule({ kind: 'module', id: 'soft-string-argument-method', name: 'softStringArgumentMethod',
    source: 'softStringArgumentMethod.ts', revision: 'r1',
    text: `export async function apply(text: Neuralese<string> | string, term: string) {
      return [text.includes(term), text.startsWith(term), text.endsWith(term), text.indexOf(term),
        text.lastIndexOf(term), text.slice(0, 4), text.substring(0, 4)];
    }`, types: {}, exports: {}, imports: [], codebase: {} }, {});
  assert.match(module, /readNeuraleseIfReference/);
  const exports = {};
  const moduleFns = new Function('exports', '__natlang', `${module}; return exports;`)(exports, {
    guard: (_id, fn) => fn(), readNeuraleseIfReference: async value => isNeuraleseRef(value) ? 'Soft text' : value,
  });
  assert.deepEqual(await moduleFns.apply(neuraleseRef('Neuralese<string>', 'nzs1_yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy'), 'Soft'),
    [true, true, false, 0, 0, 'Soft', 'Soft']);
});

test('Array#toString preserves native and custom join dispatch while reading only direct soft elements', async () => {
  const inherited = Object.create(Array.prototype);
  inherited[1] = neuraleseRef('Neuralese<string>', 'nzs1_rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr');
  const events = [];
  const receiver = new Proxy(Object.setPrototypeOf(['first', , 'last'], inherited), {
    get(target, property, receiver) {
      if (property === 'join') events.push('join');
      if (property === 'length') events.push('length');
      if (property === '0' || property === '1' || property === '2') events.push(`item:${property}`);
      return Reflect.get(target, property, receiver);
    },
  });
  const output = await arrayToStringNeuralese(receiver, Array.prototype.toString, [], async ref => {
    events.push(`read:${ref.$neuralese.id}`); return 'inherited-soft';
  });
  assert.equal(output.value, 'first,inherited-soft,last');
  assert.deepEqual(events, ['join', 'length', 'item:0', 'item:1',
    'read:nzs1_rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr', 'item:2']);

  const thenable = Promise.resolve('custom join output');
  const customJoinEvents = [];
  const customJoinArray = [neuraleseRef('Neuralese<string>', 'nzs1_ssssssssssssssssssssssssssssssssssssssssssssssssssss')];
  Object.defineProperty(customJoinArray, 'join', { get() {
    customJoinEvents.push('join-get');
    return function (...args) {
      customJoinEvents.push(`join-call:${this === customJoinArray}:${args.length}`);
      return thenable;
    };
  } });
  const customJoinResult = await arrayToStringNeuralese(customJoinArray, Array.prototype.toString, [], async () => {
    customJoinEvents.push('unexpected-read'); return 'payload';
  });
  assert.equal(customJoinResult.value, thenable, 'a custom join thenable is not assimilated by the helper');
  assert.deepEqual(customJoinEvents, ['join-get', 'join-call:true:0']);

  const nonCallableJoin = [neuraleseRef('Neuralese<string>', 'nzs1_tttttttttttttttttttttttttttttttttttttttttttttttttttt')];
  nonCallableJoin.join = 3;
  assert.equal((await arrayToStringNeuralese(nonCallableJoin, Array.prototype.toString, [], async () => {
    assert.fail('fallback object tag does not read array elements');
  })).value, '[object Array]');

  const nestedReads = [];
  const nestedSoft = neuraleseRef('Neuralese<string>', 'nzs1_vvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvv');
  const nestedOutput = await arrayToStringNeuralese([[nestedSoft], nestedSoft], Array.prototype.toString, [], async ref => {
    nestedReads.push(ref.$neuralese.id); return 'direct soft';
  });
  assert.equal(nestedOutput.value, '[object Object],direct soft');
  assert.deepEqual(nestedReads, ['nzs1_vvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvv'], 'nested arrays retain native opaque stringification');

  const getterErrorEvents = [];
  const throwingJoinGetter = [1];
  Object.defineProperty(throwingJoinGetter, 'join', { get() {
    getterErrorEvents.push('join-get'); throw new Error('join getter failed');
  } });
  await assert.rejects(() => arrayToStringNeuralese(throwingJoinGetter, Array.prototype.toString, [], async () => 'unused'),
    /join getter failed/);
  assert.deepEqual(getterErrorEvents, ['join-get']);

  const customToStringPromise = Promise.resolve('custom toString');
  const customToStringReceiver = [neuraleseRef('Neuralese<string>', 'nzs1_uuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuu')];
  const customToString = function (value) {
    assert.equal(this, customToStringReceiver);
    assert.equal(value, 'argument');
    return customToStringPromise;
  };
  assert.equal((await arrayToStringNeuralese(customToStringReceiver, customToString, ['argument'], async () => {
    assert.fail('custom toString does not imply typed element readout');
  })).value, customToStringPromise);
  const throwingToString = () => { throw new Error('custom toString failed'); };
  await assert.rejects(() => arrayToStringNeuralese(customToStringReceiver, throwingToString, [], async () => {
    assert.fail('failed custom method does not imply typed element readout');
  }), /custom toString failed/);
  await assert.rejects(() => arrayToStringNeuralese(customToStringReceiver, Array.prototype.toString, [], async () => {
    throw new Error('typed element unavailable');
  }), /typed element unavailable/);
});

test('the default Error constructor reads a typed message after evaluating its arguments', async () => {
  const scope = { ...TEXT_SCOPE, inputs: [
    { name: 'text', type: 'Neuralese<string> | string' }, { name: 'events', type: 'string[]' }], returns: 'string' };
  for (const source of [
    'return new Error((events.push("message"), text), (events.push("options"), { cause: "cause" })).message;',
    'return Error((events.push("message"), text), (events.push("options"), { cause: "cause" })).message;',
  ]) {
    const analysis = analyzeEvalSnippet(source, scope);
    assert.deepEqual(analysis.diagnostics, []);
    assert.deepEqual(analysis.readouts.map(item => [item.kind, item.conditional]), [['error', true]]);
    const compiled = compileScopeSnippet(source, { inputBindings: ['text', 'events'], neuralese: true,
      analyze: text => analyzeEvalSnippet(text, scope) });
    const events = [];
    const run = scopeFunction('__natlang_frozen', '__natlang_copy', '__natlang_settle', '__natlang_output', '__live',
      `${compiled.program}; return __natlang_scope;`)(value => value, value => value, async value => value,
      output => output.result, { readNeuraleseIfReference: async value => {
        if (!isNeuraleseRef(value)) return value;
        events.push('read'); return 'resolved message';
      } });
    const message = await run({ text: neuraleseRef('Neuralese<string>', 'nzs1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'), events }, {}, {});
    assert.equal(message, 'resolved message');
    assert.deepEqual(events, ['message', 'options', 'read']);
    events.length = 0;
    assert.equal(await run({ text: 'crisp message', events }, {}, {}), 'crisp message');
    assert.deepEqual(events, ['message', 'options']);
  }

  const module = compileModule({ kind: 'module', id: 'error-soft-message', name: 'errorMessage', source: 'errorMessage.ts', revision: 'r1',
    text: `export async function show(text: Neuralese<string> | string, events: string[]) {
      return new Error((events.push('message'), text), (events.push('options'), { cause: 'cause' })).message;
    }`, types: {}, exports: {}, imports: [], codebase: {} }, {});
  const exports = {};
  const moduleFns = new Function('exports', '__natlang', `${module}; return exports;`)(exports, {
    guard: (_id, fn) => fn(), readNeuraleseIfReference: async value => {
      if (!isNeuraleseRef(value)) return value;
      return 'module message';
    },
  });
  const events = [];
  assert.equal(await moduleFns.show(neuraleseRef('Neuralese<string>', 'nzs1_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'), events), 'module message');
  assert.deepEqual(events, ['message', 'options']);
});

test('standard String text arguments read soft values after the native call arguments', async () => {
  const scope = { types: {}, inputs: [
    { name: 'label', type: 'string' }, { name: 'query', type: 'Neuralese<string> | string' },
    { name: 'padding', type: 'Neuralese<string> | string' }, { name: 'events', type: 'string[]' },
    { name: 'service', type: '{ includes(value: Neuralese<string>): boolean }' },
  ], locals: [], captures: [], imports: [], returns: 'string' };
  const source = `return String((events.push('receiver'), label).includes((events.push('query'), query),
    (events.push('position'), 1)));`;
  const analysis = analyzeEvalSnippet(source, scope);
  assert.deepEqual(analysis.diagnostics, []);
  assert.deepEqual(analysis.readouts.map(item => [item.kind, item.argument, item.conditional]), [['string-argument', 0, true]]);
  const custom = analyzeEvalSnippet('return String(service.includes(query));', scope);
  assert.deepEqual(custom.diagnostics, []);
  assert.deepEqual(custom.readouts, [], 'a same-named user service method remains an ordinary function contract');
  const compiled = compileScopeSnippet(source, { inputBindings: ['label', 'query', 'events'], neuralese: true,
    analyze: text => analyzeEvalSnippet(text, scope) });
  const events = [];
  const run = scopeFunction('__natlang_frozen', '__natlang_copy', '__natlang_settle', '__natlang_output', '__live',
    `${compiled.program}; return __natlang_scope;`)(value => value, value => value, async value => value,
    output => output.result, { readNeuraleseIfReference: async value => {
      if (!isNeuraleseRef(value)) return value;
      events.push('read'); return 'ello';
    } });
  assert.equal(await run({ label: 'hello', query: neuraleseRef('Neuralese<string>', 'nzs1_cccccccccccccccccccccccccccccccccccccccccccccccccccc'), events }, {}, {}), 'true');
  assert.deepEqual(events, ['receiver', 'query', 'position', 'read']);
  events.length = 0;
  assert.equal(await run({ label: 'hello', query: 'ello', events }, {}, {}), 'true');
  assert.deepEqual(events, ['receiver', 'query', 'position']);

  const module = compileModule({ kind: 'module', id: 'string-soft-args', name: 'stringArgs', source: 'stringArgs.ts', revision: 'r1',
    text: `export async function search(label: string, query: Neuralese<string> | string, events: string[]) {
      return (events.push('receiver'), label).includes((events.push('query'), query), (events.push('position'), 1));
    }
    export async function pad(padding: Neuralese<string> | string, events: string[]) {
      return 'x'.padStart((events.push('length'), 3), (events.push('padding'), padding));
    }`, types: {}, exports: {}, imports: [], codebase: {} }, {});
  const moduleEvents = [];
  const moduleFns = new Function('exports', '__natlang', `${module}; return exports;`)({}, {
    guard: (_id, fn) => fn(), readNeuraleseIfReference: async value => {
      if (!isNeuraleseRef(value)) return value;
      moduleEvents.push('read'); return value.$neuralese.id.endsWith('d') ? 'ello' : '*';
    },
  });
  assert.equal(await moduleFns.search('hello', neuraleseRef('Neuralese<string>', 'nzs1_dddddddddddddddddddddddddddddddddddddddddddddddddddd'), moduleEvents), true);
  assert.deepEqual(moduleEvents, ['receiver', 'query', 'position', 'read']);
  moduleEvents.length = 0;
  assert.equal(await moduleFns.pad(neuraleseRef('Neuralese<string>', 'nzs1_eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'), moduleEvents), '**x');
  assert.deepEqual(moduleEvents, ['length', 'padding', 'read']);
});

test('soft string replace reads the receiver before native method lookup and string arguments', async () => {
  const scope = { types: {}, inputs: [
    { name: 'priorNotes', type: 'Neuralese<string> | string' }, { name: 'events', type: 'string[]' },
  ], locals: [], captures: [], imports: [], returns: 'string' };
  const source = `return ((events.push('receiver'), priorNotes)).replace(
    (events.push('search'), 'old'), (events.push('replacement'), 'new'));`;
  const analysis = analyzeEvalSnippet(source, scope);
  assert.deepEqual(analysis.diagnostics, []);
  assert.deepEqual(analysis.readouts.map(item => [item.kind, item.conditional]), [['string-replace', true]]);
  const compiled = compileScopeSnippet(source, { inputBindings: ['priorNotes', 'events'], neuralese: true,
    analyze: text => analyzeEvalSnippet(text, scope) });
  assert.equal(compiled.ok, true, JSON.stringify(compiled.diagnostics));

  const events = [];
  let failRead = false;
  const run = scopeFunction('__natlang_frozen', '__natlang_copy', '__natlang_settle', '__natlang_output', '__live',
    `${compiled.program}; return __natlang_scope;`)(value => value, value => value, async value => value,
    output => output.result, { readNeuraleseIfReference: async value => {
      if (!isNeuraleseRef(value)) return value;
      events.push('read');
      if (failRead) throw new Error('replace read failed');
      return 'old old';
    }, invokeWithReceiver: (method, receiver, args) => Reflect.apply(method, receiver, args) });

  const original = Object.getOwnPropertyDescriptor(String.prototype, 'replace');
  try {
    Object.defineProperty(String.prototype, 'replace', { configurable: true, get() {
      events.push('lookup');
      return function (...args) {
        events.push('invoke');
        return Reflect.apply(original.value, this, args);
      };
    } });
    const softResult = await run({ priorNotes: neuraleseRef('Neuralese<string>', 'nzs1_rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr'), events }, {}, {});
    assert.equal(softResult, 'new old');
    assert.deepEqual(events, ['receiver', 'read', 'lookup', 'search', 'replacement', 'invoke']);

    events.length = 0;
    const crispResult = await run({ priorNotes: 'old old', events }, {}, {});
    assert.equal(crispResult, 'new old');
    assert.deepEqual(events, ['receiver', 'lookup', 'search', 'replacement', 'invoke']);

    events.length = 0;
    failRead = true;
    await assert.rejects(() => run({ priorNotes: neuraleseRef('Neuralese<string>', 'nzs1_rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr'), events }, {}, {}),
      /replace read failed/);
    assert.deepEqual(events, ['receiver', 'read'], 'a failed read occurs before native lookup or argument evaluation');
    failRead = false;

    events.length = 0;
    Object.defineProperty(String.prototype, 'replace', { configurable: true, get() {
      events.push('lookup'); throw new Error('replace getter failed');
    } });
    await assert.rejects(() => run({ priorNotes: neuraleseRef('Neuralese<string>', 'nzs1_rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr'), events }, {}, {}),
      /replace getter failed/);
    assert.deepEqual(events, ['receiver', 'read', 'lookup'], 'a throwing prototype getter prevents argument evaluation');

    events.length = 0;
    Object.defineProperty(String.prototype, 'replace', { configurable: true, get() {
      events.push('lookup'); return 17;
    } });
    await assert.rejects(() => run({ priorNotes: neuraleseRef('Neuralese<string>', 'nzs1_rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr'), events }, {}, {}), TypeError);
    assert.deepEqual(events, ['receiver', 'read', 'lookup', 'search', 'replacement'],
      'native non-callable method failure occurs after arguments evaluate');

    events.length = 0;
    Object.defineProperty(String.prototype, 'replace', { configurable: true, get() {
      events.push('lookup'); return function () { events.push('invoke'); throw new Error('replace method failed'); };
    } });
    await assert.rejects(() => run({ priorNotes: neuraleseRef('Neuralese<string>', 'nzs1_rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr'), events }, {}, {}),
      /replace method failed/);
    assert.deepEqual(events, ['receiver', 'read', 'lookup', 'search', 'replacement', 'invoke']);
  } finally {
    Object.defineProperty(String.prototype, 'replace', original);
  }

  const pureScope = { ...scope, inputs: [{ name: 'priorNotes', type: 'Neuralese<string>' }] };
  const pureSource = `return priorNotes.replace('old', 'new');`;
  const pureAnalysis = analyzeEvalSnippet(pureSource, pureScope);
  assert.deepEqual(pureAnalysis.diagnostics, []);
  assert.deepEqual(pureAnalysis.readouts.map(item => [item.kind, item.conditional]), [['string-replace', undefined]]);
  const pureCompiled = compileScopeSnippet(pureSource, { inputBindings: ['priorNotes'], neuralese: true,
    analyze: text => analyzeEvalSnippet(text, pureScope) });
  const pureRun = scopeFunction('__natlang_frozen', '__natlang_copy', '__natlang_settle', '__natlang_output', '__live',
    `${pureCompiled.program}; return __natlang_scope;`)(value => value, value => value, async value => value,
    output => output.result, { readNeuralese: async () => 'old notes',
      invokeWithReceiver: (method, receiver, args) => Reflect.apply(method, receiver, args) });
  assert.equal(await pureRun({ priorNotes: neuraleseRef('Neuralese<string>', 'nzs1_rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr') }, {}, {}), 'new notes');

  const module = compileModule({ kind: 'module', id: 'soft-string-replace', name: 'replaceNotes', source: 'replaceNotes.ts', revision: 'r1',
    text: `export async function replaceNotes(priorNotes: Neuralese<string> | string) {
      return priorNotes.replace('old', 'new');
    }`, types: {}, exports: {}, imports: [], codebase: {} }, {});
  const moduleFns = new Function('exports', '__natlang', `${module}; return exports;`)({}, {
    guard: (_id, fn) => fn(), readNeuraleseIfReference: async value => isNeuraleseRef(value) ? 'old notes' : value,
    invokeWithReceiver: (method, receiver, args) => Reflect.apply(method, receiver, args),
  });
  assert.equal(await moduleFns.replaceNotes(neuraleseRef('Neuralese<string>', 'nzs1_rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr')), 'new notes');

  const sync = analyzeEvalSnippet('function syncReplace(priorNotes: Neuralese<string>) { return priorNotes.replace("old", "new"); }',
    { ...scope, returns: 'string' });
  assert.ok(sync.diagnostics.some(item => item.code === 'neuralese-readout-sync'),
    'a synchronous function cannot receive an injected asynchronous read');
  const regex = analyzeEvalSnippet('priorNotes.replace(/old/, "new");', scope);
  assert.ok(regex.diagnostics.some(item => item.code === 'neuralese-opaque-access'),
    'RegExp search overloads remain outside the string-only path');
  const callback = analyzeEvalSnippet('priorNotes.replace("old", value => value);', scope);
  assert.ok(callback.diagnostics.some(item => item.code === 'neuralese-opaque-access'),
    'callback replacement overloads remain outside the string-only path');
});

test('scope lowering awaits the typed readout at the original coercion site', () => {
  const compiled = compileScopeSnippet('`plan=${plan};`', { inputBindings: ['plan'], neuralese: true,
    analyze: source => analyzeEvalSnippet(source, SCOPE) });
  assert.equal(compiled.ok, true, JSON.stringify(compiled.diagnostics));
  assert.match(compiled.program, /`plan=\$\{\(await __live\.readNeuralese\(\(plan\)\)\)\};`/);
  const textMethod = compileScopeSnippet('return text.toString();', { inputBindings: ['text'], neuralese: true,
    analyze: source => analyzeText(source) });
  assert.equal(textMethod.ok, true, JSON.stringify(textMethod.diagnostics));
  assert.match(textMethod.program, /\(await __live\.readNeuralese\(\(text\)\)\)\.toString\(\)/);
});

test('project module lowering uses the same typed async readout path', () => {
  const compiled = compileModule({ kind: 'module', id: 'module-1', name: 'view', source: 'view.ts', revision: 'r1',
    text: 'export async function show(plan: Neuralese<string>) { return `plan=${plan}`; }',
    types: {}, exports: {}, imports: [], codebase: {} }, {});
  assert.match(compiled, /`plan=\$\{await __natlang\.readNeuralese\(plan\)\}`/);
  const appended = compileModule({ kind: 'module', id: 'module-2', name: 'append', source: 'append.ts', revision: 'r1',
    text: 'export async function show(text: string, plan: Neuralese<string>) { text += plan; return text; }',
    types: {}, exports: {}, imports: [], codebase: {} }, {});
  assert.match(appended, /text \+= await __natlang\.readNeuralese\(plan\)/);
});

test('implicit readout without a task standard library raises a coded capability error', async () => {
  const ref = neuraleseRef('Neuralese<string>', `nzs1_${'a'.repeat(52)}`);
  await assert.rejects(() => readNeuraleseForCurrentTask(ref), error =>
    error.code === 'neuralese-readout-unavailable' && error.capability === 'typed-readout' &&
    /services\.neuralese is missing or has no read body/.test(error.message));
});

test('a model-written literal takes its type from context, and an untyped one is rejected', () => {
  const id = `nzs1_${'a'.repeat(52)}`;
  const typed = analyzeEvalSnippet(`const next: Neuralese<Plan> = __neuralese(${JSON.stringify(id)}); return next;`, SCOPE);
  assert.deepEqual(typed.diagnostics, []);
  assert.deepEqual(typed.neuralese.map(literal => [literal.id, literal.type]), [[id, 'Neuralese<Plan>']]);
  const returned = analyzeEvalSnippet(`return __neuralese(${JSON.stringify(id)});`, SCOPE);
  assert.deepEqual(returned.neuralese.map(literal => literal.type), ['Neuralese<Plan>']);
  const untyped = analyzeEvalSnippet(`const loose = __neuralese(${JSON.stringify(id)});`, SCOPE);
  assert.deepEqual(untyped.diagnostics.map(item => item.code), ['neuralese-untyped-literal']);
});

const neuraleseDriver = fn => Object.assign(fn, { neuralese: true });

test('a call writes a soft result through the port and the runtime keeps only a reference', async () => {
  const { store, port } = standIn();
  const { session } = open({ type: '() => Neuralese<string>', instructions: 'Write a note.' });
  const driver = neuraleseDriver(({ messages }) => messages.length <= 2 ?
    { calls: [['eval', { code: 'const note: Neuralese<string> = <|neuralese|>check the totals first<|/neuralese|>;\nreturn note;' }]] } :
    { calls: [['return_result', { status: 'success' }]] });
  await new NativeToolAgent(driver, { maxTurns: 4, neuralese: { store, port } }).run(session);
  assert.ok(isNeuraleseRef(session.lam.return), JSON.stringify(session.lam.return));
  assert.equal(session.lam.return.$neuralese.type, 'Neuralese<string>');
  const meta = await store.meta(session.lam.return.$neuralese.id);
  assert.equal(meta.length, 2);
});

test('eval can read code and built-in documentation through the same authorized lookup as read_code tool', async () => {
  const session = open({ type: '() => string', instructions: 'Inspect a built-in.' }).session;
  const result = await session.applyAsync('eval', { code: "const docs = read_code('iterateOn'); console.log(docs); docs;" });
  assert.equal(result.kind, 'ok', result.text);
  assert.match(result.text, /iterateOn/);
  assert.match(result.text, /stopping check/);
  const event = session.runtime.trace.events.find(item => item.kind === 'eval_code_read');
  assert.equal(event.name, 'iterateOn');
  assert.equal(event.outcome, 'ok');
  assert.match(event.text_sha256, /^[0-9a-f]{64}$/);

  const shadowed = await session.applyAsync('eval', { code: "const read_code = 'local value'; read_code;" });
  assert.equal(shadowed.kind, 'ok', shadowed.text);
  assert.match(shadowed.text, /local value/);
});

test('validated JSON soft results write the same typed body as an equivalent Neuralese marker', async () => {
  const type = 'Neuralese<{ count: number, flag: boolean }>';
  const body = '{"count":4,"flag":true}';
  const captureWriter = () => {
    const { store, port } = standIn();
    const writes = [], write = port.write.bind(port);
    port.write = async (text, options) => { writes.push({ text, options }); return write(text, options); };
    return { store, port, writes };
  };

  const direct = captureWriter();
  const directSession = open({ type: `() => ${type}`, instructions: 'Return the typed record.' },
    { neuralese: { store: direct.store, port: direct.port } }).session;
  const directResult = await directSession.applyAsync('return_result', { status: 'success', value: { flag: true, count: 4 } });
  assert.equal(directResult.kind, 'completed', directResult.text);
  assert.ok(isNeuraleseRef(directSession.lam.return));
  assert.equal(directSession.lam.return.$neuralese.type, type);
  assert.equal(direct.writes[0].text, body, 'typed field order gives a stable canonical JSON body');
  assert.equal(direct.writes[0].options.type, type);
  assert.equal(direct.writes[0].options.producer.source_kind, 'typed-json-result');
  assert.equal(direct.writes[0].options.producer.source, 'return_result');
  assert.equal(direct.writes[0].options.producer.marker_context, 'return-result');
  assert.equal(direct.writes[0].options.producer.result_type, type);
  assert.equal(direct.writes[0].options.producer.text_body_sha256, hexDigest(body));
  assert.equal(directSession.runtime.trace.events.find(event => event.kind === 'block_write').source_kind,
    'typed-json-result');

  const marker = captureWriter();
  const markerSession = open({ type: `() => ${type}`, instructions: 'Return the typed record.' },
    { neuralese: { store: marker.store, port: marker.port } }).session;
  const driver = neuraleseDriver(() => ({ calls: [['return_result', { status: 'success',
    value: `<|neuralese|>${body}<|/neuralese|>` }]] }));
  await new NativeToolAgent(driver, { maxTurns: 2, neuralese: { store: marker.store, port: marker.port } }).run(markerSession);
  assert.ok(isNeuraleseRef(markerSession.lam.return));
  assert.equal(markerSession.lam.return.$neuralese.type, type);
  assert.equal(marker.writes[0].text, direct.writes[0].text);
  assert.equal(markerSession.lam.return.$neuralese.id, directSession.lam.return.$neuralese.id,
    'the same port and body produce the same block irrespective of syntax');
  assert.equal(marker.writes[0].options.producer.result_type, type);
});

test('JSON soft-result promotion validates complete elements and preserves exact JSON number values', async () => {
  const { store, port } = standIn();
  const writes = [], write = port.write.bind(port);
  port.write = async (text, options) => { writes.push({ text, options }); return write(text, options); };
  const record = open({ type: '() => Neuralese<{ count: number; flag: boolean }>', instructions: 'Return the record.' },
    { neuralese: { store, port } }).session;
  const incomplete = await record.applyAsync('return_result', { status: 'success', value: { count: 4 } });
  assert.equal(incomplete.kind, 'rejected');
  assert.match(incomplete.text, /flag/);
  assert.equal(writes.length, 0, 'invalid data has no writer side effect');

  const opaque = open({ type: '() => Neuralese<unknown>', instructions: 'Return the soft value.' },
    { neuralese: { store, port } }).session;
  const refused = await opaque.applyAsync('return_result', { status: 'success', value: { count: 4 } });
  assert.equal(refused.kind, 'rejected');
  assert.equal(writes.length, 0, 'erased element types are not inferred from the supplied object');

  for (const [element, value, expectedText] of [['number', 42, '42'], ['boolean', true, 'true']]) {
    const scalar = open({ type: `() => Neuralese<${element}>`, instructions: 'Return the typed value.' },
      { neuralese: { store, port } }).session;
    const result = await scalar.applyAsync('return_result', { status: 'success', value });
    assert.equal(result.kind, 'completed', result.text);
    assert.equal(scalar.lam.return.$neuralese.type, `Neuralese<${element}>`);
    assert.equal(writes.at(-1).text, expectedText);
  }

  const jsonText = open({ type: '() => Neuralese<{ count: number, flag: boolean }>', instructions: 'Return the typed record.' },
    { neuralese: { store, port } }).session;
  const parsed = await jsonText.applyAsync('return_result', { status: 'success', value: '{"flag":true,"count":4}' });
  assert.equal(parsed.kind, 'completed', parsed.text);
  assert.equal(writes.at(-1).text, '{"count":4,"flag":true}', 'JSON fallback validates and canonicalizes the same declared shape');

  const nestedUnion = open({ type: '() => Neuralese<{ payload: { a: string, b: number } | { a: string } }>',
    instructions: 'Return the typed record.' }, { neuralese: { store, port } }).session;
  const unionResult = await nestedUnion.applyAsync('return_result', { status: 'success', value: { payload: { a: 'x' } } });
  assert.equal(unionResult.kind, 'completed', unionResult.text);
  assert.equal(writes.at(-1).text, '{"payload":{"a":"x"}}', 'a complete later union member remains available');

  const negativeZero = open({ type: '() => Neuralese<number>', instructions: 'Return a finite number.' },
    { neuralese: { store, port } }).session;
  const zeroResult = await negativeZero.applyAsync('return_result', { status: 'success', value: -0 });
  assert.equal(zeroResult.kind, 'completed', zeroResult.text);
  assert.equal(writes.at(-1).text, '-0');
  assert.ok(Object.is(JSON.parse(writes.at(-1).text), -0));

  const nestedNegativeZero = open({ type: '() => Neuralese<{ values: number[]; nested: { value: number } }>',
    instructions: 'Return the typed record.' }, { neuralese: { store, port } }).session;
  const nestedResult = await nestedNegativeZero.applyAsync('return_result', { status: 'success',
    value: { values: [-0, 2], nested: { value: -0 } } });
  assert.equal(nestedResult.kind, 'completed', nestedResult.text);
  assert.equal(writes.at(-1).text, '{"nested":{"value":-0},"values":[-0,2]}');
  const roundTrip = JSON.parse(writes.at(-1).text);
  assert.ok(Object.is(roundTrip.values[0], -0));
  assert.ok(Object.is(roundTrip.nested.value, -0));

  const nonFinite = open({ type: '() => Neuralese<number>', instructions: 'Return a finite number.' },
    { neuralese: { store, port } }).session;
  const beforeNonFinite = writes.length;
  const nonFiniteResult = await nonFinite.applyAsync('return_result', { status: 'success', value: Number.POSITIVE_INFINITY });
  assert.equal(nonFiniteResult.kind, 'rejected');
  assert.equal(writes.length, beforeNonFinite, 'non-finite numbers are rejected before writing');
});

test('structured final results write only validated plain text at declared Neuralese<string> leaves', async () => {
  const { store, port } = standIn();
  const writes = [], write = port.write.bind(port);
  port.write = async (text, options) => { writes.push({ text, options }); return write(text, options); };
  const existing = await port.write('keep this existing block', { type: 'Neuralese<string>' });
  const resultType = '() => { existing: Neuralese<string>; nested: { second: Neuralese<string>; marker: Neuralese<string> }; final: Neuralese<string>; count: number }';
  const value = { existing: neuraleseRef('Neuralese<string>', existing.id),
    nested: { second: 'second note', marker: neuraleseSentinel(existing.id) }, final: 'final note', count: 2 };
  const { session } = open({ type: resultType, instructions: 'Return the complete report.' }, { neuralese: { store, port } });
  const completed = await session.applyAsync('return_result', { status: 'success', value });
  assert.equal(completed.kind, 'completed', completed.text);
  assert.equal(writes.length, 3, 'the existing reference and marker do not invoke the writer again');
  assert.deepEqual(writes.slice(1).map(item => item.text), ['second note', 'final note']);
  assert.equal(session.lam.return.existing.$neuralese.id, existing.id);
  assert.equal(session.lam.return.nested.marker.$neuralese.id, existing.id);
  assert.equal(session.lam.return.nested.second.$neuralese.type, 'Neuralese<string>');
  assert.equal(session.lam.return.final.$neuralese.type, 'Neuralese<string>');
  assert.deepEqual(writes.slice(1).map(item => item.options.producer.result_path), [
    ['return', 'nested', 'second'], ['return', 'final'],
  ]);
  assert.deepEqual(session.runtime.trace.events.filter(item => item.kind === 'block_write' && item.source_kind === 'typed-text-result-field')
    .map(item => item.result_path), [['return', 'nested', 'second'], ['return', 'final']]);

  const beforeInvalid = writes.length;
  const invalid = open({ type: '() => { note: Neuralese<string>; count: number }', instructions: 'Return the report.' },
    { neuralese: { store, port } }).session;
  const rejected = await invalid.applyAsync('return_result', { status: 'success', value: { note: 'do not write yet', count: 'two' } });
  assert.equal(rejected.kind, 'rejected');
  assert.equal(writes.length, beforeInvalid, 'the entire declared shape is checked before the first leaf write');

  const collectionType = '() => { choice: Neuralese<string> | null; sequence: Neuralese<string>[]; byName: Record<string, Neuralese<string>> }';
  const collection = open({ type: collectionType, instructions: 'Return the report.' }, { neuralese: { store, port } });
  const collectionResult = await collection.session.applyAsync('return_result', { status: 'success', value: {
    choice: 'union note', sequence: ['first item', 'second item'], byName: { alpha: 'alpha note', beta: 'beta note' },
  } });
  assert.equal(collectionResult.kind, 'completed', collectionResult.text);
  assert.deepEqual(writes.slice(beforeInvalid).map(item => item.text),
    ['union note', 'first item', 'second item', 'alpha note', 'beta note']);
  assert.deepEqual(writes.slice(beforeInvalid).map(item => item.options.producer.result_path), [
    ['return', 'choice'], ['return', 'sequence', 0], ['return', 'sequence', 1],
    ['return', 'byName', 'alpha'], ['return', 'byName', 'beta'],
  ]);
  assert.ok(isNeuraleseRef(collection.session.lam.return.choice));
  assert.ok(collection.session.lam.return.sequence.every(isNeuraleseRef));
  assert.ok(Object.values(collection.session.lam.return.byName).every(isNeuraleseRef));
});

test('nested soft-text result normalization is shared by eval return, eval finish, and return_result in eval', async () => {
  const resultType = '() => { note: Neuralese<string> }';
  for (const [code, finish, expected, completed] of [
    ['return { note: "eval return" };', false, 'eval return', false],
    ['return { note: "eval finish" };', true, 'eval finish', true],
    ['return_result({ status: "success", value: { note: "eval tool" } });', false, 'eval tool', false],
  ]) {
    const { store, port } = standIn();
    const writes = [], write = port.write.bind(port);
    port.write = async (text, options) => { writes.push({ text, options }); return write(text, options); };
    const { session } = open({ type: resultType, instructions: 'Return the report.' }, { neuralese: { store, port } });
    const result = await session.applyAsync('eval', { code, finish });
    assert.equal(result.kind, completed ? 'completed' : 'ok', result.text);
    assert.equal(session.lam.return.note.$neuralese.type, 'Neuralese<string>');
    assert.equal(writes[0].text, expected);
  }
});

test('soft inputs are shown as blocks, and a backend without Neuralese support fails instead of falling back to text', async () => {
  const { store, port } = standIn();
  const block = await port.write('the customer prefers email');
  const input = neuraleseRef('Neuralese<string>', block.id);
  const body = { type: '(memo: Neuralese<string>) => string', instructions: 'Answer from memo.', args: { memo: input } };
  const seen = [];
  const driver = neuraleseDriver(({ messages }) => {
    seen.push(messages);
    return { calls: [['return_result', { status: 'success', value: 'email' }]] };
  });
  const { session } = open(body);
  await new NativeToolAgent(driver, { maxTurns: 2, neuralese: { store, port } }).run(session);
  assert.equal(session.lam.return, 'email');
  const parts = seen[0].flatMap(message => [message.content, ...(message.tool_calls ?? []).map(call => call.function.arguments)])
    .filter(Array.isArray).flat();
  assert.ok(parts.some(part => part.type === 'native_state' && part.id === block.id), 'the opening carries the block as a part');
  assert.ok(!JSON.stringify(seen[0]).includes(''), 'no internal marker reaches the backend');
  const plain = open(body).session;
  await assert.rejects(() => new NativeToolAgent(() => ({ calls: [] }), { maxTurns: 2 }).run(plain), /neuralese-unsupported-backend/);
});

test('iteration needs a hard bound only for TypeScript predicates or with review off; nl predicates get the stopping prompt', async () => {
  const prompts = [];
  let checks = 0;
  const driver = ({ messages }) => {
    // The stopping note is the last paragraph of the call's opening; the system prompt is every call's.
    prompts.push(String(messages[1].content));
    checks++;
    return { calls: [['return_result', { status: 'success', value: checks >= 3 }]] };
  };
  const runtime = createNatlangRuntime({ model: driver });
  const atLeast = defineNatlang('---\nargs:\n  n: number\nreturns: boolean\n---\nIs n at least 2?\n', { name: 'atLeast' });
  assert.equal(await runtime.run(() => iterateOn(n => n + 1, 0).until(atLeast)), 2);
  assert.equal(prompts.length, 3);
  assert.match(prompts[0], /stopping condition of an iterative loop/);
  assert.match(prompts[0], /initial state, before any step/);
  assert.match(prompts[2], /completed 2 steps\. The last step changed the state/);
  await assert.rejects(() => runtime.run(() => iterateOn(n => n + 1, 0).until(n => n > 5)), error =>
    error instanceof IterationLimitError && /TypeScript stopping predicate requires withLimit/.test(error.message));
  assert.equal(await runtime.run(() => iterateOn(n => n + 1, 0).withLimit({ maxSteps: 10 }).until(n => n > 5)), 6);
  checks = -100;
  await assert.rejects(() => runtime.run(() => iterateOn(n => n + 1, 0).checkProgress('off').until(atLeast)),
    /progress review off requires withLimit/);
});
