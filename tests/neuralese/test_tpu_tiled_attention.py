"""Numerical and gradient parity tests for O(T) tiled causal/sliding-window attention on TPU/CPU."""
from __future__ import annotations

import pytest
import torch

from natlang_neuralese.train.lfm3_fast import (
    _apply_pass_gather,
    _chunked_conv_in,
    _chunked_conv_tap_out,
    _chunked_ffn,
    _chunked_sliding_window_attend,
    _dense_attend,
    _ffn_core,
    _sliding_window_attend,
    _tiled_attend,
    conv_layer,
)


@pytest.mark.parametrize('window', [-1, 0, 19, 64])
@pytest.mark.parametrize('seq_len,q_blk,k_blk', [(67, 16, 16), (130, 32, 24), (128, 16, 32)])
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


@pytest.mark.parametrize('window', [0, 63, 255])
@pytest.mark.parametrize('h_q,h_kv', [(4, 4), (8, 2)])
def test_chunked_sliding_window_matches_sliding_window_forward_and_backward(window, h_q, h_kv):
    torch.manual_seed(777 + window + h_q)
    seq_len, head_dim = 1024, 16
    scale = head_dim ** -0.5
    doc = torch.zeros(seq_len, dtype=torch.long)
    # Place document boundaries both inside chunks and crossing chunk boundaries (512).
    doc[200:550] = 1
    doc[550:900] = 2
    doc[900:] = 3

    q0 = torch.randn(seq_len, h_q, head_dim, dtype=torch.float32) * 0.4
    k0 = torch.randn(seq_len, h_kv, head_dim, dtype=torch.float32) * 0.4
    v0 = torch.randn(seq_len, h_kv, head_dim, dtype=torch.float32) * 0.4
    go = torch.randn(seq_len, h_q, head_dim, dtype=torch.float32)

    qr, kr, vr = (t.clone().requires_grad_(True) for t in (q0, k0, v0))
    out_r = _sliding_window_attend(qr, kr, vr, doc, window, scale)
    out_r.backward(go)

    qc, kc, vc = (t.clone().requires_grad_(True) for t in (q0, k0, v0))
    out_c = _chunked_sliding_window_attend(qc, kc, vc, doc, window, scale, chunk_size=512)
    out_c.backward(go)

    assert torch.allclose(out_c, out_r, atol=1e-5, rtol=1e-5)
    assert torch.allclose(qc.grad, qr.grad, atol=1e-4, rtol=1e-4)
    assert torch.allclose(kc.grad, kr.grad, atol=1e-4, rtol=1e-4)
    assert torch.allclose(vc.grad, vr.grad, atol=1e-4, rtol=1e-4)


@pytest.mark.parametrize('window,seq_len,chunk_size', [(255, 1536, 1024), (300, 1536, 1024), (255, 1792, 512)])
def test_chunked_sliding_window_handles_non_chunk_multiple_lengths(window, seq_len, chunk_size):
    """Buckets like 24576, 40960, 49152, and 90112 are multiples of sw_blk (256/512) even when total % chunk_size != 0."""
    torch.manual_seed(901 + window + seq_len)
    h_q, h_kv, head_dim = 8, 2, 16
    scale = head_dim ** -0.5
    doc = torch.zeros(seq_len, dtype=torch.long)
    doc[300:900] = 1
    doc[900:1300] = 2
    doc[1300:] = 3

    q0 = torch.randn(seq_len, h_q, head_dim, dtype=torch.float32) * 0.4
    k0 = torch.randn(seq_len, h_kv, head_dim, dtype=torch.float32) * 0.4
    v0 = torch.randn(seq_len, h_kv, head_dim, dtype=torch.float32) * 0.4
    go = torch.randn(seq_len, h_q, head_dim, dtype=torch.float32)

    qr, kr, vr = (t.clone().requires_grad_(True) for t in (q0, k0, v0))
    out_r = _sliding_window_attend(qr, kr, vr, doc, window, scale)
    out_r.backward(go)

    qc, kc, vc = (t.clone().requires_grad_(True) for t in (q0, k0, v0))
    out_c = _chunked_sliding_window_attend(qc, kc, vc, doc, window, scale, chunk_size=chunk_size)
    out_c.backward(go)

    assert torch.allclose(out_c, out_r, atol=1e-5, rtol=1e-5)
    assert torch.allclose(qc.grad, qr.grad, atol=1e-4, rtol=1e-4)
    assert torch.allclose(kc.grad, kr.grad, atol=1e-4, rtol=1e-4)
    assert torch.allclose(vc.grad, vr.grad, atol=1e-4, rtol=1e-4)


@pytest.mark.parametrize('use_pass_gather', [False, True])
def test_chunked_conv_matches_conv_layer_forward_and_backward(use_pass_gather):
    torch.manual_seed(314 + int(use_pass_gather))
    t_len, d_model, d_ff, taps, rank = 130, 32, 64, 4, 4
    x0 = torch.randn(t_len, d_model, dtype=torch.float32)
    # Two packed documents: [0..70) and [70..130), crossing chunk boundaries (32, 64, 96, 128).
    pos = torch.cat([torch.arange(70), torch.arange(60)])
    op_norm = torch.ones(d_model)
    in_proj = torch.randn(3 * d_model, d_model) * 0.1
    conv_w = torch.randn(d_model, 1, taps) * 0.2
    out_proj = torch.randn(d_model, d_model) * 0.1
    ffn_norm = torch.ones(d_model)
    w1 = torch.randn(d_ff, d_model) * 0.1
    w3 = torch.randn(d_ff, d_model) * 0.1
    w2 = torch.randn(d_model, d_ff) * 0.1
    go = torch.randn(t_len, d_model)

    pass_gather = None
    pass_frozen = None
    if use_pass_gather:
        pass_gather = torch.arange(t_len, dtype=torch.long)
        # Copy producer slice [10..22) into consumer slice [80..92), half frozen, half differentiable.
        pass_gather[80:92] = torch.arange(10, 22, dtype=torch.long)
        pass_frozen = torch.zeros(t_len, dtype=torch.bool)
        pass_frozen[80:86] = True

    def make_adapters():
        torch.manual_seed(123)
        return (
            (torch.randn(rank, d_model) * 0.1).requires_grad_(True),
            (torch.randn(3 * d_model, rank) * 0.1).requires_grad_(True),
            (torch.randn(rank, d_model) * 0.1).requires_grad_(True),
            (torch.randn(d_model, rank) * 0.1).requires_grad_(True),
        )

    # Unchunked reference (CPU path in conv_layer with zero-effect FFN removed by comparing conv output directly)
    xr = x0.clone().requires_grad_(True)
    ar = make_adapters()
    yr = conv_layer(
        xr, pos, op_norm, in_proj, conv_w, out_proj, None,
        ffn_norm, w1, w3, w2, None, 1e-5,
        in_a=ar[0], in_b=ar[1], in_s=1.0, out_a=ar[2], out_b=ar[3], out_s=1.0,
        pass_gather=pass_gather, pass_frozen_full=pass_frozen,
    )
    yr.backward(go)

    # Chunked conv path + chunked FFN
    xc = x0.clone().requires_grad_(True)
    ac = make_adapters()
    bx, c = _chunked_conv_in(xc, op_norm, in_proj, 1e-5, ac[0], ac[1], 1.0, 'bf16', chunk_size=32)
    if pass_gather is not None:
        bx = _apply_pass_gather(bx, pass_gather, pass_frozen)
    y_conv = _chunked_conv_tap_out(bx, c, pos, conv_w, out_proj, None, 1e-5, ac[2], ac[3], 1.0, 'bf16', chunk_size=32)
    yc = _chunked_ffn(xc + y_conv, ffn_norm, w1, w3, w2, None, 1e-5, fp8_base='bf16', chunk_size=32)
    yc.backward(go)

    assert torch.allclose(yc, yr, atol=1e-5, rtol=1e-5)
    assert torch.allclose(xc.grad, xr.grad, atol=1e-4, rtol=1e-4)
    for gc, gr in zip(ac, ar):
        assert torch.allclose(gc.grad, gr.grad, atol=1e-4, rtol=1e-4)


def test_xl_tpu_checkpoint_cpu_offload_preserves_forward_and_backward():
    from natlang_neuralese.train.lfm3_fast import (
        _checkpoint_layer_with_cpu_offload,
        _should_offload_tpu_checkpoint,
    )

    assert not _should_offload_tpu_checkpoint('tpu', 32768)
    assert _should_offload_tpu_checkpoint('tpu', 49152)
    assert _should_offload_tpu_checkpoint('tpu', 65536)
    assert _should_offload_tpu_checkpoint('tpu', 90112)
    assert not _should_offload_tpu_checkpoint('cuda', 90112)
    assert not _should_offload_tpu_checkpoint('cpu', 90112)

    torch.manual_seed(17)
    x_ref = torch.randn(16, 32, requires_grad=True)
    w_ref = torch.randn(32, 32, requires_grad=True)
    x_off = x_ref.detach().clone().requires_grad_(True)
    w_off = w_ref.detach().clone().requires_grad_(True)

    def layer(inp, weight, scale=1.0):
        return torch.tanh(inp @ weight) * scale

    y_ref = layer(layer(x_ref, w_ref, scale=0.5), w_ref, scale=0.5)
    y_ref.sum().backward()

    h = _checkpoint_layer_with_cpu_offload(layer, x_off, (w_off,), {'scale': 0.5}, target_device=x_off.device)
    y_off = _checkpoint_layer_with_cpu_offload(layer, h, (w_off,), {'scale': 0.5}, target_device=x_off.device)
    y_off.sum().backward()

    assert torch.equal(y_off, y_ref)
    assert torch.equal(x_off.grad, x_ref.grad)
    assert torch.equal(w_off.grad, w_ref.grad)


def test_static_bucket_tokens_collapses_xl_overflow_buckets():
    from natlang_neuralese.train.lfm3_fast import static_bucket_tokens

    assert static_bucket_tokens(65536) == 65536
    # All XL sequences in (65536, 98304] share ONE compiled XLA bucket (98304) instead of
    # spawning 8 separate ~4-6 GiB host-RAM executables every 4096 tokens.
    for length in (65537, 69632, 77824, 81920, 86016, 90112, 94208, 98304):
        assert static_bucket_tokens(length) == 98304
    assert static_bucket_tokens(98305) == 131072
    assert static_bucket_tokens(131072) == 131072


@pytest.mark.parametrize('use_pass_gather', [False, True])
def test_chunked_attention_rms_rope_matches_attention_layer(use_pass_gather):
    from natlang_neuralese.train.lfm3_fast import (
        _attend,
        _chunked_attn_out,
        _chunked_attn_qkv,
        _chunked_rms,
        _chunked_rope,
        _rms,
        attention_layer,
    )

    torch.manual_seed(707 + int(use_pass_gather))
    t_len, d_model, d_ff, h_q, h_kv, head_dim, rank = 130, 32, 64, 4, 2, 8, 4
    kv_dim = h_kv * head_dim
    x0 = torch.randn(t_len, d_model, dtype=torch.float32)
    pos = torch.cat([torch.arange(70), torch.arange(60)])
    doc = torch.cat([torch.zeros(70, dtype=torch.long), torch.ones(60, dtype=torch.long)])
    angles = torch.randn(t_len, head_dim)
    cos, sin = torch.cos(angles), torch.sin(angles)

    op_norm = torch.ones(d_model)
    wq = torch.randn(d_model, d_model) * 0.1
    wk = torch.randn(kv_dim, d_model) * 0.1
    wv = torch.randn(kv_dim, d_model) * 0.1
    wo = torch.randn(d_model, d_model) * 0.1
    wg = torch.randn(h_q, d_model) * 0.1
    q_norm = torch.ones(head_dim)
    k_norm = torch.ones(head_dim)
    post_op_norm = torch.ones(d_model)
    ffn_norm = torch.ones(d_model)
    w1 = torch.randn(d_ff, d_model) * 0.1
    w3 = torch.randn(d_ff, d_model) * 0.1
    w2 = torch.randn(d_model, d_ff) * 0.1
    go = torch.randn(t_len, d_model)

    pass_gather = None
    pass_frozen = None
    if use_pass_gather:
        pass_gather = torch.arange(t_len, dtype=torch.long)
        pass_gather[80:92] = torch.arange(10, 22, dtype=torch.long)
        pass_frozen = torch.zeros(t_len, dtype=torch.bool)
        pass_frozen[80:86] = True

    def make_adapters():
        torch.manual_seed(456)
        return (
            (torch.randn(rank, d_model) * 0.1).requires_grad_(True),
            (torch.randn(d_model, rank) * 0.1).requires_grad_(True),
            (torch.randn(rank, d_model) * 0.1).requires_grad_(True),
            (torch.randn(kv_dim, rank) * 0.1).requires_grad_(True),
            (torch.randn(rank, d_model) * 0.1).requires_grad_(True),
            (torch.randn(kv_dim, rank) * 0.1).requires_grad_(True),
            (torch.randn(rank, d_model) * 0.1).requires_grad_(True),
            (torch.randn(d_model, rank) * 0.1).requires_grad_(True),
            (torch.randn(rank, d_model) * 0.1).requires_grad_(True),
            (torch.randn(h_q, rank) * 0.1).requires_grad_(True),
        )

    xr = x0.clone().requires_grad_(True)
    ar = make_adapters()
    yr = attention_layer(
        xr, cos, sin, None, 0, doc, pos, op_norm, wq, wk, wv, wo, wg, q_norm, k_norm,
        post_op_norm, ffn_norm, w1, w3, w2, None, 1e-5, head_dim, -1,
        q_a=ar[0], q_b=ar[1], q_s=1.0, k_a=ar[2], k_b=ar[3], k_s=1.0,
        v_a=ar[4], v_b=ar[5], v_s=1.0, o_a=ar[6], o_b=ar[7], o_s=1.0,
        g_a=ar[8], g_b=ar[9], g_s=1.0,
        pass_gather=pass_gather, pass_frozen_full=pass_frozen,
    )
    out_r = _rms(yr, op_norm, 1e-5)
    out_r.backward(go)

    xc = x0.clone().requires_grad_(True)
    ac = make_adapters()
    q, k, v = _chunked_attn_qkv(
        xc, op_norm, wq, wk, wv, q_norm, k_norm, 1e-5, head_dim,
        ac[0], ac[1], 1.0, ac[2], ac[3], 1.0, ac[4], ac[5], 1.0, 'bf16', chunk_size=32,
    )
    if pass_gather is not None:
        k = _apply_pass_gather(k, pass_gather, pass_frozen)
        v = _apply_pass_gather(v, pass_gather, pass_frozen)
    q = _chunked_rope(q, cos, sin, chunk_size=32)
    k = _chunked_rope(k, cos, sin, chunk_size=32)
    o = _attend(q, k, v, (None, 0, doc, pos), -1, None)
    y_attn = _chunked_attn_out(
        xc, o, op_norm, wg, wo, post_op_norm, 1e-5,
        ac[8], ac[9], 1.0, ac[6], ac[7], 1.0, 'bf16', chunk_size=32,
    )
    yc = _chunked_ffn(xc + y_attn, ffn_norm, w1, w3, w2, None, 1e-5, fp8_base='bf16', chunk_size=32)
    out_c = _chunked_rms(yc, op_norm, 1e-5, chunk_size=32)
    out_c.backward(go)

    assert torch.allclose(out_c, out_r, atol=1e-5, rtol=1e-5)
    assert torch.allclose(xc.grad, xr.grad, atol=1e-4, rtol=1e-4)
    for gc, gr in zip(ac, ar):
        assert torch.allclose(gc.grad, gr.grad, atol=1e-4, rtol=1e-4)


