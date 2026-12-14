import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadEvaluationSuite, evaluate } from '../dist/evaluation/index.js';
import { teach, loadAdaptation, checkTeaching } from '../dist/optimization/index.js';
import { chatCompletionModelTurn } from '../dist/model/chat-completion.js';
import { bindAdaptation } from '../dist/adaptation/compatibility.js';
const driver = (fn) =>
  chatCompletionModelTurn(async (body) => ({
    choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(fn(JSON.stringify(body.messages))) } }],
  }));
async function fixture(t, nested = false) {
  const root = mkdtempSync(join(tmpdir(), 'natlang-teach-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'package.json'), '{"type":"module"}');
  writeFileSync(
    join(root, 'classify.nl'),
    '---\nargs: { value: string }\nreturns: string\nreadout: json\n---\nChoose a label for value.\n',
  );
  writeFileSync(
    join(root, 'main.ts'),
    'import classify from "./classify.nl"; export async function run(value:string){' +
      (nested ? 'await classify("opening");' : '') +
      'return classify(value)}',
  );
  writeFileSync(
    join(root, 'suite.mjs'),
    `import {defineEvaluationSuite} from '${new URL('../dist/evaluation/index.js', import.meta.url).href}';
 export default defineEvaluationSuite({id:'trial',program:{root:'.',id:'labels',entry:'main.ts'},components:'lambda-only',
 cases:['train','validation','test'].map((split,i)=>({id:split,split,group:'g'+i,input:'g'+i+' private'+i,expected:'red'})),
 executorIdentity:{id:'local',configuration:{}},budget:{maxProposals:5,maxRollouts:30,maxModelCalls:50},
 teaching:{objective:'Choose a color',oracle:{identity:'v1',group:x=>x.split(' ')[0],expected:async()=> 'red'}},
 fixture:{async create(c,ctx){const app=await ctx.loadFreshProgram();return {execute:()=>ctx.runtime.run(()=>app.run(c.input))}}},
 score(c,obs){const ok=obs.result===c.expected;return {quality:Number(ok),gates:{correct:ok}}}
 })`,
  );
  return loadEvaluationSuite(join(root, 'suite.mjs'));
}
const teacherIdentity = { id: 'teacher', configuration: {} };
test('a teacher repairs one training turn and publishes only an examined edit', async (t) => {
  const suite = await fixture(t),
    key = suite.components[0],
    actions = [
      { action: 'repair', caseId: 'train', turn: 0 },
      { action: 'edit', key, segments: ['Select crimson for value.'] },
      { action: 'stop' },
    ];
  const seen = [];
  const teacher = driver((s) => {
    seen.push(s);
    if (s.includes('Choose one next lesson')) return { ...actions.shift(), reason: 'color' };
    return 'red';
  });
  const student = driver((s) => (s.includes('crimson') ? 'red' : 'blue'));
  const lesson = teach(suite, { student, teacher, teacherIdentity, exportTraining: true });
  t.after(() => lesson.close());
  await assert.rejects(lesson.publish(), /fresh lesson/);
  assert.equal((await lesson.practice()).quality, 1);
  const report = await lesson.examine();
  assert.equal(report.verifiedCorrections, 1);
  assert.equal(report.ledger.roles.reflection.modelCalls, 4);
  assert.equal(report.passed, true);
  assert.equal(report.test.quality, 1);
  assert.doesNotMatch(seen.join(''), /private[12]/);
  await assert.rejects(lesson.practice(), /fresh lesson/);
  const artifact = await lesson.publish();
  const copy = loadAdaptation(join(lesson.directory, 'selected.json'));
  assert.equal(copy.digest, artifact.digest);
  bindAdaptation(copy, suite.program, suite.suite.executorIdentity);
  const training = readFileSync(join(lesson.directory, 'practice.json'), 'utf8');
  assert.doesNotMatch(training, /private[12]/);
  assert.equal(JSON.parse(training).corrections.length, 1);
});
test('overlap, failed correction, regression and reuse of the exam are blocked', async (t) => {
  const suite = await fixture(t);
  const queries = [];
  suite.suite.teaching.oracle.expected = async (x) => {
    queries.push(x);
    return 'red';
  };
  const actions = [
    { action: 'repair', caseId: 'train', turn: 0 },
    { action: 'examples', key: suite.components[0], ids: ['train'] },
  ];
  const teacher = driver((s) =>
    s.includes('Choose one next lesson') ? { ...actions.shift(), reason: 'practice' } : 'blue',
  );
  const student = driver((s) => (s.includes('Examples (input') !== s.includes('private2') ? 'red' : 'blue'));
  const lesson = teach(suite, { student, teacher, teacherIdentity });
  t.after(() => lesson.close());
  assert.equal(await lesson.demonstrate(['g1 sibling', 'g2 private2', 'g3 new']), 1);
  assert.deepEqual(queries, ['g3 new']);
  await lesson.practice();
  const report = await lesson.examine();
  assert.equal(report.verifiedCorrections, 0);
  assert.equal(report.test.quality, 0);
  assert.equal(report.passed, false);
  await assert.rejects(lesson.examine(), /fresh lesson/);
  await assert.rejects(lesson.publish(), /fresh lesson/);
  for (const file of ['selected.json', 'practice.json']) assert(!existsSync(join(lesson.directory, file)));
  await assert.rejects(
    evaluate(suite, {
      driver: student,
      trainingTurn: () => {
        throw Error('leak');
      },
    }),
    /require training/,
  );
  assert.throws(() => checkTeaching({ ...suite, cases: suite.cases.slice(0, 2) }), /test groups/);
});
test('a scoped exercise is independently labeled and a fitted release must bind to its own identity', async (t) => {
  const suite = await fixture(t);
  suite.suite.teaching.memory = {
    identity: 'library',
    retrieveInput: async (query) => {
      assert.equal(query, 'colors');
      return 'g4 memory';
    },
  };
  const steps = [
    { action: 'recall', query: 'colors' },
    { action: 'fit', method: 'local' },
  ];
  const teacher = driver(() => ({ ...steps.shift(), reason: 'learn' }));
  const student = driver(() => 'blue');
  let closed = false;
  const release = { id: 'fitted', configuration: { digest: 'example' } };
  const lesson = teach(suite, {
    student,
    teacher,
    teacherIdentity,
    exportTraining: true,
    methods: {
      local: {
        identity: 'fit/v1',
        async fit({ cases }) {
          assert.deepEqual(
            cases.map((c) => c.input),
            ['g0 private0', 'g4 memory'],
          );
          assert(cases.every((c) => c.split === 'train' && c.expected === 'red'));
          return {
            identity: release,
            driver: driver(() => 'red'),
            close: async () => {
              closed = true;
            },
          };
        },
      },
    },
  });
  t.after(() => lesson.close());
  await lesson.practice(2);
  assert.equal((await lesson.examine()).passed, true);
  const artifact = await lesson.publish();
  bindAdaptation(artifact, suite.program, release);
  assert.throws(() => bindAdaptation(artifact, suite.program, suite.suite.executorIdentity));
  await lesson.close();
  assert(closed);
  const next = teach(suite, { teacher, student, teacherIdentity });
  t.after(() => next.close());
  const bank = join(lesson.directory, 'exercises.json');
  assert.equal(await next.reuse(bank), 1);
  writeFileSync(bank, readFileSync(bank, 'utf8').replace('memory', 'new'));
  assert.throws(() => next.reuse(bank), /intact/);
});
test('budget exhaustion closes practice without an artifact', async (t) => {
  const suite = await fixture(t);
  suite.suite.budget.maxModelCalls = 1;
  const lesson = teach(suite, { student: driver(() => 'blue'), teacher: driver(() => assert.fail()), teacherIdentity });
  t.after(() => lesson.close());
  await assert.rejects(lesson.practice(), /budget exhausted/);
  await assert.rejects(lesson.examine(), /fresh lesson/);
  assert(!existsSync(join(lesson.directory, 'selected.json')));
});
test('an edit that forgets a solved exercise cannot earn publication on the other splits', async (t) => {
  const suite = await fixture(t);
  const teacher = driver(() => ({
    action: 'edit',
    key: suite.components[0],
    segments: ['Select crimson for value.'],
    reason: 'color',
  }));
  const student = driver((s) => (s.includes('crimson') !== s.includes('private0') ? 'red' : 'blue'));
  const lesson = teach(suite, { student, teacher, teacherIdentity });
  t.after(() => lesson.close());
  await lesson.practice(1);
  const report = await lesson.examine();
  assert.equal(report.comparisons[0].lostPracticeCases, 1);
  assert.equal(report.test, null);
  assert.equal(report.passed, false);
});
test('a later intervention replays the prefix without billing or training on it', async (t) => {
  const suite = await fixture(t, true);
  const teacher = driver((s) =>
    s.includes('Choose one next lesson')
      ? { action: 'repair', caseId: 'train', turn: 1, reason: 'second call' }
      : 'red',
  );
  let openings = 0;
  const student = driver((s) => {
    if (s.includes('opening')) openings++;
    return 'blue';
  });
  const lesson = teach(suite, { student, teacher, teacherIdentity, exportTraining: true });
  t.after(() => lesson.close());
  await lesson.practice(1);
  assert.equal(lesson.review()[0].result.verified, true);
  assert.equal(openings, 1);
  const report = await lesson.examine();
  assert.equal(report.ledger.roles.executor.modelCalls, 4);
  assert.equal(report.ledger.roles.reflection.modelCalls, 2);
  const { corrections } = JSON.parse(readFileSync(join(lesson.directory, 'practice.json'), 'utf8'));
  assert.deepEqual(
    corrections.map((c) => c.turn),
    [1],
  );
});
