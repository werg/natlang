import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createNatlangRuntime, refine } from '../dist/index.js';
import { currentFrame } from '../dist/runtime/context.js';
import { ensuresGate } from '../dist/runtime/kernel.js';
import { RefinementChecker, MemoryVerdictCache, decisionJudge, verdictKey } from '../dist/native/refinement.js';
import { UntrustedRegistry } from '../dist/native/untrusted.js';
import { imageFromBytes } from '../dist/native/image.js';
import { NativeTraceRecorder } from '../dist/native/trace.js';

const accepted = () => ({ log_probs: [Math.log(0.9), Math.log(0.1)] });
const observation = (value, context, path = 'value', predicate = 'matches the evidence') =>
  ({ value, path, predicate, ...(context === undefined ? {} : { context }) });

test('refinements work on Date, Map, Set, Image and ordinary class instances', async () => {
  class Ticket {
    constructor(id, title) { this.id = id; this.title = title; }
  }
  const seen = [];
  const driver = Object.assign(async () => { throw Error('no generation'); }, {
    decide: async request => {
      seen.push(String(request.messages.at(-1).content));
      return accepted();
    },
  });
  const runtime = createNatlangRuntime({ model: { id: 'test-judge', driver }, calls: false });
  const values = [
    new Date('2026-06-01T12:00:00.000Z'),
    new Map([['status', 'open']]),
    new Set(['billing', 'urgent']),
    imageFromBytes(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), 'image/png'),
    new Ticket('T-1', 'Duplicate charge'),
  ];
  await runtime.run(async () => {
    for (const value of values) {
      const checked = await refine(value, 'a valid record');
      assert.strictEqual(checked, value);
    }
  });
  assert.equal(seen.length, values.length);
  assert.ok(seen[0].includes('2026-06-01T12:00:00.000Z'));
  assert.ok(seen[1].includes('"status"'));
  assert.ok(seen[2].includes('"billing"'));
  assert.ok(seen[4].includes('Duplicate charge'));
});

test('verdictKey binds judge cacheIdentity, system prompt, and untrusted provenance', async () => {
  const cache = new MemoryVerdictCache();
  let callsA = 0, callsB = 0;
  const judgeA = decisionJudge(async () => { callsA++; return accepted(); }, { id: 'same-id', system: 'System A' });
  const judgeB = decisionJudge(async () => { callsB++; return accepted(); }, { id: 'same-id', system: 'System B' });
  assert.notEqual(judgeA.cacheIdentity, judgeB.cacheIdentity);
  const checker = new RefinementChecker({ cache, settings: { mode: 'nl' } });
  await checker.check([observation('hello')], { phase: 'refine', judge: judgeA });
  await checker.check([observation('hello')], { phase: 'refine', judge: judgeB });
  assert.equal(callsA, 1);
  assert.equal(callsB, 1);

  // Untrusted provenance distinguishes verdicts on the same string.
  const registry = new UntrustedRegistry();
  const keyClean = verdictKey('hello', 'polite', judgeA.cacheIdentity, undefined, registry);
  registry.markAll('hello', 'mail');
  const keyUntrusted = verdictKey('hello', 'polite', judgeA.cacheIdentity, undefined, registry);
  assert.notEqual(keyClean, keyUntrusted);
  await checker.check([observation('hello')], { phase: 'refine', judge: judgeA, untrusted: registry });
  assert.equal(callsA, 2);
});

test('sampled refinement choice still uses softmax(log_probs)[0]', async () => {
  for (const chosen of [0, 1]) {
    const judge = decisionJudge(async () => ({ log_probs: [Math.log(0.65), Math.log(0.35)], chosen }), { id: 'sampler' });
    const p = await judge.probability('hello', 'polite');
    assert.ok(Math.abs(p - 0.65) < 1e-12);
  }
});

test('ensuresGate delegates caching to RefinementChecker without a duplicate lossy memo', async () => {
  let scored = 0;
  const driver = Object.assign(async () => { throw Error('no generation'); }, {
    decide: async () => { scored++; return accepted(); },
  });
  const runtime = createNatlangRuntime({ model: { id: 'ensures-model', driver }, calls: false });
  const definition = {
    id: 'test:fn', name: 'fn', body: '', params: [{ name: 'x', type: 'string' }], returns: 'unknown',
    types: {}, codebase: {}, subtype: 'function',
    ensures: [{ kind: 'predicate', predicate: 'matches x', against: ['x'] }],
  };
  await runtime.run(async () => {
    const frame = currentFrame();
    const trace = new NativeTraceRecorder('call-1');
    const gate = ensuresGate(definition, ['arg'], frame, frame, frame.task.model(), 'call-1', trace);
    assert.deepEqual(await gate({ text: 'a' }), []);
    assert.deepEqual(await gate({ text: 'b' }), []);
    // Same value hits RefinementChecker cache; distinct value does not collide.
    assert.deepEqual(await gate({ text: 'a' }), []);
  });
  assert.equal(scored, 2);
});
