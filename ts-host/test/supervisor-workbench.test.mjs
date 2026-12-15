import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createNatlangRuntime,
  Folder,
  loadShippedAuthoringSkillFiles,
  withBoundSkillFiles,
} from '../dist/index.js';
import {
  compileAndPersistDecisionArtifact,
  createLocalTransactionalKB,
  createMemoryProbeMethod,
  createSupervisorWorkbench,
  filterExperiencesForSite,
  inferSiteIdFromRequest,
  splitDevFitAndCanary,
  verifyAndPersistCrispFastPath,
} from '../dist/optimization/index.js';
import { defineNatlang } from '../dist/runtime/callable.js';

test('delete_file removes a file in a writable directory reducer and gives a one-sentence recovery hint when missing', async () => {
  const folder = Folder.fromFiles({ 'keep.txt': 'ok', 'obsolete.nl': 'old' }, 'write');
  const seen = [];
  let turn = 0;
  const driver = async (req) => {
    seen.push(req);
    turn++;
    if (turn === 1) return { calls: [['delete_file', { path: 'missing.nl' }]] };
    if (turn === 2) return { calls: [['delete_file', { path: 'obsolete.nl' }]] };
    return { calls: [['return_result', { status: 'success', value: 'cleaned' }]] };
  };
  const reducer = defineNatlang(
    '---\nkind: directory-reducer\nreturns: string\n---\nRemove obsolete files.\n',
    { name: 'cleanFolder' },
  );
  const runtime = createNatlangRuntime({ model: driver });
  const result = await runtime.run(() => folder.apply(reducer));
  assert.equal(result, 'cleaned');
  assert.equal(await folder.exists('obsolete.nl'), false);
  assert.equal(await folder.exists('keep.txt'), true);
  // First call failed on missing.nl with a recovery hint pointing to list_files.
  const toolReply = seen[1].messages.filter((m) => m.role === 'tool').at(-1);
  assert.match(String(toolReply?.content ?? ''), /list_files/);
});

test('loadShippedAuthoringSkillFiles loads shipped skills without writing into target workspaces', async () => {
  const files = await loadShippedAuthoringSkillFiles(['natlang-authoring', 'natlang-adaptation']);
  assert.ok(typeof files['skills/natlang-authoring/SKILL.md'] === 'string');
  assert.ok(typeof files['skills/natlang-adaptation/SKILL.md'] === 'string');
  const merged = withBoundSkillFiles({ brief: 'hello' }, files);
  assert.equal(merged.brief, 'hello');
  assert.ok(merged['skills/natlang-authoring/SKILL.md']);
});

test('createMemoryProbeMethod filters Stage-A lessons strictly by active call site fn:<siteId>', async () => {
  const items = [
    { recordId: 'g1', scope: 'natlang:global', kind: 'guidance', text: 'Global rule', taskIds: ['t0'], similarity: 1, weight: 1 },
    { recordId: 'f1', scope: 'fn:classifyInvoice', kind: 'repair', text: 'Invoice rule', taskIds: ['t1'], similarity: 1, weight: 1 },
    { recordId: 'f2', scope: 'fn:routeTicket', kind: 'repair', text: 'Ticket rule', taskIds: ['t2'], similarity: 1, weight: 1 },
  ];
  assert.deepEqual(
    filterExperiencesForSite(items, 'classifyInvoice').map((i) => i.recordId),
    ['g1', 'f1'],
  );
  assert.deepEqual(
    filterExperiencesForSite(items, 'routeTicket').map((i) => i.recordId),
    ['g1', 'f2'],
  );
  assert.deepEqual(
    filterExperiencesForSite(items, null).map((i) => i.recordId),
    ['g1'],
  );
  assert.equal(
    inferSiteIdFromRequest({ messages: [{ role: 'system', content: '// function: classifyInvoice\nRun.' }] }),
    'classifyInvoice',
  );

  const capturedSystems = [];
  const absorbed = [];
  const method = createMemoryProbeMethod({
    baseStudent: async (req) => {
      capturedSystems.push(req.messages[0]?.content ?? '');
      return { text: 'ok', calls: [] };
    },
    baseIdentity: { id: 'student-1', configuration: {} },
    retrieve: async () => items,
    absorbToKB: async (entries) => {
      absorbed.push(...entries.map((e) => e.recordId));
    },
  });
  const student = await method.fit({
    objective: 'test',
    cases: [],
    corrections: [],
    instructions: {},
  });
  assert.deepEqual(absorbed, ['g1', 'f1', 'f2']);
  await student.driver({ messages: [{ role: 'user', content: 'site: classifyInvoice\nProcess invoice' }] });
  assert.match(String(capturedSystems[0]), /Global rule/);
  assert.match(String(capturedSystems[0]), /Invoice rule/);
  assert.doesNotMatch(String(capturedSystems[0]), /Ticket rule/);
});

test('local transactional KB enforces scope guards, pre-top-k excludeTasks, MERGE/REPLACE, and rollback/commit', async () => {
  const kb = createLocalTransactionalKB();
  await assert.rejects(
    () => kb.curate({ action: 'ADD_NEW', scope: 'natlang:global', text: 'bad global', taskIds: ['d1'] }),
    /shared scope/i,
  );
  await assert.rejects(
    () => kb.curate({ action: 'ADD_NEW', scope: 'fn:triage', text: 'no tasks', taskIds: [] }),
    /non-empty taskIds/i,
  );
  const added = await kb.curate({
    action: 'ADD_NEW',
    scope: 'fn:triage',
    text: 'Check receiver notes for concealed shipping damage.',
    taskIds: ['dev-1'],
    recordId: 'r1',
  });
  assert.equal(added.applied, true);
  // Pre-top-k excludeTasks blocks self-retrieval on dev-1.
  const excludedHits = await kb.retrieve({
    query: 'concealed shipping damage',
    scopes: ['fn:triage'],
    excludeTasks: ['dev-1'],
  });
  assert.equal(excludedHits.length, 0);
  const validHits = await kb.retrieve({
    query: 'concealed shipping damage',
    scopes: ['fn:triage'],
    excludeTasks: ['dev-2'],
  });
  assert.equal(validHits.length, 1);

  await kb.curate({
    action: 'MERGE',
    scope: 'fn:triage',
    targetRecordId: 'r1',
    text: 'Also reject duplicate invoice resubmissions.',
    taskIds: ['dev-2'],
  });
  await kb.recordOutcome({ entries: [['fn:triage', 'r1']], reward: 1.0, baselineReward: 0.5 });
  const afterMerge = await kb.retrieve({ query: 'duplicate invoice damage', scopes: ['fn:triage'] });
  assert.match(afterMerge[0].text, /duplicate invoice/);
  assert.equal(afterMerge[0].uses, 1);
  assert.equal(afterMerge[0].observedLift, 0.5);

  // Rollback discards uncommitted edits cleanly.
  const rb = await kb.rollback();
  assert.equal(rb.rolledBack, true);
  assert.equal((await kb.retrieve({ query: 'damage', scopes: ['fn:triage'] })).length, 0);
});

test('supervisor workbench enforces dev-only splits, caching, trace inspection, and artifact-persisting compilation', async () => {
  assert.throws(
    () => splitDevFitAndCanary([{ id: 'c1', group: 'g1', input: {}, split: 'test' }]),
    /refuses non-dev split/i,
  );
  const devCases = [
    { id: 'd1', group: 'g1', input: { x: 1 } },
    { id: 'd2', group: 'g2', input: { x: 2 } },
    { id: 'd3', group: 'g3', input: { x: 3 } },
    { id: 'd4', group: 'g4', input: { x: 4 } },
  ];
  const { devFit, devCanary } = splitDevFitAndCanary(devCases, 0.25);
  assert.equal(devFit.length, 3);
  assert.equal(devCanary.length, 1);
  assert.equal(new Set(devFit.map((c) => c.group)).has(devCanary[0].group), false);

  const folder = Folder.fromFiles({ 'index.ts': 'export const ok = true;\n' }, 'write');
  let executions = 0;
  const wb = createSupervisorWorkbench({
    devCases,
    executorId: 'lfm3-test',
    baselineTokensPerCase: 100,
    checkFolder: async () => ({ ok: true, diagnostics: [] }),
    executeDevCase: async ({ testCase }) => {
      executions++;
      const passed = testCase.id !== 'd2';
      return {
        passed,
        silentFailure: !passed,
        modelCalls: 2,
        tokens: 80,
        latencyMs: 12,
        failureCategory: passed ? undefined : 'semantic_error',
        diagnostic: passed ? undefined : 'missed edge rule',
        traces: [{ functionName: 'classify', modelCalls: 2, tokens: 80 }],
      };
    },
  });

  const snap = folder.snapshot();
  const check = await wb.checkProject(snap);
  assert.equal(check.ok, true);

  const run1 = await wb.runDevSuite(snap, { tier: 'full', label: 'v1' });
  assert.equal(run1.passRate, 0.75);
  assert.equal(run1.cacheMisses, 4);
  assert.equal(run1.cacheHits, 0);
  assert.equal(executions, 4);

  // Repeat on identical snapshot + kb + compilation hits cache 100%.
  const run2 = await wb.runDevSuite(snap, { tier: 'full', label: 'v1-cached' });
  assert.equal(run2.cacheHits, 4);
  assert.equal(run2.cacheMisses, 0);
  assert.equal(executions, 4);

  // Two-tier screen runs only failed case + dev_canary.
  const screen = await wb.runDevSuite(snap, { tier: 'screen' });
  assert.equal(screen.casesRun, 2);

  const trace = await wb.inspectTrace(run1.runId);
  assert.deepEqual(trace.failingCaseIds, ['d2']);
  assert.equal(trace.perFunctionCost[0].functionName, 'classify');

  // Persist calibrated decision artifact directly in project folder.
  const dec = wb.compile.compileDecision(folder, {
    siteId: 'classify',
    labels: ['approve', 'reject'],
    calibrationSamples: [
      { logits: [-0.2, -1.5], targetIndex: 0 },
      { logits: [-1.4, -0.3], targetIndex: 1 },
    ],
  });
  assert.equal(await folder.exists(dec.artifactPath), true);

  // Persist 0-FP crisp fast path over disjoint devFit and devCanary partitions.
  const crisp = await wb.compile.promoteCrisp(folder, {
    siteId: 'fastCheck',
    sourceCode: 'export function fastCheck(x: number) { return x > 0 ? { hit: true, value: "pos" } : { hit: false }; }\n',
    crispFn: (x) => (x > 0 ? { hit: true, value: 'pos' } : { hit: false }),
    devFit: [
      { id: 'd1', args: [1], expected: 'pos' },
      { id: 'd2', args: [2], expected: 'pos' },
    ],
    devCanary: [{ id: 'd4', args: [4], expected: 'pos' }],
  });
  assert.equal(crisp.promoted, true);
  assert.equal(await folder.exists(crisp.modulePath), true);
  assert.equal(await folder.exists(crisp.manifestPath), true);

  // Overlapping devFit and devCanary must be rejected!
  await assert.rejects(
    () =>
      verifyAndPersistCrispFastPath(folder, {
        siteId: 'bad',
        sourceCode: '',
        crispFn: () => ({ hit: false }),
        devFit: [{ id: 'd1', args: [1], expected: 'pos' }],
        devCanary: [{ id: 'd1', args: [1], expected: 'pos' }],
      }),
    /disjoint/i,
  );
  assert.ok(wb.compile.paretoDiff().entries.length >= 1);
});

test('development validation keeps groups intact and rejects ambiguous case identity', () => {
  const cases = [1, 2, 3, 4].map(n => ({ id: String(n), input: n, group: 'shared' }));
  assert.throws(() => splitDevFitAndCanary(cases), /two independent/);
  assert.throws(() => splitDevFitAndCanary([...cases, { ...cases[0], group: 'new' }]), /unique/);
  assert.throws(() => splitDevFitAndCanary([{ ...cases[0], split: 'train' }]), /non-dev/);
});

test('screening remembers failures across partial runs and retries timeouts', async () => {
  const wb = createSupervisorWorkbench({
    devCases: ['a', 'b', 'c'].map(id => ({ id, group: id, input: {} })),
    executorId: 'test',
    checkFolder: async () => ({ ok: true, diagnostics: [] }),
    executeDevCase: async ({ testCase }) => ({
      passed: testCase.id !== 'a', timedOut: testCase.id === 'a', modelCalls: 1, tokens: 1, latencyMs: 1,
    }),
  });
  const snap = Folder.fromFiles({ 'main.ts': 'export {};' }, 'write').snapshot();
  await wb.runDevSuite(snap);
  await wb.runDevSuite(snap, { caseIds: ['b'] });
  assert.equal(wb.compile.paretoDiff().entries.length, 1);
  const screen = await wb.runDevSuite(snap, { tier: 'screen' });
  assert.deepEqual(screen.perCase.map(row => row.caseId), ['a', 'c']);
  assert.equal(screen.cacheMisses, 1);
  await assert.rejects(wb.runDevSuite(snap, { caseIds: ['unknown'] }), /known development/);
  await assert.rejects(wb.runDevSuite(snap, { caseIds: ['a'], tier: 'canary' }), /only canary/);
});

test('replacement retains exclusion provenance', async () => {
  const kb = createLocalTransactionalKB();
  const scope = 'fn:example';
  await kb.curate({ action: 'ADD_NEW', recordId: 'r', scope, taskIds: ['a'], text: 'first' });
  await kb.curate({ action: 'REPLACE', targetRecordId: 'r', scope, taskIds: ['b'], text: 'second' });
  assert.deepEqual(await kb.retrieve({ scopes: [scope], query: 'second', excludeTasks: ['a'] }), []);
});

test('local KB savepoints roll back only edits after the savepoint and honor excludeSourceGroups', async () => {
  const kb = createLocalTransactionalKB();
  await kb.curate({
    action: 'ADD_NEW',
    recordId: 'r1',
    scope: 'fn:judge',
    taskIds: ['d1'],
    sourceGroup: 'grp-alpha',
    text: 'first verified lesson alpha',
  });
  const sp = await kb.savepoint();
  await kb.curate({
    action: 'ADD_NEW',
    recordId: 'r2',
    scope: 'fn:judge',
    taskIds: ['d2'],
    sourceGroup: 'grp-beta',
    text: 'second speculative lesson beta',
  });
  assert.equal((await kb.retrieve({ scopes: ['fn:judge'], query: 'lesson' })).length, 2);
  // Pre-top-k excludeSourceGroups blocks grp-alpha cleanly.
  const exclGrp = await kb.retrieve({ scopes: ['fn:judge'], query: 'lesson', excludeSourceGroups: ['grp-alpha'] });
  assert.deepEqual(exclGrp.map((e) => e.recordId), ['r2']);
  // Roll back to savepoint -> r2 discarded, r1 intact!
  const rb = await kb.rollbackToSavepoint(sp.savepoint);
  assert.equal(rb.rolledBack, true);
  assert.equal(rb.discarded, 1);
  const remaining = await kb.retrieve({ scopes: ['fn:judge'], query: 'lesson' });
  assert.deepEqual(remaining.map((e) => e.recordId), ['r1']);
});

test('workbench validates tiers strictly, pins baseline cost denominator, scopes inspectTrace, and verifies crisp module source', async () => {
  const devCases = [
    { id: 'd1', group: 'g1', input: 1 },
    { id: 'd2', group: 'g2', input: 2 },
    { id: 'd3', group: 'g3', input: 3 },
    { id: 'd4', group: 'g4', input: 4 },
  ];
  let tokenBudgetPerCase = 1000;
  const wb = createSupervisorWorkbench({
    devCases,
    executorId: 'lfm3-test',
    checkFolder: async () => ({ ok: true, diagnostics: [] }),
    executeDevCase: async ({ testCase }) => ({
      passed: testCase.id !== 'd2',
      silentFailure: false,
      modelCalls: 2,
      tokens: tokenBudgetPerCase,
      latencyMs: 10,
      traces: [{ functionName: testCase.id === 'd1' ? 'fnA' : 'fnB', modelCalls: 2, tokens: tokenBudgetPerCase }],
    }),
  });
  const folder = Folder.fromFiles({ 'index.ts': 'export const v = 1;\n' }, 'write');
  const snap1 = folder.snapshot();

  // Unknown tier like 'fast' must throw a crisp validation error!
  await assert.rejects(() => wb.runDevSuite(snap1, { tier: 'fast' }), /Invalid dev suite tier/);

  // Initial screen runs a compact slice rather than all 4 cases.
  const initScreen = await wb.runDevSuite(snap1, { tier: 'screen' });
  assert.equal(initScreen.casesRun, 2);

  // First full run pins baselineTokensPerCase = 1000 and records visible_dev provenance.
  const full1 = await wb.runDevSuite(snap1, { tier: 'full', label: 'base' });
  assert.equal(full1.splitProvenance, 'visible_dev');
  assert.equal(full1.baselineTokensPerCase, 1000);
  assert.equal(full1.servingCostMultiplier, 1.0);

  // Second full run on modified folder with half tokens reports servingCostMultiplier = 0.5 (not 1.0!).
  tokenBudgetPerCase = 500;
  folder.writeText('index.ts', 'export const v = 2;\n');
  const full2 = await wb.runDevSuite(folder.snapshot(), { tier: 'full', label: 'optimized' });
  assert.equal(full2.baselineTokensPerCase, 1000);
  assert.equal(full2.servingCostMultiplier, 0.5);
  assert.equal(wb.compile.paretoDiff().entries[0].meta.splitProvenance, 'visible_dev');

  // Scoped inspectTrace({ caseIds: ['d1'] }) aggregates perFunctionCost ONLY over case d1!
  const scoped = await wb.inspectTrace(full1.runId, { caseIds: ['d1'] });
  assert.equal(scoped.cases.length, 1);
  assert.deepEqual(scoped.failingCaseIds, []);
  assert.deepEqual(scoped.perFunctionCost, [{ functionName: 'fnA', calls: 2, tokens: 1000, failures: 0 }]);

  // promoteCrisp must reject written sourceCode that disagrees with crispFn!
  const mismatch = await wb.compile.promoteCrisp(folder, {
    siteId: 'fastCheck',
    sourceCode: 'export function fastCheck(x: number) { return { hit: true, value: "WRONG" }; }\n',
    crispFn: (x) => (x > 0 ? { hit: true, value: 'pos' } : { hit: false }),
    devFit: [{ id: 'd1', args: [1], expected: 'pos' }],
    devCanary: [{ id: 'd4', args: [4], expected: 'pos' }],
  });
  assert.equal(mismatch.promoted, false);
  assert.match(mismatch.report.reason, /does not match/i);

  // promoteCrisp must reject uncompilable sourceCode!
  const badSyntax = await wb.compile.promoteCrisp(folder, {
    siteId: 'fastCheck',
    sourceCode: 'export function fastCheck( { broken syntax\n',
    devFit: [{ id: 'd1', args: [1], expected: 'pos' }],
    devCanary: [{ id: 'd4', args: [4], expected: 'pos' }],
  });
  assert.equal(badSyntax.promoted, false);

  // promoteCrisp must reject 0-coverage sourceCode even when minCoverage: 0!
  const zeroCov = await wb.compile.promoteCrisp(folder, {
    siteId: 'fastCheck',
    sourceCode: 'export function fastCheck(_x: number) { return { hit: false }; }\n',
    devFit: [{ id: 'd1', args: [1], expected: 'pos' }],
    devCanary: [{ id: 'd4', args: [4], expected: 'pos' }],
    minCoverage: 0,
  });
  assert.equal(zeroCov.promoted, false);

  // Valid sourceCode verified directly (without crispFn) promotes cleanly and binds artifact digests!
  const goodCrisp = await wb.compile.promoteCrisp(folder, {
    siteId: 'fastCheck',
    sourceCode: 'export function fastCheck(x: number) { return x > 0 ? { hit: true, value: "pos" } : { hit: false }; }\n',
    devFit: [{ id: 'd1', args: [1], expected: 'pos' }],
    devCanary: [{ id: 'd4', args: [4], expected: 'pos' }],
  });
  assert.equal(goodCrisp.promoted, true);
  assert.ok(wb.compile.artifacts()[goodCrisp.manifestPath]);
  assert.ok(wb.compile.artifacts()[goodCrisp.modulePath]);
  const manifestJson = JSON.parse(await folder.readText(goodCrisp.manifestPath));
  assert.equal(manifestJson.partitionScope, 'visible-dev-fit-and-canary');
  assert.equal(manifestJson.devFit.hits, 1);
  assert.equal(manifestJson.devCanary.hits, 1);
  assert.equal('confirmation' in manifestJson, false);
});
