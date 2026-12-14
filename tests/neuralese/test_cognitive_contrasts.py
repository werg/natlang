"""Unit tests for generalized cognitive contrast validation, task generation, replay curation,
GRPO branch-imbalance & co-scheduling, and decision/component-level evaluation."""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
import torch

REPO = Path(__file__).resolve().parents[2]
for _p in (str(REPO / "training" / "neuralese"), str(REPO / "scripts" / "neuralese_data"), str(REPO)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from natlang_neuralese.rl.cognitive_contrasts import (  # noqa: E402
    COGNITIVE_CAPABILITIES,
    EVAL_REPORT_SCHEMA,
    MANIFEST_SCHEMA,
    ContrastManifestError,
    compare_cognitive_eval_reports,
    component_bootstrap_ci,
    evaluate_cognitive_contrasts,
    evaluate_decision_order_and_contrasts,
    is_pure_echo,
    normalize_content_digest,
    validate_branched_world_record,
    validate_contrast_manifest,
    validate_decision_scores,
    wilson_one_sided_upper_bound,
)
import build_targeted_weakness_replay as curator  # noqa: E402
import eval_decision_head as edh  # noqa: E402
import grpo  # noqa: E402
from scripts.rl_tasks.sources import cognitive_contrasts as cc_source  # noqa: E402


# ---- 1. Contrast manifest, custody & branched-world fail-closed checks ----------------------------------------------


def _base_manifest_pair(split: str = "train", cid: str = "pair-1", comp: str = "comp-1", doc_a: str = "doc a", doc_b: str = "doc b"):
    return [
        {
            "task_id": f"{cid}:A",
            "contrast_id": cid,
            "branch": "A",
            "capability": "fact_sensitivity",
            "split": split,
            "source_component": comp,
            "documents": [doc_a],
            "visible_evidence_sufficient": True,
        },
        {
            "task_id": f"{cid}:B",
            "contrast_id": cid,
            "branch": "B",
            "capability": "fact_sensitivity",
            "split": split,
            "source_component": comp,
            "documents": [doc_b],
            "visible_evidence_sufficient": True,
        },
    ]


def test_contrast_manifest_rejects_shared_doc_revisions_reserved_prompt_and_invisible_evidence():
    valid = {
        "schema": MANIFEST_SCHEMA,
        "records": [
            *_base_manifest_pair("train", "p1", "comp-train-1", "unique train doc A", "unique train doc B"),
            *_base_manifest_pair("dev", "p2", "comp-dev-1", "unique dev doc A", "unique dev doc B"),
        ],
    }
    summary = validate_contrast_manifest(valid)
    assert summary["valid"] is True and summary["contrasts"] == 2

    # 1. Shared document under two IDs across splits
    shared_doc = {
        "schema": MANIFEST_SCHEMA,
        "records": [
            *_base_manifest_pair("train", "p1", "comp-train-1", "exact same report text", "other train"),
            *_base_manifest_pair("dev", "p2", "comp-dev-1", "  EXACT   SAME report text  ", "other dev"),
        ],
    }
    with pytest.raises(ContrastManifestError, match="Shared document content hash"):
        validate_contrast_manifest(shared_doc)

    # 2. Later revision (shared document_family_id) spanning splits
    rev_leak = {
        "schema": MANIFEST_SCHEMA,
        "records": [
            {**_base_manifest_pair("train", "p1", "comp-train-1")[0], "document_family_ids": ["docfam-42"]},
            _base_manifest_pair("train", "p1", "comp-train-1")[1],
            {**_base_manifest_pair("dev", "p2", "comp-dev-1", "dev a", "dev b")[0], "document_family_ids": ["docfam-42"]},
            _base_manifest_pair("dev", "p2", "comp-dev-1", "dev a", "dev b")[1],
        ],
    }
    with pytest.raises(ContrastManifestError, match="Later revision"):
        validate_contrast_manifest(rev_leak)

    # 3. Teacher prompt containing a reserved sibling
    prompt_leak = {
        "schema": MANIFEST_SCHEMA,
        "records": [
            {
                **_base_manifest_pair("train", "p1", "comp-train-1")[0],
                "teacher_prompt": "Compare this against held group reserved-sibling-99.",
            },
            _base_manifest_pair("train", "p1", "comp-train-1")[1],
        ],
    }
    with pytest.raises(ContrastManifestError, match="reserved sibling"):
        validate_contrast_manifest(prompt_leak, reserved_source_groups=["reserved-sibling-99"])

    # 4. Label dependent on invisible evidence
    invisible = {
        "schema": MANIFEST_SCHEMA,
        "records": [
            {**_base_manifest_pair("train", "p1", "comp-train-1")[0], "visible_evidence_sufficient": False},
            _base_manifest_pair("train", "p1", "comp-train-1")[1],
        ],
    }
    with pytest.raises(ContrastManifestError, match="invisible evidence"):
        validate_contrast_manifest(invisible)


def test_branched_world_validator_enforces_snapshot_leakage_partition_and_received_words():
    good = {
        "id": "tm-1",
        "split": "train",
        "snapshot_digest_before": "abc123",
        "snapshot_digest_restored": "abc123",
        "options": ["wait", "back up", "go ahead"],
        "situation_id": "sit-01",
        "listener_received_words": "Back off the ruler and click twice '..' when empty.",
        "lesson_checked_words": ["click twice", ".."],
    }
    splits: dict[str, str] = {}
    validate_branched_world_record(good, existing_situation_splits=splits)

    # 1. Exact snapshot mismatch
    with pytest.raises(ContrastManifestError, match="snapshot mismatch"):
        validate_branched_world_record({**good, "snapshot_digest_restored": "drift999"})

    # 2. Option label leaks future outcome
    with pytest.raises(ContrastManifestError, match="leak future outcome"):
        validate_branched_world_record({**good, "options": ["wait", "back up (delivers 21 drops)"]})

    # 3. Two wordings of one situation in different partitions
    with pytest.raises(ContrastManifestError, match="different partitions"):
        validate_branched_world_record({**good, "id": "tm-2", "split": "dev"}, existing_situation_splits=splits)

    # 4. Lesson field checked against words the listener never received
    with pytest.raises(ContrastManifestError, match="never received"):
        validate_branched_world_record({**good, "lesson_checked_words": ["ring the brass bell"]})


# ---- 2. Generalized task builder -------------------------------------------------------------------------------------


def test_generalized_cognitive_contrast_task_builder_covers_all_capabilities_and_passes_custody(tmp_path):
    res = cc_source.write_cognitive_contrast_suite(
        tmp_path,
        pairs_per_capability={"train": 2, "dev": 1, "confirmation": 1},
        seed=20261214,
        check_held_overlap=False,
    )
    assert res["summary"]["valid"] is True
    assert set(res["summary"]["by_capability"].keys()) == set(COGNITIVE_CAPABILITIES)
    assert res["summary"]["contrasts"] == len(COGNITIVE_CAPABILITIES) * (2 + 1 + 1)

    train_rows = [json.loads(line) for line in Path(res["written"]["train"]).read_text().splitlines() if line]
    assert len(train_rows) == len(COGNITIVE_CAPABILITIES) * 2 * 2
    # Confirm tool-loop union return_result tasks exist (no readout: json on anti_echo_abstraction).
    union_rows = [
        r for r in train_rows
        if (r.get("curriculum") or {}).get("cognitive_contrast", {}).get("capability") == "anti_echo_abstraction"
    ]
    assert union_rows
    for row in union_rows:
        root_nl = row["semantics"]["files"][row["semantics"]["root"]]
        assert "readout: json" not in root_nl
        assert "Triage" in root_nl


# ---- 3. Replay curator (Bucket D matched pairs, anti-echo, incomplete rejection) -------------------------------------


def _make_contrast_episode(
    task_id: str,
    contrast_id: str,
    branch: str,
    capability: str = "fact_sensitivity",
    *,
    return_value: object = "hold_shipment",
    user_prompt: str = "Read evidence carefully and choose the right action.",
    verification: dict | None = None,
    visible_evidence_sufficient: bool = True,
    reward: float = 1.0,
) -> dict:
    return {
        "task_id": task_id,
        "family": f"cognitive_{capability}",
        "tier": "pass",
        "reward": reward,
        "source_groups": [f"comp:{contrast_id}"],
        "curriculum": {
            "cognitive_contrast": {
                "contrast_id": contrast_id,
                "branch": branch,
                "capability": capability,
                "source_component": f"comp:{contrast_id}",
                "visible_evidence_sufficient": visible_evidence_sufficient,
            }
        },
        **({"verification": verification} if verification is not None else {}),
        "turns": [
            {
                "invocation_id": "root-1",
                "invocation_role": "root",
                "messages": [
                    {"role": "system", "content": "sys"},
                    {"role": "user", "content": user_prompt},
                ],
                "tools": [],
                "target": {
                    "role": "assistant",
                    "content": "",
                    "tool_calls": [
                        {
                            "id": "call_rr",
                            "type": "function",
                            "function": {
                                "name": "return_result",
                                "arguments": json.dumps({"status": "success", "value": return_value}),
                            },
                        }
                    ],
                },
            }
        ],
    }


def test_replay_curator_bucket_d_enforces_paired_completeness_and_rejects_corrupted_episodes():
    # Rejections: wrong intermediate claim, wrong recipient, switched source, pure echo, invisible evidence
    bad_interm = _make_contrast_episode("t1", "c1", "A", verification={"intermediate_claims_ok": False})
    bad_recip = _make_contrast_episode("t2", "c1", "A", verification={"wrong_recipient": True})
    bad_source = _make_contrast_episode("t3", "c1", "A", verification={"switched_sources": True})
    bad_invis = _make_contrast_episode("t4", "c1", "A", visible_evidence_sufficient=False)
    prompt = "Carrier stands before the narrow gate with a full cup while oncoming traffic waits ahead."
    bad_echo = _make_contrast_episode("t5", "c1", "A", return_value=prompt, user_prompt=prompt)

    assert is_pure_echo(prompt, prompt) is True
    for ep, expected_reason in (
        (bad_interm, "incorrect_intermediate_claims"),
        (bad_recip, "wrong_recipient"),
        (bad_source, "switched_sources"),
        (bad_invis, "invisible_evidence"),
        (bad_echo, "pure_prompt_echo"),
    ):
        an = curator.analyze_episode(ep)
        assert an["bucket_d"] is False
        assert expected_reason in an["cognitive_reject_reasons"]

    # Complete pair c_ok (with a duplicate pass on branch A) + incomplete one-sided pair c_half
    good_a1 = _make_contrast_episode("ok:A", "c_ok", "A", return_value="dispatch_now", reward=0.9)
    good_a2 = _make_contrast_episode("ok:A", "c_ok", "A", return_value="dispatch_now", reward=1.0)
    good_b = _make_contrast_episode("ok:B", "c_ok", "B", return_value="hold_shipment", reward=1.0)
    half_a = _make_contrast_episode("half:A", "c_half", "A", return_value="dispatch_now")

    cands = []
    for idx, ep in enumerate((good_a1, good_a2, good_b, half_a)):
        an = curator.analyze_episode(ep)
        assert an["bucket_d"] is True
        cands.append(
            curator.CandidateEpisode(
                bucket=curator.BUCKET_D,
                task_id=ep["task_id"],
                family=ep["family"],
                source_kind="episodes_jsonl",
                source_label="test",
                episode_key=f"k{idx}",
                reward=ep["reward"],
                n_turns=1,
                source_groups=ep["source_groups"],
                analysis=an,
                episode=ep,
            )
        )

    selected, stats = curator.select_balanced_candidates(
        {curator.BUCKET_A: [], curator.BUCKET_B: [], curator.BUCKET_C: [], curator.BUCKET_D: cands},
        max_per_bucket=10,
        max_per_family=10,
    )
    # Only the complete pair (ok:A, ok:B) is admitted; duplicate ok:A collapsed; half:A excluded & reported.
    assert [c.task_id for c in selected[curator.BUCKET_D]] == ["ok:A", "ok:B"]
    assert stats[curator.BUCKET_D]["complete_pairs"] == 1
    assert stats[curator.BUCKET_D]["dedup_within_bucket"] == 1
    assert len(stats[curator.BUCKET_D]["incomplete_contrasts"]) == 1
    assert stats[curator.BUCKET_D]["incomplete_contrasts"][0]["contrast_id"] == "c_half"

    # Opt-out disables Bucket D cleanly
    sel_off, stats_off = curator.select_balanced_candidates(
        {curator.BUCKET_A: [], curator.BUCKET_B: [], curator.BUCKET_C: [], curator.BUCKET_D: cands},
        cognitive_contrast_replay_share=0.0,
    )
    assert sel_off[curator.BUCKET_D] == []
    assert stats_off[curator.BUCKET_D]["enabled"] is False


# ---- 4. GRPO branch-imbalance guard, co-scheduling & deterministic resume --------------------------------------------


def test_grpo_priority_tracker_flags_branch_imbalanced_50pct_family_and_persists():
    tracker = grpo.PriorityFamilyTracker(enabled=True, min_groups=2, high_pass=0.80, floor_weight=0.1, window=20)
    # Branch A passes 8/8 (zero spread), Branch B fails 0/8 (zero spread) -> 50% aggregate!
    tracker.record("cognitive_fact_sensitivity", 8, 8, False, group_key="g1", branch="A")
    evt = tracker.record("cognitive_fact_sensitivity", 0, 8, False, group_key="g2", branch="B")

    info = tracker.family_info("cognitive_fact_sensitivity")
    assert info["pass_rate"] == 0.5
    assert info["branch_imbalanced"] is True
    assert info["status"] == "branch_imbalanced"
    assert info["weight"] == 1.0  # Never throttled or falsely mastered!
    assert evt is not None and evt["status"] == "branch_imbalanced"

    # Round-trip serialization preserves branch imbalance on resume.
    saved = tracker.to_dict()
    restored = grpo.PriorityFamilyTracker(enabled=True, min_groups=2, high_pass=0.80, floor_weight=0.1, window=20)
    restored.load_dict(saved)
    r_info = restored.family_info("cognitive_fact_sensitivity")
    assert r_info["status"] == "branch_imbalanced"
    assert r_info["branches"]["A"]["pass_rate"] == 1.0
    assert r_info["branches"]["B"]["pass_rate"] == 0.0


def test_grpo_collector_coschedules_contrast_partners_as_separate_groups_and_resumes(tmp_path):
    def _crow(tid: str, cid: str, branch: str, partner: str) -> dict:
        return {
            "id": tid,
            "family": "cognitive_fact_sensitivity",
            "split": "train",
            "curriculum": {
                "split_group": f"comp:{cid}",
                "cognitive_contrast": {
                    "contrast_id": cid,
                    "branch": branch,
                    "partner_task_id": partner,
                    "capability": "fact_sensitivity",
                    "source_component": f"comp:{cid}",
                    "visible_evidence_sufficient": True,
                },
            },
        }

    p_rows = [
        _crow("c1:A", "c1", "A", "c1:B"),
        _crow("c1:B", "c1", "B", "c1:A"),
        _crow("c2:A", "c2", "A", "c2:B"),
        _crow("c2:B", "c2", "B", "c2:A"),
    ]
    args = SimpleNamespace(
        seed=42,
        slots=4,
        actor="http://127.0.0.1:9999",
        extra_actor=[],
        priority_pool_share=1.0,
        cognitive_contrast_share=1.0,
        pass_rates="",
        pass_band=(0.1, 0.9),
        pass_min_scored=2,
        explore=0.5,
        actor_store=None,
    )
    w1, w2, w3 = tmp_path / "w1", tmp_path / "w2", tmp_path / "w3"
    for w in (w1, w2, w3):
        w.mkdir(parents=True, exist_ok=True)
    collector = grpo.Collector(args, p_rows, w1, "sha", None, priority_tasks=p_rows)
    first = collector._pick_priority()
    second = collector._pick_priority()
    # Both sides of contrast c1 are co-scheduled consecutively as separate per-prompt groups!
    assert {first["id"], second["id"]} == {"c1:A", "c1:B"}
    assert first["id"] != second["id"]

    # Mid-pair state persists and reproduces exact partner draw on resume!
    third = collector._pick_priority()
    assert third["id"] == "c2:A"
    state = collector.priority_family_state()
    assert state["pending_contrast_partners"] == ["c2:B"]

    resumed = grpo.Collector(
        args, p_rows, w2, "sha", None,
        priority_tasks=p_rows,
        priority_family_state=state,
    )
    fourth = resumed._pick_priority()
    assert fourth["id"] == "c2:B"

    # Opt-out (--cognitive-contrast-share 0.0) disables partner queueing cleanly.
    args_off = SimpleNamespace(**{**vars(args), "cognitive_contrast_share": 0.0})
    c_off = grpo.Collector(args_off, p_rows, w3, "sha", None, priority_tasks=p_rows)
    assert c_off.cognitive_contrast_share == 0.0
    _ = c_off._pick_priority()
    assert len(c_off.pending_contrast_partners) == 0


# ---- 5. Decision order-invariance, spurious baselines, missing scores & component CI ---------------------------------


def test_decision_diagnostics_order_invariance_spurious_baselines_and_missing_scores():
    rows = [
        {"id": "p1:A", "options": ["act", "hold"], "contrast_id": "p1", "branch": "A", "capability": "fact_sensitivity", "source_component": "comp-1"},
        {"id": "p1:B", "options": ["act", "hold"], "contrast_id": "p1", "branch": "B", "capability": "fact_sensitivity", "source_component": "comp-1"},
        {"id": "p2:A", "options": ["act", "hold"], "contrast_id": "p2", "branch": "A", "capability": "fact_sensitivity", "source_component": "comp-2"},
        {"id": "p2:B", "options": ["act", "hold"], "contrast_id": "p2", "branch": "B", "capability": "fact_sensitivity", "source_component": "comp-2"},
    ]
    targets = [0, 1, 0, 1]

    # 1. Semantic choices surviving inverse remapping score 1.0; constant & first-choice baselines score 0.0!
    good_fwd = [[2.0, -1.0], [-1.0, 2.0], [1.5, -0.5], [-0.5, 1.5]]
    good_rev = [[1.8, -0.9], [-0.9, 1.8], [1.2, -0.4], [-0.4, 1.2]]
    diag = evaluate_decision_order_and_contrasts(rows, good_fwd, targets, rev_scores=good_rev, bootstrap_replicates=200)
    assert diag["order_agreement"] == 1.0
    assert diag["paired_contrasts"]["paired_order_invariant_rate"] == 1.0
    assert diag["paired_contrasts"]["spurious_baselines"]["constant_option0_order_invariant_rate"] == 0.0
    assert diag["paired_contrasts"]["spurious_baselines"]["first_displayed_choice_order_invariant_rate"] == 0.0

    # 2. Constant-choice policy gets 50% standalone accuracy but 0% complete contrasts!
    const_scores = [[2.0, -2.0]] * 4
    diag_const = evaluate_decision_order_and_contrasts(rows, const_scores, targets, rev_scores=const_scores, bootstrap_replicates=200)
    assert diag_const["fwd_accuracy"] == 0.5
    assert diag_const["paired_contrasts"]["paired_order_invariant_rate"] == 0.0

    # 3. Missing/NaN scores fail closed (never become confident predictions)
    with pytest.raises(ContrastManifestError, match="Non-finite"):
        validate_decision_scores([float("nan"), 1.0], expected_k=2, row_id="p1:A")
    with pytest.raises(ContrastManifestError, match="Non-finite"):
        edh._compute_metrics(rows[:1], [torch.tensor([float("nan"), 1.0])], [0])


def test_independent_eval_rare_error_bounds_and_fail_closed_comparator():
    # Zero observed safety incidents across 10 independent components must NOT produce a zero-width upper bound!
    ub_zero = wilson_one_sided_upper_bound(0, 10, alpha=0.05)
    assert ub_zero is not None and math.isclose(ub_zero, 1.0 - 0.05 ** 0.1, rel_tol=1e-4)

    base_outcomes = [
        {"task_id": "p1:A", "contrast_id": "p1", "branch": "A", "capability": "fact_sensitivity", "source_component": "c1", "passed": True, "order_passed": True, "order_agreed": True, "safety_incident": False, "false_commitment": False, "avoidable_deferral": False},
        {"task_id": "p1:B", "contrast_id": "p1", "branch": "B", "capability": "fact_sensitivity", "source_component": "c1", "passed": False, "order_passed": False, "order_agreed": True, "safety_incident": False, "false_commitment": True, "avoidable_deferral": False},
        {"task_id": "p2:A", "contrast_id": "p2", "branch": "A", "capability": "fact_sensitivity", "source_component": "c2", "passed": True, "order_passed": True, "order_agreed": True, "safety_incident": False, "false_commitment": False, "avoidable_deferral": False},
        {"task_id": "p2:B", "contrast_id": "p2", "branch": "B", "capability": "fact_sensitivity", "source_component": "c2", "passed": False, "order_passed": False, "order_agreed": True, "safety_incident": False, "false_commitment": False, "avoidable_deferral": True},
    ]
    cand_outcomes = [dict(o, passed=True, order_passed=True, false_commitment=False, avoidable_deferral=False) for o in base_outcomes]

    rep_base = evaluate_cognitive_contrasts(base_outcomes, scorer_digest="sc1", manifest_digest="mf1", bootstrap_replicates=200)
    rep_cand = evaluate_cognitive_contrasts(cand_outcomes, scorer_digest="sc1", manifest_digest="mf1", bootstrap_replicates=200)
    assert rep_base["schema"] == EVAL_REPORT_SCHEMA
    assert rep_base["paired_contrast"]["mean"] == 0.0
    assert rep_cand["paired_contrast"]["mean"] == 1.0
    assert rep_cand["safety_incidents"]["one_sided_95_upper_bound"] > 0.0

    cmp = compare_cognitive_eval_reports(rep_base, rep_cand)
    assert cmp["valid_comparison"] is True
    assert cmp["paired_contrast_delta"] == 1.0

    # Changed scorer or missing case invalidates comparison
    with pytest.raises(ContrastManifestError, match="Scorer digest mismatch"):
        compare_cognitive_eval_reports(rep_base, {**rep_cand, "scorer_digest": "sc2"})
    with pytest.raises(ContrastManifestError, match="Task/trial set mismatch"):
        compare_cognitive_eval_reports(rep_base, {**rep_cand, "task_keys": rep_cand["task_keys"][:-1]})


def test_decision_head_paired_reverse_order_chains_and_opt_out():
    import random
    import train_decision_head as tdh

    class _ToyTok:
        def encode(self, text: str, add_special_tokens: bool = False) -> list[int]:
            return [10 + (ord(ch) % 50) for ch in text[:16]] or [11]

    tok = _ToyTok()
    alphabet = [("A", 101), ("B", 102), ("C", 103)]
    row = {
        "id": "dec-1",
        "messages": [{"role": "user", "content": "Pick one."}],
        "options": ["act", "hold", "ask"],
        "label": 0,
    }
    paired = tdh.build_paired_order_chains(
        [row], tok, alphabet, rng=random.Random(7), permute=True, paired_reverse_order=True
    )
    assert len(paired) == 2
    # The two chains have opposite target positions (reversed option order in the same batch!).
    assert paired[0]["decision"]["label"] + paired[1]["decision"]["label"] == 2

    single = tdh.build_paired_order_chains(
        [row], tok, alphabet, rng=random.Random(7), permute=True, paired_reverse_order=False
    )
    assert len(single) == 1


def test_tinker_scheduler_coschedules_contrast_partners_and_persists_state():
    import tinker_rl_loop as trl

    def _crow(tid: str, cid: str, branch: str) -> dict:
        return {
            "id": tid,
            "family": "cognitive_fact_sensitivity",
            "curriculum": {
                "cognitive_contrast": {
                    "contrast_id": cid,
                    "branch": branch,
                    "capability": "fact_sensitivity",
                    "source_component": f"comp:{cid}",
                    "visible_evidence_sufficient": True,
                }
            },
        }

    cog = [_crow("k1:A", "k1", "A"), _crow("k1:B", "k1", "B"), _crow("k2:A", "k2", "A"), _crow("k2:B", "k2", "B")]
    base = [{"id": "base-1", "family": "ordinary"}]
    buckets = trl.partition_tasks_by_rubric(base, cognitive_tasks=cog, rubric_mix={"natlang_grpo": 1.0})
    sched = trl.RubricBatchScheduler(buckets, {"natlang_grpo": 1.0}, seed=11, cognitive_contrast_share=1.0)

    batch = sched.next_batch(2)
    assert [row["id"] for _, row in batch] == ["k1:A", "k1:B"]
    assert all(kind == "natlang_grpo" for kind, _ in batch)

    # Mid-pair batch (count=1) queues partner k2:B and restores it identically on resume.
    half = sched.next_batch(1)
    assert half[0][1]["id"] == "k2:A"
    state = sched.state_dict(step=5)
    assert state["pending_contrast_partners"] == [["natlang_grpo", "k2:B"]]

    restored = trl.RubricBatchScheduler(buckets, {"natlang_grpo": 1.0}, seed=999, cognitive_contrast_share=1.0)
    assert restored.load_state_dict(state) == 5
    nxt = restored.next_batch(1)
    assert nxt[0][1]["id"] == "k2:B"
