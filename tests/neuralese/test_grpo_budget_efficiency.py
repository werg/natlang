"""CPU unit tests for GRPO budget-efficiency & reward-shaping parity across grpo.py, program_tune.py,
tinker_rubrics.py, and tinker_rl_loop.py.

Verifies that RL never rewards or overlooks call-budget exhaustion / looping while preserving concise-pass
selection and strict pass dominance:
1. Mixed-group 50/50 call + token `apply_concise_pass_bonus` (all-pass and memetic groups untouched).
2. Zero partial graded credit and explicit `-0.10` penalty for `budget_exhaustion` and `repetition` failures
   strictly below concise `semantic_mismatch` (`0.0`) in mixed groups, with zero advantage on all-exhausted groups.
3. End-to-end `grpo.load_group` recording `model_calls`, default `bounded-graded`, bonus/penalty defaults, telemetry,
   and clean opt-outs (`--concise-pass-bonus 0.0`, `--budget-exhaustion-penalty 0.0`, `--reward graded`).
4. `tinker_rubrics.apply_tinker_reward_shaping`, `score_episode_by_rubric`, and `tinker_rl_loop` parity.
"""
from __future__ import annotations

import collections
import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / 'scripts' / 'neuralese_data'))
sys.path.insert(0, str(REPO / 'training' / 'neuralese'))

import grpo  # noqa: E402
import tinker_rl_loop as trl  # noqa: E402
from natlang_neuralese.rl.tinker_rubrics import (  # noqa: E402
    RubricScore,
    apply_tinker_reward_shaping,
    score_episode_by_rubric,
)


def _capture(prompt_len: int, sample_len: int, *, top_p: float = 0.95):
    return {
        'prompt': [{'kind': 'tokens', 'token_ids': list(range(1, prompt_len + 1))}],
        'policy': {'checkpoint_sha256': 'p'},
        'sampling_law': {'temperature': 1.0, 'top_p': top_p, 'probabilities': 'post-processing-normalized'},
        'samples': [{'token_id': 10 + i, 'logp': -0.5, 'input_role': 'ordinary'} for i in range(sample_len)],
        'finish_reason': 'stop',
    }


def _rollout_row(task_id: str, *, quality: float, outcome: str, graded: float | None = None,
                 n_calls: int = 1, prompt_len: int = 10, sample_len: int = 10):
    reward: dict[str, float] = {'quality': quality}
    if graded is not None:
        reward['graded'] = graded
    return {
        'task_id': task_id,
        'outcome': outcome,
        'reward': reward,
        'turns': [
            {'invocation_id': f'c{i}', 'sampling': _capture(prompt_len, sample_len)}
            for i in range(n_calls)
        ],
    }


def test_concise_pass_bonus_blends_calls_and_tokens_50_50_in_mixed_groups():
    # Equal tokens, different call counts: faster-call pass gets full +0.05, slower-call pass gets +0.0.
    equal_tokens = [
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 1000, 'model_calls': 2},
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 1000, 'model_calls': 10},
        {'quality': 0.0, 'reward': 0.0, 'total_tokens': 500, 'model_calls': 1},
    ]
    grpo.apply_concise_pass_bonus(equal_tokens, 0.05)
    assert equal_tokens[0]['reward'] == pytest.approx(1.05)
    assert equal_tokens[1]['reward'] == pytest.approx(1.00)
    assert equal_tokens[2]['reward'] == pytest.approx(0.00)

    # Equal call counts, different tokens: fewer-token pass gets full +0.05, longer-token pass gets +0.0.
    equal_calls = [
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 200, 'model_calls': 4},
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 1000, 'model_calls': 4},
        {'quality': 0.0, 'reward': 0.2, 'total_tokens': 100, 'model_calls': 1},
    ]
    grpo.apply_concise_pass_bonus(equal_calls, 0.05)
    assert equal_calls[0]['reward'] == pytest.approx(1.05)
    assert equal_calls[1]['reward'] == pytest.approx(1.00)
    assert equal_calls[2]['reward'] == pytest.approx(0.20)

    # Both calls and tokens vary: exact 50/50 blend.
    both = [
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 200, 'model_calls': 2},    # best on both -> +0.05
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 1000, 'model_calls': 2},   # best calls, worst tok -> +0.025
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 200, 'model_calls': 10},   # worst calls, best tok -> +0.025
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 1000, 'model_calls': 10},  # worst on both -> +0.00
        {'quality': 0.0, 'reward': 0.0, 'total_tokens': 100, 'model_calls': 1},
    ]
    grpo.apply_concise_pass_bonus(both, 0.05)
    assert both[0]['reward'] == pytest.approx(1.05)
    assert both[1]['reward'] == pytest.approx(1.025)
    assert both[2]['reward'] == pytest.approx(1.025)
    assert both[3]['reward'] == pytest.approx(1.00)
    assert both[4]['reward'] == pytest.approx(0.00)

    # All-pass group with call+token spread must stay untouched (no </think> collapse).
    all_pass = [
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 200, 'model_calls': 1},
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 1000, 'model_calls': 20},
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 2000, 'model_calls': 35},
    ]
    grpo.apply_concise_pass_bonus(all_pass, 0.05)
    assert [e['reward'] for e in all_pass] == [1.0, 1.0, 1.0]

    # Memetic anchor group must stay untouched.
    memetic = [
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 200, 'model_calls': 1, 'anchor': 0.5},
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 1000, 'model_calls': 20, 'anchor': 0.5},
        {'quality': 0.0, 'reward': 0.0, 'total_tokens': 100, 'model_calls': 1, 'anchor': 0.5},
    ]
    grpo.apply_concise_pass_bonus(memetic, 0.05)
    assert [e['reward'] for e in memetic] == [1.0, 1.0, 0.0]


def test_budget_exhaustion_and_repetition_zero_graded_credit_and_penalty():
    # Zero partial graded credit on budget_exhaustion / repetition failures across every reward mode.
    for outcome in ('budget_exhaustion', 'repetition'):
        for mode in ('bounded-graded', 'graded', 'binary'):
            assert grpo.episode_training_reward(0.0, 0.9, mode=mode, outcome=outcome) == 0.0
    # Default mode is bounded-graded; concise semantic_mismatch still earns bounded partial credit.
    assert grpo.episode_training_reward(0.0, 1.0, outcome='semantic_mismatch') == pytest.approx(0.49)
    assert grpo.episode_training_reward(0.0, 0.8, mode='graded', outcome='semantic_mismatch') == pytest.approx(0.8)
    assert grpo.episode_training_reward(1.0, 0.2, outcome='task_success') == 1.0

    # Zero-pass group (no passing episode): NO budget_exhaustion_penalty (never reward fast wrong answers!).
    zero_pass_fail = [
        {'quality': 0.0, 'reward': 0.0, 'outcome': 'semantic_mismatch'},
        {'quality': 0.0, 'reward': 0.0, 'outcome': 'budget_exhaustion'},
        {'quality': 0.0, 'reward': 0.0, 'outcome': 'repetition'},
    ]
    assert grpo.apply_budget_exhaustion_penalty(zero_pass_fail, 0.10) == 0
    assert [e['reward'] for e in zero_pass_fail] == [0.0, 0.0, 0.0]
    assert grpo.episode_advantages(zero_pass_fail) is None

    # Mixed pass/fail group: budget_exhaustion & repetition penalized strictly below clean semantic_mismatch (0.0).
    mixed_pass_fail = [
        {'quality': 1.0, 'reward': 1.0, 'outcome': 'task_success'},
        {'quality': 0.0, 'reward': 0.0, 'outcome': 'semantic_mismatch'},
        {'quality': 0.0, 'reward': 0.0, 'outcome': 'budget_exhaustion'},
        {'quality': 0.0, 'reward': 0.0, 'outcome': 'repetition'},
    ]
    stats = collections.Counter()
    penalized = grpo.apply_budget_exhaustion_penalty(mixed_pass_fail, 0.10, stats=stats)
    assert penalized == 2
    assert mixed_pass_fail[0]['reward'] == pytest.approx(1.0)
    assert mixed_pass_fail[1]['reward'] == pytest.approx(0.0)
    assert mixed_pass_fail[2]['reward'] == pytest.approx(-0.10)
    assert mixed_pass_fail[3]['reward'] == pytest.approx(-0.10)
    assert mixed_pass_fail[2]['budget_exhaustion_penalty'] == pytest.approx(0.10)
    assert stats['budget_exhaustion_penalty_episodes'] == 2
    assert stats['budget_exhaustion_penalty_groups'] == 1
    advs = grpo.episode_advantages(mixed_pass_fail)
    assert advs is not None
    assert advs[0] > 0.0 > advs[1] > advs[2] == pytest.approx(advs[3])

    # All-exhausted group (including mix of budget_exhaustion + repetition): NO penalty, zero advantage!
    all_exhausted = [
        {'quality': 0.0, 'reward': 0.0, 'outcome': 'budget_exhaustion'},
        {'quality': 0.0, 'reward': 0.0, 'outcome': 'repetition'},
        {'quality': 0.0, 'reward': 0.0, 'outcome': 'budget_exhaustion'},
    ]
    assert grpo.apply_budget_exhaustion_penalty(all_exhausted, 0.10) == 0
    assert [e['reward'] for e in all_exhausted] == [0.0, 0.0, 0.0]
    assert grpo.episode_advantages(all_exhausted) is None

    # Memetic anchor group: untouched.
    memetic = [
        {'quality': 0.0, 'reward': 0.0, 'outcome': 'semantic_mismatch', 'anchor': 0.5},
        {'quality': 0.0, 'reward': 0.0, 'outcome': 'budget_exhaustion', 'anchor': 0.5},
    ]
    assert grpo.apply_budget_exhaustion_penalty(memetic, 0.10) == 0
    assert [e['reward'] for e in memetic] == [0.0, 0.0]

    # Heavy action-looping failures (repeated_actions >= 4) get penalized even when terminating as semantic_mismatch.
    loopy_fail = [
        {'quality': 0.0, 'reward': 0.2, 'outcome': 'semantic_mismatch', 'repeated_actions': 6},
        {'quality': 0.0, 'reward': 0.2, 'outcome': 'semantic_mismatch', 'repeated_actions': 1},
        {'quality': 1.0, 'reward': 1.0, 'outcome': 'task_success', 'repeated_actions': 0},
    ]
    assert grpo.apply_budget_exhaustion_penalty(loopy_fail, 0.15) == 1
    assert loopy_fail[0]['reward'] == pytest.approx(0.05)
    assert loopy_fail[1]['reward'] == pytest.approx(0.2)
    assert loopy_fail[2]['reward'] == pytest.approx(1.0)


def test_load_group_defaults_and_opt_outs_end_to_end(tmp_path):
    rows = [
        # Concise pass: 2 calls, 20 tokens each -> total 40 tokens
        _rollout_row('t1', quality=1.0, outcome='task_success', graded=1.0, n_calls=2, prompt_len=10, sample_len=10),
        # Verbose pass: 6 calls, 20 tokens each -> total 120 tokens
        _rollout_row('t1', quality=1.0, outcome='task_success', graded=1.0, n_calls=6, prompt_len=10, sample_len=10),
        # Concise semantic mismatch with graded=0.8 -> bounded-graded 0.392
        _rollout_row('t1', quality=0.0, outcome='semantic_mismatch', graded=0.8, n_calls=3, prompt_len=10, sample_len=10),
        # Concise semantic mismatch with graded=0.0 -> 0.0
        _rollout_row('t1', quality=0.0, outcome='semantic_mismatch', graded=0.0, n_calls=3, prompt_len=10, sample_len=10),
        # Budget exhaustion with stale graded=0.7 -> 0.0 base - 0.10 penalty = -0.10
        _rollout_row('t1', quality=0.0, outcome='budget_exhaustion', graded=0.7, n_calls=40, prompt_len=10, sample_len=10),
    ]
    (tmp_path / 'rollouts.jsonl').write_text(''.join(json.dumps(r) + '\n' for r in rows), encoding='utf-8')

    # 1. Default CLI args (bounded-graded, concise_pass_bonus=0.05, budget_exhaustion_penalty=0.10).
    args_def = grpo.build_parser().parse_args(['train', '--work', str(tmp_path), '--checkpoint', 'x'])
    assert args_def.reward == 'bounded-graded'
    assert args_def.concise_pass_bonus == pytest.approx(0.05)
    assert args_def.budget_exhaustion_penalty == pytest.approx(0.10)

    collector = SimpleNamespace(
        groups={0: {'dir': tmp_path, 'task_id': 't1', 'versions': [0]}},
        args=args_def, states=None, generated=0, episodes=0,
    )
    stats = collections.Counter()
    _, eps, _ = grpo.load_group(collector, 0, stats)
    assert [e['model_calls'] for e in eps] == [2, 6, 3, 3, 40]
    assert eps[0]['reward'] == pytest.approx(1.05)     # concise pass
    assert eps[1]['reward'] == pytest.approx(1.00)     # verbose pass
    assert eps[2]['reward'] == pytest.approx(0.392)    # bounded-graded semantic_mismatch
    assert eps[3]['reward'] == pytest.approx(0.00)     # concise semantic_mismatch
    assert eps[4]['reward'] == pytest.approx(-0.10)    # budget_exhaustion strictly below semantic_mismatch!
    assert stats['budget_exhaustion_penalty_episodes'] == 1
    assert stats['budget_exhaustion_penalty_groups'] == 1

    # 2. Clean opt-outs restore prior behavior (--concise-pass-bonus 0.0 --budget-exhaustion-penalty 0.0 --reward graded).
    args_optout = grpo.build_parser().parse_args([
        'train', '--work', str(tmp_path), '--checkpoint', 'x',
        '--reward', 'graded', '--concise-pass-bonus', '0.0', '--budget-exhaustion-penalty', '0.0',
    ])
    collector_optout = SimpleNamespace(
        groups={0: {'dir': tmp_path, 'task_id': 't1', 'versions': [0]}},
        args=args_optout, states=None, generated=0, episodes=0,
    )
    stats_optout = collections.Counter()
    _, eps_optout, _ = grpo.load_group(collector_optout, 0, stats_optout)
    assert eps_optout[0]['reward'] == pytest.approx(1.00)
    assert eps_optout[1]['reward'] == pytest.approx(1.00)
    assert eps_optout[2]['reward'] == pytest.approx(0.80)
    assert eps_optout[3]['reward'] == pytest.approx(0.00)
    assert eps_optout[4]['reward'] == pytest.approx(0.00)
    assert stats_optout['budget_exhaustion_penalty_episodes'] == 0


def test_tinker_rubrics_budget_exhaustion_penalty_parity(tmp_path):
    # score_episode_by_rubric gives 0.0 partial credit to both budget_exhaustion and repetition.
    _, sc_be = score_episode_by_rubric(
        'natlang_grpo',
        scored_row={'outcome': 'budget_exhaustion', 'reward': {'quality': 0.0, 'graded': 0.7}},
    )
    _, sc_rep = score_episode_by_rubric(
        'natlang_grpo',
        scored_row={'outcome': 'repetition', 'reward': {'quality': 0.0, 'graded': 0.7}},
    )
    assert sc_be.reward == 0.0 and sc_be.passed is False
    assert sc_rep.reward == 0.0 and sc_rep.passed is False

    # Zero-pass group: apply_tinker_reward_shaping must NOT penalize (never manufacture positive advantage on wrong answers).
    zero_pass = [
        {
            'passed': False, 'timed_out': False, 'outcome': 'semantic_mismatch', 'reward': 0.0,
            'rubric_kind': 'natlang_grpo',
            'rubric_score': RubricScore('natlang_grpo', 0.0, False, False, {'base': 0.0, 'partial': 0.0}),
            'turns': [],
        },
        {
            'passed': False, 'timed_out': True, 'outcome': 'budget_exhaustion', 'reward': 0.0,
            'rubric_kind': 'natlang_grpo',
            'rubric_score': RubricScore('natlang_grpo', 0.0, False, True, {'base': 0.0, 'partial': 0.0}),
            'turns': [],
        },
    ]
    apply_tinker_reward_shaping(zero_pass, concise_pass_bonus=0.0, idiomatic_bonus=0.0)
    assert [e['reward'] for e in zero_pass] == [0.0, 0.0]

    # Mixed pass/fail group: apply_tinker_reward_shaping applies default 0.10 penalty even when concise/idiomatic=0.
    mixed = [
        {
            'passed': True, 'timed_out': False, 'outcome': 'task_success', 'reward': 1.0,
            'rubric_kind': 'natlang_grpo',
            'rubric_score': RubricScore('natlang_grpo', 1.0, True, False, {'base': 1.0, 'partial': 0.0}),
            'turns': [],
        },
        {
            'passed': False, 'timed_out': False, 'outcome': 'semantic_mismatch', 'reward': 0.0,
            'rubric_kind': 'natlang_grpo',
            'rubric_score': RubricScore('natlang_grpo', 0.0, False, False, {'base': 0.0, 'partial': 0.0}),
            'turns': [],
        },
        {
            'passed': False, 'timed_out': True, 'outcome': 'budget_exhaustion', 'reward': 0.0,
            'rubric_kind': 'natlang_grpo',
            'rubric_score': RubricScore('natlang_grpo', 0.0, False, True, {'base': 0.0, 'partial': 0.0}),
            'turns': [],
        },
        {
            'passed': False, 'timed_out': False, 'outcome': 'repetition', 'reward': 0.0,
            'rubric_kind': 'natlang_grpo',
            'rubric_score': RubricScore('natlang_grpo', 0.0, False, False, {'base': 0.0, 'partial': 0.0}),
            'turns': [],
        },
    ]
    apply_tinker_reward_shaping(mixed, concise_pass_bonus=0.0, idiomatic_bonus=0.0)
    assert mixed[0]['reward'] == pytest.approx(1.0)
    assert mixed[0]['budget_exhaustion_penalty'] == 0.0
    assert mixed[1]['reward'] == pytest.approx(0.0)
    assert mixed[1]['budget_exhaustion_penalty'] == 0.0
    assert mixed[2]['reward'] == pytest.approx(-0.10)
    assert mixed[2]['budget_exhaustion_penalty'] == pytest.approx(0.10)
    assert mixed[2]['rubric_score'].reward == pytest.approx(-0.10)
    assert mixed[2]['rubric_score'].components['budget_exhaustion_penalty'] == pytest.approx(0.10)
    assert mixed[3]['reward'] == pytest.approx(-0.10)
    assert mixed[3]['budget_exhaustion_penalty'] == pytest.approx(0.10)

    # All-exhausted group is untouched (no bogus spread).
    all_ex = [
        {'passed': False, 'timed_out': True, 'outcome': 'budget_exhaustion', 'reward': 0.0, 'rubric_kind': 'natlang_grpo', 'turns': []},
        {'passed': False, 'timed_out': False, 'outcome': 'repetition', 'reward': 0.0, 'rubric_kind': 'natlang_grpo', 'turns': []},
    ]
    apply_tinker_reward_shaping(all_ex)
    assert [e['reward'] for e in all_ex] == [0.0, 0.0]

    # Counterfactual lift and explicit opt-out (budget_exhaustion_penalty=0.0) are untouched.
    optout = [
        {'passed': False, 'timed_out': False, 'outcome': 'semantic_mismatch', 'reward': 0.0, 'rubric_kind': 'natlang_grpo', 'turns': []},
        {'passed': False, 'timed_out': True, 'outcome': 'budget_exhaustion', 'reward': 0.0, 'rubric_kind': 'natlang_grpo', 'turns': []},
    ]
    apply_tinker_reward_shaping(optout, budget_exhaustion_penalty=0.0)
    assert [e['reward'] for e in optout] == [0.0, 0.0]

    cf = [
        {'passed': False, 'timed_out': False, 'outcome': 'semantic_mismatch', 'reward': 0.0, 'rubric_kind': 'counterfactual_lift', 'turns': []},
        {'passed': False, 'timed_out': True, 'outcome': 'budget_exhaustion', 'reward': -0.5, 'rubric_kind': 'counterfactual_lift', 'turns': []},
    ]
    apply_tinker_reward_shaping(cf)
    assert cf[1]['reward'] == pytest.approx(-0.5)

    # Tinker CLI flag defaults and opt-outs.
    args_def = trl.parse_args(['--work', str(tmp_path)])
    assert args_def.budget_exhaustion_penalty == pytest.approx(0.10)
    args_zero = trl.parse_args(['--work', str(tmp_path), '--budget-exhaustion-penalty', '0.0'])
    assert args_zero.budget_exhaustion_penalty == 0.0
    args_flag = trl.parse_args(['--work', str(tmp_path), '--no-budget-exhaustion-penalty'])
    assert args_flag.budget_exhaustion_penalty == 0.0
