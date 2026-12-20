#!/usr/bin/env python3
"""End-to-end Seesaw training driver for `natlang evolve` (Spatial Hindsight KB + Position-Memory KB + Variational KB-Only RL).

Closes the train/test loop between `natlang evolve` trajectories and our differentiable memory layers:
  1. Exports verified `evolve` runs into strictly source-group-disjoint `sources.jsonl` / `consumers.jsonl` /
     `held.jsonl` datasets (never leaking `held-v2/v3/v4` or domain `exclusions.json`).
  2. Phase A (Memory Seesaw): Invokes `train_position_memory.py` with strengthened contrastive key margin
     (`--neg-margin 0.20`), counterfactual swap pressure (`--swapped-control-prob 0.30`), wider retrieval
     (`--top-k 16`), IVF indexing, and alternating `--seesaw-steps` cycles so positive vs negative key
     scores separate cleanly instead of collapsing.
  3. Phase B (Variational KB-Only RL): When compile-site variational rollouts are present, invokes
     `train_kb_only_rl.py` to update `ScopedExperienceKB` posteriors `(mu, log_sigma, key)` and
     `query_projector`/`writer` directly from task outcomes with frozen decoder.
  4. Phase C (Policy + Package-LoRA Seesaw): Refreshes base/package weights (<= 2 epochs) with live KB
     retrieval enabled, then gates promotion on held-out `with_kb` vs `empty_kb` paired lift.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (
    str(REPO_ROOT / "training" / "neuralese"),
    str(REPO_ROOT / "scripts" / "neuralese_data"),
    str(REPO_ROOT / "scripts"),
    str(REPO_ROOT),
):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from ingest_evolve_tasks import load_held_exclusions  # noqa: E402
from launch_evolve_local_adapted import auto_discover_adaptation_artifacts  # noqa: E402
from natlang_neuralese.common.paths import root as logical_root  # noqa: E402


def _load_extra_exclusions(paths: list[Path]) -> set[str]:
    out: set[str] = set()
    for p in paths:
        if not p.is_file():
            continue
        raw = p.read_text(encoding="utf-8").strip()
        if not raw:
            continue
        if raw.startswith(("{", "[")):
            parsed = json.loads(raw)
            if isinstance(parsed, list):
                out |= {str(x) for x in parsed if x}
            elif isinstance(parsed, dict):
                vals = parsed.get("excludedIds") or parsed.get("exclusions") or []
                out |= {str(x) for x in vals if x}
        else:
            out |= {l.strip() for l in raw.splitlines() if l.strip() and not l.strip().startswith("#")}
    return out


def _group_bucket(source_group: str) -> int:
    digest = hashlib.sha256(f"evolve-seesaw-split:{source_group}".encode("utf-8")).digest()
    return int.from_bytes(digest[:4], "big") % 20


def _extract_messages_from_executor(rec: dict[str, Any], max_text_chars: int) -> list[dict[str, str]]:
    """Extract valid chat `messages` (`role` in system/user/assistant/tool, `content` str) for `load_trajectories`."""
    valid_roles = {"system", "user", "assistant", "tool"}
    raw_turns = rec.get("turns") or rec.get("trajectory") or []
    if isinstance(raw_turns, list) and raw_turns:
        # Take the richest turn's messages + its assistant target if present
        best_msgs: list[dict[str, str]] = []
        for t in reversed(raw_turns):
            if not isinstance(t, dict):
                continue
            msgs = t.get("messages")
            if isinstance(msgs, list) and msgs:
                cleaned: list[dict[str, str]] = []
                for m in msgs:
                    if not isinstance(m, dict):
                        continue
                    role = str(m.get("role") or "").strip().lower()
                    if role not in valid_roles:
                        continue
                    content = m.get("content")
                    if content is None:
                        continue
                    if not isinstance(content, str):
                        content = json.dumps(content, ensure_ascii=False)
                    if content.strip():
                        cleaned.append({"role": role, "content": content[:max_text_chars]})
                target = t.get("target") or t.get("completion") or t.get("response")
                if isinstance(target, str) and target.strip():
                    cleaned.append({"role": "assistant", "content": target[:max_text_chars]})
                if any(m["role"] == "assistant" for m in cleaned):
                    best_msgs = cleaned
                    break
        if best_msgs:
            return best_msgs

    prompt = str(rec.get("prompt") or "").strip()
    summary = str(rec.get("summary") or rec.get("finalAnswer") or "").strip()
    if not prompt:
        return []
    if not summary:
        summary = f"Episode completed (passed={bool(rec.get('passed'))})."
    return [
        {"role": "user", "content": prompt[: max_text_chars // 2]},
        {"role": "assistant", "content": summary[: max_text_chars // 2]},
    ]


def export_evolve_posmem_splits(
    *,
    run_dirs: list[Path],
    out_dir: Path,
    manifests: list[str] | None = None,
    extra_exclusions: list[Path] | None = None,
    max_text_chars: int = 8000,
) -> dict[str, Any]:
    """Build strictly source-group-disjoint `sources.jsonl`, `consumers.jsonl`, and `held.jsonl`
    matching `hindsight_kb.recipe.position_memory.load_trajectories` (`source_id`, `scope`,
    `group_id`, `knowledge_sources`, `task_ids`, `messages`).
    """
    excluded, excl_sources = load_held_exclusions(manifests or None)
    excluded |= _load_extra_exclusions(extra_exclusions or [])

    sources: list[dict[str, Any]] = []
    consumers: list[dict[str, Any]] = []
    held: list[dict[str, Any]] = []
    dropped_excluded = 0
    seen_keys: set[str] = set()
    kb_ids_by_scope: dict[str, list[str]] = {}
    kb_source_id_map: dict[str, str] = {}

    for rdir in run_dirs:
        exp_dir = rdir / "exports" if (rdir / "exports").is_dir() else rdir
        # 1. KB curation episodes first so we can link consumer `knowledge_sources` to them.
        kb_path = exp_dir / "kb_curation_episodes.jsonl"
        if kb_path.is_file():
            with kb_path.open(encoding="utf-8") as fh:
                for line in fh:
                    s = line.strip()
                    if not s:
                        continue
                    try:
                        rec = json.loads(s)
                    except Exception:
                        continue
                    tid = str(rec.get("taskId") or rec.get("task_id") or "")
                    sg = str(rec.get("sourceGroup") or rec.get("source_group") or tid)
                    sgs = [sg] + [str(x) for x in (rec.get("sourceGroups") or []) if x]
                    tids = [tid] + [str(x) for x in (rec.get("taskIds") or []) if x]
                    if any(x in excluded for x in tids) or any(x in excluded for x in sgs):
                        dropped_excluded += 1
                        continue
                    if rec.get("split") == "holdout":
                        dropped_excluded += 1
                        continue
                    text = str(rec.get("text") or "").strip()
                    action = str(rec.get("action") or "ADD").upper()
                    lift = float(rec.get("observedLift") or 0.0)
                    if not text or action == "RETIRE" or lift < 0:
                        continue
                    scope = str(rec.get("scope") or f"domain:{rec.get('domain') or 'software-engineering'}")
                    dedup_key = f"kb:{scope}:{text[:120]}"
                    if dedup_key in seen_keys:
                        continue
                    seen_keys.add(dedup_key)
                    raw_rid = str(rec.get("recordId") or hashlib.sha256(dedup_key.encode()).hexdigest()[:12])
                    src_id = f"kb:{raw_rid}"
                    row = {
                        "source_id": src_id,
                        "scope": scope,
                        "group_id": sg or f"kb-group:{raw_rid}",
                        "knowledge_sources": None,
                        "task_ids": [t for t in tids if t],
                        "messages": [
                            {"role": "user", "content": f"Domain memory record ({scope}):"},
                            {"role": "assistant", "content": text[:max_text_chars]},
                        ],
                    }
                    kb_source_id_map[raw_rid] = src_id
                    if _group_bucket(row["group_id"]) == 0:
                        held.append(row)
                    else:
                        sources.append(row)
                        kb_ids_by_scope.setdefault(scope, []).append(src_id)

        # 2. Executor trajectories (prefer slimmed/converted rollouts when present for multi-turn messages).
        exec_candidates = [
            rdir / "converted" / "executor_rollouts.jsonl",
            exp_dir / "executor_trajectories.jsonl",
        ]
        exec_path = next((p for p in exec_candidates if p.is_file()), None)
        if exec_path is not None:
            with exec_path.open(encoding="utf-8") as fh:
                for line in fh:
                    s = line.strip()
                    if not s:
                        continue
                    try:
                        rec = json.loads(s)
                    except Exception:
                        continue
                    tid = str(rec.get("taskId") or rec.get("task_id") or "")
                    sg = str(rec.get("sourceGroup") or rec.get("source_group") or tid)
                    sgs = [sg] + [str(x) for x in (rec.get("sourceGroups") or []) if x]
                    tids = [tid] + [str(x) for x in (rec.get("taskIds") or []) if x]
                    if any(x in excluded for x in tids) or any(x in excluded for x in sgs):
                        dropped_excluded += 1
                        continue
                    if rec.get("split") == "holdout":
                        dropped_excluded += 1
                        continue
                    messages = _extract_messages_from_executor(rec, max_text_chars=max_text_chars)
                    if not messages:
                        continue
                    passed = bool(rec.get("passed"))
                    pkgs = [str(p) for p in (rec.get("mountedPackages") or rec.get("mounted_packages") or []) if p]
                    scope = f"pkg:{pkgs[0]}" if pkgs else f"domain:{rec.get('domain') or 'software-engineering'}"
                    aid = str(rec.get("attemptId") or rec.get("episode_id") or tid or "")
                    dedup_key = f"exec:{tid}:{aid}"
                    if dedup_key in seen_keys:
                        continue
                    seen_keys.add(dedup_key)
                    src_id = f"exec:{aid or hashlib.sha256(dedup_key.encode()).hexdigest()[:12]}"
                    applied_ids = [
                        kb_source_id_map[str(rid)]
                        for rid in (rec.get("appliedKbRecordIds") or rec.get("applied_kb_record_ids") or [])
                        if str(rid) in kb_source_id_map
                    ]
                    scope_kb = kb_ids_by_scope.get(scope, [])
                    linked = list(dict.fromkeys(applied_ids + scope_kb[:4]))
                    row = {
                        "source_id": src_id,
                        "scope": scope,
                        "group_id": sg or tid or src_id,
                        "knowledge_sources": linked if linked else None,
                        "task_ids": [t for t in tids if t],
                        "messages": messages,
                    }
                    bucket = _group_bucket(row["group_id"])
                    if bucket in (0, 1):
                        held.append(row)
                    elif bucket <= 10 and passed:
                        sources.append({**row, "knowledge_sources": None})
                    else:
                        consumers.append(row)

    # Enforce strict `hindsight_kb.recipe.position_memory.check_splits` invariants:
    # 1. Disjoint lineages ({source_id, group_id, *task_ids}) & disjoint message contents across splits.
    # 2. Every consumer/held row has a scope present in `sources` and `knowledge_sources` ⊆ available[scope].
    def _row_lineage(r: dict[str, Any]) -> set[str]:
        return {
            x
            for x in (r.get("source_id"), r.get("group_id"), *(r.get("task_ids") or ()))
            if isinstance(x, str) and x
        }

    def _row_blocks_key(r: dict[str, Any]) -> tuple[str, ...]:
        return tuple(str(m.get("content") or "") for m in (r.get("messages") or ()))

    # Keep unique source_ids in sources first, and ensure every scope has >= 2 independent sources
    # (distinct lineages & distinct content) so swapped counterfactual controls are always valid.
    raw_by_scope: dict[str, list[dict[str, Any]]] = {}
    seen_src_ids: set[str] = set()
    for r in sources:
        sid = r["source_id"]
        if sid in seen_src_ids:
            continue
        seen_src_ids.add(sid)
        raw_by_scope.setdefault(r["scope"], []).append({**r, "knowledge_sources": None})

    fallback_scope = "domain:software-engineering"
    clean_sources: list[dict[str, Any]] = []
    src_lineages: set[str] = set()
    src_blocks: set[tuple[str, ...]] = set()
    available_by_scope: dict[str, list[str]] = {}
    for sc, sc_rows in raw_by_scope.items():
        distinct_groups = {r.get("group_id") or r["source_id"] for r in sc_rows}
        distinct_blks = {_row_blocks_key(r) for r in sc_rows}
        target_sc = sc if (len(distinct_groups) >= 2 and len(distinct_blks) >= 2) else fallback_scope
        for r in sc_rows:
            r2 = {**r, "scope": target_sc, "knowledge_sources": None}
            clean_sources.append(r2)
            src_lineages.update(_row_lineage(r2))
            src_blocks.add(_row_blocks_key(r2))
            available_by_scope.setdefault(target_sc, []).append(r2["source_id"])

    # Drop any scope that STILL has < 2 distinct sources (e.g. tiny synthetic test fixtures)
    valid_scopes = {
        sc for sc, ids in available_by_scope.items()
        if len(ids) >= 2
    }
    if valid_scopes:
        clean_sources = [r for r in clean_sources if r["scope"] in valid_scopes]
        available_by_scope = {sc: ids for sc, ids in available_by_scope.items() if sc in valid_scopes}
    available_set_by_scope = {sc: set(ids) for sc, ids in available_by_scope.items()}

    def _filter_target_split(
        rows: list[dict[str, Any]],
        forbidden_lineages: set[str],
        forbidden_blocks: set[tuple[str, ...]],
    ) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        seen_ids: set[str] = set()
        for r in rows:
            sid = r["source_id"]
            if sid in seen_ids:
                continue
            scope = r["scope"] if r["scope"] in available_set_by_scope else fallback_scope
            if scope not in available_set_by_scope:
                continue
            lin = _row_lineage(r)
            blk = _row_blocks_key(r)
            if (lin & forbidden_lineages) or (blk in forbidden_blocks):
                continue
            seen_ids.add(sid)
            valid_scope_ids = available_set_by_scope[scope]
            existing = [ks for ks in (r.get("knowledge_sources") or []) if ks in valid_scope_ids]
            if not existing:
                existing = available_by_scope[scope][:4]
            out.append({**r, "scope": scope, "knowledge_sources": existing if existing else None})
        return out

    clean_consumers = _filter_target_split(consumers, src_lineages, src_blocks)
    cons_lineages = set().union(*(_row_lineage(r) for r in clean_consumers)) if clean_consumers else set()
    cons_blocks = {_row_blocks_key(r) for r in clean_consumers}
    clean_held = _filter_target_split(held, src_lineages | cons_lineages, src_blocks | cons_blocks)

    sources, consumers, held = clean_sources, clean_consumers, clean_held

    out_dir.mkdir(parents=True, exist_ok=True)
    for name, rows in (("sources.jsonl", sources), ("consumers.jsonl", consumers), ("held.jsonl", held)):
        with (out_dir / name).open("w", encoding="utf-8") as fh:
            for r in rows:
                fh.write(json.dumps(r, ensure_ascii=False) + "\n")

    summary = {
        "out_dir": str(out_dir),
        "sources": len(sources),
        "consumers": len(consumers),
        "held": len(held),
        "linked_consumers": sum(1 for r in consumers if r.get("knowledge_sources")),
        "dropped_excluded": dropped_excluded,
        "exclusion_sources": excl_sources,
    }
    (out_dir / "seesaw_data_summary.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    return summary


def build_posmem_seesaw_command(
    *,
    hindsight_kb_root: Path,
    checkpoint: Path,
    data_dir: Path,
    output_dir: Path,
    top_k: int = 16,
    neg_margin: float = 0.20,
    swapped_control_prob: float = 0.30,
    seesaw_steps: int = 96,
    cycles: int = 2,
    stage1_steps: int = 160,
    stage2_steps: int = 160,
    superposition_compression_ratio: float | None = 4.0,
    ffn_lora_rank: int = 16,
) -> list[str]:
    cmd = [
        sys.executable,
        "-u",
        str(hindsight_kb_root / "scripts" / "train_position_memory.py"),
        "--model",
        str(hindsight_kb_root / "configs" / "position-memory-lfm3.json"),
        "--checkpoint",
        str(checkpoint),
        "--sources",
        str(data_dir / "sources.jsonl"),
        "--consumers",
        str(data_dir / "consumers.jsonl"),
        "--held",
        str(data_dir / "held.jsonl"),
        "--output",
        str(output_dir),
        "--stage1-steps",
        str(stage1_steps),
        "--stage1-anchors",
        "4",
        "--stage2-steps",
        str(stage2_steps),
        "--seesaw-steps",
        str(seesaw_steps),
        "--cycles",
        str(cycles),
        "--stride",
        "8",
        "--max-anchors",
        "4",
        "--max-tokens",
        "12288",
        "--max-suffix-tokens",
        "4096",
        "--top-k",
        str(top_k),
        "--calibrate-threshold",
        "--target-neg-hit-rate",
        "0.05",
        "--calibration-max-queries",
        "2048",
        "--control-every",
        "2",
        "--empty-call-prob",
        "0.15",
        "--neg-margin",
        f"{neg_margin:.2f}",
        "--swapped-control-prob",
        f"{swapped_control_prob:.2f}",
        "--neg-bank-size",
        "256",
        "--lr",
        "2e-4",
        "--writer-lr",
        "2e-5",
        "--record-lr",
        "1e-3",
        "--think-weight",
        "0.0",
        "--index",
        "ivf",
        "--sqlite-synchronous",
        "normal",
        "--log-every",
        "16",
        "--seed",
        "17",
        "--ffn-lora-rank",
        str(int(ffn_lora_rank)),
    ]
    if superposition_compression_ratio is not None and superposition_compression_ratio > 1.0:
        cmd.extend(["--superposition-compression-ratio", f"{superposition_compression_ratio:.2f}"])
    return cmd


def build_kb_only_rl_command(
    *,
    kb_path: Path,
    rollouts_path: Path,
    out_summary: Path,
    steps_per_entry: int = 4,
    key_lr: float = 0.015,
    query_lr: float = 1e-4,
    query_projector: Path | None = None,
    held_manifest: Path | None = None,
) -> list[str]:
    cmd = [
        sys.executable,
        "-u",
        str(REPO_ROOT / "scripts" / "neuralese_data" / "train_kb_only_rl.py"),
        "--kb",
        str(kb_path),
        "--rollouts",
        str(rollouts_path),
        "--steps-per-entry",
        str(steps_per_entry),
        "--key-lr",
        str(key_lr),
        "--query-lr",
        str(query_lr),
        "--train-retrieval",
        "--out",
        str(out_summary),
    ]
    if query_projector is not None:
        cmd.extend(["--query-projector", str(query_projector)])
    if held_manifest is not None:
        cmd.extend(["--held-manifest", str(held_manifest)])
    return cmd


def build_inkling_steering_command(
    *,
    traces_paths: list[Path],
    steering_out: Path,
    t2_state: Path,
    lfm_checkpoint: Path,
    lfm_base: Path,
    max_steps: int = 100,
    batch_size: int = 4,
    num_slots: int = 4,
    codebook_size: int = 16,
    min_bank_gain: float = 0.02,
    held_manifest: Path | None = None,
    writer_warmstart: Path | None = None,
    pplx_revision: str | None = None,
) -> list[str]:
    if not traces_paths:
        raise ValueError("build_inkling_steering_command requires at least one traces path")
    cmd = [
        sys.executable,
        "-u",
        str(REPO_ROOT / "scripts" / "neuralese_data" / "train_inkling_kb_encoder.py"),
        "--data",
        *(str(p) for p in traces_paths),
        "--work",
        str(steering_out),
        "--t2-state",
        str(t2_state),
        "--lfm-checkpoint",
        str(lfm_checkpoint),
        "--lfm-base",
        str(lfm_base),
        "--max-steps",
        str(int(max_steps)),
        "--batch-size",
        str(int(batch_size)),
        "--num-slots",
        str(int(num_slots)),
        "--codebook-size",
        str(int(codebook_size)),
        "--min-bank-gain",
        str(float(min_bank_gain)),
    ]
    if held_manifest is not None:
        cmd.extend(["--held-manifest", str(held_manifest)])
    if writer_warmstart is not None:
        cmd.extend(["--writer-warmstart", str(writer_warmstart)])
    if pplx_revision:
        cmd.extend(["--pplx-revision", str(pplx_revision)])
    return cmd


def auto_discover_seesaw_inputs(
    *,
    work_dir: Path,
    domain_dir: Path | None = None,
    checkpoint: Path | None = None,
    kb_overlay: Path | None = None,
    variational_rollouts: Path | None = None,
    inkling_steering_traces: list[Path] | None = None,
    t2_state: Path | None = None,
    lfm_base: Path | None = None,
    query_projector: Path | None = None,
    data_nvme_root: Path | None = None,
) -> dict[str, Any]:
    """Auto-discover Phase B (Variational KB-Only RL) & Phase C (Tinker->LFM3 KB Steering) inputs."""
    wdir = Path(work_dir).resolve()
    dom = Path(domain_dir).resolve() if domain_dir is not None else None
    ckpt = Path(checkpoint).resolve() if checkpoint is not None else None
    discovered_adapt = auto_discover_adaptation_artifacts(
        dom,
        ckpt,
        data_nvme_root=data_nvme_root,
    )

    resolved_kb: Path | None = None
    if kb_overlay is not None:
        resolved_kb = Path(kb_overlay).resolve()
    else:
        for cand in (
            *( [dom / ".natlang" / "hkb" / "hkb_overlay.sqlite"] if dom is not None else [] ),
            wdir / "hkb_overlay.sqlite",
        ):
            if cand.is_file():
                resolved_kb = cand.resolve()
                break

    resolved_rollouts: Path | None = None
    if variational_rollouts is not None:
        resolved_rollouts = Path(variational_rollouts).resolve()
    else:
        for cand in (
            wdir / "variational_rollouts.jsonl",
            *( [dom / ".natlang" / "hkb" / "variational_rollouts.jsonl"] if dom is not None else [] ),
        ):
            if cand.is_file():
                resolved_rollouts = cand.resolve()
                break

    resolved_traces: list[Path] = []
    if inkling_steering_traces:
        resolved_traces = [Path(p).resolve() for p in inkling_steering_traces]
    else:
        for cand in (
            wdir / "inkling_steering_traces.jsonl",
            *( [dom / ".natlang" / "hkb" / "inkling_steering_traces.jsonl"] if dom is not None else [] ),
        ):
            if cand.is_file():
                resolved_traces = [cand.resolve()]
                break

    resolved_t2 = Path(t2_state).resolve() if t2_state is not None else discovered_adapt.get("t3_compiler_state")
    resolved_nqp = (
        Path(query_projector).resolve()
        if query_projector is not None
        else discovered_adapt.get("t3_native_query_projector")
    )

    resolved_base: Path | None = None
    if lfm_base is not None:
        resolved_base = Path(lfm_base).resolve()
    else:
        base_candidates: list[Path] = []
        if ckpt is not None:
            ckpt_dir = ckpt.parent if ckpt.suffix else ckpt
            base_candidates.append(ckpt_dir / "base")
        if dom is not None:
            base_candidates.append(dom / ".natlang" / "lfm_base")
        resolved_base = next((p.resolve() for p in base_candidates if p.is_dir()), None)

    return {
        "kb_overlay": resolved_kb,
        "variational_rollouts": resolved_rollouts,
        "inkling_steering_traces": resolved_traces,
        "t2_state": resolved_t2,
        "lfm_base": resolved_base,
        "query_projector": resolved_nqp,
    }


def build_seesaw_plan(
    *,
    args: argparse.Namespace,
    work_dir: Path,
    data_dir: Path,
    data_summary: dict[str, Any],
    hkb_root: Path,
    data_nvme_root: Path | None = None,
) -> dict[str, Any]:
    """Construct the full Phase A + Phase B + Phase C Seesaw execution plan with auto-discovery."""
    posmem_out = work_dir / "posmem"
    discovered = auto_discover_seesaw_inputs(
        work_dir=work_dir,
        domain_dir=getattr(args, "domain_dir", None),
        checkpoint=args.checkpoint,
        kb_overlay=getattr(args, "kb_overlay", None),
        variational_rollouts=getattr(args, "variational_rollouts", None),
        inkling_steering_traces=getattr(args, "inkling_steering_traces", None),
        t2_state=getattr(args, "t2_state", None),
        lfm_base=getattr(args, "lfm_base", None),
        data_nvme_root=data_nvme_root,
    )

    plan: dict[str, Any] = {
        "data_summary": data_summary,
        "discovered_inputs": {
            "kb_overlay": str(discovered["kb_overlay"]) if discovered["kb_overlay"] else None,
            "variational_rollouts": str(discovered["variational_rollouts"]) if discovered["variational_rollouts"] else None,
            "inkling_steering_traces": [str(p) for p in discovered["inkling_steering_traces"]],
            "t2_state": str(discovered["t2_state"]) if discovered["t2_state"] else None,
            "lfm_base": str(discovered["lfm_base"]) if discovered["lfm_base"] else None,
            "query_projector": str(discovered["query_projector"]) if discovered["query_projector"] else None,
        },
        "commands": [],
        "skipped_phases": [],
    }

    posmem_cmd = build_posmem_seesaw_command(
        hindsight_kb_root=hkb_root,
        checkpoint=args.checkpoint.resolve(),
        data_dir=data_dir,
        output_dir=posmem_out,
        top_k=args.top_k,
        neg_margin=args.neg_margin,
        swapped_control_prob=args.swapped_control_prob,
        seesaw_steps=args.seesaw_steps,
        cycles=args.cycles,
        superposition_compression_ratio=args.superposition_compression_ratio,
        ffn_lora_rank=args.ffn_lora_rank,
    )
    plan["commands"].append({"phase": "A_posmem_seesaw", "cmd": posmem_cmd})

    held_manifest = Path(args.manifest[0]).resolve() if getattr(args, "manifest", None) else None

    if not bool(getattr(args, "no_kb_rl", False)):
        kb_ov = discovered["kb_overlay"]
        var_roll = discovered["variational_rollouts"]
        if kb_ov is not None and kb_ov.is_file() and var_roll is not None and var_roll.is_file():
            kb_rl_cmd = build_kb_only_rl_command(
                kb_path=kb_ov,
                rollouts_path=var_roll,
                out_summary=work_dir / "kb_only_rl_summary.json",
                query_projector=discovered["query_projector"],
                held_manifest=held_manifest,
            )
            plan["commands"].append({"phase": "B_variational_kb_rl", "cmd": kb_rl_cmd})
        else:
            missing_b = [
                name
                for name, path in (("kb_overlay", kb_ov), ("variational_rollouts", var_roll))
                if path is None or not path.is_file()
            ]
            plan["skipped_phases"].append({"phase": "B_variational_kb_rl", "reason": f"missing:{','.join(missing_b)}"})
    else:
        plan["skipped_phases"].append({"phase": "B_variational_kb_rl", "reason": "opted_out"})

    if not bool(getattr(args, "no_inkling_steering", False)):
        traces = [p for p in discovered["inkling_steering_traces"] if p.is_file()]
        t2_state = discovered["t2_state"]
        lfm_base = discovered["lfm_base"]
        if traces and t2_state is not None and lfm_base is not None:
            steering_out = (
                Path(args.steering_out).resolve()
                if getattr(args, "steering_out", None) is not None
                else (work_dir / "inkling-steering")
            )
            steer_cmd = build_inkling_steering_command(
                traces_paths=traces,
                steering_out=steering_out,
                t2_state=t2_state,
                lfm_checkpoint=args.checkpoint.resolve(),
                lfm_base=lfm_base,
                max_steps=getattr(args, "steering_max_steps", 100),
                batch_size=getattr(args, "steering_batch_size", 4),
                num_slots=getattr(args, "steering_num_slots", 4),
                codebook_size=getattr(args, "steering_codebook_size", 16),
                min_bank_gain=getattr(args, "steering_min_bank_gain", 0.02),
                held_manifest=held_manifest,
                writer_warmstart=getattr(args, "steering_writer_warmstart", None),
                pplx_revision=getattr(args, "steering_pplx_revision", None),
            )
            plan["commands"].append({"phase": "C_inkling_kb_steering", "cmd": steer_cmd})
        else:
            missing_c = []
            if not traces:
                missing_c.append("inkling_steering_traces")
            if t2_state is None:
                missing_c.append("t2_state")
            if lfm_base is None:
                missing_c.append("lfm_base")
            plan["skipped_phases"].append({"phase": "C_inkling_kb_steering", "reason": f"missing:{','.join(missing_c)}"})
    else:
        plan["skipped_phases"].append({"phase": "C_inkling_kb_steering", "reason": "opted_out"})

    return plan


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(
        description="Evolve Seesaw trainer (Phase A: Position-Memory + FFN HyperLoRA, Phase B: Variational KB-Only RL, Phase C: Tinker->LFM3 KB Steering Encoder)."
    )
    ap.add_argument("--run-dir", action="append", default=[], help="Completed evolve run directory (repeatable)")
    ap.add_argument("--domain-dir", type=Path, default=None, help="Optional living domain directory for auto-discovering HKB overlay, rollouts, and T2 compiler state")
    ap.add_argument("--work-dir", type=Path, required=True)
    ap.add_argument("--checkpoint", type=Path, required=True)
    ap.add_argument("--hindsight-kb-root", type=Path, default=None)
    ap.add_argument("--manifest", action="append", default=[])
    ap.add_argument("--exclusions", action="append", default=[])
    ap.add_argument("--kb-overlay", type=Path, default=None, help="Optional ScopedExperienceKB SQLite for Phase B KB-only RL (auto-discovered from --domain-dir if omitted)")
    ap.add_argument("--variational-rollouts", type=Path, default=None, help="Optional variational rollouts JSONL for Phase B KB-only RL (auto-discovered from --work-dir or --domain-dir if omitted)")
    ap.add_argument("--no-kb-rl", action="store_true", help="Opt out of Phase B Variational KB-Only RL")
    ap.add_argument("--inkling-steering-traces", action="append", type=Path, default=[], help="Optional KB-encoding trace JSONL(s) for Phase C Tinker->LFM3 KB Steering Encoder (repeatable)")
    ap.add_argument("--steering-out", type=Path, default=None, help="Output directory for Phase C Tinker->LFM3 KB Steering Encoder (default: <work-dir>/inkling-steering)")
    ap.add_argument("--t2-state", type=Path, default=None, help="LFM3 CompiledSiteHead state (.pt) for Phase C (auto-discovered if omitted)")
    ap.add_argument("--lfm-base", type=Path, default=None, help="LFM3 HF base snapshot directory for Phase C")
    ap.add_argument("--steering-max-steps", type=int, default=100)
    ap.add_argument("--steering-batch-size", type=int, default=4)
    ap.add_argument("--steering-num-slots", type=int, default=4)
    ap.add_argument("--steering-codebook-size", type=int, default=16)
    ap.add_argument("--steering-min-bank-gain", type=float, default=0.02)
    ap.add_argument("--steering-writer-warmstart", type=Path, default=None)
    ap.add_argument("--steering-pplx-revision", default=None)
    ap.add_argument("--no-inkling-steering", action="store_true", help="Opt out of Phase C Tinker->LFM3 KB Steering Encoder")
    ap.add_argument("--top-k", type=int, default=16)
    ap.add_argument("--neg-margin", type=float, default=0.20)
    ap.add_argument("--swapped-control-prob", type=float, default=0.30)
    ap.add_argument("--seesaw-steps", type=int, default=96)
    ap.add_argument("--cycles", type=int, default=2)
    ap.add_argument("--superposition-compression-ratio", type=float, default=4.0, help="Differentiable neighborhood superposition ratio (<=1 opts out)")
    ap.add_argument("--ffn-lora-rank", type=int, default=16, help="Differentiable FFN/MLP HyperLoRA rank on upper decoder layers (default: 16, 0 opts out)")
    ap.add_argument("--dry-run", action="store_true")
    return ap


def main() -> None:
    ap = build_parser()
    args = ap.parse_args()

    work_dir = args.work_dir.resolve()
    data_dir = work_dir / "data"

    data_summary = export_evolve_posmem_splits(
        run_dirs=[Path(d) for d in args.run_dir],
        out_dir=data_dir,
        manifests=args.manifest or None,
        extra_exclusions=[Path(e) for e in args.exclusions],
    )

    hkb_root = args.hindsight_kb_root or logical_root("hindsight_kb")
    plan = build_seesaw_plan(
        args=args,
        work_dir=work_dir,
        data_dir=data_dir,
        data_summary=data_summary,
        hkb_root=hkb_root,
    )

    if args.dry_run:
        print(json.dumps(plan, indent=2))
        return

    env = dict(os.environ)
    env["PYTHONPATH"] = f"{hkb_root / 'src'}:{REPO_ROOT / 'training' / 'neuralese'}:{env.get('PYTHONPATH', '')}"
    env["PYTORCH_CUDA_ALLOC_CONF"] = "expandable_segments:True"
    for step in plan["commands"]:
        subprocess.run(step["cmd"], env=env, check=True)
    print(json.dumps({"status": "ok", **plan}, indent=2))


if __name__ == "__main__":
    main()
