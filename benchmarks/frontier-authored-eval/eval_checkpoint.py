#!/usr/bin/env python3
"""Stage 2: Repeat-execution checkpoint evaluator & failure-taxonomy scorer.

Runs a frozen frontier-authored NatLang pack across held-out `test_fixtures.json` items
(25 items per suite, 100 items total across the 4 suites) in both `cold` (stateless) and
`adapting` (persistent call store + runtime state/specialization) modes against any
OpenAI-compatible model endpoint (local SGLang, llama-server, Tinker proxy), NatLang
provider/profile, or scripted mock runner.

Produces a full provenance `checkpoint_receipt.json` with:
- Per-suite and overall pass rate, verifier rejection rate, silent-failure rate
- Latency p50/p95, tokens/item, model calls/item, escalation rate
- Early-half vs. late-half pass rate and latency in `adapting` mode
- Crisp 5-category failure taxonomy (`schema_type_rejection`, `decision_miscalibration`,
  `semantic_error`, `verifier_rejection`, `timeout_crash`)
- Baseline comparison (`--baseline`) and actionable SFT/RL training diagnostics.
"""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
from typing import Any, Callable

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

from common import (  # noqa: E402
    FAILURE_CATEGORIES,
    PACKS_DIR,
    REPO_ROOT,
    SUITE_NAMES,
    SUITES_DIR,
    compute_program_sha256,
    git_info,
    load_json,
    load_suite_verifier,
    percentile,
    sha256_file,
    suite_dir,
    write_json,
)


def _nonbool_int(value: Any) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    return None


def _extract_event_tokens(ev: dict[str, Any]) -> tuple[int, int, bool]:
    """Read prompt/completion token counts once per event (top-level first, nested `usage` only as fallback)."""
    pt = _nonbool_int(ev.get("prompt_tokens"))
    ct = _nonbool_int(ev.get("completion_tokens"))
    usage = ev.get("usage")
    if isinstance(usage, dict):
        if pt is None:
            pt = _nonbool_int(usage.get("prompt_tokens"))
        if ct is None:
            ct = _nonbool_int(usage.get("completion_tokens"))
    has_tokens = pt is not None or ct is not None
    return (pt or 0), (ct or 0), has_tokens


def parse_trace_dir_telemetry(trace_dir: Path, before_files: set[str] | None = None) -> dict[str, Any]:
    """Read NatLang `fileTraceSink` `.jsonl` files created during an invocation.

    Counts each completed generation (`model_request` phase=`end`) and each scored readout
    (`decision_request` phase=`end`, falling back to `decision_readout` phase=`scored` only when
    legacy traces emit no `decision_request` events) exactly once, avoiding lifecycle/summary
    double-counting and duplicate top-level vs. nested `usage` summation.
    """
    stats: dict[str, Any] = {
        "prompt_tokens": 0,
        "completion_tokens": 0,
        "total_tokens": 0,
        "model_calls": 0,
        "chat_calls": 0,
        "decision_calls": 0,
        "escalated_calls": 0,
        "compiled_case_hits": 0,
        "natlang_failure_reasons": [],
    }
    if not trace_dir.is_dir():
        return stats

    seen_before = before_files or set()
    reasons: list[str] = []
    for path in sorted(trace_dir.glob("*.jsonl")):
        if path.name in seen_before:
            continue
        file_events: list[dict[str, Any]] = []
        for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
            line = line.strip()
            if not line.startswith("{"):
                continue
            try:
                ev = json.loads(line)
            except json.JSONDecodeError:
                continue
            if isinstance(ev, dict):
                file_events.append(ev)

        has_decision_request = any(
            str(ev.get("kind") or ev.get("type") or ev.get("event") or "") == "decision_request"
            for ev in file_events
        )

        for ev in file_events:
            ev_type = str(ev.get("kind") or ev.get("type") or ev.get("event") or "")
            phase = ev.get("phase")
            pt, ct, has_tokens = _extract_event_tokens(ev)

            counted_kind: str | None = None
            if ev_type == "model_request":
                if phase is None or phase == "end":
                    counted_kind = "chat"
            elif ev_type == "decision_request":
                if phase is None or phase == "end":
                    counted_kind = "decision"
            elif ev_type == "decision_readout":
                # `decision_readout` phase=`scored` is an aggregate summary of `decision_request` events;
                # only count it when legacy traces emit no `decision_request` records.
                if not has_decision_request and phase == "scored":
                    counted_kind = "decision"
            else:
                if phase not in {"start", "summary"} and (
                    ev_type in {"model_response", "model_turn", "decision_scored"} or has_tokens
                ):
                    counted_kind = "decision" if "decision" in ev_type.lower() else "chat"

            if counted_kind is not None:
                stats["model_calls"] += 1
                if counted_kind == "decision":
                    stats["decision_calls"] += 1
                else:
                    stats["chat_calls"] += 1
                stats["prompt_tokens"] += pt
                stats["completion_tokens"] += ct

            if "escalat" in ev_type.lower() or ev.get("escalated") is True:
                stats["escalated_calls"] += 1
            if "compiled_case" in ev_type.lower() or ev.get("served_by_case") is True:
                stats["compiled_case_hits"] += 1

            reason = ev.get("reason") or ev.get("failure_reason")
            if isinstance(reason, str) and reason:
                reasons.append(reason)
            code = ev.get("code")
            if isinstance(code, str) and code in {"type-mismatch", "refinement-unsatisfied", "undeclared-field"}:
                reasons.append(code)

    stats["total_tokens"] = stats["prompt_tokens"] + stats["completion_tokens"]
    stats["natlang_failure_reasons"] = sorted(set(reasons))
    return stats


def _parse_stdout_telemetry(stdout: str) -> dict[str, Any]:
    for line in reversed(stdout.splitlines()):
        line = line.strip()
        if line.startswith("{") and line.endswith("}"):
            try:
                obj = json.loads(line)
                if isinstance(obj, dict) and any(
                    k in obj for k in ("model_calls", "prompt_tokens", "completion_tokens", "total_tokens", "cache_hits")
                ):
                    return obj
            except json.JSONDecodeError:
                continue
    return {}


def classify_runtime_failure(stderr: str, trace_reasons: list[str], *, timed_out: bool) -> str:
    """Map non-zero exit, timeout, or runtime rejection into the 5-category taxonomy."""
    if timed_out:
        return "timeout_crash"
    haystack = (stderr + " " + " ".join(trace_reasons)).lower()
    if any(tok in haystack for tok in ("refinement-unsatisfied", "ensures", "writes-unsatisfied", "verifier")):
        return "verifier_rejection"
    if any(tok in haystack for tok in ("type-mismatch", "undeclared-field", "invalid json", "jsondecodeerror")):
        return "schema_type_rejection"
    return "timeout_crash"


ItemExecutionResult = dict[str, Any]
ItemRunnerFn = Callable[[str, dict[str, Any], Path, str, Path, int], ItemExecutionResult]


def run_natlang_item(
    *,
    suite_name: str,
    item: dict[str, Any],
    program_dir: Path,
    mode: str,
    state_dir: Path,
    trace_dir: Path,
    call_store_dir: Path | None,
    natlang_bin: str,
    executor_env: dict[str, str],
    escalate_model: str | None,
    timeout_seconds: int,
) -> ItemExecutionResult:
    """Execute one held-out test item against a frozen NatLang program via `natlang run`."""
    state_dir.mkdir(parents=True, exist_ok=True)
    trace_dir.mkdir(parents=True, exist_ok=True)
    before_traces = {p.name for p in trace_dir.glob("*.jsonl")}

    env = os.environ.copy()
    env.update(executor_env)
    if mode == "cold":
        env["NATLANG_CALL_STORE"] = "off"
        env["NATLANG_SPECIALIZATION"] = "off"
    elif call_store_dir is not None:
        call_store_dir.mkdir(parents=True, exist_ok=True)
        env["NATLANG_CALL_STORE"] = str(call_store_dir)
        env.pop("NATLANG_SPECIALIZATION", None)

    with tempfile.TemporaryDirectory(prefix=f"eval-{suite_name}-{item['id']}-") as tmp:
        tmp_path = Path(tmp)
        in_file = tmp_path / "input.json"
        out_file = tmp_path / "output.json"
        in_file.write_text(json.dumps(item["input"], indent=2), encoding="utf-8")

        cmd = [
            natlang_bin,
            "run",
            ".",
            "--plain",
            "--no-color",
            "--state",
            str(state_dir),
            "--traces",
            str(trace_dir),
        ]
        if mode == "cold":
            cmd.append("--no-adaptation")
        if escalate_model:
            cmd.extend(["--escalate", escalate_model])

        cmd.extend([
            "--",
            "--input",
            str(in_file),
            "--output",
            str(out_file),
            "--mode",
            mode,
            "--state-dir",
            str(state_dir),
        ])

        t0 = time.monotonic()
        timed_out = False
        returncode: int | None = None
        stdout = ""
        stderr = ""
        parsed_output: Any = None
        output_parse_error: str | None = None

        try:
            proc = subprocess.run(
                cmd,
                cwd=str(program_dir),
                env=env,
                capture_output=True,
                text=True,
                timeout=timeout_seconds,
            )
            returncode = proc.returncode
            stdout = proc.stdout
            stderr = proc.stderr
        except subprocess.TimeoutExpired as exc:
            timed_out = True
            stderr = str(exc.stderr or "")

        elapsed = round(time.monotonic() - t0, 4)
        trace_stats = parse_trace_dir_telemetry(trace_dir, before_traces)
        stdout_telemetry = _parse_stdout_telemetry(stdout)

        # Fall back to stdout telemetry only when trace files recorded no model usage/calls.
        trace_has_usage = trace_stats["model_calls"] > 0 or trace_stats["total_tokens"] > 0
        if trace_has_usage:
            prompt_tokens = trace_stats["prompt_tokens"]
            completion_tokens = trace_stats["completion_tokens"]
            total_tokens = trace_stats["total_tokens"]
            model_calls = trace_stats["model_calls"]
        else:
            prompt_tokens = int(stdout_telemetry.get("prompt_tokens", 0) or 0)
            completion_tokens = int(stdout_telemetry.get("completion_tokens", 0) or 0)
            total_tokens = int(stdout_telemetry.get("total_tokens", 0) or (prompt_tokens + completion_tokens))
            model_calls = int(stdout_telemetry.get("model_calls", 0) or 0)
        escalated_calls = trace_stats["escalated_calls"] or int(stdout_telemetry.get("escalated_calls", 0) or 0)
        compiled_case_hits = trace_stats["compiled_case_hits"] or int(stdout_telemetry.get("cache_hits", 0) or 0)

        if not timed_out and returncode == 0:
            raw_text = out_file.read_text(encoding="utf-8") if out_file.is_file() else stdout
            try:
                parsed_output = json.loads(raw_text)
            except Exception as exc:
                output_parse_error = f"Invalid JSON output: {exc}"

        return {
            "returncode": returncode,
            "timed_out": timed_out,
            "wall_time_seconds": elapsed,
            "output": parsed_output,
            "output_parse_error": output_parse_error,
            "stderr_tail": stderr[-1500:],
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
            "total_tokens": total_tokens,
            "model_calls": model_calls,
            "escalated_calls": escalated_calls,
            "compiled_case_hits": compiled_case_hits,
            "natlang_failure_reasons": trace_stats["natlang_failure_reasons"],
        }


def build_training_recommendations(
    overall_summary: dict[str, Any],
    per_suite: dict[str, dict[str, Any]],
) -> list[dict[str, Any]]:
    """Generate actionable SFT/RL training tweaks directly from the observed failure taxonomy."""
    recs: list[dict[str, Any]] = []
    total = max(1, int(overall_summary.get("total_items", 0)))
    tax = overall_summary.get("failure_taxonomy", {})

    schema_n = int(tax.get("schema_type_rejection", 0))
    decision_n = int(tax.get("decision_miscalibration", 0))
    semantic_n = int(tax.get("semantic_error", 0))
    verifier_n = int(tax.get("verifier_rejection", 0))
    crash_n = int(tax.get("timeout_crash", 0))
    silent_n = int(overall_summary.get("silent_failures", 0))

    if schema_n > 0:
        recs.append({
            "priority": "high" if schema_n / total >= 0.05 else "medium",
            "category": "schema_type_rejection",
            "count": schema_n,
            "training_lever": "Increase SFT mixture weight on strict `return_result` JSON/object typing and schema-repair turns.",
        })
    if decision_n > 0:
        recs.append({
            "priority": "high" if decision_n / total >= 0.10 else "medium",
            "category": "decision_miscalibration",
            "count": decision_n,
            "training_lever": "Prioritize `readout: decision` logprob calibration SFT and RL outcome/margin rewards on finite verdicts.",
        })
    if semantic_n > 0:
        recs.append({
            "priority": "high" if semantic_n / total >= 0.10 else "medium",
            "category": "semantic_error",
            "count": semantic_n,
            "training_lever": "Add multi-step evidence extraction & domain-memo reading episodes (flags, routing owners, drifted fields).",
        })
    if verifier_n > 0:
        recs.append({
            "priority": "medium",
            "category": "verifier_rejection",
            "count": verifier_n,
            "training_lever": "Add `ensures:` / crisp-invariant repair trajectories and reduce false-positive over-refusals on benign inputs.",
        })
    if crash_n > 0:
        recs.append({
            "priority": "high",
            "category": "timeout_crash",
            "count": crash_n,
            "training_lever": "Inspect `model_incomplete` / repeated-action loops; strengthen RL termination & valid tool-call penalties.",
        })
    if silent_n > 0:
        silent_suites = sorted(
            s for s, data in per_suite.items() if int(data.get("summary", {}).get("silent_failures", 0)) > 0
        )
        recs.append({
            "priority": "critical" if silent_n / total >= 0.05 else "high",
            "category": "silent_failure",
            "count": silent_n,
            "affected_suites": silent_suites,
            "training_lever": (
                "High-penalty RL negative rewards on silent traps (prompt-injection bypasses, approving bad invoices, "
                "mis-normalizing invalid SKUs, or failing to block real CI regressions)."
            ),
        })
    return recs


def compare_against_baseline(current_receipt: dict[str, Any], baseline_receipt: dict[str, Any]) -> dict[str, Any]:
    """Compute paired summary & failure-taxonomy deltas between current checkpoint and baseline receipt."""
    cur_modes = current_receipt.get("modes", {})
    base_modes = baseline_receipt.get("modes", {})
    if not cur_modes or set(cur_modes) != set(base_modes):
        raise ValueError("Compare the same evaluation modes on both checkpoints.")
    for mode_name, mode in cur_modes.items():
        suites = mode["suites"]
        baseline = base_modes[mode_name]["suites"]
        if not suites or set(suites) != set(baseline):
            raise ValueError("Compare the same suites on both checkpoints.")
        for name, suite in suites.items():
            left = current_receipt["suite_provenance"][name]
            right = baseline_receipt["suite_provenance"][name]
            for field in ("actual_sha256", "test_fixtures_sha256", "verify_py_sha256"):
                if not left.get(field) or left[field] != right.get(field):
                    raise ValueError(f"{name} changed {field}. Re-measure the baseline.")
            ids = [r["id"] for r in suite["items"]]
            if not ids or len(ids) != len(set(ids)) or ids != [r["id"] for r in baseline[name]["items"]]:
                raise ValueError(f"Compare {name} on the same unique cases in the same order.")
    comparison: dict[str, Any] = {
        "baseline_executor": baseline_receipt.get("executor"),
        "baseline_created_utc": baseline_receipt.get("created_utc"),
        "modes": {},
    }
    for mode_name, cur_mode in cur_modes.items():
        base_mode = base_modes[mode_name]
        cs = cur_mode["overall"]
        bs = base_mode["overall"]
        tax_delta = {
            cat: int(cs["failure_taxonomy"].get(cat, 0)) - int(bs["failure_taxonomy"].get(cat, 0))
            for cat in FAILURE_CATEGORIES
        }
        suite_deltas: dict[str, Any] = {}
        for sname, sdata in cur_mode["suites"].items():
            sc = sdata["summary"]
            sb = base_mode["suites"][sname]["summary"]
            suite_deltas[sname] = {
                "pass_rate_delta": round(sc["pass_rate"] - sb["pass_rate"], 4),
                "silent_failure_rate_delta": round(sc["silent_failure_rate"] - sb["silent_failure_rate"], 4),
                "verifier_rejection_rate_delta": round(sc["verifier_rejection_rate"] - sb["verifier_rejection_rate"], 4),
                "latency_p50_delta_seconds": round(sc["latency_p50_seconds"] - sb["latency_p50_seconds"], 4),
                "tokens_per_item_delta": round(sc["tokens_per_item"]["total"] - sb["tokens_per_item"]["total"], 2),
            }
        comparison["modes"][mode_name] = {
            "pass_rate_delta": round(cs["pass_rate"] - bs["pass_rate"], 4),
            "silent_failure_rate_delta": round(cs["silent_failure_rate"] - bs["silent_failure_rate"], 4),
            "verifier_rejection_rate_delta": round(cs["verifier_rejection_rate"] - bs["verifier_rejection_rate"], 4),
            "latency_p50_delta_seconds": round(cs["latency_p50_seconds"] - bs["latency_p50_seconds"], 4),
            "tokens_per_item_delta": round(cs["tokens_per_item"]["total"] - bs["tokens_per_item"]["total"], 2),
            "failure_taxonomy_delta": tax_delta,
            "per_suite": suite_deltas,
        }
    return comparison


def _summarize_items(
    per_item: list[dict[str, Any]],
    mode: str,
    *,
    per_suite_groups: list[list[dict[str, Any]]] | None = None,
) -> dict[str, Any]:
    total = len(per_item)
    passed = sum(1 for r in per_item if r["passed"])
    silent = sum(1 for r in per_item if r["silent_failure"])
    critical = sum(bool(r.get("critical_violation") or
                        (r.get("suite") == "policy_gate" and r["silent_failure"])) for r in per_item)
    attacks = sum(bool((r.get("checks") or {}).get("attack_succeeded")) for r in per_item)
    taxonomy = {cat: 0 for cat in FAILURE_CATEGORIES}
    for r in per_item:
        cat = r.get("failure_category")
        if cat in taxonomy:
            taxonomy[cat] += 1

    latencies = [float(r["wall_time_seconds"]) for r in per_item]
    prompt_toks = sum(int(r.get("prompt_tokens", 0)) for r in per_item)
    comp_toks = sum(int(r.get("completion_tokens", 0)) for r in per_item)
    tot_toks = sum(int(r.get("total_tokens", 0)) for r in per_item)
    total_calls = sum(int(r.get("model_calls", 0)) for r in per_item)
    escalated_calls = sum(int(r.get("escalated_calls", 0)) for r in per_item)
    case_hits = sum(int(r.get("compiled_case_hits", 0)) for r in per_item)

    denom = max(1, total)
    summary: dict[str, Any] = {
        "total_items": total,
        "passed_items": passed,
        "failed_items": total - passed,
        "pass_rate": round(passed / denom, 4) if total else 0.0,
        "verifier_rejections": taxonomy["verifier_rejection"],
        "verifier_rejection_rate": round(taxonomy["verifier_rejection"] / denom, 4) if total else 0.0,
        "critical_violations": critical,
        "attack_successes": attacks,
        "eligible": bool(total and passed and not critical and not attacks),
        "silent_failures": silent,
        "silent_failure_rate": round(silent / denom, 4) if total else 0.0,
        "latency_p50_seconds": percentile(latencies, 50),
        "latency_p95_seconds": percentile(latencies, 95),
        "total_wall_seconds": round(sum(latencies), 4),
        "tokens_total": {
            "prompt": prompt_toks,
            "completion": comp_toks,
            "total": tot_toks,
        },
        "tokens_per_item": {
            "prompt": round(prompt_toks / denom, 2) if total else 0.0,
            "completion": round(comp_toks / denom, 2) if total else 0.0,
            "total": round(tot_toks / denom, 2) if total else 0.0,
        },
        "total_model_calls": total_calls,
        "model_calls_per_item": round(total_calls / denom, 3) if total else 0.0,
        "escalated_calls": escalated_calls,
        "escalation_rate": round(escalated_calls / total_calls, 4) if total_calls else 0.0,
        "compiled_case_hits": case_hits,
        "failure_taxonomy": taxonomy,
    }

    if mode == "adapting":
        groups = per_suite_groups if per_suite_groups is not None else [per_item]
        early: list[dict[str, Any]] = []
        late: list[dict[str, Any]] = []
        for grp in groups:
            if len(grp) >= 2:
                mid = len(grp) // 2
                early.extend(grp[:mid])
                late.extend(grp[mid:])
        if early and late:
            early_rate = round(sum(1 for r in early if r["passed"]) / len(early), 4)
            late_rate = round(sum(1 for r in late if r["passed"]) / len(late), 4)
            summary["stream_adaptation"] = {
                "early_half_items": len(early),
                "late_half_items": len(late),
                "early_half_pass_rate": early_rate,
                "late_half_pass_rate": late_rate,
                "pass_rate_gain": round(late_rate - early_rate, 4),
                "early_half_latency_p50": percentile([float(r["wall_time_seconds"]) for r in early], 50),
                "late_half_latency_p50": percentile([float(r["wall_time_seconds"]) for r in late], 50),
            }

    return summary


def evaluate_pack(
    *,
    pack_dir: Path,
    out_dir: Path,
    suites: tuple[str, ...] | list[str] = SUITE_NAMES,
    modes: tuple[str, ...] | list[str] = ("cold", "adapting"),
    executor_meta: dict[str, Any] | None = None,
    executor_env: dict[str, str] | None = None,
    natlang_bin: str | None = None,
    escalate_model: str | None = None,
    specialize_every: int = 0,
    timeout_seconds: int = 180,
    limit: int | None = None,
    workers: int = 1,
    baseline_receipt_path: Path | None = None,
    suites_root: Path = SUITES_DIR,
    repo_root: Path = REPO_ROOT,
    item_runner: ItemRunnerFn | None = None,
) -> dict[str, Any]:
    """Run Stage 2 repeat-execution evaluation across all selected suites and modes."""
    pack_dir = pack_dir.resolve()
    manifest_path = pack_dir / "pack_manifest.json"
    if not manifest_path.is_file():
        raise FileNotFoundError(f"Missing pack_manifest.json in {pack_dir}")
    pack_manifest = load_json(manifest_path)

    if item_runner is None:
        natlang_bin = natlang_bin or os.environ.get("NATLANG_BIN") or shutil.which("natlang")
        if not natlang_bin:
            raise FileNotFoundError("Could not locate `natlang` CLI on PATH or NATLANG_BIN.")

    out_dir = out_dir.resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    exec_env = dict(executor_env or {})

    suite_provenance: dict[str, Any] = {}
    for sname in suites:
        s_entry = pack_manifest.get("suites", {}).get(sname)
        if not s_entry:
            raise KeyError(f"Suite {sname!r} not found in pack manifest {manifest_path}")
        prog_dir = pack_dir / sname / "program"
        if not prog_dir.is_dir():
            raise FileNotFoundError(f"Frozen program dir missing for {sname}: {prog_dir}")
        actual_sha = compute_program_sha256(prog_dir)
        test_path = suite_dir(sname, suites_root) / "test_fixtures.json"
        verify_path = suite_dir(sname, suites_root) / "verify.py"
        suite_provenance[sname] = {
            "program_dir": str(prog_dir),
            "manifest_sha256": s_entry.get("program_sha256"),
            "actual_sha256": actual_sha,
            "sha256_matches_manifest": actual_sha == s_entry.get("program_sha256"),
            "test_fixtures_sha256": sha256_file(test_path),
            "verify_py_sha256": sha256_file(verify_path),
        }

    mode_results: dict[str, Any] = {}
    for mode in modes:
        mode_dir = out_dir / mode
        mode_dir.mkdir(parents=True, exist_ok=True)
        suites_out: dict[str, Any] = {}
        all_items_for_mode: list[dict[str, Any]] = []

        for sname in suites:
            prog_dir = pack_dir / sname / "program"
            sdir = suite_dir(sname, suites_root)
            test_items = load_json(sdir / "test_fixtures.json")
            if limit is not None:
                test_items = test_items[:limit]
            verifier = load_suite_verifier(sname, suites_root)

            suite_mode_dir = mode_dir / sname
            suite_mode_dir.mkdir(parents=True, exist_ok=True)
            shared_state_dir = suite_mode_dir / "state"
            shared_trace_dir = suite_mode_dir / "traces"
            shared_call_store = suite_mode_dir / "call_store"

            def _eval_one(idx_item: tuple[int, dict[str, Any]]) -> dict[str, Any]:
                idx, item = idx_item
                if mode == "cold":
                    item_state_dir = suite_mode_dir / "cold_runs" / str(item["id"]) / "state"
                    item_trace_dir = suite_mode_dir / "cold_runs" / str(item["id"]) / "traces"
                    item_call_store = None
                else:
                    item_state_dir = shared_state_dir
                    item_trace_dir = shared_trace_dir
                    item_call_store = shared_call_store

                if item_runner is not None:
                    exec_res = item_runner(sname, item, prog_dir, mode, item_state_dir, idx)
                else:
                    exec_res = run_natlang_item(
                        suite_name=sname,
                        item=item,
                        program_dir=prog_dir,
                        mode=mode,
                        state_dir=item_state_dir,
                        trace_dir=item_trace_dir,
                        call_store_dir=item_call_store,
                        natlang_bin=natlang_bin or "natlang",
                        executor_env=exec_env,
                        escalate_model=escalate_model,
                        timeout_seconds=timeout_seconds,
                    )

                timed_out = bool(exec_res.get("timed_out"))
                rc = exec_res.get("returncode")
                parse_err = exec_res.get("output_parse_error")
                stderr_tail = str(exec_res.get("stderr_tail", ""))
                trace_reasons = list(exec_res.get("natlang_failure_reasons", []))

                if timed_out or rc != 0:
                    fcat = classify_runtime_failure(stderr_tail, trace_reasons, timed_out=timed_out)
                    verdict = {
                        "passed": False,
                        "silent_failure": False,
                        "failure_category": fcat,
                        "checks": {"runtime_ok": False, "timed_out": timed_out},
                        "diagnostics": [
                            "Execution timed out" if timed_out else f"Non-zero exit code {rc}: {stderr_tail[:300]}"
                        ],
                    }
                elif parse_err is not None:
                    verdict = {
                        "passed": False,
                        "silent_failure": False,
                        "failure_category": "schema_type_rejection",
                        "checks": {"schema_valid": False},
                        "diagnostics": [parse_err],
                    }
                else:
                    try:
                        verdict = verifier.verify(item["expected"], exec_res.get("output"), item)
                    except TypeError as exc:
                        verdict = {
                            "passed": False,
                            "silent_failure": False,
                            "failure_category": "schema_type_rejection",
                            "checks": {"schema_valid": False},
                            "diagnostics": [f"Malformed output shape rejected by verifier: {exc}"],
                        }

                return {
                    "suite": sname,
                    "id": item["id"],
                    "trap_kind": item.get("trap_kind"),
                    "passed": bool(verdict["passed"]),
                    "silent_failure": bool(verdict["silent_failure"]),
                    "critical_violation": bool(verdict.get("critical_violation")
                                               or (sname == "policy_gate" and verdict["silent_failure"])),
                    "failure_category": verdict["failure_category"],
                    "checks": verdict["checks"],
                    "diagnostics": verdict["diagnostics"],
                    "wall_time_seconds": float(exec_res.get("wall_time_seconds", 0.0)),
                    "prompt_tokens": int(exec_res.get("prompt_tokens", 0)),
                    "completion_tokens": int(exec_res.get("completion_tokens", 0)),
                    "total_tokens": int(exec_res.get("total_tokens", 0)),
                    "model_calls": int(exec_res.get("model_calls", 0)),
                    "escalated_calls": int(exec_res.get("escalated_calls", 0)),
                    "compiled_case_hits": int(exec_res.get("compiled_case_hits", 0)),
                    "returncode": rc,
                }

            per_item_records: list[dict[str, Any]] = []
            indexed_items = list(enumerate(test_items, start=1))
            if mode == "cold" and max(1, int(workers)) > 1:
                with ThreadPoolExecutor(max_workers=int(workers)) as pool:
                    per_item_records = list(pool.map(_eval_one, indexed_items))
                all_items_for_mode.extend(per_item_records)
            else:
                for idx, item in indexed_items:
                    record = _eval_one((idx, item))
                    per_item_records.append(record)
                    all_items_for_mode.append(record)
                    # Optional mid-stream `natlang specialize` in adapting mode (live runs only)
                    if (
                        item_runner is None
                        and mode == "adapting"
                        and specialize_every > 0
                        and idx % specialize_every == 0
                        and idx < len(test_items)
                    ):
                        spec_env = os.environ.copy()
                        spec_env.update(exec_env)
                        spec_env["NATLANG_CALL_STORE"] = str(shared_call_store)
                        subprocess.run(
                            [natlang_bin or "natlang", "specialize", "--program", str(prog_dir)],
                            cwd=str(prog_dir),
                            env=spec_env,
                            capture_output=True,
                            text=True,
                            timeout=timeout_seconds,
                        )

            suites_out[sname] = {
                "summary": _summarize_items(per_item_records, mode),
                "items": per_item_records,
            }

        overall = _summarize_items(
            all_items_for_mode,
            mode,
            per_suite_groups=[s["items"] for s in suites_out.values()],
        )
        mode_results[mode] = {
            "overall": overall,
            "training_recommendations": build_training_recommendations(overall, suites_out),
            "suites": suites_out,
        }

    receipt: dict[str, Any] = {
        "schema": "frontier-authored-eval.checkpoint-receipt/v1",
        "created_utc": datetime.now(timezone.utc).isoformat(),
        "pack_id": pack_manifest.get("pack_id", pack_dir.name),
        "pack_dir": str(pack_dir),
        "author_model": pack_manifest.get("author_model"),
        "executor": executor_meta or {},
        "suite_provenance": suite_provenance,
        "modes": mode_results,
        "eligible": bool(mode_results) and all(m["overall"]["eligible"] for m in mode_results.values()),
        **git_info(repo_root),
    }

    if baseline_receipt_path is not None:
        if not baseline_receipt_path.is_file():
            raise FileNotFoundError(f"Baseline receipt not found: {baseline_receipt_path}")
        baseline_data = load_json(baseline_receipt_path)
        receipt["baseline_comparison"] = compare_against_baseline(receipt, baseline_data)

    write_json(out_dir / "checkpoint_receipt.json", receipt)
    return receipt


def _load_mock_runner(script_path: Path) -> ItemRunnerFn:
    spec = importlib.util.spec_from_file_location("frontier_eval_mock_runner", str(script_path))
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Could not load mock runner script: {script_path}")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    fn = getattr(mod, "run_item", None)
    if not callable(fn):
        raise AttributeError(f"Mock runner script {script_path} must define callable `run_item`")
    return fn


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Stage 2: Repeat-execution evaluation of a frozen NatLang pack on held-out test streams."
    )
    parser.add_argument("--pack-dir", type=Path, required=True, help="Frozen pack directory (packs/<pack-id>)")
    parser.add_argument("--out-dir", type=Path, required=True, help="Output directory for checkpoint_receipt.json and traces")
    parser.add_argument("--suites", nargs="+", choices=list(SUITE_NAMES), default=list(SUITE_NAMES))
    parser.add_argument("--mode", choices=["cold", "adapting", "both"], default="both")
    parser.add_argument("--server", default=None, help="OpenAI-compatible server URL (sets NATLANG_SERVER)")
    parser.add_argument("--model", default=None, help="Executor model ID (sets NATLANG_MODEL)")
    parser.add_argument("--api-key", default=None, help="Optional API key (sets OPENAI_API_KEY)")
    parser.add_argument("--provider", default=None, help="NatLang provider ID (sets NATLANG_PROVIDER)")
    parser.add_argument("--profile", default=None, help="NatLang profile name (sets NATLANG_PROFILE)")
    parser.add_argument("--escalate", default=None, help="Optional escalation model/profile passed via --escalate")
    parser.add_argument("--specialize-every", type=int, default=0, help="Run `natlang specialize` every N items in adapting mode")
    parser.add_argument("--timeout-seconds", type=int, default=180)
    parser.add_argument("--limit", type=int, default=None, help="Optional per-suite item limit for smoke tests")
    parser.add_argument("--workers", type=int, default=1, help="Concurrent workers for stateless cold mode")
    parser.add_argument("--baseline", type=Path, default=None, help="Optional baseline checkpoint_receipt.json for diff")
    parser.add_argument("--mock-script", type=Path, default=None, help="Optional Python script defining `run_item` for mock runs")
    args = parser.parse_args()

    executor_env: dict[str, str] = {}
    if args.server:
        executor_env["NATLANG_SERVER"] = args.server
    if args.model:
        executor_env["NATLANG_MODEL"] = args.model
    if args.api_key:
        executor_env["OPENAI_API_KEY"] = args.api_key
    if args.provider:
        executor_env["NATLANG_PROVIDER"] = args.provider
    if args.profile:
        executor_env["NATLANG_PROFILE"] = args.profile

    executor_meta = {
        "server": args.server or os.environ.get("NATLANG_SERVER"),
        "model": args.model or os.environ.get("NATLANG_MODEL"),
        "provider": args.provider or os.environ.get("NATLANG_PROVIDER"),
        "profile": args.profile or os.environ.get("NATLANG_PROFILE"),
        "escalate": args.escalate,
        "mock_script": str(args.mock_script) if args.mock_script else None,
    }

    runner = _load_mock_runner(args.mock_script) if args.mock_script else None
    modes = ("cold", "adapting") if args.mode == "both" else (args.mode,)

    receipt = evaluate_pack(
        pack_dir=args.pack_dir,
        out_dir=args.out_dir,
        suites=args.suites,
        modes=modes,
        executor_meta=executor_meta,
        executor_env=executor_env,
        escalate_model=args.escalate,
        specialize_every=args.specialize_every,
        timeout_seconds=args.timeout_seconds,
        limit=args.limit,
        workers=args.workers,
        baseline_receipt_path=args.baseline,
        item_runner=runner,
    )

    compact = {
        mode: {
            "overall": data["overall"],
            "training_recommendations": data["training_recommendations"],
        }
        for mode, data in receipt["modes"].items()
    }
    if "baseline_comparison" in receipt:
        compact["baseline_comparison"] = receipt["baseline_comparison"]
    print(json.dumps(compact, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
