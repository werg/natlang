#!/usr/bin/env python3
"""Launch a local native 1.7B `natlang evolve` batch with ALL differentiable adaptation layers enabled.

Wires together:
  1. SGLang resident adapter slots (`--sglang-adapter-slots 4 --sglang-adapter-rank 48`) for hot-swappable
     package/site LoRAs (Disk-Backed MoE).
  2. Co-hosted T3 compile-site JIT + Differentiable Hindsight KB (`--t3-kb`, `--t3-seed-kb`,
     `--t3-compiler-state`, `--t3-native-query-projector`, `--compile-site-url`) whenever present.
  3. Reference-executor verification (so valid Architect crisp `.ts` helpers and scoped KB fixes are
     admitted via `reference_verified` instead of discarded when the 1.7B student hits a secondary bug).
  4. Verified domain promotion (`natlang evolve promote`) at batch end so new packages, `.nl` procedures,
     crisp `.ts` helpers, cleaned KB, and `.natlang/{weights,compiled,hkb}` compound across runs.
"""
from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]


def find_dev_node_bin() -> str:
    home = Path.home()
    candidates = sorted((home / ".local" / "share" / "natlang-dev").glob("node-v24*/bin"))
    if candidates:
        return str(candidates[-1] / "node")
    return shutil.which("node") or "node"


def build_actor_command(args: argparse.Namespace, actor_store: Path) -> list[str]:
    py = sys.executable
    posmem_dir = getattr(args, "position_memory_dir", None)
    req_engine = getattr(args, "engine", "auto") or "auto"
    engine_mode = ("native" if posmem_dir else "sglang") if req_engine == "auto" else req_engine
    cmd = [
        py,
        str(REPO_ROOT / "scripts" / "neuralese_data" / "serve_native_checkpoint.py"),
        "--store-dir",
        str(actor_store),
        "--checkpoint",
        str(args.checkpoint),
        "--checkpoint-sha256",
        str(args.checkpoint_sha256),
        "--base",
        str(args.base),
        "--port",
        str(args.port),
        "--prompt-rendering",
        "full",
        "--engine",
        engine_mode,
    ]
    if engine_mode == "sglang":
        cmd.extend([
            "--sglang-projection",
            "vendor",
            "--sglang-kv-cache-dtype",
            "fp8_e4m3",
            "--sglang-kv-gb",
            str(args.kv_gb),
            "--sglang-max-running",
            str(args.max_running),
            "--sglang-context",
            str(args.context),
            "--sglang-adapter-slots",
            str(args.adapter_slots),
            "--sglang-adapter-rank",
            str(args.adapter_rank),
            "--hf-export-dir",
            str(actor_store / "sglang-hf"),
        ])
    if posmem_dir:
        cmd.extend(["--position-memory-dir", str(posmem_dir)])
        if getattr(args, "position_memory_scope", None):
            cmd.extend(["--position-memory-scope", str(args.position_memory_scope)])
        if getattr(args, "position_memory_threshold", None) is not None:
            cmd.extend(["--position-memory-threshold", str(args.position_memory_threshold)])
    if args.t3_compiler_state:
        if engine_mode == "sglang":
            cmd.append("--t3-share-sglang-engine")
        cmd.extend(["--t3-compiler-state", str(args.t3_compiler_state)])
        if args.t3_kb:
            cmd.extend(["--t3-kb", str(args.t3_kb), "--t3-kb-index", args.t3_kb_index])
        if args.t3_seed_kb:
            cmd.extend(["--t3-seed-kb", str(args.t3_seed_kb), "--t3-seed-kb-index", "ivf"])
        if args.t3_native_query_projector:
            cmd.extend(["--t3-native-query-projector", str(args.t3_native_query_projector)])
    return cmd


def build_evolve_command(
    *,
    node_bin: str,
    work_domain: Path,
    tasks_path: Path,
    out_dir: Path,
    args: argparse.Namespace,
    actor_url: str,
) -> list[str]:
    cmd = [
        node_bin,
        str(REPO_ROOT / "ts-host" / "dist" / "cli" / "main.js"),
        "evolve",
        "run",
        str(work_domain),
        "--tasks",
        str(tasks_path),
        "--rl-capture",
        "--executor-temperature",
        str(args.executor_temperature),
        "--architect",
        "--architect-profile",
        str(args.architect_profile),
        "--architect-rounds",
        str(args.architect_rounds),
        "--consolidate-every",
        str(args.consolidate_every),
        "--sandbox",
        str(args.sandbox),
        "--max-seconds",
        str(args.max_seconds),
        "--call-store",
        str(out_dir / "calls"),
        "--out",
        str(out_dir / "exports"),
        "--json",
    ]
    if args.sandbox == "docker" and args.image:
        cmd.extend(["--image", str(args.image)])
    if args.exclusions:
        cmd.extend(["--exclusions", str(args.exclusions)])
    if args.reference_profile:
        cmd.extend(["--reference-profile", str(args.reference_profile)])
    elif args.no_reference_executor:
        cmd.append("--no-reference-executor")
    if args.t3_compiler_state:
        cmd.extend(["--compile-site-url", actor_url])
    weights_dir = work_domain / ".natlang" / "weights"
    if weights_dir.is_dir() and ((weights_dir / "manifest.json").is_file() or (weights_dir / "result.json").is_file()):
        cmd.extend(["--weights", str(weights_dir)])
    return cmd


def wait_for_health(url: str, timeout_s: int = 240) -> None:
    import urllib.request

    deadline = time.time() + timeout_s
    health_url = f"{url.rstrip('/')}/health"
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(health_url, timeout=3) as resp:
                if resp.status == 200:
                    return
        except Exception:
            pass
        time.sleep(2)
    raise TimeoutError(f"Actor did not become healthy at {health_url} within {timeout_s}s")


def main() -> None:
    ap = argparse.ArgumentParser(description="Run a local adapted 1.7B evolve batch with HKB, adapter slots, and promotion.")
    ap.add_argument("--domain-dir", type=Path, required=True)
    ap.add_argument("--tasks", type=Path, required=True)
    ap.add_argument("--out-dir", type=Path, required=True)
    ap.add_argument("--checkpoint", type=Path, required=True)
    ap.add_argument("--checkpoint-sha256", required=True)
    ap.add_argument("--base", type=Path, required=True)
    ap.add_argument("--model-label", default="lfm3-1.7b-adapted")
    ap.add_argument("--port", type=int, default=8410)
    ap.add_argument("--kv-gb", type=int, default=16)
    ap.add_argument("--max-running", type=int, default=64)
    ap.add_argument("--context", type=int, default=65536)
    ap.add_argument("--adapter-slots", type=int, default=4)
    ap.add_argument("--adapter-rank", type=int, default=48)
    ap.add_argument("--t3-compiler-state", type=Path, default=None)
    ap.add_argument("--t3-kb", type=Path, default=None)
    ap.add_argument("--t3-kb-index", default="ivf", choices=("exact", "ivf", "hnsw"))
    ap.add_argument("--t3-seed-kb", type=Path, default=None)
    ap.add_argument("--t3-native-query-projector", type=Path, default=None)
    ap.add_argument("--position-memory-dir", type=Path, default=None,
                    help="Optional train_position_memory.py export directory (position-memory.pt + KB SQLite) for live serving")
    ap.add_argument("--position-memory-scope", default=None)
    ap.add_argument("--position-memory-threshold", type=float, default=None)
    ap.add_argument("--engine", default="auto", choices=("auto", "native", "sglang"),
                    help="Actor engine (default: auto -> native when --position-memory-dir is set, sglang otherwise)")
    ap.add_argument("--architect-profile", default="tinker-inkling-architect")
    ap.add_argument("--reference-profile", default="tinker-inkling")
    ap.add_argument("--no-reference-executor", action="store_true")
    ap.add_argument("--architect-rounds", type=int, default=2)
    ap.add_argument("--consolidate-every", type=int, default=6)
    ap.add_argument("--executor-temperature", type=float, default=0.3)
    ap.add_argument("--sandbox", default="docker", choices=("docker", "git"))
    ap.add_argument("--image", default="natlang-swe-py312:v4")
    ap.add_argument("--max-seconds", type=int, default=420)
    ap.add_argument("--exclusions", type=Path, default=None)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    out_dir = args.out_dir.resolve()
    work_domain = out_dir / "domain"
    actor_store = out_dir / "actor-store"
    node_bin = find_dev_node_bin()
    actor_url = f"http://127.0.0.1:{args.port}"

    actor_cmd = build_actor_command(args, actor_store)
    evolve_cmd = build_evolve_command(
        node_bin=node_bin,
        work_domain=work_domain,
        tasks_path=args.tasks.resolve(),
        out_dir=out_dir,
        args=args,
        actor_url=actor_url,
    )
    promote_cmd = [
        node_bin,
        str(REPO_ROOT / "ts-host" / "dist" / "cli" / "main.js"),
        "evolve",
        "promote",
        str(work_domain),
        "--into",
        str(args.domain_dir.resolve()),
        "--json",
    ]
    if args.exclusions:
        promote_cmd.extend(["--exclusions", str(args.exclusions.resolve())])

    if args.dry_run:
        import json

        print(json.dumps({"actor_cmd": actor_cmd, "evolve_cmd": evolve_cmd, "promote_cmd": promote_cmd}, indent=2))
        return

    for d in (out_dir, out_dir / "exports", out_dir / "calls", out_dir / "converted", actor_store):
        d.mkdir(parents=True, exist_ok=True)
    if work_domain.exists():
        shutil.rmtree(work_domain)
    shutil.copytree(args.domain_dir.resolve(), work_domain)

    actor_log = (out_dir / "actor.log").open("w", encoding="utf-8")
    actor_env = {**os.environ, "HF_HUB_OFFLINE": "1", "OMP_NUM_THREADS": "1", "MKL_NUM_THREADS": "1"}
    proc = subprocess.Popen(actor_cmd, stdout=actor_log, stderr=subprocess.STDOUT, env=actor_env)
    try:
        wait_for_health(actor_url, timeout_s=300)
        evolve_env = {
            **os.environ,
            "NATLANG_SERVER": actor_url,
            "NATLANG_MODEL": str(args.model_label),
            "NATLANG_API_KEY": "local",
        }
        res = subprocess.run(evolve_cmd, env=evolve_env, capture_output=True, text=True, check=False)
        (out_dir / "run_report.json").write_text(res.stdout, encoding="utf-8")
        if res.stderr:
            (out_dir / "evolve.stderr.log").write_text(res.stderr, encoding="utf-8")
        if res.returncode not in (0, 1):
            raise RuntimeError(f"evolve run failed rc={res.returncode}: {res.stderr[-800:]}")

        # Promote verified codebase, KB, and local adaptation artifacts back into the living domain.
        prom = subprocess.run(promote_cmd, capture_output=True, text=True, check=True)
        (out_dir / "promote_report.json").write_text(prom.stdout, encoding="utf-8")
        print(prom.stdout)
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=15)
        except subprocess.TimeoutExpired:
            proc.kill()
        actor_log.close()


if __name__ == "__main__":
    main()
