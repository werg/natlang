import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CompiledSiteCache,
  chooseTierCrisp,
  compileOnCreateClosure,
  compiledCacheKey,
  createChooseTierPolicy,
  createHttpJitCompiler,
  createHttpJitConfig,
  parseCompileSiteEnv,
  resolveHttpJitConfigFromEnv,
} from '../dist/runtime/jit.js';
import {
  COMPILED_DECISION_SCHEMA,
  calibrateTemperature,
  scoreCompiledDecision,
} from '../dist/tune/decision-compile.js';
import { buildCompiledCasesModule, verifyCrispCandidate, wrapCrispFastPath } from '../dist/tune/crisp-promote.js';
import {
  createWhichScopesPolicy,
  createWorthRememberingPolicy,
  formatStageADemonstrations,
  worthRememberingCrisp,
} from '../dist/memory/experience-kb.js';
import { hoistReturnContract } from '../dist/native/contract-hoist.js';
import { rankBranchCandidates, runPrefixSharedBranchSearch } from '../dist/native/branch-search.js';
import { TypeEnv, parseType } from '../dist/native/types.js';

test('JIT chooseTier policy, provenance cache, and compile-on-creation closures', async () => {
  const baseStats = {
    siteId: 'triage::route.nl',
    callCount: 1,
    verifiedExampleCount: 0,
    refinementFailureRate: 0,
    meanDecisionConfidence: 0.92,
    repairRate: 0,
    isSynthesizedLiteral: false,
    hasCrispFastPath: false,
    hasCompiledWeights: false,
    hasTier15Weights: false,
    hasTier2Weights: false,
    compilerAvailable: true,
  };

  assert.equal(chooseTierCrisp(baseStats), '0');
  assert.equal(chooseTierCrisp({ ...baseStats, callCount: 2 }), '0.5');
  assert.equal(chooseTierCrisp({ ...baseStats, isSynthesizedLiteral: true }), '1');
  assert.equal(chooseTierCrisp({ ...baseStats, verifiedExampleCount: 8, refinementFailureRate: 0.25 }), '1.5');
  assert.equal(chooseTierCrisp({ ...baseStats, verifiedExampleCount: 120, repairRate: 0.2 }), '2');
  assert.equal(chooseTierCrisp({ ...baseStats, hasCrispFastPath: true }), 'crisp');

  const policy = createChooseTierPolicy({ mode: 'crisp' });
  assert.equal(await policy({ ...baseStats, callCount: 5 }), '1');

  const cache = new CompiledSiteCache(2);
  let compileCalls = 0;
  const compileFn = async () => {
    compileCalls += 1;
    return { adapterId: `ad-${compileCalls}`, nativeStateId: `ns-${compileCalls}` };
  };

  const e1 = await compileOnCreateClosure(
    cache,
    {
      siteId: 'screening::meets',
      resolvedHeaderText: 'Does candidate meet requirement?',
      partialArgsJson: JSON.stringify({ minYears: 5 }),
      compilerSha: 'comp-1',
      policySha: 'pol-1',
    },
    compileFn,
  );
  // Identical partial args hit cache
  const e2 = await compileOnCreateClosure(
    cache,
    {
      siteId: 'screening::meets',
      resolvedHeaderText: 'Does candidate meet requirement?',
      partialArgsJson: JSON.stringify({ minYears: 5 }),
      compilerSha: 'comp-1',
      policySha: 'pol-1',
    },
    compileFn,
  );
  assert.equal(compileCalls, 1);
  assert.equal(e2.cacheKey, e1.cacheKey);
  assert.equal(e2.hits, 1);

  // Different partial args produce distinct cache key & compile separately
  const e3 = await compileOnCreateClosure(
    cache,
    {
      siteId: 'screening::meets',
      resolvedHeaderText: 'Does candidate meet requirement?',
      partialArgsJson: JSON.stringify({ minYears: 10 }),
      compilerSha: 'comp-1',
      policySha: 'pol-1',
    },
    compileFn,
  );
  assert.equal(compileCalls, 2);
  assert.notEqual(e3.cacheKey, e1.cacheKey);
  assert.equal(cache.invalidatePolicy('pol-1'), 2);
  assert.equal(cache.size, 0);
  assert.notEqual(
    compiledCacheKey({ siteId: 's', headerSha: 'h', compilerSha: 'c', policySha: 'p1' }),
    compiledCacheKey({ siteId: 's', headerSha: 'h', compilerSha: 'c', policySha: 'p2' }),
  );
});

test('Compiled decision temperature calibration and asymmetric risk settlement', () => {
  const samples = [
    { logits: [5, 0, 0], targetIndex: 0 },
    { logits: [5, 0, 0], targetIndex: 0 },
    { logits: [5, 0, 0], targetIndex: 0 },
    { logits: [5, 0, 0], targetIndex: 1 },
    { logits: [0, 5, 0], targetIndex: 1 },
    { logits: [0, 5, 0], targetIndex: 1 },
    { logits: [0, 5, 0], targetIndex: 1 },
    { logits: [0, 5, 0], targetIndex: 2 },
  ];
  const cal = calibrateTemperature(samples);
  assert.ok(cal.temperature > 1.2, `expected temperature > 1.2, got ${cal.temperature}`);
  assert.ok(cal.nllAfter < cal.nllBefore);
  assert.ok(cal.eceAfter < cal.eceBefore);

  const artifact = {
    schema: COMPILED_DECISION_SCHEMA,
    siteId: 'pr::review.nl',
    labels: ['approve', 'block'],
    temperature: 1.0,
    fastThreshold: 0.70,
    riskThresholds: { block: 0.25 },
  };
  // approve ~0.731, block ~0.269 >= 0.25 risk floor -> must NOT settle
  const risky = scoreCompiledDecision(artifact, [1.0, 0.0]);
  assert.equal(risky.settled, false);
  assert.equal(risky.reason, 'risk-floor');

  // approve ~0.953, block ~0.047 < 0.25 -> fast-path settles
  const safe = scoreCompiledDecision(artifact, [3.0, 0.0]);
  assert.equal(safe.settled, true);
  assert.equal(safe.label, 'approve');
  assert.equal(safe.reason, 'fast-path');
});

test('Crisp fast-path verification enforces 0 FP on dev & confirmation and falls back cleanly', async () => {
  const makeCases = (prefix) => [
    { id: `${prefix}-1`, args: ['[SPAM] buy now'], expected: 'spam' },
    { id: `${prefix}-2`, args: ['invoice #123 failed'], expected: 'billing' },
    { id: `${prefix}-3`, args: ['app crashed on login'], expected: 'technical' },
    { id: `${prefix}-4`, args: ['[SPAM] free prize'], expected: 'spam' },
  ];

  const goodCrisp = (text) => (text.startsWith('[SPAM]') ? { hit: true, value: 'spam' } : { hit: false });
  const okReport = await verifyCrispCandidate(goodCrisp, { dev: makeCases('d'), confirmation: makeCases('c') });
  assert.equal(okReport.promoted, true);
  assert.equal(okReport.dev.falsePositives, 0);
  assert.equal(okReport.confirmation.coverage, 0.5);

  const badCrisp = (text) => (text.includes('failed') ? { hit: true, value: 'technical' } : { hit: false });
  const badReport = await verifyCrispCandidate(badCrisp, { dev: makeCases('d'), confirmation: makeCases('c') });
  assert.equal(badReport.promoted, false);
  assert.ok(badReport.dev.falsePositives > 0);

  const wrapped = wrapCrispFastPath(goodCrisp, async (t) => (t.includes('invoice') ? 'billing' : 'technical'));
  assert.equal(await wrapped.call('[SPAM] hi'), 'spam');
  assert.equal(await wrapped.call('invoice #9'), 'billing');
  assert.equal(wrapped.metrics.crispHits, 1);
  assert.equal(wrapped.metrics.neuralFallbacks, 1);
});

test('experience-KB policies are pluggable parts; Stage-A formatting of retrieved hits', async () => {
  const scopes = await createWhichScopesPolicy()({ taskGroup: 'sql', repoSha: 'abc', siteId: 'q.nl' });
  assert.deepEqual(scopes, ['natlang:global', 'group:sql', 'repo:abc', 'fn:q.nl']);
  assert.equal(worthRememberingCrisp({ taskId: 'h1', verifiedSuccess: true, wasRepairWin: false, heldExcluded: true, textLength: 50 }), false);
  assert.equal(worthRememberingCrisp({ taskId: 't1', verifiedSuccess: true, wasRepairWin: false, heldExcluded: false, textLength: 50 }), true);

  // nl and shadow need the natural-language policy; the crisp rule never stands in for it
  assert.throws(() => createWhichScopesPolicy({ mode: 'nl' }), /kb:whichScopes.*pass it as `nl`/);
  assert.throws(() => createWorthRememberingPolicy({ mode: 'shadow' }), /kb:worthRemembering/);
  const nlScopes = createWhichScopesPolicy({ mode: 'nl', nl: () => ['natlang:global'] });
  assert.deepEqual(await nlScopes({ taskGroup: 'sql' }), ['natlang:global']);

  const formatted = formatStageADemonstrations([
    { recordId: 'r-peer', scope: 'group:sql', kind: 'repair', text: 'Always use COALESCE on nullable window sums.',
      taskIds: ['task-B'], similarity: 0.9, weight: 0.71 },
  ]);
  assert.match(formatted, /\[group:sql \| repair \| w=0\.71\] Always use COALESCE/);
  assert.equal(formatStageADemonstrations([]), '');
});

test('Contract hoisting extracts union literals/schemas and fast-checks return values', () => {
  const env = new TypeEnv({});
  const unionContract = hoistReturnContract(parseType('"approve" | "block" | "escalate"'), env);
  assert.deepEqual(unionContract.allowedLiterals, ['"approve"', '"block"', '"escalate"']);
  assert.equal(unionContract.fastCheck('approve').ok, true);
  assert.equal(unionContract.fastCheck('unknown').ok, false);

  const recContract = hoistReturnContract(parseType('{ id: number; status: "ok" | "err" }'), env);
  assert.equal(recContract.jsonSchema.type, 'object');
  assert.deepEqual(recContract.jsonSchema.required, ['id', 'status']);
  assert.equal(recContract.fastCheck({ id: 1, status: 'ok' }).ok, true);
  assert.equal(recContract.fastCheck({ id: 'bad', status: 'ok' }).ok, false);
});

test('Prefix-shared branch@4 ranks crisp-first, verifier-second, and fires onBranchWin', async () => {
  const wins = [];
  const baseRequest = { messages: [{ role: 'user', content: 'solve' }], tools: [], seed: 42, temperature: 0 };
  const sampleTurn = async (req, idx) => {
    if (idx === 0) return { calls: [['return_result', { status: 'success', value: 'bad-label' }]], text: '' };
    if (idx === 1) return { calls: [], text: '', malformed_call: 'bad_json' };
    if (idx === 2) return { calls: [['return_result', { status: 'success', value: 'ok' }]], text: '' };
    return { calls: [['return_result', { status: 'success', value: 'ok' }]], text: '' };
  };
  const scores = [0.99, 0.95, 0.62, 0.88];
  const res = await runPrefixSharedBranchSearch(
    baseRequest,
    sampleTurn,
    {
      branches: 4,
      scoreBranch: (_turn, idx) => scores[idx],
      validateReturnValue: (v) => (v === 'ok' ? { ok: true } : { ok: false, reason: 'invalid label' }),
      onBranchWin: (w) => wins.push(w),
    },
    { callId: 'call-1', turnNumber: 1 },
  );
  // Branch 0 & 1 fail crisp checks despite higher verifier scores; branch 3 beats branch 2 on verifier score!
  assert.equal(res.selected.index, 3);
  assert.equal(res.branchWin, true);
  assert.equal(wins.length, 1);
  assert.equal(wins[0].pass1CrispOk, false);
  assert.equal(wins[0].selectedCrispOk, true);
  assert.equal(wins[0].selectedScore, 0.88);
  assert.deepEqual(rankBranchCandidates(res.ranked).map(c => c.index), [3, 2, 0, 1]);
});

test('Promoted crisp fast-paths emit standard cases.ts modules for runCrispCase', () => {
  const src = buildCompiledCasesModule(
    [
      {
        whenSource: '({ amount }) => typeof amount === "number" && amount > 1000',
        runSource: '() => "escalate"',
      },
    ],
    {
      promoted: true,
      reason: 'ok',
      dev: { total: 10, hits: 5, correctHits: 5, falsePositives: 0, errors: 0, coverage: 0.5 },
      confirmation: { total: 10, hits: 5, correctHits: 5, falsePositives: 0, errors: 0, coverage: 0.5 },
    },
  );
  assert.match(src, /export const cases = \[/);
  assert.match(src, /when: \(\{ amount \}\)/);
  assert.match(src, /run: \(\) => "escalate"/);

  assert.throws(() =>
    buildCompiledCasesModule(
      [{ whenSource: '() => true', runSource: '() => "x"' }],
      {
        promoted: false,
        reason: 'nonzero false positives',
        dev: { total: 10, hits: 5, correctHits: 4, falsePositives: 1, errors: 0, coverage: 0.5 },
        confirmation: { total: 10, hits: 5, correctHits: 5, falsePositives: 0, errors: 0, coverage: 0.5 },
      },
    ),
  );
});

test('createHttpJitCompiler posts site compile request to T3 Mode-P server and returns adapter+state', async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return {
      ok: true,
      status: 200,
      json: async () => ({ adapterId: 'ad-mode-p', nativeStateId: 'nzs-mode-p' }),
    };
  };
  const compile = createHttpJitCompiler('http://127.0.0.1:8775/', {
    scopes: ['natlang:global', 'group:sql'],
    fetchImpl: fakeFetch,
  });
  const res = await compile({
    siteId: 'sql::query.nl',
    resolvedHeaderText: 'You are inside this call: query(q: string): string',
    partialArgsJson: '["strict"]',
  });
  assert.deepEqual(res, { adapterId: 'ad-mode-p', nativeStateId: 'nzs-mode-p' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://127.0.0.1:8775/v1/natlang/compile-site');
  assert.equal(calls[0].body.site_id, 'sql::query.nl');
  assert.deepEqual(calls[0].body.scopes, ['natlang:global', 'group:sql']);
});

test('compiler.jit binds the compiled adapter and instruction state on the frame the model call reads, and records them', async () => {
  const host = await import('../dist/index.js');
  const { activeNativeAdapters, activeSoftStates } = await import('../dist/native/model-recording.js');
  const app = host.compileVirtualProject({ files: {
    'echo.nl': '---\nargs: { value: string }\nreturns: string\n---\nReturn value.\n',
    'main.ts': "import echo from './echo.nl'; export default echo;" } }, host, { target: 'node' });
  assert.equal(app.ok, true, host.formatDiagnostics(app.diagnostics));
  const actor = { architecture: 'fixture-native', checkpoint_sha256: 'a'.repeat(64),
    tokenizer_fingerprint: 'b'.repeat(64), embedding_weight_sha256: 'c'.repeat(64), consumption_modes: [] };
  const JIT_STATE = 'nzs1_' + 'a'.repeat(52);
  const states = new Map([[JIT_STATE, { id: JIT_STATE, metadata: { schema: 'neuralese.native-state/1', text: 'Return value.', ...actor } }]]);
  const neuralese = { store: { async pin() {}, async getNativeState(id) { return states.get(id); } },
    nativeStateConsumerForCall: async () => actor };
  const seen = [], compiled = [], traces = [];
  const driver = async request => {
    seen.push({ adapters: activeNativeAdapters().map(a => a.id), states: [...activeSoftStates()], request });
    return { calls: [['return_result', { status: 'success', value: 'ok' }]] };
  };
  driver.neuralese = true;
  const cache = new CompiledSiteCache(8);
  const runtime = host.createNatlangRuntime({ model: driver, neuralese, trace: trace => traces.push(trace), compiler: { jit: {
    cache, compilerSha: 'c'.repeat(12), policySha: 'p'.repeat(12),
    compile: async site => { compiled.push(site); return { adapterId: 'jit-adapter-1', nativeStateId: JIT_STATE }; } } } });
  const echo = app.require('main.ts').default;
  assert.equal(await runtime.run(() => echo('hi')), 'ok');
  assert.equal(await runtime.run(() => echo('again')), 'ok');
  assert.equal(compiled.length, 1, 'the second call is a cache hit');
  assert.equal(compiled[0].resolvedHeaderText, 'Return value.');
  assert.equal(seen.length, 2);
  for (const { adapters, states: soft, request } of seen) {
    assert.deepEqual(adapters, ['jit-adapter-1']);
    assert.deepEqual(soft, [JIT_STATE]);
    const opening = request.messages[1].content;
    assert.ok(Array.isArray(opening) && opening.some(part => part.type === 'native_state' && part.id === JIT_STATE));
    assert.ok(!opening.some(part => part.type === 'text' && part.text.includes('Return value.')), 'the state replaces its text');
  }
  const events = traces.flatMap(t => t.events ?? []);
  assert.ok(events.some(e => e.kind === 'jit_compile_bound' && e.adapter_id === 'jit-adapter-1' && e.native_state_id === JIT_STATE));
  assert.ok(events.some(e => e.kind === 'manifest' && e.weight_stack?.effective?.[0]?.id === 'jit-adapter-1'));
  assert.ok(traces.some(t => t.adaptation?.weights?.identity?.length === 64));

  const plain = async () => ({ calls: [['return_result', { status: 'success', value: 'plain' }]] });
  for (const [compile, pattern] of [[async () => { throw new Error('compile exploded'); }, /compile exploded/],
    [async () => ({ adapterId: null, nativeStateId: 'jit-state-1' }), /not a native-state block ID/]]) {
    const failing = host.createNatlangRuntime({ model: plain, trace: trace => traces.push(trace), compiler: { jit: {
      cache: new CompiledSiteCache(8), compilerSha: 'c', policySha: 'p', compile } } });
    assert.equal(await failing.run(() => echo('x')), 'plain', 'a failed compile leaves the call uncompiled');
    assert.ok(traces.flatMap(t => t.events ?? []).some(e => e.kind === 'jit_compile_error' && pattern.test(e.error)));
  }
});

test('createHttpJitConfig auto-discovers SHAs from /v1/natlang/compile-site/health or /health fallback and binds end-to-end', async () => {
  // 1) Co-hosted endpoint: /v1/natlang/compile-site/health answers directly
  const seenUrls = [];
  const cohostedFetch = async (url, init) => {
    seenUrls.push(`${init?.method ?? 'GET'} ${url}`);
    if (url.endsWith('/v1/natlang/compile-site/health')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, compilerSha: 'comp-cohosted', policySha: 'pol-cohosted' }) };
    }
    if (url.endsWith('/v1/natlang/compile-site')) {
      const body = JSON.parse(init.body);
      return {
        ok: true, status: 200,
        json: async () => ({ adapterId: 'nnt1_cohosted', nativeStateId: 'nzs1_' + 'b'.repeat(52), echoScopes: body.scopes }),
      };
    }
    return { ok: false, status: 404, text: async () => 'not found' };
  };
  const cohostedJit = await createHttpJitConfig('http://127.0.0.1:8097/', {
    scopes: ['natlang:global', 'group:math'],
    excludeTasks: ['held-1'],
    fetchImpl: cohostedFetch,
  });
  assert.equal(cohostedJit.compilerSha, 'comp-cohosted');
  assert.equal(cohostedJit.policySha, 'pol-cohosted');
  assert.deepEqual(seenUrls, ['GET http://127.0.0.1:8097/v1/natlang/compile-site/health']);

  // 2) Standalone t3_server fallback: /v1/natlang/compile-site/health returns 404, falls back to /health
  const fallbackUrls = [];
  const standaloneFetch = async (url, init) => {
    fallbackUrls.push(`${init?.method ?? 'GET'} ${url}`);
    if (url.endsWith('/v1/natlang/compile-site/health')) return { ok: false, status: 404 };
    if (url.endsWith('/health')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, compilerSha: 'comp-standalone', policySha: 'pol-standalone' }) };
    }
    return { ok: false, status: 404 };
  };
  const standaloneJit = await createHttpJitConfig('http://127.0.0.1:8775', { fetchImpl: standaloneFetch });
  assert.equal(standaloneJit.compilerSha, 'comp-standalone');
  assert.equal(standaloneJit.policySha, 'pol-standalone');
  assert.deepEqual(fallbackUrls, [
    'GET http://127.0.0.1:8775/v1/natlang/compile-site/health',
    'GET http://127.0.0.1:8775/health',
  ]);

  // 3) Explicit SHAs skip health probe entirely
  let probeCalled = false;
  const explicitJit = await createHttpJitConfig('http://127.0.0.1:8775', {
    compilerSha: 'explicit-c', policySha: 'explicit-p',
    fetchImpl: async () => { probeCalled = true; return { ok: false, status: 500 }; },
  });
  assert.equal(probeCalled, false);
  assert.equal(explicitJit.compilerSha, 'explicit-c');
  assert.equal(explicitJit.policySha, 'explicit-p');

  // 4) Unreachable health server with no explicit SHAs fails clearly
  await assert.rejects(
    () => createHttpJitConfig('http://127.0.0.1:8775', { fetchImpl: async () => ({ ok: false, status: 503 }) }),
    /did not provide compilerSha and policySha/,
  );

  // 5) Env resolution & auto-discovery: auto-ON when model server advertises /v1/natlang/compile-site/health,
  //    quietly absent on plain servers, respects NATLANG_COMPILE_SITE=0 opt-out, parses CSV scopes/excludeTasks
  assert.equal(parseCompileSiteEnv({}), undefined);
  assert.equal(await resolveHttpJitConfigFromEnv({}), undefined);
  assert.equal(parseCompileSiteEnv({ NATLANG_COMPILE_SITE_URL: 'http://127.0.0.1:8097', NATLANG_COMPILE_SITE: '0' }), undefined);
  const autoDiscovered = await resolveHttpJitConfigFromEnv({}, {
    fallbackEndpoint: 'http://127.0.0.1:8097/v1',
    fetchImpl: async url => url === 'http://127.0.0.1:8097/v1/natlang/compile-site/health'
      ? { ok: true, status: 200, json: async () => ({ ok: true, compilerSha: 'auto-c', policySha: 'auto-p' }) }
      : { ok: false, status: 404 },
  });
  assert.equal(autoDiscovered?.compilerSha, 'auto-c');
  assert.equal(autoDiscovered?.policySha, 'auto-p');
  assert.equal(await resolveHttpJitConfigFromEnv({ NATLANG_COMPILE_SITE: '0' }, {
    fallbackEndpoint: 'http://127.0.0.1:8097',
    fetchImpl: async () => { throw new Error('opt-out should not probe'); },
  }), undefined);
  assert.equal(await resolveHttpJitConfigFromEnv({}, {
    fallbackEndpoint: 'http://127.0.0.1:8097',
    fetchImpl: async () => ({ ok: false, status: 404 }),
  }), undefined);
  assert.deepEqual(
    parseCompileSiteEnv({
      NATLANG_COMPILE_SITE_URL: ' http://127.0.0.1:8097 ',
      NATLANG_COMPILE_SITE_SCOPES: 'natlang:global, group:sql , ',
      NATLANG_COMPILE_SITE_EXCLUDE_TASKS: 'task-a,task-b',
      NATLANG_COMPILE_SITE_TIMEOUT_MS: '5000',
    }),
    {
      endpoint: 'http://127.0.0.1:8097',
      scopes: ['natlang:global', 'group:sql'],
      excludeTasks: ['task-a', 'task-b'],
      timeoutMs: 5000,
    },
  );

  const posted = [];
  const envJit = await resolveHttpJitConfigFromEnv(
    {
      NATLANG_COMPILE_SITE_URL: 'http://127.0.0.1:8097',
      NATLANG_COMPILE_SITE_SCOPES: 'natlang:global,group:env',
      NATLANG_COMPILE_SITE_EXCLUDE_TASKS: 'held-99',
    },
    {
      fetchImpl: async (url, init) => {
        if (url.endsWith('/v1/natlang/compile-site/health')) {
          return { ok: true, status: 200, json: async () => ({ ok: true, compilerSha: 'env-c', policySha: 'env-p' }) };
        }
        posted.push({ url, body: JSON.parse(init.body) });
        return { ok: true, status: 200, json: async () => ({ adapterId: 'nnt1_env', nativeStateId: 'nzs1_' + 'c'.repeat(52) }) };
      },
    },
  );
  assert.ok(envJit);

  // 6) End-to-end binding in kernel.ts using the env-resolved createHttpJitConfig object
  const host = await import('../dist/index.js');
  const { activeNativeAdapters, activeSoftStates } = await import('../dist/native/model-recording.js');
  const { parseArgs } = await import('../dist/cli/args.js');
  const parsed = parseArgs(['run', 'app', '--compile-site-url', 'http://127.0.0.1:8097']);
  assert.equal(parsed.options.get('--compile-site-url'), 'http://127.0.0.1:8097');

  const app = host.compileVirtualProject({ files: {
    'greet.nl': '---\nargs: { name: string }\nreturns: string\n---\nGreet name warmly.\n',
    'main.ts': "import greet from './greet.nl'; export default greet;" } }, host, { target: 'node' });
  assert.equal(app.ok, true);
  const actor = { architecture: 'fixture-native', checkpoint_sha256: 'a'.repeat(64),
    tokenizer_fingerprint: 'b'.repeat(64), embedding_weight_sha256: 'c'.repeat(64), consumption_modes: [] };
  const ENV_STATE = 'nzs1_' + 'c'.repeat(52);
  const states = new Map([[ENV_STATE, { id: ENV_STATE, metadata: { schema: 'neuralese.native-state/1', text: 'Greet name warmly.', ...actor } }]]);
  const neuralese = { store: { async pin() {}, async getNativeState(id) { return states.get(id); } },
    nativeStateConsumerForCall: async () => actor };
  const seenCalls = [];
  const driver = async request => {
    seenCalls.push({ adapters: activeNativeAdapters().map(a => a.id), states: [...activeSoftStates()], request });
    return { calls: [['return_result', { status: 'success', value: 'hello!' }]] };
  };
  driver.neuralese = true;
  const runtime = host.createNatlangRuntime({ model: driver, neuralese, compiler: { jit: envJit } });
  const greet = app.require('main.ts').default;
  assert.equal(await runtime.run(() => greet('Ada')), 'hello!');
  assert.equal(await runtime.run(() => greet('Grace')), 'hello!');
  assert.equal(posted.length, 1, 'second invocation hits CompiledSiteCache');
  assert.deepEqual(posted[0].body.scopes, ['natlang:global', 'group:env']);
  assert.deepEqual(posted[0].body.exclude_tasks, ['held-99']);
  assert.equal(seenCalls.length, 2);
  for (const call of seenCalls) {
    assert.deepEqual(call.adapters, ['nnt1_env']);
    assert.deepEqual(call.states, [ENV_STATE]);
  }
});

test('stochastic variational/retrieval JIT forwards sampling params, bypasses cache, and emits variational_rollout', async () => {
  const host = await import('../dist/index.js');
  const app = host.compileVirtualProject({ files: {
    'solve.nl': '---\nargs: { x: string }\nreturns: string\n---\nSolve x.\n',
    'main.ts': "import solve from './solve.nl'; export default solve;" } }, host, { target: 'node' });
  assert.equal(app.ok, true);
  const actor = { architecture: 'fixture-native', checkpoint_sha256: 'a'.repeat(64),
    tokenizer_fingerprint: 'b'.repeat(64), embedding_weight_sha256: 'c'.repeat(64), consumption_modes: [] };
  const S1 = 'nzs1_' + 'd'.repeat(52);
  const S2 = 'nzs1_' + 'e'.repeat(52);
  const states = new Map([
    [S1, { id: S1, metadata: { schema: 'neuralese.native-state/1', text: 'Solve x.', ...actor } }],
    [S2, { id: S2, metadata: { schema: 'neuralese.native-state/1', text: 'Solve x.', ...actor } }],
  ]);
  const neuralese = { store: { async pin() {}, async getNativeState(id) { return states.get(id); } },
    nativeStateConsumerForCall: async () => actor };

  const posted = [];
  let seq = 0;
  const fakeFetch = async (url, init) => {
    if (url.endsWith('/v1/natlang/compile-site/health')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, compilerSha: 'var-c', policySha: 'var-p' }) };
    }
    const body = JSON.parse(init.body);
    posted.push(body);
    seq += 1;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        adapterId: `nnt1_var_${seq}`,
        nativeStateId: seq === 1 ? S1 : S2,
        variationalRollout: {
          sample_variational: body.sample_variational,
          sample_retrieval: body.sample_retrieval,
          retrieval_temperature: body.retrieval_temperature,
          entries: [{ scope: 'natlang:global', record_id: `rec_${seq}`, old_log_q: -1.5, z_sample: [0.1, 0.2] }],
        },
      }),
    };
  };

  // Verify env parsing for stochastic JIT sampling options
  assert.deepEqual(
    parseCompileSiteEnv({
      NATLANG_COMPILE_SITE_URL: 'http://127.0.0.1:8775',
      NATLANG_COMPILE_SITE_SAMPLE_VARIATIONAL: '1',
      NATLANG_COMPILE_SITE_SAMPLE_RETRIEVAL: 'true',
      NATLANG_COMPILE_SITE_RETRIEVAL_TEMPERATURE: '0.25',
      NATLANG_COMPILE_SITE_SAMPLE_SEED: '42',
    }),
    {
      endpoint: 'http://127.0.0.1:8775',
      sampleVariational: true,
      sampleRetrieval: true,
      retrievalTemperature: 0.25,
      sampleSeed: 42,
    },
  );

  const jit = await createHttpJitConfig('http://127.0.0.1:8775', {
    sampleVariational: true,
    sampleRetrieval: true,
    retrievalTemperature: 0.25,
    sampleSeed: 77,
    fetchImpl: fakeFetch,
  });
  const traces = [];
  const driver = async () => ({ calls: [['return_result', { status: 'success', value: 'done' }]] });
  driver.neuralese = true;
  const runtime = host.createNatlangRuntime({ model: driver, neuralese, trace: t => traces.push(t), compiler: { jit } });
  const solve = app.require('main.ts').default;
  assert.equal(await runtime.run(() => solve('a')), 'done');
  assert.equal(await runtime.run(() => solve('b')), 'done');

  // Cache MUST be bypassed when stochastic sampling is active!
  assert.equal(posted.length, 2, 'stochastic sampling must bypass CompiledSiteCache on every call');
  assert.equal(jit.cache.size, 0, 'stochastic draws must not pollute deterministic LRU cache');
  assert.equal(posted[0].sample_variational, true);
  assert.equal(posted[0].sample_retrieval, true);
  assert.equal(posted[0].retrieval_temperature, 0.25);
  assert.equal(typeof posted[0].sample_seed, 'number');
  assert.equal(typeof posted[1].sample_seed, 'number');
  assert.notEqual(posted[0].sample_seed, posted[1].sample_seed, 'distinct calls get distinct per-call seeds');

  const boundEvents = traces.flatMap(t => t.events ?? []).filter(e => e.kind === 'jit_compile_bound');
  assert.equal(boundEvents.length, 2);
  assert.equal(boundEvents[0].variational_rollout?.entries?.[0]?.record_id, 'rec_1');
  assert.equal(boundEvents[1].variational_rollout?.entries?.[0]?.record_id, 'rec_2');
  assert.equal(boundEvents[0].sample_seed, posted[0].sample_seed);
});

test('CompiledSiteCache honors kbGeneration, TTL expiry, and KB reload invalidation', async () => {
  // 1. kbGeneration distinguishes provenance keys & TTL expires stale entries
  const cache = new CompiledSiteCache(16, 100);
  const baseProv = { siteId: 's1', headerSha: 'h1', compilerSha: 'c1', policySha: 'p1', kbGeneration: 'gen1' };
  cache.put({ tier: '1', provenance: baseProv, adapterId: 'a1', nativeStateId: 'n1', createdAtMs: 1000 });
  assert.equal(cache.get(baseProv, 1050)?.adapterId, 'a1');
  assert.equal(cache.get({ ...baseProv, kbGeneration: 'gen2' }, 1050), undefined);
  assert.equal(cache.get(baseProv, 1150), undefined, 'TTL expiry must evict stale pre-reload entry');

  // 2. createHttpJitConfig auto-enables TTL when hasKb=true and invalidates cache when kbReloadCount changes
  let reloadCount = 0;
  let calls = 0;
  const fakeFetch = async (url, init) => {
    if (String(url).endsWith('/health')) {
      return new Response(JSON.stringify({
        ok: true, compilerSha: 'csha', policySha: 'psha', hasKb: true, kbGeneration: 'g0', kbReloadCount: 0,
      }), { status: 200 });
    }
    calls += 1;
    return new Response(JSON.stringify({
      adapterId: `ad_${calls}`, nativeStateId: `ns_${calls}`, kbGeneration: `g${reloadCount}`, kbReloadCount: reloadCount,
    }), { status: 200 });
  };
  const cfg = await createHttpJitConfig('http://127.0.0.1:9999', { fetchImpl: fakeFetch, cacheTtlMs: 5000 });
  cfg.cache.put({
    tier: '1',
    provenance: { siteId: 'old', headerSha: 'oh', compilerSha: 'csha', policySha: 'psha' },
    adapterId: 'old_ad',
    nativeStateId: 'old_ns',
    createdAtMs: Date.now(),
  });
  assert.equal(cfg.cache.size, 1);
  // First compile at reloadCount=0 keeps existing cache entry
  await cfg.compile({ siteId: 's1', resolvedHeaderText: 'hdr' });
  assert.equal(cfg.cache.size, 1);
  // Server reloads KB (reloadCount -> 1) -> onKbMeta invalidates pre-reload cache entries!
  reloadCount = 1;
  await cfg.compile({ siteId: 's2', resolvedHeaderText: 'hdr2' });
  assert.equal(cfg.cache.size, 0, 'KB reload bump must invalidate stale cached artifacts');
});

