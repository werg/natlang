#!/usr/bin/env python3
"""End-to-end Seesaw training driver for `natlang evolve` (Spatial Hindsight KB + Position-Memory KB + Variational KB-Only RL).

Closes the train/test loop between `natlang evolve` trajectories and our differentiable memory layers:
  1. Exports verified `evolve` runs into strictly source-group-disjoint `sources.jsonl` / `consumers.jsonl` /
     `held.jsonl` datasets (never leaking `held-v2/v3/v4` or domain `exclusions.json`).
  2. Phase A (Memory Seesaw): Invokes `train_lattice_position_memory.py` (Shared Graded Lattice v4.5)
     jointly training all 4 KB injection channels (rank 32-64 FFN HyperLoRA, `PositionMemoryKVEditor`
     pre-RoPE KV edits + direct virtual KB KV prefix, `PositionReader` residual edits, and full-lattice
     `PositionMemoryControlProjector` multi-layer steering) over `Q=4` `MultiQueryLatticeProjector` +
     state-conditioned `SharedSimplexRouter` with 2-pass `write_two_pass` corpus builds, 100B-scale
     working-set `SparseNodeRMSUpdater` Seesaw (`capture_anchor=True` + O(U) `restore_anchor()` rollback),
     and counterfactual `fact_swap` gating (`--swapped-control-prob 0.30`).
  3. Phase B (Variational KB-Only RL): When compile-site variational rollouts are present, invokes
     `train_kb_only_rl.py` to update `ScopedExperienceKB` posteriors `(mu, log_sigma, key)` and
     `query_projector`/`writer` directly from task outcomes with frozen decoder.
  4. Phase C (Policy + Package-LoRA Seesaw): Refreshes base/package weights (<= 2 epochs) with live KB
     retrieval enabled, then gates promotion on held-out `with_kb` vs `empty_kb` paired lift.
"""
from __future__ import annotations

import argparse
import glob
import gzip
import hashlib
import json
import os
import sqlite3
import subprocess
import sys
from pathlib import Path
from typing import Any, Sequence

import numpy as np
import torch
import torch.nn.functional as F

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


def _open_jsonl_text(path: Path):
    if path.suffix == ".gz":
        return gzip.open(path, "rt", encoding="utf-8", errors="ignore", newline="\n")
    return path.open("r", encoding="utf-8", errors="ignore", newline="\n")


def _first_existing_jsonl(candidates: Sequence[Path]) -> Path | None:
    for cand in candidates:
        if cand.is_file():
            return cand
        gz = cand.with_name(cand.name + ".gz")
        if gz.is_file():
            return gz
    return None


def _existing_jsonl_files(candidates: Sequence[Path]) -> list[Path]:
    """Resolve the first matching JSONL family across candidates, including rotated ``.part-*.jsonl.gz`` shards."""
    for cand in candidates:
        parts = sorted(cand.parent.glob(f"{cand.stem}.part-*.jsonl.gz")) if cand.parent.is_dir() else []
        found: list[Path] = [p for p in parts if p.is_file()]
        if cand.is_file():
            found.append(cand)
        else:
            gz = cand.with_name(cand.name + ".gz")
            if gz.is_file():
                found.append(gz)
        if found:
            return found
    return []


def _discover_run_dirs(run_dirs: Sequence[str | Path], runs_globs: Sequence[str] = ()) -> list[Path]:
    discovered: list[Path] = []
    seen: set[Path] = set()
    for d in run_dirs:
        p = Path(d).expanduser().resolve()
        if p.is_dir() and p not in seen:
            seen.add(p)
            discovered.append(p)
    for pattern in runs_globs:
        for match in sorted(glob.glob(str(pattern), recursive=True)):
            p = Path(match).resolve()
            if p.is_dir() and p not in seen:
                seen.add(p)
                discovered.append(p)
    return discovered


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


def _resolve_raw_turns_list(rec: dict[str, Any]) -> list[Any]:
    """Return the first actual list-valued turn sequence (handling integer ``turns`` counts on raw exports)."""
    for key in ("turns", "trajectory", "verified_retry_turns"):
        val = rec.get(key)
        if isinstance(val, list) and val:
            return val
    return []


def _serialize_assistant_target(target: Any, max_text_chars: int) -> str:
    """Serialize string or dict assistant targets (including ``content`` + ``tool_calls`` / ``calls``)."""
    if target is None:
        return ""
    if isinstance(target, str):
        return target.strip()[:max_text_chars]
    if isinstance(target, dict):
        parts: list[str] = []
        raw_content = target.get("content")
        if isinstance(raw_content, str) and raw_content.strip():
            parts.append(raw_content.strip())
        elif raw_content is not None and not isinstance(raw_content, str):
            serialized_c = json.dumps(raw_content, ensure_ascii=False).strip()
            if serialized_c:
                parts.append(serialized_c)
        raw_tc = target.get("tool_calls") or target.get("calls")
        if raw_tc:
            parts.append(json.dumps({"tool_calls": raw_tc}, ensure_ascii=False))
        if not parts:
            raw_reason = target.get("reasoning") or target.get("reasoning_content")
            if isinstance(raw_reason, str) and raw_reason.strip():
                parts.append(raw_reason.strip())
        if parts:
            return "\n".join(parts)[:max_text_chars]
    return ""


def _serialize_message_content(m: dict[str, Any], max_text_chars: int) -> str:
    content = m.get("content")
    parts: list[str] = []
    if isinstance(content, str) and content.strip():
        parts.append(content.strip())
    elif content is not None and not isinstance(content, str):
        parts.append(json.dumps(content, ensure_ascii=False))
    raw_tc = m.get("tool_calls") or m.get("calls")
    if raw_tc:
        parts.append(json.dumps({"tool_calls": raw_tc}, ensure_ascii=False))
    return "\n".join(parts)[:max_text_chars] if parts else ""


def _extract_messages_from_executor(rec: dict[str, Any], max_text_chars: int) -> list[dict[str, str]]:
    """Extract valid chat `messages` (`role` in system/user/assistant/tool, `content` str) for `load_trajectories`."""
    valid_roles = {"system", "user", "assistant", "tool"}
    raw_turns = _resolve_raw_turns_list(rec)
    if raw_turns:
        # Take the richest turn's messages + its assistant target if present
        best_msgs: list[dict[str, str]] = []
        for t in reversed(raw_turns):
            if not isinstance(t, dict):
                continue
            msgs = t.get("messages") or t.get("context") or t.get("prompt")
            if isinstance(msgs, list) and msgs:
                cleaned: list[dict[str, str]] = []
                for m in msgs:
                    if not isinstance(m, dict):
                        continue
                    role = str(m.get("role") or "").strip().lower()
                    if role not in valid_roles:
                        continue
                    text_c = _serialize_message_content(m, max_text_chars)
                    if text_c:
                        cleaned.append({"role": role, "content": text_c})
                target = (
                    t.get("target")
                    or t.get("assistant")
                    or t.get("assistant_message")
                    or t.get("completion")
                    or t.get("response")
                )
                target_text = _serialize_assistant_target(target, max_text_chars)
                if target_text:
                    cleaned.append({"role": "assistant", "content": target_text})
                if any(m["role"] == "assistant" for m in cleaned):
                    best_msgs = cleaned
                    break
        if best_msgs:
            return best_msgs

    prompt = str(rec.get("prompt") or "").strip()
    raw_summary = (
        rec.get("summary")
        or rec.get("finalAnswer")
        or rec.get("output")
        or rec.get("traceSummary")
        or ""
    )
    if not isinstance(raw_summary, str):
        raw_summary = json.dumps(raw_summary, ensure_ascii=False)
    summary = raw_summary.strip()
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
        kb_path = _first_existing_jsonl([
            exp_dir / "kb_curation_episodes.jsonl",
            rdir / "converted" / "kb_curation_rows.jsonl",
            rdir / "kb_curation_episodes.jsonl",
        ])
        if kb_path is not None:
            with _open_jsonl_text(kb_path) as fh:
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
                    sgs = [sg] + [
                        str(x)
                        for x in (*(rec.get("sourceGroups") or ()), *(rec.get("source_groups") or ()))
                        if x
                    ]
                    tids = [tid] + [
                        str(x)
                        for x in (*(rec.get("taskIds") or ()), *(rec.get("task_ids") or ()))
                        if x
                    ]
                    if any(x in excluded for x in tids) or any(x in excluded for x in sgs):
                        dropped_excluded += 1
                        continue
                    if rec.get("split") == "holdout":
                        dropped_excluded += 1
                        continue
                    text = str(rec.get("text") or "").strip()
                    action = str(rec.get("action") or "ADD").upper()
                    raw_lift = rec.get("observedLift")
                    if raw_lift is None:
                        raw_lift = rec.get("observed_lift")
                    lift = float(raw_lift or 0.0)
                    if not text or action == "RETIRE" or lift < 0:
                        continue
                    scope = str(rec.get("scope") or f"domain:{rec.get('domain') or 'software-engineering'}")
                    dedup_key = f"kb:{scope}:{text[:120]}"
                    if dedup_key in seen_keys:
                        continue
                    seen_keys.add(dedup_key)
                    raw_rid = str(
                        rec.get("recordId")
                        or rec.get("record_id")
                        or hashlib.sha256(dedup_key.encode()).hexdigest()[:12]
                    )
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

        # 2. Executor trajectories (prefer slimmed/converted rollouts, including .jsonl.gz and Tinker RL shards).
        exec_candidates = [
            rdir / "converted" / "executor_rollouts.jsonl",
            exp_dir / "executor_trajectories.jsonl",
            rdir / "executor_rollouts.jsonl",
            rdir / "executor_trajectories.jsonl",
            rdir / "recorded-rollouts.jsonl",
            rdir / "evolve-opsd-twins.jsonl",
        ]
        exec_paths = _existing_jsonl_files(exec_candidates)
        for exec_path in exec_paths:
            with _open_jsonl_text(exec_path) as fh:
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
                    sgs = [sg] + [
                        str(x)
                        for x in (*(rec.get("sourceGroups") or ()), *(rec.get("source_groups") or ()))
                        if x
                    ]
                    tids = [tid] + [
                        str(x)
                        for x in (*(rec.get("taskIds") or ()), *(rec.get("task_ids") or ()))
                        if x
                    ]
                    if any(x in excluded for x in tids) or any(x in excluded for x in sgs):
                        dropped_excluded += 1
                        continue
                    if rec.get("split") == "holdout":
                        dropped_excluded += 1
                        continue
                    messages = _extract_messages_from_executor(rec, max_text_chars=max_text_chars)
                    if not messages:
                        continue
                    passed = bool(rec.get("passed")) or (
                        rec.get("answers_withheld") is True and bool(rec.get("verified_retry_turns"))
                    )
                    pkgs = [str(p) for p in (rec.get("mountedPackages") or rec.get("mounted_packages") or []) if p]
                    dom = str(rec.get("domain") or rec.get("evolve_domain") or "software-engineering")
                    scope = f"pkg:{pkgs[0]}" if pkgs else f"domain:{dom}"
                    aid = str(
                        rec.get("attemptId")
                        or rec.get("episode_id")
                        or rec.get("full_episode_key")
                        or rec.get("verified_retry_attempt_id")
                        or tid
                        or ""
                    )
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
                        "domain": dom,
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

    def _row_domain_scope(r: dict[str, Any]) -> str:
        dom = str(r.get("domain") or "").strip()
        if dom:
            return f"domain:{dom}"
        sc = str(r.get("scope") or "")
        if sc.startswith("domain:"):
            return sc
        return fallback_scope

    # First pass: roll sparse pkg:* scopes up into their own domain:<domain> scope (preserving multi-domain separation).
    grouped_by_scope: dict[str, list[dict[str, Any]]] = {}
    for sc, sc_rows in raw_by_scope.items():
        distinct_groups = {r.get("group_id") or r["source_id"] for r in sc_rows}
        distinct_blks = {_row_blocks_key(r) for r in sc_rows}
        if len(distinct_groups) >= 2 and len(distinct_blks) >= 2:
            grouped_by_scope.setdefault(sc, []).extend(sc_rows)
        else:
            for r in sc_rows:
                grouped_by_scope.setdefault(_row_domain_scope(r), []).append(r)

    # Pick the largest valid domain scope as ultimate fallback only if a domain itself still has < 2 distinct sources.
    valid_domain_scopes = sorted(
        (
            sc for sc, rows_in_sc in grouped_by_scope.items()
            if len({r.get("group_id") or r["source_id"] for r in rows_in_sc}) >= 2
            and len({_row_blocks_key(r) for r in rows_in_sc}) >= 2
        ),
        key=lambda sc: (-len(grouped_by_scope[sc]), sc),
    )
    if valid_domain_scopes:
        fallback_scope = valid_domain_scopes[0]

    for sc, sc_rows in grouped_by_scope.items():
        distinct_groups = {r.get("group_id") or r["source_id"] for r in sc_rows}
        distinct_blks = {_row_blocks_key(r) for r in sc_rows}
        target_sc = sc if (len(distinct_groups) >= 2 and len(distinct_blks) >= 2) else fallback_scope
        for r in sc_rows:
            r2 = {k: v for k, v in r.items() if k != "domain"}
            r2["scope"] = target_sc
            r2["knowledge_sources"] = None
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
            dom_sc = _row_domain_scope(r)
            scope = (
                r["scope"]
                if r["scope"] in available_set_by_scope
                else (dom_sc if dom_sc in available_set_by_scope else fallback_scope)
            )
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
            out.append({
                **{k: v for k, v in r.items() if k != "domain"},
                "scope": scope,
                "knowledge_sources": existing if existing else None,
            })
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


def _resolve_exclusions(
    manifests: Sequence[str] | None = None,
    extra_exclusions: Sequence[Path] | None = None,
    excluded: set[str] | None = None,
) -> tuple[set[str], list[str]]:
    if excluded is not None:
        return set(excluded), ["explicit"]
    excl, sources = load_held_exclusions(list(manifests) if manifests else None)
    excl |= _load_extra_exclusions([Path(p) for p in (extra_exclusions or ())])
    return excl, sources


def _record_is_excluded(rec: dict[str, Any], excluded: set[str]) -> bool:
    split = rec.get("split")
    norm_split = str(split).strip().lower() if split is not None else ""
    if norm_split and norm_split != "train":
        return True
    for key in ("taskId", "task_id", "id", "sourceGroup", "source_group", "taskFamily", "task_family"):
        val = rec.get(key)
        if val and str(val) in excluded:
            return True
    for key in ("taskIds", "task_ids", "sourceGroups", "source_groups"):
        vals = rec.get(key) or ()
        if any(str(v) in excluded for v in vals if v):
            return True
    return False


def _load_sqlite_kb_records(
    kb_path: Path,
) -> tuple[int, int, dict[str, list[dict[str, Any]]], dict[str, list[dict[str, Any]]], set[str]]:
    """Read `(key_dim, value_dim, by_record_id, by_scope, writer_identities)` read-only from a `ScopedExperienceKB` SQLite DB."""
    con = sqlite3.connect(f"file:{kb_path.resolve()}?mode=ro", uri=True)
    try:
        meta = dict(con.execute("SELECT k, v FROM meta").fetchall())
        key_dim = int(meta.get("key_dim", 128))
        value_dim = int(meta.get("value_dim", 256))
        writer_identities: set[str] = set()
        has_prov = con.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='experience_writer_provenance'"
        ).fetchone()
        if has_prov:
            for (wid,) in con.execute("SELECT DISTINCT writer_identity FROM experience_writer_provenance"):
                if wid:
                    writer_identities.add(str(wid).strip())
        by_record_id: dict[str, list[dict[str, Any]]] = {}
        by_scope: dict[str, list[dict[str, Any]]] = {}
        for _row_id, scope, k_blob, v_blob, raw_meta in con.execute(
            "SELECT id, scope, key, value, metadata FROM records ORDER BY id"
        ):
            try:
                mobj = json.loads(raw_meta) if isinstance(raw_meta, str) else {}
            except Exception:
                mobj = {}
            exp = mobj.get("natlang_experience") if isinstance(mobj.get("natlang_experience"), dict) else mobj
            rid = str(exp.get("record_id") or "")
            if not rid:
                continue
            k_arr = np.frombuffer(k_blob, dtype="<f4").copy()
            v_arr = np.frombuffer(v_blob, dtype="<f4").copy()
            if k_arr.size != key_dim or v_arr.size != value_dim:
                continue
            item = {
                "record_id": rid,
                "scope": str(scope),
                "key": torch.from_numpy(k_arr),
                "value": torch.from_numpy(v_arr),
                "text": str(exp.get("text") or ""),
                "task_ids": [str(t) for t in (mobj.get("hkb_task_ids") or ()) if t],
            }
            by_record_id.setdefault(rid, []).append(item)
            by_scope.setdefault(str(scope), []).append(item)
        return key_dim, value_dim, by_record_id, by_scope, writer_identities
    finally:
        con.close()


def _is_trigram_writer_identity(wid: str) -> bool:
    low = str(wid or "").strip().lower()
    return ("trigram" in low) or ("stage-a-deterministic" in low)


def _encoder_matches_kb_keys(
    encode_fn: Any,
    sample_items: Sequence[dict[str, Any]],
    *,
    min_cosine: float = 0.95,
) -> bool:
    """Verify mathematically that ``encode_fn`` lies in the exact same key space as stored KB entries."""
    checked = 0
    for item in sample_items:
        text = str(item.get("text") or "").strip()
        if not text:
            continue
        stored_k = item["key"].float()
        if float(stored_k.norm().item()) < 1e-6:
            continue
        enc_k, _, _ = encode_fn(text)
        enc_k = torch.as_tensor(enc_k, dtype=torch.float32).reshape(-1)
        if enc_k.shape != stored_k.shape or float(enc_k.norm().item()) < 1e-6:
            return False
        cos = float(F.cosine_similarity(enc_k.unsqueeze(0), stored_k.unsqueeze(0)).item())
        if cos < min_cosine:
            return False
        checked += 1
        if checked >= 3:
            break
    return checked > 0


def _resolve_kb_matching_query_encoder(
    *,
    key_dim: int,
    value_dim: int,
    by_record_id: dict[str, list[dict[str, Any]]],
    writer_identities: set[str],
    encode_fn: Any = None,
    pplx_revision: str | None = None,
    warmstart_dir: Path | None = None,
    writer_checkpoint: Path | None = None,
    encoder_device: str = "auto",
) -> tuple[Any | None, str | None, str | None]:
    """Resolve a query encoder guaranteed to match ``hkb_overlay.sqlite``'s stored key space.

    Returns ``(encoder_fn, resolved_writer_identity, error_reason)``. Never silently falls back to
    bag-of-trigrams against PPLX-0.6B / neural keys — fails closed instead.
    """
    from natlang_neuralese.compiler.kb_overlay import default_deterministic_text_encoder

    samples = [cands[0] for cands in by_record_id.values() if cands and cands[0].get("text")][:5]
    if encode_fn is not None:
        if samples and not _encoder_matches_kb_keys(encode_fn, samples, min_cosine=0.90):
            return None, None, "explicit_encoder_key_space_mismatch"
        return encode_fn, "explicit", None

    trigram_enc = default_deterministic_text_encoder(key_dim=key_dim, value_dim=value_dim)
    if writer_identities:
        if all(_is_trigram_writer_identity(w) for w in writer_identities):
            return trigram_enc, sorted(writer_identities)[0], None
        # Neural writer provenance recorded: attempt to load the matching neural encoder and verify key-space parity.
        try:
            from evolve_adaptation_pipeline import build_neural_hkb_encoder

            inferred_rev = pplx_revision
            if not inferred_rev:
                for wid in sorted(writer_identities):
                    if wid.startswith("pplx-embed-v2-late-0.6b:") and len(wid.split(":", 1)[1]) >= 8:
                        inferred_rev = None  # let build_neural_hkb_encoder auto-discover cached revision
                        break
            neural_enc, neural_wid, _ = build_neural_hkb_encoder(
                key_dim=key_dim,
                value_dim=value_dim,
                pplx_revision=inferred_rev,
                warmstart_dir=warmstart_dir,
                writer_checkpoint=writer_checkpoint,
                device=encoder_device,
            )
            if (neural_wid in writer_identities) or (
                samples and _encoder_matches_kb_keys(neural_enc, samples, min_cosine=0.95)
            ):
                return neural_enc, neural_wid, None
            return (
                None,
                None,
                f"neural encoder {neural_wid!r} does not match KB writer_identities={sorted(writer_identities)!r}",
            )
        except Exception as exc:
            return (
                None,
                None,
                f"cannot load matching neural encoder for KB writer_identities={sorted(writer_identities)!r}: {exc}",
            )

    # No writer provenance table: verify directly against stored keys so test trigram DBs pass while
    # unlabelled neural/PPLX DBs never get corrupted by bag-of-trigrams.
    if samples and _encoder_matches_kb_keys(trigram_enc, samples, min_cosine=0.99):
        return trigram_enc, "trigram-verified", None

    try:
        from evolve_adaptation_pipeline import build_neural_hkb_encoder

        neural_enc, neural_wid, _ = build_neural_hkb_encoder(
            key_dim=key_dim,
            value_dim=value_dim,
            pplx_revision=pplx_revision,
            warmstart_dir=warmstart_dir,
            writer_checkpoint=writer_checkpoint,
            device=encoder_device,
        )
        if samples and _encoder_matches_kb_keys(neural_enc, samples, min_cosine=0.95):
            return neural_enc, neural_wid, None
    except Exception:
        pass

    return (
        None,
        None,
        "KB keys do not match deterministic trigram encoder and no matching neural encoder was verified",
    )


def export_variational_kb_rollouts(
    run_dirs: Sequence[Path],
    kb_path: Path,
    out_path: Path,
    *,
    manifests: Sequence[str] | None = None,
    extra_exclusions: Sequence[Path] | None = None,
    excluded: set[str] | None = None,
    retrieval_temperature: float = 0.25,
    encode_fn: Any = None,
    pplx_revision: str | None = None,
    warmstart_dir: Path | None = None,
    writer_checkpoint: Path | None = None,
    encoder_device: str = "auto",
) -> dict[str, Any]:
    """Harvest verified `student_train` KB retrieval rollouts from `run_dirs` against `hkb_overlay.sqlite`.

    Emits exact Plackett-Luce retrieval rollout rows (`scope`, `split: 'student_train'`, `record_id`,
    `task_id`, `group`, `reward`, `z_sample`, `query_key`, `candidate_keys`, `retrieved_indices`,
    `entry_candidate_idx`, `entry_ids`, `old_ret_log_p`, `retrieval_temperature`) accepted directly by
    `train_kb_only_rl.py`, with fail-closed held/source-group exclusion and strict key-space parity.
    """
    from natlang_neuralese.compiler.variational_kb import plackett_luce_log_prob

    kb_file = Path(kb_path).resolve()
    dest = Path(out_path).resolve()
    if not kb_file.is_file():
        return {"out_path": str(dest), "rows": 0, "dropped_excluded": 0, "reason": "kb_missing"}

    excl, excl_sources = _resolve_exclusions(manifests, extra_exclusions, excluded)
    key_dim, value_dim, by_rid, by_scope, writer_identities = _load_sqlite_kb_records(kb_file)
    if not by_rid:
        return {"out_path": str(dest), "rows": 0, "dropped_excluded": 0, "reason": "kb_empty"}

    encoder, resolved_writer_id, mismatch_reason = _resolve_kb_matching_query_encoder(
        key_dim=key_dim,
        value_dim=value_dim,
        by_record_id=by_rid,
        writer_identities=writer_identities,
        encode_fn=encode_fn,
        pplx_revision=pplx_revision,
        warmstart_dir=warmstart_dir,
        writer_checkpoint=writer_checkpoint,
        encoder_device=encoder_device,
    )
    if encoder is None:
        warning = (
            f"Skipping variational KB rollout export for {kb_file}: {mismatch_reason}. "
            "Refusing to encode queries with bag-of-trigrams against a neural key space."
        )
        print(
            json.dumps({
                "event": "seesaw_kb_rollout_export_skipped",
                "reason": "writer_key_space_mismatch",
                "kb_path": str(kb_file),
                "kb_writer_identities": sorted(writer_identities),
                "warning": warning,
            }),
            file=sys.stderr,
            flush=True,
        )
        return {
            "out_path": str(dest),
            "rows": 0,
            "dropped_excluded": 0,
            "reason": "writer_key_space_mismatch",
            "warning": warning,
            "kb_writer_identities": sorted(writer_identities),
            "exclusion_sources": excl_sources,
        }

    dropped_excluded = 0
    raw_episodes: list[dict[str, Any]] = []
    attempts_per_task: dict[str, int] = {}

    for rdir in run_dirs:
        rp = Path(rdir).resolve()
        exec_candidates = [
            rp / "exports" / "executor_trajectories.jsonl",
            rp / "executor_trajectories.jsonl",
            rp / "converted" / "executor_rollouts.jsonl",
            rp / "executor_rollouts.jsonl",
            rp / "recorded-rollouts.jsonl",
        ]
        for exec_path in _existing_jsonl_files(exec_candidates):
            with _open_jsonl_text(exec_path) as fh:
                for line in fh:
                    s = line.strip()
                    if not s:
                        continue
                    try:
                        rec = json.loads(s)
                    except Exception:
                        continue
                    if not isinstance(rec, dict):
                        continue
                    if _record_is_excluded(rec, excl):
                        dropped_excluded += 1
                        continue
                    prov = rec.get("provenance") if isinstance(rec.get("provenance"), dict) else {}
                    ret_ids = [
                        str(x) for x in (
                            rec.get("retrievedKbIds")
                            or rec.get("retrieved_kb_ids")
                            or prov.get("retrievedKbIds")
                            or ()
                        ) if x
                    ]
                    app_ids = [
                        str(x) for x in (
                            rec.get("appliedKbIds")
                            or rec.get("applied_kb_ids")
                            or rec.get("appliedKbRecordIds")
                            or rec.get("applied_kb_record_ids")
                            or prov.get("appliedKbIds")
                            or ()
                        ) if x
                    ]
                    if not ret_ids and not app_ids:
                        continue
                    tid = str(rec.get("taskId") or rec.get("task_id") or "").strip()
                    if not tid:
                        continue
                    attempts_per_task[tid] = attempts_per_task.get(tid, 0) + 1
                    raw_episodes.append({
                        "rec": rec,
                        "task_id": tid,
                        "retrieved_ids": ret_ids,
                        "applied_ids": app_ids,
                    })

    rows: list[dict[str, Any]] = []
    seen_rollouts: set[tuple[str, str, str]] = set()
    temp = max(1e-4, float(retrieval_temperature))

    for ep in raw_episodes:
        rec = ep["rec"]
        tid = ep["task_id"]
        aid = str(rec.get("attemptId") or rec.get("episode_id") or f"{tid}:{len(rows)}")
        passed = bool(rec.get("passed"))
        raw_rew = rec.get("reward")
        reward = float(raw_rew) if isinstance(raw_rew, (int, float)) and not isinstance(raw_rew, bool) else (1.0 if passed else 0.0)
        pkgs = [str(p) for p in (rec.get("mountedPackages") or rec.get("mounted_packages") or ()) if p]
        preferred_scopes = [f"pkg:{p}" for p in pkgs] + [f"domain:{rec.get('domain') or 'software-engineering'}"]

        def _pick_entry(rid: str) -> dict[str, Any] | None:
            cands = by_rid.get(rid)
            if not cands:
                return None
            for sc in preferred_scopes:
                for c in cands:
                    if c["scope"] == sc:
                        return c
            return cands[0]

        ordered_ids = list(dict.fromkeys([*ep["applied_ids"], *ep["retrieved_ids"]]))
        matched_entries: list[dict[str, Any]] = []
        matched_set: set[tuple[str, str]] = set()
        for rid in ordered_ids:
            ent = _pick_entry(rid)
            if ent is not None and (ent["scope"], ent["record_id"]) not in matched_set:
                matched_entries.append(ent)
                matched_set.add((ent["scope"], ent["record_id"]))
        if not matched_entries:
            continue

        applied_set = set(ep["applied_ids"]) if ep["applied_ids"] else {e["record_id"] for e in matched_entries}
        chosen_entries = [e for e in matched_entries if e["record_id"] in applied_set] or matched_entries

        # Ensure >= 2 candidates in pool so Plackett-Luce retrieval log-probs have real contrastive signal.
        pool_entries = list(matched_entries)
        primary_scope = chosen_entries[0]["scope"]
        if len(pool_entries) < len(chosen_entries) + 2:
            for extra in by_scope.get(primary_scope, ()):
                if (extra["scope"], extra["record_id"]) not in matched_set:
                    pool_entries.append(extra)
                    matched_set.add((extra["scope"], extra["record_id"]))
                    if len(pool_entries) >= max(4, len(chosen_entries) + 2):
                        break
        if len(pool_entries) < 2:
            for sc_entries in by_scope.values():
                for extra in sc_entries:
                    if (extra["scope"], extra["record_id"]) not in matched_set:
                        pool_entries.append(extra)
                        matched_set.add((extra["scope"], extra["record_id"]))
                        if len(pool_entries) >= 2:
                            break
                if len(pool_entries) >= 2:
                    break

        q_text = str(rec.get("prompt") or "").strip()
        if not q_text:
            msgs = _extract_messages_from_executor(rec, max_text_chars=2000)
            q_text = " ".join(m["content"] for m in msgs if m["role"] == "user")[:1500] or tid
        q_key, _, _ = encoder(q_text)
        q_norm = F.normalize(q_key.float(), dim=-1)
        cand_mat = torch.stack([e["key"].float() for e in pool_entries], dim=0)
        scores = F.normalize(cand_mat, dim=-1) @ q_norm

        idx_by_key = {(e["scope"], e["record_id"]): i for i, e in enumerate(pool_entries)}
        ret_indices = [idx_by_key[(e["scope"], e["record_id"])] for e in chosen_entries]
        ret_idx_t = torch.tensor(ret_indices, dtype=torch.long)
        old_ret_log_p = float(plackett_luce_log_prob(scores, ret_idx_t, temperature=temp).item())

        cand_keys_list = cand_mat.tolist()
        q_list = q_key.float().tolist()
        entry_ids = [e["record_id"] for e in chosen_entries]
        eff_group = tid if attempts_per_task.get(tid, 0) >= 2 else primary_scope

        for chosen in chosen_entries:
            dedup = (aid, chosen["scope"], chosen["record_id"])
            if dedup in seen_rollouts:
                continue
            seen_rollouts.add(dedup)
            rows.append({
                "schema": "natlang.kb-variational-rollout/1",
                "scope": chosen["scope"],
                "split": "student_train",
                "record_id": chosen["record_id"],
                "task_id": tid,
                "group": eff_group,
                "reward": reward,
                "passed": passed,
                "sample_variational": False,
                "z_sample": chosen["value"].float().tolist(),
                "old_log_q": None,
                "query_key": q_list,
                "query_text": q_text[:1000],
                "candidate_keys": cand_keys_list,
                "retrieved_indices": ret_indices,
                "entry_candidate_idx": idx_by_key[(chosen["scope"], chosen["record_id"])],
                "entry_ids": entry_ids,
                "old_ret_log_p": old_ret_log_p,
                "retrieval_temperature": temp,
            })

    if rows:
        dest.parent.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_name(f".{dest.name}.{os.getpid()}.tmp")
        with tmp.open("w", encoding="utf-8", newline="\n") as fh:
            for r in rows:
                fh.write(json.dumps(r, ensure_ascii=False) + "\n")
        os.replace(tmp, dest)

    return {
        "out_path": str(dest),
        "rows": len(rows),
        "dropped_excluded": dropped_excluded,
        "exclusion_sources": excl_sources,
    }


def _extract_steering_turn(rec: dict[str, Any], max_text_chars: int) -> tuple[list[dict[str, str]], list[Any], dict[str, Any]] | None:
    """Extract `(messages, tools, target_assistant_dict)` from a passing executor trajectory."""
    valid_roles = {"system", "user", "assistant", "tool"}
    raw_turns = _resolve_raw_turns_list(rec)
    if raw_turns:
        for t in reversed(raw_turns):
            if not isinstance(t, dict):
                continue
            raw_msgs = t.get("messages") or t.get("context") or t.get("prompt") or []
            if not isinstance(raw_msgs, list) or not raw_msgs:
                continue
            cleaned: list[dict[str, str]] = []
            for m in raw_msgs:
                if not isinstance(m, dict):
                    continue
                role = str(m.get("role") or "").strip().lower()
                if role not in valid_roles:
                    continue
                text_c = _serialize_message_content(m, max_text_chars)
                if text_c:
                    cleaned.append({"role": role, "content": text_c})
            raw_tgt = (
                t.get("target")
                or t.get("assistant")
                or t.get("assistant_message")
                or t.get("completion")
                or t.get("response")
            )
            target: dict[str, Any] | None = None
            if isinstance(raw_tgt, dict):
                c = raw_tgt.get("content")
                if isinstance(c, str) and c.strip():
                    target = {"role": "assistant", "content": c[:max_text_chars]}
                    if raw_tgt.get("tool_calls") or raw_tgt.get("calls"):
                        target["tool_calls"] = raw_tgt.get("tool_calls") or raw_tgt.get("calls")
                elif raw_tgt.get("tool_calls") or raw_tgt.get("calls"):
                    target = {**raw_tgt, "role": "assistant"}
            elif isinstance(raw_tgt, str) and raw_tgt.strip():
                target = {"role": "assistant", "content": raw_tgt[:max_text_chars]}
            if cleaned and target is not None:
                tools = list(t.get("tools") or t.get("tools_offered") or ())
                return cleaned, tools, target

    prompt = str(rec.get("prompt") or "").strip()
    raw_summary = (
        rec.get("summary")
        or rec.get("finalAnswer")
        or rec.get("output")
        or rec.get("traceSummary")
        or ""
    )
    if not isinstance(raw_summary, str):
        raw_summary = json.dumps(raw_summary, ensure_ascii=False)
    summary = raw_summary.strip()
    if prompt and summary:
        return (
            [{"role": "user", "content": prompt[: max_text_chars // 2]}],
            [],
            {"role": "assistant", "content": summary[: max_text_chars // 2]},
        )
    return None


def export_inkling_steering_traces(
    run_dirs: Sequence[Path],
    out_path: Path,
    *,
    manifests: Sequence[str] | None = None,
    extra_exclusions: Sequence[Path] | None = None,
    excluded: set[str] | None = None,
    max_text_chars: int = 6000,
) -> dict[str, Any]:
    """Harvest verified passing/high-lift evolve trajectories + privileged KB context for `train_inkling_kb_encoder.py`.

    Enforces fail-closed held exclusions and emits rows matching `train_inkling_kb_encoder.py` + `run_t2.Sites.row`
    (`split: 'train'`, `task_id`, `source_group`, `source_groups`, `scope`, `site`, `key`, `header`,
    `messages`, `tools`, `target`, `kb_experience_text`, `source_text`, with `kb_experience_text != header`).
    """
    excl, excl_sources = _resolve_exclusions(manifests, extra_exclusions, excluded)
    dest = Path(out_path).resolve()

    kb_by_id: dict[str, dict[str, Any]] = {}
    kb_by_scope: dict[str, list[dict[str, Any]]] = {}
    dropped_excluded = 0

    for rdir in run_dirs:
        rp = Path(rdir).resolve()
        for kb_base in (
            rp / "exports" / "kb_curation_episodes.jsonl",
            rp / "kb_curation_episodes.jsonl",
            rp / "converted" / "kb_curation_rows.jsonl",
        ):
            kb_cand = _first_existing_jsonl([kb_base])
            if kb_cand is None:
                continue
            with _open_jsonl_text(kb_cand) as fh:
                for line in fh:
                    s = line.strip()
                    if not s:
                        continue
                    try:
                        rec = json.loads(s)
                    except Exception:
                        continue
                    if not isinstance(rec, dict):
                        continue
                    if _record_is_excluded(rec, excl):
                        dropped_excluded += 1
                        continue
                    action = str(rec.get("action") or "ADD").upper()
                    lift = float(rec.get("observedLift", rec.get("observed_lift", 0.0)) or 0.0)
                    text = str(rec.get("text") or "").strip()
                    if not text or action == "RETIRE" or lift < 0.0:
                        continue
                    scope = str(rec.get("scope") or f"domain:{rec.get('domain') or 'software-engineering'}")
                    rid = str(rec.get("recordId") or rec.get("record_id") or hashlib.sha256(text.encode("utf-8")).hexdigest()[:12])
                    sgs = {
                        str(x) for x in (
                            [rec.get("sourceGroup"), rec.get("source_group")]
                            + list(rec.get("sourceGroups") or ())
                            + list(rec.get("source_groups") or ())
                        ) if x
                    }
                    tids = {
                        str(x) for x in (
                            [rec.get("taskId"), rec.get("task_id")]
                            + list(rec.get("taskIds") or ())
                            + list(rec.get("task_ids") or ())
                        ) if x
                    }
                    entry = {
                        "record_id": rid,
                        "scope": scope,
                        "text": text[:max_text_chars],
                        "lift": lift,
                        "source_groups": sgs,
                        "task_ids": tids,
                    }
                    kb_by_id[rid] = entry
                    kb_by_scope.setdefault(scope, []).append(entry)

    # Sort scope pools by descending observed lift so highest-lift lessons are preferred.
    for sc_list in kb_by_scope.values():
        sc_list.sort(key=lambda e: (-float(e["lift"]), e["record_id"]))

    traces: list[dict[str, Any]] = []
    seen_keys: set[str] = set()

    for rdir in run_dirs:
        rp = Path(rdir).resolve()
        exec_candidates = [
            rp / "converted" / "executor_rollouts.jsonl",
            rp / "exports" / "executor_trajectories.jsonl",
            rp / "executor_trajectories.jsonl",
            rp / "executor_rollouts.jsonl",
            rp / "recorded-rollouts.jsonl",
            rp / "evolve-opsd-twins.jsonl",
        ]
        for exec_path in _existing_jsonl_files(exec_candidates):
            with _open_jsonl_text(exec_path) as fh:
                for line in fh:
                    s = line.strip()
                    if not s:
                        continue
                    try:
                        rec = json.loads(s)
                    except Exception:
                        continue
                    if not isinstance(rec, dict):
                        continue
                    if _record_is_excluded(rec, excl):
                        dropped_excluded += 1
                        continue
                    is_passed = bool(rec.get("passed")) or (
                        rec.get("answers_withheld") is True and bool(rec.get("verified_retry_turns"))
                    )
                    if not is_passed or bool(rec.get("criticalFailure") or rec.get("critical_failure")):
                        continue
                    tid = str(rec.get("taskId") or rec.get("task_id") or "").strip()
                    sg = str(rec.get("sourceGroup") or rec.get("source_group") or tid).strip()
                    if not tid or tid in excl or sg in excl:
                        dropped_excluded += 1
                        continue
                    extracted = _extract_steering_turn(rec, max_text_chars=max_text_chars)
                    if extracted is None:
                        continue
                    messages, tools, target = extracted
                    pkgs = [str(p) for p in (rec.get("mountedPackages") or rec.get("mounted_packages") or ()) if p]
                    domain = str(rec.get("domain") or rec.get("evolve_domain") or "software-engineering")
                    scope = f"pkg:{pkgs[0]}" if pkgs else f"domain:{domain}"

                    # Choose a unique header present in `messages` for `run_t2.Sites` (`init_header_state`).
                    header = ""
                    if messages and messages[0]["role"] == "system" and messages[0]["content"].strip():
                        header = messages[0]["content"].strip()
                    else:
                        header = f"You are executing a Natlang {scope} engineering task."
                        messages = [{"role": "system", "content": header}, *messages]

                # Gather genuine privileged KB context distinct from `header` (prefer applied/retrieved KB lessons,
                # then same-scope high-lift sibling lessons, then verifier/trace diagnostics).
                prov = rec.get("provenance") if isinstance(rec.get("provenance"), dict) else {}
                linked_ids = list(dict.fromkeys([
                    *(str(x) for x in (rec.get("appliedKbIds") or rec.get("applied_kb_ids") or rec.get("appliedKbRecordIds") or prov.get("appliedKbIds") or ()) if x),
                    *(str(x) for x in (rec.get("retrievedKbIds") or rec.get("retrieved_kb_ids") or prov.get("retrievedKbIds") or ()) if x),
                ]))
                priv_chunks: list[str] = []
                for rid in linked_ids:
                    ent = kb_by_id.get(rid)
                    if ent is not None and ent["text"] != header and ent["text"] not in priv_chunks:
                        priv_chunks.append(ent["text"])
                if not priv_chunks:
                    for ent in kb_by_scope.get(scope, ()):
                        if tid in ent["task_ids"] or (sg and sg in ent["source_groups"]):
                            continue
                        if ent["text"] != header:
                            priv_chunks.append(ent["text"])
                            if len(priv_chunks) >= 2:
                                break
                if not priv_chunks:
                    # Fallback across domain KB pool (sibling group only)
                    for sc_entries in kb_by_scope.values():
                        for ent in sc_entries:
                            if tid in ent["task_ids"] or (sg and sg in ent["source_groups"]):
                                continue
                            if ent["text"] != header:
                                priv_chunks.append(ent["text"])
                                break
                        if priv_chunks:
                            break
                if not priv_chunks:
                    vs = str(rec.get("verifierSummary") or rec.get("verifier_summary") or rec.get("traceSummary") or "").strip()
                    if vs and vs != header:
                        priv_chunks.append(f"Verified execution context ({scope}): {vs}")
                if not priv_chunks:
                    continue

                priv_text = "\n\n".join(priv_chunks)[:max_text_chars].strip()
                if not priv_text or priv_text == header:
                    continue

                aid = str(rec.get("attemptId") or rec.get("episode_id") or f"{tid}:{len(traces)}")
                row_key = f"{aid}:0"
                if row_key in seen_keys:
                    continue
                seen_keys.add(row_key)

                traces.append({
                    "schema": "natlang.inkling-steering-trace/1",
                    "split": "train",
                    "task_id": tid,
                    "id": tid,
                    "source_group": sg,
                    "source_groups": [sg] if sg else [tid],
                    "scope": scope,
                    "site": f"evolve:{scope}",
                    "key": row_key,
                    "family": str(rec.get("taskFamily") or domain),
                    "task_hint": str(rec.get("taskFamily") or scope),
                    "header": header,
                    "messages": messages,
                    "tools": tools,
                    "target": target,
                    "source_kind": "rollout",
                    "kb_experience_text": priv_text,
                    "source_text": priv_text,
                    "passed": True,
                    "reward": float(rec.get("reward", 1.0) or 1.0),
                })

    if traces:
        dest.parent.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_name(f".{dest.name}.{os.getpid()}.tmp")
        with tmp.open("w", encoding="utf-8", newline="\n") as fh:
            for row in traces:
                fh.write(json.dumps(row, ensure_ascii=False) + "\n")
        os.replace(tmp, dest)

    return {
        "out_path": str(dest),
        "rows": len(traces),
        "kb_lessons_indexed": len(kb_by_id),
        "dropped_excluded": dropped_excluded,
        "exclusion_sources": excl_sources,
    }


def _resolve_default_lfm_base(ckpt: Path | None, dom: Path | None) -> Path | None:
    """Resolve LFM3-1.7B HF base snapshot without hardcoded machine paths (checkpoint -> domain -> HF Hub cache)."""
    candidates: list[Path] = []
    if ckpt is not None:
        ckpt_dir = ckpt.parent if ckpt.suffix else ckpt
        candidates.append(ckpt_dir / "base")
    if dom is not None:
        candidates.append(dom / ".natlang" / "lfm_base")
    for cand in candidates:
        if cand.is_dir():
            return cand.resolve()

    try:
        from natlang_neuralese.model.lfm3_port import resolve_base as resolve_lfm3_base

        resolved = Path(resolve_lfm3_base())
        if resolved.is_dir():
            return resolved.resolve()
    except Exception:
        pass

    hub_dir = Path(
        os.environ.get("HF_HUB_CACHE")
        or str(Path(os.environ.get("HF_HOME", str(Path.home() / ".cache" / "huggingface"))) / "hub")
    ).expanduser()
    snap_root = hub_dir / "models--LiquidAI--LFM3-1.7B" / "snapshots"
    if snap_root.is_dir():
        snaps = [p for p in sorted(snap_root.iterdir(), reverse=True) if p.is_dir() and (p / "config.json").is_file()]
        if snaps:
            return snaps[0].resolve()
    return None


def build_posmem_seesaw_command(
    *,
    checkpoint: Path,
    data_dir: Path,
    output_dir: Path,
    hindsight_kb_root: Path | None = None,
    lfm_base: Path | None = None,
    top_k: int = 16,
    neg_margin: float = 0.20,
    swapped_control_prob: float = 0.30,
    seesaw_steps: int = 96,
    cycles: int = 2,
    stage1_steps: int = 160,
    stage2_steps: int = 160,
    ffn_lora_rank: int = 32,
    kv_prefix_tokens: int = 4,
    num_queries: int = 4,
    freeze_backbone_mlp: bool = True,
    warmup_fixed_reads: int = 16,
    match_embed_rms: bool = True,
) -> list[str]:
    del hindsight_kb_root  # Lattice v4.5 trainer lives directly inside this repository.
    cmd = [
        sys.executable,
        "-u",
        str(REPO_ROOT / "scripts" / "neuralese_data" / "train_lattice_position_memory.py"),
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
        "--stage2-steps",
        str(stage2_steps),
        "--seesaw-steps",
        str(seesaw_steps),
        "--cycles",
        str(cycles),
        "--stride",
        "8",
        "--max-tokens",
        "1024",
        "--top-k",
        str(top_k),
        "--empty-call-prob",
        "0.15",
        "--neg-margin",
        f"{neg_margin:.2f}",
        "--swapped-control-prob",
        f"{swapped_control_prob:.2f}",
        "--lr",
        "2e-4",
        "--record-lr",
        "1e-2",
        "--log-every",
        "16",
        "--seed",
        "17",
        "--num-queries",
        str(max(1, int(num_queries))),
        "--kv-prefix-tokens",
        str(max(0, int(kv_prefix_tokens))),
        "--ffn-lora-rank",
        str(int(ffn_lora_rank)),
        "--freeze-backbone-mlp" if freeze_backbone_mlp else "--no-freeze-backbone-mlp",
        "--warmup-fixed-reads",
        str(max(0, int(warmup_fixed_reads))),
        "--match-embed-rms" if match_embed_rms else "--no-match-embed-rms",
    ]
    if lfm_base is not None:
        cmd.extend(["--lfm-base", str(lfm_base)])
    return cmd


def build_fwem_memory_token_reader_command(
    *,
    posmem_dir: Path,
    checkpoint: Path,
    data_dir: Path,
    lfm_base: Path | None = None,
    steps: int = 64,
    warmup_fixed_reads: int = 16,
    lr: float = 2e-4,
    read_cost_nats: float = 0.05,
) -> list[str]:
    """Build command for Phase A2: train FWEM `UncertaintyGatedMemoryTokenReader` (`memory-token-reader.pt`)."""
    cmd = [
        sys.executable,
        "-u",
        str(REPO_ROOT / "scripts" / "neuralese_data" / "train_fwem_memory_token_reader.py"),
        "--posmem-dir",
        str(posmem_dir),
        "--checkpoint",
        str(checkpoint),
        "--consumers",
        str(data_dir / "consumers.jsonl"),
        "--held",
        str(data_dir / "held.jsonl"),
        "--steps",
        str(int(steps)),
        "--warmup-fixed-reads",
        str(max(0, int(warmup_fixed_reads))),
        "--lr",
        str(float(lr)),
        "--read-cost-nats",
        str(float(read_cost_nats)),
    ]
    if lfm_base is not None:
        cmd.extend(["--base", str(lfm_base)])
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
    held_manifests: Sequence[Path] | None = None,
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
    all_manifests: list[Path] = []
    if held_manifests:
        all_manifests.extend(Path(m) for m in held_manifests)
    if held_manifest is not None and Path(held_manifest) not in all_manifests:
        all_manifests.append(Path(held_manifest))
    for hm in all_manifests:
        cmd.extend(["--held-manifest", str(hm)])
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
    held_manifests: Sequence[Path] | None = None,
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
    all_manifests: list[Path] = []
    if held_manifests:
        all_manifests.extend(Path(m) for m in held_manifests)
    if held_manifest is not None and Path(held_manifest) not in all_manifests:
        all_manifests.append(Path(held_manifest))
    for hm in all_manifests:
        cmd.extend(["--held-manifest", str(hm)])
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
        resolved_base = _resolve_default_lfm_base(ckpt, dom)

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
    """Construct the full Phase A + Phase B + Phase C Seesaw execution plan with auto-discovery
    and automatic synthesis of missing Phase B (`variational_rollouts.jsonl`) and Phase C
    (`inkling_steering_traces.jsonl`) feeds from `run_dirs`."""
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

    run_dirs = _discover_run_dirs(
        getattr(args, "run_dir", None) or (),
        getattr(args, "runs_glob", None) or (),
    )
    manifests = list(getattr(args, "manifest", None) or ())
    extra_excls = [Path(e) for e in (getattr(args, "exclusions", None) or ())]
    synthesized: dict[str, Any] = {}

    if run_dirs:
        if (
            not bool(getattr(args, "no_kb_rl", False))
            and discovered["kb_overlay"] is not None
            and discovered["kb_overlay"].is_file()
            and (discovered["variational_rollouts"] is None or not discovered["variational_rollouts"].is_file())
        ):
            synth_roll = work_dir / "variational_rollouts.jsonl"
            roll_summary = export_variational_kb_rollouts(
                run_dirs=run_dirs,
                kb_path=discovered["kb_overlay"],
                out_path=synth_roll,
                manifests=manifests or None,
                extra_exclusions=extra_excls or None,
                warmstart_dir=getattr(args, "hkb_warmstart_dir", None),
                writer_checkpoint=getattr(args, "hkb_writer_checkpoint", None),
            )
            synthesized["variational_rollouts"] = roll_summary
            if synth_roll.is_file() and roll_summary.get("rows", 0) > 0:
                discovered["variational_rollouts"] = synth_roll.resolve()

        if (
            not bool(getattr(args, "no_inkling_steering", False))
            and not [p for p in discovered["inkling_steering_traces"] if p.is_file()]
        ):
            synth_traces = work_dir / "inkling_steering_traces.jsonl"
            trace_summary = export_inkling_steering_traces(
                run_dirs=run_dirs,
                out_path=synth_traces,
                manifests=manifests or None,
                extra_exclusions=extra_excls or None,
            )
            synthesized["inkling_steering_traces"] = trace_summary
            if synth_traces.is_file() and trace_summary.get("rows", 0) > 0:
                discovered["inkling_steering_traces"] = [synth_traces.resolve()]

    plan: dict[str, Any] = {
        "data_summary": data_summary,
        "synthesized_feeds": synthesized,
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
        lfm_base=discovered["lfm_base"],
        top_k=args.top_k,
        neg_margin=args.neg_margin,
        swapped_control_prob=args.swapped_control_prob,
        seesaw_steps=args.seesaw_steps,
        cycles=args.cycles,
        ffn_lora_rank=args.ffn_lora_rank,
        kv_prefix_tokens=int(getattr(args, "kv_prefix_tokens", 4)),
        num_queries=int(getattr(args, "num_queries", 4)),
        freeze_backbone_mlp=bool(getattr(args, "freeze_backbone_mlp", True)),
        warmup_fixed_reads=int(getattr(args, "warmup_fixed_reads", 16)),
        match_embed_rms=bool(getattr(args, "match_embed_rms", True)),
    )
    plan["commands"].append({"phase": "A_posmem_seesaw", "cmd": posmem_cmd})

    if bool(getattr(args, "memory_token_reader", True)):
        mtr_cmd = build_fwem_memory_token_reader_command(
            posmem_dir=posmem_out,
            checkpoint=args.checkpoint.resolve(),
            data_dir=data_dir,
            lfm_base=discovered["lfm_base"],
            steps=int(getattr(args, "mtr_steps", 64)),
            warmup_fixed_reads=int(getattr(args, "mtr_warmup_fixed_reads", 16)),
        )
        plan["commands"].append({"phase": "A2_fwem_memory_token_reader", "cmd": mtr_cmd})
    else:
        plan["skipped_phases"].append({"phase": "A2_fwem_memory_token_reader", "reason": "opted_out"})

    held_manifests = [Path(m).resolve() for m in (getattr(args, "manifest", None) or ())]

    if not bool(getattr(args, "no_kb_rl", False)):
        kb_ov = discovered["kb_overlay"]
        var_roll = discovered["variational_rollouts"]
        if kb_ov is not None and kb_ov.is_file() and var_roll is not None and var_roll.is_file():
            kb_rl_cmd = build_kb_only_rl_command(
                kb_path=kb_ov,
                rollouts_path=var_roll,
                out_summary=work_dir / "kb_only_rl_summary.json",
                query_projector=discovered["query_projector"],
                held_manifests=held_manifests or None,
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
                held_manifests=held_manifests or None,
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
    ap.add_argument("--runs-glob", action="append", default=[], help="Glob pattern matching completed evolve run directories (repeatable)")
    ap.add_argument("--domain-dir", type=Path, default=None, help="Optional living domain directory for auto-discovering HKB overlay, rollouts, and T2 compiler state")
    ap.add_argument("--work-dir", type=Path, required=True)
    ap.add_argument("--checkpoint", type=Path, required=True)
    ap.add_argument("--hindsight-kb-root", type=Path, default=None)
    ap.add_argument("--manifest", action="append", default=[])
    ap.add_argument("--exclusions", action="append", default=[])
    ap.add_argument("--kb-overlay", type=Path, default=None, help="Optional ScopedExperienceKB SQLite for Phase B KB-only RL (auto-discovered from --domain-dir if omitted)")
    ap.add_argument("--hkb-writer-checkpoint", type=Path, default=None, help="Optional Position-Memory / HKB writer checkpoint dir matching --kb-overlay key space")
    ap.add_argument("--hkb-warmstart-dir", type=Path, default=None, help="Optional PPLX warmstart dir (writer_H.pt/query_Q.pt) matching --kb-overlay key space")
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
    ap.add_argument("--ffn-lora-rank", type=int, default=32, help="Differentiable FFN/MLP HyperLoRA rank on upper decoder layers (default: 32, supports 32-64; 0 opts out)")
    ap.add_argument("--kv-prefix-tokens", type=int, default=4, help="Direct virtual KB KV prefix tokens per attention layer in PositionMemoryKVEditor (default: 4)")
    ap.add_argument("--num-queries", type=int, default=4, help="Q-way MultiQueryLatticeProjector query count for Lattice v4.5 (default: 4)")
    ap.add_argument("--freeze-backbone-mlp", action=argparse.BooleanOptionalAction, default=True, help="FWEM: freeze backbone MLP/FFN weights during Position-Memory Seesaw (default: on; --no-freeze-backbone-mlp opts out)")
    ap.add_argument("--warmup-fixed-reads", type=int, default=16, help="FWEM: fixed-read warmup steps in train_lattice_position_memory.py (default: 16)")
    ap.add_argument("--match-embed-rms", action=argparse.BooleanOptionalAction, default=True, help="FWEM: match injected memory vectors to backbone embedding RMS norm (default: on; --no-match-embed-rms opts out)")
    ap.add_argument("--memory-token-reader", action=argparse.BooleanOptionalAction, default=True, help="Phase A2: train & export FWEM UncertaintyGatedMemoryTokenReader (`memory-token-reader.pt`) into `<work-dir>/posmem` (default: on; --no-memory-token-reader opts out)")
    ap.add_argument("--mtr-steps", type=int, default=64, help="Phase A2 FWEM MemoryTokenReader training steps (default: 64)")
    ap.add_argument("--mtr-warmup-fixed-reads", type=int, default=16, help="Phase A2 FWEM MemoryTokenReader fixed-read warmup steps (default: 16)")
    ap.add_argument("--dry-run", action="store_true")
    return ap


def main() -> None:
    ap = build_parser()
    args = ap.parse_args()

    work_dir = args.work_dir.resolve()
    data_dir = work_dir / "data"

    resolved_run_dirs = _discover_run_dirs(args.run_dir, args.runs_glob)
    data_summary = export_evolve_posmem_splits(
        run_dirs=resolved_run_dirs,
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
