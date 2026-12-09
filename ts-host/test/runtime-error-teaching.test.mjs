import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createNatlangRuntime, Folder, loadVirtualNatlang } from '../dist/index.js';
import { compileScopeSnippet } from '../dist/compiler/scope.js';
import { NL_TAG_SYNTAX_ERROR } from '../dist/compiler/inline.js';
import { session as openSession, ts as tsModule } from './support/natlang.mjs';

/** Run one eval snippet inside a real NatLang runtime call and return the tool output text. */
async function evalInRuntime(code, { answer = { source_id: 's1', quote: 'ok' }, services = {}, types = '' } = {}) {
  const outputs = [];
  let rootTurns = 0;
  const model = async request => {
    const opening = String(request.messages[1]?.content ?? '');
    if (!opening.includes('root(')) {
      return { calls: [['return_result', { status: 'success', value: answer }]] };
    }
    rootTurns++;
    if (rootTurns === 1) return { calls: [['eval', { code }]] };
    outputs.push(String(request.messages.at(-1)?.content ?? ''));
    return { calls: [['return_result', { status: 'success', value: 'done' }]] };
  };
  const runtime = createNatlangRuntime({ model, services, seed: { mode: 'backend' } });
  const files = {
    ...(types ? { 'types.ts': types } : {}),
    'root.nl': '---\nargs: { doc: string }\nreturns: string\n---\nProcess doc.\n',
  };
  const fn = loadVirtualNatlang(files, 'root.nl');
  await runtime.run(() => fn('hello'));
  return outputs[0] ?? '';
}

test('nl(...) and nl<T>(...) with non-template call syntax raise crisp tagged-template recovery error', async () => {
  // Object literal argument in eval (forensics: curriculum_decision_extract_chain)
  const objOut = await evalInRuntime(
    'const ev = await nl<Evidence>({ source_id: "s1", quote: doc }); ev',
    { types: 'export type Evidence = { source_id: string; quote: string };\n' },
  );
  assert.match(objOut, /nl-not-tag:/);
  assert.ok(objOut.includes(NL_TAG_SYNTAX_ERROR), `expected NL_TAG_SYNTAX_ERROR, got:\n${objOut}`);

  // Zero-argument nl<Evidence>()
  const emptyOut = await evalInRuntime(
    'const ev = await nl<Evidence>(); ev',
    { types: 'export type Evidence = { source_id: string; quote: string };\n' },
  );
  assert.match(emptyOut, /nl-not-tag:/);
  assert.ok(emptyOut.includes(NL_TAG_SYNTAX_ERROR), `expected NL_TAG_SYNTAX_ERROR, got:\n${emptyOut}`);

  // Runtime string expression preserves runtime-built diagnosis AND teaches tagged-template syntax
  const runtimeStrOut = await evalInRuntime(
    'const prompt = "Extract evidence from " + doc;\nconst ev = await nl<Evidence>(prompt); ev',
    { types: 'export type Evidence = { source_id: string; quote: string };\n' },
  );
  assert.match(runtimeStrOut, /nl-not-tag:/);
  assert.match(runtimeStrOut, /nl takes its instructions written in place, not as text built at run time/);
  assert.ok(runtimeStrOut.includes(NL_TAG_SYNTAX_ERROR), `expected NL_TAG_SYNTAX_ERROR, got:\n${runtimeStrOut}`);

  // Valid forms continue to work: tagged template, nl.with(...) tagged template, and desugared literal call
  const tagOut = await evalInRuntime(
    'const ev = await nl<Evidence>`Extract evidence from doc.`(doc); ev.source_id',
    { types: 'export type Evidence = { source_id: string; quote: string };\n' },
  );
  assert.match(tagOut, /^"s1"/);

  const withOut = await evalInRuntime(
    'const ev = await nl.with<Evidence>({ doc })`Extract evidence from doc.`(); ev.source_id',
    { types: 'export type Evidence = { source_id: string; quote: string };\n' },
  );
  assert.match(withOut, /^"s1"/);

  const literalCallOut = await evalInRuntime(
    'const ev = await nl<Evidence>("Extract evidence from doc."); ev.source_id',
    { types: 'export type Evidence = { source_id: string; quote: string };\n' },
  );
  assert.match(literalCallOut, /^"s1"/);

  // Standalone compileScopeSnippet (without options.analyze) also rejects nl(...) and allows locally shadowed nl
  const standaloneBad = compileScopeSnippet('const ev = await nl<Evidence>({ source_id: "s1" }); ev');
  assert.equal(standaloneBad.ok, false);
  assert.equal(standaloneBad.diagnostics[0]?.code, 'nl-not-tag');
  assert.equal(standaloneBad.diagnostics[0]?.message, NL_TAG_SYNTAX_ERROR);

  const standaloneShadowed = compileScopeSnippet('const nl = (x: { a: number }) => x.a;\nconst v = nl({ a: 1 }); v');
  assert.equal(standaloneShadowed.ok, true);
});

test('read_code(repoFile) instructs parsing/searching the returned string in eval rather than printing the whole file', async () => {
  const withRepo = openSession(
    { type: '() => string', instructions: 'Inspect repo.', codebase: { helper: tsModule('helper', 'export default function helper(): number { return 1; }') } },
    { services: { repo: { read: () => 'def accel(): pass\n', files: () => ['accelerator.py'] } } },
  );
  const res = withRepo.session.apply('read_code', { name: 'accelerator.py' });
  assert.equal(res.kind, 'rejected');
  assert.match(
    res.text,
    /Use repo\.read\("accelerator\.py"\) in eval to read data or repository files, and parse or search the returned string in TypeScript inside `eval` rather than printing the whole file\./,
  );
});

test('synchronous .then is not a function in eval appends crisp recovery hint without false positives', async () => {
  const repoService = {
    files: () => ['accelerator.py', 'trainer.py'],
    read: () => 'state = 0\n',
  };
  const thenErr = await evalInRuntime(
    'const files = await repo.files().then((list: string[]) => list.length); files',
    { services: { repo: repoService } },
  );
  assert.match(thenErr, /\.then is not a function/);
  assert.match(
    thenErr,
    /That call returned a synchronous value, not a Promise; use the result directly \(or with `await`, which accepts sync values\) instead of `\.then\(\)`\./,
  );

  // Unrelated "is not a function" TypeError must NOT receive the sync-.then hint
  const otherErr = await evalInRuntime(
    'const x: any = { foo: 42 }; x.foo()',
    { services: { repo: repoService } },
  );
  assert.match(otherErr, /is not a function/);
  assert.doesNotMatch(otherErr, /returned a synchronous value, not a Promise/);
});

test('write_file, edit_file, and editor emit non-blocking stub / dropped-export warnings only for existing JS/TS stub/export files', async () => {
  const initialApp = 'export function Split(arr: number[]): number[] {\n  throw new Error("not implemented");\n}\n';
  const folder = Folder.fromFiles({
    'app.ts': initialApp,
    'plain.ts': 'const answer = 42;\n',
    'notes.md': '# Notes\nexport function Split() { throw new Error("not implemented"); }\n',
  });
  const { session, lam } = openSession({
    type: '() => string',
    subtype: 'directory-reducer',
    instructions: 'Implement Split in app.ts.',
  });
  lam.projectTransaction = await folder.beginTransaction();
  try {
    // 1. Model adds export function implement(...) while leaving Split's "not implemented" stub intact -> warns, still ok
    const stillStub = await session.applyAsync('write_file', {
      path: 'app.ts',
      content: `${initialApp}\nexport function implement(arr: number[]): number[] { return arr.filter(x => x % 2 === 0); }\n`,
    });
    assert.equal(stillStub.kind, 'ok');
    assert.match(stillStub.text, /Note: app\.ts still throws 'not implemented'/);
    assert.doesNotMatch(stillStub.text, /removed previously exported/);

    // 2. Model replaces file with export function implement(...) dropping Split -> warns naming Split, still ok
    const droppedExport = await session.applyAsync('write_file', {
      path: 'app.ts',
      content: 'export function implement(arr: number[]): number[] { return arr.filter(x => x % 2 === 0); }\n',
    });
    assert.equal(droppedExport.kind, 'ok');
    assert.match(droppedExport.text, /Note: app\.ts removed previously exported function\(s\): Split — keep and implement the existing exported function signature\./);

    // 3. Follow-up edit_file on app.ts still missing Split AND reintroducing case-insensitive "Not Implemented" -> warns about both against original baseline
    const bothProblems = await session.applyAsync('edit_file', {
      path: 'app.ts',
      find: 'return arr.filter(x => x % 2 === 0);',
      replace_with: 'throw new Error("Not Implemented");',
    });
    assert.equal(bothProblems.kind, 'ok');
    assert.match(bothProblems.text, /Note: app\.ts still throws 'not implemented' and removed previously exported function\(s\): Split/);

    // 4. editor str_replace leaving stub/dropped export also surfaces the warning
    const editorRes = await session.applyAsync('editor', {
      command: 'str_replace',
      path: 'app.ts',
      old_str: 'Not Implemented',
      new_str: 'not implemented',
    });
    assert.equal(editorRes.kind, 'ok');
    assert.match(editorRes.text, /Note: app\.ts still throws 'not implemented' and removed previously exported function\(s\): Split/);

    // 5. Proper implementation of Split -> NO warning
    const fixed = await session.applyAsync('write_file', {
      path: 'app.ts',
      content: 'export function Split(arr: number[]): number[] {\n  return arr.filter(x => x % 2 === 0);\n}\n',
    });
    assert.equal(fixed.kind, 'ok');
    assert.doesNotMatch(fixed.text, /Note:/);

    // 6. Keeping Split via `export const Split = ...` -> NO warning
    const constExport = await session.applyAsync('write_file', {
      path: 'app.ts',
      content: 'export const Split = (arr: number[]): number[] => arr.filter(x => x % 2 === 0);\n',
    });
    assert.equal(constExport.kind, 'ok');
    assert.doesNotMatch(constExport.text, /Note:/);

    // 7. read_file never gets a receipt warning appended
    const readRes = await session.applyAsync('read_file', { path: 'app.ts' });
    assert.equal(readRes.kind, 'ok');
    assert.doesNotMatch(readRes.text, /Note:/);

    // 8. Newly created .ts file (did not exist before) -> NO warning even if it throws "not implemented"
    const newTs = await session.applyAsync('write_file', {
      path: 'scratch.ts',
      content: 'export function todo() { throw new Error("not implemented"); }\n',
    });
    assert.equal(newTs.kind, 'ok');
    assert.doesNotMatch(newTs.text, /Note:/);

    // 9. Non-JS/TS existing file (.md) -> NO warning
    const mdEdit = await session.applyAsync('write_file', {
      path: 'notes.md',
      content: '# Updated notes\nthrow new Error("not implemented");\n',
    });
    assert.equal(mdEdit.kind, 'ok');
    assert.doesNotMatch(mdEdit.text, /Note:/);

    // 10. Existing .ts file with no initial export function and no "not implemented" -> NO warning
    const plainEdit = await session.applyAsync('write_file', {
      path: 'plain.ts',
      content: 'const answer = 43;\n',
    });
    assert.equal(plainEdit.kind, 'ok');
    assert.doesNotMatch(plainEdit.text, /Note:/);
  } finally {
    lam.projectTransaction.abort();
  }
});
