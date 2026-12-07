import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { KvBudget, caseModelRequestBudget, collectBatch, defaultSystemPrompt, defaultToolSurfaceHash, expectedProvenance, jobKey,
  loadRecords, nativeJobRunner, programRunId, recordDigest, withExecutionPlans } from '../dist/teacher/collector.js';

const record = id => ({ version: 'natlang.program/2', id, kind: 'lambda_source', source: 'fixture',
  split: 'test', source_ids: [id], source_groups: [id], license: 'test', semantics: {
    root: 'one.nl', files: { 'one.nl': '---\nargs: {}\nreturns: number\n---\nReturn one.\n' }, inputs: {}, expected: 1,
    operation: 'exact' } });
const config = (dir, surface = 'surface-a') => ({ jobs: join(dir, 'jobs'), output: join(dir, 'out.jsonl'),
  workers: 2, modelId: 'teacher', rootSeed: 7, systemPrompt: 'prompt', contextTokens: 16384,
  toolSurfaceSha256: surface });
const row = (item, provenance) => ({ version: 'test', task: { program_ir: item.record }, provenance,
  outcome: { status: 'done', accepted: true } });
const canonical = value => Array.isArray(value) ? `[${value.map(canonical).join(',')}]` :
  value && typeof value === 'object' ? `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
    .map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`).join(',')}}` : JSON.stringify(value);

test('execution planning is opt-in, conditions the action, and replaces provider reasoning', async () => {
  const requests = [];
  const send = async request => {
    requests.push(structuredClone(request));
    if (requests.length === 1) return { calls: [['execution_plan', { plan: 'Read n, then compute exactly.' }]],
      completion_tokens: 7 };
    return { calls: [['eval', { code: 'n + 1' }]], reasoning: 'opaque provider trace', completion_tokens: 5 };
  };
  const request = { messages: [{ role: 'user', content: 'Increment n.' }], tools: [{ type: 'function', function: {
    name: 'eval', parameters: { type: 'object' } } }], seed: 9, max_tokens: 100 };
  const result = await withExecutionPlans(send)(request);
  assert.equal(requests[0].tool_choice, 'required');
  assert.deepEqual(requests[0].tools.map(tool => tool.function.name), ['execution_plan']);
  assert.deepEqual(requests[1].messages.slice(-2).map(message => message.role), ['assistant', 'tool']);
  assert.equal(JSON.parse(requests[1].messages.at(-2).tool_calls[0].function.arguments).plan,
    'Read n, then compute exactly.');
  assert.deepEqual(requests[1].tools, request.tools);
  assert.equal(result.execution_plan, 'Read n, then compute exactly.');
  assert.equal(result.reasoning, result.execution_plan);
  assert.equal(result.completion_tokens, 12);
});

test('action output cap is independent of planning and respects a smaller request limit', async () => {
  const requests = [];
  const send = async request => {
    requests.push(structuredClone(request));
    return request.tools[0].function.name === 'execution_plan' ?
      { calls: [['execution_plan', { plan: 'Inspect the input, then answer.' }]], completion_tokens: 3 } :
      { calls: [['return_result', { status: 'success', value: 1 }]], completion_tokens: 2 };
  };
  const request = { messages: [{ role: 'user', content: 'Return one.' }], tools: [{ type: 'function', function: {
    name: 'return_result', parameters: { type: 'object' } } }], seed: 9, max_tokens: null };
  await withExecutionPlans(send, { maxTokens: 512, actionMaxTokens: 4096 })(request);
  assert.equal(requests[0].max_tokens, 512, 'the action allowance does not reduce the planner allowance');
  assert.equal(requests[1].max_tokens, 4096, 'the action gets its own full allowance');

  requests.length = 0;
  await withExecutionPlans(send, { maxTokens: 512, actionMaxTokens: 4096 })({ ...request, max_tokens: 1200 });
  assert.equal(requests[0].max_tokens, 512);
  assert.equal(requests[1].max_tokens, 1200, 'an explicit smaller request cap remains in force');
});

test('action output cap also applies when planning is unsupported', async () => {
  const requests = [];
  const send = async request => {
    requests.push(structuredClone(request));
    if (request.tools[0].function.name === 'execution_plan') throw new Error('tool_choice is unsupported');
    return { calls: [['return_result', { status: 'success', value: 1 }]], completion_tokens: 2 };
  };
  const request = { messages: [{ role: 'user', content: 'Return one.' }], tools: [{ type: 'function', function: {
    name: 'return_result', parameters: { type: 'object' } } }], seed: 9, max_tokens: null };
  await withExecutionPlans(send, { actionMaxTokens: 4096 })(request);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].max_tokens, 4096);
});

test('collector applies the per-action cap without planning and pins it in provenance', async () => {
  let seen;
  const server = createServer((request, response) => {
    let body = '';
    request.setEncoding('utf8'); request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      seen = JSON.parse(body);
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '', tool_calls: [
        { id: 'done', type: 'function', function: { name: 'return_result',
          arguments: JSON.stringify({ status: 'success', value: 1 }) } }] } }],
        usage: { prompt_tokens: 10, completion_tokens: 2 } }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const dir = await mkdtemp(join(tmpdir(), 'teacher-action-cap-'));
  try {
    const item = { index: 0, record: record('action-cap') };
    const options = { ...config(dir), endpoint: `http://127.0.0.1:${server.address().port}`,
      actionMaxTokens: 4096, maxTurns: 2, transportRetries: 0, toolSurfaceSha256: await defaultToolSurfaceHash() };
    const result = await collectBatch([item], options, nativeJobRunner(options));
    assert.equal(result.completed, 1);
    assert.equal(seen.max_tokens, 4096);
    const row = JSON.parse((await readFile(options.output, 'utf8')).trim());
    assert.equal(row.provenance.action_max_tokens, 4096);
    assert.equal(row.outcome.accepted, true);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('collector publishes completed local journal to JOBS_DIR with exact hashes before retiring spool', async () => {
  const server = createServer((request, response) => {
    let body = '';
    request.setEncoding('utf8'); request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '', tool_calls: [
        { id: 'done', type: 'function', function: { name: 'return_result',
          arguments: JSON.stringify({ status: 'success', value: 1 }) } }] } }],
        usage: { prompt_tokens: 10, completion_tokens: 2 } }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const dir = await mkdtemp(join(tmpdir(), 'teacher-spooled-collector-'));
  try {
    const item = { index: 0, record: record('spooled-journal') };
    const options = { ...config(dir), workers: 1, journalSpoolRoot: join(dir, 'spool'),
      endpoint: `http://127.0.0.1:${server.address().port}`, maxTurns: 2, transportRetries: 0,
      toolSurfaceSha256: await defaultToolSurfaceHash() };
    const result = await collectBatch([item], options, nativeJobRunner(options));
    assert.equal(result.completed, 1);
    const files = await readdir(options.jobs);
    const partialName = files.find(name => name.endsWith('.partial.json'));
    assert.ok(partialName, 'the complete partial snapshot is published before the outer result writer runs');
    const partial = JSON.parse(await readFile(join(options.jobs, partialName), 'utf8'));
    assert.ok(partial.evidence_snapshots.length > 0);
    for (const snapshot of partial.evidence_snapshots) {
      const bytes = await readFile(join(options.jobs, snapshot.path));
      assert.equal(createHash('sha256').update(bytes).digest('hex'), snapshot.sha256);
      assert.equal(bytes.length, snapshot.bytes);
    }
    assert.deepEqual(await readdir(join(options.journalSpoolRoot, '.leases')), []);
    assert.deepEqual(await readdir(join(options.journalSpoolRoot, 'cases')), []);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('execution planning falls through when required tools are unsupported', async () => {
  const requests = [];
  const send = async request => {
    requests.push(structuredClone(request));
    if (request.tools[0].function.name === 'execution_plan') throw new Error('tool_choice is unsupported');
    return { calls: [['eval', { code: 'n + 1' }]], reasoning: 'provider trace', completion_tokens: 5 };
  };
  const request = { messages: [{ role: 'user', content: 'Increment n.' }], tools: [{ type: 'function', function: {
    name: 'eval', parameters: { type: 'object' } } }], seed: 9, max_tokens: 100 };
  const result = await withExecutionPlans(send)(request);
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[1], request, 'the ordinary action proceeds unchanged');
  assert.equal(result.execution_plan, null);
  assert.equal(result.reasoning, undefined, 'opaque provider reasoning is not retained in planning mode');
  assert.equal(result.calls[0][0], 'eval');
});

test('a rate limit while planning fails the turn for a retry instead of dropping its plan', async () => {
  const send = async request => {
    if (request.tools[0].function.name === 'execution_plan') throw new Error('{"detail":"Rate limit exceeded"}');
    return { calls: [['eval', { code: 'n + 1' }]], completion_tokens: 5 };
  };
  const request = { messages: [{ role: 'user', content: 'Increment n.' }], tools: [{ type: 'function', function: {
    name: 'eval', parameters: { type: 'object' } } }], seed: 9, max_tokens: 100 };
  await assert.rejects(withExecutionPlans(send)(request), /Rate limit exceeded/);
});

test('focused loader keeps source indexes and selects an exact range', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teacher-load-')), path = join(dir, 'ir.jsonl');
  await writeFile(path, Array.from({ length: 12 }, (_, index) => JSON.stringify(record(`r${index}`))).join('\n') + '\n');
  const loaded = await loadRecords(path, 1, 10);
  assert.deepEqual(loaded.map(item => item.index), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.match(jobKey(loaded[0]), /^000001-[0-9a-f]{16}$/);
  assert.equal(recordDigest(loaded[0].record).length, 64);
});

test('all-mode permits an empty hard-state queue without inventing a teacher job', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teacher-empty-')), path = join(dir, 'empty.jsonl');
  await writeFile(path, '');
  assert.deepEqual(await loadRecords(path, 0, 0), []);
  const options = config(dir);
  const result = await collectBatch([], options, async () => { throw new Error('must not run'); });
  assert.deepEqual(result, { completed: 0, missing: [] });
  assert.equal(await readFile(options.output, 'utf8'), '');
});

test('staggered workers start their first jobs apart', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teacher-stagger-'));
  const records = [record('a'), record('b'), record('c')].map((value, index) => ({ index, record: value }));
  const started = [], t0 = Date.now();
  await collectBatch(records, { ...config(dir), workers: 3, workerStaggerMs: 40 }, async (item, provenance) => {
    started.push(Date.now() - t0); await new Promise(resolve => setTimeout(resolve, 150)); return row(item, provenance);
  });
  // Setup includes asynchronous filesystem work; measure staggering from the
  // first actual job instead of imposing a wall-clock ceiling on startup.
  assert.ok(started[1] - started[0] >= 35 && started[2] - started[0] >= 75, `start times ${started}`);
});

test('parallel completion merges in source order and matching jobs resume without calls', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teacher-resume-'));
  const records = [record('first'), record('second'), record('third')].map((value, index) => ({ index, record: value }));
  let calls = 0;
  await collectBatch(records, config(dir), async (item, provenance) => {
    calls++; await new Promise(resolve => setTimeout(resolve, (2 - item.index) * 8)); return row(item, provenance);
  });
  const merged = (await readFile(config(dir).output, 'utf8')).trim().split('\n').map(JSON.parse);
  assert.deepEqual(merged.map(item => item.task.program_ir.id), ['first', 'second', 'third']);
  await collectBatch(records, config(dir), async () => { throw new Error('resume called the model'); });
  assert.equal(calls, 3);
});

test('provenance invalidates old jobs and partial results remain resumable', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teacher-provenance-'));
  const records = [record('first'), record('second')].map((value, index) => ({ index, record: value }));
  await collectBatch(records, config(dir), async (item, provenance) => {
    if (item.index === 1) throw new Error('fixture failure'); return row(item, provenance);
  });
  assert.equal((await readFile(config(dir).output, 'utf8')).trim().split('\n').length, 1);
  let resumed = 0;
  await collectBatch(records, config(dir), async (item, provenance) => { resumed++; return row(item, provenance); });
  assert.equal(resumed, 1);
  let invalidated = 0;
  await collectBatch(records, config(dir, 'surface-b'), async (item, provenance) => {
    invalidated++; return row(item, provenance);
  });
  assert.equal(invalidated, 2);
  const provenance = expectedProvenance(records[0].record, config(dir, 'surface-b'));
  assert.equal(provenance.tool_surface_sha256, 'surface-b');
  assert.equal(provenance.runtime, 'typescript-native');
});

test('finished rows of an earlier run stand in for the same programs at other indexes', async () => {
  const earlier = await mkdtemp(join(tmpdir(), 'teacher-reuse-a-')), later = await mkdtemp(join(tmpdir(), 'teacher-reuse-b-'));
  const old = [record('kept'), record('stale'), record('migrated')].map((value, index) => ({ index, record: value }));
  await collectBatch(old, config(earlier), async (item, provenance) => row(item, provenance));
  const rows = (await readFile(config(earlier).output, 'utf8')).trim().split('\n').map(JSON.parse);
  delete rows[0].provenance.neuralese_server; // legacy default text transport remains reusable
  rows[1].provenance.model = 'other-teacher';
  rows[2].provenance.tool_surface_sha256 = 'surface-old'; rows[2].provenance.finish_surface_migration = 'return_result-status/1';
  rows.push({ ...rows[0], task: { program_ir: record('rolled') }, provenance: { ...rows[0].provenance, program_ir_sha256: undefined },
    trajectory: [{ phase: 'checkpoint', model_response: {} }] });
  const source = join(earlier, 'earlier.jsonl');
  await writeFile(source, rows.map(value => JSON.stringify(value)).join('\n') + '\n');
  // The same programs sit at new indexes, next to a new one, in a later shard.
  rows[3].provenance.program_ir_sha256 = expectedProvenance({ index: 0, record: record('rolled') }.record, config(earlier)).program_ir_sha256;
  const shard = [record('new'), record('migrated'), record('stale'), record('kept'), record('rolled')].map((value, index) => ({ index, record: value }));
  const ran = [];
  const options = { ...config(later), reuse: [source] };
  await collectBatch(shard, options, async (item, provenance) => { ran.push(item.record.id); return row(item, provenance); });
  assert.deepEqual(ran.sort(), ['new', 'rolled', 'stale'], 'rows from another model or with a rollover checkpoint are collected again');
  const merged = (await readFile(options.output, 'utf8')).trim().split('\n').map(JSON.parse);
  assert.deepEqual(merged.map(value => value.task.program_ir.id), ['new', 'migrated', 'stale', 'kept', 'rolled']);
  assert.equal(merged[3].provenance.reused_from.path, source);
  assert.equal(merged[1].provenance.reused_from.provenance.tool_surface_sha256, 'surface-old');
  await collectBatch(shard, options, async () => { throw new Error('reused rows were collected again'); });
});

test('a row reused once is judged by where it was collected when reused again', async () => {
  const first = await mkdtemp(join(tmpdir(), 'teacher-rereuse-a-')), second = await mkdtemp(join(tmpdir(), 'teacher-rereuse-b-')),
    third = await mkdtemp(join(tmpdir(), 'teacher-rereuse-c-'));
  const shard = [record('only')].map((value, index) => ({ index, record: value }));
  await collectBatch(shard, config(first, 'surface-origin'), async (item, provenance) => row(item, provenance));
  // Reused into a run on surface-b, then again into a run on surface-c: only the origin surface is declared.
  await collectBatch(shard, { ...config(second, 'surface-b'), reuse: [config(first).output], reuseSurfaces: ['surface-origin'] },
    async () => { throw new Error('collected instead of reused'); });
  await collectBatch(shard, { ...config(third, 'surface-c'), reuse: [config(second).output], reuseSurfaces: ['surface-origin'] },
    async () => { throw new Error('collected instead of reused'); });
  const merged = JSON.parse((await readFile(config(third).output, 'utf8')).trim());
  assert.equal(merged.provenance.reused_from.path, config(first).output, 'reused_from names the run that collected it');
  assert.equal(merged.provenance.reused_from.provenance.tool_surface_sha256, 'surface-origin');
});

test('a later row that does not qualify never hides an earlier one, and declared surfaces are reused', async () => {
  const earlier = await mkdtemp(join(tmpdir(), 'teacher-mask-a-')), later = await mkdtemp(join(tmpdir(), 'teacher-mask-b-'));
  const old = [record('one'), record('two')].map((value, index) => ({ index, record: value }));
  await collectBatch(old, config(earlier, 'surface-old'), async (item, provenance) => row(item, provenance));
  const rows = (await readFile(config(earlier).output, 'utf8')).trim().split('\n').map(JSON.parse);
  const good = join(earlier, 'good.jsonl'), masking = join(earlier, 'masking.jsonl');
  await writeFile(good, rows.map(value => JSON.stringify(value)).join('\n') + '\n');
  await writeFile(masking, JSON.stringify({ ...rows[0], provenance: { ...rows[0].provenance, model: 'other' } }) + '\n');
  const ran = [];
  const runner = async (item, provenance) => { ran.push(item.record.id); return row(item, provenance); };
  await collectBatch(old, { ...config(later), reuse: [good, masking] }, runner);
  assert.deepEqual(ran.sort(), ['one', 'two'], 'rows of another tool surface are not reused unless declared');
  const again = await mkdtemp(join(tmpdir(), 'teacher-mask-c-'));
  ran.length = 0;
  await collectBatch(old, { ...config(again), reuse: [good, masking], reuseSurfaces: ['surface-old'] }, runner);
  assert.deepEqual(ran, [], 'declared surface rows are reused, and the later disqualified row does not mask one');
});

test('a row collected under another turn limit is reused only if it stayed clear of both limits', async () => {
  const earlier = await mkdtemp(join(tmpdir(), 'teacher-turns-a-')), later = await mkdtemp(join(tmpdir(), 'teacher-turns-b-'));
  const shard = [record('short'), record('long')].map((value, index) => ({ index, record: value }));
  await collectBatch(shard, { ...config(earlier), maxTurns: 30 }, async (item, provenance) =>
    ({ ...row(item, provenance), trajectory: Array.from({ length: item.index ? 17 : 16 }, () => ({ phase: 'action' })) }));
  const ran = [];
  await collectBatch(shard, { ...config(later), maxTurns: 20, reuse: [config(earlier).output] },
    async (item, provenance) => { ran.push(item.record.id); return row(item, provenance); });
  assert.deepEqual(ran, ['long'], 'a run 4 turns from the new limit would have been told the turns left');
});

test('native collector journals model replies and replays them after an interrupted request', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teacher-turn-resume-'));
  let requests = 0, interrupted = false;
  const replies = [
    ['eval', { code: 'const answer: number = 1; return answer' }],
    ['return_result', { status: 'success' }],
  ];
  const server = createServer((request, response) => {
    let body = '';
    request.setEncoding('utf8'); request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      requests++;
      if (!interrupted && requests === 2) { interrupted = true; request.socket.destroy(); return; }
      const logical = requests === 1 ? 0 : requests - 2;
      const reply = replies[logical];
      const message = reply ? { role: 'assistant', content: '', tool_calls: [{ id: `c${logical}`,
        type: 'function', function: { name: reply[0], arguments: JSON.stringify(reply[1]) } }] } :
        { role: 'assistant', content: '' };
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ choices: [{ message }], usage: { prompt_tokens: 10, completion_tokens: 4 } }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = server.address().port, item = { index: 0, record: record('resumable-turns') };
    const options = { ...config(dir), workers: 1, endpoint: `http://127.0.0.1:${port}`,
      systemPrompt: defaultSystemPrompt, toolSurfaceSha256: await defaultToolSurfaceHash(),
      transportRetries: 1, requestRetries: 0, retryDelayMs: 0 };
    const result = await collectBatch([item], options, nativeJobRunner(options));
    assert.equal(result.completed, 1);
    assert.equal(requests, 3, 'the first decoded response must be replayed locally after interruption');
    const output = JSON.parse((await readFile(options.output, 'utf8')).trim());
    assert.equal(output.outcome.accepted, true);
    assert.equal(output.trajectory.length, 2);
    assert.equal(output.request_telemetry.starts.length, 3, 'the failed transport start remains in the successful retry row');
    assert.equal(output.request_telemetry.starts.filter(start => start.status === 'failed').length, 1);
    assert.equal(output.request_telemetry.starts.reduce((sum, start) => sum + start.chat_transport_starts, 0), 3);
    assert.equal(output.request_telemetry.attempt_ids.length, 2);
    await assert.rejects(readFile(join(options.jobs, `${jobKey(item)}.partial.json`)), /ENOENT/);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('a resumed attempt writes the canonical action frame for every replayed turn, as for a fresh one', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teacher-replay-frames-'));
  const server = createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'continue' } }],
      usage: { prompt_tokens: 10, completion_tokens: 2 } }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const item = { index: 0, record: record('replay-frames') };
    const run = async (driver) => {
      for (const n of [1, 2, 3, 4]) await driver({ messages: [{ role: 'user', content: `turn ${n}` }], tools: [] });
      return { trace: [] };
    };
    const base = { ...config(dir), workers: 1, endpoint: `http://127.0.0.1:${server.address().port}`,
      systemPrompt: defaultSystemPrompt, transportRetries: 0,
      execution: { identity: 'replay-frames/1', run: async (_record, driver) => run(driver) } };
    const evidenceOf = async () => {
      const partial = JSON.parse(await readFile(join(base.jobs, `${jobKey(item)}.partial.json`), 'utf8'));
      const manifest = partial.evidence_snapshots.at(-1);
      const rows = (await readFile(join(base.jobs, manifest.path), 'utf8')).trim().split('\n').filter(Boolean)
        .map(line => JSON.parse(line).payload);
      return { partial, rows };
    };
    const first_options = { ...base, maxModelRequests: 2 };
    assert.deepEqual((await collectBatch([item], first_options, nativeJobRunner(first_options))).missing, [0]);
    const first = await evidenceOf();
    assert.equal(first.partial.turns.length, 2);
    // Resume: the two saved turns are replayed, one more is live, then the (renewed) budget stops the case.
    const resumed_options = { ...base, maxModelRequests: 1 };
    assert.deepEqual((await collectBatch([item], resumed_options, nativeJobRunner(resumed_options))).missing, [0]);
    const { partial, rows } = await evidenceOf();
    const frames = rows.filter(row => row?.kind === 'teacher_action_frame');
    assert.equal(rows.some(row => row?.kind === 'provider_frame'), false, 'no second, non-canonical frame kind');
    assert.deepEqual(frames.map(frame => frame.source).slice(0, 2), ['journal_replay', 'journal_replay']);
    assert.deepEqual(frames.map(frame => frame.saved_turn_index), partial.turns.map((_, index) => index),
      'every saved turn, replayed or fresh, has one frame bound to its saved index');
    for (const frame of frames) {
      assert.equal(frame.request_sha256, partial.turns[frame.saved_turn_index].request_sha256);
      assert.equal(frame.response_frame.phase, 'action');
    }
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('requests wait for room in the shared KV buffer, first come first served, and an oversized one runs alone', async () => {
  const kv = new KvBudget(100), order = [];
  await kv.acquire(60); order.push('a');
  const b = kv.acquire(50).then(() => order.push('b'));
  const c = kv.acquire(10).then(() => order.push('c'));
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.deepEqual(order, ['a'], 'b does not fit beside a, and c waits behind b');
  kv.release(60); await b; await c;
  assert.deepEqual(order, ['a', 'b', 'c']);
  kv.release(50); kv.release(10);
  await kv.acquire(500); order.push('huge');
  assert.deepEqual(order.at(-1), 'huge', 'a request larger than the buffer runs when nothing else is in flight');
  kv.release(500);
});


test('the native collector records the actions of child nl calls in the ledger, by their own call', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teacher-child-ledger-'));
  const server = createServer((request, response) => {
    let body = '';
    request.setEncoding('utf8'); request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const { messages } = JSON.parse(body);
      // The root evaluates once, which stages its result, and then confirms that result.
      const child = String(messages[1].content).includes('nl@');
      const started = messages.some(message => message.role === 'tool' && String(message.content).includes('Staged'));
      const reply = child ? ['return_result', { status: 'success', value: true }] :
        started ? ['return_result', { status: 'success' }] : ['eval', { code: 'const odd = await nl<boolean>`Is value odd?`(1); return odd ? 1 : 0;' }];
      const message = reply ? { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function',
        function: { name: reply[0], arguments: JSON.stringify(reply[1]) } }] } : { role: 'assistant', content: '' };
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ choices: [{ message }], usage: { prompt_tokens: 10, completion_tokens: 4 } }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const item = { index: 0, record: record('child-ledger') };
    const options = { ...config(dir), workers: 1, endpoint: `http://127.0.0.1:${server.address().port}`,
      systemPrompt: defaultSystemPrompt, toolSurfaceSha256: await defaultToolSurfaceHash(), transportRetries: 1, retryDelayMs: 0 };
    await collectBatch([item], options, nativeJobRunner(options));
    const output = JSON.parse((await readFile(options.output, 'utf8')).trim());
    const ledger = output.outcome.action_ledger;
    const calls = new Set(ledger.map(event => event.call_id));
    assert.equal(calls.size, 2, 'the root call and its child each have actions');
    assert.ok(ledger.some(event => event.name === 'return_result' && event.arguments.value === true), 'the child finish is logged');
    const bounded = { ...options, jobs: join(dir, 'bounded-jobs'), output: join(dir, 'bounded.jsonl'),
      maxTurns: 2, modelConcurrency: 1, maxModelRequests: 1 };
    const stopped = await collectBatch([item], bounded, nativeJobRunner(bounded));
    assert.deepEqual(stopped.missing, [0], 'the root and child share one model request budget');
    assert.match(await readFile(join(bounded.jobs, '000000.error.json'), 'utf8'), /whole-case model request budget/);
    assert.equal(await readFile(bounded.output, 'utf8'), '', 'budget exhaustion is never admitted as a result');
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('a reasoned decision counts once against the whole-case request budget', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teacher-budget-decision-'));
  let requests = 0;
  const server = createServer((request, response) => {
    requests++;
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'reasoning' } }],
      usage: { prompt_tokens: 10, completion_tokens: 2 } }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const item = { index: 0, record: record('budget-decision') };
    const options = { ...config(dir), workers: 1, endpoint: `http://127.0.0.1:${server.address().port}`,
      systemPrompt: defaultSystemPrompt, maxModelRequests: 2, transportRetries: 0,
      execution: { identity: 'budget-decision-test/1', run: async (_record, driver) => {
        const messages = [{ role: 'user', content: 'judge' }];
        for (let index = 0; index < 4; index++)
          await driver({ messages, tools: [], decision_reasoning: { index, samples: 4 } });
        await driver({ messages: [{ role: 'user', content: 'act' }], tools: [] });
        await assert.rejects(driver({ messages: [{ role: 'user', content: 'act again' }], tools: [] }),
          error => error.code === 'NATLANG_MODEL_REQUEST_BUDGET');
        return { trace: [] };
      } } };
    await collectBatch([item], options, nativeJobRunner(options));
    assert.equal(requests, 5, 'four reasoning samples and one action were sent; the third counted call was refused');
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('a case that declares episode_model_calls raises the run budget for itself, never lowers it', async () => {
  const declared = n => ({ ...record('declared'), semantics: { ...record('declared').semantics, episode_model_calls: n } });
  assert.equal(caseModelRequestBudget(record('plain'), 40), 40);
  assert.equal(caseModelRequestBudget(declared(84), 40), 84);
  assert.equal(caseModelRequestBudget(declared(12), 40), 40, 'a declaration below the run budget keeps the run budget');
  assert.equal(caseModelRequestBudget(declared(84), undefined), undefined, 'an unbudgeted run stays unbudgeted');
  assert.throws(() => caseModelRequestBudget(declared(0), 40), /positive integer/);
  process.env.NATLANG_CASE_MODEL_CALLS = '0';
  try { assert.equal(caseModelRequestBudget(declared(84), 40), 40, 'the opt-out ignores declarations'); }
  finally { delete process.env.NATLANG_CASE_MODEL_CALLS; }
  const dir = await mkdtemp(join(tmpdir(), 'teacher-declared-budget-'));
  let requests = 0;
  const server = createServer((request, response) => {
    requests++;
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'continue' } }],
      usage: { prompt_tokens: 10, completion_tokens: 2 } }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const item = { index: 0, record: declared(3) };
    const options = { ...config(dir), workers: 1, endpoint: `http://127.0.0.1:${server.address().port}`,
      systemPrompt: defaultSystemPrompt, maxModelRequests: 1, transportRetries: 0,
      execution: { identity: 'declared-budget-test/1', run: async (_record, driver) => {
        const request = { messages: [{ role: 'user', content: 'one request' }], tools: [] };
        for (let index = 0; index < 3; index++) await driver(request);
        await assert.rejects(driver(request), error => error.code === 'NATLANG_MODEL_REQUEST_BUDGET');
        return { trace: [] };
      } } };
    await collectBatch([item], options, nativeJobRunner(options));
    assert.equal(requests, 3, 'the case declared three calls against a run budget of one');
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('whole-case request exhaustion aborts nested execution while preserving the resumable partial', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teacher-budget-abort-'));
  let requests = 0, runSignal;
  const server = createServer((request, response) => {
    requests++;
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'continue' } }],
      usage: { prompt_tokens: 10, completion_tokens: 2 } }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const item = { index: 0, record: record('budget-abort') };
    const options = { ...config(dir), workers: 1, endpoint: `http://127.0.0.1:${server.address().port}`,
      systemPrompt: defaultSystemPrompt, maxModelRequests: 1, transportRetries: 0,
      execution: { identity: 'budget-abort-test/1', run: async (_record, driver, runtime) => {
        runSignal = runtime.signal;
        const request = { messages: [{ role: 'user', content: 'one request' }], tools: [] };
        await driver(request);
        await assert.rejects(driver(request), error => error.code === 'NATLANG_MODEL_REQUEST_BUDGET');
        assert.equal(runtime.signal.aborted, true, 'the budget error aborts the whole execution tree');
        await assert.rejects(driver(request), error => error.code === 'NATLANG_MODEL_REQUEST_BUDGET',
          'subsequent child or parent retries see the terminal cap without starting another request');
        return { trace: [] };
      } } };
    const result = await collectBatch([item], options, nativeJobRunner(options));
    assert.deepEqual(result.missing, [0]);
    assert.equal(requests, 1, 'only the in-budget request reaches the model');
    assert.equal(runSignal.aborted, true);
    assert.match(await readFile(join(options.jobs, '000000.error.json'), 'utf8'), /whole-case model request budget/);
    assert.equal(JSON.parse(await readFile(join(options.jobs, '000000.error.json'), 'utf8')).code,
      'NATLANG_MODEL_REQUEST_BUDGET', 'the supervisor can identify collection limits without parsing prose');
    const partial = JSON.parse(await readFile(join(options.jobs, `${jobKey(item)}.partial.json`), 'utf8'));
    assert.equal(partial.turns.length, 1, 'the completed response remains available for an explicit resume');
    assert.equal(await readFile(options.output, 'utf8'), '', 'budget exhaustion does not produce an admitted result');
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('a teacher cannot self-grade and the judge shares the whole-case request budget', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teacher-judge-budget-'));
  const base = { ...config(dir), workers: 1, endpoint: 'http://127.0.0.1:1',
    judgeModel: { modelId: 'teacher', endpoint: 'http://127.0.0.1:1' } };
  assert.throws(() => nativeJobRunner(base), /distinct model IDs/);
  const server = createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '',
      tool_calls: [{ id: 'c1', type: 'function', function: { name: 'return_result',
        arguments: JSON.stringify({ status: 'success', value: 1 }) } }] } }],
      usage: { prompt_tokens: 10, completion_tokens: 4 } }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const item = { index: 0, record: record('judge-budget') };
    item.record.semantics.oracle = { level: 'judged', rubric: 'Return one.' };
    const options = { ...base, endpoint: `http://127.0.0.1:${server.address().port}`,
      judgeModel: { modelId: 'independent-judge', endpoint: 'http://127.0.0.1:1' },
      maxModelRequests: 1, maxTurns: 2, transportRetries: 1 };
    const result = await collectBatch([item], options, nativeJobRunner(options));
    assert.deepEqual(result.missing, [0]);
    assert.match(await readFile(join(options.jobs, '000000.error.json'), 'utf8'), /whole-case model request budget/);
    assert.equal(await readFile(options.output, 'utf8'), '');
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('parallel judgments complete plan/action pairs and retain durable progress at the request cap', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teacher-paired-plans-'));
  const kinds = [];
  const server = createServer((request, response) => {
    let body = '';
    request.setEncoding('utf8'); request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const payload = JSON.parse(body), planning = payload.tools[0].function.name === 'execution_plan';
      kinds.push(planning ? 'plan' : 'action');
      const child = String(payload.messages[1].content).includes('nl@');
      const started = payload.messages.some(m => m.role === 'tool' && String(m.content).includes('Staged'));
      const call = planning ? ['execution_plan', { plan: 'Read the argument and return one; aggregate in the root.' }] :
        child ? ['return_result', { status: 'success', value: 1 }] : started ? ['return_result', { status: 'success', value: 3 }] :
        ['eval', { code: 'const values = await Promise.all([1,2,3].map(item => nl<number>`Return one.`(item))); return values.reduce((sum, value) => sum + value, 0);' }];
      const message = { role: 'assistant', content: '', tool_calls: [{ id: 'paired', type: 'function',
        function: { name: call[0], arguments: JSON.stringify(call[1]) } }] };
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ choices: [{ message }], usage: { prompt_tokens: 10, completion_tokens: 4 } }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const item = { index: 0, record: record('paired-plans') };
    item.record.semantics.expected = 3;
    const options = { ...config(dir), workers: 1, endpoint: `http://127.0.0.1:${server.address().port}`,
      systemPrompt: defaultSystemPrompt, modelConcurrency: 1, executionPlans: true, maxModelRequests: 6,
      transportRetries: 0, toolSurfaceSha256: await defaultToolSurfaceHash() };
    const stopped = await collectBatch([item], options, nativeJobRunner(options));
    assert.deepEqual(stopped.missing, [0]);
    assert.deepEqual(kinds, ['plan','action','plan','action','plan','action']);
    const partial = JSON.parse(await readFile(join(options.jobs, `${jobKey(item)}.partial.json`), 'utf8'));
    assert.equal(partial.turns.length, 3, 'root plus two finished child actions survive exhaustion');
    assert.equal(partial.turns.filter(t => t.response.calls[0][0] === 'return_result').length, 2);
    const evidence = partial.evidence_snapshots.at(-1);
    assert.equal(evidence.schema, 'natlang.teacher_partial_evidence/1');
    assert.equal(evidence.status, 'execution_interrupted');
    const evidencePath = join(options.jobs, evidence.path);
    const evidenceBytes = await readFile(evidencePath);
    assert.equal(createHash('sha256').update(evidenceBytes).digest('hex'), evidence.sha256);
    assert.equal(evidenceBytes.length, evidence.bytes);
    const evidenceRows = evidenceBytes.toString('utf8').trim().split('\n').map(JSON.parse);
    for (const { record_sha256, ...base } of evidenceRows)
      assert.equal(record_sha256, createHash('sha256').update(canonical(base)).digest('hex'),
        'each streamed record authenticates its payload');
    assert.ok(evidenceRows.some(row => row.payload.kind === 'provider_exchange' && row.payload.request && row.payload.response),
      'actual provider request and response frames are preserved');
    assert.ok(evidenceRows.some(row => row.payload.kind === 'teacher_action_frame'),
      'the runtime-facing action pair is preserved separately from required execution-plan exchanges');
    const interrupted = evidenceRows.find(row => row.payload.kind === 'execution_snapshot');
    assert.equal(interrupted.payload.status, 'interrupted');
    assert.ok(evidenceRows.some(row => row.payload.kind === 'trace_event'), 'observed native trace events are preserved');
    assert.ok(evidenceRows.some(row => row.payload.kind === 'invocation_snapshot'), 'completed child invocation metadata is preserved');
    assert.equal(evidenceRows.some(row => row.payload.kind === 'final_case_outcome'), false,
      'an interrupted trace snapshot never invents final case success');
    kinds.length = 0;
    const resumed = await collectBatch([item], options, nativeJobRunner(options));
    assert.equal(resumed.completed, 1, 'saved child decisions resume without spending the budget again');
    assert.deepEqual(kinds, ['plan','action','plan','action']);
    const row = JSON.parse((await readFile(options.output, 'utf8')).trim());
    assert.equal(row.outcome.accepted, true);
    assert.equal(row.request_telemetry.starts.length, 10, 'the terminal row includes all starts from both collector attempts');
    assert.equal(row.request_telemetry.starts.filter(start => start.purpose === 'planner').length, 5);
    assert.equal(row.request_telemetry.starts.filter(start => start.purpose === 'action').length, 5);
    assert.equal(new Set(row.request_telemetry.starts.map(start => start.attempt_id)).size, 2);
    assert.equal(row.request_telemetry.attempt_ids.length, 2);
    await assert.rejects(readFile(evidencePath), /ENOENT/, 'the completed result replaces the partial evidence sidecar');
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('terminal rows retain exact admitted sender starts and distinguish planner retries from action sends', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teacher-request-telemetry-'));
  const received = [];
  const server = createServer((request, response) => {
    let body = '';
    request.setEncoding('utf8'); request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const payload = JSON.parse(body), planner = payload.tools.length === 1 &&
        payload.tools[0].function.name === 'execution_plan';
      received.push(planner ? 'planner' : 'action');
      const n = received.filter(kind => kind === 'planner').length;
      const actionN = received.filter(kind => kind === 'action').length;
      const call = planner && n === 1 ? ['eval', { code: 'not a plan' }] :
        planner ? ['execution_plan', { plan: 'Read the prompt and return the result.' }] :
          ['eval', { code: 'return 1;' }];
      const callArguments = !planner && actionN === 1 ? '{' : JSON.stringify(call[1]);
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '', tool_calls: [{
        id: `telemetry-${received.length}`, type: 'function', function: { name: call[0], arguments: callArguments } }] } }],
        usage: { prompt_tokens: 8, completion_tokens: 2 } }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const item = { index: 0, record: record('request-telemetry') };
    const options = { ...config(dir), workers: 1, endpoint: `http://127.0.0.1:${server.address().port}`,
      systemPrompt: defaultSystemPrompt, toolSurfaceSha256: await defaultToolSurfaceHash(), executionPlans: true,
      transportRetries: 0, execution: { identity: 'telemetry-adapter/1', run: async (_record, driver) => {
        await driver({ invocation_id: 'telemetry-fixture', messages: [{ role: 'user', content: 'Do one task.' }],
          tools: [{ type: 'function', function: { name: 'eval', parameters: { type: 'object' } } }],
          max_tokens: 64 });
        return { outcome: { accepted: true }, trace: [] };
      } } };
    const result = await collectBatch([item], options, nativeJobRunner(options));
    assert.equal(result.completed, 1);
    assert.deepEqual(received, ['planner', 'planner', 'action', 'action']);
    const row = JSON.parse((await readFile(options.output, 'utf8')).trim());
    const telemetry = row.request_telemetry;
    assert.equal(telemetry.scope.includes('physical network attempts and upstream model steps unknown'), true);
    assert.equal(telemetry.sampled_logical_turns, 1);
    assert.equal(telemetry.planned_action_turns, 1);
    assert.equal(telemetry.planner_fallback_turns, 0);
    assert.equal(telemetry.starts.reduce((sum, start) => sum + start.chat_transport_starts, 0), 4);
    assert.equal(telemetry.starts.reduce((sum, start) => sum + start.chat_transport_retry_starts, 0), 1);
    assert.deepEqual(telemetry.starts.map(start => [start.purpose, start.planner_attempt, start.plan_status, start.status]), [
      ['planner', 1, null, 'completed'], ['planner', 2, null, 'completed'], ['action', null, 'planned', 'completed'],
    ]);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('retry waits are durable, abortable, and removed without producing a training result', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teacher-backoff-'));
  const options = { ...config(dir), workers: 1, transportRetries: 1, retryDelayMs: 10000 };
  const item = { index: 0, record: record('abort-backoff') }, controller = new AbortController();
  let calls = 0;
  const collecting = collectBatch([item], options, async () => {
    calls++;
    throw new Error('rate limit');
  }, controller.signal);
  const path = join(options.jobs, `${jobKey(item)}.retry.json`);
  let event;
  try {
    for (let i = 0; i < 200; i++) {
      try { event = JSON.parse(await readFile(path, 'utf8')); break; }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    assert.equal(event.reason, 'rate_limit');
    assert.equal(event.attempt, 1);
    assert.ok(event.until > Date.now());
  } finally { controller.abort(); }
  assert.deepEqual((await collecting).missing, [0]);
  assert.equal(calls, 1);
  await assert.rejects(readFile(path), /ENOENT/);
  assert.equal(await readFile(options.output, 'utf8'), '');
});

test('same-request provider retry preserves prior actions and retries byte-identical request without rerunning the case', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teacher-request-retry-'));
  const received = [], executionRuns = [], server = createServer((request, response) => {
    let body = ''; request.setEncoding('utf8'); request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const payload = JSON.parse(body); received.push({ raw: body, payload });
      if (received.length === 2) {
        response.writeHead(503, { 'content-type': 'application/json', 'retry-after': '0' });
        response.end(JSON.stringify({ error: { code: 'provider_retry', provider_retryable: true } })); return;
      }
      const code = received.length === 1 ? 'firstAction()' : 'secondAction()';
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '', tool_calls: [{
        id: `call-${received.length}`, type: 'function', function: { name: 'eval', arguments: JSON.stringify({ code }) } }] } }] }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const item = { index: 0, record: record('same-request-retry') };
    const options = { ...config(dir), workers: 1, endpoint: `http://127.0.0.1:${server.address().port}`,
      systemPrompt: defaultSystemPrompt, toolSurfaceSha256: await defaultToolSurfaceHash(), transportRetries: 3,
      requestRetries: 1, retryDelayMs: 0, maxModelRequests: 3,
      execution: { identity: 'request-retry-fixture/1', run: async (_record, driver) => {
        executionRuns.push(1);
        const request = code => ({ invocation_id: `invocation-${code}`, messages: [{ role: 'user', content: code }],
          tools: [{ type: 'function', function: { name: 'eval', parameters: { type: 'object' } } }], max_tokens: 64 });
        const first = await driver(request('first'));
        const second = await driver(request('second'));
        return { outcome: { accepted: true }, trace: [...first.calls, ...second.calls] };
      } } };
    const result = await collectBatch([item], options, nativeJobRunner(options));
    assert.equal(result.completed, 1);
    assert.equal(executionRuns.length, 1, 'request retry must not rerun the authored case');
    assert.deepEqual(received.map(value => value.payload.messages.at(-1).content), ['first', 'second', 'second']);
    assert.equal(received[1].raw, received[2].raw, 'failed request is retried unchanged');
    assert.equal(received[0].payload.messages.at(-1).content, 'first', 'earlier successful action was sent once');
    const job = JSON.parse((await readFile(options.output, 'utf8')).trim());
    assert.equal(job.request_telemetry.starts.length, 3);
    assert.deepEqual(job.request_telemetry.starts.map(entry => entry.request_ordinal), [1, 2, 3]);
    assert.deepEqual(job.request_telemetry.starts.map(entry => entry.request_retry_index ?? 0), [0, 0, 1]);
    assert.equal(job.request_telemetry.request_retry_limit, 1);
    assert.equal(job.request_telemetry.request_retries.length, 1);
    assert.equal(job.request_telemetry.request_retries[0].failed_request_ordinal, 2);
    assert.equal(job.request_telemetry.request_retries[0].error.provider_code, 'provider_retry');
    assert.equal(job.request_telemetry.request_retries[0].request_sha256.length, 64);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('exhausted same-request retries do not trigger configured whole-case replay', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teacher-request-retry-exhaust-'));
  let calls = 0, runs = 0;
  const server = createServer((request, response) => {
    calls++; let body = ''; request.setEncoding('utf8'); request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const payload = JSON.parse(body);
      if (calls === 1) {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '', tool_calls: [{ id: 'first', type: 'function',
          function: { name: 'eval', arguments: JSON.stringify({ code: 'firstAction()' }) } }] } }] }));
      } else {
        response.writeHead(503, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ error: { code: 'provider_retry' } }));
      }
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const item = { index: 0, record: record('retry-exhaustion') };
    const options = { ...config(dir), workers: 1, endpoint: `http://127.0.0.1:${server.address().port}`,
      systemPrompt: defaultSystemPrompt, toolSurfaceSha256: await defaultToolSurfaceHash(), transportRetries: 3,
      requestRetries: 1, retryDelayMs: 0, execution: { identity: 'request-retry-exhaust-fixture/1', run: async (_record, driver) => {
        runs++;
        const request = content => ({ messages: [{ role: 'user', content }],
          tools: [{ type: 'function', function: { name: 'eval', parameters: { type: 'object' } } }], max_tokens: 64 });
        await driver(request('first'));
        await driver(request('outage'));
        return { outcome: { accepted: true }, trace: [] };
      } } };
    const result = await collectBatch([item], options, nativeJobRunner(options));
    assert.deepEqual(result.missing, [0]);
    assert.equal(calls, 3, 'first success plus failed request and one resend');
    assert.equal(runs, 1, 'exhaustion marker suppresses whole-case replay');
    const failure = JSON.parse(await readFile(join(options.jobs, '000000.error.json'), 'utf8'));
    assert.equal(failure.code, 'NATLANG_PROVIDER_REQUEST_RETRIES_EXHAUSTED');
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('refused credentials end the request as exhausted provider retries without a resend', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teacher-request-auth-'));
  let calls = 0;
  const server = createServer((_request, response) => {
    calls++; response.writeHead(401, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ error: { message: 'token expired' } }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const item = { index: 0, record: record('auth-refused') };
    const options = { ...config(dir), workers: 1, endpoint: `http://127.0.0.1:${server.address().port}`,
      systemPrompt: defaultSystemPrompt, toolSurfaceSha256: await defaultToolSurfaceHash(), transportRetries: 3,
      requestRetries: 4, retryDelayMs: 0, execution: { identity: 'request-auth-fixture/1', run: async (_record, driver) => {
        await driver({ messages: [{ role: 'user', content: 'refused' }],
          tools: [{ type: 'function', function: { name: 'eval', parameters: { type: 'object' } } }], max_tokens: 64 });
        return { outcome: { accepted: true }, trace: [] };
      } } };
    const result = await collectBatch([item], options, nativeJobRunner(options));
    assert.deepEqual(result.missing, [0]);
    assert.equal(calls, 1, 'no resend and no whole-case replay of refused credentials');
    const failure = JSON.parse(await readFile(join(options.jobs, '000000.error.json'), 'utf8'));
    assert.equal(failure.code, 'NATLANG_PROVIDER_REQUEST_RETRIES_EXHAUSTED');
    assert.match(failure.message ?? JSON.stringify(failure), /provider request retry exhausted/);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('request retry backoff honors cancellation and records it before sleeping', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teacher-request-retry-abort-'));
  let calls = 0;
  const server = createServer((_request, response) => {
    calls++; response.writeHead(503, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ error: { code: 'provider_retry' } }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const controller = new AbortController();
  try {
    const item = { index: 0, record: record('retry-abort') };
    const options = { ...config(dir), workers: 1, endpoint: `http://127.0.0.1:${server.address().port}`,
      systemPrompt: defaultSystemPrompt, toolSurfaceSha256: await defaultToolSurfaceHash(), transportRetries: 0,
      requestRetries: 1, retryDelayMs: 10000,
      execution: { identity: 'request-retry-abort-fixture/1', run: async (_record, driver) => {
        await driver({ messages: [{ role: 'user', content: 'abort after failure' }],
          tools: [{ type: 'function', function: { name: 'eval', parameters: { type: 'object' } } }], max_tokens: 64 });
        return { outcome: { accepted: true }, trace: [] };
      } } };
    const collecting = collectBatch([item], options, nativeJobRunner(options), controller.signal);
    const partialPath = join(options.jobs, `${jobKey(item)}.partial.json`);
    let partial, evidence = [];
    for (let i = 0; i < 300; i++) {
      try {
        partial = JSON.parse(await readFile(partialPath, 'utf8'));
        const snapshot = partial.evidence_snapshots?.[0];
        if (snapshot) {
          const path = join(options.jobs, snapshot.path);
          evidence = (await readFile(path, 'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse);
          if (evidence.some(row => row.payload?.kind === 'collector_provider_request_retry_scheduled')) break;
        }
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal(evidence.some(row => row.payload?.kind === 'collector_provider_request_retry_scheduled'), true);
    controller.abort(new Error('cancel retry backoff'));
    assert.deepEqual((await collecting).missing, [0]);
    assert.equal(calls, 1, 'abort prevents the resend');
  } finally { controller.abort(); await new Promise(resolve => server.close(resolve)); }
});

test('partial resume keeps the execution namespace while logical program identity stays stable', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teacher-execution-namespace-'));
  const item = { index: 0, record: record('execution-namespace') };
  let runs = 0;
  const observedRunIds = [];
  const options = { ...config(dir), workers: 1, endpoint: 'http://127.0.0.1:1',
    execution: { identity: 'execution-namespace-fixture/1', run: async (_record, _driver, runtime) => {
      runs++;
      observedRunIds.push(runtime.runId);
      if (runs === 1) throw new Error('interrupt after attempt namespace is persisted');
      return { outcome: { accepted: true }, trace: [] };
    } } };
  assert.deepEqual((await collectBatch([item], options, nativeJobRunner(options))).missing, [0]);
  const partialPath = join(options.jobs, `${jobKey(item)}.partial.json`);
  const partial = JSON.parse(await readFile(partialPath, 'utf8'));
  assert.match(partial.execution_attempt_id, /^[0-9a-f-]{36}$/i);
  const logicalRunId = programRunId(item.index, expectedProvenance(item.record, options));
  assert.equal(observedRunIds[0], `${logicalRunId}/execution-${partial.execution_attempt_id}`);
  await unlink(join(options.jobs, '000000.error.json'));
  assert.deepEqual((await collectBatch([item], options, nativeJobRunner(options))).missing, []);
  assert.equal(observedRunIds[1], observedRunIds[0], 'resuming the same partial job retains its runtime/CallStore tree ID');
  assert.equal(programRunId(item.index, expectedProvenance(item.record, options)), logicalRunId,
    'the logical request-journal identity remains independent of the concrete attempt namespace');
  const resultPath = join(options.jobs, `${jobKey(item)}.result.json`);
  const finished = JSON.parse(await readFile(resultPath, 'utf8'));
  assert.deepEqual(finished.execution_identity, { schema: 'natlang.teacher_execution_identity/1',
    logical_run_id: logicalRunId, execution_run_id: observedRunIds[1],
    execution_attempt_id: partial.execution_attempt_id });
  await unlink(resultPath);
  assert.deepEqual((await collectBatch([item], options, nativeJobRunner(options))).missing, []);
  const fresh = JSON.parse(await readFile(resultPath, 'utf8'));
  assert.notEqual(observedRunIds[2], observedRunIds[1], 'a completed job rerun gets a new root CallStore namespace');
  assert.equal(fresh.execution_identity.logical_run_id, logicalRunId);
  assert.equal(fresh.execution_identity.execution_run_id, observedRunIds[2]);
  assert.notEqual(fresh.execution_identity.execution_attempt_id, partial.execution_attempt_id);
});

for (const eachResend of [false, true]) test(`request budget ${eachResend ? 'counts each provider resend (opt-out)' : 'counts a resent request once'}`, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teacher-request-retry-budget-'));
  let calls = 0;
  const server = createServer((_request, response) => {
    calls++;
    if (calls === 2) {   // the actor restarts under the second request: its resend is answered
      response.writeHead(503, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: { code: 'provider_retry' } }));
      return;
    }
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '', tool_calls: [{ id: `call-${calls}`,
      type: 'function', function: { name: 'eval', arguments: JSON.stringify({ code: 'action()' }) } }] } }] }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const saved = process.env.NATLANG_BUDGET_EACH_RESEND;
  if (eachResend) process.env.NATLANG_BUDGET_EACH_RESEND = '1'; else delete process.env.NATLANG_BUDGET_EACH_RESEND;
  try {
    const item = { index: 0, record: record('retry-budget') };
    const options = { ...config(dir), workers: 1, endpoint: `http://127.0.0.1:${server.address().port}`,
      systemPrompt: defaultSystemPrompt, toolSurfaceSha256: await defaultToolSurfaceHash(), transportRetries: 0,
      requestRetries: 1, retryDelayMs: 0, maxModelRequests: 2,
      execution: { identity: 'request-retry-budget-fixture/1', run: async (_record, driver) => {
        const request = content => ({ messages: [{ role: 'user', content }],
          tools: [{ type: 'function', function: { name: 'eval', parameters: { type: 'object' } } }], max_tokens: 64 });
        await driver(request('first')); await driver(request('second, resent once'));
        return { outcome: { accepted: true }, trace: [] };
      } } };
    const result = await collectBatch([item], options, nativeJobRunner(options));
    if (eachResend) {
      assert.deepEqual(result.missing, [0]);
      assert.equal(calls, 2, 'the resend consumes a budget slot and is rejected before another send');
      const failure = JSON.parse(await readFile(join(options.jobs, '000000.error.json'), 'utf8'));
      assert.match(failure.error, /request budget exceeded/);
    } else {
      assert.deepEqual(result.missing, [], 'two model calls fit a budget of two although one was resent');
      assert.equal(calls, 3);
    }
  } finally {
    if (saved === undefined) delete process.env.NATLANG_BUDGET_EACH_RESEND; else process.env.NATLANG_BUDGET_EACH_RESEND = saved;
    await new Promise(resolve => server.close(resolve));
  }
});

test('explicit provider non-retryability blocks both request and whole-case resend', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teacher-request-retry-reject-'));
  const errors = [{ code: 'NON_BRIDGE_TOOL_USE' }, { code: 'provider_busy', provider_retryable: false }];
  let calls = 0;
  const server = createServer((_request, response) => {
    const error = errors[calls++]; response.writeHead(error.code === 'NON_BRIDGE_TOOL_USE' ? 502 : 503,
      { 'content-type': 'application/json' });
    response.end(JSON.stringify({ error }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    for (let i = 0; i < errors.length; i++) {
      const item = { index: i, record: record(`provider-nonretry-${i}`) };
      const options = { ...config(dir), jobs: join(dir, `jobs-${i}`), output: join(dir, `out-${i}.jsonl`), workers: 1,
        endpoint: `http://127.0.0.1:${server.address().port}`, systemPrompt: defaultSystemPrompt,
        toolSurfaceSha256: await defaultToolSurfaceHash(), transportRetries: 3, requestRetries: 1, retryDelayMs: 0,
        execution: { identity: 'provider-nonretry-fixture/1', run: async (_record, driver) => {
          await driver({ messages: [{ role: 'user', content: 'attempt once' }],
            tools: [{ type: 'function', function: { name: 'eval', parameters: { type: 'object' } } }], max_tokens: 64 });
          return { outcome: { accepted: true }, trace: [] };
        } } };
      const result = await collectBatch([item], options, nativeJobRunner(options));
      assert.deepEqual(result.missing, [i]);
      assert.equal(calls, i + 1, 'non-retryable provider response does not resend');
    }
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('retry limits and delays reject invalid collector configuration', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teacher-retry-config-'));
  const base = { ...config(dir), endpoint: 'http://127.0.0.1:1' };
  assert.throws(() => nativeJobRunner({ ...base, requestRetries: -1 }), /requestRetries/);
  assert.throws(() => nativeJobRunner({ ...base, transportRetries: 1.5 }), /transportRetries/);
  for (const retryDelayMs of [Number.NaN, Number.POSITIVE_INFINITY, -1])
    assert.throws(() => nativeJobRunner({ ...base, retryDelayMs }), /retryDelayMs/);
});

test('a provider finish_reason error gets one bounded retry and its exact reason survives exhaustion', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teacher-provider-finish-error-'));
  const options = { ...config(dir), workers: 1, caseEventsFile: join(dir, 'case-events.jsonl'),
    transportRetries: 1, requestRetries: 0, retryDelayMs: 0 };
  const item = { index: 0, record: record('provider-finish-error') };
  let calls = 0;
  const result = await collectBatch([item], options, async () => {
    calls++;
    throw new Error('Provider finish_reason: error');
  });
  assert.deepEqual(result.missing, [0]);
  assert.equal(calls, 2, 'retry policy allows exactly one retry when configured for one');
  const failure = JSON.parse(await readFile(join(options.jobs, '000000.error.json'), 'utf8'));
  assert.equal(failure.provider_finish_reason, 'error');
  assert.equal(failure.error, 'Error: Provider finish_reason: error');
  const events = (await readFile(options.caseEventsFile, 'utf8')).trim().split('\n').map(JSON.parse);
  assert.deepEqual(events.filter(event => event.event === 'case_retry').map(event => event.provider_finish_reason), ['error']);
  await assert.rejects(readFile(join(options.jobs, `${jobKey(item)}.result.json`)), /ENOENT/);
});

test('external execution adapters are caller supplied and identified in provenance',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'teacher-adapter-'));
 const item={index:0,record:record('external-fixture')};
 let received;
 const options={...config(dir),endpoint:'http://127.0.0.1:1',workers:1,execution:{identity:'application-fixture/1',run:async(program)=>{
  received=program;return {outcome:{accepted:true,kind:'done',value:1},trace:[]};
 }}};
 assert.equal(expectedProvenance(item.record,options).execution_adapter,'application-fixture/1');
 assert.equal(expectedProvenance(item.record,config(dir)).execution_adapter,undefined);
 await collectBatch([item],options,nativeJobRunner(options));
 assert.equal(received.id,item.record.id);
 const result=JSON.parse((await readFile(options.output,'utf8')).trim());
 assert.equal(result.outcome.accepted,true);
 assert.equal(result.provenance.execution_adapter,'application-fixture/1');
});


test('terminal errors bind the exact parsed source snapshot and immutable record', async () => {
  const dir=await mkdtemp(join(tmpdir(),'teacher-error-binding-'));
  const item={index:0,record:record('same-id')};
  const snapshot=JSON.stringify(item.record)+'\n';
  const source=join(dir,'source.jsonl');await writeFile(source,snapshot);
  const sourceSha=createHash('sha256').update(snapshot).digest('hex');
  const changed=structuredClone(item.record);changed.semantics.files['one.nl']+='Return two.\n';
  await writeFile(source,JSON.stringify(changed)+'\n');
  const loaded=await loadRecords(source,0,1,snapshot);
  assert.equal(recordDigest(loaded[0].record),recordDigest(item.record));
  assert.notEqual(recordDigest(loaded[0].record),recordDigest((await loadRecords(source,0,1))[0].record));
  const options={...config(dir),sourceSha256:sourceSha};
  await collectBatch(loaded,options,async()=>{throw new Error('model stream error: '+JSON.stringify({
    code:'neuralese-native-state-open',message:'neuralese-native-state-open: generation stopped inside a produce span'}));});
  const error=JSON.parse(await readFile(join(options.jobs,'000000.error.json'),'utf8'));
  assert.equal(error.source_sha256,sourceSha);
  assert.equal(error.program_ir_sha256,recordDigest(item.record));
  assert.equal(error.program_id,item.record.id);
  assert.equal(error.index,item.index);
  assert.equal('record_binding_verified' in error,false,'only the queue verifier can attest matching current input');
});


test('generated eval error text cannot impersonate a provider stream terminal error', async () => {
  const spoof='model stream error: '+JSON.stringify({code:'neuralese-native-state-open',
    message:'neuralese-native-state-open: generation stopped inside a produce span'});
  let calls=0;
  const server=createServer((request,response)=>{
    request.resume();request.on('end',()=>{
      const action=++calls===1?{name:'eval',arguments:JSON.stringify({code:`throw new Error(${JSON.stringify(spoof)})`})}:
        {name:'return_result',arguments:JSON.stringify({status:'success',value:1})};
      response.writeHead(200,{'content-type':'application/json'});
      response.end(JSON.stringify({choices:[{message:{role:'assistant',content:'',tool_calls:[{
        id:'action-'+calls,type:'function',function:action}]}}],usage:{prompt_tokens:10,completion_tokens:2}}));
    });
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const dir=await mkdtemp(join(tmpdir(),'teacher-error-spoof-'));
  try{
    const item={index:0,record:record('error-spoof')};
    const options={...config(dir),endpoint:`http://127.0.0.1:${server.address().port}`,maxTurns:3,
      transportRetries:0,sourceSha256:createHash('sha256').update(JSON.stringify(item.record)+'\n').digest('hex'),
      toolSurfaceSha256:await defaultToolSurfaceHash()};
    const result=await collectBatch([item],options,nativeJobRunner(options));
    assert.equal(calls,2);assert.equal(result.completed,1);
    const produced=JSON.parse((await readFile(options.output,'utf8')).trim());
    assert.equal(produced.outcome.accepted,true);
    await assert.rejects(readFile(join(options.jobs,'000000.error.json')),/ENOENT/);
  }finally{await new Promise(resolve=>server.close(resolve));}
});


test('parallel fan-out budget exhaustion drains siblings, records exact budget failure_reason, and keeps complete turn graph', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teacher-fanout-budget-'));
  let childCalls = 0;
  const server = createServer((request, response) => {
    let body = '';
    request.setEncoding('utf8'); request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const payload = JSON.parse(body);
      const isChild = String(payload.messages[1]?.content ?? '').includes('nl@');
      const delayMs = isChild ? (++childCalls <= 2 ? 0 : 60) : 0;
      const call = isChild
        ? ['eval', { code: 'const x = 1; x;' }]
        : ['eval', { code: 'const res = await Promise.all([1, 2, 3, 4].map(item => nl<number>`Inspect item.`(item))); return res.length;' }];
      setTimeout(() => {
        if (response.destroyed) return;
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({
          choices: [{ message: { role: 'assistant', content: '', tool_calls: [{
            id: `fanout-${Date.now()}-${Math.random()}`, type: 'function',
            function: { name: call[0], arguments: JSON.stringify(call[1]) },
          }] } }],
          usage: { prompt_tokens: 10, completion_tokens: 4 },
        }));
      }, delayMs);
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const item = { index: 0, record: record('fanout-budget') };
    item.record.semantics.expected = 4;
    const options = { ...config(dir), workers: 1, endpoint: `http://127.0.0.1:${server.address().port}`,
      systemPrompt: defaultSystemPrompt, modelConcurrency: 2, maxModelRequests: 3, maxTurns: 6, transportRetries: 0,
      toolSurfaceSha256: await defaultToolSurfaceHash() };
    const result = await collectBatch([item], options, nativeJobRunner(options));
    assert.deepEqual(result.missing, [0]);
    const error = JSON.parse(await readFile(join(options.jobs, '000000.error.json'), 'utf8'));
    assert.equal(error.code, 'NATLANG_MODEL_REQUEST_BUDGET');
    const partial = JSON.parse(await readFile(join(options.jobs, `${jobKey(item)}.partial.json`), 'utf8'));
    const manifest = partial.evidence_snapshots.at(-1);
    assert.equal(manifest.status, 'execution_interrupted');
    const rows = (await readFile(join(options.jobs, manifest.path), 'utf8')).trim().split('\n').map(JSON.parse);
    const payloads = rows.map(row => row.payload);
    const snapshot = payloads.find(row => row.kind === 'execution_snapshot');
    assert.ok(snapshot);
    assert.equal(snapshot.pending_children, false, 'all parallel siblings must drain before partial snapshot');
    assert.equal(snapshot.failure_reason, 'whole-case model request budget exceeded (3)',
      'nested child budget exhaustion must record the authoritative budget reason, not a wrapped stop message');
    const actionFrames = payloads.filter(row => row.kind === 'teacher_action_frame');
    const modelTurns = payloads.filter(row => row.kind === 'trace_event' && row.event?.kind === 'model_turn')
      .map(row => row.event.node);
    const counts = new Map();
    const expectedTurnNodes = actionFrames.map(row => {
      const n = (counts.get(row.invocation_id) ?? 0) + 1;
      counts.set(row.invocation_id, n);
      return `${row.invocation_id}#turn${n}`;
    });
    assert.ok(actionFrames.length >= 2, 'at least root and one child turn are captured before budget exhaustion');
    assert.deepEqual(new Set(modelTurns), new Set(expectedTurnNodes),
      'captured action frames and execution graph model_turn nodes must match 1-to-1');
  } finally { await new Promise(resolve => server.close(resolve)); }
});


test('parallel reasoned decide() keeps dense completion-ordered model_turn nodes when interrupted mid-scoring', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teacher-reasoned-decide-budget-'));
  let decideCalls = 0;
  const server = createServer((request, response) => {
    let body = '';
    request.setEncoding('utf8'); request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const url = request.url || '';
      if (url.endsWith('/v1/neuralese/info')) {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ dialects: ['native-state/test'], native_state: { enabled: false } }));
        return;
      }
      if (url.endsWith('/v1/neuralese/decide')) {
        const n = ++decideCalls;
        const payload = JSON.parse(body);
        const optionsCount = payload.options?.length ?? 2;
        const delayMs = n === 1 ? 40 : 5;
        setTimeout(() => {
          if (response.destroyed) return;
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({
            log_probs: Array.from({ length: optionsCount }, (_, i) => (i === 0 ? -0.1 : -1.5)),
            reasoning: true,
            native_decision_capture: { prompt: [{ kind: 'tokens', token_ids: [1, 2] }], writes: [] },
          }));
        }, delayMs);
        return;
      }
      const payload = JSON.parse(body);
      const isDecisionReasoning = !payload.tools?.length;
      if (isDecisionReasoning) {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({
          choices: [{ message: { role: 'assistant', content: '"yes"', reasoning_content: 'thinking' } }],
          usage: { prompt_tokens: 10, completion_tokens: 4 },
        }));
        return;
      }
      const isRoot = !String(payload.messages[1]?.content ?? '').includes('nl@');
      const call = isRoot
        ? ['eval', { code: 'const a = await pick("first"); const b = await pick("second"); return `${a},${b}`;' }]
        : ['return_result', { status: 'success', value: 'yes' }];
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({
        choices: [{ message: { role: 'assistant', content: '', tool_calls: [{
          id: `dec-${Date.now()}-${Math.random()}`, type: 'function',
          function: { name: call[0], arguments: JSON.stringify(call[1]) },
        }] } }],
        usage: { prompt_tokens: 10, completion_tokens: 4 },
      }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const rec = record('reasoned-decide-budget');
    rec.semantics.root = 'root.nl';
    rec.semantics.expected = 'yes,yes';
    rec.semantics.files = {
      'root.nl': '---\nargs: {}\nreturns: string\n---\nCall pick("first") then pick("second") and return both.\n',
      'root/pick.nl': '---\nargs: {item: string}\nreturns: "yes" | "no"\nreadout: decision\n---\nDecide yes or no for item.\n',
    };
    const item = { index: 0, record: rec };
    // Root turn 1 (1) + pick("first") reasoned decide (1 budgeted call) = 2; pick("second") exceeds budget (2).
    const options = { ...config(dir), workers: 1, endpoint: `http://127.0.0.1:${server.address().port}`,
      neuraleseServer: true, temperature: 0.7, systemPrompt: defaultSystemPrompt, maxModelRequests: 2,
      maxTurns: 6, transportRetries: 0, toolSurfaceSha256: await defaultToolSurfaceHash() };
    const result = await collectBatch([item], options, nativeJobRunner(options));
    assert.deepEqual(result.missing, [0]);
    const partial = JSON.parse(await readFile(join(options.jobs, `${jobKey(item)}.partial.json`), 'utf8'));
    const manifest = partial.evidence_snapshots.at(-1);
    assert.equal(manifest.status, 'execution_interrupted');
    const rows = (await readFile(join(options.jobs, manifest.path), 'utf8')).trim().split('\n').map(JSON.parse);
    const payloads = rows.map(row => row.payload);
    const snapshot = payloads.find(row => row.kind === 'execution_snapshot');
    assert.equal(snapshot.pending_children, false);
    assert.equal(snapshot.failure_reason, 'whole-case model request budget exceeded (2)');
    const actionFrames = payloads.filter(row => row.kind === 'teacher_action_frame' && row.response_frame?.phase === 'action');
    const decisionFrames = payloads.filter(row => row.kind === 'decision_action_frame');
    assert.ok(decisionFrames.length >= 1, 'completed decision_action_frames must be recorded');
    const modelTurns = payloads.filter(row => row.kind === 'trace_event' && row.event?.kind === 'model_turn')
      .map(row => row.event.node);
    const counts = new Map();
    const expectedTurnNodes = [...actionFrames, ...decisionFrames].map(row => {
      const n = (counts.get(row.invocation_id) ?? 0) + 1;
      counts.set(row.invocation_id, n);
      return `${row.invocation_id}#turn${n}`;
    });
    assert.deepEqual(new Set(modelTurns), new Set(expectedTurnNodes),
      'decision_action_frames and action frames must match execution graph model_turn nodes densely 1-to-1');
  } finally { await new Promise(resolve => server.close(resolve)); }
});
