"""End-to-end CPU integration tests for the Mode-P / Hindsight-KB / Shared-Basis server loop:

1. Shared-basis FP32 export (`{module}.U` / `{module}.V`) and block-diagonal fused core packing (`{module}.C`)
   matching `sglang-natlang`'s `NatlangAdapters` (`NATLANG_SHARED_BASIS_BCA`) exact key/shape/algebra contract.
2. `CompiledSiteService` with `NativeQueryProjector` + `ScopedExperienceKB` SQLite + `CompiledSiteHead` +
   `LearnedBankBasis` loaded from both `best-compiler-state.pt` and `learner-state.pt`, mounted on standalone
   `t3_server` AND co-hosted on `serve/http.py` sharing `engine.store` with zero duplicate model copy.
3. `SglangEngine` automatic resolution of `TensorStore` shared-basis `xs` adapters (`[{'id': 'nnt1_...', 'scale': ...}]`)
   into `NATLANG_SHARED_BASIS_BCA` slots (plus mismatched-basis rejection and `NATLANG_SGLANG_SHARED_BASIS_STORE=0` opt-out).
4. `serve_native_checkpoint.py` `--t3-*` flags and `build_t3_compile_site_service` zero-copy native reuse + SGLang
   auto-export of `shared_basis_fp32.safetensors`.
"""
from __future__ import annotations

import base64
import importlib.util
import json
from pathlib import Path
import threading
import urllib.error
import urllib.request

import numpy as np
import pytest
import torch
from safetensors.torch import load_file

from test_lfm3_port import tiny_lfm3_hf
from natlang_neuralese.compiler.compiled_site import (
    CompiledSiteConfig,
    CompiledSiteHead,
    create_compiler_adapter,
    create_learned_compiler_basis,
    init_header_state,
    state_layout,
)
from natlang_neuralese.compiler.hkb_bridge import ExperienceEntry, HeldAdmission, ScopedExperienceKB
from natlang_neuralese.compiler.native_query import NativeQueryProjector
from natlang_neuralese.compiler.t3_server import CompiledSiteService, make_http_server
from natlang_neuralese.export.native_hf import adapter_targets
from natlang_neuralese.model.native_adapters import target_parameters
from natlang_neuralese.serve import load_native_engine
from natlang_neuralese.serve.engine import GenerationRequest
from natlang_neuralese.serve.http import serve as serve_http
from natlang_neuralese.serve.sglang_actor import SglangEngine
from natlang_neuralese.serve.shared_basis_bca import (
    export_sglang_shared_basis,
    pack_sglang_shared_basis_cores,
    read_sglang_shared_basis_metadata,
)
from natlang_neuralese.serve.store import TensorStore


def _sglang_record(logp, ids, logps):
    raw = (np.array([logp], '<f4').tobytes() + np.array(ids, '<i4').tobytes() + np.array(logps, '<f2').tobytes())
    return base64.b64encode(raw).decode()


def _http_json(url: str, *, method: str = 'GET', body: dict | None = None, headers: dict | None = None):
    req_headers = dict(headers or {})
    data = None
    if body is not None:
        data = json.dumps(body).encode('utf-8')
        req_headers.setdefault('Content-Type', 'application/json')
    req = urllib.request.Request(url, data=data, headers=req_headers, method=method)
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.status, json.loads(resp.read().decode('utf-8'))


def test_export_sglang_shared_basis_and_fused_block_diagonal_exact_parity(tmp_path):
    """Exported `{module}.U` / `{module}.V` and packed `{module}.C` reproduce per-target `U C V^T` identically
    on both fused (`qkv_proj`, `gate_up_proj`) and unfused (`o_proj`, `in_proj`, `out_proj`, `w2`) LFM3 modules."""
    torch.manual_seed(17)
    hidden, inter, heads, kv_heads, head_dim = 16, 24, 4, 2, 4
    r = 3
    specs = {
        'port.hf.model.layers.0.self_attn.q_proj.weight': (heads * head_dim, hidden),
        'port.hf.model.layers.0.self_attn.k_proj.weight': (kv_heads * head_dim, hidden),
        'port.hf.model.layers.0.self_attn.v_proj.weight': (kv_heads * head_dim, hidden),
        'port.hf.model.layers.0.self_attn.gate_proj.weight': (heads, hidden),
        'port.hf.model.layers.0.self_attn.o_proj.weight': (hidden, heads * head_dim),
        'port.hf.model.layers.0.feed_forward.w1.weight': (inter, hidden),
        'port.hf.model.layers.0.feed_forward.w3.weight': (inter, hidden),
        'port.hf.model.layers.0.feed_forward.w2.weight': (hidden, inter),
        'port.hf.model.layers.1.conv.in_proj.weight': (3 * hidden, hidden),
        'port.hf.model.layers.1.conv.out_proj.weight': (hidden, hidden),
    }
    left = {name: torch.randn(out_d, r, dtype=torch.float32) for name, (out_d, _in_d) in specs.items()}
    right = {name: torch.randn(in_d, r, dtype=torch.float32) for name, (_out_d, in_d) in specs.items()}
    cores1 = {name: torch.randn(r * r, dtype=torch.float32) for name in specs}
    cores2 = {name: torch.randn(r * r, dtype=torch.float32) for name in specs}

    basis_path = tmp_path / 'shared_basis_fp32.safetensors'
    info = export_sglang_shared_basis(left, right, basis_path, basis_id='nnt1_basis_demo')
    meta = read_sglang_shared_basis_metadata(basis_path)
    assert meta['basis_id'] == 'nnt1_basis_demo'
    assert meta['basis_content_sha256'] == info['basis_content_sha256']

    loaded_uv = load_file(str(basis_path))
    # Verify exact SGLang NatlangAdapters key names and shapes:
    assert tuple(loaded_uv['layers.0.qkv_proj.U'].shape) == ((heads + 2 * kv_heads) * head_dim, 3 * r)
    assert tuple(loaded_uv['layers.0.qkv_proj.V'].shape) == (hidden, 3 * r)
    assert tuple(loaded_uv['layers.0.gate_up_proj.U'].shape) == (2 * inter, 2 * r)
    assert tuple(loaded_uv['layers.0.gate_up_proj.V'].shape) == (hidden, 2 * r)
    assert tuple(loaded_uv['layers.0.o_proj.U'].shape) == (hidden, r)
    assert tuple(loaded_uv['layers.0.o_proj.V'].shape) == (heads * head_dim, r)
    assert tuple(loaded_uv['layers.1.in_proj.U'].shape) == (3 * hidden, r)
    assert tuple(loaded_uv['layers.1.out_proj.U'].shape) == (hidden, r)
    assert tuple(loaded_uv['layers.0.w2.U'].shape) == (hidden, r)

    packed_c = pack_sglang_shared_basis_cores([(cores1, 0.7, r), (cores2, -0.3, r)], info['layout'])
    assert tuple(packed_c['layers.0.qkv_proj.C'].shape) == (3 * r, 3 * r)
    assert tuple(packed_c['layers.0.gate_up_proj.C'].shape) == (2 * r, 2 * r)
    assert tuple(packed_c['layers.0.o_proj.C'].shape) == (r, r)

    # Exact sglang-natlang `natlang_adapt` formula: delta = ((x @ V) @ C^T) @ U^T
    for mod, parts in info['layout'].items():
        u = loaded_uv[f'{mod}.U']
        v = loaded_uv[f'{mod}.V']
        c = packed_c[f'{mod}.C']
        x = torch.randn(5, v.shape[0], dtype=torch.float32)
        actual = ((x @ v) @ c.T) @ u.T
        expected = torch.zeros(5, u.shape[0], dtype=torch.float32)
        for p in parts:
            name = p['target']
            dw = (
                0.7 * (left[name] @ cores1[name].reshape(r, r) @ right[name].T)
                - 0.3 * (left[name] @ cores2[name].reshape(r, r) @ right[name].T)
            )
            expected[:, p['offset']:p['offset'] + p['out']] += x @ dw.T
        assert torch.allclose(actual, expected, atol=1e-5), f'mismatch on {mod}'


def _tiny_lfm3_engine(tmp_path: Path):
    """Build a real tiny LFM3 native checkpoint + engine (all 10 LFM3 projection families, fused qkv/gate_up)."""
    from tokenizers import Tokenizer, models, pre_tokenizers
    from transformers import PreTrainedTokenizerFast
    from natlang_neuralese.model.native_model import CHECKPOINT_SCHEMA, load_native_model, model_state

    base = tmp_path / 'base'
    base.mkdir(parents=True, exist_ok=True)
    hf = tiny_lfm3_hf(seed=31, layer_types=['conv', 'full_attention'])
    hf.save_pretrained(base, safe_serialization=True)
    vocab = {'[UNK]': 0, '<bos>': 1, '<eos>': 2, '<think>': 3, '</think>': 4}
    for i in range(5, 25):
        vocab[f't{i}'] = i
    for tok in ('You', 'are', 'inside', 'this', 'call:', 'f(x:', 'string):', 'string', 'Instructions:', 'Check', 'x.',
                'g(y:', 'number):', 'number', 'Double', 'y.', 'system:', 'user:', 'assistant:'):
        if tok not in vocab and len(vocab) < 60:
            vocab[tok] = len(vocab)
    tok_obj = Tokenizer(models.WordLevel(vocab, unk_token='[UNK]'))
    tok_obj.pre_tokenizer = pre_tokenizers.WhitespaceSplit()
    hf_tok = PreTrainedTokenizerFast(tokenizer_object=tok_obj, unk_token='[UNK]', bos_token='<bos>', eos_token='<eos>')
    hf_tok.chat_template = (
        "{% for message in messages %}{{ message['role'] }}: "
        "{% if message['role'] == 'assistant' and message.get('reasoning_content') %}"
        "{{ message['reasoning_content'] }} {% endif %}{{ message['content'] }} {% endfor %}"
        "{% if add_generation_prompt %}assistant: {% endif %}"
    )
    hf_tok.save_pretrained(base)
    model, _, _, config = load_native_model(base, device='cpu', dtype=torch.float32, rank=4)
    checkpoint = tmp_path / 'native.pt'
    torch.save({'schema': CHECKPOINT_SCHEMA, 'model_config': config, **model_state(model)}, checkpoint)
    return load_native_engine(str(checkpoint), base=str(base), device='cpu', dtype=torch.float32)


def _build_t2_fixture(tmp_path: Path, *, save_best_only: bool = True):
    """Tiny LFM3 native engine + Saved T2 state (head + LearnedBankBasis) + SQLite HKB + NativeQueryProjector."""
    engine = _tiny_lfm3_engine(tmp_path)
    header = 'You are inside this call: f(x: string): string\n\nInstructions:\nCheck x.'
    messages = [{'role': 'system', 'content': 't10 t11'}, {'role': 'user', 'content': header}]
    init_id = init_header_state(engine, messages, [], header)
    init_block = engine.store.get_native_state(init_id).block
    targets = tuple(sorted(target_parameters(engine.shared_model)))
    cfg = CompiledSiteConfig(
        layout=tuple(state_layout(init_block)),
        targets=targets,
        rank=2,
        num_slots=4,
        value_dim=16,
        key_dim=8,
        num_heads=2,
        adapter_inner_rank=1,
    )
    torch.manual_seed(11)
    head = CompiledSiteHead(cfg)
    # Give output projections small nonzero weights so compiled cores & state residuals are meaningfully nonzero.
    with torch.no_grad():
        for layer in head.core_out.values():
            layer.weight.normal_(std=0.05)
        for layer in head.state_out.values():
            layer.weight.normal_(std=0.02)
    basis_module = create_learned_compiler_basis(engine, targets, cfg.rank)
    # Perturb learned basis slightly off base weight-SVD so mismatched canonical bases are distinct:
    with torch.no_grad():
        for p in basis_module.left.values():
            p.add_(torch.randn_like(p) * 0.05)
    basis_id, adapter_id = basis_module.save_artifact(engine)
    basis_module.basis_id, basis_module.adapter_id = basis_id, adapter_id

    state_payload = {
        'head': head.state_dict(),
        'basis': basis_module.state_dict(),
        'writer': None,
        'step': 100,
        'dev_ce': 0.42,
        'config': cfg.to_dict(),
        'adapter_id': adapter_id,
        'learn_basis': True,
        'objective': 'mode-p',
    }
    if not save_best_only:
        state_payload['optimizer'] = {}
        state_payload['rng'] = {}
    state_name = 'best-compiler-state.pt' if save_best_only else 'learner-state.pt'
    state_path = tmp_path / state_name
    torch.save(state_payload, state_path)

    # Distilled NativeQueryProjector aligned with head.taps
    shapes = dict(cfg.layout)
    tap_dims = tuple(int(np.prod(shapes[name])) for name in head.taps)
    nqp = NativeQueryProjector(tap_dims=tap_dims, key_dim=cfg.key_dim, hidden_dim=16, tap_source='state', tap_names=head.taps)
    nqp_path = tmp_path / 'native_query_projector.pt'
    torch.save({
        'tap_dims': list(tap_dims),
        'key_dim': cfg.key_dim,
        'hidden_dim': 16,
        'tap_source': 'state',
        'tap_names': list(head.taps),
        'state_dict': nqp.state_dict(),
    }, nqp_path)

    # ScopedExperienceKB SQLite with one admitted peer experience matching nqp's query direction
    from natlang_neuralese.compiler.compiled_site import init_block_values
    init_vals = init_block_values(init_block)
    with torch.no_grad():
        q_vec = nqp([init_vals[name].float().flatten(1)[None] for name in head.taps])[0].cpu()
    kb_path = tmp_path / 'hkb.sqlite'
    admission = HeldAdmission(known=frozenset({'peer-task-1'}), excluded=frozenset({'held-task-99'}))
    kb_write = ScopedExperienceKB(kb_path, admission=admission, key_dim=cfg.key_dim, value_dim=cfg.value_dim)
    kb_write.add(ExperienceEntry(
        record_id='rec-1',
        scope='natlang:global',
        kind='repair',
        text='Check boundary conditions on x before returning.',
        task_ids=('peer-task-1',),
        key=q_vec,
        value=torch.ones(cfg.value_dim, dtype=torch.float32) * 0.5,
        strength=0.9,
    ))
    kb_write.close()
    return engine, header, messages, state_path, kb_path, admission, nqp_path, cfg


def test_compiled_site_service_full_loop_cohosted_and_standalone_with_nqp_and_hkb(tmp_path):
    """CompiledSiteService loads best-compiler-state.pt, retrieves HKB via NQP, serves both standalone and
    co-hosted on serve/http.py sharing engine.store, and chat/completions serves the compiled stack immediately."""
    engine, header, messages, state_path, kb_path, admission, nqp_path, cfg = _build_t2_fixture(tmp_path, save_best_only=True)
    nqp_ckpt = torch.load(nqp_path, map_location='cpu', weights_only=True)
    nqp = NativeQueryProjector(
        tap_dims=tuple(nqp_ckpt['tap_dims']), key_dim=nqp_ckpt['key_dim'], hidden_dim=nqp_ckpt['hidden_dim'],
        tap_source=nqp_ckpt['tap_source'], tap_names=tuple(nqp_ckpt['tap_names']),
    )
    nqp.load_state_dict(nqp_ckpt['state_dict'], strict=True)
    nqp.eval()
    scoped_kb = ScopedExperienceKB(kb_path, admission=admission, key_dim=cfg.key_dim, value_dim=cfg.value_dim, readonly=True)

    try:
        # Co-hosted zero-copy path: reuse engine + engine.store directly
        service = CompiledSiteService.from_t2_state(
            state_path=state_path,
            release_root=tmp_path / 'releases',
            engine=engine,
            store=engine.store,
            device='cpu',
            scoped_kb=scoped_kb,
            native_query_projector=nqp,
        )
        assert service.compiler.engine is engine
        assert service.compiler.engine.store is engine.store

        # 1) Standalone t3_server answers both /health and /v1/natlang/compile-site/health
        standalone = make_http_server(service, host='127.0.0.1', port=0)
        s_port = standalone.server_address[1]
        s_thread = threading.Thread(target=standalone.serve_forever, daemon=True)
        s_thread.start()
        try:
            st1, h1 = _http_json(f'http://127.0.0.1:{s_port}/health')
            st2, h2 = _http_json(f'http://127.0.0.1:{s_port}/v1/natlang/compile-site/health')
            assert st1 == 200 and st2 == 200 and h1 == h2
            assert h1['ok'] is True and h1['hasBasis'] is True and h1['hasKb'] is True
        finally:
            standalone.shutdown()
            standalone.server_close()

        # 2) Co-hosted serve/http.py with compile_site_service=None keeps routes 404 (default OFF)
        engine.start()
        plain_server = serve_http(engine, '127.0.0.1', 0)
        p_port = plain_server.server_address[1]
        p_thread = threading.Thread(target=plain_server.serve_forever, daemon=True)
        p_thread.start()
        try:
            _, info_plain = _http_json(f'http://127.0.0.1:{p_port}/v1/neuralese/info')
            assert 'compiler.compile-site' not in info_plain['capabilities']
            assert 'compile_site' not in info_plain
            with pytest.raises(urllib.error.HTTPError) as exc_info:
                _http_json(f'http://127.0.0.1:{p_port}/v1/natlang/compile-site/health')
            assert exc_info.value.code == 404
        finally:
            plain_server.shutdown()
            plain_server.server_close()

        # 3) Co-hosted serve/http.py with compile_site_service mounted shares engine.store seamlessly
        cohosted = serve_http(engine, '127.0.0.1', 0, compile_site_service=service)
        c_port = cohosted.server_address[1]
        c_thread = threading.Thread(target=cohosted.serve_forever, daemon=True)
        c_thread.start()
        try:
            _, info_co = _http_json(f'http://127.0.0.1:{c_port}/v1/neuralese/info')
            assert 'compiler.compile-site' in info_co['capabilities']
            assert info_co['compile_site']['compilerSha'] == service.compiler_sha
            assert info_co['compile_site']['policySha'] == service.policy_sha

            st_h, health = _http_json(f'http://127.0.0.1:{c_port}/v1/natlang/compile-site/health')
            assert st_h == 200 and health['ok'] is True and health['compilerSha'] == service.compiler_sha

            st_c, compiled = _http_json(
                f'http://127.0.0.1:{c_port}/v1/natlang/compile-site',
                method='POST',
                body={'site_id': 'site-f', 'header': header, 'messages': messages, 'scopes': ['natlang:global']},
                headers={'x-natlang-owner': 'test-owner'},
            )
            assert st_c == 200
            assert compiled['mode'] == 'mode-p'
            assert compiled['kbHits'] >= 1
            adapter_id = compiled['adapterId']
            state_id = compiled['nativeStateId']
            assert adapter_id.startswith('nnt1_') and state_id.startswith('nzs1_')
            # Immediately visible in the serving engine's shared TensorStore without any PUT:
            assert engine.store.get_native_tensor_artifact(adapter_id) is not None
            assert engine.store.get_native_state(state_id) is not None

            # Immediately servable on /v1/chat/completions on the exact same HTTP server:
            st_chat, chat_resp = _http_json(
                f'http://127.0.0.1:{c_port}/v1/chat/completions',
                method='POST',
                body={
                    'model': engine.model_name,
                    'messages': [
                        {'role': 'system', 'content': 't10 t11'},
                        {'role': 'user', 'content': [{'type': 'native_state', 'id': state_id}]},
                    ],
                    'max_tokens': 4,
                    'temperature': 0.0,
                    'x_natlang_adapters': [{'id': adapter_id, 'scale': 1.0}],
                    'x_natlang_native_state_modes': {state_id: 'same-base-adapter-state'},
                },
            )
            assert st_chat == 200
            assert chat_resp['choices'][0]['message']['role'] == 'assistant'
            assert chat_resp['native_state']['imports'][0]['mode'] == 'same-base-adapter-state'
        finally:
            cohosted.shutdown()
            cohosted.server_close()
            service.close()
            engine.stop()
    finally:
        scoped_kb.close()


def test_sglang_actor_resolves_tensorstore_shared_basis_xs_adapters_end_to_end(tmp_path, monkeypatch):
    """SglangEngine resolves TensorStore `xs` adapters `[{'id': adapterId, 'scale': s}]` into NATLANG_SHARED_BASIS_BCA
    slots, packs exact `{module}.C` safetensors, enforces basis matching, and honors NATLANG_SGLANG_SHARED_BASIS_STORE=0."""
    engine, header, messages, state_path, _kb_path, _adm, _nqp, cfg = _build_t2_fixture(tmp_path, save_best_only=True)
    # Build SglangEngine on the same checkpoint + shared TensorStore
    shared_store = TensorStore(tmp_path / 'shared-store')
    front = load_native_engine(
        str(tmp_path / 'native.pt'),
        device='cpu',
        dtype=engine.backbone.embedding_weight.dtype,
        store=shared_store,
        engine_class=SglangEngine,
    )
    service = CompiledSiteService.from_t2_state(
        state_path=state_path,
        release_root=tmp_path / 'releases',
        engine=engine,
        store=shared_store,
        device='cpu',
    )
    targets_map = adapter_targets(front.shared_model)
    sb_path = tmp_path / 'shared_basis_fp32.safetensors'
    exported = service.export_sglang_shared_basis(sb_path, adapter_targets=targets_map)

    export_manifest = {
        'checkpoint_sha256': front.checkpoint_sha256,
        'dtype': 'float32',
        'weights_sha256': 'w' * 64,
        'serving': {'banned_token_ids': []},
        'producer_embedding': {'input_id_offset': 64},
        'adapter_targets': targets_map,
        'layer_kinds': ['attention' if front.backbone.is_attention(i) else 'finite_convolution'
                        for i in range(front.backbone.num_layers)],
    }
    front.bind_sglang(
        'http://127.0.0.1:19999',
        export_manifest=export_manifest,
        fork={'repository': 'werg/sglang-natlang', 'branch': 'main', 'commit': 'bd8745ced5',
              'declared_commit': 'bd8745ced5', 'dirty': False},
        adapter_slots=0,  # prove shared-basis slots serve without legacy factor slots!
        shared_basis_path=exported['path'],
        shared_basis_slots=8,
    )

    # Compile two distinct sites into the shared TensorStore
    res1 = service.compile_site(site_id='site-1', header=header, messages=messages)
    header2 = 'You are inside this call: g(y: number): number\n\nInstructions:\nDouble y.'
    msgs2 = [{'role': 'system', 'content': 't10 t11'}, {'role': 'user', 'content': header2}]
    res2 = service.compile_site(site_id='site-2', header=header2, messages=msgs2)
    ad1, ad2 = res1['adapterId'], res2['adapterId']
    assert ad1 != ad2

    # SglangEngine recognizes TensorStore xs adapters matching the exported shared basis:
    assert front._is_shared_basis_entries([{'id': ad1, 'scale': 1.0}]) is True
    assert front._is_shared_basis_entries([{'id': ad1, 'scale': 0.6}, {'id': ad2, 'scale': 0.4}]) is True

    req1 = GenerationRequest(
        messages=messages,
        temperature=1.0,
        max_tokens=4,
        rl_capture=True,
        rl_top_k=2,
        native_recording=True,
        request_id='sb-req-1',
        seed=3,
        adapters=[{'id': ad1, 'scale': 1.0}],
    )
    assert front._sglang_reason(req1, [('tokens', [1, 2])]) is None

    # Packed `{module}.C` matches exact linear combination 0.6 * C1 + 0.4 * C2:
    core_path, _core_key = front._sglang_shared_basis_file([{'id': ad1, 'scale': 0.6}, {'id': ad2, 'scale': 0.4}])
    packed = load_file(core_path)
    rec1 = shared_store.get_native_tensor_artifact(ad1).artifact.tensors
    rec2 = shared_store.get_native_tensor_artifact(ad2).artifact.tensors
    expected_c = pack_sglang_shared_basis_cores([(rec1, 0.6, cfg.rank), (rec2, 0.4, cfg.rank)], exported['layout'])
    assert set(packed) == set(expected_c) and len(packed) > 0
    for k, exp in expected_c.items():
        assert torch.allclose(packed[k], exp, atol=1e-6)

    # Full mocked SGLang generate call sends mode='shared_basis' + extra_key + records RL adapter_binding:
    stop = sorted(front.stop_ids)[0]
    reply = [8, stop]
    sent = []
    front._sglang_generate = lambda body: (
        sent.append(body),
        {'output_ids': reply, 'meta_info': {'natlang_top_k': [_sglang_record(-0.5, [t, t + 1], [-0.5, -1.5]) for t in reply]}},
    )[1]
    out = front.generate(req1)
    assert len(sent) == 1
    sent_adapter = sent[0]['sampling_params']['custom_params']['natlang_adapter']
    assert sent_adapter['mode'] == 'shared_basis'
    assert sent_adapter['slot'] == 1
    assert Path(sent_adapter['path']).is_file()
    from natlang_neuralese.serve.sglang_actor import adapter_cache_key
    assert adapter_cache_key(sent[0]).get('extra_key', '').startswith('natlang-adapter:')
    assert out['x_natlang_rl_capture']['adapter_binding']['adapters'][0]['id'] == ad1

    # A different xs adapter whose basis does NOT match shared_basis_fp32.safetensors is NOT routed to shared-basis slots:
    other_adapter_id = create_compiler_adapter(front, cfg.targets, cfg.rank)
    assert front._is_shared_basis_entries([{'id': other_adapter_id, 'scale': 1.0}]) is False

    # Opt-out env var NATLANG_SGLANG_SHARED_BASIS_STORE=0 disables automatic store resolution:
    monkeypatch.setenv('NATLANG_SGLANG_SHARED_BASIS_STORE', '0')
    assert front._is_shared_basis_entries([{'id': ad1, 'scale': 1.0}]) is False
    # Explicit shared_basis_cores file entries still work under the opt-out:
    assert front._is_shared_basis_entries([{'id': 'explicit', 'shared_basis_cores': core_path, 'scale': 1.0}]) is True


def test_serve_native_checkpoint_t3_flags_and_auto_export_basis(tmp_path):
    """serve_native_checkpoint parses --t3-* flags (default None), reuses native engine with zero duplicate copy,
    and auto-exports shared_basis_fp32.safetensors under --engine sglang when --sglang-shared-basis-slots > 0."""
    spec = importlib.util.spec_from_file_location(
        'serve_native_checkpoint',
        Path(__file__).resolve().parents[2] / 'scripts/neuralese_data/serve_native_checkpoint.py',
    )
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    parser = mod.build_parser()
    defaults = parser.parse_args(['--checkpoint', str(tmp_path / 'native.pt'), '--checkpoint-sha256', '0' * 64])
    assert defaults.t3_compiler_state is None
    assert defaults.t3_kb is None
    assert defaults.t3_native_query_projector is None
    assert defaults.t3_release_root is None
    assert defaults.t3_device is None
    assert mod.build_t3_compile_site_service(None, defaults, tmp_path / 'native.pt') is None

    engine, _header, _messages, state_path, _kb_path, _adm, _nqp, _cfg = _build_t2_fixture(tmp_path, save_best_only=False)
    # 1) Under --engine native, build_t3_compile_site_service reuses the loaded engine directly:
    native_args = parser.parse_args([
        '--checkpoint', str(tmp_path / 'native.pt'),
        '--checkpoint-sha256', engine.checkpoint_sha256,
        '--device', 'cpu',
        '--engine', 'native',
        '--t3-compiler-state', str(state_path),
        '--t3-release-root', str(tmp_path / 't3-native'),
    ])
    svc_native = mod.build_t3_compile_site_service(engine, native_args, tmp_path / 'native.pt')
    assert svc_native is not None
    assert svc_native.compiler.engine is engine
    assert svc_native.compiler.engine.store is engine.store

    # 2) Under --engine sglang with --sglang-shared-basis-slots 16 and no explicit --sglang-shared-basis,
    #    build_t3_compile_site_service auto-exports shared_basis_fp32.safetensors:
    sglang_args = parser.parse_args([
        '--checkpoint', str(tmp_path / 'native.pt'),
        '--checkpoint-sha256', engine.checkpoint_sha256,
        '--base', str(tmp_path / 'base'),
        '--device', 'cpu',
        '--engine', 'sglang',
        '--sglang-shared-basis-slots', '16',
        '--t3-compiler-state', str(state_path),
        '--t3-release-root', str(tmp_path / 't3-sglang'),
    ])
    svc_sglang = mod.build_t3_compile_site_service(engine, sglang_args, tmp_path / 'native.pt')
    assert svc_sglang is not None
    assert sglang_args.sglang_shared_basis is not None
    exported_path = Path(sglang_args.sglang_shared_basis)
    assert exported_path.name == 'shared_basis_fp32.safetensors' and exported_path.is_file()
    meta = read_sglang_shared_basis_metadata(exported_path)
    assert meta['basis_id'] == svc_sglang.compiler.basis_module.basis_id
    assert len(meta['modules']) > 0


def test_t3_seed_kb_serving_and_variational_rollout_to_kb_grpo_end_to_end(tmp_path):
    """End-to-end verification of:
      1) SeedKnowledgeBase wired through serve_native_checkpoint --t3-seed-kb & CompiledSiteService HTTP worker thread.
      2) Production POST /v1/natlang/compile-site with sample_variational + sample_retrieval emitting exact
         on-policy (z_sample, old_log_q, query_key, candidate_keys, retrieved_indices, entry_candidate_idx, old_ret_log_p).
      3) train_kb_only_rl consuming those exact rollouts, activating the Plackett-Luce retrieval key RL branch
         (updating entry.key in SQLite), and fail-closed refusing held task IDs."""
    from hindsight_kb.kb.base import Record
    from hindsight_kb.kb.sqlite import SQLiteKB
    from natlang_neuralese.compiler.hkb_bridge import SeedKnowledgeBase, record_key

    engine, header, messages, state_path, kb_path, admission, nqp_path, cfg = _build_t2_fixture(
        tmp_path, save_best_only=True,
    )

    # 1. Build a pre-embedded SeedKnowledgeBase matching cfg.key_dim / cfg.value_dim & wire via serve_native_checkpoint
    seed_path = tmp_path / 'seed-000000002.sqlite'
    raw_seed = SQLiteKB(seed_path, cfg.key_dim, cfg.value_dim, index='exact')
    # Align seed record key with the NQP's query direction on this header so retrieval hits > 0
    nqp_ckpt = torch.load(nqp_path, map_location='cpu', weights_only=True)
    nqp = NativeQueryProjector(
        tap_dims=tuple(nqp_ckpt['tap_dims']), key_dim=nqp_ckpt['key_dim'], hidden_dim=nqp_ckpt['hidden_dim'],
        tap_source=str(nqp_ckpt.get('tap_source', 'state')), tap_names=tuple(nqp_ckpt.get('tap_names') or ()),
    )
    nqp.load_state_dict(nqp_ckpt['state_dict'], strict=True)
    nqp.eval()
    init_sid = init_header_state(engine, messages, [], header)
    init_block = engine.store.get_native_state(init_sid).block
    from natlang_neuralese.compiler.compiled_site import init_block_values
    init_vals = init_block_values(init_block)
    q_dir = nqp([init_vals[name].float().flatten(1)[None] for name in nqp.tap_names])[0].detach().cpu()

    raw_seed.upsert([
        Record(101, q_dir, torch.ones(cfg.value_dim), scope='agentic', metadata={'tier': 'consolidated'}),
    ])
    raw_seed.conn.execute('UPDATE records SET support=250 WHERE id=101')
    raw_seed.conn.commit()
    raw_seed.close()

    spec_srv = importlib.util.spec_from_file_location(
        'serve_native_checkpoint_seed',
        Path(__file__).resolve().parents[2] / 'scripts/neuralese_data/serve_native_checkpoint.py',
    )
    srv_mod = importlib.util.module_from_spec(spec_srv)
    assert spec_srv and spec_srv.loader
    spec_srv.loader.exec_module(srv_mod)

    parser = srv_mod.build_parser()
    seed_args = parser.parse_args([
        '--checkpoint', str(tmp_path / 'native.pt'),
        '--checkpoint-sha256', engine.checkpoint_sha256,
        '--device', 'cpu',
        '--engine', 'native',
        '--t3-compiler-state', str(state_path),
        '--t3-seed-kb', str(seed_path),
        '--t3-seed-kb-scopes', 'agentic',
        '--t3-seed-kb-index', 'exact',
        '--t3-native-query-projector', str(nqp_path),
        '--t3-release-root', str(tmp_path / 't3-seed-releases'),
    ])
    svc_seed = srv_mod.build_t3_compile_site_service(engine, seed_args, tmp_path / 'native.pt')
    assert svc_seed is not None
    assert svc_seed.compiler.seed_kb is not None
    hp = svc_seed.health_payload()
    assert hp['hasKb'] is True and hp['hasSeedKb'] is True and hp['hasScopedKb'] is False

    # Serve over multi-threaded HTTP server (verifies thread-local SeedKnowledgeBase worker affinity!)
    server = make_http_server(svc_seed, host='127.0.0.1', port=0)
    port = server.server_address[1]
    t_srv = threading.Thread(target=server.serve_forever, daemon=True)
    t_srv.start()
    try:
        req_body = json.dumps({
            'site_id': 'seed-site',
            'header': header,
            'messages': messages,
            'scopes': [],
            'max_kb_slots': 4,
        }).encode('utf-8')
        req = urllib.request.Request(
            f'http://127.0.0.1:{port}/v1/natlang/compile-site',
            data=req_body,
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            seed_res = json.loads(resp.read().decode('utf-8'))
        assert seed_res['kbHits'] >= 1
        assert seed_res['nativeStateId'] is not None
    finally:
        server.shutdown()
        server.server_close()
        svc_seed.close()
        svc_seed.compiler.seed_kb.close()

    # 2. Populate ScopedExperienceKB with 3 variational entries & capture real stochastic rollouts over HTTP
    kb_rl_path = tmp_path / 'rl-scoped.sqlite'
    known_ids = frozenset({'t_seed_1', 't_seed_2', 't_seed_3', 'task_train_1', 'held_secret_task'})
    held_manifest_path = tmp_path / 'held-manifest.json'
    held_manifest_path.write_text(
        json.dumps({'tasks': [{'id': 'held_secret_task'}], 'excluded_split_groups': []}),
        encoding='utf-8',
    )
    adm_open = HeldAdmission(known=known_ids, excluded=frozenset({'held_secret_task'}))
    k1 = torch.nn.functional.normalize(q_dir + 0.05 * torch.randn(cfg.key_dim), dim=-1)
    k2 = torch.nn.functional.normalize(q_dir + 0.25 * torch.randn(cfg.key_dim), dim=-1)
    k3 = torch.nn.functional.normalize(q_dir + 0.40 * torch.randn(cfg.key_dim), dim=-1)
    with ScopedExperienceKB(kb_rl_path, admission=adm_open, key_dim=cfg.key_dim, value_dim=cfg.value_dim) as kb_w:
        for idx, (rid, tid, kv, mv) in enumerate([
            ('e1', 't_seed_1', k1, torch.ones(cfg.value_dim) * 0.5),
            ('e2', 't_seed_2', k2, torch.zeros(cfg.value_dim)),
            ('e3', 't_seed_3', k3, -torch.ones(cfg.value_dim) * 0.5),
        ]):
            kb_w.add(ExperienceEntry(
                record_id=rid, scope='natlang:global', key=kv, value=mv,
                text=f'lesson {idx}', task_ids=(tid,), log_sigma=torch.full((cfg.value_dim,), -1.2),
            ))

    kb_ro = ScopedExperienceKB(kb_rl_path, admission=adm_open, key_dim=cfg.key_dim, value_dim=cfg.value_dim, readonly=True)
    svc_rl = CompiledSiteService.from_t2_state(
        state_path=state_path, release_root=tmp_path / 't3-rl-releases', engine=engine, store=engine.store,
        device='cpu', dtype=None, scoped_kb=kb_ro, native_query_projector=nqp,
    )
    rollout_rows = []
    try:
        for seed_i in range(6):
            res = svc_rl.compile_site(
                site_id='rl-site', header=header, messages=messages, scopes=('natlang:global',),
                max_kb_slots=2, sample_variational=True, sample_retrieval=True,
                retrieval_temperature=0.5, sample_seed=(None if seed_i == 5 else 100 + seed_i),
            )
            vr = res.get('variationalRollout')
            assert vr is not None and len(vr['entries']) == 2
            # Assign deterministic reward spread across rollouts (even seeds win, odd seeds lose)
            for ent in vr['entries']:
                reward = 1.0 if (seed_i % 2 == 0) else 0.0
                rollout_rows.append({**ent, 'group': 'task_train_1', 'split': 'student_train', 'reward': reward})
    finally:
        svc_rl.close()
        kb_ro.close()

    # Verify distinct samples were recorded with full retrieval metadata
    e1_rows = [r for r in rollout_rows if r['record_id'] == 'e1']
    assert len(e1_rows) >= 2
    assert e1_rows[0]['z_sample'] != e1_rows[1]['z_sample']
    assert 'candidate_keys' in e1_rows[0] and 'retrieved_indices' in e1_rows[0] and 'entry_candidate_idx' in e1_rows[0]

    # 3. Feed exact production rollouts into train_kb_only_rl.main -> retrieval RL updates entry.key + fail-closed held check
    cli_spec = importlib.util.spec_from_file_location(
        'train_kb_only_rl_e2e',
        Path(__file__).resolve().parents[2] / 'scripts/neuralese_data/train_kb_only_rl.py',
    )
    cli_mod = importlib.util.module_from_spec(cli_spec)
    assert cli_spec and cli_spec.loader
    cli_spec.loader.exec_module(cli_mod)

    # First verify fail-closed refusal of a held task ID in rollouts
    held_rollouts_path = tmp_path / 'held-rollouts.jsonl'
    held_rollouts_path.write_text(
        json.dumps({**e1_rows[0], 'group': 'held_secret_task'}) + '\n', encoding='utf-8',
    )
    with pytest.raises(ValueError, match='refusing held rollout task'):
        cli_mod.main([
            '--kb', str(kb_rl_path), '--rollouts', str(held_rollouts_path),
            '--held-manifest', str(held_manifest_path),
            '--key-dim', str(cfg.key_dim), '--value-dim', str(cfg.value_dim),
        ])

    # Now run on clean train rollouts and confirm BOTH value and retrieval key updated!
    with ScopedExperienceKB(kb_rl_path, admission=adm_open, key_dim=cfg.key_dim, value_dim=cfg.value_dim, readonly=True) as kb_chk:
        key_before = kb_chk.kb.fetch_records([record_key('natlang:global', 'e1')], scope='natlang:global')[0].key.clone()

    rollouts_path = tmp_path / 'train-rollouts.jsonl'
    rollouts_path.write_text('\n'.join(json.dumps(r) for r in rollout_rows) + '\n', encoding='utf-8')
    out_summary = tmp_path / 'rl-out.json'
    assert cli_mod.main([
        '--kb', str(kb_rl_path), '--rollouts', str(rollouts_path),
        '--held-manifest', str(held_manifest_path),
        '--key-dim', str(cfg.key_dim), '--value-dim', str(cfg.value_dim),
        '--steps-per-entry', '4', '--key-lr', '0.05', '--retrieval-temperature', '0.5',
        '--out', str(out_summary),
    ]) == 0
    summary = json.loads(out_summary.read_text(encoding='utf-8'))
    assert summary['entries_updated'] >= 1
    e1_rep = next(e for e in summary['entries'] if e['record_id'] == 'e1')
    assert e1_rep['key_updated'] is True
    assert e1_rep['retrieval_rollouts'] >= 2.0

    with ScopedExperienceKB(kb_rl_path, admission=adm_open, key_dim=cfg.key_dim, value_dim=cfg.value_dim, readonly=True) as kb_chk:
        key_after = kb_chk.kb.fetch_records([record_key('natlang:global', 'e1')], scope='natlang:global')[0].key.clone()
    assert not torch.allclose(key_before, key_after, atol=1e-6)

    # 4. Cache key includes messages and tools (same site_id + header with different context MUST NOT collide!)
    svc_cache = CompiledSiteService.from_t2_state(
        state_path=state_path, release_root=tmp_path / 't3-cache-releases', engine=engine, store=engine.store,
        device='cpu', dtype=None,
    )
    try:
        msgs_a = [{'role': 'system', 'content': 't10 t11'}, {'role': 'user', 'content': header}]
        msgs_b = [{'role': 'system', 'content': 't12 t13 t14'}, {'role': 'user', 'content': header}]
        tools_b = [{'type': 'function', 'function': {'name': 't15', 'parameters': {'type': 'object'}}}]
        r_a = svc_cache.compile_site(site_id='same-site', header=header, messages=msgs_a, tools=[])
        r_b = svc_cache.compile_site(site_id='same-site', header=header, messages=msgs_b, tools=[])
        r_t = svc_cache.compile_site(site_id='same-site', header=header, messages=msgs_a, tools=tools_b)
        assert len({r_a['cacheKey'], r_b['cacheKey'], r_t['cacheKey']}) == 3
        assert len(svc_cache.compiler._cache) == 3
        assert r_a['nativeStateId'] != r_b['nativeStateId']
    finally:
        svc_cache.close()

