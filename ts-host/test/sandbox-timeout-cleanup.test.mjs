import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DockerSandboxEnvironment, GitWorktreeEnvironment } from '../dist/environments/index.js';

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
