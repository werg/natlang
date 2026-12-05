import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { systemOneDecisionScorer } from '../dist/model/system-one.js';
import { requestLimit } from '../dist/model/chat-completion.js';
import { createScheduler } from '../dist/model/scheduler.js';
import { softmax } from '../dist/native/decision.js';

const request = (extra = {}) => ({ messages: [{ role: 'user', content: 'Is this permitted?' }], options: ['true', 'false'], ...extra });
const response = (probabilities = { option_000: 0.75, option_001: 0.25 }, extra = {}) => ({
  model: 'decision',
  answers: { return_value: { type: 'choice', choice: Object.keys(probabilities).reduce((a, b) => probabilities[a] >= probabilities[b] ? a : b),
    probabilities, confidence: 0.01 } },
  usage: { input_tokens: 37, output_tokens: 0 }, ...extra
});
const json = (res, body, status = 200, headers = {}) => {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
};
async function mock(handler) {
  const seen = [];
  let active = 0, peak = 0;
  const server = createServer((req, res) => {
    active++; peak = Math.max(peak, active);
    res.on('close', () => { active--; });
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const entry = { path: req.url, method: req.method, headers: req.headers, body };
      seen.push(entry);
      Promise.resolve(handler({ req, res, body, count: seen.length })).catch(error => json(res, { error: String(error) }, 500));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { root: `http://127.0.0.1:${server.address().port}`, seen, get peak() { return peak; },
    close: () => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }) };
}

test('System One preserves complete typed alternatives, conversation structure, order, auth and actual input usage', async () => {
  const probabilities = { option_004: 0.65, option_002: 0.1, option_000: 0, option_003: 0.2, option_001: 0.05 };
  const server = await mock(({ res }) => json(res, response(probabilities)));
  try {
    const scorer = systemOneDecisionScorer({ endpoint: server.root + '/v1/', model: 'cpu-decider', apiKey: 'secret',
      headers: { 'x-trace': 'readout' } });
    const messages = [
      { role: 'system', content: 'Read the complete record and select its allowed return value.' },
      { role: 'user', content: [{ type: 'text', text: 'Record: café and 雪' }] },
      { role: 'assistant', content: null, tool_calls: [{ id: 'tool-1', type: 'function', function: { name: 'lookup', arguments: '{"id":7}' } }] },
      { role: 'tool', tool_call_id: 'tool-1', content: '{"found":true}' }
    ];
    const options = ['true', 'false', 'null', '"option_000"', '{"approved":true,"reason":"雪","nested":{"count":2}}'];
    const scores = await scorer(request({ messages, options, invocation_id: 'host-only', invocation_role: 'child', cache_messages: 1 }));
    assert.deepEqual(scores.log_probs, [-Number.MAX_VALUE, Math.log(0.05), Math.log(0.1), Math.log(0.2), Math.log(0.65)]);
    const recovered = softmax(scores.log_probs);
    assert.equal(recovered[0], 0, 'a zero probability does not acquire fabricated epsilon mass');
    recovered.forEach((value, index) => assert.ok(Math.abs(value - [0, 0.05, 0.1, 0.2, 0.65][index]) < 1e-14));
    assert.deepEqual(scores, { log_probs: scores.log_probs, prompt_tokens: 37, work: { requests: 1, completion_tokens: 0 } }, 'no token counts, sampled choice or confidence are invented');
    const sent = server.seen[0];
    assert.equal(sent.path, '/v1/systemone'); assert.equal(sent.method, 'POST');
    assert.equal(sent.headers.authorization, 'Bearer secret'); assert.equal(sent.headers['x-trace'], 'readout');
    assert.equal(sent.body.model, 'cpu-decider');
    assert.deepEqual(sent.body.state, { messages });
    assert.deepEqual(sent.body.questions.return_value.criteria, Object.fromEntries(options.map((option, i) => [`option_${String(i).padStart(3, '0')}`, option])));
    assert.equal(sent.body.questions.return_value.type, 'choice');
    assert.deepEqual(Object.keys(sent.body).sort(), ['model', 'questions', 'state'], 'no sampling or host-only metadata reaches the service');
  } finally { await server.close(); }
});

test('unsupported state, modalities and scoring semantics fail before any HTTP request', async () => {
  const server = await mock(({ res }) => json(res, response()));
  const unsupported = [
    { open_reply: true }, { reasoning: '' }, { reasoning: 'because' }, { reasoning_ids: [1] },
    { adapters: [{ id: 'other-model', scale: 1 }] }, { native_state_modes: {} }, { native_recording: true },
    { split_tokenization: true }, { x_natlang_privileged_context: { answer: true } },
    { messages: [{ role: 'user', content: [{ type: 'native_state', id: 'opaque' }] }] },
    { messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,abc' } }] }] },
    { messages: [{ role: 'user', content: [{ type: 'input_audio', input_audio: { data: 'abc', format: 'wav' } }] }] },
    { messages: [{ role: 'user', content: [{ type: 'unknown_content', value: 'do not flatten' }] }] },
    { messages: [{ role: 'user', content: '\uE002nzs1_' + 'a'.repeat(52) + '\uE003' }] },
    { messages: [{ role: 'user', content: '\uE004nzi1_' + 'a'.repeat(52) + '\uE005' }] },
    { messages: [{ role: 'assistant', content: '', tool_calls: [{ function: { arguments: '\uE000nzt1_' + 'a'.repeat(52) + '\uE001' } }] }] },
    { messages: [{ role: 'user', content: '', opaque: { $nativeTensor: { id: 'opaque' } } }] }
  ];
  try {
    const scorer = systemOneDecisionScorer({ endpoint: server.root, model: 'decision' });
    for (const extra of unsupported) await assert.rejects(scorer(request(extra)), /systemone-decision-unsupported/);
    await assert.rejects(scorer(request({ options: [] })), /at least one string option/);
    await assert.rejects(scorer(request({ options: ['true', 1] })), /at least one string option/);
    await assert.rejects(scorer(request({ messages: [{}] })), /every message needs a role/);
    assert.equal(server.seen.length, 0);
  } finally { await server.close(); }
});

test('malformed or incomplete distributions and impossible usage fail instead of being normalized or guessed', async () => {
  const malformed = [
    {}, { answers: {} }, { answers: { return_value: { type: 'noul', noul: 0.7 } } },
    { answers: { wrong_question: { type: 'choice' } } },
    response({ option_000: 1 }), response({ option_000: 0.5, unknown: 0.5 }),
    response({ option_000: 0.4, option_001: 0.4, option_002: 0.2 }),
    response({ option_000: -0.1, option_001: 1.1 }),
    response({ option_000: '0.75', option_001: 0.25 }),
    response({ option_000: null, option_001: 1 }),
    response({ option_000: 0, option_001: 0 }),
    response({ option_000: 0.2, option_001: 0.3 }),
    response(undefined, { answers: { return_value: { type: 'choice', choice: 'missing', probabilities: { option_000: 0.75, option_001: 0.25 } } } }),
    response(undefined, { answers: { return_value: { type: 'choice', choice: 'option_001', probabilities: { option_000: 0.75, option_001: 0.25 } } } }),
    response(undefined, { usage: { input_tokens: -1, output_tokens: 0 } }),
    response(undefined, { usage: { input_tokens: 1.5, output_tokens: 0 } }),
    response(undefined, { usage: { input_tokens: 37, output_tokens: 1 } })
  ];
  const server = await mock(({ res, count }) => json(res, malformed[count - 1]));
  try {
    const scorer = systemOneDecisionScorer({ endpoint: server.root, model: 'decision' });
    for (const _ of malformed) await assert.rejects(scorer(request()), /systemone-decision-invalid/);
    assert.equal(server.seen.length, malformed.length);
  } finally { await server.close(); }
});

test('missing usage stays unknown, and floating-point normalization noise preserves reported scores', async () => {
  const probabilities = { option_000: 0.7500000001, option_001: 0.25 };
  const server = await mock(({ res }) => { const body = response(probabilities); delete body.usage; json(res, body); });
  try {
    const scores = await systemOneDecisionScorer({ endpoint: server.root, model: 'decision' })(request());
    assert.deepEqual(scores, { log_probs: [Math.log(probabilities.option_000), Math.log(0.25)], work: { requests: 1, completion_tokens: 0 } });
  } finally { await server.close(); }
});

test('missing System One support fails closed; HTTP status, retry metadata and limits survive provider failures', async () => {
  const statuses = [404, 405, 501, 429, 200];
  const server = await mock(({ res, count }) => {
    const status = statuses[count - 1];
    if (status === 200) return json(res, response());
    json(res, { error: { code: 'decision-unavailable', provider_retryable: status === 429, retry_after_ms: 1500 } }, status,
      { 'retry-after': '2' });
  });
  try {
    const scorer = systemOneDecisionScorer({ endpoint: server.root, model: 'decision', concurrency: 1 });
    for (const status of statuses.slice(0, 3)) {
      await assert.rejects(scorer(request()), error => error.status === status && /decision-model-required:.*\/v1\/systemone/.test(error.message));
    }
    await assert.rejects(scorer(request()), error => error.status === 429 && error.providerCode === 'decision-unavailable' &&
      error.providerRetryable === true && error.retry_after_ms === 1500 && error.headers.get('retry-after') === '2');
    assert.equal((await scorer(request())).prompt_tokens, 37, 'failure releases the concurrency slot');
    assert.equal(server.seen.length, statuses.length, 'no chat or alternate score endpoint fallback is attempted');
    assert.ok(server.seen.every(entry => entry.path === '/v1/systemone'));
  } finally { await server.close(); }
});

test('scoreMany keeps item order and failures independent under the shared scheduler', async () => {
  const firstReceived = Promise.withResolvers(), releaseFirst = Promise.withResolvers();
  const server = await mock(async ({ res, count }) => {
    if (count === 1) { firstReceived.resolve(); await releaseFirst.promise; }
    if (count === 2) json(res, { error: 'second failed' }, 400);
    else json(res, response(count === 3 ? { option_000: 0.1, option_001: 0.9 } : undefined));
  });
  const scheduler = createScheduler({ mode: 'serial', maxConcurrent: 1 });
  try {
    const scorer = systemOneDecisionScorer({ endpoint: server.root, model: 'decision', concurrency: scheduler });
    const pending = scorer.scoreMany([request(), request(), request()]);
    await firstReceived.promise;
    assert.equal(scheduler.queued, 2);
    releaseFirst.resolve();
    const results = await pending;
    assert.deepEqual(results.map(item => item.status), ['fulfilled', 'rejected', 'fulfilled']);
    assert.equal(results[0].value.log_probs[0], Math.log(0.75));
    assert.equal(results[1].reason.status, 400);
    assert.equal(results[2].value.log_probs[0], Math.log(0.1));
    assert.equal(server.peak, 1);
  } finally { releaseFirst.resolve(); scheduler.close(); await server.close(); }
});

test('aborted queued requests leave a shared limit, and later requests can proceed', async () => {
  const firstReceived = Promise.withResolvers(), releaseFirst = Promise.withResolvers();
  const server = await mock(async ({ res, count }) => {
    if (count === 1) { firstReceived.resolve(); await releaseFirst.promise; }
    json(res, response());
  });
  try {
    const limit = requestLimit(1);
    const scorer = systemOneDecisionScorer({ endpoint: server.root, model: 'decision', concurrency: limit });
    const first = scorer(request());
    await firstReceived.promise;
    const controller = new AbortController();
    const waiting = scorer(request(), controller.signal);
    controller.abort(new Error('stop waiting for decision'));
    await assert.rejects(waiting, /stop waiting for decision/);
    assert.equal(server.seen.length, 1);
    releaseFirst.resolve();
    await first;
    assert.equal((await scorer(request())).prompt_tokens, 37);
    await assert.rejects(scorer(request(), AbortSignal.abort()), /aborted/);
    assert.equal(server.seen.length, 2);
  } finally { releaseFirst.resolve(); await server.close(); }
});

test('aborting an in-flight decision cancels the HTTP request', async () => {
  const received = Promise.withResolvers();
  const server = await mock(() => received.resolve());
  try {
    const controller = new AbortController();
    const pending = systemOneDecisionScorer({ endpoint: server.root, model: 'decision' })(request(), controller.signal);
    await received.promise;
    controller.abort(new Error('cancel decision'));
    await assert.rejects(pending, /cancel decision/);
  } finally { await server.close(); }
});

test('all offered options reach the service and its model-specific option limit remains an error', async () => {
  const server = await mock(({ res, body }) => {
    assert.equal(Object.keys(body.questions.return_value.criteria).length, 256);
    json(res, { error: { message: 'this decision model accepts at most 255 options' } }, 400);
  });
  try {
    await assert.rejects(systemOneDecisionScorer({ endpoint: server.root, model: 'decision' })(request({
      options: Array.from({ length: 256 }, (_, i) => JSON.stringify({ code: i }))
    })), /at most 255 options/);
    assert.equal(server.seen.length, 1);
  } finally { await server.close(); }
});

test('a configured endpoint and model are required', () => {
  assert.throws(() => systemOneDecisionScorer({ endpoint: '', model: 'decision' }), /endpoint and ID are required/);
  assert.throws(() => systemOneDecisionScorer({ endpoint: 'http:\/\/localhost', model: '' }), /endpoint and ID are required/);
});
