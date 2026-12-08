#!/usr/bin/env python3
"""Fail-closed builder for linked cross-episode Global Knowledge Base splits.

Builds ``sources.jsonl``, ``consumers.jsonl``, ``held.jsonl``, and ``manifest.json``
compatible with ``hindsight_kb.recipe.position_memory`` (``load_trajectories``,
``check_splits``, ``cross_group_donors``, ``calibrate_kb_threshold``).

Design guarantees:
  1. Hard held-out custody filter (fail closed): requires explicit ``--held-dir``
     custody directories (each with ``exclusion-ids.json`` and ``cases.jsonl``,
     plus optional ``manifest.json`` / ``reservations.json``). Drops every episode
     matching a held task ID, held split/source group (via
     ``natlang_neuralese.rl.held_eval.held_source_groups``), or held reservation.
  2. Live-serving chat fidelity: reconstructs the root invocation's final chat
     transcript (``turn["messages"] + [turn["target"]]``), preserves ``tools``,
     maps ``reasoning_content`` -> ``thinking``, masks host setup preambles
     (``idx <= 2`` and non-assistant roles) with ``train: false``, and requires
     ``>= 1`` supervised assistant turn with ``>= 64`` non-think chars or a valid
     tool call.
  3. Single shared global scope (default ``natlang_global``) with tiered natural
     cross-episode clusters (Tier 1: repo/codebase/design-brief, Tier 2: invented
     programs, Tier 3: recurring workflow families with zero fixture overlap),
     balanced per-cluster caps, and strict disjoint unit lineages so
     ``check_splits`` passes and ``cross_group_donors`` covers 100% of sources.
"""
from __future__ import annotations

import argparse
import collections
import hashlib
import importlib
import io
import json
import os
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

REPO = Path(__file__).resolve().parents[1]
NEURALESE_SRC = REPO / "training" / "neuralese"
if str(NEURALESE_SRC) not in sys.path:
    sys.path.insert(0, str(NEURALESE_SRC))

from natlang_neuralese.common.hashing import (  # noqa: E402
    canonical_json_sha256_hex,
    sha256_file_hex,
)
from natlang_neuralese.common.jsonio import (  # noqa: E402
    json_line,
    utc_now_iso,
    write_json_durable,
)
from natlang_neuralese.rl.held_eval import (  # noqa: E402
    held_source_groups,
    reserved,
)

MANIFEST_SCHEMA = "natlang.posmem-linked-splits/1"
VALID_ROLES = frozenset({"system", "user", "assistant", "tool"})
HOST_PREAMBLE_MARKERS = (
    "// Provided by the host:",
    "// This call's arguments",
    "// Functions you can call:",
    "read_inputs()",
)
THINK_SPAN_RE = re.compile(r"<think>.*?</think>", re.DOTALL)
DESIGN_BRIEF_PATH_RE = re.compile(r"(?:^|[/:])design_briefs/([^/:]+)")
DESIGN_BRIEF_COLON_RE = re.compile(r"^design-briefs?:(.+)$")
DESIGN_BRIEF_APP_RE = re.compile(r"^(design-brief-app-\d+)$")
MAX_LINEAGE_ID_LEN = 256
ALL_TIERS = ("tier1", "tier2", "tier3")


def _deterministic_hash(*parts: str, seed: str) -> str:
    payload = "\x00".join((seed, *parts)).encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def _bound_lineage_token(token: str) -> str:
    """Keep lineage tokens valid for hindsight-kb provenance (<=512 chars, no NUL)."""
    cleaned = token.replace("\x00", "_")
    if len(cleaned) <= MAX_LINEAGE_ID_LEN:
        return cleaned
    digest = hashlib.sha256(cleaned.encode("utf-8")).hexdigest()[:16]
    return f"{cleaned[: MAX_LINEAGE_ID_LEN - 17]}:{digest}"


def _iter_jsonl_or_zst(path: Path):
    if str(path).endswith(".zst"):
        import zstandard

        with open(path, "rb") as raw:
            with zstandard.ZstdDecompressor().stream_reader(raw) as reader:
                for line_no, line in enumerate(io.TextIOWrapper(reader, encoding="utf-8"), 1):
                    if line.strip():
                        yield line_no, json.loads(line)
    else:
        with open(path, encoding="utf-8") as handle:
            for line_no, line in enumerate(handle, 1):
                if line.strip():
                    yield line_no, json.loads(line)


# ---- Held-out custody (fail closed) ----------------------------------------------------------------------------------


@dataclass
class HeldCustody:
    task_ids: set[str] = field(default_factory=set)
    source_groups: set[str] = field(default_factory=set)
    reservations: list[dict[str, Any]] = field(default_factory=list)
    directories: list[dict[str, Any]] = field(default_factory=list)

    def match_reason(
        self,
        task_id: str,
        episode_groups: set[str],
        task_row: dict[str, Any] | None,
    ) -> str | None:
        if task_id in self.task_ids:
            return "task_id"
        if episode_groups & self.source_groups:
            return "source_group"
        if self.reservations:
            check_row: dict[str, Any] = dict(task_row) if isinstance(task_row, dict) else {}
            check_row.setdefault("id", task_id)
            merged_groups = sorted(set(check_row.get("source_groups") or ()) | episode_groups)
            check_row["source_groups"] = merged_groups
            for spec in self.reservations:
                if reserved(spec, check_row):
                    return "reservation"
        return None


def load_held_custody(held_dirs: list[Path]) -> HeldCustody:
    """Load held-out exclusion IDs, cases, manifests and reservations. Fails closed."""
    if not held_dirs:
        raise ValueError(
            "At least one --held-dir custody directory is required (refusing unguarded build)"
        )
    custody = HeldCustody()
    for raw_dir in held_dirs:
        held_dir = Path(raw_dir).resolve()
        if not held_dir.is_dir():
            raise FileNotFoundError(f"Held custody directory does not exist: {held_dir}")
        exclusion_path = held_dir / "exclusion-ids.json"
        cases_path = held_dir / "cases.jsonl"
        manifest_path = held_dir / "manifest.json"
        reservations_path = held_dir / "reservations.json"
        if not exclusion_path.is_file():
            raise FileNotFoundError(f"Missing required held exclusion file: {exclusion_path}")
        if not cases_path.is_file():
            raise FileNotFoundError(f"Missing required held cases file: {cases_path}")

        dir_info: dict[str, Any] = {
            "path": str(held_dir),
            "files": {},
        }

        excl_raw = json.loads(exclusion_path.read_text(encoding="utf-8"))
        if not isinstance(excl_raw, list) or any(not isinstance(x, str) or not x for x in excl_raw):
            raise ValueError(f"Invalid exclusion-ids.json (expected list of strings): {exclusion_path}")
        custody.task_ids.update(excl_raw)
        dir_info["files"]["exclusion-ids.json"] = {
            "sha256": sha256_file_hex(exclusion_path),
            "count": len(excl_raw),
        }

        case_rows = 0
        for _, row in _iter_jsonl_or_zst(cases_path):
            if not isinstance(row, dict):
                raise ValueError(f"Invalid row in held cases.jsonl: {cases_path}")
            case_rows += 1
            cid = row.get("id")
            if isinstance(cid, str) and cid:
                custody.task_ids.add(cid)
            for grp in row.get("source_groups") or ():
                if isinstance(grp, str) and grp:
                    custody.source_groups.add(grp)
            split_g = (row.get("curriculum") or {}).get("split_group")
            if isinstance(split_g, str) and split_g:
                custody.source_groups.add(split_g)
        dir_info["files"]["cases.jsonl"] = {
            "sha256": sha256_file_hex(cases_path),
            "rows": case_rows,
        }

        if manifest_path.is_file():
            manifest_data = json.loads(manifest_path.read_text(encoding="utf-8"))
            if not isinstance(manifest_data, dict):
                raise ValueError(f"Invalid held manifest.json: {manifest_path}")
            custody.source_groups.update(held_source_groups(manifest_path))
            for item in manifest_data.get("tasks") or ():
                if isinstance(item, dict) and isinstance(item.get("id"), str) and item["id"]:
                    custody.task_ids.add(item["id"])
            for grp in manifest_data.get("excluded_split_groups") or ():
                if isinstance(grp, str) and grp:
                    custody.source_groups.add(grp)
            dir_info["files"]["manifest.json"] = {
                "sha256": sha256_file_hex(manifest_path),
                "schema": manifest_data.get("schema"),
            }

        if reservations_path.is_file():
            res_data = json.loads(reservations_path.read_text(encoding="utf-8"))
            if not isinstance(res_data, dict):
                raise ValueError(f"Invalid held reservations.json: {reservations_path}")
            custody.reservations.append(res_data)
            for grp in res_data.get("groups") or ():
                if isinstance(grp, str) and grp:
                    custody.source_groups.add(grp)
            dir_info["files"]["reservations.json"] = {
                "sha256": sha256_file_hex(reservations_path),
                "groups": len(res_data.get("groups") or ()),
                "patterns": len(res_data.get("patterns") or ()),
                "share_rules": len(res_data.get("share_rules") or ()),
            }

        custody.directories.append(dir_info)
    return custody


# ---- Episode verification & chat conversion --------------------------------------------------------------------------


def extract_reward(row: dict[str, Any]) -> float:
    reward = row.get("reward")
    if isinstance(reward, dict):
        val = reward.get("quality")
        if val is None:
            val = reward.get("total", 0.0)
        return float(val or 0.0)
    if isinstance(reward, (int, float)) and not isinstance(reward, bool):
        return float(reward)
    return 0.0


def is_verified_success(row: dict[str, Any]) -> bool:
    """Fail-closed check that an episode is a verified passing trajectory."""
    outcome = row.get("outcome")
    if outcome is not None:
        if outcome == "memetic_scored":
            return bool(row.get("memetic_success"))
        return outcome == "task_success" and extract_reward(row) >= 1.0
    tier = row.get("tier")
    if tier is not None:
        return tier == "pass" and extract_reward(row) >= 1.0
    if row.get("passed") is True or row.get("status") == "pass":
        return extract_reward(row) >= 1.0
    return False


def _strip_think_spans(text: str) -> str:
    stripped = THINK_SPAN_RE.sub("", text)
    if "<think>" in stripped:
        stripped = stripped.split("<think>", 1)[0]
    return stripped.strip()


def _is_host_preamble(idx: int, content: str, tool_calls: list[dict[str, Any]]) -> bool:
    if idx <= 2:
        return True
    return False


def _normalize_tool_calls(msg: dict[str, Any]) -> list[dict[str, Any]] | None:
    """Validate and normalize OpenAI/LFM3 tool_calls. Returns None on malformed calls."""
    calls = msg.get("tool_calls")
    if msg.get("function_call"):
        if calls:
            return None
        calls = [msg["function_call"]]
    if not calls:
        return []
    if not isinstance(calls, list):
        return None
    normalized: list[dict[str, Any]] = []
    for call in calls:
        if not isinstance(call, dict):
            return None
        fn = call.get("function", call)
        if not isinstance(fn, dict):
            return None
        name = fn.get("name")
        if not isinstance(name, str) or not name.strip():
            return None
        args = fn.get("arguments")
        if isinstance(args, str):
            if args.strip():
                try:
                    parsed = json.loads(args)
                except json.JSONDecodeError:
                    return None
                if not isinstance(parsed, dict):
                    return None
                args_dict = parsed
            else:
                args_dict = {}
        elif args is None:
            args_dict = {}
        elif isinstance(args, dict):
            args_dict = args
        else:
            return None
        normalized.append(
            {
                "type": "function",
                "function": {"name": name, "arguments": args_dict},
            }
        )
    return normalized


def _select_final_root_turn(turns: list[Any]) -> tuple[dict[str, Any] | None, int]:
    """Select the root invocation's final turn (longest message history, tie-break latest)."""
    valid_turns = [t for t in turns if isinstance(t, dict)]
    if not valid_turns:
        return None, 0
    root_turns = [t for t in valid_turns if t.get("invocation_role") == "root"]
    if not root_turns:
        root_turns = [t for t in valid_turns if t.get("parent_invocation") is None]
    if not root_turns:
        return None, 0
    best_idx = 0
    best_len = -1
    for i, turn in enumerate(root_turns):
        msgs = turn.get("messages")
        msg_len = len(msgs) if isinstance(msgs, list) else -1
        if msg_len >= best_len:
            best_len = msg_len
            best_idx = i
    return root_turns[best_idx], len(root_turns)


def convert_episode_to_chat(
    row: dict[str, Any],
    *,
    min_supervised_chars: int = 64,
) -> tuple[dict[str, Any] | None, str | None]:
    """Convert one verified episode into normalized chat messages + tools.

    Returns ``(converted_dict, None)`` on success or ``(None, drop_reason)``.
    """
    turns = row.get("turns")
    if not isinstance(turns, list) or not turns:
        return None, "no_turns"

    final_turn, root_turn_count = _select_final_root_turn(turns)
    if final_turn is None:
        return None, "no_root_turns"

    raw_messages = final_turn.get("messages")
    if not isinstance(raw_messages, list) or not raw_messages:
        return None, "empty_root_messages"
    target = final_turn.get("target")
    if not isinstance(target, dict):
        return None, "missing_root_target"

    tools = final_turn.get("tools") or []
    if not isinstance(tools, list) or any(not isinstance(t, dict) for t in tools):
        return None, "invalid_tools"

    combined = [*raw_messages, target]
    normalized_messages: list[dict[str, Any]] = []
    supervised_turns = 0
    qualifying_supervised_turns = 0
    empty_assistant_turns = 0

    for idx, msg in enumerate(combined):
        if not isinstance(msg, dict):
            return None, "invalid_message_object"
        role = msg.get("role")
        if role not in VALID_ROLES:
            return None, "invalid_role"
        content = msg.get("content")
        if content is None:
            content = ""
        if not isinstance(content, str):
            return None, "non_string_content"

        if role != "assistant":
            normalized_messages.append(
                {
                    "role": role,
                    "content": content,
                    "train": False,
                }
            )
            continue

        tool_calls = _normalize_tool_calls(msg)
        if tool_calls is None:
            return None, "malformed_tool_calls"

        reasoning = next(
            (
                msg[k]
                for k in ("thinking", "reasoning_content", "reasoning")
                if msg.get(k) is not None
            ),
            None,
        )
        thinking: str | None = None
        if reasoning is not None:
            if not isinstance(reasoning, str):
                return None, "non_string_reasoning"
            if reasoning.strip() and "</think>" not in content:
                thinking = reasoning

        non_think_len = len(_strip_think_spans(content))
        has_valid_tool_call = len(tool_calls) > 0
        is_empty_assistant = (non_think_len == 0) and (not has_valid_tool_call)
        if is_empty_assistant:
            empty_assistant_turns += 1

        is_preamble = _is_host_preamble(idx, content, tool_calls)
        train_flag = (not is_preamble) and (not is_empty_assistant)
        if train_flag:
            supervised_turns += 1
            if non_think_len >= min_supervised_chars or has_valid_tool_call:
                qualifying_supervised_turns += 1

        out_msg: dict[str, Any] = {
            "role": "assistant",
            "content": content,
            "train": train_flag,
        }
        if tool_calls:
            out_msg["tool_calls"] = tool_calls
        if thinking is not None:
            out_msg["thinking"] = thinking
        normalized_messages.append(out_msg)

    if qualifying_supervised_turns < 1:
        return None, "no_qualifying_supervised_turn"

    content_digest = canonical_json_sha256_hex(
        {"messages": normalized_messages, "tools": tools}
    )
    return (
        {
            "messages": normalized_messages,
            "tools": tools,
            "root_turn_count": root_turn_count,
            "total_turn_count": len(turns),
            "supervised_turns": supervised_turns,
            "qualifying_supervised_turns": qualifying_supervised_turns,
            "empty_assistant_turns": empty_assistant_turns,
            "content_digest": content_digest,
        },
        None,
    )


# ---- Cluster classification & lineage --------------------------------------------------------------------------------


def _extract_task_metadata(row: dict[str, Any]) -> tuple[str | None, str, set[str], str | None]:
    task = row.get("task") if isinstance(row.get("task"), dict) else {}
    task_id = row.get("task_id") or task.get("id") or row.get("id")
    if not isinstance(task_id, str) or not task_id.strip():
        return None, "", set(), None
    family = task.get("family") or row.get("family") or ""
    if not isinstance(family, str):
        family = ""
    groups: set[str] = set()
    for src in (task.get("source_groups"), row.get("source_groups")):
        if isinstance(src, list):
            for grp in src:
                if isinstance(grp, str) and grp.strip():
                    groups.add(grp.strip())
    split_group = None
    curr = task.get("curriculum")
    if isinstance(curr, dict) and isinstance(curr.get("split_group"), str) and curr["split_group"].strip():
        split_group = curr["split_group"].strip()
    elif isinstance(row.get("split_group"), str) and row["split_group"].strip():
        split_group = row["split_group"].strip()
    return task_id.strip(), family.strip(), groups, split_group


def _is_cluster_tag(tag: str) -> bool:
    """Return True if a source_group names a shared repo/codebase/design-brief/invented cluster."""
    if tag.startswith(
        (
            "codebase:",
            "codebase-ops:",
            "natlang-codebase:",
            "git:",
            "invented:",
            "inv:",
            "repo-trace:",
            "design-briefs:",
            "design-brief:",
            "design-brief-app-",
            "ext-unit:codebase",
            "ext-unit:natlang-codebase",
            "ext-unit:design-brief",
        )
    ):
        return True
    if "design_briefs/" in tag:
        return True
    return False


def classify_cluster(
    task_id: str,
    family: str,
    source_groups: set[str],
    split_group: str | None,
) -> tuple[str, str] | None:
    """Classify a task into ``(tier, cluster_id)`` by priority order.

    Priority:
      1. ``tier1``: same repo / codebase / design brief
      2. ``tier2``: same invented program / domain
      3. ``tier3``: same recurring program / workflow family
    """
    ordered_groups = sorted(source_groups | ({split_group} if split_group else set()))

    # Tier 1: design briefs (most specific before generic natlang-codebase)
    for grp in ordered_groups:
        m = DESIGN_BRIEF_PATH_RE.search(grp)
        if m:
            return "tier1", f"tier1:design_brief:{m.group(1)}"
        m = DESIGN_BRIEF_COLON_RE.match(grp)
        if m:
            return "tier1", f"tier1:design_brief:{m.group(1)}"
        m = DESIGN_BRIEF_APP_RE.match(grp)
        if m:
            return "tier1", f"tier1:design_brief:{m.group(1)}"

    # Tier 1: codebase-ops / natlang-codebase (unify same codebase slug across both prefixes)
    for grp in ordered_groups:
        if grp.startswith("codebase-ops:"):
            slug = grp.split(":", 1)[1]
            return "tier1", f"tier1:codebase:natlang:{slug}"
    for grp in ordered_groups:
        if grp.startswith("natlang-codebase:codebases/"):
            slug = grp.split("natlang-codebase:codebases/", 1)[1]
            return "tier1", f"tier1:codebase:natlang:{slug}"
        if grp.startswith("natlang-codebase:"):
            slug = grp.split(":", 1)[1]
            return "tier1", f"tier1:codebase:natlang:{slug}"

    # Tier 1: codebase:* and git:*
    for grp in ordered_groups:
        if grp.startswith("codebase:"):
            return "tier1", f"tier1:{grp}"
    for grp in ordered_groups:
        if grp.startswith("git:"):
            return "tier1", f"tier1:{grp}"

    # Tier 2: invented programs (inv:* / invented:*)
    for grp in ordered_groups:
        if grp.startswith("invented:"):
            return "tier2", f"tier2:inv:{grp.split(':', 1)[1]}"
        if grp.startswith("inv:"):
            return "tier2", f"tier2:{grp}"
    if task_id.startswith("inv:"):
        parts = task_id.split(":")
        if len(parts) >= 2 and parts[1]:
            return "tier2", f"tier2:inv:{parts[1]}"
    if family.startswith("inv_"):
        return "tier2", f"tier2:inv:{family[4:].replace('_', '-')}"

    # Tier 3: recurring program / workflow family
    if family:
        return "tier3", f"tier3:family:{family}"
    return None


@dataclass
class EpisodeCandidate:
    task_id: str
    episode_key: str
    corpus_path: str
    reward: float
    family: str
    source_groups: set[str]
    split_group: str | None
    tier: str
    cluster_id: str
    chat: dict[str, Any]

    def quality_rank(self) -> tuple[Any, ...]:
        """Higher is better when deduplicating multiple episodes for the same task."""
        return (
            round(self.reward, 6),
            1 if self.chat["empty_assistant_turns"] == 0 else 0,
            -self.chat["root_turn_count"],
            -len(self.chat["messages"]),
            -self.chat["total_turn_count"],
            # Reverse lexicographical tie-break by hashing deterministically? No: compare key below.
        )


def _is_better_candidate(new: EpisodeCandidate, current: EpisodeCandidate) -> bool:
    if new.quality_rank() != current.quality_rank():
        return new.quality_rank() > current.quality_rank()
    return new.episode_key < current.episode_key


def partition_counts(
    n_units: int,
    *,
    max_sources: int,
    max_consumers: int,
    max_held: int,
) -> tuple[int, int, int]:
    """Partition ``n_units >= 3`` into ``(sources, consumers, held)`` ~55%/27%/18% within caps."""
    if n_units < 3:
        raise ValueError(f"Need at least 3 units to partition, got {n_units}")
    if max_sources < 1 or max_consumers < 1 or max_held < 1:
        raise ValueError("Per-cluster split caps must all be >= 1")
    total = min(n_units, max_sources + max_consumers + max_held)
    n_src = min(max_sources, max(1, min(total - 2, round(total * 0.55))))
    rem = total - n_src
    n_cons = min(max_consumers, max(1, min(rem - 1, round(rem * 0.60))))
    n_held = rem - n_cons
    if n_held > max_held:
        overflow = n_held - max_held
        n_held = max_held
        add_cons = min(overflow, max_consumers - n_cons)
        n_cons += add_cons
        overflow -= add_cons
        add_src = min(overflow, max_sources - n_src)
        n_src += add_src
    elif n_held < 1:
        need = 1 - n_held
        take_cons = min(need, n_cons - 1)
        n_cons -= take_cons
        n_held += take_cons
        need -= take_cons
        if need > 0:
            take_src = min(need, n_src - 1)
            n_src -= take_src
            n_held += take_src
    if not (
        1 <= n_src <= max_sources
        and 1 <= n_cons <= max_consumers
        and 1 <= n_held <= max_held
        and n_src + n_cons + n_held <= n_units
    ):
        raise ValueError(
            f"Invalid partition {(n_src, n_cons, n_held)} for n={n_units}, "
            f"caps={(max_sources, max_consumers, max_held)}"
        )
    return n_src, n_cons, n_held


def _deduplicate_tier3_fixture_units(
    tier3_items: list[EpisodeCandidate],
    *,
    seed: str,
) -> tuple[dict[str, list[tuple[str, EpisodeCandidate]]], dict[str, int]]:
    """Group Tier 3 episodes into globally fixture-disjoint split units.

    Two Tier 3 episodes sharing ANY non-cluster source_group or split_group share an
    underlying fixture. Grouping them into one connected component and selecting ONE
    representative guarantees zero fixture overlap both within a cluster and across
    different Tier 3 clusters.
    """
    if not tier3_items:
        return {}, {"within_cluster_collapsed": 0, "cross_cluster_collapsed": 0}

    # Build Union-Find across all Tier 3 items sharing any non-cluster fixture tag.
    parent = list(range(len(tier3_items)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    tag_owner: dict[str, int] = {}
    item_tags: list[set[str]] = []
    for idx, item in enumerate(tier3_items):
        tags = {g for g in item.source_groups if not _is_cluster_tag(g)}
        if item.split_group and not _is_cluster_tag(item.split_group):
            tags.add(item.split_group)
        if not tags:
            tags.add(item.task_id)
        item_tags.append(tags)
        for tag in sorted(tags):
            if tag in tag_owner:
                union(idx, tag_owner[tag])
            else:
                tag_owner[tag] = idx

    components: dict[int, list[int]] = collections.defaultdict(list)
    for idx in range(len(tier3_items)):
        components[find(idx)].append(idx)

    # First count unique fixture components per cluster to preserve smaller clusters on cross-cluster ties.
    cluster_comp_counts: dict[str, int] = collections.Counter()
    for comp_indices in components.values():
        for cid in {tier3_items[i].cluster_id for i in comp_indices}:
            cluster_comp_counts[cid] += 1

    within_collapsed = 0
    cross_collapsed = 0
    by_cluster: dict[str, list[tuple[str, EpisodeCandidate]]] = collections.defaultdict(list)

    for comp_indices in components.values():
        comp_clusters = {tier3_items[i].cluster_id for i in comp_indices}
        if len(comp_indices) > 1:
            if len(comp_clusters) == 1:
                within_collapsed += len(comp_indices) - 1
            else:
                cross_collapsed += len(comp_indices) - 1

        # Pick ONE best representative across the entire fixture component.
        # Prefer clusters with higher quality episode; on equal quality, prefer smaller
        # cluster (>=3) so small recurring families aren't starved, then deterministic hash.
        best_idx = max(
            comp_indices,
            key=lambda i: (
                tier3_items[i].quality_rank(),
                -cluster_comp_counts[tier3_items[i].cluster_id],
                _deterministic_hash(
                    "tier3-fixture-pick",
                    tier3_items[i].cluster_id,
                    tier3_items[i].task_id,
                    seed=seed,
                ),
            ),
        )
        chosen = tier3_items[best_idx]
        unit_id = chosen.split_group if (chosen.split_group and not _is_cluster_tag(chosen.split_group)) else sorted(item_tags[best_idx])[0]
        by_cluster[chosen.cluster_id].append((unit_id, chosen))

    return by_cluster, {
        "within_cluster_collapsed": within_collapsed,
        "cross_cluster_collapsed": cross_collapsed,
    }


def _per_task_non_cluster_groups(
    candidate: EpisodeCandidate,
    *,
    shared_tags: set[str],
) -> list[str]:
    """Return per-task non-cluster source_groups safe to include in ``task_ids``."""
    result: set[str] = set()
    for grp in candidate.source_groups:
        if grp == candidate.task_id or grp == candidate.cluster_id:
            continue
        if _is_cluster_tag(grp) or grp in shared_tags:
            continue
        result.add(_bound_lineage_token(grp))
    if (
        candidate.split_group
        and candidate.split_group != candidate.task_id
        and candidate.split_group != candidate.cluster_id
        and not _is_cluster_tag(candidate.split_group)
        and candidate.split_group not in shared_tags
    ):
        result.add(_bound_lineage_token(candidate.split_group))
    return sorted(result)


def _make_trajectory_row(
    candidate: EpisodeCandidate,
    *,
    scope: str,
    unit_id: str,
    knowledge_sources: list[str] | None,
    shared_tags: set[str],
) -> dict[str, Any]:
    task_id = _bound_lineage_token(candidate.task_id)
    non_cluster_groups = _per_task_non_cluster_groups(candidate, shared_tags=shared_tags)
    task_ids = [task_id, *[g for g in non_cluster_groups if g != task_id]]
    group_id = _bound_lineage_token(f"unit:{candidate.cluster_id}:{unit_id}")
    return {
        "source_id": task_id,
        "scope": scope,
        "group_id": group_id,
        "knowledge_sources": knowledge_sources,
        "task_ids": task_ids,
        "messages": candidate.chat["messages"],
        "tools": candidate.chat["tools"],
    }


# ---- Hindsight-KB validation -----------------------------------------------------------------------------------------


class _StructuralChatTokenizer:
    """Minimal LFM3-compatible fallback tokenizer used ONLY when no HF tokenizer is present."""

    bos_token = "<|startoftext|>"

    def apply_chat_template(
        self,
        messages: list[dict[str, Any]],
        *,
        tools: list[dict[str, Any]] | None = None,
        tokenize: bool = False,
        add_generation_prompt: bool = False,
        preserve_thinking: bool = True,
    ) -> str:
        if tokenize:
            raise NotImplementedError("Structural fallback tokenizer only supports tokenize=False")
        parts = [self.bos_token]
        for msg in messages:
            role = msg["role"]
            content = msg.get("content") or ""
            body_parts = []
            if role == "system" and tools:
                body_parts.append(
                    "<|tool_list_start|>"
                    + json.dumps(tools, ensure_ascii=False, sort_keys=True)
                    + "<|tool_list_end|>"
                )
            if role == "assistant" and msg.get("thinking") and preserve_thinking:
                body_parts.append(f"<think>{msg['thinking']}</think>")
            if role == "assistant" and msg.get("tool_calls"):
                calls_txt = json.dumps(msg["tool_calls"], ensure_ascii=False, sort_keys=True)
                body_parts.append(f"<|tool_call_start|>{calls_txt}<|tool_call_end|>")
            if content:
                body_parts.append(content)
            parts.append(f"<|im_start|>{role}\n{''.join(body_parts)}<|im_end|>\n")
        return "".join(parts)


def _discover_hf_lfm3_tokenizer() -> Path | None:
    hub = Path.home() / ".cache" / "huggingface" / "hub"
    if not hub.is_dir():
        return None
    for model_dir in sorted(hub.glob("models--LiquidAI--LFM3-1.7B*")):
        snaps = model_dir / "snapshots"
        if not snaps.is_dir():
            continue
        ref_main = model_dir / "refs" / "main"
        if ref_main.is_file():
            rev = ref_main.read_text(encoding="utf-8").strip()
            pinned = snaps / rev
            if (pinned / "chat_template.jinja").is_file() and (pinned / "tokenizer.json").is_file():
                return pinned
        for snap in sorted(snaps.iterdir()):
            if (snap / "chat_template.jinja").is_file() and (snap / "tokenizer.json").is_file():
                return snap
    return None


def _import_position_memory(hindsight_kb_src: str | None):
    if hindsight_kb_src and hindsight_kb_src != "auto":
        src_path = Path(hindsight_kb_src).resolve()
        if not (src_path / "hindsight_kb" / "__init__.py").is_file():
            raise FileNotFoundError(
                f"--validate-hindsight-kb path has no hindsight_kb package: {src_path}"
            )
        if str(src_path) not in sys.path:
            sys.path.insert(0, str(src_path))
        return importlib.import_module("hindsight_kb.recipe.position_memory")
    try:
        return importlib.import_module("hindsight_kb.recipe.position_memory")
    except ModuleNotFoundError:
        from natlang_neuralese.compiler import hkb_dependency

        hkb_dependency.require()
        return importlib.import_module("hindsight_kb.recipe.position_memory")


def validate_with_hindsight_kb(
    out_dir: Path,
    *,
    hindsight_kb_src: str | None = "auto",
    tokenizer_path: Path | None = None,
) -> dict[str, Any]:
    """Validate emitted splits directly with hindsight_kb's position_memory primitives."""
    pm = _import_position_memory(hindsight_kb_src)

    tok = None
    tokenizer_mode = "structural_mock"
    resolved_tok_path: str | None = None
    candidate_tok = tokenizer_path or _discover_hf_lfm3_tokenizer()
    if candidate_tok is not None:
        try:
            from transformers import AutoTokenizer

            tok = AutoTokenizer.from_pretrained(
                candidate_tok, local_files_only=True, trust_remote_code=False
            )
            tokenizer_mode = "hf_local"
            resolved_tok_path = str(candidate_tok)
        except Exception:
            if tokenizer_path is not None:
                raise
            tok = _StructuralChatTokenizer()
    else:
        tok = _StructuralChatTokenizer()

    sources = pm.load_trajectories(out_dir / "sources.jsonl", tokenizer=tok)
    consumers = pm.load_trajectories(out_dir / "consumers.jsonl", tokenizer=tok)
    held = pm.load_trajectories(out_dir / "held.jsonl", tokenizer=tok)

    donors = pm.check_splits(sources, consumers, held)
    cross_donors = pm.cross_group_donors(sources, consumers)
    if cross_donors is None:
        raise ValueError("hindsight_kb cross_group_donors(sources, consumers) returned None")

    consumers_with_links = sum(1 for tr in consumers if tr.knowledge_sources)
    if consumers_with_links != len(consumers):
        raise ValueError(
            f"Expected 100% of consumers to have knowledge_sources, "
            f"got {consumers_with_links}/{len(consumers)}"
        )

    # Count connected components in the consumer -> positive source graph.
    parent = {s.source_id: s.source_id for s in sources}

    def root(sid: str) -> str:
        while parent[sid] != sid:
            parent[sid] = parent[parent[sid]]
            sid = parent[sid]
        return sid

    for tr in consumers:
        positives = tr.knowledge_sources or ()
        for sid in positives[1:]:
            parent[root(sid)] = root(positives[0])
    components = len({root(sid) for sid in parent})

    # Verify every trajectory has >= 1 supervised block after load_trajectories + host preamble masking.
    for split_name, rows in (("sources", sources), ("consumers", consumers), ("held", held)):
        zero_sup = [tr.source_id for tr in rows if not any(tr.train_blocks or ())]
        if zero_sup:
            raise ValueError(
                f"Split {split_name!r} has {len(zero_sup)} trajectories with 0 supervised blocks: "
                f"{zero_sup[:5]}"
            )

    return {
        "validated": True,
        "tokenizer_mode": tokenizer_mode,
        "tokenizer_path": resolved_tok_path,
        "loaded_counts": {
            "sources": len(sources),
            "consumers": len(consumers),
            "held": len(held),
        },
        "check_splits_donors": len(donors),
        "cross_group_donors_count": len(cross_donors),
        "cross_group_components": components,
        "consumers_linked_fraction": 1.0,
    }


# ---- Main build pipeline ---------------------------------------------------------------------------------------------


def build_linked_splits(
    *,
    corpora: list[Path],
    held_dirs: list[Path],
    out_dir: Path,
    scope: str = "natlang_global",
    min_cluster_units: int = 3,
    max_sources_per_cluster: int = 8,
    max_consumers_per_cluster: int = 6,
    max_held_per_cluster: int = 4,
    min_supervised_chars: int = 64,
    seed: str = "posmem-linked-20261208",
    include_tiers: tuple[str, ...] = ALL_TIERS,
    validate_hindsight_kb_src: str | None = None,
    tokenizer_path: Path | None = None,
) -> dict[str, Any]:
    if not corpora:
        raise ValueError("At least one --corpus input is required")
    if min_cluster_units < 3:
        raise ValueError("--min-cluster-units must be >= 3 (need >=1 source, consumer, held)")
    if not scope or not scope.strip():
        raise ValueError("--scope must be a non-empty string")
    allowed_tiers = set(include_tiers)
    if not allowed_tiers or not allowed_tiers.issubset(ALL_TIERS):
        raise ValueError(f"Invalid tiers {include_tiers!r}; expected subset of {ALL_TIERS}")

    custody = load_held_custody(held_dirs)

    funnel: collections.Counter[str] = collections.Counter()
    corpus_provenance: list[dict[str, Any]] = []
    best_by_task: dict[str, EpisodeCandidate] = {}

    for raw_corpus in corpora:
        corpus_path = Path(raw_corpus).resolve()
        if not corpus_path.is_file():
            raise FileNotFoundError(f"Corpus file does not exist: {corpus_path}")
        corpus_rows = 0
        corpus_admitted = 0
        for line_no, row in _iter_jsonl_or_zst(corpus_path):
            corpus_rows += 1
            funnel["raw_rows"] += 1
            if not isinstance(row, dict):
                funnel["dropped_invalid_row"] += 1
                continue

            task_id, family, source_groups, split_group = _extract_task_metadata(row)
            if not task_id:
                funnel["dropped_missing_task_id"] += 1
                continue

            all_groups = set(source_groups)
            if split_group:
                all_groups.add(split_group)
            task_obj = row.get("task") if isinstance(row.get("task"), dict) else None
            held_reason = custody.match_reason(task_id, all_groups, task_obj)
            if held_reason is not None:
                funnel[f"dropped_held_{held_reason}"] += 1
                funnel["dropped_held_total"] += 1
                continue

            if not is_verified_success(row):
                funnel["dropped_unverified_or_failed"] += 1
                continue

            chat, drop_reason = convert_episode_to_chat(
                row, min_supervised_chars=min_supervised_chars
            )
            if chat is None:
                funnel[f"dropped_chat_{drop_reason}"] += 1
                continue

            classified = classify_cluster(task_id, family, source_groups, split_group)
            if classified is None:
                funnel["dropped_unclassified"] += 1
                continue
            tier, cluster_id = classified
            if tier not in allowed_tiers:
                funnel[f"dropped_tier_excluded_{tier}"] += 1
                continue

            ep_key = str(row.get("key") or f"{corpus_path.name}:line{line_no}")
            cand = EpisodeCandidate(
                task_id=task_id,
                episode_key=ep_key,
                corpus_path=str(corpus_path),
                reward=extract_reward(row),
                family=family,
                source_groups=source_groups,
                split_group=split_group,
                tier=tier,
                cluster_id=cluster_id,
                chat=chat,
            )
            corpus_admitted += 1
            existing = best_by_task.get(task_id)
            if existing is None:
                best_by_task[task_id] = cand
            else:
                funnel["dedup_replaced_or_skipped"] += 1
                if _is_better_candidate(cand, existing):
                    best_by_task[task_id] = cand

        corpus_provenance.append(
            {
                "path": str(corpus_path),
                "sha256": sha256_file_hex(corpus_path),
                "raw_rows": corpus_rows,
                "verified_non_held_rows": corpus_admitted,
            }
        )

    funnel["unique_verified_tasks"] = len(best_by_task)

    # Deduplicate identical rendered (messages, tools) payloads before clustering so
    # check_splits / cross_group_donors never encounter duplicate content across trajectories.
    by_content_digest: dict[str, EpisodeCandidate] = {}
    for cand in best_by_task.values():
        digest = cand.chat["content_digest"]
        prev = by_content_digest.get(digest)
        if prev is None:
            by_content_digest[digest] = cand
        else:
            funnel["dropped_duplicate_content"] += 1
            if _is_better_candidate(cand, prev):
                by_content_digest[digest] = cand

    dedup_tasks = list(by_content_digest.values())
    funnel["unique_content_tasks"] = len(dedup_tasks)

    # Partition tasks into cluster -> list of (unit_id, EpisodeCandidate)
    cluster_units: dict[str, list[tuple[str, EpisodeCandidate]]] = collections.defaultdict(list)
    tier3_candidates: list[EpisodeCandidate] = []
    for cand in dedup_tasks:
        if cand.tier in ("tier1", "tier2"):
            cluster_units[cand.cluster_id].append((cand.task_id, cand))
        else:
            tier3_candidates.append(cand)

    tier3_by_cluster, tier3_dedup_stats = _deduplicate_tier3_fixture_units(
        tier3_candidates, seed=seed
    )
    for cid, units in tier3_by_cluster.items():
        cluster_units[cid].extend(units)

    # Admit clusters with >= min_cluster_units distinct split units.
    admitted_clusters: list[tuple[str, str, list[tuple[str, EpisodeCandidate]]]] = []
    dropped_small_clusters: collections.Counter[str] = collections.Counter()
    for cid in sorted(cluster_units):
        units = cluster_units[cid]
        tier = units[0][1].tier
        if len(units) < min_cluster_units:
            dropped_small_clusters[tier] += 1
            funnel["dropped_small_cluster_tasks"] += len(units)
            continue
        admitted_clusters.append((tier, cid, units))

    if len(admitted_clusters) < 2:
        raise ValueError(
            f"Need at least 2 admitted clusters for cross-group donor swaps; "
            f"only {len(admitted_clusters)} met min_cluster_units={min_cluster_units}"
        )

    # Identify any non-cluster source_group appearing on >= 2 selected tasks across the
    # entire dataset so it can never violate check_splits lineage disjointness.
    tag_frequency: collections.Counter[str] = collections.Counter()
    for _, _, units in admitted_clusters:
        for _, cand in units:
            seen_tags = {g for g in cand.source_groups if not _is_cluster_tag(g)}
            if cand.split_group and not _is_cluster_tag(cand.split_group):
                seen_tags.add(cand.split_group)
            for tag in seen_tags:
                tag_frequency[tag] += 1
    globally_shared_tags = {tag for tag, count in tag_frequency.items() if count > 1}

    sources_rows: list[dict[str, Any]] = []
    consumers_rows: list[dict[str, Any]] = []
    held_rows: list[dict[str, Any]] = []
    cluster_summaries: list[dict[str, Any]] = []
    tier_stats: dict[str, dict[str, int]] = {
        t: {"clusters": 0, "sources": 0, "consumers": 0, "held": 0, "available_units": 0}
        for t in ALL_TIERS
    }
    emitted_candidates: list[EpisodeCandidate] = []

    for tier, cid, units in admitted_clusters:
        ordered_units = sorted(
            units,
            key=lambda pair: (
                _deterministic_hash("unit-order", cid, pair[0], seed=seed),
                pair[0],
            ),
        )
        n_src, n_cons, n_held = partition_counts(
            len(ordered_units),
            max_sources=max_sources_per_cluster,
            max_consumers=max_consumers_per_cluster,
            max_held=max_held_per_cluster,
        )
        src_units = ordered_units[:n_src]
        cons_units = ordered_units[n_src : n_src + n_cons]
        held_units = ordered_units[n_src + n_cons : n_src + n_cons + n_held]

        cluster_source_rows: list[dict[str, Any]] = []
        for unit_id, cand in src_units:
            tr_row = _make_trajectory_row(
                cand,
                scope=scope,
                unit_id=unit_id,
                knowledge_sources=None,
                shared_tags=globally_shared_tags,
            )
            cluster_source_rows.append(tr_row)
            sources_rows.append(tr_row)
            emitted_candidates.append(cand)

        cluster_source_ids = [r["source_id"] for r in cluster_source_rows]

        cluster_consumer_ids: list[str] = []
        for unit_id, cand in cons_units:
            tr_row = _make_trajectory_row(
                cand,
                scope=scope,
                unit_id=unit_id,
                knowledge_sources=list(cluster_source_ids),
                shared_tags=globally_shared_tags,
            )
            consumers_rows.append(tr_row)
            cluster_consumer_ids.append(tr_row["source_id"])
            emitted_candidates.append(cand)

        cluster_held_ids: list[str] = []
        for unit_id, cand in held_units:
            tr_row = _make_trajectory_row(
                cand,
                scope=scope,
                unit_id=unit_id,
                knowledge_sources=None,
                shared_tags=globally_shared_tags,
            )
            held_rows.append(tr_row)
            cluster_held_ids.append(tr_row["source_id"])
            emitted_candidates.append(cand)

        tier_stats[tier]["clusters"] += 1
        tier_stats[tier]["sources"] += len(src_units)
        tier_stats[tier]["consumers"] += len(cons_units)
        tier_stats[tier]["held"] += len(held_units)
        tier_stats[tier]["available_units"] += len(ordered_units)

        cluster_summaries.append(
            {
                "cluster_id": cid,
                "tier": tier,
                "available_units": len(ordered_units),
                "sources": len(src_units),
                "consumers": len(cons_units),
                "held": len(held_units),
                "source_ids": cluster_source_ids,
                "consumer_ids": cluster_consumer_ids,
                "held_ids": cluster_held_ids,
            }
        )

    # Final fail-closed custody audit on every emitted trajectory.
    for cand in emitted_candidates:
        all_groups = set(cand.source_groups)
        if cand.split_group:
            all_groups.add(cand.split_group)
        if custody.match_reason(cand.task_id, all_groups, None) is not None:
            raise RuntimeError(f"Custody violation on emitted task {cand.task_id!r}")

    # Final fail-closed lineage disjointness check across splits.
    split_lineages: list[set[str]] = []
    for split_rows in (sources_rows, consumers_rows, held_rows):
        lin: set[str] = set()
        for r in split_rows:
            lin.add(r["source_id"])
            lin.add(r["group_id"])
            lin.update(r["task_ids"])
        split_lineages.append(lin)
    for a, b in ((0, 1), (0, 2), (1, 2)):
        overlap = split_lineages[a] & split_lineages[b]
        if overlap:
            raise RuntimeError(
                f"Split lineage overlap between splits ({a}, {b}): {sorted(overlap)[:5]}"
            )

    # Write outputs atomically.
    out_dir = Path(out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    output_files: dict[str, dict[str, Any]] = {}
    for filename, rows in (
        ("sources.jsonl", sources_rows),
        ("consumers.jsonl", consumers_rows),
        ("held.jsonl", held_rows),
    ):
        target_path = out_dir / filename
        tmp_path = out_dir / f"{filename}.partial"
        with open(tmp_path, "w", encoding="utf-8") as handle:
            for row in rows:
                handle.write(json_line(row))
        os.replace(tmp_path, target_path)
        output_files[filename] = {
            "path": str(target_path),
            "rows": len(rows),
            "sha256": sha256_file_hex(target_path),
        }

    validation_report: dict[str, Any] = {"validated": False}
    if validate_hindsight_kb_src is not None:
        validation_report = validate_with_hindsight_kb(
            out_dir,
            hindsight_kb_src=validate_hindsight_kb_src,
            tokenizer_path=tokenizer_path,
        )

    manifest: dict[str, Any] = {
        "schema": MANIFEST_SCHEMA,
        "created_at": utc_now_iso(),
        "config": {
            "scope": scope,
            "min_cluster_units": min_cluster_units,
            "max_sources_per_cluster": max_sources_per_cluster,
            "max_consumers_per_cluster": max_consumers_per_cluster,
            "max_held_per_cluster": max_held_per_cluster,
            "min_supervised_chars": min_supervised_chars,
            "seed": seed,
            "include_tiers": list(include_tiers),
        },
        "held_custody": {
            "directories": custody.directories,
            "held_task_ids_count": len(custody.task_ids),
            "held_source_groups_count": len(custody.source_groups),
            "reservations_count": len(custody.reservations),
            "dropped_held_total": funnel["dropped_held_total"],
            "dropped_held_task_id": funnel["dropped_held_task_id"],
            "dropped_held_source_group": funnel["dropped_held_source_group"],
            "dropped_held_reservation": funnel["dropped_held_reservation"],
            "emitted_held_overlap": 0,
        },
        "corpora": corpus_provenance,
        "funnel": dict(sorted(funnel.items())),
        "tier3_fixture_dedup": tier3_dedup_stats,
        "globally_shared_non_cluster_tags_stripped": len(globally_shared_tags),
        "dropped_small_clusters_by_tier": dict(sorted(dropped_small_clusters.items())),
        "summary": {
            "total_clusters": len(admitted_clusters),
            "sources": len(sources_rows),
            "consumers": len(consumers_rows),
            "held": len(held_rows),
            "total_emitted": len(sources_rows) + len(consumers_rows) + len(held_rows),
            "by_tier": tier_stats,
        },
        "outputs": output_files,
        "validation": validation_report,
        "clusters": cluster_summaries,
    }

    write_json_durable(out_dir / "manifest.json", manifest)
    return manifest


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Build fail-closed linked cross-episode Global KB splits for hindsight-kb.",
    )
    parser.add_argument(
        "--corpus",
        action="append",
        required=True,
        type=Path,
        help="Input episodes.jsonl.zst or episodes.jsonl file (repeatable).",
    )
    parser.add_argument(
        "--held-dir",
        action="append",
        required=True,
        type=Path,
        help="Held-out custody directory containing exclusion-ids.json and cases.jsonl (repeatable).",
    )
    parser.add_argument(
        "--out-dir",
        required=True,
        type=Path,
        help="Output directory for sources.jsonl, consumers.jsonl, held.jsonl, and manifest.json.",
    )
    parser.add_argument(
        "--scope",
        default="natlang_global",
        help="Single shared KB scope assigned to all trajectories (default: natlang_global).",
    )
    parser.add_argument(
        "--min-cluster-units",
        type=int,
        default=3,
        help="Minimum distinct split units required to admit a cluster (default: 3).",
    )
    parser.add_argument(
        "--max-sources-per-cluster",
        type=int,
        default=8,
        help="Maximum source trajectories per cluster (default: 8).",
    )
    parser.add_argument(
        "--max-consumers-per-cluster",
        type=int,
        default=6,
        help="Maximum consumer trajectories per cluster (default: 6).",
    )
    parser.add_argument(
        "--max-held-per-cluster",
        type=int,
        default=4,
        help="Maximum held trajectories per cluster (default: 4).",
    )
    parser.add_argument(
        "--min-supervised-chars",
        type=int,
        default=64,
        help="Minimum non-think chars on a supervised assistant turn without tool calls (default: 64).",
    )
    parser.add_argument(
        "--seed",
        default="posmem-linked-20261208",
        help="Deterministic partition seed (default: posmem-linked-20261208).",
    )
    parser.add_argument(
        "--include-tiers",
        default="tier1,tier2,tier3",
        help="Comma-separated cluster tiers to include (default: tier1,tier2,tier3).",
    )
    parser.add_argument(
        "--validate-hindsight-kb",
        nargs="?",
        const="auto",
        default=None,
        help="Validate outputs via hindsight_kb (optional path to hindsight-kb/src, or omit path for auto-import).",
    )
    parser.add_argument(
        "--tokenizer",
        type=Path,
        default=None,
        help="Optional local HuggingFace tokenizer directory for hindsight_kb validation.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    tiers = tuple(t.strip() for t in args.include_tiers.split(",") if t.strip())
    manifest = build_linked_splits(
        corpora=args.corpus,
        held_dirs=args.held_dir,
        out_dir=args.out_dir,
        scope=args.scope,
        min_cluster_units=args.min_cluster_units,
        max_sources_per_cluster=args.max_sources_per_cluster,
        max_consumers_per_cluster=args.max_consumers_per_cluster,
        max_held_per_cluster=args.max_held_per_cluster,
        min_supervised_chars=args.min_supervised_chars,
        seed=args.seed,
        include_tiers=tiers,
        validate_hindsight_kb_src=args.validate_hindsight_kb,
        tokenizer_path=args.tokenizer,
    )
    summary = {
        "out_dir": str(args.out_dir.resolve()),
        "summary": manifest["summary"],
        "held_custody": {
            k: v for k, v in manifest["held_custody"].items() if k != "directories"
        },
        "validation": manifest["validation"],
    }
    print(json.dumps(summary, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
