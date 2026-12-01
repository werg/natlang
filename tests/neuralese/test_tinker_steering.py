"""Unit tests for end-to-end differentiable Inkling (Tinker) -> LFM3 / KB Neuralese steering."""
from __future__ import annotations

import json
from pathlib import Path

import pytest
import tinker
import torch

from natlang_neuralese.compiler.tinker_steering import (
    SteeringCodebook,
    SteeringConfig,
    bank_steering_vectors,
    build_steering_datum,
    make_tinker_steering_loss_fn,
    select_codebook_token_ids,
)


def test_select_codebook_token_ids_with_inkling2_tokenizer():
    from tml_renderers.renderers import Inkling2

    tok = Inkling2().tokenizer
    codes, tids = select_codebook_token_ids(tok, 64)
    assert len(codes) == 64
    assert len(tids) == 64
    assert len(set(tids)) == 64


def test_steering_codebook_unit_rms_and_kl_uniform():
    cfg = SteeringConfig(num_slots=4, codebook_size=8, d_lfm=16, unit_rms=True, kl_uniform_weight=0.1)
    cb = SteeringCodebook(cfg)

    # Uniform logprobs -> KL(p || Uniform) == 0
    uniform_lp = torch.zeros(4, 8, requires_grad=True)
    z, probs, kl = cb(uniform_lp)
    assert z.shape == (4, 16)
    assert probs.shape == (4, 8)
    assert float(kl.item()) == pytest.approx(0.0, abs=1e-6)
    # Unit RMS per slot
    rms = z.pow(2).mean(dim=-1).sqrt()
    assert torch.allclose(rms, torch.ones(4), atol=1e-5)


def test_forward_backward_custom_exact_gradient_flow_to_tinker_logprobs_and_codebook():
    """Verify exact gradient flow through Tinker's own _compute_custom_loss into both logprobs.grad and codebook."""
    torch.manual_seed(0)
    cfg = SteeringConfig(num_slots=3, codebook_size=6, d_lfm=8, kl_uniform_weight=0.05, unit_rms=True)
    cb = SteeringCodebook(cfg)
    cb_ids = [100, 101, 102, 103, 104, 105]

    d0, pos0 = build_steering_datum([10, 11, 12], cb_ids, num_slots=3)
    d1, pos1 = build_steering_datum([20, 21, 22, 23], cb_ids, num_slots=3)
    assert pos0 == [2, 3, 4]
    assert pos1 == [3, 4, 5]
    assert d0.loss_fn_inputs['target_tokens'].shape == [5, 6]
    assert d1.loss_fn_inputs['target_tokens'].shape == [6, 6]

    # Distinct target directions per batch item so shuffled-z ablation gain is strictly positive when aligned.
    targets = [
        torch.randn(3, 8),
        torch.randn(3, 8),
    ]
    targets = [t / t.pow(2).mean(dim=-1, keepdim=True).sqrt() for t in targets]

    banked: list[dict] = []

    def student_loss_fn(batch_idx: int, z_slots: torch.Tensor) -> torch.Tensor:
        return (z_slots - targets[batch_idx]).pow(2).mean()

    custom_loss = make_tinker_steering_loss_fn(cb, student_loss_fn, on_bank_batch=banked.extend)

    # Simulate Tinker's forward_result with [seq_len, K] logprobs
    lp0 = torch.randn(5, 6, dtype=torch.float32)
    lp1 = torch.randn(6, 6, dtype=torch.float32)

    class _FakeForwardResult:
        def __init__(self, tensors):
            self.loss_fn_outputs = [
                {'logprobs': tinker.TensorData.from_torch(t)} for t in tensors
            ]

    res = tinker.TrainingClient._compute_custom_loss([d0, d1], custom_loss, _FakeForwardResult([lp0, lp1]))

    # 1. Local codebook received nonzero finite gradients.
    assert cb.weight.grad is not None
    assert torch.isfinite(cb.weight.grad).all()
    assert cb.weight.grad.abs().sum().item() > 0.0

    # 2. Tinker surrogate weights (= -dLoss/dLogprobs) are nonzero ONLY at slot_positions, and zero on prompt tokens!
    w0 = res.data[0].loss_fn_inputs['weights']
    w0_t = w0.to_torch() if hasattr(w0, 'to_torch') else torch.as_tensor(w0)
    assert w0_t.shape == (5, 6)
    assert torch.allclose(w0_t[:2], torch.zeros(2, 6), atol=1e-7)
    assert w0_t[2:].abs().sum().item() > 0.0

    # 3. Telemetry & bank callback populated cleanly from the initial call.
    assert 'steering_student_loss' in res.metrics
    assert 'steering_ablation_gain' in res.metrics
    assert len(banked) == 2
    assert banked[0]['z_slots'].shape == (3, 8)

    # 4. Finite-difference verification of Tinker surrogate weight (-dLoss/dLogprobs) on a slot entry!
    eps = 1e-3
    lp0_plus = lp0.clone()
    lp0_plus[2, 1] += eps
    lp0_minus = lp0.clone()
    lp0_minus[2, 1] -= eps
    with torch.no_grad():
        loss_p, _ = custom_loss([d0, d1], [lp0_plus, lp1])
        loss_m, _ = custom_loss([d0, d1], [lp0_minus, lp1])
    fd_grad = float((loss_p - loss_m).item()) / (2.0 * eps)
    # Remember: Tinker sends weights = -grad!
    assert float(-w0_t[2, 1].item()) == pytest.approx(fd_grad, rel=2e-2, abs=1e-3)


def test_bank_steering_vectors_filters_by_ablation_gain(tmp_path: Path):
    out = tmp_path / 'bank.jsonl'
    n = bank_steering_vectors(
        [
            {'task_id': 't1', 'z_slots': torch.ones(2, 4), 'loss': 0.2, 'ablation_gain': 0.35},
            {'task_id': 't2', 'z_slots': torch.zeros(2, 4), 'loss': 0.9, 'ablation_gain': -0.05},
        ],
        out,
        min_ablation_gain=0.1,
    )
    assert n == 1
    rows = [json.loads(line) for line in out.read_text(encoding='utf-8').splitlines()]
    assert len(rows) == 1
    assert rows[0]['task_id'] == 't1'
    assert rows[0]['ablation_gain'] == pytest.approx(0.35)


def test_steering_key_alignment_trains_key_weight_and_inkling_probs_and_marks_key_trained(tmp_path: Path):
    """Differentiable cosine + InfoNCE key loss trains BOTH codebook.key_weight and Tinker logprobs."""
    from natlang_neuralese.compiler.tinker_steering import make_steering_loss_fn

    torch.manual_seed(13)
    cfg = SteeringConfig(num_slots=3, codebook_size=6, d_lfm=8, key_dim=12, kl_uniform_weight=0.02, unit_rms=True)
    cb = SteeringCodebook(cfg)
    cb_ids = [100, 101, 102, 103, 104, 105]
    d0, _ = build_steering_datum([10, 11, 12], cb_ids, num_slots=3)
    d1, _ = build_steering_datum([20, 21, 22, 23], cb_ids, num_slots=3)

    z_targets = [torch.randn(3, 8), torch.randn(3, 8)]
    target_keys = torch.nn.functional.normalize(torch.randn(2, 12), dim=-1)

    def student_loss_fn(batch_idx: int, z_slots: torch.Tensor) -> torch.Tensor:
        return (z_slots - z_targets[batch_idx]).pow(2).mean()

    banked: list[dict] = []
    custom_loss = make_steering_loss_fn(
        cb,
        student_loss_fn,
        on_bank_batch=banked.extend,
        target_keys=target_keys,
        key_loss_weight=0.25,
        key_nce_temperature=0.1,
    )

    lp0 = torch.randn(5, 6, dtype=torch.float32)
    lp1 = torch.randn(6, 6, dtype=torch.float32)

    class _FakeForwardResult:
        def __init__(self, tensors):
            self.loss_fn_outputs = [{'logprobs': tinker.TensorData.from_torch(t)} for t in tensors]

    res = tinker.TrainingClient._compute_custom_loss([d0, d1], custom_loss, _FakeForwardResult([lp0, lp1]))

    # 1. key_weight MUST now receive nonzero finite gradients!
    assert cb.key_weight is not None and cb.key_weight.grad is not None
    assert torch.isfinite(cb.key_weight.grad).all()
    assert float(cb.key_weight.grad.abs().sum().item()) > 0.0

    # 2. Retrieval key metrics logged & banked records marked key_trained=True
    assert 'steering_key_cosine' in res.metrics
    assert 'steering_key_nce' in res.metrics
    assert len(banked) == 2
    assert all(rec['key_trained'] is True for rec in banked)

    out_path = tmp_path / 'trained-bank.jsonl'
    assert bank_steering_vectors(banked, out_path, min_ablation_gain=-1e9) == 2
    stored = [json.loads(ln) for ln in out_path.read_text(encoding='utf-8').splitlines()]
    assert all(row['key_trained'] is True for row in stored)

    # 3. Finite-difference check on Tinker surrogate weights includes key-loss gradient into Inkling logprobs!
    w0 = res.data[0].loss_fn_inputs['weights']
    w0_t = w0.to_torch() if hasattr(w0, 'to_torch') else torch.as_tensor(w0)
    eps = 1e-3
    lp0_p = lp0.clone()
    lp0_p[2, 3] += eps
    lp0_m = lp0.clone()
    lp0_m[2, 3] -= eps
    with torch.no_grad():
        loss_p, _ = custom_loss([d0, d1], [lp0_p, lp1])
        loss_m, _ = custom_loss([d0, d1], [lp0_m, lp1])
    fd_grad = float((loss_p - loss_m).item()) / (2.0 * eps)
    assert float(-w0_t[2, 3].item()) == pytest.approx(fd_grad, rel=2e-2, abs=1e-3)

    # 4. Optimizing key_weight + slot logprobs aligns pred_keys with target_keys (cosine rises, NCE drops)
    lp0_opt = lp0.clone().requires_grad_(True)
    lp1_opt = lp1.clone().requires_grad_(True)
    opt = torch.optim.Adam([cb.weight, cb.key_weight, lp0_opt, lp1_opt], lr=0.1)
    cos0 = float(res.metrics['steering_key_cosine'])
    nce0 = float(res.metrics['steering_key_nce'])
    last_m: dict[str, float] = {}
    for _ in range(30):
        opt.zero_grad()
        loss_step, last_m = custom_loss([d0, d1], [lp0_opt, lp1_opt])
        loss_step.backward()
        opt.step()
    assert last_m['steering_key_cosine'] > cos0 + 0.3
    assert last_m['steering_key_nce'] < nce0 * 0.5

    # 5. Opt-out key_loss_weight=0.0 skips key loss and marks key_trained=False
    cb_off = SteeringCodebook(cfg)
    banked_off: list[dict] = []
    loss_off = make_tinker_steering_loss_fn(
        cb_off, student_loss_fn, on_bank_batch=banked_off.extend, target_keys=target_keys, key_loss_weight=0.0,
    )
    res_off = tinker.TrainingClient._compute_custom_loss([d0, d1], loss_off, _FakeForwardResult([lp0, lp1]))
    assert cb_off.key_weight is not None and cb_off.key_weight.grad is None
    assert 'steering_key_cosine' not in res_off.metrics
    assert all(rec['key_trained'] is False for rec in banked_off)
