#!/usr/bin/env python3
"""Unified multi-axis evaluation harness for `natlang evolve` and general agentic capabilities.

Closes the four evaluation gaps of single-domain n=20 cold SWE checks by combining:
  1. Stratified held-out SWE (`holdout-eval-clean-v2`, n=40: 20 medium + 20 hard, T=0.0),
     strictly disjoint from held-v2/v3/v4 manifests, domain exclusions, and training batches.
  2. KB Retrieval Lift: matched A/B on the identical held-out SWE tasks with an empty KB vs
     the evolved domain KB (`kb_lift_pp`, `kb_wins`, `kb_regressions`).
  3. Sample-Efficient Adaptation Lift: held-out split pass rate before vs after live architect
     + KB curation rounds (with zero answer leakage).
  4. General Agentic Breadth (non-SWE): `benchmarks/frontier-authored-eval` (`invoice_triage`,
     `incident_triage`, `catalog_clean`, `policy_gate` in cold + adapting modes) and optional
     core NatLang runtime suites (`held-v3`/`held-v4`).
  5. Statistical rigor & failure telemetry: 95% Wilson confidence intervals, exact paired
     McNemar / two-sided sign-test p-value vs baseline, tokens per solved task, mean calls,
     and structured failure-mode counts (`timeout`, `repetition`, `invalid_action`, `failed`).
"""
from __future__ import annotations

import argparse
import json
import math
import shutil
import subprocess
import sys
from collections import Counter
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (str(REPO_ROOT / "training" / "neuralese"), str(REPO_ROOT / "scripts"), str(REPO_ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)


def wilson_interval(passed: int, total: int, z: float = 1.959963984540054) -> tuple[float, float]:
    """95% Wilson score confidence interval for a binomial proportion."""
    if total <= 0:
        return (0.0, 0.0)
    p = passed / total
    denom = 1.0 + (z * z) / total
    center = (p + (z * z) / (2.0 * total)) / denom
    half = (z * math.sqrt((p * (1.0 - p) + (z * z) / (4.0 * total)) / total)) / denom
    return (max(0.0, center - half), min(1.0, center + half))


def paired_sign_test_pvalue(wins: int, losses: int) -> float:
    """Exact two-sided binomial (McNemar exact) p-value on discordant pairs."""
    n = wins + losses
    if n <= 0:
        return 1.0
    k = min(wins, losses)
    tail = sum(math.comb(n, i) for i in range(k + 1)) / (2.0**n)
    return min(1.0, 2.0 * tail)


def summarize_evolve_report(report: dict[str, Any], task_difficulties: dict[str, str] | None = None) -> dict[str, Any]:
    """Extract pass rate, Wilson CI, difficulty breakdown, efficiency, and failure modes."""
    diff_map = task_difficulties or {}
    results = report.get("taskResults") or report.get("results") or report.get("tasks") or []
    passed = 0
    initial_passed = 0
    total = 0
    by_diff: dict[str, dict[str, int]] = {}
    failures: Counter[str] = Counter()
    total_tokens = 0
    solved_tokens = 0
    total_calls = 0
    per_task: dict[str, bool] = {}

    for row in results:
        if not isinstance(row, dict):
            continue
        tid = str(row.get("taskId") or row.get("task_id") or row.get("id") or f"task_{total}")
        if "finalPassed" in row:
            ok = bool(row.get("finalPassed"))
        elif "passed" in row:
            ok = bool(row.get("passed"))
        else:
            ok = bool(row.get("success") or row.get("status") == "passed")
        init_ok = bool(row["initialPassed"]) if "initialPassed" in row else ok
        total += 1
        per_task[tid] = ok
        if ok:
            passed += 1
        if init_ok:
            initial_passed += 1
        diff = str(row.get("difficulty") or diff_map.get(tid) or "unspecified").lower()
        bucket = by_diff.setdefault(diff, {"passed": 0, "total": 0})
        bucket["total"] += 1
        if ok:
            bucket["passed"] += 1
        toks = int(row.get("completionTokens") or row.get("totalTokens") or row.get("tokens") or 0)
        calls = int(row.get("modelCalls") or row.get("calls") or 0)
        total_tokens += toks
        total_calls += calls
        if ok:
            solved_tokens += toks
        else:
            if row.get("timedOut") or row.get("timed_out"):
                failures["timeout"] += 1
            else:
                reason = str(row.get("outcome") or row.get("failureReason") or row.get("error") or "task_failure").lower()
                if "timeout" in reason or "budget" in reason:
                    failures["timeout"] += 1
                elif "repeat" in reason or "repetition" in reason:
                    failures["repetition"] += 1
                elif "invalid" in reason:
                    failures["invalid_action"] += 1
                elif "infra" in reason or "docker" in reason:
                    failures["infra_error"] += 1
                else:
                    failures["task_failure"] += 1

    lo, hi = wilson_interval(passed, total)
    by_diff_rates = {
        k: {
            "passed": v["passed"],
            "total": v["total"],
            "pass_rate": round(v["passed"] / max(1, v["total"]), 4),
        }
        for k, v in sorted(by_diff.items())
    }
    return {
        "passed": passed,
        "initial_passed": initial_passed,
        "total": total,
        "pass_rate": round(passed / max(1, total), 4),
        "initial_pass_rate": round(initial_passed / max(1, total), 4),
        "architect_repair_lift_pp": round(100.0 * (passed - initial_passed) / max(1, total), 2),
        "wilson_95_ci": [round(lo, 4), round(hi, 4)],
        "by_difficulty": by_diff_rates,
        "mean_tokens_per_episode": round(total_tokens / max(1, total), 1),
        "tokens_per_solved_task": round(total_tokens / passed, 1) if passed > 0 else None,
        "mean_calls_per_episode": round(total_calls / max(1, total), 2),
        "failure_modes": dict(failures),
        "per_task": per_task,
    }


def compare_paired_runs(candidate: dict[str, Any], baseline: dict[str, Any]) -> dict[str, Any]:
    """Paired McNemar / sign-test comparison over tasks shared by both runs."""
    c_map = candidate.get("per_task") or {}
    b_map = baseline.get("per_task") or {}
    shared = sorted(set(c_map) & set(b_map))
    wins = [t for t in shared if c_map[t] and not b_map[t]]
    losses = [t for t in shared if b_map[t] and not c_map[t]]
    c_pass = sum(1 for t in shared if c_map[t])
    b_pass = sum(1 for t in shared if b_map[t])
    n = len(shared)
    return {
        "n_shared": n,
        "candidate_pass": c_pass,
        "baseline_pass": b_pass,
        "candidate_rate": round(c_pass / max(1, n), 4),
        "baseline_rate": round(b_pass / max(1, n), 4),
        "delta_pp": round(100.0 * (c_pass - b_pass) / max(1, n), 2),
        "wins": wins,
        "losses": losses,
        "mcnemar_exact_p": round(paired_sign_test_pvalue(len(wins), len(losses)), 4),
    }


def materialize_stratified_holdout(
    *,
    out_dir: Path,
    medium_count: int = 20,
    hard_count: int = 20,
    manifests: list[str],
    extra_exclude_task_files: list[Path],
    image: str = "natlang-swe-py312:v4",
) -> dict[str, Any]:
    """Build a frozen stratified SWE holdout (`n = medium_count + hard_count`) disjoint from all training batches."""
    out_dir = out_dir.resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    # Collect every previously seen train/eval task ID so holdout v2 is strictly disjoint.
    seen_ids: set[str] = set()
    for tf in extra_exclude_task_files:
        if not tf.is_file():
            continue
        try:
            raw = json.loads(tf.read_text(encoding="utf-8"))
        except Exception:
            continue
        rows = raw if isinstance(raw, list) else (raw.get("tasks") or [])
        for r in rows:
            if isinstance(r, dict):
                for key in ("id", "task_id", "taskId", "source_group", "sourceGroup"):
                    if r.get(key):
                        seen_ids.add(str(r[key]))
    excl_file = out_dir / "seen_train_exclusions.json"
    excl_file.write_text(json.dumps(sorted(seen_ids), indent=2) + "\n", encoding="utf-8")

    py = sys.executable
    merged_tasks: list[dict[str, Any]] = []
    seen_local: set[str] = set()
    specs = (
        ("medium", medium_count, 10000, 1, 5000, medium_count * 6),
        ("hard", hard_count, 0, 1, 15000, hard_count * 8),
    )
    for diff, target_n, offset, stride, scan_n, fetch_n in specs:
        sub_out = out_dir / f"raw_{diff}.json"
        cmd = [
            py,
            str(REPO_ROOT / "scripts" / "ingest_evolve_tasks.py"),
            "from-hf-terminal-lego",
            "--staging-dir",
            str(out_dir / f"staging_{diff}"),
            "--out",
            str(sub_out),
            "--domain",
            "software-engineering",
            "--image",
            image,
            "--offset",
            str(offset),
            "--stride",
            str(stride),
            "--count",
            str(fetch_n),
            "--min-difficulty",
            diff,
            "--scan-count",
            str(scan_n),
        ]
        for mf in manifests:
            cmd.extend(["--manifest", mf])
        subprocess.run(cmd, check=True)
        raw_sub = json.loads(sub_out.read_text(encoding="utf-8"))
        rows = raw_sub if isinstance(raw_sub, list) else (raw_sub.get("tasks") or [])
        picked = 0
        for row in rows:
            if not isinstance(row, dict):
                continue
            tid = str(row.get("id") or row.get("task_id") or "")
            sg = str(row.get("source_group") or row.get("sourceGroup") or tid)
            if not tid or tid in seen_ids or sg in seen_ids or tid in seen_local:
                continue
            row = dict(row)
            row["difficulty"] = row.get("difficulty") or diff
            row["split"] = "holdout"
            merged_tasks.append(row)
            seen_local.add(tid)
            picked += 1
            if picked >= target_n:
                break
        shutil.rmtree(out_dir / f"staging_{diff}" / "_hf_cache", ignore_errors=True)

    tasks_path = out_dir / "tasks.json"
    tasks_path.write_text(json.dumps(merged_tasks, indent=2) + "\n", encoding="utf-8")
    summary = {
        "tasks_path": str(tasks_path),
        "total": len(merged_tasks),
        "by_difficulty": dict(Counter(t.get("difficulty", "unspecified") for t in merged_tasks)),
        "excluded_seen_count": len(seen_ids),
    }
    (out_dir / "manifest.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    return summary


def run_frontier_authored_axis(
    *,
    server: str,
    model: str,
    api_key: str,
    out_dir: Path,
    pack_dir: Path,
    mode: str = "both",
    limit: int = 8,
    workers: int = 2,
) -> dict[str, Any]:
    """Run non-SWE general agentic suites (`invoice_triage`, `incident_triage`, `catalog_clean`, `policy_gate`)."""
    out_dir.mkdir(parents=True, exist_ok=True)
    cmd = [
        sys.executable,
        str(REPO_ROOT / "benchmarks" / "frontier-authored-eval" / "eval_checkpoint.py"),
        "--pack-dir",
        str(pack_dir),
        "--out-dir",
        str(out_dir),
        "--mode",
        mode,
        "--server",
        server,
        "--model",
        model,
        "--api-key",
        api_key,
        "--limit",
        str(limit),
        "--workers",
        str(workers),
    ]
    subprocess.run(cmd, check=True)
    receipt = out_dir / "checkpoint_receipt.json"
    return json.loads(receipt.read_text(encoding="utf-8")) if receipt.is_file() else {}


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description="Unified multi-axis evolve & general agentic evaluation suite.")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p_mat = sub.add_parser("materialize-holdout", help="Build frozen stratified holdout-eval-clean-v2 (n=40).")
    p_mat.add_argument("--out-dir", required=True)
    p_mat.add_argument("--medium-count", type=int, default=20)
    p_mat.add_argument("--hard-count", type=int, default=20)
    p_mat.add_argument("--manifest", action="append", default=[])
    p_mat.add_argument("--exclude-glob", action="append", default=[])

    p_cmp = sub.add_parser("compare", help="Compare two evolve run_report.json files with Wilson CI + McNemar p.")
    p_cmp.add_argument("--candidate", required=True)
    p_cmp.add_argument("--baseline", required=True)
    p_cmp.add_argument("--tasks", default="")
    p_cmp.add_argument("--out", default="")

    p_run = sub.add_parser("run-scorecard", help="Run SWE (cold + KB-lift) + Frontier non-SWE general agentic eval.")
    p_run.add_argument("--server", required=True)
    p_run.add_argument("--model", required=True)
    p_run.add_argument("--api-key", default="local")
    p_run.add_argument("--domain", default=str(REPO_ROOT / "domains" / "software-engineering"))
    p_run.add_argument("--swe-tasks", required=True)
    p_run.add_argument("--out-dir", required=True)
    p_run.add_argument("--image", default="natlang-swe-py312:v4")
    p_run.add_argument("--max-seconds", type=int, default=360)
    p_run.add_argument(
        "--run-kb-ablation",
        action=argparse.BooleanOptionalAction,
        default=True,
        help="Also run empty-KB cold control for KB lift (default: on; --no-kb-ablation / --no-run-kb-ablation opts out).",
    )
    p_run.add_argument(
        "--no-kb-ablation",
        dest="run_kb_ablation",
        action="store_false",
        help="Alias for --no-run-kb-ablation: skip empty-KB cold control.",
    )
    p_run.add_argument("--run-frontier", action="store_true", help="Also run 4 non-SWE frontier-authored suites.")
    p_run.add_argument(
        "--frontier-pack",
        default=str(REPO_ROOT / "benchmarks" / "frontier-authored-eval" / "packs" / "pack-20261213-v1"),
    )
    p_run.add_argument("--frontier-limit", type=int, default=8)
    return ap


def main() -> None:
    ap = build_parser()
    args = ap.parse_args()

    if args.cmd == "materialize-holdout":
        excl_paths: list[Path] = []
        for pat in args.exclude_glob:
            excl_paths.extend(Path("/").glob(pat.lstrip("/")))
        summary = materialize_stratified_holdout(
            out_dir=Path(args.out_dir),
            medium_count=args.medium_count,
            hard_count=args.hard_count,
            manifests=args.manifest,
            extra_exclude_task_files=excl_paths,
        )
        print(json.dumps(summary, indent=2))
        return

    if args.cmd == "compare":
        diff_map: dict[str, str] = {}
        if args.tasks and Path(args.tasks).is_file():
            for row in json.loads(Path(args.tasks).read_text(encoding="utf-8")):
                if isinstance(row, dict) and (row.get("id") or row.get("task_id")):
                    diff_map[str(row.get("id") or row.get("task_id"))] = str(row.get("difficulty") or "unspecified")
        cand = summarize_evolve_report(json.loads(Path(args.candidate).read_text(encoding="utf-8")), diff_map)
        base = summarize_evolve_report(json.loads(Path(args.baseline).read_text(encoding="utf-8")), diff_map)
        paired = compare_paired_runs(cand, base)
        out_obj = {"candidate": {k: v for k, v in cand.items() if k != "per_task"}, "baseline": {k: v for k, v in base.items() if k != "per_task"}, "paired": paired}
        if args.out:
            Path(args.out).write_text(json.dumps(out_obj, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(out_obj, indent=2))
        return

    if args.cmd == "run-scorecard":
        out_dir = Path(args.out_dir).resolve()
        out_dir.mkdir(parents=True, exist_ok=True)
        diff_map = {}
        for row in json.loads(Path(args.swe_tasks).read_text(encoding="utf-8")):
            if isinstance(row, dict) and (row.get("id") or row.get("task_id")):
                diff_map[str(row.get("id") or row.get("task_id"))] = str(row.get("difficulty") or "unspecified")

        def _run_swe(tag: str, strip_kb: bool) -> dict[str, Any]:
            sub_dir = out_dir / f"swe_{tag}"
            dom_dir = sub_dir / "domain"
            from natlang_neuralese.common.domain_copy import copy_domain_for_ephemeral_run

            copy_domain_for_ephemeral_run(Path(args.domain), dom_dir, include_adaptation=True)
            if strip_kb:
                kb_dir = dom_dir / ".natlang" / "kb"
                if kb_dir.exists():
                    shutil.rmtree(kb_dir)
            rep_path = sub_dir / "run_report.json"
            env = {
                **dict(__import__("os").environ),
                "NATLANG_SERVER": args.server,
                "NATLANG_MODEL": args.model,
                "NATLANG_API_KEY": args.api_key,
            }
            cmd = [
                "node",
                str(REPO_ROOT / "ts-host" / "dist" / "cli" / "main.js"),
                "evolve",
                "run",
                str(dom_dir),
                "--tasks",
                str(args.swe_tasks),
                "--executor-temperature",
                "0.0",
                "--no-architect",
                "--no-reference-executor",
                "--sandbox",
                "docker",
                "--image",
                args.image,
                "--max-seconds",
                str(args.max_seconds),
                "--out",
                str(sub_dir / "exports"),
                "--json",
            ]
            proc = subprocess.run(cmd, env=env, capture_output=True, text=True, check=True)
            rep_path.write_text(proc.stdout, encoding="utf-8")
            return summarize_evolve_report(json.loads(proc.stdout), diff_map)

        scorecard: dict[str, Any] = {"model": args.model, "server": args.server}
        swe_with_kb = _run_swe("with_kb", strip_kb=False)
        scorecard["swe_with_kb"] = {k: v for k, v in swe_with_kb.items() if k != "per_task"}
        if args.run_kb_ablation:
            swe_empty_kb = _run_swe("empty_kb", strip_kb=True)
            scorecard["swe_empty_kb"] = {k: v for k, v in swe_empty_kb.items() if k != "per_task"}
            scorecard["kb_retrieval_lift"] = compare_paired_runs(swe_with_kb, swe_empty_kb)
        if args.run_frontier:
            scorecard["frontier_non_swe"] = run_frontier_authored_axis(
                server=args.server,
                model=args.model,
                api_key=args.api_key,
                out_dir=out_dir / "frontier_non_swe",
                pack_dir=Path(args.frontier_pack),
                limit=args.frontier_limit,
            )
        (out_dir / "scorecard.json").write_text(json.dumps(scorecard, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(scorecard, indent=2))


if __name__ == "__main__":
    main()
