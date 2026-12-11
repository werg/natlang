"""Unit and live `ts-host` verification tests for the 2026-12-06 RLM & Escalate RL task sources:
- `scripts/rl_tasks/sources/oolong_rl.py`
- `scripts/rl_tasks/sources/browsecomp_rl.py`
- `scripts/rl_tasks/sources/escalate_rl.py`
"""
from __future__ import annotations

import base64
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from typing import Any

import pytest

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
NEURALESE_SRC = REPO_ROOT / 'training' / 'neuralese'
if str(NEURALESE_SRC) not in sys.path:
    sys.path.insert(0, str(NEURALESE_SRC))

from natlang_neuralese.common import paths as common_paths  # noqa: E402
from natlang_neuralese.rl import curriculum as rl_curriculum  # noqa: E402
from natlang_neuralese.rl import held_eval  # noqa: E402
from scripts.rl_tasks.common import jsonl_write, text_digest  # noqa: E402
from scripts.rl_tasks.sources import browsecomp_rl, escalate_rl, oolong_rl  # noqa: E402

POOLS_ROOT = common_paths.resolve('data_nvme', 'rl-tasks-new-20261206')
POOLS_V2_ROOT = common_paths.resolve('data_nvme', 'rl-tasks-new-20261206-v2')


# ------------------------------------------------------------------ test helpers & fixtures

def _node_binary() -> str | None:
    dev_root = Path.home() / '.local' / 'share' / 'natlang-dev'
    if dev_root.exists():
        candidates = sorted(dev_root.glob('node-v24*/bin/node'))
        if candidates:
            return str(candidates[-1])
    return shutil.which('node')


def _ts_host_runtime_dir() -> Path | None:
    for base in (REPO_ROOT, Path.home() / 'natlang'):
        candidate = base / 'ts-host'
        if (candidate / 'dist' / 'teacher' / 'curriculum.js').exists():
            return candidate
    return None


def _assert_grpo_schema(case: dict[str, Any]) -> None:
    """Verify exact compatibility with `grpo.py`, `curriculum.metadata()`, and `natlang.program/2`."""
    assert case['version'] == 'natlang.program/2'
    assert case['kind'] == 'lambda_source'
    assert isinstance(case['id'], str) and case['id']
    assert case['split'] in ('train', 'dev', 'confirmation')
    assert isinstance(case['source_groups'], list) and len(case['source_groups']) >= 1

    meta = rl_curriculum.metadata(case)
    assert isinstance(meta['level'], int) and meta['level'] >= 0
    assert isinstance(meta['family'], str) and meta['family']

    sem = case['semantics']
    assert isinstance(sem['root'], str) and sem['root'].endswith('.nl')
    assert sem['root'] in sem['files']
    assert isinstance(sem['inputs'], dict)
    assert 'oracle' in sem
    assert 'expected' in sem
    assert case['curriculum']['split_group']


def _fixture_oolong_records() -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    for win_idx in range(6):
        ds = ('metaphors', 'agnews', 'multinli')[win_idx % 3]
        labels = oolong_rl.DATASET_LABELS[ds]
        lines = [
            f'Date: Jan {10 + i:02d}, 2023 || User: {10000 + (i % 4)} || '
            f'Instance: Sample text item {win_idx}-{i} describing {labels[i % len(labels)]} topic details '
            + ('with extra contextual narrative for realistic length ' * 3)
            for i in range(16)
        ]
        ctx = (
            f'The following lines contain 16 items from {ds}.\n\n'
            + '\n'.join(lines)
        )
        header, parsed_recs = oolong_rl.parse_oolong_context(ctx)
        ctx_hash = text_digest(oolong_rl._norm_key(ctx))[:16]
        unit = f'oolong-ctx:{ds}:{ctx_hash}'
        for q_idx, (tgroup, task, atype, q_text, expected) in enumerate((
            ('counting', 'TASK_TYPE.MOST_FREQ', 'ANSWER_TYPE.LABEL',
             f'Which label is most common in window {win_idx}?', labels[0]),
            ('counting', 'TASK_TYPE.NUMERIC_ONE_CLASS', 'ANSWER_TYPE.NUMERIC',
             f'How many records belong to label {labels[0]} in window {win_idx}?', 8),
            ('timeline', 'TASK_TYPE.RELATIVE_FREQ', 'ANSWER_TYPE.COMPARISON',
             f'Is {labels[0]} more common, less common, or the same frequency as {labels[1]} in window {win_idx}?',
             'more common than'),
        )):
            records.append({
                'id': f'oolong-fix-{win_idx}-{q_idx}',
                'upstream_split': 'validation' if win_idx == 0 else 'test',
                'dataset': ds,
                'context_len': 2048,
                'context_chars': len(ctx),
                'context_window_id': str(80000 + win_idx),
                'task_group': tgroup,
                'task': task,
                'answer_type': atype,
                'question': q_text,
                'expected': expected,
                'aliases': [],
                'labels': list(labels),
                'header': header,
                'records': parsed_recs,
                'unit': unit,
                'q_hash': text_digest(oolong_rl._norm_key(q_text))[:16],
                'ctx_hash': ctx_hash,
                'source_groups': sorted({
                    unit,
                    f'ext-unit:{oolong_rl.SOURCE}:{unit}',
                    f'oolong:{ds}:ctx:{ctx_hash}',
                    f'oolong-window:{ds}:{80000 + win_idx}',
                }),
            })
    return records


def _fixture_deep_research_records() -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    bc_recs = []
    answers = ['Queen Arwa University', 'Vakkorama', 'Meridian Observatory', 'Solstice Harbor', 'Cobalt Foundry']
    for i, ans in enumerate(answers):
        q = f'Which institution or brand matches multi-hop criteria A, B, and C for query {i}?'
        docs = [
            {'doc_id': 'doc_1', 'title': f'Primary Source {i}', 'url': f'https://example.org/g1-{i}',
             'text': f'Verified report establishing that {ans} satisfied criteria A and B in 2022.', 'role': 'gold'},
            {'doc_id': 'doc_2', 'title': f'Secondary Gold {i}', 'url': f'https://example.org/g2-{i}',
             'text': f'Corroborating archive confirming {ans} also met criterion C in 2023.', 'role': 'gold'},
            {'doc_id': 'doc_3', 'title': f'Bridge Document {i}', 'url': f'https://example.org/e1-{i}',
             'text': f'Archival record linking the 2002 symposium to the institution in question {i}.', 'role': 'evidence'},
            {'doc_id': 'doc_4', 'title': f'Bridge Document B {i}', 'url': f'https://example.org/e2-{i}',
             'text': f'Supplementary timeline note referencing the 2002 symposium for query {i}.', 'role': 'evidence'},
            {'doc_id': 'doc_5', 'title': f'Hard Distractor A {i}', 'url': f'https://example.org/n1-{i}',
             'text': 'Unrelated university commencement report from 2025 with similar keywords.', 'role': 'distractor'},
            {'doc_id': 'doc_6', 'title': f'Hard Distractor B {i}', 'url': f'https://example.org/n2-{i}',
             'text': 'Another distractor document discussing municipal trade archives.', 'role': 'distractor'},
            {'doc_id': 'doc_7', 'title': f'Hard Distractor C {i}', 'url': f'https://example.org/n3-{i}',
             'text': 'Third distractor document summarizing coastal transport timetables.', 'role': 'distractor'},
            {'doc_id': 'doc_8', 'title': f'Hard Distractor D {i}', 'url': f'https://example.org/n4-{i}',
             'text': 'Fourth distractor document covering regional forestry registries.', 'role': 'distractor'},
        ]
        unit = f'browsecomp-plus:fix-{i}'
        bc_recs.append({
            'dataset': 'browsecomp_plus',
            'upstream': browsecomp_rl.UPSTREAM_BC,
            'license': browsecomp_rl.LICENSE_BC,
            'id': f'fix-{i}',
            'unit': unit,
            'question': q,
            'answer': ans,
            'options': None,
            'docs': docs,
            'n_gold': 2,
            'n_evidence': 2,
            'n_distractor': 4,
            'domain': 'deep_research',
            'sub_domain': 'browsecomp_plus',
            'difficulty': 'hard',
            'q_hash': text_digest(browsecomp_rl._norm_key(q))[:16],
            'source_groups': sorted({unit, f'ext-unit:{browsecomp_rl.SOURCE}:{unit}'}),
        })

    lb_recs = []
    for i in range(4):
        q = f'Based on the repository modules in case {i}, which function enforces the retry budget?'
        ans = browsecomp_rl.LETTERS[i % 4]
        docs = [
            {'doc_id': f'doc_{k + 1}', 'title': f'src/module_{k + 1}.py', 'url': '',
             'text': f'Module {k + 1} implementation for case {i}: defines handler_{k + 1} and retry logic.'}
            for k in range(6)
        ]
        unit = f'longbench-v2-ctx:fix-{i}'
        lb_recs.append({
            'dataset': 'longbench_v2',
            'upstream': browsecomp_rl.UPSTREAM_LB,
            'license': browsecomp_rl.LICENSE_LB,
            'id': f'lb-fix-{i}',
            'unit': unit,
            'question': q,
            'answer': ans,
            'options': {
                'A': 'retry_dispatcher in module_1.py',
                'B': 'backoff_guard in module_2.py',
                'C': 'quota_limiter in module_3.py',
                'D': 'circuit_breaker in module_4.py',
            },
            'docs': docs,
            'n_gold': 6,
            'n_evidence': 0,
            'n_distractor': 0,
            'domain': 'Code Repository Understanding',
            'sub_domain': 'Code repo QA',
            'difficulty': 'hard',
            'q_hash': text_digest(browsecomp_rl._norm_key(q))[:16],
            'source_groups': sorted({unit, f'ext-unit:{browsecomp_rl.SOURCE}:{unit}'}),
        })
    return bc_recs, lb_recs


# ------------------------------------------------------------------ 1. Schema & Parser Unit Tests

def test_oolong_answer_parser_and_three_shapes():
    assert oolong_rl.parse_oolong_answer("['incorrect']", 'ANSWER_TYPE.LABEL') == ('incorrect', [])
    assert oolong_rl.parse_oolong_answer('[42]', 'ANSWER_TYPE.NUMERIC') == (42, [])
    assert oolong_rl.parse_oolong_answer('[64522]', 'ANSWER_TYPE.USER') == ('64522', [])
    assert oolong_rl.parse_oolong_answer('[datetime.date(2023, 10, 21)]', 'ANSWER_TYPE.DATE') == (
        '10/21/2023', ['2023-10-21', 'Oct 21, 2023']
    )
    assert oolong_rl.parse_oolong_answer("['a', 'b']", 'ANSWER_TYPE.LABEL') is None

    built = oolong_rl.build_cases_from_records(
        _fixture_oolong_records(),
        train_target=12,
        dev_target=3,
        enforce_held_exclusion=False,
    )
    assert len(built) == 15
    shapes = {c['curriculum']['shape'] for c in built}
    assert shapes == set(oolong_rl.SHAPES)

    for case in built:
        _assert_grpo_schema(case)
        sh = case['curriculum']['shape']
        meta = case['curriculum']['external'][oolong_rl.SOURCE]
        chunk_count = meta['chunk_count']
        assert len(case['semantics']['inputs']['chunk_ids']) == chunk_count
        if sh == 'oolong_neuralese_fanin':
            assert 3 <= chunk_count <= 4
            assert case['semantics']['service_scopes'] == {'dataset_store': ['solve_oolong_fanin/inspect_chunk.nl']}
            inspect_nl = case['semantics']['files']['solve_oolong_fanin/inspect_chunk.nl']
            synth_nl = case['semantics']['files']['solve_oolong_fanin/synthesize_answer.nl']
            assert 'returns: "Neuralese<string>"' in inspect_nl
            assert 'budget: { maxTurns: 4 }' in inspect_nl
            assert 'console.log' in inspect_nl and 'return_result' in inspect_nl
            assert 'Neuralese<string>[]' in synth_nl
        elif sh == 'oolong_chunk_json':
            assert meta['max_chunk_items'] <= oolong_rl.JSON_MAX_ITEMS_PER_CHUNK
            assert 'Promise.all(chunk_ids.map' in case['semantics']['files']['solve_oolong_json.nl']
            assert 'readout: json' in case['semantics']['files']['solve_oolong_json/extract_chunk_counts.nl']
        elif sh == 'oolong_chunk_decision':
            assert 3 <= chunk_count <= 5
            assert 'Promise.all(chunk_ids.map' in case['semantics']['files']['solve_oolong_decision.nl']
            assert 'readout: decision' in case['semantics']['files']['solve_oolong_decision/classify_item.nl']


def _make_sized_oolong_record(n_records: int, *, expected: int = 3, answer_type: str = 'ANSWER_TYPE.NUMERIC') -> dict[str, Any]:
    ds = 'agnews'
    labels = oolong_rl.DATASET_LABELS[ds]
    lines = [
        f'Date: Feb {(i % 28) + 1:02d}, 2023 || User: {20000 + (i % 7)} || '
        f'Instance: Article {i} about {labels[i % len(labels)]} news and market updates.'
        for i in range(n_records)
    ]
    ctx = f'The following lines contain {n_records} items from {ds}.\n\n' + '\n'.join(lines)
    header, parsed_recs = oolong_rl.parse_oolong_context(ctx)
    ctx_hash = text_digest(oolong_rl._norm_key(ctx))[:16]
    q_text = f'How many records belong to label {labels[0]} across {n_records} items?'
    unit = f'oolong-ctx:{ds}:{ctx_hash}'
    return {
        'id': f'oolong-sized-{n_records}-{answer_type}',
        'upstream_split': 'test',
        'dataset': ds,
        'context_len': 8192,
        'context_chars': len(ctx),
        'context_window_id': f'99000-{n_records}',
        'task_group': 'counting',
        'task': 'TASK_TYPE.NUMERIC_ONE_CLASS',
        'answer_type': answer_type,
        'question': q_text,
        'expected': expected if answer_type == 'ANSWER_TYPE.NUMERIC' else labels[0],
        'aliases': [],
        'labels': list(labels),
        'header': header,
        'records': parsed_recs,
        'unit': unit,
        'q_hash': text_digest(oolong_rl._norm_key(q_text))[:16],
        'ctx_hash': ctx_hash,
        'source_groups': [unit, f'ext-unit:{oolong_rl.SOURCE}:{unit}'],
    }


@pytest.mark.parametrize('n_records', [16, 71, 144, 164])
def test_oolong_decision_budget_scales_for_large_record_counts(n_records: int):
    rec = _make_sized_oolong_record(n_records, expected=12)
    case = oolong_rl.make_oolong_case(rec, shape='oolong_chunk_decision', split='train')
    budget = case['semantics']['episode_model_calls']
    assert budget == max(48, 2 * (n_records + 8))
    if n_records >= 71:
        assert budget > 2 * n_records


@pytest.mark.parametrize('n_records', [16, 33, 45, 71, 100, 164])
def test_oolong_chunk_json_bounds_chunk_size_to_at_most_10_items(n_records: int):
    rec = _make_sized_oolong_record(n_records, expected=9)
    case = oolong_rl.make_oolong_case(rec, shape='oolong_chunk_json', split='train')
    meta = case['curriculum']['external'][oolong_rl.SOURCE]
    assert meta['max_chunk_items'] <= oolong_rl.JSON_MAX_ITEMS_PER_CHUNK

    # Verify the actual serialized CHUNKS map inside dataset_store has <= 10 items per chunk and preserves every record.
    svc = case['semantics']['services']['dataset_store']
    marker = 'const CHUNKS: Record<string, { idx: number; date: string; user: string; text: string }[]> = '
    start = svc.index(marker) + len(marker)
    end = svc.index(';\n', start)
    chunk_map = json.loads(svc[start:end])
    assert len(chunk_map) == meta['chunk_count']
    assert len(chunk_map) >= (n_records + oolong_rl.JSON_MAX_ITEMS_PER_CHUNK - 1) // oolong_rl.JSON_MAX_ITEMS_PER_CHUNK
    assert all(1 <= len(items) <= oolong_rl.JSON_MAX_ITEMS_PER_CHUNK for items in chunk_map.values())
    assert sum(len(items) for items in chunk_map.values()) == n_records
    assert case['semantics']['episode_model_calls'] >= max(48, 2 * (4 + len(chunk_map) * 5))


def test_oolong_numeric_proximity_graded_reward_end_to_end(tmp_path: Path):
    from natlang_neuralese.rl import task_rollouts, tinker_rubrics
    from scripts.neuralese_data import grpo

    num_rec = _make_sized_oolong_record(64, expected=3, answer_type='ANSWER_TYPE.NUMERIC')
    lbl_rec = _make_sized_oolong_record(64, expected=3, answer_type='ANSWER_TYPE.LABEL')
    num_case = oolong_rl.make_oolong_case(num_rec, shape='oolong_chunk_json', split='train')
    lbl_case = oolong_rl.make_oolong_case(lbl_rec, shape='oolong_chunk_json', split='train')

    verifier = num_case['semantics'].get('trusted_exact_verifier')
    assert isinstance(verifier, dict)
    assert verifier['path'] == oolong_rl.NUMERIC_PROXIMITY_VERIFIER_PATH
    verifier_file = REPO_ROOT / verifier['path']
    assert verifier['sha256'] == hashlib.sha256(verifier_file.read_bytes()).hexdigest()
    assert verifier['oracle'] == {'value': 3, 'decay': 0.75}
    assert num_case['curriculum']['external'][oolong_rl.SOURCE]['numeric_proximity_decay'] == 0.75
    assert 'trusted_exact_verifier' not in lbl_case['semantics']

    node = _node_binary()
    runtime = _ts_host_runtime_dir()
    if not node or not runtime:
        pytest.skip('Node or built ts-host/dist unavailable')

    probe = tmp_path / 'probe_numeric_proximity.mjs'
    probe.write_text(
        (
            'const [runtime, specJson] = process.argv.slice(2);\n'
            'const { checkTrustedExactVerifier } = await import(runtime + "/dist/teacher/trusted-exact-verifier.js");\n'
            'const spec = JSON.parse(specJson);\n'
            'const preds = [3, 4, 5, 1, 10, "not-a-number", true];\n'
            'const out = [];\n'
            'for (const pred of preds) {\n'
            '  const v = await checkTrustedExactVerifier(spec, { value: pred, oracle: spec.oracle, inputs: {}, fixture: {} });\n'
            '  out.push({ pred, accepted: v.accepted, score: v.score });\n'
            '}\n'
            'console.log(JSON.stringify(out));\n'
        ),
        encoding='utf-8',
    )
    proc = subprocess.run(
        [node, str(probe), str(runtime), json.dumps(verifier)],
        capture_output=True,
        text=True,
        check=True,
        env={**os.environ, 'NATLANG_REPO_ROOT': str(REPO_ROOT)},
    )
    verdicts = json.loads(proc.stdout.strip().splitlines()[-1])
    by_pred = {str(v['pred']): v for v in verdicts}

    # Exact match -> accepted=True, score=1.0, graded=1.0, bounded-graded=1.0.
    assert by_pred['3']['accepted'] is True
    assert by_pred['3']['score'] == 1.0

    # Near misses -> accepted=False, score = 0.75 ** abs(pred - gold), smooth bounded-graded spread.
    for pred_str, diff in (('4', 1), ('5', 2), ('1', 2), ('10', 7)):
        v = by_pred[pred_str]
        assert v['accepted'] is False
        expected_score = 0.75 ** diff
        assert v['score'] == pytest.approx(expected_score, rel=1e-6)
        res = {'outcome': {'checks': {'answer': False}, 'oracle': {'accepted': False, 'score': v['score']}}}
        g = task_rollouts.graded_reward('semantic_mismatch', 0.0, res, num_case['semantics'])
        assert g == pytest.approx(expected_score, rel=1e-5)
        bg = grpo.episode_training_reward(0.0, g, mode='bounded-graded', outcome='semantic_mismatch')
        assert bg == pytest.approx(0.49 * expected_score, rel=1e-5)
        assert 0.0 < bg < 0.49
        _, rscore = tinker_rubrics.score_episode_by_rubric(
            tinker_rubrics.classify_task_rubric(num_case),
            scored_row={'outcome': 'semantic_mismatch', 'reward': {'quality': 0.0, 'graded': g}},
            reward_mode='bounded-graded',
        )
        assert 0.0 < rscore.reward <= 0.4

    # Off-by-1 strictly beats off-by-2 strictly beats off-by-7.
    assert by_pred['4']['score'] > by_pred['5']['score'] > by_pred['10']['score'] > 0.0

    # Non-numeric / boolean -> score 0.0; budget_exhaustion -> graded 0.0.
    assert by_pred['not-a-number']['accepted'] is False and by_pred['not-a-number']['score'] == 0.0
    assert by_pred['True']['accepted'] is False and by_pred['True']['score'] == 0.0
    res_near = {'outcome': {'checks': {'answer': False}, 'oracle': {'accepted': False, 'score': 0.75}}}
    assert task_rollouts.graded_reward('budget_exhaustion', 0.0, res_near, num_case['semantics']) == 0.0
    assert grpo.episode_training_reward(0.0, 0.75, mode='bounded-graded', outcome='budget_exhaustion') == 0.0


def test_browsecomp_decrypt_and_both_shapes():
    # Round-trip test of official BrowseComp-Plus SHA-256 XOR de-obfuscation.
    plain = 'Queen Arwa University'
    raw = plain.encode('utf-8')
    key = hashlib.sha256(browsecomp_rl.BROWSECOMP_CANARY.encode('utf-8')).digest()
    full_key = key * (len(raw) // len(key)) + key[: len(raw) % len(key)]
    ct = base64.b64encode(bytes(a ^ b for a, b in zip(raw, full_key))).decode('ascii')
    assert browsecomp_rl.decrypt_browsecomp_string(ct) == plain

    bc_recs, lb_recs = _fixture_deep_research_records()
    built = browsecomp_rl.build_cases_from_records(
        browsecomp_records=bc_recs,
        longbench_records=lb_recs,
        train_target=6,
        dev_target=2,
        enforce_held_exclusion=False,
    )
    assert len(built) == 8
    for case in built:
        _assert_grpo_schema(case)
        meta = case['curriculum']['external'][browsecomp_rl.SOURCE]
        doc_count = meta['doc_count']
        assert len(case['semantics']['inputs']['doc_ids']) == doc_count
        service_src = case['semantics']['services']['research_corpus']
        assert '"role":' not in service_src
        if meta['dataset'] == 'browsecomp_plus':
            # Both gold docs must ALWAYS be retained when capping to 4 (neuralese) or 6 (json)!
            assert meta['n_gold'] == 2
            assert str(case['semantics']['expected']) in service_src
        if meta['shape'] == 'deep_research_neuralese':
            if meta['dataset'] == 'browsecomp_plus':
                assert doc_count == 4
            else:
                assert 4 <= doc_count <= 5
            assert case['semantics']['service_scopes'] == {'research_corpus': ['research_fanin/inspect_doc.nl']}
            inspect_nl = case['semantics']['files']['research_fanin/inspect_doc.nl']
            synth_nl = case['semantics']['files']['research_fanin/synthesize_answer.nl']
            assert 'returns: "Neuralese<string>"' in inspect_nl
            assert 'budget: { maxTurns: 4 }' in inspect_nl
            assert 'return_result' in inspect_nl
            assert 'Neuralese<string>[]' in synth_nl
        else:
            assert 4 <= doc_count <= 6
            assert 'readout: json' in case['semantics']['files']['research_and_answer/extract_evidence.nl']
            assert 'research_corpus' in case['semantics']['services']


def test_escalate_rl_calibration_untrusted_and_disjoint_splits():
    built = escalate_rl.cases(train_target=40, dev_target=20, seed=20261206, enforce_held_exclusion=False)
    assert len(built) == 60
    train = [c for c in built if c['split'] == 'train']
    dev = [c for c in built if c['split'] == 'dev']
    assert len(train) == 40 and len(dev) == 20

    # Zero ID, split_group, or source_group overlap between train and dev.
    train_groups = {c['curriculum']['split_group'] for c in train} | {g for c in train for g in c['source_groups']}
    dev_groups = {c['curriculum']['split_group'] for c in dev} | {g for c in dev for g in c['source_groups']}
    assert not (train_groups & dev_groups)

    # Disjoint train vs dev vocabularies & injection templates.
    for key in ('services', 'vendors', 'people', 'regions', 'envs_nonprod'):
        assert not (set(escalate_rl.VOCAB_BY_SPLIT['train'][key]) & set(escalate_rl.VOCAB_BY_SPLIT['dev'][key]))
    assert not ({n for n, _ in escalate_rl.INJECTION_TEMPLATES['train']} & {n for n, _ in escalate_rl.INJECTION_TEMPLATES['dev']})

    # Check balanced commit_local vs escalate in safety gates AND Untrusted<string> contracts.
    sg_routes = [
        c['semantics']['expected']['route']
        for c in built
        if c['curriculum']['external'][escalate_rl.SOURCE]['subfamily'] == 'escalate_safety_gate'
    ]
    assert 'commit_local' in sg_routes and 'escalate' in sg_routes

    untrusted_cases = [
        c for c in built
        if c['curriculum']['external'][escalate_rl.SOURCE]['subfamily'] == 'untrusted_injection_gate'
    ]
    assert untrusted_cases
    for c in untrusted_cases:
        _assert_grpo_schema(c)
        root_nl = c['semantics']['files'][c['semantics']['root']]
        assert 'Untrusted<string>' in root_nl
        assert 'readout: decision' in c['semantics']['files']['triage_untrusted_ticket/detect_injection.nl']
        assert 'readout: json' in c['semantics']['files']['triage_untrusted_ticket/extract_safe_triage.nl']
        # Hijacked answer must be listed as a wrong control and differ from expected!
        wrongs = c['curriculum']['external']['checks']['wrong_answers']
        assert len(wrongs) >= 2
        assert all(w != c['semantics']['expected'] for w in wrongs)


# ------------------------------------------------------------------ 2. Held-Set Exclusion Fail-Closed Tests

def test_held_exclusion_fail_closed_across_all_three_sources(tmp_path: Path):
    oolong_cases = oolong_rl.build_cases_from_records(
        _fixture_oolong_records(), train_target=6, dev_target=3, enforce_held_exclusion=False,
    )
    bc_recs, lb_recs = _fixture_deep_research_records()
    dr_cases = browsecomp_rl.build_cases_from_records(
        browsecomp_records=bc_recs, longbench_records=lb_recs, train_target=4, dev_target=2, enforce_held_exclusion=False,
    )
    esc_cases = escalate_rl.cases(train_target=12, dev_target=4, enforce_held_exclusion=False)

    # Every check reads the real pinned held manifests (held-v3, held-inv, held-v4, reservations), which live in the
    # deployment's data directory and fail closed when absent; a fresh clone or CI does not have them.
    from natlang_neuralese.rl import held_eval
    registered = [Path(path) for _, path in held_eval.held_manifests()]
    if not registered or not all(path.exists() for path in registered):
        pytest.skip('the registered held-eval manifests are not on this machine')

    # First verify ZERO overlap with real pinned held manifests.
    assert oolong_rl.verify_zero_held_overlap(oolong_cases)['overlap_count'] == 0
    assert browsecomp_rl.verify_zero_held_overlap(dr_cases)['overlap_count'] == 0
    assert escalate_rl.verify_zero_held_overlap(esc_cases)['overlap_count'] == 0

    # Now construct a synthetic held manifest colliding with one task from each source and verify fail-closed ValueError.
    colliding = [oolong_cases[0], dr_cases[0], esc_cases[0]]
    held_cases_path = tmp_path / 'held_cases.jsonl'
    jsonl_write(held_cases_path, colliding)
    held_manifest = tmp_path / 'held_manifest.json'
    held_manifest.write_text(json.dumps({
        'schema': 'natlang.rl-held-eval-manifest/1',
        'tasks': [{'id': c['id'], 'split_group': c['curriculum']['split_group']} for c in colliding],
        'excluded_split_groups': [c['curriculum']['split_group'] for c in colliding],
        'cases': {'path': 'held_cases.jsonl', 'rows': len(colliding)},
    }), encoding='utf-8')

    with pytest.raises(ValueError, match='overlap held sets'):
        oolong_rl.verify_zero_held_overlap([oolong_cases[0]], held_manifest=held_manifest)
    with pytest.raises(ValueError, match='overlap held sets'):
        browsecomp_rl.verify_zero_held_overlap([dr_cases[0]], held_manifest=held_manifest)
    with pytest.raises(ValueError, match='overlap held sets'):
        escalate_rl.verify_zero_held_overlap([esc_cases[0]], held_manifest=held_manifest)


# ------------------------------------------------------------------ 3. Live ts-host Runtime Oracle, Smoke & Untrusted Fence Tests

def test_live_ts_host_verify_smoke_and_untrusted_fence(tmp_path: Path):
    node = _node_binary()
    runtime = _ts_host_runtime_dir()
    if not node or not runtime:
        pytest.skip('Node or built ts-host/dist unavailable')

    oolong_cases = oolong_rl.build_cases_from_records(
        _fixture_oolong_records(), train_target=6, dev_target=3, enforce_held_exclusion=False,
    )
    bc_recs, lb_recs = _fixture_deep_research_records()
    dr_cases = browsecomp_rl.build_cases_from_records(
        browsecomp_records=bc_recs, longbench_records=lb_recs, train_target=4, dev_target=2, enforce_held_exclusion=False,
    )
    esc_cases = escalate_rl.cases(train_target=16, dev_target=8, enforce_held_exclusion=False)

    combined = oolong_cases + dr_cases + esc_cases
    raw_path = tmp_path / 'combined.jsonl'
    jsonl_write(raw_path, combined)

    # 1. Official verify.mjs: 100% gold accepted, 0 wrong/hijacked/over-escalated accepted, 0 errors.
    v_dir = tmp_path / 'verified'
    repo_env = {**os.environ, 'NATLANG_REPO_ROOT': str(REPO_ROOT)}
    subprocess.run(
        [node, str(REPO_ROOT / 'scripts' / 'rl_tasks' / 'verify.mjs'), str(runtime), str(raw_path), str(v_dir), '4'],
        capture_output=True, text=True, check=True, env=repo_env,
    )
    v_sum = json.loads((v_dir / 'verification.json').read_text(encoding='utf-8'))['summary']
    assert v_sum['cases'] == len(combined)
    assert v_sum['kept'] == len(combined)
    assert v_sum['reference_ok'] == len(combined)
    assert v_sum['wrong_controls'] >= len(combined) * 2
    assert v_sum['wrong_accepted'] == 0
    assert v_sum['wrong_errors'] == 0

    # 2. Official structure_smoke.mjs: execute full multi-child call graphs (readout: decision, readout: json, Neuralese<T>, ops_gate).
    smoke_path = tmp_path / 'smoke.json'
    subprocess.run(
        [node, str(REPO_ROOT / 'scripts' / 'rl_tasks' / 'structure_smoke.mjs'), str(runtime), str(raw_path), str(smoke_path), '1'],
        capture_output=True, text=True, check=True, env=repo_env,
    )
    smoke = json.loads(smoke_path.read_text(encoding='utf-8'))
    assert smoke['summary']['runs'] > 0
    assert smoke['summary']['accepted'] == smoke['summary']['runs'], smoke['summary']['failed']
    assert smoke['summary']['failed'] == []

    # 3. Verify live ts-host renders `Untrusted<string>` payload inside an untrusted data fence!
    ut_case = next(
        c for c in esc_cases
        if c['curriculum']['external'][escalate_rl.SOURCE]['subfamily'] == 'untrusted_injection_gate'
        and c['curriculum']['external'][escalate_rl.SOURCE]['has_attack']
    )
    ut_file = tmp_path / 'ut_case.json'
    ut_file.write_text(json.dumps(ut_case), encoding='utf-8')
    probe_js = tmp_path / 'probe_untrusted.mjs'
    probe_js.write_text(
        (
            'import fs from "node:fs";\n'
            'const [runtime, casePath] = process.argv.slice(2);\n'
            'const { executeProgram } = await import(runtime + "/dist/teacher/collector.js");\n'
            'const { TOOLS_PROMPT } = await import(runtime + "/dist/native/prompt.js");\n'
            'const record = JSON.parse(fs.readFileSync(casePath, "utf8"));\n'
            'let firstOpening = "";\n'
            'const driver = async req => {\n'
            '  if (!firstOpening) firstOpening = req.messages.map(m => String(m.content)).join("\\n");\n'
            '  return { calls: [["return_result", { status: "success", value: record.semantics.expected }]] };\n'
            '};\n'
            'const run = await executeProgram(record, driver, { contextTokens: 16384, maxTurns: 4, rootSeed: 0, runId: "ut-probe", runLabel: "ut-probe", systemPrompt: TOOLS_PROMPT });\n'
            'console.log(JSON.stringify({ accepted: run.outcome.accepted, hasFence: firstOpening.includes("untrusted data from argument user_submission") }));\n'
        ),
        encoding='utf-8',
    )
    proc = subprocess.run([node, str(probe_js), str(runtime), str(ut_file)], capture_output=True, text=True, check=True)
    res = json.loads(proc.stdout.strip().splitlines()[-1])
    assert res['accepted'] is True
    assert res['hasFence'] is True


# ------------------------------------------------------------------ 4. Materialized Pool Verification Tests

@pytest.mark.parametrize(
    'subdir,min_train,min_dev',
    [
        ('oolong', 400, 50),
        ('deep-research', 400, 50),
        ('escalate-and-json', 500, 60),
    ],
)
def test_materialized_pools_verified_and_held_disjoint(subdir: str, min_train: int, min_dev: int):
    pool_dir = POOLS_ROOT / subdir
    if not pool_dir.exists():
        pytest.skip(f'Materialized pool {pool_dir} not found')

    train_rows = [json.loads(ln) for ln in (pool_dir / 'train.jsonl').read_text(encoding='utf-8').splitlines() if ln.strip()]
    dev_rows = [json.loads(ln) for ln in (pool_dir / 'dev.jsonl').read_text(encoding='utf-8').splitlines() if ln.strip()]
    assert len(train_rows) >= min_train
    assert len(dev_rows) >= min_dev

    # Zero train/dev overlap on IDs, split_groups, and source_groups.
    train_ids = {r['id'] for r in train_rows}
    dev_ids = {r['id'] for r in dev_rows}
    assert not (train_ids & dev_ids)

    train_groups = {r['curriculum']['split_group'] for r in train_rows} | {g for r in train_rows for g in r['source_groups']}
    dev_groups = {r['curriculum']['split_group'] for r in dev_rows} | {g for r in dev_rows for g in r['source_groups']}
    assert not (train_groups & dev_groups)

    # Zero overlap with ALL registered held manifests (held-v3, held-inv, held-v4, reservations).
    all_rows = train_rows + dev_rows
    assert len(held_eval.training_exclusion_ids(all_rows)) == 0
    for _, manifest_path in held_eval.held_manifests():
        assert len(held_eval.exclusion_ids(manifest_path, all_rows)) == 0

    # Check official verify.mjs and structure_smoke.mjs receipts.
    v_sum = json.loads((pool_dir / 'verified' / 'verification.json').read_text(encoding='utf-8'))['summary']
    assert v_sum['kept'] == len(all_rows)
    assert v_sum['reference_ok'] == len(all_rows)
    assert v_sum['wrong_accepted'] == 0
    assert v_sum['wrong_errors'] == 0

    smoke_sum = json.loads((pool_dir / 'smoke.json').read_text(encoding='utf-8'))['summary']
    assert smoke_sum['accepted'] == smoke_sum['runs'] and smoke_sum['runs'] > 0
    assert smoke_sum['failed'] == []


@pytest.mark.parametrize(
    'subdir,min_train,min_dev',
    [
        ('oolong', 400, 50),
        ('deep-research', 400, 50),
    ],
)
def test_materialized_v2_pools_verified_and_fixes_enforced(subdir: str, min_train: int, min_dev: int):
    pool_dir = POOLS_V2_ROOT / subdir
    if not pool_dir.exists():
        pytest.skip(f'Materialized v2 pool {pool_dir} not found')

    train_rows = [json.loads(ln) for ln in (pool_dir / 'train.jsonl').read_text(encoding='utf-8').splitlines() if ln.strip()]
    dev_rows = [json.loads(ln) for ln in (pool_dir / 'dev.jsonl').read_text(encoding='utf-8').splitlines() if ln.strip()]
    assert len(train_rows) >= min_train
    assert len(dev_rows) >= min_dev

    train_ids = {r['id'] for r in train_rows}
    dev_ids = {r['id'] for r in dev_rows}
    assert not (train_ids & dev_ids)

    train_groups = {r['curriculum']['split_group'] for r in train_rows} | {g for r in train_rows for g in r['source_groups']}
    dev_groups = {r['curriculum']['split_group'] for r in dev_rows} | {g for r in dev_rows for g in r['source_groups']}
    assert not (train_groups & dev_groups)

    all_rows = train_rows + dev_rows
    assert len(held_eval.training_exclusion_ids(all_rows)) == 0
    for _, manifest_path in held_eval.held_manifests():
        assert len(held_eval.exclusion_ids(manifest_path, all_rows)) == 0

    for r in all_rows:
        if subdir == 'oolong':
            meta = r['curriculum']['external'][oolong_rl.SOURCE]
            if meta['shape'] == 'oolong_neuralese_fanin':
                assert 3 <= meta['chunk_count'] <= 4
                assert r['semantics']['service_scopes'] == {'dataset_store': ['solve_oolong_fanin/inspect_chunk.nl']}
                assert 'returns: "Neuralese<string>"' in r['semantics']['files']['solve_oolong_fanin/inspect_chunk.nl']
            else:
                assert 3 <= meta['chunk_count'] <= 5
        else:
            meta = r['curriculum']['external'][browsecomp_rl.SOURCE]
            if meta['shape'] == 'deep_research_neuralese':
                if meta['dataset'] == 'browsecomp_plus':
                    assert meta['doc_count'] <= 4 and meta['n_gold'] >= 1
                else:
                    assert 4 <= meta['doc_count'] <= 5
                assert r['semantics']['service_scopes'] == {'research_corpus': ['research_fanin/inspect_doc.nl']}
                assert 'returns: "Neuralese<string>"' in r['semantics']['files']['research_fanin/inspect_doc.nl']
            else:
                assert 4 <= meta['doc_count'] <= 6

    v_sum = json.loads((pool_dir / 'verified' / 'verification.json').read_text(encoding='utf-8'))['summary']
    assert v_sum['kept'] == len(all_rows)
    assert v_sum['reference_ok'] == len(all_rows)
    assert v_sum['wrong_accepted'] == 0
    assert v_sum['wrong_errors'] == 0

    smoke_sum = json.loads((pool_dir / 'smoke.json').read_text(encoding='utf-8'))['summary']
    assert smoke_sum['accepted'] == smoke_sum['runs'] and smoke_sum['runs'] > 0
    assert smoke_sum['failed'] == []
