import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  FourChannelExporter,
  classifyAdaptationTarget,
  runFailureClusterEvolution,
  runLivingEvolutionStep,
} from '../dist/evolution/index.js';
import { validatePromotedDomainTypeScript } from '../dist/evolution/promotion-hygiene.js';
import { openUnifiedMemory } from '../dist/memory/unified-store.js';

function createMinimalDomain(root) {
  mkdirSync(join(root, 'kernel'), { recursive: true });
  writeFileSync(
    join(root, 'natlang.json'),
    JSON.stringify({
      schema: 'natlang.package/v2',
      name: 'domain-test-causal',
      version: '0.1.0',
      include: ['SKILL.md', 'kernel'],
      domainPackage: { domain: 'software-engineering', skill: 'SKILL.md' },
    }, null, 2),
    'utf8',
  );
  writeFileSync(join(root, 'SKILL.md'), '# Test Domain\n', 'utf8');
}

function createTaskRepo(dir) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'README.md'), 'test task\n', 'utf8');
}

test('causal counterfactual note probe replaces fake +/-0.35 lift and exports causal_note_outcomes.jsonl', async () => {
  const base = mkdtempSync(join(tmpdir(), 'natlang-causal-test-'));
  const domainDir = join(base, 'domain');
  const taskRepo = join(base, 'repo');
  const outDir = join(base, 'out');
  createMinimalDomain(domainDir);
  createTaskRepo(taskRepo);

  try {
    const mem = openUnifiedMemory(domainDir);
    const added = mem.curate({
      action: 'ADD_NEW',
      scope: 'domain:software-engineering',
      kind: 'pattern',
      text: 'Always run pytest -q before finishing.',
      taskIds: ['origin_task'],
      sourceGroups: ['grp_origin'],
      reason: 'seed note',
      verified: false,
      observedLift: 0,
      recordOutcome: false,
    });
    assert.ok(added.recordId);

    const exporter = new FourChannelExporter({ outDir });
    const causalPath = join(outDir, 'causal_note_outcomes.jsonl');

    // Case A: Note genuinely HELPS (passes with note, fails when note is suppressed) -> delta = +1.0
    const resHelped = await runLivingEvolutionStep({
      domainRoot: domainDir,
      task: {
        id: 'task_causal_helped',
        domain: 'software-engineering',
        split: 'train',
        taskFamily: 'pytest_debug',
        sourceGroup: 'grp_a',
        sourceDir: taskRepo,
        prompt: 'Fix pytest failure in project',
        verifierFn: async (workspaceRoot) => {
          const ok = existsSync(join(workspaceRoot, 'FIXED.txt'));
          return { passed: ok, score: ok ? 1.0 : 0.0, summary: ok ? 'passed' : 'failed' };
        },
      },
      executor: async ({ env, suppressKbIds }) => {
        const hasNote = !suppressKbIds?.includes(added.recordId);
        if (hasNote) {
          await env.writeFile('FIXED.txt', 'ok\n');
        }
        return {
          output: hasNote ? 'fixed' : 'missed',
          turns: 1,
          tokens: 100,
          appliedKbIds: hasNote ? [added.recordId] : [],
        };
      },
      exporter,
      causalNoteProbeRate: 1.0,
      causalNoteDatasetPath: causalPath,
      isolatedWorkspace: true,
      sourceDomainRoot: domainDir,
    });

    assert.equal(resHelped.initialPassed, true);
    assert.ok(existsSync(causalPath), 'causal_note_outcomes.jsonl should be written');
    const lines = readFileSync(causalPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(lines.length, 1);
    assert.equal(lines[0].noteId, added.recordId);
    assert.equal(lines[0].label, 'helped');
    assert.equal(lines[0].deltaScore, 1);
    assert.equal(lines[0].passedWithNotes, true);
    assert.equal(lines[0].passedWithoutNotes, false);

    // Case B: Easy task that passes WITH OR WITHOUT note -> causal delta MUST be 0 (NOT +0.35!)
    const mem2 = openUnifiedMemory(domainDir);
    const easyNote = mem2.curate({
      action: 'ADD_NEW',
      scope: 'domain:software-engineering',
      kind: 'pattern',
      text: 'Irrelevant easy-task note that does nothing.',
      taskIds: ['origin_easy'],
      sourceGroups: ['grp_origin_easy'],
      reason: 'seed easy note',
      verified: false,
      observedLift: 0,
      recordOutcome: false,
    });
    await runLivingEvolutionStep({
      domainRoot: domainDir,
      task: {
        id: 'task_causal_easy_neutral',
        domain: 'software-engineering',
        split: 'train',
        taskFamily: 'pytest_debug',
        sourceGroup: 'grp_b',
        sourceDir: taskRepo,
        prompt: 'Trivial always-pass task',
        verifierFn: async () => ({ passed: true, score: 1.0, summary: 'passed' }),
      },
      executor: async ({ suppressKbIds }) => ({
        output: 'done',
        turns: 1,
        tokens: 50,
        appliedKbIds: suppressKbIds?.includes(easyNote.recordId) ? [] : [easyNote.recordId],
      }),
      exporter,
      causalNoteProbeRate: 1.0,
      causalNoteDatasetPath: causalPath,
    });
    const refreshedEasy = openUnifiedMemory(domainDir).listLessons().find((e) => e.recordId === easyNote.recordId);
    assert.ok(refreshedEasy);
    assert.equal(refreshedEasy.observedLift, 0, 'easy-task note must get 0 causal lift, not fake +0.35');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('unseen-family admission gate rejects overfit edits that fail to help unseen siblings', async () => {
  const base = mkdtempSync(join(tmpdir(), 'natlang-unseen-gate-'));
  const domainDir = join(base, 'domain');
  const taskRepo = join(base, 'repo');
  createMinimalDomain(domainDir);
  createTaskRepo(taskRepo);

  try {
    const res = await runLivingEvolutionStep({
      domainRoot: domainDir,
      task: {
        id: 'train_task_1',
        domain: 'software-engineering',
        split: 'train',
        taskFamily: 'algo_fam',
        sourceGroup: 'grp_1',
        sourceDir: taskRepo,
        prompt: 'Solve train_task_1',
        verifierFn: async (workspaceRoot) => {
          const ok = existsSync(join(workspaceRoot, 'SOLVED_TRAIN.txt'));
          return { passed: ok, score: ok ? 1.0 : 0.0, summary: ok ? 'ok' : 'fail' };
        },
      },
      unseenFamilyTasks: [
        {
          id: 'unseen_sibling_2',
          domain: 'software-engineering',
          split: 'sanity',
          taskFamily: 'algo_fam',
          sourceGroup: 'grp_2',
          sourceDir: taskRepo,
          prompt: 'Solve unseen_sibling_2',
          verifierFn: async (workspaceRoot) => {
            const ok = existsSync(join(workspaceRoot, 'SOLVED_SIBLING.txt'));
            return { passed: ok, score: ok ? 1.0 : 0.0, summary: ok ? 'ok' : 'fail' };
          },
        },
      ],
      requireUnseenFamilyGain: true,
      executor: async ({ task, env, domainRoot }) => {
        const skill = readFileSync(join(domainRoot, 'SKILL.md'), 'utf8');
        if (task.id === 'train_task_1' && skill.includes('OVERFIT_ONLY_TRAIN')) {
          await env.writeFile('SOLVED_TRAIN.txt', 'yes\n');
        }
        return { output: 'ran', turns: 1, tokens: 50 };
      },
      architect: async ({ candidateDomainRoot }) => {
        writeFileSync(join(candidateDomainRoot, 'SKILL.md'), '# Test Domain\nOVERFIT_ONLY_TRAIN\n', 'utf8');
        return { actionKind: 'shared_package_edit', note: 'overfit edit for train_task_1' };
      },
      quickSanityCheck: async () => ({ ok: true }),
      maxArchitectRounds: 1,
      causalNoteProbeRate: 0,
    });

    assert.equal(res.architectAdmitted, false, 'edit that helps only train_task_1 but not unseen sibling must be rejected');
    assert.ok(!readFileSync(join(domainDir, 'SKILL.md'), 'utf8').includes('OVERFIT_ONLY_TRAIN'));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('promotion hygiene blocks single-puzzle helpers like findPresident.ts and grundy.ts', () => {
  for (const name of ['findPresident.ts', 'grundy.ts', 'islandCount.ts', 'misspell.ts', 'pathIndependentSet.ts']) {
    const res = validatePromotedDomainTypeScript(
      `packages/lang-python/${name}`,
      `export function ${name.replace(/\.ts$/, '')}(xs: number[]): number { return xs.length; }\n`,
    );
    assert.equal(res.ok, false, `expected ${name} to be blocked as single-puzzle helper`);
  }
});

test('classifyAdaptationTarget prioritizes .nl/.ts code over store.json and ignores jit-support telemetry', () => {
  const nlRes = classifyAdaptationTarget(
    ['.natlang/jit-support.jsonl', '.natlang/kb/store.json', 'packages/sql/planQuery.nl'],
    'shared_package_edit',
    'domain:data-analytics',
  );
  assert.equal(nlRes.method, 'nl_procedure');
  assert.equal(nlRes.targetComponent, 'packages/sql/planQuery.nl');

  const tsRes = classifyAdaptationTarget(
    ['.natlang/capabilities/graph.json', '.natlang/kb/store.json', 'packages/sql/schemaCheck.ts'],
    'shared_package_edit',
    'domain:data-analytics',
  );
  assert.equal(tsRes.method, 'crisp_helper');
  assert.equal(tsRes.targetComponent, 'packages/sql/schemaCheck.ts');

  const kbRes = classifyAdaptationTarget(
    ['.natlang/jit-support.jsonl', '.natlang/kb/store.json'],
    'shared_package_edit',
    'domain:data-analytics',
  );
  assert.equal(kbRes.method, 'kb');
  assert.equal(kbRes.targetComponent, '.natlang/kb/store.json');
});

test('runFailureClusterEvolution synthesizes general .nl fix verified across entire failure cluster', async () => {
  const base = mkdtempSync(join(tmpdir(), 'natlang-cluster-evolve-'));
  const domainDir = join(base, 'domain');
  const taskRepo = join(base, 'repo');
  createMinimalDomain(domainDir);
  createTaskRepo(taskRepo);

  try {
    const cluster = ['fam_t1', 'fam_t2', 'fam_t3'].map((id) => ({
      task: {
        id,
        domain: 'software-engineering',
        split: 'train',
        taskFamily: 'schema_join',
        sourceGroup: `grp_${id}`,
        sourceDir: taskRepo,
        prompt: `Solve ${id} using domain workflow`,
        verifierFn: async (workspaceRoot) => {
          const ok = existsSync(join(workspaceRoot, 'CLUSTER_SOLVED.txt'));
          return { passed: ok, score: ok ? 1.0 : 0.0, summary: ok ? 'passed' : 'missing workflow' };
        },
      },
      initialPassed: false,
      initialScore: 0.0,
      verifierSummary: 'missing workflow',
    }));

    const report = await runFailureClusterEvolution({
      domainRoot: domainDir,
      cluster,
      executor: async ({ env, domainRoot }) => {
        if (existsSync(join(domainRoot, 'kernel', 'verifyJoin.nl'))) {
          await env.writeFile('CLUSTER_SOLVED.txt', 'ok\n');
        }
        return { output: 'done', turns: 1, tokens: 40 };
      },
      architect: async ({ candidateDomainRoot, task }) => {
        assert.ok(task.prompt.includes('fam_t1') && task.prompt.includes('fam_t2') && task.prompt.includes('fam_t3'));
        writeFileSync(
          join(candidateDomainRoot, 'kernel', 'verifyJoin.nl'),
          '---\ndescription: Verify join keys before running query.\nargs:\n  sql: string\nreturns: string\n---\nCheck join keys.\n',
          'utf8',
        );
        return { actionKind: 'shared_package_edit', decisionSummary: 'Added reusable verifyJoin.nl procedure for cluster' };
      },
    });

    assert.equal(report.admitted, true);
    assert.equal(report.clusterSize, 3);
    assert.equal(report.beforePassed, 0);
    assert.equal(report.afterPassed, 3);
    assert.equal(report.method, 'nl_procedure');
    assert.equal(report.targetComponent, 'kernel/verifyJoin.nl');
    assert.ok(existsSync(join(domainDir, 'kernel', 'verifyJoin.nl')));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
