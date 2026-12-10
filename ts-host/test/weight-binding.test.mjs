import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as host from '../dist/index.js';
import { activeNativeAdapters } from '../dist/native/model-recording.js';
import { currentFrame } from '../dist/runtime/context.js';
import { scriptedModel } from './support/natlang.mjs';

const base = { architecture: 'lfm2', checkpoint_sha256: 'c'.repeat(64), tokenizer_fingerprint: 't', embedding_weight_sha256: 'e'.repeat(64) };
const named = body => `---\nargs: { value: string }\nreturns: string\n---\n${body}\n`;
function compile(files) {
  const app = host.compileVirtualProject({ files }, host, { target: 'node' });
  assert.equal(app.ok, true, host.formatDiagnostics(app.diagnostics));
  return app;
}
const files = {
  'outer.nl': named('Pass value to inner.'),
  'outer/inner.nl': named('Return value in uppercase.'),
  'main.ts': "import outer from './outer.nl'; export default outer;",
};
/** A release giving the program root, the `outer` folder and both lambdas their own artifact. */
function release(program, { scales = {}, requires = {}, reductions = [], memberships = true } = {}) {
  const { tree, bindings } = host.compileScopeTree(program);
  const artifacts = tree.map(node => ({ node: node.id, artifact: 'nnt1:' + node.id, rank: node.level === 'lambda' ? 2 : 8,
    parameterization: 'native-subspace', requires: requires[node.id] ?? [] }));
  const outer = bindings.find(binding => binding.component.endsWith('outer.nl::instructions'));
  return host.sealManifest({ schema: 'natlang.adapters/v1', program: { id: program.id, buildHash: program.buildHash }, base, tree, bindings, artifacts,
    families: [{ family: 'classify', version: 'v1', artifact: 'nnt1:family-classify', amplitudeHex: '0x1.0000000000000p+0' }],
    memberships: memberships ? [{ binding: outer.id, family: 'classify', version: 'v1', gate: 0.5 }] : [],
    softStates: [], scales, validatedReductions: reductions, fallback: 'base', receipts: {} });
}
/** Runs the program, recording the adapters each model request carried, per instruction. */
async function run(app, weights, options = {}) {
  const seen = [];
  const model = scriptedModel(opening => opening.includes('Pass value') ? 'return await inner(value)' : 'return value.toUpperCase()');
  const driver = async (request, ...rest) => {
    const text = String(request.messages[1].content);
    seen.push({ who: text.includes('Pass value') ? 'outer' : 'inner', adapters: activeNativeAdapters().map(item => item.id) });
    return model.driver(request, ...rest);
  };
  const traces = [];
  const runtime = host.createNatlangRuntime({ program: app.manifest.adaptation, model: driver, weights, trace: trace => traces.push(trace), ...options });
  const value = await runtime.run(() => app.require('main.ts').default('hi'));
  return { value, seen, traces };
}

test('the scope tree follows source folders and every definition keeps its own binding', () => {
  const app = compile(files);
  const { tree, bindings } = host.compileScopeTree(app.manifest.adaptation);
  const ancestry = name => bindings.find(binding => binding.component.endsWith(name + '::instructions')).ancestry;
  assert.deepEqual(ancestry('outer.nl'), ['tree:', 'lambda:' + bindings.find(b => b.component.endsWith('outer.nl::instructions')).component]);
  assert.deepEqual(ancestry('outer/inner.nl').slice(0, 2), ['tree:', 'folder:outer']);
  assert.equal(tree.filter(node => node.parent === null).length, 1);
  const trees = host.compileScopeTree(app.manifest.adaptation, { treeRoots: ['outer'] });
  assert.equal(trees.tree.find(node => node.path === 'outer').level, 'tree');
  assert.throws(() => host.compileScopeTree(app.manifest.adaptation, { treeRoots: ['missing'] }), /contains no bound definition/);
});

test('a call runs its own lexical stack; the caller\'s adapters are replaced, not inherited', async () => {
  const app = compile(files);
  const manifest = release(app.manifest.adaptation);
  const binding = new host.WeightBinding(manifest, { executor: base, program: app.manifest.adaptation });
  const { value, seen, traces } = await run(app, [binding]);
  assert.equal(value, 'HI');
  const outer = seen.find(item => item.who === 'outer').adapters, inner = seen.find(item => item.who === 'inner').adapters;
  const lambda = id => manifest.tree.find(node => node.level === 'lambda' && node.path === id).id;
  assert.deepEqual(outer, ['nnt1:family-classify', 'nnt1:tree:', 'nnt1:' + lambda('outer.nl')]);
  assert.deepEqual(inner, ['nnt1:tree:', 'nnt1:folder:outer', 'nnt1:' + lambda('outer/inner.nl')]);
  const recorded = traces.map(trace => trace.adaptation.weights);
  assert.ok(recorded.every(item => item.release === manifest.digest && item.status === 'ready'));
  assert.equal(new Set(recorded.map(item => item.identity)).size, 2);
  // Outside any natlang call nothing lexical is active.
  assert.deepEqual(activeNativeAdapters(), []);
});

test('scale zero removes a node; unavailable artifacts drop their dependents and fall back coherently', async () => {
  const app = compile(files), program = app.manifest.adaptation;
  const plain = release(program);
  const innerLambda = plain.tree.find(node => node.path === 'outer/inner.nl').id;
  const manifest = release(program, { scales: { 'folder:outer': 0 }, requires: { [innerLambda]: ['nnt1:tree:'] } });
  const resolve = (options, m = manifest) => new host.WeightBinding(m, { executor: base, ...options })
    .resolve('ignored', plain.bindings.find(b => b.ancestry.at(-1) === innerLambda).component, null);
  assert.deepEqual(resolve({}).effective.map(item => item.node), ['tree:', innerLambda]);
  // The root is missing: the inner lambda required it, so both go and the unvalidated empty reduction runs the base.
  const missing = resolve({ available: new Set(['nnt1:' + innerLambda]) });
  assert.equal(missing.status, 'degraded');
  assert.deepEqual(missing.effective, []);
  assert.deepEqual(missing.skipped.map(item => item.reason), ['not loaded by the serving backend', 'requires a dropped parent version']);
  // A validated reduction runs instead of the base.
  const reduced = release(program, { reductions: [['nnt1:folder:outer', 'nnt1:' + innerLambda]] });
  const partial = resolve({ available: new Set(['nnt1:' + innerLambda, 'nnt1:folder:outer']) }, reduced);
  assert.equal(partial.status, 'degraded');
  assert.deepEqual(partial.effective.map(item => item.node), ['folder:outer', innerLambda]);
  assert.throws(() => resolve({ available: new Set(), strict: true }), /weights-unavailable/);
});

test('another base or a changed definition never runs as tuned execution', async () => {
  const app = compile(files), program = app.manifest.adaptation;
  const manifest = release(program);
  const other = new host.WeightBinding(manifest, { executor: { ...base, checkpoint_sha256: 'd'.repeat(64) } });
  assert.equal(other.status, 'degraded');
  assert.ok(other.manifest.bindings.every(entry => other.resolve(entry.definitionId ?? '', entry.component, null).effective.length === 0));
  assert.throws(() => new host.WeightBinding(manifest, { executor: { ...base, checkpoint_sha256: 'd'.repeat(64) }, strict: true }), /weights-incompatible/);
  const edited = compile({ ...files, 'outer/inner.nl': named('Return value in lowercase.') });
  const stale = new host.WeightBinding(manifest, { executor: base, program: edited.manifest.adaptation });
  assert.equal(stale.status, 'stale');
  const { seen } = await run(edited, [stale]);
  assert.deepEqual(seen.find(item => item.who === 'inner').adapters, []);
  assert.ok(seen.find(item => item.who === 'outer').adapters.length > 0, 'unchanged definitions keep their stack');
});

test('tasks pin the release active at creation; manifests are tamper-evident', async () => {
  const app = compile(files), program = app.manifest.adaptation;
  const first = new host.WeightBinding(release(program), { executor: base });
  const second = new host.WeightBinding(release(program, { memberships: false }), { executor: base });
  let current = [first];
  const runtime = host.createNatlangRuntime({ program, weights: () => current,
    model: scriptedModel(opening => opening.includes('Pass value') ? 'return await inner(value)' : 'return value.toUpperCase()').driver });
  const pending = runtime.run(async () => { await new Promise(resolve => setTimeout(resolve, 5)); return activeTaskRelease(); });
  current = [second];
  assert.equal(await pending, first.release, 'a task created before activation keeps its release');
  assert.equal(await runtime.run(() => activeTaskRelease()), second.release);
  const tampered = JSON.parse(JSON.stringify(first.manifest)); tampered.artifacts[0].rank = 99;
  assert.throws(() => host.validateManifest(tampered), /digest does not match/);
});
function activeTaskRelease() { return currentFrame().task.weights[0].release; }

test('release store: immutable releases, compare-before-activate, rollback', () => {
  const root = mkdtempSync(join(tmpdir(), 'natlang-weights-'));
  try {
    const app = compile(files), program = app.manifest.adaptation;
    const a = release(program), b = release(program, { memberships: false });
    host.storeRelease(root, a); host.storeRelease(root, b); host.storeRelease(root, a);
    const receipts = { backend: { kind: 'native', loaded: a.artifacts.map(item => item.artifact), identity: base },
      readiness: { definition: 'outer', ok: true, effectiveIdentity: 'x', ms: 1 } };
    assert.equal(host.tuneStatus(root).status, 'untuned');
    host.activateRelease(root, a.digest, receipts, null);
    assert.throws(() => host.activateRelease(root, b.digest, receipts, null), /active release changed/);
    host.activateRelease(root, b.digest, receipts, a.digest);
    assert.equal(host.currentManifest(root).digest, b.digest);
    const weights = host.activeWeights(root, { executor: base });
    assert.equal(weights()[0].release, b.digest);
    host.rollbackRelease(root);
    assert.equal(weights()[0].release, a.digest);
    assert.equal(host.tuneStatus(root, { executor: base, program }).status, 'ready');
    assert.throws(() => host.activateRelease(root, a.digest, { ...receipts, readiness: { ...receipts.readiness, ok: false } }, a.digest), /readiness probe/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('soft instruction states replace exactly their trained text, need native-state import, and leave another text as text', async () => {
  const { hexDigest } = await import('../dist/native/hash.js');
  const app = compile(files), program = app.manifest.adaptation;
  const plain = release(program);
  const inner = plain.bindings.find(binding => binding.component.endsWith('outer/inner.nl::instructions'));
  const state = 'nzs1_' + 'a'.repeat(52);
  const withSoft = text => host.sealManifest({ ...Object.fromEntries(Object.entries(plain).filter(([key]) => key !== 'digest')),
    softStates: [{ binding: inner.id, kind: 'instructions', target: null, state, textSha256: hexDigest(text), tokens: 7 }] });
  const manifest = withSoft('Return value in uppercase.'); // the body as the opening message shows it, as collection records it
  // Without native-state import the soft binding is not served as tuned.
  const noImport = new host.WeightBinding(manifest, { executor: base });
  assert.equal(noImport.resolve('', inner.component, null).status, 'degraded');
  assert.throws(() => new host.WeightBinding(manifest, { executor: base, strict: true }).resolve('', inner.component, null), /weights-unavailable/);
  const prompts = [];
  const runWith = async (binding, project = app) => {
    const model = scriptedModel(opening => opening.includes('Pass value') ? 'return await inner(value)' : 'return value.toUpperCase()');
    const traces = [];
    const runtime = host.createNatlangRuntime({ program: project.manifest.adaptation, weights: [binding], trace: trace => traces.push(trace),
      // A transport that carries content parts (native state); it records what each prompt carried.
      model: Object.assign(async (request, ...rest) => {
        const content = request.messages[1].content;
        prompts.push(typeof content === 'string' ? content : JSON.stringify(content));
        return model.driver({ ...request, messages: request.messages.map(message => Array.isArray(message.content)
          ? { ...message, content: message.content.map(part => part.type === 'text' ? part.text : `[${part.id}]`).join('') } : message) }, ...rest);
      }, { neuralese: true }) });
    await runtime.run(() => project.require('main.ts').default('hi'));
    return traces;
  };
  // The stand-in model answers whatever it sees; the point is what the prompt carried.
  const soft = new host.WeightBinding(manifest, { executor: base, nativeState: true });
  prompts.length = 0;
  // The inner call asks for its state in place of the text (resolving the artifact needs a native store; with none
  // the call stops rather than running on text it was not trained with).
  await assert.rejects(runWith(soft), new RegExp(`${state} is unavailable`));
  assert.ok(!prompts.some(prompt => prompt.includes('Return value in uppercase.')), 'the trained text was never sent');
  // Another text than the state was primed from (an interpolating lambda's other rendering, or a drifted release):
  // that text is sent as text under the same stack, as training kept such rows.
  const drifted = new host.WeightBinding(withSoft('Return value in lowercase.'), { executor: base, nativeState: true });
  prompts.length = 0;
  const traces = await runWith(drifted);
  assert.ok(prompts.some(prompt => prompt.includes('Return value in uppercase.')));
  const innerTrace = traces.find(trace => trace.adaptation?.weights?.binding === inner.id);
  assert.notEqual(innerTrace.adaptation.weights.status, 'degraded');
});

test('binding:program soft state loads via loadProgramWeights (not prompt-states) and replaces matching node.body with sentinel', async () => {
  const { writeFileSync } = await import('node:fs');
  const { hexDigest } = await import('../dist/native/hash.js');
  const { loadPromptStates } = await import('../dist/model/prompt-states.js');
  const { NodeNativeRuntime } = await import('../dist/node-runtime.js');
  const { NativeToolAgent } = await import('../dist/native/agent.js');
  const { lambda } = await import('./support/natlang.mjs');

  const instructions = 'Route each incoming support ticket to billing or technical support.';
  const stateId = 'nzs1_' + 'p'.repeat(52);
  const buildDir = mkdtempSync(join(tmpdir(), 'natlang-program-weights-'));
  try {
    writeFileSync(join(buildDir, 'result.json'), JSON.stringify({
      schema: 'natlang.tune.build-result/1',
      artifacts: [],
      memberships: [],
      families: [],
      softStates: [{
        binding: 'program',
        kind: 'instructions',
        target: null,
        state: stateId,
        textSha256: hexDigest(instructions),
        tokens: 12,
      }],
      softStateFiles: { [stateId]: `states/${stateId}.nzs` },
      receipt: { base_native_identity: base },
    }));

    // prompt-states.ts stays strictly for prompt:* system pieces and refuses program-only builds.
    await assert.rejects(
      loadPromptStates(buildDir, new host.MemoryNeuraleseStore()),
      /system-prompt-states-empty/,
    );

    // loadProgramWeights loads binding:'program' cleanly via WeightBinding without throwing.
    const binding = await host.loadProgramWeights(buildDir, { executor: base, nativeState: true });
    assert.equal(binding.isProgramWide, true);
    const resolved = binding.resolve('native:route', undefined, null);
    assert.equal(resolved.status, 'ready');
    assert.equal(resolved.binding, 'program');
    assert.deepEqual(resolved.soft?.instructions, { state: stateId, textSha256: hexDigest(instructions) });

    // Running a standalone root call through NodeNativeRuntime (collector's path) replaces matching node.body with
    // the native state sentinel (never sending the raw instruction text).
    const seenRequests = [];
    const driver = Object.assign(async (request) => {
      seenRequests.push(request);
      return { calls: [['return_result', { status: 'success', value: 'billing' }]] };
    }, { neuralese: true });
    const store = {
      async pin() {},
      async getNativeState(id) {
        return { id, metadata: { schema: 'neuralese.native-state/1', text: instructions, ...base } };
      },
    };
    const agent = new NativeToolAgent(driver, {
      maxTurns: 2,
      neuralese: { store, nativeStateConsumer: { ...base, consumption_modes: ['in-context-text', 'exact'] } },
    });
    const runtime = new NodeNativeRuntime({
      agent: session => agent.run(session),
      weights: [binding],
      calls: false,
      specialization: 'off',
    });
    const node = lambda({ type: '() => string', instructions });
    const res = await runtime.run(node);
    assert.equal(res.outcome.kind, 'done');
    assert.equal(res.value, 'billing');
    assert.equal(seenRequests.length, 1);
    const opening = seenRequests[0].messages[1].content;
    assert.ok(Array.isArray(opening), 'opening message should carry content parts with native_state');
    assert.ok(opening.some(part => part.type === 'native_state' && part.id === stateId),
      'matching instructions must be replaced by the program soft-state sentinel');
    assert.ok(!JSON.stringify(opening).includes(instructions), 'raw instruction text must not be sent');

    // Non-matching instruction text stays text without throwing.
    const seenOther = [];
    const otherDriver = Object.assign(async (request) => {
      seenOther.push(request);
      return { calls: [['return_result', { status: 'success', value: 'ok' }]] };
    }, { neuralese: true });
    const otherAgent = new NativeToolAgent(otherDriver, {
      maxTurns: 2,
      neuralese: { store, nativeStateConsumer: { ...base, consumption_modes: ['in-context-text', 'exact'] } },
    });
    const otherRuntime = new NodeNativeRuntime({
      agent: session => otherAgent.run(session),
      weights: [binding],
      calls: false,
      specialization: 'off',
    });
    const otherNode = lambda({ type: '() => string', instructions: 'Different program instructions.' });
    await otherRuntime.run(otherNode);
    assert.ok(String(seenOther[0].messages[1].content).includes('Different program instructions.'));
  } finally {
    rmSync(buildDir, { recursive: true, force: true });
  }
});

test('loadProgramWeights hydrates optimized soft-state parent and optimizer artifact closure in dependency order', async () => {
  const { mkdirSync, writeFileSync } = await import('node:fs');
  const { hexDigest } = await import('../dist/native/hash.js');
  const { encodeNativeState, encodeNativeTensorArtifact, nativeStateContentId, nativeTensorArtifactContentId } =
    await import('../dist/native/neuralese-store.js');
  const { nativeStateFixture } = await import('./fixtures/native-state.mjs');
  const buildDir = mkdtempSync(join(tmpdir(), 'natlang-prog-weights-closure-'));
  try {
    mkdirSync(join(buildDir, 'states'), { recursive: true });
    mkdirSync(join(buildDir, 'artifacts'), { recursive: true });

    const parent = nativeStateFixture('lfm2');
    const parentId = nativeStateContentId(parent.metadata, parent.tensors);
    writeFileSync(join(buildDir, 'states', `${parentId}.nzs`), encodeNativeState(parent));

    const identity = {
      checkpoint_sha256: parent.metadata.checkpoint_sha256,
      architecture: parent.metadata.architecture,
      tokenizer_fingerprint: parent.metadata.tokenizer_fingerprint,
      embedding_weight_sha256: parent.metadata.embedding_weight_sha256,
    };
    const layerTensor = parent.tensors['layers.0.raw_k'];
    const tensorDesc = [{ name: 'layers.0.raw_k', dtype: layerTensor.dtype, shape: layerTensor.shape }];
    const gradMeta = {
      schema: 'natlang.neuralese-native-tensor-artifact/1',
      kind: 'state-gradient',
      source_artifact_id: parentId,
      native_identity: identity,
      tensors: tensorDesc,
      provenance: { objective: 'test-nll', derivative_program_id: null },
    };
    const gradTensors = { 'layers.0.raw_k': { dtype: layerTensor.dtype, shape: layerTensor.shape, data: new Uint8Array(layerTensor.data) } };
    const gradId = nativeTensorArtifactContentId(gradMeta, gradTensors);
    writeFileSync(join(buildDir, 'artifacts', `${gradId}.nnt`), encodeNativeTensorArtifact({ metadata: gradMeta, tensors: gradTensors }));

    const optimizer = {
      name: 'adam', learning_rate_hex: '0x1.0000000000000p-3', weight_decay_hex: '0x0.0p+0',
      beta1_hex: '0x1.999999999999ap-1', beta2_hex: '0x1.fae147ae147aep-1',
      eps_hex: '0x1.5798ee2308c3ap-27', momentum_hex: '0x0.0p+0',
    };
    const arithmetic = {
      schema: 'natlang.native-state-optimizer-torch-cpu/1', cpu_capability: 'DEFAULT',
      float32_subnormal_hex: '0x1.0000000000000p-149', implementation_sha256: '4'.repeat(64),
      libc_version: 'glibc/test', machine: 'test', python_version: '3.12.3',
      torch_build_sha256: '5'.repeat(64), torch_git_version: 'test', torch_version: '2.11.0',
    };
    const updateMeta = {
      schema: 'natlang.neuralese-native-tensor-artifact/1',
      kind: 'parameter-update',
      source_artifact_id: gradId,
      native_identity: identity,
      tensors: tensorDesc,
      provenance: {
        schema: 'natlang.native-state-derivation/1',
        parent_state_id: parentId,
        optimizer,
        step: 1,
        optimizer_state_parent_id: null,
        derivative_program_id: null,
        arithmetic,
      },
    };
    const updateId = nativeTensorArtifactContentId(updateMeta, gradTensors);
    writeFileSync(join(buildDir, 'artifacts', `${updateId}.nnt`), encodeNativeTensorArtifact({ metadata: updateMeta, tensors: gradTensors }));

    const derivation = {
      schema: 'natlang.native-state-derivation/1',
      kind: 'optimizer',
      origin_state_ids: [parentId],
      parent_state_id: parentId,
      gradient_id: gradId,
      update_artifact_id: updateId,
      program_id: null,
      optimizer_state_parent_id: null,
      step: 1,
      optimizer,
      updated_tensor_names: ['layers.0.raw_k'],
      arithmetic,
    };
    const optimized = { metadata: { ...parent.metadata, derivation }, tensors: parent.tensors };
    const optimizedId = nativeStateContentId(optimized.metadata, optimized.tensors);
    writeFileSync(join(buildDir, 'states', `${optimizedId}.nzs`), encodeNativeState(optimized));

    writeFileSync(join(buildDir, 'result.json'), JSON.stringify({
      schema: 'natlang.tune-build/1',
      artifacts: [],
      softStates: [{
        binding: 'program',
        kind: 'instructions',
        target: null,
        state: optimizedId,
        textSha256: hexDigest(parent.metadata.text),
        tokens: 2,
      }],
      softStateFiles: { [optimizedId]: `states/${optimizedId}.nzs` },
      receipt: { base_native_identity: identity },
    }));

    const store = new host.MemoryNeuraleseStore();
    const binding = await host.loadProgramWeights(buildDir, { store, executor: identity, nativeState: true });
    assert.equal(binding.manifest.softStates[0].state, optimizedId);
    assert.equal(await store.has(parentId), true);
    assert.equal(await store.has(gradId), true);
    assert.equal(await store.has(updateId), true);
    assert.equal(await store.has(optimizedId), true);
  } finally {
    rmSync(buildDir, { recursive: true, force: true });
  }
});

test('loadProgramWeights preserves hierarchical tree+folder+lambda result.json and routes per-function stacks and soft states', async () => {
  const { writeFileSync } = await import('node:fs');
  const { hexDigest } = await import('../dist/native/hash.js');
  const buildDir = mkdtempSync(join(tmpdir(), 'natlang-hier-program-weights-'));
  const treeArt = 'nnt1_' + 'a'.repeat(52);
  const folderArt = 'nnt1_' + 'b'.repeat(52);
  const solveArt = 'nnt1_' + 'c'.repeat(52);
  const classifyArt = 'nnt1_' + 'd'.repeat(52);
  const solveState = 'nzs1_' + 'e'.repeat(52);
  const classifyState = 'nzs1_' + 'f'.repeat(52);
  const solveInstr = 'Coordinate ticket triage by calling classify.';
  const classifyInstr = 'Classify the ticket into billing or technical.';
  try {
    writeFileSync(join(buildDir, 'result.json'), JSON.stringify({
      schema: 'natlang.tune.build-result/1',
      program: { id: 'program:ticket_router', buildHash: 'ticket_router' },
      tree: [
        { id: 'tree:', level: 'tree', path: '', parent: null },
        { id: 'folder:solve', level: 'folder', path: 'solve', parent: 'tree:' },
        { id: 'lambda:solve', level: 'lambda', path: 'solve.nl', parent: 'tree:' },
        { id: 'lambda:solve/classify', level: 'lambda', path: 'solve/classify.nl', parent: 'folder:solve' },
      ],
      bindings: [
        { id: 'program', component: 'ticket_router::program', definitionId: 'tree:', contextId: null, origin: 'named', ancestry: ['tree:'], semanticHash: 'ticket_router' },
        { id: 'fn:solve', component: 'ticket_router::solve', definitionId: 'solve', contextId: null, origin: 'named', ancestry: ['tree:', 'lambda:solve'], semanticHash: 'h-solve' },
        { id: 'fn:solve/classify', component: 'ticket_router::solve/classify', definitionId: 'solve/classify', contextId: null, origin: 'named', ancestry: ['tree:', 'folder:solve', 'lambda:solve/classify'], semanticHash: 'h-classify' },
      ],
      artifacts: [
        { node: 'tree:', artifact: treeArt, rank: 8, parameterization: 'native-subspace', requires: [] },
        { node: 'folder:solve', artifact: folderArt, rank: 4, parameterization: 'native-subspace', requires: [treeArt] },
        { node: 'lambda:solve', artifact: solveArt, rank: 2, parameterization: 'native-subspace', requires: [treeArt] },
        { node: 'lambda:solve/classify', artifact: classifyArt, rank: 2, parameterization: 'native-subspace', requires: [treeArt, folderArt] },
      ],
      softStates: [
        { binding: 'fn:solve', kind: 'instructions', target: null, state: solveState, textSha256: hexDigest(solveInstr), tokens: 8 },
        { binding: 'fn:solve/classify', kind: 'instructions', target: null, state: classifyState, textSha256: hexDigest(classifyInstr), tokens: 9 },
      ],
      softStateFiles: {
        [solveState]: `states/${solveState}.nzs`,
        [classifyState]: `states/${classifyState}.nzs`,
      },
      receipt: { base_native_identity: base },
    }));

    const binding = await host.loadProgramWeights(buildDir, { executor: base, nativeState: true });
    assert.equal(binding.isProgramWide, true);
    assert.equal(binding.programId, 'program:ticket_router');

    const rootResolved = binding.resolve('solve', undefined, null);
    assert.equal(rootResolved.status, 'ready');
    assert.equal(rootResolved.binding, 'fn:solve');
    assert.deepEqual(rootResolved.effective.map(e => e.id), [treeArt, solveArt]);
    assert.deepEqual(rootResolved.soft?.instructions, { state: solveState, textSha256: hexDigest(solveInstr) });

    const childResolved = binding.resolve('solve/classify', undefined, null);
    assert.equal(childResolved.status, 'ready');
    assert.equal(childResolved.binding, 'fn:solve/classify');
    assert.deepEqual(childResolved.effective.map(e => e.id), [treeArt, folderArt, classifyArt]);
    assert.deepEqual(childResolved.soft?.instructions, { state: classifyState, textSha256: hexDigest(classifyInstr) });

    const unseenResolved = binding.resolve('nl@adhoc:1', undefined, null);
    assert.equal(unseenResolved.status, 'ready');
    assert.equal(unseenResolved.binding, 'program');
    assert.deepEqual(unseenResolved.effective.map(e => e.id), [treeArt]);
    assert.equal(unseenResolved.soft, undefined);
  } finally {
    rmSync(buildDir, { recursive: true, force: true });
  }
});

test('executeProgram invocation_ledger emits definition_id, name, and definition_source for root and child calls', async () => {
  const { executeProgram } = await import('../dist/teacher/collector.js');
  const record = {
    version: 'natlang.program/2',
    id: 'hier-ledger-fixture',
    kind: 'lambda_source',
    source: 'fixture',
    split: 'test',
    source_ids: ['hier-ledger-fixture'],
    source_groups: ['hier-ledger-fixture'],
    license: 'test',
    semantics: {
      root: 'solve.nl',
      files: {
        'solve.nl': '---\nargs:\n  text: string\nreturns: string\n---\nCall classify(text) and return its label.\n',
        'solve/classify.nl': '---\nargs:\n  text: string\nreturns: string\n---\nReturn billing for invoice tickets.\n',
      },
      inputs: { text: 'invoice overdue' },
      expected: 'billing',
      operation: 'exact',
    },
  };
  let rootStep = 0;
  const driver = async (request) => {
    const opening = String(request.messages?.[1]?.content ?? '');
    if (opening.includes('Return billing for invoice tickets.')) {
      return { calls: [['return_result', { status: 'success', value: 'billing' }]], completion_tokens: 4 };
    }
    rootStep += 1;
    if (rootStep === 1) {
      return { calls: [['eval', { code: 'const label = await classify(text); label' }]], completion_tokens: 6 };
    }
    return { calls: [['return_result', { status: 'success', value: 'billing' }]], completion_tokens: 4 };
  };
  const run = await executeProgram(record, driver, {
    runId: 'hier-run-1',
    rootSeed: 11,
    systemPrompt: 'system',
    calls: false,
  });
  assert.equal(run.outcome.accepted, true);
  const ledger = run.outcome.invocation_ledger;
  assert.ok(Array.isArray(ledger) && ledger.length === 2, `expected root + child ledger entries, got ${JSON.stringify(ledger)}`);
  const rootEntry = ledger.find(entry => entry.parent_invocation_id === null);
  const childEntry = ledger.find(entry => entry.parent_invocation_id !== null);
  assert.ok(rootEntry && childEntry);
  assert.equal(rootEntry.name, 'solve');
  assert.ok(typeof rootEntry.definition_id === 'string' && rootEntry.definition_id.length > 0);
  assert.ok(typeof rootEntry.definition_source === 'string' && rootEntry.definition_source.endsWith('solve.nl'));
  assert.equal(childEntry.name, 'classify');
  assert.ok(typeof childEntry.definition_id === 'string' && childEntry.definition_id.length > 0);
  assert.notEqual(childEntry.definition_id, rootEntry.definition_id);
  assert.ok(typeof childEntry.definition_source === 'string' && childEntry.definition_source.endsWith('solve/classify.nl'));
});
