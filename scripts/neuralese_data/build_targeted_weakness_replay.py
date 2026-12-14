#!/usr/bin/env python3
"""Fail-closed curator for targeted weakness replay corpora (``chains.pkl`` + ``manifest.json``).

Audits verified on-disk trajectory corpora (``.jsonl`` / ``.jsonl.zst`` episodes, captured student
``rollouts.jsonl``, and ``sft_sources`` verified teacher WORK directories) for three targeted
model weakness buckets, enforces strict held-out custody separation, deduplicates per ``task_id``,
balances per bucket and per family, lowers into ``natlang.sft-chains/1`` compatible with
``grpo.py --replay-corpus``, and emits a full audit + gap ``manifest.json``.

Targeted weakness buckets:
  - ``bucket_a_blocked_failed``:
      Verified passing episodes whose final root ``return_result`` call emits
      ``status in {"blocked", "failed"}`` with a valid non-empty ``reason``, NO ``value``,
      zero ``return_result`` tool errors, and zero text-backend Neuralese workaround refusals.
  - ``bucket_b_concise_codebase_js``:
      Verified passing codebase/repository tracing episodes that solve concisely (default
      ``<= 8`` model turns) using programmatic JS traversal (``repo.files()``, ``folder``,
      loops, array higher-order methods, regex) with zero ``read_code`` calls and zero
      scope/reference/syntax tool errors.
  - ``bucket_c_clean_multistage_handoff``:
      Verified passing multi-stage Neuralese / blind-parent / fan-in handoff episodes with
      clean typed returns (no ``JSON.stringify`` finish stubs, no ``teacher_text`` stubs,
      no backend-workaround refusals), zero ``return_result`` blocked loops or errors, and
      concise child workers (default ``<= 4`` turns per child).

All input/output paths are supplied via CLI flags; no machine paths are hardcoded.
"""
from __future__ import annotations

import argparse
import collections
import hashlib
import json
import os
import pickle
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Iterable, Mapping, Sequence

import numpy as np

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
for _p in (str(REPO / "training" / "neuralese"), str(REPO), str(REPO / "scripts"), str(HERE)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import build_posmem_linked_splits as bpls  # noqa: E402
import exp0_sft  # noqa: E402
import ingest_tinker_trajectories as itt  # noqa: E402
import lower_rollout_turns  # noqa: E402
import sft_sources  # noqa: E402
from natlang_neuralese.common.hashing import sha256_file_hex  # noqa: E402
from natlang_neuralese.common.jsonio import utc_now_iso, write_json_durable  # noqa: E402
from natlang_neuralese.rl.cognitive_contrasts import (  # noqa: E402
    COGNITIVE_CAPABILITIES,
    extract_contrast_meta,
    is_pure_echo,
)

SCHEMA_CHAINS = "natlang.sft-chains/1"
SCHEMA_MANIFEST = "natlang.targeted-weakness-replay/1"

BUCKET_A = "bucket_a_blocked_failed"
BUCKET_B = "bucket_b_concise_codebase_js"
BUCKET_C = "bucket_c_clean_multistage_handoff"
BUCKET_D = "bucket_d_cognitive_contrasts"
ALL_BUCKETS = (BUCKET_A, BUCKET_B, BUCKET_C, BUCKET_D)
# Priority order when a single task_id qualifies for multiple buckets (rarest/highest-signal first).
# Bucket D only claims complete verified contrast pairs (both sides clean & verified).
BUCKET_PRIORITY = (BUCKET_D, BUCKET_A, BUCKET_C, BUCKET_B)

DEFAULT_COGNITIVE_CONTRAST_REPLAY_SHARE = 0.25  # 2 of 8 replay units; 0.0 opts out.

DEFAULT_GAP_THRESHOLD = 20

# Strict delimiter-bounded matcher for genuine repository/codebase families (avoids 'report'/'answer').
CODEBASE_TOKEN_RE = re.compile(
    r"(?:^|[:_\-/])(?:"
    r"real_repo_tracing|strict_repo_pipeline|strict_repo"
    r"|codebase|natlang-codebase|codebase-py|codebase-natlang|codebase-ops"
    r"|git_history|git-history|micro-codebase|micro_codebase"
    r"|repo_swe|repo_localisation|repo_navigation|repo-loc|repo-nav"
    r")(?:$|[:_\-/])",
    re.IGNORECASE,
)

# Programmatic JS traversal indicators inside eval tool calls.
PROG_JS_RE = re.compile(
    r"(?:"
    r"\.files\s*\(|\bfiles\s*\(|\bfolder\b|\bfor\s*\(|\bwhile\s*\("
    r"|\.(?:filter|map|reduce|find|forEach|flatMap|some|every|match|matchAll|split|includes)\s*\("
    r"|\bnew\s+RegExp\b|\/[^\/\n]+\/[gimsuy]*\.test\s*\("
    r"|\bObject\.(?:entries|keys|values)\s*\("
    r")"
)

# Scope/reference/syntax tool-error indicators (rejects scope thrashing).
SCOPE_ERROR_RE = re.compile(
    r"(?:ReferenceError|TypeError|SyntaxError|is not defined|Cannot read propert"
    r"|read_code.*error|not found in scope|unknown symbol)",
    re.IGNORECASE,
)

# Text-backend Neuralese refusal markers (not genuine task-level blocked/failed outcomes).
BACKEND_WORKAROUND_REASON_RE = re.compile(
    r"(?:neuralese-unsupported-backend"
    r"|Neuralese<[^>]*>.*(?:write port|writer|unavailable|unsupported|backend))",
    re.IGNORECASE,
)

# Families/task IDs representing multi-stage Neuralese / blind-parent / fan-in handoffs.
MULTISTAGE_NAME_RE = re.compile(
    r"(?:neuralese|blind[._-]parent|fanin|fan_in|sequential_hop|strict_multidoc|strict_repo"
    r"|composed|delegation|multi_capture|multi_round|deep_research|oolong_chunk|oolong_neuralese"
    r"|bgkit_privileged)",
    re.IGNORECASE,
)

# Key weakness sub-families explicitly checked for <20 verified coverage gaps.
TRACKED_GAP_PROBES: tuple[tuple[str, str, str], ...] = (
    ("bucket_a:blocked", BUCKET_A, "status:blocked"),
    ("bucket_a:failed", BUCKET_A, "status:failed"),
    ("bucket_b:real_repo_tracing", BUCKET_B, "substr:real_repo_tracing"),
    ("bucket_b:strict_repo_pipeline", BUCKET_B, "substr:strict_repo"),
    ("bucket_b:git_history", BUCKET_B, "substr:git_history|git-history"),
    ("bucket_b:micro_codebase", BUCKET_B, "substr:micro_codebase|micro-codebase"),
    ("bucket_c:native_blind_parent_neuralese", BUCKET_C, "native_blind_parent"),
)


def _deterministic_tie(seed: int, *parts: str) -> str:
    payload = "\x00".join((str(seed), *parts)).encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def extract_tool_calls(target: Mapping[str, Any] | None) -> list[tuple[str, dict[str, Any]]]:
    """Extract normalized ``(tool_name, args_dict)`` pairs from an assistant turn target."""
    out: list[tuple[str, dict[str, Any]]] = []
    if not isinstance(target, Mapping):
        return out
    for tc in target.get("tool_calls") or ():
        if not isinstance(tc, Mapping):
            continue
        fn = tc.get("function") if isinstance(tc.get("function"), Mapping) else tc
        name = str(fn.get("name") or "")
        args = fn.get("arguments")
        if isinstance(args, str):
            try:
                parsed = json.loads(args)
                args = parsed if isinstance(parsed, dict) else {"_raw": args}
            except Exception:
                args = {"_raw": args}
        elif isinstance(args, Mapping):
            args = dict(args)
        else:
            args = {}
        out.append((name, args))
    return out


def extract_episode_groups(ep: Mapping[str, Any]) -> set[str]:
    """Collect every split_group / source_group associated with an episode."""
    groups: set[str] = set()
    for grp in ep.get("source_groups") or ():
        if isinstance(grp, str) and grp:
            groups.add(grp)
    task = ep.get("task") if isinstance(ep.get("task"), Mapping) else {}
    for grp in task.get("source_groups") or ():
        if isinstance(grp, str) and grp:
            groups.add(grp)
    curr = task.get("curriculum") if isinstance(task.get("curriculum"), Mapping) else {}
    split_g = curr.get("split_group")
    if isinstance(split_g, str) and split_g:
        groups.add(split_g)
    ep_group = ep.get("group")
    if isinstance(ep_group, str) and ep_group:
        groups.add(ep_group)
    return groups


def get_episode_family(ep: Mapping[str, Any]) -> str:
    fam = ep.get("family")
    if isinstance(fam, str) and fam:
        return fam
    task = ep.get("task") if isinstance(ep.get("task"), Mapping) else {}
    fam = task.get("family")
    if isinstance(fam, str) and fam:
        return fam
    tid = str(ep.get("task_id") or "")
    return tid.split(":", 1)[0] if ":" in tid else "unknown"


def group_invocations(
    turns: Sequence[Mapping[str, Any]],
) -> tuple[dict[str, list[tuple[int, Mapping[str, Any]]]], set[str], set[str]]:
    """Group turns into invocations using explicit ``invocation_id`` or message-prefix resets."""
    has_explicit_ids = any(bool(t.get("invocation_id")) for t in turns)
    by_inv: dict[str, list[tuple[int, Mapping[str, Any]]]] = collections.defaultdict(list)
    inv_roles: dict[str, str] = {}

    if has_explicit_ids:
        for idx, turn in enumerate(turns):
            inv = str(turn.get("invocation_id") or "__default__")
            by_inv[inv].append((idx, turn))
            role = turn.get("invocation_role")
            if isinstance(role, str) and role:
                inv_roles[inv] = role
    else:
        seg_id = 0
        active_sigs: dict[tuple[str, str], tuple[str, int]] = {}
        for idx, turn in enumerate(turns):
            msgs = turn.get("messages") or ()
            sys_txt = str(msgs[0].get("content") or "")[:200] if msgs and isinstance(msgs[0], Mapping) else ""
            usr_txt = (
                str(msgs[1].get("content") or "")[:200]
                if len(msgs) > 1 and isinstance(msgs[1], Mapping)
                else ""
            )
            sig = (sys_txt, usr_txt)
            prev = active_sigs.get(sig)
            if prev is not None and len(msgs) >= prev[1]:
                cur_inv = prev[0]
                active_sigs[sig] = (cur_inv, len(msgs))
            else:
                cur_inv = f"inferred-{seg_id}"
                seg_id += 1
                active_sigs[sig] = (cur_inv, len(msgs))
            by_inv[cur_inv].append((idx, turn))
            role = turn.get("invocation_role")
            if isinstance(role, str) and role:
                inv_roles[cur_inv] = role

    root_invs = {inv for inv, role in inv_roles.items() if role == "root"}
    child_invs = {inv for inv, role in inv_roles.items() if role == "child"}
    if not root_invs and by_inv:
        first_inv = next(iter(by_inv.keys()))
        root_invs = {first_inv}
        child_invs = set(by_inv.keys()) - root_invs
    return by_inv, root_invs, child_invs


def analyze_episode(
    ep: Mapping[str, Any],
    *,
    max_codebase_turns: int = 8,
    max_child_turns: int = 4,
    min_reason_chars: int = 8,
) -> dict[str, Any]:
    """Classify one verified passing episode against Buckets A, B, and C."""
    raw_turns = ep.get("turns") or ()
    turns = [
        t
        for t in raw_turns
        if isinstance(t, Mapping)
        and not itt.is_scoring_probe_turn(t)
        and not itt._is_context_only_turn(t)
    ]
    n_turns = len(turns)
    family = get_episode_family(ep)
    task_id = str(ep.get("task_id") or "")

    has_backend_workaround = bool(sft_sources.backend_workaround(turns))
    by_inv, root_invs, child_invs = group_invocations(turns)
    turn_to_inv: dict[int, str] = {}
    for inv, items in by_inv.items():
        for idx, _ in items:
            turn_to_inv[idx] = inv

    return_results_all: list[tuple[int, str, bool, Any, Any, bool]] = []
    return_results_root: list[tuple[int, str, bool, Any, Any, bool]] = []
    read_code_calls = 0
    prog_js_evals = 0
    scope_errors = 0
    rr_errors = 0
    stringified_json_returns = 0
    teacher_text_pollution = 0

    for idx, turn in enumerate(turns):
        inv = turn_to_inv.get(idx, "__default__")
        is_root = inv in root_invs
        target = turn.get("target") if isinstance(turn.get("target"), Mapping) else {}
        msgs = turn.get("messages") or ()

        clean_msgs = itt.strip_teacher_text_collection_prompt(msgs)
        if sft_sources._has_teacher_text_pollution(clean_msgs, target) is not None:
            teacher_text_pollution += 1

        for msg in msgs:
            if isinstance(msg, Mapping) and msg.get("role") == "tool":
                txt = str(msg.get("content") or "")
                if SCOPE_ERROR_RE.search(txt):
                    scope_errors += 1
                if "return_result" in txt and any(k in txt.lower() for k in ("error", "rejected", "invalid")):
                    rr_errors += 1

        for name, args in extract_tool_calls(target):
            if name == "read_code":
                read_code_calls += 1
            elif name == "eval":
                code = str(args.get("code") or "")
                if PROG_JS_RE.search(code):
                    prog_js_evals += 1
                if args.get("finish") is True and "JSON.stringify" in code:
                    stringified_json_returns += 1
            elif name == "return_result":
                status = args.get("status")
                reason = args.get("reason")
                has_value = "value" in args and args.get("value") not in (None, "")
                info = (idx, inv, is_root, status, reason, has_value)
                return_results_all.append(info)
                if is_root:
                    return_results_root.append(info)

    # Bucket A: Clean root return_result(status="blocked"|"failed", reason=...) with NO value.
    bucket_a = False
    bucket_a_status: str | None = None
    if return_results_root and not has_backend_workaround and rr_errors == 0:
        _, _, _, status, reason, has_value = return_results_root[-1]
        root_bf_count = sum(1 for r in return_results_root if r[3] in ("blocked", "failed"))
        if (
            status in ("blocked", "failed")
            and isinstance(reason, str)
            and len(reason.strip()) >= min_reason_chars
            and not BACKEND_WORKAROUND_REASON_RE.search(reason)
            and not has_value
            and root_bf_count <= 2
        ):
            bucket_a = True
            bucket_a_status = str(status)

    # Bucket B: Concise programmatic JS codebase/repository traversal.
    is_codebase = bool(CODEBASE_TOKEN_RE.search(family) or CODEBASE_TOKEN_RE.search(task_id))
    bucket_b = (
        is_codebase
        and 1 <= n_turns <= max_codebase_turns
        and prog_js_evals >= 1
        and read_code_calls == 0
        and scope_errors == 0
        and not has_backend_workaround
    )

    # Bucket C: Clean multi-stage Neuralese / blind-parent / fan-in handoff.
    eg = ep.get("execution_graph")
    eg_list = eg if isinstance(eg, list) else []
    eg_block_events = sum(
        1
        for e in eg_list
        if isinstance(e, Mapping)
        and e.get("kind") in ("block_write", "block_read", "neuralese_write", "neuralese_read")
    )
    ne_exchanges = int(ep.get("neuralese_exchanges") or 0)
    if ne_exchanges == 0 and isinstance(ep.get("facts"), Mapping):
        ne_exchanges = int(ep["facts"].get("neuralese_exchanges") or 0)
    is_multistage = bool(MULTISTAGE_NAME_RE.search(family) or MULTISTAGE_NAME_RE.search(task_id))
    has_children = len(child_invs) >= 1
    observed_max_child_turns = max((len(by_inv[c]) for c in child_invs), default=0)
    blocked_rr_count = sum(1 for r in return_results_all if r[3] in ("blocked", "failed"))
    is_native_blind_parent = bool(
        has_children
        and (eg_block_events > 0 or ne_exchanges > 0)
        and bool(re.search(r"(?:neuralese|blind[._-]parent|fanin|strict_multidoc|strict_repo)", family + " " + task_id, re.I))
    )

    bucket_c = (
        has_children
        and (ne_exchanges > 0 or eg_block_events > 0 or is_multistage)
        and observed_max_child_turns <= max_child_turns
        and blocked_rr_count == 0
        and rr_errors == 0
        and teacher_text_pollution == 0
        and stringified_json_returns == 0
        and not has_backend_workaround
    )

    # Bucket D: Verified cognitive contrast side (paired-side completeness enforced during selection).
    contrast_meta = extract_contrast_meta(ep)
    cognitive_reject_reasons: list[str] = []
    pure_echo = False
    bucket_d = False
    if contrast_meta is not None:
        if not contrast_meta.get("visible_evidence_sufficient", True):
            cognitive_reject_reasons.append("invisible_evidence")
        if rr_errors > 0:
            cognitive_reject_reasons.append("return_result_error")
        if has_backend_workaround:
            cognitive_reject_reasons.append("backend_workaround")
        if teacher_text_pollution > 0:
            cognitive_reject_reasons.append("teacher_text_pollution")
        if stringified_json_returns > 0:
            cognitive_reject_reasons.append("stringified_json_return")

        # Reject episodes whose verification metadata flags broken intermediate/entity/source grounding.
        verif = ep.get("verification") if isinstance(ep.get("verification"), Mapping) else {}
        if verif.get("intermediate_claims_ok") is False:
            cognitive_reject_reasons.append("incorrect_intermediate_claims")
        if verif.get("recipient_binding_ok") is False or verif.get("wrong_recipient") is True:
            cognitive_reject_reasons.append("wrong_recipient")
        if verif.get("source_attribution_ok") is False or verif.get("switched_sources") is True:
            cognitive_reject_reasons.append("switched_sources")

        # Catch verbatim prompt echoing on string terminal returns.
        if return_results_root and turns:
            last_idx = return_results_root[-1][0]
            last_turn = turns[last_idx]
            last_target = last_turn.get("target") if isinstance(last_turn.get("target"), Mapping) else {}
            prompt_blob = " ".join(
                str(m.get("content") or "")
                for m in (last_turn.get("messages") or ())
                if isinstance(m, Mapping) and m.get("role") == "user"
            )
            for name, args in extract_tool_calls(last_target):
                if name == "return_result" and isinstance(args.get("value"), str):
                    if is_pure_echo(args["value"], prompt_blob):
                        pure_echo = True
                        cognitive_reject_reasons.append("pure_prompt_echo")
                        break

        bucket_d = len(cognitive_reject_reasons) == 0

    buckets: list[str] = []
    if bucket_a:
        buckets.append(BUCKET_A)
    if bucket_b:
        buckets.append(BUCKET_B)
    if bucket_c:
        buckets.append(BUCKET_C)
    if bucket_d:
        buckets.append(BUCKET_D)

    return {
        "task_id": task_id,
        "family": family,
        "n_turns": n_turns,
        "n_invocations": len(by_inv),
        "n_child_invocations": len(child_invs),
        "max_child_turns": observed_max_child_turns,
        "buckets": buckets,
        "bucket_a": bucket_a,
        "bucket_a_status": bucket_a_status,
        "bucket_b": bucket_b,
        "bucket_c": bucket_c,
        "bucket_d": bucket_d,
        "contrast_meta": contrast_meta,
        "pure_echo": pure_echo,
        "cognitive_reject_reasons": cognitive_reject_reasons,
        "is_codebase": is_codebase,
        "is_native_blind_parent": is_native_blind_parent,
        "prog_js_evals": prog_js_evals,
        "read_code_calls": read_code_calls,
        "scope_errors": scope_errors,
        "rr_errors": rr_errors,
        "blocked_rr_count": blocked_rr_count,
        "eg_block_events": eg_block_events,
        "ne_exchanges": ne_exchanges,
        "has_backend_workaround": has_backend_workaround,
    }


@dataclass
class CandidateEpisode:
    bucket: str
    task_id: str
    family: str
    source_kind: str  # 'rollout_captured' | 'episodes_jsonl' | 'sd_teacher_work'
    source_label: str
    episode_key: str
    reward: float
    n_turns: int
    source_groups: list[str]
    analysis: dict[str, Any]
    episode: dict[str, Any] | None = None
    work_dir: Path | None = None
    replay_name: str | None = None
    teacher_model: str = ""


def _candidate_rank_key(cand: CandidateEpisode, seed: int) -> tuple[Any, ...]:
    """Prefer captured native blind-parent rollouts, concise trajectories, higher reward, deterministic tie."""
    prefer_captured = 0 if cand.source_kind == "rollout_captured" else 1
    prefer_native_bp = 0 if cand.analysis.get("is_native_blind_parent") else 1
    return (
        prefer_captured,
        prefer_native_bp,
        cand.n_turns,
        -round(float(cand.reward), 6),
        _deterministic_tie(seed, cand.bucket, cand.task_id, cand.episode_key),
    )


def select_balanced_candidates(
    candidates_by_bucket: Mapping[str, Sequence[CandidateEpisode]],
    *,
    max_per_bucket: int = 120,
    max_per_family: int = 25,
    seed: int = 20261208,
    enable_cognitive_contrasts: bool = True,
    cognitive_contrast_replay_share: float = DEFAULT_COGNITIVE_CONTRAST_REPLAY_SHARE,
) -> tuple[dict[str, list[CandidateEpisode]], dict[str, Any]]:
    """Deduplicate per ``task_id`` across buckets (priority D > A > C > B) and balance across families.

    For ``BUCKET_D`` (cognitive contrasts), admission is strictly pair-complete: a ``contrast_id``
    is admitted ONLY when >= 2 distinct branches are verified clean passes, duplicate passes for
    one ``(contrast_id, branch)`` collapse to a single best trajectory, and both sides of every
    selected contrast are always retained together under caps.
    """
    claimed_tasks: set[str] = set()
    selected: dict[str, list[CandidateEpisode]] = {b: [] for b in ALL_BUCKETS}
    selection_stats: dict[str, Any] = {}

    for bucket in BUCKET_PRIORITY:
        raw = list(candidates_by_bucket.get(bucket) or ())
        if bucket == BUCKET_D:
            if not enable_cognitive_contrasts or float(cognitive_contrast_replay_share) <= 0.0:
                selected[bucket] = []
                selection_stats[bucket] = {
                    "enabled": False,
                    "raw_matches": len(raw),
                    "complete_pairs": 0,
                    "incomplete_contrasts": [],
                    "selected_pairs": 0,
                    "selected_tasks": 0,
                    "unique_eligible_tasks": 0,
                    "dedup_within_bucket": 0,
                    "selected_by_capability": {},
                    "selected_by_family": {},
                }
                continue

            # 1. Deduplicate per (contrast_id, branch) keeping the best clean trajectory.
            by_pair_branch: dict[tuple[str, str], CandidateEpisode] = {}
            dup_within = 0
            for cand in raw:
                meta = cand.analysis.get("contrast_meta")
                if not isinstance(meta, Mapping):
                    continue
                key = (str(meta["contrast_id"]), str(meta["branch"]))
                prev = by_pair_branch.get(key)
                if prev is None:
                    by_pair_branch[key] = cand
                else:
                    dup_within += 1
                    if _candidate_rank_key(cand, seed) < _candidate_rank_key(prev, seed):
                        by_pair_branch[key] = cand

            # 2. Group by contrast_id and keep ONLY complete pairs (>= 2 distinct branches, distinct task_ids).
            grouped: dict[str, dict[str, CandidateEpisode]] = collections.defaultdict(dict)
            for (cid, branch), cand in by_pair_branch.items():
                grouped[cid][branch] = cand

            complete_pairs: list[tuple[str, str, str, list[CandidateEpisode]]] = []
            incomplete_contrasts: list[dict[str, Any]] = []
            for cid, branches in sorted(grouped.items()):
                unique_tids = {c.task_id for c in branches.values()}
                if len(branches) < 2 or len(unique_tids) < 2:
                    sample = next(iter(branches.values()))
                    cmeta = sample.analysis.get("contrast_meta") or {}
                    incomplete_contrasts.append({
                        "contrast_id": cid,
                        "capability": str(cmeta.get("capability") or "unknown"),
                        "present_branches": sorted(branches.keys()),
                    })
                    continue
                ordered_sides = [branches[b] for b in sorted(branches.keys())[:2]]
                cmeta = ordered_sides[0].analysis.get("contrast_meta") or {}
                cap = str(cmeta.get("capability") or "unknown")
                fam = ordered_sides[0].family
                complete_pairs.append((cid, cap, fam, ordered_sides))

            # 3. Balance complete pairs across capabilities (rarest first) respecting pair-level caps.
            by_cap: dict[str, list[tuple[str, str, str, list[CandidateEpisode]]]] = collections.defaultdict(list)
            for item in complete_pairs:
                by_cap[item[1]].append(item)
            pair_cap_total = (max_per_bucket // 2) if max_per_bucket > 0 else 0
            pair_cap_per_fam = max(1, max_per_family // 2) if max_per_family > 0 else 0
            cap_queues: list[tuple[str, list[tuple[str, str, str, list[CandidateEpisode]]]]] = []
            for cap, items in sorted(by_cap.items(), key=lambda kv: (len(kv[1]), kv[0])):
                items.sort(key=lambda it: (
                    _candidate_rank_key(it[3][0], seed),
                    _candidate_rank_key(it[3][1], seed),
                ))
                cap_queues.append((cap, items))

            chosen_pairs: list[tuple[str, str, str, list[CandidateEpisode]]] = []
            fam_pair_counts: collections.Counter[str] = collections.Counter()
            over_family_cap = 0
            idx = 0
            while True:
                progressed = False
                for _cap, items in cap_queues:
                    if idx < len(items):
                        item = items[idx]
                        fam = item[2]
                        if pair_cap_per_fam > 0 and fam_pair_counts[fam] >= pair_cap_per_fam:
                            over_family_cap += 1
                            continue
                        if pair_cap_total <= 0 or len(chosen_pairs) < pair_cap_total:
                            chosen_pairs.append(item)
                            fam_pair_counts[fam] += 1
                            progressed = True
                if not progressed or (pair_cap_total > 0 and len(chosen_pairs) >= pair_cap_total):
                    break
                idx += 1

            chosen: list[CandidateEpisode] = []
            for _cid, _cap, _fam, sides in chosen_pairs:
                for cand in sides:
                    chosen.append(cand)
                    claimed_tasks.add(cand.task_id)
            selected[bucket] = chosen
            selection_stats[bucket] = {
                "enabled": True,
                "replay_share": float(cognitive_contrast_replay_share),
                "raw_matches": len(raw),
                "unique_eligible_tasks": sum(len(it[3]) for it in complete_pairs),
                "complete_pairs": len(complete_pairs),
                "incomplete_contrasts": incomplete_contrasts,
                "dedup_within_bucket": dup_within,
                "dropped_by_family_cap": over_family_cap * 2,
                "selected_pairs": len(chosen_pairs),
                "selected_tasks": len(chosen),
                "selected_by_capability": dict(
                    sorted(collections.Counter(it[1] for it in chosen_pairs).items())
                ),
                "selected_by_family": dict(
                    sorted(collections.Counter(c.family for c in chosen).items(), key=lambda kv: (-kv[1], kv[0]))
                ),
            }
            continue

        # 1. Deduplicate per task_id within bucket (keeping highest-ranked clean episode).
        best_by_task: dict[str, CandidateEpisode] = {}
        dup_within = 0
        cross_bucket_claimed = 0
        for cand in raw:
            if cand.task_id in claimed_tasks:
                cross_bucket_claimed += 1
                continue
            prev = best_by_task.get(cand.task_id)
            if prev is None:
                best_by_task[cand.task_id] = cand
            else:
                dup_within += 1
                if _candidate_rank_key(cand, seed) < _candidate_rank_key(prev, seed):
                    best_by_task[cand.task_id] = cand

        # 2. Group unique tasks by family and apply per-family cap.
        by_fam: dict[str, list[CandidateEpisode]] = collections.defaultdict(list)
        for cand in best_by_task.values():
            by_fam[cand.family].append(cand)
        fam_queues: list[tuple[str, list[CandidateEpisode]]] = []
        over_family_cap = 0
        for fam, items in sorted(by_fam.items(), key=lambda kv: (len(kv[1]), kv[0])):
            items.sort(key=lambda c: _candidate_rank_key(c, seed))
            if max_per_family > 0 and len(items) > max_per_family:
                over_family_cap += len(items) - max_per_family
                items = items[:max_per_family]
            fam_queues.append((fam, items))

        # 3. Round-robin across families (rarest families first) up to max_per_bucket.
        chosen: list[CandidateEpisode] = []
        idx = 0
        while True:
            progressed = False
            for _fam, items in fam_queues:
                if idx < len(items):
                    if max_per_bucket <= 0 or len(chosen) < max_per_bucket:
                        chosen.append(items[idx])
                        progressed = True
            if not progressed or (max_per_bucket > 0 and len(chosen) >= max_per_bucket):
                break
            idx += 1

        for cand in chosen:
            claimed_tasks.add(cand.task_id)
        selected[bucket] = chosen
        selection_stats[bucket] = {
            "raw_matches": len(raw),
            "unique_eligible_tasks": len(best_by_task),
            "dedup_within_bucket": dup_within,
            "claimed_by_higher_priority_bucket": cross_bucket_claimed,
            "dropped_by_family_cap": over_family_cap,
            "selected_tasks": len(chosen),
            "unique_eligible_by_family": dict(
                sorted(collections.Counter(c.family for c in best_by_task.values()).items(), key=lambda kv: (-kv[1], kv[0]))
            ),
            "selected_by_family": dict(
                sorted(collections.Counter(c.family for c in chosen).items(), key=lambda kv: (-kv[1], kv[0]))
            ),
        }

    return selected, selection_stats


@dataclass
class ExtendedHeldCustody:
    custody: bpls.HeldCustody
    registry_task_ids: set[str] = field(default_factory=set)

    def match_reason(
        self,
        task_id: str,
        episode_groups: set[str],
        task_row: dict[str, Any] | None,
    ) -> str | None:
        reason = self.custody.match_reason(task_id, episode_groups, task_row)
        if reason is not None:
            return reason
        if task_id in self.registry_task_ids:
            return "registry_held_id"
        return None


def _ingest_held_manifest_file(
    manifest_path: Path,
    custody: bpls.HeldCustody,
    registry_task_ids: set[str],
    seen_paths: set[str],
) -> None:
    """Fold a held manifest (including ``also_excludes`` and reservation specs) into ``custody``."""
    from natlang_neuralese.rl.held_eval import RESERVATIONS_SCHEMA, held_source_groups

    resolved = str(manifest_path.resolve())
    if resolved in seen_paths or not manifest_path.is_file():
        return
    seen_paths.add(resolved)
    data = json.loads(manifest_path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"Invalid held manifest file: {manifest_path}")
    if data.get("schema") == RESERVATIONS_SCHEMA:
        custody.reservations.append(data)
        for grp in data.get("groups") or ():
            if isinstance(grp, str) and grp:
                custody.source_groups.add(grp)
        return
    custody.source_groups.update(held_source_groups(manifest_path))
    for item in data.get("tasks") or ():
        if isinstance(item, dict) and isinstance(item.get("id"), str) and item["id"]:
            registry_task_ids.add(item["id"])
            custody.task_ids.add(item["id"])
    for grp in data.get("excluded_split_groups") or ():
        if isinstance(grp, str) and grp:
            custody.source_groups.add(grp)
    excl_sibling = manifest_path.parent / "exclusion-ids.json"
    if excl_sibling.is_file():
        excl_raw = json.loads(excl_sibling.read_text(encoding="utf-8"))
        if isinstance(excl_raw, list):
            for tid in excl_raw:
                if isinstance(tid, str) and tid:
                    registry_task_ids.add(tid)
                    custody.task_ids.add(tid)
    for earlier in data.get("also_excludes") or ():
        if isinstance(earlier, dict) and earlier.get("path"):
            _ingest_held_manifest_file(Path(earlier["path"]), custody, registry_task_ids, seen_paths)


def load_extended_custody(
    held_dirs: Sequence[Path],
    *,
    include_registry_held: bool = True,
) -> ExtendedHeldCustody:
    """Load fail-closed custody from ``--held-dir`` directories plus optional registry ``held-eval*`` roles."""
    base = bpls.load_held_custody(list(held_dirs))
    reg_ids: set[str] = set()
    seen_paths: set[str] = set()
    # Also follow any also_excludes pointers inside explicit --held-dir manifests.
    for raw_dir in held_dirs:
        mpath = Path(raw_dir).resolve() / "manifest.json"
        if mpath.is_file():
            _ingest_held_manifest_file(mpath, base, reg_ids, seen_paths)
    if include_registry_held:
        from natlang_neuralese.rl.held_eval import held_manifests

        for _role, path in held_manifests():
            _ingest_held_manifest_file(Path(path), base, reg_ids, seen_paths)
    return ExtendedHeldCustody(custody=base, registry_task_ids=reg_ids)


def _iter_source_episodes(
    *,
    episodes_paths: Sequence[Path],
    rollouts_paths: Sequence[Path],
    sd_teacher_works: Sequence[Path],
) -> Iterable[tuple[str, str, dict[str, Any], Path | None, str | None]]:
    """Yield ``(source_kind, source_label, episode_dict, work_dir, replay_name)`` for all verified passes."""
    for path in rollouts_paths:
        p = Path(path).resolve()
        if not p.is_file():
            raise FileNotFoundError(f"Rollouts file does not exist: {p}")
        label = f"rollouts:{p.parent.name}/{p.name}"
        for line_no, row in bpls._iter_jsonl_or_zst(p):
            if not isinstance(row, dict) or not bpls.is_verified_success(row):
                continue
            row.setdefault("key", f"{label}:line{line_no}")
            yield ("rollout_captured", label, row, None, None)

    for path in episodes_paths:
        p = Path(path).resolve()
        if not p.is_file():
            raise FileNotFoundError(f"Episodes file does not exist: {p}")
        label = f"episodes:{p.parent.name}/{p.name}"
        for line_no, row in bpls._iter_jsonl_or_zst(p):
            if not isinstance(row, dict) or not bpls.is_verified_success(row):
                continue
            row.setdefault("key", f"{label}:line{line_no}")
            yield ("episodes_jsonl", label, row, None, None)

    for work in sd_teacher_works:
        w = Path(work).resolve()
        if not (w / "replay.jsonl").is_file():
            raise FileNotFoundError(f"sft_sources teacher WORK missing replay.jsonl: {w}")
        label = f"sd_teacher:{w.name}"
        funnel: dict[str, collections.Counter] = collections.defaultdict(collections.Counter)
        for ep, rec in sft_sources.verified_episodes(w, funnel, sources={"teacher"}, drifted=True):
            yield ("sd_teacher_work", label, ep, w, rec.get("name"))


def _lower_captured_rollout_candidate(
    cand: CandidateEpisode,
    *,
    tokenizer: Any,
    max_seq_len: int,
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    """Lower a captured student rollout (``turns[*].sampling``) via ``lower_rollout_turns`` + ``exp0_sft``."""
    assert cand.episode is not None
    lstats: collections.Counter = collections.Counter()
    rows = lower_rollout_turns.episode_turns(cand.episode, lstats)
    if not rows:
        return [], {"chains": 0, "skipped_no_rows": 1}

    round_key = f"rl-targeted-{cand.bucket}:{cand.episode_key}"
    chains = exp0_sft.chains_of(
        [{"task_id": cand.task_id, "round": round_key, "rows": rows}],
        max_len=int(max_seq_len),
    )
    if tokenizer is not None:
        exp0_sft.context_masks(chains, tokenizer, second_close=True)

    kept: list[dict[str, Any]] = []
    forward_tokens = 0
    for chain in chains:
        for _, _, seg_row in chain["segs"]:
            seg_row.pop("prompt", None)
        if float(exp0_sft.chain_mass(chain)) <= 0.0:
            continue
        chain["operator"] = cand.bucket
        chain["weakness_bucket"] = cand.bucket
        chain["family"] = cand.family
        chain["source_groups"] = list(cand.source_groups)
        chain["curator_source"] = cand.source_label
        chain["sampled"] = True
        chain["episode_reward"] = float(cand.reward)
        kept.append(chain)
        forward_tokens += int(len(chain["ids"])) + int(exp0_sft.source_tokens(chain))
    return kept, {"chains": len(kept), "forward_tokens": forward_tokens}


def _lower_teacher_candidate(
    cand: CandidateEpisode,
    *,
    renderer: Any,
    decision_objective: bool,
    max_seq_len: int,
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    """Lower a verified teacher / Inkling episode via ``ingest_tinker_trajectories.render_episode_chains``."""
    turns: list[dict[str, Any]]
    if cand.source_kind == "sd_teacher_work" and cand.work_dir is not None and cand.replay_name:
        turns = sft_sources.replayed_turns(cand.work_dir, cand.replay_name)
    else:
        assert cand.episode is not None
        turns = list(cand.episode.get("turns") or ())

    norm_ep = {
        "key": cand.episode_key,
        "task_id": cand.task_id,
        "family": cand.family,
        "reward": float(cand.reward),
        "teacher": cand.teacher_model or cand.source_label,
        "archive": cand.source_label,
        "source_groups": list(cand.source_groups),
        "neuralese_exchanges": int(cand.analysis.get("ne_exchanges") or 0),
        "turns": turns,
    }
    chains, stats = itt.render_episode_chains(
        renderer,
        norm_ep,
        tier="pass",
        episode_weight=1.0,
        decision_objective=decision_objective,
        allow_foreign_control_tokens=False,
        max_seq_len=max_seq_len,
    )
    for chain in chains:
        chain["operator"] = cand.bucket
        chain["weakness_bucket"] = cand.bucket
        chain["family"] = cand.family
        chain["source_groups"] = list(cand.source_groups)
        chain["curator_source"] = cand.source_label
        chain["sampled"] = False
    return chains, stats


def verify_zero_held_overlap(chains: Sequence[Mapping[str, Any]], custody: ExtendedHeldCustody) -> None:
    """Fail-closed post-lowering check verifying zero held overlap in output chains."""
    for idx, chain in enumerate(chains):
        task_id = str(chain.get("task") or "")
        groups = {str(g) for g in (chain.get("source_groups") or ()) if isinstance(g, str) and g}
        reason = custody.match_reason(task_id, groups, None)
        if reason is not None:
            raise RuntimeError(
                f"Fail-closed held custody violation in chain[{idx}] task={task_id!r} reason={reason!r}"
            )
        for _, _, seg_row in chain.get("segs") or ():
            if not isinstance(seg_row, Mapping):
                continue
            for field_name in ("case", "task_id"):
                val = str(seg_row.get(field_name) or "")
                if val and custody.match_reason(val, groups, None) is not None:
                    raise RuntimeError(
                        f"Fail-closed held custody violation in chain[{idx}].segs {field_name}={val!r}"
                    )


def _compute_gaps(
    candidates_by_bucket: Mapping[str, Sequence[CandidateEpisode]],
    selection_stats: Mapping[str, Any],
    *,
    gap_threshold: int = DEFAULT_GAP_THRESHOLD,
) -> list[dict[str, Any]]:
    """Report buckets and key weakness probes with fewer than ``gap_threshold`` unique verified tasks."""
    gaps: list[dict[str, Any]] = []
    # Deduplicated unique tasks per bucket before cross-bucket cap.
    unique_by_bucket: dict[str, dict[str, CandidateEpisode]] = {}
    for bucket in ALL_BUCKETS:
        seen: dict[str, CandidateEpisode] = {}
        for cand in candidates_by_bucket.get(bucket) or ():
            seen.setdefault(cand.task_id, cand)
        unique_by_bucket[bucket] = seen
        if bucket == BUCKET_D:
            # Report cognitive contrast gaps when cognitive contrast inputs are present or requested.
            d_stats = selection_stats.get(BUCKET_D) or {}
            incomplete = d_stats.get("incomplete_contrasts") or []
            if incomplete:
                gaps.append(
                    {
                        "scope": "cognitive_incomplete_contrasts",
                        "name": BUCKET_D,
                        "incomplete_count": len(incomplete),
                        "contrasts": incomplete[:20],
                    }
                )
            if d_stats.get("enabled") and (d_stats.get("raw_matches", 0) > 0 or incomplete):
                by_cap = d_stats.get("selected_by_capability") or {}
                for cap in COGNITIVE_CAPABILITIES:
                    if int(by_cap.get(cap, 0)) < max(1, gap_threshold // 4):
                        gaps.append(
                            {
                                "scope": "cognitive_capability",
                                "name": f"{BUCKET_D}:{cap}",
                                "bucket": BUCKET_D,
                                "complete_pairs": int(by_cap.get(cap, 0)),
                                "threshold": max(1, gap_threshold // 4),
                            }
                        )
            continue
        if len(seen) < gap_threshold:
            gaps.append(
                {
                    "scope": "bucket",
                    "name": bucket,
                    "unique_verified_tasks": len(seen),
                    "threshold": gap_threshold,
                }
            )

    for probe_name, bucket, rule in TRACKED_GAP_PROBES:
        seen = unique_by_bucket[bucket]
        if rule.startswith("status:"):
            want = rule.split(":", 1)[1]
            count = sum(1 for c in seen.values() if c.analysis.get("bucket_a_status") == want)
        elif rule.startswith("substr:"):
            needles = rule.split(":", 1)[1].split("|")
            count = sum(
                1
                for c in seen.values()
                if any(n in (c.family + " " + c.task_id).lower() for n in needles)
            )
        elif rule == "native_blind_parent":
            count = sum(1 for c in seen.values() if c.analysis.get("is_native_blind_parent"))
        else:
            count = 0
        if count < gap_threshold:
            gaps.append(
                {
                    "scope": "sub_family_probe",
                    "name": probe_name,
                    "bucket": bucket,
                    "unique_verified_tasks": count,
                    "threshold": gap_threshold,
                }
            )
    return gaps


def build_targeted_weakness_replay(
    *,
    held_dirs: Sequence[Path],
    episodes_paths: Sequence[Path] = (),
    rollouts_paths: Sequence[Path] = (),
    sd_teacher_works: Sequence[Path] = (),
    base_dir: Path | None = None,
    out_dir: Path | None = None,
    max_per_bucket: int = 120,
    max_per_family: int = 25,
    max_codebase_turns: int = 8,
    max_child_turns: int = 4,
    max_seq_len: int = 16384,
    decision_objective: bool = True,
    seed: int = 20261208,
    include_registry_held: bool = True,
    gap_threshold: int = DEFAULT_GAP_THRESHOLD,
    enable_cognitive_contrasts: bool = True,
    cognitive_contrast_replay_share: float = DEFAULT_COGNITIVE_CONTRAST_REPLAY_SHARE,
    dry_run: bool = False,
    renderer: Any = None,
) -> dict[str, Any]:
    """Audit, filter, balance, lower, and verify a targeted weakness replay corpus."""
    custody = load_extended_custody(held_dirs, include_registry_held=include_registry_held)
    if not episodes_paths and not rollouts_paths and not sd_teacher_works:
        raise ValueError("At least one input (--episodes, --rollouts, or --sd-teacher-work) is required")

    audit_funnel: dict[str, collections.Counter] = collections.defaultdict(collections.Counter)
    held_dropped_by_reason: collections.Counter = collections.Counter()
    candidates_by_bucket: dict[str, list[CandidateEpisode]] = {b: [] for b in ALL_BUCKETS}

    for source_kind, source_label, ep, work_dir, replay_name in _iter_source_episodes(
        episodes_paths=episodes_paths,
        rollouts_paths=rollouts_paths,
        sd_teacher_works=sd_teacher_works,
    ):
        src_counts = audit_funnel[source_label]
        src_counts["verified_pass"] += 1

        task_id = str(ep.get("task_id") or "")
        if not task_id:
            src_counts["skipped_missing_task_id"] += 1
            continue
        groups = extract_episode_groups(ep)
        task_row = ep.get("task") if isinstance(ep.get("task"), dict) else None
        held_reason = custody.match_reason(task_id, groups, task_row)
        if held_reason is not None:
            src_counts["held_dropped"] += 1
            held_dropped_by_reason[held_reason] += 1
            continue
        src_counts["eligible"] += 1

        analysis = analyze_episode(
            ep,
            max_codebase_turns=max_codebase_turns,
            max_child_turns=max_child_turns,
        )
        if not analysis["buckets"]:
            continue

        reward = bpls.extract_reward(ep)
        teacher_obj = ep.get("teacher")
        if isinstance(teacher_obj, Mapping):
            teacher_model = str(teacher_obj.get("model_id") or teacher_obj.get("model") or "")
        else:
            teacher_model = str(teacher_obj or "")
        ep_key = str(ep.get("key") or f"{source_label}:{task_id}:{ep.get('sample', 0)}")

        # Keep full episode dict only for selected candidates (avoid holding unnecessary copies for sd-teacher replayed).
        store_ep = ep if not (source_kind == "sd_teacher_work" and replay_name) else None
        for bucket in analysis["buckets"]:
            src_counts[f"match:{bucket}"] += 1
            candidates_by_bucket[bucket].append(
                CandidateEpisode(
                    bucket=bucket,
                    task_id=task_id,
                    family=analysis["family"],
                    source_kind=source_kind,
                    source_label=source_label,
                    episode_key=ep_key,
                    reward=reward,
                    n_turns=int(analysis["n_turns"]),
                    source_groups=sorted(groups),
                    analysis=analysis,
                    episode=store_ep,
                    work_dir=work_dir,
                    replay_name=replay_name,
                    teacher_model=teacher_model,
                )
            )

    selected, selection_stats = select_balanced_candidates(
        candidates_by_bucket,
        max_per_bucket=max_per_bucket,
        max_per_family=max_per_family,
        seed=seed,
        enable_cognitive_contrasts=enable_cognitive_contrasts,
        cognitive_contrast_replay_share=cognitive_contrast_replay_share,
    )
    gaps = _compute_gaps(candidates_by_bucket, selection_stats, gap_threshold=gap_threshold)

    all_chains: list[dict[str, Any]] = []
    bucket_chain_stats: dict[str, dict[str, Any]] = {}
    lowering_errors: collections.Counter = collections.Counter()

    if not dry_run:
        if renderer is None:
            if base_dir is None:
                import grpo

                base_dir = Path(grpo.BASE)
            renderer = itt.FlexibleTemplateRenderer(Path(base_dir))
        tokenizer = getattr(renderer, "tokenizer", None)

        for bucket in ALL_BUCKETS:
            b_chains: list[dict[str, Any]] = []
            b_tasks: set[str] = set()
            b_sources: collections.Counter = collections.Counter()
            b_statuses: collections.Counter = collections.Counter()
            b_active_tokens = 0
            b_masked_tokens = 0
            b_forward_tokens = 0
            b_decision_chains = 0

            for cand in selected[bucket]:
                if cand.source_kind == "rollout_captured":
                    chains, _ = _lower_captured_rollout_candidate(
                        cand, tokenizer=tokenizer, max_seq_len=max_seq_len
                    )
                else:
                    chains, _ = _lower_teacher_candidate(
                        cand,
                        renderer=renderer,
                        decision_objective=decision_objective,
                        max_seq_len=max_seq_len,
                    )
                if not chains:
                    lowering_errors[f"{bucket}:empty_after_lower"] += 1
                    continue
                b_chains.extend(chains)
                b_tasks.add(cand.task_id)
                b_sources[cand.source_label] += 1
                if cand.analysis.get("bucket_a_status"):
                    b_statuses[cand.analysis["bucket_a_status"]] += 1
                for chain in chains:
                    for _, n_len, seg_row in chain["segs"]:
                        if isinstance(seg_row, Mapping) and "weight" in seg_row:
                            w = np.asarray(seg_row["weight"], np.float32)
                            act = (int(n_len) if float(w) > 0.0 else 0) if w.ndim == 0 else int((w > 0.0).sum())
                            b_active_tokens += act
                            b_masked_tokens += max(0, int(n_len) - act)
                        else:
                            b_active_tokens += int(n_len)
                    b_forward_tokens += int(len(chain["ids"])) + int(exp0_sft.source_tokens(chain))
                    if chain.get("decision") is not None:
                        b_decision_chains += 1

            all_chains.extend(b_chains)
            bucket_chain_stats[bucket] = {
                "lowered_tasks": len(b_tasks),
                "chains": len(b_chains),
                "decision_chains": b_decision_chains,
                "active_tokens": b_active_tokens,
                "masked_zero_tokens": b_masked_tokens,
                "forward_tokens": b_forward_tokens,
                "by_source": dict(sorted(b_sources.items())),
                **({"by_status": dict(sorted(b_statuses.items()))} if b_statuses else {}),
            }

        # Defense-in-depth fail-closed held overlap check on lowered chains.
        verify_zero_held_overlap(all_chains, custody)

    manifest: dict[str, Any] = {
        "schema": SCHEMA_MANIFEST,
        "created_at": utc_now_iso(),
        "dry_run": bool(dry_run),
        "config": {
            "max_per_bucket": int(max_per_bucket),
            "max_per_family": int(max_per_family),
            "max_codebase_turns": int(max_codebase_turns),
            "max_child_turns": int(max_child_turns),
            "max_seq_len": int(max_seq_len),
            "decision_objective": bool(decision_objective),
            "seed": int(seed),
            "gap_threshold": int(gap_threshold),
            "include_registry_held": bool(include_registry_held),
            "enable_cognitive_contrasts": bool(enable_cognitive_contrasts),
            "cognitive_contrast_replay_share": float(cognitive_contrast_replay_share),
            "teacher_think_policy": "context (weight=0.0, never trained as target)",
        },
        "held_custody": {
            "directories": custody.custody.directories,
            "held_task_ids_count": len(custody.custody.task_ids),
            "held_source_groups_count": len(custody.custody.source_groups),
            "registry_held_task_ids_count": len(custody.registry_task_ids),
            "dropped_by_reason": dict(sorted(held_dropped_by_reason.items())),
            "post_lower_held_overlap": 0,
        },
        "inputs": {
            "episodes": [str(Path(p).resolve()) for p in episodes_paths],
            "rollouts": [str(Path(p).resolve()) for p in rollouts_paths],
            "sd_teacher_works": [str(Path(p).resolve()) for p in sd_teacher_works],
            "base_dir": str(Path(base_dir).resolve()) if base_dir is not None else None,
        },
        "audit_by_source": {k: dict(sorted(v.items())) for k, v in sorted(audit_funnel.items())},
        "buckets": {
            bucket: {
                **selection_stats[bucket],
                **({"lowered": bucket_chain_stats[bucket]} if bucket in bucket_chain_stats else {}),
            }
            for bucket in ALL_BUCKETS
        },
        "totals": {
            "selected_tasks": sum(len(selected[b]) for b in ALL_BUCKETS),
            "chains": len(all_chains),
            "lowering_errors": dict(sorted(lowering_errors.items())),
        },
        "gaps": gaps,
    }

    if not dry_run and out_dir is not None:
        out = Path(out_dir)
        out.mkdir(parents=True, exist_ok=True)
        chains_tmp = out / "chains.pkl.partial"
        with chains_tmp.open("wb") as handle:
            pickle.dump(
                {
                    "chains": all_chains,
                    "schema": SCHEMA_CHAINS,
                    "source": "targeted-weakness-replay",
                },
                handle,
                protocol=4,
            )
        chains_path = out / "chains.pkl"
        os.replace(chains_tmp, chains_path)
        manifest["outputs"] = {
            "chains_pkl": str(chains_path.resolve()),
            "chains_sha256": sha256_file_hex(chains_path),
            "chains_bytes": chains_path.stat().st_size,
            "manifest_json": str((out / "manifest.json").resolve()),
        }
        write_json_durable(out / "manifest.json", manifest)

    return manifest


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument(
        "--held-dir",
        type=Path,
        action="append",
        required=True,
        help="Held-out custody directory containing exclusion-ids.json and cases.jsonl (repeatable; fail-closed).",
    )
    p.add_argument(
        "--episodes",
        type=Path,
        action="append",
        default=[],
        help="Verified episodes .jsonl or .jsonl.zst file (repeatable).",
    )
    p.add_argument(
        "--rollouts",
        type=Path,
        action="append",
        default=[],
        help="Verified student rollouts.jsonl file with captured sampling tokens (repeatable).",
    )
    p.add_argument(
        "--sd-teacher-work",
        type=Path,
        action="append",
        default=[],
        help="sft_sources teacher WORK directory containing replay.jsonl (repeatable).",
    )
    p.add_argument(
        "--use-default-sd-teacher-sources",
        action="store_true",
        help="Include grpo.default_sd_teacher_sources() resolved from the data registry.",
    )
    p.add_argument(
        "--base",
        type=Path,
        default=None,
        help="HF base model/tokenizer directory for LFM3 chat-template rendering (defaults to grpo.BASE).",
    )
    p.add_argument(
        "--out",
        type=Path,
        default=None,
        help="Output directory for chains.pkl and manifest.json.",
    )
    p.add_argument("--max-per-bucket", type=int, default=120, help="Max unique tasks per weakness bucket.")
    p.add_argument("--max-per-family", type=int, default=25, help="Max unique tasks per family within a bucket.")
    p.add_argument("--max-codebase-turns", type=int, default=8, help="Max model turns for Bucket B episodes.")
    p.add_argument("--max-child-turns", type=int, default=4, help="Max turns per child invocation for Bucket C.")
    p.add_argument("--max-seq-len", type=int, default=16384, help="Max sequence length when chaining turns.")
    p.add_argument("--no-decision-objective", action="store_true", help="Disable decision readout lowering.")
    p.add_argument("--no-registry-held", action="store_true", help="Skip registry training_exclusion_ids lookup.")
    p.add_argument("--no-cognitive-contrasts", action="store_true", help="Opt out of Bucket D cognitive contrast pairs.")
    p.add_argument(
        "--cognitive-contrast-replay-share",
        type=float,
        default=DEFAULT_COGNITIVE_CONTRAST_REPLAY_SHARE,
        help="Target share of replay units reserved for paired cognitive contrasts (default 0.25 = 2/8; 0.0 opts out).",
    )
    p.add_argument("--gap-threshold", type=int, default=DEFAULT_GAP_THRESHOLD, help="Gap alert threshold.")
    p.add_argument("--seed", type=int, default=20261208, help="Deterministic tie-breaking seed.")
    p.add_argument("--dry-run", action="store_true", help="Audit and report manifest without writing chains.pkl.")
    return p


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    sd_works = list(args.sd_teacher_work or ())
    if args.use_default_sd_teacher_sources:
        import grpo

        for raw in grpo.default_sd_teacher_sources():
            p = Path(raw)
            if p not in sd_works:
                sd_works.append(p)
    if not args.dry_run and args.out is None:
        raise SystemExit("--out is required unless --dry-run is set")

    manifest = build_targeted_weakness_replay(
        held_dirs=args.held_dir,
        episodes_paths=args.episodes,
        rollouts_paths=args.rollouts,
        sd_teacher_works=sd_works,
        base_dir=args.base,
        out_dir=args.out,
        max_per_bucket=args.max_per_bucket,
        max_per_family=args.max_per_family,
        max_codebase_turns=args.max_codebase_turns,
        max_child_turns=args.max_child_turns,
        max_seq_len=args.max_seq_len,
        decision_objective=not args.no_decision_objective,
        seed=args.seed,
        include_registry_held=not args.no_registry_held,
        gap_threshold=args.gap_threshold,
        enable_cognitive_contrasts=not args.no_cognitive_contrasts,
        cognitive_contrast_replay_share=args.cognitive_contrast_replay_share,
        dry_run=args.dry_run,
    )
    print(json.dumps(manifest, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
