import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileScopeSnippet, SCOPE_COMPILE_VERSION, SCOPE_RUNTIME_PRELUDE } from '../dist/compiler/scope.js';

import ts from 'typescript';
import { finite, finiteAsync } from '../dist/runtime/lowered.js';
const prelude = ts.transpileModule(SCOPE_RUNTIME_PRELUDE, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;

test('finite loops consume complete service-result expressions after call ownership lowering', async () => {
  for (const modifier of ['', 'await ']) {
    const compiled = compileScopeSnippet(
      `const found = []; for (const query of queries) for ${modifier}(const hit of repository.search(query).hits) found.push(hit.path); return found;`,
      { inputBindings: ['queries'], serviceBindings: ['repository'] });
    assert.equal(compiled.ok, true, JSON.stringify(compiled.diagnostics));
    const requests = [];
    let output;
    const live = { finite, finiteAsync, services: { repository: { search(query) {
      requests.push(query); return { hits: [{ path: query + '.ts' }] };
    } } }, finish: value => { output = value; } };
    const entry = Function('__live', `${prelude}\n${compiled.program}\nreturn ${compiled.entrypoint};`)(live);
    await entry({ queries: ['first', 'second'] }, {}, {});
    assert.deepEqual(output.result, ['first.ts', 'second.ts']);
    assert.deepEqual(requests, ['first', 'second']);
  }
});

/** Run a compiled program under the runtime contract: helpers and output flow through `__live`. */
function load(result) {
  assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
  return async (inputs, locals, callables = {}) => {
    let output;
    const live = { callables, finish: value => { output = value; } };
    const entry = Function('__live', `${prelude}\n${result.program}\nreturn ${result.entrypoint};`)(live);
    await entry(inputs, locals, {});
    return output;
  };
}

test('scope compiler records top-level bindings and preserves final-expression REPL semantics', async () => {
  const compiled = compileScopeSnippet(
    'const selected: number = input + 1;\nlet label = `v${selected}`;\nlabel',
    { inputBindings: ['input'] });
  assert.equal(compiled.version, SCOPE_COMPILE_VERSION);
  assert.deepEqual(compiled.bindings.map(({ name, kind, mutable, annotation }) =>
    ({ name, kind, mutable, annotation })), [
    { name: 'selected', kind: 'const', mutable: false, annotation: 'number' },
    { name: 'label', kind: 'let', mutable: true, annotation: undefined },
  ]);
  assert.deepEqual(compiled.finalExpression, { start: 64, end: 69, line: 3, column: 1 });
  assert.match(compiled.body, /return __natlang_finish\(\(?label\)?\);/);
  const run = load(compiled);
  assert.deepEqual(await run({ input: 4 }, {}, {}),
    { result: 'v5', returned: false, bindings: { selected: 5, label: 'v5' } });
});

test('owned promise observation preserves the original promise identity', async () => {
  const compiled = compileScopeSnippet('const original = value; value === __natlang_own(original)', { inputBindings: ['value'] });
  assert.equal(compiled.ok, true, JSON.stringify(compiled.diagnostics));
  const promise = Promise.resolve('settled');
  const output = await load(compiled)({ value: promise }, {}, {});
  assert.equal(output.result, true);
});

test('owned promise observation preserves optional-call semantics', async () => {
  const compiled = compileScopeSnippet('const result = await api?.fetch?.(value); result', {
    inputBindings: ['api', 'value'],
  });
  assert.equal(compiled.ok, true, JSON.stringify(compiled.diagnostics));
  const calls = [];
  const run = load(compiled);
  const present = await run({ api: { fetch: async value => { calls.push(value); return value + 1; } }, value: 4 }, {}, {});
  assert.equal(present.result, 5);
  assert.deepEqual(calls, [4]);
  const absent = await run({ api: undefined, value: 4 }, {}, {});
  assert.equal(absent.result, null);
});

test('owned promise observation composes with generic call instantiation', async () => {
  const source = 'const result: string = await choose(value);\nresult';
  const start = source.indexOf('choose(value)');
  const compiled = compileScopeSnippet(source, {
    inputBindings: ['value'], helperBindings: ['choose'], neuralese: true,
    analyze: () => ({ plans: [], diagnostics: [], instantiations: [{ start, end: start + 'choose(value)'.length,
      line: 1, representation: { kind: 'crisp' } }] }),
  });
  assert.equal(compiled.ok, true, JSON.stringify(compiled.diagnostics));
  let output;
  const live = { callables: { choose: value => value.toUpperCase() }, instantiate: fn => fn,
    finish: value => { output = value; } };
  const entry = Function('__live', `${prelude}\n${compiled.program}\nreturn ${compiled.entrypoint};`)(live);
  await entry({ value: 'actual' }, {}, {});
  assert.equal(output.result, 'ACTUAL');
});

test('scope compiler maps stock TypeScript annotations to portable result types', () => {
  const compiled = compileScopeSnippet(
    'const count: number = 2;\nconst labels: string[] = ["a"];\n' +
    'const summary: { ok: boolean; totals: Record<string, number> } = { ok: true, totals: { a: 2 } };\nsummary');
  assert.equal(compiled.ok, true, JSON.stringify(compiled.diagnostics));
  assert.deepEqual(compiled.bindings.map(binding => binding.annotation), [
    'number', '(string)[]', '{ ok: boolean, totals: Record<string, number> }',
  ]);
});

test('scope counted-loop lowering keeps a short-circuit early-exit guard', async () => {
  const compiled = compileScopeSnippet(
    'const gcd = (a: number, b: number): number => { let x = a, y = b; ' +
    'for (let i = 0; i < 32 && y !== 0; i++) { const r = x % y; x = y; y = r; } return x; }; ' +
    'String(gcd(9900, 4877));');
  assert.equal(compiled.ok, true, JSON.stringify(compiled.diagnostics));
  assert.match(compiled.program, /fix\(i, 32\)\) && y !== 0/);
  const run = load(compiled);
  assert.equal((await run({}, {}, {})).result, '1');
});

test('scope compiler injects async checked-helper placeholders with ordinary call syntax', async () => {
  const compiled = compileScopeSnippet('const answer = await double(value);\nanswer', {
    inputBindings: ['value'], helperBindings: ['double'],
  });
  const calls = [];
  const run = load(compiled);
  assert.deepEqual(await run({ value: 7 }, {}, { double: async (...args) => {
    calls.push(['double', args]); return args[0] * 2;
  } }),
    { result: 14, returned: false, bindings: { answer: 14 } });
  assert.deepEqual(calls, [['double', [7]]]);
});

test('scope inline lowering keeps awaited substitutions outside the capture accessor and preserves effect order', async () => {
  for (const source of [
    'const judge = nl.with(makeRecord())`Check ${await makeText()}`;\njudge',
    'const judge = nl`Check ${await makeText()}`.with(makeRecord());\njudge',
  ]) {
    const sourceStart = source.indexOf('nl.with') >= 0 ? source.indexOf('nl.with') : source.indexOf('nl`');
    const opening = source.indexOf('`');
    const templateEnd = source.indexOf('`', opening + 1) + 1;
    const captureRecordStart = source.indexOf('makeRecord()');
    const interpolationText = 'await makeText()';
    const interpolationStart = source.indexOf(interpolationText);
    const span = (start, end) => ({ file: 'snippet.ts', start, end,
      line: source.slice(0, start).split('\n').length,
      column: start - source.lastIndexOf('\n', start - 1) });
    const stringType = { text: 'string', natlang: 'string', aliases: {} };
    const compiled = compileScopeSnippet(source, {
      helperBindings: ['makeRecord', 'makeText'],
      analyze: () => ({ plans: [{
        sourceSpan: span(sourceStart, templateEnd),
        templateSpan: span(opening, templateEnd),
        interpolations: [{ expression: interpolationText,
          sourceSpan: span(interpolationStart, interpolationStart + interpolationText.length), type: stringType }],
        definitionId: 'nl:test-inline-await-substitution',
        strings: ['Check ', ''],
        instructions: 'Check ${…}',
        parameters: [],
        returns: stringType,
        explicitCaptures: true,
        captures: [{ name: 'note', type: stringType, mutable: false, source: 'input',
          mentionSpan: captureRecordStart, mode: 'snapshot' }],
        inheritedCodebaseRevision: 'scope-compiler-test',
      }], diagnostics: [] }),
    });
    assert.equal(compiled.ok, true, JSON.stringify(compiled.diagnostics));
    assert.match(compiled.program, /\[await makeText\(\)\], \(\(__natlang_capture_record/);
    const order = [];
    let output;
    const live = { callables: {
      makeText: async () => { order.push('text'); return 'value'; },
      makeRecord: () => { order.push('record'); return { note: 'captured' }; },
    }, inline: (_index, values, accessors) => ({ values, captured: accessors.note[0]() }),
    finish: value => { output = value; } };
    const entry = Function('__live', `${prelude}\n${compiled.program}\nreturn ${compiled.entrypoint};`)(live);
    await entry({}, {}, {});
    assert.deepEqual(order, ['text', 'record']);
    assert.deepEqual(output, { result: { values: ['value'], captured: 'captured' }, returned: false,
      bindings: { judge: { values: ['value'], captured: 'captured' } } });
  }
});

test('scope compiler preserves explicit return statements', async () => {
  const compiled = compileScopeSnippet('if (flag) return 3;\nreturn 5;', { inputBindings: ['flag'] });
  assert.equal(compiled.finalExpression, undefined);
  const run = load(compiled);
  assert.deepEqual(await run({ flag: true }, {}, {}), { result: 3, returned: true, bindings: {} });
  assert.deepEqual(await run({ flag: false }, {}, {}), { result: 5, returned: true, bindings: {} });
});

test('scope compiler reports forbidden capabilities with original source spans', () => {
  const source = 'const a = await import("node:fs");\ntry { fetch("https://example.test"); } catch {}\nconst m = require("x");';
  const compiled = compileScopeSnippet(source);
  assert.equal(compiled.ok, false);
  assert.equal(compiled.program, undefined);
  assert.ok(compiled.diagnostics.some(item => item.code === 'forbidden-dynamic-code' && item.line === 1));
  assert.ok(compiled.diagnostics.some(item => item.code === 'forbidden-ambient' && item.line === 2 && /Network access is turned off/.test(item.message)));
  assert.ok(compiled.diagnostics.some(item => item.code === 'forbidden-ambient' && item.line === 3 && /not the host's files, processes or system/.test(item.message)));
});

test('eval code may use try/catch, classes, and host globals; generators stay under the finite-iteration policy', () => {
  const compiled = compileScopeSnippet([
    'class Box { constructor(public value: number) {} }',
    'let parsed: unknown; try { parsed = JSON.parse("{"); } catch { parsed = null; }',
    'setTimeout(() => {}, 0); const cwd = process.cwd(); const bytes = Buffer.from("a").length;',
    '[new Box(3).value, parsed, bytes]'].join('\n'), { allowNetwork: true });
  assert.equal(compiled.ok, true, JSON.stringify(compiled.diagnostics));
  assert.equal(compileScopeSnippet('function* count() { yield 1; }').diagnostics[0]?.code, 'forbidden-loop');
  const awaitInArrow = compileScopeSnippet('const texts = files.map(f => [f.name, await f.readText()]); texts', { inputBindings: ['files'] });
  assert.equal(awaitInArrow.ok, false);
  assert.match(awaitInArrow.diagnostics.map(d => d.message).join('\n'), /`await` is used inside a function that is not async/);
  assert.ok(!awaitInArrow.diagnostics.some(d => /__natlang_own/.test(d.message)));
  assert.equal(compileScopeSnippet('const texts = await Promise.all(files.map(async f => await f.readText())); texts',
    { inputBindings: ['files'] }).ok, true);
  assert.equal(compileScopeSnippet('const out = []; for (const f of files) out.push(await f.readText()); out',
    { inputBindings: ['files'] }).ok, true);
});

test('scope compiler rejects prototype mutation but permits matching data keys', () => {
  const data = compileScopeSnippet('const record = { process: "data", "__proto__": "value" };\nrecord.process');
  assert.equal(data.ok, true, JSON.stringify(data.diagnostics));
  const mutation = compileScopeSnippet('record.__proto__ = other;');
  assert.deepEqual(mutation.diagnostics.map(item => item.code), ['forbidden-prototype-mutation']);
});

test('scope compiler reports syntax errors and injected-binding collisions', () => {
  const syntax = compileScopeSnippet('const value = ;');
  assert.equal(syntax.ok, false);
  assert.ok(syntax.diagnostics.some(item => item.code === 'typescript-syntax'));
  const collision = compileScopeSnippet('const value = 1; value', { inputBindings: ['value'] });
  assert.equal(collision.ok, false);
  assert.ok(collision.diagnostics.some(item => item.code === 'invalid-binding'));
});

test('missing variable bindings explain reserved names without confusing property keys or contextual names', () => {
  for (const keyword of ['in', 'return', 'class', 'for']) {
    const compiled = compileScopeSnippet(`const ${keyword} = 1;`);
    assert.equal(compiled.ok, false);
    const diagnostic = compiled.diagnostics.find(item => item.message.startsWith('Reserved word'));
    assert.ok(diagnostic, JSON.stringify(compiled.diagnostics));
    assert.match(diagnostic.message, new RegExp(`"${keyword}".*variable name`));
    assert.equal(diagnostic.line, 1);
    assert.equal(diagnostic.column, 7);
  }
  const valid = compileScopeSnippet('const { in: incoming } = { in: 1 }; const type = incoming; type');
  assert.equal(valid.ok, true, JSON.stringify(valid.diagnostics));
  const unrelated = compileScopeSnippet('const text = "const in = 1"; /* const return = 1 */ const missing = ;');
  assert.ok(!unrelated.diagnostics.some(item => item.message.startsWith('Reserved word')));
});

test('scope compiler removes a redundant injected self-alias and records the repair', async () => {
  const compiled = compileScopeSnippet('const ready = ready;\nready.length', { inputBindings: ['ready'] });
  assert.equal(compiled.ok, true, JSON.stringify(compiled.diagnostics));
  assert.equal(compiled.repairs.length, 1);
  assert.match(compiled.repairs[0].message, /redundant self-alias/);
  assert.deepEqual(await load(compiled)({ ready: [1, 2] }, {}, {}),
    { result: 2, returned: false, bindings: {} });
});

test('scope compiler removes an input written out again as a literal of its exact value, and only that', async () => {
  const ticket = 'The checkout page shows a 500 error for everyone';
  const options = { inputBindings: ['ticket', 'limit'], boundValues: { ticket, limit: -3 } };
  const compiled = compileScopeSnippet(`const ticket = ${JSON.stringify(ticket)};\nconst limit = -3;\nticket.length + limit`, options);
  assert.equal(compiled.ok, true, JSON.stringify(compiled.diagnostics));
  assert.deepEqual(compiled.repairs.map(repair => repair.message), ['Removed a declaration of input "ticket": it already holds that value.',
    'Removed a declaration of input "limit": it already holds that value.']);
  assert.deepEqual(await load(compiled)({ ticket, limit: -3 }, {}, {}), { result: ticket.length - 3, returned: false, bindings: {} });
  // A different value replaces the caller's input: still refused, with the existing advice.
  const changed = compileScopeSnippet('const ticket = "test data";\nticket', options);
  assert.equal(changed.ok, false);
  assert.match(changed.diagnostics[0].message, /ticket is this call's input and already holds the caller's value/);
  // A captured variable of the enclosing code written out again with its value is removed the same way.
  const captured = { captureBindings: [{ name: 'note', mutable: false }], boundValues: { note: 'urgent' } };
  const recapture = compileScopeSnippet('const note = "urgent";\n1', captured);
  assert.equal(recapture.ok, true, JSON.stringify(recapture.diagnostics));
  assert.deepEqual(recapture.repairs.map(repair => repair.message), ['Removed a declaration of captured value "note": it already holds that value.']);
  assert.match(compileScopeSnippet('const note = "calm";\n1', captured).diagnostics[0].message,
    /^note is already a variable of the enclosing code, captured by this call/);
  // A structured input (records, lists) written out again exactly is removed too; key order does not matter.
  const order = { id: 7, items: [{ sku: 'a', qty: 2 }, { sku: 'b', qty: null }], rush: false };
  const structured = { inputBindings: ['order'], boundValues: { order } };
  const same = compileScopeSnippet('const order = { rush: false, id: 7, items: [{ qty: 2, sku: "a" }, { sku: "b", qty: null }] };\norder.id', structured);
  assert.equal(same.ok, true, JSON.stringify(same.diagnostics));
  assert.deepEqual(same.repairs.map(repair => repair.message), ['Removed a declaration of input "order": it already holds that value.']);
  for (const other of ['const order = { id: 7, items: [], rush: false };\n1', 'const order = { ...{ id: 7 } };\n1',
    'const order = { id: 7, items: [{ sku: "a", qty: 2 }, { sku: "b", qty: null }], rush: false, extra: 1 };\n1'])
    assert.match(compileScopeSnippet(other, structured).diagnostics[0].message, /order is this call's input and already holds the caller's value/);
});

test('scope compiler transactionally captures existing locals and rejects immutable writes', async () => {
  const compiled = compileScopeSnippet('count += step;\nconst doubled = count * 2;\ndoubled', {
    inputBindings: ['step'], localBindings: [{ name: 'count', mutable: true }],
  });
  const run = load(compiled);
  assert.deepEqual(await run({ step: 3 }, { count: 4 }, {}),
    { result: 14, returned: false, bindings: { count: 7, doubled: 14 } });

  const immutable = compileScopeSnippet('settings = { enabled: false };', {
    localBindings: [{ name: 'settings', mutable: false }],
  });
  assert.equal(immutable.ok, false);
  assert.ok(immutable.diagnostics.some(item => item.code === 'invalid-binding'));
});

test('scope compiler makes parameters const and deeply frozen', async () => {
  for (const code of ['count += 2', 'items[0] = 2']) {
    const rejected = compileScopeSnippet(code, { inputBindings: ['count', 'items'] });
    assert.equal(rejected.ok, false);
    assert.match(rejected.diagnostics[0].message, /is a parameter and cannot be changed/);
  }
  const compiled = compileScopeSnippet('items.push(4)', { inputBindings: ['items'] });
  await assert.rejects(load(compiled)({ items: [1] }, {}, {}), /object is not extensible/);
});

test('scope compiler captures only initialized bindings across an early return', () => {
  const compiled = compileScopeSnippet('if (stop) return 1;\nconst later = 2;\nlater', { inputBindings: ['stop'] });
  assert.equal(compiled.ok, true);
  assert.match(compiled.program, /__natlang_finish\(\(?1\)?, \{\s*\}, true\)/);
});

test('a saved helper may use undefined and other intrinsics', () => {
  const result = compileScopeSnippet('function same(a, b) { return a !== undefined && JSON.stringify(a) === JSON.stringify(b); }\nsame(1, 1);');
  assert.deepEqual(result.diagnostics.filter(item => item.code === 'invalid-binding'), []);
  assert.deepEqual(result.persistentHelpers?.map(helper => helper.name), ['same']);
});

test('a helper that calls itself, or names a property in a type query, persists', () => {
  const compiled = compileScopeSnippet('const count = (n: any): number => 1 + n.c.map(count).reduce((a: number, b: number) => a + b, 0);\n' +
    'const xs = [1];\nconst next = (p: typeof xs.length) => p + 1;\ncount({ c: [] })');
  assert.equal(compiled.ok, true, JSON.stringify(compiled.diagnostics));
  assert.deepEqual(compiled.persistentHelpers.map(helper => helper.name), ['count', 'next']);
});

test('redeclaring an injected name names its kind and the fix for that kind', () => {
  const message = (code, options) => compileScopeSnippet(code, options).diagnostics
    .filter(item => item.code === 'invalid-binding').map(item => item.message).join('\n');
  assert.match(message('const shipments = shipments.page(1);', { serviceBindings: ['shipments'] }),
    /^shipments names this scope's shipments service, so it cannot also name a result; give the result its own name, as in const shipmentsResult = shipments\.page\(1\);$/);
  assert.match(message('let shipments;', { serviceBindings: ['shipments'] }), /give the result its own name, such as shipmentsResult\.$/);
  assert.doesNotMatch(message('const shipments = shipments.page(1);', { serviceBindings: ['shipments'] }), /function/);
  assert.match(message('const plan = plan(1);', { helperBindings: ['plan'] }), /^plan is already a function in this scope; call plan\(\.\.\.\) directly/);
  assert.match(message('const ids = [1];', { inputBindings: ['ids'] }), /^ids is this call's input and already holds the caller's value/);
  assert.match(message('const transcript = 1;', { opaqueBindings: ['transcript'] }), /^transcript is already a built-in of this scope/);
  assert.match(message('const total = 1;', { captureBindings: [{ name: 'total', mutable: false }] }),
    /^total is already a variable of the enclosing code, captured by this call; use it directly, or give a value of your own another name, such as totalValue\.$/);
  // A stub standing in for the live service, and an import of a scope name, are told the name is already live.
  assert.match(message('const shipments = { page: (n) => [] };', { serviceBindings: ['shipments'] }),
    /^shipments is already this scope's live shipments service; call its methods directly instead of defining a replacement\.$/);
  assert.match(message("import { shipments } from 'shipments';", { serviceBindings: ['shipments'], allowModules: true }),
    /^shipments is already in this eval's scope; use it directly instead of importing it\.$/);
});

test('a helper with a parse error is reported as syntax, never as "refers to unavailable ;" with an empty name', () => {
  const code = 'async function main() {\n  for (const text of texts) {\n    const pick = await (await nl.decide?)(\'cold\', text)??? \n  }\n}\nmain()';
  const result = compileScopeSnippet(code, {});
  assert.equal(result.ok, false);
  assert.ok(result.diagnostics.some(item => item.code === 'typescript-syntax'));
  assert.ok(!result.diagnostics.some(item => /unavailable\s*[;,]/.test(item.message)), JSON.stringify(result.diagnostics));
});

test('eval code that is Python or prose gets one sentence of recovery before the parser errors; valid code is untouched', () => {
  const first = code => { const result = compileScopeSnippet(code, { allowModules: true }); return [result.ok, result.diagnostics[0]]; };
  for (const code of ['import os, json, shutil\nfrom pathlib import Path\nx = 1', 'from pathlib import Path\nprint(Path("."))']) {
    const [ok, diagnostic] = first(code);
    assert.equal(ok, false);
    assert.match(diagnostic.message, /^The code argument is run as TypeScript in this call's scope\. Python is not available in eval: .*await nl`instructions`\(value\)\.$/);
    assert.equal(diagnostic.line, 1);
  }
  const [, python] = first('const a = 1;\ndef f(x):\n    return x');
  assert.match(python.message, /Declare with const or let, use braces for blocks and true\/false\/null/);
  assert.equal(python.line, 2);
  for (const code of ["Let's call nl on each ticket and then count them.\nconst x = 1;",
    "import { facts } from 'facts'? Not sure. Let's just call nl on each item\nconst y = 2"]) {
    const [ok, diagnostic] = first(code);
    assert.equal(ok, false);
    assert.match(diagnostic.message, /This line is not code: put only statements in the code argument/);
  }
  // Only code that failed to parse is ever second-guessed: a JavaScript import, a private field and a plain syntax slip are left alone.
  assert.deepEqual(first("import { facts } from 'facts';\nfacts.length"), [true, undefined]);
  assert.equal(first('class A { #p = 1; get() { return this.#p } }\nnew A().get()')[0], true);
  assert.doesNotMatch(first('const x = ;\nx')[1].message, /TypeScript in this call/);
});

test('multi-statement eval ending in a bare object literal evaluates as an object without breaking valid blocks', async () => {
  const { compileEval, evalRealmBody, parenthesizeTrailingObjectLiteral } = await import('../dist/native/eval-compile.js');
  // Shorthand object literal, key-value object literal, trailing semicolon, and ASI boundary (no prior semicolon).
  for (const [snippet, expected] of [
    ['const a = 1;\nconst b = 2;\n{ a, b }', { a: 1, b: 2 }],
    ['const a = 1\nconst b = 2\n{ a, b }', { a: 1, b: 2 }],
    ['const a = 1;\n{ a, b: a + 1 };', { a: 1, b: 2 }],
    ['const a = 1;\n{ "x": a, "y": a * 2 }', { x: 1, y: 2 }],
    ['const base = { a: 1 };\n{ ...base, b: 2 }', { a: 1, b: 2 }],
    ['const f = (x: number) => x\nconst a = 3\n{ a }', { a: 3 }],
  ]) {
    const compiled = compileScopeSnippet(snippet);
    assert.equal(compiled.ok, true, `${snippet}: ${JSON.stringify(compiled.diagnostics)}`);
    assert.equal(compiled.producesResult, true, snippet);
    const out = await load(compiled)({}, {}, {});
    assert.deepEqual(out.result, expected, snippet);
  }
  // Valid statement blocks stay blocks and are not parenthesized into broken expressions.
  for (const blockSnippet of [
    'const a = 1;\n{ const x = a + 1; }',
    'let x = 0;\n{ x = 5 }',
    'const a = 1;\nif (a > 0) { const y = a; }',
  ]) {
    assert.equal(parenthesizeTrailingObjectLiteral(blockSnippet), blockSnippet, blockSnippet);
    const compiled = compileScopeSnippet(blockSnippet);
    assert.equal(compiled.ok, true, `${blockSnippet}: ${JSON.stringify(compiled.diagnostics)}`);
    assert.equal(compiled.producesResult, false, blockSnippet);
  }
  // Direct non-body compileEval also evaluates trailing bare object literals cleanly while preserving blocks.
  const objCompiled = compileEval('const a = 1; const b = 2;\n{ a, b }', { body: false });
  assert.deepEqual(Function(evalRealmBody(objCompiled, false))(), { a: 1, b: 2 });
  const blockCompiled = compileEval('let x = 0;\n{ const y = 2; x = y; }', { body: false });
  assert.equal(Function(evalRealmBody(blockCompiled, false))(), 2);
});

test('cross-turn eval REPL allows redeclaring prior const/let/class locals including with return, while keeping single-turn and param/service guards', async () => {
  // Redeclaring a prior const local with const or let works, including with an explicit top-level return.
  const redeclareConst = compileScopeSnippet('const x = 2;\nreturn x;', { localBindings: [{ name: 'x', mutable: false }] });
  assert.equal(redeclareConst.ok, true, JSON.stringify(redeclareConst.diagnostics));
  assert.deepEqual(await load(redeclareConst)({}, { x: 1 }, {}), { result: 2, returned: true, bindings: { x: 2 } });

  const redeclareLet = compileScopeSnippet('let x = 10;\nx += 5;\nreturn x;', { localBindings: [{ name: 'x', mutable: false }] });
  assert.equal(redeclareLet.ok, true, JSON.stringify(redeclareLet.diagnostics));
  assert.deepEqual(await load(redeclareLet)({}, { x: 1 }, {}), { result: 15, returned: true, bindings: { x: 15 } });

  // Early return before a shadowed local declaration must not touch the uninitialized shadowed name.
  const earlyReturn = compileScopeSnippet('if (done) return 0;\nconst x = 2;\nreturn x;', {
    inputBindings: ['done'], localBindings: [{ name: 'x', mutable: false }],
  });
  assert.equal(earlyReturn.ok, true, JSON.stringify(earlyReturn.diagnostics));
  assert.deepEqual(await load(earlyReturn)({ done: true }, { x: 1 }, {}), { result: 0, returned: true, bindings: {} });

  // Redeclaring a prior local with a class declaration does not emit a duplicate identifier.
  const redeclareClass = compileScopeSnippet('class Box { value = 7; }\nnew Box().value', {
    localBindings: [{ name: 'Box', mutable: false }],
  });
  assert.equal(redeclareClass.ok, true, JSON.stringify(redeclareClass.diagnostics));
  assert.equal((await load(redeclareClass)({}, { Box: 1 }, {})).result, 7);

  // Single-turn duplicate declaration remains rejected.
  const sameTurnDup = compileScopeSnippet('const x = 1;\nconst x = 2;\nx');
  assert.equal(sameTurnDup.ok, false);
  assert.ok(sameTurnDup.diagnostics.some(d => d.code === 'invalid-binding' && /declared more than once/.test(d.message)));

  // Shadowing live inputs, scope functions, and host services remains rejected.
  for (const [code, opts] of [
    ['const param = 2;', { inputBindings: ['param'] }],
    ['const fn = 2;', { helperBindings: ['fn'] }],
    ['const repo = 2;', { serviceBindings: ['repo'] }],
  ]) {
    const res = compileScopeSnippet(code, opts);
    assert.equal(res.ok, false, code);
    assert.ok(res.diagnostics.some(d => d.code === 'invalid-binding'), JSON.stringify(res.diagnostics));
  }

  // Bare reassignment to a prior const local suggests redeclaration with const/let.
  const bareReassign = compileScopeSnippet('x = 2;', { localBindings: [{ name: 'x', mutable: false }] });
  assert.equal(bareReassign.ok, false);
  assert.match(bareReassign.diagnostics[0].message, /was declared with `const` and cannot be reassigned; redeclare it in this eval with `const x = \.\.\.` or `let x = \.\.\.`/);

  // forbidden-loop while hint explicitly shows stepped counted for.
  const whileLoop = compileScopeSnippet('let i = 0; while (i < 10) i++;');
  assert.equal(whileLoop.ok, false);
  assert.match(whileLoop.diagnostics[0].message, /for \(let start = 0; start < total; start \+= 500\)/);
});

test('scope compiler rejects top-level labeled string literals while preserving labeled loops, blocks and object literals', async () => {
  const expectedMessage = 'Pass TypeScript code directly in `code`, not a labeled string like `code: "..."`.';
  for (const bad of [
    'code: "repo.files()"',
    "code: 'typeof repo'",
    'code: `typeof repo`',
    'const x = 1;\ncode: "repo.files()"',
    'outer: code: "repo.files()"',
  ]) {
    const compiled = compileScopeSnippet(bad, { serviceBindings: ['repo'] });
    assert.equal(compiled.ok, false, `expected failure for ${bad}`);
    assert.ok(
      compiled.diagnostics.some(d => d.code === 'typescript-syntax' && d.message === expectedMessage),
      `unexpected diagnostics for ${bad}: ${JSON.stringify(compiled.diagnostics)}`,
    );
  }

  // Legitimate labeled counted loop compiles and runs cleanly.
  const labeledFor = compileScopeSnippet(
    'let hit = -1;\nouter: for (let i = 0; i < 4; i++) { for (let j = 0; j < 4; j++) { if (i * 4 + j === 5) { hit = i * 10 + j; break outer; } } }\nhit',
  );
  assert.equal(labeledFor.ok, true, JSON.stringify(labeledFor.diagnostics));
  assert.equal((await load(labeledFor)({}, {}, {})).result, 11);

  // Legitimate labeled block compiles and runs cleanly.
  const labeledBlock = compileScopeSnippet('let out = 1;\nblock: { out = 2; break block; out = 3; }\nout');
  assert.equal(labeledBlock.ok, true, JSON.stringify(labeledBlock.diagnostics));
  assert.equal((await load(labeledBlock)({}, {}, {})).result, 2);

  // Ordinary object literals with a `code` property still compile and evaluate to the object.
  const trailingObj = compileScopeSnippet('{ code: "repo.files()" }');
  assert.equal(trailingObj.ok, true, JSON.stringify(trailingObj.diagnostics));
  assert.deepEqual((await load(trailingObj)({}, {}, {})).result, { code: 'repo.files()' });
});

test('redefining an in-scope function binding teaches removal instead of renaming', () => {
  const message = (code, helperBindings) => compileScopeSnippet(code, { helperBindings }).diagnostics
    .filter(item => item.code === 'invalid-binding').map(item => item.message).join('\n');
  for (const [code, name] of [
    ['function conflicts(s: unknown) { return []; }', 'conflicts'],
    ['const conflicts = (s: unknown) => [];', 'conflicts'],
    ['const resolve = function(x: unknown) { return resolve(x); };', 'resolve'],
    ['const resolve = ((x: unknown) => x) as any;', 'resolve'],
    ['const conflicts = () => [];', 'conflicts'],
    ['const conflicts = otherFn;', 'conflicts'],
  ]) {
    assert.equal(
      message(code, [name]),
      `${name} is already a function in this scope. Do not redefine or rename ${name}; remove your definition and call the in-scope ${name}(...) directly.`,
      code,
    );
  }
  // Storing the call's result under the same name still recommends renaming the result variable.
  assert.equal(
    message('const plan = await plan(1);', ['plan']),
    'plan is already a function in this scope; call plan(...) directly and keep its result in a variable with another name, such as planResult.',
  );
});

test('compileEval and compileScopeSnippet convert TypeScript internal Debug Failure errors into typescript-syntax', async () => {
  const { compileEval, isTypeScriptInternalError } = await import('../dist/native/eval-compile.js');
  assert.equal(isTypeScriptInternalError(new Error('Debug Failure. False expression: synthetic')), true);
  assert.equal(isTypeScriptInternalError(new Error('ordinary runtime error')), false);

  assert.throws(
    () => compileEval('import x from "pkg";\nx', {
      body: false,
      imports: () => { throw new Error('Debug Failure. False expression: synthetic internal assertion'); },
    }),
    error => error instanceof SyntaxError && error.code === 'typescript-syntax' && !/Debug Failure/.test(error.message),
  );
  // Non-internal errors (such as package import rejections) still propagate intact.
  assert.throws(
    () => compileEval('import x from "pkg";\nx', {
      body: false,
      imports: () => { throw new Error('package "pkg" is not allowed'); },
    }),
    /package "pkg" is not allowed/,
  );

  const scoped = compileScopeSnippet('const x = nl<number>`one`();', {
    analyze: () => { throw new Error('Debug Failure. False expression: synthetic internal assertion'); },
  });
  assert.equal(scoped.ok, false);
  assert.equal(scoped.diagnostics.length, 1);
  assert.equal(scoped.diagnostics[0].code, 'typescript-syntax');
  assert.doesNotMatch(scoped.diagnostics[0].message, /Debug Failure/);
});
