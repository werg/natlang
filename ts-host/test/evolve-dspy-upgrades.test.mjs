import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  buildVerifiedExemplar,
  formatExemplarsSection,
  readPackageExemplars,
  recordVerifiedExemplar,
  selectDiverseExemplars,
} from '../dist/evolution/exemplar-bank.js';
import {
  computePerTaskParetoFrontier,
  createEmptyParetoArchive,
  evaluateMinibatchGate,
  planComplementaryMerge,
  registerArchiveCandidate,
  selectGepaParent,
  selectRegressionMinibatch,
} from '../dist/evolution/pareto-archive.js';

test('VerifiedExemplarBank bootstraps, deduplicates, enforces zero-leakage, and selects diverse demos', () => {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-exemplars-'));
  try {
    const ex1 = buildVerifiedExemplar({
      domain: 'data-analytics',
      packageId: 'sql-sqlite-analytics',
      taskId: 'sql-t1',
      taskFamily: 'bird_sqlite:join_pct',
      sourceGroup: 'grp-sql-1',
      prompt: 'Compute percentage share of active employees by department using SQLite joins without integer truncation.',
      calledProcedures: ['inspectSqliteSchema', 'verifySqlQuery'],
      actions: [{ tool: 'eval', summary: 'PRAGMA table_info(employees)' }, { tool: 'eval', summary: 'SELECT CAST(n AS REAL)*100.0/tot' }],
      summary: 'Used PRAGMA schema probe and floating-point CAST before division.',
      score: 1.0,
      turns: 4,
    });
    assert.ok(ex1);
    const r1 = recordVerifiedExemplar(dir, ex1);
    assert.equal(r1.added, true);
    assert.equal(r1.total, 1);

    // Faster rerun on the same task replaces the slower exemplar.
    const ex1Fast = buildVerifiedExemplar({
      domain: 'data-analytics',
      packageId: 'sql-sqlite-analytics',
      taskId: 'sql-t1',
      taskFamily: 'bird_sqlite:join_pct',
      sourceGroup: 'grp-sql-1',
      prompt: 'Compute percentage share of active employees by department using SQLite joins without integer truncation.',
      calledProcedures: ['inspectSqliteSchema', 'verifySqlQuery'],
      actions: [{ tool: 'eval', summary: 'PRAGMA table_info(employees)' }],
      summary: 'Used PRAGMA schema probe and floating-point CAST before division.',
      score: 1.0,
      turns: 2,
    });
    assert.ok(ex1Fast);
    const r1Up = recordVerifiedExemplar(dir, ex1Fast);
    assert.equal(r1Up.replaced, true);
    assert.equal(readPackageExemplars(dir, 'sql-sqlite-analytics')[0].turns, 2);

    // Second distinct family exemplar.
    const ex2 = buildVerifiedExemplar({
      domain: 'data-analytics',
      packageId: 'sql-sqlite-analytics',
      taskId: 'sql-t2',
      taskFamily: 'bird_sqlite:window_rank',
      sourceGroup: 'grp-sql-2',
      prompt: 'Rank top 3 products per region by quarterly revenue using window functions and deterministic tie breaking.',
      calledProcedures: ['verifySqlQuery'],
      actions: [{ tool: 'eval', summary: 'SELECT DENSE_RANK() OVER (PARTITION BY region ORDER BY rev DESC)' }],
      summary: 'Used DENSE_RANK with explicit secondary ORDER BY tie breaker.',
      score: 1.0,
      turns: 3,
    });
    assert.ok(ex2);
    recordVerifiedExemplar(dir, ex2);

    // Failing run (< 0.8 score) must NEVER enter the exemplar bank.
    const badEx = buildVerifiedExemplar({
      domain: 'data-analytics',
      packageId: 'sql-sqlite-analytics',
      taskId: 'sql-fail',
      prompt: 'Some failing SQL query task that should not be recorded.',
      summary: 'Failed query.',
      score: 0.2,
      turns: 8,
    });
    assert.equal(badEx, null);

    // Retrieval strictly excludes current taskId and sourceGroup (anti-leakage).
    const picked = selectDiverseExemplars({
      domainRoot: dir,
      mountedPackages: ['sql-sqlite-analytics'],
      queryPrompt: 'Compute revenue ranking and percentage share across departments in SQLite.',
      taskFamily: 'bird_sqlite:join_pct',
      excludeTaskId: 'sql-t1',
      excludeSourceGroup: 'grp-sql-1',
      topK: 3,
    });
    assert.equal(picked.length, 1);
    assert.equal(picked[0].taskId, 'sql-t2');
    const formatted = formatExemplarsSection(picked);
    assert.match(formatted, /Verified Few-Shot Domain Demonstrations/);
    assert.match(formatted, /verifySqlQuery/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ParetoArchive preserves complementary specialists, screens regressions, and plans clean merges', () => {
  let arch = createEmptyParetoArchive('knowledge-operations');
  const base = {
    id: 'cand-base',
    parentIds: [],
    createdAt: new Date().toISOString(),
    summary: 'baseline',
    changedFiles: [],
    perTaskScores: { t1: 0, t2: 0, t3: 1 },
    meanScore: 1 / 3,
    meanTurns: 5,
    meanTokens: 1000,
  };
  const specA = {
    id: 'cand-sql',
    parentIds: ['cand-base'],
    createdAt: new Date().toISOString(),
    summary: 'fixes t1 via pkg-a',
    changedFiles: ['packages/pkg-a/SKILL.md'],
    perTaskScores: { t1: 1, t2: 0, t3: 1 },
    meanScore: 2 / 3,
    meanTurns: 4,
    meanTokens: 900,
  };
  const specB = {
    id: 'cand-qa',
    parentIds: ['cand-base'],
    createdAt: new Date().toISOString(),
    summary: 'fixes t2 via pkg-b',
    changedFiles: ['packages/pkg-b/SKILL.md'],
    perTaskScores: { t1: 0, t2: 1, t3: 1 },
    meanScore: 2 / 3,
    meanTurns: 4,
    meanTokens: 950,
  };
  arch = registerArchiveCandidate(arch, base);
  arch = registerArchiveCandidate(arch, specA);
  arch = registerArchiveCandidate(arch, specB);

  const { frontier, taskWins } = computePerTaskParetoFrontier(arch.candidates);
  const fIds = new Set(frontier.map((c) => c.id));
  assert.ok(fIds.has('cand-sql'));
  assert.ok(fIds.has('cand-qa'));
  assert.equal(taskWins['cand-sql'], 2);
  assert.equal(taskWins['cand-qa'], 2);

  const parent = selectGepaParent(arch.candidates, () => 0.1);
  assert.ok(parent && fIds.has(parent.id));

  // Complementary crossover merge is feasible because changedFiles are disjoint and each has unique wins.
  const mergePlan = planComplementaryMerge(specA, specB);
  assert.equal(mergePlan.feasible, true);
  assert.ok(mergePlan.predictedTaskCoverageGain > 0.3);

  // Stratified minibatch selection includes target + same-family sibling + previously-passed guard.
  const pool = [
    { id: 't1', taskFamily: 'dspy:hotpotqa' },
    { id: 't1-sib', taskFamily: 'dspy:hotpotqa' },
    { id: 't3-guard', taskFamily: 'dspy:banking77' },
  ];
  const mb = selectRegressionMinibatch({
    targetTask: pool[0],
    pool,
    passedTaskIds: new Set(['t3-guard']),
    siblingCount: 1,
    regressionGuardCount: 1,
  });
  assert.deepEqual(mb.map((t) => t.id), ['t1', 't1-sib', 't3-guard']);

  // Minibatch gate rejects an edit that fixes t1 but regresses t3-guard!
  const rejected = evaluateMinibatchGate({
    baselineScores: { t1: 0, 't3-guard': 1 },
    candidateScores: { t1: 1, 't3-guard': 0 },
    maxAllowedRegressions: 0,
  });
  assert.equal(rejected.admitted, false);
  assert.deepEqual(rejected.regressedTasks, ['t3-guard']);

  // Minibatch gate admits an edit that fixes t1 while preserving t3-guard!
  const admitted = evaluateMinibatchGate({
    baselineScores: { t1: 0, 't3-guard': 1 },
    candidateScores: { t1: 1, 't3-guard': 1 },
    maxAllowedRegressions: 0,
  });
  assert.equal(admitted.admitted, true);
  assert.deepEqual(admitted.improvedTasks, ['t1']);
});
