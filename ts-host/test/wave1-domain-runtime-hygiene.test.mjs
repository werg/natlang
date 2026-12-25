import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import vm from 'node:vm';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..');

function loadDomainTsModule(relPath) {
  const fullPath = join(REPO_ROOT, relPath);
  const source = readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    fileName: fullPath,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, strict: true },
  }).outputText;
  const exportsObj = {};
  const moduleObj = { exports: exportsObj };
  vm.runInNewContext(transpiled, { exports: exportsObj, module: moduleObj });
  return moduleObj.exports;
}

test('all 23 domain packages across all 4 domains load with ZERO warnings via loadMountedDomainProcedures and pass checkDomainAndPackages', async () => {
  const { discoverDomainPackages, mountDomainPackages } = await import('../dist/package/domain-packages.js');
  const { loadMountedDomainProcedures } = await import('../dist/evolution/agent-runner.js');
  const { checkProject, nodeProjectFiles } = await import('../dist/compiler/node-project.js');
  const { checkDomainAndPackages } = await import('../dist/compiler/project.js');

  const domains = ['data-analytics', 'knowledge-operations', 'legal-evidence', 'software-engineering'];
  let totalPackages = 0;

  for (const domain of domains) {
    const domainRoot = join(REPO_ROOT, 'domains', domain);
    const pkgs = discoverDomainPackages(domainRoot);
    totalPackages += pkgs.length;
    const bundle = mountDomainPackages(domainRoot, pkgs.map((p) => p.id), { domain });
    const loaded = loadMountedDomainProcedures(domainRoot, bundle);
    assert.deepEqual(
      loaded.warnings,
      [],
      `${domain}: expected zero loadMountedDomainProcedures warnings, got: ${JSON.stringify(loaded.warnings)}`,
    );

    const check = checkDomainAndPackages(domainRoot, {
      files: nodeProjectFiles,
      write: false,
      checkRoot: (dir) => checkProject(dir, { write: false, validateDomainPackages: false }),
    });
    const errors = check.diagnostics.filter((d) => d.severity === 'error');
    assert.equal(check.ok, true, `${domain}: checkDomainAndPackages failed: ${JSON.stringify(errors)}`);
    assert.equal(check.checkedPackages.length, pkgs.length, `${domain}: expected all packages checked`);
  }

  assert.equal(totalPackages, 23, 'expected all 23 packages across the 4 domains');

  // Also verify platform-linux-docker/SKILL.md stays cleanly under MAX_SKILL_CHARS (4500).
  const linuxSkill = readFileSync(
    join(REPO_ROOT, 'domains', 'software-engineering', 'packages', 'platform-linux-docker', 'SKILL.md'),
    'utf8',
  );
  assert.ok(linuxSkill.length <= 4500, `platform-linux-docker/SKILL.md is ${linuxSkill.length} chars (> 4500)`);
});

test('checkDomainAndPackages rejects broken packages (hyphenated filenames and basename collisions)', async () => {
  const { checkProject, nodeProjectFiles } = await import('../dist/compiler/node-project.js');
  const { checkDomainAndPackages } = await import('../dist/compiler/project.js');

  const root = mkdtempSync(join(tmpdir(), 'natlang-domain-check-'));
  try {
    mkdirSync(join(root, 'packages', 'bad-pkg'), { recursive: true });
    writeFileSync(
      join(root, 'natlang.json'),
      JSON.stringify({ schema: 'natlang.package/v2', name: 'test-domain', version: '0.1.0', domainPackage: { domain: 'test' } }),
    );
    writeFileSync(
      join(root, 'packages', 'bad-pkg', 'natlang.json'),
      JSON.stringify({
        schema: 'natlang.package/v2',
        name: 'bad-pkg',
        version: '0.1.0',
        include: ['bad-helper.ts'],
        domainPackage: { domain: 'test', provides: ['bad'] },
      }),
    );
    writeFileSync(join(root, 'packages', 'bad-pkg', 'bad-helper.ts'), 'export function ok(x: number): number { return x; }\n');

    const res = checkDomainAndPackages(root, {
      files: nodeProjectFiles,
      write: false,
      checkRoot: (dir) => checkProject(dir, { write: false, validateDomainPackages: false }),
    });
    assert.equal(res.ok, false, 'checkDomainAndPackages must fail on invalid callable filename in package');
    assert.ok(res.diagnostics.some((d) => d.file.startsWith('packages/bad-pkg/')));

    // Plain checkProject(root) must also fail (no longer blind to packages/*).
    const plain = checkProject(root, { write: false });
    assert.equal(plain.ok, false, 'checkProject must also catch broken domain packages');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('verifyResponse respects paragraphDivider in paragraphStartWord and uses word-boundary matching for forbiddenWords', () => {
  const { verifyResponse } = loadDomainTsModule('domains/knowledge-operations/packages/ops-policy-compliance/verifyResponse.ts');

  // Word-boundary forbiddenWords: "no" must NOT reject "not" or "know", but MUST reject standalone "no".
  const allowed = verifyResponse('We do not know yet.', { forbiddenWords: ['no'] });
  assert.equal(allowed.ok, true, `expected ok=true, got errors: ${JSON.stringify(allowed.errors)}`);

  const rejected = verifyResponse('The answer is no, sorry.', { forbiddenWords: ['no'] });
  assert.equal(rejected.ok, false);
  assert.ok(rejected.errors.some((e) => e.includes('forbidden word present: no')));

  // paragraphStartWord must respect paragraphDivider ("***") instead of splitting only on blank lines.
  const dividedText = 'Alpha paragraph one.\n***\nBeta paragraph two.\n***\nGamma paragraph three.';
  const okDiv = verifyResponse(dividedText, {
    paragraphs: 3,
    paragraphDivider: '***',
    paragraphStartWord: { index: 2, word: 'Beta' },
  });
  assert.equal(okDiv.ok, true, `expected ok=true with divider ***, got: ${JSON.stringify(okDiv.errors)}`);

  const badDiv = verifyResponse(dividedText, {
    paragraphs: 3,
    paragraphDivider: '***',
    paragraphStartWord: { index: 2, word: 'Gamma' },
  });
  assert.equal(badDiv.ok, false);
  assert.ok(badDiv.errors.some((e) => e.includes('paragraph 2 must start with: Gamma')));

  // Also check sys-answer-writer's isValidAnswerContent rejects embedded CR/LF newlines.
  const { isValidAnswerContent } = loadDomainTsModule('domains/data-analytics/packages/sys-answer-writer/answerWriterHelpers.ts');
  assert.equal(isValidAnswerContent('42'), true);
  assert.equal(isValidAnswerContent('42\n43'), false);
  assert.equal(isValidAnswerContent('42\r43'), false);
});

test('shownCharsFor caps at 10,000 by default and NativeToolAgent triggers proactive compact_history past 28k on 128k windows', async () => {
  const { DEFAULT_MAX_SHOWN_CHARS, shownCharsFor } = await import('../dist/native/cutoff.js');
  const { NativeToolAgent } = await import('../dist/native/agent.js');
  const { COMPACTION_NOTICE } = await import('../dist/native/prompt.js');
  const { session: open } = await import('./support/natlang.mjs');

  assert.equal(DEFAULT_MAX_SHOWN_CHARS, 10_000);
  assert.equal(shownCharsFor(131_072), 10_000);
  assert.equal(shownCharsFor(16_384), 7_168);
  assert.equal(shownCharsFor(131_072, { maxChars: 20_000 }), 20_000);

  const prevEnv = process.env.NATLANG_MAX_SHOWN_CHARS;
  try {
    process.env.NATLANG_MAX_SHOWN_CHARS = '15000';
    assert.equal(shownCharsFor(131_072), 15_000);
  } finally {
    if (prevEnv === undefined) delete process.env.NATLANG_MAX_SHOWN_CHARS;
    else process.env.NATLANG_MAX_SHOWN_CHARS = prevEnv;
  }

  const { session } = open({ type: '() => number', instructions: 'Inspect outputs.' });
  const compactNotices = [];
  let turn = 0;
  const driver = (request) => {
    turn++;
    const hasNotice = request.messages.some((m) => typeof m.content === 'string' && m.content.includes(COMPACTION_NOTICE));
    if (hasNotice) {
      const approxTokens = Math.round(JSON.stringify(request.messages).length / 3.5);
      compactNotices.push({ turn, approxTokens });
      return { calls: [['compact_history', { note: 'Compacted summary.' }]], prompt_tokens: approxTokens };
    }
    if (turn <= 14) {
      return { calls: [['eval', { code: `console.log('x'.repeat(9500)); ${turn}` }]], prompt_tokens: Math.round(JSON.stringify(request.messages).length / 3.5) };
    }
    return { calls: [['return_result', { status: 'success', value: turn }]], prompt_tokens: 1000 };
  };

  await new NativeToolAgent(driver, { contextTokens: 131_072, maxTurns: 25 }).run(session);
  assert.ok(compactNotices.length >= 1, 'expected proactive compact_history notice on 131k context window');
  assert.ok(compactNotices[0].approxTokens < 45_000, `expected proactive compaction around 28k (not 84k+), got ~${compactNotices[0].approxTokens}`);
});

test('failureRepairs resets to 0 on ANY successful tool call (including non-eval read_page), not only eval', async () => {
  const { NativeToolAgent } = await import('../dist/native/agent.js');
  const { session: open } = await import('./support/natlang.mjs');

  const { session } = open({ type: '() => string', instructions: 'Read page and return.' });
  let step = 0;
  const driver = () => {
    step++;
    if (step === 1) {
      // Produce a cut-off output so read_page succeeds later.
      return { calls: [['eval', { code: `console.log('line\\n'.repeat(3000));` }]], prompt_tokens: 500 };
    }
    if (step === 2) {
      // First error (failureRepairs -> 1, maxFailureRepairs = 1).
      return { calls: [['read_page', { id: 'nonexistent', page: 1 }]], prompt_tokens: 600 };
    }
    if (step === 3) {
      // Succeed with a NON-eval tool (`read_page`) -> must reset failureRepairs back to 0!
      return { calls: [['read_page', { id: 'amber', page: 1 }]], prompt_tokens: 700 };
    }
    if (step === 4) {
      // Second error after successful non-eval call -> failureRepairs becomes 1 (<= maxFailureRepairs=1), NOT 2!
      return { calls: [['read_page', { id: 'still_missing', page: 1 }]], prompt_tokens: 800 };
    }
    return { calls: [['return_result', { status: 'success', value: 'recovered' }]], prompt_tokens: 900 };
  };

  const failure = await new NativeToolAgent(driver, { contextTokens: 16_384, maxFailureRepairs: 1, maxTurns: 10 }).run(session);
  assert.equal(failure, undefined, `expected recovery without hitting repair limit, got: ${failure}`);
  assert.equal(session.lam.return, 'recovered');
});

test('GitWorktreeEnvironment.listFiles includes symlinked regular files and resolveWorkspacePath honors allowExternalSymlinks for read-only fixtures only', async () => {
  const { GitWorktreeEnvironment, assertWritablePath, resolveWorkspacePath } = await import('../dist/environments/index.js');
  const { DEFAULT_SECURITY_POLICY } = await import('../dist/environments/types.js');

  const extDir = mkdtempSync(join(tmpdir(), 'natlang-ext-corpus-'));
  const srcDir = mkdtempSync(join(tmpdir(), 'natlang-ws-src-'));
  try {
    const extFile = join(extDir, 'shared.txt');
    writeFileSync(extFile, 'external-corpus-data\n', 'utf8');
    writeFileSync(join(srcDir, 'local.txt'), 'local-data\n', 'utf8');
    symlinkSync(extFile, join(srcDir, 'linked.txt'));

    // Direct security.ts checks: default rejects external symlink, allowExternalSymlinks permits read-only, writes always reject.
    assert.throws(() => resolveWorkspacePath(srcDir, 'linked.txt'), /escapes workspace root/);
    const allowed = resolveWorkspacePath(srcDir, 'linked.txt', { allowExternalSymlinks: true });
    assert.equal(allowed.rel, 'linked.txt');
    assert.throws(() => assertWritablePath(srcDir, 'linked.txt', DEFAULT_SECURITY_POLICY), /escapes workspace root/);

    const env = await GitWorktreeEnvironment.create({ sourceDir: srcDir });
    try {
      const files = await env.listFiles();
      assert.ok(files.includes('local.txt'));
      assert.ok(files.includes('linked.txt'), `expected listFiles() to include symlinked regular file, got: ${JSON.stringify(files)}`);
      assert.equal(await env.exists('linked.txt'), true);
      const readVal = await env.readFile('linked.txt');
      assert.equal(String(readVal), 'external-corpus-data\n');
      await assert.rejects(() => env.writeFile('linked.txt', 'hijack'), /escapes workspace root/);

      // An untrusted symlink created AFTER baseline must still be blocked on readFile.
      symlinkSync(extFile, join(env.workspaceRoot, 'agent-link.txt'));
      await assert.rejects(() => env.readFile('agent-link.txt'), /escapes workspace root/);
    } finally {
      await env.dispose();
    }
  } finally {
    rmSync(extDir, { recursive: true, force: true });
    rmSync(srcDir, { recursive: true, force: true });
  }
});

test('ProjectKbStore.compact and mergeFrom invalidate stale embeddings on text updates and compact supports rollback()', async () => {
  const { openProjectKb } = await import('../dist/memory/project-kb.js');
  const root = mkdtempSync(join(tmpdir(), 'natlang-kb-hygiene-'));
  try {
    const kb = openProjectKb(root);
    const first = kb.curate({
      action: 'ADD_NEW',
      scope: 'domain:test',
      kind: 'success',
      text: 'Always inspect sqlite schema before writing read-only queries.',
      taskIds: ['t1'],
      embedding: [1, 0, 0],
      embeddingModel: 'embed-v1',
    });
    assert.ok(first.recordId);

    // mergeFrom updating text with a newer longer entry without an embedding MUST strip stale embedding fields.
    const mergeRes = kb.mergeFrom([
      {
        recordId: first.recordId,
        scope: 'domain:test',
        kind: 'success',
        text: 'Always inspect sqlite schema and sample rows before writing read-only queries.',
        taskIds: ['t2'],
        sourceGroups: [],
        weight: 1,
        uses: 1,
        observedLift: 0.5,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2099-01-01T00:00:00.000Z',
      },
    ]);
    assert.equal(mergeRes.updated, 1);
    const afterMerge = kb.entries().find((e) => e.recordId === first.recordId);
    assert.equal(afterMerge.embedding, undefined, 'stale embedding must be stripped when mergeFrom updates text');
    assert.equal(afterMerge.embeddingTextSha256, undefined);

    // mergeFrom adding a new entry with embeddingModel must preserve embeddingModel + embeddingTextSha256.
    kb.mergeFrom([
      {
        recordId: 'kb_with_model',
        scope: 'domain:test',
        kind: 'repair',
        text: 'Unique distinct lesson about docker pythonpath preservation.',
        taskIds: ['t3'],
        sourceGroups: [],
        weight: 1,
        uses: 2,
        observedLift: -0.5,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        embedding: [0, 1, 0],
        embeddingModel: 'embed-v2',
      },
    ]);
    const addedEntry = kb.entries().find((e) => e.recordId === 'kb_with_model');
    assert.equal(addedEntry.embeddingModel, 'embed-v2');
    assert.ok(typeof addedEntry.embeddingTextSha256 === 'string' && addedEntry.embeddingTextSha256.length > 0);

    // compact() pruning negative-lift entries must push history so rollback() restores them.
    const beforeCompactCount = kb.entries().length;
    const comp = kb.compact({ pruneNegativeLift: true, minUsesToPrune: 2, maxLiftToPrune: -0.05 });
    assert.equal(comp.prunedNegative, 1);
    assert.equal(kb.entries().length, beforeCompactCount - 1);

    const rb = kb.rollback();
    assert.equal(rb.rolledBack, true);
    assert.equal(kb.entries().length, beforeCompactCount, 'rollback() must restore entries removed by compact()');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('checkLessonGraduationHygiene catches module-qualified hallucinated helper calls and compiled-artifacts hardens VM sandbox', async () => {
  const { checkLessonGraduationHygiene } = await import('../dist/evolution/loop.js');
  const { instantiateCrispFastPathSource } = await import('../dist/runtime/compiled-artifacts.js');

  const exportsSet = new Set(['sqlHelper', 'quoteIdentifier']);
  assert.equal(checkLessonGraduationHygiene('Call sqlHelper.fakeMagicFn(sql) before running.', exportsSet).ok, false);
  assert.equal(checkLessonGraduationHygiene('Call sqlHelper.quoteIdentifier(name) safely.', exportsSet).ok, true);
  assert.equal(checkLessonGraduationHygiene('Use JSON.stringify(payload) and Math.max(a, b).', exportsSet).ok, true);

  // VM sandbox rejects dynamic codegen and prototype escape.
  const escapeAttempt = instantiateCrispFastPathSource(
    'escapeSite',
    'export function escapeSite(): unknown { return (exports as any).constructor; }\n',
  );
  if (escapeAttempt.ok) {
    assert.equal(escapeAttempt.fn(), undefined, 'null-prototype exports must have no constructor');
  }
});
