"""Tests for static-capacity TPU KV cache, idle shared-weight TPU inference actor, and GCS sync."""
from __future__ import annotations

import copy
import sys
from pathlib import Path

import pytest
import torch
import torch.nn.functional as F

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / 'training/neuralese'), str(REPO), str(REPO / 'scripts/neuralese_data')]

from natlang_neuralese.model.lfm2_port import (  # noqa: E402
    ControlTokens,
    PortCache,
    append_kv,
    static_kv_capacity,
)
from natlang_neuralese.model.lfm3_port import Lfm3PortBackbone  # noqa: E402
from natlang_neuralese.model.native_decode_batch import native_step_batch  # noqa: E402
from natlang_neuralese.model.shared_state import (  # noqa: E402
    SharedStateModel,
    adopt_step_cache,
    native_step,
    truncate_step_cache,
)


def _tiny_lfm3_hf(seed: int = 31, *, window: int = 4, dtype: torch.dtype = torch.float32):
    from natlang_neuralese.third_party import lfm3
    config_class, model_class = lfm3.config_class(), lfm3.causal_lm_class()
    layer_types = ['conv', 'full_attention', 'conv', 'sliding_attention', 'conv', 'full_attention']
    config = config_class(
        vocab_size=64,
        hidden_size=32,
        intermediate_size=64,
        num_hidden_layers=len(layer_types),
        num_attention_heads=4,
        num_key_value_heads=2,
        head_dim=8,
        layer_types=layer_types,
        sliding_window=window,
        max_position_embeddings=256,
        pad_token_id=0,
        bos_token_id=1,
        eos_token_id=2,
        use_sandwich_norm=True,
    )
    config._attn_implementation = 'eager'
    torch.manual_seed(seed)
    model = model_class(config).eval()
    with torch.no_grad():
        for name, param in model.named_parameters():
            if name.endswith('norm.weight'):
                param.copy_(1 + 0.2 * torch.randn_like(param))
            elif 'gate_proj' in name or 'conv.conv' in name:
                param.copy_(0.3 * torch.randn_like(param))
    model = model.to(dtype=dtype)
    for param in model.parameters():
        param.requires_grad_(False)
    return model


def _make_port(hf, *, fixed_capacity_kv: bool, buckets: tuple[int, ...] = (16, 32, 64)) -> Lfm3PortBackbone:
    port = Lfm3PortBackbone(hf, ControlTokens(62, 63), fast=True, markers=False)
    port.fixed_capacity_kv = fixed_capacity_kv
    port.static_kv_buckets = buckets
    return port


def test_static_kv_capacity_buckets_and_cow_snapshot():
    assert static_kv_capacity(1) == 1024
    assert static_kv_capacity(1024) == 1024
    assert static_kv_capacity(1025) == 2048
    assert static_kv_capacity(65537) == 131072
    assert static_kv_capacity(5, (8, 16)) == 8
    assert static_kv_capacity(17, (8, 16)) == 32

    torch.manual_seed(0)
    k0 = torch.randn(1, 2, 5, 8)
    v0 = torch.randn(1, 2, 5, 8)
    s0 = append_kv(None, k0, v0, static=True, fixed_capacity=True, static_kv_buckets=(8, 16))
    assert s0.is_fixed_capacity
    assert s0.length == 5 and s0.valid_len == 5
    assert s0.capacity == 8
    assert s0.static_k.shape == (1, 2, 8, 8)
    assert s0.k.shape == (1, 2, 5, 8)
    assert torch.equal(s0.k, k0)
    # Unused capacity tail must be finite zeros (never uninitialized NaN).
    assert torch.equal(s0.static_k[:, :, 5:], torch.zeros(1, 2, 3, 8))

    # Append 3 single tokens within the 8-token bucket: buffer object and static shape stay identical.
    buf0 = s0.buffer
    cur = s0
    appended_k = [k0]
    for _ in range(3):
        kn = torch.randn(1, 2, 1, 8)
        vn = torch.randn(1, 2, 1, 8)
        appended_k.append(kn)
        cur = append_kv(cur, kn, vn, static=True, fixed_capacity=True, static_kv_buckets=(8, 16))
        assert cur.buffer is buf0
        assert cur.static_k.shape == (1, 2, 8, 8)
    assert cur.length == 8
    assert torch.equal(cur.k, torch.cat(appended_k, dim=2))

    # Crossing bucket boundary (8 -> 9) allocates the 16-token bucket cleanly.
    k_over = torch.randn(1, 2, 1, 8)
    v_over = torch.randn(1, 2, 1, 8)
    s_over = append_kv(cur, k_over, v_over, static=True, fixed_capacity=True, static_kv_buckets=(8, 16))
    assert s_over.buffer is not buf0
    assert s_over.capacity == 16 and s_over.length == 9
    assert s_over.static_k.shape == (1, 2, 16, 8)
    assert torch.equal(s_over.k, torch.cat([*appended_k, k_over], dim=2))

    # Copy-on-write snapshot isolation: branching from earlier s0 does not corrupt cur.
    k_branch = torch.randn(1, 2, 1, 8)
    v_branch = torch.randn(1, 2, 1, 8)
    s_branch = append_kv(s0, k_branch, v_branch, static=True, fixed_capacity=True, static_kv_buckets=(8, 16))
    assert s_branch.buffer is not buf0
    assert s_branch.length == 6
    assert torch.equal(s_branch.k, torch.cat([k0, k_branch], dim=2))
    assert torch.equal(cur.k, torch.cat(appended_k, dim=2))


@pytest.mark.parametrize('dtype', [torch.float32, torch.bfloat16])
def test_static_kv_port_parity_prefill_decode_sliding_window_and_static_sdpa_shapes(dtype, monkeypatch):
    """Fixed-capacity KV matches dynamic KV across prefill + decode + sliding window + bucket growth with static SDPA shapes."""
    hf_dyn = _tiny_lfm3_hf(seed=41, window=4, dtype=dtype)
    hf_sta = copy.deepcopy(hf_dyn)
    port_dyn = _make_port(hf_dyn, fixed_capacity_kv=False)
    port_sta = _make_port(hf_sta, fixed_capacity_kv=True, buckets=(16, 32))

    gen = torch.Generator().manual_seed(101)
    ids = torch.randint(3, 60, (2, 22), generator=gen)  # batched (B=2), crosses window=4 and bucket 16->32!

    sdpa_kv_shapes: list[tuple[int, tuple[int, ...], tuple[int, ...], tuple[int, ...]]] = []
    orig_sdpa = F.scaled_dot_product_attention

    def spy_sdpa(q, k, v, *args, **kwargs):
        mask = kwargs.get('attn_mask')
        sdpa_kv_shapes.append((int(q.shape[2]), tuple(k.shape), tuple(v.shape), tuple(mask.shape) if mask is not None else ()))
        return orig_sdpa(q, k, v, *args, **kwargs)

    # Prefill 6 tokens, chunk 4 tokens, then single-token decode for 12 steps (total 22 > 16).
    spans = [(0, 6), (6, 10), *((t, t + 1) for t in range(10, 22))]
    cache_dyn = PortCache.empty(port_dyn.num_layers)
    cache_sta = PortCache.empty(port_sta.num_layers)
    logits_dyn, logits_sta = [], []

    with torch.no_grad():
        for start, stop in spans:
            out_dyn = port_dyn.forward_ids(ids[:, start:stop], cache=cache_dyn)
            cache_dyn = out_dyn['cache']
            logits_dyn.append(out_dyn['logits'])

        monkeypatch.setattr(F, 'scaled_dot_product_attention', spy_sdpa)
        for start, stop in spans:
            out_sta = port_sta.forward_ids(ids[:, start:stop], cache=cache_sta)
            cache_sta = out_sta['cache']
            logits_sta.append(out_sta['logits'])
            for layer_idx, st in enumerate(cache_sta.states):
                if port_sta.is_attention(layer_idx):
                    assert st.is_fixed_capacity
                    assert st.length == stop
                    expected_cap = 16 if stop <= 16 else 32
                    assert st.capacity == expected_cap
                    assert st.static_k.shape == (2, 2, expected_cap, 8)

    full_dyn = torch.cat(logits_dyn, dim=1)
    full_sta = torch.cat(logits_sta, dim=1)
    if dtype == torch.float32:
        max_diff = float((full_sta - full_dyn).abs().max().item())
        assert max_diff < 1e-5, f'fp32 max abs diff {max_diff} >= 1e-5'
    else:
        max_diff = float((full_sta.float() - full_dyn.float()).abs().max().item())
        assert max_diff <= 2e-2, f'bf16 max abs diff {max_diff}'

    # Assert every single-token decode step inside bucket 16 (tokens 11..16 -> 6 steps x 3 attn layers = 18 calls)
    # used the EXACT same static K/V/mask shapes, and bucket 32 (tokens 17..22 -> 18 calls) used one static shape!
    decode_calls = [item for item in sdpa_kv_shapes if item[0] == 1]
    assert len(decode_calls) == 12 * 3
    bucket16_shapes = {(k_s, v_s, m_s) for _, k_s, v_s, m_s in decode_calls[:6 * 3]}
    bucket32_shapes = {(k_s, v_s, m_s) for _, k_s, v_s, m_s in decode_calls[6 * 3:]}
    assert bucket16_shapes == {((2, 2, 16, 8), (2, 2, 16, 8), (1, 1, 1, 16))}
    assert bucket32_shapes == {((2, 2, 32, 8), (2, 2, 32, 8), (1, 1, 1, 32))}


def test_static_kv_left_padding_and_right_padding_parity():
    """Verify fixed-capacity KV matches dynamic KV with batched left-padding (prefill + decode) and right-padding."""
    hf_dyn = _tiny_lfm3_hf(seed=53, window=4, dtype=torch.float32)
    hf_sta = copy.deepcopy(hf_dyn)
    port_dyn = _make_port(hf_dyn, fixed_capacity_kv=False)
    port_sta = _make_port(hf_sta, fixed_capacity_kv=True, buckets=(16, 32))

    gen = torch.Generator().manual_seed(7)
    row0 = torch.randint(3, 60, (14,), generator=gen)
    row1 = torch.randint(3, 60, (10,), generator=gen)
    pad = torch.tensor([0, 4], dtype=torch.long)
    batch = torch.stack([row0, torch.cat([torch.zeros(4, dtype=torch.long), row1])])
    decode_tokens = torch.randint(3, 60, (2, 5), generator=gen)

    with torch.no_grad():
        pre_dyn = port_dyn.forward_ids(batch, left_pad=pad)
        pre_sta = port_sta.forward_ids(batch, left_pad=pad)
        torch.testing.assert_close(pre_sta['logits'][0], pre_dyn['logits'][0], atol=1e-5, rtol=1e-5)
        torch.testing.assert_close(pre_sta['logits'][1, 4:], pre_dyn['logits'][1, 4:], atol=1e-5, rtol=1e-5)

        c_dyn, c_sta = pre_dyn['cache'], pre_sta['cache']
        for step in range(decode_tokens.shape[1]):
            tok = decode_tokens[:, step:step + 1]
            o_dyn = port_dyn.forward_ids(tok, cache=c_dyn)
            o_sta = port_sta.forward_ids(tok, cache=c_sta)
            c_dyn, c_sta = o_dyn['cache'], o_sta['cache']
            torch.testing.assert_close(o_sta['logits'], o_dyn['logits'], atol=1e-5, rtol=1e-5)

        # Right-padded fresh prefill parity
        r_batch = torch.randint(3, 60, (2, 12), generator=gen)
        r_padding = torch.tensor([[1] * 12, [1] * 8 + [0] * 4], dtype=torch.long)
        rp_dyn = port_dyn.forward_ids(r_batch, padding=r_padding)
        rp_sta = port_sta.forward_ids(r_batch, padding=r_padding)
        torch.testing.assert_close(rp_sta['logits'][0], rp_dyn['logits'][0], atol=1e-5, rtol=1e-5)
        torch.testing.assert_close(rp_sta['logits'][1, :8], rp_dyn['logits'][1, :8], atol=1e-5, rtol=1e-5)


def test_static_kv_native_step_and_batched_decode_parity():
    """SharedStateModel `native_step`, `truncate_step_cache`, and `native_step_batch` match dynamic KV exactly."""
    hf_dyn = _tiny_lfm3_hf(seed=67, window=4, dtype=torch.float32)
    hf_sta = copy.deepcopy(hf_dyn)
    port_dyn = _make_port(hf_dyn, fixed_capacity_kv=False)
    port_sta = _make_port(hf_sta, fixed_capacity_kv=True, buckets=(16, 32))
    sm_dyn = SharedStateModel(port_dyn, (58, 59, 60, 61), rank=4)
    sm_sta = SharedStateModel(port_sta, (58, 59, 60, 61), rank=4)
    sm_sta.load_state_dict(sm_dyn.state_dict())

    ids = torch.randint(3, 57, (1, 19), generator=torch.Generator().manual_seed(13))
    with torch.no_grad():
        c_dyn, c_sta = None, None
        for start, stop in ((0, 7), (7, 11), *((t, t + 1) for t in range(11, 19))):
            r_dyn = native_step(sm_dyn, ids[:, start:stop], c_dyn)
            r_sta = native_step(sm_sta, ids[:, start:stop], c_sta)
            c_dyn, c_sta = r_dyn['cache'], r_sta['cache']
            torch.testing.assert_close(r_sta['h_final'], r_dyn['h_final'], atol=1e-5, rtol=1e-5)
            for idx, st in enumerate(c_sta.states):
                if port_sta.is_attention(idx):
                    assert st.is_fixed_capacity and st.length == stop

        # Speculative truncation preserves fixed-capacity buffers.
        base_sta = c_sta
        spec_out = native_step(sm_sta, torch.tensor([[5, 6, 7]], dtype=torch.long), base_sta)
        trunc = adopt_step_cache(truncate_step_cache(base_sta, spec_out, keep=1))
        for idx, st in enumerate(trunc.states):
            if port_sta.is_attention(idx):
                assert st.is_fixed_capacity and st.length == 20 and st.buffer.frontier == 20

        # Batched single-token decode parity across two lanes of different lengths.
        lane_ids = torch.tensor([[9], [12]], dtype=torch.long)
        c2_dyn = native_step(sm_dyn, ids[:, :5])['cache']
        c2_sta = native_step(sm_sta, ids[:, :5])['cache']
        b_dyn = native_step_batch(sm_dyn, lane_ids, [c_dyn, c2_dyn])
        b_sta = native_step_batch(sm_sta, lane_ids, [c_sta, c2_sta])
        for lane in range(2):
            torch.testing.assert_close(b_sta[lane]['h_final'], b_dyn[lane]['h_final'], atol=1e-5, rtol=1e-5)
            for idx, st in enumerate(b_sta[lane]['cache'].states):
                if port_sta.is_attention(idx):
                    assert st.is_fixed_capacity


# ---------------------------------------------------------------------------
# Deliverable 2 tests: Shared-weight idle actor, preemption, live LoRA, GCS sync
# ---------------------------------------------------------------------------


def _make_tiny_tokenizer(vocab_size: int = 64):
    from tokenizers import Tokenizer, models, pre_tokenizers
    from transformers import PreTrainedTokenizerFast
    from natlang_neuralese.model.shared_state import ROLE_MARKERS

    vocab = {
        '[UNK]': 0,
        '<|bos|>': 1,
        '<|im_end|>': 2,
        '<think>': 56,
        '</think>': 57,
        ROLE_MARKERS[0]: 58,
        ROLE_MARKERS[1]: 59,
        ROLE_MARKERS[2]: 60,
        ROLE_MARKERS[3]: 61,
    }
    words = ['hello', 'world', 'answer', 'yes', 'no', 'alpha', 'beta', 'gamma', 'delta', 'sum', 'is', 'ok']
    next_id = 3
    for w in words:
        vocab[w] = next_id
        next_id += 1
    while next_id < 56:
        vocab[f'tok{next_id}'] = next_id
        next_id += 1
    tok = Tokenizer(models.WordLevel(vocab, unk_token='[UNK]'))
    tok.pre_tokenizer = pre_tokenizers.Whitespace()
    hf_tok = PreTrainedTokenizerFast(
        tokenizer_object=tok,
        unk_token='[UNK]',
        bos_token='<|bos|>',
        eos_token='<|im_end|>',
    )
    hf_tok.chat_template = (
        "{% for m in messages %}{{ m['role'] }} "
        "{% if m['role'] == 'assistant' and m.get('reasoning_content') %}{{ m['reasoning_content'] }} {% endif %}"
        "{{ m['content'] }} {% endfor %}assistant "
    )
    return hf_tok


def _make_tiny_idle_learner(seed: int = 17):
    from natlang_neuralese.train.lfm3_learner import AdapterSpec, Lfm3Learner

    hf = _tiny_lfm3_hf(seed=seed, window=4, dtype=torch.float32)
    spec = AdapterSpec.for_rl(rank=4, alpha=4.0, trainable_rows=True)
    return Lfm3Learner.from_model(
        hf,
        spec,
        special_ids=(58, 59, 60, 61, 56, 57),
        marker_ids=(58, 59, 60, 61),
        override_ids=(56, 57),
        compile_layers=False,
        fp8_base=False,
        seed=seed,
        marker_init='none',
        static_buckets=False,
    )


def _http_post_json(url: str, body: dict) -> tuple[int, dict]:
    import json
    import urllib.error
    import urllib.request

    data = json.dumps(body).encode('utf-8')
    req = urllib.request.Request(url, data=data, headers={'Content-Type': 'application/json'}, method='POST')
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return resp.status, json.loads(resp.read().decode('utf-8'))
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read().decode('utf-8'))


def _http_get_json(url: str) -> tuple[int, dict]:
    import json
    import urllib.request

    with urllib.request.urlopen(url, timeout=30) as resp:
        return resp.status, json.loads(resp.read().decode('utf-8'))


def test_shared_weight_idle_actor_zero_copy_live_lora_and_cache_release():
    """SharedWeightLearnerActor shares learner.model without duplicating base weights, reflects live LoRA updates,
    stays paused initially (503), and releases prefix/KV caches + unwraps LoRA modules on preemption."""
    from natlang_neuralese.train.disaggregated_rl import SharedWeightLearnerActor, _LiveLoRALinear

    learner = _make_tiny_idle_learner(seed=29)
    tokenizer = _make_tiny_tokenizer()
    base_sha = 'c' * 64

    orig_linears = {
        name: mod for name, mod in learner.model.named_modules() if isinstance(mod, torch.nn.Linear)
    }
    actor = SharedWeightLearnerActor(
        learner,
        tokenizer,
        base_checkpoint_sha256=base_sha,
        host='127.0.0.1',
        port=0,
        prefix_cache_gb=0.05,
        fixed_capacity_kv=True,
        static_kv_buckets=(16, 32),
    )
    url = actor.start()
    try:
        # 1. Zero base-weight copy invariant: actor's backbone shares the exact same HF model & tensors.
        assert actor.port.hf is learner.model
        assert actor.shared_model.port.hf is learner.model
        for p_actor, p_learner in zip(actor.port.hf.parameters(), learner.model.parameters()):
            assert p_actor is p_learner

        # 2. Paused by default: /health reports busy=training, /v1/chat/completions returns HTTP 503.
        status_h, health0 = _http_get_json(f'{url}/health')
        assert status_h == 200 and health0['ready'] is False and health0['busy'] == 'training'
        status_503, body_503 = _http_post_json(f'{url}/v1/chat/completions', {
            'messages': [{'role': 'user', 'content': 'hello world'}],
            'max_tokens': 3,
            'temperature': 0.0,
        })
        assert status_503 == 503
        assert body_503['busy'] == 'training'

        # 3. Activate idle actor -> serves real generation request and populates prefix cache.
        actor.activate(step=0, effective_policy_sha256=learner.effective_policy_sha256(base_sha))
        assert actor.is_active
        status_200, resp0 = _http_post_json(f'{url}/v1/chat/completions', {
            'messages': [{'role': 'user', 'content': 'hello world'}],
            'max_tokens': 4,
            'temperature': 0.0,
        })
        assert status_200 == 200
        assert resp0['choices'][0]['message']['role'] == 'assistant'
        assert resp0['usage']['completion_tokens'] >= 1
        assert actor.engine.prefix_cache is not None and len(actor.engine.prefix_cache.entries) > 0

        # Verify live LoRA weights genuinely affect actor forward logits (not serving bare frozen base!).
        probe_ids = torch.tensor([[3, 4, 5, 6]], dtype=torch.long)
        with torch.no_grad():
            from natlang_neuralese.model.shared_state import native_step
            logits_before = actor.shared_model.logits(native_step(actor.shared_model, probe_ids)['h_final']).clone()

        # Mutate LoRA B leaves substantially (simulating an optimizer step) and re-sync.
        with torch.no_grad():
            for bundle in learner.bundles:
                for _, leaf in bundle.iter_leaves():
                    leaf.b.fill_(0.5)
        actor.activate(step=1, effective_policy_sha256=learner.effective_policy_sha256(base_sha))
        with torch.no_grad():
            logits_after = actor.shared_model.logits(native_step(actor.shared_model, probe_ids)['h_final']).clone()
        delta = float((logits_after - logits_before).abs().max().item())
        assert delta > 1e-2, f'Expected live LoRA update to change inference logits, max delta={delta}'

        # 4. Preempt for training -> immediately returns 503, flushes prefix cache, restores original nn.Linear modules.
        preempt = actor.preempt_for_training()
        assert preempt['was_active'] is True
        assert preempt['wrappers_removed'] == len(learner.target_map)
        assert len(actor.engine.prefix_cache.entries) == 0
        assert not actor.is_active
        for name, mod in learner.model.named_modules():
            assert not isinstance(mod, _LiveLoRALinear), f'stale wrapper left on {name}'
            if name in orig_linears:
                assert mod is orig_linears[name]
        status_after, body_after = _http_post_json(f'{url}/v1/chat/completions', {
            'messages': [{'role': 'user', 'content': 'hello world'}],
            'max_tokens': 2,
            'temperature': 0.0,
        })
        assert status_after == 503 and body_after['busy'] == 'training'
    finally:
        actor.stop()


def test_tpu_rl_learner_idle_activation_preemption_and_gcs_sync(tmp_path: Path):
    """End-to-end serve loop: idle actor activates after idle_grace_s, serves generation, preempts immediately
    when a pending step arrives over HTTP, runs training, invokes GCS sync in atomic order, and reactivates."""
    import json
    import threading
    import time
    import numpy as np

    import tpu_rl_learner
    from natlang_neuralese.train.disaggregated_rl import (
        DisaggregatedExchange,
        DisaggregatedHTTPClient,
        DisaggregatedHTTPServer,
        RolloutBatchPacket,
        SharedWeightLearnerActor,
    )
    from natlang_neuralese.train.lfm3_learner import OOMRetryPlan

    learner = _make_tiny_idle_learner(seed=73)
    tokenizer = _make_tiny_tokenizer()
    base_sha = 'd' * 64
    learner.base_weights_sha256 = base_sha
    opt = learner.build_optimizer(lr=1e-3, betas=(0.9, 0.99), eps=1e-8)
    ref_bundles, ref_rows = learner.snapshot_reference()

    exchange = DisaggregatedExchange(tmp_path / 'exchange')
    state_dir = tmp_path / 'exchange' / 'learner-state'
    log_path = tmp_path / 'exchange' / 'learner.jsonl'
    wake_event = threading.Event()
    stop_flag = {'stop': False}

    idle_actor = SharedWeightLearnerActor(
        learner,
        tokenizer,
        base_checkpoint_sha256=base_sha,
        host='127.0.0.1',
        port=0,
        fixed_capacity_kv=True,
        static_kv_buckets=(16, 32),
    )
    idle_url = idle_actor.start()
    http_server = DisaggregatedHTTPServer(
        exchange,
        host='127.0.0.1',
        port=0,
        base_checkpoint_sha256=base_sha,
        device_label='cpu',
        state_dir=state_dir,
        on_batch_submitted=lambda _s: wake_event.set(),
        status_provider=lambda: {'idle_actor': idle_actor.status()},
    )
    rl_url = http_server.start()

    gcs_calls: list[list[str]] = []

    def fake_gcs_runner(argv: list[str]):
        gcs_calls.append(list(argv))

    loop_thread = threading.Thread(
        target=tpu_rl_learner.run_learner_serve_loop,
        kwargs=dict(
            exchange=exchange,
            learner=learner,
            optimizer=opt,
            ref_bundles=ref_bundles,
            ref_rows=ref_rows,
            source_sha=base_sha,
            state_dir=state_dir,
            log_path=log_path,
            oom_plan=OOMRetryPlan(pack_tokens=128, activation_gib=4.0),
            checkpoint_id='test-ckpt',
            static_buckets=False,
            poll_seconds=0.05,
            http_server=http_server,
            idle_actor=idle_actor,
            idle_grace_s=0.15,
            gcs_sync_uri='gs://natlang-tpu-test/run-standalone/',
            gcs_runner=fake_gcs_runner,
            wake_event=wake_event,
            stop_flag=stop_flag,
        ),
        daemon=True,
    )
    loop_thread.start()
    try:
        # Initially paused while idle_grace_s has not elapsed.
        assert not idle_actor.is_active

        # Wait for idle activation after >= 0.15s.
        deadline = time.monotonic() + 5.0
        while not idle_actor.is_active and time.monotonic() < deadline:
            time.sleep(0.02)
        assert idle_actor.is_active, 'idle actor did not activate after idle_grace_s'

        # Serve a real request over HTTP while idle.
        code, resp = _http_post_json(f'{idle_url}/v1/chat/completions', {
            'messages': [{'role': 'user', 'content': 'alpha beta'}],
            'max_tokens': 3,
            'temperature': 0.0,
        })
        assert code == 200 and resp['usage']['completion_tokens'] >= 1

        # Submit a pending RL step over HTTP -> must immediately preempt idle actor, train step 1, and sync to GCS.
        rng = np.random.default_rng(12)
        prompt = rng.integers(3, 50, size=10, dtype=np.int64)
        sample = rng.integers(3, 50, size=6, dtype=np.int64)
        packet = RolloutBatchPacket(
            step=1,
            base_checkpoint_sha256=base_sha,
            actor_policy_version=0,
            chains=[{
                'ids': np.concatenate([prompt, sample]),
                'segs': [(len(prompt), len(sample), {'sample': sample, 'logp': np.full(len(sample), -2.5, dtype=np.float32)})],
                'imports': [],
                'sources': {},
                'episode': 'ep-0',
                'advantage': 1.0,
                'role': 'student',
            }],
            scales={'ep-0': (1.0 / len(sample), 0.0)},
            step_data=2.0,
            hyperparams={'kl_beta': 0.02, 'lr': 1e-3, 'warmup': 1, 'pack_tokens': 128, 'activation_gib': 4.0},
        )
        client = DisaggregatedHTTPClient(rl_url)
        client.submit_batch(packet)
        result = client.wait_for_result(1, expected_base_sha=base_sha, timeout_s=30.0)
        assert result.step == 1
        assert result.skipped_nonfinite is False

        # Verify GCS sync uploaded state, factors, and atomic receipt in safe order (manifests & receipt last).
        assert len(gcs_calls) >= 5
        destinations = [cmd[-1] for cmd in gcs_calls]
        assert destinations[-1] == 'gs://natlang-tpu-test/run-standalone/latest_step.json'
        step_state_dsts = [d for d in destinations if '/learner-state/step-000001/' in d]
        assert step_state_dsts[-1].endswith('/learner_manifest.json')
        factor_dsts = [d for d in destinations if '/factors/step-000001/' in d]
        assert factor_dsts[-1].endswith('/policy_manifest.json')

        # Wait for idle actor to reactivate at step 1 with updated policy SHA.
        deadline = time.monotonic() + 5.0
        while time.monotonic() < deadline:
            _, h = _http_get_json(f'{idle_url}/health')
            if h['ready'] and h['learner_step'] == 1:
                break
            time.sleep(0.02)
        _, h1 = _http_get_json(f'{idle_url}/health')
        assert h1['ready'] is True
        assert h1['learner_step'] == 1
        assert h1['effective_policy_sha256'] == result.effective_policy_sha256
        assert h1['preemptions'] >= 1

        # Verify learner.jsonl recorded activation, preemption, gcs_sync, and step events.
        events = [json.loads(line)['event'] for line in log_path.read_text().splitlines() if line.strip()]
        assert 'tpu_rl_idle_actor_activated' in events
        assert 'tpu_rl_idle_actor_preempted' in events
        assert 'tpu_rl_gcs_sync' in events
        assert 'tpu_rl_learner_step' in events
    finally:
        stop_flag['stop'] = True
        wake_event.set()
        loop_thread.join(timeout=10.0)
        idle_actor.stop()
        http_server.stop()


def test_tpu_rl_learner_cli_parses_idle_actor_and_gcs_flags():
    import tpu_rl_learner

    parser = tpu_rl_learner.build_parser()
    args = parser.parse_args([
        'serve',
        '--checkpoint', '/tmp/ckpt.pt',
        '--base', '/tmp/base',
        '--exchange-dir', '/tmp/ex',
        '--listen', '127.0.0.1:8780',
        '--idle-actor-listen', '127.0.0.1:8781',
        '--idle-grace-s', '12.5',
        '--idle-standalone-cmd', 'python3 scripts/neuralese_data/grpo.py train --work /tmp/w',
        '--gcs-sync-uri', 'gs://my-bucket/natlang/run1',
    ])
    assert args.idle_actor_listen == '127.0.0.1:8781'
    assert args.idle_grace_s == 12.5
    assert 'grpo.py' in args.idle_standalone_cmd
    assert args.gcs_sync_uri == 'gs://my-bucket/natlang/run1'


def test_static_kv_autograd_append_and_fields_slice_valid_len_and_live_lora_mixed_dtype():
    from types import SimpleNamespace
    from natlang_neuralese.model.lfm2_port import append_kv
    from natlang_neuralese.train.disaggregated_rl import _LiveLoRALinear

    k0 = torch.randn(1, 2, 5, 4)
    v0 = torch.randn(1, 2, 5, 4)
    st0 = append_kv(None, k0, v0, static=True, fixed_capacity=True, static_kv_buckets=(16,))
    assert st0.is_fixed_capacity
    assert st0.capacity == 16
    assert st0.length == 5
    # fields() must return only the 5 valid tokens, never the 16-slot zero-padded capacity!
    fk, fv = st0.fields()
    assert fk.shape == (1, 2, 5, 4)
    assert torch.allclose(fk, k0)
    assert torch.allclose(fv, v0)

    # Differentiable append starting from a fixed-capacity inference state must slice prefix to valid_len!
    k1 = torch.randn(1, 2, 3, 4, requires_grad=True)
    v1 = torch.randn(1, 2, 3, 4, requires_grad=True)
    st1 = append_kv(st0, k1, v1, static=False)
    assert st1.length == 8
    assert st1.k.shape == (1, 2, 8, 4)
    assert torch.allclose(st1.k[:, :, :5], k0)
    assert torch.allclose(st1.k[:, :, 5:], k1)

    # _LiveLoRALinear handles float32 activations with bfloat16 LoRA factors cleanly.
    base = torch.nn.Linear(4, 6, bias=False).float()
    leaf = SimpleNamespace(a=torch.randn(2, 4, dtype=torch.bfloat16), b=torch.randn(6, 2, dtype=torch.bfloat16), scale=0.5)
    wrapped = _LiveLoRALinear(base, leaf)
    y = wrapped(torch.randn(2, 4, dtype=torch.float32))
    assert y.shape == (2, 6) and y.dtype == torch.float32 and torch.isfinite(y).all()
