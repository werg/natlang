"""Targeted tests for scripts/build_posmem_linked_splits.py."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest
import zstandard

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts"))

import build_posmem_linked_splits as builder  # noqa: E402


SAMPLE_TOOLS = [
    {
        "type": "function",
        "function": {
            "name": "eval",
            "description": "Execute Natlang snippet",
            "parameters": {
                "type": "object",
                "properties": {"code": {"type": "string"}, "finish": {"type": "boolean"}},
                "required": ["code"],
            },
        },
    }
]


def _make_episode(
    task_id: str,
    *,
    family: str = "ext_workflow_alpha",
    source_groups: list[str] | None = None,
    split_group: str | None = None,
    tier: str | None = "pass",
    outcome: str | None = None,
    reward: float | dict = 1.0,
    reasoning_content: str | None = "Inspect the inputs carefully.",
    answer_text: str | None = None,
    include_tool_call: bool = True,
    tools: list[dict] | None = SAMPLE_TOOLS,
    extra_child_turns: int = 1,
    extra_root_turns: int = 0,
    key: str | None = None,
) -> dict:
    sgs = list(source_groups) if source_groups is not None else [f"unit:{task_id}"]
    sg = split_group if split_group is not None else sgs[0]
    if answer_text is None:
        answer_text = (
            f"Resolved {task_id} cleanly with full verification details and structured summary output."
        )
    base_messages = [
        {"role": "system", "content": "Complete this function with its actual typed result."},
        {"role": "user", "content": f"You are inside call for {task_id}."},
        {
            "role": "assistant",
            "content": "",
            "reasoning_content": "I'll read this call's arguments.",
            "tool_calls": [
                {
                    "function": {
                        "name": "eval",
                        "arguments": json.dumps({"code": "// Provided by the host:\nconst x = read_inputs();"}),
                    }
                }
            ],
        },
        {"role": "tool", "content": f"inputs for {task_id}"},
    ]
    for step in range(extra_root_turns):
        base_messages.append(
            {
                "role": "assistant",
                "content": f"Intermediate step {step} for {task_id}",
                "tool_calls": [
                    {"function": {"name": "eval", "arguments": json.dumps({"code": f"step({step})"})}}
                ],
            }
        )
        base_messages.append({"role": "tool", "content": f"result {step}"})

    target: dict = {"role": "assistant", "content": answer_text}
    if reasoning_content is not None:
        target["reasoning_content"] = reasoning_content
    if include_tool_call:
        target["tool_calls"] = [
            {
                "function": {
                    "name": "eval",
                    "arguments": json.dumps({"code": f"return '{task_id}';", "finish": True}),
                }
            }
        ]

    turns = []
    if extra_root_turns > 0:
        # Earlier shorter root turn to verify builder chooses the final/longest root turn
        turns.append(
            {
                "invocation_id": "inv-root",
                "invocation_role": "root",
                "messages": base_messages[:4],
                "tools": tools,
                "target": {"role": "assistant", "content": "earlier"},
            }
        )
    for cidx in range(extra_child_turns):
        turns.append(
            {
                "invocation_id": f"inv-child-{cidx}",
                "invocation_role": "child",
                "parent_invocation": "inv-root",
                "messages": [{"role": "user", "content": "child"}],
                "tools": [],
                "target": {"role": "assistant", "content": "child result"},
            }
        )
    turns.append(
        {
            "invocation_id": "inv-root",
            "invocation_role": "root",
            "messages": base_messages,
            "tools": tools,
            "target": target,
        }
    )

    row: dict = {
        "key": key or f"ep:{task_id}",
        "task_id": task_id,
        "family": family,
        "reward": reward,
        "turns": turns,
        "task": {
            "id": task_id,
            "family": family,
            "source_groups": sgs,
            "curriculum": {"split_group": sg},
        },
    }
    if tier is not None:
        row["tier"] = tier
    if outcome is not None:
        row["outcome"] = outcome
    return row


def _write_held_dir(
    directory: Path,
    *,
    exclusion_ids: list[str],
    cases: list[dict],
    reservations: dict | None = None,
    manifest_extra: dict | None = None,
) -> Path:
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "exclusion-ids.json").write_text(
        json.dumps(exclusion_ids, indent=2) + "\n", encoding="utf-8"
    )
    (directory / "cases.jsonl").write_text(
        "".join(json.dumps(c) + "\n" for c in cases), encoding="utf-8"
    )
    manifest = {
        "schema": "natlang.rl-held-eval-manifest/1",
        "tasks": [{"id": c["id"]} for c in cases if "id" in c],
        "excluded_split_groups": sorted(
            {
                (c.get("curriculum") or {}).get("split_group")
                for c in cases
                if (c.get("curriculum") or {}).get("split_group")
            }
        ),
        "cases": {"path": "cases.jsonl", "rows": len(cases)},
        **(manifest_extra or {}),
    }
    (directory / "manifest.json").write_text(
        json.dumps(manifest, indent=2) + "\n", encoding="utf-8"
    )
    if reservations is not None:
        (directory / "reservations.json").write_text(
            json.dumps(reservations, indent=2) + "\n", encoding="utf-8"
        )
    return directory


def _write_zst_jsonl(path: Path, rows: list[dict]) -> Path:
    payload = "".join(json.dumps(r) + "\n" for r in rows).encode("utf-8")
    with open(path, "wb") as fh:
        fh.write(zstandard.ZstdCompressor().compress(payload))
    return path


def test_held_custody_fail_closed_and_excludes_ids_groups_and_reservations(tmp_path):
    held_v3 = _write_held_dir(
        tmp_path / "held-v3",
        exclusion_ids=["held-by-excl-id"],
        cases=[
            {
                "id": "held-case-v3",
                "source_groups": ["codebase:py:forbidden_repo", "shared-held-sg"],
                "curriculum": {"split_group": "held-split-v3"},
            }
        ],
    )
    held_v4 = _write_held_dir(
        tmp_path / "held-v4",
        exclusion_ids=["held-v4-id"],
        cases=[
            {
                "id": "held-case-v4",
                "source_groups": ["natlang-codebase:codebases/design_briefs/044-reserved-brief"],
                "curriculum": {"split_group": "design-brief-app-044"},
            }
        ],
        reservations={
            "schema": "natlang.rl-held-reservations/1",
            "groups": ["reserved-explicit-group"],
            "patterns": [r"secret-reserved-pattern"],
            "share_rules": [],
        },
    )

    # Missing held dir fails closed
    with pytest.raises(ValueError, match="At least one --held-dir"):
        builder.load_held_custody([])

    incomplete = tmp_path / "incomplete-held"
    incomplete.mkdir()
    (incomplete / "exclusion-ids.json").write_text("[]", encoding="utf-8")
    with pytest.raises(FileNotFoundError, match="cases.jsonl"):
        builder.load_held_custody([incomplete])

    episodes = [
        # Held leaks that MUST be dropped
        _make_episode("held-by-excl-id", source_groups=["codebase:py:clean_a"]),
        _make_episode("clean-id-but-held-sg", source_groups=["codebase:py:forbidden_repo"]),
        _make_episode("clean-id-but-held-split", source_groups=["codebase:py:clean_a"], split_group="held-split-v3"),
        _make_episode("clean-id-but-v4-brief", source_groups=["natlang-codebase:codebases/design_briefs/044-reserved-brief"]),
        _make_episode("clean-id-but-reserved-pattern", source_groups=["my-secret-reserved-pattern-1"]),
        # Clean cluster 1 (Tier 1 codebase)
        *[_make_episode(f"repo-a-{i}", source_groups=["codebase:py:clean_a", "ext-unit:codebase-py:codebase:py:clean_a"]) for i in range(4)],
        # Clean cluster 2 (Tier 2 invented)
        *[_make_episode(f"inv-b-{i}", family="inv_demo_prog", source_groups=["invented:demo-prog"]) for i in range(4)],
    ]
    corpus = _write_zst_jsonl(tmp_path / "episodes.jsonl.zst", episodes)
    out = tmp_path / "out"
    manifest = builder.build_linked_splits(
        corpora=[corpus],
        held_dirs=[held_v3, held_v4],
        out_dir=out,
        validate_hindsight_kb_src="auto",
    )

    assert manifest["held_custody"]["dropped_held_total"] == 5
    assert manifest["held_custody"]["dropped_held_task_id"] == 1
    assert manifest["held_custody"]["dropped_held_source_group"] == 3
    assert manifest["held_custody"]["dropped_held_reservation"] == 1
    assert manifest["held_custody"]["emitted_held_overlap"] == 0
    assert len(manifest["held_custody"]["directories"]) == 2
    for dinfo in manifest["held_custody"]["directories"]:
        assert "exclusion-ids.json" in dinfo["files"]
        assert "cases.jsonl" in dinfo["files"]
        assert len(dinfo["files"]["exclusion-ids.json"]["sha256"]) == 64

    emitted_ids = set()
    for fname in ("sources.jsonl", "consumers.jsonl", "held.jsonl"):
        for line in (out / fname).read_text(encoding="utf-8").splitlines():
            row = json.loads(line)
            emitted_ids.add(row["source_id"])
            assert row["scope"] == "natlang_global"
            assert row["tools"] == SAMPLE_TOOLS
    assert emitted_ids.isdisjoint(
        {
            "held-by-excl-id",
            "clean-id-but-held-sg",
            "clean-id-but-held-split",
            "clean-id-but-v4-brief",
            "clean-id-but-reserved-pattern",
        }
    )
    assert manifest["validation"]["validated"] is True
    assert manifest["validation"]["cross_group_components"] == 2
    assert manifest["validation"]["consumers_linked_fraction"] == 1.0


def test_episode_conversion_dedup_chat_format_and_hindsight_kb_contracts(tmp_path):
    held = _write_held_dir(tmp_path / "held", exclusion_ids=[], cases=[])

    # Duplicate task with lower reward vs higher reward + extra turns
    dup_worse = _make_episode(
        "repo-x-0",
        source_groups=["codebase:py:repo_x"],
        reward=1.0,
        extra_root_turns=2,
        key="ep:worse",
    )
    dup_better = _make_episode(
        "repo-x-0",
        source_groups=["codebase:py:repo_x"],
        reward=1.12,
        extra_root_turns=0,
        reasoning_content="Better reasoning trace.",
        key="ep:better",
    )
    # GRPO rollout format (outcome=task_success, dict reward)
    grpo_pass = _make_episode(
        "repo-x-1",
        source_groups=["codebase:py:repo_x"],
        tier=None,
        outcome="task_success",
        reward={"quality": 1.0},
    )
    # Failed / partial / short / malformed episodes that must be dropped
    partial_ep = _make_episode("bad-partial", source_groups=["codebase:py:repo_x"], tier="partial", reward=0.6)
    failed_ep = _make_episode("bad-failed", source_groups=["codebase:py:repo_x"], tier=None, outcome="budget_exhaustion", reward={"quality": 0.0})
    short_no_tool = _make_episode(
        "bad-short",
        source_groups=["codebase:py:repo_x"],
        answer_text="ok",
        include_tool_call=False,
    )
    malformed_tc = _make_episode("bad-tc", source_groups=["codebase:py:repo_x"])
    malformed_tc["turns"][-1]["target"]["tool_calls"] = [{"function": {"name": "eval", "arguments": "{not-json"}}]

    episodes = [
        dup_worse,
        dup_better,
        grpo_pass,
        _make_episode("repo-x-2", source_groups=["codebase:py:repo_x"]),
        partial_ep,
        failed_ep,
        short_no_tool,
        malformed_tc,
        # Second cluster: Tier 3 workflow family with 4 distinct fixtures + 1 duplicate fixture
        _make_episode("wf-0", family="wf_extract", source_groups=["fix:a"], split_group="fix:a"),
        _make_episode("wf-0-dup-fixture", family="wf_extract", source_groups=["fix:a"], split_group="fix:a", reward=0.99, tier="pass"),
        _make_episode("wf-1", family="wf_extract", source_groups=["fix:b"], split_group="fix:b"),
        _make_episode("wf-2", family="wf_extract", source_groups=["fix:c"], split_group="fix:c"),
        _make_episode("wf-3", family="wf_extract", source_groups=["fix:d"], split_group="fix:d"),
        # Third cluster: another Tier 3 family sharing fix:b (must collapse cross-cluster so lineage stays disjoint!)
        _make_episode("wf2-shared", family="wf_other", source_groups=["fix:b"], split_group="fix:b", reward=1.0),
        _make_episode("wf2-1", family="wf_other", source_groups=["fix:e"], split_group="fix:e"),
        _make_episode("wf2-2", family="wf_other", source_groups=["fix:f"], split_group="fix:f"),
        _make_episode("wf2-3", family="wf_other", source_groups=["fix:g"], split_group="fix:g"),
    ]
    corpus = tmp_path / "episodes.jsonl"
    corpus.write_text("".join(json.dumps(e) + "\n" for e in episodes), encoding="utf-8")

    out = tmp_path / "out"
    manifest = builder.build_linked_splits(
        corpora=[corpus],
        held_dirs=[held],
        out_dir=out,
        validate_hindsight_kb_src="auto",
    )

    assert manifest["funnel"]["dropped_unverified_or_failed"] == 3  # partial, failed, reward=0.99
    assert manifest["funnel"]["dropped_chat_no_qualifying_supervised_turn"] == 1
    assert manifest["funnel"]["dropped_chat_malformed_tool_calls"] == 1
    assert manifest["summary"]["total_clusters"] == 3

    # Verify chat normalization on repo-x-0 (must have chosen dup_better)
    all_rows = {}
    for fname in ("sources.jsonl", "consumers.jsonl", "held.jsonl"):
        for line in (out / fname).read_text(encoding="utf-8").splitlines():
            r = json.loads(line)
            all_rows[r["source_id"]] = (fname, r)

    _, r0 = all_rows["repo-x-0"]
    msgs = r0["messages"]
    # idx 0 (system), 1 (user), 2 (host setup preamble assistant), 3 (tool) -> all train: False
    assert [m["train"] for m in msgs[:4]] == [False, False, False, False]
    # final target turn -> train: True, thinking mapped from reasoning_content, tool_calls normalized
    assert msgs[-1]["role"] == "assistant"
    assert msgs[-1]["train"] is True
    assert msgs[-1]["thinking"] == "Better reasoning trace."
    assert msgs[-1]["tool_calls"][0]["function"]["name"] == "eval"
    assert isinstance(msgs[-1]["tool_calls"][0]["function"]["arguments"], dict)
    # Cluster ID MUST NOT appear in task_ids; group_id is per-unit
    assert r0["group_id"].startswith("unit:tier1:codebase:py:repo_x:")
    assert "codebase:py:repo_x" not in r0["task_ids"]
    assert "tier1:codebase:py:repo_x" not in r0["task_ids"]
    assert "repo-x-0" in r0["task_ids"]

    # Direct check with hindsight_kb primitives
    pm = builder._import_position_memory("auto")
    tok = builder._StructuralChatTokenizer()
    sources = pm.load_trajectories(out / "sources.jsonl", tokenizer=tok)
    consumers = pm.load_trajectories(out / "consumers.jsonl", tokenizer=tok)
    held_trs = pm.load_trajectories(out / "held.jsonl", tokenizer=tok)
    donors = pm.check_splits(sources, consumers, held_trs)
    assert len(donors) == len(sources)
    cross = pm.cross_group_donors(sources, consumers)
    assert cross is not None
    assert set(cross.keys()) == {s.source_id for s in sources}
    assert all(c.knowledge_sources for c in consumers)


def test_cluster_balancing_caps_and_mega_cluster_isolation(tmp_path):
    held = _write_held_dir(tmp_path / "held", exclusion_ids=[], cases=[])
    episodes = [
        # Mega invented cluster with 40 tasks -> capped at 8 sources, 6 consumers, 4 held
        *[_make_episode(f"mega-{i}", family="inv_mega", source_groups=["invented:mega"]) for i in range(40)],
        # Small 3-task design-brief cluster -> gets 1 source, 1 consumer, 1 held
        *[
            _make_episode(
                f"brief-{i}",
                family="ext_natlang_codebase_repair",
                source_groups=["natlang-codebase:codebases/design_briefs/001-tiny-brief"],
            )
            for i in range(3)
        ],
        # Too-small 2-task cluster -> dropped
        *[_make_episode(f"tiny-{i}", source_groups=["codebase:py:too_small"]) for i in range(2)],
    ]
    corpus = tmp_path / "episodes.jsonl"
    corpus.write_text("".join(json.dumps(e) + "\n" for e in episodes), encoding="utf-8")

    out = tmp_path / "out"
    manifest = builder.build_linked_splits(
        corpora=[corpus],
        held_dirs=[held],
        out_dir=out,
        max_sources_per_cluster=8,
        max_consumers_per_cluster=6,
        max_held_per_cluster=4,
        validate_hindsight_kb_src="auto",
    )

    by_id = {c["cluster_id"]: c for c in manifest["clusters"]}
    assert set(by_id) == {"tier2:inv:mega", "tier1:design_brief:001-tiny-brief"}
    assert (by_id["tier2:inv:mega"]["sources"], by_id["tier2:inv:mega"]["consumers"], by_id["tier2:inv:mega"]["held"]) == (8, 6, 4)
    assert (
        by_id["tier1:design_brief:001-tiny-brief"]["sources"],
        by_id["tier1:design_brief:001-tiny-brief"]["consumers"],
        by_id["tier1:design_brief:001-tiny-brief"]["held"],
    ) == (1, 1, 1)
    assert manifest["dropped_small_clusters_by_tier"] == {"tier1": 1}
    assert manifest["validation"]["cross_group_donors_count"] == 9
    assert manifest["validation"]["cross_group_components"] == 2
