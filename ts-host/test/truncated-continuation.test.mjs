import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NativeToolAgent, trimDegenerateRepetitionTail } from '../dist/native/agent.js';
import { executeProgram, completedActionProgress } from '../dist/teacher/collector.js';
import { interpreter, lambda } from './support/natlang.mjs';

const truncated = index => ({ calls: [], text: `Synthetic incomplete reply ${index}`, truncated: true,
  completion_tokens: 8, raw_response: { choices: [{ finish_reason: 'length', message: { content: 'partial' } }] } });
const done = { calls: [['return_result', { status: 'success', value: 1 }]], completion_tokens: 1 };
async function runReplies(replies, options) {
  const requests = [];
  const agent = new NativeToolAgent(request => { requests.push(structuredClone(request)); return replies(requests.length); }, options);
  const result = await interpreter({ agent: session => agent.run(session) }).run(lambda({ type: '() => number', instructions: 'Return one.' }));
  return { result, requests };
}

test('completed truncated no-action replies consume the declared repair budget with unchanged recovery text', async () => {
  const { result, requests } = await runReplies(index => truncated(index), { maxFailureRepairs: 1 });
  assert.equal(requests.length, 2);
  assert.equal(result.outcome.kind, 'quiesced');
  assert.match(result.outcome.detail, /^model_incomplete: truncated_without_action/);
  assert.match(requests[1].messages.at(-1).content, /Your reply was cut off .* before any tool call\. Take the next step with one tool call\./);
});

test('executed successful eval resets the no-action failures, malformed proposals cannot', async () => {
  const replies = [truncated(0), { calls: [['eval', { code: 'const computed = 1; computed;' }]], completion_tokens: 1 }, truncated(2), done];
  const good = await runReplies(index => replies[index - 1], { maxFailureRepairs: 1 });
  assert.equal(good.requests.length, 4); assert.equal(good.result.value, 1);
  const bad = await runReplies(index => index === 1 ? truncated(0) : { calls: [['unknown_tool', {}]], completion_tokens: 1 }, { maxFailureRepairs: 1 });
  assert.equal(bad.requests.length, 2); assert.equal(bad.result.outcome.kind, 'quiesced');
  assert.match(bad.result.outcome.detail, /repair limit reached/);
});

test('consecutive truncated no-action replies escalate sampling, disable thinking after 2, and quiesce cleanly on attempt 4', async () => {
  const capped = await runReplies(index => truncated(index), { maxTurns: 8, temperature: 0.1 });
  assert.equal(capped.result.outcome.kind, 'quiesced');
  assert.match(capped.result.outcome.detail, /^model_incomplete: truncated_without_action/);
  assert.equal(capped.requests.length, 4);
  assert.ok(capped.requests[1].temperature >= 0.4, 'recovery turn 1 must escalate temperature >= 0.4');
  assert.equal(capped.requests[1].top_p, 0.95);
  assert.equal(capped.requests[1].thinking, undefined);
  assert.equal(capped.requests[2].thinking, false, 'after 2 consecutive truncated turns thinking must be disabled');
  assert.equal(capped.requests[3].thinking, false);
  const recovered = await runReplies(index => index < 4 ? truncated(index) : done, { maxTurns: 8 });
  assert.equal(recovered.result.value, 1); assert.equal(recovered.requests.length, 4);
  const text = await runReplies(index => index === 1 ? truncated(0) : done, { maxFailureRepairs: 1 });
  assert.equal(text.result.value, 1);
  let release, calls = 0;
  const pending = runReplies(() => { calls++; return new Promise(resolve => { release = () => resolve(done); }); }, { maxFailureRepairs: 0 });
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(calls, 1); release();
  assert.equal((await pending).result.value, 1);
});

test('collector progress receipts come from actual successful execution, excluding rejected proposals', async () => {
  const record = { version: 'natlang.program/2', id: 'synthetic-progress', kind: 'lambda_source', split: 'test',
    source_ids: ['synthetic-progress'], source_groups: ['synthetic-only'], semantics: { root: 'one.nl',
      files: { 'one.nl': '---\nargs: {}\nreturns: number\n---\nReturn one.\n' }, inputs: {}, expected: 1, operation: 'exact' } };
  const receipts = []; let turns = 0;
  const run = await executeProgram(record, async request => {
    receipts.push(completedActionProgress(request.invocation_id)); turns++;
    if (turns === 1) return { calls: [['unknown_tool', {}]], completion_tokens: 1 };
    if (turns === 2) return { calls: [['eval', { code: 'return 1;' }]], completion_tokens: 1 };
    return done;
  }, { rootSeed: 0, runId: 'synthetic-progress-run', maxTurns: 5, contextTokens: 16384 });
  assert.equal(run.outcome.accepted, true); assert.equal(receipts.length, 3);
  assert.equal(receipts[1].successful_actions, receipts[0].successful_actions);
  assert.equal(receipts[2].successful_actions, receipts[1].successful_actions + 1);
  assert.equal(receipts[2].invocation_id, 'synthetic-progress-run');
  assert.equal(completedActionProgress('not-running'), undefined);
});

test('a truncated text-typed call recovers with return_result', async () => {
  const requests = [];
  const agent = new NativeToolAgent(request => { requests.push(structuredClone(request));
    return requests.length === 1 ? truncated(0) : { calls: [['return_result', { status: 'success', value: 'Brief guidance.' }]], completion_tokens: 3 }; }, { maxFailureRepairs: 1 });
  const result = await interpreter({ agent: session => agent.run(session) }).run(lambda({ type: '() => string', instructions: 'Write brief guidance.' }));
  assert.match(requests[1].messages.at(-1).content, /Take the next step with one tool call/);
  assert.equal(result.value, 'Brief guidance.');
});

test('a text-typed call reading an absent function is told to use return_result', async () => {
  const requests = [];
  const agent = new NativeToolAgent(request => { requests.push(structuredClone(request));
    return requests.length === 1 ? { calls: [['read_code', { name: 'assign' }]], completion_tokens: 3 } :
      { calls: [['return_result', { status: 'success', value: 'Brief guidance.' }]], completion_tokens: 3 }; });
  const result = await interpreter({ agent: session => agent.run(session) }).run(lambda({ type: '() => string', instructions: 'Write brief guidance.' }));
  assert.match(JSON.stringify(requests[1].messages.slice(-2)), /no-such-function[^"]*This call returns text: send the text itself as the value of return_result/);
  assert.equal(result.value, 'Brief guidance.');
});

test('truncated zero-action repetition loops trim the degenerate tail before history injection', async () => {
  const loopUnit = 'The user wants me to implement the House class.\n\n';
  const degenerateReasoning = 'Initial analysis of house.js.\n' + loopUnit.repeat(80);
  const trimmed = trimDegenerateRepetitionTail(degenerateReasoning);
  assert.equal(trimmed.trimmed, true);
  assert.ok(trimmed.text.length < 500);
  assert.match(trimmed.text, /Initial analysis of house\.js\./);
  assert.match(trimmed.text, /\[truncated after repetition loop\]$/);
  // Normal non-looping truncated thought stays untouched.
  const normal = trimDegenerateRepetitionTail('Step 1: inspect files. Step 2: check tests. Step 3: edit module.');
  assert.equal(normal.trimmed, false);

  const { result, requests } = await runReplies(index => index === 1 ? ({
    calls: [],
    text: '',
    reasoning: degenerateReasoning,
    truncated: true,
    completion_tokens: 8192,
    raw_response: { choices: [{ finish_reason: 'length', message: { content: '', reasoning_content: degenerateReasoning } }] },
  }) : done, { maxTurns: 4 });
  assert.equal(result.value, 1);
  assert.equal(requests.length, 2);
  const prevAssistant = requests[1].messages.at(-2);
  assert.equal(prevAssistant.role, 'assistant');
  assert.equal(prevAssistant.reasoning_content, undefined, 'looping reasoning_content must be dropped from history so preserved-thinking templates cannot re-prime the loop');
  assert.match(requests[1].messages.at(-1).content, /while repeating itself before any tool call\. Stop repeating and take the next step with one tool call\./);
});
