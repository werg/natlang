import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createNatlangRuntime, decide, decisionModelConfig, loadVirtualNatlang, refine } from '../dist/index.js';
import { escalate, semanticFilter, semanticPartition } from '../dist/std/index.js';
import { decisionJudge } from '../dist/native/refinement.js';
import { fingerprint } from '../dist/adaptation/identity.js';
import { neuraleseRef } from '../dist/native/neuralese.js';

const VERDICT = '---\nargs: { text: string }\nreturns: "accept" | "review"\nreadout: decision\n---\nRoute this text.\n';
const verdict = () => loadVirtualNatlang({ 'verdict.nl': VERDICT }, 'verdict.nl');
const scores = probabilities => ({ log_probs: probabilities.map(Math.log), prompt_tokens: 12 });

// A scorer-only role proves decisions do not rely on the generic executor's chat or reasoning implementation.
test('a generic executor uses an independent scorer-only model for complete finite readouts', async () => {
  const generated = [], scored = [], traces = [];
  const executor = async request => { generated.push(request); return { calls: [['return_result', { status: 'success', value: 'done' }]] }; };
  const decisionModel = { id: 'cpu-decider', decide: async request => { scored.push(request); return scores([0.2, 0.8]); } };
  const runtime = createNatlangRuntime({ model: { driver: executor, id: 'generic-executor' }, decisionModel,
    calls: false, trace: trace => traces.push(trace) });
  const route = verdict();
  const result = await runtime.run(() => decide(route, 'Needs review'));
  assert.equal(result.value, 'review'); assert.equal(result.scored, true);
  assert.ok(Math.abs(result.confidence - 0.8) < 1e-12);
  assert.deepEqual(scored[0].options, ['"accept"', '"review"']);
  assert.equal(scored[0].reasoning, undefined); assert.equal(scored.length, 1);
  assert.equal(generated.length, 0); assert.equal(result.reasoned, undefined);
  const work = loadVirtualNatlang({ 'work.nl': '---\nreturns: string\n---\nDo the work.\n' }, 'work.nl');
  assert.equal(await runtime.run(() => work()), 'done');
  assert.equal(generated.length, 1); assert.equal(scored.length, 1);
  assert.ok(traces.flatMap(trace => trace.events).some(event => event.kind === 'decision_readout' && event.phase === 'scored'));
});

test('configured decision settings, JIT and calibration never inherit from the generic executor', async () => {
  const requests = []; let compiled = 0;
  const executorCalibration = { mode: 'label', temperature: 100, confidenceThreshold: 0, adapter: 'executor-only-adapter' };
  const runtime = createNatlangRuntime({ calls: false,
    model: { driver: async () => { throw new Error('executor generation must not run'); }, compiledDecision: executorCalibration, decisionSamples: 4 },
    decisionModel: { decide: async request => { requests.push(request); return scores([0.25, 0.75]); } },
    compiler: { compiledDecisions: new Map([['verdict', executorCalibration]]),
      jit: { compilerSha: 'executor-compiler', policySha: 'executor-policy', compile: async () => { compiled++; throw new Error('executor JIT must not run for the decision role'); } } } });
  const result = await runtime.run(() => decide(verdict(), 'x'));
  assert.ok(Math.abs(result.confidence - 0.75) < 1e-12);
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].options, ['"accept"', '"review"']);
  assert.equal(requests[0].open_reply, undefined); assert.equal(requests[0].adapters, undefined);
  assert.equal(compiled, 0);
});

test('a named decision actor retains its scorer instead of routing back into the default sidecar', async () => {
  let primary = 0, teacher = 0;
  const sidecar = { decide: async () => { primary++; return scores([0.6, 0.4]); } };
  const teacherDriver = Object.assign(async () => { throw new Error('no teacher generation'); }, {
    decide: async () => { teacher++; return scores([0.05, 0.95]); }
  });
  const runtime = createNatlangRuntime({ calls: false, model: async () => { throw new Error('no executor generation'); },
    decisionModel: sidecar, models: { teacher: { driver: teacherDriver, decisionSamples: 0 } } });
  const safe = escalate(verdict(), { to: 'teacher', floor: 0.8 });
  const result = await runtime.run(() => safe('uncertain'));
  assert.equal(result.escalated, true); assert.equal(result.value, 'review');
  assert.equal(primary, 1); assert.equal(teacher, 1);
  assert.ok(Math.abs(result.confidence - 0.95) < 1e-12);
  const unsupported = createNatlangRuntime({ calls: false, model: async () => ({}), decisionModel: sidecar,
    models: { teacher: async () => ({ text: '"review"', calls: [] }) } });
  assert.equal(await unsupported.run(() => verdict().on({ model: 'teacher' })('x')), 'review');
  await assert.rejects(unsupported.run(() => decide(verdict().on({ model: 'teacher' }), 'x')), /decision-model-required/);
});

test('scorer-only configuration rejects missing scoring and honors zero-token graph budgets', async () => {
  assert.throws(() => decisionModelConfig({ driver: async () => ({}) }), /decision-model-required/);
  const identity = { id: 'classifier', configuration: { checkpoint: 'frozen-cpu-model' } };
  assert.deepEqual(decisionModelConfig({ decide: async () => scores([0.9, 0.1]), identity }).identity, identity);
  const { driver: _driver, ...settings } = decisionModelConfig({ decide: async () => scores([0.9, 0.1]) });
  assert.deepEqual(Object.keys(settings).sort(), ['decisionSamples', 'id']);
  assert.doesNotThrow(() => fingerprint(settings));
  assert.throws(() => decisionModelConfig({ decide: async () => scores([0.9, 0.1]),
    identity: { id: 'invalid', configuration: { weight: Number.NaN } } }), /identity must contain only finite JSON values/);
  let calls = 0;
  const runtime = createNatlangRuntime({ calls: false, model: async () => { throw new Error('no generation'); },
    decisionModel: { decide: async () => { calls++; return scores([0.9, 0.1]); } },
    limits: { maxModelRequests: 1, maxModelTokens: 0 } });
  const fn = verdict();
  await runtime.run(async () => {
    assert.equal(await fn('first'), 'accept');
    await assert.rejects(fn('second'), /budget.*request budget exhausted/s);
  });
  assert.equal(calls, 1);
});

test('durable decision identity is explicit while direct runtime normalization stays anonymous', () => {
  const score = async () => scores([0.9, 0.1]);
  const namedDriver = Object.assign(async function namedClassifier() { throw new Error('no generation'); }, { decide: score });
  for (const model of [{ decide: score }, namedDriver, { id: '', decide: score }, { id: 'undeclared:classifier', decide: score },
    { decide: score, identity: { id: 'classifier' } }]) {
    assert.doesNotThrow(() => decisionModelConfig(model));
    assert.throws(() => decisionModelConfig(model, { requireIdentity: true }), /decision-model-identity-required/);
  }
  assert.equal(decisionModelConfig({ id: 'frozen-classifier-v1', decide: score }, { requireIdentity: true }).id, 'frozen-classifier-v1');
  const identity = { id: 'cpu-classifier', configuration: { checkpoint: 'frozen-checkpoint', endpoint: 'http://example.invalid' } };
  const identified = decisionModelConfig({ identity, decide: score }, { requireIdentity: true });
  assert.deepEqual(identified.identity, identity);
  assert.equal(identified.id, identity.id, 'a declared full identity must not be recorded as an undeclared actor');
});

test('confidence helpers require actual scores and respect the independent model distribution', async () => {
  let generated = 0;
  const executor = async () => { generated++; return { text: 'true', calls: [] }; };
  const missing = createNatlangRuntime({ model: executor, calls: false });
  await assert.rejects(missing.run(() => semanticFilter(['x'], 'matches')), /decision-model-required/);
  await assert.rejects(missing.run(() => semanticPartition(['x'], verdict(), { floor: 0.8 })), /decision-model-required/);
  await assert.rejects(missing.run(() => decide(async () => 'accept')), /decision-model-required/);
  assert.equal(generated, 0);
  const runtime = createNatlangRuntime({ model: executor, calls: false,
    decisionModel: { decide: async request => scores(request.options.includes('true') ? [0.6, 0.4] : [0.6, 0.4]) } });
  assert.deepEqual(await runtime.run(() => semanticFilter(['x'], 'matches', { floor: 0.8 })), []);
  const partition = await runtime.run(() => semanticPartition(['x'], verdict(), { floor: 0.8 }));
  assert.equal(partition.uncertain.length, 1);
  assert.equal(generated, 0);
});

test('refinement checks use the independent real scorer under graph budgets and fall back to holds without a scorer', async () => {
  let scored = 0, generated = 0;
  const runtime = createNatlangRuntime({ model: async () => { generated++; throw new Error('no generated refinement verdict'); },
    decisionModel: { id: 'cpu-refinement', decide: async request => { scored++; assert.deepEqual(request.options, ['true', 'false']); return scores([0.99, 0.01]); } },
    calls: false, limits: { maxModelRequests: 1, maxModelTokens: 0 } });
  assert.equal(await runtime.run(() => refine('hello', 'a greeting')), 'hello');
  assert.equal(scored, 1); assert.equal(generated, 0);
  const fallback = createNatlangRuntime({ model: async () => { generated++; return { calls: [['return_result', { status: 'success', value: true }]] }; }, calls: false });
  assert.equal(await fallback.run(() => refine('hello', 'a greeting')), 'hello');
  assert.equal(generated, 1);
});

test('a sampled refinement label does not overwrite the actual probability with certainty', async () => {
  for (const chosen of [0, 1]) {
    const judge = decisionJudge(async () => ({ ...scores([0.6, 0.4]), chosen }), { id: 'sampled-model' });
    assert.ok(Math.abs(await judge.probability('hello', 'a greeting') - 0.6) < 1e-12);
  }
  const malformed = decisionJudge(async () => ({ ...scores([0.6, 0.4]), chosen: 2 }), { id: 'malformed' });
  await assert.rejects(malformed.probability('x', 'p'), /outside true\/false/);
});

test('opaque native input cannot be silently decoded or dropped when routing to a text-only decision model', async () => {
  let scored = 0;
  const fn = loadVirtualNatlang({ 'native.nl': '---\nargs: { notes: Neuralese<string> }\nreturns: boolean\nreadout: instant\n---\nJudge the notes.\n' }, 'native.nl');
  const runtime = createNatlangRuntime({ model: async () => { throw new Error('no executor generation'); }, calls: false,
    decisionModel: { decide: async () => { scored++; return scores([0.9, 0.1]); } } });
  await assert.rejects(runtime.run(() => fn(neuraleseRef('Neuralese<string>', 'nzs1_' + 'a'.repeat(52)))), /neuralese|Neuralese/);
  assert.equal(scored, 0);
});


test('decide rejects orchestration wrappers before attributing a child decision to a different result', async () => {
  let calls = 0;
  const runtime = createNatlangRuntime({ calls: false, model: async () => { throw new Error('no generation'); },
    decisionModel: { decide: async () => { calls++; return scores([0.9, 0.1]); } } });
  const fn = loadVirtualNatlang({ 'verdict.nl': '---\nargs: { text: string }\nreturns: boolean\nreadout: instant\n---\nJudge text.\n' }, 'verdict.nl');
  await runtime.run(async () => {
    await assert.rejects(decide(async () => { await fn('x'); return 42; }), /actual finite Natlang function/);
    await assert.rejects(decide(async () => !(await fn('x'))), /actual finite Natlang function/);
    await assert.rejects(decide(async () => { await fn('x'); return fn('y'); }), /actual finite Natlang function/);
    assert.equal(calls, 0, 'an unscored wrapper is rejected before child calls execute');
    const partial = fn.partial('bound');
    assert.equal((await decide(partial)).value, true, 'a branded partial keeps exact target identity');
    assert.equal(calls, 1);
  });
});
