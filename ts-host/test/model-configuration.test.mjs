import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { executorIdentityForChoice, loadModelConfiguration, namedModelEnvironment, resolveModelChoice } from '../dist/model/config.js';
import { createManagedModelSession, createResolvedModelSession, profileEnvironment } from '../dist/model/local-server.js';
import { configuredContextTokens, planServerSlots } from '../dist/llama/slots.js';

const quiet = { write: () => true };

test('an environment-selected GGUF is resolved before stock defaults and compatibility identity', () => {
  const profile = { local: { stock: 'lfm3-1.7b-q4_k_m' }, request: { temperature: 0.3, chat_template_kwargs: { enable_thinking: false } } };
  const environment = { NATLANG_MODEL_PATH: './custom.gguf', NATLANG_TEMPLATE: './custom.jinja',
    NATLANG_LLAMA_SERVER: './custom-server', NATLANG_MODEL_CONTEXT_TOKENS: '512' };
  const choice = resolveModelChoice(profile, environment);
  assert.equal(choice.release, undefined); assert.equal(choice.model, 'local-gguf'); assert.equal(choice.decisionReply, 'auto');
  assert.deepEqual(choice.local, { modelPath: resolve('custom.gguf'), template: resolve('custom.jinja'),
    server: resolve('custom-server'), contextTokens: 512 });
  assert.deepEqual(choice.request, profile.request, 'explicit request values remain, without inherited stock switches');
  const identity = executorIdentityForChoice(choice);
  assert.equal(identity.id, 'managed-local:local-gguf');
  assert.deepEqual(identity.configuration.local, choice.local);
  assert.equal(identity.configuration.release, undefined);
  assert.equal(resolveModelChoice({}, environment).request, undefined, 'stock temperature and kwargs do not leak');
  assert.equal(profile.local.stock, 'lfm3-1.7b-q4_k_m', 'resolution does not mutate the input');
  const bare = resolveModelChoice({});
  assert.ok(bare.release); assert.equal(bare.decisionReply, 'result-object');
  assert.deepEqual(bare.request, { temperature: 0, chat_template_kwargs: { preserve_thinking: true } });
  const endpoint = { endpoint: 'http://example.test', model: 'remote' };
  assert.deepEqual(resolveModelChoice(endpoint, environment), resolveModelChoice(endpoint), 'local settings do not rewrite an external model');
});

test('a replacement model file loses the previous file template and alias, while explicit settings remain', () => {
  const profile = { local: { modelPath: './first.gguf', template: './first.jinja', modelId: 'first', contextTokens: 512 } };
  const same = resolveModelChoice(profile, { NATLANG_MODEL_PATH: resolve('first.gguf') });
  assert.equal(same.model, 'first'); assert.equal(same.local.template, resolve('first.jinja'));
  const replaced = resolveModelChoice(profile, { NATLANG_MODEL_PATH: './second.gguf' });
  assert.equal(replaced.model, 'local-gguf'); assert.equal(replaced.local.template, undefined);
  assert.equal(replaced.local.contextTokens, 512, 'the explicitly configured capacity remains an explicit limit');
  const template = resolveModelChoice(profile, { NATLANG_MODEL_PATH: './second.gguf', NATLANG_TEMPLATE: './second.jinja' });
  assert.equal(template.local.template, resolve('second.jinja'));
  assert.equal(resolveModelChoice({}, { NATLANG_TEMPLATE: './stock-override.jinja' }).local.template, resolve('stock-override.jinja'));
  assert.equal(resolveModelChoice({}, { NATLANG_LLAMA_SERVER: 'llama-server' }).local.server, 'llama-server', 'PATH commands remain commands');
});

test('loaded configuration returns the same effective profile used by resolution and identity', () => {
  const root = mkdtempSync(join(tmpdir(), 'natlang-effective-config-'));
  try {
    writeFileSync(join(root, 'config.json'), JSON.stringify({ defaultProfile: 'chosen', profiles: {
      chosen: { local: { stock: 'lfm3-1.7b-q4_k_m' }, request: { temperature: 0.2 } }
    } }));
    const environment = { NATLANG_CONFIG_HOME: root, NATLANG_MODEL_PATH: join(root, 'custom.gguf'),
      NATLANG_MODEL_CONTEXT_TOKENS: '768', NATLANG_DECISION_REPLY: 'value' };
    const loaded = loadModelConfiguration(undefined, {}, environment);
    assert.equal(loaded.name, 'chosen'); assert.equal(loaded.profile.local.modelPath, environment.NATLANG_MODEL_PATH);
    assert.equal(loaded.profile.local.stock, undefined); assert.equal(loaded.profile.local.contextTokens, 768);
    assert.equal(loaded.profile.decisionReply, 'value');
    assert.deepEqual(loaded.choice, resolveModelChoice(loaded.profile));
    assert.deepEqual(profileEnvironment(loaded.choice, environment), environment);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('pre-resolved sessions reject late overrides before startup instead of reusing merged stock defaults', async () => {
  const stock = resolveModelChoice({});
  for (const [key, value] of Object.entries({ NATLANG_MODEL_PATH: './custom.gguf', NATLANG_TEMPLATE: './custom.jinja',
    NATLANG_LLAMA_SERVER: './custom-server', NATLANG_MODEL_CONTEXT_TOKENS: '512', NATLANG_DECISION_REPLY: 'value' })) {
    assert.throws(() => createResolvedModelSession(stock, { [key]: value }, quiet),
      error => error.message.includes(`model-configuration-changed: ${key}`) && error.message.includes('resolveModelChoice(profile, environment)'));
  }
  const environment = { NATLANG_MODEL_PATH: './custom.gguf', NATLANG_TEMPLATE: './custom.jinja',
    NATLANG_LLAMA_SERVER: './custom-server', NATLANG_MODEL_CONTEXT_TOKENS: '512', NATLANG_DECISION_REPLY: 'value' };
  const selected = resolveModelChoice({}, environment);
  const materialized = profileEnvironment(selected, {});
  assert.equal(materialized.NATLANG_MODEL_PATH, resolve('custom.gguf'));
  assert.equal(materialized.NATLANG_TEMPLATE, resolve('custom.jinja'));
  assert.equal(materialized.NATLANG_MODEL_CONTEXT_TOKENS, '512');
  const session = createResolvedModelSession(selected, environment, quiet);
  try { assert.equal(session.status().model, 'local-gguf'); assert.equal(session.status().release, undefined); }
  finally { await session.close(); }
});

test('custom capacity is validated identically in profile and environment and falls back cleanly when omitted', async () => {
  for (const value of [0, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => resolveModelChoice({ local: { contextTokens: value } }), /local.contextTokens must be an integer >= 1/);
    assert.throws(() => configuredContextTokens(undefined, { NATLANG_MODEL_CONTEXT_TOKENS: String(value) }), /NATLANG_MODEL_CONTEXT_TOKENS must be an integer >= 1/);
  }
  assert.equal(resolveModelChoice({ local: { contextTokens: 1 } }).local.contextTokens, 1);
  assert.equal(planServerSlots({ local: { parallel: 1, contextTokens: 8192 }, modelBytes: 1, defaultContextTokens: 4096,
    environment: { NATLANG_MODEL_CONTEXT_TOKENS: '512' } }).contextPerSlot, 512);
  const root = mkdtempSync(join(tmpdir(), 'natlang-custom-capacity-'));
  const modelPath = join(root, 'custom.gguf'); writeFileSync(modelPath, 'fixture');
  const environment = { PATH: '', NATLANG_MODEL_PATH: modelPath, NATLANG_RUNTIME_HOME: join(root, 'runtime'),
    NATLANG_CACHE_HOME: join(root, 'cache'), NATLANG_STATE_HOME: join(root, 'state') };
  let installs = 0;
  const session = createManagedModelSession({}, environment, quiet, { ensureRuntime: async () => { installs++; return null; } });
  try {
    // Omitting NATLANG_MODEL_CONTEXT_TOKENS falls back cleanly to the catalog default instead of hard-failing.
    await assert.rejects(session.prepare(), /no llama-server found/);
    assert.equal(installs, 1);
    assert.equal(session.decisionOpening, 'legacy', 'custom local GGUF defaults to legacy decision opening');
  } finally { await session.close(); rmSync(root, { recursive: true, force: true }); }
});

test('named model roles retain deployment paths but clear every initial actor model selector', () => {
  const environment = { NATLANG_PROFILE: 'actor', NATLANG_PROVIDER: 'provider', NATLANG_SERVER: 'http://actor',
    NATLANG_MODEL: 'actor', NATLANG_CONCURRENCY: '8', NATLANG_MODEL_PATH: '/actor.gguf', NATLANG_TEMPLATE: '/actor.jinja',
    NATLANG_MODEL_CONTEXT_TOKENS: '2048', NATLANG_DECISION_REPLY: 'result-object', NATLANG_LLAMA_SERVER: '/shared-server',
    NATLANG_CONFIG_HOME: '/configuration', NATLANG_CACHE_HOME: '/cache' };
  assert.deepEqual(namedModelEnvironment(environment), { NATLANG_LLAMA_SERVER: '/shared-server',
    NATLANG_CONFIG_HOME: '/configuration', NATLANG_CACHE_HOME: '/cache' });
  assert.equal(environment.NATLANG_MODEL, 'actor');
});

test('managed template arguments use the dedicated request setting', () => {
  for (const arg of ['--chat-template-kwargs', '--chat-template-kwargs={"other":true}'])
    assert.throws(() => resolveModelChoice({ local: { args: [arg] } }), /local.args cannot override managed flag/);
});

test('adaptation preflight checks the actual managed profile rather than ambient defaults', async (t) => {
  if (process.platform === 'win32') return t.skip('POSIX version probe');
  const { checkAdaptationModel } = await import('../dist/cli/adaptation.js');
  const root = mkdtempSync(join(tmpdir(), 'natlang-preflight-'));
  try {
    const server = join(root, 'llama-server'), modelPath = join(root, 'resident.gguf');
    writeFileSync(server, '#!/bin/sh\necho "version: 1.0.0 (build 12000, commit abcdef0)"\n', { mode: 0o755 });
    writeFileSync(modelPath, 'fixture');
    const selected = resolveModelChoice({ local: { server, modelPath, contextTokens: 512 } }, {});
    checkAdaptationModel(selected, {});
    rmSync(modelPath);
    assert.throws(() => checkAdaptationModel(selected, {}), /resident\.gguf is unavailable/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
