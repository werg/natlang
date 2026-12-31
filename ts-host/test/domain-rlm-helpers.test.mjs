import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

test('all 24 packages across all 4 living domains load cleanly, auto-resolve polyglot-build-test dependencies, and pass checkDomainAndPackages', async () => {
  const { discoverDomainPackages, matchDomainPackages, mountDomainPackages } = await import('../dist/package/domain-packages.js');
  const { loadMountedDomainProcedures } = await import('../dist/evolution/agent-runner.js');
  const { checkProject, nodeProjectFiles } = await import('../dist/compiler/node-project.js');
  const { checkDomainAndPackages } = await import('../dist/compiler/project.js');

  const domains = ['software-engineering', 'data-analytics', 'knowledge-operations', 'legal-evidence'];
  let total = 0;

  for (const domain of domains) {
    const domainRoot = join(REPO_ROOT, 'domains', domain);
    const pkgs = discoverDomainPackages(domainRoot);
    total += pkgs.length;
    const bundle = mountDomainPackages(domainRoot, pkgs.map((p) => p.id), { domain });
    const loaded = loadMountedDomainProcedures(domainRoot, bundle);
    assert.deepEqual(loaded.warnings, [], `${domain} warnings: ${JSON.stringify(loaded.warnings)}`);

    const check = checkDomainAndPackages(domainRoot, {
      files: nodeProjectFiles,
      write: false,
      checkRoot: (dir) => checkProject(dir, { write: false, validateDomainPackages: false }),
    });
    const errors = check.diagnostics.filter((d) => d.severity === 'error');
    assert.equal(check.ok, true, `${domain} checkDomainAndPackages errors: ${JSON.stringify(errors)}`);
  }
  assert.ok(total >= 20, `expected at least 20 living domain packages, got ${total}`);

  // Verify dependency mounting: lang-typescript, build-c-cpp, and lang-python all automatically mount polyglot-build-test.
  const sweRoot = join(REPO_ROOT, 'domains', 'software-engineering');
  for (const pkgId of ['lang-typescript', 'build-c-cpp', 'lang-python']) {
    const bundle = mountDomainPackages(sweRoot, [pkgId], { domain: 'software-engineering' });
    assert.ok(
      bundle.mountedNames.includes('polyglot-build-test'),
      `Mounting ${pkgId} must auto-mount polyglot-build-test, got: ${JSON.stringify(bundle.mountedNames)}`,
    );
    const loaded = loadMountedDomainProcedures(sweRoot, bundle);
    assert.ok('polyglotBuildTest' in loaded.codebase, `polyglotBuildTest must be bound top-level when mounting ${pkgId}`);
  }

  // Verify Rust and Go repos auto-match polyglot-build-test.
  const swePkgs = discoverDomainPackages(sweRoot);
  const rustMatch = matchDomainPackages(swePkgs, { domain: 'software-engineering', files: ['Cargo.toml', 'src/lib.rs'] });
  assert.ok(rustMatch.some((m) => m.pkg.id === 'polyglot-build-test'), 'Rust repo must match polyglot-build-test');
  const goMatch = matchDomainPackages(swePkgs, { domain: 'software-engineering', files: ['go.mod', 'main_test.go'] });
  assert.ok(goMatch.some((m) => m.pkg.id === 'polyglot-build-test'), 'Go repo must match polyglot-build-test');

  // Verify legal-evidence kernel mounts citationVerification for BOTH legal-contract-nda and research-evidence-synthesis.
  const legalRoot = join(REPO_ROOT, 'domains', 'legal-evidence');
  for (const pkgId of ['legal-contract-nda', 'research-evidence-synthesis']) {
    const bundle = mountDomainPackages(legalRoot, [pkgId], { domain: 'legal-evidence' });
    const loaded = loadMountedDomainProcedures(legalRoot, bundle);
    assert.ok('citationVerification' in loaded.codebase, `citationVerification must mount alongside ${pkgId}`);
  }
});

test('software-engineering polyglotBuildTest detects Node/TS, C++17, Rust, Go, Python and parses + runs tests cleanly', async () => {
  const { mod, rt } = await loadDomainModule('software-engineering', ['polyglot-build-test'], 'polyglotBuildTest');
  try {
    // Detection across all 5 ecosystems
    const vitestPlan = mod.detectBuildTestPlan(
      ['package.json', 'tsconfig.json', 'src/app.ts', 'test/app.test.ts'],
      JSON.stringify({ scripts: { test: 'vitest run' }, devDependencies: { vitest: '^2.0.0' } }),
    );
    assert.equal(vitestPlan.ecosystem, 'node-ts');
    assert.equal(vitestPlan.runner, 'vitest');
    assert.equal(vitestPlan.typecheckCommand, 'npx --no-install tsc --noEmit');
    assert.match(vitestPlan.testCommand, /vitest run/);

    const jestPlan = mod.detectBuildTestPlan(
      ['package.json', 'index.js'],
      JSON.stringify({ scripts: { test: 'jest' }, devDependencies: { jest: '^29.0.0' } }),
    );
    assert.equal(jestPlan.runner, 'jest');

    const mochaPlan = mod.detectBuildTestPlan(
      ['package.json', 'index.js'],
      JSON.stringify({ devDependencies: { mocha: '^10.0.0' } }),
    );
    assert.equal(mochaPlan.runner, 'mocha');

    const cmakePlan = mod.detectBuildTestPlan(['CMakeLists.txt', 'src/solver.cpp', 'include/solver.hpp']);
    assert.equal(cmakePlan.ecosystem, 'cpp17');
    assert.equal(cmakePlan.runner, 'cmake-ctest');
    assert.match(cmakePlan.buildCommand, /\/tmp\/nl-cmake-build/);
    assert.match(cmakePlan.testCommand, /ctest/);

    const gppPlan = mod.detectBuildTestPlan(['math.cpp', 'math.hpp', 'math_test.cpp']);
    assert.equal(gppPlan.ecosystem, 'cpp17');
    assert.equal(gppPlan.runner, 'gpp-cpp17');
    assert.match(gppPlan.buildCommand, /-std=c\+\+17/);
    assert.match(gppPlan.buildCommand, /\/tmp\/nl-cpp-test/);

    const rustPlan = mod.detectBuildTestPlan(['Cargo.toml', 'src/lib.rs']);
    assert.equal(rustPlan.ecosystem, 'rust');
    assert.equal(rustPlan.runner, 'cargo');

    const goPlan = mod.detectBuildTestPlan(['go.mod', 'pkg/calc.go', 'pkg/calc_test.go']);
    assert.equal(goPlan.ecosystem, 'go');
    assert.equal(goPlan.runner, 'go-test');

    const pyPlan = mod.detectBuildTestPlan(['pyproject.toml', 'app.py', 'tests/test_app.py']);
    assert.equal(pyPlan.ecosystem, 'python');
    assert.equal(pyPlan.runner, 'pytest');

    // Structured output parsing
    const vitestOut = mod.parseBuildTestOutput(
      'FAIL src/foo.test.ts\nAssertionError: expected 1 to be 2\nTests  1 failed | 9 passed (10)\n',
      1,
      'node-ts',
      'vitest',
    );
    assert.equal(vitestOut.ok, false);
    assert.equal(vitestOut.passed, 9);
    assert.equal(vitestOut.failed, 1);
    assert.ok(vitestOut.firstErrors.some((e) => e.includes('AssertionError')));

    const cargoOut = mod.parseBuildTestOutput(
      'test result: ok. 14 passed; 0 failed; 2 ignored; 0 measured',
      0,
      'rust',
      'cargo',
    );
    assert.equal(cargoOut.ok, true);
    assert.equal(cargoOut.passed, 14);
    assert.equal(cargoOut.failed, 0);
    assert.equal(cargoOut.skipped, 2);

    const pytestOut = mod.parseBuildTestOutput(
      'E   AssertionError: boom\n3 passed, 1 failed, 1 skipped in 0.14s\n',
      1,
      'python',
      'pytest',
    );
    assert.equal(pytestOut.ok, false);
    assert.equal(pytestOut.passed, 3);
    assert.equal(pytestOut.failed, 1);
    assert.equal(pytestOut.skipped, 1);

    // End-to-end execution + compressOutput callback
    const compressedCalls = [];
    const hugeLog = 'line ok\n'.repeat(800) + 'src/main.cpp:42:9: error: invalid conversion\n';
    const runRes = await mod.runPolyglotBuildTest(
      async (cmd) => ({ exitCode: 1, stdout: '', stderr: `${cmd}\n${hugeLog}` }),
      ['src/main.cpp', 'src/main_test.cpp'],
      {
        maxOutputChars: 1200,
        compress: true,
        compressFn: async (text, goal) => {
          compressedCalls.push({ len: text.length, goal });
          return 'Root cause: invalid conversion at src/main.cpp:42';
        },
      },
    );
    assert.equal(runRes.ok, false);
    assert.equal(runRes.truncated, true);
    assert.equal(compressedCalls.length, 1);
    assert.match(runRes.compressedSummary, /src\/main\.cpp:42/);
    assert.ok(runRes.firstErrors.some((e) => e.includes('src/main.cpp:42:9: error:')));
  } finally {
    rt.close();
  }
});

test('data-analytics sqliteVerifier inspects schema/FKs/samples, verifies read-only SQL diagnostics, and writes verified .sql files', async () => {
  const { mod, rt } = await loadDomainModule('data-analytics', ['sql-sqlite-analytics'], 'sqliteVerifier');
  const tmpDir = mkdtempSync(join(tmpdir(), 'natlang-sqlite-verifier-'));
  try {
    const dbPath = join(tmpDir, 'sample.sqlite');
    execSync(
      `sqlite3 ${JSON.stringify(dbPath)} "` +
        'CREATE TABLE departments (id INTEGER PRIMARY KEY, name TEXT NOT NULL);' +
        'CREATE TABLE employees (id INTEGER PRIMARY KEY, dept_id INTEGER REFERENCES departments(id), name TEXT, salary REAL, notes TEXT);' +
        "INSERT INTO departments VALUES (1, 'Eng'), (2, 'Ops');" +
        "INSERT INTO employees VALUES (10, 1, 'Alice', 120000, NULL), (11, 1, 'Bob', 110000, NULL), (12, 2, 'Cara', NULL, NULL);" +
        '"',
    );

    const execInTmp = async (cmd) => {
      try {
        const stdout = execSync(cmd, { cwd: tmpDir, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
        return { exitCode: 0, stdout, stderr: '' };
      } catch (err) {
        return {
          exitCode: typeof err.status === 'number' ? err.status : 1,
          stdout: String(err.stdout ?? ''),
          stderr: String(err.stderr ?? err.message ?? ''),
        };
      }
    };

    // 1. Inspect database schema, FKs, row counts, and sample rows
    const inspection = await mod.inspectSqliteDatabase(execInTmp, 'sample.sqlite', { sampleLimit: 2 });
    assert.equal(inspection.tables.length, 2);
    const emp = inspection.tables.find((t) => t.name === 'employees');
    assert.ok(emp, 'expected employees table');
    assert.equal(emp.rowCount, 3);
    assert.equal(emp.sampleRows.length, 2);
    assert.equal(emp.foreignKeys.length, 1);
    assert.equal(emp.foreignKeys[0].table, 'departments');
    assert.equal(emp.foreignKeys[0].from, 'dept_id');
    assert.match(inspection.summaryText, /employees \(3 rows\)/);
    assert.match(inspection.summaryText, /dept_id->departments\.id/);

    // 2. Refuse mutating / multi-statement SQL before execution
    assert.equal(mod.isReadOnlySql('DELETE FROM employees;'), false);
    assert.equal(mod.isReadOnlySql('SELECT 1; DROP TABLE employees;'), false);
    assert.equal(mod.isReadOnlySql('WITH cte AS (SELECT id FROM employees) SELECT COUNT(*) FROM cte;'), true);

    const blocked = await mod.verifySqliteQuery(execInTmp, 'sample.sqlite', 'DROP TABLE employees;');
    assert.equal(blocked.ok, false);
    assert.equal(blocked.readOnly, false);

    // 3. Verify valid SQL with null diagnostics
    const check = await mod.verifySqliteQuery(
      execInTmp,
      'sample.sqlite',
      '```sql\nSELECT d.name, COUNT(e.id) AS headcount, AVG(e.salary) AS avg_sal, MAX(e.notes) AS any_note FROM departments d LEFT JOIN employees e ON e.dept_id = d.id GROUP BY d.name ORDER BY d.name\n```',
    );
    assert.equal(check.ok, true);
    assert.equal(check.rowCount, 2);
    assert.deepEqual(check.columns, ['name', 'headcount', 'avg_sal', 'any_note']);
    assert.ok(check.sanityWarnings.some((w) => w.startsWith('all_null_column:any_note')));

    // 4. Write clean .sql file and verify read-back execution
    const envLike = {
      exec: execInTmp,
      writeFile: async (relPath, content) => {
        writeFileSync(join(tmpDir, relPath), content, 'utf8');
      },
    };
    const saved = await mod.writeAndVerifySqlFile(
      envLike,
      'sample.sqlite',
      'query.sql',
      'SELECT name FROM departments ORDER BY name',
    );
    assert.equal(saved.ok, true);
    assert.equal(saved.writtenPath, 'query.sql');
    assert.equal(readFileSync(join(tmpDir, 'query.sql'), 'utf8'), 'SELECT name FROM departments ORDER BY name;\n');
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
    rt.close();
  }
});

test('knowledge-operations chunkedMapReduce splits large documents structurally and runs native askBatch + compressOutput map-reduce', async () => {
  const { mountDomainPackages } = await import('../dist/package/domain-packages.js');
  const { loadMountedDomainProcedures } = await import('../dist/evolution/agent-runner.js');
  const { createNatlangRuntime } = await import('../dist/platform/node.js');
  const { moduleInstance } = await import('../dist/runtime/modules.js');

  const domainRoot = join(REPO_ROOT, 'domains', 'knowledge-operations');
  const bundle = mountDomainPackages(domainRoot, ['long-context-aggregation'], { domain: 'knowledge-operations' });
  const loaded = loadMountedDomainProcedures(domainRoot, bundle);
  const item = loaded.codebase.chunkedMapReduce;
  assert.ok(item && item.kind === 'module');

  // Build a realistic 36,000+ char multi-section document with signal buried in the middle.
  const sections = [];
  for (let i = 1; i <= 12; i++) {
    const body = i === 6
      ? 'CRITICAL_EVENT: Regional outage resolved at 14:22 UTC with failover cluster B.\n'
      : `Routine operational telemetry entry for section ${i} with normal latency metrics.\n`.repeat(35);
    sections.push(`## Section ${i}\n${body}`);
  }
  const bigDoc = sections.join('\n');
  assert.ok(bigDoc.length > 25_000, `Expected >25k char document, got ${bigDoc.length}`);

  // Drive NatLang's real askBatch + compressOutput inside createNatlangRuntime!
  let driverCalls = 0;
  const driver = async (req) => {
    driverCalls += 1;
    const msgText = JSON.stringify(req.messages);
    if (msgText.includes('CRITICAL_EVENT')) {
      return { calls: [['return_result', { status: 'success', value: 'Outage resolved at 14:22 UTC via failover cluster B' }]], prompt_tokens: 50, completion_tokens: 15 };
    }
    if (msgText.includes('Outage resolved at 14:22 UTC')) {
      return { calls: [['return_result', { status: 'success', value: 'FINAL: Outage resolved at 14:22 UTC via failover cluster B' }]], prompt_tokens: 40, completion_tokens: 15 };
    }
    return { calls: [['return_result', { status: 'success', value: 'NONE' }]], prompt_tokens: 30, completion_tokens: 5 };
  };

  const rt = createNatlangRuntime({
    model: { driver, id: 'mock-map-reduce' },
    programRoot: domainRoot,
    calls: false,
  });
  try {
    const mod = await rt.run(() => moduleInstance(rt.platform, item, loaded.codebase));

    const chunks = mod.splitDocumentChunks(bigDoc, { maxChunkChars: 6000, overlapChars: 200 });
    assert.ok(chunks.length >= 4, `Expected >=4 chunks, got ${chunks.length}`);
    for (const c of chunks) {
      assert.ok(c.charCount <= 6200, `Chunk ${c.index} exceeded budget: ${c.charCount}`);
      assert.ok(c.endOffset > c.startOffset);
    }

    // Native end-to-end execution through NatLang runtime's real askBatch + compressOutput!
    const mr = await rt.run(() =>
      mod.mapReduceDocument(bigDoc, 'Find any critical outage resolution time and cluster', 'Synthesize the outage resolution', {
        maxChunkChars: 6000,
        concurrency: 3,
        representation: 'text',
      }),
    );
    assert.ok(mr.chunkCount >= 4);
    assert.equal(mr.nonEmptyCount, 1);
    assert.match(String(mr.reduced), /14:22 UTC/);
    assert.ok(driverCalls >= mr.chunkCount + 1, 'Expected askBatch map calls plus compressOutput reduce call');

    // Hierarchical tree-reduction branch (10 findings with reduceBatchSize=3)
    const manyFindings = Array.from({ length: 10 }, (_, idx) => ({
      index: idx,
      heading: `## S${idx + 1}`,
      startOffset: idx * 100,
      endOffset: (idx + 1) * 100,
      finding: `Fact ${idx + 1}`,
      empty: false,
    }));
    const batchSizesSeen = [];
    const reducedTree = await mod.reduceChunkFindings(manyFindings, 'Combine all facts', {
      reduceBatchSize: 3,
      runBatch: async (prompts) => {
        batchSizesSeen.push(prompts.length);
        return prompts.map((_, i) => `Merged-${i}`);
      },
      runCompress: async (input) => `COMPRESSED(${String(input).split('\n\n').length})`,
    });
    assert.ok(batchSizesSeen.length >= 2, `Expected multi-level tree reduction, saw levels: ${JSON.stringify(batchSizesSeen)}`);
    assert.match(String(reducedTree), /^COMPRESSED\(/);
  } finally {
    rt.close();
  }
});

test('legal-evidence citationVerification indexes spans, retrieves neighbor carve-outs, and verifies entailment/contradiction verdicts', async () => {
  const { mod, rt } = await loadDomainModule('legal-evidence', ['legal-contract-nda'], 'citationVerification');
  try {
    const contractText = [
      'Recipient shall keep all Confidential Information strictly confidential for five years.',
      'Notwithstanding the foregoing, Recipient may disclose Confidential Information to its legal advisors and affiliates.',
      'Upon termination, Recipient shall return or destroy all copies within thirty days.',
    ].join('\n');

    const units = mod.indexTextIntoSpans(contractText, { docId: 'nda-1', mode: 'sentence' });
    assert.equal(units.length, 3);
    assert.equal(contractText.slice(units[1].startOffset, units[1].endOffset), units[1].text);

    const index = mod.buildCitationIndex(units);
    const hits = mod.retrieveRelevantCitations(index, 'Recipient must keep confidential information secret for five years', {
      topK: 1,
      neighborWindow: 1,
    });
    assert.ok(hits.length >= 2, 'Neighbor window must surface adjacent carve-out clause with Notwithstanding');
    assert.ok(hits.some((h) => h.hasExceptionCue && h.exceptionCues.includes('notwithstanding')));

    // Valid contradiction verdict grounded in carve-out span
    const okContra = mod.verifyStructuredEntailment(
      'Recipient may never share information with advisors',
      'contradicted',
      [units[1].id],
      index,
    );
    assert.equal(okContra.ok, true);
    assert.equal(okContra.normalizedVerdict, 'contradicted');

    // Entailed verdict citing an exception clause emits an audit warning
    const warnEntail = mod.verifyStructuredEntailment(
      'Recipient may disclose confidential information to legal advisors',
      'SUPPORT',
      [units[1].id],
      index,
    );
    assert.equal(warnEntail.ok, true);
    assert.ok(warnEntail.warnings.some((w) => w.includes('exception/negation cues')));

    // Invalid abstention with non-empty citation fails
    const badAbstain = mod.verifyStructuredEntailment(
      'Recipient must pay liquidated damages',
      'not_mentioned',
      [units[0].id],
      index,
    );
    assert.equal(badAbstain.ok, false);
    assert.ok(badAbstain.errors.some((e) => e.includes('empty citation list')));

    // Batch verification catches unknown citation IDs
    const batch = mod.verifyVerdictBatch(
      [
        { id: 'c1', claim: 'Return copies within thirty days', label: 'entailed', citedIds: [units[2].id] },
        { id: 'c2', claim: 'Unmentioned topic', label: 'NOT_ENOUGH_INFO', citedIds: [] },
        { id: 'c3', claim: 'Bad citation', label: 'CONTRADICT', citedIds: ['missing:999'] },
      ],
      index,
    );
    assert.equal(batch.ok, false);
    assert.equal(batch.checked, 3);
    assert.equal(batch.failed, 1);
    assert.deepEqual(batch.results.c3.missingIds, ['missing:999']);
  } finally {
    rt.close();
  }
});
