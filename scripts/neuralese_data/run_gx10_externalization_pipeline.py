#!/usr/bin/env python3
"""Turnkey GX10 GPU Externalization & True-Neuralese Launch Pipeline (Dec 27 handoff).

Chains ALL FOUR externalization pillars cleanly through `scripts/memory_ledger.py` on a freed GX10 GPU:

  Stage 0 (Optional Tinker-to-Local Native LFM3 Distillation, enabled via `--stages 0,A,B,C`):
    Runs `scripts/neuralese_data/distill_tinker_evolve_to_native.py` under `memory_ledger.py` into
    `<out_dir>/stage-0-distill`, emitting a refreshed native LFM3 checkpoint
    (`<out_dir>/stage-0-distill/checkpoint.pt`) and automatically wiring it forward into Stages A, B, and C.

  Stage A (Disk-Backed MoE Sleep Compiler across ALL 4 domains):
    Refreshes per-package LoRAs (`domains/*/packages/*/.natlang/weights/`), domain SVD Meta-Banks &
    SGLang shared bases (`shared_basis_fp32.safetensors` + per-package `shared_basis_core_fp32.safetensors`),
    neural HKB overlays (`hkb_overlay.sqlite`), adaptation priors, and Layer-1 KB consolidation across
    `software-engineering`, `data-analytics`, `knowledge-operations`, and `legal-evidence`.

  Stage B (Differentiable Memory Seesaw + FWEM Memory-Token Reader + Variational T3 HKB + Inkling Steering):
    Runs `evolve_seesaw_driver.py` on the latest native LFM3 checkpoint across all multidomain evolve runs:
      - Phase A:  `train_position_memory.py` (GPU Position-Memory + FFN HyperLoRA + Superposition + FWEM norms)
      - Phase A2: `train_fwem_memory_token_reader.py` -> `<posmem_dir>/memory-token-reader.pt`
      - Phase B:  `train_kb_only_rl.py` (Variational T3 HKB posterior & query-projector RL)
      - Phase C:  `train_inkling_kb_encoder.py` (refreshed Inkling KB Steering bank + codebook)

  Stage C (True-Neuralese SGLang Serving + Paired `with_externalization` vs `plain_small` Held-Out Smoke):
    1. Launches `serve_native_checkpoint.py --engine sglang` with:
       - `NATLANG_NEURALESE_SPAN_IN_CONTEXT=0` (true latent Neuralese splicing)
       - GPU Position-Memory + live FWEM `memory-token-reader.pt` reads
       - Inkling KB Steering (`--inkling-steering`)
       - T3 Compile-Site JIT + HKB `pkg:*` scopes (`--t3-kb`, `--t3-seed-kb`, `--t3-native-query-projector`)
       - Per-package MoE adapter slots (`--sglang-adapter-slots 4 --sglang-adapter-rank 48`) + shared basis
    2. Runs fast paired held-out smoke (`eval_public_10x_benchmark.py run-arm`) for `with_externalization`
       vs `plain_small` (same checkpoint, `--no-t3 --no-position-memory --no-decision-head --no-inkling-steering
       --sglang-adapter-slots 0 --empty-domain --strip-adaptation`), then computes paired `diagnose` + `scorecard`.

All paths resolve through `natlang_neuralese.common.paths` (zero hardcoded machine paths).
"""
from __future__ import annotations

import argparse
import datetime as dt
import glob
import hashlib
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from typing import Any, Mapping, Sequence

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (
    str(REPO_ROOT / "training" / "neuralese"),
    str(REPO_ROOT / "scripts" / "neuralese_data"),
    str(REPO_ROOT / "scripts"),
    str(REPO_ROOT),
):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from evolve_seesaw_driver import _resolve_default_lfm_base  # noqa: E402
from launch_evolve_local_adapted import auto_discover_adaptation_artifacts, find_dev_node_bin  # noqa: E402
from natlang_neuralese.common.hashing import sha256_file_hex_cached  # noqa: E402
from natlang_neuralese.common.paths import root as logical_root  # noqa: E402
from sleep_compiler import discover_all_domains  # noqa: E402

DEFAULT_SMOKE_SUITES = (
    "terminal_bench_2_1,bigcodebench_hard,aider_polyglot,"
    "bird_sql_dev,oolong_synth_test,contractnli_scifact_test"
)
PRODUCTION_DOMAIN_NAMES = frozenset({
    "software-engineering",
    "data-analytics",
    "knowledge-operations",
    "legal-evidence",
})
EXCLUDED_NON_PRODUCTION_DOMAINS = frozenset({
    "game-arenas",
})


def _domain_has_externalization_state(domain_dir: Path) -> bool:
    """Return True if ``domain_dir`` carries real KB, HKB, priors, meta-bank, or package adapter weights."""
    natlang_dir = domain_dir / ".natlang"
    for sub in ("kb", "hkb", "adaptation-priors.json", "meta-bank"):
        if (natlang_dir / sub).exists():
            return True
    pkgs_dir = domain_dir / "packages"
    if pkgs_dir.is_dir():
        for wdir in pkgs_dir.glob("*/.natlang/weights"):
            if wdir.is_dir() and any(wdir.iterdir()):
                return True
    return False


def _filter_production_domains(domains: Sequence[Path]) -> list[Path]:
    """Filter discovered domains to exclude empty / non-production domains like ``domains/game-arenas``."""
    filtered: list[Path] = []
    for d in domains:
        if d.name in EXCLUDED_NON_PRODUCTION_DOMAINS and not _domain_has_externalization_state(d):
            continue
        if d.name in PRODUCTION_DOMAIN_NAMES or _domain_has_externalization_state(d):
            filtered.append(d)
    return filtered


def _read_sqlite_hkb_writer_identities(db_path: Path) -> list[str]:
    if not db_path.is_file():
        return []
    try:
        con = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
        try:
            tables = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if "experience_writer_provenance" not in tables:
                return []
            rows = con.execute("SELECT DISTINCT writer_identity FROM experience_writer_provenance").fetchall()
            return [str(r[0]) for r in rows if r and r[0]]
        finally:
            con.close()
    except Exception:
        return []


def _writer_h_sha12(d: Path) -> str | None:
    wh = d / "writer_H.pt"
    if not wh.is_file():
        return None
    try:
        return hashlib.sha256(wh.read_bytes()).hexdigest()[:12]
    except Exception:
        return None


def _discover_aligned_hkb_warmstart_dir(
    *,
    domains_root: Path,
    domains: Sequence[Path],
    existing_posmem_dir: Path | None,
    data_nvme: Path,
    data_hdd: Path | None,
    explicit_warmstart_dir: Path | None = None,
) -> tuple[Path | None, str | None]:
    """Auto-discover a ``writer_H.pt`` warmstart directory aligned to existing ``pplx-warmstart-writer`` HKB DBs."""
    if explicit_warmstart_dir is not None:
        p = explicit_warmstart_dir.expanduser().resolve()
        sha12 = _writer_h_sha12(p)
        return p, (f"pplx-warmstart-writer:{sha12}" if sha12 else "explicit")

    candidates: list[Path] = []
    seen: set[Path] = set()

    def _add_cand(p: Path | None) -> None:
        if p is None or not p.is_dir():
            return
        rp = p.expanduser().resolve()
        if rp in seen or not (rp / "writer_H.pt").is_file():
            return
        seen.add(rp)
        candidates.append(rp)

    _add_cand(existing_posmem_dir)
    for pat in (
        "evolve-terminal-lego-*/ambitious-wave*/posmem-*",
        "compiler-t2-*/warmstart-*",
        "warmstart-*",
    ):
        matches = sorted(
            (p for p in data_nvme.glob(pat) if p.is_dir() and (p / "writer_H.pt").is_file()),
            key=lambda p: (p.stat().st_mtime, p.as_posix()),
            reverse=True,
        )
        for m in matches:
            _add_cand(m)
    if data_hdd is not None and data_hdd.is_dir():
        for m in sorted(
            (p for p in data_hdd.glob("compiler-t2-*/warmstart-*") if p.is_dir() and (p / "writer_H.pt").is_file()),
            key=lambda p: (p.stat().st_mtime, p.as_posix()),
            reverse=True,
        ):
            _add_cand(m)

    if not candidates:
        return None, None

    cand_by_wid: dict[str, Path] = {}
    for c in candidates:
        sha12 = _writer_h_sha12(c)
        if sha12:
            wid = f"pplx-warmstart-writer:{sha12}"
            cand_by_wid.setdefault(wid, c)

    # Check existing federated + per-domain HKB overlays for a consistent pplx-warmstart-writer identity.
    db_wids: list[str] = []
    for db in (
        domains_root / ".natlang" / "hkb" / "all_domains_overlay.sqlite",
        *[d / ".natlang" / "hkb" / "hkb_overlay.sqlite" for d in domains],
    ):
        for wid in _read_sqlite_hkb_writer_identities(db):
            if wid.startswith("pplx-warmstart-writer:"):
                db_wids.append(wid)

    if db_wids:
        # Prefer the most common (or sole consistent) existing DB writer identity if a matching dir exists.
        counts: dict[str, int] = {}
        for wid in db_wids:
            counts[wid] = counts.get(wid, 0) + 1
        for wid, _ in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0])):
            if wid in cand_by_wid:
                return cand_by_wid[wid], wid

    first = candidates[0]
    sha12 = _writer_h_sha12(first)
    return first, (f"pplx-warmstart-writer:{sha12}" if sha12 else None)


def _resolve_stage_c_decision_head(
    *,
    decision_head: Path | None,
    run_stage_0: bool,
    effective_checkpoint: Path,
    effective_checkpoint_sha: str,
) -> tuple[Path | None, str | None]:
    """Guard Stage C against passing an old checkpoint-bound ``decision_head.json`` into a new checkpoint."""
    if decision_head is None:
        return None, None
    dh_path = Path(decision_head).expanduser().resolve()
    if run_stage_0:
        try:
            dh_in_stage0 = dh_path.is_relative_to(effective_checkpoint.parent.resolve())
        except Exception:
            dh_in_stage0 = False
        if not dh_in_stage0:
            reason = (
                f"skipped_stale_for_stage_0_checkpoint: {dh_path} was calibrated for a prior base checkpoint, "
                f"not fresh Stage 0 output {effective_checkpoint}"
            )
            print(
                json.dumps({"event": "stage_c_decision_head_skipped", "reason": reason}, sort_keys=True),
                file=sys.stderr,
                flush=True,
            )
            return None, reason

    # Also verify explicit checkpoint SHA metadata inside decision_head.json when present.
    if dh_path.is_file() and dh_path.suffix.lower() == ".json":
        try:
            meta = json.loads(dh_path.read_text(encoding="utf-8"))
        except Exception:
            meta = None
        if isinstance(meta, Mapping):
            bound_sha = (
                meta.get("checkpoint_sha256")
                or meta.get("source_checkpoint_sha256")
                or meta.get("base_checkpoint_sha256")
                or meta.get("model_sha256")
            )
            if (
                bound_sha
                and len(str(bound_sha)) == 64
                and len(str(effective_checkpoint_sha)) == 64
                and str(bound_sha).lower() != str(effective_checkpoint_sha).lower()
            ):
                reason = (
                    f"skipped_checkpoint_sha_mismatch: {dh_path} binds {str(bound_sha)[:12]} "
                    f"!= effective checkpoint {str(effective_checkpoint_sha)[:12]}"
                )
                print(
                    json.dumps({"event": "stage_c_decision_head_skipped", "reason": reason}, sort_keys=True),
                    file=sys.stderr,
                    flush=True,
                )
                return None, reason
    return dh_path, None


def _utc_stamp() -> str:
    return dt.datetime.now(dt.timezone.utc).strftime("%Y%m%d-%H%M%S")


def _discover_latest_native_checkpoint(data_nvme: Path) -> Path | None:
    """Locate the newest local native LFM3 checkpoint under `<data_nvme>` without broad crawling."""
    patterns = (
        "evolve-terminal-lego-*/ambitious-wave*/lfm3-1p7b-verified-refresh-*/checkpoint.pt",
        "evolve-terminal-lego-*/ambitious-wave*/lfm3-1p7b-segmented-rl-*/checkpoint.pt",
        "evolve-terminal-lego-*/ambitious-wave*/lfm3-1p7b-inkling-refresh-*/checkpoint.pt",
    )
    candidates: list[Path] = []
    for pat in patterns:
        for p in data_nvme.glob(pat):
            if p.is_file():
                candidates.append(p)
    if not candidates:
        return None
    candidates.sort(key=lambda p: (p.stat().st_mtime, p.as_posix()), reverse=True)
    return candidates[0]


def _resolve_checkpoint_sha256(checkpoint: Path, *, data_nvme: Path | None = None, compute_if_missing: bool = False) -> str | None:
    """Resolve exact 64-hex SHA256 for `checkpoint` from sidecars/receipts (or compute cached hash)."""
    ckpt_dir = checkpoint.parent
    for sidecar in (ckpt_dir / "checkpoint.sha256", ckpt_dir / "sha256.txt"):
        if sidecar.is_file():
            tok = sidecar.read_text(encoding="utf-8", errors="ignore").strip().split()[0]
            if len(tok) == 64 and all(c in "0123456789abcdef" for c in tok.lower()):
                return tok.lower()
    # Check sibling posmem / segmented-rl run metadata referencing this checkpoint
    for meta_path in (
        *ckpt_dir.parent.glob("posmem-*/run.json"),
        *ckpt_dir.parent.glob("lfm3-1p7b-segmented-rl-*/run_config.json"),
    ):
        if not meta_path.is_file():
            continue
        try:
            obj = json.loads(meta_path.read_text(encoding="utf-8"))
        except Exception:
            continue
        ref = obj.get("checkpoint") or (obj.get("options") or {}).get("checkpoint")
        sha = obj.get("checkpoint_sha256") or obj.get("source_sha256")
        if ref and sha and len(str(sha)) == 64:
            try:
                if Path(ref).resolve() == checkpoint.resolve():
                    return str(sha).lower()
            except OSError:
                if str(ref) == str(checkpoint):
                    return str(sha).lower()
    if compute_if_missing and checkpoint.is_file():
        return sha256_file_hex_cached(checkpoint)
    return None


def _discover_held_manifests(data_nvme: Path) -> list[Path]:
    ops_root = data_nvme / "lfm3-rl-dgx-20261029" / "ops"
    found: list[Path] = []
    for name in ("held-v2", "held-v3", "held-v4"):
        m = ops_root / name / "manifest.json"
        if m.is_file():
            found.append(m)
    return found


def _default_runs_globs(data_nvme: Path) -> list[str]:
    globs: list[str] = []
    stream_root = data_nvme / "evolve-single-epoch-stream"
    if stream_root.is_dir():
        globs.append(str(stream_root / "run-*"))
        if any(stream_root.glob("free-nim-nemotron550b-gold-*")):
            globs.append(str(stream_root / "free-nim-nemotron550b-gold-*"))
    lego_root = data_nvme / "evolve-terminal-lego-20261215"
    if lego_root.is_dir() and any(lego_root.glob("run-*batch*")):
        globs.append(str(lego_root / "run-*batch*"))
    # Include high-performing Tinker online RL runs (v13..v18+) carrying recorded-rollouts / evolve-opsd-twins.
    for root in (data_nvme / "lfm3-rl-dgx-20261029" / "ops", data_nvme):
        if not root.is_dir():
            continue
        for pat in ("tinker-online-evolve-rl-v1[3-9]*", "tinker-online-evolve-rl-v[2-9][0-9]*"):
            matches = [
                p
                for p in sorted(root.glob(pat))
                if p.is_dir()
                and (
                    any(p.glob("recorded-rollouts*.jsonl*"))
                    or any(p.glob("evolve-opsd-twins*.jsonl*"))
                )
            ]
            if matches:
                globs.append(str(root / pat))
    return globs


_TINKER_VERSION_RE = re.compile(r'tinker-online-evolve-rl-v(\d+)\b')


def _resolve_distill_tinker_runs(
    raw_specs: Sequence[str],
    *,
    data_nvme: Path,
    fallback_runs: Sequence[str] = (),
) -> list[Path]:
    """Resolve explicit `--distill-tinker-runs` (paths/globs/comma-lists) or auto-discover Tinker RL runs + stream runs.

    Searches both ``<data_nvme>/lfm3-rl-dgx-20261029/ops`` and ``<data_nvme>`` for ``tinker-online-evolve-rl*``
    and ``tinker-rl-*``, prioritizing recent high-performing runs (``v13..v17+``) plus stream runs (``fallback_runs``).
    """
    found: list[Path] = []
    seen: set[Path] = set()

    def _add(p: Path) -> None:
        rp = p.expanduser().resolve()
        if rp not in seen:
            seen.add(rp)
            found.append(rp)

    if raw_specs:
        for spec in raw_specs:
            for item in str(spec).split(","):
                tok = item.strip()
                if not tok:
                    continue
                if any(ch in tok for ch in "*?["):
                    for m in sorted(glob.glob(tok, recursive=True)):
                        mp = Path(m)
                        if mp.is_dir():
                            _add(mp)
                else:
                    _add(Path(tok))
        return found

    search_roots = [
        data_nvme / "lfm3-rl-dgx-20261029" / "ops",
        data_nvme,
    ]
    tinker_cands: list[Path] = []
    seen_cands: set[Path] = set()
    for root in search_roots:
        if not root.is_dir():
            continue
        for pat in ("tinker-online-evolve-rl*", "tinker-rl-*"):
            for cand in sorted(root.glob(pat)):
                if not cand.is_dir():
                    continue
                rc = cand.expanduser().resolve()
                if rc not in seen_cands:
                    seen_cands.add(rc)
                    tinker_cands.append(rc)

    # Prioritize recent high-performing runs (v13..v17+) in descending version order when present;
    # fall back to all matched tinker runs if none are versioned >= 13 (e.g., isolated test fixtures).
    high_ver: list[tuple[int, str, Path]] = []
    other_tinker: list[Path] = []
    for cand in tinker_cands:
        m = _TINKER_VERSION_RE.search(cand.name)
        if m and int(m.group(1)) >= 13:
            high_ver.append((int(m.group(1)), cand.name, cand))
        else:
            other_tinker.append(cand)

    if high_ver:
        high_ver.sort(key=lambda item: (-item[0], item[1]))
        for _, _, cand in high_ver:
            _add(cand)
    else:
        for cand in other_tinker:
            _add(cand)

    # Also include multidomain stream runs (which carry converted/opsd_twins.jsonl[.gz] & executor_rollouts).
    for fb in fallback_runs:
        fb_p = Path(fb)
        if fb_p.is_dir():
            _add(fb_p)
    return found


def _build_ledger_wrapper(
    *,
    python_bin: str,
    unit: str,
    budget_gb: float,
    priority: str,
    cmd: Sequence[str],
    extra_env: dict[str, str] | None = None,
    wait_exit: bool = True,
    offline_hf: bool = True,
) -> list[str]:
    node_bin = find_dev_node_bin()
    node_dir = str(Path(node_bin).parent) if "/" in node_bin else ""
    base_path = os.environ.get("PATH", "/usr/local/bin:/usr/bin:/bin")
    eff_path = f"{node_dir}:{base_path}" if (node_dir and node_dir not in base_path) else base_path
    py_path = ":".join([
        str(REPO_ROOT / "training" / "neuralese"),
        str(REPO_ROOT),
        str(REPO_ROOT / "scripts"),
        str(REPO_ROOT / "scripts" / "neuralese_data"),
    ])
    env_map: dict[str, str] = {
        "NATLANG_REPO": str(REPO_ROOT),
        "PYTHONPATH": py_path,
        "OMP_NUM_THREADS": "1",
        "MKL_NUM_THREADS": "1",
        "NATLANG_NEURALESE_SPAN_IN_CONTEXT": "0",
        "PATH": eff_path,
    }
    if offline_hf:
        env_map["HF_HUB_OFFLINE"] = "1"
    if extra_env:
        env_map.update(extra_env)

    wrapped: list[str] = [
        python_bin,
        str(REPO_ROOT / "scripts" / "memory_ledger.py"),
        "run",
        "--no-resumable",
        "--priority",
        str(priority),
        "--unit",
        str(unit),
        "--budget-gb",
        str(budget_gb),
    ]
    if wait_exit:
        wrapped.append("--wait-exit")
    for k, v in env_map.items():
        wrapped.extend(["--env", f"{k}={v}"])
    wrapped.append("--")
    wrapped.extend(str(c) for c in cmd)
    return wrapped


def _resolve_inputs(args: argparse.Namespace) -> dict[str, Any]:
    data_nvme = (
        Path(args.data_nvme).expanduser().resolve()
        if getattr(args, "data_nvme", None) is not None
        else logical_root("data_nvme")
    )
    try:
        data_hdd: Path | None = (
            Path(args.data_hdd).expanduser().resolve()
            if getattr(args, "data_hdd", None) is not None
            else logical_root("data_hdd")
        )
    except Exception:
        data_hdd = None
    hindsight_kb_root = (
        Path(args.hindsight_kb_root).expanduser().resolve()
        if getattr(args, "hindsight_kb_root", None) is not None
        else logical_root("hindsight_kb")
    )

    domains_root = (
        Path(args.domains_root).expanduser().resolve()
        if getattr(args, "domains_root", None) is not None
        else (REPO_ROOT / "domains")
    )
    raw_domains = discover_all_domains(domains_root)
    domains = _filter_production_domains(raw_domains)
    excluded_domains = [d for d in raw_domains if d not in domains]
    primary_domain = (
        Path(args.primary_domain).expanduser().resolve()
        if getattr(args, "primary_domain", None) is not None
        else (domains_root / "software-engineering")
    )

    checkpoint = (
        Path(args.checkpoint).expanduser()
        if getattr(args, "checkpoint", None) is not None
        else _discover_latest_native_checkpoint(data_nvme)
    )
    if checkpoint is None:
        raise FileNotFoundError(
            "Could not auto-discover native LFM3 checkpoint under data_nvme; pass --checkpoint PATH"
        )
    ckpt_sha = getattr(args, "checkpoint_sha256", None) or _resolve_checkpoint_sha256(
        checkpoint,
        data_nvme=data_nvme,
        compute_if_missing=not bool(getattr(args, "dry_run", False)),
    )
    base_model = (
        Path(args.base).expanduser().resolve()
        if getattr(args, "base", None) is not None
        else _resolve_default_lfm_base(checkpoint, primary_domain)
    )
    if base_model is None:
        raise FileNotFoundError("Could not auto-discover LFM3-1.7B HF base snapshot; pass --base PATH")

    discovered = auto_discover_adaptation_artifacts(
        primary_domain if primary_domain.is_dir() else None,
        checkpoint,
        data_nvme_root=data_nvme,
        data_hdd_root=data_hdd,
    )

    unified_shared_basis = domains_root / ".natlang" / "meta-bank" / "shared_basis_fp32.safetensors"
    federated_hkb_overlay = domains_root / ".natlang" / "hkb" / "all_domains_overlay.sqlite"

    t3_state = args.t3_compiler_state or discovered.get("t3_compiler_state")
    t3_kb = args.t3_kb or (federated_hkb_overlay if federated_hkb_overlay.is_file() else discovered.get("t3_kb"))
    t3_seed_kb = args.t3_seed_kb or discovered.get("t3_seed_kb")
    t3_nqp = args.t3_native_query_projector or discovered.get("t3_native_query_projector")
    existing_posmem = args.existing_posmem_dir or discovered.get("position_memory_dir")
    existing_inkling = args.inkling_steering or discovered.get("inkling_steering")
    decision_head = args.decision_head or discovered.get("decision_head")
    shared_basis = args.sglang_shared_basis or (
        unified_shared_basis if unified_shared_basis.is_file() else discovered.get("sglang_shared_basis")
    )

    manifests = (
        [Path(m).expanduser().resolve() for m in args.manifest]
        if args.manifest
        else _discover_held_manifests(data_nvme)
    )
    runs_globs = list(args.runs_glob) if args.runs_glob else _default_runs_globs(data_nvme)
    matched_runs = sorted({
        str(Path(m).resolve())
        for pat in runs_globs
        for m in glob.glob(pat, recursive=True)
        if Path(m).is_dir()
    })
    distill_tinker_runs = _resolve_distill_tinker_runs(
        getattr(args, "distill_tinker_runs", ()) or (),
        data_nvme=data_nvme,
        fallback_runs=matched_runs,
    )

    suite_dir = (
        Path(args.suite_dir).expanduser().resolve()
        if getattr(args, "suite_dir", None) is not None
        else (data_nvme / "public-10x-benchmark-20261220")
    )

    out_dir = (
        Path(args.out_dir).expanduser().resolve()
        if getattr(args, "out_dir", None) is not None
        else (data_nvme / f"gx10-externalization-{args.run_id}")
    )

    aligned_hkb_warmstart_dir, aligned_hkb_writer_id = _discover_aligned_hkb_warmstart_dir(
        domains_root=domains_root,
        domains=domains,
        existing_posmem_dir=existing_posmem,
        data_nvme=data_nvme,
        data_hdd=data_hdd,
        explicit_warmstart_dir=getattr(args, "hkb_warmstart_dir", None),
    )

    return {
        "data_nvme": data_nvme,
        "data_hdd": data_hdd,
        "hindsight_kb_root": hindsight_kb_root,
        "domains_root": domains_root,
        "domains": domains,
        "raw_domains": raw_domains,
        "excluded_domains": excluded_domains,
        "primary_domain": primary_domain,
        "checkpoint": checkpoint,
        "checkpoint_sha256": ckpt_sha or "<RESOLVE_ON_LIVE_RUN>",
        "base_model": base_model,
        "t3_compiler_state": t3_state,
        "t3_kb": t3_kb,
        "t3_seed_kb": t3_seed_kb,
        "t3_native_query_projector": t3_nqp,
        "existing_posmem_dir": existing_posmem,
        "aligned_hkb_warmstart_dir": aligned_hkb_warmstart_dir,
        "aligned_hkb_writer_identity": aligned_hkb_writer_id,
        "existing_inkling_steering": existing_inkling,
        "decision_head": decision_head,
        "shared_basis": shared_basis,
        "manifests": manifests,
        "runs_globs": runs_globs,
        "matched_runs": matched_runs,
        "matched_run_count": len(matched_runs),
        "distill_tinker_runs": distill_tinker_runs,
        "suite_dir": suite_dir,
        "out_dir": out_dir,
    }


def build_pipeline_plan(args: argparse.Namespace) -> dict[str, Any]:
    """Build the complete, memory-ledgered Stage 0 (optional) + Stage A + Stage B + Stage C execution plan."""
    inputs = _resolve_inputs(args)
    py = args.python_bin or sys.executable
    node_bin = find_dev_node_bin()
    out_dir: Path = inputs["out_dir"]
    run_id = str(args.run_id)
    selected_stages = {s.strip().upper() for s in str(args.stages).split(",") if s.strip()}
    run_stage_0 = "0" in selected_stages

    # Stage 0 (optional): Tinker-to-Local Native LFM3 Distillation -> refreshed checkpoint.pt
    stage_0_dir = out_dir / "stage-0-distill"
    stage_0_checkpoint = stage_0_dir / "checkpoint.pt"
    effective_checkpoint = stage_0_checkpoint if run_stage_0 else inputs["checkpoint"]
    effective_checkpoint_sha = (
        "<STAGE_0_DISTILLED_SHA256>" if run_stage_0 else inputs["checkpoint_sha256"]
    )
    stage_0_runs = list(inputs["distill_tinker_runs"])
    distill_steps = getattr(args, "distill_steps", None)
    distill_epochs = int(getattr(args, "distill_epochs", 2))
    distill_teacher_sampler = getattr(args, "distill_teacher_sampler", None)
    stage_0_budget_gb = float(getattr(args, "stage_0_budget_gb", 48.0))
    stage_0_activation_gb = round(max(8.0, stage_0_budget_gb * 0.50), 1)
    stage_0_fetches_tinker = bool(distill_teacher_sampler and not args.no_tinker_topk)

    stage_0_inner: list[str] = [
        py,
        "-u",
        str(REPO_ROOT / "scripts" / "neuralese_data" / "distill_tinker_evolve_to_native.py"),
        "--out-dir",
        str(stage_0_dir),
        "--student-model",
        str(inputs["base_model"]),
        "--checkpoint",
        str(inputs["checkpoint"]),
        "--trainer",
        "exp0_sft",
        "--epochs",
        str(distill_epochs),
        "--activation-gb",
        str(stage_0_activation_gb),
        "--ledger-unit",
        f"gx10-ext-stage-0-{run_id}",
        "--ledger-budget-gb",
        str(int(round(stage_0_budget_gb))),
    ]
    for rdir in stage_0_runs:
        stage_0_inner.extend(["--run-dir", str(rdir)])
    for m in inputs["manifests"]:
        stage_0_inner.extend(["--held-manifest", str(m)])
    if distill_teacher_sampler:
        stage_0_inner.extend(["--teacher-sampler-path", str(distill_teacher_sampler)])
        if not args.no_tinker_topk:
            stage_0_inner.append("--fetch-teacher-topk")
    if distill_steps is not None and int(distill_steps) > 0:
        stage_0_inner.extend(["--max-steps", str(int(distill_steps)), "--write-checkpoint"])

    stage_0_env: dict[str, str] = {"NATLANG_ALLOW_UNREGISTERED_DATA": "1"}
    if distill_steps is not None and int(distill_steps) > 0:
        stage_0_env["NATLANG_DISTILL_MAX_STEPS"] = str(int(distill_steps))

    stage_0_cmd = _build_ledger_wrapper(
        python_bin=py,
        unit=f"gx10-ext-stage-0-{run_id}",
        budget_gb=stage_0_budget_gb,
        priority=str(args.priority),
        cmd=stage_0_inner,
        extra_env=stage_0_env,
        offline_hf=not stage_0_fetches_tinker,
    )

    # Stage A: Sleep Compiler across ALL production domains (excluding empty non-production domains like game-arenas)
    sleep_work_dir = out_dir / "stage-a-sleep-work"
    sleep_report = out_dir / "stage-a-sleep-report.json"
    stage_a_domain_args: list[str]
    if inputs["excluded_domains"]:
        stage_a_domain_args = []
        for dom_path in inputs["domains"]:
            stage_a_domain_args.extend(["--domain", str(dom_path)])
    else:
        stage_a_domain_args = ["--all-domains"]
    stage_a_inner: list[str] = [
        py,
        str(REPO_ROOT / "scripts" / "neuralese_data" / "sleep_compiler.py"),
        *stage_a_domain_args,
        "--domains-root",
        str(inputs["domains_root"]),
        "--work-dir",
        str(sleep_work_dir),
        "--base-model",
        str(inputs["base_model"]),
        "--checkpoint",
        str(effective_checkpoint),
        "--lora-rank",
        str(int(args.lora_rank)),
        "--min-package-episodes",
        str(int(args.min_package_episodes)),
        "--growth-threshold",
        str(int(args.growth_threshold)),
        "--train-adapters",
        "--train-budget-gb",
        str(float(args.sleep_train_budget_gb)),
        "--train-priority",
        str(args.priority),
        "--node-bin",
        str(node_bin),
        "--python-bin",
        str(py),
        "--report-out",
        str(sleep_report),
    ]
    for pat in inputs["runs_globs"]:
        stage_a_inner.extend(["--runs-glob", pat])
    for m in inputs["manifests"]:
        stage_a_inner.extend(["--manifest", str(m)])
    hkb_warmstart_dir: Path | None = inputs["aligned_hkb_warmstart_dir"]
    explicit_hkb_writer = getattr(args, "hkb_writer_checkpoint", None)
    if explicit_hkb_writer is not None:
        hkb_writer_ckpt: Path | None = explicit_hkb_writer
    elif hkb_warmstart_dir is not None:
        # Keep --hkb-writer-checkpoint strictly aligned with --hkb-warmstart-dir so Stage A & Stage B share one key space.
        hkb_writer_ckpt = (
            inputs["existing_posmem_dir"]
            if (
                inputs["existing_posmem_dir"] is not None
                and _writer_h_sha12(inputs["existing_posmem_dir"]) == _writer_h_sha12(hkb_warmstart_dir)
            )
            else None
        )
    else:
        hkb_writer_ckpt = inputs["existing_posmem_dir"]

    if hkb_warmstart_dir is not None:
        stage_a_inner.extend(["--hkb-warmstart-dir", str(hkb_warmstart_dir)])
    if hkb_writer_ckpt is not None:
        stage_a_inner.extend(["--hkb-writer-checkpoint", str(hkb_writer_ckpt)])
    if args.no_tinker_topk:
        stage_a_inner.append("--no-tinker-topk-distill")

    stage_a_cmd = _build_ledger_wrapper(
        python_bin=py,
        unit=f"gx10-ext-stage-a-{run_id}",
        budget_gb=float(args.stage_a_budget_gb),
        priority=str(args.priority),
        cmd=stage_a_inner,
        extra_env={"NATLANG_ALLOW_UNREGISTERED_DATA": "1"},
        offline_hf=bool(args.no_tinker_topk),
    )

    # Prefer fresh Stage A cross-domain outputs (unified Meta-Bank + federated multi-domain HKB overlay)
    # over stale pre-Stage-0 auto-discovered single-domain paths unless explicitly overridden via CLI.
    stage_a_unified_shared_basis = inputs["domains_root"] / ".natlang" / "meta-bank" / "shared_basis_fp32.safetensors"
    stage_a_federated_hkb = inputs["domains_root"] / ".natlang" / "hkb" / "all_domains_overlay.sqlite"
    effective_t3_kb = (
        args.t3_kb
        if args.t3_kb is not None
        else (
            stage_a_federated_hkb
            if ("A" in selected_stages or stage_a_federated_hkb.is_file())
            else (inputs["t3_kb"] or (inputs["primary_domain"] / ".natlang" / "hkb" / "hkb_overlay.sqlite"))
        )
    )
    effective_shared_basis = (
        args.sglang_shared_basis
        if args.sglang_shared_basis is not None
        else (
            stage_a_unified_shared_basis
            if ("A" in selected_stages or stage_a_unified_shared_basis.is_file())
            else (inputs["shared_basis"] or (inputs["primary_domain"] / ".natlang" / "meta-bank" / "shared_basis_fp32.safetensors"))
        )
    )

    # Stage B: Seesaw Position-Memory + FWEM Memory-Token Reader + Variational T3 HKB + Inkling Steering
    seesaw_work = out_dir / "stage-b-seesaw"
    stage_b_posmem_dir = seesaw_work / "posmem"
    stage_b_steering_dir = seesaw_work / "inkling-steering"
    stage_b_inner: list[str] = [
        py,
        "-u",
        str(REPO_ROOT / "scripts" / "neuralese_data" / "evolve_seesaw_driver.py"),
        "--domain-dir",
        str(inputs["primary_domain"]),
        "--work-dir",
        str(seesaw_work),
        "--checkpoint",
        str(effective_checkpoint),
        "--hindsight-kb-root",
        str(inputs["hindsight_kb_root"]),
        "--lfm-base",
        str(inputs["base_model"]),
        "--top-k",
        str(int(args.posmem_top_k)),
        "--neg-margin",
        f"{float(args.posmem_neg_margin):.2f}",
        "--swapped-control-prob",
        f"{float(args.posmem_swapped_control_prob):.2f}",
        "--seesaw-steps",
        str(int(args.seesaw_steps)),
        "--cycles",
        str(int(args.seesaw_cycles)),
        "--ffn-lora-rank",
        str(int(args.ffn_lora_rank)),
        "--superposition-compression-ratio",
        f"{float(args.superposition_compression_ratio):.2f}",
        "--freeze-backbone-mlp",
        "--warmup-fixed-reads",
        str(int(args.warmup_fixed_reads)),
        "--match-embed-rms",
        "--memory-token-reader",
        "--mtr-steps",
        str(int(args.mtr_steps)),
        "--mtr-warmup-fixed-reads",
        str(int(args.mtr_warmup_fixed_reads)),
        "--steering-out",
        str(stage_b_steering_dir),
    ]
    for pat in inputs["runs_globs"]:
        stage_b_inner.extend(["--runs-glob", pat])
    for m in inputs["manifests"]:
        stage_b_inner.extend(["--manifest", str(m)])
    if inputs["t3_compiler_state"] is not None:
        stage_b_inner.extend(["--t2-state", str(inputs["t3_compiler_state"])])
    if effective_t3_kb is not None:
        stage_b_inner.extend(["--kb-overlay", str(effective_t3_kb)])
    if hkb_writer_ckpt is not None:
        stage_b_inner.extend(["--hkb-writer-checkpoint", str(hkb_writer_ckpt)])
    if hkb_warmstart_dir is not None:
        stage_b_inner.extend(["--hkb-warmstart-dir", str(hkb_warmstart_dir)])
    if args.no_inkling_steering_train:
        stage_b_inner.append("--no-inkling-steering")

    stage_b_cmd = _build_ledger_wrapper(
        python_bin=py,
        unit=f"gx10-ext-stage-b-{run_id}",
        budget_gb=float(args.stage_b_budget_gb),
        priority=str(args.priority),
        cmd=stage_b_inner,
        extra_env={"NATLANG_ALLOW_UNREGISTERED_DATA": "1"},
    )

    # Stage C: True-Neuralese SGLang Server (full externalization) + paired held-out smoke vs plain_small
    serve_posmem_dir = (
        stage_b_posmem_dir
        if "B" in selected_stages
        else (inputs["existing_posmem_dir"] or stage_b_posmem_dir)
    )
    serve_inkling_dir = (
        stage_b_steering_dir
        if ("B" in selected_stages and not args.no_inkling_steering_train and inputs["t3_compiler_state"] is not None)
        else inputs["existing_inkling_steering"]
    )
    serve_shared_basis = effective_shared_basis
    serve_t3_kb = effective_t3_kb
    t3_rollout_log = inputs["primary_domain"] / ".natlang" / "hkb" / "variational_rollouts.jsonl"
    stage_c_decision_head, decision_head_skipped_reason = _resolve_stage_c_decision_head(
        decision_head=inputs["decision_head"],
        run_stage_0=run_stage_0,
        effective_checkpoint=effective_checkpoint,
        effective_checkpoint_sha=effective_checkpoint_sha,
    )

    pinned_manifest_path = out_dir / "pinned_externalization_manifest.json"
    pinned_manifest = {
        "schema": "natlang.pinned-adaptation-manifest/1",
        "generated_at": _utc_stamp(),
        "checkpoint": str(effective_checkpoint),
        "checkpoint_sha256": effective_checkpoint_sha,
        "true_neuralese_span_in_context": 0,
        "artifacts": {
            "t3_compiler_state": str(inputs["t3_compiler_state"]) if inputs["t3_compiler_state"] else None,
            "t3_kb": str(serve_t3_kb) if serve_t3_kb else None,
            "t3_seed_kb": str(inputs["t3_seed_kb"]) if inputs["t3_seed_kb"] else None,
            "t3_native_query_projector": str(inputs["t3_native_query_projector"]) if inputs["t3_native_query_projector"] else None,
            "t3_kb_rollout_log": str(t3_rollout_log),
            "sglang_shared_basis": str(serve_shared_basis) if serve_shared_basis else None,
            "position_memory_dir": str(serve_posmem_dir) if serve_posmem_dir else None,
            "decision_head": str(stage_c_decision_head) if stage_c_decision_head else None,
            "inkling_steering": str(serve_inkling_dir) if serve_inkling_dir else None,
        },
    }

    ext_store = out_dir / "stage-c-actor-externalized"
    ext_actor_inner: list[str] = [
        py,
        "-u",
        str(REPO_ROOT / "scripts" / "neuralese_data" / "serve_native_checkpoint.py"),
        "--store-dir",
        str(ext_store),
        "--checkpoint",
        str(effective_checkpoint),
        "--checkpoint-sha256",
        str(effective_checkpoint_sha),
        "--base",
        str(inputs["base_model"]),
        "--port",
        str(int(args.port)),
        "--prompt-rendering",
        "full",
        "--engine",
        "sglang",
        "--sglang-projection",
        "vendor",
        "--sglang-kv-cache-dtype",
        "fp8_e4m3",
        "--sglang-kv-gb",
        str(int(args.kv_gb)),
        "--sglang-max-running",
        str(int(args.max_running)),
        "--sglang-context",
        str(int(args.context)),
        "--sglang-adapter-slots",
        str(int(args.adapter_slots)),
        "--sglang-adapter-rank",
        str(int(args.lora_rank)),
        "--hf-export-dir",
        str(ext_store / "sglang-hf"),
    ]
    if serve_shared_basis is not None:
        ext_actor_inner.extend(["--sglang-shared-basis", str(serve_shared_basis)])
    if serve_posmem_dir is not None:
        ext_actor_inner.extend(["--position-memory-dir", str(serve_posmem_dir), "--position-memory-scope", "*"])
    if inputs["t3_compiler_state"] is not None:
        ext_actor_inner.extend([
            "--t3-share-sglang-engine",
            "--t3-compiler-state",
            str(inputs["t3_compiler_state"]),
        ])
        if serve_t3_kb is not None:
            ext_actor_inner.extend(["--t3-kb", str(serve_t3_kb), "--t3-kb-index", "auto"])
        if inputs["t3_seed_kb"] is not None:
            ext_actor_inner.extend(["--t3-seed-kb", str(inputs["t3_seed_kb"]), "--t3-seed-kb-index", "ivf"])
        if inputs["t3_native_query_projector"] is not None:
            ext_actor_inner.extend(["--t3-native-query-projector", str(inputs["t3_native_query_projector"])])
        ext_actor_inner.extend(["--t3-kb-rollout-log", str(t3_rollout_log)])
    if serve_inkling_dir is not None:
        ext_actor_inner.extend(["--inkling-steering", str(serve_inkling_dir)])
    if stage_c_decision_head is not None:
        ext_actor_inner.extend(["--decision-head", str(stage_c_decision_head)])

    chunky_endpoint = getattr(args, "chunky_endpoint", None)
    stage_c_actor_env: dict[str, str] = {"NATLANG_NEURALESE_SPAN_IN_CONTEXT": "0"}
    stage_c_ext_smoke_env: dict[str, str] = {"NATLANG_NEURALESE_SERVER": "1"}
    if chunky_endpoint:
        stage_c_actor_env["NATLANG_CHUNKY_URL"] = str(chunky_endpoint)
        stage_c_ext_smoke_env["NATLANG_CHUNKY_URL"] = str(chunky_endpoint)

    ext_actor_unit = f"gx10-ext-actor-full-{run_id}"
    ext_actor_cmd = _build_ledger_wrapper(
        python_bin=py,
        unit=ext_actor_unit,
        budget_gb=float(args.stage_c_actor_budget_gb),
        priority=str(args.priority),
        cmd=ext_actor_inner,
        extra_env=stage_c_actor_env,
        wait_exit=False,
    )

    smoke_root = out_dir / "stage-c-paired-smoke"
    ext_arm_dir = smoke_root / "with_externalization"
    plain_arm_dir = smoke_root / "plain_small"
    actor_url = f"http://127.0.0.1:{int(args.port)}"

    smoke_limit = getattr(args, "smoke_limit", None)
    smoke_fast_pulse = bool(getattr(args, "smoke_fast_pulse", True)) and not (
        smoke_limit is not None and int(smoke_limit) > 0
    )
    smoke_selection_args: list[str]
    if smoke_fast_pulse:
        smoke_selection_args = [
            "--fast-pulse",
            "--pulse-per-suite",
            str(int(getattr(args, "smoke_pulse_per_suite", 5) or 5)),
        ]
    else:
        smoke_selection_args = ["--limit", str(int(smoke_limit or 2))]

    ext_smoke_inner = [
        py,
        "-u",
        str(REPO_ROOT / "scripts" / "neuralese_data" / "eval_public_10x_benchmark.py"),
        "run-arm",
        "--arm",
        "with_externalization",
        "--suite-dir",
        str(inputs["suite_dir"]),
        "--suites",
        str(args.smoke_suites),
        *smoke_selection_args,
        "--server",
        actor_url,
        "--model",
        str(args.model_label),
        "--out-dir",
        str(ext_arm_dir),
        "--domains-dir",
        str(inputs["domains_root"]),
        "--compile-site-url",
        actor_url,
        "--neuralese-server",
        "--max-seconds",
        str(int(args.smoke_max_seconds)),
    ]
    if stage_c_decision_head is not None:
        ext_smoke_inner.extend(["--decision-head", str(stage_c_decision_head)])
    ext_smoke_cmd = _build_ledger_wrapper(
        python_bin=py,
        unit=f"gx10-ext-smoke-full-{run_id}",
        budget_gb=float(args.smoke_budget_gb),
        priority="medium",
        cmd=ext_smoke_inner,
        extra_env=stage_c_ext_smoke_env,
    )

    plain_store = out_dir / "stage-c-actor-plain"
    plain_actor_inner = [
        py,
        "-u",
        str(REPO_ROOT / "scripts" / "neuralese_data" / "serve_native_checkpoint.py"),
        "--store-dir",
        str(plain_store),
        "--checkpoint",
        str(effective_checkpoint),
        "--checkpoint-sha256",
        str(effective_checkpoint_sha),
        "--base",
        str(inputs["base_model"]),
        "--port",
        str(int(args.port)),
        "--prompt-rendering",
        "full",
        "--engine",
        "sglang",
        "--sglang-projection",
        "vendor",
        "--sglang-kv-cache-dtype",
        "fp8_e4m3",
        "--sglang-kv-gb",
        str(int(args.kv_gb)),
        "--sglang-max-running",
        str(int(args.max_running)),
        "--sglang-context",
        str(int(args.context)),
        "--sglang-adapter-slots",
        "0",
        "--hf-export-dir",
        str(plain_store / "sglang-hf"),
        "--no-t3",
        "--no-position-memory",
        "--no-decision-head",
        "--no-inkling-steering",
    ]
    plain_actor_unit = f"gx10-ext-actor-plain-{run_id}"
    plain_actor_cmd = _build_ledger_wrapper(
        python_bin=py,
        unit=plain_actor_unit,
        budget_gb=float(args.stage_c_actor_budget_gb),
        priority=str(args.priority),
        cmd=plain_actor_inner,
        extra_env={"NATLANG_NEURALESE_SPAN_IN_CONTEXT": "0"},
        wait_exit=False,
    )

    plain_smoke_inner = [
        py,
        "-u",
        str(REPO_ROOT / "scripts" / "neuralese_data" / "eval_public_10x_benchmark.py"),
        "run-arm",
        "--arm",
        "plain_small",
        "--suite-dir",
        str(inputs["suite_dir"]),
        "--suites",
        str(args.smoke_suites),
        *smoke_selection_args,
        "--server",
        actor_url,
        "--model",
        str(args.model_label),
        "--out-dir",
        str(plain_arm_dir),
        "--domains-dir",
        str(inputs["domains_root"]),
        "--empty-domain",
        "--strip-adaptation",
        "--no-neuralese-server",
        "--max-seconds",
        str(int(args.smoke_max_seconds)),
    ]
    plain_smoke_cmd = _build_ledger_wrapper(
        python_bin=py,
        unit=f"gx10-ext-smoke-plain-{run_id}",
        budget_gb=float(args.smoke_budget_gb),
        priority="medium",
        cmd=plain_smoke_inner,
        extra_env={"NATLANG_NEURALESE_SERVER": "0"},
    )

    diagnose_cmd = _build_ledger_wrapper(
        python_bin=py,
        unit=f"gx10-ext-smoke-diag-{run_id}",
        budget_gb=2.0,
        priority="low",
        cmd=[
            py,
            str(REPO_ROOT / "scripts" / "neuralese_data" / "eval_public_10x_benchmark.py"),
            "diagnose",
            "--arm-dir",
            str(ext_arm_dir),
            "--compare-to",
            str(plain_arm_dir),
            "--label",
            f"gx10-externalization-{run_id}",
            "--out-json",
            str(smoke_root / "paired_diagnosis.json"),
            "--out-md",
            str(smoke_root / "paired_diagnosis.md"),
        ],
    )
    scorecard_cmd = _build_ledger_wrapper(
        python_bin=py,
        unit=f"gx10-ext-smoke-score-{run_id}",
        budget_gb=2.0,
        priority="low",
        cmd=[
            py,
            str(REPO_ROOT / "scripts" / "neuralese_data" / "eval_public_10x_benchmark.py"),
            "scorecard",
            "--cold-base",
            str(plain_arm_dir),
            "--full-externalized",
            str(ext_arm_dir),
            "--out-dir",
            str(smoke_root / "scorecard"),
        ],
    )

    stages: list[dict[str, Any]] = []
    if run_stage_0:
        stages.append({
            "stage": "0_distill_tinker_to_native_lfm3",
            "work_dir": str(stage_0_dir),
            "output_checkpoint": str(stage_0_checkpoint),
            "source_checkpoint": str(inputs["checkpoint"]),
            "distill_tinker_runs": [str(r) for r in stage_0_runs],
            "distill_teacher_sampler": str(distill_teacher_sampler) if distill_teacher_sampler else None,
            "distill_steps": int(distill_steps) if distill_steps is not None else None,
            "cmd": stage_0_cmd,
        })
    if "A" in selected_stages:
        stages.append({
            "stage": "A_sleep_compiler_all_4_domains",
            "domains": [d.name for d in inputs["domains"]],
            "cmd": stage_a_cmd,
        })
    if "B" in selected_stages:
        stages.append({
            "stage": "B_seesaw_posmem_fwem_hkb_inkling",
            "work_dir": str(seesaw_work),
            "cmd": stage_b_cmd,
        })
    if "C" in selected_stages:
        stages.append({
            "stage": "C_serve_true_neuralese_and_paired_smoke",
            "actor_url": actor_url,
            "pinned_manifest_path": str(pinned_manifest_path),
            "with_externalization": {
                "actor_unit": ext_actor_unit,
                "actor_cmd": ext_actor_cmd,
                "smoke_cmd": ext_smoke_cmd,
                "arm_dir": str(ext_arm_dir),
            },
            "plain_small": {
                "actor_unit": plain_actor_unit,
                "actor_cmd": plain_actor_cmd,
                "smoke_cmd": plain_smoke_cmd,
                "arm_dir": str(plain_arm_dir),
            },
            "diagnose_cmd": diagnose_cmd,
            "scorecard_cmd": scorecard_cmd,
        })

    return {
        "schema": "natlang.gx10-externalization-pipeline-plan/1",
        "run_id": run_id,
        "selected_stages": sorted(selected_stages),
        "resolved_inventory": {
            "domains": [str(d) for d in inputs["domains"]],
            "excluded_domains": [str(d) for d in inputs["excluded_domains"]],
            "primary_domain": str(inputs["primary_domain"]),
            "checkpoint": str(inputs["checkpoint"]),
            "checkpoint_sha256": inputs["checkpoint_sha256"],
            "effective_checkpoint": str(effective_checkpoint),
            "effective_checkpoint_sha256": effective_checkpoint_sha,
            "stage_0_distill_runs": [str(r) for r in stage_0_runs],
            "stage_0_output_checkpoint": str(stage_0_checkpoint) if run_stage_0 else None,
            "base_model": str(inputs["base_model"]),
            "hindsight_kb_root": str(inputs["hindsight_kb_root"]),
            "existing_posmem_dir": str(inputs["existing_posmem_dir"]) if inputs["existing_posmem_dir"] else None,
            "t3_compiler_state": str(inputs["t3_compiler_state"]) if inputs["t3_compiler_state"] else None,
            "t3_kb": str(inputs["t3_kb"]) if inputs["t3_kb"] else None,
            "t3_seed_kb": str(inputs["t3_seed_kb"]) if inputs["t3_seed_kb"] else None,
            "t3_native_query_projector": str(inputs["t3_native_query_projector"]) if inputs["t3_native_query_projector"] else None,
            "existing_inkling_steering": str(inputs["existing_inkling_steering"]) if inputs["existing_inkling_steering"] else None,
            "decision_head": str(stage_c_decision_head) if stage_c_decision_head else None,
            "decision_head_skipped_reason": decision_head_skipped_reason,
            "shared_basis": str(inputs["shared_basis"]) if inputs["shared_basis"] else None,
            "manifests": [str(m) for m in inputs["manifests"]],
            "runs_globs": inputs["runs_globs"],
            "matched_run_count": inputs["matched_run_count"],
            "suite_dir": str(inputs["suite_dir"]),
            "out_dir": str(out_dir),
            "hkb_writer_checkpoint": str(hkb_writer_ckpt) if hkb_writer_ckpt else None,
            "hkb_warmstart_dir": str(hkb_warmstart_dir) if hkb_warmstart_dir else None,
            "hkb_writer_identity": inputs["aligned_hkb_writer_identity"],
            "stage_c_neuralese_server": True,
            "stage_c_smoke_fast_pulse": smoke_fast_pulse,
            "chunky_endpoint": str(chunky_endpoint) if chunky_endpoint else None,
        },
        "pinned_manifest_preview": pinned_manifest,
        "stages": stages,
    }


def _wait_for_health(url: str, timeout_s: int = 360) -> dict[str, Any]:
    deadline = time.time() + timeout_s
    health_url = f"{url.rstrip('/')}/health"
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(health_url, timeout=5) as resp:
                if resp.status == 200:
                    raw = resp.read().decode("utf-8", errors="ignore")
                    return json.loads(raw) if raw.strip().startswith("{") else {"status": "ok"}
        except Exception:
            pass
        time.sleep(3)
    raise TimeoutError(f"Actor did not become healthy at {health_url} within {timeout_s}s")


def _fetch_json_optional(url: str, timeout_s: int = 10) -> dict[str, Any] | None:
    try:
        with urllib.request.urlopen(url, timeout=timeout_s) as resp:
            if resp.status == 200:
                raw = resp.read().decode("utf-8", errors="ignore")
                parsed = json.loads(raw)
                return parsed if isinstance(parsed, dict) else {"raw": parsed}
    except Exception:
        return None
    return None


def verify_stage_c_activation(
    ext_arm_dir: Path,
    *,
    ext_health: Mapping[str, Any] | None = None,
    neuralese_info: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """Post-smoke verification of Neuralese & per-package adapter activation in Stage C."""
    arm_dir = Path(ext_arm_dir)
    arm_summary_path = arm_dir / "arm_summary.json"
    neuralese_server_enabled = False
    if arm_summary_path.is_file():
        try:
            arm_summary = json.loads(arm_summary_path.read_text(encoding="utf-8"))
            if isinstance(arm_summary, Mapping):
                neuralese_server_enabled = bool(arm_summary.get("neuralese_server"))
        except Exception:
            pass

    suites_checked = 0
    episodes_checked = 0
    compiled_hits = 0
    kb_applied_episodes = 0
    adapters_loaded: set[str] = set()
    soft_states_loaded: set[str] = set()
    adapter_active_episodes = 0

    if arm_dir.is_dir():
        for suite_dir in sorted(p for p in arm_dir.iterdir() if p.is_dir()):
            traj_path = suite_dir / "exports" / "executor_trajectories.jsonl"
            rep_path = suite_dir / "run_report.json"
            if traj_path.is_file() or rep_path.is_file():
                suites_checked += 1
            if traj_path.is_file():
                for line in traj_path.read_text(encoding="utf-8", errors="ignore").splitlines():
                    s = line.strip()
                    if not s:
                        continue
                    try:
                        rec = json.loads(s)
                    except Exception:
                        continue
                    if not isinstance(rec, Mapping):
                        continue
                    episodes_checked += 1
                    if bool(rec.get("compiledHit") or rec.get("compiled_hit")):
                        compiled_hits += 1
                    if rec.get("appliedKbIds") or rec.get("applied_kb_ids"):
                        kb_applied_episodes += 1
                    row_adapters = [
                        str(a)
                        for a in (rec.get("activeWeightAdapters") or rec.get("active_weight_adapters") or ())
                        if a
                    ]
                    if row_adapters:
                        adapter_active_episodes += 1
                        adapters_loaded.update(row_adapters)
                    for st in (rec.get("activeSoftStates") or rec.get("active_soft_states") or ()):
                        if st:
                            soft_states_loaded.add(str(st))

    health_adapters = 0
    pm_active = False
    lattice_active = False
    ffn_lora_active = False
    mtr_reads = 0
    if isinstance(ext_health, Mapping):
        pm_info = ext_health.get("position_memory")
        if isinstance(pm_info, Mapping):
            pm_active = bool(pm_info.get("active") or pm_info.get("enabled"))
            lattice_active = bool(pm_info.get("lattice_active") or pm_info.get("backend") == "lattice")
            ffn_lora_active = bool(pm_info.get("ffn_lora_active") or int(pm_info.get("ffn_lora_rank") or 0) > 0)
            mtr_reads = int(pm_info.get("memory_token_reads") or 0)
        for k in ("adapters_loaded", "loaded_adapters", "adapter_hits", "shared_basis_hits"):
            v = ext_health.get(k)
            if isinstance(v, int):
                health_adapters = max(health_adapters, v)
            elif isinstance(v, list):
                health_adapters = max(health_adapters, len(v))

    adapters_loaded_count = max(len(adapters_loaded), health_adapters)
    warnings: list[str] = []
    if not neuralese_server_enabled:
        warnings.append("Stage C externalized arm ran without neuralese_server=true in arm_summary.json.")
    if adapters_loaded_count == 0:
        warnings.append(
            "Stage C post-smoke check observed 0 adapters loaded across externalized smoke episodes/health; "
            "verify PerCallPackageAdapterRouter, NATLANG_NEURALESE_SERVER=1, and package .natlang/weights."
        )

    result = {
        "schema": "natlang.stage-c-activation-check/1",
        "arm_dir": str(arm_dir),
        "neuralese_server_enabled": neuralese_server_enabled,
        "neuralese_info_ok": bool(isinstance(neuralese_info, Mapping) and neuralese_info),
        "suites_checked": suites_checked,
        "episodes_checked": episodes_checked,
        "adapters_loaded_count": adapters_loaded_count,
        "adapter_active_episodes": adapter_active_episodes,
        "adapters_loaded": sorted(adapters_loaded),
        "soft_states_loaded": sorted(soft_states_loaded),
        "compiled_hits": compiled_hits,
        "kb_applied_episodes": kb_applied_episodes,
        "position_memory_active": pm_active,
        "lattice_position_memory_active": lattice_active,
        "ffn_lora_active": ffn_lora_active,
        "memory_token_reads": mtr_reads,
        "warnings": warnings,
    }
    if warnings:
        print(
            json.dumps({"event": "stage_c_activation_warning", **result}, sort_keys=True),
            file=sys.stderr,
            flush=True,
        )
    return result


def _stop_user_unit(unit: str) -> None:
    svc = unit if unit.endswith(".service") else f"{unit}.service"
    subprocess.run(["systemctl", "--user", "stop", svc], check=False, capture_output=True)


def _patch_stage_c_checkpoint_sha(plan: dict[str, Any], placeholder: str, actual_sha: str) -> None:
    """Replace Stage 0 SHA placeholder in pinned manifest & Stage C actor commands once Stage 0 writes checkpoint.pt."""
    if plan.get("pinned_manifest_preview", {}).get("checkpoint_sha256") == placeholder:
        plan["pinned_manifest_preview"]["checkpoint_sha256"] = actual_sha
    if plan.get("resolved_inventory", {}).get("effective_checkpoint_sha256") == placeholder:
        plan["resolved_inventory"]["effective_checkpoint_sha256"] = actual_sha
    for st in plan.get("stages", []):
        if not str(st.get("stage", "")).startswith("C_"):
            continue
        for arm_key in ("with_externalization", "plain_small"):
            arm = st.get(arm_key)
            if isinstance(arm, dict) and isinstance(arm.get("actor_cmd"), list):
                arm["actor_cmd"] = [actual_sha if tok == placeholder else tok for tok in arm["actor_cmd"]]


def execute_pipeline(plan: dict[str, Any]) -> dict[str, Any]:
    out_dir = Path(plan["resolved_inventory"]["out_dir"])
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "pipeline_plan.json").write_text(json.dumps(plan, indent=2) + "\n", encoding="utf-8")

    results: list[dict[str, Any]] = []
    for st in plan["stages"]:
        name = st["stage"]
        if name.startswith("0_"):
            subprocess.run(st["cmd"], check=True)
            out_ckpt = Path(st["output_checkpoint"])
            model_ckpt = Path(st["work_dir"]) / "model" / "checkpoint.pt"
            if not out_ckpt.is_file() and model_ckpt.is_file():
                try:
                    out_ckpt.symlink_to(model_ckpt)
                except OSError:
                    shutil.copy2(model_ckpt, out_ckpt)
            if out_ckpt.is_file():
                new_sha = sha256_file_hex_cached(out_ckpt)
                (out_ckpt.parent / "checkpoint.sha256").write_text(f"{new_sha}\n", encoding="utf-8")
                _patch_stage_c_checkpoint_sha(plan, "<STAGE_0_DISTILLED_SHA256>", new_sha)
            results.append({"stage": name, "status": "ok", "output_checkpoint": str(out_ckpt)})
        elif name.startswith(("A_", "B_")):
            subprocess.run(st["cmd"], check=True)
            results.append({"stage": name, "status": "ok"})
        elif name.startswith("C_"):
            manifest_path = Path(st["pinned_manifest_path"])
            manifest_path.parent.mkdir(parents=True, exist_ok=True)
            manifest_path.write_text(
                json.dumps(plan["pinned_manifest_preview"], indent=2) + "\n",
                encoding="utf-8",
            )
            actor_url = st["actor_url"]
            # 1. Externalized True-Neuralese arm
            ext = st["with_externalization"]
            subprocess.run(ext["actor_cmd"], check=True)
            try:
                ext_health = _wait_for_health(actor_url, timeout_s=420)
                ext_neuralese_info = _fetch_json_optional(f"{actor_url.rstrip('/')}/v1/neuralese/info")
                (out_dir / "stage-c-externalized-health.json").write_text(
                    json.dumps(ext_health, indent=2) + "\n", encoding="utf-8"
                )
                subprocess.run(ext["smoke_cmd"], check=True)
                post_health = _fetch_json_optional(f"{actor_url.rstrip('/')}/health") or ext_health
                activation_check = verify_stage_c_activation(
                    Path(ext["arm_dir"]),
                    ext_health=post_health,
                    neuralese_info=ext_neuralese_info,
                )
                (out_dir / "stage-c-activation-check.json").write_text(
                    json.dumps(activation_check, indent=2) + "\n", encoding="utf-8"
                )
            finally:
                _stop_user_unit(ext["actor_unit"])

            # 2. Plain-small control arm
            plain = st["plain_small"]
            subprocess.run(plain["actor_cmd"], check=True)
            try:
                plain_health = _wait_for_health(actor_url, timeout_s=420)
                (out_dir / "stage-c-plain-health.json").write_text(
                    json.dumps(plain_health, indent=2) + "\n", encoding="utf-8"
                )
                subprocess.run(plain["smoke_cmd"], check=True)
            finally:
                _stop_user_unit(plain["actor_unit"])

            # 3. Paired diagnosis & scorecard
            subprocess.run(st["diagnose_cmd"], check=True)
            subprocess.run(st["scorecard_cmd"], check=True)
            results.append({"stage": name, "status": "ok"})

    summary = {"run_id": plan["run_id"], "status": "completed", "results": results}
    (out_dir / "pipeline_results.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    return summary


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(
        description="Turnkey Dec 27 GX10 GPU Externalization & True-Neuralese Launch Pipeline (Stages A -> B -> C via memory_ledger.py)."
    )
    ap.add_argument("--run-id", default=f"dec27-{_utc_stamp()}", help="Unique run identifier for ledger units and output directory")
    ap.add_argument("--stages", default="A,B,C", help="Comma-separated stages to run: 0, A, B, C (default: A,B,C)")
    ap.add_argument("--distill-tinker-runs", action="append", default=[], help="Tinker RL run dir(s)/glob(s) for Stage 0 distillation (repeatable or comma-separated)")
    ap.add_argument("--distill-teacher-sampler", default=None, help="Optional pinned Tinker teacher sampler path for Stage 0 top-K distillation")
    ap.add_argument("--distill-steps", type=int, default=None, help="Optional step cap hint for Stage 0 distillation (forwarded via NATLANG_DISTILL_MAX_STEPS)")
    ap.add_argument("--distill-epochs", type=int, default=2, help="Epochs for Stage 0 exp0_sft distillation (default: 2)")
    ap.add_argument("--stage-0-budget-gb", type=float, default=48.0, help="Ledger budget (GiB) for Stage 0 Tinker-to-local distillation (default: 48.0)")
    ap.add_argument("--out-dir", type=Path, default=None, help="Output directory (default: <data_nvme>/gx10-externalization-<run-id>)")
    ap.add_argument("--data-nvme", type=Path, default=None, help="Override logical data_nvme root")
    ap.add_argument("--data-hdd", type=Path, default=None, help="Override logical data_hdd root")
    ap.add_argument("--hindsight-kb-root", type=Path, default=None, help="Override logical hindsight_kb root")
    ap.add_argument("--domains-root", type=Path, default=None, help="Domains root directory (default: <repo>/domains)")
    ap.add_argument("--primary-domain", type=Path, default=None, help="Primary domain for Stage B Seesaw & Stage C shared-basis/HKB (default: domains/software-engineering)")
    ap.add_argument("--checkpoint", type=Path, default=None, help="Native LFM3 checkpoint.pt (auto-discovers latest refresh checkpoint if omitted)")
    ap.add_argument("--checkpoint-sha256", default=None, help="Explicit 64-hex SHA256 for --checkpoint")
    ap.add_argument("--base", type=Path, default=None, help="LFM3-1.7B HF base snapshot directory")
    ap.add_argument("--existing-posmem-dir", type=Path, default=None, help="Optional existing Position-Memory dir for Stage A HKB writer or Stage C")
    ap.add_argument("--hkb-writer-checkpoint", type=Path, default=None, help="Optional HKB writer checkpoint dir forwarded to Stage B variational rollout export (defaults to --existing-posmem-dir)")
    ap.add_argument("--hkb-warmstart-dir", type=Path, default=None, help="Optional PPLX warmstart dir forwarded to Stage B variational rollout export")
    ap.add_argument("--chunky-endpoint", default=None, help="Optional live Chunky endpoint URL forwarded into Stage C via NATLANG_CHUNKY_URL")
    ap.add_argument("--t3-compiler-state", type=Path, default=None, help="Optional T3 CompiledSiteHead state (.pt)")
    ap.add_argument("--t3-kb", type=Path, default=None, help="Optional T3 HKB overlay SQLite")
    ap.add_argument("--t3-seed-kb", type=Path, default=None, help="Optional T3 seed KB SQLite")
    ap.add_argument("--t3-native-query-projector", type=Path, default=None, help="Optional T3 native_query_projector.pt")
    ap.add_argument("--inkling-steering", type=Path, default=None, help="Optional Inkling KB Steering bank/codebook dir")
    ap.add_argument("--decision-head", type=Path, default=None, help="Optional calibrated Decision Head path")
    ap.add_argument("--sglang-shared-basis", type=Path, default=None, help="Optional SGLang shared_basis_fp32.safetensors")
    ap.add_argument("--runs-glob", action="append", default=[], help="Completed evolve run dir glob(s) (auto-discovers multidomain stream if omitted)")
    ap.add_argument("--manifest", action="append", default=[], help="Held-out manifest.json path(s) (auto-discovers held-v2/v3/v4 if omitted)")
    ap.add_argument("--suite-dir", type=Path, default=None, help="Public 10x benchmark suite root for Stage C paired smoke")
    ap.add_argument("--smoke-suites", default=DEFAULT_SMOKE_SUITES, help=f"Comma-separated suites for Stage C paired smoke (default: all 6 suites: {DEFAULT_SMOKE_SUITES})")
    ap.add_argument("--smoke-fast-pulse", action=argparse.BooleanOptionalAction, default=True, help="Use stratified --fast-pulse across all 6 suites for Stage C smoke (default: on; overridden if --smoke-limit is set)")
    ap.add_argument("--smoke-pulse-per-suite", type=int, default=5, help="Tasks per suite when --smoke-fast-pulse is active (default: 5)")
    ap.add_argument("--smoke-limit", type=int, default=None, help="Optional fixed task-per-suite cap for Stage C smoke (overrides --smoke-fast-pulse when set > 0)")
    ap.add_argument("--smoke-max-seconds", type=int, default=300, help="Per-task wall-clock limit in Stage C smoke (default: 300)")
    ap.add_argument("--model-label", default="lfm3-1.7b-externalized")
    ap.add_argument("--port", type=int, default=8410)
    ap.add_argument("--kv-gb", type=int, default=24)
    ap.add_argument("--max-running", type=int, default=32)
    ap.add_argument("--context", type=int, default=65536)
    ap.add_argument("--adapter-slots", type=int, default=4)
    ap.add_argument("--lora-rank", type=int, default=48)
    ap.add_argument("--min-package-episodes", type=int, default=10)
    ap.add_argument("--growth-threshold", type=int, default=10)
    ap.add_argument("--posmem-top-k", type=int, default=16)
    ap.add_argument("--posmem-neg-margin", type=float, default=0.25)
    ap.add_argument("--posmem-swapped-control-prob", type=float, default=0.35)
    ap.add_argument("--seesaw-steps", type=int, default=96)
    ap.add_argument("--seesaw-cycles", type=int, default=2)
    ap.add_argument("--ffn-lora-rank", type=int, default=32, help="Differentiable FFN/MLP HyperLoRA rank on upper decoder layers (default: 32, supports 32-64; 0 opts out)")
    ap.add_argument("--superposition-compression-ratio", type=float, default=4.0)
    ap.add_argument("--warmup-fixed-reads", type=int, default=16)
    ap.add_argument("--mtr-steps", type=int, default=64)
    ap.add_argument("--mtr-warmup-fixed-reads", type=int, default=16)
    ap.add_argument("--no-tinker-topk", action="store_true", help="Disable Tinker top-K distillation pre-scoring in Stage A")
    ap.add_argument("--no-inkling-steering-train", action="store_true", help="Skip Phase C Inkling Steering retraining in Stage B (reuses existing bank)")
    ap.add_argument("--priority", default="high", choices=("low", "medium", "high"), help="Ledger priority for GX10 GPU stages (default: high)")
    ap.add_argument("--stage-a-budget-gb", type=float, default=10.0, help="Ledger budget (GiB) for Stage A Sleep Compiler coordinator (default: 10.0 to avoid nested double-booking with GPU LoRA sub-units)")
    ap.add_argument("--sleep-train-budget-gb", type=float, default=42.0, help="Ledger budget (GiB) for each per-package LoRA sub-unit in Stage A")
    ap.add_argument("--stage-b-budget-gb", type=float, default=72.0, help="Ledger budget (GiB) for Stage B Seesaw + FWEM + HKB")
    ap.add_argument("--stage-c-actor-budget-gb", type=float, default=56.0, help="Ledger budget (GiB) for Stage C SGLang actor server")
    ap.add_argument("--smoke-budget-gb", type=float, default=6.0, help="Ledger budget (GiB) for Stage C paired smoke driver")
    ap.add_argument("--python-bin", default=None)
    ap.add_argument("--dry-run", action="store_true", help="Emit complete resolved JSON launch plan without starting any GPU process")
    return ap


def main(argv: Sequence[str] | None = None) -> int:
    ap = build_parser()
    args = ap.parse_args(argv)
    plan = build_pipeline_plan(args)
    if args.dry_run:
        print(json.dumps(plan, indent=2))
        return 0
    summary = execute_pipeline(plan)
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
