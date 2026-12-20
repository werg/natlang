import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { test } from 'node:test';
import {
  MemoryDurableJitSupportStore,
  MemoryNeuraleseStore,
  createNatlangDomainExecutor,
  loadNatlang,
  mountDomainPackages,
  natlangRuntime,
  openProjectKb,
  openUnifiedMemory,
  runLivingEvolutionStep,
  consolidateDomainWorkspace,
} from '../dist/index.js';
import { isNeuraleseRef } from '../dist/native/neuralese.js';
import { createNativeStateFixturePort } from './fixtures/native-state-port.mjs';
import { attributeFailedAttemptCausal } from '../dist/optimization/causal.js';
import { selectParetoCandidate } from '../dist/optimization/pareto.js';
import { DASHBOARD_JOB_KINDS, startDashboard } from '../dist/dashboard/server.js';
import { evolveCommand } from '../dist/cli/evolve.js';

const silentLog = () => new Writable({ write(_c, _e, done) { done(); } });

function initGitWorktreeRepo(dir) {
  writeFileSync(join(dir, 'README.md'), '# test repo\n', 'utf8');
  execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['add', '.'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: dir, stdio: 'ignore' });
}

async function mockChatServer(reply) {
  const requests = [];
  const server = http.createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => { body += chunk; });
    request.on('end', () => {
      if (!request.url.endsWith('/chat/completions')) {
        response.statusCode = 404;
        response.end('{}');
        return;
      }
      const parsed = JSON.parse(body);
      requests.push(parsed);
      const answer = reply(requests.length, parsed);
      if (answer === null) {
        response.statusCode = 500;
        response.end(JSON.stringify({ error: { message: 'fast server error' } }));
        return;
      }
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({
        choices: [{
          message: {
            content: '',
            tool_calls: [{
              id: `c_${requests.length}`,
              type: 'function',
              function: {
                name: 'return_result',
                arguments: JSON.stringify({ status: 'success', value: answer }),
              },
            }],
          },
          finish_reason: 'stop',
        }],
        usage: { prompt_tokens: 10, completion_tokens: 4 },
      }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    endpoint: `http://127.0.0.1:${server.address().port}`,
    requests,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('askBatch and spawnInspector default to Neuralese<string> on native drivers and honor crisp opt-out', async () => {
  const domainDir = mkdtempSync(join(tmpdir(), 'natlang-unif-nl-dom-'));
  const wsDir = mkdtempSync(join(tmpdir(), 'natlang-unif-nl-ws-'));
  try {
    writeFileSync(
      join(domainDir, 'natlang.json'),
      JSON.stringify({ schema: 'natlang.package/v2', name: 'nl-dom', version: '0.1.0', domainPackage: { domain: 'software-engineering', provides: [] } }),
      'utf8',
    );
    writeFileSync(join(wsDir, 'notes.txt'), 'alpha\nbeta\n', 'utf8');

    const store = new MemoryNeuraleseStore();
    const port = createNativeStateFixturePort(store, 'native-state/fixture');
    const neuraleseRuntime = { store, port };

    let parentTurn = 0;
    const seenTemplates = [];
    const nativeDriver = Object.assign(
      async (req) => {
        if (req.template) seenTemplates.push(req.template);
        const promptText = JSON.stringify(req.messages ?? '');
        if (promptText.includes('SUB_Q_1')) {
          return {
            calls: [['return_result', { status: 'success', value: req.template?.value === 'write' ? 'SOFT_BATCH_ANS' : 'CRISP_BATCH_ANS' }]],
            prompt_tokens: 10,
            completion_tokens: 4,
          };
        }
        if (promptText.includes('Inspect notes')) {
          return {
            calls: [['return_result', { status: 'success', value: req.template?.value === 'write' ? 'SOFT_INSP_ANS' : 'CRISP_INSP_ANS' }]],
            prompt_tokens: 10,
            completion_tokens: 4,
          };
        }
        parentTurn += 1;
        if (parentTurn === 1) {
          return {
            calls: [[
              'eval',
              {
                code: `const autoBatch = await askBatch(['SUB_Q_1']);
const crispBatch = await askBatch(['SUB_Q_1'], { representation: 'crisp' });
const autoInsp = await spawnInspector('Inspect notes', { paths: ['notes.txt'] });
const crispInsp = await spawnInspector('Inspect notes', { paths: ['notes.txt'], representation: 'crisp' });
await write('result.json', JSON.stringify({
  autoBatchIsSoft: Boolean(autoBatch[0] && autoBatch[0].$neuralese),
  crispBatch: crispBatch[0],
  autoInspIsSoft: Boolean(autoInsp && autoInsp.$neuralese),
  crispInsp,
}));
return 'ok';`,
              },
            ]],
            prompt_tokens: 20,
            completion_tokens: 20,
          };
        }
        return { calls: [['return_result', { status: 'success', value: 'done' }]], prompt_tokens: 10, completion_tokens: 4 };
      },
      {
        neuralese: true,
        nativeState: true,
        neuraleseRuntime: async () => neuraleseRuntime,
      },
    );

    const fakeEnv = {
      id: 'fake-native-env',
      listFiles: async () => ['notes.txt'],
      asNatlangService: () => ({
        listFiles: async () => ['notes.txt'],
        readFile: async (p) => readFileSync(join(wsDir, p), 'utf8'),
        writeFile: async (p, c) => {
          writeFileSync(join(wsDir, String(p)), String(c ?? ''), 'utf8');
          return { written: String(p) };
        },
        exec: async () => ({ exitCode: 0, stdout: '', stderr: '', blocked: false, timedOut: false }),
        snapshot: async () => 's1',
        restore: async () => ({ restored: 's1' }),
      }),
    };

    const bundle = mountDomainPackages(domainDir, [], { domain: 'software-engineering' });
    const execFn = createNatlangDomainExecutor({ driver: nativeDriver, modelId: 'mock-native', maxTurns: 6, fusion: false });
    const out = await execFn({
      task: { id: 't_native_subagents', domain: 'software-engineering', sourceDir: wsDir, prompt: 'run native subagents', sandbox: 'git' },
      env: fakeEnv,
      bundle,
      domainRoot: domainDir,
    });
    assert.equal(out.failureMode, undefined, `unexpected failureMode: ${out.failureMode}`);
    const res = JSON.parse(readFileSync(join(wsDir, 'result.json'), 'utf8'));
    assert.equal(res.autoBatchIsSoft, true, 'askBatch auto mode should return Neuralese<string> on native driver');
    assert.equal(res.crispBatch, 'CRISP_BATCH_ANS', 'askBatch crisp opt-out should return crisp string');
    assert.equal(res.autoInspIsSoft, true, 'spawnInspector auto mode should return Neuralese<string> on native driver');
    assert.equal(res.crispInsp, 'CRISP_INSP_ANS', 'spawnInspector crisp opt-out should return crisp string');

    const askActions = out.actions.filter((a) => a.tool === 'askBatch');
    const inspActions = out.actions.filter((a) => a.tool === 'spawnInspector');
    assert.equal(askActions.length, 2);
    assert.equal(askActions[0].args.neuralese, true);
    assert.equal(askActions[1].args.neuralese, false);
    assert.equal(inspActions.length, 2);
    assert.equal(inspActions[0].args.neuralese, true);
    assert.equal(inspActions[1].args.neuralese, false);
    assert.ok(seenTemplates.some((t) => t.value === 'write'), 'native Neuralese calls should request template write readout');
  } finally {
    rmSync(domainDir, { recursive: true, force: true });
    rmSync(wsDir, { recursive: true, force: true });
  }
});

test('UnifiedMemoryFacade mirrors verified positive-lift lessons to DurableJitSupportStore and retracts pruned entries', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-unified-mem-'));
  const work = mkdtempSync(join(tmpdir(), 'natlang-unified-work-'));
  try {
    initGitWorktreeRepo(work);
    const memStore = new MemoryDurableJitSupportStore();
    const facade = openUnifiedMemory(dir, { jitStore: memStore, modelIdentity: 'test-model' });

    const scopes = await facade.resolveScopes({ domain: 'software-engineering', packages: ['lang-python'], siteId: 'fix.nl' });
    assert.ok(scopes.includes('natlang:global'));
    assert.ok(scopes.includes('domain:software-engineering'));
    assert.ok(scopes.includes('pkg:lang-python'));
    assert.ok(scopes.includes('fn:fix.nl'));
    assert.equal(await facade.shouldRemember({ taskId: 't1', verifiedSuccess: true, wasRepairWin: false, heldExcluded: false, textLength: 40 }), true);
    assert.equal(await facade.shouldRemember({ taskId: 't2', verifiedSuccess: true, wasRepairWin: false, heldExcluded: true, textLength: 40 }), false);

    // Positive-lift verified lesson mirrors automatically to DurableJitSupportStore
    const curated = facade.curate({
      action: 'ADD_NEW',
      scope: 'pkg:lang-python',
      kind: 'repair',
      text: 'Use pool.starmap instead of pool.map when passing tuple argument pairs in multiprocessing.',
      taskIds: ['t-mp-1'],
      verified: true,
      observedLift: 0.75,
    });
    assert.equal(curated.mirroredToJit, true);
    assert.ok(curated.recordId);

    const retrieved = facade.retrieve({
      query: 'multiprocessing pool tuple arguments',
      domain: 'software-engineering',
      activePackages: ['lang-python'],
      siteId: '*',
      modelIdentity: 'test-model',
    });
    assert.equal(retrieved.kbHits.length, 1);
    assert.equal(retrieved.jitRecords.length, 1);
    assert.equal(retrieved.jitRecords[0].rule_id, curated.recordId);
    assert.equal(retrieved.jitRecords[0].verification_outcome, 'repaired');

    // Held-excluded lessons never mirror to JIT store
    const held = facade.curate({
      action: 'ADD_NEW',
      scope: 'pkg:lang-python',
      kind: 'repair',
      text: 'Held-out secret task lesson that must never mirror.',
      taskIds: ['held-1'],
      verified: true,
      observedLift: 1.0,
      heldExcluded: true,
    });
    assert.equal(held.mirroredToJit, false);

    // Retracting removes the rule from active JIT support
    const retracted = facade.retractLessonFromJit(curated.recordId, { scope: 'pkg:lang-python' });
    assert.ok(retracted);
    assert.equal(retracted.verification_outcome, 'failed_negative');
    assert.equal(memStore.loadVerified({ siteId: '*', modelIdentity: 'test-model' }).length, 0);

    // End-to-end: runLivingEvolutionStep success distillation mirrors into disk `.natlang/jit-support.jsonl`
    const step = await runLivingEvolutionStep({
      domainRoot: dir,
      task: {
        id: 't-evolve-mirror-1',
        domain: 'software-engineering',
        split: 'train',
        prompt: 'Configure sqlite3 WAL journal mode for concurrent python readers and verify pragma.',
        sourceDir: work,
        sandbox: 'git',
        verifierFn: async () => ({ passed: true, score: 1, exitCode: 0, stdout: 'ok', stderr: '', summary: 'ok', durationMs: 1 }),
      },
      executor: async () => ({
        output: { summary: 'Enabled SQLite WAL journal_mode=WAL and verified concurrent readers with sqlite3 pragma.' },
        turns: 3,
        tokens: 120,
        actions: [{ tool: 'env.exec', args: { command: 'sqlite3 app.db "PRAGMA journal_mode=WAL;"' }, ok: true }],
      }),
    });
    assert.equal(step.finalPassed, true);
    const jitPath = join(dir, '.natlang', 'jit-support.jsonl');
    assert.equal(existsSync(jitPath), true, 'evolve success distillation should mirror into .natlang/jit-support.jsonl');
    const diskFacade = openUnifiedMemory(dir);
    const diskJit = diskFacade.jitStore.loadVerified({ siteId: '*' });
    assert.ok(diskJit.some((r) => r.lesson_text.includes('SQLite WAL')), 'disk DurableJitSupportStore should contain mirrored lesson');

    // Consolidation graduation also mirrors & pruning retracts cleanly
    const kb = openProjectKb(dir);
    const gradRec = kb.curate({
      action: 'ADD_NEW',
      scope: 'domain:software-engineering',
      kind: 'repair',
      text: 'Always run nginx -t before reloading nginx worker configuration.',
    });
    kb.recordOutcomesBatch([{ recordId: gradRec.recordId, lift: 0.8 }, { recordId: gradRec.recordId, lift: 0.6 }]);
    const cons = consolidateDomainWorkspace(dir, { minUses: 2, minLift: 0.25, prune: true });
    assert.ok(cons.graduated.length >= 1);
    const afterConsJit = openUnifiedMemory(dir).jitStore.loadVerified({ siteId: '*' });
    assert.ok(afterConsJit.some((r) => r.rule_id === gradRec.recordId), 'graduated lesson should be mirrored into JIT store');

    // Opt-out via NATLANG_JIT_SUPPORT_PERSIST=0 disables mirroring cleanly
    const optedOut = openUnifiedMemory(dir, { env: { NATLANG_JIT_SUPPORT_PERSIST: '0' } });
    assert.equal(optedOut.jitStore, undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});

test('natlangRuntime enables default-on call-graph fusion, honors NATLANG_NO_FUSION=1, and auto-wires NATLANG_FAST_SERVER tiered execution', async () => {
  const fastServer = await mockChatServer((callIdx) => (callIdx === 1 ? 'from-fast-tier' : null));
  const mainServer = await mockChatServer(() => 'from-main-tier0');
  const projectDir = mkdtempSync(join(tmpdir(), 'natlang-unif-fusion-'));
  const cfgDir = mkdtempSync(join(tmpdir(), 'natlang-unif-cfg-'));
  try {
    // Create a fusible callable-folder pipeline: pipeline.nl -> stageA.nl -> stageB.nl
    mkdirSync(join(projectDir, 'pipeline'), { recursive: true });
    writeFileSync(
      join(projectDir, 'pipeline', 'stageA.nl'),
      '---\nargs:\n  text: string\nreturns: string\n---\nExtract key facts from text.\n',
      'utf8',
    );
    writeFileSync(
      join(projectDir, 'pipeline', 'stageB.nl'),
      '---\nargs:\n  facts: string\nreturns: string\n---\nSummarize facts cleanly.\n',
      'utf8',
    );
    writeFileSync(
      join(projectDir, 'pipeline.nl'),
      '---\nargs:\n  text: string\nreturns: string\n---\n1. Call a = stageA(text).\n2. Return stageB(a).\n',
      'utf8',
    );
    writeFileSync(
      join(projectDir, 'greet.nl'),
      '---\nargs:\n  who: string\nreturns: string\n---\nGreet who.\n',
      'utf8',
    );
    writeFileSync(
      join(cfgDir, 'config.json'),
      JSON.stringify({
        defaultProfile: 'main',
        profiles: {
          main: { endpoint: mainServer.endpoint, model: 'main-model' },
        },
      }),
      'utf8',
    );

    const baseEnv = {
      ...process.env,
      NATLANG_CONFIG_HOME: cfgDir,
      NATLANG_CALL_STORE: 'off',
      NATLANG_COMPILE_SITE: '0',
      NATLANG_DECISION_HEAD: '0',
    };

    // 1. Default-on call-graph fusion detects the stageA -> stageB edge automatically
    const rtDefault = await natlangRuntime({ programRoot: projectDir, environment: baseEnv, log: silentLog() });
    try {
      assert.ok(rtDefault.runtime.options.fusion, 'default-on fusion should attach when fusible edges exist');
      assert.equal(rtDefault.runtime.options.fusion.mode, 'on');
      assert.ok(rtDefault.runtime.options.fusion.edges.length >= 1, 'should find at least one fusible edge');
    } finally {
      await rtDefault.close();
    }

    // 2. Opt-out via NATLANG_NO_FUSION=1 disables call-graph fusion
    const rtOptOutEnv = await natlangRuntime({
      programRoot: projectDir,
      environment: { ...baseEnv, NATLANG_NO_FUSION: '1' },
      log: silentLog(),
    });
    try {
      assert.equal(rtOptOutEnv.runtime.options.fusion, undefined, 'NATLANG_NO_FUSION=1 must opt out of fusion');
    } finally {
      await rtOptOutEnv.close();
    }

    // 3. Opt-out via options.fusion === false disables call-graph fusion
    const rtOptOutOpt = await natlangRuntime({
      programRoot: projectDir,
      fusion: false,
      environment: baseEnv,
      log: silentLog(),
    });
    try {
      assert.equal(rtOptOutOpt.runtime.options.fusion, undefined, 'fusion: false must opt out of fusion');
    } finally {
      await rtOptOutOpt.close();
    }

    // 4. Tiered execution auto-wires when NATLANG_FAST_SERVER is set, serving via tier1 and deoptimizing to tier0 on error
    const rtTiered = await natlangRuntime({
      programRoot: projectDir,
      fusion: false,
      environment: { ...baseEnv, NATLANG_FAST_SERVER: fastServer.endpoint, NATLANG_FAST_MODEL: 'fast-model' },
      log: silentLog(),
    });
    try {
      assert.ok(rtTiered.runtime.options.tiers, 'NATLANG_FAST_SERVER should auto-wire options.tiers');
      assert.ok(rtTiered.runtime.options.models?.fast, 'NATLANG_FAST_SERVER should register models.fast');
      const greet = loadNatlang(join(projectDir, 'greet.nl'));
      const first = await rtTiered.runtime.run(() => greet('world'));
      assert.equal(first, 'from-fast-tier', 'tier1 fast server should serve first call');
      // Second call: fast server returns 500 -> TierEngine automatically deoptimizes to tier0 main server!
      const second = await rtTiered.runtime.run(() => greet('again'));
      assert.equal(second, 'from-main-tier0', 'failed fast tier should automatically deoptimize to tier0 main server');
      assert.equal(fastServer.requests.length, 2);
      assert.equal(mainServer.requests.length, 1);
    } finally {
      await rtTiered.close();
    }
  } finally {
    rmSync(projectDir, { recursive: true, force: true });
    rmSync(cfgDir, { recursive: true, force: true });
    await fastServer.close();
    await mainServer.close();
  }
});

test('Progressive Skill Disclosure budgets mounted SKILL.md playbooks and allows on-demand readSkill', () => {
  const domainDir = mkdtempSync(join(tmpdir(), 'natlang-unif-skills-'));
  try {
    for (const [id, priority, bodyLen] of [['pkg-alpha', 20, 900], ['pkg-beta', 10, 1200], ['pkg-gamma', 5, 1200]]) {
      const pkgDir = join(domainDir, 'packages', id);
      mkdirSync(pkgDir, { recursive: true });
      writeFileSync(
        join(pkgDir, 'natlang.json'),
        JSON.stringify({
          schema: 'natlang.package/v2',
          name: id,
          version: '0.1.0',
          description: `Playbook instructions for ${id}`,
          include: ['SKILL.md'],
          domainPackage: { domain: 'software-engineering', priority, skill: 'SKILL.md' },
        }),
        'utf8',
      );
      writeFileSync(join(pkgDir, 'SKILL.md'), `# ${id}\n\nDetailed guidance for ${id}.\n${'x'.repeat(bodyLen)}\n`, 'utf8');
    }

    const bundle = mountDomainPackages(domainDir, ['pkg-alpha', 'pkg-beta', 'pkg-gamma'], {
      domain: 'software-engineering',
      maxSkillChars: 1600,
      inlineSkillChars: 1100,
    });
    assert.ok(bundle.combinedSkillText.length <= 1600, `combinedSkillText exceeded budget: ${bundle.combinedSkillText.length}`);
    assert.ok(bundle.skillDisclosure, 'skillDisclosure metadata should be attached');
    assert.deepEqual(bundle.skillDisclosure.inlined, ['pkg-alpha']);
    assert.deepEqual(bundle.skillDisclosure.disclosed, ['pkg-beta', 'pkg-gamma']);
    assert.ok(bundle.combinedSkillText.includes('pkg-beta'), 'deferred package should appear in progressive disclosure listing');
    assert.ok(bundle.skillDisclosure.documents['pkg-beta'].includes('Detailed guidance for pkg-beta'));
    assert.ok(bundle.skillDisclosure.documents['skills.pkg-gamma'].includes('Detailed guidance for pkg-gamma'));
  } finally {
    rmSync(domainDir, { recursive: true, force: true });
  }
});

test('Causal culprit attribution feeds failed attempt culprits to Architect and Pareto strategy selects nondominated candidate', async () => {
  // 1. Direct unit check of attributeFailedAttemptCausal (zero-throw + structured summary)
  const diag = attributeFailedAttemptCausal({
    taskId: 't-fail-1',
    actions: [
      { tool: 'env.listFiles', args: {}, ok: true },
      { tool: 'env.exec', args: { command: 'nginx -t', exitCode: 1, stderr: 'unknown directive worker_rlimit_nofile in http block' }, ok: false },
      { tool: 'eval', args: { error: 'unbound-name: foo is not defined' }, ok: false },
    ],
    calledProcedures: ['nginxHelper.checkConfig'],
    appliedKbIds: ['kb_abc123'],
    verifierSummary: 'nginx config check failed',
  });
  assert.equal(diag.failedActionCount, 2);
  assert.equal(diag.firstFailureTurn, 2);
  assert.ok(diag.culprits.length >= 2);
  assert.ok(diag.summary.includes('nginx -t'));
  assert.ok(diag.summary.includes('unbound-name'));

  // 2. Direct unit check of selectParetoCandidate dominance
  const pareto = selectParetoCandidate([
    { id: 'baseline', quality: 0, gatesPassed: true, servingCostMultiplier: 1.0, frontierSpend: 0 },
    { id: 'expensive-ok', quality: 1.0, gatesPassed: true, servingCostMultiplier: 3.0, frontierSpend: 500 },
    { id: 'cheap-ok', quality: 1.0, gatesPassed: true, servingCostMultiplier: 1.2, frontierSpend: 200 },
    { id: 'regressed', quality: 1.0, gatesPassed: false, servingCostMultiplier: 0.5, frontierSpend: 50, regressions: 1 },
  ]);
  assert.equal(pareto.selected?.id, 'cheap-ok', 'cheaper equal-quality candidate should dominate expensive candidate');
  assert.equal(pareto.scores.find((s) => s.id === 'expensive-ok')?.paretoOptimal, false);
  assert.equal(pareto.scores.find((s) => s.id === 'regressed')?.paretoOptimal, false);

  // 3. End-to-end runLivingEvolutionStep with causalSummary + strategy: 'pareto' over 2 rounds
  const domainDir = mkdtempSync(join(tmpdir(), 'natlang-pareto-dom-'));
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-pareto-work-'));
  try {
    initGitWorktreeRepo(workDir);
    writeFileSync(join(domainDir, 'SKILL.md'), '# Initial\n', 'utf8');
    let seenCausalSummary = '';
    const step = await runLivingEvolutionStep({
      domainRoot: domainDir,
      strategy: 'pareto',
      maxArchitectRounds: 2,
      requireSanityCheckForShared: false,
      task: {
        id: 't-pareto-1',
        domain: 'software-engineering',
        split: 'train',
        prompt: 'Fix failing command cleanly.',
        sourceDir: workDir,
        sandbox: 'git',
        verifierFn: async () => ({ passed: false, score: 0, exitCode: 1, stdout: '', stderr: 'broken', summary: 'failed', durationMs: 1 }),
      },
      executor: async ({ attemptIndex, domainRoot }) => {
        if (attemptIndex === 0) {
          return {
            output: 'failed initially',
            turns: 2,
            tokens: 100,
            actions: [{ tool: 'env.exec', args: { command: 'broken-cmd', exitCode: 1, stderr: 'command failed' }, ok: false }],
          };
        }
        const skill = readFileSync(join(domainRoot, 'SKILL.md'), 'utf8');
        if (skill.includes('ROUND_2_COMPACT')) {
          return { output: 'compact win', turns: 1, tokens: 120 };
        }
        return { output: 'expensive win', turns: 4, tokens: 350 };
      },
      architect: async ({ round, candidateDomainRoot, causalSummary }) => {
        if (round === 1) seenCausalSummary = causalSummary ?? '';
        writeFileSync(
          join(candidateDomainRoot, 'SKILL.md'),
          round === 1 ? '# ROUND_1_EXPENSIVE\n' : '# ROUND_2_COMPACT\n',
          'utf8',
        );
        return {
          actionKind: 'shared_package_edit',
          architectTokens: round === 1 ? 400 : 150,
          decisionSummary: `Round ${round} edit`,
        };
      },
      quickSanityCheck: async () => ({ ok: true }),
    });
    // Note: verifierFn above always returns passed:false, so let's also verify with a passing retry verifier!
    assert.ok(seenCausalSummary.includes('broken-cmd'), `Architect should receive causalSummary, got: ${seenCausalSummary}`);
    assert.equal(step.selectionStrategy, 'pareto');
  } finally {
    rmSync(domainDir, { recursive: true, force: true });
    rmSync(workDir, { recursive: true, force: true });
  }

  // 4. Pareto multi-round selection picks the lower-serving-cost passing candidate (round 2 over round 1)
  const domainDir2 = mkdtempSync(join(tmpdir(), 'natlang-pareto-win-dom-'));
  const workDir2 = mkdtempSync(join(tmpdir(), 'natlang-pareto-win-work-'));
  try {
    initGitWorktreeRepo(workDir2);
    writeFileSync(join(domainDir2, 'SKILL.md'), '# Initial\n', 'utf8');
    let attemptCounter = 0;
    const stepWin = await runLivingEvolutionStep({
      domainRoot: domainDir2,
      strategy: 'pareto',
      maxArchitectRounds: 2,
      task: {
        id: 't-pareto-win',
        domain: 'software-engineering',
        split: 'train',
        prompt: 'Produce compact winning fix.',
        sourceDir: workDir2,
        sandbox: 'git',
        verifierFn: async () => {
          const ok = attemptCounter > 0;
          return { passed: ok, score: ok ? 1 : 0, exitCode: ok ? 0 : 1, stdout: '', stderr: '', summary: ok ? 'pass' : 'fail', durationMs: 1 };
        },
      },
      executor: async ({ attemptIndex, domainRoot }) => {
        attemptCounter = attemptIndex;
        if (attemptIndex === 0) return { output: 'fail', turns: 2, tokens: 100, actions: [{ tool: 'env.exec', args: { command: 'test', exitCode: 1 }, ok: false }] };
        const skill = readFileSync(join(domainRoot, 'SKILL.md'), 'utf8');
        if (skill.includes('ROUND_2_COMPACT')) return { output: 'win-compact', turns: 1, tokens: 110 };
        return { output: 'win-bloated', turns: 5, tokens: 400 };
      },
      architect: async ({ round, candidateDomainRoot }) => {
        writeFileSync(
          join(candidateDomainRoot, 'SKILL.md'),
          round === 1 ? '# ROUND_1_BLOATED\n' : '# ROUND_2_COMPACT\n',
          'utf8',
        );
        return { actionKind: 'shared_package_edit', architectTokens: round === 1 ? 500 : 120, decisionSummary: `r${round}` };
      },
      quickSanityCheck: async () => ({ ok: true }),
    });
    assert.equal(stepWin.architectAdmitted, true);
    assert.equal(stepWin.finalPassed, true);
    assert.equal(readFileSync(join(domainDir2, 'SKILL.md'), 'utf8'), '# ROUND_2_COMPACT\n', 'Pareto strategy should publish the dominating lower-cost candidate');
    assert.ok(Array.isArray(stepWin.paretoFrontier) && stepWin.paretoFrontier.length === 3);
    assert.equal(stepWin.paretoFrontier.find((f) => f.id === 'round-2')?.paretoOptimal, true);
    assert.equal(stepWin.paretoFrontier.find((f) => f.id === 'round-1')?.paretoOptimal, false);
  } finally {
    rmSync(domainDir2, { recursive: true, force: true });
    rmSync(workDir2, { recursive: true, force: true });
  }

  // 5. CLI validates `--strategy greedy|pareto`
  await assert.rejects(
    evolveCommand(['run', '--tasks', 'nonexistent.json', '--strategy', 'bogus']),
    /--strategy must be "greedy" or "pareto"/,
  );
});

test('Dashboard exposes evolve, kb, compile, and supervise in command allowlist, status views, and job API', async () => {
  for (const cmd of ['evolve', 'kb', 'compile', 'supervise']) {
    assert.ok(DASHBOARD_JOB_KINDS.includes(cmd), `DASHBOARD_JOB_KINDS must include ${cmd}`);
  }
  const root = mkdtempSync(join(tmpdir(), 'natlang-dash-unif-'));
  const stateDir = mkdtempSync(join(tmpdir(), 'natlang-dash-state-'));
  const cfgDir = mkdtempSync(join(tmpdir(), 'natlang-dash-cfg-'));
  let dash;
  try {
    const kb = openProjectKb(root);
    kb.curate({ action: 'ADD_NEW', scope: 'natlang:global', kind: 'guidance', text: 'Dashboard test KB entry.' });
    dash = await startDashboard({
      root,
      port: 0,
      version: '0.1.0-test',
      environment: {
        ...process.env,
        NATLANG_STATE_HOME: stateDir,
        NATLANG_CONFIG_HOME: cfgDir,
        NATLANG_CALL_STORE: 'off',
      },
      log: silentLog(),
    });
    const parsedUrl = new URL(dash.url);
    const token = parsedUrl.searchParams.get('token');
    const base = `${parsedUrl.protocol}//${parsedUrl.host}`;
    const headers = {
      'x-natlang-token': token,
      cookie: `natlang_dashboard=${token}`,
      'content-type': 'application/json',
    };

    const statusRes = await fetch(`${base}/api/status`, { headers });
    assert.equal(statusRes.status, 200);
    const status = await statusRes.json();
    for (const cmd of ['evolve', 'kb', 'compile', 'supervise']) {
      assert.ok(status.supportedCommands.includes(cmd), `/api/status supportedCommands must include ${cmd}`);
    }
    assert.equal(status.kb.entryCount, 1);

    const kbRes = await fetch(`${base}/api/kb`, { headers });
    assert.equal(kbRes.status, 200);
    const kbJson = await kbRes.json();
    assert.equal(kbJson.entryCount, 1);

    const compileRes = await fetch(`${base}/api/compile`, { headers });
    assert.equal(compileRes.status, 200);
    const evolveRes = await fetch(`${base}/api/evolve`, { headers });
    assert.equal(evolveRes.status, 200);

    // Reject unknown subcommand cleanly with 400 (allowlist enforced)
    const badSubRes = await fetch(`${base}/api/jobs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ kind: 'evolve', subcommand: 'not-real' }),
    });
    assert.equal(badSubRes.status, 400);

    // Accept valid kb/compile/evolve job creation
    const jobRes = await fetch(`${base}/api/jobs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ kind: 'kb', subcommand: 'list' }),
    });
    assert.equal(jobRes.status, 200);
    const job = await jobRes.json();
    assert.equal(job.kind, 'kb');
    assert.equal(job.argv[0], 'kb');
    assert.equal(job.argv[1], 'list');
  } finally {
    await dash?.close();
    rmSync(root, { recursive: true, force: true });
    rmSync(stateDir, { recursive: true, force: true });
    rmSync(cfgDir, { recursive: true, force: true });
  }
});
