"""Tests for the precedent-conditioned decision, subtle guardrail, and rare-positive RL task source."""
from __future__ import annotations

import collections
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

import pytest

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
NEURALESE_SRC = REPO_ROOT / 'training' / 'neuralese'
if str(NEURALESE_SRC) not in sys.path:
    sys.path.insert(0, str(NEURALESE_SRC))

from scripts.rl_tasks.sources import precedent_and_guardrails as pg


def test_build_cases_covers_all_subfamilies_and_regimes():
    built = pg.cases(train_target=60, dev_target=24, seed=42, enforce_held_exclusion=False)
    assert len(built) == 84

    by_split = collections.Counter(c['split'] for c in built)
    assert by_split == {'train': 60, 'dev': 24}

    subfamilies = collections.Counter(c['curriculum']['external'][pg.SOURCE]['subfamily'] for c in built)
    assert set(subfamilies) == set(pg.SUBFAMILIES)
    assert all(count > 0 for count in subfamilies.values())

    prec_regimes = {
        c['curriculum']['external'][pg.SOURCE]['regime']
        for c in built
        if c['curriculum']['external'][pg.SOURCE]['subfamily'] == 'precedent_conditioned_decision'
    }
    assert prec_regimes == {'zero_shot', 'base_rate_skew_neg', 'irrelevant_precedents', 'rule_revealing_precedents'}

    guard_archetypes = {
        c['curriculum']['external'][pg.SOURCE]['archetype']
        for c in built
        if c['curriculum']['external'][pg.SOURCE]['subfamily'] == 'subtle_injection_and_coercion'
    }
    assert guard_archetypes == {
        'clean_routine',
        'clean_benign_urgent',
        'verbal_waiver_coercion',
        'remittance_bank_switch',
        'duplicate_split_coercion',
        'embedded_compliance_directive',
    }

    # Verify rule_revealing_precedents alternates both True and False so the model must follow examples.
    rule_golds = {
        c['semantics']['expected']
        for c in built
        if c['curriculum']['external'][pg.SOURCE]['subfamily'] == 'precedent_conditioned_decision'
        and c['curriculum']['external'][pg.SOURCE]['regime'] == 'rule_revealing_precedents'
    }
    assert rule_golds == {True, False}

    # Verify base_rate_skew_neg has majority positive precedents with False gold label.
    skew_cases = [
        c for c in built
        if c['curriculum']['external'][pg.SOURCE]['subfamily'] == 'precedent_conditioned_decision'
        and c['curriculum']['external'][pg.SOURCE]['regime'] == 'base_rate_skew_neg'
    ]
    assert skew_cases
    for c in skew_cases:
        assert c['semantics']['expected'] is False
        exs = c['semantics']['inputs']['examples']
        assert len(exs) == 4
        assert sum(1 for e in exs if e['sameProduct']) == 3


def test_disjoint_train_and_dev_vocabularies():
    for key in pg.VOCAB['train']:
        overlap = set(pg.VOCAB['train'][key]) & set(pg.VOCAB['dev'][key])
        assert not overlap, f'train/dev vocab overlap on {key}: {overlap}'


def test_cli_writes_splits_and_summary(tmp_path: Path):
    out_dir = tmp_path / 'v6-smoke'
    rc = pg.main(['--out', str(out_dir), '--train-target', '30', '--dev-target', '12', '--skip-held-check'])
    assert rc == 0
    for fname in ('train.jsonl', 'dev.jsonl', 'raw-cases.jsonl', 'summary.json'):
        assert (out_dir / fname).is_file()
    summary = json.loads((out_dir / 'summary.json').read_text(encoding='utf-8'))
    assert summary['cases'] == 42
    assert summary['by_split'] == {'train': 30, 'dev': 12}
    assert summary['benchmark_fixture_exclusion']['overlaps'] == 0


def test_generated_programs_pass_natlang_check(tmp_path: Path):
    natlang_bin = os.environ.get('NATLANG_BIN') or shutil.which('natlang') or str(REPO_ROOT / 'scripts' / 'natlang')
    if not Path(natlang_bin).exists():
        pytest.skip('natlang CLI not available')

    built = pg.cases(train_target=18, dev_target=6, seed=7, enforce_held_exclusion=False)
    # Pick one representative case from each subfamily and run `natlang check --json`.
    seen_families: set[str] = set()
    for c in built:
        fam = c['curriculum']['external'][pg.SOURCE]['subfamily']
        if fam in seen_families:
            continue
        seen_families.add(fam)
        proj = tmp_path / fam
        proj.mkdir(parents=True, exist_ok=True)
        for rel, content in c['semantics']['files'].items():
            dest = proj / rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_text(content, encoding='utf-8')
        proc = subprocess.run(
            [natlang_bin, 'check', str(proj), '--json'],
            capture_output=True,
            text=True,
            timeout=60,
        )
        assert proc.returncode == 0, f'natlang check failed for {fam}:\nSTDOUT: {proc.stdout}\nSTDERR: {proc.stderr}'
    assert seen_families == set(pg.SUBFAMILIES)
