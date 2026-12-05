// A release tuned natively with GGUF exports runs on the llama.cpp profile whose base GGUF it was exported for.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadModelConfiguration, resolveModelChoice } from '../dist/model/config.js';
import { bindTunedModel } from '../dist/configured-runtime.js';
import { sealManifest } from '../dist/adaptation/weights/manifest.js';
import { llamaServesRelease } from '../dist/tuned-serving.js';

test('only the profile GGUF every adapter was exported for serves the release on llama.cpp', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'natlang-tuned-llama-'));
  try {
    const gguf = join(directory, 'model-q8_0.gguf'), other = join(directory, 'other.gguf');
    writeFileSync(gguf, 'GGUF base'); writeFileSync(other, 'GGUF other');
    const sha = createHash('sha256').update('GGUF base').digest('hex');
    const environment = { ...process.env, NATLANG_CACHE_HOME: directory, XDG_CACHE_HOME: directory };
    delete environment.NATLANG_MODEL_PATH;
    const exported = base => ({ exports: { gguf: { file: 'x.gguf', sha256: 'a'.repeat(64), baseGgufSha256: base } } });
    const manifest = { artifacts: [exported(sha), exported(sha)], families: [{}, exported(sha)], softStates: [] };
    const choice = resolveModelChoice({ local: { modelPath: gguf, modelId: 'native-gguf-570cbbae401b-q8_0' } });
    assert.equal(await llamaServesRelease(manifest, choice, environment), true);
    assert.equal(await llamaServesRelease(manifest, resolveModelChoice({ local: { modelPath: other } }), environment), false, 'another base GGUF');
    assert.equal(await llamaServesRelease({ ...manifest, artifacts: [exported(sha), {}] }, choice, environment), false, 'an adapter without export');
    assert.equal(await llamaServesRelease(manifest, resolveModelChoice({ endpoint: 'http://127.0.0.1:9' }), environment), false, 'not llama.cpp');
    // Soft states need the fork's native-state import.
    const states = { ...manifest, softStates: [exported(sha)] };
    const missingServer = { ...environment, NATLANG_LLAMA_SERVER: join(directory, 'missing-server') };
    await assert.rejects(llamaServesRelease(states, choice, missingServer), /model-configuration-changed: NATLANG_LLAMA_SERVER/);
    const resolved = resolveModelChoice({ local: choice.local }, missingServer);
    assert.equal(await llamaServesRelease(states, resolved, missingServer), false);
    // A soft-state-only fit (every rank 0) has no adapter export; it still needs the fork, and nothing else.
    const softOnly = { artifacts: [], families: [], softStates: [{ state: 'nzs1_x' }] };
    assert.equal(await llamaServesRelease(softOnly, resolved, missingServer), false);
    assert.equal(await llamaServesRelease({ ...softOnly, softStates: [] }, choice, environment), false, 'an empty release is not tuned');
  } finally { rmSync(directory, { recursive: true, force: true }); }
});


test('an explicit custom GGUF is retained even when a tuned program has an available native base', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'natlang-explicit-gguf-'));
  try {
    const nativeDirectory = join(directory, 'native'), checkpointBytes = 'fixture native weights';
    mkdirSync(nativeDirectory);
    const sha256 = createHash('sha256').update(checkpointBytes).digest('hex');
    const checkpoint = join(nativeDirectory, `${sha256}.pt`), view = join(nativeDirectory, 'actor-view.json');
    writeFileSync(checkpoint, checkpointBytes); writeFileSync(view, '{}');
    writeFileSync(join(nativeDirectory, 'pins.json'), JSON.stringify({ [sha256]: { checkpoint, sha256,
      sourceSha256: sha256, bytes: Buffer.byteLength(checkpointBytes),
      actorView: { path: view, sha256: createHash('sha256').update('{}').digest('hex'), bytes: 2 } } }));
    const manifest = sealManifest({ schema: 'natlang.adapters/v1', program: { id: 'fixture', buildHash: 'fixture' },
      base: { architecture: 'fixture', checkpoint_sha256: sha256, tokenizer_fingerprint: 'fixture', embedding_weight_sha256: 'e'.repeat(64) },
      tree: [{ id: 'tree:', level: 'tree', path: '', parent: null }], bindings: [],
      artifacts: [{ node: 'tree:', artifact: 'nnt1:fixture', rank: 1, parameterization: 'native-subspace', requires: [] }],
      families: [], memberships: [], softStates: [], scales: {}, validatedReductions: [], fallback: 'base', receipts: {} });
    writeFileSync(join(directory, 'natlang.adapters.json'), JSON.stringify(manifest));
    const environment = { NATLANG_CONFIG_HOME: directory, NATLANG_NATIVE_MODELS: nativeDirectory, NATLANG_CACHE_HOME: join(directory, 'cache') };
    const log = { write: () => true };
    // Control: an unselected default really would bind to this already pinned base, without loading or starting it.
    const automatic = await bindTunedModel(loadModelConfiguration(undefined, {}, environment), directory, { environment, log });
    assert.equal(automatic.choice.kind, 'external'); assert.equal(automatic.choice.managedNative.sha256, sha256);
    const modelPath = join(directory, 'custom.gguf'); writeFileSync(modelPath, 'different custom model');
    const selectedEnvironment = { ...environment, NATLANG_MODEL_PATH: modelPath, NATLANG_MODEL_CONTEXT_TOKENS: '512' };
    const selected = loadModelConfiguration(undefined, {}, selectedEnvironment);
    const kept = await bindTunedModel(selected, directory, { environment: selectedEnvironment, log });
    assert.equal(kept, selected); assert.equal(kept.choice.kind, 'managed-local');
    assert.equal(kept.choice.local.modelPath, modelPath); assert.equal(kept.choice.release, undefined);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
