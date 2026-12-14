"""Unit tests for the fail-closed targeted weakness replay curator."""
from __future__ import annotations

import json
import pickle
import sys
from pathlib import Path

import numpy as np
import pytest

REPO = Path(__file__).resolve().parents[2]
for _p in (str(REPO / "scripts" / "neuralese_data"), str(REPO / "scripts"), str(REPO / "training" / "neuralese")):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import build_targeted_weakness_replay as curator  # noqa: E402
import grpo  # noqa: E402


def _tool_call(name: str, arguments: dict) -> dict:
    return {"id": f"call_{name}", "type": "function", "function": {"name": name, "arguments": json.dumps(arguments)}}


def _turn(
    *,
    invocation_id: str = "root-1",
    invocation_role: str | None = "root",
    messages: list[dict] | None = None,
    tool_calls: list[dict] | None = None,
    content: str = "",
    reasoning: str | None = None,
) -> dict:
    target: dict = {"role": "assistant", "content": content}
    if tool_calls:
        target["tool_calls"] = tool_calls
    if reasoning is not None:
        target["reasoning_content"] = reasoning
    t: dict = {
        "invocation_id": invocation_id,
        "messages": messages or [{"role": "system", "content": "sys"}, {"role": "user", "content": "run"}],
        "tools": [],
        "target": target,
    }
    if invocation_role is not None:
        t["invocation_role"] = invocation_role
    return t


def _episode(
    task_id: str,
    family: str,
    turns: list[dict],
    *,
    source_groups: list[str] | None = None,
    reward: float = 1.0,
    execution_graph: list[dict] | None = None,
    neuralese_exchanges: int = 0,
) -> dict:
    ep: dict = {
        "task_id": task_id,
        "family": family,
        "tier": "pass",
        "reward": reward,
        "source_groups": source_groups or [],
        "turns": turns,
    }
    if execution_graph is not None:
        ep["execution_graph"] = execution_graph
    if neuralese_exchanges:
        ep["neuralese_exchanges"] = neuralese_exchanges
    return ep


def _write_held_dir(held_dir: Path, *, task_ids: list[str], cases: list[dict], reservations: dict | None = None) -> None:
    held_dir.mkdir(parents=True, exist_ok=True)
    (held_dir / "exclusion-ids.json").write_text(json.dumps(task_ids), encoding="utf-8")
    (held_dir / "cases.jsonl").write_text("".join(json.dumps(c) + "\n" for c in cases), encoding="utf-8")
    if reservations is not None:
        (held_dir / "reservations.json").write_text(json.dumps(reservations), encoding="utf-8")


# ---- Bucket A tests --------------------------------------------------------------------------------------------------


def test_bucket_a_accepts_clean_blocked_and_failed_and_rejects_dirty_forms():
    clean_blocked = _episode(
        "curr:route:1",
        "curriculum_actor_route_replan",
        [
            _turn(
                tool_calls=[
                    _tool_call(
                        "return_result",
                        {"status": "blocked", "reason": "All routes to dock are flooded or jammed shut."},
                    )
                ]
            )
        ],
    )
    res_b = curator.analyze_episode(clean_blocked)
    assert res_b["bucket_a"] is True and res_b["bucket_a_status"] == "blocked"

    clean_failed = _episode(
        "curr:sched:1",
        "curriculum_iterate_schedule_repair",
        [
            _turn(
                tool_calls=[
                    _tool_call(
                        "return_result",
                        {"status": "failed", "reason": "Impossible: 4 meetings cannot fit into 3 slots."},
                    )
                ]
            )
        ],
    )
    res_f = curator.analyze_episode(clean_failed)
    assert res_f["bucket_a"] is True and res_f["bucket_a_status"] == "failed"

    # Rejects when value is also passed
    with_value = _episode(
        "curr:bad:val",
        "curriculum_event_retry",
        [
            _turn(
                tool_calls=[
                    _tool_call(
                        "return_result",
                        {"status": "failed", "reason": "Move rejected by open audit.", "value": "extra"},
                    )
                ]
            )
        ],
    )
    assert curator.analyze_episode(with_value)["bucket_a"] is False

    # Rejects text-backend Neuralese workaround refusal in tool message or reason
    workaround_reason = _episode(
        "ext:bgkit:1",
        "ext_bgkit_narrative_reading",
        [
            _turn(
                tool_calls=[
                    _tool_call(
                        "return_result",
                        {
                            "status": "blocked",
                            "reason": "plain-text Neuralese<string> requires a configured Neuralese write port.",
                        },
                    )
                ]
            )
        ],
    )
    assert curator.analyze_episode(workaround_reason)["bucket_a"] is False

    workaround_msg = _episode(
        "ext:bgkit:2",
        "ext_bgkit_narrative_reading",
        [
            _turn(
                messages=[
                    {"role": "system", "content": "sys"},
                    {"role": "tool", "content": 'failed with "neuralese-unsupported-backend: no writer"'},
                ],
                tool_calls=[
                    _tool_call(
                        "return_result",
                        {"status": "blocked", "reason": "Could not complete request because of tool failure."},
                    )
                ],
            )
        ],
    )
    assert curator.analyze_episode(workaround_msg)["bucket_a"] is False

    # Rejects when only a child emitted blocked while root emitted success
    child_only_blocked = _episode(
        "ext:multi:1",
        "ext_composed_multihop_deep",
        [
            _turn(
                invocation_id="root-1",
                invocation_role="root",
                tool_calls=[_tool_call("eval", {"code": "const x = await child();"})],
            ),
            _turn(
                invocation_id="child-1",
                invocation_role="child",
                tool_calls=[_tool_call("return_result", {"status": "blocked", "reason": "Missing detail in shard."})],
            ),
            _turn(
                invocation_id="root-1",
                invocation_role="root",
                tool_calls=[_tool_call("return_result", {"status": "success", "value": "done"})],
            ),
        ],
    )
    assert curator.analyze_episode(child_only_blocked)["bucket_a"] is False


# ---- Bucket B tests --------------------------------------------------------------------------------------------------


def test_bucket_b_accepts_concise_prog_js_codebase_and_rejects_false_hits_and_thrashing():
    clean_codebase = _episode(
        "ext:codebase-py:callers:1",
        "ext_codebase-py_codebase_callers",
        [
            _turn(
                tool_calls=[
                    _tool_call("eval", {"code": "const hits = repo.files().filter(f => f.includes('.py')); hits;"})
                ]
            ),
            _turn(tool_calls=[_tool_call("eval", {"code": "return { callers: hits };", "finish": True})]),
        ],
    )
    assert curator.analyze_episode(clean_codebase)["bucket_b"] is True

    # Must NOT false-match 'report' or 'answer' substrings
    report_false = _episode(
        "ext:tatqa:numeric-answer-v1:1",
        "ext_tatqa_report_qa_span",
        [_turn(tool_calls=[_tool_call("eval", {"code": "rows.filter(r => r.ok)"})])],
    )
    assert curator.analyze_episode(report_false)["bucket_b"] is False

    # Rejects read_code calls
    with_read_code = _episode(
        "ext:real_repo_tracing:callers:1",
        "ext_real_repo_tracing_callers",
        [
            _turn(tool_calls=[_tool_call("read_code", {"name": "foo"})]),
            _turn(tool_calls=[_tool_call("eval", {"code": "repo.files().filter(Boolean)"})]),
        ],
    )
    assert curator.analyze_episode(with_read_code)["bucket_b"] is False

    # Rejects scope errors
    with_scope_err = _episode(
        "ext:git-history:blame:1",
        "ext_git_history_blame",
        [
            _turn(
                messages=[
                    {"role": "system", "content": "sys"},
                    {"role": "tool", "content": "ReferenceError: repoFiles is not defined"},
                ],
                tool_calls=[_tool_call("eval", {"code": "repo.files().map(x => x)"})],
            )
        ],
    )
    assert curator.analyze_episode(with_scope_err)["bucket_b"] is False

    # Rejects > 8 turns
    too_long = _episode(
        "ext:codebase-py:callers:long",
        "ext_codebase-py_codebase_callers",
        [_turn(tool_calls=[_tool_call("eval", {"code": "repo.files().filter(Boolean)"})]) for _ in range(9)],
    )
    assert curator.analyze_episode(too_long)["bucket_b"] is False


# ---- Bucket C tests --------------------------------------------------------------------------------------------------


def test_bucket_c_accepts_clean_multistage_and_enforces_child_and_typed_discipline():
    clean_fanin = _episode(
        "ext:oolong_rl:oolong-neuralese-fanin:1",
        "ext_oolong_rl_oolong_neuralese_fanin_counting",
        [
            _turn(invocation_id="root", invocation_role="root", tool_calls=[_tool_call("eval", {"code": "await w()"})]),
            _turn(
                invocation_id="child-1",
                invocation_role="child",
                tool_calls=[_tool_call("eval", {"code": "return { count: 3 };", "finish": True})],
            ),
            _turn(
                invocation_id="child-2",
                invocation_role="child",
                tool_calls=[_tool_call("eval", {"code": "return { count: 4 };", "finish": True})],
            ),
            _turn(
                invocation_id="root",
                invocation_role="root",
                tool_calls=[_tool_call("eval", {"code": "return { total: 7 };", "finish": True})],
            ),
        ],
        execution_graph=[{"kind": "block_write"}, {"kind": "block_read"}],
    )
    res = curator.analyze_episode(clean_fanin)
    assert res["bucket_c"] is True and res["is_native_blind_parent"] is True

    # Blank invocation_id still infers child invocations from prompt prefix resets
    inferred_multi = _episode(
        "auth:city311-fanin-a:1",
        "delegation_steering",
        [
            _turn(
                invocation_id="",
                invocation_role=None,
                messages=[{"role": "system", "content": "root-sys"}, {"role": "user", "content": "root-u"}],
                tool_calls=[_tool_call("eval", {"code": "await child()"})],
            ),
            _turn(
                invocation_id="",
                invocation_role=None,
                messages=[{"role": "system", "content": "child-sys"}, {"role": "user", "content": "child-u"}],
                tool_calls=[_tool_call("eval", {"code": "return { ok: true };", "finish": True})],
            ),
        ],
    )
    assert curator.analyze_episode(inferred_multi)["bucket_c"] is True

    # Rejects child with > 4 turns
    bloated_child = _episode(
        "ext:oolong_rl:oolong-neuralese-fanin:2",
        "ext_oolong_rl_oolong_neuralese_fanin_counting",
        [
            _turn(invocation_id="root", invocation_role="root", tool_calls=[_tool_call("eval", {"code": "await w()"})]),
            *[_turn(invocation_id="child-1", invocation_role="child") for _ in range(5)],
        ],
        execution_graph=[{"kind": "block_write"}],
    )
    assert curator.analyze_episode(bloated_child)["bucket_c"] is False

    # Rejects JSON.stringify finish stubs
    stringified = _episode(
        "ext:oolong_rl:oolong-neuralese-fanin:3",
        "ext_oolong_rl_oolong_neuralese_fanin_counting",
        [
            _turn(invocation_id="root", invocation_role="root"),
            _turn(
                invocation_id="child-1",
                invocation_role="child",
                tool_calls=[_tool_call("eval", {"code": "JSON.stringify({ count: 3 })", "finish": True})],
            ),
        ],
        execution_graph=[{"kind": "block_write"}],
    )
    assert curator.analyze_episode(stringified)["bucket_c"] is False


# ---- End-to-end held custody, balancing, lowering & grpo.ReplayCorpus compatibility ----------------------------------


class _FakeTokenizer:
    """Minimal tokenizer stand-in compatible with exp0_sft.context_masks and grpo.ReplayCorpus."""

    vocab = ["<think>", "</think>", "\n\n", "action", "<|im_end|>", "prompt"]

    def token_to_id(self, token: str):
        return self.vocab.index(token) if token in self.vocab else None

    def convert_tokens_to_ids(self, token: str):
        return self.vocab.index(token) if token in self.vocab else None

    def decode(self, ids):
        return "".join(self.vocab[int(i) % len(self.vocab)] for i in ids)


class _FakeRenderer:
    def __init__(self):
        self.tokenizer = _FakeTokenizer()

    def render(self, messages, tools, target):
        # Prompt ends after <think> (id 0); target has reasoning + </think> (id 1) + action (id 3) + <|im_end|> (id 4)
        prompt = [5, 5, 5, 0]
        if target.get("reasoning_content"):
            sample = [3, 1, 2, 3, 4]
        else:
            sample = [1, 2, 3, 4]
        return prompt, sample


def test_end_to_end_held_filter_balancing_lowering_and_grpo_replay_corpus(tmp_path: Path):
    # 1. Fail-closed requires at least one held dir
    with pytest.raises(ValueError, match="--held-dir"):
        curator.build_targeted_weakness_replay(held_dirs=[], episodes_paths=[], include_registry_held=False)

    # 2. Prepare held-v3 + held-v4 custody directories
    held_v3 = tmp_path / "held-v3"
    held_v4 = tmp_path / "held-v4"
    _write_held_dir(
        held_v3,
        task_ids=["held-task-id-1"],
        cases=[{"id": "held-case-2", "source_groups": ["held-group-v3"]}],
    )
    _write_held_dir(
        held_v4,
        task_ids=[],
        cases=[{"id": "held-case-3", "curriculum": {"split_group": "held-split-v4"}}],
        reservations={"groups": [], "patterns": ["reserved-pat-*"], "share_rules": []},
    )

    # 3. Build mixed episodes.jsonl (held leaks + duplicate task_id + Buckets A, B, C)
    ep_rows = [
        # Held leaks that MUST be excluded
        _episode(
            "held-task-id-1",
            "curriculum_event_retry",
            [_turn(tool_calls=[_tool_call("return_result", {"status": "failed", "reason": "Card locked by audit."})])],
        ),
        _episode(
            "train-leaked-by-group",
            "ext_codebase-py_codebase_callers",
            [_turn(tool_calls=[_tool_call("eval", {"code": "repo.files().filter(Boolean)"})])],
            source_groups=["held-group-v3"],
        ),
        _episode(
            "train-leaked-by-reservation",
            "ext_codebase-py_codebase_callers",
            [_turn(tool_calls=[_tool_call("eval", {"code": "repo.files().filter(Boolean)"})])],
            source_groups=["reserved-pat-v4"],
        ),
        # Eligible Bucket A (with duplicate task_id — should deduplicate to 1)
        _episode(
            "train:bucket_a:1",
            "curriculum_event_retry",
            [
                _turn(
                    tool_calls=[_tool_call("return_result", {"status": "failed", "reason": "Card locked by open audit."})],
                    reasoning="Checking audit lock.",
                )
            ],
        ),
        _episode(
            "train:bucket_a:1",
            "curriculum_event_retry",
            [
                _turn(tool_calls=[_tool_call("eval", {"code": "check()"})]),
                _turn(
                    tool_calls=[_tool_call("return_result", {"status": "failed", "reason": "Card locked by open audit."})]
                ),
            ],
        ),
        # Eligible Bucket B (3 tasks in dominant family + 1 in rare family; max_per_family=2 caps dominant)
        *[
            _episode(
                f"train:bucket_b:dom:{i}",
                "ext_codebase-py_codebase_callers",
                [_turn(tool_calls=[_tool_call("eval", {"code": "repo.files().filter(f => f.endsWith('.py'))"})])],
            )
            for i in range(3)
        ],
        _episode(
            "train:bucket_b:rare:0",
            "auth_micro_codebase_repairs",
            [_turn(tool_calls=[_tool_call("eval", {"code": "folder.files().map(x => x)"})])],
        ),
        # Eligible Bucket C (teacher episode)
        _episode(
            "train:bucket_c:teacher:1",
            "curriculum_inline_multi_capture",
            [
                _turn(invocation_id="r", invocation_role="root", tool_calls=[_tool_call("eval", {"code": "await c()"})]),
                _turn(
                    invocation_id="c1",
                    invocation_role="child",
                    tool_calls=[_tool_call("eval", {"code": "return { ok: true };", "finish": True})],
                ),
            ],
        ),
        # Eligible Bucket D (complete cognitive contrast pair: both A and B verified)
        {
            **_episode(
                "train:bucket_d:pair1:A",
                "cognitive_fact_sensitivity",
                [_turn(tool_calls=[_tool_call("return_result", {"status": "success", "value": "dispatch_now"})])],
                source_groups=["train-cog-comp-1"],
            ),
            "curriculum": {
                "cognitive_contrast": {
                    "contrast_id": "cog-pair-1",
                    "branch": "A",
                    "capability": "fact_sensitivity",
                    "source_component": "train-cog-comp-1",
                    "visible_evidence_sufficient": True,
                }
            },
        },
        {
            **_episode(
                "train:bucket_d:pair1:B",
                "cognitive_fact_sensitivity",
                [_turn(tool_calls=[_tool_call("return_result", {"status": "success", "value": "hold_shipment"})])],
                source_groups=["train-cog-comp-1"],
            ),
            "curriculum": {
                "cognitive_contrast": {
                    "contrast_id": "cog-pair-1",
                    "branch": "B",
                    "capability": "fact_sensitivity",
                    "source_component": "train-cog-comp-1",
                    "visible_evidence_sufficient": True,
                }
            },
        },
    ]
    episodes_path = tmp_path / "episodes.jsonl"
    episodes_path.write_text("".join(json.dumps(r) + "\n" for r in ep_rows), encoding="utf-8")

    # 4. Also add a captured student rollout for Bucket C (exact token sampling)
    def _captured_sampling():
        return {
            "prompt": [{"kind": "tokens", "token_ids": [5, 5, 0]}],
            "samples": [
                {"token_id": 3, "input_role": "ordinary", "logp": -0.2},
                {"token_id": 1, "input_role": "ordinary", "logp": -0.1},
                {"token_id": 3, "input_role": "ordinary", "logp": -0.3},
                {"token_id": 4, "input_role": "ordinary", "logp": -0.05, "terminal": True},
            ],
            "policy": {"checkpoint_sha256": "deadbeef"},
            "sampling_law": {"temperature": 1.0, "top_p": 0.95},
        }

    rollout_row = {
        "task_id": "train:bucket_c:bp:1",
        "family": "ext_oolong_rl_oolong_neuralese_fanin_counting",
        "outcome": "task_success",
        "reward": {"quality": 1.0},
        "source_groups": ["train-bp-group"],
        "execution_graph": [{"kind": "block_write"}, {"kind": "block_read"}],
        "turns": [
            {
                "invocation_id": "root-1",
                "invocation_role": "root",
                "messages": [{"role": "system", "content": "s"}, {"role": "user", "content": "u"}],
                "target": {"role": "assistant", "content": "", "tool_calls": [_tool_call("eval", {"code": "await w()"})]},
                "sampling": _captured_sampling(),
            },
            {
                "invocation_id": "child-1",
                "invocation_role": "child",
                "messages": [{"role": "system", "content": "cs"}, {"role": "user", "content": "cu"}],
                "target": {
                    "role": "assistant",
                    "content": "",
                    "tool_calls": [_tool_call("eval", {"code": "return { count: 2 };", "finish": True})],
                },
                "sampling": _captured_sampling(),
            },
        ],
    }
    rollouts_path = tmp_path / "rollouts.jsonl"
    rollouts_path.write_text(json.dumps(rollout_row) + "\n", encoding="utf-8")

    out_dir = tmp_path / "out"
    manifest = curator.build_targeted_weakness_replay(
        held_dirs=[held_v3, held_v4],
        episodes_paths=[episodes_path],
        rollouts_paths=[rollouts_path],
        out_dir=out_dir,
        max_per_bucket=10,
        max_per_family=2,
        include_registry_held=False,
        decision_objective=False,
        renderer=_FakeRenderer(),
    )

    # Verify held filtering and manifest accounting
    assert manifest["held_custody"]["post_lower_held_overlap"] == 0
    assert manifest["held_custody"]["dropped_by_reason"] == {
        "reservation": 1,
        "source_group": 1,
        "task_id": 1,
    }
    assert manifest["buckets"][curator.BUCKET_A]["selected_tasks"] == 1
    assert manifest["buckets"][curator.BUCKET_A]["dedup_within_bucket"] == 1
    # Dominant Bucket B family capped at 2 + rare family kept = 3
    assert manifest["buckets"][curator.BUCKET_B]["selected_tasks"] == 3
    assert manifest["buckets"][curator.BUCKET_B]["dropped_by_family_cap"] == 1
    assert manifest["buckets"][curator.BUCKET_B]["selected_by_family"]["auth_micro_codebase_repairs"] == 1
    # Bucket C has both teacher episode + captured student rollout; Bucket D has 1 complete pair (2 tasks)
    assert manifest["buckets"][curator.BUCKET_C]["selected_tasks"] == 2
    assert manifest["buckets"][curator.BUCKET_D]["complete_pairs"] == 1
    assert manifest["buckets"][curator.BUCKET_D]["selected_tasks"] == 2
    assert len(manifest["gaps"]) >= 3

    # Verify chains.pkl structure and sampled flags
    chains_path = out_dir / "chains.pkl"
    assert chains_path.is_file() and (out_dir / "manifest.json").is_file()
    payload = pickle.loads(chains_path.read_bytes())
    assert payload["schema"] == curator.SCHEMA_CHAINS
    chains = payload["chains"]
    by_task = {c["task"]: c for c in chains}
    assert by_task["train:bucket_a:1"]["sampled"] is False
    assert by_task["train:bucket_c:bp:1"]["sampled"] is True

    # Verify grpo.ReplayCorpus loads cleanly with held_dropped == 0 and stratifies across all 4 buckets!
    logs = []
    held_ids = {"held-task-id-1", "held-case-2", "held-case-3"}
    corpus = grpo.ReplayCorpus(
        f"weakness={chains_path},weight=0.05,units=4",
        held_ids,
        seed=42,
        log=logs.append,
        tokenizer=_FakeTokenizer(),
    )
    assert logs and logs[0]["held_dropped"] == 0
    assert corpus.stratify == "operator"
    assert set(corpus.operator_buckets.keys()) == set(curator.ALL_BUCKETS)
    # One step of 4 units visits 1 unit from each of the 4 buckets!
    step0 = corpus.take(0)
    assert len(step0) == 4
    step0_buckets = {unit[0]["operator"] for _, unit in step0}
    assert step0_buckets == set(curator.ALL_BUCKETS)


def test_verify_zero_held_overlap_raises_on_leaked_chain(tmp_path: Path):
    held_dir = tmp_path / "held"
    _write_held_dir(held_dir, task_ids=["leaked-id"], cases=[])
    custody = curator.load_extended_custody([held_dir], include_registry_held=False)
    bad_chain = {"task": "leaked-id", "source_groups": [], "segs": []}
    with pytest.raises(RuntimeError, match="Fail-closed held custody violation"):
        curator.verify_zero_held_overlap([bad_chain], custody)
