"""CPU unit tests for the prompt-compression bottleneck, low-DOF subspace head,
support-trace conditioning, .nnt release donor loading, and general-training joint compiler hook."""
from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
import torch
from torch import nn

from test_native_serving_adapters import engine_fixture
from natlang_neuralese.compiler.compiled_site import (
    CompiledSiteConfig,
    CompiledSiteHead,
    compile_release,
    create_compiler_adapter,
    create_learned_compiler_basis,
    create_learned_compiler_basis_from_subspace,
    effective_compressed_tokens,
    init_block_values,
    init_header_state,
    items_graph,
    make_compressed_stub_block,
    site_loss,
    state_layout,
)
from natlang_neuralese.compiler.general_train_hook import (
    GeneralCompilerHook,
    GeneralCompilerHookConfig,
    detect_header_token_span,
    splice_compressed_header_chain,
)
from natlang_neuralese.compiler.live_kb_writer import LiveExperienceWriter, _engine_embedding_weight
from natlang_neuralese.compiler.run_t2 import Sites, ablation, build_support_trace_slots
from natlang_neuralese.model.native_adapters import create_adapter, target_parameters
from natlang_neuralese.tune.build import persist_artifacts
from natlang_neuralese.tune.low_dof import FactorSubspaceBasis, _load_factor_dir, extract_factor_basis

LONG_HEADER = 't20 t21 t22 t23 t24 t25'
OTHER_HEADER = 't26 t27 t28 t29 t30 t31'


def _call(header: str = LONG_HEADER):
    return [{'role': 'system', 'content': 't10 t11'}, {'role': 'user', 'content': 't12 ' + header + ' t13'}]


def test_prompt_compression_bottleneck_replaces_header_tokens_and_exports_compact_release(tmp_path: Path):
    engine = engine_fixture(tmp_path, 'lfm', service_template=True)
    init_state = init_header_state(engine, _call(), [], LONG_HEADER)
    init_block = engine.store.get_native_state(init_state).block
    n_hdr = len(init_block.token_ids)
    assert n_hdr >= 4

    k_cap = 2
    assert effective_compressed_tokens(init_block, k_cap) == k_cap
    assert effective_compressed_tokens(init_block, n_hdr + 10) == n_hdr  # never expands short headers

    stub_block = make_compressed_stub_block(init_block, k_cap)
    assert len(stub_block.token_ids) == k_cap
    assert float(stub_block.embeddings.abs().sum()) == 0.0
    for layer in stub_block.layers:
        for f in ('gated_inputs', 'raw_k', 'v'):
            if f in layer:
                assert layer[f].shape[0] == k_cap
                assert float(layer[f].abs().sum()) == 0.0
    stub_id = engine.store.put_native_state(stub_block).id

    comp_graph = items_graph(
        engine, [('tok', 4), ('block', stub_id), ('tok', 5)], [('tok', 8), ('tok', 9)],
        stub_id, k_cap, graph_id='cmp', source_groups=['g'],
    )
    site = {'graph': comp_graph, 'state_id': stub_id, 'stub_block': stub_block}

    targets = tuple(sorted(target_parameters(engine.shared_model)))
    config = CompiledSiteConfig(
        layout=tuple(state_layout(init_block)), targets=targets, rank=2, num_slots=4,
        value_dim=16, key_dim=8, num_heads=2, compressed_tokens=k_cap,
    )
    assert CompiledSiteConfig.from_dict(config.to_dict()) == config
    torch.manual_seed(0)
    head = CompiledSiteHead(config)
    adapter = create_compiler_adapter(engine, targets, 2)

    # Step 0: joint == base_stripped (zero-initialized state_out & core_out)
    base_stripped = site_loss(engine, head, site, adapter_id=adapter, init_block=init_block, kv=False, adapter=False)
    joint0 = site_loss(engine, head, site, adapter_id=adapter, init_block=init_block)
    assert joint0 == pytest.approx(base_stripped, rel=1e-6, abs=1e-7)

    # Train: loss drops and gradients reach compressed_queries, state_out, core_out, and HeaderEncoder
    opt = torch.optim.Adam(head.parameters(), lr=1e-2)
    losses = []
    for _ in range(6):
        opt.zero_grad()
        losses.append(site_loss(engine, head, site, adapter_id=adapter, init_block=init_block, backward=True))
        opt.step()
    assert losses[-1] < losses[0]
    assert head.compressed_queries.grad is not None and float(head.compressed_queries.grad.abs().sum()) > 0
    assert sum(float(p.grad.abs().sum()) for p in head.encoder.parameters() if p.grad is not None) > 0

    # Release writes the compact K-token .nzs state and reproduces exact trained loss when served!
    head.eval()
    trained = site_loss(engine, head, site, adapter_id=adapter, init_block=init_block)
    rel = compile_release(
        engine, head, adapter_id=adapter, init_block=init_block, out=tmp_path / 'rel_cmp',
        site_id='s-cmp', provenance={},
    )
    assert rel['compression']['header_tokens'] == n_hdr
    assert rel['compression']['compiled_tokens'] == k_cap
    assert rel['compression']['header_tokens_saved'] == n_hdr - k_cap
    assert rel['compression']['header_compression_ratio'] == pytest.approx(n_hdr / k_cap, rel=1e-3)

    released_state = rel['softStates']['soft:instructions']['state']
    released_art = rel['artifacts'][0]['artifact']
    stored = engine.store.get_native_state(released_state).block
    assert len(stored.token_ids) == k_cap

    from natlang_neuralese.serve.native_grad import native_graph_gradient
    served_graph = json.loads(json.dumps(comp_graph).replace(stub_id, released_state))
    body = {
        'schema': 'natlang.native-gradient-request/1', 'native_identity': engine.native_identity,
        'graph': served_graph, 'invocation_adapters': {'turn': [{'id': released_art, 'scale': 1.0}]},
        'adapter_gradient_precision': 'fp32',
        'native_state_modes': {released_state: 'same-base-adapter-state'},
    }
    served = native_graph_gradient(
        engine, body, None,
        evaluation_callback=lambda loss, _g, _m: float(loss.detach()),
        evaluation_target_specs={'s': {'kind': 'native-state', 'id': released_state}},
    )
    assert served == pytest.approx(trained, rel=1e-5, abs=1e-6)


def test_low_dof_subspace_prediction_and_tune_release_donor_loading(tmp_path: Path):
    engine = engine_fixture(tmp_path, 'lfm', service_template=True)
    init_state = init_header_state(engine, _call(), [], LONG_HEADER)
    init_block = engine.store.get_native_state(init_state).block
    targets = tuple(sorted(target_parameters(engine.shared_model)))

    # Build a synthetic program_tune.py .nnt release directory and verify low_dof._load_factor_dir loads it!
    from natlang_neuralese.model.native_artifact import NativeTensorArtifact
    free_rec = create_adapter(engine, {'kind': 'free-lora', 'rank': 2, 'alpha': 4.0, 'parameter_names': list(targets)})
    # Re-put with non-zero lora_B so content-addressed .nnt hash matches and SVD has non-trivial directions
    new_tensors = {
        k: (torch.randn_like(t) * 0.1 if k.startswith('lora_B.') else t.clone())
        for k, t in free_rec.artifact.tensors.items()
    }
    stored_rec = engine.store.put_native_tensor_artifact(NativeTensorArtifact(
        free_rec.artifact.kind, free_rec.artifact.native_identity, new_tensors,
        free_rec.artifact.source_artifact_id, free_rec.artifact.provenance,
    ))
    rel_dir = tmp_path / 'donor_release'
    persist_artifacts(engine, [stored_rec.id], rel_dir / 'artifacts', rel_dir / 'states')
    (rel_dir / 'result.json').write_text(json.dumps({
        'schema': 'natlang.tune.build-result/1',
        'artifacts': [{'artifact': stored_rec.id, 'node': 'tree:'}],
    }))

    entries, meta = _load_factor_dir(rel_dir)
    assert meta['source'] == 'tune-release'
    assert len(entries) == len(targets)

    basis = extract_factor_basis([str(rel_dir)], max_rank=2, max_components=4, include_family_slices=False)
    basis_dir = tmp_path / 'subspace_basis'
    basis.save(basis_dir)

    learned_basis = create_learned_compiler_basis_from_subspace(engine, basis_dir, targets, rank=2)
    stub = make_compressed_stub_block(init_block, 2)
    stub_id = engine.store.put_native_state(stub).id
    graph = items_graph(
        engine, [('tok', 4), ('block', stub_id), ('tok', 5)], [('tok', 8), ('tok', 9)],
        stub_id, 2, graph_id='sub', source_groups=['g'],
    )
    site = {'graph': graph, 'state_id': stub_id, 'stub_block': stub}

    # Test BOTH trainable and frozen subspace components
    for learn_comp in (True, False):
        cfg = CompiledSiteConfig(
            layout=tuple(state_layout(init_block)), targets=targets, rank=2, num_slots=4,
            value_dim=16, key_dim=8, num_heads=2, compressed_tokens=2,
            subspace_components=basis.num_components, learn_subspace_components=learn_comp,
        )
        head = CompiledSiteHead(cfg)
        loaded = head.load_subspace_basis(basis_dir)
        assert loaded == len(targets)
        out0 = head(init_block_values(init_block))
        assert out0.subspace_coeffs is not None and out0.subspace_coeffs.shape == (basis.num_components,)
        assert float(out0.subspace_coeffs.abs().max()) == 0.0
        assert all(float(c.abs().max()) == 0.0 for c in out0.cores.values())

        opt = torch.optim.Adam(head.parameters(), lr=1e-2)
        losses = []
        for _ in range(4):
            opt.zero_grad()
            losses.append(site_loss(
                engine, head, site, adapter_id=learned_basis.adapter_id, init_block=init_block,
                basis_module=learned_basis, backward=True,
            ))
            opt.step()
        assert losses[-1] < losses[0]
        assert head.coeff_out.weight.grad is not None and float(head.coeff_out.weight.grad.abs().sum()) > 0
        if learn_comp:
            assert head.subspace_components is not None
        else:
            assert head.subspace_components is None


def test_support_trace_conditioning_and_ablation_compression_metrics(tmp_path: Path):
    engine = engine_fixture(tmp_path, 'lfm', service_template=True)
    run_dir = tmp_path / 'run'
    run_dir.mkdir()
    sites = Sites(engine, run_dir, compressed_tokens=2)

    # Two distinct sites, 3 calls each on disjoint tasks & source_groups
    rows = []
    for s_idx, hdr in enumerate((LONG_HEADER, OTHER_HEADER)):
        for i in range(3):
            rows.append({
                'key': f's{s_idx}_k{i}', 'site': f'site_{s_idx}', 'split': 'dev-seen' if i == 2 else 'train',
                'source_kind': 'rollout', 'task_id': f'task_{s_idx}_{i}', 'family': f'fam_{s_idx}',
                'source_groups': [f'sg_{s_idx}_{i}'], 'header': hdr, 'scope_header': hdr, 'body_header': '',
                'messages': _call(hdr), 'tools': [], 'target': {'role': 'assistant', 'content': f't{8 + s_idx}'},
                'experience_text': f't{30 + s_idx} t{40 + i}',
            })
    train_rows = [r for r in rows if r['split'] == 'train']
    dev_rows = [r for r in rows if r['split'] != 'train']

    # Verify Sites builds compressed graphs with exact token accounting
    site_obj = sites.row(train_rows[0])
    assert site_obj['header_tokens'] > site_obj['compiled_header_tokens'] == 2
    assert site_obj['prompt_tokens_full'] > site_obj['prompt_tokens_compiled']

    block = sites.block(train_rows[0])
    targets = tuple(sorted(target_parameters(engine.shared_model)))
    cfg = CompiledSiteConfig(
        layout=tuple(state_layout(block)), targets=targets, rank=2, num_slots=4,
        value_dim=16, key_dim=8, num_heads=2, compressed_tokens=2,
        subspace_components=4, support_conditioning=True,
    )
    torch.manual_seed(2)
    head = CompiledSiteHead(cfg)
    writer = LiveExperienceWriter(
        int(_engine_embedding_weight(engine).shape[-1]), value_dim=16, key_dim=8, num_heads=2, hidden_dim=16,
    )
    basis = create_learned_compiler_basis(engine, targets, rank=2)

    # Verify build_support_trace_slots enforces disjoint task & source_groups
    chosen: list[str] = []
    sup = build_support_trace_slots(engine, writer, dev_rows[0], train_rows, k_support=2, chosen=chosen)
    assert len(chosen) == 2
    assert set(chosen) == {'s0_k0', 's0_k1'}
    assert sup['z_support'].shape == (1, 2, 16)

    # One backward step verifies gradient reaches support_type_emb and writer
    opt = torch.optim.Adam(list(head.parameters()) + list(writer.parameters()), lr=1e-2)
    for _ in range(3):
        opt.zero_grad()
        sup_step = build_support_trace_slots(engine, writer, dev_rows[0], train_rows, k_support=2)
        site_loss(
            engine, head, sites.row(dev_rows[0]), adapter_id=basis.adapter_id, init_block=block,
            basis_module=basis, **sup_step, backward=True,
        )
        opt.step()
    assert head.support_type_emb.grad is not None and float(head.support_type_emb.grad.abs().sum()) > 0
    assert sum(float(p.grad.abs().sum()) for p in writer.parameters() if p.grad is not None) > 0

    # Run ablation: verifies base_full, base (stripped), shuffled_support, and compression metrics!
    res = ablation(
        engine, head, sites, dev_rows, basis.adapter_id, step=3, others=dev_rows,
        basis_module=basis, writer=writer, peer_pool=train_rows, seed=0, k_pos=1, k_neg=1, k_support=2,
    )
    assert res['mean_ce']['base_full'] is not None
    assert res['mean_ce']['base'] is not None
    assert res['mean_ce']['shuffled_support'] is not None
    assert res['compression']['compressed_tokens_cap'] == 2
    assert res['compression']['mean_header_tokens'] > res['compression']['mean_compiled_tokens'] == 2.0
    assert res['compression']['mean_header_tokens_saved'] > 0
    assert res['compression']['mean_header_compression_ratio'] > 1.0
    assert res['compression']['mean_prompt_savings_pct'] > 0.0


class _TinyWordTokenizer:
    """Whitespace word tokenizer for fast CPU testing of GeneralCompilerHook."""

    def __init__(self, words: list[str]):
        self.vocab = list(dict.fromkeys(words))
        self._id = {w: i for i, w in enumerate(self.vocab)}

    def encode(self, text: str, add_special_tokens: bool = False) -> list[int]:
        return [self._id[w] for w in text.split(' ') if w in self._id]

    def decode(self, ids) -> str:
        return ' '.join(self.vocab[int(i)] for i in ids)


class _TinyCausalLM(nn.Module):
    """Minimal causal LM exposing get_input_embeddings(), model(inputs_embeds=...), and lm_head."""

    def __init__(self, vocab_size: int, hidden_dim: int):
        super().__init__()
        self.embed = nn.Embedding(vocab_size, hidden_dim)
        self.proj = nn.Linear(hidden_dim, hidden_dim)
        self.lm_head = nn.Linear(hidden_dim, vocab_size, bias=False)
        self.config = SimpleNamespace(hidden_size=hidden_dim)

    def get_input_embeddings(self):
        return self.embed

    def model(self, inputs_embeds: torch.Tensor, use_cache: bool = False):
        # Causal prefix mixing so downstream target positions genuinely read compressed header tokens.
        seq_len = inputs_embeds.shape[1]
        weights = torch.tril(torch.ones((seq_len, seq_len), device=inputs_embeds.device, dtype=inputs_embeds.dtype))
        weights = weights / weights.sum(dim=-1, keepdim=True)
        mixed = torch.matmul(weights, inputs_embeds)
        h = torch.tanh(self.proj(mixed))
        return SimpleNamespace(last_hidden_state=h)


def test_general_training_joint_compiler_hook_compresses_and_co_adapts(tmp_path: Path):
    prompt_text = (
        'sys_tok0 sys_tok1 '
        'You are inside this call: f(x): string Instructions: rule1 rule2 rule3 rule4 rule5 rule6 rule7 rule8 '
        '\n\nIn eval you can use x input_val'
    )
    tok = _TinyWordTokenizer(prompt_text.split(' ') + ['ans0', 'ans1'])
    prompt_ids = tok.encode(prompt_text)
    target_ids = tok.encode('ans0 ans1')
    full_ids = np.asarray(prompt_ids + target_ids, dtype=np.int32)

    span = detect_header_token_span(full_ids, tok, min_header_tokens=4)
    assert span is not None
    start, end = span
    assert end - start >= 8
    assert end <= len(prompt_ids)

    chain = {
        'ids': full_ids,
        'segs': [(len(prompt_ids), len(target_ids), {'sample': np.asarray(target_ids, dtype=np.int32)})],
        'imports': [], 'sources': {}, 'task': 't1', 'round': 'rl:1',
    }
    model = _TinyCausalLM(len(tok.vocab), hidden_dim=16)

    # Verify site_drop_prob=1.0 leaves all chains uncompiled; site_drop_prob=0.0 compiles them
    hook_drop = GeneralCompilerHook(
        GeneralCompilerHookConfig(hidden_dim=16, compressed_tokens=3, num_slots=4, value_dim=16, num_heads=2,
                                  subspace_components=4, site_drop_prob=1.0, min_header_tokens=4),
        tok, device='cpu', seed=0,
    )
    uncomp, comp, counts = hook_drop.partition_step_chains([chain])
    assert len(uncomp) == 1 and len(comp) == 0 and counts['site_dropped'] == 1

    hook = GeneralCompilerHook(
        GeneralCompilerHookConfig(hidden_dim=16, compressed_tokens=3, num_slots=4, value_dim=16, num_heads=2,
                                  subspace_components=4, site_drop_prob=0.0, min_header_tokens=4, lr=1e-2),
        tok, device='cpu', seed=0,
    )
    uncomp, comp, counts = hook.partition_step_chains([chain])
    assert len(uncomp) == 0 and len(comp) == 1 and counts['compiled'] == 1

    # Jointly optimize BOTH model weights and GeneralPromptBottleneck across 5 steps!
    model_opt = torch.optim.Adam(model.parameters(), lr=1e-2)
    nlls = []
    for _ in range(5):
        model_opt.zero_grad()
        nll, tok_count, summary = hook.backward_compiled_items(model, comp, denominator=float(len(target_ids)))
        assert summary['tokens_saved'] > 0
        assert summary['mean_compression_ratio'] > 1.0
        assert tok_count < len(full_ids)
        assert model.proj.weight.grad is not None and float(model.proj.weight.grad.abs().sum()) > 0
        assert float(hook.module.out_proj.weight.grad.abs().sum()) > 0
        model_opt.step()
        hook.step_optimizer(lr_scale=1.0, clip=1.0)
        nlls.append(nll)
    assert nlls[-1] < nlls[0]

    # Save / load round-trip with strict step & sha256 verification
    ckpt = tmp_path / 'compiler-hook-state.pt'
    sha = hook.save(ckpt, step=5)
    hook2 = GeneralCompilerHook(hook.config, tok, device='cpu', seed=99)
    assert hook2.load(ckpt, expected_step=5, expected_sha256=sha) == 5
    for p1, p2 in zip(hook.module.parameters(), hook2.module.parameters()):
        assert torch.equal(p1, p2)

    # Mismatched step or sha256 MUST fail closed
    with pytest.raises(ValueError, match='step mismatch'):
        hook2.load(ckpt, expected_step=6)
    with pytest.raises(ValueError, match='sha256 mismatch'):
        hook2.load(ckpt, expected_step=5, expected_sha256='0' * 64)


def test_general_compiler_hook_oom_retry_clears_grads_and_replays_exact_subset():
    """OOM retry after compiler backward must zero compiler grads and restore dropout RNG so no failed grads leak."""
    prompt_text = (
        'sys_tok0 sys_tok1 '
        'You are inside this call: f(x): string Instructions: rule1 rule2 rule3 rule4 rule5 rule6 rule7 rule8 '
        '\n\nIn eval you can use x input_val'
    )
    tok = _TinyWordTokenizer(prompt_text.split(' ') + ['ans0', 'ans1'])
    prompt_ids = tok.encode(prompt_text)
    target_ids = tok.encode('ans0 ans1')
    full_ids = np.asarray(prompt_ids + target_ids, dtype=np.int32)
    chains = [
        {
            'ids': full_ids.copy(),
            'segs': [(len(prompt_ids), len(target_ids), {'sample': np.asarray(target_ids, dtype=np.int32)})],
            'task': f't{i}',
        }
        for i in range(6)
    ]

    torch.manual_seed(11)
    model = _TinyCausalLM(len(tok.vocab), hidden_dim=16)
    hook = GeneralCompilerHook(
        GeneralCompilerHookConfig(hidden_dim=16, compressed_tokens=3, num_slots=4, value_dim=16, num_heads=2,
                                  subspace_components=4, site_drop_prob=0.5, min_header_tokens=4, lr=1e-2),
        tok, device='cpu', seed=7,
    )

    # Clean single-attempt reference grads & compiled subset
    entry_rng = hook.snapshot_rng()
    _, ref_comp, _ = hook.partition_step_chains(chains)
    assert len(ref_comp) > 0
    hook.zero_grad()
    model.zero_grad(set_to_none=True)
    hook.backward_compiled_items(model, ref_comp, denominator=float(len(target_ids) * len(ref_comp)))
    ref_grads = [p.grad.detach().clone() if p.grad is not None else None for p in hook.module.parameters()]

    # Simulated OOM after compiler backward: retry restores RNG and zeros compiler grads -> exact match!
    hook.zero_grad()
    model.zero_grad(set_to_none=True)
    hook.restore_rng(entry_rng)
    _, attempt1_comp, _ = hook.partition_step_chains(chains)
    hook.backward_compiled_items(model, attempt1_comp, denominator=float(len(target_ids) * len(attempt1_comp)))
    # OOM occurs here -> on_retry callback fires
    hook.zero_grad()
    model.zero_grad(set_to_none=True)
    hook.restore_rng(entry_rng)

    _, attempt2_comp, _ = hook.partition_step_chains(chains)
    assert [c['task'] for c, _ in attempt2_comp] == [c['task'] for c, _ in ref_comp]
    hook.backward_compiled_items(model, attempt2_comp, denominator=float(len(target_ids) * len(attempt2_comp)))
    for g_ref, p in zip(ref_grads, hook.module.parameters()):
        if g_ref is None:
            assert p.grad is None
        else:
            assert torch.allclose(p.grad, g_ref, atol=1e-6), 'OOM retry leaked gradients from failed attempt'


def test_per_call_live_jit_passes_support_traces_to_compile_release(tmp_path: Path):
    """Live PerCallNeuralHKBCompiler + t3_server must forward support_traces into z_support matching T2 ablation."""
    from natlang_neuralese.compiler.per_call_hkb import PerCallNeuralHKBCompiler
    from natlang_neuralese.compiler.t3_server import CompiledSiteService, compile_site_from_body

    engine = engine_fixture(tmp_path, 'lfm', service_template=True)
    header = (
        'You are inside this call: live_sup(x: string): string\n'
        'Instructions: Resolve x using concise verified idioms.'
    )
    messages = [
        {'role': 'system', 'content': 'You are executing a Natlang function call.'},
        {'role': 'user', 'content': f'{header}\n\nIn eval you can use x.'},
    ]
    sid = init_header_state(engine, messages, [], header)
    init_block = engine.store.get_native_state(sid).block

    cfg = CompiledSiteConfig(
        layout=tuple(state_layout(init_block)),
        targets=tuple(sorted(target_parameters(engine.shared_model)))[:2],
        rank=2,
        num_slots=4,
        value_dim=16,
        key_dim=8,
        num_heads=2,
        adapter_heads=2,
        compressed_tokens=2,
        support_conditioning=True,
    )
    head = CompiledSiteHead(cfg)
    # Give output projections small non-zero weights so support slots measurably affect compiled cores/states
    with torch.no_grad():
        for p in head.parameters():
            if p.abs().max() == 0:
                p.normal_(0.0, 0.05)
    adapter_id = create_compiler_adapter(engine, cfg.targets, cfg.rank)
    writer = LiveExperienceWriter(
        int(_engine_embedding_weight(engine).shape[-1]), value_dim=16, key_dim=8, num_heads=2, hidden_dim=16,
    )

    compiler = PerCallNeuralHKBCompiler(
        engine, head, adapter_id=adapter_id, release_root=tmp_path / 'releases', writer=writer,
    )
    svc = CompiledSiteService(compiler, compiler_sha='csha', policy_sha='psha')

    res_no_sup = compile_site_from_body(svc, {
        'site_id': 'live_sup',
        'header': header,
        'messages': messages,
        'tools': [],
    })
    res_with_sup = compile_site_from_body(svc, {
        'site_id': 'live_sup',
        'header': header,
        'messages': messages,
        'tools': [],
        'support_traces': ['live_sup(x)\nVerified trace: call helper_ok(x)'],
    })
    assert res_no_sup['supportTracesUsed'] == 0
    assert res_with_sup['supportTracesUsed'] == 1
    assert res_no_sup['cacheKey'] != res_with_sup['cacheKey']
    assert res_no_sup['adapterId'] != res_with_sup['adapterId']


def test_detect_header_token_span_handles_long_full_natlang_system_prompt():
    """Full Natlang system prompts + tool schemas exceed 4096 tokens; header detection must reach past 4096."""
    from natlang_neuralese.compiler.general_train_hook import HEADER_OPEN, HEADER_STOPS, detect_header_token_span

    class _WordTok:
        def __init__(self):
            self.vocab: dict[str, int] = {}

        def encode(self, text: str, add_special_tokens: bool = False) -> list[int]:
            out = []
            for ch in text:
                if ch not in self.vocab:
                    self.vocab[ch] = len(self.vocab) + 1
                out.append(self.vocab[ch])
            return out

    tok = _WordTok()
    prefix = [999] * 4300  # simulates >4096-token full Natlang system prompt + tool schemas
    body = tok.encode(f'{HEADER_OPEN} f(x: string): string\nInstructions: Return x.{HEADER_STOPS[0]} x.')
    span = detect_header_token_span(prefix + body, tok)
    assert span is not None
    start, end = span
    assert start == 4300
    assert end > start + 20


def test_backward_compiled_items_chunked_ce_matches_full_ce_gradients():
    """Chunked cross-entropy backward in GeneralCompilerHook must match unchunked CE gradients to fp32 precision."""
    prompt_text = (
        'sys0 sys1 '
        'You are inside this call: g(x): string Instructions: rule1 rule2 rule3 rule4 rule5 rule6 '
        '\n\nIn eval you can use x val'
    )
    targets_text = 't0 t1 t2 t3 t4 t5 t6'
    tok = _TinyWordTokenizer(prompt_text.split(' ') + targets_text.split(' '))
    prompt_ids = tok.encode(prompt_text)
    target_ids = tok.encode(targets_text)
    chain = {
        'ids': np.asarray(prompt_ids + target_ids, dtype=np.int32),
        'segs': [(len(prompt_ids), len(target_ids), {'sample': np.asarray(target_ids, dtype=np.int32)})],
        'imports': [], 'sources': {}, 'task': 't_chunk', 'round': 'rl:1',
    }

    torch.manual_seed(42)
    m_full = _TinyCausalLM(len(tok.vocab), hidden_dim=16)
    torch.manual_seed(42)
    m_chunk = _TinyCausalLM(len(tok.vocab), hidden_dim=16)

    cfg = GeneralCompilerHookConfig(
        hidden_dim=16, compressed_tokens=3, num_slots=4, value_dim=16, num_heads=2,
        subspace_components=0, site_drop_prob=0.0, min_header_tokens=4, lr=1e-2,
    )
    h_full = GeneralCompilerHook(cfg, tok, device='cpu', seed=3)
    h_chunk = GeneralCompilerHook(cfg, tok, device='cpu', seed=3)
    h_chunk.module.load_state_dict(h_full.module.state_dict())

    _, comp_full, _ = h_full.partition_step_chains([chain])
    _, comp_chunk, _ = h_chunk.partition_step_chains([chain])

    nll_full, toks_full, _ = h_full.backward_compiled_items(m_full, comp_full, denominator=7.0, ce_chunk_tokens=1024)
    nll_chunk, toks_chunk, _ = h_chunk.backward_compiled_items(m_chunk, comp_chunk, denominator=7.0, ce_chunk_tokens=2)

    assert toks_full == toks_chunk
    assert abs(nll_full - nll_chunk) < 1e-5
    for p1, p2 in zip(m_full.parameters(), m_chunk.parameters()):
        if p1.grad is not None or p2.grad is not None:
            assert p1.grad is not None and p2.grad is not None
            assert torch.allclose(p1.grad, p2.grad, atol=1e-5, rtol=1e-4)
    for p1, p2 in zip(h_full.module.parameters(), h_chunk.module.parameters()):
        if p1.grad is not None or p2.grad is not None:
            assert p1.grad is not None and p2.grad is not None
            assert torch.allclose(p1.grad, p2.grad, atol=1e-5, rtol=1e-4)


def test_general_compiler_hook_caps_compiled_chains_per_step():
    """Surplus eligible chains above max_compiled_chains_per_step route to uncompiled without dropping any chain."""
    prompt_text = (
        'sys_tok0 sys_tok1 '
        'You are inside this call: h(x): string Instructions: rule1 rule2 rule3 rule4 rule5 rule6 '
        '\n\nIn eval you can use x val'
    )
    tok = _TinyWordTokenizer(prompt_text.split(' ') + ['ans0', 'ans1'])
    prompt_ids = tok.encode(prompt_text)
    target_ids = tok.encode('ans0 ans1')
    chains = [
        {
            'ids': np.asarray(prompt_ids + target_ids, dtype=np.int32),
            'segs': [(len(prompt_ids), len(target_ids), {'sample': np.asarray(target_ids, dtype=np.int32)})],
            'imports': [], 'sources': {}, 'task': f'cap_{i}',
        }
        for i in range(12)
    ]

    cfg_cap = GeneralCompilerHookConfig(
        hidden_dim=16, compressed_tokens=3, num_slots=4, value_dim=16, num_heads=2,
        subspace_components=0, site_drop_prob=0.0, min_header_tokens=4, max_compiled_chains_per_step=4,
    )
    hook_cap = GeneralCompilerHook(cfg_cap, tok, device='cpu', seed=5)
    uncomp, comp, counts = hook_cap.partition_step_chains(chains)
    assert len(comp) == 4
    assert len(uncomp) == 8
    assert counts['compiled'] == 4
    assert counts['capped_to_uncompiled'] == 8
    seen_tasks = {c['task'] for c in uncomp} | {c['task'] for c, _ in comp}
    assert len(seen_tasks) == 12

    # Opt-out: 0 means unlimited
    cfg_unlim = GeneralCompilerHookConfig(
        hidden_dim=16, compressed_tokens=3, num_slots=4, value_dim=16, num_heads=2,
        subspace_components=0, site_drop_prob=0.0, min_header_tokens=4, max_compiled_chains_per_step=0,
    )
    hook_unlim = GeneralCompilerHook(cfg_unlim, tok, device='cpu', seed=5)
    uncomp_u, comp_u, counts_u = hook_unlim.partition_step_chains(chains)
    assert len(comp_u) == 12 and len(uncomp_u) == 0 and counts_u['capped_to_uncompiled'] == 0
    assert GeneralCompilerHookConfig.from_dict(cfg_cap.to_dict()).max_compiled_chains_per_step == 4


def test_save_learner_state_preserves_compiler_sidecar_across_atomic_swap(tmp_path: Path):
    """extra_files must survive save_learner_state's atomic staging-dir swap (regression for .prev rotation)."""
    from natlang_neuralese.train.learner_state import save_learner_state
    from test_lfm3_lora_core import _make_learner

    learner = _make_learner(rank=2, alpha=4.0, seed=1)
    tok = _TinyWordTokenizer(['a', 'b'])
    hook = GeneralCompilerHook(
        GeneralCompilerHookConfig(hidden_dim=8, compressed_tokens=2, num_slots=2, value_dim=8, num_heads=2),
        tok, device='cpu', seed=0,
    )
    state_dir = tmp_path / 'learner-state'
    staging = tmp_path / '.compiler-hook-state.pt.staging'
    for step in (1, 2):
        sha = hook.save(staging, step=step)
        save_learner_state(
            state_dir, learner, learner_step=step, source_checkpoint_id='ckpt',
            extra_files={'compiler-hook-state.pt': staging},
        )
        staging.unlink(missing_ok=True)
        sidecar = state_dir / 'compiler-hook-state.pt'
        assert sidecar.is_file()
        hook2 = GeneralCompilerHook(hook.config, tok, device='cpu', seed=9)
        assert hook2.load(sidecar, expected_step=step, expected_sha256=sha) == step


def test_general_compiler_hook_skips_on_policy_only_chains_and_segments():
    """GeneralCompilerHook must never train hard CE on on_policy_only=True failure chains or segments."""
    prompt_text = (
        'sys0 sys1 '
        'You are inside this call: demo_site(x): string Instructions: rule1 rule2 rule3 rule4 rule5 rule6 '
        '\n\nIn eval you can use x val'
    )
    target_text = 'good_a good_b good_c'
    fail_text = 'bad_x bad_y bad_z'
    tok = _TinyWordTokenizer(prompt_text.split(' ') + target_text.split(' ') + fail_text.split(' '))

    p_ids = tok.encode(prompt_text)
    t_ids = tok.encode(target_text)
    f_ids = tok.encode(fail_text)

    passing_chain = {
        'task': 'pass_1',
        'ids': np.array(p_ids + t_ids, dtype=np.int32),
        'segs': [(len(p_ids), len(t_ids), {'sample': np.array(t_ids, dtype=np.int32)})],
    }
    chain_level_fail = {
        'task': 'fail_chain',
        'on_policy_only': True,
        'ids': np.array(p_ids + f_ids, dtype=np.int32),
        'segs': [(len(p_ids), len(f_ids), {'sample': np.array(f_ids, dtype=np.int32)})],
    }
    seg_level_fail = {
        'task': 'fail_seg',
        'ids': np.array(p_ids + f_ids, dtype=np.int32),
        'segs': [(len(p_ids), len(f_ids), {'sample': np.array(f_ids, dtype=np.int32), 'on_policy_only': True})],
    }

    cfg = GeneralCompilerHookConfig(
        hidden_dim=16, compressed_tokens=3, num_slots=4, value_dim=16, num_heads=2,
        subspace_components=0, site_drop_prob=0.0, min_header_tokens=4, max_compiled_chains_per_step=0,
    )
    hook = GeneralCompilerHook(cfg, tok, device='cpu', seed=7)

    uncomp, comp, counts = hook.partition_step_chains([passing_chain, chain_level_fail, seg_level_fail])
    assert [c['task'] for c, _ in comp] == ['pass_1']
    assert [c['task'] for c in uncomp] == ['fail_chain', 'fail_seg']
    assert counts['skipped_on_policy_only'] == 2
    assert counts['compiled'] == 1

    # Direct backward_compiled_items defense-in-depth: chain-level & all-segment on_policy_only items produce zero grad.
    span = hook.header_span_of(passing_chain)
    assert span is not None
    model = _TinyCausalLM(len(tok.vocab), hidden_dim=16)
    model.zero_grad()
    hook.zero_grad()
    nll, toks, summary = hook.backward_compiled_items(
        model,
        [(chain_level_fail, span), (seg_level_fail, span)],
        denominator=1.0,
    )
    assert nll == 0.0 and toks == 0
    assert summary['compiled_chains'] == 0.0
    assert summary['skipped_on_policy_only'] == 2.0
    assert all(p.grad is None for p in hook.module.parameters())

    # Mixed-segment chain passed directly: on_policy_only segment must contribute 0 to loss and gradients.
    mixed_a = {
        'task': 'mixed',
        'ids': np.array(p_ids + t_ids + f_ids, dtype=np.int32),
        'segs': [
            (len(p_ids), len(t_ids), {'sample': np.array(t_ids, dtype=np.int32), 'on_policy_only': False}),
            (len(p_ids) + len(t_ids), len(f_ids), {'sample': np.array(f_ids, dtype=np.int32), 'on_policy_only': True}),
        ],
    }
    alt_f_ids = list(reversed(f_ids))
    mixed_b = {
        'task': 'mixed',
        'ids': np.array(p_ids + t_ids + alt_f_ids, dtype=np.int32),
        'segs': [
            (len(p_ids), len(t_ids), {'sample': np.array(t_ids, dtype=np.int32), 'on_policy_only': False}),
            (len(p_ids) + len(t_ids), len(alt_f_ids), {'sample': np.array(alt_f_ids, dtype=np.int32), 'on_policy_only': True}),
        ],
    }
    model.zero_grad()
    hook.zero_grad()
    nll_a, _, sum_a = hook.backward_compiled_items(model, [(mixed_a, span)], denominator=float(len(t_ids)))
    grad_a = [p.grad.detach().clone() for p in hook.module.parameters() if p.grad is not None]
    assert sum_a['skipped_on_policy_only'] == 1.0 and sum_a['compiled_chains'] == 1.0

    model.zero_grad()
    hook.zero_grad()
    nll_b, _, sum_b = hook.backward_compiled_items(model, [(mixed_b, span)], denominator=float(len(t_ids)))
    grad_b = [p.grad.detach().clone() for p in hook.module.parameters() if p.grad is not None]
    assert nll_a == pytest.approx(nll_b, abs=1e-6)
    assert len(grad_a) == len(grad_b) and len(grad_a) > 0
    for ga, gb in zip(grad_a, grad_b):
        torch.testing.assert_close(ga, gb, atol=1e-6, rtol=1e-5)






