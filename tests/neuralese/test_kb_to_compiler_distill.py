"""CPU-only unit tests for KB-Teacher -> Compiled-Site Distillation (``compiler/kb_distill.py``)."""
from __future__ import annotations

import json

import pytest
import torch

from test_native_serving_adapters import engine_fixture
from natlang_neuralese.compiler import (
    KB_DISTILL_TEACHER_SCHEMA,
    CompiledSiteConfig,
    CompiledSiteHead,
    KBDistillConfig,
    KBDistillItem,
    KBTeacherLogitSample,
    compile_release,
    distill_compiled_site_from_kb_teacher,
    evaluate_kb_distillation,
    kb_teacher_kl_loss,
    load_kb_teacher_cache,
    save_kb_teacher_cache,
)
from natlang_neuralese.compiler.compiled_site import (
    create_compiler_adapter,
    create_learned_compiler_basis,
    init_header_state,
    items_graph,
    state_layout,
)
from natlang_neuralese.compiler.kb_distill import _frozen_base_logits_and_ce
from natlang_neuralese.model.native_adapters import target_parameters


HEADER_A = 't20 t21 t22'
HEADER_B = 't24 t25 t26'


def _call_messages(header: str) -> list[dict]:
    return [
        {'role': 'system', 'content': 't10 t11'},
        {'role': 'user', 'content': 't12 ' + header + ' t13'},
    ]


def _setup_tiny_program(tmp_path):
    engine = engine_fixture(tmp_path, 'lfm', service_template=True)

    # Target program A (train + confirmation invocations sharing the compiled site header)
    state_a = init_header_state(engine, _call_messages(HEADER_A), [], HEADER_A)
    block_a = engine.store.get_native_state(state_a).block
    graph_a_train = items_graph(
        engine,
        [('tok', 4), ('block', state_a), ('tok', 5)],
        [('tok', 8), ('tok', 9), ('tok', 10)],
        state_a,
        len(block_a.token_ids),
        graph_id='prog-a-train',
        source_groups=['prog-a'],
    )
    graph_a_confirm = items_graph(
        engine,
        [('tok', 4), ('block', state_a), ('tok', 6)],
        [('tok', 8), ('tok', 9), ('tok', 10)],
        state_a,
        len(block_a.token_ids),
        graph_id='prog-a-confirm',
        source_groups=['prog-a-confirm'],
    )

    # Unrelated program B (for cross-program zero-drift verification)
    state_b = init_header_state(engine, _call_messages(HEADER_B), [], HEADER_B)
    block_b = engine.store.get_native_state(state_b).block
    graph_b = items_graph(
        engine,
        [('tok', 7), ('block', state_b), ('tok', 11)],
        [('tok', 14), ('tok', 15)],
        state_b,
        len(block_b.token_ids),
        graph_id='prog-b-other',
        source_groups=['prog-b'],
    )

    targets = tuple(sorted(target_parameters(engine.shared_model)))
    config = CompiledSiteConfig(
        layout=tuple(state_layout(block_a)),
        targets=targets,
        rank=4,
        num_slots=4,
        value_dim=16,
        key_dim=8,
        num_heads=2,
        adapter_inner_rank=2,
        state_residual_scale=0.0,
    )
    site_a_train = {'graph': graph_a_train, 'state_id': state_a}
    site_a_confirm = {'graph': graph_a_confirm, 'state_id': state_a}
    site_b = {'graph': graph_b, 'state_id': state_b}
    return engine, block_a, block_b, site_a_train, site_a_confirm, site_b, config


def _build_synthetic_kb_teacher_logits(engine, block_a, item_train: KBDistillItem, item_confirm: KBDistillItem, config):
    """Fit a narrow per-program KB-steered teacher on the exact same frozen backbone, then freeze its logits."""
    from natlang_neuralese.compiler.compiled_site import compiled_block, core_tensors, init_block_values
    from natlang_neuralese.compiler.kb_distill import _extract_graph_supervision, _run_site_graph_objective

    # Synthetic narrow KB-only teacher: same frozen backbone + per-program soft state & xs overlay trained on program A.
    torch.manual_seed(99)
    teacher_head = CompiledSiteHead(config)
    teacher_adapter = create_compiler_adapter(engine, config.targets, config.rank)
    opt = torch.optim.Adam(teacher_head.parameters(), lr=2e-2)
    for p in engine.shared_model.parameters():
        p.requires_grad_(False)
    for _ in range(20):
        opt.zero_grad()
        init_vals = init_block_values(block_a)
        compiled = teacher_head(init_vals, apply_dropout=False)
        state_ov = {item_train.site['state_id']: compiled_block(block_a, compiled.state_values)}
        leaves_ov = {teacher_adapter: core_tensors(engine, teacher_adapter, compiled.cores)}

        def _ce_obj(model, example, result):
            q_ids, t_ids, w, _ = _extract_graph_supervision(example)
            h = result['h_final'][0]
            logits = model.logits(h.index_select(0, torch.tensor(q_ids, device=h.device)))
            loss = torch.nn.functional.cross_entropy(logits.float(), torch.tensor(t_ids, device=h.device))
            loss.backward()
            return float(loss.detach())

        _run_site_graph_objective(
            engine, item_train.site, state_overrides=state_ov, adapter_id=teacher_adapter,
            leaves_override=leaves_ov, objective_fn=_ce_obj, checkpoint_layers=False,
        )
        opt.step()

    teacher_head.eval()

    @torch.no_grad()
    def _eval_teacher_logits(item: KBDistillItem) -> torch.Tensor:
        init_vals = init_block_values(block_a)
        compiled = teacher_head(init_vals, apply_dropout=False)
        state_ov = {item.site['state_id']: compiled_block(block_a, compiled.state_values)}
        leaves_ov = {teacher_adapter: core_tensors(engine, teacher_adapter, compiled.cores)}

        def _logits_obj(model, example, result):
            q_ids, _, _, _ = _extract_graph_supervision(example)
            h = result['h_final'][0]
            return model.logits(h.index_select(0, torch.tensor(q_ids, device=h.device))).detach().float().cpu()

        return _run_site_graph_objective(
            engine, item.site, state_overrides=state_ov, adapter_id=teacher_adapter,
            leaves_override=leaves_ov, objective_fn=_logits_obj, checkpoint_layers=False,
        )

    with torch.no_grad():
        teacher_cores = {
            k: v.detach().cpu().clone()
            for k, v in teacher_head(init_block_values(block_a), apply_dropout=False).cores.items()
        }
    return _eval_teacher_logits(item_train), _eval_teacher_logits(item_confirm), teacher_cores


def test_online_dense_and_offline_sparse_topk_kl_equivalence_and_fp32_precision():
    torch.manual_seed(42)
    B, S, V = 2, 7, 32
    student_fp32 = torch.randn(B, S, V, dtype=torch.float32, requires_grad=True)
    teacher_logits = torch.randn(B, S, V, dtype=torch.float32) * 2.0
    labels = torch.full((B, S), -100, dtype=torch.long)
    labels[:, 3:] = torch.randint(0, V, (B, S - 3))

    # Build exact full-vocab top-K offline representation (K == V)
    sample = KBTeacherLogitSample.from_dense_logits(
        teacher_logits,
        program_id='prog-eq',
        scope='fn:eq',
        decoder_identity={
            'checkpoint_sha256': 'c' * 64,
            'tokenizer_fingerprint': 't' * 64,
            'embedding_weight_sha256': 'e' * 64,
            'architecture': 'lfm2',
        },
        overlay_sha256='o' * 64,
        kb_empty_minus_real_nats=0.5,
        kb_swapped_minus_real_nats=0.4,
        top_k=V,
        labels=labels,
    )

    for temp in (1.0, 1.5, 2.0):
        s1 = student_fp32.detach().clone().requires_grad_(True)
        s2 = student_fp32.detach().clone().requires_grad_(True)
        loss_dense, m_dense = kb_teacher_kl_loss(
            s1, labels, teacher_logits=teacher_logits, temperature=temp, kl_weight=1.0, ce_weight=0.25,
            return_metrics=True,
        )
        loss_sparse, m_sparse = kb_teacher_kl_loss(
            s2, labels,
            teacher_topk_ids=sample.teacher_topk_ids,
            teacher_topk_logprobs=sample.teacher_topk_logprobs,
            temperature=temp, kl_weight=1.0, ce_weight=0.25,
            return_metrics=True,
        )
        assert loss_dense.dtype == torch.float32
        assert loss_sparse.dtype == torch.float32
        assert m_dense['kl_loss'] == pytest.approx(m_sparse['kl_loss'], rel=1e-5, abs=1e-5)
        assert m_dense['ce_loss'] == pytest.approx(m_sparse['ce_loss'], rel=1e-5, abs=1e-5)
        assert float(loss_dense.detach()) == pytest.approx(float(loss_sparse.detach()), rel=1e-5, abs=1e-5)
        loss_dense.backward()
        loss_sparse.backward()
        assert torch.allclose(s1.grad, s2.grad, rtol=1e-4, atol=1e-5)

    # Tail-bucket sparse KL at T=1.0 also matches dense KL when K == V and fails closed when T != 1.0.
    loss_tail, m_tail = kb_teacher_kl_loss(
        student_fp32.detach().clone().requires_grad_(True),
        labels,
        teacher_topk_ids=sample.teacher_topk_ids,
        teacher_topk_logprobs=sample.teacher_topk_logprobs,
        teacher_log_tail=sample.teacher_log_tail,
        temperature=1.0, kl_weight=1.0, ce_weight=0.0, use_topk_tail=True, return_metrics=True,
    )
    _, m_ref_t1 = kb_teacher_kl_loss(
        student_fp32.detach(), labels, teacher_logits=teacher_logits, temperature=1.0, kl_weight=1.0, ce_weight=0.0,
        return_metrics=True,
    )
    assert m_tail['kl_loss'] == pytest.approx(m_ref_t1['kl_loss'], rel=1e-5, abs=1e-5)
    assert loss_tail.dtype == torch.float32
    with pytest.raises(ValueError, match='temperature == 1.0'):
        kb_teacher_kl_loss(
            student_fp32.detach(), labels,
            teacher_topk_ids=sample.teacher_topk_ids,
            teacher_topk_logprobs=sample.teacher_topk_logprobs,
            temperature=1.5, use_topk_tail=True,
        )

    # FP32 precision check under BF16 student logits: loss stays FP32 and matches FP32 reference closely.
    s_bf16 = student_fp32.detach().to(torch.bfloat16).requires_grad_(True)
    loss_bf16 = kb_teacher_kl_loss(
        s_bf16, labels, teacher_logits=teacher_logits.to(torch.bfloat16), temperature=1.5, kl_weight=1.0, ce_weight=0.25,
    )
    loss_ref = kb_teacher_kl_loss(
        s_bf16.detach().to(torch.float32), labels, teacher_logits=teacher_logits.to(torch.bfloat16).to(torch.float32),
        temperature=1.5, kl_weight=1.0, ce_weight=0.25,
    )
    assert loss_bf16.dtype == torch.float32
    assert float(loss_bf16.detach()) == pytest.approx(float(loss_ref.detach()), rel=1e-5, abs=1e-5)
    loss_bf16.backward()
    assert torch.isfinite(s_bf16.grad).all()

    # Self-distillation: student == teacher gives ~0 KL loss and ~0 KL gradient.
    s_same = teacher_logits.detach().clone().requires_grad_(True)
    zero_kl = kb_teacher_kl_loss(s_same, labels, teacher_logits=teacher_logits, temperature=1.5, kl_weight=1.0, ce_weight=0.0)
    assert float(zero_kl.detach()) == pytest.approx(0.0, abs=1e-6)
    zero_kl.backward()
    assert float(s_same.grad.abs().max().item()) < 1e-6


def test_strict_zero_weight_masking_on_prompt_and_think_tokens():
    torch.manual_seed(7)
    B, S, V = 2, 10, 24
    # Positions 0..5 are prompt + teacher <think> tokens (labels == -100); positions 6..9 are supervised reply tokens.
    labels = torch.full((B, S), -100, dtype=torch.long)
    labels[:, 6:] = torch.randint(0, V, (B, 4))
    teacher_logits = torch.randn(B, S, V)

    s_clean = torch.randn(B, S, V, requires_grad=True)
    s_perturbed = s_clean.detach().clone()
    # Massively perturb prompt / <think> logits: must have ZERO effect on loss or supervised gradients!
    s_perturbed[:, :6, :] += 1000.0
    s_perturbed.requires_grad_(True)

    loss_clean = kb_teacher_kl_loss(s_clean, labels, teacher_logits=teacher_logits, temperature=1.5, kl_weight=1.0, ce_weight=0.25)
    loss_pert = kb_teacher_kl_loss(s_perturbed, labels, teacher_logits=teacher_logits, temperature=1.5, kl_weight=1.0, ce_weight=0.25)
    assert float(loss_clean.detach()) == float(loss_pert.detach())

    loss_clean.backward()
    loss_pert.backward()
    # Prompt / <think> positions MUST receive bit-exact zero gradient!
    assert float(s_clean.grad[:, :6, :].abs().max().item()) == 0.0
    assert float(s_perturbed.grad[:, :6, :].abs().max().item()) == 0.0
    # Supervised positions receive identical non-zero gradients.
    assert float(s_clean.grad[:, 6:, :].abs().sum().item()) > 0.0
    assert torch.equal(s_clean.grad[:, 6:, :], s_perturbed.grad[:, 6:, :])

    # Zero token_weights also mask out positions with bit-exact zero gradient.
    tw = torch.ones((B, S), dtype=torch.float32)
    tw[:, 6] = 0.0
    s_tw = s_clean.detach().clone().requires_grad_(True)
    kb_teacher_kl_loss(s_tw, labels, teacher_logits=teacher_logits, token_weights=tw).backward()
    assert float(s_tw.grad[:, :7, :].abs().max().item()) == 0.0
    assert float(s_tw.grad[:, 7:, :].abs().sum().item()) > 0.0

    # shift_logits=True masks prompt positions under causal next-token alignment too.
    s_shift = torch.randn(B, S, V, requires_grad=True)
    kb_teacher_kl_loss(s_shift, labels, teacher_logits=teacher_logits, shift_logits=True).backward()
    # labels[:, 1:] has non--100 at indices 5..8 of the shifted sequence (original query positions 5..8); 0..4 and 9 are 0.
    assert float(s_shift.grad[:, :5, :].abs().max().item()) == 0.0
    assert float(s_shift.grad[:, 9, :].abs().max().item()) == 0.0
    assert float(s_shift.grad[:, 5:9, :].abs().sum().item()) > 0.0

    # All-masked fails closed.
    with pytest.raises(ValueError, match='no supervised tokens'):
        kb_teacher_kl_loss(s_clean.detach(), torch.full((B, S), -100, dtype=torch.long), teacher_logits=teacher_logits)


def test_fail_closed_decoder_identity_mismatch_and_unverified_teacher_rejection(tmp_path):
    identity_ok = {
        'checkpoint_sha256': 'a' * 64,
        'tokenizer_fingerprint': 'b' * 64,
        'embedding_weight_sha256': 'c' * 64,
        'architecture': 'lfm2',
    }
    identity_wrong = {**identity_ok, 'checkpoint_sha256': 'f' * 64}
    logits = torch.randn(4, 16)
    labels = torch.tensor([1, 2, 3, 4], dtype=torch.long)

    good = KBTeacherLogitSample.from_dense_logits(
        logits,
        program_id='prog-check',
        scope='site:check',
        decoder_identity=identity_ok,
        overlay_sha256='1' * 64,
        kb_empty_minus_real_nats=0.30,
        kb_swapped_minus_real_nats=0.25,
        top_k=8,
        labels=labels,
        sample_id='good-0',
    )
    manifest_ok, sidecar_ok = save_kb_teacher_cache(tmp_path / 'good.jsonl', [good])
    assert manifest_ok.is_file() and sidecar_ok.is_file()
    from dataclasses import replace
    from natlang_neuralese.compiler.kb_distill import index_teacher_rows, resolve_teacher_site, validate_kb_teacher_sample

    with pytest.raises(ValueError, match='kb_empty_minus_real_nats'):
        validate_kb_teacher_sample(replace(good, kb_empty_minus_real_nats=-0.1))
    rows = index_teacher_rows([{'key': key, 'header': 'shared'} for key in ('one', 'two')])
    with pytest.raises(ValueError, match='unambiguous'):
        resolve_teacher_site(None, None, replace(good, header='shared'), *rows)
    with pytest.raises(ValueError, match='unambiguous'):
        resolve_teacher_site(None, None, replace(good, site_key='absent', header='shared'), *rows)

    # Exact identity + positive kb_swapped_minus_real_nats loads cleanly.
    loaded = load_kb_teacher_cache(manifest_ok, expected_decoder_identity=identity_ok)
    assert len(loaded) == 1
    assert loaded[0].schema == KB_DISTILL_TEACHER_SCHEMA
    assert loaded[0].overlay_sha256 == '1' * 64
    assert torch.equal(loaded[0].teacher_topk_ids, good.teacher_topk_ids)
    assert torch.allclose(loaded[0].teacher_topk_logprobs, good.teacher_topk_logprobs)

    # Fail-closed on decoder_identity mismatch.
    with pytest.raises(ValueError, match='decoder_identity mismatch'):
        load_kb_teacher_cache(manifest_ok, expected_decoder_identity=identity_wrong)

    # Fail-closed on unverified teachers (kb_swapped_minus_real_nats == 0.0 and < 0.0).
    for bad_swapped in (0.0, -0.15):
        bad = KBTeacherLogitSample.from_dense_logits(
            logits,
            program_id='prog-bad',
            scope='site:bad',
            decoder_identity=identity_ok,
            overlay_sha256='2' * 64,
            kb_empty_minus_real_nats=0.40,
            kb_swapped_minus_real_nats=bad_swapped,
            top_k=8,
            labels=labels,
            sample_id=f'bad-{bad_swapped}',
        )
        mpath, _ = save_kb_teacher_cache(tmp_path / f'bad_{bad_swapped}.jsonl', [bad])
        with pytest.raises(ValueError, match='kb_swapped_minus_real_nats'):
            load_kb_teacher_cache(mpath, expected_decoder_identity=identity_ok)
        # Explicit opt-out allows loading unverified teachers.
        opted_in = load_kb_teacher_cache(mpath, expected_decoder_identity=identity_ok, allow_unverified_teacher=True)
        assert len(opted_in) == 1

    # Fail-closed on wrong schema in manifest.
    bad_schema = tmp_path / 'bad_schema.jsonl'
    row = json.loads(manifest_ok.read_text(encoding='utf-8').splitlines()[0])
    row['schema'] = 'natlang.kb-distill-teacher/999'
    bad_schema.write_text(json.dumps(row) + '\n', encoding='utf-8')
    with pytest.raises(ValueError, match='unsupported schema'):
        load_kb_teacher_cache(bad_schema, expected_decoder_identity=identity_ok)


def test_end_to_end_online_and_offline_distillation_with_frozen_backbone_and_zero_drift(tmp_path):
    engine, block_a, block_b, site_a_train, site_a_confirm, site_b, config = _setup_tiny_program(tmp_path)

    # Snapshot every frozen backbone weight before distillation.
    backbone_snapshot = {
        name: param.detach().clone()
        for name, param in engine.shared_model.named_parameters()
    }

    item_train = KBDistillItem(site=site_a_train, init_block=block_a, program_id='prog-a', scope='site:a')
    item_confirm = KBDistillItem(site=site_a_confirm, init_block=block_a, program_id='prog-a', scope='site:a')
    item_cross = KBDistillItem(site=site_b, init_block=block_b, program_id='prog-b', scope='site:b')

    teacher_logits_train, teacher_logits_confirm, teacher_cores = _build_synthetic_kb_teacher_logits(
        engine, block_a, item_train, item_confirm, config,
    )

    # (A) Online callable teacher distillation with LearnedBankBasis.
    torch.manual_seed(3)
    head_online = CompiledSiteHead(config)
    basis_online = create_learned_compiler_basis(engine, config.targets, rank=config.rank)

    def online_teacher(item: KBDistillItem, _eng):
        return teacher_logits_train if item.site['graph']['id'] == 'prog-a-train' else teacher_logits_confirm

    res_online = distill_compiled_site_from_kb_teacher(
        engine,
        head_online,
        [item_train],
        adapter_id=basis_online.adapter_id,
        basis_module=basis_online,
        teacher_fn=online_teacher,
        confirm_items=[item_confirm],
        cross_program_items=[item_cross],
        config=KBDistillConfig(
            steps=25, lr=5e-2, basis_lr=2e-2, temperature=1.5, kl_weight=1.0, ce_weight=0.25, seed=0,
        ),
    )

    assert len(res_online.history) == 25
    assert res_online.history[-1].kl_loss < res_online.history[0].kl_loss * 0.5
    assert res_online.history[-1].student_minus_base_nats < 0.0
    assert res_online.eval_report is not None
    assert res_online.eval_report.passed, f'confirmation gate failed: {res_online.eval_report.failure_reasons}'
    assert res_online.eval_report.student_ce < res_online.eval_report.base_ce
    assert res_online.eval_report.teacher_recovery_frac is not None and res_online.eval_report.teacher_recovery_frac > 0.3
    assert res_online.eval_report.cross_program_drift == 0.0
    assert all(p.dtype == torch.float32 for p in head_online.parameters())
    assert all(p.dtype == torch.float32 for p in basis_online.parameters())

    # Frozen backbone weights MUST be bit-identical and still frozen.
    for name, param in engine.shared_model.named_parameters():
        assert not param.requires_grad, f'backbone param {name} was unfrozen'
        assert torch.equal(param.detach(), backbone_snapshot[name]), f'backbone param {name} drifted'

    # (B) Offline sparse top-K cache (K < vocab, JSONL + .pt sidecar) + optional adapter_distillation_loss hook + release export.
    vocab = int(teacher_logits_train.shape[-1])
    sparse_k = min(32, vocab - 1)
    assert sparse_k < vocab
    sample_train = KBTeacherLogitSample.from_dense_logits(
        teacher_logits_train,
        program_id='prog-a',
        scope='site:a',
        decoder_identity=engine.native_identity,
        overlay_sha256='a' * 64,
        kb_empty_minus_real_nats=1.2,
        kb_swapped_minus_real_nats=0.9,
        top_k=sparse_k,
        sample_id='prog-a-train',
        split='train',
        site=site_a_train,
    )
    sample_confirm = KBTeacherLogitSample.from_dense_logits(
        teacher_logits_confirm,
        program_id='prog-a',
        scope='site:a',
        decoder_identity=engine.native_identity,
        overlay_sha256='a' * 64,
        kb_empty_minus_real_nats=1.2,
        kb_swapped_minus_real_nats=0.9,
        top_k=sparse_k,
        sample_id='prog-a-confirm',
        split='confirm',
        site=site_a_confirm,
    )
    manifest_path, _ = save_kb_teacher_cache(tmp_path / 'kb_teacher.jsonl', [sample_train, sample_confirm])
    loaded_train = load_kb_teacher_cache(manifest_path, expected_decoder_identity=engine.native_identity, split='train')
    loaded_confirm = load_kb_teacher_cache(manifest_path, expected_decoder_identity=engine.native_identity, split='confirm')

    torch.manual_seed(5)
    head_offline = CompiledSiteHead(config)
    adapter_offline = create_compiler_adapter(engine, config.targets, config.rank)
    off_train_item = KBDistillItem(
        site=site_a_train, init_block=block_a, sample=loaded_train[0], program_id='prog-a', scope='site:a',
        target_cores=teacher_cores,
    )
    off_confirm_item = KBDistillItem(
        site=site_a_confirm, init_block=block_a, sample=loaded_confirm[0], program_id='prog-a', scope='site:a',
    )
    res_offline = distill_compiled_site_from_kb_teacher(
        engine,
        head_offline,
        [off_train_item],
        adapter_id=adapter_offline,
        confirm_items=[off_confirm_item],
        cross_program_items=[item_cross],
        config=KBDistillConfig(
            steps=25, lr=3e-2, temperature=1.0, kl_weight=1.0, ce_weight=0.0,
            adapter_distill_weight=0.05, use_topk_tail=True, seed=0,
        ),
    )
    assert res_offline.history[-1].kl_loss < res_offline.history[0].kl_loss * 0.5
    assert res_offline.history[-1].adapter_distill_loss is not None
    assert res_offline.eval_report is not None and res_offline.eval_report.passed
    assert res_offline.eval_report.cross_program_drift == 0.0

    # Distilled CompiledSiteHead exports cleanly to a 4-engine-portable Mode-P release serving the exact distilled CE.
    rel = compile_release(
        engine, head_offline, adapter_id=adapter_offline, init_block=block_a,
        out=tmp_path / 'distilled-release', site_id='prog-a', provenance={'kind': 'kb-distill-test'},
    )
    state_rel = rel['softStates']['soft:instructions']['state']
    art_rel = rel['artifacts'][0]['artifact']
    from natlang_neuralese.serve.native_grad import native_graph_gradient
    served_graph = json.loads(json.dumps(site_a_confirm['graph']).replace(site_a_confirm['state_id'], state_rel))
    served_ce = native_graph_gradient(
        engine,
        {
            'schema': 'natlang.native-gradient-request/1',
            'native_identity': engine.native_identity,
            'graph': served_graph,
            'invocation_adapters': {'turn': [{'id': art_rel, 'scale': 1.0}]},
            'adapter_gradient_precision': 'fp32',
            'native_state_modes': {state_rel: 'same-base-adapter-state'},
        },
        None,
        evaluation_callback=lambda loss, _groups, _meta: float(loss.detach()),
        evaluation_target_specs={'s': {'kind': 'native-state', 'id': state_rel}},
    )
    assert served_ce == pytest.approx(res_offline.eval_report.student_ce, rel=1e-5, abs=1e-5)

    # Verify standalone evaluate_kb_distillation also catches unverified teachers & wrong decoder_identity.
    bad_sample = KBTeacherLogitSample.from_dense_logits(
        teacher_logits_confirm,
        program_id='prog-a',
        scope='site:a',
        decoder_identity=engine.native_identity,
        overlay_sha256='b' * 64,
        kb_empty_minus_real_nats=0.1,
        kb_swapped_minus_real_nats=0.0,
        top_k=8,
    )
    with pytest.raises(ValueError, match='kb_swapped_minus_real_nats'):
        evaluate_kb_distillation(
            engine, head_offline,
            [KBDistillItem(site=site_a_confirm, init_block=block_a, sample=bad_sample)],
            adapter_id=adapter_offline,
        )

    # Verify standalone CLI entrypoint run_cli works end-to-end on the offline manifest.
    import importlib.util
    from pathlib import Path
    cli_path = Path(__file__).resolve().parents[2] / 'scripts' / 'neuralese_data' / 'distill_kb_to_compiled_site.py'
    spec = importlib.util.spec_from_file_location('distill_kb_to_compiled_site', cli_path)
    cli_mod = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(cli_mod)
    cli_args = cli_mod.build_parser().parse_args([
        '--teacher-manifest', str(manifest_path),
        '--checkpoint', str(tmp_path / 'unused-ckpt'),
        '--out', str(tmp_path / 'cli-out'),
        '--steps', '12',
        '--lr', '0.003',
        '--temperature', '1.0',
        '--use-topk-tail',
        '--rank', '4',
        '--inner-rank', '2',
        '--no-learn-basis',
        '--device', 'cpu',
    ])
    report = cli_mod.run_cli(cli_args, engine=engine)
    assert report['eval_report']['passed'] is False
    assert report['eval_report']['cross_program_drift'] is None
    assert report['eval_report']['num_cross_program_items'] == 0
    assert report['release_exported'] is False
    assert (tmp_path / 'cli-out' / 'distilled-state.pt').is_file()
    assert not (tmp_path / 'cli-out' / 'release' / 'result.json').exists()
    cli_args.cross_program_rows = tmp_path / 'unidentified-control.jsonl'
    cli_args.cross_program_rows.write_text(json.dumps({'family': 'topic'}) + '\n')
    with pytest.raises(ValueError, match='unrelated program_id'):
        cli_mod.run_cli(cli_args, engine=engine)
    with pytest.raises(ValueError, match='overlaps training'):
        distill_compiled_site_from_kb_teacher(engine, head_online, [item_train],
            adapter_id=basis_online.adapter_id, confirm_items=[item_train], teacher_fn=online_teacher)

    # Still bit-identical frozen backbone after offline + CLI distillation.
    for name, param in engine.shared_model.named_parameters():
        assert not param.requires_grad
        assert torch.equal(param.detach(), backbone_snapshot[name])


def test_run_t2_kb_teacher_cli_defaults_are_opt_in():
    import argparse
    from natlang_neuralese.compiler import run_t2
    # Verify default parsing keeps --kb-teacher-manifest off and exposes opt-in flags cleanly.
    p = argparse.ArgumentParser()
    # Exercise run_t2.main's parser by inspecting help or invoking parse_args via monkeypatched func.
    captured = {}
    orig_train = run_t2.train
    try:
        run_t2.train = lambda a: captured.setdefault('args', a)
        run_t2.main(['train', '--rows', 'r.jsonl', '--checkpoint', 'c', '--base', 'b', '--out', 'o'])
    finally:
        run_t2.train = orig_train
    args = captured['args']
    assert args.kb_teacher_manifest is None
    assert args.kb_teacher_distill is None
    assert args.kb_teacher_temperature == 1.5
    assert args.kb_teacher_kl_weight == 1.0
    assert args.kb_teacher_ce_weight == 0.25
    assert args.allow_unverified_kb_teacher is False
