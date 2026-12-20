"""Tests for `evolve_seesaw_driver.py` (fail-closed split export and Seesaw command construction)."""
from __future__ import annotations

import json
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "scripts" / "neuralese_data"))

from evolve_seesaw_driver import (  # noqa: E402
    build_kb_only_rl_command,
    build_posmem_seesaw_command,
    export_evolve_posmem_splits,
)


def test_export_evolve_posmem_splits_honors_exclusions_and_builds_commands(tmp_path: Path) -> None:
    run_dir = tmp_path / "run1" / "exports"
    run_dir.mkdir(parents=True)
    excl_file = tmp_path / "exclusions.json"
    excl_file.write_text(json.dumps({"excludedIds": ["task_secret", "grp_secret"]}), encoding="utf-8")

    (run_dir / "executor_trajectories.jsonl").write_text(
        "\n".join(
            [
                json.dumps(
                    {
                        "taskId": "task_secret",
                        "sourceGroup": "grp_secret",
                        "split": "train",
                        "passed": True,
                        "prompt": "secret prompt",
                        "summary": "secret fix",
                    }
                ),
                json.dumps(
                    {
                        "taskId": "task_ok_1",
                        "sourceGroup": "grp_alpha",
                        "split": "train",
                        "passed": True,
                        "mountedPackages": ["lang-python"],
                        "prompt": "Fix pytest import path",
                        "summary": "Exported PYTHONPATH cleanly.",
                    }
                ),
                json.dumps(
                    {
                        "taskId": "task_holdout",
                        "sourceGroup": "grp_hold",
                        "split": "holdout",
                        "passed": True,
                        "prompt": "holdout prompt",
                        "summary": "holdout fix",
                    }
                ),
            ]
        )
        + "\n",
        encoding="utf-8",
    )
    (run_dir / "kb_curation_episodes.jsonl").write_text(
        json.dumps(
            {
                "recordId": "kb_1",
                "scope": "pkg:lang-python",
                "action": "ADD",
                "observedLift": 0.5,
                "taskIds": ["task_ok_1"],
                "sourceGroups": ["grp_alpha"],
                "text": "Always use pool.starmap for tuple args.",
            }
        )
        + "\n",
        encoding="utf-8",
    )

    out_dir = tmp_path / "seesaw_data"
    summary = export_evolve_posmem_splits(
        run_dirs=[tmp_path / "run1"],
        out_dir=out_dir,
        manifests=[],
        extra_exclusions=[excl_file],
    )
    assert summary["dropped_excluded"] == 2
    assert (summary["sources"] + summary["held"]) >= 2

    # Verify emitted JSONL rows match the exact `hindsight_kb.recipe.position_memory.load_trajectories` schema.
    for split_name in ("sources.jsonl", "consumers.jsonl", "held.jsonl"):
        p = out_dir / split_name
        for line in p.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            row = json.loads(line)
            assert isinstance(row.get("source_id"), str) and row["source_id"]
            assert isinstance(row.get("scope"), str) and row["scope"]
            assert isinstance(row.get("group_id"), str) and row["group_id"]
            assert isinstance(row.get("messages"), list) and len(row["messages"]) >= 2
            assert "prompt" not in row and "turns" not in row and "blocks" not in row

    hkb_src = REPO_ROOT.parent / "hindsight-kb" / "src"
    if hkb_src.is_dir():
        if str(hkb_src) not in sys.path:
            sys.path.insert(0, str(hkb_src))
        from hindsight_kb.recipe.position_memory import load_trajectories

        for split_name in ("sources.jsonl", "consumers.jsonl", "held.jsonl"):
            loaded = load_trajectories(out_dir / split_name)
            assert isinstance(loaded, list)

    cmd = build_posmem_seesaw_command(
        hindsight_kb_root=tmp_path / "hkb",
        checkpoint=tmp_path / "ckpt.pt",
        data_dir=out_dir,
        output_dir=tmp_path / "posmem_out",
        top_k=16,
        neg_margin=0.20,
        swapped_control_prob=0.30,
    )
    assert "--seesaw-steps" in cmd and "--neg-margin" in cmd and "0.20" in cmd and "--top-k" in cmd and "16" in cmd
    kb_cmd = build_kb_only_rl_command(
        kb_path=tmp_path / "hkb_overlay.sqlite",
        rollouts_path=tmp_path / "rollouts.jsonl",
        out_summary=tmp_path / "sum.json",
    )
    assert "--train-retrieval" in kb_cmd
