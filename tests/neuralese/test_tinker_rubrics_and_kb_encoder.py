"""Unit tests for the 4 Tinker rubrics, TrajectoryRecorder, and Inkling->LFM3 KB encoder gradient bridge."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest
import tinker
import torch

REPO = Path(__file__).resolve().parents[2]
SCRIPTS_DIR = REPO / 'scripts' / 'neuralese_data'
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from natlang_neuralese.compiler.tinker_steering import (  # noqa: E402
    SteeringCodebook,
    SteeringConfig,
    build_steering_datum,
    make_tinker_steering_loss_fn,
)
from natlang_neuralese.rl.tinker_rubrics import (  # noqa: E402
    IdiomaticSignals,
    RubricScore,
    TrajectoryRecorder,
    apply_tinker_reward_shaping,
    classify_task_rubric,
    compute_idiomatic_bonus,
    extract_idiomatic_signals,
    parse_rubric_mix,
    score_counterfactual_lift_rubric,
    score_delegation_steering_rubric,
    score_episode_by_rubric,
    score_program_authoring_rubric,
    score_repo_swe_rubric,
)
import train_inkling_kb_encoder as tikb  # noqa: E402


def test_repo_swe_rubric_invariants():
    # Timeout always scores 0.0 even if tests passed before kill
    s_to = score_repo_swe_rubric(all_tests_passed=True, timed_out=True)
    assert s_to.reward == 0.0 and not s_to.passed and s_to.timed_out

    # Full pass gets 1.0 + pass-only efficiency bonus
    s_pass = score_repo_swe_rubric(all_tests_passed=True, model_calls=10, call_budget=40)
    assert s_pass.passed and s_pass.reward == pytest.approx(1.0 + 0.05 * 0.75)

    # Partial credit bounded <= 0.4 only when zero regressions
    s_part = score_repo_swe_rubric(all_tests_passed=False, newly_passing_tests=3, total_target_tests=4, regressed_tests=0)
    assert not s_part.passed and s_part.reward == pytest.approx(0.3)

    # Any regression zeroes partial credit
    s_reg = score_repo_swe_rubric(all_tests_passed=False, newly_passing_tests=3, total_target_tests=4, regressed_tests=1)
    assert not s_reg.passed and s_reg.reward == 0.0


def test_program_authoring_rubric_uses_only_confirmation_split():
    # 100% dev, 0% confirmation -> 0.0 reward!
    s_overfit = score_program_authoring_rubric(
        confirmation_passed=0, confirmation_total=4, dev_passed=4, dev_total=4, program_chars=50, char_budget=1000,
    )
    assert not s_overfit.passed and s_overfit.reward == 0.0
    assert s_overfit.components['dev_rate_telemetry_only'] == 1.0

    # 100% confirmation -> 1.0 + compactness bonus
    s_good = score_program_authoring_rubric(
        confirmation_passed=4, confirmation_total=4, program_chars=200, char_budget=1000,
    )
    assert s_good.passed and s_good.reward == pytest.approx(1.0 + 0.05 * 0.8)


def test_delegation_steering_rubric_pass_only_bonuses():
    s_fail = score_delegation_steering_rubric(
        task_passed=False, inkling_tokens=10, inkling_token_budget=1000,
        worker_tokens=500, worker_calls_succeeded=3, worker_calls_total=3,
    )
    assert not s_fail.passed and s_fail.reward == 0.0

    # Zero worker_tokens (mere call presence) earns 0.0 delegation bonus!
    s_no_offload = score_delegation_steering_rubric(
        task_passed=True, inkling_tokens=250, inkling_token_budget=1000,
        worker_tokens=0, worker_calls_succeeded=2, worker_calls_total=2,
    )
    assert s_no_offload.passed
    assert s_no_offload.components['worker_delegation'] == 0.0
    assert s_no_offload.reward == pytest.approx(1.0 + 0.08 * 0.75)

    # Inkling tokens >= budget earns 0.0 delegation bonus even if worker_tokens > 0
    s_over_budget = score_delegation_steering_rubric(
        task_passed=True, inkling_tokens=1000, inkling_token_budget=1000,
        worker_tokens=500, worker_calls_succeeded=2, worker_calls_total=2,
    )
    assert s_over_budget.passed and s_over_budget.components['worker_delegation'] == 0.0
    assert s_over_budget.reward == pytest.approx(1.0)

    # Real token offload scores weighted cost savings: effective_cost = inkling + 0.1 * worker against budget
    # inkling=250, budget=1000, worker=750 -> effective_cost=325 -> savings=0.675; calls=2/4=0.5
    s_pass = score_delegation_steering_rubric(
        task_passed=True, inkling_tokens=250, inkling_token_budget=1000,
        worker_tokens=750, worker_calls_succeeded=2, worker_calls_total=4,
    )
    expected_deleg = 0.04 * 0.5 * 0.675
    assert s_pass.passed and s_pass.components['worker_delegation'] == pytest.approx(expected_deleg)
    assert s_pass.components['effective_cost_savings'] == pytest.approx(0.675)
    assert s_pass.reward == pytest.approx(1.0 + 0.08 * 0.75 + expected_deleg)

    # Explicit opt-out legacy_offload_share=True restores legacy offload_share * inkling_efficiency_ratio formula
    s_legacy_offload = score_delegation_steering_rubric(
        task_passed=True, inkling_tokens=250, inkling_token_budget=1000,
        worker_tokens=750, worker_calls_succeeded=2, worker_calls_total=4,
        legacy_offload_share=True,
    )
    assert s_legacy_offload.components['worker_delegation'] == pytest.approx(0.04 * 0.5 * 0.75 * 0.75)

    # Explicit opt-out restores legacy call-presence behavior
    s_legacy = score_delegation_steering_rubric(
        task_passed=True, inkling_tokens=250, inkling_token_budget=1000,
        worker_tokens=0, worker_calls_succeeded=2, worker_calls_total=4,
        require_token_offload=False,
    )
    assert s_legacy.components['worker_delegation'] == pytest.approx(0.04 * 0.5)


def test_redundant_worker_call_earns_zero_extra_reward_in_mixed_delegation_group():
    """Adding a redundant worker call with equal/higher Inkling tokens earns 0.0 extra reward over non-delegated pass."""
    budget = 1000
    s_non_deleg = score_delegation_steering_rubric(
        task_passed=True, inkling_tokens=400, inkling_token_budget=budget,
        worker_tokens=0, worker_calls_succeeded=0, worker_calls_total=0,
    )
    s_redundant_eq = score_delegation_steering_rubric(
        task_passed=True, inkling_tokens=400, inkling_token_budget=budget,
        worker_tokens=150, worker_calls_succeeded=1, worker_calls_total=1,
    )
    s_redundant_more = score_delegation_steering_rubric(
        task_passed=True, inkling_tokens=450, inkling_token_budget=budget,
        worker_tokens=300, worker_calls_succeeded=2, worker_calls_total=2,
    )
    s_real_offload = score_delegation_steering_rubric(
        task_passed=True, inkling_tokens=150, inkling_token_budget=budget,
        worker_tokens=350, worker_calls_succeeded=2, worker_calls_total=2,
    )
    assert s_redundant_eq.components['worker_delegation'] > 0.0
    assert s_redundant_more.components['worker_delegation'] > 0.0
    assert s_real_offload.components['worker_delegation'] > 0.0

    group = [
        {
            'passed': True, 'timed_out': False, 'rubric_kind': 'delegation_steering',
            'rubric_score': s_non_deleg, 'reward': s_non_deleg.reward,
            'inkling_completion_tokens': 400, 'worker_completion_tokens': 0,
            'worker_calls_total': 0, 'completion_tokens': 400, 'turns': [],
        },
        {
            'passed': True, 'timed_out': False, 'rubric_kind': 'delegation_steering',
            'rubric_score': s_redundant_eq, 'reward': s_redundant_eq.reward,
            'inkling_completion_tokens': 400, 'worker_completion_tokens': 150,
            'worker_calls_total': 1, 'completion_tokens': 550, 'turns': [],
        },
        {
            'passed': True, 'timed_out': False, 'rubric_kind': 'delegation_steering',
            'rubric_score': s_redundant_more, 'reward': s_redundant_more.reward,
            'inkling_completion_tokens': 450, 'worker_completion_tokens': 300,
            'worker_calls_total': 2, 'completion_tokens': 750, 'turns': [],
        },
        {
            'passed': True, 'timed_out': False, 'rubric_kind': 'delegation_steering',
            'rubric_score': s_real_offload, 'reward': s_real_offload.reward,
            'inkling_completion_tokens': 150, 'worker_completion_tokens': 350,
            'worker_calls_total': 2, 'completion_tokens': 500, 'turns': [],
        },
    ]

    # Default shape_all_pass=False: an ALL-PASS group zeroes all rubric micro-bonuses so token jitter cannot
    # create spurious intra-group GRPO spread!
    all_pass_default = [dict(ep) for ep in group]
    apply_tinker_reward_shaping(all_pass_default, concise_pass_bonus=0.0, idiomatic_bonus=0.0)
    assert all(ep['reward'] == pytest.approx(1.0) for ep in all_pass_default)
    assert all(ep['rubric_score'].components['inkling_efficiency'] == 0.0 for ep in all_pass_default)
    assert all(ep['rubric_score'].components['worker_delegation'] == 0.0 for ep in all_pass_default)

    # Mixed pass/fail group (default shape_all_pass=False) enforces the redundant-worker gate even when
    # concise_pass_bonus=0.0 and idiomatic_bonus=0.0!
    mixed_group = [dict(ep) for ep in group] + [{
        'passed': False, 'timed_out': False, 'rubric_kind': 'delegation_steering',
        'rubric_score': score_delegation_steering_rubric(task_passed=False), 'reward': 0.0,
        'inkling_completion_tokens': 200, 'worker_completion_tokens': 0,
        'worker_calls_total': 0, 'completion_tokens': 200, 'turns': [],
    }]
    apply_tinker_reward_shaping(mixed_group, concise_pass_bonus=0.0, idiomatic_bonus=0.0)

    # Redundant delegated pass with equal Inkling tokens earns EXACTLY 0.0 extra reward vs non-delegated pass!
    assert mixed_group[1]['worker_delegation_zeroed'] is True
    assert mixed_group[1]['rubric_score'].components['worker_delegation'] == 0.0
    assert mixed_group[1]['reward'] == pytest.approx(mixed_group[0]['reward'])

    # Redundant delegated pass with higher Inkling tokens has worker_delegation zeroed and scores strictly LOWER!
    assert mixed_group[2]['worker_delegation_zeroed'] is True
    assert mixed_group[2]['rubric_score'].components['worker_delegation'] == 0.0
    assert mixed_group[2]['reward'] < mixed_group[0]['reward']

    # Genuine offload pass (strictly fewer Inkling tokens) keeps its delegation bonus and beats non-delegated pass!
    assert not mixed_group[3].get('worker_delegation_zeroed', False)
    assert mixed_group[3]['rubric_score'].components['worker_delegation'] > 0.0
    assert mixed_group[3]['reward'] > mixed_group[0]['reward']

    # Explicit opt-in shape_all_pass=True also enforces the redundant-worker gate on all-pass groups.
    apply_tinker_reward_shaping(group, concise_pass_bonus=0.0, idiomatic_bonus=0.0, shape_all_pass=True)
    assert group[1]['worker_delegation_zeroed'] is True
    assert group[1]['reward'] == pytest.approx(group[0]['reward'])
    assert group[2]['reward'] < group[0]['reward']
    assert group[3]['reward'] > group[0]['reward']


def test_all_pass_group_gates_rubric_micro_bonuses_and_idiomatic_bonus():
    """All-pass groups strip efficiency/compactness/inkling_efficiency/worker_delegation and idiomatic_bonus by default."""
    # 1. repo_swe all-pass with differing model_calls -> zero intra-group spread
    swe_a = score_repo_swe_rubric(all_tests_passed=True, model_calls=5, call_budget=30)
    swe_b = score_repo_swe_rubric(all_tests_passed=True, model_calls=6, call_budget=30)
    assert swe_a.reward > swe_b.reward > 1.0
    sig_good = IdiomaticSignals(natlang_eval_calls=2, nl_subcalls=1, child_invocations=1, neuralese_exchanges=1)
    sig_plain = IdiomaticSignals()
    swe_group = [
        {'passed': True, 'timed_out': False, 'rubric_kind': 'repo_swe', 'rubric_score': swe_a, 'reward': swe_a.reward,
         'model_calls': 5, 'completion_tokens': 100, 'idiomatic_signals': sig_good.to_dict(), 'turns': []},
        {'passed': True, 'timed_out': False, 'rubric_kind': 'repo_swe', 'rubric_score': swe_b, 'reward': swe_b.reward,
         'model_calls': 6, 'completion_tokens': 120, 'idiomatic_signals': sig_plain.to_dict(), 'turns': []},
    ]
    apply_tinker_reward_shaping(swe_group, concise_pass_bonus=0.05, idiomatic_bonus=0.05)
    assert [ep['reward'] for ep in swe_group] == pytest.approx([1.0, 1.0])
    assert swe_group[0]['idiomatic_bonus'] == 0.0 and swe_group[0]['concise_pass_bonus'] == 0.0
    assert swe_group[0]['all_pass_micro_bonuses_zeroed'] is True
    assert swe_group[0]['rubric_score'].components['efficiency'] == 0.0

    # 2. program_authoring all-pass with differing program_chars -> zero intra-group spread
    pa_a = score_program_authoring_rubric(confirmation_passed=4, confirmation_total=4, program_chars=400, char_budget=4000)
    pa_b = score_program_authoring_rubric(confirmation_passed=4, confirmation_total=4, program_chars=420, char_budget=4000)
    pa_group = [
        {'passed': True, 'timed_out': False, 'rubric_kind': 'program_authoring', 'rubric_score': pa_a, 'reward': pa_a.reward,
         'idiomatic_signals': sig_good.to_dict(), 'turns': []},
        {'passed': True, 'timed_out': False, 'rubric_kind': 'program_authoring', 'rubric_score': pa_b, 'reward': pa_b.reward,
         'idiomatic_signals': sig_plain.to_dict(), 'turns': []},
    ]
    apply_tinker_reward_shaping(pa_group, concise_pass_bonus=0.05, idiomatic_bonus=0.05)
    assert [ep['reward'] for ep in pa_group] == pytest.approx([1.0, 1.0])
    assert pa_group[0]['rubric_score'].components['compactness'] == 0.0


def test_apply_tinker_reward_shaping_penalizes_high_repetition_loops_even_on_timeout():
    """Failing episodes with repeated_actions >= 4 receive budget_exhaustion_penalty even on wall-clock timeout."""
    # Build proxy-style turns WITHOUT invocation_id where the model repeats the exact same bash call 6 times
    # and receives identical tool output every time (4 proven no-progress cross-turn repeats: turns 2, 3, 4, 5).
    loop_turns = []
    history: list[dict] = [{'role': 'system', 'content': 'Solve'}, {'role': 'user', 'content': 'Fix bug'}]
    for i in range(6):
        cid = f'call_{i}'
        tc = {'id': cid, 'type': 'function', 'function': {'name': 'bash', 'arguments': '{"cmd":"pytest"}'}}
        loop_turns.append({
            'messages': list(history),
            'target': {'role': 'assistant', 'tool_calls': [tc]},
            'invocation_role': 'root',
        })
        history.append({'role': 'assistant', 'content': '', 'tool_calls': [tc]})
        history.append({'role': 'tool', 'tool_call_id': cid, 'content': 'FAILED test_x.py'})

    sig_loop = extract_idiomatic_signals(loop_turns, scored_row=None)
    assert sig_loop.repeated_actions >= 4

    # 1. Wall-clock timeout with looping turns (outcome='timeout', not 'budget_exhaustion') gets penalized!
    timeout_group = [
        {
            'passed': False, 'timed_out': True, 'outcome': 'timeout', 'reward': 0.0,
            'rubric_kind': 'repo_swe',
            'rubric_score': RubricScore('repo_swe', 0.0, False, True, {'base': 0.0}),
            'turns': loop_turns,
        },
        {
            'passed': False, 'timed_out': False, 'outcome': 'semantic_mismatch', 'reward': 0.0,
            'rubric_kind': 'repo_swe',
            'rubric_score': RubricScore('repo_swe', 0.0, False, False, {'base': 0.0}),
            'repeated_actions': 1,
            'turns': [],
        },
        {
            'passed': True, 'timed_out': False, 'outcome': 'task_success', 'reward': 1.0,
            'rubric_kind': 'repo_swe',
            'rubric_score': RubricScore('repo_swe', 1.0, True, False, {'base': 1.0}),
            'repeated_actions': 5,  # passing episode must NEVER be penalized!
            'turns': [],
        },
    ]
    apply_tinker_reward_shaping(timeout_group, budget_exhaustion_penalty=0.10)
    assert timeout_group[0]['reward'] == pytest.approx(-0.10)
    assert timeout_group[0]['budget_exhaustion_penalty'] == pytest.approx(0.10)
    assert timeout_group[0]['rubric_score'].components['budget_exhaustion_penalty'] == pytest.approx(0.10)
    assert timeout_group[1]['reward'] == pytest.approx(0.0)
    assert timeout_group[1]['budget_exhaustion_penalty'] == 0.0
    assert timeout_group[2]['reward'] == pytest.approx(1.0)
    assert timeout_group[2]['budget_exhaustion_penalty'] == 0.0

    # 2. All-looping group stays untouched (no fabricated spread).
    all_loop = [
        {'passed': False, 'timed_out': True, 'outcome': 'timeout', 'reward': 0.0, 'repeated_actions': 5, 'turns': []},
        {'passed': False, 'timed_out': False, 'outcome': 'semantic_mismatch', 'reward': 0.0, 'repeated_actions': 4, 'turns': []},
    ]
    apply_tinker_reward_shaping(all_loop, budget_exhaustion_penalty=0.10)
    assert [e['reward'] for e in all_loop] == [0.0, 0.0]


def test_counterfactual_lift_rubric_rewards_lift_and_penalizes_regressions():
    s_up = score_counterfactual_lift_rubric(pass_rate_with=0.75, pass_rate_without=0.50, regressions=0)
    assert s_up.passed and s_up.reward == pytest.approx(0.25)

    s_reg = score_counterfactual_lift_rubric(pass_rate_with=0.75, pass_rate_without=0.50, regressions=2)
    assert not s_reg.passed and s_reg.reward == pytest.approx(0.25 - 0.50)

    s_to = score_counterfactual_lift_rubric(pass_rate_with=1.0, pass_rate_without=0.0, timed_out=True)
    assert not s_to.passed and s_to.reward == pytest.approx(-0.5)


def test_trajectory_recorder_archives_mid_training_and_blocks_held(tmp_path: Path):
    out = tmp_path / 'rollouts.jsonl'
    rec = TrajectoryRecorder(out, excluded_ids=frozenset({'held-1', 'held-grp'}))
    score_ok = score_repo_swe_rubric(all_tests_passed=True)
    score_fail = score_repo_swe_rubric(all_tests_passed=False, newly_passing_tests=1, total_target_tests=4)

    assert rec.record_episode(
        task_id='train-1',
        turns=[{'messages': [{'role': 'user', 'content': 'fix bug'}], 'target': {'role': 'assistant', 'content': 'ok'}}],
        score=score_ok,
        step=12,
        checkpoint_path='tinker://run/sampler_weights/step-12',
    )
    # Mid-training failures are also archived for contrastive reflections
    assert rec.record_episode(
        task_id='train-2',
        turns=[{'messages': [{'role': 'user', 'content': 'fix bug 2'}], 'target': {'role': 'assistant', 'content': 'bad'}}],
        score=score_fail,
        step=12,
    )
    # Held task and held source group blocked fail-closed
    assert not rec.record_episode(task_id='held-1', turns=[], score=score_ok, step=12)
    assert not rec.record_episode(task_id='train-3', source_groups=['held-grp'], turns=[], score=score_ok, step=12)

    assert rec.written == 2
    assert rec.skipped_held == 2
    rows = [json.loads(line) for line in out.read_text(encoding='utf-8').splitlines()]
    assert len(rows) == 2
    assert rows[0]['schema'] == 'natlang.rollout/1'
    assert rows[0]['passed'] is True and rows[1]['passed'] is False
    assert rows[0]['training_step'] == 12
    assert rows[0]['rubric_kind'] == 'repo_swe'
    assert rows[0]['reward_breakdown'] == rows[0]['rubric']['components']
    assert rows[0]['usage']['model_calls'] == 1


def test_idiomatic_signals_and_pass_only_reward_shaping():
    idiomatic_turns = [
        {
            'invocation_role': 'root',
            'invocation_id': 'inv-root',
            'messages': [{'role': 'user', 'content': 'Solve task'}],
            'target': {
                'role': 'assistant',
                'tool_calls': [{
                    'id': 'c1',
                    'type': 'function',
                    'function': {
                        'name': 'eval',
                        'arguments': json.dumps({
                            'code': 'const parts = await Promise.all(xs.map(x => nl`analyze ${x}`())); return parts;',
                            'finish': True,
                        }),
                    },
                }],
            },
            'prompt_tokens': 100,
            'completion_tokens': 60,
        },
        {
            'invocation_role': 'child',
            'invocation_id': 'inv-child-1',
            'parent_invocation': 'inv-root',
            'messages': [{'role': 'user', 'content': 'analyze a'}],
            'target': {'role': 'assistant', 'content': 'done'},
            'prompt_tokens': 40,
            'completion_tokens': 20,
        },
    ]
    scored_with_eg = {
        'turns': idiomatic_turns,
        'execution_graph': [
            {'kind': 'block_write', 'block': 'b1', 'turn': 'inv-root#turn0', 'call_id': 'inv-root'},
            {'kind': 'block_read', 'block': 'b1', 'turn': 'inv-child-1#turn0', 'call_id': 'inv-child-1',
             'inputs': [{'node': 'inv-root#turn0', 'block': 'b1'}]},
        ],
        'reward': {'quality': 1.0, 'execution_efficiency': {'repeated_actions': 0}},
    }
    sig_good = extract_idiomatic_signals(idiomatic_turns, scored_row=scored_with_eg)
    assert sig_good.natlang_eval_calls == 1
    assert sig_good.nl_subcalls >= 1
    assert sig_good.child_invocations == 1
    assert sig_good.uses_parallel is True
    assert sig_good.uses_finish_eval is True
    assert sig_good.bash_calls == 0

    sig_bash = extract_idiomatic_signals([
        {
            'invocation_role': 'root',
            'messages': [{'role': 'user', 'content': 'Solve task'}],
            'target': {
                'role': 'assistant',
                'tool_calls': [
                    {'id': 'b1', 'type': 'function', 'function': {'name': 'bash', 'arguments': '{"cmd":"ls"}'}},
                    {'id': 'b2', 'type': 'function', 'function': {'name': 'bash', 'arguments': '{"cmd":"grep foo"}'}},
                ],
            },
        }
    ])
    assert sig_bash.bash_calls == 2 and sig_bash.natlang_eval_calls == 0

    # Pure bash gets 0 idiomatic bonus; idiomatic Natlang gets positive capped bonus only on pass
    assert compute_idiomatic_bonus(sig_bash, passed=True, cap=0.05) == 0.0
    assert compute_idiomatic_bonus(sig_good, passed=False, cap=0.05) == 0.0
    assert compute_idiomatic_bonus(sig_good, passed=True, timed_out=True, cap=0.05) == 0.0
    b_good = compute_idiomatic_bonus(sig_good, passed=True, cap=0.05)
    assert 0.0 < b_good <= 0.05

    # Mixed group: concise + idiomatic shaping ranks concise/idiomatic pass above verbose bash pass, never boosts failure
    mixed = [
        {
            'passed': True, 'timed_out': False, 'reward': 1.0, 'rubric_kind': 'natlang_grpo',
            'rubric_score': RubricScore('natlang_grpo', 1.0, True, False, {'base': 1.0}),
            'model_calls': 2, 'completion_tokens': 80, 'idiomatic_signals': sig_good.to_dict(), 'turns': idiomatic_turns,
        },
        {
            'passed': True, 'timed_out': False, 'reward': 1.0, 'rubric_kind': 'natlang_grpo',
            'rubric_score': RubricScore('natlang_grpo', 1.0, True, False, {'base': 1.0}),
            'model_calls': 12, 'completion_tokens': 900, 'idiomatic_signals': sig_bash.to_dict(), 'turns': [],
        },
        {
            'passed': False, 'timed_out': False, 'reward': 0.3, 'rubric_kind': 'natlang_grpo',
            'rubric_score': RubricScore('natlang_grpo', 0.3, False, False, {'base': 0.0, 'partial': 0.3}),
            'model_calls': 1, 'completion_tokens': 20, 'idiomatic_signals': sig_good.to_dict(), 'turns': idiomatic_turns,
        },
    ]
    apply_tinker_reward_shaping(mixed, concise_pass_bonus=0.05, idiomatic_bonus=0.05, concise_all_pass=False)
    assert mixed[0]['concise_pass_bonus'] == pytest.approx(0.05)
    assert mixed[0]['idiomatic_bonus'] > 0.0
    assert mixed[0]['reward'] > mixed[1]['reward'] >= 1.0
    assert mixed[0]['reward'] <= 1.15
    assert mixed[2]['reward'] == pytest.approx(0.3)
    assert mixed[2]['concise_pass_bonus'] == 0.0 and mixed[2]['idiomatic_bonus'] == 0.0

    # All-pass group must NOT get concise_pass_bonus by default (prevents </think> collapse)
    all_pass = [
        {'passed': True, 'timed_out': False, 'reward': 1.0, 'rubric_kind': 'natlang_grpo',
         'model_calls': 2, 'completion_tokens': 50, 'idiomatic_signals': IdiomaticSignals().to_dict(), 'turns': []},
        {'passed': True, 'timed_out': False, 'reward': 1.0, 'rubric_kind': 'natlang_grpo',
         'model_calls': 10, 'completion_tokens': 500, 'idiomatic_signals': IdiomaticSignals().to_dict(), 'turns': []},
    ]
    apply_tinker_reward_shaping(all_pass, concise_pass_bonus=0.05, idiomatic_bonus=0.0, concise_all_pass=False)
    assert all_pass[0]['reward'] == 1.0 and all_pass[1]['reward'] == 1.0

    # Counterfactual lift groups are untouched by pass-only shaping
    cf_group = [
        {'passed': True, 'timed_out': False, 'reward': 0.25, 'rubric_kind': 'counterfactual_lift',
         'model_calls': 1, 'completion_tokens': 30, 'idiomatic_signals': sig_good.to_dict(), 'turns': []},
        {'passed': False, 'timed_out': False, 'reward': 0.0, 'rubric_kind': 'counterfactual_lift',
         'model_calls': 1, 'completion_tokens': 30, 'idiomatic_signals': sig_good.to_dict(), 'turns': []},
    ]
    apply_tinker_reward_shaping(cf_group, concise_pass_bonus=0.05, idiomatic_bonus=0.05)
    assert cf_group[0]['reward'] == pytest.approx(0.25)


def test_parse_rubric_mix_classify_and_dispatch():
    assert parse_rubric_mix(None) == {}
    assert parse_rubric_mix('default') == {}
    all_mix = parse_rubric_mix('all')
    assert set(all_mix.keys()) == {'repo_swe', 'program_authoring', 'delegation_steering', 'counterfactual_lift'}
    assert sum(all_mix.values()) == pytest.approx(1.0)

    custom = parse_rubric_mix('swe=3,authoring=2,delegation=3,librarian=2')
    assert custom == pytest.approx({
        'repo_swe': 0.3,
        'program_authoring': 0.2,
        'delegation_steering': 0.3,
        'counterfactual_lift': 0.2,
    })
    with pytest.raises(ValueError, match='Unknown rubric family'):
        parse_rubric_mix('bogus_rubric=1.0')

    assert classify_task_rubric({'id': 'ext:git-history:1', 'family': 'ext_git-history_git_churn'}) == 'repo_swe'
    assert classify_task_rubric({'id': 'inv:prog:1', 'family': 'inv_my_prog'}) == 'program_authoring'
    assert classify_task_rubric({'id': 't1', 'confirmation_cases': [{'id': 'c1'}]}) == 'program_authoring'
    assert classify_task_rubric({'id': 't2', 'family': 'ext_composed_neuralese_relay'}) == 'delegation_steering'
    assert classify_task_rubric({'id': 't3', 'kb_task': True, 'lesson': 'avoid stale cache'}) == 'counterfactual_lift'
    assert classify_task_rubric({'id': 't4', 'family': 'ext_gsm8k_word_problem'}) == 'natlang_grpo'

    # Unified dispatch covers all 4 advanced rubrics
    _, s_swe = score_episode_by_rubric(
        'repo_swe',
        scored_row={'outcome': 'task_success', 'reward': {'quality': 1.0, 'graded': 1.0}},
        model_calls=5,
        call_budget=20,
    )
    assert s_swe.family == 'repo_swe' and s_swe.passed and s_swe.reward > 1.0

    _, s_auth = score_episode_by_rubric(
        'program_authoring',
        confirmation_result={'confirmation_passed': 3, 'confirmation_total': 3, 'dev_passed': 2, 'dev_total': 2},
        program_chars=400,
        char_budget=4000,
    )
    assert s_auth.family == 'program_authoring' and s_auth.passed and s_auth.reward > 1.0

    _, s_del = score_episode_by_rubric(
        'delegation_steering',
        scored_row={'outcome': 'task_success', 'reward': {'quality': 1.0}},
        inkling_tokens=1000,
        inkling_token_budget=10000,
        worker_tokens=2000,
        worker_calls_succeeded=3,
        worker_calls_total=3,
    )
    assert s_del.family == 'delegation_steering' and s_del.passed and s_del.reward > 1.0
    assert s_del.components['worker_delegation'] > 0.0

    _, s_cf = score_episode_by_rubric(
        'counterfactual_lift',
        counterfactual_result={'pass_rate_with': 0.8, 'pass_rate_without': 0.5, 'regressions': 0},
    )
    assert s_cf.family == 'counterfactual_lift' and s_cf.passed and s_cf.reward == pytest.approx(0.3)


def test_site_loss_student_bridge_exact_gradient_and_detached_ablation():
    """Verify exact gradient flow from site_loss(..., z_kb=z_leaf, backward=True) into Tinker logprobs and codebook."""
    torch.manual_seed(7)
    cfg = SteeringConfig(num_slots=2, codebook_size=5, d_lfm=6, kl_uniform_weight=0.0, unit_rms=True)
    cb = SteeringCodebook(cfg)
    cb_ids = [10, 11, 12, 13, 14]
    d0, _ = build_steering_datum([1, 2, 3], cb_ids, num_slots=2)
    d1, _ = build_steering_datum([4, 5, 6], cb_ids, num_slots=2)

    targets = [torch.randn(2, 6), torch.randn(2, 6)]
    calls: list[bool] = []

    def fake_site_loss(engine, head, site, *, adapter_id, init_block, z_kb, kb_valid, w_kb, basis_module,
                       apply_dropout, backward=False, scale=1.0):
        assert z_kb.ndim == 3 and z_kb.shape[0] == 1
        assert kb_valid.ndim == 2 and kb_valid.shape == (1, z_kb.shape[1])
        assert w_kb.ndim == 2 and w_kb.shape == (1, z_kb.shape[1])
        calls.append(bool(backward))
        t = targets[site['idx']].unsqueeze(0)
        loss = (z_kb - t).pow(2).mean()
        if backward:
            (loss * scale).backward()
        return float(loss.detach().item())

    batch_sites = [
        {'site': {'idx': 0}, 'init_block': None},
        {'site': {'idx': 1}, 'init_block': None},
    ]
    student_fn = tikb.make_site_loss_student_fn(
        batch_sites, engine=None, head=None, adapter_id='a', site_loss_fn=fake_site_loss,  # type: ignore[arg-type]
    )
    custom_loss = make_tinker_steering_loss_fn(cb, student_fn)

    lp0 = torch.randn(4, 5, dtype=torch.float32)
    lp1 = torch.randn(4, 5, dtype=torch.float32)

    class _FakeForwardResult:
        def __init__(self, tensors):
            self.loss_fn_outputs = [{'logprobs': tinker.TensorData.from_torch(t)} for t in tensors]

    res = tinker.TrainingClient._compute_custom_loss([d0, d1], custom_loss, _FakeForwardResult([lp0, lp1]))

    # First 2 calls are training (backward=True), next 2 calls are shuffled-z ablation (backward=False)!
    assert calls == [True, True, False, False]

    # Exact finite-difference check on Tinker surrogate gradient (-weights == dLoss/dLogprobs)
    w0 = res.data[0].loss_fn_inputs['weights']
    w0_t = w0.to_torch() if hasattr(w0, 'to_torch') else torch.as_tensor(w0)
    eps = 1e-3
    lp0_p = lp0.clone()
    lp0_p[2, 2] += eps
    lp0_m = lp0.clone()
    lp0_m[2, 2] -= eps
    with torch.no_grad():
        loss_p, _ = custom_loss([d0, d1], [lp0_p, lp1])
        loss_m, _ = custom_loss([d0, d1], [lp0_m, lp1])
    fd = float((loss_p - loss_m).item()) / (2.0 * eps)
    assert float(-w0_t[2, 2].item()) == pytest.approx(fd, rel=2e-2, abs=1e-3)
    assert cb.weight.grad is not None and cb.weight.grad.abs().sum().item() > 0.0


def test_intellect4_top_p_defaults_and_serving_cost_shaping(tmp_path: Path):
    import eval_public_10x_benchmark as eval_bench
    import serve_tinker_openai as sto

    # 1. serve_tinker_openai defaults --top-p to 0.95 (INTELLECT-4 Sec. 5 anti-repetition-loop default).
    parsed = sto.parse_args([])
    assert parsed.top_p == pytest.approx(0.95)

    # 2. eval_public_10x_benchmark forwards --executor-top-p 0.95 when temperature > 0, omits when greedy (0.0).
    cmd_greedy = eval_bench.build_evolve_eval_command(
        node_bin='node',
        work_domain=tmp_path,
        tasks_path=tmp_path / 'tasks.json',
        out_dir=tmp_path / 'out',
        executor_temperature=0.0,
    )
    assert '--executor-top-p' not in cmd_greedy

    cmd_sampled = eval_bench.build_evolve_eval_command(
        node_bin='node',
        work_domain=tmp_path,
        tasks_path=tmp_path / 'tasks.json',
        out_dir=tmp_path / 'out',
        executor_temperature=0.2,
    )
    assert '--executor-top-p' in cmd_sampled
    assert cmd_sampled[cmd_sampled.index('--executor-top-p') + 1] == '0.95'

    # 3. Serving-cost token accounting (`n_out + 0.5 * n_new_in`) differentiates equal-output passes in mixed groups,
    #    while remaining strictly zeroed on all-pass groups.
    mixed = [
        {'passed': True, 'timed_out': False, 'reward': 1.0, 'completion_tokens': 500, 'new_input_tokens': 200, 'model_calls': 4},
        {'passed': True, 'timed_out': False, 'reward': 1.0, 'completion_tokens': 500, 'new_input_tokens': 4000, 'model_calls': 4},
        {'passed': False, 'timed_out': False, 'reward': 0.0, 'completion_tokens': 1000, 'new_input_tokens': 4000, 'model_calls': 8},
    ]
    shaped = apply_tinker_reward_shaping(mixed, concise_pass_bonus=0.05)
    assert shaped[0]['concise_pass_bonus'] == pytest.approx(0.05)
    assert shaped[1]['concise_pass_bonus'] == pytest.approx(0.0)
    assert shaped[2]['concise_pass_bonus'] == pytest.approx(0.0)

    all_pass = [
        {'passed': True, 'timed_out': False, 'reward': 1.0, 'completion_tokens': 500, 'new_input_tokens': 200, 'model_calls': 4},
        {'passed': True, 'timed_out': False, 'reward': 1.0, 'completion_tokens': 500, 'new_input_tokens': 4000, 'model_calls': 4},
    ]
    shaped_ap = apply_tinker_reward_shaping(all_pass, concise_pass_bonus=0.05)
    assert shaped_ap[0]['concise_pass_bonus'] == pytest.approx(0.0)
    assert shaped_ap[1]['concise_pass_bonus'] == pytest.approx(0.0)


def test_intellect4_sft_chain_builder_masks_recoverable_malformed_turns():
    import build_evolve_lfm3_sft_chains as bsc

    def _turn(idx: int, *, bad_args: bool = False, finish: str = 'stop', prev_tool_err: str | None = None):
        msgs = [{'role': 'user', 'content': 'solve'}]
        if prev_tool_err is not None:
            msgs.append({'role': 'tool', 'content': prev_tool_err})
        return {
            'turn_index': idx,
            'prompt_token_ids': [1, 2, 3 + idx],
            'completion_token_ids': [10 + idx, 11 + idx],
            'finish_reason': finish,
            'messages': msgs,
            'target': {
                'role': 'assistant',
                'tool_calls': [{'function': {'name': 'run', 'arguments': '{bad json' if bad_args else '{"ok": 1}'}}],
            },
        }

    # Episode with 2 recoverable malformed non-final turns + clean final turn -> masks the 2 bad turns, keeps 2 good turns.
    mask_stats: dict[str, int] = {}
    rec_ok = {
        'passed': True,
        'turns': [
            _turn(0, bad_args=True),
            _turn(1, prev_tool_err='Tool error: invalid json arguments'),
            _turn(2, finish='length'),
            _turn(3),
        ],
    }
    rows = bsc._episode_rows_from_rollout(
        rec_ok,
        tok=None,
        vocab_size=100,
        allow_exact_ids=True,
        max_seq_len=128,
        max_masked_malformed_turns=3,
        mask_stats=mask_stats,
    )
    assert [r['index'] for r in rows] == [1, 3]
    assert mask_stats['masked_malformed_turns'] == 2
    assert mask_stats.get('dropped_malformed', 0) == 0

    # Episode whose FINAL turn is truncated/malformed -> dropped whole.
    drop_stats: dict[str, int] = {}
    rec_bad_final = {'passed': True, 'turns': [_turn(0), _turn(1, finish='length')]}
    assert (
        bsc._episode_rows_from_rollout(
            rec_bad_final,
            tok=None,
            vocab_size=100,
            allow_exact_ids=True,
            max_seq_len=128,
            max_masked_malformed_turns=3,
            mask_stats=drop_stats,
        )
        == []
    )
    assert drop_stats['dropped_malformed'] == 1

    # Episode with >3 malformed non-final turns -> dropped whole.
    drop_many: dict[str, int] = {}
    rec_many = {
        'passed': True,
        'turns': [_turn(0, bad_args=True), _turn(1, bad_args=True), _turn(2, bad_args=True), _turn(3, bad_args=True), _turn(4)],
    }
    assert (
        bsc._episode_rows_from_rollout(
            rec_many,
            tok=None,
            vocab_size=100,
            allow_exact_ids=True,
            max_seq_len=128,
            max_masked_malformed_turns=3,
            mask_stats=drop_many,
        )
        == []
    )
    assert drop_many['dropped_malformed'] == 1


def test_efficiency_bonus_cap_zero_disables_shortening_pressure_in_evolve_rubrics():
    for rubric in ('evolve_swe', 'evolve_architect'):
        row = {
            'outcome': 'task_success',
            'reward': 1.0,
            'initial_passed': True,
        }
        _, short_zero = score_episode_by_rubric(
            rubric,
            scored_row=row,
            model_calls=4,
            call_budget=40,
            completion_tokens=1000,
            token_budget=30000,
            efficiency_bonus_cap=0.0,
        )
        _, thorough_zero = score_episode_by_rubric(
            rubric,
            scored_row=row,
            model_calls=14,
            call_budget=40,
            completion_tokens=10000,
            token_budget=30000,
            efficiency_bonus_cap=0.0,
        )
        assert short_zero.components['efficiency'] == pytest.approx(0.0)
        assert thorough_zero.components['efficiency'] == pytest.approx(0.0)
        assert short_zero.reward == pytest.approx(thorough_zero.reward)

        _, short_default = score_episode_by_rubric(
            rubric,
            scored_row=row,
            model_calls=4,
            call_budget=40,
            completion_tokens=1000,
            token_budget=30000,
        )
        assert short_default.components['efficiency'] > 0.0


def test_v23_bloated_pass_penalty_token_rot_and_prompt_serving_cost():
    # 1. Failing episode with <20 turns but >=250k total_tokens triggers budget_exhaustion_penalty in mixed group,
    #    and NEVER in a 0-pass group (no reward hole).
    mixed_rot = [
        {'passed': True, 'timed_out': False, 'outcome': 'task_success', 'reward': 1.0, 'model_calls': 6, 'total_tokens': 80_000, 'turns': []},
        {'passed': False, 'timed_out': False, 'outcome': 'task_failure', 'reward': 0.0, 'model_calls': 15, 'total_tokens': 340_000, 'turns': []},
        {'passed': False, 'timed_out': False, 'outcome': 'task_failure', 'reward': 0.0, 'model_calls': 7, 'total_tokens': 90_000, 'turns': []},
    ]
    apply_tinker_reward_shaping(mixed_rot, budget_exhaustion_penalty=0.10)
    assert mixed_rot[1]['reward'] == pytest.approx(-0.10)
    assert mixed_rot[2]['reward'] == pytest.approx(0.0)

    zero_pass_rot = [
        {'passed': False, 'timed_out': False, 'outcome': 'task_failure', 'reward': 0.0, 'model_calls': 15, 'total_tokens': 340_000, 'turns': []},
        {'passed': False, 'timed_out': False, 'outcome': 'task_failure', 'reward': 0.0, 'model_calls': 7, 'total_tokens': 90_000, 'turns': []},
    ]
    apply_tinker_reward_shaping(zero_pass_rot, budget_exhaustion_penalty=0.10)
    assert [e['reward'] for e in zero_pass_rot] == [0.0, 0.0]

    # 2. Mixed group bloated_pass_penalty: crisp pass beats bloated pass, bloated pass stays >= 0.85 >> fail.
    mixed_bloat = [
        {'passed': True, 'timed_out': False, 'rubric_kind': 'evolve_swe', 'reward': 1.0, 'model_calls': 6, 'prompt_tokens': 60_000, 'completion_tokens': 2_000, 'total_tokens': 62_000, 'turns': []},
        {'passed': True, 'timed_out': False, 'rubric_kind': 'evolve_swe', 'reward': 1.0, 'model_calls': 28, 'prompt_tokens': 460_000, 'completion_tokens': 2_000, 'total_tokens': 462_000, 'turns': []},
        {'passed': False, 'timed_out': False, 'rubric_kind': 'evolve_swe', 'reward': 0.4, 'model_calls': 8, 'total_tokens': 90_000, 'turns': []},
    ]
    apply_tinker_reward_shaping(mixed_bloat, concise_pass_bonus=0.05, bloated_pass_penalty=0.08)
    assert mixed_bloat[0]['concise_pass_bonus'] == pytest.approx(0.05)
    assert mixed_bloat[1]['concise_pass_bonus'] == pytest.approx(0.0)
    assert mixed_bloat[1]['bloated_pass_penalty'] > 0.05
    assert mixed_bloat[0]['reward'] > mixed_bloat[1]['reward'] >= 0.85 > mixed_bloat[2]['reward']

    # 3. All-pass group: all-crisp stays flat [1.0, 1.0]; all-bloated stays flat [1.0, 1.0];
    #    crisp-vs-bloated penalizes ONLY the bloated sibling.
    all_crisp = [
        {'passed': True, 'timed_out': False, 'rubric_kind': 'evolve_swe', 'reward': 1.0, 'model_calls': 5, 'total_tokens': 50_000, 'turns': []},
        {'passed': True, 'timed_out': False, 'rubric_kind': 'evolve_swe', 'reward': 1.0, 'model_calls': 9, 'total_tokens': 110_000, 'turns': []},
    ]
    apply_tinker_reward_shaping(all_crisp, bloated_pass_penalty=0.08)
    assert [e['reward'] for e in all_crisp] == pytest.approx([1.0, 1.0])

    all_bloated = [
        {'passed': True, 'timed_out': False, 'rubric_kind': 'evolve_swe', 'reward': 1.0, 'model_calls': 24, 'total_tokens': 380_000, 'turns': []},
        {'passed': True, 'timed_out': False, 'rubric_kind': 'evolve_swe', 'reward': 1.0, 'model_calls': 28, 'total_tokens': 450_000, 'turns': []},
    ]
    apply_tinker_reward_shaping(all_bloated, bloated_pass_penalty=0.08)
    assert [e['reward'] for e in all_bloated] == pytest.approx([1.0, 1.0])

    # Default shape_all_pass=False leaves all-pass groups flat; opt-in shape_all_pass=True penalizes ONLY the bloated sibling.
    crisp_vs_bloated_default = [
        {'passed': True, 'timed_out': False, 'rubric_kind': 'evolve_swe', 'reward': 1.0, 'model_calls': 6, 'total_tokens': 70_000, 'turns': []},
        {'passed': True, 'timed_out': False, 'rubric_kind': 'evolve_swe', 'reward': 1.0, 'model_calls': 30, 'total_tokens': 500_000, 'turns': []},
    ]
    apply_tinker_reward_shaping(crisp_vs_bloated_default, bloated_pass_penalty=0.08)
    assert [e['reward'] for e in crisp_vs_bloated_default] == pytest.approx([1.0, 1.0])

    crisp_vs_bloated = [
        {'passed': True, 'timed_out': False, 'rubric_kind': 'evolve_swe', 'reward': 1.0, 'model_calls': 6, 'total_tokens': 70_000, 'turns': []},
        {'passed': True, 'timed_out': False, 'rubric_kind': 'evolve_swe', 'reward': 1.0, 'model_calls': 30, 'total_tokens': 500_000, 'turns': []},
    ]
    apply_tinker_reward_shaping(crisp_vs_bloated, bloated_pass_penalty=0.08, shape_all_pass=True)
    assert crisp_vs_bloated[0]['reward'] == pytest.approx(1.0)
    assert crisp_vs_bloated[1]['reward'] == pytest.approx(0.92)
    assert crisp_vs_bloated[1]['bloated_pass_penalty'] == pytest.approx(0.08)

    # 4. Serving-cost prompt fallback differentiates equal-completion passes when new_input_tokens is absent.
    prompt_diff = [
        {'passed': True, 'timed_out': False, 'reward': 1.0, 'model_calls': 5, 'completion_tokens': 1_000, 'prompt_tokens': 40_000, 'turns': []},
        {'passed': True, 'timed_out': False, 'reward': 1.0, 'model_calls': 5, 'completion_tokens': 1_000, 'prompt_tokens': 240_000, 'turns': []},
        {'passed': False, 'timed_out': False, 'reward': 0.0, 'model_calls': 5, 'completion_tokens': 1_000, 'prompt_tokens': 100_000, 'turns': []},
    ]
    apply_tinker_reward_shaping(prompt_diff, concise_pass_bonus=0.05)
    assert prompt_diff[0]['concise_pass_bonus'] == pytest.approx(0.05)
    assert prompt_diff[1]['concise_pass_bonus'] == pytest.approx(0.0)

    # 5. compressOutput is tracked explicitly on IdiomaticSignals.
    sig = extract_idiomatic_signals([
        {'invocation_role': 'root', 'target': {'tool_calls': [
            {'function': {'name': 'eval', 'arguments': json.dumps({'code': 'return await compressOutput(bigLog, "summary");'})}},
        ]}},
    ])
    assert sig.compress_output_calls == 1
    assert sig.rlm_primitive_calls == 1


def test_mounted_ts_helpers_in_eval_credit_exoskeleton_leverage_bonus_only_on_pass() -> None:
    from natlang_neuralese.rl.tinker_rubrics import compute_exoskeleton_leverage_bonus

    turns = [
        {'invocation_role': 'root', 'target': {'tool_calls': [
            {'function': {'name': 'eval', 'arguments': json.dumps({'code': 'const p = await sqliteVerifier.profileSqliteDatabase(sh, "db.sqlite"); return p;'})}},
            {'function': {'name': 'eval', 'arguments': json.dumps({'code': 'return await sqliteVerifier.writeAndVerifySqlFile(env, "db.sqlite", "answer.sql", sql);'})}},
        ]}},
    ]
    sig = extract_idiomatic_signals(turns)
    assert sig.natlang_eval_calls == 2
    assert sig.mounted_proc_calls == 2
    pass_bonus = compute_exoskeleton_leverage_bonus(sig, passed=True, timed_out=False, cap=0.04)
    fail_bonus = compute_exoskeleton_leverage_bonus(sig, passed=False, timed_out=False, cap=0.04)
    assert pass_bonus == pytest.approx(0.02)
    assert fail_bonus == pytest.approx(0.0)


def test_load_tinker_renderer_resolves_frontier_models() -> None:
    import sys
    from pathlib import Path

    scripts_dir = str(Path(__file__).resolve().parents[2] / 'scripts' / 'neuralese_data')
    if scripts_dir not in sys.path:
        sys.path.insert(0, scripts_dir)
    from score_decision_teacher import load_tinker_renderer_and_tokenizer

    class _DummyClient:
        def get_tokenizer(self):
            raise AssertionError('should resolve native tml_renderer before fallback')

    for model_name, expected_cls in (
        ('Qwen/Qwen3.5-397B-A17B', 'Qwen35'),
        ('Qwen/Qwen3.6-35B-A3B', 'Qwen35'),
        ('Qwen/Qwen3.8-27B', 'Qwen38'),
        ('moonshotai/Kimi-K3.1-Pro', 'KimiK31Pro'),
        ('deepseek-ai/DeepSeek-V4.1-Flash', 'DeepSeekV41'),
        ('openai/gpt-oss-120b', 'GptOss'),
    ):
        renderer, tok = load_tinker_renderer_and_tokenizer(_DummyClient(), model_name)
        assert renderer is not None
        assert type(renderer).__name__ == expected_cls
        assert tok is not None


def test_completion_token_rot_bloated_pass_reanchor_and_opsd_concise_selection() -> None:
    import sys
    from pathlib import Path

    scripts_dir = str(Path(__file__).resolve().parents[2] / 'scripts' / 'neuralese_data')
    if scripts_dir not in sys.path:
        sys.path.insert(0, scripts_dir)
    import tinker_rl_loop as trl

    # 1. Failing episode with moderate turns (10) & total_tokens (160k) but massive completion_tokens (28k >= 24k)
    #    triggers budget_exhaustion_penalty in mixed group, never in 0-pass group.
    mixed_ctok_rot = [
        {'passed': True, 'timed_out': False, 'outcome': 'task_success', 'reward': 1.0, 'model_calls': 6, 'completion_tokens': 1_500, 'total_tokens': 70_000, 'turns': []},
        {'passed': False, 'timed_out': False, 'outcome': 'task_failure', 'reward': 0.0, 'model_calls': 10, 'completion_tokens': 28_000, 'total_tokens': 160_000, 'turns': []},
        {'passed': False, 'timed_out': False, 'outcome': 'task_failure', 'reward': 0.0, 'model_calls': 7, 'completion_tokens': 2_500, 'total_tokens': 80_000, 'turns': []},
    ]
    apply_tinker_reward_shaping(mixed_ctok_rot, budget_exhaustion_penalty=0.10)
    assert mixed_ctok_rot[1]['reward'] == pytest.approx(-0.10)
    assert mixed_ctok_rot[2]['reward'] == pytest.approx(0.0)

    # 2. All-pass crisp vs completion-bloated (10 turns, 22k ctok) clears all_pass_min_spread >= 0.05 when shape_all_pass=True!
    all_pass_ctok_bloat = [
        {'passed': True, 'timed_out': False, 'rubric_kind': 'evolve_swe', 'reward': 1.0, 'model_calls': 6, 'completion_tokens': 1_800, 'total_tokens': 75_000, 'turns': []},
        {'passed': True, 'timed_out': False, 'rubric_kind': 'evolve_swe', 'reward': 1.0, 'model_calls': 10, 'completion_tokens': 22_000, 'total_tokens': 170_000, 'turns': []},
    ]
    apply_tinker_reward_shaping(all_pass_ctok_bloat, bloated_pass_penalty=0.12, shape_all_pass=True)
    assert all_pass_ctok_bloat[0]['reward'] == pytest.approx(1.0)
    assert all_pass_ctok_bloat[1]['bloated_pass_penalty'] >= 0.08
    assert all_pass_ctok_bloat[1]['reward'] >= 0.85

    # 3. parse_inkling_tokens_to_oai_message(allow_bare_tool_calls=False) blocks bare tool extraction in ALL fallback paths.
    class _RaisingParser:
        def parse_tokens(self, _toks):
            raise RuntimeError('parse failed')

    class _BareTok:
        def decode(self, _toks):
            return 'return_result{"name":"return_result","args":{"status":"success","value":{"ok":true}}}'

    msg_no_tools = trl.parse_inkling_tokens_to_oai_message(
        [1, 2, 3], _RaisingParser(), _BareTok(), allow_bare_tool_calls=False
    )
    assert 'tool_calls' not in msg_no_tools
    assert 'return_result' in str(msg_no_tools.get('content') or '')

    msg_with_tools = trl.parse_inkling_tokens_to_oai_message(
        [1, 2, 3], _RaisingParser(), _BareTok(), allow_bare_tool_calls=True
    )
    assert msg_with_tools.get('tool_calls') and msg_with_tools['tool_calls'][0]['function']['name'] == 'return_result'

    # 4. extract_evolve_exact_id_turns skips reanchor_failed/skip_rl and uses clean_prompt_ids when reanchored!
    proxy_turns = [
        {
            'turn_index': 0,
            'prompt_ids': [1, 2, 3, 4],
            'clean_prompt_ids': [1, 2],
            'clean_logprobs_reanchored': True,
            'completion_ids': [10, 11],
            'sampling_logprobs': [-0.1, -0.2],
            'messages': [{'role': 'user', 'content': 'ok'}],
        },
        {
            'turn_index': 1,
            'prompt_ids': [1, 2, 3, 4],
            'clean_prompt_ids': [1, 2],
            'reanchor_failed': True,
            'skip_rl': True,
            'completion_ids': [12, 13],
            'sampling_logprobs': [-0.3, -0.4],
            'messages': [{'role': 'user', 'content': 'bad'}],
        },
    ]
    exact_t, _ = trl.extract_evolve_exact_id_turns(None, proxy_turns)
    assert len(exact_t) == 1
    assert exact_t[0]['prompt_ids'] == [1, 2]

    # 5. collect_evolve_opsd_twins prefers a concise pass (<=16 turns) over a bloated pass (22 turns) even if bloated had +0.01 reward.
    concise_turns = [{'turn_index': i, 'prompt': [{'role': 'user', 'content': f'u{i}'}], 'target': {'role': 'assistant', 'content': f'a{i}'}} for i in range(6)]
    bloated_turns = [{'turn_index': i, 'prompt': [{'role': 'user', 'content': f'u{i}'}], 'target': {'role': 'assistant', 'content': f'a{i}'}} for i in range(22)]
    twins = trl.collect_evolve_opsd_twins([
        {'task_id': 't_opsd', 'group_id': 'g1', 'rubric_kind': 'evolve_swe', 'passed': True, 'timed_out': False, 'reward': 1.03, 'attempt_id': 'att_bloated', 'total_tokens': 300_000, 'completion_tokens': 15_000, 'model_calls': 22, 'turns': bloated_turns},
        {'task_id': 't_opsd', 'group_id': 'g1', 'rubric_kind': 'evolve_swe', 'passed': True, 'timed_out': False, 'reward': 1.00, 'attempt_id': 'att_concise', 'total_tokens': 90_000, 'completion_tokens': 2_000, 'model_calls': 6, 'turns': concise_turns},
        {'task_id': 't_opsd', 'group_id': 'g1', 'rubric_kind': 'evolve_swe', 'passed': False, 'timed_out': False, 'reward': 0.0, 'attempt_id': 'att_fail', 'turns': concise_turns[:2]},
    ])
    assert len(twins) == 1
    assert twins[0]['verified_retry_attempt_id'] == 'att_concise'
    assert len(twins[0]['verified_retry_turns']) == 6


def test_peak_turn_context_measurement_avoids_false_bloat_on_static_prefix_multiturn() -> None:
    """A clean 10-turn episode with a 28k KV-cached static prompt (282k cumulative, 29k peak turn, 2k completion)
    must NOT be penalized as bloated context rot, whereas genuine single-turn context growth (90k peak turn) IS penalized.
    """
    clean_10_turns = [{'prompt_tokens': 28_000, 'completion_tokens': 200} for _ in range(10)]
    rot_6_turns = [{'prompt_tokens': 85_000, 'completion_tokens': 500} for _ in range(6)]
    mixed = [
        {
            'passed': True,
            'timed_out': False,
            'rubric_kind': 'evolve_swe',
            'reward': 1.0,
            'model_calls': 10,
            'prompt_tokens': 280_000,
            'completion_tokens': 2_000,
            'total_tokens': 282_000,
            'turns': clean_10_turns,
        },
        {
            'passed': True,
            'timed_out': False,
            'rubric_kind': 'evolve_swe',
            'reward': 1.0,
            'model_calls': 6,
            'prompt_tokens': 510_000,
            'completion_tokens': 3_000,
            'total_tokens': 513_000,
            'turns': rot_6_turns,
        },
        {
            'passed': False,
            'timed_out': False,
            'rubric_kind': 'evolve_swe',
            'outcome': 'task_failure',
            'reward': 0.0,
            'model_calls': 10,
            'prompt_tokens': 280_000,
            'completion_tokens': 2_000,
            'total_tokens': 282_000,
            'turns': clean_10_turns,
        },
        {
            'passed': False,
            'timed_out': False,
            'rubric_kind': 'evolve_swe',
            'outcome': 'task_failure',
            'reward': 0.0,
            'model_calls': 6,
            'prompt_tokens': 450_000,
            'completion_tokens': 3_000,
            'total_tokens': 453_000,
            'turns': [{'prompt_tokens': 75_000, 'completion_tokens': 500} for _ in range(6)],
        },
    ]
    apply_tinker_reward_shaping(mixed, concise_pass_bonus=0.05, bloated_pass_penalty=0.12, budget_exhaustion_penalty=0.10)
    # Clean 10-turn pass: zero bloat penalty and keeps concise_pass_bonus!
    assert mixed[0]['bloated_pass_penalty'] == pytest.approx(0.0)
    assert mixed[0]['concise_pass_bonus'] > 0.0
    # Genuinely peak-turn-bloated pass (85.5k/turn > 56k): penalized!
    assert mixed[1]['bloated_pass_penalty'] > 0.05
    # Clean 10-turn failure (28.2k/turn < 64k): NOT hit with context-rot penalty!
    assert mixed[2]['budget_exhaustion_penalty'] == pytest.approx(0.0)
    # Genuinely context-bloated failure (75.5k/turn >= 64k): penalized!
    assert mixed[3]['budget_exhaustion_penalty'] == pytest.approx(0.10)



