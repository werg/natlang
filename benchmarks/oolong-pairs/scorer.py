#!/usr/bin/env python3
"""Exact pinned pair-F1 scorer for OOLONG-Pairs (mit-oasys/oolong-pairs / RLM convention).

Conventions pinned here:
- Pairs represent unordered distinct user-ID pairs `(user_id_1, user_id_2)`.
- Canonical form normalizes every valid pair `(a, b)` with `a != b` to `(min(a, b), max(a, b))`,
  deduplicates repeated pairs, and drops self-pairs `(u, u)` while recording exact counts of
  reversed pairs, duplicates, and self-pairs in diagnostics.
- Optional `strict_order=True` mode rejects reversed pairs `(a > b)` as non-matching if an
  experiment audits output-format adherence separately; the default (`strict_order=False`)
  follows the canonical unordered pair-set F1 convention.
- Empty-set handling:
  - Both gold and predicted sets empty -> precision=1.0, recall=1.0, f1=1.0.
  - Exactly one side empty -> precision=0.0, recall=0.0, f1=0.0.
- Suite scoring never drops missing or failed queries; missing predictions score 0.0.
"""

from __future__ import annotations

import argparse
from dataclasses import asdict, dataclass
import json
from pathlib import Path
import re
from typing import Any, Callable, Iterable, Mapping, Sequence

PAIR_PATTERN = re.compile(r"\(\s*(\d+)\s*,\s*(\d+)\s*\)")

TREC_COARSE_LABELS: tuple[str, ...] = (
    "description and abstract concept",
    "entity",
    "human being",
    "numeric value",
    "location",
    "abbreviation",
)

RECORD_LINE_PATTERN = re.compile(
    r"^Date:\s*(?P<date>.+?)\s*\|\|\s*User:\s*(?P<user>\d+)\s*\|\|\s*Instance:\s*(?P<instance>.+?)"
    r"(?:\s*\|\|\s*Label:\s*(?P<label>.+?))?\s*$"
)


@dataclass(frozen=True)
class ParsedPairs:
    pairs: frozenset[tuple[int, int]]
    raw_parsed_count: int
    duplicate_count: int
    reversed_count: int
    self_pair_count: int


@dataclass(frozen=True)
class PairScore:
    precision: float
    recall: float
    f1: float
    tp: int
    fp: int
    fn: int
    pred_count: int
    gold_count: int
    raw_parsed_count: int
    duplicate_count: int
    reversed_count: int
    self_pair_count: int
    strict_order: bool = False

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def _iter_raw_pair_tuples(raw: str | Iterable[Any]) -> Iterable[tuple[int, int]]:
    if isinstance(raw, str):
        for match in PAIR_PATTERN.finditer(raw):
            yield int(match.group(1)), int(match.group(2))
        return
    for item in raw:
        if isinstance(item, str):
            for match in PAIR_PATTERN.finditer(item):
                yield int(match.group(1)), int(match.group(2))
        elif isinstance(item, (tuple, list)) and len(item) == 2:
            yield int(item[0]), int(item[1])
        else:
            raise ValueError(f"Unsupported pair entry: {item!r}")


def parse_pairs(
    raw: str | Iterable[Any],
    *,
    strict_order: bool = False,
) -> ParsedPairs:
    """Parse raw text or pair sequences into canonical distinct user-ID pairs."""
    seen: set[tuple[int, int]] = set()
    raw_count = 0
    duplicates = 0
    reversed_count = 0
    self_pairs = 0

    for a, b in _iter_raw_pair_tuples(raw):
        raw_count += 1
        if a == b:
            self_pairs += 1
            continue
        if a > b:
            reversed_count += 1
            if strict_order:
                key = (a, b)
            else:
                key = (b, a)
        else:
            key = (a, b)
        if key in seen:
            duplicates += 1
        else:
            seen.add(key)

    return ParsedPairs(
        pairs=frozenset(seen),
        raw_parsed_count=raw_count,
        duplicate_count=duplicates,
        reversed_count=reversed_count,
        self_pair_count=self_pairs,
    )


def format_pairs(pairs: Iterable[tuple[int, int]]) -> str:
    """Format canonical `(id1, id2)` pairs sorted numerically, one per line."""
    normalized = sorted({(min(a, b), max(a, b)) for a, b in pairs if a != b})
    return "\n".join(f"({a}, {b})" for a, b in normalized)


def score_pairs(
    predicted: str | Iterable[Any],
    gold: str | Iterable[Any],
    *,
    strict_order: bool = False,
) -> PairScore:
    """Score predicted pairs against gold pairs using pinned precision/recall/F1."""
    pred_parsed = parse_pairs(predicted, strict_order=strict_order)
    gold_parsed = parse_pairs(gold, strict_order=False)

    pred_set = pred_parsed.pairs
    gold_set = gold_parsed.pairs

    if not gold_set and not pred_set:
        return PairScore(
            precision=1.0,
            recall=1.0,
            f1=1.0,
            tp=0,
            fp=0,
            fn=0,
            pred_count=0,
            gold_count=0,
            raw_parsed_count=pred_parsed.raw_parsed_count,
            duplicate_count=pred_parsed.duplicate_count,
            reversed_count=pred_parsed.reversed_count,
            self_pair_count=pred_parsed.self_pair_count,
            strict_order=strict_order,
        )

    if not gold_set or not pred_set:
        return PairScore(
            precision=0.0,
            recall=0.0,
            f1=0.0,
            tp=0,
            fp=len(pred_set),
            fn=len(gold_set),
            pred_count=len(pred_set),
            gold_count=len(gold_set),
            raw_parsed_count=pred_parsed.raw_parsed_count,
            duplicate_count=pred_parsed.duplicate_count,
            reversed_count=pred_parsed.reversed_count,
            self_pair_count=pred_parsed.self_pair_count,
            strict_order=strict_order,
        )

    tp = len(pred_set & gold_set)
    fp = len(pred_set - gold_set)
    fn = len(gold_set - pred_set)
    precision = tp / len(pred_set)
    recall = tp / len(gold_set)
    f1 = (2.0 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0

    return PairScore(
        precision=precision,
        recall=recall,
        f1=f1,
        tp=tp,
        fp=fp,
        fn=fn,
        pred_count=len(pred_set),
        gold_count=len(gold_set),
        raw_parsed_count=pred_parsed.raw_parsed_count,
        duplicate_count=pred_parsed.duplicate_count,
        reversed_count=pred_parsed.reversed_count,
        self_pair_count=pred_parsed.self_pair_count,
        strict_order=strict_order,
    )


def score_suite(
    predictions_by_qid: Mapping[str, str | Iterable[Any]],
    gold_items: Sequence[Mapping[str, Any]],
    *,
    strict_order: bool = False,
) -> dict[str, Any]:
    """Score a full OOLONG-Pairs suite and return per-query scores and macro means."""
    per_query: dict[str, dict[str, Any]] = {}
    precisions: list[float] = []
    recalls: list[float] = []
    f1s: list[float] = []
    missing_qids: list[str] = []

    for item in gold_items:
        qid = str(item["id"])
        gold_ans = item["answer"]
        is_missing = qid not in predictions_by_qid or predictions_by_qid[qid] is None
        if is_missing:
            missing_qids.append(qid)
            gold_parsed = parse_pairs(gold_ans, strict_order=False)
            sc = PairScore(
                precision=0.0,
                recall=0.0,
                f1=0.0,
                tp=0,
                fp=0,
                fn=len(gold_parsed.pairs),
                pred_count=0,
                gold_count=len(gold_parsed.pairs),
                raw_parsed_count=0,
                duplicate_count=0,
                reversed_count=0,
                self_pair_count=0,
                strict_order=strict_order,
            )
        else:
            sc = score_pairs(predictions_by_qid[qid], gold_ans, strict_order=strict_order)
        entry = sc.to_dict()
        entry["missing"] = is_missing
        per_query[qid] = entry
        precisions.append(sc.precision)
        recalls.append(sc.recall)
        f1s.append(sc.f1)

    n = len(gold_items)
    return {
        "num_queries": n,
        "completed_queries": n - len(missing_qids),
        "missing_qids": missing_qids,
        "strict_order": strict_order,
        "mean_precision": sum(precisions) / n if n else 0.0,
        "mean_recall": sum(recalls) / n if n else 0.0,
        "mean_f1": sum(f1s) / n if n else 0.0,
        "per_query": per_query,
    }


def simulate_single_row_misclassification(
    records: Sequence[Mapping[str, Any]],
    enumerate_pairs_fn: Callable[[Sequence[Mapping[str, Any]]], set[tuple[int, int]]],
    row_index: int,
    wrong_label: str,
) -> dict[str, Any]:
    """Measure pair-level blast radius when a single record's label is flipped."""
    gold_pairs = enumerate_pairs_fn(records)
    perturbed = [dict(r) for r in records]
    original_label = perturbed[row_index]["label"]
    perturbed[row_index]["label"] = wrong_label
    pred_pairs = enumerate_pairs_fn(perturbed)
    sc = score_pairs(pred_pairs, gold_pairs)
    return {
        "row_index": row_index,
        "user_id": records[row_index]["user"],
        "original_label": original_label,
        "wrong_label": wrong_label,
        "affected_pairs": sc.fp + sc.fn,
        "score": sc.to_dict(),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Score OOLONG-Pairs predictions against gold JSON.")
    parser.add_argument("--gold", type=Path, required=True, help="Path to oolong-pairs-{len}.json")
    parser.add_argument("--predictions", type=Path, required=True, help="JSON mapping qid -> text or list of pairs")
    parser.add_argument("--strict-order", action="store_true", help="Require id1 < id2 strictly (audit mode)")
    args = parser.parse_args()

    gold_items = json.loads(args.gold.read_text(encoding="utf-8"))
    preds = json.loads(args.predictions.read_text(encoding="utf-8"))
    report = score_suite(preds, gold_items, strict_order=args.strict_order)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
