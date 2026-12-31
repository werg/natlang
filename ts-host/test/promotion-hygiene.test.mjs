import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  validatePromotedDomainPackages,
  validatePromotedDomainTypeScript,
} from '../dist/evolution/promotion-hygiene.js';
import { copyDomainForCandidate, isStrayDomainRootFile } from '../dist/evolution/domain-copy.js';
import { checkKbLessonHygiene } from '../dist/memory/project-kb.js';
import { LatticeKbSidecarClient, openUnifiedMemory } from '../dist/index.js';
import { evolveCommand } from '../dist/cli/evolve.js';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..', '..');
const pythonBin = join(repoRoot, '.venv-neuralese', 'bin', 'python');
const sidecarScript = join(repoRoot, 'scripts', 'neuralese_data', 'serve_lattice_kb_sidecar.py');

test('validatePromotedDomainTypeScript rejects single-task puzzles, empty files, scratch files, and regex escape bugs', () => {
  const rejectedCases = [
    [
      'packages/lang-python/countFallingPositions.ts',
      `export function countFallingPositions(n: number, bumpers: string): number {
        let left = 0;
        for (let i = 0; i < bumpers.length; i++) { if (bumpers[i] === '<') left++; else break; }
        return left;
      }\n`,
    ],
    [
      'packages/lang-python/countNonDecreasingSubarrays.ts',
      `export function countNonDecreasingSubarrays(values: readonly number[]): number {
        let total = 0, run = 0;
        for (let i = 0; i < values.length; i++) { run = i > 0 && values[i]! >= values[i - 1]! ? run + 1 : 1; total += run; }
        return total;
      }\n`,
    ],
    [
      'packages/lang-python/findPair.ts',
      `export function findPair(values: number[], target: number): [number, number] | [] {
        const seen = new Set<number>();
        for (const v of values) { if (seen.has(target - v)) return [target - v, v]; seen.add(v); }
        return [];
      }\n`,
    ],
    [
      'packages/lang-python/largestPermutation.ts',
      `export function largestPermutation(values: number[], swaps: number): number[] {
        return [...values].sort((a, b) => b - a).slice(0, Math.max(0, swaps));
      }\n`,
    ],
    [
      'packages/lang-python/maxWidth.ts',
      `export function maxWidth(tree: readonly number[]): number {
        return tree.filter((v) => v !== -1).length;
      }\n`,
    ],
    [
      'packages/chess-equal-score/chessEqualScore.ts',
      `export function chessEqualScore(n: number): number { return n % 2 === 0 ? n / 2 : 0; }\n`,
    ],
    [
      'packages/sys-answer-writer/answerPathShared.ts',
      '',
    ],
    [
      'packages/evidence-synthesis/_probe.ts',
      'export const probe = 1;\n',
    ],
    [
      'packages/data-spreadsheet-finance/weightedTotal.ts',
      `export function parseNumericCell(raw: string): number | null {
        const cleaned = raw.replace(/[$,%s]/g, '').trim();
        return cleaned ? Number(cleaned) : null;
      }
      export function extractNarrativeScale(text: string): string {
        const m = text.match(/ins+(thousands?|millions?|billions?)/i);
        return m ? m[1]! : '';
      }\n`,
    ],
    [
      'packages/lang-bash/captureRepeatedChars.ts',
      `function escapeCharClass(char: string): string {
        return char.replace(/[\\\\]^\\-]/g, "\\\\$&");
      }
      export function captureRepeatedCharsCommand(src: string, out: string, ch: string, n: number): string {
        return escapeCharClass(ch) + src + out + String(n);
      }\n`,
    ],
    [
      'packages/platform-linux-docker/writePackageUpdateReport.ts',
      `export function writePackageUpdateReport(pkgs: string[], total: number, ts: string): string {
        return ['Package Update Report', ...pkgs, 'Total packages updated: ' + total, ts].join('\\n');
      }\n`,
    ],
  ];

  for (const [rel, code] of rejectedCases) {
    const res = validatePromotedDomainTypeScript(rel, code);
    assert.equal(res.ok, false, `Expected ${rel} to be rejected`);
  }

  // Proven cross-group transfer (>=2 distinct sourceGroups) allows a pure algorithm helper cleanly.
  const proven = validatePromotedDomainTypeScript(
    'packages/lang-python/findPair.ts',
    `export function findPair(values: number[], target: number): [number, number] | [] { return []; }\n`,
    { provenSourceGroups: ['group_a', 'group_b'] },
  );
  assert.equal(proven.ok, true);
});

test('validatePromotedDomainTypeScript accepts genuine reusable domain helpers', () => {
  const acceptedCases = [
    [
      'packages/data-spreadsheet-finance/percentageChange.ts',
      `export function computePercentageChange(base: number, nextVal: number): number | null {
        if (Math.abs(base) < 1e-12) return null;
        return Math.round(((nextVal - base) / base) * 10000) / 100;
      }
      export function weightedAverage(rows: readonly { weight: number; value: number }[]): number | null {
        let tw = 0, ws = 0;
        for (const r of rows) { tw += r.weight; ws += r.weight * r.value; }
        return tw > 0 ? ws / tw : null;
      }\n`,
    ],
    [
      'packages/data-spreadsheet-finance/monthlyAverage.ts',
      `export function computeMonthlyAverage(csvText: string, col: string): number | null {
        const rows = csvText.split(/\\r?\\n/).filter(Boolean);
        return rows.length && col ? rows.length : null;
      }\n`,
    ],
    [
      'packages/sql-sqlite-analytics/writeVerifiedAnswer.ts',
      `import { formatCleanSql, isReadOnlySql } from './sqliteVerifier.js';
      export function buildVerifiedSql(sql: string): string {
        const clean = formatCleanSql(sql);
        if (!isReadOnlySql(clean)) throw new Error('must be read-only');
        return clean;
      }\n`,
    ],
    [
      'packages/legal-contract-nda/tosAudit.ts',
      `export function validateTosAudit(audit: { verdicts?: Record<string, string[]> }, clauses: Array<{ clause_id: string }>): { ok: boolean; errors: string[] } {
        const errors: string[] = [];
        for (const c of clauses) if (!audit.verdicts?.[c.clause_id]) errors.push(c.clause_id);
        return { ok: errors.length === 0, errors };
      }\n`,
    ],
    [
      'packages/data-catalog-curation/predictions.ts',
      `export function serializePredictions(pairs: Array<{ pair_id: string; match: boolean }>): string {
        return JSON.stringify(pairs);
      }\n`,
    ],
  ];

  for (const [rel, code] of acceptedCases) {
    const res = validatePromotedDomainTypeScript(rel, code);
    assert.equal(res.ok, true, `Expected ${rel} to be accepted, got: ${res.errors.join('; ')}`);
  }
});

test('validatePromotedDomainPackages blocks stub packages, puzzle packages, wrapper duplicates, and copy-pasted .ts files', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'natlang-prom-hygiene-'));
  try {
    const targetRoot = join(tmp, 'target');
    const stageDir = join(tmp, 'stage');
    mkdirSync(join(targetRoot, 'packages', 'core-verdicts'), { recursive: true });
    writeFileSync(
      join(targetRoot, 'packages', 'core-verdicts', 'natlang.json'),
      JSON.stringify({ name: 'core-verdicts', version: '0.1.0', domainPackage: { domain: 'legal-evidence' } }),
    );
    const verdictCode =
      'export function validateEchrVerdict(verdict: { violated_articles?: string[] }, known: readonly string[]): { ok: boolean; errors: string[] } {\n' +
      '  const set = new Set(known);\n' +
      '  const errors = (verdict.violated_articles ?? []).filter((a) => !set.has(a));\n' +
      '  return { ok: errors.length === 0, errors };\n' +
      '}\n';
    writeFileSync(join(targetRoot, 'packages', 'core-verdicts', 'verdictJson.ts'), verdictCode);
    writeFileSync(join(targetRoot, 'packages', 'core-verdicts', 'SKILL.md'), '# core-verdicts\n');

    // Copy target into stage and add 4 bad artifacts:
    copyDomainForCandidate(targetRoot, stageDir);

    // 1. Single-puzzle package
    mkdirSync(join(stageDir, 'packages', 'chess-equal-score'), { recursive: true });
    writeFileSync(join(stageDir, 'packages', 'chess-equal-score', 'natlang.json'), JSON.stringify({ name: 'chess-equal-score', version: '0.1.0' }));
    writeFileSync(join(stageDir, 'packages', 'chess-equal-score', 'SKILL.md'), '# chess-equal-score\n'.repeat(20));

    // 2. Empty stub *-helper package
    mkdirSync(join(stageDir, 'packages', 'sys-archives-helper'), { recursive: true });
    writeFileSync(join(stageDir, 'packages', 'sys-archives-helper', 'natlang.json'), JSON.stringify({ name: 'sys-archives-helper', version: '0.1.0' }));
    writeFileSync(join(stageDir, 'packages', 'sys-archives-helper', 'SKILL.md'), '# sys-archives-helper\n\nShort stub\n');

    // 3. Copy-pasted duplicate .ts file in sibling package
    mkdirSync(join(stageDir, 'packages', 'other-legal'), { recursive: true });
    writeFileSync(join(stageDir, 'packages', 'other-legal', 'natlang.json'), JSON.stringify({ name: 'other-legal', version: '0.1.0' }));
    writeFileSync(join(stageDir, 'packages', 'other-legal', 'SKILL.md'), '# other-legal\n');
    writeFileSync(join(stageDir, 'packages', 'other-legal', 'evidenceVerdicts.ts'), verdictCode);

    const res = validatePromotedDomainPackages({
      stageDir,
      targetRoot,
      changedCodeFiles: [
        'packages/chess-equal-score/natlang.json',
        'packages/sys-archives-helper/natlang.json',
        'packages/other-legal/evidenceVerdicts.ts',
        'tmp_probe.sql',
      ],
      existingExportedHelpersByPkg: new Map([['core-verdicts', new Set(['validateEchrVerdict'])]]),
    });
    assert.equal(res.ok, false);
    const joined = res.errors.join('\n');
    assert.match(joined, /chess-equal-score/);
    assert.match(joined, /sys-archives-helper/);
    assert.match(joined, /Duplicate helper module/);
    assert.match(joined, /tmp_probe\.sql/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('copyDomainForCandidate strips stray domain-root workspace outputs and checkKbLessonHygiene blocks puzzle/probe spoilers', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'natlang-copy-hygiene-'));
  try {
    const src = join(tmp, 'src');
    const dst = join(tmp, 'dst');
    mkdirSync(join(src, 'kernel'), { recursive: true });
    mkdirSync(join(src, 'packages', 'sql-core'), { recursive: true });
    writeFileSync(join(src, 'natlang.json'), JSON.stringify({ name: 'data-analytics', version: '0.1.0' }));
    writeFileSync(join(src, 'SKILL.md'), '# Domain Skill\n');
    writeFileSync(join(src, 'kernel', 'solve.nl'), '---\ndescription: solve\n---\nSolve.\n');
    writeFileSync(join(src, 'answer.sql'), 'SELECT 1;\n');
    writeFileSync(join(src, 'audit.json'), '{}\n');
    writeFileSync(join(src, 'holdings.json'), '[]\n');
    writeFileSync(join(src, 'tmp_probe.sql'), 'SELECT 1;\n');
    writeFileSync(join(src, 'packages', 'sql-core', '_probe.ts'), 'export const p = 1;\n');

    copyDomainForCandidate(src, dst);
    assert.ok(existsSync(join(dst, 'natlang.json')));
    assert.ok(existsSync(join(dst, 'SKILL.md')));
    assert.ok(existsSync(join(dst, 'kernel', 'solve.nl')));
    assert.equal(existsSync(join(dst, 'answer.sql')), false);
    assert.equal(existsSync(join(dst, 'audit.json')), false);
    assert.equal(existsSync(join(dst, 'holdings.json')), false);
    assert.equal(existsSync(join(dst, 'tmp_probe.sql')), false);
    assert.equal(existsSync(join(dst, 'packages', 'sql-core', '_probe.ts')), false);
    assert.equal(isStrayDomainRootFile('answer.sql'), true);
    assert.equal(isStrayDomainRootFile('natlang.json'), false);

    assert.equal(checkKbLessonHygiene('Run tmp_probe.sql to check schema').ok, false);
    assert.equal(checkKbLessonHygiene('Use countFallingPositions for bumper puzzles').ok, false);
    assert.equal(checkKbLessonHygiene('Always use CAST(n AS REAL) / NULLIF(d, 0) in SQLite ratio queries.').ok, true);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('evolve consolidate writes KB lessons into live Lattice KB sidecar (total_writes > 0)', async () => {
  assert.ok(existsSync(pythonBin), `Missing venv python at ${pythonBin}`);
  const port = await new Promise((resolvePort, reject) => {
    const srv = createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const p = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolvePort(p));
    });
    srv.on('error', reject);
  });
  const url = `http://127.0.0.1:${port}`;
  const proc = spawn(pythonBin, [sidecarScript, '--host', '127.0.0.1', '--port', String(port), '--torch-threads', '1'], {
    cwd: repoRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PYTHONUNBUFFERED: '1' },
  });
  const deadline = Date.now() + 20_000;
  let up = false;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${url}/health`);
      if (r.ok) { up = true; break; }
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.ok(up, 'sidecar failed to start');

  const tmp = mkdtempSync(join(tmpdir(), 'natlang-consolidate-lattice-'));
  const prevUrl = process.env.NATLANG_LATTICE_KB_URL;
  try {
    process.env.NATLANG_LATTICE_KB_URL = url;
    const dom = join(tmp, 'dom');
    mkdirSync(join(dom, 'packages', 'sql-core'), { recursive: true });
    writeFileSync(join(dom, 'natlang.json'), JSON.stringify({ name: 'data-analytics', version: '0.1.0', domain: 'data-analytics' }));
    writeFileSync(join(dom, 'packages', 'sql-core', 'natlang.json'), JSON.stringify({ name: 'sql-core', version: '0.1.0', domainPackage: { id: 'sql-core', domain: 'data-analytics' } }));
    writeFileSync(join(dom, 'packages', 'sql-core', 'SKILL.md'), '# sql-core\n');

    openUnifiedMemory(dom, { jitStore: false }).addLesson({
      action: 'ADD_NEW',
      scope: 'domain:data-analytics',
      kind: 'repair',
      text: 'Always guard denominators with NULLIF(denom, 0) and CAST(num AS REAL) in SQLite ratio queries.',
      taskIds: ['t_sql_1'],
      sourceGroups: ['g_sql'],
    });

    const chunks = [];
    const origWrite = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk) => {
      chunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
      return true;
    });
    let rc = 1;
    try {
      rc = await evolveCommand(['consolidate', dom, '--json']);
    } finally {
      process.stdout.write = origWrite;
    }
    assert.equal(rc, 0);
    const parsed = JSON.parse(chunks.join(''));
    assert.equal(parsed.latticeSync.skipped, false);
    assert.ok(parsed.latticeSync.writtenEntries >= 1);

    const client = new LatticeKbSidecarClient({ url });
    const health = await client.health();
    assert.ok(health.totalWrites >= 1, `Expected totalWrites >= 1, got ${health.totalWrites}`);

    // Also verify `evolve promote` rejects single-task puzzle helpers end-to-end and keeps target clean.
    const badSrc = join(tmp, 'bad-src');
    const cleanTarget = join(tmp, 'clean-target');
    mkdirSync(join(badSrc, 'packages', 'lang-python'), { recursive: true });
    mkdirSync(join(cleanTarget, 'packages', 'lang-python'), { recursive: true });
    writeFileSync(join(badSrc, 'natlang.json'), JSON.stringify({ name: 'software-engineering', version: '0.1.0', domain: 'software-engineering' }));
    writeFileSync(join(cleanTarget, 'natlang.json'), JSON.stringify({ name: 'software-engineering', version: '0.1.0', domain: 'software-engineering' }));
    writeFileSync(
      join(badSrc, 'packages', 'lang-python', 'natlang.json'),
      JSON.stringify({ name: 'lang-python', version: '0.1.0', include: ['SKILL.md', 'countFallingPositions.ts'], domainPackage: { id: 'lang-python', domain: 'software-engineering' } }),
    );
    writeFileSync(
      join(cleanTarget, 'packages', 'lang-python', 'natlang.json'),
      JSON.stringify({ name: 'lang-python', version: '0.1.0', include: ['SKILL.md'], domainPackage: { id: 'lang-python', domain: 'software-engineering' } }),
    );
    writeFileSync(join(badSrc, 'packages', 'lang-python', 'SKILL.md'), '# lang-python\n');
    writeFileSync(join(cleanTarget, 'packages', 'lang-python', 'SKILL.md'), '# lang-python\n');
    writeFileSync(
      join(badSrc, 'packages', 'lang-python', 'countFallingPositions.ts'),
      'export function countFallingPositions(n: number, bumpers: string): number { return n + bumpers.length; }\n',
    );
    const promChunks = [];
    process.stdout.write = ((chunk) => {
      promChunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
      return true;
    });
    let promRc = 1;
    try {
      promRc = await evolveCommand(['promote', badSrc, '--into', cleanTarget, '--json']);
    } finally {
      process.stdout.write = origWrite;
    }
    assert.equal(promRc, 0);
    const promReport = JSON.parse(promChunks.join(''));
    assert.equal(promReport.codePromoted.length, 0);
    assert.match(String(promReport.codeRejectedReason ?? ''), /countFallingPositions/);
    assert.equal(existsSync(join(cleanTarget, 'packages', 'lang-python', 'countFallingPositions.ts')), false);
  } finally {
    if (prevUrl === undefined) delete process.env.NATLANG_LATTICE_KB_URL;
    else process.env.NATLANG_LATTICE_KB_URL = prevUrl;
    proc.kill('SIGTERM');
    await new Promise((r) => {
      proc.once('exit', () => r());
      setTimeout(() => { try { proc.kill('SIGKILL'); } catch {} r(); }, 3000);
    });
    rmSync(tmp, { recursive: true, force: true });
  }
});
