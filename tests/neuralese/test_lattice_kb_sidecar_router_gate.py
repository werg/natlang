"""Regression tests for Lattice KB sidecar router training discovery & rollback gate."""
from __future__ import annotations

import json
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts" / "neuralese_data"))
sys.path.insert(0, str(REPO / "training" / "neuralese"))

import serve_lattice_kb_sidecar as sidecar  # noqa: E402


def _make_manager(tmp_path: Path) -> sidecar.LatticeKbSidecarEngine:
    cfg = sidecar.LatticeConfig(
        key_dim=64,
        value_dim=64,
        simplex_dim=8,
        num_paths=4,
        dyadic_depths=(2, 3),
        alpha=0.05,
        router_temp=0.5,
        router_num_layers=2,
        step_top_k=2,
        dtype="int4",
        seed=42,
    )
    return sidecar.LatticeKbSidecarEngine(
        config=cfg,
        max_banks=8,
        local_embedding_model="off",
    )


def test_train_router_discovers_loaded_bank_causal_outcomes_and_gates_rollback(tmp_path: Path) -> None:
    mgr = _make_manager(tmp_path)
    dom_a = tmp_path / "dom_a"
    dom_b = tmp_path / "dom_b"
    for d in (dom_a, dom_b):
        (d / ".natlang" / "kb").mkdir(parents=True, exist_ok=True)
        mgr.write({
            "domain_root": str(d),
            "entries": [{"recordId": f"r_{d.name}", "text": f"helpful domain note for {d.name}", "scope": "domain:test"}],
        })

    pos_rows = [
        {"query": f"contract audit query {i}", "note_text": f"contract audit schema {i}", "delta_score": 1.0, "label": "helped"}
        for i in range(4)
    ]
    neg_rows = [
        {"query": f"python test query {i}", "note_text": f"unrelated multiprocessing note {i}", "delta_score": -1.0, "label": "hurt"}
        for i in range(4)
    ]
    (dom_a / ".natlang" / "kb" / "causal_note_outcomes.jsonl").write_text(
        "\n".join(json.dumps(r) for r in pos_rows) + "\n", encoding="utf-8"
    )
    (dom_b / ".natlang" / "kb" / "causal_note_outcomes.jsonl").write_text(
        "\n".join(json.dumps(r) for r in neg_rows) + "\n", encoding="utf-8"
    )

    pre_fp = mgr.router_fingerprint
    res = mgr.train_router({"steps": 4, "lr": 1e-3})

    assert res["ok"] is True
    assert res["eval_vs_bm25"]["train_pairs"] + res["eval_vs_bm25"]["val_pairs"] == 8
    assert res["accepted"] is (not res["rolled_back"])
    # Post-train held-out AUC must never regress below pre-train AUC because of the rollback gate.
    assert res["eval_vs_bm25"]["post_train_val_auc"] >= res["eval_vs_bm25"]["pre_train_val_auc"] - 1e-6
    if res["rolled_back"]:
        assert res["router_fingerprint"] == pre_fp
        assert res["rebuilt_banks"] == 0
