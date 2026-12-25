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
_NEURALESE_ROOT = str(REPO_ROOT / "training" / "neuralese")
if _NEURALESE_ROOT not in sys.path:
    sys.path.insert(0, _NEURALESE_ROOT)

from natlang_neuralese.common.paths import root as logical_root  # noqa: E402

COPYTREE_IGNORE_PATTERNS = (
    "package_train_episodes.jsonl",
    "chains_train.pkl",
    "*.jsonl.tmp",
    "chains_train.pkl.tmp",
)


def _newest_file(candidates: list[Path]) -> Path | None:
    existing = [p for p in candidates if p.is_file()]
    if not existing:
        return None
    existing.sort(key=lambda p: p.as_posix(), reverse=True)
    return existing[0]


def _is_position_memory_dir(path: Path) -> bool:
    return path.is_dir() and (path / "position-memory.pt").is_file()


def _newest_posmem_dir(candidates: list[Path]) -> Path | None:
    existing = [p for p in candidates if _is_position_memory_dir(p)]
    if not existing:
        return None
    existing.sort(key=lambda p: p.as_posix(), reverse=True)
    return existing[0]


def _is_inkling_steering_path(path: Path) -> bool:
    if path.is_file():
        return path.suffix in (".jsonl", ".pt")
    if not path.is_dir():
        return False
    for name in ("kb-steering-bank.jsonl", "steering_bank.jsonl", "inkling_steering_bank.jsonl"):
        if (path / name).is_file():
            return True
    return any(path.glob("codebook-step-*.pt"))


def _newest_inkling_steering(candidates: list[Path]) -> Path | None:
    existing = [p for p in candidates if _is_inkling_steering_path(p)]
    if not existing:
        return None
    existing.sort(key=lambda p: p.as_posix(), reverse=True)
    return existing[0]


def auto_discover_adaptation_artifacts(
    domain_dir: Path | str | None,
    checkpoint: Path | str | None = None,
    *,
    data_nvme_root: Path | str | None = None,
    data_hdd_root: Path | str | None = None,
    no_t3: bool = False,
    no_position_memory: bool = False,
    no_decision_head: bool = False,
    no_adapter_slots: bool = False,
    no_shared_basis: bool = False,
    no_inkling_steering: bool = False,
) -> dict[str, Any]:
    """Auto-discover all on-disk adaptation artifacts using logical roots (`natlang_neuralese.common.paths`).

    Discovers by default (unless explicitly opted out via `no_*`):
      - T3 Compile-Site JIT (`t3_compiler_state`, `t3_kb`, `t3_seed_kb`, `t3_native_query_projector`, `t3_kb_rollout_log`)
      - Inkling KB Steering bank / codebook (`inkling_steering`)
      - Domain Meta-Bank SGLang Shared Basis (`sglang_shared_basis`)
      - Position-Memory + FFN HyperLoRA export (`position_memory_dir`)
      - Calibrated Decision Head (`decision_head`)
      - Resident SGLang adapter slots (`adapter_slots=4`, `adapter_rank=48`)
    """
    dom = Path(domain_dir).resolve() if domain_dir is not None else None
    ckpt_dirs: list[Path] = []
    if checkpoint is not None:
        raw_ckpt = Path(checkpoint).expanduser()
        raw_dir = raw_ckpt.parent if raw_ckpt.suffix else raw_ckpt
        res_ckpt = raw_ckpt.resolve()
        res_dir = res_ckpt.parent if res_ckpt.suffix else res_ckpt
        for d in (raw_dir, res_dir):
            if d not in ckpt_dirs:
                ckpt_dirs.append(d)
    ckpt_dir = ckpt_dirs[0] if ckpt_dirs else None
    nvme = Path(data_nvme_root).expanduser() if data_nvme_root is not None else logical_root("data_nvme")
    if data_hdd_root is not None:
        hdd: Path | None = Path(data_hdd_root).expanduser()
    elif data_nvme_root is None and not os.environ.get("NATLANG_DATA_NVME"):
        try:
            hdd = logical_root("data_hdd")
        except Exception:
            hdd = None
    elif os.environ.get("NATLANG_DATA_HDD"):
        hdd = Path(os.environ["NATLANG_DATA_HDD"]).expanduser()
    else:
        hdd = None

    t3_compiler_state: Path | None = None
    t3_kb: Path | None = None
    t3_seed_kb: Path | None = None
    t3_native_query_projector: Path | None = None
    if not no_t3:
        # 1. T3 compiler state (domain-local -> checkpoint-local -> logical data_nvme)
        state_direct: list[Path] = []
        if dom is not None:
            state_direct.extend([
                dom / ".natlang" / "t3" / "best-compiler-state.pt",
                dom / ".natlang" / "t3" / "learner-state.pt",
            ])
        for cdir in ckpt_dirs:
            state_direct.extend([
                cdir / "best-compiler-state.pt",
                cdir / "learner-state.pt",
            ])
        t3_compiler_state = next((p for p in state_direct if p.is_file()), None)
        if t3_compiler_state is None:
            search_roots = [r for r in (nvme, hdd) if r is not None and r.is_dir()]
            for root_dir in search_roots:
                for fname in ("best-compiler-state.pt", "learner-state.pt"):
                    bounded = [
                        *root_dir.glob(f"compiler-t2-*/{fname}"),
                        *root_dir.glob(f"compiler-t2-*/*/{fname}"),
                    ]
                    found = _newest_file(bounded)
                    if found is not None:
                        t3_compiler_state = found
                        break
                if t3_compiler_state is not None:
                    break

        # 2. Domain HKB overlay
        if dom is not None:
            overlay = dom / ".natlang" / "hkb" / "hkb_overlay.sqlite"
            if overlay.is_file():
                t3_kb = overlay

        # 3. Spatial seed KB from logical data_nvme
        if nvme.is_dir():
            t3_seed_kb = _newest_file(list(nvme.glob("hindsight-kb-*/knowledge.sqlite")))

        # 4. Native query projector (domain-local -> logical data_nvme)
        if dom is not None:
            dom_nqp = dom / ".natlang" / "hkb" / "native_query_projector.pt"
            if dom_nqp.is_file():
                t3_native_query_projector = dom_nqp
        if t3_native_query_projector is None and nvme.is_dir():
            t3_native_query_projector = _newest_file(
                list(nvme.glob("compiler-t2-*/nqp-*/native_query_projector.pt"))
            )

    position_memory_dir: Path | None = None
    if not no_position_memory:
        pm_direct: list[Path] = []
        if dom is not None:
            pm_direct.extend([
                dom / ".natlang" / "posmem",
                dom / ".natlang" / "position-memory",
            ])
        for cdir in ckpt_dirs:
            pm_direct.append(cdir / "posmem")
        position_memory_dir = next((p for p in pm_direct if _is_position_memory_dir(p)), None)
        if position_memory_dir is None and nvme.is_dir():
            bounded_pm = [
                *nvme.glob("evolve-*/ambitious-wave*/posmem-*"),
                *nvme.glob("evolve-*/ambitious-wave*/seesaw*/posmem"),
                *nvme.glob("evolve-*/posmem-*"),
                *nvme.glob("evolve-seesaw*/posmem"),
                *nvme.glob("seesaw*/posmem"),
                *nvme.glob("ambitious-wave*/seesaw-posmem/posmem"),
                *nvme.glob("posmem-*"),
            ]
            position_memory_dir = _newest_posmem_dir(bounded_pm)

    decision_head: Path | None = None
    if not no_decision_head:
        dh_candidates: list[Path] = []
        for cdir in ckpt_dirs:
            dh_candidates.extend([
                cdir / "decision_head.json",
                cdir / "decision_head" / "decision_head.json",
                cdir / "decision-head" / "decision_head.json",
                cdir / "decision_head.pt",
                cdir / "decision-head" / "decision_head.pt",
            ])
        if dom is not None:
            dh_candidates.extend([
                dom / ".natlang" / "decision_head.json",
                dom / ".natlang" / "decision_head" / "decision_head.json",
                dom / ".natlang" / "decision-head" / "decision_head.json",
                dom / ".natlang" / "decision_head.pt",
                dom / ".natlang" / "decision-head" / "decision_head.pt",
            ])
        decision_head = next((p for p in dh_candidates if p.is_file()), None)

    t3_kb_rollout_log: Path | None = None
    if not no_t3 and t3_kb is not None and dom is not None:
        t3_kb_rollout_log = dom / ".natlang" / "hkb" / "variational_rollouts.jsonl"

    sglang_shared_basis: Path | None = None
    if not no_shared_basis and dom is not None:
        sb_cand = dom / ".natlang" / "meta-bank" / "shared_basis_fp32.safetensors"
        if sb_cand.is_file():
            sglang_shared_basis = sb_cand

    inkling_steering: Path | None = None
    if not no_inkling_steering:
        ink_direct: list[Path] = []
        if dom is not None:
            ink_direct.extend([
                dom / ".natlang" / "inkling-steering",
                dom / ".natlang" / "hkb" / "inkling-steering",
                dom / ".natlang" / "hkb" / "kb-steering-bank.jsonl",
                dom / ".natlang" / "hkb" / "steering_bank.jsonl",
            ])
        for cdir in ckpt_dirs:
            ink_direct.append(cdir / "inkling-steering")
        inkling_steering = next((p for p in ink_direct if _is_inkling_steering_path(p)), None)
        if inkling_steering is None:
            bounded_ink: list[Path] = []
            for root_dir in (r for r in (nvme, hdd) if r is not None and r.is_dir()):
                bounded_ink.extend([
                    *root_dir.glob("evolve-*/ambitious-wave*/*/inkling-steering"),
                    *root_dir.glob("evolve-seesaw*/inkling-steering"),
                    *root_dir.glob("seesaw*/inkling-steering"),
                    *root_dir.glob("inkling-steering*"),
                    *root_dir.glob("inkling-kb-encoder*"),
                ])
            inkling_steering = _newest_inkling_steering(bounded_ink)

    return {
        "t3_compiler_state": t3_compiler_state,
        "t3_kb": t3_kb,
        "t3_seed_kb": t3_seed_kb,
        "t3_native_query_projector": t3_native_query_projector,
        "t3_kb_rollout_log": t3_kb_rollout_log,
        "sglang_shared_basis": sglang_shared_basis,
        "position_memory_dir": position_memory_dir,
        "decision_head": decision_head,
        "inkling_steering": inkling_steering,
        "adapter_slots": 0 if no_adapter_slots else 4,
        "adapter_rank": 48,
    }


def apply_auto_discovery(
    args: argparse.Namespace,
    *,
    data_nvme_root: Path | str | None = None,
) -> dict[str, Any]:
    """Populate unset adaptation flags on `args` via `auto_discover_adaptation_artifacts` and enforce opt-outs."""
    no_t3 = bool(getattr(args, "no_t3", False))
    no_pm = bool(getattr(args, "no_position_memory", False))
    no_dh = bool(getattr(args, "no_decision_head", False))
    no_slots = bool(getattr(args, "no_adapter_slots", False))
    no_sb = bool(getattr(args, "no_shared_basis", False))
    no_ink = bool(getattr(args, "no_inkling_steering", False))

    discovered = auto_discover_adaptation_artifacts(
        getattr(args, "domain_dir", None),
        getattr(args, "checkpoint", None),
        data_nvme_root=data_nvme_root,
        no_t3=no_t3,
        no_position_memory=no_pm,
        no_decision_head=no_dh,
        no_adapter_slots=no_slots,
        no_shared_basis=no_sb,
        no_inkling_steering=no_ink,
    )

    if no_t3:
        args.t3_compiler_state = None
        args.t3_kb = None
        args.t3_seed_kb = None
        args.t3_native_query_projector = None
        args.t3_kb_rollout_log = None
    else:
        if getattr(args, "t3_compiler_state", None) is None:
            args.t3_compiler_state = discovered["t3_compiler_state"]
        if getattr(args, "t3_kb", None) is None:
            args.t3_kb = discovered["t3_kb"]
        if getattr(args, "t3_seed_kb", None) is None:
            args.t3_seed_kb = discovered["t3_seed_kb"]
        if getattr(args, "t3_native_query_projector", None) is None:
            args.t3_native_query_projector = discovered["t3_native_query_projector"]
        if getattr(args, "t3_kb_rollout_log", None) is None:
            if discovered["t3_kb_rollout_log"] is not None:
                args.t3_kb_rollout_log = discovered["t3_kb_rollout_log"]
            elif getattr(args, "t3_kb", None) is not None and getattr(args, "domain_dir", None) is not None:
                args.t3_kb_rollout_log = Path(args.domain_dir).resolve() / ".natlang" / "hkb" / "variational_rollouts.jsonl"

    if no_sb:
        args.sglang_shared_basis = None
    elif getattr(args, "sglang_shared_basis", None) is None:
        args.sglang_shared_basis = discovered["sglang_shared_basis"]

    if no_pm:
        args.position_memory_dir = None
    elif getattr(args, "position_memory_dir", None) is None:
        args.position_memory_dir = discovered["position_memory_dir"]

    if no_dh:
        args.decision_head = None
    elif getattr(args, "decision_head", None) is None:
        args.decision_head = discovered["decision_head"]

    if no_ink:
        args.inkling_steering = None
    elif getattr(args, "inkling_steering", None) is None:
        args.inkling_steering = discovered["inkling_steering"]

    if no_slots:
        args.adapter_slots = 0

    return {
        k: (str(v) if isinstance(v, Path) else v)
        for k, v in discovered.items()
    }


def find_dev_node_bin() -> str:
    home = Path.home()
    candidates = sorted((home / ".local" / "share" / "natlang-dev").glob("node-v24*/bin"))
    if candidates:
        return str(candidates[-1] / "node")
    return shutil.which("node") or "node"


def _sglang_fork_supports_position_memory() -> bool:
    """Return True when the configured SGLang fork advertises native GPU ``NATLANG_POSITION_MEMORY``."""
    try:
        script_dir = str(Path(__file__).resolve().parent)
        if script_dir not in sys.path:
            sys.path.insert(0, script_dir)
        from serve_native_checkpoint import _sglang_fork_supports_position_memory as _probe_pm
        return bool(_probe_pm(argparse.Namespace()))
    except Exception:
        return False


def build_actor_command(args: argparse.Namespace, actor_store: Path) -> list[str]:
    py = sys.executable
    no_pm = bool(getattr(args, "no_position_memory", False))
    no_t3 = bool(getattr(args, "no_t3", False))
    no_dh = bool(getattr(args, "no_decision_head", False))
    no_slots = bool(getattr(args, "no_adapter_slots", False))
    no_sb = bool(getattr(args, "no_shared_basis", False))
    no_ink = bool(getattr(args, "no_inkling_steering", False))

    posmem_dir = None if no_pm else getattr(args, "position_memory_dir", None)
    decision_head = None if no_dh else getattr(args, "decision_head", None)
    t3_state = None if no_t3 else getattr(args, "t3_compiler_state", None)
    sglang_shared_basis = None if no_sb else getattr(args, "sglang_shared_basis", None)
    inkling_steering = None if no_ink else getattr(args, "inkling_steering", None)
    adapter_slots = 0 if no_slots else int(getattr(args, "adapter_slots", 4))
    adapter_rank = int(getattr(args, "adapter_rank", 48))

    req_engine = getattr(args, "engine", "auto") or "auto"
    if req_engine == "auto":
        engine_mode = "sglang" if (not posmem_dir or _sglang_fork_supports_position_memory()) else "native"
    else:
        engine_mode = req_engine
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
            str(adapter_slots),
            "--sglang-adapter-rank",
            str(adapter_rank),
            "--hf-export-dir",
            str(actor_store / "sglang-hf"),
        ])
        if sglang_shared_basis:
            cmd.extend(["--sglang-shared-basis", str(sglang_shared_basis)])
    if posmem_dir:
        cmd.extend(["--position-memory-dir", str(posmem_dir)])
        if getattr(args, "position_memory_scope", None):
            cmd.extend(["--position-memory-scope", str(args.position_memory_scope)])
        if getattr(args, "position_memory_threshold", None) is not None:
            cmd.extend(["--position-memory-threshold", str(args.position_memory_threshold)])
    elif no_pm:
        cmd.append("--no-position-memory")
    if t3_state:
        if engine_mode == "sglang":
            cmd.append("--t3-share-sglang-engine")
        cmd.extend(["--t3-compiler-state", str(t3_state)])
        if getattr(args, "t3_kb", None):
            cmd.extend(["--t3-kb", str(args.t3_kb), "--t3-kb-index", getattr(args, "t3_kb_index", "auto")])
        if getattr(args, "t3_seed_kb", None):
            cmd.extend(["--t3-seed-kb", str(args.t3_seed_kb), "--t3-seed-kb-index", "ivf"])
        if getattr(args, "t3_native_query_projector", None):
            cmd.extend(["--t3-native-query-projector", str(args.t3_native_query_projector)])
        if getattr(args, "t3_kb_rollout_log", None):
            cmd.extend(["--t3-kb-rollout-log", str(args.t3_kb_rollout_log)])
    elif no_t3:
        cmd.append("--no-t3")
    if decision_head:
        cmd.extend(["--decision-head", str(decision_head)])
    elif no_dh:
        cmd.append("--no-decision-head")
    if inkling_steering:
        cmd.extend(["--inkling-steering", str(inkling_steering)])
    elif no_ink:
        cmd.append("--no-inkling-steering")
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
    if not bool(getattr(args, "no_t3", False)) and getattr(args, "t3_compiler_state", None):
        cmd.extend(["--compile-site-url", actor_url])
    weights_dir = work_domain / ".natlang" / "weights"
    if weights_dir.is_dir() and ((weights_dir / "manifest.json").is_file() or (weights_dir / "result.json").is_file()):
        cmd.extend(["--weights", str(weights_dir)])
    return cmd


def copy_domain_for_run(src_domain: Path, dst_domain: Path) -> None:
    """Copy a living domain directory into a run scratch workspace, symlinking heavy read-only adaptation weights."""
    from natlang_neuralese.common.domain_copy import copy_domain_for_ephemeral_run

    copy_domain_for_ephemeral_run(src_domain, dst_domain, include_adaptation=True)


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


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(
        description="Run a local adapted 1.7B evolve batch with auto-discovered HKB, T3 JIT, Position-Memory, Decision Head, adapter slots, and promotion."
    )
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
    ap.add_argument("--no-adapter-slots", action="store_true",
                    help="Opt out of default-on resident SGLang adapter slots (sets --sglang-adapter-slots 0)")
    ap.add_argument("--sglang-shared-basis", type=Path, default=None,
                    help="Optional FP32 shared-basis safetensors (auto-discovered from <domain>/.natlang/meta-bank/shared_basis_fp32.safetensors)")
    ap.add_argument("--no-shared-basis", action="store_true",
                    help="Opt out of default-on auto-discovered domain Meta-Bank shared-basis serving")
    ap.add_argument("--t3-compiler-state", type=Path, default=None)
    ap.add_argument("--t3-kb", type=Path, default=None)
    ap.add_argument("--t3-kb-index", default="auto", choices=("auto", "exact", "ivf", "hnsw"))
    ap.add_argument("--t3-seed-kb", type=Path, default=None)
    ap.add_argument("--t3-native-query-projector", type=Path, default=None)
    ap.add_argument("--t3-kb-rollout-log", type=Path, default=None,
                    help="Optional JSONL log path for T3 KB variational/retrieval rollouts (auto-defaults to <domain>/.natlang/hkb/variational_rollouts.jsonl when T3 KB is active)")
    ap.add_argument("--no-t3", action="store_true",
                    help="Opt out of default-on auto-discovered T3 Compile-Site JIT & HKB")
    ap.add_argument("--position-memory-dir", type=Path, default=None,
                    help="Optional train_position_memory.py export directory (position-memory.pt + KB SQLite) for live serving")
    ap.add_argument("--position-memory-scope", default=None)
    ap.add_argument("--position-memory-threshold", type=float, default=None)
    ap.add_argument("--no-position-memory", action="store_true",
                    help="Opt out of default-on auto-discovered Position-Memory + FFN HyperLoRA serving")
    ap.add_argument("--decision-head", type=Path, default=None,
                    help="Optional calibrated Decision Head (decision_head.json / decision_head.pt or run dir)")
    ap.add_argument("--no-decision-head", action="store_true",
                    help="Opt out of default-on auto-discovered calibrated Decision Head")
    ap.add_argument("--inkling-steering", type=Path, default=None,
                    help="Optional Inkling KB steering bank (kb-steering-bank.jsonl / steering_bank.jsonl), codebook-step-*.pt, or directory containing them")
    ap.add_argument("--no-inkling-steering", action="store_true",
                    help="Opt out of default-on auto-discovered Inkling KB Steering")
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
    ap.add_argument(
        "--parallel-arenas",
        type=int,
        default=1,
        help="Number of independent parallel codebase arenas to evolve round-robin over --tasks (e.g. 3 -> alpha/beta/gamma; default 1)",
    )
    ap.add_argument(
        "--arenas-root",
        type=Path,
        default=None,
        help="Root directory for sibling parallel codebase arenas (default: <data_nvme>/evolve-arenas)",
    )
    ap.add_argument("--dry-run", action="store_true")
    return ap


def _merge_arena_exports(arena_export_dirs: list[Path], merged_out_dir: Path) -> dict[str, int]:
    """Concatenate JSONL training exports from all parallel arenas into one unified exports directory."""
    merged_out_dir.mkdir(parents=True, exist_ok=True)
    counts: dict[str, int] = {}
    filenames = sorted({p.name for d in arena_export_dirs if d.is_dir() for p in d.glob("*.jsonl")})
    for fname in filenames:
        dst = merged_out_dir / fname
        total = 0
        with dst.open("w", encoding="utf-8", newline="\n") as out_fh:
            for d in arena_export_dirs:
                src = d / fname
                if not src.is_file():
                    continue
                for line in src.read_text(encoding="utf-8", errors="ignore").splitlines():
                    if line.strip():
                        out_fh.write(line + "\n")
                        total += 1
        counts[fname] = total
    return counts


def main() -> None:
    import json
    from natlang_neuralese.common.domain_copy import init_parallel_arenas, partition_tasks_round_robin

    ap = build_parser()
    args = ap.parse_args()
    discovered = apply_auto_discovery(args)

    out_dir = args.out_dir.resolve()
    actor_store = out_dir / "actor-store"
    node_bin = find_dev_node_bin()
    actor_url = f"http://127.0.0.1:{args.port}"
    primary_domain = args.domain_dir.resolve()
    n_arenas = max(1, int(getattr(args, "parallel_arenas", 1) or 1))
    arena_domains = (
        init_parallel_arenas(
            primary_domain.name,
            primary_domain=primary_domain,
            arenas_root=args.arenas_root,
            count=n_arenas,
        )
        if n_arenas > 1
        else [primary_domain]
    )

    actor_cmd = build_actor_command(args, actor_store)
    if n_arenas == 1:
        work_domain = out_dir / "domain"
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
            str(primary_domain),
            "--json",
        ]
        if args.exclusions:
            promote_cmd.extend(["--exclusions", str(args.exclusions.resolve())])

        if args.dry_run:
            print(json.dumps({
                "discovered_adaptation": discovered,
                "actor_cmd": actor_cmd,
                "evolve_cmd": evolve_cmd,
                "promote_cmd": promote_cmd,
            }, indent=2))
            return

        for d in (out_dir, out_dir / "exports", out_dir / "calls", out_dir / "converted", actor_store):
            d.mkdir(parents=True, exist_ok=True)
        copy_domain_for_run(primary_domain, work_domain)

        actor_log = (out_dir / "actor.log").open("w", encoding="utf-8")
        actor_env = {
            **os.environ,
            "HF_HUB_OFFLINE": "1",
            "OMP_NUM_THREADS": "1",
            "MKL_NUM_THREADS": "1",
            "NATLANG_NEURALESE_SPAN_IN_CONTEXT": os.environ.get("NATLANG_NEURALESE_SPAN_IN_CONTEXT", "0"),
        }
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
        return

    # Multi-arena round-robin mode: partition single-epoch tasks round-robin across N independent
    # codebases (e.g. alpha/beta/gamma), share one live actor server, promote each arena ONLY into
    # itself, and merge verified exports into out_dir/exports for downstream training.
    all_tasks = json.loads(args.tasks.resolve().read_text(encoding="utf-8"))
    if not isinstance(all_tasks, list):
        raise ValueError(f"Expected JSON task list in {args.tasks}")
    slices = partition_tasks_round_robin(all_tasks, len(arena_domains))

    arena_plans: list[dict[str, Any]] = []
    for idx, (arena_dom, task_slice) in enumerate(zip(arena_domains, slices)):
        aname = "alpha" if idx == 0 else arena_dom.name
        a_out = out_dir / f"arena-{aname}"
        a_work = a_out / "domain"
        a_tasks = a_out / "tasks.json"
        e_cmd = build_evolve_command(
            node_bin=node_bin,
            work_domain=a_work,
            tasks_path=a_tasks,
            out_dir=a_out,
            args=args,
            actor_url=actor_url,
        )
        p_cmd = [
            node_bin,
            str(REPO_ROOT / "ts-host" / "dist" / "cli" / "main.js"),
            "evolve",
            "promote",
            str(a_work),
            "--into",
            str(arena_dom),
            "--json",
        ]
        if args.exclusions:
            p_cmd.extend(["--exclusions", str(args.exclusions.resolve())])
        arena_plans.append({
            "arena": aname,
            "domain": str(arena_dom),
            "out_dir": a_out,
            "work_domain": a_work,
            "tasks_path": a_tasks,
            "tasks": task_slice,
            "evolve_cmd": e_cmd,
            "promote_cmd": p_cmd,
        })

    if args.dry_run:
        print(json.dumps({
            "discovered_adaptation": discovered,
            "parallel_arenas": len(arena_plans),
            "actor_cmd": actor_cmd,
            "arenas": [
                {
                    "arena": ap_item["arena"],
                    "domain": ap_item["domain"],
                    "task_count": len(ap_item["tasks"]),
                    "evolve_cmd": ap_item["evolve_cmd"],
                    "promote_cmd": ap_item["promote_cmd"],
                }
                for ap_item in arena_plans
            ],
        }, indent=2))
        return

    for d in (out_dir, out_dir / "exports", actor_store):
        d.mkdir(parents=True, exist_ok=True)
    for ap_item in arena_plans:
        a_out: Path = ap_item["out_dir"]
        for d in (a_out, a_out / "exports", a_out / "calls"):
            d.mkdir(parents=True, exist_ok=True)
        ap_item["tasks_path"].write_text(json.dumps(ap_item["tasks"], indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        copy_domain_for_run(Path(ap_item["domain"]), ap_item["work_domain"])

    actor_log = (out_dir / "actor.log").open("w", encoding="utf-8")
    actor_env = {
        **os.environ,
        "HF_HUB_OFFLINE": "1",
        "OMP_NUM_THREADS": "1",
        "MKL_NUM_THREADS": "1",
        "NATLANG_NEURALESE_SPAN_IN_CONTEXT": os.environ.get("NATLANG_NEURALESE_SPAN_IN_CONTEXT", "0"),
    }
    proc = subprocess.Popen(actor_cmd, stdout=actor_log, stderr=subprocess.STDOUT, env=actor_env)
    arena_summary: list[dict[str, Any]] = []
    try:
        wait_for_health(actor_url, timeout_s=300)
        evolve_env = {
            **os.environ,
            "NATLANG_SERVER": actor_url,
            "NATLANG_MODEL": str(args.model_label),
            "NATLANG_API_KEY": "local",
        }
        for ap_item in arena_plans:
            if not ap_item["tasks"]:
                continue
            a_out = ap_item["out_dir"]
            res = subprocess.run(ap_item["evolve_cmd"], env=evolve_env, capture_output=True, text=True, check=False)
            (a_out / "run_report.json").write_text(res.stdout, encoding="utf-8")
            if res.stderr:
                (a_out / "evolve.stderr.log").write_text(res.stderr, encoding="utf-8")
            if res.returncode not in (0, 1):
                raise RuntimeError(f"arena {ap_item['arena']} evolve run failed rc={res.returncode}: {res.stderr[-800:]}")
            prom = subprocess.run(ap_item["promote_cmd"], capture_output=True, text=True, check=True)
            (a_out / "promote_report.json").write_text(prom.stdout, encoding="utf-8")
            arena_summary.append({
                "arena": ap_item["arena"],
                "domain": ap_item["domain"],
                "tasks": len(ap_item["tasks"]),
                "returncode": res.returncode,
            })
        merged_counts = _merge_arena_exports([p["out_dir"] / "exports" for p in arena_plans], out_dir / "exports")
        summary_obj = {"parallel_arenas": arena_summary, "merged_exports": merged_counts}
        (out_dir / "arenas_summary.json").write_text(json.dumps(summary_obj, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(summary_obj, indent=2))
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=15)
        except subprocess.TimeoutExpired:
            proc.kill()
        actor_log.close()


if __name__ == "__main__":
    main()
