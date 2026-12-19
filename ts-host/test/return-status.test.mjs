import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createNatlangRuntime, loadVirtualNatlang, nodePlatform } from '../dist/index.js';

/** Run root.nl with scripted root tool calls; returns each tool result and the call's value. */
async function script(calls, returns = 'string', platform) {
  const results = [];
  let step = 0;
  const model = async request => {
    if (step) results.push(String(request.messages.at(-1).content));
    const call = calls[step++];
    return call ? { calls: [call] } : { calls: [['return_result', { status: 'failed', reason: 'The scripted test has no more calls.' }]] };
  };
  const runtime = createNatlangRuntime({ model, seed: { mode: 'backend' }, ...(platform ? { platform } : {}) });
  const fn = loadVirtualNatlang({ 'root.nl': `---\nargs: {}\nreturns: ${JSON.stringify(returns)}\n---\nSay hello.\n` }, 'root.nl');
  let value;
  try { value = await runtime.run(() => fn()); } catch {}
  return { results, value };
}

test('return_result accepts a complete later record-union arm and rejects a genuinely missing field', async () => {
  const returns = '{ chains: ({ cause: string, invoiceId: string, creditId: string, refundIds: string[] } | { cause: string, creditId: string, refundIds: string[] })[] }';
  const incomplete = { chains: [{ cause: 'credit', creditId: 'C2' }] };
  const complete = { chains: [{ cause: 'invoice', invoiceId: 'I1', creditId: 'C1', refundIds: [] },
    { cause: 'credit', creditId: 'C2', refundIds: ['R1'] }] };
  const { results, value } = await script([
    ['return_result', { status: 'success', value: incomplete }],
    ['return_result', { status: 'success', value: complete }],
  ], returns);
  assert.match(results[0], /return_result needs a complete/);
  assert.deepEqual(value, complete);
});

test('a value sent as blocked or failed gets a one-sentence stop-shape repair without success advice', async () => {
  const { results, value } = await script([
    ['return_result', { status: 'blocked', value: 'hello' }],
    ['return_result', { status: 'failed', value: 'oops' }],
    ['return_result', { status: 'success', value: 'hello' }]]);
  assert.match(results[0], /When status is "blocked", omit value and pass reason: "one sentence explaining what is missing"\./);
  assert.doesNotMatch(results[0], /status "success"/);
  assert.match(results[1], /When status is "failed", omit value and pass reason: "one sentence explaining why the task cannot be completed"\./);
  assert.equal(value, 'hello');
});

test('a blocked call without a value is asked only for its reason', async () => {
  const { results } = await script([['return_result', { status: 'blocked' }]]);
  assert.match(results[0], /saying what is missing/);
  assert.doesNotMatch(results[0], /use status "success"/);
});

test('read_code documents the built-ins of eval, which cannot be edited', async () => {
  const { results } = await script([['read_code', { name: 'nl' }], ['read_code', { name: 'iterateOn' }],
    ['edit_code', { name: 'nl', find: 'a', replace_with: 'b' }]]);
  assert.match(results[0], /^nl: create a natural-language function/);
  assert.match(results[1], /^iterateOn: repeat a step/);
  assert.match(results[2], /nl is built into eval and cannot be changed/);
});

test('read_code says when a name is one of the tools, not a function of the program', async () => {
  const { results } = await script([['read_code', { name: 'compact_history' }], ['read_code', { name: 'read_page' }]]);
  assert.match(results[0], /^Native tool definition \(not program function source\): compact_history/);
  assert.match(results[0], /Invoke this as a separate tool action; it is not callable from eval\./);
  assert.match(results[1], /read_page is a native tool name but is not offered in this call/);
});

test('a result sent under another argument name is told to use value', async () => {
  const { results, value } = await script([
    ['return_result', { status: 'success', verdict: 'hello' }],
    ['return_result', { status: 'success', value: 'hello' }]]);
  assert.equal(results[0].split('\n')[1], 'return_result needs the string itself as its value argument.');
  assert.equal(value, 'hello');
});

test('return_result value rejections render in each wording; the sentence wordings carry no diagnostic code', async () => {
  const { RETURN_ERROR_TEXTS, returnValueRejection, returnErrorText } = await import('../dist/native/return-errors.js');
  const { Reject } = await import('../dist/native/values.js');
  const render = (variant, problem) => new Reject([returnValueRejection(variant, problem, 'Judgment')]).message;
  const misplaced = { kind: 'misplaced', fields: ['verdict'] };
  assert.equal(render('legacy', misplaced), 'value: bad-action, expected a Judgment or a complete typed result already staged in this call');
  assert.equal(render('field', misplaced), 'value: bad-action, expected the result in the value argument (this return_result put it in "verdict")');
  assert.equal(render('sentence', misplaced), 'return_result needs the Judgment itself as its value argument.');
  assert.equal(render('steps', { kind: 'incomplete' }),
    'Call return_result again with status "success" and value set to a complete Judgment, every field filled, or return it from an eval.');
  for (const variant of ['sentence', 'steps'])
    for (const problem of [misplaced, { kind: 'missing' }, { kind: 'incomplete' }])
      assert.doesNotMatch(render(variant, problem), /bad-action|verdict|^value:/);
  assert.deepEqual([...RETURN_ERROR_TEXTS], ['legacy', 'field', 'sentence', 'steps']);
  assert.throws(() => returnErrorText('loud'), /returnErrorText is one of legacy, field, sentence, steps/);
  // The kernel reads no environment: the Node platform supplies NATLANG_RETURN_ERROR_TEXT, and a platform value can set it.
  const previous = process.env.NATLANG_RETURN_ERROR_TEXT;
  process.env.NATLANG_RETURN_ERROR_TEXT = 'steps';
  try {
    const { results, value } = await script([
      ['return_result', { status: 'success', verdict: 'hello' }],
      ['return_result', { status: 'success', value: 'hello' }]]);
    assert.match(results[0], /Call return_result again with status "success" and value set to the string/);
    assert.equal(value, 'hello');
    const legacy = await script([['return_result', { status: 'success', verdict: 'hello' }], ['return_result', { status: 'success', value: 'hello' }]],
      'string', { ...nodePlatform(), returnErrorText: 'legacy' });
    assert.match(legacy.results[0], /value: bad-action/);
  } finally {
    if (previous === undefined) delete process.env.NATLANG_RETURN_ERROR_TEXT; else process.env.NATLANG_RETURN_ERROR_TEXT = previous;
  }
});

test('a structured result sent as JSON or JS-literal text is read as the data it spells out', async () => {
  const returns = '{ facts: string[], count: number }';
  const json = await script([['return_result', { status: 'success', value: '{"facts": ["a", "b"], "count": 2}' }]], returns);
  assert.deepEqual(json.value, { facts: ['a', 'b'], count: 2 });
  const js = await script([['return_result', { status: 'success', value: "{ facts: ['a', \"b\",], count: -2, }" }]], returns);
  assert.deepEqual(js.value, { facts: ['a', 'b'], count: -2 });
  const list = await script([['return_result', { status: 'success', value: "[{ id: 'x' }]" }]], '{ id: string }[]');
  assert.deepEqual(list.value, [{ id: 'x' }]);
});

test('structured-result text that does not check names the fix in one sentence, never running it', async () => {
  const returns = '{ facts: string[] }';
  globalThis.__ranLiteral = false;
  const { results, value } = await script([
    ['return_result', { status: 'success', value: '{ facts: [x] }' }],
    ['return_result', { status: 'success', value: '{ facts: [(() => { globalThis.__ranLiteral = true; return "a"; })()] }' }],
    ['return_result', { status: 'success', value: 'The facts are a and b.' }],
    ['return_result', { status: 'success', value: '{ facts: [1] }' }],
    ['return_result', { status: 'success', value: '{ facts: ["a"], extra: 1 }' }],
    ['return_result', { status: 'success', value: '{ "__proto__": { "facts": ["p"] } }' }],
    ['return_result', { status: 'success', value: { facts: ['a'] } }],
  ], returns);
  const sentence = /return_result needs the \{ facts: string\[\] \} itself as its value argument, written as an object in the arguments rather than as text\./;
  for (const i of [0, 1, 2]) assert.match(results[i], sentence);
  assert.equal(globalThis.__ranLiteral, false);
  assert.match(results[3], /return\/facts\/0: type-mismatch, expected string, got 1/);
  assert.match(results[4], /return\/extra: unknown-field/);
  assert.doesNotMatch(results[5], /Returned/);
  assert.deepEqual(value, { facts: ['a'] });
  delete globalThis.__ranLiteral;
});

test('a string result is still text, even when it reads as a literal', async () => {
  const { value } = await script([['return_result', { status: 'success', value: '{ facts: [1] }' }]], 'string');
  assert.equal(value, '{ facts: [1] }');
});

test('return_result tool schema conditionally forbids value on blocked/failed and requires non-empty reason', async () => {
  const { NativeToolAgent } = await import('../dist/native/agent.js');
  const { parseNativeXmlCalls } = await import('../dist/model/native-xml-calls.js');
  const { session: open } = await import('./support/natlang.mjs');
  const { session } = open({ type: '() => string', instructions: 'Answer.' });
  const tools = new NativeToolAgent(() => ({ calls: [] })).tools(session);
  const ret = tools.find(t => t.function.name === 'return_result');
  assert.ok(Array.isArray(ret.function.parameters.anyOf), 'return_result schema carries conditional anyOf');
  const xml = (args) => `<tool_call>\n<function=return_result>\n${Object.entries(args).map(([k, v]) => `<parameter=${k}>\n${v}\n</parameter>\n`).join('')}</function>\n</tool_call>`;
  // Valid shapes: success with value, success omitting value (staged), blocked/failed with non-empty reason.
  assert.deepEqual(parseNativeXmlCalls(xml({ status: 'success', value: 'ok' }), tools), [['return_result', { status: 'success', value: 'ok' }]]);
  assert.deepEqual(parseNativeXmlCalls(xml({ status: 'success' }), tools), [['return_result', { status: 'success' }]]);
  assert.deepEqual(parseNativeXmlCalls(xml({ status: 'blocked', reason: 'Missing file.' }), tools), [['return_result', { status: 'blocked', reason: 'Missing file.' }]]);
  assert.deepEqual(parseNativeXmlCalls(xml({ status: 'failed', reason: 'Unreachable host.' }), tools), [['return_result', { status: 'failed', reason: 'Unreachable host.' }]]);
  // Invalid shapes: blocked/failed with value, blocked/failed without reason, blocked/failed with empty reason.
  assert.throws(() => parseNativeXmlCalls(xml({ status: 'blocked', value: 'ok' }), tools), /violate declared schema/);
  assert.throws(() => parseNativeXmlCalls(xml({ status: 'blocked', value: 'ok', reason: 'Missing file.' }), tools), /violate declared schema/);
  assert.throws(() => parseNativeXmlCalls(xml({ status: 'failed', value: 'ok' }), tools), /violate declared schema/);
  assert.throws(() => parseNativeXmlCalls(xml({ status: 'blocked' }), tools), /violate declared schema/);
  assert.throws(() => parseNativeXmlCalls(xml({ status: 'blocked', reason: '' }), tools), /violate declared schema/);
});

test('read_code is omitted when codebase, types and skills are empty; offered when any exists; handles types and file paths', async () => {
  const { NativeToolAgent } = await import('../dist/native/agent.js');
  const { Folder } = await import('../dist/index.js');
  const { session: open, ts } = await import('./support/natlang.mjs');
  const agent = new NativeToolAgent(() => ({ calls: [] }));
  const plain = open({ type: '() => string', instructions: 'Answer.' });
  assert.equal(agent.tools(plain.session).some(t => t.function.name === 'read_code'), false);

  const withTypes = open({ type: '() => string', instructions: 'Answer.', types: { Money: '{ amount: number; currency: string }' } });
  assert.equal(agent.tools(withTypes.session).some(t => t.function.name === 'read_code'), true);
  const shownTypes = withTypes.session.apply('read_code', { name: 'types' });
  assert.equal(shownTypes.kind, 'ok');
  assert.match(shownTypes.text, /type Money = \{ amount: number; currency: string \};/);
  const shownTypesTs = withTypes.session.apply('read_code', { name: 'types.ts' });
  assert.equal(shownTypesTs.kind, 'ok');
  assert.match(shownTypesTs.text, /type Money = /);

  const withRepo = open({ type: '() => string', instructions: 'Answer.', codebase: { helper: ts('helper', 'export default function helper(): number { return 1; }') } }, {
    services: { repo: { read: () => 'x', files: () => [] } },
  });
  assert.equal(agent.tools(withRepo.session).some(t => t.function.name === 'read_code'), true);
  const pathErr = withRepo.session.apply('read_code', { name: 'src/app.py' });
  assert.equal(pathErr.kind, 'rejected');
  assert.match(pathErr.text, /Use repo\.read\("src\/app\.py"\) in eval to read data or repository files, and parse or search the returned string in TypeScript inside `eval` rather than printing the whole file\./);

  const folder = Folder.fromFiles({ 'data.json': '{"a":1}' });
  const withFolder = open({ type: '() => string', subtype: 'directory-reducer', instructions: 'Answer.',
    codebase: { helper: ts('helper', 'export default function helper(): number { return 1; }') } });
  withFolder.lam.projectTransaction = await folder.beginTransaction();
  try {
    const folderPathErr = withFolder.session.apply('read_code', { name: 'data.json' });
    assert.equal(folderPathErr.kind, 'rejected');
    assert.match(folderPathErr.text, /Use await folder\.file\("data\.json"\)\.readText\(\) in eval to read data or repository files, and parse or search the returned string in TypeScript inside `eval` rather than printing the whole file\./);
  } finally {
    withFolder.lam.projectTransaction.abort();
  }
});

test('read_page is gated until output is cut off and varying fake IDs still trip repeated_failed_action', async () => {
  const { NativeToolAgent } = await import('../dist/native/agent.js');
  const { session: open } = await import('./support/natlang.mjs');
  const agent = new NativeToolAgent(() => ({ calls: [] }));
  const { session } = open({ type: '() => string', instructions: 'Answer.' });

  assert.equal(agent.tools(session).some(t => t.function.name === 'read_page'), false, 'read_page omitted before any cutoff');
  session.pages.add('x'.repeat(5000), 1000);
  const toolsAfterCut = agent.tools(session).map(t => t.function.name);
  assert.ok(toolsAfterCut.includes('read_page'), 'read_page offered once an output is cut off');
  assert.equal(toolsAfterCut.at(-2), 'read_page', 'read_page sits directly before return_result for prefix cache stability');
  assert.equal(toolsAfterCut.at(-1), 'return_result');

  // Repeating read_page with varying fake IDs when no output was cut off must trip stuck() after 4 attempts.
  let turn = 0;
  const fakeIds = ['missing_a', 'missing_b', 'missing_c', 'missing_d', 'missing_e'];
  const runtime = createNatlangRuntime({
    model: async () => ({ calls: [['read_page', { id: fakeIds[turn++] ?? 'extra', page: 1 }]] }),
  });
  const fn = loadVirtualNatlang({ 'answer.nl': '---\nargs: {}\nreturns: string\n---\nAnswer.\n' }, 'answer.nl');
  await assert.rejects(() => runtime.run(() => fn()), error => {
    assert.match(String(error.message), /repeated_failed_action/);
    assert.match(String(error.message), /No tool output was cut off/);
    assert.equal(turn, 4, 'stopped on the fourth consecutive no-cutoff read_page despite varying IDs');
    return true;
  });
});

test('identical repeated ok tool calls get an early loop-breaker notice on hit 2 and compact huge duplicate outputs', async () => {
  const seenToolContents = [];
  let turn = 0;
  const runtime = createNatlangRuntime({
    model: async (req) => {
      const last = req.messages.at(-1);
      if (last?.role === 'tool') seenToolContents.push(String(last.content ?? ''));
      turn++;
      if (turn <= 2) {
        return { calls: [['eval', { code: 'console.log("A".repeat(2200));' }]] };
      }
      return { calls: [['return_result', { status: 'success', value: 'broke-loop' }]] };
    },
  });
  const fn = loadVirtualNatlang({ 'answer.nl': '---\nargs: {}\nreturns: string\n---\nAnswer.\n' }, 'answer.nl');
  const out = await runtime.run(() => fn());
  assert.equal(out, 'broke-loop');
  assert.equal(seenToolContents.length, 2);
  assert.ok(seenToolContents[0].length > 2000, 'first call keeps full output');
  assert.match(seenToolContents[1], /\[Duplicate tool call \(2x\): identical output \(\d+ chars\) was already returned above/);
  assert.ok(seenToolContents[1].length < 800, 'second identical large output is compacted to break induction copy loops');
});

test('2-turn periodic ok tool cycle receives a loop-breaker notice on the second repetition', async () => {
  const seenToolContents = [];
  let turn = 0;
  const runtime = createNatlangRuntime({
    model: async (req) => {
      const last = req.messages.at(-1);
      if (last?.role === 'tool') seenToolContents.push(String(last.content ?? ''));
      turn++;
      if (turn === 1 || turn === 3) return { calls: [['eval', { code: 'console.log("step-one");' }]] };
      if (turn === 2 || turn === 4) return { calls: [['eval', { code: 'console.log("step-two");' }]] };
      return { calls: [['return_result', { status: 'success', value: 'escaped-cycle' }]] };
    },
  });
  const fn = loadVirtualNatlang({ 'answer.nl': '---\nargs: {}\nreturns: string\n---\nAnswer.\n' }, 'answer.nl');
  const out = await runtime.run(() => fn());
  assert.equal(out, 'escaped-cycle');
  assert.equal(seenToolContents.length, 4);
  assert.match(seenToolContents[2], /\[Duplicate tool call \(2x\):/);
  assert.match(seenToolContents[3], /\[Repeated 2-turn loop:/);
});

test('large tool outputs with identical 400+ char prefix but different tails are never misclassified as duplicates', async () => {
  const seenToolContents = [];
  let turn = 0;
  let runNum = 0;
  const header = 'H'.repeat(600) + '\n';
  const runtime = createNatlangRuntime({
    hostTools: [
      {
        name: 'run_check',
        description: 'Run check.',
        parameters: {},
        execute: async () => `${header}failure-case-${++runNum}\n${'X'.repeat(1200)}`,
      },
    ],
    model: async (req) => {
      const last = req.messages.at(-1);
      if (last?.role === 'tool') seenToolContents.push(String(last.content ?? ''));
      turn++;
      if (turn <= 2) {
        return { calls: [['run_check', {}]] };
      }
      return { calls: [['return_result', { status: 'success', value: 'saw-both-tails' }]] };
    },
  });
  const fn = loadVirtualNatlang({ 'answer.nl': '---\nargs: {}\nreturns: string\n---\nAnswer.\n' }, 'answer.nl');
  const out = await runtime.run(() => fn());
  assert.equal(out, 'saw-both-tails');
  assert.equal(seenToolContents.length, 2);
  assert.doesNotMatch(seenToolContents[1], /\[Duplicate tool call/);
  assert.match(seenToolContents[1], /failure-case-2/);
});

test('duplicate large output compaction preserves turns-left notice and skips truncation after compact_history', async () => {
  const seenToolContents = [];
  let turn = 0;
  const runtime = createNatlangRuntime({
    model: {
      maxTurns: 5,
      driver: async (req) => {
        const last = req.messages.at(-1);
        if (last?.role === 'tool') seenToolContents.push(String(last.content ?? ''));
        turn++;
        if (turn === 1 || turn === 2) {
          return { calls: [['eval', { code: 'console.log("B".repeat(2000));' }]] };
        }
        if (turn === 3) {
          return { calls: [['compact_history', { note: 'Compacted earlier output.' }]] };
        }
        if (turn === 4) {
          return { calls: [['eval', { code: 'console.log("B".repeat(2000));' }]] };
        }
        return { calls: [['return_result', { status: 'success', value: 'preserved-notice-and-reread' }]] };
      },
    },
  });
  const fn = loadVirtualNatlang({ 'answer.nl': '---\nargs: {}\nreturns: string\n---\nAnswer.\n' }, 'answer.nl');
  const out = await runtime.run(() => fn());
  assert.equal(out, 'preserved-notice-and-reread');
  // Turn 2 compacted the duplicate output AND preserved the `[3 turns left...]` notice.
  assert.match(seenToolContents[1], /\[Duplicate tool call \(2x\):/);
  assert.match(seenToolContents[1], /3 turns left in this call/);
  // Turn 4 re-ran after compact_history: full output must NOT be truncated as "already returned above".
  assert.doesNotMatch(seenToolContents[3], /\[Duplicate tool call/);
  assert.ok(seenToolContents[3].length > 1800, 're-read after compaction must keep full output');
});

test('mixed ok/error 2-turn spin cycle repeated 3 times stops with periodic_2_turn_tool_cycle', async () => {
  let turn = 0;
  const runtime = createNatlangRuntime({
    model: async () => {
      turn++;
      if (turn % 2 === 1) return { calls: [['eval', { code: 'console.log("inspect-ok");' }]] };
      return { calls: [['eval', { code: 'throw new Error("boom");' }]] };
    },
  });
  const fn = loadVirtualNatlang({ 'answer.nl': '---\nargs: {}\nreturns: string\n---\nAnswer.\n' }, 'answer.nl');
  await assert.rejects(() => runtime.run(() => fn()), error => {
    assert.match(String(error.message), /repeated_failed_action/);
    assert.match(String(error.message), /2-turn tool cycle repeated 3 times/);
    assert.equal(turn, 6);
    return true;
  });
});
