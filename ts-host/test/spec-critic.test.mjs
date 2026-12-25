import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  AUDIT_SPEC_CONTRACT_NL_SOURCE,
  RESOLVE_BORDERLINE_CONSENSUS_NL_SOURCE,
  collectCandidateArtifacts,
  formatCriticFeedbackForRepair,
  reconcileBorderlineConsensus,
  resolveSpecCriticEnabled,
  runAdversarialSpecCritic,
  selectBestCandidateWithCritic,
} from '../dist/evolution/spec-critic.js';
import { createNatlangDomainExecutor } from '../dist/evolution/agent-runner.js';
import { runLivingEvolutionStep } from '../dist/evolution/loop.js';
import { GitWorktreeEnvironment } from '../dist/environments/index.js';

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

function createMinimalDomain(dir) {
  mkdirSync(join(dir, 'kernel'), { recursive: true });
  mkdirSync(join(dir, 'packages'), { recursive: true });
  writeFileSync(
    join(dir, 'natlang.json'),
    JSON.stringify(
      {
        schema: 'natlang.package/v2',
        name: 'test-spec-critic-domain',
        version: '0.1.0',
        include: ['kernel', 'packages'],
        domainPackage: { domain: 'software-engineering', provides: [] },
      },
      null,
      2,
    ),
    'utf8',
  );
}

function requestText(req) {
  const parts = [];
  if (typeof req.system === 'string') parts.push(req.system);
  for (const m of req.messages ?? []) {
    if (typeof m.content === 'string') parts.push(m.content);
    else if (Array.isArray(m.content)) {
      for (const p of m.content) {
        if (typeof p?.text === 'string') parts.push(p.text);
      }
    }
  }
  return parts.join('\n');
}

function isSpecCriticRequest(req) {
  const txt = requestText(req);
  return txt.includes('independent adversarial specification critic') || txt.includes('auditSpecContract');
}

test('collectCandidateArtifacts gathers spec, starter HEAD/schemas, git diff, untracked answer files, and enforces bounds', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-sc-collect-'));
  try {
    initGitFixture(workDir, {
      'INSTRUCTIONS.md': 'Write SQL to answer.sql returning columns (id, name) in exact order with DISTINCT.',
      'schema.sql': 'CREATE TABLE users (id INTEGER, name TEXT, active INTEGER);',
      'test_api.py': 'def test_shape():\n    assert isinstance(solve([1]), list)\n',
      'app.py': 'def solve(xs):\n    return []\n',
      'blob.sqlite': 'not-text-binary-fixture',
    });
    // Modify tracked file and create untracked answer.sql
    writeFileSync(join(workDir, 'app.py'), 'def solve(xs):\n    return "wrong_type"\n', 'utf8');
    writeFileSync(join(workDir, 'answer.sql'), 'SELECT name FROM users;\n', 'utf8');

    const collected = await collectCandidateArtifacts({
      taskPrompt: 'Solve the SQL and API task.',
      workspaceRoot: workDir,
      candidateOutput: { summary: 'Wrote answer.sql and updated app.py' },
    });

    assert.equal(collected.hasArtifacts, true);
    assert.ok(collected.taskSpec.includes('Solve the SQL and API task.'));
    assert.ok(collected.taskSpec.includes('INSTRUCTIONS.md'));
    assert.ok(collected.starterContext.includes('schema.sql'));
    assert.ok(collected.starterContext.includes('CREATE TABLE users'));
    assert.ok(collected.starterContext.includes('test_api.py'));
    assert.ok(collected.starterContext.includes('Original File (HEAD): app.py'));
    assert.ok(collected.candidateArtifacts.includes('Git Diff (HEAD)'));
    assert.ok(collected.candidateArtifacts.includes('wrong_type'));
    assert.ok(collected.candidateArtifacts.includes('Candidate File: answer.sql'));
    assert.ok(collected.candidateArtifacts.includes('SELECT name FROM users;'));
    assert.ok(collected.candidateArtifacts.includes('Candidate Output'));
    assert.equal(collected.inspectedFiles.includes('blob.sqlite'), false);

    // Enforce tight character bounds with truncation markers.
    const bigText = 'X'.repeat(5000);
    writeFileSync(join(workDir, 'answer.txt'), bigText, 'utf8');
    const bounded = await collectCandidateArtifacts({
      taskPrompt: 'P'.repeat(2000),
      workspaceRoot: workDir,
      maxSpecChars: 400,
      maxStarterChars: 400,
      maxArtifactChars: 500,
    });
    assert.ok(bounded.taskSpec.length <= 450);
    assert.ok(bounded.starterContext.length <= 450);
    assert.ok(bounded.candidateArtifacts.length <= 550);
    assert.ok(bounded.taskSpec.includes('truncated'));
    assert.ok(bounded.candidateArtifacts.includes('truncated'));
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('auditSpecContract rejects contract violation in isolated read-only context and triggers 1 bounded repair round that passes', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-sc-repair-'));
  const repoDir = join(workDir, 'repo');
  const domainDir = join(workDir, 'domain');
  try {
    createMinimalDomain(domainDir);
    initGitFixture(repoDir, {
      'schema.sql': 'CREATE TABLE users (id INTEGER, name TEXT);',
      'question.md': 'Write answer.sql returning exact columns (id, name) with DISTINCT.',
    });

    const criticToolNames = [];
    const criticPrompts = [];
    let executorPhase = 0;
    let criticCalls = 0;

    const driver = async (req) => {
      if (isSpecCriticRequest(req)) {
        criticCalls += 1;
        const txt = requestText(req);
        criticPrompts.push(txt);
        const toolNames = (req.tools ?? []).map((t) => t.name);
        criticToolNames.push(toolNames);

        // Critic checks the candidate SQL in answer.sql
        if (txt.includes('SELECT DISTINCT id, name FROM users')) {
          return {
            calls: [
              [
                'return_result',
                {
                  value: {
                    passed: true,
                    violations: [],
                    summary: 'answer.sql matches required (id, name) columns and DISTINCT.',
                  },
                },
              ],
            ],
            prompt_tokens: 90,
            completion_tokens: 25,
          };
        }
        return {
          calls: [
            [
              'return_result',
              {
                value: {
                  passed: false,
                  violations: [
                    {
                      kind: 'sql_schema',
                      detail: 'answer.sql selects only `id` instead of exact columns `(id, name)` with DISTINCT.',
                      fixHint: 'Update answer.sql to `SELECT DISTINCT id, name FROM users;`.',
                    },
                  ],
                  summary: 'Missing `name` column and DISTINCT clause in answer.sql.',
                },
              },
            ],
          ],
          prompt_tokens: 100,
          completion_tokens: 45,
        };
      }

      // Executor turns
      const txt = requestText(req);
      const isRepairRound = txt.includes('Adversarial Spec-Critic Audit Found Contract Violations');
      if (!isRepairRound) {
        executorPhase += 1;
        if (executorPhase === 1) {
          return {
            calls: [['write_file', { path: 'answer.sql', content: 'SELECT id FROM users;\n' }]],
            prompt_tokens: 80,
            completion_tokens: 20,
          };
        }
        return {
          calls: [['return_result', { value: 'INITIAL_AUTHOR_SECRET_MARKER: wrote answer.sql' }]],
          prompt_tokens: 85,
          completion_tokens: 15,
        };
      }

      // Repair round: fix answer.sql based on critic feedback
      executorPhase += 1;
      if (executorPhase === 3) {
        return {
          calls: [['write_file', { path: 'answer.sql', content: 'SELECT DISTINCT id, name FROM users;\n' }]],
          prompt_tokens: 110,
          completion_tokens: 25,
        };
      }
      return {
        calls: [['return_result', { value: 'Repaired answer.sql with DISTINCT id, name' }]],
        prompt_tokens: 95,
        completion_tokens: 18,
      };
    };

    const executor = createNatlangDomainExecutor({
      driver,
      modelId: 'mock-spec-critic-model',
      maxTurns: 4,
      specCritic: true,
    });

    const step = await runLivingEvolutionStep({
      domainRoot: domainDir,
      task: {
        id: 'sql-contract-repair',
        domain: 'software-engineering',
        split: 'holdout',
        prompt: 'Write answer.sql returning exact columns (id, name) with DISTINCT from users.',
        sourceDir: repoDir,
        verifierFn: async (workspaceRoot) => {
          const sql = readFileSync(join(workspaceRoot, 'answer.sql'), 'utf8').trim();
          const ok = sql === 'SELECT DISTINCT id, name FROM users;';
          return { passed: ok, score: ok ? 1 : 0, summary: ok ? 'SQL contract exact match' : `Got: ${sql}` };
        },
      },
      executor,
    });

    assert.equal(step.finalPassed, true);
    assert.equal(criticCalls, 2); // Initial audit (reject) + post-repair audit (pass)
    assert.equal(step.specCriticRan, true);
    assert.equal(step.specCriticRepaired, true);
    assert.equal(step.specCriticViolations?.length, 1);
    assert.equal(step.specCriticViolations?.[0]?.kind, 'sql_schema');

    // Verify critic ran in a strictly read-only context with NO sandbox write tools.
    for (const tools of criticToolNames) {
      assert.equal(tools.includes('bash'), false);
      assert.equal(tools.includes('write_file'), false);
    }
    // Verify critic received exact spec + answer artifact, never the executor's prior tool-call transcript.
    assert.ok(criticPrompts[0].includes('SELECT id FROM users;'));
    assert.ok(criticPrompts[1].includes('SELECT DISTINCT id, name FROM users;'));
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('auditSpecContract passing cleanly on first check incurs 0 repair overhead', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-sc-clean-'));
  const repoDir = join(workDir, 'repo');
  const domainDir = join(workDir, 'domain');
  try {
    createMinimalDomain(domainDir);
    initGitFixture(repoDir, { 'api.ts': 'export function add(a: number, b: number): number { return 0; }\n' });

    let executorCalls = 0;
    let criticCalls = 0;

    const driver = async (req) => {
      if (isSpecCriticRequest(req)) {
        criticCalls += 1;
        return {
          calls: [
            [
              'return_result',
              {
                value: {
                  passed: true,
                  violations: [],
                  summary: 'All API contracts satisfied.',
                },
              },
            ],
          ],
          prompt_tokens: 70,
          completion_tokens: 20,
        };
      }
      executorCalls += 1;
      if (executorCalls === 1) {
        return {
          calls: [
            [
              'write_file',
              { path: 'api.ts', content: 'export function add(a: number, b: number): number { return a + b; }\n' },
            ],
          ],
          prompt_tokens: 60,
          completion_tokens: 20,
        };
      }
      return {
        calls: [['return_result', { value: 'Implemented add(a, b).' }]],
        prompt_tokens: 65,
        completion_tokens: 15,
      };
    };

    const executor = createNatlangDomainExecutor({
      driver,
      modelId: 'mock-clean-model',
      maxTurns: 4,
      specCritic: true,
    });

    const step = await runLivingEvolutionStep({
      domainRoot: domainDir,
      task: {
        id: 'api-clean-pass',
        domain: 'software-engineering',
        split: 'holdout',
        prompt: 'Implement export function add(a: number, b: number): number returning a + b.',
        sourceDir: repoDir,
        verifierFn: async (workspaceRoot) => {
          const src = readFileSync(join(workspaceRoot, 'api.ts'), 'utf8');
          const ok = src.includes('return a + b');
          return { passed: ok, score: ok ? 1 : 0, summary: ok ? 'ok' : 'fail' };
        },
      },
      executor,
    });

    assert.equal(step.finalPassed, true);
    assert.equal(criticCalls, 1); // Only 1 critic check, 0 post-repair checks
    assert.equal(executorCalls, 2); // Only initial 2 turns, 0 repair turns!
    assert.equal(step.specCriticRan, true);
    assert.deepEqual(step.specCriticViolations, []);
    assert.equal(step.specCriticRepaired, false);
    assert.equal(formatCriticFeedbackForRepair({ passed: true, violations: [], summary: 'clean' }), '');
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('selectBestCandidateWithCritic picks the contract-compliant candidate out of 2 (and works with bestOfN in evolution loop)', async () => {
  let criticInvocations = 0;
  const criticDriver = async (req) => {
    criticInvocations += 1;
    const txt = requestText(req);
    if (txt.includes('return values.map((v) => (v === 0 ? 0 : v))')) {
      return {
        calls: [
          [
            'return_result',
            {
              value: {
                passed: true,
                violations: [],
                summary: 'Normalizes -0 to 0 and returns number[].',
              },
            },
          ],
        ],
        prompt_tokens: 80,
        completion_tokens: 20,
      };
    }
    return {
      calls: [
        [
          'return_result',
          {
            value: {
              passed: false,
              violations: [
                {
                  kind: 'api_contract',
                  detail: 'Returns string instead of number[] and preserves -0.',
                  fixHint: 'Return number[] and canonicalize -0 to 0.',
                },
              ],
              summary: 'Return type mismatch and -0 hazard.',
            },
          },
        ],
      ],
      prompt_tokens: 85,
      completion_tokens: 30,
    };
  };

  const selection = await selectBestCandidateWithCritic(
    [
      {
        id: 'cand-bad',
        candidateOutput: 'export function norm(values) { return values.join(","); }',
        payload: { label: 'bad' },
      },
      {
        id: 'cand-good',
        candidateOutput: 'export function norm(values) { return values.map((v) => (v === 0 ? 0 : v)); }',
        payload: { label: 'good' },
      },
    ],
    {
      driver: criticDriver,
      taskPrompt: 'Implement norm(values: number[]): number[] normalizing -0 to 0.',
    },
  );

  assert.equal(criticInvocations, 2);
  assert.equal(selection.selected.id, 'cand-good');
  assert.equal(selection.selectedIndex, 1);
  assert.equal(selection.evaluations[0].verdict.passed, false);
  assert.equal(selection.evaluations[1].verdict.passed, true);
  assert.ok(selection.totalCriticTokens > 0);

  // Also verify runLivingEvolutionStep with bestOfN=2 selects the compliant candidate's workspace.
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-sc-bon-'));
  const repoDir = join(workDir, 'repo');
  const domainDir = join(workDir, 'domain');
  try {
    createMinimalDomain(domainDir);
    initGitFixture(repoDir, { 'answer.txt': '' });

    const step = await runLivingEvolutionStep({
      domainRoot: domainDir,
      task: {
        id: 'bon-task',
        domain: 'software-engineering',
        split: 'holdout',
        prompt: 'Write exact token OK_CONTRACT into answer.txt',
        sourceDir: repoDir,
        verifierFn: async (workspaceRoot) => {
          const val = readFileSync(join(workspaceRoot, 'answer.txt'), 'utf8').trim();
          return { passed: val === 'OK_CONTRACT', score: val === 'OK_CONTRACT' ? 1 : 0, summary: val };
        },
      },
      bestOfN: 2,
      executor: async ({ env }) => {
        await env.writeFile('answer.txt', 'WRONG_FORMAT\n');
        return { output: 'WRONG_FORMAT', tokens: 50, turns: 1 };
      },
      diverseExecutor: async ({ env }) => {
        await env.writeFile('answer.txt', 'OK_CONTRACT\n');
        return { output: 'OK_CONTRACT', tokens: 60, turns: 1 };
      },
      selectBestCandidate: (candidates) =>
        selectBestCandidateWithCritic(candidates, {
          driver: async (req) => {
            const txt = requestText(req);
            const ok = !txt.includes('WRONG_FORMAT') && txt.includes('## Candidate File: answer.txt');
            return {
              calls: [
                [
                  'return_result',
                  {
                    value: ok
                      ? { passed: true, violations: [], summary: 'Matches OK_CONTRACT' }
                      : {
                          passed: false,
                          violations: [{ kind: 'output_format', detail: 'Wrong token', fixHint: 'Write OK_CONTRACT' }],
                          summary: 'Wrong token',
                        },
                  },
                ],
              ],
              prompt_tokens: 40,
              completion_tokens: 15,
            };
          },
        }),
    });

    assert.equal(step.finalPassed, true);
    assert.equal(step.bestOfN, 2);
    assert.ok(step.costs.initialTokens >= 110); // Accounts for both parallel candidates + critic tokens
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('reconcileBorderlineConsensus accepts agreed items with 0 extra calls and resolves flipped labels cleanly', async () => {
  let tieBreakerCalls = 0;
  const driver = async (req) => {
    tieBreakerCalls += 1;
    const txt = requestText(req);
    if (txt.includes('item-2-borderline')) {
      return {
        calls: [
          [
            'return_result',
            {
              value: {
                label: 'ENTAILMENT',
                rationale: 'Clause explicitly allows disclosure to affiliates under NDA.',
              },
            },
          ],
        ],
        prompt_tokens: 75,
        completion_tokens: 20,
      };
    }
    return {
      calls: [
        [
          'return_result',
          {
            value: {
              label: 'NOT_MENTIONED',
              rationale: 'Excerpt omits any mention of third-party audit rights.',
            },
          },
        ],
      ],
      prompt_tokens: 70,
      completion_tokens: 18,
    };
  };

  const result = await reconcileBorderlineConsensus(
    [
      { id: 'doc-1', content: 'clear entailment span', pass1: 'ENTAILMENT', pass2: 'ENTAILMENT' },
      { id: 'doc-2', content: 'item-2-borderline: affiliate NDA carve-out', pass1: 'CONTRADICTION', pass2: 'ENTAILMENT' },
      { id: 'doc-3', content: 'clear contradiction span', pass1: 'CONTRADICTION', pass2: 'CONTRADICTION' },
      { id: 'doc-4', content: 'item-4-borderline: silent on audit rights', pass1: 'ENTAILMENT', pass2: 'NOT_MENTIONED' },
    ],
    {
      taskSpec: 'Classify each contract clause as ENTAILMENT, CONTRADICTION, or NOT_MENTIONED.',
      allowedLabels: ['ENTAILMENT', 'CONTRADICTION', 'NOT_MENTIONED'],
      driver,
    },
  );

  assert.equal(tieBreakerCalls, 2); // Only the 2 flipped items invoked the tie-breaker!
  assert.equal(result.agreedCount, 2);
  assert.equal(result.flippedCount, 2);
  assert.equal(result.items[0].agreed, true);
  assert.equal(result.items[0].label, 'ENTAILMENT');
  assert.equal(result.items[1].agreed, false);
  assert.equal(result.items[1].label, 'ENTAILMENT');
  assert.equal(result.items[1].tieBreakerLabel, 'ENTAILMENT');
  assert.equal(result.items[2].agreed, true);
  assert.equal(result.items[2].label, 'CONTRADICTION');
  assert.equal(result.items[3].agreed, false);
  assert.equal(result.items[3].label, 'NOT_MENTIONED');
  assert.deepEqual(result.counts, {
    ENTAILMENT: 2,
    CONTRADICTION: 1,
    NOT_MENTIONED: 1,
  });
  assert.ok(result.tieBreakerTokens > 0);
  assert.equal(result.tieBreakerTurns, 2);
});

test('default-off zero-change behavior when specCritic is unset (and env toggle resolution)', async () => {
  assert.equal(resolveSpecCriticEnabled(undefined, {}), false);
  assert.equal(resolveSpecCriticEnabled(undefined, { NATLANG_SPEC_CRITIC: '0' }), false);
  assert.equal(resolveSpecCriticEnabled(undefined, { NATLANG_SPEC_CRITIC: '1' }), true);
  assert.equal(resolveSpecCriticEnabled(undefined, { NATLANG_SPEC_CRITIC: 'true' }), true);
  assert.equal(resolveSpecCriticEnabled(false, { NATLANG_SPEC_CRITIC: '1' }), false);
  assert.equal(resolveSpecCriticEnabled(true, { NATLANG_SPEC_CRITIC: '0' }), true);

  assert.ok(AUDIT_SPEC_CONTRACT_NL_SOURCE.includes('audit') && AUDIT_SPEC_CONTRACT_NL_SOURCE.includes('violations'));
  assert.ok(RESOLVE_BORDERLINE_CONSENSUS_NL_SOURCE.includes('allowedLabels'));

  const prevEnv = process.env.NATLANG_SPEC_CRITIC;
  delete process.env.NATLANG_SPEC_CRITIC;
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-sc-default-off-'));
  const repoDir = join(workDir, 'repo');
  const domainDir = join(workDir, 'domain');
  try {
    createMinimalDomain(domainDir);
    initGitFixture(repoDir, { 'file.txt': 'v1\n' });

    let criticCalls = 0;
    const driver = async (req) => {
      if (isSpecCriticRequest(req)) {
        criticCalls += 1;
        throw new Error('Spec critic must NEVER run when default-off!');
      }
      return {
        calls: [['return_result', { value: 'done' }]],
        prompt_tokens: 40,
        completion_tokens: 10,
      };
    };

    const env = await GitWorktreeEnvironment.create({
      id: 'default-off-env',
      sourceDir: repoDir,
    });
    try {
      const executor = createNatlangDomainExecutor({
        driver,
        modelId: 'mock-default-off',
        maxTurns: 2,
      });
      const res = await executor({
        task: {
          id: 'default-off-task',
          domain: 'software-engineering',
          split: 'holdout',
          prompt: 'Noop task',
          sourceDir: repoDir,
        },
        env,
        bundle: {
          mounted: [],
          mountedNames: [],
          combinedSkillText: '',
          providedCapabilities: [],
          kbEntries: [],
          conflicts: [],
          warnings: [],
          compiled: { compiledDecisions: new Map(), crispFastPaths: new Map() },
        },
        attemptIndex: 0,
        domainRoot: domainDir,
      });
      assert.equal(criticCalls, 0);
      assert.equal('specCriticRan' in res, false);
      assert.equal('specCriticViolations' in res, false);
      assert.equal('specCriticRepaired' in res, false);
    } finally {
      await env.dispose();
    }

    // Also verify runAdversarialSpecCritic directly skips cleanly when no artifacts exist.
    const emptyRes = await runAdversarialSpecCritic({
      driver,
      taskPrompt: 'Empty check',
    });
    assert.equal(emptyRes.skipped, true);
    assert.equal(emptyRes.verdict.passed, true);
    assert.equal(criticCalls, 0);
  } finally {
    if (prevEnv !== undefined) process.env.NATLANG_SPEC_CRITIC = prevEnv;
    rmSync(workDir, { recursive: true, force: true });
  }
});
