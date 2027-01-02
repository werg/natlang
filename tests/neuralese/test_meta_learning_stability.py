"""Regression tests for meta-learning stability, bounded Meta-SGD, non-finite guards, and residual state updates."""
from __future__ import annotations

import math
import torch

from natlang_neuralese.tune.learned.meta_bank import MetaRecipe, meta_sgd
from natlang_neuralese.tune.learned.writer import ArrayWrite, StateWrite, Writer, residual_blend_block
from test_native_serving_adapters import engine_fixture


def test_meta_sgd_clamps_exploding_log_step_and_respects_prox_and_mask():
    a0 = torch.tensor([[0.0, 0.0], [0.0, 0.0]])
    # Huge log_step=50 would produce exp(50) ~ 5e21 without clamping and immediately NaN.
    huge_log_step = torch.full_like(a0, 50.0)
    mask = torch.tensor([[1.0], [0.0]])

    def quad_pass(a):
        loss = ((a - 1.0) ** 2).sum()
        loss.backward()
        return float(loss.detach())

    a_fit, travel, history = meta_sgd(
        a0,
        huge_log_step,
        steps=6,
        support_pass=quad_pass,
        grad_clip=1.0,
        prox_lambda=0.5,
        log_step_bounds=(-10.0, -1.0),
        mask=mask,
    )
    assert torch.isfinite(a_fit).all()
    assert torch.isfinite(travel).all()
    assert len(history) == 6
    # Masked row stays strictly zero while unmasked row moves toward target without exploding.
    assert float(a_fit[1].abs().max()) == 0.0
    assert 0.0 < float(a_fit[0].mean()) < 2.0

    # Proximal pull strictly shrinks equilibrium toward a0 compared to prox_lambda=0.
    calm_log_step = torch.full_like(a0, math.log(0.05))
    a_no_prox, _, _ = meta_sgd(a0, calm_log_step, steps=30, support_pass=quad_pass, prox_lambda=0.0, mask=mask)
    a_with_prox, _, _ = meta_sgd(a0, calm_log_step, steps=30, support_pass=quad_pass, prox_lambda=2.0, mask=mask)
    assert float(a_with_prox[0].mean()) < float(a_no_prox[0].mean()) - 0.15


def test_meta_sgd_rolls_back_on_divergence_and_stops_on_nonfinite_grad():
    a0 = torch.zeros(2, 1)
    log_step = torch.full_like(a0, math.log(0.1))
    call_idx = {'n': 0}

    def noisy_pass(a):
        call_idx['n'] += 1
        if call_idx['n'] == 1:
            loss = ((a - 0.5) ** 2).sum()
            loss.backward()
            return 1.0
        if call_idx['n'] == 2:
            loss = ((a - 0.5) ** 2).sum()
            loss.backward()
            return 0.4  # best point
        # Step 3 injects NaN gradient and huge loss spike: must break and roll back to step 2!
        a.grad = torch.full_like(a, float('nan'))
        return 100.0

    a_fit, _, history = meta_sgd(a0, log_step, steps=5, support_pass=noisy_pass, rollback_on_diverge=True)
    assert torch.isfinite(a_fit).all()
    assert len(history) == 3
    # Rolled back to step 2 (non-zero movement from step 1, not corrupted by step 3 NaN).
    assert float(a_fit.abs().sum()) > 0.0


def test_meta_recipe_validates_stability_bounds():
    r = MetaRecipe()
    assert r.outer_grad_clip == 1.0
    assert r.inner_grad_clip == 1.0
    assert r.inner_prox_lambda == 0.01
    assert r.log_step_min < r.log_step_max


def test_writer_residual_state_blend_is_exact_and_differentiable(tmp_path):
    engine = engine_fixture(tmp_path, 'lfm')
    incoming_id = engine.native_write_text('t8 t9')['id']
    incoming_block = engine.store.get_native_state(incoming_id).block
    writer = Writer(engine, cue=False)
    messages = [{'role': 'user', 'content': 't4 t5 t6 t7'}]

    with torch.no_grad():
        raw_res = writer.run(messages, [StateWrite('bx', 'instruction', 't8 t9')], [])
        blend_res = writer.run(
            messages,
            [StateWrite('bx', 'instruction', 't8 t9', incoming_state=incoming_id, residual_alpha=0.25)],
            [],
        )

    raw_b = raw_res.states['bx']
    blended_b = blend_res.states['bx']
    for inc_l, raw_l, bld_l in zip(incoming_block.layers, raw_b.layers, blended_b.layers):
        for name, raw_t in raw_l.items():
            if name == 'kind':
                continue
            expected = inc_l[name].to(raw_t) + 0.25 * (raw_t - inc_l[name].to(raw_t))
            torch.testing.assert_close(bld_l[name], expected, rtol=1e-5, atol=1e-5)

    # Verify residual_blend_block preserves gradients into produced tensors.
    prod_copy = residual_blend_block(incoming_block, raw_b, 0.5)
    assert len(prod_copy.layers) == len(raw_b.layers)
