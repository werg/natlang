import assert from 'node:assert/strict';
import test from 'node:test';
import * as core from '../dist/index.js';
import { workerdPlatform } from '../dist/core/workerd.js';
import { checkEvalFields, analyzeEvalSnippet } from '../dist/compiler/eval-check.js';
import { toPiContext } from '../dist/model/pi-translation.js';

const scope = { types: {}, inputs: [], locals: [], captures: [], imports: [] };
const nl = body => `---\nargs: {}\nreturns: string\n---\n${body}`;

test('unknown runtime names reject, while erased types and safe typeof probes remain legal', () => {
  for (const code of ['missingHelper();', 'const record = { missingHelper };', 'const known = 1; console.log(knwon);',
    'class Child extends MissingBase {}', 'type OnlyType = string; console.log(OnlyType);'])
    assert.ok(checkEvalFields(code, scope).some(d => d.code === 'unbound-name'), code);
  for (const code of ['const value: MissingType = 1; console.log(value);',
    'type T = typeof MissingType; console.log(1);', 'interface Child extends MissingInterface {}', 'console.log(typeof missingHelper);',
    'console.log(typeof (missingHelper as unknown));', 'const missingHelper = () => 1; console.log(missingHelper());'])
    assert.deepEqual(checkEvalFields(code, scope), [], code);
  assert.ok(checkEvalFields('console.log(typeof missingHelper.field);', scope).some(d => d.code === 'unbound-name'));
  assert.deepEqual(checkEvalFields('missingHelper();', { ...scope, checkUnknownBindings: false }), []);
  assert.ok(checkEvalFields('secret.read();', { ...scope, unavailableServices: ['secret'], checkUnknownBindings: false })
    .some(d => d.code === 'callable-scope'));
});

for (const mode of ['node', 'workerd']) {
  const platformFor = () => mode === 'node' ? core.nodePlatform() : workerdPlatform({
    realm: { call(body, params, args) { return Function(...params, body)(...args); } },
  });
  for (const checkEvalBindings of [true, false]) test(`${mode} preflight rejects before effects; explicit legacy optout ${checkEvalBindings}`, async () => {
    let writes = 0;
    const platform = platformFor();
    const rt = core.createNatlangRuntime({ platform, calls: false, checkEvalBindings,
      services: { svc: { write() { writes++; } } },
      agent: async session => {
        const result = await session.applyAsync('eval', { code: 'console.log(inputs.token, read_inputs().token); svc.write(); missingHelper();', finish: false });
        assert.equal(result.kind, checkEvalBindings ? 'rejected' : 'error', result.text);
        assert.match(result.text, /missingHelper/);
        if (checkEvalBindings) assert.ok(result.codes.includes('unbound-name'), result.text);
        const finish = await session.applyAsync('eval', { code: 'return "recovered";', finish: true });
        assert.equal(finish.kind, 'completed', finish.text);
      } });
    try {
      const project = core.compileVirtualProject({ root: '/preflight', files: {
        'owner.ts': 'import judge from "./judge.nl"; export default async function owner():Promise<string>{return await judge("bound");}',
        'judge.nl': '---\nargs:\n  token: string\nreturns: string\n---\nReturn the result.',
      } }, core, { platform });
      assert.equal(project.ok, true, JSON.stringify(project.diagnostics));
      assert.equal(await rt.run(() => project.require('owner.ts').default()), 'recovered');
      assert.equal(writes, checkEvalBindings ? 0 : 1);
    } finally { rt.close(); }
  });

  test(`${mode} inline calls and persistent eval helpers retain real injected bindings`, async () => {
    const platform = platformFor(); let seen = 0;
    const rt = core.createNatlangRuntime({ platform, calls: false, agent: async session => {
      seen++;
      if (session.lam.functionName === 'owner') {
        const first = await session.applyAsync('eval', { code: 'function suffix(v:string):string { return v + "!"; }', finish: false });
        assert.equal(first.kind, 'ok', first.text);
        const second = await session.applyAsync('eval', { code: 'const judge = nl.with<string>({ label: suffix("bound") })`Return the supplied label.`; return await judge();', finish: true });
        assert.equal(second.kind, 'completed', second.text);
      } else {
        const bad = await session.applyAsync('eval', { code: 'missingInlineHelper();', finish: false });
        assert.ok(bad.codes.includes('unbound-name'), bad.text);
        const result = await session.applyAsync('eval', { code: 'console.log(read_code("nl")); console.log(transcript); console.log(NatlangContext.empty()); return label;', finish: true });
        assert.equal(result.kind, 'completed', result.text);
      }
    } });
    try {
      const project = core.compileVirtualProject({ root: '/inline', files: { 'entry.ts': 'import owner from "./owner.nl"; export default async function entry():Promise<string>{return await owner();}', 'owner.nl': nl('Ask a child for the label.') } }, core, { platform });
      assert.equal(project.ok, true, JSON.stringify(project.diagnostics));
      assert.equal(await rt.run(() => project.require('entry.ts').default()), 'bound!');
      assert.equal(seen, 2);
    } finally { rt.close(); }
  });
}

test('Luna/Pi opening advertises admitted callables and ports without unavailable helper names', async () => {
  let opening;
  const platform = core.nodePlatform();
  const rt = core.createNatlangRuntime({ platform, calls: false,
    services: { allowedPort: { read() {} }, hiddenPort: { read() {} } },
    serviceScopes: { hiddenPort: ['unavailableHelper.nl'] },
    model: async request => {
      opening = request;
      return { calls: [['return_result', { status: 'success', value: 'done' }]] };
    } });
  try {
    const project = core.compileVirtualProject({ root: '/opening', files: {
      'entry.ts': 'import owner from "./owner.nl"; export default async function entry():Promise<string>{return await owner();}',
      'owner.nl': nl('Return the text done.'), 'owner/availableHelper.nl': nl('Return supplied text.'),
    } }, core, { platform });
    assert.equal(project.ok, true, JSON.stringify(project.diagnostics));
    assert.equal(await rt.run(() => project.require('entry.ts').default()), 'done');
    const priming = opening.messages.filter(m => m.natlang_host_generated);
    assert.ok(priming.length);
    const actual = JSON.stringify(toPiContext(opening, { api: 'openai-codex-responses', provider: 'openai-codex', id: 'gpt-6-luna' }));
    assert.doesNotMatch(actual, /unavailableHelper|hiddenPort/);
    assert.match(actual, /availableHelper/);
    assert.match(actual, /allowedPort/);
  } finally { rt.close(); }
});


test('platform globals stay usable without weakening network or unknown-name guards', async () => {
  for (const network of [true, false]) {
    const platform = core.nodePlatform();
    const rt = core.createNatlangRuntime({ platform, network, calls: false, agent: async session => {
      if (!network) {
        const denied = await session.applyAsync('eval', { code: 'await fetch("https://example.test");', finish: false });
        assert.equal(denied.kind, 'rejected', denied.text);
        assert.match(denied.text, /Network access is turned off/);
      }
      const allowed = await session.applyAsync('eval', { code: 'const url = new URL("https://example.test/a"); const signal = new AbortController().signal; const map = new Map<string, number>(); map.set("x", 3); console.log(typeof setTimeout, signal.aborted);' + (network ? 'console.log(typeof fetch);' : '') + 'return url.hostname;', finish: true });
      assert.equal(allowed.kind, 'completed', allowed.text);
    } });
    try {
      const project = core.compileVirtualProject({ root: '/globals', files: {
        'entry.ts': 'import judge from "./judge.nl"; export default async function entry():Promise<string>{return await judge();}',
        'judge.nl': nl('Return the host and available fetch kind.'),
      } }, core, { platform });
      assert.equal(project.ok, true, JSON.stringify(project.diagnostics));
      assert.equal(await rt.run(() => project.require('entry.ts').default()), 'example.test');
    } finally { rt.close(); }
  }
  const analysis = analyzeEvalSnippet('const map = new Map<string,number>(); const result = nl<number>`Return the entry count.`(map);',
    { ...scope, globals: Object.getOwnPropertyNames(globalThis) });
  assert.deepEqual(analysis.diagnostics, []);
  assert.match(analysis.plans[0].parameters[0].type.text, /Map<string, number>/, 'native ES Map keeps its declared type');
});

test('host realm exposes only its declared globals; lookup never runs a getter', async () => {
  const { globalBindingNames } = await import('../dist/native/realm.js');
  let reads = 0;
  const globals = Object.create({ inheritedHostValue: 'inherited' });
  Object.defineProperty(globals, 'hostValue', { get() { reads++; return 'host'; } });
  const names = globalBindingNames(globals);
  assert.equal(reads, 0);
  assert.ok(names.includes('inheritedHostValue'));
  const platform = workerdPlatform({ realm: { globalBindings: names,
    call(body, params, args) { return Function('hostValue', ...params, body)('host', ...args); } } });
  const rt = core.createNatlangRuntime({ platform, calls: false, agent: async session => {
    const missing = await session.applyAsync('eval', { code: 'undeclaredHostValue();', finish: false });
    assert.ok(missing.codes.includes('unbound-name'), missing.text);
    const result = await session.applyAsync('eval', { code: 'return hostValue;', finish: true });
    assert.equal(result.kind, 'completed', result.text);
  } });
  try {
    const project = core.compileVirtualProject({ root: '/host-global', files: {
      'entry.ts': 'import judge from "./judge.nl"; export default async function entry():Promise<string>{return await judge();}',
      'judge.nl': nl('Return the host value.'),
    } }, core, { platform });
    assert.equal(project.ok, true, JSON.stringify(project.diagnostics));
    assert.equal(await rt.run(() => project.require('entry.ts').default()), 'host');
  } finally { rt.close(); }
});

test('unbound native tool names in eval emit one-sentence recovery tailored to whether folder is in scope', () => {
  const withFolder = { ...scope, inputs: [{ name: 'folder', type: 'Folder' }], offeredTools: ['read_file', 'list_files', 'bash'] };
  for (const toolName of ['read_file', 'list_files', 'bash']) {
    const diags = checkEvalFields(`${toolName}("a.txt");`, withFolder);
    assert.ok(diags.some(d => d.code === 'unbound-name' &&
      d.message === `${toolName} is a tool, not an eval function; call the ${toolName} tool directly or use await folder.file("...").readText() in eval.`),
      JSON.stringify(diags));
  }
  const withoutFolder = { ...scope, offeredTools: ['read_page', 'compact_history'] };
  const noFolderDiags = checkEvalFields('read_page("amber", 1);', withoutFolder);
  assert.ok(noFolderDiags.some(d => d.code === 'unbound-name' &&
    d.message === 'read_page is a tool, not an eval function; call the read_page tool directly.'),
    JSON.stringify(noFolderDiags));
});

test('neuralese-opaque-access and neuralese-condition hints show await read(value)', () => {
  const opaqueScope = { ...scope, inputs: [{ name: 'note', type: 'Neuralese<string>' }] };
  const opaque = analyzeEvalSnippet('note.length', opaqueScope);
  assert.ok(opaque.diagnostics.some(d => d.code === 'neuralese-opaque-access' && /await read\(value\)/.test(d.message)),
    JSON.stringify(opaque.diagnostics));
  const cond = analyzeEvalSnippet('if (note) { console.log(1); }', opaqueScope);
  assert.ok(cond.diagnostics.some(d => d.code === 'neuralese-condition' && /await read\(value\)/.test(d.message)),
    JSON.stringify(cond.diagnostics));
});

test('eval output clarifies stored-local preview cutoff when full console output was printed and deduplicates line arrays', async () => {
  const { session: open } = await import('./support/natlang.mjs');
  const { session } = open({ type: '() => string', instructions: 'Inspect.' });
  const text = Array.from({ length: 12 }, (_, i) => `line-${i}: ${'x'.repeat(30)}`).join('\n');
  // Transformed console print (line numbers added): console is complete, so Stored local clarifies only the preview is shortened.
  const numbered = await session.applyAsync('eval', {
    code: `const content = ${JSON.stringify(text)}; console.log(content.split("\\n").map((l, i) => (i + 1) + ": " + l).join("\\n"));`,
  });
  assert.equal(numbered.kind, 'ok', numbered.text);
  assert.doesNotMatch(numbered.text, /\nundefined\b/);
  assert.match(numbered.text, /only this stored-local preview is shortened, content holds the complete value/);
  // Line array printed via join("\n") is deduplicated completely without <<cut off>>.
  const joined = await session.applyAsync('eval', {
    code: `const lines = content.split("\\n"); console.log(lines.join("\\n"));`,
  });
  assert.equal(joined.kind, 'ok', joined.text);
  assert.match(joined.text, /Stored local lines = \(printed above, 12 lines\)\./);
  assert.doesNotMatch(joined.text, /<<cut off/);
  // Cross-turn transient helper shadowing a prior local removes stale local state.
  const first = await session.applyAsync('eval', { code: 'const x = 1; x' });
  assert.equal(first.value, 1);
  const shadowed = await session.applyAsync('eval', { code: 'function x() { return 42; } x()' });
  assert.equal(shadowed.kind, 'ok', shadowed.text);
  assert.equal(shadowed.value, 42);
  const next = await session.applyAsync('eval', { code: 'x()' });
  assert.equal(next.kind, 'ok', next.text);
  assert.equal(next.value, 42);
});
