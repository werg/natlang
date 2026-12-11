"""Tests for saturation-stretching and weakness-unblocking RL task generator upgrades."""
from __future__ import annotations

import random
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / 'training/neuralese'), str(REPO)]

from scripts.rl_tasks.sources import oolong_rl, strict_multidoc_neuralese, strict_repo_pipeline


def _sample_oolong_record() -> dict:
    return {
        'id': 'agnews-999',
        'dataset': 'agnews',
        'context_window_id': 'w1',
        'header': 'Classify each headline into World, Sports, Business, Sci/Tech.',
        'question': 'Is World more common than Sports?',
        'answer_type': 'ANSWER_TYPE.COMPARISON',
        'expected': 'more common than',
        'labels': ['World', 'Sports', 'Business', 'Sci/Tech'],
        'context_chars': 4500,
        'records': [
            {'idx': i, 'date': f'2025-01-{(i % 9) + 1:02d}', 'user': f'u{i % 3}', 'text': f'Headline item {i}'}
            for i in range(18)
        ],
        'unit': 'agnews:w1',
        'upstream_split': 'test',
        'source_groups': ['oolong:agnews:w1'],
        'task_group': 'counting',
        'task': 'TASK_TYPE.RELATIVE_COMPARISON',
        'context_len': 1024,
        'q_hash': 'q1234',
        'ctx_hash': 'c1234',
    }


def test_oolong_chunk_json_uses_item_labels_and_small_chunks() -> None:
    assert oolong_rl.JSON_MAX_ITEMS_PER_CHUNK == 5
    assert 'item_labels: string[]' in oolong_rl.CHUNK_COUNTS_T
    case = oolong_rl.make_oolong_case(_sample_oolong_record(), shape='oolong_chunk_json', split='train')
    files = case['semantics']['files']
    child = files['solve_oolong_json/extract_chunk_counts.nl']
    assert 'item_labels' in child
    assert case['semantics']['episode_model_calls'] >= 56


def test_oolong_neuralese_fanin_has_finish_false_timeline_guidance_and_generous_budget() -> None:
    case = oolong_rl.make_oolong_case(_sample_oolong_record(), shape='oolong_neuralese_fanin', split='train')
    inspect_nl = case['semantics']['files']['solve_oolong_fanin/inspect_chunk.nl']
    assert 'finish: false' in inspect_nl
    assert 'chronological order' in inspect_nl
    assert case['semantics']['episode_model_calls'] >= 64


def test_strict_repo_impact_triage_has_bounded_inspect_and_turn_budget() -> None:
    files = strict_repo_pipeline.build_triage_fanin_program_files(['mod-1', 'mod-2', 'mod-3'])
    inspect_nl = files['triage_symbol_impact/inspect_module.nl']
    assert 'budget: { maxTurns: 4 }' in inspect_nl
    assert 'finish: false' in inspect_nl
    assert 'hits.slice(0, 120)' in inspect_nl


def test_strict_multidoc_supports_5hop_and_generous_budgets() -> None:
    prog5 = strict_multidoc_neuralese.build_sequential_hop_program_files(5)
    assert 'solve_hop_chain/inspect_hop_5.nl' in prog5
    for h in range(1, 6):
        worker = prog5[f'solve_hop_chain/inspect_hop_{h}.nl']
        assert 'finish: false' in worker
        assert '<= 80 words' in worker
