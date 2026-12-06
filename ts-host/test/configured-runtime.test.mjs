// natlangRuntime(): a TypeScript host gets the runtime `natlang run` would configure, from the same profiles.
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { test } from 'node:test';
import { decide, loadNatlang, natlangRuntime, resolveModelChoice } from '../dist/index.js';

async function chatServer(reply) {
  const requests = [];
  const server = http.createServer((request, response) => {
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      if (!request.url.endsWith('/chat/completions')) { response.statusCode = 404; response.end('{}'); return; }
      requests.push(JSON.parse(body));
      const answer = reply(requests.length);
      if (answer === null) { response.statusCode = 500; response.end(JSON.stringify({ error: { message: 'down' } })); return; }
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ choices: [{ message: { content: '', tool_calls: [{ id: 'answer', type: 'function', function: { name: 'return_result', arguments: JSON.stringify({ status: 'success', value: JSON.parse(answer) }) } }] }, finish_reason: 'stop' }], usage: { completion_tokens: 1 } }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { endpoint: `http://127.0.0.1:${server.address().port}`, requests, close: () => new Promise(resolve => server.close(resolve)) };
}

const collect = () => { const lines = []; return { lines, stream: new Writable({ write(chunk, _e, done) { lines.push(String(chunk)); done(); } }) }; };

test('an unknown escalation profile cannot silently resolve to the default backend', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'natlang-configured-'));
  try {
    writeFileSync(join(directory, 'config.json'), JSON.stringify({ defaultProfile: 'student', profiles: {
      student: { endpoint: 'http://127.0.0.1:1', model: 'student', escalate: 'missing' } } }));
    const environment = { ...process.env, NATLANG_CONFIG_HOME: directory, NATLANG_CALL_STORE: 'off' };
    await assert.rejects(natlangRuntime({ environment, log: collect().stream }), /escalation profile "missing" is not explicitly configured/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('profile escalation cycles fail before a model request', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'natlang-configured-'));
  try {
    writeFileSync(join(directory, 'config.json'), JSON.stringify({ defaultProfile: 'student', profiles: {
      student: { endpoint: 'http://127.0.0.1:1', model: 'student', escalate: 'expert' },
      expert: { endpoint: 'http://127.0.0.1:2', model: 'expert', escalate: 'student' } } }));
    const environment = { ...process.env, NATLANG_CONFIG_HOME: directory, NATLANG_CALL_STORE: 'off' };
    await assert.rejects(natlangRuntime({ environment, log: collect().stream }), /escalation profile cycle/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('a host runs functions on the configured profile, with escalation, and close() ends every session', async () => {
  const student = await chatServer(() => null), teacher = await chatServer(() => '42');
  const directory = mkdtempSync(join(tmpdir(), 'natlang-configured-'));
  try {
    writeFileSync(join(directory, 'answer.nl'), '---\nargs:\n  question: string\nreturns: number\n---\nAnswer the question with a number.\n');
    writeFileSync(join(directory, 'config.json'), JSON.stringify({ defaultProfile: 'student', profiles: {
      student: { endpoint: student.endpoint, model: 'student-model', escalate: 'teacher' },
      teacher: { endpoint: teacher.endpoint, model: 'teacher-model' } } }));
    const environment = { ...process.env, NATLANG_CONFIG_HOME: directory, NATLANG_CALL_STORE: 'off' };
    const log = collect();
    const natlang = await natlangRuntime({ programRoot: directory, environment, log: log.stream });
    assert.equal(natlang.selection.name, 'student');
    assert.equal(natlang.executorIdentity.id, 'external:student-model');
    const answer = loadNatlang(join(directory, 'answer.nl'));
    assert.equal(await natlang.runtime.run(() => answer('six times seven')), 42);
    assert.ok(teacher.requests.length >= 1);
    assert.match(log.lines.join(''), /answer handed off from .*student-model to .*teacher-model/);
    await natlang.close();
    await natlang.close();   // idempotent

    // escalate: false runs the student alone; an explicit profile selects it.
    const direct = await natlangRuntime({ profile: 'teacher', environment, log: collect().stream, escalate: false });
    assert.equal(direct.selection.name, 'teacher');
    assert.equal(await direct.runtime.run(() => answer('six times seven')), 42);
    await direct.close();
  } finally { rmSync(directory, { recursive: true, force: true }); await student.close(); await teacher.close(); }
});

test('a root call the student fails and the teacher runs adds its input to the program examples once', async () => {
  const student = await chatServer(() => null), teacher = await chatServer(() => '42');
  const directory = mkdtempSync(join(tmpdir(), 'natlang-configured-'));
  try {
    writeFileSync(join(directory, 'answer.nl'), '---\nargs:\n  question: string\nreturns: number\n---\nAnswer the question with a number.\n');
    writeFileSync(join(directory, 'config.json'), JSON.stringify({ defaultProfile: 'student', profiles: {
      student: { endpoint: student.endpoint, model: 'student-model', escalate: 'teacher' },
      teacher: { endpoint: teacher.endpoint, model: 'teacher-model' } } }));
    const environment = { ...process.env, NATLANG_CONFIG_HOME: directory, NATLANG_CALL_STORE: join(directory, 'calls') };
    const answer = loadNatlang(join(directory, 'answer.nl'));
    for (let round = 0; round < 2; round++) {
      const log = collect();
      const natlang = await natlangRuntime({ programRoot: directory, environment, log: log.stream });
      assert.equal(await natlang.runtime.run(() => answer('six times seven')), 42);
      await natlang.close();
      const lines = JSON.parse(readFileSync(join(directory, 'examples.json'), 'utf8'));
      assert.equal(lines.length, 1, 'the same input is listed once');
      assert.equal(lines[0].function, 'answer.nl');
      assert.deepEqual(lines[0].inputs, { question: 'six times seven' });
      assert.ok(!('expected' in lines[0]), 'a teacher answer is not an oracle');
      assert.match(lines[0].group, /^escalations-\d{8}-[0-9a-f]{8}$/);
      if (round === 0) assert.match(log.lines.join(''), /answer: its inputs join .*examples\.json/);
    }
    const off = await natlangRuntime({ programRoot: directory, environment: { ...environment, NATLANG_ESCALATION_EXAMPLES: 'off' }, log: collect().stream });
    await off.runtime.run(() => answer('two plus two'));
    await off.close();
    assert.equal(JSON.parse(readFileSync(join(directory, 'examples.json'), 'utf8')).length, 1);
  } finally { rmSync(directory, { recursive: true, force: true }); await student.close(); await teacher.close(); }
});

test('guided generation is on for natlang backends unless the profile says otherwise', async () => {
  const { runtimeModel } = await import('../dist/configured-runtime.js');
  const ours = Object.assign(async () => ({}), { guidance: true }), other = async () => ({});
  assert.equal((await runtimeModel({ kind: 'managed-local', model: 'm' }, ours)).model.guidance, true);
  assert.equal((await runtimeModel({ kind: 'managed-local', model: 'm', runtime: { guidance: false } }, ours)).model.guidance, false);
  assert.deepEqual((await runtimeModel({ kind: 'managed-local', model: 'm', runtime: { guidance: { repeat: 3 } } }, ours)).model.guidance, { repeat: 3 });
  assert.equal('guidance' in (await runtimeModel({ kind: 'external', endpoint: 'http://x', model: 'm', apiKeyEnv: 'K' }, other)).model, false);
});

test('a managed stock model reads its decisions as {"result": VALUE}; any other model in the form it answers in (auto), or the form its profile names', async () => {
  const { resolveModelChoice } = await import('../dist/model/config.js');
  assert.equal(resolveModelChoice({}).decisionReply, 'result-object');
  assert.equal(resolveModelChoice({ local: { stock: 'lfm3-1.7b-q4_k_m' } }).decisionReply, 'result-object');
  assert.equal(resolveModelChoice({ decisionReply: 'value' }).decisionReply, 'value');
  // a GGUF, an endpoint or a native checkpoint may or may not have been trained on the bare value (B14: an October
  // checkpoint was not): auto reads each readout in the form the model answers in
  assert.equal(resolveModelChoice({ local: { modelPath: '/models/natlang.gguf' } }).decisionReply, 'auto');
  assert.equal(resolveModelChoice({ endpoint: 'http://x', model: 'm' }).decisionReply, 'auto');
  assert.equal(resolveModelChoice({ endpoint: 'http://x', model: 'm', decisionReply: 'result-object' }).decisionReply, 'result-object');
  assert.throws(() => resolveModelChoice({ decisionReply: 'object' }), /decisionReply must be value, result-object, label, auto/);
});


test('a configured System One decision profile is independent of the generic executor and its environment overrides', async () => {
  const executor = await chatServer(() => '"done"');
  const requests = [];
  const server = http.createServer((request, response) => {
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      requests.push({ path: request.url, body: body ? JSON.parse(body) : undefined });
      if (request.url !== '/v1/systemone') { response.writeHead(404); response.end('{}'); return; }
      const sent = requests.at(-1).body;
      const [question, config] = Object.entries(sent.questions)[0];
      const keys = Object.keys(config.criteria);
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ model: sent.model,
        answers: { [question]: { type: 'choice', choice: keys[1], probabilities: { [keys[0]]: 0.2, [keys[1]]: 0.8 } } },
        usage: { input_tokens: 31, output_tokens: 0 } }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const endpoint = `http://127.0.0.1:${server.address().port}/v1`;
  const directory = mkdtempSync(join(tmpdir(), 'natlang-decision-role-'));
  try {
    writeFileSync(join(directory, 'route.nl'), '---\nargs: { message: string }\nreturns: "accept" | "review"\nreadout: decision\n---\nRoute the message.\n');
    writeFileSync(join(directory, 'work.nl'), '---\nreturns: string\n---\nDo the work.\n');
    writeFileSync(join(directory, 'config.json'), JSON.stringify({ defaultProfile: 'executor', profiles: {
      executor: { endpoint: executor.endpoint, model: 'profile-executor', decisionModel: 'cpu' },
      cpu: { endpoint, model: 'cpu-decider', decisionProtocol: 'systemone' },
      alternate: { endpoint, model: 'alternate-decider', decisionProtocol: 'systemone' }
    } }));
    const environment = { ...process.env, NATLANG_CONFIG_HOME: directory, NATLANG_CALL_STORE: 'off',
      NATLANG_SERVER: executor.endpoint, NATLANG_MODEL: 'environment-executor', NATLANG_COMPILE_SITE: '0', NATLANG_DECISION_HEAD: '0' };
    const configured = await natlangRuntime({ environment, log: collect().stream, runtime: { calls: false } });
    try {
      await configured.prepare();
      assert.equal(configured.selection.choice.model, 'environment-executor');
      assert.equal(configured.runtime.options.decisionModel.id, 'external:cpu-decider');
      assert.equal(configured.runtime.options.decisionModel.identity.configuration.endpoint, endpoint);
      assert.equal(configured.runtime.options.decisionModel.identity.configuration.decisionProtocol, 'systemone');
      assert.equal(configured.runtime.options.decisionModel.decisionSamples, 0);
      const result = await configured.runtime.run(() => decide(loadNatlang(join(directory, 'route.nl')), 'Check this'));
      assert.equal(result.value, 'review'); assert.equal(result.scored, true);
      assert.ok(Math.abs(result.confidence - 0.8) < 1e-12);
      assert.equal(executor.requests.length, 0, 'the generic executor did not generate or reason for the decision');
      assert.equal(requests.length, 1); assert.equal(requests[0].path, '/v1/systemone');
      assert.equal(requests[0].body.model, 'cpu-decider');
      assert.deepEqual(Object.values(requests[0].body.questions.return_value.criteria), ['"accept"', '"review"']);
      assert.equal(await configured.runtime.run(() => loadNatlang(join(directory, 'work.nl'))()), 'done');
      assert.equal(executor.requests.length, 1); assert.equal(requests.length, 1);
    } finally { await configured.close(); }
    const overridden = await natlangRuntime({ environment: { ...environment, NATLANG_DECISION_MODEL: 'alternate' },
      log: collect().stream, runtime: { calls: false } });
    assert.equal(overridden.runtime.options.decisionModel.id, 'external:alternate-decider'); await overridden.close();
    const explicit = await natlangRuntime({ decisionModel: 'cpu', environment: { ...environment, NATLANG_DECISION_MODEL: 'alternate' },
      log: collect().stream, runtime: { calls: false } });
    assert.equal(explicit.runtime.options.decisionModel.id, 'external:cpu-decider'); await explicit.close();
  } finally {
    rmSync(directory, { recursive: true, force: true }); await executor.close();
    await new Promise(resolve => { server.closeAllConnections(); server.close(resolve); });
  }
});

test('an unknown decision profile fails instead of silently selecting the default model', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'natlang-decision-missing-'));
  try {
    writeFileSync(join(directory, 'config.json'), JSON.stringify({ defaultProfile: 'executor', profiles: {
      executor: { endpoint: 'http://127.0.0.1:1', model: 'generic', decisionModel: 'missing' }
    } }));
    await assert.rejects(natlangRuntime({ environment: { ...process.env, NATLANG_CONFIG_HOME: directory }, log: collect().stream }),
      /decision-model-required.*profile "missing" is not explicitly configured/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('System One profile configuration rejects unsupported reply framing, reasoning and foreign calibration', () => {
  const base = { endpoint: 'http://127.0.0.1:1', model: 'cpu-decider', decisionProtocol: 'systemone' };
  assert.equal(resolveModelChoice(base).decisionReply, 'value');
  assert.throws(() => resolveModelChoice({ ...base, decisionReply: 'auto' }), /complete values/);
  assert.throws(() => resolveModelChoice({ ...base, runtime: { decisionSamples: 4 } }), /decisionSamples must be 0/);
  assert.throws(() => resolveModelChoice({ ...base, runtime: { compiledDecision: { temperature: 1 } } }), /cannot use.*calibration/);
  assert.throws(() => resolveModelChoice({ ...base, runtime: { decisionGeneration: 'invalid' } }), /runtime.decisionGeneration must be json or tool-loop/);
  assert.throws(() => resolveModelChoice({ decisionProtocol: 'systemone' }), /requires an external endpoint/);
});


test('named local decision and escalation models do not inherit the executor file, template or capacity', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'natlang-local-roles-'));
  let configured;
  try {
    const local = name => ({ modelPath: join(directory, `${name}.gguf`), template: join(directory, `${name}.jinja`),
      modelId: name, contextTokens: 512 });
    writeFileSync(join(directory, 'config.json'), JSON.stringify({ defaultProfile: 'executor', profiles: {
      executor: { endpoint: 'http://127.0.0.1:1', model: 'executor', decisionModel: 'cpu', escalate: 'expert' },
      cpu: { local: local('cpu'), decisionReply: 'value' }, expert: { local: local('expert'), decisionReply: 'value' }
    } }));
    const environment = { ...process.env, PATH: '', NATLANG_CONFIG_HOME: directory, NATLANG_CALL_STORE: 'off',
      NATLANG_MODEL_PATH: join(directory, 'actor.gguf'), NATLANG_TEMPLATE: join(directory, 'actor.jinja'),
      NATLANG_MODEL_CONTEXT_TOKENS: '4096', NATLANG_DECISION_REPLY: 'result-object', NATLANG_COMPILE_SITE: '0', NATLANG_DECISION_HEAD: '0' };
    configured = await natlangRuntime({ environment, log: collect().stream, runtime: { calls: false } });
    assert.equal(configured.runtime.options.models.expert.id, 'managed-local:expert');
    const decision = configured.runtime.options.decisionModel;
    assert.equal(decision.id, 'managed-local:cpu');
    assert.deepEqual(decision.identity.configuration.local, local('cpu'));
    assert.equal(decision.identity.configuration.decisionReply, 'value');
  } finally { await configured?.close(); rmSync(directory, { recursive: true, force: true }); }
});
