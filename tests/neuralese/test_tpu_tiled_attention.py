"""Numerical and gradient parity tests for O(T) tiled causal/sliding-window attention on TPU/CPU."""
from __future__ import annotations

import pytest
import torch

from natlang_neuralese.train.lfm3_fast import _chunked_ffn, _dense_attend, _ffn_core, _sliding_window_attend, _tiled_attend


@pytest.mark.parametrize('window', [-1, 0, 19, 64])
@pytest.mark.parametrize('seq_len,q_blk,k_blk', [(67, 16, 16), (130, 32, 24), (128, 32, 32)])
@pytest.mark.parametrize('h_q,h_kv', [(4, 4), (8, 2)])
def test_tiled_attend_matches_dense_forward_and_backward_fp32(window, seq_len, q_blk, k_blk, h_q, h_kv):
    torch.manual_seed(1234 + seq_len + (0 if window < 0 else window) + h_q)
    head_dim = 16
    scale = head_dim ** -0.5

    # Multi-document packing with varying document lengths (including a 1-token document).
    cuts = [seq_len // 3, seq_len // 3 + 1, (2 * seq_len) // 3, seq_len]
    doc = torch.zeros(seq_len, dtype=torch.long)
    start = 0
    for d_id, stop in enumerate(cuts):
        doc[start:stop] = d_id
        start = stop

    q0 = torch.randn(seq_len, h_q, head_dim, dtype=torch.float32)
    k0 = torch.randn(seq_len, h_kv, head_dim, dtype=torch.float32)
    v0 = torch.randn(seq_len, h_kv, head_dim, dtype=torch.float32)
    grad_out = torch.randn(seq_len, h_q, head_dim, dtype=torch.float32)

    q_ref = q0.clone().requires_grad_(True)
    k_ref = k0.clone().requires_grad_(True)
    v_ref = v0.clone().requires_grad_(True)
    idx = torch.arange(seq_len)
    mask = (doc[:, None] == doc[None, :]) & (idx[None, :] <= idx[:, None])
    if window >= 0:
        mask = mask & ((idx[:, None] - idx[None, :]) <= window)
    out_ref = _dense_attend(q_ref, k_ref, v_ref, mask, scale)
    out_ref.backward(grad_out)

    q_t = q0.clone().requires_grad_(True)
    k_t = k0.clone().requires_grad_(True)
    v_t = v0.clone().requires_grad_(True)
    out_t = _tiled_attend(q_t, k_t, v_t, doc, window, scale, q_block=q_blk, k_block=k_blk)
    out_t.backward(grad_out)

    assert torch.allclose(out_t, out_ref, atol=1e-5, rtol=1e-5), f'fwd max diff {(out_t - out_ref).abs().max()}'
    assert torch.allclose(q_t.grad, q_ref.grad, atol=1e-4, rtol=1e-4), f'dq max diff {(q_t.grad - q_ref.grad).abs().max()}'
    assert torch.allclose(k_t.grad, k_ref.grad, atol=1e-4, rtol=1e-4), f'dk max diff {(k_t.grad - k_ref.grad).abs().max()}'
    assert torch.allclose(v_t.grad, v_ref.grad, atol=1e-4, rtol=1e-4), f'dv max diff {(v_t.grad - v_ref.grad).abs().max()}'


def test_tiled_attend_bf16_matches_dense():
    torch.manual_seed(99)
    seq_len, h_q, h_kv, head_dim = 160, 8, 2, 32
    scale = head_dim ** -0.5
    doc = torch.cat([torch.zeros(70, dtype=torch.long), torch.ones(90, dtype=torch.long)])
    q0 = torch.randn(seq_len, h_q, head_dim, dtype=torch.bfloat16)
    k0 = torch.randn(seq_len, h_kv, head_dim, dtype=torch.bfloat16)
    v0 = torch.randn(seq_len, h_kv, head_dim, dtype=torch.bfloat16)
    go = torch.randn(seq_len, h_q, head_dim, dtype=torch.bfloat16)

    q_r, k_r, v_r = q0.clone().requires_grad_(True), k0.clone().requires_grad_(True), v0.clone().requires_grad_(True)
    idx = torch.arange(seq_len)
    mask = (doc[:, None] == doc[None, :]) & (idx[None, :] <= idx[:, None]) & ((idx[:, None] - idx[None, :]) <= 48)
    out_r = _dense_attend(q_r, k_r, v_r, mask, scale)
    out_r.backward(go)

    q_t, k_t, v_t = q0.clone().requires_grad_(True), k0.clone().requires_grad_(True), v0.clone().requires_grad_(True)
    out_t = _tiled_attend(q_t, k_t, v_t, doc, 48, scale, q_block=32, k_block=32)
    out_t.backward(go)

    assert (out_t.float() - out_r.float()).abs().max().item() < 2e-2
    assert (q_t.grad.float() - q_r.grad.float()).abs().max().item() < 5e-2
    assert (k_t.grad.float() - k_r.grad.float()).abs().max().item() < 5e-2
    assert (v_t.grad.float() - v_r.grad.float()).abs().max().item() < 5e-2


@pytest.mark.parametrize('window,seq_len', [(0, 512), (255, 768), (300, 1024)])
@pytest.mark.parametrize('h_q,h_kv', [(4, 4), (8, 2)])
def test_sliding_window_attend_matches_dense_forward_and_backward(window, seq_len, h_q, h_kv):
    torch.manual_seed(777 + window + seq_len + h_q)
    head_dim = 16
    scale = head_dim ** -0.5
    cuts = [seq_len // 4, seq_len // 2 + 13, seq_len]
    doc = torch.zeros(seq_len, dtype=torch.long)
    start = 0
    for d_id, stop in enumerate(cuts):
        doc[start:stop] = d_id
        start = stop

    q0 = torch.randn(seq_len, h_q, head_dim, dtype=torch.float32)
    k0 = torch.randn(seq_len, h_kv, head_dim, dtype=torch.float32)
    v0 = torch.randn(seq_len, h_kv, head_dim, dtype=torch.float32)
    go = torch.randn(seq_len, h_q, head_dim, dtype=torch.float32)

    qr, kr, vr = q0.clone().requires_grad_(True), k0.clone().requires_grad_(True), v0.clone().requires_grad_(True)
    idx = torch.arange(seq_len)
    mask = (doc[:, None] == doc[None, :]) & (idx[None, :] <= idx[:, None]) & ((idx[:, None] - idx[None, :]) <= window)
    out_r = _dense_attend(qr, kr, vr, mask, scale)
    out_r.backward(go)

    qs, ks, vs = q0.clone().requires_grad_(True), k0.clone().requires_grad_(True), v0.clone().requires_grad_(True)
    out_s = _sliding_window_attend(qs, ks, vs, doc, window, scale)
    out_s.backward(go)

    assert torch.allclose(out_s, out_r, atol=1e-5, rtol=1e-5), f'fwd max diff {(out_s - out_r).abs().max()}'
    assert torch.allclose(qs.grad, qr.grad, atol=1e-4, rtol=1e-4)
    assert torch.allclose(ks.grad, kr.grad, atol=1e-4, rtol=1e-4)
    assert torch.allclose(vs.grad, vr.grad, atol=1e-4, rtol=1e-4)


def test_chunked_ffn_matches_ffn_core_forward_and_backward():
    torch.manual_seed(42)
    t_len, d_model, d_ff, rank = 130, 32, 64, 4
    x0 = torch.randn(t_len, d_model, dtype=torch.float32)
    ffn_norm = torch.ones(d_model, dtype=torch.float32)
    w1 = torch.randn(d_ff, d_model) * 0.1
    w3 = torch.randn(d_ff, d_model) * 0.1
    w2 = torch.randn(d_model, d_ff) * 0.1
    go = torch.randn(t_len, d_model)

    def make_adapters():
        torch.manual_seed(99)
        return (
            (torch.randn(rank, d_model) * 0.1).requires_grad_(True),
            (torch.randn(d_ff, rank) * 0.1).requires_grad_(True),
            (torch.randn(rank, d_model) * 0.1).requires_grad_(True),
            (torch.randn(d_ff, rank) * 0.1).requires_grad_(True),
            (torch.randn(rank, d_ff) * 0.1).requires_grad_(True),
            (torch.randn(d_model, rank) * 0.1).requires_grad_(True),
        )

    xr = x0.clone().requires_grad_(True)
    ar = make_adapters()
    yr = _ffn_core(xr, ffn_norm, w1, w3, w2, None, 1e-5, ar[0], ar[1], 1.0, ar[2], ar[3], 1.0, ar[4], ar[5], 1.0, 'bf16')
    yr.backward(go)

    xc = x0.clone().requires_grad_(True)
    ac = make_adapters()
    yc = _chunked_ffn(xc, ffn_norm, w1, w3, w2, None, 1e-5, ac[0], ac[1], 1.0, ac[2], ac[3], 1.0, ac[4], ac[5], 1.0, 'bf16', chunk_size=32)
    yc.backward(go)

    assert torch.allclose(yc, yr, atol=1e-5, rtol=1e-5)
    assert torch.allclose(xc.grad, xr.grad, atol=1e-4, rtol=1e-4)
    for gc, gr in zip(ac, ar):
        assert torch.allclose(gc.grad, gr.grad, atol=1e-4, rtol=1e-4)
