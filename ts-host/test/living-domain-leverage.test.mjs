import assert from 'node:assert/strict';
import { execFileSync, execSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..');

async function loadDomainModule(domain, pkgIds, moduleName) {
  const { mountDomainPackages } = await import('../dist/package/domain-packages.js');
  const { loadMountedDomainProcedures } = await import('../dist/evolution/agent-runner.js');
  const { createNatlangRuntime } = await import('../dist/platform/node.js');
  const { moduleInstance } = await import('../dist/runtime/modules.js');

  const domainRoot = join(REPO_ROOT, 'domains', domain);
  const bundle = mountDomainPackages(domainRoot, pkgIds, { domain });
  const loaded = loadMountedDomainProcedures(domainRoot, bundle);
  assert.deepEqual(loaded.warnings, [], `Expected zero warnings mounting ${domain}/${pkgIds.join(',')}`);
  const item = loaded.codebase[moduleName];
  assert.ok(item && item.kind === 'module', `Expected module "${moduleName}" in ${domain} codebase`);

  const rt = createNatlangRuntime({
    model: { driver: async () => ({ text: 'ok' }), id: 'mock' },
    programRoot: domainRoot,
    calls: false,
  });
  const mod = await rt.run(() => moduleInstance(rt.platform, item, loaded.codebase));
  return { mod, rt, bundle, loaded };
}

function makeExecInDir(cwd) {
  return async (cmd) => {
    try {
      const stdout = execSync(cmd, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
      return { exitCode: 0, stdout, stderr: '' };
    } catch (err) {
      return {
        exitCode: typeof err.status === 'number' ? err.status : 1,
        stdout: String(err.stdout ?? ''),
        stderr: String(err.stderr ?? err.message ?? ''),
      };
    }
  };
}

test('data-analytics: sqlHelper detects implicit cross joins & cross-table count ratios, and sqliteVerifier profiles & checks row sanity', async () => {
  const { mod: sqlHelper, rt: rt1 } = await loadDomainModule('data-analytics', ['sql-sqlite-analytics'], 'sqlHelper');
  const { mod: verifier, rt: rt2 } = await loadDomainModule('data-analytics', ['sql-sqlite-analytics'], 'sqliteVerifier');
  const tmpDir = mkdtempSync(join(tmpdir(), 'natlang-da-leverage-'));

  try {
    // 1. Static trap detection
    const badCartesian =
      'SELECT CAST(COUNT(p.id) AS REAL) / NULLIF(COUNT(v.id), 0) FROM posts p, votes v WHERE p.uid = 24 AND v.uid = 24;';
    const badTraps = sqlHelper.detectSqlTraps(badCartesian).map((t) => t.code);
    assert.ok(badTraps.includes('implicit_cross_join'), `expected implicit_cross_join, got ${JSON.stringify(badTraps)}`);
    assert.ok(badTraps.includes('cross_table_count_ratio'), `expected cross_table_count_ratio, got ${JSON.stringify(badTraps)}`);

    // Scalar subqueries and COUNT(DISTINCT ...) must NOT false-positive.
    const goodSubquery =
      'SELECT (SELECT COUNT(*) FROM posts WHERE uid = 24) * 1.0 / NULLIF((SELECT COUNT(*) FROM votes WHERE uid = 24), 0) AS ratio;';
    assert.deepEqual(sqlHelper.detectSqlTraps(goodSubquery), []);

    const goodDistinct =
      'SELECT CAST(COUNT(DISTINCT p.id) AS REAL) / NULLIF(COUNT(DISTINCT v.id), 0) FROM posts p JOIN votes v ON p.uid = v.uid;';
    assert.deepEqual(sqlHelper.detectSqlTraps(goodDistinct), []);

    assert.match(sqlHelper.buildDistinctValuesProbeSql('orders', 'status', 5), /GROUP BY "status"/);
    assert.match(sqlHelper.buildJoinFanoutProbeSql('orders', 'cid', 'customers', 'id'), /AS joined_rows/);

    // 2. Real SQLite profiling, column probing, and row-sanity checks
    const dbPath = join(tmpDir, 'analytics.sqlite');
    execSync(
      `sqlite3 ${JSON.stringify(dbPath)} "` +
        'CREATE TABLE posts (id INTEGER PRIMARY KEY, uid INTEGER, category TEXT);' +
        'CREATE TABLE votes (id INTEGER PRIMARY KEY, uid INTEGER);' +
        "INSERT INTO posts VALUES (1, 24, 'tech'), (2, 24, 'tech'), (3, 24, NULL), (4, 99, 'news');" +
        'INSERT INTO votes VALUES (10, 24), (11, 24);' +
        '"',
    );
    const execInTmp = makeExecInDir(tmpDir);

    const profile = await verifier.profileSqliteDatabase(execInTmp, 'analytics.sqlite');
    assert.equal(profile.tables.length, 2);
    assert.equal(profile.tables.find((t) => t.name === 'posts').rowCount, 4);
    assert.equal(profile.tables.find((t) => t.name === 'votes').rowCount, 2);
    assert.match(profile.summaryText, /posts \(4 rows\)/);

    const probed = await verifier.probeColumnValues(execInTmp, 'analytics.sqlite', 'posts', ['category', 'uid']);
    const catCol = probed.columns.find((c) => c.column === 'category');
    assert.equal(catCol.nullCount, 1);
    assert.equal(catCol.distinctCount, 2);
    assert.match(probed.summaryText, /category: distinct=2, nulls=1\/4/);

    // Cartesian COUNT/COUNT ratio returns 1.0 -> triggers BOTH static trap and suspicious_unit_ratio
    const fanoutCheck = await verifier.verifySqliteQuery(execInTmp, 'analytics.sqlite', badCartesian, { expectedColumns: 1 });
    assert.equal(fanoutCheck.ok, true);
    assert.ok(fanoutCheck.sanityWarnings.some((w) => w.startsWith('suspicious_unit_ratio')));
    assert.match(fanoutCheck.compactSummary, /suspicious_unit_ratio/);

    // Duplicate row + ordering detection
    const dupCheck = await verifier.verifySqliteQuery(
      execInTmp,
      'analytics.sqlite',
      'SELECT category FROM posts WHERE category IS NOT NULL ORDER BY id DESC;',
      { expectedColumns: 1, checkDuplicateRows: true, checkOrdering: { column: 'category', direction: 'asc' } },
    );
    assert.equal(dupCheck.duplicateRowCount, 1);
    assert.ok(dupCheck.sanityWarnings.some((w) => w.startsWith('duplicate_rows:')));
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
    rt1.close();
    rt2.close();
  }
});

test('knowledge-operations: chunkRecords inspects/filters deterministically and salvages partial batch IDs without subcall explosion', async () => {
  const { mod: chunkRecords, rt: rt1 } = await loadDomainModule('knowledge-operations', ['long-context-aggregation'], 'chunkRecords');
  const { mod: mapReduce, rt: rt2 } = await loadDomainModule('knowledge-operations', ['long-context-aggregation'], 'chunkedMapReduce');

  try {
    const rawPipe = [
      'Date: Jan 10, 2023 || User: u1 || Instance: Great reliable tool',
      'Date: Jan 12, 2023 || User: u2 || Instance: Crashes constantly',
      'Date: Feb 04, 2023 || User: u1 || Instance: Fast startup',
      'Date: Jan 20, 2023 || User: u3 || Instance: Helpful interface',
      'Date: Jan 25, 2023 || User: u4 || Instance: Broken export',
      'Date: Jan 28, 2023 || User: u5 || Instance: Very intuitive',
    ].join('\n');

    const inspection = await chunkRecords.inspectContextRecords(rawPipe);
    assert.equal(inspection.format, 'pipe');
    assert.equal(inspection.totalRecords, 6);
    assert.ok(inspection.fieldNames.includes('Date'));
    assert.ok(inspection.fieldNames.includes('User'));
    assert.match(inspection.summaryText, /totalRecords=6/);

    const parsed = chunkRecords.parseContextRecords(rawPipe);
    const janOnly = chunkRecords.filterRecordsByFields(parsed.records, { Date: /^Jan\b/ });
    assert.equal(janOnly.length, 5);

    // Framing-line stripping on plain line-per-item lists
    const framedLines = [
      'The following lines contain 10 items, one per line.',
      ...Array.from({ length: 10 }, (_, i) => `Item number ${i + 1} content`),
      'You will be asked to answer questions about the aggregate label statistics.',
    ].join('\n');
    const parsedLines = chunkRecords.parseContextRecords(framedLines);
    assert.equal(parsedLines.format, 'lines');
    assert.equal(parsedLines.records.length, 10);

    // Partial-batch salvage: batch of 6 drops ID "4" on first call -> ONLY 1 retry call for ID "4" (2 total calls, NOT 7+ half-splits!)
    const callsSeen = [];
    const mockClassifier = async (_inst, _labels, recordsJson) => {
      const batch = JSON.parse(recordsJson);
      callsSeen.push(batch.map((b) => b.id));
      if (batch.length === 6) {
        return {
          results: batch
            .filter((b) => b.id !== '4')
            .map((b) => ({ id: b.id, label: b.text.includes('Crashes') || b.text.includes('Broken') ? 'negative' : 'positive' })),
        };
      }
      return {
        results: batch.map((b) => ({ id: b.id, label: 'positive' })),
      };
    };

    const classified = await chunkRecords.classifyContextRecords(rawPipe, 'Classify sentiment', ['positive', 'negative'], {
      maxItemsPerBatch: 10,
      classifyBatch: mockClassifier,
    });
    assert.equal(classified.totalRecords, 6);
    assert.deepEqual(classified.counts, { positive: 4, negative: 2 });
    assert.equal(callsSeen.length, 2, `Expected exactly 2 calls (1 full + 1 missing-ID salvage), got: ${JSON.stringify(callsSeen)}`);
    assert.deepEqual(callsSeen[1], ['4']);

    // Deterministic evidence line compaction
    const compacted = mapReduce.compactEvidenceLines(['Alpha fact', 'alpha   fact', 'Beta fact', 'Gamma fact'], { maxLines: 2 });
    assert.equal(compacted.keptCount, 2);
    assert.equal(compacted.truncated, true);
    assert.match(compacted.text, /Alpha fact\nBeta fact/);
  } finally {
    rt1.close();
    rt2.close();
  }
});

test('legal-evidence: auditJson builds flat top-level clause map, spanCitations builds carve-out audit packet, evidenceIndex builds claim packet', async () => {
  const { mod: auditJson, rt: rt1 } = await loadDomainModule('legal-evidence', ['legal-contract-nda'], 'auditJson');
  const { mod: spanCitations, rt: rt2 } = await loadDomainModule('legal-evidence', ['legal-contract-nda'], 'spanCitations');
  const { mod: evidenceIndex, rt: rt3 } = await loadDomainModule('legal-evidence', ['research-evidence-synthesis'], 'evidenceIndex');

  try {
    const spans = [
      { span_id: 0, start: 0, end: 50, text: 'Recipient shall keep Confidential Information secret.' },
      { span_id: 1, start: 51, end: 130, text: 'Notwithstanding the foregoing, Recipient may share with legal advisors.' },
      { span_id: 2, start: 131, end: 190, text: 'This agreement is governed by Delaware law.' },
    ];
    const hypotheses = [
      { clause_id: 'nda-1', text: 'Recipient shall not disclose information to third parties or advisors.' },
      { clause_id: 'nda-2', text: 'Recipient must purchase cyber liability insurance.' },
    ];

    const packet = spanCitations.buildClauseAuditPacket(hypotheses, spans, { topK: 2, neighborWindow: 1 });
    assert.equal(packet.totalSpans, 3);
    assert.equal(packet.clauses[0].clause_id, 'nda-1');
    assert.ok(packet.clauses[0].candidateSpans.some((s) => s.span_id === 1 && s.exceptionCues.includes('notwithstanding')));
    assert.match(packet.summaryText, /\[CUES:notwithstanding\]/);

    // Flat top-level map (NOT wrapped in { doc_id, verdicts })
    const validSpanIds = new Set([0, 1, 2]);
    const built = auditJson.buildAuditJson(
      {
        'nda-1': { label: 'contradicted', evidence_spans: [1, 1] },
        'nda-2': { label: 'not_mentioned', evidence_spans: [] },
      },
      ['nda-1', 'nda-2'],
      validSpanIds,
    );
    assert.equal('doc_id' in built, false);
    assert.equal('verdicts' in built, false);
    assert.deepEqual(built['nda-1'], { label: 'contradicted', evidence_spans: [1] });
    assert.deepEqual(built['nda-2'], { label: 'not_mentioned', evidence_spans: [] });

    // Nested wrapper must fail with clear flattening diagnostic
    const nestedCheck = spanCitations.validateVerdictMap(
      { doc_id: 11, verdicts: { 'nda-1': { label: 'contradicted', evidence_spans: [1] } } },
      ['nda-1'],
      validSpanIds,
    );
    assert.equal(nestedCheck.ok, false);
    assert.ok(nestedCheck.errors.some((e) => /Do not wrap.*verdicts/i.test(e)));

    // Evidence packet for multi-doc claim synthesis
    const docs = [
      { doc_id: 101, title: 'Vitamin D Trial', abstract: ['Background sentence.', 'Vitamin D reduced fractures by 18%.'] },
      { doc_id: 202, title: 'Unrelated Geology', abstract: ['Granite forms slowly underground.'] },
    ];
    const claims = [{ claim_id: 7, claim: 'Vitamin D reduces fracture risk.' }];
    const evPacket = evidenceIndex.buildClaimEvidencePacket(claims, docs, { topK: 1 });
    assert.equal(evPacket.candidatesByClaim['7'][0].doc_id, 101);
    assert.match(evPacket.summaryText, /\[doc_id=101\]/);
    assert.match(evPacket.summaryText, /\[1\] Vitamin D reduced fractures/);
  } finally {
    rt1.close();
    rt2.close();
    rt3.close();
  }
});

test('software-engineering: polyglotBuildTest chains /tmp builds in 1 call, runs Python/Node contract checks, summarizes diagnostics, and checks cleanliness', async () => {
  const { mod: poly, rt } = await loadDomainModule('software-engineering', ['polyglot-build-test'], 'polyglotBuildTest');
  const tmpDir = mkdtempSync(join(tmpdir(), 'natlang-swe-leverage-'));

  try {
    // 1. Ephemeral container safety: CMake + CTest using `/tmp/nl-cmake-build` chains into ONE exec call
    const execCalls = [];
    const chainRes = await poly.runPolyglotBuildTest(
      async (cmd) => {
        execCalls.push(cmd);
        return { exitCode: 0, stdout: '100% tests passed, 0 tests failed out of 3', stderr: '' };
      },
      ['CMakeLists.txt', 'solver.cpp'],
    );
    assert.equal(chainRes.ok, true);
    assert.equal(execCalls.length, 1, `Expected 1 chained exec call for /tmp CMake+CTest, got ${execCalls.length}`);
    assert.match(execCalls[0], /cmake -S \. -B \/tmp\/nl-cmake-build.*&&.*ctest --test-dir \/tmp\/nl-cmake-build/);

    // 2. Python contract check catches wrong return type (`list` vs `tuple`) and passes when fixed
    const execInTmp = makeExecInDir(tmpDir);
    writeFileSync(join(tmpDir, 'solution.py'), 'def make_pair(x):\n    return [x, x + 1]\n', 'utf8');
    const pyFail = await poly.runPythonContractCheck(
      execInTmp,
      'solution.py',
      'from solution import make_pair\nres = make_pair(3)\nassert isinstance(res, tuple), f"expected tuple, got {type(res)}"',
    );
    assert.equal(pyFail.ok, false);
    assert.ok(pyFail.firstErrors.some((e) => e.includes('AssertionError')));

    writeFileSync(join(tmpDir, 'solution.py'), 'def make_pair(x):\n    return (x, x + 1)\n', 'utf8');
    const pyPass = await poly.runPythonContractCheck(
      execInTmp,
      'solution.py',
      'from solution import make_pair\nres = make_pair(3)\nassert isinstance(res, tuple) and res == (3, 4)',
    );
    assert.equal(pyPass.ok, true);

    // 3. Node ESM contract check resolves workspace-relative `./calc.mjs` cleanly
    writeFileSync(join(tmpDir, 'calc.mjs'), 'export const add = (a, b) => a + b;\n', 'utf8');
    const nodePass = await poly.runNodeEsmContractCheck(
      execInTmp,
      'calc.mjs',
      "import { add } from './calc.mjs'; if (add(2, 3) !== 5) throw new Error('bad sum');",
    );
    assert.equal(nodePass.ok, true);

    // 4. Compact diagnostic deduplication
    const noisyLog = [
      'src/app.cpp:12:5: error: undeclared identifier x',
      'note: something noisy',
      'src/app.cpp:12:5: error: undeclared identifier x',
      'src/app.cpp:19:8: error: expected semicolon',
    ].join('\n');
    const digest = poly.summarizeDiagnostics(noisyLog);
    assert.equal(digest.errorCount, 3);
    assert.equal(digest.uniqueErrors.length, 2);
    assert.match(digest.compactText, /Unique diagnostics \(2 shown of 3 error lines\)/);

    // 5. Workspace cleanliness flags stray scratch artifacts
    execFileSync('git', ['init', '-q'], { cwd: tmpDir });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: tmpDir });
    execFileSync('git', ['config', 'user.name', 'Test'], { cwd: tmpDir });
    execFileSync('git', ['add', 'solution.py', 'calc.mjs'], { cwd: tmpDir });
    execFileSync('git', ['commit', '-q', '-m', 'init'], { cwd: tmpDir });
    writeFileSync(join(tmpDir, 'verify.mjs'), 'console.log(1);\n', 'utf8');
    const dirty = await poly.checkWorkspaceCleanliness(execInTmp);
    assert.equal(dirty.clean, false);
    assert.ok(dirty.strayScratchFiles.includes('verify.mjs'));
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
    rt.close();
  }
});

test('evolution safeguards: autoCheck catches SQL Cartesian fanout & nested audit.json, and checkSkillGraduationPolicy blocks narrow single-task prose', async () => {
  const { createNatlangDomainExecutor, checkSkillGraduationPolicy } = await import('../dist/evolution/index.js');
  const { GitWorktreeEnvironment } = await import('../dist/environments/git-worktree.js');
  const { mountDomainPackages } = await import('../dist/package/domain-packages.js');

  // 1. Graduation policy rejects narrow task-harness recipes and >360-char helperless prose
  const narrowHarness = checkSkillGraduationPolicy(
    '- **[pkg:long-context-aggregation | lift=0.34]** Multi-document search-and-answer: read BRIEF.md + corpus/index.json, grep/search only matching docs, write answer.json.',
  );
  assert.equal(narrowHarness.ok, false);
  assert.match(narrowHarness.reason, /narrow single-task|crisp \.ts helper/i);

  const verboseProse = checkSkillGraduationPolicy(
    '- **[pkg:lang-python | lift=0.50]** ' + 'Always carefully manually inspect every single formatting nuance in prose without calling any reusable helper module. '.repeat(4),
    new Set(['runPythonContractCheck']),
  );
  assert.equal(verboseProse.ok, false);
  assert.match(verboseProse.reason, /references zero exported package helpers/i);

  const conciseHelperRule = checkSkillGraduationPolicy(
    '- **[pkg:lang-python | lift=0.50]** Verify exact return types and edge cases with polyglotBuildTest.runPythonContractCheck before finalizing.',
    new Set(['runPythonContractCheck']),
  );
  assert.equal(conciseHelperRule.ok, true);

  // 2. Post-write autoCheck catches implicit_cross_join, cross_table_count_ratio, and nested audit.json wrapper
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-autocheck-guards-'));
  const repoDir = join(workDir, 'repo');
  const domainDir = join(workDir, 'domain');
  mkdirSync(repoDir, { recursive: true });
  mkdirSync(join(domainDir, 'kernel'), { recursive: true });
  mkdirSync(join(domainDir, 'packages'), { recursive: true });
  writeFileSync(join(domainDir, 'natlang.json'), JSON.stringify({ schema: 'natlang.package/v2', name: 'guard-dom', version: '0.1.0', include: [] }));
  writeFileSync(join(repoDir, 'hypotheses.json'), JSON.stringify([{ clause_id: 'nda-1', text: 'Clause 1' }]));
  writeFileSync(join(repoDir, 'spans.json'), JSON.stringify([{ span_id: 0, text: 'Span 0' }]));
  execFileSync('sqlite3', [
    join(repoDir, 'database.sqlite'),
    'CREATE TABLE a (id INTEGER); CREATE TABLE b (id INTEGER); INSERT INTO a VALUES (1),(2); INSERT INTO b VALUES (10);',
  ]);
  execFileSync('git', ['init', '-q'], { cwd: repoDir });
  execFileSync('git', ['config', 'user.email', 't@e.com'], { cwd: repoDir });
  execFileSync('git', ['config', 'user.name', 'T'], { cwd: repoDir });
  execFileSync('git', ['add', '.'], { cwd: repoDir });
  execFileSync('git', ['commit', '-q', '-m', 'init'], { cwd: repoDir });

  const env = await GitWorktreeEnvironment.create({ id: 'guard-test', sourceDir: repoDir });
  try {
    const bundle = mountDomainPackages(domainDir, [], { domain: 'data-analytics' });
    let turn = 0;
    const toolMsgs = [];
    const executor = createNatlangDomainExecutor({
      modelId: 'mock-guard',
      driver: async (req) => {
        const last = req.messages?.[req.messages.length - 1];
        if (last?.role === 'tool') toolMsgs.push(String(last.content ?? ''));
        turn += 1;
        if (turn === 1) {
          return {
            calls: [['write_file', { path: 'answer.sql', content: 'SELECT CAST(COUNT(a.id) AS REAL) / NULLIF(COUNT(b.id), 0) FROM a, b;\n' }]],
            prompt_tokens: 10,
            completion_tokens: 10,
          };
        }
        if (turn === 2) {
          return {
            calls: [['write_file', { path: 'audit.json', content: JSON.stringify({ doc_id: 1, verdicts: { 'nda-1': { label: 'entailed', evidence_spans: [0] } } }) }]],
            prompt_tokens: 10,
            completion_tokens: 10,
          };
        }
        return { calls: [['return_result', { status: 'success', value: 'done' }]], prompt_tokens: 10, completion_tokens: 10 };
      },
    });
    const res = await executor({
      task: { id: 't-guard', domain: 'data-analytics', prompt: 'Check SQL and audit.json', sourceDir: repoDir },
      env,
      bundle,
      attemptIndex: 0,
      domainRoot: domainDir,
    });
    assert.match(String(res.autoChecks?.['answer.sql'] ?? ''), /implicit_cross_join/);
    assert.match(String(res.autoChecks?.['answer.sql'] ?? ''), /cross_table_count_ratio/);
    assert.match(String(res.autoChecks?.['audit.json'] ?? ''), /nested "verdicts" key/i);
  } finally {
    await env.dispose();
    rmSync(workDir, { recursive: true, force: true });
  }
});
