import assert from 'node:assert/strict';
import test from 'node:test';
import { Folder } from '../dist/index.js';
import { createLocalTransactionalKB, runLiveSupervisorOnApp } from '../dist/optimization/index.js';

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
