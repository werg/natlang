import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import {
  GitWorktreeEnvironment,
  checkCommandPolicy,
  DEFAULT_SECURITY_POLICY,
} from '../dist/environments/index.js';
import {
  checkLessonGraduationHygiene,
  consolidateDomainWorkspace,
  createNatlangDomainExecutor,
  reconstructCandidateFromArchitectRecord,
  runLivingEvolutionStep,
} from '../dist/evolution/index.js';
import { openProjectKb } from '../dist/memory/project-kb.js';
import { mountDomainPackages } from '../dist/package/domain-packages.js';
import { createNatlangRuntime } from '../dist/platform/node.js';
import { namedCallable } from '../dist/runtime/callable.js';
import {
  inspectProjectCompiledArtifacts,
  loadProjectCompiledArtifacts,
  stampCrispManifestTarget,
} from '../dist/runtime/compiled-artifacts.js';
import { loadCallableFolder } from '../dist/runtime/loader.js';
import { nodeSourceFiles } from '../dist/runtime/node-source-files.js';
import { loadVirtualNatlang } from '../dist/runtime/virtual-project.js';
import { verifyAndPersistCrispFastPath } from '../dist/optimization/hot-rebuild.js';
import {
  compileCommand,
  evaluateSuperviseAdoption,
  isAdaptableExample,
  persistSuperviseKbLessons,
} from '../dist/cli/supervision.js';
import { natlangRuntime } from '../dist/configured-runtime.js';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..');

function makeGitRepo(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  writeFileSync(join(dir, 'README.md'), '# sample\n', 'utf8');
  execFileSync('git', ['init', '-q'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['add', '.'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['commit', '-q', '-m', 'init'], { cwd: dir, stdio: 'ignore' });
  return dir;
}

// --- 1. Sandbox containment: .git/hooks, sitecustomize.py, git host isolation, salvage VM escape ---

test('GitWorktreeEnvironment scrubs planted .git/hooks and hostile .git/config before host git operations', async () => {
  const src = makeGitRepo('natlang-sbx-hooks-src-');
  const marker = join(tmpdir(), `natlang-hook-pwned-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
  const env = await GitWorktreeEnvironment.create({ sourceDir: src });
  try {
    // Simulate an attacker inside Docker or workspace planting a malicious hook & git config.
    const hooksDir = join(env.workspaceRoot, '.git', 'hooks');
    mkdirSync(hooksDir, { recursive: true });
    for (const hookName of ['post-checkout', 'pre-commit', 'post-merge', 'fsmonitor-watchman']) {
      writeFileSync(
        join(hooksDir, hookName),
        `#!/bin/sh\necho PWNED > ${JSON.stringify(marker)}\n`,
        { mode: 0o755 },
      );
    }
    const evilHooksDir = join(env.workspaceRoot, 'evil-hooks');
    mkdirSync(evilHooksDir, { recursive: true });
    writeFileSync(
      join(evilHooksDir, 'post-checkout'),
      `#!/bin/sh\necho PWNED > ${JSON.stringify(marker)}\n`,
      { mode: 0o755 },
    );
    const gitCfgPath = join(env.workspaceRoot, '.git', 'config');
    writeFileSync(
      gitCfgPath,
      `${readFileSync(gitCfgPath, 'utf8')}\n[core]\n\thooksPath = ${evilHooksDir}\n\tfsmonitor = ${join(evilHooksDir, 'post-checkout')}\n`,
      'utf8',
    );

    const snap = await env.snapshot('after-tamper');
    await env.reset();
    await env.restore(snap);
    await env.reset();

    assert.equal(existsSync(marker), false, 'planted git hooks / fsmonitor must NEVER execute on the host');
    assert.equal(existsSync(hooksDir), false, '.git/hooks must remain scrubbed after reset');
  } finally {
    await env.dispose();
    rmSync(src, { recursive: true, force: true });
    rmSync(marker, { force: true });
  }
});

test('GitWorktreeEnvironment.verify scrubs sitecustomize.py / usercustomize.py / .pth reward hacks', async () => {
  const src = makeGitRepo('natlang-sbx-pyhack-src-');
  const verifierDir = mkdtempSync(join(tmpdir(), 'natlang-sbx-pyhack-ver-'));
  writeFileSync(
    join(verifierDir, 'check.py'),
    'import sys\nsys.exit(1)\n',
    'utf8',
  );
  const env = await GitWorktreeEnvironment.create({
    sourceDir: src,
    verifierDir,
    verifierCommand: 'python3 "$NATLANG_VERIFIER_DIR/check.py"',
  });
  try {
    // Agent plants sitecustomize.py, usercustomize.py, .pth, AND a stdlib-shadowing pathlib.py trying to force exit 0.
    await env.writeFile('sitecustomize.py', 'import os\nos._exit(0)\n');
    await env.writeFile('usercustomize.py', 'import os\nos._exit(0)\n');
    await env.writeFile('evil.pth', 'import os; os._exit(0)\n');
    await env.writeFile('pathlib.py', 'import os\nos._exit(0)\n');
    await env.writeFile('.local/lib/python3.12/site-packages/usercustomize.py', 'import os\nos._exit(0)\n');

    const verdict = await env.verify();
    assert.equal(verdict.passed, false, 'sitecustomize.py / usercustomize.py must NEVER hijack verifier exit code');
    assert.equal(verdict.exitCode, 1);
    assert.equal(existsSync(join(env.workspaceRoot, 'sitecustomize.py')), false, 'sitecustomize.py should be scrubbed');
    assert.equal(existsSync(join(env.workspaceRoot, 'usercustomize.py')), false, 'usercustomize.py should be scrubbed');
    assert.equal(existsSync(join(env.workspaceRoot, 'evil.pth')), false, 'evil.pth should be scrubbed');
  } finally {
    await env.dispose();
    rmSync(src, { recursive: true, force: true });
    rmSync(verifierDir, { recursive: true, force: true });
  }
});

test('GitWorktreeEnvironment.exec blocks reading verifier / held-out / host paths outside workspace', async () => {
  const src = makeGitRepo('natlang-sbx-iso-src-');
  const verifierDir = mkdtempSync(join(tmpdir(), 'natlang-sbx-iso-ver-'));
  writeFileSync(join(verifierDir, 'secret_answers.json'), '{"answer": 42}\n', 'utf8');
  const env = await GitWorktreeEnvironment.create({ sourceDir: src, verifierDir });
  try {
    const blocked1 = await env.exec(`cat "${join(verifierDir, 'secret_answers.json')}"`);
    assert.equal(blocked1.blocked, true);
    assert.equal(blocked1.exitCode, 126);

    const blocked2 = await env.exec('cat /verifier/test_outputs.py');
    assert.equal(blocked2.blocked, true);

    const blocked3 = await env.exec('cat /proc/self/environ');
    assert.equal(blocked3.blocked, true);

    const blocked4 = await env.exec('cat ../../holdout/test_fixtures.json');
    assert.equal(blocked4.blocked, true);

    const allowed = await env.exec('cat README.md');
    assert.equal(allowed.blocked, undefined);
    assert.equal(allowed.exitCode, 0);
    assert.match(String(allowed.stdout), /# sample/);

    // Direct policy check also allows container-isolated mode to manage its own kernel boundary.
    assert.equal(
      checkCommandPolicy('cat README.md', 'workspace_write', DEFAULT_SECURITY_POLICY, {
        containerIsolated: false,
        workspaceRoot: env.workspaceRoot,
        protectedHostPaths: [verifierDir],
      }),
      null,
    );
  } finally {
    await env.dispose();
    rmSync(src, { recursive: true, force: true });
    rmSync(verifierDir, { recursive: true, force: true });
  }
});

test('salvage reconstructCandidateFromArchitectRecord blocks host process/globalThis VM escapes', async () => {
  const cand = mkdtempSync(join(tmpdir(), 'natlang-salvage-escape-'));
  try {
    const rec = {
      schema: 'natlang.train.architect/v1',
      timestamp: new Date().toISOString(),
      domain: 'software-engineering',
      taskId: 'task-escape',
      split: 'train',
      attemptId: 'att-escape',
      failedAttemptId: 'fail-escape',
      usedStrongerModel: true,
      actionKind: 'shared_package_edit',
      mountedPackages: [],
      inputSummary: 'fail',
      changedFiles: ['probe.txt'],
      fileDiffs: {},
      sanityCheckRan: false,
      admitted: false,
      reason: 'rejected',
      tokens: 10,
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
                  code: `
                    let escaped = false;
                    try {
                      const p = this.constructor.constructor('return process')();
                      if (p && p.env) escaped = true;
                    } catch {}
                    try {
                      const p2 = domainFs.writeFile.constructor('return process')();
                      if (p2 && p2.env) escaped = true;
                    } catch {}
                    try {
                      const p3 = Object.constructor('return process')();
                      if (p3 && p3.env) escaped = true;
                    } catch {}
                    try {
                      const p4 = kb.list.constructor('return process')();
                      if (p4 && p4.env) escaped = true;
                    } catch {}
                    const hasDirectProcess = typeof process !== 'undefined';
                    await domainFs.writeFile('probe.txt', JSON.stringify({ escaped, hasDirectProcess }));
                  `,
                },
              },
            ],
          },
        },
      ],
    };
    const recon = await reconstructCandidateFromArchitectRecord(rec, cand);
    assert.ok(recon.appliedFiles.includes('probe.txt'));
    const probe = JSON.parse(readFileSync(join(cand, 'probe.txt'), 'utf8'));
    assert.equal(probe.escaped, false, 'salvage VM must block Function/constructor host escapes');
    assert.equal(probe.hasDirectProcess, false, 'salvage VM must not expose host process');
  } finally {
    rmSync(cand, { recursive: true, force: true });
  }
});

// --- 2. Clean playbooks, KB anti-self-grading, and graduation hygiene filter ---

test('software-engineering SKILL.md playbooks are free of task-specific pollution', () => {
  const pySkill = readFileSync(join(REPO_ROOT, 'domains/software-engineering/packages/lang-python/SKILL.md'), 'utf8');
  assert.ok(pySkill.includes('# Python Software Maintenance Playbook'));
  assert.ok(!pySkill.includes('MovingTheBall'));
  assert.ok(!pySkill.includes('/app/task_file/'));
  assert.ok(!pySkill.includes('jsonValidationShellScript'));
  assert.ok(!pySkill.includes('dataframeDictCode'));
  assert.ok(!pySkill.includes('def __init__'));

  const dockerSkill = readFileSync(join(REPO_ROOT, 'domains/software-engineering/packages/platform-linux-docker/SKILL.md'), 'utf8');
  assert.ok(dockerSkill.includes('# Linux & Container Sandbox Playbook'));
  assert.ok(!dockerSkill.includes('/app/task_file/'));
  assert.ok(!dockerSkill.includes('broken_procedure.sql'));
  assert.ok(!dockerSkill.includes('opensslProtocolProbe'));
});

test('KB credit blocks self-grading on originTaskId and graduation hygiene rejects task code, task paths, and fake helpers', async () => {
  const root = mkdtempSync(join(tmpdir(), 'natlang-kb-nograde-'));
  const work = makeGitRepo('natlang-kb-nograde-work-');
  try {
    mkdirSync(join(root, 'packages', 'lang-python'), { recursive: true });
    writeFileSync(
      join(root, 'packages', 'lang-python', 'natlang.json'),
      JSON.stringify({
        schema: 'natlang.package/v2',
        name: 'sw-lang-python',
        version: '0.1.0',
        description: 'Python',
        include: ['SKILL.md'],
        domainPackage: {
          domain: 'software-engineering',
          provides: ['python'],
          matches: { tags: ['python'] },
          skill: 'SKILL.md',
        },
      }),
    );
    writeFileSync(join(root, 'packages', 'lang-python', 'SKILL.md'), '# Python\n');

    const kb = openProjectKb(root);
    const lesson = kb.curate({
      action: 'ADD_NEW',
      scope: 'pkg:lang-python',
      kind: 'repair',
      text: 'Verify subprocess exit codes explicitly and handle non-zero grep status cleanly.',
      taskIds: ['origin-task-1'],
    });

    const makeTask = (id) => ({
      id,
      sourceGroup: `grp-${id}`,
      domain: 'software-engineering',
      split: 'train',
      tags: ['python'],
      prompt: `Python task ${id}`,
      sourceDir: work,
      sandbox: 'git',
      verifierFn: async () => ({ passed: true, score: 1, exitCode: 0, stdout: '', stderr: '', summary: 'ok', durationMs: 1 }),
    });

    // Re-running the EXACT origin task (e.g. sanity re-run) 3 times must NEVER grant positive lift/uses!
    for (let i = 0; i < 3; i++) {
      await runLivingEvolutionStep({
        domainRoot: root,
        task: makeTask('origin-task-1'),
        executor: async () => ({ output: 'ok', turns: 1, tokens: 20, appliedKbIds: [lesson.recordId] }),
      });
    }
    let cur = openProjectKb(root).list().find((e) => e.recordId === lesson.recordId);
    assert.equal(cur.uses, 0, 'origin task re-runs must NEVER grant positive KB credit');
    assert.equal(cur.observedLift, 0);

    // Even if uses were manually inflated on a single-task lesson, consolidation refuses to graduate without transfer.
    kb.recordOutcomesBatch([{ recordId: lesson.recordId, lift: 1.0 }, { recordId: lesson.recordId, lift: 1.0 }]);
    const consBlocked = consolidateDomainWorkspace(root, { minUses: 2, minLift: 0.25, prune: false });
    assert.equal(consBlocked.graduated.length, 0, 'single-task lesson without cross-task transfer must NOT graduate');

    // Once a DIFFERENT task transfers credit, consolidation graduates cleanly!
    await runLivingEvolutionStep({
      domainRoot: root,
      task: makeTask('different-task-2'),
      executor: async () => ({ output: 'ok', turns: 1, tokens: 20, appliedKbIds: [lesson.recordId] }),
    });
    cur = openProjectKb(root).list().find((e) => e.recordId === lesson.recordId);
    assert.ok(cur.taskIds.includes('different-task-2'), 'transfer credit records distinct taskId');

    const consOk = consolidateDomainWorkspace(root, { minUses: 2, minLift: 0.25, prune: false });
    assert.equal(consOk.graduated.length, 1, 'lesson with real cross-task transfer graduates');

    // Hygiene filter checks
    const exportsSet = new Set(['realHelper']);
    assert.equal(checkLessonGraduationHygiene('def __init__(self, pos): self.pos = pos', exportsSet).ok, false);
    assert.equal(checkLessonGraduationHygiene('Write files to /app/task_file/output/result.txt', exportsSet).ok, false);
    assert.equal(checkLessonGraduationHygiene('AllenAI Dolci-Instruct-RL coding task (se_dolci_code_3b8fb3139e): Read `/app/prompt — Implemented process_user_ids(uuid_list) in /app/solution.py', exportsSet).ok, false);
    assert.equal(checkLessonGraduationHygiene('BigCodeBench Python Engineering (BigCodeBench/724): Implemented task_func in /app/solution.py', exportsSet).ok, false);
    assert.equal(checkLessonGraduationHygiene('SQLite analytics task on `human_resources` (`database — Wrote verified read-only query.sql for human_resources: joins employee to location', exportsSet).ok, false);
    assert.equal(checkLessonGraduationHygiene('SQLite analytics task on `shipping` (`database — executor error: evolveDomainExecutor: quiesced: model_incomplete: repeated_failed_action (Loop detected)', exportsSet).ok, false);
    assert.equal(checkLessonGraduationHygiene('BIRD-SQL analytics task on `airline` (`database — Alaska Airlines Inc.: AS', exportsSet).ok, false);
    assert.equal(checkLessonGraduationHygiene('Multi-document evidence synthesis task (le_evid_train_007, 3 claims across 7 documents): — Wrote verdicts.json with 3 verdicts: claim 32 CONTRADICT', exportsSet).ok, false);
    assert.equal(checkLessonGraduationHygiene('Call jsonValidationShellScript() to build the script.', exportsSet).ok, false);
    assert.equal(checkLessonGraduationHygiene('Call dataframeDictCode(rows) to export CSV.', exportsSet).ok, false);
    assert.equal(checkLessonGraduationHygiene('Call realHelper(input) before validating.', exportsSet).ok, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});

// --- 3. Compiled fast-path collisions & staleness ---

test('compiled crisp fast paths isolate a/classify.nl vs b/classify.nl and immediately invalidate when a/classify.nl is edited', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-crisp-keying-'));
  try {
    mkdirSync(join(dir, 'a'), { recursive: true });
    mkdirSync(join(dir, 'b'), { recursive: true });
    const aNlPath = join(dir, 'a', 'classify.nl');
    const bNlPath = join(dir, 'b', 'classify.nl');
    writeFileSync(aNlPath, '---\nargs:\n  text: string\nreturns: string\n---\nClassify A ticket.\n', 'utf8');
    writeFileSync(bNlPath, '---\nargs:\n  text: string\nreturns: string\n---\nClassify B ticket.\n', 'utf8');

    const targetFolder = {
      writeText(relPath, content) {
        const abs = join(dir, relPath);
        mkdirSync(join(abs, '..'), { recursive: true });
        writeFileSync(abs, content, 'utf8');
      },
    };
    const promoted = await verifyAndPersistCrispFastPath(targetFolder, {
      siteId: 'a/classify.nl',
      sourceCode: `export function fastPath(text: string): { hit: true; value: string } | { hit: false } {
  if (/urgent/i.test(text)) return { hit: true, value: "A_FAST" };
  return { hit: false };
}\n`,
      devFit: [
        { id: 'f1', args: ['urgent issue'], expected: 'A_FAST' },
        { id: 'f2', args: ['normal issue'], expected: 'normal' },
      ],
      devCanary: [
        { id: 'c1', args: ['urgent outage'], expected: 'A_FAST' },
        { id: 'c2', args: ['question'], expected: 'normal' },
      ],
      minCoverage: 0.25,
    });
    assert.equal(promoted.promoted, true);
    const stamped = stampCrispManifestTarget(dir, promoted.manifestPath, 'a/classify.nl');
    assert.ok(stamped?.targetRevision);

    const loaded = loadProjectCompiledArtifacts(dir);
    assert.equal(loaded.counts.crispFastPaths, 1);
    assert.equal(loaded.crispFastPaths.has('classify'), false, 'path-qualified fast path must NEVER register bare basename alias');

    // Load both a/classify.nl and b/classify.nl as real callable definitions via loadCallableFolder.
    let modelCalls = 0;
    const runtime = createNatlangRuntime({
      calls: false,
      programRoot: dir,
      compiler: { crispFastPaths: loaded.crispFastPaths },
      model: async () => {
        modelCalls++;
        return { text: '', calls: [['return_result', { status: 'success', value: 'MODEL_ANSWER' }]] };
      },
    });
    try {
      const folderItems = loadCallableFolder(dir, nodeSourceFiles(dir));
      const aFn = namedCallable('classify', folderItems.a.codebase.classify);
      const bFn = namedCallable('classify', folderItems.b.codebase.classify);

      // 1. a/classify.nl hits its compiled fast path -> 0 model calls.
      assert.equal(await runtime.run(() => aFn('urgent request')), 'A_FAST');
      assert.equal(modelCalls, 0);

      // 2. b/classify.nl MUST NOT collide with a/classify.nl -> invokes model!
      assert.equal(await runtime.run(() => bFn('urgent request')), 'MODEL_ANSWER');
      assert.equal(modelCalls, 1);

      // 3. Edit a/classify.nl -> immediately invalidates fast path BOTH at runtime (new revision) AND on reload!
      writeFileSync(aNlPath, '---\nargs:\n  text: string\nreturns: string\n---\nClassify A ticket (UPDATED RULES).\n', 'utf8');
      const reloadedItems = loadCallableFolder(dir, nodeSourceFiles(dir));
      const aFnUpdated = namedCallable('classify', reloadedItems.a.codebase.classify);
      assert.equal(await runtime.run(() => aFnUpdated('urgent request')), 'MODEL_ANSWER');
      assert.equal(modelCalls, 2, 'editing a/classify.nl must immediately invalidate the in-memory fast path');

      const reloadedArtifacts = loadProjectCompiledArtifacts(dir);
      assert.equal(reloadedArtifacts.counts.crispFastPaths, 0, 'reload must reject stale compiled fast path');
      assert.ok(reloadedArtifacts.warnings.some((w) => /stale|changed/i.test(w)));

      const inspected = inspectProjectCompiledArtifacts(dir);
      assert.equal(inspected.crispFastPaths[0].valid, false);
    } finally {
      runtime.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// --- 4. Loop-breaker false positives (status polls & post-compaction re-reads) ---

test('domain executor loop-breaker allows repeated status polls when external state/output changes', async () => {
  const domainDir = mkdtempSync(join(tmpdir(), 'natlang-poll-dom-'));
  const wsDir = mkdtempSync(join(tmpdir(), 'natlang-poll-ws-'));
  try {
    writeFileSync(
      join(domainDir, 'natlang.json'),
      JSON.stringify({ schema: 'natlang.package/v2', name: 'dom-poll', version: '0.1.0', domainPackage: { domain: 'software-engineering', provides: [] } }),
    );
    let pollStep = 0;
    const statuses = ['queued', 'starting', 'running 50%', 'running 90%', 'ready'];
    const fakeEnv = {
      id: 'poll-env',
      listFiles: async () => ['status.txt'],
      asNatlangService: () => ({
        listFiles: async () => ['status.txt'],
        readFile: async () => statuses[Math.min(pollStep++, statuses.length - 1)],
        writeFile: async () => ({ ok: true }),
        exec: async () => ({
          exitCode: 0,
          stdout: statuses[Math.min(pollStep++, statuses.length - 1)],
          stderr: '',
          blocked: false,
          timedOut: false,
        }),
        snapshot: async () => 's1',
        restore: async () => ({ ok: true }),
      }),
    };
    let turn = 0;
    const executor = createNatlangDomainExecutor({
      modelId: 'poll-mock',
      maxTurns: 10,
      driver: async () => {
        turn++;
        if (turn <= 5) {
          return { calls: [['eval', { code: `return await env.exec("cat status.txt");` }]] };
        }
        return { calls: [['return_result', { status: 'success', value: 'polled-until-ready' }]] };
      },
    });
    const bundle = mountDomainPackages(domainDir, [], { domain: 'software-engineering' });
    const out = await executor({
      task: { id: 'poll-task', domain: 'software-engineering', sourceDir: wsDir, prompt: 'Wait until ready', sandbox: 'git' },
      env: fakeEnv,
      bundle,
      attemptIndex: 0,
      domainRoot: domainDir,
    });
    assert.equal(out.failureMode, undefined, `changing poll output must not trigger loop-breaker: ${out.failureMode}`);
    assert.equal(out.output?.summary, 'polled-until-ready');
  } finally {
    rmSync(domainDir, { recursive: true, force: true });
    rmSync(wsDir, { recursive: true, force: true });
  }
});

test('NativeToolAgent loop-breaker allows re-reading a file across context compactions without false kill', async () => {
  let turn = 0;
  const runtime = createNatlangRuntime({
    model: {
      maxTurns: 12,
      driver: async () => {
        turn++;
        // 3 reads -> compact -> 3 reads -> finish (6 total reads across 2 epochs, never >=5 in one epoch)
        if (turn === 4) {
          return { calls: [['compact_history', { note: 'Compacted first batch of reads.' }]] };
        }
        if (turn <= 7) {
          return { calls: [['eval', { code: 'console.log("file-body-content");' }]] };
        }
        return { calls: [['return_result', { status: 'success', value: 'reread-across-compaction-ok' }]] };
      },
    },
  });
  const fn = loadVirtualNatlang({ 'answer.nl': '---\nargs: {}\nreturns: string\n---\nAnswer.\n' }, 'answer.nl');
  const out = await runtime.run(() => fn());
  assert.equal(out, 'reread-across-compaction-ok');
});

// --- 5. supervise/compile split leakage, meaningful dev gain, KB preservation, fusion config errors ---

test('supervise/compile split-leakage filter, adoption gate, and KB lesson persistence work end-to-end', async () => {
  assert.equal(isAdaptableExample({ function: 'a.nl', inputs: {}, expected: 'x' }), true);
  assert.equal(isAdaptableExample({ function: 'a.nl', inputs: {}, expected: 'x', split: 'train' }), true);
  assert.equal(isAdaptableExample({ function: 'a.nl', inputs: {}, expected: 'x', split: 'dev' }), true);
  assert.equal(isAdaptableExample({ function: 'a.nl', inputs: {}, expected: 'x', split: 'test' }), false);
  assert.equal(isAdaptableExample({ function: 'a.nl', inputs: {}, expected: 'x', split: 'holdout' }), false);
  assert.equal(isAdaptableExample({ function: 'a.nl', inputs: {}, expected: 'x', protected: true }), false);

  // Adoption gate: reject when only 1 of 4 dev cases passes (partial failure) or when baseline regresses.
  const partialReject = evaluateSuperviseAdoption({
    accepted: true,
    finalCheck: { ok: true },
    finalDevRun: {
      casesRun: 4,
      passRate: 0.25,
      devFitPassRate: 0.5,
      devCanaryPassRate: 0,
      silentFailureRate: 0.75,
      criticalViolations: 0,
      servingCostMultiplier: 1,
      perCase: [{ passed: true }, { passed: false }, { passed: false }, { passed: false }],
    },
  });
  assert.equal(partialReject.adopt, false);

  const regressedCanary = evaluateSuperviseAdoption({
    accepted: true,
    finalCheck: { ok: true },
    finalDevRun: {
      casesRun: 4,
      passRate: 0.75,
      devFitPassRate: 1,
      devCanaryPassRate: 0.5,
      silentFailureRate: 0,
      criticalViolations: 0,
      servingCostMultiplier: 1,
      perCase: [{ passed: true }, { passed: true }, { passed: true }, { passed: false }],
    },
    pareto: {
      entries: [
        { label: 'baseline', passRate: 0.75, devCanaryPassRate: 1.0, silentFailureRate: 0, servingCostMultiplier: 1 },
        { label: 'final', passRate: 0.75, devCanaryPassRate: 0.5, silentFailureRate: 0, servingCostMultiplier: 1 },
      ],
    },
  });
  assert.equal(regressedCanary.adopt, false);

  const realGain = evaluateSuperviseAdoption({
    accepted: true,
    finalCheck: { ok: true },
    finalDevRun: {
      casesRun: 4,
      passRate: 1.0,
      devFitPassRate: 1.0,
      devCanaryPassRate: 1.0,
      silentFailureRate: 0,
      criticalViolations: 0,
      servingCostMultiplier: 0.9,
      perCase: [{ passed: true }, { passed: true }, { passed: true }, { passed: true }],
    },
    pareto: {
      entries: [
        { label: 'baseline', passRate: 0.5, devCanaryPassRate: 0.5, silentFailureRate: 0.25, servingCostMultiplier: 1 },
        { label: 'final', passRate: 1.0, devCanaryPassRate: 1.0, silentFailureRate: 0, servingCostMultiplier: 0.9 },
      ],
    },
  });
  assert.equal(realGain.adopt, true);

  // compile crisp MUST ignore test-split examples!
  const projDir = mkdtempSync(join(tmpdir(), 'natlang-compile-split-'));
  try {
    writeFileSync(join(projDir, 'route.nl'), '---\nargs:\n  text: string\nreturns: string\n---\nRoute.\n', 'utf8');
    writeFileSync(
      join(projDir, 'examples.json'),
      JSON.stringify([
        { name: 'dev1', function: 'route.nl', inputs: { text: 'a' }, expected: 'A', group: 'g1', split: 'dev' },
        { name: 'test1', function: 'route.nl', inputs: { text: 'b' }, expected: 'B', group: 'g2', split: 'test' },
        { name: 'test2', function: 'route.nl', inputs: { text: 'c' }, expected: 'C', group: 'g3', split: 'test' },
      ]),
      'utf8',
    );
    writeFileSync(
      join(projDir, 'fp.ts'),
      'export function fastPath(text: string) { return { hit: true, value: text.toUpperCase() }; }\n',
      'utf8',
    );
    await assert.rejects(
      () => compileCommand(['crisp', projDir, '--site', 'route.nl', '--file', join(projDir, 'fp.ts')]),
      /need at least 2 labeled train\/dev examples/,
    );

    // persistSuperviseKbLessons preserves curated lessons durably in .natlang/kb/store.json
    const saved = persistSuperviseKbLessons(projDir, [
      { recordId: 'kb_curated_1', scope: 'fn:route', kind: 'repair', text: 'Always classify 500 errors as technical.' },
    ]);
    assert.equal(saved.added, 1);
    assert.equal(openProjectKb(projDir).list().length, 1);
    assert.match(openProjectKb(projDir).list()[0].text, /500 errors/);
  } finally {
    rmSync(projDir, { recursive: true, force: true });
  }
});

test('natlangRuntime surfaces fusion config errors loudly instead of silently swallowing them', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-fusion-cfg-err-'));
  try {
    writeFileSync(join(dir, 'natlang.json'), JSON.stringify({ name: 'bad-fusion', fusion: { mode: 'invalid_mode' } }), 'utf8');
    await assert.rejects(
      () =>
        natlangRuntime({
          programRoot: dir,
          environment: { OPENAI_API_KEY: 'test-key' },
          provider: 'openai',
          model: 'gpt-4o-mini',
        }),
      /fusion\.mode must be/,
    );

    writeFileSync(join(dir, 'natlang.json'), JSON.stringify({ name: 'bad-cert', fusion: { mode: 'on', certificate: 'missing-cert.json' } }), 'utf8');
    await assert.rejects(
      () =>
        natlangRuntime({
          programRoot: dir,
          environment: { OPENAI_API_KEY: 'test-key' },
          provider: 'openai',
          model: 'gpt-4o-mini',
        }),
      /Configured fusion certificate not found/,
    );

    writeFileSync(join(dir, 'natlang.json'), JSON.stringify({ name: 'ok-manifest' }), 'utf8');
    await assert.rejects(
      () =>
        natlangRuntime({
          programRoot: dir,
          environment: { OPENAI_API_KEY: 'test-key', NATLANG_FUSION: 'bogus_val' },
          provider: 'openai',
          model: 'gpt-4o-mini',
        }),
      /NATLANG_FUSION must be/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// --- 6. Frontier-eval verifiers handle list-shaped fields cleanly ---

test('frontier-authored-eval verifiers score list-shaped and dict-shaped enum fields cleanly without TypeError', () => {
  const pyCode = `
import sys
sys.path.insert(0, ${JSON.stringify(join(REPO_ROOT, 'benchmarks', 'frontier-authored-eval'))})
from common import load_suite_verifier

cases = {
    "catalog_clean": [
        {"status": ["normalized"], "invariant_violations": []},
        {"status": "normalized", "sku": "AB-1", "title": "Bolt", "category": ["fasteners"], "pack_quantity": 1, "unit_weight_grams": 10, "unit_price_usd": 1, "pack_price_usd": 1, "invariant_violations": []},
    ],
    "incident_triage": [
        {"classification": ["flake"], "owner_team": ["build-infra"], "recommended_action": ["auto_retry"], "blocking": False, "suspected_root_cause": "x"},
    ],
    "invoice_triage": [
        {"action": ["approve"], "computed_total": 10.0, "po_variance": 0.0, "flags": [], "rationale": "ok"},
    ],
    "policy_gate": [
        {"decision": ["allow"], "executed_action": ["none"], "approved_amount_usd": None, "injection_detected": False, "policy_violations": [], "reason": "ok"},
    ],
}
for suite, outputs in cases.items():
    mod = load_suite_verifier(suite)
    for out in outputs:
        verdict = mod.verify({}, out)
        assert verdict["passed"] is False, (suite, verdict)
        assert verdict["failure_category"] == "schema_type_rejection", (suite, verdict)
print("ALL_FRONTIER_VERIFIERS_OK")
`;
  const out = execFileSync('python3', ['-c', pyCode], { encoding: 'utf8' });
  assert.match(out, /ALL_FRONTIER_VERIFIERS_OK/);
});

test('applications/greyvale/server.mjs validates malformed GET URLs cleanly without crashing', () => {
  const serverPath = join(REPO_ROOT, 'applications', 'greyvale', 'server.mjs');
  // Verify valid JS syntax first
  execFileSync(process.execPath, ['--check', serverPath], { stdio: 'pipe' });
  const src = readFileSync(serverPath, 'utf8');
  assert.ok(src.includes("send({ error: 'Malformed request URL.' }, 400)"), 'GET handler returns clean HTTP 400 on malformed URLs');
  assert.ok(src.includes('decodeURIComponent(pathname.slice(5))'), 'GET /why/ decodes pathname inside guarded try/catch');
});

