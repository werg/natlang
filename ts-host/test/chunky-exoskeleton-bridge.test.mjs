import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const DIST_ROOT = process.env.NATLANG_W4_DIST || path.resolve(import.meta.dirname, '../dist');
const importMod = rel => import(pathToFileURL(path.join(DIST_ROOT, rel)).href);

const {
  ChunkyClientError,
  ChunkySessionClient,
} = await importMod('model/chunky-client.js');
const { ChunkyMegachunkBridge } = await importMod('model/chunky-megachunk-bridge.js');
const { createChunkyDriver } = await importMod('model/chunky-driver.js');
const { createNatlangRuntime, defineNatlang } = await importMod('index.js');

/** Full-protocol mock Chunky server supporting sessions, O(1) forks, megachunks, KB query/promote/calibrate & /v1/natlang/score. */
async function startMockExoskeletonServer() {
  const requests = [];
  const sessions = new Map();
  const durableBanks = new Map();
  let sessionSeq = 0;
  let mcSeq = 0;

  const sampleEncoded = (chunks = 2, dim = 64) => ({
    format: 'rolling.codes.v1',
    code_b64: Buffer.alloc(chunks * 8 * dim * 2, 0x2a).toString('base64'),
    code_shape: [chunks, 8, dim],
    pooled_b64: Buffer.alloc(chunks * dim * 2, 0x1b).toString('base64'),
    pooled_shape: [chunks, dim],
    dtype: 'bfloat16',
    byte_size: chunks * 8 * dim * 2 + chunks * dim * 2,
  });

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString('utf8');
    const body = raw ? JSON.parse(raw) : {};
    const url = req.url || '/';
    requests.push({ method: req.method, url, body });

    const send = (status, payload) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(payload));
    };

    if (req.method === 'GET' && url === '/health') {
      return send(200, { ok: true, status: 'ok', jacobi_lock_prob: 0.92 });
    }

    if (req.method === 'POST' && url === '/v1/natlang/score') {
      const options = Array.isArray(body.options) ? body.options : [];
      // Deterministic log-prob scoring preferring "approve" or shorter options
      const log_probs = options.map((opt, idx) => (
        String(opt).includes('approve') ? -0.15 : -1.2 - idx * 0.3
      ));
      const tokens = options.map(opt => Math.max(1, String(opt).split(/\s+/).length));
      const maxLp = Math.max(...log_probs);
      const exps = log_probs.map(lp => Math.exp(lp - maxLp));
      const sum = exps.reduce((a, b) => a + b, 0);
      return send(200, {
        log_probs,
        tokens,
        prompt_tokens: 18,
        chosen: log_probs.indexOf(maxLp),
        probabilities: exps.map(e => e / sum),
        model: 'chunky-mock',
      });
    }

    if (req.method === 'POST' && url === '/v1/chunky/sessions') {
      const id = `sess_${++sessionSeq}`;
      const baseRecords = body.kb_id && durableBanks.has(body.kb_id)
        ? [...durableBanks.get(body.kb_id)]
        : [];
      sessions.set(id, {
        id,
        parentId: null,
        kbId: body.kb_id ?? null,
        family: body.family ?? null,
        sourceId: body.source_id ?? null,
        taskId: body.task_id ?? null,
        localRecords: [],
        sharedRecords: baseRecords,
        turns: [],
        deleted: false,
      });
      return send(200, { session_id: id, kb_attached: baseRecords.length > 0, chunks_committed: 1 });
    }

    const forkMatch = url.match(/^\/v1\/chunky\/sessions\/([^/]+)\/fork$/);
    if (req.method === 'POST' && forkMatch) {
      const parentId = decodeURIComponent(forkMatch[1]);
      const parent = sessions.get(parentId);
      if (!parent || parent.deleted) return send(404, { error: 'unknown parent' });
      const id = `sess_${++sessionSeq}`;
      sessions.set(id, {
        id,
        parentId,
        kbId: parent.kbId,
        family: body.family ?? parent.family,
        sourceId: body.source_id ?? parent.sourceId,
        taskId: body.task_id ?? parent.taskId,
        localRecords: [...parent.localRecords],
        sharedRecords: [...parent.sharedRecords],
        turns: [],
        deleted: false,
      });
      return send(200, {
        session_id: id,
        parent_id: parentId,
        chunks_committed: 1,
        task_id: body.task_id ?? parent.taskId,
        family: body.family ?? parent.family,
      });
    }

    const prefillMatch = url.match(/^\/v1\/chunky\/sessions\/([^/]+)\/prefill_megachunk$/);
    if (req.method === 'POST' && prefillMatch) {
      const sid = decodeURIComponent(prefillMatch[1]);
      const sess = sessions.get(sid);
      if (!sess || sess.deleted) return send(404, { error: 'unknown session' });
      const mcId = `mc_${++mcSeq}`;
      if (body.write_to_kb) {
        sess.localRecords.push({
          record_id: sess.localRecords.length,
          source_id: `session:${sid}`,
          task_id: sess.taskId ?? mcId,
          group_id: sess.family ?? '',
          text: String(body.trace_text ?? ''),
        });
      }
      return send(200, {
        ok: true,
        megachunk_id: mcId,
        chunks_added: body.encoded_megachunk ? body.encoded_megachunk.code_shape[0] : 1,
        compression_ratio: 12.5,
        ...(body.return_tensors || body.encoded_megachunk
          ? { encoded_megachunk: body.encoded_megachunk ?? sampleEncoded(1, 64) }
          : {}),
      });
    }

    const genMatch = url.match(/^\/v1\/chunky\/sessions\/([^/]+)\/generate$/);
    if (req.method === 'POST' && genMatch) {
      const sid = decodeURIComponent(genMatch[1]);
      const sess = sessions.get(sid);
      if (!sess || sess.deleted) return send(404, { error: 'unknown session' });
      if (body.user_text && body.tool_response) {
        return send(400, { error: 'Pass one observation at a time' });
      }
      sess.turns.push(body);
      const isToolTurn = Boolean(body.tool_response);
      const toolCalls = !isToolTurn && String(body.user_text ?? '').includes('USE_TOOL')
        ? [{ function: { name: 'eval', arguments: JSON.stringify({ code: '2 + 2' }) } }]
        : [];
      return send(200, {
        text: isToolTurn
          ? `Tool ${body.tool_name} observed: ${body.tool_response}`
          : `Generated for: ${body.user_text ?? ''}`,
        tool_calls: toolCalls,
        token_ids: [10, 11, 12, 13],
        chunks_generated: 1,
        stop_reason: toolCalls.length ? 'tool_calls' : 'stop',
        jacobi_iters: 2,
        jacobi_locked_frac: 0.75,
        kb_telemetry: { kb_hits: 3, mean_top1_score: 0.84, chunks: 1 },
        ...(body.return_tensors || body.compress_to_megachunk ? { encoded_megachunk: sampleEncoded(2, 64) } : {}),
      });
    }

    const queryMatch = url.match(/^\/v1\/chunky\/sessions\/([^/]+)\/kb\/query$/);
    if (req.method === 'POST' && queryMatch) {
      const sid = decodeURIComponent(queryMatch[1]);
      const sess = sessions.get(sid);
      if (!sess || sess.deleted) return send(404, { error: 'unknown session' });
      const pool = [...sess.localRecords, ...sess.sharedRecords];
      const hits = pool.slice(0, body.top_k ?? 6).map((rec, i) => ({
        record_id: rec.record_id ?? i,
        ngram_order: 2,
        score: Number((0.91 - i * 0.05).toFixed(3)),
        admitted: true,
        source_id: rec.source_id ?? 'durable_ops',
        group_id: rec.group_id ?? 'ops',
        task_id: rec.task_id ?? 'prior_verified',
        source_chunk_idx: 0,
        content_hash: 'abc123',
        ...(rec.snippet ? { snippet: rec.snippet } : {}),
      }));
      return send(200, {
        ok: true,
        session_id: sid,
        hits,
        telemetry: {
          kb_hits: hits.length,
          admitted_hits: hits.length,
          mean_top1_score: hits[0]?.score ?? 0,
          total_records: pool.length,
        },
      });
    }

    const promoteMatch = url.match(/^\/v1\/chunky\/sessions\/([^/]+)\/kb\/promote$/);
    if (req.method === 'POST' && promoteMatch) {
      const sid = decodeURIComponent(promoteMatch[1]);
      const sess = sessions.get(sid);
      if (!sess || sess.deleted) return send(404, { error: 'unknown session' });
      const target = body.target_kb_id ?? 'global';
      const existing = durableBanks.get(target) ?? [];
      const promoted = sess.localRecords.map(r => ({ ...r, task_id: body.task_id ?? r.task_id }));
      durableBanks.set(target, [...existing, ...promoted]);
      return send(200, {
        ok: true,
        session_id: sid,
        promoted_records: promoted.length,
        target_kb_id: target,
        target_total_records: durableBanks.get(target).length,
      });
    }

    const calMatch = url.match(/^\/v1\/chunky\/sessions\/([^/]+)\/kb\/calibrate$/);
    if (req.method === 'POST' && calMatch) {
      const sid = decodeURIComponent(calMatch[1]);
      return send(200, {
        ok: true,
        session_id: sid,
        calibrated: true,
        thresholds: { '1': 0.42, '2': 0.51 },
        report: { num_neg_queries: 128 },
      });
    }

    const delMatch = url.match(/^\/v1\/chunky\/sessions\/([^/]+)$/);
    if (req.method === 'DELETE' && delMatch) {
      const sid = decodeURIComponent(delMatch[1]);
      const sess = sessions.get(sid);
      if (!sess) return send(404, { error: 'unknown session' });
      sess.deleted = true;
      return send(200, { ok: true, session_id: sid, deleted: true });
    }

    return send(404, { error: `unhandled ${req.method} ${url}` });
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    endpoint: `http://127.0.0.1:${port}`,
    requests,
    sessions,
    durableBanks,
    close: () => new Promise(resolve => {
      server.closeAllConnections?.();
      server.close(resolve);
    }),
  };
}

test('ChunkySessionClient supports toolResponse-only generate, session metadata, kb telemetry, queryKb/promoteKb/calibrateKb/scoreOptions', async () => {
  const mock = await startMockExoskeletonServer();
  try {
    const client = new ChunkySessionClient({ endpoint: mock.endpoint });
    const created = await client.createSession({
      systemPrompt: 'Coordinate tasks.',
      kbId: 'ops_kb',
      family: 'prod_triage',
      sourceId: 'src_alpha',
      taskId: 'task_root',
    });
    const createReq = mock.requests.at(-1).body;
    assert.equal(createReq.kb_id, 'ops_kb');
    assert.equal(createReq.family, 'prod_triage');
    assert.equal(createReq.source_id, 'src_alpha');
    assert.equal(createReq.task_id, 'task_root');

    // Tool-response-only generate (no userText!)
    const genTool = await client.generate(created.session_id, {
      toolResponse: '{"status":"ok"}',
      toolName: 'check_health',
      maxTokens: 64,
      jacobiLockProb: 0.9,
    });
    const toolReq = mock.requests.at(-1).body;
    assert.equal('user_text' in toolReq, false);
    assert.equal(toolReq.tool_response, '{"status":"ok"}');
    assert.equal(toolReq.tool_name, 'check_health');
    assert.equal(toolReq.max_tokens, 64);
    assert.equal(toolReq.jacobi_lock_prob, 0.9);
    assert.equal(genTool.kb_telemetry.kb_hits, 3);
    assert.equal(genTool.jacobi_iters, 2);
    assert.equal(genTool.jacobi_locked_frac, 0.75);

    // Reject both userText and toolResponse
    await assert.rejects(
      () => client.generate(created.session_id, { userText: 'hi', toolResponse: 'obs' }),
      err => err instanceof ChunkyClientError && err.code === 'chunky-invalid-request',
    );

    // Fork forwarding task_id & family
    const forked = await client.forkSession(created.session_id, { taskId: 'task_child', family: 'sub_family' });
    assert.equal(forked.parent_id, created.session_id);
    assert.equal(forked.task_id, 'task_child');
    assert.equal(forked.family, 'sub_family');

    // KB query, promote, calibrate & scoreOptions
    await client.prefillMegachunk(created.session_id, { traceText: 'Verified memory fact', promptText: 'Goal', writeToKb: true });
    const q = await client.queryKb(created.session_id, { queryText: 'memory fact', topK: 4 });
    assert.equal(q.ok, true);
    assert.equal(q.hits.length, 1);

    const cal = await client.calibrateKb(created.session_id, { targetNegHitRate: 0.05 });
    assert.equal(cal.calibrated, true);

    const promo = await client.promoteKb(created.session_id, { targetKbId: 'ops_kb', taskId: 'task_root' });
    assert.equal(promo.promoted_records, 1);
    assert.equal(promo.target_total_records, 1);

    const scored = await client.scoreOptions({
      messages: [{ role: 'user', content: 'Approve deploy?' }],
      options: ['reject', 'approve'],
    });
    assert.equal(scored.log_probs.length, 2);
    assert.equal(scored.chosen, 1);
  } finally {
    await mock.close();
  }
});

test('createChunkyDriver runs stateful turns, tool responses, /v1/natlang/score decide, O(1) fork, and encoded_megachunk handoff', async () => {
  const mock = await startMockExoskeletonServer();
  try {
    const bridge = new ChunkyMegachunkBridge({ endpoint: mock.endpoint, kbId: 'ops_kb', family: 'triage' });
    const driver = createChunkyDriver({
      endpoint: mock.endpoint,
      bridge,
      kbId: 'ops_kb',
      family: 'triage',
      returnTensors: true,
    });

    // Turn 1: user message -> tool call + encoded_megachunk registered on bridge
    const turn1 = await driver({
      invocation_id: 'inv_child_1',
      messages: [
        { role: 'system', content: 'Be precise.' },
        { role: 'user', content: 'Please USE_TOOL to calculate.' },
      ],
      tools: [{ function: { name: 'eval' } }],
      seed: null,
      max_tokens: 128,
    });
    assert.deepEqual(turn1.calls, [['eval', { code: '2 + 2' }]]);
    assert.equal(turn1.transport_provenance.backend, 'chunky');
    assert.equal(turn1.transport_provenance.jacobi_iters, 2);
    assert.equal(turn1.transport_provenance.encoded_megachunk_returned, true);

    // Turn 2: appended tool message sends tool_response + tool_name (no user_text!) on the SAME session
    const turn2 = await driver({
      invocation_id: 'inv_child_1',
      messages: [
        { role: 'system', content: 'Be precise.' },
        { role: 'user', content: 'Please USE_TOOL to calculate.' },
        { role: 'assistant', content: turn1.text },
        { role: 'tool', name: 'eval', content: '4' },
      ],
      tools: [{ function: { name: 'eval' } }],
      seed: null,
      max_tokens: 64,
    });
    const lastGenReq = mock.requests.filter(r => r.url.endsWith('/generate')).at(-1);
    assert.equal(lastGenReq.body.tool_response, '4');
    assert.equal(lastGenReq.body.tool_name, 'eval');
    assert.equal('user_text' in lastGenReq.body, false);
    assert.match(turn2.text, /Tool eval observed: 4/);

    // O(1) fork shares parent prefix
    const forkedSid = await driver.forkSession('inv_child_1', 'inv_grandchild_1', { taskId: 'sub_99' });
    assert.ok(forkedSid);
    assert.equal(bridge.getSessionId('inv_grandchild_1'), forkedSid);

    // Native decide via /v1/natlang/score
    const scores = await driver.decide({
      invocation_id: 'inv_child_1',
      messages: [{ role: 'user', content: 'Decision?' }],
      options: ['deny', 'approve'],
    });
    assert.equal(scores.log_probs.length, 2);
    assert.ok(scores.log_probs[1] > scores.log_probs[0]);

    // Direct encoded_megachunk handoff picked up automatically by bridge.onChildComplete!
    const handoffTelemetry = await bridge.onChildComplete({
      callId: 'inv_child_1',
      parentCallId: 'inv_parent_1',
      taskId: 't_1',
      definitionId: 'fn:child',
      name: 'child',
      instructions: 'Do math',
      params: [],
      returns: 'number',
      outcome: 'done',
      detail: 'done',
      returnValue: 4,
      hasReturnValue: true,
      events: [],
    });
    assert.equal(handoffTelemetry.handoff_mode, 'encoded_tensor');

    await driver.close();
    await bridge.close();
  } finally {
    await mock.close();
  }
});

test('Live NatLang runtime exoskeleton: forks child with task_id+family, queries KB into parent handoff, promotes ONLY verified completions before delete', async () => {
  const mock = await startMockExoskeletonServer();
  // Seed durable KB so root invocation gets live Chunky differentiable KB hits on start!
  mock.durableBanks.set('ops_durable', [
    { record_id: 7, source_id: 'runbook_504', group_id: 'checkout', task_id: 'prior_incident_1', snippet: 'Check checkout-api DB pool saturation on 504 spikes.' },
  ]);

  try {
    const promotedEvents = [];
    const bridge = new ChunkyMegachunkBridge({
      endpoint: mock.endpoint,
      kbId: 'ops_durable',
      family: 'checkout_ops',
      writeToKb: true,
      promoteOnVerified: true,
      onMegachunk: telemetry => {
        bridge.markInvocationVerified(telemetry.parent_call_id);
      },
      onKbPromote: (callId, resp) => promotedEvents.push({ callId, resp }),
    });

    const childFn = defineNatlang(
      '---\nargs:\n  svc: string\nreturns: string\n---\nInspect service logs.\n',
      { name: 'inspectSvc' },
    );
    const parentFn = defineNatlang(
      '---\nargs:\n  svc: string\nreturns: string\n---\nTriage incident using inspectSvc.\n',
      { name: 'triageRoot' },
    );

    const seenParentPrompts = [];
    const driver = async request => {
      const fullPrompt = request.messages.map(m => String(m.content ?? '')).join('\n');
      if (fullPrompt.includes('Inspect service logs.')) {
        return {
          text: 'Found timeout.',
          calls: [['return_result', { status: 'success', value: 'timeout-504' }]],
        };
      }
      seenParentPrompts.push(fullPrompt);
      return {
        text: 'Delegating to child.',
        calls: [['eval', { finish: true, code: 'return await sub.inspectSvc(svc);' }]],
      };
    };

    const traces = [];
    const runtime = createNatlangRuntime({
      calls: false,
      model: { driver, id: 'exo-test', maxTurns: 6 },
      services: { sub: { inspectSvc: svc => childFn(svc) } },
      trace: t => traces.push(t),
      chunkyBridge: bridge,
    });

    const out = await runtime.run(() => parentFn('checkout-api'));
    assert.equal(out, 'timeout-504');

    // 1. Child invocation actually called /fork passing task_id & family!
    const forkReqs = mock.requests.filter(r => r.url.endsWith('/fork'));
    assert.equal(forkReqs.length, 1);
    assert.ok(forkReqs[0].body.task_id);
    assert.equal(forkReqs[0].body.family, 'checkout_ops');

    // 2. Root invocation called /kb/query and surfaced live Chunky KB hits into parent prompt + trace!
    const queryReqs = mock.requests.filter(r => r.url.endsWith('/kb/query'));
    assert.ok(queryReqs.length >= 1);
    const parentTrace = traces.find(t => t.name === 'triageRoot');
    assert.ok(parentTrace.events.some(e => e.kind === 'chunky_kb_query'));
    assert.ok(
      seenParentPrompts.some(p => p.includes('[Chunky Differentiable KB Hits]') && p.includes('runbook_504')),
      'Parent prompt must surface live Chunky differentiable KB hits',
    );

    // 3. Verified completion called /kb/promote BEFORE DELETE on the parent session!
    const promoteIdx = mock.requests.findIndex(r => r.url.endsWith('/kb/promote'));
    assert.ok(promoteIdx >= 0, 'Expected /kb/promote on verified completion');
    const promotedSessionId = mock.requests[promoteIdx].url.match(/sessions\/([^/]+)\/kb\/promote/)[1];
    const deleteParentIdx = mock.requests.findIndex(
      r => r.method === 'DELETE' && r.url.endsWith(`/sessions/${promotedSessionId}`),
    );
    assert.ok(deleteParentIdx > promoteIdx, 'promoteKb MUST happen BEFORE deleteSession!');
    assert.ok(promotedEvents.some(e => e.resp.promoted_records >= 1));

    // 4. Failed invocation does NOT promote unverified session-local KB records!
    const promoteCountBefore = mock.requests.filter(r => r.url.endsWith('/kb/promote')).length;
    await bridge.ensureSession('failed_call_1');
    bridge.markSessionKbWritten('failed_call_1');
    await bridge.onInvocationEnd('failed_call_1', null, { outcome: 'failed', verified: false });
    const promoteCountAfter = mock.requests.filter(r => r.url.endsWith('/kb/promote')).length;
    assert.equal(promoteCountAfter, promoteCountBefore);
    assert.equal(bridge.getSessionId('failed_call_1'), undefined);
  } finally {
    await mock.close();
  }
});
