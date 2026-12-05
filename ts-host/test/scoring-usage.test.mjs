import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNatlangRuntime, loadVirtualNatlang } from '../dist/index.js';
import { aggregateDecisionUsage, decisionUsage, decisionUsageFields, withDecisionUsage } from '../dist/protocol/decision-usage.js';
import { scoresFromPromptLogprobs, scoresFromBatchResult, scoreAll } from '../dist/model/decision-scoring.js';
import { autoFramedScores, decisionPrompt } from '../dist/native/decision-frame.js';
import { registerLocalEndpoint } from '../dist/model/chat-completion.js';
import { openAICompatibleModelTurn } from '../dist/model/openai-compatible.js';
import { openCallStore } from '../dist/calls/store.js';
import { decisionJudge } from '../dist/native/refinement.js';
import { NativeTraceRecorder } from '../dist/native/trace.js';
import { UsageGateway } from '../dist/evaluation/usage.js';

const row = (id, logprob) => ({ [id]: { logprob } });
const request = { messages: [], options: ['"a"', '"b"'] };
const verdictSource = readout => '---\nargs: { text: string }\nreturns: \'"yes" | "no"\'\nreadout: ' + readout + '\n---\nChoose the answer.\n';

test('physical scoring usage validates every supplied dimension and preserves unknown sums', () => {
  for (const invalid of [-1, 0.5, NaN, Infinity, '1', null]) {
    assert.throws(() => decisionUsageFields({ prompt_tokens: invalid }), /nonnegative safe integer/);
    assert.throws(() => decisionUsageFields({ work: { requests: invalid } }), /nonnegative safe integer/);
    assert.throws(() => decisionUsageFields({ work: { completion_tokens: invalid } }), /nonnegative safe integer/);
  }
  for (const work of [null, [], 3]) assert.throws(() => decisionUsageFields({ work }), /physical scoring usage receipt/);
  assert.deepEqual(aggregateDecisionUsage([]), { prompt_tokens: 0, work: { requests: 0, completion_tokens: 0 } });
  assert.deepEqual(aggregateDecisionUsage([{ prompt_tokens: 5, work: { requests: 2, completion_tokens: 1 } }, { work: { requests: 3 } }]),
    { work: { requests: 5 } });
  assert.deepEqual(withDecisionUsage({ log_probs: [-1, -2], prompt_tokens: 5, work: { requests: 2, completion_tokens: 1 } }, [{}]),
    { log_probs: [-1, -2] });
  assert.deepEqual(decisionUsage({ log_probs: [-1, -2] }), {}, 'a custom scorer is valid without a physical receipt');
  assert.throws(() => aggregateDecisionUsage([{ work: { requests: Number.MAX_SAFE_INTEGER } }, { work: { requests: 1 } }]), /nonnegative safe integer/);
});

test('prompt scoring reports actual option requests and provider output tokens, never the requested maximum', () => {
  const bodies = [
    { prompt_logprobs: [null, row('p', -1), row('a', -0.5)], usage: { prompt_tokens: 3, completion_tokens: 1 } },
    { prompt_logprobs: [null, row('p', -1), row('b', -1)], usage: { prompt_tokens: 4, completion_tokens: 0 } },
  ];
  assert.deepEqual(scoresFromPromptLogprobs(bodies),
    { log_probs: [-0.5, -1], tokens: [1, 1], prompt_tokens: 7, work: { requests: 2, completion_tokens: 1 } });
  delete bodies[1].usage.completion_tokens;
  assert.deepEqual(scoresFromPromptLogprobs(bodies).work, { requests: 2 });
  bodies[1].usage.prompt_tokens = NaN;
  assert.throws(() => scoresFromPromptLogprobs(bodies), /prompt_tokens must be/);
});

test('native and browser score envelopes keep physical work unknown unless explicitly supplied', () => {
  assert.deepEqual(scoresFromBatchResult({ log_probs: [-1, -2], prompt_tokens: 8, completion_tokens: 0 }, request),
    { log_probs: [-1, -2], prompt_tokens: 8 });
  assert.deepEqual(scoresFromBatchResult({ log_probs: [-1, -2], prompt_tokens: 8, work: { requests: 3, completion_tokens: 2 } }, request),
    { log_probs: [-1, -2], prompt_tokens: 8, work: { requests: 3, completion_tokens: 2 } });
  assert.throws(() => scoresFromBatchResult({ log_probs: [-1, -2], work: { requests: -1 } }, request), /work.requests/);
  assert.throws(() => scoresFromBatchResult({ log_probs: [-1, -2], prompt_tokens: -1 }, request), /prompt_tokens/);
});

test('automatic framing keeps all eight actual prompt-scoring requests for a two-option readout', async () => {
  const root = 'http://scoring-work-framing.local';
  const seen = [];
  const close = registerLocalEndpoint(root, async (_url, init) => {
    const body = JSON.parse(init.body), reply = body.messages.at(-1).content;
    seen.push(body);
    return new Response(JSON.stringify({ prompt_logprobs: [null, row('p', -1), row(reply, reply.includes('"a"') ? -0.1 : -2)],
      usage: { prompt_tokens: 3, completion_tokens: 1 } }), { headers: { 'content-type': 'application/json' } });
  });
  try {
    const driver = openAICompatibleModelTurn({ endpoint: root, model: 'fixture' });
    const framed = { ...request, messages: [{ role: 'user', content: decisionPrompt(request.options) }] };
    const scorer = item => autoFramedScores(item, 'auto', items => scoreAll(driver.decide, items));
    const gateway = new UsageGateway({ maxModelCalls: 1, maxRollouts: 1, maxProposals: 0,
      maxOutputTokens: 7, pricing: { inputPerMillion: 1, outputPerMillion: 2 } });
    const scores = await gateway.score(scorer, framed, undefined, 'decision');
    assert.equal(seen.length, 8);
    assert.ok(seen.every(body => body.max_tokens === 1));
    assert.deepEqual(scores.log_probs, [-0.1, -2], 'usage aggregation does not change the selected frame scores');
    assert.equal(scores.prompt_tokens, 24);
    assert.deepEqual(scores.work, { requests: 8, completion_tokens: 8 });
    assert.equal(gateway.ledger.usage.modelCalls, 1);
    assert.equal(gateway.ledger.usage.scoringRequests, 8);
    assert.equal(gateway.ledger.roles.decision.scoringRequests, 8);
    assert.equal(gateway.ledger.usage.outputTokens, 8);
    assert.ok(Math.abs(gateway.ledger.usage.cost - 0.00004) < 1e-12);
    assert.ok(gateway.snapshot().overrun.includes('outputTokens'), 'post-dispatch evidence reports overrun without claiming pre-dispatch enforcement');
  } finally { close(); }
});

async function recorded(model, readout, check) {
  const directory = mkdtempSync(join(tmpdir(), 'natlang-scoring-work-'));
  const calls = openCallStore(directory);
  calls.writeSettings({ minFreeBytes: 0 });
  const traces = [];
  try {
    const runtime = createNatlangRuntime({ model, calls, trace: trace => traces.push(trace) });
    const fn = loadVirtualNatlang({ 'verdict.nl': verdictSource(readout) }, 'verdict.nl');
    await runtime.run(() => fn('example'));
    const record = calls.call(calls.calls()[0].call_id);
    await check(record, traces.flatMap(trace => trace.events));
  } finally { calls.close(); rmSync(directory, { recursive: true, force: true }); }
}

test('reusing a compiled fast prefill records its physical work exactly once after escalation', async () => {
  let scored = 0;
  const driver = Object.assign(async () => { throw new Error('instant readout must not generate'); }, {
    decide: async () => { scored++; return { log_probs: [Math.log(0.6), Math.log(0.4)], prompt_tokens: 12,
      work: { requests: 2, completion_tokens: 1 } }; }
  });
  await recorded({ driver, decisionSamples: 0, compiledDecision: { mode: 'continuation', temperature: 1, fastThreshold: 0.99 } }, 'instant',
    (record, events) => {
      assert.equal(scored, 1);
      assert.equal(record.cost.model_requests, 1);
      assert.deepEqual(record.cost.scoring, { requests: 2, tokens_in: 12, tokens_out: 1 });
      assert.equal(record.cost.tokens_out, 1);
      assert.equal(events.filter(event => event.kind === 'decision_request' && event.phase === 'end').length, 1);
      const summary = events.find(event => event.kind === 'decision_readout' && event.phase === 'scored');
      assert.equal(summary.physical_requests, 2);
    });
});

test('compiled probing and every reasoning conditioning are retained in request and call-store totals', async () => {
  let scored = 0, generated = 0;
  const driver = Object.assign(async () => { generated++; return { text: '"yes"', reasoning: 'Review the evidence.',
    prompt_tokens: 4, completion_tokens: 5 }; }, {
    decide: async item => { scored++; return { log_probs: item.reasoning ? [-0.01, -5] : [Math.log(0.6), Math.log(0.4)],
      prompt_tokens: 10, work: { requests: 2, completion_tokens: 1 } }; }
  });
  await recorded({ driver, decisionSamples: 2, temperature: 0.7,
    compiledDecision: { mode: 'label', temperature: 1, fastThreshold: 0.99 } }, 'decision', (record, events) => {
    assert.equal(scored, 3); assert.equal(generated, 2);
    assert.equal(record.cost.model_requests, 5);
    assert.deepEqual(record.cost.scoring, { requests: 6, tokens_in: 30, tokens_out: 3 });
    assert.equal(record.cost.tokens_out, 13);
    const summary = events.find(event => event.kind === 'decision_readout' && event.phase === 'scored');
    assert.equal(summary.prompt_tokens, 30); assert.equal(summary.physical_requests, 6);
    assert.equal(summary.completion_tokens, 3);
  });
});

test('symmetric scoring preserves unknown prompt and output totals instead of reusing the forward receipt', async () => {
  let scored = 0;
  const driver = Object.assign(async () => { throw new Error('fast path must not generate'); }, {
    decide: async () => ++scored === 1
      ? { log_probs: [Math.log(0.9), Math.log(0.1)], prompt_tokens: 10, work: { requests: 1, completion_tokens: 0 } }
      : { log_probs: [Math.log(0.1), Math.log(0.9)], work: { requests: 1 } }
  });
  await recorded({ driver, decisionSamples: 0,
    compiledDecision: { mode: 'label', temperature: 1, fastThreshold: 0.8, orderSymmetric: true } }, 'instant', (record, events) => {
    assert.equal(scored, 2);
    assert.equal(record.cost.model_requests, 2);
    assert.deepEqual(record.cost.scoring, { requests: 2, tokens_in: null, tokens_out: null });
    const summary = events.find(event => event.kind === 'decision_readout' && event.phase === 'scored');
    assert.equal(summary.prompt_tokens, null); assert.equal(summary.completion_tokens, null);
  });
});

test('refinement scoring records its own real work without fabricating a zero output count', async () => {
  const trace = new NativeTraceRecorder({});
  const judge = decisionJudge(async () => ({ log_probs: [-0.1, -3], prompt_tokens: 9,
    work: { requests: 2, completion_tokens: 1 } }), { id: 'refinement-model' });
  assert.ok(await judge.probability('hello', 'a greeting', undefined, { invocationId: 'judge', callId: 'parent', trace }) > 0.9);
  const event = trace.events.find(event => event.kind === 'decision_request');
  assert.equal(event.phase, 'end'); assert.equal(event.call_id, 'judge');
  assert.equal(event.prompt_tokens, 9); assert.equal(event.physical_requests, 2); assert.equal(event.completion_tokens, 1);
});

test('unknown or failed scoring work never becomes a measured zero in the evaluation ledger', async () => {
  const limits = { maxModelCalls: 3, maxRollouts: 1, maxProposals: 0 };
  const gateway = new UsageGateway(limits);
  await gateway.score(async () => ({ log_probs: [-1, -2], prompt_tokens: 5 }), request, undefined, 'decision');
  assert.equal(gateway.ledger.usage.modelCalls, 1);
  assert.equal(gateway.ledger.usage.scoringRequests, null);
  assert.equal(gateway.ledger.usage.outputTokens, null);
  const failed = new UsageGateway(limits);
  await assert.rejects(failed.score(async () => { throw new Error('decision-score-failed: partially dispatched'); }, request), /partially dispatched/);
  assert.equal(failed.ledger.usage.modelCalls, 1);
  assert.equal(failed.ledger.usage.scoringRequests, null);
  const declined = new UsageGateway(limits);
  await assert.rejects(declined.score(async () => { throw new Error('decision-unsupported: no work'); }, request), /no work/);
  assert.equal(declined.ledger.usage.modelCalls, 0);
  assert.equal(declined.ledger.usage.scoringRequests, 0);
});
