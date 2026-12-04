"""Targeted CPU unit tests for the six first-principles compiler selectivity & KB-carrier fixes.

Covers every fix, its new default, its explicit opt-out, and legacy checkpoint backward compatibility:
1. Empty-KB dropout (--empty-kb-prob), sharper w_kb similarity gate temperature (--kb-sim-temp 0.05),
   and HeaderEncoder unit-RMS z_site normalization (legacy checkpoints default False).
2. kb_warmup site collapse: default --no-freeze-site-during-kb-warmup, and gating FO-MAML + compositional
   steps whenever --freeze-site-during-kb-warmup is enabled.
3. PplxWarmstartWriter.key_head_parameters() kept trainable when --warm-lr 0 (opt-out --freeze-key-heads-with-warm),
   dead-NCE warning & telemetry, and --kb-neg-grad default True.
4. prepare_seed_kb_reader_rows per-document source_groups (opt-out --close-by-hkb-group) and
   KbIndex min_fallback_sim gating against hub collapse (opt-out -1.0).
5. EM E-step unit-RMS z_opt re-normalization & frozen-key repro_key_weight zeroing, scale-stabilized
   reproduction_loss (min_repro_sigma=0.5, opt-out 0.0), and live VIB KL free_bits=0.002 (legacy 0.1).
6. Ablation strictly-disjoint shuffled_kb donor preference + shuffled_kb_overlap_rows, paired
   support_rows/support_lift_nats, and kb_selectivity_nats gate in _evaluate_dev_checkpoint_selection.
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import math
import random
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import pytest
import torch
import torch.nn.functional as F

from natlang_neuralese.compiler import run_t2
from natlang_neuralese.compiler.compiled_site import CompiledSiteConfig, CompiledSiteHead
from natlang_neuralese.compiler.header_encoder import HeaderEncoder, HeaderEncoderConfig
from natlang_neuralese.compiler.hkb_bridge import ExperienceEntry, HeldAdmission, ScopedExperienceKB
from natlang_neuralese.compiler.hkb_em import (
    HindsightEncodeConfig,
    KBActionDistillConfig,
    ReproductionConfig,
    reproduction_loss,
)
from natlang_neuralese.compiler.live_kb_writer import (
    KbIndex,
    LiveExperienceWriter,
    PplxWarmstartWriter,
    _shares_closure,
    build_live_kb_slots,
    build_live_kb_slots_variational,
    kb_key_nce_loss,
    related_peer,
)
from natlang_neuralese.compiler.variational_kb import VariationalKBConfig, kl_divergence

REPO = Path(__file__).resolve().parents[2]


def _load_prep_module():
    path = REPO / 'scripts' / 'neuralese_data' / 'prepare_seed_kb_reader_rows.py'
    spec = importlib.util.spec_from_file_location('prepare_seed_kb_reader_rows_sel_test', path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class _DummyTokenizer:
    def __call__(self, text: str, add_special_tokens: bool = False):
        ids = [(ord(ch) % 61) + 1 for ch in (text or 'x')]
        return {'input_ids': ids}


def _dummy_engine(embed_dim: int = 24):
    emb = torch.randn(64, embed_dim)
    port = SimpleNamespace(input_embedding_weight=emb)
    shared = SimpleNamespace(port=port, named_parameters=lambda: [])
    return SimpleNamespace(shared_model=shared, tokenizer=_DummyTokenizer())


# ---------------------------------------------------------------------------
# Fix 1: Empty-KB dropout, sharper w_kb temp (0.05), unit-RMS HeaderEncoder
# ---------------------------------------------------------------------------
def test_fix1_header_encoder_unit_rms_and_legacy_compat():
    torch.manual_seed(0)
    # Default HeaderEncoderConfig normalizes z_site to unit RMS
    cfg_norm = HeaderEncoderConfig(hidden_dim=16, num_tap_layers=1, num_slots=4, value_dim=32, key_dim=8, num_heads=4)
    assert cfg_norm.normalize_slots is True
    enc_norm = HeaderEncoder(cfg_norm)
    taps = (torch.randn(1, 5, 16),)
    final = torch.randn(1, 5, 16)
    z_norm, _, _ = enc_norm(taps, final)
    rms = torch.sqrt(z_norm.pow(2).mean(dim=-1))
    assert torch.allclose(rms, torch.ones_like(rms), atol=1e-2)

    # Opt-out normalize_slots=False produces raw small-init value_head output (RMS << 1.0)
    cfg_raw = HeaderEncoderConfig(
        hidden_dim=16, num_tap_layers=1, num_slots=4, value_dim=32, key_dim=8, num_heads=4, normalize_slots=False,
    )
    enc_raw = HeaderEncoder(cfg_raw)
    enc_raw.load_state_dict(enc_norm.state_dict())
    z_raw, _, _ = enc_raw(taps, final)
    rms_raw = float(torch.sqrt(z_raw.pow(2).mean(dim=-1)).mean().item())
    assert rms_raw < 0.3

    # CompiledSiteConfig defaults normalize_site_slots=True, but legacy from_dict without the key defaults False
    layout = (('layers.0.gated_inputs', (8,)), ('layers.1.v', (8,)))
    cs_new = CompiledSiteConfig(layout=layout, targets=('w',), rank=2, num_slots=4, value_dim=16, key_dim=8, num_heads=2)
    assert cs_new.normalize_site_slots is True
    head_new = CompiledSiteHead(cs_new)
    assert head_new.encoder.config.normalize_slots is True
    init_vals = {'layers.0.gated_inputs': torch.randn(3, 8), 'layers.1.v': torch.randn(3, 8)}
    z_site_new, _, _, _ = head_new.encode(init_vals)
    rms_new = torch.sqrt(z_site_new.pow(2).mean(dim=-1))
    assert torch.allclose(rms_new, torch.ones_like(rms_new), atol=1e-2)

    legacy_d = cs_new.to_dict()
    legacy_d.pop('normalize_site_slots')
    cs_legacy = CompiledSiteConfig.from_dict(legacy_d)
    assert cs_legacy.normalize_site_slots is False
    head_legacy = CompiledSiteHead(cs_legacy)
    assert head_legacy.encoder.config.normalize_slots is False


def test_fix1_w_kb_sim_temp_floor_and_opt_out():
    # At sim=0.0, sim_threshold=0.15, new temp=0.05 gives w_kb <= 0.05 < null_mass=0.1
    w_zero_new = float(F.softplus(torch.tensor((0.0 - 0.15) / 0.05)).item())
    w_zero_old = float(F.softplus(torch.tensor((0.0 - 0.15) / 0.25)).item())
    w_high_new = float(F.softplus(torch.tensor((0.5 - 0.15) / 0.05)).item())
    assert w_zero_new <= 0.05 < 0.1
    assert w_zero_old > 0.4
    assert w_high_new > 6.5

    # Verify build_live_kb_slots and build_live_kb_slots_variational use temp=0.05 by default (and honor opt-out)
    class _OrthoWriter(torch.nn.Module):
        def __init__(self):
            super().__init__()
            self.value_dim = 8
            self.key_dim = 4
            self.variational = True
            self.init_log_sigma = -1.4
            self.max_log_sigma = -0.5
            self.pool_query = torch.nn.Parameter(torch.zeros(1, 4))

        def encode_query_blocks(self, _eng, texts):
            return [torch.tensor([[1.0, 0.0, 0.0, 0.0]]) for _ in texts]

        def encode_experience_blocks(self, _eng, texts, max_slots=4):
            out = []
            for t in texts:
                k = torch.tensor([[0.5, math.sqrt(0.75), 0.0, 0.0]]) if 'POS' in t else torch.tensor([[0.0, 1.0, 0.0, 0.0]])
                out.append((k, torch.ones(1, 8)))
            return out

        def encode_experience_blocks_distribution(self, _eng, texts, max_slots=4):
            return [(k, v, torch.full_like(v, -1.4)) for k, v in self.encode_experience_blocks(_eng, texts, max_slots=max_slots)]

    w = _OrthoWriter()
    row = {'key': 'r0', 'task_id': 't0', 'family': 'f0', 'site': 's0', 'source_groups': [], 'header': 'q'}
    pool = [
        {'key': 'p1', 'task_id': 't1', 'family': 'f0', 'site': 's1', 'source_groups': [], 'experience_text': 'POS'},
        {'key': 'n1', 'task_id': 't2', 'family': 'f9', 'site': 's9', 'source_groups': [], 'experience_text': 'NEG'},
    ]
    _, _, w_det, _ = build_live_kb_slots(None, w, row, pool, k_pos=1, k_neg=1)
    assert float(w_det[0, 0].item()) > 6.5       # sim=0.5 positive is strong
    assert float(w_det[0, 1].item()) <= 0.05     # sim=0.0 distractor < null_mass=0.1

    vb = build_live_kb_slots_variational(None, w, row, pool, k_pos=1, k_neg=1, sample=False)
    assert float(vb['w_kb'][0, 0].item()) > 6.5
    assert float(vb['w_kb'][0, 1].item()) <= 0.05

    # Opt-out temperature=0.25 restores legacy floor
    vb_old = build_live_kb_slots_variational(None, w, row, pool, k_pos=1, k_neg=1, sample=False, kb_sim_temp=0.25)
    assert float(vb_old['w_kb'][0, 1].item()) > 0.4


def test_fix1_and_fix2_empty_kb_dropout_and_kb_warmup_gating(tmp_path):
    from tests.neuralese.test_compiler_compiled_site import _kb_fixture

    engine, _writer, _ = _kb_fixture(tmp_path)
    headers = ['t20\nt21 t22', 't23\nt24 t25']
    rows = []
    for i in range(6):
        header = headers[i % 2]
        messages = [{'role': 'system', 'content': 't10 t11'}, {'role': 'user', 'content': 't12 ' + header + ' t13'}]
        rows.append({
            'key': f'k{i}', 'site': f's{i % 2}', 'header': header,
            'scope_header': header.splitlines()[0], 'body_header': header.splitlines()[1],
            'messages': messages, 'tools': [],
            'task_id': f't{i}', 'family': 'f0', 'source_groups': [f'g{i}'],
            'split': 'train' if i < 4 else 'dev-seen',
            'source_kind': 'rollout',
            'experience_text': f't{30 + i} t{31 + i}',
            'target': {'role': 'assistant', 'content': f't{8 + i % 2}'},
        })
    rows_path = tmp_path / 'rows.jsonl'
    rows_path.write_text('\n'.join(json.dumps(r) for r in rows) + '\n', encoding='utf-8')
    ckpt_path = tmp_path / 'ckpt.pt'
    ckpt_path.write_bytes(b'stub')

    # Verify CLI defaults: empty_kb_prob=0.25, freeze_site_during_kb_warmup=False, kb_sim_temp=0.05,
    # kb_free_bits=0.002, kb_neg_grad=True, normalize_site_slots=True
    with mock.patch.object(run_t2, 'train', return_value=0) as m_train:
        assert run_t2.main([
            'train', '--rows', str(rows_path), '--checkpoint', str(ckpt_path),
            '--base', str(tmp_path), '--out', str(tmp_path / 'cli'),
        ]) == 0
        ns = m_train.call_args[0][0]
        assert ns.empty_kb_prob == pytest.approx(0.25)
        assert ns.freeze_site_during_kb_warmup is False
        assert ns.kb_sim_temp == pytest.approx(0.05)
        assert ns.kb_free_bits == pytest.approx(0.002)
        assert ns.kb_neg_grad is True
        assert ns.normalize_site_slots is True
        assert ns.freeze_key_heads_with_warm is False
        assert ns.allow_unselective_kb_lift is False
        assert ns.em_repro_min_sigma == pytest.approx(0.5)

    def _make_args(out_dir: Path, **overrides):
        base = dict(
            rows=rows_path, checkpoint=ckpt_path, checkpoint_sha256=None, base=tmp_path, out=out_dir,
            device='cpu', dtype='float32', steps=1, batch=2, lr=1e-3, warm_lr=0.0, basis_lr=1e-3,
            weight_decay=0.0, warmup=1, clip=1.0, rank=2, inner_rank=1, compressed_tokens=0,
            subspace_components=0, subspace_basis=None, learn_subspace_components=True, support_traces=0,
            kv_drop=0.0, adapter_drop=0.0, state_residual_scale=0.1, site_var_weight=0.05,
            normalize_site_slots=True, learn_basis=False, init_basis_factors=[], distill_adapters=None,
            distill_adapter_every=0, distill_adapter_weight=0.0, tap_source='state', live_kb=True,
            variational_kb=True, precision_gate=True, kb_detach_precision_gate=True, kb_kl_beta=1e-3,
            kb_free_bits=0.002, kb_prior_sigma=0.25, kb_init_log_sigma=-1.4, kb_max_log_sigma=-0.5,
            kb_sigma_lr_scale=0.1, kb_sim_threshold=0.15, kb_sim_temp=0.05, kb_min_fallback_sim=None,
            kb_key_nce_weight=0.05, kb_key_nce_temp=0.1, freeze_key_heads_with_warm=False,
            stochastic_retrieval=False, kb_only=False, freeze_writer=False, seed_kb=None,
            seed_kb_scopes=['agentic'], seed_kb_slots=0, seed_kb_index='ivf', seed_kb_key_anchor=0.0,
            writer_backend='embed', warmstart_dir=None, pplx_revision=None, pplx_hf_kernels=False,
            kb_pos=1, kb_neg=1, kb_warmup_steps=0, allow_unscaled_warmup=True,
            freeze_site_during_kb_warmup=False, kb_index_every=0, kb_neg_grad=True,
            mask_non_student_context=False, stratify_dev=False, loss_weighting='rows', row_token_cap=0,
            null_kb_prob=0.0, empty_kb_prob=1.0, meta_every=0, meta_inner_steps=1, meta_inner_lr=0.05,
            meta_prox_lambda=0.01, meta_weight=0.5, reptile_weight=0.1, comp_every=0, comp_weight=0.5,
            em_every=0, em_start_step=-1, em_kb=None, em_repro_min_sigma=0.5, dev_rows=0, eval_every=10,
            early_stop_patience=0, export_best=False, require_positive_kb_lift=False,
            allow_unselective_kb_lift=False, state_every=10, seed=0,
        )
        base.update(overrides)
        return argparse.Namespace(**base)

    # 1. empty_kb_prob=1.0 passes z_kb=None on every main row; empty_kb_prob=0.0 passes non-None z_kb
    seen_zkb_empty: list = []
    import natlang_neuralese.compiler.compiled_site as cs_mod
    orig_site_loss = cs_mod.site_loss

    def _recording_site_loss(*a, **kw):
        seen_zkb_empty.append(kw.get('z_kb'))
        return orig_site_loss(*a, **kw)

    with mock.patch('natlang_neuralese.serve.load_native_engine', return_value=engine), \
         mock.patch.object(cs_mod, 'site_loss', side_effect=_recording_site_loss):
        assert run_t2.train(_make_args(tmp_path / 'run-empty', empty_kb_prob=1.0)) == 0
    assert len(seen_zkb_empty) == 2 and all(z is None for z in seen_zkb_empty)
    tr_line = json.loads((tmp_path / 'run-empty' / 'train.jsonl').read_text().strip())
    assert tr_line['empty_kb_rows'] == 2

    seen_zkb_full: list = []

    def _recording_site_loss_full(*a, **kw):
        seen_zkb_full.append(kw.get('z_kb'))
        return orig_site_loss(*a, **kw)

    with mock.patch('natlang_neuralese.serve.load_native_engine', return_value=engine), \
         mock.patch.object(cs_mod, 'site_loss', side_effect=_recording_site_loss_full):
        assert run_t2.train(_make_args(tmp_path / 'run-full', empty_kb_prob=0.0)) == 0
    assert len(seen_zkb_full) == 2 and all(z is not None for z in seen_zkb_full)

    # 2. When kb_warmup_active and freeze_site_during_kb_warmup=True, FO-MAML & compositional steps are gated!
    with mock.patch('natlang_neuralese.serve.load_native_engine', return_value=engine), \
         mock.patch.object(run_t2, '_fo_maml_episode_step', return_value=0.1) as m_maml, \
         mock.patch.object(run_t2, '_compositional_step', return_value=0.1) as m_comp:
        assert run_t2.train(_make_args(
            tmp_path / 'run-warmup-frozen',
            kb_warmup_steps=5, freeze_site_during_kb_warmup=True,
            meta_every=1, comp_every=1, empty_kb_prob=0.0,
        )) == 0
        assert m_maml.call_count == 0
        assert m_comp.call_count == 0
        line_f = json.loads((tmp_path / 'run-warmup-frozen' / 'train.jsonl').read_text().strip())
        assert line_f['site_var_loss'] is None

    # With default freeze_site_during_kb_warmup=False, site_var_loss + MAML + comp run even during kb_warmup!
    with mock.patch('natlang_neuralese.serve.load_native_engine', return_value=engine), \
         mock.patch.object(run_t2, '_fo_maml_episode_step', return_value=0.1) as m_maml2, \
         mock.patch.object(run_t2, '_compositional_step', return_value=0.1) as m_comp2:
        assert run_t2.train(_make_args(
            tmp_path / 'run-warmup-unfrozen',
            kb_warmup_steps=5, freeze_site_during_kb_warmup=False,
            meta_every=1, comp_every=1, empty_kb_prob=0.0,
        )) == 0
        assert m_maml2.call_count == 1
        assert m_comp2.call_count == 1


# ---------------------------------------------------------------------------
# Fix 3: PplxWarmstartWriter key_head_parameters trainable when warm_lr == 0
# ---------------------------------------------------------------------------
def test_fix3_key_head_parameters_trainable_with_zero_warm_lr():
    class _StubPplxWithProj(torch.nn.Module):
        def __init__(self, with_value=True):
            super().__init__()
            self.backbone = torch.nn.Linear(8, 8)
            self.projection = torch.nn.Linear(8, 6)
            self.value_head = torch.nn.Linear(8, 12) if with_value else None

        def encode_blocks(self, texts, direction='full'):
            out = []
            for idx, _ in enumerate(texts):
                h = self.backbone(torch.full((2, 8), float(idx + 1) * 0.25))
                k = self.projection(h)
                v = self.value_head(h) if self.value_head is not None else None
                out.append(SimpleNamespace(keys=k, values=v))
            return out

    w_enc = _StubPplxWithProj(with_value=True)
    q_enc = _StubPplxWithProj(with_value=False)
    writer = PplxWarmstartWriter(w_enc, q_enc, value_dim=12, key_dim=6, variational=True)

    # key_head_parameters includes writer/query projection + poolers and is excluded from warm_parameters
    kh_ids = {id(p) for p in writer.key_head_parameters()}
    warm_ids = {id(p) for p in writer.warm_parameters()}
    fresh_ids = {id(p) for p in writer.fresh_parameters()}
    assert all(id(p) in kh_ids for p in w_enc.projection.parameters())
    assert all(id(p) in kh_ids for p in q_enc.projection.parameters())
    assert all(id(p) not in warm_ids for p in w_enc.projection.parameters())
    assert all(id(p) not in warm_ids for p in q_enc.projection.parameters())
    assert all(id(p) in warm_ids for p in w_enc.backbone.parameters())
    assert all(id(p) in warm_ids for p in q_enc.backbone.parameters())
    assert warm_ids.isdisjoint(fresh_ids)

    # Default with warm_lr=0.0: backbone frozen, projections STILL trainable -> kb_key_nce_loss has live grad!
    groups: list[dict] = []
    run_t2._append_writer_param_groups(groups, writer, lr=2e-4, warm_lr=0.0, kb_sigma_lr_scale=0.1)
    by_name = {g['name']: g for g in groups}
    assert set(by_name) == {'writer_fresh', 'writer_sigma', 'writer_key_heads'}
    assert all(not p.requires_grad for p in w_enc.backbone.parameters())
    assert all(not p.requires_grad for p in q_enc.backbone.parameters())
    assert all(p.requires_grad for p in w_enc.projection.parameters())
    assert all(p.requires_grad for p in q_enc.projection.parameters())
    assert run_t2._writer_keys_trainable(writer) is True

    q_blk = writer.encode_query_blocks(None, ['query text'])[0]
    k_pos = writer.encode_experience_blocks(None, ['pos text'])[0][0]
    k_neg = writer.encode_experience_blocks(None, ['neg text'])[0][0]
    nce = kb_key_nce_loss(q_blk, k_pos, k_neg)
    assert nce is not None and nce.requires_grad
    nce.backward()
    assert w_enc.projection.weight.grad is not None and float(w_enc.projection.weight.grad.abs().sum()) > 0.0
    assert q_enc.projection.weight.grad is not None and float(q_enc.projection.weight.grad.abs().sum()) > 0.0
    assert w_enc.backbone.weight.grad is None

    # Opt-out freeze_key_heads_with_warm=True freezes projection heads too
    w_enc2, q_enc2 = _StubPplxWithProj(with_value=True), _StubPplxWithProj(with_value=False)
    writer2 = PplxWarmstartWriter(w_enc2, q_enc2, value_dim=12, key_dim=6, variational=True)
    groups2: list[dict] = []
    run_t2._append_writer_param_groups(
        groups2, writer2, lr=2e-4, warm_lr=0.0, kb_sigma_lr_scale=0.1, freeze_key_heads_with_warm=True,
    )
    assert 'writer_key_heads' not in {g['name'] for g in groups2}
    assert all(not p.requires_grad for p in w_enc2.projection.parameters())
    assert all(not p.requires_grad for p in q_enc2.projection.parameters())
    assert run_t2._writer_keys_trainable(writer2) is False
    nce2 = kb_key_nce_loss(
        writer2.encode_query_blocks(None, ['q'])[0],
        writer2.encode_experience_blocks(None, ['p'])[0][0],
        writer2.encode_experience_blocks(None, ['n'])[0][0],
    )
    assert nce2 is not None and not nce2.requires_grad


# ---------------------------------------------------------------------------
# Fix 4: Per-doc seed_kb source_groups & KbIndex min_fallback_sim hub guard
# ---------------------------------------------------------------------------
def test_fix4_seed_kb_peers_unblocked_and_min_fallback_sim_prevents_hubs():
    prep = _load_prep_module()
    rec_a = {
        'source_id': 'doc-A', 'group_id': 'swe_bench', 'scope': 'agentic',
        'roles': ['system', 'user', 'assistant'],
        'blocks': ['System instructions A', 'Fix bug A', 'Patch A'],
        'train_blocks': [False, False, True],
    }
    rec_b = {
        'source_id': 'doc-B', 'group_id': 'swe_bench', 'scope': 'agentic',
        'roles': ['system', 'user', 'assistant'],
        'blocks': ['System instructions B', 'Fix bug B', 'Patch B'],
        'train_blocks': [False, False, True],
    }
    row_a = prep.convert_agentic_record(rec_a)[0]
    row_b = prep.convert_agentic_record(rec_b)[0]
    assert row_a['source_groups'] == ['hkb_source:doc-A']
    assert row_b['source_groups'] == ['hkb_source:doc-B']
    assert row_a['family'] == row_b['family'] == 'hkb_agentic_swe_bench'
    # Disjoint docs in same family are related peers and NOT blocked by _shares_closure!
    assert related_peer(row_b, row_a) is True
    assert _shares_closure(row_b, row_a) is False
    # Same source_id IS still closed
    row_a2 = prep.convert_agentic_record(rec_a)[0]
    assert _shares_closure(row_a2, row_a) is True
    # Opt-out close_by_hkb_group=True restores old dataset-wide closure
    row_a_opt = prep.convert_agentic_record(rec_a, close_by_hkb_group=True)[0]
    row_b_opt = prep.convert_agentic_record(rec_b, close_by_hkb_group=True)[0]
    assert 'hkb_group:swe_bench' in row_a_opt['source_groups']
    assert _shares_closure(row_b_opt, row_a_opt) is True

    # KbIndex.nearest min_sim & build_live_kb_slots_variational min_fallback_sim
    class _FixedKeyWriter(torch.nn.Module):
        def __init__(self):
            super().__init__()
            self.value_dim = 8
            self.key_dim = 4
            self.variational = True
            self.init_log_sigma = -1.4
            self.max_log_sigma = -0.5
            self.pool_query = torch.nn.Parameter(torch.zeros(1, 4))

        def encode_query_blocks(self, _eng, texts):
            return [torch.tensor([[1.0, 0.0, 0.0, 0.0]]) for _ in texts]

        def encode_experience_blocks(self, _eng, texts, max_slots=4):
            out = []
            for t in texts:
                if 'SIM_HIGH' in t:
                    k = torch.tensor([[0.8, 0.6, 0.0, 0.0]])
                else:
                    k = torch.tensor([[0.05, math.sqrt(1.0 - 0.05 ** 2), 0.0, 0.0]])
                out.append((k, torch.ones(1, 8)))
            return out

        def encode_experience_blocks_distribution(self, _eng, texts, max_slots=4):
            return [(k, v, torch.full_like(v, -1.4)) for k, v in self.encode_experience_blocks(_eng, texts, max_slots=max_slots)]

    fw = _FixedKeyWriter()
    row_q = {'key': 'rq', 'task_id': 'tq', 'family': 'lonely', 'site': 'sq', 'source_groups': [], 'header': 'q'}
    pool_low = [
        {'key': 'hub1', 'task_id': 't1', 'family': 'other', 'site': 's1', 'source_groups': [], 'experience_text': 'LOW'},
        {'key': 'hub2', 'task_id': 't2', 'family': 'other', 'site': 's2', 'source_groups': [], 'experience_text': 'LOW'},
    ]
    idx_low = KbIndex(None, fw, pool_low)
    chosen_default = []
    vb_low = build_live_kb_slots_variational(
        None, fw, row_q, pool_low, k_pos=2, k_neg=0, sim_threshold=0.15, index=idx_low, chosen=chosen_default, sample=False,
    )
    assert chosen_default == [] and vb_low['z_kb'].shape[1] == 0

    # Opt-out min_fallback_sim=-1.0 allows fallback even below sim_threshold
    chosen_opt = []
    vb_opt = build_live_kb_slots_variational(
        None, fw, row_q, pool_low, k_pos=2, k_neg=0, sim_threshold=0.15, min_fallback_sim=-1.0,
        index=idx_low, chosen=chosen_opt, sample=False,
    )
    assert len(chosen_opt) == 2 and vb_opt['z_kb'].shape[1] == 2

    # Above-threshold peer IS injected by default
    pool_mix = pool_low + [
        {'key': 'good', 'task_id': 't3', 'family': 'other', 'site': 's3', 'source_groups': [], 'experience_text': 'SIM_HIGH'},
    ]
    idx_mix = KbIndex(None, fw, pool_mix)
    chosen_mix = []
    build_live_kb_slots_variational(
        None, fw, row_q, pool_mix, k_pos=2, k_neg=0, sim_threshold=0.15, index=idx_mix, chosen=chosen_mix, sample=False,
    )
    assert chosen_mix == ['good']


# ---------------------------------------------------------------------------
# Fix 5: EM unit-RMS z_opt + frozen-key repro zeroing + stabilized repro_loss + free_bits=0.002
# ---------------------------------------------------------------------------
def test_fix5_em_unit_rms_stabilized_repro_and_live_vib_kl(tmp_path):
    torch.manual_seed(7)
    # 1. Default free_bits is 0.002 everywhere; legacy CompiledSiteConfig.from_dict preserves 0.1
    assert VariationalKBConfig().free_bits == pytest.approx(0.002)
    assert HindsightEncodeConfig().free_bits == pytest.approx(0.002)
    assert KBActionDistillConfig().free_bits == pytest.approx(0.002)
    layout = (('layers.0.gated_inputs', (4,)), ('layers.1.v', (4,)))
    cs = CompiledSiteConfig(layout=layout, targets=('w',), rank=2, num_slots=2, value_dim=16, key_dim=8, num_heads=2)
    assert cs.kb_free_bits == pytest.approx(0.002)
    leg = cs.to_dict()
    leg.pop('kb_free_bits')
    assert CompiledSiteConfig.from_dict(leg).kb_free_bits == pytest.approx(0.1)

    # With free_bits=0.002, sigma=0.30 around prior_sigma=0.25 has LIVE non-zero gradient (whereas 0.1 was dead!)
    mu = F.normalize(torch.randn(2, 64), dim=-1) * math.sqrt(64)
    ls_live = torch.full((2, 64), math.log(0.30), requires_grad=True)
    kl_live = kl_divergence(mu, ls_live, prior_sigma=0.25, free_bits=0.002, dim_reduction='mean', unit_rms_mu=True)
    kl_live.backward()
    assert ls_live.grad is not None and float(ls_live.grad.abs().sum()) > 0.0

    ls_dead = torch.full((2, 64), math.log(0.30), requires_grad=True)
    kl_dead = kl_divergence(mu, ls_dead, prior_sigma=0.25, free_bits=0.1, dim_reduction='mean', unit_rms_mu=True)
    kl_dead.backward()
    assert ls_dead.grad is None or float(ls_dead.grad.abs().sum()) == 0.0

    # 2. Scale-stabilized reproduction_loss prevents 1/sigma^2 explosion while preserving log_sigma_head gradient
    engine = _dummy_engine(24)
    writer = LiveExperienceWriter(24, value_dim=16, key_dim=8, hidden_dim=16, num_heads=2, variational=True)
    with torch.no_grad():
        writer.log_sigma_head.bias.fill_(math.log(0.1))  # small sigma=0.1 -> raw 1/sigma^2 = 100x!
    mu0, ls0, k0 = writer.encode_experience_distribution(engine, ['guard empty list'])
    kb_path = tmp_path / 'repro-stab.sqlite'
    with ScopedExperienceKB(
        kb_path, admission=HeldAdmission(known=frozenset({'t1'}), excluded=frozenset()), key_dim=8, value_dim=16,
    ) as kb:
        kb.add(ExperienceEntry(
            record_id='e1', scope='fn:s1', key=k0[0].detach(), value=mu0[0].detach(),
            text='guard empty list', task_ids=('t1',), log_sigma=ls0[0].detach(),
        ))
        kb.update_entry_payload(
            'fn:s1', 'e1',
            new_value=mu0[0].detach() + 0.5,
            new_log_sigma=ls0[0].detach() + 0.5,
            mark_drifted=True,
        )
        assert ReproductionConfig().min_repro_sigma == pytest.approx(0.5)
        writer.zero_grad()
        loss_stab, _, _ = reproduction_loss(writer, engine, kb, replay_ratio=0.0, superposition_weight=0.0, min_repro_sigma=0.5)
        assert loss_stab is not None
        loss_stab.backward()
        grad_stab = sum(float(p.grad.norm()) ** 2 for p in writer.parameters() if p.grad is not None) ** 0.5
        assert writer.log_sigma_head.bias.grad is not None and float(writer.log_sigma_head.bias.grad.abs().sum()) > 0.0

        writer.zero_grad()
        loss_raw, _, _ = reproduction_loss(writer, engine, kb, replay_ratio=0.0, superposition_weight=0.0, min_repro_sigma=0.0)
        assert loss_raw is not None
        loss_raw.backward()
        grad_raw = sum(float(p.grad.norm()) ** 2 for p in writer.parameters() if p.grad is not None) ** 0.5
        assert float(loss_stab.item()) < float(loss_raw.item()) * 0.25
        assert grad_stab < grad_raw * 0.25

    # 3. _em_entry_drift_and_repro keeps z_opt on unit-RMS sphere & zeros repro_key_weight when keys frozen
    head = CompiledSiteHead(CompiledSiteConfig(
        layout=layout, targets=('w',), rank=2, num_slots=2, value_dim=16, key_dim=8, num_heads=2, variational_kb=True,
    ))
    rows = [
        {'key': f'r{i}', 'site': 'site000000000003', 'task_id': f't{i}', 'source_groups': [f'g{i}'],
         'header': f'parse json field {i}', 'target': {'content': f'answer {i}'}}
        for i in range(5)
    ]

    class _StubSites:
        def row(self, r):
            return r['key']

        def block(self, r):
            return r['key']

    import natlang_neuralese.compiler.compiled_site as cs_mod
    orig_sl = cs_mod.site_loss

    def _push_large_norm_sl(_eng, _head, _site, *, z_kb=None, backward=False, scale=1.0, **_kw):
        # Pulls z_kb toward a huge norm vector (5.0 * ones); unit-RMS projection must keep RMS == 1.0!
        loss = (z_kb - 5.0).pow(2).mean()
        if backward:
            (float(scale) * loss).backward()
        return float(loss.detach().item())

    cs_mod.site_loss = _push_large_norm_sl
    try:
        kb_em_path = tmp_path / 'em-unit-rms.sqlite'
        adm = HeldAdmission(known=frozenset({r['task_id'] for r in rows}), excluded=frozenset())
        with ScopedExperienceKB(kb_em_path, admission=adm, key_dim=8, value_dim=16) as em_kb:
            report, _ = run_t2._em_entry_drift_and_repro(
                engine, head, writer, em_kb, _StubSites(), [rows],
                adapter_id='ad0', basis_module=None, rng=random.Random(3),
                entry_steps=6, entry_lr=0.2, prox_lambda=0.0,
                support_batch=2, query_batch=1, repro_weight=0.1, repro_key_weight=0.5,
                variational=True, adapter=False, keys_trainable=False,
            )
            assert report['e_accepted'] is True
            assert report['m_key_weight'] == pytest.approx(0.0)
            drifted = em_kb.iter_drifted_entries()
            assert len(drifted) == 1
            saved_rms = float(torch.sqrt(drifted[0]['value'].float().pow(2).mean()).item())
            assert saved_rms == pytest.approx(1.0, abs=1e-4)
    finally:
        cs_mod.site_loss = orig_sl


# ---------------------------------------------------------------------------
# Fix 6: Disjoint shuffled_kb donor, paired support_lift_nats, selectivity gate
# ---------------------------------------------------------------------------
def test_fix6_ablation_disjoint_shuffled_kb_paired_support_and_selectivity_gate(tmp_path):
    from tests.neuralese.test_compiler_compiled_site import _kb_fixture
    from natlang_neuralese.compiler.compiled_site import create_compiler_adapter, state_layout
    from natlang_neuralese.model.native_adapters import target_parameters

    engine, writer, _ = _kb_fixture(tmp_path)
    headers = ['t20\nt21 t22', 't23\nt24 t25', 't26\nt27 t28']
    rows = []
    # Build 4 dev rows across 3 sites; only site s0 has a same-site peer in peer_pool for support conditioning
    for i in range(4):
        s_idx = 0 if i < 2 else (1 if i == 2 else 2)
        header = headers[s_idx]
        messages = [{'role': 'system', 'content': 't10 t11'}, {'role': 'user', 'content': 't12 ' + header + ' t13'}]
        rows.append({
            'key': f'dk{i}', 'site': f's{s_idx}', 'header': header, 'messages': messages, 'tools': [],
            'task_id': f'dt{i}', 'family': f'fam{i}', 'source_groups': [f'dg{i}'], 'split': 'dev-seen',
            'source_kind': 'rollout', 'experience_text': f't{30 + i} t{31 + i}',
            'target': {'role': 'assistant', 'content': f't{8 + i % 2}'},
        })
    # Peer pool: only row dk0 (site s0, task dt0) has a same-site support peer (sup0, site s0, task ts0).
    # For row dk1 (also site s0), put it in same source_group as sup0 so ONLY dk0 gets support_rows == 1!
    peer_pool = [
        {'key': 'sup0', 'site': 's0', 'task_id': 'ts0', 'family': 'fam0', 'source_groups': ['dg1'],
         'header': headers[0], 'messages': rows[0]['messages'], 'experience_text': 't30 t31',
         'target': {'role': 'assistant', 'content': 't8'}},
        {'key': 'pA', 'site': 'sa', 'task_id': 'ta', 'family': 'fam0', 'source_groups': ['ga'], 'experience_text': 't32 t33'},
        {'key': 'pB', 'site': 'sb', 'task_id': 'tb', 'family': 'fam1', 'source_groups': ['gb'], 'experience_text': 't34 t35'},
        {'key': 'pC', 'site': 'sc', 'task_id': 'tc', 'family': 'fam2', 'source_groups': ['gc'], 'experience_text': 't36 t37'},
        {'key': 'pD', 'site': 'sd', 'task_id': 'td', 'family': 'fam3', 'source_groups': ['gd'], 'experience_text': 't38 t39'},
    ]
    sites = run_t2.Sites(engine, tmp_path / 'run-abl')
    sites.path.parent.mkdir(parents=True, exist_ok=True)
    block = sites.block(rows[0])
    targets = tuple(sorted(target_parameters(engine.shared_model)))
    cfg = CompiledSiteConfig(
        layout=tuple(state_layout(block)), targets=targets, rank=2, num_slots=4,
        value_dim=16, key_dim=8, num_heads=2, adapter_inner_rank=1, support_conditioning=True,
    )
    head = CompiledSiteHead(cfg)
    adapter_id = create_compiler_adapter(engine, targets, 2)
    res = run_t2.ablation(
        engine, head, sites, rows, adapter_id, 0, rows,
        writer=writer, peer_pool=peer_pool, seed=0, k_pos=1, k_neg=0, k_support=1,
    )
    # 1. Strictly disjoint shuffled_kb donors found for all rows -> 0 overlap rows
    assert res['shuffled_kb_overlap_rows'] == 0
    assert res['shuffled_kb_minus_joint'] is not None

    # 1b. When all other donors share a peer with row, shuffled_kb falls back to != and counts shuffled_kb_overlap_rows
    overlap_pool = [
        {'key': 'pShared', 'site': 'sa', 'task_id': 'ta', 'family': 'fam0', 'source_groups': ['g_shared'], 'experience_text': 't32 t33'},
        {'key': 'pX1', 'site': 'sb', 'task_id': 'tb', 'family': 'fam0', 'source_groups': ['g_only1'], 'experience_text': 't34 t35'},
        {'key': 'pX2', 'site': 'sc', 'task_id': 'tc', 'family': 'fam0', 'source_groups': ['g_only0'], 'experience_text': 't36 t37'},
    ]
    overlap_rows = [
        {**rows[0], 'key': 'ok0', 'task_id': 'ot0', 'family': 'fam0', 'source_groups': ['g_only0']},
        {**rows[1], 'key': 'ok1', 'task_id': 'ot1', 'family': 'fam0', 'source_groups': ['g_only1']},
    ]
    # ok0 gets {pShared, pX1}; ok1 gets {pShared, pX2} -> sets differ (!=) but share pShared (non-disjoint)!
    res_ov = run_t2.ablation(
        engine, head, sites, overlap_rows, adapter_id, 0, overlap_rows,
        writer=writer, peer_pool=overlap_pool, seed=0, k_pos=2, k_neg=0, k_support=0,
    )
    assert res_ov['per_row'][0]['kb_peers'] == ['pShared', 'pX1']
    assert res_ov['per_row'][1]['kb_peers'] == ['pShared', 'pX2']
    assert res_ov['shuffled_kb_overlap_rows'] == 2
    assert res_ov['shuffled_kb_minus_joint'] is not None

    # 2. Paired support_rows & support_lift_nats computed ONLY on the rows that actually have joint_no_support
    sup_rows = [r for r in res['per_row'] if r.get('joint_no_support') is not None]
    assert res['support_rows'] == len(sup_rows) == 1
    expected_sup_lift = sup_rows[0]['joint_no_support'] - sup_rows[0]['joint']
    assert res['support_lift_nats'] == pytest.approx(expected_sup_lift)
    assert res['joint_no_support_minus_joint'] == pytest.approx(expected_sup_lift)
    assert res['with_support_ce'] == pytest.approx(sup_rows[0]['joint'])
    assert res['without_support_ce'] == pytest.approx(sup_rows[0]['joint_no_support'])

    # 3. _evaluate_dev_checkpoint_selection blocks KB-presence shortcuts (kb_lift > 0 but shuffled_kb_minus_joint <= 0)
    res_shortcut = {
        'mean_ce': {'joint': 0.4319, 'joint_no_kb': 0.4667, 'shuffled_kb': 0.4319},
        'with_kb_ce': 0.4319,
        'without_kb_ce': 0.4667,
        'kb_lift_nats': 0.0348,
        'shuffled_kb_minus_joint': 0.0,
    }
    sel_shortcut = run_t2._evaluate_dev_checkpoint_selection(
        res_shortcut,
        step=100, best_dev_ce=0.50, best_dev_step=None, best_kb_lift_nats=None,
        no_improve_evals=0, kb_warmup_steps=0, live_kb_active=True,
        require_positive_kb_lift=True, allow_unselective_kb_lift=False,
    )
    assert sel_shortcut['promote'] is False
    assert sel_shortcut['dev_selection']['kb_selectivity_nats'] == pytest.approx(0.0)
    assert sel_shortcut['dev_selection']['kb_selectivity_positive'] is False
    assert sel_shortcut['dev_selection']['blocked_by_kb_selectivity'] is True
    assert sel_shortcut['dev_selection']['blocked_by_kb_lift'] is True

    # Opt-out allow_unselective_kb_lift=True lets it promote
    sel_optout = run_t2._evaluate_dev_checkpoint_selection(
        res_shortcut,
        step=100, best_dev_ce=0.50, best_dev_step=None, best_kb_lift_nats=None,
        no_improve_evals=0, kb_warmup_steps=0, live_kb_active=True,
        require_positive_kb_lift=True, allow_unselective_kb_lift=True,
    )
    assert sel_optout['promote'] is True
    assert sel_optout['dev_selection']['blocked_by_kb_selectivity'] is False

    # Genuine selective KB lift (both kb_lift_nats > 0 AND shuffled_kb_minus_joint > 0) promotes!
    res_selective = {
        **res_shortcut,
        'mean_ce': {'joint': 0.4319, 'joint_no_kb': 0.4667, 'shuffled_kb': 0.4519},
        'shuffled_kb_minus_joint': 0.0200,
    }
    sel_good = run_t2._evaluate_dev_checkpoint_selection(
        res_selective,
        step=100, best_dev_ce=0.50, best_dev_step=None, best_kb_lift_nats=None,
        no_improve_evals=0, kb_warmup_steps=0, live_kb_active=True,
        require_positive_kb_lift=True, allow_unselective_kb_lift=False,
    )
    assert sel_good['promote'] is True
    assert sel_good['dev_selection']['kb_selectivity_nats'] == pytest.approx(0.0200)
    assert sel_good['dev_selection']['kb_selectivity_positive'] is True
    assert sel_good['dev_selection']['blocked_by_kb_selectivity'] is False
    log_line = run_t2._format_dev_selection_log(100, sel_good['dev_selection'], live_kb_active=True)
    assert log_line is not None and 'kb_selectivity_nats=+0.0200' in log_line
