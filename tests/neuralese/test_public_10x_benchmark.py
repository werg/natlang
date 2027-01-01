"""Tests for Public 10x Externalization Benchmark Suite verifiers, exclusions, and scorecard."""
from __future__ import annotations

import json
import math
import sqlite3
import subprocess
import sys
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (str(REPO_ROOT / "scripts"), str(REPO_ROOT / "scripts" / "neuralese_data")):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import eval_public_10x_benchmark as eval10x  # noqa: E402
import ingest_evolve_tasks as evolve_ingest  # noqa: E402
import ingest_public_10x_benchmarks as ingest10x  # noqa: E402


# --------------------------------------------------------------------------- 1. BIRD EX Verifier


def _make_sample_bird_db(db_path: Path) -> None:
    conn = sqlite3.connect(str(db_path))
    conn.execute("CREATE TABLE scores (school TEXT, rate REAL, note TEXT)")
    conn.executemany(
        "INSERT INTO scores VALUES (?, ?, ?)",
        [
            ("Alpha", 0.3333333, None),
            ("Beta", 0.7500000, "ok"),
            ("Gamma", 0.5000000, "ok"),
        ],
    )
    conn.commit()
    conn.close()


def _run_bird_verifier(verify_py: Path, oracle_path: Path, sql_path: Path, db_path: Path) -> tuple[int, dict]:
    proc = subprocess.run(
        [sys.executable, str(verify_py), str(oracle_path), str(sql_path), str(db_path)],
        capture_output=True,
        text=True,
        check=False,
    )
    return proc.returncode, json.loads(proc.stdout.strip().splitlines()[-1])


def test_bird_ex_verifier_exact_column_order_float_tol_and_wrong(tmp_path: Path) -> None:
    verifiers = ingest10x.write_public_verifiers(tmp_path / "_oracle")
    verify_bird = verifiers["bird_ex"]
    db_path = tmp_path / "sample.sqlite"
    _make_sample_bird_db(db_path)

    # Unordered gold query (no ORDER BY)
    oracle_unordered = tmp_path / "oracle_unordered.json"
    oracle_unordered.write_text(
        json.dumps(
            {
                "gold_sql": "SELECT school, rate, note FROM scores",
                "ordered": False,
            }
        ),
        encoding="utf-8",
    )

    sql_file = tmp_path / "answer.sql"

    # 1. Exact pass (different row order allowed when no ORDER BY)
    sql_file.write_text("SELECT school, rate, note FROM scores ORDER BY school DESC;", encoding="utf-8")
    rc, rep = _run_bird_verifier(verify_bird, oracle_unordered, sql_file, db_path)
    assert rc == 0 and rep["passed"] is True

    # 2. Float tolerance within 1e-4 passes
    sql_file.write_text(
        "SELECT school, CASE WHEN school='Alpha' THEN 0.33335 ELSE rate END, note FROM scores;",
        encoding="utf-8",
    )
    rc, rep = _run_bird_verifier(verify_bird, oracle_unordered, sql_file, db_path)
    assert rc == 0 and rep["passed"] is True

    # 3. Float drift > 1e-4 fails
    sql_file.write_text(
        "SELECT school, CASE WHEN school='Alpha' THEN 0.34 ELSE rate END, note FROM scores;",
        encoding="utf-8",
    )
    rc, rep = _run_bird_verifier(verify_bird, oracle_unordered, sql_file, db_path)
    assert rc == 1 and rep["passed"] is False

    # 4. Consistent column-order permutation passes
    sql_file.write_text("SELECT rate, note, school FROM scores;", encoding="utf-8")
    rc, rep = _run_bird_verifier(verify_bird, oracle_unordered, sql_file, db_path)
    assert rc == 0 and rep["passed"] is True and "col_permuted" in rep["match_mode"]

    # 5. NULL vs string "NULL" fails
    sql_file.write_text("SELECT school, rate, COALESCE(note, 'NULL') FROM scores;", encoding="utf-8")
    rc, rep = _run_bird_verifier(verify_bird, oracle_unordered, sql_file, db_path)
    assert rc == 1 and rep["passed"] is False

    # 6. Ordered gold query enforces ORDER BY sensitivity
    oracle_ordered = tmp_path / "oracle_ordered.json"
    oracle_ordered.write_text(
        json.dumps(
            {
                "gold_sql": "SELECT school, rate FROM scores ORDER BY rate DESC",
                "ordered": True,
            }
        ),
        encoding="utf-8",
    )
    sql_file.write_text("SELECT school, rate FROM scores ORDER BY rate ASC;", encoding="utf-8")
    rc, rep = _run_bird_verifier(verify_bird, oracle_ordered, sql_file, db_path)
    assert rc == 1 and rep["passed"] is False

    sql_file.write_text("SELECT school, rate FROM scores ORDER BY rate DESC;", encoding="utf-8")
    rc, rep = _run_bird_verifier(verify_bird, oracle_ordered, sql_file, db_path)
    assert rc == 0 and rep["passed"] is True

    # 7. Non-SELECT statement is rejected
    sql_file.write_text("DROP TABLE scores;", encoding="utf-8")
    rc, rep = _run_bird_verifier(verify_bird, oracle_ordered, sql_file, db_path)
    assert rc == 1 and rep["passed"] is False


# --------------------------------------------------------------------------- 2. BigCodeBench-Hard Verifier


def test_bigcodebench_verifier_gold_passes_stub_and_buggy_fail(tmp_path: Path) -> None:
    verifiers = ingest10x.write_public_verifiers(tmp_path / "_oracle")
    verify_bcb = verifiers["bigcodebench"]

    oracle_file = tmp_path / "bcb_oracle.json"
    oracle_file.write_text(
        json.dumps(
            {
                "task_id": "BigCodeBench/9999",
                "entry_point": "task_func",
                "test": (
                    "import unittest\n"
                    "class TestCases(unittest.TestCase):\n"
                    "    def test_sum_squares(self):\n"
                    "        self.assertEqual(task_func([1, 2, 3]), 14)\n"
                    "    def test_empty(self):\n"
                    "        self.assertEqual(task_func([]), 0)\n"
                ),
            }
        ),
        encoding="utf-8",
    )

    sol_file = tmp_path / "solution.py"

    # Gold passes
    sol_file.write_text("def task_func(nums):\n    return sum(x * x for x in nums)\n", encoding="utf-8")
    proc = subprocess.run([sys.executable, str(verify_bcb), str(oracle_file), str(sol_file)], capture_output=True, text=True)
    rep = json.loads(proc.stdout.strip().splitlines()[-1])
    assert proc.returncode == 0 and rep["passed"] is True and rep["tests_run"] == 2

    # Stub fails
    sol_file.write_text("def task_func(nums):\n    raise NotImplementedError()\n", encoding="utf-8")
    proc = subprocess.run([sys.executable, str(verify_bcb), str(oracle_file), str(sol_file)], capture_output=True, text=True)
    rep = json.loads(proc.stdout.strip().splitlines()[-1])
    assert proc.returncode == 1 and rep["passed"] is False

    # Buggy fails
    sol_file.write_text("def task_func(nums):\n    return sum(nums)\n", encoding="utf-8")
    proc = subprocess.run([sys.executable, str(verify_bcb), str(oracle_file), str(sol_file)], capture_output=True, text=True)
    rep = json.loads(proc.stdout.strip().splitlines()[-1])
    assert proc.returncode == 1 and rep["passed"] is False and rep["failures"] >= 1


# --------------------------------------------------------------------------- 3. OOLONG-Synth Verifier


def _run_oolong(verify_py: Path, tmp_path: Path, answer: str, atype: str, pred: str) -> tuple[int, dict]:
    of = tmp_path / "oolong_oracle.json"
    af = tmp_path / "answer.txt"
    of.write_text(json.dumps({"answer": answer, "answer_type": atype}), encoding="utf-8")
    af.write_text(pred, encoding="utf-8")
    proc = subprocess.run([sys.executable, str(verify_py), str(of), str(af)], capture_output=True, text=True)
    return proc.returncode, json.loads(proc.stdout.strip().splitlines()[-1])


def test_oolong_verifier_all_answer_types(tmp_path: Path) -> None:
    verifiers = ingest10x.write_public_verifiers(tmp_path / "_oracle")
    verify_oolong = verifiers["oolong"]

    # LABEL with prefix & case normalization
    rc, rep = _run_oolong(verify_oolong, tmp_path, "['incorrect']", "ANSWER_TYPE.LABEL", "Label: Incorrect.\n")
    assert rc == 0 and rep["passed"] is True
    rc, rep = _run_oolong(verify_oolong, tmp_path, "['incorrect']", "ANSWER_TYPE.LABEL", "Label: correct\n")
    assert rc == 1 and rep["passed"] is False

    # NUMERIC with comma / wrapper
    rc, rep = _run_oolong(verify_oolong, tmp_path, "[1245]", "ANSWER_TYPE.NUMERIC", "Final Answer: 1,245")
    assert rc == 0 and rep["passed"] is True
    rc, rep = _run_oolong(verify_oolong, tmp_path, "[1245]", "ANSWER_TYPE.NUMERIC", "1244")
    assert rc == 1 and rep["passed"] is False

    # DATE repr `[datetime.date(2023, 5, 7)]` accepts ISO, US, and prose month forms
    for good_date in ("2023-05-07", "05/07/2023", "Date: May 7, 2023", "7 May 2023"):
        rc, rep = _run_oolong(verify_oolong, tmp_path, "[datetime.date(2023, 5, 7)]", "ANSWER_TYPE.DATE", good_date)
        assert rc == 0 and rep["passed"] is True, f"failed on {good_date}: {rep}"
    rc, rep = _run_oolong(verify_oolong, tmp_path, "[datetime.date(2023, 5, 7)]", "ANSWER_TYPE.DATE", "2023-05-08")
    assert rc == 1 and rep["passed"] is False

    # USER with prefix or @
    rc, rep = _run_oolong(verify_oolong, tmp_path, "['user_4821']", "ANSWER_TYPE.USER", "User: @USER_4821")
    assert rc == 0 and rep["passed"] is True
    rc, rep = _run_oolong(verify_oolong, tmp_path, "['user_4821']", "ANSWER_TYPE.USER", "user_9999")
    assert rc == 1 and rep["passed"] is False


# --------------------------------------------------------------------------- 4. Exclusions Auto-Merge


def test_load_held_exclusions_merges_public_10x_exclusions(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    fake_repo = tmp_path / "repo"
    (fake_repo / "training").mkdir(parents=True)
    res_excl = fake_repo / "training" / "source-split-reservations.json"
    res_excl.write_text(
        json.dumps(
            {
                "schema": "natlang.source-split-reservations/1",
                "records": [{"id": "res_hash_1", "split": "test", "source_ids": ["jeff/test/sample-1"]}],
            }
        ),
        encoding="utf-8",
    )
    pub_excl = fake_repo / "training" / "public-10x-benchmark-exclusions.json"
    pub_excl.write_text(
        json.dumps(
            {
                "schema": "natlang.public-10x-benchmark-exclusions/v1",
                "excludedIds": ["tb21_cancel-async-tasks", "BigCodeBench/13"],
                "benchmarks": {
                    "terminal_bench_2_1": {"slugs": ["constraints-scheduling"]},
                    "bird_sql_dev": {"db_ids": ["california_schools"], "question_ids": ["bird_dev_q0"]},
                },
            }
        ),
        encoding="utf-8",
    )

    monkeypatch.setattr(evolve_ingest, "REPO_ROOT", fake_repo)
    # Pass an explicit empty manifest list? No: ensure discovery doesn't fail on temp repo.
    ids, sources = evolve_ingest.load_held_exclusions(manifest_paths=[])
    assert str(pub_excl) in sources
    for expected_id in ("tb21_cancel-async-tasks", "BigCodeBench/13", "constraints-scheduling", "california_schools", "bird_dev_q0"):
        assert expected_id in ids


# --------------------------------------------------------------------------- 5. Scorecard McNemar + Gap-Closed


def _write_arm_suite(arm_dir: Path, suite: str, results: list[dict]) -> None:
    sdir = arm_dir / suite
    sdir.mkdir(parents=True, exist_ok=True)
    (sdir / "run_report.json").write_text(
        json.dumps({"total": len(results), "passed": sum(1 for r in results if r["finalPassed"]), "results": results}),
        encoding="utf-8",
    )


def test_scorecard_mcnemar_gap_closed_and_aggregates(tmp_path: Path) -> None:
    cold_dir = tmp_path / "cold_base"
    living_dir = tmp_path / "living_codebase"
    full_dir = tmp_path / "full_externalized"
    ref_dir = tmp_path / "ref_10x"

    # Coding suite: bigcodebench_hard (10 tasks)
    # cold: 2/10 (20%), living: 5/10 (50%), full: 8/10 (80%), ref: 8/10 (80%)
    # full vs cold: 6 wins, 0 losses => exact two-sided McNemar p = 2 * (1/2^6) = 2/64 = 0.03125
    # gap_closed = (0.8 - 0.2) / (0.8 - 0.2) * 100 = 100.0%, matched_or_beat_10x = True
    def make_rows(prefix: str, pass_idxs: set[int], n: int = 10, timeout_idx: int | None = None) -> list[dict]:
        rows = []
        for i in range(n):
            ok = i in pass_idxs
            row = {"taskId": f"{prefix}_{i}", "finalPassed": ok}
            if not ok and timeout_idx == i:
                row["timedOut"] = True
            rows.append(row)
        return rows

    _write_arm_suite(cold_dir, "bigcodebench_hard", make_rows("bcb", {0, 1}, timeout_idx=9))
    _write_arm_suite(living_dir, "bigcodebench_hard", make_rows("bcb", {0, 1, 2, 3, 4}))
    _write_arm_suite(full_dir, "bigcodebench_hard", make_rows("bcb", {0, 1, 2, 3, 4, 5, 6, 7}))
    _write_arm_suite(ref_dir, "bigcodebench_hard", make_rows("bcb", {0, 1, 2, 3, 4, 5, 6, 8}))

    # Knowledge Work suite: bird_sql_dev (10 tasks)
    # cold: 2/10 (20%), living: 4/10 (40%), full: 6/10 (60%), ref: 10/10 (100%)
    # gap_closed = (0.6 - 0.2) / (1.0 - 0.2) * 100 = 50.0%, matched_or_beat_10x = False
    _write_arm_suite(cold_dir, "bird_sql_dev", make_rows("bird", {0, 1}))
    _write_arm_suite(living_dir, "bird_sql_dev", make_rows("bird", {0, 1, 2, 3}))
    _write_arm_suite(full_dir, "bird_sql_dev", make_rows("bird", {0, 1, 2, 3, 4, 5}))
    _write_arm_suite(ref_dir, "bird_sql_dev", make_rows("bird", set(range(10))))

    out_dir = tmp_path / "scorecard_out"
    rc = eval10x.main(
        [
            "scorecard",
            "--cold-base",
            str(cold_dir),
            "--living-codebase",
            str(living_dir),
            "--full-externalized",
            str(full_dir),
            "--ref-10x",
            str(ref_dir),
            "--out-dir",
            str(out_dir),
        ]
    )
    assert rc == 0
    assert (out_dir / "scorecard.json").is_file()
    assert (out_dir / "scorecard.md").is_file()

    sc = json.loads((out_dir / "scorecard.json").read_text(encoding="utf-8"))
    bcb = sc["benchmarks"]["bigcodebench_hard"]
    assert bcb["arms"]["cold_base"]["passed"] == 2
    assert bcb["arms"]["cold_base"]["timeouts"] == 1
    assert bcb["arms"]["full_externalized"]["passed"] == 8
    assert bcb["comparisons"]["full_vs_cold"]["wins"] == 6
    assert bcb["comparisons"]["full_vs_cold"]["losses"] == 0
    expected_p = min(1.0, 2.0 * math.comb(6, 0) / (2.0**6))
    assert math.isclose(bcb["comparisons"]["full_vs_cold"]["mcnemar_p"], expected_p, abs_tol=1e-6)
    # full vs ref on bcb: full has 7, ref has 8 -> 1 win, 1 loss => p = 1.0
    assert bcb["comparisons"]["full_vs_ref_10x"]["wins"] == 1
    assert bcb["comparisons"]["full_vs_ref_10x"]["losses"] == 1
    assert math.isclose(bcb["comparisons"]["full_vs_ref_10x"]["mcnemar_p"], 1.0, abs_tol=1e-6)
    assert bcb["comparisons"]["gap_closed_pct"] == 100.0
    assert bcb["comparisons"]["matched_or_beat_10x"] is True

    bird = sc["benchmarks"]["bird_sql_dev"]
    assert bird["comparisons"]["gap_closed_pct"] == 50.0
    assert bird["comparisons"]["matched_or_beat_10x"] is False

    # Overall aggregate: cold 4/20 (20%), full 14/20 (70%), ref 18/20 (90%) -> gap closed = 50/70 = 71.43%
    overall = sc["aggregates"]["overall"]
    assert overall["arms"]["cold_base"]["passed"] == 4
    assert overall["arms"]["full_externalized"]["passed"] == 14
    assert overall["arms"]["ref_10x"]["passed"] == 18
    assert math.isclose(overall["comparisons"]["gap_closed_pct"], round(50.0 / 70.0 * 100.0, 2), abs_tol=1e-2)
    assert overall["comparisons"]["matched_or_beat_10x"] is False

    md_text = (out_dir / "scorecard.md").read_text(encoding="utf-8")
    assert "bigcodebench_hard" in md_text
    assert "bird_sql_dev" in md_text
    assert "100.0%" in md_text
    assert "50.0%" in md_text


def test_merge_public_10x_exclusions_preserves_other_suites_and_fails_closed(tmp_path: Path) -> None:
    excl_path = tmp_path / "public-10x-benchmark-exclusions.json"
    # 1. Initial write with two suites
    payload1 = ingest10x.merge_public_10x_exclusions(
        excl_path,
        {
            "bird_sql_dev": {"db_ids": ["california_schools"], "excluded_ids": ["bird-dev:california_schools"]},
            "bigcodebench_hard": {"excluded_ids": ["BigCodeBench/100", "BigCodeBench/101"]},
        },
        seed=1,
    )
    assert set(payload1["benchmarks"].keys()) == {"bird_sql_dev", "bigcodebench_hard"}
    assert "BigCodeBench/100" in payload1["excludedIds"]

    # 2. Single-suite update MUST merge without wiping bigcodebench_hard!
    payload2 = ingest10x.merge_public_10x_exclusions(
        excl_path,
        {
            "bird_sql_dev": {"db_ids": ["california_schools", "financial"], "excluded_ids": ["bird-dev:financial"]},
        },
        seed=2,
    )
    assert set(payload2["benchmarks"].keys()) == {"bird_sql_dev", "bigcodebench_hard"}
    assert "BigCodeBench/100" in payload2["excludedIds"]
    assert "BigCodeBench/101" in payload2["excludedIds"]
    assert "bird-dev:financial" in payload2["excludedIds"]
    assert "financial" in payload2["excludedIds"]

    # 3. Corrupt existing exclusions file MUST fail closed (refuse to overwrite)
    corrupt_path = tmp_path / "corrupt_exclusions.json"
    corrupt_path.write_text("{broken json", encoding="utf-8")
    with pytest.raises(ValueError, match="Corrupt existing exclusions file"):
        ingest10x.merge_public_10x_exclusions(
            corrupt_path,
            {"bird_sql_dev": {"excluded_ids": ["x"]}},
            seed=3,
        )


def test_fast_pulse_selection_and_diagnosis_autopsy(tmp_path: Path) -> None:
    tasks = [
        {"id": f"t_{i}", "taskFamily": "fam_a" if i % 2 == 0 else "fam_b"}
        for i in range(20)
    ]
    p1 = eval10x.select_fast_pulse_tasks(tasks, per_suite=6)
    p2 = eval10x.select_fast_pulse_tasks(list(reversed(tasks)), per_suite=6)
    assert [t["id"] for t in p1] == [t["id"] for t in p2]
    assert len(p1) == 6
    assert {t["taskFamily"] for t in p1} == {"fam_a", "fam_b"}

    assert eval10x.classify_failure_mode({"finalPassed": True}) == "passed"
    assert eval10x.classify_failure_mode({"finalPassed": False, "costs": {"initialTokens": 0, "initialTurns": 1}}) == "zero_token_abort"
    assert eval10x.classify_failure_mode({"finalPassed": False, "costs": {"initialTokens": 1000, "initialTurns": 4}, "verifierSummary": "aborted due to timeout"}) == "timeout"
    assert eval10x.classify_failure_mode({"finalPassed": False, "costs": {"initialTokens": 50000, "initialTurns": 10}, "verifierSummary": "Independent Docker verifier failed (exit 1).", "failureMode": "TimeoutError: The operation was aborted due to timeout"}) == "timeout"
    assert eval10x.classify_failure_mode({"finalPassed": False, "costs": {"initialTokens": 500000, "initialTurns": 35}, "verifierSummary": "exit 1"}) == "verifier_wrong_answer"
    assert eval10x.classify_failure_mode({"finalPassed": False, "costs": {"initialTokens": 5000, "initialTurns": 3}, "verifierSummary": "context window exceeded"}) == "true_context_loss"
    assert eval10x.classify_failure_mode({"finalPassed": False, "costs": {"initialTokens": 5000, "initialTurns": 3}, "verifierSummary": "Independent verifier failed (exit 1)"}) == "verifier_wrong_answer"
    assert eval10x.classify_failure_mode({"finalPassed": False, "costs": {"initialTokens": 5000, "initialTurns": 3}, "verifierSummary": "Independent Docker verifier failed (exit 1)."}) == "verifier_wrong_answer"
    assert eval10x.classify_failure_mode({"finalPassed": False, "costs": {"initialTokens": 5000, "initialTurns": 3}, "verifierSummary": "cannot connect to the docker daemon"}) == "infra_or_missing_tool"

    base_dir = tmp_path / "base_arm"
    curr_dir = tmp_path / "curr_arm"
    (base_dir / "bigcodebench_hard").mkdir(parents=True)
    (curr_dir / "bigcodebench_hard").mkdir(parents=True)
    (base_dir / "bigcodebench_hard" / "run_report.json").write_text(
        json.dumps(
            {
                "results": [
                    {"taskId": "a", "finalPassed": False, "costs": {"initialTokens": 0, "initialTurns": 1}},
                    {"taskId": "b", "finalPassed": True, "costs": {"initialTokens": 2000, "initialTurns": 2}},
                ]
            }
        ),
        encoding="utf-8",
    )
    (curr_dir / "bigcodebench_hard" / "run_report.json").write_text(
        json.dumps(
            {
                "results": [
                    {"taskId": "a", "finalPassed": True, "costs": {"initialTokens": 3000, "initialTurns": 3}},
                    {"taskId": "b", "finalPassed": True, "costs": {"initialTokens": 1800, "initialTurns": 2}},
                ]
            }
        ),
        encoding="utf-8",
    )
    diag = eval10x.diagnose_arm([curr_dir], compare_to_dirs=[base_dir], label="test_curr")
    assert diag["aggregates"]["overall"]["passed"] == 2
    assert diag["comparison"]["net_delta"] == 1
    assert diag["comparison"]["wins"] == ["bigcodebench_hard::a"]
    assert diag["comparison"]["regressions"] == []
    md = eval10x.render_diagnosis_markdown(diag)
    assert "Paired Hill-Climbing Diff vs Baseline" in md


def test_run_arm_skip_existing_reuses_completed_suite_report(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    suite_dir = tmp_path / "suites"
    (suite_dir / "bigcodebench_hard").mkdir(parents=True)
    tasks = [{"id": "t1", "domain": "software-engineering"}, {"id": "t2", "domain": "software-engineering"}]
    (suite_dir / "bigcodebench_hard" / "tasks.json").write_text(json.dumps(tasks), encoding="utf-8")

    out_dir = tmp_path / "arm_out"
    (out_dir / "bigcodebench_hard").mkdir(parents=True)
    (out_dir / "bigcodebench_hard" / "run_report.json").write_text(
        json.dumps(
            {
                "passed": 1,
                "total": 2,
                "results": [
                    {"taskId": "t1", "finalPassed": True, "costs": {"initialTokens": 1000, "initialTurns": 1}},
                    {"taskId": "t2", "finalPassed": False, "costs": {"initialTokens": 1200, "initialTurns": 2}},
                ],
            }
        ),
        encoding="utf-8",
    )

    called = []
    monkeypatch.setattr(eval10x, "find_dev_node_bin", lambda: "node")
    monkeypatch.setattr(eval10x.subprocess, "run", lambda *a, **k: called.append(a))

    rc = eval10x.main(
        [
            "run-arm",
            "--arm",
            "resume_test",
            "--suite-dir",
            str(suite_dir),
            "--suites",
            "bigcodebench_hard",
            "--server",
            "http://127.0.0.1:9999/v1",
            "--model",
            "test-model",
            "--out-dir",
            str(out_dir),
            "--skip-existing",
        ]
    )
    assert rc == 0
    assert [c for c in called if not (c and isinstance(c[0], list) and c[0][:1] == ["git"])] == []
    summary = json.loads((out_dir / "arm_summary.json").read_text(encoding="utf-8"))
    assert summary["suites"]["bigcodebench_hard"]["skipped_existing"] is True
    assert summary["suites"]["bigcodebench_hard"]["passed"] == 1
