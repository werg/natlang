"""CPU unit and live ts-host qualification tests for `scripts/rl_tasks/sources/real_repo_tracing.py`."""
from __future__ import annotations

import json
import os
from pathlib import Path
import random
import shutil
import subprocess
import sys

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
NEURALESE_SRC = REPO_ROOT / 'training' / 'neuralese'
if str(NEURALESE_SRC) not in sys.path:
    sys.path.insert(0, str(NEURALESE_SRC))

from natlang_neuralese.common.paths import resolve  # noqa: E402
from scripts.rl_tasks.common import jsonl_write  # noqa: E402
from scripts.rl_tasks.sources import real_repo_tracing as rrt  # noqa: E402


def _node_binary() -> str | None:
    dev_dir = Path.home() / '.local' / 'share' / 'natlang-dev'
    if dev_dir.is_dir():
        candidates = sorted(dev_dir.glob('node-v24*/bin/node'))
        if candidates:
            return str(candidates[-1])
    return shutil.which('node')


def _ts_host_runtime_dir() -> Path | None:
    candidates = [
        REPO_ROOT / 'ts-host',
        resolve('repo', 'ts-host'),
    ]
    try:
        common = subprocess.run(
            ['git', 'rev-parse', '--git-common-dir'],
            cwd=REPO_ROOT,
            capture_output=True,
            text=True,
            check=True,
        ).stdout.strip()
        if common:
            p = Path(common)
            if not p.is_absolute():
                p = (REPO_ROOT / p).resolve()
            candidates.append(p.parent / 'ts-host')
    except (OSError, subprocess.SubprocessError):
        pass
    for path in candidates:
        if (path / 'dist' / 'teacher' / 'curriculum.js').exists():
            return path
    return None


def _make_python_fixture_repo(root: Path) -> Path:
    """Create a realistic offline multi-file Python package exercising all 4 tracing families."""
    pkg = root / 'ledgerlib'
    pkg.mkdir(parents=True)
    (pkg / '__init__.py').write_text('from .api import run_pipeline\n', encoding='utf-8')
    # Leaf 1: zero outgoing intra-repo imports; defines `normalize_amount` & mutates `.balance`
    (pkg / 'math_leaf.py').write_text(
        'def normalize_amount(raw: float) -> float:\n'
        '    return round(float(raw), 2)\n\n'
        'def same_file_wrapper(x: float) -> float:\n'
        '    return normalize_amount(x)\n',
        encoding='utf-8',
    )
    # Leaf 2: zero outgoing intra-repo imports; writes disk files + mutates `.entries`
    (pkg / 'storage_leaf.py').write_text(
        'from pathlib import Path\n\n'
        'class Journal:\n'
        '    def __init__(self):\n'
        '        self.entries = []\n\n'
        '    def append_record(self, rec: str) -> None:\n'
        '        self.entries.append(rec)\n\n'
        '    def peek_count(self) -> int:\n'
        '        return len(self.entries)\n\n'
        'def flush_journal(path: Path, body: str) -> None:\n'
        '    path.write_text(body, encoding="utf-8")\n',
        encoding='utf-8',
    )
    # Mid layer: imports leaves, calls `normalize_amount`, mutates `.entries` and writes files
    (pkg / 'engine.py').write_text(
        'import os\n'
        'from .math_leaf import normalize_amount\n'
        'from .storage_leaf import Journal\n\n'
        'def settle_batch(journal: Journal, values: list[float]) -> float:\n'
        '    total = 0.0\n'
        '    for v in values:\n'
        '        amt = normalize_amount(v)\n'
        '        journal.entries.append(str(amt))\n'
        '        total += amt\n'
        '    return total\n\n'
        'def archive_output(target: str) -> None:\n'
        '    os.makedirs(target, exist_ok=True)\n',
        encoding='utf-8',
    )
    # Entry module: 2 hops away from math_leaf.py & storage_leaf.py via engine.py
    (pkg / 'api.py').write_text(
        'from .engine import settle_batch\n'
        'from .math_leaf import normalize_amount\n\n'
        'def run_pipeline(journal, values):\n'
        '    seed = normalize_amount(values[0])\n'
        '    return seed + settle_batch(journal, values[1:])\n',
        encoding='utf-8',
    )
    # Distractor / read-only inspector module
    (pkg / 'inspector.py').write_text(
        'def summarize_journal(journal) -> int:\n'
        '    # Read-only access to .entries (must NOT count as a mutation site!)\n'
        '    return sum(len(x) for x in journal.entries)\n',
        encoding='utf-8',
    )
    return pkg


def _make_ts_fixture_repo(root: Path) -> Path:
    """Create a realistic offline multi-file TypeScript package exercising all 4 tracing families."""
    pkg = root / 'ts_ledger'
    pkg.mkdir(parents=True)
    (pkg / 'leaf.ts').write_text(
        'export function computeDigest(raw: string): string {\n'
        '  return raw.trim().toLowerCase();\n'
        '}\n'
        '// comment mentioning computeDigest(fake) and state.tokens = [] must be ignored!\n',
        encoding='utf-8',
    )
    (pkg / 'store.ts').write_text(
        'import { writeFileSync } from "node:fs";\n'
        'export function recordToken(state: { tokens: string[] }, tok: string): void {\n'
        '  state.tokens.push(tok);\n'
        '}\n'
        'export function persistSnapshot(path: string, body: string): void {\n'
        '  writeFileSync(path, body);\n'
        '}\n',
        encoding='utf-8',
    )
    (pkg / 'worker.ts').write_text(
        'import { computeDigest } from "./leaf.js";\n'
        'import { recordToken } from "./store.js";\n'
        'import { mkdirSync } from "node:fs";\n'
        'export function handleItem(state: { tokens: string[] }, raw: string): string {\n'
        '  const dig = computeDigest(raw);\n'
        '  state.tokens.push(dig);\n'
        '  recordToken(state, dig);\n'
        '  return dig;\n'
        '}\n'
        'export function ensureDir(dir: string): void {\n'
        '  mkdirSync(dir, { recursive: true });\n'
        '}\n',
        encoding='utf-8',
    )
    (pkg / 'entry.ts').write_text(
        'import { handleItem } from "./worker.js";\n'
        'import { computeDigest } from "./leaf.js";\n'
        'export function runEntry(state: { tokens: string[] }, raw: string): string {\n'
        '  const key = computeDigest(raw);\n'
        '  return handleItem(state, key);\n'
        '}\n',
        encoding='utf-8',
    )
    (pkg / 'readonly.ts').write_text(
        'export function countTokens(state: { tokens: string[] }): number {\n'
        '  return state.tokens.length;\n'
        '}\n',
        encoding='utf-8',
    )
    return pkg


# ------------------------------------------------------------------ 1. License & AST oracle tests

def test_license_normalization_and_rejection():
    assert rrt.normalize_permissive_license('MIT') == 'MIT'
    assert rrt.normalize_permissive_license('Apache Software License 2.0') == 'Apache-2.0'
    assert rrt.normalize_permissive_license('BSD-3-Clause') == 'BSD-3-Clause'
    assert rrt.normalize_permissive_license('GPL-3.0-only') is None
    assert rrt.normalize_permissive_license('LGPL-2.1') is None
    assert rrt.normalize_permissive_license('Proprietary') is None
    assert rrt.normalize_permissive_license('') is None


def test_python_ast_oracle_callers_leaves_and_mutations(tmp_path: Path):
    pkg_dir = _make_python_fixture_repo(tmp_path)
    repo_spec = rrt.load_local_repo(
        pkg_dir,
        name='ledgerlib',
        license_='MIT',
        upstream='local:ledgerlib',
        language='python',
        revision='1.0.0',
    )
    assert repo_spec['license'] == 'MIT'
    analysis = rrt.analyze_python_repo(repo_spec['files'], 'ledgerlib')
    questions = rrt.mine_tracing_questions(analysis, rng=random.Random(7))

    # 1. Cross-file callers of `normalize_amount` strictly exclude `math_leaf.py:same_file_wrapper` and `normalize_amount`!
    caller_q = next(q for q in questions if q['family'] == 'cross_file_callers' and q['target'] == 'normalize_amount')
    assert caller_q['answer'] == ['api.py:run_pipeline', 'engine.py:settle_batch']
    assert 'math_leaf.py:normalize_amount' in caller_q['near_misses']
    assert 'math_leaf.py:same_file_wrapper' in caller_q['near_misses']

    # 2. Transitive leaf deps of `api.py` (depth 2: api -> engine -> storage_leaf, plus api -> math_leaf).
    leaf_q = next(q for q in questions if q['family'] == 'transitive_leaf_deps' and q['target'] == 'api.py')
    assert leaf_q['answer'] == ['math_leaf.py', 'storage_leaf.py']
    assert leaf_q['max_depth'] == 2
    assert 'engine.py' not in leaf_q['answer']

    # 3. Attribute mutation sites for `.entries`: excludes read-only `inspector.py:summarize_journal` & `peek_count`!
    mut_q = next(q for q in questions if q['family'] == 'state_mutation_sites' and q['target'] == 'entries')
    assert set(mut_q['answer']) == {
        'engine.py:settle_batch',
        'storage_leaf.py:Journal.__init__',
        'storage_leaf.py:Journal.append_record',
    }
    assert 'inspector.py:summarize_journal' not in mut_q['answer']
    assert 'storage_leaf.py:Journal.peek_count' not in mut_q['answer']

    # 4. Cross-file direct file-write side-effect sites.
    io_q = next(q for q in questions if q['family'] == 'state_mutation_sites' and q['subkind'] == 'io-file-write')
    assert io_q['answer'] == ['engine.py:archive_output', 'storage_leaf.py:flush_journal']


def test_typescript_structural_oracle_callers_leaves_and_mutations(tmp_path: Path):
    pkg_dir = _make_ts_fixture_repo(tmp_path)
    repo_spec = rrt.load_local_repo(
        pkg_dir,
        name='ts_ledger',
        license_='Apache-2.0',
        upstream='local:ts_ledger',
        language='typescript',
        revision='1.0.0',
    )
    assert repo_spec['license'] == 'Apache-2.0'
    analysis = rrt.analyze_typescript_repo(repo_spec['files'])
    questions = rrt.mine_tracing_questions(analysis, rng=random.Random(7))

    caller_q = next(q for q in questions if q['family'] == 'cross_file_callers' and q['target'] == 'computeDigest')
    assert caller_q['answer'] == ['entry.ts:runEntry', 'worker.ts:handleItem']

    leaf_q = next(q for q in questions if q['family'] == 'transitive_leaf_deps' and q['target'] == 'entry.ts')
    assert leaf_q['answer'] == ['leaf.ts', 'store.ts']
    assert leaf_q['max_depth'] == 2

    mut_q = next(q for q in questions if q['family'] == 'state_mutation_sites' and q['target'] == 'tokens')
    assert mut_q['answer'] == ['store.ts:recordToken', 'worker.ts:handleItem']
    assert 'readonly.ts:countTokens' not in mut_q['answer']

    io_q = next(q for q in questions if q['family'] == 'state_mutation_sites' and q['subkind'] == 'io-file-write')
    assert io_q['answer'] == ['store.ts:persistSnapshot', 'worker.ts:ensureDir']


# ------------------------------------------------------------------ 2. Schema, held exclusion & strict Neuralese fan-in

def test_case_schema_blind_parent_fanin_and_held_exclusion(tmp_path: Path):
    py_repo = rrt.load_local_repo(
        _make_python_fixture_repo(tmp_path),
        name='ledgerlib',
        license_='MIT',
        upstream='local:ledgerlib',
        language='python',
        revision='1.0.0',
    )
    ts_repo = rrt.load_local_repo(
        _make_ts_fixture_repo(tmp_path),
        name='ts_ledger',
        license_='Apache-2.0',
        upstream='local:ts_ledger',
        language='typescript',
        revision='1.0.0',
    )
    built = rrt.build_cases_for_repos(
        [py_repo, ts_repo],
        families=rrt.FAMILIES,
        bottleneck_mode='strict_handle',
        per_repo_per_family=4,
        enforce_held_exclusion=False,
    )
    seen_families = {c['curriculum']['external']['real_repo_tracing']['family'] for c in built}
    assert seen_families == set(rrt.FAMILIES)

    for c in built:
        assert c['version'] == 'natlang.program/2'
        assert c['license'] in ('MIT', 'Apache-2.0')
        assert c['source_groups']
        assert c['curriculum']['split_group'] in c['source_groups']

    fanin_cases = [c for c in built if c['curriculum']['external']['real_repo_tracing']['family'] == 'strict_neuralese_fanin']
    assert len(fanin_cases) >= 4
    for fc in fanin_cases:
        files = fc['semantics']['files']
        assert set(files.keys()) == {
            'trace_codebase.nl',
            'trace_codebase/inspect_module.nl',
            'trace_codebase/judge_module_match.nl',
        }
        assert fc['semantics']['service_scopes'] == {'codebase': ['trace_codebase/inspect_module.nl']}
        assert 'codebase' in fc['semantics']['services']
        assert 'returns: "Neuralese<ModuleSummary>"' in files['trace_codebase/inspect_module.nl']
        assert rrt.STRICT_MODULE_SUMMARY_T in files['trace_codebase/inspect_module.nl']
        assert 'readout: decision' in files['trace_codebase/judge_module_match.nl']
        assert 'summaries: "Neuralese<ModuleSummary>[]"' in files['trace_codebase/judge_module_match.nl']
        # Parent inputs MUST NOT leak raw source code!
        inputs_json = json.dumps(fc['semantics']['inputs'])
        assert 'def normalize_amount' not in inputs_json
        assert 'export function computeDigest' not in inputs_json

    # Fail-closed held exclusion check.
    fake_held = tmp_path / 'fake_held.json'
    fake_held.write_text(
        json.dumps({
            'schema': 'natlang.rl-held-reservations/1',
            'groups': ['codebase:py:ledgerlib'],
        }),
        encoding='utf-8',
    )
    with pytest.raises(ValueError, match='overlap held_eval.training_exclusion_ids'):
        rrt.verify_zero_held_overlap(built, held_manifest=fake_held)
    kept, excluded = rrt.filter_held_excluded(built, held_manifest=fake_held)
    assert excluded
    assert kept
    assert all('codebase:py:ledgerlib' not in c['source_groups'] for c in kept)
    rrt.verify_zero_held_overlap(kept, held_manifest=fake_held)


def test_discover_permissive_python_packages_excludes_held_packages():
    """Real package discovery must never emit any package present in held-v2/v3/v4."""
    held_pkgs = {'requests', 'tqdm', 'jwt', 'platformdirs', 'pyparsing', 'markdown_it', 'mpmath'}
    repos = rrt.discover_permissive_python_packages(max_packages=12)
    assert repos
    discovered_names = {r['name'] for r in repos}
    assert not (discovered_names & held_pkgs)
    for r in repos:
        assert rrt.normalize_permissive_license(r['license']) is not None


# ------------------------------------------------------------------ 3. Live ts-host verify.mjs, structure_smoke.mjs & runtime parent blindness

@pytest.mark.parametrize('bottleneck_mode', ['strict_handle', 'structured'])
def test_live_ts_host_verify_smoke_and_runtime_parent_blindness(tmp_path: Path, bottleneck_mode: str):
    node = _node_binary()
    runtime = _ts_host_runtime_dir()
    if not node or not runtime:
        pytest.skip('Node or built ts-host/dist unavailable')

    py_repo = rrt.load_local_repo(
        _make_python_fixture_repo(tmp_path),
        name='ledgerlib',
        license_='MIT',
        upstream='local:ledgerlib',
        language='python',
        revision='1.0.0',
    )
    ts_repo = rrt.load_local_repo(
        _make_ts_fixture_repo(tmp_path),
        name='ts_ledger',
        license_='Apache-2.0',
        upstream='local:ts_ledger',
        language='typescript',
        revision='1.0.0',
    )
    built = rrt.build_cases_for_repos(
        [py_repo, ts_repo],
        families=rrt.FAMILIES,
        bottleneck_mode=bottleneck_mode,
        per_repo_per_family=2,
        enforce_held_exclusion=True,
    )
    assert len(built) >= 8
    sample = tmp_path / f'cases_{bottleneck_mode}.jsonl'
    jsonl_write(sample, built)

    # 1. Official scripts/rl_tasks/verify.mjs (reference pass + negative control fail + alias pass).
    verify_dir = tmp_path / f'verify_{bottleneck_mode}'
    proc = subprocess.run(
        [node, str(REPO_ROOT / 'scripts' / 'rl_tasks' / 'verify.mjs'), str(runtime), str(sample), str(verify_dir), '4'],
        capture_output=True,
        text=True,
        check=True,
    )
    report = json.loads((verify_dir / 'verification.json').read_text(encoding='utf-8'))
    summary = report['summary']
    assert summary['cases'] == len(built), proc.stdout + proc.stderr
    assert summary['kept'] == len(built), report['failures']
    assert summary['reference_ok'] == len(built)
    assert summary['wrong_controls'] >= len(built) * 2
    assert summary['wrong_accepted'] == 0
    assert summary['wrong_errors'] == 0
    assert summary['alias_rejected'] == 0

    # 2. Official scripts/rl_tasks/structure_smoke.mjs (proves blind-parent Neuralese fan-in end-to-end).
    smoke_path = tmp_path / f'smoke_{bottleneck_mode}.json'
    subprocess.run(
        [node, str(REPO_ROOT / 'scripts' / 'rl_tasks' / 'structure_smoke.mjs'), str(runtime), str(sample), str(smoke_path), '4'],
        capture_output=True,
        text=True,
        check=True,
    )
    smoke = json.loads(smoke_path.read_text(encoding='utf-8'))
    assert smoke['summary']['runs'] >= 8
    assert smoke['summary']['accepted'] == smoke['summary']['runs']
    assert smoke['summary']['failed'] == []

    fanin_results = [r for r in smoke['results'] if 'strict_neuralese_fanin' in r['key']]
    assert len(fanin_results) >= 2
    for res in fanin_results:
        assert res['arity_errors'] == []
        assert res['tool_errors'] == []
        assert res['child_calls']['inspect_module'] >= 3
        assert res['child_calls']['judge_module_match'] == res['child_calls']['inspect_module']
        assert res['neuralese_refs_in_graph'] > 0

    # 3. Runtime parent blindness enforcement: root `trace_codebase.nl` calling `codebase.read_module` MUST fail!
    fanin_only = tmp_path / f'fanin_only_{bottleneck_mode}.jsonl'
    fanin_cases = [c for c in built if c['curriculum']['external']['real_repo_tracing']['family'] == 'strict_neuralese_fanin']
    jsonl_write(fanin_only, fanin_cases[:1])

    blind_script = tmp_path / 'check_blindness.mjs'
    blind_script.write_text(
        (
            'import fs from "node:fs";\n'
            'const [runtime, samplePath] = process.argv.slice(2);\n'
            'const { executeProgram } = await import(runtime + "/dist/teacher/collector.js");\n'
            'const { TOOLS_PROMPT } = await import(runtime + "/dist/native/prompt.js");\n'
            'const record = JSON.parse(fs.readFileSync(samplePath, "utf8").split("\\n").filter(Boolean)[0]);\n'
            'let step = 0;\n'
            'const toolOutputs = [];\n'
            'const driver = async (req) => {\n'
            '  for (const m of req.messages) if (m.role === "tool") toolOutputs.push(String(m.content));\n'
            '  if (step++ === 0) return { calls: [["eval", { code: "return await codebase.read_module({ module_id: module_ids[0] });", finish: true }]] };\n'
            '  return { calls: [["return_result", { status: "failed", reason: "codebase unavailable as expected" }]] };\n'
            '};\n'
            'const run = await executeProgram(record, driver, { contextTokens: 16384, maxTurns: 4, rootSeed: 0, sourceReferenceOnly: true, runId: "blindness-codebase-test", runLabel: "blindness-codebase-test", systemPrompt: TOOLS_PROMPT });\n'
            'console.log(JSON.stringify({ status: run.outcome.status, accepted: run.outcome.accepted, toolOutputs }));\n'
        ),
        encoding='utf-8',
    )
    blind_proc = subprocess.run(
        [node, str(blind_script), str(runtime), str(fanin_only)],
        capture_output=True,
        text=True,
        check=True,
        env={**os.environ},
    )
    blind = json.loads(blind_proc.stdout.strip().splitlines()[-1])
    assert blind['accepted'] is not True
    combined = '\n'.join(blind['toolOutputs'])
    assert 'codebase' in combined
    assert 'callable-scope' in combined
    assert 'unavailable in this call' in combined
