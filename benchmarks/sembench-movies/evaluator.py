#!/usr/bin/env python3
"""Official-semantics SemBench Movies evaluator (Q1-Q10) in pure Python.

Mirrors `SemBench/src/scenario/movie/evaluation/evaluate.py` and
`SemBench/src/evaluator/generic_evaluator.py` (commit c4b2bcff3a5907148f504cfb6faea4c6d3f90e8f):
- Ground truth generated directly from `Movies.csv` and `Reviews.csv` following `gold_sql/Q1..Q10.sql`.
- Metrics:
  - Q1, Q2: retrieval with limit=5 (precision, recall against min(5, |GT|), f1_score).
  - Q3, Q4: single-value aggregation (absolute_error, relative_error, mean_absolute_percentage_error).
  - Q5, Q6: unordered review pairs `(movie_id, tuple(sorted([r1, r2])))` with limit=10.
  - Q7: all unordered opposite-sentiment review pairs (no limit).
  - Q8: grouped sentiment counts (`POSITIVE`, `NEGATIVE`) aggregation errors.
  - Q9, Q10: ranking evaluation (Spearman rank correlation and Kendall's tau-b with tie handling).
"""

from __future__ import annotations

import csv
import math
from pathlib import Path
from typing import Any, Mapping, Sequence

HIDDEN_REVIEW_COLUMNS = frozenset({"scoreSentiment", "reviewState", "originalScore"})
HIDDEN_MOVIE_COLUMNS = frozenset({"audienceScore", "tomatoMeter"})


def load_tables(data_dir: Path) -> tuple[list[dict[str, str]], list[dict[str, str]]]:
    """Load Movies.csv and Reviews.csv from `data_dir`."""
    with (data_dir / "Movies.csv").open("r", encoding="utf-8", newline="") as f:
        movies = list(csv.DictReader(f))
    with (data_dir / "Reviews.csv").open("r", encoding="utf-8", newline="") as f:
        reviews = list(csv.DictReader(f))
    return movies, reviews


def strip_hidden_columns(
    movies: Sequence[Mapping[str, Any]],
    reviews: Sequence[Mapping[str, Any]],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Return copies of Movies and Reviews with all ground-truth label/score columns removed."""
    visible_movies = [
        {k: v for k, v in row.items() if k not in HIDDEN_MOVIE_COLUMNS}
        for row in movies
    ]
    visible_reviews = [
        {k: v for k, v in row.items() if k not in HIDDEN_REVIEW_COLUMNS}
        for row in reviews
    ]
    return visible_movies, visible_reviews


def _parse_original_score_numerator(raw: str) -> float | None:
    if not raw:
        return None
    first = raw.split("/", 1)[0].strip()
    try:
        return float(first)
    except ValueError:
        return None


def compute_ground_truth(
    query_id: int,
    movies: Sequence[Mapping[str, Any]],
    reviews: Sequence[Mapping[str, Any]],
) -> tuple[list[str], list[dict[str, Any]]]:
    """Compute exact ground truth matching `files/movie/query/gold_sql/Q{query_id}.sql`."""
    if query_id == 1:
        rows = [{"reviewId": r["reviewId"]} for r in reviews if r.get("scoreSentiment") == "POSITIVE"]
        return ["reviewId"], rows

    if query_id == 2:
        rows = [
            {"reviewId": r["reviewId"]}
            for r in reviews
            if r.get("id") == "taken_3" and r.get("scoreSentiment") == "POSITIVE"
        ]
        return ["reviewId"], rows

    if query_id == 3:
        cnt = sum(
            1 for r in reviews
            if r.get("id") == "taken_3" and r.get("scoreSentiment") == "POSITIVE"
        )
        return ["positive_review_cnt"], [{"positive_review_cnt": cnt}]

    if query_id == 4:
        taken = [r for r in reviews if r.get("id") == "taken_3"]
        pos = sum(1 for r in taken if r.get("scoreSentiment") == "POSITIVE")
        ratio = float(pos) / len(taken) if taken else 0.0
        return ["positivity_ratio"], [{"positivity_ratio": ratio}]

    if query_id in (5, 6, 7):
        ant = [r for r in reviews if r.get("id") == "ant_man_and_the_wasp_quantumania"]
        same = query_id == 5
        rows = []
        for i, r1 in enumerate(ant):
            for j, r2 in enumerate(ant):
                if i == j or r1["reviewId"] == r2["reviewId"]:
                    continue
                s1 = r1.get("scoreSentiment")
                s2 = r2.get("scoreSentiment")
                if (s1 == s2) if same else (s1 != s2):
                    rows.append({
                        "id": r1["id"],
                        "reviewId1": r1["reviewId"],
                        "reviewId2": r2["reviewId"],
                    })
        return ["id", "reviewId1", "reviewId2"], rows

    if query_id == 8:
        taken = [r for r in reviews if r.get("id") == "taken_3"]
        counts: dict[str, int] = {}
        for r in taken:
            s = str(r.get("scoreSentiment", "")).strip()
            if s:
                counts[s] = counts.get(s, 0) + 1
        rows = [{"scoreSentiment": k, "count": counts[k]} for k in sorted(counts)]
        return ["scoreSentiment", "count"], rows

    if query_id == 9:
        ant = [r for r in reviews if r.get("id") == "ant_man_and_the_wasp_quantumania"]
        rows = []
        for r in ant:
            val = _parse_original_score_numerator(str(r.get("originalScore", "")))
            if val is not None:
                rows.append({"reviewId": r["reviewId"], "reviewScore": val})
        return ["reviewId", "reviewScore"], rows

    if query_id == 10:
        rows = []
        for m in movies:
            raw = str(m.get("audienceScore", "")).strip()
            if raw:
                try:
                    rows.append({"movieId": m["id"], "movieScore": float(raw)})
                except ValueError:
                    continue
        return ["movieId", "movieScore"], rows

    raise ValueError(f"Unsupported SemBench Movies query_id: {query_id}")


def _eval_retrieval_limit(
    sys_rows: Sequence[Mapping[str, Any]],
    sys_cols: Sequence[str],
    gt_rows: Sequence[Mapping[str, Any]],
    gt_cols: Sequence[str],
    limit: int,
) -> dict[str, float]:
    if not sys_rows:
        return {"precision": 1.0 if not gt_rows else 0.0, "recall": 0.0, "f1_score": 0.0}
    if not gt_rows or not sys_cols or not gt_cols:
        return {"precision": 0.0, "recall": 0.0, "f1_score": 0.0}

    sys_col = sys_cols[0]
    gt_col = gt_cols[0]
    sys_ids = {str(r[sys_col]) for r in sys_rows[:limit] if r.get(sys_col) not in (None, "")}
    gt_ids = {str(r[gt_col]) for r in gt_rows if r.get(gt_col) not in (None, "")}
    valid = sys_ids & gt_ids
    precision = len(valid) / len(sys_ids) if sys_ids else 0.0
    denom = min(limit, len(gt_ids))
    recall = min(len(valid), limit) / denom if denom else 0.0
    f1 = 2 * precision * recall / (precision + recall) if (precision + recall) else 0.0
    return {"precision": precision, "recall": recall, "f1_score": f1}


def _eval_single_agg(
    sys_rows: Sequence[Mapping[str, Any]],
    sys_cols: Sequence[str],
    gt_rows: Sequence[Mapping[str, Any]],
    gt_cols: Sequence[str],
) -> dict[str, float]:
    if len(sys_rows) != 1 or len(gt_rows) != 1:
        return {"relative_error": 1.0, "absolute_error": float("inf"), "mean_absolute_percentage_error": 100.0}

    def first_num(row: Mapping[str, Any], cols: Sequence[str]) -> float | None:
        for c in cols:
            v = row.get(c)
            if v is None or v == "" or isinstance(v, bool):
                continue
            try:
                f = float(v)
            except (ValueError, TypeError):
                continue
            if math.isfinite(f):
                return f
        return None

    pred = first_num(sys_rows[0], sys_cols)
    actual = first_num(gt_rows[0], gt_cols)
    if pred is None or actual is None:
        return {"relative_error": 1.0, "absolute_error": float("inf"), "mean_absolute_percentage_error": 100.0}
    abs_err = abs(pred - actual)
    if actual != 0:
        rel_err = abs_err / abs(actual)
    else:
        rel_err = float("inf") if pred != 0 else 0.0
    return {
        "relative_error": rel_err,
        "absolute_error": abs_err,
        "mean_absolute_percentage_error": rel_err * 100.0,
    }


def _extract_pair_set(rows: Sequence[Mapping[str, Any]], cols: Sequence[str]) -> set[tuple[str, tuple[str, str]]]:
    out: set[tuple[str, tuple[str, str]]] = set()
    if len(cols) < 3:
        return out
    c0, c1, c2 = cols[0], cols[1], cols[2]
    for r in rows:
        m_id, v1, v2 = r.get(c0), r.get(c1), r.get(c2)
        if m_id not in (None, "") and v1 not in (None, "") and v2 not in (None, ""):
            a, b = sorted([str(v1), str(v2)])
            out.add((str(m_id), (a, b)))
    return out


def _eval_review_pairs(
    sys_rows: Sequence[Mapping[str, Any]],
    sys_cols: Sequence[str],
    gt_rows: Sequence[Mapping[str, Any]],
    gt_cols: Sequence[str],
    limit: int | None = None,
) -> dict[str, float]:
    if not sys_rows:
        return {"precision": 1.0 if not gt_rows else 0.0, "recall": 0.0, "f1_score": 0.0}
    if not gt_rows or len(sys_cols) < 3 or len(gt_cols) < 3:
        return {"precision": 0.0, "recall": 0.0, "f1_score": 0.0}

    used_sys = sys_rows[:limit] if limit is not None else sys_rows
    sys_pairs = _extract_pair_set(used_sys, sys_cols)
    gt_pairs = _extract_pair_set(gt_rows, gt_cols)
    correct = sys_pairs & gt_pairs
    precision = len(correct) / len(sys_pairs) if sys_pairs else 0.0
    if limit is not None:
        denom = min(limit, len(gt_pairs))
        recall = min(len(correct), limit) / denom if denom else 0.0
    else:
        recall = len(correct) / len(gt_pairs) if gt_pairs else 0.0
    f1 = 2 * precision * recall / (precision + recall) if (precision + recall) else 0.0
    return {"precision": precision, "recall": recall, "f1_score": f1}


def _eval_sentiment_counts(
    sys_rows: Sequence[Mapping[str, Any]],
    sys_cols: Sequence[str],
    gt_rows: Sequence[Mapping[str, Any]],
    gt_cols: Sequence[str],
) -> dict[str, float]:
    if not sys_rows or not gt_rows or len(sys_cols) < 2 or len(gt_cols) < 2:
        return {"relative_error": 1.0, "absolute_error": float("inf"), "mean_absolute_percentage_error": 100.0}

    def to_map(rows: Sequence[Mapping[str, Any]], cols: Sequence[str]) -> dict[str, float]:
        out: dict[str, float] = {}
        for r in rows:
            k, v = r.get(cols[0]), r.get(cols[1])
            if k not in (None, "") and v not in (None, "") and not isinstance(v, bool):
                try:
                    f = float(v)
                except (ValueError, TypeError):
                    continue
                if math.isfinite(f):
                    out[str(k).strip().upper()] = f
        return out

    sys_map = to_map(sys_rows, sys_cols)
    gt_map = to_map(gt_rows, gt_cols)
    if not sys_map or not gt_map:
        return {"relative_error": 1.0, "absolute_error": float("inf"), "mean_absolute_percentage_error": 100.0}

    total_abs = 0.0
    total_rel = 0.0
    valid = 0
    for key in set(sys_map) | set(gt_map):
        s_val = sys_map.get(key, 0.0)
        g_val = gt_map.get(key, 0.0)
        ae = abs(s_val - g_val)
        total_abs += ae
        if g_val != 0:
            total_rel += ae / abs(g_val)
            valid += 1
        elif s_val != 0:
            total_rel += 1.0
            valid += 1

    rel = total_rel / valid if valid > 0 else 0.0
    return {
        "relative_error": rel,
        "absolute_error": total_abs,
        "mean_absolute_percentage_error": rel * 100.0,
    }


def _average_ranks(values: Sequence[float]) -> list[float]:
    n = len(values)
    indexed = sorted(enumerate(values), key=lambda pair: pair[1])
    ranks = [0.0] * n
    i = 0
    while i < n:
        j = i
        while j + 1 < n and indexed[j + 1][1] == indexed[i][1]:
            j += 1
        avg_rank = (i + j) / 2.0 + 1.0
        for k in range(i, j + 1):
            ranks[indexed[k][0]] = avg_rank
        i = j + 1
    return ranks


def _spearmanr(x: Sequence[float], y: Sequence[float]) -> float:
    rx = _average_ranks(x)
    ry = _average_ranks(y)
    n = len(rx)
    mx = sum(rx) / n
    my = sum(ry) / n
    num = sum((a - mx) * (b - my) for a, b in zip(rx, ry))
    dx = math.sqrt(sum((a - mx) ** 2 for a in rx))
    dy = math.sqrt(sum((b - my) ** 2 for b in ry))
    if dx == 0.0 or dy == 0.0:
        return 0.0
    return num / (dx * dy)


def _kendalltau_b(x: Sequence[float], y: Sequence[float]) -> float:
    n = len(x)
    concordant = 0
    discordant = 0
    ties_x = 0
    ties_y = 0
    for i in range(n):
        for j in range(i + 1, n):
            dx = x[i] - x[j]
            dy = y[i] - y[j]
            if dx == 0 and dy == 0:
                continue
            elif dx == 0:
                ties_x += 1
            elif dy == 0:
                ties_y += 1
            elif dx * dy > 0:
                concordant += 1
            else:
                discordant += 1
    denom = math.sqrt((concordant + discordant + ties_x) * (concordant + discordant + ties_y))
    if denom == 0.0:
        return 0.0
    return (concordant - discordant) / denom


def _eval_ranking(
    sys_rows: Sequence[Mapping[str, Any]],
    sys_cols: Sequence[str],
    gt_rows: Sequence[Mapping[str, Any]],
    gt_cols: Sequence[str],
) -> dict[str, float]:
    if not sys_rows or not gt_rows or len(sys_cols) < 2 or len(gt_cols) < 2:
        return {"spearman_correlation": 0.0, "kendall_tau": 0.0}

    def to_scores(rows: Sequence[Mapping[str, Any]], cols: Sequence[str]) -> dict[str, float]:
        out: dict[str, float] = {}
        for r in rows:
            k, v = r.get(cols[0]), r.get(cols[1])
            if k not in (None, "") and v not in (None, "") and not isinstance(v, bool):
                try:
                    f = float(v)
                except (ValueError, TypeError):
                    continue
                if math.isfinite(f):
                    out[str(k)] = f
        return out

    sys_map = to_scores(sys_rows, sys_cols)
    gt_map = to_scores(gt_rows, gt_cols)
    common = sorted(set(sys_map) & set(gt_map))
    if len(common) < 2:
        return {"spearman_correlation": 0.0, "kendall_tau": 0.0}
    xs = [sys_map[k] for k in common]
    ys = [gt_map[k] for k in common]
    return {
        "spearman_correlation": _spearmanr(xs, ys),
        "kendall_tau": _kendalltau_b(xs, ys),
    }


def evaluate_query(
    query_id: int,
    system_rows: Sequence[Mapping[str, Any]],
    system_columns: Sequence[str],
    ground_truth_rows: Sequence[Mapping[str, Any]],
    ground_truth_columns: Sequence[str],
) -> dict[str, Any]:
    """Score one SemBench Movies query using the exact official metric for `query_id`."""
    if query_id in (1, 2):
        metrics = _eval_retrieval_limit(system_rows, system_columns, ground_truth_rows, ground_truth_columns, limit=5)
        metric_family = "retrieval_limit_5"
    elif query_id in (3, 4):
        metrics = _eval_single_agg(system_rows, system_columns, ground_truth_rows, ground_truth_columns)
        metric_family = "aggregation"
    elif query_id in (5, 6):
        metrics = _eval_review_pairs(system_rows, system_columns, ground_truth_rows, ground_truth_columns, limit=10)
        metric_family = "pair_retrieval_limit_10"
    elif query_id == 7:
        metrics = _eval_review_pairs(system_rows, system_columns, ground_truth_rows, ground_truth_columns, limit=None)
        metric_family = "pair_retrieval_all"
    elif query_id == 8:
        metrics = _eval_sentiment_counts(system_rows, system_columns, ground_truth_rows, ground_truth_columns)
        metric_family = "grouped_aggregation"
    elif query_id in (9, 10):
        metrics = _eval_ranking(system_rows, system_columns, ground_truth_rows, ground_truth_columns)
        metric_family = "ranking"
    else:
        raise ValueError(f"Unsupported SemBench Movies query_id: {query_id}")

    return {
        "query_id": query_id,
        "metric_family": metric_family,
        "system_row_count": len(system_rows),
        "ground_truth_row_count": len(ground_truth_rows),
        **metrics,
    }
