#!/usr/bin/env python3
"""Automatic Tinker checkpoint evaluator & live Evolve serving-proxy promoter.

Watches a segmented distillation run's `segmented_distill_metrics.jsonl` for newly saved milestone
checkpoints (`sampler_path`), runs a fast high-concurrency stratified held-out check using our
quarantine-filtered benchmark, and automatically rotates the live Evolve serving proxy (`:18710`)
whenever a new checkpoint strictly improves held-out pass count.
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from typing import Any, Sequence

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]


def read_latest_milestone_sampler(metrics_path: Path, *, min_step: int = 20, step_interval: int = 20) -> tuple[int, str] | None:
    """Return `(step, sampler_path)` for the freshest live checkpoint once `step >= min_step`.

    Tinker retains only recent ephemeral `sampler_weights` on disk, so once a run passes the next
    milestone threshold (`step >= min_step`), we prefer the newest recorded `sampler_path` rather
    than retrying an older modulo-aligned step that may already have been pruned (HTTP 404).
    """
    if not metrics_path.is_file():
        return None
    latest_any: tuple[int, str] | None = None
    best_milestone: tuple[int, str] | None = None
    for line in metrics_path.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            row = json.loads(line)
        except json.JSONDecodeError:
            continue
        step = int(row.get("step") or 0)
        sp = str(row.get("sampler_path") or "").strip()
        if not sp:
            continue
        if latest_any is None or step >= latest_any[0]:
            latest_any = (step, sp)
        if step < min_step:
            continue
        if row.get("state_path") or (step_interval > 0 and step % step_interval == 0):
            best_milestone = (step, sp)
    if latest_any is not None and latest_any[0] >= min_step:
        return latest_any
    return best_milestone


def eval_sampler_on_port(
    *,
    sampler_path: str,
    model_label: str,
    eval_port: int,
    eval_out_dir: Path,
    pulse_per_suite: int = 18,
    concurrency: int = 1,
    max_seconds: int = 240,
    benchmark_root: Path | None = None,
) -> dict[str, Any]:
    """Spin up a temporary Tinker proxy on `eval_port`, run held-out eval, and tear down cleanly."""
    py = sys.executable
    tinker_key = (Path.home() / "tinker").read_text(encoding="utf-8").strip()
    env = dict(os.environ)
    env["TINKER_API_KEY"] = tinker_key
    env["PYTHONPATH"] = f"{REPO}/training/neuralese:{REPO}:{REPO}/scripts:{REPO}/scripts/neuralese_data"
    env["OMP_NUM_THREADS"] = "1"
    env["MKL_NUM_THREADS"] = "1"

    proxy_proc = subprocess.Popen(
        [
            py,
            "-u",
            str(HERE / "serve_tinker_openai.py"),
            "--sampler-path",
            sampler_path,
            "--model-label",
            model_label,
            "--port",
            str(eval_port),
            "--temperature",
            "0.2",
            "--top-p",
            "0.95",
            "--sample-timeout-s",
            "240",
        ],
        cwd=str(REPO),
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        # Wait for proxy /health
        healthy = False
        for _ in range(45):
            if proxy_proc.poll() is not None:
                raise RuntimeError(f"Temp eval proxy exited early with code {proxy_proc.returncode}")
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{eval_port}/health", timeout=2.0) as resp:
                    if int(getattr(resp, "status", 0)) == 200:
                        healthy = True
                        break
            except Exception:
                time.sleep(2.0)
        if not healthy:
            raise RuntimeError(f"Temp eval proxy on :{eval_port} never became healthy")

        eval_out_dir.mkdir(parents=True, exist_ok=True)
        if benchmark_root is None:
            raise ValueError("benchmark_root (--suite-dir) is required for eval_public_10x_benchmark.py run-arm")
        cmd = [
            py,
            "-u",
            str(HERE / "eval_public_10x_benchmark.py"),
            "run-arm",
            "--arm",
            model_label,
            "--suite-dir",
            str(benchmark_root),
            "--out-dir",
            str(eval_out_dir),
            "--server",
            f"http://127.0.0.1:{eval_port}/v1",
            "--model",
            model_label,
            "--fast-pulse",
            "--pulse-per-suite",
            str(int(pulse_per_suite)),
            "--suite-workers",
            "6",
            "--task-concurrency",
            str(max(1, int(concurrency))),
            "--max-seconds",
            str(max(60, int(max_seconds))),
        ]
        subprocess.run(cmd, cwd=str(REPO), env=env, check=False)
        summary_path = eval_out_dir / "arm_summary.json"
        if not summary_path.is_file():
            raise RuntimeError(f"Eval did not produce {summary_path}")
        return dict(json.loads(summary_path.read_text(encoding="utf-8")))
    finally:
        proxy_proc.terminate()
        try:
            proxy_proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proxy_proc.kill()


def rotate_live_proxy(
    *,
    sampler_path: str,
    model_label: str,
    live_port: int = 18710,
    unit_prefix: str = "tinker-inkling-proxy",
) -> str:
    """Stop existing live Evolve Tinker proxy units on `live_port` and launch a fresh ledgered unit."""
    # Stop any existing tinker-inkling-proxy-* systemd user services cleanly
    ls_proc = subprocess.run(
        ["systemctl", "--user", "list-units", "--type=service", "--state=running", "--no-legend", "--plain"],
        capture_output=True,
        text=True,
        check=False,
    )
    for line in ls_proc.stdout.splitlines():
        unit = line.split()[0] if line.split() else ""
        if unit.startswith(f"{unit_prefix}-") and unit.endswith(".service"):
            subprocess.run(["systemctl", "--user", "stop", unit], check=False)
    time.sleep(1.5)

    new_unit = f"{unit_prefix}-auto-{int(time.time())}"
    cmd_body = (
        "set -euo pipefail\n"
        f"cd {REPO}\n"
        'export TINKER_API_KEY=$(cat "$HOME/tinker")\n'
        f"export PYTHONPATH={REPO}/training/neuralese:{REPO}:{REPO}/scripts:{REPO}/scripts/neuralese_data\n"
        f'exec {sys.executable} -u scripts/neuralese_data/serve_tinker_openai.py '
        f'--sampler-path "{sampler_path}" '
        f'--model-label "{model_label}" '
        f"--port {int(live_port)} "
        "--temperature 0.2 --top-p 0.95 --sample-timeout-s 240\n"
    )
    subprocess.run(
        [
            sys.executable,
            str(REPO / "scripts" / "memory_ledger.py"),
            "run",
            "--unit",
            new_unit,
            "--class",
            "service",
            "--budget-gb",
            "2",
            "--priority",
            "high",
            "--workdir",
            str(REPO),
            "--no-resumable",
            "--",
            "bash",
            "-lc",
            cmd_body,
        ],
        cwd=str(REPO),
        check=True,
    )
    return f"{new_unit}.service"


def main(argv: Sequence[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="Auto-evaluate and promote winning Tinker checkpoints into live Evolve")
    p.add_argument("--metrics-path", type=Path, required=True)
    p.add_argument("--state-file", type=Path, required=True)
    p.add_argument("--eval-root", type=Path, required=True)
    p.add_argument("--benchmark-root", type=Path, required=True)
    p.add_argument("--label-prefix", default="inkling2-mini-evolve-v41")
    p.add_argument("--live-port", type=int, default=18710)
    p.add_argument("--eval-port", type=int, default=18719)
    p.add_argument("--pulse-per-suite", type=int, default=18)
    p.add_argument("--concurrency", type=int, default=1, help="Per-suite task concurrency across 6 parallel suites (1 -> 6 total concurrent episodes)")
    p.add_argument("--max-seconds", type=int, default=240, help="Per-episode wall-clock timeout in seconds")
    p.add_argument("--step-interval", type=int, default=20)
    p.add_argument("--poll-seconds", type=int, default=120)
    p.add_argument("--once", action="store_true")
    p.add_argument("--wait-for-summary", action="store_true", help="Wait for segmented_distill_summary.json before evaluating so in-flight pruning cannot 404 the checkpoint")
    p.add_argument("--baseline-passed", type=int, default=0)
    args = p.parse_args(argv)

    args.state_file.parent.mkdir(parents=True, exist_ok=True)
    pinned_path = args.metrics_path.parent / "pinned_samplers.json"

    def _sync_pins(extra: str | None = None) -> None:
        pins = []
        if state.get("best_sampler_path"):
            pins.append(str(state["best_sampler_path"]))
        if extra and extra not in pins:
            pins.append(extra)
        try:
            pinned_path.write_text(json.dumps({"pinned": pins}, indent=2) + "\n", encoding="utf-8")
        except OSError:
            pass

    state: dict[str, Any] = (
        json.loads(args.state_file.read_text(encoding="utf-8"))
        if args.state_file.is_file()
        else {
            "best_passed": int(args.baseline_passed),
            "best_sampler_path": None,
            "evaluated_samplers": [],
            "promotions": [],
        }
    )

    while True:
        if args.wait_for_summary:
            has_summary = (args.metrics_path.parent / "segmented_distill_summary.json").is_file()
            has_latest = (args.metrics_path.parent / "latest.json").is_file()
            if not (has_summary or has_latest):
                if args.once:
                    break
                time.sleep(max(15, int(args.poll_seconds)))
                continue
        last_valid_step = max(
            (
                int(rec.get("step") or 0)
                for rec in (state.get("promotions") or [])
                if isinstance(rec, dict) and not rec.get("invalid_infra_abort")
            ),
            default=0,
        )
        effective_min_step = (
            max(int(args.step_interval), last_valid_step + max(1, int(args.step_interval)))
            if last_valid_step > 0 and int(args.step_interval) > 1
            else int(args.step_interval)
        )
        cand = read_latest_milestone_sampler(
            args.metrics_path,
            min_step=effective_min_step,
            step_interval=args.step_interval,
        )
        if cand is not None:
            step, sampler_path = cand
            if sampler_path not in state["evaluated_samplers"]:
                label = f"{args.label_prefix}-step{step}"
                print(f"[auto-promote] evaluating milestone step={step} ({sampler_path})...", flush=True)
                _sync_pins(sampler_path)
                try:
                    eval_dir = args.eval_root / label
                    summary = eval_sampler_on_port(
                        sampler_path=sampler_path,
                        model_label=label,
                        eval_port=args.eval_port,
                        eval_out_dir=eval_dir,
                        pulse_per_suite=args.pulse_per_suite,
                        concurrency=args.concurrency,
                        max_seconds=args.max_seconds,
                        benchmark_root=args.benchmark_root,
                    )
                    overall = summary.get("overall") if isinstance(summary.get("overall"), dict) else summary
                    passed = int(overall.get("passed") or 0)
                    total = int(overall.get("total") or overall.get("tasks") or 0)
                    if total <= 0:
                        raise RuntimeError(f"Invalid 0-task eval summary for {label}")
                    zero_token_abort = 0
                    diag_path = eval_dir / "diagnosis.json"
                    if diag_path.is_file():
                        try:
                            diag = json.loads(diag_path.read_text(encoding="utf-8"))
                            fm = diag.get("failure_taxonomy") or diag.get("failure_modes") or {}
                            if isinstance(fm, dict):
                                zero_token_abort = int(fm.get("zero_token_abort") or 0)
                        except Exception:
                            pass
                    invalid_infra_abort = zero_token_abort >= max(10, int(0.2 * total))
                    state["evaluated_samplers"].append(sampler_path)
                    rec = {
                        "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                        "step": step,
                        "sampler_path": sampler_path,
                        "label": label,
                        "passed": passed,
                        "total": total,
                        "pass_rate": round(passed / max(1, total), 4),
                        "zero_token_abort": zero_token_abort,
                        "invalid_infra_abort": invalid_infra_abort,
                        "promoted": False,
                    }
                    if invalid_infra_abort:
                        print(
                            f"[auto-promote] WARNING: {label} suffered {zero_token_abort}/{total} zero_token_abort "
                            "(likely sampler 404 or proxy outage); marking invalid_infra_abort=true",
                            flush=True,
                        )
                    elif passed > int(state["best_passed"]):
                        unit_name = rotate_live_proxy(
                            sampler_path=sampler_path,
                            model_label=label,
                            live_port=args.live_port,
                        )
                        state["best_passed"] = passed
                        state["best_sampler_path"] = sampler_path
                        rec["promoted"] = True
                        rec["proxy_unit"] = unit_name
                        print(
                            f"[auto-promote] PROMOTED {label}: {passed}/{total} passed -> rotated :{args.live_port} ({unit_name})",
                            flush=True,
                        )
                    else:
                        print(
                            f"[auto-promote] kept current best ({state['best_passed']}): {label} scored {passed}/{total}",
                            flush=True,
                        )
                    state["promotions"].append(rec)
                    args.state_file.write_text(json.dumps(state, indent=2) + "\n", encoding="utf-8")
                except Exception as exc:
                    print(f"[auto-promote] eval failed for {label}: {exc}", file=sys.stderr, flush=True)
        if args.once:
            break
        time.sleep(max(15, int(args.poll_seconds)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
