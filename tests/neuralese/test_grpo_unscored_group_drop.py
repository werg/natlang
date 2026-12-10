"""Tests for dropping infra-failed unscored groups before they consume an RL training step."""
from __future__ import annotations

import json
import queue
import sys
import threading
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / 'training/neuralese'), str(REPO / 'scripts/neuralese_data'), str(REPO)]

import grpo


def test_should_drop_unscored_group_rules() -> None:
    # All infra-failed (0 scored, 8 unscored) -> drop
    drop, scored, unscored = grpo.should_drop_unscored_group([{'unscored': True}] * 8)
    assert (drop, scored, unscored) == (True, 0, 8)

    # 1 scored + 7 unscored -> still cannot rank a pair in GRPO -> drop
    drop, scored, unscored = grpo.should_drop_unscored_group(
        [{'reward': {'quality': 1.0}}] + [{'reward': None}] * 7
    )
    assert (drop, scored, unscored) == (True, 1, 7)

    # 2 scored + 6 unscored -> has a rankable pair -> keep
    drop, scored, unscored = grpo.should_drop_unscored_group(
        [{'reward': {'quality': 1.0}}, {'reward': {'quality': 0.0}}] + [{'unscored': True}] * 6
    )
    assert (drop, scored, unscored) == (False, 2, 6)

    # Normal group (all scored) -> keep
    drop, scored, unscored = grpo.should_drop_unscored_group(
        [{'reward': {'quality': 0.5}}] * 8
    )
    assert (drop, scored, unscored) == (False, 8, 0)


def test_collector_score_retires_infra_wrecked_group(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    group_dir = tmp_path / 'g0001'
    (group_dir / 'workers').mkdir(parents=True)
    (group_dir / 'workers' / 'w0.journal.jsonl').write_text('{}\n', encoding='utf-8')

    def fake_score(directory: Path, out_jsonl: Path, **_kwargs) -> None:
        rows = [{'task_id': 't1', 'unscored': True, 'reward': None} for _ in range(8)]
        out_jsonl.write_text('\n'.join(json.dumps(r) for r in rows) + '\n', encoding='utf-8')

    import natlang_neuralese.rl.task_rollouts as task_rollouts

    monkeypatch.setattr(task_rollouts, 'score', fake_score)
    monkeypatch.setattr(grpo, 'compact_group_files', lambda _d: None)

    collector = grpo.Collector.__new__(grpo.Collector)
    collector.lock = threading.Lock()
    collector.ready = queue.Queue()
    collector.outstanding = 1
    collector.groups = {1: {'dir': group_dir, 'versions': [7], 'task_id': 't1'}}
    recorded: list[Path] = []
    collector._record_outcome = lambda d: recorded.append(d)
    collector._teachers = lambda _g: 0

    collector._score(1)

    assert collector.ready.empty()
    assert collector.outstanding == 0
    assert 1 not in collector.groups
    assert (group_dir / grpo.RETIRED).is_file()
    assert recorded == []
