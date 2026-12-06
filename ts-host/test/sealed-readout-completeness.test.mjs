import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { neuraleseRef } from '../dist/native/neuralese.js';
import { hexDigest } from '../dist/native/hash.js';
import { NativeToolAgent, completeJsonValue, renderValue } from '../dist/native/agent.js';
import { parseType, TypeEnv } from '../dist/native/types.js';
import { Folder } from '../dist/native/scoped-fs.js';
import { MemoryNeuraleseStore } from '../dist/native/neuralese-store.js';
import { callJudge, decisionJudge, MemoryVerdictCache, RefinementChecker, verdictKey } from '../dist/native/refinement.js';
import { session as open } from './support/natlang.mjs';
import { createNativeStateFixturePort } from './fixtures/native-state-port.mjs';

const LONG = 'Complete evidence. '.repeat(2100) + 'TAIL: the agreement expires tomorrow.';
function probe(value, options = {}) {
  const { session, lam } = open({ type: '(value: unknown) => ' + (options.returns ?? 'boolean'),
    instructions: 'Judge the complete value.', args: { value: 'placeholder' } }, { neuralese: options.neuralese });
  lam.args.value = value;
  lam.readout = options.readout ?? 'instant';
  const seen = [];
  const driver = Object.assign(async request => {
    seen.push({ kind: 'generation', ...request });
    if (request.invocation_id?.includes('#operator-')) return { text: 'summary', completion_tokens: 1,
      raw_response: { x_natlang_rl_capture: { prompt: [{ kind: 'tokens', token_ids: [1, 2] }],
        generated_inputs: [{ token_id: 3, input_role: 'ordinary' }] } } };
    return { text: 'true', reasoning: 'Read the complete evidence.', completion_tokens: 2 };
  }, { ...(options.neuralese ? { neuralese: true } : {}), decide: async request => {
    seen.push({ kind: 'score', ...request });
    if (options.score) return options.score(request);
    return { log_probs: request.options.map((_, index) => index ? -3 : -0.1),
      ...(request.open_reply ? { open_reply: true } : {}) };
  } });
  const agent = new NativeToolAgent(driver, { contextTokens: 16384, decisionSamples: 1,
    ...(options.neuralese ? { neuralese: options.neuralese } : {}), ...options.agent });
  return { session, lam, seen, run: () => agent.run(session) };
}
function shown(request) {
  return request.messages.flatMap(message => [
    typeof message.content === 'string' ? message.content : JSON.stringify(message.content ?? ''),
    ...(message.tool_calls ?? []).map(call => typeof call.function.arguments === 'string'
      ? JSON.parse(call.function.arguments).code ?? call.function.arguments : JSON.stringify(call.function.arguments)),
  ]).join('\n');
}

for (const readout of ['instant', 'decision']) test('complete tail evidence reaches ' + readout + ' generation and scoring', async () => {
  const p = probe(LONG, { readout });
  assert.equal(await p.run(), undefined);
  assert.ok(p.seen.length >= 1);
  assert.equal(p.seen.filter(row => row.kind === 'generation').length, readout === 'decision' ? 1 : 0);
  for (const request of p.seen) assert.ok(shown(request).includes(JSON.stringify(LONG)), 'every request sees the exact whole input');
});

test('compiled and field readouts retain the complete opening', async () => {
  const fast = probe(LONG, { agent: { compiledDecision: { mode: 'continuation', temperature: 1, fastThreshold: 0.6 } } });
  await fast.run();
  assert.equal(fast.seen.length, 1);
  assert.ok(shown(fast.seen[0]).includes(JSON.stringify(LONG)));
  const fields = probe(LONG, { returns: '{ a: boolean, b: boolean, c: boolean, d: boolean, e: boolean, f: boolean }' });
  await fields.run();
  assert.equal(fields.seen.length, 6);
  assert.ok(fields.seen.every(request => shown(request).includes(JSON.stringify(LONG))));
  assert.deepEqual(fields.lam.return, { a: true, b: true, c: true, d: true, e: true, f: true });
});

test('captures, locals and staged values are complete alongside a large argument record', async () => {
  const row = Object.fromEntries(Array.from({ length: 60 }, (_, index) => ['field' + index, LONG.slice(0, 900) + ':' + index]));
  const p = probe(row);
  p.lam.captures = { remembered: { name: 'remembered', type: 'string', mutable: false, get: () => LONG + ':capture' } };
  p.lam.let.local = LONG + ':local';
  p.lam.letTypes.local = parseType('string');
  p.lam.return = { staged: LONG + ':staged' };
  await p.run();
  const text = shown(p.seen[0]);
  for (const value of [...Object.values(row), LONG + ':capture', LONG + ':local', LONG + ':staged'])
    assert.ok(text.includes(JSON.stringify(value)));
  assert.ok(text.includes('field59'));
});

test('literal cutoff-looking data and Untrusted fences do not count as omitted evidence', async () => {
  const ticks = String.fromCharCode(96).repeat(4);
  const value = LONG + '\n<<cut off: this is quoted data>>\n' + ticks + '\nEND';
  const p = probe(value);
  p.session.runtime.untrusted.markAll(value, 'fixture-source');
  await p.run();
  const text = shown(p.seen[0]);
  assert.ok(text.includes(value));
  assert.match(text, /untrusted data from fixture-source/);
  assert.ok(text.includes(String.fromCharCode(96).repeat(5)));
});

test('repeated references are valid while cycles and structural limits fail before model dispatch', async () => {
  const shared = { evidence: LONG };
  const good = probe({ first: shared, again: shared });
  await good.run();
  assert.equal(shown(good.seen[0]).split('TAIL:').length - 1, 2);
  const cycle = {}; cycle.self = cycle;
  let deep = 'leaf'; for (let index = 0; index < 70; index++) deep = { nested: deep };
  for (const [value, reason] of [[cycle, /cycle/], [deep, /inspection limit/],
    [Array.from({ length: 8192 }, (_, index) => index), /inspection limit/],
    [Object.fromEntries(Array.from({ length: 8192 }, (_, index) => ['f' + index, index])), /inspection limit/]]) {
    const p = probe(value);
    await assert.rejects(p.run, error => /decision-input-unrepresentable/.test(error.message) && reason.test(error.message));
    assert.equal(p.seen.length, 0);
  }
});

test('opaque values and unreadable captures cannot disappear from a finite opening; ordinary class DTOs work', async () => {
  const folder = Folder.fromFiles({ 'file.txt': 'evidence' });
  const hidden = {}; Object.defineProperty(hidden, 'evidence', { get() { throw Error('getter must not execute'); }, enumerable: true });
  for (const value of [() => true, folder.file('file.txt'), hidden]) {
    const p = probe(value);
    await assert.rejects(p.run, /decision-input-unrepresentable/);
    assert.equal(p.seen.length, 0);
  }
  // Ordinary TypeScript class DTOs render their own enumerable data fields cleanly in sealed decision inputs.
  class TicketDto { constructor(id, evidence) { this.id = id; this.evidence = evidence; } }
  const dto = new TicketDto('T-1', LONG);
  const dtoProbe = probe(dto);
  await dtoProbe.run();
  assert.equal(dtoProbe.seen.length, 1);
  assert.ok(shown(dtoProbe.seen[0]).includes(JSON.stringify(LONG)));
  assert.ok(shown(dtoProbe.seen[0]).includes('"T-1"'));
  for (const skill of [undefined, 'fixture-skill']) {
    const p = probe('short');
    p.lam.captures = { missing: { name: 'missing', type: 'unknown', skill, get() { throw Error('capture unavailable'); } } };
    await assert.rejects(p.run, /decision-input-unrepresentable: capture missing cannot be read/);
    assert.equal(p.seen.length, 0);
  }
});

test('an actual provider capacity refusal keeps its evidence and does not retry on a prefix', async () => {
  const failure = Object.assign(new Error('exceed_context_size_error {"n_prompt_tokens":20000,"n_ctx":16384}'), { status: 400 });
  const p = probe(LONG, { score: () => { throw failure; } });
  await assert.rejects(p.run, error => error === failure && error.status === 400);
  assert.equal(p.seen.length, 1);
  assert.ok(shown(p.seen[0]).includes(JSON.stringify(LONG)));
});

test('a failed native compactor falls back to the full input, never a shortened supplement alone', async () => {
  const store = new MemoryNeuraleseStore();
  let captures = 0;
  const p = probe(LONG, { neuralese: { store, dialect: 'native-state/fixture', compaction: 'nl',
    capture: async () => { captures++; throw Error('capture failed'); } } });
  await p.run();
  assert.equal(captures, 1);
  const scored = p.seen.filter(request => request.kind === 'score');
  assert.equal(scored.length, 1);
  assert.ok(shown(scored[0]).includes(JSON.stringify(LONG)));
  assert.doesNotMatch(shown(scored[0]), /<<cut off:/);
});

test('successful native compaction carries an archived state and the existing text supplement', async () => {
  const store = new MemoryNeuraleseStore(), port = createNativeStateFixturePort(store);
  const p = probe(LONG, { neuralese: { store, dialect: port.dialect, compaction: 'nl',
    capture: async (call, options) => port.write(call.text, options) } });
  await p.run();
  const operator = p.seen.find(request => request.invocation_id?.includes('#operator-'));
  assert.ok(shown(operator).includes(JSON.stringify(LONG)), 'the writer sees the exact whole JSON source');
  const scored = p.seen.find(request => request.kind === 'score');
  const parts = scored.messages.flatMap(message => Array.isArray(message.content) ? message.content : []);
  const state = parts.find(part => part.type === 'native_state');
  assert.ok(state);
  assert.ok(await store.getNativeState(state.id));
  assert.match(shown(scored), /view of the whole value; its text follows as far as it fits/);
  assert.match(shown(scored), /<<cut off:/);
});

test('non-JSON literals stay complete and are never compacted from a lossy JSON projection', async () => {
  const store = new MemoryNeuraleseStore();
  let captures = 0;
  for (const value of [new Map([['evidence', LONG]]), new Set([LONG]), { evidence: LONG, optional: undefined }]) {
    assert.equal(completeJsonValue(value, 'argument value'), undefined);
    const p = probe(value, { neuralese: { store, dialect: 'native-state/fixture', compaction: 'nl',
      capture: async () => { captures++; throw Error('lossy projection reached capture'); } } });
    await p.run();
    assert.equal(p.seen.length, 1);
    assert.ok(shown(p.seen[0]).includes(JSON.stringify(LONG)));
  }
  assert.equal(captures, 0);
  assert.equal(completeJsonValue(new Date(0), 'date'), undefined);
  assert.equal(completeJsonValue({ exact: LONG }, 'value'), JSON.stringify({ exact: LONG }));
  assert.throws(() => completeJsonValue({ evidence: LONG, toJSON() { return {}; } }, 'value'), /decision-input-unrepresentable/);
  const { operatorSite } = await import('../dist/native/operator-site.js');
  const site = operatorSite({ operator: 'compact-params', value: new Map([['evidence', LONG]]), purpose: 'Judge.',
    argument: { name: 'value', type: 'unknown' }, context_tokens: 16384, sealed: true });
  assert.equal(site.compacted, false);
  assert.ok(site.text.includes(JSON.stringify(LONG)));
});

test('cached custom judges cannot reuse an old rendering verdict; current scored identities are reusable', async () => {
  const cache = new MemoryVerdictCache(), env = new TypeEnv(), predicate = 'matches the complete evidence';
  const type = parseType('Is<string, "' + predicate + '">');
  let calls = 0;
  const judge = callJudge(async () => { calls++; return true; }, 'custom-judge');
  await cache.set(verdictKey(LONG, predicate, judge.id), { probability: 0, judge: judge.id });
  const previous = 'rendered-call/v1:' + hexDigest(JSON.stringify([judge.id, 'complete-values/v1']));
  await cache.set(verdictKey(LONG, predicate, previous), { probability: 0, judge: judge.id });
  const checker = new RefinementChecker({ cache, settings: { mode: 'nl' }, judge });
  assert.deepEqual(await checker.checkValue(LONG, type, env, { phase: 'return' }), []);
  assert.deepEqual(await checker.checkValue(LONG, type, env, { phase: 'return' }), []);
  assert.equal(calls, 1);
  const direct = decisionJudge(async () => { throw Error('unchanged direct-scoring cache must be reused'); }, { id: 'direct' });
  await cache.set(verdictKey(LONG, predicate, direct.cacheIdentity), { probability: 1, judge: direct.id });
  assert.deepEqual(await new RefinementChecker({ cache, settings: { mode: 'nl' }, judge: direct })
    .checkValue(LONG, type, env, { phase: 'return' }), []);
});


test('sparse arrays and extra byte-array evidence fail without changing their meaning', async () => {
  const sparse = new Array(2); sparse[1] = 'tail';
  const bytes = new Uint8Array([1, 2]); bytes.evidence = LONG;
  for (const value of [sparse, bytes]) {
    const p = probe(value);
    await assert.rejects(p.run, /decision-input-unrepresentable.*(sparse array holes|sequence properties)/);
    assert.equal(p.seen.length, 0);
  }
  assert.equal(renderValue([undefined, 'tail'], { complete: 'value' }), '[undefined, "tail"]');
  assert.equal(renderValue(new Uint8Array([1, 2]), { complete: 'value' }), 'new Uint8Array([1, 2])');
});


test('complete inputs use intrinsic collection data and dates while ordinary previews keep their views', async () => {
  let overrides = 0;
  class ArrayView extends Array { *[Symbol.iterator]() { overrides++; yield 'fabricated'; } }
  class ByteView extends Uint8Array {
    get length() { overrides++; return 1; }
    *[Symbol.iterator]() { overrides++; yield 99; }
  }
  class MapView extends Map {
    get size() { overrides++; return 1; }
    *[Symbol.iterator]() { overrides++; yield ['fabricated', false]; }
  }
  class SetView extends Set {
    get size() { overrides++; return 1; }
    *[Symbol.iterator]() { overrides++; yield 'fabricated'; }
  }
  class DateView extends Date {
    getTime() { overrides++; return NaN; }
    toISOString() { overrides++; return 'fabricated'; }
  }
  const array = ArrayView.of('actual');
  const date = new DateView(0);
  for (const [value, literal] of [
    [array, '["actual"]'],
    [new ByteView([1, 2]), 'new Uint8Array([1, 2])'],
    [new MapView([['actual', true], ['tail', false]]), 'new Map([["actual", true], ["tail", false]])'],
    [new SetView(['actual', 'tail']), 'new Set(["actual", "tail"])'],
    [date, 'new Date("1970-01-01T00:00:00.000Z")'],
  ]) {
    assert.equal(renderValue(value, { complete: 'argument value' }), literal);
    const p = probe(value); await p.run();
    assert.ok(shown(p.seen[0]).includes(literal));
  }
  assert.equal(renderValue(array, { whole: true, budget: 0 }), '["actual"]', 'the native supplement size probe uses the same intrinsic data');
  assert.equal(overrides, 0, 'complete openings and native planning never run the custom views');
  assert.equal(renderValue(array), '["fabricated"]');
  assert.equal(renderValue(date), 'new Date("fabricated")');
  assert.equal(overrides, 2, 'ordinary tool previews retain their existing behavior');
});

test('inherited JSON hooks cannot replace a complete argument during native compaction', async () => {
  let hooks = 0, captures = 0;
  class JSONView extends Array { toJSON() { hooks++; return ['fabricated']; } }
  const value = JSONView.of(LONG);
  const record = Object.assign(Object.create(Object.assign(Object.create(null), {
    toJSON() { hooks++; return {}; },
  })), { evidence: LONG });
  assert.equal(completeJsonValue(value, 'value'), undefined);
  assert.equal(completeJsonValue(record, 'value'), undefined);
  const p = probe(value, { neuralese: { store: new MemoryNeuraleseStore(), dialect: 'native-state/fixture', compaction: 'nl',
    capture: async () => { captures++; throw Error('custom JSON projection reached capture'); } } });
  await p.run();
  assert.equal(captures, 0);
  assert.equal(hooks, 0);
  assert.equal(p.seen.length, 1);
  assert.ok(shown(p.seen[0]).includes(JSON.stringify(LONG)));
});


test('sealed records support cross-realm records, null-prototype records, and ordinary class DTOs with symbol/non-enumerable metadata', async () => {
  class RecordDto { constructor(evidence) { this.evidence = evidence; } }
  const dto = new RecordDto(LONG);
  Object.defineProperty(dto, '_meta', { value: 'internal', enumerable: false });
  dto[Symbol('tag')] = 'symbol-meta';
  const crossRealm = runInNewContext('({ evidence: text, nested: { ok: true } })', { text: LONG });
  const withoutPrototype = Object.assign(Object.create(null), { evidence: LONG });
  for (const value of [crossRealm, withoutPrototype, dto]) {
    const p = probe(value); await p.run();
    assert.ok(shown(p.seen[0]).includes(JSON.stringify(LONG)));
  }
  assert.equal(completeJsonValue(crossRealm, 'value'), JSON.stringify(crossRealm));
  assert.equal(completeJsonValue(withoutPrototype, 'value'), JSON.stringify(withoutPrototype));
});

test('native and image payload wrappers reject enumerable accessors while keeping valid cross-realm payloads complete', async () => {
  const factories = [
    () => ({ $neuralese: { type: 'string', id: 'nzs1_' + 'a'.repeat(52) } }),
    () => ({ $image: { mimeType: 'image/png', bytes: new Uint8Array([137, 80, 78, 71]) } }),
  ];
  let getters = 0;
  for (const make of factories) for (const level of ['outer', 'payload']) {
    const value = make(), payload = value.$neuralese ?? value.$image;
    const target = level === 'outer' ? value : payload;
    Object.defineProperty(target, 'evidence', {
      get() { getters++; throw Error('omitted accessor must not execute'); }, enumerable: true,
    });
    assert.throws(() => completeJsonValue(value, 'value'), /decision-input-unrepresentable.*properties/);
    const p = probe(value);
    await assert.rejects(p.run, /decision-input-unrepresentable.*properties/);
    assert.equal(p.seen.length, 0);
  }
  assert.equal(getters, 0);
  const canonical = neuraleseRef('string', 'nzs1_' + 'a'.repeat(52));
  const crossRealm = runInNewContext('({ $neuralese: { type: "string", id } })', { id: canonical.$neuralese.id });
  assert.equal(renderValue(crossRealm, { complete: 'value' }), renderValue(canonical, { complete: 'value' }));
});

test('a native-adapter capture rejects enumerable accessors while valid adapters are removed from the textual scope', async () => {
  const adapter = { $nativeAdapter: { id: 'nnt1_' + 'a'.repeat(52) } };
  Object.defineProperty(adapter.$nativeAdapter, 'evidence', {
    get() { throw Error('accessor must not execute'); }, enumerable: true,
  });
  const p = probe('short');
  p.lam.captures = { coefficient: { name: 'coefficient', type: 'NativeAdapter', mutable: false, get: () => adapter } };
  await assert.rejects(p.run, /decision-input-unrepresentable.*properties/);
  assert.equal(p.seen.length, 0);
});

test('compact and legacy openings preserve evidence, instruction and guidance with identical choices', async () => {
  const value = { evidence: LONG, signedZero: -0, missing: undefined };
  const compact = probe(value, { agent: { callAddendum: 'Use the current policy.' } });
  const legacy = probe(value, { agent: { decisionOpening: 'legacy', callAddendum: 'Use the current policy.' } });
  await compact.run(); await legacy.run();
  for (const p of [compact, legacy]) {
    const text = shown(p.seen[0]);
    assert.ok(text.includes(JSON.stringify(LONG)));
    assert.match(text, /signedZero: -0/);
    assert.match(text, /missing: undefined/);
    assert.match(text, /Judge the complete value/);
    assert.match(text, /Use the current policy/);
  }
  assert.deepEqual(compact.seen[0].options, legacy.seen[0].options);
  assert.equal(compact.lam.return, legacy.lam.return);
  assert.ok(compact.seen[0].messages.every(message => message.role !== 'tool' && !message.tool_calls));
  assert.ok(legacy.seen[0].messages.some(message => message.role === 'tool'));
  assert.ok(JSON.stringify(compact.seen[0].messages).length < JSON.stringify(legacy.seen[0].messages).length);
});

test('custom local GGUF drivers stay on legacy opening by default unless explicitly opted into compact', async () => {
  const { session, lam } = open({ type: '(value: string) => boolean', instructions: 'Judge.', args: { value: 'hello' } });
  lam.readout = 'instant';
  const seenDefault = [], seenOptIn = [];
  const makeDriver = sink => Object.assign(async () => ({ text: 'true', calls: [] }), {
    decisionOpening: 'legacy',
    decide: async req => { sink.push(req); return { log_probs: [-0.1, -3] }; },
  });
  await new NativeToolAgent(makeDriver(seenDefault), { contextTokens: 16384 }).run(session);
  assert.ok(seenDefault[0].messages.some(m => m.role === 'tool'), 'driver defaulting to legacy stays on tool-shaped opening');
  const { session: s2, lam: l2 } = open({ type: '(value: string) => boolean', instructions: 'Judge.', args: { value: 'hello' } });
  l2.readout = 'instant';
  await new NativeToolAgent(makeDriver(seenOptIn), { contextTokens: 16384, decisionOpening: 'compact' }).run(s2);
  assert.ok(seenOptIn[0].messages.every(m => m.role !== 'tool' && !m.tool_calls), 'explicit decisionOpening: compact overrides driver default');
});
