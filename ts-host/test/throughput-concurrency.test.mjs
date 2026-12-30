import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createExternalSlotGate,
  openAICompatibleModelTurn,
  resolveExternalMinIntervalMs,
} from '../dist/model/openai-compatible.js';
import {
  evolveCommand,
  resolveEvolveRunConcurrency,
  runConcurrentTasks,
} from '../dist/cli/evolve.js';

test('resolveExternalMinIntervalMs defaults to 1600ms for NVIDIA NIM and honors env overrides', () => {
  assert.equal(resolveExternalMinIntervalMs('https://integrate.api.nvidia.com/v1', {}), 1600);
  assert.equal(resolveExternalMinIntervalMs('https://integrate.api.nvidia.com/v1', { NATLANG_EXTERNAL_MIN_INTERVAL_MS: '' }), 1600);
  assert.equal(resolveExternalMinIntervalMs('https://integrate.api.nvidia.com/v1', { NATLANG_EXTERNAL_MIN_INTERVAL_MS: '1200' }), 1200);
  assert.equal(resolveExternalMinIntervalMs('https://integrate.api.nvidia.com/v1', { NATLANG_EXTERNAL_MIN_INTERVAL_MS: '0' }), 0);
  assert.equal(resolveExternalMinIntervalMs('https://api.openai.com/v1', {}), 0);
  assert.equal(resolveExternalMinIntervalMs('https://api.openai.com/v1', { NATLANG_EXTERNAL_MIN_INTERVAL_MS: '500' }), 500);
});

test('createExternalSlotGate atomically serializes concurrent reservations with zero race', () => {
  let fakeNow = 10_000;
  const gate = createExternalSlotGate(1600, () => fakeNow);

  // 4 concurrent callers arriving at the exact same millisecond receive strictly spaced slots!
  const delays = [gate.reserveDelayMs(), gate.reserveDelayMs(), gate.reserveDelayMs(), gate.reserveDelayMs()];
  assert.deepEqual(delays, [0, 1600, 3200, 4800]);

  // After advancing past the final reserved slot, next caller fires immediately.
  fakeNow = 20_000;
  assert.equal(gate.reserveDelayMs(), 0);
  assert.equal(gate.reserveDelayMs(), 1600);
});

test('openAICompatibleModelTurn enforces serialized slot spacing under concurrent requests and preserves 429 retry', async () => {
  const prevEnv = process.env.NATLANG_EXTERNAL_MIN_INTERVAL_MS;
  process.env.NATLANG_EXTERNAL_MIN_INTERVAL_MS = '60';
  const sendTimestamps = [];
  let attemptCount = 0;

  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    attemptCount++;
    if (attemptCount > 1) sendTimestamps.push(Date.now());
    // Trigger 429 retry on the first concurrent call (attemptCount === 2).
    if (attemptCount === 2) {
      return new Response(JSON.stringify({ error: { message: 'rate limited' } }), {
        status: 429,
        headers: { 'content-type': 'application/json', 'retry-after': '0' },
      });
    }
    return new Response(
      JSON.stringify({
        id: `chatcmpl-${attemptCount}`,
        choices: [{ message: { role: 'assistant', content: `ok-${attemptCount}` }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 2 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    const turn = openAICompatibleModelTurn({
      endpoint: 'https://integrate.api.nvidia.com/v1',
      model: 'test-nim-model',
      apiKey: 'test-key',
      stream: false,
    });

    const req = (i) => ({
      messages: [{ role: 'user', content: `hello-${i}` }],
      tools: [],
      temperature: 0,
      maxTokens: 16,
    });
    // Warm up one-time dynamic import('undici') inside fetchModel before timing concurrent spacing.
    await turn(req(0));
    // Fire 3 concurrent turns at the exact same tick.
    const [r1, r2, r3] = await Promise.all([turn(req(1)), turn(req(2)), turn(req(3))]);
    assert.ok(r1 && r2 && r3);
    // First 3 dispatches must be spaced by >= 45ms (target 60ms) — never simultaneous!
    assert.ok(sendTimestamps.length >= 4, `expected retry + 3 calls, got ${sendTimestamps.length}`);
    assert.ok(sendTimestamps[1] - sendTimestamps[0] >= 45, `concurrent race: gap=${sendTimestamps[1] - sendTimestamps[0]}ms`);
    assert.ok(sendTimestamps[2] - sendTimestamps[1] >= 45, `concurrent race: gap=${sendTimestamps[2] - sendTimestamps[1]}ms`);
  } finally {
    globalThis.fetch = origFetch;
    if (prevEnv === undefined) delete process.env.NATLANG_EXTERNAL_MIN_INTERVAL_MS;
    else process.env.NATLANG_EXTERNAL_MIN_INTERVAL_MS = prevEnv;
  }
});

test('resolveEvolveRunConcurrency clamps to 1 with warning when architect is enabled', () => {
  const warnings = [];
  assert.equal(
    resolveEvolveRunConcurrency({ requested: 4, useArchitect: false, warn: (m) => warnings.push(m) }),
    4,
  );
  assert.equal(warnings.length, 0);

  assert.equal(
    resolveEvolveRunConcurrency({ requested: 4, useArchitect: true, warn: (m) => warnings.push(m) }),
    1,
  );
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /clamping concurrency to 1/i);
});

test('runConcurrentTasks executes concurrently up to pool limit and preserves deterministic output order', async () => {
  let inFlight = 0;
  let maxInFlight = 0;
  const delays = [60, 10, 40, 5, 30, 15];

  const out = await runConcurrentTasks(delays, 3, async (ms, idx) => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, ms));
    inFlight--;
    return `task-${idx}-${ms}`;
  });

  assert.equal(maxInFlight, 3);
  assert.deepEqual(out, [
    'task-0-60',
    'task-1-10',
    'task-2-40',
    'task-3-5',
    'task-4-30',
    'task-5-15',
  ]);
});

test('evolveCommand rejects non-positive --concurrency values', async () => {
  await assert.rejects(
    () => evolveCommand(['run', '/tmp', '--tasks', '/tmp/missing.json', '--concurrency', '0']),
    /--concurrency must be a positive integer/,
  );
});
