from __future__ import annotations

import importlib.util
import random
from pathlib import Path

from natlang_neuralese.compiler.run_t2 import _sample_stratified_dev_rows

_SCRIPT_PATH = Path(__file__).resolve().parents[2] / 'scripts' / 'neuralese_data' / 'prepare_seed_kb_reader_rows.py'
_SPEC = importlib.util.spec_from_file_location('prepare_seed_kb_reader_rows', _SCRIPT_PATH)
assert _SPEC and _SPEC.loader
_PREP = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(_PREP)


def test_sample_stratified_dev_rows_balances_source_kinds():
    rows = [{'key': f'r{i}', 'source_kind': 'rollout'} for i in range(100)]
    rows += [{'key': f's{i}', 'source_kind': 'seed_kb_agentic'} for i in range(20)]
    rows += [{'key': f'c{i}', 'source_kind': 'call_level_teacher'} for i in range(4)]

    sampled = _sample_stratified_dev_rows(rows, 24, random.Random(7))
    assert len(sampled) == 24
    counts = {}
    for row in sampled:
        counts[row['source_kind']] = counts.get(row['source_kind'], 0) + 1
    assert counts['call_level_teacher'] == 4
    assert counts['seed_kb_agentic'] == 10
    assert counts['rollout'] == 10


def test_prepare_seed_kb_reader_rows_deterministic_site_dev_holdout():
    splits = set()
    by_site = {}
    for i in range(60):
        rec = {
            'source_id': f'src-{i}',
            'group_id': f'grp-{i % 5}',
            'scope': 'agentic',
            'roles': ['system', 'user', 'assistant'],
            'blocks': [f'Unique system header number {i}', 'Do the task.', 'Done cleanly.'],
            'train_blocks': [False, False, True],
        }
        out = _PREP.convert_agentic_record(rec, split='train', dev_fraction=0.25)
        assert len(out) == 1
        row = out[0]
        splits.add(row['split'])
        by_site[row['site']] = row['split']
        # Same site always hashes to identical split (no train/dev site leak)
        out2 = _PREP.convert_agentic_record(rec, split='train', dev_fraction=0.25)
        assert out2[0]['split'] == row['split']

    assert 'train' in splits and 'dev-unseen' in splits
    # Opt-out dev_fraction=0.0 keeps everything in train
    out_opt_out = _PREP.convert_agentic_record(
        {
            'source_id': 'src-0',
            'group_id': 'grp-0',
            'scope': 'agentic',
            'roles': ['system', 'user', 'assistant'],
            'blocks': ['Unique system header number 0', 'Do the task.', 'Done cleanly.'],
            'train_blocks': [False, False, True],
        },
        split='train',
        dev_fraction=0.0,
    )
    assert out_opt_out[0]['split'] == 'train'
