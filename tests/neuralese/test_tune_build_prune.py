"""Regression tests for intermediate artifact GC in natlang_neuralese.tune.build."""
from __future__ import annotations

import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / 'training' / 'neuralese'))

from natlang_neuralese.tune.build import prune_unreferenced_artifacts  # noqa: E402


def test_prune_unreferenced_artifacts_keeps_live_closure_and_deletes_dead(tmp_path: Path) -> None:
    arts = tmp_path / 'artifacts'
    arts.mkdir()
    live_a = arts / 'nnt1_live_a.nnt'
    live_dep = arts / 'nnt1_live_dep.nnt'
    dead_old = arts / 'nnt1_dead_step1.nnt'
    non_nnt = arts / 'notes.txt'
    for p in (live_a, live_dep, dead_old, non_nnt):
        p.write_bytes(b'payload')

    removed = prune_unreferenced_artifacts({'nnt1_live_a', 'nnt1_live_dep'}, arts)

    assert removed == 1
    assert live_a.exists()
    assert live_dep.exists()
    assert not dead_old.exists()
    assert non_nnt.exists()


def test_prune_unreferenced_artifacts_handles_missing_dir(tmp_path: Path) -> None:
    assert prune_unreferenced_artifacts({'nnt1_x'}, tmp_path / 'does_not_exist') == 0
