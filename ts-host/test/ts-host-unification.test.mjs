import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { test } from 'node:test';
import {
  FourChannelExporter,
  MemoryDurableJitSupportStore,
  MemoryNeuraleseStore,
  createNatlangDomainArchitect,
  createNatlangDomainExecutor,
  loadNatlang,
  mountDomainPackages,
  natlangRuntime,
  openProjectKb,
  openUnifiedMemory,
  runArchitecturalConsolidation,
  runLivingEvolutionStep,
  consolidateDomainWorkspace,
} from '../dist/index.js';
import { fingerprint } from '../dist/adaptation/identity.js';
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
    const seenPhases = [];
    const nativeDriver = Object.assign(
      async (req) => {
        if (req.template) seenTemplates.push(req.template);
        if (req.x_natlang_phase) seenPhases.push(req.x_natlang_phase);
        const promptText = JSON.stringify(req.messages ?? '');
        if (req.template?.value === 'decode') {
          return {
            calls: [['return_result', { status: 'success', value: 'DECODED_NEURALESE_VALUE' }]],
            prompt_tokens: 10,
            completion_tokens: 4,
          };
        }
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
const decodedSoft = await read(autoBatch[0]);
const fileText = await read('notes.txt');
await write('result.json', JSON.stringify({
  autoBatchIsSoft: Boolean(autoBatch[0] && autoBatch[0].$neuralese),
  crispBatch: crispBatch[0],
  autoInspIsSoft: Boolean(autoInsp && autoInsp.$neuralese),
  crispInsp,
  decodedSoft,
  fileText,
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
    assert.equal(res.decodedSoft, 'DECODED_NEURALESE_VALUE', 'await read(neuraleseRef) must decode Neuralese instead of calling readFile');
    assert.equal(res.fileText, 'alpha\nbeta\n', 'await read("notes.txt") must preserve sandbox file reading');
    assert.ok(seenPhases.includes('initial_executor'), `expected initial_executor phase, got ${JSON.stringify(seenPhases)}`);

    // Verify retry_executor and architect phases are tagged explicitly on model requests
    const retryPhases = [];
    const retryExec = createNatlangDomainExecutor({
      driver: async (req) => {
        retryPhases.push(req.x_natlang_phase);
        return { calls: [['return_result', { status: 'success', value: 'retry-done' }]], prompt_tokens: 5, completion_tokens: 2 };
      },
      modelId: 'mock-retry',
      fusion: false,
    });
    await retryExec({
      task: { id: 't_retry_phase', domain: 'software-engineering', sourceDir: wsDir, prompt: 'retry', sandbox: 'git' },
      env: fakeEnv,
      bundle,
      attemptIndex: 1,
      domainRoot: domainDir,
    });
    assert.deepEqual(retryPhases, ['retry_executor']);

    const archPhases = [];
    const archFn = createNatlangDomainArchitect({
      driver: async (req) => {
        archPhases.push(req.x_natlang_phase);
        return { calls: [['return_result', { status: 'success', value: { actionKind: 'shared_package_edit', decisionSummary: 'ok' } }]], prompt_tokens: 5, completion_tokens: 2 };
      },
      modelId: 'mock-arch',
      fusion: false,
    });
    await archFn({
      task: { id: 't_arch_phase', domain: 'software-engineering', sourceDir: wsDir, prompt: 'fix', sandbox: 'git' },
      env: fakeEnv,
      candidateDomainRoot: domainDir,
      bundle,
      initialRun: { output: 'fail', actions: [] },
      initialVerification: { passed: false, score: 0, exitCode: 1, stdout: '', stderr: '', summary: 'fail', durationMs: 1 },
      milestones: [],
    });
    assert.deepEqual(archPhases, ['architect']);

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
      taskIds: ['t-nginx-1', 't-nginx-2'],
      sourceGroups: ['grp-nginx-1', 'grp-nginx-2'],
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
    assert.ok(bundle.combinedSkillText.includes('await readSkill("pkg-beta")'), 'deferred listing must instruct await readSkill("<name>")');
    assert.equal(bundle.combinedSkillText.includes('read_code("skills.'), false, 'evolve progressive disclosure must never emit broken read_code("skills...") hints');
    assert.ok(bundle.warnings.every((w) => !w.includes('read_code("skills.')), 'warnings must not emit broken read_code("skills...") hints');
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

  // 2b. Passing repair MUST NEVER be dropped in favor of a failing baseline even on a score tie with higher cost/spend
  const tiePareto = selectParetoCandidate([
    { id: 'baseline', passed: false, quality: 0.5, gatesPassed: true, servingCostMultiplier: 1.0, frontierSpend: 0 },
    { id: 'round-1', passed: true, quality: 0.5, gatesPassed: true, servingCostMultiplier: 2.5, frontierSpend: 400 },
  ]);
  assert.equal(tiePareto.selected?.id, 'round-1', 'passing repair must strictly beat failing baseline on a score tie');
  assert.equal(tiePareto.scores.find((s) => s.id === 'round-1')?.paretoOptimal, true);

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

  // 4. Pareto stops cleanly after Round-1 pass (no redundant Round-2 burn) AND protects local_repair workspace state
  const domainDir2 = mkdtempSync(join(tmpdir(), 'natlang-pareto-win-dom-'));
  const workDir2 = mkdtempSync(join(tmpdir(), 'natlang-pareto-win-work-'));
  try {
    initGitWorktreeRepo(workDir2);
    writeFileSync(join(domainDir2, 'SKILL.md'), '# Initial\n', 'utf8');
    let attemptCounter = 0;
    const roundsRun = [];
    const stepWin = await runLivingEvolutionStep({
      domainRoot: domainDir2,
      strategy: 'pareto',
      maxArchitectRounds: 2,
      task: {
        id: 't-pareto-round1-stop',
        domain: 'software-engineering',
        split: 'train',
        prompt: 'Stop cleanly once round 1 passes.',
        sourceDir: workDir2,
        sandbox: 'git',
        verifierFn: async () => {
          const ok = attemptCounter > 0;
          return { passed: ok, score: ok ? 1 : 0, exitCode: ok ? 0 : 1, stdout: '', stderr: '', summary: ok ? 'pass' : 'fail', durationMs: 1 };
        },
      },
      executor: async ({ attemptIndex }) => {
        attemptCounter = attemptIndex;
        if (attemptIndex === 0) return { output: 'fail', turns: 2, tokens: 100, actions: [{ tool: 'env.exec', args: { command: 'test', exitCode: 1 }, ok: false }] };
        return { output: 'win-round1', turns: 5, tokens: 400 };
      },
      architect: async ({ round, candidateDomainRoot }) => {
        roundsRun.push(round);
        writeFileSync(join(candidateDomainRoot, 'SKILL.md'), `# ROUND_${round}_FIX\n`, 'utf8');
        return { actionKind: 'shared_package_edit', architectTokens: 500, decisionSummary: `r${round}` };
      },
      quickSanityCheck: async () => ({ ok: true }),
    });
    assert.equal(stepWin.architectAdmitted, true);
    assert.equal(stepWin.finalPassed, true);
    assert.deepEqual(roundsRun, [1], 'Pareto must stop cleanly after Round-1 pass instead of burning Round 2');
    assert.equal(readFileSync(join(domainDir2, 'SKILL.md'), 'utf8'), '# ROUND_1_FIX\n');
  } finally {
    rmSync(domainDir2, { recursive: true, force: true });
    rmSync(workDir2, { recursive: true, force: true });
  }

  // 4b. Multi-round Pareto (partial Round 1 -> passing Round 2) defers FourChannelExporter admission logs to the winner ONLY
  const domainDir3 = mkdtempSync(join(tmpdir(), 'natlang-pareto-export-dom-'));
  const workDir3 = mkdtempSync(join(tmpdir(), 'natlang-pareto-export-work-'));
  const exportDir3 = mkdtempSync(join(tmpdir(), 'natlang-pareto-export-out-'));
  try {
    initGitWorktreeRepo(workDir3);
    writeFileSync(join(domainDir3, 'SKILL.md'), '# Initial\n', 'utf8');
    const exporter = new FourChannelExporter({ outDir: exportDir3 });
    let attemptCounter = 0;
    const stepMulti = await runLivingEvolutionStep({
      domainRoot: domainDir3,
      strategy: 'pareto',
      maxArchitectRounds: 2,
      exporter,
      task: {
        id: 't-pareto-deferred-export',
        domain: 'software-engineering',
        split: 'train',
        prompt: 'Partial round 1 then passing round 2.',
        sourceDir: workDir3,
        sandbox: 'git',
        verifierFn: async () => {
          if (attemptCounter === 0) return { passed: false, score: 0, exitCode: 1, stdout: '', stderr: '', summary: 'fail', durationMs: 1 };
          if (attemptCounter === 1) return { passed: false, score: 0.5, exitCode: 1, stdout: '', stderr: '', summary: 'partial', durationMs: 1 };
          return { passed: true, score: 0.5, exitCode: 0, stdout: '', stderr: '', summary: 'pass', durationMs: 1 };
        },
      },
      executor: async ({ attemptIndex }) => {
        attemptCounter = attemptIndex;
        return { output: `attempt-${attemptIndex}`, turns: 1, tokens: attemptIndex === 2 ? 300 : 100 };
      },
      architect: async ({ round, candidateDomainRoot }) => {
        writeFileSync(join(candidateDomainRoot, 'SKILL.md'), `# ROUND_${round}_CAND\n`, 'utf8');
        openProjectKb(candidateDomainRoot).curate({
          action: 'ADD_NEW',
          scope: 'domain:software-engineering',
          kind: 'repair',
          text: `Round ${round} specific repair lesson for deferred export check.`,
        });
        return { actionKind: 'shared_package_edit', architectTokens: 100 * round, decisionSummary: `round-${round}` };
      },
      quickSanityCheck: async () => ({ ok: true }),
    });
    assert.equal(stepMulti.architectAdmitted, true);
    assert.equal(stepMulti.finalPassed, true);
    assert.equal(readFileSync(join(domainDir3, 'SKILL.md'), 'utf8'), '# ROUND_2_CAND\n', 'passing Round 2 must win over partial failing Round 1 even on score tie');
    const archRows = readFileSync(join(exportDir3, 'architect_trajectories.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const adaptRows = readFileSync(join(exportDir3, 'adaptation_episodes.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const kbRows = readFileSync(join(exportDir3, 'kb_curation_episodes.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(archRows.length, 2);
    assert.equal(archRows[0].admitted, false, 'non-winning Round 1 architect record must have admitted: false');
    assert.equal(archRows[1].admitted, true, 'winning Round 2 architect record must have admitted: true');
    assert.equal(adaptRows.length, 2);
    assert.equal(adaptRows[0].admitted, false, 'non-winning Round 1 adaptation record must have admitted: false');
    assert.equal(adaptRows[1].admitted, true, 'winning Round 2 adaptation record must have admitted: true');
    assert.equal(kbRows.length, 1, 'only the winning Round 2 KB curation record must be exported');
    assert.match(kbRows[0].text, /Round 2/);
  } finally {
    rmSync(domainDir3, { recursive: true, force: true });
    rmSync(workDir3, { recursive: true, force: true });
    rmSync(exportDir3, { recursive: true, force: true });
  }

  // 4c. Passing local_repair protects workspace state and never triggers a 2nd round / env.reset
  const domainDir4 = mkdtempSync(join(tmpdir(), 'natlang-pareto-local-dom-'));
  const workDir4 = mkdtempSync(join(tmpdir(), 'natlang-pareto-local-work-'));
  try {
    initGitWorktreeRepo(workDir4);
    let localRounds = 0;
    const stepLocal = await runLivingEvolutionStep({
      domainRoot: domainDir4,
      strategy: 'pareto',
      maxArchitectRounds: 2,
      task: {
        id: 't-pareto-local-repair',
        domain: 'software-engineering',
        split: 'train',
        prompt: 'Local repair preserves workspace.',
        sourceDir: workDir4,
        sandbox: 'git',
        verifierFn: async (wsRoot) => {
          const ok = existsSync(join(wsRoot, 'local-fix.txt'));
          return { passed: ok, score: ok ? 1 : 0, exitCode: ok ? 0 : 1, stdout: '', stderr: '', summary: ok ? 'pass' : 'fail', durationMs: 1 };
        },
      },
      executor: async () => ({ output: 'exec', turns: 1, tokens: 100 }),
      architect: async ({ env }) => {
        localRounds++;
        writeFileSync(join(env.workspaceRoot, 'local-fix.txt'), 'fixed\n', 'utf8');
        return { actionKind: 'local_repair', architectTokens: 50, decisionSummary: 'local fix' };
      },
    });
    assert.equal(stepLocal.architectAdmitted, true);
    assert.equal(stepLocal.finalPassed, true);
    assert.equal(localRounds, 1, 'local_repair must stop immediately without resetting workspace for a 2nd round');
  } finally {
    rmSync(domainDir4, { recursive: true, force: true });
    rmSync(workDir4, { recursive: true, force: true });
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

test('console.log preserves live Neuralese latent blocks into Turn 2 and crisp boundaries auto-unpack while sub-calls keep live handles', async () => {
  const domainDir = mkdtempSync(join(tmpdir(), 'natlang-unif-erg-dom-'));
  const wsDir = mkdtempSync(join(tmpdir(), 'natlang-unif-erg-ws-'));
  try {
    writeFileSync(
      join(domainDir, 'natlang.json'),
      JSON.stringify({ schema: 'natlang.package/v2', name: 'erg-dom', version: '0.1.0', domainPackage: { domain: 'software-engineering', provides: [] } }),
      'utf8',
    );
    writeFileSync(join(wsDir, 'notes.txt'), 'line1\nERROR: disk full\nline3\n', 'utf8');

    const store = new MemoryNeuraleseStore();
    const port = createNativeStateFixturePort(store, 'native-state/fixture');
    const neuraleseRuntime = { store, port };

    let parentTurn = 0;
    const parentTurnRequests = [];
    const childBatchRequests = [];
    const decodeCalls = [];
    const executedCommands = [];

    const collectNativeStateIds = (messages) => {
      const ids = [];
      for (const msg of messages ?? []) {
        if (Array.isArray(msg?.content)) {
          for (const part of msg.content) {
            if (part?.type === 'native_state' && typeof part.id === 'string') ids.push(part.id);
          }
        }
      }
      return ids;
    };

    const operatorRequests = [];
    const nativeDriver = Object.assign(
      async (req) => {
        // Inspect only the opening system+user messages so Turn 2 parent history never masquerades as a child call.
        const openingText = JSON.stringify((req.messages ?? []).slice(0, 2));
        if (req.invocation_id?.includes('#operator-')) {
          operatorRequests.push(req);
          return {
            text: 'COMPACTED_TOOL_OUTPUT_SUMMARY',
            prompt_tokens: 15,
            completion_tokens: 5,
          };
        }
        if (req.template?.value === 'decode') {
          const ids = collectNativeStateIds(req.messages);
          decodeCalls.push(ids);
          return {
            calls: [['return_result', { status: 'success', value: `UNPACKED:${ids[0] ?? 'none'}` }]],
            prompt_tokens: 10,
            completion_tokens: 4,
          };
        }
        // compressOutput child call
        if (openingText.includes('Compress a large tool output') || openingText.includes('Read `content` and compress')) {
          return {
            calls: [['return_result', { status: 'success', value: 'COMPRESSED_SOFT_LOG' }]],
            prompt_tokens: 10,
            completion_tokens: 4,
          };
        }
        // askBatch child call (either crisp prompt or live NeuraleseRef prompt!)
        if (openingText.includes('Answer one focused sub-query') || openingText.includes('Follow `instruction`')) {
          childBatchRequests.push(req);
          return {
            calls: [['return_result', { status: 'success', value: 'BATCH_SOFT_RESULT' }]],
            prompt_tokens: 10,
            completion_tokens: 4,
          };
        }

        parentTurn += 1;
        parentTurnRequests.push(req);
        if (parentTurn === 1) {
          // Turn 1: log an unassigned compressOutput ref AND an unassigned askBatch array of refs
          return {
            calls: [[
              'eval',
              {
                code: `console.log(await compressOutput('RAW_BIG_LOG_PAYLOAD', 'find errors'));
console.log(await askBatch(['ITEM_ONE']));`,
              },
            ]],
            prompt_tokens: 20,
            completion_tokens: 20,
          };
        }
        if (parentTurn === 2) {
          // Turn 2: pass live ref to askBatch (must stay Neuralese untouched!) AND pass live ref to crisp boundaries write/sh/searchOutput (must auto-unpack!)
          return {
            calls: [[
              'eval',
              {
                code: `const ref = await compressOutput('RAW_BIG_LOG_PAYLOAD', 'extract errors');
const forwarded = await askBatch([ref]);
await write('out.txt', ref);
await write('batch.txt', forwarded);
await sh(ref);
const searched = await env.searchOutput(ref, 'UNPACKED');
await write('meta.json', JSON.stringify({
  forwardedIsSoft: Boolean(forwarded[0] && forwarded[0].$neuralese),
  searchMatches: searched.matchCount,
}));`,
              },
            ]],
            prompt_tokens: 20,
            completion_tokens: 20,
          };
        }
        if (parentTurn === 3) {
          // Turn 3: trigger an oversized read_file (>8 KB) to verify automatic harness-level Neuralese compaction fires!
          return {
            calls: [['read_file', { path: 'big.log' }]],
            prompt_tokens: 15,
            completion_tokens: 10,
          };
        }
        return { calls: [['return_result', { status: 'success', value: 'completed' }]], prompt_tokens: 10, completion_tokens: 4 };
      },
      {
        neuralese: true,
        nativeState: true,
        neuraleseRuntime: async () => neuraleseRuntime,
      },
    );

    writeFileSync(join(wsDir, 'big.log'), `HEAD_MARKER\n${'diagnostic line of output\n'.repeat(600)}TAIL_MARKER\n`, 'utf8');

    const fakeEnv = {
      id: 'fake-erg-env',
      listFiles: async () => ['notes.txt'],
      asNatlangService: () => ({
        listFiles: async () => ['notes.txt'],
        readFile: async (p) => readFileSync(join(wsDir, p), 'utf8'),
        writeFile: async (p, c) => {
          const text = Array.isArray(c) ? c.join('\n') : String(c ?? '');
          writeFileSync(join(wsDir, String(p)), text, 'utf8');
          return { ok: true, path: String(p) };
        },
        exec: async (cmd) => {
          executedCommands.push(cmd);
          return { exitCode: 0, stdout: '', stderr: '', durationMs: 1, blocked: false, timedOut: false };
        },
        snapshot: async () => 's1',
        restore: async () => ({ ok: true, snapshotId: 's1' }),
      }),
    };

    const bundle = mountDomainPackages(domainDir, [], { domain: 'software-engineering' });
    const execFn = createNatlangDomainExecutor({ driver: nativeDriver, modelId: 'mock-native-erg', maxTurns: 6, fusion: false });
    const out = await execFn({
      task: { id: 't_erg_1', domain: 'software-engineering', sourceDir: wsDir, prompt: 'test neuralese ergonomics', sandbox: 'git' },
      env: fakeEnv,
      bundle,
      domainRoot: domainDir,
    });
    assert.equal(out.failureMode, undefined, `unexpected failureMode: ${out.failureMode}`);

    // 1. Verify Turn 2 parent context ACTUALLY received live native_state parts from Turn 1's console.log(await compressOutput(...)) and console.log(await askBatch(...))!
    assert.ok(parentTurnRequests.length >= 2, `expected >=2 parent turns, got ${parentTurnRequests.length}`);
    const turn2NativeIds = collectNativeStateIds(parentTurnRequests[1].messages);
    assert.ok(
      turn2NativeIds.length >= 2,
      `expected Turn 2 parent context to receive >=2 live native_state blocks from console.log(compressOutput) & console.log(askBatch), got ${JSON.stringify(turn2NativeIds)}`,
    );

    // 2. Verify askBatch([ref]) forwarded the live native_state part untouched into the child call (zero premature unpacking!)
    const forwardedChildReq = childBatchRequests.find((req) => collectNativeStateIds(req.messages).length > 0);
    assert.ok(forwardedChildReq, 'askBatch([ref]) must pass live native_state part into child prompt without unpacking');

    // 3. Verify crisp boundaries (write, write array, sh, env.searchOutput) auto-unpacked NeuraleseRef cleanly
    const outTxt = readFileSync(join(wsDir, 'out.txt'), 'utf8');
    assert.match(outTxt, /^UNPACKED:nzs1_/, `write('out.txt', ref) should auto-unpack NeuraleseRef, got: ${outTxt}`);
    const batchTxt = readFileSync(join(wsDir, 'batch.txt'), 'utf8');
    assert.match(batchTxt, /^UNPACKED:nzs1_/, `write('batch.txt', [ref]) should auto-unpack array of NeuraleseRefs, got: ${batchTxt}`);
    assert.ok(executedCommands.some((c) => /^UNPACKED:nzs1_/.test(c)), `sh(ref) should auto-unpack NeuraleseRef, got: ${JSON.stringify(executedCommands)}`);
    const meta = JSON.parse(readFileSync(join(wsDir, 'meta.json'), 'utf8'));
    assert.equal(meta.forwardedIsSoft, true, 'askBatch([ref]) should return NeuraleseRef on native driver');
    assert.equal(meta.searchMatches, 1, 'env.searchOutput(ref, pattern) should auto-unpack NeuraleseRef and match');
    assert.ok(decodeCalls.length >= 4, `expected decode calls at crisp boundaries, got ${decodeCalls.length}`);

    // 4. Verify EXECUTOR_NL_SOURCE uses idiomatic Promise.all (never advertises bespoke askBatch/compressOutput as primary tools)
    const openingText = JSON.stringify(parentTurnRequests[0].messages);
    assert.ok(openingText.includes('Promise.all'), 'EXECUTOR_NL_SOURCE should teach standard JS Promise.all fan-out');
    assert.equal(openingText.includes('await askBatch('), false, 'EXECUTOR_NL_SOURCE should not advertise bespoke askBatch wrapper');
    assert.equal(openingText.includes('await compressOutput('), false, 'EXECUTOR_NL_SOURCE should not advertise manual compressOutput wrapper');

    // 5. Verify automatic harness-level Neuralese compaction (`compact-value` operator) fired on oversized read_file output!
    assert.ok(operatorRequests.length >= 1, `expected automatic harness-level Neuralese compaction operator call on >8KB read_file, got ${operatorRequests.length}`);
    assert.ok(parentTurnRequests.length >= 4, `expected >=4 parent turns, got ${parentTurnRequests.length}`);
    const turn4Text = JSON.stringify(parentTurnRequests[3].messages);
    assert.ok(turn4Text.includes('Compacted value:'), 'Turn 4 should receive automatic harness-level compacted native state block');
  } finally {
    rmSync(domainDir, { recursive: true, force: true });
    rmSync(wsDir, { recursive: true, force: true });
  }
});

test('UnifiedMemoryFacade unifies ProjectKbStore, DurableJitSupportStore, CapabilityGraph, CompiledArtifacts, and architectural consolidation retraction', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-unified-full-'));
  try {
    writeFileSync(
      join(dir, 'natlang.json'),
      JSON.stringify({ schema: 'natlang.package/v2', name: 'unified-full-dom', version: '0.1.0', domainPackage: { domain: 'software-engineering', provides: [] } }),
      'utf8',
    );
    writeFileSync(
      join(dir, 'route.nl'),
      '---\nargs:\n  input: string\nreturns: string\n---\nRoute input.\n',
      'utf8',
    );

    const facade = openUnifiedMemory(dir, { modelIdentity: 'test-model' });

    // 1. CapabilityGraph: record, rank, and prune through UnifiedMemoryFacade
    facade.recordCapabilityOutcomes([
      { id: 'cap.strong', passed: true, turns: 1, tokens: 50, environment: 'git-worktree' },
      { id: 'cap.weak', passed: false, criticalFailure: true, turns: 4, tokens: 300, environment: 'git-worktree', failureMode: 'timeout' },
      { id: 'cap.unused', availableOnly: true, passed: false, environment: 'git-worktree' },
    ]);
    assert.equal(existsSync(facade.capabilityGraphPath()), true);
    const ranked = facade.rankWeakCapabilities();
    assert.equal(ranked[0].id, 'cap.weak', 'critical failing capability should rank highest priority');
    const prunedCaps = facade.pruneCapabilities({ dropUnused: true });
    assert.deepEqual(prunedCaps.removedIds, ['cap.unused']);
    assert.equal(Object.keys(facade.loadCapabilityGraph().capabilities).length, 2);

    // 2. CompiledArtifacts: inspect + automatic invalidation when fn:<site> KB mutates or graduates
    const decisionsDir = join(dir, '.natlang', 'compiled', 'decisions');
    const crispDir = join(dir, '.natlang', 'compiled', 'crisp');
    mkdirSync(decisionsDir, { recursive: true });
    mkdirSync(crispDir, { recursive: true });
    writeFileSync(
      join(decisionsDir, 'route.json'),
      JSON.stringify({ schema: 'natlang.decision-compiled/1', siteId: 'route', labels: ['a', 'b'], temperature: 1, fastThreshold: 0.9 }),
      'utf8',
    );
    const crispCode = 'export function route(input: string): string { return input; }\n';
    writeFileSync(join(crispDir, 'route.ts'), crispCode, 'utf8');
    writeFileSync(
      join(crispDir, 'route.json'),
      JSON.stringify({
        schema: 'natlang.crisp-fast-path/1',
        siteId: 'route',
        modulePath: '.natlang/compiled/crisp/route.ts',
        sourceDigest: fingerprint(crispCode),
        digest: fingerprint(crispCode),
        verification: { promoted: true, reason: 'test' },
      }),
      'utf8',
    );
    const beforeInspect = facade.inspectCompiledArtifacts();
    assert.equal(beforeInspect.decisions.length, 1);
    assert.equal(beforeInspect.crispFastPaths.length, 1);

    // Adding a fn:route lesson automatically invalidates stale compiled artifacts for site `route` AND mirrors to JIT
    const addedFnLesson = facade.addLesson({
      action: 'ADD_NEW',
      scope: 'fn:route',
      kind: 'repair',
      text: 'Route urgent billing requests directly to billing queue.',
      verified: true,
      observedLift: 0.8,
    });
    assert.equal(addedFnLesson.mirroredToJit, true);
    assert.ok(addedFnLesson.invalidatedArtifacts.length >= 2, `expected compiled artifacts for route to be invalidated, got ${JSON.stringify(addedFnLesson.invalidatedArtifacts)}`);
    const afterInspect = facade.inspectCompiledArtifacts();
    assert.equal(afterInspect.decisions.length, 0);
    assert.equal(afterInspect.crispFastPaths.length, 0);

    // 3. recordKbOutcomes mirrors positive-lift & retracts negative-lift automatically
    const domLesson = facade.addLesson({
      action: 'ADD_NEW',
      scope: 'domain:software-engineering',
      kind: 'repair',
      text: 'Always run pytest -q from the repository root with PYTHONPATH set.',
      verified: true,
      observedLift: 0.6,
    });
    assert.equal(domLesson.mirroredToJit, true);
    const negRes = facade.recordKbOutcomes([
      { recordId: domLesson.recordId, lift: -1.0 },
      { recordId: domLesson.recordId, lift: -1.0 },
    ]);
    assert.equal(negRes.retracted, 1, 'crossing negative lift threshold should retract from DurableJitSupportStore');
    assert.equal(
      facade.jitStore.loadVerified({ siteId: '*', modelIdentity: 'test-model' }).some((r) => r.rule_id === domLesson.recordId),
      false,
    );

    // 4. Architectural consolidation retiring a mirrored KB lesson leaves ZERO stale JIT support rows!
    const consolidateTarget = facade.addLesson({
      action: 'ADD_NEW',
      scope: 'domain:software-engineering',
      kind: 'repair',
      text: 'Use tar -czf with explicit -C directory to avoid embedding absolute paths.',
      verified: true,
      observedLift: 0.9,
    });
    assert.equal(consolidateTarget.mirroredToJit, true);
    assert.equal(
      facade.jitStore.loadVerified({ siteId: '*', modelIdentity: 'test-model' }).some((r) => r.rule_id === consolidateTarget.recordId),
      true,
    );

    const archCons = await runArchitecturalConsolidation({
      domainRoot: dir,
      domain: 'software-engineering',
      consolidator: async ({ candidateDomainRoot }) => {
        // Retire the lesson in candidateDomainRoot and promote it to a crisp TS helper
        mkdirSync(join(candidateDomainRoot, 'kernel'), { recursive: true });
        writeFileSync(
          join(candidateDomainRoot, 'kernel', 'archiveHelper.ts'),
          'export function tarCreateCmd(dir: string, out: string): string { return `tar -czf ${out} -C ${dir} .`; }\n',
          'utf8',
        );
        openUnifiedMemory(candidateDomainRoot, { jitStore: false }).retireLesson(consolidateTarget.recordId);
        return {
          refactored: true,
          summary: 'Promoted tar helper to crisp TS and retired raw KB note',
          retiredRecordIds: [consolidateTarget.recordId],
          createdFiles: ['kernel/archiveHelper.ts'],
        };
      },
    });
    assert.equal(archCons.admitted, true, `expected consolidation admitted, got: ${archCons.reason}`);
    assert.deepEqual(archCons.retiredRecordIds, [consolidateTarget.recordId]);
    const liveAfterCons = openUnifiedMemory(dir, { modelIdentity: 'test-model' });
    assert.equal(
      liveAfterCons.jitStore.loadVerified({ siteId: '*', modelIdentity: 'test-model' }).some((r) => r.rule_id === consolidateTarget.recordId),
      false,
      'architectural consolidation must retract retired KB lesson from DurableJitSupportStore leaving zero stale rows',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('NATLANG_FAST_SERVER enables safe shadow sampling by default and fires tier_shadow evidence', async () => {
  const fastServer = await mockChatServer(() => 'shared-answer');
  const mainServer = await mockChatServer(() => 'shared-answer');
  const projectDir = mkdtempSync(join(tmpdir(), 'natlang-fast-shadow-proj-'));
  const cfgDir = mkdtempSync(join(tmpdir(), 'natlang-fast-shadow-cfg-'));
  try {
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
      NATLANG_FAST_SERVER: fastServer.endpoint,
      NATLANG_FAST_MODEL: 'fast-model',
    };

    // 1. Safe pure runtime (no mutating services): tier1 + specialized have shadow: true, firing tier_shadow evidence!
    const traces = [];
    const rtShadow = await natlangRuntime({
      programRoot: projectDir,
      fusion: false,
      environment: { ...baseEnv, NATLANG_FAST_START: 'shadow', NATLANG_FAST_SHADOW_RATE: '1' },
      log: silentLog(),
      runtime: { trace: (tr) => traces.push(tr) },
    });
    try {
      const settings = rtShadow.runtime.options.tiers.settingsFor('greet');
      assert.equal(settings.tier1.shadow, true, 'pure runtime should enable tier1.shadow = true');
      assert.equal(settings.specialized.shadow, true, 'pure runtime should enable specialized.shadow = true');
      const greet = loadNatlang(join(projectDir, 'greet.nl'));
      const result = await rtShadow.runtime.run(() => greet('world'));
      assert.equal(result, 'shared-answer');
      assert.equal(mainServer.requests.length, 1, 'tier0 main server should serve while tier1 is in shadow');
      assert.equal(fastServer.requests.length, 1, 'tier1 fast server should execute shadow replay');
      const shadowEvents = traces.flatMap((t) => t.events).filter((e) => e.kind === 'tier_shadow');
      assert.equal(shadowEvents.length, 1, `expected 1 tier_shadow event, got ${JSON.stringify(shadowEvents)}`);
      assert.equal(shadowEvents[0].agree, true);
      const stats = rtShadow.runtime.options.tiers.ledger.stats('greet', 'tier1');
      assert.equal(stats.compared, 1);
      assert.equal(stats.live_compared, 1);
      assert.equal(stats.worse, 0);
    } finally {
      await rtShadow.close();
    }

    // 2. Runtime with mutating host services: shadow defaults OFF to prevent duplicating side effects!
    const rtWithServices = await natlangRuntime({
      programRoot: projectDir,
      fusion: false,
      environment: baseEnv,
      log: silentLog(),
      runtime: { services: { db: { write: () => 'ok' } } },
    });
    try {
      const settings = rtWithServices.runtime.options.tiers.settingsFor('greet');
      assert.equal(settings.tier1.shadow, undefined, 'runtime with services must not enable shadow by default');
      assert.equal(settings.specialized.shadow, undefined, 'runtime with services must not enable specialized shadow by default');
    } finally {
      await rtWithServices.close();
    }
  } finally {
    rmSync(projectDir, { recursive: true, force: true });
    rmSync(cfgDir, { recursive: true, force: true });
    await fastServer.close();
    await mainServer.close();
  }
});
