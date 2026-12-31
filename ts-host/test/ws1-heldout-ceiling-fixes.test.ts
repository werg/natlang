import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import module from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// Map relative `.js` specifiers to `.ts` sources so Node 24 runs directly against `src/` without `npm run build`.
module.registerHooks({
  resolve(specifier, context, nextResolve) {
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && specifier.endsWith('.js') && context.parentURL) {
      const tsUrl = new URL(specifier.slice(0, -3) + '.ts', context.parentURL);
      if (existsSync(fileURLToPath(tsUrl))) {
        return { url: tsUrl.href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

const REPO_ROOT = resolve(import.meta.dirname, '..', '..');

const { NativeToolAgent, extractPseudoCompactNote, registerNativeAgentHooks } = await import('../src/native/agent.ts');
const { createNatlangRuntime } = await import('../src/platform/node.ts');
const { defineNatlang } = await import('../src/runtime/callable.ts');
const { moduleInstance } = await import('../src/runtime/modules.ts');
const { createNatlangDomainExecutor, loadMountedDomainProcedures, validateDomainTypeScriptSource } = await import('../src/evolution/agent-runner.ts');
const { checkLessonGraduationHygiene, consolidateDomainWorkspace, runLivingEvolutionStep } = await import('../src/evolution/loop.ts');
const { collectCandidateArtifacts, detectJsNegativeZeroRisks, extractDoctestReturnContracts, runAdversarialSpecCritic } = await import('../src/evolution/spec-critic.ts');
const { checkKbLessonHygiene, curateProjectKbCrisp, openProjectKb } = await import('../src/memory/project-kb.ts');
const { discoverDomainPackages, mountDomainPackages } = await import('../src/package/domain-packages.ts');
const { GitWorktreeEnvironment } = await import('../src/environments/git-worktree.ts');
const { evolveCommand } = await import('../src/cli/evolve.ts');
const { checkProject, nodeProjectFiles } = await import('../src/compiler/node-project.ts');
const { checkDomainAndPackages } = await import('../src/compiler/project.ts');

function initGitFixture(dir: string, files: Record<string, string>): void {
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

function makeEmptyDomain(root: string) {
  mkdirSync(join(root, 'kernel'), { recursive: true });
  mkdirSync(join(root, 'packages'), { recursive: true });
  writeFileSync(
    join(root, 'natlang.json'),
    JSON.stringify({ schema: 'natlang.package/v2', name: 'test-domain', version: '0.1.0', include: [] }, null, 2),
    'utf8',
  );
  return mountDomainPackages(root, [], { domain: 'test-domain' });
}

async function runNativeLoop(
  replies: (index: number, req: Record<string, unknown>) => Record<string, unknown>,
  options: Record<string, unknown> = {},
) {
  const requests: Record<string, unknown>[] = [];
  const { buildCompactionAnchor, onCompaction, returnResultGuard, ...modelOpts } = options;
  const rt = createNatlangRuntime({
    model: {
      driver: (request) => {
        const cloned = structuredClone(request) as unknown as Record<string, unknown>;
        requests.push(cloned);
        return Promise.resolve(replies(requests.length, cloned) as never);
      },
      id: 'ws1-mock',
      ...modelOpts,
    } as never,
    services: {},
    calls: false,
  });
  if (buildCompactionAnchor || onCompaction || returnResultGuard) {
    registerNativeAgentHooks(rt, {
      ...(buildCompactionAnchor ? { buildCompactionAnchor: buildCompactionAnchor as () => string | null } : {}),
      ...(onCompaction ? { onCompaction: onCompaction as () => void } : {}),
      ...(returnResultGuard ? { returnResultGuard: returnResultGuard as () => string | null } : {}),
    });
  }
  const fn = defineNatlang('---\nargs: {}\nreturns: number\n---\nReturn one.\n', { name: 'ws1Solve' }) as () => Promise<number>;
  try {
    const value = await rt.run(() => fn());
    return { ok: true as const, value, error: '', requests };
  } catch (err) {
    return { ok: false as const, value: undefined, error: err instanceof Error ? err.message : String(err), requests };
  } finally {
    rt.close();
  }
}

test('1. Repetition drop, sampling escalation, thinking=false after 2 truncated turns, attempt-4 cap, and forced compaction pseudo-call', async () => {
  const loopUnit = 'The user wants me to implement the House class.\n\n';
  const degenerateReasoning = 'Initial plan.\n' + loopUnit.repeat(80);
  const { ok, error, requests } = await runNativeLoop(
    (_index) => ({
      calls: [],
      text: '',
      reasoning: degenerateReasoning,
      truncated: true,
      completion_tokens: 4096,
      raw_response: { choices: [{ finish_reason: 'length', message: { content: '', reasoning_content: degenerateReasoning } }] },
    }),
    { maxTurns: 10, temperature: 0.1 },
  );
  assert.equal(ok, false);
  assert.match(error, /model_incomplete: truncated_without_action/);
  assert.equal(requests.length, 4, 'must quiesce cleanly on attempt 4');
  // Turn 2 must drop looping reasoning_content and escalate temperature + top_p.
  const msgs2 = requests[1]!.messages as Array<Record<string, unknown>>;
  assert.equal(msgs2.at(-2)?.reasoning_content, undefined, 'looping reasoning_content must be dropped');
  assert.ok(Number(requests[1]!.temperature) >= 0.4);
  assert.equal(requests[1]!.top_p, 0.95);
  assert.equal(requests[1]!.thinking, undefined);
  // Turn 3 (after 2 consecutive truncated turns) must set thinking: false.
  assert.equal(requests[2]!.thinking, false);
  assert.equal(requests[3]!.thinking, false);

  // Pseudo-call compaction note extraction (complete and truncated).
  assert.equal(extractPseudoCompactNote('compact_history({"note": "Checked schema."})'), 'Checked schema.');
  assert.equal(extractPseudoCompactNote('compact_history{"note": "Halfway through'), 'Halfway through');

  // Forced compaction turn with truncated plain-text pseudo-call immediately compacts & pins note + anchor.
  let forcedCompactTurnIdx = -1;
  const compRun = await runNativeLoop(
    (index, req) => {
      if (req.tool_choice === 'required' && forcedCompactTurnIdx < 0) {
        forcedCompactTurnIdx = index;
        return {
          calls: [],
          text: 'compact_history{"note": "Loaded large string, ready to finish',
          truncated: true,
          completion_tokens: 10,
        };
      }
      if (forcedCompactTurnIdx > 0) {
        return { calls: [['return_result', { status: 'success', value: 1 }]], completion_tokens: 1 };
      }
      return {
        calls: [['eval', { code: `const s_${index} = '${'A'.repeat(2400)}'; s_${index};` }]],
        prompt_tokens: 900,
        completion_tokens: 10,
      };
    },
    {
      maxTurns: 8,
      contextTokens: 1024,
      buildCompactionAnchor: () => '[Workspace state: modified/written=none; still untouched/TODO: answer.sql(missing/TODO)]',
    },
  );
  assert.equal(compRun.value, 1);
  assert.ok(forcedCompactTurnIdx > 0, 'forced compaction turn must have triggered');
  const postCompactMsgs = compRun.requests[forcedCompactTurnIdx]!.messages as Array<Record<string, unknown>>;
  const pinnedMsg = postCompactMsgs.find(
    (m) => m.role === 'user' && typeof m.content === 'string' && m.content.includes('Loaded large string, ready to finish'),
  );
  assert.ok(pinnedMsg, 'pseudo-call note must be pinned on truncated forced compaction turn');
  assert.ok(String(pinnedMsg!.content).includes('[Workspace state:'), 'anchor must be baked into pinned note once');
});

test('2. Eval-only helper redirect and nested read_code(...) 1-sentence errors', async () => {
  const { value, requests } = await runNativeLoop(
    (index) => {
      if (index === 1) return { calls: [['searchOutput', { id: 'out_1', pattern: 'foo' }]], completion_tokens: 5 };
      if (index === 2) return { calls: [['read_code', { name: 'read_code("myHelper")' }]], completion_tokens: 5 };
      return { calls: [['return_result', { status: 'success', value: 1 }]], completion_tokens: 2 };
    },
    { maxTurns: 6 },
  );
  assert.equal(value, 1);
  const afterSearch = JSON.stringify((requests[1]!.messages as Array<Record<string, unknown>>).at(-1));
  assert.match(afterSearch, /eval-only helper.*env\.searchOutput/);
  const afterReadCode = JSON.stringify((requests[2]!.messages as Array<Record<string, unknown>>).at(-1));
  assert.match(afterReadCode, /bare symbol name.*\\?"myHelper\\?".*read_code/i);
});

test('3. Oolong 1-call classifyContextRecords with half-split retry, exact ID check, consensus, and readout:json', async () => {
  const koRoot = join(REPO_ROOT, 'domains', 'knowledge-operations');
  const koBundle = mountDomainPackages(koRoot, ['long-context-aggregation'], { domain: 'knowledge-operations' });
  const koLoaded = loadMountedDomainProcedures(koRoot, koBundle);
  assert.deepEqual(koLoaded.warnings, []);
  const nlSrc = readFileSync(join(koRoot, 'packages', 'long-context-aggregation', 'classifyRecordBatch.nl'), 'utf8');
  assert.match(nlSrc, /^readout:\s*json$/m);

  const rt = createNatlangRuntime({ model: { driver: async () => ({ text: '{}' }), id: 'mock' }, programRoot: koRoot, calls: false });
  try {
    const chunkMod = (await rt.run(() => moduleInstance(rt.platform, koLoaded.codebase.chunkRecords!, koLoaded.codebase))) as Record<string, (...args: unknown[]) => unknown>;
    const lines = Array.from({ length: 20 }, (_, i) => `Date: 2026-01-${String(i + 1).padStart(2, '0')} || User: u${i} || Instance: Item ${i + 1}`).join('\n');
    const loaded = (await chunkMod.loadAndBatchContext!(lines)) as { batches: unknown[][] };
    assert.ok(loaded.batches.every((b) => b.length <= 16), 'default maxItemsPerBatch must be <= 16');

    let calls = 0;
    const summary = (await chunkMod.classifyContextRecords!(
      lines,
      'Classify each item as even or odd',
      ['even', 'odd'],
      {
        concurrency: 2,
        consensus: true,
        reconcileConsensus: async (items: Array<{ id: string; pass1: string; pass2: string }>) => ({
          items: items.map((it) => ({ id: it.id, label: Number(it.id) % 2 === 0 ? 'even' : 'odd' })),
        }),
        classifyBatch: async (_inst: string, _labelsJson: string, recordsJson: string) => {
          calls += 1;
          const batch = JSON.parse(recordsJson) as Array<{ id: string; text: string }>;
          // Force a mismatched batch on large batch to exercise binary half-splitting!
          if (batch.length > 8) return { results: batch.slice(0, 1).map((r) => ({ id: r.id, label: 'even' })) };
          return {
            results: batch.map((r) => ({
              id: r.id,
              label: Number(r.id) % 2 === 0 ? 'even' : 'odd',
            })),
          };
        },
      },
    )) as { totalRecords: number; counts: Record<string, number>; ranked: Array<{ label: string; count: number }>; labelsById: Record<string, string> };

    assert.equal(summary.totalRecords, 20);
    assert.equal(Object.keys(summary.labelsById).length, 20);
    assert.equal(summary.counts.even, 10);
    assert.equal(summary.counts.odd, 10);
    assert.ok(calls >= 4, 'binary half-split must recover mismatched batch');

    // Protocol rejection storm guard: repeated json-readout-invalid errors must stay bounded instead of recursing to size 1.
    let stormCalls = 0;
    await assert.rejects(
      () =>
        chunkMod.classifyContextRecords!(
          lines,
          'Classify each item as even or odd',
          ['even', 'odd'],
          {
            concurrency: 2,
            classifyBatch: async () => {
              stormCalls += 1;
              throw new Error('json-readout-invalid: reply must be a single complete JSON value with no tool calls');
            },
          },
        ) as Promise<unknown>,
      /json-readout-invalid|subcall budget exhausted/,
    );
    assert.ok(stormCalls <= 16, `expected bounded protocol-error retries (<=16), got ${stormCalls}`);
  } finally {
    rt.close();
  }
});

test('4. SQL auto-check (empty_result + all_null_column), bash deliverable auto-check, 1-shot return_result guard, loop-breaker off-by-one, git read-only, cd /app hint, KV-stable anchor, PM scope, and loop autoChecks forwarding', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-ws1-exec-'));
  const repoDir = join(workDir, 'repo');
  const domainDir = join(workDir, 'domain');
  initGitFixture(repoDir, { 'notes.txt': 'hello\n' });
  execFileSync('sqlite3', [
    join(repoDir, 'data.sqlite'),
    'CREATE TABLE items (id INTEGER, val TEXT); INSERT INTO items VALUES (1, NULL), (2, NULL);',
  ]);
  const bundle = makeEmptyDomain(domainDir);
  const env = await GitWorktreeEnvironment.create({ id: 'ws1-exec', sourceDir: repoDir });

  try {
    let step = 0;
    const seenToolOutputs: string[] = [];
    const seenPmScopes: unknown[] = [];
    const seenMessagesPerTurn: Array<Array<Record<string, unknown>>> = [];
    const executor = createNatlangDomainExecutor({
      modelId: 'mock-ws1',
      maxTurns: 20,
      driver: async (req) => {
        seenPmScopes.push((req as Record<string, unknown>).x_natlang_position_memory_scope);
        seenMessagesPerTurn.push(structuredClone(req.messages) as Array<Record<string, unknown>>);
        const last = (req.messages as Array<Record<string, unknown>>).at(-1);
        if (last?.role === 'tool') seenToolOutputs.push(String(last.content ?? ''));
        step += 1;
        // 1. cd /app error hint
        if (step === 1) return { calls: [['bash', { command: 'cd /app && ls' }]], prompt_tokens: 10, completion_tokens: 5 };
        // 2-4. Loop-breaker off-by-one: 3 identical non-read-only commands must trip on 3rd (not 4th)!
        if (step === 2) return { calls: [['bash', { command: 'python3 -c "print(123)"' }]], prompt_tokens: 10, completion_tokens: 5 };
        if (step === 3) return { calls: [['bash', { command: 'python3 -c "print(123)"' }]], prompt_tokens: 10, completion_tokens: 5 };
        if (step === 4) return { calls: [['bash', { command: 'python3 -c "print(123)"' }]], prompt_tokens: 10, completion_tokens: 5 };
        // 5-7. Read-only git status repeated 3 times must also trip loop breaker (classified read-only)
        if (step === 5) return { calls: [['bash', { command: 'git status --short' }]], prompt_tokens: 10, completion_tokens: 5 };
        if (step === 6) return { calls: [['bash', { command: 'git status --short' }]], prompt_tokens: 10, completion_tokens: 5 };
        if (step === 7) return { calls: [['bash', { command: 'git status --short' }]], prompt_tokens: 10, completion_tokens: 5 };
        // 8. bash-written answer.sql with all_null_column gets auto-checked!
        if (step === 8) {
          return {
            calls: [['bash', { command: `printf 'SELECT val FROM items;\\n' > answer.sql` }]],
            prompt_tokens: 10,
            completion_tokens: 5,
          };
        }
        // 9. First return_result MUST be rejected ONCE by return_result guard because answer.sql has all_null_column
        if (step === 9) return { calls: [['return_result', { status: 'success', value: 'first try' }]], prompt_tokens: 10, completion_tokens: 5 };
        // 10. Write empty-result SQL -> triggers empty_result and bumps deliverable version
        if (step === 10) {
          return {
            calls: [['write_file', { path: 'answer.sql', content: 'SELECT id FROM items WHERE id = 999;\n' }]],
            prompt_tokens: 10,
            completion_tokens: 5,
          };
        }
        // 11. Manual compact_history -> pins anchor ONCE
        if (step === 11) {
          return { calls: [['compact_history', { note: 'Checked empty result.' }]], prompt_tokens: 10, completion_tokens: 5 };
        }
        // 12. Return_result guarded ONCE for the new empty_result version
        if (step === 12) return { calls: [['return_result', { status: 'success', value: 'insist 1' }]], prompt_tokens: 10, completion_tokens: 5 };
        // 13. Second explicit return_result for same version succeeds (never deadlocks)
        return { calls: [['return_result', { status: 'success', value: 'insist 2' }]], prompt_tokens: 10, completion_tokens: 5 };
      },
    });

    const stepRes = await runLivingEvolutionStep({
      domainRoot: domainDir,
      task: {
        id: 't-ws1-sql',
        domain: 'data-analytics',
        split: 'held_eval',
        prompt: 'Write SQL to answer.sql',
        sourceDir: repoDir,
        verifierFn: async () => ({ passed: true, score: 1, summary: 'ok' }),
      },
      executor,
    });

    const joined = seenToolOutputs.join('\n');
    assert.match(joined, /current working directory is already the workspace root/i);
    assert.match(joined, /Loop detected:.*python3 -c/, 'non-read-only command must trip on 3rd repeat');
    assert.match(joined, /Loop detected:.*git status/, 'read-only git status must trip on 3rd repeat');
    assert.match(joined, /all_null_column.*val/, 'bash-written answer.sql must flag all_null_column');
    assert.match(joined, /empty_result/, '0-row SQL must flag empty_result');
    assert.match(joined, /Unresolved \[auto-check\] issue in answer\.sql/, 'return_result guard must reject once');
    assert.ok(Array.isArray(seenPmScopes[0]) && (seenPmScopes[0] as string[]).includes('domain:data-analytics'), 'x_natlang_position_memory_scope must be threaded');
    assert.ok(stepRes.autoChecks && stepRes.autoChecks['answer.sql']?.includes('empty_result'), 'loop.ts must forward autoChecks into EvolutionStepResult');

    // Verify compaction anchor was pinned inside the compaction user message and did NOT mutate later tool messages.
    const postCompactTurn = seenMessagesPerTurn[11]!;
    const pinnedIdx = postCompactTurn.findIndex(
      (m) => m.role === 'user' && typeof m.content === 'string' && m.content.includes('[Workspace state:'),
    );
    assert.ok(pinnedIdx >= 0, 'anchor must be in pinned compaction note');
    const laterTurn = seenMessagesPerTurn[12]!;
    assert.equal(laterTurn[pinnedIdx]?.content, postCompactTurn[pinnedIdx]?.content, 'pinned note prefix stays identical');
    assert.equal(String(laterTurn.at(-1)?.content ?? '').includes('[Workspace state:'), false, 'later tool messages must never be mutated with anchor');
  } finally {
    await env.dispose();
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('5. inspectSqliteSchemaCompact (1 command), polyglotBuildTest smoke helpers, and spec-critic pre-checks + thinking:false', async () => {
  // 5a. inspectSqliteSchemaCompact runs in 1 shell command
  const daRoot = join(REPO_ROOT, 'domains', 'data-analytics');
  const daBundle = mountDomainPackages(daRoot, ['sql-sqlite-analytics'], { domain: 'data-analytics' });
  const daLoaded = loadMountedDomainProcedures(daRoot, daBundle);
  assert.deepEqual(daLoaded.warnings, []);
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-ws1-helpers-'));
  try {
    const dbPath = join(workDir, 'test.sqlite');
    execFileSync('sqlite3', [dbPath, 'CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE orders (id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id));']);
    const rt = createNatlangRuntime({ model: { driver: async () => ({ text: 'ok' }), id: 'mock' }, programRoot: daRoot, calls: false });
    try {
      const sv = (await rt.run(() => moduleInstance(rt.platform, daLoaded.codebase.sqliteVerifier!, daLoaded.codebase))) as Record<string, (...args: unknown[]) => unknown>;
      let shellCalls = 0;
      const sh = async (cmd: string) => {
        shellCalls += 1;
        const out = execFileSync('bash', ['-lc', cmd], { cwd: workDir, encoding: 'utf8' });
        return { exitCode: 0, stdout: out, stderr: '' };
      };
      const compact = (await sv.inspectSqliteSchemaCompact!(sh, 'test.sqlite')) as { tables: Array<{ name: string; foreignKeys: string[] }>; summaryText: string };
      assert.equal(shellCalls, 1, 'inspectSqliteSchemaCompact must execute in 1 shell command');
      assert.equal(compact.tables.length, 2);
      assert.ok(compact.summaryText.includes('user_id->users.id'));
    } finally {
      rt.close();
    }

    // 5b. polyglotBuildTest imports real compressOutput + workspace-relative smoke helpers
    const seRoot = join(REPO_ROOT, 'domains', 'software-engineering');
    const pbtSrc = readFileSync(join(seRoot, 'packages', 'polyglot-build-test', 'polyglotBuildTest.ts'), 'utf8');
    assert.match(pbtSrc, /^import \{ compressOutput \} from '@natlang\/node';/m);
    const seBundle = mountDomainPackages(seRoot, ['polyglot-build-test'], { domain: 'software-engineering' });
    const seLoaded = loadMountedDomainProcedures(seRoot, seBundle);
    assert.deepEqual(seLoaded.warnings, []);
    const seRt = createNatlangRuntime({ model: { driver: async () => ({ text: 'ok' }), id: 'mock' }, programRoot: seRoot, calls: false });
    try {
      const pbt = (await seRt.run(() => moduleInstance(seRt.platform, seLoaded.codebase.polyglotBuildTest!, seLoaded.codebase))) as Record<string, (...args: unknown[]) => unknown>;
      writeFileSync(join(workDir, 'sol.py'), 'def add(a, b): return a + b\n');
      writeFileSync(join(workDir, 'sol.mjs'), 'export const dbl = (x) => x * 2;\n');
      writeFileSync(join(workDir, 'sol.cpp'), 'int sq(int x) { return x * x; }\n');
      const sh = async (cmd: string) => {
        try {
          const out = execFileSync('bash', ['-lc', cmd], { cwd: workDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
          return { exitCode: 0, stdout: out, stderr: '' };
        } catch (err) {
          const e = err as { status?: number; stdout?: Buffer; stderr?: Buffer };
          return { exitCode: e.status ?? 1, stdout: String(e.stdout ?? ''), stderr: String(e.stderr ?? '') };
        }
      };
      const pyOk = (await pbt.runPythonSmoke!(sh, 'sol.py', 'import sol; assert sol.add(2, 3) == 5')) as { ok: boolean };
      assert.equal(pyOk.ok, true);
      const jsOk = (await pbt.runNodeEsmSmoke!(sh, 'sol.mjs', 'import { dbl } from "./sol.mjs"; if (dbl(4) !== 8) process.exit(1);')) as { ok: boolean };
      assert.equal(jsOk.ok, true);
      const cppOk = (await pbt.compileAndRunCppSmoke!(sh, ['sol.cpp'], {
        driverCode: '#include <cassert>\nint sq(int);\nint main(){ assert(sq(5)==25); return 0; }\n',
      })) as { ok: boolean };
      assert.equal(cppOk.ok, true);
      assert.equal(existsSync(join(workDir, '.scratch', 'cpp_smoke_bin')), false, 'scratch binary must be cleaned up');
    } finally {
      seRt.close();
    }

    // 5c. spec-critic crisp pre-checks (-0 getter, doctest return type, SQL dry-run NULL/cols) & thinking: false
    const jsRisks = detectJsNegativeZeroRisks('complex.js', 'export class C { get conj() { return new C(this.r, -this.i); } }');
    assert.equal(jsRisks.length, 1);
    const doctests = extractDoctestReturnContracts('Example:\n>>> solve([1, 2])\n[(1, 2)]\n');
    assert.ok(doctests.some((d) => d.includes('list[tuple]')));

    const scDir = join(workDir, 'sc');
    initGitFixture(scDir, {
      'prompt.md': 'Implement solve.\n>>> solve([1])\n[(1, 1)]\n',
      'complex.js': 'export class C { get conj() { return new C(this.r, -this.i); } }\n',
    });
    execFileSync('sqlite3', [join(scDir, 'db.sqlite'), 'CREATE TABLE t (a INTEGER, b TEXT); INSERT INTO t VALUES (1, NULL);']);
    writeFileSync(join(scDir, 'answer.sql'), 'SELECT a, b FROM t;\n');
    const collected = await collectCandidateArtifacts({
      workspaceRoot: scDir,
      editedFiles: ['complex.js', 'answer.sql'],
    });
    assert.ok(collected.candidateArtifacts.includes('pre-check:js_negative_zero'));
    assert.ok(collected.candidateArtifacts.includes('pre-check:doctest_contract'));
    assert.ok(collected.candidateArtifacts.includes('all_null_column:b'));

    let sawCriticThinking: unknown;
    let sawCriticMaxTokens: unknown;
    await runAdversarialSpecCritic({
      artifacts: collected,
      driver: async (req) => {
        sawCriticThinking = req.thinking;
        sawCriticMaxTokens = req.max_tokens;
        return { calls: [['return_result', { status: 'success', value: { passed: true, violations: [], summary: 'ok' } }]], completion_tokens: 10 };
      },
    });
    assert.equal(sawCriticThinking, false, 'spec-critic call must pass thinking: false');
    assert.ok(typeof sawCriticMaxTokens === 'number' && sawCriticMaxTokens <= 1024);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('6. KB hygiene/graduation fail-closed checks, promote skips KB on code rejection, and all 4 live domains are clean', async () => {
  // 6a. Hygiene blocks single-task diaries, /app/ paths, and spoilers in curateProjectKbCrisp
  for (const polluted of [
    'Long-context structured aggregation (support_tickets, ~48039 tokens, group_argmax): Read `question — Filtered all 609 records in context.txt.',
    'Cross-file caller tracing (cross_file_callers): write answer.json without repo/ prefix.',
    'Write output to /app/answer.txt after inspecting service_telemetry logs.',
    'NDA audit: nda-17 — span 27 \'may not be copied\' is a carve-out.',
  ]) {
    assert.equal(checkKbLessonHygiene(polluted).ok, false, `must reject polluted text: ${polluted}`);
    assert.equal(checkLessonGraduationHygiene(polluted).ok, false);
    const dec = curateProjectKbCrisp({ candidate: { scope: 'domain:test', text: polluted }, existingMatches: [] });
    assert.equal(dec.action, 'SKIP');
  }

  // 6b. consolidateDomainWorkspace fails closed when distinctSourceGroups.size === 0 (unless minDistinctSourceGroups === 0)
  const tmp = mkdtempSync(join(tmpdir(), 'natlang-ws1-kb-'));
  try {
    const dom = join(tmp, 'dom');
    makeEmptyDomain(dom);
    const kb = openProjectKb(dom);
    const noGrp = kb.curate({
      action: 'ADD_NEW',
      scope: 'domain:test-domain',
      kind: 'repair',
      text: 'Verify exact numeric precision and column order before finalizing tabular outputs.',
      taskIds: ['t1', 't2', 't3'],
      sourceGroups: [],
    });
    kb.recordOutcomesBatch([
      { recordId: noGrp.recordId, lift: 0.5 },
      { recordId: noGrp.recordId, lift: 0.5 },
      { recordId: noGrp.recordId, lift: 0.5 },
      { recordId: noGrp.recordId, lift: 0.5 },
    ]);
    const blocked = consolidateDomainWorkspace(dom, { domain: 'test-domain' });
    assert.equal(blocked.graduated.length, 0, 'empty sourceGroups must fail closed under default minDistinctSourceGroups=2');
    const explicitZero = consolidateDomainWorkspace(dom, { domain: 'test-domain', minDistinctSourceGroups: 0 });
    assert.equal(explicitZero.graduated.length, 1, 'minDistinctSourceGroups=0 explicitly opts out');

    // 6c. evolve promote skips KB promotion when codeRejectedReason fails
    const src = join(tmp, 'src');
    const dst = join(tmp, 'dst');
    makeEmptyDomain(src);
    makeEmptyDomain(dst);
    mkdirSync(join(src, 'packages', 'bad-stub'), { recursive: true });
    writeFileSync(
      join(src, 'packages', 'bad-stub', 'natlang.json'),
      JSON.stringify({ schema: 'natlang.package/v2', name: 'bad-stub', version: '0.1.0', include: ['SKILL.md'], domainPackage: { domain: 'test-domain', provides: ['bad'], skill: 'SKILL.md' } }),
    );
    writeFileSync(join(src, 'packages', 'bad-stub', 'SKILL.md'), '# short\n');
    openProjectKb(src).curate({
      action: 'ADD_NEW',
      scope: 'domain:test-domain',
      kind: 'repair',
      text: 'Always check exit codes after running test suites before concluding.',
      taskIds: ['t1'],
      sourceGroups: ['g1'],
    });
    const logs: string[] = [];
    const origWrite = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: unknown) => {
      const s = String(chunk);
      if (s.trimStart().startsWith('{')) logs.push(s);
      return true;
    }) as typeof process.stdout.write;
    try {
      await evolveCommand(['promote', src, '--into', dst, '--json']);
    } finally {
      process.stdout.write = origWrite;
    }
    const report = JSON.parse(logs.at(-1) ?? '{}');
    assert.ok(report.codeRejectedReason, 'empty stub must trigger codeRejectedReason');
    assert.equal(openProjectKb(dst).list().length, 0, 'KB promotion must be skipped when codeRejectedReason fails');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  // 6d. All 4 live domains pass checkDomainAndPackages, validateDomainTypeScriptSource, and KB hygiene cleanly
  for (const dom of ['software-engineering', 'data-analytics', 'knowledge-operations', 'legal-evidence']) {
    const domRoot = join(REPO_ROOT, 'domains', dom);
    const pkgs = discoverDomainPackages(domRoot);
    const bundle = mountDomainPackages(domRoot, pkgs.map((p) => p.id), { domain: dom });
    const loaded = loadMountedDomainProcedures(domRoot, bundle);
    assert.deepEqual(loaded.warnings, [], `${dom} loadMountedDomainProcedures warnings`);
    const check = checkDomainAndPackages(domRoot, {
      files: nodeProjectFiles,
      write: false,
      checkRoot: (dir) => checkProject(dir, { write: false, validateDomainPackages: false }),
    });
    assert.equal(check.ok, true, `${dom} checkDomainAndPackages: ${JSON.stringify(check.diagnostics)}`);
    for (const pkg of pkgs) {
      for (const f of readdirSync(pkg.root)) {
        if (!f.endsWith('.ts') || f.endsWith('.d.ts') || f.endsWith('.d.nl.ts')) continue;
        const v = validateDomainTypeScriptSource(`packages/${pkg.id}/${f}`, readFileSync(join(pkg.root, f), 'utf8'));
        assert.equal(v.ok, true, `${dom}/${pkg.id}/${f}: ${JSON.stringify(v.errors)}`);
      }
    }
    const kbData = JSON.parse(readFileSync(join(domRoot, '.natlang', 'kb', 'store.json'), 'utf8')) as { entries: Array<{ recordId: string; text: string }> };
    const polluted = kbData.entries.filter((e) => !checkKbLessonHygiene(e.text).ok);
    assert.equal(polluted.length, 0, `${dom} store.json still has polluted entries: ${polluted.slice(0, 5).map((e) => e.recordId).join(', ')}`);
  }
});
