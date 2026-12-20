#!/usr/bin/env python3
"""Run and score the Public 10x Externalization Benchmark Suite across experimental arms.

Subcommands:
  run-arm    Execute one experimental arm (`cold_base`, `living_codebase`, `full_externalized`,
             `ref_10x`) across any subset (or all 6) of the materialized suites against any
             OpenAI-compatible server using `node ts-host/dist/cli/main.js evolve run`.
  scorecard  Aggregate completed arm directories into publication-grade `scorecard.json` and
             `scorecard.md` with per-benchmark pass rates, timeouts/errors, Coding & Knowledge Work
             aggregates, exact two-sided McNemar p-values, 10x Gap Closed (%), and `matched_or_beat_10x`.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (str(REPO_ROOT / "scripts" / "neuralese_data"), str(REPO_ROOT / "scripts")):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from eval_evolve_agentic_suite import paired_sign_test_pvalue, summarize_evolve_report, wilson_interval  # noqa: E402
from ingest_public_10x_benchmarks import ALL_SUITES, CODING_SUITES, KNOWLEDGE_SUITES  # noqa: E402
from launch_evolve_local_adapted import find_dev_node_bin  # noqa: E402

SUITE_DEFAULT_DOMAIN: dict[str, str] = {
    "terminal_bench_2_1": "software-engineering",
    "bigcodebench_hard": "software-engineering",
    "aider_polyglot": "software-engineering",
    "bird_sql_dev": "data-analytics",
    "oolong_synth_test": "knowledge-operations",
    "contractnli_scifact_test": "legal-evidence",
}

SUITE_CATEGORY: dict[str, str] = {
    **{s: "coding" for s in CODING_SUITES},
    **{s: "knowledge_work" for s in KNOWLEDGE_SUITES},
}


def _save_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def _utc_timestamp() -> str:
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _prepare_work_domain(
    *,
    work_domain: Path,
    domain_name: str,
    domains_dir: Path,
    empty_domain: bool,
    strip_adaptation: bool,
) -> None:
    if work_domain.exists():
        shutil.rmtree(work_domain)
    if empty_domain:
        work_domain.mkdir(parents=True, exist_ok=True)
        (work_domain / "kernel").mkdir(parents=True, exist_ok=True)
        (work_domain / "packages").mkdir(parents=True, exist_ok=True)
        _save_json(
            work_domain / "natlang.json",
            {
                "schema": "natlang.package/v2",
                "name": f"domain-{domain_name}-cold-empty",
                "version": "0.1.0",
                "description": f"Empty cold-base control domain for {domain_name}",
                "include": ["kernel", "packages"],
                "domainPackage": {
                    "domain": domain_name,
                    "provides": [],
                },
            },
        )
        return

    src_domain = domains_dir / domain_name
    if not src_domain.is_dir():
        raise FileNotFoundError(f"Living domain directory not found: {src_domain}")
    from natlang_neuralese.common.domain_copy import copy_domain_for_ephemeral_run

    copy_domain_for_ephemeral_run(src_domain, work_domain, include_adaptation=not strip_adaptation)
    if strip_adaptation:
        for sub in ("weights", "compiled", "hkb", "meta-bank"):
            target = work_domain / ".natlang" / sub
            if target.is_symlink() or target.is_file():
                target.unlink()
            elif target.exists():
                shutil.rmtree(target)
        for pkg_dir in (work_domain / "packages").glob("*"):
            for sub in ("weights", "compiled", "hkb", "meta-bank"):
                target = pkg_dir / ".natlang" / sub
                if target.is_symlink() or target.is_file():
                    target.unlink()
                elif target.exists():
                    shutil.rmtree(target)


def build_evolve_eval_command(
    *,
    node_bin: str,
    work_domain: Path,
    tasks_path: Path,
    out_dir: Path,
    max_seconds: int | None = None,
    compile_site_url: str | None = None,
    weights: str | None = None,
    decision_head: str | None = None,
    exclusions: Path | None = None,
) -> list[str]:
    cmd = [
        node_bin,
        str(REPO_ROOT / "ts-host" / "dist" / "cli" / "main.js"),
        "evolve",
        "run",
        str(work_domain),
        "--tasks",
        str(tasks_path),
        "--no-architect",
        "--no-reference-executor",
        "--executor-temperature",
        "0.0",
        "--call-store",
        str(out_dir / "calls"),
        "--out",
        str(out_dir / "exports"),
        "--json",
    ]
    if max_seconds is not None and max_seconds > 0:
        cmd.extend(["--max-seconds", str(max_seconds)])
    if compile_site_url:
        cmd.extend(["--compile-site-url", compile_site_url])
    if weights:
        cmd.extend(["--weights", str(Path(weights).expanduser().resolve())])
    if decision_head:
        cmd.extend(["--decision-head", decision_head])
    if exclusions and exclusions.is_file():
        cmd.extend(["--exclusions", str(exclusions.resolve())])
    return cmd


def _extract_suite_metrics(report: dict[str, Any]) -> dict[str, Any]:
    summary = summarize_evolve_report(report)
    failures = summary.get("failure_modes") or {}
    timeouts = int(failures.get("timeout", 0))
    errors = int(failures.get("infra_error", 0)) + int(report.get("criticalFailures") or 0)
    passed = int(summary["passed"])
    total = int(summary["total"])
    rate = passed / total if total > 0 else 0.0
    lo, hi = wilson_interval(passed, total)
    return {
        "passed": passed,
        "total": total,
        "pass_rate": round(rate, 4),
        "pass_pct": round(rate * 100.0, 2),
        "wilson_95_ci": [round(lo, 4), round(hi, 4)],
        "timeouts": timeouts,
        "errors": errors,
        "failure_modes": failures,
        "mean_tokens_per_episode": summary.get("mean_tokens_per_episode", 0.0),
        "mean_calls_per_episode": summary.get("mean_calls_per_episode", 0.0),
        "per_task": summary.get("per_task") or {},
    }


def cmd_run_arm(args: argparse.Namespace) -> int:
    suite_dir = Path(args.suite_dir).expanduser().resolve()
    out_dir = Path(args.out_dir).expanduser().resolve()
    domains_dir = Path(args.domains_dir).expanduser().resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    suites = (
        ALL_SUITES
        if args.suites.strip().lower() == "all"
        else tuple(s.strip() for s in args.suites.split(",") if s.strip())
    )
    node_bin = find_dev_node_bin()
    exclusions = Path(args.exclusions).expanduser().resolve() if args.exclusions else (
        REPO_ROOT / "training" / "public-10x-benchmark-exclusions.json"
    )

    arm_suites: dict[str, Any] = {}
    for suite in suites:
        tasks_src = suite_dir / suite / "tasks.json"
        if not tasks_src.is_file():
            raise FileNotFoundError(f"Materialized tasks.json not found for suite {suite}: {tasks_src}")
        raw_tasks = json.loads(tasks_src.read_text(encoding="utf-8"))
        if not isinstance(raw_tasks, list):
            raise ValueError(f"Expected JSON list in {tasks_src}")
        if args.limit and args.limit > 0:
            raw_tasks = raw_tasks[: args.limit]

        sub_out = out_dir / suite
        sub_out.mkdir(parents=True, exist_ok=True)
        run_tasks_path = sub_out / "tasks_run.json"
        _save_json(run_tasks_path, raw_tasks)

        domain_name = (
            str(raw_tasks[0].get("domain") or SUITE_DEFAULT_DOMAIN.get(suite, "software-engineering"))
            if raw_tasks
            else SUITE_DEFAULT_DOMAIN.get(suite, "software-engineering")
        )
        work_domain = sub_out / "domain_work"
        _prepare_work_domain(
            work_domain=work_domain,
            domain_name=domain_name,
            domains_dir=domains_dir,
            empty_domain=bool(args.empty_domain),
            strip_adaptation=bool(args.strip_adaptation),
        )

        cmd = build_evolve_eval_command(
            node_bin=node_bin,
            work_domain=work_domain,
            tasks_path=run_tasks_path,
            out_dir=sub_out,
            max_seconds=args.max_seconds if args.max_seconds > 0 else None,
            compile_site_url=args.compile_site_url or None,
            weights=args.weights or None,
            decision_head=args.decision_head or None,
            exclusions=exclusions if exclusions.is_file() else None,
        )

        if args.dry_run:
            arm_suites[suite] = {"dry_run": True, "command": cmd, "task_count": len(raw_tasks)}
            continue

        env = {
            **os.environ,
            "NATLANG_SERVER": str(args.server),
            "NATLANG_MODEL": str(args.model),
            "NATLANG_API_KEY": str(args.api_key),
        }
        proc = subprocess.run(cmd, env=env, capture_output=True, text=True, check=False)
        report_path = sub_out / "run_report.json"
        if proc.stderr:
            (sub_out / "stderr.log").write_text(proc.stderr, encoding="utf-8")

        try:
            report_obj = json.loads(proc.stdout)
        except Exception as exc:
            report_obj = {
                "error": f"failed to parse evolve run JSON (rc={proc.returncode}): {exc}",
                "stdout_tail": proc.stdout[-1500:],
                "stderr_tail": proc.stderr[-1500:],
                "results": [],
                "criticalFailures": 1,
            }
        _save_json(report_path, report_obj)
        arm_suites[suite] = {
            "category": SUITE_CATEGORY.get(suite, "other"),
            "domain": domain_name,
            "returncode": proc.returncode,
            "report_path": str(report_path),
            **_extract_suite_metrics(report_obj),
        }

    arm_summary = {
        "schema": "natlang.public-10x-arm-summary/v1",
        "generated_at": _utc_timestamp(),
        "arm": args.arm,
        "server": args.server,
        "model": args.model,
        "empty_domain": bool(args.empty_domain),
        "compile_site_url": args.compile_site_url or None,
        "weights": args.weights or None,
        "suite_dir": str(suite_dir),
        "suites": arm_suites,
    }
    _save_json(out_dir / "arm_summary.json", arm_summary)
    print(json.dumps({k: {mk: mv for mk, mv in v.items() if mk != "per_task"} for k, v in arm_suites.items()}, indent=2))
    return 0


# --------------------------------------------------------------------------- Scorecard & Statistics


def _load_arm_dir(arm_dir: Path | None) -> dict[str, dict[str, Any]]:
    """Load per-suite metrics (`per_task`, `passed`, `total`, `timeouts`, `errors`) from an arm directory."""
    if arm_dir is None:
        return {}
    arm_dir = arm_dir.expanduser().resolve()
    suites_data: dict[str, dict[str, Any]] = {}

    summary_file = arm_dir / "arm_summary.json"
    if summary_file.is_file():
        parsed = json.loads(summary_file.read_text(encoding="utf-8"))
        raw_suites = parsed.get("suites") if isinstance(parsed, dict) else {}
        if isinstance(raw_suites, dict):
            for sname, sdata in raw_suites.items():
                if isinstance(sdata, dict) and "per_task" in sdata:
                    suites_data[sname] = dict(sdata)

    # Also discover `<arm_dir>/<suite>/run_report.json` directly (works even without arm_summary.json).
    for suite in ALL_SUITES:
        if suite in suites_data:
            continue
        rep_path = arm_dir / suite / "run_report.json"
        if rep_path.is_file():
            rep = json.loads(rep_path.read_text(encoding="utf-8"))
            suites_data[suite] = _extract_suite_metrics(rep)

    return suites_data


def compute_mcnemar_pair(cand_per_task: dict[str, bool], base_per_task: dict[str, bool]) -> dict[str, Any]:
    shared = sorted(set(cand_per_task.keys()) & set(base_per_task.keys()))
    wins = sum(1 for tid in shared if cand_per_task[tid] and not base_per_task[tid])
    losses = sum(1 for tid in shared if base_per_task[tid] and not cand_per_task[tid])
    p_val = paired_sign_test_pvalue(wins, losses)
    return {
        "n_shared": len(shared),
        "wins": wins,
        "losses": losses,
        "mcnemar_p": round(p_val, 6),
    }


def compute_gap_closed_pct(cold_rate: float, full_rate: float, ref_rate: float) -> float | None:
    """Compute `(full - cold) / (ref - cold) * 100%`; returns None when `ref == cold`."""
    denom = ref_rate - cold_rate
    if abs(denom) < 1e-12:
        return None
    return round(((full_rate - cold_rate) / denom) * 100.0, 2)


def _aggregate_group_metrics(arm_suites: dict[str, dict[str, Any]], suite_names: tuple[str, ...]) -> dict[str, Any]:
    passed = 0
    total = 0
    timeouts = 0
    errors = 0
    per_task: dict[str, bool] = {}
    for s in suite_names:
        sdata = arm_suites.get(s)
        if not sdata:
            continue
        passed += int(sdata.get("passed", 0))
        total += int(sdata.get("total", 0))
        timeouts += int(sdata.get("timeouts", 0))
        errors += int(sdata.get("errors", 0))
        for tid, ok in (sdata.get("per_task") or {}).items():
            per_task[f"{s}::{tid}"] = bool(ok)
    rate = passed / total if total > 0 else 0.0
    lo, hi = wilson_interval(passed, total)
    return {
        "passed": passed,
        "total": total,
        "pass_rate": round(rate, 4),
        "pass_pct": round(rate * 100.0, 2),
        "wilson_95_ci": [round(lo, 4), round(hi, 4)],
        "timeouts": timeouts,
        "errors": errors,
        "per_task": per_task,
    }


def build_scorecard(
    *,
    cold_base_dir: Path | None = None,
    living_codebase_dir: Path | None = None,
    full_externalized_dir: Path | None = None,
    ref_10x_dir: Path | None = None,
) -> dict[str, Any]:
    arms_raw = {
        "cold_base": _load_arm_dir(cold_base_dir),
        "living_codebase": _load_arm_dir(living_codebase_dir),
        "full_externalized": _load_arm_dir(full_externalized_dir),
        "ref_10x": _load_arm_dir(ref_10x_dir),
    }
    present_suites = [
        s for s in ALL_SUITES if any(s in arm_map for arm_map in arms_raw.values())
    ]

    def _row_for(per_arm_metrics: dict[str, dict[str, Any]]) -> dict[str, Any]:
        row: dict[str, Any] = {"arms": {}}
        for arm_name in ("cold_base", "living_codebase", "full_externalized", "ref_10x"):
            m = per_arm_metrics.get(arm_name)
            if m and m.get("total", 0) > 0:
                row["arms"][arm_name] = {
                    "passed": int(m["passed"]),
                    "total": int(m["total"]),
                    "pass_rate": round(float(m["pass_rate"]), 4),
                    "pass_pct": round(float(m["pass_rate"]) * 100.0, 2),
                    "wilson_95_ci": m.get("wilson_95_ci", list(wilson_interval(int(m["passed"]), int(m["total"])))),
                    "timeouts": int(m.get("timeouts", 0)),
                    "errors": int(m.get("errors", 0)),
                }
            else:
                row["arms"][arm_name] = None

        cold_m = per_arm_metrics.get("cold_base")
        full_m = per_arm_metrics.get("full_externalized")
        ref_m = per_arm_metrics.get("ref_10x")

        mcnemar_full_vs_cold = (
            compute_mcnemar_pair(full_m.get("per_task") or {}, cold_m.get("per_task") or {})
            if (full_m and cold_m and full_m.get("total", 0) > 0 and cold_m.get("total", 0) > 0)
            else None
        )
        mcnemar_full_vs_ref = (
            compute_mcnemar_pair(full_m.get("per_task") or {}, ref_m.get("per_task") or {})
            if (full_m and ref_m and full_m.get("total", 0) > 0 and ref_m.get("total", 0) > 0)
            else None
        )

        gap_closed = None
        matched_or_beat = None
        if full_m and ref_m and full_m.get("total", 0) > 0 and ref_m.get("total", 0) > 0:
            full_r = float(full_m["passed"]) / float(full_m["total"])
            ref_r = float(ref_m["passed"]) / float(ref_m["total"])
            matched_or_beat = full_r >= ref_r - 1e-12
            if cold_m and cold_m.get("total", 0) > 0:
                cold_r = float(cold_m["passed"]) / float(cold_m["total"])
                gap_closed = compute_gap_closed_pct(cold_r, full_r, ref_r)

        row["comparisons"] = {
            "full_vs_cold": mcnemar_full_vs_cold,
            "full_vs_ref_10x": mcnemar_full_vs_ref,
            "gap_closed_pct": gap_closed,
            "matched_or_beat_10x": matched_or_beat,
        }
        return row

    per_benchmark: dict[str, Any] = {}
    for s in present_suites:
        per_arm = {arm: arms_raw[arm].get(s) for arm in arms_raw}
        entry = _row_for({k: v for k, v in per_arm.items() if v is not None})
        entry["category"] = SUITE_CATEGORY.get(s, "other")
        entry["domain"] = SUITE_DEFAULT_DOMAIN.get(s, "unknown")
        per_benchmark[s] = entry

    coding_present = tuple(s for s in CODING_SUITES if s in present_suites)
    kw_present = tuple(s for s in KNOWLEDGE_SUITES if s in present_suites)
    all_present = tuple(present_suites)

    aggregates = {
        "coding": _row_for({arm: _aggregate_group_metrics(arms_raw[arm], coding_present) for arm in arms_raw}),
        "knowledge_work": _row_for({arm: _aggregate_group_metrics(arms_raw[arm], kw_present) for arm in arms_raw}),
        "overall": _row_for({arm: _aggregate_group_metrics(arms_raw[arm], all_present) for arm in arms_raw}),
    }

    return {
        "schema": "natlang.public-10x-scorecard/v1",
        "generated_at": _utc_timestamp(),
        "arm_dirs": {
            "cold_base": str(cold_base_dir.resolve()) if cold_base_dir else None,
            "living_codebase": str(living_codebase_dir.resolve()) if living_codebase_dir else None,
            "full_externalized": str(full_externalized_dir.resolve()) if full_externalized_dir else None,
            "ref_10x": str(ref_10x_dir.resolve()) if ref_10x_dir else None,
        },
        "benchmarks": per_benchmark,
        "aggregates": aggregates,
    }


def render_scorecard_markdown(scorecard: dict[str, Any]) -> str:
    def _fmt_arm(m: dict[str, Any] | None) -> str:
        if not m:
            return "—"
        te = f" (T={m['timeouts']},E={m['errors']})" if (m.get("timeouts") or m.get("errors")) else ""
        return f"{m['passed']}/{m['total']} ({m['pass_pct']:.1f}%){te}"

    def _fmt_p(comp: dict[str, Any] | None) -> str:
        if not comp:
            return "—"
        return f"{comp['mcnemar_p']:.4f} (+{comp['wins']}/-{comp['losses']})"

    def _fmt_gap(val: float | None) -> str:
        return f"{val:.1f}%" if val is not None else "—"

    def _fmt_beat(val: bool | None) -> str:
        if val is None:
            return "—"
        return "YES" if val else "NO"

    lines = [
        "# Public 10x Externalization Benchmark Scorecard",
        "",
        f"Generated: `{scorecard.get('generated_at', '')}`",
        "",
        "## Per-Benchmark Results",
        "",
        "| Benchmark | Category | Cold Base | Living Codebase | Full Externalized | 10x Ref | McNemar p (Full vs Cold) | McNemar p (Full vs 10x) | 10x Gap Closed | Beat/Match 10x |",
        "|---|---|---:|---:|---:|---:|---:|---:|---:|:---:|",
    ]
    for bname, bdata in scorecard.get("benchmarks", {}).items():
        arms = bdata["arms"]
        comp = bdata["comparisons"]
        lines.append(
            f"| `{bname}` | {bdata['category']} | {_fmt_arm(arms['cold_base'])} | "
            f"{_fmt_arm(arms['living_codebase'])} | {_fmt_arm(arms['full_externalized'])} | "
            f"{_fmt_arm(arms['ref_10x'])} | {_fmt_p(comp['full_vs_cold'])} | "
            f"{_fmt_p(comp['full_vs_ref_10x'])} | {_fmt_gap(comp['gap_closed_pct'])} | "
            f"{_fmt_beat(comp['matched_or_beat_10x'])} |"
        )

    lines.extend(
        [
            "",
            "## Aggregates (Coding, Knowledge Work, Overall)",
            "",
            "| Aggregate | Cold Base | Living Codebase | Full Externalized | 10x Ref | McNemar p (Full vs Cold) | McNemar p (Full vs 10x) | 10x Gap Closed | Beat/Match 10x |",
            "|---|---:|---:|---:|---:|---:|---:|---:|:---:|",
        ]
    )
    for label, key in (("Coding", "coding"), ("Knowledge Work", "knowledge_work"), ("Overall", "overall")):
        adata = scorecard["aggregates"][key]
        arms = adata["arms"]
        comp = adata["comparisons"]
        lines.append(
            f"| **{label}** | {_fmt_arm(arms['cold_base'])} | {_fmt_arm(arms['living_codebase'])} | "
            f"{_fmt_arm(arms['full_externalized'])} | {_fmt_arm(arms['ref_10x'])} | "
            f"{_fmt_p(comp['full_vs_cold'])} | {_fmt_p(comp['full_vs_ref_10x'])} | "
            f"{_fmt_gap(comp['gap_closed_pct'])} | {_fmt_beat(comp['matched_or_beat_10x'])} |"
        )
    lines.append("")
    return "\n".join(lines)


def cmd_scorecard(args: argparse.Namespace) -> int:
    sc = build_scorecard(
        cold_base_dir=Path(args.cold_base) if args.cold_base else None,
        living_codebase_dir=Path(args.living_codebase) if args.living_codebase else None,
        full_externalized_dir=Path(args.full_externalized) if args.full_externalized else None,
        ref_10x_dir=Path(args.ref_10x) if args.ref_10x else None,
    )
    md = render_scorecard_markdown(sc)

    out_dir = Path(args.out_dir).expanduser().resolve() if args.out_dir else None
    json_out = Path(args.out_json).expanduser().resolve() if args.out_json else (out_dir / "scorecard.json" if out_dir else None)
    md_out = Path(args.out_md).expanduser().resolve() if args.out_md else (out_dir / "scorecard.md" if out_dir else None)

    if json_out:
        _save_json(json_out, sc)
    if md_out:
        md_out.parent.mkdir(parents=True, exist_ok=True)
        md_out.write_text(md, encoding="utf-8")

    print(md)
    return 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Run and score the Public 10x Externalization Benchmark Suite.")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p_run = sub.add_parser("run-arm", help="Run one experimental arm over materialized public benchmark suites.")
    p_run.add_argument("--arm", required=True, help="Arm label (e.g. cold_base, living_codebase, full_externalized, ref_10x)")
    p_run.add_argument("--suite-dir", required=True, help="Materialized benchmark suite root directory")
    p_run.add_argument("--suites", default="all", help=f"Comma-separated suites or 'all' ({','.join(ALL_SUITES)})")
    p_run.add_argument("--server", required=True, help="OpenAI-compatible server base URL")
    p_run.add_argument("--model", required=True, help="Model ID exposed by --server")
    p_run.add_argument("--api-key", default="local", help="API key for --server (default: local)")
    p_run.add_argument("--out-dir", required=True, help="Directory to store arm run_report.json files and arm_summary.json")
    p_run.add_argument("--domains-dir", default=str(REPO_ROOT / "domains"), help="Root directory containing living domain workspaces")
    p_run.add_argument("--empty-domain", action="store_true", help="Run against a clean empty domain (for cold_base)")
    p_run.add_argument("--strip-adaptation", action="store_true", help="Strip .natlang/{weights,compiled,hkb} from domain copy")
    p_run.add_argument("--compile-site-url", default="", help="Optional T3 compile-site / Differentiable HKB URL")
    p_run.add_argument("--weights", default="", help="Optional weights/LoRA manifest directory")
    p_run.add_argument("--decision-head", default="", help="Optional compiled decision head path")
    p_run.add_argument("--exclusions", default="", help="Optional exclusions JSON path")
    p_run.add_argument("--max-seconds", type=int, default=360, help="Per-task wall-clock timeout in seconds")
    p_run.add_argument("--limit", type=int, default=0, help="Optional cap on tasks per suite (0 = all)")
    p_run.add_argument("--dry-run", action="store_true", help="Print commands without executing")
    p_run.set_defaults(func=cmd_run_arm)

    p_sc = sub.add_parser("scorecard", help="Aggregate arm directories into scorecard.json and scorecard.md.")
    p_sc.add_argument("--cold-base", default="", help="Completed cold_base arm directory")
    p_sc.add_argument("--living-codebase", default="", help="Completed living_codebase arm directory")
    p_sc.add_argument("--full-externalized", default="", help="Completed full_externalized arm directory")
    p_sc.add_argument("--ref-10x", default="", help="Completed ref_10x arm directory")
    p_sc.add_argument("--out-dir", default="", help="Directory to write scorecard.json and scorecard.md")
    p_sc.add_argument("--out-json", default="", help="Explicit path for scorecard.json")
    p_sc.add_argument("--out-md", default="", help="Explicit path for scorecard.md")
    p_sc.set_defaults(func=cmd_scorecard)

    args = ap.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
