import assert from 'node:assert/strict';
import { test } from 'node:test';
import { session as open } from './support/natlang.mjs';

const cases = [
  { name: 'modest result control', make: () => ({ text: 'prefix-tail' }),
    type: '{ text: string }', read: '.text.slice(-4)', expected: 'tail', retained: false },
  { name: 'result above the transcript character allowance',
    make: () => ({ text: 'x'.repeat(120000) + 'tail' }),
    type: '{ text: string }', read: '.text.slice(-4)', expected: 'tail', retained: true },
  { name: 'result above the transcript node allowance',
    make: () => Array.from({ length: 6000 }, (_, i) => ({ id: i })),
    type: '{ id: number }[]', read: '[5999].id', expected: 5999, retained: true },
];

for (const fixture of cases) test('bare eval ' + fixture.name + ' remains accessible without another service call', async () => {
  let reads = 0;
  const { session, lam, runtime } = open({ type: '() => unknown', instructions: 'Inspect the fetched result.' }, {
    services: { source: { read() { reads++; return fixture.make(); } } },
    declarations: { source: 'declare namespace source { export function read(): ' + fixture.type + '; }' },
  });
  const first = await session.applyAsync('eval', { code: 'source.read()' });
  assert.equal(first.kind, 'ok', first.text.slice(0, 1000));
  const names = Object.keys(lam.let);
  let holder = 'transcript.entry(0).value';
  if (fixture.retained) {
    assert.equal(names.length, 1, 'one working binding retains the otherwise unnamed result');
    holder = names[0];
    assert.match(first.text, new RegExp('Stored local ' + holder + ' ='));
    assert.ok(first.text.includes(holder + (fixture.type.endsWith('[]') ? ' holds' : '.text holds')),
      'the cutoff names the real working value');
    assert.equal(Object.hasOwn(session.transcript[0], 'value'), false,
      'large values do not enlarge immutable diagnostic snapshots');
    assert.equal(session.pages.has('amber'), false, 'retention does not serialize large values into pages');
    assert.ok(JSON.stringify(runtime.trace.events).length < 30000, 'diagnostic traces remain bounded');
  } else {
    assert.deepEqual(names, [], 'small outputs keep their existing transcript snapshot');
    assert.equal(session.transcript[0].value.text, 'prefix-tail');
  }
  const recovered = await session.applyAsync('eval', { code: holder + fixture.read });
  assert.equal(reads, 1, 'retrieval must not repeat the external operation');
  assert.equal(recovered.kind, 'ok', recovered.text.slice(0, 1000));
  assert.equal(recovered.value, fixture.expected);
});

test('named oversized eval result reuses its working name without another binding', async () => {
  let reads = 0;
  const { session, lam } = open({ type: '() => number', instructions: 'Inspect the fetched result.' }, {
    services: { source: { read() { reads++; return Array.from({ length: 6000 }, (_, i) => ({ id: i })); } } },
    declarations: { source: 'declare namespace source { export function read(): { id: number }[]; }' },
  });
  const first = await session.applyAsync('eval', { code: 'const rows = source.read(); rows' });
  assert.equal(first.kind, 'ok', first.text.slice(0, 1000));
  assert.deepEqual(Object.keys(lam.let), ['rows']);
  assert.match(first.text, /rows holds the complete value/);
  const recovered = await session.applyAsync('eval', { code: 'rows[5999].id' });
  assert.equal(recovered.kind, 'ok', recovered.text.slice(0, 1000));
  assert.equal(recovered.value, 5999);
  assert.equal(reads, 1);
});

test('retained result names preserve visible arguments, locals, services and helpers', async () => {
  const { session, lam } = open({
    type: '(result1: string) => unknown', args: { result1: 'argument' }, instructions: 'Inspect the fetched result.',
  }, {
    services: {
      source: { read: () => Array.from({ length: 6000 }, (_, i) => ({ id: i })) },
      result3: { value: () => 3 },
    },
    declarations: {
      source: 'declare namespace source { export function read(): { id: number }[]; }',
      result3: 'declare namespace result3 { export function value(): number; }',
    },
  });
  const setup = await session.applyAsync('eval', { code: 'const result2 = 2; function result4(): number { return 4; }' });
  assert.equal(setup.kind, 'ok', setup.text.slice(0, 1000));
  const first = await session.applyAsync('eval', { code: 'source.read()' });
  assert.equal(first.kind, 'ok', first.text.slice(0, 1000));
  const generated = Object.keys(lam.let).filter(name => name !== 'result2');
  assert.equal(generated.length, 1);
  assert.ok(!['result1', 'result2', 'result3', 'result4'].includes(generated[0]));
  const next = await session.applyAsync('eval', {
    code: '[result1, result2, result3.value(), result4(), ' + generated[0] + '[5999].id]',
  });
  assert.equal(next.kind, 'ok', next.text.slice(0, 1000));
  assert.deepEqual(next.value, ['argument', 2, 3, 4, 5999]);
});

test('automatic retained values are working locals and modest transcript values remain snapshots', async () => {
  const { session, lam } = open({ type: '() => unknown', instructions: 'Inspect and revise data.' });
  await session.applyAsync('eval', { code: 'const small = { count: 1 }; small' });
  const large = await session.applyAsync('eval', { code: '({ text: "x".repeat(120000) })' });
  assert.equal(large.kind, 'ok', large.text.slice(0, 1000));
  const name = Object.keys(lam.let).find(key => key !== 'small');
  const changed = await session.applyAsync('eval', {
    code: name + '.text = "updated"; small.count = 2; [' + name + '.text, transcript.entry(0).value.count, small.count]',
  });
  assert.equal(changed.kind, 'ok', changed.text.slice(0, 1000));
  assert.deepEqual(changed.value, ['updated', 1, 2]);
});

test('unsupported typed retention falls back gracefully without failing an eval whose side effects executed', async () => {
  let reads = 0;
  const { session, lam } = open({ type: '() => unknown', instructions: 'Inspect the fetched result.' }, {
    services: { source: { read() { reads++; return { text: 'x'.repeat(120000), invalid: NaN }; } } },
    declarations: { source: 'declare namespace source { export function read(): unknown; }' },
  });
  const first = await session.applyAsync('eval', { code: 'const kept = 1; source.read()' });
  assert.equal(first.kind, 'ok', first.text.slice(0, 1000));
  assert.deepEqual(Object.keys(lam.let), ['kept'], 'named bindings are preserved even when unnamed retention falls back');
  assert.equal(reads, 1);
});

test('two successive unnamed results remain usable and their generated bindings cannot be reassigned', async () => {
  let reads = 0;
  const { session, lam } = open({ type: '() => unknown', instructions: 'Inspect both results.' }, {
    services: { source: { read() { return { text: 'x'.repeat(120000) + ++reads }; } } },
    declarations: { source: 'declare namespace source { export function read(): { text: string }; }' },
  });
  const first = await session.applyAsync('eval', { code: 'source.read()' });
  assert.equal(first.kind, 'ok', first.text.slice(0, 1000));
  const firstName = Object.keys(lam.let)[0];
  const second = await session.applyAsync('eval', { code: 'source.read()' });
  assert.equal(second.kind, 'ok', second.text.slice(0, 1000));
  const secondName = Object.keys(lam.let).find(name => name !== firstName);
  assert.ok(secondName, 'the second result has a new name');
  const reassigned = await session.applyAsync('eval', { code: firstName + ' = { text: "lost" }' });
  assert.equal(reassigned.kind, 'rejected', reassigned.text.slice(0, 1000));
  const recovered = await session.applyAsync('eval', {
    code: '[' + firstName + '.text.slice(-1), ' + secondName + '.text.slice(-1)]',
  });
  assert.equal(recovered.kind, 'ok', recovered.text.slice(0, 1000));
  assert.deepEqual(recovered.value, ['1', '2']);
  assert.equal(reads, 2);
});

test('generated result names do not overwrite captured values', async () => {
  const { session, lam } = open({ type: '() => unknown', instructions: 'Inspect the result.' });
  lam.captures = { result1: { name: 'result1', type: 'string', mutable: false, get: () => 'captured' } };
  const first = await session.applyAsync('eval', { code: '({ text: "x".repeat(120000) })' });
  assert.equal(first.kind, 'ok', first.text.slice(0, 1000));
  const name = Object.keys(lam.let)[0];
  assert.notEqual(name, 'result1');
  const recovered = await session.applyAsync('eval', { code: '[result1, ' + name + '.text.length]' });
  assert.equal(recovered.kind, 'ok', recovered.text.slice(0, 1000));
  assert.deepEqual(recovered.value, ['captured', 120000]);
});

test('explicit staged returns and finishing evals do not acquire an automatic working binding', async () => {
  for (const finishing of [false, true]) {
    const { session, lam } = open({ type: '() => { text: string }', instructions: 'Return the result.' });
    const first = await session.applyAsync('eval', finishing
      ? { code: '({ text: "x".repeat(120000) })', finish: true }
      : { code: 'return { text: "x".repeat(120000) }' });
    assert.equal(first.kind, finishing ? 'completed' : 'ok', first.text.slice(0, 1000));
    assert.deepEqual(Object.keys(lam.let), []);
    assert.equal(lam.return.text.length, 120000);
  }
});

test('cyclic unnamed output falls back gracefully without stack overflow and live results keep their existing route', async () => {
  const cyclic = { text: 'x'.repeat(120000) }; cyclic.self = cyclic;
  const cycle = open({ type: '() => unknown', instructions: 'Inspect the result.' }, {
    services: { source: { read: () => cyclic } },
    declarations: { source: 'declare namespace source { export function read(): unknown; }' },
  });
  const res = await cycle.session.applyAsync('eval', { code: 'source.read()' });
  assert.equal(res.kind, 'ok', res.text.slice(0, 1000));
  assert.doesNotMatch(res.text, /Maximum call stack/);
  assert.deepEqual(Object.keys(cycle.lam.let), []);

  const live = open({ type: '() => unknown', instructions: 'Inspect the result.' }, {
    services: { source: { read: () => new Map([['text', 'x'.repeat(120000)]]) } },
    declarations: { source: 'declare namespace source { export function read(): Map<string, string>; }' },
  });
  const observed = await live.session.applyAsync('eval', { code: 'source.read()' });
  assert.equal(observed.kind, 'ok', observed.text.slice(0, 1000));
  assert.match(observed.text, /Map #/);
  assert.deepEqual(Object.keys(live.lam.let), []);
});

test('non-cyclic DAGs with repeated object references succeed for both small and large results', async () => {
  const { session, lam } = open({ type: '() => unknown', instructions: 'Inspect both references.' });
  const result = await session.applyAsync('eval', { code: 'const row = { id: 1 }; [row, row]' });
  assert.equal(result.kind, 'ok', result.text.slice(0, 1000));
  assert.deepEqual(result.value, [{ id: 1 }, { id: 1 }]);
  assert.equal(result.value[0], result.value[1]);
  assert.deepEqual(Object.keys(lam.let), ['row'], 'a small DAG needs no additional working binding');
  assert.deepEqual(session.transcript[0].value, [{ id: 1 }, { id: 1 }]);

  const large = await session.applyAsync('eval', { code: 'const big = { text: "x".repeat(70000) }; [big, big]' });
  assert.equal(large.kind, 'ok', large.text.slice(0, 1000));
  const retained = Object.keys(lam.let).find(name => name !== 'row' && name !== 'big');
  assert.ok(retained, 'large non-cyclic DAG is retained cleanly without false cycle rejection');
  const readBack = await session.applyAsync('eval', { code: `${retained}.length` });
  assert.equal(readBack.kind, 'ok');
  assert.equal(readBack.value, 2);
});
