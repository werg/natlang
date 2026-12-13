"""Unit and end-to-end tests for benchmarks/entity-matching/.

Covers:
1. Exact F1 / precision / recall / calibration (ECE, Confidence ECE, Brier, AUROC) and
   escalation-curve scoring on worked fixtures (duplicates, swapped pairs, empty predictions,
   perfect calibration, inverted calibration, constant/tied probabilities, TS vs Python parity).
2. Exact pair-level and full-table blocking recall & reduction ratio on Abt-Buy and WDC-hard.
3. Zero train/test leakage invariant (ID match, swapped-ID match, ID-aliased content match,
   and verification across cached official datasets).
4. End-to-end scripted-model NatLang runs of frozen vs. adapting mode, WDC-hard blocking + oracle,
   and cross-domain transfer (Abt-Buy -> Amazon-Google), verifying receipt provenance and
   independent re-scoring parity.
"""
from __future__ import annotations

import csv
import gzip
import importlib.util
import json
import math
import pathlib
import subprocess
import sys
from typing import Any

import pytest

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
_NEURALESE_ROOT = REPO_ROOT / "training" / "neuralese"
if str(_NEURALESE_ROOT) not in sys.path:
    sys.path.insert(0, str(_NEURALESE_ROOT))
from natlang_neuralese.common.paths import resolve as resolve_root

BENCH_DIR = REPO_ROOT / "benchmarks" / "entity-matching"
RUNNER_MJS = BENCH_DIR / "run_benchmark.mjs"
DATA_DIR = resolve_root("data_hdd", "benchmarks", "entity-matching")


def _load_scorer_module():
    spec = importlib.util.spec_from_file_location("em_scorer", BENCH_DIR / "scorer.py")
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    sys.modules["em_scorer"] = mod
    spec.loader.exec_module(mod)
    return mod


scorer = _load_scorer_module()


def _pred(
    left_id: str,
    right_id: str,
    label: int,
    predicted: bool,
    p_true: float,
    blocked: bool = False,
) -> dict[str, Any]:
    return {
        "pairId": f"{left_id}#{right_id}",
        "leftId": left_id,
        "rightId": right_id,
        "label": label,
        "predicted": predicted,
        "pTrue": p_true,
        "confidence": 1.0 if blocked else max(p_true, 1.0 - p_true),
        "blocked": blocked,
        "scored": not blocked,
    }


def _run_benchmark_cli(args: list[str], cwd: pathlib.Path = REPO_ROOT) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["node", str(RUNNER_MJS), *args],
        cwd=str(cwd),
        capture_output=True,
        text=True,
        check=False,
    )


# --- 1. Exact Classification, Calibration & Escalation Scorer Fixtures ----------------------------------------------


def test_classification_worked_fixture_exact_metrics() -> None:
    # Worked fixture: TP=3, FP=1, FN=2, TN=4 -> total=10
    preds = [
        _pred("a1", "b1", 1, True, 0.90),   # TP
        _pred("a2", "b2", 1, True, 0.80),   # TP
        _pred("a3", "b3", 1, True, 0.70),   # TP
        _pred("a4", "b4", 0, True, 0.60),   # FP
        _pred("a5", "b5", 1, False, 0.40),  # FN
        _pred("a6", "b6", 1, False, 0.30),  # FN
        _pred("a7", "b7", 0, False, 0.20),  # TN
        _pred("a8", "b8", 0, False, 0.15),  # TN
        _pred("a9", "b9", 0, False, 0.10),  # TN
        _pred("a10", "b10", 0, False, 0.05),  # TN
    ]
    m = scorer.score_classification(preds)
    assert (m["tp"], m["fp"], m["fn"], m["tn"]) == (3, 1, 2, 4)
    assert m["total"] == 10
    assert m["duplicatesDropped"] == 0
    assert math.isclose(m["precision"], 3 / 4, abs_tol=1e-12)
    assert math.isclose(m["recall"], 3 / 5, abs_tol=1e-12)
    assert math.isclose(m["f1"], (2 * 0.75 * 0.60) / (0.75 + 0.60), abs_tol=1e-12)
    assert math.isclose(m["accuracy"], 7 / 10, abs_tol=1e-12)


def test_classification_duplicates_and_swapped_pairs() -> None:
    preds = [
        _pred("1", "2", 1, False, 0.2),  # overwritten by duplicate below
        _pred("1", "2", 1, True, 0.9),   # duplicate ordered key -> keeps last
        _pred("2", "1", 1, True, 0.85),  # swapped pair
        _pred("3", "4", 0, False, 0.1),
    ]
    ordered = scorer.score_classification(preds, unordered_pairs=False)
    assert ordered["duplicatesDropped"] == 1
    assert ordered["total"] == 3
    assert ordered["tp"] == 2
    assert ordered["tn"] == 1

    unordered = scorer.score_classification(preds, unordered_pairs=True)
    assert unordered["duplicatesDropped"] == 2
    assert unordered["total"] == 2
    assert unordered["tp"] == 1
    assert unordered["tn"] == 1

    # Also test set-based pair scorer on swapped + duplicated pairs.
    gold_pos = [("1", "2"), ("5", "6")]
    pred_pos = [("2", "1"), ("2", "1"), ("5", "6")]
    res_ordered = scorer.score_pair_sets(gold_pos, pred_pos, unordered=False)
    assert res_ordered["duplicatesDropped"] == 1
    assert (res_ordered["tp"], res_ordered["fp"], res_ordered["fn"]) == (1, 1, 1)

    res_unordered = scorer.score_pair_sets(gold_pos, pred_pos, unordered=True)
    assert res_unordered["duplicatesDropped"] == 1
    assert (res_unordered["tp"], res_unordered["fp"], res_unordered["fn"]) == (2, 0, 0)
    assert math.isclose(res_unordered["f1"], 1.0, abs_tol=1e-12)


def test_classification_empty_predictions_conventions() -> None:
    # Gold has positives, predictions predict all False -> P=R=F1=0.
    all_false = [
        _pred("1", "a", 1, False, 0.1),
        _pred("2", "b", 0, False, 0.1),
    ]
    m1 = scorer.score_classification(all_false)
    assert (m1["precision"], m1["recall"], m1["f1"]) == (0.0, 0.0, 0.0)

    # Empty prediction list / zero gold positives -> P=R=F1=1.
    m_empty = scorer.score_classification([])
    assert (m_empty["precision"], m_empty["recall"], m_empty["f1"]) == (1.0, 1.0, 1.0)
    assert scorer.score_pair_sets([], [])["f1"] == 1.0

    # Gold has positives, predicted positive set is empty -> P=R=F1=0.
    assert scorer.score_pair_sets([("1", "a")], [])["f1"] == 0.0
    # Gold empty, predicted positive set non-empty -> P=R=F1=0.
    assert scorer.score_pair_sets([], [("1", "a")])["f1"] == 0.0


def test_calibration_perfect_inverted_and_tied_fixtures() -> None:
    perfect = [
        _pred("1", "1", 1, True, 1.0),
        _pred("2", "2", 1, True, 1.0),
        _pred("3", "3", 0, False, 0.0),
        _pred("4", "4", 0, False, 0.0),
    ]
    c_perf = scorer.score_calibration(perfect)
    assert math.isclose(c_perf["ece"], 0.0, abs_tol=1e-12)
    assert math.isclose(c_perf["confidenceEce"], 0.0, abs_tol=1e-12)
    assert math.isclose(c_perf["brier"], 0.0, abs_tol=1e-12)
    assert math.isclose(c_perf["auroc"], 1.0, abs_tol=1e-12)

    inverted = [
        _pred("1", "1", 1, False, 0.0),
        _pred("2", "2", 1, False, 0.0),
        _pred("3", "3", 0, True, 1.0),
        _pred("4", "4", 0, True, 1.0),
    ]
    c_inv = scorer.score_calibration(inverted)
    assert math.isclose(c_inv["ece"], 1.0, abs_tol=1e-12)
    assert math.isclose(c_inv["confidenceEce"], 1.0, abs_tol=1e-12)
    assert math.isclose(c_inv["brier"], 1.0, abs_tol=1e-12)
    assert math.isclose(c_inv["auroc"], 0.0, abs_tol=1e-12)

    # Constant 0.5 probability on 50/50 balanced labels -> AUROC=0.5, Brier=0.25, ECE=0.0.
    tied = [
        _pred("1", "1", 1, True, 0.5),
        _pred("2", "2", 0, True, 0.5),
    ]
    c_tied = scorer.score_calibration(tied)
    assert math.isclose(c_tied["auroc"], 0.5, abs_tol=1e-12)
    assert math.isclose(c_tied["brier"], 0.25, abs_tol=1e-12)
    assert math.isclose(c_tied["ece"], 0.0, abs_tol=1e-12)

    # Single-class AUROC must return None rather than NaN/exception.
    single_class = [_pred("1", "1", 0, False, 0.1), _pred("2", "2", 0, False, 0.2)]
    assert scorer.score_calibration(single_class)["auroc"] is None


def test_escalation_curve_monotonicity_and_oracle_hybrid_gain() -> None:
    preds = [
        _pred("1", "a", 1, True, 0.96),   # confident TP
        _pred("2", "b", 0, False, 0.04),  # confident TN
        _pred("3", "c", 1, False, 0.45),  # uncertain FN (conf=0.55)
        _pred("4", "d", 0, True, 0.58),   # uncertain FP (conf=0.58)
        _pred("5", "e", 0, False, 0.0, blocked=True),  # blocked TN (conf=1.0)
    ]
    curve = scorer.compute_escalation_curve(preds, thresholds=[0.50, 0.60, 0.80, 0.95])
    coverages = [pt["coverage"] for pt in curve]
    assert coverages == sorted(coverages, reverse=True)
    # At tau=0.50: all 5 handled locally -> TP=1, FP=1, FN=1, TN=2 -> F1=0.5.
    assert math.isclose(curve[0]["coverage"], 1.0, abs_tol=1e-12)
    assert math.isclose(curve[0]["localF1"], 0.5, abs_tol=1e-12)
    # At tau=0.60: the 2 uncertain errors (conf 0.55 and 0.58) are escalated -> local F1=1.0, oracle hybrid F1=1.0!
    assert curve[1]["escalated"] == 2
    assert math.isclose(curve[1]["localF1"], 1.0, abs_tol=1e-12)
    assert math.isclose(curve[1]["oracleHybridF1"], 1.0, abs_tol=1e-12)


# --- 2. Exact Blocking Recall on Abt-Buy & WDC-hard -----------------------------------------------------------------


def test_exact_blocking_recall_abt_buy_and_wdc_hard() -> None:
    ab_dir = DATA_DIR / "abt-buy" / "exp_data"
    assert ab_dir.exists(), f"Expected cached Abt-Buy dataset at {ab_dir}"

    with (ab_dir / "tableA.csv").open(encoding="utf-8", errors="replace", newline="") as fa:
        table_a = {r["id"]: r for r in csv.DictReader(fa)}
    with (ab_dir / "tableB.csv").open(encoding="utf-8", errors="replace", newline="") as fb:
        table_b = {r["id"]: r for r in csv.DictReader(fb)}

    # Table-level inverted-index blocking across full Cartesian product (1,081 x 1,092 = 1.18M pairs).
    table_res = scorer.block_tables(table_a, table_b, max_df_fraction=0.05, top_k=40)
    assert table_res["cartesianPairs"] == len(table_a) * len(table_b)
    assert table_res["reductionRatio"] >= 0.95, f"Expected >=95% Cartesian reduction, got {table_res['reductionRatio']}"

    for split_name in ("valid", "test"):
        with (ab_dir / f"{split_name}.csv").open(encoding="utf-8", errors="replace", newline="") as fs:
            rows = list(csv.DictReader(fs))
        pos_rows = [r for r in rows if r["label"] == "1"]
        pair_hits = sum(
            1 for r in pos_rows
            if scorer.product_pair_block(table_a[r["ltable_id"]], table_b[r["rtable_id"]])
        )
        table_hits = sum(
            1 for r in pos_rows
            if (r["ltable_id"], r["rtable_id"]) in table_res["candidates"]
        )
        pair_recall = pair_hits / len(pos_rows)
        table_recall = table_hits / len(pos_rows)
        assert pair_recall >= 0.99, f"Abt-Buy {split_name} pair blocking recall too low: {pair_recall:.4f}"
        assert table_recall >= 0.95, f"Abt-Buy {split_name} table blocking recall too low: {table_recall:.4f}"

    # WDC-hard valid_small: high positive recall while pruning >40% of negatives with zero LLM calls.
    wdc_valid = DATA_DIR / "wdc-hard" / "wdcproducts80cc20rnd000un_valid_small.json.gz"
    assert wdc_valid.exists(), f"Expected cached WDC-hard valid split at {wdc_valid}"
    with gzip.open(wdc_valid, "rt", encoding="utf-8") as f:
        wdc_rows = [json.loads(line) for line in f if line.strip()]
    pos = [r for r in wdc_rows if int(r["label"]) == 1]
    neg = [r for r in wdc_rows if int(r["label"]) == 0]

    def _wdc_pair_pass(r: dict[str, Any]) -> bool:
        left = {"name": r.get("title_left", ""), "brand": r.get("brand_left", ""), "description": r.get("description_left", "")}
        right = {"name": r.get("title_right", ""), "brand": r.get("brand_right", ""), "description": r.get("description_right", "")}
        return scorer.product_pair_block(left, right)

    pos_recall = sum(1 for r in pos if _wdc_pair_pass(r)) / len(pos)
    neg_pruned = sum(1 for r in neg if not _wdc_pair_pass(r)) / len(neg)
    assert pos_recall >= 0.99, f"WDC-hard positive blocking recall too low: {pos_recall:.4f}"
    assert neg_pruned >= 0.40, f"WDC-hard negative pruning too low: {neg_pruned:.4f}"


# --- 3. Zero Train/Test Leakage Invariant ---------------------------------------------------------------------------


def test_zero_leakage_invariant_python_and_official_datasets() -> None:
    # Direct overlap must raise (both ordered and unordered).
    with pytest.raises(ValueError, match="train-test-leakage"):
        scorer.assert_zero_leakage([("10", "20"), ("11", "21")], [("10", "20"), ("99", "88")], unordered=False)

    # Swapped direction overlap raises for symmetric corpora (unordered=True),
    # while bipartite tables (unordered=False) keep tableA and tableB ID namespaces distinct.
    with pytest.raises(ValueError, match="train-test-leakage"):
        scorer.assert_zero_leakage([("20", "10")], [("10", "20")], unordered=True)
    scorer.assert_zero_leakage([("20", "10")], [("10", "20")], unordered=False)

    # Disjoint sets pass cleanly.
    scorer.assert_zero_leakage([("1", "2")], [("3", "4")], unordered=True)

    # Verify official cached Abt-Buy and Amazon-Google train vs test splits have zero ordered pair overlap.
    for ds_path in (DATA_DIR / "abt-buy" / "exp_data", DATA_DIR / "amazon-google"):
        with (ds_path / "train.csv").open(encoding="utf-8", errors="replace", newline="") as ft:
            train_ids = [(r["ltable_id"], r["rtable_id"]) for r in csv.DictReader(ft)]
        with (ds_path / "test.csv").open(encoding="utf-8", errors="replace", newline="") as fe:
            test_ids = [(r["ltable_id"], r["rtable_id"]) for r in csv.DictReader(fe)]
        scorer.assert_zero_leakage(train_ids, test_ids, unordered=False)

    # Verify WDC-hard default test split (100% unseen, 80% corner cases) has zero unordered overlap with train_small.
    wdc_dir = DATA_DIR / "wdc-hard"
    with gzip.open(wdc_dir / "wdcproducts80cc20rnd000un_train_small.json.gz", "rt", encoding="utf-8") as ft:
        wdc_train = [(str(r["id_left"]), str(r["id_right"])) for r in (json.loads(l) for l in ft if l.strip())]
    with gzip.open(wdc_dir / "wdcproducts80cc20rnd100un_gs.json.gz", "rt", encoding="utf-8") as fe:
        wdc_test = [(str(r["id_left"]), str(r["id_right"])) for r in (json.loads(l) for l in fe if l.strip())]
    scorer.assert_zero_leakage(wdc_train, wdc_test, unordered=True)


def test_zero_leakage_invariant_ts_rejects_injected_leak(tmp_path: pathlib.Path) -> None:
    # Build a miniature dataset fixture where train.csv leaks a pair into test.csv (both exact ID and aliased content).
    mini = tmp_path / "mini-leak" / "abt-buy" / "exp_data"
    mini.mkdir(parents=True)
    (mini / "tableA.csv").write_text(
        "id,name,description,price\n"
        "a1,Sony Headphones WH1000XM5,Noise cancelling wireless,349\n"
        "a2,Sony Headphones WH1000XM5,Noise cancelling wireless,349\n",
        encoding="utf-8",
    )
    (mini / "tableB.csv").write_text(
        "id,name,description,price\n"
        "b1,Sony WH1000XM5 Wireless Headphones,Over ear ANC,349\n"
        "b2,Sony WH1000XM5 Wireless Headphones,Over ear ANC,349\n",
        encoding="utf-8",
    )
    # Different IDs (a1#b1 vs a2#b2) but identical normalized product content -> content-leak detector must catch it!
    (mini / "train.csv").write_text("ltable_id,rtable_id,label\na1,b1,1\n", encoding="utf-8")
    (mini / "valid.csv").write_text("ltable_id,rtable_id,label\na1,b1,1\n", encoding="utf-8")
    (mini / "test.csv").write_text("ltable_id,rtable_id,label\na2,b2,1\n", encoding="utf-8")

    proc = _run_benchmark_cli([
        "--dataset", "abt-buy",
        "--data-dir", str(tmp_path / "mini-leak"),
        "--arm", "adapting",
        "--corrections", "1",
        "--scripted-model", "lexical",
        "--quiet",
    ])
    assert proc.returncode != 0
    assert "train-test-leakage" in (proc.stderr + proc.stdout)


# --- 4. End-to-End Scripted-Model Smoke Runs (Frozen vs Adapting, WDC-hard, Cross-Domain Transfer) ------------------


def test_end_to_end_frozen_vs_adapting_and_scorer_parity(tmp_path: pathlib.Path) -> None:
    frozen_out = tmp_path / "frozen.json"
    adapting_out = tmp_path / "adapting.json"
    adapting_preds = tmp_path / "adapting_preds.jsonl"

    p_frozen = _run_benchmark_cli([
        "--dataset", "abt-buy",
        "--arm", "frozen",
        "--scripted-model", "lexical",
        "--max-pairs", "20",
        "--seed", "42",
        "--out", str(frozen_out),
        "--quiet",
    ])
    assert p_frozen.returncode == 0, f"frozen run failed:\nSTDOUT:{p_frozen.stdout}\nSTDERR:{p_frozen.stderr}"

    p_adapt = _run_benchmark_cli([
        "--dataset", "abt-buy",
        "--arm", "adapting",
        "--corrections", "0,20,50",
        "--scripted-model", "lexical",
        "--max-pairs", "20",
        "--seed", "42",
        "--out", str(adapting_out),
        "--save-predictions", str(adapting_preds),
        "--quiet",
    ])
    assert p_adapt.returncode == 0, f"adapting run failed:\nSTDOUT:{p_adapt.stdout}\nSTDERR:{p_adapt.stderr}"

    frozen_receipt = json.loads(frozen_out.read_text(encoding="utf-8"))
    adapt_receipt = json.loads(adapting_out.read_text(encoding="utf-8"))

    assert frozen_receipt["schema"] == "natlang.benchmark.entity-matching/v1"
    assert frozen_receipt["zeroLeakageVerified"] is True
    assert adapt_receipt["zeroLeakageVerified"] is True
    assert len(frozen_receipt["steps"]) == 1
    assert [s["corrections"] for s in adapt_receipt["steps"]] == [0, 20, 50]

    # Step k=0 of adapting arm must match frozen arm identically on all deterministic metrics!
    s_f = frozen_receipt["steps"][0]
    s_0 = adapt_receipt["steps"][0]
    assert s_f["classification"] == s_0["classification"]
    assert math.isclose(s_f["calibration"]["ece"], s_0["calibration"]["ece"], abs_tol=1e-12)
    assert math.isclose(s_f["calibration"]["brier"], s_0["calibration"]["brier"], abs_tol=1e-12)
    assert math.isclose(s_f["calibration"]["auroc"], s_0["calibration"]["auroc"], abs_tol=1e-12)
    assert s_0["calls"] == s_f["calls"]
    assert s_0["scoredPairs"] > 0
    assert s_0["failuresTotal"] == 0

    # Steps k=20 and k=50 must inject training corrections (higher input tokens & non-empty domainNotes).
    s_20 = adapt_receipt["steps"][1]
    s_50 = adapt_receipt["steps"][2]
    assert s_20["inputTokens"] > s_0["inputTokens"]
    assert s_50["inputTokens"] > s_0["inputTokens"]
    assert len(s_20["domainNotes"]) >= 1
    assert s_20["correctionPositives"] > 0 and s_20["correctionNegatives"] > 0
    assert s_50["correctionPositives"] >= s_20["correctionPositives"]

    # Independently re-score saved JSONL predictions in Python and assert EXACT parity with TS scorer!
    all_preds = [json.loads(line) for line in adapting_preds.read_text(encoding="utf-8").splitlines() if line.strip()]
    for step in adapt_receipt["steps"]:
        k = step["corrections"]
        step_preds = [p for p in all_preds if p["corrections"] == k]
        assert len(step_preds) == 20
        if k == 0:
            assert all(p["retrievedExamples"] == 0 for p in step_preds)
        else:
            assert any(p["retrievedExamples"] > 0 for p in step_preds)

        py_cls = scorer.score_classification(step_preds, unordered_pairs=False)
        py_cal = scorer.score_calibration(step_preds, unordered_pairs=False)
        py_esc = scorer.compute_escalation_curve(step_preds, unordered_pairs=False)

        assert py_cls["tp"] == step["classification"]["tp"]
        assert py_cls["fp"] == step["classification"]["fp"]
        assert py_cls["fn"] == step["classification"]["fn"]
        assert py_cls["tn"] == step["classification"]["tn"]
        assert math.isclose(py_cls["f1"], step["classification"]["f1"], abs_tol=1e-12)
        assert math.isclose(py_cal["ece"], step["calibration"]["ece"], abs_tol=1e-12)
        assert math.isclose(py_cal["confidenceEce"], step["calibration"]["confidenceEce"], abs_tol=1e-12)
        assert math.isclose(py_cal["brier"], step["calibration"]["brier"], abs_tol=1e-12)
        assert math.isclose(py_cal["auroc"], step["calibration"]["auroc"], abs_tol=1e-12)
        assert len(py_esc) == len(step["escalationCurve"])
        for pt_py, pt_ts in zip(py_esc, step["escalationCurve"]):
            assert math.isclose(pt_py["coverage"], pt_ts["coverage"], abs_tol=1e-12)
            assert math.isclose(pt_py["oracleHybridF1"], pt_ts["oracleHybridF1"], abs_tol=1e-12)

    # Verify Markdown report renderer works cleanly on receipt.
    md = scorer.format_receipt_markdown(adapt_receipt)
    assert "| 0 |" in md and "| 20 |" in md and "| 50 |" in md


def test_end_to_end_cross_domain_transfer_and_wdc_hard(tmp_path: pathlib.Path) -> None:
    # Cross-domain transfer: adapt on Abt-Buy train, evaluate on Amazon-Google test.
    xfer_out = tmp_path / "xfer.json"
    p_xfer = _run_benchmark_cli([
        "--adapt-dataset", "abt-buy",
        "--dataset", "amazon-google",
        "--arm", "adapting",
        "--corrections", "0,20",
        "--scripted-model", "lexical",
        "--max-pairs", "16",
        "--seed", "7",
        "--out", str(xfer_out),
        "--quiet",
    ])
    assert p_xfer.returncode == 0, f"cross-domain run failed:\nSTDERR:{p_xfer.stderr}"
    xfer = json.loads(xfer_out.read_text(encoding="utf-8"))
    assert xfer["dataset"] == "amazon-google"
    assert xfer["adaptDataset"] == "abt-buy"
    assert xfer["crossDomainTransfer"] is True
    assert xfer["zeroLeakageVerified"] is True
    assert [s["corrections"] for s in xfer["steps"]] == [0, 20]
    assert xfer["steps"][1]["inputTokens"] > xfer["steps"][0]["inputTokens"]

    # WDC-hard with oracle decision scorer: verifies blocking prunes negatives with 0 calls AND oracle achieves ~1.0 F1/AUROC.
    wdc_out = tmp_path / "wdc_oracle.json"
    p_wdc = _run_benchmark_cli([
        "--dataset", "wdc-hard",
        "--wdc-test", "100un",
        "--arm", "frozen",
        "--scripted-model", "oracle",
        "--max-pairs", "30",
        "--seed", "42",
        "--out", str(wdc_out),
        "--quiet",
    ])
    assert p_wdc.returncode == 0, f"wdc-hard oracle run failed:\nSTDERR:{p_wdc.stderr}"
    wdc = json.loads(wdc_out.read_text(encoding="utf-8"))
    step = wdc["steps"][0]
    assert wdc["wdcTestVariant"] == "100un"
    assert step["blockedPairs"] > 0, "Expected crisp blocker to prune obvious non-matches on WDC-hard"
    assert step["calls"] < 30, "Blocked pairs must incur zero model calls"
    assert step["classification"]["f1"] >= 0.95
    assert step["calibration"]["auroc"] >= 0.99
    assert step["failuresTotal"] == 0
