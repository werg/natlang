import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkEvalFields } from '../dist/compiler/eval-check.js';
import { natlangDeclaration } from '../dist/compiler/project.js';
import { parseModule, parseNatlang, PATH_ONLY, primaryModuleCallable } from '../dist/runtime/loader.js';
import { itemValue } from '../dist/runtime/callable.js';
import { nodePlatform } from '../dist/platform/node.js';
import { DockerSandboxEnvironment, GitWorktreeEnvironment, resolveWorkspacePath } from '../dist/environments/index.js';

function hasDocker() {
  try {
    execFileSync('docker', ['info'], { stdio: 'ignore', timeout: 5_000 });
    return true;
  } catch {
    return false;
  }
}

function listNatlangSandboxContainers() {
  const out = execFileSync('docker', ['ps', '-a', '--filter', 'name=natlang-sbx-', '--format', '{{.Names}}'], {
    encoding: 'utf8',
    timeout: 5_000,
  });
  return out
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

test('GitWorktreeEnvironment kills entire child process group on timeout', async () => {
  const src = mkdtempSync(join(tmpdir(), 'natlang-gw-timeout-'));
  writeFileSync(join(src, 'marker.txt'), 'ok\n', 'utf8');
  const env = await GitWorktreeEnvironment.create({ sourceDir: src });
  try {
    const markerFile = join(env.workspaceRoot, 'leaked.txt');
    const res = await env.exec(
      `sh -c 'sleep 1; echo LEAKED > "${markerFile}"'`,
      { timeoutMs: 250 },
    );
    assert.equal(res.timedOut, true);
    assert.equal(res.exitCode, 124);
    await new Promise((r) => setTimeout(r, 1_300));
    const files = await env.listFiles();
    assert.ok(!files.includes('leaked.txt'), 'timed-out grandchild should not survive to write leaked.txt');
  } finally {
    await env.dispose();
    rmSync(src, { recursive: true, force: true });
  }
});

test('GitWorktreeEnvironment.writeFile teaches exact fix when passed an exec result object or [object Object]', async () => {
  const src = mkdtempSync(join(tmpdir(), 'natlang-gw-writefile-'));
  writeFileSync(join(src, 'seed.txt'), 'ok\n', 'utf8');
  const env = await GitWorktreeEnvironment.create({ sourceDir: src });
  try {
    await assert.rejects(
      () => env.writeFile('out.txt', /** @type {any} */ ({ exitCode: 0, stdout: '42\n', stderr: '' })),
      /pass result\.stdout instead/,
    );
    await assert.rejects(
      () => env.writeFile('out.txt', '[object Object]'),
      /received "\[object Object\]"/,
    );
    await env.writeFile('out.txt', '42\n');
    const text = await env.readFile('out.txt');
    assert.equal(text, '42\n');
  } finally {
    await env.dispose();
    rmSync(src, { recursive: true, force: true });
  }
});

test('DockerSandboxEnvironment force-removes named container on timeout and disables container json logs', { skip: !hasDocker() }, async () => {
  const images = execFileSync('docker', ['images', '--format', '{{.Repository}}:{{.Tag}}'], {
    encoding: 'utf8',
    timeout: 5_000,
  })
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  const image = images.find((img) => img === 'natlang-swe-py312:latest') ?? images.find((img) => !img.includes('<none>'));
  if (!image) return;

  const before = new Set(listNatlangSandboxContainers());
  const src = mkdtempSync(join(tmpdir(), 'natlang-docker-timeout-'));
  writeFileSync(join(src, 'hello.txt'), 'hi\n', 'utf8');
  const env = await DockerSandboxEnvironment.create({
    sourceDir: src,
    image,
    containerWorkdir: '/app',
  });
  try {
    const res = await env.exec('while true; do echo spam; done', { timeoutMs: 500 });
    assert.equal(res.timedOut, true);
    assert.equal(res.exitCode, 124);
    const after = listNatlangSandboxContainers().filter((n) => !before.has(n));
    assert.deepEqual(after, [], `Expected no orphaned natlang-sbx containers after timeout, found: ${after.join(', ')}`);
  } finally {
    await env.dispose();
    rmSync(src, { recursive: true, force: true });
  }
});

test('GitWorktreeEnvironment supports chmod, mkdir, exists, and clean ENOENT teaching errors', async () => {
  const src = mkdtempSync(join(tmpdir(), 'natlang-gw-fs-'));
  writeFileSync(join(src, 'seed.txt'), 'ok\n', 'utf8');
  const env = await GitWorktreeEnvironment.create({ sourceDir: src });
  try {
    const svc = env.asNatlangService();
    assert.equal(await svc.exists('missing.sh'), false);
    await assert.rejects(
      () => svc.readFile('missing.sh'),
      (err) => {
        const msg = String(err instanceof Error ? err.message : err);
        assert.match(msg, /does not exist yet/);
        assert.doesNotMatch(msg, /natlang-env-/);
        return true;
      },
    );
    await svc.mkdir('nested/bin');
    await svc.writeFile('nested/bin/run.sh', '#!/bin/sh\necho hi\n');
    assert.equal(await svc.exists('nested/bin/run.sh'), true);
    const r1 = await svc.chmod('nested/bin/run.sh', '+x');
    assert.equal(r1.mode, 0o755);
    assert.equal(statSync(join(env.workspaceRoot, 'nested/bin/run.sh')).mode & 0o777, 0o755);
    const r2 = await svc.chmod('nested/bin/run.sh', '700');
    assert.equal(r2.mode, 0o700);
    assert.equal(statSync(join(env.workspaceRoot, 'nested/bin/run.sh')).mode & 0o777, 0o700);
  } finally {
    await env.dispose();
    rmSync(src, { recursive: true, force: true });
  }
});

test('checkEvalFields teaches template-literal escaping when bash/cmake ${var} triggers unbound-name', () => {
  const diags = checkEvalFields('const script = `#!/bin/bash\\necho ${keep}\\n`;', {
    types: {},
    inputs: [],
    locals: [],
    captures: [],
    imports: [],
  });
  const unbound = diags.find((d) => d.code === 'unbound-name');
  assert.ok(unbound, 'expected unbound-name diagnostic for ${keep} in template literal');
  assert.match(unbound.message, /template literal/);
  assert.match(unbound.message, /\\\$\{keep\}/);
});

test('GitWorktreeEnvironment.writeFile accepts object/string[] forms and auto-chmods shebang scripts', async () => {
  const src = mkdtempSync(join(tmpdir(), 'natlang-gw-shebang-'));
  writeFileSync(join(src, 'seed.txt'), 'ok\n', 'utf8');
  const env = await GitWorktreeEnvironment.create({ sourceDir: src });
  try {
    const svc = env.asNatlangService();
    const r1 = await svc.writeFile({ path: 'bin/deploy.sh', content: ['#!/usr/bin/env bash', 'echo deployed', ''] });
    assert.deepEqual(r1, { ok: true, path: 'bin/deploy.sh' });
    assert.equal(await svc.readFile('bin/deploy.sh'), '#!/usr/bin/env bash\necho deployed\n');
    // Shebang scripts are automatically executable (0o755) without needing a separate chmod call.
    assert.equal(statSync(join(env.workspaceRoot, 'bin/deploy.sh')).mode & 0o777, 0o755);

    const r2 = await svc.writeFile('notes.txt', ['line1', 'line2']);
    assert.deepEqual(r2, { ok: true, path: 'notes.txt' });
    assert.equal(await svc.readFile('notes.txt'), 'line1\nline2');
    // Plain non-shebang files do not get execute bits added.
    assert.equal(statSync(join(env.workspaceRoot, 'notes.txt')).mode & 0o111, 0);

    // Reversed writeFile(content, path) with newlines or huge path teaches the exact fix instead of ENAMETOOLONG.
    await assert.rejects(
      () => svc.writeFile('#!/bin/bash\necho hi\n', 'run.sh'),
      /pass the short file path first/,
    );
  } finally {
    await env.dispose();
    rmSync(src, { recursive: true, force: true });
  }
});

test('checkEvalFields teaches qualified module helper call on bare export name or direct module invocation', () => {
  const scope = {
    types: {},
    inputs: [],
    locals: [],
    captures: [],
    imports: [
      {
        name: 'sudoGroup',
        params: [],
        returns: 'unknown',
        async: false,
        kind: 'module',
        children: [
          {
            name: 'sudoGroupPlan',
            params: [{ name: 'user', type: 'string' }],
            returns: 'string',
            async: false,
            kind: 'TypeScript',
            children: [],
          },
        ],
      },
    ],
  };
  const d1 = checkEvalFields('const cmd = sudoGroupPlan("alice");', scope);
  assert.match(d1.find((d) => d.code === 'unbound-name')?.message ?? '', /call sudoGroup\.sudoGroupPlan\(\.\.\.\) instead/);

  const d2 = checkEvalFields('const cmd = sudoGroup("alice");', scope);
  assert.match(d2.find((d) => d.code === 'callable-scope')?.message ?? '', /sudoGroup is a helper module, not a function; call one of its exports instead: sudoGroup\.sudoGroupPlan\(\.\.\.\)/);
});

test('helper module with same-named function export is directly callable and preserves named property', () => {
  const mod = parseModule(
    'pythonScriptCommand.ts',
    'export function pythonScriptCommand(path: string): string { return `python3 ${path}`; }\n',
    {},
    PATH_ONLY,
  );
  const primary = primaryModuleCallable(mod);
  assert.equal(primary?.exportName, 'pythonScriptCommand');

  const decl = natlangDeclaration({
    ...parseNatlang('run.nl', '---\nargs: {}\nreturns: string\n---\nrun', {}, PATH_ONLY),
    codebase: { pythonScriptCommand: mod },
  }, '@natlang/runtime');
  assert.match(decl, /readonly pythonScriptCommand: \(\(path: string\) => string\) & \{ readonly pythonScriptCommand: \(path: string\) => string \}/);

  const scope = {
    types: {},
    inputs: [],
    locals: [],
    captures: [],
    imports: [
      {
        name: 'pythonScriptCommand',
        params: [{ name: 'path', type: 'string' }],
        returns: 'string',
        async: false,
        kind: 'TypeScript',
        children: [
          {
            name: 'pythonScriptCommand',
            params: [{ name: 'path', type: 'string' }],
            returns: 'string',
            async: false,
            kind: 'TypeScript',
            children: [],
          },
        ],
      },
    ],
  };
  assert.deepEqual(checkEvalFields('const a = pythonScriptCommand("run.py"); const b = pythonScriptCommand.pythonScriptCommand("run.py");', scope), []);

  const platform = nodePlatform();
  const value = itemValue(mod, { pythonScriptCommand: mod }, undefined, platform);
  assert.equal(typeof value, 'function');
  assert.equal(value('run.py'), 'python3 run.py');
  assert.equal(value.pythonScriptCommand('run.py'), 'python3 run.py');
});

test('resolveWorkspacePath allows ..hidden files and blocks dangling symlinks escaping root', () => {
  const root = mkdtempSync(join(tmpdir(), 'natlang-sec-root-'));
  const outside = mkdtempSync(join(tmpdir(), 'natlang-sec-out-'));
  try {
    const allowed = resolveWorkspacePath(root, '..hidden');
    assert.equal(allowed.rel, '..hidden');
    assert.throws(() => resolveWorkspacePath(root, '../escape.txt'), /escapes workspace root/);

    const dangling = join(root, 'escape-link');
    symlinkSync(join(outside, 'nonexistent-target.txt'), dangling);
    assert.throws(() => resolveWorkspacePath(root, 'escape-link'), /escapes workspace root/);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

test('GitWorktreeEnvironment and DockerSandboxEnvironment reject empty path and reversed array writeFile cleanly', async () => {
  const src = mkdtempSync(join(tmpdir(), 'natlang-env-wf-'));
  writeFileSync(join(src, 'seed.txt'), 'ok\n', 'utf8');
  const gw = await GitWorktreeEnvironment.create({ sourceDir: src });
  const dk = await DockerSandboxEnvironment.create({ sourceDir: src, containerWorkdir: '/app' });
  try {
    for (const env of [gw, dk]) {
      await assert.rejects(() => env.writeFile('', 'hi'), /requires a non-empty file path/);
      await assert.rejects(() => env.writeFile(/** @type {any} */ ({ content: 'hi' })), /requires a non-empty path/);
      await assert.rejects(() => env.writeFile(/** @type {any} */ (['line1', 'line2']), 'out.txt'), /received an array as the path argument/);
    }
  } finally {
    await gw.dispose();
    await dk.dispose();
    rmSync(src, { recursive: true, force: true });
  }
});

test('checkEvalFields handles template-literal helper calls, shadowed local TS2349, and submodule-only modules', () => {
  const scope = {
    types: {},
    inputs: [],
    locals: [],
    captures: [],
    imports: [
      {
        name: 'sudoGroup',
        params: [],
        returns: 'unknown',
        async: false,
        kind: 'module',
        children: [
          {
            name: 'sudoGroupPlan',
            params: [{ name: 'user', type: 'string' }],
            returns: 'string',
            async: false,
            kind: 'TypeScript',
            children: [],
          },
        ],
      },
      {
        name: 'domainPkg',
        params: [],
        returns: 'unknown',
        async: false,
        kind: 'module',
        children: [
          {
            name: 'helpers',
            params: [],
            returns: 'unknown',
            async: false,
            kind: 'module',
            children: [
              {
                name: 'runCheck',
                params: [],
                returns: 'string',
                async: false,
                kind: 'TypeScript',
                children: [],
              },
            ],
          },
        ],
      },
    ],
  };

  // Direct call to a known helper export inside a template literal teaches qualified helper call, not shell escaping.
  const dTpl = checkEvalFields('const msg = `Result: ${sudoGroupPlan("alice")}`;', scope);
  assert.match(dTpl.find((d) => d.code === 'unbound-name')?.message ?? '', /call sudoGroup\.sudoGroupPlan\(\.\.\.\) instead/);

  // Shadowed local variable with the same name as a helper module must NOT emit a misleading helper-module diagnostic.
  const dShadow = checkEvalFields('function test() { const sudoGroup = { x() { return 1; } }; sudoGroup(); }', scope);
  assert.equal(dShadow.some((d) => d.code === 'callable-scope'), false);

  // Module containing only submodules still emits a helpful callable-scope diagnostic listing its submodule exports.
  const dSub = checkEvalFields('domainPkg();', scope);
  assert.match(dSub.find((d) => d.code === 'callable-scope')?.message ?? '', /domainPkg is a helper module.*domainPkg\.helpers/);
});
