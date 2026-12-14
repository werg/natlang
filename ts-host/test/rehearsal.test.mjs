import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProgram } from '../dist/package/authoring.js';
import { createNatlangRuntime, chatCompletionModelTurn } from '../dist/index.js';
import { defineRehearsal, guide } from '../dist/optimization/index.js';

test('new projects and live recommendations share the installed guide bodies', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'brief-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const template of ['inbox', 'classifier']) {
    const root = createProgram(join(dir, template), { template });
    for (const [file, audience] of [
      ['AGENTS.md', 'author'],
      ['README.md', 'user'],
    ])
      assert(readFileSync(join(root, file), 'utf8').includes(guide(audience).instructions));
  }
  assert.throws(() => guide('toString'));
  const examples = {
    author: {
      outcome: 'remind',
      state: 'borrower',
      judgments: [],
      exactSteps: [],
      contrasts: [],
      uncertainty: 'why',
      next: 'check',
    },
    developer: {
      observation: 'one failure',
      competingExplanations: [],
      experiment: 'swap',
      repair: 'scope',
      regression: 'ask',
      confirmation: 'fresh',
    },
    user: {
      goal: 'remind',
      example: 'late',
      success: 'sent',
      changedExample: 'returned',
      changedOutcome: 'silent',
      limits: 'private',
      question: '',
    },
  };
  for (const [audience, answer] of Object.entries(examples)) {
    const g = guide(audience);
    const runtime = createNatlangRuntime({
      calls: false,
      model: {
        driver: chatCompletionModelTurn(async (body) => {
          const messages = JSON.stringify(body.messages);
          assert(messages.includes('overdue books'));
          assert(messages.includes('sample observation'));
          assert(messages.includes(g.instructions.slice(0, 35)));
          return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(answer) } }] };
        }),
      },
    });
    try {
      assert.deepEqual(
        await runtime.run(() => g.advise({ goal: 'overdue books', evidence: ['sample observation'] })),
        answer,
      );
    } finally {
      await runtime.close();
    }
  }
});
const seed = { id: 1, paid: false, role: 'reader', secret: 'private' };
const family = {
  group: 'books',
  split: 'train',
  snapshot: seed,
  axes: {
    time: {
      paid: (s) => {
        s.paid = true;
      },
    },
    roles: {
      other: (s) => {
        s.role = 'owner';
      },
    },
  },
};
const spec = {
  identity: 'library/v1',
  families: [family, { group: 'other', split: 'test', snapshot: { ...seed, id: 2 } }],
  observe: ({ secret, ...view }) => view,
  expected: (s) => !s.paid && s.role === 'reader',
  target: (e) => e,
  project: (r) => r.outcome.value,
};
test('forks isolate changes, seal groups and minimize failures among measured subsets', async () => {
  const lab = defineRehearsal(spec);
  assert.equal(lab.cases.length, 2);
  const [base, held] = lab.cases;
  assert.equal(lab.perturb(held).length, 0);
  await assert.rejects(lab.oracle.expected(held.input));
  const forks = lab.perturb(base);
  assert.equal(forks.length, 3);
  assert(!JSON.stringify(forks).includes('private'));
  assert.equal(seed.paid, false);
  assert.equal(seed.role, 'reader');
  for (const fork of forks) {
    assert.equal(await lab.oracle.expected(fork.input), false);
    assert(fork.invariant({}, { outcome: { value: false }, gates: {} }));
  }
  const id = lab.preview().find((x) => x.changes.length === 2).id;
  const replay = await lab.replay(
    id,
    async (input) => {
      assert(!('secret' in input));
      return !input.paid;
    },
    (x) => x,
  );
  assert.deepEqual(
    replay.map((x) => x.changes.length),
    [0, 1, 1, 2],
  );
  assert.equal(replay.filter((r) => !r.passed).length, 1);
  await assert.rejects(
    lab.replay(
      held.id,
      async () => true,
      (x) => x,
    ),
    /training case/,
  );
  const report = lab.report({
    contrasts: forks.map((f) => ({ ...f, status: f.input.paid ? 'failed' : 'unavailable' })),
  });
  assert.deepEqual(report.total, { passed: 0, failed: 2, skipped: 1, unavailable: 1 });
  assert.deepEqual(
    report.minimal.map((f) => f.changes),
    [['time=paid']],
  );
  assert.equal(defineRehearsal({ ...spec, families: [{ ...family, legal: (s) => !s.paid }] }).preview().length, 2);
  assert.throws(() => defineRehearsal({ ...spec, observe: () => 0 }), /same observation/);
  assert.throws(() => defineRehearsal({ ...spec, families: [family, { ...family, split: 'test' }] }), /unique group/);
});
