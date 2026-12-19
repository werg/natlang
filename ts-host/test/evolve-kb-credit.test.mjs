import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openProjectKb } from '../dist/memory/project-kb.js';
import { consolidateDomainWorkspace, runLivingEvolutionStep } from '../dist/evolution/loop.js';

test('ProjectKbStore IDF retrieval finds narrow technical lesson inside a long noisy prompt and caps history', () => {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-kb-idf-'));
  try {
    const kb = openProjectKb(dir);
    for (let i = 0; i < 12; i++) {
      kb.curate({
        action: 'ADD_NEW',
        scope: 'pkg:platform-linux-docker',
        kind: 'repair',
        text: `Generic python docker config script debugging check ${i}: inspect service file logs and restart server daemon.`,
      });
    }
    const target = kb.curate({
      action: 'ADD_NEW',
      scope: 'pkg:platform-linux-docker',
      kind: 'repair',
      text: 'Nginx worker_rlimit_nofile directive must live at top-level main context outside http block, then run nginx -t.',
    });
    assert.ok(kb.historyDepth() <= 8, `history should be capped at 8, got ${kb.historyDepth()}`);

    const longNoisyPrompt =
      'Please configure the Linux Docker container for our web application. ' +
      'There are many python scripts, configuration files, logs, tests, and service directories in /app. '.repeat(25) +
      'Specifically fix nginx so worker_rlimit_nofile is accepted by nginx -t without errors.';
    const hits = kb.retrieve({
      query: longNoisyPrompt,
      domain: 'software-engineering',
      activePackages: ['platform-linux-docker'],
      topK: 3,
    });
    assert.ok(hits.length >= 1, 'should retrieve the narrow technical lesson despite long prompt');
    assert.equal(hits[0].recordId, target.recordId);
    assert.ok(hits[0].similarity >= 0.14);

    // Batch credit assignment updates uses and observedLift in a single atomic save.
    const updated = kb.recordOutcomesBatch([
      { recordId: target.recordId, lift: 1.0 },
      { recordId: target.recordId, lift: 0.5 },
    ]);
    assert.equal(updated, 2);
    const saved = kb.list().find((e) => e.recordId === target.recordId);
    assert.equal(saved.uses, 2);
    assert.equal(saved.observedLift, 0.75);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runLivingEvolutionStep credit-assigns applied KB records and consolidateDomainWorkspace graduates/prunes cleanly', async () => {
  const root = mkdtempSync(join(tmpdir(), 'natlang-evolve-kb-credit-'));
  const work = mkdtempSync(join(tmpdir(), 'natlang-evolve-work-'));
  try {
    writeFileSync(join(work, 'README.md'), '# test repo\n');
    execFileSync('git', ['init'], { cwd: work, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: work, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.name', 'Test'], { cwd: work, stdio: 'ignore' });
    execFileSync('git', ['add', '.'], { cwd: work, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: work, stdio: 'ignore' });
    mkdirSync(join(root, 'packages', 'lang-python'), { recursive: true });
    writeFileSync(
      join(root, 'packages', 'lang-python', 'package.json'),
      JSON.stringify({ id: 'lang-python', domain: 'software-engineering', tags: ['python'], provides: ['py-fix'] }),
    );
    writeFileSync(join(root, 'packages', 'lang-python', 'SKILL.md'), '# Python Package\n');

    const kb = openProjectKb(root);
    const good = kb.curate({
      action: 'ADD_NEW',
      scope: 'pkg:lang-python',
      kind: 'repair',
      text: 'Always run pytest -q before finishing python refactors.',
    });
    const bad = kb.curate({
      action: 'ADD_NEW',
      scope: 'pkg:lang-python',
      kind: 'repair',
      text: 'Bad misleading hint that causes failures.',
    });
    // Pre-seed bad entry with one negative use so one more failed task pushes it over minUses=2 for pruning.
    kb.recordOutcome(bad.recordId, -0.5);

    const makeTask = (id, pass) => ({
      id,
      domain: 'software-engineering',
      split: 'train',
      prompt: `Fix python task ${id}`,
      sourceDir: work,
      sandbox: 'git',
      verifierFn: async () => ({ passed: pass, score: pass ? 1 : 0, exitCode: pass ? 0 : 1, stdout: '', stderr: '', summary: pass ? 'ok' : 'fail', durationMs: 1 }),
    });

    // Passing task applying `good` twice -> uses=2, observedLift=0.5
    for (const id of ['t-good-1', 't-good-2']) {
      await runLivingEvolutionStep({
        domainRoot: root,
        task: makeTask(id, true),
        executor: async () => ({ output: 'ok', turns: 1, tokens: 50, appliedKbIds: [good.recordId] }),
      });
    }
    // Failing task applying `bad` -> uses=2, observedLift=-0.375
    await runLivingEvolutionStep({
      domainRoot: root,
      task: makeTask('t-bad-1', false),
      executor: async () => ({ output: 'err', turns: 1, tokens: 50, appliedKbIds: [bad.recordId] }),
    });

    const afterStore = openProjectKb(root).list();
    const goodRec = afterStore.find((e) => e.recordId === good.recordId);
    const badRec = afterStore.find((e) => e.recordId === bad.recordId);
    assert.equal(goodRec.uses, 2);
    assert.ok(goodRec.observedLift > 0.25);
    assert.equal(badRec.uses, 2);
    assert.ok(badRec.observedLift <= -0.25);

    const cons1 = consolidateDomainWorkspace(root, { minUses: 2, minLift: 0.25, prune: true, maxLiftToPrune: -0.2 });
    assert.equal(cons1.graduated.length, 1);
    assert.equal(cons1.pruned.length, 1);
    assert.equal(openProjectKb(root).list().some((e) => e.recordId === bad.recordId), false, 'negative-lift KB entry pruned');

    // Second consolidation must not duplicate the `## Graduated Experience` heading.
    consolidateDomainWorkspace(root, { minUses: 2, minLift: 0.25, prune: true, maxLiftToPrune: -0.2 });
    const skillText = readFileSync(join(root, 'SKILL.md'), 'utf8');
    assert.equal(skillText.match(/## Graduated Experience/g)?.length, 1);

    // Zero-LLM-cost 'success' KB distillation on clean multi-step passes (with novelty dedup).
    const beforeCount = openProjectKb(root).list().length;
    for (const id of ['t-succ-1', 't-succ-2']) {
      await runLivingEvolutionStep({
        domainRoot: root,
        task: {
          ...makeTask(id, true),
          prompt: 'Configure sqlite3 WAL journal mode for concurrent python readers and verify pragma.',
        },
        executor: async () => ({
          output: { summary: 'Enabled SQLite WAL mode with PRAGMA journal_mode=WAL and verified concurrent reads.' },
          turns: 3,
          tokens: 120,
          actions: [{ tool: 'env.exec', args: { command: 'sqlite3 app.db "PRAGMA journal_mode=WAL;"' }, ok: true }],
        }),
      });
    }
    const afterSuccess = openProjectKb(root).list();
    const successEntries = afterSuccess.filter((e) => e.kind === 'success');
    assert.equal(successEntries.length, 1, 'should distill 1 novel success lesson and dedup the repeat');
    assert.equal(afterSuccess.length, beforeCount + 1);
    assert.equal(successEntries[0].uses, 1);
    assert.equal(successEntries[0].observedLift, 0.5);

    // Upstream 5xx / proxy_timeout with 0 tokens and 0 actions must NOT poison KB credit or call Architect.
    const usesBeforeInfra = openProjectKb(root).list().find((e) => e.recordId === good.recordId).uses;
    let architectCalled = false;
    await runLivingEvolutionStep({
      domainRoot: root,
      task: makeTask('t-infra-504', false),
      executor: async () => ({
        output: null,
        turns: 0,
        tokens: 0,
        actions: [],
        appliedKbIds: [good.recordId],
        traceSummary: 'executor error: model HTTP 504: {"error": {"type": "proxy_timeout"}}',
      }),
      architect: async () => {
        architectCalled = true;
        return { decision: 'noop', summary: 'should never run' };
      },
    });
    const usesAfterInfra = openProjectKb(root).list().find((e) => e.recordId === good.recordId).uses;
    assert.equal(usesAfterInfra, usesBeforeInfra, 'upstream 504 must not penalize KB credit');
    assert.equal(architectCalled, false, 'upstream 504 must not burn Architect rounds');
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});

test('ProjectKbStore.mergeFrom unions diverged stores, deduplicates, and honors exclusions', () => {
  const dirA = mkdtempSync(join(tmpdir(), 'natlang-kb-merge-a-'));
  const dirB = mkdtempSync(join(tmpdir(), 'natlang-kb-merge-b-'));
  try {
    const kbA = openProjectKb(dirA);
    const kbB = openProjectKb(dirB);
    const shared = kbA.curate({
      action: 'ADD_NEW',
      scope: 'pkg:shell-git',
      kind: 'repair',
      text: 'Use git status --porcelain before modifying tracked files.',
      taskIds: ['t-1'],
      sourceGroups: ['g-1'],
    });
    kbB.curate({
      action: 'ADD_NEW',
      scope: 'pkg:shell-git',
      kind: 'repair',
      text: 'Use   git status --porcelain  before modifying tracked files.',
      taskIds: ['t-2'],
      sourceGroups: ['g-2'],
    });
    kbB.curate({
      action: 'ADD_NEW',
      scope: 'pkg:python-tooling',
      kind: 'success',
      text: 'Verify pytest exit code and parse structured stdout.',
      taskIds: ['t-3'],
      sourceGroups: ['g-3'],
    });
    kbB.curate({
      action: 'ADD_NEW',
      scope: 'pkg:python-tooling',
      kind: 'repair',
      text: 'Held-out leak candidate that must be filtered out.',
      taskIds: ['held-task-99'],
      sourceGroups: ['held-group-99'],
    });

    const res = kbA.mergeFrom(kbB.list(), {
      excludeTasks: ['held-task-99'],
      excludeSourceGroups: ['held-group-99'],
      reason: 'test:merge',
    });
    assert.equal(res.added, 1, 'should add 1 novel non-excluded entry');
    assert.equal(res.updated, 1, 'should merge duplicate text entry and union taskIds/sourceGroups');
    assert.equal(res.skippedExcluded, 1, 'should filter excluded held-out entry');
    assert.equal(res.entryCount, 2);

    const merged = openProjectKb(dirA).list();
    const sharedAfter = merged.find((e) => e.recordId === shared.recordId);
    assert.ok(sharedAfter);
    assert.deepEqual(new Set(sharedAfter.taskIds), new Set(['t-1', 't-2']));
    assert.deepEqual(new Set(sharedAfter.sourceGroups), new Set(['g-1', 'g-2']));

    // Re-merging is idempotent
    const res2 = kbA.mergeFrom(kbB.list(), { excludeTasks: ['held-task-99'] });
    assert.equal(res2.added, 0);
    assert.equal(res2.updated, 0);
    assert.equal(res2.entryCount, 2);
  } finally {
    rmSync(dirA, { recursive: true, force: true });
    rmSync(dirB, { recursive: true, force: true });
  }
});

test('runLivingEvolutionStep records warnings and burned tokens when architect fails or quiesces while discarding edits', async () => {
  const root = mkdtempSync(join(tmpdir(), 'natlang-evolve-arch-fail-'));
  const work = mkdtempSync(join(tmpdir(), 'natlang-evolve-arch-fail-work-'));
  try {
    writeFileSync(join(work, 'README.md'), '# test repo\n');
    execFileSync('git', ['init'], { cwd: work, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: work, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.name', 'Test'], { cwd: work, stdio: 'ignore' });
    execFileSync('git', ['add', '.'], { cwd: work, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: work, stdio: 'ignore' });
    mkdirSync(join(root, 'packages', 'lang-python'), { recursive: true });
    writeFileSync(
      join(root, 'packages', 'lang-python', 'package.json'),
      JSON.stringify({ name: 'lang-python', version: '0.1.0', description: 'Python package', capabilities: ['python'] }, null, 2),
    );
    writeFileSync(join(root, 'packages', 'lang-python', 'playbook.md'), '# Original\n');

    const res = await runLivingEvolutionStep({
      domainRoot: root,
      task: {
        id: 'task-arch-fail',
        domain: 'software-engineering',
        split: 'train',
        prompt: 'Fix failing python test.',
        sourceDir: work,
        sandbox: 'git',
        verifierFn: async () => ({ passed: false, score: 0, exitCode: 1, stdout: '', stderr: 'failed', summary: 'fail', durationMs: 1 }),
      },
      executor: async () => ({ output: 'failed', actions: [], tokens: 120, turns: 2, modelId: 'student' }),
      architect: async ({ candidateDomainRoot }) => {
        // Mutate candidate domain before failing to confirm edits are discarded.
        writeFileSync(join(candidateDomainRoot, 'packages', 'lang-python', 'playbook.md'), '# Corrupted\n');
        return {
          actionKind: 'shared_package_edit',
          architectModelId: 'arch-test',
          architectTokens: 4321,
          failed: true,
          failureReason: 'model_incomplete: repeated_failed_action',
        };
      },
      maxArchitectRounds: 2,
    });

    assert.equal(res.architectIntervened, false);
    assert.equal(res.architectAdmitted, false);
    assert.equal(res.costs.architectTokens, 4321);
    assert.ok(
      res.warnings.some((w) => w.includes('architect round 1 failed: model_incomplete: repeated_failed_action')),
      `expected failure warning, got: ${JSON.stringify(res.warnings)}`,
    );
    assert.equal(readFileSync(join(root, 'packages', 'lang-python', 'playbook.md'), 'utf8'), '# Original\n');
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});
