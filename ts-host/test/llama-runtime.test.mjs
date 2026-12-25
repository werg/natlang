import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { discoverLlamaRuntime, inspectLlamaServer, installManagedLlamaRuntime,
  isCompatibleLlamaVersion } from '../dist/model/index.js';
import { LLAMA_RUNTIME_RELEASE } from '../dist/llama/runtime-release.js';

// the pinned release's own build boundary (it moves with every `update_llama_runtime.mjs --fork`)
const MINIMUM_BUILD = LLAMA_RUNTIME_RELEASE.compatible.minimumBuild;

function fakeServer(path, version = '0.8.0', build = MINIMUM_BUILD) {
  writeFileSync(path, `#!${process.execPath}\nconsole.log('version: ${version} (build ${build}, commit b29c606e2)');\n`);
  chmodSync(path, 0o755);
}

test('llama.cpp compatibility checks version and build boundaries', () => {
  assert.equal(isCompatibleLlamaVersion('0.8.0', MINIMUM_BUILD), true);
  assert.equal(isCompatibleLlamaVersion('0.8.0-dev', MINIMUM_BUILD), true);
  assert.equal(isCompatibleLlamaVersion('0.8.0', MINIMUM_BUILD - 1), false);
  assert.equal(isCompatibleLlamaVersion('0.5.0', 11146), false, 'llama.cpp before b11938 cannot load LFM3');
  assert.equal(isCompatibleLlamaVersion('0.9.0', 20000), false);
});

test('runtime discovery validates explicit and PATH executables', () => {
  const root = mkdtempSync(join(tmpdir(), 'natlang-llama-discovery-'));
  const compatible = join(root, 'llama-server'), old = join(root, 'old-server');
  fakeServer(compatible); fakeServer(old, '0.3.9', 9000);
  const found = discoverLlamaRuntime({ ...process.env, PATH: root, NATLANG_RUNTIME_HOME: join(root, 'managed') });
  assert.equal(found.selected?.path, compatible);
  assert.equal(found.selected?.source, 'path');
  const explicitOld = discoverLlamaRuntime({ ...process.env, NATLANG_LLAMA_SERVER: old,
    NATLANG_RUNTIME_HOME: join(root, 'managed') });
  assert.equal(explicitOld.selected?.path, old, 'an explicitly chosen older build is used');
  assert.match(explicitOld.selected?.reason ?? '', /chosen explicitly/);
  assert.equal(explicitOld.candidates[0]?.compatible, false);
  const broken = join(root, 'broken'); writeFileSync(broken, `#!${process.execPath}\nconsole.log('nonsense');\n`); chmodSync(broken, 0o755);
  assert.equal(discoverLlamaRuntime({ ...process.env, NATLANG_LLAMA_SERVER: broken, NATLANG_RUNTIME_HOME: join(root, 'managed') }).selected, null);
  assert.match(inspectLlamaServer(old, 'explicit').reason, /needs/);
});

test('managed runtime downloads, verifies, extracts, and is rediscovered', { skip: process.platform === 'win32' }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'natlang-llama-install-'));
  const payload = join(root, 'payload'), binaryDirectory = join(payload, 'build', 'bin');
  mkdirSync(binaryDirectory, { recursive: true }); fakeServer(join(binaryDirectory, 'llama-server'), '0.4.1', 10964);
  const archive = join(root, 'runtime.tar.gz');
  execFileSync('tar', ['-czf', archive, '-C', payload, '.']);
  const bytes = readFileSync(archive), sha256 = createHash('sha256').update(bytes).digest('hex');
  const server = createServer((_request, response) => { response.writeHead(200, { 'content-length': bytes.length }); response.end(bytes); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  const release = { version: '0.4.1', build: 10964, commit: 'b29c606e2',
    compatible: { minimumVersion: '0.4.1', maximumVersionExclusive: '0.5.0', minimumBuild: 10964 },
    artifacts: [{ key: 'fixture', platform: process.platform, arch: process.arch, backend: 'cpu', archive: 'tar.gz',
      url: `http://127.0.0.1:${address.port}/runtime.tar.gz`, bytes: bytes.length, sha256 }] };
  const environment = { ...process.env, PATH: '', NATLANG_RUNTIME_HOME: join(root, 'managed') };
  try {
    const installed = await installManagedLlamaRuntime({ environment, release });
    assert.equal(installed.source, 'managed'); assert.equal(installed.compatible, true);
    const discovered = discoverLlamaRuntime(environment, release);
    assert.equal(discovered.selected?.source, 'managed');
    assert.equal(discovered.selected?.path, installed.path);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('CLI setup never downloads without consent in a noninteractive process', () => {
  const root = mkdtempSync(join(tmpdir(), 'natlang-llama-consent-'));
  const cli = new URL('../dist/cli/main.js', import.meta.url);
  const result = spawnSync(process.execPath, [cli.pathname, 'setup'], {
    env: { ...process.env, PATH: '', NATLANG_RUNTIME_HOME: root, NATLANG_HOME: join(root, 'data'),
      NATLANG_CONFIG_HOME: join(root, 'config') },
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10000,
  });
  assert.equal(result.status, 3, 'the runtime is unavailable');
  assert.match(result.stderr, /without a terminal natlang cannot ask first/);
  assert.match(result.stderr, /natlang setup --yes/, 'the error names the command that proceeds');
  assert.equal(discoverLlamaRuntime({ ...process.env, PATH: '', NATLANG_RUNTIME_HOME: root }).selected, null);
});

test('the in-page engine is the managed runtime fork commit compiled to WebAssembly', async () => {
  // scripts/update_llama_runtime.mjs --fork natlang-bNNNN vendors both from one release; a pin bump without the browser
  // build fails here, so the page never runs older server code than the CLI (docs/ENGINE_PARITY.md).
  const { LLAMA_RUNTIME_RELEASE } = await import('../dist/llama/runtime-release.js');
  const { LLAMA_FORK_SOURCE } = await import('../dist/llama/fork-source.js');
  const provenance = JSON.parse(readFileSync(new URL('../vendor/wllama/provenance.json', import.meta.url), 'utf8'));
  assert.equal(provenance.schema, 'natlang.wllama-vendor/2');
  assert.ok(LLAMA_FORK_SOURCE.commit.startsWith(LLAMA_RUNTIME_RELEASE.commit), 'source build and release pin one commit');
  const releaseTag = LLAMA_RUNTIME_RELEASE.artifacts[0]?.url.match(/\/releases\/download\/([^/]+)\//)?.[1]
    ?? `natlang-b${LLAMA_RUNTIME_RELEASE.build}`;
  assert.equal(provenance.llama_cpp.release, releaseTag,
    `vendored wllama is from ${provenance.llama_cpp.release}, the runtime pins ${releaseTag}: rerun scripts/update_llama_runtime.mjs`);
  for (const artifact of LLAMA_RUNTIME_RELEASE.artifacts) {
    assert.ok(artifact.url.includes(`/releases/download/${provenance.llama_cpp.release}/`),
      `artifact ${artifact.key} must come from release ${provenance.llama_cpp.release}`);
  }
  assert.ok(LLAMA_FORK_SOURCE.commit.startsWith(provenance.llama_cpp.commit));
  for (const [path, sha256] of Object.entries(provenance.sha256))
    assert.equal(createHash('sha256').update(readFileSync(new URL(`../vendor/${path}`, import.meta.url))).digest('hex'), sha256, path);
});

test('the CUDA compiler is found off PATH and a GPU-less server is named on a GPU machine', async () => {
  const { cudaCompiler, cpuOnlyNotice, hasNvidiaGpu } = await import('../dist/llama/runtime.js');
  const { nodeLlamaHost } = await import('../dist/llama/node.js');
  const root = mkdtempSync(join(tmpdir(), 'natlang-llama-cuda-'));
  mkdirSync(join(root, 'cuda', 'bin'), { recursive: true });
  writeFileSync(join(root, 'cuda', 'bin', 'nvcc'), '');
  assert.equal(cudaCompiler({ PATH: join(root, 'empty'), CUDA_HOME: join(root, 'cuda') }), join(root, 'cuda', 'bin', 'nvcc'));
  const devices = (name, listed) => {
    const path = join(root, name);
    writeFileSync(path, `#!${process.execPath}\nconsole.log(${JSON.stringify(listed)});\n`);
    chmodSync(path, 0o755);
    return path;
  };
  const host = nodeLlamaHost(process.env);
  const cpu = devices('cpu-server', 'Available devices:\n  (none)');
  const gpu = devices('gpu-server', 'Available devices:\n  CUDA0: NVIDIA GB10 (122000 MiB, 100000 MiB free)');
  assert.equal(cpuOnlyNotice(host, gpu), null);
  if (hasNvidiaGpu()) assert.match(cpuOnlyNotice(host, cpu), /runs on the CPU.*natlang runtime build/s);
  else assert.equal(cpuOnlyNotice(host, cpu), null);
});
