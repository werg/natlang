// Failure statuses from exact verifiers must survive application and publication boundaries.
// Scripted model fixtures exercise the real compiled applications; no provider is contacted.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildProject, compileVirtualProject, createNatlangRuntime, nodePlatform, untrusted } from '../dist/index.js';
import { naturalExamples } from '../playground/examples/natural.mjs';
import { scriptedModel } from './support/natlang.mjs';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), 'natlang-verified-workflow-'));
after(() => rmSync(scratch, { recursive: true, force: true }));
const runtimeModule = {
  url: new URL('../dist/index.js', import.meta.url).href,
  path: fileURLToPath(new URL('../dist/index.js', import.meta.url)),
  types: fileURLToPath(new URL('../dist/index.d.ts', import.meta.url)),
  specifiers: ['@natlang/node'],
};
const builds = new Map();
async function loadProgram(relative, module) {
  let outDir = builds.get(relative);
  if (!outDir) {
    outDir = mkdtempSync(join(scratch, 'build-'));
    const built = buildProject({ project: join(repo, relative), outDir, runtimeModule, writeDeclarations: false });
    assert.equal(built.ok, true, JSON.stringify(built.diagnostics));
    builds.set(relative, outDir);
  }
  return import(pathToFileURL(join(outDir, module)).href);
}
const requestText = request => request.messages.map(message => String(message.content ?? '')).join('\n');
function fixtureModel(respond, choose = options => options.includes('true') ? 'true' : options[0]) {
  const script = scriptedModel(respond);
  const driver = async request => request.tools.length ? script.driver(request) : { text: 'true', calls: [] };
  driver.decide = async request => {
    const selected = choose(request.options, requestText(request));
    assert.ok(request.options.includes(selected), 'fixture must choose an offered option');
    return { log_probs: request.options.map(option => Math.log(option === selected ? 0.99 : 0.01 / (request.options.length - 1))) };
  };
  return { driver, openings: script.openings };
}
function contextFor(runtime, workspace, stateDirectory, args = []) {
  const output = [];
  return {
    runtime, workspace, stateDirectory, args, arguments: {}, package: { root: workspace },
    io: { output: { write: text => output.push(String(text)) }, error: { write() {} } },
    output,
  };
}
const schema = {
  name: 'invoice-test', idField: 'id', amountField: 'amount', currencyField: 'currency',
  fields: [
    { name: 'id', type: 'string', required: true },
    { name: 'amount', type: 'currency', required: true },
    { name: 'currency', type: 'string', required: true },
    { name: 'vendor', type: 'string', required: true },
  ],
};
const mapping = {
  delimiter: 'json', fieldMap: { id: ['id'], amount: ['amount'], currency: ['currency'], vendor: ['vendor'] },
  amountScale: 1, defaultCurrency: 'USD', dateFormat: 'iso',
};
const invoice = { id: 'a', raw: JSON.stringify({ id: 'a', amount: 1, currency: 'USD', vendor: 'Acme' }) };

test('ETL refuses an unverified mapper before executing the bulk or anomaly passes', async t => {
  const { runSemanticEtl } = await loadProgram('applications/semantic-etl', 'etl.js');
  const model = fixtureModel(opening => {
    assert.match(opening, /Inspect the sample vendor rows/, 'failed mapper must stop before anomalous-row execution');
    return 'return ' + JSON.stringify({ ...mapping, amountScale: 100 });
  });
  const runtime = createNatlangRuntime({ model: model.driver, calls: false });
  t.after(() => runtime.close());
  await assert.rejects(runtime.run(() => runSemanticEtl(
    [invoice, { id: 'bad', raw: 'An unstructured row that must not be executed.' }], schema,
    { sampleSize: 1, expectedSampleTotal: 1, repairAttempts: 2 },
  )), /semantic-etl-mapping-unverified:.*Monetary total drift/);
  assert.ok(model.openings.length >= 2, 'the exact failure reached the repair before rejection');
});

test('ETL refuses an anomalous row whose exact schema repair never passes', async t => {
  const { runSemanticEtl } = await loadProgram('applications/semantic-etl', 'etl.js');
  const model = fixtureModel(opening => {
    assert.match(opening, /Extract a single CleanRow/);
    return 'return { id: "bad", amount: 1, currency: "USD", vendor: "", source: "semantic" }';
  });
  const runtime = createNatlangRuntime({ model: model.driver, calls: false });
  t.after(() => runtime.close());
  await assert.rejects(runtime.run(() => runSemanticEtl(
    [{ id: 'bad', raw: 'Unstructured invoice' }], schema, { mappingSpec: mapping, repairAttempts: 2 },
  )), /semantic-etl-row-unverified: row bad/);
  assert.ok(model.openings.length >= 2, 'the row was checked again after repair');
});

test('ETL CLI preserves a diagnostic failed-conservation report and returns a failed status', async t => {
  const { main } = await loadProgram('applications/semantic-etl', 'main.js');
  const directory = mkdtempSync(join(scratch, 'etl-cli-'));
  const runtime = createNatlangRuntime({ calls: false, model: async () => { throw new Error('verified mapping needs no model'); } });
  t.after(() => runtime.close());
  for (const expectedTotal of [2, 1]) {
    const input = join(directory, 'input.json');
    writeFileSync(input, JSON.stringify({ rows: [invoice], schema, expectedTotal, options: { mappingSpec: mapping } }));
    const context = contextFor(runtime, directory, directory, [input]);
    const status = await main(context);
    const report = JSON.parse(context.output.join(''));
    assert.equal(report.rows.length, 1, 'diagnostic rows remain available');
    assert.equal(report.conservation.ok, expectedTotal === 1);
    assert.equal(status, expectedTotal === 1 ? 0 : 1);
  }
});

test('triage refuses a summary that remains over its exact word limit', async t => {
  const { triage } = await loadProgram('examples/triage', 'triage.js');
  const model = fixtureModel(opening => {
    if (opening.includes('going wrong across tickets')) return 'return ' + JSON.stringify('word '.repeat(80).trim());
    if (opening.includes('noticeably shorter')) return 'return text';
    return null;
  }, options => options.includes('"technical"') ? '"technical"' : 'true');
  const runtime = createNatlangRuntime({ model: model.driver, calls: false });
  t.after(() => runtime.close());
  await assert.rejects(runtime.run(() => triage([untrusted('Server returns errors.', 'ticket')], 'Classify support tickets.')),
    /triage-summary-unverified:.*at most 60 words/);
  assert.ok(model.openings.some(opening => opening.includes('noticeably shorter')));
});

test('release-review playground template checks exhausted repair using the shared runtime', async t => {
  const example = naturalExamples.find(item => item.id === 'release-review');
  assert.ok(example);
  const project = compileVirtualProject({ files: example.files }, await import('../dist/index.js'), { platform: nodePlatform() });
  assert.equal(project.ok, true, JSON.stringify(project.diagnostics));
  const { main } = project.require(example.root);
  for (const draft of ['word '.repeat(25).trim(), 'Search is faster.']) {
    const model = fixtureModel(opening => opening.includes('Summarize safeNotes') ? 'return ' + JSON.stringify(draft) :
      opening.includes('Shorten text') ? 'return text' : null);
    const runtime = createNatlangRuntime({ model: model.driver, calls: false });
    t.after(() => runtime.close());
    const run = () => runtime.run(() => main({ notes: 'Search is faster.', tests_passed: true }));
    if (draft.startsWith('word ')) await assert.rejects(run(), /release-summary-unverified/);
    else assert.deepEqual(await run(), { ship: true, summary: draft });
  }
});

test('release saves the complete verified publication or preserves its prior files', async t => {
  const { main } = await loadProgram('examples/release', 'main.js');
  for (const failure of ['notes', 'merge', 'publication', 'announcement', null]) {
    await t.test(failure ?? 'complete', async t => {
      const directory = mkdtempSync(join(scratch, 'release-'));
      const stateDirectory = join(directory, 'state');
      const projectDirectory = join(stateDirectory, 'project');
      const original = '## 1.0.0\n- Prior release stays unchanged.\n';
      // The first failed stage also verifies that initial example files are not published on failure.
      if (failure !== 'notes') {
        mkdirSync(projectDirectory, { recursive: true });
        writeFileSync(join(projectDirectory, 'README.md'), '# Existing project\n');
        writeFileSync(join(projectDirectory, 'CHANGELOG.md'), original);
      }
      const base = { version: '1.0.0', title: 'Release', highlights: 'Update', upgrade: 'Read the guide.' };
      writeFileSync(join(directory, 'changes.json'), JSON.stringify([
        { id: '#1', title: 'Remove old API', description: 'Switch /old to /new.', breaking: true },
      ]));
      writeFileSync(join(directory, 'release.json'), JSON.stringify({
        base, ours: { ...base, version: '2.0.0' }, theirs: { ...base, version: failure === 'merge' ? '3.0.0' : '2.0.0' },
      }));
      const model = fixtureModel(opening => {
        if (opening.includes('Write one line of release notes')) return failure === 'notes' ?
          'return ["#999 Unrelated change."]' : 'return ["#1 Remove /old; switch to /new."]';
        if (opening.includes('Rewrite notes')) return 'return notes';
        if (opening.includes('Write the paragraph')) return 'return "Switch from /old to /new."';
        if (opening.includes('Revise summary')) return 'return summary';
        if (opening.includes('Say what the edit is for')) return 'return "Change the release version."';
        if (opening.includes('concise upgrade guide')) return failure === 'publication' ? 'return "TODO"' :
          'return "Breaking change #1 removes /old; switch to /new."';
        if (opening.includes('release announcement')) return failure === 'announcement' ? 'return ""' :
          'return "Release 2.0.0 removes /old; switch to /new."';
        return null;
      }, (options, prompt) => failure === 'merge' && /one value can carry out both purposes/.test(prompt) ? 'false' :
        options.includes('true') ? 'true' : options[0]);
      const runtime = createNatlangRuntime({ model: model.driver, calls: false });
      t.after(() => runtime.close());
      const context = contextFor(runtime, directory, stateDirectory);
      assert.equal(await main(context), failure ? 1 : 0);
      const report = JSON.parse(context.output.join(''));
      assert.equal(report.accepted, !failure);
      assert.equal(report.stage, failure ?? 'complete');
      const files = readdirSync(projectDirectory).sort();
      if (failure === 'notes') {
        assert.deepEqual(files, [], 'failed notes leave even the initial seed files staged');
        assert.ok(report.notes.problems.length);
        assert.ok(model.openings.every(opening => /release notes|Rewrite notes/.test(opening)), 'dependent stages were not run');
      } else if (failure) {
        assert.deepEqual(files, ['CHANGELOG.md', 'README.md'], 'no partial publication reaches disk');
        assert.equal(readFileSync(join(projectDirectory, 'CHANGELOG.md'), 'utf8'), original);
        assert.equal(readFileSync(join(projectDirectory, 'README.md'), 'utf8'), '# Existing project\n');
        if (failure === 'merge') assert.ok(report.release.unresolved.length);
        if (failure === 'publication') {
          assert.equal(report.section.accepted, false);
          assert.ok(report.section.problems.length);
          assert.ok(!model.openings.some(opening => opening.includes('release announcement')), 'announcement depends on publication');
        }
        if (failure === 'announcement') assert.equal(report.announcement.chosen, null);
      } else {
        assert.deepEqual(files, ['ANNOUNCEMENT.md', 'CHANGELOG.md', 'MIGRATION.md', 'README.md']);
        assert.match(readFileSync(join(projectDirectory, 'CHANGELOG.md'), 'utf8'), /^## 2\.0\.0\n- #1/);
        assert.ok(readFileSync(join(projectDirectory, 'CHANGELOG.md'), 'utf8').includes(original));
        assert.match(readFileSync(join(projectDirectory, 'MIGRATION.md'), 'utf8'), /#1/);
        assert.match(readFileSync(join(projectDirectory, 'ANNOUNCEMENT.md'), 'utf8'), /switch to \/new/);
      }
    });
  }
});
