import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  CompiledSiteCache,
  DURABLE_SUPPORT_SCHEMA_VERSION,
  SiteSupportTraceBuffer,
  buildJitCallContextQuery,
  chooseTierCrisp,
  compileOnCreateClosure,
  compiledCacheKey,
  createChooseTierPolicy,
  createHttpJitCompiler,
  createHttpJitConfig,
  parseCompileSiteEnv,
  parseDurableSupportStoreEnv,
  recordDelayedOutcome,
  recordDomainRuleRevision,
  recordVerifiedJitSupport,
  resolveHttpJitConfigFromEnv,
} from '../dist/runtime/jit.js';
import { FileDurableJitSupportStore } from '../dist/runtime/jit-support-store-node.js';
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
  assert.equal(compiled.length, 2, 'distinct live arguments produce distinct compiles');
  assert.equal(compiled[0].resolvedHeaderText, 'Return value.');
  assert.match(compiled[0].queryText, /hi/);
  assert.match(compiled[1].queryText, /again/);
  assert.equal(compiled[1].supportTraces, undefined, 'default oracle_only policy must not auto-record bare typed returns');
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
  const discoveredQueries = [];
  const autoDiscovered = await resolveHttpJitConfigFromEnv({
    NATLANG_JIT_SUPPORT_PERSIST: '0',
    NATLANG_COMPILE_SITE_STATIC_QUERY: '1',
    NATLANG_COMPILE_SITE_EXCLUDE_TASKS: 'held-out',
  }, {
    fallbackEndpoint: 'http://127.0.0.1:8097/v1',
    fetchImpl: async (url, init) => {
      if (url.endsWith('/health')) return Response.json({ ok: true, compilerSha: 'auto-c', policySha: 'auto-p' });
      discoveredQueries.push(JSON.parse(init.body));
      return Response.json({ adapterId: 'nnt1_auto' });
    },
  });
  assert.equal(autoDiscovered?.supportPersist, false);
  assert.equal(autoDiscovered?.includeCallContext, false);
  await autoDiscovered.compile({siteId: 'auto', resolvedHeaderText: 'Ask a question.'});
  assert.deepEqual(discoveredQueries[0].exclude_tasks, ['held-out']);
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
  assert.equal(posted.length, 2, 'distinct live arguments compile with distinct live call-context queries');
  assert.deepEqual(posted[0].body.scopes, ['natlang:global', 'group:env']);
  assert.deepEqual(posted[0].body.exclude_tasks, ['held-99']);
  assert.match(posted[0].body.query_text, /Ada/);
  assert.match(posted[1].body.query_text, /Grace/);
  assert.equal(posted[1].body.support_traces, undefined, 'default oracle_only policy must not feed back unverified typed returns');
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

test('live JIT sends bounded call-context queryText, distinct cache keys, same-site supportTraces, and honors opt-outs', async () => {
  const host = await import('../dist/index.js');

  // 1. Direct CompiledSiteCache & compileOnCreateClosure key separation on queryText & supportTraces
  const directCache = new CompiledSiteCache(16);
  let directCalls = 0;
  const directCompile = async () => ({ adapterId: `ad-${++directCalls}`, nativeStateId: null });
  const baseReq = {
    siteId: 'math::solve',
    resolvedHeaderText: 'Solve the equation.',
    compilerSha: 'c-sha',
    policySha: 'p-sha',
  };
  const q1 = await compileOnCreateClosure(directCache, { ...baseReq, queryText: 'Solve\nArgs: x="alpha"' }, directCompile);
  const q1Repeat = await compileOnCreateClosure(directCache, { ...baseReq, queryText: 'Solve\nArgs: x="alpha"' }, directCompile);
  const q2 = await compileOnCreateClosure(directCache, { ...baseReq, queryText: 'Solve\nArgs: x="beta"' }, directCompile);
  const q1WithTrace = await compileOnCreateClosure(
    directCache,
    { ...baseReq, queryText: 'Solve\nArgs: x="alpha"', supportTraces: ['solve: Solve\nInput: x="alpha"\nResult: "42"'] },
    directCompile,
  );
  assert.equal(q1Repeat.cacheKey, q1.cacheKey, 'identical queryText hits cache');
  assert.equal(q1Repeat.hits, 1);
  assert.notEqual(q2.cacheKey, q1.cacheKey, 'distinct queryText must not collide in CompiledSiteCache');
  assert.notEqual(q1WithTrace.cacheKey, q1.cacheKey, 'distinct supportTraces must not collide in CompiledSiteCache');
  assert.equal(directCalls, 3);

  // Bounded deterministic query builder handles huge inputs and circular objects cleanly
  const circular = { b: 2, a: 'x'.repeat(2000) };
  circular.self = circular;
  const boundedQ = buildJitCallContextQuery({
    siteId: 's',
    name: 'inspect',
    resolvedHeaderText: 'Inspect payload '.repeat(80),
    args: [{ name: 'payload', value: circular }],
    recentError: 'timeout on prior attempt',
    maxChars: 512,
  });
  assert.ok(boundedQ.length <= 512, `queryText must be bounded (got ${boundedQ.length})`);
  assert.match(boundedQ, /Prior error: timeout on prior attempt/);
  assert.match(boundedQ, /\[circular\]/);

  // Ring buffer bounds per-site history cleanly
  const ring = new SiteSupportTraceBuffer(2);
  ring.recordSuccess('s1', 't1');
  ring.recordSuccess('s1', 't2');
  ring.recordSuccess('s1', 't3');
  assert.deepEqual(ring.getTraces('s1'), ['t2', 't3']);

  // 2. End-to-end runtime invocations: (a) distinct live query_text, (b) distinct cache keys, (c) support_traces + prior error
  const app = host.compileVirtualProject({ files: {
    'classify.nl': '---\nargs: { ticket: string }\nreturns: string\n---\nClassify the support ticket.\n',
    'main.ts': "import classify from './classify.nl'; export default classify;" } }, host, { target: 'node' });
  assert.equal(app.ok, true);
  const classify = app.require('main.ts').default;

  const actor = { architecture: 'fixture-native', checkpoint_sha256: 'a'.repeat(64),
    tokenizer_fingerprint: 'b'.repeat(64), embedding_weight_sha256: 'c'.repeat(64), consumption_modes: [] };
  const S1 = 'nzs1_' + 'a'.repeat(52);
  const S2 = 'nzs1_' + 'b'.repeat(52);
  const S3 = 'nzs1_' + 'c'.repeat(52);
  const states = new Map([
    [S1, { id: S1, metadata: { schema: 'neuralese.native-state/1', text: 'Classify the support ticket.', ...actor } }],
    [S2, { id: S2, metadata: { schema: 'neuralese.native-state/1', text: 'Classify the support ticket.', ...actor } }],
    [S3, { id: S3, metadata: { schema: 'neuralese.native-state/1', text: 'Classify the support ticket.', ...actor } }],
  ]);
  const neuralese = { store: { async pin() {}, async getNativeState(id) { return states.get(id); } },
    nativeStateConsumerForCall: async () => actor };

  const posted = [];
  let seq = 0;
  const fakeFetch = async (url, init) => {
    if (String(url).endsWith('/v1/natlang/compile-site/health')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, compilerSha: 'live-c', policySha: 'live-p', hasWriter: true }) };
    }
    const body = JSON.parse(init.body);
    posted.push(body);
    seq += 1;
    const stateId = seq === 1 ? S1 : seq === 2 ? S2 : S3;
    return { ok: true, status: 200, json: async () => ({ adapterId: `ad-${seq}`, nativeStateId: stateId }) };
  };

  const liveJit = await createHttpJitConfig('http://127.0.0.1:8775', { fetchImpl: fakeFetch, maxSupportTraces: 2 });
  const traces = [];
  let shouldFail = false;
  const driver = async () => {
    if (shouldFail) return { calls: [['return_result', { status: 'failed', value: 'bad-parse' }]] };
    return { calls: [['return_result', { status: 'success', value: posted.length === 1 ? 'billing' : 'infra' }]] };
  };
  driver.neuralese = true;
  const runtime = host.createNatlangRuntime({ model: driver, neuralese, trace: t => traces.push(t), compiler: { jit: liveJit } });

  // Call 1: live arg "invoice #404", no support traces yet
  assert.equal(await runtime.run(() => classify('invoice #404')), 'billing');
  assert.equal(posted.length, 1);
  assert.ok(posted[0].query_text && posted[0].query_text.includes('invoice #404'));
  assert.equal(posted[0].support_traces, undefined);

  // Call 2: under default supportTracePolicy ('oracle_only'), Call 1's unverified typed return MUST NOT
  // be auto-fed back as support_traces, while live query_text still distinguishes cache keys
  assert.equal(await runtime.run(() => classify('gpu oom crash')), 'infra');
  assert.equal(posted.length, 2);
  assert.ok(posted[1].query_text && posted[1].query_text.includes('gpu oom crash'));
  assert.notEqual(posted[1].query_text, posted[0].query_text);
  assert.equal(posted[1].support_traces, undefined, 'default oracle_only must not feed unverified typed returns');

  const bound = traces.flatMap(t => t.events ?? []).filter(e => e.kind === 'jit_compile_bound');
  assert.equal(bound.length, 2);
  assert.notEqual(bound[0].cache_key, bound[1].cache_key, 'distinct live inputs must produce distinct cache keys');
  assert.notEqual(bound[0].query_sha, bound[1].query_sha);
  assert.equal(bound[1].support_traces_count, undefined);

  // Explicit oracle verification via recordVerifiedJitSupport(...) feeds verified support_traces to Call 3
  const siteId = posted[0].site_id;
  recordVerifiedJitSupport(runtime, siteId, 'classify: verified invoice #404 -> "billing"');

  // Call 3 fails -> Call 4 receives prior error context in query_text + the explicitly verified support trace
  shouldFail = true;
  await assert.rejects(() => runtime.run(() => classify('ambiguous case')));
  shouldFail = false;
  assert.equal(await runtime.run(() => classify('ambiguous case')), 'infra');
  assert.equal(posted.length, 4);
  assert.match(posted[2].support_traces?.[0] ?? '', /verified invoice #404/);
  assert.match(posted[3].query_text, /Prior error:/);
  assert.equal(posted[3].support_traces?.length, 1);
  assert.match(posted[3].support_traces[0], /verified invoice #404/);
  const boundAfterVerified = traces.flatMap(t => t.events ?? []).filter(e => e.kind === 'jit_compile_bound');
  assert.equal(boundAfterVerified[2].support_traces_count, 1);

  assert.deepEqual(traces.flatMap(t => t.events).filter(e => e.kind === 'call_retrieval_query').map(e => e.query_text),
    posted.map(request => request.query_text));
  const trainingTraces = [];
  const plainRuntime = host.createNatlangRuntime({ model: driver, neuralese, trace: t => trainingTraces.push(t) });
  await plainRuntime.run(() => classify('invoice #404'));
  assert.equal(trainingTraces.flatMap(t => t.events).find(e => e.kind === 'call_retrieval_query').query_text, posted[0].query_text);

  // 2b. Explicit opt-in via supportTracePolicy: 'typed_return' AND env NATLANG_COMPILE_SITE_UNVERIFIED_SUPPORT=1
  assert.deepEqual(
    parseCompileSiteEnv({
      NATLANG_COMPILE_SITE_URL: 'http://127.0.0.1:8775',
      NATLANG_COMPILE_SITE_UNVERIFIED_SUPPORT: '1',
    }),
    {
      endpoint: 'http://127.0.0.1:8775',
      supportTracePolicy: 'typed_return',
    },
  );
  const typedPosted = [];
  const typedJit = await resolveHttpJitConfigFromEnv(
    {
      NATLANG_COMPILE_SITE_URL: 'http://127.0.0.1:8775',
      NATLANG_COMPILE_SITE_UNVERIFIED_SUPPORT: '1',
    },
    {
      maxSupportTraces: 2,
      fetchImpl: async (url, init) => {
        if (String(url).endsWith('/v1/natlang/compile-site/health')) {
          return { ok: true, status: 200, json: async () => ({ ok: true, compilerSha: 'tr-c', policySha: 'tr-p', hasWriter: true }) };
        }
        typedPosted.push(JSON.parse(init.body));
        return { ok: true, status: 200, json: async () => ({ adapterId: `ad-tr-${typedPosted.length}`, nativeStateId: S1 }) };
      },
    },
  );
  assert.equal(typedJit?.supportTracePolicy, 'typed_return');
  const typedRuntime = host.createNatlangRuntime({ model: driver, neuralese, compiler: { jit: typedJit } });
  await typedRuntime.run(() => classify('typed-first'));
  await typedRuntime.run(() => classify('typed-second'));
  assert.equal(typedPosted.length, 2);
  assert.equal(typedPosted[0].support_traces, undefined);
  assert.equal(typedPosted[1].support_traces?.length, 1);
  assert.match(typedPosted[1].support_traces[0], /typed-first/);

  // Direct config supportTracePolicy: 'typed_return' works identically without env var
  const directTypedPosted = [];
  const directTypedJit = await createHttpJitConfig('http://127.0.0.1:8775', {
    supportTracePolicy: 'typed_return',
    fetchImpl: async (url, init) => {
      if (String(url).endsWith('/v1/natlang/compile-site/health')) {
        return { ok: true, status: 200, json: async () => ({ ok: true, compilerSha: 'dt-c', policySha: 'dt-p', hasWriter: true }) };
      }
      directTypedPosted.push(JSON.parse(init.body));
      return { ok: true, status: 200, json: async () => ({ adapterId: `ad-dt-${directTypedPosted.length}`, nativeStateId: S1 }) };
    },
  });
  const directTypedRuntime = host.createNatlangRuntime({ model: driver, neuralese, compiler: { jit: directTypedJit } });
  await directTypedRuntime.run(() => classify('direct-first'));
  await directTypedRuntime.run(() => classify('direct-second'));
  assert.equal(directTypedPosted[1].support_traces?.length, 1);
  assert.match(directTypedPosted[1].support_traces[0], /direct-first/);

  // 2c. Under default 'oracle_only', a call that passes explicit runtime `ensures:` postconditions DOES record
  const ensuredApp = host.compileVirtualProject({ files: {
    'checked.nl': '---\nargs: { ticket: string }\nreturns: string\nensures:\n  - check: "result.length > 0"\n---\nClassify the support ticket.\n',
    'main.ts': "import checked from './checked.nl'; export default checked;" } }, host, { target: 'node' });
  assert.equal(ensuredApp.ok, true, host.formatDiagnostics(ensuredApp.diagnostics));
  const checked = ensuredApp.require('main.ts').default;
  const ensuredPosted = [];
  const ensuredJit = await createHttpJitConfig('http://127.0.0.1:8775', {
    fetchImpl: async (url, init) => {
      if (String(url).endsWith('/v1/natlang/compile-site/health')) {
        return { ok: true, status: 200, json: async () => ({ ok: true, compilerSha: 'en-c', policySha: 'en-p', hasWriter: true }) };
      }
      ensuredPosted.push(JSON.parse(init.body));
      return { ok: true, status: 200, json: async () => ({ adapterId: `ad-en-${ensuredPosted.length}`, nativeStateId: S1 }) };
    },
  });
  const ensuredRuntime = host.createNatlangRuntime({
    model: driver,
    neuralese,
    compiler: { jit: ensuredJit },
  });
  assert.equal(await ensuredRuntime.run(() => checked('ensured-first')), 'infra');
  assert.equal(await ensuredRuntime.run(() => checked('ensured-second')), 'infra');
  assert.equal(ensuredPosted.length, 2);
  assert.equal(ensuredPosted[0].support_traces, undefined);
  assert.equal(ensuredPosted[1].support_traces?.length, 1);
  assert.match(ensuredPosted[1].support_traces[0], /ensured-first/);

  // 3. (d) Opt-outs restore static-header-only behavior and share one cache entry across distinct live args
  assert.deepEqual(
    parseCompileSiteEnv({
      NATLANG_COMPILE_SITE_URL: 'http://127.0.0.1:8775',
      NATLANG_COMPILE_SITE_STATIC_QUERY: '1',
      NATLANG_COMPILE_SITE_SUPPORT_TRACES: '0',
    }),
    {
      endpoint: 'http://127.0.0.1:8775',
      includeCallContext: false,
      includeSupportTraces: false,
    },
  );

  const staticPosted = [];
  const staticJit = await resolveHttpJitConfigFromEnv(
    {
      NATLANG_COMPILE_SITE_URL: 'http://127.0.0.1:8775',
      NATLANG_COMPILE_SITE_STATIC_QUERY: '1',
      NATLANG_COMPILE_SITE_SUPPORT_TRACES: '0',
    },
    {
      fetchImpl: async (url, init) => {
        if (String(url).endsWith('/v1/natlang/compile-site/health')) {
          return { ok: true, status: 200, json: async () => ({ ok: true, compilerSha: 'st-c', policySha: 'st-p', hasWriter: true }) };
        }
        staticPosted.push(JSON.parse(init.body));
        return { ok: true, status: 200, json: async () => ({ adapterId: 'ad-static', nativeStateId: S1 }) };
      },
    },
  );
  assert.ok(staticJit);
  const staticRuntime = host.createNatlangRuntime({ model: driver, neuralese, compiler: { jit: staticJit } });
  assert.equal(await staticRuntime.run(() => classify('first distinct ticket')), 'infra');
  assert.equal(await staticRuntime.run(() => classify('second distinct ticket')), 'infra');
  assert.equal(staticPosted.length, 1, 'opt-out restores static-header-only cache hit across distinct args');
  assert.equal(staticPosted[0].query_text, undefined);
  assert.equal(staticPosted[0].support_traces, undefined);

  // 4. Writer-less T3 server (hasWriter: false) auto-disables support_traces while keeping live query_text
  const noWriterPosted = [];
  const noWriterJit = await createHttpJitConfig('http://127.0.0.1:8775', {
    fetchImpl: async (url, init) => {
      if (String(url).endsWith('/v1/natlang/compile-site/health')) {
        return { ok: true, status: 200, json: async () => ({ ok: true, compilerSha: 'nw-c', policySha: 'nw-p', hasWriter: false }) };
      }
      noWriterPosted.push(JSON.parse(init.body));
      return { ok: true, status: 200, json: async () => ({ adapterId: 'ad-nw', nativeStateId: S1 }) };
    },
  });
  assert.equal(noWriterJit.includeSupportTraces, false);
  const noWriterRuntime = host.createNatlangRuntime({ model: driver, neuralese, compiler: { jit: noWriterJit } });
  await noWriterRuntime.run(() => classify('alpha'));
  await noWriterRuntime.run(() => classify('beta'));
  assert.equal(noWriterPosted.length, 2);
  assert.match(noWriterPosted[0].query_text, /alpha/);
  assert.match(noWriterPosted[1].query_text, /beta/);
  assert.equal(noWriterPosted[1].support_traces, undefined, 'writer-less server must not receive support_traces');
});

test('durable cross-session JIT support: delayed outcomes, restart reload, rule revisions, leakage guards, and opt-out', async () => {
  const host = await import('../dist/index.js');
  const tmpDir = mkdtempSync(join(tmpdir(), 'natlang-jit-support-'));
  const storePath = join(tmpDir, 'jit-support.jsonl');
  const optOutStorePath = join(tmpDir, 'opt-out-support.jsonl');

  const origStoreEnv = process.env.NATLANG_JIT_SUPPORT_STORE;
  const origPersistEnv = process.env.NATLANG_JIT_SUPPORT_PERSIST;

  try {
    const app = host.compileVirtualProject({
      files: {
        'triage.nl': '---\nargs: { ticket: string }\nreturns: string\n---\nTriage the support ticket.\n',
        'checked.nl': '---\nargs: { ticket: string }\nreturns: string\nensures:\n  - check: "result.length > 0"\n---\nChecked triage ticket.\n',
        'main.ts': "import triage from './triage.nl'; import checked from './checked.nl'; export { triage, checked };",
      },
    }, host, { target: 'node' });
    assert.equal(app.ok, true, host.formatDiagnostics(app.diagnostics));
    const { triage, checked } = app.require('main.ts');

    const actor = {
      architecture: 'fixture-native',
      checkpoint_sha256: 'd'.repeat(64),
      tokenizer_fingerprint: 'e'.repeat(64),
      embedding_weight_sha256: 'f'.repeat(64),
      consumption_modes: [],
    };
    const S1 = 'nzs1_' + 'a'.repeat(52);
    const states = new Map([
      [S1, { id: S1, metadata: { schema: 'neuralese.native-state/1', text: 'Triage the support ticket.', ...actor } }],
    ]);
    const neuralese = {
      store: { async pin() {}, async getNativeState(id) { return states.get(id); } },
      nativeStateConsumerForCall: async () => actor,
    };

    const makeServerStub = (policySha = 'pol-durable-v1') => {
      const compiles = [];
      const remoteRecords = [];
      let kbGen = 1;
      const fetchImpl = async (url, init) => {
        const sUrl = String(url);
        if (sUrl.endsWith('/v1/natlang/compile-site/health')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              compilerSha: 'comp-durable-v1',
              policySha,
              hasWriter: true,
              hasKb: true,
              supportsRecordSupport: true,
              kbGeneration: String(kbGen),
              kbReloadCount: kbGen - 1,
            }),
          };
        }
        if (sUrl.endsWith('/v1/compiler/support/record')) {
          const body = JSON.parse(init.body);
          remoteRecords.push(body);
          kbGen += 1;
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              admitted: body.verification_outcome !== 'failed_negative',
              kbWritten: true,
              recordId: `remote-${remoteRecords.length}`,
              kbGeneration: String(kbGen),
              kbReloadCount: kbGen - 1,
            }),
          };
        }
        const body = JSON.parse(init.body);
        compiles.push(body);
        return {
          ok: true,
          status: 200,
          json: async () => ({
            adapterId: `ad-${compiles.length}`,
            nativeStateId: S1,
            kbGeneration: String(kbGen),
            kbReloadCount: kbGen - 1,
          }),
        };
      };
      return { compiles, remoteRecords, fetchImpl };
    };

    // (a) Unverified bare typed returns & failed calls MUST NOT promote to durable support
    const srv1 = makeServerStub('pol-durable-v1');
    const jit1 = await createHttpJitConfig('http://127.0.0.1:8775', {
      fetchImpl: srv1.fetchImpl,
      supportStore: storePath,
      maxSupportTraces: 4,
    });
    const traces1 = [];
    let failMode = false;
    const driver = async () => {
      if (failMode) return { calls: [['return_result', { status: 'failed', value: 'bad-parse' }]] };
      return { calls: [['return_result', { status: 'success', value: 'billing' }]] };
    };
    driver.neuralese = true;
    const runtime1 = host.createNatlangRuntime({
      model: driver,
      neuralese,
      trace: t => traces1.push(t),
      compiler: { jit: jit1 },
    });

    assert.equal(await runtime1.run(() => triage('invoice #101')), 'billing');
    const unverifiedCallId = traces1[0].callId;
    const siteId = srv1.compiles[0].site_id;

    // Failed call
    failMode = true;
    await assert.rejects(() => runtime1.run(() => triage('broken payload')));
    failMode = false;
    const failedCallId = traces1[1].callId;

    // Inspect durable store: neither the unverified call nor the failed call entered verified support
    const fileStoreCheck = new FileDurableJitSupportStore(storePath);
    assert.deepEqual(
      fileStoreCheck.loadVerified({ siteId, modelIdentity: 'pol-durable-v1' }),
      [],
      'unverified typed returns and failed calls must never promote to durable verified support',
    );

    // Rejecting a failed call via delayed outcome with verified=true & NO repair lesson MUST NOT pollute support
    const rejectedFailed = await runtime1.recordDelayedOutcome(failedCallId, {
      verified: true,
      evidenceSource: 'oracle_verified',
    });
    assert.equal(rejectedFailed?.verification_outcome, 'failed_negative');
    assert.deepEqual(
      fileStoreCheck.loadVerified({ siteId, modelIdentity: 'pol-durable-v1' }),
      [],
      'failed call without explicit repair lesson must be rejected as failed_negative',
    );

    // Explicitly marking unverifiedCallId verified=false also records failed_negative and never promotes
    const negOutcome = await runtime1.recordDelayedOutcome(unverifiedCallId, {
      verified: false,
      evidenceSource: 'oracle_verified',
      taskId: 'task-neg',
    });
    assert.equal(negOutcome?.verification_outcome, 'failed_negative');
    assert.deepEqual(fileStoreCheck.loadVerified({ siteId, modelIdentity: 'pol-durable-v1' }), []);

    // (b) Delayed post-run verification promotes a call trace to durable store + remote KB bridge
    const promoted = await runtime1.recordDelayedOutcome(unverifiedCallId, {
      verified: true,
      evidenceSource: 'oracle_verified',
      lessonText: 'Billing invoice #101 routes to billing queue.',
      verifiedResult: 'billing',
      taskId: 'task-donor-1',
      sourceGroup: 'grp-donor-1',
    });
    assert.ok(promoted);
    assert.equal(promoted.schema_version, DURABLE_SUPPORT_SCHEMA_VERSION);
    assert.equal(promoted.site_id, siteId);
    assert.equal(promoted.model_identity, 'pol-durable-v1');
    assert.equal(promoted.evidence_source, 'oracle_verified');
    assert.equal(promoted.verification_outcome, 'passed');
    assert.equal(promoted.trace_id, unverifiedCallId);
    assert.equal(promoted.task_id, 'task-donor-1');
    assert.equal(promoted.source_group, 'grp-donor-1');
    assert.ok(promoted.header_hash.length === 64);
    assert.match(promoted.query_text, /invoice #101/);
    assert.equal(srv1.remoteRecords.length, 1, 'delayed verified outcome must push to /v1/compiler/support/record');
    assert.equal(srv1.remoteRecords[0].site_id, siteId);
    assert.equal(srv1.remoteRecords[0].model_identity, 'pol-durable-v1');
    assert.equal(srv1.remoteRecords[0].evidence_source, 'oracle_verified');
    assert.equal(srv1.remoteRecords[0].verification_outcome, 'passed');

    // Delayed matched repair on the earlier failed call DOES promote as 'repaired'
    const repaired = await recordDelayedOutcome(runtime1, failedCallId, {
      verified: true,
      verificationOutcome: 'repaired',
      evidenceSource: 'matched_repair',
      lessonText: 'When payload is malformed, return fallback triage.',
      taskId: 'task-repair-1',
      sourceGroup: 'grp-repair-1',
    });
    assert.equal(repaired?.verification_outcome, 'repaired');
    assert.equal(repaired?.evidence_source, 'matched_repair');

    // Postcondition (`ensures:`) call persists automatically with evidence_source='postcondition'
    assert.equal(await runtime1.run(() => checked('postcond ticket')), 'billing');
    const checkedSiteId = srv1.compiles.at(-1).site_id;
    const postcondRecords = fileStoreCheck.loadVerified({ siteId: checkedSiteId, modelIdentity: 'pol-durable-v1' });
    assert.equal(postcondRecords.length, 1);
    assert.equal(postcondRecords[0].evidence_source, 'postcondition');
    assert.equal(postcondRecords[0].verification_outcome, 'passed');

    // (c) Brand-new runtime instance after restart reloads persisted support and feeds it to JIT compile
    const srv2 = makeServerStub('pol-durable-v1');
    const jit2 = await createHttpJitConfig('http://127.0.0.1:8775', {
      fetchImpl: srv2.fetchImpl,
      supportStore: storePath,
      maxSupportTraces: 4,
      taskId: 'task-fresh-eval',
      sourceGroup: 'grp-fresh-eval',
    });
    const traces2 = [];
    const runtime2 = host.createNatlangRuntime({
      model: driver,
      neuralese,
      trace: t => traces2.push(t),
      compiler: { jit: jit2 },
    });
    assert.equal(await runtime2.run(() => triage('fresh session ticket')), 'billing');
    assert.equal(srv2.compiles.length, 1);
    assert.equal(srv2.compiles[0].support_traces?.length, 2);
    assert.ok(srv2.compiles[0].support_traces.some(s => s.includes('invoice #101')));
    assert.ok(srv2.compiles[0].support_traces.some(s => s.includes('payload is malformed')));
    const bound2 = traces2.flatMap(t => t.events ?? []).find(e => e.kind === 'jit_compile_bound');
    assert.equal(bound2?.durable_support_count, 2);

    // Leakage separation: excluding task-donor-1 & grp-repair-1 filters them out cleanly on restart
    const srvLeak = makeServerStub('pol-durable-v1');
    const jitLeak = await createHttpJitConfig('http://127.0.0.1:8775', {
      fetchImpl: srvLeak.fetchImpl,
      supportStore: storePath,
      excludeTaskIds: ['task-donor-1'],
      excludeSourceGroups: ['grp-repair-1'],
    });
    const runtimeLeak = host.createNatlangRuntime({ model: driver, neuralese, compiler: { jit: jitLeak } });
    await runtimeLeak.run(() => triage('held sibling check'));
    assert.equal(srvLeak.compiles[0].support_traces, undefined, 'excluded task_id and source_group must not leak');

    // Model-identity separation: a different policySha does not inherit pol-durable-v1 support
    const srvOtherModel = makeServerStub('pol-other-model-v2');
    const jitOtherModel = await createHttpJitConfig('http://127.0.0.1:8775', {
      fetchImpl: srvOtherModel.fetchImpl,
      supportStore: storePath,
    });
    const runtimeOtherModel = host.createNatlangRuntime({ model: driver, neuralese, compiler: { jit: jitOtherModel } });
    await runtimeOtherModel.run(() => triage('other model ticket'));
    assert.equal(srvOtherModel.compiles[0].support_traces, undefined, 'different model_identity must not inherit support');

    // (d) Versioned domain rule revisions: revising a rule_id supersedes the prior version across restarts
    const ruleStorePath = join(tmpDir, 'rules.jsonl');
    const srvRule1 = makeServerStub('pol-durable-v1');
    const jitRule1 = await createHttpJitConfig('http://127.0.0.1:8775', {
      fetchImpl: srvRule1.fetchImpl,
      supportStore: ruleStorePath,
      maxSupportTraces: 4,
    });
    const runtimeRule1 = host.createNatlangRuntime({ model: driver, neuralese, compiler: { jit: jitRule1 } });
    await recordDomainRuleRevision(runtimeRule1, {
      siteId,
      ruleId: 'refund-window',
      revision: 1,
      lessonText: 'RULE refund-window v1: standard refund window is 30 days.',
      evidenceSource: 'human_correction',
    });
    await runtimeRule1.run(() => triage('refund question 1'));
    assert.deepEqual(srvRule1.compiles[0].support_traces, [
      'RULE refund-window v1: standard refund window is 30 days.',
    ]);

    // Revise rule_id='refund-window' to revision 2
    await recordDomainRuleRevision(runtimeRule1, {
      siteId,
      ruleId: 'refund-window',
      revision: 2,
      lessonText: 'RULE refund-window v2: enterprise refund window is 14 days.',
      evidenceSource: 'human_correction',
    });
    // Same runtime sees ONLY v2 (v1 superseded, cache invalidated)
    await runtimeRule1.run(() => triage('refund question 1'));
    assert.deepEqual(srvRule1.compiles[1].support_traces, [
      'RULE refund-window v2: enterprise refund window is 14 days.',
    ]);

    // Brand-new runtime after restart also sees ONLY v2
    const srvRule2 = makeServerStub('pol-durable-v1');
    const jitRule2 = await createHttpJitConfig('http://127.0.0.1:8775', {
      fetchImpl: srvRule2.fetchImpl,
      supportStore: ruleStorePath,
      maxSupportTraces: 4,
    });
    const runtimeRule2 = host.createNatlangRuntime({ model: driver, neuralese, compiler: { jit: jitRule2 } });
    await runtimeRule2.run(() => triage('refund question after restart'));
    assert.deepEqual(srvRule2.compiles[0].support_traces, [
      'RULE refund-window v2: enterprise refund window is 14 days.',
    ]);

    // Retracting rule at revision 3 with failed_negative removes it cleanly across restarts
    await recordDomainRuleRevision(runtimeRule2, {
      siteId,
      ruleId: 'refund-window',
      revision: 3,
      lessonText: 'retracted',
      verificationOutcome: 'failed_negative',
      evidenceSource: 'human_correction',
    });
    const srvRule3 = makeServerStub('pol-durable-v1');
    const jitRule3 = await createHttpJitConfig('http://127.0.0.1:8775', {
      fetchImpl: srvRule3.fetchImpl,
      supportStore: ruleStorePath,
    });
    const runtimeRule3 = host.createNatlangRuntime({ model: driver, neuralese, compiler: { jit: jitRule3 } });
    await runtimeRule3.run(() => triage('refund question after retraction'));
    assert.equal(srvRule3.compiles[0].support_traces, undefined);

    // (e) NATLANG_JIT_SUPPORT_PERSIST=0 cleanly opts out of both writing and loading persisted support
    assert.deepEqual(
      parseDurableSupportStoreEnv({ NATLANG_JIT_SUPPORT_STORE: optOutStorePath, NATLANG_JIT_SUPPORT_PERSIST: '0' }),
      { persist: false },
    );
    process.env.NATLANG_JIT_SUPPORT_STORE = optOutStorePath;
    process.env.NATLANG_JIT_SUPPORT_PERSIST = '0';

    const srvOptOut = makeServerStub('pol-durable-v1');
    const jitOptOut = await createHttpJitConfig('http://127.0.0.1:8775', {
      fetchImpl: srvOptOut.fetchImpl,
      supportStore: optOutStorePath,
    });
    const tracesOptOut = [];
    const runtimeOptOut = host.createNatlangRuntime({
      model: driver,
      neuralese,
      trace: t => tracesOptOut.push(t),
      compiler: { jit: jitOptOut },
    });
    await runtimeOptOut.run(() => checked('opt-out postcondition'));
    await runtimeOptOut.recordDelayedOutcome(tracesOptOut[0].callId, {
      verified: true,
      lessonText: 'should not hit disk when opted out',
      pushToKb: false,
    });
    assert.equal(existsSync(optOutStorePath), false, 'NATLANG_JIT_SUPPORT_PERSIST=0 must not create/write store file');

    // Also verify opt-out prevents loading from an ALREADY populated durable store file
    const srvOptOutLoad = makeServerStub('pol-durable-v1');
    const jitOptOutLoad = await createHttpJitConfig('http://127.0.0.1:8775', {
      fetchImpl: srvOptOutLoad.fetchImpl,
      supportStore: storePath,
    });
    const runtimeOptOutLoad = host.createNatlangRuntime({ model: driver, neuralese, compiler: { jit: jitOptOutLoad } });
    await runtimeOptOutLoad.run(() => triage('opt-out reload check'));
    assert.equal(srvOptOutLoad.compiles[0].support_traces, undefined, 'NATLANG_JIT_SUPPORT_PERSIST=0 must not reload persisted support');

    // Verify JSONL file contains valid JSON lines only (atomic writes left no corrupt lines)
    const rawLines = readFileSync(storePath, 'utf8').trim().split('\n');
    assert.ok(rawLines.length >= 4);
    for (const line of rawLines) {
      assert.doesNotThrow(() => JSON.parse(line));
    }
  } finally {
    if (origStoreEnv === undefined) delete process.env.NATLANG_JIT_SUPPORT_STORE;
    else process.env.NATLANG_JIT_SUPPORT_STORE = origStoreEnv;
    if (origPersistEnv === undefined) delete process.env.NATLANG_JIT_SUPPORT_PERSIST;
    else process.env.NATLANG_JIT_SUPPORT_PERSIST = origPersistEnv;
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('FileDurableJitSupportStore preserves 100% of records across 4 concurrent Node processes, stale locks, and missing newlines', async () => {
  const tmpDir = mkdtempSync(join(tmpdir(), 'natlang-jit-concurrent-'));
  const storePath = join(tmpDir, 'shared-support.jsonl');
  const workerScript = join(tmpDir, 'worker.mjs');
  const storeModuleUrl = pathToFileURL(
    resolve(dirname(fileURLToPath(import.meta.url)), '../dist/runtime/jit-support-store-node.js'),
  ).href;

  try {
    // Seed a pre-existing valid line WITHOUT a trailing newline to test newline safety,
    // plus a stale lockfile (>30s old) to test automatic stale-lock recovery.
    writeFileSync(
      storePath,
      JSON.stringify({
        entry_kind: 'support_record',
        schema_version: DURABLE_SUPPORT_SCHEMA_VERSION,
        site_id: 'nl:seed.nl',
        header_hash: 'h-seed',
        model_identity: 'pol-conc',
        evidence_source: 'oracle_verified',
        query_text: 'seed query',
        verified_result: 'seed-ok',
        lesson_text: 'seed-lesson',
        verification_outcome: 'passed',
        timestamp: '2026-12-03T00:00:00.000Z',
      }),
      'utf8',
    );
    const staleLockPath = `${storePath}.lock`;
    writeFileSync(staleLockPath, '999999:0\n', 'utf8');
    const oldTime = new Date(Date.now() - 120_000);
    utimesSync(staleLockPath, oldTime, oldTime);

    writeFileSync(
      workerScript,
      [
        `import { FileDurableJitSupportStore } from ${JSON.stringify(storeModuleUrl)};`,
        'const [storePath, workerId, countStr] = process.argv.slice(2);',
        'const count = Number(countStr);',
        'const store = new FileDurableJitSupportStore(storePath);',
        'for (let i = 0; i < count; i += 1) {',
        '  const tag = `w${workerId}-i${i}`;',
        '  store.recordPendingTrace({',
        '    schema_version: 1,',
        '    trace_id: `trace-${tag}`,',
        '    site_id: "nl:concurrent.nl",',
        '    header_hash: "h-conc",',
        '    model_identity: "pol-conc",',
        '    query_text: `query-${tag}`,',
        '    default_summary: `summary-${tag}`,',
        '    outcome: "done",',
        '    timestamp: new Date().toISOString(),',
        '  });',
        '  store.append({',
        '    schema_version: 1,',
        '    trace_id: `trace-${tag}`,',
        '    site_id: "nl:concurrent.nl",',
        '    header_hash: "h-conc",',
        '    model_identity: "pol-conc",',
        '    evidence_source: "oracle_verified",',
        '    query_text: `query-${tag}`,',
        '    verified_result: `res-${tag}`,',
        '    lesson_text: `lesson-${tag}`,',
        '    verification_outcome: "passed",',
        '    timestamp: new Date().toISOString(),',
        '  });',
        '}',
      ].join('\n'),
      'utf8',
    );

    const numWorkers = 4;
    const perWorker = 100;
    const expectedTotal = numWorkers * perWorker;

    // Launch all 4 real Node child processes concurrently.
    const runs = Array.from({ length: numWorkers }, (_, w) => new Promise((resolveRun, rejectRun) => {
      const child = spawn(process.execPath, [workerScript, storePath, String(w), String(perWorker)], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stderr = '';
      child.stderr.on('data', chunk => { stderr += String(chunk); });
      child.on('error', rejectRun);
      child.on('close', code => {
        if (code !== 0) rejectRun(new Error(`worker ${w} exited with ${code}: ${stderr}`));
        else resolveRun();
      });
    }));
    await Promise.all(runs);

    assert.equal(existsSync(staleLockPath), false, 'lockfile must be cleaned up after writers finish');

    // Verify zero JSON corruption and exact line count (1 seed + 400 pending traces + 400 support records).
    const rawLines = readFileSync(storePath, 'utf8').split('\n').filter(line => line.trim().length > 0);
    assert.equal(rawLines.length, 1 + expectedTotal * 2);
    for (const line of rawLines) {
      assert.doesNotThrow(() => JSON.parse(line));
    }

    // Verify 400/400 unique pending traces and 400/400 unique support records survive cleanly.
    const reader = new FileDurableJitSupportStore(storePath);
    const allRecs = reader.allRecords();
    const concRecs = allRecs.filter(r => r.site_id === 'nl:concurrent.nl');
    assert.equal(concRecs.length, expectedTotal);
    const seenLessons = new Set(concRecs.map(r => r.lesson_text));
    assert.equal(seenLessons.size, expectedTotal);

    for (let w = 0; w < numWorkers; w += 1) {
      for (let i = 0; i < perWorker; i += 1) {
        const tag = `w${w}-i${i}`;
        assert.ok(seenLessons.has(`lesson-${tag}`), `missing support record lesson-${tag}`);
        const trace = reader.getPendingTrace(`trace-${tag}`);
        assert.ok(trace, `missing pending trace trace-${tag}`);
        assert.equal(trace.query_text, `query-${tag}`);
      }
    }

    // Verify seed record survived despite lacking a trailing newline initially.
    assert.equal(reader.loadVerified({ siteId: 'nl:seed.nl', modelIdentity: 'pol-conc' }).length, 1);

    // Verify reloadIfChanged detects immediate external appends (including same-ms size/inode changes).
    const secondWriter = new FileDurableJitSupportStore(storePath);
    secondWriter.append({
      schema_version: DURABLE_SUPPORT_SCHEMA_VERSION,
      site_id: 'nl:concurrent.nl',
      header_hash: 'h-conc',
      model_identity: 'pol-conc',
      evidence_source: 'human_correction',
      query_text: 'after-query',
      verified_result: 'after-res',
      lesson_text: 'after-lesson',
      verification_outcome: 'passed',
      timestamp: new Date().toISOString(),
    });
    assert.equal(reader.allRecords().filter(r => r.site_id === 'nl:concurrent.nl').length, expectedTotal + 1);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

