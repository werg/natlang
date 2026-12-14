import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chatCompletionModelTurn } from '../dist/model/chat-completion.js';
import { selectReference, bindRoles, bindQuotation, evidenceAt } from '../dist/index.js';
import {
  cognition,
  experiment,
  investigate,
  compileAlternatives,
  playScenario,
  campaignEconomics,
  compareTrials,
  summarizeTrials,
} from '../dist/optimization/index.js';
const cases = [[], ['time'], ['time', 'roles'], []].map((changes, i) => ({
  changes,
  group: i === 3 ? 'b' : 'a',
  split: 'train',
  id: String(i),
  input: i,
  expected: true,
}));
function rig() {
  let count = 0,
    good = false;
  const lab = experiment({
    identity: 'v1',
    contracts: { intent: { type: 'boolean' }, utterance: { type: 'string' } },
    execute: async (x, stage) => {
      const answer = await stage('intent', x, async () => {
        count++;
        return good || !x;
      });
      return stage('utterance', answer, async () => {
        count++;
        return answer ? 'yes' : 'no';
      });
    },
    check: (c, result) => ({ correct: result === 'yes' }),
  });
  return {
    lab,
    count: () => count,
    fix: () => {
      good = true;
    },
  };
}
test('intervene on a verified prefix, rerun descendants and reverse the intervention', async () => {
  const { lab, count, fix } = rig(),
    c = cases[1];
  const bad = await lab.record(c),
    replay = lab.inspect(c, bad);
  assert.equal((await replay.replay()).result, 'no');
  assert.equal(count(), 2);
  assert.equal((await replay.replace(0, true)).result, 'yes');
  assert.equal(count(), 3);
  await assert.rejects(replay.replace(0, 0), /Invalid/);
  await assert.rejects(lab.record({ ...c, split: 'test' }), /training/);
  await assert.rejects(lab.inspect(c, { ...bad, result: 'yes' }).replay(), /unmodified/);
  fix();
  const audited = await replay.audit(async (input, output) => ({ input, output }));
  assert.deepEqual(audited.verdict, { input: c.input, output: 'no' });
  const good = await replay.resume(0);
  const [effect] = await replay.diagnose(good);
  assert.ok(effect.rescued && effect.broke);
});
test('paired outcomes, minimal contrasts, group uncertainty and missing spend', async () => {
  const { lab, fix } = rig();
  const trial = async () => summarizeTrials(cases, await Promise.all(cases.map((c) => lab.record(c))));
  const a = await trial();
  assert.deepEqual(
    a.boundaries.map((x) => x.id),
    ['1', '3'],
  );
  fix();
  const b = await trial();
  const result = compareTrials(cases, a.rows, b.rows);
  assert.equal(result.recovered, 3);
  assert.equal(result.interval.groups, 2);
  assert.throws(() => compareTrials(cases, a.rows, b.rows.slice(1)), /exactly/);
  const spend = {
    roles: { reflection: { inputTokens: 800, outputTokens: 200 } },
    unknownRequests: 0,
    usage: { cost: null },
  };
  const before = { quality: 0.25, cases: 4, modelCalls: 8 },
    after = { ...before, quality: 1 };
  assert.equal(campaignEconomics(false, before, after, null, spend).credited, null);
  const good = campaignEconomics(true, before, after, result.interval, spend);
  assert.equal(good.liftPerThousandReflectionTokens, 0.75);
  assert.equal(good.liftPerDollar, null);
});
test('program variants compile in isolation and bind references to visible candidates', async () => {
  const variants = compileAlternatives(
    { 'main.ts': 'export const x=1' },
    { a: {}, b: { 'main.ts': 'export const x=2' } },
  );
  assert.equal(variants.a.load('main.ts').x, 1);
  assert.equal(variants.b.load('main.ts').x, 2);
  const objects = [
    { title: 'Red', private: 1 },
    { title: 'Red', private: 2 },
  ];
  const find = (s) =>
    selectReference(
      objects,
      (o) => o.title,
      async (title) => title === s,
    );
  assert.equal((await find('Red')).kind, 'ambiguous');
  assert.equal((await find('Blue')).kind, 'missing');
  assert.equal(bindRoles(objects, { reader: 1 }).reader, objects[1]);
  assert.throws(() => bindRoles(objects, { reader: 2 }), /visible/);
  assert.equal(cognition().inventory.length, 9);
});
test('rehearsals use detached state and chronological views', async () => {
  const seed = { a: 1 };
  const ops = {
    apply: (s, x) => {
      s.a += x;
    },
    observe: (s) => s.a,
    check: (s, v, i) => ({ next: v === 2 + i }),
  };
  assert.equal(
    (
      await playScenario(
        seed,
        [
          { action: 1, watch: 1 },
          { action: 1, watch: 2 },
        ],
        ops,
      )
    ).passed,
    true,
  );
  assert.equal(seed.a, 1);
  await assert.rejects(
    playScenario(
      seed,
      [
        { action: 1, watch: 1 },
        { action: 1, watch: 0 },
      ],
      ops,
    ),
    /chronological/,
  );
});
test('agent chooses an admitted experiment and resumes from aggregate receipts', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'investigate-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const strategist = chatCompletionModelTurn(async () => ({
    choices: [
      {
        finish_reason: 'stop',
        message: {
          content: JSON.stringify({ experiment: 'a', prediction: 'gain', disproof: 'loss', reason: 'first' }),
        },
      },
    ],
  }));
  const options = {
    directory,
    application: 'shop',
    identity: { revision: 1 },
    goal: 'ask',
    cases,
    strategist,
    student: strategist,
    budget: { maxRollouts: 4, maxProposals: 1, maxModelCalls: 2 },
    experiments: { a: (_, c) => rig().lab.record(c) },
  };
  const { entry } = await investigate(options).next();
  assert.equal(entry.spend.roles.reflection.modelCalls, 1);
  assert.equal(await investigate(options).next(), null);
  assert.deepEqual(
    investigate(options)
      .curriculum('a')
      .map((c) => c.id),
    ['0', '1', '3'],
  );
  const other = investigate({ ...options, application: 'school' }).inventory();
  assert.equal(other.prior.length, 1);
  assert.ok(!JSON.stringify(other.prior).includes('utterance'));
  appendFileSync(join(directory, readdirSync(directory)[0]), 'x');
  assert.throws(() => investigate(options).inventory());
});
test('quoted evidence is token bounded and the helpers also work in virtual applications', async () => {
  assert.equal(bindQuotation('Cartwheel', 'cart'), null);
  assert.equal(bindQuotation('Cask', ''), null);
  assert.deepEqual(bindQuotation('From Café Gate', 'cafe\u0301 gate'), { start: 1, words: ['café', 'gate'] });
  const { shop } = compileAlternatives(
    {
      'entry.ts': "import {bindQuotation} from '@natlang/node'; export const answer=bindQuotation('Blue bag','bag')",
    },
    { shop: {} },
  );
  assert.equal(shop.load('entry.ts').answer.start, 1);
});
test('a later report and two copies of a single source do not change a historical snapshot', () => {
  const rows = [
    { observed: 7, source: 'j', value: 'late' },
    { observed: 2, source: 'i', value: 'newest' },
    { observed: 2, source: 'i', value: 'earlier' },
  ];
  const view = evidenceAt(rows, 3, ({ observed, source }) => ({ key: 'claim', observed, source }));
  assert.equal(view.latest.get('claim').value, 'newest');
  assert.equal(view.history.length, 2);
  assert.equal(view.sources.get('claim').size, 1);
  assert.throws(() => evidenceAt(rows, NaN, () => ({ key: 'x', observed: 1 })), /cutoff/);
});
test('a saved outcome is inadmissible after substitution, tampering or changes of checks', async () => {
  const { lab } = rig(),
    c = cases[0];
  const original = await lab.record(c);
  const changed = await lab.inspect(c, original).replace(0, false);
  assert.throws(() => summarizeTrials([c], [changed]), /original/);
  assert.throws(() => summarizeTrials([c], [{ ...original, checks: { correct: false } }]), /original/);
  const { rows } = summarizeTrials([c], [original]);
  assert.throws(() => compareTrials([c], rows, [{ ...rows[0], checks: { other: true } }]), /identical/);
});
test('an unrestricted model choice cannot run an unregistered experiment', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'investigate-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const strategist = chatCompletionModelTurn(async () => ({
    choices: [
      {
        finish_reason: 'stop',
        message: {
          content: JSON.stringify({ experiment: 'rogue', prediction: 'gain', disproof: 'loss', reason: 'probe' }),
        },
      },
    ],
  }));
  const options = {
    directory,
    application: 'shop',
    identity: { revision: 1 },
    goal: 'ask',
    cases,
    strategist,
    student: strategist,
    budget: { maxRollouts: 4, maxProposals: 1, maxModelCalls: 2 },
    experiments: { a: () => assert.fail() },
  };
  await assert.rejects(investigate(options).next(), /available experiment/);
  assert.throws(() => investigate({ ...options, cases: [{ ...cases[0], split: 'test' }] }), /training/);
});
