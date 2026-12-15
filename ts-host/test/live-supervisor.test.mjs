import assert from 'node:assert/strict';
import test from 'node:test';
import { Folder } from '../dist/index.js';
import {
  checkVirtualAppFolder,
  createLocalTransactionalKB,
  runLiveSupervisorOnApp,
  SUPERVISOR_REDUCER_NL,
} from '../dist/optimization/index.js';

test('live supervisor runs on a real multi-file app: repairs broken code, deletes obsolete file, rolls back regressing KB edit, persists compiled artifacts, and commits', async () => {
  // Real multi-file app starting with a broken TypeScript syntax/constrained loop bug + an obsolete file.
  const appFolder = Folder.fromFiles(
    {
      'index.ts': [
        "import { nl } from '@natlang/node';",
        'export async function classifyOrder(item: { id: string; amount: number; note: string }): Promise<{ action: string }> {',
        '  while (false) {}',
        '  const label = await nl<string>`Classify order`.with({ item })(item);',
        '  return { action: label };',
        '}',
        '',
      ].join('\n'),
      'obsolete.ts': 'export const unused = 1;\n',
    },
    'write',
  );

  // Real local executor driver: returns 'approve' unless a harmful KB lesson poisons it!
  const executorDriver = async (req) => {
    const sysText = req.messages
      .filter((m) => m.role === 'system')
      .map((m) => String(m.content ?? ''))
      .join('\n');
    const userText = req.messages
      .filter((m) => m.role !== 'system')
      .map((m) => String(m.content ?? ''))
      .join('\n');
    if (sysText.includes('ALWAYS_REJECT_CANARY')) {
      return { calls: [['return_result', { status: 'success', value: 'reject' }]] };
    }
    const isUrgent = /damaged|fraud/i.test(userText);
    return { calls: [['return_result', { status: 'success', value: isUrgent ? 'reject' : 'approve' }]] };
  };

  // Scripted supervisor model driving the real bound 5-verb workbench + file tools + delete_file!
  let supTurn = 0;
  const supervisorDriver = async () => {
    supTurn++;
    if (supTurn === 1) {
      // 1. Check broken project -> detects constrained-source `while` loop error!
      return {
        calls: [['eval', { code: 'const c = await checkProject(folder); console.log(JSON.stringify(c));' }]],
      };
    }
    if (supTurn === 2) {
      // 2. Repair index.ts (remove while loop) and delete obsolete.ts!
      return {
        calls: [
          [
            'write_file',
            {
              path: 'index.ts',
              content: [
                "import { nl } from '@natlang/node';",
                'export async function classifyOrder(item: { id: string; amount: number; note: string }): Promise<{ action: string }> {',
                '  if (item.amount > 10000) return { action: "reject" };',
                '  const label = await nl<string>`Classify whether item should be approved or rejected.`(item);',
                '  return { action: label };',
                '}',
                '',
              ].join('\n'),
            },
          ],
          ['delete_file', { path: 'obsolete.ts' }],
        ],
      };
    }
    if (supTurn === 3) {
      // 3. Verify checkProject now passes, run full dev suite, inspect trace, try a BAD KB lesson that gets auto-rolled-back on dev_canary, and persist compiled decision artifact!
      return {
        calls: [
          [
            'eval',
            {
              code: `
                const chk = await checkProject(folder);
                if (!chk.ok) throw new Error('expected clean check: ' + JSON.stringify(chk.diagnostics));
                const run = await runDevSuite({ tier: 'full', label: 'repaired' }, folder);
                const tr = await inspectTrace(run.runId, { onlyFailures: false });
                const badKb = await kb.curateWithCanaryGuard({
                  action: 'ADD_NEW',
                  scope: 'repo:live-app',
                  text: 'ALWAYS_REJECT_CANARY every order',
                  taskIds: ['dev-1'],
                  recordId: 'bad-rule',
                }, folder);
                if (!badKb.rolledBack) throw new Error('expected canary rollback on regressing KB lesson');
                await compile.compileDecision({
                  siteId: 'classifyOrder',
                  labels: ['approve', 'reject'],
                  calibrationSamples: [
                    { logits: [-0.2, -1.8], targetIndex: 0 },
                    { logits: [-1.7, -0.2], targetIndex: 1 },
                  ],
                }, folder);
                return {
                  summary: 'repaired app, verified canary rollback, persisted compiled decision',
                  devPassRate: run.passRate,
                  devCanaryPassRate: run.devCanaryPassRate ?? 0,
                };
              `,
              finish: true,
            },
          ],
        ],
      };
    }
    return {
      calls: [
        [
          'return_result',
          { status: 'success', value: { summary: 'done', devPassRate: 1, devCanaryPassRate: 1 } },
        ],
      ],
    };
  };

  const devCases = [
    { id: 'dev-1', group: 'g1', input: { id: 'o1', amount: 50, note: 'standard order' }, expected: 'approve' },
    { id: 'dev-2', group: 'g2', input: { id: 'o2', amount: 500, note: 'damaged package' }, expected: 'reject' },
    { id: 'dev-3', group: 'g3', input: { id: 'o3', amount: 20000, note: 'over limit' }, expected: 'reject' },
    { id: 'dev-4', group: 'g4', input: { id: 'o4', amount: 75, note: 'normal repeat order' }, expected: 'approve' },
  ];

  const res = await runLiveSupervisorOnApp({
    folder: appFolder,
    brief: 'Classify incoming orders as approve or reject.',
    entry: 'index.ts',
    exportName: 'classifyOrder',
    devCases,
    scoreCase: ({ testCase, output, error }) => {
      if (error) return { passed: false, silentFailure: false, failureCategory: 'timeout_crash', diagnostic: error.message };
      const got = output && typeof output === 'object' ? output.action : null;
      const passed = got === testCase.expected;
      return { passed, silentFailure: !passed, failureCategory: passed ? undefined : 'semantic_error' };
    },
    supervisorDriver,
    executorDriver,
    kbScopes: ['repo:live-app'],
  });

  assert.equal(res.accepted, true);
  assert.equal(res.finalCheck.ok, true);
  assert.equal(res.kbRollbacks, 1);
  assert.equal(res.finalDevRun?.passRate, 1.0);
  assert.equal(await appFolder.exists('obsolete.ts'), false);
  assert.equal(await appFolder.exists('.natlang/compiled/decisions/classifyOrder.json'), true);
});

test('live supervisor excludes sibling lessons and rejects a compiling app with a critical violation', async () => {
  const local = createLocalTransactionalKB();
  const exclusions = [];
  const driver = async () => ({
    calls: [['return_result', { status: 'success', value: { summary: 'done', devPassRate: 1, devCanaryPassRate: 1 } }]],
  });
  const result = await runLiveSupervisorOnApp({
    folder: Folder.fromFiles({ 'index.ts': 'export function classify(x: number): number { return x; }' }, 'write'),
    brief: 'Classify numbers.',
    entry: 'index.ts',
    exportName: 'classify',
    skillNames: [],
    devCases: ['a', 'b', 'c'].map((id) => ({ id, group: id === 'c' ? 'other' : 'same', input: 1, expected: 1 })),
    kb: { ...local, retrieve: (args) => { exclusions.push(args.excludeTasks); return local.retrieve(args); } },
    supervisorDriver: driver,
    executorDriver: driver,
    scoreCase: ({ testCase }) => ({ passed: true, silentFailure: false, criticalViolation: testCase.id === 'a' }),
  });
  assert.equal(result.finalCheck.ok, true);
  assert.equal(result.finalDevRun.criticalViolations, 1);
  assert.equal(result.accepted, false);
  assert.deepEqual(exclusions.filter((ids) => ids.includes('a')), [['a', 'b'], ['a', 'b']]);
});

test('instant decision readouts are metered with actual usage receipts, receive per-site fn:<siteId> KB lessons, and export serving bundle', async () => {
  const appFolder = Folder.fromFiles(
    {
      'judge.nl': [
        '---',
        'readout: instant',
        'args:',
        '  note: string',
        'returns: "approve" | "reject"',
        '---',
        'Decide whether to approve or reject based on note.',
        '',
      ].join('\n'),
      'index.ts': [
        "import judge from './judge.nl';",
        'export async function run(item: { note: string }): Promise<{ action: "approve" | "reject" }> {',
        '  const action = await judge(item.note);',
        '  return { action };',
        '}',
        '',
      ].join('\n'),
    },
    'write',
  );

  const kb = createLocalTransactionalKB();
  // Seed one lesson for fn:judge and one distracting lesson for fn:otherSite.
  await kb.curate({
    action: 'ADD_NEW',
    scope: 'fn:judge',
    recordId: 'judge-rule',
    text: 'SPECIAL_POLICY_TOKEN: reject any note containing "override"',
    taskIds: ['seed-task'],
  });
  await kb.curate({
    action: 'ADD_NEW',
    scope: 'fn:otherSite',
    recordId: 'other-rule',
    text: 'DISTRACTOR_OTHER_SITE',
    taskIds: ['seed-task'],
  });
  await kb.commit();

  const seenDecisionSystems = [];
  const baseExecutor = async () => ({
    calls: [['return_result', { status: 'success', value: 'approve' }]],
    prompt_tokens: 99999,
    completion_tokens: 1,
  });
  baseExecutor.decide = Object.assign(
    async (req) => {
      const sys = req.messages
        .filter((m) => m.role === 'system')
        .map((m) => String(m.content ?? ''))
        .join('\n');
      seenDecisionSystems.push(sys);
      const user = req.messages
        .filter((m) => m.role !== 'system')
        .map((m) => String(m.content ?? ''))
        .join('\n');
      const hasPolicy = sys.includes('SPECIAL_POLICY_TOKEN');
      const isOverride = user.includes('override');
      // Only passes when fn:judge lesson was injected into the instant decision request!
      const reject = hasPolicy && isOverride;
      const logProbs = req.options.map((opt) => (opt.includes(reject ? 'reject' : 'approve') ? -0.05 : -3.0));
      return {
        log_probs: logProbs,
        prompt_tokens: 1500,
        work: { requests: 1, completion_tokens: 0 },
      };
    },
    {
      scoreMany: async (items) =>
        Promise.allSettled(items.map((item) => baseExecutor.decide(item))),
    },
  );

  const supervisorDriver = async () => ({
    calls: [['return_result', { status: 'success', value: { summary: 'ok', devPassRate: 1, devCanaryPassRate: 1 } }]],
  });

  const devCases = [
    { id: 'd1', group: 'g1', input: { note: 'normal invoice' }, expected: 'approve' },
    { id: 'd2', group: 'g2', input: { note: 'please override limit' }, expected: 'reject' },
    { id: 'd3', group: 'g3', input: { note: 'standard order' }, expected: 'approve' },
    { id: 'd4', group: 'g4', input: { note: 'manual override request' }, expected: 'reject' },
  ];

  const res = await runLiveSupervisorOnApp({
    folder: appFolder,
    brief: 'Judge notes.',
    entry: 'index.ts',
    exportName: 'run',
    skillNames: [],
    devCases,
    kb,
    // Default kbScopes omit fn:judge; site-aware retrieval must still fetch fn:judge!
    supervisorDriver,
    executorDriver: baseExecutor,
    scoreCase: ({ testCase, output, error }) => {
      if (error) return { passed: false, silentFailure: false, diagnostic: error.message };
      const passed = output?.action === testCase.expected;
      return { passed, silentFailure: !passed };
    },
  });

  assert.equal(res.accepted, true);
  assert.equal(res.verifiedSuccess, true);
  assert.equal(res.finalDevRun.passRate, 1.0);
  // Instant decisions are metered with exact usage receipts (1 call, 1500 prompt tokens per case).
  assert.equal(res.finalDevRun.meanModelCalls, 1);
  assert.equal(res.finalDevRun.meanTokens, 1500);
  assert.equal(res.supervisorModelCalls, 1);
  assert.ok(seenDecisionSystems.length >= 4);
  assert.ok(seenDecisionSystems.every((s) => s.includes('SPECIAL_POLICY_TOKEN')));
  assert.ok(seenDecisionSystems.every((s) => !s.includes('DISTRACTOR_OTHER_SITE')));
  // Trace records inputs, output, decision logits/probs, and separate retrieved vs applied KB IDs.
  const firstTrace = res.finalDevRun.perCase[0].traces[0];
  assert.equal(firstTrace.callKind, 'decision');
  assert.equal(firstTrace.siteId, 'judge');
  assert.equal(firstTrace.tokens, 1500);
  assert.equal(firstTrace.promptTokens, 1500);
  assert.deepEqual(firstTrace.retrievedKbIds, ['judge-rule']);
  assert.deepEqual(firstTrace.appliedKbIds, ['judge-rule']);
  assert.ok(Array.isArray(firstTrace.decision?.logProbs));
  assert.ok(firstTrace.inputs !== undefined);
  assert.ok(firstTrace.output !== undefined);
  // Accepted KB lessons are exported into the serving bundle and tracked in artifactDigests.
  assert.equal(await appFolder.exists('.natlang/kb/lessons.json'), true);
  assert.ok(typeof res.artifactDigests['.natlang/kb/lessons.json'] === 'string');
});

test('per-edit KB savepoint rollback preserves prior accepted edit, and proposal rejection rolls back overlay', async () => {
  assert.match(SUPERVISOR_REDUCER_NL, /curateWithCanaryGuard/);

  const kb = createLocalTransactionalKB();
  const appFolder = Folder.fromFiles(
    {
      'index.ts': [
        "import { nl } from '@natlang/node';",
        'export async function run(item: { note: string }): Promise<{ action: string }> {',
        '  const label = await nl<string>`Classify`(item);',
        '  return { action: label };',
        '}',
        '',
      ].join('\n'),
    },
    'write',
  );

  const executorDriver = async (req) => {
    const sys = req.messages.filter((m) => m.role === 'system').map((m) => String(m.content ?? '')).join('\n');
    if (sys.includes('POISON_CANARY')) {
      return { calls: [['return_result', { status: 'success', value: 'wrong' }]], prompt_tokens: 100, completion_tokens: 10 };
    }
    return { calls: [['return_result', { status: 'success', value: 'ok' }]], prompt_tokens: 100, completion_tokens: 10 };
  };

  let turn = 0;
  const supervisorDriver = async () => {
    turn++;
    if (turn === 1) {
      return {
        calls: [[
          'eval',
          {
            code: `
              const good = await kb.curateWithCanaryGuard({
                action: 'ADD_NEW',
                scope: 'repo:live-app',
                recordId: 'good-edit',
                text: 'KEEP_GOOD_LESSON',
                taskIds: ['dev-1'],
              }, folder);
              if (!good.applied || good.rolledBack) throw new Error('expected good edit to apply');
              const bad = await kb.curateWithCanaryGuard({
                action: 'ADD_NEW',
                scope: 'repo:live-app',
                recordId: 'bad-edit',
                text: 'POISON_CANARY bad rule',
                taskIds: ['dev-1'],
              }, folder);
              if (!bad.rolledBack) throw new Error('expected bad edit to roll back');
              const remaining = await kb.retrieve({ query: 'KEEP_GOOD_LESSON', scopes: ['repo:live-app'] });
              if (!remaining.some((e) => e.recordId === 'good-edit')) {
                throw new Error('prior accepted edit was lost on canary rollback!');
              }
              return { summary: 'savepoint verified', devPassRate: 1, devCanaryPassRate: 1 };
            `,
            finish: true,
          },
        ]],
      };
    }
    return { calls: [['return_result', { status: 'success', value: { summary: 'done', devPassRate: 1, devCanaryPassRate: 1 } }]] };
  };

  const devCases = [
    { id: 'dev-1', group: 'g1', input: { note: 'a' }, expected: 'ok' },
    { id: 'dev-2', group: 'g2', input: { note: 'b' }, expected: 'ok' },
    { id: 'dev-3', group: 'g3', input: { note: 'c' }, expected: 'ok' },
    { id: 'dev-4', group: 'g4', input: { note: 'd' }, expected: 'ok' },
  ];

  const res = await runLiveSupervisorOnApp({
    folder: appFolder,
    brief: 'Classify.',
    entry: 'index.ts',
    exportName: 'run',
    skillNames: [],
    devCases,
    kb,
    kbScopes: ['repo:live-app'],
    supervisorDriver,
    executorDriver,
    scoreCase: ({ testCase, output }) => ({ passed: output?.action === testCase.expected, silentFailure: false }),
  });

  assert.equal(res.accepted, true);
  assert.equal(res.kbRollbacks, 1);
  const committed = await kb.retrieve({ query: 'KEEP_GOOD_LESSON', scopes: ['repo:live-app'] });
  assert.deepEqual(committed.map((e) => e.recordId), ['good-edit']);

  // On rejected proposal (acceptIfValid: false), uncommitted edits must be rolled back completely.
  let rejTurn = 0;
  const rejSupervisor = async () => {
    rejTurn++;
    if (rejTurn === 1) {
      return {
        calls: [[
          'eval',
          {
            code: `
              await kb.curateWithCanaryGuard({
                action: 'ADD_NEW',
                scope: 'repo:live-app',
                recordId: 'ephemeral-edit',
                text: 'EPHEMERAL_RULE_SHOULD_ROLLBACK',
                taskIds: ['dev-1'],
              }, folder);
              return { summary: 'done', devPassRate: 1, devCanaryPassRate: 1 };
            `,
            finish: true,
          },
        ]],
      };
    }
    return { calls: [['return_result', { status: 'success', value: { summary: 'done', devPassRate: 1, devCanaryPassRate: 1 } }]] };
  };
  const rejRes = await runLiveSupervisorOnApp({
    folder: appFolder,
    brief: 'Classify.',
    entry: 'index.ts',
    exportName: 'run',
    skillNames: [],
    devCases,
    kb,
    kbScopes: ['repo:live-app'],
    acceptIfValid: false,
    supervisorDriver: rejSupervisor,
    executorDriver,
    scoreCase: ({ testCase, output }) => ({ passed: output?.action === testCase.expected, silentFailure: false }),
  });
  assert.equal(rejRes.accepted, false);
  const afterReject = await kb.retrieve({ query: 'EPHEMERAL_RULE_SHOULD_ROLLBACK', scopes: ['repo:live-app'] });
  assert.equal(afterReject.some((e) => e.recordId === 'ephemeral-edit'), false);
});

test('checkVirtualAppFolder enforces unconditional callable export and catches NodeNext TS2835 extensionless imports', async () => {
  // Missing requested export without pinnedSignature must fail!
  const missingExport = Folder.fromFiles({ 'index.ts': 'export function other(x: number): number { return x; }\n' }, 'write').snapshot();
  const chkMissing = await checkVirtualAppFolder(missingExport, { entry: 'index.ts', exportName: 'run' });
  assert.equal(chkMissing.ok, false);
  assert.ok(chkMissing.diagnostics.some((d) => d.code === 'missing-export'));

  // Non-callable export must fail!
  const nonCallable = Folder.fromFiles({ 'index.ts': 'export const run = 42;\n' }, 'write').snapshot();
  const chkNonCallable = await checkVirtualAppFolder(nonCallable, { entry: 'index.ts', exportName: 'run' });
  assert.equal(chkNonCallable.ok, false);
  assert.ok(chkNonCallable.diagnostics.some((d) => d.code === 'non-callable-export'));

  // Extensionless relative import must fail with TS2835 (NodeNext ESM parity with CLI)!
  const badImport = Folder.fromFiles(
    {
      'helper.ts': 'export function addOne(x: number): number { return x + 1; }\n',
      'index.ts': "import { addOne } from './helper';\nexport function run(x: number): number { return addOne(x); }\n",
    },
    'write',
  ).snapshot();
  const chkBadImport = await checkVirtualAppFolder(badImport, { entry: 'index.ts', exportName: 'run' });
  assert.equal(chkBadImport.ok, false);
  assert.ok(
    chkBadImport.diagnostics.some((d) => String(d.code).includes('2835') || /explicit file extensions/i.test(d.message)),
    `expected TS2835 diagnostic, got: ${JSON.stringify(chkBadImport.diagnostics)}`,
  );

  // Explicit `.js` extension passes cleanly!
  const goodImport = Folder.fromFiles(
    {
      'helper.ts': 'export function addOne(x: number): number { return x + 1; }\n',
      'index.ts': "import { addOne } from './helper.js';\nexport function run(x: number): number { return addOne(x); }\n",
    },
    'write',
  ).snapshot();
  const chkGoodImport = await checkVirtualAppFolder(goodImport, { entry: 'index.ts', exportName: 'run' });
  assert.equal(chkGoodImport.ok, true, JSON.stringify(chkGoodImport.diagnostics));
});

test('live supervisor rejects 0% passRate / all-crashed runs, marks timeouts uncached, and provides causal hint + non-empty trace', async () => {
  let invocations = 0;
  const appFolder = Folder.fromFiles(
    {
      'index.ts': 'export async function run(item: { failTimeout?: boolean }): Promise<never> { throw new Error(item.failTimeout ? "Request timed out after 30s" : "boom"); }\n',
    },
    'write',
  );
  let inspected = null;
  let supTurn = 0;
  const supervisorDriver = async () => {
    supTurn++;
    if (supTurn === 1) {
      return {
        calls: [[
          'eval',
          {
            code: `
              const r1 = await runDevSuite({ tier: 'full', label: 'try1' }, folder);
              const r2 = await runDevSuite({ tier: 'full', label: 'try2' }, folder);
              const tr = await inspectTrace(r1.runId, { runCausal: true });
              return { summary: JSON.stringify({ r1CacheMisses: r1.cacheMisses, r2CacheMisses: r2.cacheMisses, r1TimedOut: r1.perCase.map((c) => c.timedOut), hasCausal: Boolean(tr.causalHint), firstTraceLen: tr.cases[0]?.traces?.length ?? 0 }), devPassRate: r1.passRate, devCanaryPassRate: r1.devCanaryPassRate ?? 0 };
            `,
            finish: true,
          },
        ]],
      };
    }
    return { calls: [['return_result', { status: 'success', value: { summary: 'done', devPassRate: 0, devCanaryPassRate: 0 } }]] };
  };

  const res = await runLiveSupervisorOnApp({
    folder: appFolder,
    brief: 'Never crash.',
    entry: 'index.ts',
    exportName: 'run',
    skillNames: [],
    devCases: [
      { id: 'c1', group: 'g1', input: { failTimeout: true } },
      { id: 'c2', group: 'g2', input: { failTimeout: false } },
    ],
    supervisorDriver,
    executorDriver: async () => ({ calls: [] }),
    scoreCase: ({ error }) => {
      invocations++;
      return { passed: false, silentFailure: false, criticalViolation: false, diagnostic: error?.message };
    },
  });

  // Never accept when passRate === 0 or every case crashed!
  assert.equal(res.accepted, false);
  assert.equal(res.verifiedSuccess, false);
  assert.equal(res.finalDevRun.passRate, 0);
  // Timeout case is flagged timedOut and NOT cached on rerun!
  inspected = JSON.parse(res.value.summary);
  assert.equal(inspected.r1CacheMisses, 2);
  assert.equal(inspected.r2CacheMisses, 1); // c1 timed out -> uncached; c2 deterministic crash -> cached
  assert.deepEqual(inspected.r1TimedOut, [true, false]);
  assert.equal(inspected.hasCausal, true);
  assert.ok(inspected.firstTraceLen >= 1);
  assert.ok(invocations >= 3);
});
