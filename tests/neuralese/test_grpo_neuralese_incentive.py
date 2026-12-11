"""CPU unit tests for Neuralese RL incentive alignment in `scripts/neuralese_data/grpo.py`.

Covers:
1. Fix 1A — Stratified `apply_concise_pass_bonus`:
   - Homogeneous non-Neuralese or all-Neuralese groups stay 100% identical to legacy ranking.
   - Mixed-strata groups (Neuralese-using passes + non-Neuralese passes) rank conciseness strictly
     within each stratum so extra `model_calls` from delegation never penalize Neuralese passes.
   - Single Neuralese pass + >=2 non-Neuralese passes receives the non-Neuralese stratum mean bonus
     (neutral baseline), never 0.0 against +0.05 inline bypass.
   - Single Neuralese pass + single non-Neuralese pass receives 0.0 concise penalty on both.
   - All-pass, memetic anchor, and teacher episodes stay untouched.
2. Fix 1B — Explicit `--neuralese-pass-bonus` & genuine student Neuralese telemetry:
   - CLI default `0.05`, validation in `[0.0, 0.25]`, opt-out `0.0`, startup config & `train.jsonl` logging.
   - `apply_neuralese_pass_bonus` adds `+bonus` to verified passing student episodes (`neuralese_exchanges > 0`)
     in mixed pass+fail groups AND all-pass mixed-strata groups (NL + plain passes).
   - Never fires on failing episodes, teacher episodes, memetic anchor groups, uncaptured/partially-captured
     episodes, or all-pass all-Neuralese groups.
   - End-to-end `load_group` + `student_neuralese_telemetry`: counts ONLY genuine between-call student
     exchanges (strictly excluding runtime-primed `soft-instruction` writes and teacher attempts!).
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


def _capture(prompt_len: int = 10, sample_len: int = 10, *, prompt=None, writes=None, top_p: float = 0.95):
    return {
        'prompt': list(prompt) if prompt is not None else [{'kind': 'tokens', 'token_ids': list(range(1, prompt_len + 1))}],
        'writes': list(writes) if writes is not None else [],
        'policy': {'checkpoint_sha256': 'p'},
        'sampling_law': {'temperature': 1.0, 'top_p': top_p, 'probabilities': 'post-processing-normalized'},
        'samples': [{'token_id': 10 + i, 'logp': -0.5, 'input_role': 'ordinary'} for i in range(sample_len)],
        'finish_reason': 'stop',
    }


def _plain_row(task_id: str, *, quality: float, outcome: str = 'task_success', n_calls: int = 1,
               prompt_len: int = 10, sample_len: int = 10, role: str | None = None):
    row = {
        'task_id': task_id,
        'outcome': outcome,
        'reward': {'quality': quality},
        'turns': [
            {'invocation_id': f'c{i}', 'sampling': _capture(prompt_len, sample_len)}
            for i in range(n_calls)
        ],
        'execution_graph': [
            {'kind': 'model_turn', 'node': f'c{i}#turn1', 'call_id': f'c{i}', 'inputs': []}
            for i in range(n_calls)
        ],
    }
    if role is not None:
        row['jolt_role'] = role
    return row


def _neuralese_row(task_id: str, *, quality: float, outcome: str = 'task_success',
                   extra_calls: int = 0, prompt_len: int = 10, sample_len: int = 10,
                   role: str | None = None, partial_capture: bool = False):
    """Build a rollout row with 1 genuine between-call student Neuralese exchange (producer -> consumer)."""
    prod_cap = _capture(prompt_len, sample_len, writes=[{'state_id': 's1'}])
    cons_cap = _capture(
        prompt_len, sample_len,
        prompt=[
            {'kind': 'tokens', 'token_ids': list(range(1, prompt_len + 1))},
            {'kind': 'native_state', 'id': 's1', 'source_occurrence': 'prod#w1'},
        ],
    )
    turns = [
        {'invocation_id': 'prod', **({} if partial_capture else {'sampling': prod_cap})},
        {'invocation_id': 'cons', 'sampling': cons_cap},
    ]
    graph = [
        {'kind': 'model_turn', 'node': 'prod#turn1', 'call_id': 'prod', 'inputs': []},
        {'kind': 'model_turn', 'node': 'cons#turn1', 'call_id': 'cons', 'inputs': []},
        {'kind': 'block_write', 'node': 'prod#w1', 'turn': 'prod#turn1', 'block': 's1', 'inputs': []},
        {'kind': 'block_read', 'node': 'cons#r1', 'turn': 'cons#turn1', 'block': 's1',
         'inputs': [{'node': 'prod#w1', 'block': 's1'}]},
    ]
    for i in range(extra_calls):
        cid = f'extra{i}'
        turns.append({'invocation_id': cid, 'sampling': _capture(prompt_len, sample_len)})
        graph.append({'kind': 'model_turn', 'node': f'{cid}#turn1', 'call_id': cid, 'inputs': []})
    row = {
        'task_id': task_id,
        'outcome': outcome,
        'reward': {'quality': quality},
        'turns': turns,
        'execution_graph': graph,
    }
    if role is not None:
        row['jolt_role'] = role
    return row


def _soft_instruction_only_row(task_id: str, *, quality: float = 1.0, outcome: str = 'task_success'):
    """Build a rollout row with ONLY a runtime-primed soft-instruction write (0 genuine student exchanges)."""
    src_cap = {'segments': [{'kind': 'tokens', 'token_ids': [1, 2, 3]}], 'payload_start': 1, 'payload_stop': 2}
    cap = _capture(
        10, 10,
        prompt=[
            {'kind': 'native_state', 'id': 'soft_blk', 'source_occurrence': 'root#soft'},
            {'kind': 'tokens', 'token_ids': [1, 2, 3, 4]},
        ],
    )
    return {
        'task_id': task_id,
        'outcome': outcome,
        'reward': {'quality': quality},
        'turns': [{'invocation_id': 'root', 'sampling': cap}],
        'execution_graph': [
            {'kind': 'model_turn', 'node': 'root#turn1', 'call_id': 'root', 'inputs': []},
            {'kind': 'block_write', 'node': 'root#soft', 'call_id': 'root', 'turn': '', 'block': 'soft_blk',
             'source_kind': 'soft-instruction', 'source_capture': src_cap, 'inputs': []},
            {'kind': 'block_read', 'node': 'root#read', 'turn': 'root#turn1', 'block': 'soft_blk',
             'inputs': [{'node': 'root#soft', 'block': 'soft_blk'}]},
        ],
    }


# ------------------------------------------------------------------ Fix 1A: Stratified concise pass bonus


def test_concise_pass_bonus_stratifies_mixed_neuralese_and_plain_passes():
    # 1. Two NL passes + two plain passes + one failure: each stratum ranked independently in [0, +0.05].
    eps = [
        # Plain passes: 1 call vs 2 calls
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 200, 'model_calls': 1, 'neuralese_exchanges': 0},
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 500, 'model_calls': 2, 'neuralese_exchanges': 0},
        # NL passes: 4 calls vs 8 calls (BOTH have more calls & tokens than plain passes!)
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 900, 'model_calls': 4, 'neuralese_exchanges': 2},
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 1800, 'model_calls': 8, 'neuralese_exchanges': 2},
        # Failing episode
        {'quality': 0.0, 'reward': 0.0, 'total_tokens': 300, 'model_calls': 1, 'neuralese_exchanges': 0},
    ]
    grpo.apply_concise_pass_bonus(eps, 0.05)
    assert eps[0]['reward'] == pytest.approx(1.05)   # concise plain pass
    assert eps[1]['reward'] == pytest.approx(1.00)   # verbose plain pass
    assert eps[2]['reward'] == pytest.approx(1.05)   # concise NL pass gets FULL +0.05 (not penalized vs plain!)
    assert eps[3]['reward'] == pytest.approx(1.00)   # verbose NL pass
    assert eps[4]['reward'] == pytest.approx(0.00)


def test_concise_pass_bonus_sole_neuralese_pass_gets_neutral_stratum_baseline():
    # 1 NL pass (many calls/tokens) + 2 plain passes (spread -> +0.05 and +0.00, mean +0.025) + 1 fail.
    # Sole NL pass MUST receive the plain stratum mean (+0.025), NEVER 0.0 against +0.05 inline bypass!
    eps = [
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 200, 'model_calls': 1, 'neuralese_exchanges': 0},
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 600, 'model_calls': 3, 'neuralese_exchanges': 0},
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 1500, 'model_calls': 6, 'neuralese_exchanges': 2},
        {'quality': 0.0, 'reward': 0.0, 'total_tokens': 100, 'model_calls': 1, 'neuralese_exchanges': 0},
    ]
    grpo.apply_concise_pass_bonus(eps, 0.05)
    assert eps[0]['reward'] == pytest.approx(1.05)
    assert eps[1]['reward'] == pytest.approx(1.00)
    assert eps[2]['reward'] == pytest.approx(1.025)  # neutral stratum baseline == mean(plain bonuses)
    assert eps[3]['reward'] == pytest.approx(0.00)

    # Skewed plain stratum (3 plain passes: +0.05, +0.05, +0.00 -> mean 0.03333...): sole NL pass matches exact mean!
    skewed = [
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 200, 'model_calls': 1, 'neuralese_exchanges': 0},
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 200, 'model_calls': 1, 'neuralese_exchanges': 0},
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 600, 'model_calls': 3, 'neuralese_exchanges': 0},
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 1500, 'model_calls': 6, 'neuralese_exchanges': 1},
        {'quality': 0.0, 'reward': 0.0, 'total_tokens': 100, 'model_calls': 1, 'neuralese_exchanges': 0},
    ]
    grpo.apply_concise_pass_bonus(skewed, 0.05)
    plain_mean = (skewed[0]['reward'] + skewed[1]['reward'] + skewed[2]['reward']) / 3.0
    assert skewed[3]['reward'] == pytest.approx(plain_mean)

    # 1 NL pass + 1 plain pass + 1 fail: neither stratum has internal spread -> zero cross-stratum penalty!
    one_each = [
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 200, 'model_calls': 1, 'neuralese_exchanges': 0},
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 1500, 'model_calls': 6, 'neuralese_exchanges': 2},
        {'quality': 0.0, 'reward': 0.0, 'total_tokens': 100, 'model_calls': 1, 'neuralese_exchanges': 0},
    ]
    grpo.apply_concise_pass_bonus(one_each, 0.05)
    assert [e['reward'] for e in one_each] == [1.0, 1.0, 0.0]


def test_concise_pass_bonus_identical_within_homogeneous_all_neuralese_stratum():
    # All passing episodes use Neuralese -> identical single-stratum 50/50 call+token ranking.
    all_nl = [
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 400, 'model_calls': 3, 'neuralese_exchanges': 1},
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 1200, 'model_calls': 3, 'neuralese_exchanges': 2},
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 400, 'model_calls': 7, 'neuralese_exchanges': 1},
        {'quality': 1.0, 'reward': 1.0, 'total_tokens': 1200, 'model_calls': 7, 'neuralese_exchanges': 3},
        {'quality': 0.0, 'reward': 0.0, 'total_tokens': 300, 'model_calls': 2, 'neuralese_exchanges': 1},
    ]
    grpo.apply_concise_pass_bonus(all_nl, 0.05)
    assert all_nl[0]['reward'] == pytest.approx(1.05)
    assert all_nl[1]['reward'] == pytest.approx(1.025)
    assert all_nl[2]['reward'] == pytest.approx(1.025)
    assert all_nl[3]['reward'] == pytest.approx(1.00)
    assert all_nl[4]['reward'] == pytest.approx(0.00)


# ------------------------------------------------------------------ Fix 1B: --neuralese-pass-bonus & telemetry


def test_neuralese_pass_bonus_cli_validation_and_bounds(tmp_path):
    default_args = grpo.build_parser().parse_args(['train', '--work', str(tmp_path), '--checkpoint', 'x'])
    assert default_args.neuralese_pass_bonus == pytest.approx(0.05)
    assert grpo.check_neuralese_pass_bonus(0.0) == 0.0
    assert grpo.check_neuralese_pass_bonus(0.05) == pytest.approx(0.05)
    assert grpo.check_neuralese_pass_bonus(0.25) == pytest.approx(0.25)

    for bad in (-0.01, 0.251, 1.0, float('nan'), float('inf'), True):
        with pytest.raises(ValueError, match='--neuralese-pass-bonus'):
            grpo.check_neuralese_pass_bonus(bad)

    optout_args = grpo.build_parser().parse_args([
        'train', '--work', str(tmp_path), '--checkpoint', 'x', '--neuralese-pass-bonus', '0.0',
    ])
    assert optout_args.neuralese_pass_bonus == 0.0


def test_apply_neuralese_pass_bonus_rules_and_guards():
    # 1. Mixed pass + fail group with NL pass + plain pass: NL pass gets +0.05, plain and fail untouched.
    mixed = [
        {'quality': 1.0, 'reward': 1.0, 'neuralese_exchanges': 2},
        {'quality': 1.0, 'reward': 1.0, 'neuralese_exchanges': 0},
        {'quality': 0.0, 'reward': 0.0, 'neuralese_exchanges': 3},   # failing NL NEVER gets bonus!
    ]
    stats = collections.Counter()
    assert grpo.apply_neuralese_pass_bonus(mixed, 0.05, stats=stats) == 1
    assert mixed[0]['reward'] == pytest.approx(1.05)
    assert mixed[0]['neuralese_pass_bonus'] == pytest.approx(0.05)
    assert mixed[1]['reward'] == pytest.approx(1.00)
    assert mixed[2]['reward'] == pytest.approx(0.00)
    assert stats['neuralese_pass_bonus_episodes'] == 1
    assert stats['neuralese_pass_bonus_groups'] == 1

    # 2. All-pass group with BOTH NL and non-NL passes: actively rewards NL over inline bypass!
    all_pass_mixed = [
        {'quality': 1.0, 'reward': 1.0, 'neuralese_exchanges': 1},
        {'quality': 1.0, 'reward': 1.0, 'neuralese_exchanges': 0},
        {'quality': 1.0, 'reward': 1.0, 'neuralese_exchanges': 0},
    ]
    assert grpo.apply_neuralese_pass_bonus(all_pass_mixed, 0.05) == 1
    assert [e['reward'] for e in all_pass_mixed] == pytest.approx([1.05, 1.0, 1.0])
    advs = grpo.episode_advantages(all_pass_mixed)
    assert advs is not None and advs[0] > 0.0 > advs[1] == pytest.approx(advs[2])

    # 3. All-pass group where ALL passes already use Neuralese: untouched (no artificial shift).
    all_pass_all_nl = [
        {'quality': 1.0, 'reward': 1.0, 'neuralese_exchanges': 1},
        {'quality': 1.0, 'reward': 1.0, 'neuralese_exchanges': 2},
    ]
    assert grpo.apply_neuralese_pass_bonus(all_pass_all_nl, 0.05) == 0
    assert [e['reward'] for e in all_pass_all_nl] == [1.0, 1.0]

    # 4. Teacher episodes, memetic anchor groups, and uncaptured episodes NEVER earn bonus.
    teacher_group = [
        {'quality': 1.0, 'reward': 1.0, 'neuralese_exchanges': 2, 'role': 'teacher'},
        {'quality': 0.0, 'reward': 0.0, 'neuralese_exchanges': 0, 'role': 'student'},
        {'quality': 0.0, 'reward': 0.0, 'neuralese_exchanges': 0, 'role': 'student'},
    ]
    assert grpo.apply_neuralese_pass_bonus(teacher_group, 0.05) == 0
    assert teacher_group[0]['reward'] == 1.0

    memetic_group = [
        {'quality': 1.0, 'reward': 1.0, 'neuralese_exchanges': 2, 'anchor': 0.5},
        {'quality': 0.0, 'reward': 0.0, 'neuralese_exchanges': 0, 'anchor': 0.5},
    ]
    assert grpo.apply_neuralese_pass_bonus(memetic_group, 0.05) == 0
    assert memetic_group[0]['reward'] == 1.0

    uncaptured_group = [
        {'quality': 1.0, 'reward': 1.0, 'neuralese_exchanges': 2, 'neuralese_captured': False},
        {'quality': 1.0, 'reward': 1.0, 'neuralese_exchanges': 0, 'neuralese_captured': True},
        {'quality': 0.0, 'reward': 0.0, 'neuralese_exchanges': 0, 'neuralese_captured': True},
    ]
    assert grpo.apply_neuralese_pass_bonus(uncaptured_group, 0.05) == 0
    assert uncaptured_group[0]['reward'] == 1.0

    # 5. Loopy or bloated Neuralese passes MUST NOT earn bonus over concise plain passes.
    loopy_and_bloated = [
        {'quality': 1.0, 'reward': 1.0, 'neuralese_exchanges': 2, 'model_calls': 6, 'repeated_actions': 3},
        {'quality': 1.0, 'reward': 1.0, 'neuralese_exchanges': 2, 'model_calls': 30, 'repeated_actions': 0},
        {'quality': 1.0, 'reward': 1.0, 'neuralese_exchanges': 2, 'model_calls': 8, 'repeated_actions': 0},
        {'quality': 1.0, 'reward': 1.0, 'neuralese_exchanges': 0, 'model_calls': 4, 'repeated_actions': 0},
    ]
    assert grpo.apply_neuralese_pass_bonus(loopy_and_bloated, 0.05) == 1
    assert [e['reward'] for e in loopy_and_bloated] == pytest.approx([1.0, 1.0, 1.05, 1.0])


def test_load_group_end_to_end_neuralese_incentive_and_genuine_telemetry(tmp_path):
    """End-to-end load_group verification:
    - Sole NL pass (4 calls) alongside 2 plain passes (1 call, 2 calls) and 1 fail strictly dominates even the
      fastest inline bypass (1.025 + 0.05 = 1.075 > 1.05 > 1.00 > 0.00)!
    - Runtime-primed soft-instruction writes are counted as `soft_instruction_writes` (0 genuine exchanges)
      and NEVER inflate `student_neuralese_episode_rate`, `student_neuralese_exchanges`, or earn the bonus.
    - Teacher episodes never inflate student telemetry or earn the bonus.
    """
    rows = [
        # 0: Fast plain inline bypass (1 call, 20 tok)
        _plain_row('t1', quality=1.0, n_calls=1, prompt_len=10, sample_len=10),
        # 1: Slower plain inline bypass (3 calls, 60 tok)
        _plain_row('t1', quality=1.0, n_calls=3, prompt_len=10, sample_len=10),
        # 2: Soft-instruction ONLY pass (1 call, 14 tok) -> 0 genuine student exchanges!
        _soft_instruction_only_row('t1', quality=1.0),
        # 3: Genuine student Neuralese pass (4 calls = producer + consumer + 2 extra, 80 tok) -> 1 genuine exchange
        _neuralese_row('t1', quality=1.0, extra_calls=2, prompt_len=10, sample_len=10),
        # 4: Failing student episode with 1 genuine exchange -> counted in telemetry, NEVER earns bonus
        _neuralese_row('t1', quality=0.0, outcome='semantic_mismatch', prompt_len=10, sample_len=10),
        # 5: Teacher episode with Neuralese exchange -> excluded from student telemetry and bonus
        _neuralese_row('t1', quality=1.0, role='teacher', prompt_len=10, sample_len=10),
    ]
    (tmp_path / 'rollouts.jsonl').write_text(''.join(json.dumps(r) + '\n' for r in rows), encoding='utf-8')

    args = grpo.build_parser().parse_args(['train', '--work', str(tmp_path), '--checkpoint', 'x'])
    args.top_p = 0.95
    args.guidance_leaks = 'train'
    collector = SimpleNamespace(
        groups={0: {'dir': tmp_path, 'task_id': 't1', 'versions': [0] * len(rows)}},
        args=args, states=None, generated=0, episodes=0,
    )
    stats = collections.Counter()
    _, eps, _ = grpo.load_group(collector, 0, stats)

    # Genuine exchanges: only student rows 3 and 4 have neuralese_exchanges == 1; soft-instruction row 2 has 0!
    assert [e['neuralese_exchanges'] for e in eps] == [0, 0, 0, 1, 1, 0]
    assert eps[3]['neuralese_captured'] is True

    # Student telemetry strictly separates genuine student exchanges from soft_instruction_writes and teachers.
    tel = grpo.student_neuralese_telemetry(stats)
    assert stats['student_episodes_scored'] == 5
    assert tel['student_neuralese_episodes'] == 2
    assert tel['student_neuralese_exchanges'] == 2
    assert tel['student_neuralese_episode_rate'] == pytest.approx(2 / 5)
    assert stats['neuralese_pass_bonus_episodes'] == 1
    assert stats['neuralese_pass_bonus_groups'] == 1

    # Reward ordering: genuine NL pass (row 3) strictly beats EVERY plain pass (including fastest 1-call bypass)!
    plain_rewards = [eps[0]['reward'], eps[1]['reward'], eps[2]['reward']]
    assert eps[3]['reward'] > max(plain_rewards)
    assert eps[3]['reward'] == pytest.approx(sum(plain_rewards) / len(plain_rewards) + 0.05)
    assert eps[4]['reward'] == pytest.approx(0.0)   # failing NL never earns bonus
    assert eps[5]['reward'] == pytest.approx(1.0)   # teacher never earns bonus

    # Opt-out (`--neuralese-pass-bonus 0.0`): NL pass still gets neutral concise baseline (never penalized vs plain)!
    args_off = grpo.build_parser().parse_args([
        'train', '--work', str(tmp_path), '--checkpoint', 'x', '--neuralese-pass-bonus', '0.0',
    ])
    args_off.top_p = 0.95
    args_off.guidance_leaks = 'train'
    collector_off = SimpleNamespace(
        groups={0: {'dir': tmp_path, 'task_id': 't1', 'versions': [0] * len(rows)}},
        args=args_off, states=None, generated=0, episodes=0,
    )
    stats_off = collections.Counter()
    _, eps_off, _ = grpo.load_group(collector_off, 0, stats_off)
    plain_off = [eps_off[0]['reward'], eps_off[1]['reward'], eps_off[2]['reward']]
    assert eps_off[3]['reward'] == pytest.approx(sum(plain_off) / len(plain_off))
    assert stats_off['neuralese_pass_bonus_episodes'] == 0


def test_load_group_partial_capture_never_earns_neuralese_pass_bonus(tmp_path):
    rows = [
        _plain_row('t2', quality=1.0, n_calls=1),
        _neuralese_row('t2', quality=1.0, partial_capture=True),
        _plain_row('t2', quality=0.0, outcome='semantic_mismatch', n_calls=1),
    ]
    (tmp_path / 'rollouts.jsonl').write_text(''.join(json.dumps(r) + '\n' for r in rows), encoding='utf-8')
    args = grpo.build_parser().parse_args(['train', '--work', str(tmp_path), '--checkpoint', 'x'])
    args.top_p = 0.95
    collector = SimpleNamespace(
        groups={0: {'dir': tmp_path, 'task_id': 't2', 'versions': [0, 0, 0]}},
        args=args, states=None, generated=0, episodes=0,
    )
    stats = collections.Counter()
    _, eps, _ = grpo.load_group(collector, 0, stats)
    assert eps[1]['neuralese_exchanges'] == 1
    assert eps[1]['neuralese_captured'] is False
    assert eps[1]['reward'] == pytest.approx(1.0)
    assert stats['neuralese_pass_bonus_episodes'] == 0

