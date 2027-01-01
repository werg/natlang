import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openProjectKb, retrieveFromProjectKbEntries } from '../dist/memory/project-kb.js';
import { consolidateDomainWorkspace, runArchitecturalConsolidation, runLivingEvolutionStep } from '../dist/evolution/loop.js';
import { FourChannelExporter } from '../dist/evolution/exporter.js';
import { reconstructCandidateFromArchitectRecord } from '../dist/evolution/salvage.js';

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
      sourceGroup: `grp-${id}`,
      domain: 'software-engineering',
      split: 'train',
      prompt: `Fix python task ${id}`,
      sourceDir: work,
      sandbox: 'git',
      verifierFn: async () => ({ passed: pass, score: pass ? 1 : 0, exitCode: pass ? 0 : 1, stdout: '', stderr: '', summary: pass ? 'ok' : 'fail', durationMs: 1 }),
    });

    // Passing task applying `good` twice with causal counterfactual probe (passes with note, fails when suppressed) -> uses=2, observedLift=1.0
    for (const id of ['t-good-1', 't-good-2']) {
      await runLivingEvolutionStep({
        domainRoot: root,
        task: {
          ...makeTask(id, true),
          verifierFn: async (wsRoot) => {
            const passed = existsSync(join(wsRoot, 'passed.flag'));
            return { passed, score: passed ? 1 : 0, exitCode: passed ? 0 : 1, stdout: '', stderr: '', summary: passed ? 'ok' : 'fail', durationMs: 1 };
          },
        },
        causalNoteProbeRate: 1,
        executor: async ({ env, suppressKbIds }) => {
          const hasNote = !suppressKbIds?.includes(good.recordId);
          if (hasNote) writeFileSync(join(env.workspaceRoot, 'passed.flag'), '1');
          return { output: hasNote ? 'with-good' : 'no-notes', turns: 1, tokens: 50, appliedKbIds: hasNote ? [good.recordId] : [] };
        },
      });
    }
    // Failing task applying `bad` with causal counterfactual probe (fails with note, passes when suppressed) -> uses=2, observedLift<=-0.25
    await runLivingEvolutionStep({
      domainRoot: root,
      task: {
        ...makeTask('t-bad-1', false),
        verifierFn: async (wsRoot) => {
          const passed = existsSync(join(wsRoot, 'passed.flag'));
          return { passed, score: passed ? 1 : 0, exitCode: passed ? 0 : 1, stdout: '', stderr: '', summary: passed ? 'ok' : 'fail', durationMs: 1 };
        },
      },
      causalNoteProbeRate: 1,
      executor: async ({ env, suppressKbIds }) => {
        const hasNote = !suppressKbIds?.includes(bad.recordId);
        if (!hasNote) writeFileSync(join(env.workspaceRoot, 'passed.flag'), '1');
        return { output: hasNote ? 'with-bad' : 'no-notes', turns: 1, tokens: 50, appliedKbIds: hasNote ? [bad.recordId] : [] };
      },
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
    assert.equal(successEntries[0].uses, 0);
    assert.equal(successEntries[0].observedLift, 0);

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

test('ProjectKbStore IDF excludes held-out entries and mergeFrom preserves uses/lift pairing & scope isolation', () => {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-kb-idf-excl-'));
  try {
    const kb = openProjectKb(dir);
    const e1 = kb.curate({
      action: 'ADD_NEW',
      scope: 'pkg:sys-net',
      kind: 'repair',
      text: 'Configure tls_cipher_suite and restart haproxy daemon cleanly.',
      taskIds: ['train-1'],
    });
    const e2 = kb.curate({
      action: 'ADD_NEW',
      scope: 'pkg:sys-net',
      kind: 'repair',
      text: 'Inspect nginx worker logs and socket backlog.',
      taskIds: ['train-2'],
    });
    const baseHits = retrieveFromProjectKbEntries(kb.list(), {
      query: 'Fix tls_cipher_suite error in haproxy.',
      domain: 'software-engineering',
      activePackages: ['sys-net'],
    });
    assert.equal(baseHits[0].recordId, e1.recordId);

    // Add 10 held-out entries containing tls_cipher_suite: when excluded, IDF & similarity must be identical.
    for (let i = 0; i < 10; i++) {
      kb.curate({
        action: 'ADD_NEW',
        scope: 'pkg:sys-net',
        kind: 'repair',
        text: `Heldout tls_cipher_suite haproxy variant ${i}`,
        taskIds: [`held-${i}`],
        sourceGroups: ['held-group'],
      });
    }
    const filteredHits = retrieveFromProjectKbEntries(kb.list(), {
      query: 'Fix tls_cipher_suite error in haproxy.',
      domain: 'software-engineering',
      activePackages: ['sys-net'],
      excludeSourceGroups: ['held-group'],
    });
    assert.equal(filteredHits[0].recordId, e1.recordId);
    assert.equal(filteredHits[0].similarity, baseHits[0].similarity, 'excluded held-out entries must not affect IDF similarity');

    // mergeFrom: higher uses from incoming entry must bring its observedLift even if prev.updatedAt is newer,
    // and cross-scope recordId collisions must NOT overwrite the existing scope.
    const existing = kb.list().find((e) => e.recordId === e2.recordId);
    const merged = kb.mergeFrom([
      {
        ...existing,
        uses: 4,
        observedLift: 0.75,
        updatedAt: '2020-01-01T00:00:00.000Z',
      },
      {
        ...existing,
        scope: 'pkg:other-pkg',
        text: 'Different scope same id entry.',
        weight: -5,
        uses: -2,
      },
    ]);
    assert.equal(merged.updated, 1);
    assert.equal(merged.added, 1);
    const afterE2 = kb.list().find((e) => e.recordId === e2.recordId);
    assert.equal(afterE2.uses, 4);
    assert.equal(afterE2.observedLift, 0.75, 'observedLift must stay paired with higher uses');
    const otherScope = kb.list().find((e) => e.scope === 'pkg:other-pkg');
    assert.ok(otherScope);
    assert.notEqual(otherScope.recordId, e2.recordId, 'cross-scope ID collision gets a fresh recordId');
    assert.equal(otherScope.weight, 1, 'invalid weight <= 0 sanitized to 1');
    assert.equal(otherScope.uses, 0, 'invalid uses < 0 sanitized to 0');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runLivingEvolutionStep mounts newly scaffolded packages on retry and reports accurate servingTokens & reference_verified exports', async () => {
  const root = mkdtempSync(join(tmpdir(), 'natlang-evolve-newpkg-'));
  const work = mkdtempSync(join(tmpdir(), 'natlang-evolve-newpkg-work-'));
  const expDir = mkdtempSync(join(tmpdir(), 'natlang-evolve-newpkg-exp-'));
  try {
    writeFileSync(join(work, 'README.md'), '# test\n');
    execFileSync('git', ['init'], { cwd: work, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: work, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.name', 'Test'], { cwd: work, stdio: 'ignore' });
    execFileSync('git', ['add', '.'], { cwd: work, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: work, stdio: 'ignore' });

    const exporter = new FourChannelExporter({ outDir: expDir });
    const seenMountedOnRetry = [];
    let passFlag = false;

    const res = await runLivingEvolutionStep({
      domainRoot: root,
      task: {
        id: 't-newpkg-1',
        domain: 'software-engineering',
        split: 'train',
        tags: ['cron'],
        prompt: 'Configure cronjob schedule safely.',
        sourceDir: work,
        sandbox: 'git',
        verifierFn: async () => ({
          passed: passFlag,
          score: passFlag ? 1 : 0,
          exitCode: passFlag ? 0 : 1,
          stdout: '',
          stderr: '',
          summary: passFlag ? 'ok' : 'fail',
          durationMs: 1,
        }),
      },
      executor: async ({ bundle, attemptIndex }) => {
        if (attemptIndex > 0) seenMountedOnRetry.push([...bundle.mountedNames]);
        passFlag = false;
        return { output: 'student-fail', turns: 1, tokens: attemptIndex === 0 ? 100 : 200 };
      },
      referenceExecutor: async ({ bundle }) => {
        seenMountedOnRetry.push([...bundle.mountedNames]);
        passFlag = true;
        return { output: 'ref-pass', turns: 2, tokens: 350, modelId: 'ref-model' };
      },
      architect: async ({ candidateDomainRoot }) => {
        const pkgDir = join(candidateDomainRoot, 'packages', 'sys-cron');
        mkdirSync(pkgDir, { recursive: true });
        writeFileSync(
          join(pkgDir, 'natlang.json'),
          JSON.stringify({
            schema: 'natlang.package/v2',
            name: 'sw-sys-cron',
            version: '0.1.0',
            description: 'Cron helper package',
            include: ['SKILL.md'],
            domainPackage: {
              domain: 'software-engineering',
              provides: ['cron'],
              matches: { tags: ['cron'] },
              skill: 'SKILL.md',
            },
          }),
        );
        writeFileSync(join(pkgDir, 'SKILL.md'), '# Cron\n');
        openProjectKb(candidateDomainRoot).curate({
          action: 'ADD_NEW',
          scope: 'pkg:sys-cron',
          kind: 'repair',
          text: 'Validate crontab syntax with crontab -l after installing.',
          taskIds: ['t-newpkg-1'],
        });
        return { actionKind: 'shared_package_edit', architectTokens: 500, decisionSummary: 'scaffolded sys-cron' };
      },
      quickSanityCheck: async () => ({ ok: true }),
      exporter,
    });

    assert.equal(res.architectAdmitted, true);
    assert.equal(res.admissionTier, 'reference_verified');
    assert.ok(seenMountedOnRetry.every((m) => m.includes('sys-cron')), `newly scaffolded sys-cron must mount on retry: ${JSON.stringify(seenMountedOnRetry)}`);
    assert.equal(res.costs.servingTokens, 350, 'servingTokens must reflect the admitted reference run, not sum of failed + ref retries');

    const kbRows = readFileSync(join(expDir, 'kb_curation_episodes.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(kbRows[0].observedLift, 1, 'reference_verified KB curation must record admittedLift (1), not student delta (0)');
    assert.equal(kbRows[0].uses, 1, 'reference_verified KB curation must reflect credited uses');

    const adaptRows = readFileSync(join(expDir, 'adaptation_episodes.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.match(adaptRows[0].afterAttemptId, /:ref:/, 'adaptation episode should point to referenceAttemptId on reference_verified');
    assert.equal(adaptRows[0].afterCostTokens, 350);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
    rmSync(expDir, { recursive: true, force: true });
  }
});

test('runArchitecturalConsolidation surfaces failed consolidator tokens and reason', async () => {
  const root = mkdtempSync(join(tmpdir(), 'natlang-cons-fail-'));
  try {
    const report = await runArchitecturalConsolidation({
      domainRoot: root,
      domain: 'software-engineering',
      consolidator: async () => ({
        refactored: false,
        summary: 'Consolidator timed out',
        retiredRecordIds: [],
        createdFiles: [],
        tokens: 2222,
        failed: true,
        failureReason: 'aborted due to timeout',
      }),
    });
    assert.equal(report.admitted, false);
    assert.equal(report.tokens, 2222);
    assert.match(report.reason, /consolidator failed: aborted due to timeout/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('salvage reconstructCandidateFromArchitectRecord replays kb.add REPLACE and preserves sourceGroups', async () => {
  const cand = mkdtempSync(join(tmpdir(), 'natlang-salvage-kb-'));
  try {
    const rec = {
      schema: 'natlang.train.architect/v1',
      timestamp: new Date().toISOString(),
      domain: 'software-engineering',
      taskId: 'task-s1',
      sourceGroup: 'grp-s1',
      split: 'train',
      attemptId: 'att-1',
      failedAttemptId: 'fail-1',
      usedStrongerModel: true,
      actionKind: 'shared_package_edit',
      mountedPackages: [],
      inputSummary: 'fail',
      changedFiles: ['.natlang/kb/store.json'],
      fileDiffs: {},
      sanityCheckRan: false,
      admitted: false,
      reason: 'rejected',
      tokens: 100,
      beforeScore: 0,
      afterScore: 0,
      criticalFailure: false,
      trajectory: [
        {
          assistant: {
            calls: [
              {
                tool: 'eval',
                arguments: {
                  code: `const r = kb.add({ scope: "domain:software-engineering", text: "initial vague note" });
kb.add({ action: "REPLACE", targetRecordId: r.recordId, scope: "domain:software-engineering", text: "concrete replaced nginx directive note" });`,
                },
              },
            ],
          },
        },
      ],
    };
    const recon = await reconstructCandidateFromArchitectRecord(rec, cand);
    assert.ok(recon.appliedFiles.includes('.natlang/kb/store.json'));
    const entries = openProjectKb(cand).list();
    assert.equal(entries.length, 1, 'REPLACE should update existing entry rather than duplicating');
    assert.equal(entries[0].text, 'concrete replaced nginx directive note');
    assert.deepEqual(entries[0].sourceGroups, ['grp-s1']);
  } finally {
    rmSync(cand, { recursive: true, force: true });
  }
});

test('ProjectKbStore.curate deduplicates ADD and compact drops task diaries, prunes negative lift, and re-homes phantom scopes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-kb-compact-'));
  try {
    const kb = openProjectKb(dir);
    kb.curate({
      action: 'ADD',
      scope: 'pkg:lang-python',
      kind: 'repair',
      text: 'Use pytest -q --tb=short with explicit PYTHONPATH when local package is not installed.',
      taskIds: ['t1'],
    });
    // Exact duplicate ADD should merge taskIds rather than creating a second entry.
    kb.curate({
      action: 'ADD',
      scope: 'pkg:lang-python',
      kind: 'repair',
      text: 'Use pytest -q --tb=short with explicit PYTHONPATH when local package is not installed.',
      taskIds: ['t2'],
    });
    kb.curate({
      action: 'ADD',
      scope: 'pkg:lang-python',
      kind: 'success',
      text: '# Task: Foo bar. Working commands: ls -la /app/task_file/ ; cat /app/task_file/a.txt.',
      taskIds: ['t3'],
    });
    kb.curate({
      action: 'ADD',
      scope: 'pkg:phantom-pkg',
      kind: 'repair',
      text: 'Always bind loopback servers to 127.0.0.1 in containers.',
      taskIds: ['t4'],
    });
    const bad = kb.curate({
      action: 'ADD',
      scope: 'pkg:lang-python',
      kind: 'repair',
      text: 'Harmful bad suggestion that always breaks tests.',
      taskIds: ['t5'],
    });
    kb.recordOutcomesBatch([
      { recordId: bad.recordId, lift: -0.5 },
      { recordId: bad.recordId, lift: -0.5 },
    ]);

    const res = kb.compact({
      dropTaskDiaries: true,
      pruneNegativeLift: true,
      minUsesToPrune: 2,
      maxLiftToPrune: -0.05,
      validPackages: ['lang-python'],
      domainFallbackScope: 'domain:software-engineering',
    });
    assert.equal(res.droppedDiaries, 1);
    assert.equal(res.prunedNegative, 1);
    assert.equal(res.rehomedPhantomScopes, 1);
    const remaining = kb.list();
    assert.equal(remaining.length, 2);
    const pyEntry = remaining.find((e) => e.scope === 'pkg:lang-python');
    assert.ok(pyEntry);
    assert.deepEqual(pyEntry.taskIds.sort(), ['t1', 't2']);
    assert.ok(remaining.some((e) => e.scope === 'domain:software-engineering'));
    assert.ok(kb.historyDepth() <= 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('windowOversizedOutput bounds long tool outputs while preserving head, tail, and handle instructions', async () => {
  const { windowOversizedOutput } = await import('../dist/evolution/index.js');
  const shortRes = windowOversizedOutput('hello world', 'out_1', 8192);
  assert.equal(shortRes.truncated, false);
  assert.equal(shortRes.text, 'hello world');

  const big = `START_MARKER\n${'x'.repeat(20000)}\nEND_MARKER`;
  const bigRes = windowOversizedOutput(big, 'out_2', 8192);
  assert.equal(bigRes.truncated, true);
  assert.equal(bigRes.handleId, 'out_2');
  assert.equal(bigRes.totalChars, big.length);
  assert.ok(bigRes.text.includes('START_MARKER'));
  assert.ok(bigRes.text.includes('END_MARKER'));
  assert.ok(bigRes.text.includes('env.sliceOutput("out_2"'));
  assert.ok(bigRes.text.length < 9000);
});

test('createNatlangDomainExecutor binds unified sh/read/write/askBatch/spawnInspector and enforces read-only inspector', async () => {
  const { createNatlangDomainExecutor } = await import('../dist/evolution/index.js');
  const { mountDomainPackages } = await import('../dist/package/domain-packages.js');
  const domainDir = mkdtempSync(join(tmpdir(), 'natlang-exec-rlm-dom-'));
  const wsDir = mkdtempSync(join(tmpdir(), 'natlang-exec-rlm-ws-'));
  try {
    writeFileSync(
      join(domainDir, 'natlang.json'),
      JSON.stringify({ schema: 'natlang.package/v2', name: 'dom-test', version: '0.1.0', domainPackage: { domain: 'knowledge-operations', provides: [] } }),
      'utf8',
    );
    writeFileSync(join(wsDir, 'notes.txt'), 'alpha\nbeta\ngamma\n', 'utf8');
    let parentTurns = 0;
    let inspectorCalled = false;
    const mockDriver = async (req) => {
      const promptText = JSON.stringify(req.messages ?? '');
      // Child askBatch call
      if (promptText.includes('ITEM_A') || promptText.includes('ITEM_B')) {
        const reply = promptText.includes('ITEM_A') ? 'ANS_A' : 'ANS_B';
        return { calls: [['return_result', { value: reply }]], prompt_tokens: 10, completion_tokens: 5 };
      }
      // Child spawnInspector call: attempt an illegal write to verify read-only guard, then return findings.
      if (promptText.includes('Find beta')) {
        if (!inspectorCalled) {
          inspectorCalled = true;
          return {
            calls: [[
              'eval',
              {
                code: `let blocked = false;
try { await write('hacked.txt', 'no'); } catch (e) { blocked = /read-only/i.test(String(e)); }
const txt = await read('notes.txt');
return { blocked, hasBeta: txt.includes('beta') };`,
              },
            ]],
            prompt_tokens: 10,
            completion_tokens: 10,
          };
        }
        return {
          calls: [[
            'return_result',
            { value: 'found beta; write blocked' },
          ]],
          prompt_tokens: 10,
          completion_tokens: 10,
        };
      }
      // Parent executor turns
      parentTurns += 1;
      if (parentTurns === 1) {
        return {
          calls: [[
            'eval',
            {
              code: `const batch = await askBatch(['ITEM_A', 'ITEM_B'], { concurrency: 2 });
const insp = await spawnInspector('Find beta', { paths: ['notes.txt'] });
await write('out.json', JSON.stringify({ batch, insp }));
return { batch, insp };`,
            },
          ]],
          prompt_tokens: 20,
          completion_tokens: 20,
        };
      }
      return {
        calls: [['return_result', { value: 'done' }]],
        prompt_tokens: 10,
        completion_tokens: 5,
      };
    };
    const fakeEnv = {
      id: 'fake-env',
      listFiles: async () => ['notes.txt'],
      asNatlangService: () => ({
        listFiles: async () => ['notes.txt'],
        readFile: async (p) => readFileSync(join(wsDir, p), 'utf8'),
        writeFile: async (p, c) => {
          writeFileSync(join(wsDir, String(p)), String(c ?? ''), 'utf8');
          return { written: String(p) };
        },
        exec: async () => ({ exitCode: 0, stdout: 'ok', stderr: '', blocked: false, timedOut: false }),
        snapshot: async () => 's1',
        restore: async () => ({ restored: 's1' }),
      }),
    };
    const bundle = mountDomainPackages(domainDir, [], { domain: 'knowledge-operations', taskText: 'test' });
    const execFn = createNatlangDomainExecutor({ driver: mockDriver, modelId: 'mock-rlm', maxTurns: 8 });
    const out = await execFn({
      task: { id: 't_rlm', domain: 'knowledge-operations', sourceDir: wsDir, prompt: 'test rlm helpers', sandbox: 'git' },
      env: fakeEnv,
      bundle,
      domainRoot: domainDir,
    });
    assert.equal(out.failureMode, undefined, `unexpected failureMode: ${out.failureMode}`);
    const written = JSON.parse(readFileSync(join(wsDir, 'out.json'), 'utf8'));
    assert.deepEqual(written.batch, ['ANS_A', 'ANS_B']);
    assert.equal(written.insp, 'found beta; write blocked');
    assert.equal(existsSync(join(wsDir, 'hacked.txt')), false, 'spawnInspector must never mutate workspace');
    const askBatchAction = out.actions.find((a) => a.tool === 'askBatch');
    const inspectorAction = out.actions.find((a) => a.tool === 'spawnInspector');
    assert.equal(askBatchAction?.args?.neuralese, false, 'non-native driver should record neuralese: false on askBatch');
    assert.equal(inspectorAction?.args?.neuralese, false, 'non-native driver should record neuralese: false on spawnInspector');
  } finally {
    rmSync(domainDir, { recursive: true, force: true });
    rmSync(wsDir, { recursive: true, force: true });
  }
});

test('ProjectKbStore hybrid retrieval transfers paraphrases and supports optional caller-supplied dense embeddings', () => {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-kb-hybrid-'));
  try {
    const kb = openProjectKb(dir);
    const target = kb.curate({
      action: 'ADD_NEW',
      scope: 'pkg:lang-python',
      kind: 'repair',
      text: 'multiprocessing Pool.map TypeError -> use pool.starmap',
      taskIds: ['t-mp-1'],
    });
    const unrelated1 = kb.curate({
      action: 'ADD_NEW',
      scope: 'pkg:lang-python',
      kind: 'repair',
      text: 'Configure PostgreSQL index migration and SQL vacuum schedule.',
      taskIds: ['t-sql-1'],
    });
    const unrelated2 = kb.curate({
      action: 'ADD_NEW',
      scope: 'pkg:lang-python',
      kind: 'repair',
      text: 'Renew TLS x509 PEM certificate chain before nginx reload.',
      taskIds: ['t-tls-1'],
    });

    // Paraphrase with minimal exact word overlap: "worker pool hangs on tuple args"
    const hits = kb.retrieve({
      query: 'worker pool hangs on tuple args',
      domain: 'software-engineering',
      activePackages: ['lang-python'],
      topK: 3,
    });
    assert.ok(hits.length >= 1, 'hybrid retrieval should surface paraphrased multiprocessing lesson');
    assert.equal(hits[0].recordId, target.recordId, `expected target first, got ${JSON.stringify(hits)}`);
    assert.ok(hits[0].similarity >= 0.14, `expected similarity >= 0.14, got ${hits[0].similarity}`);
    assert.ok(
      !hits.some((h) => h.recordId === unrelated1.recordId || h.recordId === unrelated2.recordId),
      `unrelated lessons should stay filtered out, got ${JSON.stringify(hits)}`,
    );

    // Zero-exact-word-overlap paraphrase via stems + trigrams + domain synonyms
    const zeroLexHits = kb.retrieve({
      query: 'concurrent subprocesses stall unpacking positional arguments',
      domain: 'software-engineering',
      activePackages: ['lang-python'],
      topK: 3,
    });
    assert.ok(zeroLexHits.length >= 1, 'semantic sketch should transfer even with zero exact lexical overlap');
    assert.equal(zeroLexHits[0].recordId, target.recordId);

    // Optional caller-supplied dense embeddings persist cleanly and override semantic sketch when paired with queryEmbedding
    const embedded = kb.curate({
      action: 'ADD_NEW',
      scope: 'pkg:lang-python',
      kind: 'guidance',
      text: 'Zeta opaque codeword alpha beta gamma.',
      taskIds: ['t-emb-1'],
      embedding: [0, 0, 1, 0],
    });
    // Reload from disk to verify persistence of embedding
    const reloaded = openProjectKb(dir);
    const savedEmb = reloaded.list().find((e) => e.recordId === embedded.recordId);
    assert.deepEqual(savedEmb.embedding, [0, 0, 1, 0]);

    const denseHits = reloaded.retrieve({
      query: 'completely disjoint lexical query terms',
      queryEmbedding: [0, 0, 1, 0],
      domain: 'software-engineering',
      activePackages: ['lang-python'],
      topK: 3,
    });
    assert.ok(denseHits.length >= 1, 'caller-supplied dense embedding should retrieve matching entry');
    assert.equal(denseHits[0].recordId, embedded.recordId);
    assert.ok(denseHits[0].similarity >= 0.39, `expected ~0.40 dense contribution, got ${denseHits[0].similarity}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runLivingEvolutionStep feeds verified oracle outcomes into JIT support under oracle_only and stays fail-closed on holdout', async () => {
  const { createNatlangDomainExecutor } = await import('../dist/evolution/index.js');
  const { CompiledSiteCache, MemoryDurableJitSupportStore } = await import('../dist/runtime/jit.js');
  const root = mkdtempSync(join(tmpdir(), 'natlang-evolve-jit-dom-'));
  const work = mkdtempSync(join(tmpdir(), 'natlang-evolve-jit-ws-'));
  try {
    writeFileSync(join(work, 'README.md'), '# jit test repo\n');
    execFileSync('git', ['init'], { cwd: work, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: work, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.name', 'Test'], { cwd: work, stdio: 'ignore' });
    execFileSync('git', ['add', '.'], { cwd: work, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: work, stdio: 'ignore' });

    const supportStore = new MemoryDurableJitSupportStore();
    const remotePushes = [];
    const seenSupportTraces = [];
    const jit = {
      cache: new CompiledSiteCache(),
      compilerSha: 'compiler-sha-test',
      policySha: 'policy-sha-test',
      supportStore,
      syncSupportToKb: true,
      compile: async (site) => {
        seenSupportTraces.push(site.supportTraces ?? []);
        return { adapterId: 'jit-adapter-1', nativeStateId: null };
      },
      recordSupportRemote: async (rec) => {
        remotePushes.push(rec);
        return { ok: true, admitted: true };
      },
    };
    const mockDriver = async () => ({
      calls: [['return_result', { value: { summary: 'Applied verified fix cleanly.' } }]],
      prompt_tokens: 15,
      completion_tokens: 10,
    });
    const executor = createNatlangDomainExecutor({
      driver: mockDriver,
      modelId: 'mock-jit-student',
      maxTurns: 4,
      jit,
    });

    const makeTask = (id, split, pass) => ({
      id,
      domain: 'software-engineering',
      sourceGroup: `grp-${id}`,
      split,
      prompt: `Solve JIT task ${id}`,
      sourceDir: work,
      sandbox: 'git',
      verifierFn: async () => ({
        passed: pass,
        score: pass ? 1 : 0,
        exitCode: pass ? 0 : 1,
        stdout: '',
        stderr: '',
        summary: pass ? 'all checks passed' : 'assertion failed',
        durationMs: 1,
      }),
    });

    // 1. Passing train task promotes oracle-verified support to durable store + remote KB.
    const resPass = await runLivingEvolutionStep({
      domainRoot: root,
      task: makeTask('t-jit-pass', 'train', true),
      executor,
    });
    assert.equal(resPass.initialPassed, true);
    const passedRecords = supportStore.allRecords().filter((r) => r.verification_outcome === 'passed');
    assert.equal(passedRecords.length, 1, 'passing train task should record 1 oracle-verified JIT support record');
    assert.equal(passedRecords[0].evidence_source, 'oracle_verified');
    assert.equal(passedRecords[0].task_id, 't-jit-pass');
    assert.equal(remotePushes.length, 1, 'verified oracle pass should sync to remote compile-site KB');

    // 2. Second train task observes the verified support_traces from task 1!
    const resSecond = await runLivingEvolutionStep({
      domainRoot: root,
      task: makeTask('t-jit-second', 'train', false),
      executor,
    });
    assert.equal(resSecond.initialPassed, false);
    assert.ok(
      seenSupportTraces.length >= 2 && seenSupportTraces[1].length >= 1,
      `second task should receive verified support_traces from task 1, got ${JSON.stringify(seenSupportTraces)}`,
    );
    const failedRecords = supportStore.allRecords().filter((r) => r.verification_outcome === 'failed_negative');
    assert.equal(failedRecords.length, 1, 'failing train task should record failed_negative, never positive');
    assert.equal(remotePushes.length, 1, 'failing task must not push positive support remotely');

    // 3. Passing holdout task must NEVER write or push JIT support (fail-closed).
    const beforeHoldoutCount = supportStore.allRecords().length;
    await runLivingEvolutionStep({
      domainRoot: root,
      task: makeTask('t-jit-holdout', 'holdout', true),
      executor,
    });
    assert.equal(supportStore.allRecords().length, beforeHoldoutCount, 'holdout task must never mutate JIT support store');
    assert.equal(remotePushes.length, 1, 'holdout task must never push remote JIT support');
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});

test('isTaskDiaryNoise rejects ContractNLI/multi-constraint episode summaries while keeping reusable rules', async () => {
  const { isTaskDiaryNoise } = await import('../dist/memory/project-kb.js');
  assert.equal(
    isTaskDiaryNoise(
      'ContractNLI NDA clause audit (doc_id=359, 5 clauses): Read hypotheses — Wrote audit.json with 5 verdicts (nda-1 contradicted spans 12,13).',
    ),
    true,
  );
  assert.equal(
    isTaskDiaryNoise(
      'Multi-constraint compliance task (ko_ifmulti_24a78d2d4a, 2 simultaneous constraints): Read BRIEF — Solved min of 2√x + 1/x is 3.',
    ),
    true,
  );
  assert.equal(
    isTaskDiaryNoise(
      'For SQLite analytics queries, inspect schema via sqlite3 database.sqlite ".tables" and PRAGMA table_info before writing query.sql.',
    ),
    false,
  );
});

test('checkKbLessonHygiene rejects anti-verification shortcuts and single-document FinQA page overfit lessons', async () => {
  const { checkKbLessonHygiene } = await import('../dist/memory/project-kb.js');
  assert.equal(
    checkKbLessonHygiene(
      'When the task asks to create a Python file, immediately write the file with the required function and return the result. Avoid running ls or other commands repeatedly.',
    ).ok,
    false,
  );
  assert.equal(
    checkKbLessonHygiene(
      'SEC Financial Table Analytics (FinQA DVN/2014/page_88.pdf-3): compute ratio from table.',
    ).ok,
    false,
  );
  assert.equal(
    checkKbLessonHygiene(
      'Before finishing a C++ CMake exercise, build with cmake --build build and run ctest --test-dir build --output-on-failure.',
    ).ok,
    true,
  );
});

test('retrieveFromProjectKbEntries blocks cross-language leakage and suppresses sustained negative-lift lessons', async () => {
  const { hasCrossLanguageMismatch } = await import('../dist/memory/project-kb.js');
  assert.equal(
    hasCrossLanguageMismatch(
      'Fix C++ CMake project robot_name.cpp and run ctest',
      'Ruby begin rescue ensure exception handling: call rubyEnsureDemo(logPath)',
    ),
    true,
  );
  assert.equal(
    hasCrossLanguageMismatch(
      'Fix C++ CMake project robot_name.cpp and run ctest',
      'Always inspect CMakeLists.txt and compile with g++ or cmake --build before finishing.',
    ),
    false,
  );

  const dir = mkdtempSync(join(tmpdir(), 'natlang-kb-lang-neg-'));
  try {
    const kb = openProjectKb(dir);
    const rubyBad = kb.curate({
      action: 'ADD_NEW',
      scope: 'domain:software-engineering',
      kind: 'success',
      text: 'Ruby begin rescue ensure exception handling: call rubyEnsureDemo(logPath) for file handling.',
    });
    const cppGood = kb.curate({
      action: 'ADD_NEW',
      scope: 'domain:software-engineering',
      kind: 'repair',
      text: 'For C++ CMake tasks, compile and run ctest --output-on-failure before returning.',
    });
    const negCpp = kb.curate({
      action: 'ADD_NEW',
      scope: 'domain:software-engineering',
      kind: 'repair',
      text: 'For C++ CMake tasks, use stale broken flag -DOLD_BROKEN=1.',
    });
    for (let i = 0; i < 6; i++) {
      kb.recordOutcome(negCpp.recordId, -0.35);
    }

    const hits = kb.retrieve({
      query: 'Fix C++ CMake project robot_name.cpp with exception handling and file handling',
      domain: 'software-engineering',
      topK: 5,
    });
    const hitIds = hits.map((h) => h.recordId);
    assert.equal(hitIds.includes(rubyBad.recordId), false, 'Ruby lesson must never leak into C++ query');
    assert.equal(hitIds.includes(negCpp.recordId), false, 'Sustained negative-lift lesson must be suppressed');
    assert.equal(hitIds.includes(cppGood.recordId), true, 'Relevant C++ lesson should be retrieved');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runFailureClusterEvolution exports architect trajectory and paired attemptIndex=1 repair trajectory', async () => {
  const { runFailureClusterEvolution } = await import('../dist/evolution/loop.js');
  const { FourChannelExporter } = await import('../dist/evolution/exporter.js');
  const tmp = mkdtempSync(join(tmpdir(), 'natlang-cluster-export-'));
  try {
    const domainDir = join(tmp, 'domain');
    const wsDir = join(tmp, 'ws');
    const outDir = join(tmp, 'exports');
    mkdirSync(join(domainDir, 'kernel'), { recursive: true });
    mkdirSync(join(domainDir, 'packages'), { recursive: true });
    mkdirSync(wsDir, { recursive: true });
    writeFileSync(
      join(domainDir, 'natlang.json'),
      JSON.stringify({ schema: 'natlang.package/v2', name: 'test-dom', version: '0.1.0', include: ['kernel', 'packages'] }),
    );
    writeFileSync(join(domainDir, 'SKILL.md'), '# Test Domain\n');
    writeFileSync(join(wsDir, 'README.md'), 'hello\n');
    const exporter = new FourChannelExporter({ outDir });

    const task = {
      id: 'cluster_task_1',
      domain: 'software-engineering',
      taskFamily: 'unit-test',
      sourceGroup: 'grp-1',
      split: 'train',
      prompt: 'Fix the bug',
      sourceDir: wsDir,
      verifierFn: async (workspaceRoot) => {
        const fixed = existsSync(join(workspaceRoot, 'fixed.txt'));
        return { passed: fixed, score: fixed ? 1.0 : 0.0, summary: fixed ? 'ok' : 'missing fixed.txt' };
      },
    };

    const report = await runFailureClusterEvolution({
      domainRoot: domainDir,
      cluster: [
        {
          task,
          initialPassed: false,
          initialScore: 0,
          verifierSummary: 'missing fixed.txt',
          initialAttemptId: 'cluster_task_1:initial-0',
        },
      ],
      executor: async ({ env, domainRoot }) => {
        const hasFix = readFileSync(join(domainRoot, 'SKILL.md'), 'utf8').includes('WRITE_FIXED');
        if (hasFix) {
          writeFileSync(join(env.workspaceRoot, 'fixed.txt'), 'done\n');
        }
        return { output: hasFix ? 'fixed' : 'failed', turns: 1, tokens: 100 };
      },
      architect: async ({ candidateDomainRoot }) => {
        writeFileSync(join(candidateDomainRoot, 'SKILL.md'), '# Test Domain\n\n- WRITE_FIXED\n');
        return { actionKind: 'shared_package_edit', decisionSummary: 'Added WRITE_FIXED rule', architectTokens: 200 };
      },
      exporter,
    });

    assert.equal(report.admitted, true);
    assert.equal(report.afterPassed, 1);
    assert.equal(report.repairedResults?.cluster_task_1?.passed, true);
    assert.equal(exporter.counts.architect, 1);
    assert.equal(exporter.counts.executor, 1);
    assert.equal(exporter.counts.adaptation, 1);

    const execRows = readFileSync(join(outDir, 'executor_trajectories.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    assert.equal(execRows.length, 1);
    assert.equal(execRows[0].attemptIndex, 1);
    assert.equal(execRows[0].pairedWithAttemptId, 'cluster_task_1:initial-0');
    assert.equal(execRows[0].passed, true);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
