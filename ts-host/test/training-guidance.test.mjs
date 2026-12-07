import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createNatlangRuntime } from '../dist/index.js';
import { namedCallable } from '../dist/runtime/callable.js';
import { NativeToolAgent, modelTurnsSoFar } from '../dist/native/agent.js';
import { ModelBudget } from '../dist/native/model-budget.js';
import { TrainingGuidance, requestText, consumerText } from '../dist/native/training-guidance.js';
import { loadGuidanceWriter } from '../dist/node-guidance-writer.js';
import { chatCompletionModelTurn } from '../dist/model/chat-completion.js';
import { MemoryNeuraleseStore } from '../dist/native/neuralese-store.js';
import { ModelTurnRecorder, setRecorderSource } from '../dist/native/model-recording.js';
import { interpreter, lambda, nl } from './support/natlang.mjs';
import { nativeStateFixture } from './fixtures/native-state.mjs';
import { createNativeStateFixturePort } from './fixtures/native-state-port.mjs';

const DIR = fileURLToPath(new URL('../../applications/guidance-writer', import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const SELECT_SHA = sha(readFileSync(`${DIR}/selectGuidanceFacts.nl`));
const WRITE_SHA = sha(readFileSync(`${DIR}/writeGuidance.nl`));
const CRISP_SHA = sha('natlang.select-guidance-facts.crisp/1');
const pkg = loadGuidanceWriter(DIR);

const GUIDANCE_TEXT = 'Return "7": ask helper("child-question") and return its answer.';
const custody = { schema: 'natlang.jolt-privileged-custody/1', split: 'train', case_id: 'world-1' };
const FACTS = [
  { id: 'reference_solution:0', kind: 'reference_solution', text: 'A verified reference solution:\n1. eval:\nreturn await helper("child-question")', invocation: null, match: [] },
  { id: 'expected_result:0', kind: 'expected_result', text: 'The verified result of this program is "7".', invocation: null, match: [] },
  { id: 'child_value:0', kind: 'child_value', text: 'The verified answer of this call is "7".', invocation: null, match: ['child-question'] },
  { id: 'attempt_feedback:0', kind: 'attempt_feedback', text: 'Earlier attempt 1 received: the result was not a string.', invocation: 'run-1', match: [] },
  { id: 'attempt_feedback:1', kind: 'attempt_feedback', text: 'Earlier attempt 2 received: the result was late.', invocation: 'someone-else', match: [] },
];

test('the package loads with its exact .nl hashes and crisp identity', () => {
  assert.equal(pkg.selection.sha256, SELECT_SHA);
  assert.equal(pkg.writer.sha256, WRITE_SHA);
  assert.equal(pkg.crispSha256, CRISP_SHA);
  assert.equal(pkg.writer.definition.readout, undefined);
  assert.equal(pkg.writer.definition.returns, 'string');
  assert.equal(pkg.selection.definition.returns, 'string[]');
});

test('visibility mirrors rl/privileged_context.applicable', () => {
  const root = { name: 'run-1', role: 'root', text: 'opening' };
  const child = { name: 'run-1/1', role: 'child', text: 'You are inside this call: helper(q: string): string\nq = "child-question"' };
  const other = { name: 'run-1/2', role: 'child', text: 'q = "other"' };
  const binding = { name: 'skill', role: 'binding', text: 'x' };
  const ids = consumer => pkg.visibleFacts(consumer, FACTS).map(fact => fact.id);
  assert.deepEqual(ids(root), ['reference_solution:0', 'expected_result:0', 'attempt_feedback:0']);
  assert.deepEqual(ids(child), ['child_value:0']);
  assert.deepEqual(ids(other), []);
  assert.deepEqual(ids(binding), ['reference_solution:0', 'expected_result:0']);
  const hindsight = { id: 'fit_hindsight:0', kind: 'fit_hindsight', text: 'h', invocation: null };
  assert.deepEqual(pkg.visibleFacts(other, [hindsight, { ...hindsight, id: 'h1', invocation: 'run-1/2' },
    { ...hindsight, id: 'h2', invocation: 'run-1/3' }]).map(fact => fact.id), ['fit_hindsight:0', 'h1']);
});

test('a child reference matches the inputs a policy child is called on, not the reference wording', () => {
  const fact = { id: 'child_value:0', kind: 'child_value', text: 'The verified answer of this call is "c1".', invocation: null,
    match: ['d81028_evidence_94_0', 'Primary decision:'] };
  const quoted = { ...fact, id: 'child_value:1', match: ['Is message an unsolicited promotion', '"M1"'] };
  const wording = { ...fact, id: 'child_value:2', match: ['An iterative process'] };
  const own = { name: 'run-1/1', role: 'child', text: 'You are inside this call: nl@eval:2(item: Item): Decision\n' +
    'type Decision = "c0" | "c1";\nDecide whether item meets policy.\nitem = { id: "d81028_evidence_94_0" }\nmessage = { id: "M1" }' };
  assert.deepEqual(pkg.visibleFacts(own, [fact, quoted, wording]).map(f => f.id), ['child_value:0', 'child_value:1']);
  assert.deepEqual(pkg.visibleFacts({ ...own, text: 'item = { id: "d81028_evidence_94_1" }' }, [fact, quoted]), []);
  // The answer must fit the child's declared result: a catalog key never guides a yes/no or an untyped child.
  const yesNo = { ...own, text: own.text.replace('): Decision', '): boolean') };
  const untyped = { ...own, text: own.text.replace('): Decision', '): unknown') };
  assert.deepEqual(pkg.visibleFacts(yesNo, [fact]), []);
  assert.deepEqual(pkg.visibleFacts(untyped, [fact]), []);
  const blocked = { ...fact, id: 'child_value:3', text: 'The verified outcome of this call is return_result with status "blocked": x.' };
  assert.deepEqual(pkg.visibleFacts(untyped, [blocked]).map(f => f.id), ['child_value:3']);
});

test('crisp selection orders by kind and drops an ambiguous child match', () => {
  const root = { name: 'run-1', role: 'root', text: '' };
  const facts = [...FACTS, { id: 'fit_hindsight:0', kind: 'fit_hindsight', text: 'h' },
    { id: 'decisive:0', kind: 'decisive', text: 'd' }, { id: 'expected_stop:0', kind: 'expected_stop', text: 's' }];
  assert.deepEqual(pkg.crispSelection(root, pkg.visibleFacts(root, facts), 512),
    ['expected_result:0', 'expected_stop:0', 'reference_solution:0', 'attempt_feedback:0', 'decisive:0', 'fit_hindsight:0']);
  const child = { name: 'c', role: 'child', text: 'child-question' };
  const second = { ...FACTS[2], id: 'child_value:1', text: 'The verified answer of this call is "8".' };
  const feedback = { ...FACTS[3], invocation: null };
  assert.deepEqual(pkg.crispSelection(child, [feedback, FACTS[2]], 512), ['child_value:0', 'attempt_feedback:0']);
  assert.deepEqual(pkg.crispSelection(child, [FACTS[2], second, feedback], 512), ['attempt_feedback:0']);
  assert.deepEqual(pkg.crispSelection(child, [FACTS[2], { ...FACTS[2], id: 'child_value:1' }], 512), ['child_value:0', 'child_value:1']);
});

test('requestText is the engine\'s visibility text: string contents joined by newlines', () => {
  assert.equal(requestText([{ role: 'system', content: 'a' }, { role: 'user', content: [{ type: 'text', text: 'x' }] },
    { role: 'tool', content: 'b' }, null]), 'a\nb');
});

test('training guidance travels on the wire only to a native server', async () => {
  const bodies = [];
  const transport = async body => { bodies.push(body); return { choices: [{ message: { role: 'assistant', content: 'ok' } }] }; };
  const request = { messages: [{ role: 'user', content: 'x' }], tools: [], seed: null, max_tokens: 8,
    privileged_context: { schema: 'natlang.guidance-request/1' }, guidance_policy: { function: 'writeGuidance', sha256: 'a' } };
  await chatCompletionModelTurn(transport, { adapters: true })(request);
  assert.deepEqual(bodies[0].x_natlang_privileged_context, { schema: 'natlang.guidance-request/1' });
  assert.deepEqual(bodies[0].x_natlang_guidance_policy, { function: 'writeGuidance', sha256: 'a' });
  await assert.rejects(chatCompletionModelTurn(transport, {})(request), /training-guidance-unavailable/);
});

/**
 * One episode: the root calls helper("child-question") in its first turn and returns in its second; helper answers in
 * one turn. The fake driver answers the guidance policy's calls by their `guidance_policy`.
 */
async function episode({ role = 'teacher', selection, select = ids => ids, writer = 'write', writerSetting, trajectory, hints = [HINT_TEXT],
  guidances = [GUIDANCE_TEXT], withheld } = {}) {
  const store = new MemoryNeuraleseStore(), artifact = await store.putNativeState(nativeStateFixture());
  const writes = [];
  const fixturePort = createNativeStateFixturePort(store);
  const port = { dialect: fixturePort.dialect, async write(text, options) { writes.push({ text, options }); return fixturePort.write(text, options); } };
  const neuralese = { store, dialect: 'native-state/fixture', port };
  const requests = [];
  let hintTurns = 0, guidanceTurns = 0;
  const driver = Object.assign(async request => {
    requests.push(structuredClone(request));
    const policy = request.guidance_policy?.function;
    if (policy === 'selectGuidanceFacts') {
      const shown = requestText(request.messages);
      const visible = FACTS.map(fact => fact.id).filter(id => shown.includes(JSON.stringify(id)));
      return { calls: [['return_result', { status: 'success', value: select(visible) }]] };
    }
    if (policy === 'writeHint') return { calls: [['return_result', { status: 'success', value: hints[Math.min(hintTurns++, hints.length - 1)] }]] };
    if (policy === 'writeGuidance') {
      if (writer === 'fail') return { calls: [['return_result', { status: 'failed', reason: 'The writer could not write.' }]] };
      return { calls: [['return_result', { status: 'success', value: guidances[Math.min(guidanceTurns++, guidances.length - 1)] }]] };
    }
    const opening = String(request.messages[1]?.content ?? '');
    if (opening.includes('Answer q.')) return { calls: [['return_result', { status: 'success', value: '7' }]] };
    if (modelTurnsSoFar(request.messages) === 0)
      return { calls: [['eval', { code: 'const answer = await helper("child-question");' }]] };
    return { calls: [['return_result', { status: 'success', value: '7' }]] };
  }, { neuralese: true });
  const run = { schema: 'natlang.guidance-run/1', role, custody, facts: FACTS, ...(selection ? { selection } : {}),
    ...(writerSetting ? { writer: writerSetting } : {}), ...(trajectory ? { trajectory } : {}), ...(withheld ? { withheld } : {}) };
  const guidance = new TrainingGuidance(run, pkg);
  const agent = new NativeToolAgent(driver, { maxTurns: 6, neuralese, trainingGuidance: guidance });
  const recorder = new ModelTurnRecorder();
  setRecorderSource(() => recorder);
  const traces = [];
  let result;
  try {
    const runtime = interpreter({ runId: 'run-1', calls: false, neuralese, agent: session => {
      traces.push(session.runtime.trace);
      return agent.run(session);
    } });
    result = await runtime.run(lambda({ type: '() => string', instructions: 'Ask the helper.',
      codebase: { helper: nl('helper', { args: { q: 'string' }, returns: 'string', instructions: 'Answer q.' }) } }));
  } finally { setRecorderSource(() => undefined); }
  return { result, requests, recorder, artifact, traces, writes, store };
}

const consumerTurns = requests => requests.filter(request => !request.guidance_policy);
const policyTurns = (requests, name) => requests.filter(request => request.guidance_policy?.function === name);

const HINT_SHA = sha(readFileSync(`${DIR}/writeHint.nl`));
const HINT_TEXT = '1. Ask helper("child-question"). 2. Return its answer.';
const TRAJECTORY = { call: 'tau-root', function: 'askHelper', role: 'root', prompt: 'Ask the helper (verified run).',
  steps: [{ turn: 0, tool: 'eval', code: 'const answer = await helper("child-question");', arguments: {}, status: 'ok', output: '"7"' },
    { turn: 1, tool: 'return_result', arguments: { value: '7' }, status: 'ok', output: '' }],
  result: { status: 'success' }, children: [] };

test('a teacher with a verified run gets writeHint\'s hint at its root and fact guidance in its children', async () => {
  const { result, requests, recorder, writes } = await episode({ trajectory: TRAJECTORY });
  assert.equal(result.outcome.kind, 'done', result.outcome.detail);
  const hints = policyTurns(requests, 'writeHint');
  assert.equal(hints.length, 1);
  assert.equal(policyTurns(requests, 'writeGuidance').length, 1, 'the child call keeps fact guidance');
  assert.equal(hints[0].guidance_policy.sha256, HINT_SHA);
  const hintPrompt = requestText(hints[0].messages);
  assert.ok(hintPrompt.includes('Ask the helper (verified run).'), 'the run is the writer\'s input value');
  assert.ok(hintPrompt.includes('return_result'), 'the overview lists the run\'s steps');
  assert.equal(writes.filter(write => write.text === HINT_TEXT).length, 1);
  const root = consumerTurns(requests).filter(request => request.invocation_id === 'run-1');
  assert.deepEqual(root[0].privileged_context.writer, { function: 'writeHint', sha256: HINT_SHA });
  assert.equal(root[0].privileged_context.mode, 'import');
  const node = recorder.graphNodes.get(root[0].privileged_context.state.source_occurrence);
  assert.ok(node.turn.startsWith(hints[0].invocation_id), 'the state is the hint writer\'s own text');
});

test('a hint that copies a produced value, echoes the signature or overruns its budget is sent back with one sentence', async () => {
  const { checkHint } = pkg;
  const tau = { ...TRAJECTORY, steps: [{ turn: 0, tool: 'read_file', arguments: { path: 'a.md' }, status: 'ok', output: 'Milk: 27.5' },
    { turn: 1, tool: 'eval', code: 'x', arguments: {}, status: 'ok', output: 'C-101: 27.5 -> 28.0 <<cut off: 3 of 9 items not shown>>' },
    { turn: 2, tool: 'return_result', arguments: { value: 5 }, status: 'ok', output: '' }] };
  assert.equal(checkHint('1. Read a.md; add the change to Milk 27.5.\n2. Count the changed records.', tau), undefined);
  assert.match(checkHint('Return 5.', tau), /gives 5, which execution produced/);
  assert.match(checkHint('Set C-101 to 28.0.', tau), /gives 28/);
  assert.equal(checkHint('Skip 3 and 9 of them.', tau), undefined, 'cut-off notes are not values of the run');
  assert.match(checkHint('writeHint(consumer): string\nRead a.md.', tau), /without this function's name or signature/);
  assert.match(checkHint('x'.repeat(300), tau), /over its 64-token limit/);
  const { result, requests, writes } = await episode({ trajectory: TRAJECTORY, hints: ['Return "7" at once.', HINT_TEXT] });
  assert.equal(result.outcome.kind, 'done', result.outcome.detail);
  const turns = policyTurns(requests, 'writeHint');
  assert.equal(turns.length, 2);
  assert.ok(requestText(turns[1].messages).includes('hint-rejected: The hint gives 7, which execution produced'));
  assert.equal(writes.filter(write => write.text === HINT_TEXT).length, 1, 'the accepted hint is the state');
});

test('written guidance that gives a withheld answer value is sent back with one sentence', async () => {
  const { checkGuidance } = pkg;
  assert.equal(checkGuidance('Ask helper("child-question") and return what it says.', ['7']), undefined);
  assert.match(checkGuidance('Return "7": ask the helper.', ['7']), /gives 1 value of the call's result/);
  assert.match(checkGuidance('The draft contradicts the claim. Return FAIL.', ['fail']), /gives 1 value/);
  assert.equal(checkGuidance('Note each failure.', ['fail']), undefined, 'a whole word, not a part of one');
  assert.equal(checkGuidance('1. Read a.md\n2. Count rows.', ['2']), undefined, 'list markers are not values');
  assert.equal(checkGuidance('Return "7".', []), undefined, 'nothing withheld: no check');
  const accepted = 'Ask helper("child-question") and return its answer as given.';
  const { result, requests, writes } = await episode({ withheld: ['7'], guidances: [GUIDANCE_TEXT, accepted] });
  assert.equal(result.outcome.kind, 'done', result.outcome.detail);
  const turns = policyTurns(requests, 'writeGuidance');
  assert.ok(turns.length >= 2);
  assert.ok(requestText(turns[1].messages).includes('hint-rejected: The guidance gives 1 value'));
  assert.ok(writes.some(write => write.text === accepted) && !writes.some(write => write.text === GUIDANCE_TEXT));
  const run = { schema: 'natlang.guidance-run/1', role: 'teacher', custody, facts: FACTS };
  assert.throws(() => new TrainingGuidance({ ...run, withheld: [''] }, pkg), /withheld is a list of nonempty strings/);
});

test('a hindsight trajectory is refused for students and in the wrong shape', () => {
  const run = { schema: 'natlang.guidance-run/1', role: 'student', custody, facts: FACTS, trajectory: TRAJECTORY };
  assert.throws(() => new TrainingGuidance(run, pkg), /teacher attempts only/);
  assert.throws(() => new TrainingGuidance({ ...run, role: 'teacher', trajectory: { call: 'x' } }, pkg), /TrajectoryCall/);
});


test('each consumer\'s first turn runs selection then the writer; every consumer turn carries the exact request', async () => {
  const { result, requests, recorder, artifact } = await episode();
  assert.equal(result.outcome.kind, 'done', result.outcome.detail);
  const consumers = consumerTurns(requests);
  const root = consumers.filter(request => request.invocation_id === 'run-1');
  const child = consumers.filter(request => request.invocation_id !== 'run-1');
  assert.equal(root.length, 2);
  assert.equal(child.length, 1);
  // Two consumers, one selection and one writer each: later root turns reuse the cached state.
  assert.equal(policyTurns(requests, 'selectGuidanceFacts').length, 2);
  assert.equal(policyTurns(requests, 'writeGuidance').length, 2);
  // Order: selection, writer, then the consumer's first turn.
  const firstRoot = requests.indexOf(requests.find(request => request.invocation_id === 'run-1'));
  assert.deepEqual(requests.slice(0, 2).map(request => request.guidance_policy?.function), ['selectGuidanceFacts', 'writeGuidance']);
  assert.equal(firstRoot, 2);
  for (const request of requests.filter(request => request.guidance_policy)) {
    assert.equal(request.privileged_context, undefined, 'policy calls get no guidance');
    assert.equal(request.guidance_policy.sha256, request.guidance_policy.function === 'writeGuidance' ? WRITE_SHA : SELECT_SHA);
    assert.notEqual(request.invocation_id, 'run-1');
  }
  const writeTurn = policyTurns(requests, 'writeGuidance')[0];
  assert.equal(writeTurn.template, undefined, 'the writer is an ordinary text call');
  // The writer's own prompt carries every selected fact verbatim (rl/privileged_context.writer_saw).
  const writerText = requestText(writeTurn.messages);
  for (const fact of FACTS.slice(0, 2)) assert.ok(writerText.includes(fact.text), fact.id);
  const blockWrite = [...recorder.graphNodes.values()].find(node => node.kind === 'block_write' &&
    node.source_kind === 'typed-text-result' && node.turn.startsWith(writeTurn.invocation_id));
  assert.ok(blockWrite, 'the recorder holds the writer\'s producer write');
  const state = { id: blockWrite.block, source_occurrence: blockWrite.node };
  const rootRequest = { schema: 'natlang.guidance-request/2', invocation: { name: 'run-1', role: 'root' }, mode: 'import',
    custody, facts: [FACTS[0], FACTS[1], FACTS[3]], selection: { implementation: 'nl', sha256: SELECT_SHA },
    writer: { function: 'writeGuidance', sha256: WRITE_SHA }, state,
    message: { role: 'system', content: [{ type: 'text', text: 'Approach for this call:\n' }, { type: 'native_state', ...state }] } };
  for (const request of root) assert.deepEqual(request.privileged_context, rootRequest);
  assert.deepEqual(child[0].privileged_context.invocation, { name: child[0].invocation_id, role: 'child' });
  assert.deepEqual(child[0].privileged_context.facts, [FACTS[2]]);
  assert.equal(child[0].privileged_context.mode, 'import');
  // The policy calls are graph nodes of the same episode: their model turns are recorded with the consumer's.
  const turnCalls = new Set([...recorder.graphNodes.values()].filter(node => node.kind === 'model_turn').map(node => node.call_id));
  for (const request of requests) assert.ok(turnCalls.has(request.invocation_id), `recorded turn of ${request.invocation_id}`);
});

test('the writer answers in plain text and the configured writer materializes that exact text as native state', async () => {
  const { result, requests, recorder, writes } = await episode();
  assert.equal(result.outcome.kind, 'done', result.outcome.detail);
  const writeTurns = policyTurns(requests, 'writeGuidance');
  assert.equal(writeTurns.length, 2);
  for (const turn of writeTurns) assert.equal(turn.template, undefined, 'an ordinary call: no forced producer span or value');
  const writerPrompt = JSON.stringify(writeTurns[0].messages);
  assert.equal(writerPrompt.split('You are running one call of a natural-language function').length - 1, 1,
    'the consumer system prompt is not repeated inside the writer argument');
  assert.equal(writes.filter(write => write.text === GUIDANCE_TEXT).length, 2);
  for (const write of writes) assert.equal(write.options.producer.source_kind, 'typed-text-result');
  const root = consumerTurns(requests).filter(request => request.invocation_id === 'run-1');
  const state = root[0].privileged_context.state;
  assert.equal(root[0].privileged_context.mode, 'import');
  const node = recorder.graphNodes.get(state.source_occurrence);
  assert.equal(node.kind, 'block_write');
  assert.equal(node.source_kind, 'typed-text-result');
  assert.match(node.turn, /#turn\d+$/);
  assert.ok(node.turn.startsWith(writeTurns[0].invocation_id), 'bound to the writer\'s own final turn');
});

test('consumerText drops the shared system prompt', () => {
  assert.equal(consumerText([{ role: 'system', content: 'sys' }, { role: 'user', content: 'open' }, { role: 'tool', content: 'b' }]), 'open\nb');
  assert.equal(consumerText([{ role: 'system', content: 'sys' }]), 'sys');
});

test('a student writes guidance without importing it', async () => {
  const { requests } = await episode({ role: 'student' });
  for (const request of consumerTurns(requests)) assert.equal(request.privileged_context.mode, 'write-only');
  assert.equal(policyTurns(requests, 'writeGuidance').length, 2);
});

test('a failed writer gives a teacher the selected facts as text and records them for a student\'s twin', async () => {
  const teacher = await episode({ writer: 'fail' });
  assert.equal(teacher.result.outcome.kind, 'done', teacher.result.outcome.detail);
  const root = consumerTurns(teacher.requests).find(request => request.invocation_id === 'run-1').privileged_context;
  assert.equal(root.mode, 'text');
  // The guidance turn is one system message: the text header and the packed facts.
  assert.deepEqual(root.message, { role: 'system',
    content: ['Verified reference for this call (training only):', ...root.facts.map(fact => fact.text)].join('\n\n') });
  assert.match(root.fallback, /^writeGuidance failed: /);
  assert.equal(root.writer, undefined);
  assert.equal(root.state, undefined);
  assert.deepEqual(root.facts.map(fact => fact.id), ['reference_solution:0', 'expected_result:0', 'attempt_feedback:0']);
  const student = await episode({ role: 'student', writer: 'fail' });
  assert.equal(student.result.outcome.kind, 'done', student.result.outcome.detail);
  const studentRoot = consumerTurns(student.requests).find(request => request.invocation_id === 'run-1').privileged_context;
  assert.equal(studentRoot.mode, 'text-twin');
  assert.match(studentRoot.fallback, /^writeGuidance failed: /);
  assert.equal(studentRoot.state, undefined);
  const events = student.traces.flatMap(trace => trace.events).filter(event => event.kind === 'training_guidance');
  assert.ok(events.some(event => event.phase === 'text_fallback' && event.mode === 'text-twin' && /writeGuidance failed/.test(event.reason)));
});

test('an invalid natural-language selection falls back to crisp and records it', async () => {
  const { requests, traces } = await episode({ select: () => ['not-a-fact'] });
  const root = consumerTurns(requests).find(request => request.invocation_id === 'run-1').privileged_context;
  assert.deepEqual(root.selection, { implementation: 'crisp', sha256: CRISP_SHA });
  assert.deepEqual(root.facts.map(fact => fact.id), ['expected_result:0', 'reference_solution:0', 'attempt_feedback:0']);
  const events = traces.flatMap(trace => trace.events).filter(event => event.kind === 'training_guidance');
  assert.ok(events.some(event => event.phase === 'selection_fallback' && /distinct ids/.test(event.reason)));
  // A crisp setting runs no selection call at all.
  const crisp = await episode({ selection: 'crisp' });
  assert.equal(policyTurns(crisp.requests, 'selectGuidanceFacts').length, 0);
  assert.equal(consumerTurns(crisp.requests)[0].privileged_context.selection.implementation, 'crisp');
});

test('writer: off is the text baseline: no writer call, teacher text, the student\'s same text recorded for its twin', async () => {
  const teacher = await episode({ writerSetting: 'off', selection: 'crisp' });
  assert.equal(policyTurns(teacher.requests, 'writeGuidance').length, 0);
  assert.equal(policyTurns(teacher.requests, 'selectGuidanceFacts').length, 0);
  for (const request of consumerTurns(teacher.requests)) {
    assert.equal(request.privileged_context.mode, 'text');
    assert.equal(request.privileged_context.fallback, 'writer disabled by run setting');
  }
  // The student gets the exact request a teacher gets (same crisp selection, facts and custody) in mode text-twin:
  // the engine renders and records the turn for the OPSD twin and inserts nothing into the student's prompt.
  const student = await episode({ role: 'student', writerSetting: 'off', selection: 'crisp' });
  assert.equal(student.requests.filter(request => request.guidance_policy).length, 0);
  const teacherTurns = consumerTurns(teacher.requests), studentTurns = consumerTurns(student.requests);
  assert.equal(studentTurns.length, teacherTurns.length);
  // Child call ids are fresh per episode; everything else (role, facts, selection, custody, reason) is identical.
  const sameCall = (context) => ({ ...context, invocation: { ...context.invocation, name: context.invocation.role === 'root' ? context.invocation.name : 'child' } });
  for (const [index, request] of studentTurns.entries())
    assert.deepEqual(sameCall(request.privileged_context), sameCall({ ...teacherTurns[index].privileged_context, mode: 'text-twin' }));
});

test('writeGuidance is return-only, capped at 3 turns, and exempt from consumer ModelBudget', async () => {
  assert.deepEqual(pkg.writer.definition.budget, { maxTurns: 3 });
  const store = new MemoryNeuraleseStore();
  const fixturePort = createNativeStateFixturePort(store);
  const port = { dialect: fixturePort.dialect, forcedText: true, write: (text, opts) => fixturePort.write(text, opts) };
  const neuralese = { store, dialect: 'native-state/fixture', port };
  const requests = [];
  const driver = Object.assign(async request => {
    requests.push(structuredClone(request));
    const policy = request.guidance_policy?.function;
    if (policy === 'selectGuidanceFacts') {
      const shown = requestText(request.messages);
      const visible = FACTS.map(fact => fact.id).filter(id => shown.includes(JSON.stringify(id)));
      return { calls: [['return_result', { status: 'success', value: visible }]] };
    }
    if (policy === 'writeGuidance') {
      // Simulate a confused writer trying to call eval on every turn: must be rejected and capped at 3 turns.
      return { calls: [['eval', { code: 'inspect_hop_1()' }]] };
    }
    const opening = String(request.messages[1]?.content ?? '');
    if (opening.includes('Answer q.')) return { calls: [['return_result', { status: 'success', value: '7' }]] };
    if (modelTurnsSoFar(request.messages) === 0)
      return { calls: [['eval', { code: 'const answer = await helper("child-question");' }]] };
    return { calls: [['return_result', { status: 'success', value: '7' }]] };
  }, { neuralese: true });
  const run = { schema: 'natlang.guidance-run/1', role: 'teacher', custody, facts: FACTS };
  const guidance = new TrainingGuidance(run, pkg);
  // Tight consumer budget: exactly 3 requests for the 3 consumer turns (2 root + 1 child).
  // Policy calls (selectGuidanceFacts + 3 capped writeGuidance turns each) must NOT debit it!
  const modelBudget = new ModelBudget(3);
  const agent = new NativeToolAgent(driver, { maxTurns: 40, modelBudget, neuralese, trainingGuidance: guidance });
  const runtime = interpreter({ runId: 'run-1', calls: false, neuralese, agent: session => agent.run(session) });
  const result = await runtime.run(lambda({ type: '() => string', instructions: 'Ask the helper.',
    codebase: { helper: nl('helper', { args: { q: 'string' }, returns: 'string', instructions: 'Answer q.' }) } }));
  assert.equal(result.outcome.kind, 'done', result.outcome.detail);
  assert.equal(modelBudget.usage().requests, 3, 'only the 3 consumer turns debit ModelBudget');
  const writeTurns = policyTurns(requests, 'writeGuidance');
  assert.equal(writeTurns.length, 6, 'each of the 2 writeGuidance calls is capped at 3 turns');
  for (const turn of writeTurns) {
    assert.deepEqual(turn.tools.map(t => t.function.name), ['return_result'], 'writeGuidance offers only return_result');
  }
  assert.ok(requestText(writeTurns[1].messages).includes('withheld'), 'stray eval call gets a teaching error');
  const root = consumerTurns(requests).find(request => request.invocation_id === 'run-1');
  assert.equal(root.privileged_context.mode, 'text', 'capped writer falls back cleanly to text guidance');
});

test('operator view turns inside writeGuidance carry guidance_policy and do not debit ModelBudget', async () => {
  const store = new MemoryNeuraleseStore();
  const fixturePort = createNativeStateFixturePort(store);
  const capture = async () => store.putNativeState(nativeStateFixture());
  const port = { dialect: fixturePort.dialect, forcedText: true, write: (text, opts) => fixturePort.write(text, opts) };
  const neuralese = { store, dialect: 'native-state/fixture', port, capture, compaction: 'nl' };
  const requests = [];
  const driver = Object.assign(async request => {
    requests.push(structuredClone(request));
    if (String(request.invocation_id ?? '').includes('#operator-')) {
      return { text: 'Compacted summary of large consumer prompt.', completion_tokens: 8,
        raw_response: { x_natlang_rl_capture: { prompt: [{ kind: 'tokens', token_ids: [1, 2] }],
          samples: [{ token_id: 3, logp: -0.1, input_role: 'ordinary' }] } } };
    }
    const policy = request.guidance_policy?.function;
    if (policy === 'writeGuidance') {
      return { calls: [['return_result', { status: 'success', value: '1. Read the inputs and return "ok".' }]] };
    }
    return { calls: [['return_result', { status: 'success', value: 'ok' }]] };
  }, { neuralese: true });
  const run = { schema: 'natlang.guidance-run/1', role: 'teacher', custody, facts: FACTS, selection: 'crisp' };
  const guidance = new TrainingGuidance(run, pkg);
  // Consumer takes 1 turn; budget of 1 must NOT be exhausted by writeGuidance or its #operator- view turn.
  const modelBudget = new ModelBudget(1);
  const agent = new NativeToolAgent(driver, { maxTurns: 6, modelBudget, neuralese, trainingGuidance: guidance, compactionChars: 800 });
  const runtime = interpreter({ runId: 'run-1', calls: false, neuralese, agent: session => agent.run(session) });
  // Large instructions make writeGuidance's `consumer` argument exceed SCOPE_VALUE_CHARS (4096), triggering compact-params.
  const longInstructions = 'Inspect every clause carefully and return "ok". ' + 'Clause details for this task. '.repeat(200);
  const result = await runtime.run(lambda({ type: '() => string', instructions: longInstructions }));
  assert.equal(result.outcome.kind, 'done', result.outcome.detail);
  const operatorTurns = requests.filter(r => String(r.invocation_id ?? '').includes('#operator-'));
  assert.ok(operatorTurns.length >= 1, 'large consumer argument triggers a view operator turn inside writeGuidance');
  for (const op of operatorTurns) {
    assert.deepEqual(op.guidance_policy, { function: 'writeGuidance', sha256: WRITE_SHA },
      'operator turn inside writeGuidance is flagged with writeGuidance guidance_policy');
  }
  assert.equal(modelBudget.usage().requests, 1, 'neither writeGuidance nor its operator turn debits ModelBudget');
  assert.equal(consumerTurns(requests).length, 1, 'no operator turn leaks into consumerTurns');
});

test('kernel task.modelBudget and writeNeuraleseText exempt training guidance policy calls', async () => {
  const store = new MemoryNeuraleseStore();
  const fixturePort = createNativeStateFixturePort(store);
  const port = { dialect: fixturePort.dialect, forcedText: true, write: (text, opts) => fixturePort.write(text, opts) };
  const neuralese = { store, dialect: 'native-state/fixture', port };
  const requests = [];
  const driver = Object.assign(async request => {
    requests.push(structuredClone(request));
    if (request.guidance_policy?.function === 'writeGuidance') {
      return { calls: [['return_result', { status: 'success', value: '1. Return "ok".' }]] };
    }
    return { calls: [['return_result', { status: 'success', value: 'ok' }]] };
  }, { neuralese: true });
  const run = { schema: 'natlang.guidance-run/1', role: 'teacher', custody, facts: FACTS, selection: 'crisp' };
  const guidance = new TrainingGuidance(run, pkg);
  const taskBudget = new ModelBudget(1);
  const agent = new NativeToolAgent(driver, { maxTurns: 6, modelBudget: taskBudget, neuralese, trainingGuidance: guidance });
  const rt = createNatlangRuntime({
    model: { driver },
    agent: session => agent.run(session),
    neuralese,
    limits: { maxModelRequests: 1 },
    calls: false,
  });
  const solve = namedCallable('solve', nl('solve', { returns: 'string', instructions: 'Return "ok".' }));
  const value = await rt.run(() => solve());
  assert.equal(value, 'ok');
  assert.equal(policyTurns(requests, 'writeGuidance').length, 1);
  assert.equal(consumerTurns(requests).length, 1);
  assert.equal(consumerTurns(requests)[0].privileged_context.mode, 'import',
    'writeNeuraleseText materialized guidance without exhausting task.modelBudget(1)');
});
