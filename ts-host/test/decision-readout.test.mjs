import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createNatlangRuntime, decide, loadVirtualNatlang } from '../dist/index.js';
import { finiteValues, softmax } from '../dist/native/decision.js';
import { parseType, TypeEnv } from '../dist/native/types.js';
import { promptLogprobDecider } from '../dist/model/chat-completion.js';
import { currentFrame } from '../dist/runtime/context.js';
import { decideInFrame } from '../dist/runtime/runtime.js';

test('finite result types list their values; open types are not finite', () => {
  const env = new TypeEnv({ Verdict: parseType('"knight" | "knave"') });
  assert.deepEqual(finiteValues(parseType('Verdict | null'), env), ['knight', 'knave', null]);
  assert.deepEqual(finiteValues(parseType('boolean'), env), [true, false]);
  assert.deepEqual(finiteValues(parseType('1 | 2 | 3 | 2'), env), [1, 2, 3]);
  assert.equal(finiteValues(parseType('string'), env), null);
  assert.equal(finiteValues(parseType('"a" | number'), env), null);
  assert.deepEqual(parseType('\n  | /** a */ { op: "a" }\n  | { op: "b" }'), parseType('{ op: "a" } | { op: "b" }'), 'a leading | as in TypeScript');
  assert.deepEqual(softmax([Math.log(1), Math.log(3)]).map(p => +p.toFixed(6)), [0.25, 0.75]);
});

test('the prompt-logprob decider scores where the options differ, through the end of message', async () => {
  const bodies = [];
  const row = (id, logprob) => ({ [id]: { logprob, rank: 1 } });
  const transport = async body => {
    bodies.push(body);
    const reply = body.messages.at(-1).content;
    // Shared prompt tokens get different (noisy) scores per request: they must not count.
    const shared = [null, row('1', reply === '"yes"' ? -0.5 : -0.9), row('2', -0.1)];
    const own = reply === '"yes"' ? [row('10', -0.2), row('99', -0.1)] : [row('11', -2), row('12', -1), row('99', -0.1)];
    return { prompt_logprobs: [...shared, ...own] };
  };
  const decide = promptLogprobDecider(transport, { request: { max_tokens: 50, chat_template_kwargs: { enable_thinking: false } } });
  const scores = await decide({ messages: [{ role: 'user', content: 'q' }], options: ['"yes"', '"no"'] });
  assert.deepEqual(scores.tokens, [2, 3]);
  assert.deepEqual(scores.log_probs.map(v => +v.toFixed(6)), [-0.3, -3.1]);
  assert.equal(bodies[0].add_generation_prompt, false);
  assert.equal(bodies[0].max_tokens, 1);
  assert.deepEqual(bodies[0].chat_template_kwargs, { enable_thinking: false });
  await assert.rejects(promptLogprobDecider(async () => ({ choices: [] }))({ messages: [], options: ['1', '2'] }),
    /^Error: decision-score-failed/);
});

test('prompt scoring sends no client-side collection controls and maps ordinary 4xx refusals to decision-unsupported', async () => {
  const bodies = [];
  const refusing = status => async body => {
    bodies.push(body);
    throw Object.assign(new Error(`model HTTP ${status}: Unsupported parameter(s): prompt_logprobs`), { status });
  };
  const request = { x_natlang_omit_seed: true, x_natlang_host_call_fields: { a: 1 }, x_natlang_history_reasoning: 'none',
    x_natlang_include_thoughts: true, top_p: 0.95 };
  await assert.rejects(promptLogprobDecider(refusing(400), { request })({ messages: [], options: ['1', '2'] }),
    /^Error: decision-unsupported:.*Unsupported parameter/);
  assert.equal(bodies[0].top_p, 0.95);
  assert.deepEqual(Object.keys(bodies[0]).filter(key => key.startsWith('x_natlang')), []);
  for (const status of [429, 503])
    await assert.rejects(promptLogprobDecider(refusing(status), { request })({ messages: [], options: ['1', '2'] }),
      error => !/decision-unsupported/.test(error.message));
});

const VERDICT = '---\nargs: { statement: string }\nreturns: "knight" | "knave"\nreadout: instant\n---\nWho said it?\n';

test('a readout: decision function answers by scoring its values once, without the tool loop', async () => {
  const traces = [], requests = [];
  const driver = Object.assign(async () => { throw new Error('the tool loop must not run'); }, {
    decide: async request => { requests.push(request); return { log_probs: [Math.log(0.2), Math.log(0.8)], tokens: [2, 2] }; } });
  const runtime = createNatlangRuntime({ model: { driver }, seed: { mode: 'backend' }, trace: trace => traces.push(trace) });
  const fn = loadVirtualNatlang({ 'verdict.nl': VERDICT }, 'verdict.nl');
  assert.equal(await runtime.run(() => fn('I always lie.')), 'knave');
  assert.deepEqual(requests[0].options, ['"knight"', '"knave"']);
  assert.match(String(requests[0].messages.at(-1).content), /exactly one of these JSON values/);
  // The cache hint: every call of the function shares the messages before the argument values (the first tool result).
  assert.equal(requests[0].messages[requests[0].cache_messages].role, 'user');
  assert.match(requests[0].messages[requests[0].cache_messages].content, /Arguments as supplied/);
  assert.ok(requests[0].messages.every(message => !message.tool_calls && message.role !== 'tool'));
  assert.ok(requests[0].messages.slice(0, requests[0].cache_messages).every(message => !JSON.stringify(message).includes('I always lie.')));
  const event = traces.flatMap(trace => trace.events).find(item => item.kind === 'decision_readout' || item.type === 'decision_readout' || item.event === 'decision_readout');
  assert.ok(event, 'the readout is traced');
  assert.deepEqual(event.probabilities.map(p => +p.toFixed(6)), [0.2, 0.8]);
});

test('host code calls decide(fn, ...args) inside a running task and gets the scored distribution', async () => {
  const driver = Object.assign(async () => { throw new Error('the tool loop must not run'); }, {
    decide: async () => ({ log_probs: [Math.log(0.3), Math.log(0.7)], tokens: [2, 2] }) });
  const runtime = createNatlangRuntime({ model: { driver }, seed: { mode: 'backend' } });
  const fn = loadVirtualNatlang({ 'verdict.nl': VERDICT }, 'verdict.nl');
  const statements = ['I always lie.', 'I am a knave.'];
  const decisions = await runtime.run(() => Promise.all(statements.map(statement => decide(fn, statement))));
  for (const decision of decisions) {
    assert.equal(decision.value, 'knave'); assert.equal(decision.scored, true);
    assert.equal(+decision.confidence.toFixed(6), 0.7);
    assert.deepEqual(decision.probabilities.map(p => [p.value, +p.probability.toFixed(6)]), [['knight', 0.3], ['knave', 0.7]]);
  }
  await assert.rejects(async () => decide(fn, 'x'), 'outside a task there is no frame to call in');
});

test('a call store counts a scored readout as one model request with the prompt tokens it evaluated', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { openCallStore } = await import('../dist/calls/store.js');
  const root = mkdtempSync(join(tmpdir(), 'natlang-decision-cost-'));
  const store = openCallStore(root);
  store.writeSettings({ minFreeBytes: 0 }); // Disposable test evidence must survive a low-disk host.
  try {
    const driver = Object.assign(async () => { throw new Error('the tool loop must not run'); }, {
      decide: async () => ({ log_probs: [Math.log(0.3), Math.log(0.7)], tokens: [2, 2], prompt_tokens: 812, work: { requests: 1, completion_tokens: 0 } }) });
    const runtime = createNatlangRuntime({ model: { driver }, seed: { mode: 'backend' }, calls: store });
    const fn = loadVirtualNatlang({ 'verdict.nl': VERDICT }, 'verdict.nl');
    assert.equal(await runtime.run(() => fn('I always lie.')), 'knave');
    const [summary] = store.calls();
    const record = store.call(summary.call_id);
    assert.equal(record.cost.model_requests, 1);
    assert.equal(record.cost.tokens_in, 812);
    assert.equal(record.cost.tokens_out, 0);
    assert.deepEqual(record.cost.scoring, { requests: 1, tokens_in: 812, tokens_out: 0 });
  } finally { store.close(); rmSync(root, { recursive: true, force: true }); }
});

test('without a scorer ordinary calls fall back to generated JSON; decide() requires scoring; finite-returns scores pure finite calls', async () => {
  let generated = 0;
  const plain = async () => { generated++; return { text: '"knight"', calls: [] }; };
  const fn = loadVirtualNatlang({ 'verdict.nl': VERDICT }, 'verdict.nl');
  assert.equal(await createNatlangRuntime({ model: plain, calls: false }).run(() => fn('x')), 'knight');
  assert.equal(generated, 1);
  await assert.rejects(createNatlangRuntime({ model: plain, calls: false }).run(() => decide(fn, 'x')), /decision-model-required/);
  assert.equal(generated, 1, 'decide() rejects before generating');
  const open = loadVirtualNatlang({ 'yes.nl': '---\nargs: { q: string }\nreturns: boolean\n---\nAnswer q.\n' }, 'yes.nl');
  const driver = Object.assign(plain, { decide: async () => ({ log_probs: [-0.1, -3] }) });
  assert.equal(await createNatlangRuntime({ model: { driver, decisionReadout: 'finite-returns', decisionSamples: 0 }, seed: { mode: 'backend' } })
    .run(() => open('q')), true);
  assert.equal(generated, 1);
  assert.throws(() => loadVirtualNatlang({ 'bad.nl': '---\nargs: {}\nreturns: string[]\nreadout: instant\n---\nx\n' }, 'bad.nl'),
    /readout: instant needs a finite returns type/);
});

test('a readout: template function forces its first reply to return_result, writing a Neuralese result', async () => {
  const requests = [];
  const block = 'nzs1_' + 'a'.repeat(52);
  const driver = Object.assign(async request => {
    requests.push(request);
    return { calls: [['return_result', { status: 'success', value: [{ type: 'native_state', id: block }] }]] };
  }, { neuralese: true });
  const runtime = createNatlangRuntime({ model: { driver }, seed: { mode: 'backend' } });
  const fn = loadVirtualNatlang({ 'note.nl': '---\nargs: { text: string }\nreturns: Neuralese<string>\nreadout: template\n---\nNote it.\n' }, 'note.nl');
  const result = await runtime.run(() => fn('the meeting moved'));
  assert.equal(result.$neuralese.id, block);
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].template, { call: 'return_result', arguments: { status: 'success' }, value_type: 'string', value: 'write' });
  // A plain result is decoded after the forced call opening; a backend without Neuralese gets no template.
  const plain = loadVirtualNatlang({ 'say.nl': '---\nargs: { text: string }\nreturns: string\nreadout: template\n---\nSay it.\n' }, 'say.nl');
  requests.length = 0;
  const decoded = Object.assign(async request => { requests.push(request); return { calls: [['return_result', { status: 'success', value: 'ok' }]] }; }, { neuralese: true });
  assert.equal(await createNatlangRuntime({ model: { driver: decoded }, seed: { mode: 'backend' } }).run(() => plain('x')), 'ok');
  assert.equal(requests[0].template.value, 'decode');
  requests.length = 0;
  const crisp = async request => { requests.push(request); return { calls: [['return_result', { status: 'success', value: 'ok' }]] }; };
  assert.equal(await createNatlangRuntime({ model: { driver: crisp }, seed: { mode: 'backend' } }).run(() => plain('x')), 'ok');
  assert.equal(requests[0].template, undefined);
});

test('guidance is sent to natlang servers only, when configured', async () => {
  const fn = loadVirtualNatlang({ 'say.nl': '---\nargs: { text: string }\nreturns: string\n---\nSay it.\n' }, 'say.nl');
  const requests = [];
  const reply = async request => { requests.push(request); return { calls: [['return_result', { status: 'success', value: 'ok' }]] }; };
  const ours = Object.assign(reply, { neuralese: true });
  await createNatlangRuntime({ model: { driver: ours, guidance: { repeat: 3 } }, seed: { mode: 'backend' } }).run(() => fn('x'));
  assert.deepEqual(requests[0].guidance, { repeat: 3 });
  requests.length = 0;
  await createNatlangRuntime({ model: { driver: async request => { requests.push(request); return { calls: [['return_result', { status: 'success', value: 'ok' }]] }; },
    guidance: true }, seed: { mode: 'backend' } }).run(() => fn('x'));
  assert.equal(requests[0].guidance, undefined);
});

test('decide(fn, ...args) in eval gives a function the distribution of a decision it calls', async () => {
  const { scriptedModel } = await import('./support/natlang.mjs');
  const files = {
    'gate.nl': '---\nargs: { statement: string }\nreturns: string\n---\nRefuse statement when verdict gives knave a probability of at least 0.7.\n',
    'gate/verdict.nl': VERDICT,
  };
  const model = scriptedModel(opening => opening.includes('Refuse statement') ?
    'const d = await decide(verdict, statement); const knave = d.probabilities.find(p => p.value === "knave").probability; ' +
    'return `${d.value} ${knave.toFixed(2)} ${d.scored} ${knave >= 0.7 ? "refuse" : "accept"}`;' : null);
  const driver = Object.assign(model.driver, { decide: async () => ({ log_probs: [Math.log(0.25), Math.log(0.75)], tokens: [2, 2] }) });
  const gate = loadVirtualNatlang(files, 'gate.nl');
  assert.equal(await createNatlangRuntime({ model: { driver } }).run(() => gate('I always lie.')), 'knave 0.75 true refuse');
  // A generation-only driver cannot provide a probability distribution.
  let generated = 0;
  const plain = createNatlangRuntime({ model: async () => { generated++; return { text: '"knight"', calls: [] }; }, calls: false });
  await assert.rejects(plain.run(() => decide(loadVirtualNatlang({ 'verdict.nl': VERDICT }, 'verdict.nl'), 'x')), /decision-model-required/);
  assert.equal(generated, 0);

});

test('decide rejects a non-callable with direct callable guidance', async () => {
  const runtime = createNatlangRuntime();
  await runtime.run(async () => {
    await assert.rejects(() => decideInFrame(currentFrame(), {}, []),
      /needs a callable function in scope.*await decide\(verdict, item\).*Pass the function first/);
  });
});

test('an unsupported scorer declines once and falls back to generated JSON on ordinary calls, while decide() fails closed', async () => {
  const fn = loadVirtualNatlang({ 'verdict.nl': VERDICT }, 'verdict.nl');
  let scored = 0, turns = 0;
  const driver = Object.assign(async () => { turns++; return { text: '"knight"', calls: [] }; },
    { decide: async () => { scored++; throw new Error('decision-unsupported: the gateway model has no logprobs'); } });
  const runtime = createNatlangRuntime({ model: { driver }, calls: false, seed: { mode: 'backend' } });
  assert.equal(await runtime.run(() => fn('x')), 'knight');
  assert.equal(scored, 1); assert.equal(turns, 1);
  const reasoned = loadVirtualNatlang({ 'verdict.nl': VERDICT.replace('readout: instant', 'readout: decision') }, 'verdict.nl');
  assert.equal(await runtime.run(() => reasoned('y')), 'knight');
  assert.equal(scored, 1, 'a declined scorer is not asked again');
  assert.equal(turns, 2);
  await assert.rejects(runtime.run(() => decide(fn, 'z')), /decision-model-required/);
  assert.equal(turns, 2, 'decide() rejects without generating');
  const failing = Object.assign(async () => ({ text: '"knight"', calls: [] }), { decide: async () => { throw new Error('gateway offline'); } });
  await assert.rejects(createNatlangRuntime({ model: { driver: failing }, calls: false }).run(() => fn('x')), /gateway offline/);
});

test('a driver\'s scoreMany batches the readouts of concurrent calls', async () => {
  const fn = loadVirtualNatlang({ 'verdict.nl': VERDICT }, 'verdict.nl');
  const batches = [];
  const decide = Object.assign(async () => { throw new Error('single scoring must not run'); }, {
    scoreMany: async items => { batches.push(items.length); return items.map(() => ({ status: 'fulfilled', value: { log_probs: [-2, -0.1] } })); } });
  const { coalescingScorer } = await import('../dist/model/scoring.js');
  const driver = Object.assign(async () => { throw new Error('the tool loop must not run'); }, { decide: coalescingScorer(decide) });
  const runtime = createNatlangRuntime({ model: { driver }, seed: { mode: 'backend' } });
  const answers = await runtime.run(() => Promise.all([fn('a'), fn('b'), fn('c')]));
  assert.deepEqual(answers, ['knave', 'knave', 'knave']);
  assert.deepEqual(batches, [3]);
});

test('the readout offers no tools: its system turn is the decision prompt, not the tool manual; guidance is in the opening', async () => {
  const { NativeToolAgent } = await import('../dist/native/agent.js');
  const { authoredTextGuidance } = await import('../dist/adaptation/index.js');
  const { DECISION_SYSTEM_PROMPT } = await import('../dist/native/decision.js');
  const { interpreter, lambda } = await import('./support/natlang.mjs');
  const requests = [];
  const driver = Object.assign(async () => { throw new Error('the tool loop must not run'); }, {
    decide: async request => { requests.push(request); return { log_probs: [Math.log(0.3), Math.log(0.7)] }; } });
  const agent = new NativeToolAgent(driver, { decisionReadout: 'finite-returns', decisionSamples: 0,
    authoredTextGuidance: authoredTextGuidance('Use the approved procedure.', 'fixture-program') });
  const runtime = interpreter({ agent: session => agent.run(session) });
  await runtime.run(lambda({ type: '() => "yes" | "no"', instructions: 'Decide.' }));
  const [system, ...rest] = requests[0].messages;
  assert.equal(system.role, 'system');
  assert.equal(system.content, DECISION_SYSTEM_PROMPT);
  assert.match(String(rest[0].content), /<natlang_program_guidance>\nUse the approved procedure\.\n<\/natlang_program_guidance>/, 'the opening message carries the guidance');
  assert.doesNotMatch(system.content, /return_result|eval|read_code/, 'the tool manual stays out of a prompt that offers no tools');
  assert.match(String(rest.at(-1).content), /exactly one of these JSON values/);
});

test('framedDecision asks for and scores {"result": VALUE} on a readout request and leaves every other request, and the bare-value frame, alone', async () => {
  const { decisionPrompt, decisionReply, framedDecision } = await import('../dist/native/decision-frame.js');
  const { decisionPrompt: nativePrompt } = await import('../dist/native/decision.js');
  const options = ['"knight"', '"knave"'];
  assert.equal(nativePrompt(options), decisionPrompt(options), 'the runtime asks for the bare value');
  assert.equal(nativePrompt(options), 'Answer this call now, without tools. Reply with exactly one of these JSON values and nothing else: "knight", "knave".');
  assert.equal(decisionReply('"yes"'), '"yes"');
  assert.equal(decisionReply('"yes"', 'result-object'), '{"result": "yes"}');
  const request = { messages: [{ role: 'system', content: 's' }, { role: 'user', content: nativePrompt(options) }], options, invocation_id: 'c1' };
  assert.equal(framedDecision(request, undefined), request);
  assert.equal(framedDecision(request, 'value'), request);
  const framed = framedDecision(request, 'result-object');
  assert.deepEqual(framed.options, ['{"result": "knight"}', '{"result": "knave"}']);
  assert.equal(framed.messages.at(-1).content,
    'Answer this call now, without tools. Reply with exactly one JSON object {"result": VALUE} and nothing else, where VALUE is one of these JSON values: "knight", "knave".');
  assert.deepEqual(framed.messages[0], request.messages[0]);
  assert.equal(framed.invocation_id, 'c1');
  assert.equal(request.options[0], '"knight"', 'the request is not modified');
  const judge = { messages: [{ role: 'user', content: 'Is this acceptable? Reply "yes" or "no".' }], options: ['"yes"', '"no"'] };
  assert.equal(framedDecision(judge, 'result-object'), judge, 'a request that is not a readout carries its own instructions');
});

test('auto reply form: a readout without reasoning is read in the form the model puts more probability on (B14 instant collapse)', async () => {
  const { autoFramedScores, decisionPrompt } = await import('../dist/native/decision-frame.js');
  const options = ['"billing"', '"spam"'];
  const request = { messages: [{ role: 'system', content: 's' }, { role: 'user', content: decisionPrompt(options) }], options };
  // A model that answers in an object after its empty think block (the B14 checkpoint): a bare value costs ~8 nats
  // more, and among the bare values the first listed wins; in the object it reads the ticket.
  const scorer = (valueMass, objectMass) => {
    const seen = [];
    const score = async items => items.map(item => {
      seen.push(item);
      const object = item.options[0].startsWith('{"result"');
      const own = object ? { '{"result": "billing"}': -3, '{"result": "spam"}': -0.05 } : { '"billing"': -0.01, '"spam"': -5 };
      // alone, an option keeps the form's opening (its share of the mass); together, the shared tokens are prompt
      return { log_probs: item.options.map(option => own[option] + (item.options.length === 1 ? (object ? objectMass : valueMass) : 0)) };
    });
    return { seen, score };
  };
  let probe = scorer(-8, -0.5);
  let scores = await autoFramedScores(request, 'auto', probe.score);
  assert.equal(scores.reply_frame, 'result-object');
  assert.deepEqual(scores.log_probs, [-3, -0.05], 'the object form\'s joint scores');
  assert.ok(scores.reply_masses['result-object'] > scores.reply_masses.value);
  assert.equal(probe.seen.length, 2 + 2 * options.length, 'both forms together and each option alone, in one round');
  assert.ok(probe.seen.slice(2).every(item => item.options.length === 1));
  // A model trained on the bare value puts its mass there: read as before.
  probe = scorer(-0.01, -0.3);
  scores = await autoFramedScores(request, 'auto', probe.score);
  assert.equal(scores.reply_frame, 'value');
  assert.deepEqual(scores.log_probs, [-0.01, -5]);
  // Fixed forms, reasoned readouts, field steps and requests that are not readouts are scored once, as framed.
  for (const [item, reply, form] of [[request, 'value', options], [request, 'result-object', ['{"result": "billing"}', '{"result": "spam"}']],
    [{ ...request, reasoning: 'r' }, 'auto', options], [{ ...request, open_reply: true }, 'auto', options],
    [{ messages: [{ role: 'user', content: 'Judge it.' }], options }, 'auto', options]]) {
    probe = scorer(-1, -1);
    scores = await autoFramedScores(item, reply, probe.score);
    assert.equal(probe.seen.length, 1); assert.deepEqual(probe.seen[0].options, form); assert.equal(scores.reply_frame, undefined);
  }
  const { decisionReplySetting } = await import('../dist/native/decision-frame.js');
  process.env.NATLANG_DECISION_REPLY = 'value';
  try { assert.equal(decisionReplySetting('auto'), 'value', 'NATLANG_DECISION_REPLY opts out'); }
  finally { delete process.env.NATLANG_DECISION_REPLY; }
  assert.equal(decisionReplySetting('auto'), 'auto');
  process.env.NATLANG_DECISION_REPLY = 'bare';
  try { assert.throws(() => decisionReplySetting(undefined), /NATLANG_DECISION_REPLY must be/); }
  finally { delete process.env.NATLANG_DECISION_REPLY; }
});


test('without a scorer an ordinary call generates on the tool-free readout surface and traces scored: false', async () => {
  const fn = loadVirtualNatlang({ 'verdict.nl': VERDICT }, 'verdict.nl');
  const seen = [];
  const traces = [];
  const runtime = createNatlangRuntime({ model: async request => { seen.push(request); return { text: '"knight"', calls: [] }; },
    calls: false, trace: trace => traces.push(trace) });
  assert.equal(await runtime.run(() => fn('x')), 'knight');
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].tools, []);
  const event = traces.flatMap(trace => trace.events).find(item => item.kind === 'decision_readout' && item.phase === 'generated');
  assert.ok(event);
  assert.equal(event.scored, false);
});

test('real decision scoring consumes request budget and no generated-token allowance', async () => {
  const fn = loadVirtualNatlang({ 'verdict.nl': VERDICT }, 'verdict.nl');
  let scored = 0, generated = 0;
  const driver = Object.assign(async () => { generated++; throw new Error('must not generate'); }, {
    decide: async () => { scored++; return { log_probs: [-0.1, -3] }; }
  });
  const runtime = createNatlangRuntime({ model: driver, limits: { maxModelRequests: 1, maxModelTokens: 0 }, calls: false });
  await runtime.run(async () => {
    assert.equal(await fn('one'), 'knight');
    await assert.rejects(fn('two'), /budget.*request budget exhausted/s);
  });
  assert.equal(scored, 1); assert.equal(generated, 0);
});

test('decisionGeneration: tool-loop restores the tool-loop fallback when no scorer is available', async () => {
  const fn = loadVirtualNatlang({ 'verdict.nl': VERDICT }, 'verdict.nl');
  const seen = [];
  const runtime = createNatlangRuntime({ model: { driver: async request => {
    seen.push(request);
    return { calls: [['return_result', { status: 'success', value: 'knave' }]] };
  }, decisionGeneration: 'tool-loop' }, calls: false });
  assert.equal(await runtime.run(() => fn('x')), 'knave');
  assert.ok(seen[0].tools.length > 0, 'tool-loop fallback offers tools');
});

const CHOOSE = '---\nargs: { situation: string }\nreturns: string\nreadout: instant\n---\nChoose what to do.\n';

test('among narrows a string result to call-time options, scored as a decision and checked as a literal union', async () => {
  const requests = [];
  const driver = Object.assign(async () => { throw new Error('the tool loop must not run'); }, {
    decide: async request => { requests.push(request); return { log_probs: request.options.map((_, i) => Math.log(i + 1)), tokens: request.options.map(() => 2) }; } });
  const runtime = createNatlangRuntime({ model: { driver }, seed: { mode: 'backend' } });
  const fn = loadVirtualNatlang({ 'choose.nl': CHOOSE }, 'choose.nl');
  const narrowed = fn.among(['lend', 'keep']);
  assert.equal(await runtime.run(() => narrowed('A stranger asks for the leaf.')), 'keep');
  assert.deepEqual(requests[0].options, ['"lend"', '"keep"']);
  const scored = await runtime.decide(fn.among(['north', 'south', 'home']), 'Rain is coming.');
  assert.equal(scored.value, 'home');
  assert.deepEqual(requests[1].options, ['"north"', '"south"', '"home"']);
  assert.equal(fn.among(['a', 'b']).partial('x').name, fn.name);
  assert.throws(() => fn.among(['only']), /two or more distinct/);
  assert.throws(() => fn.among(['a', 'a']), /two or more distinct/);
  const verdict = loadVirtualNatlang({ 'verdict.nl': VERDICT }, 'verdict.nl');
  assert.throws(() => verdict.among(['knight', 'squire']), /cannot narrow it/);
  assert.equal(await runtime.run(() => verdict.among(['knave', 'knight'])('I always lie.')), 'knight');
  await assert.rejects(runtime.run(() => fn('Nothing is offered.')), /fn\.among\(values\)/);
});
