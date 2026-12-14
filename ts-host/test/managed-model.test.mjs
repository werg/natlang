import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createManagedModelSession, inspectLlamaServer, executorIdentityForChoice, LLAMA_RUNTIME_RELEASE } from '../dist/model/index.js';

test('executor identities redact credentials and fingerprint behavior headers', () => {
  const choice = { kind: 'external', model: 'deployment-v1', endpoint: 'https://user:password@example.test/v1?access_token=private',
    apiKeyEnv: 'PRIVATE_KEY', headers: { Authorization: 'Bearer private', 'X-Route': 'blue' },
    request: { temperature: 0.1, access_token: 'private', nested: { refreshToken: 'private' } } };
  const identity = executorIdentityForChoice(choice);
  assert.equal(identity.configuration.endpoint, 'https://example.test/v1');
  assert.equal(identity.configuration.request.temperature, 0.1);
  assert.ok(!JSON.stringify(identity).includes('private'));
  assert.ok(!JSON.stringify(identity).includes('password'));
  assert.deepEqual(executorIdentityForChoice({ ...choice, headers: { ...choice.headers, Authorization: 'Bearer rotated' } }), identity);
  assert.notEqual(executorIdentityForChoice({ ...choice, headers: { ...choice.headers, 'X-Route': 'green' } }).configuration.headersHash,
    identity.configuration.headersHash);
});

test('managed model startup can be prepared eagerly and its child is closed with the session', async () => {
  const root = mkdtempSync(join(tmpdir(), 'natlang-managed-model-'));
  const executable = join(root, 'fake-llama-server'), marker = join(root, 'events'), model = join(root, 'model.gguf');
  const template = join(root, 'template.jinja');
  writeFileSync(model, 'fixture'); writeFileSync(template, 'fixture');
  writeFileSync(executable, `#!${process.execPath}
if (process.argv.includes('--version')) { console.log('version: 0.8.0 (build 12081, commit cb03daee7)'); process.exit(0); }
if (process.argv.includes('--list-devices')) { console.log('Available devices:\\n  CUDA0: fake GPU'); process.exit(0); }
const http = require('node:http'), fs = require('node:fs');
const args = process.argv.slice(2), port = Number(args[args.indexOf('--port') + 1]);
fs.appendFileSync(${JSON.stringify(marker)}, 'started\\n');
const server = http.createServer((request, response) => {
  response.setHeader('content-type', 'application/json');
  if (request.url === '/health') response.end(JSON.stringify({ status: 'ok' }));
  else { let body = ''; request.on('data', chunk => body += chunk); request.on('end', () =>
    response.end(JSON.stringify({ choices: [{ message: { content: 'ready', tool_calls: [] } }], usage: { completion_tokens: 1 } }))); }
});
server.listen(port, '127.0.0.1');
process.on('SIGTERM', () => { fs.appendFileSync(${JSON.stringify(marker)}, 'stopped\\n'); server.close(() => process.exit(0)); });
`);
  chmodSync(executable, 0o755);
  const environment = { ...process.env, NATLANG_LLAMA_SERVER: executable, NATLANG_SHARED_SERVER: 'off',
    NATLANG_MODEL_PATH: model, NATLANG_TEMPLATE: template, NATLANG_MODEL_CONTEXT_TOKENS: '8192', NATLANG_MODEL_START_TIMEOUT_MS: '5000' };
  const session = createManagedModelSession({}, environment);
  assert.equal(existsSync(marker), false);
  const prepared = await session.prepare();
  assert.equal(prepared.running, true);
  assert.equal(readFileSync(marker, 'utf8').trim(), 'started');
  const result = await session.turn({ messages: [], tools: [], temperature: 0, seed: 1, max_tokens: 4 });
  assert.equal(result.text, 'ready');
  assert.equal(session.status().running, true);
  await session.close();
  assert.deepEqual(readFileSync(marker, 'utf8').trim().split('\n'), ['started', 'stopped']);
  await assert.rejects(session.prepare(), /model session is closed/);
});

test('configured endpoints stay externally owned', async () => {
  const session = createManagedModelSession({ endpoint: 'http://127.0.0.1:9', model: 'remote' }, process.env);
  assert.equal(session.status().source, 'external');
  assert.equal((await session.prepare()).source, 'external');
  await session.close();
});

test('a host can grant managed runtime installation at the first semantic turn', async () => {
  const root = mkdtempSync(join(tmpdir(), 'natlang-managed-consent-'));
  const executable = join(root, 'fake-llama-server'), marker = join(root, 'events'), model = join(root, 'model.gguf');
  const template = join(root, 'template.jinja');
  writeFileSync(model, 'fixture'); writeFileSync(template, 'fixture');
  writeFileSync(executable, `#!${process.execPath}
if (process.argv.includes('--version')) { console.log('version: ${LLAMA_RUNTIME_RELEASE.version} (build ${LLAMA_RUNTIME_RELEASE.build}, commit ${LLAMA_RUNTIME_RELEASE.commit})'); process.exit(0); }
if (process.argv.includes('--list-devices')) { console.log('Available devices:\\n  CUDA0: fake GPU'); process.exit(0); }
const http = require('node:http'), fs = require('node:fs');
const args = process.argv.slice(2), port = Number(args[args.indexOf('--port') + 1]);
fs.appendFileSync(${JSON.stringify(marker)}, 'started\\n');
const server = http.createServer((_request, response) => response.end(JSON.stringify({ choices: [{ message: { content: 'ready', tool_calls: [] } }] })));
server.listen(port, '127.0.0.1');
process.on('SIGTERM', () => server.close(() => process.exit(0)));
`);
  chmodSync(executable, 0o755);
  const environment = { ...process.env, PATH: '', NATLANG_RUNTIME_HOME: join(root, 'runtime'), NATLANG_SHARED_SERVER: 'off',
    NATLANG_MODEL_PATH: model, NATLANG_TEMPLATE: template, NATLANG_MODEL_CONTEXT_TOKENS: '8192', NATLANG_MODEL_START_TIMEOUT_MS: '5000' };
  let requests = 0;
  const session = createManagedModelSession({}, environment, process.stderr, { ensureRuntime: async discovery => {
    requests++; assert.equal(discovery.selected, null);
    return inspectLlamaServer(executable, 'managed', undefined, environment);
  } });
  assert.equal(requests, 0);
  await session.turn({ messages: [], tools: [], temperature: 0, seed: 1, max_tokens: 4 });
  assert.equal(requests, 1); assert.equal(existsSync(marker), true);
  await session.close();
});

test('tuned soft states load as native state spans and requests carry them as native_state parts', async () => {
  const { nativeStateSentinel } = await import('../dist/native/neuralese.js');
  const { nativeStateMessages } = await import('../dist/model/openai-compatible.js');
  const state = 'nzs1_' + 'a'.repeat(52), other = 'nzs1_' + 'b'.repeat(52);
  const messages = [{ role: 'system', content: `Rules: ${nativeStateSentinel(state)} end` }, { role: 'user', content: 'plain' }];
  assert.deepEqual(nativeStateMessages(messages, new Set([state]))[0].content,
    [{ type: 'text', text: 'Rules: ' }, { type: 'native_state', id: state }, { type: 'text', text: ' end' }]);
  assert.equal(nativeStateMessages(messages, new Set([state]))[1], messages[1], 'text without states is unchanged');
  assert.throws(() => nativeStateMessages(messages, new Set([other])), /weights-unavailable: native state/);

  const fake = (supports) => {
    const root = mkdtempSync(join(tmpdir(), 'natlang-native-state-'));
    const executable = join(root, 'fake-llama-server'), log = join(root, 'log'), model = join(root, 'model.gguf'), template = join(root, 'template.jinja');
    writeFileSync(model, 'fixture'); writeFileSync(template, 'fixture');
    writeFileSync(executable, `#!${process.execPath}
if (process.argv.includes('--version')) { console.log('version: 0.8.0 (build 12081, commit cb03daee7)'); process.exit(0); }
if (process.argv.includes('--list-devices')) { console.log('Available devices:\\n  CUDA0: fake GPU'); process.exit(0); }
if (process.argv.includes('--help')) { console.log(${JSON.stringify(supports ? '--lora-per-sequence\n--native-state FNAME' : '--lora')}); process.exit(0); }
const http = require('node:http'), fs = require('node:fs');
const args = process.argv.slice(2), port = Number(args[args.indexOf('--port') + 1]);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args }) + '\\n');
const server = http.createServer((request, response) => {
  response.setHeader('content-type', 'application/json');
  if (request.url === '/health') return response.end(JSON.stringify({ status: 'ok' }));
  let body = ''; request.on('data', chunk => body += chunk); request.on('end', () => {
    fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ body: JSON.parse(body) }) + '\\n');
    response.end(JSON.stringify({ choices: [{ message: { content: 'ok', tool_calls: [] } }], usage: { completion_tokens: 1 } })); });
});
server.listen(port, '127.0.0.1');
process.on('SIGTERM', () => server.close(() => process.exit(0)));
`);
    chmodSync(executable, 0o755);
    return { log, environment: { ...process.env, NATLANG_LLAMA_SERVER: executable, NATLANG_MODEL_PATH: model, NATLANG_TEMPLATE: template, NATLANG_MODEL_CONTEXT_TOKENS: '8192',
      NATLANG_MODEL_START_TIMEOUT_MS: '5000', NATLANG_SHARED_SERVER: 'off' } };
  };
  const fork = fake(true);
  const session = createManagedModelSession({}, fork.environment, process.stderr, { nativeStates: () => [{ id: state, path: `/release/states/${state}.nzs` }] });
  await session.turn({ messages, tools: [], temperature: 0, seed: 1, max_tokens: 4 });
  await session.close();
  const records = readFileSync(fork.log, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  const args = records.find(record => record.args).args;
  assert.equal(args[args.indexOf('--native-state') + 1], `/release/states/${state}.nzs`);
  assert.deepEqual(records.find(record => record.body).body.messages[0].content[1], { type: 'native_state', id: state });
  // A server without --native-state cannot serve soft states: the session refuses to start rather than run them as text.
  const upstream = fake(false);
  const refused = createManagedModelSession({}, upstream.environment, process.stderr, { nativeStates: () => [{ id: state, path: '/x.gguf' }] });
  await assert.rejects(refused.prepare(), /weights-unavailable: .* cannot import native state spans/);
  await refused.close();
});

test('managed sessions share one server per model: started once, kept while leased, stopped when unused', async () => {
  const { listSharedServers, stopSharedServer } = await import('../dist/model/shared-server.js');
  const root = mkdtempSync(join(tmpdir(), 'natlang-shared-model-'));
  const executable = join(root, 'fake-llama-server'), model = join(root, 'model.gguf'), template = join(root, 'template.jinja'), starts = join(root, 'starts');
  writeFileSync(model, 'fixture weights'); writeFileSync(template, 'fixture');
  writeFileSync(executable, `#!${process.execPath}
if (process.argv.includes('--version')) { console.log('version: 0.8.0 (build 12081, commit cb03daee7)'); process.exit(0); }
if (process.argv.includes('--list-devices')) { console.log('Available devices:\\n  CUDA0: fake GPU'); process.exit(0); }
if (process.argv.includes('--help')) { console.log('--lora-per-sequence --native-state'); process.exit(0); }
if (process.env.FAKE_FAIL) { console.error('cannot load the model file'); process.exit(3); }
const args = process.argv.slice(2), port = Number(args[args.indexOf('--port') + 1]);
require('node:fs').appendFileSync(${JSON.stringify(starts)}, 'started\\n');
const s = require('node:http').createServer((q, r) => { r.setHeader('content-type', 'application/json');
  if (q.url === '/health') return r.end('{"status":"ok"}');
  if (q.url === '/slots') return r.end('[{"is_processing":false}]');
  let b = ''; q.on('data', c => b += c); q.on('end', () => r.end(JSON.stringify({ choices: [{ message: { content: 'shared', tool_calls: [] } }] }))); });
s.listen(port, '127.0.0.1');
process.on('SIGTERM', () => s.close(() => process.exit(0)));
`);
  chmodSync(executable, 0o755);
  const environment = { ...process.env, NATLANG_LLAMA_SERVER: executable, NATLANG_MODEL_PATH: model, NATLANG_TEMPLATE: template, NATLANG_MODEL_CONTEXT_TOKENS: '8192',
    NATLANG_STATE_HOME: join(root, 'state'), NATLANG_CACHE_HOME: join(root, 'cache'), NATLANG_MODEL_START_TIMEOUT_MS: '5000',
    NATLANG_SHARED_SERVER_IDLE_S: '1', NATLANG_WARM_PREFIXES: 'off' };
  const quiet = { write: () => true };
  const until = async (condition, what) => {
    for (let waited = 0; waited < 15000; waited += 100) { if (condition()) return; await new Promise(resolve => setTimeout(resolve, 100)); }
    assert.fail(`timed out waiting for ${what}`);
  };
  const first = createManagedModelSession({}, environment, quiet), second = createManagedModelSession({}, environment, quiet);
  const [a, b] = await Promise.all([first.prepare(), second.prepare()]);
  assert.equal(a.endpoint, b.endpoint);
  assert.equal(a.shared, true); assert.equal(b.shared, true);
  assert.deepEqual(readFileSync(starts, 'utf8').trim().split('\n'), ['started'], 'one server for both sessions');
  assert.equal((await first.turn({ messages: [], tools: [], temperature: 0, seed: 1, max_tokens: 4 })).text, 'shared');
  const [record] = listSharedServers(environment);
  assert.equal(record.endpoint, a.endpoint);
  // The server outlives the session that started it while another holds a lease, and a later session reuses it.
  await first.close();
  await new Promise(resolve => setTimeout(resolve, 2500));
  const third = createManagedModelSession({}, environment, quiet);
  assert.equal((await third.prepare()).endpoint, a.endpoint);
  assert.equal(readFileSync(starts, 'utf8').trim().split('\n').length, 1);
  await second.close(); await third.close();
  // Unused for the idle time: the supervisor stops it and withdraws its record.
  await until(() => listSharedServers(environment).length === 0, 'the unused server to stop');
  // attach: a session uses only a running server and never starts one (a server started inside a service unit stops with it).
  const attached = { ...environment, NATLANG_SHARED_SERVER: 'attach' };
  const refused = createManagedModelSession({}, attached, quiet);
  await assert.rejects(refused.prepare(), /NATLANG_SHARED_SERVER=attach starts none/);
  await refused.close();
  assert.equal(readFileSync(starts, 'utf8').trim().split('\n').length, 1, 'attach started no server');
  const holder = createManagedModelSession({}, environment, quiet), joined = createManagedModelSession({}, attached, quiet);
  const held = await holder.prepare();
  assert.equal((await joined.prepare()).endpoint, held.endpoint);
  // The server goes away (here stopped; in practice also when the service unit of its starter ends): the sessions'
  // next turns join or start the next one instead of failing against the old endpoint.
  stopSharedServer(listSharedServers(environment).find(server => server.endpoint === held.endpoint));
  await until(() => listSharedServers(environment).length === 0, 'the stopped server to withdraw its record');
  assert.equal((await holder.turn({ messages: [], tools: [], temperature: 0, seed: 1, max_tokens: 4 })).text, 'shared');
  assert.equal((await joined.turn({ messages: [], tools: [], temperature: 0, seed: 1, max_tokens: 4 })).text, 'shared');
  const [replacement] = listSharedServers(environment);
  assert.notEqual(replacement.endpoint, held.endpoint);
  assert.equal(holder.status().endpoint, replacement.endpoint); assert.equal(joined.status().endpoint, replacement.endpoint);
  await joined.close(); await holder.close();
  await until(() => listSharedServers(environment).length === 0, 'the held server to stop');
  // Runs with the same tuned adapters share a server and agree on the adapter order; other adapters are another server.
  const adapterA = join(root, 'a.gguf'), adapterB = join(root, 'b.gguf');
  writeFileSync(adapterA, 'adapter a'); writeFileSync(adapterB, 'adapter b');
  const both = [{ id: 'b'.repeat(8), path: adapterB }, { id: 'a'.repeat(8), path: adapterA }];
  const tunedOne = createManagedModelSession({}, environment, quiet, { loraAdapters: () => both });
  const tunedTwo = createManagedModelSession({}, environment, quiet, { loraAdapters: () => [...both].reverse() });
  const tunedOther = createManagedModelSession({}, environment, quiet, { loraAdapters: () => [both[1]] });
  const [t1, t2, t3] = await Promise.all([tunedOne.prepare(), tunedTwo.prepare(), tunedOther.prepare()]);
  assert.equal(t1.endpoint, t2.endpoint); assert.notEqual(t1.endpoint, t3.endpoint);
  const tunedServer = listSharedServers(environment).find(server => server.endpoint === t1.endpoint);
  assert.deepEqual(tunedServer.adapters, ['a'.repeat(8), 'b'.repeat(8)]);
  assert.equal(tunedServer.idleSeconds, 1);
  assert.equal(readFileSync(starts, 'utf8').trim().split('\n').length, 5);
  await Promise.all([tunedOne.close(), tunedTwo.close(), tunedOther.close()]);
  await until(() => listSharedServers(environment).length === 0, 'the tuned servers to stop');
  // Server-side scoring uses its template defaults: profiles with different defaults must not share a process.
  const rendering = preserve_thinking => ({ request: { chat_template_kwargs: { preserve_thinking } } });
  const renderedOne = createManagedModelSession(rendering(false), environment, quiet);
  const renderedSame = createManagedModelSession(rendering(false), environment, quiet);
  const renderedOther = createManagedModelSession(rendering(true), environment, quiet);
  try {
    const [one, same, other] = await Promise.all([renderedOne.prepare(), renderedSame.prepare(), renderedOther.prepare()]);
    assert.equal(one.endpoint, same.endpoint); assert.notEqual(one.endpoint, other.endpoint);
  } finally { await Promise.all([renderedOne.close(), renderedSame.close(), renderedOther.close()]); }
  await until(() => listSharedServers(environment).length === 0, 'the differently rendered servers to stop');
  // Another model file is another server; a private session (NATLANG_SHARED_SERVER=off) starts its own.
  const priv = createManagedModelSession({}, { ...environment, NATLANG_SHARED_SERVER: 'off' }, quiet);
  assert.equal((await priv.prepare()).shared, undefined);
  await priv.close();
  // A start that fails reports the server's output to the session that waited for it.
  const failing = createManagedModelSession({}, { ...environment, FAKE_FAIL: '1' }, quiet);
  await assert.rejects(failing.prepare(), /exited during startup[\s\S]*cannot load the model file/);
  await failing.close();
});

test('natlang serve holds the shared server of a local profile; attach-only sessions use it and need it', async () => {
  const { spawn } = await import('node:child_process');
  const root = mkdtempSync(join(tmpdir(), 'natlang-serve-shared-'));
  const executable = join(root, 'fake-llama-server'), model = join(root, 'model.gguf'), template = join(root, 'template.jinja');
  writeFileSync(model, 'fixture weights'); writeFileSync(template, 'fixture');
  writeFileSync(executable, `#!${process.execPath}
if (process.argv.includes('--version')) { console.log('version: 0.8.0 (build 12081, commit cb03daee7)'); process.exit(0); }
if (process.argv.includes('--list-devices')) { console.log('Available devices:\\n  CUDA0: fake GPU'); process.exit(0); }
if (process.argv.includes('--help')) { console.log('--lora-per-sequence --native-state'); process.exit(0); }
const args = process.argv.slice(2), port = Number(args[args.indexOf('--port') + 1]);
const s = require('node:http').createServer((q, r) => { r.setHeader('content-type', 'application/json');
  if (q.url === '/health') return r.end('{"status":"ok"}');
  if (q.url === '/slots') return r.end('[{"is_processing":false}]');
  r.end('{}'); });
s.listen(port, '127.0.0.1');
process.on('SIGTERM', () => s.close(() => process.exit(0)));
`);
  chmodSync(executable, 0o755);
  const environment = { ...process.env, NATLANG_LLAMA_SERVER: executable, NATLANG_MODEL_PATH: model, NATLANG_TEMPLATE: template, NATLANG_MODEL_CONTEXT_TOKENS: '8192',
    NATLANG_STATE_HOME: join(root, 'state'), NATLANG_CACHE_HOME: join(root, 'cache'), NATLANG_CONFIG_HOME: join(root, 'config'),
    NATLANG_MODEL_START_TIMEOUT_MS: '5000', NATLANG_SHARED_SERVER_IDLE_S: '1', NATLANG_WARM_PREFIXES: 'off' };
  for (const name of ['NATLANG_PROFILE', 'NATLANG_SERVER', 'NATLANG_PROVIDER', 'NATLANG_MODEL', 'NATLANG_SHARED_SERVER']) delete environment[name];
  const quiet = { write: () => true }, attached = { ...environment, NATLANG_SHARED_SERVER: 'attach' };
  const serve = spawn(process.execPath, [new URL('../bin/natlang.mjs', import.meta.url).pathname, 'serve'], { env: environment, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', err = '';
  serve.stdout.on('data', chunk => out += chunk); serve.stderr.on('data', chunk => err += chunk);
  const exited = new Promise(resolve => serve.on('exit', code => resolve(code)));
  try {
    for (let waited = 0; !/serving profile/.test(out); waited += 100) {
      if (waited > 20000 || serve.exitCode !== null) assert.fail(`natlang serve did not start: ${out}${err}`);
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const endpoint = out.match(/at (http:\/\/\S+);/)[1];
    // The held server outlives its idle time with no other session, and an attach-only session uses it.
    await new Promise(resolve => setTimeout(resolve, 2500));
    const joined = createManagedModelSession({}, attached, quiet);
    assert.equal((await joined.prepare()).endpoint, endpoint);
    await joined.close();
    // A server that goes away (stopped, or its starter's service unit ended) is replaced: serve starts the next one.
    const { listSharedServers, stopSharedServer } = await import('../dist/model/shared-server.js');
    stopSharedServer(listSharedServers(environment).find(server => server.endpoint === endpoint));
    for (let waited = 0; !/natlang: serving profile/.test(err); waited += 200) {
      if (waited > 45000 || serve.exitCode !== null) assert.fail(`natlang serve did not replace the server: ${out}${err}`);
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    const next = err.match(/natlang: serving profile \S+ at (http:\/\/\S+)/)[1];
    assert.notEqual(next, endpoint);
    const rejoined = createManagedModelSession({}, attached, quiet);
    assert.equal((await rejoined.prepare()).endpoint, next);
    await rejoined.close();
  } finally { serve.kill('SIGTERM'); }
  assert.equal(await exited, 0, err);
  // Once serve has stopped and the server idles out, attach-only sessions fail and say how to start one.
  for (let waited = 0; ; waited += 200) {
    const late = createManagedModelSession({}, attached, quiet);
    try { await late.prepare(); } catch (error) { assert.match(error.message, /natlang serve --profile/); break; } finally { await late.close(); }
    if (waited > 15000) assert.fail('the served server did not stop after natlang serve ended');
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  rmSync(root, { recursive: true, force: true });
});

test('shared-server records follow NATLANG_SHARED_SERVER_STATE, so a run with its own state still finds the machine\'s servers', async () => {
  const { nodeLlamaDirectories } = await import('../dist/llama/node.js');
  assert.equal(nodeLlamaDirectories({ NATLANG_STATE_HOME: '/checkout/state' }).state, '/checkout/state');
  assert.equal(nodeLlamaDirectories({ NATLANG_STATE_HOME: '/checkout/state', NATLANG_SHARED_SERVER_STATE: '/machine/state' }).state, '/machine/state');
});

test('a profile request refines the stock model request field by field', async () => {
  const { resolveModelChoice } = await import('../dist/model/config.js');
  const choice = resolveModelChoice({ local: { stock: 'lfm3-1.7b-q4_k_m' },
    request: { thinking_budget_tokens: 512, chat_template_kwargs: { enable_thinking: true } } });
  assert.deepEqual(choice.request, { temperature: 0, thinking_budget_tokens: 512,
    chat_template_kwargs: { preserve_thinking: true, enable_thinking: true } });
  assert.deepEqual(resolveModelChoice({}).request, { temperature: 0, chat_template_kwargs: { preserve_thinking: true } });
});

test('a custom GGUF defaults to automatic decision framing; a profile can select an explicit frame', async () => {
  const root = mkdtempSync(join(tmpdir(), 'natlang-managed-decide-'));
  const executable = join(root, 'fake-llama-server'), marker = join(root, 'scores.jsonl'), model = join(root, 'model.gguf');
  const serverArgs = join(root, 'server-args.json');
  const template = join(root, 'template.jinja');
  writeFileSync(model, 'fixture'); writeFileSync(template, 'fixture');
  writeFileSync(executable, `#!${process.execPath}
if (process.argv.includes('--version')) { console.log('version: 0.8.0 (build 12081, commit cb03daee7)'); process.exit(0); }
if (process.argv.includes('--list-devices')) { console.log('Available devices:\\n  CUDA0: fake GPU'); process.exit(0); }
const http = require('node:http'), fs = require('node:fs');
const args = process.argv.slice(2), port = Number(args[args.indexOf('--port') + 1]);
fs.writeFileSync(${JSON.stringify(serverArgs)}, JSON.stringify(args));
const server = http.createServer((request, response) => {
  response.setHeader('content-type', 'application/json');
  if (request.url === '/health') return response.end(JSON.stringify({ status: 'ok' }));
  let body = ''; request.on('data', chunk => body += chunk); request.on('end', () => {
    fs.appendFileSync(${JSON.stringify(marker)}, body + '\\n');
    if (request.url === '/v1/chat/completions') return response.end(JSON.stringify({ choices: [{ message: { content: 'ready' } }] }));
    const items = JSON.parse(body).items ?? [];
    response.end(JSON.stringify({ results: items.map(item => ({ log_probs: item.continuations.map((_, index) => -index), tokens: item.continuations.map(() => 1) })) }));
  });
});
server.listen(port, '127.0.0.1');
process.on('SIGTERM', () => server.close(() => process.exit(0)));
`);
  chmodSync(executable, 0o755);
  const environment = { ...process.env, NATLANG_LLAMA_SERVER: executable, NATLANG_SHARED_SERVER: 'off',
    NATLANG_MODEL_PATH: model, NATLANG_TEMPLATE: template, NATLANG_MODEL_CONTEXT_TOKENS: '8192', NATLANG_MODEL_START_TIMEOUT_MS: '5000' };
  const { decisionPrompt } = await import('../dist/native/decision-frame.js');
  const options = ['"knight"', '"knave"'];
  const request = { messages: [{ role: 'system', content: 's' }, { role: 'user', content: decisionPrompt(options) }], options };
  const sent = async profile => {
    const session = createManagedModelSession(profile, environment);
    try { await session.prepare(); const scores = await session.decide(request); assert.deepEqual(scores.log_probs, [0, -1]); }
    finally { await session.close(); }
    const bodies = readFileSync(marker, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    writeFileSync(marker, '');
    return bodies.at(-1).items[0];
  };
  const stock = await sent({ decisionReply: 'result-object' });
  assert.deepEqual(stock.continuations ?? stock.options, ['{"result": "knight"}', '{"result": "knave"}']);
  assert.match(stock.messages.at(-1).content, /exactly one JSON object \{"result": VALUE\}/);
  const bare = await sent({ decisionReply: 'value' });
  assert.deepEqual(bare.continuations ?? bare.options, options);
  assert.equal(bare.messages.at(-1).content, decisionPrompt(options));
  // auto (the default of every profile but a managed stock model): both forms and each option alone, in one batch
  const session = createManagedModelSession({}, environment);
  try { await session.prepare(); const scores = await session.decide(request); assert.deepEqual(scores.log_probs, [0, -1]); assert.equal(scores.reply_frame, 'value'); }
  finally { await session.close(); }
  const batches = readFileSync(marker, 'utf8').trim().split('\n').map(line => JSON.parse(line).items);
  assert.deepEqual(batches.flat().map(item => item.continuations), [options, ['{"result": "knight"}', '{"result": "knave"}'],
    ['"knight"'], ['"knave"'], ['{"result": "knight"}'], ['{"result": "knave"}']]);
  // The actual generation request and the server rendering used by native scores share the same explicit kwargs.
  writeFileSync(marker, '');
  const kwargs = { preserve_thinking: false, custom_mode: 'compact' };
  const configured = createManagedModelSession({ decisionReply: 'value', request: { chat_template_kwargs: kwargs } }, environment);
  try {
    await configured.turn({ messages: [], tools: [], temperature: 0, seed: 1, max_tokens: 4 });
    await configured.decide(request);
    const args = JSON.parse(readFileSync(serverArgs, 'utf8'));
    assert.deepEqual(JSON.parse(args[args.indexOf('--chat-template-kwargs') + 1]), kwargs);
    const sent = readFileSync(marker, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    assert.deepEqual(sent.find(body => !body.items).chat_template_kwargs, kwargs);
    assert.deepEqual(sent.find(body => body.items).items[0].continuations, options);
  } finally { await configured.close(); }
});

test('the shared-server supervisor keeps a server whose /slots goes unanswered (busy), and stops it once idle', async () => {
  const { spawn } = await import('node:child_process');
  const { createServer } = await import('node:net');
  const root = mkdtempSync(join(tmpdir(), 'natlang-busy-shared-'));
  const port = await new Promise(resolve => { const probe = createServer().listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); }); });
  const executable = join(root, 'fake-llama-server'), busy = join(root, 'busy');
  writeFileSync(busy, '');
  // /slots hangs while the busy file exists (a server too loaded to answer), then reports idle slots.
  writeFileSync(executable, `#!${process.execPath}
const fs = require('node:fs');
require('node:http').createServer((q, r) => {
  if (q.url === '/health') return r.end('{"status":"ok"}');
  if (q.url === '/slots') { if (fs.existsSync(${JSON.stringify(busy)})) return setTimeout(() => r.destroy(), 1500); return r.end('[{"is_processing":false}]'); }
  r.end('{}');
}).listen(${port}, '127.0.0.1');
`);
  chmodSync(executable, 0o755);
  const key = 'f'.repeat(16), spec = join(root, 'spec.json');
  writeFileSync(spec, JSON.stringify({ command: executable, args: [], endpoint: `http://127.0.0.1:${port}`, directory: root, key, startTimeoutMs: 10000,
    record: { endpoint: `http://127.0.0.1:${port}`, modelSha256: 'a'.repeat(64), runtimeBuild: null, runtime: null, slots: 1, contextPerSlot: 1,
      model: 'fixture', warm: false, idleSeconds: 1, adapters: [], states: [] } }));
  const supervisor = spawn(process.execPath, [new URL('../dist/llama/supervisor.js', import.meta.url).pathname, spec], { stdio: 'ignore' });
  const exited = new Promise(resolve => supervisor.once('exit', resolve));
  const record = join(root, `${key}.json`);
  try {
    for (let waited = 0; !existsSync(record) && waited < 10000; waited += 100) await new Promise(resolve => setTimeout(resolve, 100));
    assert.ok(existsSync(record), 'the server was published');
    await new Promise(resolve => setTimeout(resolve, 4000));        // no lease, idle time 1 s, but /slots unanswered
    assert.equal(supervisor.exitCode, null, 'a busy server is not stopped as idle');
    assert.ok(existsSync(record));
    rmSync(busy);                                                    // now it answers: idle slots, no lease
    await Promise.race([exited, new Promise((_, reject) => setTimeout(() => reject(new Error('idle server not stopped')), 10000))]);
  } finally {
    if (supervisor.exitCode === null) supervisor.kill('SIGTERM');
    rmSync(root, { recursive: true, force: true });
  }
});
