"""Targeted regression tests for repo-tracing AST oracle bugs, REPO_SERVICE_TEMPLATE helpers,
frontmatter double-quoting fail-closed validator, and strict_multidoc_neuralese fan-in tightening."""
from __future__ import annotations

import hashlib
import json
import random
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
NEURALESE_SRC = REPO_ROOT / 'training' / 'neuralese'
if str(NEURALESE_SRC) not in sys.path:
    sys.path.insert(0, str(NEURALESE_SRC))

from scripts.rl_tasks.common import nl_file, validate_nl_type_expr  # noqa: E402
from scripts.rl_tasks.sources import codebase, real_repo_tracing as rrt, strict_multidoc_neuralese as smn  # noqa: E402


def _node_binary() -> str | None:
    dev_dir = Path.home() / '.local' / 'share' / 'natlang-dev'
    if dev_dir.is_dir():
        candidates = sorted(dev_dir.glob('node-v24*/bin/node'))
        if candidates:
            return str(candidates[-1])
    return shutil.which('node')


def _run_node_ts(ts_source: str, tmp_path: Path, name: str) -> dict:
    node = _node_binary()
    if not node:
        pytest.skip('node binary not available')
    script = tmp_path / f'{name}.mts'
    script.write_text(ts_source, encoding='utf-8')
    proc = subprocess.run([node, str(script)], capture_output=True, text=True, check=False)
    assert proc.returncode == 0, f'node failed:\nstdout:\n{proc.stdout}\nstderr:\n{proc.stderr}'
    return json.loads(proc.stdout.strip())


# ------------------------------------------------------------------ 1. Oracle Bug #2: Function-body walking

def test_decorator_default_arg_and_annotation_calls_not_counted_in_function_body():
    files = {
        '__init__.py': '',
        'backends.py': (
            'def get_available_backends() -> list[str]:\n'
            '    return ["asyncio", "trio"]\n\n'
            'def make_default_tag() -> str:\n'
            '    return "v1"\n\n'
            'def make_return_hint():\n'
            '    return str\n'
        ),
        'plugin.py': (
            'import pytest\n'
            'from .backends import get_available_backends, make_default_tag, make_return_hint\n\n'
            '@pytest.fixture(params=get_available_backends())\n'
            'def anyio_backend(request, tag=make_default_tag()) -> make_return_hint():\n'
            '    return request.param\n'
        ),
        'caller_one.py': (
            'from .backends import get_available_backends\n\n'
            'def list_one():\n'
            '    return get_available_backends()\n'
        ),
        'caller_two.py': (
            'from . import backends\n\n'
            'def list_two():\n'
            '    return backends.get_available_backends()\n'
        ),
    }

    # real_repo_tracing analyzer + miner
    analysis = rrt.analyze_python_repo(files, 'demopkg')
    fn_info = analysis['functions']['plugin.py:anyio_backend']
    assert 'get_available_backends' not in fn_info['calls']
    assert 'get_available_backends' not in fn_info['bare_calls']
    assert 'make_default_tag' not in fn_info['calls']
    assert 'make_return_hint' not in fn_info['calls']

    questions = rrt.mine_tracing_questions(analysis, rng=random.Random(0))
    caller_q = next(q for q in questions if q['family'] == 'cross_file_callers' and q['target'] == 'get_available_backends')
    assert caller_q['answer'] == ['caller_one.py:list_one', 'caller_two.py:list_two']
    assert 'plugin.py:anyio_backend' not in caller_q['answer']

    # codebase analyzer + miner
    scans = codebase._analyze('demopkg', files)
    cb_fn = scans['plugin.py'][0].functions['plugin.py:anyio_backend']
    assert 'get_available_backends' not in cb_fn['calls']
    assert 'make_default_tag' not in cb_fn['calls']
    assert 'make_return_hint' not in cb_fn['calls']
    cb_qs = codebase._questions('demopkg', files, scans, random.Random(0))
    cb_caller_q = next(q for q in cb_qs if q[0] == 'callers' and q[1] == 'get_available_backends')
    assert cb_caller_q[2] == ['caller_one.py:list_one', 'caller_two.py:list_two']


# ------------------------------------------------------------------ 2. Oracle Bug #1: @property & attribute collisions

def test_property_skipped_and_external_or_unqualified_attribute_calls_rejected():
    files = {
        '__init__.py': '',
        'tensor_box.py': (
            'from functools import cached_property\n\n'
            'class TensorBox:\n'
            '    @property\n'
            '    def device(self):\n'
            '        return "cpu"\n\n'
            '    @cached_property\n'
            '    def layout(self):\n'
            '        return "strided"\n\n'
            '    def remove(self, key: str) -> None:\n'
            '        pass\n\n'
            '    def attach_hook(self, fn) -> None:\n'
            '        pass\n'
        ),
        'ops.py': (
            'def remove_entry(items: list, key: str) -> None:\n'
            '    pass\n\n'
            'def remove(path: str) -> None:\n'
            '    pass\n'
        ),
        'noise_torch.py': (
            'import os\n'
            'import torch\n\n'
            'def move_to_cpu(rng_types: list):\n'
            '    d = torch.device("cpu")\n'
            '    os.remove("/tmp/x")\n'
            '    rng_types.remove("a")\n'
            '    return d\n'
        ),
        'noise_imports_class_but_ambiguous.py': (
            'import os\n'
            'from .tensor_box import TensorBox\n\n'
            'def cleanup(rng_types: list, box: TensorBox):\n'
            '    os.remove("/tmp/y")\n'
            '    rng_types.remove("b")\n'
            '    box.attach_hook(lambda x: x)\n'
        ),
        'genuine_callers.py': (
            'from .ops import remove_entry\n'
            'from .tensor_box import TensorBox\n\n'
            'def do_remove(items):\n'
            '    return remove_entry(items, "k")\n\n'
            'def register(box: TensorBox):\n'
            '    box.attach_hook(do_remove)\n'
        ),
        'genuine_mod_alias.py': (
            'import demopkg.ops as ops_mod\n'
            'from . import ops\n\n'
            'def do_remove_via_alias(items):\n'
            '    return ops_mod.remove_entry(items, "k")\n\n'
            'def do_remove_via_rel(items):\n'
            '    return ops.remove_entry(items, "k")\n'
        ),
    }

    analysis = rrt.analyze_python_repo(files, 'demopkg')
    assert analysis['functions']['tensor_box.py:TensorBox.device']['is_property'] is True
    assert analysis['functions']['tensor_box.py:TensorBox.device']['is_method'] is True
    assert analysis['functions']['tensor_box.py:TensorBox.layout']['is_property'] is True
    assert analysis['functions']['ops.py:remove_entry']['is_method'] is False

    questions = rrt.mine_tracing_questions(analysis, rng=random.Random(0))
    caller_targets = {q['target']: q['answer'] for q in questions if q['family'] == 'cross_file_callers'}

    # `@property def device` and `@cached_property def layout` MUST be skipped!
    assert 'device' not in caller_targets
    assert 'layout' not in caller_targets
    # `torch.device`, `os.remove`, `rng_types.remove` MUST NOT match repo-local `remove`!
    assert 'remove' not in caller_targets

    # Genuine imported top-level callers (bare import + module alias + relative module import) ARE counted!
    assert caller_targets['remove_entry'] == [
        'genuine_callers.py:do_remove',
        'genuine_mod_alias.py:do_remove_via_alias',
        'genuine_mod_alias.py:do_remove_via_rel',
    ]
    # Genuine imported class method callers ARE counted!
    assert caller_targets['attach_hook'] == [
        'genuine_callers.py:register',
        'noise_imports_class_but_ambiguous.py:cleanup',
    ]

    # Verify codebase.py matches the same guarantees!
    scans = codebase._analyze('demopkg', files)
    cb_qs = codebase._questions('demopkg', files, scans, random.Random(0))
    cb_callers = {q[1]: q[2] for q in cb_qs if q[0] == 'callers'}
    assert 'device' not in cb_callers
    assert 'layout' not in cb_callers
    assert 'remove' not in cb_callers
    assert cb_callers['remove_entry'] == [
        'genuine_callers.py:do_remove',
        'genuine_mod_alias.py:do_remove_via_alias',
        'genuine_mod_alias.py:do_remove_via_rel',
    ]
    assert cb_callers['attach_hook'] == [
        'genuine_callers.py:register',
        'noise_imports_class_but_ambiguous.py:cleanup',
    ]


def test_top_level_remove_counts_only_imported_bare_or_module_qualified_calls():
    files = {
        '__init__.py': '',
        'fs_ops.py': (
            'def remove(target: str) -> None:\n'
            '    pass\n'
        ),
        'a.py': (
            'import os\n'
            'from .fs_ops import remove\n\n'
            'def real_bare(t):\n'
            '    remove(t)\n\n'
            'def fake_os(t):\n'
            '    os.remove(t)\n\n'
            'def fake_list(xs):\n'
            '    xs.remove(1)\n'
        ),
        'b.py': (
            'from . import fs_ops as fops\n\n'
            'def real_mod_qualified(t):\n'
            '    fops.remove(t)\n'
        ),
    }

    analysis = rrt.analyze_python_repo(files, 'fspkg')
    questions = rrt.mine_tracing_questions(analysis, rng=random.Random(0))
    q = next(q for q in questions if q['family'] == 'cross_file_callers' and q['target'] == 'remove')
    assert q['answer'] == ['a.py:real_bare', 'b.py:real_mod_qualified']


# ------------------------------------------------------------------ 3. REPO_SERVICE_TEMPLATE readLines & definitions

def test_repo_service_template_read_lines_and_definitions(tmp_path: Path):
    py_file = (
        'import os\n'
        '\n'
        'class Alpha:\n'
        '    def __init__(self, x):\n'
        '        self.x = x\n'
        '\n'
        '    class Nested:\n'
        '        async def fetch(self):\n'
        '            return self.x\n'
        '\n'
        'def outer(a):\n'
        '    def inner(b):\n'
        '        return a + b\n'
        '    return inner\n'
        '\n'
        'async def run_all():\n'
        '    # def commented_out():\n'
        '    return outer(1)\n'
    )
    ts_file = (
        'function helper(x: number) {\n'
        '  return x + 1;\n'
        '}\n'
        'export function publicApi(x: number) {\n'
        '  return helper(x);\n'
        '}\n'
        'export async function loadAll() {\n'
        '  return publicApi(1);\n'
        '}\n'
    )
    files = {'mod.py': py_file, 'api.ts': ts_file}
    svc = (
        rrt.REPO_SERVICE_TEMPLATE
        .replace('__REPO_NAME__', json.dumps('demo'))
        .replace('__FILES__', json.dumps(files))
    )
    harness = svc + r'''
const sliceMid = readLines('mod.py', 3, 5);
const sliceClamped = readLines('mod.py', -5, 2);
const sliceEnd = readLines('mod.py', 16, 999);
const sliceEmpty = readLines('mod.py', 10, 5);
const pyDefs = definitions('mod.py');
const tsDefs = definitions('api.ts');
const allFiles = files();
const fullRead = read('api.ts');
const hits = search('inner');
console.log(JSON.stringify({ sliceMid, sliceClamped, sliceEnd, sliceEmpty, pyDefs, tsDefs, allFiles, fullRead, hits }));
'''
    out = _run_node_ts(harness, tmp_path, 'repo_svc_helpers')

    assert out['sliceMid'] == '3: class Alpha:\n4:     def __init__(self, x):\n5:         self.x = x'
    assert out['sliceClamped'] == '1: import os\n2: '
    assert out['sliceEnd'].startswith('16: async def run_all():\n17:     # def commented_out():\n18:     return outer(1)')
    assert out['sliceEmpty'] == ''
    assert out['pyDefs'] == [
        {'line': 3, 'indent': 0, 'kind': 'class', 'text': 'class Alpha:'},
        {'line': 4, 'indent': 4, 'kind': 'def', 'text': 'def __init__(self, x):'},
        {'line': 7, 'indent': 4, 'kind': 'class', 'text': 'class Nested:'},
        {'line': 8, 'indent': 8, 'kind': 'async def', 'text': 'async def fetch(self):'},
        {'line': 11, 'indent': 0, 'kind': 'def', 'text': 'def outer(a):'},
        {'line': 12, 'indent': 4, 'kind': 'def', 'text': 'def inner(b):'},
        {'line': 16, 'indent': 0, 'kind': 'async def', 'text': 'async def run_all():'},
    ]
    assert out['tsDefs'] == [
        {'line': 1, 'indent': 0, 'kind': 'function', 'text': 'function helper(x: number) {'},
        {'line': 4, 'indent': 0, 'kind': 'export function', 'text': 'export function publicApi(x: number) {'},
        {'line': 7, 'indent': 0, 'kind': 'export async function', 'text': 'export async function loadAll() {'},
    ]
    # Backwards compatibility for files(), read(), search().
    assert out['allFiles'] == ['api.ts', 'mod.py']
    assert out['fullRead'] == ts_file
    assert len(out['hits']) == 2

    # Also verify codebase.SERVICE exports readLines & definitions identically.
    raw = json.dumps(files).encode('utf-8')
    (tmp_path / 'cb.json').write_bytes(raw)
    sha = hashlib.sha256(raw).hexdigest()
    cb_svc = (
        codebase.SERVICE
        .replace('__ROOT__', json.dumps(str(tmp_path)))
        .replace('__FILE__', json.dumps('cb.json'))
        .replace('__SHA__', json.dumps(sha))
        .replace('__PATCH__', '{}')
    )
    cb_out = _run_node_ts(
        cb_svc + '\nconsole.log(JSON.stringify({ slice: readLines("mod.py", 3, 4), defs: definitions("mod.py") }));\n',
        tmp_path,
        'codebase_svc_helpers',
    )
    assert cb_out['slice'] == '3: class Alpha:\n4:     def __init__(self, x):'
    assert cb_out['defs'] == out['pyDefs']


def test_repo_service_template_external_module_declarations_in_ts_host(tmp_path: Path):
    node = _node_binary()
    runtime = next(
        (p for p in (REPO_ROOT / 'ts-host', Path.home() / 'natlang' / 'ts-host')
         if (p / 'dist' / 'native' / 'external.js').exists()),
        None,
    )
    if not node or not runtime:
        pytest.skip('Node or built ts-host/dist unavailable')
    svc = rrt._build_repo_service('demo', {'a.py': 'class C:\n    def f(self):\n        return 1\n'})
    svc_file = tmp_path / 'svc.ts'
    svc_file.write_text(svc, encoding='utf-8')
    probe = tmp_path / 'check_decl.mjs'
    probe.write_text(
        'import fs from "node:fs";\n'
        'const [runtime, svcPath] = process.argv.slice(2);\n'
        'const { externalModule } = await import(runtime + "/dist/native/external.js");\n'
        'const mod = externalModule("repo", fs.readFileSync(svcPath, "utf8"));\n'
        'console.log(JSON.stringify({\n'
        '  declaration: mod.declaration,\n'
        '  slice: mod.exports.readLines("a.py", 1, 2),\n'
        '  defs: mod.exports.definitions("a.py"),\n'
        '}));\n',
        encoding='utf-8',
    )
    proc = subprocess.run([node, str(probe), str(runtime), str(svc_file)], capture_output=True, text=True, check=True)
    res = json.loads(proc.stdout.strip().splitlines()[-1])
    assert 'function readLines(path: string, start: number, end: number): string;' in res['declaration']
    assert 'function definitions(path: string): {' in res['declaration']
    assert res['slice'] == '1: class C:\n2:     def f(self):'
    assert len(res['defs']) == 2


# ------------------------------------------------------------------ 4. Fail-closed validator & fan-in prompt tightening

@pytest.mark.parametrize('bad_type', [
    '"number"',
    '"string"',
    '"boolean"',
    '"string[]"',
    '"Neuralese<string>"',
    '"\\"A\\" | \\"B\\""',
    '\\"number\\"',
    '\\"string\\"',
    '""',
    '   ',
])
def test_nl_file_rejects_double_quoted_returns_and_args(bad_type: str):
    with pytest.raises(ValueError):
        validate_nl_type_expr(bad_type)
    with pytest.raises(ValueError):
        nl_file({'q': 'string'}, bad_type, 'Answer q.')
    with pytest.raises(ValueError):
        nl_file({'q': bad_type}, 'string', 'Answer q.')


@pytest.mark.parametrize('good_type', [
    'string',
    'number',
    'boolean',
    'string[]',
    'Neuralese<string>',
    '"A" | "B" | "C" | "D"',
    '"match" | "no_match"',
    '{ module_id: string }',
])
def test_nl_file_accepts_valid_types_including_literal_unions(good_type: str):
    rendered = nl_file({'q': 'string'}, good_type, 'Answer q.')
    assert f'returns: {json.dumps(good_type)}' in rendered


def test_strict_multidoc_fanin_clean_returns_concise_inspect_and_direct_synthesize_choice():
    # QuALITY
    q_files = smn.build_fanin_program_files(dataset='quality', returns_type=smn.CHOICE_T)
    q_root = q_files['answer_multidoc_fanin.nl']
    q_inspect = q_files['answer_multidoc_fanin/inspect_chunk.nl']
    q_synth = q_files['answer_multidoc_fanin/synthesize_choice.nl']

    assert 'returns: "\\"A\\" | \\"B\\" | \\"C\\" | \\"D\\""' in q_root
    assert 'returns: "\\"A\\" | \\"B\\" | \\"C\\" | \\"D\\""' in q_synth
    assert 'return await synthesize_choice(question, options, evidence);' in q_root
    assert 'decide(synthesize_choice' not in q_root
    assert 'readout: decision' in q_synth

    # MuSiQue & DROP (number + string)
    for ds, rtype in (('musique', 'string'), ('drop', 'number'), ('drop', 'string')):
        files = smn.build_fanin_program_files(dataset=ds, returns_type=rtype)
        root = files['answer_multidoc_fanin.nl']
        inspect = files['answer_multidoc_fanin/inspect_chunk.nl']
        synth = files['answer_multidoc_fanin/synthesize_answer.nl']
        assert f'returns: "{rtype}"' in root
        assert f'returns: "{rtype}"' in synth
        assert f'returns: "\\"{rtype}\\""' not in root
        assert f'returns: "\\"{rtype}\\""' not in synth

        for inspect_nl in (q_inspect, inspect):
            assert 'returns: "Neuralese<string>"' in inspect_nl
            assert 'finish: false' in inspect_nl
            assert 'doc_chunk.read(chunk_id)' in inspect_nl
            assert 'return_result' in inspect_nl
            assert 'status: "success"' in inspect_nl
            assert '"<chunk_id>: no relevant evidence"' in inspect_nl
            assert '1-4 bullet' in inspect_nl
            assert '~80 words' in inspect_nl
            # Positive framing ("Teach in errors, not prompts"): never prime wrong statuses/forms.
            assert 'blocked' not in inspect_nl.lower()
            assert 'never' not in inspect_nl.lower()
