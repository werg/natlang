#!/usr/bin/env python3
"""Run a frozen NatLang OOLONG-Pairs program on all 20 real 32K questions (cold and/or warm).

Implements `plans/BENCHMARK_SPEC.md` §Common protocol & §1:
- Runs the frozen program with NO coding agent present.
- Supports `--mode cold` (zero cross-question state), `--mode warm` (shared per-instance
  classification cache across the 20 queries on the shared 32K context, priced separately),
  or `--mode both`.
- Scores every query with the exact pinned `scorer.py`, never dropping failed/timed-out items.
- Writes full provenance receipts including code revision, dirty state, frozen program SHA-256,
  dataset manifest hashes, p50/p95 latency, model calls, cache hit/miss counts, and per-query F1.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
from typing import Any

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

from author_with_codex import DEFAULT_TEST_DATA_DIR, compute_program_sha256
from scorer import score_suite

DEFAULT_DATA_DIR = DEFAULT_TEST_DATA_DIR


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


def _parse_last_json_line(stdout: str) -> dict[str, Any]:
    for line in reversed(stdout.splitlines()):
        line = line.strip()
        if line.startswith("{") and line.endswith("}"):
            try:
                val = json.loads(line)
                if isinstance(val, dict):
                    return val
            except json.JSONDecodeError:
                continue
    return {}


def run_mode(
    *,
    program_dir: Path,
    data_dir: Path,
    context_len: int,
    mode: str,
    out_dir: Path,
    natlang_bin: str,
    executor_env: dict[str, str],
    executor_meta: dict[str, Any],
    timeout_seconds: int,
    limit: int | None,
) -> dict[str, Any]:
    gold_path = data_dir / "hf_oolong_pairs" / "data" / f"oolong-pairs-{context_len}.json"
    ctx_path = data_dir / f"context_{context_len}" / "context_window_text.txt"
    manifest_path = data_dir / "manifest.json"
    if not gold_path.exists():
        raise FileNotFoundError(f"Missing gold answers file: {gold_path}")
    if not ctx_path.exists():
        raise FileNotFoundError(f"Missing unlabeled context file: {ctx_path}")

    gold_items = json.loads(gold_path.read_text(encoding="utf-8"))
    if limit is not None:
        gold_items = gold_items[:limit]

    mode_dir = out_dir / mode
    mode_dir.mkdir(parents=True, exist_ok=True)
    warm_cache_path = mode_dir / "shared_classification_cache.json"
    if warm_cache_path.exists():
        warm_cache_path.unlink()

    predictions: dict[str, str | None] = {}
    per_query_exec: dict[str, dict[str, Any]] = {}
    latencies: list[float] = []
    failure_counts: dict[str, int] = {}
    total_model_calls = 0
    total_cache_hits = 0
    total_cache_misses = 0

    run_env = os.environ.copy()
    run_env.update(executor_env)

    with tempfile.TemporaryDirectory(prefix=f"oolong-frozen-{mode}-") as tmp:
        tmp_path = Path(tmp)
        for item in gold_items:
            qid = str(item["id"])
            q_file = tmp_path / f"q{qid}.txt"
            q_file.write_text(item["question"], encoding="utf-8")
            pred_file = mode_dir / f"q{qid}_pred.txt"
            if pred_file.exists():
                pred_file.unlink()

            cmd = [
                natlang_bin,
                "run",
                ".",
                "--",
                "--context",
                str(ctx_path),
                "--question",
                str(q_file),
                "--output",
                str(pred_file),
            ]
            if mode == "warm":
                cmd.extend(["--cache", str(warm_cache_path)])

            t0 = time.monotonic()
            failure_category: str | None = None
            telemetry: dict[str, Any] = {}
            stderr_tail = ""
            returncode: int | None = None
            try:
                proc = subprocess.run(
                    cmd,
                    cwd=str(program_dir),
                    env=run_env,
                    capture_output=True,
                    text=True,
                    timeout=timeout_seconds,
                )
                returncode = proc.returncode
                stderr_tail = proc.stderr[-1000:]
                telemetry = _parse_last_json_line(proc.stdout)
                if proc.returncode != 0:
                    failure_category = "runtime_error"
                elif not pred_file.exists():
                    failure_category = "missing_output"
                else:
                    predictions[qid] = pred_file.read_text(encoding="utf-8")
            except subprocess.TimeoutExpired:
                failure_category = "timeout"

            elapsed = round(time.monotonic() - t0, 4)
            latencies.append(elapsed)

            if failure_category is not None:
                predictions[qid] = None
                failure_counts[failure_category] = failure_counts.get(failure_category, 0) + 1

            calls = int(telemetry.get("model_calls", 0) or 0)
            hits = int(telemetry.get("cache_hits", 0) or 0)
            misses = int(telemetry.get("cache_misses", 0) or 0)
            total_model_calls += calls
            total_cache_hits += hits
            total_cache_misses += misses

            per_query_exec[qid] = {
                "wall_time_seconds": elapsed,
                "returncode": returncode,
                "failure_category": failure_category,
                "model_calls": calls,
                "cache_hits": hits,
                "cache_misses": misses,
                "telemetry": telemetry,
                "stderr_tail": stderr_tail if failure_category else "",
            }

    score_report = score_suite(predictions, gold_items)
    for qid, q_exec in per_query_exec.items():
        if qid in score_report["per_query"]:
            score_report["per_query"][qid].update(q_exec)

    repo_root = Path(__file__).resolve().parents[2]
    receipt = {
        "created_utc": datetime.now(timezone.utc).isoformat(),
        "benchmark": "oolong-pairs",
        "arm": f"natlang-frozen-{mode}",
        "mode": mode,
        "context_len": context_len,
        "program_dir": str(program_dir.resolve()),
        "program_sha256": compute_program_sha256(program_dir),
        "executor": executor_meta,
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
            "total_model_calls": total_model_calls,
            "total_cache_hits": total_cache_hits,
            "total_cache_misses": total_cache_misses,
            "failures_by_category": failure_counts,
        },
        "per_query": score_report["per_query"],
        **_git_info(repo_root),
    }
    receipt_path = mode_dir / "receipt.json"
    receipt_path.write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
    return receipt


def main() -> int:
    parser = argparse.ArgumentParser(description="Evaluate a frozen NatLang OOLONG-Pairs program on 32K test queries.")
    parser.add_argument("--program-dir", type=Path, required=True, help="Frozen program directory (authored/<id>/program)")
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DATA_DIR)
    parser.add_argument("--context-len", type=int, default=32768)
    parser.add_argument("--mode", choices=["cold", "warm", "both"], default="both")
    parser.add_argument("--out-dir", type=Path, required=True, help="Output directory for receipts and predictions")
    parser.add_argument("--server", default=None, help="OpenAI-compatible server URL (sets NATLANG_SERVER)")
    parser.add_argument("--model", default=None, help="Executor model ID (sets NATLANG_MODEL)")
    parser.add_argument("--provider", default=None, help="NatLang provider (sets NATLANG_PROVIDER)")
    parser.add_argument("--profile", default=None, help="NatLang profile (sets NATLANG_PROFILE)")
    parser.add_argument("--timeout-seconds", type=int, default=600)
    parser.add_argument("--limit", type=int, default=None, help="Optional limit on number of queries (smoke test)")
    args = parser.parse_args()

    natlang_bin = os.environ.get("NATLANG_BIN") or shutil.which("natlang")
    if not natlang_bin:
        raise FileNotFoundError("Could not locate `natlang` CLI on PATH or NATLANG_BIN.")

    executor_env: dict[str, str] = {}
    if args.server:
        executor_env["NATLANG_SERVER"] = args.server
    if args.model:
        executor_env["NATLANG_MODEL"] = args.model
    if args.provider:
        executor_env["NATLANG_PROVIDER"] = args.provider
    if args.profile:
        executor_env["NATLANG_PROFILE"] = args.profile

    executor_meta = {
        "server": args.server or os.environ.get("NATLANG_SERVER"),
        "model": args.model or os.environ.get("NATLANG_MODEL"),
        "provider": args.provider or os.environ.get("NATLANG_PROVIDER"),
        "profile": args.profile or os.environ.get("NATLANG_PROFILE"),
    }

    modes = ["cold", "warm"] if args.mode == "both" else [args.mode]
    summaries: dict[str, Any] = {}
    for m in modes:
        receipt = run_mode(
            program_dir=args.program_dir,
            data_dir=args.data_dir,
            context_len=args.context_len,
            mode=m,
            out_dir=args.out_dir,
            natlang_bin=natlang_bin,
            executor_env=executor_env,
            executor_meta=executor_meta,
            timeout_seconds=args.timeout_seconds,
            limit=args.limit,
        )
        summaries[m] = receipt["summary"]

    print(json.dumps(summaries, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
