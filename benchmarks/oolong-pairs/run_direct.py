#!/usr/bin/env python3
"""Matched direct-prompting baseline runner for OOLONG-Pairs (32K).

Sends the unlabeled `context_window_text` + each of the 20 official questions directly
to any OpenAI-compatible `/v1/chat/completions` endpoint, records context overflows,
timeouts, token usage, latency p50/p95, and scores all 20 queries with the exact pinned
`scorer.py`.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path
import subprocess
import sys
import time
from typing import Any
from urllib import error as urlerror
from urllib import request as urlrequest

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

_NEURALESE_ROOT = Path(__file__).resolve().parents[2] / "training" / "neuralese"
if str(_NEURALESE_ROOT) not in sys.path:
    sys.path.insert(0, str(_NEURALESE_ROOT))
from natlang_neuralese.common.paths import resolve as resolve_root

from scorer import score_suite

DEFAULT_DATA_DIR = resolve_root("data_hdd", "benchmarks", "oolong-pairs")


def _percentile(values: list[float], pct: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    idx = min(len(ordered) - 1, max(0, math.ceil((pct / 100.0) * len(ordered)) - 1))
    return round(ordered[idx], 4)


def _git_info(repo_root: Path) -> dict[str, Any]:
    try:
        commit = subprocess.check_output(
            ["git", "rev-parse", "HEAD"], cwd=str(repo_root), text=True
        ).strip()
        dirty = bool(
            subprocess.check_output(
                ["git", "status", "--porcelain"], cwd=str(repo_root), text=True
            ).strip()
        )
        return {"git_commit": commit, "git_dirty": dirty}
    except Exception as exc:
        return {"git_commit": "unknown", "git_dirty": None, "git_error": str(exc)}


def _call_chat_completion(
    *,
    server: str,
    model: str,
    prompt: str,
    api_key: str | None,
    temperature: float,
    max_tokens: int,
    timeout_seconds: int,
) -> dict[str, Any]:
    url = server.rstrip("/")
    if not url.endswith("/chat/completions"):
        if not url.endswith("/v1"):
            url = f"{url}/v1"
        url = f"{url}/chat/completions"

    payload = {
        "model": model,
        "messages": [
            {
                "role": "system",
                "content": (
                    "Follow the instructions precisely. Return all matching user ID pairs "
                    "in the exact format (user_id_1, user_id_2) with lower ID first, one per line."
                ),
            },
            {"role": "user", "content": prompt},
        ],
        "temperature": temperature,
        "max_tokens": max_tokens,
    }
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    req = urlrequest.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    with urlrequest.urlopen(req, timeout=timeout_seconds) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _classify_http_error(exc: Exception) -> str:
    msg = str(exc).lower()
    if "context" in msg and ("length" in msg or "limit" in msg or "exceed" in msg or "maximum" in msg):
        return "context_overflow"
    if isinstance(exc, TimeoutError) or "timed out" in msg:
        return "timeout"
    return "http_error"


def run_direct_baseline(
    *,
    data_dir: Path,
    context_len: int,
    out_dir: Path,
    server: str,
    model: str,
    api_key: str | None,
    temperature: float,
    max_tokens: int,
    timeout_seconds: int,
    limit: int | None,
) -> dict[str, Any]:
    gold_path = data_dir / "hf_oolong_pairs" / "data" / f"oolong-pairs-{context_len}.json"
    ctx_path = data_dir / f"context_{context_len}" / "context_window_text.txt"
    manifest_path = data_dir / "manifest.json"

    context_text = ctx_path.read_text(encoding="utf-8")
    gold_items = json.loads(gold_path.read_text(encoding="utf-8"))
    if limit is not None:
        gold_items = gold_items[:limit]

    out_dir.mkdir(parents=True, exist_ok=True)
    predictions: dict[str, str | None] = {}
    per_query_exec: dict[str, dict[str, Any]] = {}
    latencies: list[float] = []
    failure_counts: dict[str, int] = {}
    total_prompt_tokens = 0
    total_completion_tokens = 0

    for item in gold_items:
        qid = str(item["id"])
        full_prompt = f"{context_text.rstrip()}\n\n{item['question']}"
        t0 = time.monotonic()
        failure_category: str | None = None
        error_detail = ""
        prompt_tokens = 0
        completion_tokens = 0
        finish_reason = None

        try:
            resp = _call_chat_completion(
                server=server,
                model=model,
                prompt=full_prompt,
                api_key=api_key,
                temperature=temperature,
                max_tokens=max_tokens,
                timeout_seconds=timeout_seconds,
            )
            choice = (resp.get("choices") or [{}])[0]
            content = (choice.get("message") or {}).get("content") or ""
            finish_reason = choice.get("finish_reason")
            usage = resp.get("usage") or {}
            prompt_tokens = int(usage.get("prompt_tokens") or 0)
            completion_tokens = int(usage.get("completion_tokens") or 0)
            predictions[qid] = content
            (out_dir / f"q{qid}_raw.txt").write_text(content, encoding="utf-8")
        except urlerror.HTTPError as exc:
            body = exc.read().decode("utf-8", errors="replace")
            error_detail = f"HTTP {exc.code}: {body[:500]}"
            failure_category = _classify_http_error(RuntimeError(error_detail))
            predictions[qid] = None
        except Exception as exc:
            error_detail = str(exc)[:500]
            failure_category = _classify_http_error(exc)
            predictions[qid] = None

        elapsed = round(time.monotonic() - t0, 4)
        latencies.append(elapsed)
        total_prompt_tokens += prompt_tokens
        total_completion_tokens += completion_tokens
        if failure_category:
            failure_counts[failure_category] = failure_counts.get(failure_category, 0) + 1

        per_query_exec[qid] = {
            "wall_time_seconds": elapsed,
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
            "finish_reason": finish_reason,
            "failure_category": failure_category,
            "error_detail": error_detail,
        }

    score_report = score_suite(predictions, gold_items)
    for qid, q_exec in per_query_exec.items():
        if qid in score_report["per_query"]:
            score_report["per_query"][qid].update(q_exec)

    repo_root = Path(__file__).resolve().parents[2]
    receipt = {
        "created_utc": datetime.now(timezone.utc).isoformat(),
        "benchmark": "oolong-pairs",
        "arm": "direct-prompting",
        "context_len": context_len,
        "server": server,
        "model": model,
        "sampling": {"temperature": temperature, "max_tokens": max_tokens},
        "dataset_manifest": json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else None,
        "summary": {
            "num_queries": score_report["num_queries"],
            "completed_queries": score_report["completed_queries"],
            "mean_precision": score_report["mean_precision"],
            "mean_recall": score_report["mean_recall"],
            "mean_f1": score_report["mean_f1"],
            "latency_p50_seconds": _percentile(latencies, 50),
            "latency_p95_seconds": _percentile(latencies, 95),
            "total_wall_seconds": round(sum(latencies), 4),
            "total_prompt_tokens": total_prompt_tokens,
            "total_completion_tokens": total_completion_tokens,
            "model_calls": len(gold_items),
            "failures_by_category": failure_counts,
        },
        "per_query": score_report["per_query"],
        **_git_info(repo_root),
    }
    (out_dir / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
    return receipt


def main() -> int:
    parser = argparse.ArgumentParser(description="Run direct-prompting baseline on OOLONG-Pairs.")
    parser.add_argument("--server", required=True, help="OpenAI-compatible server base URL")
    parser.add_argument("--model", required=True, help="Model ID")
    parser.add_argument("--api-key-env", default="OPENAI_API_KEY", help="Env var holding API key (optional)")
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DATA_DIR)
    parser.add_argument("--context-len", type=int, default=32768)
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--temperature", type=float, default=0.0)
    parser.add_argument("--max-tokens", type=int, default=16384)
    parser.add_argument("--timeout-seconds", type=int, default=300)
    parser.add_argument("--limit", type=int, default=None)
    args = parser.parse_args()

    api_key = os.environ.get(args.api_key_env) if args.api_key_env else None
    receipt = run_direct_baseline(
        data_dir=args.data_dir,
        context_len=args.context_len,
        out_dir=args.out_dir,
        server=args.server,
        model=args.model,
        api_key=api_key,
        temperature=args.temperature,
        max_tokens=args.max_tokens,
        timeout_seconds=args.timeout_seconds,
        limit=args.limit,
    )
    print(json.dumps(receipt["summary"], indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
