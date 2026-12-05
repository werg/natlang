import assert from 'node:assert/strict';
import test from 'node:test';
import { scoresFromPromptLogprobs, scoresFromBatchResult } from '../dist/model/decision-scoring.js';
import { registerLocalEndpoint } from '../dist/model/chat-completion.js';
import { openAICompatibleModelTurn } from '../dist/model/openai-compatible.js';
import { UsageGateway } from '../dist/evaluation/usage.js';

const row = (id, logprob) => ({ [id]: { logprob } });
const item = { messages: [{ role: 'user', content: 'choose' }], options: ['"a"', '"b"'] };
const failed = /^Error: decision-score-failed:/;
const response = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const gateway = () => new UsageGateway({ maxModelCalls: 4, maxRollouts: 1, maxProposals: 1 });
let sequence = 0;
function endpoint(handler) {
  const root = 'http://score-evidence-' + ++sequence + '.local';
  const seen = [];
  const close = registerLocalEndpoint(root, async (url, init) => {
    const call = { path: new URL(url).pathname, body: JSON.parse(init.body) };
    seen.push(call);
    return handler(call, seen.length);
  });
  return { root, seen, close };
}
function assertUnknownReadout(usage) {
  assert.equal(usage.ledger.usage.modelCalls, 1);
  assert.equal(usage.ledger.roles.decision.modelCalls, 1);
  assert.equal(usage.ledger.unknownRequests, 1);
  assert.equal(usage.ledger.usage.inputTokens, null);
  assert.equal(usage.ledger.usage.outputTokens, null);
  assert.equal(usage.ledger.usage.scoringRequests, null);
}

test('prompt scores reject absent, partial, ambiguous and nonfinite token evidence', () => {
  const invalid = [
    undefined, null, {}, { prompt_logprobs: [] }, { prompt_logprobs: [null] },
    { prompt_logprobs: [undefined, row('a', -1)] },
    { prompt_logprobs: [null, row('a', -1), null] },
    { prompt_logprobs: [null, {}] }, { prompt_logprobs: [null, []] },
    { prompt_logprobs: [null, { a: {} }] }, { prompt_logprobs: [null, { a: null }] },
    { prompt_logprobs: [null, { a: { logprob: '-1' } }] },
    { prompt_logprobs: [null, { a: { logprob: -1 }, b: { logprob: -2 } }] },
    ...[NaN, Infinity, -Infinity].map(value => ({ prompt_logprobs: [null, row('a', value)] })),
    { prompt_logprobs: [null, row('a', -Number.MAX_VALUE), row('b', -Number.MAX_VALUE)] },
  ];
  for (const body of invalid) assert.throws(() => scoresFromPromptLogprobs([body]), failed);
  assert.throws(() => scoresFromPromptLogprobs([]), failed);
  const same = { prompt_logprobs: [null, row('prompt', -1), row('answer', -0.5)] };
  assert.throws(() => scoresFromPromptLogprobs([same, same]), /identical complete token sequences/);
});

test('causal first-token null and a real open-reply prefix retain their scored evidence', () => {
  const singleton = scoresFromPromptLogprobs([{ prompt_logprobs: [null, row('a', -1), row('b', -2)], usage: { prompt_tokens: 3 } }]);
  assert.deepEqual(singleton, { log_probs: [-3], tokens: [2], prompt_tokens: 3, work: { requests: 1 } });
  const prefix = scoresFromPromptLogprobs([
    { prompt_logprobs: [null, row('prefix', -3), row('a', -1)] },
    { prompt_logprobs: [null, row('prefix', -4), row('a', -2), row('b', -0.5)] },
  ]);
  assert.deepEqual(prefix, { log_probs: [0, -0.5], tokens: [0, 1], work: { requests: 2 } });
});

test('the shared native and browser batch decoder requires one finite score per option', () => {
  for (const body of [undefined, null, {}, { log_probs: [] }, { log_probs: [-1] },
    { log_probs: [-1, null] }, { log_probs: [-1, '0'] }, { log_probs: [-1, NaN] },
    { log_probs: [-1, Infinity] }, { log_probs: [-1, -Infinity] }, { log_probs: Array(2) }])
    assert.throws(() => scoresFromBatchResult(body, item), failed);
  assert.deepEqual(scoresFromBatchResult({ log_probs: [-Number.MAX_VALUE, 0] }, item).log_probs, [-Number.MAX_VALUE, 0]);
  assert.throws(() => scoresFromBatchResult({ error: 'decision-score-failed: second option failed' }, item), /second option failed/);
  assert.throws(() => scoresFromBatchResult({ error: 'decision-unsupported: declined before inference' }, item), /^Error: decision-unsupported:/);
});

test('dispatched prompt-scoring HTTP failures preserve provider identity and unknown usage', async () => {
  const server = endpoint(() => response({ error: { code: 'scorer_busy', provider_retryable: true, retry_after_ms: 20,
    message: 'decision-score-failed: temporary scoring failure' } }, 400));
  try {
    const driver = openAICompatibleModelTurn({ endpoint: server.root, model: 'fixture' });
    const usage = gateway();
    await assert.rejects(usage.score(driver.decide, item, undefined, 'decision'), error =>
      error.status === 400 && error.providerCode === 'scorer_busy' && error.providerRetryable === true &&
      error.retry_after_ms === 20 && error.message.startsWith('model HTTP 400:'));
    assert.equal(server.seen.length, item.options.length);
    assert.ok(server.seen.every(call => call.path === '/v1/chat/completions' && call.body.max_tokens === 1));
    assertUnknownReadout(usage);
  } finally { server.close(); }
});

test('malformed returned prompt scores remain a billed unknown readout without fabricated confidence', async () => {
  const server = endpoint(() => response({ prompt_logprobs: [null] }));
  try {
    const driver = openAICompatibleModelTurn({ endpoint: server.root, model: 'fixture' });
    const usage = gateway();
    await assert.rejects(usage.score(driver.decide, item, undefined, 'decision'), failed);
    assert.equal(server.seen.length, item.options.length);
    assertUnknownReadout(usage);
  } finally { server.close(); }
});

test('native score endpoint operational errors never dispatch fallback or disable the endpoint', async () => {
  for (const status of [400, 401, 403, 408, 422, 429, 500, 404, 405, 501]) {
    const server = endpoint((_call, count) => count === 1
      ? response({ error: { code: 'scorer_busy', message: 'decision-score-failed: option inference failed', provider_retryable: true } }, status)
      : response({ results: [{ log_probs: [-0.5, -2], prompt_tokens: 8 }] }));
    try {
      const driver = openAICompatibleModelTurn({ endpoint: server.root, model: 'fixture', scoreEndpoint: 'discover', scoreAll: true });
      const usage = gateway();
      await assert.rejects(usage.score(driver.decide, item, undefined, 'decision'), error =>
        error.status === status && error.providerCode === 'scorer_busy' && error.providerRetryable === true);
      assertUnknownReadout(usage);
      const scores = await usage.score(driver.decide, item, undefined, 'decision');
      assert.deepEqual(scores.log_probs, [-0.5, -2]);
      assert.deepEqual(server.seen.map(call => call.path), ['/v1/natlang/score', '/v1/natlang/score']);
      assert.equal(usage.ledger.usage.modelCalls, 2);
      assert.equal(usage.ledger.unknownRequests, 1);
    } finally { server.close(); }
  }
});

test('ordinary client errors do not establish that a guessed scoring endpoint is absent', async () => {
  for (const status of [400, 401, 403, 422]) {
    const server = endpoint(() => response({ error: 'request rejected' }, status));
    try {
      const driver = openAICompatibleModelTurn({ endpoint: server.root, model: 'fixture', scoreEndpoint: 'discover', scoreAll: true });
      await assert.rejects(driver.decide(item), error => error.status === status);
      assert.deepEqual(server.seen.map(call => call.path), ['/v1/natlang/score']);
    } finally { server.close(); }
  }
});

test('successful native envelopes with invalid evidence and native partial failures never fall back', async () => {
  const bodies = [{}, { results: [] }, { results: [null] }, { results: [{ log_probs: [-1] }] },
    { results: [{ log_probs: [-1, null] }] }, { error: 'decision-score-failed: incomplete batch' },
    { results: [{ error: 'decision-score-failed: partial inference', prompt_tokens: 12, completion_tokens: 0,
      model_requests: 1, attempted_requests: 2, usage_complete: false }] }];
  for (const body of bodies) {
    const server = endpoint(() => response(body));
    try {
      const driver = openAICompatibleModelTurn({ endpoint: server.root, model: 'fixture', scoreEndpoint: 'discover', scoreAll: true });
      const usage = gateway();
      await assert.rejects(usage.score(driver.decide, item, undefined, 'decision'), failed);
      assert.deepEqual(server.seen.map(call => call.path), ['/v1/natlang/score']);
      assertUnknownReadout(usage);
    } finally { server.close(); }
  }
});

test('only an absent native endpoint permits real prompt-logprob fallback', async () => {
  for (const status of [404, 405, 501]) {
    const server = endpoint(call => call.path === '/v1/natlang/score'
      ? response({ error: 'unknown route' }, status)
      : response({ prompt_logprobs: [null, row('prefix', -1), row(call.body.messages.at(-1).content, -0.5)] }));
    try {
      const driver = openAICompatibleModelTurn({ endpoint: server.root, model: 'fixture', scoreEndpoint: 'discover', scoreAll: true });
      assert.deepEqual((await driver.decide(item)).log_probs, [-0.5, -0.5]);
      assert.deepEqual((await driver.decide(item)).log_probs, [-0.5, -0.5]);
      assert.deepEqual(server.seen.map(call => call.path),
        ['/v1/natlang/score', '/v1/chat/completions', '/v1/chat/completions', '/v1/chat/completions', '/v1/chat/completions']);
    } finally { server.close(); }
  }
});
