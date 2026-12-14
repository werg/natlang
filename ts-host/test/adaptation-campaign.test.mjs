import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadEvaluationSuite } from '../dist/evaluation/index.js';
import {
  adapt,
  createBuiltInTeachingMethods,
  diagnoseCausal,
  listSkillBundles,
  loadAdaptation,
  matchSkillBundles,
  packageSkillBundle,
  ParetoLedger,
  pairedBootstrapCI,
  probeLocalWeaknesses,
  saveSkillBundle,
  screenSkillTransfer,
  selectScreenCases,
  teach,
  verifySkillBundle,
} from '../dist/optimization/index.js';
import { chatCompletionModelTurn } from '../dist/model/chat-completion.js';
import { bindAdaptation } from '../dist/adaptation/compatibility.js';

const driver = (fn) =>
  chatCompletionModelTurn(async (body) => ({
    choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(fn(JSON.stringify(body.messages))) } }],
  }));

async function twoStageFixture(t, extraTrainCases = 0) {
  const root = mkdtempSync(join(tmpdir(), 'natlang-campaign-2stage-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'package.json'), '{"type":"module"}');
  writeFileSync(
    join(root, 'interpret.nl'),
    '---\nargs: { text: string }\nreturns: string\nreadout: json\n---\nExtract the obligation role from text.\n',
  );
  writeFileSync(
    join(root, 'decide.nl'),
    '---\nargs: { role: string }\nreturns: string\nreadout: json\n---\nChoose the action required for role.\n',
  );
  writeFileSync(
    join(root, 'main.ts'),
    [
      'import interpret from "./interpret.nl";',
      'import decide from "./decide.nl";',
      'export async function run(text: string) {',
      '  const role = await interpret(text);',
      '  return decide(role);',
      '}',
    ].join('\n'),
  );
  const cases = [
    { id: 'train-0', split: 'train', group: 'alice', input: 'alice lent bob cart', expected: 'bob-returns' },
    { id: 'train-1', split: 'train', group: 'carol', input: 'carol lent dave lamp', expected: 'dave-returns' },
    {
      id: 'train-impossible',
      split: 'train',
      group: 'unsolvable-oracle-bug',
      input: 'unsolvable-oracle-bug',
      expected: 'impossible',
    },
  ];
  for (let i = 0; i < extraTrainCases; i++) {
    cases.push({
      id: `train-ok-${i}`,
      split: 'train',
      group: `already-easy-${i}`,
      input: `already-easy-${i}`,
      expected: 'easy-ok',
    });
  }
  cases.push(
    { id: 'val-0', split: 'validation', group: 'eve', input: 'eve lent frank rope', expected: 'frank-returns' },
    { id: 'test-0', split: 'test', group: 'grace', input: 'grace lent heidi axe', expected: 'heidi-returns' },
  );
  writeFileSync(
    join(root, 'suite.mjs'),
    `import {defineEvaluationSuite} from '${new URL('../dist/evaluation/index.js', import.meta.url).href}';
export default defineEvaluationSuite({
  id: 'two-stage-commitments',
  program: { root: '.', id: 'commitments', entry: 'main.ts' },
  components: 'lambda-only',
  cases: ${JSON.stringify(cases)},
  executorIdentity: { id: 'local-small', configuration: {} },
  budget: { maxProposals: 20, maxRollouts: 200, maxModelCalls: 300 },
  teaching: {
    objective: 'Identify who owes a return without inverting lender and borrower',
    oracle: {
      identity: 'commitments-oracle-v1',
      group: (x) => String(x).split(' ')[0],
      expected: async (x) => {
        const s = String(x);
        if (s.includes('already-easy')) return 'easy-ok';
        const parts = s.split(' ');
        return parts.length >= 3 ? parts[2] + '-returns' : 'unknown';
      },
    },
  },
  fixture: {
    async create(c, ctx) {
      const app = await ctx.loadFreshProgram();
      return { execute: () => ctx.runtime.run(() => app.run(c.input)) };
    },
  },
  score(c, obs) {
    const ok = obs.result === c.expected;
    return { quality: Number(ok), gates: { correct: ok } };
  },
});`,
  );
  return loadEvaluationSuite(join(root, 'suite.mjs'));
}

test('bidirectional causal attribution catches AND-gate culprits, separates envelope gaps, and extracts boundary unit cases', async (t) => {
  const suite = await twoStageFixture(t);

  // Teacher succeeds on both commitment cases, fails on the unsolvable oracle-bug case.
  const teacher = driver((msg) => {
    if (msg.includes('Extract the obligation role')) {
      if (msg.includes('alice lent bob')) return 'borrower:bob';
      if (msg.includes('carol lent dave')) return 'borrower:dave';
      return 'unknown';
    }
    if (msg.includes('Choose the action required')) {
      if (msg.includes('borrower:bob')) return 'bob-returns';
      if (msg.includes('borrower:dave')) return 'dave-returns';
      return 'wrong-action';
    }
    return 'unknown';
  });

  // Student fails BOTH stages (AND-gate!): swaps lender/borrower in interpret AND picks wrong action in decide.
  const student = driver((msg) => {
    if (msg.includes('Extract the obligation role')) {
      if (msg.includes('alice lent bob')) return 'borrower:alice';
      if (msg.includes('carol lent dave')) return 'borrower:carol';
      return 'unknown';
    }
    if (msg.includes('Choose the action required')) {
      return 'nobody-returns';
    }
    return 'unknown';
  });

  const report = await diagnoseCausal(suite, {
    student,
    teacher,
    teacherIdentity: { id: 'frontier-teacher', configuration: {} },
  });

  assert.equal(report.schema, 'natlang.causal-diagnosis/v1');
  assert.deepEqual(report.teacherPassingFailedCases, ['train-0', 'train-1']);
  assert.deepEqual(report.designOrOracleGaps, ['train-impossible']);
  assert.equal(report.components.length, 2);

  // Student-up single-component swaps rescue 0 tasks (AND-gate), yet teacher-down ablation catches BOTH culprits!
  for (const comp of report.components) {
    assert.equal(comp.studentUpRescues, 0, `${comp.component} alone cannot rescue an AND-gate failure`);
    assert.equal(comp.ablationBreaks, 2, `${comp.component} must break both teacher runs under teacher-down ablation`);
  }
  assert.equal(report.pairRescues.length, 1);
  assert.equal(report.pairRescues[0].tasksRescued, 2);
  assert.equal(report.recommendedTargets.length, 2);
  assert.ok(
    report.boundaryUnitCases.some(
      (c) =>
        c.inputs?.text === 'alice lent bob cart' &&
        c.teacherOutput === 'borrower:bob' &&
        c.signature.includes('string'),
    ),
  );
  assert.ok(report.boundaryUnitCases.length >= 2, 'teacher-down ablation should emit boundary unit cases');
});

test('probeLocalWeaknesses finds metamorphic role-swap violations and self-disagreements at zero frontier cost', async (t) => {
  const suite = await twoStageFixture(t);
  let carolInterpretCalls = 0;
  const student = driver((msg) => {
    if (msg.includes('Extract the obligation role')) {
      // Bug: always returns "borrower:bob" even when lender and borrower are swapped!
      if (msg.includes('bob') && msg.includes('alice')) return 'borrower:bob';
      // Nondeterministic disagreement on carol/dave across replicates:
      if (msg.includes('carol')) return ++carolInterpretCalls % 2 === 0 ? 'borrower:dave' : 'borrower:carol';
      return 'unknown';
    }
    if (msg.includes('borrower:bob')) return 'bob-returns';
    if (msg.includes('borrower:dave')) return 'dave-returns';
    if (msg.includes('borrower:carol')) return 'carol-returns';
    return 'unknown';
  });

  const probe = await probeLocalWeaknesses(suite, {
    student,
    caseIds: ['train-0', 'train-1'],
    replicates: 3,
    describeFailure: (c, value) => ({ input: c.input, value }),
    perturb: (tc) =>
      tc.id === 'train-0' ? [{ label: 'role-reversal', input: 'bob lent alice cart', expectSame: false }] : [],
  });

  assert.equal(probe.frontierCallsSpent, 0);
  assert.ok(probe.studentRolloutsSpent > 0);
  assert.equal(probe.invarianceViolations.length, 1);
  assert.equal(probe.invarianceViolations[0].label, 'role-reversal');
  assert.equal(probe.reviewEvidence.find((e) => e.label === 'role-reversal').evidence.input, 'bob lent alice cart');
  assert(!JSON.stringify(probe.reviewEvidence).includes('eve lent frank rope'));
  assert.ok(probe.selfDisagreements.some((d) => d.caseId === 'train-1'));
  assert.ok(probe.boundaryInputs.length >= 2);
});

test('two-tier screening filters regressing candidates early and records 3-axis Pareto frontier', async (t) => {
  // 10 training cases (> minFullThreshold=6): 2 failing + 1 impossible + 7 already passing
  const suite = await twoStageFixture(t, 7);
  let studentCalls = 0;
  const baseStudent = driver((msg) => {
    studentCalls++;
    if (msg.includes('already-easy') || msg.includes('easy-ok')) return 'easy-ok';
    return 'wrong';
  });

  const lesson = teach(suite, {
    student: baseStudent,
    teacher: baseStudent,
    teacherIdentity: { id: 'teacher', configuration: {} },
    screening: { enabled: true, canaryCount: 2, minFullThreshold: 6 },
  });
  t.after(() => lesson.close());

  // First establish baseline (runs all 10 train cases: 7 pass, 3 fail)
  const baseRes = await lesson.registerCandidate({
    label: 'Baseline',
    interventionKind: 'baseline',
  });
  assert.equal(baseRes.quality, 0.7);
  const callsAfterBase = studentCalls;

  // Register a broken candidate that regresses passing canaries -> screened out before running full 10 cases!
  const badStudent = driver(() => {
    studentCalls++;
    return 'always-wrong';
  });
  const badRes = await lesson.registerCandidate({
    label: 'Broken candidate',
    interventionKind: 'instruction',
    student: { driver: badStudent, identity: { id: 'local-bad', configuration: { v: 1 } } },
  });
  assert.equal(badRes.screenRejected, true);
  // 2 calls per case (interpret + decide); screened subset is 5 cases (3 failing + 2 canaries) = 10 calls < 20 full calls
  assert.ok(
    studentCalls - callsAfterBase < 20,
    `expected screened run < 20 calls, got ${studentCalls - callsAfterBase}`,
  );

  // Register a genuinely improved candidate -> clears screen (rescuing alice) and runs the remaining 5 cases!
  const goodStudent = driver((msg) => {
    studentCalls++;
    if (msg.includes('already-easy') || msg.includes('easy-ok')) return 'easy-ok';
    if (msg.includes('alice lent bob')) return 'borrower:bob';
    if (msg.includes('borrower:bob')) return 'bob-returns';
    return 'wrong';
  });
  const goodRes = await lesson.registerCandidate({
    label: 'Improved candidate',
    interventionKind: 'instruction',
    student: { driver: goodStudent, identity: { id: 'local-good', configuration: { v: 2 } } },
  });
  assert.equal(goodRes.screenRejected, undefined);
  assert.equal(goodRes.quality, 0.8);

  const table = lesson.paretoTable();
  assert.match(table, /Baseline/);
  assert.match(table, /screened out/);
  const ledger = new ParetoLedger();
  assert.deepEqual(ledger.frontier(), []);
  const screenSel = selectScreenCases(
    suite.cases.filter((c) => c.split === 'train'),
    { results: [], quality: 0, gatesPassed: false, digest: 'd' },
    { canaryCount: 2, minFullThreshold: 6 },
  );
  assert.equal(screenSel.isFullSplit, true);
});

test('unified silo bridge methods: memory probe, calibrated decision compile, and 0-FP crisp fast-path promotion', async (t) => {
  const suite = await twoStageFixture(t);
  const baseStudent = driver((msg) => {
    if (msg.includes('[RETRIEVED VERIFIED EXPERIENCE]')) {
      if (msg.includes('Extract the obligation role')) {
        if (msg.includes('alice lent bob')) return 'borrower:bob';
        if (msg.includes('carol lent dave')) return 'borrower:dave';
        if (msg.includes('eve lent frank')) return 'borrower:frank';
        if (msg.includes('grace lent heidi')) return 'borrower:heidi';
      }
      if (msg.includes('borrower:bob')) return 'bob-returns';
      if (msg.includes('borrower:dave')) return 'dave-returns';
      if (msg.includes('borrower:frank')) return 'frank-returns';
      if (msg.includes('borrower:heidi')) return 'heidi-returns';
    }
    return 'wrong';
  });

  // Add a .decide scorer for decision-compile test
  const scoringStudent = Object.assign(baseStudent, {
    decide: async () => ({ log_probs: [1.5, 0.2], prompt_tokens: 10 }),
  });

  const methods = createBuiltInTeachingMethods({
    memoryProbe: {
      baseStudent: scoringStudent,
      baseIdentity: suite.suite.executorIdentity,
      retrieve: async () => [
        {
          recordId: 'kb-1',
          scope: 'group:commitments',
          kind: 'repair',
          text: 'In "X lent Y item", Y is the borrower who owes a return.',
          taskIds: ['seed-1'],
          similarity: 0.95,
          weight: 1.0,
        },
      ],
    },
    decisionCompile: {
      baseStudent: scoringStudent,
      baseIdentity: suite.suite.executorIdentity,
      siteId: 'decide.nl',
      labels: ['return', 'keep'],
      calibrationSamples: [
        { logits: [3.0, 0.1], targetIndex: 0 },
        { logits: [0.1, 3.0], targetIndex: 1 },
      ],
      fastThreshold: 0.7,
    },
    crispPromote: {
      baseStudent: scoringStudent,
      baseIdentity: suite.suite.executorIdentity,
      crispFn: (msg) => {
        const m = msg.match(/(\w+) lent (\w+)/);
        if (msg.includes('Extract the obligation role') && m) return { hit: true, value: `borrower:${m[2]}` };
        const b = msg.match(/borrower:(\w+)/);
        if (msg.includes('Choose the action required') && b) return { hit: true, value: `${b[1]}-returns` };
        return { hit: false };
      },
      partitions: {
        dev: [
          { id: 'd1', args: ['Extract the obligation role alice lent bob'], expected: 'borrower:bob' },
          { id: 'd2', args: ['Choose the action required borrower:bob'], expected: 'bob-returns' },
        ],
        confirmation: [
          { id: 'c1', args: ['Extract the obligation role eve lent frank'], expected: 'borrower:frank' },
          { id: 'c2', args: ['Choose the action required borrower:frank'], expected: 'frank-returns' },
        ],
      },
      extractArgs: (req) => [JSON.stringify(req.messages)],
      formatReply: (val) => ({ text: JSON.stringify(val), calls: [] }),
    },
    structuralRefactor: {
      refactor: async () => ({
        driver: scoringStudent,
        identity: { id: 'local-refactored-v1', configuration: { refactored: true } },
        meta: { splitFunctions: true },
      }),
    },
  });

  // 1. Memory probe works and attaches diagnostic metadata
  const memStu = await methods['memory-probe'].fit({
    objective: 'commitments',
    cases: suite.cases,
    corrections: [],
    instructions: {},
  });
  assert.match(memStu.identity.id, /memory-probe/);
  assert.equal(memStu.meta.probeItems, 1);

  // 2. Decision compile calibrates temperature cleanly
  const decStu = await methods['decision-compile'].fit({
    objective: 'commitments',
    cases: suite.cases,
    corrections: [],
    instructions: {},
  });
  assert.match(decStu.identity.id, /decision-compile/);
  const scored = await decStu.driver.decide({ messages: [], options: ['return', 'keep'] });
  assert.equal(scored.log_probs.length, 2);

  // 3. Crisp promote verifies 0-FP and serves deterministic replies cleanly
  const crispStu = await methods['crisp-promote'].fit({
    objective: 'commitments',
    cases: suite.cases,
    corrections: [],
    instructions: {},
  });
  assert.match(crispStu.identity.id, /crisp:/);
  const crispReply = await crispStu.driver({
    messages: [{ role: 'user', content: 'Extract the obligation role alice lent bob' }],
  });
  assert.equal(JSON.parse(crispReply.text), 'borrower:bob');

  // 4. Crisp promote rejects a noisy candidate (non-zero FP!)
  const noisyMethods = createBuiltInTeachingMethods({
    crispPromote: {
      baseStudent: scoringStudent,
      baseIdentity: suite.suite.executorIdentity,
      crispFn: () => ({ hit: true, value: 'always-wrong' }),
      partitions: {
        dev: [{ id: 'd1', args: ['x'], expected: 'right' }],
        confirmation: [{ id: 'c1', args: ['y'], expected: 'right' }],
      },
      extractArgs: (req) => [JSON.stringify(req.messages)],
    },
  });
  await assert.rejects(
    noisyMethods['crisp-promote'].fit({ objective: 'x', cases: [], corrections: [], instructions: {} }),
    /0-FP verifier/,
  );
});

test('cross-application typed skill bundles match by contract/tags and accept only positive zero-regression transfer', async (t) => {
  const suite = await twoStageFixture(t);
  const indexDir = mkdtempSync(join(tmpdir(), 'natlang-skill-index-'));
  t.after(() => rmSync(indexDir, { recursive: true, force: true }));

  const goodBundle = packageSkillBundle({
    id: 'commitments-lender-borrower',
    name: 'Lender vs Borrower Commitments',
    contract: {
      inputShape: 'conversation+commitment',
      outputShape: 'obligation-action',
      tags: ['commitments', 'lender-borrower', 'role-reversal'],
      componentKinds: ['lambda.instructions'],
    },
    contrastInputs: ['alice lent bob cart', 'bob lent alice cart'],
    payload: {
      instructionGuidance: 'RULE_BORROWER_OWES: In "X lent Y item", Y owes the return.',
    },
    sourceEvidence: { originApp: 'greyvale', verifiedLift: 0.35, regressions: 0 },
  });
  assert.equal(verifySkillBundle(goodBundle), true);
  saveSkillBundle(indexDir, goodBundle);

  const loaded = listSkillBundles(indexDir);
  assert.equal(loaded.length, 1);
  const matches = matchSkillBundles(loaded, {
    inputShape: 'conversation+commitment',
    tags: ['commitments', 'scheduling'],
  });
  assert.equal(matches.length, 1);
  assert.equal(matches[0].bundle.id, 'commitments-lender-borrower');

  // Student improves when transferred skill guidance is injected
  const student = driver((msg) => {
    const hasSkill = msg.includes('RULE_BORROWER_OWES');
    if (msg.includes('Extract the obligation role')) {
      if (msg.includes('alice lent bob')) return hasSkill ? 'borrower:bob' : 'borrower:alice';
      if (msg.includes('carol lent dave')) return hasSkill ? 'borrower:dave' : 'borrower:carol';
      return 'unknown';
    }
    if (msg.includes('borrower:bob')) return 'bob-returns';
    if (msg.includes('borrower:dave')) return 'dave-returns';
    return 'wrong';
  });

  const screen = await screenSkillTransfer(suite, goodBundle, {
    student,
    studentIdentity: suite.suite.executorIdentity,
    maxCases: 2,
  });
  assert.equal(screen.accepted, true);
  assert.equal(screen.regressions, 0);
  assert.equal(screen.pairedDelta, 1);
  assert.ok(screen.student);
});

test('executable Natlang adaptation strategist adapt() orchestrates diagnose -> probe -> memory-probe -> compress -> confirm -> publish', async (t) => {
  const suite = await twoStageFixture(t);
  // Remove impossible case from train so confirm passes cleanly on validation + test
  suite.cases = suite.cases.filter((c) => c.id !== 'train-impossible');

  const moves = [
    { move: 'diagnose', reason: 'Isolate causal culprits first.' },
    { move: 'probe', reason: 'Check local role-swap invariance at zero teacher cost.' },
    {
      move: 'memory-probe',
      method: 'memory-probe',
      reason: 'Test whether capability is reachable with verified examples.',
    },
    {
      move: 'compress',
      method: 'crisp-promote',
      reason: 'Compress solved behavior into a 0-FP deterministic fast-path.',
    },
    { move: 'confirm', reason: 'Freeze candidates and verify on validation and locked test splits.' },
  ];

  const strategist = driver((msg) => {
    if (msg.includes('Choose the next highest-leverage move')) {
      return moves.shift() ?? { move: 'stop', reason: 'Done.' };
    }
    if (msg.includes('Extract the obligation role')) {
      const m = msg.match(/(\w+) lent (\w+)/);
      return m ? `borrower:${m[2]}` : 'unknown';
    }
    const b = msg.match(/borrower:(\w+)/);
    return b ? `${b[1]}-returns` : 'unknown';
  });

  const baseStudent = driver((msg) => {
    if (msg.includes('[RETRIEVED VERIFIED EXPERIENCE]')) {
      if (msg.includes('Extract the obligation role')) {
        const m = msg.match(/(\w+) lent (\w+)/);
        return m ? `borrower:${m[2]}` : 'unknown';
      }
      const b = msg.match(/borrower:(\w+)/);
      return b ? `${b[1]}-returns` : 'unknown';
    }
    return 'wrong';
  });

  const methods = createBuiltInTeachingMethods({
    memoryProbe: {
      baseStudent,
      baseIdentity: suite.suite.executorIdentity,
      retrieve: async () => [
        {
          recordId: 'kb-c',
          scope: 'group:commitments',
          kind: 'repair',
          text: 'Borrower owes return.',
          taskIds: ['seed'],
          similarity: 1.0,
          weight: 1.0,
        },
      ],
    },
    crispPromote: {
      baseStudent,
      baseIdentity: suite.suite.executorIdentity,
      crispFn: (msg) => {
        const m = msg.match(/(\w+) lent (\w+)/);
        if (msg.includes('Extract the obligation role') && m) return { hit: true, value: `borrower:${m[2]}` };
        const b = msg.match(/borrower:(\w+)/);
        if (msg.includes('Choose the action required') && b) return { hit: true, value: `${b[1]}-returns` };
        return { hit: false };
      },
      partitions: {
        dev: [
          { id: 'd1', args: ['Extract the obligation role alice lent bob'], expected: 'borrower:bob' },
          { id: 'd2', args: ['Choose the action required borrower:bob'], expected: 'bob-returns' },
        ],
        confirmation: [
          { id: 'c1', args: ['Extract the obligation role eve lent frank'], expected: 'borrower:frank' },
          { id: 'c2', args: ['Choose the action required borrower:frank'], expected: 'frank-returns' },
        ],
      },
      extractArgs: (req) => [JSON.stringify(req.messages)],
      formatReply: (val) => ({ text: JSON.stringify(val), calls: [] }),
    },
  });

  const indexDir = mkdtempSync(join(tmpdir(), 'natlang-campaign-bundles-'));
  t.after(() => rmSync(indexDir, { recursive: true, force: true }));

  const campaign = adapt(suite, {
    student: baseStudent,
    strategist,
    strategistIdentity: { id: 'frontier-strategist', configuration: {} },
    methods,
    skillBundleIndexDir: indexDir,
    perturb: (tc) =>
      tc.id === 'train-0' ? [{ label: 'role-reversal', input: 'bob lent alice cart', expectSame: false }] : [],
    probeReplicates: 1,
  });
  t.after(() => campaign.close());

  const summary = await campaign.run(6);
  assert.ok(summary.causal);
  assert.ok(summary.probe);
  assert.equal(summary.probe.frontierCallsSpent, 0);
  assert.ok(summary.confirmed);
  assert.equal(summary.confirmed.passed, true);
  assert.equal(summary.confirmed.test.quality, 1);
  assert.ok(summary.pareto.some((e) => e.interventionKind === 'memory-probe'));
  assert.ok(summary.pareto.some((e) => e.interventionKind === 'crisp-promote'));

  const artifact = await campaign.publish();
  const reloaded = loadAdaptation(join(campaign.directory, 'selected.json'));
  assert.equal(reloaded.digest, artifact.digest);
  assert.ok(existsSync(join(campaign.directory, 'selected.json')));

  const exported = campaign.exportSkillBundle({
    id: 'commitments-verified',
    name: 'Verified Commitments',
    contract: {
      inputShape: 'conversation+commitment',
      outputShape: 'obligation-action',
      tags: ['commitments'],
      componentKinds: ['lambda.instructions'],
    },
    instructionGuidance: 'Borrower owes return.',
  });
  assert.equal(verifySkillBundle(exported.bundle), true);
  assert.ok(exported.path && existsSync(exported.path));
});

test('campaign admission, fitting and strategy share the lesson state and allowance', async (t) => {
  const suite = await twoStageFixture(t);
  const calls = [];
  const original = suite.suite.teaching.oracle.expected;
  suite.suite.teaching.oracle.expected = async (x) => {
    calls.push(x);
    return original(x);
  };
  const steps = [
    {
      observation: 'one reversal',
      competingExplanations: [],
      experiment: 'swap',
      repair: 'scope',
      regression: 'ask',
      confirmation: 'fresh',
    },
    { move: 'curriculum', exercises: [0], reason: 'isolate a reversal' },
    { move: 'fit', method: 'local', reason: 'learn' },
  ];
  let fitted;
  const student = driver(() => 'wrong');
  const campaign = adapt(suite, {
    student,
    strategist: driver(() => steps.shift()),
    strategistIdentity: { id: 'teacher', configuration: {} },
    probeReplicates: 1,
    project: (r) => r.outcome.value,
    perturb: (c) =>
      c.id === 'train-0'
        ? ['eve lent frank rope', 'grace lent jess bow', 'bob lent alice cart'].map((input) => ({
            input,
            label: 'swap',
            expectSame: false,
          }))
        : [],
    methods: {
      local: {
        identity: 'fit/v1',
        async fit(data) {
          fitted = data;
          return { driver: student, identity: { id: 'new', configuration: {} } };
        },
      },
    },
  });
  t.after(() => campaign.close());
  assert.throws(() => campaign.exportSkillBundle({}), /Publish/);
  const probe = await campaign.probe();
  assert.equal(probe.reviewEvidence, undefined);
  assert.equal(probe.boundaryInputs.length, 1);
  assert.deepEqual(calls, ['bob lent alice cart']);
  assert.equal((await campaign.advise()).observation, 'one reversal');
  await campaign.run(2);
  assert.equal(campaign.usage().roles.reflection.modelCalls, 3);
  assert.equal(campaign.usage().proposals, 2);
  assert.equal(campaign.usage().rollouts, 3 + 1 + 1 + 4);
  assert.equal(fitted.cases.length, 4);
  assert.equal(fitted.cases.at(-1).expected, 'alice-returns');
  assert.equal(campaign.exercises().length, 0);
  assert.deepEqual(
    campaign.pareto().filter((x) => x.meta?.screenRejected && x.paretoOptimal),
    [],
  );
});

test('published typed instructions transfer through the compiler with the original executor', async (t) => {
  const suite = await twoStageFixture(t);
  suite.cases = suite.cases.filter((c) => c.id !== 'train-impossible');
  const component = suite.program.components.find((d) => d.key.includes('interpret.nl'));
  const student = driver((msg) => {
    if (msg.includes('Read borrower from text')) return 'borrower:' + msg.match(/lent (\w+)/)?.[1];
    return (msg.match(/borrower:(\w+)/)?.[1] ?? 'wrong') + '-returns';
  });
  const opts = {
    student,
    strategist: driver(() => ({
      action: 'edit',
      reason: 'read',
      key: component.key,
      segments: ['Read borrower from text.'],
    })),
    strategistIdentity: { id: 'teacher', configuration: {} },
  };
  const source = adapt(suite, opts);
  t.after(() => source.close());
  await source.experiment({ kind: 'practice', steps: 1 });
  assert.equal((await source.confirm()).passed, true);
  await source.publish();
  const { bundle } = source.exportSkillBundle({
    id: 'roles',
    name: 'roles',
    component: component.key,
    contract: { inputShape: 'text', outputShape: 'role', tags: ['roles'], componentKinds: ['lambda.instructions'] },
  });
  assert.equal(bundle.payload.instruction.contractHash, component.contractHash);
  assert.deepEqual(matchSkillBundles([bundle], { inputShape: 'other', tags: ['roles'] }), []);
  const dest = adapt(suite, { ...opts, skillBundles: [bundle] });
  t.after(() => dest.close());
  const screen = await dest.transfer();
  assert.equal(dest.verifyTransfer(bundle.id).verified, false);
  assert(screen.accepted);
  assert(screen.candidate);
  assert.equal(dest.usage().rollouts, 8);
  assert.equal((await dest.confirm()).passed, true);
  assert.equal(dest.verifyTransfer(bundle.id).verified, true);
  assert.ok(dest.verifyTransfer(bundle.id).evidence.credited > 0);
  bindAdaptation(await dest.publish(), suite.program, suite.suite.executorIdentity);
});

test('campaign intervals keep case weights and withhold single-family uncertainty', () => {
  const rows = [0, 1, 2, 3].map((i) => ({ caseId: String(i), quality: 0, outcome: { kind: 'returned' } }));
  const cases = rows.map(({ caseId }) => ({ id: caseId, group: caseId === '0' ? 'short' : 'long' }));
  const before = { results: rows };
  const after = { results: rows.map((r) => ({ ...r, quality: Number(r.caseId === '0') })) };
  assert.equal(pairedBootstrapCI(before, after, cases).meanDelta, 0.25);
  assert.equal(
    pairedBootstrapCI(
      before,
      after,
      cases.map((c) => ({ ...c, group: 'single' })),
    ),
    null,
  );
});

test('developer review receives only explicitly selected failure evidence', async (t) => {
  const suite = await twoStageFixture(t);
  const messages = [];
  const campaign = adapt(suite, {
    student: driver(() => 'wrong'),
    strategist: driver((message) => {
      messages.push(message);
      return {
        observation: 'one example',
        competingExplanations: [],
        experiment: 'swap',
        repair: 'scope',
        regression: 'check',
        confirmation: 'fresh',
      };
    }),
    strategistIdentity: { id: 'teacher', configuration: {} },
    probeReplicates: 1,
  });
  t.after(() => campaign.close());
  await assert.rejects(campaign.advise(), /probe/);
  const report = await campaign.probe({
    describeFailure: (c, reply) => (c.id === 'train-0' ? { note: 'shared excerpt', reply } : undefined),
  });
  assert.equal(report.reviewEvidence.length, 1);
  await campaign.advise();
  assert.equal(messages.length, 1);
  assert.match(messages[0], /shared excerpt/);
  assert.doesNotMatch(messages[0], /alice lent bob cart|carol lent dave lamp|eve lent frank rope/);
});
