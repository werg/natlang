import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as host from '../dist/index.js';
import { perRequestLora } from '../dist/model/lora-scales.js';
import { batchScoreItem } from '../dist/model/decision-scoring.js';
import { chatCompletionModelTurn } from '../dist/model/chat-completion.js';
import {
  PerCallPackageAdapterRouter,
  wrapDriverWithPackageMoERouting,
} from '../dist/calls/moe-routing.js';
import {
  CompiledSiteCache,
  createHttpJitConfig,
  recordDelayedOutcome,
} from '../dist/runtime/jit.js';
import { activeNativeAdapters } from '../dist/native/model-recording.js';

test('perRequestLora merges ALS active adapters with request.adapters and zeros unselected adapters', () => {
  const loraIndex = new Map([
    ['pkg-lora', 0],
    ['decision-lora', 1],
    ['unused-lora', 2],
  ]);

  const direct = perRequestLora(loraIndex, 'test-llama', [{ id: 'decision-lora', scale: 0.75 }]);
  assert.deepEqual(direct, {
    lora: [
      { id: 0, scale: 0 },
      { id: 1, scale: 0.75 },
      { id: 2, scale: 0 },
    ],
  });

  // Default scale is 1 when omitted on request.adapters.
  const defaultScale = perRequestLora(loraIndex, 'test-llama', [{ id: 'decision-lora' }]);
  assert.deepEqual(defaultScale, {
    lora: [
      { id: 0, scale: 0 },
      { id: 1, scale: 1 },
      { id: 2, scale: 0 },
    ],
  });

  // Unknown adapter fails closed with weights-unavailable.
  assert.throws(
    () => perRequestLora(loraIndex, 'test-llama', [{ id: 'missing-lora', scale: 1 }]),
    /weights-unavailable/,
  );
});

test('batchScoreItem emits per-request lora scales alongside adapters when loraIndex is provided', () => {
  const loraIndex = new Map([
    ['decision-lora', 0],
    ['other-lora', 1],
  ]);
  const item = batchScoreItem(
    {
      messages: [{ role: 'user', content: 'Choose A or B' }],
      options: ['A', 'B'],
      adapters: [{ id: 'decision-lora', scale: 1 }],
    },
    undefined,
    { loraIndex, server: 'managed llama-server' },
  );
  assert.deepEqual(item.adapters, [{ id: 'decision-lora', scale: 1 }]);
  assert.deepEqual(item.lora, [
    { id: 0, scale: 1 },
    { id: 1, scale: 0 },
  ]);

  // Explicit extra.lora is preserved untouched.
  const explicit = batchScoreItem(
    {
      messages: [{ role: 'user', content: 'Choose A or B' }],
      options: ['A', 'B'],
      adapters: [{ id: 'decision-lora', scale: 1 }],
    },
    { lora: [{ id: 0, scale: 0.25 }, { id: 1, scale: 0 }] },
    { loraIndex, server: 'managed llama-server' },
  );
  assert.deepEqual(explicit.lora, [{ id: 0, scale: 0.25 }, { id: 1, scale: 0 }]);
});

test('chatCompletionModelTurn forwards shared_basis_cores inside x_natlang_adapters and maps loraIndex on llama transports', async () => {
  const captured = [];
  const fakeTransport = async (wireReq) => {
    captured.push(wireReq);
    return {
      choices: [{
        finish_reason: 'stop',
        message: { content: 'ok' },
      }],
    };
  };

  // 1. Native server mode: attaches shared_basis_cores directly onto each x_natlang_adapters entry.
  const nativeDriver = chatCompletionModelTurn(fakeTransport, { adapters: true });
  await nativeDriver({
    messages: [{ role: 'user', content: 'hi' }],
    tools: [],
    adapters: [
      { id: 'nnt1_pkg_a', scale: 0.8, shared_basis_cores: '/weights/a/cores.safetensors' },
      { id: 'nnt1_pkg_b', scale: 0.5, sharedBasisCores: '/weights/b/cores.safetensors' },
    ],
  });
  assert.equal(captured.length, 1);
  assert.deepEqual(captured[0].x_natlang_adapters, [
    { id: 'nnt1_pkg_a', scale: 0.8, shared_basis_cores: '/weights/a/cores.safetensors' },
    { id: 'nnt1_pkg_b', scale: 0.5, shared_basis_cores: '/weights/b/cores.safetensors' },
  ]);

  // Also falls back to request.natlang.shared_basis_cores when omitted on the adapter entry itself.
  await nativeDriver({
    messages: [{ role: 'user', content: 'hi' }],
    tools: [],
    adapters: [{ id: 'nnt1_pkg_c', scale: 1.0 }],
    natlang: { shared_basis_cores: ['/weights/c/cores.safetensors'] },
  });
  assert.deepEqual(captured[1].x_natlang_adapters, [
    { id: 'nnt1_pkg_c', scale: 1.0, shared_basis_cores: '/weights/c/cores.safetensors' },
  ]);

  // 2. llama-server / wllama mode (adapters: false, loraIndex provided): maps to wireRequest.lora.
  const loraIndex = new Map([
    ['decision-lora', 0],
    ['pkg-lora', 1],
  ]);
  const llamaDriver = chatCompletionModelTurn(fakeTransport, { adapters: false, loraIndex });
  await llamaDriver({
    messages: [{ role: 'user', content: 'hi' }],
    tools: [],
    adapters: [{ id: 'pkg-lora', scale: 0.9 }],
  });
  assert.equal(captured[2].x_natlang_adapters, undefined);
  assert.deepEqual(captured[2].lora, [
    { id: 0, scale: 0 },
    { id: 1, scale: 0.9 },
  ]);

  // 3. Neither native adapters nor loraIndex: fails closed with neuralese-native-adapters-unavailable.
  const bareDriver = chatCompletionModelTurn(fakeTransport, { adapters: false });
  await assert.rejects(
    () => bareDriver({
      messages: [{ role: 'user', content: 'hi' }],
      tools: [],
      adapters: [{ id: 'pkg-lora', scale: 1.0 }],
    }),
    /neuralese-native-adapters-unavailable/,
  );
});

test('wrapDriverWithPackageMoERouting attaches shared_basis_cores directly onto routed adapter entries', async () => {
  const seen = [];
  const baseDriver = async (req) => {
    seen.push(req);
    return { text: 'done', toolCalls: [] };
  };
  const router = new PerCallPackageAdapterRouter({
    routes: [
      {
        packageId: 'pkg-math',
        adapters: [{ id: 'nnt1_math', scale: 1.0 }],
        sharedBasisCores: ['/tmp/pkg-math/cores.safetensors'],
      },
    ],
    defaultPackageId: 'pkg-math',
  });
  const wrapped = wrapDriverWithPackageMoERouting(baseDriver, router);
  await wrapped({ messages: [{ role: 'user', content: 'solve' }], tools: [] });
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].adapters, [
    { id: 'nnt1_math', scale: 1.0, shared_basis_cores: '/tmp/pkg-math/cores.safetensors' },
  ]);
  assert.deepEqual(seen[0].natlang?.shared_basis_cores, ['/tmp/pkg-math/cores.safetensors']);
});

test('createHttpJitConfig forwards compileSiteScopes, excludeTasks, and reports POST /v1/natlang/compile-site/outcome', async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url: String(url), method, body });
    if (String(url).endsWith('/v1/natlang/compile-site/health')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          compilerSha: 'sha-compiler-1',
          policySha: 'sha-policy-1',
          hasKb: true,
          supportsRecordSupport: true,
        }),
      };
    }
    if (String(url).endsWith('/v1/natlang/compile-site')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          adapterId: 'nnt1_jit_site',
          rolloutId: 'rollout-42',
          cacheKey: 'ck-42',
        }),
      };
    }
    if (String(url).endsWith('/v1/natlang/compile-site/outcome')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, logged: 1, split: 'train', reward: 1 }),
      };
    }
    throw new Error(`unexpected URL: ${url}`);
  };

  const config = await createHttpJitConfig('http://127.0.0.1:9999', {
    scopes: ['pkg:alpha', 'domain:coding', 'natlang:global'],
    excludeTasks: ['task-99', 'group-7'],
    fetchImpl: fakeFetch,
  });

  const compiled = await config.compile({
    siteId: 'site:demo',
    resolvedHeaderText: 'Solve the task.',
    headerHash: 'hh-1',
    cacheKey: 'ck-42',
    queryText: 'Solve task-99',
  });
  assert.equal(compiled.adapterId, 'nnt1_jit_site');
  assert.equal(compiled.rolloutId, 'rollout-42');

  const compileCall = calls.find((c) => c.url.endsWith('/v1/natlang/compile-site'));
  assert.deepEqual(compileCall.body.scopes, ['pkg:alpha', 'domain:coding', 'natlang:global']);
  assert.deepEqual(compileCall.body.exclude_tasks, ['task-99', 'group-7']);

  const remoteOutcome = await config.recordOutcomeRemote({
    reward: 1,
    passed: true,
    cacheKey: 'ck-42',
    rolloutId: 'rollout-42',
    siteId: 'site:demo',
    taskId: 'task-99',
    group: 'group-7',
    split: 'train',
  });
  assert.equal(remoteOutcome?.ok, true);
  assert.equal(remoteOutcome?.logged, 1);

  const outcomeCall = calls.find((c) => c.url.endsWith('/v1/natlang/compile-site/outcome'));
  assert.ok(outcomeCall, 'expected POST /v1/natlang/compile-site/outcome call');
  assert.equal(outcomeCall.body.reward, 1);
  assert.equal(outcomeCall.body.passed, true);
  assert.equal(outcomeCall.body.rollout_id, 'rollout-42');
  assert.equal(outcomeCall.body.cache_key, 'ck-42');
  assert.equal(outcomeCall.body.site_id, 'site:demo');
});

test('kernel composes T3 JIT adapter with existing package LoRA weights instead of skipping JIT', async () => {
  const app = host.compileVirtualProject({
    files: {
      'solve.nl': '---\nargs: { x: string }\nreturns: string\n---\nEcho x.\n',
      'main.ts': "import solve from './solve.nl'; export default solve;",
    },
  }, host, { target: 'node' });
  assert.equal(app.ok, true, host.formatDiagnostics(app.diagnostics));
  const solve = app.require('main.ts').default;

  const observedAdapters = [];
  const driver = async () => {
    observedAdapters.push(activeNativeAdapters().map((a) => ({ id: a.id, scale: a.scale })));
    return {
      calls: [['return_result', { status: 'success', value: 'ok' }]],
    };
  };

  let jitCalls = 0;
  const runtime = host.createNatlangRuntime({
    model: driver,
    calls: false,
    weights: [
      {
        isProgramWide: true,
        manifest: {},
        resolve: () => ({
          release: 'pkg-release',
          program: 'pkg-demo',
          binding: 'program',
          identity: 'pkg-id',
          status: 'ready',
          requested: [{ id: 'nnt1_pkg_lora', scale: 0.6 }],
          effective: [{ id: 'nnt1_pkg_lora', scale: 0.6 }],
          skipped: [],
        }),
      },
    ],
    compiler: {
      jit: {
        cache: new CompiledSiteCache(16, 0),
        compilerSha: 'c-sha',
        policySha: 'p-sha',
        compile: async () => {
          jitCalls += 1;
          return {
            adapterId: 'nnt1_t3_jit_lora',
            adapterScale: 0.4,
            rolloutId: 'r-1',
          };
        },
      },
    },
  });

  const out = await runtime.run(() => solve('hello'));
  assert.equal(out, 'ok');
  assert.equal(jitCalls, 1, 'T3 JIT compiler must still run when package weights are bound');
  assert.equal(observedAdapters.length, 1);
  assert.deepEqual(observedAdapters[0], [
    { id: 'nnt1_pkg_lora', scale: 0.6 },
    { id: 'nnt1_t3_jit_lora', scale: 1 },
  ]);
});
