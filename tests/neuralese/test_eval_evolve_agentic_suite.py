"""Tests for the unified multi-axis evolve & general agentic evaluation scorecard."""
from __future__ import annotations

import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "scripts" / "neuralese_data"))

from eval_evolve_agentic_suite import (  # noqa: E402
    compare_paired_runs,
    paired_sign_test_pvalue,
    summarize_evolve_report,
    wilson_interval,
)


def test_wilson_and_paired_sign_test() -> None:
    lo, hi = wilson_interval(20, 40)
    assert 0.34 < lo < 0.36
    assert 0.64 < hi < 0.66
    assert wilson_interval(0, 0) == (0.0, 0.0)
    assert paired_sign_test_pvalue(0, 0) == 1.0
    # 7 wins, 0 losses -> exact two-sided p = 2 / 128 = 0.015625
    assert abs(paired_sign_test_pvalue(7, 0) - (2.0 / 128.0)) < 1e-9


def test_summarize_and_compare_evolve_reports() -> None:
    diff_map = {"t1": "medium", "t2": "hard", "t3": "hard", "t4": "medium"}
    base_rep = {
        "taskResults": [
            {"taskId": "t1", "passed": True, "completionTokens": 1000, "modelCalls": 5},
            {"taskId": "t2", "passed": False, "timedOut": True, "completionTokens": 5000, "modelCalls": 20},
            {"taskId": "t3", "passed": False, "outcome": "repetition", "completionTokens": 3000, "modelCalls": 15},
            {"taskId": "t4", "passed": False, "outcome": "task_failure", "completionTokens": 1200, "modelCalls": 6},
        ]
    }
    cand_rep = {
        "taskResults": [
            {"taskId": "t1", "passed": True, "completionTokens": 900, "modelCalls": 4},
            {"taskId": "t2", "passed": True, "completionTokens": 2000, "modelCalls": 8},
            {"taskId": "t3", "passed": False, "outcome": "invalid_action", "completionTokens": 1500, "modelCalls": 7},
            {"taskId": "t4", "passed": True, "completionTokens": 1100, "modelCalls": 5},
        ]
    }
    base_sum = summarize_evolve_report(base_rep, diff_map)
    cand_sum = summarize_evolve_report(cand_rep, diff_map)
    assert base_sum["passed"] == 1 and base_sum["total"] == 4
    assert base_sum["failure_modes"] == {"timeout": 1, "repetition": 1, "task_failure": 1}
    assert cand_sum["passed"] == 3 and cand_sum["by_difficulty"]["medium"]["pass_rate"] == 1.0
    assert cand_sum["by_difficulty"]["hard"]["pass_rate"] == 0.5
    assert cand_sum["failure_modes"] == {"invalid_action": 1}
    paired = compare_paired_runs(cand_sum, base_sum)
    assert paired["delta_pp"] == 50.0
    assert paired["wins"] == ["t2", "t4"]
    assert paired["losses"] == []


def test_summarize_handles_evolve_final_and_initial_passed() -> None:
    rep = {
        "results": [
            {"taskId": "k1", "initialPassed": False, "finalPassed": True},
            {"taskId": "k2", "initialPassed": True, "finalPassed": True},
            {"taskId": "k3", "initialPassed": False, "finalPassed": False},
            {"taskId": "k4", "initialPassed": False, "finalPassed": True},
        ]
    }
    s = summarize_evolve_report(rep)
    assert s["initial_passed"] == 1
    assert s["passed"] == 3
    assert s["architect_repair_lift_pp"] == 50.0
