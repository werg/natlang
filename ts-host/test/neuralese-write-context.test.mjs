// A Neuralese text write is written at the end of its producing call (DECISIONS 2026-11-25): the runtime hands the
// port the call's context, the Python servers get it as write-text fields, and the grammar engines (managed
// llama-server, page) force the text after the call's reply.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MemoryNeuraleseStore } from '../dist/native/neuralese-store.js';
import { createNatlangRuntime } from '../dist/index.js';
import { loadVirtualNatlang } from '../dist/runtime/virtual-project.js';

const ID = 'nzs1_' + 'b'.repeat(52);

test('a typed Neuralese result is written at the end of the turn that returned it', async () => {
  const writes = [];
  const port = { dialect: 'native-state/test', forcedText: true, async write(text, options) {
    writes.push({ text, options });
    return { id: ID, dialect: 'native-state/test', type: 'Neuralese<string>', length: 2, width: 8 };
  } };
  const driver = Object.assign(async () => ({ calls: [['return_result', { status: 'success', value: 'Gate C opens at 06:40.' }]],
    completion_tokens: 3, raw_response: { x_natlang_rl_capture: { prompt: [{ kind: 'tokens', token_ids: [1, 2, 3] }],
      generated_inputs: [{ token_id: 9 }, { token_id: 10 }, { token_id: 11 }] } } }), { neuralese: true });
  const runtime = createNatlangRuntime({ calls: false, model: driver,
    neuralese: { store: new MemoryNeuraleseStore(), dialect: 'native-state/test', port } });
  const fn = loadVirtualNatlang({ 'note.nl': '---\nargs: {}\nreturns: Neuralese<string>\n---\nWrite the gate note.\n' }, 'note.nl');
  try { await runtime.run(() => fn()); } catch { /* the fixture state is not archived */ }
  assert.equal(writes.length, 1);
  const [{ text, options }] = writes;
  assert.equal(text, 'Gate C opens at 06:40.');
  assert.deepEqual([options.context.prompt, options.context.reply], [[1, 2, 3], [9, 10, 11]]);
  assert.ok(Array.isArray(options.context.messages) && options.context.messages.length >= 1);
});

test('the write port sends the producing call to write-text; with no ids, its messages', async () => {
  const { nativeStateWritePort } = await import('../dist/model/native-state-client.js');
  const info = { dialects: ['native-state/fixture'], capabilities: ['native.text-write'], native_state: {
    enabled: true, architecture: 'fixture', checkpoint_sha256: 'a'.repeat(64), tokenizer_fingerprint: 'b'.repeat(64),
    embedding_weight_sha256: 'c'.repeat(64), consumption_modes: ['exact-native-state'], role_marker_ids: [1, 2, 3, 4] } };
  const bodies = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith('/write-text')) bodies.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ error: 'stop here' }), { status: 500 });
  };
  try {
    const port = await nativeStateWritePort({ endpoint: 'http://native', store: new MemoryNeuraleseStore(), info });
    await assert.rejects(port.write('v', { type: 'Neuralese<string>', context: { messages: [], tools: [], prompt: [5], reply: [6] } }));
    await assert.rejects(port.write('v', { context: { messages: [{ role: 'user', content: 'm' }], tools: [] } }));
    await assert.rejects(port.write('v'));
  } finally { globalThis.fetch = realFetch; }
  assert.deepEqual([bodies[0].prompt_token_ids, bodies[0].reply_token_ids, bodies[0].context], [[5], [6], undefined]);
  assert.deepEqual([bodies[1].messages, bodies[1].tools, bodies[1].prompt_token_ids], [[{ role: 'user', content: 'm' }], [], undefined]);
  assert.deepEqual(Object.keys(bodies[2]).sort(), ['text']);
});

test('the grammar write forces the text after the producing reply, closing an open thought first', async () => {
  const { grammarCapture, grammarWritePort } = await import('../dist/model/native-operator.js');
  const requests = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const body = init?.body ? JSON.parse(init.body) : undefined;
    requests.push({ url: String(url), body });
    if (String(url).endsWith('/tokenize'))
      return new Response(JSON.stringify({ tokens: body.content === '<think>' ? [6] : body.content === '</think>' ? [7] :
        body.content === '<|im_end|>' ? [2] : body.content === 'PROMPT' ? [1, 6] : [50, 51] }));
    if (String(url).endsWith('/apply-template')) return new Response(JSON.stringify({ prompt: 'PROMPT' }));
    return new Response(JSON.stringify({ error: 'stop here' }), { status: 500 });
  };
  const info = { native_state: { enabled: true, production: true, architecture: 'lfm3', role_marker_ids: [100, 101, 102, 103] } };
  const forced = () => requests.filter(r => r.url.endsWith('/v1/chat/completions')).at(-1).body;
  try {
    const capture = grammarCapture({ endpoint: 'http://fork', store: new MemoryNeuraleseStore(), info });
    // after a recorded reply (its end of turn dropped)
    await assert.rejects(capture({ messages: [{ role: 'user', content: 'x' }], tools: [], prompt: [1, 6], reply: [6, 7, 12, 2],
      write: 'the value' }), /forced span failed \(500\)/);
    assert.equal(forced().grammar, 'root ::= <[6]> <[7]> <[12]> <[100]> <[50]> <[51]> <[101]>');
    // no producing call: the port's own call (the text as the user's message), its empty thought closed
    const port = grammarWritePort({ endpoint: 'http://fork', store: new MemoryNeuraleseStore(), info });
    assert.equal(port.dialect, 'native-state/lfm3');
    await assert.rejects(port.write('the value'), /forced span failed \(500\)/);
    assert.equal(forced().grammar, 'root ::= <[7]> <[100]> <[50]> <[51]> <[101]>');
    assert.deepEqual(forced().messages, [{ role: 'user', content: 'the value' }]);
  } finally { globalThis.fetch = realFetch; }
});

test('a production engine without native.text-write gets the grammar write port', async () => {
  const { nativeStateRuntimeOptions } = await import('../dist/model/native-state-client.js');
  const info = { dialects: ['native-state/lfm3'], capabilities: [], native_state: { enabled: true, production: true,
    architecture: 'lfm3', checkpoint_sha256: 'a'.repeat(64), tokenizer_fingerprint: 'b'.repeat(64),
    embedding_weight_sha256: 'c'.repeat(64), consumption_modes: ['exact-native-state'], role_marker_ids: [1, 2, 3, 4] } };
  const options = await nativeStateRuntimeOptions({ endpoint: 'http://fork', store: new MemoryNeuraleseStore(), info });
  assert.equal(options.port.dialect, 'native-state/lfm3');
  assert.equal(options.port.forcedText, true);
});

test('a grammar capture of the reply asks for producer_kind capture when the server serves it; a write never does', async () => {
  const { grammarCapture } = await import('../dist/model/native-operator.js');
  const requests = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const body = init?.body ? JSON.parse(init.body) : undefined;
    requests.push({ url: String(url), body });
    if (String(url).endsWith('/tokenize'))
      return new Response(JSON.stringify({ tokens: body.content === '<think>' ? [6] : body.content === '</think>' ? [7] :
        body.content === '<|im_end|>' ? [2] : [50, 51] }));
    return new Response(JSON.stringify({ error: 'stop here' }), { status: 500 });
  };
  const forced = () => requests.filter(r => r.url.endsWith('/v1/chat/completions')).at(-1).body;
  const native_state = { enabled: true, production: true, architecture: 'lfm3', role_marker_ids: [100, 101, 102, 103] };
  const call = { messages: [{ role: 'user', content: 'x' }], tools: [], prompt: [1, 6], reply: [6, 7, 12, 2] };
  try {
    const serving = grammarCapture({ endpoint: 'http://fork', store: new MemoryNeuraleseStore(),
      info: { native_state, capabilities: ['native.producer-kind.capture'] } });
    await assert.rejects(serving(call), /forced span failed \(500\)/);
    assert.equal(forced().x_natlang_producer_kind, 'capture');
    await assert.rejects(serving({ ...call, write: 'the value' }), /forced span failed \(500\)/);
    assert.equal(forced().x_natlang_producer_kind, undefined);
    // an older fork serves no capture kind: the request carries no field it would refuse
    const older = grammarCapture({ endpoint: 'http://fork', store: new MemoryNeuraleseStore(), info: { native_state, capabilities: [] } });
    await assert.rejects(older(call), /forced span failed \(500\)/);
    assert.equal(forced().x_natlang_producer_kind, undefined);
  } finally { globalThis.fetch = realFetch; }
});

test('the store keeps a capture-kind state (a reply captured in its own context) with its kind in the content id', async () => {
  const { nativeStateFixture } = await import('./fixtures/native-state.mjs');
  const { encodeNativeStateWire, decodeNativeState } = await import('../dist/native/neuralese-store.js');
  const kind = producer_kind => { const value = nativeStateFixture('lfm3'); value.metadata.producer_kind = producer_kind; return encodeNativeStateWire(value); };
  const capture = kind('capture'), span = kind('span');
  assert.notEqual(capture.id, span.id);
  assert.equal(decodeNativeState(capture.wire, capture.id).metadata.producer_kind, 'capture');
  assert.throws(() => kind('other'), /producer_kind/);
});

test('a selected capture searches the content after the last </think>, not the reasoning (engine.py parity)', async () => {
  const { grammarCapture } = await import('../dist/model/native-operator.js');
  const pieces = { 6: '<think>', 7: '</think>', 30: 'N', 31: 'ote', 32: ' x', 2: '<|im_end|>' };
  const requests = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const body = init?.body ? JSON.parse(init.body) : undefined;
    requests.push({ url: String(url), body });
    if (String(url).endsWith('/tokenize'))
      return new Response(JSON.stringify({ tokens: body.content === '<think>' ? [6] : body.content === '</think>' ? [7] :
        body.content === '<|im_end|>' ? [2] : [1, 6] }));
    if (String(url).endsWith('/detokenize'))
      return new Response(JSON.stringify({ content: body.tokens.map(t => pieces[t]).join('') }));
    return new Response(JSON.stringify({ error: 'stop here' }), { status: 500 });
  };
  const info = { native_state: { enabled: true, production: true, architecture: 'lfm3', role_marker_ids: [100, 101, 102, 103] } };
  const forced = () => requests.filter(r => r.url.endsWith('/v1/chat/completions')).at(-1).body;
  // The note is drafted in the reasoning and written again as the reply's content.
  const call = { messages: [{ role: 'user', content: 'x' }], tools: [], prompt: [1, 6], reply: [30, 31, 32, 7, 30, 31, 2], select: 'Note' };
  const previous = process.env.NATLANG_CAPTURE_SELECT_IN_REASONING;
  try {
    const capture = grammarCapture({ endpoint: 'http://fork', store: new MemoryNeuraleseStore(), info });
    await assert.rejects(capture(call), /forced span failed \(500\)/);
    assert.equal(forced().grammar, 'root ::= <[30]> <[31]> <[32]> <[7]> <[100]> <[30]> <[31]> <[101]>');
    process.env.NATLANG_CAPTURE_SELECT_IN_REASONING = '1';
    await assert.rejects(capture(call), /does not occur exactly once/);
  } finally {
    globalThis.fetch = realFetch;
    if (previous === undefined) delete process.env.NATLANG_CAPTURE_SELECT_IN_REASONING;
    else process.env.NATLANG_CAPTURE_SELECT_IN_REASONING = previous;
  }
});

test('nativeStateRuntimeOptions prefers direct write-text and capture when advertised by upgraded llama-server', async () => {
  const { nativeStateRuntimeOptions } = await import('../dist/model/native-state-client.js');
  const info = {
    dialects: ['native-state/lfm3'],
    capabilities: ['chat', 'native.text-write', 'native.capture', 'store.native-state'],
    native_state: {
      enabled: true,
      production: true,
      architecture: 'lfm3',
      checkpoint_sha256: 'a'.repeat(64),
      tokenizer_fingerprint: 'b'.repeat(64),
      embedding_weight_sha256: 'c'.repeat(64),
      consumption_modes: ['exact-native-state', 'in-context-text'],
      role_marker_ids: [100, 101, 102, 103],
    },
  };
  const urls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    urls.push(String(url));
    return new Response(JSON.stringify({ error: 'stop here' }), { status: 500 });
  };
  try {
    const options = await nativeStateRuntimeOptions({ endpoint: 'http://llama-upgraded', store: new MemoryNeuraleseStore(), info });
    await assert.rejects(options.port.write('hello'), /write-text failed \(500\)/);
    await assert.rejects(options.capture({ messages: [{ role: 'user', content: 'x' }], tools: [], prompt: [1, 2], reply: [3, 4] }),
      /capture failed \(500\)/);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.deepEqual(urls, [
    'http://llama-upgraded/v1/neuralese/native-states/write-text',
    'http://llama-upgraded/v1/neuralese/native-states/capture',
  ]);
});

test('nativeTextOperation validates logical payload_start/payload_stop across write-text, capture and init-body with imported native_state', async () => {
  const { nativeTextOperation } = await import('../dist/model/native-state-client.js');
  const { encodeNativeStateWire } = await import('../dist/native/neuralese-store.js');
  const { hexDigest } = await import('../dist/native/hash.js');
  const { nativeStateFixture } = await import('./fixtures/native-state.mjs');

  const f32 = values => new Uint8Array(new Float32Array(values).buffer);
  const i64 = values => new Uint8Array(new BigInt64Array(values.map(BigInt)).buffer);

  // Imported upstream state: 3 tokens ([20, 21, 22])
  const upstreamRaw = nativeStateFixture('lfm3');
  upstreamRaw.metadata.text = 'upstream state';
  upstreamRaw.tensors.token_ids = { dtype: 'I64', shape: [3], data: i64([20, 21, 22]) };
  upstreamRaw.tensors.positions = { dtype: 'I64', shape: [3], data: i64([1, 2, 3]) };
  upstreamRaw.tensors.embeddings = { dtype: 'F32', shape: [3, 2], data: f32([1, 2, 3, 4, 5, 6]) };
  upstreamRaw.tensors['layers.0.raw_k'] = { dtype: 'F32', shape: [3, 1, 2], data: f32([.1, .2, .3, .4, .5, .6]) };
  upstreamRaw.tensors['layers.0.v'] = { dtype: 'F32', shape: [3, 1, 2], data: f32([1, 2, 3, 4, 5, 6]) };
  upstreamRaw.tensors['layers.1.gated_inputs'] = { dtype: 'F32', shape: [3, 2], data: f32([7, 8, 9, 10, 11, 12]) };
  const upstream = encodeNativeStateWire(upstreamRaw);

  // Produced state: 2 tokens ([4, 5]), text 'the balance is 42'
  const producedRaw = nativeStateFixture('lfm3');
  const produced = encodeNativeStateWire(producedRaw);

  const policy = {
    checkpoint_sha256: producedRaw.metadata.checkpoint_sha256,
    tokenizer_fingerprint: producedRaw.metadata.tokenizer_fingerprint,
    embedding_weight_sha256: producedRaw.metadata.embedding_weight_sha256,
    architecture: producedRaw.metadata.architecture,
  };
  const markers = [100, 101, 102, 103]; // produce_open, produce_close, consume_open, consume_close
  const info = {
    dialects: ['native-state/lfm3'],
    capabilities: ['native.text-write', 'native.capture', 'native.init-body'],
    native_state: {
      enabled: true,
      ...policy,
      consumption_modes: ['exact-native-state'],
      role_marker_ids: markers,
    },
  };

  // Segments:
  //   [10, consume_open]         -> 2 own tokens (logical 0..2)
  //   native_state(upstream, 3)  -> 3 imported rows (logical 2..5)
  //   [consume_close, 11, open]  -> 3 own tokens (logical 5..8), produce_open at logical 7
  //   [4, 5] (producing)         -> 2 own tokens (logical 8..10)
  //   [close]                    -> 1 own token (logical 10)
  // Own-token start would be 5, logical start is 5 + 3 = 8!
  const segments = [
    { kind: 'tokens', token_ids: [10, markers[2]], producing: [false, false] },
    { kind: 'native_state', id: upstream.id, token_count: 3, native_identity: policy },
    { kind: 'tokens', token_ids: [markers[3], 11, markers[0]], producing: [false, false, false] },
    { kind: 'tokens', token_ids: [4, 5], producing: [true, true] },
    { kind: 'tokens', token_ids: [markers[1]], producing: [false] },
  ];
  const makeResponse = (overrides = {}) => ({
    id: produced.id,
    native_state: producedRaw.metadata,
    source_text: producedRaw.metadata.text,
    source_text_sha256: hexDigest(producedRaw.metadata.text),
    source_capture: {
      policy,
      segments,
      payload_start: 8,
      payload_stop: 10,
      ...overrides,
    },
  });

  const store = new MemoryNeuraleseStore();
  await store.putNativeStateWire(upstream.wire, upstream.id);
  const restoredPuts = [];
  let remoteHasUpstream = false;
  let nextResponse = makeResponse();
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (init?.method === 'PUT' && u.includes('/v1/neuralese/native-states/')) {
      const id = u.split('/').at(-1);
      restoredPuts.push(id);
      if (id === upstream.id) remoteHasUpstream = true;
      return new Response(null, { status: 204 });
    }
    if (u.endsWith(`/v1/neuralese/native-states/${upstream.id}/meta`))
      return remoteHasUpstream ? new Response(JSON.stringify(upstreamRaw.metadata), { status: 200 }) : new Response('missing', { status: 404 });
    if (u.endsWith(`/v1/neuralese/native-states/${produced.id}`))
      return new Response(produced.wire, { status: 200 });
    if (u.endsWith(`/v1/neuralese/native-states/${upstream.id}`))
      return remoteHasUpstream ? new Response(upstream.wire, { status: 200 }) : new Response('missing', { status: 404 });
    if (u.includes('/v1/neuralese/native-states/'))
      return new Response(JSON.stringify(nextResponse), { status: 200, headers: { 'content-type': 'application/json' } });
    return new Response('unexpected', { status: 404 });
  };

  try {
    // 1. write-text in context with prompt_segments containing a native_state passes validateSource AND restores upstream
    const promptSegments = [
      { kind: 'tokens', token_ids: [10, markers[2]] },
      { kind: 'native_state', id: upstream.id },
      { kind: 'tokens', token_ids: [markers[3], 11] },
    ];
    const written = await nativeTextOperation({ endpoint: 'http://native', store, info }, 'write-text', {
      text: producedRaw.metadata.text, prompt_segments: promptSegments, reply_token_ids: [],
    });
    assert.equal(written.meta.id, produced.id);
    assert.equal(written.meta.producer.native_source_capture.payload_start, 8);
    assert.equal(written.meta.producer.native_source_capture.payload_stop, 10);
    assert.ok(restoredPuts.includes(upstream.id), 'restoreNativeInputs must restore kind:native_state entries in prompt_segments');

    // 2. capture with imported native_state passes
    const captured = await nativeTextOperation({ endpoint: 'http://native', store, info }, 'capture', {
      prompt_segments: promptSegments, reply_token_ids: [4, 5],
    });
    assert.equal(captured.meta.id, produced.id);

    // 3. init-body with imported native_state and trailing tokens after produce_close passes
    nextResponse = makeResponse({
      segments: [...segments, { kind: 'tokens', token_ids: [12, 13], producing: [false, false] }],
    });
    const inited = await nativeTextOperation({ endpoint: 'http://native', store, info }, 'init-body', {
      text: producedRaw.metadata.text, messages: [], tools: [], placeholder: upstream.id,
    });
    assert.equal(inited.meta.id, produced.id);

    // 4. Reject own-token coordinates (5..7 instead of logical 8..10)
    nextResponse = makeResponse({ payload_start: 5, payload_stop: 7 });
    await assert.rejects(
      nativeTextOperation({ endpoint: 'http://native', store, info }, 'write-text', { text: producedRaw.metadata.text }),
      /neuralese-native-source-integrity/,
    );

    // 5. Reject mismatched token_count on native_state segment
    nextResponse = makeResponse({
      segments: segments.map(s => s.kind === 'native_state' ? { ...s, token_count: 99 } : s),
    });
    await assert.rejects(
      nativeTextOperation({ endpoint: 'http://native', store, info }, 'write-text', { text: producedRaw.metadata.text }),
      /token_count differs/,
    );
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('grammarCapture with imported promptSegments emits logical payload_start/payload_stop matching nativeTextOperation', async () => {
  const { grammarCapture } = await import('../dist/model/native-operator.js');
  const { encodeNativeStateWire } = await import('../dist/native/neuralese-store.js');
  const { nativeStateFixture } = await import('./fixtures/native-state.mjs');

  const upstreamRaw = nativeStateFixture('lfm3');
  upstreamRaw.metadata.text = 'upstream';
  const upstream = encodeNativeStateWire(upstreamRaw); // 2 tokens

  const producedRaw = nativeStateFixture('lfm3');
  const produced = encodeNativeStateWire(producedRaw); // 2 tokens [4, 5]

  const store = new MemoryNeuraleseStore();
  await store.putNativeStateWire(upstream.wire, upstream.id);
  const markers = [100, 101, 102, 103];
  const info = { native_state: { enabled: true, production: true, architecture: 'lfm3', role_marker_ids: markers } };

  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    const body = init?.body ? JSON.parse(init.body) : undefined;
    if (u.endsWith('/tokenize'))
      return new Response(JSON.stringify({ tokens: body.content === '<think>' ? [6] : body.content === '</think>' ? [7] :
        body.content === '<|im_end|>' ? [2] : [4, 5] }));
    if (u.endsWith('/v1/chat/completions'))
      return new Response(JSON.stringify({ native_state: { blocks: [{ id: produced.id }] } }), { status: 200 });
    if (u.endsWith(`/v1/neuralese/native-states/${produced.id}`))
      return new Response(produced.wire, { status: 200 });
    if (u.endsWith(`/v1/neuralese/native-states/${upstream.id}`))
      return new Response(upstream.wire, { status: 200 });
    return new Response('unexpected', { status: 404 });
  };
  try {
    const capture = grammarCapture({ endpoint: 'http://fork', store, info });
    const meta = await capture({
      messages: [{ role: 'user', content: 'x' }],
      tools: [],
      promptSegments: [
        { kind: 'tokens', token_ids: [10, markers[2]] },       // 2 own
        { kind: 'native_state', id: upstream.id },             // 2 imported rows
        { kind: 'tokens', token_ids: [markers[3], 11] },       // 2 own
      ],
      reply: [7, 4, 5, 2],
    });
    const sc = meta.producer.native_source_capture;
    // prefix = [10, 102, 103, 11, 7, 100] (len 6) + 2 imported rows = logical payload_start 8, payload_stop 10
    assert.equal(sc.payload_start, 8);
    assert.equal(sc.payload_stop, 10);
    assert.equal(sc.segments.find(s => s.kind === 'native_state').token_count, 2);
  } finally {
    globalThis.fetch = realFetch;
  }
});
