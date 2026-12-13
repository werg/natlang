#!/usr/bin/env python3
"""SemBench Movies 10-query runner (NatLang adapter, OpenAI baseline, and mock wiring backend).

Implements `plans/BENCHMARK_SPEC.md` §2:
- Loads SemBench Movies CSVs (`sf_2000` by default or any `--data-dir` / fixture).
- Strips all hidden ground-truth columns (`scoreSentiment`, `reviewState`, `originalScore`,
  `audienceScore`, `tomatoMeter`) before invoking any solver.
- Executes Q1-Q10 in `cold` (fresh cache per query) and/or `warm` (shared per-row judgment
  cache across queries) modes, recording `scale_factor`, `rows_read`, `rows_sent_to_model`,
  `cache_hits`, `cache_misses`, `model_calls`, latency, and official SemBench metrics.
- Writes SemBench-compatible `Q1..Q10.csv` files and a complete provenance `receipt.json`.
"""

from __future__ import annotations

import argparse
import csv
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
from typing import Any, Mapping, Sequence
from urllib import request as urlrequest

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

from evaluator import (
    compute_ground_truth,
    evaluate_query,
    load_tables,
    strip_hidden_columns,
)

_NEURALESE_ROOT = Path(__file__).resolve().parents[2] / "training" / "neuralese"
if str(_NEURALESE_ROOT) not in sys.path:
    sys.path.insert(0, str(_NEURALESE_ROOT))
from natlang_neuralese.common.paths import resolve as resolve_root

DEFAULT_SEMBENCH_REPO = resolve_root("data_hdd", "benchmarks", "sembench", "repo")
DEFAULT_DATA_DIR = DEFAULT_SEMBENCH_REPO / "files" / "movie" / "data" / "sf_2000"
DEFAULT_PROGRAM_DIR = THIS_DIR / "program"

QUERY_SPECS: dict[int, dict[str, Any]] = {
    1: {"name": "Q1", "description": "Five clearly positive reviews (any movie). Return reviewId."},
    2: {"name": "Q2", "description": 'Five positive reviews for movie "taken_3". Return reviewId.'},
    3: {"name": "Q3", "description": 'Count of positive reviews for movie "taken_3". Return positive_review_cnt.'},
    4: {"name": "Q4", "description": 'Positivity ratio of reviews for movie "taken_3". Return positivity_ratio.'},
    5: {"name": "Q5", "description": "Ten pairs of reviews expressing the same sentiment for ant_man_and_the_wasp_quantumania."},
    6: {"name": "Q6", "description": "Ten pairs of reviews expressing opposite sentiment for ant_man_and_the_wasp_quantumania."},
    7: {"name": "Q7", "description": "All pairs of reviews expressing opposite sentiment for ant_man_and_the_wasp_quantumania."},
    8: {"name": "Q8", "description": 'Number of positive and negative reviews for movie "taken_3".'},
    9: {"name": "Q9", "description": "Score 1-5 how much each reviewer liked ant_man_and_the_wasp_quantumania."},
    10: {"name": "Q10", "description": "Rank movies by average 1-5 review score across all reviews."},
}

POSITIVE_LEXICON = frozenset({
    "brilliant", "joyful", "wonderful", "wonderfully", "fun", "lively", "entertaining",
    "charming", "exciting", "delights", "masterpiece", "sharp", "thrilling", "unforgettable",
    "extraordinary", "gripping", "superlative", "triumph", "glorious", "radiant",
    "breathtaking", "superb", "magnificent", "enjoyable", "great", "strong",
})
NEGATIVE_LEXICON = frozenset({
    "terrible", "boring", "exhausting", "mess", "awful", "dull", "tedious", "disappointing",
    "lifeless", "chaotic", "painfully", "weak", "tired", "frustratingly", "mediocre",
    "messy", "flat", "uninspired", "clutter",
})


def load_query_texts(sembench_repo: Path | None = None) -> dict[int, str]:
    """Load official natural-language query prompts from the cloned SemBench repo (with fallback)."""
    out: dict[int, str] = {}
    nl_dir = (sembench_repo / "files" / "movie" / "query" / "natural_language") if sembench_repo else None
    for qid in range(1, 11):
        if nl_dir and (nl_dir / f"Q{qid}.txt").exists():
            out[qid] = (nl_dir / f"Q{qid}.txt").read_text(encoding="utf-8").strip()
        else:
            out[qid] = QUERY_SPECS[qid]["description"]
    return out


class PythonJudgmentCache:
    """Content-addressed per-row judgment cache used by mock/openai backends (mirrors adapter.ts)."""

    def __init__(self, cache_path: Path | None, *, model_id: str, config_hash: str = "v1") -> None:
        self.cache_path = cache_path
        self.model_id = model_id
        self.config_hash = config_hash
        self.hits = 0
        self.misses = 0
        self.model_calls = 0
        if cache_path and cache_path.exists():
            self.entries: dict[str, Any] = json.loads(cache_path.read_text(encoding="utf-8"))
        else:
            self.entries = {}

    def _key(self, op: str, schema: str, identity: str, text: str) -> str:
        text_hash = hashlib.sha256(text.encode("utf-8")).hexdigest()
        raw = f"{op}|{schema}|{self.model_id}|{self.config_hash}|{identity}|{text_hash}"
        return hashlib.sha256(raw.encode("utf-8")).hexdigest()

    def get(self, op: str, schema: str, identity: str, text: str) -> Any | None:
        k = self._key(op, schema, identity, text)
        if k in self.entries:
            self.hits += 1
            return self.entries[k]
        self.misses += 1
        return None

    def set(self, op: str, schema: str, identity: str, text: str, value: Any) -> None:
        k = self._key(op, schema, identity, text)
        self.entries[k] = value

    def save(self) -> None:
        if not self.cache_path:
            return
        self.cache_path.parent.mkdir(parents=True, exist_ok=True)
        self.cache_path.write_text(json.dumps(self.entries, indent=2) + "\n", encoding="utf-8")


def _mock_judge_text(text: str) -> tuple[bool, str, int]:
    tokens = set(re.findall(r"[a-z]+", text.lower()))
    pos_hits = len(tokens & POSITIVE_LEXICON)
    neg_hits = len(tokens & NEGATIVE_LEXICON)
    if pos_hits > neg_hits:
        score = 5 if pos_hits >= 3 else 4
        return True, "POSITIVE", score
    if neg_hits > pos_hits:
        score = 1 if neg_hits >= 3 else 2
        return False, "NEGATIVE", score
    return False, "NEGATIVE", 3


def _openai_judge(
    *,
    server: str,
    model: str,
    api_key: str | None,
    system_prompt: str,
    user_prompt: str,
    timeout_seconds: int = 60,
) -> str:
    url = server.rstrip("/")
    if not url.endswith("/chat/completions"):
        if not url.endswith("/v1"):
            url = f"{url}/v1"
        url = f"{url}/chat/completions"
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "temperature": 0.0,
        "max_tokens": 16,
    }
    req = urlrequest.Request(url, data=json.dumps(payload).encode("utf-8"), headers=headers, method="POST")
    with urlrequest.urlopen(req, timeout=timeout_seconds) as resp:
        body = json.loads(resp.read().decode("utf-8"))
    return (((body.get("choices") or [{}])[0].get("message") or {}).get("content") or "").strip()


def _execute_python_backend(
    *,
    backend: str,
    query_id: int,
    visible_reviews: Sequence[Mapping[str, Any]],
    cache: PythonJudgmentCache,
    join_mode: str,
    server: str | None = None,
    model: str | None = None,
    api_key: str | None = None,
) -> dict[str, Any]:
    def is_positive(row: Mapping[str, Any]) -> bool:
        rid = str(row["reviewId"])
        txt = str(row.get("reviewText") or "")
        hit = cache.get("isPositiveReview", "boolean", rid, txt)
        if hit is not None:
            return bool(hit)
        cache.model_calls += 1
        if backend == "mock":
            val = _mock_judge_text(txt)[0]
        else:
            raw = _openai_judge(
                server=server or "",
                model=model or "",
                api_key=api_key,
                system_prompt="Answer ONLY 'YES' or 'NO'.",
                user_prompt=f'Is the following movie review clearly positive? Review: "{txt}"',
            )
            val = raw.upper().startswith("YES") or raw.upper().startswith("TRUE")
        cache.set("isPositiveReview", "boolean", rid, txt, val)
        return val

    def classify_sentiment(row: Mapping[str, Any]) -> str:
        rid = str(row["reviewId"])
        txt = str(row.get("reviewText") or "")
        hit = cache.get("classifySentiment", "Sentiment", rid, txt)
        if hit is not None:
            return str(hit)
        cache.model_calls += 1
        if backend == "mock":
            val = _mock_judge_text(txt)[1]
        else:
            raw = _openai_judge(
                server=server or "",
                model=model or "",
                api_key=api_key,
                system_prompt="Answer ONLY 'POSITIVE' or 'NEGATIVE'.",
                user_prompt=f'Classify the sentiment of this movie review. Review: "{txt}"',
            )
            val = "POSITIVE" if "POSITIVE" in raw.upper() else "NEGATIVE"
        cache.set("classifySentiment", "Sentiment", rid, txt, val)
        return val

    def compare_pair(left: Mapping[str, Any], right: Mapping[str, Any]) -> str:
        key_id = f"{left['reviewId']}::{right['reviewId']}"
        combined = f"{left.get('reviewText', '')}\n---\n{right.get('reviewText', '')}"
        hit = cache.get("compareSentimentPair", "PairSentimentRelation", key_id, combined)
        if hit is not None:
            return str(hit)
        cache.model_calls += 1
        if backend == "mock":
            s1 = _mock_judge_text(str(left.get("reviewText") or ""))[1]
            s2 = _mock_judge_text(str(right.get("reviewText") or ""))[1]
            val = "SAME" if s1 == s2 else "OPPOSITE"
        else:
            raw = _openai_judge(
                server=server or "",
                model=model or "",
                api_key=api_key,
                system_prompt="Answer ONLY 'SAME' or 'OPPOSITE'.",
                user_prompt=(
                    f'Do these two movie reviews express the SAME sentiment or OPPOSITE sentiments?\n'
                    f'Review 1: "{left.get("reviewText", "")}"\nReview 2: "{right.get("reviewText", "")}"'
                ),
            )
            val = "SAME" if "SAME" in raw.upper() else "OPPOSITE"
        cache.set("compareSentimentPair", "PairSentimentRelation", key_id, combined, val)
        return val

    def score_review(row: Mapping[str, Any]) -> int:
        rid = str(row["reviewId"])
        txt = str(row.get("reviewText") or "")
        hit = cache.get("scoreReview", "RatingScore", rid, txt)
        if hit is not None:
            return int(hit)
        cache.model_calls += 1
        if backend == "mock":
            val = _mock_judge_text(txt)[2]
        else:
            raw = _openai_judge(
                server=server or "",
                model=model or "",
                api_key=api_key,
                system_prompt="Answer ONLY a single integer from 1 (very negative) to 5 (very positive).",
                user_prompt=f'Score from 1 to 5 how much the reviewer liked the movie. Review: "{txt}"',
            )
            m = re.search(r"[1-5]", raw)
            val = int(m.group(0)) if m else 3
        cache.set("scoreReview", "RatingScore", rid, txt, val)
        return val

    rows_read = len(visible_reviews)
    columns: list[str]
    rows: list[dict[str, Any]] = []

    if query_id == 1:
        columns = ["reviewId"]
        for r in visible_reviews:
            if is_positive(r):
                rows.append({"reviewId": r["reviewId"]})
                if len(rows) >= 5:
                    break
    elif query_id == 2:
        columns = ["reviewId"]
        for r in visible_reviews:
            if r["id"] == "taken_3" and is_positive(r):
                rows.append({"reviewId": r["reviewId"]})
                if len(rows) >= 5:
                    break
    elif query_id == 3:
        columns = ["positive_review_cnt"]
        taken = [r for r in visible_reviews if r["id"] == "taken_3"]
        cnt = sum(1 for r in taken if is_positive(r))
        rows = [{"positive_review_cnt": cnt}]
    elif query_id == 4:
        columns = ["positivity_ratio"]
        taken = [r for r in visible_reviews if r["id"] == "taken_3"]
        cnt = sum(1 for r in taken if is_positive(r))
        rows = [{"positivity_ratio": cnt / len(taken) if taken else 0.0}]
    elif query_id in (5, 6, 7):
        columns = ["id", "reviewId1", "reviewId2"]
        ant = [r for r in visible_reviews if r["id"] == "ant_man_and_the_wasp_quantumania"]
        target = "SAME" if query_id == 5 else "OPPOSITE"
        limit = 10 if query_id in (5, 6) else None
        if join_mode == "factored":
            sentiments = {r["reviewId"]: classify_sentiment(r) for r in ant}
            for i in range(len(ant)):
                for j in range(i + 1, len(ant)):
                    if ant[i]["reviewId"] == ant[j]["reviewId"]:
                        continue
                    same = sentiments[ant[i]["reviewId"]] == sentiments[ant[j]["reviewId"]]
                    if (target == "SAME" and same) or (target == "OPPOSITE" and not same):
                        rows.append({
                            "id": ant[i]["id"],
                            "reviewId1": ant[i]["reviewId"],
                            "reviewId2": ant[j]["reviewId"],
                        })
                        if limit is not None and len(rows) >= limit:
                            break
                if limit is not None and len(rows) >= limit:
                    break
        else:
            for i in range(len(ant)):
                for j in range(i + 1, len(ant)):
                    if ant[i]["reviewId"] == ant[j]["reviewId"]:
                        continue
                    if compare_pair(ant[i], ant[j]) == target:
                        rows.append({
                            "id": ant[i]["id"],
                            "reviewId1": ant[i]["reviewId"],
                            "reviewId2": ant[j]["reviewId"],
                        })
                        if limit is not None and len(rows) >= limit:
                            break
                if limit is not None and len(rows) >= limit:
                    break
    elif query_id == 8:
        columns = ["scoreSentiment", "count"]
        taken = [r for r in visible_reviews if r["id"] == "taken_3"]
        pos = sum(1 for r in taken if classify_sentiment(r) == "POSITIVE")
        neg = len(taken) - pos
        rows = [
            {"scoreSentiment": "NEGATIVE", "count": neg},
            {"scoreSentiment": "POSITIVE", "count": pos},
        ]
    elif query_id == 9:
        columns = ["reviewId", "reviewScore"]
        ant = [r for r in visible_reviews if r["id"] == "ant_man_and_the_wasp_quantumania"]
        rows = [{"reviewId": r["reviewId"], "reviewScore": score_review(r)} for r in ant]
    elif query_id == 10:
        columns = ["movieId", "movieScore"]
        sums: dict[str, list[int]] = {}
        for r in visible_reviews:
            sums.setdefault(str(r["id"]), []).append(score_review(r))
        rows = sorted(
            [
                {"movieId": mid, "movieScore": round(sum(vals) / len(vals), 2)}
                for mid, vals in sums.items()
            ],
            key=lambda item: (-item["movieScore"], item["movieId"]),
        )
    else:
        raise ValueError(f"Unsupported query_id: {query_id}")

    cache.save()
    return {
        "queryId": query_id,
        "columns": columns,
        "rows": rows,
        "stats": {
            "queryId": query_id,
            "rowsRead": rows_read,
            "rowsSentToModel": cache.model_calls,
            "cacheHits": cache.hits,
            "cacheMisses": cache.misses,
            "modelCalls": cache.model_calls,
            "joinMode": join_mode,
        },
    }


def _execute_natlang_backend(
    *,
    program_dir: Path,
    query_id: int,
    visible_movies: Sequence[Mapping[str, Any]],
    visible_reviews: Sequence[Mapping[str, Any]],
    cache_path: Path | None,
    join_mode: str,
    concurrency: int,
    model_id: str,
    executor_env: dict[str, str],
    timeout_seconds: int,
) -> dict[str, Any]:
    natlang_bin = os.environ.get("NATLANG_BIN") or shutil.which("natlang")
    if not natlang_bin:
        raise FileNotFoundError("Could not locate `natlang` CLI on PATH or NATLANG_BIN.")
    payload = {
        "queryId": query_id,
        "movies": list(visible_movies),
        "reviews": list(visible_reviews),
        "options": {
            "joinMode": join_mode,
            "concurrency": concurrency,
            "modelId": model_id,
            **({"cachePath": str(cache_path)} if cache_path else {}),
        },
    }
    env = os.environ.copy()
    env.update(executor_env)
    with tempfile.TemporaryDirectory(prefix=f"sembench-q{query_id}-") as tmp:
        in_file = Path(tmp) / "input.json"
        in_file.write_text(json.dumps(payload), encoding="utf-8")
        proc = subprocess.run(
            [natlang_bin, "run", ".", "--", str(in_file)],
            cwd=str(program_dir),
            env=env,
            capture_output=True,
            text=True,
            timeout=timeout_seconds,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"natlang run failed (rc={proc.returncode}): {proc.stderr[-1000:]}")
        return json.loads(proc.stdout)


def _write_csv(path: Path, columns: Sequence[str], rows: Sequence[Mapping[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(columns))
        writer.writeheader()
        for r in rows:
            writer.writerow({c: r.get(c, "") for c in columns})


def run_suite(
    *,
    data_dir: Path,
    out_dir: Path,
    backend: str,
    cache_mode: str,
    join_mode: str,
    queries: Sequence[int],
    program_dir: Path = DEFAULT_PROGRAM_DIR,
    concurrency: int = 8,
    server: str | None = None,
    model: str | None = None,
    provider: str | None = None,
    profile: str | None = None,
    api_key: str | None = None,
    timeout_seconds: int = 600,
) -> dict[str, Any]:
    movies_raw, reviews_raw = load_tables(data_dir)
    visible_movies, visible_reviews = strip_hidden_columns(movies_raw, reviews_raw)
    scale_factor = len(reviews_raw)

    mode_dir = out_dir / cache_mode
    csv_dir = mode_dir / "raw_results"
    csv_dir.mkdir(parents=True, exist_ok=True)
    warm_cache_path = mode_dir / "judgment_cache.json"
    if warm_cache_path.exists():
        warm_cache_path.unlink()

    model_id = model or profile or backend
    executor_env: dict[str, str] = {}
    if server:
        executor_env["NATLANG_SERVER"] = server
    if model:
        executor_env["NATLANG_MODEL"] = model
    if provider:
        executor_env["NATLANG_PROVIDER"] = provider
    if profile:
        executor_env["NATLANG_PROFILE"] = profile

    per_query: dict[str, Any] = {}
    totals = {"rows_sent_to_model": 0, "cache_hits": 0, "cache_misses": 0, "model_calls": 0, "wall_seconds": 0.0}

    for qid in queries:
        cache_path = warm_cache_path if cache_mode == "warm" else None
        t0 = time.monotonic()
        if backend == "natlang":
            res = _execute_natlang_backend(
                program_dir=program_dir,
                query_id=qid,
                visible_movies=visible_movies,
                visible_reviews=visible_reviews,
                cache_path=cache_path,
                join_mode=join_mode,
                concurrency=concurrency,
                model_id=model_id,
                executor_env=executor_env,
                timeout_seconds=timeout_seconds,
            )
        else:
            py_cache = PythonJudgmentCache(cache_path, model_id=model_id)
            res = _execute_python_backend(
                backend=backend,
                query_id=qid,
                visible_reviews=visible_reviews,
                cache=py_cache,
                join_mode=join_mode,
                server=server,
                model=model,
                api_key=api_key,
            )
        elapsed = round(time.monotonic() - t0, 4)

        sys_cols = res["columns"]
        sys_rows = res["rows"]
        _write_csv(csv_dir / f"Q{qid}.csv", sys_cols, sys_rows)

        gt_cols, gt_rows = compute_ground_truth(qid, movies_raw, reviews_raw)
        eval_metrics = evaluate_query(qid, sys_rows, sys_cols, gt_rows, gt_cols)
        stats = res["stats"]

        totals["rows_sent_to_model"] += int(stats["rowsSentToModel"])
        totals["cache_hits"] += int(stats["cacheHits"])
        totals["cache_misses"] += int(stats["cacheMisses"])
        totals["model_calls"] += int(stats["modelCalls"])
        totals["wall_seconds"] = round(totals["wall_seconds"] + elapsed, 4)

        per_query[f"Q{qid}"] = {
            "wall_time_seconds": elapsed,
            "stats": stats,
            "metrics": eval_metrics,
        }

    receipt = {
        "created_utc": datetime.now(timezone.utc).isoformat(),
        "benchmark": "sembench-movies",
        "backend": backend,
        "cache_mode": cache_mode,
        "join_mode": join_mode,
        "scale_factor": scale_factor,
        "movies_rows": len(movies_raw),
        "reviews_rows": len(reviews_raw),
        "data_dir": str(data_dir.resolve()),
        "model_id": model_id,
        "totals": totals,
        "per_query": per_query,
    }
    (mode_dir / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
    return receipt


def main() -> int:
    parser = argparse.ArgumentParser(description="Run SemBench Movies Q1-Q10 with NatLang or matched baselines.")
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DATA_DIR, help="Directory with Movies.csv and Reviews.csv")
    parser.add_argument("--out-dir", type=Path, required=True, help="Output directory for CSVs and receipt.json")
    parser.add_argument("--backend", choices=["natlang", "openai", "mock"], default="natlang")
    parser.add_argument("--cache-mode", choices=["cold", "warm", "both"], default="both")
    parser.add_argument("--join-mode", choices=["factored", "direct_pairwise"], default="factored")
    parser.add_argument("--queries", default="1,2,3,4,5,6,7,8,9,10", help="Comma-separated query IDs (1-10)")
    parser.add_argument("--program-dir", type=Path, default=DEFAULT_PROGRAM_DIR)
    parser.add_argument("--concurrency", type=int, default=8)
    parser.add_argument("--server", default=None)
    parser.add_argument("--model", default=None)
    parser.add_argument("--provider", default=None)
    parser.add_argument("--profile", default=None)
    parser.add_argument("--api-key-env", default="OPENAI_API_KEY")
    parser.add_argument("--timeout-seconds", type=int, default=600)
    args = parser.parse_args()

    qids = [int(x.strip()) for x in args.queries.split(",") if x.strip()]
    api_key = os.environ.get(args.api_key_env) if args.api_key_env else None
    modes = ["cold", "warm"] if args.cache_mode == "both" else [args.cache_mode]
    out: dict[str, Any] = {}
    for m in modes:
        receipt = run_suite(
            data_dir=args.data_dir,
            out_dir=args.out_dir,
            backend=args.backend,
            cache_mode=m,
            join_mode=args.join_mode,
            queries=qids,
            program_dir=args.program_dir,
            concurrency=args.concurrency,
            server=args.server,
            model=args.model,
            provider=args.provider,
            profile=args.profile,
            api_key=api_key,
            timeout_seconds=args.timeout_seconds,
        )
        out[m] = receipt["totals"]
    print(json.dumps(out, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
