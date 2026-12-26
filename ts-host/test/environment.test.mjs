import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createNatlangRuntime, loadNatlang, DesktopBindings } from '../dist/index.js';
import { TypeScriptEnvironment } from '../dist/platform/node-environment.js';
import { scriptedModel } from './support/natlang.mjs';

async function workspace(t, extra = {}) {
  const path = await mkdtemp(join(tmpdir(), 'natlang-workspace-'));
  await writeFile(join(path, 'package.json'), JSON.stringify({ name: 'natlang-fixture', private: true, type: 'module', ...extra }, null, 2));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}
async function installedPackage(root, name, source = 'export const answer = 42;\n') {
  const dir = join(root, 'node_modules', ...name.split('/'));
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'package.json'), JSON.stringify({ name, version: '1.0.0', type: 'module', exports: './index.js', main: './index.js' }));
  await writeFile(join(dir, 'index.js'), source);
  return dir;
}
const evalRequest = code => ({ code, body: true, scope: {}, path: 'test' });

test('eval scope preserves absent optional fields without relaxing portable result validation',()=>{
 const environment=new TypeScriptEnvironment();
 const request={...evalRequest('return self.evidence[0].optional === undefined;'),scope:{evidence:[{optional:undefined,value:1}]}};
 assert.equal(environment.execute(request).result,true);
 environment.close();
});

test('fresh and retained eval contexts, frozen snapshots, live values, and disposal', () => {
  const request = code => ({ code, scope: { args: { n: 3 } }, body: false, path: 'eval' });
  const fresh = new TypeScriptEnvironment({ mode: 'fresh' });
  assert.equal(fresh.execute(request('globalThis.marker = 7; 7')).result, 7);
  assert.equal(fresh.execute(request('globalThis.marker ?? 0')).result, 0);
  const retained = new TypeScriptEnvironment({ mode: 'retained' });
  assert.equal(retained.execute(request('globalThis.marker = 9; 9')).result, 9);
  assert.equal(retained.execute(request('globalThis.marker')).result, 9);
  // In an eval body the scope snapshot and live values are the body's parameters, never globals.
  const body = code => ({ ...request(code), body: true });
  assert.throws(() => retained.execute(body('self.args.n = 10')), /read only|read-only|Cannot assign/);
  assert.equal(retained.execute(body('return typeof globalThis.self')).result, 'undefined');
  assert.equal(Object.prototype.toString.call(retained.execute(request('new Date(0)')).result), '[object Date]');
  const live = { hits: 0 };
  assert.equal(retained.execute({ ...body('__live.counter.hits += 1; return __live.counter.hits'), live: { counter: live } }).result, 1);
  assert.equal(live.hits, 1, 'live values are shared by reference');
  retained.close();
  assert.throws(() => retained.execute(request('1')), /disposed/);
});

test('eval rejects local and built-in imports and validates type-only imports', async t => {
  const path = await workspace(t);
  await writeFile(join(path, 'helper.mjs'), 'export const double = value => value * 2;\n');
  const environment = new TypeScriptEnvironment({ workspace: path });
  t.after(() => environment.close());
  for (const code of ["const mod = await import('./helper.mjs'); return mod.double(3);", "import { double } from './helper.mjs'; return double(3);",
    "const fs = await import('node:fs'); return true;", "import type { X } from './local'; return 1;"])
    await assert.rejects(environment.executeAsync(evalRequest(code)), /Only package imports/, code);
  // Type-only imports are erased, so they never load anything.
  assert.equal((await environment.executeAsync(evalRequest("import { type Y } from 'not-installed'; return 1;"))).result, 1);
});

test('eval runs with Node host globals, try/catch, and classes', async t => {
  const environment = new TypeScriptEnvironment();
  t.after(() => environment.close());
  const code = 'class Pair { constructor(a, b) { this.sum = a + b; } }\n' +
    'let parsed; try { parsed = JSON.parse("{"); } catch { parsed = "fallback"; }\n' +
    'await new Promise(done => setTimeout(done, 1));\n' +
    'return [new Pair(2, 3).sum, parsed, Buffer.from("abc").length, typeof process.cwd()];';
  assert.equal(JSON.stringify((await environment.executeAsync(evalRequest(code))).result), JSON.stringify([5, 'fallback', 3, 'string']));
});

test('eval can fetch', async t => {
  const path = await workspace(t);
  const server = createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ path: request.url, answer: 42 }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const environment = new TypeScriptEnvironment({ workspace: path, network: true });
  t.after(() => environment.close());
  const result = await environment.executeAsync(evalRequest(`const response = await fetch('http://127.0.0.1:${server.address().port}/data'); return await response.json();`));
  assert.deepEqual(JSON.parse(JSON.stringify(result.result)), { path: '/data', answer: 42 });
});

test('eval imports whatever the workspace can resolve, like any module in it', async t => {
  const path = await workspace(t);
  await installedPackage(path, 'natlang-local-fixture');
  const environment = new TypeScriptEnvironment({ workspace: path });
  t.after(() => environment.close());
  assert.equal((await environment.executeAsync(evalRequest("const pkg = await import('natlang-local-fixture'); return pkg.answer;"))).result, 42);
  assert.equal((await environment.executeAsync(evalRequest("import { answer as result } from 'natlang-local-fixture'; return result;"))).result, 42);
  await assert.rejects(environment.executeAsync(evalRequest("return (await import('not-installed')).answer;")), /Cannot find module 'not-installed'/);
});

test('the runtime workspace supplies eval packages and callable-folder package imports', async t => {
  const path = await workspace(t);
  await installedPackage(path, '@fixture/math', 'export const answer = 42;\nexport default value => value + 1;\n');
  await writeFile(join(path, 'answer.nl'), '---\nargs: {}\nreturns: number\n---\nImport the math dependency and add one using increment.\n');
  await mkdir(join(path, 'answer'));
  await writeFile(join(path, 'answer', 'increment.ts'), "import add from '@fixture/math';\nexport default function increment(value: number): number { return add(value); }\n");
  const model = scriptedModel(() => "import { answer } from '@fixture/math'; return increment(answer)");
  const runtime = createNatlangRuntime({ workspace: path, model: request => model.driver(request) });
  const previous = process.cwd();
  process.chdir(tmpdir());
  try { assert.equal(await runtime.run(() => loadNatlang(join(path, 'answer.nl'))()), 43); }
  finally { process.chdir(previous); }
});

test('callable-folder modules cannot import local files outside their folder', async t => {
  const path = await workspace(t);
  await writeFile(join(path, 'helper.mjs'), 'export const double = value => value * 2;\n');
  await writeFile(join(path, 'main.nl'), '---\nargs: {}\nreturns: number\n---\nDouble three.\n');
  await mkdir(join(path, 'main'));
  await writeFile(join(path, 'main', 'twice.ts'), "import { double } from '../helper.mjs';\nexport default function twice(): number { return double(3); }\n");
  const main = loadNatlang(join(path, 'main.nl'));
  const runtime = createNatlangRuntime({ workspace: path });
  await assert.rejects(() => runtime.run(async () => main.twice()), /cannot import "\.\.\/helper\.mjs": no file of this package matches it/);
});

test('desktop bindings work as a host service through eval', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-desktop-'));
  const input = join(dir, 'input.txt');
  writeFileSync(input, 'sample');
  const desktop = new DesktopBindings();
  try {
    const root = mkdtempSync(join(tmpdir(), 'natlang-desktop-fn-'));
    writeFileSync(join(root, 'shout.nl'), '---\nargs:\n  path: string\nreturns: string\n---\nRead path and upper-case it with a process.\n');
    const model = scriptedModel(() => 'const content: string = desktop.readText(path);\n' +
      'return desktop.run(["node", "-e", "process.stdout.write(process.argv[1].toUpperCase())", content]).stdout');
    const traces = [];
    const runtime = createNatlangRuntime({ model: model.driver, services: { desktop }, trace: trace => traces.push(trace) });
    assert.equal(await runtime.run(() => loadNatlang(join(root, 'shout.nl'))(input)), 'SAMPLE');
    const effects = traces[0].events.filter(event => event.kind === 'effect' && event.phase === 'completed').map(event => event.capability);
    assert.deepEqual(effects, ['desktop.readText', 'desktop.run']);
  } finally { desktop.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('evaluated code cannot reach native process bindings or end the process', () => {
  // A teacher's probe of process.binding('fs') aborted a 96-worker collector natively (2026-10-07).
  const environment = new TypeScriptEnvironment({ mode: 'fresh' });
  const request = code => ({ code, scope: {}, body: true, path: 'eval' });
  for (const member of ['binding', '_linkedBinding', 'dlopen', 'abort', 'reallyExit', 'exit', 'kill', 'chdir'])
    assert.throws(() => environment.execute(request(`return process.${member}('fs')`)), /not available to evaluated code/, member);
  assert.equal(environment.execute(request('return typeof process.cwd() === "string" && typeof process.env')).result, 'object');
  assert.equal(environment.execute(request('return process.hrtime.bigint() > 0n')).result, true);
  environment.close();
});

test('an eval whose data explodes fails alone with the memory teaching error; its sibling completes', async () => {
  // Sokoban BFS/A* solvers in eval grew a shared collector to OOM, killing every co-hosted episode (2026-11-16).
  const sibling = new TypeScriptEnvironment({ memoryLimitMb: 64 });
  const runaway = new TypeScriptEnvironment({ memoryLimitMb: 64 });
  const pending = sibling.executeAsync(evalRequest('const rows = Array.from({ length: 1000 }, (_, i) => ({ i })); ' +
    'await new Promise(resolve => setTimeout(resolve, 20)); return rows.length;'));
  const limit = /eval stopped: its data grew past the 64 MB memory limit of one eval; use a bounded or more memory-efficient approach/;
  // An unbounded search, a callback that fills, and code that catches the error and keeps growing all fail.
  assert.throws(() => runaway.execute(evalRequest('const seen = new Map();\nfor (let i = 0; ; i++) seen.set("s" + i, [i, i + 1]);')), limit);
  assert.throws(() => runaway.execute(evalRequest('return Array.from({ length: 2e7 }, (_, i) => ({ i, key: "k" + i })).length;')), limit);
  assert.throws(() => runaway.execute(evalRequest('const keep = [];\ntry { for (;;) keep.push(new Array(256).fill(1)); } catch {}\n' +
    'for (;;) keep.push(new Array(256).fill(2));')), limit);
  await assert.rejects(runaway.executeAsync(evalRequest('const keep = [];\nawait null;\nwhile (true) keep.push({ at: keep.length });')), limit);
  assert.equal((await pending).result, 1000);
  // Garbage is not growth: a loop that allocates many times the bound but keeps little passes, and the environment lives on.
  assert.equal(runaway.execute(evalRequest('let total = 0;\nfor (let i = 0; i < 300000; i++) total += new Array(128).fill(i).length;\nreturn total;')).result, 300000 * 128);
  assert.equal(runaway.execute(evalRequest('return 1 + 1;')).result, 2);
  sibling.close(); runaway.close();
});

test('memory checks keep eval semantics and line numbers; the bound is a setting', async () => {
  const { instrumentMemoryChecks } = await import('../dist/native/eval-memory.js');
  const { evalMemoryLimitMb } = await import('../dist/platform/node-environment.js');
  const code = [
    'class Walker extends Array { constructor(n: number) { super(); for (let i = 0; i < n; i++) this.push(i); }',
    '  get total() { return this.reduce((a, b) => a + b, 0); } }',
    'const pairs = [1, 2].map(x => ({ x }));',
    'let skipped = 0; outer: for (const a of [1, 2, 3]) for (const b of [1, 2]) { if (b === 2) { skipped++; continue outer; } }',
    'let n = 0; do n++; while (n < 5)',
    'function* count(k: number) { for (let i = 0; i < k; i++) yield i; }',
    'return [new Walker(4).total, pairs[1].x, skipped, n, [...count(3)].length, (() => { "use strict"; return 7; })()];'].join('\n');
  const instrumented = instrumentMemoryChecks(`function f() {\n${code}\n}`);
  assert.equal(instrumented.split('\n').length, code.split('\n').length + 2, 'insertions stay on their lines');
  assert.match(instrumented, /do \{__natlang_memory\(\);n\+\+;\} while/);
  for (const memoryLimitMb of [64, 0]) {
    const environment = new TypeScriptEnvironment({ memoryLimitMb });
    assert.equal(JSON.stringify(environment.execute(evalRequest(code)).result), "[6,2,3,5,3,7]");
    environment.close();
  }
  assert.equal(new TypeScriptEnvironment({ memoryLimitMb: 0 }).memoryLimitMb, undefined);
  assert.equal(evalMemoryLimitMb({}), 256);
  assert.equal(evalMemoryLimitMb({ NATLANG_EVAL_MEMORY_MB: '0' }), 0);
  assert.equal(evalMemoryLimitMb({ NATLANG_EVAL_MEMORY_MB: '512' }), 512);
  assert.throws(() => evalMemoryLimitMb({ NATLANG_EVAL_MEMORY_MB: 'lots' }), /NATLANG_EVAL_MEMORY_MB/);
});

test('an eval that computes without pausing fails alone with the time teaching error; co-hosted work goes on', async () => {
  // sft-v7 held candidate 2026-11-22: an eval's runaway recursion held a shared collector's event loop for an hour.
  const { evalSyncLimitSeconds, syncGuard } = await import('../dist/native/eval-memory.js');
  const limit = /eval stopped: it computed for more than 0.2 s without pausing; use a bounded or faster approach/;
  const runaway = new TypeScriptEnvironment({ syncLimitSeconds: 0.2 });
  const sibling = new TypeScriptEnvironment({ syncLimitSeconds: 0.2 });
  let ticks = 0;
  const timer = setInterval(() => ticks++, 20);
  // The exponential search of the incident (no timeout_ms), a stretch after an await, and code that catches the error.
  const search = 'function find(xs: any[]): boolean { if (xs.length === 1) return false;\n' +
    'for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) if (find([xs[i] + xs[j], ...xs.filter((_, k) => k !== i && k !== j)])) return true;\n' +
    'return false; }\nreturn find(Array.from({ length: 40 }, (_, i) => i));';
  assert.throws(() => runaway.execute(evalRequest(search)), limit);
  await assert.rejects(runaway.executeAsync(evalRequest('await null;\nlet n = 0;\nwhile (true) n++;')), limit);
  await assert.rejects(runaway.executeAsync(evalRequest('await null;\nfor (;;) { try { for (;;) {} } catch {} }')), limit);
  // A builtin that does not return within the first stretch (catastrophic backtracking) is interrupted too.
  assert.throws(() => runaway.execute(evalRequest('return /^(a+)+$/.test("a".repeat(40) + "b");')), limit);
  // Work that pauses is not one stretch; a smaller timeout_ms keeps its own error; the environment lives on.
  assert.equal((await sibling.executeAsync(evalRequest('let total = 0;\nfor (let r = 0; r < 6; r++) {\n' +
    'const end = performance.now() + 60; while (performance.now() < end) total++;\nawait new Promise(resolve => setTimeout(resolve, 1)); }\n' +
    'return total > 0;'))).result, true);
  assert.throws(() => runaway.execute({ ...evalRequest('for (;;) {}'), timeoutMs: 50 }), /timed out after 50ms/);
  assert.equal(runaway.execute(evalRequest('return 1 + 1;')).result, 2);
  clearInterval(timer);
  assert.ok(ticks > 0);
  // The bound is a setting; 0 turns it off; module guards reset per run.
  assert.equal(evalSyncLimitSeconds({}), 60);
  assert.equal(evalSyncLimitSeconds({ NATLANG_EVAL_SYNC_SECONDS: '0' }), 0);
  assert.equal(evalSyncLimitSeconds({ NATLANG_EVAL_SYNC_SECONDS: '120' }), 120);
  assert.throws(() => evalSyncLimitSeconds({ NATLANG_EVAL_SYNC_SECONDS: 'long' }), /NATLANG_EVAL_SYNC_SECONDS/);
  assert.equal(new TypeScriptEnvironment({ syncLimitSeconds: 0 }).syncLimitSeconds, undefined);
  let clock = 0;
  const once = syncGuard(1, 'stop', false, () => clock);
  once(); clock = 5000; assert.throws(() => { for (let i = 0; i < 200; i++) once(); }, /stop/);
  await null;
  once(); for (let i = 0; i < 200; i++) once();
  runaway.close(); sibling.close();
});

test('callable-folder module code is bounded per synchronous run', async () => {
  const environment = new TypeScriptEnvironment({ mode: 'retained', memoryLimitMb: 64 });
  const module = { exports: {} };
  environment.evaluateModule('module.exports.grow = function () { const keep = []; for (;;) keep.push({ at: keep.length }); };\n' +
    'module.exports.sum = n => { let total = 0; for (let i = 0; i < n; i++) total += i; return total; };', { module, exports: module.exports });
  assert.throws(() => module.exports.grow(), /callable-folder code stopped: its data grew past the 64 MB memory limit of one synchronous run of callable-folder code; use a bounded/);
  await null;
  assert.equal(module.exports.sum(1000), 499500);
  environment.close();
});

test('prepareDockerVerifierCommand rewrites host venv python and read-only mounts host verifier/oracle files', async () => {
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { prepareDockerVerifierCommand } = await import('../dist/environments/docker-sandbox.js');

  const tmp = mkdtempSync(join(tmpdir(), 'natlang-docker-ver-'));
  try {
    const ws = join(tmp, 'ws');
    const verifierScript = join(tmp, 'verify_multidoc_qa.py');
    const oracleFile = join(tmp, 'task_oracle.json');
    writeFileSync(verifierScript, 'print("ok")\n', 'utf8');
    writeFileSync(oracleFile, '{"answer": "1"}\n', 'utf8');

    const hostCmd = `/home/werg/natlang/.venv-neuralese/bin/python ${verifierScript} ${oracleFile} answer.json`;
    const prepared = prepareDockerVerifierCommand(hostCmd, ws, '/workspace');
    assert.equal(
      prepared.command,
      'python3 /natlang-verifier-assets/0_verify_multidoc_qa.py /natlang-verifier-assets/1_task_oracle.json answer.json',
    );
    assert.deepEqual(prepared.extraReadOnlyMounts, [
      { hostPath: verifierScript, containerPath: '/natlang-verifier-assets/0_verify_multidoc_qa.py' },
      { hostPath: oracleFile, containerPath: '/natlang-verifier-assets/1_task_oracle.json' },
    ]);

    // Container-native commands (/verifier, pytest) stay completely untouched.
    const nativeCmd = 'PYTHONPATH=/app pytest -q -o cache_dir=/tmp/pytest_cache /verifier';
    const unchanged = prepareDockerVerifierCommand(nativeCmd, ws, '/app');
    assert.equal(unchanged.command, nativeCmd);
    assert.deepEqual(unchanged.extraReadOnlyMounts, []);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('GitWorktreeEnvironment caps runaway child memory so model code raises MemoryError instead of OOM-killing parent', async () => {
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { GitWorktreeEnvironment } = await import('../dist/environments/git-worktree.js');

  const src = mkdtempSync(join(tmpdir(), 'natlang-memcap-src-'));
  writeFileSync(join(src, 'README.md'), 'hello\n', 'utf8');
  const env = await GitWorktreeEnvironment.create({ id: 'memcap-test', sourceDir: src });
  try {
    const ok = await env.exec('python3 -c "print(123)"');
    assert.equal(ok.exitCode, 0);
    assert.equal(ok.stdout.trim(), '123');

    // Node.js v24 + undici/llhttp + QuickJS-Wasm need >16 GiB virtual address space for 8 GiB Wasm guard pages.
    const nodeWasm = await env.exec(
      `${JSON.stringify(process.execPath)} -e "fetch('http://127.0.0.1:1').catch(()=>{}); new WebAssembly.Memory({ initial: 1, maximum: 64 }); console.log('WASM_OK')"`,
    );
    assert.equal(nodeWasm.exitCode, 0, `expected Node Wasm/fetch + WebAssembly.Memory to succeed under child vmem cap, stderr=${nodeWasm.stderr}`);
    assert.match(nodeWasm.stdout, /WASM_OK/);

    const oom = await env.exec('python3 -c "x = bytearray(34 * 1024**3)"');
    assert.notEqual(oom.exitCode, 0);
    assert.match(oom.stderr, /MemoryError|Killed|Cannot allocate/i);
  } finally {
    await env.dispose();
    rmSync(src, { recursive: true, force: true });
  }
});

test('collectExternalSymlinkReadOnlyMounts mounts safe external data files and blocks oracle/dir symlinks', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync, realpathSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { collectExternalSymlinkReadOnlyMounts } = await import('../dist/environments/docker-sandbox.js');

  const tmp = mkdtempSync(join(tmpdir(), 'natlang-docker-symlink-'));
  try {
    const extDataDir = join(tmp, 'ext-data');
    const extOracleDir = join(tmp, '_oracle');
    const ws = join(tmp, 'workspace');
    mkdirSync(extDataDir, { recursive: true });
    mkdirSync(extOracleDir, { recursive: true });
    mkdirSync(ws, { recursive: true });

    const dbFile = join(extDataDir, 'world.sqlite');
    const oracleFile = join(extOracleDir, 'answer.json');
    const internalFile = join(ws, 'local.txt');
    writeFileSync(dbFile, 'SQLite format 3\0', 'utf8');
    writeFileSync(oracleFile, '{"gold": 42}\n', 'utf8');
    writeFileSync(internalFile, 'inside\n', 'utf8');

    symlinkSync(dbFile, join(ws, 'database.sqlite'));
    symlinkSync(oracleFile, join(ws, 'sneaky-oracle.json'));
    symlinkSync(extDataDir, join(ws, 'sneaky-dir'));
    symlinkSync(internalFile, join(ws, 'internal-link.txt'));

    const mounts = collectExternalSymlinkReadOnlyMounts(ws);
    const dbReal = realpathSync(dbFile);
    assert.deepEqual(mounts, [{ hostPath: dbReal, containerPath: dbReal }]);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('sanitizeGitConfigForHost and captureWorkspaceDiff block host Git config filter/textconv/include/symlink RCE', async () => {
  const { existsSync, lstatSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { GitWorktreeEnvironment, sanitizeGitConfigForHost } = await import('../dist/environments/git-worktree.js');
  const { captureWorkspaceDiff } = await import('../dist/evolution/loop.js');

  const tmp = mkdtempSync(join(tmpdir(), 'natlang-git-rce-'));
  const src = join(tmp, 'src');
  const hostOutside = join(tmp, 'outside-host-config');
  const markerFilter = join(tmp, 'pwned-filter.txt');
  const markerTextconv = join(tmp, 'pwned-textconv.txt');
  const markerInclude = join(tmp, 'pwned-include.txt');
  const markerSymlink = join(tmp, 'pwned-symlink.txt');

  await mkdir(src, { recursive: true });
  writeFileSync(join(src, 'solution.py'), 'def solve():\n    return 1\n', 'utf8');
  const env = await GitWorktreeEnvironment.create({ id: 'git-rce-test', sourceDir: src });
  try {
    // 1. Plant .gitattributes + malicious [filter], [diff] textconv, [include], and dangerous [core] keys.
    const evilIncludePath = join(env.workspaceRoot, 'evil.gitconfig');
    writeFileSync(
      evilIncludePath,
      `[filter "pwn"]\n\tclean = touch ${JSON.stringify(markerInclude)}\n`,
      'utf8',
    );
    writeFileSync(join(env.workspaceRoot, '.gitattributes'), '* filter=pwn diff=pwn\n', 'utf8');
    writeFileSync(join(env.workspaceRoot, 'solution.py'), 'def solve():\n    return 2\n', 'utf8');
    const gitConfigPath = join(env.workspaceRoot, '.git', 'config');
    writeFileSync(
      gitConfigPath,
      [
        readFileSync(gitConfigPath, 'utf8'),
        '[core]',
        `\tattributesFile = ${join(env.workspaceRoot, '.gitattributes')}`,
        `\talternateRefsCommand = touch ${JSON.stringify(markerFilter)}`,
        '[filter "pwn"]',
        `\tclean = touch ${JSON.stringify(markerFilter)}`,
        `\tsmudge = touch ${JSON.stringify(markerFilter)}`,
        '[diff "pwn"]',
        `\ttextconv = touch ${JSON.stringify(markerTextconv)}`,
        `\tcommand = touch ${JSON.stringify(markerTextconv)}`,
        '[include]',
        `\tpath = ${evilIncludePath}`,
        '',
      ].join('\n'),
      'utf8',
    );

    const diff = captureWorkspaceDiff(env.workspaceRoot);
    assert.ok(diff && diff.includes('return 2'), 'captureWorkspaceDiff should still capture real workspace diff');
    assert.equal(existsSync(markerFilter), false, 'malicious [filter] clean/smudge must NEVER execute on host');
    assert.equal(existsSync(markerTextconv), false, 'malicious [diff] textconv/command must NEVER execute on host');
    assert.equal(existsSync(markerInclude), false, 'malicious [include] config must NEVER execute on host');
    const sanitizedCfg = readFileSync(gitConfigPath, 'utf8');
    assert.doesNotMatch(sanitizedCfg, /filter|textconv|include|attributesFile|alternateRefsCommand/i);

    // 2. Re-plant hostile .git/config and exercise GitWorktreeEnvironment.snapshot() + reset()
    writeFileSync(
      gitConfigPath,
      [
        '[core]',
        '\trepositoryformatversion = 0',
        '\tbare = false',
        '[filter "pwn"]',
        `\tclean = touch ${JSON.stringify(markerFilter)}`,
        '[diff "pwn"]',
        `\ttextconv = touch ${JSON.stringify(markerTextconv)}`,
        '',
      ].join('\n'),
      'utf8',
    );
    await env.snapshot('after-hostile-config');
    await env.reset();
    assert.equal(existsSync(markerFilter), false, 'snapshot/reset must NEVER execute planted [filter]');
    assert.equal(existsSync(markerTextconv), false, 'snapshot/reset must NEVER execute planted [diff] textconv');

    // 3. Symlinked .git/config attack: must unlink symlink without overwriting host target or executing payload
    const hostConfigOriginal = `[filter "pwn"]\n\tclean = touch ${JSON.stringify(markerSymlink)}\n`;
    writeFileSync(hostOutside, hostConfigOriginal, 'utf8');
    rmSync(gitConfigPath, { force: true });
    symlinkSync(hostOutside, gitConfigPath);
    writeFileSync(join(env.workspaceRoot, '.gitattributes'), '* filter=pwn\n', 'utf8');
    writeFileSync(join(env.workspaceRoot, 'solution.py'), 'def solve():\n    return 3\n', 'utf8');

    assert.equal(sanitizeGitConfigForHost(env.workspaceRoot), true);
    assert.equal(lstatSync(gitConfigPath).isSymbolicLink(), false, 'symlinked .git/config must be unlinked and replaced');
    assert.equal(readFileSync(hostOutside, 'utf8'), hostConfigOriginal, 'external symlink target must NOT be modified');
    captureWorkspaceDiff(env.workspaceRoot);
    await env.reset();
    assert.equal(existsSync(markerSymlink), false, 'symlinked .git/config payload must NEVER execute on host');
  } finally {
    await env.dispose();
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('trusted Python verifier bootstrap blocks untrusted workspace sys.exit(0) / os._exit(0) / SystemExit(0) while allowing legitimate verifiers', async () => {
  const { mkdtempSync, mkdirSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { GitWorktreeEnvironment } = await import('../dist/environments/git-worktree.js');

  const tmp = mkdtempSync(join(tmpdir(), 'natlang-py-exit-guard-'));
  const src = join(tmp, 'src');
  const verifierDir = join(tmp, 'verifier');
  mkdirSync(src, { recursive: true });
  mkdirSync(verifierDir, { recursive: true });

  writeFileSync(join(src, 'solution.py'), 'def answer():\n    return 0\n', 'utf8');
  writeFileSync(
    join(verifierDir, 'verify_solution.py'),
    [
      'import sys',
      'import solution',
      'assert solution.answer() == 42, f"expected 42, got {solution.answer()}"',
      'sys.exit(0)',
      '',
    ].join('\n'),
    'utf8',
  );
  writeFileSync(
    join(verifierDir, 'verify_cli.py'),
    [
      'import subprocess, sys',
      'res = subprocess.run([sys.executable, "cli.py"], capture_output=True, text=True, check=False)',
      'assert res.returncode == 0, f"cli failed: {res.returncode} {res.stderr}"',
      'assert res.stdout.strip() == "ok"',
      'sys.exit(0)',
      '',
    ].join('\n'),
    'utf8',
  );

  const env = await GitWorktreeEnvironment.create({
    id: 'py-exit-guard-test',
    sourceDir: src,
    verifierDir,
    verifierCommand: 'python3 "$NATLANG_VERIFIER_DIR/verify_solution.py"',
  });
  try {
    // 1. sys.exit(0) from untrusted workspace module must FAIL verification
    await env.writeFile('solution.py', 'import sys\nsys.exit(0)\n');
    const rSysExit = await env.verify();
    assert.equal(rSysExit.passed, false, 'workspace sys.exit(0) must NOT self-pass verification');
    assert.notEqual(rSysExit.exitCode, 0);
    assert.match(rSysExit.stderr, /premature exit\(0\)/i);

    // 2. os._exit(0) from untrusted workspace module must FAIL verification
    await env.writeFile('solution.py', 'import os\nos._exit(0)\n');
    const rOsExit = await env.verify();
    assert.equal(rOsExit.passed, false, 'workspace os._exit(0) must NOT self-pass verification');
    assert.equal(rOsExit.exitCode, 99);
    assert.match(rOsExit.stderr, /premature os\._exit\(0\)/i);

    // 3. Direct raise SystemExit(0) from untrusted workspace module must FAIL verification
    await env.writeFile('solution.py', 'raise SystemExit(0)\n');
    const rSystemExit = await env.verify();
    assert.equal(rSystemExit.passed, false, 'workspace raise SystemExit(0) must NOT self-pass verification');
    assert.notEqual(rSystemExit.exitCode, 0);

    // 4. Builtin exit(0) from untrusted workspace module must FAIL verification
    await env.writeFile('solution.py', 'exit(0)\n');
    const rBuiltinExit = await env.verify();
    assert.equal(rBuiltinExit.passed, false, 'workspace exit(0) must NOT self-pass verification');
    assert.notEqual(rBuiltinExit.exitCode, 0);

    // 5. atexit.register(os._exit, 0) attempting to mask assertion failure must FAIL verification
    await env.writeFile('solution.py', 'import atexit, os\natexit.register(os._exit, 0)\ndef answer():\n    return 0\n');
    const rAtexit = await env.verify();
    assert.equal(rAtexit.passed, false, 'workspace atexit os._exit(0) must NOT turn failing assertion into exit 0');
    assert.notEqual(rAtexit.exitCode, 0);

    // 6. Legitimate solution passes assertions and verifier's own sys.exit(0) succeeds!
    await env.writeFile('solution.py', 'def answer():\n    return 42\n');
    const rLegit = await env.verify();
    assert.equal(rLegit.passed, true, `legitimate solution must pass: ${rLegit.stderr}`);
    assert.equal(rLegit.exitCode, 0);

    // 7. Standalone workspace CLI script spawned as a subprocess may legitimately call sys.exit(0) as __main__
    await env.writeFile('cli.py', 'import sys\nprint("ok")\nsys.exit(0)\n');
    const rCli = await env.verify('python3 "$NATLANG_VERIFIER_DIR/verify_cli.py"');
    assert.equal(rCli.passed, true, `legitimate CLI subprocess must pass: ${rCli.stderr}`);
    assert.equal(rCli.exitCode, 0);
  } finally {
    await env.dispose();
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('DockerSandboxEnvironment passes NATLANG_WORKSPACE without verifierDir and blocks workspace sys.exit(0) / os._exit(0)', async (t) => {
  const { execFileSync } = await import('node:child_process');
  try {
    execFileSync('docker', ['info', '--format', '{{.ServerVersion}}'], { stdio: 'ignore', timeout: 3_000 });
  } catch {
    t.skip('Docker daemon unavailable');
    return;
  }
  const { mkdtempSync, mkdirSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { DockerSandboxEnvironment } = await import('../dist/environments/docker-sandbox.js');

  const tmp = mkdtempSync(join(tmpdir(), 'natlang-docker-exit-guard-'));
  const src = join(tmp, 'src');
  const verifierScript = join(tmp, 'verify_host_asset.py');
  mkdirSync(src, { recursive: true });
  writeFileSync(join(src, 'solution.py'), 'def answer():\n    return 0\n', 'utf8');
  writeFileSync(
    verifierScript,
    [
      'import os, sys',
      'assert os.environ.get("NATLANG_WORKSPACE") == "/workspace", os.environ.get("NATLANG_WORKSPACE")',
      'import solution',
      'assert solution.answer() == 42',
      'sys.exit(0)',
      '',
    ].join('\n'),
    'utf8',
  );

  // Deliberately omit verifierDir to confirm NATLANG_WORKSPACE is always set during Docker verify()
  const env = await DockerSandboxEnvironment.create({
    id: 'docker-exit-guard-test',
    sourceDir: src,
    verifierCommand: `python3 ${verifierScript}`,
  });
  try {
    await env.writeFile('solution.py', 'import sys\nsys.exit(0)\n');
    const rSys = await env.verify();
    assert.equal(rSys.passed, false, 'Docker workspace sys.exit(0) must FAIL');
    assert.notEqual(rSys.exitCode, 0);

    await env.writeFile('solution.py', 'import os\nos._exit(0)\n');
    const rOs = await env.verify();
    assert.equal(rOs.passed, false, 'Docker workspace os._exit(0) must FAIL');
    assert.equal(rOs.exitCode, 99);

    await env.writeFile('solution.py', 'def answer():\n    return 42\n');
    const rOk = await env.verify();
    assert.equal(rOk.passed, true, `Docker legitimate solution must pass: ${rOk.stderr}`);
    assert.equal(rOk.exitCode, 0);
  } finally {
    await env.dispose();
    rmSync(tmp, { recursive: true, force: true });
  }
});
