import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as host from '../dist/index.js';
import { activeNativeAdapters } from '../dist/native/model-recording.js';
import { prepareData, tuneProgram } from '../dist/tune/pipeline.js';
import { collect, splitExamples, protectedExamples, scaffoldManifest, readRootExamples } from '../dist/tune/collect.js';
import { openAICompatibleModelTurn } from '../dist/model/openai-compatible.js';
import { scriptedModel } from './support/natlang.mjs';
import { nativeTuneState } from './fixtures/native-tune.mjs';

const base = { architecture: 'lfm2', checkpoint_sha256: 'c'.repeat(64), tokenizer_fingerprint: 'd'.repeat(64), embedding_weight_sha256: 'e'.repeat(64) };

test('Node evaluation owns its platform without global host initialization', () => {
  const root = project();
  try {
    const descriptor = program(root);
    const descriptorFile = join(root, 'program-descriptor.json');
    writeFileSync(descriptorFile, JSON.stringify(descriptor));
    const code = `
      import assert from 'node:assert/strict';
      import { readFileSync } from 'node:fs';
      import { evaluateRoots } from ${JSON.stringify(new URL('../dist/tune/evaluate.js', import.meta.url).href)};
      const root = process.argv[1];
      const program = JSON.parse(readFileSync(process.argv[2], 'utf8'));
      let requests = 0;
      const result = await evaluateRoots({ root, program, driver: async request => {
        requests++;
        const code = String(request.messages[1].content).includes('Pass value')
          ? 'return await inner(value)' : 'return value.toUpperCase()';
        return { calls: [['eval', { code, finish: true }]] };
      },
        weights: [], examples: [{ id: 'uninitialized', component: 'world', function: 'outer.nl', input: {value:'alpha'},
          expected: 'ALPHA', partition: 'development' }], arm: 'node-owned', release: null, partition: 'development' });
      assert.ok(requests > 0);
      assert.equal(result.roots[0].ok, true);
      assert.equal(result.roots[0].correct, true);
    `;
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', code, root, descriptorFile], { encoding:'utf8' });
    assert.equal(child.status, 0, child.stderr);
  } finally { rmSync(root, {recursive:true, force:true}); }
});
const named = body => `---\nargs: { value: string }\nreturns: string\n---\n${body}\n`;
const respond = opening => opening.includes('Pass value') ? 'return await inner(value)' : 'return value.toUpperCase()';

function project() {
  const root = mkdtempSync(join(tmpdir(), 'natlang-tune-'));
  mkdirSync(join(root, 'outer'));
  writeFileSync(join(root, 'outer.nl'), named('Pass value to inner.'));
  writeFileSync(join(root, 'outer', 'inner.nl'), named('Return value in uppercase.'));
  writeFileSync(join(root, 'package.json'), '{"type":"module"}');
  const examples = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta'].map(value => ({ function: 'outer.nl', input: { value }, expected: value.toUpperCase() }));
  examples.push({ function: 'outer.nl', input: { value: 'held' }, expected: 'HELD', protected: true });
  writeFileSync(join(root, 'examples.json'), JSON.stringify(examples.map(({ input, ...example }) => ({ ...example, inputs: input }))));
  // A trainer stand-in: one rank-2 artifact per lambda node, recorded exactly as the real trainer reports them.
  writeFileSync(join(root, 'trainer.mjs'), `import { readFileSync, writeFileSync } from 'node:fs';
import { writeNativeTuneTensor } from ${JSON.stringify(new URL('./fixtures/native-tune.mjs', import.meta.url).href)};
const args = process.argv.slice(2), plan = JSON.parse(readFileSync(args[args.indexOf('--plan') + 1], 'utf8')), out = args[args.indexOf('--out') + 1];
const rows = readFileSync(plan.rows, 'utf8').split('\\n').filter(Boolean).map(line => JSON.parse(line));
if (rows.some(row => row.partition !== 'train')) throw new Error('non-training row reached the trainer');
const artifacts = plan.manifest.tree.filter(node => node.level === 'lambda').map(node => ({ node: node.id, artifact: writeNativeTuneTensor(out, plan.manifest.base, node.id), rank: 2, parameterization: 'native-subspace', requires: [] }));
writeFileSync(out + '/result.json', JSON.stringify({ artifacts, receipt: { rows: rows.length, bindings: [...new Set(rows.map(row => row.binding))].length } }));
console.log('progress: trained');`);
  return root;
}
const program = root => {
  const built = host.buildProject({ project: root, emit: false, write: false });
  assert.equal(built.ok, true, host.formatDiagnostics(built.diagnostics));
  return built.manifest.adaptation;
};
const settings = { student: 'lfm', students: {}, teacher: 'teacher', backend: 'managed-local' };
const student = root => ({ name: 'lfm', base, checkpoint: '/unused', trainer: [process.execPath, join(root, 'trainer.mjs')], moduleMap: 'lfm2', baseGgufSha256: 'f'.repeat(64) });

test('interrupted collection retains each completed root and reuses it on retry', async () => {
  const root = project(), teacher = scriptedModel(respond).driver;
  try {
    const options = { root, program: program(root), student: student(root), settings, teacher, teacherId: 'fixture' };
    await assert.rejects(prepareData(options, [], line => {
      if (line.startsWith('natlang tune: collected ')) throw new Error('simulated interruption');
    }), /simulated interruption/);
    const directory = join(root, '.natlang/tune/data/roots');
    const before = readdirSync(directory).filter(name => name.endsWith('.json'));
    assert.equal(before.length, 1);
    const record = readFileSync(join(directory, before[0]), 'utf8');
    const data = await prepareData(options);
    assert.ok(data.turns.length > 0);
    assert.equal(readFileSync(join(directory, before[0]), 'utf8'), record);
    assert.ok(readdirSync(directory).filter(name => name.endsWith('.json')).length > 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
/** A backend stand-in that serves the release and records which adapters each request carried. */
function serve(seen) {
  return async ({ manifest }) => {
    const model = scriptedModel(respond);
    const driver = async (request, ...rest) => { seen.push(activeNativeAdapters().map(item => item.id)); return model.driver(request, ...rest); };
    return { driver, loaded: new Set(manifest.artifacts.map(item => item.artifact)), close: async () => {} };
  };
}

test('splits happen per component before expansion and protected roots are excluded', () => {
  const examples = [{ function: 'f.nl', input: 1, group: 'w1' }, { function: 'f.nl', input: 2, group: 'w1' },
    { function: 'f.nl', input: 3, group: 'w2' }, { function: 'f.nl', input: 4, protected: true }];
  const split = splitExamples(examples);
  assert.equal(split.length, 3);
  assert.equal(split[0].partition, split[1].partition, 'one world stays on one side');
  assert.ok(split.some(item => item.partition === 'development'));
  assert.deepEqual([...splitExamples(examples)], [...split], 'deterministic');
  // Adding examples never moves an assigned component; the receipt carries the assignment forward.
  const more = [...examples, ...Array.from({ length: 20 }, (_, index) => ({ function: 'f.nl', input: 100 + index }))];
  const extended = splitExamples(more, split.receipt);
  for (const item of split) assert.equal(extended.find(other => other.id === item.id).partition, item.partition);
  assert.ok(new Set(extended.map(item => item.partition)).size >= 2);
});

test('identical inputs in distinct worlds keep separate root records and protected identities', () => {
  const shared = { function: 'f.nl', input: { value: 1 }, expected: 'one' };
  const examples = [{ ...shared, group: 'train-world' }, { ...shared, group: 'held-world' }];
  const receipt = { schema: 'natlang.tune-split/v1', components: { 'train-world': 'train', 'held-world': 'confirmation' } };
  const split = splitExamples(examples, receipt);
  assert.notEqual(split[0].id, split[1].id, 'world-specific teacher records must never collide');
  assert.deepEqual(split.map(row => row.partition), ['train', 'confirmation']);
  const extended = splitExamples([...examples, { ...shared, group: 'new-world' }], receipt);
  assert.deepEqual(extended.slice(0, 2).map(row => row.id), split.map(row => row.id), 'adding a sibling world keeps existing IDs');
  assert.equal(protectedExamples([{ ...examples[1], protected: true }])[0].id, split[1].id);
  assert.notEqual(protectedExamples([{ ...shared, group: 'protected-world', protected: true }])[0].id, split[0].id);
  assert.equal(splitExamples([...examples, examples[0]], receipt).length, 2, 'an identical repeated world invocation is not extra evidence');
  assert.equal(protectedExamples([{ ...examples[1], protected: true }, { ...examples[1], protected: true }]).length, 1);
  assert.throws(() => splitExamples([examples[0], { ...examples[0], source: 'synthetic' }], receipt), /conflicting tune root identity/);
  assert.notEqual(splitExamples([{ function: 'f.nl', input: 1, group: 'w' },
    { function: 'f.nl', input: 1, group: 'w', expected: null }]).map(row => row.id)[0],
    splitExamples([{ function: 'f.nl', input: 1, group: 'w', expected: null }])[0].id, 'an absent oracle differs from an expected null');
});

test('natlang tune collects per-binding trajectories, trains, validates through the engine and activates', async () => {
  const root = project();
  try {
    const seen = [], teacherCalls = [];
    const teacher = scriptedModel(opening => { teacherCalls.push(opening); return respond(opening); });
    const options = { root, program: program(root), settings, student: student(root), teacher: teacher.driver, teacherId: 'teacher:test', serve: serve(seen) };
    const report = await tuneProgram(options);
    assert.equal(report.activated, true, report.reason);
    assert.equal(report.data.protected, 1);
    assert.ok(!teacherCalls.some(opening => opening.includes('held')), 'the teacher never saw a protected root');
    const rootsDir = join(root, '.natlang/tune/data/roots');
    const turns = readdirSync(rootsDir).flatMap(file => JSON.parse(readFileSync(join(rootsDir, file), 'utf8')).turns);
    assert.equal(new Set(turns.map(turn => turn.binding)).size, 2, 'outer and inner turns carry their own bindings');
    assert.ok(turns.every(turn => turn.evidence.enclosingSuccess && turn.evidence.rootOracle === true));
    assert.ok(turns.every(turn => turn.evidence.actionPolicy === 'natlang.tune-action-outcome/2' &&
      turn.evidence.actionDisposition === 'admissible'), `completed tool actions are independently outcome-checked: ${JSON.stringify(turns.map(turn => turn.evidence))}`);
    assert.ok(seen.some(adapters => adapters.length === 1), 'validation calls ran with their own lambda stack');
    assert.equal(report.validation.tuned.oracle, report.validation.tuned.roots);
    const active = host.readActive(root);
    assert.equal(active.release, report.release);
    assert.equal(host.tuneStatus(root, { program: program(root) }).status, 'ready');
    // Ordinary execution now discovers the release with no further author action.
    const weights = host.activeWeights(root, { program: program(root) });
    assert.equal(weights()[0].release, report.release);
    // A rerun reuses the collected data and the training receipt.
    const again = await tuneProgram({ ...options, teacher: () => { throw new Error('teacher must not be asked again'); } });
    assert.equal(again.activated, true, again.reason);
    assert.deepEqual(again.timings.filter(item => item.reused).map(item => item.stage), ['data', 'train']);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('live collection excludes a rejected action in an eventually oracle-correct root and masks it in later prompt history', async () => {
  const root = project();
  try {
    const built = program(root), examples = splitExamples(readRootExamples(root));
    const example = examples.find(item => item.input.value === 'alpha');
    let turn = 0;
    const teacher = async () => {
      turn++;
      if (turn === 1) {
        const args = { code: 'throw new Error("rejected action")' };
        return { calls: [['eval', args]], raw_calls: [{ id: 'teacher-bad-call', type: 'function',
          function: { name: 'eval', arguments: JSON.stringify(args) } }] };
      }
      const args = { status: 'success', value: 'ALPHA' };
      return { calls: [['return_result', args]], raw_calls: [{ id: 'teacher-good-result', type: 'function',
        function: { name: 'return_result', arguments: JSON.stringify(args) } }] };
    };
    const collected = await collect({ root, program: built, scaffold: scaffoldManifest(built, base), examples: [example],
      teacher, teacherId: 'teacher:action-mask' });
    assert.equal(collected.roots[0].oracle, true, 'the root eventually meets its exact oracle');
    assert.deepEqual(collected.turns.map(item => item.evidence.actionDisposition), ['rejected', 'admissible']);
    assert.equal(collected.turns[0].evidence.enclosingSuccess, true, 'eventual root success does not erase action failure');
    assert.equal(collected.turns[1].evidence.failedHistory, true);
    assert.ok(collected.turns[1].messages.some(message => message.tool_call_id === 'teacher-bad-call'),
      'the failed action remains in the exact conversation context');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a failed validation keeps the previous release active and says why', async () => {
  const root = project();
  try {
    const options = { root, program: program(root), settings, student: student(root), teacher: scriptedModel(respond).driver, teacherId: 'teacher:test', serve: serve([]) };
    const first = await tuneProgram(options);
    assert.equal(first.activated, true, first.reason);
    writeFileSync(join(root, 'outer', 'inner.nl'), named('Return value in uppercase, trimmed.'));
    const failing = await tuneProgram({ ...options, program: program(root),
      serve: async () => ({ driver: scriptedModel(respond).driver, loaded: new Set(), close: async () => {} }) });
    assert.equal(failing.activated, false);
    assert.match(failing.reason, /weights-unavailable|tuned stack/);
    assert.equal(host.readActive(root).release, first.release);
    assert.equal(existsSync(join(root, '.natlang/tune/job.lock')), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('OpenAI-compatible requests carry the calling invocation\'s tuned fields, turns and coalesced decisions alike', async () => {
  const bodies = [];
  const server = createServer((request, response) => {
    let text = ''; request.on('data', chunk => { text += chunk; });
    request.on('end', () => {
      const body = JSON.parse(text); bodies.push(body);
      response.setHeader('content-type', 'application/json');
      if (body.prompt_logprobs === 0) response.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '' } }], prompt_logprobs: [{ 1: { logprob: -1 } }] }));
      else response.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }] }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    let tag = 'a';
    const driver = openAICompatibleModelTurn({ endpoint: `http://127.0.0.1:${server.address().port}/v1`, model: 'm', tunedRequest: () => ({ lora: [{ id: 0, scale: tag === 'a' ? 1 : 0 }] }) });
    await driver({ messages: [{ role: 'user', content: 'hi' }], tools: [], seed: null, max_tokens: 4 });
    const first = driver.decide({ messages: [{ role: 'user', content: 'pick' }], options: ['"x"'] });
    tag = 'b';
    const second = driver.decide({ messages: [{ role: 'user', content: 'pick' }], options: ['"y"'] });
    await Promise.all([first, second]);
    assert.deepEqual(bodies[0].lora, [{ id: 0, scale: 1 }]);
    const decisions = bodies.filter(body => body.prompt_logprobs === 0);
    assert.deepEqual(decisions.map(body => body.lora[0].scale).sort(), [0, 1], 'each coalesced decision kept its own stack');
  } finally { server.close(); }
});

function readdirOne(path) { return readdirSync(path)[0]; }

test('an edit invalidates exactly its dependency closure and recollects only affected roots', async () => {
  const { invalidation } = await import('../dist/tune/keys.js');
  const { scaffoldManifest } = await import('../dist/tune/collect.js');
  const root = project();
  try {
    // A second root function in its own folder, untouched by the edit below.
    mkdirSync(join(root, 'other'));
    writeFileSync(join(root, 'other', 'echo.nl'), named('Return value in uppercase too.'));
    const examples = JSON.parse(readFileSync(join(root, 'examples.json'), 'utf8'));
    writeFileSync(join(root, 'examples.json'), JSON.stringify([...examples, ...['one', 'two', 'three', 'four'].map(value =>
      ({ function: 'other/echo.nl', inputs: { value }, expected: value.toUpperCase() }))]));
    const asked = [];
    const teacher = scriptedModel(opening => { asked.push(opening); return opening.includes('Pass value') ? 'return await inner(value)' : 'return value.toUpperCase()'; });
    const options = { root, program: program(root), settings, student: student(root), teacher: teacher.driver, teacherId: 'teacher:test', serve: serve([]) };
    const first = await tuneProgram(options);
    assert.equal(first.activated, true, first.reason);
    const before = host.currentManifest(root);
    writeFileSync(join(root, 'outer', 'inner.nl'), named('Return value in uppercase, please.'));
    const edited = program(root);
    const change = invalidation(before, scaffoldManifest(edited, base));
    const inner = before.bindings.find(entry => entry.component.endsWith('outer/inner.nl::instructions'));
    assert.deepEqual(change.changed, [inner.id]);
    assert.ok(change.dirty.includes('folder:outer') && change.dirty.includes('tree:') && change.dirty.includes(inner.ancestry.at(-1)));
    assert.ok(change.dependents.some(node => node.includes('other')), 'residuals below the dirty root depend on its new version');
    asked.length = 0;
    const second = await tuneProgram({ ...options, program: edited });
    assert.equal(second.activated, true, second.reason);
    assert.ok(asked.length > 0, 'roots that reached the edited lambda were recollected');
    assert.ok(!asked.some(opening => opening.includes('uppercase too')), 'roots that only reached unchanged lambdas reused their data');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('rounds continue the best build on development roots and activate it through ordinary validation', async () => {
  const { roundsSelector } = await import('../dist/tune/schedule.js');
  const root = project();
  try {
    const seen = [], plans = [];
    const teacher = scriptedModel(respond);
    const options = { root, program: program(root), settings, student: student(root), teacher: teacher.driver, teacherId: 'teacher:test', serve: serve(seen) };
    assert.throws(() => roundsSelector(options, { schedule: ['sft', 'rl'] }), /backend to "native"/);
    const report = await tuneProgram(options, roundsSelector(options, { schedule: ['sft', 'sft', 'sft'], patience: 1, initialFitParent: '/saved-interrupted-fit/out' }));
    assert.equal(report.activated, true, report.reason);
    const journal = JSON.parse(readFileSync(join(root, '.natlang/tune/rounds', readdirSync(join(root, '.natlang/tune/rounds'))[0], 'journal.json'), 'utf8'));
    assert.equal(journal.rounds[0].parent, null);
    assert.ok(journal.rounds.length >= 2 && journal.rounds[1].parent.build, 'a later round continues an earlier build');
    for (const job of readdirSync(join(root, '.natlang/tune/jobs'))) plans.push(JSON.parse(readFileSync(join(root, '.natlang/tune/jobs', job, 'plan.json'), 'utf8')));
    assert.equal(plans.find(plan => plan.label?.startsWith('round-0')).parent, '/saved-interrupted-fit/out');
    assert.ok(plans.some(plan => plan.parent && plan.parent !== '/saved-interrupted-fit/out' && plan.label?.startsWith('round-1')), 'the trainer receives the parent build');
    assert.equal(JSON.parse(readFileSync(join(root, '.natlang/tune/active.json'), 'utf8')).release, journal.best.release);
    const continuation = { ...options, settings: { ...settings, recipe: { prompt_weight: 0 } } };
    const schedule = { schedule: ['sft', 'sft', 'sft'], patience: 1, initialFitParent: '/saved-interrupted-fit/out' };
    await tuneProgram(continuation, roundsSelector(continuation, schedule));
    assert.equal(readdirSync(join(root, '.natlang/tune/rounds')).length, 2, 'a recipe change must train in a fresh journal');
    await tuneProgram(continuation, roundsSelector(continuation, schedule));
    assert.equal(readdirSync(join(root, '.natlang/tune/rounds')).length, 2, 'the same continuation resumes its journal');
    assert.ok(readdirSync(join(root, '.natlang/tune/jobs')).some(job => {
      const plan = JSON.parse(readFileSync(join(root, '.natlang/tune/jobs', job, 'plan.json'), 'utf8'));
      return plan.recipe.prompt_weight === 0;
    }), 'the requested reply-only recipe reaches the trainer');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('distillation exports deduplicated, oracle-verified training rows of the tuned stack, never other partitions', async () => {
  const { exportDistillation } = await import('../dist/tune/distill.js');
  const { prepareData } = await import('../dist/tune/pipeline.js');
  const root = project();
  try {
    const seen = [];
    const options = { root, program: program(root), settings, student: student(root), teacher: scriptedModel(respond).driver, teacherId: 'teacher:test', serve: serve(seen) };
    const report = await tuneProgram(options);
    assert.equal(report.activated, true, report.reason);
    const release = host.currentManifest ? host.currentManifest(root) : (await import('../dist/adaptation/weights/release.js')).currentManifest(root);
    const data = await prepareData(options);
    const { directory, manifest } = await exportDistillation(options, data, release);
    const rows = readFileSync(join(directory, 'turns.jsonl'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
    assert.ok(rows.length > 0 && rows.every(row => row.partition === 'train'));
    const trainRoots = data.examples.filter(example => example.partition === 'train').length;
    assert.equal(manifest.roots.rerun, trainRoots);
    assert.equal(manifest.roots.correct, trainRoots, 'the scripted stack answers every root correctly');
    // The stand-in stack replies exactly as the teacher did, so every stack turn duplicates a teacher row.
    assert.equal(manifest.turns.bySource.stack, 0);
    assert.equal(manifest.turns.duplicates, data.trainRows.length);
    assert.equal(manifest.admission, 'not-admitted');
    assert.ok(seen.some(adapters => adapters.length > 0), 'the re-run served the tuned stack');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('managed llama.cpp releases train soft states by default (softStates: false opts out) and carry their native state span exports', async () => {
  const { prepareData, trainRelease, softStatesServed } = await import('../dist/tune/pipeline.js');
  assert.equal(softStatesServed({ backend: 'managed-local' }), true, 'the pinned managed runtime is the fork (--native-state)');
  assert.equal(softStatesServed({ backend: 'managed-local', softStates: false }), false, 'the opt-out');
  assert.equal(softStatesServed({ backend: 'managed-local', softStates: true }), true);
  assert.equal(softStatesServed({ backend: 'native' }), true);
  const root = project();
  try {
    const { id: state, wire } = nativeTuneState(base);
    // A stand-in trainer that reports one soft state with its store file, as tune/build.py does.
    writeFileSync(join(root, 'soft-trainer.mjs'), `import { readFileSync, writeFileSync } from 'node:fs';
import { writeNativeTuneState } from ${JSON.stringify(new URL('./fixtures/native-tune.mjs', import.meta.url).href)};
const args = process.argv.slice(2), plan = JSON.parse(readFileSync(args[args.indexOf('--plan') + 1], 'utf8')), out = args[args.indexOf('--out') + 1];
if (!plan.softStates) throw new Error('soft states were not requested');
const state = writeNativeTuneState(out, plan.manifest.base, plan.manifest.bindings[0].id);
writeFileSync(out + '/result.json', JSON.stringify({ artifacts: [], receipt: {}, softStates: [state] }));`);
    const options = { root, program: program(root), settings: { ...settings, softStates: true }, student: { ...student(root), trainer: [process.execPath, join(root, 'soft-trainer.mjs')] },
      teacher: scriptedModel(respond).driver, teacherId: 'teacher:test', serve: serve([]) };
    const data = await prepareData(options);
    const { manifest } = await trainRelease(options, data, { manifest: data.scaffold });
    // Every engine loads the release's store file as it is (no per-engine re-export).
    assert.equal(manifest.softStates[0].exports, undefined);
    assert.deepEqual(new Uint8Array(readFileSync(join(root, '.natlang/tune/releases', manifest.digest, 'states', `${manifest.softStates[0].state}.nzs`))), wire);
  } finally { rmSync(root, { recursive: true, force: true }); }
});


test('tune execution limits bound invalid-action loops and are recorded on evaluation arms', async () => {
  const { evaluateRoots } = await import('../dist/tune/evaluate.js');
  const { tuneModel, executionKey } = await import('../dist/tune/execution.js');
  const root = project();
  try {
    let calls = 0;
    const bad = scriptedModel(() => { calls++; return 'return 123'; });
    const descriptor = program(root), scaffold = scaffoldManifest(descriptor, base);
    const examples = splitExamples(readRootExamples(root)).filter(example => example.partition === 'train').slice(0, 1);
    const execution = { maxTurns: 1, maxFailureRepairs: 0 };
    const arm = await evaluateRoots({ root, program: descriptor, driver: bad.driver, weights: [], examples,
      arm: 'limited', release: null, partition: 'train', execution });
    assert.equal(calls, 1);
    assert.equal(arm.roots[0].correct, false);
    assert.deepEqual(arm.execution, execution);
    assert.notEqual(executionKey(execution), executionKey({ maxTurns: 2 }));
    assert.throws(() => tuneModel(bad.driver, { maxTurns: 0 }), /invalid tune execution/);
    assert.throws(() => tuneModel(bad.driver, { maxFailureRepairs: -1 }), /invalid tune execution/);
    calls = 0;
    const data = await collect({ root, program: descriptor, scaffold, examples, teacher: bad.driver, teacherId: 'teacher:limited', execution });
    assert.equal(calls, 1);
    assert.equal(data.roots[0].ok, false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('native tune operations bind the driver store before executing and propagate infrastructure failure', async () => {
  const { tuneRuntime } = await import('../dist/tune/execution.js');
  const { evaluateRoots } = await import('../dist/tune/evaluate.js');
  const { NeuraleseUnsupportedError } = await import('../dist/native/neuralese.js');
  const root = project();
  try {
    const store = new host.MemoryNeuraleseStore();
    const binding = { store, dialect: 'native-state/lfm2' };
    let setup = 0;
    const driver = Object.assign(scriptedModel(respond).driver, { neuraleseRuntime: async () => { setup++; return binding; } });
    assert.equal((await tuneRuntime(driver)).neuralese, binding);
    const descriptor = program(root), examples = splitExamples(readRootExamples(root)).slice(0, 1);
    await evaluateRoots({ root, program: descriptor, driver, weights: [], examples, arm: 'bound', release: null, partition: 'train' });
    assert.equal(setup, 2);
    const broken = async () => { throw new NeuraleseUnsupportedError('consumer state missing for provenance'); };
    await assert.rejects(evaluateRoots({ root, program: descriptor, driver: broken, weights: [], examples,
      arm: 'invalid', release: null, partition: 'train' }), /consumer state missing for provenance/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a campaign fit leaves activation alone and carries actual per-call weights across the evaluator worker', async () => {
  const root = project(), seen = [];
  try {
    const { loadEvaluationSuite, evaluate } = await import('../dist/evaluation/index.js');
    const { createNativeTuneMethod } = await import('../dist/optimization/index.js');
    writeFileSync(join(root, 'main.ts'), 'import outer from "./outer.nl"; export default outer;');
    writeFileSync(join(root, 'suite.mjs'), `export default {
      id:'test-weights', program:{root:'.',id:'weighted',entry:'main.ts'}, components:'lambda-only',
      executorIdentity:{id:'local',configuration:{}}, budget:{maxRollouts:3,maxProposals:1,maxModelCalls:20},
      cases:[{id:'one',group:'one',split:'train',input:'sample'}],
      fixture:{async create(c,ctx){const app=await ctx.loadFreshProgram(); return {execute:()=>ctx.runtime.run(()=>app.default(c.input))}}},
      score(c,obs){return {quality:Number(obs.result==='SAMPLE')}}
    }`);
    const suite = await loadEvaluationSuite(join(root,'suite.mjs'));
    const tuneOptions = {root, program:suite.program, settings, student:student(root),
      teacher:scriptedModel(respond).driver, teacherId:'teacher:test', serve:serve(seen)};
    const fit = await createNativeTuneMethod({tuneOptions}).fit({});
    try {
      assert.equal(fit.meta.activated,false);
      assert.ok(!host.readActive(root));
      seen.length=0;
      const result=await evaluate(suite,{split:'train',driver:fit.driver, weights:fit.weights, executorIdentity:fit.identity});
      assert.equal(result.quality,1);
      assert.ok(seen.length>=2);
      assert(seen.every(stack=>stack.length===1));
      assert.equal(new Set(seen.flat()).size,2);
      assert.deepEqual(activeNativeAdapters(),[]);
    } finally { await fit.close(); }
  } finally { rmSync(root,{recursive:true,force:true}); }
});
