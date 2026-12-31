import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import {
  ChunkyClientError,
  ChunkyMegachunkBridge,
  ChunkySessionClient,
  createChunkyMegachunkBridgeFromEnv,
  createNatlangRuntime,
  defineNatlang,
  formatSubagentTraceForMegachunk,
} from '../dist/index.js';

/** Start an in-process HTTP mock implementing the exact `chunky` serving bridge protocol. */
async function startMockChunkyServer() {
  const requests = [];
  const sessions = new Map();
  let sessionSeq = 0;
  let megachunkSeq = 0;

  const sampleEncoded = (chunks = 2, dim = 64) => ({
    code_b64: Buffer.alloc(chunks * 8 * dim * 2, 0x2a).toString('base64'),
    code_shape: [chunks, 8, dim],
    pooled_b64: Buffer.alloc(chunks * dim * 2, 0x1b).toString('base64'),
    pooled_shape: [chunks, dim],
    dtype: 'bfloat16',
  });

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const rawBody = Buffer.concat(chunks).toString('utf8');
    const body = rawBody ? JSON.parse(rawBody) : null;
    const url = req.url || '/';
    requests.push({ method: req.method, url, headers: req.headers, body });

    const send = (status, payload) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(payload));
    };

    if (req.method === 'GET' && url === '/health') {
      return send(200, { ok: true, status: 'ready', engine: 'chunky-mock' });
    }
    if (req.method === 'POST' && url === '/v1/chunky/sessions') {
      const id = `sess_${++sessionSeq}`;
      sessions.set(id, { id, parentId: null, megachunks: [], kbDocs: [], adaptations: [], deleted: false });
      return send(200, { session_id: id });
    }

    const forkMatch = url.match(/^\/v1\/chunky\/sessions\/([^/]+)\/fork$/);
    if (req.method === 'POST' && forkMatch) {
      const parentId = decodeURIComponent(forkMatch[1]);
      if (!sessions.has(parentId) || sessions.get(parentId).deleted) {
        return send(404, { error: `unknown session ${parentId}` });
      }
      const id = `sess_${++sessionSeq}`;
      sessions.set(id, { id, parentId, megachunks: [], kbDocs: [], adaptations: [], deleted: false });
      return send(200, { session_id: id, parent_id: parentId });
    }

    const prefillMatch = url.match(/^\/v1\/chunky\/sessions\/([^/]+)\/prefill_megachunk$/);
    if (req.method === 'POST' && prefillMatch) {
      const sessionId = decodeURIComponent(prefillMatch[1]);
      const sess = sessions.get(sessionId);
      if (!sess || sess.deleted) return send(404, { error: `unknown session ${sessionId}` });
      const megachunkId = `mc_${++megachunkSeq}`;
      let chunksAdded;
      let compressionRatio;
      let encoded;
      if (body?.encoded_megachunk) {
        chunksAdded = body.encoded_megachunk.code_shape[0];
        compressionRatio = 32.0;
        encoded = body.encoded_megachunk;
      } else {
        const traceLen = String(body?.trace_text ?? '').length;
        chunksAdded = Math.max(1, Math.ceil(traceLen / 256));
        compressionRatio = Number((Math.max(1, traceLen / 4) / chunksAdded).toFixed(2));
        encoded = body?.return_tensors ? sampleEncoded(chunksAdded, 64) : undefined;
      }
      sess.megachunks.push({ megachunkId, body, chunksAdded, compressionRatio });
      return send(200, {
        ok: true,
        megachunk_id: megachunkId,
        chunks_added: chunksAdded,
        compression_ratio: compressionRatio,
        ...(encoded && (body?.return_tensors || body?.encoded_megachunk) ? { encoded_megachunk: encoded } : {}),
      });
    }

    const genMatch = url.match(/^\/v1\/chunky\/sessions\/([^/]+)\/generate$/);
    if (req.method === 'POST' && genMatch) {
      const sessionId = decodeURIComponent(genMatch[1]);
      const sess = sessions.get(sessionId);
      if (!sess || sess.deleted) return send(404, { error: `unknown session ${sessionId}` });
      return send(200, {
        text: `reply to: ${body?.user_text ?? ''}`,
        tool_calls: [],
        chunks_generated: Math.min(body?.max_chunks ?? 4, 3),
        stop_reason: 'stop',
        ...(body?.return_tensors ? { encoded_megachunk: sampleEncoded(2, 64) } : {}),
      });
    }

    const kbMatch = url.match(/^\/v1\/chunky\/sessions\/([^/]+)\/kb\/attach$/);
    if (req.method === 'POST' && kbMatch) {
      const sessionId = decodeURIComponent(kbMatch[1]);
      const sess = sessions.get(sessionId);
      if (!sess || sess.deleted) return send(404, { error: `unknown session ${sessionId}` });
      sess.kbDocs.push(...(body?.documents ?? []));
      return send(200, { ok: true, attached: (body?.documents ?? []).length });
    }

    const adaptMatch = url.match(/^\/v1\/chunky\/sessions\/([^/]+)\/adapt\/local$/);
    if (req.method === 'POST' && adaptMatch) {
      const sessionId = decodeURIComponent(adaptMatch[1]);
      const sess = sessions.get(sessionId);
      if (!sess || sess.deleted) return send(404, { error: `unknown session ${sessionId}` });
      sess.adaptations.push(body);
      return send(200, { ok: true, episodes_used: (body?.support_episodes ?? []).length });
    }

    const delMatch = url.match(/^\/v1\/chunky\/sessions\/([^/]+)$/);
    if (req.method === 'DELETE' && delMatch) {
      const sessionId = decodeURIComponent(delMatch[1]);
      const sess = sessions.get(sessionId);
      if (!sess) return send(404, { error: `unknown session ${sessionId}` });
      sess.deleted = true;
      return send(200, { ok: true });
    }

    return send(404, { error: `unhandled ${req.method} ${url}` });
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    endpoint: `http://127.0.0.1:${port}`,
    requests,
    sessions,
    sampleEncoded,
    close: () => new Promise(resolve => {
      server.closeAllConnections?.();
      server.close(resolve);
    }),
  };
}

test('ChunkySessionClient round-trips all chunky session, megachunk, KB and adapt endpoints', async () => {
  const mock = await startMockChunkyServer();
  try {
    const client = new ChunkySessionClient({
      endpoint: `${mock.endpoint}/v1/`,
      apiKey: 'secret-token',
      headers: { 'x-test-client': 'natlang' },
    });
    assert.equal(client.endpoint, mock.endpoint);

    const health = await client.health();
    assert.equal(health.ok, true);

    const created = await client.createSession({ systemPrompt: 'You are a concise coordinator.' });
    assert.equal(created.session_id, 'sess_1');
    assert.equal(mock.requests.at(-1).headers.authorization, 'Bearer secret-token');
    assert.equal(mock.requests.at(-1).headers['x-test-client'], 'natlang');

    const forked = await client.forkSession(created.session_id);
    assert.equal(forked.session_id, 'sess_2');
    assert.equal(forked.parent_id, 'sess_1');

    // Mode 1: Raw trace + parent goal encoding (with return_tensors + write_to_kb)
    const rawPrefill = await client.prefillMegachunk(created.session_id, {
      traceText: 'Step 1: inspected logs -> found timeout in worker pool\nReturn: {"cause":"timeout"}',
      promptText: 'Diagnose production latency spike',
      returnTensors: true,
      writeToKb: true,
    });
    assert.equal(rawPrefill.ok, true);
    assert.equal(rawPrefill.megachunk_id, 'mc_1');
    assert.ok(rawPrefill.chunks_added >= 1);
    assert.ok(rawPrefill.compression_ratio > 0);
    assert.ok(rawPrefill.encoded_megachunk);
    assert.deepEqual(rawPrefill.encoded_megachunk.code_shape, [rawPrefill.chunks_added, 8, 64]);
    assert.equal(rawPrefill.encoded_megachunk.dtype, 'bfloat16');

    const lastRawReq = mock.requests.at(-1).body;
    assert.equal(lastRawReq.trace_text.includes('timeout'), true);
    assert.equal(lastRawReq.prompt_text, 'Diagnose production latency spike');
    assert.equal(lastRawReq.return_tensors, true);
    assert.equal(lastRawReq.write_to_kb, true);

    // Mode 2: Direct base64 latent tensor handoff (~9 KB/megachunk)
    const directPrefill = await client.prefillMegachunk(forked.session_id, {
      encodedMegachunk: rawPrefill.encoded_megachunk,
      writeToKb: false,
    });
    assert.equal(directPrefill.ok, true);
    assert.equal(directPrefill.megachunk_id, 'mc_2');
    assert.equal(directPrefill.chunks_added, rawPrefill.encoded_megachunk.code_shape[0]);
    const lastDirectReq = mock.requests.at(-1).body;
    assert.deepEqual(lastDirectReq.encoded_megachunk, rawPrefill.encoded_megachunk);
    assert.equal(lastDirectReq.write_to_kb, false);
    assert.equal('trace_text' in lastDirectReq, false);

    // Generate
    const gen = await client.generate(created.session_id, { userText: 'Summarize root cause', maxChunks: 4 });
    assert.equal(gen.text, 'reply to: Summarize root cause');
    assert.equal(gen.stop_reason, 'stop');
    assert.equal(gen.chunks_generated, 3);

    // Attach local KB
    const kb = await client.attachLocalKb(created.session_id, [
      { text: 'Service runbook section 4: check worker queue depth', sourceId: 'runbook-4' },
      { text: 'Pool timeout default is 5000ms', source_id: 'config-doc' },
    ]);
    assert.equal(kb.ok, true);
    assert.equal(kb.attached, 2);
    assert.deepEqual(
      mock.sessions.get(created.session_id).kbDocs.map(d => d.source_id),
      ['runbook-4', 'config-doc'],
    );

    // Local adaptation
    const adapt = await client.adaptLocal(created.session_id, {
      taskPrompt: 'Triage latency incidents',
      supportEpisodes: [{ trace: 'checked queue -> scaled pool', reward: 1.0 }],
    });
    assert.equal(adapt.ok, true);
    assert.equal(adapt.episodes_used, 1);

    // Delete sessions
    assert.deepEqual(await client.deleteSession(forked.session_id), { ok: true });
    assert.deepEqual(await client.deleteSession(created.session_id), { ok: true });
    assert.equal(mock.sessions.get(created.session_id).deleted, true);

    // Error handling on deleted session
    await assert.rejects(
      () => client.forkSession(created.session_id),
      error => error instanceof ChunkyClientError && error.code === 'chunky-http-error' && error.status === 404,
    );
  } finally {
    await mock.close();
  }
});

test('formatSubagentTraceForMegachunk strips host system boilerplate and preserves structured trace', () => {
  const formatted = formatSubagentTraceForMegachunk({
    name: 'inspectMetrics',
    definitionId: 'ops/inspectMetrics.nl',
    params: [{ name: 'service', type: 'string', value: 'billing-api' }],
    returns: '{ p99Ms: number; degraded: boolean }',
    instructions: 'Inspect latency metrics for the requested service.',
    turns: [
      {
        turn: 1,
        messages: [
          { role: 'system', content: 'NATLANG_HOST_BOILERPLATE_SHOULD_NOT_APPEAR' },
          { role: 'user', content: 'Check billing-api latency' },
        ],
        reasoning: 'Query p99 latency first',
        toolCalls: [{ name: 'eval', arguments: { code: 'metrics.p99("billing-api")' }, outcome: 'ok', observation: 842 }],
      },
    ],
    outcome: 'done',
    returnValue: { p99Ms: 842, degraded: true },
    hasReturnValue: true,
  });

  assert.equal(formatted.includes('NATLANG_HOST_BOILERPLATE_SHOULD_NOT_APPEAR'), false);
  assert.match(formatted, /\[Subagent\] inspectMetrics\(service: string\) -> \{ p99Ms: number; degraded: boolean \}/);
  assert.match(formatted, /billing-api/);
  assert.match(formatted, /Query p99 latency first/);
  assert.match(formatted, /\[Return\] \(done\)/);
  assert.match(formatted, /"p99Ms":842/);
});

test('ChunkyMegachunkBridge compresses live multi-turn NatLang child subagent into parent chunky session and cleans up on root exit', async () => {
  const mock = await startMockChunkyServer();
  try {
    const receivedTelemetry = [];
    const bridge = new ChunkyMegachunkBridge({
      endpoint: mock.endpoint,
      writeToKb: true,
      returnTensors: true,
      onMegachunk: telemetry => receivedTelemetry.push(telemetry),
    });

    const childFn = defineNatlang(
      '---\nargs:\n  incident: string\nreturns: "{ subsystem: string; code: number }"\n---\nRun two diagnostic steps to determine the failing subsystem and its error code.\n',
      { name: 'investigate' },
    );

    const parentFn = defineNatlang(
      '---\nargs:\n  incident: string\nreturns: string\n---\nTriage the production incident by delegating deep inspection to the investigate subagent.\n',
      { name: 'triage' },
    );

    // Deterministic multi-turn scripted model driver for both parent and child invocations.
    const turnCounters = new Map();
    const driver = async request => {
      const invId = request.invocation_id || 'unknown';
      const turn = (turnCounters.get(invId) ?? 0) + 1;
      turnCounters.set(invId, turn);
      const opening = request.messages.map(m => String(m.content ?? '')).join('\n');

      if (opening.includes('Run two diagnostic steps')) {
        if (turn === 1) {
          return {
            text: 'Checking shard logs.',
            calls: [['eval', { code: 'const latency = 910; ({ latency, shard: "payments-db-02" })' }]],
          };
        }
        if (turn === 2) {
          return {
            text: 'Correlating error code from shard status.',
            calls: [['eval', { code: 'const code = 504; ({ subsystem: "payments-db", code })' }]],
          };
        }
        return {
          text: 'Returning structured diagnosis.',
          calls: [['return_result', { status: 'success', value: { subsystem: 'payments-db', code: 504 } }]],
        };
      }

      // Parent root call invokes the child subagent via host service helper.
      if (turn === 1) {
        return {
          text: 'Delegating to investigate subagent.',
          calls: [['eval', { finish: true, code: 'const diag = await subagents.investigate(incident); return `${diag.subsystem}:${diag.code}`;' }]],
        };
      }
      return {
        text: 'Done',
        calls: [['return_result', { status: 'success', value: 'fallback' }]],
      };
    };

    const traces = [];
    const runtime = createNatlangRuntime({
      calls: false,
      model: { driver, id: 'scripted-chunky-test', maxTurns: 10 },
      services: {
        subagents: {
          investigate: incident => childFn(incident),
        },
      },
      trace: trace => traces.push(trace),
      chunkyBridge: bridge,
    });

    const result = await runtime.run(() => parentFn('checkout-504-spike'));
    assert.equal(result, 'payments-db:504');

    // Verify child megachunk was compressed into the parent's chunky session.
    assert.equal(receivedTelemetry.length, 1);
    const telemetry = receivedTelemetry[0];
    assert.equal(telemetry.child_name, 'investigate');
    assert.equal(telemetry.handoff_mode, 'trace_encode');
    assert.equal(telemetry.write_to_kb, true);
    assert.equal(telemetry.megachunk_id, 'mc_1');
    assert.ok(telemetry.chunks_added >= 1);
    assert.ok(telemetry.compression_ratio > 0);
    assert.ok(telemetry.encoded_megachunk);
    assert.equal(telemetry.encoded_megachunk.dtype, 'bfloat16');

    // Verify exact wire payload sent to /prefill_megachunk had parent goal + multi-turn child trace.
    const prefillReq = mock.requests.find(r => r.url.endsWith('/prefill_megachunk'));
    assert.ok(prefillReq);
    assert.match(prefillReq.body.prompt_text, /Triage the production incident/);
    assert.match(prefillReq.body.prompt_text, /checkout-504-spike/);
    assert.match(prefillReq.body.trace_text, /\[Subagent\] investigate\(incident: string\)/);
    assert.match(prefillReq.body.trace_text, /payments-db-02/);
    assert.match(prefillReq.body.trace_text, /"subsystem":"payments-db"/);
    assert.equal(prefillReq.body.write_to_kb, true);
    assert.equal(prefillReq.body.return_tensors, true);

    // Verify trace telemetry on both child and parent traces.
    const childTrace = traces.find(t => t.name === 'investigate');
    const parentTrace = traces.find(t => t.name === 'triage');
    assert.ok(childTrace.events.some(e => e.kind === 'chunky_megachunk_prefill' && e.megachunk_id === 'mc_1'));
    assert.ok(parentTrace.events.some(e => e.kind === 'chunky_megachunk_received' && e.megachunk_id === 'mc_1'));
    assert.equal(bridge.megachunksForParent(parentTrace.callId).length, 1);

    // Verify all created/forked sessions (parent + child) were cleanly deleted on completion!
    const deleteReqs = mock.requests.filter(r => r.method === 'DELETE');
    assert.equal(deleteReqs.length, mock.sessions.size);
    assert.equal(mock.sessions.get(telemetry.parent_session_id).deleted, true);
    assert.equal(bridge.activeSessions().size, 0);

    // Also verify direct encoded_megachunk tensor handoff path on ChunkyMegachunkBridge.
    const directBridge = new ChunkyMegachunkBridge({ endpoint: mock.endpoint, writeToKb: false });
    const latent = mock.sampleEncoded(2, 64);
    directBridge.registerChildEncodedMegachunk('child-latent-1', latent);
    const directTelemetry = await directBridge.onChildComplete({
      callId: 'child-latent-1',
      parentCallId: 'parent-latent-1',
      taskId: 'task-1',
      definitionId: 'child:latent',
      name: 'latentChild',
      instructions: 'Produce latent summary.',
      params: [],
      returns: 'string',
      outcome: 'done',
      detail: 'done',
      returnValue: 'ok',
      hasReturnValue: true,
      events: [],
    });
    assert.equal(directTelemetry.handoff_mode, 'encoded_tensor');
    assert.equal(directTelemetry.chunks_added, 2);
    assert.equal(directTelemetry.encoded_megachunk.dtype, 'bfloat16');
    const directReq = mock.requests.filter(r => r.url.endsWith('/prefill_megachunk')).at(-1);
    assert.deepEqual(directReq.body.encoded_megachunk, latent);
    await directBridge.close();
  } finally {
    await mock.close();
  }
});

test('ChunkySessionClient and ChunkyMegachunkBridge accept live Chunky rolling.codes.v1 payloads without pooled_b64/pooled_shape', async () => {
  const mock = await startMockChunkyServer();
  try {
    const client = new ChunkySessionClient({ endpoint: mock.endpoint });
    const created = await client.createSession();
    const rawBuf = Buffer.alloc(3 * 8 * 64 * 2, 0x3c);
    const rollingPayload = {
      format: 'rolling.codes.v1',
      code_b64: rawBuf.toString('base64'),
      code_shape: [3, 8, 64],
      dtype: 'bfloat16',
      byte_size: rawBuf.byteLength,
    };
    const res = await client.prefillMegachunk(created.session_id, {
      encodedMegachunk: rollingPayload,
      writeToKb: false,
    });
    assert.equal(res.ok, true);
    assert.equal(res.chunks_added, 3);
    assert.equal(res.encoded_megachunk.format, 'rolling.codes.v1');
    assert.equal(res.encoded_megachunk.pooled_b64, undefined);
    assert.equal(res.encoded_megachunk.byte_size, rawBuf.byteLength);

    const bridge = new ChunkyMegachunkBridge({ endpoint: mock.endpoint });
    bridge.registerChildEncodedMegachunk('child-rolling-1', rollingPayload);
    const telemetry = await bridge.onChildComplete({
      callId: 'child-rolling-1',
      parentCallId: 'parent-rolling-1',
      taskId: 'task-rolling',
      definitionId: 'child:rolling',
      name: 'rollingChild',
      instructions: 'Compress rolling codes.',
      params: [],
      returns: 'string',
      outcome: 'done',
      detail: 'done',
      returnValue: 'ok',
      hasReturnValue: true,
      events: [],
    });
    assert.equal(telemetry.handoff_mode, 'encoded_tensor');
    assert.equal(telemetry.chunks_added, 3);
    assert.equal(telemetry.encoded_megachunk.format, 'rolling.codes.v1');
    assert.equal(telemetry.encoded_megachunk.byte_size, rawBuf.byteLength);
    assert.equal(telemetry.encoded_megachunk.pooled_bytes_b64, undefined);
    assert.equal(telemetry.encoded_megachunk.pooled_shape, undefined);
    await bridge.close();
    await client.deleteSession(created.session_id);
  } finally {
    await mock.close();
  }
});

test('Zero behavioral impact or HTTP traffic when NATLANG_CHUNKY_URL is unset', async () => {
  const mock = await startMockChunkyServer();
  try {
    assert.equal(createChunkyMegachunkBridgeFromEnv({}), undefined);
    assert.equal(
      createChunkyMegachunkBridgeFromEnv({ NATLANG_CHUNKY_URL: mock.endpoint, NATLANG_CHUNKY_BRIDGE: '0' }),
      undefined,
    );
    const envBridge = createChunkyMegachunkBridgeFromEnv({
      NATLANG_CHUNKY_URL: mock.endpoint,
      NATLANG_CHUNKY_WRITE_TO_KB: '1',
    });
    assert.ok(envBridge instanceof ChunkyMegachunkBridge);
    assert.equal(envBridge.client.endpoint, mock.endpoint);

    // Run a parent -> child call with NO chunkyBridge configured.
    const childFn = defineNatlang(
      '---\nargs:\n  x: number\nreturns: number\n---\nDouble x.\n',
      { name: 'double' },
    );
    const parentFn = defineNatlang(
      '---\nargs:\n  x: number\nreturns: number\n---\nCall double(x) and add 1.\n',
      { name: 'compute' },
    );

    const driver = async request => {
      const text = request.messages.map(m => String(m.content ?? '')).join('\n');
      if (text.includes('Double x.')) {
        return { text: '', calls: [['eval', { finish: true, code: 'return x * 2;' }]] };
      }
      return { text: '', calls: [['eval', { finish: true, code: 'return (await helpers.double(x)) + 1;' }]] };
    };

    const traces = [];
    const runtime = createNatlangRuntime({
      calls: false,
      model: { driver, id: 'plain-runtime', maxTurns: 10 },
      services: { helpers: { double: x => childFn(x) } },
      trace: trace => traces.push(trace),
    });

    const out = await runtime.run(() => parentFn(20));
    assert.equal(out, 41);
    assert.equal(mock.requests.length, 0);
    for (const t of traces) {
      assert.equal(t.events.some(e => String(e.kind).startsWith('chunky_')), false);
    }
  } finally {
    await mock.close();
  }
});
