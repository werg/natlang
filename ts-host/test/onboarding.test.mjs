import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createProgram } from '../dist/package/authoring.js';
import { readExamples, saveExample } from '../dist/calls/examples.js';
import { parsePackageManifest } from '../dist/package/manifest.js';
import { createPackageArchive } from '../dist/package/archive.js';
import { startDashboard } from '../dist/dashboard/server.js';

const cli = new URL('../bin/natlang.mjs', import.meta.url).pathname;
function run(args, cwd, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout.on('data', chunk => { out += chunk; }); child.stderr.on('data', chunk => { err += chunk; });
    child.once('error', reject); child.once('close', code => resolve({ code, out, err }));
  });
}

function scoringFixture(answer, onCall) {
  return createServer(async (request, response) => {
    response.setHeader('content-type', 'application/json');
    if (request.url.endsWith('/models')) return response.end(JSON.stringify({ data: [{ id: 'fixture' }] }));
    let text = '';
    for await (const chunk of request) text += chunk;
    onCall(request.url, text);
    const value = JSON.stringify(answer());
    if (request.url.endsWith('/score')) {
      const results = JSON.parse(text).items.map(({ continuations }) => ({
        log_probs: continuations.map(option => option === value ? -0.01 : -8),
      }));
      return response.end(JSON.stringify({ results }));
    }
    response.end(JSON.stringify({ choices: [{ message: { content: value, tool_calls: [] }, finish_reason: 'stop' }], usage: { completion_tokens: 1 } }));
  });
}

test('a newly scaffolded program checks, runs, and checks saved expected results', async () => {
  const root = mkdtempSync(join(tmpdir(), 'natlang-authoring-')), program = join(root, 'my-program');
  let answer = 'billing', requests = 0;
  const server = scoringFixture(() => answer, () => requests++);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const env = { ...process.env, NATLANG_SERVER: `http://127.0.0.1:${server.address().port}`, NATLANG_MODEL: 'fixture',
    NATLANG_CALL_STORE: 'off', NATLANG_HASH_CACHE: join(root, 'hashes.jsonl'), NATLANG_CONFIG_HOME: root, NATLANG_STATE_HOME: join(root, 'state') };
  try {
    const init = await run(['init', program, '--template', 'classifier'], root, env); assert.equal(init.code, 0, init.err);
    assert.deepEqual(readdirSync(program).sort(), ['.gitignore', 'AGENTS.md', 'CLAUDE.md', 'README.md', 'answer.nl', 'examples.json', 'natlang.json', 'package.json'],
      'a new program is its function, manifest, tests and guides; no entry module or input file');
    assert.match(readFileSync(join(program, 'answer.nl'), 'utf8'), /^returns: '"billing" \| "technical" \| "other"'\nreadout: decision$/m);
    assert.equal(readFileSync(join(program, 'CLAUDE.md'), 'utf8'), '@AGENTS.md\n');
    const original = readFileSync(join(program, 'answer.nl'), 'utf8');
    assert.notEqual((await run(['init', program, '--template', 'classifier'], root, env)).code, 0);
    assert.equal(readFileSync(join(program, 'answer.nl'), 'utf8'), original, 'init never overwrites a project');
    const checked = await run(['check'], program, env); assert.equal(checked.code, 0, checked.err);
    assert.equal(requests, 0, 'creation and checking never contact the model');
    const result = await run(['run'], program, env); assert.equal(result.code, 0, result.err); assert.equal(result.out, 'billing\n', 'a .nl entry prints as call does');
    const own = await run(['run', '.', '--', 'The app crashes on upload'], program, env); assert.equal(own.code, 0, own.err);
    assert.equal(own.out, 'billing\n');
    const positional = await run(['call', 'answer.nl', 'I was charged twice'], program, env);
    assert.equal(positional.code, 0, positional.err); assert.equal(positional.out, 'billing\n', 'call takes its input as an argument');
    const asJson = await run(['call', 'answer.nl', 'I was charged twice', '--json'], program, env); assert.equal(asJson.out, '"billing"\n');
    const tooMany = await run(['call', 'answer.nl', 'one', 'two'], program, env); assert.notEqual(tooMany.code, 0);
    assert.match(tooMany.err, /usage: natlang call answer\.nl/);
    const manifestPath = join(program, 'natlang.json'), manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    manifest.model = { endpoint: env.NATLANG_SERVER, model: 'fixture' }; writeFileSync(manifestPath, JSON.stringify(manifest));
    const noOverrides = { ...env }; delete noOverrides.NATLANG_SERVER; delete noOverrides.NATLANG_MODEL;
    writeFileSync(join(root, 'inputs.json'), JSON.stringify({ message: 'I was charged twice' }));
    const called = await run(['call', join(program, 'answer.nl'), '--inputs', join(root, 'inputs.json')], root, noOverrides);
    assert.equal(called.code, 0, called.err); assert.equal(called.out.trim(), 'billing', 'calling a file from another directory respects its program model');
    const passed = await run(['test'], program, env); assert.equal(passed.code, 0, passed.err); assert.match(passed.out, /1\/1 passed/);
    answer = 'other';
    const failed = await run(['test'], program, env); assert.equal(failed.code, 1); assert.match(failed.out, /expected: "billing"/); assert.match(failed.out, /received: "other"/);
    const report = await run(['test', '--json'], program, env); assert.equal(report.code, 1);
    const parsedReport = JSON.parse(report.out);
    assert.equal(parsedReport.ok, false); assert.equal(parsedReport.failed, 1);
    assert.deepEqual([parsedReport.results[0].expected, parsedReport.results[0].received], ['billing', 'other']);
    const healthy = await run(['doctor', '--json'], root, env); assert.equal(healthy.code, 0, healthy.err);
    assert.equal(JSON.parse(healthy.out).inferenceTested, false);
    const unreachable = await run(['doctor', '--json'], root, { ...env, NATLANG_SERVER: 'http://127.0.0.1:1' });
    assert.equal(unreachable.code, 1); assert.equal(JSON.parse(unreachable.out).connection.reachable, false);
    saveExample(program, { function: 'answer.nl', inputs: { message: 'test' }, expected: 'other' });
    saveExample(program, { function: 'answer.nl', inputs: { message: 'test' }, expected: 'billing' });
    assert.equal(readExamples(program).length, 2, 'saving the same input updates its expectation');
    assert.throws(() => saveExample(program, { function: '../escape.nl', inputs: {}, expected: null }), /inside/);
    writeFileSync(join(program, 'examples.json'), '{}');
    assert.notEqual((await run(['test'], program, env)).code, 0, 'malformed examples cannot silently pass');
  } finally { await new Promise(resolve => server.close(resolve)); rmSync(root, { recursive: true, force: true }); }
});

test('natlang init writes the inbox planner: it checks without a model, decides over the messages, and tests route.nl', async () => {
  const root = mkdtempSync(join(tmpdir(), 'natlang-inbox-')), program = join(root, 'inbox');
  let requests = 0;
  const server = scoringFixture(() => 'ignore', () => requests++);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const env = { ...process.env, NATLANG_SERVER: `http://127.0.0.1:${server.address().port}`, NATLANG_MODEL: 'fixture',
    NATLANG_CALL_STORE: 'off', NATLANG_HASH_CACHE: join(root, 'hashes.jsonl'), NATLANG_CONFIG_HOME: root, NATLANG_STATE_HOME: join(root, 'state') };
  try {
    const init = await run(['init', program], root, env); assert.equal(init.code, 0, init.err);
    assert.deepEqual(readdirSync(program).sort(), ['.gitignore', 'AGENTS.md', 'CLAUDE.md', 'README.md', 'examples.json', 'main.ts', 'messages.json',
      'natlang.json', 'package.json', 'route.nl', 'tsconfig.json', 'types.ts']);
    assert.match(readFileSync(join(program, 'route.nl'), 'utf8'), /^returns: Route\nreadout: decision$/m);
    assert.match(readFileSync(join(program, 'types.ts'), 'utf8'), /body: Untrusted<string>/);
    assert.match(readFileSync(join(program, 'main.ts'), 'utf8'), /decide\(route, message\)/);
    const checked = await run(['check', '--json'], program, env); assert.equal(checked.code, 0, checked.err + checked.out);
    const report = JSON.parse(checked.out);
    assert.deepEqual(report.diagnostics, []);
    assert.ok(report.functions.some(item => item.source === 'route.nl'), checked.out);
    assert.ok(report.functions.some(item => item.source.startsWith('main.ts:')), 'the inline draft is a planned function');
    assert.equal(requests, 0, 'creation and checking never contact the model');
    const ran = await run(['run'], program, env); assert.equal(ran.code, 0, ran.err);
    const plans = JSON.parse(ran.out);
    assert.deepEqual(plans.map(item => [item.subject, item.route, typeof item.confidence, 'reply' in item]),
      JSON.parse(readFileSync(join(program, 'messages.json'), 'utf8')).map(message => [message.subject, 'ignore', 'number', false]));
    const own = await run(['run', '.', '--', JSON.stringify([{ from: 'a@b', subject: 'Hi', body: 'Are you free at 3?' }])], program, env);
    assert.equal(own.code, 0, own.err); assert.equal(JSON.parse(own.out).length, 1);
    const tested = await run(['test', '--json'], program, env);
    const results = JSON.parse(tested.out);
    assert.equal(results.results.length, 3); assert.equal(results.passed, 1, tested.out);
    assert.equal((await run(['init', 'inner'], program, env)).code, 0);
    const outer = await run(['check', '--json'], program, env);
    assert.equal(outer.code, 0, outer.out);
    assert.ok(!JSON.parse(outer.out).functions.some(item => item.source.startsWith('inner/')), 'a program created inside another is its own project');
    assert.equal((await run(['init', join(root, 'other'), '--template', 'nope'], root, env)).code, 2);
    assert.equal((await run(['init', join(root, 'classic'), '--template', 'classifier'], root, env)).code, 0);
    assert.ok(existsSync(join(root, 'classic', 'answer.nl')));
  } finally { await new Promise(resolve => server.close(resolve)); rmSync(root, { recursive: true, force: true }); }
});

test('Playground instructions and typed return values survive scaffold serialization', () => {
  const root = mkdtempSync(join(tmpdir(), 'natlang-scaffold-'));
  try {
    const program = createProgram(join(root, 'from-playground'), { instruction: 'Summarize input.\nKeep it short.', input: 'hello', returns: '{ summary: string }', profile: 'chosen-profile' });
    assert.match(readFileSync(join(program, 'answer.nl'), 'utf8'), /returns: '\{ summary: string \}'\n---/);
    assert.equal(JSON.parse(readFileSync(join(program, 'natlang.json'), 'utf8')).targets.main.arguments[0].default, 'hello');
    assert.deepEqual(readExamples(program), []);
    const manifest = JSON.parse(readFileSync(join(program, 'natlang.json'), 'utf8'));
    assert.equal(manifest.model.profile, 'chosen-profile');
    assert.equal(parsePackageManifest(manifest).targets.main.arguments[0].type, 'string');
    manifest.targets.main.arguments[0].type = 'not-a-type';
    assert.throws(() => parsePackageManifest(manifest), /argument input: bad character/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('examples/hello is exactly what natlang init creates', () => {
  const root = mkdtempSync(join(tmpdir(), 'natlang-hello-'));
  try {
    const created = createProgram(join(root, 'hello')), example = fileURLToPath(new URL('../../examples/hello', import.meta.url));
    // Generated files (*.d.nl.ts, .natlang/) are gitignored and not part of the example.
    const files = directory => readdirSync(directory).filter(name => !name.endsWith('.d.nl.ts') && name !== '.natlang').sort();
    assert.deepEqual(files(example), files(created));
    for (const name of files(created)) assert.equal(readFileSync(join(example, name), 'utf8'), readFileSync(join(created, name), 'utf8'),
      `examples/hello/${name} differs from the scaffold; regenerate it with createProgram`);
    const manifest = JSON.parse(readFileSync(join(created, 'natlang.json'), 'utf8'));
    assert.ok(!createPackageArchive(manifest, created).files.some(file => file.path.startsWith('route/')), 'the callable folder may not exist yet');
    mkdirSync(join(created, 'route')); writeFileSync(join(created, 'route', 'lookup.ts'), 'export default (key: string) => key;\n');
    assert.ok(createPackageArchive(manifest, created).files.some(file => file.path === 'route/lookup.ts'), 'helpers added to route/ are packaged');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('dashboard creation and edits preserve existing files, reject stale writes, and keep paths in the workspace', async () => {
  const root = mkdtempSync(join(tmpdir(), 'natlang-dashboard-authoring-'));
  const environment = { ...process.env, NATLANG_CONFIG_HOME: join(root, '.config'), NATLANG_STATE_HOME: join(root, '.state'), NATLANG_CALL_STORE: 'off' };
  const dashboard = await startDashboard({ root, environment, version: 'test', port: 0, log: { write() {} } });
  const url = new URL(dashboard.url), token = url.searchParams.get('token');
  const api = async (method, path, body) => {
    const response = await fetch(url.origin + path, { method, headers: { 'x-natlang-token': token, cookie: `natlang_dashboard=${token}`, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: await response.json() };
  };
  try {
    assert.equal((await api('POST', '/api/programs', { name: 'new-program' })).status, 200);
    assert.equal((await api('POST', '/api/programs', { name: 'new-program' })).status, 409);
    assert.equal((await api('POST', '/api/programs', { name: '../escape' })).status, 400);
    const path = 'new-program/answer.nl', original = readFileSync(join(root, path), 'utf8');
    assert.equal((await api('PUT', '/api/programs/source', { path, previous: original, text: original + '\nBe concise.\n' })).status, 200);
    assert.equal((await api('PUT', '/api/programs/source', { path, previous: original, text: original })).status, 409);
    const saved = await api('POST', '/api/programs/example', { path: 'new-program', example: { function: 'answer.nl', inputs: { message: 'new' }, expected: 'other' } });
    assert.equal(saved.status, 200); assert.equal(saved.body.examples, 2);
    symlinkSync(tmpdir(), join(root, 'outside'));
    assert.equal((await api('GET', '/api/programs/source?path=outside/anything.nl')).status, 400);
    const custom = await api('POST', '/api/programs', { name: 'custom', instruction: 'Summarize input.', input: 'example', returns: '{ summary: string }' });
    assert.equal(custom.status, 200);
    assert.equal(JSON.parse(readFileSync(join(root, 'custom', 'natlang.json'), 'utf8')).targets.main.arguments[0].default, 'example');
  } finally { await dashboard.close(); rmSync(root, { recursive: true, force: true }); }
});

test('skills install copies the agent skills whole into a chosen folder', async () => {
  const root = mkdtempSync(join(tmpdir(), 'natlang-skills-'));
  try {
    const installed = await run(['skills', 'install', '--dir', join(root, 'skills'), '--json'], root, process.env);
    assert.equal(installed.code, 0, installed.err);
    assert.equal(JSON.parse(installed.out).installed.length, 3);
    assert.ok(existsSync(join(root, 'skills', 'natlang-authoring', 'SKILL.md')));
    assert.ok(existsSync(join(root, 'skills', 'natlang-adaptation', 'SKILL.md')));
    writeFileSync(join(root, 'skills', 'natlang-authoring', 'stale.md'), 'old');
    assert.equal((await run(['skills', 'install', '--dir', join(root, 'skills')], root, process.env)).code, 0);
    assert.ok(!existsSync(join(root, 'skills', 'natlang-authoring', 'stale.md')), 'a reinstall replaces the folder');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('dev reruns input changes and stops cleanly without reacting to build output', { timeout: 30000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'natlang-dev-'));
  writeFileSync(join(root, 'main.ts'), `import { readFileSync } from 'node:fs';\nexport function main() { console.log(readFileSync(${JSON.stringify(join(root, 'input.json'))}, 'utf8')); }\n`);
  writeFileSync(join(root, 'input.json'), 'first');
  const env = { ...process.env, NATLANG_SERVER: 'http://127.0.0.1:1', NATLANG_MODEL: 'fixture', NATLANG_CALL_STORE: 'off', NATLANG_HASH_CACHE: join(root, 'hashes.jsonl'), NATLANG_CONFIG_HOME: root };
  const child = spawn(process.execPath, [cli, 'dev', join(root, 'main.ts')], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', err = ''; child.stdout.on('data', chunk => { out += chunk; }); child.stderr.on('data', chunk => { err += chunk; });
  const until = async predicate => { const deadline = Date.now() + 20000; while (!predicate()) { if (Date.now() > deadline) throw new Error(`watch timed out: ${out}\n${err}`); await new Promise(resolve => setTimeout(resolve, 50)); } };
  try {
    await until(() => out.includes('first'));
    writeFileSync(join(root, 'input.json'), 'second');
    await until(() => out.includes('second'));
    child.kill('SIGINT');
    assert.equal(await new Promise(resolve => child.once('close', resolve)), 0);
    assert.equal((out.match(/first/g) ?? []).length, 1);
    assert.equal((out.match(/second/g) ?? []).length, 1);
  } finally { if (child.exitCode === null) { child.kill('SIGKILL'); await new Promise(resolve => child.once('close', resolve)); } rmSync(root, { recursive: true, force: true }); }
});

test('guide reads offline and applies only an explicit brief through the configured model', async () => {
  const root = mkdtempSync(join(tmpdir(), 'natlang-guide-'));
  const calls = [];
  const advice = { goal: 'return', example: 'book', success: 'checked in', changedExample: 'late',
    changedOutcome: 'reminder', limits: 'private', question: '' };
  const server = scoringFixture(() => advice, (url, body) => calls.push({url,body}));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const env = { ...process.env, NATLANG_SERVER: `http://127.0.0.1:${server.address().port}`, NATLANG_MODEL: 'fixture',
    NATLANG_CALL_STORE: 'off', NATLANG_CONFIG_HOME: root, NATLANG_STATE_HOME: join(root, 'state') };
  try {
    const offline = await run(['guide', 'author', '--json'], root, env);
    assert.match(JSON.parse(offline.out).instructions, /defineRehearsal/);
    const file = join(root, 'brief.json');
    writeFileSync(file, '{}');
    assert.equal((await run(['guide', '--inputs', file], root, env)).code, 2);
    assert.equal(calls.length, 0);
    writeFileSync(file, JSON.stringify({ goal: 'library returns' }));
    const live = await run(['guide', 'user', '--inputs', file, '--json'], root, env);
    assert.equal(live.code, 0, live.err);
    assert.deepEqual(JSON.parse(live.out), advice);
    assert.equal(calls.filter(c => c.body.includes('library returns')).length, 1, JSON.stringify(calls.map(c => c.url)));
  } finally { await new Promise(resolve => server.close(resolve)); rmSync(root, { recursive: true, force: true }); }
});
