import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  buildLlamaAdapterAndMemoryArgs,
  createLlamaServer,
  resolvePositionMemoryOptions,
  resolveSharedBasisFiles,
} from '../dist/llama/server.js';
import { LLAMA_RUNTIME_RELEASE } from '../dist/llama/runtime.js';
import { assembleChatCompletion, chatCompletionModelTurn } from '../dist/model/chat-completion.js';
import { openAICompatibleModelTurn } from '../dist/model/openai-compatible.js';
import { BrowserLocalModel, wllamaChatTransport } from '../dist/browser/local-model.js';

function fakeLlamaHost(helpText, environment = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-llama-wire-'));
  const modelFile = join(dir, 'model.gguf');
  const fakeBin = join(dir, 'llama-server');
  writeFileSync(modelFile, 'GGUF_STUB');
  writeFileSync(fakeBin, '#!/bin/sh\nexit 0\n');
  const env = {
    NATLANG_MODEL_PATH: modelFile,
    NATLANG_MODEL_CONTEXT_TOKENS: '2048',
    NATLANG_LLAMA_SERVER: fakeBin,
    NATLANG_SHARED_SERVER: 'off',
    NATLANG_WARM_PREFIXES: 'off',
    ...environment,
  };
  return {
    dir,
    modelFile,
    fakeBin,
    host: {
      environment: env,
      directories: {
        cache: join(dir, 'cache'),
        state: join(dir, 'state'),
        runtime: join(dir, 'runtime'),
        warmPrefixes: join(dir, 'warm'),
      },
      processes: {
        run: (_cmd, args) => {
          if (args.includes('--version')) {
            return {
              status: 0,
              stdout: `version: ${LLAMA_RUNTIME_RELEASE.version} (build ${LLAMA_RUNTIME_RELEASE.build}, commit ${LLAMA_RUNTIME_RELEASE.commit})\n`,
              stderr: '',
            };
          }
          if (args.includes('--help')) return { status: 0, stdout: helpText, stderr: '' };
          return { status: 0, stdout: '', stderr: '' };
        },
        spawn: () => { throw new Error('spawn should not be called with custom launcher'); },
        freePort: async () => 18089,
      },
      fetch: async () => new Response('{"status":"ok"}', { status: 200 }),
      log: { write: () => true },
      availableMemoryBytes: () => 8 * 2 ** 30,
    },
  };
}

test('llama-server option resolution and CLI arg building for Shared-Basis LoRA and Position-Memory', () => {
  // Env defaults when explicit options are unset.
  assert.deepEqual(
    resolveSharedBasisFiles({}, { NATLANG_LLAMA_SHARED_BASIS: '/w/basis_a.gguf,/w/basis_b.gguf' }),
    ['/w/basis_a.gguf', '/w/basis_b.gguf'],
  );
  assert.deepEqual(
    resolveSharedBasisFiles({ sharedBasisFiles: () => ['/explicit/basis.gguf'] }, { NATLANG_LLAMA_SHARED_BASIS: '/ignored.gguf' }),
    ['/explicit/basis.gguf'],
  );

  assert.deepEqual(
    resolvePositionMemoryOptions({}, {
      NATLANG_LLAMA_POSITION_MEMORY: '/pm/bundle',
      NATLANG_LLAMA_POSITION_MEMORY_SCOPE: 'domain:legal',
      NATLANG_LLAMA_POSITION_MEMORY_TOP_K: '4',
      NATLANG_LLAMA_POSITION_MEMORY_THRESHOLD: '0.35',
    }),
    { dir: '/pm/bundle', scope: 'domain:legal', topK: 4, threshold: 0.35 },
  );
  assert.equal(resolvePositionMemoryOptions({}, {}), null);
  assert.throws(
    () => resolvePositionMemoryOptions({ positionMemoryPath: '/pm', positionMemoryTopK: 0 }),
    /positive integer/,
  );
  assert.throws(
    () => resolvePositionMemoryOptions({ positionMemoryPath: '/pm', positionMemoryThreshold: Number.NaN }),
    /finite number/,
  );

  // Shared-Basis LoRA enables --lora-per-sequence even without static --lora adapters.
  const args = buildLlamaAdapterAndMemoryArgs({
    sharedBasisFiles: ['/w/basis_0.gguf', '/w/basis_1.gguf'],
    positionMemory: { dir: '/pm/bundle', scope: 's1', topK: 6, threshold: 0.42 },
    supportsPerSequenceLora: false,
  });
  assert.deepEqual(args, [
    '--lora-init-without-apply',
    '--lora-per-sequence',
    '--shared-basis', '/w/basis_0.gguf',
    '--shared-basis', '/w/basis_1.gguf',
    '--position-memory-dir', '/pm/bundle',
    '--position-memory-scope', 's1',
    '--position-memory-top-k', '6',
    '--position-memory-threshold', '0.42',
  ]);
});

test('createLlamaServer emits exact --shared-basis and --position-memory-* flags and checks binary support', async () => {
  const fullHelp = '--lora-per-sequence --native-state --shared-basis --position-memory-dir --position-memory-scope --position-memory-top-k --position-memory-threshold';
  const fixture = fakeLlamaHost(fullHelp);
  try {
    let capturedLaunch = null;
    const server = createLlamaServer(fixture.host, {
      useSharedServer: false,
      sharedBasisFiles: ['/weights/shared_basis.gguf'],
      positionMemory: { dir: '/weights/posmem', scope: 'eval', topK: 3, threshold: 0.25 },
      launch: async (launch) => {
        capturedLaunch = launch;
        return { stop: async () => {} };
      },
    });
    const endpoint = await server.start();
    assert.equal(endpoint, 'http://127.0.0.1:18089');
    assert.ok(capturedLaunch);
    assert.ok(capturedLaunch.args.includes('--lora-per-sequence'));
    assert.ok(capturedLaunch.args.includes('--lora-init-without-apply'));
    assert.equal(capturedLaunch.args[capturedLaunch.args.indexOf('--shared-basis') + 1], '/weights/shared_basis.gguf');
    assert.equal(capturedLaunch.args[capturedLaunch.args.indexOf('--position-memory-dir') + 1], '/weights/posmem');
    assert.equal(capturedLaunch.args[capturedLaunch.args.indexOf('--position-memory-scope') + 1], 'eval');
    assert.equal(capturedLaunch.args[capturedLaunch.args.indexOf('--position-memory-top-k') + 1], '3');
    assert.equal(capturedLaunch.args[capturedLaunch.args.indexOf('--position-memory-threshold') + 1], '0.25');
    await server.close();
  } finally {
    rmSync(fixture.dir, { recursive: true, force: true });
  }

  // Older binary without --shared-basis / --position-memory-dir fails closed with weights-unavailable.
  const oldFixture = fakeLlamaHost('--lora-per-sequence --native-state');
  try {
    const sbServer = createLlamaServer(oldFixture.host, {
      useSharedServer: false,
      sharedBasisFiles: ['/weights/shared_basis.gguf'],
      launch: async () => ({ stop: async () => {} }),
    });
    await assert.rejects(() => sbServer.start(), /weights-unavailable:.*--shared-basis/);

    const pmServer = createLlamaServer(oldFixture.host, {
      useSharedServer: false,
      positionMemoryPath: '/weights/posmem',
      launch: async () => ({ stop: async () => {} }),
    });
    await assert.rejects(() => pmServer.start(), /weights-unavailable:.*--position-memory-dir/);
  } finally {
    rmSync(oldFixture.dir, { recursive: true, force: true });
  }
});

test('chatCompletionModelTurn shapes shared_basis_cores, static lora scales, and x_natlang_position_memory across engines', async () => {
  const captured = [];
  const fakeTransport = async (wireReq) => {
    captured.push(wireReq);
    return { choices: [{ finish_reason: 'stop', message: { content: 'ok' } }] };
  };

  // 1. llama-server / wllama mode (sharedBasis: true, empty loraIndex): shared_basis_cores goes in x_natlang_adapters.
  const llamaDriver = chatCompletionModelTurn(fakeTransport, { sharedBasis: true, loraIndex: new Map() });
  await llamaDriver({
    messages: [{ role: 'user', content: 'hello' }],
    tools: [],
    seed: null,
    max_tokens: 64,
    adapters: [{ id: 'core_a', scale: 0.75, sharedBasisCores: '/cores/a.safetensors' }],
    natlang: { position_memory: false },
  });
  assert.deepEqual(captured[0].x_natlang_adapters, [
    { id: 'core_a', scale: 0.75, shared_basis_cores: '/cores/a.safetensors' },
  ]);
  assert.equal(captured[0].lora, undefined);
  assert.equal(captured[0].x_natlang_position_memory, false);

  // 2. llama-server with static loraIndex + plain static adapter: maps to lora scales cleanly (no x_natlang_adapters).
  const staticAndSbDriver = chatCompletionModelTurn(fakeTransport, {
    sharedBasis: true,
    loraIndex: new Map([['static_lora', 0], ['other_lora', 1]]),
  });
  await staticAndSbDriver({
    messages: [{ role: 'user', content: 'static only' }],
    tools: [],
    seed: null,
    max_tokens: 64,
    adapters: [{ id: 'static_lora', scale: 0.9 }],
    natlang: { positionMemory: true },
  });
  assert.equal(captured[1].x_natlang_adapters, undefined);
  assert.deepEqual(captured[1].lora, [{ id: 0, scale: 0.9 }, { id: 1, scale: 0 }]);
  assert.equal(captured[1].x_natlang_position_memory, true);

  // 3. Mixed static LoRA + shared_basis_cores in one request.
  await staticAndSbDriver({
    messages: [{ role: 'user', content: 'mixed' }],
    tools: [],
    seed: null,
    max_tokens: 64,
    adapters: [
      { id: 'static_lora', scale: 0.5 },
      { id: 'sb_core', scale: 1.0, shared_basis_cores: '/cores/sb.safetensors' },
    ],
    positionMemory: false,
  });
  assert.deepEqual(captured[2].lora, [{ id: 0, scale: 0.5 }, { id: 1, scale: 0 }]);
  assert.deepEqual(captured[2].x_natlang_adapters, [
    { id: 'sb_core', scale: 1.0, shared_basis_cores: '/cores/sb.safetensors' },
  ]);
  assert.equal(captured[2].x_natlang_position_memory, false);

  // 4. Native Python/SGLang mode (adapters: true): preserves x_natlang_adapters and x_natlang_position_memory.
  const nativeDriver = chatCompletionModelTurn(fakeTransport, { adapters: true });
  await nativeDriver({
    messages: [{ role: 'user', content: 'native' }],
    tools: [],
    seed: null,
    max_tokens: 64,
    adapters: [{ id: 'nnt1_core', scale: 0.6 }],
    natlang: { shared_basis_cores: ['/cores/sglang.safetensors'], position_memory: true },
  });
  assert.deepEqual(captured[3].x_natlang_adapters, [
    { id: 'nnt1_core', scale: 0.6, shared_basis_cores: '/cores/sglang.safetensors' },
  ]);
  assert.equal(captured[3].x_natlang_position_memory, true);

  // 5. Generic hosted endpoint refuses shared_basis_cores instead of silently dropping it.
  const hostedDriver = chatCompletionModelTurn(fakeTransport);
  await assert.rejects(() => hostedDriver({
    messages: [{ role: 'user', content: 'hosted' }],
    tools: [],
    seed: null,
    max_tokens: 64,
    adapters: [{ id: 'core_a', scale: 1, shared_basis_cores: '/cores/a.safetensors' }],
  }), /neuralese-native-adapters-unavailable/);

  // 6. Stream assembly preserves x_natlang_position_memory telemetry from the final chunk.
  const assembled = await assembleChatCompletion((async function* () {
    yield { id: 'c1', model: 'm', created: 1, choices: [{ index: 0, delta: { content: 'hi' }, finish_reason: null }] };
    yield {
      id: 'c1', model: 'm', created: 1,
      choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
      x_natlang_position_memory: { position_memory_active: true, position_memory_hits: 3, position_memory_tokens: 12 },
    };
  })());
  assert.deepEqual(assembled.x_natlang_position_memory, {
    position_memory_active: true,
    position_memory_hits: 3,
    position_memory_tokens: 12,
  });
});

test('openAICompatibleModelTurn sends shared_basis_cores and x_natlang_position_memory over HTTP without colliding with loraIndex', async () => {
  const received = [];
  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      received.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: 'done' } }] }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const driver = openAICompatibleModelTurn({
      endpoint: `http://127.0.0.1:${port}`,
      model: 'local-gguf',
      stream: false,
      loraIndex: new Map(),
      sharedBasis: true,
    });
    await driver({
      messages: [{ role: 'user', content: 'test' }],
      tools: [],
      seed: null,
      max_tokens: 32,
      adapters: [{ id: 'core_1', scale: 0.8, shared_basis_cores: '/tmp/core_1.safetensors' }],
      natlang: { position_memory: true },
    });
    assert.equal(received.length, 1);
    assert.deepEqual(received[0].x_natlang_adapters, [
      { id: 'core_1', scale: 0.8, shared_basis_cores: '/tmp/core_1.safetensors' },
    ]);
    assert.equal(received[0].x_natlang_position_memory, true);
    assert.equal(received[0].lora, undefined);
  } finally {
    server.close();
  }
});

test('BrowserLocalModel forwards sharedBasisAdapters, positionMemory, and per-request wire fields (and warns on older wllama)', async () => {
  const basisBlob = new Blob([new Uint8Array([1, 2, 3, 4])]);
  const pmBlob = new Blob([new Uint8Array([5, 6, 7, 8])]);

  // 1. Capable wllama engine (`natlang-b12102+`).
  let loadedParams = null;
  const chatRequests = [];
  const pmCalls = [];
  const capableEngine = {
    capabilities: { loraBlobs: true, sharedBasisLora: true, positionMemory: true },
    isSupportWebGPU: () => false,
    setCompat: () => {},
    isModelLoaded: () => loadedParams !== null,
    async loadModelFromHF() {},
    async loadModelFromUrl() {},
    async loadModel(_files, params) { loadedParams = params; },
    async putSharedBasisCore(_bytes, filename) { return `/slots/${filename ?? 'core.safetensors'}`; },
    async loadPositionMemory(source, opts) { pmCalls.push(['load', source, opts]); return { position_memory_active: true }; },
    async setPositionMemoryEnabled(enabled) { pmCalls.push(['enabled', enabled]); return { position_memory_active: enabled }; },
    async createChatCompletion(req) {
      chatRequests.push(req);
      return { choices: [{ finish_reason: 'stop', message: { content: 'ok' } }] };
    },
    async exit() {},
  };

  const model = new BrowserLocalModel({
    engine: capableEngine,
    gpuProbe: async () => ({ apiAvailable: false, adapterAvailable: false, shaderF16: false, browser: 'test', usable: false, reason: 'cpu' }),
  });
  await model.loadFiles([new Blob([new Uint8Array([9])])], {
    sharedBasisAdapters: [{ id: 'basis-0', blob: basisBlob }],
    positionMemory: { blob: pmBlob, scope: 'browser-kb', topK: 5, threshold: 0.3 },
  });
  assert.equal(loadedParams.lora_per_sequence, true);
  assert.equal(loadedParams.shared_basis_adapters.length, 1);
  assert.equal(loadedParams.shared_basis_adapters[0].blob, basisBlob);
  assert.deepEqual(loadedParams.position_memory, {
    blob: pmBlob,
    scope: 'browser-kb',
    top_k: 5,
    threshold: 0.3,
  });

  const corePath = await model.putSharedBasisCore(new Uint8Array([1, 2]), 'pkg.safetensors');
  assert.equal(corePath, '/slots/pkg.safetensors');
  await model.loadPositionMemory('/slots/pm2.gguf', { scope: 's2', topK: 2, threshold: 0.4 });
  await model.setPositionMemoryEnabled(false);
  assert.deepEqual(pmCalls, [
    ['load', '/slots/pm2.gguf', { scope: 's2', top_k: 2, threshold: 0.4 }],
    ['enabled', false],
  ]);

  await model.turn({
    messages: [{ role: 'user', content: 'run with core' }],
    tools: [],
    seed: null,
    max_tokens: 32,
    adapters: [{ id: 'pkg', scale: 0.7, shared_basis_cores: corePath }],
    natlang: { position_memory: true },
  });
  assert.equal(chatRequests.length, 1);
  assert.deepEqual(chatRequests[0].x_natlang_adapters, [
    { id: 'pkg', scale: 0.7, shared_basis_cores: '/slots/pkg.safetensors' },
  ]);
  assert.equal(chatRequests[0].x_natlang_position_memory, true);
  await model.close();

  // Direct wllamaChatTransport normalizes camelCase sharedBasisCores and keeps x_natlang_position_memory.
  const directReqs = [];
  const transport = wllamaChatTransport({
    ...capableEngine,
    async createChatCompletion(req) {
      directReqs.push(req);
      return { choices: [{ finish_reason: 'stop', message: { content: 'ok' } }] };
    },
  });
  await transport({
    messages: [{ role: 'user', content: 'direct' }],
    x_natlang_adapters: [{ id: 'c', scale: 1, sharedBasisCores: '/slots/c.safetensors' }],
    x_natlang_position_memory: false,
  });
  assert.deepEqual(directReqs[0].x_natlang_adapters, [{ id: 'c', scale: 1, shared_basis_cores: '/slots/c.safetensors' }]);
  assert.equal(directReqs[0].x_natlang_position_memory, false);

  // 2. Older wllama engine without capabilities: warns and ignores gracefully without throwing.
  let oldParams = null;
  const warnings = [];
  const origWarn = console.warn;
  console.warn = (...args) => warnings.push(args.join(' '));
  try {
    const oldEngine = {
      capabilities: { loraBlobs: true },
      isSupportWebGPU: () => false,
      setCompat: () => {},
      isModelLoaded: () => oldParams !== null,
      async loadModelFromHF() {},
      async loadModelFromUrl() {},
      async loadModel(_files, params) { oldParams = params; },
      async createChatCompletion() { return { choices: [{ finish_reason: 'stop', message: { content: 'ok' } }] }; },
      async exit() {},
    };
    const oldModel = new BrowserLocalModel({
      engine: oldEngine,
      gpuProbe: async () => ({ apiAvailable: false, adapterAvailable: false, shaderF16: false, browser: 'test', usable: false, reason: 'cpu' }),
    });
    await oldModel.loadFiles([new Blob([new Uint8Array([9])])], {
      sharedBasisAdapters: [{ blob: basisBlob }],
      positionMemory: { blob: pmBlob },
    });
    assert.equal(oldParams.shared_basis_adapters, undefined);
    assert.equal(oldParams.position_memory, undefined);
    assert.ok(warnings.some(msg => msg.includes('sharedBasisAdapters')));
    assert.ok(warnings.some(msg => msg.includes('positionMemory')));
    await oldModel.close();
  } finally {
    console.warn = origWarn;
  }
});

test('ENGINE_PARITY.md and llama-cpp-fork.json document exact llama-server and wllama flags', () => {
  const parityDoc = readFileSync(new URL('../../docs/ENGINE_PARITY.md', import.meta.url), 'utf8');
  const forkJson = readFileSync(new URL('../../training/neuralese/llama-cpp-fork.json', import.meta.url), 'utf8');
  for (const text of [parityDoc, forkJson]) {
    assert.ok(text.includes('--shared-basis'), 'must document --shared-basis');
    assert.ok(text.includes('--position-memory-dir'), 'must document --position-memory-dir');
    assert.equal(text.includes('--shared-basis-file'), false, 'stale --shared-basis-file flag');
    assert.equal(text.includes('--position-memory-gguf'), false, 'stale --position-memory-gguf flag');
    assert.equal(text.includes('--position-memory-kb'), false, 'stale --position-memory-kb flag');
  }
  assert.ok(parityDoc.includes('shared_basis_adapters'));
  assert.ok(parityDoc.includes('position_memory'));
  assert.equal(parityDoc.includes('`shared_basis_file`'), false);
  assert.equal(parityDoc.includes('`position_memory_gguf`'), false);
  assert.equal(parityDoc.includes('`position_memory_kb`'), false);
});
