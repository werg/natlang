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
