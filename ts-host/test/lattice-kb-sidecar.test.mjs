import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  LATTICE_STATE_RELATIVE_PATH,
  LatticeKbSidecarClient,
  ProjectKbStore,
  buildExperienceKbSource,
  latticeStatePath,
  mergeArenaLattices,
  openProjectKb,
  openUnifiedMemory,
  resetLatticeKbProbeCache,
  resolveLatticeKbConfig,
} from '../dist/index.js';
import { evolveCommand } from '../dist/cli/evolve.js';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..', '..');
const pythonBin = join(repoRoot, '.venv-neuralese', 'bin', 'python');
const sidecarScript = join(repoRoot, 'scripts', 'neuralese_data', 'serve_lattice_kb_sidecar.py');

async function findFreePort() {
  return await new Promise((resolvePort, reject) => {
    const srv = createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolvePort(port));
    });
    srv.on('error', reject);
  });
}

async function startLiveSidecar() {
  const port = await findFreePort();
  const url = `http://127.0.0.1:${port}`;
  const proc = spawn(
    pythonBin,
    [sidecarScript, '--host', '127.0.0.1', '--port', String(port), '--torch-threads', '1'],
    {
      cwd: repoRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONUNBUFFERED: '1' },
    },
  );
  let stderr = '';
  proc.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });

  const deadline = Date.now() + 20_000;
  let healthy = false;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(`Lattice sidecar exited early (${proc.exitCode}): ${stderr}`);
    }
    try {
      const resp = await fetch(`${url}/health`);
      if (resp.ok) {
        healthy = true;
        break;
      }
    } catch {
      // retry until up
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  if (!healthy) {
    proc.kill('SIGTERM');
    throw new Error(`Lattice sidecar failed to become healthy within 20s: ${stderr}`);
  }
  return {
    url,
    stop: async () => {
      proc.kill('SIGTERM');
      await new Promise((r) => {
        proc.once('exit', () => r());
        setTimeout(() => {
          try { proc.kill('SIGKILL'); } catch {}
          r();
        }, 3000);
      });
    },
  };
}

function makeTempDomain(baseDir, name) {
  const dir = join(baseDir, name);
  mkdirSync(join(dir, 'packages', 'core-tools'), { recursive: true });
  writeFileSync(
    join(dir, 'natlang.json'),
    JSON.stringify({ name: '@natlang/domain-software-engineering', version: '0.1.0', domain: 'software-engineering' }, null, 2),
  );
  writeFileSync(
    join(dir, 'packages', 'core-tools', 'natlang.json'),
    JSON.stringify(
      {
        name: 'core-tools',
        version: '0.1.0',
        description: 'Core engineering helpers',
        domainPackage: { id: 'core-tools', domain: 'software-engineering', tags: ['core'] },
      },
      null,
      2,
    ),
  );
  writeFileSync(
    join(dir, 'packages', 'core-tools', 'helpers.ts'),
    '/** Format a short diagnostic line. */\nexport function formatCheck(label: string, ok: boolean): string { return `${label}:${ok ? "ok" : "fail"}`; }\n',
  );
  return dir;
}

test('resolveLatticeKbConfig respects explicit disable and offline test hermeticity', async () => {
  resetLatticeKbProbeCache();
  assert.equal(resolveLatticeKbConfig(undefined, { NATLANG_LATTICE_KB_URL: '0' }), undefined);
  assert.equal(resolveLatticeKbConfig(undefined, { NATLANG_LATTICE_KB_DISABLE: '1' }), undefined);
  assert.equal(
    resolveLatticeKbConfig(undefined, { NATLANG_LATTICE_KB_URL: 'http://127.0.0.1:9999/' })?.url,
    'http://127.0.0.1:9999',
  );

  // Offline / unreachable sidecar must cleanly fall back to hybrid-fallback without throwing
  const tmp = mkdtempSync(join(tmpdir(), 'natlang-lattice-offline-'));
  try {
    const store = openProjectKb(tmp, { lattice: { url: 'http://127.0.0.1:1', timeoutMs: 200 } });
    store.curate({
      action: 'ADD_NEW',
      scope: 'domain:software-engineering',
      kind: 'repair',
      text: 'Use cmake --build build after configuring with cmake -S . -B build.',
    });
    const res = await store.retrieveAsync({ query: 'cmake build directory configuration', domain: 'software-engineering' });
    assert.equal(res.retrievalMode, 'hybrid-fallback');
    assert.ok(res.hits.length >= 1);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('live Shared Graded Lattice KB sidecar (v4): ProjectKbStore, buildExperienceKbSource, and multi-arena evolve promote pushdown merge', async () => {
  assert.ok(existsSync(pythonBin), `Missing venv python at ${pythonBin}`);
  const sidecar = await startLiveSidecar();
  const tmp = mkdtempSync(join(tmpdir(), 'natlang-lattice-e2e-'));
  const prevUrl = process.env.NATLANG_LATTICE_KB_URL;

  try {
    process.env.NATLANG_LATTICE_KB_URL = sidecar.url;
    const client = new LatticeKbSidecarClient({ url: sidecar.url });
    const health = await client.health();
    assert.equal(health.ok, true);
    assert.ok(health.rssMb < 2048, `Expected RSS < 2048 MB, got ${health.rssMb}`);

    // 1. ProjectKbStore.curateAsync + retrieveAsync through live DifferentiableLatticeMemory
    const domRoot = makeTempDomain(tmp, 'live-se');
    const store = new ProjectKbStore(domRoot, { lattice: { url: sidecar.url } });
    const c1 = await store.curateAsync({
      action: 'ADD_NEW',
      scope: 'pkg:core-tools',
      kind: 'repair',
      text: 'Nginx reverse proxy WebSocket upgrade: set proxy_http_version 1.1 and headers Upgrade and Connection upgrade.',
      taskIds: ['task_nginx'],
      sourceGroups: ['grp_nginx'],
    });
    assert.equal(c1.latticeSynced, true);
    const c2 = await store.curateAsync({
      action: 'ADD_NEW',
      scope: 'pkg:core-tools',
      kind: 'repair',
      text: 'PostgreSQL EXPLAIN ANALYZE: check sequential scans on large tables and add composite B-tree index on filter + sort columns.',
      taskIds: ['task_pg'],
      sourceGroups: ['grp_pg'],
    });
    assert.equal(c2.latticeSynced, true);
    assert.ok(existsSync(latticeStatePath(domRoot)), `Expected ${LATTICE_STATE_RELATIVE_PATH} to be persisted`);

    const ret = await store.retrieveAsync({
      query: 'Fix Nginx WebSocket reverse proxy upgrade headers',
      domain: 'software-engineering',
      activePackages: ['core-tools'],
      topK: 4,
    });
    assert.equal(ret.retrievalMode, 'lattice');
    assert.ok(ret.hits.length >= 1);
    assert.equal(ret.hits[0].recordId, c1.recordId);
    assert.ok(ret.latticeTelemetry);
    assert.equal(ret.latticeTelemetry.latticeHit, true);
    assert.ok(ret.latticeTelemetry.activeNodes > 0);
    assert.ok(ret.latticeTelemetry.kbHitRate > 0);

    // 2. buildExperienceKbSource routes runtime retrieval to the live Lattice sidecar
    const expSource = buildExperienceKbSource(store.entries(), {
      domain: 'software-engineering',
      activePackages: ['core-tools'],
      projectRoot: domRoot,
      lattice: { url: sidecar.url },
    });
    assert.ok(expSource);
    const expHits = await expSource.retrieve({
      siteId: 'kernel/solve.nl',
      queryText: 'PostgreSQL slow sequential scan composite B-tree index EXPLAIN ANALYZE',
      topK: 3,
    });
    assert.ok(expHits.length >= 1);
    assert.equal(expHits[0].recordId, c2.recordId);

    // 3. Multi-arena evolve promote (alpha + beta + gamma -> target) using analytical dyadic pushdown merge
    const targetDir = makeTempDomain(tmp, 'target');
    const alphaDir = makeTempDomain(tmp, 'alpha');
    const betaDir = makeTempDomain(tmp, 'beta');
    const gammaDir = makeTempDomain(tmp, 'gamma');

    openUnifiedMemory(targetDir, { jitStore: false }).addLesson({
      action: 'ADD_NEW',
      scope: 'domain:software-engineering',
      kind: 'repair',
      text: 'Base target lesson: pin Node.js engines field and use deterministic lockfile installs.',
      taskIds: ['t_base'],
      sourceGroups: ['g_base'],
    });
    openUnifiedMemory(alphaDir, { jitStore: false }).addLesson({
      action: 'ADD_NEW',
      scope: 'domain:software-engineering',
      kind: 'repair',
      text: 'Alpha arena lesson: configure gcc address sanitizer with -fsanitize=address -g for heap use-after-free bugs.',
      taskIds: ['t_alpha'],
      sourceGroups: ['g_alpha'],
    });
    openUnifiedMemory(betaDir, { jitStore: false }).addLesson({
      action: 'ADD_NEW',
      scope: 'domain:software-engineering',
      kind: 'repair',
      text: 'Beta arena lesson: set Go CGO_ENABLED=0 GOOS=linux for static standalone binaries in scratch containers.',
      taskIds: ['t_beta'],
      sourceGroups: ['g_beta'],
    });
    openUnifiedMemory(gammaDir, { jitStore: false }).addLesson({
      action: 'ADD_NEW',
      scope: 'domain:software-engineering',
      kind: 'repair',
      text: 'Gamma arena lesson: enable systemd Restart=on-failure and MemoryMax cgroup guardrails for daemons.',
      taskIds: ['t_gamma'],
      sourceGroups: ['g_gamma'],
    });

    const stdoutChunks = [];
    const origWrite = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk, ...rest) => {
      stdoutChunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
      return true;
    });
    let exitCode = 1;
    try {
      exitCode = await evolveCommand([
        'promote',
        alphaDir,
        '--extra-arena',
        betaDir,
        '--extra-arena',
        gammaDir,
        '--into',
        targetDir,
        '--json',
      ]);
    } finally {
      process.stdout.write = origWrite;
    }

    assert.equal(exitCode, 0);
    const report = JSON.parse(stdoutChunks.join(''));
    assert.equal(report.latticeMerge.skipped, false);
    assert.equal(report.latticeMerge.mergeMode, 'pushdown');
    assert.equal(report.latticeMerge.sourcesMerged.length, 3);
    assert.ok(report.latticeMerge.activeNodes > 0);
    assert.ok(report.latticeMerge.mergeDiagnostics.activeSlotsAfter > 0);
    assert.ok(report.latticeMerge.mergeDiagnostics.pushedLevels >= 1);
    assert.ok(existsSync(latticeStatePath(targetDir)), 'Target lattice_state.pt must be persisted after promote');

    // Verify target's merged DifferentiableLatticeMemory recalls lessons from all 3 arenas!
    const mergedStore = openProjectKb(targetDir, { lattice: { url: sidecar.url } });
    const qAlpha = await mergedStore.retrieveAsync({
      query: 'gcc address sanitizer -fsanitize=address heap use-after-free',
      domain: 'software-engineering',
      topK: 3,
    });
    assert.equal(qAlpha.retrievalMode, 'lattice');
    assert.match(qAlpha.hits[0].text, /Alpha arena lesson/);

    const qBeta = await mergedStore.retrieveAsync({
      query: 'Go CGO_ENABLED=0 static binary scratch container',
      domain: 'software-engineering',
      topK: 3,
    });
    assert.equal(qBeta.retrievalMode, 'lattice');
    assert.match(qBeta.hits[0].text, /Beta arena lesson/);

    const qGamma = await mergedStore.retrieveAsync({
      query: 'systemd Restart=on-failure MemoryMax cgroup daemon',
      domain: 'software-engineering',
      topK: 3,
    });
    assert.equal(qGamma.retrievalMode, 'lattice');
    assert.match(qGamma.hits[0].text, /Gamma arena lesson/);

    // Direct mergeArenaLattices helper check
    const directMerge = await mergeArenaLattices({
      targetRoot: targetDir,
      sourceRoots: [alphaDir],
      config: { url: sidecar.url },
    });
    assert.equal(directMerge.skipped, false);
    assert.ok(directMerge.mergeDiagnostics.activeSlotsAfter > 0);
  } finally {
    if (prevUrl === undefined) delete process.env.NATLANG_LATTICE_KB_URL;
    else process.env.NATLANG_LATTICE_KB_URL = prevUrl;
    await sidecar.stop();
    rmSync(tmp, { recursive: true, force: true });
  }
});
