"""CPU unit and live ts-host runtime isolation/qualification tests for `scripts/rl_tasks/sources/strict_repo_pipeline.py`."""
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
SCRIPTS_DIR = REPO_ROOT / 'scripts'
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import check_duplicate_helpers  # noqa: E402
from natlang_neuralese.common.paths import resolve  # noqa: E402
from scripts.rl_tasks.common import jsonl_write  # noqa: E402
from scripts.rl_tasks.sources import real_repo_tracing as rrt  # noqa: E402
from scripts.rl_tasks.sources import strict_repo_pipeline as srp  # noqa: E402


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


def _make_pipeline_fixture_repo(root: Path) -> Path:
    """Offline multi-file Python fixture exercising all 4 triage tiers + class/function 2-stage chains."""
    pkg = root / 'pipelinekit'
    pkg.mkdir(parents=True)
    (pkg / '__init__.py').write_text(
        'from .core_models import BaseLedger, compute_checksum\n'
        '__all__ = ["BaseLedger", "compute_checksum"]\n',
        encoding='utf-8',
    )
    # Module defining:
    # 1. `BaseLedger` (class, in __all__, mutates_state=True, uses_exceptions=True, 2 cross-file users -> breaking_public_api)
    # 2. `compute_checksum` (function, in __all__, mutates_state=False, uses_exceptions=False, 1 cross-file user -> shared_helper)
    # 3. `_mutate_cache` (function, NOT in __all__, mutates_state=True, uses_exceptions=False, 0 cross-file users -> stateful_internal, mig=False)
    # 4. `_reset_registry` (function, NOT in __all__, global write + raise, 1 cross-file user -> stateful_internal, mig=True)
    # 5. `format_label` (function, NOT in __all__, stateless, no exceptions, 0 cross-file users -> leaf_local)
    (pkg / 'core_models.py').write_text(
        '__all__ = ["BaseLedger", "compute_checksum"]\n\n'
        'REGISTRY_STATE = {}\n\n'
        'class BaseLedger:\n'
        '    def __init__(self):\n'
        '        self.entries = []\n\n'
        '    def record_entry(self, item: str) -> None:\n'
        '        if not item:\n'
        '            raise ValueError("empty item")\n'
        '        self.entries.append(item)\n\n'
        'def compute_checksum(payload: str) -> int:\n'
        '    return sum(ord(ch) for ch in payload)\n\n'
        'def _mutate_cache(holder, key: str, value: int) -> None:\n'
        '    holder.cache[key] = value\n\n'
        'def _reset_registry(token: str) -> None:\n'
        '    global REGISTRY_STATE\n'
        '    if not token:\n'
        '        raise RuntimeError("missing token")\n'
        '    REGISTRY_STATE = {"token": token}\n\n'
        'def format_label(prefix: str, code: int) -> str:\n'
        '    return f"{prefix}:{code}"\n',
        encoding='utf-8',
    )
    # Caller / subclasser 1: subclasses BaseLedger, calls _reset_registry
    (pkg / 'audit_ledger.py').write_text(
        'from .core_models import BaseLedger, _reset_registry\n\n'
        'class AuditLedger(BaseLedger):\n'
        '    def audit_flush(self, token: str) -> int:\n'
        '        _reset_registry(token)\n'
        '        return len(self.entries)\n',
        encoding='utf-8',
    )
    # Caller 2: instantiates BaseLedger & calls compute_checksum
    (pkg / 'runner.py').write_text(
        'from .core_models import BaseLedger, compute_checksum\n\n'
        'def execute_batch(items: list[str]) -> int:\n'
        '    ledger = BaseLedger()\n'
        '    total = 0\n'
        '    for item in items:\n'
        '        ledger.record_entry(item)\n'
        '        total += compute_checksum(item)\n'
        '    return total\n',
        encoding='utf-8',
    )
    # Distractor 1: mentions no symbols from core_models
    (pkg / 'formatting.py').write_text(
        'def indent_block(lines: list[str], spaces: int = 2) -> str:\n'
        '    pad = " " * spaces\n'
        '    return "\\n".join(pad + line for line in lines)\n\n'
        'def strip_trailing(text: str) -> str:\n'
        '    return text.rstrip()\n',
        encoding='utf-8',
    )
    # Distractor 2: only comment/string mentions (must NOT count as AST reference!)
    (pkg / 'docs_stub.py').write_text(
        'DOC_NOTE = "BaseLedger and compute_checksum are documented elsewhere"\n\n'
        'def describe_package() -> str:\n'
        '    # BaseLedger(fake) and compute_checksum(fake) in comment must be ignored\n'
        '    return DOC_NOTE\n',
        encoding='utf-8',
    )
    return pkg


# ------------------------------------------------------------------ 1. Deterministic triage rules & AST oracle

@pytest.mark.parametrize(
    ('is_pub', 'callers', 'mut', 'exc', 'expected_tier', 'expected_mig'),
    [
        (True, 2, False, False, 'breaking_public_api', True),
        (True, 1, True, False, 'breaking_public_api', True),
        (True, 1, False, True, 'breaking_public_api', True),
        (True, 1, False, False, 'shared_helper', False),
        (False, 2, False, True, 'shared_helper', False),
        (False, 1, True, False, 'stateful_internal', True),
        (False, 0, True, True, 'stateful_internal', True),
        (False, 0, True, False, 'stateful_internal', False),
        (True, 0, True, False, 'stateful_internal', False),
        (True, 0, False, True, 'leaf_local', False),
        (False, 0, False, False, 'leaf_local', False),
    ],
)
def test_evaluate_impact_triage_rules(
    is_pub: bool,
    callers: int,
    mut: bool,
    exc: bool,
    expected_tier: str,
    expected_mig: bool,
):
    tier, mig = srp.evaluate_impact_triage(
        is_public_api=is_pub,
        cross_file_callers=callers,
        mutates_state=mut,
        uses_exceptions=exc,
    )
    assert tier == expected_tier
    assert mig is expected_mig


def test_ast_mining_and_triage_oracle_on_fixture(tmp_path: Path):
    repo_spec = rrt.load_local_repo(
        _make_pipeline_fixture_repo(tmp_path),
        name='pipelinekit',
        license_='MIT',
        upstream='local:pipelinekit',
        language='python',
        revision='1.0.0',
    )
    analysis = srp.analyze_pipeline_repo(repo_spec['files'], 'pipelinekit')
    core_defs = {d['name']: d for d in analysis['top_defs_by_path']['core_models.py']}

    # Verify exact AST facts on all 5 symbols in core_models.py
    assert core_defs['BaseLedger']['kind'] == 'class'
    assert core_defs['BaseLedger']['ordinal'] == 1
    assert core_defs['BaseLedger']['is_public_api'] is True
    assert core_defs['BaseLedger']['mutates_state'] is True
    assert core_defs['BaseLedger']['uses_exceptions'] is True

    assert core_defs['compute_checksum']['kind'] == 'function'
    assert core_defs['compute_checksum']['ordinal'] == 2
    assert core_defs['compute_checksum']['is_public_api'] is True
    assert core_defs['compute_checksum']['mutates_state'] is False
    assert core_defs['compute_checksum']['uses_exceptions'] is False

    assert core_defs['_mutate_cache']['is_public_api'] is False
    assert core_defs['_mutate_cache']['mutates_state'] is True
    assert core_defs['_mutate_cache']['uses_exceptions'] is False

    assert core_defs['_reset_registry']['is_public_api'] is False
    assert core_defs['_reset_registry']['mutates_state'] is True
    assert core_defs['_reset_registry']['uses_exceptions'] is True

    # `format_label` is NOT in __all__ -> is_public_api is False!
    assert core_defs['format_label']['is_public_api'] is False
    assert core_defs['format_label']['mutates_state'] is False
    assert core_defs['format_label']['uses_exceptions'] is False

    # Comment/string distractor `docs_stub.py` MUST NOT match `BaseLedger` or `compute_checksum`!
    assert not srp._module_references_symbol(analysis['file_refs']['docs_stub.py'], 'BaseLedger', 'core_models.py')
    assert not srp._module_references_symbol(analysis['file_refs']['docs_stub.py'], 'compute_checksum', 'core_models.py')
    assert srp._module_references_symbol(analysis['file_refs']['audit_ledger.py'], 'BaseLedger', 'core_models.py')
    assert srp._module_references_symbol(analysis['file_refs']['runner.py'], 'BaseLedger', 'core_models.py')
    assert srp._module_references_symbol(analysis['file_refs']['runner.py'], 'compute_checksum', 'core_models.py')


# ------------------------------------------------------------------ 2. Strict handle schema, registry, held exclusion & ratchet

def test_schema_strict_handles_held_exclusion_and_registry(tmp_path: Path):
    # Registry check
    sources_text = (REPO_ROOT / 'scripts' / 'rl_tasks' / 'SOURCES').read_text(encoding='utf-8')
    assert 'strict-repo-pipeline strict_repo_pipeline:cases' in sources_text

    # Duplicate helper ratchet check
    grown, _ = check_duplicate_helpers.compare(
        check_duplicate_helpers.counts(),
        check_duplicate_helpers.load_baseline(),
    )
    assert not grown, f'duplicate helpers grew: {grown}'

    repo_spec = rrt.load_local_repo(
        _make_pipeline_fixture_repo(tmp_path),
        name='pipelinekit',
        license_='MIT',
        upstream='local:pipelinekit',
        language='python',
        revision='1.0.0',
    )
    built = srp.build_cases_for_repos(
        [repo_spec],
        modes=srp.MODES,
        triage_variants=srp.TRIAGE_VARIANTS,
        bottleneck_mode='strict_handle',
        per_repo_per_mode=5,
        enforce_held_exclusion=False,
    )
    chain_cases = [c for c in built if c['curriculum']['external']['strict_repo_pipeline']['mode'] == 'strict_repo_2stage_chain']
    triage_cases = [c for c in built if c['curriculum']['external']['strict_repo_pipeline']['mode'] == 'strict_repo_impact_triage']
    assert len(chain_cases) >= 2
    assert len(triage_cases) >= 4

    # Mode 1: strict 2-stage isolation & strict handles
    chain_kinds = {c['semantics']['expected']['target_kind'] for c in chain_cases}
    assert chain_kinds == {'class', 'function'}
    for c in chain_cases:
        assert c['version'] == 'natlang.program/2'
        assert c['semantics']['service_scopes'] == {
            'mod_a_repo': ['chain_repo_impact/stage1_inspect_definition.nl'],
            'downstream_repo': ['chain_repo_impact/stage2_trace_impact.nl'],
        }
        files = c['semantics']['files']
        assert set(files.keys()) == {
            'chain_repo_impact.nl',
            'chain_repo_impact/stage1_inspect_definition.nl',
            'chain_repo_impact/stage2_trace_impact.nl',
            'chain_repo_impact/decide_target_kind.nl',
            'chain_repo_impact/judge_impact_match.nl',
        }
        assert 'returns: "Neuralese<DefinitionState>"' in files['chain_repo_impact/stage1_inspect_definition.nl']
        assert srp.STRICT_DEFINITION_STATE_T in files['chain_repo_impact/stage1_inspect_definition.nl']
        assert 'definition_state: "Neuralese<DefinitionState>"' in files['chain_repo_impact/stage2_trace_impact.nl']
        assert 'returns: "Neuralese<ImpactState>"' in files['chain_repo_impact/stage2_trace_impact.nl']
        assert srp.STRICT_IMPACT_STATE_T in files['chain_repo_impact/stage2_trace_impact.nl']
        assert 'readout: decision' in files['chain_repo_impact/decide_target_kind.nl']
        assert 'readout: decision' in files['chain_repo_impact/judge_impact_match.nl']
        # Root inputs MUST NOT leak raw code, symbol names, or target_kind!
        inputs_json = json.dumps(c['semantics']['inputs'])
        assert 'BaseLedger' not in inputs_json
        assert 'compute_checksum' not in inputs_json
        assert 'def ' not in inputs_json
        assert 'class ' not in inputs_json
        assert 'target_kind' not in c['semantics']['inputs']

    # Mode 2: both direct and strict_handle variants + multiple risk tiers
    variants_seen = {c['curriculum']['external']['strict_repo_pipeline']['triage_variant'] for c in triage_cases}
    assert variants_seen == {'direct', 'strict_handle'}
    tiers_seen = {c['semantics']['expected']['risk_tier'] for c in triage_cases}
    assert len(tiers_seen) >= 3
    for tc in triage_cases:
        exp = tc['semantics']['expected']
        assert set(exp.keys()) == {'repo_id', 'symbol_module', 'risk_tier', 'requires_migration', 'affected_modules'}
        assert exp['risk_tier'] in srp.RISK_TIERS
        assert isinstance(exp['requires_migration'], bool)
        meta = tc['curriculum']['external']['strict_repo_pipeline']
        if meta['triage_variant'] == 'strict_handle':
            assert tc['semantics']['service_scopes'] == {'codebase': ['triage_symbol_impact/inspect_module.nl']}
            files = tc['semantics']['files']
            assert srp.STRICT_TRIAGE_NOTE_T in files['triage_symbol_impact/inspect_module.nl']
            assert 'def ' not in json.dumps(tc['semantics']['inputs'])
        else:
            assert 'repo' in tc['semantics']['services']
            assert 'service_scopes' not in tc['semantics']

    # Fail-closed held-set exclusion test
    fake_held = tmp_path / 'fake_held.json'
    fake_held.write_text(
        json.dumps({'schema': 'natlang.rl-held-reservations/1', 'groups': ['codebase:py:pipelinekit']}),
        encoding='utf-8',
    )
    with pytest.raises(ValueError, match='overlap held_eval.training_exclusion_ids'):
        rrt.verify_zero_held_overlap(built, held_manifest=fake_held)
    kept, excluded = rrt.filter_held_excluded(built, held_manifest=fake_held)
    assert excluded and not kept
    rrt.verify_zero_held_overlap(kept, held_manifest=fake_held)


def test_real_discovered_packages_have_zero_held_overlap():
    built = srp.cases(modes=srp.MODES, max_packages=6, per_repo_per_mode=2, seed=20261204)
    assert built
    overlap = rrt.verify_zero_held_overlap(built)
    assert overlap['overlap_count'] == 0
    for expected_role in (
        'held-eval',
        'held-eval-invented',
        'held-eval-semantic-fp',
        'held-eval-semantic-fp-reservations',
    ):
        assert expected_role in overlap['held_manifest_roles']


# ------------------------------------------------------------------ 3. Live ts-host verify.mjs, structure_smoke.mjs & 3-way service_scopes isolation

@pytest.mark.parametrize('bottleneck_mode', ['strict_handle', 'structured'])
def test_live_ts_host_verify_smoke_and_strict_service_isolation(tmp_path: Path, bottleneck_mode: str):
    node = _node_binary()
    runtime = _ts_host_runtime_dir()
    if not node or not runtime:
        pytest.skip('Node or built ts-host/dist unavailable')

    repo_spec = rrt.load_local_repo(
        _make_pipeline_fixture_repo(tmp_path),
        name='pipelinekit',
        license_='MIT',
        upstream='local:pipelinekit',
        language='python',
        revision='1.0.0',
    )
    built = srp.build_cases_for_repos(
        [repo_spec],
        modes=srp.MODES,
        triage_variants=srp.TRIAGE_VARIANTS,
        bottleneck_mode=bottleneck_mode,
        per_repo_per_mode=4,
        enforce_held_exclusion=True,
    )
    assert len(built) >= 6
    sample = tmp_path / f'pipeline_{bottleneck_mode}.jsonl'
    jsonl_write(sample, built)

    # 1. Official verify.mjs qualification: 100% kept, 0 wrong accepted, 0 alias rejected.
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
    assert summary['wrong_controls'] >= len(built) * 3
    assert summary['wrong_accepted'] == 0
    assert summary['wrong_errors'] == 0
    assert summary['alias_rejected'] == 0

    # 2. Official structure_smoke.mjs: end-to-end 2-stage Neuralese relay & blind-parent triage fan-in!
    smoke_path = tmp_path / f'smoke_{bottleneck_mode}.json'
    subprocess.run(
        [node, str(REPO_ROOT / 'scripts' / 'rl_tasks' / 'structure_smoke.mjs'), str(runtime), str(sample), str(smoke_path), '4'],
        capture_output=True,
        text=True,
        check=True,
    )
    smoke = json.loads(smoke_path.read_text(encoding='utf-8'))
    assert smoke['summary']['runs'] >= 5
    assert smoke['summary']['accepted'] == smoke['summary']['runs'], smoke['summary']['failed']
    assert smoke['summary']['failed'] == []

    chain_res = [r for r in smoke['results'] if 'strict_repo_2stage_chain' in r['key']]
    assert len(chain_res) >= 2
    for res in chain_res:
        assert res['arity_errors'] == []
        assert res['tool_errors'] == []
        assert res['child_calls']['stage1_inspect_definition'] == 1
        assert res['child_calls']['stage2_trace_impact'] == 1
        assert res['child_calls']['decide_target_kind'] == 1
        assert res['child_calls']['judge_impact_match'] >= 3
        assert res['neuralese_refs_in_graph'] > 0

    triage_fanin_res = [r for r in smoke['results'] if 'repo-triage-strict-handle' in r['key']]
    assert len(triage_fanin_res) >= 1
    for res in triage_fanin_res:
        assert res['arity_errors'] == []
        assert res['tool_errors'] == []
        assert res['child_calls']['inspect_module'] >= 4
        assert res['child_calls']['locate_symbol_module'] == 1
        assert res['child_calls']['classify_risk_tier'] == 1
        assert res['child_calls']['decide_migration'] == 1
        assert res['child_calls']['judge_affected_module'] == res['child_calls']['inspect_module']
        assert res['neuralese_refs_in_graph'] > 0

    # 3. Runtime 3-way service_scopes isolation proof in ts-host!
    chain_case = next(c for c in built if c['curriculum']['external']['strict_repo_pipeline']['mode'] == 'strict_repo_2stage_chain')
    triage_fanin_case = next(
        c for c in built
        if c['curriculum']['external']['strict_repo_pipeline'].get('triage_variant') == 'strict_handle'
    )
    cases_file = tmp_path / f'isolation_cases_{bottleneck_mode}.json'
    cases_file.write_text(
        json.dumps({'chain': chain_case, 'triage': triage_fanin_case}),
        encoding='utf-8',
    )

    isolation_script = tmp_path / 'check_isolation.mjs'
    isolation_script.write_text(
        (
            'import fs from "node:fs";\n'
            'const [runtime, casesPath] = process.argv.slice(2);\n'
            'const { executeProgram } = await import(runtime + "/dist/teacher/collector.js");\n'
            'const { callName } = await import(runtime + "/dist/teacher/curriculum.js");\n'
            'const { TOOLS_PROMPT } = await import(runtime + "/dist/native/prompt.js");\n'
            'const { createTeacherTextNeuralese } = await import(runtime + "/dist/model/teacher-text-neuralese.js");\n'
            'const { chain, triage } = JSON.parse(fs.readFileSync(casesPath, "utf8"));\n'
            'async function probe(record, label, handler) {\n'
            '  const transport = createTeacherTextNeuralese();\n'
            '  const toolOutputs = [];\n'
            '  const turns = new Map();\n'
            '  const driver = async (req) => {\n'
            '    const name = callName(req.messages);\n'
            '    for (const m of req.messages) if (m.role === "tool") toolOutputs.push(String(m.content));\n'
            '    const t = turns.get(name) ?? 0;\n'
            '    turns.set(name, t + 1);\n'
            '    return handler(name, t, req);\n'
            '  };\n'
            '  const run = await executeProgram(record, transport.wrap(driver), {\n'
            '    contextTokens: 16384, maxTurns: 12, rootSeed: 0, runId: label, runLabel: label,\n'
            '    systemPrompt: TOOLS_PROMPT, neuralese: transport.runtime,\n'
            '  });\n'
            '  return { label, accepted: run.outcome.accepted === true, combined: toolOutputs.join("\\n") };\n'
            '}\n'
            '// A. Parent blind to mod_a_repo\n'
            'const pModA = await probe(chain, "parent-mod-a", (name, t) => {\n'
            '  if (t === 0) return { calls: [["eval", { code: "return await mod_a_repo.read();", finish: true }]] };\n'
            '  return { calls: [["return_result", { status: "failed", reason: "blocked" }]] };\n'
            '});\n'
            '// B. Parent blind to downstream_repo\n'
            'const pDown = await probe(chain, "parent-downstream", (name, t) => {\n'
            '  if (t === 0) return { calls: [["eval", { code: "return await downstream_repo.read(downstream_module_ids[0]);", finish: true }]] };\n'
            '  return { calls: [["return_result", { status: "failed", reason: "blocked" }]] };\n'
            '});\n'
            '// C. Stage 1 blind to downstream_repo\n'
            'const s1Down = await probe(chain, "stage1-downstream", (name, t) => {\n'
            '  if (name === "chain_repo_impact") {\n'
            '    if (t === 0) return { calls: [["eval", { code: "await stage1_inspect_definition(target_ordinal); return { repo_id, target_kind: \\"class\\", matched_modules: [] };", finish: true }]] };\n'
            '    return { calls: [["return_result", { status: "failed", reason: "stage1 blocked" }]] };\n'
            '  }\n'
            '  if (name === "stage1_inspect_definition") {\n'
            '    if (t === 0) return { calls: [["eval", { code: "return await downstream_repo.read(\\"mod-b\\");", finish: true }]] };\n'
            '    return { calls: [["return_result", { status: "failed", reason: "downstream blocked in stage1" }]] };\n'
            '  }\n'
            '  return { calls: [["return_result", { status: "failed", reason: "unexpected" }]] };\n'
            '});\n'
            '// D. Stage 2 blind to mod_a_repo (after valid Stage 1)\n'
            'const s1ValidCode = chain.curriculum.external.structure.smoke.children.stage1_inspect_definition.$turns[0][1].code;\n'
            'const s2ModA = await probe(chain, "stage2-mod-a", (name, t) => {\n'
            '  if (name === "chain_repo_impact") {\n'
            '    if (t === 0) return { calls: [["eval", { code: "const d = await stage1_inspect_definition(target_ordinal); await stage2_trace_impact(d, downstream_module_ids); return { repo_id, target_kind: \\"class\\", matched_modules: [] };", finish: true }]] };\n'
            '    return { calls: [["return_result", { status: "failed", reason: "stage2 blocked" }]] };\n'
            '  }\n'
            '  if (name === "stage1_inspect_definition") {\n'
            '    if (t === 0) return { calls: [["eval", { code: s1ValidCode, finish: true }]] };\n'
            '    return { calls: [["return_result", { status: "failed", reason: "unexpected" }]] };\n'
            '  }\n'
            '  if (name === "stage2_trace_impact") {\n'
            '    if (t === 0) return { calls: [["eval", { code: "return await mod_a_repo.read();", finish: true }]] };\n'
            '    return { calls: [["return_result", { status: "failed", reason: "mod_a blocked in stage2" }]] };\n'
            '  }\n'
            '  return { calls: [["return_result", { status: "failed", reason: "unexpected" }]] };\n'
            '});\n'
            '// E. Mode 2 strict_handle parent blind to codebase\n'
            'const pTriage = await probe(triage, "triage-parent-codebase", (name, t) => {\n'
            '  if (t === 0) return { calls: [["eval", { code: "return await codebase.read_module({ module_id: module_ids[0] });", finish: true }]] };\n'
            '  return { calls: [["return_result", { status: "failed", reason: "codebase blocked" }]] };\n'
            '});\n'
            'console.log(JSON.stringify({ pModA, pDown, s1Down, s2ModA, pTriage }));\n'
        ),
        encoding='utf-8',
    )
    iso_proc = subprocess.run(
        [node, str(isolation_script), str(runtime), str(cases_file)],
        capture_output=True,
        text=True,
        check=True,
        env={**os.environ},
    )
    iso = json.loads(iso_proc.stdout.strip().splitlines()[-1])
    for key, svc_name in (
        ('pModA', 'mod_a_repo'),
        ('pDown', 'downstream_repo'),
        ('s1Down', 'downstream_repo'),
        ('s2ModA', 'mod_a_repo'),
        ('pTriage', 'codebase'),
    ):
        entry = iso[key]
        assert entry['accepted'] is False, entry
        assert svc_name in entry['combined'], entry
        assert 'callable-scope' in entry['combined'], entry
        assert 'unavailable in this call' in entry['combined'], entry
