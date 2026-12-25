import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  askBatch,
  compressOutput,
  createNatlangRuntime,
  defineNatlang,
  MemoryNeuraleseStore,
  NeuraleseUnsupportedError,
  createNatlangDomainExecutor,
  mountDomainPackages,
} from '../dist/index.js';
import {
  askBatch as runtimeAskBatch,
  compressOutput as runtimeCompressOutput,
  splitTextIntoChunks,
} from '../dist/runtime/index.js';
import { createNativeStateFixturePort } from './fixtures/native-state-port.mjs';

function collectNativeStateIds(value, out = []) {
  if (!value) return out;
  if (Array.isArray(value)) {
    for (const item of value) collectNativeStateIds(item, out);
    return out;
  }
  if (typeof value === 'object') {
    if (value.type === 'native_state' && typeof value.id === 'string') {
      out.push(value.id);
    }
    for (const v of Object.values(value)) collectNativeStateIds(v, out);
  }
  return out;
}

test('askBatch and compressOutput are re-exported identically from runtime/index.js and index.js', () => {
  assert.equal(askBatch, runtimeAskBatch);
  assert.equal(compressOutput, runtimeCompressOutput);
});

test('splitTextIntoChunks partitions oversized text losslessly on line boundaries', () => {
  const lines = Array.from({ length: 200 }, (_, i) => `LINE_${String(i).padStart(4, '0')}:${'x'.repeat(200)}\n`);
  const full = lines.join('');
  assert.ok(full.length > 40_000);
  const chunks = splitTextIntoChunks(full, 10_000);
  assert.ok(chunks.length >= 4);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 10_000);
  }
  assert.equal(chunks.join(''), full, 'joining chunks must reproduce the exact input without dropping a single byte');
});

test('askBatch enforces bounded concurrency, preserves order, reports telemetry, and propagates errors', async () => {
  let inFlight = 0;
  let maxInFlight = 0;
  const delays = { P0: 45, P1: 5, P2: 30, P3: 10, P4: 20, P5: 1 };

  const driver = async (req) => {
    const text = JSON.stringify(req.messages ?? '');
    const match = /P(\d)/.exec(text);
    const key = match ? `P${match[1]}` : 'UNKNOWN';
    assert.ok(text.includes('BE_BRIEF'), 'shared instruction should be forwarded to every child call');
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      await new Promise((r) => setTimeout(r, delays[key] ?? 5));
      return { calls: [['return_result', { status: 'success', value: `ANS_${key}` }]], prompt_tokens: 10, completion_tokens: 4 };
    } finally {
      inFlight -= 1;
    }
  };

  const telemetry = [];
  const runtime = createNatlangRuntime({ model: driver, calls: false, seed: { mode: 'backend' } });
  const results = await runtime.run(() =>
    askBatch(['P0', 'P1', 'P2', 'P3', 'P4', 'P5'], {
      concurrency: 2,
      instruction: 'BE_BRIEF',
      representation: 'text',
      onCall: (ev) => telemetry.push(ev),
    }),
  );

  assert.deepEqual(results, ['ANS_P0', 'ANS_P1', 'ANS_P2', 'ANS_P3', 'ANS_P4', 'ANS_P5'], 'results must preserve exact prompt order');
  assert.ok(maxInFlight <= 2, `max in-flight calls must respect concurrency=2, saw ${maxInFlight}`);
  assert.equal(maxInFlight, 2, 'should actually parallelize up to concurrency=2');
  assert.equal(telemetry.length, 1);
  assert.deepEqual(telemetry[0], {
    count: 6,
    concurrency: 2,
    representation: 'crisp',
    neuralese: false,
    ok: true,
  });

  // Error propagation: stops launching queued items and notifies onCall with ok=false
  let startedOnErr = 0;
  const failingDriver = async (req) => {
    startedOnErr += 1;
    const text = JSON.stringify(req.messages ?? '');
    if (text.includes('FAIL_ITEM')) {
      throw new Error('simulated-subquery-failure');
    }
    await new Promise((r) => setTimeout(r, 25));
    return { calls: [['return_result', { status: 'success', value: 'ok' }]], prompt_tokens: 5, completion_tokens: 2 };
  };
  const errEvents = [];
  const errRuntime = createNatlangRuntime({ model: failingDriver, calls: false, seed: { mode: 'backend' } });
  await assert.rejects(
    () =>
      errRuntime.run(() =>
        askBatch(['FAIL_ITEM', 'OK_1', 'OK_2', 'OK_3', 'OK_4'], {
          concurrency: 2,
          onCall: (ev) => errEvents.push(ev),
        }),
      ),
    /simulated-subquery-failure/,
  );
  assert.equal(errEvents.length, 1);
  assert.equal(errEvents[0].ok, false);
  assert.match(errEvents[0].error, /simulated-subquery-failure/);
  assert.ok(startedOnErr <= 3, `workers should stop pulling new prompts after failure, saw ${startedOnErr}`);

  // Non-native runtime rejects explicit neuralese representation
  await assert.rejects(
    () => runtime.run(() => askBatch(['X'], { representation: 'neuralese' })),
    NeuraleseUnsupportedError,
  );
});

test('askBatch supports Neuralese representation and live NeuraleseRef passthrough on native drivers', async () => {
  const store = new MemoryNeuraleseStore();
  const port = createNativeStateFixturePort(store, 'native-state/fixture');
  const seenRequests = [];

  const nativeDriver = Object.assign(
    async (req) => {
      seenRequests.push(req);
      const ids = collectNativeStateIds(req.messages);
      return {
        calls: [['return_result', { status: 'success', value: ids.length ? `SAW_REF:${ids[0]}` : 'SOFT_OUT' }]],
        prompt_tokens: 12,
        completion_tokens: 4,
      };
    },
    {
      neuralese: true,
      nativeState: true,
    },
  );

  const runtime = createNatlangRuntime({
    model: nativeDriver,
    neuralese: { store, port },
    calls: false,
    seed: { mode: 'backend' },
  });

  await runtime.run(async () => {
    const first = await askBatch(['ALPHA', 'BETA'], { representation: 'neuralese', concurrency: 2 });
    assert.equal(first.length, 2);
    assert.ok(first[0].$neuralese && /^nzs1_/.test(first[0].$neuralese.id));
    assert.ok(first[1].$neuralese && /^nzs1_/.test(first[1].$neuralese.id));

    // Pass live NeuraleseRef directly into askBatch without premature unpacking
    const second = await askBatch([first[0]], { representation: 'text' });
    assert.equal(second.length, 1);
    assert.match(second[0], /^SAW_REF:nzs1_/);
  });

  const forwardedReq = seenRequests.find((r) => collectNativeStateIds(r.messages).length > 0);
  assert.ok(forwardedReq, 'askBatch must pass live native_state parts into child prompts without unpacking');
});

test('compressOutput runs native compact-value operator without naive middle slicing and unpacks on representation="text"', async () => {
  const store = new MemoryNeuraleseStore();
  const port = createNativeStateFixturePort(store, 'native-state/fixture');
  const operatorReqs = [];
  const decodeReqs = [];
  const traces = [];

  const nativeDriver = Object.assign(
    async (req) => {
      if (/#operator-\d+$/.test(req.invocation_id ?? '')) {
        operatorReqs.push(req);
        const body = JSON.stringify(req.messages ?? '');
        const hasHead = body.includes('HEAD_ANCHOR');
        const hasMiddle = body.includes('MIDDLE_SECRET_TOKEN_999');
        const hasTail = body.includes('TAIL_ANCHOR');
        return {
          text: `COMPACTED[head=${hasHead},mid=${hasMiddle},tail=${hasTail}]`,
          prompt_tokens: 100,
          completion_tokens: 12,
        };
      }
      if (req.template?.value === 'decode') {
        decodeReqs.push(req);
        const ids = collectNativeStateIds(req.messages);
        const art = ids[0] ? await store.getNativeState(ids[0]) : undefined;
        return {
          calls: [['return_result', { status: 'success', value: `UNPACKED:${art?.metadata?.text ?? 'missing'}` }]],
          prompt_tokens: 10,
          completion_tokens: 6,
        };
      }
      return { calls: [['return_result', { status: 'success', value: 'fallback' }]], prompt_tokens: 5, completion_tokens: 2 };
    },
    {
      neuralese: true,
      nativeState: true,
    },
  );

  // >30 KB payload with distinct HEAD, MIDDLE, and TAIL markers
  const hugePayload = [
    'HEAD_ANCHOR\n',
    'filler line before middle\n'.repeat(650),
    'MIDDLE_SECRET_TOKEN_999\n',
    'filler line after middle\n'.repeat(650),
    'TAIL_ANCHOR\n',
  ].join('');
  assert.ok(hugePayload.length > 30_000);

  const runtime = createNatlangRuntime({
    model: nativeDriver,
    neuralese: { store, port },
    calls: false,
    seed: { mode: 'backend' },
    trace: (tr) => traces.push(tr),
  });

  const telemetry = [];
  await runtime.run(async () => {
    // 1. Default auto representation on native runtime -> returns live NeuraleseRef via native compact-value!
    const softRef = await compressOutput(hugePayload, 'find secret token', {
      tool: 'pytest',
      onCall: (ev) => telemetry.push(ev),
    });
    assert.ok(softRef && softRef.$neuralese && /^nzs1_/.test(softRef.$neuralese.id), 'should return live NeuraleseRef');
    const artifact = await store.getNativeState(softRef.$neuralese.id);
    assert.equal(artifact?.metadata?.text, 'COMPACTED[head=true,mid=true,tail=true]', 'native compact-value must see head, middle, and tail without slicing');

    // 2. Explicit representation: "text" -> still runs native compact-value, then unpacks to plain string!
    const plain = await compressOutput(hugePayload, 'find secret token', {
      representation: 'text',
      onCall: (ev) => telemetry.push(ev),
    });
    assert.equal(typeof plain, 'string');
    assert.equal(plain, 'UNPACKED:COMPACTED[head=true,mid=true,tail=true]');

    // 3. Passing a live NeuraleseRef directly forwards native_state part into compact-value without decoding
    const recompacted = await compressOutput(softRef, 'tighten further');
    assert.ok(recompacted && recompacted.$neuralese && /^nzs1_/.test(recompacted.$neuralese.id));
  });

  assert.equal(operatorReqs.length, 3, 'all 3 compressOutput calls should invoke native compact-value operator');
  assert.equal(operatorReqs[0].thinking, false);
  assert.equal(operatorReqs[0].exact_ids, true);
  assert.deepEqual(operatorReqs[0].tools, []);
  assert.ok(JSON.stringify(operatorReqs[0].messages).includes('Read this pytest result for: find secret token'));
  assert.ok(collectNativeStateIds(operatorReqs[2].messages).length === 1, 'compressOutput(neuraleseRef) must forward live native_state part');
  assert.equal(decodeReqs.length, 1, 'only representation="text" should trigger decode readout');
  assert.equal(telemetry[0].mode, 'native-compact-value');
  assert.equal(telemetry[0].neuralese, true);
  assert.equal(telemetry[1].mode, 'native-compact-value');
  assert.equal(telemetry[1].representation, 'crisp');
  assert.equal(telemetry[1].neuralese, false);
});

test('compressOutput on native runtime with tight contextTokens hierarchically chunks and reduces native states without dropping middle', async () => {
  const store = new MemoryNeuraleseStore();
  const port = createNativeStateFixturePort(store, 'native-state/fixture');
  const seenOperatorPayloads = [];
  let sawMiddleInAnyChunk = false;
  let sawMultiStateReduce = false;

  const nativeDriver = Object.assign(
    async (req) => {
      assert.match(req.invocation_id ?? '', /#operator-\d+$/);
      const nativeIds = collectNativeStateIds(req.messages);
      const text = JSON.stringify(req.messages ?? '');
      seenOperatorPayloads.push({ textLen: text.length, nativeIds });
      if (text.includes('DEEP_MIDDLE_SIGNAL_777')) sawMiddleInAnyChunk = true;
      if (nativeIds.length >= 2) sawMultiStateReduce = true;
      return {
        text: nativeIds.length >= 2 ? `REDUCED(${nativeIds.length})` : `CHUNK_SUMMARY`,
        prompt_tokens: 50,
        completion_tokens: 6,
      };
    },
    { neuralese: true, nativeState: true },
  );

  // contextTokens: 2048 -> operatorInputChars ~ (2048 - 512 - 512) * 2.5 ~ 2560 chars; 15 KB payload forces chunked native map-reduce
  const payload = [
    'START_CHUNK\n',
    'log padding line before\n'.repeat(300),
    'DEEP_MIDDLE_SIGNAL_777\n',
    'log padding line after\n'.repeat(300),
    'END_CHUNK\n',
  ].join('');
  assert.ok(payload.length > 14_000);

  const runtime = createNatlangRuntime({
    model: { driver: nativeDriver, contextTokens: 2048 },
    neuralese: { store, port },
    calls: false,
    seed: { mode: 'backend' },
  });

  const telemetry = [];
  const ref = await runtime.run(() =>
    compressOutput(payload, 'extract deep middle signal', {
      concurrency: 2,
      onCall: (ev) => telemetry.push(ev),
    }),
  );
  assert.ok(ref && ref.$neuralese && /^nzs1_/.test(ref.$neuralese.id));
  assert.equal(sawMiddleInAnyChunk, true, 'middle content must be sent to a chunk operator call, never sliced away');
  assert.equal(sawMultiStateReduce, true, 'native chunk states must be reduced via native_state parts in final compact-value pass');
  assert.ok(telemetry[0].chunks >= 3, `expected >=3 native chunks, got ${telemetry[0].chunks}`);
  assert.equal(telemetry[0].mode, 'native-compact-value');
});

test('compressOutput falls back to lossless .nl map-reduce for oversized inputs (>24 KB) and resolves handles', async () => {
  const seenChunks = [];
  let reduceCall = null;

  const textDriver = async (req) => {
    const text = JSON.stringify(req.messages ?? '');
    if (text.includes('Merge all entries in `chunks`') || text.includes('Merge query-conditioned summaries')) {
      reduceCall = text;
      return {
        calls: [['return_result', { status: 'success', value: 'MERGED_ALL_CHUNKS_OK' }]],
        prompt_tokens: 30,
        completion_tokens: 8,
      };
    }
    seenChunks.push(text);
    const hasHead = text.includes('HEAD_MARKER_111');
    const hasMid = text.includes('MIDDLE_MARKER_222');
    const hasTail = text.includes('TAIL_MARKER_333');
    return {
      calls: [['return_result', { status: 'success', value: `CHUNK[h=${hasHead},m=${hasMid},t=${hasTail}]` }]],
      prompt_tokens: 20,
      completion_tokens: 6,
    };
  };

  const hugeLog = [
    'HEAD_MARKER_111\n',
    'routine verbose trace line alpha\n'.repeat(900),
    'MIDDLE_MARKER_222\n',
    'routine verbose trace line omega\n'.repeat(900),
    'TAIL_MARKER_333\n',
  ].join('');
  assert.ok(hugeLog.length > 55_000, 'test input should exceed 24 KB so map-reduce triggers');

  const handleMap = new Map([['out_handle_1', hugeLog]]);
  const telemetry = [];
  const runtime = createNatlangRuntime({ model: textDriver, calls: false, seed: { mode: 'backend' } });

  const merged = await runtime.run(() =>
    compressOutput('out_handle_1', 'find all markers', {
      resolveHandle: (id) => handleMap.get(id),
      concurrency: 2,
      onCall: (ev) => telemetry.push(ev),
    }),
  );

  assert.equal(merged, 'MERGED_ALL_CHUNKS_OK');
  assert.ok(seenChunks.length >= 3, `expected >=3 mapped chunks for >55 KB input, got ${seenChunks.length}`);
  assert.ok(seenChunks.some((c) => c.includes('HEAD_MARKER_111')), 'HEAD marker must be processed');
  assert.ok(seenChunks.some((c) => c.includes('MIDDLE_MARKER_222')), 'MIDDLE marker must be processed (zero naive head/tail slicing!)');
  assert.ok(seenChunks.some((c) => c.includes('TAIL_MARKER_333')), 'TAIL marker must be processed');
  assert.ok(reduceCall, 'reduce pass must merge all chunk summaries');
  assert.ok(reduceCall.includes('CHUNK[h=false,m=true,t=false]') || reduceCall.includes('m=true'), 'reduce pass must receive middle chunk summary');
  assert.equal(telemetry[0].mode, 'nl-map-reduce');
  assert.equal(telemetry[0].chunks, seenChunks.length);
  assert.equal(telemetry[0].chars, hugeLog.length);

  // Handle object form { handleId } also resolves via resolveHandle
  const handleObjResult = await runtime.run(() =>
    compressOutput({ handleId: 'out_handle_1', text: 'truncated preview' }, 'find all markers', {
      resolveHandle: (id) => handleMap.get(id),
    }),
  );
  assert.equal(handleObjResult, 'MERGED_ALL_CHUNKS_OK');

  // Explicit mode: 'native' fails cleanly on text-only runtime
  await assert.rejects(
    () => runtime.run(() => compressOutput('hello', 'q', { mode: 'native' })),
    NeuraleseUnsupportedError,
  );
});

test('compressOutput honors explicit mode="nl" opt-out even on a Neuralese-capable runtime', async () => {
  const store = new MemoryNeuraleseStore();
  const port = createNativeStateFixturePort(store, 'native-state/fixture');
  let operatorCalled = false;
  let nlCompressCalled = false;

  const nativeDriver = Object.assign(
    async (req) => {
      if (/#operator-\d+$/.test(req.invocation_id ?? '')) {
        operatorCalled = true;
        return { text: 'SHOULD_NOT_RUN', prompt_tokens: 5, completion_tokens: 2 };
      }
      nlCompressCalled = true;
      return { calls: [['return_result', { status: 'success', value: 'NL_OPT_OUT_RESULT' }]], prompt_tokens: 10, completion_tokens: 4 };
    },
    { neuralese: true, nativeState: true },
  );

  const runtime = createNatlangRuntime({
    model: nativeDriver,
    neuralese: { store, port },
    calls: false,
    seed: { mode: 'backend' },
  });
  const out = await runtime.run(() =>
    compressOutput('small payload', 'summarize', { mode: 'nl', representation: 'text' }),
  );
  assert.equal(out, 'NL_OPT_OUT_RESULT');
  assert.equal(operatorCalled, false, 'mode="nl" must opt out of native compact-value operator');
  assert.equal(nlCompressCalled, true);
});

test('ordinary .nl function can call askBatch, compressOutput, and read_code directly in eval without custom services', async () => {
  const store = new MemoryNeuraleseStore();
  const port = createNativeStateFixturePort(store, 'native-state/fixture');
  let parentTurn = 0;
  let operatorCalls = 0;
  const toolReplies = [];

  const nativeDriver = Object.assign(
    async (req) => {
      const opening = JSON.stringify((req.messages ?? []).slice(0, 2));
      if (/#operator-\d+$/.test(req.invocation_id ?? '')) {
        operatorCalls += 1;
        return { text: 'NATIVE_EVAL_COMPACTED', prompt_tokens: 10, completion_tokens: 4 };
      }
      if (req.template?.value === 'decode') {
        const ids = collectNativeStateIds(req.messages);
        const art = ids[0] ? await store.getNativeState(ids[0]) : undefined;
        return { calls: [['return_result', { status: 'success', value: `DECODED:${art?.metadata?.text ?? ''}` }]], prompt_tokens: 8, completion_tokens: 4 };
      }
      if (opening.includes('Follow `instruction`')) {
        const prompt = JSON.stringify(req.messages ?? '');
        const label = prompt.includes('Q_ONE') ? 'A_ONE' : 'A_TWO';
        return { calls: [['return_result', { status: 'success', value: label }]], prompt_tokens: 10, completion_tokens: 4 };
      }

      parentTurn += 1;
      if (parentTurn > 1) {
        toolReplies.push(String(req.messages.at(-1)?.content ?? ''));
      }
      if (parentTurn === 1) {
        // Test notATool recovery if model mistakenly invokes askBatch as a tool call
        return { calls: [['askBatch', { prompts: ['Q_ONE'] }]], prompt_tokens: 10, completion_tokens: 4 };
      }
      if (parentTurn === 2) {
        return {
          calls: [[
            'eval',
            {
              code: `const docsA = read_code("askBatch");
const docsC = read_code("compressOutput");
const batch = await askBatch(["Q_ONE", "Q_TWO"], { concurrency: 2, representation: "text" });
const soft = await compressOutput("BIG_ORDINARY_NL_PAYLOAD", "keep key fact");
const unpacked = await compressOutput("BIG_ORDINARY_NL_PAYLOAD", "keep key fact", { representation: "text" });
return {
  hasDocsA: docsA.includes("askBatch(prompts"),
  hasDocsC: docsC.includes("compact-value"),
  batch,
  softIsNeuralese: Boolean(soft && soft.$neuralese),
  unpacked,
};`,
              finish: true,
            },
          ]],
          prompt_tokens: 20,
          completion_tokens: 20,
        };
      }
      return { calls: [['return_result', { status: 'success', value: {} }]], prompt_tokens: 5, completion_tokens: 2 };
    },
    { neuralese: true, nativeState: true },
  );

  const ordinaryFn = defineNatlang(
    `---
description: Ordinary user .nl function using built-in askBatch and compressOutput directly in eval.
args:
  topic: string
returns: { hasDocsA: boolean; hasDocsC: boolean; batch: string[]; softIsNeuralese: boolean; unpacked: string }
---
Use askBatch and compressOutput inside eval to process topic and return the report.
`,
    { name: 'ordinaryProgram' },
  );

  const runtime = createNatlangRuntime({
    model: nativeDriver,
    neuralese: { store, port },
    calls: false,
    seed: { mode: 'backend' },
  });

  const result = await runtime.run(() => ordinaryFn('demo'));
  assert.match(toolReplies[0], /askBatch is not a tool: askBatch is in this call's eval scope/);
  assert.deepEqual(result, {
    hasDocsA: true,
    hasDocsC: true,
    batch: ['A_ONE', 'A_TWO'],
    softIsNeuralese: true,
    unpacked: 'DECODED:NATIVE_EVAL_COMPACTED',
  });
  assert.equal(operatorCalls, 2, 'ordinary .nl eval calls to compressOutput should run native compact-value');
});

test('agent-runner delegation preserves offloaded handle lookup, action telemetry, and native compact-value compaction', async () => {
  const domainDir = mkdtempSync(join(tmpdir(), 'natlang-ctx-delegate-dom-'));
  const wsDir = mkdtempSync(join(tmpdir(), 'natlang-ctx-delegate-ws-'));
  try {
    writeFileSync(
      join(domainDir, 'natlang.json'),
      JSON.stringify({ schema: 'natlang.package/v2', name: 'delegate-dom', version: '0.1.0', domainPackage: { domain: 'software-engineering', provides: [] } }),
      'utf8',
    );
    const bigStdout = `START\n${'stdout diagnostic line\n'.repeat(500)}MIDDLE_OFFLOADED_NEEDLE\n${'stdout diagnostic line\n'.repeat(500)}END\n`;
    const store = new MemoryNeuraleseStore();
    const port = createNativeStateFixturePort(store, 'native-state/fixture');

    let parentTurn = 0;
    const operatorPayloads = [];
    const nativeDriver = Object.assign(
      async (req) => {
        const opening = JSON.stringify((req.messages ?? []).slice(0, 2));
        if (/#operator-\d+$/.test(req.invocation_id ?? '')) {
          const serialized = JSON.stringify(req.messages ?? '');
          operatorPayloads.push(serialized);
          return {
            text: serialized.includes('MIDDLE_OFFLOADED_NEEDLE') ? 'FOUND_OFFLOADED_NEEDLE' : 'NO_NEEDLE',
            prompt_tokens: 20,
            completion_tokens: 5,
          };
        }
        if (req.template?.value === 'decode') {
          const ids = collectNativeStateIds(req.messages);
          const art = ids[0] ? await store.getNativeState(ids[0]) : undefined;
          return { calls: [['return_result', { status: 'success', value: art?.metadata?.text ?? 'missing' }]], prompt_tokens: 8, completion_tokens: 4 };
        }
        if (opening.includes('Follow `instruction`')) {
          return { calls: [['return_result', { status: 'success', value: 'SUB_OK' }]], prompt_tokens: 8, completion_tokens: 4 };
        }

        parentTurn += 1;
        if (parentTurn === 1) {
          return {
            calls: [[
              'eval',
              {
                code: `const run = await sh('emit-big');
const handle = run.stdoutHandle;
const compacted = await compressOutput(handle, 'find needle', { representation: 'text' });
const batch = await askBatch(['ONE', 'TWO'], { concurrency: 2, representation: 'text' });
await write('summary.json', JSON.stringify({ handle, compacted, batch }));
return 'ok';`,
              },
            ]],
            prompt_tokens: 20,
            completion_tokens: 20,
          };
        }
        return { calls: [['return_result', { status: 'success', value: 'done' }]], prompt_tokens: 10, completion_tokens: 4 };
      },
      {
        neuralese: true,
        nativeState: true,
        neuraleseRuntime: async () => ({ store, port }),
      },
    );

    const fakeEnv = {
      id: 'fake-delegate-env',
      listFiles: async () => [],
      asNatlangService: () => ({
        listFiles: async () => [],
        readFile: async (p) => readFileSync(join(wsDir, p), 'utf8'),
        writeFile: async (p, c) => {
          writeFileSync(join(wsDir, String(p)), String(c ?? ''), 'utf8');
          return { written: String(p) };
        },
        exec: async () => ({ exitCode: 0, stdout: bigStdout, stderr: '', durationMs: 1, blocked: false, timedOut: false }),
        snapshot: async () => 's1',
        restore: async () => ({ restored: 's1' }),
      }),
    };

    const bundle = mountDomainPackages(domainDir, [], { domain: 'software-engineering' });
    const execFn = createNatlangDomainExecutor({ driver: nativeDriver, modelId: 'mock-delegate', maxTurns: 6, fusion: false });
    const out = await execFn({
      task: { id: 't_delegate', domain: 'software-engineering', sourceDir: wsDir, prompt: 'delegate test', sandbox: 'git' },
      env: fakeEnv,
      bundle,
      domainRoot: domainDir,
    });

    assert.equal(out.failureMode, undefined, `unexpected failureMode: ${out.failureMode}`);
    const summary = JSON.parse(readFileSync(join(wsDir, 'summary.json'), 'utf8'));
    assert.ok(summary.handle, 'oversized sh stdout should produce an offloaded handle');
    assert.equal(summary.compacted, 'FOUND_OFFLOADED_NEEDLE', 'compressOutput(handle) must resolve full offloaded text and run native compact-value');
    assert.deepEqual(summary.batch, ['SUB_OK', 'SUB_OK']);
    assert.ok(operatorPayloads.some((p) => p.includes('MIDDLE_OFFLOADED_NEEDLE')), 'native compact-value must receive the full offloaded payload');

    const compAction = out.actions.find((a) => a.tool === 'compressOutput');
    const batchAction = out.actions.find((a) => a.tool === 'askBatch');
    assert.ok(compAction && compAction.ok === true);
    assert.equal(compAction.args.mode, 'native-compact-value');
    assert.equal(compAction.args.chars, bigStdout.length);
    assert.ok(batchAction && batchAction.ok === true);
    assert.equal(batchAction.args.count, 2);
  } finally {
    rmSync(domainDir, { recursive: true, force: true });
    rmSync(wsDir, { recursive: true, force: true });
  }
});
