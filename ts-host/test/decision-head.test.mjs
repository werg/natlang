import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  Folder,
  createNatlangRuntime,
  loadVirtualNatlang,
  parseDecisionHeadPolicy,
  resolveDecisionHeadFromEnv,
} from '../dist/index.js';
import { operatorSite } from '../dist/native/operator-site.js';
import { EXTRACT_PROMPT } from '../dist/native/operator-frames.js';
import {
  DECISION_LABEL_CODES,
  DECISION_REPLIES,
  autoFramedScores,
  decisionOptionBucket,
  decisionPrompt,
  framedDecision,
  labelDecisionPrompt,
} from '../dist/native/decision-frame.js';

const ROUTE_FN = [
  '---',
  'args: { ticket: string }',
  'returns: "billing" | "refund" | "spam"',
  'readout: decision',
  '---',
  'Route the support ticket.',
  '',
].join('\n');

test('decision-frame label alphabet, buckets, labelDecisionPrompt, framedDecision, and autoFramedScores invariance', async () => {
  assert.ok(DECISION_REPLIES.includes('label'));
  assert.equal(DECISION_LABEL_CODES[0], 'A');
  assert.equal(DECISION_LABEL_CODES[25], 'Z');
  assert.equal(DECISION_LABEL_CODES[26], 'AA');
  assert.equal(DECISION_LABEL_CODES[27], 'AB');
  assert.ok(DECISION_LABEL_CODES.length >= 255);
  assert.equal(new Set(DECISION_LABEL_CODES.slice(0, 255)).size, 255);

  assert.equal(decisionOptionBucket(2), '2');
  assert.equal(decisionOptionBucket(3), '3_5');
  assert.equal(decisionOptionBucket(5), '3_5');
  assert.equal(decisionOptionBucket(6), '6_10');
  assert.equal(decisionOptionBucket(10), '6_10');
  assert.equal(decisionOptionBucket(11), '11');
  assert.equal(decisionOptionBucket(255), '11');

  const options = ['"billing"', '"refund"', '"spam"'];
  const prompt = labelDecisionPrompt(options);
  assert.match(prompt, /Reply with ONLY the single option label and nothing else:\nA: "billing"\nB: "refund"\nC: "spam"$/);

  const stockReq = {
    messages: [{ role: 'system', content: 's' }, { role: 'user', content: decisionPrompt(options) }],
    options,
  };
  const labelReq = framedDecision(stockReq, 'label');
  assert.deepEqual(labelReq.options, ['A', 'B', 'C']);
  assert.equal(labelReq.messages.at(-1).content, prompt);

  // autoFramedScores MUST still probe ONLY ['value', 'result-object'] (2 frames + 2*K lone = 8 items for K=3)
  let probedItems = 0;
  const autoRes = await autoFramedScores(stockReq, 'auto', async items => {
    probedItems = items.length;
    return items.map((item, idx) => ({
      log_probs: item.options.map((_, j) => (idx === 0 ? -0.2 - j : -5.0)),
    }));
  });
  assert.equal(probedItems, 2 + 2 * options.length);
  assert.ok(autoRes.reply_frame === 'value' || autoRes.reply_frame === 'result-object');
  assert.deepEqual(Object.keys(autoRes.reply_masses).sort(), ['result-object', 'value']);
});

test('label mode fast-path settles with 1-token label options, bucketed temperature, and full telemetry', async () => {
  const traces = [];
  const scoreRequests = [];
  const driver = Object.assign(
    async () => { throw new Error('System-2 reasoning must not run when System-1 settles'); },
    {
      decide: async req => {
        scoreRequests.push(req);
        // Raw logits: option B ("refund") leads by 2.0 nats over A ("billing") and 4.0 over C ("spam").
        // With T=2.0 (fallback) maxProb would be ~0.71 (<0.85), but bucket "3_5" has T=0.5 so scaled gap is 4.0 nats => maxProb ~0.98!
        return { log_probs: [-2.5, -0.5, -4.5], tokens: [1, 1, 1], prompt_tokens: 42 };
      },
    },
  );
  const fn = loadVirtualNatlang({ 'route.nl': ROUTE_FN }, 'route.nl');
  const runtime = createNatlangRuntime({
    model: { driver },
    seed: { mode: 'backend' },
    trace: t => traces.push(t),
    compiler: {
      compiledDecisions: new Map([
        ['route', {
          mode: 'label',
          temperature: 2.0,
          temperaturesByOptions: { '2': 2.0, '3_5': 0.5, '6_10': 1.0, '11': 1.0 },
          fastThreshold: 0.85,
          marginThreshold: 0.60,
          logitMarginThreshold: 2.0,
        }],
      ]),
    },
  });

  const answer = await runtime.run(() => fn('Please refund my invoice.'));
  assert.equal(answer, 'refund');
  assert.equal(scoreRequests.length, 1);
  assert.equal(scoreRequests[0].open_reply, true);
  assert.deepEqual(scoreRequests[0].options, ['A', 'B', 'C']);
  assert.match(String(scoreRequests[0].messages.at(-1).content), /A: "billing"\nB: "refund"\nC: "spam"/);

  const event = traces.flatMap(t => t.events).find(e => e.kind === 'decision_readout' && e.phase === 'scored');
  assert.ok(event);
  assert.equal(event.fast_path, 'compiled-decision');
  assert.equal(event.fast_path_mode, 'label');
  assert.equal(event.temperature, 0.5);
  assert.equal(event.bucket, '3_5');
  assert.equal(event.chosen, 1);
  assert.ok(event.prob_margin > 0.9);
  assert.ok(Math.abs(event.logit_margin - 4.0) < 1e-6);
  assert.ok(event.confidence > 0.85 && event.confidence <= 1.0);
});

test('orderSymmetric scores forward + reversed orders in one scoreMany call and cancels positional bias', async () => {
  const batches = [];
  const decide = Object.assign(
    async () => { throw new Error('orderSymmetric must use scoreMany'); },
    {
      scoreMany: async items => {
        batches.push(items);
        // Simulate strong slot-A positional bias (+2.0) plus true signal for "spam" (+3.0):
        // Forward (A=billing, B=refund, C=spam): A gets +2.0, B gets 0.0, C gets +3.0 => C wins moderately
        // Reversed (A=spam, B=refund, C=billing): A gets +2.0+3.0=+5.0, B gets 0.0, C gets 0.0 => spam dominates!
        return items.map(item => {
          const text = String(item.messages.at(-1).content);
          const isReversed = text.includes('A: "spam"');
          return {
            status: 'fulfilled',
            value: isReversed
              ? { log_probs: [-0.1, -5.1, -5.1], tokens: [1, 1, 1], prompt_tokens: 30 }
              : { log_probs: [-1.1, -3.1, -0.1], tokens: [1, 1, 1], prompt_tokens: 30 },
          };
        });
      },
    },
  );
  const driver = Object.assign(
    async () => { throw new Error('System-2 must not run'); },
    { decide },
  );
  const traces = [];
  const fn = loadVirtualNatlang({ 'route.nl': ROUTE_FN }, 'route.nl');
  const runtime = createNatlangRuntime({
    model: { driver },
    seed: { mode: 'backend' },
    trace: t => traces.push(t),
    compiler: {
      compiledDecisions: new Map([
        ['route', {
          mode: 'label',
          orderSymmetric: true,
          temperature: 1.0,
          fastThreshold: 0.80,
          marginThreshold: 0.50,
        }],
      ]),
    },
  });

  const answer = await runtime.run(() => fn('Win a free prize now!'));
  assert.equal(answer, 'spam');
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 2);
  assert.deepEqual(batches[0][0].options, ['A', 'B', 'C']);
  assert.deepEqual(batches[0][1].options, ['A', 'B', 'C']);
  assert.match(String(batches[0][0].messages.at(-1).content), /A: "billing"\nB: "refund"\nC: "spam"/);
  assert.match(String(batches[0][1].messages.at(-1).content), /A: "spam"\nB: "refund"\nC: "billing"/);

  const event = traces.flatMap(t => t.events).find(e => e.kind === 'decision_readout' && e.phase === 'scored');
  assert.equal(event.order_symmetric, true);
  assert.equal(event.prompt_tokens, 60);
  // Probabilities averaged back into canonical order: index 2 ("spam") is highest
  assert.ok(event.probabilities[2] > 0.80);
  assert.ok(event.probabilities[2] > event.probabilities[0]);
});

test('Granite-Switch Decision LoRA is scoped strictly to System-1 and dropped on System-2 escalation', async () => {
  const fastRequests = [];
  const sys2ReasonRequests = [];
  const sys2ScoreRequests = [];
  const traces = [];

  const driver = Object.assign(
    async req => {
      sys2ReasonRequests.push(req);
      return { reasoning: 'Careful analysis points to billing.', text: '"billing"', calls: [] };
    },
    {
      decide: async req => {
        if (req.reasoning) {
          sys2ScoreRequests.push(req);
          return { log_probs: [-0.05, -4.0, -5.0], tokens: [2, 2, 2] };
        }
        fastRequests.push(req);
        // High top-1 prob (0.60) but fails conformal marginThreshold (0.60 - 0.35 = 0.25 < 0.50) -> escalate!
        return { log_probs: [Math.log(0.60), Math.log(0.35), Math.log(0.05)], tokens: [1, 1, 1] };
      },
    },
  );

  const fn = loadVirtualNatlang({ 'route.nl': ROUTE_FN }, 'route.nl');
  const runtime = createNatlangRuntime({
    model: { driver, decisionSamples: 1 },
    seed: { mode: 'backend' },
    trace: t => traces.push(t),
    compiler: {
      compiledDecisions: new Map([
        ['route', {
          mode: 'label',
          adapter: 'decision-head-lora-v1',
          temperature: 1.0,
          fastThreshold: 0.55,    // passes fastThreshold (0.60 >= 0.55)
          marginThreshold: 0.50,  // FAILS conformal margin (0.25 < 0.50)
        }],
      ]),
    },
  });

  const answer = await runtime.run(() => fn('Ambiguous invoice question.'));
  assert.equal(answer, 'billing');

  // System-1 fast pass HAD the Decision LoRA attached
  assert.equal(fastRequests.length, 1);
  assert.deepEqual(fastRequests[0].adapters, [{ id: 'decision-head-lora-v1', scale: 1 }]);
  assert.deepEqual(fastRequests[0].options, ['A', 'B', 'C']);

  // System-2 reasoning and scoring MUST NOT carry the Decision LoRA
  assert.equal(sys2ReasonRequests.length, 1);
  assert.equal(sys2ReasonRequests[0].adapters, undefined);
  assert.equal(sys2ScoreRequests.length, 1);
  assert.equal(sys2ScoreRequests[0].adapters, undefined);
  assert.deepEqual(sys2ScoreRequests[0].options, ['"billing"', '"refund"', '"spam"']);

  const esc = traces.flatMap(t => t.events).find(e => e.kind === 'decision_readout' && e.phase === 'fast_path_escalated');
  assert.ok(esc);
  assert.equal(esc.fast_path_escalated, 'below-margin-threshold');
  assert.equal(esc.fast_path_mode, 'label');
  assert.equal(esc.fast_path_adapter, 'decision-head-lora-v1');
  assert.ok(Math.abs(esc.prob_margin - 0.25) < 1e-6);
});

test('risk-floor override forces escalation even when maxProb and conformal margin clear thresholds', async () => {
  const traces = [];
  let sys2Ran = false;
  const driver = Object.assign(
    async () => {
      sys2Ran = true;
      return { reasoning: 'Actually spam.', text: '"spam"', calls: [] };
    },
    {
      decide: async req => {
        if (req.reasoning) return { log_probs: [-4.0, -4.0, -0.05], tokens: [2, 2, 2] };
        // billing=0.88, spam=0.11, refund=0.01 -> clears fastThreshold 0.85 and margin 0.70,
        // BUT spam=0.11 >= riskThresholds.spam (0.10) => MUST escalate!
        return { log_probs: [Math.log(0.88), Math.log(0.01), Math.log(0.11)], tokens: [1, 1, 1] };
      },
    },
  );
  const fn = loadVirtualNatlang({ 'route.nl': ROUTE_FN }, 'route.nl');
  const runtime = createNatlangRuntime({
    model: { driver, decisionSamples: 1 },
    seed: { mode: 'backend' },
    trace: t => traces.push(t),
    compiler: {
      compiledDecisions: new Map([
        ['route', {
          mode: 'label',
          temperature: 1.0,
          fastThreshold: 0.85,
          marginThreshold: 0.70,
          riskThresholds: { spam: 0.10 },
        }],
      ]),
    },
  });

  const answer = await runtime.run(() => fn('Suspicious billing email'));
  assert.equal(answer, 'spam');
  assert.equal(sys2Ran, true);
  const esc = traces.flatMap(t => t.events).find(e => e.kind === 'decision_readout' && e.phase === 'fast_path_escalated');
  assert.ok(esc);
  assert.equal(esc.fast_path_escalated, 'risk-floor:spam');
});

test('resolveDecisionHeadFromEnv auto-discovers /v1/natlang/decision-head and honors NATLANG_DECISION_HEAD=0 opt-out', async () => {
  const samplePayload = {
    schema: 'natlang.decision-head/1',
    mode: 'label',
    adapter: 'nnt1_decision_head_test',
    marginThreshold: 0.62,
    fastThreshold: 0.85,
    temperaturesByOptions: { '2': 1.2, '3_5': 0.9 },
    orderSymmetric: false,
  };
  const fakeFetch = async (url) => {
    if (String(url).endsWith('/v1/natlang/decision-head')) {
      return { ok: true, json: async () => samplePayload };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };

  // Auto-discovers from connected model server endpoint
  const found = await resolveDecisionHeadFromEnv({}, { fallbackEndpoint: 'http://127.0.0.1:9999/v1', fetchImpl: fakeFetch });
  assert.ok(found);
  assert.equal(found.source, 'http://127.0.0.1:9999/v1/natlang/decision-head');
  assert.equal(found.policy.mode, 'label');
  assert.equal(found.policy.adapter, 'nnt1_decision_head_test');
  assert.equal(found.policy.marginThreshold, 0.62);
  assert.equal(found.policy.temperaturesByOptions['2'], 1.2);

  // Opt-out disables auto-discovery and explicit paths
  const optedOut = await resolveDecisionHeadFromEnv(
    { NATLANG_DECISION_HEAD: '0', NATLANG_DECISION_HEAD_PATH: '/some/path' },
    { fallbackEndpoint: 'http://127.0.0.1:9999/v1', fetchImpl: fakeFetch },
  );
  assert.equal(optedOut, undefined);

  // Plain server returning 404 quietly returns undefined
  const missing = await resolveDecisionHeadFromEnv(
    {},
    { fallbackEndpoint: 'http://127.0.0.1:9999', fetchImpl: async () => ({ ok: false, status: 404 }) },
  );
  assert.equal(missing, undefined);

  // Local file loader path
  const local = await resolveDecisionHeadFromEnv(
    { NATLANG_DECISION_HEAD_PATH: '/fake/decision_head.json' },
    { loadLocalFile: () => samplePayload },
  );
  assert.ok(local);
  assert.equal(local.policy.adapter, 'nnt1_decision_head_test');
  assert.equal(parseDecisionHeadPolicy({ unrelated: true }), undefined);
});

test('finite-returns with model.compiledDecision auto-routes pure calls and keeps Folder/service calls in tool loop', async () => {
  const PURE_FN = [
    '---',
    'args: { note: string }',
    'returns: boolean',
    '---',
    'Decide whether the note is approved.',
    '',
  ].join('\n');
  const FOLDER_FN = [
    '---',
    'args: { repo: Folder }',
    'returns: boolean',
    '---',
    'Inspect the repository folder and return whether it is clean.',
    '',
  ].join('\n');

  let scoreCalls = 0;
  let toolLoopCalls = 0;
  const driver = Object.assign(
    async () => {
      toolLoopCalls += 1;
      return {
        text: '',
        calls: [['return_result', { value: true }]],
      };
    },
    {
      neuralese: true,
      decide: async (req) => {
        scoreCalls += 1;
        assert.deepEqual(req.options, ['A', 'B']);
        assert.equal(req.open_reply, true);
        return { log_probs: [-0.01, -6.0], tokens: [1, 1], prompt_tokens: 20 };
      },
    },
  );

  const pureFn = loadVirtualNatlang({ 'pure.nl': PURE_FN }, 'pure.nl');
  const folderFn = loadVirtualNatlang({ 'check.nl': FOLDER_FN }, 'check.nl');
  const runtime = createNatlangRuntime({
    model: {
      driver,
      decisionReadout: 'finite-returns',
      compiledDecision: {
        mode: 'label',
        temperature: 1.0,
        fastThreshold: 0.85,
        marginThreshold: 0.50,
        adapter: 'nnt1_dec_head',
      },
    },
    seed: { mode: 'backend' },
  });

  // 1. Pure boolean call without readout frontmatter auto-routes to fast 1-pass Decision Head
  const pureRes = await runtime.run(() => pureFn('Approved by manager.'));
  assert.equal(pureRes, true);
  assert.equal(scoreCalls, 1);
  assert.equal(toolLoopCalls, 0);

  // 2. Folder-taking boolean call MUST NOT skip eval tool loop under implicit finite-returns
  const folder = Folder.fromFiles({ 'README.md': 'hello' });
  const folderRes = await runtime.run(() => folderFn(folder));
  assert.equal(folderRes, true);
  assert.equal(scoreCalls, 1);
  assert.equal(toolLoopCalls, 1);
});

test('operatorSite renders extract operator matching learned_operators.py EXTRACT_PROMPT and framing', () => {
  const doc = 'Important audit finding: ' + 'x'.repeat(1000);
  const site = operatorSite({
    operator: 'extract',
    value: doc,
    purpose: 'Find the audit finding.',
  });
  assert.equal(site.operator, 'extract');
  assert.equal(site.compacted, true);
  assert.equal(site.messages.length, 2);
  assert.equal(site.messages[0].role, 'system');
  assert.equal(site.messages[0].content, EXTRACT_PROMPT);
  assert.equal(site.messages[1].role, 'user');
  assert.equal(site.messages[1].content, `Find the audit finding.\n\n${doc}`);
  assert.equal(site.state.before, 'Extracts from the documents, one per document:\n');
});
