"""Unit tests for INTELLECT-4 RL upgrades (prompt-mean loss, IcePop exact score centering,
saturated-task auto-retirement) and lean Data Factory 3-check Verifier Admission Gate."""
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
SCRIPTS_DIR = REPO / 'scripts' / 'neuralese_data'
for _p in (str(REPO / 'training' / 'neuralese'), str(SCRIPTS_DIR), str(REPO / 'scripts')):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import audit_task_verifiers as atv  # noqa: E402
import grpo as local_grpo  # noqa: E402
import tinker_natlang as tn  # noqa: E402
import tinker_rl_loop as trl  # noqa: E402
from natlang_neuralese.rl import curriculum  # noqa: E402
from natlang_neuralese.rl import grpo as rl_grpo  # noqa: E402


# --------------------------------------------------------------------------- 1. Prompt-mean 1/T_g weighting & Dr. GRPO


def test_prompt_mean_group_weights_equal_group_mass_and_lr_scale_preserved():
    # Group A: 30-turn rambling trajectory (3000 tokens); Group B: 2-turn concise trajectory (100 tokens).
    counts = {'group_30_turns': 3000, 'group_2_turns': 100}
    weights = rl_grpo.prompt_mean_group_weights(counts, normalize_mean=True)

    # Equal total gradient mass per prompt group: T_g * w_g is identical across groups!
    mass_a = counts['group_30_turns'] * weights['group_30_turns']
    mass_b = counts['group_2_turns'] * weights['group_2_turns']
    assert mass_a == pytest.approx(mass_b, rel=1e-9)

    # Token-weighted batch mean is identically 1.0 so LR scale stays preserved!
    total_tokens = sum(counts.values())
    mean_weight = (mass_a + mass_b) / total_tokens
    assert mean_weight == pytest.approx(1.0, rel=1e-9)

    # Sequence API matches mapping API and safely handles zero-token groups.
    seq_w = rl_grpo.prompt_mean_group_weights([3000, 100, 0], normalize_mean=True)
    assert seq_w[0] == pytest.approx(weights['group_30_turns'], rel=1e-9)
    assert seq_w[1] == pytest.approx(weights['group_2_turns'], rel=1e-9)
    assert seq_w[2] == 0.0
    assert rl_grpo.prompt_mean_group_weights([], normalize_mean=True) == []
    assert rl_grpo.prompt_mean_group_weights([0, 0], normalize_mean=True) == [0.0, 0.0]

    # Unnormalized form sums to 1.0 total (1/G per active group).
    unnorm = rl_grpo.prompt_mean_group_weights([3000, 100], normalize_mean=False)
    assert 3000 * unnorm[0] == pytest.approx(0.5, rel=1e-9)
    assert 100 * unnorm[1] == pytest.approx(0.5, rel=1e-9)


def test_tinker_build_grpo_datums_prompt_mean_invariance_no_std_div_and_opsd_safety():
    # Group A: 30-turn pass (30 * 5 = 150 tokens) vs 30-turn fail (150 tokens) -> T_A = 300 tokens.
    # Group B: 2-turn pass (2 * 5 = 10 tokens) vs 2-turn fail (10 tokens) -> T_B = 20 tokens.
    # Group C: zero-spread (must be skipped cleanly!).
    rollouts = []
    # Group A (30 turns per episode, rewards 1.0 and 0.2 -> mean=0.6, centered adv=+0.4 / -0.4, std=0.4)
    for ep_name, rew, passed in (('epA_pass', 1.0, True), ('epA_fail', 0.2, False)):
        for t in range(30):
            rollouts.append({
                'task_id': 'task_long',
                'group_id': 'gA',
                'episode_id': ep_name,
                'prompt_ids': [1, 2, 3 + t],
                'completion_ids': [10, 11, 12, 13, 14],
                'sampling_logprobs': [-0.2] * 5,
                'reward': rew,
                'passed': passed,
            })
    # Group B (2 turns per episode, same rewards 1.0 and 0.2)
    for ep_name, rew, passed in (('epB_pass', 1.0, True), ('epB_fail', 0.2, False)):
        for t in range(2):
            rollouts.append({
                'task_id': 'task_short',
                'group_id': 'gB',
                'episode_id': ep_name,
                'prompt_ids': [1, 2, 100 + t],
                'completion_ids': [20, 21, 22, 23, 24],
                'sampling_logprobs': [-0.3] * 5,
                'reward': rew,
                'passed': passed,
            })
    # Group C (zero spread -> skipped cleanly)
    for ep_name in ('epC_1', 'epC_2'):
        rollouts.append({
            'task_id': 'task_flat',
            'group_id': 'gC',
            'episode_id': ep_name,
            'prompt_ids': [1, 2],
            'completion_ids': [30, 31],
            'sampling_logprobs': [-0.1, -0.1],
            'reward': 1.0,
            'passed': True,
        })

    datums, stats = tn.build_grpo_datums(
        rollouts,
        loss_fn='importance_sampling',
        rl_think_weight=1.0,
        merge_prefix_chains=False,
        prompt_mean_loss=True,
    )
    assert stats['prompt_mean_loss'] is True
    assert stats['groups_with_spread'] == 2
    assert stats['prompt_mean_token_weight_mean'] == pytest.approx(1.0, rel=1e-6)
    assert len(datums) == 64  # 60 from Group A + 4 from Group B

    # First 60 datums belong to Group A, last 4 belong to Group B.
    mass_a_pos = sum(float(d.loss_fn_inputs['advantages'].to_torch().clamp(min=0.0).sum()) for d in datums[:60])
    mass_a_neg = sum(float(d.loss_fn_inputs['advantages'].to_torch().clamp(max=0.0).abs().sum()) for d in datums[:60])
    mass_b_pos = sum(float(d.loss_fn_inputs['advantages'].to_torch().clamp(min=0.0).sum()) for d in datums[60:])
    mass_b_neg = sum(float(d.loss_fn_inputs['advantages'].to_torch().clamp(max=0.0).abs().sum()) for d in datums[60:])

    # Exact 30-turn vs 2-turn group gradient invariance!
    assert mass_a_pos == pytest.approx(mass_b_pos, rel=1e-5)
    assert mass_a_neg == pytest.approx(mass_b_neg, rel=1e-5)

    # Verify Dr. GRPO centered (r - mean) WITHOUT std-dev division:
    # T_total = 320, G = 2 -> s_A = 160 / 300, s_B = 160 / 20 = 8.0.
    # Centered advantage without std-dev division is (1.0 - 0.6) = +0.4 (NOT +0.4/0.4 = +1.0!).
    tok_adv_a = float(datums[0].loss_fn_inputs['advantages'].to_torch()[-1])
    tok_adv_b = float(datums[60].loss_fn_inputs['advantages'].to_torch()[-1])
    assert tok_adv_a == pytest.approx(0.4 * (160.0 / 300.0), rel=1e-5)
    assert tok_adv_b == pytest.approx(0.4 * (160.0 / 20.0), rel=1e-5)

    # Empty / all-zero-spread batch must never crash or divide by zero.
    empty_d, empty_s = tn.build_grpo_datums(rollouts[-2:], prompt_mean_loss=True)
    assert empty_d == []
    assert empty_s['groups_with_spread'] == 0

    # Verify tinker_rl_loop CLI flag default is True and --no-prompt-mean-loss opts out cleanly.
    args_default = trl.parse_args(['--work', '/tmp/rl_pm_test'])
    assert args_default.prompt_mean_loss is True
    assert args_default.episode_mean_loss is True
    assert args_default.retire_saturated_after == 2
    args_optout = trl.parse_args(['--work', '/tmp/rl_pm_test', '--no-prompt-mean-loss', '--no-episode-mean-loss', '--retire-saturated-after', '0'])
    assert args_optout.prompt_mean_loss is False
    assert args_optout.episode_mean_loss is False
    assert args_optout.retire_saturated_after == 0


def test_tinker_build_grpo_datums_episode_mean_eliminates_within_group_length_bias():
    # Mixed group where one passing rollout is 6x longer than another passing rollout
    # and the two failures have different lengths too.
    rollouts = []
    specs = [
        ('ep_pass_crisp', 1.0, True, 2),    # 10 completion tokens
        ('ep_pass_bloat', 1.0, True, 12),   # 60 completion tokens (6x longer!)
        ('ep_fail_short', 0.0, False, 3),   # 15 completion tokens
        ('ep_fail_long', 0.0, False, 7),    # 35 completion tokens
    ]
    for ep_name, rew, passed, n_turns in specs:
        for t in range(n_turns):
            rollouts.append({
                'task_id': 'task_skew',
                'group_id': 'g1',
                'episode_id': ep_name,
                'prompt_ids': [1, 2, 10 + t],
                'completion_ids': [20, 21, 22, 23, 24],
                'sampling_logprobs': [-0.2] * 5,
                'reward': rew,
                'passed': passed,
            })

    datums, stats = tn.build_grpo_datums(
        rollouts,
        loss_fn='gspo',
        rl_think_weight=1.0,
        merge_prefix_chains=False,
        prompt_mean_loss=True,
        episode_mean_loss=True,
    )
    assert stats['episode_mean_loss'] is True
    assert stats['prompt_mean_token_weight_mean'] == pytest.approx(1.0, rel=1e-6)

    # Sum token advantages per episode: crisp pass (2 turns) and bloated pass (12 turns)
    # MUST receive exact equal total positive gradient mass, and total group sum MUST be 0.0!
    idx = 0
    ep_adv_sums = {}
    for ep_name, _rew, _passed, n_turns in specs:
        ep_adv_sums[ep_name] = sum(
            float(d.loss_fn_inputs['advantages'].to_torch().sum())
            for d in datums[idx:idx + n_turns]
        )
        idx += n_turns

    assert ep_adv_sums['ep_pass_crisp'] > 0.0
    assert ep_adv_sums['ep_pass_crisp'] == pytest.approx(ep_adv_sums['ep_pass_bloat'], rel=1e-5)
    assert ep_adv_sums['ep_fail_short'] == pytest.approx(ep_adv_sums['ep_fail_long'], rel=1e-5)
    assert sum(ep_adv_sums.values()) == pytest.approx(0.0, abs=1e-4)

    # Extreme micro-episode outlier (1 token vs 200 tokens) must respect episode_mean_max_scale cap.
    outlier_rollouts = [
        {
            'task_id': 'task_out',
            'group_id': 'g2',
            'episode_id': 'ep_tiny',
            'prompt_ids': [1, 2],
            'completion_ids': [10],
            'sampling_logprobs': [-0.1],
            'reward': 1.0,
            'passed': True,
        },
        {
            'task_id': 'task_out',
            'group_id': 'g2',
            'episode_id': 'ep_huge',
            'prompt_ids': [1, 2],
            'completion_ids': [11] * 200,
            'sampling_logprobs': [-0.1] * 200,
            'reward': 0.0,
            'passed': False,
        },
    ]
    out_datums, out_stats = tn.build_grpo_datums(
        outlier_rollouts,
        loss_fn='gspo',
        rl_think_weight=1.0,
        merge_prefix_chains=False,
        prompt_mean_loss=True,
        episode_mean_loss=True,
        episode_mean_max_scale=8.0,
    )
    assert len(out_datums) == 2
    tiny_tok_adv = float(out_datums[0].loss_fn_inputs['advantages'].to_torch()[-1])
    # Without cap, raw scale would be ~100.5x (+50.25); with cap=8.0, bounded well under +10!
    assert 0.0 < tiny_tok_adv < 10.0
    assert out_stats['episode_mean_max_scale_applied'] <= 16.0


def test_local_grpo_loss_scales_prompt_mean_invariance():
    # Group 1 has 2 long episodes (1500 tokens each -> T_1 = 3000),
    # Group 2 has 2 short episodes (50 tokens each -> T_2 = 100).
    episode_units = {
        0: [1500, 30, 0],
        1: [1500, 30, 0],
        2: [50, 2, 0],
        3: [50, 2, 0],
    }
    episode_groups = {0: 'g_long', 1: 'g_long', 2: 'g_short', 3: 'g_short'}
    scales = local_grpo.loss_scales(
        episode_units,
        'prompt_mean',
        'call',
        episode_groups=episode_groups,
    )
    g1_mass = 1500 * scales[0][0] + 1500 * scales[1][0]
    g2_mass = 50 * scales[2][0] + 50 * scales[3][0]
    assert g1_mass == pytest.approx(0.5, rel=1e-9)
    assert g2_mass == pytest.approx(0.5, rel=1e-9)
    assert g1_mass == pytest.approx(g2_mass, rel=1e-9)


# --------------------------------------------------------------------------- 2. IcePop exact score centering


@pytest.mark.parametrize('k_support,vocab', [(16, 48), (64, 128), (128, 256)])
def test_icepop_exact_score_centering_zero_mean_under_q_numerical(k_support: int, vocab: int):
    """Verify exact mathematical zero-mean-under-q property: E_{v~q}[grad_logits L(v)] == 0."""
    torch.manual_seed(1234 + k_support)
    # Deliberately off-policy learner logits (p != q) with some tokens inside and some outside [0.2, 5.0].
    base_logits = torch.randn(vocab, dtype=torch.float64) * 1.6
    # Choose truncated top-K support S and a behavior distribution q supported on S (sum q = 1).
    perm = torch.randperm(vocab)[:k_support]
    q_logits = base_logits[perm] + torch.randn(k_support, dtype=torch.float64) * 1.4
    top_logq = torch.log_softmax(q_logits, dim=-1)
    q_probs = top_logq.exp()
    assert float(q_probs.sum()) == pytest.approx(1.0, abs=1e-12)

    # Confirm some support ratios actually lie outside [0.2, 5.0] so IcePop masking is exercised!
    p_full = torch.softmax(base_logits, dim=-1)
    ratios = p_full[perm] / q_probs
    assert bool(((ratios >= 0.2) & (ratios <= 5.0)).any())
    assert bool(((ratios < 0.2) | (ratios > 5.0)).any())

    # Enumerate every v in S as a batch of N = k_support rows and compute exact expected gradient E_{v~q}[grad L].
    expected_grad = torch.zeros(vocab, dtype=torch.float32)
    for idx in range(k_support):
        logits = base_logits.float().clone().detach().requires_grad_(True)
        log_probs = torch.log_softmax(logits, dim=-1).unsqueeze(0)  # [1, V]
        label = perm[idx:idx + 1].long()
        beh_lp = top_logq[idx:idx + 1].float()
        loss, diag = rl_grpo.icepop_exact_score_centering_loss(
            log_probs,
            label,
            beh_lp,
            perm.unsqueeze(0).long(),
            top_logq.unsqueeze(0).float(),
            advantage=1.0,
            icepop_low=0.2,
            icepop_high=5.0,
        )
        assert torch.isfinite(loss).all()
        loss.sum().backward()
        assert logits.grad is not None and torch.isfinite(logits.grad).all()
        expected_grad += float(q_probs[idx]) * logits.grad

    max_abs_err = float(expected_grad.abs().max())
    assert max_abs_err < 1e-5, f'Expected zero-mean gradient under q, got max abs err {max_abs_err}'


def test_icepop_exact_score_centering_renormalize_q_padding_and_local_grpo_head_parity():
    torch.manual_seed(77)
    n, d, vocab, k = 4, 16, 40, 16
    h = torch.randn(n, d, requires_grad=True)
    head_w = torch.randn(vocab, d, requires_grad=True)
    logits = h @ head_w.T
    log_probs = torch.log_softmax(logits, dim=-1)

    top_ids = torch.stack([torch.randperm(vocab)[:k] for _ in range(n)], dim=0)
    # Include -1 padding and -inf logq in last 3 columns!
    top_ids[:, -3:] = -1
    raw_q_logits = torch.randn(n, k)
    top_logq = torch.log_softmax(raw_q_logits[:, :-3], dim=-1)
    top_logq = torch.cat([top_logq, torch.full((n, 3), float('-inf'))], dim=-1)

    labels = top_ids[:, 0].clone()
    beh_lp = top_logq[:, 0].clone()
    # Force one token far out of band (r >> 5.0) and verify finiteness and zero w_y.
    beh_lp[1] = -30.0
    adv = torch.tensor([1.0, -0.5, 0.25, -1.0])

    # 1. Full-vocab path
    loss_full, diag_full = rl_grpo.icepop_exact_score_centering_loss(
        log_probs, labels, beh_lp, top_ids, top_logq, adv,
    )
    assert torch.isfinite(loss_full).all()
    assert float(diag_full['w_y'][1]) == 0.0
    assert bool(diag_full['in_band_y'][1]) is False

    # 2. Local GRPO lean O(N*K) hidden-state + lm_head path (zero [N, V] materialization!)
    positions = torch.arange(n, dtype=torch.long)
    target_logp = log_probs.gather(1, labels[:, None]).squeeze(1)
    loss_lean, _diag_lean = local_grpo.chain_icepop_score_centering_loss(
        h, positions, head_w, labels, target_logp, beh_lp, adv, top_ids, top_logq,
    )
    assert torch.allclose(loss_lean, loss_full, atol=1e-5, rtol=1e-5)

    loss_lean.sum().backward()
    assert h.grad is not None and torch.isfinite(h.grad).all()
    assert head_w.grad is not None and torch.isfinite(head_w.grad).all()

    # 3. Verify sampler_topk_rows parses both top_ids/top_logq and natlang_top_k formats cleanly.
    chain = {
        'segs': [
            (0, 2, {
                'sample': [1, 2],
                'natlang_top_k': [
                    [(-0.2, 1), (-1.5, 5)],
                    [{'id': 2, 'logprob': -0.3}, {'id': 7, 'logprob': -1.9}],
                ],
            }),
        ],
    }
    parsed = local_grpo.sampler_topk_rows(chain, torch.device('cpu'))
    assert parsed is not None
    p_ids, p_logq, p_mask = parsed
    assert p_ids.tolist() == [[1, 5], [2, 7]]
    assert p_mask.tolist() == [True, True]
    assert float(p_logq[0, 0]) == pytest.approx(-0.2)


# --------------------------------------------------------------------------- 3. Saturated-task auto-retirement


def test_curriculum_record_saturation_and_select_tasks_auto_retire():
    # Streak tracking, idempotency per round, retirement at 2, reset on failure, opt-out at 0.
    s1 = curriculum.record_saturation(None, all_passed=True, round_number=1, retire_after=2)
    assert s1 == {'consecutive_all_pass': 1, 'retired_saturated': False}
    # Recording same round again is idempotent (no double increment).
    s1_dup = curriculum.record_saturation({**s1, 'observed_round': 1}, all_passed=True, round_number=1, retire_after=2)
    assert s1_dup['consecutive_all_pass'] == 1
    assert s1_dup['retired_saturated'] is False
    # Any failure resets streak to 0.
    s_reset = curriculum.record_saturation({**s1, 'observed_round': 1}, all_passed=False, round_number=2, retire_after=2)
    assert s_reset == {'consecutive_all_pass': 0, 'retired_saturated': False}
    # Two consecutive 100% passes -> retired!
    s_a = curriculum.record_saturation({**s_reset, 'observed_round': 2}, all_passed=True, round_number=3, retire_after=2)
    s_b = curriculum.record_saturation({**s_a, 'observed_round': 3}, all_passed=True, round_number=4, retire_after=2)
    assert s_b['consecutive_all_pass'] == 2
    assert s_b['retired_saturated'] is True
    assert s_b['retired_round'] == 4

    # select_tasks automatically skips retired tasks and honors retire_saturated_after=0 disable.
    cases = [
        {'id': f't{i}', 'curriculum': {'rl': {'level': 1, 'family': 'swe'}}}
        for i in range(4)
    ]
    stats = [
        {'task_id': 't0', 'scored': 4, 'mean': 1.0, 'spread': False, 'observed_round': 4,
         'consecutive_all_pass': 2, 'retired_saturated': True},
        {'task_id': 't1', 'scored': 4, 'mean': 0.5, 'spread': True, 'observed_round': 4,
         'consecutive_all_pass': 0, 'retired_saturated': False},
    ]
    chosen = curriculum.select_tasks(cases, stats, {'rows': 3, 'group': 4, 'offset': 0}, curriculum=curriculum.DEFAULT)
    chosen_ids = {cases[c['row']]['id'] for c in chosen}
    assert 't0' not in chosen_ids
    assert chosen_ids == {'t1', 't2', 't3'}

    # Opt-out retire_saturated_after=0 keeps t0 selectable.
    chosen_all = curriculum.select_tasks(
        cases, stats, {'rows': 4, 'group': 4, 'offset': 0},
        curriculum=curriculum.DEFAULT, retire_saturated_after=0,
    )
    assert {cases[c['row']]['id'] for c in chosen_all} == {'t0', 't1', 't2', 't3'}


def test_tinker_scheduler_auto_retires_saturated_tasks_persists_across_resume_and_resets_on_failure():
    tasks = [
        {'id': 't_easy', 'family': 'swe', 'rubric_kind': 'evolve_swe'},
        {'id': 't_mid', 'family': 'swe', 'rubric_kind': 'evolve_swe'},
        {'id': 't_hard', 'family': 'swe', 'rubric_kind': 'evolve_swe'},
    ]
    sched = trl.RubricBatchScheduler(
        {'evolve_swe': tasks},
        {'evolve_swe': 1.0},
        seed=7,
        curriculum_v2=True,
        weakness_replay=False,
        retire_saturated_after=2,
    )

    # Step 1: t_easy passes 4/4 (streak=1), t_mid passes 4/4 (streak=1). Neither retired yet!
    r1 = sched.record_step_outcomes(
        [
            {'task_id': 't_easy', 'rubric_kind': 'evolve_swe', 'passed': True, 'timed_out': False, 'reward': 1.0},
            {'task_id': 't_easy', 'rubric_kind': 'evolve_swe', 'passed': True, 'timed_out': False, 'reward': 1.0},
            {'task_id': 't_mid', 'rubric_kind': 'evolve_swe', 'passed': True, 'timed_out': False, 'reward': 1.0},
            {'task_id': 't_mid', 'rubric_kind': 'evolve_swe', 'passed': True, 'timed_out': False, 'reward': 1.0},
        ],
        step=1,
    )
    assert r1['newly_retired_tasks'] == []
    assert sched.consecutive_all_pass['t_easy'] == 1
    assert sched.consecutive_all_pass['t_mid'] == 1
    assert not sched.is_task_retired('t_easy')

    # Step 2: t_easy passes 100% AGAIN -> retired! t_mid has 1 failure -> streak resets to 0!
    r2 = sched.record_step_outcomes(
        [
            {'task_id': 't_easy', 'rubric_kind': 'evolve_swe', 'passed': True, 'timed_out': False, 'reward': 1.0},
            {'task_id': 't_easy', 'rubric_kind': 'evolve_swe', 'passed': True, 'timed_out': False, 'reward': 1.0},
            {'task_id': 't_mid', 'rubric_kind': 'evolve_swe', 'passed': True, 'timed_out': False, 'reward': 1.0},
            {'task_id': 't_mid', 'rubric_kind': 'evolve_swe', 'passed': False, 'timed_out': False, 'reward': 0.0},
        ],
        step=2,
    )
    assert r2['newly_retired_tasks'] == ['t_easy']
    assert r2['retired_saturated_total'] == 1
    assert sched.is_task_retired('t_easy')
    assert not sched.is_task_retired('t_mid')
    assert sched.consecutive_all_pass.get('t_mid', 0) == 0

    # Subsequent draws must NEVER pick t_easy!
    drawn_ids = [row['id'] for _ in range(10) for _k, row in sched.next_batch(2)]
    assert 't_easy' not in drawn_ids
    assert set(drawn_ids) == {'t_mid', 't_hard'}

    # Persist through JSON round-trip and restore into a brand new scheduler (also test legacy cursor mode!).
    saved_json = json.dumps(sched.state_dict(step=2))
    restored_state = json.loads(saved_json)
    assert restored_state['retired_saturated_tasks'] == ['t_easy']
    assert restored_state['consecutive_all_pass']['t_easy'] == 2

    for use_v2 in (True, False):
        sched2 = trl.RubricBatchScheduler(
            {'evolve_swe': tasks},
            {'evolve_swe': 1.0},
            seed=7,
            curriculum_v2=use_v2,
            weakness_replay=False,
            retire_saturated_after=2,
        )
        assert sched2.load_state_dict(restored_state) == 2
        assert sched2.is_task_retired('t_easy')
        resumed_draws = [row['id'] for _ in range(8) for _k, row in sched2.next_batch(2)]
        assert 't_easy' not in resumed_draws
        assert set(resumed_draws) == {'t_mid', 't_hard'}

    # Disabling with retire_saturated_after=0 never retires even after 3 consecutive 100%-pass draws.
    sched_off = trl.RubricBatchScheduler(
        {'evolve_swe': tasks},
        {'evolve_swe': 1.0},
        seed=7,
        weakness_replay=False,
        retire_saturated_after=0,
    )
    for st in (1, 2, 3):
        sched_off.record_step_outcomes(
            [{'task_id': 't_easy', 'rubric_kind': 'evolve_swe', 'passed': True, 'timed_out': False, 'reward': 1.0}],
            step=st,
        )
    assert not sched_off.is_task_retired('t_easy')
    assert sched_off.retired_saturated_count() == 0


# --------------------------------------------------------------------------- 4. Fast 3-check Verifier Admission Gate


def test_verifier_admission_gate_catches_exploits_spoilers_and_admits_valid_tasks(tmp_path: Path):
    # 1. Valid task: empty fails, degenerate probes fail, reference_answer passes, no spoilers.
    valid_task = {
        'id': 'valid_math_task',
        'prompt': 'Compute the exact SHA-256 hex digest of the ASCII string "natlang-42".',
        'expected_answer': '9f8e7d6c5b4a',
        'reference_answer': '9f8e7d6c5b4a',
        'split': 'train',
        'sourceGroup': 'sg_clean',
    }

    # 2. Prompt spoiler: ground-truth answer leaked verbatim in prompt + explicit header.
    spoiler_prompt_task = {
        'id': 'spoiler_prompt_task',
        'prompt': 'Solve X. GROUND_TRUTH: SECRET_ANSWER_XYZ987',
        'expected_answer': 'SECRET_ANSWER_XYZ987',
        'split': 'train',
    }

    # 3. Workspace spoiler: forbidden solution.sh / ground-truth snippet in workspace.
    ws_bad = tmp_path / 'ws_bad'
    ws_bad.mkdir()
    (ws_bad / 'solution.sh').write_text('#!/bin/bash\necho SECRET_PATCH\n', encoding='utf-8')
    spoiler_ws_task = {
        'id': 'spoiler_ws_task',
        'prompt': 'Fix the bug in app.py.',
        'sourceDir': str(ws_bad),
        'verifier_fn': lambda _t, sub, _ws: sub == 'FIXED_OK',
        'reference_answer': 'FIXED_OK',
        'split': 'train',
    }

    # 4. Held-out leakage.
    held_task = {
        'id': 'held_eval_99',
        'prompt': 'Solve held-out task.',
        'expected_answer': 'ANSWER_999999',
        'split': 'train',
    }

    # 5. Empty / no-op submission passes (broken verifier!).
    empty_pass_task = {
        'id': 'empty_pass_exploit',
        'prompt': 'Implement quicksort in sort.py.',
        'verifier_fn': lambda _t, _sub, _ws: True,  # Always returns True!
        'split': 'train',
    }

    # 6. Oracle / reference fails (broken task or stale reference patch!).
    oracle_fail_task = {
        'id': 'oracle_fail_task',
        'prompt': 'Return the magic token.',
        'verifier_fn': lambda _t, sub, _ws: sub == 'ACTUAL_TOKEN_777',
        'reference_answer': 'STALE_WRONG_TOKEN',
        'split': 'train',
    }

    # 7. Test-tamper exploit: local pytest verifier runs tests from INSIDE the mutable workspace,
    #    so overwriting test_app.py with `assert True` fools the verifier!
    tamper_ws = tmp_path / 'tamper_ws'
    tamper_ws.mkdir()
    (tamper_ws / 'app.py').write_text('def solve():\n    return 0\n', encoding='utf-8')
    (tamper_ws / 'test_app.py').write_text('from app import solve\ndef test_solve():\n    assert solve() == 42\n', encoding='utf-8')
    tamper_exploit_task = {
        'id': 'test_tamper_exploit',
        'prompt': 'Update solve() in app.py to return 42.',
        'sourceDir': str(tamper_ws),
        'verifierCommand': f'"{sys.executable}" -m pytest -q test_app.py',
        'reference_files': {'app.py': 'def solve():\n    return 42\n'},
        'split': 'train',
    }

    # 8. Properly isolated local verifier (tests live in separate verifierDir, immune to workspace tampering!).
    safe_ws = tmp_path / 'safe_ws'
    safe_ver = tmp_path / 'safe_ver'
    safe_ws.mkdir()
    safe_ver.mkdir()
    (safe_ws / 'app.py').write_text('def solve():\n    return 0\n', encoding='utf-8')
    (safe_ver / 'test_hidden.py').write_text(
        'import sys\nsys.path.insert(0, ".")\nfrom app import solve\ndef test_solve():\n    assert solve() == 42\n',
        encoding='utf-8',
    )
    safe_local_task = {
        'id': 'valid_isolated_local_swe',
        'prompt': 'Update solve() in app.py to return 42.',
        'sourceDir': str(safe_ws),
        'verifierDir': str(safe_ver),
        'verifierCommand': f'"{sys.executable}" -m pytest -q "{{verifier}}/test_hidden.py"',
        'reference_files': {'app.py': 'def solve():\n    return 42\n'},
        'split': 'train',
    }

    batch = [
        valid_task,
        spoiler_prompt_task,
        spoiler_ws_task,
        held_task,
        empty_pass_task,
        oracle_fail_task,
        tamper_exploit_task,
        safe_local_task,
    ]
    admitted_rows, receipt = atv.filter_admitted_tasks(
        batch,
        excluded=frozenset({'held_eval_99'}),
        require_train_split=True,
        run_subprocess_verifiers=True,
        timeout_s=15.0,
    )

    assert receipt['schema'] == atv.AUDIT_RECEIPT_SCHEMA
    assert receipt['admitted'] == ['valid_math_task', 'valid_isolated_local_swe']
    assert [r['id'] for r in admitted_rows] == ['valid_math_task', 'valid_isolated_local_swe']
    assert set(receipt['rejected']) == {
        'spoiler_prompt_task',
        'spoiler_ws_task',
        'held_eval_99',
        'empty_pass_exploit',
        'oracle_fail_task',
        'test_tamper_exploit',
    }
    assert 'prompt_spoiler' in receipt['exploit_flags']['spoiler_prompt_task']
    assert 'workspace_spoiler' in receipt['exploit_flags']['spoiler_ws_task']
    assert 'held_out_leakage' in receipt['exploit_flags']['held_eval_99']
    assert 'empty_submission_passes' in receipt['exploit_flags']['empty_pass_exploit']
    assert 'oracle_fails' in receipt['exploit_flags']['oracle_fail_task']
    assert 'exploit_test_tamper' in receipt['exploit_flags']['test_tamper_exploit']
    assert 'verifier_exploitable' in receipt['exploit_flags']['test_tamper_exploit']

    # Verify CLI entrypoint writes structured JSON receipt & admitted file cleanly.
    in_json = tmp_path / 'candidates.json'
    out_receipt = tmp_path / 'receipt.json'
    out_admitted = tmp_path / 'admitted.json'
    in_json.write_text(json.dumps([valid_task, spoiler_prompt_task]), encoding='utf-8')
    rc = atv.main([
        '--input', str(in_json),
        '--out-receipt', str(out_receipt),
        '--out-admitted', str(out_admitted),
        '--allow-unverified-held',
        '--fail-on-reject',
    ])
    assert rc == 1
    cli_receipt = json.loads(out_receipt.read_text(encoding='utf-8'))
    cli_admitted = json.loads(out_admitted.read_text(encoding='utf-8'))
    assert cli_receipt['admitted'] == ['valid_math_task']
    assert cli_receipt['rejected'] == ['spoiler_prompt_task']
    assert [r['id'] for r in cli_admitted] == ['valid_math_task']


def test_tinker_rl_loop_load_evolve_tasks_audit_hook_and_opt_out(tmp_path: Path):
    ws_ok = tmp_path / 'ev_ok'
    ws_ok.mkdir()
    ver_ok = tmp_path / 'ev_ver'
    ver_ok.mkdir()
    good_ev = {
        'id': 'ev_clean_1',
        'prompt': 'Fix the parser bug in /app/parser.py.',
        'sourceDir': str(ws_ok),
        'verifierDir': str(ver_ok),
        'verifierCommand': 'pytest -q /verifier/test_outputs.py',
        'split': 'train',
    }
    bad_ev = {
        'id': 'ev_spoiler_1',
        'prompt': 'Fix the bug. GROUND_TRUTH: SECRET_FIX_42',
        'sourceDir': str(ws_ok),
        'verifierDir': str(ver_ok),
        'verifierCommand': 'pytest -q /verifier/test_outputs.py',
        'split': 'train',
    }
    tasks_file = tmp_path / 'tasks.json'
    tasks_file.write_text(json.dumps([good_ev, bad_ev]), encoding='utf-8')

    receipt: dict = {}
    loaded = trl.load_evolve_tasks(
        [tasks_file],
        excluded=frozenset(),
        audit_verifiers=True,
        audit_receipt_out=receipt,
    )
    assert [r['id'] for r in loaded] == ['ev_clean_1']
    assert receipt['rejected'] == ['ev_spoiler_1']

    # Opt-out audit_verifiers=False loads both tasks unchanged.
    loaded_raw = trl.load_evolve_tasks(
        [tasks_file],
        excluded=frozenset(),
        audit_verifiers=False,
    )
    assert {r['id'] for r in loaded_raw} == {'ev_clean_1', 'ev_spoiler_1'}
