/**
 * Comprehensive verification of all default-on TypeScript capabilities, their explicit opt-outs,
 * pinned held_eval backward-safety, and defensive `verifierCommand` array shell-quoting.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import {
  CallStore,
  ChunkyMegachunkBridge,
  TierEngine,
  consolidateDomainWorkspace,
  createChunkyMegachunkBridgeFromEnv,
  createNatlangRuntime,
  defineNatlang,
  loadVirtualNatlang,
  nodeSourceFiles,
  normalizeVerifierCommand,
  openProjectKb,
  preflightDomainTask,
  runLivingEvolutionStep,
} from '../dist/index.js';
import { DEFAULT_TIER_SHADOW_RATE } from '../dist/calls/tiers.js';
import { evolveCommand, shouldEnableEvolveArchitect } from '../dist/cli/evolve.js';
import { kbCommand } from '../dist/cli/supervision.js';
import { readProjectTuneRounds, resolveTuneCliDefaults } from '../dist/cli/tune.js';
import { fusionFacts } from '../dist/fusion/facts.js';
import { analyzeFusion } from '../dist/fusion/prepare.js';
import { parseFusionSettings } from '../dist/fusion/settings.js';
import { improveDirectory } from '../dist/improvement/program.js';
import { NativeToolAgent } from '../dist/native/agent.js';
import { MemoryNeuraleseStore } from '../dist/native/neuralese-store.js';
import { TOOLS_PROMPT } from '../dist/native/prompt.js';
import { parsePackageManifest } from '../dist/package/manifest.js';
import { pieceBank, servingRequest } from '../dist/teacher/serving-request.js';

function initGitWorktreeRepo() {
  const work = mkdtempSync(join(tmpdir(), 'natlang-default-on-git-'));
  writeFileSync(join(work, 'README.md'), '# fixture\n', 'utf8');
  execFileSync('git', ['init'], { cwd: work, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: work, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: work, stdio: 'ignore' });
  execFileSync('git', ['add', '.'], { cwd: work, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: work, stdio: 'ignore' });
  return work;
}

// --- 1. Evolution defaults & verifierCommand array normalization -----------------------------------------

test('evolution loop defaults strategy to pareto and maxArchitectRounds to 2, with greedy / 1 opt-outs', async () => {
  const domain = mkdtempSync(join(tmpdir(), 'natlang-def-evo-dom-'));
  const work = initGitWorktreeRepo();
  try {
    writeFileSync(join(domain, 'SKILL.md'), '# Base\n', 'utf8');
    let roundsSeen = [];
    let attempt = 0;
    const stepDefault = await runLivingEvolutionStep({
      domainRoot: domain,
      task: {
        id: 't-default-pareto',
        domain: 'software-engineering',
        split: 'train',
        prompt: 'Fix issue with compact solution',
        sourceDir: work,
        sandbox: 'git',
        verifierFn: async () => {
          const ok = attempt >= 3;
          return { passed: ok, score: ok ? 1 : 0, exitCode: ok ? 0 : 1, stdout: '', stderr: '', summary: ok ? 'ok' : 'fail', durationMs: 1 };
        },
      },
      executor: async () => {
        attempt++;
        return { output: `a${attempt}`, turns: 1, tokens: 100 };
      },
      architect: async ({ round, candidateDomainRoot }) => {
        roundsSeen.push(round);
        writeFileSync(join(candidateDomainRoot, 'SKILL.md'), `# Round ${round}\n`, 'utf8');
        return { actionKind: 'shared_package_edit', architectTokens: 50, decisionSummary: `r${round}` };
      },
      quickSanityCheck: async () => ({ ok: true }),
    });
    assert.equal(stepDefault.selectionStrategy, 'pareto', 'strategy should default to pareto');
    assert.deepEqual(roundsSeen, [1, 2], 'maxArchitectRounds should default to 2 and retry after round 1 fails');
    assert.equal(stepDefault.architectAdmitted, true);
    assert.ok(Array.isArray(stepDefault.paretoFrontier) && stepDefault.paretoFrontier.length >= 2);

    // Explicit opt-out: strategy: 'greedy' and maxArchitectRounds: 1
    let greedyRounds = [];
    const stepOptOut = await runLivingEvolutionStep({
      domainRoot: domain,
      strategy: 'greedy',
      maxArchitectRounds: 1,
      task: {
        id: 't-optout-greedy',
        domain: 'software-engineering',
        split: 'train',
        prompt: 'Still failing task',
        sourceDir: work,
        sandbox: 'git',
        verifierFn: async () => ({ passed: false, score: 0, exitCode: 1, stdout: '', stderr: '', summary: 'fail', durationMs: 1 }),
      },
      executor: async () => ({ output: 'fail', turns: 1, tokens: 80 }),
      architect: async ({ round, candidateDomainRoot }) => {
        greedyRounds.push(round);
        writeFileSync(join(candidateDomainRoot, 'SKILL.md'), `# Greedy ${round}\n`, 'utf8');
        return { actionKind: 'shared_package_edit', architectTokens: 40, decisionSummary: 'greedy' };
      },
      quickSanityCheck: async () => ({ ok: true }),
    });
    assert.equal(stepOptOut.selectionStrategy, 'greedy');
    assert.equal(stepOptOut.paretoFrontier, undefined);
    assert.deepEqual(greedyRounds, [1], 'maxArchitectRounds: 1 opts out of multi-round refinement');
  } finally {
    rmSync(domain, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});

test('shouldEnableEvolveArchitect defaults ON for trainable batches, OFF for holdout-only, and honors --no-architect', () => {
  const trainTask = { id: 't1', domain: 'se', split: 'train', prompt: 'p', sourceDir: '.' };
  const holdoutTask = { id: 'h1', domain: 'se', split: 'holdout', prompt: 'p', sourceDir: '.' };
  const sanityTask = { id: 's1', domain: 'se', split: 'sanity', prompt: 'p', sourceDir: '.' };

  assert.equal(shouldEnableEvolveArchitect({ tasks: [trainTask] }), true, 'trainable batch enables architect by default');
  assert.equal(shouldEnableEvolveArchitect({ tasks: [holdoutTask, trainTask] }), true, 'mixed batch with trainable task enables architect');
  assert.equal(shouldEnableEvolveArchitect({ tasks: [holdoutTask, sanityTask] }), false, 'holdout/sanity-only batch keeps architect off');
  assert.equal(shouldEnableEvolveArchitect({ tasks: [trainTask], excludedIds: new Set(['t1']) }), false, 'excluded train task is not trainable');
  assert.equal(shouldEnableEvolveArchitect({ tasks: [trainTask], disableArchitect: true }), false, '--no-architect opts out');
  assert.equal(shouldEnableEvolveArchitect({ tasks: [holdoutTask], enableArchitect: true }), true, 'explicit --architect still works');
});

test('evolve consolidate and consolidateDomainWorkspace default prune ON with --no-prune / prune: false opt-out', async () => {
  const makeDomainWithBadKb = () => {
    const dir = mkdtempSync(join(tmpdir(), 'natlang-def-prune-'));
    const kb = openProjectKb(dir);
    const bad = kb.curate({
      action: 'ADD_NEW',
      scope: 'domain:software-engineering',
      kind: 'repair',
      text: 'Harmful advice that breaks builds repeatedly.',
    });
    kb.recordOutcomesBatch([
      { recordId: bad.recordId, lift: -0.5 },
      { recordId: bad.recordId, lift: -0.5 },
    ]);
    return { dir, badId: bad.recordId };
  };

  // 1. CLI default: prunes negative-lift entry
  const d1 = makeDomainWithBadKb();
  try {
    const rc = await evolveCommand(['consolidate', d1.dir, '--json']);
    assert.equal(rc, 0);
    assert.equal(openProjectKb(d1.dir).list().some((e) => e.recordId === d1.badId), false, 'CLI consolidate should prune by default');
  } finally {
    rmSync(d1.dir, { recursive: true, force: true });
  }

  // 2. CLI opt-out: --no-prune keeps entry
  const d2 = makeDomainWithBadKb();
  try {
    const rc = await evolveCommand(['consolidate', d2.dir, '--no-prune', '--json']);
    assert.equal(rc, 0);
    assert.equal(openProjectKb(d2.dir).list().some((e) => e.recordId === d2.badId), true, '--no-prune must opt out of pruning');
  } finally {
    rmSync(d2.dir, { recursive: true, force: true });
  }

  // 3. Direct API: prune defaults true, prune: false opts out
  const d3 = makeDomainWithBadKb();
  try {
    consolidateDomainWorkspace(d3.dir, { prune: false });
    assert.equal(openProjectKb(d3.dir).list().some((e) => e.recordId === d3.badId), true);
    consolidateDomainWorkspace(d3.dir);
    assert.equal(openProjectKb(d3.dir).list().some((e) => e.recordId === d3.badId), false);
  } finally {
    rmSync(d3.dir, { recursive: true, force: true });
  }
});

test('normalizeVerifierCommand safely shell-quotes JSON string arrays and prevents exit 127 in preflightDomainTask', async () => {
  assert.equal(normalizeVerifierCommand(undefined), undefined);
  assert.equal(normalizeVerifierCommand([]), undefined);
  assert.equal(normalizeVerifierCommand('pytest -q'), 'pytest -q');
  assert.equal(
    normalizeVerifierCommand(['python3', '-c', "import sys; assert 'a b' == 'a b'; sys.exit(0)"]),
    "python3 -c 'import sys; assert '\\''a b'\\'' == '\\''a b'\\''; sys.exit(0)'",
  );
  assert.equal(normalizeVerifierCommand(['echo', '']), "echo ''");

  const work = initGitWorktreeRepo();
  try {
    const res = await preflightDomainTask({
      id: 't-array-verifier',
      domain: 'software-engineering',
      split: 'train',
      prompt: 'test array verifier',
      sourceDir: work,
      sandbox: 'git',
      verifierCommand: ['python3', '-c', "s = 'hello world'; assert len(s.split()) == 2"],
    });
    assert.equal(res.baselinePassed, true, `expected array verifier to pass, got: ${res.verifierSummary}`);
    assert.equal(res.resetVerified, true);
    assert.equal(res.criticalFailure, false);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

// --- 2. TierEngine shadowRate default 0.1 + opt-out ------------------------------------------------------

test('TierSettings.shadowRate defaults to 0.1 and honors shadowRate: 0 opt-out', async () => {
  assert.equal(DEFAULT_TIER_SHADOW_RATE, 0.1);
  const shout = () => loadVirtualNatlang({ 'shout.nl': '---\nargs: { text: string }\nreturns: string\n---\nUppercase text.\n' }, 'shout.nl');
  const scripted = (name, value) => Object.assign(async () => ({
    prompt_tokens: 10,
    calls: [['return_result', { status: 'success', value }]],
  }), { model: name });

  const runWith = async (randomVal, extraSettings = {}) => {
    const store = CallStore.open(mkdtempSync(join(tmpdir(), 'natlang-def-tiers-')));
    try {
      let shadowRuns = 0;
      const teacher = scripted('teacher', 'TEACHER');
      const student = scripted('student', 'STUDENT');
      const impl = {
        id: 'fast',
        when: () => true,
        run: () => { shadowRuns++; return 'STUDENT'; },
        pure: true,
      };
      const engine = new TierEngine({
        functions: {
          shout: {
            tier0: { model: 'teacher' },
            tier1: { model: 'student' },
            crisp: { implementations: [impl], start: 'shadow' },
            ...extraSettings,
          },
        },
        random: () => randomVal,
      });
      const runtime = createNatlangRuntime({ model: teacher, models: { teacher, student }, calls: store, tiers: engine });
      await runtime.run(() => shout()('abc'));
      return shadowRuns;
    } finally {
      const root = store.root;
      store.close();
      rmSync(root, { recursive: true, force: true });
    }
  };

  assert.equal(await runWith(0.05), 1, 'default shadowRate 0.1 should shadow-run when random() < 0.1');
  assert.equal(await runWith(0.15), 0, 'default shadowRate 0.1 should not shadow-run when random() >= 0.1');
  assert.equal(await runWith(0, { shadowRate: 0 }), 0, 'shadowRate: 0 must opt out completely');
});

// --- 3. Fusion settings defaults & opt-outs --------------------------------------------------------------

test('parseFusionSettings defaults object blocks to mode: on + observed, and supports false/off/observed:false opt-outs', () => {
  assert.deepEqual(parseFusionSettings({}), { mode: 'on', planner: 'crisp', observed: { minRuns: 20 } });
  assert.deepEqual(parseFusionSettings({ observed: false }), { mode: 'on', planner: 'crisp' });
  assert.deepEqual(parseFusionSettings({ mode: 'off' }), { mode: 'off', planner: 'crisp' });
  assert.deepEqual(parseFusionSettings(false), { mode: 'off', planner: 'crisp' });
  assert.deepEqual(parseFusionSettings(undefined), { mode: 'off', planner: 'crisp' });
  const manifest = parsePackageManifest({
    schema: 'natlang.package/v2',
    name: 'fusion-optout-pkg',
    version: '0.1.0',
    include: ['index.ts'],
    fusion: false,
  });
  assert.equal(manifest.fusion, false);
});

// --- 4. hoistContracts default ON & compaction default 'nl' ----------------------------------------------

test('hoistContracts defaults ON with hoistContracts: false and NATLANG_HOIST_CONTRACTS=0 opt-outs', async () => {
  const fn = defineNatlang('---\nargs: { x: string }\nreturns: "yes" | "no"\n---\nDecide yes or no.\n', { name: 'decideYesNo' });

  const captureOpening = async (compiler, envOverride = {}) => {
    const prev = process.env.NATLANG_HOIST_CONTRACTS;
    if ('NATLANG_HOIST_CONTRACTS' in envOverride) {
      if (envOverride.NATLANG_HOIST_CONTRACTS === undefined) delete process.env.NATLANG_HOIST_CONTRACTS;
      else process.env.NATLANG_HOIST_CONTRACTS = envOverride.NATLANG_HOIST_CONTRACTS;
    }
    try {
      const seen = [];
      const driver = async (req) => {
        seen.push(JSON.stringify(req.messages));
        return { text: '', calls: [['return_result', { status: 'success', value: 'yes' }]] };
      };
      const runtime = createNatlangRuntime({ model: driver, calls: false, ...(compiler ? { compiler } : {}) });
      try {
        assert.equal(await runtime.run(() => fn('hi')), 'yes');
      } finally {
        runtime.close();
      }
      return seen[0] ?? '';
    } finally {
      if (prev === undefined) delete process.env.NATLANG_HOIST_CONTRACTS;
      else process.env.NATLANG_HOIST_CONTRACTS = prev;
    }
  };

  const defaultOpening = await captureOpening(undefined, { NATLANG_HOIST_CONTRACTS: undefined });
  assert.match(defaultOpening, /Structural contract: return exactly one of \\"yes\\" \| \\"no\\"\./);

  const optOutProp = await captureOpening({ hoistContracts: false }, { NATLANG_HOIST_CONTRACTS: undefined });
  assert.doesNotMatch(optOutProp, /Structural contract:/);

  const optOutEnv = await captureOpening(undefined, { NATLANG_HOIST_CONTRACTS: '0' });
  assert.doesNotMatch(optOutEnv, /Structural contract:/);
});

test('compaction defaults to nl when neuralese.capture + supportsNeuralese(driver) are present, honors crisp opt-out, and falls back to crisp on error', async () => {
  const prevComp = process.env.NATLANG_NEURALESE_COMPACTION;
  const prevChars = process.env.NATLANG_NEURALESE_COMPACTION_CHARS;
  const prevFacing = process.env.NATLANG_MODEL_FACING;
  delete process.env.NATLANG_NEURALESE_COMPACTION;
  delete process.env.NATLANG_MODEL_FACING;
  process.env.NATLANG_NEURALESE_COMPACTION_CHARS = '800';

  const big = 'payload-line-with-details-\n'.repeat(2000); // > SCOPE_VALUE_CHARS so argument is cut off
  const fn = defineNatlang('---\nargs: { x: string }\nreturns: string\n---\nInspect x and return done.\n', { name: 'inspectBig' });

  const runCompactionCase = async ({ captureThrows = false, envCompaction } = {}) => {
    if (envCompaction === undefined) delete process.env.NATLANG_NEURALESE_COMPACTION;
    else process.env.NATLANG_NEURALESE_COMPACTION = envCompaction;

    const store = new MemoryNeuraleseStore();
    let captureCalls = 0;
    let operatorCalls = 0;
    const capture = async (_ctx, _opts) => {
      captureCalls++;
      if (captureThrows) throw new Error('capture backend down');
      const id = 'nzs1_' + 'a'.repeat(52);
      return {
        id,
        length: 3,
        width: 8,
        dialect: 'native-state/fixture',
        type: 'Neuralese<string>',
        producer: { native_source_capture: { segments: [], payload_start: 5, payload_stop: 8 } },
      };
    };
    const driver = Object.assign(async (req) => {
      if (req.invocation_id?.includes('#operator-')) {
        operatorCalls++;
        return {
          text: 'compact summary of payload',
          completion_tokens: 4,
          raw_response: {
            x_natlang_rl_capture: {
              prompt: [{ kind: 'tokens', token_ids: [1, 2, 3, 4] }],
              generated_inputs: [{ token_id: 9, input_role: 'ordinary' }, { token_id: 10, input_role: 'ordinary' }],
            },
          },
        };
      }
      return { text: '', calls: [['return_result', { status: 'success', value: 'done' }]], completion_tokens: 1 };
    }, { neuralese: true });

    const traces = [];
    const runtime = createNatlangRuntime({
      model: { driver, maxTurns: 4 },
      calls: false,
      neuralese: { store, dialect: 'native-state/fixture', capture },
      trace: (t) => traces.push(t),
    });
    let error;
    try {
      const out = await runtime.run(() => fn(big));
      assert.equal(out, 'done');
    } catch (caught) {
      error = caught;
    } finally {
      runtime.close();
    }
    const opEvents = traces.flatMap((t) => t.events).filter((e) => e.kind === 'operator');
    return { captureCalls, operatorCalls, opEvents, error };
  };

  try {
    // Default ON: operator runs and invokes capture automatically without explicit compaction: 'nl'
    const on = await runCompactionCase();
    assert.ok(on.operatorCalls >= 1, 'compaction should default to nl and run the operator');
    assert.ok(on.captureCalls >= 1, 'compaction should default to nl and invoke capture');
    assert.ok(on.opEvents.some((e) => e.representation === 'neuralese'), `expected neuralese operator event, got ${JSON.stringify(on.opEvents)}`);

    // Opt-out via NATLANG_NEURALESE_COMPACTION=crisp
    const off = await runCompactionCase({ envCompaction: 'crisp' });
    assert.equal(off.error, undefined);
    assert.equal(off.operatorCalls, 0, 'NATLANG_NEURALESE_COMPACTION=crisp must not run operator');
    assert.equal(off.captureCalls, 0, 'NATLANG_NEURALESE_COMPACTION=crisp must opt out');

    // Fallback to crisp on error: call still succeeds cleanly and traces text fallback
    const fallback = await runCompactionCase({ captureThrows: true });
    assert.equal(fallback.error, undefined, 'capture error must fall back cleanly to crisp without failing the call');
    assert.ok(fallback.captureCalls >= 1);
    assert.ok(fallback.opEvents.some((e) => e.representation === 'text'), `expected crisp fallback trace, got ${JSON.stringify(fallback.opEvents)}`);
  } finally {
    if (prevComp === undefined) delete process.env.NATLANG_NEURALESE_COMPACTION;
    else process.env.NATLANG_NEURALESE_COMPACTION = prevComp;
    if (prevChars === undefined) delete process.env.NATLANG_NEURALESE_COMPACTION_CHARS;
    else process.env.NATLANG_NEURALESE_COMPACTION_CHARS = prevChars;
    if (prevFacing === undefined) delete process.env.NATLANG_MODEL_FACING;
    else process.env.NATLANG_MODEL_FACING = prevFacing;
  }
});

// --- 5. ChunkyMegachunkBridge writeToKb default ON + opt-outs -------------------------------------------

test('ChunkyMegachunkBridge defaults writeToKb to true when NATLANG_CHUNKY_URL is set, with env & option opt-outs', async () => {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null;
    requests.push({ method: req.method, url: req.url, body });
    res.writeHead(200, { 'content-type': 'application/json' });
    if (req.url === '/v1/chunky/sessions') return res.end(JSON.stringify({ session_id: 's1' }));
    if (req.url.endsWith('/prefill_megachunk')) {
      return res.end(JSON.stringify({ ok: true, megachunk_id: 'mc1', chunks_added: 1, compression_ratio: 4.0 }));
    }
    return res.end(JSON.stringify({ ok: true }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const endpoint = `http://127.0.0.1:${server.address().port}`;
  const childCtx = {
    callId: 'c1', parentCallId: 'p1', taskId: 't1', definitionId: 'd1', name: 'child',
    instructions: 'Do child work', params: [], returns: 'string', outcome: 'done', detail: '',
    returnValue: 'ok', hasReturnValue: true, events: [],
  };

  try {
    assert.equal(createChunkyMegachunkBridgeFromEnv({}), undefined, 'unset NATLANG_CHUNKY_URL stays disabled');

    // Default ON via NATLANG_CHUNKY_URL
    const bDefault = createChunkyMegachunkBridgeFromEnv({ NATLANG_CHUNKY_URL: endpoint });
    assert.ok(bDefault instanceof ChunkyMegachunkBridge);
    const t1 = await bDefault.onChildComplete(childCtx);
    assert.equal(t1.write_to_kb, true);
    assert.equal(requests.filter((r) => r.url.endsWith('/prefill_megachunk')).at(-1).body.write_to_kb, true);
    await bDefault.close();

    // Opt-out via NATLANG_CHUNKY_WRITE_TO_KB=0
    const bEnvOff = createChunkyMegachunkBridgeFromEnv({ NATLANG_CHUNKY_URL: endpoint, NATLANG_CHUNKY_WRITE_TO_KB: '0' });
    const t2 = await bEnvOff.onChildComplete(childCtx);
    assert.equal(t2.write_to_kb, false);
    assert.equal(requests.filter((r) => r.url.endsWith('/prefill_megachunk')).at(-1).body.write_to_kb, false);
    await bEnvOff.close();

    // Opt-out via writeToKb: false
    const bOptOff = new ChunkyMegachunkBridge({ endpoint, writeToKb: false });
    const t3 = await bOptOff.onChildComplete(childCtx);
    assert.equal(t3.write_to_kb, false);
    assert.equal(requests.filter((r) => r.url.endsWith('/prefill_megachunk')).at(-1).body.write_to_kb, false);
    await bOptOff.close();

    // Direct latent handoff (`encodedMegachunk` without text/tokens) MUST force write_to_kb: false to avoid HTTP 400
    const bLatent = createChunkyMegachunkBridgeFromEnv({ NATLANG_CHUNKY_URL: endpoint });
    const directEncoded = {
      code_b64: Buffer.alloc(16, 0x11).toString('base64'),
      code_shape: [1, 4, 2],
      dtype: 'bfloat16',
    };
    const tLatent = await bLatent.onChildComplete({ ...childCtx, callId: 'c_latent', encodedMegachunk: directEncoded });
    assert.equal(tLatent.handoff_mode, 'encoded_tensor');
    assert.equal(tLatent.write_to_kb, false, 'direct latent handoff telemetry must report write_to_kb: false');
    const latentBody = requests.filter((r) => r.url.endsWith('/prefill_megachunk')).at(-1).body;
    assert.equal(latentBody.write_to_kb, false, 'direct latent handoff must send write_to_kb: false');
    assert.ok(latentBody.encoded_megachunk, 'direct latent handoff must send encoded_megachunk');
    await bLatent.close();
  } finally {
    await new Promise((r) => { server.closeAllConnections?.(); server.close(r); });
  }
});

// --- 6. KB graduate removeFromKb default ON + --keep-in-kb / removeFromKb: false opt-outs ---------------

test('kb graduate defaults removeFromKb to true in ProjectKbStore and CLI, with --keep-in-kb / removeFromKb: false opt-outs', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-def-kb-grad-'));
  try {
    writeFileSync(join(dir, 'route.nl'), '---\nargs: { x: string }\nreturns: string\n---\nRoute x.\n', 'utf8');
    const kb = openProjectKb(dir);

    // 1. Direct API default removes from KB
    const r1 = kb.curate({ action: 'ADD_NEW', scope: 'fn:route', kind: 'repair', text: 'Lesson one for billing.' });
    const g1 = kb.graduateToSkill(r1.recordId, { functionFile: 'route.nl', skillName: 'lesson-one' });
    assert.equal(g1.removedFromKb, true);
    assert.equal(existsSync(g1.skillPath), true);
    assert.equal(kb.list().some((e) => e.recordId === r1.recordId), false);

    // 2. Direct API opt-out keeps in KB
    const r2 = kb.curate({ action: 'ADD_NEW', scope: 'fn:route', kind: 'repair', text: 'Lesson two for technical.' });
    const g2 = kb.graduateToSkill(r2.recordId, { functionFile: 'route.nl', skillName: 'lesson-two', removeFromKb: false });
    assert.equal(g2.removedFromKb, false);
    assert.equal(kb.list().some((e) => e.recordId === r2.recordId), true);

    // 3. CLI default removes from KB
    const r3 = kb.curate({ action: 'ADD_NEW', scope: 'fn:route', kind: 'repair', text: 'Lesson three for CLI default.' });
    assert.equal(await kbCommand(['graduate', r3.recordId, dir, '--function', 'route.nl', '--name', 'lesson-three', '--json']), 0);
    assert.equal(openProjectKb(dir).list().some((e) => e.recordId === r3.recordId), false);

    // 4. CLI --keep-in-kb opts out
    const r4 = kb.curate({ action: 'ADD_NEW', scope: 'fn:route', kind: 'repair', text: 'Lesson four for CLI keep.' });
    assert.equal(await kbCommand(['graduate', r4.recordId, dir, '--function', 'route.nl', '--name', 'lesson-four', '--keep-in-kb', '--json']), 0);
    assert.equal(openProjectKb(dir).list().some((e) => e.recordId === r4.recordId), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// --- 7. natlang tune defaults (--incremental when active release exists; --rounds when tune.rounds set) --

test('natlang tune defaults --incremental ON with active release (--full opt-out) and --rounds ON when tune.rounds is configured (--no-rounds opt-out)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-def-tune-'));
  try {
    writeFileSync(join(dir, 'natlang.json'), JSON.stringify({
      schema: 'natlang.package/v2',
      name: 'tune-demo',
      version: '0.1.0',
      include: ['main.ts'],
      tune: { rounds: { schedule: ['sft', 'rl'], patience: 2 } },
    }), 'utf8');
    const manifestRounds = readProjectTuneRounds(dir);
    assert.deepEqual(manifestRounds, { schedule: ['sft', 'rl'], patience: 2 });

    // Active release exists, no flags -> incremental ON, fullRefit OFF
    const withActive = resolveTuneCliDefaults({ flags: new Set(), hasActiveRelease: true, configuredRounds: undefined, hasLearnedSpec: false });
    assert.deepEqual(withActive, { runIncremental: true, fullRefit: false, useRounds: false });

    // Active release exists + --full -> fullRefit ON (opts out of incremental-only)
    const withFull = resolveTuneCliDefaults({ flags: new Set(['--full']), hasActiveRelease: true, configuredRounds: undefined, hasLearnedSpec: false });
    assert.deepEqual(withFull, { runIncremental: true, fullRefit: true, useRounds: false });

    // No active release + tune.rounds configured -> rounds ON by default
    const withRounds = resolveTuneCliDefaults({ flags: new Set(), hasActiveRelease: false, configuredRounds: manifestRounds, hasLearnedSpec: false });
    assert.deepEqual(withRounds, { runIncremental: false, fullRefit: false, useRounds: true });

    // Active release + tune.rounds configured -> rounds MUST take precedence over default --incremental
    const activeWithRounds = resolveTuneCliDefaults({ flags: new Set(), hasActiveRelease: true, configuredRounds: manifestRounds, hasLearnedSpec: false });
    assert.deepEqual(activeWithRounds, { runIncremental: false, fullRefit: false, useRounds: true });

    // Active release + tune.rounds configured + --no-rounds -> opts out of rounds and falls back to incremental
    const activeOptOutRounds = resolveTuneCliDefaults({ flags: new Set(['--no-rounds']), hasActiveRelease: true, configuredRounds: manifestRounds, hasLearnedSpec: false });
    assert.deepEqual(activeOptOutRounds, { runIncremental: true, fullRefit: false, useRounds: false });

    // tune.rounds configured + --no-rounds -> rounds OFF (opt-out)
    const optOutRounds = resolveTuneCliDefaults({ flags: new Set(['--no-rounds']), hasActiveRelease: false, configuredRounds: manifestRounds, hasLearnedSpec: false });
    assert.deepEqual(optOutRounds, { runIncremental: false, fullRefit: false, useRounds: false });

    // Conflicting flags throw
    assert.throws(
      () => resolveTuneCliDefaults({ flags: new Set(['--rounds', '--no-rounds']), hasActiveRelease: false, hasLearnedSpec: false }),
      /--rounds and --no-rounds/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// --- 8. improveDirectory requireImprovement default ON + opt-out ----------------------------------------

test('improveDirectory defaults requireImprovement to true (rejects 0-gain proposals) and honors requireImprovement: false opt-out', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-def-improv-'));
  try {
    writeFileSync(join(dir, 'natlang.json'), JSON.stringify({ schema: 'natlang.package/v2', name: 'imp-def', version: '0.1.0' }), 'utf8');
    writeFileSync(join(dir, 'classify.nl'), '---\nargs: { ticket: string }\nreturns: string\n---\nClassify ticket.\n', 'utf8');
    writeFileSync(join(dir, 'examples.json'), JSON.stringify([
      { name: 'e1', function: 'classify.nl', inputs: { ticket: 'a' }, expected: 'a', group: 'g1' },
      { name: 'e2', function: 'classify.nl', inputs: { ticket: 'b' }, expected: 'b', group: 'g2' },
      { name: 'e3', function: 'classify.nl', inputs: { ticket: 'c' }, expected: 'c', group: 'g3' },
      { name: 'e4', function: 'classify.nl', inputs: { ticket: 'd' }, expected: 'd', group: 'g4' },
    ]), 'utf8');

    const flatEval = async (_dir, cases) => ({
      passed: cases.length,
      total: cases.length,
      passRate: 1,
      results: cases.map((c) => ({ id: c.id, function: c.function, ok: true, expected: c.expected, received: c.expected })),
    });
    const proposal = { files: { 'classify.nl': '---\nargs: { ticket: string }\nreturns: string\n---\nClassify ticket carefully.\n' } };

    // Default: 0-gain proposal is rejected
    const rejected = await improveDirectory({ directory: dir, seed: 1, proposal, evaluateSplit: flatEval, dryRun: true });
    assert.equal(rejected.status, 'rejected');
    assert.ok(rejected.reasons.some((r) => /did not improve/i.test(r)), JSON.stringify(rejected.reasons));

    // Opt-out: requireImprovement: false accepts non-regression
    const allowed = await improveDirectory({ directory: dir, seed: 1, proposal, evaluateSplit: flatEval, dryRun: true, requireImprovement: false });
    assert.equal(allowed.status, 'checked', JSON.stringify(allowed.reasons));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// --- 9. Audit regression checks: servingRequest hoistContracts, fusion SQLite FD close, legal-evidence .nl ---

test('servingRequest hoists return contracts symmetrically with live serving and honors NATLANG_HOIST_CONTRACTS=0 / NATLANG_PROMPT_REVISION=2026-11-22', () => {
  const recorded = [
    { role: 'system', content: TOOLS_PROMPT },
    { role: 'user', content: 'You are inside this call: decideYesNo(x: string): "yes" | "no"\n\nInstructions:\nDecide.' },
  ];
  const prevHoist = process.env.NATLANG_HOIST_CONTRACTS;
  const prevRev = process.env.NATLANG_PROMPT_REVISION;
  try {
    delete process.env.NATLANG_HOIST_CONTRACTS;
    delete process.env.NATLANG_PROMPT_REVISION;
    const hoisted = servingRequest({ messages: recorded }, { entry: 'runtime', bank: pieceBank() });
    assert.match(String(hoisted.messages[1].content), /Structural contract: return exactly one of "yes" \| "no"\./);

    process.env.NATLANG_HOIST_CONTRACTS = '0';
    const envOptOut = servingRequest({ messages: recorded }, { entry: 'runtime', bank: pieceBank() });
    assert.doesNotMatch(String(envOptOut.messages[1].content), /Structural contract:/);

    delete process.env.NATLANG_HOIST_CONTRACTS;
    process.env.NATLANG_PROMPT_REVISION = '2026-11-22';
    const revOptOut = servingRequest({ messages: recorded }, { entry: 'runtime', bank: pieceBank() });
    assert.doesNotMatch(String(revOptOut.messages[1].content), /Structural contract:/);
  } finally {
    if (prevHoist === undefined) delete process.env.NATLANG_HOIST_CONTRACTS;
    else process.env.NATLANG_HOIST_CONTRACTS = prevHoist;
    if (prevRev === undefined) delete process.env.NATLANG_PROMPT_REVISION;
    else process.env.NATLANG_PROMPT_REVISION = prevRev;
  }
});

test('analyzeFusion closes its SQLite CallStore handle after reading observed edges and skips machine store when calls: false', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-fusion-fd-'));
  const storeDir = join(dir, 'calls-store');
  try {
    mkdirSync(join(dir, 'pipe'), { recursive: true });
    writeFileSync(join(dir, 'pipe', 'a.nl'), '---\nargs: { x: string }\nreturns: string\n---\nStep A.\n', 'utf8');
    writeFileSync(join(dir, 'pipe', 'b.nl'), '---\nargs: { y: string }\nreturns: string\n---\nStep B.\n', 'utf8');
    writeFileSync(join(dir, 'pipe.nl'), '---\nargs: { x: string }\nreturns: string\n---\n1. y = a(x).\n2. Return b(y).\n', 'utf8');
    const store = CallStore.open(storeDir);
    store.close();

    const countOpenFds = () => (existsSync('/proc/self/fd') ? readdirSync('/proc/self/fd').length : null);
    const beforeFds = countOpenFds();
    const settings = parseFusionSettings({ mode: 'on', observed: { store: storeDir, minRuns: 1 } });
    for (let i = 0; i < 12; i++) {
      const res = await analyzeFusion(dir, settings);
      assert.ok(res.facts.edges.length >= 1);
    }
    const afterFds = countOpenFds();
    if (beforeFds !== null && afterFds !== null) {
      assert.ok(afterFds - beforeFds < 6, `SQLite FD leak detected in analyzeFusion: before=${beforeFds}, after=${afterFds}`);
    }

    // With runtime.options.calls === false and default machine store, analyzeFusion skips opening the machine store cleanly.
    const runtimeNoCalls = createNatlangRuntime({ model: async () => ({ calls: [] }), calls: false });
    try {
      const resNoCalls = await analyzeFusion(dir, parseFusionSettings({}), runtimeNoCalls);
      assert.ok(resNoCalls.facts.edges.length >= 1);
    } finally {
      runtimeNoCalls.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('domains/legal-evidence .nl files parse with zero skipped/broken files in fusionFacts', () => {
  const legalDomainRoot = resolve(import.meta.dirname, '../../domains/legal-evidence');
  assert.equal(existsSync(legalDomainRoot), true, `expected ${legalDomainRoot} to exist`);
  const facts = fusionFacts(legalDomainRoot, nodeSourceFiles(legalDomainRoot));
  const brokenNl = facts.skipped.filter((s) => s.source.endsWith('.nl'));
  assert.deepEqual(brokenNl, [], `expected 0 broken .nl files in domains/legal-evidence, got: ${JSON.stringify(brokenNl)}`);
});
