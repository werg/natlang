import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { runMountedPackagePreFlightHooks } from '../dist/evolution/agent-runner.js';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..');

test('runMountedPackagePreFlightHooks executes real polyglot-build-test preFlight.ts cleanly', async () => {
  const pkgRoot = resolve(REPO_ROOT, 'domains/software-engineering/packages/polyglot-build-test');
  const res = await runMountedPackagePreFlightHooks(
    { mounted: [{ id: 'polyglot-build-test', root: pkgRoot }] },
    {
      sh: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
      read: async () => JSON.stringify({ scripts: { test: 'node --test' } }),
      listFiles: async () => ['package.json', 'solution.js', 'solution.test.js'],
      workspaceFiles: ['package.json', 'solution.js', 'solution.test.js'],
      taskPrompt: 'Implement solution.js',
      domainId: 'software-engineering',
    },
  );
  assert.deepEqual(res.warnings, []);
  assert.deepEqual(res.executedHooks, ['polyglot-build-test']);
  assert.match(res.digest, /\[polyglot-build-test pre-flight\]/);
  assert.match(res.digest, /Ecosystem: node-ts/);
});

test('runMountedPackagePreFlightHooks executes real long-context-aggregation preFlight.ts on >=20KB files', async () => {
  const pkgRoot = resolve(REPO_ROOT, 'domains/knowledge-operations/packages/long-context-aggregation');
  const res = await runMountedPackagePreFlightHooks(
    { mounted: [{ id: 'long-context-aggregation', root: pkgRoot }] },
    {
      sh: async (cmd) => {
        if (cmd.includes('head -n 2')) {
          return { exitCode: 0, stdout: 'date | user | label\n2025-01-01 | u1 | alpha\n', stderr: '' };
        }
        return { exitCode: 0, stdout: 'context.txt\t84000\t1200\n', stderr: '' };
      },
      read: async () => '',
      listFiles: async () => ['context.txt'],
      workspaceFiles: ['context.txt'],
      taskPrompt: 'Aggregate labels',
      domainId: 'knowledge-operations',
    },
  );
  assert.deepEqual(res.warnings, []);
  assert.deepEqual(res.executedHooks, ['long-context-aggregation']);
  assert.match(res.digest, /\[long-context-aggregation pre-flight\]/);
  assert.match(res.digest, /context\.txt: 82\.0 KB \(1200 lines\)/);
});

test('runMountedPackagePreFlightHooks returns empty digest cleanly when no SQLite DB is present', async () => {
  const pkgRoot = resolve(REPO_ROOT, 'domains/data-analytics/packages/sql-sqlite-analytics');
  const res = await runMountedPackagePreFlightHooks(
    { mounted: [{ id: 'sql-sqlite-analytics', root: pkgRoot }] },
    {
      sh: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
      read: async () => '',
      listFiles: async () => ['notes.txt'],
      workspaceFiles: ['notes.txt'],
      taskPrompt: 'Analyze text',
      domainId: 'data-analytics',
    },
  );
  assert.deepEqual(res.warnings, []);
  assert.deepEqual(res.executedHooks, []);
  assert.equal(res.digest, '');
});
