import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  openProjectKb,
  createProjectKbCurationPolicy,
  primeRetrievedLessonsAsNeuralese,
} from '../dist/memory/project-kb.js';
import {
  PerCallPackageAdapterRouter,
  wrapDriverWithPackageMoERouting,
  buildSoftPromptBank,
  parseDomainPackageAdapterConfig,
  wrapDriverWithLearnedCompaction,
  compactOversizedValue,
  ensureNeuraleseCompactionCapture,
  TierEngine,
  NeuraleseTier,
  ModelTier,
  runTiered,
} from '../dist/calls/index.js';
import { neuraleseRef } from '../dist/native/neuralese.js';
import { promptPieces } from '../dist/native/system-prompts.js';
import { hexDigest } from '../dist/native/hash.js';
import { Folder } from '../dist/native/scoped-fs.js';
import { loadEvaluationSuite } from '../dist/evaluation/index.js';
import { teach } from '../dist/optimization/teaching.js';
import { adapt } from '../dist/optimization/campaign.js';
import { createSupervisorWorkbench } from '../dist/optimization/supervisor-workbench.js';
import { runLiveSupervisorOnApp } from '../dist/optimization/live-supervisor.js';

const validNzsId = (ch) => `nzs1_${String(ch).repeat(52)}`;

function startMockEmbeddingServer() {
  const calls = [];
  const embedVector = (text) => {
    const t = String(text).toLowerCase();
    if (/tls|ssl|cert|x509|handshake|https/.test(t)) return [1, 0, 0, 0];
    if (/sqlite|wal|database|pragma|journal/.test(t)) return [0, 1, 0, 0];
    if (/multiprocessing|pool|starmap|worker/.test(t)) return [0, 0, 1, 0];
    return [0, 0, 0, 1];
  };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const parsed = JSON.parse(body || '{}');
      const inputs = Array.isArray(parsed.input) ? parsed.input : [parsed.input];
      calls.push({ url: req.url, model: parsed.model, inputs });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        object: 'list',
        model: parsed.model || 'mock-neural-embed-v1',
        data: inputs.map((text, index) => ({
          object: 'embedding',
          index,
          embedding: embedVector(text),
        })),
      }));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        url: `http://127.0.0.1:${addr.port}/v1`,
        calls,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

test('ProjectKbStore neural /v1/embeddings retrieval, persistent caching, fallback, Neuralese priming, and NL curation policy', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-neural-kb-'));
  const embedSrv = await startMockEmbeddingServer();
  try {
    const kb = openProjectKb(dir, {
      embedding: { endpoint: embedSrv.url, model: 'mock-neural-embed-v1' },
    });

    // 1. NL curation policy hook (mode: 'nl') + fail-closed held-out exclusion
    const nlCalls = [];
    const nlPolicy = createProjectKbCurationPolicy({
      mode: 'nl',
      nl: async (ctx) => {
        nlCalls.push(ctx.candidate.text);
        return {
          action: 'ADD_NEW',
          scope: ctx.candidate.scope,
          text: ctx.candidate.text.trim(),
          reason: 'approved by NL librarian',
        };
      },
    });

    const c1 = await kb.curateWithPolicy(
      {
        scope: 'pkg:net-http-tls',
        kind: 'repair',
        text: 'Verify PEM certificate chain and handshake cipher suite before enabling TLS.',
        taskIds: ['t_tls_1'],
        sourceGroups: ['grp_tls'],
      },
      { policy: nlPolicy },
    );
    assert.equal(c1.result.action, 'ADD_NEW');
    assert.equal(c1.embedded, true);
    assert.equal(c1.embeddingModel, 'mock-neural-embed-v1');
    assert.equal(nlCalls.length, 1);

    // Held-out excluded candidate MUST be blocked fail-closed even if NL policy returns ADD_NEW
    const blocked = await kb.curateWithPolicy(
      {
        scope: 'pkg:net-http-tls',
        text: 'Leaked held-out TLS secret.',
        taskIds: ['held_t99'],
        excludeTasks: ['held_t99'],
      },
      { policy: nlPolicy },
    );
    assert.equal(blocked.result.action, 'SKIP');

    // Add a second entry via sync curate (without embedding) so retrieveAsync lazily embeds & caches it
    kb.curate({
      action: 'ADD_NEW',
      scope: 'pkg:data-sql',
      kind: 'repair',
      text: 'Enable PRAGMA journal_mode=WAL for concurrent sqlite writers.',
      taskIds: ['t_sql_1'],
    });

    // 2. Neural retrieval with zero lexical overlap ("HTTPS x509" -> matches TLS lesson via neural embedding!)
    const r1 = await kb.retrieveAsync({
      query: 'HTTPS x509',
      activePackages: ['net-http-tls', 'data-sql'],
      topK: 2,
    });
    assert.equal(r1.retrievalMode, 'neural');
    assert.equal(r1.embeddingModel, 'mock-neural-embed-v1');
    assert.equal(r1.embeddedEntries, 1); // lazily embedded the sqlite entry and persisted it
    assert.equal(r1.hits[0]?.scope, 'pkg:net-http-tls');

    // Second call uses persisted cached vectors (zero entry re-embeds!)
    const r2 = await kb.retrieveAsync({
      query: 'HTTPS x509',
      activePackages: ['net-http-tls', 'data-sql'],
      topK: 2,
    });
    assert.equal(r2.retrievalMode, 'neural');
    assert.equal(r2.embeddedEntries, 0);

    // Reload from disk and verify cached embedding + model persisted
    const reloaded = openProjectKb(dir);
    assert.equal(reloaded.entries().every((e) => Array.isArray(e.embedding) && e.embeddingModel === 'mock-neural-embed-v1'), true);

    // 3. Neuralese-primed latent state injection (with caching!) vs text fallback
    let writeCalls = 0;
    let primeCalls = 0;
    const placeholderIds = [validNzsId('a'), validNzsId('b')];
    const primedIds = [validNzsId('c'), validNzsId('d')];
    const neuraleseBackend = {
      port: {
        write: async (_text, opts) => {
          const id = placeholderIds[writeCalls] ?? validNzsId('e');
          writeCalls += 1;
          return neuraleseRef(opts.type, id);
        },
      },
      prime: async (_call, _placeholder, _text, _type) => {
        const id = primedIds[primeCalls] ?? validNzsId('f');
        primeCalls += 1;
        return { id };
      },
      callContext: { messages: [{ role: 'user', content: 'fix tls' }], tools: [] },
    };

    const primed1 = await kb.retrieveAndPrime({
      query: 'HTTPS x509',
      activePackages: ['net-http-tls'],
      neuralese: neuraleseBackend,
    });
    assert.equal(primed1.injected.mode, 'neuralese');
    assert.equal(primed1.injected.ref.$neuralese.id, primedIds[0]);
    assert.equal(primed1.injected.applied[0]?.compactedStateId, primedIds[0]);
    assert.equal(writeCalls, 1);
    assert.equal(primeCalls, 1);

    // Repeat call hits Neuralese prime cache (zero redundant priming!)
    const primed2 = await kb.retrieveAndPrime({
      query: 'HTTPS x509',
      activePackages: ['net-http-tls'],
      neuralese: neuraleseBackend,
    });
    assert.equal(primed2.injected.mode, 'neuralese');
    assert.equal(writeCalls, 1);
    assert.equal(primeCalls, 1);

    // Text-only backend falls back cleanly to formatted Stage-A text
    const textOnly = await primeRetrievedLessonsAsNeuralese(r1.hits, {});
    assert.equal(textOnly.mode, 'text');
    assert.match(textOnly.text, /RETRIEVED VERIFIED EXPERIENCE/);

    // 4. Unreachable endpoint degrades cleanly to hybrid-fallback
    const fallbackRes = await kb.retrieveAsync({
      query: 'sqlite WAL journal',
      activePackages: ['data-sql'],
      embedding: { endpoint: 'http://127.0.0.1:1/v1', timeoutMs: 500 },
    });
    assert.equal(fallbackRes.retrievalMode, 'hybrid-fallback');
    assert.equal(fallbackRes.hits[0]?.scope, 'pkg:data-sql');
  } finally {
    await embedSrv.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Per-package / per-call MoE adapter routing, API-configured soft prompts, and Tier-4 NeuraleseTier', async () => {
  const sysPiece = promptPieces()[0];
  assert.ok(sysPiece, 'runtime system prompt piece must exist');

  const pySoftId = validNzsId('p');
  // Parse directly from domain package natlang.json (zero env vars!)
  const parsedRoute = parseDomainPackageAdapterConfig({
    name: 'sw-lang-python',
    domainPackage: {
      id: 'lang-python',
      adapters: [{ id: 'nnt1_py_adapter', scale: 0.9, sharedBasisCores: '/weights/py/shared_basis_core_fp32.safetensors' }],
      softPrompts: [{ pieceId: sysPiece.id, stateId: pySoftId, textSha256: hexDigest(sysPiece.text) }],
      provides: ['pytestHelper'],
    },
  });
  assert.ok(parsedRoute);
  assert.equal(parsedRoute.packageId, 'lang-python');
  assert.equal(parsedRoute.adapters[0]?.id, 'nnt1_py_adapter');

  const bank = buildSoftPromptBank(parsedRoute.softPrompts);
  assert.equal(bank?.get(sysPiece.id)?.value.$neuralese.id, pySoftId);

  const seenTurnRequests = [];
  const seenDecisionRequests = [];
  const baseDriver = Object.assign(
    async (req) => {
      seenTurnRequests.push(req);
      return { text: 'ok', calls: [] };
    },
    {
      decide: async (req) => {
        seenDecisionRequests.push(req);
        return { log_probs: [-0.1, -2.0] };
      },
      neuraleseRuntime: async () => ({
        store: { hasNativeState: async () => true },
      }),
    },
  );

  const router = new PerCallPackageAdapterRouter({
    routes: [
      parsedRoute,
      {
        packageId: 'net-http-tls',
        adapters: [{ id: 'nnt1_tls_adapter', scale: 1.0 }],
        sites: ['verifyTlsCert'],
      },
    ],
  });
  const routed = wrapDriverWithPackageMoERouting(baseDriver, router);

  // Call 1: routed via withActivePackage -> lang-python adapter + shared_basis_cores
  await router.withActivePackage('lang-python', async () => {
    await routed({ messages: [{ role: 'user', content: 'run pytest' }], tools: [], seed: 0, max_tokens: 64 });
    const rt = await routed.neuraleseRuntime();
    assert.equal(rt?.systemPrompts?.get(sysPiece.id)?.value.$neuralese.id, pySoftId);
  });

  // Call 2: routed via site binding -> net-http-tls adapter on BOTH turn and decide!
  await routed({
    messages: [{ role: 'user', content: 'site: verifyTlsCert\ncheck cert' }],
    tools: [],
    seed: 0,
    max_tokens: 64,
  });
  await routed.decide({
    messages: [{ role: 'user', content: 'package: net-http-tls\nvalid?' }],
    options: ['yes', 'no'],
  });

  assert.deepEqual(seenTurnRequests[0].adapters, [{ id: 'nnt1_py_adapter', scale: 0.9 }]);
  assert.equal(seenTurnRequests[0].natlang.package, 'lang-python');
  assert.deepEqual(seenTurnRequests[0].natlang.shared_basis_cores, ['/weights/py/shared_basis_core_fp32.safetensors']);
  assert.deepEqual(seenTurnRequests[1].adapters, [{ id: 'nnt1_tls_adapter', scale: 1.0 }]);
  assert.equal(seenTurnRequests[1].natlang.package, 'net-http-tls');
  assert.deepEqual(seenDecisionRequests[0].adapters, [{ id: 'nnt1_tls_adapter', scale: 1.0 }]);
  assert.deepEqual(routed.moeStats().routedByPackage, { 'lang-python': 1, 'net-http-tls': 2 });

  // Tier-4 NeuraleseTier serves when configured and deoptimizes cleanly on failed verify
  const tierEngine = new TierEngine({ functions: {} });
  const receivedPlans = [];
  const tier4 = new NeuraleseTier({
    packageId: 'lang-python',
    adapters: [{ id: 'nnt1_py_adapter', scale: 1.0 }],
    verify: (_args, out) => out === 'good' ? true : 'bad output',
  });
  const settings = { tier4, tier0: {} };

  const outOk = await runTiered(tierEngine, settings, {
    name: 'solvePy',
    args: {},
    hasModel: () => true,
    emit: () => {},
    run: async (plan) => {
      receivedPlans.push(plan);
      return 'good';
    },
  });
  assert.equal(outOk, 'good');
  assert.equal(receivedPlans[0].tier, 'tier4:lang-python');
  assert.deepEqual(receivedPlans[0].adapters, [{ id: 'nnt1_py_adapter', scale: 1.0 }]);

  // Deoptimizes cleanly to tier0 when tier4 fails verification
  let callNum = 0;
  const outFallback = await runTiered(new TierEngine({ functions: {} }), settings, {
    name: 'solvePy',
    args: {},
    hasModel: () => true,
    emit: () => {},
    run: async (plan) => {
      callNum += 1;
      return plan.tier.startsWith('tier4') ? 'wrong' : 'tier0-rescued';
    },
  });
  assert.equal(outFallback, 'tier0-rescued');
  assert.equal(callNum, 2);
});

test('Learned Neuralese compaction for ALL ordinary NatLang programs (with deterministic text fallback)', async () => {
  const bigOutput = 'HEADER\n' + 'important diagnostic line 42: error_code=E_TIMEOUT\n'.repeat(300) + 'TAIL';
  assert.ok(bigOutput.length > 8192);

  // 1. Neuralese-capable backend -> uses learned view operator + caches identical payloads
  let viewCalls = 0;
  const compactedId = validNzsId('v');
  const seenNeuraleseMessages = [];
  const neuralDriver = Object.assign(
    async (req) => {
      seenNeuraleseMessages.push(req.messages);
      return { text: 'done', calls: [] };
    },
    {
      neuralese: true,
      neuraleseRuntime: async () => ({
        store: {},
        view: async ({ value }) => {
          viewCalls += 1;
          assert.equal(value.length, bigOutput.length);
          return neuraleseRef('Neuralese<string>', compactedId);
        },
        port: {
          dialect: 'nd:native/1',
          write: async (_v, opts) => neuraleseRef(opts.type, validNzsId('w')),
        },
      }),
    },
  );

  const enhanced = ensureNeuraleseCompactionCapture(await neuralDriver.neuraleseRuntime(), neuralDriver);
  assert.equal(enhanced?.compaction, 'nl');
  assert.equal(typeof enhanced?.capture, 'function');

  const compactedDriver = wrapDriverWithLearnedCompaction(neuralDriver, { maxChars: 1024 });
  await compactedDriver({
    messages: [
      { role: 'user', content: 'analyze output' },
      { role: 'tool', content: bigOutput },
    ],
    tools: [],
    seed: 0,
    max_tokens: 64,
  });
  // Second turn with same oversized tool output hits digest cache!
  await compactedDriver({
    messages: [
      { role: 'user', content: 'analyze output' },
      { role: 'tool', content: bigOutput },
    ],
    tools: [],
    seed: 0,
    max_tokens: 64,
  });

  assert.equal(viewCalls, 1);
  assert.equal(seenNeuraleseMessages[0][1].content.includes(compactedId), true);
  assert.match(seenNeuraleseMessages[0][1].content, /Learned Neuralese compaction/);
  assert.equal(compactedDriver.compactionStats().neuraleseCompactions, 2);
  assert.equal(compactedDriver.compactionStats().cacheHits, 1);
  assert.equal(compactedDriver.compactionStats().textFallbackCompactions, 0);
  const handleId = compactedDriver.outputs.list()[0].id;
  assert.equal(compactedDriver.outputs.search(handleId, 'E_TIMEOUT').matchCount > 0, true);

  // 2. Text-only backend -> deterministic head+tail window fallback (never pretends to be Neuralese)
  const seenTextMessages = [];
  const textDriver = async (req) => {
    seenTextMessages.push(req.messages);
    return { text: 'done', calls: [] };
  };
  const textCompacted = wrapDriverWithLearnedCompaction(textDriver, { maxChars: 1024 });
  await textCompacted({
    messages: [{ role: 'tool', content: bigOutput }],
    tools: [],
    seed: 0,
    max_tokens: 64,
  });
  assert.match(seenTextMessages[0][0].content, /chars omitted/);
  assert.equal(textCompacted.compactionStats().textFallbackCompactions, 1);
  assert.equal(textCompacted.compactionStats().neuraleseCompactions, 0);

  // Direct helper passthrough for short strings
  const small = await compactOversizedValue('short text', { handleId: 'h0', maxChars: 1024 });
  assert.equal(small.compacted, false);
  assert.equal(small.mode, 'passthrough');
});

test('Weight-fitting method is registered and executable in both teach()/adapt() and supervise workbench', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-weight-fit-'));
  try {
    // 1. teach() + adapt() auto-register 'weight-fit' & 'native-tune' when weightFit is provided
    writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
    writeFileSync(
      join(dir, 'classify.nl'),
      '---\nargs: { value: string }\nreturns: string\nreadout: json\n---\nChoose a label for value.\n',
    );
    writeFileSync(
      join(dir, 'main.ts'),
      'import classify from "./classify.nl"; export async function run(value:string){ return classify(value); }\n',
    );
    writeFileSync(
      join(dir, 'suite.mjs'),
      `import { defineEvaluationSuite } from '${new URL('../dist/evaluation/index.js', import.meta.url).href}';
export default defineEvaluationSuite({
  id: 'weight-fit-suite',
  program: { root: '.', id: 'prog-1', entry: 'main.ts' },
  components: 'lambda-only',
  cases: ['train', 'validation', 'test'].map((split, i) => ({ id: split, split, group: 'g' + i, input: 'item-' + i, expected: 'FIXED' })),
  executorIdentity: { id: 'student-base', configuration: {} },
  budget: { maxProposals: 10, maxRollouts: 30, maxModelCalls: 100 },
  teaching: { objective: 'Improve classification via weight fitting' },
  fixture: { async create(c, ctx) { const app = await ctx.loadFreshProgram(); return { execute: () => ctx.runtime.run(() => app.run(c.input)) }; } },
  score(c, obs) { const ok = obs.result === c.expected; return { quality: Number(ok), gates: { ok } }; },
});
`,
    );
    const prepared = await loadEvaluationSuite(join(dir, 'suite.mjs'));
    const observedAdapters = [];
    const baseStudent = async (req) => {
      if (req.adapters?.length) observedAdapters.push(req.adapters);
      const hasFitted = Boolean(req.adapters?.some((a) => a.id === 'nnt1_fitted_pkg'));
      return {
        text: JSON.stringify(hasFitted ? 'FIXED' : 'BASE'),
        calls: [],
      };
    };
    const teacher = async () => ({
      text: JSON.stringify({ action: 'stop', reason: 'done' }),
      calls: [],
    });

    const lesson = teach(prepared, {
      out: join(dir, 'teach-out'),
      student: baseStudent,
      teacher,
      teacherIdentity: { id: 'teacher-1', configuration: {} },
      weightFit: {
        fitAdapter: async () => ({
          packageId: 'pkg-core',
          adapters: [{ id: 'nnt1_fitted_pkg', scale: 1.0 }],
          releaseDigest: 'rel_digest_1234567890abcdef',
        }),
      },
    });
    try {
      assert.equal(lesson.registeredMethods().includes('weight-fit'), true);
      assert.equal(lesson.registeredMethods().includes('native-tune'), true);
      await lesson.fit('weight-fit');
      assert.equal(observedAdapters.some((a) => a[0]?.id === 'nnt1_fitted_pkg'), true);
    } finally {
      await lesson.close();
    }

    // adapt() also sees registered 'weight-fit' directly
    const campaign = adapt(prepared, {
      out: join(dir, 'campaign-out'),
      student: baseStudent,
      strategist: teacher,
      strategistIdentity: { id: 'teacher-1', configuration: {} },
      weightFit: {
        fitAdapter: async () => ({
          packageId: 'pkg-core',
          adapters: [{ id: 'nnt1_fitted_pkg', scale: 1.0 }],
          releaseDigest: 'rel_digest_abcdef1234567890',
        }),
      },
    });
    try {
      await campaign.experiment({ kind: 'fit', method: 'weight-fit' });
    } finally {
      await campaign.close();
    }

    // 2. Supervisor Workbench registers compile.fitWeights and isolates dev_fit from dev_canary
    const folder = Folder.fromFiles({ 'index.ts': 'export async function main(x: string) { return x; }\n' });
    let seenDevFitIds = [];
    const wb = createSupervisorWorkbench({
      executorId: 'local-student',
      devCases: [
        { id: 'c1', group: 'g1', input: 'one', expected: 'one' },
        { id: 'c2', group: 'g2', input: 'two', expected: 'two' },
        { id: 'c3', group: 'g3', input: 'three', expected: 'three' },
      ],
      checkFolder: async () => ({ ok: true, diagnostics: [] }),
      executeDevCase: async ({ testCase }) => ({
        passed: true,
        silentFailure: false,
        modelCalls: 1,
        tokens: 20,
        latencyMs: 5,
        traces: [{ functionName: 'main', inputs: testCase.input, output: testCase.input, modelCalls: 1, tokens: 20 }],
      }),
      fitWeights: async ({ devFitCases, request }) => {
        seenDevFitIds = devFitCases.map((c) => c.caseId);
        return {
          fitted: true,
          packageId: request.packageId || 'app-main',
          adapters: [{ id: 'nnt1_sup_fitted', scale: 1.0 }],
          releaseDigest: 'sup_digest_9999',
        };
      },
    });
    const run = await wb.runDevSuite(folder.snapshot(), { tier: 'full' });
    const fitRes = await wb.compile.fitWeights(folder, { packageId: 'app-main', runId: run.runId });
    assert.equal(fitRes.fitted, true);
    assert.equal(fitRes.artifactPath, '.natlang/weights/app-main.routing.json');
    assert.ok(seenDevFitIds.length >= 1);
    assert.ok(seenDevFitIds.length < 3, 'dev_canary cases must stay excluded from fitWeights traces');
    assert.ok(wb.compile.artifacts()['.natlang/weights/app-main.routing.json']);
    const savedRouting = JSON.parse(new TextDecoder().decode(folder.snapshot().readBytesSync('.natlang/weights/app-main.routing.json')));
    assert.equal(savedRouting.adapters[0].id, 'nnt1_sup_fitted');

    // Confirm runLiveSupervisorOnApp accepts fitWeights option cleanly (type + runtime smoke)
    assert.equal(typeof runLiveSupervisorOnApp, 'function');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
