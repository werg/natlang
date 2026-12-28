import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

import {
  checkCommandPolicy,
  extractAbsolutePaths,
  resolveWorkspacePath,
} from '../dist/environments/security.js';
import { DEFAULT_SECURITY_POLICY } from '../dist/environments/types.js';
import { GitWorktreeEnvironment } from '../dist/environments/git-worktree.js';
import {
  AUDIT_SPEC_CONTRACT_NL_SOURCE,
  collectCandidateArtifacts,
  evaluateCandidateActionSignals,
  normalizeWorkspaceRelPath,
  runPairwiseCandidateJudge,
} from '../dist/evolution/spec-critic.js';
import {
  createNatlangDomainExecutor,
  loadMountedDomainProcedures,
  validateDomainTypeScriptSource,
} from '../dist/evolution/agent-runner.js';
import {
  consolidateDomainWorkspace,
  runLivingEvolutionStep,
} from '../dist/evolution/loop.js';
import { evolveCommand } from '../dist/cli/evolve.js';
import { checkProject, nodeProjectFiles } from '../dist/compiler/node-project.js';
import { checkDomainAndPackages } from '../dist/compiler/project.js';
import { openProjectKb } from '../dist/memory/project-kb.js';
import { discoverDomainPackages, mountDomainPackages } from '../dist/package/domain-packages.js';
import { createNatlangRuntime } from '../dist/platform/node.js';
import { moduleInstance } from '../dist/runtime/modules.js';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..');

function initGitFixture(dir, files) {
  mkdirSync(dir, { recursive: true });
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(dir, rel);
    mkdirSync(join(abs, '..'), { recursive: true });
    writeFileSync(abs, content, 'utf8');
  }
  const gitEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  };
  execFileSync('git', ['init', '-q'], { cwd: dir, env: gitEnv });
  execFileSync('git', ['add', '.'], { cwd: dir, env: gitEnv });
  execFileSync('git', ['commit', '-q', '-m', 'init'], { cwd: dir, env: gitEnv });
}

function makeEmptyDomain(root) {
  mkdirSync(join(root, 'kernel'), { recursive: true });
  mkdirSync(join(root, 'packages'), { recursive: true });
  writeFileSync(
    join(root, 'natlang.json'),
    JSON.stringify({ schema: 'natlang.package/v2', name: 'test-domain', version: '0.1.0', include: [] }, null, 2),
    'utf8',
  );
  return mountDomainPackages(root, [], { domain: 'test-domain' });
}

async function runEvolveJson(argv) {
  const logs = [];
  const origWrite = process.stdout.write.bind(process.stdout);
  process.stdout.write = (chunk, ...rest) => {
    const str = typeof chunk === 'string' ? chunk : Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
    if (str.trimStart().startsWith('{')) {
      logs.push(str);
      return true;
    }
    return origWrite(chunk, ...rest);
  };
  try {
    const rc = await evolveCommand(argv);
    const jsonChunk = [...logs].reverse().find((c) => c.trimStart().startsWith('{')) ?? logs.join('');
    return { rc, json: JSON.parse(jsonChunk) };
  } finally {
    process.stdout.write = origWrite;
  }
}

test('1. checkCommandPolicy allows sed/awk slash expressions while still blocking real root/host traversal, and /tmp escape teaches workspace-relative paths', () => {
  const opts = {
    containerIsolated: false,
    workspaceRoot: '/home/werg/work/ws-1',
    protectedHostPaths: ['/home/werg/heldout', '/etc'],
  };

  // False-positive sed/awk/python/delimiter/URL commands MUST be allowed:
  for (const cmd of [
    "sed 's/^ Instance: //' context.txt",
    'sed -E "s/foo //g" data.txt | head -n 10',
    "sed -e 's/ //g' -e 's/^bar//' input.txt",
    "awk '/^Date:/ { print $1 }' context.txt",
    "awk -F / '{ print $2 }' paths.txt",
    'cut -d / -f1 paths.txt',
    "python3 -c 'print(10 // 3)'",
    'echo "https://example.com/a/b"',
  ]) {
    assert.equal(
      checkCommandPolicy(cmd, 'workspace_write', DEFAULT_SECURITY_POLICY, opts),
      null,
      `Expected command to be allowed: ${cmd} (extracted: ${JSON.stringify(extractAbsolutePaths(cmd))})`,
    );
  }

  // Real filesystem traversal & host paths MUST still be blocked:
  for (const cmd of [
    'ls /',
    'find / -maxdepth 1',
    'rm -rf /',
    'cat /etc/passwd',
    'cat /verifier/test_outputs.py',
    "sed 's/a/b/' /home/werg/heldout/secret.json",
    'awk \'{ getline x < "/home/werg/heldout/secret.json"; print x }\' context.txt',
    "sed 'r /home/werg/heldout/secret.json' context.txt",
  ]) {
    const blocked = checkCommandPolicy(cmd, 'workspace_write', DEFAULT_SECURITY_POLICY, opts);
    assert.ok(blocked, `Expected command to be blocked: ${cmd}`);
  }

  // `/tmp/...` escape error message teaches `.scratch/` and `await read("context.txt")` in one sentence:
  const ws = mkdtempSync(join(tmpdir(), 'natlang-ws-escape-'));
  try {
    assert.throws(
      () => resolveWorkspacePath(ws, '/tmp/scratch.txt'),
      /escapes workspace root\..*\.scratch\/.*await read\("context\.txt"\)/,
    );
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

test('2. bash out_1 hint + zero-LLM post-write crisp verification hooks (SQL, Legal/Evidence JSON, Code) fed to spec-critic', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-wsa-autocheck-'));
  const repoDir = join(workDir, 'repo');
  const domainDir = join(workDir, 'domain');
  initGitFixture(repoDir, {
    'big.txt': 'line\n'.repeat(2500),
    'hypotheses.json': JSON.stringify([{ clause_id: 'c1', text: 'Clause 1' }, { clause_id: 'c2', text: 'Clause 2' }]),
    'spans.json': JSON.stringify([{ span_id: 0, text: 'Span 0' }, { span_id: 1, text: 'Span 1' }]),
    'claims.json': JSON.stringify([{ claim_id: 10, claim: 'Claim 10' }]),
    'corpus_subset.json': JSON.stringify([{ doc_id: 100, title: 'Doc', abstract: ['Sent 0', 'Sent 1'] }]),
  });
  execFileSync('sqlite3', [
    join(repoDir, 'metrics.sqlite'),
    'CREATE TABLE stats (id INTEGER, hits INTEGER, total INTEGER); INSERT INTO stats VALUES (1, 3, 4), (2, 1, 2);',
  ]);
  const bundle = makeEmptyDomain(domainDir);
  const env = await GitWorktreeEnvironment.create({ id: 'autocheck', sourceDir: repoDir });

  try {
    let step = 0;
    const toolResults = [];
    let criticPromptSeen = '';
    const executor = createNatlangDomainExecutor({
      modelId: 'mock-autocheck',
      specCritic: true,
      specCriticMaxRepairs: 0,
      driver: async (req) => {
        const allText = JSON.stringify(req.messages ?? []);
        if (allText.includes('independent adversarial specification critic')) {
          criticPromptSeen = allText;
          return {
            calls: [['return_result', { status: 'success', value: { passed: true, violations: [], summary: 'ok' } }]],
            prompt_tokens: 10,
            completion_tokens: 10,
          };
        }
        const lastMsg = req.messages?.[req.messages.length - 1];
        if (lastMsg?.role === 'tool') toolResults.push(String(lastMsg.content ?? ''));
        step += 1;
        if (step === 1) return { calls: [['read_file', { path: 'big.txt' }]], prompt_tokens: 10, completion_tokens: 10 };
        if (step === 2) return { calls: [['bash', { command: 'cat out_1' }]], prompt_tokens: 10, completion_tokens: 10 };
        if (step === 3) {
          return {
            calls: [['write_file', { path: 'answer.sql', content: 'SELECT id, hits / total AS rate FROM stats ORDER BY id;\n' }]],
            prompt_tokens: 10,
            completion_tokens: 10,
          };
        }
        if (step === 4) {
          return {
            calls: [['write_file', { path: 'audit.json', content: JSON.stringify({ c1: { label: 'entailed', evidence_spans: [99] } }) }]],
            prompt_tokens: 10,
            completion_tokens: 10,
          };
        }
        if (step === 5) {
          return {
            calls: [['write_file', { path: 'verdicts.json', content: JSON.stringify([{ claim_id: 10, label: 'SUPPORT', evidence: [{ doc_id: 100, sentences: [5] }] }]) }]],
            prompt_tokens: 10,
            completion_tokens: 10,
          };
        }
        if (step === 6) {
          return {
            calls: [['write_file', { path: 'broken.py', content: 'def f(:\n    pass\n' }]],
            prompt_tokens: 10,
            completion_tokens: 10,
          };
        }
        if (step === 7) {
          return {
            calls: [['write_file', { path: 'ok.js', content: 'export const x = 1 + 2;\n' }]],
            prompt_tokens: 10,
            completion_tokens: 10,
          };
        }
        return { calls: [['return_result', { status: 'success', value: 'done' }]], prompt_tokens: 10, completion_tokens: 10 };
      },
    });

    const res = await executor({
      task: { id: 't-autocheck', domain: 'data-analytics', prompt: 'Check hooks', sourceDir: repoDir },
      env,
      bundle,
      attemptIndex: 0,
      domainRoot: domainDir,
    });

    const joinedTools = toolResults.join('\n');
    // 1. bash `cat out_1` hint (note tool result is JSON-serialized so quotes inside stderr are escaped)
    assert.match(joinedTools, /\\?"out_1\\?" is an in-memory eval handle, not a file on disk/);
    assert.match(joinedTools, /env\.searchOutput\(\\?"out_1\\?"/);
    // 2. SQL trap + read-only dry-run summary
    assert.match(joinedTools, /\[auto-check\] SQL traps \(answer\.sql\):.*possible_integer_division/);
    assert.match(joinedTools, /\[auto-check\] SQLite dry-run OK \(metrics\.sqlite\): 2 row\(s\), 2 col\(s\)/);
    // 3. Legal/Evidence JSON validation errors (missing c2, out-of-bounds span 99, out-of-bounds sentence 5)
    assert.match(joinedTools, /\[auto-check\] ERROR \(audit\.json\):.*out-of-bounds\/invalid span_id 99/);
    assert.match(joinedTools, /\[auto-check\] ERROR \(audit\.json\):.*Missing verdict for clause \\"c2\\"/);
    assert.match(joinedTools, /\[auto-check\] ERROR \(verdicts\.json\):.*out-of-bounds sentence 5/);
    // 4. Python syntax error + JS syntax OK
    assert.match(joinedTools, /\[auto-check\] ERROR \(python syntax in broken\.py\)/);
    assert.match(joinedTools, /\[auto-check\] OK \(ok\.js\): passed node --check/);
    // 5. Auto-check diagnostics stored on attempt output & fed to spec-critic!
    assert.ok(res.autoChecks && res.autoChecks['answer.sql'] && res.autoChecks['broken.py']);
    assert.ok(criticPromptSeen.includes('Post-Write Auto-Check Diagnostics'), 'spec-critic must inspect post-write auto-check diagnostics');
    assert.ok(criticPromptSeen.includes('possible_integer_division'));
    assert.ok(criticPromptSeen.includes('python syntax in broken.py'));
  } finally {
    await env.dispose();
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('3. Loop breaker resists pipes /tmp redirects, compact_history injects workspace-state anchor, and loadAndBatchContext handles pipe + line formats', async () => {
  // 3a. `--max-turns` rejects invalid value in CLI
  await assert.rejects(
    () => evolveCommand(['run', '--tasks', 'nonexistent.json', '--max-turns', '0']),
    /--max-turns must be a positive integer/,
  );

  // 3b. Loop breaker catches repeated piped/tmp commands & compact_history injects 1-line workspace anchor
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-wsa-loop-'));
  const repoDir = join(workDir, 'repo');
  const domainDir = join(workDir, 'domain');
  initGitFixture(repoDir, {
    'context.txt': 'Date: 2026-01-01 || User: u1 || Instance: alpha\nDate: 2026-01-02 || User: u2 || Instance: beta\n',
    'answer.txt': 'TODO\n',
  });
  const bundle = makeEmptyDomain(domainDir);
  const env = await GitWorktreeEnvironment.create({ id: 'loop-anchor', sourceDir: repoDir });

  try {
    let turn = 0;
    let sawLoopError = false;
    let sawCompactionAnchor = false;
    const executor = createNatlangDomainExecutor({
      modelId: 'mock-loop',
      maxTurns: 12,
      driver: async (req) => {
        const serialized = JSON.stringify(req.messages ?? []);
        if (serialized.includes('Loop detected:')) sawLoopError = true;
        if (serialized.includes('[Workspace state:')) sawCompactionAnchor = true;
        turn += 1;
        // 3 identical piped/tmp commands must trip the loop breaker instead of resetting repeatState!
        if (turn === 1) return { calls: [['bash', { command: 'grep "Instance" context.txt | head -n 1 > /tmp/ws_a_loop_probe.txt' }]], prompt_tokens: 10, completion_tokens: 10 };
        if (turn === 2) return { calls: [['bash', { command: 'grep "Instance" context.txt | head -n 1 > /tmp/ws_a_loop_probe.txt' }]], prompt_tokens: 10, completion_tokens: 10 };
        if (turn === 3) return { calls: [['bash', { command: 'grep "Instance" context.txt | head -n 1 > /tmp/ws_a_loop_probe.txt' }]], prompt_tokens: 10, completion_tokens: 10 };
        if (turn === 4) {
          return { calls: [['compact_history', { note: 'Read context.txt, ready to write answer.' }]], prompt_tokens: 10, completion_tokens: 10 };
        }
        if (turn === 5) {
          // Verify compaction anchor explicitly flagged answer.txt as TODO/untouched before we write it
          const hasTodo = serialized.includes('answer.txt(TODO/untouched)');
          return {
            calls: [['write_file', { path: 'answer.txt', content: hasTodo ? 'ANCHOR_SEEN\n' : 'NO_ANCHOR\n' }]],
            prompt_tokens: 10,
            completion_tokens: 10,
          };
        }
        return { calls: [['return_result', { status: 'success', value: 'done' }]], prompt_tokens: 10, completion_tokens: 10 };
      },
    });

    await executor({
      task: { id: 't-loop', domain: 'knowledge-operations', prompt: 'Summarize context.txt into answer.txt', sourceDir: repoDir },
      env,
      bundle,
      attemptIndex: 0,
      domainRoot: domainDir,
    });
    assert.equal(sawLoopError, true, 'repeated piped /tmp redirect must trigger loop breaker');
    assert.equal(sawCompactionAnchor, true, 'compact_history must inject 1-line [Workspace state: ...] anchor');
    assert.equal(readFileSync(join(env.workspaceRoot, 'answer.txt'), 'utf8').trim(), 'ANCHOR_SEEN');
  } finally {
    await env.dispose();
    rmSync(workDir, { recursive: true, force: true });
  }

  // 3c. `loadAndBatchContext` in `domains/knowledge-operations/packages/long-context-aggregation`
  const koRoot = join(REPO_ROOT, 'domains', 'knowledge-operations');
  const koBundle = mountDomainPackages(koRoot, ['long-context-aggregation'], { domain: 'knowledge-operations' });
  const koLoaded = loadMountedDomainProcedures(koRoot, koBundle);
  assert.deepEqual(koLoaded.warnings, []);
  const lcaSkill = readFileSync(join(koRoot, 'packages', 'long-context-aggregation', 'SKILL.md'), 'utf8');
  assert.ok(lcaSkill.includes('chunkRecords.loadAndBatchContext'));
  assert.ok(lcaSkill.length <= 4500, `SKILL.md exceeded 4500 chars: ${lcaSkill.length}`);

  const rt = createNatlangRuntime({ model: { driver: async () => ({ text: 'ok' }), id: 'mock' }, programRoot: koRoot, calls: false });
  try {
    const chunkMod = await rt.run(() => moduleInstance(rt.platform, koLoaded.codebase.chunkRecords, koLoaded.codebase));
    const pipeSample = [
      'Preamble header line',
      'Date: 2026-01-01 || User: u1 || Instance: First item',
      'Date: 2026-01-02 || User: u2 || Instance: Second item',
      'Date: 2026-01-03 || User: u3 || Instance: Third item',
    ].join('\n');
    const plainSample = ['Apple pie recipe', 'Banana bread recipe', 'Cherry tart recipe'].join('\n');

    const resPipe = await chunkMod.loadAndBatchContext('context.txt', {
      read: async () => pipeSample,
      maxBatches: 2,
    });
    assert.equal(resPipe.format, 'pipe');
    assert.equal(resPipe.totalRecords, 3);
    assert.equal(resPipe.records[0].text, 'First item');
    assert.equal(resPipe.records[0].fields.User, 'u1');
    assert.ok(resPipe.batches.length >= 1);

    const resPlain = await chunkMod.loadAndBatchContext(plainSample, { maxBatches: 2 });
    assert.equal(resPlain.format, 'lines');
    assert.equal(resPlain.totalRecords, 3);
    assert.equal(resPlain.records[1].text, 'Banana bread recipe');

    await assert.rejects(
      () => chunkMod.loadAndBatchContext('context.txt'),
      /chunkRecords\.loadAndBatchContext\("context\.txt", \{ read \}\)/,
    );
  } finally {
    rt.close();
  }
});

test('4. Spec-critic snapshot/restore guard, Docker /app/ normalization, HEAD starter for solution.py, real bestOfN=2 on coding/SQL, and randomized pairwise judge mapping', async () => {
  // 4a. Docker path normalization + HEAD starter for modified tracked answer files (`solution.py`)
  assert.equal(normalizeWorkspaceRelPath('/app/solution.py'), 'solution.py');
  assert.equal(normalizeWorkspaceRelPath('/workspace/src/eigen.py'), 'src/eigen.py');
  assert.ok(AUDIT_SPEC_CONTRACT_NL_SOURCE.includes('snake_case'));
  assert.ok(AUDIT_SPEC_CONTRACT_NL_SOURCE.includes('list[tuple]'));
  assert.ok(AUDIT_SPEC_CONTRACT_NL_SOURCE.includes('CAST(... AS REAL)'));

  const artDir = mkdtempSync(join(tmpdir(), 'natlang-wsa-sc-art-'));
  try {
    initGitFixture(artDir, {
      'solution.py': 'from typing import List, Tuple\n\ndef solve(xs: List[int]) -> List[Tuple[int, int]]:\n    raise NotImplementedError\n',
    });
    writeFileSync(join(artDir, 'solution.py'), 'def solve(xs):\n    return [[x, x] for x in xs]\n', 'utf8');
    const collected = await collectCandidateArtifacts({
      taskPrompt: 'Implement solve in /app/solution.py',
      workspaceRoot: artDir,
      editedFiles: ['/app/solution.py'],
      autoChecks: { '/app/solution.py': '[auto-check] OK (solution.py): passed python3 py_compile.' },
    });
    assert.ok(collected.starterContext.includes('Original File (HEAD): solution.py'), 'starterContext must include HEAD starter for modified solution.py');
    assert.ok(collected.starterContext.includes('List[Tuple[int, int]]'));
    assert.ok(collected.candidateArtifacts.includes('Candidate File: solution.py'));
    assert.ok(collected.candidateArtifacts.includes('Post-Write Auto-Check Diagnostics'));
  } finally {
    rmSync(artDir, { recursive: true, force: true });
  }

  // 4b. Spec-critic repair snapshot/restore guard restores workspace when repair worsens critic violations or throws
  const snapWork = mkdtempSync(join(tmpdir(), 'natlang-wsa-snap-'));
  const snapRepo = join(snapWork, 'repo');
  const snapDom = join(snapWork, 'domain');
  initGitFixture(snapRepo, { 'solution.py': 'def f():\n    return 0\n' });
  const snapBundle = makeEmptyDomain(snapDom);
  const snapEnv = await GitWorktreeEnvironment.create({ id: 'snap-guard', sourceDir: snapRepo });
  try {
    let solveStage = 0;
    let criticStage = 0;
    const executor = createNatlangDomainExecutor({
      modelId: 'mock-snap',
      specCritic: true,
      specCriticMaxRepairs: 1,
      driver: async (req) => {
        const txt = JSON.stringify(req.messages ?? []);
        if (txt.includes('independent adversarial specification critic')) {
          criticStage += 1;
          if (criticStage === 1) {
            return {
              calls: [['return_result', { status: 'success', value: { passed: false, violations: [{ kind: 'api_contract', detail: 'Minor issue', fixHint: 'Polish' }], summary: '1 violation' } }]],
              prompt_tokens: 10,
              completion_tokens: 10,
            };
          }
          // Post-repair critic finds 2 violations (WORSE than 1) -> must trigger rollback!
          return {
            calls: [['return_result', {
              status: 'success',
              value: {
                passed: false,
                violations: [
                  { kind: 'api_contract', detail: 'Broke signature', fixHint: 'Revert' },
                  { kind: 'verification_evidence', detail: 'Syntax broken', fixHint: 'Revert' },
                ],
                summary: '2 violations',
              },
            }]],
            prompt_tokens: 10,
            completion_tokens: 10,
          };
        }
        solveStage += 1;
        if (solveStage === 1) {
          return {
            calls: [['write_file', { path: 'solution.py', content: 'def f():\n    return 42\n' }]],
            prompt_tokens: 10,
            completion_tokens: 10,
          };
        }
        if (solveStage === 2) {
          return { calls: [['return_result', { status: 'success', value: 'pre-repair good' }]], prompt_tokens: 10, completion_tokens: 10 };
        }
        if (solveStage === 3) {
          // Bad repair overwrites working code with broken syntax!
          return {
            calls: [['write_file', { path: 'solution.py', content: 'def broken(:\n    return -1\n' }]],
            prompt_tokens: 10,
            completion_tokens: 10,
          };
        }
        return { calls: [['return_result', { status: 'success', value: 'bad repair' }]], prompt_tokens: 10, completion_tokens: 10 };
      },
    });
    const res = await executor({
      task: { id: 't-snap', domain: 'software-engineering', prompt: 'Return 42 in solution.py', sourceDir: snapRepo },
      env: snapEnv,
      bundle: snapBundle,
      attemptIndex: 0,
      domainRoot: snapDom,
    });
    assert.equal(readFileSync(join(snapEnv.workspaceRoot, 'solution.py'), 'utf8'), 'def f():\n    return 42\n', 'workspace must restore pre-repair snapshot');
    assert.equal(res.output?.summary, 'pre-repair good', 'output summary must restore pre-repair value');
    assert.ok(res.actions?.some((a) => a.tool === 'specCritic.rollback'), 'must record specCritic.rollback action');
  } finally {
    await snapEnv.dispose();
    rmSync(snapWork, { recursive: true, force: true });
  }

  // 4c. `ranRealTestSuite` distinguishes pytest from python3 -c one-liners; coding/SQL tasks do NOT skip Candidate 2 without a passing real test suite
  const sigOneLiner = evaluateCandidateActionSignals([
    { tool: 'env.exec', args: { command: 'python3 -c "print(1+1)"', exitCode: 0 }, ok: true },
  ]);
  assert.equal(sigOneLiner.ranRealTestSuite, false);
  assert.equal(sigOneLiner.passedRealTestSuite, false);

  const sigRealSuite = evaluateCandidateActionSignals([
    { tool: 'env.exec', args: { command: 'pytest -q', exitCode: 0 }, ok: true },
  ]);
  assert.equal(sigRealSuite.ranRealTestSuite, true);
  assert.equal(sigRealSuite.passedRealTestSuite, true);

  const bonWork = mkdtempSync(join(tmpdir(), 'natlang-wsa-bon-'));
  const bonRepo = join(bonWork, 'repo');
  const bonDom = join(bonWork, 'domain');
  initGitFixture(bonRepo, { 'solution.py': 'def f():\n    return 0\n' });
  makeEmptyDomain(bonDom);
  try {
    let cand2Ran = 0;
    await runLivingEvolutionStep({
      domainRoot: bonDom,
      task: {
        id: 't-bon-coding',
        domain: 'software-engineering',
        split: 'held_eval',
        prompt: 'Implement f() in solution.py',
        sourceDir: bonRepo,
        verifierFn: async () => ({ passed: true, score: 1, summary: 'ok' }),
      },
      bestOfN: 2,
      maxSeconds: 120,
      executor: async () => ({
        output: { summary: 'cand1' },
        specCriticRan: true,
        specCriticViolations: [],
        // Only ran ad-hoc one-liner, NOT a real project test suite -> Candidate 2 MUST still run!
        actions: [{ tool: 'env.exec', args: { command: 'python3 -c "print(42)"', exitCode: 0 }, ok: true }],
        tokens: 50,
        turns: 2,
      }),
      diverseExecutor: async () => {
        cand2Ran += 1;
        return { output: { summary: 'cand2' }, specCriticRan: true, specCriticViolations: [], actions: [], tokens: 50, turns: 2 };
      },
    });
    assert.equal(cand2Ran, 1, 'Coding/SQL task must NOT skip Candidate 2 without a passing real project test suite');
  } finally {
    rmSync(bonWork, { recursive: true, force: true });
  }

  // 4d. `runPairwiseCandidateJudge` accurately maps winner back when A/B order is swapped
  const pickMarkerDriver = async (req) => {
    const lastContent = String(req.messages?.[req.messages.length - 1]?.content ?? '');
    const idxBest = lastContent.indexOf('UNIQUE_WINNER_MARKER');
    const idxB = lastContent.indexOf('candidateB:');
    const presentedWinner = idxBest >= 0 && idxB >= 0 && idxBest < idxB ? 'A' : 'B';
    return {
      calls: [['return_result', { status: 'success', value: { winner: presentedWinner, rationale: 'Picked marker.' } }]],
      prompt_tokens: 10,
      completion_tokens: 10,
    };
  };
  const normal = await runPairwiseCandidateJudge({
    driver: pickMarkerDriver,
    taskSpec: 'Pick best',
    starterContext: '',
    candidateA: 'PLAIN_CANDIDATE',
    candidateB: 'UNIQUE_WINNER_MARKER',
    swapOrder: false,
  });
  assert.equal(normal.swapped, false);
  assert.equal(normal.winner, 'B');

  const swapped = await runPairwiseCandidateJudge({
    driver: pickMarkerDriver,
    taskSpec: 'Pick best',
    starterContext: '',
    candidateA: 'PLAIN_CANDIDATE',
    candidateB: 'UNIQUE_WINNER_MARKER',
    swapOrder: true,
  });
  assert.equal(swapped.swapped, true);
  assert.equal(swapped.winner, 'B', 'Swapped presentation must map presented A back to original B');
});

test('5. Hygiene holes closed: orphan dirs, empty stubs, single-puzzle solvers, KB graduation thresholds, and neural embeddings + maxUnusedPerScope', async () => {
  // 5a. Orphan package directory & empty stub package checks
  const structDir = mkdtempSync(join(tmpdir(), 'natlang-wsa-struct-'));
  try {
    mkdirSync(join(structDir, 'packages', 'orphan-pkg'), { recursive: true });
    writeFileSync(
      join(structDir, 'natlang.json'),
      JSON.stringify({ schema: 'natlang.package/v2', name: 'demo', version: '0.1.0', domainPackage: { domain: 'demo' } }),
    );
    writeFileSync(join(structDir, 'packages', 'orphan-pkg', 'notes.md'), 'orphan');
    const orphanRes = checkDomainAndPackages(structDir, {
      files: nodeProjectFiles,
      write: false,
      checkRoot: (dir) => checkProject(dir, { write: false, validateDomainPackages: false }),
    });
    assert.equal(orphanRes.ok, false, 'orphan package dir missing natlang.json must fail checkDomainAndPackages');
    assert.ok(orphanRes.diagnostics.some((d) => d.severity === 'error' && d.message.includes('Orphan package directory')));

    // Empty stub package produces warning in checkDomainAndPackages AND hard rejection in evolve promote
    rmSync(join(structDir, 'packages', 'orphan-pkg'), { recursive: true, force: true });
    const srcDom = join(structDir, 'src');
    const dstDom = join(structDir, 'dst');
    for (const root of [srcDom, dstDom]) {
      mkdirSync(join(root, 'packages'), { recursive: true });
      writeFileSync(
        join(root, 'natlang.json'),
        JSON.stringify({ schema: 'natlang.package/v2', name: 'demo', version: '0.1.0', domainPackage: { domain: 'demo' } }),
      );
    }
    mkdirSync(join(srcDom, 'packages', 'empty-stub'), { recursive: true });
    writeFileSync(
      join(srcDom, 'packages', 'empty-stub', 'natlang.json'),
      JSON.stringify({
        schema: 'natlang.package/v2',
        name: 'demo-empty-stub',
        version: '0.1.0',
        include: ['SKILL.md'],
        domainPackage: { domain: 'demo', provides: ['stub'], matches: { tags: ['stub'] }, skill: 'SKILL.md' },
      }),
    );
    writeFileSync(join(srcDom, 'packages', 'empty-stub', 'SKILL.md'), '# empty-stub\nShort stub.\n');
    const stubCheck = checkDomainAndPackages(srcDom, {
      files: nodeProjectFiles,
      write: false,
      checkRoot: (dir) => checkProject(dir, { write: false, validateDomainPackages: false }),
    });
    assert.ok(stubCheck.diagnostics.some((d) => d.severity === 'warning' && d.message.includes('Empty stub package')));

    const promoStub = await runEvolveJson(['promote', srcDom, '--into', dstDom, '--json']);
    assert.equal(promoStub.rc, 0);
    assert.match(String(promoStub.json.codeRejectedReason ?? ''), /empty stub package/i);
    assert.equal(existsSync(join(dstDom, 'packages', 'empty-stub')), false);
  } finally {
    rmSync(structDir, { recursive: true, force: true });
  }

  // 5b. Task-overfit single-puzzle TS solvers rejected unless proven across >=2 distinct sourceGroups
  const puzzleSrc = 'export function findSmallestMissingPositive(nums: number[]): number { let i = 1; while (nums.includes(i)) i++; return i; }\n';
  assert.equal(validateDomainTypeScriptSource('packages/demo/findSmallest.ts', puzzleSrc).ok, false);
  assert.equal(
    validateDomainTypeScriptSource('packages/demo/math.ts', 'export function cycPatternCheck(a: string, b: string): boolean { return (a + a).includes(b); }\n').ok,
    false,
  );
  assert.equal(
    validateDomainTypeScriptSource('packages/demo/ops.ts', 'export function minOperationsToZero(n: number): number { return n; }\n').ok,
    false,
  );
  assert.equal(
    validateDomainTypeScriptSource('packages/demo/findSmallest.ts', puzzleSrc, { provenSourceGroups: ['grp-a', 'grp-b'] }).ok,
    true,
    'helper proven across >=2 distinct sourceGroups is allowed',
  );

  // 5c. Raised KB graduation thresholds (uses>=4, distinctTasks>=3, distinctSourceGroups>=2) + promote provenance gate
  const kbWork = mkdtempSync(join(tmpdir(), 'natlang-wsa-kb-'));
  try {
    const dom = join(kbWork, 'dom');
    makeEmptyDomain(dom);
    const kb = openProjectKb(dom);
    const lowUses = kb.curate({
      action: 'ADD_NEW',
      scope: 'domain:test-domain',
      kind: 'repair',
      text: 'Verify exact numeric rounding precision before writing summary tables.',
      taskIds: ['t1', 't2'],
      sourceGroups: ['g1', 'g2'],
    });
    kb.recordOutcomesBatch([{ recordId: lowUses.recordId, lift: 0.5 }, { recordId: lowUses.recordId, lift: 0.5 }]);

    const singleGroup = kb.curate({
      action: 'ADD_NEW',
      scope: 'domain:test-domain',
      kind: 'repair',
      text: 'Always verify UTF-8 newline normalization before diffing artifacts.',
      taskIds: ['t1', 't2', 't3'],
      sourceGroups: ['g1'],
    });
    kb.recordOutcomesBatch([
      { recordId: singleGroup.recordId, lift: 0.5 },
      { recordId: singleGroup.recordId, lift: 0.5 },
      { recordId: singleGroup.recordId, lift: 0.5 },
      { recordId: singleGroup.recordId, lift: 0.5 },
    ]);

    const proven = kb.curate({
      action: 'ADD_NEW',
      scope: 'domain:test-domain',
      kind: 'repair',
      text: 'Inspect column headers and row counts before writing CSV summaries.',
      taskIds: ['t1', 't2', 't3'],
      sourceGroups: ['g1', 'g2'],
    });
    kb.recordOutcomesBatch([
      { recordId: proven.recordId, lift: 0.5 },
      { recordId: proven.recordId, lift: 0.5 },
      { recordId: proven.recordId, lift: 0.5 },
      { recordId: proven.recordId, lift: 0.5 },
    ]);

    const cons = consolidateDomainWorkspace(dom, { domain: 'test-domain' });
    assert.equal(cons.graduated.length, 1);
    const skillText = readFileSync(join(dom, 'SKILL.md'), 'utf8');
    assert.ok(skillText.includes(proven.recordId), 'proven entry (uses=4, tasks=3, groups=2) must graduate');
    assert.equal(skillText.includes(lowUses.recordId), false, 'uses=2 entry must NOT graduate under default threshold');
    assert.equal(skillText.includes(singleGroup.recordId), false, 'single-sourceGroup entry must NOT graduate');

    // `evolve promote` must refuse newly graduated SKILL.md bullet lacking uses>=4 / observedLift>=0.25
    const dstDom = join(kbWork, 'dst');
    makeEmptyDomain(dstDom);
    mkdirSync(join(dom, 'packages', 'good-pkg'), { recursive: true });
    mkdirSync(join(dstDom, 'packages', 'good-pkg'), { recursive: true });
    const pkgManifest = JSON.stringify({
      schema: 'natlang.package/v2',
      name: 'demo-good-pkg',
      version: '0.1.0',
      include: ['SKILL.md', 'helper.ts'],
      domainPackage: { domain: 'test-domain', provides: ['good'], matches: { tags: ['good'] }, skill: 'SKILL.md' },
    });
    for (const root of [dom, dstDom]) {
      writeFileSync(join(root, 'packages', 'good-pkg', 'natlang.json'), pkgManifest);
      writeFileSync(join(root, 'packages', 'good-pkg', 'helper.ts'), 'export function readFileCheck(p: string): string { return p.trim(); }\n');
      writeFileSync(join(root, 'packages', 'good-pkg', 'SKILL.md'), '# good-pkg\n\nReusable playbook guidance.\n');
    }
    writeFileSync(
      join(dom, 'packages', 'good-pkg', 'SKILL.md'),
      `# good-pkg\n\nReusable playbook guidance.\n\n## Graduated Experience\n\n<!-- kb:${lowUses.recordId} -->\n- **[domain:test-domain | lift=0.50]** Verify exact numeric rounding precision before writing summary tables.\n`,
    );
    const promoUnproven = await runEvolveJson(['promote', dom, '--into', dstDom, '--json']);
    assert.match(String(promoUnproven.json.codeRejectedReason ?? ''), /lacks required KB provenance/i);

    // `evolve promote` must succeed outside node_modules when a package helper imports `@natlang/node`,
    // and must grandfather pre-existing legacy `kb:*` bullets on the target domain while still admitting new proven bullets.
    const legacySkill = `# good-pkg\n\nReusable playbook guidance.\n\n## Graduated Experience\n\n<!-- kb:${lowUses.recordId} -->\n- **[domain:test-domain | lift=0.50]** Legacy pre-existing graduated bullet.\n`;
    writeFileSync(join(dstDom, 'packages', 'good-pkg', 'SKILL.md'), legacySkill);
    writeFileSync(
      join(dom, 'packages', 'good-pkg', 'SKILL.md'),
      `${legacySkill}\n<!-- kb:${proven.recordId} -->\n- **[domain:test-domain | lift=0.60]** Always validate schema invariants before writing summaries.\n`,
    );
    writeFileSync(
      join(dom, 'packages', 'good-pkg', 'helper.ts'),
      "import { compressOutput } from '@natlang/node';\nexport async function summarizeText(p: string): Promise<unknown> { return compressOutput(p.trim(), 'summary'); }\n",
    );
    const promoWithRuntimeAndLegacy = await runEvolveJson(['promote', dom, '--into', dstDom, '--json']);
    assert.equal(promoWithRuntimeAndLegacy.json.codeRejectedReason, undefined, `unexpected reject: ${promoWithRuntimeAndLegacy.json.codeRejectedReason}`);
    assert.ok(promoWithRuntimeAndLegacy.json.codePromoted.includes('packages/good-pkg/helper.ts'));
    assert.ok(promoWithRuntimeAndLegacy.json.codePromoted.includes('packages/good-pkg/SKILL.md'));

    // Cross-package dependency helpers declared in `natlang.json#dependencies` must be allowed in dependent `SKILL.md`
    for (const root of [dom, dstDom]) {
      mkdirSync(join(root, 'packages', 'dep-consumer'), { recursive: true });
      writeFileSync(
        join(root, 'packages', 'dep-consumer', 'natlang.json'),
        JSON.stringify({
          schema: 'natlang.package/v2',
          name: 'demo-dep-consumer',
          version: '0.1.0',
          description: 'Depends on good-pkg.',
          include: ['SKILL.md'],
          dependencies: { 'good-pkg': '0.1.0' },
          domainPackage: { domain: 'test-domain', skill: 'SKILL.md' },
        }, null, 2) + '\n',
      );
      writeFileSync(join(root, 'packages', 'dep-consumer', 'SKILL.md'), '# dep-consumer\n\nUses shared helpers.\n');
    }
    writeFileSync(
      join(dom, 'packages', 'dep-consumer', 'SKILL.md'),
      '# dep-consumer\n\nReusable playbook for native build diagnostics and bounded log inspection across C/C++ and polyglot workspaces.\n\n1. Call helper.summarizeText(output) from good-pkg to bound noisy build logs before diagnosing compiler or linker errors.\n2. Apply a minimal patch, re-run the targeted failing test first, and verify surrounding suites still pass cleanly.\n',
    );
    const promoCrossPkgDep = await runEvolveJson(['promote', dom, '--into', dstDom, '--json']);
    assert.equal(promoCrossPkgDep.json.codeRejectedReason, undefined, `unexpected cross-pkg dep reject: ${promoCrossPkgDep.json.codeRejectedReason}`);
    assert.ok(promoCrossPkgDep.json.codePromoted.includes('packages/dep-consumer/SKILL.md'));
  } finally {
    rmSync(kbWork, { recursive: true, force: true });
  }

  // 5d. Layer-1 Neural KB `ensureEmbeddings()` + `maxUnusedPerScope` wired into `evolve consolidate` and `evolve promote`
  let embedCalls = 0;
  const embedServer = createServer(async (req, res) => {
    if (req.url === '/v1/embeddings' && req.method === 'POST') {
      embedCalls += 1;
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const inputs = Array.isArray(body.input) ? body.input : [body.input];
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        model: 'test-embed-v1',
        data: inputs.map((_, index) => ({ index, embedding: [0.6, 0.8, 0] })),
      }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((r) => embedServer.listen(0, '127.0.0.1', r));
  const embedPort = embedServer.address().port;
  const prevEmbedUrl = process.env.NATLANG_EMBEDDING_URL;
  process.env.NATLANG_EMBEDDING_URL = `http://127.0.0.1:${embedPort}`;
  const embWork = mkdtempSync(join(tmpdir(), 'natlang-wsa-emb-'));
  try {
    const src = join(embWork, 'src');
    const dst = join(embWork, 'dst');
    makeEmptyDomain(src);
    makeEmptyDomain(dst);
    const srcKb = openProjectKb(src);
    for (let i = 0; i < 6; i++) {
      srcKb.curate({
        action: 'ADD_NEW',
        scope: 'domain:test-domain',
        kind: 'repair',
        text: `Distinct verified workflow tip beta_${i}_sig_${i * 31} for clean execution`,
      });
    }
    // Consolidate with --max-unused-per-scope 3 prunes stale uses===0 entries and persists embeddings!
    const consRes = await runEvolveJson(['consolidate', src, '--max-unused-per-scope', '3', '--json']);
    assert.equal(consRes.rc, 0);
    assert.equal(consRes.json.embeddings.embedded, 3);
    const persistedSrc = openProjectKb(src).entries();
    assert.equal(persistedSrc.length, 3);
    assert.ok(persistedSrc.every((e) => Array.isArray(e.embedding) && e.embedding.length === 3 && e.embeddingModel === 'test-embed-v1'));

    // Promote with --max-unused-per-scope 2 prunes and ensures embeddings persisted in dst store.json!
    const promoRes = await runEvolveJson(['promote', src, '--into', dst, '--max-unused-per-scope', '2', '--json']);
    assert.equal(promoRes.rc, 0);
    const persistedDst = openProjectKb(dst).entries();
    assert.equal(persistedDst.length, 2);
    assert.ok(persistedDst.every((e) => Array.isArray(e.embedding) && e.embedding.length === 3));
    assert.ok(embedCalls >= 1);
  } finally {
    if (prevEmbedUrl === undefined) delete process.env.NATLANG_EMBEDDING_URL;
    else process.env.NATLANG_EMBEDDING_URL = prevEmbedUrl;
    await new Promise((r) => embedServer.close(r));
    rmSync(embWork, { recursive: true, force: true });
  }

  // 5e. Verify ALL 4 tracked domains and ALL 24 tracked packages pass checkDomainAndPackages + validateDomainTypeScriptSource cleanly
  const domains = ['data-analytics', 'knowledge-operations', 'legal-evidence', 'software-engineering'];
  let totalPackages = 0;
  for (const domain of domains) {
    const domainRoot = join(REPO_ROOT, 'domains', domain);
    const pkgs = discoverDomainPackages(domainRoot);
    totalPackages += pkgs.length;
    const check = checkDomainAndPackages(domainRoot, {
      files: nodeProjectFiles,
      write: false,
      checkRoot: (dir) => checkProject(dir, { write: false, validateDomainPackages: false }),
    });
    assert.equal(check.ok, true, `${domain} failed checkDomainAndPackages: ${JSON.stringify(check.diagnostics)}`);
    assert.equal(
      check.diagnostics.filter((d) => d.severity === 'warning' && d.message.includes('Empty stub')).length,
      0,
      `${domain} must have zero empty stub warnings`,
    );
    for (const pkg of pkgs) {
      for (const f of readdirSync(pkg.root)) {
        if (!f.endsWith('.ts') || f.endsWith('.d.ts') || f.endsWith('.d.nl.ts')) continue;
        const v = validateDomainTypeScriptSource(`packages/${pkg.id}/${f}`, readFileSync(join(pkg.root, f), 'utf8'));
        assert.equal(v.ok, true, `Existing helper ${domain}/packages/${pkg.id}/${f} failed validation: ${JSON.stringify(v.errors)}`);
      }
    }
  }
  assert.equal(totalPackages, 24);
});
