import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

import {
  EXECUTOR_SERVICE_DECLARATIONS,
  candidatesTieOnRank,
  collectCandidateArtifacts,
  consolidateDomainWorkspace,
  createNatlangDomainExecutor,
  evaluateCandidateActionSignals,
  loadMountedDomainProcedures,
  runLivingEvolutionStep,
  selectBestCandidateWithCritic,
  windowOversizedOutput,
} from '../dist/evolution/index.js';
import { GitWorktreeEnvironment } from '../dist/environments/index.js';
import { evolveCommand } from '../dist/cli/evolve.js';
import { BUILT_INS_LINE, SEARCH_BUILT_INS_LINE } from '../dist/native/agent.js';
import { createNatlangRuntime } from '../dist/platform/node.js';
import { compressOutput } from '../dist/runtime/context-helpers.js';
import { buildExperienceKbSource } from '../dist/runtime/compiled-artifacts.js';
import { ProjectKbStore, retrieveFromProjectKbEntries } from '../dist/memory/project-kb.js';
import { chatCompletionModelTurn } from '../dist/model/chat-completion.js';
import {
  createResolvedModelSession,
  neuraleseInfoSupportsSharedBasis,
} from '../dist/model/local-server.js';
import { resolveModelChoice } from '../dist/model/config.js';
import { discoverDomainPackages, mountDomainPackages } from '../dist/package/domain-packages.js';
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

test('1. >8 KB eval preservation vs chat-boundary windowing + upgraded compressOutput hint', async () => {
  const bigRecords = Array.from({ length: 240 }, (_, i) => ({
    id: i,
    label: `item-${String(i).padStart(4, '0')}`,
    payload: 'x'.repeat(40),
  }));
  const bigJson = JSON.stringify(bigRecords);
  assert.ok(bigJson.length > 12_000, 'fixture must exceed 8 KB');

  // Upgraded truncation hint explicitly mentions compressOutput, chunkedMapReduce, and read(...)
  const windowed = windowOversizedOutput(bigJson, 'out_1', 8192);
  assert.equal(windowed.truncated, true);
  assert.ok(windowed.text.includes('compressOutput("out_1"'));
  assert.ok(windowed.text.includes('chunkedMapReduce'));
  assert.ok(windowed.text.includes('read(...)'));
  assert.ok(windowed.text.includes('env.sliceOutput("out_1"'));

  const workDir = mkdtempSync(join(tmpdir(), 'natlang-w1-eval8k-'));
  const repoDir = join(workDir, 'repo');
  const domainDir = join(workDir, 'domain');
  initGitFixture(repoDir, { 'big.json': bigJson, 'big2.json': bigJson });
  const bundle = makeEmptyDomain(domainDir);
  const env = await GitWorktreeEnvironment.create({ id: 'eval8k', sourceDir: repoDir });

  try {
    let step = 0;
    let sawWindowedReadFileTool = false;
    let sawWindowedBashTool = false;
    let driverCalls = 0;

    const executor = createNatlangDomainExecutor({
      modelId: 'mock-eval8k',
      driver: async (req) => {
        driverCalls += 1;
        const msgs = req.messages ?? [];
        const lastMsg = msgs[msgs.length - 1];
        const lastText = typeof lastMsg?.content === 'string' ? lastMsg.content : JSON.stringify(lastMsg?.content ?? '');

        // Handle compressOutput child NL call cleanly
        if (JSON.stringify(msgs).includes('Compress the input') || JSON.stringify(msgs).includes('query-focused')) {
          return {
            calls: [['return_result', { status: 'success', value: 'compressed:240-records' }]],
            prompt_tokens: 10,
            completion_tokens: 10,
          };
        }

        if (step === 0) {
          step = 1;
          // First call chat host tool `read_file` to verify chat-boundary windowing still triggers
          return {
            calls: [['read_file', { path: 'big.json' }]],
            prompt_tokens: 10,
            completion_tokens: 10,
          };
        }
        if (step === 1) {
          sawWindowedReadFileTool = lastText.includes('chars omitted') && lastText.includes('compressOutput("out_1"');
          step = 2;
          // Next call chat host tool `bash` to verify chat-boundary windowing still triggers
          return {
            calls: [['bash', { command: 'cat big.json' }]],
            prompt_tokens: 10,
            completion_tokens: 10,
          };
        }
        if (step === 2) {
          sawWindowedBashTool = lastText.includes('chars omitted') && lastText.includes('compressOutput') && lastText.includes('out_2');
          step = 3;
          // Now verify eval bindings (`read`, `env.readFile`, `sh`, `env.exec`) receive COMPLETE untruncated >8 KB strings
          // AND register handles so `compressOutput("out_3", ...)` works via the runtime intrinsic!
          return {
            calls: [
              [
                'eval',
                {
                  code: `
const viaRead = JSON.parse(String(await read('big.json')));
const viaEnvRead = JSON.parse(String(await env.readFile('big2.json')));
const viaSh = await sh('cat big.json');
const parsedSh = JSON.parse(String(viaSh.stdout));
const viaEnvExec = await env.exec('cat big2.json');
const parsedEnvExec = JSON.parse(String(viaEnvExec.stdout));
const compacted = await compressOutput(viaSh.stdoutHandle, 'count records', { mode: 'nl', representation: 'text' });
return {
  summary: JSON.stringify({
    readLen: viaRead.length,
    envReadLen: viaEnvRead.length,
    shLen: parsedSh.length,
    envExecLen: parsedEnvExec.length,
    hasHandle: Boolean(viaSh.stdoutHandle),
    compacted: String(compacted),
  }),
};`,
                  finish: true,
                },
              ],
            ],
            prompt_tokens: 20,
            completion_tokens: 20,
          };
        }
        return {
          calls: [['return_result', { status: 'success', value: 'done' }]],
          prompt_tokens: 5,
          completion_tokens: 5,
        };
      },
    });

    const res = await executor({
      task: { id: 't-eval8k', domain: 'test-domain', prompt: 'Read big.json and verify', sourceDir: repoDir },
      env,
      bundle,
      attemptIndex: 0,
      domainRoot: domainDir,
    });

    assert.equal(res.failureMode, undefined, `unexpected failure: ${res.failureMode}`);
    assert.equal(sawWindowedReadFileTool, true, 'read_file host tool must window >8 KB outputs');
    assert.equal(sawWindowedBashTool, true, 'bash host tool must window >8 KB outputs');
    const summaryObj = JSON.parse(res.output.summary);
    assert.equal(summaryObj.readLen, 240);
    assert.equal(summaryObj.envReadLen, 240);
    assert.equal(summaryObj.shLen, 240);
    assert.equal(summaryObj.envExecLen, 240);
    assert.equal(summaryObj.hasHandle, true);
    assert.ok(summaryObj.compacted.length > 0);
    assert.ok(res.actions.some((a) => a.tool === 'compressOutput' && a.ok), 'compressOutput telemetry hook must record action');
    assert.ok(driverCalls >= 3);
  } finally {
    await env.dispose();
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('2. Typed RLM declarations, BUILT_INS_LINE, no double-mounting, sqliteVerifier sh|env, and playbook hygiene', async () => {
  assert.match(BUILT_INS_LINE, /\baskBatch\b/);
  assert.match(BUILT_INS_LINE, /\bcompressOutput\b/);
  assert.match(SEARCH_BUILT_INS_LINE, /\baskBatch\b/);
  assert.match(SEARCH_BUILT_INS_LINE, /\bcompressOutput\b/);

  for (const name of ['sh', 'read', 'write', 'ls', 'env', 'spawnInspector', 'readSkill', 'askBatch', 'compressOutput', 'reconcileBorderlineConsensus']) {
    assert.ok(typeof EXECUTOR_SERVICE_DECLARATIONS[name] === 'string' && EXECUTOR_SERVICE_DECLARATIONS[name].includes('/**'), `missing JSDoc declaration for ${name}`);
  }

  // Verify loadMountedDomainProcedures does NOT double-mount unambiguous items under namespace keys
  const sweRoot = join(REPO_ROOT, 'domains', 'software-engineering');
  const sweBundle = mountDomainPackages(sweRoot, ['polyglot-build-test', 'sys-archives'], { domain: 'software-engineering' });
  const sweLoaded = loadMountedDomainProcedures(sweRoot, sweBundle);
  assert.deepEqual(sweLoaded.warnings, []);
  assert.ok('polyglotBuildTest' in sweLoaded.codebase);
  assert.ok('tar' in sweLoaded.codebase);
  assert.equal('polyglot_build_test' in sweLoaded.codebase, false, 'unambiguous package must not duplicate under namespace key');
  assert.equal('sys_archives' in sweLoaded.codebase, false, 'unambiguous package must not duplicate under namespace key');

  // Verify the Executor's opening prompt shows typed declarations (not (...args: any[]) => any) and puts playbooks in system prompt
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-w1-decls-'));
  const repoDir = join(workDir, 'repo');
  initGitFixture(repoDir, { 'README.md': 'hello\n' });
  const env = await GitWorktreeEnvironment.create({ id: 'decls', sourceDir: repoDir });
  try {
    let capturedSystem = '';
    let capturedOpening = '';
    const executor = createNatlangDomainExecutor({
      modelId: 'mock-decls',
      driver: async (req) => {
        if (!capturedSystem) {
          capturedSystem = String(req.messages?.[0]?.content ?? '');
          capturedOpening = JSON.stringify(req.messages ?? []);
        }
        return {
          calls: [['return_result', { status: 'success', value: 'ok' }]],
          prompt_tokens: 10,
          completion_tokens: 5,
        };
      },
    });
    await executor({
      task: { id: 't-decls', domain: 'software-engineering', prompt: 'Check declarations', sourceDir: repoDir },
      env,
      bundle: sweBundle,
      attemptIndex: 0,
      domainRoot: sweRoot,
    });
    assert.ok(capturedSystem.includes('Mounted Package Playbooks'), 'mounted playbooks must be injected in system addendum');
    assert.ok(capturedSystem.includes('polyglotBuildTest.detectBuildTestPlan'), 'playbook qualified helper must appear in system addendum');
    assert.ok(capturedOpening.includes('declare const sh:'), 'opening eval must include typed sh declaration');
    assert.ok(capturedOpening.includes('declare namespace env'), 'opening eval must include typed env namespace');
    assert.ok(capturedOpening.includes('declare const reconcileBorderlineConsensus:'), 'opening eval must expose reconcileBorderlineConsensus');
    assert.equal(capturedOpening.includes('declare const sh: (...args: any[]) => any'), false, 'sh must not be opaque');
    assert.equal(capturedOpening.includes('declare const askBatch: (...args: any[]) => any'), false, 'askBatch must not be shadowed as opaque');
    assert.equal(capturedOpening.includes('declare const compressOutput: (...args: any[]) => any'), false, 'compressOutput must not be shadowed as opaque');
  } finally {
    await env.dispose();
    rmSync(workDir, { recursive: true, force: true });
  }

  // Verify sqliteVerifier accepts BOTH sh function AND env object seamlessly
  const daRoot = join(REPO_ROOT, 'domains', 'data-analytics');
  const daBundle = mountDomainPackages(daRoot, ['sql-sqlite-analytics'], { domain: 'data-analytics' });
  const daLoaded = loadMountedDomainProcedures(daRoot, daBundle);
  const rt = createNatlangRuntime({ model: { driver: async () => ({ text: 'ok' }), id: 'mock' }, programRoot: daRoot, calls: false });
  const sqlWork = mkdtempSync(join(tmpdir(), 'natlang-w1-sql-'));
  try {
    const mod = await rt.run(() => moduleInstance(rt.platform, daLoaded.codebase.sqliteVerifier, daLoaded.codebase));
    const dbPath = join(sqlWork, 'test.sqlite');
    execFileSync('sqlite3', [dbPath, 'CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO items VALUES (1, "alpha"), (2, "beta");']);
    const shFn = async (cmd) => {
      try {
        const stdout = execFileSync('bash', ['-lc', cmd], { cwd: sqlWork, encoding: 'utf8' });
        return { exitCode: 0, stdout, stderr: '' };
      } catch (err) {
        return { exitCode: err.status ?? 1, stdout: String(err.stdout ?? ''), stderr: String(err.stderr ?? '') };
      }
    };
    const envObj = {
      exec: shFn,
      writeFile: async (p, content) => {
        writeFileSync(join(sqlWork, p), content, 'utf8');
      },
    };
    // Both sh and env work for inspectSqliteDatabase, verifySqliteQuery, and writeAndVerifySqlFile
    const inspSh = await mod.inspectSqliteDatabase(shFn, 'test.sqlite');
    const inspEnv = await mod.inspectSqliteDatabase(envObj, 'test.sqlite');
    assert.equal(inspSh.tables.length, 1);
    assert.equal(inspEnv.tables[0].name, 'items');

    const verSh = await mod.verifySqliteQuery(shFn, 'test.sqlite', 'SELECT name FROM items ORDER BY id');
    const verEnv = await mod.verifySqliteQuery(envObj, 'test.sqlite', 'SELECT name FROM items ORDER BY id');
    assert.equal(verSh.ok, true);
    assert.equal(verEnv.rowCount, 2);

    const wrSh = await mod.writeAndVerifySqlFile(shFn, 'test.sqlite', 'q_sh.sql', 'SELECT COUNT(*) AS c FROM items');
    const wrEnv = await mod.writeAndVerifySqlFile(envObj, 'test.sqlite', 'q_env.sql', 'SELECT COUNT(*) AS c FROM items');
    assert.equal(wrSh.ok, true);
    assert.equal(wrSh.writtenPath, 'q_sh.sql');
    assert.equal(wrEnv.ok, true);
    assert.equal(wrEnv.writtenPath, 'q_env.sql');
    assert.ok(existsSync(join(sqlWork, 'q_sh.sql')));
    assert.ok(existsSync(join(sqlWork, 'q_env.sql')));
  } finally {
    rt.close();
    rmSync(sqlWork, { recursive: true, force: true });
  }

  // Verify playbook fixes across domains/
  const lcaSkill = readFileSync(join(REPO_ROOT, 'domains/knowledge-operations/packages/long-context-aggregation/SKILL.md'), 'utf8');
  assert.ok(lcaSkill.includes('chunkRecords.parsePipeRecords'));
  assert.ok(lcaSkill.includes('chunkRecords.batchRecords'));
  assert.ok(lcaSkill.includes('chunkRecords.tallyCounts'));
  assert.ok(lcaSkill.includes('chunkRecords.rankCounts'));

  const resSkill = readFileSync(join(REPO_ROOT, 'domains/legal-evidence/packages/research-evidence-synthesis/SKILL.md'), 'utf8');
  assert.ok(resSkill.includes('evidenceIndex.validateClaimVerdicts'));
  assert.ok(resSkill.includes("write('verdicts.json'"));

  const ndaSkill = readFileSync(join(REPO_ROOT, 'domains/legal-evidence/packages/legal-contract-nda/SKILL.md'), 'utf8');
  assert.ok(ndaSkill.includes('spanCitations.validateVerdictMap'));

  const tarSkill = readFileSync(join(REPO_ROOT, 'domains/software-engineering/packages/sys-archives/SKILL.md'), 'utf8');
  assert.ok(tarSkill.includes('tar.tarContents'));
  assert.ok(tarSkill.includes('tar.shellArgument'));
  assert.ok(tarSkill.includes('tar.excludedMembers'));

  const koSkill = readFileSync(join(REPO_ROOT, 'domains/knowledge-operations/SKILL.md'), 'utf8');
  assert.equal(/strict_multidoc_fanin|amazon-google|\bNEVER\b|\bDo NOT\b/i.test(koSkill), false);
});

test('3a. Spec-Critic post-repair violation refresh, soft-timeout repair, shell test visibility, and reconcileBorderlineConsensus in eval', async () => {
  // Shell test/build visibility in collectCandidateArtifacts
  const artifacts = await collectCandidateArtifacts({
    taskPrompt: 'Implement add(a, b)',
    candidateOutput: 'Implemented add',
    actions: [
      { tool: 'env.exec', args: { command: 'pytest -q', exitCode: 1, stdoutTail: '1 failed' }, ok: false },
      { tool: 'env.exec', args: { command: 'pytest -q', exitCode: 0, stdoutTail: '2 passed' }, ok: true },
    ],
  });
  assert.ok(artifacts.candidateArtifacts.includes('## Recent Shell Test & Build Actions'));
  assert.ok(artifacts.candidateArtifacts.includes('[PASS exit=0] pytest -q'));
  assert.ok(artifacts.candidateArtifacts.includes('2 passed'));

  // evaluateCandidateActionSignals: final test pass -> no failing test, positive score
  const sigPass = evaluateCandidateActionSignals([
    { tool: 'env.exec', args: { command: 'pytest -q', exitCode: 1 }, ok: false },
    { tool: 'env.writeFile', args: { relPath: 'solution.py' }, ok: true },
    { tool: 'env.exec', args: { command: 'pytest -q', exitCode: 0 }, ok: true },
  ]);
  assert.equal(sigPass.hasFailingTestOrBuild, false);
  assert.equal(sigPass.objectivePassed, undefined);
  assert.ok(sigPass.objectiveScore > 2);

  const sigFail = evaluateCandidateActionSignals([
    { tool: 'env.exec', args: { command: 'pytest -q', exitCode: 1 }, ok: false },
    { tool: 'eval', args: { error: 'TypeError' }, ok: false },
  ]);
  assert.equal(sigFail.hasFailingTestOrBuild, true);
  assert.equal(sigFail.objectivePassed, false);
  assert.ok(sigFail.objectiveScore < 0);

  // Post-repair violation refresh + reconcileBorderlineConsensus inside eval
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-w1-critic-'));
  const repoDir = join(workDir, 'repo');
  const domainDir = join(workDir, 'domain');
  initGitFixture(repoDir, { 'solution.py': 'def f():\n    return 0\n' });
  const bundle = makeEmptyDomain(domainDir);
  const env = await GitWorktreeEnvironment.create({ id: 'critic-refresh', sourceDir: repoDir });

  try {
    let criticCalls = 0;
    let solveCalls = 0;
    let sawConsensusTieBreak = false;
    const executor = createNatlangDomainExecutor({
      modelId: 'mock-critic',
      specCritic: true,
      specCriticMaxRepairs: 1,
      driver: async (req) => {
        const text = JSON.stringify(req.messages ?? []);
        if (text.includes('adversarial specification critic')) {
          criticCalls += 1;
          if (criticCalls === 1) {
            return {
              calls: [[
                'return_result',
                {
                  status: 'success',
                  value: {
                    passed: false,
                    violations: [{ kind: 'api_contract', detail: 'Returns 1 instead of 42', fixHint: 'Return 42' }],
                    summary: 'Wrong constant',
                  },
                },
              ]],
              prompt_tokens: 10,
              completion_tokens: 10,
            };
          }
          return {
            calls: [[
              'return_result',
              { status: 'success', value: { passed: true, violations: [], summary: 'All checks passed.' } },
            ]],
            prompt_tokens: 10,
            completion_tokens: 10,
          };
        }
        if (text.includes('Two independent passes assigned different labels')) {
          sawConsensusTieBreak = true;
          return {
            calls: [['return_result', { status: 'success', value: { label: 'entailed', rationale: 'Explicitly stated.' } }]],
            prompt_tokens: 5,
            completion_tokens: 5,
          };
        }
        solveCalls += 1;
        if (solveCalls === 1) {
          return {
            calls: [[
              'eval',
              {
                code: `
const cons = await reconcileBorderlineConsensus(
  [
    { id: 'c1', content: 'Clause agrees.', pass1: 'entailed', pass2: 'entailed' },
    { id: 'c2', content: 'Explicitly permitted.', pass1: 'not_mentioned', pass2: 'entailed' },
  ],
  { taskSpec: 'Decide entailment', allowedLabels: ['entailed', 'not_mentioned'] },
);
await write('solution.py', 'def f():\\n    return 1\\n');
return { summary: 'draft:' + cons.counts.entailed };`,
                finish: true,
              },
            ]],
            prompt_tokens: 15,
            completion_tokens: 15,
          };
        }
        return {
          calls: [[
            'eval',
            {
              code: `await write('solution.py', 'def f():\\n    return 42\\n'); return { summary: 'repaired' };`,
              finish: true,
            },
          ]],
          prompt_tokens: 15,
          completion_tokens: 15,
        };
      },
    });

    const res = await executor({
      task: { id: 't-critic', domain: 'test-domain', prompt: 'Make f() return 42', sourceDir: repoDir },
      env,
      bundle,
      attemptIndex: 0,
      domainRoot: domainDir,
    });
    assert.equal(res.specCriticRan, true);
    assert.equal(res.specCriticRepaired, true);
    assert.deepEqual(res.specCriticViolations, [], 'specCriticViolations must refresh from postCritic after repair');
    assert.equal(sawConsensusTieBreak, true, 'reconcileBorderlineConsensus inside eval must invoke bound driver');
    assert.equal(res.output.summary, 'repaired');
  } finally {
    await env.dispose();
    rmSync(workDir, { recursive: true, force: true });
  }

  // Soft-timeout recovery: even when initial solveTask aborts due to timeout after writing a file,
  // runAdversarialSpecCritic + bounded repair STILL run and clear failureMode!
  const timeoutDir = mkdtempSync(join(tmpdir(), 'natlang-w1-timeout-'));
  const timeoutRepo = join(timeoutDir, 'repo');
  const timeoutDom = join(timeoutDir, 'domain');
  initGitFixture(timeoutRepo, { 'answer.txt': '' });
  const timeoutBundle = makeEmptyDomain(timeoutDom);
  const timeoutEnv = await GitWorktreeEnvironment.create({ id: 'timeout-critic', sourceDir: timeoutRepo });
  try {
    let phase = 0;
    let criticSawFile = false;
    const executor = createNatlangDomainExecutor({
      modelId: 'mock-timeout-critic',
      maxSeconds: 2,
      specCritic: true,
      specCriticMaxRepairs: 1,
      driver: async (req, signal) => {
        const text = JSON.stringify(req.messages ?? []);
        if (text.includes('adversarial specification critic')) {
          criticSawFile = text.includes('draft-value') || text.includes('FIXED_VALUE_OK');
          if (text.includes('FIXED_VALUE_OK')) {
            return {
              calls: [['return_result', { status: 'success', value: { passed: true, violations: [], summary: 'Verified.' } }]],
              prompt_tokens: 10,
              completion_tokens: 10,
            };
          }
          return {
            calls: [[
              'return_result',
              {
                status: 'success',
                value: {
                  passed: false,
                  violations: [{ kind: 'output_format', detail: 'answer.txt has draft-value instead of fixed value', fixHint: 'Write FIXED_VALUE_OK' }],
                  summary: 'Needs FIXED_VALUE_OK',
                },
              },
            ]],
            prompt_tokens: 10,
            completion_tokens: 10,
          };
        }
        phase += 1;
        if (phase === 1) {
          return {
            calls: [['write_file', { path: 'answer.txt', content: 'draft-value\n' }]],
            prompt_tokens: 10,
            completion_tokens: 10,
          };
        }
        if (phase === 2) {
          // Simulate slow turn hitting initial solveTask soft timeout
          await new Promise((resolveWait, rejectWait) => {
            const onAbort = () => rejectWait(signal?.reason ?? new Error('The operation was aborted due to timeout'));
            if (signal?.aborted) return onAbort();
            signal?.addEventListener('abort', onAbort, { once: true });
            setTimeout(resolveWait, 5000);
          });
        }
        // Repair round writes the corrected file and returns cleanly
        return {
          calls: [[
            'eval',
            {
              code: `await write('answer.txt', 'FIXED_VALUE_OK\\n'); return { summary: 'fixed after timeout' };`,
              finish: true,
            },
          ]],
          prompt_tokens: 10,
          completion_tokens: 10,
        };
      },
    });
    const res = await executor({
      task: { id: 't-timeout', domain: 'test-domain', prompt: 'Write the exact verified constant to answer.txt', sourceDir: timeoutRepo },
      env: timeoutEnv,
      bundle: timeoutBundle,
      attemptIndex: 0,
      domainRoot: timeoutDom,
    });
    assert.equal(criticSawFile, true, 'critic must run on written files even when initial solveTask timed out');
    assert.equal(res.specCriticRan, true);
    assert.equal(res.specCriticRepaired, true);
    assert.deepEqual(res.specCriticViolations, []);
    assert.equal(res.failureMode, undefined, 'successful post-timeout repair + critic pass must clear failureMode');
  } finally {
    await timeoutEnv.dispose();
    rmSync(timeoutDir, { recursive: true, force: true });
  }
});

test('3b. Staged/adaptive N=2 early exit + pairwise compareCandidates tie-breaker', async () => {
  // Part A: Pairwise tie-break picks Candidate B when verdicts and scores tie
  const tiedCandidates = [
    {
      id: 'candidate-1',
      taskPrompt: 'Write answer.json with exact value 42',
      candidateOutput: { summary: 'wrote 41' },
      objectiveScore: 2,
      verdict: { passed: true, violations: [], summary: 'ok' },
    },
    {
      id: 'candidate-2',
      taskPrompt: 'Write answer.json with exact value 42',
      candidateOutput: { summary: 'wrote 42 and ran pytest' },
      objectiveScore: 2,
      verdict: { passed: true, violations: [], summary: 'ok' },
    },
  ];
  assert.equal(candidatesTieOnRank(tiedCandidates), true);
  let pairwiseInvoked = false;
  const sel = await selectBestCandidateWithCritic(tiedCandidates, {
    driver: async (req) => {
      const txt = JSON.stringify(req.messages ?? []);
      if (txt.includes('pairwise judge')) {
        pairwiseInvoked = true;
        const lastContent = String(req.messages?.[req.messages.length - 1]?.content ?? '');
        const idxGood = lastContent.indexOf('wrote 42 and ran pytest');
        const idxB = lastContent.indexOf('candidateB:');
        const winner = idxGood >= 0 && idxB >= 0 && idxGood < idxB ? 'A' : 'B';
        return {
          calls: [['return_result', { status: 'success', value: { winner, rationale: 'Matches 42 and ran tests.' } }]],
          prompt_tokens: 20,
          completion_tokens: 15,
        };
      }
      return { calls: [['return_result', { status: 'success', value: { winner: 'A', rationale: 'default' } }]], prompt_tokens: 5, completion_tokens: 5 };
    },
  });
  assert.equal(pairwiseInvoked, true, 'pairwise judge must run when top candidates tie');
  assert.equal(sel.selectedIndex, 1, 'pairwise judge winner B must select candidate-2');
  assert.ok(sel.reason.includes('pairwise=B'));

  // Part B: Staged N=2 early-exits when Candidate 0 passes spec-critic cleanly with no failing tests
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-w1-staged-'));
  const repoDir = join(workDir, 'repo');
  const domainDir = join(workDir, 'domain');
  initGitFixture(repoDir, { 'app.txt': 'v0\n' });
  makeEmptyDomain(domainDir);

  try {
    let diverseCalls = 0;
    const stepClean = await runLivingEvolutionStep({
      domainRoot: domainDir,
      task: {
        id: 't-staged-clean',
        domain: 'test-domain',
        prompt: 'Write ok',
        sourceDir: repoDir,
        split: 'held_eval',
        verifierFn: async () => ({ passed: true, score: 1, summary: 'ok' }),
      },
      bestOfN: 2,
      maxSeconds: 120,
      executor: async () => ({
        output: { summary: 'clean' },
        specCriticRan: true,
        specCriticViolations: [],
        actions: [{ tool: 'env.exec', args: { command: 'pytest -q', exitCode: 0 }, ok: true }],
        tokens: 50,
        turns: 2,
      }),
      diverseExecutor: async () => {
        diverseCalls += 1;
        return { output: { summary: 'cand2' }, tokens: 50, turns: 2 };
      },
    });
    assert.equal(diverseCalls, 0, 'Candidate 1 must NOT spawn when Candidate 0 passes spec-critic cleanly');
    assert.equal(stepClean.finalPassed, true);

    // Part C: Staged N=2 DOES spawn Candidate 1 (with remainingSeconds) when Candidate 0 has critic violations
    let receivedRemaining = undefined;
    let selectorCalled = false;
    const stepRetry = await runLivingEvolutionStep({
      domainRoot: domainDir,
      task: {
        id: 't-staged-retry',
        domain: 'test-domain',
        prompt: 'Fix bug',
        sourceDir: repoDir,
        split: 'held_eval',
        verifierFn: async (workspaceRoot) => {
          const ok = readFileSync(join(workspaceRoot, 'app.txt'), 'utf8').trim() === 'fixed';
          return { passed: ok, score: ok ? 1 : 0, summary: ok ? 'fixed' : 'broken' };
        },
      },
      bestOfN: 2,
      maxSeconds: 120,
      executor: async () => ({
        output: { summary: 'bad' },
        specCriticRan: true,
        specCriticViolations: [{ kind: 'api_contract', detail: 'bad', fixHint: 'fix' }],
        actions: [{ tool: 'env.exec', args: { command: 'pytest -q', exitCode: 1 }, ok: false }],
        tokens: 50,
        turns: 2,
      }),
      diverseExecutor: async ({ env, remainingSeconds }) => {
        diverseCalls += 1;
        receivedRemaining = remainingSeconds;
        await env.writeFile('app.txt', 'fixed\n');
        return {
          output: { summary: 'good' },
          specCriticRan: true,
          specCriticViolations: [],
          actions: [{ tool: 'env.exec', args: { command: 'pytest -q', exitCode: 0 }, ok: true }],
          tokens: 60,
          turns: 2,
        };
      },
      selectBestCandidate: async (cands) => {
        selectorCalled = true;
        assert.ok(typeof cands[0].objectiveScore === 'number' && typeof cands[1].objectiveScore === 'number');
        assert.ok(cands[1].objectiveScore > cands[0].objectiveScore);
        return selectBestCandidateWithCritic(cands);
      },
    });
    assert.equal(diverseCalls, 1, 'Candidate 1 must spawn when Candidate 0 fails spec-critic');
    assert.equal(selectorCalled, true);
    assert.ok(typeof receivedRemaining === 'number' && receivedRemaining > 0 && receivedRemaining <= 120);
    assert.equal(stepRetry.finalPassed, true, 'selected Candidate 1 workspace must be verified and win');
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('4. Layer-1 KB neural retrieval, steep negative-lift penalty, pruning/cap, and evolve promote per-package weights + SKILL hygiene', async () => {
  // 4a. Steep negative-lift penalty
  const kbEntries = [
    {
      recordId: 'kb_pos',
      scope: 'domain:test',
      kind: 'repair',
      text: 'Configure pytest fixtures with deterministic temporary directories',
      taskIds: ['t1'],
      sourceGroups: [],
      weight: 1,
      uses: 5,
      observedLift: 0.2,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      recordId: 'kb_neg',
      scope: 'domain:test',
      kind: 'repair',
      text: 'Configure pytest fixtures with deterministic temporary directories extra',
      taskIds: ['t2'],
      sourceGroups: [],
      weight: 1,
      uses: 5,
      observedLift: -0.2,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];
  const ranked = retrieveFromProjectKbEntries(kbEntries, {
    query: 'Configure pytest fixtures with deterministic temporary directories',
    domain: 'test',
    topK: 4,
  });
  const posHit = ranked.find((h) => h.recordId === 'kb_pos');
  const negHit = ranked.find((h) => h.recordId === 'kb_neg');
  assert.ok(posHit && negHit);
  // observedLift=-0.2 -> liftBoost = max(0.2, 1 - 0.8) = 0.2; with domain scopeBoost 1.04 => ~0.208
  assert.ok(negHit.weight <= 0.25, `expected steep negative-lift penalty <=0.25, got ${negHit.weight}`);
  assert.ok(posHit.weight > negHit.weight * 4);

  // 4b. buildExperienceKbSource activates dense neural retrieval via /v1/embeddings when configured
  let embedRequests = 0;
  const embedServer = createServer(async (req, res) => {
    if (req.url === '/v1/embeddings' && req.method === 'POST') {
      embedRequests += 1;
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const inputs = Array.isArray(body.input) ? body.input : [body.input];
      const data = inputs.map((txt, index) => ({
        index,
        // Make semantic match between "latency spike" and "timeout backoff" purely via dense vectors
        embedding: String(txt).includes('backoff') || String(txt).includes('latency') ? [1, 0, 0] : [0, 1, 0],
      }));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ model: 'mock-embed', data }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((r) => embedServer.listen(0, '127.0.0.1', r));
  const embedPort = embedServer.address().port;
  try {
    const neuralSource = buildExperienceKbSource(
      [
        {
          recordId: 'kb_backoff',
          scope: 'natlang:global',
          kind: 'repair',
          text: 'Apply exponential backoff jitter on upstream socket stalls',
          taskIds: [],
          sourceGroups: [],
          weight: 1,
          uses: 0,
          observedLift: 0,
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        },
        {
          recordId: 'kb_unrelated',
          scope: 'natlang:global',
          kind: 'repair',
          text: 'Format markdown tables with aligned pipes',
          taskIds: [],
          sourceGroups: [],
          weight: 1,
          uses: 0,
          observedLift: 0,
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        },
      ],
      { embedding: { endpoint: `http://127.0.0.1:${embedPort}` } },
    );
    const hits = await neuralSource.retrieve({ siteId: 'fn', name: 'fn', queryText: 'investigate latency spikes', topK: 2 });
    assert.ok(embedRequests >= 1, 'buildExperienceKbSource must call /v1/embeddings when configured');
    assert.equal(hits[0]?.recordId, 'kb_backoff');
  } finally {
    await new Promise((r) => embedServer.close(r));
  }

  // 4c. consolidateDomainWorkspace prunes uses>=4 && observedLift<0 AND caps stale uses===0 entries per scope
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-w1-kb-'));
  const domDir = join(workDir, 'dom');
  makeEmptyDomain(domDir);
  try {
    const kb = new ProjectKbStore(domDir);
    // Add 1 negative-lift lesson with uses=4, lift=-0.01 (would NOT have been caught by -0.05 threshold before!)
    const negRes = kb.curate({
      action: 'ADD_NEW',
      scope: 'domain:test-domain',
      kind: 'repair',
      text: 'Slightly harmful rule that loses lift over four runs',
    });
    kb.recordOutcomesBatch([
      { recordId: negRes.recordId, lift: -0.01 },
      { recordId: negRes.recordId, lift: -0.01 },
      { recordId: negRes.recordId, lift: -0.01 },
      { recordId: negRes.recordId, lift: -0.01 },
    ]);
    // Add 70 distinct stale unused entries in the same scope
    for (let i = 0; i < 70; i++) {
      kb.curate({
        action: 'ADD_NEW',
        scope: 'domain:test-domain',
        kind: 'repair',
        text: `Distinct unused workflow tip alpha_${i}_token_${i * 17} for deterministic verification`,
      });
    }
    consolidateDomainWorkspace(domDir, { domain: 'test-domain', prune: true });
    const after = new ProjectKbStore(domDir).entries();
    assert.equal(after.some((e) => e.recordId === negRes.recordId), false, 'uses>=4 && observedLift<0 must be pruned');
    const unusedLeft = after.filter((e) => e.uses === 0 && e.scope === 'domain:test-domain').length;
    assert.ok(unusedLeft <= 64, `stale uses===0 entries per scope must be capped at 64, got ${unusedLeft}`);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }

  // 4d. evolve promote copies packages/<pkg>/.natlang/{weights,compiled}/ AND gates SKILL.md with checkLessonGraduationHygiene
  const promoDir = mkdtempSync(join(tmpdir(), 'natlang-w1-promote-'));
  const srcDom = join(promoDir, 'src');
  const dstDom = join(promoDir, 'dst');
  try {
    for (const root of [srcDom, dstDom]) {
      mkdirSync(join(root, 'packages', 'pkg-a'), { recursive: true });
      writeFileSync(
        join(root, 'natlang.json'),
        JSON.stringify({ schema: 'natlang.package/v2', name: 'demo', version: '0.1.0', include: [] }, null, 2),
      );
      writeFileSync(
        join(root, 'packages', 'pkg-a', 'natlang.json'),
        JSON.stringify({
          schema: 'natlang.package/v2',
          name: 'demo-pkg-a',
          version: '0.1.0',
          include: ['SKILL.md'],
          domainPackage: { domain: 'demo', provides: ['pkg-a'], matches: { tags: ['demo'] }, skill: 'SKILL.md' },
        }, null, 2),
      );
      writeFileSync(join(root, 'packages', 'pkg-a', 'SKILL.md'), '# pkg-a\n\nClean playbook.\n');
    }
    // Add per-package weights and compiled artifacts to src
    mkdirSync(join(srcDom, 'packages', 'pkg-a', '.natlang', 'weights'), { recursive: true });
    mkdirSync(join(srcDom, 'packages', 'pkg-a', '.natlang', 'compiled', 'decisions'), { recursive: true });
    writeFileSync(join(srcDom, 'packages', 'pkg-a', '.natlang', 'weights', 'manifest.json'), '{"ok":true}\n');
    writeFileSync(join(srcDom, 'packages', 'pkg-a', '.natlang', 'compiled', 'decisions', 'd.json'), '{"ok":true}\n');

    // First promote: dirty SKILL.md with leaked benchmark header should be REJECTED, while per-package weights still copy!
    writeFileSync(
      join(srcDom, 'packages', 'pkg-a', 'SKILL.md'),
      '# pkg-a\n\n## Graduated Experience\n\n- **[pkg:pkg-a | lift=0.40]** Multi-hop (strict_multidoc_fanin_drop): leaked task note.\n',
    );
    const logs = [];
    const origWrite = process.stdout.write.bind(process.stdout);
    process.stdout.write = (chunk) => {
      logs.push(String(chunk));
      return true;
    };
    let rc;
    try {
      rc = await evolveCommand(['promote', srcDom, '--into', dstDom, '--json']);
    } finally {
      process.stdout.write = origWrite;
    }
    assert.equal(rc, 0);
    const report = JSON.parse(logs.join(''));
    assert.ok(report.codeRejectedReason, 'dirty SKILL.md with leaked benchmark id must be rejected by hygiene gate');
    assert.ok(
      report.adaptationPromoted.includes('packages/pkg-a/.natlang/weights/manifest.json'),
      'per-package weights must be promoted',
    );
    assert.ok(
      report.adaptationPromoted.includes('packages/pkg-a/.natlang/compiled/decisions/d.json'),
      'per-package compiled artifacts must be promoted',
    );
    assert.equal(
      readFileSync(join(dstDom, 'packages', 'pkg-a', 'SKILL.md'), 'utf8').includes('strict_multidoc_fanin'),
      false,
      'dirty SKILL.md must not overwrite target',
    );
  } finally {
    rmSync(promoDir, { recursive: true, force: true });
  }
});

test('5. compressOutput preserves explicit temperature=0, external sharedBasis discovery, and lazy images getter', async () => {
  // 5a. compressOutput preserves explicit temperature: 0
  let capturedTemp = undefined;
  const mockNativeDriver = Object.assign(
    async (req) => {
      if (/#operator-\d+$/.test(req.invocation_id ?? '')) {
        capturedTemp = req.temperature;
        return {
          text: 'compacted summary',
          prompt_tokens: 10,
          completion_tokens: 5,
          completion_ids: [1, 2, 3],
        };
      }
      return {
        calls: [['return_result', { status: 'success', value: 'compacted summary' }]],
        prompt_tokens: 10,
        completion_tokens: 5,
      };
    },
    { neuralese: true },
  );
  const rt = createNatlangRuntime({
    model: { driver: mockNativeDriver, id: 'mock-native', temperature: 0 },
    neuralese: {
      capture: async () => ({ id: 'nzs1_' + 'a'.repeat(52), kind: 'span', tokens: 3 }),
      store: {
        read: async () => 'compacted summary',
      },
    },
    calls: false,
  });
  try {
    const out = await rt.run(() => compressOutput('a'.repeat(500), 'extract key facts', { mode: 'native', representation: 'neuralese' }));
    assert.ok(out && typeof out === 'object' && '$neuralese' in out);
    assert.equal(capturedTemp, 0, 'compressOutput must preserve explicit temperature=0 instead of coercing to 1');
  } finally {
    rt.close();
  }

  // 5b. chatCompletionModelTurn supports lazy sharedBasis: () => boolean
  let allowShared = false;
  let lastWireBody = null;
  const driver = chatCompletionModelTurn(
    async (body) => {
      lastWireBody = body;
      return { choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } };
    },
    { sharedBasis: () => allowShared },
  );
  await assert.rejects(
    () => driver({ messages: [{ role: 'user', content: 'hi' }], tools: [], adapters: [{ id: 'a1', scale: 1, sharedBasisCores: '/cores.safetensors' }] }),
    /neuralese-native-adapters-unavailable/,
  );
  allowShared = true;
  await driver({ messages: [{ role: 'user', content: 'hi' }], tools: [], adapters: [{ id: 'a1', scale: 1, sharedBasisCores: '/cores.safetensors' }] });
  assert.deepEqual(lastWireBody.x_natlang_adapters, [{ id: 'a1', scale: 1, shared_basis_cores: '/cores.safetensors' }]);

  // 5c. neuraleseInfoSupportsSharedBasis + createResolvedModelSession external /v1/neuralese/info probe
  assert.equal(neuraleseInfoSupportsSharedBasis({ shared_basis: true }), true);
  assert.equal(neuraleseInfoSupportsSharedBasis({ x_natlang_adapters: true }), true);
  assert.equal(neuraleseInfoSupportsSharedBasis({ capabilities: ['chat', 'shared_basis'] }), true);
  assert.equal(neuraleseInfoSupportsSharedBasis({ shared_basis: false }), false);

  let receivedAdapters = null;
  const extServer = createServer(async (req, res) => {
    if (req.url === '/v1/neuralese/info' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ shared_basis: true, x_natlang_adapters: true }));
      return;
    }
    if (req.url === '/v1/chat/completions' && req.method === 'POST') {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      receivedAdapters = body.x_natlang_adapters ?? null;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 2 } }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((r) => extServer.listen(0, '127.0.0.1', r));
  const extPort = extServer.address().port;
  const session = createResolvedModelSession(
    resolveModelChoice({ endpoint: `http://127.0.0.1:${extPort}/v1`, model: 'ext-sb' }),
    {},
  );
  try {
    await session.prepare();
    await session.turn({
      messages: [{ role: 'user', content: 'hello' }],
      tools: [],
      adapters: [{ id: 'sb1', scale: 0.8, sharedBasisCores: '/weights/core.safetensors' }],
    });
    assert.deepEqual(receivedAdapters, [{ id: 'sb1', scale: 0.8, shared_basis_cores: '/weights/core.safetensors' }]);
    assert.equal(session.images, true);
  } finally {
    await session.close();
    await new Promise((r) => extServer.close(r));
  }
});
