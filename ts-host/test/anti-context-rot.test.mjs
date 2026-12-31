import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { NativeToolAgent, summarizeElidedTurns } from '../dist/native/agent.js';
import { session as open } from './support/natlang.mjs';
import { createNatlangDomainExecutor, loadMountedDomainProcedures } from '../dist/evolution/index.js';
import { GitWorktreeEnvironment } from '../dist/environments/index.js';
import { createNatlangRuntime } from '../dist/platform/node.js';
import { discoverDomainPackages, mountDomainPackages } from '../dist/package/domain-packages.js';
import { moduleInstance } from '../dist/runtime/modules.js';

const promptOf = (request) =>
  Math.round((JSON.stringify(request.messages).length + JSON.stringify(request.tools).length) / 4);
const isCompactTurn = (request) =>
  request.tool_choice === 'required' && /near its context limit/.test(String(request.messages.at(-1)?.content ?? ''));

async function loadDomainHelper(domainName, pkgIds, exportName) {
  const domainRoot = resolve('domains', domainName);
  const bundle = mountDomainPackages(domainRoot, pkgIds, { domain: domainName });
  const loaded = loadMountedDomainProcedures(domainRoot, bundle);
  const item = loaded.codebase[exportName];
  assert.ok(item && item.kind === 'module', `Expected module "${exportName}" in ${domainName} codebase`);
  const rt = createNatlangRuntime({
    model: { driver: async () => ({ text: 'ok' }), id: 'mock' },
    programRoot: domainRoot,
    calls: false,
  });
  const mod = await rt.run(() => moduleInstance(rt.platform, item, loaded.codebase));
  return { mod, rt, bundle, domainRoot };
}

test('summarizeElidedTurns builds a bounded, deduplicated digest with error markers', () => {
  const messages = [
    { role: 'system', content: 'sys' },
    { role: 'user', content: 'task' },
    {
      role: 'assistant',
      content: '',
      tool_calls: [{ id: 'c1', type: 'function', function: { name: 'read_file', arguments: '{"path":"question.md"}' } }],
    },
    { role: 'tool', tool_call_id: 'c1', content: 'question body' },
    {
      role: 'assistant',
      content: '',
      tool_calls: [{ id: 'c2', type: 'function', function: { name: 'eval', arguments: '{"code":"// comment\\nconst x = 1;"}' } }],
    },
    { role: 'tool', tool_call_id: 'c2', content: '1' },
    {
      role: 'assistant',
      content: '',
      tool_calls: [{ id: 'c3', type: 'function', function: { name: 'eval', arguments: '{"code":"const x = 1;"}' } }],
    },
    { role: 'tool', tool_call_id: 'c3', content: '1' },
    {
      role: 'assistant',
      content: '',
      tool_calls: [{ id: 'c4', type: 'function', function: { name: 'bash', arguments: '{"command":"python3 bad.py"}' } }],
    },
    { role: 'tool', tool_call_id: 'c4', content: '{"exitCode":1,"stderr":"boom"}' },
    // Latest exchange (kept by collapseHistory)
    {
      role: 'assistant',
      content: '',
      tool_calls: [{ id: 'c5', type: 'function', function: { name: 'read_file', arguments: '{"path":"last.txt"}' } }],
    },
    { role: 'tool', tool_call_id: 'c5', content: 'last' },
  ];
  const digest = summarizeElidedTurns(messages, 2);
  assert.ok(digest, 'expected non-null digest');
  assert.match(digest, /^\[Elided actions digest \(4 calls\): /);
  assert.match(digest, /read_file\(question\.md\)/);
  assert.match(digest, /eval\(const x = 1;\) x2/);
  assert.match(digest, /bash\(python3 bad\.py\):ERR/);
  assert.equal(digest.includes('last.txt'), false, 'latest exchange is not elided');
});

test('proactive compaction fires with intact history (no same-turn blindside auto-collapse)', async () => {
  const { session, runtime } = open({ type: '() => number', instructions: 'Count up cleanly.' });
  let turn = 0;
  let sawIntactHistoryOnCompact = 0;
  const driver = (request) => {
    turn++;
    const p = promptOf(request);
    if (isCompactTurn(request)) {
      // History MUST still contain multiple turns (> 4 messages after opening) when compact_history is requested.
      if (request.messages.length > 6) sawIntactHistoryOnCompact++;
      return { calls: [['compact_history', { note: `Progress update at turn ${turn}: completed step ${turn}.` }]], prompt_tokens: p };
    }
    if (turn < 16) {
      return { calls: [['eval', { code: `console.log('k'.repeat(1600) + ' step_${turn}'); ${turn}` }]], prompt_tokens: p };
    }
    return { calls: [['return_result', { status: 'success', value: turn }]], prompt_tokens: p };
  };
  await new NativeToolAgent(driver, { contextTokens: 8192, maxTurns: 30 }).run(session);
  const compactionEvents = runtime.trace.events.filter((ev) => ev.kind === 'compaction');
  assert.equal(session.completed, true);
  assert.ok(sawIntactHistoryOnCompact >= 2, `expected >=2 proactive compactions with intact history, saw ${sawIntactHistoryOnCompact}`);
  const sameTurnAutoAndManual = compactionEvents.some(
    (ev, idx) =>
      ev.note === null &&
      compactionEvents.slice(idx + 1).some((later) => later.turn === ev.turn && later.note !== null),
  );
  assert.equal(sameTurnAutoAndManual, false, 'emergency auto-collapse and manual compact_history must NEVER collide on the same turn');
});

test('emergency auto-collapse attaches elided-actions digest and does NOT force blind compact_history on the same turn', async () => {
  const { session } = open({ type: '() => number', instructions: 'Handle a sudden oversized output.' });
  const requests = [];
  let turn = 0;
  const driver = (request) => {
    requests.push(structuredClone(request));
    turn++;
    // Never call compact_history voluntarily; produce a sudden giant jump past budget - reply.
    if (turn === 1) return { calls: [['eval', { code: `console.log('alpha_work'); 1` }]], prompt_tokens: promptOf(request) };
    if (turn === 2) return { calls: [['eval', { code: `console.log('x'.repeat(24000)); 2` }]], prompt_tokens: promptOf(request) };
    if (turn === 3) {
      // Turn 3 jumped past budget - reply; emergency auto-collapse MUST have fired,
      // MUST NOT have forced compact_history (tool_choice must be undefined, no COMPACTION_NOTICE),
      // and MUST have preserved an [Elided actions digest ...] in the automatic note!
      assert.equal(isCompactTurn(request), false, 'emergency auto-collapse must not also force blind compact_history');
      assert.equal(request.tool_choice, undefined, 'ordinary tools remain unrestricted after emergency auto-collapse');
      const autoMsg = request.messages.find((m) => m.role === 'user' && /^This conversation reached its context limit/.test(String(m.content)));
      assert.ok(autoMsg, 'automatic note must be pinned');
      assert.match(String(autoMsg.content), /\[Elided actions digest \(1 calls\): eval\(console\.log\('alpha_work'\); 1\)\]/);
      return { calls: [['return_result', { status: 'success', value: 42 }]], prompt_tokens: promptOf(request) };
    }
    return { calls: [['return_result', { status: 'success', value: 42 }]], prompt_tokens: promptOf(request) };
  };
  await new NativeToolAgent(driver, { contextTokens: 8192, maxTurns: 10 }).run(session);
  assert.equal(session.lam.return, 42);
});

test('verbatim duplicate compact_history note attaches elided-actions digest and teaches model to advance', async () => {
  const { session, runtime } = open({ type: '() => string', instructions: 'Avoid compaction note loops.' });
  const repeatedNote =
    'Task: analyze NDA clauses across four hypotheses in the workspace and verify every span citation before writing audit.json.';
  let sawStaleTeaching = false;
  let sawAttachedDigest = false;
  let turn = 0;
  const driver = (request) => {
    turn++;
    if (turn === 1) return { calls: [['eval', { code: `console.log('step_one'); 1` }]] };
    if (turn === 2) return { calls: [['compact_history', { note: repeatedNote }]] };
    if (turn === 3) return { calls: [['eval', { code: `console.log('step_two_new_work'); 2` }]] };
    if (turn === 4) return { calls: [['eval', { code: `console.log('step_three_more_work'); 3` }]] };
    if (turn === 5) return { calls: [['compact_history', { note: repeatedNote }]] };
    if (turn === 6) {
      const lastTool = String(request.messages.at(-1)?.content ?? '');
      sawStaleTeaching = /repeated the previous note almost verbatim/i.test(lastTool);
      const pinned = request.messages.find((m) => m.role === 'user' && /^Your note from compacting/.test(String(m.content)));
      sawAttachedDigest = Boolean(pinned && /\[Elided actions digest/.test(String(pinned.content)) && /step_two_new_work/.test(String(pinned.content)));
      return { calls: [['return_result', { status: 'success', value: 'done' }]] };
    }
    return { calls: [['return_result', { status: 'success', value: 'done' }]] };
  };
  await new NativeToolAgent(driver, { maxTurns: 10 }).run(session);
  const compactionEvents = runtime.trace.events.filter((ev) => ev.kind === 'compaction');
  assert.equal(session.lam.return, 'done');
  assert.equal(sawStaleTeaching, true, 'tool result must teach against repeating the previous handover note verbatim');
  assert.equal(sawAttachedDigest, true, 'pinned note must retain digest of intervening actions when note repeats verbatim');
  assert.equal(compactionEvents.at(-1)?.stale_note_repeat, true, 'compaction trace event should flag stale_note_repeat');
});

test('writeAndVerifySqlFile executes SQLite once after writing, restores prior file on failure, and never trips repeat loop detector', async () => {
  const { mod, rt } = await loadDomainHelper('data-analytics', ['sql-sqlite-analytics'], 'sqliteVerifier');
  assert.ok(mod, 'sqliteVerifier module should load');

  const workDir = mkdtempSync(join(tmpdir(), 'natlang-sql-singlepass-'));
  try {
    const dbPath = join(workDir, 'test.sqlite');
    execFileSync('sqlite3', [dbPath, 'CREATE TABLE t(id INTEGER, name TEXT); INSERT INTO t VALUES (1, "alpha"), (2, "beta");']);
    writeFileSync(join(workDir, 'answer.sql'), '-- original placeholder\n', 'utf8');

    const execHistory = [];
    const envLike = {
      exec: async (cmd) => {
        execHistory.push(cmd);
        try {
          const stdout = execFileSync('bash', ['-lc', cmd], { cwd: workDir, encoding: 'utf8' });
          return { exitCode: 0, stdout, stderr: '' };
        } catch (err) {
          return { exitCode: err.status ?? 1, stdout: String(err.stdout ?? ''), stderr: String(err.stderr ?? err.message) };
        }
      },
      readFile: async (p) => readFileSync(join(workDir, p), 'utf8'),
      writeFile: async (p, content) => writeFileSync(join(workDir, p), content, 'utf8'),
    };

    const sql = 'SELECT id, name FROM t ORDER BY id';
    // Even if verifySqliteQuery ran right before, writeAndVerifySqlFile runs only ONE sqlite3 read-back call (`< 'answer.sql'`)!
    const v1 = await mod.verifySqliteQuery(envLike, 'test.sqlite', sql);
    assert.equal(v1.ok, true);
    execHistory.length = 0;

    const w1 = await mod.writeAndVerifySqlFile(envLike, 'test.sqlite', 'answer.sql', sql);
    assert.equal(w1.ok, true);
    assert.equal(w1.writtenPath, 'answer.sql');
    assert.equal(w1.rowCount, 2);
    assert.equal(execHistory.length, 1, `expected single sqlite3 execution, got ${execHistory.length}: ${JSON.stringify(execHistory)}`);
    assert.match(execHistory[0], /< 'answer\.sql'/);

    // Failed query (0 rows with allowEmpty=false) must restore previous valid answer.sql content!
    const bad = await mod.writeAndVerifySqlFile(envLike, 'test.sqlite', 'answer.sql', 'SELECT id FROM t WHERE id = 999');
    assert.equal(bad.ok, false);
    assert.equal(bad.writtenPath, null);
    assert.equal(readFileSync(join(workDir, 'answer.sql'), 'utf8').trim(), `${sql};`);
  } finally {
    rt.close();
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('polyglotBuildTest emits actionable offline hint when local jest/node_modules is missing', async () => {
  const { mod, rt } = await loadDomainHelper('software-engineering', ['polyglot-build-test'], 'polyglotBuildTest');
  try {
    assert.ok(mod, 'polyglotBuildTest module should load');

    const res = await mod.runPolyglotBuildTest(
      async () => ({
        exitCode: 1,
        stdout: '',
        stderr: 'npm ERR! code EAI_AGAIN\nnpm ERR! request to https://registry.npmjs.org/jest failed',
      }),
      ['package.json', 'house.js'],
      { packageJsonText: JSON.stringify({ scripts: { test: 'jest' }, devDependencies: { jest: '^29.0.0' } }) },
    );
    assert.equal(res.ok, false);
    assert.match(res.firstErrors[0] ?? '', /runNodeEsmContractCheck/);
    assert.match(res.boundedOutput, /do not retry npx\/npm/i);
  } finally {
    rt.close();
  }
});

test('createNatlangDomainExecutor binary-file guard warns instead of returning corrupted binary strings', async () => {
  const repoDir = mkdtempSync(join(tmpdir(), 'natlang-bin-repo-'));
  const workRoot = mkdtempSync(join(tmpdir(), 'natlang-bin-work-'));
  const domainRoot = resolve('domains/software-engineering');
  try {
    writeFileSync(
      join(repoDir, 'video.mp4'),
      Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x00, 0x00, 0xff, 0xfe, 0x80, 0x81, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87]),
    );
    execFileSync('git', ['init', '-q'], { cwd: repoDir });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir });
    execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repoDir });
    execFileSync('git', ['add', '.'], { cwd: repoDir });
    execFileSync('git', ['commit', '-q', '-m', 'init'], { cwd: repoDir });

    const env = await GitWorktreeEnvironment.create({ id: 'bin_guard_test', sourceDir: repoDir });
    try {
      let observedRead = '';
      let turn = 0;
      const driver = (request) => {
        turn++;
        if (turn === 1) return { calls: [['read_file', { path: 'video.mp4' }]], prompt_tokens: 10, completion_tokens: 10 };
        observedRead = String(request.messages.at(-1)?.content ?? '');
        return {
          calls: [['return_result', { status: 'success', value: { summary: 'inspected', editedFiles: [], capabilitiesUsed: [] } }]],
          prompt_tokens: 10,
          completion_tokens: 10,
        };
      };
      const bundle = mountDomainPackages(domainRoot, ['polyglot-build-test'], { domain: 'software-engineering' });
      const executor = createNatlangDomainExecutor({ driver, maxTurns: 6 });
      await executor({
        task: {
          id: 'bin_guard_test',
          domain: 'software-engineering',
          prompt: 'Inspect video.mp4',
          sourceDir: repoDir,
        },
        env,
        bundle,
        attemptIndex: 0,
        domainRoot,
      });
      assert.match(observedRead, /Binary file detected: video\.mp4/);
      assert.match(observedRead, /Python via bash/);
    } finally {
      await env.dispose();
    }
  } finally {
    rmSync(repoDir, { recursive: true, force: true });
    rmSync(workRoot, { recursive: true, force: true });
  }
});
