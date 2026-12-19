#!/usr/bin/env python3
"""Crisp exact Entity Matching scorer, blocker, and receipt report helper (Python).

Mathematically mirrors `benchmarks/entity-matching/scorer.ts` and `blocking.ts` so Python unit
tests, offline verification scripts, and cross-run comparison tables share one exact scoring law:
- TP / FP / FN / TN / Precision / Recall / F1 / Accuracy (with duplicate, swapped-pair, and empty-set handling)
- Calibration: positive-class ECE, top-class Confidence ECE, Brier score, exact Mann-Whitney U AUROC
- Confidence-threshold escalation curve (local coverage, escalation rate, local F1, oracle hybrid F1)
- Exact pair-level & table-level blocking recall and reduction ratio
- Zero train/test leakage invariant check
"""
from __future__ import annotations

import argparse
import csv
import gzip
import json
import math
import pathlib
import re
from collections import Counter, defaultdict
from typing import Any, Iterable, Mapping, Sequence

DEFAULT_ESCALATION_THRESHOLDS: tuple[float, ...] = (
    0.50, 0.55, 0.60, 0.65, 0.70, 0.75, 0.80, 0.85, 0.90, 0.95
)

STOP_WORDS: frozenset[str] = frozenset({
    "the", "and", "for", "with", "from", "new", "black", "white", "silver", "gray", "grey", "blue", "red",
    "digital", "pro", "plus", "edition", "pack", "set", "kit", "software", "mac", "win", "windows",
    "dvd", "rom", "cd", "gb", "mb", "tb", "inch", "in", "of", "to", "by", "on", "at", "or", "an", "is", "it", "as",
    "series", "model", "system", "home", "standard", "deluxe", "version", "v1", "v2", "usb",
})

_TOKEN_RE = re.compile(r"[a-z0-9]+")


def pair_key(left_id: str, right_id: str, unordered: bool = False) -> str:
    """Return canonical ordered (`l#r`) or unordered (`min#max`) pair key."""
    if not unordered:
        return f"{left_id}#{right_id}"
    return f"{left_id}#{right_id}" if left_id <= right_id else f"{right_id}#{left_id}"


canonical_pair_key = pair_key


def deduplicate_predictions(
    predictions: Sequence[Mapping[str, Any]],
    unordered: bool = False,
) -> tuple[list[Mapping[str, Any]], int]:
    """Deduplicate predictions by canonical pair key, retaining last entry in input order."""
    by_key: dict[str, Mapping[str, Any]] = {}
    duplicates = 0
    for item in predictions:
        left_id = str(item.get("leftId", item.get("left_id", "")))
        right_id = str(item.get("rightId", item.get("right_id", "")))
        key = canonical_pair_key(left_id, right_id, unordered=unordered)
        if key in by_key:
            duplicates += 1
        by_key[key] = item
    return list(by_key.values()), duplicates


def score_classification(
    predictions: Sequence[Mapping[str, Any]],
    unordered_pairs: bool = False,
) -> dict[str, Any]:
    """Compute exact TP/FP/FN/TN, precision, recall, F1, and accuracy."""
    unique, duplicates_dropped = deduplicate_predictions(predictions, unordered=unordered_pairs)
    tp = fp = fn = tn = 0
    for item in unique:
        gold = int(item["label"]) == 1
        pred = bool(item["predicted"])
        if gold and pred:
            tp += 1
        elif not gold and pred:
            fp += 1
        elif gold and not pred:
            fn += 1
        else:
            tn += 1

    total = tp + fp + fn + tn
    positives = tp + fn
    negatives = tn + fp
    predicted_positives = tp + fp

    if positives == 0 and predicted_positives == 0:
        precision = recall = f1 = 1.0
    else:
        precision = tp / predicted_positives if predicted_positives > 0 else 0.0
        recall = tp / positives if positives > 0 else 0.0
        f1 = (2.0 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0
    accuracy = (tp + tn) / total if total > 0 else 1.0

    return {
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "tn": tn,
        "total": total,
        "positives": positives,
        "negatives": negatives,
        "predictedPositives": predicted_positives,
        "duplicatesDropped": duplicates_dropped,
        "precision": precision,
        "recall": recall,
        "f1": f1,
        "accuracy": accuracy,
    }


def score_pair_sets(
    gold_positive_pairs: Iterable[tuple[str, str]],
    predicted_positive_pairs: Iterable[tuple[str, str]],
    unordered: bool = False,
) -> dict[str, Any]:
    """Score predicted positive pair IDs against a gold positive set."""
    gold = {canonical_pair_key(str(l), str(r), unordered=unordered) for l, r in gold_positive_pairs}
    pred: set[str] = set()
    duplicates_dropped = 0
    for l, r in predicted_positive_pairs:
        key = canonical_pair_key(str(l), str(r), unordered=unordered)
        if key in pred:
            duplicates_dropped += 1
        pred.add(key)

    tp = len(gold & pred)
    fp = len(pred - gold)
    fn = len(gold - pred)
    if not gold and not pred:
        return {
            "tp": 0, "fp": 0, "fn": 0,
            "precision": 1.0, "recall": 1.0, "f1": 1.0,
            "duplicatesDropped": duplicates_dropped,
        }
    precision = tp / len(pred) if pred else 0.0
    recall = tp / len(gold) if gold else 0.0
    f1 = (2.0 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0
    return {
        "tp": tp, "fp": fp, "fn": fn,
        "precision": precision, "recall": recall, "f1": f1,
        "duplicatesDropped": duplicates_dropped,
    }


def compute_auroc(labels: Sequence[int], probs: Sequence[float]) -> float | None:
    """Exact Mann-Whitney U AUROC with average-rank tie handling; None if single-class."""
    n = len(labels)
    n_pos = sum(1 for y in labels if int(y) == 1)
    n_neg = n - n_pos
    if n_pos == 0 or n_neg == 0:
        return None
    indexed = sorted(zip(probs, (int(y) for y in labels)), key=lambda x: x[0])
    sum_pos_ranks = 0.0
    i = 0
    while i < n:
        j = i + 1
        while j < n and indexed[j][0] == indexed[i][0]:
            j += 1
        avg_rank = (i + 1 + j) / 2.0
        for k in range(i, j):
            if indexed[k][1] == 1:
                sum_pos_ranks += avg_rank
        i = j
    u = sum_pos_ranks - (n_pos * (n_pos + 1)) / 2.0
    return u / (n_pos * n_neg)


def score_calibration(
    predictions: Sequence[Mapping[str, Any]],
    num_bins: int = 10,
    unordered_pairs: bool = False,
) -> dict[str, Any]:
    """Compute positive-class ECE, top-class Confidence ECE, Brier score, and exact AUROC."""
    unique, _ = deduplicate_predictions(predictions, unordered=unordered_pairs)
    n = len(unique)
    if n == 0:
        return {"ece": 0.0, "confidenceEce": 0.0, "brier": 0.0, "auroc": None, "bins": []}

    probs = []
    labels = []
    for item in unique:
        raw_val = item.get("pTrue") if item.get("pTrue") is not None else item.get("p_true", 0.0)
        raw_p = float(raw_val) if raw_val is not None else 0.0
        p = min(1.0, max(0.0, raw_p if math.isfinite(raw_p) else 0.0))
        probs.append(p)
        labels.append(1 if int(item["label"]) == 1 else 0)

    brier = sum((p - y) ** 2 for p, y in zip(probs, labels)) / n

    bin_sum_p = [0.0] * num_bins
    bin_sum_y = [0.0] * num_bins
    bin_cnt = [0] * num_bins

    conf_sum_c = [0.0] * num_bins
    conf_sum_acc = [0.0] * num_bins
    conf_cnt = [0] * num_bins

    for p, y in zip(probs, labels):
        b = min(num_bins - 1, int(p * num_bins))
        bin_cnt[b] += 1
        bin_sum_p[b] += p
        bin_sum_y[b] += y

        conf = max(p, 1.0 - p)
        correct = 1 if ((1 if p >= 0.5 else 0) == y) else 0
        c = min(num_bins - 1, int(conf * num_bins))
        conf_cnt[c] += 1
        conf_sum_c[c] += conf
        conf_sum_acc[c] += correct

    ece = 0.0
    bins = []
    for b in range(num_bins):
        cnt = bin_cnt[b]
        lower = b / num_bins
        upper = (b + 1) / num_bins
        if cnt > 0:
            mean_p = bin_sum_p[b] / cnt
            emp_y = bin_sum_y[b] / cnt
            gap = abs(emp_y - mean_p)
            ece += (cnt / n) * gap
            bins.append({
                "binIndex": b, "lower": lower, "upper": upper, "count": cnt,
                "meanProbability": mean_p, "empiricalPositiveRate": emp_y, "gap": gap,
            })
        else:
            bins.append({
                "binIndex": b, "lower": lower, "upper": upper, "count": 0,
                "meanProbability": 0.0, "empiricalPositiveRate": 0.0, "gap": 0.0,
            })

    conf_ece = 0.0
    for b in range(num_bins):
        cnt = conf_cnt[b]
        if cnt > 0:
            conf_ece += (cnt / n) * abs((conf_sum_acc[b] / cnt) - (conf_sum_c[b] / cnt))

    return {
        "ece": ece,
        "confidenceEce": conf_ece,
        "brier": brier,
        "auroc": compute_auroc(labels, probs),
        "bins": bins,
    }


def compute_escalation_curve(
    predictions: Sequence[Mapping[str, Any]],
    thresholds: Sequence[float] = DEFAULT_ESCALATION_THRESHOLDS,
    unordered_pairs: bool = False,
) -> list[dict[str, Any]]:
    """Compute confidence-threshold escalation curve (coverage, local F1, oracle hybrid F1)."""
    unique, _ = deduplicate_predictions(predictions, unordered=unordered_pairs)
    total = len(unique)
    points: list[dict[str, Any]] = []

    for tau in thresholds:
        local: list[Mapping[str, Any]] = []
        h_tp = h_fp = h_fn = h_tn = 0
        for item in unique:
            raw_val = item.get("pTrue") if item.get("pTrue") is not None else item.get("p_true", 0.0)
            raw_p = float(raw_val) if raw_val is not None else 0.0
            p = min(1.0, max(0.0, raw_p if math.isfinite(raw_p) else 0.0))
            blocked = bool(item.get("blocked", False))
            conf = 1.0 if blocked else max(p, 1.0 - p)
            gold = int(item["label"]) == 1
            pred = bool(item["predicted"])
            if conf >= tau:
                local.append(item)
                if gold and pred:
                    h_tp += 1
                elif not gold and pred:
                    h_fp += 1
                elif gold and not pred:
                    h_fn += 1
                else:
                    h_tn += 1
            else:
                if gold:
                    h_tp += 1
                else:
                    h_tn += 1

        local_metrics = score_classification(local, unordered_pairs=unordered_pairs)
        handled = len(local)
        escalated = total - handled
        coverage = handled / total if total > 0 else 1.0
        esc_rate = escalated / total if total > 0 else 0.0

        h_pos = h_tp + h_fn
        h_pred_pos = h_tp + h_fp
        if h_pos == 0 and h_pred_pos == 0:
            h_prec = h_rec = h_f1 = 1.0
        else:
            h_prec = h_tp / h_pred_pos if h_pred_pos > 0 else 0.0
            h_rec = h_tp / h_pos if h_pos > 0 else 0.0
            h_f1 = (2.0 * h_prec * h_rec / (h_prec + h_rec)) if (h_prec + h_rec) > 0 else 0.0
        h_acc = (h_tp + h_tn) / total if total > 0 else 1.0

        points.append({
            "threshold": tau,
            "handledLocally": handled,
            "escalated": escalated,
            "coverage": coverage,
            "escalationRate": esc_rate,
            "localPrecision": local_metrics["precision"],
            "localRecall": local_metrics["recall"],
            "localF1": local_metrics["f1"],
            "localAccuracy": local_metrics["accuracy"],
            "oracleHybridPrecision": h_prec,
            "oracleHybridRecall": h_rec,
            "oracleHybridF1": h_f1,
            "oracleHybridAccuracy": h_acc,
        })
    return points


# --- Blocking & Leakage Mirror ---------------------------------------------------------------------------------------

def normalize_tokens(text: str | None) -> list[str]:
    if not text:
        return []
    return [t for t in _TOKEN_RE.findall(text.lower()) if len(t) >= 2 and t not in STOP_WORDS]


def extract_sku_tokens(text: str | None) -> list[str]:
    if not text:
        return []
    return [
        t for t in _TOKEN_RE.findall(text.lower())
        if len(t) >= 3 and any(c.isalpha() for c in t) and any(c.isdigit() for c in t)
    ]


def char_trigrams(text: str | None) -> set[str]:
    clean = re.sub(r"[^a-z0-9]", "", (text or "").lower())
    return {clean[i:i + 3] for i in range(max(0, len(clean) - 2))}


def product_pair_block(
    left: Mapping[str, Any],
    right: Mapping[str, Any],
    min_trigram_jaccard: float = 0.15,
    min_description_overlap: int = 2,
) -> bool:
    """Exact mirror of `blocking.ts:productPairBlock`."""
    l_name = str(left.get("name", left.get("title", "")) or "")
    r_name = str(right.get("name", right.get("title", "")) or "")
    l_desc = str(left.get("description", "") or "")
    r_desc = str(right.get("description", "") or "")
    l_brand = str(left.get("brand", left.get("manufacturer", "")) or "")
    r_brand = str(right.get("brand", right.get("manufacturer", "")) or "")

    if set(extract_sku_tokens(f"{l_name} {l_desc}")) & set(extract_sku_tokens(f"{r_name} {r_desc}")):
        return True
    if set(normalize_tokens(f"{l_name} {l_brand}")) & set(normalize_tokens(f"{r_name} {r_brand}")):
        return True
    if l_desc and r_desc:
        if len(set(normalize_tokens(l_desc)) & set(normalize_tokens(r_desc))) >= min_description_overlap:
            return True
    g1, g2 = char_trigrams(l_name), char_trigrams(r_name)
    if g1 and g2 and (len(g1 & g2) / len(g1 | g2)) >= min_trigram_jaccard:
        return True
    return False


def block_tables(
    table_a: Mapping[str, Mapping[str, Any]],
    table_b: Mapping[str, Mapping[str, Any]],
    max_df_fraction: float = 0.05,
    top_k: int = 40,
) -> dict[str, Any]:
    """Exact mirror of `blocking.ts:blockTables`."""
    df: Counter[str] = Counter()
    b_toks: dict[str, set[str]] = {}
    b_skus: dict[str, set[str]] = {}
    for bid, rec in table_b.items():
        name = str(rec.get("name", rec.get("title", "")) or "")
        brand = str(rec.get("brand", rec.get("manufacturer", "")) or "")
        desc = str(rec.get("description", "") or "")
        toks = set(normalize_tokens(f"{name} {brand}"))
        skus = set(extract_sku_tokens(f"{name} {desc}"))
        b_toks[bid] = toks
        b_skus[bid] = skus
        for t in toks:
            df[t] += 1

    max_df = max(5, int(len(table_b) * max_df_fraction))
    inv_toks: dict[str, list[str]] = defaultdict(list)
    inv_skus: dict[str, list[str]] = defaultdict(list)
    for bid, toks in b_toks.items():
        for t in toks:
            if df[t] <= max_df:
                inv_toks[t].append(bid)
        for s in b_skus[bid]:
            inv_skus[s].append(bid)

    candidates: set[tuple[str, str]] = set()
    for aid, rec in table_a.items():
        name = str(rec.get("name", rec.get("title", "")) or "")
        brand = str(rec.get("brand", rec.get("manufacturer", "")) or "")
        desc = str(rec.get("description", "") or "")
        atoks = set(normalize_tokens(f"{name} {brand}"))
        askus = set(extract_sku_tokens(f"{name} {desc}"))
        scores: Counter[str] = Counter()
        for s in askus:
            for bid in inv_skus.get(s, ()):
                scores[bid] += 5.0
        for t in atoks:
            if t in inv_toks:
                idf = 1.0 / (1.0 + df[t])
                for bid in inv_toks[t]:
                    scores[bid] += idf
        ranked = sorted(scores.items(), key=lambda kv: (-kv[1], kv[0]))[:top_k]
        for bid, _ in ranked:
            candidates.add((aid, bid))

    cartesian = len(table_a) * len(table_b)
    return {
        "candidates": candidates,
        "cartesianPairs": cartesian,
        "candidatePairs": len(candidates),
        "reductionRatio": (1.0 - len(candidates) / cartesian) if cartesian > 0 else 0.0,
    }


def assert_zero_leakage(
    train_pairs: Sequence[tuple[str, str]],
    eval_pairs: Sequence[tuple[str, str]],
    unordered: bool = False,
) -> None:
    """Raise ValueError if any pair ID overlaps between adaptation train and evaluation sets.

    Use `unordered=False` for bipartite two-table datasets (tableA vs tableB have distinct ID spaces)
    and `unordered=True` for single-namespace symmetric corpora (such as WDC Products).
    """
    eval_keys = {canonical_pair_key(str(l), str(r), unordered=unordered) for l, r in eval_pairs}
    for l, r in train_pairs:
        if canonical_pair_key(str(l), str(r), unordered=unordered) in eval_keys:
            raise ValueError(f"train-test-leakage: pair ({l}, {r}) overlaps evaluation split")


def format_receipt_markdown(receipt: Mapping[str, Any]) -> str:
    """Render a compact Markdown summary table from a benchmark receipt JSON."""
    lines = [
        f"# Entity Matching Report: `{receipt['dataset']}` ({receipt['arm']})",
        "",
        f"- **Model:** `{receipt['model']}`"
        + (f" (`{receipt['endpoint']}`)" if receipt.get("endpoint") else ""),
        f"- **Adaptation Source:** `{receipt['adaptDataset']}`"
        + (" (cross-domain transfer)" if receipt.get("crossDomainTransfer") else " (in-domain)"),
        f"- **Split:** `{receipt['split']}` | **Blocking:** `{receipt['blockingEnabled']}`"
        + f" | **Zero Leakage Verified:** `{receipt['zeroLeakageVerified']}`",
        "",
        "| Corrections | F1 | Precision | Recall | ECE | Brier | AUROC | Calls | Blocked | p50 ms | p95 ms | Failures |",
        "| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    for step in receipt.get("steps", []):
        cls = step["classification"]
        cal = step["calibration"]
        auroc = "n/a" if cal["auroc"] is None else f"{cal['auroc']:.4f}"
        lines.append(
            f"| {step['corrections']} | {cls['f1']:.4f} | {cls['precision']:.4f} | {cls['recall']:.4f} "
            f"| {cal['ece']:.4f} | {cal['brier']:.4f} | {auroc} "
            f"| {step['calls']} | {step['blockedPairs']} | {step['p50LatencyMs']:.1f} | {step['p95LatencyMs']:.1f} "
            f"| {step['failuresTotal']} |"
        )
    return "\n".join(lines) + "\n"


def _main() -> int:
    parser = argparse.ArgumentParser(description="Format or re-score Entity Matching benchmark receipts.")
    parser.add_argument("receipt", type=pathlib.Path, help="Path to receipt JSON written by run_benchmark.mjs")
    parser.add_argument("--markdown", action="store_true", help="Print Markdown summary table")
    args = parser.parse_args()
    receipt = json.loads(args.receipt.read_text(encoding="utf-8"))
    if args.markdown:
        print(format_receipt_markdown(receipt), end="")
    else:
        print(json.dumps(receipt, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(_main())
