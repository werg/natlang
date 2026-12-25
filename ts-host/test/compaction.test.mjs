import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NativeToolAgent, collapseHistory, contextOverflow } from '../dist/native/agent.js';
import { session as open } from './support/natlang.mjs';

const automaticNote = message => message.role === 'user' && /^This conversation reached its context limit/.test(message.content);

test('compaction keeps the opening, the note, and the latest exchange; everything between leaves the conversation', () => {
  const messages = [{ role: 'system', content: 'system' }, { role: 'user', content: 'task' }, { role: 'user', content: 'note' },
    { role: 'assistant', content: '', tool_calls: [] }, { role: 'tool', tool_call_id: 'a', content: 'one' },
    { role: 'assistant', content: '', tool_calls: [] }, { role: 'tool', tool_call_id: 'b', content: 'two' },
    { role: 'assistant', content: '', tool_calls: [] }, { role: 'tool', tool_call_id: 'c', content: 'three' }];
  assert.equal(collapseHistory(messages, 3), 4);
  assert.deepEqual(messages.map(message => message.content), ['system', 'task', 'note', '', 'three']);
  assert.equal(collapseHistory(messages, 3), 0, 'the latest exchange itself is never removed');
});

test('a long call compacts old outputs instead of rolling over, and the model can read them back from transcript', async () => {
  const { session } = open({ type: '() => number', instructions: 'Count up.' });
  const requests = [];
  let turn = 0, recovered;
  // Each eval prints about 2,000 characters; the server reports 1 token per 4 characters of request.
  const driver = request => {
    requests.push(structuredClone(request.messages));
    const prompt = Math.round((JSON.stringify(request.messages).length + JSON.stringify(request.tools).length) / 4);
    turn++;
    if (turn < 12) return { calls: [['eval', { code: `console.log('y'.repeat(2000) + ' mark${turn}'); ${turn}` }]], prompt_tokens: prompt };
    if (turn === 12) return { calls: [['eval', { code: 'transcript.search(/ mark1\\b/, { in: "output" }).map(match => match.turn)' }]], prompt_tokens: prompt };
    recovered = requests.at(-1).at(-1).content;
    return { calls: [['return_result', { status: 'success', value: turn }]], prompt_tokens: prompt };
  };
  // The opening (system prompt and task) is about 3,800 tokens; the budget leaves room for a few exchanges.
  await new NativeToolAgent(driver, { contextTokens: 8192, maxTurns: 20 }).run(session);
  assert.equal(session.lam.return, 13);
  const last = requests.at(-1);
  assert.match(recovered, /\[\s*1\s*\]/, 'an eval found the first output in transcript after it left the conversation');
  assert.equal(last.filter(automaticNote).length, 1, 'the automatic note says where the earlier turns are');
  assert.ok(!JSON.stringify(last).includes('mark1\''), 'the first turns left the conversation');
  assert.ok(requests.every(request => Math.round(JSON.stringify(request).length / 4) < 8192), 'every prompt stays within the budget');
});

test('without a budget nothing is compacted, and a parameter named transcript keeps its meaning', async () => {
  const { session } = open({ type: '(transcript: string) => string', instructions: 'Echo.', args: { transcript: 'mine' } });
  let turn = 0, last;
  const driver = request => { last = request.messages; turn++;
    return turn < 8 ? { calls: [['eval', { code: `console.log('y'.repeat(2000)); ${turn}` }]], prompt_tokens: 100000 } :
      { calls: [['eval', { code: 'return transcript' }]] }; };
  await new NativeToolAgent(driver, { contextTokens: null, maxTurns: 20 }).run(session);
  assert.equal(last.some(automaticNote), false);
  assert.ok(last.length > 14, 'every turn is still in the conversation');
  assert.equal(session.lam.return, 'mine');
});

const toolNames = request => request.tools.map(tool => tool.function.name);
// Every turn offers every tool; the compaction turn requires a call and says why at the end of the prompt.
const compacting = request => request.tool_choice === 'required' && /near its context limit/.test(String(request.messages.at(-1).content));
// The managed local default window. The opening (system prompt and task) takes about 3,400 tokens, so a 4,096 window
// would leave no room for a turn's reply (a quarter of the window) and nothing for compaction to work with.
const CONTEXT = 8192;
const promptOf = request => Math.round((JSON.stringify(request.messages).length + JSON.stringify(request.tools).length) / 4);

test('near the budget the model is asked to compact: only compact_history is offered, and its note is pinned', async () => {
  const { session } = open({ type: '() => number', instructions: 'Count up.' });
  const requests = [];
  let turn = 0, notes = 0;
  const driver = request => {
    requests.push(structuredClone(request));
    turn++;
    if (compacting(request))
      return { calls: [['compact_history', { note: `Counting; reached ${turn}; stop at 16. Note ${++notes}.` }]], prompt_tokens: promptOf(request) };
    return turn < 16 ? { calls: [['eval', { code: `console.log('y'.repeat(2000)); ${turn}` }]], prompt_tokens: promptOf(request) } :
      { calls: [['return_result', { status: 'success', value: turn }]], prompt_tokens: promptOf(request) };
  };
  await new NativeToolAgent(driver, { contextTokens: CONTEXT, maxTurns: 30 }).run(session);
  assert.equal(session.completed, true);
  const forced = requests.filter(request => compacting(request));
  assert.ok(forced.length >= 2, 'the model was asked to compact, more than once in a long call');
  assert.ok(forced.every(request => request.tool_choice === 'required'), 'the compaction turn requires the tool call');
  assert.ok(forced.every(request => /near its context limit/.test(request.messages.at(-1).content)), 'the compaction turn says why');

  assert.ok(requests.filter(request => !compacting(request)).every(request => request.tool_choice === undefined));
  const kinds = requests.map(request => compacting(request));
  assert.equal(kinds.some((forcedTurn, index) => forcedTurn && kinds[index + 1]), false, 'compaction never repeats back to back');
  const last = requests.at(-1);
  const pinned = last.messages.filter(message => message.role === 'user' && /^Your note from compacting/.test(message.content));
  assert.equal(pinned.length, 1, 'only the latest note is kept');
  assert.match(pinned[0].content, new RegExp(`Note ${notes}\\.`));
  assert.match(pinned[0].content, /Continue from where this note leaves off\. Look into the history only when something specific matters/);
  assert.ok(last.messages.length < requests.length, 'turns before the last compaction left the conversation');
  assert.ok(requests.every(request => promptOf(request) < CONTEXT), 'no request exceeded the window');
  assert.ok(session.transcript.some(entry => entry.tool === 'compact_history'), 'the compaction is part of the transcript');
});

test('the model may compact on its own, an empty note is rejected, an oversized note is cleanly trimmed, and a text reply to the compaction turn is not a result', async () => {
  const { session } = open({ type: '() => string', instructions: 'Say hello.' });
  let turn = 0, sawEmptyRejection = false, sawTrimNotice = false, pinnedTrimmedLen = 0;
  const driver = request => {
    turn++;
    if (turn === 1) return { calls: [['eval', { code: "console.log('z'.repeat(3000)); 1" }]] };
    if (turn === 2) return { calls: [['compact_history', { note: '   ' }]] };
    if (turn === 3) {
      sawEmptyRejection = /1 to 2000 characters/.test(request.messages.at(-1).content);
      return { calls: [['compact_history', { note: 'HEAD:' + 'x'.repeat(2300) + ':TAIL' }]] };
    }
    if (turn === 4) {
      sawTrimNotice = /trimmed to 2000 characters/.test(request.messages.at(-1).content);
      const pinned = request.messages.find(m => m.role === 'user' && /^Your note from compacting/.test(m.content));
      pinnedTrimmedLen = pinned ? pinned.content.length : 0;
      return { calls: [['return_result', { status: 'success', value: 'hello' }]] };
    }
    return { calls: [['return_result', { status: 'success', value: 'hello' }]] };
  };
  await new NativeToolAgent(driver, { maxTurns: 10 }).run(session);
  assert.equal(sawEmptyRejection, true, 'empty compaction note is still rejected');
  assert.equal(sawTrimNotice, true, 'oversized compaction note is accepted and trimmed instead of failing');
  assert.ok(pinnedTrimmedLen > 0 && pinnedTrimmedLen < 2400, 'pinned note is bounded cleanly');
  assert.equal(session.lam.return, 'hello');
  const forcedText = open({ type: '() => string', instructions: 'Say hello.' });
  let calls = 0;
  const texting = request => {
    calls++;
    if (compacting(request)) return { text: 'I would rather not.', prompt_tokens: promptOf(request) };
    return calls < 10 ? { calls: [['eval', { code: `console.log('y'.repeat(2000)); ${calls}` }]], prompt_tokens: promptOf(request) } :
      { calls: [['return_result', { status: 'success', value: 'hello' }]], prompt_tokens: promptOf(request) };
  };
  await new NativeToolAgent(texting, { contextTokens: 4096, maxTurns: 30 }).run(forcedText.session);
  assert.equal(forcedText.lam.return, 'hello', 'the text reply to the compaction turn did not become the result');
});

test('a tool call naming something in the eval scope gets its eval form, not just "expected a scope-eval tool"', async () => {
  const { session } = open({ type: '(note: string) => number', instructions: 'Look around.' });
  const search = await session.applyAsync('transcript.search', { text: 'freight', in: 'everything' });
  assert.equal(search.kind, 'rejected');
  assert.match(search.text, /transcript\.search is not a tool: transcript is in this call's eval scope\. Use it in code, for example eval with code: transcript\.search\("freight"\); read_code\("transcript"\)/);
  const input = await session.applyAsync('note', {});
  assert.match(input.text, /note is not a tool: note is in this call's eval scope\. Use it in code, for example eval with code: note\./);
  const unknown = await session.applyAsync('open_door', { door: 'front' });
  assert.match(unknown.text, /open_door: bad-action, expected a scope-eval tool/);
});

test('transcript is searched, not read through: search finds lines, entry gives one call, printing shows a summary', async () => {
  const { session } = open({ type: '() => number', instructions: 'Look around.' });
  await session.applyAsync('eval', { code: 'console.log("alpha\\nthe locker is locked\\nomega"); 1' });
  await session.applyAsync('eval', { code: 'const key = "brass"; console.log("found a brass key"); 2' });
  const found = await session.applyAsync('eval', { code: 'transcript.search("LOCKER").map(match => [match.entry, match.in, match.line])' });
  assert.match(found.text, /\[0, "code", .*\], \[0, "output", "the locker is locked"\]\]/, 'matches in code and output, line by line');
  const regex = await session.applyAsync('eval', { code: 'transcript.search(/brass/, { in: "code" }).length' });
  assert.match(regex.text, /^1\b/);
  const one = await session.applyAsync('eval', { code: 'transcript.entry(-1).code' });
  assert.match(one.text, /transcript\.search\(\/brass\//, 'entry(-1) is the latest earlier call');
  const printed = await session.applyAsync('eval', { code: 'console.log(transcript); String(transcript)' });
  assert.match(printed.text, /transcript: 5 earlier calls; use transcript\.search\(query\) or transcript\.entry\(n\)/);
  assert.equal(/locker is locked/.test(printed.text), false, 'printing the transcript does not dump it');
  await session.applyAsync('eval', { code: 'const rows = [{ id: 1 }, { id: 2 }]; return undefined.boom' });
  const record = await session.applyAsync('eval', { code: 'const first = transcript.entry(1); [first.status, first.value, first.console, transcript.entry(-1).status]' });
  assert.match(record.text, /\["ok", 2, "found a brass key", "error"\]/, 'entries carry status, the returned value as data, and console output');
  const failures = await session.applyAsync('eval', { code: 'transcript.search("", { status: "error" }).map(match => match.entry)' });
  assert.match(failures.text, /^\[6(, 6)*\]/, 'search can be restricted to failed calls');
  const indexed = await session.applyAsync('eval', { code: 'transcript[0]' });
  assert.equal(/locker/.test(indexed.text), false, 'there is no array access');
});

test('transcript keeps the reasoning of the turn that made each call, and search finds it', async () => {
  const { session } = open({ type: '() => number', instructions: 'Count.' });
  let turn = 0, found;
  const driver = request => {
    turn++;
    if (turn === 1) return { reasoning: 'The rows need a total; the hidden column holds the discount.', calls: [
      ['eval', { code: 'const a = 1; a' }], ['eval', { code: 'const b = 2; b' }]] };
    if (turn === 2) return { reasoning: 'Look back at why I added b.', calls: [['eval', { code: 'transcript.search("discount", { in: "reasoning" }).map(m => [m.entry, m.turn])' }]] };
    found = request.messages.at(-1).content;
    return { calls: [['return_result', { status: 'success', value: 3 }]] };
  };
  await new NativeToolAgent(driver, { maxTurns: 5 }).run(session);
  assert.equal(session.transcript[0].reasoning, 'The rows need a total; the hidden column holds the discount.');
  assert.equal(session.transcript[1].reasoning, undefined, 'a turn\'s reasoning is kept once, with its first call');
  assert.equal(session.transcript[2].reasoning, 'Look back at why I added b.');
  assert.match(found, /\[\[0, 1\]\]/);
});


test('a request the server refuses as too long teaches the agent its true size, and the turn is taken again, compacted', async () => {
  const { session } = open({ type: '() => number', instructions: 'Count up.' });
  let turn = 0, refused = 0;
  const sizes = [];
  const driver = request => {
    const size = promptOf(request);
    if (size >= CONTEXT) {
      refused++;
      throw new Error(`model HTTP 400: {"error":{"code":400,"type":"exceed_context_size_error","n_prompt_tokens":${size},"n_ctx":${CONTEXT}}}`);
    }
    sizes.push(size); turn++;
    // The server's reported size is half the truth, so the agent's own estimate runs low until it is corrected.
    const reported = Math.round(size / 2);
    if (compacting(request))
      return { calls: [['compact_history', { note: `Counting; reached ${turn}.` }]], prompt_tokens: reported };
    return turn < 14 ? { calls: [['eval', { code: `console.log('y'.repeat(2000)); ${turn}` }]], prompt_tokens: reported } :
      { calls: [['return_result', { status: 'success', value: turn }]], prompt_tokens: reported };
  };
  await new NativeToolAgent(driver, { contextTokens: CONTEXT, maxTurns: 40 }).run(session);
  assert.equal(session.completed, true);
  assert.ok(refused >= 1, 'the server refused at least one request');
  assert.ok(sizes.every(size => size < CONTEXT));
});

test('a vLLM refusal (prompt plus reply over the window) teaches the prompt size and the window; the retry fits', async () => {
  const { session } = open({ type: '() => number', instructions: 'Count up.' });
  // The server's tokenizer makes twice as many tokens per character as the agent's first estimate assumes, and its
  // window is just below the first request's prompt plus reply (the specializer dry run of 2026-10-12: 25,601 + 7,168
  // against 32,768).
  const actual = request => Math.round((JSON.stringify(request.messages).length + JSON.stringify(request.tools).length) / 2);
  let window = null, refused = 0;
  const accepted = [];
  const driver = request => {
    const prompt = actual(request);
    window ??= prompt + Math.floor(request.max_tokens / 2);
    if (prompt + request.max_tokens > window) {
      refused++;
      throw new Error(`model HTTP 400: {"error":{"message":"This model's maximum context length is ${window} tokens. However, ` +
        `you requested ${request.max_tokens} output tokens and your prompt contains at least ${prompt} input tokens, for a ` +
        `total of at least ${prompt + request.max_tokens} tokens.","type":"BadRequestError","code":400}}`);
    }
    accepted.push({ prompt, max: request.max_tokens });
    return { calls: [['return_result', { status: 'success', value: 1 }]], prompt_tokens: prompt };
  };
  await new NativeToolAgent(driver, { contextTokens: 7000, maxTurns: 5 }).run(session);
  assert.equal(session.completed, true);
  assert.equal(refused, 1, 'refused once, then sized to the stated window');
  assert.ok(accepted.every(({ prompt, max }) => prompt + max <= window && max >= 1));
});

test('context overflow messages of llama.cpp and vLLM give the prompt size and the window', () => {
  assert.deepEqual(contextOverflow('model HTTP 400: {"error":{"code":400,"type":"exceed_context_size_error","n_prompt_tokens":9000,"n_ctx":8192}}'),
    { promptTokens: 9000, window: 8192 });
  assert.deepEqual(contextOverflow("This model's maximum context length is 32768 tokens. However, you requested 7168 output tokens and your prompt contains at least 25601 input tokens, for a total of at least 32769 tokens."),
    { promptTokens: 25601, window: 32768 });
  assert.deepEqual(contextOverflow("This model's maximum context length is 4096 tokens. However, you requested 5000 tokens (4000 in the messages, 1000 in the completion)."),
    { promptTokens: 4000, window: 4096 });
  assert.deepEqual(contextOverflow('model HTTP 400: {"error":{"type":"context-length","message":"prompt uses 132000 positions, context is 131072"}}'),
    { promptTokens: 132000, window: 131072 });
  assert.equal(contextOverflow('model HTTP 500: internal error'), undefined);
});

test('a turn is limited to a quarter of the window, and long reasoning leaves the conversation with its turn', async () => {
  const { session } = open({ type: '() => number', instructions: 'Count up.' });
  const requests = [];
  let turn = 0;
  const driver = request => {
    requests.push(structuredClone(request)); turn++;
    const long = 'Thinking hard. '.repeat(400);
    if (compacting(request))
      return { calls: [['compact_history', { note: `Counting; reached ${turn}.` }]], prompt_tokens: promptOf(request) };
    return turn < 12 ? { reasoning: long, calls: [['eval', { code: `${turn}` }]], prompt_tokens: promptOf(request) } :
      { calls: [['return_result', { status: 'success', value: turn }]], prompt_tokens: promptOf(request) };
  };
  await new NativeToolAgent(driver, { contextTokens: CONTEXT, maxTurns: 30 }).run(session);
  assert.equal(session.completed, true);
  assert.ok(requests.every(request => request.max_tokens === CONTEXT / 4), 'each turn may use at most a quarter of the window');
  assert.ok(requests.every(request => promptOf(request) < CONTEXT));
  assert.ok(session.transcript.every(entry => entry.tool !== 'eval' || /Thinking hard/.test(entry.reasoning ?? '')),
    'the reasoning that left the conversation is still in transcript');
});

test('an opening larger than the budget does not make every turn a compaction request', async () => {
  const { session } = open({ type: '() => number', instructions: 'Count up.' });
  const offered = [];
  let turn = 0, compactTurns = 0;
  const driver = request => {
    offered.push(request.tools.map(tool => tool.function?.name ?? tool.name));
    if (compacting(request)) compactTurns++;
    turn++;
    if (turn < 4) return { calls: [['eval', { code: `${turn}` }]], prompt_tokens: 100 };
    return { calls: [['return_result', { status: 'success', value: turn }]], prompt_tokens: 100 };
  };
  // The opening alone (about 3,800 tokens) is above three quarters of this budget.
  await new NativeToolAgent(driver, { contextTokens: 4096, maxTurns: 10 }).run(session);
  assert.equal(session.lam.return, 4);
  assert.ok(offered[0].includes('eval'), 'the first turn offers the ordinary tools: there is nothing to compact yet');
  assert.ok(compactTurns <= 1,
    'compaction is asked for at most once while it cannot remove anything');
});

test('shownCharsFor caps default page at 10k while scaling proportionally below cap, and COMPACTION_NOTICE triggers proactively on 131k windows', async () => {
  const { shownCharsFor, DEFAULT_MAX_SHOWN_CHARS } = await import('../dist/native/cutoff.js');
  assert.equal(DEFAULT_MAX_SHOWN_CHARS, 10_000);
  assert.equal(shownCharsFor(16384), 7168);
  assert.equal(shownCharsFor(49152), 10_000);
  assert.equal(shownCharsFor(57344), 10_000);
  assert.equal(shownCharsFor(65536), 10_000);
  assert.equal(shownCharsFor(131072), 10_000);
  assert.equal(shownCharsFor(131072, { maxChars: Infinity }), 57344);
  assert.equal(shownCharsFor(65536, { maxChars: Infinity }), 28672);

  // Even on 131k context windows, proactive COMPACTION_NOTICE triggers once prompt tokens pass 28k (not 98k),
  // while compactionMaxTokens: Infinity restores the uncapped 75% threshold.
  const runAt = async (contextTokens, extraOpts = {}) => {
    const { session } = open({ type: '() => number', instructions: 'Inspect multiple big tool outputs.' });
    const requests = [];
    let turn = 0;
    const driver = request => {
      requests.push(structuredClone(request));
      turn++;
      if (compacting(request))
        return { calls: [['compact_history', { note: `Compacted at turn ${turn}.` }]], prompt_tokens: promptOf(request) };
      if (turn <= 14)
        return { calls: [['eval', { code: `console.log('a'.repeat(9500)); ${turn}` }]], prompt_tokens: promptOf(request) };
      return { calls: [['return_result', { status: 'success', value: turn }]], prompt_tokens: promptOf(request) };
    };
    await new NativeToolAgent(driver, { contextTokens, maxTurns: 25, ...extraOpts }).run(session);
    return requests;
  };
  const tight = await runAt(57344);
  const wideProactive = await runAt(131072);
  const wideUncapped = await runAt(131072, { compactionMaxTokens: Infinity });
  assert.ok(tight.some(compacting), '57k context triggers COMPACTION_NOTICE proactively');
  assert.ok(tight.every(req => promptOf(req) < 57344), 'every prompt under 57k budget stays below 57,344 tokens');
  assert.ok(wideProactive.some(compacting), '131k context triggers proactive COMPACTION_NOTICE past 28k tokens');
  assert.equal(wideUncapped.some(compacting), false, '131k context with compactionMaxTokens: Infinity leaves ~40k conversation uncompacted');
});
