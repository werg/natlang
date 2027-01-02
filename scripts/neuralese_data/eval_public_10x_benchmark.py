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
import collections
from concurrent.futures import ThreadPoolExecutor
import datetime as dt
import hashlib
import json
import os
import re
import shutil
import sqlite3
import statistics
import subprocess
import sys
import urllib.request
from pathlib import Path
from typing import Any, Sequence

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

# Tasks empirically verified as unfair / unsolvable under the current sandbox or specification
# (0/127..128 across all checkpoints; audited 2027-01-01):
#   - tb21_extract-moves-from-video: requires video decoding + OCR on /app/video.mp4; sandbox has no ffmpeg/cv2/tesseract.
#   - aider_polyglot_cpp_robot-name: empty starter header and INSTRUCTIONS.md never names the C++ class/methods tested by robot_name_test.cpp.
#   - bcb_hard_1042: requires exact unmentioned interactive prompt/SMTP mock strings.
#   - bird_dev_california_schools_q0: gold_sql expects 10 specific result columns never spelled out in question.md.
UNFAIR_OR_UNSOLVABLE_TASKS: dict[str, str] = {
    "tb21_extract-moves-from-video": "sandbox_missing_video_ocr_tools",
    "aider_polyglot_cpp_robot-name": "unspecified_cpp_class_and_method_names",
    "bcb_hard_1042": "unmentioned_exact_interactive_prompt_and_message",
    "bird_dev_california_schools_q0": "unspecified_ten_result_columns",
}

BENCHMARK_SERIES_VERSION = "public-10x-v2-clean-quarantine-" + hashlib.sha256(
    json.dumps(sorted(UNFAIR_OR_UNSOLVABLE_TASKS.items()), separators=(",", ":")).encode("utf-8")
).hexdigest()[:12]

DEFAULT_PULSE_PER_SUITE = 18  # ~108 stratified held-out tasks across 6 suites (eliminates +-1.7-task n=30 noise)
MIN_PROMOTION_TASKS = 100


def collect_eval_provenance(
    *,
    domains_dir: Path | None = None,
    lattice_url: str | None = None,
    include_quarantined: bool = False,
) -> dict[str, Any]:
    """Capture exact code revision, dirty state, memory/sidecar identity, and notes-store snapshot."""
    git_sha = "unknown"
    git_branch = "unknown"
    git_dirty = False
    dirty_count = 0
    try:
        git_sha = subprocess.check_output(
            ["git", "rev-parse", "HEAD"], cwd=REPO_ROOT, text=True, stderr=subprocess.DEVNULL
        ).strip()
        git_branch = subprocess.check_output(
            ["git", "rev-parse", "--abbrev-ref", "HEAD"], cwd=REPO_ROOT, text=True, stderr=subprocess.DEVNULL
        ).strip()
        st = subprocess.check_output(
            ["git", "status", "--porcelain"], cwd=REPO_ROOT, text=True, stderr=subprocess.DEVNULL
        ).splitlines()
        dirty_count = len(st)
        git_dirty = dirty_count > 0
    except Exception:
        pass

    notes_hasher = hashlib.sha256()
    notes_files = 0
    notes_entries = 0
    dom_root = domains_dir or (REPO_ROOT / "domains")
    if dom_root.is_dir():
        for rel_glob in (
            "*/.natlang/kb/store.json",
            "*/packages/*/.natlang/kb/store.json",
            "*/.natlang/project_kb.json",
            "*/packages/*/.natlang/project_kb.json",
            "*/SKILL.md",
            "*/packages/*/SKILL.md",
        ):
            for p in sorted(dom_root.glob(rel_glob)):
                if not p.is_file():
                    continue
                notes_files += 1
                raw = p.read_bytes()
                notes_hasher.update(str(p.relative_to(dom_root)).encode("utf-8") + b"\0" + raw + b"\0")
                if p.name in ("project_kb.json", "store.json"):
                    try:
                        parsed = json.loads(raw.decode("utf-8"))
                        entries = parsed.get("entries") if isinstance(parsed, dict) else parsed
                        if isinstance(entries, list):
                            notes_entries += len(entries)
                    except Exception:
                        pass

    sidecar_info: dict[str, Any] | None = None
    eff_lat = (lattice_url or os.environ.get("NATLANG_LATTICE_KB_URL") or "http://127.0.0.1:8765").strip().rstrip("/")
    if eff_lat:
        try:
            with urllib.request.urlopen(f"{eff_lat}/health", timeout=2.0) as resp:
                if int(getattr(resp, "status", 0)) == 200:
                    hb = json.loads(resp.read().decode("utf-8"))
                    sidecar_info = {
                        "url": eff_lat,
                        "status": hb.get("status"),
                        "embedder_backend": hb.get("embedder_backend") or hb.get("embedder"),
                        "router_trained": bool(hb.get("router_trained", False)),
                        "router_fingerprint": hb.get("router_fingerprint"),
                        "entries_digest": hb.get("entries_digest"),
                        "total_entries": hb.get("total_entries") or hb.get("entries"),
                        "banks": hb.get("banks"),
                    }
        except Exception:
            sidecar_info = None

    return {
        "benchmark_series_version": (
            "public-10x-v1-unfiltered" if include_quarantined else BENCHMARK_SERIES_VERSION
        ),
        "quarantined_task_count": 0 if include_quarantined else len(UNFAIR_OR_UNSOLVABLE_TASKS),
        "git_sha": git_sha,
        "git_branch": git_branch,
        "git_dirty": git_dirty,
        "dirty_files_count": dirty_count,
        "notes_store_snapshot": {
            "domains_dir": str(dom_root),
            "files_hashed": notes_files,
            "kb_entries": notes_entries,
            "sha256": notes_hasher.hexdigest()[:16],
        },
        "memory_version": sidecar_info,
    }


def _save_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def _utc_timestamp() -> str:
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _server_root_url(server_url: str) -> str:
    base = str(server_url or "").strip().rstrip("/")
    if base.endswith("/v1"):
        base = base[:-3].rstrip("/")
    return base


def probe_neuralese_server(
    server_url: str,
    *,
    api_key: str = "local",
    timeout_s: float = 3.0,
) -> bool:
    """Probe ``GET <server_base>/v1/neuralese/info`` and return True iff HTTP 200."""
    base = _server_root_url(server_url)
    if not base:
        return False
    info_url = f"{base}/v1/neuralese/info"
    headers = {"Accept": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    req = urllib.request.Request(info_url, headers=headers, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=float(timeout_s)) as resp:
            return int(getattr(resp, "status", 0)) == 200
    except Exception:
        return False


def _write_ephemeral_neuralese_config(
    cfg_dir: Path,
    *,
    server_url: str,
    model: str,
    neuralese_server: bool,
) -> Path:
    """Write an isolated ``NATLANG_CONFIG_HOME/config.json`` explicitly binding ``neuraleseServer``."""
    cfg_dir.mkdir(parents=True, exist_ok=True)
    profile: dict[str, Any] = {
        "endpoint": _server_root_url(server_url) or str(server_url),
        "model": str(model),
        "apiKeyEnv": "NATLANG_API_KEY",
    }
    if neuralese_server:
        profile["neuraleseServer"] = True
    payload = {
        "defaultProfile": "eval-arm",
        "profiles": {
            "eval-arm": profile,
        },
    }
    cfg_path = cfg_dir / "config.json"
    cfg_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return cfg_path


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


MAX_EVAL_CONCURRENT_EPISODES = 12


def resolve_eval_concurrency(
    num_suites: int,
    *,
    fast_pulse: bool = False,
    suite_workers: int | None = None,
    task_concurrency: int | None = None,
    max_total_episodes: int = MAX_EVAL_CONCURRENT_EPISODES,
) -> tuple[int, int]:
    """Resolve ``(suite_workers, task_concurrency)`` capped so ``suite_workers * task_concurrency <= max_total_episodes``."""
    sw = int(suite_workers) if suite_workers is not None else (6 if fast_pulse else 1)
    tc = int(task_concurrency) if task_concurrency is not None else (2 if fast_pulse else 1)
    if sw < 1:
        raise ValueError(f"--suite-workers must be >= 1 (received {sw})")
    if tc < 1:
        raise ValueError(f"--task-concurrency must be >= 1 (received {tc})")
    cap = max(1, int(max_total_episodes))
    eff_sw = max(1, min(sw, max(1, int(num_suites)), cap))
    eff_tc = max(1, min(tc, max(1, cap // eff_sw)))
    return eff_sw, eff_tc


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
    executor_temperature: float = 0.0,
    executor_top_p: float = 0.95,
    spec_critic: bool = False,
    best_of_n: int = 1,
    concurrency: int = 1,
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
        "--causal-note-probe-rate",
        "0",
        "--executor-temperature",
        str(executor_temperature),
        "--call-store",
        str(out_dir / "calls"),
        "--out",
        str(out_dir / "exports"),
        "--json",
    ]
    if executor_temperature > 0.0 and 0.0 < float(executor_top_p) <= 1.0:
        cmd.extend(["--executor-top-p", str(executor_top_p)])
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
    if spec_critic:
        cmd.append("--spec-critic")
    if int(best_of_n) > 1:
        cmd.extend(["--best-of-n", str(int(best_of_n))])
    if int(concurrency) > 1:
        cmd.extend(["--concurrency", str(int(concurrency))])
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


def select_fast_pulse_tasks(
    tasks: Sequence[dict[str, Any]],
    *,
    per_suite: int = DEFAULT_PULSE_PER_SUITE,
    seed: str = "pulse-v2",
    exclude_quarantined: bool = True,
) -> list[dict[str, Any]]:
    """Deterministically pick a stratified held-out pulse subset (default 18/suite ≈ 108 total).

    Filters out empirically verified unfair/unsolvable tasks by default (`exclude_quarantined=True`)
    and stratifies round-robin across ``taskFamily`` (or ``difficulty``) using stable SHA-256
    hashes of ``seed:task_id`` so every checkpoint / codebase / memory revision is ranked with
    low variance on a fair, reproducible yardstick.
    """
    filtered = [
        t for t in tasks
        if (not exclude_quarantined)
        or str(t.get("id") or t.get("taskId") or t.get("task_id") or "") not in UNFAIR_OR_UNSOLVABLE_TASKS
    ]
    if per_suite <= 0 or len(filtered) <= per_suite:
        return list(filtered)

    def _task_id(t: dict[str, Any], idx: int) -> str:
        return str(t.get("id") or t.get("taskId") or t.get("task_id") or f"idx_{idx}")

    def _stable_rank(tid: str) -> str:
        return hashlib.sha256(f"{seed}:{tid}".encode("utf-8")).hexdigest()

    buckets: dict[str, list[tuple[str, dict[str, Any]]]] = collections.defaultdict(list)
    for idx, t in enumerate(filtered):
        tid = _task_id(t, idx)
        stratum = str(t.get("taskFamily") or t.get("difficulty") or "default").strip() or "default"
        buckets[stratum].append((_stable_rank(tid), t))

    ordered_strata = sorted(buckets.keys())
    for s in ordered_strata:
        buckets[s].sort(key=lambda pair: pair[0])

    chosen: list[dict[str, Any]] = []
    cursor = {s: 0 for s in ordered_strata}
    while len(chosen) < per_suite:
        progressed = False
        for s in ordered_strata:
            if len(chosen) >= per_suite:
                break
            c = cursor[s]
            if c < len(buckets[s]):
                chosen.append(buckets[s][c][1])
                cursor[s] = c + 1
                progressed = True
        if not progressed:
            break
    return chosen


def classify_failure_mode(rec: dict[str, Any]) -> str:
    """Classify a failed evolve task result into a causal, evidence-backed failure bucket.

    Deliberately does NOT use raw turn/token counts (`turns >= 20` or `tokens >= 250k`) as
    "context rot", because empirical audits showed ~60% of passing episodes share the exact
    same turn/token profile. Actual failure evidence (missing tools, timeouts, loops, missing
    artifacts, compile/syntax errors, contract mismatches, wrong answers) is checked first.
    """
    if bool(rec.get("finalPassed") if "finalPassed" in rec else rec.get("passed")):
        return "passed"
    costs = rec.get("costs") or {}
    tokens = int(costs.get("initialTokens") or rec.get("tokens") or 0)
    turns = int(costs.get("initialTurns") or rec.get("turns") or 0)
    summary = str(rec.get("verifierSummary") or "")
    trace = str(rec.get("traceSummary") or "")
    fmode = str(rec.get("failureMode") or "")
    warnings = " | ".join(str(w) for w in (rec.get("warnings") or ()))
    blob = f"{summary} {fmode} {trace} {warnings}".lower()

    if tokens == 0 and turns <= 1:
        return "zero_token_abort"
    if any(
        needle in blob
        for needle in (
            "not installed",
            "command not found",
            "no module named",
            "connection refused",
            "econnrefused",
            "enotfound",
            "docker daemon",
            "cannot connect to the docker",
            "docker build failed",
            "docker run failed",
            "service unavailable",
            "503",
            "502",
        )
    ):
        return "infra_or_missing_tool"
    if "timeout" in blob or "aborted due to timeout" in blob or "timed out" in blob:
        return "timeout"
    if "loop detected" in blob or "repeated_failed_action" in blob or "quiesced" in blob:
        return "loop_breaker"
    if any(
        needle in blob
        for needle in (
            "missing answer",
            "no such file or directory: 'answer",
            "answer.json not found",
            "answer.txt not found",
            "answer.sql not found",
            "solution.py not found",
            "file not found",
            "empty answer",
        )
    ):
        return "missing_output_artifact"
    if any(
        needle in blob
        for needle in (
            "syntaxerror",
            "indentationerror",
            "compilation failed",
            "compile error",
            "undefined reference",
            "cannot find module",
            "error ts",
            "parse error",
            "operationalerror",
        )
    ):
        return "syntax_or_compile_error"
    if any(
        needle in blob
        for needle in (
            "nameerror",
            "attributeerror",
            "keyerror",
            "importerror",
            "column count",
            "schema mismatch",
            "wrong format",
            "jsondecodeerror",
        )
    ):
        return "spec_or_contract_mismatch"
    if any(
        needle in blob
        for needle in (
            "contradicted earlier",
            "re-read same file",
            "lost earlier fact",
            "context window exceeded",
            "maximum context length",
        )
    ):
        return "true_context_loss"
    if "verifier failed" in blob or "assertionerror" in blob or "expected" in blob or "mismatch" in blob or "exit 1" in blob:
        return "verifier_wrong_answer"
    if bool(rec.get("criticalFailure")):
        return "critical_error"
    return "other_failure"


def _load_suite_reports_merged(arm_dirs: Sequence[Path]) -> dict[str, tuple[Path, dict[str, Any]]]:
    """Load `run_report.json` per suite across one or more arm directories (later dirs override earlier)."""
    merged: dict[str, tuple[Path, dict[str, Any]]] = {}
    for arm_dir in arm_dirs:
        if not arm_dir.is_dir():
            continue
        for sub in sorted(arm_dir.iterdir()):
            rep = sub / "run_report.json"
            if sub.is_dir() and rep.is_file():
                try:
                    data = json.loads(rep.read_text(encoding="utf-8"))
                except Exception:
                    continue
                if isinstance(data, dict) and isinstance(data.get("results"), list) and data["results"]:
                    merged[sub.name] = (sub, data)
    return merged


def _inspect_calls_sqlite_trace_telemetry(
    suite_path: Path,
) -> tuple[collections.Counter[str], list[list[str]], collections.Counter[str], dict[str, int]]:
    """Read root-call runtime quiesce reasons, applied KB IDs, RLM action hits, and exoskeleton adoption stats."""
    counts: collections.Counter[str] = collections.Counter()
    per_call_kb_ids: list[list[str]] = []
    rlm_action_hits: collections.Counter[str] = collections.Counter()
    exo_stats: dict[str, int] = {
        "root_calls": 0,
        "model_requests_total": 0,
        "eval_calls_total": 0,
        "eval_episodes": 0,
        "preflight_episodes": 0,
        "post_edit_guard_triggers": 0,
    }
    calls_dir = suite_path / "calls"
    db_path = calls_dir / "calls.sqlite"
    if not db_path.is_file():
        return counts, per_call_kb_ids, rlm_action_hits, exo_stats
    try:
        con = sqlite3.connect(str(db_path))
        rows = con.execute(
            "SELECT outcome, events_hash, model_requests, evals FROM calls WHERE parent_call_id IS NULL ORDER BY rowid ASC"
        ).fetchall()
        con.close()
    except Exception:
        return counts, per_call_kb_ids, rlm_action_hits, exo_stats
    blobs_dir = calls_dir / "blobs"
    for outcome, eh, m_reqs, n_evals in rows:
        exo_stats["root_calls"] += 1
        exo_stats["model_requests_total"] += int(m_reqs or 0)
        ev_cnt = int(n_evals or 0)
        exo_stats["eval_calls_total"] += ev_cnt
        if ev_cnt > 0:
            exo_stats["eval_episodes"] += 1
        detail = ""
        kb_ids: list[str] = []
        saw_preflight = False
        if isinstance(eh, str) and len(eh) >= 16:
            prefix_dir = blobs_dir / eh[:2]
            if prefix_dir.is_dir():
                cand = next((c for c in prefix_dir.glob("*") if eh[2:16] in c.name), None)
                if cand is not None:
                    try:
                        for line in cand.read_text(encoding="utf-8", errors="ignore").splitlines():
                            if "Deterministic Package Pre-Flight Digest" in line or "preflight_hooks_run" in line:
                                saw_preflight = True
                            if "Verification guard:" in line or "post_edit_verification_guard" in line:
                                exo_stats["post_edit_guard_triggers"] += 1
                            if '"experience_kb"' in line:
                                ev = json.loads(line)
                                if ev.get("kind") == "experience_kb":
                                    ids = ev.get("applied_ids") or ev.get("retrieved_ids") or []
                                    if isinstance(ids, list):
                                        kb_ids.extend(str(x) for x in ids if isinstance(x, str) and x)
                            elif '"kind":"action"' in line or '"kind": "action"' in line:
                                for kw in ("askBatch", "spawnInspector", "compressOutput", "iterateOn"):
                                    if kw in line:
                                        rlm_action_hits[kw] += 1
                            elif not detail and ('"transition":"quiesced"' in line or '"transition": "quiesced"' in line):
                                ev = json.loads(line)
                                detail = str(ev.get("detail") or "")
                    except Exception:
                        pass
        if saw_preflight:
            exo_stats["preflight_episodes"] += 1
        per_call_kb_ids.append(kb_ids)
        if outcome == "done":
            counts["completed_done"] += 1
            continue
        low = detail.lower()
        if "return_result{" in low or "no_action" in low:
            counts["quiesced_return_result_or_no_action"] += 1
        elif "expected a note of" in low or "compact_history" in low:
            counts["quiesced_compact_history_note"] += 1
        elif "repeated_failed_action" in low or "loop detected" in low:
            counts["quiesced_loop_breaker"] += 1
        elif "timeout" in low or "504" in low or "aborted" in low:
            counts["quiesced_timeout_or_proxy"] += 1
        else:
            counts[f"quiesced_or_{outcome or 'other'}"] += 1
    return counts, per_call_kb_ids, rlm_action_hits, exo_stats


def _inspect_calls_sqlite_quiesce_causes(suite_path: Path) -> collections.Counter[str]:
    """Read root-call runtime quiesce reasons from `<suite_path>/calls/calls.sqlite` if present."""
    counts, _, _, _ = _inspect_calls_sqlite_trace_telemetry(suite_path)
    return counts


_RLM_PRIMITIVE_NAMES = ("askBatch", "spawnInspector", "compressOutput", "iterateOn")
_RLM_PRIMITIVE_CALL_RE = re.compile(r"\b(askBatch|spawnInspector|compressOutput|iterateOn)\s*\(")


def _count_rlm_primitive_hits_in_trajectory_row(row: dict[str, Any]) -> collections.Counter[str]:
    """Count RLM primitive invocations strictly in executed assistant actions (never system prompts)."""
    hits: collections.Counter[str] = collections.Counter()
    turns = row.get("trajectory") or row.get("turns") or ()
    if not isinstance(turns, list):
        return hits

    def _scan_args_text(val: Any) -> None:
        if isinstance(val, str):
            for m in _RLM_PRIMITIVE_CALL_RE.finditer(val):
                hits[m.group(1)] += 1
        elif isinstance(val, dict):
            for v in val.values():
                _scan_args_text(v)
        elif isinstance(val, list):
            for item in val:
                _scan_args_text(item)

    for turn in turns:
        if not isinstance(turn, dict):
            continue
        # Handle ts-host evolve export (`assistant: {content, calls}`) and OpenAI chat (`target`/`assistant_message`).
        for container_key in ("assistant", "target", "assistant_message", "model_response"):
            act = turn.get(container_key)
            if not isinstance(act, dict):
                continue
            calls = act.get("calls")
            if isinstance(calls, list):
                for call in calls:
                    if not isinstance(call, dict):
                        continue
                    tname = str(call.get("tool") or call.get("name") or "").strip()
                    if tname in _RLM_PRIMITIVE_NAMES:
                        hits[tname] += 1
                    _scan_args_text(call.get("arguments") if "arguments" in call else call.get("args"))
            tool_calls = act.get("tool_calls")
            if isinstance(tool_calls, list):
                for tc in tool_calls:
                    if not isinstance(tc, dict):
                        continue
                    fn = tc.get("function") if isinstance(tc.get("function"), dict) else {}
                    tname = str(fn.get("name") or tc.get("name") or "").strip()
                    if tname in _RLM_PRIMITIVE_NAMES:
                        hits[tname] += 1
                    raw_args = fn.get("arguments") if "arguments" in fn else tc.get("arguments")
                    if isinstance(raw_args, str):
                        try:
                            parsed = json.loads(raw_args)
                            _scan_args_text(parsed)
                        except Exception:
                            _scan_args_text(raw_args)
                    else:
                        _scan_args_text(raw_args)
            content = act.get("content")
            if isinstance(content, str) and content:
                for m in _RLM_PRIMITIVE_CALL_RE.finditer(content):
                    hits[m.group(1)] += 1
    return hits


def diagnose_arm(
    arm_dirs: Sequence[Path],
    *,
    compare_to_dirs: Sequence[Path] = (),
    label: str = "",
) -> dict[str, Any]:
    """Produce a deep failure-mode, token-efficiency, and externalization-telemetry autopsy."""
    suites_data = _load_suite_reports_merged(arm_dirs)
    failure_counts: collections.Counter[str] = collections.Counter()
    runtime_quiesce_counts: collections.Counter[str] = collections.Counter()
    suite_breakdown: dict[str, Any] = {}
    all_task_outcomes: dict[str, dict[str, Any]] = {}
    pkg_stats: dict[str, dict[str, int]] = collections.defaultdict(lambda: {"mounted": 0, "passed": 0})
    rlm_hits: collections.Counter[str] = collections.Counter()
    exo_totals: collections.Counter[str] = collections.Counter()
    passed_tokens: list[int] = []
    failed_tokens: list[int] = []
    passed_turns: list[int] = []
    failed_turns: list[int] = []
    kb_applied_passed = 0
    kb_applied_total = 0
    compiled_hits = 0
    examples_by_mode: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)

    for suite, (suite_path, report) in sorted(suites_data.items()):
        results = report.get("results") or []
        s_quiesce, s_trace_kb_ids, s_trace_rlm_hits, s_exo = _inspect_calls_sqlite_trace_telemetry(suite_path)
        runtime_quiesce_counts.update(s_quiesce)
        rlm_hits.update(s_trace_rlm_hits)
        exo_totals.update(s_exo)

        s_failures: collections.Counter[str] = collections.Counter()
        s_tokens: list[int] = []
        s_turns: list[int] = []
        s_passed = 0
        for idx, r in enumerate(results):
            tid = str(r.get("taskId") or r.get("id") or "")
            ok = bool(r.get("finalPassed") if "finalPassed" in r else r.get("passed"))
            mode = classify_failure_mode(r)
            costs = r.get("costs") or {}
            toks = int(costs.get("initialTokens") or r.get("tokens") or 0)
            turns = int(costs.get("initialTurns") or r.get("turns") or 0)
            s_tokens.append(toks)
            s_turns.append(turns)
            if ok:
                s_passed += 1
                passed_tokens.append(toks)
                passed_turns.append(turns)
            else:
                failure_counts[mode] += 1
                s_failures[mode] += 1
                failed_tokens.append(toks)
                failed_turns.append(turns)
                if len(examples_by_mode[mode]) < 4:
                    examples_by_mode[mode].append(
                        {
                            "suite": suite,
                            "taskId": tid,
                            "turns": turns,
                            "tokens": toks,
                            "verifierSummary": str(r.get("verifierSummary") or "")[:180],
                            "warnings": [str(w)[:120] for w in (r.get("warnings") or ())[:2]],
                        }
                    )
            for pkg in (r.get("mountedPackages") or ()):
                pkg_stats[str(pkg)]["mounted"] += 1
                if ok:
                    pkg_stats[str(pkg)]["passed"] += 1
            if r.get("compiledHit"):
                compiled_hits += 1
            applied_kb = r.get("appliedKbIds") or (s_trace_kb_ids[idx] if idx < len(s_trace_kb_ids) else ())
            if applied_kb:
                kb_applied_total += 1
                if ok:
                    kb_applied_passed += 1
            all_task_outcomes[f"{suite}::{tid}"] = {
                "suite": suite,
                "taskId": tid,
                "passed": ok,
                "mode": mode,
                "tokens": toks,
                "turns": turns,
            }

        # Scan exported executor trajectories if present for RLM/Neuralese primitive adoption
        # (strictly executed assistant actions, never raw system-prompt substring matches).
        traj_path = suite_path / "exports" / "executor_trajectories.jsonl"
        if traj_path.is_file() and not s_trace_rlm_hits:
            with traj_path.open("r", encoding="utf-8", errors="ignore") as tfh:
                for line in tfh:
                    line = line.strip()
                    if not line:
                        continue
                    try:
                        trow = json.loads(line)
                    except Exception:
                        continue
                    if isinstance(trow, dict):
                        rlm_hits.update(_count_rlm_primitive_hits_in_trajectory_row(trow))

        tot = len(results)
        suite_breakdown[suite] = {
            "category": SUITE_CATEGORY.get(suite, "other"),
            "passed": s_passed,
            "total": tot,
            "pass_pct": round((s_passed / tot) * 100.0, 2) if tot else 0.0,
            "mean_tokens": round(statistics.mean(s_tokens), 1) if s_tokens else 0.0,
            "median_tokens": round(statistics.median(s_tokens), 1) if s_tokens else 0.0,
            "mean_turns": round(statistics.mean(s_turns), 2) if s_turns else 0.0,
            "failure_modes": dict(s_failures.most_common()),
            "runtime_quiesce": dict(s_quiesce.most_common()),
        }

    def _agg(cat: str | None) -> dict[str, Any]:
        p_sum = sum(v["passed"] for v in suite_breakdown.values() if cat is None or v["category"] == cat)
        t_sum = sum(v["total"] for v in suite_breakdown.values() if cat is None or v["category"] == cat)
        return {
            "passed": p_sum,
            "total": t_sum,
            "pass_pct": round((p_sum / t_sum) * 100.0, 2) if t_sum else 0.0,
        }

    comparison: dict[str, Any] | None = None
    if compare_to_dirs:
        base_diag = diagnose_arm(compare_to_dirs, label="baseline")
        base_outcomes = base_diag.get("_task_outcomes") or {}
        shared_keys = sorted(set(all_task_outcomes.keys()) & set(base_outcomes.keys()))
        wins = [k for k in shared_keys if all_task_outcomes[k]["passed"] and not base_outcomes[k]["passed"]]
        regressions = [k for k in shared_keys if not all_task_outcomes[k]["passed"] and base_outcomes[k]["passed"]]
        base_pass = sum(1 for k in shared_keys if base_outcomes[k]["passed"])
        curr_pass = sum(1 for k in shared_keys if all_task_outcomes[k]["passed"])
        comparison = {
            "shared_tasks": len(shared_keys),
            "baseline_passed": base_pass,
            "current_passed": curr_pass,
            "net_delta": curr_pass - base_pass,
            "wins": wins[:15],
            "regressions": regressions[:15],
            "wins_count": len(wins),
            "regressions_count": len(regressions),
        }

    # Build top actionable engineering recommendations from top failure modes
    recommendations: list[str] = []
    for mode, cnt in failure_counts.most_common(3):
        if mode == "zero_token_abort":
            recommendations.append(
                f"Fix `zero_token_abort` ({cnt} tasks): episodes aborted at turn 1 with 0 tokens — inspect server/sandbox startup errors before tuning prompts."
            )
        elif mode == "missing_output_artifact":
            recommendations.append(
                f"Fix `missing_output_artifact` ({cnt} tasks): agent did not write the expected output file — enforce explicit pre-return artifact existence checks."
            )
        elif mode == "syntax_or_compile_error":
            recommendations.append(
                f"Fix `syntax_or_compile_error` ({cnt} tasks): agent returned code or SQL that failed to parse/compile — enforce pre-return execution check."
            )
        elif mode == "spec_or_contract_mismatch":
            recommendations.append(
                f"Fix `spec_or_contract_mismatch` ({cnt} tasks): agent missed an interface name, schema column, or output contract — inspect task prompt vs verifier."
            )
        elif mode == "true_context_loss":
            recommendations.append(
                f"Fix `true_context_loss` ({cnt} tasks): explicit context-window exhaustion or repeated redundant re-reads detected."
            )
        elif mode == "timeout":
            recommendations.append(
                f"Fix `timeout` ({cnt} tasks): cut slow decoding / long looping turns via faster compiled serving, concise thinking, or targeted domain helpers."
            )
        elif mode == "loop_breaker":
            recommendations.append(
                f"Fix `loop_breaker` ({cnt} tasks): agent repeated failing actions — inspect recurring tool errors and add deterministic helper/KB guidance."
            )
        elif mode == "verifier_wrong_answer":
            recommendations.append(
                f"Fix `verifier_wrong_answer` ({cnt} tasks): agent finished cleanly but missed verifier contract — inspect output format, SQL/code edge cases, and package skills."
            )
        elif mode == "infra_or_missing_tool":
            recommendations.append(
                f"Fix `infra_or_missing_tool` ({cnt} tasks): missing sandbox dependencies or unreachable server endpoints."
            )

    return {
        "schema": "natlang.public-10x-diagnosis/v1",
        "generated_at": _utc_timestamp(),
        "label": label or ",".join(d.name for d in arm_dirs),
        "arm_dirs": [str(d) for d in arm_dirs],
        "aggregates": {
            "coding": _agg("coding"),
            "knowledge_work": _agg("knowledge_work"),
            "overall": _agg(None),
        },
        "suites": suite_breakdown,
        "failure_taxonomy": dict(failure_counts.most_common()),
        "runtime_quiesce_autopsy": dict(runtime_quiesce_counts.most_common()),
        "efficiency": {
            "passed_mean_tokens": round(statistics.mean(passed_tokens), 1) if passed_tokens else 0.0,
            "failed_mean_tokens": round(statistics.mean(failed_tokens), 1) if failed_tokens else 0.0,
            "passed_mean_turns": round(statistics.mean(passed_turns), 2) if passed_turns else 0.0,
            "failed_mean_turns": round(statistics.mean(failed_turns), 2) if failed_turns else 0.0,
        },
        "externalization": {
            "mounted_packages": {k: v for k, v in sorted(pkg_stats.items(), key=lambda kv: -kv[1]["mounted"])[:12]},
            "kb_applied_episodes": kb_applied_total,
            "kb_applied_passed": kb_applied_passed,
            "compiled_hits": compiled_hits,
            "rlm_primitive_hits": dict(rlm_hits),
            "eval_calls_total": int(exo_totals["eval_calls_total"]),
            "eval_calls_per_episode": round(
                exo_totals["eval_calls_total"] / max(1, exo_totals["root_calls"]), 2
            ),
            "eval_episode_rate": round(
                exo_totals["eval_episodes"] / max(1, exo_totals["root_calls"]), 3
            ),
            "eval_turn_share": round(
                exo_totals["eval_calls_total"] / max(1, exo_totals["model_requests_total"]), 3
            ),
            "preflight_episodes": int(exo_totals["preflight_episodes"]),
            "post_edit_guard_triggers": int(exo_totals["post_edit_guard_triggers"]),
        },
        "examples_by_mode": dict(examples_by_mode),
        "recommendations": recommendations,
        "comparison": comparison,
        "_task_outcomes": all_task_outcomes,
    }


def render_diagnosis_markdown(diag: dict[str, Any]) -> str:
    agg = diag["aggregates"]
    eff = diag["efficiency"]
    lines = [
        f"# Evolve Hill-Climbing Diagnosis: `{diag.get('label', '')}`",
        "",
        f"Generated: `{diag.get('generated_at', '')}`",
        "",
        f"- **Overall:** {agg['overall']['passed']}/{agg['overall']['total']} (**{agg['overall']['pass_pct']:.1f}%**) "
        f"| **Coding:** {agg['coding']['passed']}/{agg['coding']['total']} ({agg['coding']['pass_pct']:.1f}%) "
        f"| **Knowledge Work:** {agg['knowledge_work']['passed']}/{agg['knowledge_work']['total']} ({agg['knowledge_work']['pass_pct']:.1f}%)",
        f"- **Efficiency:** Passed avg `{eff['passed_mean_turns']:.1f}` turns / `{eff['passed_mean_tokens']:.0f}` tokens "
        f"vs Failed avg `{eff['failed_mean_turns']:.1f}` turns / `{eff['failed_mean_tokens']:.0f}` tokens",
        "",
        "## Per-Suite Breakdown",
        "",
        "| Suite | Category | Pass Rate | Mean Turns | Mean Tokens | Top Failure Modes |",
        "|---|---|---:|---:|---:|---|",
    ]
    for s, v in diag["suites"].items():
        top_f = ", ".join(f"{k}:{c}" for k, c in list(v["failure_modes"].items())[:3]) or "none"
        lines.append(
            f"| `{s}` | {v['category']} | {v['passed']}/{v['total']} ({v['pass_pct']:.1f}%) | "
            f"{v['mean_turns']:.1f} | {v['mean_tokens']:.0f} | {top_f} |"
        )
    lines.extend(["", "## Failure Taxonomy", ""])
    for mode, cnt in diag["failure_taxonomy"].items():
        lines.append(f"- **`{mode}`**: {cnt} tasks")
    if diag.get("runtime_quiesce_autopsy"):
        lines.extend(["", "## Runtime Quiesce Autopsy (from `calls.sqlite`)", ""])
        for cause, cnt in diag["runtime_quiesce_autopsy"].items():
            lines.append(f"- **`{cause}`**: {cnt} root calls")
    ext = diag.get("externalization") or {}
    if ext:
        lines.extend(
            [
                "",
                "## Exoskeleton Adoption Telemetry",
                "",
                f"- **JS `eval` adoption:** `{ext.get('eval_calls_total', 0)}` calls (`{ext.get('eval_calls_per_episode', 0.0):.2f}`/ep, `{100.0 * float(ext.get('eval_episode_rate', 0.0)):.1f}%` of episodes, `{100.0 * float(ext.get('eval_turn_share', 0.0)):.1f}%` of turns)",
                f"- **Pre-flight hooks executed:** `{ext.get('preflight_episodes', 0)}` episodes | **Post-edit verification guard triggers:** `{ext.get('post_edit_guard_triggers', 0)}`",
            ]
        )
    if diag.get("recommendations"):
        lines.extend(["", "## Top Actionable Engineering Priorities", ""])
        for rec in diag["recommendations"]:
            lines.append(f"1. {rec}")
    comp = diag.get("comparison")
    if comp:
        lines.extend(
            [
                "",
                "## Paired Hill-Climbing Diff vs Baseline",
                "",
                f"- Shared tasks: `{comp['shared_tasks']}` | Baseline `{comp['baseline_passed']}` -> Current `{comp['current_passed']}` "
                f"(**net {comp['net_delta']:+d}**, `+{comp['wins_count']}` wins / `-{comp['regressions_count']}` regressions)",
            ]
        )
        if comp["wins"]:
            lines.append(f"- New wins: {', '.join(comp['wins'][:8])}")
        if comp["regressions"]:
            lines.append(f"- Regressions: {', '.join(comp['regressions'][:8])}")
    lines.append("")
    return "\n".join(lines)


def _append_hillclimb_history(history_path: Path, diag: dict[str, Any]) -> None:
    history_path.parent.mkdir(parents=True, exist_ok=True)
    row = {
        "timestamp": diag["generated_at"],
        "label": diag["label"],
        "overall": diag["aggregates"]["overall"],
        "coding": diag["aggregates"]["coding"],
        "knowledge_work": diag["aggregates"]["knowledge_work"],
        "failure_taxonomy": diag["failure_taxonomy"],
        "efficiency": diag["efficiency"],
    }
    with history_path.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(row, sort_keys=True) + "\n")


def cmd_diagnose(args: argparse.Namespace) -> int:
    arm_dirs = [Path(p).expanduser().resolve() for p in args.arm_dir]
    compare_dirs = [Path(p).expanduser().resolve() for p in (args.compare_to or ())]
    diag = diagnose_arm(arm_dirs, compare_to_dirs=compare_dirs, label=args.label or "")
    public_diag = {k: v for k, v in diag.items() if k != "_task_outcomes"}
    md = render_diagnosis_markdown(diag)
    if args.out_json:
        _save_json(Path(args.out_json).expanduser().resolve(), public_diag)
    if args.out_md:
        mp = Path(args.out_md).expanduser().resolve()
        mp.parent.mkdir(parents=True, exist_ok=True)
        mp.write_text(md, encoding="utf-8")
    if args.history_jsonl:
        _append_hillclimb_history(Path(args.history_jsonl).expanduser().resolve(), diag)
    print(md)
    return 0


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

    explicit_neuralese = getattr(args, "neuralese_server", None)
    if explicit_neuralese is True:
        use_neuralese_server = True
    elif explicit_neuralese is False or bool(args.empty_domain) or bool(args.strip_adaptation):
        use_neuralese_server = False
    elif args.dry_run:
        use_neuralese_server = False
    else:
        use_neuralese_server = probe_neuralese_server(str(args.server), api_key=str(args.api_key))

    eff_suite_workers, eff_task_concurrency = resolve_eval_concurrency(
        len(suites),
        fast_pulse=bool(getattr(args, "fast_pulse", False)),
        suite_workers=getattr(args, "suite_workers", None),
        task_concurrency=getattr(args, "task_concurrency", None),
    )

    best_of_n = int(getattr(args, "best_of_n", 1) or 1)
    if best_of_n < 1:
        raise ValueError(f"--best-of-n must be >= 1 (received {best_of_n})")
    spec_critic = bool(getattr(args, "spec_critic", False))

    include_quarantined = bool(getattr(args, "include_quarantined", False))
    provenance = collect_eval_provenance(
        domains_dir=domains_dir,
        include_quarantined=include_quarantined,
    )

    def _run_one_suite(suite: str) -> dict[str, Any]:
        tasks_src = suite_dir / suite / "tasks.json"
        if not tasks_src.is_file():
            raise FileNotFoundError(f"Materialized tasks.json not found for suite {suite}: {tasks_src}")
        raw_tasks = json.loads(tasks_src.read_text(encoding="utf-8"))
        if not isinstance(raw_tasks, list):
            raise ValueError(f"Expected JSON list in {tasks_src}")
        if not include_quarantined:
            raw_tasks = [
                t for t in raw_tasks
                if str(t.get("id") or t.get("taskId") or t.get("task_id") or "") not in UNFAIR_OR_UNSOLVABLE_TASKS
            ]
        if getattr(args, "fast_pulse", False):
            per_suite = int(getattr(args, "pulse_per_suite", DEFAULT_PULSE_PER_SUITE) or DEFAULT_PULSE_PER_SUITE)
            raw_tasks = select_fast_pulse_tasks(
                raw_tasks, per_suite=per_suite, exclude_quarantined=not include_quarantined
            )
        elif args.limit and args.limit > 0:
            raw_tasks = raw_tasks[: args.limit]

        sub_out = out_dir / suite
        sub_out.mkdir(parents=True, exist_ok=True)
        run_tasks_path = sub_out / "tasks_run.json"
        domain_name = (
            str(raw_tasks[0].get("domain") or SUITE_DEFAULT_DOMAIN.get(suite, "software-engineering"))
            if raw_tasks
            else SUITE_DEFAULT_DOMAIN.get(suite, "software-engineering")
        )
        existing_report = sub_out / "run_report.json"
        if getattr(args, "skip_existing", False) and existing_report.is_file():
            try:
                cached_report = json.loads(existing_report.read_text(encoding="utf-8"))
                cached_results = cached_report.get("results") if isinstance(cached_report, dict) else None
                if (
                    isinstance(cached_report, dict)
                    and not cached_report.get("error")
                    and isinstance(cached_results, list)
                    and len(cached_results) == len(raw_tasks)
                ):
                    return {
                        "category": SUITE_CATEGORY.get(suite, "other"),
                        "domain": domain_name,
                        "returncode": 0,
                        "report_path": str(existing_report),
                        "skipped_existing": True,
                        **_extract_suite_metrics(cached_report),
                    }
            except Exception:
                pass
        _save_json(run_tasks_path, raw_tasks)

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
            executor_temperature=float(getattr(args, "executor_temperature", 0.0)),
            executor_top_p=float(getattr(args, "executor_top_p", 0.95)),
            spec_critic=spec_critic,
            best_of_n=best_of_n,
            concurrency=eff_task_concurrency,
        )

        if args.dry_run:
            return {
                "dry_run": True,
                "command": cmd,
                "task_count": len(raw_tasks),
                "neuralese_server": use_neuralese_server if explicit_neuralese is not None or bool(args.empty_domain) or bool(args.strip_adaptation) else "auto",
            }

        cfg_home = sub_out / "natlang_config"
        _write_ephemeral_neuralese_config(
            cfg_home,
            server_url=str(args.server),
            model=str(args.model),
            neuralese_server=use_neuralese_server,
        )
        env = {
            **os.environ,
            "NATLANG_SERVER": str(args.server),
            "NATLANG_MODEL": str(args.model),
            "NATLANG_API_KEY": str(args.api_key),
            "NATLANG_CONFIG_HOME": str(cfg_home),
            "NATLANG_NEURALESE_SERVER": "1" if use_neuralese_server else "0",
        }
        env.pop("NATLANG_PROFILE", None)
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
        return {
            "category": SUITE_CATEGORY.get(suite, "other"),
            "domain": domain_name,
            "returncode": proc.returncode,
            "report_path": str(report_path),
            **_extract_suite_metrics(report_obj),
        }

    arm_suites: dict[str, Any] = {}
    if eff_suite_workers > 1 and not args.dry_run and len(suites) > 1:
        with ThreadPoolExecutor(max_workers=eff_suite_workers, thread_name_prefix="eval-suite") as pool:
            futs = {suite: pool.submit(_run_one_suite, suite) for suite in suites}
            for suite in suites:
                arm_suites[suite] = futs[suite].result()
    else:
        for suite in suites:
            arm_suites[suite] = _run_one_suite(suite)

    total_eval_tasks = sum(int(v.get("total", 0)) for v in arm_suites.values() if isinstance(v, dict))
    total_eval_passed = sum(int(v.get("passed", 0)) for v in arm_suites.values() if isinstance(v, dict))
    by_domain: dict[str, dict[str, Any]] = {}
    for sname, sdata in arm_suites.items():
        if not isinstance(sdata, dict):
            continue
        dom = str(sdata.get("domain") or SUITE_DEFAULT_DOMAIN.get(sname, "unknown"))
        bucket = by_domain.setdefault(dom, {"passed": 0, "total": 0})
        bucket["passed"] += int(sdata.get("passed", 0))
        bucket["total"] += int(sdata.get("total", 0))
    for bucket in by_domain.values():
        bucket["pass_pct"] = round(100.0 * bucket["passed"] / max(1, bucket["total"]), 2)

    arm_summary = {
        "schema": "natlang.public-10x-arm-summary/v2",
        "generated_at": _utc_timestamp(),
        "arm": args.arm,
        "server": args.server,
        "model": args.model,
        "empty_domain": bool(args.empty_domain),
        "strip_adaptation": bool(args.strip_adaptation),
        "neuralese_server": bool(use_neuralese_server),
        "compile_site_url": args.compile_site_url or None,
        "weights": args.weights or None,
        "suite_workers": eff_suite_workers,
        "task_concurrency": eff_task_concurrency,
        **({"spec_critic": True} if getattr(args, "spec_critic", False) else {}),
        **({"best_of_n": int(getattr(args, "best_of_n", 1))} if int(getattr(args, "best_of_n", 1) or 1) > 1 else {}),
        "suite_dir": str(suite_dir),
        "provenance": provenance,
        "overall": {
            "passed": total_eval_passed,
            "total": total_eval_tasks,
            "pass_pct": round(100.0 * total_eval_passed / max(1, total_eval_tasks), 2),
        },
        "by_domain": by_domain,
        "promotion_eligible": (total_eval_tasks >= MIN_PROMOTION_TASKS) and (not include_quarantined),
        "suites": arm_suites,
    }
    _save_json(out_dir / "arm_summary.json", arm_summary)
    if not args.dry_run:
        diag = diagnose_arm([out_dir], label=f"{args.arm}:{args.model}")
        _save_json(out_dir / "diagnosis.json", {k: v for k, v in diag.items() if k != "_task_outcomes"})
        (out_dir / "diagnosis.md").write_text(render_diagnosis_markdown(diag), encoding="utf-8")
        if getattr(args, "history_jsonl", ""):
            _append_hillclimb_history(Path(args.history_jsonl).expanduser().resolve(), diag)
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
    p_run.add_argument(
        "--neuralese-server",
        action=argparse.BooleanOptionalAction,
        default=None,
        help="Force (--neuralese-server) or disable (--no-neuralese-server) neuraleseServer: true activation; omitted auto-detects via GET /v1/neuralese/info when domain adaptation is active",
    )
    p_run.add_argument("--compile-site-url", default="", help="Optional T3 compile-site / Differentiable HKB URL")
    p_run.add_argument("--weights", default="", help="Optional weights/LoRA manifest directory")
    p_run.add_argument("--decision-head", default="", help="Optional compiled decision head path")
    p_run.add_argument("--exclusions", default="", help="Optional exclusions JSON path")
    p_run.add_argument("--max-seconds", type=int, default=360, help="Per-task wall-clock timeout in seconds")
    p_run.add_argument(
        "--executor-temperature",
        type=float,
        default=0.0,
        help="Sampling temperature for executor calls (default: 0.0; try 0.2 to break greedy repetition loops on small models)",
    )
    p_run.add_argument(
        "--executor-top-p",
        type=float,
        default=0.95,
        help="Nucleus sampling top_p when --executor-temperature > 0 (default: 0.95 to prevent degenerate repetition loops; 1.0 to disable)",
    )
    p_run.add_argument(
        "--spec-critic",
        action="store_true",
        help="Enable opt-in adversarial spec-critic pre-return contract audit + 1 bounded repair round (default: off)",
    )
    p_run.add_argument(
        "--best-of-n",
        type=int,
        default=1,
        help="Parallel candidate count for test-time scaling with spec-critic selection (default: 1 = off)",
    )
    p_run.add_argument("--limit", type=int, default=0, help="Optional cap on tasks per suite (0 = all)")
    p_run.add_argument(
        "--fast-pulse",
        action="store_true",
        help="Run a deterministic stratified held-out pulse subset (default 18 tasks/suite ≈ 108 total across 6 suites, quarantined unfair tasks excluded)",
    )
    p_run.add_argument(
        "--skip-existing",
        action="store_true",
        help="Skip any suite whose existing run_report.json already completed all requested tasks without error",
    )
    p_run.add_argument(
        "--pulse-per-suite",
        type=int,
        default=DEFAULT_PULSE_PER_SUITE,
        help=f"Tasks per suite when --fast-pulse is enabled (default: {DEFAULT_PULSE_PER_SUITE} -> ~108 tasks across 6 suites; <100 marks promotion_eligible=false)",
    )
    p_run.add_argument(
        "--include-quarantined",
        action="store_true",
        help="Include quarantined unfair/unsolvable tasks for historical series comparison only (marks promotion_eligible=false)",
    )
    p_run.add_argument(
        "--suite-workers",
        type=int,
        default=None,
        help="Concurrent benchmark suites executed in parallel via ThreadPoolExecutor (default: 6 for --fast-pulse, else 1; capped with --task-concurrency <= 12 total concurrent episodes)",
    )
    p_run.add_argument(
        "--task-concurrency",
        type=int,
        default=None,
        help="Per-suite task concurrency forwarded via --concurrency to evolve run --no-architect (default: 2 for --fast-pulse, else 1; capped so suite_workers * task_concurrency <= 12)",
    )
    p_run.add_argument(
        "--history-jsonl",
        default="",
        help="Optional rolling hill-climbing JSONL log to append each completed run diagnosis to",
    )
    p_run.add_argument("--dry-run", action="store_true", help="Print commands without executing")
    p_run.set_defaults(func=cmd_run_arm)

    p_diag = sub.add_parser(
        "diagnose",
        help="Autopsy failure modes, token efficiency, externalization usage, and paired diffs across arm directories.",
    )
    p_diag.add_argument("--arm-dir", action="append", required=True, help="Completed arm directory (repeatable to merge base + tail rerun)")
    p_diag.add_argument("--compare-to", action="append", default=[], help="Optional baseline arm directory (repeatable) for paired diff")
    p_diag.add_argument("--label", default="", help="Label for this diagnosis report")
    p_diag.add_argument("--out-json", default="", help="Optional path to write diagnosis.json")
    p_diag.add_argument("--out-md", default="", help="Optional path to write diagnosis.md")
    p_diag.add_argument("--history-jsonl", default="", help="Optional rolling hill-climbing JSONL history file")
    p_diag.set_defaults(func=cmd_diagnose)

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
