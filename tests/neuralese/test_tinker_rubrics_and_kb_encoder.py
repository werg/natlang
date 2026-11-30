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
    TrajectoryRecorder,
    score_counterfactual_lift_rubric,
    score_delegation_steering_rubric,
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
        task_passed=False, inkling_tokens=10, inkling_token_budget=1000, worker_calls_succeeded=3, worker_calls_total=3,
    )
    assert not s_fail.passed and s_fail.reward == 0.0

    s_pass = score_delegation_steering_rubric(
        task_passed=True, inkling_tokens=250, inkling_token_budget=1000, worker_calls_succeeded=2, worker_calls_total=4,
    )
    assert s_pass.passed and s_pass.reward == pytest.approx(1.0 + 0.08 * 0.75 + 0.04 * 0.5)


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
