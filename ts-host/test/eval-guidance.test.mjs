import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createNatlangRuntime, loadVirtualNatlang } from '../dist/index.js';
import { BUILT_INS_LINE, READ_CODE_DESCRIPTION } from '../dist/native/agent.js';
import { SEMANTIC_RESULT_PROMPT } from '../dist/native/prompt.js';

/** Run a call of greet(name) with scripted root calls; returns the opening, each tool result, and the value. */
async function script(calls, returns = 'string', runtimeOptions = {}) {
  const results = [];
  let opening = '', step = 0;
  const model = async request => {
    if (!opening) opening = String(request.messages[1].content); else results.push(String(request.messages.at(-1).content));
    const call = calls[step++];
    return call ? { calls: [call] } : { calls: [['return_result', { status: 'failed', reason: 'The scripted test has no more calls.' }]] };
  };
  const runtime = createNatlangRuntime({ ...runtimeOptions, model, seed: { mode: 'backend' } });
  const fn = loadVirtualNatlang({ 'root.nl': `---\nargs: { name: string }\nreturns: ${returns}\n---\nGreet name.\n` }, 'root.nl');
  let value;
  try { value = await runtime.run(() => fn('Ada')); } catch {}
  return { opening, results, value };
}

test('the opening names the built-ins and where their documentation is', async () => {
  const { opening } = await script([['return_result', { status: 'success', value: 'hi' }]]);
  assert.ok(opening.includes(BUILT_INS_LINE));
});

test('shared result guidance shows computed Neuralese text return and literal-only marker bodies', () => {
  assert.match(SEMANTIC_RESULT_PROMPT, /At a direct parameter declared Neuralese<string>, an ordinary string argument is written through the configured writer/);
  assert.match(SEMANTIC_RESULT_PROMPT, /When this call's declared result is exactly Neuralese<string>/);
  assert.match(SEMANTIC_RESULT_PROMPT, /Use a Neuralese marker only for a literal body; return a computed string or structured value according to T/);
  // the prompt spells out no wrong form (a placeholder, concatenated markers): spelled-out forms prime the model
  assert.doesNotMatch(SEMANTIC_RESULT_PROMPT, /\$\{|concatenate/);
  assert.match(SEMANTIC_RESULT_PROMPT, /When this call's declared result is exactly Neuralese<string>, computed ordinary text can be returned directly/);
  assert.match(SEMANTIC_RESULT_PROMPT, /When the declared result is Neuralese<T> for a structured JSON type T, build and return the complete typed T value directly/);
});

test('read_code shows the authentic built-in Neuralese type declaration', async () => {
  const { BUILT_IN_DOCS } = await import('../dist/native/runtime.js');
  const inspected = await script([['eval', { code: 'read_code("Neuralese")' }],
    ['return_result', { status: 'success', value: 'done' }]]);
  const declaration = JSON.parse(inspected.results[0]);
  assert.match(declaration, /Built-in compile-time type declaration/);
  assert.match(declaration, /type Neuralese<T, D extends string = DefaultDialect>/);
  assert.match(declaration, /interface NeuraleseValue<T, D extends string>/);
  assert.match(declaration, /no semantic fields to inspect/);
  assert.match(declaration, /read\(value\) in eval/);
  assert.match(declaration, /String\(value\)/);
  assert.match(declaration, /read-only provenance metadata, not a method/);
  assert.equal(declaration, BUILT_IN_DOCS.Neuralese);

});

test('read_code explains textReadSource as metadata and points to typed readout', async () => {
  const { BUILT_IN_DOCS } = await import('../dist/native/runtime.js');
  const neuralese = { dialect: 'private', width: 384, bodies: { read: 'private body' },
    textReadSource: { schema: 'natlang.text-read-source/1', export: 'read', bodyId: 'private-id', type: 'Neuralese<string>',
      source: 'private source', sourceSha256: 'private hash', learnedVectors: false } };
  const inspected = await script([['eval', { code: 'read_code("neuralese.textReadSource")' }],
    ['return_result', { status: 'success', value: 'done' }]], 'string', { services: { neuralese } });
  const docs = JSON.parse(inspected.results[0]);
  assert.equal(docs, BUILT_IN_DOCS['neuralese.textReadSource']);
  assert.match(docs, /read-only standard-library metadata, not a callable API/);
  assert.match(docs, /typed operation\s+read\(value\)/);
  assert.match(docs, /String\(value\) for\s+Neuralese<string>/);
  assert.match(docs, /read_code\("neuralese"\)/);
});

test('read_code documents the injected decide helper instead of asking for program source', async () => {
  const { BUILT_IN_DOCS } = await import('../dist/native/runtime.js');
  const inspected = await script([['eval', { code: 'read_code("decide")' }],
    ['return_result', { status: 'success', value: 'done' }]]);
  const docs = JSON.parse(inspected.results[0]);
  assert.equal(docs, BUILT_IN_DOCS.decide);
  assert.match(docs, /decide\(fn, \.\.\.args\)/);
  assert.match(docs, /first argument must be the actual finite natural-language function in scope/);
  assert.match(docs, /const verdict: Neuralese<\(statement: string\) => Promise</);
  assert.match(docs, /decision-model-required/);
  assert.match(READ_CODE_DESCRIPTION, /eval built-ins \(nl, iterateOn, transcript, decide\)/);
});

test('nl.with docs distinguish its child result from captured context', async () => {
  const { BUILT_IN_DOCS } = await import('../dist/native/runtime.js');
  assert.match(BUILT_IN_DOCS.nl, /In nl\.with<T>, T describes the result, not the capture object/);
  assert.match(BUILT_IN_DOCS.nl, /In nl\.with<C, T>, C is a finite capture-record schema\s+and T is the result/);
  assert.match(BUILT_IN_DOCS.nl, /the callable's input is passed separately/);
});

test("return_result in eval with the tool's shape is read as the tool's request", async () => {
  const { results } = await script([['eval', { code: 'return_result({ status: "success", value: "Hello, " + name })' }]]);
  assert.match(results[0], /Staged "Hello, Ada" as the result/);
  assert.match(results[0], /A JavaScript `return` in eval only stages this value; it does not end this invocation/);
  assert.match(results[0], /finish it now so its caller receives this state and continues/);
  const blocked = await script([['eval', { code: 'return_result({ status: "blocked", reason: "No greeting style is given." })' }]]);
  assert.deepEqual(blocked.results, [], 'blocked ends the call');
});

test('a value of the return type shaped like a request stays a value', async () => {
  const { results } = await script([['eval', { code: 'return_result({ status: "success", value: 1 })' }]],
    '"{ status: string, value: number }"');
  assert.match(results[0], /Staged \{ status: "success", value: 1 \} as the result/);
});

test('unsupported TypeScript utility annotations get plain-JavaScript guidance without treating comparisons as types', async () => {
  const telecom = { async getLineItems() { return [{ id: 'item-1' }]; } };
  const bad = await script([['eval', { code:
    'const rows: Awaited<ReturnType<typeof telecom.getLineItems>>[] = await telecom.getLineItems("L1002"); rows.length' }]],
    'number', { services: { telecom }, serviceDeclarations: {
      telecom: 'export function getLineItems(id: string): Promise<{ id: string }[]>;'
    } });
  assert.match(bad.results[0], /Eval cannot type-check the TypeScript utility annotation/);
  assert.match(bad.results[0], /Remove this local annotation and let the value expression infer its type/);
  assert.match(bad.results[0], /ordinary `const` inference usually makes `as const` unnecessary/);

  const comparison = await script([['eval', { code: 'const isBefore = 2 < 3; return isBefore;' }]], 'boolean');
  assert.match(comparison.results[0], /Staged true as the result/);
  assert.doesNotMatch(comparison.results[0], /utility type|annotation/);

  const literalAssertion = await script([['eval', { code: 'const label = "ready" as const; return label;' }]]);
  assert.match(literalAssertion.results[0], /Staged "ready" as the result/);
  assert.doesNotMatch(literalAssertion.results[0], /utility type|annotation/);

  const lookalike = await script([['eval', { code:
    '// ReturnType<typeof f> in this comment is not an annotation.\n' +
    'const metadata: { note: "Awaited<ReturnType<typeof f>>"; values: Map<string, number> } = ' +
    '{ note: "Awaited<ReturnType<typeof f>>", values: new Map() }; return metadata.note;' }]]);
  assert.match(lookalike.results[0], /Staged "Awaited<ReturnType<typeof f>>" as the result/);
  assert.doesNotMatch(lookalike.results[0], /Eval cannot type-check the TypeScript utility annotation/);
});

test('reaching for what the scope lacks is answered with what it has', async () => {
  const { results } = await script([['eval', { code: 'const fs = require("fs");\nfs' }], ['eval', { code: 'missingThing + 1' }]]);
  for (const text of results) assert.match(text, /This call's eval scope has name, the built-ins nl, read, iterateOn, decide, refine, assume, transcript and NatlangContext/);
});

test('scope feedback names declared captures separately from properties of the input record', async () => {
  const { session: open } = await import('./support/natlang.mjs');
  const { session } = open({ type: '(input: { context: string, evidence: string, current: string, constraint: string }) => string',
    instructions: 'Revise the note.' });
  session.lam.captures = Object.fromEntries(['context', 'evidence'].map(name => [name,
    { name, type: 'string', mutable: false, get: () => name }]));
  const guide = session.scopeGuide();
  assert.match(guide, /has input, context, evidence,/);
  assert.doesNotMatch(guide, /\bcurrent\b|\bconstraint\b/,
    'record fields are not standalone lexical names unless passed as arguments or captures');
});

test("redeclaring an input says it already holds the caller's value", async () => {
  const { results } = await script([['eval', { code: 'const name = "Test";\nname' }]]);
  assert.match(results[0], /name is this call's input and already holds the caller's value; use it directly/);
});

test('Node\'s own modules cannot be imported in eval; they are not packages', async () => {
  const { results } = await script([['eval', { code: "import * as fs from 'fs';\nfs.readdirSync('/')" }],
    ['eval', { code: "const cp = await import('child_process');\ncp" }]]);
  for (const text of results) assert.match(text, /is part of Node, not a package: eval code works with this call's scope/);
  assert.ok(results.every(text => !/\bbin\b/.test(text)), 'no /bin entry came back');
});

test('a local declared again takes its new type, and a local that held null takes what is assigned', async () => {
  const { results } = await script([['eval', { code: 'const m = "x".match(/y/);\nm' }],
    ['eval', { code: 'const m = "xy".match(/y/);\nm && m[0]' }],
    ['eval', { code: 'let n = null;\nn' }], ['eval', { code: 'n = 5;\nn' }]]);
  assert.ok(results.every(text => !/type-mismatch/.test(text)), results.join('\n---\n'));
});

test('read_code accepts its name or native-tool argument shape in eval and remains available as a tool', async () => {
  const { results } = await script([['eval', { code: 'read_code("nl")' }], ['read_page', { id: 'transcript', page: 1 }]]);
  assert.match(results[0], /nl: create a natural-language function inside eval code/);
  assert.match(results[1], /transcript is in eval's scope: search it in eval with transcript\.search/);

  const objectRead = await script([['eval', { code: 'read_code({ name: "nl" })' }]]);
  assert.match(objectRead.results[0], /nl: create a natural-language function inside eval code/);

  const malformed = await script([['eval', { code: 'read_code({ name: 7 })' }]]);
  assert.match(malformed.results[0], /read_code: type-mismatch, expected a name string or exactly \{ name: string \}, got object/);

  const toolRead = await script([['read_code', { name: 'nl' }], ['return_result', { status: 'success', value: 'done' }]]);
  assert.match(toolRead.results[0], /nl: create a natural-language function inside eval code/);
});

test('read_code discovers only currently offered native tool schemas and visible host service types', async () => {
  assert.match(READ_CODE_DESCRIPTION, /exact schema and instructions of a native tool currently offered/);
  assert.match(READ_CODE_DESCRIPTION, /metadata, not program function source or service implementation/);
  assert.match(READ_CODE_DESCRIPTION, /Standard JavaScript built-ins and methods are used directly/);
  const toolInspection = await script([
    ['eval', { code: 'read_code("return_result")' }],
    ['return_result', { status: 'success', value: 'done' }],
  ]);
  assert.match(toolInspection.results[0], /Native tool definition \(not program function source\): return_result/);
  assert.match(toolInspection.results[0], /Finish the call/);
  assert.match(toolInspection.results[0], /\\"enum\\": \[\\n\s+\\"success\\",\\n\s+\\"blocked\\",\\n\s+\\"failed\\"/);
  assert.match(toolInspection.results[0], /value/);
  assert.match(toolInspection.results[0], /Invoke this as a separate tool action/);

  const nativeToolInspection = await script([
    ['read_code', { name: 'return_result' }],
    ['return_result', { status: 'success', value: 'done' }],
  ]);
  assert.match(nativeToolInspection.results[0], /Native tool definition \(not program function source\): return_result/);
  assert.match(nativeToolInspection.results[0], /Argument schema \(JSON Schema\)/);

  let getterCalls = 0;
  const neuralese = {
    dialect: 'private-dialect-value', width: 384,
    bodies: { read: 'private learned body text' },
  };
  Object.defineProperty(neuralese, 'privateKey', { enumerable: true, get() {
    getterCalls++;
    return 'must not be read';
  } });
  const serviceInspection = await script([
    ['eval', { code: 'read_code("neuralese")' }],
    ['return_result', { status: 'success', value: 'done' }],
  ], 'string', { services: { neuralese } });
  assert.match(serviceInspection.results[0], /Host service object declaration \(type only, not implementation or field values\)/);
  assert.match(serviceInspection.results[0], /readonly \\"dialect\\": string/);
  assert.match(serviceInspection.results[0], /readonly \\"width\\": number/);
  assert.match(serviceInspection.results[0], /readonly \\"bodies\\": Readonly/);
  assert.match(serviceInspection.results[0], /readonly \\"privateKey\\": unknown/);
  assert.doesNotMatch(serviceInspection.results[0], /private-dialect-value|private learned body text|must not be read/);
  assert.equal(getterCalls, 0);

  const hiddenTool = await script([
    ['eval', { code: 'read_code("write_file")' }],
    ['return_result', { status: 'success', value: 'done' }],
  ]);
  assert.match(hiddenTool.results[0], /write_file is a native tool name but is not offered in this call/);
  assert.doesNotMatch(hiddenTool.results[0], /Argument schema|Create or replace a text file/);

  const scopedService = await script([
    ['eval', { code: 'read_code("neuralese")' }],
    ['return_result', { status: 'success', value: 'done' }],
  ], 'string', { services: { neuralese }, serviceScopes: { neuralese: ['other.nl'] } });
  assert.match(scopedService.results[0], /no-such-function/);
  assert.doesNotMatch(scopedService.results[0], /Host service object declaration|privateKey|private learned body text/);
});

test('an arrow that returns an uncalled nl is named as such', async () => {
  const { results } = await script([['eval', { code: 'const xs = ["a", "b"];\nconst ys = xs.map(x => nl`Is x a vowel? ${x}`);\nys.length' }]]);
  assert.match(results[0], /This arrow returns the `nl` function itself, never called/);
});


test('iteration documentation separates child draft input, fixed captures and parent progress', async () => {
  const { BUILT_IN_DOCS } = await import('../dist/native/runtime.js');
  assert.match(BUILT_IN_DOCS.iterateOn, /call that child with state\.draft/);
  assert.match(BUILT_IN_DOCS.iterateOn, /not the capture object or the outer progress state/);
  assert.match(BUILT_IN_DOCS.iterateOn, /Capture the applicable output contract/);
  assert.match(BUILT_IN_DOCS.iterateOn, /do not reconstruct later state from an outer initial draft/);
  assert.match(BUILT_IN_DOCS.iterateOn, /nl\.with accepts one type argument .*or two as <CaptureRecord, Result>/);
  assert.match(BUILT_IN_DOCS.iterateOn, /const nextDraft = await nl\.with<Draft>/);
  assert.match(BUILT_IN_DOCS.iterateOn, /\(state\.draft\)/);
  assert.match(BUILT_IN_DOCS.iterateOn, /The child returns Draft; the TypeScript step returns Progress/);
});

test('a reply that only writes out return_result({...}) is carried out as the tool request', async () => {
  const run = async text => {
    const runtime = createNatlangRuntime({ model: async () => ({ text }), seed: { mode: 'backend' } });
    const fn = loadVirtualNatlang({ 'root.nl': '---\nargs: { name: string }\nreturns: string\n---\nGreet name.\n' }, 'root.nl');
    return runtime.run(() => fn('Ada')).then(value => ({ value }), error => ({ error }));
  };
  assert.deepEqual(await run('return_result({ status: "success", value: "You\'re welcome!" })'), { value: "You're welcome!" });
  assert.deepEqual(await run('return_result({ "status": "success", "value": "Hello, Ada" });'), { value: 'Hello, Ada' });
  const blocked = await run('return_result({ status: "blocked", reason: "No greeting style is given." })');
  assert.match(String(blocked.error?.message), /No greeting style is given/);
  // Nonliteral requests and plain replies leave the call incomplete.
  assert.match(String((await run('return_result({ status: "success", value: name })')).error?.message), /no_action/);
  assert.match(String((await run('Hello, Ada')).error?.message), /no_action/);
});

test('read_code names the executing call, scope values and source file names for what they are', async () => {
  const own = await script([['read_code', { name: 'root' }], ['read_code', { name: 'name' }],
    ['return_result', { status: 'success', value: 'hi' }]]);
  assert.match(own.results[0], /root is the call you are executing\. Its instructions, as in the opening message:/);
  assert.match(own.results[1], /name is a value in this call's eval scope: inspect it with eval, for example console\.log\(name\)/);
  const runtime = createNatlangRuntime({ seed: { mode: 'backend' }, model: async request => {
    const last = request.messages.at(-1);
    if (last.role === 'tool' && last.tool_call_id !== 'scope_0') return { calls: [['return_result', { status: 'success', value: String(last.content) }]] };
    return { calls: [['read_code', { name: 'helper.nl' }]] };
  } });
  const fn = loadVirtualNatlang({ 'root.nl': '---\nargs: {}\nreturns: string\n---\nUse helper.\n',
    'root/helper.nl': '---\nargs: { x: string }\nreturns: string\n---\nEcho x.\n' }, 'root.nl');
  const shown = await runtime.run(() => fn());
  assert.match(shown, /Echo x\./);
});

test('read_code enforces extension parity against item kind and includes kind and direct callable children headers', async () => {
  const { session: open, nl, ts } = await import('./support/natlang.mjs');
  const { session } = open({
    type: '() => string',
    instructions: 'Coordinate.',
    codebase: {
      serve: nl('serve', { returns: 'string', instructions: 'Serve the request.' }, {
        apply_action: ts('apply_action', 'export default function apply_action(): string { return "ok"; }'),
        choose_action: nl('choose_action', { returns: 'string', instructions: 'Choose.' }),
      }),
      helper: ts('helper', 'export default function helper(): number { return 42; }'),
    },
  });

  // Mismatched extensions return crisp recovery errors naming the true kind and bare name.
  const badNlAsTs = session.apply('read_code', { name: 'serve.ts' });
  assert.equal(badNlAsTs.kind, 'rejected');
  assert.match(badNlAsTs.text, /serve is a natural-language function \(serve\.nl\), not a TypeScript module; call read_code\("serve"\)\./);

  const badTsAsNl = session.apply('read_code', { name: 'helper.nl' });
  assert.equal(badTsAsNl.kind, 'rejected');
  assert.match(badTsAsNl.text, /helper is a TypeScript module \(helper\.ts\), not a natural-language function; call read_code\("helper"\)\./);

  // Matching extensions and bare names succeed and include kind + direct callable folder items on every read.
  const firstServe = session.apply('read_code', { name: 'serve.nl' });
  assert.equal(firstServe.kind, 'ok');
  assert.match(firstServe.text, /^\/\/ serve \(natural-language function, serve\.nl\)\n\/\/ Direct callable folder items: apply_action \(TypeScript\), choose_action \(natural language\)\nNatural-language function source:/);

  const repeatServe = session.apply('read_code', { name: 'serve' });
  assert.equal(repeatServe.kind, 'ok');
  assert.match(repeatServe.text, /^\/\/ serve \(natural-language function, serve\.nl\)\n\/\/ Direct callable folder items: apply_action \(TypeScript\), choose_action \(natural language\)\n/);
  assert.doesNotMatch(repeatServe.text, /Natural-language function source:/);

  const readHelper = session.apply('read_code', { name: 'helper.ts' });
  assert.equal(readHelper.kind, 'ok');
  assert.match(readHelper.text, /^\/\/ helper \(TypeScript module, helper\.ts\)\nexport default function helper/);
  assert.doesNotMatch(readHelper.text, /Direct callable folder items:/);
});

test('calling the executing call by name says it is the call being executed', async () => {
  const { results } = await script([['eval', { code: 'root(name)' }], ['return_result', { status: 'success', value: 'hi' }]]);
  assert.match(results[0], /root is the call you are executing, not a function in its scope/);
  assert.doesNotMatch(results[0], /template interpolation/);
});


test('nl called on its template with the arguments inside the parentheses runs as the tag form', async () => {
  const { results } = await script([['eval', { code: 'const v = await nl<boolean>(`Decide whether name is short.`(name));' }],
    ['return_result', { status: 'success', value: 'hi' }]]);
  assert.doesNotMatch(results[0], /nl-not-tag/);
});

test('read_code of a bare service member shows the service declaration, calling only functions functions', async () => {
  const { results } = await script([['read_code', { name: 'price' }], ['read_code', { name: 'Cart' }],
    ['return_result', { status: 'success', value: 'hi' }]], 'string', {
    services: { shop: { price: () => 3, Cart: class Cart {} } },
    serviceDeclarations: { shop: 'export function price(item: string): number;\nexport class Cart { total(): number; }' } });
  assert.match(results[0], /^price is a function of the shop service; call it in eval as shop\.price\(\.\.\.\)\./);
  assert.match(results[1], /^Cart is declared by the shop service:\n/);
});

test('an inline nl call that hands its own question down again is told to answer it itself', async () => {
  const seen = [];
  const runtime = createNatlangRuntime({ seed: { mode: 'backend' }, model: async request => {
    const opening = String(request.messages[1].content), last = request.messages.at(-1);
    const child = opening.startsWith('You are inside this call: nl@');
    if (last.role === 'tool' && last.tool_call_id !== 'scope_0') {
      seen.push(String(last.content));
      return { calls: [['return_result', { status: 'success', value: child ? true : 'done' }]] };
    }
    return { calls: [['eval', { code: 'const v = await nl<boolean>`Decide whether name is short.`(name); v' }]] };
  } });
  const fn = loadVirtualNatlang({ 'root.nl': '---\nargs: { name: string }\nreturns: string\n---\nJudge name.\n' }, 'root.nl');
  await runtime.run(() => fn('Ada'));
  const refusal = seen.find(text => /not run: it has the same instructions and inputs as the call that made it/.test(text));
  assert.ok(refusal, seen.join('\n---\n'));
  assert.match(refusal, /you are the call that answers it\. Any nl call with these instructions and inputs is refused the same way\. Do what its instructions ask here/);
});

test('an inline nl call with the same instructions on a different input is a new question and runs', async () => {
  const seen = [];
  let childOpenings = 0;
  const runtime = createNatlangRuntime({ seed: { mode: 'backend' }, model: async request => {
    const opening = String(request.messages[1].content), last = request.messages.at(-1);
    const child = opening.startsWith('You are inside this call: nl@');
    if (last.role === 'tool' && last.tool_call_id !== 'scope_0') {
      seen.push(String(last.content));
      return { calls: [['return_result', { status: 'success', value: child ? true : 'done' }]] };
    }
    if (!child) return { calls: [['eval', { code: 'const v = await nl<boolean>`Decide whether name is short.`(name); v' }]] };
    if (++childOpenings > 1) return { calls: [['return_result', { status: 'success', value: true }]] };
    return { calls: [['eval', { code: 'const w = await nl<boolean>`Decide whether name is short.`(name.slice(0, 1)); w' }]] };
  } });
  const fn = loadVirtualNatlang({ 'root.nl': '---\nargs: { name: string }\nreturns: string\n---\nJudge name.\n' }, 'root.nl');
  assert.equal(await runtime.run(() => fn('Ada')), 'done');
  assert.equal(childOpenings, 2);
  assert.ok(!seen.some(text => /same instructions and inputs|refused the same way/.test(text)), seen.join('\n---\n'));
});

test("an eval that copies read_code's inline-nl example into an unrelated call is refused before it runs", async () => {
  const { results } = await script([
    ['eval', { code: "const policy = 'Refunds are allowed within 30 days of delivery.'; const ok = await nl<boolean>`Decide whether item meets policy.`(name); ok" }],
    ['eval', { code: 'const greeting = `Hello, ${name}`; greeting' }],
    ['return_result', { status: 'success', value: 'Hello, Ada' }]]);
  assert.match(results[0], /^prompt-example: "Decide whether item meets policy\." comes from an example in read_code's documentation, not from this call; work from this call's own instructions and inputs \(name\) instead\./);
  assert.match(results[1], /Hello, Ada/);
});

test('example text that is part of the call itself is not refused', async () => {
  const seen = [];
  const runtime = createNatlangRuntime({ seed: { mode: 'backend' }, model: async request => {
    const last = request.messages.at(-1);
    if (last.role === 'tool' && last.tool_call_id !== 'scope_0') {
      seen.push(String(last.content));
      return { calls: [['return_result', { status: 'success', value: true }]] };
    }
    return { calls: [['eval', { code: "const copy = policy; copy === 'Refunds are allowed within 30 days of delivery.'" }]] };
  } });
  const fn = loadVirtualNatlang({ 'root.nl': '---\nargs: { policy: string }\nreturns: boolean\n---\nDecide whether item meets policy.\n' }, 'root.nl');
  assert.equal(await runtime.run(() => fn('Refunds are allowed within 30 days of delivery.')), true);
  assert.ok(!seen.some(text => /prompt-example/.test(text)), seen.join('\n---\n'));
});
