// @natlang/std workspace combinators (proposeAndVerify, branchAndSelect) over folder transactions, the library in
// in-memory (browser-style) programs and callable folders, and examples/release's publishing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compileVirtualProject, createNatlangRuntime, Folder, loadVirtualCallables, nodePlatform } from '../dist/index.js';
import { branchAndSelect, proposeAndVerify } from '../dist/std/index.js';
import { beats } from '../dist/std/judgments.js';
import { buildExample, localModel } from './support/std.mjs';

const write = (path, text) => async folder => { await folder.file(path).writeText(text); return text; };

test('proposeAndVerify accepts a proposal only when the verifier passes, re-proposing on the failed draft', async () => {
  const folder = Folder.fromFiles({ 'README.md': '# app\n' }, 'write');
  const calls = [];
  // The reducer appends one line per attempt; the verifier wants two lines.
  const reducer = async (draft, label, problems) => {
    calls.push({ label, problems });
    const file = draft.file('notes.md');
    const before = await file.exists() ? await file.readText() : '';
    await file.writeText(`${before}${label}\n`);
    return before.split('\n').filter(Boolean).length + 1;
  };
  const verify = async proposal => {
    const lines = (await proposal.folder.readText('notes.md')).split('\n').filter(Boolean);
    return lines.length === 2 ? [] : [`notes.md has ${lines.length} lines; it needs 2.`];
  };
  const traces = [];
  const result = await createNatlangRuntime({ trace: trace => traces.push(trace) }).run(() =>
    proposeAndVerify(folder, reducer, { args: ['line'], verify, attempts: 3 }));
  assert.equal(result.accepted, true); assert.equal(result.value, 2); assert.equal(result.attempts, 1);
  assert.deepEqual(calls, [{ label: 'line', problems: [] }, { label: 'line', problems: ['notes.md has 1 lines; it needs 2.'] }]);
  assert.equal(await folder.readText('notes.md'), 'line\nline\n', 'the second draft continued the first');
  assert.deepEqual(result.history, [['notes.md has 1 lines; it needs 2.'], []]);
  const span = traces.find(trace => trace.definitionId === 'std:proposeAndVerify');
  assert.deepEqual(span.events.filter(event => event.kind === 'std_stage').map(event => event.stage), ['propose', 'verify', 'accept']);
  assert.ok(span.events.find(event => event.stage === 'verify').call_ids.some(id => id.includes('std-semanticRepair')), 'the repair loop is nested by reference');
});

test('proposeAndVerify installs nothing when no proposal passes', async () => {
  const folder = Folder.fromFiles({ 'a.txt': 'a\n' }, 'write');
  const result = await createNatlangRuntime({}).run(() => proposeAndVerify(folder, write('b.txt', 'b\n'),
    { verify: () => ['never good enough'], attempts: 2 }));
  assert.equal(result.accepted, false); assert.deepEqual(result.problems, ['never good enough']);
  assert.equal(result.attempts, 1, 'the second draft repeats the first, which ends the repair');
  assert.equal(folder.isFile('b.txt'), false);
  assert.equal(await result.proposal.folder.readText('b.txt'), 'b\n', 'the closest proposal is returned for inspection');
  await assert.rejects(createNatlangRuntime({}).run(() => proposeAndVerify({}, write('x', 'y'), { verify: () => [], attempts: 1 })),
    /std-arguments: proposeAndVerify works on a Folder or FolderHandle/);
});

test('branchAndSelect: each branch on its own copy, failing ones dropped, the goal judged pairwise by beats', async () => {
  const folder = Folder.fromFiles({ 'README.md': '# app\n' }, 'write');
  const verify = async proposal => (await proposal.folder.readText('ANNOUNCE.md')).includes('TODO') ? ['The announcement has a TODO.'] : [];
  const firstHas = (prompt, pattern) => {
    const start = prompt.lastIndexOf('first:'), end = prompt.lastIndexOf('second:');
    return pattern.test(start >= 0 && end > start ? prompt.slice(start, end) : prompt);
  };
  const local = localModel(() => null, (options, prompt) => /serves goal better/.test(prompt) && firstHas(prompt, /Breaking/) ? [0.85, 0.15] : [0.15, 0.85]);
  const traces = [];
  const result = await createNatlangRuntime({ model: local.driver, trace: trace => traces.push(trace) }).run(() => branchAndSelect(folder, [
    write('ANNOUNCE.md', 'Uploads resume.\n'),
    { reducer: write('ANNOUNCE.md', 'TODO\n') },
    write('ANNOUNCE.md', 'Breaking: /v1 is gone. Uploads resume.\n'),
  ], { verify, goal: 'upgraders learn first what breaks' }));
  assert.deepEqual(result.candidates.map(candidate => candidate.problems.length), [0, 1, 0]);
  assert.equal(result.chosen, 2);
  assert.equal(await folder.readText('ANNOUNCE.md'), 'Breaking: /v1 is gone. Uploads resume.\n');
  const beatPrompts = new Set(local.decisions.filter(decision => /serves goal better/.test(decision.prompt)).map(d => d.prompt));
  assert.equal(beatPrompts.size, 2, 'debiased pairwise judgment compares both orders (a, b) and (b, a)');
  const span = traces.find(trace => trace.definitionId === 'std:branchAndSelect');
  assert.deepEqual(span.events.filter(event => event.kind === 'std_stage').map(event => event.stage), ['propose', 'verify', 'select', 'accept']);
  // Without a goal the first passing branch is taken; select chooses instead when given; nothing passing installs nothing.
  const plain = Folder.fromFiles({}, 'write');
  assert.equal((await createNatlangRuntime({}).run(() => branchAndSelect(plain, [write('x', '1'), write('x', '2')]))).chosen, 0);
  const picked = Folder.fromFiles({}, 'write');
  assert.equal((await createNatlangRuntime({}).run(() => branchAndSelect(picked, [write('x', '1'), write('x', '2')],
    { select: candidates => candidates.at(-1).index }))).chosen, 1);
  assert.equal(await picked.readText('x'), '2');
  const none = Folder.fromFiles({}, 'write');
  const failed = await createNatlangRuntime({}).run(() => branchAndSelect(none, [write('x', '1')], { verify: () => ['no'] }));
  assert.equal(failed.chosen, null); assert.equal(none.isFile('x'), false);
});

test('branchAndSelect retains the configured finite judge and distinct equal-content proposals', async () => {
  const folder = Folder.fromFiles({}, 'write');
  const requests = [];
  const reviewer = async () => { throw new Error('pairwise comparison must use scoring'); };
  reviewer.decide = async request => {
    requests.push(request);
    return { log_probs: request.options.map(() => Math.log(0.5)) };
  };
  const runtime = createNatlangRuntime({
    calls: false,
    model: async () => { throw new Error('the default model must not replace the configured judge'); },
    models: { reviewer: { driver: reviewer, decisionSamples: 0 } },
  });
  try {
    const result = await runtime.run(() => branchAndSelect(folder, [
      write('candidate.txt', 'rejected'),
      write('candidate.txt', 'same accepted content'),
      write('candidate.txt', 'same accepted content'),
    ], {
      verify: proposal => proposal.value === 'rejected' ? ['rejected by exact verifier'] : [],
      goal: 'choose a passing draft',
      beats: beats.on({ model: 'reviewer' }),
    }));
    assert.equal(requests.length, 2, 'the configured scorer compares both orders');
    assert.deepEqual(result.candidates.map(candidate => candidate.problems.length), [1, 0, 0]);
    assert.equal(result.chosen, 1, 'a tie preserves the first passing branch, after the rejected one');
    assert.equal(result.proposal, result.candidates[1].proposal, 'selection retains proposal identity');
    assert.notEqual(result.candidates[1].proposal, result.candidates[2].proposal);
    assert.equal(await folder.readText('candidate.txt'), 'same accepted content');
    const invalid = Folder.fromFiles({}, 'write');
    await assert.rejects(runtime.run(() => branchAndSelect(invalid, [write('x', 'a'), write('x', 'b')],
      { goal: 'choose a draft', beats: async () => true })), /decision-model-required/);
    assert.equal(invalid.isFile('x'), false, 'an unsupported judge never commits a proposal');
  } finally { runtime.close(); }
});

test('an in-memory program imports @natlang/browser/std and @natlang/node/std: the same library instance', async () => {
  const runtime = createNatlangRuntime({});
  const project = compileVirtualProject({ files: {
    'main.ts': `import { semanticRepair } from '@natlang/browser/std';
import * as node from '@natlang/node/std';
export const same = semanticRepair === node.semanticRepair;
export async function run(): Promise<number> {
  const repaired = await semanticRepair(10, { check: (value: number) => value > 3 ? ['too big'] : [], fix: (value: number) => value - 4, attempts: 5 });
  return repaired.value;
}
` } }, await import('../dist/index.js'), { platform: nodePlatform() });
  assert.equal(project.ok, true, JSON.stringify(project.diagnostics));
  const main = project.require('main.ts');
  assert.equal(main.same, true);
  assert.equal(await runtime.run(() => main.run()), 2);
});

test('callable-folder TypeScript imports @natlang/node/std', async () => {
  const tree = loadVirtualCallables({ 'shorten.ts': `import { semanticRepair } from '@natlang/node/std';
export default async function shorten(words: string[]): Promise<string[]> {
  const result = await semanticRepair(words, { check: (value: string[]) => value.length > 2 ? ['too long'] : [], fix: (value: string[]) => value.slice(1), attempts: 3 });
  return result.value;
}
` }, '', '/project', nodePlatform());
  assert.deepEqual(await createNatlangRuntime({}).run(() => tree.shorten(['a', 'b', 'c', 'd'])), ['c', 'd']);
});

test('the browser bundle ships std.js beside natlang.js, sharing its chunks', () => {
  const dist = fileURLToPath(new URL('../dist/browser/', import.meta.url));
  if (!existsSync(`${dist}natlang.js`)) return;
  const std = readFileSync(`${dist}std.js`, 'utf8');
  const chunks = [...std.matchAll(/from ?"\.\/(chunks\/[^"]+)"/g)].map(match => match[1]);
  assert.ok(chunks.length, 'std.js imports the shared runtime chunks');
  const natlang = readFileSync(`${dist}natlang.js`, 'utf8');
  assert.ok(chunks.some(chunk => natlang.includes(chunk)), 'natlang.js imports the same chunk');
});

test('examples/release publish: CHANGELOG + MIGRATION through proposeAndVerify, announcement through branchAndSelect', async () => {
  const load = await buildExample('release');
  const { publish, announce, releaseDocProblems } = await load('publish.js');
  const notes = ['#412 Uploads resume after a dropped connection.', '#418 /v1/sync is removed; use /v2/sync.'];
  const breaking = [{ id: '#418', title: 'Remove /v1/sync', description: 'Use /v2/sync.', breaking: true }];
  let drafts = 0;
  const local = localModel(opening => {
    // The first migration guide forgets to mention #418; the retry sees the verifier problem and fixes it.
    if (opening.includes('concise upgrade guide')) return ++drafts === 1 ? 'return "Upgrade to /v2/sync."' :
      'return "Breaking change #418 removes /v1/sync; switch all clients to /v2/sync."';
    if (opening.includes('release announcement')) return 'return style.startsWith("plain") ? "Version 3.0 removes /v1/sync: move to /v2/sync. Uploads also resume." : notes.map(note => "* " + note).join("\\n")';
    return null;
  }, (options, prompt) => {
    if (!/serves goal better/.test(prompt)) return [0.5, 0.5];
    const start = prompt.lastIndexOf('first:'), end = prompt.lastIndexOf('second:');
    const firstPart = start >= 0 && end > start ? prompt.slice(start, end) : prompt;
    return /Version 3\.0 removes/.test(firstPart) ? [0.85, 0.15] : [0.15, 0.85];
  });
  const folder = Folder.fromFiles({ 'README.md': '# Sync\n', 'CHANGELOG.md': '## 2.4.0\n- #390 Initial uploads.\n' }, 'write');
  const runtime = createNatlangRuntime({ model: local.driver });
  const docs = await runtime.run(() => publish(folder, '3.0.0', notes, breaking));
  assert.equal(docs.accepted, true); assert.equal(docs.attempts, 1);
  assert.match(docs.history[0][0], /does not reference breaking change #418/);
  const changelog = await folder.readText('CHANGELOG.md');
  assert.match(changelog, /^## 3\.0\.0\n- #412/);
  assert.match(changelog, /## 2\.4\.0\n- #390 Initial uploads\./, 'prior release preserved verbatim');
  assert.match(await folder.readText('MIGRATION.md'), /#418/);
  assert.ok(local.openings.some(opening => opening.includes('does not reference breaking change #418')), 'the retry saw the verifier problem');
  const announcement = await runtime.run(() => announce(folder, notes));
  assert.equal(announcement.chosen, 0, 'debiased beats kept the plain announcement leading with the breaking change');
  assert.match(await folder.readText('ANNOUNCEMENT.md'), /removes \/v1\/sync/);
  assert.equal(typeof releaseDocProblems, 'function');
});
