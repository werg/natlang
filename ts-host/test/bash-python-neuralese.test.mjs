import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createNatlangRuntime,
  Folder,
  loadNatlang,
  NeuraleseHandleTable,
  runFolderBash,
  runFolderPython,
} from '../dist/index.js';
import { isNeuraleseRef, neuraleseRef } from '../dist/native/neuralese.js';
import { resolveWholeHandleInput } from '../dist/native/neuralese-handles.js';

function makeRef(letter, type = 'Neuralese<string>', extra = {}) {
  return neuraleseRef(type, `nzs1_${letter.repeat(52)}`, extra.stopGradient ?? false, extra.sourceOccurrence);
}

test('bash natlang ask --neuralese pipes live NeuraleseRef losslessly into downstream ask and read', async () => {
  const folder = Folder.fromFiles({ 'doc.txt': 'Revenue rose 14% year over year.\n' });
  const ref1 = makeRef('a', 'Neuralese<string>', { stopGradient: true, sourceOccurrence: 'call-1#node-1' });
  const seen = [];
  const ask = async (instruction, returns, input) => {
    seen.push({ instruction, returns, input });
    if (instruction.includes('distill')) return ref1;
    if (instruction.includes('revenue')) {
      assert.ok(isNeuraleseRef(input), 'downstream ask must receive live NeuraleseRef, not string');
      assert.strictEqual(input, ref1);
      assert.equal(input.$neuralese.stop_gradient, true);
      assert.equal(input.$neuralese.source_occurrence, 'call-1#node-1');
      return true;
    }
    throw new Error(`unexpected ask: ${instruction}`);
  };
  const read = async value => {
    assert.strictEqual(value, ref1);
    return 'Revenue increased 14% YoY';
  };
  const piped = await runFolderBash(
    folder,
    'cat doc.txt | natlang ask --neuralese "distill the key claims" | natlang ask "answer: is revenue up?" --returns boolean',
    { ask, read },
  );
  assert.equal(piped.exitCode, 0, piped.stderr);
  assert.equal(piped.stdout, 'true\n');
  assert.equal(seen[0].returns, 'Neuralese<string>');
  assert.equal(seen[1].returns, 'boolean');

  const decoded = await runFolderBash(
    folder,
    'cat doc.txt | natlang ask --neuralese "distill the key claims" | natlang read',
    { ask, read },
  );
  assert.equal(decoded.exitCode, 0, decoded.stderr);
  assert.equal(decoded.stdout, 'Revenue increased 14% YoY\n');
});

test('bash fan-out over --files --neuralese and fan-in pipe pass NeuraleseRef[] to downstream ask and read', async () => {
  const folder = Folder.fromFiles({
    'notes/a.md': 'Alpha notes',
    'notes/b.md': 'Beta notes',
  });
  const refA = makeRef('a');
  const refB = makeRef('b');
  const refMerged = makeRef('m');
  const byId = new Map([
    [refA.$neuralese.id, 'summary(Alpha)'],
    [refB.$neuralese.id, 'summary(Beta)'],
    [refMerged.$neuralese.id, 'merged(Alpha+Beta)'],
  ]);
  let fanInInput;
  const ask = async (instruction, returns, input) => {
    if (instruction === 'summarize') {
      assert.equal(returns, 'Neuralese<string>');
      return input.path === 'notes/a.md' ? refA : refB;
    }
    if (instruction === 'merge summaries') {
      assert.equal(returns, 'Neuralese<string>');
      fanInInput = input;
      return refMerged;
    }
    throw new Error(`unexpected: ${instruction}`);
  };
  const read = async value => isNeuraleseRef(value) ? byId.get(value.$neuralese.id) : value;
  const result = await runFolderBash(
    folder,
    'natlang ask --files "notes/*.md" --neuralese "summarize" | cut -f2 | natlang ask --neuralese "merge summaries" | natlang read',
    { ask, read },
  );
  assert.equal(result.exitCode, 0, result.stderr);
  assert.equal(result.stdout, 'merged(Alpha+Beta)\n');
  assert.ok(Array.isArray(fanInInput), 'fan-in input must be an array of NeuraleseRefs');
  assert.deepEqual(fanInInput, [refA, refB]);
});

test('bash JSONL pipelines, natlang call, and natlang read carry live NeuraleseRefs across stages', async () => {
  const folder = Folder.fromFiles({
    'rows.jsonl': '{"id":1,"text":"up"}\n{"id":2,"text":"down"}\n',
  });
  const ref1 = makeRef('c');
  const ref2 = makeRef('d');
  const refOut1 = makeRef('e');
  const refOut2 = makeRef('f');
  const byId = new Map([
    [ref1.$neuralese.id, 'enc:1'],
    [ref2.$neuralese.id, 'enc:2'],
    [refOut1.$neuralese.id, 'cls:up'],
    [refOut2.$neuralese.id, 'cls:down'],
  ]);
  const callSeen = [];
  const ask = async (instruction, returns, input) => {
    if (instruction === 'encode record') {
      assert.equal(returns, 'Neuralese<string>');
      return input.id === 1 ? ref1 : ref2;
    }
    if (instruction === 'encode wrapped') {
      return { id: input.id, state: input.id === 1 ? ref1 : ref2 };
    }
    if (instruction === 'classify') {
      assert.ok(isNeuraleseRef(input), 'JSONL bare handle line should rehydrate to live NeuraleseRef');
      return input === ref1 ? 'positive' : 'negative';
    }
    throw new Error(`unexpected ask: ${instruction}`);
  };
  const call = async (name, input, mode) => {
    callSeen.push({ name, input, mode });
    if (name === 'classify_wrap') {
      assert.ok(isNeuraleseRef(input.state));
      return { id: input.id, verdict: input.state === ref1 ? refOut1 : refOut2 };
    }
    if (name === 'echo_ref') {
      assert.ok(isNeuraleseRef(input));
      return input === ref1 ? refOut1 : refOut2;
    }
    throw new Error(`unexpected call: ${name}`);
  };
  const read = async value => isNeuraleseRef(value) ? byId.get(value.$neuralese.id) : value;

  const bareJsonl = await runFolderBash(
    folder,
    'cat rows.jsonl | natlang ask --jsonl --neuralese "encode record" | natlang ask --jsonl "classify"',
    { ask, call, read },
  );
  assert.equal(bareJsonl.exitCode, 0, bareJsonl.stderr);
  assert.equal(bareJsonl.stdout, 'positive\nnegative\n');

  const nestedJsonl = await runFolderBash(
    folder,
    'cat rows.jsonl | natlang ask --jsonl --returns "{ id: number, state: Neuralese<string> }" "encode wrapped" | natlang call classify_wrap --jsonl | natlang read --jsonl',
    { ask, call, read },
  );
  assert.equal(nestedJsonl.exitCode, 0, nestedJsonl.stderr);
  assert.equal(nestedJsonl.stdout, '{"id":1,"verdict":"cls:up"}\n{"id":2,"verdict":"cls:down"}\n');

  const wholeCall = await runFolderBash(
    folder,
    'printf \'{"id":1,"text":"up"}\' | natlang ask --jsonl --neuralese "encode record" | natlang call echo_ref | natlang read',
    { ask, call, read },
  );
  assert.equal(wholeCall.exitCode, 0, wholeCall.stderr);
  assert.equal(wholeCall.stdout, 'cls:up\n');
  assert.equal(callSeen.at(-1).mode, 'whole');
});

test('bash reports crisp recovery errors for --filter --neuralese and unknown handles, and persists handles across calls', async () => {
  const folder = Folder.fromFiles({ 'doc.txt': 'hello' });
  const ref = makeRef('g');
  const handles = new NeuraleseHandleTable();
  const ask = async () => ref;
  const read = async value => isNeuraleseRef(value) ? 'decoded-g' : value;

  const badFlags = await runFolderBash(folder, 'cat doc.txt | natlang ask --filter --neuralese "keep?"', { ask, read, neuraleseHandles: handles });
  assert.notEqual(badFlags.exitCode, 0);
  assert.match(badFlags.stderr, /--filter cannot be combined with --neuralese/);

  const unknown = await runFolderBash(folder, 'natlang read @nlref:999', { ask, read, neuraleseHandles: handles });
  assert.notEqual(unknown.exitCode, 0);
  assert.match(unknown.stderr, /Unknown Neuralese handle "@nlref:999"/);

  // Separate bash invocations sharing the same session handle table.
  const first = await runFolderBash(folder, 'cat doc.txt | natlang ask --neuralese "encode" > saved.ref', { ask, read, neuraleseHandles: handles });
  assert.equal(first.exitCode, 0, first.stderr);
  const second = await runFolderBash(folder, 'natlang read "$(cat saved.ref)"', { ask, read, neuraleseHandles: handles });
  assert.equal(second.exitCode, 0, second.stderr);
  assert.equal(second.stdout, 'decoded-g\n');
});

test('Python Neuralese[T], NeuraleseRef, read, wait, call, iterate_on, and lossless bridge parity', async () => {
  const folder = Folder.fromFiles({});
  const handles = new NeuraleseHandleTable();
  const refA = makeRef('a', 'Neuralese<string>', { sourceOccurrence: 'py#1' });
  const refB = makeRef('b', 'Neuralese<string>', { sourceOccurrence: 'py#2' });
  const refMerged = makeRef('m', 'Neuralese<string>');
  const refStep1 = makeRef('s', 'Neuralese<string>');
  const refStep2 = makeRef('t', 'Neuralese<string>');
  const byId = new Map([
    [refA.$neuralese.id, 'text-a'],
    [refB.$neuralese.id, 'text-b'],
    [refMerged.$neuralese.id, 'merged-ab'],
    [refStep1.$neuralese.id, 'step-1'],
    [refStep2.$neuralese.id, 'step-2'],
  ]);
  const seenNl = [];
  const seenCall = [];
  const host = {
    neuraleseHandles: handles,
    nl: (instructions, returns) => async (...args) => {
      seenNl.push({ instructions, returns, args });
      if (instructions === 'encode') return args[0] === 'A' ? refA : refB;
      if (instructions === 'merge') {
        assert.ok(Array.isArray(args[0]) && args[0].length === 2);
        assert.strictEqual(args[0][0], refA);
        assert.strictEqual(args[0][1], refB);
        return refMerged;
      }
      if (instructions === 'inspect dataclass') {
        assert.strictEqual(args[0].summary, refA);
        assert.equal(args[0].rank, 3);
        return true;
      }
      if (instructions === 'sync-check') {
        assert.strictEqual(args[0], refA);
        return 'sync-ok';
      }
      throw new Error(`unexpected nl: ${instructions}`);
    },
    read: async value => isNeuraleseRef(value) ? byId.get(value.$neuralese.id) : value,
    call: async (name, args, kwargs) => {
      seenCall.push({ name, args, kwargs });
      const target = kwargs?.doc ?? args[0];
      assert.ok(isNeuraleseRef(target));
      return target === refMerged ? 'called-merged' : 'called-other';
    },
    iterateOn: (step, initial) => {
      let maxSteps = 10;
      const api = {
        withLimit: limit => { maxSteps = limit.maxSteps; return api; },
        until: async done => {
          let state = initial;
          for (let i = 0; i < maxSteps; i++) {
            if (await done(state)) return state;
            state = await step(state);
          }
          return state;
        },
      };
      return api;
    },
  };

  const result = await runFolderPython(folder, `
import asyncio
from dataclasses import dataclass
from natlang import nl, Neuralese, NeuraleseRef, read, from_handle, call, wait, iterate_on, type_text

@dataclass
class Payload:
    summary: Neuralese[str]
    rank: int

types_checked = {
    'bare': type_text(Neuralese),
    'str': type_text(Neuralese[str]),
    'list': type_text(list[Neuralese[str]]),
    'dict': type_text(dict[str, Neuralese[int]]),
    'union': type_text(Neuralese[str] | None),
    'dc': type_text(Neuralese[Payload]),
}

nested_error = None
try:
    type_text(Neuralese[Neuralese[str]])
except TypeError as err:
    nested_error = str(err)

a, b = await asyncio.gather(
    nl[Neuralese[str]]('encode')('A'),
    nl[Neuralese[str]]('encode')('B'),
)
assert isinstance(a, NeuraleseRef)
assert str(a).startswith('@nlref:')
assert a.type == 'Neuralese<string>'

immut_error = None
try:
    a.extra = 1
except AttributeError as err:
    immut_error = str(err)

merged = await nl[Neuralese[str]]('merge')([a, b])
dc_ok = await nl[bool]('inspect dataclass')(Payload(summary=a, rank=3))
decoded_single = await read(merged)
decoded_list = await read([a, b])
decoded_plain = await read('plain-text')
decoded_handle_str = await read(str(a))
rehydrated = from_handle(str(b))
assert rehydrated == b

called_pos = await call('score.nl', merged)
called_kw = await call('score.nl', doc=merged)

def sync_worker(ref):
    try:
        checked = wait(nl[str]('sync-check')(ref))
        text = wait(read(ref))
        return f'{checked}:{text}'
    except RuntimeError as err:
        return f'jspi-unavailable:{err}'

sync_out = sync_worker(a)

steps = [0]
async def step_fn(state):
    steps[0] += 1
    return from_handle(str(b)) if steps[0] == 1 else merged

final_iter = await iterate_on(step_fn, a).with_limit(max_steps=5).until(lambda s: s == merged)
final_iter_text = await read(final_iter)

{
    'types': types_checked,
    'nested_error': nested_error,
    'immut_error': immut_error,
    'dc_ok': dc_ok,
    'decoded_single': decoded_single,
    'decoded_list': decoded_list,
    'decoded_plain': decoded_plain,
    'decoded_handle_str': decoded_handle_str,
    'called_pos': called_pos,
    'called_kw': called_kw,
    'sync_out': sync_out,
    'final_iter_text': final_iter_text,
    'returned_ref': merged,
}
`, host);

  assert.deepEqual(result.value.types, {
    bare: 'Neuralese<unknown>',
    str: 'Neuralese<string>',
    list: 'Neuralese<string>[]',
    dict: 'Record<string, Neuralese<number>>',
    union: 'Neuralese<string> | null',
    dc: 'Neuralese<{ summary: Neuralese<string>, rank: number }>',
  });
  assert.match(result.value.nested_error, /Neuralese\[Neuralese\[\.\.\.\]\]/);
  assert.match(result.value.immut_error, /immutable and opaque/);
  assert.equal(result.value.dc_ok, true);
  assert.equal(result.value.decoded_single, 'merged-ab');
  assert.deepEqual(result.value.decoded_list, ['text-a', 'text-b']);
  assert.equal(result.value.decoded_plain, 'plain-text');
  assert.equal(result.value.decoded_handle_str, 'text-a');
  assert.equal(result.value.called_pos, 'called-merged');
  assert.equal(result.value.called_kw, 'called-merged');
  assert.ok(
    result.value.sync_out === 'sync-ok:text-a' || /requires WebAssembly JSPI/.test(result.value.sync_out),
    `unexpected sync_out: ${result.value.sync_out}`,
  );
  assert.equal(result.value.final_iter_text, 'merged-ab');
  assert.strictEqual(result.value.returned_ref, refMerged, 'returned cell value must be the exact live JS NeuraleseRef');
  assert.equal(seenNl[0].returns, 'Neuralese<string>');
  assert.equal(seenCall.length, 2);
});

test('Python wait() executes nl[Neuralese[T]], read(), and call() synchronously under JSPI', () => {
  const indexUrl = new URL('../dist/index.js', import.meta.url).href;
  const neuraleseUrl = new URL('../dist/native/neuralese.js', import.meta.url).href;
  const script = `
    const { Folder, NeuraleseHandleTable, runFolderPython } = await import(${JSON.stringify(indexUrl)});
    const { isNeuraleseRef, neuraleseRef } = await import(${JSON.stringify(neuraleseUrl)});
    const refA = neuraleseRef('Neuralese<string>', 'nzs1_' + 'a'.repeat(52));
    const refB = neuraleseRef('Neuralese<string>', 'nzs1_' + 'b'.repeat(52));
    const handles = new NeuraleseHandleTable();
    const res = await runFolderPython(Folder.fromFiles({}), \`
from natlang import nl, Neuralese, read, call, wait
def run_sync_pipeline():
    ref = wait(nl[Neuralese[str]]('encode')('hello'))
    tagged = wait(call('tag.nl', ref))
    text = wait(read(tagged))
    return {'handle': str(tagged), 'text': text}
run_sync_pipeline()
\`, {
      neuraleseHandles: handles,
      nl: () => async () => refA,
      call: async (_name, args) => { if (!isNeuraleseRef(args[0])) throw new Error('expected ref'); return refB; },
      read: async v => v === refB ? 'decoded-sync-b' : 'wrong',
    });
    console.log(JSON.stringify(res.value));
  `;
  const out = execFileSync(process.execPath, ['--experimental-wasm-jspi', '--input-type=module', '-e', script], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const parsed = JSON.parse(out.trim());
  assert.match(parsed.handle, /^@nlref:\d+$/);
  assert.equal(parsed.text, 'decoded-sync-b');
});

test('cross-surface Bash -> python3 -> Bash Neuralese handle pipeline shares one session table', async () => {
  const folder = Folder.fromFiles({ 'notes/a.txt': 'A', 'notes/b.txt': 'B' });
  const refA = makeRef('a');
  const refB = makeRef('b');
  const refRefined = makeRef('r');
  const byId = new Map([
    [refA.$neuralese.id, 'alpha'],
    [refB.$neuralese.id, 'beta'],
    [refRefined.$neuralese.id, 'refined(alpha+beta)'],
  ]);
  const ask = async (_inst, returns, input) => {
    assert.equal(returns, 'Neuralese<string>');
    return input.path === 'notes/a.txt' ? refA : refB;
  };
  const nl = (instructions, returns) => async (...args) => {
    assert.equal(instructions, 'fuse in python');
    assert.equal(returns, 'Neuralese<string>');
    assert.deepEqual(args[0], [refA, refB]);
    return refRefined;
  };
  const read = async value => isNeuraleseRef(value) ? byId.get(value.$neuralese.id) : value;

  const cmd = `natlang ask --files "notes/*.txt" --neuralese "encode" | cut -f2 | python3 -c "import sys; from natlang import from_handle, nl, Neuralese; refs = [from_handle(line) for line in sys.stdin.read().splitlines() if line.strip()]; out = await nl[Neuralese[str]]('fuse in python')(refs); print(out)" | natlang read`;
  const result = await runFolderBash(folder, cmd, { ask, read, python: { nl } });
  assert.equal(result.exitCode, 0, result.stderr);
  assert.equal(result.stdout, 'refined(alpha+beta)\n');
});

test('NativeRuntime end-to-end: inferValueType sees Neuralese<T> and Neuralese<T>[] across bash, python, call, and read', async () => {
  const root = mkdtempSync(join(tmpdir(), 'natlang-bp-neuralese-'));
  mkdirSync(join(root, 'outer'));
  const nlFile = (args, returns, body, extra = '') =>
    `---\nargs: { ${Object.entries(args).map(([k, v]) => `${k}: ${v}`).join(', ')} }\nreturns: ${returns}\n${extra}---\n${body}\n`;
  writeFileSync(join(root, 'outer.nl'), nlFile({}, 'string', 'Run bash and python Neuralese pipelines.', 'kind: directory-reducer\n'));
  writeFileSync(join(root, 'outer', 'tag.nl'), nlFile({ doc: 'Neuralese<string>' }, 'Neuralese<string>', 'Tag the soft doc.'));
  const outer = loadNatlang(join(root, 'outer.nl'));

  const refA = makeRef('a');
  const refB = makeRef('b');
  const refTagged = makeRef('t');
  const refMerged = makeRef('m');
  const payloads = new Map([
    [refA.$neuralese.id, 'doc-a-decoded'],
    [refB.$neuralese.id, 'doc-b-decoded'],
    [refTagged.$neuralese.id, 'tagged-a-decoded'],
    [refMerged.$neuralese.id, 'merged-ab-decoded'],
  ]);
  const observedParamTypes = [];

  const runtime = createNatlangRuntime({
    agent: async session => {
      const fn = session.lam.functionName;
      if (fn === 'natlang.read') {
        const ref = session.lam.args.value;
        assert.ok(isNeuraleseRef(ref), 'natlang.read must receive live NeuraleseRef');
        session.lam.return = payloads.get(ref.$neuralese.id);
        return;
      }
      if (fn === 'natlang-ask') {
        const paramType = session.lam.type.params.fields[0]?.type;
        observedParamTypes.push({ body: session.lam.body.trim(), paramType: paramType?.kind, input: session.lam.args.input });
        if (session.lam.body.includes('encode-file')) {
          session.lam.return = session.lam.args.input.name === 'a.md' ? refA : refB;
          return;
        }
        if (session.lam.body.includes('merge-all')) {
          assert.ok(Array.isArray(session.lam.args.input) && session.lam.args.input.length === 2);
          assert.deepEqual(session.lam.args.input[0], refA);
          assert.deepEqual(session.lam.args.input[1], refB);
          assert.equal(paramType.kind, 'list');
          assert.equal(paramType.element.kind, 'neuralese');
          session.lam.return = refMerged;
          return;
        }
        if (session.lam.body.includes('check-single')) {
          assert.deepEqual(session.lam.args.input, refA);
          assert.equal(paramType.kind, 'neuralese');
          session.lam.return = true;
          return;
        }
      }
      if (fn === 'tag') {
        assert.deepEqual(session.lam.args.doc, refA);
        session.lam.return = refTagged;
        return;
      }
      if (fn === 'nl@python') {
        const paramType = session.lam.type.params.fields[0]?.type;
        assert.equal(paramType.kind, 'neuralese');
        assert.deepEqual(session.lam.args.input, refTagged);
        session.lam.return = 'python-saw-tagged';
        return;
      }
      // Outer directory reducer: exercise bash -> file -> python -> read across separate tool calls!
      const bash1 = await session.applyAsync('bash', {
        command: 'natlang ask --files "notes/*.md" --neuralese "encode-file" | cut -f2 > refs.txt && head -n 1 refs.txt | natlang ask --returns boolean "check-single"',
      });
      assert.equal(bash1.kind, 'ok', bash1.text);
      assert.equal(bash1.value.stdout, 'true\n');

      const bashFanIn = await session.applyAsync('bash', {
        command: 'cat refs.txt | natlang ask --neuralese "merge-all" | natlang read',
      });
      assert.equal(bashFanIn.kind, 'ok', bashFanIn.text);
      assert.equal(bashFanIn.value.stdout, 'merged-ab-decoded\n');

      const bashCall = await session.applyAsync('bash', {
        command: 'head -n 1 refs.txt | natlang call tag > tagged.ref && cat tagged.ref | natlang read',
      });
      assert.equal(bashCall.kind, 'ok', bashCall.text);
      assert.equal(bashCall.value.stdout, 'tagged-a-decoded\n');

      const py = await session.applyAsync('python', {
        code: `
from pathlib import Path
from natlang import from_handle, nl, call, read
first = from_handle(Path('refs.txt').read_text().splitlines()[0])
tagged = await call('tag', first)
checked = await nl[str]('inspect tagged')(tagged)
decoded = await read(tagged)
print(f'{checked}|{decoded}')
tagged
`,
      });
      assert.equal(py.kind, 'ok', py.text);
      assert.equal(py.value.stdout, 'python-saw-tagged|tagged-a-decoded');
      assert.deepEqual(py.value.value, refTagged, 'python tool record keeps live NeuraleseRef');
      assert.doesNotMatch(py.text, /\$neuralese/, 'model-facing python tool text shows @nlref handle, never raw $neuralese JSON');
      assert.match(py.text, /@nlref:/);

      session.lam.return = 'end-to-end-ok';
    },
  });

  const folder = Folder.fromFiles({ 'notes/a.md': 'Alpha', 'notes/b.md': 'Beta' });
  const answer = await runtime.run(() => folder.apply(outer));
  assert.equal(answer, 'end-to-end-ok');
  assert.ok(observedParamTypes.length >= 4);
});

test('resolveWholeHandleInput rejects unknown @nlref handles nested inside JSON instead of silently falling through', () => {
  const table = new NeuraleseHandleTable();
  const validToken = table.register(makeRef('z'));
  assert.deepEqual(
    resolveWholeHandleInput(JSON.stringify({ ok: validToken }), table).matched,
    true,
  );
  assert.throws(
    () => resolveWholeHandleInput('{"bad": "@nlref:999"}', table),
    /Unknown Neuralese handle "@nlref:999"/,
  );
});
