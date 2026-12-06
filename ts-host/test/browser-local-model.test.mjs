import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { browserTest as test } from './support/natlang.mjs';

async function browserApi() {
  const process = globalThis.process;
  try { globalThis.process = undefined; return await import('../dist/browser/natlang.js'); }
  finally { globalThis.process = process; }
}

test('browser local inference drives the native tool loop without a server', async () => {
  const api = await browserApi();
  const { BrowserLocalModel, createNatlangRuntime, compileVirtualProject } = api;
  const requests = [];
  const fake = {
    isSupportWebGPU: () => true,
    isModelLoaded: () => true,
    async loadModelFromHF() {}, async loadModelFromUrl() {}, async loadModel() {}, async exit() {},
    async createChatCompletion(request) {
      requests.push(request);
      const names = request.tools.map(tool => tool.function.name);
      assert.ok(names.includes('eval'));
      assert.ok(names.includes('return_result'));
      assert.equal(names.some(name => name.includes('_alt_')), false);
      return requests.length === 1 ? { choices: [{ finish_reason: 'tool_calls', message: {
        content: null, tool_calls: [{ id: 'local_1', type: 'function', function: {
          name: 'eval', arguments: '{"code":"return 7"}',
        } }],
      } }], usage: { completion_tokens: 9 } } :
        { choices: [{ finish_reason: 'stop', message: { content: '', tool_calls: [{ id: 'finish', type: 'function', function: { name: 'return_result', arguments: '{"status":"success"}' } }] } }],
          usage: { completion_tokens: 2 } };
    },
  };
  const model = new BrowserLocalModel({ engine: fake });
  assert.equal(model.supportsWebGPU, true);
  const runtime = createNatlangRuntime({ model: request => model.turn(request), seed: { mode: 'derived',root:0 } });
  const project = compileVirtualProject({ files: { 'main.ts':
    "import { nl } from '@natlang/browser';\nexport async function main(): Promise<number> { return await nl<number>`Write seven.`(); }\n" } }, api);
  assert.equal(project.ok, true, JSON.stringify(project.diagnostics));
  try {
    const value = await runtime.run(() => project.require('main.ts').main());
    assert.equal(value, 7);
    assert.equal(requests.length, 2);
    assert.ok(Number.isSafeInteger(requests[0].seed));
    assert.equal(requests[0].max_tokens, 4096, 'a turn may use a quarter of the default 16,384-token window');
    assert.equal(requests[0].tool_choice, 'auto');
    assert.deepEqual(requests[0].tools.map(tool => tool.function.name), ['eval', 'read_page', 'read_code', 'compact_history', 'return_result']);
    assert.equal(requests[0].cache_prompt, true);
    assert.equal(requests[1].messages.at(-1).role, 'tool');
    assert.equal(requests[1].messages.at(-1).tool_call_id, 'local_1');
    assert.deepEqual(requests[1].messages.at(-2).tool_calls[0].function.arguments, { code: 'return 7' });
  } finally { runtime.close(); await model.close(); }
});

test('local model validates calls and exposes local loading options', async () => {
  const { BrowserLocalModel } = await browserApi();
  let loaded = false, params;
  const fake = { isSupportWebGPU: () => false, isModelLoaded: () => loaded,
    async loadModelFromHF(_model, received) { params = received; loaded = true; },
    async loadModelFromUrl() {}, async loadModel() {}, async exit() {},
    async createChatCompletion() { return { choices: [{ finish_reason: 'tool_calls', message: {
      tool_calls: [{ type: 'function', function: { name: 'eval', arguments: 'not-json' } }],
    } }], usage: { completion_tokens: 1 } }; } };
  const model = new BrowserLocalModel({ engine: fake });
  try {
    await assert.rejects(() => model.turn({ messages: [], tools: [], temperature: 0, seed: 0,
      max_tokens: 10 }), /load a local GGUF model/);
    await model.loadFromHuggingFace({ repo: 'example/model', quant: 'Q4_K_M' },
      { contextTokens: 2048, gpuLayers: 0, chatTemplate: 'official template' });
    assert.equal(params.n_ctx, 2048);
    assert.equal(params.swa_full, true, 'a hybrid model continues a cached prompt only with the full sliding-window cache, as the managed server serves it');
    assert.equal(params.n_gpu_layers, 0);
    assert.equal(params.jinja, true);
    assert.equal(params.chat_template, 'official template');
    await assert.rejects(() => model.turn({ messages: [{ role: 'user', content: 'x' }], tools: [],
      temperature: 0, seed: null, max_tokens: 10 }), /malformed tool arguments/);
  } finally { await model.close(); }
  assert.equal(statSync(new URL('../dist/browser/wllama.wasm', import.meta.url)).size > 1_000_000, true);
  assert.equal(statSync(new URL('../dist/browser/wllama-compat.wasm', import.meta.url)).size > 1_000_000, true);
  assert.equal(statSync(new URL('../dist/browser/wllama-compat.js', import.meta.url)).size > 10_000, true);
});

test('local model requests full GPU offload by default', async () => {
  const { BrowserLocalModel } = await browserApi();
  let params;
  const fake = { isSupportWebGPU: () => true, isModelLoaded: () => true,
    async loadModelFromHF(_model, received) { params = received; },
    async loadModelFromUrl() {}, async loadModel() {}, async exit() {},
    async createChatCompletion() { return { choices: [{ message: { content: '' } }] }; } };
  const model = new BrowserLocalModel({ engine: fake, gpuProbe: async () => ({
    apiAvailable: true, adapterAvailable: true, shaderF16: true,
    browser: 'chromium', usable: true, reason: 'WebGPU adapter supports shader-f16' }) });
  try {
    await model.loadFromHuggingFace({ repo: 'example/model' });
    assert.equal(params.n_gpu_layers, 99999);
    await assert.rejects(() => model.loadFromHuggingFace({ repo: 'example/model' },
      { gpuLayers: -1 }), /gpuLayers must be a nonnegative integer/);
  } finally { await model.close(); }
});

test('browser GPU selection checks adapter features and keeps CPU fallback', async () => {
  const { BrowserLocalModel, probeBrowserGpu } = await browserApi();
  const capable = { requestAdapter: async () => ({ features: new Set(['shader-f16']) }) };
  const unsupported = { requestAdapter: async () => ({ features: new Set() }) };
  assert.equal((await probeBrowserGpu({ gpu: capable, userAgent: 'Chrome/140' })).usable, true);
  assert.match((await probeBrowserGpu({ gpu: unsupported, userAgent: 'Chrome/140' })).reason,
    /lacks shader-f16/);
  assert.equal((await probeBrowserGpu({ gpu: capable, userAgent: 'Firefox/140' })).usable, false);
  assert.equal((await probeBrowserGpu({ gpu: capable, userAgent: 'Firefox/140',
    firefoxCompatibility: true })).usable, true);
  let params;
  const fake = { isSupportWebGPU: () => true, isModelLoaded: () => true,
    async loadModelFromHF(_model, received) { params = received; },
    async loadModelFromUrl() {}, async loadModel() {}, async exit() {} };
  const model = new BrowserLocalModel({ engine: fake, gpuProbe: () => probeBrowserGpu({
    gpu: unsupported, userAgent: 'Chrome/140' }) });
  try {
    await model.loadFromHuggingFace({ repo: 'example/model' });
    assert.equal(params.n_gpu_layers, 0);
    assert.match(model.diagnostics.gpuSelectionReason, /Automatic CPU fallback/);
    await assert.rejects(() => model.loadFromHuggingFace({ repo: 'example/model' },
      { gpuLayers: 3 }), /Cannot request GPU layers/);
  } finally { await model.close(); }
});

test('browser tools preserve scope-eval names and definitions', async () => {
  const { compileBrowserTools } = await browserApi();
  const tools = ['eval', 'read_page', 'return_result', 'blocked', 'failed'].map(name => ({
    type: 'function', function: { name, description: `${name} description`, parameters: {
      type: 'object', properties: { code: { type: 'string', 'x-natlang': 'private-hint' } },
      required: ['code'], additionalProperties: false } } }));
  const compiled = compileBrowserTools(tools);
  assert.deepEqual(compiled.map(tool => tool.function.name), tools.map(tool => tool.function.name));
  assert.deepEqual(compiled[0].function.parameters.properties.code, { type: 'string' });
  assert.equal(compiled[0].function.description, 'eval description');
  assert.equal(compileBrowserTools([]).length, 0);
});

test('browser model records token use and retries one malformed local tool call', async () => {
  const { BrowserLocalModel } = await browserApi();
  let attempts = 0;
  const fake = { isSupportWebGPU: () => false, isModelLoaded: () => true,
    async loadModelFromHF() {}, async loadModelFromUrl() {}, async loadModel() {}, async exit() {},
    async createChatCompletion(request) {
      attempts++;
      assert.equal(request.cache_prompt, true);
      return { choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [{ id: 'raw_1',
        type: 'function', function: { name: 'eval', arguments: attempts === 1 ? '{bad' : '{"code":"7"}' } }] } }],
      usage: { prompt_tokens: 20, completion_tokens: 4, prompt_tokens_details: { cached_tokens: attempts === 1 ? 0 : 10 } } };
    } };
  const model = new BrowserLocalModel({ engine: fake });
  try {
    const turn = await model.turn({ messages: [{ role: 'user', content: 'write seven' }],
      tools: [{ type: 'function', function: { name: 'eval', parameters: { type: 'object' } } }],
      temperature: 0, seed: null, max_tokens: 50 });
    assert.equal(attempts, 2);
    assert.equal(turn.prompt_tokens, 40);
    assert.equal(turn.completion_tokens, 8);
    assert.equal(model.lastTurn.cachedTokens, 10);
    assert.equal(model.lastTurn.retries, 1);
    assert.equal(turn.raw_calls[0].id, 'raw_1');
  } finally { await model.close(); }
});

test('natlang model manifest and storage headroom are explicit', async () => {
  const { BROWSER_MODEL_CATALOG, checkModelStorage } = await browserApi();
  const spec = BROWSER_MODEL_CATALOG[0];
  assert.ok(spec.url.startsWith('https://huggingface.co/LiquidAI/LFM3-1.7B-GGUF/resolve/'));
  assert.equal(spec.id, 'lfm3-1.7b-q4_k_m');
  assert.ok(spec.url.endsWith(spec.file));
  assert.ok(spec.templateUrl.endsWith('.jinja'));
  assert.equal(spec.sha256.length, 64);
  const status = await checkModelStorage(spec, { async estimate() { return { usage: 100, quota: spec.bytes }; },
    async persisted() { return false; } });
  assert.equal(status.enough, false);
  assert.equal(status.persisted, false);
  assert.ok(status.recommendedFree > spec.bytes);
});

test('a tuned release loads into the in-page model and each request applies only its own call\'s stack', async () => {
  const api = await browserApi();
  const host = await import('../dist/index.js');
  const { hexDigest } = await import('../dist/native/hash.js');
  const named = body => `---\nargs: { value: string }\nreturns: string\n---\n${body}\n`;
  const project = api.compileVirtualProject({ files: { 'outer.nl': named('Pass value to inner.'), 'outer/inner.nl': named('Return value in uppercase.'),
    'main.ts': "import outer from './outer.nl'; export default outer;" } }, api);
  assert.equal(project.ok, true, JSON.stringify(project.diagnostics));
  const program = project.manifest.adaptation;
  const base = { architecture: 'lfm2', checkpoint_sha256: 'c'.repeat(64), tokenizer_fingerprint: 't', embedding_weight_sha256: 'e'.repeat(64) };
  const baseGguf = 'b'.repeat(64);
  const { tree, bindings } = host.compileScopeTree(program);
  const files = new Map(tree.map((node, index) => [`adapters/${index}.gguf`, new TextEncoder().encode(`gguf ${node.id}`)]));
  const manifest = host.sealManifest({ schema: 'natlang.adapters/v1', program: { id: program.id, buildHash: program.buildHash }, base, tree, bindings,
    artifacts: tree.map((node, index) => ({ node: node.id, artifact: 'nnt1:' + node.id, rank: 2, parameterization: 'native-subspace', requires: [],
      exports: { gguf: { file: `adapters/${index}.gguf`, sha256: hexDigest(files.get(`adapters/${index}.gguf`)), baseGgufSha256: baseGguf } } })),
    families: [], memberships: [], softStates: [], scales: {}, validatedReductions: [], fallback: 'base', receipts: {} });
  files.set('natlang.adapters.json', new TextEncoder().encode(JSON.stringify(manifest)));
  const fetch = async url => { const bytes = files.get(new URL(url).pathname.replace('/release/', ''));
    return bytes ? new Response(bytes) : new Response('missing', { status: 404 }); };

  const release = await api.loadBrowserRelease('https://example.test/release', { fetch, baseGgufSha256: baseGguf, executor: base });
  assert.equal(release.adapters.length, tree.length);
  let params; const requests = [];
  const fake = { isSupportWebGPU: () => false, isModelLoaded: () => !!params, capabilities: { loraBlobs: true },
    async loadModelFromHF() {}, async loadModelFromUrl(_url, received) { params = received; }, async loadModel() {}, async exit() {},
    async createChatCompletion(request) {
      requests.push(request);
      if (request.messages.some(message => message.role === 'assistant' && (message.tool_calls ?? []).some(call => !String(call.id).startsWith('scope_')))) return { choices: [{ finish_reason: 'stop', message: { content: '', tool_calls: [{ id: 'finish', type: 'function', function: { name: 'return_result', arguments: '{"status":"success"}' } }] } }] };
      const outer = JSON.stringify(request.messages).includes('Pass value');
      return { choices: [{ finish_reason: 'tool_calls', message: { content: null, tool_calls: [{ id: `c${requests.length}`, type: 'function',
        function: { name: 'eval', arguments: JSON.stringify({ code: outer ? 'return await inner(value)' : 'return value.toUpperCase()' }) } }] } }] };
    } };
  const { model } = await api.loadBrowserLocalModel({ kind: 'url', url: 'https://example.test/base.gguf' },
    { engine: { engine: fake, gpuProbe: async () => ({ usable: false, reason: 'test' }) }, gpuLayers: 0, loraAdapters: release.adapters });
  assert.equal(params.lora_init_without_apply, true, 'every adapter starts off');
  assert.deepEqual(params.lora_adapters.map(item => item.scale), tree.map(() => 0));
  const runtime = api.createNatlangRuntime({ model: request => model.turn(request), weights: release.weights, seed: { mode: 'derived', root: 0 } });
  try {
    assert.equal(await runtime.run(() => project.require('main.ts').default('hi')), 'HI');
    const on = request => request.lora.filter(item => item.scale !== 0).map(item => tree[item.id].id);
    const lambda = path => tree.find(node => node.level === 'lambda' && node.path === path).id;
    const outer = requests.find(request => JSON.stringify(request.messages).includes('Pass value'));
    const inner = requests.find(request => JSON.stringify(request.messages).includes('uppercase'));
    assert.ok(requests.every(request => request.lora.length === tree.length), 'every loaded adapter is listed on every request');
    assert.deepEqual(on(outer).sort(), ['tree:', lambda('outer.nl')].sort());
    assert.deepEqual(on(inner).sort(), ['folder:outer', 'tree:', lambda('outer/inner.nl')].sort(), 'the callee runs its own stack, not the caller\'s');
    // After the task finished, a direct model call outside any task runs the base: no adapter scale leaks from it.
    await model.turn({ messages: [{ role: 'user', content: 'direct' }], tools: [], temperature: 0, seed: null, max_tokens: 4 });
    assert.deepEqual(on(requests.at(-1)), []);
  } finally { runtime.close(); await model.close(); }

  // A wllama build that cannot load LoRA blobs refuses the adapters instead of loading them as model shards.
  const stock = { ...fake, capabilities: undefined, isModelLoaded: () => false };
  await assert.rejects(api.loadBrowserLocalModel({ kind: 'url', url: 'https://example.test/base.gguf' },
    { engine: { engine: stock, gpuProbe: async () => ({ usable: false, reason: 'test' }) }, gpuLayers: 0, loraAdapters: release.adapters }),
  /weights-unavailable: this wllama build cannot load LoRA adapters/);

  // A release exported for another base file runs untuned as a whole: no adapters, no per-request scales.
  const other = await api.loadBrowserRelease('https://example.test/release/', { fetch, baseGgufSha256: 'd'.repeat(64), executor: base });
  assert.equal(other.adapters.length, 0);
  assert.equal(other.weights[0].status, 'degraded');
});

test('tuned release adapters are cached in OPFS by content hash and re-fetched when a cached file is corrupt', async () => {
  const api = await browserApi();
  const host = await import('../dist/index.js');
  const { hexDigest } = await import('../dist/native/hash.js');
  const { removeCachedModelFiles } = await import('../dist/browser/model-files.js');
  const named = body => `---\nargs: { value: string }\nreturns: string\n---\n${body}\n`;
  const project = api.compileVirtualProject({ files: { 'echo.nl': named('Return value.'), 'main.ts': "import echo from './echo.nl'; export default echo;" } }, api);
  const program = project.manifest.adaptation;
  const base = { architecture: 'lfm2', checkpoint_sha256: 'c'.repeat(64), tokenizer_fingerprint: 't', embedding_weight_sha256: 'e'.repeat(64) };
  const { tree, bindings } = host.compileScopeTree(program);
  const files = new Map(tree.map((node, index) => [`adapters/${index}.gguf`, new TextEncoder().encode(`gguf ${node.id}`)]));
  const familyBytes = new TextEncoder().encode('gguf family');
  files.set('exports/family.gguf', familyBytes);
  const gguf = file => ({ file, sha256: hexDigest(files.get(file)), baseGgufSha256: 'b'.repeat(64) });
  const manifest = host.sealManifest({ schema: 'natlang.adapters/v1', program: { id: program.id, buildHash: program.buildHash }, base, tree, bindings,
    artifacts: tree.map((node, index) => ({ node: node.id, artifact: 'nnt1:' + node.id, rank: 2, parameterization: 'native-subspace', requires: [],
      exports: { gguf: gguf(`adapters/${index}.gguf`) } })),
    families: [{ family: 'shout', version: 'v1', artifact: 'nnt1:family', amplitudeHex: '0x1.0000000000000p+0', exports: { gguf: gguf('exports/family.gguf') } }],
    memberships: [], softStates: [], scales: {}, validatedReductions: [], fallback: 'base', receipts: {} });
  files.set('natlang.adapters.json', new TextEncoder().encode(JSON.stringify(manifest)));
  const fetched = [];
  const fetch = async url => { const path = new URL(url).pathname.replace('/release/', ''); fetched.push(path);
    const bytes = files.get(path); return bytes ? new Response(bytes) : new Response('missing', { status: 404 }); };
  const stored = new Map();
  const directory = {
    async getDirectoryHandle() { return directory; },
    async getFileHandle(name, options = {}) {
      if (!stored.has(name) && !options.create) throw new DOMException('not found', 'NotFoundError');
      return { async getFile() { return new File([stored.get(name) ?? new Uint8Array()], name); },
        async createWritable() { const chunks = [];
          const stream = new WritableStream({ write(chunk) { chunks.push(chunk); }, close() { stored.set(name, Buffer.concat(chunks)); } });
          stream.abort = async () => undefined; return stream; } };
    },
    async removeEntry(name) { stored.delete(name); },
  };
  const storage = { async getDirectory() { return directory; } };
  const first = await api.loadBrowserRelease('https://example.test/release', { fetch, storage, executor: base });
  assert.equal(first.adapters.length, tree.length + 1, 'family exports load with the program residuals');
  assert.equal(stored.size, tree.length + 1);
  fetched.length = 0;
  const second = await api.loadBrowserRelease('https://example.test/release', { fetch, storage, executor: base });
  assert.deepEqual(fetched, ['natlang.adapters.json'], 'a reload reads every adapter from the cache');
  assert.deepEqual(new Uint8Array(await second.adapters.at(-1).blob.arrayBuffer()), familyBytes);
  // A cached file that no longer matches its hash is fetched again and replaced.
  const key = `sha256-${hexDigest(familyBytes)}`;
  stored.set(key, new TextEncoder().encode('corrupt'));
  fetched.length = 0;
  await api.loadBrowserRelease('https://example.test/release', { fetch, storage, executor: base });
  assert.deepEqual(fetched, ['natlang.adapters.json', 'exports/family.gguf']);
  assert.deepEqual(new Uint8Array(stored.get(key)), familyBytes);
  await removeCachedModelFiles([{ url: 'x', sha256: hexDigest(familyBytes) }], { storage });
  assert.equal(stored.has(key), false);
});

test('a tuned release\'s soft states load into the in-page model as native state spans and prompts carry them as parts', async () => {
  const api = await browserApi();
  const host = await import('../dist/index.js');
  const { hexDigest } = await import('../dist/native/hash.js');
  const { nativeStateSentinel } = await import('../dist/native/neuralese.js');
  const named = body => `---\nargs: { value: string }\nreturns: string\n---\n${body}\n`;
  const project = api.compileVirtualProject({ files: { 'echo.nl': named('Return value.'), 'main.ts': "import echo from './echo.nl'; export default echo;" } }, api);
  const program = project.manifest.adaptation;
  const base = { architecture: 'lfm2', checkpoint_sha256: 'c'.repeat(64), tokenizer_fingerprint: 't', embedding_weight_sha256: 'e'.repeat(64) };
  const baseGguf = 'b'.repeat(64);
  const { tree, bindings } = host.compileScopeTree(program);
  const { nativeStateFixture } = await import('./fixtures/native-state.mjs');
  const { encodeNativeStateWire } = await import('../dist/native/neuralese-store.js');
  const stateFile = encodeNativeStateWire(nativeStateFixture('lfm2'));
  const state = stateFile.id;
  const files = new Map([[`states/${state}.nzs`, stateFile.wire]]);
  const binding = bindings.find(item => item.component.endsWith('echo.nl::instructions'));
  const sealed = bind => host.sealManifest({ schema: 'natlang.adapters/v1', program: { id: program.id, buildHash: program.buildHash }, base, tree, bindings,
    artifacts: [], families: [], memberships: [], scales: {}, validatedReductions: [], fallback: 'base', receipts: {},
    softStates: [{ binding: binding.id, kind: 'instructions', target: null, state, textSha256: hexDigest('Return value.\n'), tokens: 3 }] });
  let manifest = sealed();
  const fetch = async url => { const path = new URL(url).pathname.replace('/release/', '');
    const bytes = path === 'natlang.adapters.json' ? new TextEncoder().encode(JSON.stringify(manifest)) : files.get(path);
    return bytes ? new Response(bytes) : new Response('missing', { status: 404 }); };
  const release = await api.loadBrowserRelease('https://example.test/release', { fetch, baseGgufSha256: baseGguf, executor: base, storage: null });
  assert.deepEqual(release.nativeStates.map(item => item.id), [state]);
  assert.deepEqual(new Uint8Array(await release.nativeStates[0].blob.arrayBuffer()), stateFile.wire, 'the store file, as fetched');
  assert.equal(release.weights[0].resolve('', binding.component, null).soft.instructions.state, state, 'the binding is served with its state');

  let params; const requests = [];
  const fake = { isSupportWebGPU: () => false, isModelLoaded: () => !!params, capabilities: { loraBlobs: true, nativeStates: true },
    async loadModelFromHF() {}, async loadModelFromUrl(_url, received) { params = received; }, async loadModel() {}, async exit() {},
    async createChatCompletion(request) { requests.push(request); return { choices: [{ finish_reason: 'stop', message: { content: 'ok' } }] }; } };
  const engine = { engine: fake, gpuProbe: async () => ({ usable: false, reason: 'test' }) };
  const { model } = await api.loadBrowserLocalModel({ kind: 'url', url: 'https://example.test/base.gguf' },
    { engine, gpuLayers: 0, nativeStates: release.nativeStates });
  assert.deepEqual(params.native_states, [{ blob: release.nativeStates[0].blob }]);
  try {
    await model.turn({ messages: [{ role: 'system', content: `Rules: ${nativeStateSentinel(state)} end` }, { role: 'user', content: 'plain' }],
      tools: [], temperature: 0, seed: null, max_tokens: 4 });
    assert.deepEqual(requests[0].messages[0].content, [{ type: 'text', text: 'Rules: ' }, { type: 'native_state', id: state }, { type: 'text', text: ' end' }]);
    assert.equal(requests[0].messages[1].content, 'plain');
    // A state the page did not load is never sent as text.
    await assert.rejects(model.turn({ messages: [{ role: 'user', content: nativeStateSentinel('nzs1_' + 'b'.repeat(52)) }],
      tools: [], temperature: 0, seed: null, max_tokens: 4 }), /weights-unavailable: native state/);
  } finally { await model.close(); }

  // A wllama build without native-state import refuses the states; a file that does not hold its named state is refused.
  await assert.rejects(api.loadBrowserLocalModel({ kind: 'url', url: 'https://example.test/base.gguf' },
    { engine: { ...engine, engine: { ...fake, capabilities: { loraBlobs: true }, isModelLoaded: () => false } }, gpuLayers: 0, nativeStates: release.nativeStates }),
  /weights-unavailable: this wllama build cannot load native states/);
  const corrupt = stateFile.wire.slice(); corrupt[corrupt.length - 1] ^= 1; files.set(`states/${state}.nzs`, corrupt);
  await assert.rejects(api.loadBrowserRelease('https://example.test/release', { fetch, baseGgufSha256: baseGguf, executor: base, storage: null }),
    /content ID mismatch|does not hold/);
});

test('the in-page model scores decision readouts in one engine request and carries decide on turn', async () => {
  const api = await browserApi();
  const { nativeStateSentinel } = await import('../dist/native/neuralese.js');
  const state = 'nzs1_' + 'a'.repeat(52);
  let params; const scored = [];
  const fake = { isSupportWebGPU: () => false, isModelLoaded: () => !!params, capabilities: { nativeStates: true, natlangScore: true },
    async loadModelFromHF() {}, async loadModelFromUrl(_url, received) { params = received; }, async loadModel() {}, async exit() {},
    async createChatCompletion() { throw new Error('not used'); },
    async createNatlangScore(request) {
      scored.push(request);
      return { results: request.items.map(item => item.continuations.includes('bad') ? { error: 'cannot render' }
        : { log_probs: item.continuations.map((_, index) => -index - 1), tokens: item.continuations.map(() => 2),
          ...(item.continuations[0] === 'true' ? { work: { requests: 3, completion_tokens: 2 } } : {}) }) };
    } };
  const engine = { engine: fake, gpuProbe: async () => ({ usable: false, reason: 'test' }) };
  const { model } = await api.loadBrowserLocalModel({ kind: 'url', url: 'https://example.test/base.gguf' },
    { engine, gpuLayers: 0, nativeStates: [{ id: state, blob: new Blob(['span']) }] });
  try {
    assert.equal(model.turn.decide, model.decide, 'a runtime given model.turn finds the scorer');
    const messages = [{ role: 'user', content: `Rules: ${nativeStateSentinel(state)}` }];
    const [first, second, failed] = await Promise.allSettled([model.decide({ messages, options: ['true', 'false'] }),
      model.decide({ messages: [{ role: 'user', content: 'plain' }], options: ['"a"', '"b"', '"c"'], cache_messages: 1 }),
      model.decide({ messages, options: ['bad'] })]);
    assert.equal(scored.length, 1, 'readouts arriving together are one engine request');
    assert.deepEqual(first.value, { log_probs: [-1, -2], tokens: [2, 2], work: { requests: 3, completion_tokens: 2 }, batch: { batch_id: 'd1', batch_size: 3 } });
    assert.deepEqual(second.value.log_probs, [-1, -2, -3]);
    assert.equal(second.value.work, undefined, 'one engine batch does not establish physical work for an unreported item');
    assert.match(String(failed.reason), /cannot render/, 'an item fails alone');
    assert.deepEqual(scored[0].items[0].messages[0].content, [{ type: 'text', text: 'Rules: ' }, { type: 'native_state', id: state }]);
    assert.deepEqual(scored[0].items[0].continuations, ['true', 'false']);
    assert.equal(scored[0].items[0].lora, undefined, 'no tuned adapters are loaded');
    assert.equal(scored[0].items[1].cache_messages, 1, 'the page sends the same score items as the managed server (decision-scoring.ts)');
  } finally { await model.close(); }
  // A wllama build without the scorer refuses with decision-unsupported, which the runtime treats as unscored.
  const stock = { ...fake, capabilities: { nativeStates: true } };
  const { model: plain } = await api.loadBrowserLocalModel({ kind: 'url', url: 'https://example.test/base.gguf' },
    { engine: { ...engine, engine: stock }, gpuLayers: 0 });
  try { await assert.rejects(plain.decide({ messages: [{ role: 'user', content: 'x' }], options: ['1'] }), /decision-unsupported/); }
  finally { await plain.close(); }
});


test('the in-page model archives the states it produces and puts archived states a request names into the engine', async () => {
  const api = await browserApi();
  const { nativeStateSentinel } = await import('../dist/native/neuralese.js');
  const { encodeNativeStateWire, decodeNativeState } = await import('../dist/native/neuralese-store.js');
  const { nativeStateFixture } = await import('./fixtures/native-state.mjs');
  const fixture = text => { const value = nativeStateFixture('lfm3'); value.metadata.text = text; return encodeNativeStateWire(value); };
  const produced = fixture('produced in the page'), archived = fixture('archived earlier');
  const held = new Map([[produced.id, produced.wire]]), puts = [], requests = [];
  let params;
  const identity = { 'natlang.identity.architecture': 'lfm3', 'natlang.identity.checkpoint_sha256': '2'.repeat(64),
    'natlang.identity.tokenizer_fingerprint': '1'.repeat(64), 'natlang.identity.embedding_weight_sha256': '3'.repeat(64) };
  const fake = { isSupportWebGPU: () => false, isModelLoaded: () => !!params, capabilities: { nativeStates: true, nativeStateStore: true },
    async loadModelFromHF() {}, async loadModelFromUrl(_url, received) { params = received; }, async loadModel() {}, async exit() {},
    getModelMetadata: () => ({ hparams: {}, meta: identity }),
    // the fork's PUT/GET /v1/neuralese/native-states/:id: verified, kept as received, read back as stored
    async putNativeState(state, id) {
      const bytes = new Uint8Array(state); const decoded = decodeNativeState(bytes);
      if (id && decoded.id !== id) throw new Error('neuralese-id-mismatch');
      puts.push(bytes); held.set(decoded.id, bytes); return { mode: 'exact-native-state', meta: { id: decoded.id } };
    },
    async getNativeState(id) {
      if (!held.has(id)) throw new Error(`neuralese-unknown-native-state: ${id}`);
      return { state: held.get(id).slice(), meta: { id } };
    },
    async createChatCompletion(request) {
      requests.push(request);
      return requests.length === 1 ?
        { choices: [{ finish_reason: 'stop', message: { content: [{ type: 'text', text: 'Noted: ' }, { type: 'native_state', id: produced.id }] } }] } :
        { choices: [{ finish_reason: 'stop', message: { content: 'ok' } }] };
    } };
  const store = new api.MemoryNeuraleseStore();
  const engine = { engine: fake, gpuProbe: async () => ({ usable: false, reason: 'test' }) };
  const { model } = await api.loadBrowserLocalModel({ kind: 'url', url: 'https://example.test/natlang.gguf' },
    { engine, gpuLayers: 0, nativeStateStore: store });
  const ask = content => model.turn({ messages: [{ role: 'user', content }], tools: [], temperature: 0, seed: null, max_tokens: 4 });
  try {
    await ask('summarize');
    assert.deepEqual(await store.getNativeStateWire(produced.id), produced.wire, 'the produced state, archived as the engine stored it');
    assert.equal(puts.length, 0);

    await store.putNativeStateWire(archived.wire);
    await ask(`Use ${nativeStateSentinel(archived.id)} and ${nativeStateSentinel(produced.id)}`);
    assert.deepEqual(puts, [archived.wire], 'only the state the engine lacks is put, as archived');
    assert.deepEqual(requests[1].messages[0].content.filter(part => part.type === 'native_state').map(part => part.id), [archived.id, produced.id]);
    await ask(`Again ${nativeStateSentinel(archived.id)}`);
    assert.equal(puts.length, 1, 'a state put once stays in the engine');
    await assert.rejects(ask(nativeStateSentinel('nzs1_' + 'b'.repeat(52))), /neuralese-unknown-native-state/);

    assert.deepEqual(model.neuraleseRuntime(), { store, dialect: 'native-state/lfm3', nativeStateConsumer: { architecture: 'lfm3',
      checkpoint_sha256: '2'.repeat(64), tokenizer_fingerprint: '1'.repeat(64), embedding_weight_sha256: '3'.repeat(64),
      consumption_modes: ['exact-native-state', 'best-effort-text-retokenization', 'in-context-text'] } });
  } finally { await model.close(); }

  // A model without a native identity has no native runtime; a build without the store calls refuses the archive.
  const { model: stock } = await api.loadBrowserLocalModel({ kind: 'url', url: 'https://example.test/stock.gguf' },
    { engine: { ...engine, engine: { ...fake, getModelMetadata: () => ({ hparams: {}, meta: {} }) } }, gpuLayers: 0, nativeStateStore: store });
  try { assert.equal(stock.neuraleseRuntime(), undefined); } finally { await stock.close(); }
  params = undefined;
  await assert.rejects(api.loadBrowserLocalModel({ kind: 'url', url: 'https://example.test/natlang.gguf' },
    { engine: { ...engine, engine: { ...fake, capabilities: { nativeStates: true } } }, gpuLayers: 0, nativeStateStore: store }),
  /cannot store native states after load/);
});

test('an in-page model without loaded states refuses native sentinels before inference', async () => {
  const { BrowserLocalModel } = await browserApi();
  const { nativeStateSentinel } = await import('../dist/native/neuralese.js');
  let calls = 0;
  const model = new BrowserLocalModel({ engine: { isModelLoaded: () => true, capabilities: { natlangScore: true },
    async createNatlangScore() { calls++; throw new Error('must not call scoring'); },
    async createChatCompletion() { calls++; throw new Error('must not call inference'); }, async exit() {} } });
  try {
    await assert.rejects(model.turn({ messages: [{ role: 'user', content: nativeStateSentinel('nzs1_' + 'a'.repeat(52)) }],
      tools: [], temperature: 0, seed: null, max_tokens: 4 }), /weights-unavailable: native state/);
    const item = { messages: [{ role: 'user', content: nativeStateSentinel('nzs1_' + 'a'.repeat(52)) }], options: ['yes', 'no'] };
    await assert.rejects(model.decide(item), /weights-unavailable: native state/);
    const [settled] = await model.decide.scoreMany([item]);
    assert.equal(settled.status, 'rejected');
    assert.match(String(settled.reason?.message ?? settled.reason), /weights-unavailable: native state/);
    assert.equal(calls, 0);
  } finally { await model.close(); }
});

/** A wllama stand-in with the slot calls (`capabilities.slotState`): a slot holds the text it prefilled. */
function slotEngine(log, { build = 'b12076-cab27bf', refuseRestore = false } = {}) {
  class Engine {
    static getLibllamaVersion() { return build; }
    capabilities = { natlangScore: true, slotState: true };
    slots = ['', '', '', ''];
    loaded = false;
    isSupportWebGPU() { return false; } isModelLoaded() { return this.loaded; }
    async loadModelFromUrl(_url, params) { this.loaded = true; this.params = params; }
    async loadModelFromHF() {} async loadModel() {} async exit() {}
    getLoadedContextInfo() { return { n_ctx: this.params.n_ctx, n_layer: 2 }; }
    async applyTemplate({ messages, tools }) {
      log.push(['template']);
      return `<|startoftext|><|im_start|>system\n${messages[0].content}${tools ? `\n<tools>${JSON.stringify(tools)}</tools>` : ''}<|im_end|>\n` +
        `<|im_start|>user\n${messages[1].content}<|im_end|>\n<|im_start|>assistant\n`;
    }
    async createCompletion(request) { log.push(['prefill', request.id_slot, request.n_predict]); this.slots[request.id_slot] = request.prompt; return {}; }
    async saveSlot(id) { log.push(['save', id]); return { state: new TextEncoder().encode(this.slots[id]), n_saved: this.slots[id].length }; }
    async restoreSlot(id, state) {
      log.push(['restore', id]);
      if (refuseRestore) throw new Error('No available space in KV cache or invalid slot save file');
      this.slots[id] = new TextDecoder().decode(state); return { n_restored: this.slots[id].length };
    }
    async eraseSlot(id) { log.push(['erase', id]); this.slots[id] = ''; return {}; }
    async createNatlangScore(request) {
      const system = request.items[0].messages[0].content;
      log.push(['score', this.slots.some(slot => slot.includes(system))]);
      return { results: request.items.map(item => ({ log_probs: item.continuations.map((_, index) => -index - 1) })) };
    }
    async createChatCompletion(request) {
      log.push(['chat', this.slots.some(slot => slot.includes(request.messages[0].content))]);
      return { choices: [{ finish_reason: 'stop', message: { content: 'done' } }], usage: { completion_tokens: 1 } };
    }
  }
  return new Engine();
}

function memoryWarmStore() {
  const files = new Map();
  let clock = 0;
  return { files,
    async read(name) { return files.get(name)?.blob; },
    async write(name, blob) { files.set(name, { blob: new Blob([await blob.arrayBuffer()]), lastModified: ++clock }); },
    async remove(name) { files.delete(name); },
    async list() { return [...files].map(([name, file]) => ({ name, lastModified: file.lastModified })); } };
}

test('the in-page model keeps warm openings across reloads, keyed by model, engine build and settings', async () => {
  const api = await browserApi();
  const { openingOf } = await import('../dist/llama/warm.js');
  const system = { role: 'system', content: 'Classify the ticket. '.repeat(20) };
  const item = content => ({ messages: [system, { role: 'user', content }], options: ['"a"', '"b"'], cache_messages: 1 });
  const store = memoryWarmStore(), sha = 'f'.repeat(64);
  const load = async (log, options = {}, engineOptions = {}) => (await api.loadBrowserLocalModel({ kind: 'url', url: 'https://example.test/m.gguf', sha256: sha },
    { engine: { engine: slotEngine(log, engineOptions), gpuProbe: async () => ({ usable: false, reason: 'test' }) }, gpuLayers: 0,
      warmOpenings: store, ...options })).model;

  // First load: the opening is prefilled on its own in a slot and saved; the decisions continue from it.
  const first = [], model = await load(first);
  try {
    await model.decide(item('one'));
    await model.decide(item('two'));
    await model.warmStatesWritten();
    assert.deepEqual(first, [['template'], ['template'], ['erase', 0], ['prefill', 0, 0], ['save', 0], ['score', true], ['score', true]],
      'one warm-up per opening and load');
    assert.equal(model.engine.slots[0], `<|startoftext|><|im_start|>system\n${system.content}<|im_end|>\n<|im_start|>`, 'the shared prefix of the opening');
    assert.equal(store.files.size, 1);
    assert.equal(model.warmOpenings.length, 1);
    assert.equal(model.warmOpenings[0].restored, false); assert.equal(model.warmOpenings[0].saved, true);
    assert.equal(model.warmOpenings[0].sha256, openingOf({ messages: [system], tools: [] }).key, 'keyed like the managed server');
  } finally { await model.close(); }

  // Reload: restored, not prefilled.
  const second = [], reloaded = await load(second);
  try {
    await reloaded.decide(item('three'));
    assert.deepEqual(second, [['restore', 0], ['score', true]]);
    assert.equal(reloaded.warmOpenings[0].restored, true);
  } finally { await reloaded.close(); }

  // Any key difference (model, context size, sliding-window cache, engine build) is another state: the opening is prefilled, never restored.
  for (const [options, engineOptions] of [[{ modelSha256: 'e'.repeat(64) }, {}], [{ contextTokens: 8192 }, {}], [{ fullSlidingWindowCache: false }, {}], [{}, { build: 'b12077-0000000' }]]) {
    const log = [], other = await load(log, options, engineOptions);
    try { await other.decide(item('four')); await other.warmStatesWritten(); }
    finally { await other.close(); }
    assert.equal(log.some(([kind]) => kind === 'restore'), false, JSON.stringify([options, engineOptions]));
    assert.ok(log.some(([kind]) => kind === 'prefill'));
  }

  // A stored file that does not verify (truncated, corrupted) is removed and the opening prefilled again.
  const original = [...store.files].find(([, file]) => file.lastModified === 1);
  const bytes = new Uint8Array(await original[1].blob.arrayBuffer()); bytes[bytes.length - 1] ^= 1;
  store.files.set(original[0], { blob: new Blob([bytes]), lastModified: 1 });
  const corrupt = [], afterCorruption = await load(corrupt);
  try { await afterCorruption.decide(item('five')); await afterCorruption.warmStatesWritten(); }
  finally { await afterCorruption.close(); }
  assert.deepEqual(corrupt.slice(0, 4), [['template'], ['template'], ['erase', 0], ['prefill', 0, 0]]);

  // A state the engine refuses leaves the slot empty: it is dropped and the opening prefilled.
  const refused = [], refusing = await load(refused, {}, { refuseRestore: true });
  try { await refusing.decide(item('six')); }
  finally { await refusing.close(); }
  assert.deepEqual(refused.slice(0, 3), [['restore', 0], ['erase', 0], ['template']]);
  assert.ok(refused.some(([kind]) => kind === 'prefill'));
});

test('warm openings fall back to a cold start when storage fails, and stay off without a model hash or the engine calls', async () => {
  const api = await browserApi();
  const system = { role: 'system', content: 'Use the tools. '.repeat(30) };
  const failing = { async read() { throw new DOMException('denied', 'SecurityError'); }, async write() { throw new DOMException('quota', 'QuotaExceededError'); },
    async remove() { throw new Error('x'); }, async list() { throw new Error('x'); } };
  const log = [];
  const { model } = await api.loadBrowserLocalModel({ kind: 'url', url: 'https://example.test/m.gguf', sha256: 'f'.repeat(64) },
    { engine: { engine: slotEngine(log), gpuProbe: async () => ({ usable: false, reason: 'test' }) }, gpuLayers: 0, warmOpenings: failing });
  try {
    const tools = [{ type: 'function', function: { name: 'eval', description: 'Run code', parameters: { type: 'object', properties: {} } } }];
    await model.turn({ messages: [system, { role: 'user', content: 'go' }], tools, temperature: 0, seed: null, max_tokens: 4 });
    await model.warmStatesWritten();
    assert.deepEqual(log.map(([kind]) => kind), ['template', 'template', 'erase', 'prefill', 'save', 'chat']);
    assert.equal(log.at(-1)[1], true, 'the turn continues from the warm opening');
    assert.equal(model.warmOpenings[0].saved, false);
  } finally { await model.close(); }
  // No model hash (a file the user picked), or an engine without the slot calls: the engine is used as before.
  for (const [source, engine] of [[{ kind: 'url', url: 'https://example.test/m.gguf' }, slotEngine([])],
    [{ kind: 'url', url: 'https://example.test/m.gguf', sha256: 'f'.repeat(64) }, Object.assign(slotEngine([]), { capabilities: { natlangScore: true } })]]) {
    const calls = [];
    engine.applyTemplate = async () => { calls.push('template'); return ''; };
    const { model: plain } = await api.loadBrowserLocalModel(source, { engine: { engine, gpuProbe: async () => ({ usable: false, reason: 'test' }) },
      gpuLayers: 0, warmOpenings: memoryWarmStore() });
    try { await plain.decide({ messages: [system, { role: 'user', content: 'x' }], options: ['1', '2'] }); }
    finally { await plain.close(); }
    assert.deepEqual(calls, []);
  }
});

test('in-page neuraleseRuntime binds port and capture via writeTextNativeState / captureNativeState and degrades gracefully', async () => {
  const api = await browserApi();
  const { encodeNativeStateWire } = await import('../dist/native/neuralese-store.js');
  const { nativeStateFixture } = await import('./fixtures/native-state.mjs');
  const fixture = text => { const value = nativeStateFixture('lfm3'); value.metadata.text = text; return encodeNativeStateWire(value); };
  const written = fixture('browser guidance text'), captured = fixture('browser compacted summary');
  const identity = {
    architecture: 'lfm3',
    checkpoint_sha256: '2'.repeat(64),
    tokenizer_fingerprint: '1'.repeat(64),
    embedding_weight_sha256: '3'.repeat(64),
  };
  const writeRequests = [], captureRequests = [];
  let loaded = false;
  const fake = {
    isSupportWebGPU: () => false,
    isModelLoaded: () => loaded,
    capabilities: { nativeStates: true, nativeStateStore: true, nativeStateWrite: true, neuraleseInfo: true },
    async loadModelFromHF() {},
    async loadModelFromUrl() { loaded = true; },
    async loadModel() {},
    async exit() {},
    async createChatCompletion() { return { choices: [{ finish_reason: 'stop', message: { content: 'ok' } }] }; },
    async putNativeState(_state, id) { return { mode: 'exact-native-state', meta: { id: id ?? '' } }; },
    async getNativeState(id) { return { state: id === written.id ? written.wire : captured.wire, meta: { id } }; },
    async getNeuraleseInfo() {
      return {
        dialects: ['native-state/lfm3'],
        capabilities: ['chat', 'native.text-write', 'native.capture', 'store.native-state'],
        native_state: {
          enabled: true,
          production: true,
          ...identity,
          consumption_modes: ['exact-native-state', 'best-effort-text-retokenization', 'in-context-text'],
        },
      };
    },
    async writeTextNativeState(request) {
      writeRequests.push(request);
      return {
        id: written.id,
        state: written.wire,
        meta: { id: written.id },
        source_text: String(request.text ?? 'browser guidance text'),
        source_text_sha256: 'deadbeef',
        source_capture: { payload_start: 1, payload_stop: 4, segments: [] },
      };
    },
    async captureNativeState(request) {
      captureRequests.push(request);
      return {
        id: captured.id,
        state: captured.wire,
        meta: { id: captured.id },
        source_text: 'browser compacted summary',
        source_text_sha256: 'cafebabe',
        source_capture: { payload_start: 2, payload_stop: 5, segments: [] },
      };
    },
  };
  const store = new api.MemoryNeuraleseStore();
  const { model } = await api.loadBrowserLocalModel(
    { kind: 'url', url: 'https://example.test/natlang.gguf' },
    { engine: { engine: fake, gpuProbe: async () => ({ usable: false, reason: 'test' }) }, gpuLayers: 0, nativeStateStore: store },
  );
  try {
    const info = await model.getNeuraleseInfo();
    assert.equal(info.native_state.architecture, 'lfm3');
    assert.equal(api.supportsNeuralese(model.turn), true);
    const runtimeOpts = model.neuraleseRuntime();
    assert.ok(runtimeOpts);
    assert.equal(runtimeOpts.dialect, 'native-state/lfm3');
    assert.equal(runtimeOpts.port.forcedText, true);
    assert.equal(typeof runtimeOpts.port.write, 'function');
    assert.equal(typeof runtimeOpts.capture, 'function');

    const writeMeta = await runtimeOpts.port.write('browser guidance text', {
      type: 'Neuralese<ProgramGuidance>',
      context: { messages: [{ role: 'user', content: 'hi' }], tools: [], prompt: [1, 2], reply: [3] },
    });
    assert.equal(writeMeta.id, written.id);
    assert.equal(writeMeta.type, 'Neuralese<ProgramGuidance>');
    assert.equal(writeMeta.producer.source_text_sha256, 'deadbeef');
    assert.equal(writeMeta.producer.source_text, 'browser guidance text');
    assert.deepEqual(writeMeta.producer.native_source_capture, { payload_start: 1, payload_stop: 4, segments: [] });
    assert.deepEqual(await store.getNativeStateWire(written.id), written.wire);
    assert.deepEqual(writeRequests[0].prompt_token_ids, [1, 2]);
    assert.deepEqual(writeRequests[0].reply_token_ids, [3]);

    const captureMeta = await runtimeOpts.capture(
      { messages: [{ role: 'user', content: 'long' }], tools: [], prompt: [10, 11], reply: [12, 13], select: 'summary' },
      { type: 'Neuralese<string>' },
    );
    assert.equal(captureMeta.id, captured.id);
    assert.equal(captureMeta.type, 'Neuralese<string>');
    assert.equal(captureMeta.producer.source_text_sha256, 'cafebabe');
    assert.equal(captureMeta.producer.source_text, 'browser compacted summary');
    assert.deepEqual(captureMeta.producer.native_source_capture, { payload_start: 2, payload_stop: 5, segments: [] });
    assert.deepEqual(await store.getNativeStateWire(captured.id), captured.wire);
    assert.deepEqual(captureRequests[0].prompt_token_ids, [10, 11]);
    assert.deepEqual(captureRequests[0].reply_token_ids, [12, 13]);
    assert.equal(captureRequests[0].select, 'summary');
    assert.deepEqual(captureRequests[0].messages, [{ role: 'user', content: 'long' }]);

    // [P0] #3a: capture() with call.write dispatches to writeTextNativeState (NOT captureNativeState)
    const writeViaCaptureMeta = await runtimeOpts.capture(
      {
        messages: [{ role: 'user', content: 'context' }],
        tools: [{ type: 'function', function: { name: 'eval', parameters: { type: 'object' } } }],
        prompt: [20, 21],
        reply: [22],
        write: 'forced text via capture',
        chat_template_kwargs: { enable_thinking: false },
      },
      { type: 'Neuralese<string>' },
    );
    assert.equal(writeViaCaptureMeta.id, written.id);
    assert.equal(writeRequests.length, 2);
    assert.equal(captureRequests.length, 1);
    assert.equal(writeRequests[1].text, 'forced text via capture');
    assert.equal(writeRequests[1].type, 'Neuralese<string>');
    assert.deepEqual(writeRequests[1].prompt_token_ids, [20, 21]);
    assert.deepEqual(writeRequests[1].reply_token_ids, [22]);
    assert.deepEqual(writeRequests[1].messages, [{ role: 'user', content: 'context' }]);
    assert.equal(writeRequests[1].tools.length, 1);
    assert.deepEqual(writeRequests[1].chat_template_kwargs, { enable_thinking: false });

    // [P0] #3b: capture() without token IDs passes messages/tools/text/reasoning/select/chat_template_kwargs cleanly
    const msgOnlyCaptureMeta = await runtimeOpts.capture(
      {
        messages: [{ role: 'user', content: 'summarize this' }],
        tools: [{ type: 'function', function: { name: 'eval', parameters: { type: 'object' } } }],
        text: 'concise summary',
        reasoning: 'internal thought',
        select: 'concise',
        chat_template_kwargs: { enable_thinking: false },
      },
      { type: 'Neuralese<string>' },
    );
    assert.equal(msgOnlyCaptureMeta.id, captured.id);
    assert.equal(captureRequests.length, 2);
    assert.equal(captureRequests[1].prompt_token_ids, undefined);
    assert.deepEqual(captureRequests[1].messages, [{ role: 'user', content: 'summarize this' }]);
    assert.equal(captureRequests[1].tools.length, 1);
    assert.equal(captureRequests[1].text, 'concise summary');
    assert.equal(captureRequests[1].reasoning, 'internal thought');
    assert.equal(captureRequests[1].select, 'concise');
    assert.deepEqual(captureRequests[1].chat_template_kwargs, { enable_thinking: false });
  } finally { await model.close(); }

  // Graceful degradation on older vendored wllama builds without writeTextNativeState / captureNativeState
  let legacyLoaded = false;
  const legacyEngine = {
    ...fake,
    isModelLoaded: () => legacyLoaded,
    async loadModelFromUrl() { legacyLoaded = true; },
    capabilities: { nativeStates: true, nativeStateStore: true },
    getModelMetadata: () => ({
      meta: {
        'natlang.identity.architecture': identity.architecture,
        'natlang.identity.checkpoint_sha256': identity.checkpoint_sha256,
        'natlang.identity.tokenizer_fingerprint': identity.tokenizer_fingerprint,
        'natlang.identity.embedding_weight_sha256': identity.embedding_weight_sha256,
      },
    }),
    getNeuraleseInfo: undefined,
    writeTextNativeState: undefined,
    captureNativeState: undefined,
  };
  const { model: legacyModel } = await api.loadBrowserLocalModel(
    { kind: 'url', url: 'https://example.test/natlang.gguf' },
    { engine: { engine: legacyEngine, gpuProbe: async () => ({ usable: false, reason: 'test' }) }, gpuLayers: 0, nativeStateStore: new api.MemoryNeuraleseStore() },
  );
  try {
    const legacyOpts = legacyModel.neuraleseRuntime();
    assert.ok(legacyOpts);
    assert.equal(legacyOpts.port, undefined);
    assert.equal(legacyOpts.capture, undefined);
    assert.equal(await legacyModel.getNeuraleseInfo(), undefined);
  } finally { await legacyModel.close(); }
});


test('page warm states include the effective engine template arguments', async () => {
  const api = await browserApi(), store = memoryWarmStore();
  const request = { messages: [{ role: 'system', content: 'Classify the ticket. '.repeat(20) }, { role: 'user', content: 'one' }],
    options: ['"a"', '"b"'], cache_messages: 1 };
  const run = async chatTemplateKwargs => {
    const log = [], engine = slotEngine(log);
    const { model } = await api.loadBrowserLocalModel({ kind: 'url', url: 'https://example.test/m.gguf', sha256: 'f'.repeat(64) },
      { engine: { engine, gpuProbe: async () => ({ usable: false, reason: 'test' }) }, gpuLayers: 0,
        warmOpenings: store, chatTemplateKwargs });
    try {
      assert.deepEqual(engine.params.default_template_kwargs, chatTemplateKwargs);
      await model.decide(request); await model.warmStatesWritten();
      return { log, restored: model.warmOpenings[0].restored };
    } finally { await model.close(); }
  };
  assert.equal((await run({ preserve_thinking: false })).restored, false);
  assert.equal((await run({ preserve_thinking: false })).restored, true);
  const changed = await run({ preserve_thinking: true });
  assert.equal(changed.restored, false); assert.equal(changed.log.some(([kind]) => kind === 'restore'), false);
  assert.equal((await run({ preserve_thinking: true })).restored, true);
  assert.equal(store.files.size, 2);
});

test('browser local model forwards response_format to wllama createChatCompletion and caches decline', async () => {
  const api = await browserApi();
  const { BrowserLocalModel } = api;
  const schemaFormat = {
    type: 'json_schema',
    json_schema: {
      name: 'extract',
      strict: true,
      schema: { type: 'object', properties: { topic: { type: 'string' } }, required: ['topic'], additionalProperties: false },
    },
  };
  // Case 1: wllama engine accepts response_format directly (matches vendored wllama oai-compat.d.ts / wllama.wasm).
  {
    const seen = [];
    const fake = {
      isSupportWebGPU: () => false,
      isModelLoaded: () => true,
      async loadModelFromHF() {}, async loadModelFromUrl() {}, async loadModel() {}, async exit() {},
      async createChatCompletion(request) {
        seen.push(structuredClone(request));
        return { choices: [{ finish_reason: 'stop', message: { content: '{"topic":"billing"}' } }], usage: { completion_tokens: 4 } };
      },
    };
    const model = new BrowserLocalModel({ engine: fake });
    try {
      const turn = await model.turn({
        messages: [{ role: 'user', content: 'Extract topic.' }],
        tools: [],
        response_format: schemaFormat,
        seed: null,
        max_tokens: 64,
      });
      assert.equal(turn.text, '{"topic":"billing"}');
      assert.equal(seen.length, 1);
      assert.deepEqual(seen[0].response_format, schemaFormat);
    } finally { await model.close(); }
  }
  // Case 2: custom/legacy engine rejects response_format -> retries once without it and caches the decline.
  {
    const seen = [];
    const fake = {
      isSupportWebGPU: () => false,
      isModelLoaded: () => true,
      async loadModelFromHF() {}, async loadModelFromUrl() {}, async loadModel() {}, async exit() {},
      async createChatCompletion(request) {
        seen.push(structuredClone(request));
        if (request.response_format) throw new Error('response_format type json_schema is unsupported');
        return { choices: [{ finish_reason: 'stop', message: { content: '{"topic":"ok"}' } }], usage: { completion_tokens: 3 } };
      },
    };
    const model = new BrowserLocalModel({ engine: fake });
    try {
      const turn1 = await model.turn({
        messages: [{ role: 'user', content: 'First.' }],
        tools: [],
        response_format: schemaFormat,
        seed: null,
        max_tokens: 64,
      });
      assert.equal(turn1.text, '{"topic":"ok"}');
      assert.equal(seen.length, 2);
      assert.ok(seen[0].response_format);
      assert.equal('response_format' in seen[1], false);
      const turn2 = await model.turn({
        messages: [{ role: 'user', content: 'Second.' }],
        tools: [],
        response_format: schemaFormat,
        seed: null,
        max_tokens: 64,
      });
      assert.equal(turn2.text, '{"topic":"ok"}');
      assert.equal(seen.length, 3, 'subsequent turn skips response_format without paying another failure');
      assert.equal('response_format' in seen[2], false);
    } finally { await model.close(); }
  }
});
