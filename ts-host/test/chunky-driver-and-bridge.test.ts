import assert from 'node:assert/strict';
import http from 'node:http';
import { registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// Allow Node 24 to execute `../src/**/*.ts` directly (including TS parameter properties)
// without rebuilding `ts-host/dist`.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith('./') || specifier.startsWith('../'))
      && specifier.endsWith('.js')
      && context.parentURL
      && context.parentURL.includes('/ts-host/')
    ) {
      const candidateUrl = new URL(specifier.slice(0, -3) + '.ts', context.parentURL);
      if (existsSync(fileURLToPath(candidateUrl))) {
        return { url: candidateUrl.href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith('.ts') && url.includes('/ts-host/src/')) {
      const filename = fileURLToPath(url);
      const source = readFileSync(filename, 'utf8');
      const transpiled = ts.transpileModule(source, {
        fileName: filename,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
        },
      });
      return { format: 'module', source: transpiled.outputText, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const modelIndex = await import('../src/model/index.js');
const rootIndex = await import('../src/index.js');
const {
  ChunkySessionClient,
  ChunkyMegachunkBridge,
  createChunkyDriver,
  createChunkyMegachunkBridgeFromEnv,
  resolveModelChoice,
  loadModelConfiguration,
  executorIdentityForChoice,
} = modelIndex;
const {
  createNatlangRuntime,
  defineNatlang,
  natlangRuntime,
} = rootIndex;

interface MockServerOptions {
  kbHitText?: string;
  seedGlobalKb?: boolean;
}

async function startMockChunkyServer(opts: MockServerOptions = {}) {
  const requests: Array<{ method: string; url: string; headers: http.IncomingHttpHeaders; body: Record<string, unknown> }> = [];
  const sessions = new Map<string, {
    id: string;
    parentId: string | null;
    systemPrompt: string | null;
    kbId: string | null;
    family: string | null;
    localRecords: Array<Record<string, unknown>>;
    sharedRecords: Array<Record<string, unknown>>;
    deleted: boolean;
  }>();
  const durableBanks = new Map<string, Array<Record<string, unknown>>>();
  const globalRecords: Array<Record<string, unknown>> = opts.seedGlobalKb
    ? [{ record_id: 42, source_id: 'global_runbook', group_id: 'ops', task_id: 'seed_1', ...(opts.kbHitText ? { text: opts.kbHitText } : {}) }]
    : [];
  let sessionSeq = 0;
  let mcSeq = 0;

  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks).toString('utf8');
    const body = raw ? JSON.parse(raw) as Record<string, unknown> : {};
    const url = req.url || '/';
    requests.push({ method: req.method || 'GET', url, headers: req.headers, body });

    const send = (status: number, payload: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(payload));
    };

    if (req.method === 'GET' && url === '/health') {
      return send(200, { ok: true, status: 'ok', model: 'chunky-test' });
    }

    if (req.method === 'POST' && url === '/v1/natlang/score') {
      const options = Array.isArray(body.options) ? body.options as string[] : [];
      const log_probs = options.map((opt, idx) => (String(opt).includes('approve') ? -0.1 : -1.5 - idx * 0.2));
      return send(200, {
        log_probs,
        tokens: options.map(() => 1),
        prompt_tokens: 14,
        chosen: log_probs.indexOf(Math.max(...log_probs)),
      });
    }

    if (req.method === 'POST' && url === '/v1/chunky/sessions') {
      const id = `sess_${++sessionSeq}`;
      const kbId = typeof body.kb_id === 'string' ? body.kb_id : null;
      const shared = kbId ? [...(durableBanks.get(kbId) ?? [])] : [...globalRecords];
      sessions.set(id, {
        id,
        parentId: null,
        systemPrompt: typeof body.system_prompt === 'string' ? body.system_prompt : null,
        kbId,
        family: typeof body.family === 'string' ? body.family : null,
        localRecords: [],
        sharedRecords: shared,
        deleted: false,
      });
      return send(200, { session_id: id, kb_attached: shared.length > 0, chunks_committed: body.system_prompt ? 1 : 0 });
    }

    const forkMatch = url.match(/^\/v1\/chunky\/sessions\/([^/]+)\/fork$/);
    if (req.method === 'POST' && forkMatch) {
      const parentId = decodeURIComponent(forkMatch[1]!);
      const parent = sessions.get(parentId);
      if (!parent || parent.deleted) return send(404, { error: 'unknown parent' });
      const id = `sess_${++sessionSeq}`;
      sessions.set(id, {
        id,
        parentId,
        systemPrompt: null,
        kbId: parent.kbId,
        family: typeof body.family === 'string' ? body.family : parent.family,
        localRecords: [...parent.localRecords],
        sharedRecords: [...parent.sharedRecords],
        deleted: false,
      });
      return send(200, { session_id: id, parent_id: parentId, chunks_committed: 1 });
    }

    const prefillMatch = url.match(/^\/v1\/chunky\/sessions\/([^/]+)\/prefill_megachunk$/);
    if (req.method === 'POST' && prefillMatch) {
      const sid = decodeURIComponent(prefillMatch[1]!);
      const sess = sessions.get(sid);
      if (!sess || sess.deleted) return send(404, { error: 'unknown session' });
      const mcId = `mc_${++mcSeq}`;
      if (body.write_to_kb) {
        sess.localRecords.push({
          record_id: sess.localRecords.length,
          source_id: body.source_id ?? `session:${sid}`,
          task_id: body.task_id ?? mcId,
          group_id: body.group_id ?? '',
        });
      }
      return send(200, { ok: true, megachunk_id: mcId, chunks_added: 1, compression_ratio: 10.0 });
    }

    const attachMatch = url.match(/^\/v1\/chunky\/sessions\/([^/]+)\/kb\/attach$/);
    if (req.method === 'POST' && attachMatch) {
      const sid = decodeURIComponent(attachMatch[1]!);
      const sess = sessions.get(sid);
      if (!sess || sess.deleted) return send(404, { error: 'unknown session' });
      const docs = Array.isArray(body.documents) ? body.documents as Array<Record<string, unknown>> : [];
      if (body.replace) sess.localRecords = [];
      for (const d of docs) sess.localRecords.push(d);
      return send(200, { ok: true, documents_indexed: docs.length, local_kb_records: sess.localRecords.length });
    }

    const genMatch = url.match(/^\/v1\/chunky\/sessions\/([^/]+)\/generate$/);
    if (req.method === 'POST' && genMatch) {
      const sid = decodeURIComponent(genMatch[1]!);
      const sess = sessions.get(sid);
      if (!sess || sess.deleted) return send(404, { error: 'unknown session' });
      const msgText = Array.isArray(body.messages)
        ? (body.messages as Array<{ content?: unknown }>).map(m => String(m.content ?? '')).join('\n')
        : '';
      const userText = typeof body.user_text === 'string' ? body.user_text : msgText;
      if (userText.includes('RETURN_SUCCESS')) {
        return send(200, {
          text: '',
          tool_calls: [{ function: { name: 'return_result', arguments: JSON.stringify({ status: 'success', value: 'chunky-ok' }) } }],
          chunks_generated: 1,
          stop_reason: 'tool_calls',
        });
      }
      return send(200, {
        text: `ok:${userText || (body.tool_responses ? 'parallel-tools' : String(body.tool_name ?? 'cont'))}`,
        tool_calls: [],
        chunks_generated: 1,
        stop_reason: 'stop',
      });
    }

    const queryMatch = url.match(/^\/v1\/chunky\/sessions\/([^/]+)\/kb\/query$/);
    if (req.method === 'POST' && queryMatch) {
      const sid = decodeURIComponent(queryMatch[1]!);
      const sess = sessions.get(sid);
      if (!sess || sess.deleted) return send(404, { error: 'unknown session' });
      const pool = [...sess.localRecords, ...sess.sharedRecords];
      const hits = pool.slice(0, Number(body.top_k ?? 6)).map((rec, i) => ({
        record_id: Number(rec.record_id ?? i),
        ngram_order: 2,
        score: 0.92 - i * 0.05,
        admitted: true,
        source_id: String(rec.source_id ?? 'runbook'),
        group_id: String(rec.group_id ?? 'ops'),
        task_id: String(rec.task_id ?? 't0'),
        source_chunk_idx: 0,
        content_hash: 'h1',
        ...(typeof rec.text === 'string' ? { text: rec.text } : {}),
      }));
      return send(200, {
        ok: true,
        session_id: sid,
        hits,
        telemetry: { kb_hits: hits.length, admitted_hits: hits.length, mean_top1_score: hits[0]?.score ?? 0, total_records: pool.length },
      });
    }

    const promoteMatch = url.match(/^\/v1\/chunky\/sessions\/([^/]+)\/kb\/promote$/);
    if (req.method === 'POST' && promoteMatch) {
      const sid = decodeURIComponent(promoteMatch[1]!);
      const sess = sessions.get(sid);
      if (!sess || sess.deleted) return send(404, { error: 'unknown session' });
      const target = typeof body.target_kb_id === 'string' ? body.target_kb_id : 'global';
      const prev = durableBanks.get(target) ?? [];
      durableBanks.set(target, [...prev, ...sess.localRecords]);
      return send(200, {
        ok: true,
        session_id: sid,
        promoted_records: sess.localRecords.length,
        target_kb_id: target,
        target_total_records: durableBanks.get(target)!.length,
      });
    }

    const delMatch = url.match(/^\/v1\/chunky\/sessions\/([^/]+)$/);
    if (req.method === 'DELETE' && delMatch) {
      const sid = decodeURIComponent(delMatch[1]!);
      const sess = sessions.get(sid);
      if (!sess) return send(404, { error: 'unknown session' });
      sess.deleted = true;
      return send(200, { ok: true });
    }

    return send(404, { error: `unhandled ${req.method} ${url}` });
  });

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  return {
    endpoint: `http://127.0.0.1:${addr.port}`,
    requests,
    sessions,
    durableBanks,
    close: () => new Promise<void>(resolve => {
      server.closeAllConnections?.();
      server.close(() => resolve());
    }),
  };
}

test('re-exports createChunkyDriver and resolves chunky profiles in config.ts and configured-runtime.ts', async () => {
  assert.equal(typeof modelIndex.createChunkyDriver, 'function');
  assert.equal(typeof rootIndex.createChunkyDriver, 'function');

  // Profile resolution via protocol: 'chunky' & chunky settings
  const choice = resolveModelChoice({
    endpoint: 'http://127.0.0.1:8765',
    protocol: 'chunky',
    chunky: { kbId: 'ops_kb', family: 'triage', defaultMaxChunks: 6, jacobi: true, jacobiLockProb: 0.9, returnTensors: true },
  });
  assert.equal(choice.kind, 'external');
  assert.equal(choice.protocol, 'chunky');
  assert.equal(choice.model, 'chunky');
  assert.deepEqual(choice.chunky, {
    kbId: 'ops_kb',
    family: 'triage',
    defaultMaxChunks: 6,
    jacobi: true,
    jacobiLockProb: 0.9,
    returnTensors: true,
  });
  assert.equal(executorIdentityForChoice(choice).id, 'chunky:chunky');

  // Env-driven resolution via NATLANG_PROTOCOL=chunky + NATLANG_CHUNKY_URL
  const loadedEnv = loadModelConfiguration(undefined, {}, {
    NATLANG_PROTOCOL: 'chunky',
    NATLANG_CHUNKY_URL: 'http://127.0.0.1:8765',
  });
  assert.equal(loadedEnv.choice.kind, 'external');
  assert.equal(loadedEnv.choice.protocol, 'chunky');
  assert.equal(loadedEnv.choice.endpoint, 'http://127.0.0.1:8765');

  // Named profile `chunky` with NATLANG_CHUNKY_URL
  const loadedNamed = loadModelConfiguration('chunky', {}, {
    NATLANG_CHUNKY_URL: 'http://127.0.0.1:8766',
    NATLANG_MODEL: 'chunky-v9',
  });
  assert.equal(loadedNamed.choice.kind, 'external');
  assert.equal(loadedNamed.choice.protocol, 'chunky');
  assert.equal(loadedNamed.choice.model, 'chunky-v9');

  // Validation rejects missing endpoint or conflicting flags
  assert.throws(() => resolveModelChoice({ protocol: 'chunky' }), /requires an endpoint/);
  assert.throws(
    () => resolveModelChoice({ endpoint: 'http://127.0.0.1:8765', protocol: 'openai', chunky: true }),
    /cannot be combined/,
  );

  // Live configured-runtime.ts instantiation with chunky profile
  const mock = await startMockChunkyServer();
  try {
    const logs: string[] = [];
    const configured = await natlangRuntime({
      profile: 'chunky',
      environment: { NATLANG_CHUNKY_URL: mock.endpoint },
      log: { write: (s: string) => { logs.push(s); return true; } } as unknown as NodeJS.WritableStream,
      runtime: { calls: false },
    });
    try {
      await configured.prepare();
      assert.ok(mock.requests.some(r => r.method === 'GET' && r.url === '/health'));
      assert.equal(configured.modelStatus().endpoint, mock.endpoint);
      assert.equal((configured.driver as { chunkyNative?: boolean }).chunkyNative, true);

      const fn = defineNatlang(
        '---\nreturns: string\n---\nRETURN_SUCCESS\n',
        { name: 'chunkyHello' },
      );
      const out = await configured.runtime.run(() => fn());
      assert.equal(out, 'chunky-ok');
      assert.ok(mock.requests.some(r => r.url.endsWith('/generate')));
      assert.ok(logs.some(l => l.includes('chunky native driver enabled')));
    } finally {
      await configured.close();
    }
  } finally {
    await mock.close();
  }
});

test('chunky-driver preserves systemPrompt + full tool JSON schemas even when bridge pre-created/forked session', async () => {
  const mock = await startMockChunkyServer();
  try {
    const bridge = new ChunkyMegachunkBridge({ endpoint: mock.endpoint, kbId: 'ops_kb', queryKbOnStart: false });
    const driver = createChunkyDriver({ endpoint: mock.endpoint, bridge });

    // Pre-create the session via bridge WITHOUT systemPrompt (exactly what onInvocationStart does!).
    const preCreatedSid = await bridge.ensureSession('inv_pre_1', { kbId: 'ops_kb', taskId: 'inv_pre_1' });
    assert.equal(bridge.hasSystemPrompt('inv_pre_1'), false);

    const tools = [
      {
        type: 'function',
        function: {
          name: 'query_metrics',
          description: 'Query p99 latency metrics for a service.',
          parameters: {
            type: 'object',
            properties: {
              service: { type: 'string', description: 'Service name' },
              windowSec: { type: 'integer' },
            },
            required: ['service'],
          },
        },
      },
    ];

    await driver({
      invocation_id: 'inv_pre_1',
      messages: [
        { role: 'system', content: 'CRITICAL_SYS_RULE: Always check metrics first.' },
        { role: 'user', content: 'Diagnose checkout.' },
      ],
      tools,
      seed: null,
      max_tokens: 64,
    });

    const genReqs = mock.requests.filter(r => r.url === `/v1/chunky/sessions/${preCreatedSid}/generate`);
    assert.equal(genReqs.length, 1);
    const sentText = String(genReqs[0]!.body.user_text ?? '');
    assert.match(sentText, /CRITICAL_SYS_RULE: Always check metrics first\./);
    assert.match(sentText, /query_metrics: Query p99 latency metrics for a service\./);
    assert.match(sentText, /"windowSec":\{"type":"integer"\}/);
    assert.match(sentText, /"required":\["service"\]/);
    assert.match(sentText, /Diagnose checkout\./);

    // Turn 2 must NOT repeat the system prompt or prior user message!
    await driver({
      invocation_id: 'inv_pre_1',
      messages: [
        { role: 'system', content: 'CRITICAL_SYS_RULE: Always check metrics first.' },
        { role: 'user', content: 'Diagnose checkout.' },
        { role: 'assistant', content: 'Checking...' },
        { role: 'user', content: 'Now summarize.' },
      ],
      tools,
      seed: null,
      max_tokens: 64,
    });
    const genReqs2 = mock.requests.filter(r => r.url === `/v1/chunky/sessions/${preCreatedSid}/generate`);
    assert.equal(genReqs2.length, 2);
    assert.equal(genReqs2[1]!.body.user_text, 'Now summarize.');

    await driver.close();
    await bridge.close();
  } finally {
    await mock.close();
  }
});

test('chunky-driver stateful decide(), retry watermark safety, parallel tool responses, and watermark pruning', async () => {
  const mock = await startMockChunkyServer();
  try {
    const bridge = new ChunkyMegachunkBridge({ endpoint: mock.endpoint, queryKbOnStart: false });
    const driver = createChunkyDriver({ endpoint: mock.endpoint, bridge });

    // Turn 1
    await driver({
      invocation_id: 'inv_flow_1',
      messages: [
        { role: 'system', content: 'Sys prompt.' },
        { role: 'user', content: 'Initial prompt.' },
      ],
      tools: [],
      seed: null,
      max_tokens: 32,
    });
    const sid = driver.getSessionId('inv_flow_1');
    assert.ok(sid);

    // Exact retry (same message length = 2): MUST NOT re-prefill Initial prompt!
    await driver({
      invocation_id: 'inv_flow_1',
      messages: [
        { role: 'system', content: 'Sys prompt.' },
        { role: 'user', content: 'Initial prompt.' },
      ],
      tools: [],
      seed: null,
      max_tokens: 32,
    });
    const retryReq = mock.requests.filter(r => r.url.endsWith('/generate')).at(-1)!;
    assert.equal('user_text' in retryReq.body, false, 'Retry must not re-prefill prior user message');
    assert.equal('tool_response' in retryReq.body, false);

    // Parallel tool responses: send EACH tool result individually with its actual tool name!
    await driver({
      invocation_id: 'inv_flow_1',
      messages: [
        { role: 'system', content: 'Sys prompt.' },
        { role: 'user', content: 'Initial prompt.' },
        { role: 'assistant', content: 'calling tools' },
        { role: 'tool', name: 'read_file', content: 'line1=ok' },
        { role: 'tool', name: 'run_tests', content: '5 passed' },
      ],
      tools: [],
      seed: null,
      max_tokens: 32,
    });
    const parallelReq = mock.requests.filter(r => r.url.endsWith('/generate')).at(-1)!;
    assert.deepEqual(parallelReq.body.tool_responses, [
      { tool_name: 'read_file', content: 'line1=ok' },
      { tool_name: 'run_tests', content: '5 passed' },
    ]);
    assert.equal('tool_response' in parallelReq.body, false);

    // Isolated decide() on live session: passes BOTH session_id (KB scope) AND stateless enriched messages!
    const scores = await driver.decide({
      invocation_id: 'inv_flow_1',
      messages: [
        { role: 'system', content: 'Sys prompt.' },
        { role: 'user', content: 'Initial prompt.' },
        { role: 'assistant', content: 'calling tools' },
        { role: 'tool', name: 'read_file', content: 'line1=ok' },
        { role: 'tool', name: 'run_tests', content: '5 passed' },
        { role: 'assistant', content: 'ready' },
        { role: 'user', content: 'Final decision: approve or reject?' },
      ],
      options: ['reject', 'approve'],
      reasoning: 'Tests passed.',
    });
    assert.ok(scores.log_probs[1]! > scores.log_probs[0]!);
    const scoreReq = mock.requests.filter(r => r.url === '/v1/natlang/score').at(-1)!;
    assert.equal(scoreReq.body.session_id, sid);
    assert.equal(scoreReq.body.reasoning, 'Tests passed.');
    assert.ok(Array.isArray(scoreReq.body.messages), 'decide() must pass stateless messages alongside session_id for KB scope');
    assert.equal(
      (scoreReq.body.messages as Array<{ content?: unknown }>).at(-1)?.content,
      'Final decision: approve or reject?',
    );

    // Stateless decide() when no live session exists falls back to messages
    await driver.decide({
      invocation_id: 'inv_stateless_99',
      messages: [{ role: 'user', content: 'Standalone question?' }],
      options: ['reject', 'approve'],
    });
    const statelessReq = mock.requests.filter(r => r.url === '/v1/natlang/score').at(-1)!;
    assert.equal('session_id' in statelessReq.body, false);
    assert.ok(Array.isArray(statelessReq.body.messages));

    // Invocation end prunes watermarks so reusing an invocation ID starts fresh cleanly!
    await bridge.onInvocationEnd('inv_flow_1', null, { outcome: 'done', verified: false });
    assert.equal(driver.getSessionId('inv_flow_1'), undefined);
    await driver({
      invocation_id: 'inv_flow_1',
      messages: [
        { role: 'system', content: 'Fresh sys.' },
        { role: 'user', content: 'Fresh user.' },
      ],
      tools: [],
      seed: null,
      max_tokens: 16,
    });
    const freshGen = mock.requests.filter(r => r.url.endsWith('/generate')).at(-1)!;
    assert.equal(freshGen.body.user_text, 'Fresh user.');

    await driver.close();
    await bridge.close();
  } finally {
    await mock.close();
  }
});

test('explicit verification gating prevents unverified KB promotion and gates metadata-only KB hits from non-Chunky prompts', async () => {
  const mock = await startMockChunkyServer({ seedGlobalKb: true });
  try {
    // 1. Default promoteOnVerified is FALSE, and bare `outcome === 'done'` NEVER promotes!
    const defaultBridge = new ChunkyMegachunkBridge({ endpoint: mock.endpoint, writeToKb: true });
    const envBridge = createChunkyMegachunkBridgeFromEnv({ NATLANG_CHUNKY_URL: mock.endpoint });
    assert.ok(envBridge);

    const childFn = defineNatlang(
      '---\nargs:\n  x: string\nreturns: string\n---\nInspect x.\n',
      { name: 'inspectChild' },
    );
    const unverifiedParent = defineNatlang(
      '---\nargs:\n  x: string\nreturns: string\n---\nDelegate to inspectChild.\n',
      { name: 'unverifiedParent' },
    );
    const verifiedParent = defineNatlang(
      '---\nargs:\n  x: string\nreturns: string\nensures:\n  - check: result === "verified-ok"\n    message: result must equal verified-ok\n---\nDelegate to inspectChild with ensures.\n',
      { name: 'verifiedParent' },
    );

    const seenNonChunkyPrompts: string[] = [];
    const plainDriver = async (req: { messages: Array<{ content?: unknown }> }) => {
      const text = req.messages.map(m => String(m.content ?? '')).join('\n');
      if (text.includes('Inspect x.')) {
        return { text: '', calls: [['return_result', { status: 'success', value: 'verified-ok' }]] as [string, Record<string, unknown>][] };
      }
      seenNonChunkyPrompts.push(text);
      return { text: '', calls: [['eval', { finish: true, code: 'return await sub.inspectChild(x);' }]] as [string, Record<string, unknown>][] };
    };

    const traces: Array<{ name: string; events: Array<Record<string, unknown>> }> = [];
    const rt1 = createNatlangRuntime({
      calls: false,
      model: { driver: plainDriver, id: 'plain-llm', maxTurns: 6 },
      services: { sub: { inspectChild: (x: string) => childFn(x) } },
      trace: t => traces.push(t as unknown as { name: string; events: Array<Record<string, unknown>> }),
      chunkyBridge: defaultBridge,
    });

    const out1 = await rt1.run(() => unverifiedParent('svc-a'));
    assert.equal(out1, 'verified-ok');

    // Root queryKbOnStart MUST have fired against default global_kb even with kbId & parentCallId unset!
    assert.ok(mock.requests.some(r => r.url.endsWith('/kb/query')), 'Root queryKbOnStart must query default global_kb');
    const parentTrace = traces.find(t => t.name === 'unverifiedParent')!;
    assert.ok(parentTrace.events.some(e => e.kind === 'chunky_kb_query'));
    // Metadata-only `[record=42 ...]` MUST NOT pollute non-Chunky LLM handoff prompts!
    assert.equal(
      seenNonChunkyPrompts.some(p => p.includes('[record=42') || p.includes('[Chunky Differentiable KB Hits]')),
      false,
      'Metadata-only KB hit IDs must not be injected into non-Chunky LLM prompts',
    );
    // Unverified completion MUST NOT promote!
    assert.equal(mock.requests.filter(r => r.url.endsWith('/kb/promote')).length, 0);

    // 2. Even with promoteOnVerified: true, bare `outcome === 'done'` WITHOUT ensures/verified receipt MUST NOT promote!
    const optInBridge = new ChunkyMegachunkBridge({
      endpoint: mock.endpoint,
      writeToKb: true,
      promoteOnVerified: true,
      promoteTargetKbId: 'verified_durable',
    });
    const rt2 = createNatlangRuntime({
      calls: false,
      model: { driver: plainDriver, id: 'plain-llm', maxTurns: 6 },
      services: { sub: { inspectChild: (x: string) => childFn(x) } },
      chunkyBridge: optInBridge,
    });
    await rt2.run(() => unverifiedParent('svc-b'));
    assert.equal(mock.requests.filter(r => r.url.endsWith('/kb/promote')).length, 0, 'Unverified outcome=done must NOT promote');

    // Direct call to onInvocationEnd with `{ outcome: 'done' }` (no `verified: true`) must NOT promote!
    await optInBridge.ensureSession('manual_unverified');
    optInBridge.markSessionKbWritten('manual_unverified');
    await optInBridge.onInvocationEnd('manual_unverified', null, { outcome: 'done' });
    assert.equal(mock.requests.filter(r => r.url.endsWith('/kb/promote')).length, 0);

    // 3. With `ensures:` passing AND `promoteOnVerified: true`, `/kb/promote` DOES run before DELETE!
    const out3 = await rt2.run(() => verifiedParent('svc-c'));
    assert.equal(out3, 'verified-ok');
    const promoReqs = mock.requests.filter(r => r.url.endsWith('/kb/promote'));
    assert.equal(promoReqs.length, 1, 'Verified postcondition pass with promoteOnVerified: true must promote');
    const promoIdx = mock.requests.findIndex(r => r.url.endsWith('/kb/promote'));
    const promotedSid = mock.requests[promoIdx]!.url.match(/sessions\/([^/]+)\/kb\/promote/)![1]!;
    const deleteIdx = mock.requests.findIndex(r => r.method === 'DELETE' && r.url.endsWith(`/sessions/${promotedSid}`));
    assert.ok(deleteIdx > promoIdx, 'promoteKb must happen BEFORE deleteSession');

    await defaultBridge.close();
    await optInBridge.close();
    await envBridge.close();
  } finally {
    await mock.close();
  }
});

test('KB hits with resolved text snippets ARE injected cleanly and ChunkySessionClient wires all prefillMegachunk + attachLocalKb fields', async () => {
  const mock = await startMockChunkyServer({
    seedGlobalKb: true,
    kbHitText: 'Increase checkout worker pool timeout to 15s during flash sales.',
  });
  try {
    const bridge = new ChunkyMegachunkBridge({ endpoint: mock.endpoint, writeToKb: false, queryKbOnStart: true });
    const fn = defineNatlang('---\nreturns: string\n---\nSummarize guidance.\n', { name: 'summarize' });
    const seenPrompts: string[] = [];
    const driver = async (req: { messages: Array<{ content?: unknown }> }) => {
      seenPrompts.push(req.messages.map(m => String(m.content ?? '')).join('\n'));
      return { text: '', calls: [['return_result', { status: 'success', value: 'done' }]] as [string, Record<string, unknown>][] };
    };
    const rt = createNatlangRuntime({
      calls: false,
      model: { driver, id: 'plain', maxTurns: 4 },
      chunkyBridge: bridge,
    });
    await rt.run(() => fn());
    assert.ok(
      seenPrompts.some(p => p.includes('Increase checkout worker pool timeout to 15s during flash sales.')),
      'Resolved KB text snippets must be injected into handoff prompts',
    );

    // Verify all new wire fields on prefillMegachunk and attachLocalKb!
    const client = new ChunkySessionClient({ endpoint: mock.endpoint });
    const { session_id: sid } = await client.createSession();

    await client.prefillMegachunk(sid, {
      traceText: 'Found root cause',
      promptText: 'Goal',
      writeToKb: true,
      sourceId: 'src_42',
      taskId: 'task_99',
      groupId: 'grp_checkout',
      compressKb: true,
      autoCalibrate: false,
    });
    const prefillBody = mock.requests.filter(r => r.url.endsWith('/prefill_megachunk')).at(-1)!.body;
    assert.equal(prefillBody.source_id, 'src_42');
    assert.equal(prefillBody.task_id, 'task_99');
    assert.equal(prefillBody.group_id, 'grp_checkout');
    assert.equal(prefillBody.compress_kb, true);
    assert.equal(prefillBody.auto_calibrate, false);

    await client.attachLocalKb(
      sid,
      [
        {
          text: 'Runbook fact A',
          sourceId: 'rb_a',
          taskId: 'task_a',
          groupId: 'grp_a',
          promptText: 'Prompt A',
        },
      ],
      {
        taskPrompt: 'Triage task prompt',
        replace: true,
        compressKb: false,
        autoCalibrate: true,
      },
    );
    const attachBody = mock.requests.filter(r => r.url.endsWith('/kb/attach')).at(-1)!.body;
    assert.equal(attachBody.task_prompt, 'Triage task prompt');
    assert.equal(attachBody.replace, true);
    assert.equal(attachBody.compress_kb, false);
    assert.equal(attachBody.auto_calibrate, true);
    assert.deepEqual(attachBody.documents, [
      {
        text: 'Runbook fact A',
        source_id: 'rb_a',
        task_id: 'task_a',
        group_id: 'grp_a',
        prompt_text: 'Prompt A',
      },
    ]);

    await client.deleteSession(sid);
    await bridge.close();
  } finally {
    await mock.close();
  }
});

test('WS4: tool_call_id->name map, multi-role Turn 1 messages, compact_history recovery, and deferred KB-only child forks', async () => {
  const mock = await startMockChunkyServer();
  try {
    const bridge = new ChunkyMegachunkBridge({ endpoint: mock.endpoint, kbId: 'ops_kb', queryKbOnStart: true });
    const driver = createChunkyDriver({ endpoint: mock.endpoint, bridge });

    // 1. onInvocationStart with native chunkyDriver MUST NOT eagerly create a prompt-less session!
    await bridge.onInvocationStart({
      callId: 'parent_1',
      parentCallId: null,
      taskId: 't_1',
      definitionId: 'def_parent',
      name: 'parentFn',
      instructions: 'Coordinate work.',
      params: [],
      returns: 'string',
      chunkyNative: true,
    });
    assert.equal(bridge.getSessionId('parent_1'), undefined, 'Generation session creation must be deferred to Turn 1');
    assert.equal(mock.requests.filter(r => r.url === '/v1/chunky/sessions').length, 0);

    // 2. Turn 1 with synthetic assistant scope_0 + tool scope_0 sends structured `messages` with real tool name `eval`!
    const tools = [{ type: 'function', function: { name: 'eval', description: 'Run JS', parameters: { type: 'object' } } }];
    await driver({
      invocation_id: 'parent_1',
      messages: [
        { role: 'system', content: 'Parent system rules.' },
        { role: 'user', content: 'Coordinate task.' },
        {
          role: 'assistant',
          content: null,
          tool_calls: [{ id: 'scope_0', type: 'function', function: { name: 'eval', arguments: '{"code":"x"}' } }],
        },
        { role: 'tool', tool_call_id: 'scope_0', content: '42' },
      ],
      tools,
      seed: null,
      max_tokens: 32,
    });
    const parentSid = driver.getSessionId('parent_1');
    assert.ok(parentSid);
    const parentGen1 = mock.requests.filter(r => r.url === `/v1/chunky/sessions/${parentSid}/generate`)[0]!;
    assert.ok(Array.isArray(parentGen1.body.messages), 'Multi-role Turn 1 must send structured messages');
    const sentTurn1Msgs = parentGen1.body.messages as Array<{ role: string; name?: string; content?: string }>;
    assert.equal(sentTurn1Msgs[0]!.role, 'system');
    assert.match(String(sentTurn1Msgs[0]!.content), /Parent system rules\./);
    assert.match(String(sentTurn1Msgs[0]!.content), /Available tools:/);
    assert.equal(sentTurn1Msgs[3]!.role, 'tool');
    assert.equal(sentTurn1Msgs[3]!.name, 'eval', 'scope_0 tool response must carry real tool name "eval"');

    // 3. Turn 2 tool responses without explicit `name` resolve real names from preceding `assistant.tool_calls`
    await driver({
      invocation_id: 'parent_1',
      messages: [
        { role: 'system', content: 'Parent system rules.' },
        { role: 'user', content: 'Coordinate task.' },
        {
          role: 'assistant',
          content: null,
          tool_calls: [{ id: 'scope_0', type: 'function', function: { name: 'eval', arguments: '{"code":"x"}' } }],
        },
        { role: 'tool', tool_call_id: 'scope_0', content: '42' },
        {
          role: 'assistant',
          content: null,
          tool_calls: [
            { id: 'c_1', type: 'function', function: { name: 'read_code', arguments: '{"path":"a.ts"}' } },
            { id: 'c_2', type: 'function', function: { name: 'list_files', arguments: '{}' } },
          ],
        },
        { role: 'tool', tool_call_id: 'c_1', content: 'export const a = 1;' },
        { role: 'tool', tool_call_id: 'c_2', content: 'a.ts\nb.ts' },
      ],
      tools,
      seed: null,
      max_tokens: 32,
    });
    const parentGen2 = mock.requests.filter(r => r.url === `/v1/chunky/sessions/${parentSid}/generate`)[1]!;
    assert.deepEqual(parentGen2.body.tool_responses, [
      { tool_name: 'read_code', content: 'export const a = 1;' },
      { tool_name: 'list_files', content: 'a.ts\nb.ts' },
    ]);

    // 4. compact_history shrinks message list from 7 -> 5 with a new tool result: MUST advance (NOT send empty delta!)
    await driver({
      invocation_id: 'parent_1',
      messages: [
        { role: 'system', content: 'Parent system rules.' },
        { role: 'user', content: 'Coordinate task.' },
        { role: 'user', content: '[Compacted summary of turns 1-2]' },
        {
          role: 'assistant',
          content: null,
          tool_calls: [{ id: 'c_cmp', type: 'function', function: { name: 'compact_history', arguments: '{}' } }],
        },
        { role: 'tool', tool_call_id: 'c_cmp', content: 'Compacted 4 messages.' },
      ],
      tools,
      seed: null,
      max_tokens: 32,
    });
    const parentGen3 = mock.requests.filter(r => r.url === `/v1/chunky/sessions/${parentSid}/generate`)[2]!;
    assert.equal(parentGen3.body.tool_name, 'compact_history');
    assert.equal(parentGen3.body.tool_response, 'Compacted 4 messages.');

    // Subsequent turn after compaction (len 7 == pre-compaction len!) MUST still advance!
    await driver({
      invocation_id: 'parent_1',
      messages: [
        { role: 'system', content: 'Parent system rules.' },
        { role: 'user', content: 'Coordinate task.' },
        { role: 'user', content: '[Compacted summary of turns 1-2]' },
        {
          role: 'assistant',
          content: null,
          tool_calls: [{ id: 'c_cmp', type: 'function', function: { name: 'compact_history', arguments: '{}' } }],
        },
        { role: 'tool', tool_call_id: 'c_cmp', content: 'Compacted 4 messages.' },
        {
          role: 'assistant',
          content: null,
          tool_calls: [{ id: 'c_fin', type: 'function', function: { name: 'return_result', arguments: '{}' } }],
        },
        { role: 'tool', tool_call_id: 'c_fin', content: 'accepted' },
      ],
      tools,
      seed: null,
      max_tokens: 32,
    });
    const parentGen4 = mock.requests.filter(r => r.url === `/v1/chunky/sessions/${parentSid}/generate`)[3]!;
    assert.equal(parentGen4.body.tool_name, 'return_result');
    assert.equal(parentGen4.body.tool_response, 'accepted');

    // 5. Child invocation inherits parent KB via KB-only fork (`inherit_kv: false` + `reset_conversation: true`)
    await bridge.onInvocationStart({
      callId: 'child_1',
      parentCallId: 'parent_1',
      taskId: 't_1',
      definitionId: 'def_child',
      name: 'childFn',
      instructions: 'Do child work.',
      params: [],
      returns: 'string',
      chunkyNative: true,
    });
    assert.equal(bridge.getSessionId('child_1'), undefined, 'Child fork also deferred to Turn 1');

    await driver({
      invocation_id: 'child_1',
      messages: [
        { role: 'system', content: 'Child system prompt.' },
        { role: 'user', content: 'Execute child task.' },
      ],
      tools,
      seed: null,
      max_tokens: 32,
    });
    const forkReq = mock.requests.find(r => r.url === `/v1/chunky/sessions/${parentSid}/fork`);
    assert.ok(forkReq, 'Child Turn 1 must fork parent session for KB inheritance');
    assert.equal(forkReq.body.inherit_kv, false, 'Child fork must separate KB inheritance from KV inheritance');
    const childSid = driver.getSessionId('child_1')!;
    const childGen1 = mock.requests.filter(r => r.url === `/v1/chunky/sessions/${childSid}/generate`)[0]!;
    assert.equal(childGen1.body.reset_conversation, true, 'Child Turn 1 must start fresh conversation state');
    assert.ok(Array.isArray(childGen1.body.messages), 'Child Turn 1 must pack child system + user cleanly');

    await driver.close();
    await bridge.close();
  } finally {
    await mock.close();
  }
});

test('WS4: isolates decision_reasoning & concurrent branchSearch, accumulates multi-turn returnTensors without disabling writeToKb/promoteOnVerified, and preserves chunkyNative across wrapDriver', async () => {
  const mock = await startMockChunkyServer();
  try {
    const bridge = new ChunkyMegachunkBridge({
      endpoint: mock.endpoint,
      writeToKb: true,
      promoteOnVerified: true,
      promoteTargetKbId: 'verified_kb',
      queryKbOnStart: false,
    });
    const driver = createChunkyDriver({ endpoint: mock.endpoint, bridge });

    // Start main invocation
    await driver({
      invocation_id: 'inv_iso',
      messages: [
        { role: 'system', content: 'Sys.' },
        { role: 'user', content: 'Main question.' },
      ],
      tools: [],
      seed: null,
      max_tokens: 16,
    });
    const mainSid = driver.getSessionId('inv_iso')!;

    // 1. decision_reasoning runs on isolated temporary forked sessions (never mutating mainSid) and deletes them!
    const preMainGens = mock.requests.filter(r => r.url === `/v1/chunky/sessions/${mainSid}/generate`).length;
    await Promise.all([
      driver({
        invocation_id: 'inv_iso',
        messages: [
          { role: 'system', content: 'Sys.' },
          { role: 'user', content: 'Reason sample 0' },
        ],
        tools: [],
        seed: 1,
        max_tokens: 16,
        decision_reasoning: { index: 0, samples: 2 },
      }),
      driver({
        invocation_id: 'inv_iso',
        messages: [
          { role: 'system', content: 'Sys.' },
          { role: 'user', content: 'Reason sample 1' },
        ],
        tools: [],
        seed: 2,
        max_tokens: 16,
        decision_reasoning: { index: 1, samples: 2 },
      }),
    ]);
    assert.equal(
      mock.requests.filter(r => r.url === `/v1/chunky/sessions/${mainSid}/generate`).length,
      preMainGens,
      'decision_reasoning must NOT generate on shared stateful session',
    );
    const forkedTempSids = mock.requests
      .filter(r => r.url === `/v1/chunky/sessions/${mainSid}/fork`)
      .map(r => r);
    assert.equal(forkedTempSids.length, 2);
    assert.equal(mock.requests.filter(r => r.method === 'DELETE').length, 2, 'Temp decision_reasoning sessions must be deleted');

    // 2. Concurrent branchSearch calls on the SAME invocation_id isolate parallel candidates onto temp sessions
    await Promise.all([
      driver({
        invocation_id: 'inv_iso',
        messages: [
          { role: 'system', content: 'Sys.' },
          { role: 'user', content: 'Main question.' },
          { role: 'assistant', content: 'ok:Main question.' },
          { role: 'user', content: 'Branch step.' },
        ],
        tools: [],
        seed: 10,
        max_tokens: 16,
      }),
      driver({
        invocation_id: 'inv_iso',
        messages: [
          { role: 'system', content: 'Sys.' },
          { role: 'user', content: 'Main question.' },
          { role: 'assistant', content: 'ok:Main question.' },
          { role: 'user', content: 'Branch step.' },
        ],
        tools: [],
        seed: 11,
        max_tokens: 16,
      }),
    ]);
    // At least one temp session was forked and cleaned up for the concurrent candidate!
    assert.ok(mock.requests.filter(r => r.method === 'DELETE').length >= 3);

    // 3. Multi-turn child returnTensors accumulates ALL turns (axis-0 concat) AND preserves writeToKb + promoteOnVerified!
    const mkPkt = (t: number, fill: number) => ({
      format: 'rolling.codes.v1',
      code_b64: Buffer.alloc(t * 2 * 4 * 2, fill).toString('base64'),
      code_shape: [t, 2, 4],
      dtype: 'bfloat16',
      byte_size: t * 2 * 4 * 2,
    });
    bridge.registerChildEncodedMegachunk('child_multi', mkPkt(1, 0x11));
    bridge.registerChildEncodedMegachunk('child_multi', mkPkt(2, 0x22));
    const tel = await bridge.onChildComplete({
      callId: 'child_multi',
      parentCallId: 'inv_iso',
      taskId: 't_iso',
      definitionId: 'def_c',
      name: 'multiTurnChild',
      instructions: 'Run 2 turns.',
      params: [],
      returns: 'string',
      outcome: 'done',
      detail: 'done',
      returnValue: 'final-val',
      hasReturnValue: true,
      events: [],
    });
    assert.equal(tel.handoff_mode, 'encoded_tensor');
    assert.equal(tel.write_to_kb, true, 'Direct tensor handoff must NOT silently disable writeToKb');
    const lastPrefill = mock.requests.filter(r => r.url.endsWith('/prefill_megachunk')).at(-1)!;
    const sentEnc = lastPrefill.body.encoded_megachunk as { code_shape: number[]; code_b64: string };
    assert.deepEqual(sentEnc.code_shape, [3, 2, 4], 'Multi-turn child encoded packets must accumulate [1+2, 2, 4]');
    const rawBuf = Buffer.from(sentEnc.code_b64, 'base64');
    assert.equal(rawBuf[0], 0x11);
    assert.equal(rawBuf[rawBuf.length - 1], 0x22);
    assert.ok(
      mock.requests.some(r => r.url === `/v1/chunky/sessions/${mainSid}/kb/attach`),
      'writeToKb must index child trace into parent local KB via /kb/attach',
    );
    await bridge.onInvocationEnd('inv_iso', null, { outcome: 'done', verified: true, taskId: 't_iso' });
    assert.ok(
      mock.requests.some(r => r.url === `/v1/chunky/sessions/${mainSid}/kb/promote`),
      'promoteOnVerified must still promote verified parent after direct tensor child handoff',
    );

    // 4. configured-runtime.ts preserves chunkyNative: true across wrapDriver!
    const configured = await natlangRuntime({
      profile: 'chunky',
      environment: { NATLANG_CHUNKY_URL: mock.endpoint },
      log: { write: () => true } as unknown as NodeJS.WritableStream,
      runtime: { calls: false },
      wrapDriver: inner => Object.assign(
        (req: Parameters<typeof inner>[0], sig?: AbortSignal, opts?: Parameters<typeof inner>[2]) => inner(req, sig, opts),
        { ...(inner.decide ? { decide: inner.decide } : {}) },
      ),
    });
    try {
      assert.equal(
        (configured.driver as { chunkyNative?: boolean }).chunkyNative,
        true,
        'wrapDriver must preserve chunkyNative: true',
      );
    } finally {
      await configured.close();
    }

    await driver.close();
    await bridge.close();
  } finally {
    await mock.close();
  }
});
