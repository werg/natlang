"""Unit tests for OOLONG-Pairs (32K) and SemBench Movies (10 queries) benchmark harnesses."""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime
import importlib.util
import json
from pathlib import Path
import re
import sys
from typing import Any

import pytest

REPO_ROOT = Path(__file__).resolve().parents[1]
_NEURALESE_ROOT = REPO_ROOT / "training" / "neuralese"
if str(_NEURALESE_ROOT) not in sys.path:
    sys.path.insert(0, str(_NEURALESE_ROOT))
from natlang_neuralese.common.paths import resolve as resolve_root

OOLONG_DIR = REPO_ROOT / "benchmarks" / "oolong-pairs"
SEMBENCH_DIR = REPO_ROOT / "benchmarks" / "sembench-movies"
EXTERNAL_OOLONG_DIR = resolve_root("data_hdd", "benchmarks", "oolong-pairs")
EXTERNAL_SEMBENCH_REPO = resolve_root("data_hdd", "benchmarks", "sembench", "repo")


def _load_module(module_name: str, file_path: Path):
    spec = importlib.util.spec_from_file_location(module_name, file_path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    sys.modules[module_name] = mod
    spec.loader.exec_module(mod)
    return mod


oolong_scorer = _load_module("oolong_pairs_scorer", OOLONG_DIR / "scorer.py")
oolong_author = _load_module("oolong_pairs_author", OOLONG_DIR / "author_with_codex.py")
sembench_eval = _load_module("sembench_movies_evaluator", SEMBENCH_DIR / "evaluator.py")
sembench_runner = _load_module("sembench_movies_runner", SEMBENCH_DIR / "run_movies.py")


# ---------------------------------------------------------------------------
# 1. OOLONG-Pairs pinned pair-F1 scorer edge cases
# ---------------------------------------------------------------------------


def test_oolong_scorer_reversed_pairs_and_strict_order():
    gold = ["(100, 200)", "(200, 300)"]
    pred_reversed = "(200, 100)\n(300, 200)\n"

    canonical = oolong_scorer.score_pairs(pred_reversed, gold, strict_order=False)
    assert canonical.precision == pytest.approx(1.0)
    assert canonical.recall == pytest.approx(1.0)
    assert canonical.f1 == pytest.approx(1.0)
    assert canonical.reversed_count == 2
    assert canonical.tp == 2
    assert canonical.fp == 0
    assert canonical.fn == 0

    strict = oolong_scorer.score_pairs(pred_reversed, gold, strict_order=True)
    assert strict.precision == pytest.approx(0.0)
    assert strict.recall == pytest.approx(0.0)
    assert strict.f1 == pytest.approx(0.0)
    assert strict.reversed_count == 2


def test_oolong_scorer_duplicates_and_self_pairs():
    gold = [(10, 20), (20, 30)]
    pred_text = """
    - (10, 20)
    - (20, 10)
    - (10, 20)
    - (10, 10)
    - (30, 30)
    - (20, 30)
    """
    sc = oolong_scorer.score_pairs(pred_text, gold)
    assert sc.precision == pytest.approx(1.0)
    assert sc.recall == pytest.approx(1.0)
    assert sc.f1 == pytest.approx(1.0)
    assert sc.pred_count == 2
    assert sc.raw_parsed_count == 6
    assert sc.duplicate_count == 2
    assert sc.reversed_count == 1
    assert sc.self_pair_count == 2


def test_oolong_scorer_empty_set_conventions():
    both_empty = oolong_scorer.score_pairs("", [])
    assert both_empty.precision == 1.0
    assert both_empty.recall == 1.0
    assert both_empty.f1 == 1.0

    pred_only = oolong_scorer.score_pairs("(1, 2)", [])
    assert pred_only.precision == 0.0
    assert pred_only.recall == 0.0
    assert pred_only.f1 == 0.0
    assert pred_only.fp == 1

    gold_only = oolong_scorer.score_pairs("", ["(1, 2)", "(1, 3)"])
    assert gold_only.precision == 0.0
    assert gold_only.recall == 0.0
    assert gold_only.f1 == 0.0
    assert gold_only.fn == 2


def test_oolong_scorer_suite_never_drops_missing_queries():
    gold_items = [
        {"id": "1", "answer": ["(1, 2)", "(2, 3)"]},
        {"id": "2", "answer": ["(4, 5)"]},
    ]
    report = oolong_scorer.score_suite({"1": "(1, 2)\n(2, 3)"}, gold_items)
    assert report["num_queries"] == 2
    assert report["completed_queries"] == 1
    assert report["missing_qids"] == ["2"]
    assert report["mean_f1"] == pytest.approx(0.5)
    assert report["per_query"]["2"]["missing"] is True
    assert report["per_query"]["2"]["f1"] == 0.0


def test_oolong_scorer_single_row_misclassification_blast_radius():
    # 6 users each with 1 'location' row -> C(6, 2) = 15 gold pairs.
    # Flipping 1 row of user 1001 to 'entity' removes all 5 pairs containing 1001 (recall drops 15 -> 10).
    records = [
        {"user": 1000 + i, "label": "location"}
        for i in range(1, 7)
    ]

    def enumerate_location_pairs(recs: list[dict[str, Any]]) -> set[tuple[int, int]]:
        qual = sorted({r["user"] for r in recs if r["label"] == "location"})
        return {(qual[i], qual[j]) for i in range(len(qual)) for j in range(i + 1, len(qual))}

    impact = oolong_scorer.simulate_single_row_misclassification(
        records, enumerate_location_pairs, row_index=0, wrong_label="entity"
    )
    assert impact["user_id"] == 1001
    assert impact["affected_pairs"] == 5
    assert impact["score"]["tp"] == 10
    assert impact["score"]["fn"] == 5
    assert impact["score"]["fp"] == 0
    assert impact["score"]["precision"] == pytest.approx(1.0)
    assert impact["score"]["recall"] == pytest.approx(10.0 / 15.0)
    assert impact["score"]["f1"] == pytest.approx(2 * (10 / 15) / (1 + 10 / 15))


def test_oolong_synthetic_dev_fixtures_are_exact_and_disjoint():
    ctx = (OOLONG_DIR / "dev_fixtures" / "context.txt").read_text(encoding="utf-8")
    qs = json.loads((OOLONG_DIR / "dev_fixtures" / "questions.json").read_text(encoding="utf-8"))
    assert len(qs) == 3

    expected_labels = [
        "location", "numeric value", "entity",
        "human being", "location", "abbreviation",
        "human being", "description and abstract concept", "abbreviation",
        "entity", "entity", "numeric value",
        "location", "human being",
        "abbreviation", "description and abstract concept", "numeric value",
        "entity", "entity", "location",
    ]
    rows = []
    for line in ctx.splitlines():
        m = oolong_scorer.RECORD_LINE_PATTERN.match(line)
        if m:
            rows.append(m.groupdict())
    assert len(rows) == 20

    by_user: dict[int, list[tuple[datetime, str]]] = defaultdict(list)
    for row, lbl in zip(rows, expected_labels):
        dt = datetime.strptime(row["date"], "%b %d, %Y")
        by_user[int(row["user"])].append((dt, lbl))

    # Dev Q1: numeric value or location
    q1_users = sorted(u for u, items in by_user.items() if any(l in ("numeric value", "location") for _, l in items))
    q1_pairs = {(q1_users[i], q1_users[j]) for i in range(len(q1_users)) for j in range(i + 1, len(q1_users))}
    assert oolong_scorer.score_pairs(q1_pairs, qs[0]["answer"]).f1 == pytest.approx(1.0)

    # Dev Q2: human being or location, and all human being after Apr 1, 2024 (vacuously true if 0 human being)
    cutoff = datetime(2024, 4, 1)
    q2_users = sorted(
        u for u, items in by_user.items()
        if any(l in ("human being", "location") for _, l in items)
        and all(d > cutoff for d, l in items if l == "human being")
    )
    q2_pairs = {(q2_users[i], q2_users[j]) for i in range(len(q2_users)) for j in range(i + 1, len(q2_users))}
    assert oolong_scorer.score_pairs(q2_pairs, qs[1]["answer"]).f1 == pytest.approx(1.0)

    # Dev Q3: one user >=2 entity, other ==1 abbreviation and >=1 description and abstract concept
    set_a = {u for u, items in by_user.items() if sum(1 for _, l in items if l == "entity") >= 2}
    set_b = {
        u for u, items in by_user.items()
        if sum(1 for _, l in items if l == "abbreviation") == 1
        and sum(1 for _, l in items if l == "description and abstract concept") >= 1
    }
    q3_pairs = {(min(a, b), max(a, b)) for a in set_a for b in set_b if a != b}
    assert oolong_scorer.score_pairs(q3_pairs, qs[2]["answer"]).f1 == pytest.approx(1.0)

    # Verify zero user-ID overlap with real 32K context if downloaded.
    real_ctx_path = EXTERNAL_OOLONG_DIR / "context_32768" / "context_window_text.txt"
    if real_ctx_path.exists():
        real_uids = {int(u) for u in re.findall(r"User:\s*(\d+)", real_ctx_path.read_text(encoding="utf-8"))}
        assert set(by_user.keys()).isdisjoint(real_uids)


# ---------------------------------------------------------------------------
# 2. Zero test-leakage check in Codex authoring workspace builder
# ---------------------------------------------------------------------------


def test_codex_authoring_workspace_zero_leakage_passes(tmp_path: Path):
    ws = oolong_author.build_authoring_workspace(tmp_path / "author_ws", REPO_ROOT)
    assert (ws / "TASK.md").is_file()
    assert (ws / "docs" / "natlang-authoring" / "SKILL.md").is_file()
    assert (ws / "docs" / "natlang-integration" / "SKILL.md").is_file()
    assert (ws / "dev_fixtures" / "context.txt").is_file()
    assert (ws / "dev_fixtures" / "questions.json").is_file()
    assert (ws / "dev_fixtures" / "check_dev.py").is_file()

    # Forbidden harness / scorer files must not be present.
    assert not (ws / "scorer.py").exists()
    assert not (ws / "DECOMPOSITION.md").exists()
    assert not (ws / "run_frozen.py").exists()

    report = oolong_author.verify_zero_leakage(
        ws,
        EXTERNAL_OOLONG_DIR if EXTERNAL_OOLONG_DIR.exists() else None,
    )
    assert report["ok"] is True
    assert report["files_scanned"] >= 5
    if EXTERNAL_OOLONG_DIR.exists():
        assert report["real_needles_checked"] >= 40


def test_codex_authoring_workspace_leakage_guard_catches_violations(tmp_path: Path):
    ws = oolong_author.build_authoring_workspace(tmp_path / "ws_bad_file", REPO_ROOT)
    (ws / "scorer.py").write_text("# leaked scorer", encoding="utf-8")
    with pytest.raises(AssertionError, match="Forbidden benchmark/test filename"):
        oolong_author.verify_zero_leakage(ws, None)

    ws2 = oolong_author.build_authoring_workspace(tmp_path / "ws_bad_symlink", REPO_ROOT)
    (ws2 / "escape_link").symlink_to(OOLONG_DIR / "scorer.py")
    with pytest.raises(AssertionError, match="External symlink"):
        oolong_author.verify_zero_leakage(ws2, None)

    # Simulate leaked real context line against a mock test_data_dir.
    fake_test_dir = tmp_path / "fake_test_data"
    (fake_test_dir / "context_32768").mkdir(parents=True)
    leaked_line = "Date: Jun 29, 2022 || User: 99991 || Instance: Secret real test question ?"
    (fake_test_dir / "context_32768" / "context_window_text.txt").write_text(leaked_line + "\n", encoding="utf-8")

    ws3 = oolong_author.build_authoring_workspace(tmp_path / "ws_bad_content", REPO_ROOT)
    (ws3 / "notes.txt").write_text(f"Copied: {leaked_line}\n", encoding="utf-8")
    with pytest.raises(AssertionError, match="Real 32K context line leaked"):
        oolong_author.verify_zero_leakage(ws3, fake_test_dir)


def test_codex_usage_parser_and_program_sha256(tmp_path: Path):
    jsonl = "\n".join([
        json.dumps({"type": "thread.started", "thread_id": "t1"}),
        json.dumps({"type": "turn.completed", "usage": {"input_tokens": 1200, "cached_input_tokens": 300, "output_tokens": 450}}),
        json.dumps({"type": "turn.completed", "usage": {"input_tokens": 800, "cached_input_tokens": 500, "output_tokens": 250}}),
    ])
    usage = oolong_author.parse_codex_usage(jsonl)
    assert usage["input_tokens"] == 2000
    assert usage["cached_input_tokens"] == 800
    assert usage["output_tokens"] == 700
    assert usage["total_tokens"] == 2700

    prog = tmp_path / "prog"
    prog.mkdir()
    (prog / "main.ts").write_text("export const x = 1;\n", encoding="utf-8")
    (prog / ".natlang").mkdir()
    (prog / ".natlang" / "scratch.json").write_text("{}", encoding="utf-8")
    h1 = oolong_author.compute_program_sha256(prog)
    # Changing ignored .natlang directory must not alter frozen source hash.
    (prog / ".natlang" / "scratch.json").write_text('{"changed": true}', encoding="utf-8")
    assert oolong_author.compute_program_sha256(prog) == h1
    # Changing real source file MUST alter frozen source hash.
    (prog / "main.ts").write_text("export const x = 2;\n", encoding="utf-8")
    assert oolong_author.compute_program_sha256(prog) != h1


# ---------------------------------------------------------------------------
# 3. SemBench Movies loader, column stripping, evaluator, and fixture wiring
# ---------------------------------------------------------------------------


def test_sembench_query_loader_and_hidden_column_stripping():
    queries = sembench_runner.load_query_texts(
        EXTERNAL_SEMBENCH_REPO if EXTERNAL_SEMBENCH_REPO.exists() else None
    )
    assert set(queries.keys()) == set(range(1, 11))
    assert "taken_3" in queries[2]
    assert "ant_man_and_the_wasp_quantumania" in queries[5]

    movies, reviews = sembench_eval.load_tables(SEMBENCH_DIR / "fixtures" / "tiny_movies")
    assert len(movies) == 4
    assert len(reviews) == 16

    vis_movies, vis_reviews = sembench_eval.strip_hidden_columns(movies, reviews)
    for m in vis_movies:
        assert "audienceScore" not in m
        assert "tomatoMeter" not in m
    for r in vis_reviews:
        assert "scoreSentiment" not in r
        assert "reviewState" not in r
        assert "originalScore" not in r
        assert "reviewText" in r


def test_sembench_movies_fixture_cold_vs_warm_and_factored_vs_pairwise(tmp_path: Path):
    fixture_dir = SEMBENCH_DIR / "fixtures" / "tiny_movies"
    all_qids = list(range(1, 11))

    cold = sembench_runner.run_suite(
        data_dir=fixture_dir,
        out_dir=tmp_path / "run_factored",
        backend="mock",
        cache_mode="cold",
        join_mode="factored",
        queries=all_qids,
    )
    warm = sembench_runner.run_suite(
        data_dir=fixture_dir,
        out_dir=tmp_path / "run_factored",
        backend="mock",
        cache_mode="warm",
        join_mode="factored",
        queries=all_qids,
    )

    assert cold["scale_factor"] == 16
    assert warm["scale_factor"] == 16

    # Check exact quality on the verified tiny wiring fixture across all 10 queries.
    for receipt in (cold, warm):
        pq = receipt["per_query"]
        assert pq["Q1"]["metrics"]["f1_score"] == pytest.approx(1.0)
        assert pq["Q2"]["metrics"]["f1_score"] == pytest.approx(1.0)
        assert pq["Q3"]["metrics"]["absolute_error"] == pytest.approx(0.0)
        assert pq["Q4"]["metrics"]["absolute_error"] == pytest.approx(0.0)
        assert pq["Q5"]["metrics"]["f1_score"] == pytest.approx(1.0)
        assert pq["Q6"]["metrics"]["f1_score"] == pytest.approx(1.0)
        assert pq["Q7"]["metrics"]["f1_score"] == pytest.approx(1.0)
        assert pq["Q8"]["metrics"]["absolute_error"] == pytest.approx(0.0)
        assert pq["Q9"]["metrics"]["spearman_correlation"] >= 0.85
        assert pq["Q10"]["metrics"]["spearman_correlation"] >= 0.85

    # Warm mode MUST show real cross-query reuse with strictly fewer model calls than cold mode.
    assert warm["totals"]["cache_hits"] > 0
    assert warm["totals"]["model_calls"] < cold["totals"]["model_calls"]
    assert warm["per_query"]["Q4"]["stats"]["modelCalls"] == 0
    assert warm["per_query"]["Q6"]["stats"]["modelCalls"] == 0
    assert warm["per_query"]["Q7"]["stats"]["modelCalls"] == 0
    # Q10 should reuse all 6 ant_man review scores computed in Q9.
    assert warm["per_query"]["Q10"]["stats"]["cacheHits"] == 6
    assert warm["per_query"]["Q10"]["stats"]["modelCalls"] == 10

    # Verify direct_pairwise mode matches factored quality on Q5-Q7 while making more calls.
    pairwise = sembench_runner.run_suite(
        data_dir=fixture_dir,
        out_dir=tmp_path / "run_pairwise",
        backend="mock",
        cache_mode="cold",
        join_mode="direct_pairwise",
        queries=[5, 6, 7],
    )
    assert pairwise["per_query"]["Q5"]["metrics"]["f1_score"] == pytest.approx(1.0)
    assert pairwise["per_query"]["Q6"]["metrics"]["f1_score"] == pytest.approx(1.0)
    assert pairwise["per_query"]["Q7"]["metrics"]["f1_score"] == pytest.approx(1.0)
    assert pairwise["per_query"]["Q7"]["stats"]["modelCalls"] > cold["per_query"]["Q7"]["stats"]["modelCalls"]


def test_sembench_evaluator_sf2000_ground_truth_matches_repo():
    sf2000_dir = EXTERNAL_SEMBENCH_REPO / "files" / "movie" / "data" / "sf_2000"
    if not sf2000_dir.exists():
        pytest.skip("SemBench sf_2000 dataset not present")
    movies, reviews = sembench_eval.load_tables(sf2000_dir)
    assert len(movies) == 116
    assert len(reviews) == 2000

    _, gt_q3 = sembench_eval.compute_ground_truth(3, movies, reviews)
    assert gt_q3 == [{"positive_review_cnt": 14}]

    _, gt_q4 = sembench_eval.compute_ground_truth(4, movies, reviews)
    assert gt_q4[0]["positivity_ratio"] == pytest.approx(14 / 120)

    _, gt_q8 = sembench_eval.compute_ground_truth(8, movies, reviews)
    assert gt_q8 == [
        {"scoreSentiment": "NEGATIVE", "count": 106},
        {"scoreSentiment": "POSITIVE", "count": 14},
    ]

    _, gt_q9 = sembench_eval.compute_ground_truth(9, movies, reviews)
    assert len(gt_q9) == 256

    _, gt_q10 = sembench_eval.compute_ground_truth(10, movies, reviews)
    assert len(gt_q10) == 116
