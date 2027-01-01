#!/usr/bin/env python3
"""Controlled 3-Arm Held-Out Memory Benchmark on a Local Open-Weights Backbone (LFM3).

Bridges NatLang Evolve policy execution and in-model Shared Graded Lattice Position-Memory v4.6
by comparing three controlled arms on the exact same open-weights local model, held-out domain
(SQL or long-document counting), sampling law, and verifier:

  - Arm A (`no_memory`):              local open-weights model, empty domain, no text notes, no lattice memory
  - Arm B (`text_notes`):             local open-weights model + living domain text notes (BM25 / text KB)
  - Arm C (`in_model_lattice_memory`): local open-weights model with in-model Shared Graded Lattice
                                      Position-Memory v4.6 loaded directly into the model layers

Computes paired head-to-head deltas (McNemar exact p-value) and records full provenance
(git SHA, dirty state, backbone identity, position-memory artifact hash, notes-store snapshot).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Mapping, Sequence

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

from eval_public_10x_benchmark import (  # noqa: E402
    BENCHMARK_SERIES_VERSION,
    UNFAIR_OR_UNSOLVABLE_TASKS,
    collect_eval_provenance,
)

DEFAULT_LFM3_BACKBONE = "LiquidAI/LFM3-1.7B"
SUPPORTED_MEMORY_SUITES: dict[str, dict[str, str]] = {
    "bird_sql_dev": {
        "domain": "data-analytics",
        "domain_dir": "domains/data-analytics",
        "description": "SQL schema + multi-table analytical queries (BIRD dev held-out)",
    },
    "oolong_synth_test": {
        "domain": "knowledge-operations",
        "domain_dir": "domains/knowledge-operations",
        "description": "Long-document counting and aggregation (OOLONG-synth held-out)",
    },
}


def exact_mcnemar_pvalue(b: int, c: int) -> float:
    """Two-sided exact binomial McNemar p-value for discordant pairs (b = A pass / B fail, c = A fail / B pass)."""
    n = int(b) + int(c)
    if n <= 0:
        return 1.0
    k = min(int(b), int(c))
    tail = sum(math.comb(n, i) for i in range(0, k + 1)) / float(2 ** n)
    return float(min(1.0, 2.0 * tail))


def compute_paired_arm_comparison(
    arm_a_tasks: Mapping[str, bool],
    arm_b_tasks: Mapping[str, bool],
) -> dict[str, Any]:
    """Compare two arms over their shared held-out task IDs with paired McNemar statistics."""
    shared = sorted(set(arm_a_tasks.keys()) & set(arm_b_tasks.keys()))
    both_pass = 0
    both_fail = 0
    only_a = 0
    only_b = 0
    for tid in shared:
        pa = bool(arm_a_tasks[tid])
        pb = bool(arm_b_tasks[tid])
        if pa and pb:
            both_pass += 1
        elif pa and not pb:
            only_a += 1
        elif pb and not pa:
            only_b += 1
        else:
            both_fail += 1
    n = len(shared)
    pass_a = both_pass + only_a
    pass_b = both_pass + only_b
    return {
        "shared_tasks": n,
        "arm_a_passed": pass_a,
        "arm_b_passed": pass_b,
        "arm_a_rate": round(pass_a / n, 4) if n else 0.0,
        "arm_b_rate": round(pass_b / n, 4) if n else 0.0,
        "delta_passed": pass_b - pass_a,
        "delta_rate": round((pass_b - pass_a) / n, 4) if n else 0.0,
        "both_pass": both_pass,
        "both_fail": both_fail,
        "only_arm_a": only_a,
        "only_arm_b": only_b,
        "mcnemar_exact_p": round(exact_mcnemar_pvalue(only_a, only_b), 6),
    }


def hash_artifact_dir(path: Path | None) -> dict[str, Any] | None:
    """Compute a lightweight manifest hash for an in-model position-memory artifact directory."""
    if path is None or not path.exists():
        return None
    if path.is_file():
        h = hashlib.sha256(path.read_bytes()).hexdigest()[:24]
        return {"path": str(path), "kind": "file", "bytes": path.stat().st_size, "sha256_prefix": h}
    h = hashlib.sha256()
    files = 0
    total_bytes = 0
    for f in sorted(p for p in path.rglob("*") if p.is_file()):
        rel = str(f.relative_to(path))
        st = f.stat()
        h.update(f"{rel}:{st.st_size}".encode("utf-8"))
        files += 1
        total_bytes += st.st_size
    return {
        "path": str(path),
        "kind": "directory",
        "files": files,
        "bytes": total_bytes,
        "manifest_sha256_prefix": h.hexdigest()[:24],
    }


def build_three_arm_plan(
    *,
    suite: str,
    benchmark_root: Path,
    out_dir: Path,
    backbone: str,
    base_server_url: str,
    lattice_server_url: str,
    position_memory_dir: Path | None,
    max_tasks: int = 40,
    max_turns: int = 24,
    max_seconds: int = 90,
    concurrency: int = 2,
    include_quarantined: bool = False,
) -> dict[str, Any]:
    """Build the reproducible 3-arm held-out evaluation plan and CLI commands."""
    if suite not in SUPPORTED_MEMORY_SUITES:
        raise ValueError(f"Unsupported suite {suite!r}; choose one of {sorted(SUPPORTED_MEMORY_SUITES)}")
    meta = SUPPORTED_MEMORY_SUITES[suite]
    domain_dir = (REPO / meta["domain_dir"]).resolve()

    common_flags = [
        sys.executable,
        str(HERE / "eval_public_10x_benchmark.py"),
        "run-arm",
        "--suite-dir",
        str(benchmark_root),
        "--suites",
        suite,
        "--fast-pulse",
        "--pulse-per-suite",
        str(int(max_tasks)),
        "--max-seconds",
        str(int(max_seconds)),
        "--suite-workers",
        "1",
        "--task-concurrency",
        str(int(concurrency)),
        "--model",
        backbone,
    ]
    if include_quarantined:
        common_flags.append("--include-quarantined")

    arms = [
        {
            "arm_id": "arm_a_no_memory",
            "label": "No memory (local open-weights baseline)",
            "server_url": base_server_url,
            "memory_mode": "none",
            "cmd": [
                *common_flags,
                "--arm",
                f"lfm3-{suite}-arm-a-no-memory",
                "--out-dir",
                str(out_dir / "arm_a_no_memory"),
                "--server",
                base_server_url,
                "--empty-domain",
            ],
        },
        {
            "arm_id": "arm_b_text_notes",
            "label": "Text notes (living domain KB / BM25 retrieval)",
            "server_url": base_server_url,
            "memory_mode": "text_notes",
            "cmd": [
                *common_flags,
                "--arm",
                f"lfm3-{suite}-arm-b-text-notes",
                "--out-dir",
                str(out_dir / "arm_b_text_notes"),
                "--server",
                base_server_url,
                "--strip-adaptation",
                "--no-neuralese-server",
            ],
        },
        {
            "arm_id": "arm_c_in_model_lattice_memory",
            "label": "In-model Shared Graded Lattice Position-Memory v4.6",
            "server_url": lattice_server_url,
            "memory_mode": "in_model_lattice_v4_6",
            "position_memory_dir": str(position_memory_dir) if position_memory_dir else None,
            "cmd": [
                *common_flags,
                "--arm",
                f"lfm3-{suite}-arm-c-in-model-lattice",
                "--out-dir",
                str(out_dir / "arm_c_in_model_lattice_memory"),
                "--server",
                lattice_server_url,
                "--empty-domain",
            ],
        },
    ]

    provenance = collect_eval_provenance(
        domains_dir=domain_dir.parent,
        include_quarantined=include_quarantined,
    )
    provenance["backbone"] = backbone
    provenance["suite"] = suite
    provenance["position_memory_artifact"] = hash_artifact_dir(position_memory_dir)

    return {
        "schema": "natlang.local-lfm3-three-arm-memory-eval/1",
        "created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "benchmark_series_version": BENCHMARK_SERIES_VERSION,
        "quarantined_tasks_excluded": sorted(UNFAIR_OR_UNSOLVABLE_TASKS.keys()) if not include_quarantined else [],
        "suite": suite,
        "domain": meta["domain"],
        "description": meta["description"],
        "backbone": backbone,
        "arms": arms,
        "provenance": provenance,
    }


def _load_arm_task_passes(arm_dir: Path) -> tuple[dict[str, bool], dict[str, Any]]:
    summary_path = arm_dir / "arm_summary.json"
    if not summary_path.is_file():
        return {}, {}
    summary = json.loads(summary_path.read_text(encoding="utf-8"))
    passes: dict[str, bool] = {}
    for row in summary.get("tasks") or []:
        tid = str(row.get("task_id") or "").strip()
        if tid:
            passes[tid] = bool(row.get("passed"))
    if not passes and isinstance(summary.get("suites"), dict):
        for suite_info in summary["suites"].values():
            if not isinstance(suite_info, dict):
                continue
            per_task = suite_info.get("per_task")
            if isinstance(per_task, dict):
                for tid, passed in per_task.items():
                    if str(tid).strip():
                        passes[str(tid).strip()] = bool(passed)
    return passes, summary


def main(argv: Sequence[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="3-arm local open-weights LFM3 memory held-out benchmark")
    p.add_argument("--suite", default="bird_sql_dev", choices=sorted(SUPPORTED_MEMORY_SUITES.keys()))
    p.add_argument("--benchmark-root", type=Path, default=Path.home() / "data" / "public-10x-benchmark-20261220")
    p.add_argument("--out-dir", type=Path, default=Path("/tmp/lfm3-three-arm-memory-eval"))
    p.add_argument("--backbone", default=DEFAULT_LFM3_BACKBONE)
    p.add_argument("--base-server-url", default="http://127.0.0.1:18810/v1", help="OpenAI-compatible server for Arms A & B (no in-model lattice)")
    p.add_argument("--lattice-server-url", default="http://127.0.0.1:18811/v1", help="Local native/llama-server/SGLang server with in-model Lattice v4.6 loaded for Arm C")
    p.add_argument("--position-memory-dir", type=Path, default=None, help="Path to trained Lattice Position-Memory v4.6 artifact loaded by Arm C")
    p.add_argument("--max-tasks", type=int, default=40)
    p.add_argument("--max-turns", type=int, default=24)
    p.add_argument("--max-seconds", type=int, default=90)
    p.add_argument("--concurrency", type=int, default=2)
    p.add_argument("--include-quarantined", action="store_true")
    p.add_argument("--dry-run-plan", action="store_true", help="Emit the 3-arm execution plan and provenance JSON without running servers")
    args = p.parse_args(argv)

    plan = build_three_arm_plan(
        suite=args.suite,
        benchmark_root=args.benchmark_root,
        out_dir=args.out_dir,
        backbone=args.backbone,
        base_server_url=args.base_server_url,
        lattice_server_url=args.lattice_server_url,
        position_memory_dir=args.position_memory_dir,
        max_tasks=args.max_tasks,
        max_turns=args.max_turns,
        max_seconds=args.max_seconds,
        concurrency=args.concurrency,
        include_quarantined=bool(args.include_quarantined),
    )

    args.out_dir.mkdir(parents=True, exist_ok=True)
    if args.dry_run_plan:
        (args.out_dir / "three_arm_plan.json").write_text(json.dumps(plan, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(plan, indent=2))
        return 0

    arm_passes: dict[str, dict[str, bool]] = {}
    arm_summaries: dict[str, Any] = {}
    for arm in plan["arms"]:
        arm_id = arm["arm_id"]
        arm_out = args.out_dir / arm_id
        arm_out.mkdir(parents=True, exist_ok=True)
        proc = subprocess.run(arm["cmd"], capture_output=False, text=True)
        passes, summary = _load_arm_task_passes(arm_out)
        arm_passes[arm_id] = passes
        arm_summaries[arm_id] = {
            "exit_code": int(proc.returncode),
            "passed": sum(1 for v in passes.values() if v),
            "total": len(passes),
            "pass_rate": round(sum(1 for v in passes.values() if v) / max(1, len(passes)), 4),
            "summary_path": str(arm_out / "arm_summary.json"),
            "provenance": summary.get("provenance"),
        }

    comparisons = {
        "text_notes_vs_no_memory": compute_paired_arm_comparison(
            arm_passes.get("arm_a_no_memory", {}),
            arm_passes.get("arm_b_text_notes", {}),
        ),
        "in_model_lattice_vs_no_memory": compute_paired_arm_comparison(
            arm_passes.get("arm_a_no_memory", {}),
            arm_passes.get("arm_c_in_model_lattice_memory", {}),
        ),
        "in_model_lattice_vs_text_notes": compute_paired_arm_comparison(
            arm_passes.get("arm_b_text_notes", {}),
            arm_passes.get("arm_c_in_model_lattice_memory", {}),
        ),
    }

    report = {
        **plan,
        "results": arm_summaries,
        "paired_comparisons": comparisons,
    }
    report_path = args.out_dir / "three_arm_summary.json"
    report_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
