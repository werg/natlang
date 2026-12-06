// A scripted reference is not a decision model and cannot invent scored confidence from its expected value.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { replayReference } from '../dist/teacher/curriculum.js';
import { scriptedSuccess } from '../dist/native/decision.js';
import { TOOLS_PROMPT } from '../dist/native/prompt.js';

const record = JSON.parse(readFileSync(new URL('./fixtures/authored-decide-reference.json', import.meta.url), 'utf8'));

test('scriptedSuccess answers a tool-free request with JSON text and a tool-loop request with return_result', () => {
  assert.deepEqual(scriptedSuccess({ tools: [] }, 'keep'), { text: '"keep"', calls: [] });
  assert.deepEqual(scriptedSuccess({ tools: [{ type: 'function' }] }, { a: 1 }),
    { calls: [['return_result', { status: 'success', value: { a: 1 } }]] });
});

test('a reference that calls decide fails without a real scoring model', async () => {
  const { run } = await replayReference(record, TOOLS_PROMPT);
  assert.equal(run.outcome.accepted, false);
  assert.match(JSON.stringify(run.outcome), /decision-model-required/);
});

test('a decision-readout root generates its scripted JSON value when called directly without a scorer', async () => {
  const root = '---\nargs:\n  note: string\nreturns: \'"keep" | "toss"\'\nreadout: decision\n---\nDecide whether note is worth keeping.\n';
  const stage = { version: 'natlang.program/2', id: 'stage-root', kind: 'lambda_source', source: 'fixture', split: 'train',
    source_ids: ['stage-root'], source_groups: ['stage-root'], license: 'test', family: 'fixture',
    semantics: { root: 'judge/keep.nl', files: { 'judge.nl': '---\nargs: {}\nreturns: string\n---\nReturn "x".\n', 'judge/keep.nl': root },
      inputs: { note: 'a receipt for the tax return' }, expected: 'keep', oracle: 'exact' },
    curriculum: { reference: { root: [['return_result', { status: 'success', value: 'keep' }]] } } };
  const { run } = await replayReference(stage, TOOLS_PROMPT);
  assert.equal(run.outcome.accepted, true);
  assert.equal(run.outcome.value, 'keep');
});

test('onTurn never observes a generated replacement for an unscored readout', async () => {
  const turns = [];
  const { run } = await replayReference(record, TOOLS_PROMPT, () => '',
    { onTurn: (request, response) => turns.push({ request, response }) });
  assert.equal(run.outcome.accepted, false);
  assert.ok(turns.length >= 1);
  assert.ok(turns.every(({ request }) => Array.isArray(request.messages) && request.messages.length > 0));
  const readouts = turns.filter(({ request }) => Array.isArray(request.tools) && request.tools.length === 0);
  assert.equal(readouts.length, 0);
  assert.ok(turns.some(({ response }) => response.calls?.length));
});
