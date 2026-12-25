import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  buildLlamaAdapterAndMemoryArgs,
  createLlamaServer,
  resolveMmprojPath,
  resolveVisualLoraPath,
} from '../dist/llama/server.js';
import { LLAMA_RUNTIME_RELEASE } from '../dist/llama/runtime.js';
import { createManagedModelSession, neuraleseInfoSupportsImages } from '../dist/model/local-server.js';
import { sessionDriver } from '../dist/model/driver.js';
import { wrapDriver } from '../dist/runtime/driver.js';
import { supportsImages } from '../dist/native/image.js';
import { nativeStateSentinel } from '../dist/native/neuralese.js';
import { BrowserLocalModel, wllamaChatTransport } from '../dist/browser/local-model.js';

function fakeLlamaHost(helpText, environment = {}, extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-llama-mm-'));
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
        runtime: join(dir, 'runtime'),
        models: join(dir, 'models'),
        modelHashes: join(dir, 'model-hashes'),
        warmPrefixes: join(dir, 'warm'),
        state: join(dir, 'state'),
        checkoutModels: null,
        templates: [],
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
        spawn: () => { throw new Error('spawn should not be called in unit test'); },
        freePort: async () => 18091,
      },
      fetch: async () => new Response('{"status":"ok"}', { status: 200 }),
      log: { write: () => true },
      availableMemoryBytes: () => 8 * 2 ** 30,
      ...extra,
    },
  };
}

test('llama-server multimodal option resolution and CLI arg building (--mmproj, --visual-lora)', () => {
  // Env defaults when explicit options are unset.
  assert.equal(resolveMmprojPath({}, { NATLANG_LLAMA_MMPROJ: '/w/mmproj.gguf' }), '/w/mmproj.gguf');
  assert.equal(resolveVisualLoraPath({}, { NATLANG_LLAMA_VISUAL_LORA: '/w/visual-lora.gguf' }), '/w/visual-lora.gguf');

  // Local profile settings override env; explicit options override both (including explicit empty string clearing env).
  assert.equal(
    resolveMmprojPath({ local: { mmprojPath: '/local/mmproj.gguf' } }, { NATLANG_LLAMA_MMPROJ: '/env/mmproj.gguf' }),
    '/local/mmproj.gguf',
  );
  assert.equal(
    resolveMmprojPath({ mmprojPath: '/explicit/mmproj.gguf', local: { mmprojPath: '/local/mmproj.gguf' } }, { NATLANG_LLAMA_MMPROJ: '/env/mmproj.gguf' }),
    '/explicit/mmproj.gguf',
  );
  assert.equal(resolveMmprojPath({ mmprojPath: '' }, { NATLANG_LLAMA_MMPROJ: '/env/mmproj.gguf' }), undefined);
  assert.equal(
    resolveVisualLoraPath({ visualLoraPath: '/explicit/vl.gguf' }, { NATLANG_LLAMA_VISUAL_LORA: '/env/vl.gguf' }),
    '/explicit/vl.gguf',
  );
  assert.equal(resolveMmprojPath({}, {}), undefined);
  assert.equal(resolveVisualLoraPath({}, {}), undefined);

  // --visual-lora implies --lora-init-without-apply (and --lora-per-sequence when supported).
  assert.deepEqual(
    buildLlamaAdapterAndMemoryArgs({
      mmprojPath: '/w/mmproj.gguf',
      visualLoraPath: '/w/visual-lora.gguf',
      supportsPerSequenceLora: true,
      supportsMmproj: true,
      supportsVisualLora: true,
    }),
    [
      '--lora-init-without-apply',
      '--lora-per-sequence',
      '--visual-lora', '/w/visual-lora.gguf',
      '--mmproj', '/w/mmproj.gguf',
    ],
  );

  // Without per-sequence LoRA support, --visual-lora still emits --lora-init-without-apply.
  assert.deepEqual(
    buildLlamaAdapterAndMemoryArgs({
      mmprojPath: '/w/mmproj.gguf',
      visualLoraPath: '/w/visual-lora.gguf',
      supportsPerSequenceLora: false,
    }),
    [
      '--lora-init-without-apply',
      '--visual-lora', '/w/visual-lora.gguf',
      '--mmproj', '/w/mmproj.gguf',
    ],
  );

  // Capability gating: supportsMmproj:false / supportsVisualLora:false suppress the unsupported flags cleanly.
  assert.deepEqual(
    buildLlamaAdapterAndMemoryArgs({
      mmprojPath: '/w/mmproj.gguf',
      visualLoraPath: '/w/visual-lora.gguf',
      supportsMmproj: false,
      supportsVisualLora: false,
    }),
    [],
  );

  // --mmproj alone does not add LoRA flags.
  assert.deepEqual(
    buildLlamaAdapterAndMemoryArgs({ mmprojPath: '/w/mmproj.gguf' }),
    ['--mmproj', '/w/mmproj.gguf'],
  );

  // Static --lora adapters precede --visual-lora so static loraIndex indices (0..N-1) never shift.
  const combined = buildLlamaAdapterAndMemoryArgs({
    adapters: [{ path: '/w/lora0.gguf' }],
    visualLoraPath: '/w/visual-lora.gguf',
    mmprojPath: '/w/mmproj.gguf',
    supportsPerSequenceLora: true,
  });
  assert.ok(combined.indexOf('--lora') < combined.indexOf('--visual-lora'));
});

test('createLlamaServer gates --mmproj and --visual-lora by --help and keeps sharedServerKey stable when unset', async () => {
  const fullHelp = '--lora-per-sequence --native-state --mmproj --visual-lora';
  const fixture = fakeLlamaHost(fullHelp, {
    NATLANG_LLAMA_MMPROJ: '/env/mmproj.gguf',
    NATLANG_LLAMA_VISUAL_LORA: '/env/visual-lora.gguf',
  });
  try {
    let capturedLaunch = null;
    const server = createLlamaServer(fixture.host, {
      useSharedServer: false,
      launch: async (launch) => {
        capturedLaunch = launch;
        return { stop: async () => {} };
      },
    });
    await server.start();
    assert.ok(capturedLaunch);
    assert.ok(capturedLaunch.args.includes('--lora-init-without-apply'));
    assert.ok(capturedLaunch.args.includes('--lora-per-sequence'));
    assert.equal(capturedLaunch.args[capturedLaunch.args.indexOf('--mmproj') + 1], '/env/mmproj.gguf');
    assert.equal(capturedLaunch.args[capturedLaunch.args.indexOf('--visual-lora') + 1], '/env/visual-lora.gguf');
    await server.close();
  } finally {
    rmSync(fixture.dir, { recursive: true, force: true });
  }

  // Older binary without --mmproj or --visual-lora fails closed with weights-unavailable.
  const oldFixture = fakeLlamaHost('--lora-per-sequence --native-state');
  try {
    const mmServer = createLlamaServer(oldFixture.host, {
      useSharedServer: false,
      mmprojPath: '/w/mmproj.gguf',
      launch: async () => ({ stop: async () => {} }),
    });
    await assert.rejects(() => mmServer.start(), /weights-unavailable:.*--mmproj/);

    const vlServer = createLlamaServer(oldFixture.host, {
      useSharedServer: false,
      visualLoraPath: '/w/visual-lora.gguf',
      launch: async () => ({ stop: async () => {} }),
    });
    await assert.rejects(() => vlServer.start(), /weights-unavailable:.*--visual-lora/);
  } finally {
    rmSync(oldFixture.dir, { recursive: true, force: true });
  }

  // sharedServerKey stays identical when mmproj/visualLora are unset, and diverges when either is configured.
  const keyFixture = fakeLlamaHost(fullHelp, { NATLANG_SHARED_SERVER: 'on' });
  const mmprojFile = join(keyFixture.dir, 'mmproj.gguf');
  const vlFile = join(keyFixture.dir, 'visual-lora.gguf');
  writeFileSync(mmprojFile, 'MMPROJ_STUB');
  writeFileSync(vlFile, 'VL_STUB');
  try {
    const captureSharedKey = async (options) => {
      let seenKey = null;
      const host = {
        ...keyFixture.host,
        supervise: (spec) => {
          seenKey = spec.key;
          throw new Error('stop-after-key');
        },
      };
      const server = createLlamaServer(host, options);
      await assert.rejects(() => server.start(), /stop-after-key/);
      return seenKey;
    };
    const baseKeyA = await captureSharedKey({});
    const baseKeyB = await captureSharedKey({ mmprojPath: '', visualLoraPath: '' });
    const mmprojKey = await captureSharedKey({ mmprojPath: mmprojFile });
    const mmprojAndVlKey = await captureSharedKey({ mmprojPath: mmprojFile, visualLoraPath: vlFile });
    assert.ok(baseKeyA && baseKeyA.length === 16);
    assert.equal(baseKeyA, baseKeyB, 'unset/empty mmprojPath and visualLoraPath must not perturb base sharedServerKey');
    assert.notEqual(mmprojKey, baseKeyA, 'mmprojPath must produce a distinct sharedServerKey');
    assert.notEqual(mmprojAndVlKey, mmprojKey, 'visualLoraPath must produce a distinct sharedServerKey');
  } finally {
    rmSync(keyFixture.dir, { recursive: true, force: true });
  }
});

test('local-server flips images:true when mmprojPath is configured or /v1/neuralese/info reports native.images:true (respecting NATLANG_INLINE_IMAGES=0)', async () => {
  // Unit-check neuraleseInfoSupportsImages against all fork info fields.
  assert.equal(neuraleseInfoSupportsImages({ 'native.images': true }), true);
  assert.equal(neuraleseInfoSupportsImages({ native: { images: true } }), true);
  assert.equal(neuraleseInfoSupportsImages({ vision_bridge: { mmproj_loaded: true } }), true);
  assert.equal(neuraleseInfoSupportsImages({ capabilities: ['chat', 'native.images'] }), true);
  assert.equal(neuraleseInfoSupportsImages({ 'native.images': false, native: { images: false } }), false);
  assert.equal(neuraleseInfoSupportsImages(null), false);

  // 1. Configured mmprojPath (via runtimeOptions, profile.local, or NATLANG_LLAMA_MMPROJ) flips images:true immediately.
  const configuredSession = createManagedModelSession(
    { local: { mmprojPath: '/w/mmproj.gguf' } },
    {},
  );
  const configuredDriver = sessionDriver(configuredSession);
  assert.equal(configuredSession.images, true);
  assert.equal(configuredDriver.images, true);
  assert.equal(supportsImages(configuredDriver), true);
  await configuredSession.close();

  const envSession = createManagedModelSession({}, { NATLANG_LLAMA_MMPROJ: '/env/mmproj.gguf' });
  assert.equal(envSession.images, true);
  assert.equal(supportsImages(sessionDriver(envSession)), true);
  await envSession.close();

  // 2. Opt-out NATLANG_INLINE_IMAGES=0 forces images:false even when mmprojPath is set.
  const optedOutSession = createManagedModelSession(
    { local: { mmprojPath: '/w/mmproj.gguf' } },
    { NATLANG_INLINE_IMAGES: '0' },
  );
  assert.equal(optedOutSession.images, false);
  assert.equal(supportsImages(sessionDriver(optedOutSession)), false);
  await optedOutSession.close();

  // 3. Unconfigured mmprojPath starts images:false, then flips images:true after prepare() probes /v1/neuralese/info.
  let infoPayload = {
    dialects: [],
    capabilities: ['chat', 'native.images', 'native.visual_lora'],
    'native.images': true,
    native: { images: true, visual_lora: true },
    vision_bridge: { mmproj_loaded: true, visual_lora_loaded: true },
  };
  let infoStatus = 200;
  const httpServer = createServer((req, res) => {
    if (req.url === '/v1/neuralese/info') {
      res.writeHead(infoStatus, { 'content-type': 'application/json' });
      res.end(JSON.stringify(infoPayload));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"status":"ok"}');
  });
  await new Promise(resolve => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();
  const endpoint = `http://127.0.0.1:${port}`;
  const attach = {
    endpoint,
    slots: 1,
    contextPerSlot: 2048,
    modelSha256: '0'.repeat(64),
    runtime: null,
  };
  try {
    // 3a. Server reports native.images:true -> flips images:true on session, driver, and wrapped driver.
    const probedSession = createManagedModelSession({}, {}, process.stderr, { attach });
    const probedDriver = sessionDriver(probedSession);
    const wrappedProbedDriver = wrapDriver(probedDriver);
    assert.equal(probedSession.images, false, 'before prepare() without mmprojPath, images starts false');
    assert.equal(supportsImages(probedDriver), false);
    assert.equal(supportsImages(wrappedProbedDriver), false);
    await probedSession.prepare();
    assert.equal(probedSession.images, true);
    assert.equal(supportsImages(probedDriver), true);
    assert.equal(supportsImages(wrappedProbedDriver), true);
    await probedSession.close();

    // 3b. Same server under NATLANG_INLINE_IMAGES=0 keeps images:false even after prepare().
    const probedOptOut = createManagedModelSession({}, { NATLANG_INLINE_IMAGES: '0' }, process.stderr, { attach });
    await probedOptOut.prepare();
    assert.equal(probedOptOut.images, false);
    assert.equal(supportsImages(sessionDriver(probedOptOut)), false);
    await probedOptOut.close();

    // 3c. Server reporting native.images:false keeps images:false.
    infoPayload = { dialects: [], capabilities: ['chat'], 'native.images': false, native: { images: false } };
    const textOnlySession = createManagedModelSession({}, {}, process.stderr, { attach });
    await textOnlySession.prepare();
    assert.equal(textOnlySession.images, false);
    assert.equal(supportsImages(sessionDriver(textOnlySession)), false);
    await textOnlySession.close();

    // 3d. Older server returning 404 for /v1/neuralese/info stays images:false without throwing.
    infoStatus = 404;
    const legacySession = createManagedModelSession({}, {}, process.stderr, { attach });
    await legacySession.prepare();
    assert.equal(legacySession.images, false);
    await legacySession.close();
  } finally {
    httpServer.close();
  }
});

test('BrowserLocalModel forwards mmproj + visualLora, flips images:true, degrades cleanly on legacy wllama, and forwards image_url parts', async () => {
  const mmprojBlob = new Blob([new Uint8Array([1, 2, 3, 4])]);
  const visualLoraBlob = new Blob([new Uint8Array([5, 6, 7, 8])]);
  const modelBlob = new Blob([new Uint8Array([9, 10])]);
  const cpuProbe = async () => ({
    apiAvailable: false,
    adapterAvailable: false,
    shaderF16: false,
    browser: 'test',
    usable: false,
    reason: 'cpu',
  });

  // 1. Capable wllama engine (`aac279d83+`): loads mmproj + visualLora, flips images:true, forwards image_url parts.
  let loadedParams = null;
  const chatRequests = [];
  const capableEngine = {
    capabilities: { loraBlobs: true, images: true, mmproj: true, visualLora: true, neuraleseInfo: true },
    isSupportWebGPU: () => false,
    setCompat: () => {},
    isModelLoaded: () => loadedParams !== null,
    async loadModelFromHF() {},
    async loadModelFromUrl() {},
    async loadModel(_files, params) { loadedParams = params; },
    async getNeuraleseInfo() {
      const hasMmproj = Boolean(loadedParams?.mmproj);
      const hasVl = Boolean(loadedParams?.visual_lora);
      return {
        'native.images': hasMmproj,
        native: { images: hasMmproj, visual_lora: hasVl },
        vision_bridge: { mmproj_loaded: hasMmproj, visual_lora_loaded: hasVl },
        capabilities: hasMmproj ? ['chat', 'native.images'] : ['chat'],
      };
    },
    async createChatCompletion(req) {
      chatRequests.push(req);
      return { choices: [{ finish_reason: 'stop', message: { content: 'a red square' } }] };
    },
    async exit() {},
  };

  const model = new BrowserLocalModel({ engine: capableEngine, gpuProbe: cpuProbe });
  assert.equal(model.images, false, 'unloaded model reports images:false');
  assert.equal(supportsImages(model.turn), false);

  // Load text-only first: images stays false.
  await model.loadFiles([modelBlob]);
  assert.equal(loadedParams.mmproj, undefined);
  assert.equal(loadedParams.visual_lora, undefined);
  assert.equal(model.images, false);
  assert.equal(supportsImages(model.turn), false);

  // Reload with mmproj + visualLora: forwards both + lora_init_without_apply and flips images:true.
  await model.loadFiles([modelBlob], {
    mmproj: { blob: mmprojBlob },
    visualLora: { blob: visualLoraBlob },
  });
  assert.equal(loadedParams.mmproj.blob, mmprojBlob);
  assert.equal(loadedParams.visual_lora.blob, visualLoraBlob);
  assert.equal(loadedParams.lora_init_without_apply, true);
  assert.equal(model.images, true);
  assert.equal(supportsImages(model.turn), true);

  // Respects NATLANG_INLINE_IMAGES=0 dynamically.
  const prevInline = process.env.NATLANG_INLINE_IMAGES;
  try {
    process.env.NATLANG_INLINE_IMAGES = '0';
    assert.equal(model.images, false);
    assert.equal(supportsImages(model.turn), false);
  } finally {
    if (prevInline === undefined) delete process.env.NATLANG_INLINE_IMAGES;
    else process.env.NATLANG_INLINE_IMAGES = prevInline;
  }
  assert.equal(model.images, true);

  // Forward OpenAI image_url content parts straight through model.turn -> wllamaChatTransport -> engine.createChatCompletion.
  const imageUrlPart = {
    type: 'image_url',
    image_url: { url: 'data:image/png;base64,iVBORw0KGgo=', detail: 'high' },
  };
  await model.turn({
    messages: [{
      role: 'user',
      content: [{ type: 'text', text: 'What is in this picture?' }, imageUrlPart],
    }],
    tools: [],
    seed: null,
    max_tokens: 32,
  });
  assert.equal(chatRequests.length, 1);
  assert.deepEqual(chatRequests[0].messages, [{
    role: 'user',
    content: [{ type: 'text', text: 'What is in this picture?' }, imageUrlPart],
  }]);

  await model.close();
  assert.equal(model.images, false, 'closed model reports images:false');
  assert.equal(supportsImages(model.turn), false);

  // Direct wllamaChatTransport preserves image_url parts even when sibling text carries a native_state sentinel.
  const stateId = 'nzs1_' + 'a'.repeat(52);
  const directReqs = [];
  const transport = wllamaChatTransport({
    ...capableEngine,
    async createChatCompletion(req) {
      directReqs.push(req);
      return { choices: [{ finish_reason: 'stop', message: { content: 'ok' } }] };
    },
  }, undefined, new Set([stateId]));
  await transport({
    messages: [{
      role: 'user',
      content: [
        { type: 'text', text: `Context ${nativeStateSentinel(stateId)} look:` },
        imageUrlPart,
      ],
    }],
  });
  assert.deepEqual(directReqs[0].messages, [{
    role: 'user',
    content: [
      { type: 'text', text: 'Context ' },
      { type: 'native_state', id: stateId },
      { type: 'text', text: ' look:' },
      imageUrlPart,
    ],
  }]);

  // 2. Legacy wllama engine without mmproj/images/visualLora capabilities warns, ignores cleanly, and keeps images:false.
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
    const oldModel = new BrowserLocalModel({ engine: oldEngine, gpuProbe: cpuProbe });
    await oldModel.loadFiles([modelBlob], {
      mmproj: { blob: mmprojBlob },
      visualLora: { blob: visualLoraBlob },
    });
    assert.equal(oldParams.mmproj, undefined);
    assert.equal(oldParams.visual_lora, undefined);
    assert.equal(oldModel.images, false);
    assert.equal(supportsImages(oldModel.turn), false);
    assert.ok(warnings.some(msg => msg.includes('mmproj')));
    assert.ok(warnings.some(msg => msg.includes('visualLora')));
    await oldModel.close();
  } finally {
    console.warn = origWarn;
  }
});
