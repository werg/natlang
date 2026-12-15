/**
 * End-to-end verification of the unified supervision & compilation DX:
 * - Project-local compiled artifacts (`.natlang/compiled/decisions`, `.natlang/compiled/crisp`)
 *   and Layer-1 Experience KB (`.natlang/kb/store.json`) auto-loading and runtime execution
 * - Zero-boilerplate `examples.json` -> `PreparedSuite` bridge (`loadProjectEvaluationSuite`)
 * - CLI verbs: `natlang kb`, `natlang compile`, `natlang diagnose --dry-run`, `natlang supervise --dry-run`
 * - Upgraded `natlang profile` across silent failures, uncalibrated decisions, and project artifacts
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  CallStore,
  Folder,
  createNatlangRuntime,
  defineNatlang,
  inspectProjectCompiledArtifacts,
  loadProjectCompiledArtifacts,
  loadProjectKb,
  openProjectKb,
} from '../dist/index.js';
import { runLiveSupervisorOnApp } from '../dist/optimization/live-supervisor.js';
import { profileStore, renderProfileReport } from '../dist/cli/profile.js';
import { loadProjectEvaluationSuite } from '../dist/evaluation/project-suite.js';
import { CALLS_VERSION } from '../dist/native/call-records.js';
import { hexDigest } from '../dist/native/hash.js';
import { compileAndPersistDecisionArtifact, verifyAndPersistCrispFastPath } from '../dist/optimization/hot-rebuild.js';
import { crispNextOptimization } from '../dist/optimization/policies.js';

function makeDemoProject() {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-supervise-dx-'));
  writeFileSync(
    join(dir, 'natlang.json'),
    JSON.stringify({
      schema: 'natlang.package/v2',
      name: 'demo-triage',
      version: '0.1.0',
      include: ['route.nl', 'main.ts', 'examples.json', 'package.json'],
      targets: { main: { entry: 'main.ts' } },
    }, null, 2) + '\n',
  );
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'demo-triage', private: true, type: 'module' }, null, 2) + '\n');
  writeFileSync(
    join(dir, 'route.nl'),
    [
      '---',
      'description: Classify an incoming support ticket.',
      'args:',
      '  ticket: string',
      'returns: "billing" | "technical" | "spam"',
      'readout: decision',
      '---',
      'Classify ticket as billing, technical, or spam.',
      '',
    ].join('\n'),
  );
  writeFileSync(
    join(dir, 'main.ts'),
    [
      "import route from './route.nl';",
      'export async function main(ticket: string) {',
      '  return route(ticket);',
      '}',
      '',
    ].join('\n'),
  );
  writeFileSync(
    join(dir, 'examples.json'),
    JSON.stringify([
      { name: 'dup-charge', function: 'route.nl', inputs: { ticket: 'Charged twice on my invoice' }, expected: 'billing', group: 'g-billing-1' },
      { name: 'refund-req', function: 'route.nl', inputs: { ticket: 'Need a refund for invoice #12' }, expected: 'billing', group: 'g-billing-2' },
      { name: 'crash-500', function: 'route.nl', inputs: { ticket: 'App throws 500 error on login' }, expected: 'technical', group: 'g-tech-1' },
      { name: 'buy-crypto', function: 'route.nl', inputs: { ticket: 'FREE MONEY click now!!!' }, expected: 'spam', group: 'g-spam-1' },
      { name: 'card-declined', function: 'route.nl', inputs: { ticket: 'Credit card invoice payment failed' }, expected: 'billing', group: 'g-z-billing-3' },
    ], null, 2) + '\n',
  );
  return {
    dir,
    dispose() {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

const CLI_ENTRY = fileURLToPath(new URL('../dist/cli/main.js', import.meta.url));

function runCliCapture(argv) {
  const res = spawnSync(process.execPath, [CLI_ENTRY, ...argv], {
    encoding: 'utf8',
    env: { ...process.env, NATLANG_CALL_STORE: 'off' },
  });
  return {
    code: res.status ?? 1,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
  };
}

test('ProjectKbStore supports scoped CRUD, exclusion hygiene, rollback, and graduation to SKILL.md', () => {
  const proj = makeDemoProject();
  try {
    const kb = openProjectKb(proj.dir);
    const added = kb.curate({
      action: 'ADD_NEW',
      scope: 'fn:route',
      kind: 'repair',
      text: 'Mentioning invoice or duplicate charge always belongs to billing.',
      taskIds: ['task-1'],
      sourceGroups: ['g-billing-1'],
    });
    assert.ok(added.recordId);
    assert.equal(added.entryCount, 1);

    // Pre-top-k exclusion keeps held source groups out of retrieval.
    const excluded = kb.retrieve({ query: 'duplicate invoice charge', excludeSourceGroups: ['g-billing-1'] });
    assert.equal(excluded.length, 0);
    const included = kb.retrieve({ query: 'duplicate invoice charge', excludeSourceGroups: ['g-other'] });
    assert.equal(included.length, 1);
    assert.equal(included[0].recordId, added.recordId);

    // Graduate proven lesson into route/skills/billing-cues/SKILL.md.
    const grad = kb.graduateToSkill(added.recordId, {
      functionFile: 'route.nl',
      skillName: 'billing-cues',
      removeFromKb: true,
    });
    assert.equal(grad.removedFromKb, true);
    assert.ok(existsSync(grad.skillPath));
    const skillText = readFileSync(grad.skillPath, 'utf8');
    assert.match(skillText, /name: billing-cues/);
    assert.match(skillText, /duplicate charge/);
    assert.equal(kb.list().length, 0);

    // Rollback restores the removed entry.
    const rolled = kb.rollback();
    assert.equal(rolled.rolledBack, true);
    assert.equal(kb.list().length, 1);
  } finally {
    proj.dispose();
  }
});

test('loadProjectCompiledArtifacts executes verified crisp fast paths, rejects tampering, and injects site-matched KB', async () => {
  const proj = makeDemoProject();
  try {
    const targetFolder = {
      writeText(relPath, content) {
        const abs = join(proj.dir, relPath);
        mkdirSync(join(abs, '..'), { recursive: true });
        writeFileSync(abs, content, 'utf8');
      },
    };

    const crispCode = `export function route(ticket: string): { hit: true; value: "billing" | "technical" | "spam" } | { hit: false } {
  if (/invoice|charged twice|refund/i.test(ticket)) return { hit: true, value: "billing" };
  return { hit: false };
}\n`;
    const promoted = await verifyAndPersistCrispFastPath(targetFolder, {
      siteId: 'route',
      sourceCode: crispCode,
      devFit: [
        { id: 'f1', args: ['Charged twice on invoice'], expected: 'billing' },
        { id: 'f2', args: ['App throws 500 error'], expected: 'technical' },
      ],
      devCanary: [
        { id: 'c1', args: ['Need refund for invoice'], expected: 'billing' },
        { id: 'c2', args: ['FREE MONEY click now'], expected: 'spam' },
      ],
      minCoverage: 0.25,
    });
    assert.equal(promoted.promoted, true);

    compileAndPersistDecisionArtifact(targetFolder, {
      siteId: 'route',
      labels: ['billing', 'technical', 'spam'],
      calibrationSamples: [
        { logits: [2.0, -1.0, -2.0], targetIndex: 0 },
        { logits: [-1.0, 2.0, -2.0], targetIndex: 1 },
      ],
    });

    const kb = openProjectKb(proj.dir);
    kb.curate({ action: 'ADD_NEW', scope: 'fn:route', kind: 'repair', text: '500 errors belong to technical.' });
    kb.curate({ action: 'ADD_NEW', scope: 'fn:other', kind: 'repair', text: 'Irrelevant other-site lesson.' });

    const loaded = loadProjectCompiledArtifacts(proj.dir);
    assert.equal(loaded.counts.crispFastPaths, 1);
    assert.equal(loaded.counts.decisions, 1);
    assert.equal(loaded.counts.kbEntries, 2);
    assert.equal(loaded.warnings.length, 0);

    // Run inside a real NatLang runtime with a spy model driver.
    let modelCalls = 0;
    const seenPrompts = [];
    const traceEvents = [];
    const runtime = createNatlangRuntime({
      calls: false,
      compiler: {
        compiledDecisions: loaded.compiledDecisions,
        crispFastPaths: loaded.crispFastPaths,
        experienceKb: loaded.experienceKb,
      },
      trace: (tr) => traceEvents.push(...tr.events),
      model: async (req) => {
        modelCalls++;
        seenPrompts.push(JSON.stringify(req.messages));
        return {
          text: '',
          calls: [['return_result', { status: 'success', value: 'technical' }]],
        };
      },
    });

    const routeSourceWithoutDecision = readFileSync(join(proj.dir, 'route.nl'), 'utf8').replace(/^readout: decision\n/m, '');
    const routeFn = defineNatlang(routeSourceWithoutDecision, { name: 'route' });

    try {
      // 1. Deterministic fast-path hit -> 0 model calls!
      const hitResult = await runtime.run(() => routeFn('Charged twice on invoice #42'));
      assert.equal(hitResult, 'billing');
      assert.equal(modelCalls, 0);
      assert.ok(traceEvents.some((ev) => ev.kind === 'crisp_fast_path' && ev.hit === true));

      // 2. Miss falls through cleanly to the model and injects ONLY fn:route KB lesson (not fn:other).
      const missResult = await runtime.run(() => routeFn('Server throws 500 error'));
      assert.equal(missResult, 'technical');
      assert.equal(modelCalls, 1);
      assert.ok(seenPrompts[0].includes('500 errors belong to technical'));
      assert.ok(!seenPrompts[0].includes('Irrelevant other-site lesson'));
      assert.ok(traceEvents.some((ev) => ev.kind === 'experience_kb' && Array.isArray(ev.applied_ids) && ev.applied_ids.length === 1));
    } finally {
      runtime.close();
    }

    // Tampering with the crisp module fails closed on reload!
    writeFileSync(join(proj.dir, promoted.modulePath), `${crispCode}// tampered\n`, 'utf8');
    const reloaded = loadProjectCompiledArtifacts(proj.dir);
    assert.equal(reloaded.counts.crispFastPaths, 0);
    assert.ok(reloaded.warnings.some((w) => w.includes('digest mismatch')));
    const inspected = inspectProjectCompiledArtifacts(proj.dir);
    assert.equal(inspected.crispFastPaths[0].valid, false);
  } finally {
    proj.dispose();
  }
});

test('loadProjectEvaluationSuite synthesizes a group-isolated PreparedSuite directly from examples.json', async () => {
  const proj = makeDemoProject();
  try {
    const prepared = await loadProjectEvaluationSuite(proj.dir);
    assert.equal(prepared.program.id, 'demo-triage');
    assert.equal(prepared.cases.length, 5);
    const splits = new Set(prepared.cases.map((c) => c.split));
    assert.ok(splits.has('train'));
    assert.ok(splits.has('validation'));
    assert.ok(splits.has('test'));
    assert.ok(prepared.components.some((k) => k.includes('route.nl')));
  } finally {
    proj.dispose();
  }
});

test('Unified CLI verbs (kb, compile, diagnose --dry-run, supervise --dry-run) work seamlessly on a project directory', async () => {
  const proj = makeDemoProject();
  try {
    // natlang kb add / list / rollback
    const addRes = await runCliCapture(['kb', 'add', 'Always route double charges to billing.', proj.dir, '--scope', 'fn:route', '--json']);
    assert.equal(addRes.code, 0, addRes.stderr);
    const addJson = JSON.parse(addRes.stdout);
    assert.ok(addJson.recordId);

    const listRes = await runCliCapture(['kb', 'list', proj.dir, '--json']);
    assert.equal(listRes.code, 0, listRes.stderr);
    assert.equal(JSON.parse(listRes.stdout).count, 1);

    // natlang compile crisp (rejects false-positive candidate, promotes 0-FP candidate)
    const badCrisp = join(proj.dir, 'bad-fast.ts');
    writeFileSync(badCrisp, 'export function route(ticket: string) { return { hit: true as const, value: "billing" as const }; }\n');
    const badRes = await runCliCapture(['compile', 'crisp', proj.dir, '--site', 'route', '--file', badCrisp, '--json']);
    assert.equal(badRes.code, 3);
    assert.equal(JSON.parse(badRes.stdout).promoted, false);

    const goodCrisp = join(proj.dir, 'good-fast.ts');
    writeFileSync(
      goodCrisp,
      'export function route(ticket: string) { if (/invoice|refund|charged/i.test(ticket)) return { hit: true as const, value: "billing" as const }; return { hit: false as const }; }\n',
    );
    const goodRes = await runCliCapture(['compile', 'crisp', proj.dir, '--site', 'route', '--file', goodCrisp, '--min-coverage', '0.2', '--json']);
    assert.equal(goodRes.code, 0, goodRes.stderr);
    assert.equal(JSON.parse(goodRes.stdout).promoted, true);

    // natlang compile status
    const statusRes = await runCliCapture(['compile', 'status', proj.dir, '--json']);
    assert.equal(statusRes.code, 0, statusRes.stderr);
    const statusJson = JSON.parse(statusRes.stdout);
    assert.equal(statusJson.crispFastPaths.length, 1);
    assert.equal(statusJson.crispFastPaths[0].valid, true);
    assert.equal(statusJson.kb.entryCount, 1);

    // natlang diagnose --dry-run & natlang supervise --dry-run
    const diagRes = await runCliCapture(['diagnose', proj.dir, '--dry-run', '--json']);
    assert.equal(diagRes.code, 0, diagRes.stderr);
    assert.equal(JSON.parse(diagRes.stdout).ok, true);

    const supRes = await runCliCapture(['supervise', proj.dir, '--dry-run', '--json']);
    assert.equal(supRes.code, 0, supRes.stderr);
    const supJson = JSON.parse(supRes.stdout);
    assert.equal(supJson.ok, true);
    assert.ok(supJson.devFit >= 1 && supJson.devCanary >= 1);

    // natlang compile clear
    const clearRes = await runCliCapture(['compile', 'clear', proj.dir, '--kind', 'crisp', '--json']);
    assert.equal(clearRes.code, 0, clearRes.stderr);
    assert.equal(JSON.parse(clearRes.stdout).removed.length, 2);
  } finally {
    proj.dispose();
  }
});

test('profileStore surfaces silent failures, uncalibrated decisions, and project artifact inventory', async () => {
  const proj = makeDemoProject();
  const storeRoot = mkdtempSync(join(tmpdir(), 'natlang-profile-dx-store-'));
  const store = CallStore.open(storeRoot);
  store.writeSettings({ minFreeBytes: 0, specialization: 'off' });
  try {
    openProjectKb(proj.dir).curate({ action: 'ADD_NEW', scope: 'fn:route', kind: 'repair', text: 'Use billing for invoices.' });
    const instrText = JSON.stringify('Classify ticket.');
    const instrHash = hexDigest(instrText);
    const blobs = new Map([[instrHash, instrText]]);

    // Record 10 calls of route.nl with low decision confidence, 2 annotated as silent failures ('fix').
    for (let i = 0; i < 10; i++) {
      const callId = `call-route-${i}`;
      store.record({
        version: CALLS_VERSION,
        call_id: callId,
        parent_call_id: null,
        parent_action_index: null,
        task_id: `task-${i}`,
        program_id: 'demo-triage',
        build_hash: null,
        program_root: proj.dir,
        definition: {
          id: 'route',
          name: 'route',
          source: 'route.nl',
          key: 'key-route',
          interface: 'iface-1',
          site: 'named',
          subtype: 'function',
          params: [{ name: 'ticket', type: 'string' }],
          returns: '"billing" | "technical" | "spam"',
          instructions: { complete: true, hash: instrHash, bytes: instrText.length },
          types: {},
          readout: 'decision',
        },
        executor: { kind: 'agent', model_id: 'local-1', model_revision: null },
        inputs: {},
        captures: {},
        capture_writes: [],
        output: null,
        outcome: 'done',
        detail: '',
        started_at: '2026-12-15T10:00:00.000Z',
        ended_at: '2026-12-15T10:00:01.000Z',
        effects: [],
        folder: null,
        approach: { evals: [], hash: null },
        cost: { model_requests: 1, tokens_in: 120, tokens_out: 10, wall_ms: 80, turns: 1, evals: 0 },
        features: {},
        audit_of: null,
        events: null,
      }, blobs, JSON.stringify({ kind: 'decision_readout', phase: 'scored', confidence: 0.65 }) + '\n');
      if (i < 2) {
        store.annotate(callId, 'feedback', { verdict: 'fix', expected: 'billing' }, 'user', false);
      }
    }

    const report = await profileStore(store, { dir: proj.dir });
    assert.equal(report.functions.length, 1);
    assert.equal(report.functions[0].silentFailures, 2);
    assert.equal(report.functions[0].recommendation.action, 'diagnose');
    assert.equal(report.artifacts?.kb.entryCount, 1);
    const rendered = renderProfileReport(report);
    assert.match(rendered, /Project artifacts:/);
    assert.match(rendered, /natlang diagnose/);

    // Verify crispNextOptimization recommends compile-decisions for uncalibrated decision readouts with >=8 calls.
    const calRec = crispNextOptimization({
      name: 'route',
      calls: 10,
      p50Ms: 80,
      avgTokens: 130,
      compiledShare: 0,
      decisionP10: 0.55,
      decisionP50: 0.65,
      escalationRate: 0.2,
      failureRate: 0,
      hasDecisionReadout: true,
      finiteReturn: true,
      hasCompiledDecision: false,
      canCalibrateDecisions: true,
      programDir: proj.dir,
    });
    assert.equal(calRec.action, 'compile-decisions');
    assert.match(calRec.command, /natlang compile decisions/);
  } finally {
    store.close();
    rmSync(storeRoot, { recursive: true, force: true });
    proj.dispose();
  }
});

test('loadProjectKb and loadProjectCompiledArtifacts auto-load supervisor serving bundle (.natlang/kb/lessons.json)', () => {
  const proj = makeDemoProject();
  try {
    mkdirSync(join(proj.dir, '.natlang', 'kb'), { recursive: true });
    writeFileSync(
      join(proj.dir, '.natlang', 'kb', 'lessons.json'),
      JSON.stringify({
        schema: 'natlang.kb-serving-bundle/1',
        kbDigest: 'abc123',
        entries: [
          {
            recordId: 'kb_bundle_1',
            scope: 'fn:route',
            kind: 'repair',
            text: 'Invoices always route to billing.',
            taskIds: ['dev-1'],
            similarity: 1,
            weight: 1.2,
          },
        ],
      }, null, 2) + '\n',
    );
    const kb = loadProjectKb(proj.dir);
    assert.ok(kb);
    assert.equal(kb.entries.length, 1);
    assert.equal(kb.entries[0].recordId, 'kb_bundle_1');

    const loaded = loadProjectCompiledArtifacts(proj.dir);
    assert.equal(loaded.counts.kbEntries, 1);
    assert.ok(loaded.experienceKb);
  } finally {
    proj.dispose();
  }
});

test('in-NatLang supervisor agent can inspectProject, scaffoldFunction, graduate KB lessons, and compile decisions/crisp from runId', async () => {
  const folder = Folder.fromFiles({
    'package.json': JSON.stringify({ name: 'in-nl-demo', private: true, type: 'module' }, null, 2) + '\n',
    'route.nl': [
      '---',
      'description: Classify ticket.',
      'args:',
      '  ticket: string',
      'returns: "billing" | "technical"',
      'readout: instant',
      '---',
      'Classify ticket as billing or technical.',
      '',
    ].join('\n'),
    'index.ts': [
      "import route from './route.nl';",
      'export async function triage(ticket: string): Promise<"billing" | "technical"> {',
      '  return route(ticket);',
      '}',
      '',
    ].join('\n'),
  });

  const devCases = [
    { id: 'fit-1', group: 'g-a', input: 'Duplicate invoice charge', expected: 'billing' },
    { id: 'fit-2', group: 'g-b', input: 'App crash with 500 error', expected: 'technical' },
    { id: 'fit-3', group: 'g-c', input: 'Login stack trace error', expected: 'technical' },
    { id: 'can-1', group: 'g-d', input: 'Need invoice refund', expected: 'billing' },
  ];

  // Scoring-capable local executor stub (inspects only the user message, not system/KB addenda).
  const executorDriver = Object.assign(
    async () => ({
      text: '',
      calls: [['return_result', { status: 'success', value: 'billing' }]],
    }),
    {
      decide: async (req) => {
        const userMsg = [...req.messages].reverse().find((m) => m && m.role === 'user') ?? req.messages.at(-1);
        const msg = JSON.stringify(userMsg);
        const isBilling = /invoice|refund|charge/i.test(msg);
        const log_probs = req.options.map((opt) =>
          (isBilling && opt.includes('billing')) || (!isBilling && opt.includes('technical')) ? -0.2 : -1.8,
        );
        return { log_probs, prompt_tokens: 40, completion_tokens: 2 };
      },
    },
  );

  // Scripted in-NatLang supervisor exercising all new authoring & supervision verbs in eval.
  let turn = 0;
  const supervisorDriver = async (req) => {
    turn++;
    if (turn === 1) {
      return {
        text: '',
        calls: [[
          'eval',
          {
            code: `
              const overview = await inspectProject(folder);
              if (!overview.nlFunctions.some(f => f.source === 'route.nl')) throw new Error('missing route.nl in overview');
              scaffoldFunction({
                path: 'explain.nl',
                description: 'Summarize ticket reason: short',
                args: { ticket: 'string' },
                returns: 'string',
                instructions: 'Give a short explanation of ticket.',
              }, folder);
              const checked = await checkProject(folder);
              if (!checked.ok) throw new Error('checkProject failed: ' + JSON.stringify(checked.diagnostics));
              const run = await runDevSuite({ tier: 'full', label: 'initial' }, folder);
              const curated = await kb.curateWithCanaryGuard({
                action: 'ADD_NEW',
                scope: 'fn:route',
                text: 'Any invoice or refund mention is billing.',
                taskIds: ['fit-1'],
              }, folder);
              if (!curated.applied || !curated.recordId) throw new Error('KB curation did not apply: ' + JSON.stringify(curated));
              const grad = await kb.graduate({
                recordId: curated.recordId,
                functionFile: 'route.nl',
                skillName: 'invoice-rule',
              }, folder);
              const cal = await compile.compileDecisionFromRun(run.runId, { siteId: 'route' }, folder);
              const crisp = await compile.promoteCrispFromRun(run.runId, {
                siteId: 'triage',
                sourceCode: 'export function triage(ticket: string) { if (/invoice|refund/i.test(ticket)) return { hit: true as const, value: "billing" as const }; return { hit: false as const }; }\\n',
                minCoverage: 0.25,
              }, folder);
              if (!crisp.promoted) throw new Error('crisp promotion failed: ' + crisp.report.reason);
              return {
                summary: 'Inspected, scaffolded, graduated ' + grad.skillPath + ', calibrated T=' + cal.artifact.temperature.toFixed(2),
                devPassRate: run.passRate,
                devCanaryPassRate: run.devCanaryPassRate ?? 1,
              };
            `,
            finish: true,
          },
        ]],
      };
    }
    throw new Error('Unexpected turn 2; turn 1 eval output: ' + JSON.stringify(req.messages.at(-1)));
  };

  const result = await runLiveSupervisorOnApp({
    folder,
    brief: 'Inspect, scaffold, curate + graduate KB, calibrate decision, and promote crisp fast path.',
    entry: 'index.ts',
    exportName: 'triage',
    devCases,
    supervisorDriver,
    executorDriver,
    scoreCase: ({ testCase, output, error }) => ({
      passed: !error && output === testCase.expected,
      silentFailure: !error && output !== testCase.expected,
    }),
  });

  assert.equal(result.accepted, true);
  assert.equal(result.verifiedSuccess, true);
  assert.match(String(result.value?.summary ?? ''), /graduated route\/skills\/invoice-rule\/SKILL\.md/);
  const snap = folder.snapshot();
  const paths = new Set(snap.filePaths());
  assert.ok(paths.has('explain.nl'), 'scaffoldFunction created explain.nl');
  assert.ok(paths.has('route/skills/invoice-rule/SKILL.md'), 'kb.graduate created function-local SKILL.md');
  assert.ok(paths.has('.natlang/compiled/decisions/route.json'), 'compileDecisionFromRun persisted decision artifact');
  assert.ok(paths.has('.natlang/compiled/crisp/triage.ts'), 'promoteCrispFromRun persisted crisp fast path');
  assert.ok(paths.has('.natlang/kb/lessons.json'), 'KB serving bundle persisted');
});
