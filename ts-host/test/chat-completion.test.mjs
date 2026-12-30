import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { assembleChatCompletion, chatCompletionModelTurn, httpChatTransport, openAIEndpointRoot, SECOND_THINK_CLOSE, thoughtsFromContent } from '../dist/model/chat-completion.js';

test('HTTP endpoints accept server roots and API bases without duplicating v1', async () => {
  const paths = [];
  const instance = createServer((incoming, response) => {
    paths.push(incoming.url);
    incoming.resume();
    incoming.on('end', () => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: 'ready' } }] }));
    });
  });
  await new Promise(resolve => instance.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${instance.address().port}`;
  try {
    for (const suffix of ['', '/', '/v1', '/v1/', '/v1/chat/completions', '/v1/chat/completions/', '/zen/v1/', '/zen/v1/chat/completions']) {
      const turn = await chatCompletionModelTurn(httpChatTransport({ endpoint: origin + suffix, model: 'm', stream: false }))(request());
      assert.equal(turn.text, 'ready');
    }
    assert.deepEqual(paths, [
      '/v1/chat/completions', '/v1/chat/completions', '/v1/chat/completions', '/v1/chat/completions',
      '/v1/chat/completions', '/v1/chat/completions', '/zen/v1/chat/completions', '/zen/v1/chat/completions',
    ]);
    assert.equal(openAIEndpointRoot(origin + '/zen/v1///'), origin + '/zen');
    assert.equal(openAIEndpointRoot(origin + '/zen/v1/chat/completions///'), origin + '/zen');
  } finally { await new Promise(resolve => instance.close(resolve)); }
});

test('HTTP provider failures retain stable retry metadata without parsing message text downstream', async () => {
  const instance = createServer((_incoming, response) => {
    response.writeHead(503, { 'content-type': 'application/json', 'retry-after': '3' });
    response.end(JSON.stringify({ error: { code: 'provider_retry', provider_retryable: false, retry_after_ms: 4500 } }));
  });
  await new Promise(resolve => instance.listen(0, '127.0.0.1', resolve));
  try {
    await assert.rejects(chatCompletionModelTurn(httpChatTransport({ endpoint: `http://127.0.0.1:${instance.address().port}`,
      model: 'm', stream: false }))(request()), error => {
      assert.equal(error.status, 503); assert.equal(error.providerCode, 'provider_retry');
      assert.equal(error.providerRetryable, false); assert.equal(error.retry_after_ms, 4500);
      assert.equal(error.headers.get('retry-after'), '3'); return true;
    });
  } finally { await new Promise(resolve => instance.close(resolve)); }
});

test('a reply that is only the arguments of one offered tool, as JSON, is that call; prose and ambiguous JSON stay text', async () => {
  const tools = [
    { type: 'function', function: { name: 'eval', parameters: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] } } },
    { type: 'function', function: { name: 'return_result', parameters: { type: 'object', properties: { status: { type: 'string' },
      value: {}, reason: { type: 'string' } }, required: ['status'] } } }];
  const replies = ['\n\n{\n  "status": "success",\n  "value": { "verdict": "unknown" }\n}', '```json\n{"code": "1 + 1"}\n```',
    'The answer is {"status": "success"}.', '{"verdict": "unknown"}'];
  const model = await server((body, count) => ({ choices: [{ finish_reason: 'stop', message: { content: replies[count - 1] } }] }));
  try {
    const drive = chatCompletionModelTurn(httpChatTransport({ endpoint: model.endpoint, model: 'm' }));
    assert.deepEqual((await drive(request(tools))).calls, [['return_result', { status: 'success', value: { verdict: 'unknown' } }]]);
    assert.deepEqual((await drive(request(tools))).calls, [['eval', { code: '1 + 1' }]], 'a fenced object counts too');
    assert.deepEqual((await drive(request(tools))).calls, [], 'prose around the object is a reply');
    assert.deepEqual((await drive(request(tools))).calls, [], 'an object that is no tool\'s arguments is a reply');
  } finally { await model.close(); }
});

const request = (tools = [{ type: 'function', function: { name: 'eval', parameters: { type: 'object',
  properties: { code: { type: 'string', 'x-natlang': 'private' } } } } }]) =>
  ({ messages: [{ role: 'user', content: 'Write seven.' }], tools, seed: 3, max_tokens: null });

/** A local chat-completions server; `reply(body)` returns chunks to stream, or a whole body. */
async function server(reply) {
  const bodies = [];
  const instance = createServer((incoming, response) => {
    let text = '';
    incoming.setEncoding('utf8'); incoming.on('data', part => { text += part; });
    incoming.on('end', () => {
      const body = JSON.parse(text); bodies.push(body);
      const answer = reply(body, bodies.length);
      if (!Array.isArray(answer)) { response.writeHead(200, { 'content-type': 'application/json' }); response.end(JSON.stringify(answer)); return; }
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      // Chunks split across writes, as a real stream may deliver them.
      const wire = answer.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n';
      response.write(wire.slice(0, 17)); setTimeout(() => response.end(wire.slice(17)), 5);
    });
  });
  await new Promise(resolve => instance.listen(0, '127.0.0.1', resolve));
  return { endpoint: `http://127.0.0.1:${instance.address().port}`, bodies, close: () => new Promise(resolve => instance.close(resolve)) };
}

const delta = (value, finish = null, extra = {}) => ({ id: 'c1', model: 'm', created: 1, choices: [{ index: 0, delta: value, finish_reason: finish }], ...extra });

test('streamed deltas assemble into the response a non-streaming request returns', async () => {
  async function* chunks() {
    yield delta({ role: 'assistant', reasoning_content: 'Seven ' });
    yield delta({ reasoning_content: 'is easy.' });
    yield delta({ tool_calls: [{ index: 0, id: 'call_a', type: 'function', function: { name: 'eval', arguments: '{"co' } }] });
    yield delta({ tool_calls: [{ index: 0, function: { arguments: 'de":"return 7"}' } }] });
    yield delta({ tool_calls: [{ index: 1, id: 'call_b', type: 'function', function: { name: 'read_page', arguments: '{}' } }] });
    yield delta({}, 'tool_calls');
    yield { id: 'c1', choices: [], usage: { prompt_tokens: 12, completion_tokens: 5 }, timings: { cache_n: 4 } };
  }
  const body = await assembleChatCompletion(chunks());
  assert.deepEqual(body.choices[0], { index: 0, finish_reason: 'tool_calls', message: { role: 'assistant', content: null,
    reasoning_content: 'Seven is easy.', tool_calls: [
      { id: 'call_a', type: 'function', function: { name: 'eval', arguments: '{"code":"return 7"}' } },
      { id: 'call_b', type: 'function', function: { name: 'read_page', arguments: '{}' } }] } });
  assert.deepEqual(body.usage, { prompt_tokens: 12, completion_tokens: 5 });
  assert.equal(body.id, 'c1');
});

test('x_natlang_omit_seed keeps the seed and itself off the wire', async () => {
  const model = await server(() => [
    delta({ tool_calls: [{ index: 0, id: 'x', type: 'function', function: { name: 'eval', arguments: '{"code":"return 7"}' } }] }, 'tool_calls')]);
  try {
    await chatCompletionModelTurn(httpChatTransport({ endpoint: model.endpoint, model: 'm' }),
      { request: { top_p: 0.95, x_natlang_omit_seed: true } })(request());
    const sent = model.bodies[0];
    assert.equal('seed' in sent, false); assert.equal('x_natlang_omit_seed' in sent, false); assert.equal(sent.top_p, 0.95);
  } finally { await model.close(); }
});

test('x_natlang_host_call_fields go on the calls the runtime wrote, not on sampled ones, and stay off the wire', async () => {
  const model = await server(() => [
    delta({ tool_calls: [{ index: 0, id: 'x', type: 'function', function: { name: 'eval', arguments: '{"code":"return 7"}' } }] }, 'tool_calls')]);
  const fields = { extra_content: { google: { thought_signature: 'skip_thought_signature_validator' } } };
  const call = id => ({ id, type: 'function', function: { name: 'eval', arguments: '{}' } });
  const sampled = { id: 's1', type: 'function', function: { name: 'eval', arguments: '{}' }, extra_content: { google: { thought_signature: 'real' } } };
  try {
    await chatCompletionModelTurn(httpChatTransport({ endpoint: model.endpoint, model: 'm' }),
      { request: { x_natlang_host_call_fields: fields } })({ ...request(), messages: [{ role: 'user', content: 'go' },
        { role: 'assistant', content: '', natlang_host_generated: true, tool_calls: [call('scope_0')] },
        { role: 'tool', tool_call_id: 'scope_0', content: '{}' },
        { role: 'assistant', content: '', tool_calls: [sampled] }, { role: 'tool', tool_call_id: 's1', content: '{}' }] });
    const sent = model.bodies[0];
    assert.deepEqual(sent.messages[1].tool_calls[0].extra_content, fields.extra_content);
    assert.equal(sent.messages[3].tool_calls[0].extra_content.google.thought_signature, 'real');
    assert.equal('x_natlang_host_call_fields' in sent, false); assert.equal('natlang_host_generated' in sent.messages[1], false);
  } finally { await model.close(); }
});

test('x_natlang_include_thoughts asks for Gemini thought summaries and moves the reply text <think> block to the reasoning', async () => {
  const model = await server(() => [delta({ role: 'assistant', content: '<think>\n**Plan**\nmultiply\n</think>\n\n' }),
    delta({ tool_calls: [{ index: 0, id: 'x', type: 'function', function: { name: 'eval', arguments: '{"code":"return 391"}' } }] }, 'tool_calls')]);
  try {
    const turn = await chatCompletionModelTurn(httpChatTransport({ endpoint: model.endpoint, model: 'm' }),
      { request: { x_natlang_include_thoughts: true } })(request());
    assert.equal(turn.reasoning, '**Plan**\nmultiply'); assert.equal(turn.text, '');
    assert.deepEqual(turn.calls, [['eval', { code: 'return 391' }]]);
    const sent = model.bodies[0];
    assert.deepEqual(sent.extra_body, { google: { thinking_config: { include_thoughts: true } } });
    assert.equal('x_natlang_include_thoughts' in sent, false);
    const plain = await chatCompletionModelTurn(httpChatTransport({ endpoint: model.endpoint, model: 'm' }), {})(request());
    assert.equal(plain.reasoning, undefined); assert.match(plain.text, /^<think>/);
    assert.equal('extra_body' in model.bodies[1], false);
  } finally { await model.close(); }
});

test('thoughtsFromContent keeps a reply without a leading think block and joins server-split reasoning', () => {
  const plain = { role: 'assistant', content: 'answer <think>x</think>' };
  assert.equal(thoughtsFromContent(plain), plain);
  assert.deepEqual(thoughtsFromContent({ role: 'assistant', content: '<think>b</think>rest', reasoning: 'a' }),
    { role: 'assistant', content: 'rest', reasoning_content: 'a\n\nb' });
  assert.deepEqual(thoughtsFromContent({ role: 'assistant', content: '<thought>gemma thinks</thought>\nanswer' }),
    { role: 'assistant', content: 'answer', reasoning_content: 'gemma thinks' });
});

test('x_natlang_history_reasoning sends one reasoning alias in history (servers that reject the pair) and stays off the wire', async () => {
  const model = await server(() => [
    delta({ tool_calls: [{ index: 0, id: 'x', type: 'function', function: { name: 'eval', arguments: '{}' } }] }, 'tool_calls')]);
  const history = () => ({ ...request(), messages: [{ role: 'user', content: 'go' },
    { role: 'assistant', content: '', reasoning_content: 'think', tool_calls: [{ id: 's1', type: 'function', function: { name: 'eval', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 's1', content: '{}' }] });
  try {
    for (const [control, keys] of [[undefined, ['reasoning', 'reasoning_content']], ['reasoning_content', ['reasoning_content']],
                                   ['reasoning', ['reasoning']], ['none', []]]) {
      await chatCompletionModelTurn(httpChatTransport({ endpoint: model.endpoint, model: 'm' }),
        { request: control ? { x_natlang_history_reasoning: control } : {} })(history());
      const sent = model.bodies.at(-1);
      assert.deepEqual(['reasoning', 'reasoning_content'].filter(key => key in sent.messages[1]), keys);
      for (const key of keys) assert.equal(sent.messages[1][key], 'think');
      assert.equal('x_natlang_history_reasoning' in sent, false);
    }
  } finally { await model.close(); }
});

test('the HTTP transport streams, strips private schema keys, and decodes tool calls', async () => {
  const model = await server(() => [
    delta({ role: 'assistant', content: '' }),
    delta({ tool_calls: [{ index: 0, id: 'x', type: 'function', function: { name: 'eval', arguments: '{"code":' } }] }),
    delta({ tool_calls: [{ index: 0, function: { arguments: '"return 7"}' } }] }, 'tool_calls'),
    { id: 'c1', choices: [], usage: { prompt_tokens: 20, completion_tokens: 6 } }]);
  try {
    const stats = [];
    const turn = await chatCompletionModelTurn(httpChatTransport({ endpoint: model.endpoint, model: 'm' }),
      { onTurn: value => stats.push(value) })(request());
    assert.deepEqual(turn.calls, [['eval', { code: 'return 7' }]]);
    assert.equal(turn.prompt_tokens, 20); assert.equal(turn.completion_tokens, 6);
    const sent = model.bodies[0];
    assert.equal(sent.stream, true); assert.deepEqual(sent.stream_options, { include_usage: true });
    assert.equal(sent.seed, 3); assert.equal(sent.model, 'm');
    assert.equal(JSON.stringify(sent.tools).includes('x-natlang'), false);
    assert.equal(stats.length, 1); assert.equal(stats[0].retries, 0);
  } finally { await model.close(); }
});

test('a server that ignores stream, a truncated reply, and one malformed call are handled alike on every transport', async () => {
  const model = await server((body, count) => count === 1 ?
    { choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [{ type: 'function', function: { name: 'eval', arguments: '{bad' } }] } }] } :
    count === 2 ? { choices: [{ finish_reason: 'tool_calls', message: { reasoning_content: 'Seven is the answer.', tool_calls: [{ type: 'function', function: { name: 'eval', arguments: '{"code":"7"}' } }] } }] } :
    { choices: [{ finish_reason: 'length', message: { content: 'partial', tool_calls: [{ type: 'function', function: { name: 'eval', arguments: '{"co' } }] } }] });
  try {
    const drive = chatCompletionModelTurn(httpChatTransport({ endpoint: model.endpoint, model: 'm' }));
    const retried = await drive(request());
    assert.deepEqual(retried.calls, [['eval', { code: '7' }]]);
    assert.equal(retried.reasoning, 'Seven is the answer.', 'the model turn carries the reasoning the server returned');
    assert.match(model.bodies[1].messages.at(-1).content, /last tool call was malformed/);
    const cut = await drive(request());
    assert.equal(cut.truncated, true); assert.deepEqual(cut.calls, []); assert.equal(cut.text, 'partial');
  } finally { await model.close(); }
});

test('tool aliases rename tools on the wire and back', async () => {
  const model = await server(() => ({ choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [
    { type: 'function', function: { name: 'run_code', arguments: { code: '1' } } }] } }] }));
  try {
    const turn = await chatCompletionModelTurn(httpChatTransport({ endpoint: model.endpoint, model: 'm', stream: false }),
      { toolAliases: { eval: 'run_code' } })(request());
    assert.equal(model.bodies[0].tools[0].function.name, 'run_code'); assert.equal(model.bodies[0].stream, undefined);
    assert.deepEqual(turn.calls, [['eval', { code: '1' }]]);
  } finally { await model.close(); }
});

test('tool-call markup left in the text is a malformed call: returned as sampled with what was wrong, never as a reply', async () => {
  const open = 'Running it.\n<tool_call>\n<function=eval>\n<parameter=code>\n1\n';
  const model = await server((body, count) => ({ choices: [{ finish_reason: 'stop', message: count === 1 ?
    { content: open, reasoning_content: 'Evaluate one.' } : { content: '</parameter>\n</function>\n</tool_call>' } }] }));
  try {
    const drive = chatCompletionModelTurn(httpChatTransport({ endpoint: model.endpoint, model: 'm' }));
    const turn = await drive(request());
    assert.deepEqual(turn.calls, []); assert.equal(turn.text, open, 'the reply as sampled, for the history');
    assert.equal(turn.reasoning, 'Evaluate one.');
    assert.equal(turn.malformed_call, 'The tool call in your last reply left a parameter open or gave one twice, so nothing ran; send the call again, complete.');
    assert.equal(model.bodies.length, 1, 'no hidden second request');
    assert.match((await drive(request())).malformed_call, /^The tool call in your last reply could not be read, so nothing ran; /);
  } finally { await model.close(); }
});


test('a reply that closes its reasoning a second time is malformed: nothing runs, its text and calls stay as sampled', async () => {
  // grpo-v4-run2 (DECISIONS 2026-11-19): `</think>"book"</think>` after a short answer instead of ending the turn. Every
  // engine splits at the first close, so the second arrives in the content (or, unsplit, after a whole <think> block).
  const call = { id: 'c0', type: 'function', function: { name: 'eval', arguments: '{"code":"1"}' } };
  const replies = [
    { content: '"book"</think>', reasoning_content: 'Pick one.' },
    { content: 'Done.</think>', tool_calls: [call] },
    { content: '"book"', reasoning_content: 'Pick</think> one.' },
    { content: '<think>Pick one.</think>"book"</think>' },
    { content: '<think>Pick one.</think>"book"' },
    { content: '"book"', reasoning_content: 'Pick one.' }];
  const model = await server((body, count) => ({ choices: [{ finish_reason: 'stop', message: replies[count - 1] }] }));
  try {
    const drive = chatCompletionModelTurn(httpChatTransport({ endpoint: model.endpoint, model: 'm', stream: false }));
    const first = await drive(request());
    assert.equal(first.malformed_call, SECOND_THINK_CLOSE); assert.deepEqual(first.calls, []);
    assert.equal(first.text, '"book"</think>'); assert.equal(first.reasoning, 'Pick one.');
    const second = await drive(request());
    assert.equal(second.malformed_call, SECOND_THINK_CLOSE); assert.deepEqual(second.calls, [], 'a read call does not run');
    assert.deepEqual(second.raw_calls, [call], 'it stays for the history');
    assert.equal((await drive(request())).malformed_call, SECOND_THINK_CLOSE, 'a close inside the reasoning');
    assert.equal((await drive(request())).malformed_call, SECOND_THINK_CLOSE, 'unsplit: a close after the whole block');
    assert.equal((await drive(request())).malformed_call, undefined, 'unsplit: the block\'s own close is the first');
    assert.equal((await drive(request())).malformed_call, undefined);
    assert.equal(model.bodies.length, 6, 'no hidden retry');
    const optOut = chatCompletionModelTurn(httpChatTransport({ endpoint: model.endpoint, model: 'm', stream: false }),
      { secondThinkClose: 'content' });
    replies.push({ content: 'Done.</think>', tool_calls: [call] });
    const read = await optOut(request());
    assert.equal(read.malformed_call, undefined); assert.deepEqual(read.calls, [['eval', { code: '1' }]]);
    assert.equal(read.text, 'Done.</think>');
  } finally { await model.close(); }
});

test('a cut-off reply with a second close is still in progress, not malformed', async () => {
  const model = await server(() => ({ choices: [{ finish_reason: 'length', message: { content: 'x</think>y', reasoning_content: 'r' } }] }));
  try {
    const turn = await chatCompletionModelTurn(httpChatTransport({ endpoint: model.endpoint, model: 'm', stream: false }))(request());
    assert.equal(turn.truncated, true); assert.equal(turn.malformed_call, undefined);
  } finally { await model.close(); }
});

test('LFM2 pythonic call markers left in the text are a malformed call too', async () => {
  // A Neuralese-typed call answered with an unparseable return_result (here `]]`) must not read as a text reply.
  const leaked = "<|tool_call_start|>[return_result(status='success', value='x']]<|tool_call_end|>";
  const model = await server(() => ({ choices: [{ finish_reason: 'stop', message: { content: leaked } }] }));
  try {
    const turn = await chatCompletionModelTurn(httpChatTransport({ endpoint: model.endpoint, model: 'm' }))(request());
    assert.deepEqual(turn.calls, []); assert.equal(turn.text, leaked);
    assert.match(turn.malformed_call, /could not be read, so nothing ran/);
  } finally { await model.close(); }
});

test('configured output cap and runtime allowance both bound every request', async () => {
  for (const [configured, allowance, expected] of [
    [512, 2048, 512], [2048, 512, 512], [512, null, 512],
    [undefined, 512, 512], [undefined, null, undefined], [512, undefined, 512],
  ]) {
    const sent = [];
    const drive = chatCompletionModelTurn(async body => {
      sent.push(body);
      return { choices: [{ finish_reason: 'stop', message: { content: 'plain reply' } }] };
    }, { request: configured === undefined ? {} : { max_tokens: configured } });
    await drive({ ...request(), max_tokens: allowance });
    assert.equal(sent[0].max_tokens, expected);
  }
});

test('invalid configured output caps fail before transport', async () => {
  for (const max_tokens of [0, -1, 1.5, '512', NaN, Infinity, null]) {
    let calls = 0;
    const drive = chatCompletionModelTurn(async () => { calls++; throw Error('unexpected transport'); },
      { request: { max_tokens } });
    await assert.rejects(drive({ ...request(), max_tokens: 2048 }), /positive integer/);
    assert.equal(calls, 0);
  }
});


test('exchange snapshots cannot be changed by later caller turns or transport-object reuse',async()=>{
 const saved=[];const input=request();
 const body={choices:[{finish_reason:'stop',message:{content:'seven'}}]};
 const drive=chatCompletionModelTurn(async()=>body,{onExchange:exchange=>saved.push(exchange)});
 await drive(input);
 input.messages.push({role:'assistant',content:'a later reply'});
 input.tools[0].function.name='changed-tool';body.choices[0].message.content='later transport reuse';
 assert.equal(saved[0].request.messages.length,1);
 assert.equal(saved[0].request.tools[0].function.name,'eval');
 assert.equal(saved[0].wireRequest.messages.length,1);
 assert.equal(saved[0].wireResponse.choices[0].message.content,'seven');
});

test('exchange observers cannot change the effective model turn',async()=>{
 const drive=chatCompletionModelTurn(async()=>({choices:[{finish_reason:'tool_calls',message:{content:'',
  tool_calls:[{id:'call_exact',type:'function',function:{name:'eval',arguments:'{"code":"return 7"}'}}]}}]}),
 {onExchange:exchange=>{exchange.wireResponse.choices[0].message.tool_calls[0].function.arguments='{"code":"return 99"}';}});
 assert.deepEqual((await drive(request())).calls,[['eval',{code:'return 7'}]]);
});

test('interleaved reasoning history is carried under both provider field names', async () => {
  let sent;
  const driver=chatCompletionModelTurn(async body=>{sent=body;return {choices:[{finish_reason:'stop',message:{content:'done'}}]};});
  const messages=[{role:'assistant',content:'',reasoning_content:'Inspect the supplied evidence.'}];
  await driver({messages,tools:[],seed:null});
  assert.equal(sent.messages[0].reasoning,'Inspect the supplied evidence.');
  assert.equal(sent.messages[0].reasoning_content,'Inspect the supplied evidence.');
  assert.equal(messages[0].reasoning,undefined);
});

test('a request that binds weight adapters is refused by a transport that cannot apply them', async () => {
  const sent = [];
  const transport = async body => { sent.push(body); return { choices: [{ finish_reason: 'stop', message: { content: 'ok' } }] }; };
  const adapters = [{ id: 'nnt1_' + 'a'.repeat(52), scale: 1 }];
  await assert.rejects(chatCompletionModelTurn(transport)({ ...request(), adapters }),
    error => error.code === 'neuralese-native-adapters-unavailable');
  assert.deepEqual(sent, [], 'nothing is sent with an adapter field the server would ignore');
  const turn = await chatCompletionModelTurn(transport, { adapters: true })({ ...request(), adapters });
  assert.equal(turn.text, 'ok');
  assert.deepEqual(sent[0].x_natlang_adapters, adapters);
});

test('exact_ids asks a native server for the RL capture of the reply; other servers never see it', async () => {
  const sent = [];
  const transport = async body => { sent.push(body); return { choices: [{ finish_reason: 'stop', message: { content: 'ok' } }] }; };
  await chatCompletionModelTurn(transport, { adapters: true })({ ...request(), exact_ids: true, temperature: 1 });
  await chatCompletionModelTurn(transport)({ ...request(), exact_ids: true, temperature: 1 });
  await chatCompletionModelTurn(transport, { adapters: true })({ ...request(), temperature: 1 });
  // a greedy request gets no capture (engines refuse one at temperature 0)
  await chatCompletionModelTurn(transport, { adapters: true })({ ...request(), exact_ids: true, temperature: 0 });
  assert.deepEqual(sent.map(body => body.x_natlang_rl_capture), [true, undefined, undefined, undefined]);
  assert.deepEqual(sent.map(body => body.x_natlang_rl_top_k), [0, undefined, undefined, undefined]);
  assert.ok(sent.every(body => !('exact_ids' in body)));
});

test('exact_ids with top_p < 1 defaults x_natlang_rl_top_k to 0 while preserving caller-supplied values', async () => {
  const sent = [];
  const transport = async body => { sent.push(body); return { choices: [{ finish_reason: 'stop', message: { content: 'ok' } }] }; };
  await chatCompletionModelTurn(transport, { adapters: true, request: { top_p: 0.95 } })({ ...request(), exact_ids: true, temperature: 1 });
  await chatCompletionModelTurn(transport, { adapters: true, request: { x_natlang_rl_top_k: 32 } })({ ...request(), exact_ids: true, temperature: 1 });
  await chatCompletionModelTurn(transport, { adapters: true, request: { x_natlang_rl_capture: true, x_natlang_rl_top_k: 64 } })({ ...request(), exact_ids: true, temperature: 1 });
  assert.equal(sent[0].top_p, 0.95);
  assert.equal(sent[0].x_natlang_rl_capture, true);
  assert.equal(sent[0].x_natlang_rl_top_k, 0);
  assert.equal(sent[1].x_natlang_rl_capture, true);
  assert.equal(sent[1].x_natlang_rl_top_k, 32);
  assert.equal(sent[2].x_natlang_rl_capture, true);
  assert.equal(sent[2].x_natlang_rl_top_k, 64);
});

test('thinking: false renders a native call without reasoning (enable_thinking), merged into the profile\'s switches', async () => {
  const sent = [];
  const transport = async body => { sent.push(body); return { choices: [{ finish_reason: 'stop', message: { content: 'ok' } }] }; };
  await chatCompletionModelTurn(transport, { adapters: true, request: { chat_template_kwargs: { preserve_thinking: true } } })(
    { ...request(), thinking: false });
  await chatCompletionModelTurn(transport, { adapters: true })({ ...request(), thinking: false });
  await chatCompletionModelTurn(transport, { adapters: true })(request());
  await chatCompletionModelTurn(transport)({ ...request(), thinking: false });
  assert.deepEqual(sent.map(body => body.chat_template_kwargs), [{ preserve_thinking: true, enable_thinking: false },
    { enable_thinking: false }, undefined, undefined]);
  assert.ok(sent.every(body => !('thinking' in body)));
});


test('HTTP chat and decision scoring reject native states when none are loaded', async () => {
  const { openAICompatibleModelTurn } = await import('../dist/model/openai-compatible.js');
  const { nativeStateSentinel } = await import('../dist/native/neuralese.js');
  for (const nativeStates of [undefined, () => new Set()]) {
    const turn = openAICompatibleModelTurn({ endpoint: 'http://127.0.0.1:1', model: 'm', stream: false, nativeStates });
    const messages = [{ role: 'user', content: nativeStateSentinel('nzs1_' + 'a'.repeat(52)) }];
    await assert.rejects(turn({ ...request(), messages }), /weights-unavailable: native state/);
    await assert.rejects(async () => turn.decide({ messages, options: ['yes', 'no'] }), /weights-unavailable: native state/);
    await assert.rejects(async () => turn.decide.scoreMany([{ messages, options: ['yes', 'no'] }]), /weights-unavailable: native state/);
  }
});

test('callWrittenAsText parses explicit tool envelopes and rescues non-truncated 1-missing-brace return_result without repairing cut-off output', async () => {
  const { callWrittenAsText } = await import('../dist/model/chat-completion.js');
  const tools = [
    { type: 'function', function: { name: 'eval', parameters: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] } } },
    { type: 'function', function: { name: 'return_result', parameters: { type: 'object', properties: { status: { type: 'string' }, value: {} }, required: ['status'] } } },
  ];
  const exact = 'return_result{"name":"return_result","args":{"status":"success","value":{"summary":"Done"}}}';
  assert.deepEqual(callWrittenAsText(exact, tools, false), ['return_result', { status: 'success', value: { summary: 'Done' } }]);

  const missingOne = 'return_result{"name":"return_result","args":{"status":"success","value":{"summary":"Adjudicated all 4 clauses"}}';
  assert.equal(callWrittenAsText(missingOne, tools, false), undefined, 'no brace repair when truncated/disabled');
  assert.deepEqual(callWrittenAsText(missingOne, tools, true), ['return_result', { status: 'success', value: { summary: 'Adjudicated all 4 clauses' } }]);

  const midString = 'return_result{"name":"return_result","args":{"status":"success","value":{"summary":"cut off';
  assert.equal(callWrittenAsText(midString, tools, true), undefined, 'never repair unterminated string');

  const unoffered = 'delete_all{"name":"delete_all","args":{"force":true}}';
  assert.equal(callWrittenAsText(unoffered, tools, true), undefined, 'never accept unoffered tool');
});

test('external OpenAI-compatible endpoints omit x_natlang_position_memory and resolve Gemini /v1beta/openai paths', async () => {
  const { registerLocalEndpoint } = await import('../dist/model/chat-completion.js');
  const sent = [];
  const transport = async body => { sent.push(body); return { choices: [{ finish_reason: 'stop', message: { content: 'ok' } }] }; };
  await chatCompletionModelTurn(transport, { positionMemory: false })({
    ...request(),
    positionMemory: true,
    positionMemoryScope: ['domain:data-analytics'],
  });
  assert.equal('x_natlang_position_memory' in sent[0], false);
  assert.equal('x_natlang_position_memory_scope' in sent[0], false);

  const seenUrls = [];
  const unregister = registerLocalEndpoint('https://generativelanguage.googleapis.com', async (url) => {
    seenUrls.push(url);
    return new Response(JSON.stringify({
      id: 'gem-1',
      object: 'chat.completion',
      choices: [{ index: 0, message: { role: 'assistant', content: 'hi' }, finish_reason: 'stop' }],
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  try {
    const http = httpChatTransport({
      endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai',
      model: 'gemini-3.5-flash',
      stream: false,
    });
    await http({ messages: [{ role: 'user', content: 'ping' }] });
    assert.equal(seenUrls[0], 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
  } finally {
    unregister();
  }
});

test('serverContextWindow supplies safe 131K floor for NVIDIA NIM / Gemini when /v1/models omits max_model_len', async () => {
  const { registerLocalEndpoint } = await import('../dist/model/chat-completion.js');
  const { serverContextWindow } = await import('../dist/model/openai-compatible.js');
  const unregNim = registerLocalEndpoint('https://integrate.api.nvidia.com', async () =>
    new Response(JSON.stringify({ data: [{ id: 'nvidia/nemotron-3-ultra-550b-a55b' }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
  );
  try {
    assert.equal(
      await serverContextWindow({ endpoint: 'https://integrate.api.nvidia.com/v1', model: 'nvidia/nemotron-3-ultra-550b-a55b' }),
      131072,
    );
  } finally {
    unregNim();
  }
});
