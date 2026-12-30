from __future__ import annotations

import json
from pathlib import Path
import sqlite3
import sys

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
for extra in (REPO_ROOT / "training" / "neuralese", REPO_ROOT / "scripts" / "neuralese_data", REPO_ROOT):
    s = str(extra)
    if s not in sys.path:
        sys.path.insert(0, s)

import eval_public_10x_benchmark as epb
import evolve_cluster_architect as eca


def test_classify_failure_clusters_covers_all_five_modes() -> None:
    assert (
        eca.classify_failure_cluster(
            turns=10,
            eval_calls=0,
            bash_calls=8,
            outcome="done",
            verifier_summary="sqlite3 OperationalError: no such column: County Name",
            action_trace="bash(sqlite3 db.sqlite ...)",
        )
        == "sql_quoting_or_execution_error"
    )
    assert (
        eca.classify_failure_cluster(
            turns=22,
            eval_calls=0,
            bash_calls=20,
            outcome="quiesced",
            verifier_summary="timed out",
            action_trace="",
        )
        == "high_turn_loop_or_rot"
    )
    assert (
        eca.classify_failure_cluster(
            turns=9,
            eval_calls=0,
            bash_calls=7,
            outcome="done",
            verifier_summary="verifier failed",
            action_trace="bash(ls) -> bash(cat)",
        )
        == "raw_bash_no_eval"
    )
    assert (
        eca.classify_failure_cluster(
            turns=4,
            eval_calls=0,
            bash_calls=1,
            outcome="done",
            verifier_summary="wrong answer",
            action_trace="write_file -> return_result",
        )
        == "premature_unverified_return"
    )
    assert (
        eca.classify_failure_cluster(
            turns=10,
            eval_calls=3,
            bash_calls=2,
            outcome="done",
            verifier_summary="assertion failed on edge case",
            action_trace="eval(runTests)",
        )
        == "wrong_contract_or_edge_case"
    )


def test_filter_train_only_tasks_fail_closed_exclusions(tmp_path: Path) -> None:
    excl = tmp_path / "exclusions.json"
    excl.write_text(json.dumps({"taskIds": ["held_task_1"], "sourceGroups": ["held_group_a"]}), encoding="utf-8")
    manifest = tmp_path / "held_manifest.json"
    manifest.write_text(json.dumps({"tasks": [{"id": "held_task_2", "sourceGroup": "sg_2"}]}), encoding="utf-8")
    e_ids, e_groups = eca.load_exclusion_sets([excl], [manifest])
    kept, dropped = eca.filter_train_only_tasks(
        [
            {"id": "held_task_1", "split": "train"},
            {"id": "held_task_2", "split": "train"},
            {"id": "train_3", "sourceGroup": "held_group_a", "split": "train"},
            {"id": "train_4", "split": "eval"},
            {"id": "train_5", "sourceGroup": "ok_group", "split": "train"},
        ],
        e_ids,
        e_groups,
    )
    assert dropped == 4
    assert [t["id"] for t in kept] == ["train_5"]


def test_cross_task_lift_gate_enforces_min_flips_zero_regressions_and_check() -> None:
    # Rejects 1-task flip when min_flips=2
    r_one = eca.evaluate_cross_task_lift_gate(
        check_ok=True,
        cluster_before={"a": False, "b": False, "c": False},
        cluster_after={"a": True, "b": False, "c": False},
        guard_before={"g1": True, "g2": True},
        guard_after={"g1": True, "g2": True},
        min_flips=2,
    )
    assert not r_one.admitted
    assert r_one.cluster_flips == 1

    # Rejects regression on guard task even with 2 flips
    r_reg = eca.evaluate_cross_task_lift_gate(
        check_ok=True,
        cluster_before={"a": False, "b": False},
        cluster_after={"a": True, "b": True},
        guard_before={"g1": True, "g2": True},
        guard_after={"g1": False, "g2": True},
        min_flips=2,
    )
    assert not r_reg.admitted
    assert r_reg.regressions == 1

    # Rejects failed natlang check
    r_chk = eca.evaluate_cross_task_lift_gate(
        check_ok=False,
        cluster_before={"a": False, "b": False},
        cluster_after={"a": True, "b": True},
        guard_before={"g1": True},
        guard_after={"g1": True},
        min_flips=2,
    )
    assert not r_chk.admitted

    # Admits >=2 flips, 0 regressions, check OK
    r_ok = eca.evaluate_cross_task_lift_gate(
        check_ok=True,
        cluster_before={"a": False, "b": False, "c": False},
        cluster_after={"a": True, "b": True, "c": False},
        guard_before={"g1": True, "g2": True},
        guard_after={"g1": True, "g2": True},
        min_flips=2,
    )
    assert r_ok.admitted
    assert r_ok.cluster_flips == 2
    assert r_ok.regressions == 0


def test_validate_proposed_domain_edits_blocks_benchmark_hacks_and_traversal() -> None:
    errs = eca.validate_proposed_domain_edits(
        [
            {"path": "../escape.ts", "content": "export const x = 1;"},
            {"path": "packages/sql-sqlite-analytics/preFlight.ts", "content": "// bird_dev_california_schools_q0"},
        ]
    )
    assert len(errs) == 2
    ok_errs = eca.validate_proposed_domain_edits(
        [{"path": "packages/sql-sqlite-analytics/preFlight.ts", "content": "export async function preFlight() { return null; }"}]
    )
    assert ok_errs == []


def test_eval_diagnose_reports_exoskeleton_adoption_telemetry(tmp_path: Path) -> None:
    suite_dir = tmp_path / "bird_sql_dev"
    calls_dir = suite_dir / "calls"
    blobs_dir = calls_dir / "blobs" / "ab"
    blobs_dir.mkdir(parents=True)
    ehash = "ab" + "0" * 62
    (blobs_dir / ehash[2:]).write_text(
        json.dumps({"kind": "invocation", "text": "Deterministic Package Pre-Flight Digest"}) + "\n"
        + json.dumps({"kind": "action", "name": "return_result", "detail": "Verification guard: solution.py modified"}) + "\n",
        encoding="utf-8",
    )
    con = sqlite3.connect(str(calls_dir / "calls.sqlite"))
    con.execute(
        "CREATE TABLE calls (parent_call_id TEXT, outcome TEXT, events_hash TEXT, model_requests INTEGER, evals INTEGER)"
    )
    con.execute("INSERT INTO calls VALUES (NULL, 'done', ?, 8, 2)", (ehash,))
    con.execute("INSERT INTO calls VALUES (NULL, 'done', '', 12, 0)")
    con.commit()
    con.close()

    counts, _kb, _rlm, exo = epb._inspect_calls_sqlite_trace_telemetry(suite_dir)
    assert counts["completed_done"] == 2
    assert exo["root_calls"] == 2
    assert exo["eval_calls_total"] == 2
    assert exo["eval_episodes"] == 1
    assert exo["preflight_episodes"] == 1
    assert exo["post_edit_guard_triggers"] == 1


def test_serve_tinker_openai_blocks_paid_models_by_default() -> None:
    import serve_tinker_openai as sto

    # Free default model always allowed
    sto.validate_tinker_base_model_policy(sto.TINKER_FREE_MODEL, allow_paid_model=False)
    # Paid model blocked fail-closed unless explicitly opted in
    with pytest.raises(ValueError, match="allow-paid-model"):
        sto.validate_tinker_base_model_policy("Qwen/Qwen3.5-397B-A17B", allow_paid_model=False)
    sto.validate_tinker_base_model_policy("Qwen/Qwen3.5-397B-A17B", allow_paid_model=True)


def test_parse_architect_proposal_response_handles_xml_ts_regexes() -> None:
    raw = (
        "<RATIONALE>Fix regex escaping in preFlight.</RATIONALE>\n"
        '<FILE path="packages/sql-sqlite-analytics/preFlight.ts">\n'
        "export const RE = /\\s+'[^']*'/;\n"
        "</FILE>\n"
    )
    parsed = eca.parse_architect_proposal_response(raw)
    assert parsed["rationale"] == "Fix regex escaping in preFlight."
    assert len(parsed["edits"]) == 1
    assert parsed["edits"][0]["path"] == "packages/sql-sqlite-analytics/preFlight.ts"
    assert "/\\s+'[^']*'/" in parsed["edits"][0]["content"]


