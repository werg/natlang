"""Comprehensive CPU unit tests for all P0 + P1 Knowledge Base core fixes:

1. VIB KL x rms_normalize_slots x init_log_sigma x max_log_sigma x detached precision_gate x use_site=False masking.
2. SeedKnowledgeBase boilerplate stripping, capped + IDF-penalized support-to-sigma, separate telemetry, key anchor.
3. Retrieval key dense gradients: sim_threshold=0.15, InfoNCE kb_key_nce_loss, Mode-2 EM k_opt + new_key persistence.
4. Live end-to-end KB RL: 256x KL dim_reduction='mean' fix, retrieval_temperature=0.25 parity, Plackett-Luce gradients
   into NativeQueryProjector + writer query_Q, kb.record_outcomes population, Wake-Sleep reproduction_step,
   t3_server automatic SQLite reload & POST /v1/natlang/compile-site/reload-kb.
5. Inkling KB encoder privileged-context enforcement & 128-d retrieval key emission -> ScopedExperienceKB ingestion.
6. Privileged-knowledge bottleneck row builder (prompt-redaction zero-leak & sibling-contrastive disjointness + held check).
"""
from __future__ import annotations

import importlib.util
import json
import math
import random
import threading
import urllib.request
from pathlib import Path
from types import SimpleNamespace

import pytest
import torch
import torch.nn.functional as F

from natlang_neuralese.compiler.compiled_site import CompiledSiteConfig, CompiledSiteHead
from natlang_neuralese.compiler.hkb_bridge import (
    ExperienceEntry,
    HeldAdmission,
    ScopedExperienceKB,
    SeedKnowledgeBase,
    record_key,
    seed_kb_sigma_from_support,
    strip_seed_kb_query_boilerplate,
)
from natlang_neuralese.compiler.hkb_em import (
    EntryOptConfig,
    KBForwardGRPOConfig,
    kb_forward_only_grpo_step,
)
from natlang_neuralese.compiler.librarian import NatlangLibrarian
from natlang_neuralese.compiler.live_kb_writer import (
    LiveExperienceWriter,
    build_live_kb_slots_variational,
    kb_key_nce_loss,
)
from natlang_neuralese.compiler.native_query import NativeExperienceProjector, NativeQueryProjector
from natlang_neuralese.compiler.per_call_hkb import PerCallCompileRequest, PerCallNeuralHKBCompiler
from natlang_neuralese.compiler.run_t2 import _em_entry_drift_and_repro, _merge_seed_kb_slots
from natlang_neuralese.compiler.t3_server import CompiledSiteService, make_http_server
from natlang_neuralese.compiler.tinker_steering import SteeringCodebook, SteeringConfig, bank_steering_vectors
from natlang_neuralese.compiler.variational_kb import (
    VariationalKBConfig,
    gaussian_log_prob,
    kl_divergence,
    plackett_luce_log_prob,
    precision_confidence,
    rms_normalize_slots,
)

REPO = Path(__file__).resolve().parents[2]


def _load_script_module(name: str, rel_path: str):
    path = REPO / rel_path
    spec = importlib.util.spec_from_file_location(name, path)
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
# 1. VIB KL stability, unified defaults, detached precision_gate, use_site=False
# ---------------------------------------------------------------------------
def test_vib_kl_unit_rms_stability_unified_defaults_and_site_masking():
    torch.manual_seed(0)
    # Unified init_log_sigma == -1.4 everywhere
    assert VariationalKBConfig().init_log_sigma == pytest.approx(-1.4)
    assert VariationalKBConfig.from_dict({'enabled': True}).init_log_sigma == pytest.approx(-1.4)
    assert EntryOptConfig().init_log_sigma == pytest.approx(-1.4)

    writer = LiveExperienceWriter(24, value_dim=16, key_dim=8, hidden_dim=16, num_heads=2, variational=True)
    assert writer.init_log_sigma == pytest.approx(-1.4)
    assert writer.max_log_sigma == pytest.approx(-0.5)
    assert len(writer.sigma_parameters()) == 2  # weight + bias

    nep = NativeExperienceProjector((16,), value_dim=16, key_dim=8, hidden_dim=16, variational=True)
    assert nep.init_log_sigma == pytest.approx(-1.4)

    # Unit-RMS mu + unit_rms_mu=True anchors sigma at prior_sigma=0.25 (NOT 1.0!)
    mu = rms_normalize_slots(torch.randn(4, 256))
    ls_opt = torch.full((4, 256), -0.5, requires_grad=True)  # starts high (sigma=0.606)
    opt = torch.optim.Adam([ls_opt], lr=0.1)
    for _ in range(40):
        opt.zero_grad()
        loss = kl_divergence(mu, ls_opt, prior_sigma=0.25, free_bits=0.0, dim_reduction='mean', unit_rms_mu=True)
        loss.backward()
        opt.step()
    final_sigma = float(torch.exp(ls_opt.detach()).mean().item())
    assert 0.20 <= final_sigma <= 0.30, f'sigma should converge to ~0.25, got {final_sigma}'

    # max_log_sigma=-0.5 clamps log_sigma_head output during SFT so sigma <= exp(-0.5) ~= 0.6065
    with torch.no_grad():
        writer.log_sigma_head.bias.fill_(5.0)
    engine = _dummy_engine(24)
    _mu, ls_clamped, _k = writer.encode_experience_distribution(engine, ['hello world'])
    assert float(ls_clamped.max().item()) <= -0.5 + 1e-6
    assert float(torch.exp(ls_clamped).max().item()) <= math.exp(-0.5) + 1e-5

    # Detached precision_gate: forward still attenuates uncertain slots, but NO gradient flows through precision_gate
    layout = (('layers.0.gated_inputs', (4,)), ('layers.1.v', (4,)))
    cfg = CompiledSiteConfig(
        layout=layout, targets=('w',), rank=2, num_slots=4, value_dim=16, key_dim=8, num_heads=2,
        variational_kb=True, precision_gate=True, kb_detach_precision_gate=True, use_site=False,
    )
    head = CompiledSiteHead(cfg)
    for layer in head.state_out.values():
        torch.nn.init.normal_(layer.weight, std=0.2)
    init_vals = {'layers.0.gated_inputs': torch.randn(3, 4), 'layers.1.v': torch.randn(3, 4)}
    z_kb = torch.randn(1, 2, 16)
    w_kb = torch.ones(1, 2)
    v_kb = torch.ones(1, 2, dtype=torch.bool)

    ls_leaf = torch.full((1, 2, 16), -1.0, requires_grad=True)
    out = head(init_vals, z_kb=z_kb, w_kb=w_kb, kb_valid=v_kb, log_sigma_kb=ls_leaf, adapter=False, apply_dropout=False)
    out.state_values['layers.0.gated_inputs'].pow(2).sum().backward()
    assert ls_leaf.grad is None or float(ls_leaf.grad.abs().sum()) == 0.0

    # use_site=False: changing z_slots MUST NOT alter output at all (zero softmax competition from frozen z_site!)
    out_a = head(
        init_vals, z_slots=torch.zeros(1, 4, 16), z_kb=z_kb, w_kb=w_kb, kb_valid=v_kb,
        log_sigma_kb=torch.full((1, 2, 16), -1.4), use_site=False, adapter=False, apply_dropout=False,
    )
    out_b = head(
        init_vals, z_slots=torch.randn(1, 4, 16) * 10.0, z_kb=z_kb, w_kb=w_kb, kb_valid=v_kb,
        log_sigma_kb=torch.full((1, 2, 16), -1.4), use_site=False, adapter=False, apply_dropout=False,
    )
    assert torch.allclose(out_a.state_values['layers.0.gated_inputs'], out_b.state_values['layers.0.gated_inputs'], atol=1e-6)


# ---------------------------------------------------------------------------
# 2. SeedKnowledgeBase boilerplate stripping, hub IDF penalty, telemetry
# ---------------------------------------------------------------------------
def test_seed_kb_boilerplate_strip_hub_penalty_and_telemetry(tmp_path):
    from hindsight_kb.kb.base import Record
    from hindsight_kb.kb.sqlite import SQLiteKB

    raw_hdr = (
        'You are executing a Natlang function call.\n'
        'You are inside this call: parse_csv(text: string): Row[]\n'
        'Instructions:\nHandle escaped quotes inside fields.\n\n'
        'In eval you can use read_file, run_tests.'
    )
    cleaned = strip_seed_kb_query_boilerplate(raw_hdr)
    assert 'You are inside this call:' not in cleaned
    assert 'In eval you can use' not in cleaned
    assert 'parse_csv(text: string): Row[]' in cleaned
    assert 'Handle escaped quotes inside fields.' in cleaned

    # Hub precision inversion fixed: support=39,208 must NEVER get higher precision than support=1!
    sig_1 = seed_kb_sigma_from_support(1)
    sig_16 = seed_kb_sigma_from_support(16)
    sig_hub = seed_kb_sigma_from_support(39_208)
    assert sig_16 < sig_1
    assert sig_hub > sig_1
    prec_1 = float(precision_confidence(torch.tensor([math.log(sig_1)]), ref_sigma=1.0).item())
    prec_hub = float(precision_confidence(torch.tensor([math.log(sig_hub)]), ref_sigma=1.0).item())
    assert prec_hub < prec_1

    # Separate seed_kb telemetry via stats_out in _merge_seed_kb_slots
    seed_path = tmp_path / 'seed-tel.sqlite'
    q_dir = F.normalize(torch.tensor([1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]), dim=-1)
    raw = SQLiteKB(seed_path, 8, 16, index='exact')
    raw.upsert([Record(7, q_dir, torch.ones(16), scope='agentic', metadata={})])
    raw.conn.execute('UPDATE records SET support=8 WHERE id=7')
    raw.conn.commit()
    raw.close()

    seen_queries = []

    class _RecordingWriter:
        init_log_sigma = -1.4

        def encode_query_texts(self, _eng, texts):
            seen_queries.extend(texts)
            return q_dir.unsqueeze(0)

    with SeedKnowledgeBase(seed_path, scopes=('agentic',), key_dim=8, value_dim=16, index='exact') as skb:
        stats: dict = {}
        _merge_seed_kb_slots(
            skb, _RecordingWriter(), None, {'header': raw_hdr, 'task_id': 't1'}, {},
            max_slots=1, stats_out=stats,
        )
        assert stats['seed_hit'] is True
        assert stats['seed_mean_sigma'] > 0.0
        assert 0.5 < stats['seed_mean_precision'] <= 1.0
        assert 'You are inside this call:' not in seen_queries[0]


# ---------------------------------------------------------------------------
# 3. Retrieval key gradients: sim_threshold=0.15, InfoNCE loss, EM key optimization
# ---------------------------------------------------------------------------
def test_retrieval_key_sim_threshold_nce_and_em_key_persistence(tmp_path):
    torch.manual_seed(11)
    # sim_threshold=0.15 strongly attenuates sim=0.0 negatives relative to old -0.25
    w_new = float(F.softplus(torch.tensor((0.0 - 0.15) / 0.25)).item())
    w_old = float(F.softplus(torch.tensor((0.0 - (-0.25)) / 0.25)).item())
    assert w_new < w_old * 0.4

    # InfoNCE key alignment loss gives dense gradients and separates pos from neg
    q = torch.randn(2, 8, requires_grad=True)
    k_pos = torch.randn(2, 8, requires_grad=True)
    k_neg = torch.randn(4, 8, requires_grad=True)
    opt = torch.optim.Adam([q, k_pos, k_neg], lr=0.1)
    l0 = kb_key_nce_loss(q, k_pos, k_neg, temperature=0.1)
    assert l0 is not None
    for _ in range(30):
        opt.zero_grad()
        loss = kb_key_nce_loss(q, k_pos, k_neg, temperature=0.1)
        loss.backward()
        opt.step()
    l_end = kb_key_nce_loss(q, k_pos, k_neg, temperature=0.1)
    assert float(l_end.item()) < float(l0.item()) * 0.25
    assert q.grad is not None and float(q.grad.abs().sum()) > 0.0
    assert k_pos.grad is not None and float(k_pos.grad.abs().sum()) > 0.0

    # build_live_kb_slots_variational supports row['kb_experience_text'] and returns q_blocks/k_pos/k_neg
    engine = _dummy_engine(24)
    writer = LiveExperienceWriter(24, value_dim=16, key_dim=8, hidden_dim=16, num_heads=2, variational=True)
    pool = [
        {'key': 'k1', 'task_id': 't1', 'family': 'f1', 'site': 's1', 'source_groups': ['g1'],
         'header': 'solve alpha', 'experience_text': 'alpha helper', 'kb_experience_text': 'secret schema FooBar'},
        {'key': 'k2', 'task_id': 't2', 'family': 'f2', 'site': 's2', 'source_groups': ['g2'],
         'header': 'solve beta', 'experience_text': 'unrelated beta'},
    ]
    chosen = []
    vb = build_live_kb_slots_variational(engine, writer, pool[0], pool, k_pos=1, k_neg=1, chosen=chosen)
    assert 'priv:k1' in chosen
    assert vb['k_pos'].shape[0] >= 1 and vb['k_neg'].shape[0] >= 1
    nce = kb_key_nce_loss(vb['q_blocks'], vb['k_pos'], vb['k_neg'])
    assert nce is not None and nce.requires_grad

    # Mode-2 EM E-step optimizes k_opt via w_kb(q, k_opt) and persists drifted new_key to ScopedExperienceKB!
    cfg = CompiledSiteConfig(
        layout=(('layers.0.gated_inputs', (4,)), ('layers.0.v', (4,))),
        targets=('w',), rank=2, num_slots=2, value_dim=16, key_dim=8, num_heads=2,
        variational_kb=True, precision_gate=True,
    )
    head = CompiledSiteHead(cfg)

    class _StubSites:
        def row(self, r):
            return r['key']

        def block(self, r):
            return r['key']

    rows = [
        {'key': f'r{i}', 'site': 'site000000000002', 'task_id': f't{i}', 'source_groups': [f'g{i}'],
         'header': f'parse json field {i}', 'target': {'content': f'answer {i}'}}
        for i in range(5)
    ]

    import natlang_neuralese.compiler.compiled_site as cs_mod
    orig_sl = cs_mod.site_loss

    def _fake_sl(_eng, _head, _site, *, z_kb=None, w_kb=None, backward=False, scale=1.0, **_kw):
        # Reward higher retrieval gate weight w_kb (drives k_opt toward support queries!) + z_kb alignment
        loss = (z_kb - 1.0).pow(2).mean() + (w_kb - 3.0).pow(2).mean()
        if backward:
            (float(scale) * loss).backward()
        return float(loss.detach().item())

    cs_mod.site_loss = _fake_sl
    try:
        kb_path = tmp_path / 'em-key-opt.sqlite'
        adm = HeldAdmission(known=frozenset({r['task_id'] for r in rows}), excluded=frozenset())
        with ScopedExperienceKB(kb_path, admission=adm, key_dim=8, value_dim=16) as em_kb:
            report, _ = _em_entry_drift_and_repro(
                engine, head, writer, em_kb, _StubSites(), [rows],
                adapter_id='ad0', basis_module=None, rng=random.Random(3),
                entry_steps=4, entry_lr=0.1, prox_lambda=0.01,
                support_batch=2, query_batch=1, repro_weight=0.1,
                variational=True, adapter=False,
            )
            assert report['e_accepted'] is True
            assert report['e_key_drift'] > 1e-4
    finally:
        cs_mod.site_loss = orig_sl


# ---------------------------------------------------------------------------
# 4. 256x KL fix, temp=0.25 parity, Plackett-Luce query+key RL, record_outcomes,
#    reproduction_step, and t3_server live SQLite reload
# ---------------------------------------------------------------------------
def test_kb_rl_256x_kl_parity_temp_025_query_grad_outcomes_and_repro(tmp_path):
    torch.manual_seed(19)
    # Retrieval temperature == 0.25 unified across every module
    assert VariationalKBConfig().retrieval_temperature == pytest.approx(0.25)
    assert KBForwardGRPOConfig().retrieval_temperature == pytest.approx(0.25)
    assert PerCallCompileRequest('s', 'h', [], [], 'c', 'p').retrieval_temperature == pytest.approx(0.25)

    # 256x KL fix: kb_forward_only_grpo_step KL matches dim_reduction='mean' (NOT 256x sum!)
    mu = torch.ones(256, requires_grad=True)
    ls = torch.full((256,), -1.4, requires_grad=True)
    prior_mu = torch.zeros(256)
    prior_ls = torch.full((256,), -1.4)
    expected_kl = float(kl_divergence(
        mu.detach().unsqueeze(0), ls.detach().unsqueeze(0),
        prior_mu=prior_mu.unsqueeze(0), prior_log_sigma=prior_ls.unsqueeze(0),
        reduction='mean', dim_reduction='mean',
    ).item())
    opt = torch.optim.SGD([mu, ls], lr=0.0)
    z_a = mu.detach() + 0.1
    z_b = mu.detach() - 0.1
    st = kb_forward_only_grpo_step(
        mu, ls, opt,
        [
            {'group': 'g1', 'reward': 1.0, 'z_sample': z_a, 'old_log_q': float(gaussian_log_prob(z_a, mu.detach(), ls.detach()))},
            {'group': 'g1', 'reward': 0.0, 'z_sample': z_b, 'old_log_q': float(gaussian_log_prob(z_b, mu.detach(), ls.detach()))},
        ],
        prior_mu=prior_mu, prior_log_sigma=prior_ls,
        cfg=KBForwardGRPOConfig(kl_beta=0.02),
    )
    assert st['kl_loss'] == pytest.approx(expected_kl, rel=1e-4)

    # Plackett-Luce RL updates BOTH entry.key AND NativeQueryProjector, populates experience_outcomes, and runs M-step repro!
    rl_mod = _load_script_module('train_kb_only_rl_test', 'scripts/neuralese_data/train_kb_only_rl.py')
    kb_path = tmp_path / 'rl-full.sqlite'
    adm = HeldAdmission(known=frozenset({'t1', 't2'}), excluded=frozenset())
    k0 = F.normalize(torch.tensor([1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]), dim=-1)
    k1 = F.normalize(torch.tensor([0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]), dim=-1)
    v0 = torch.zeros(16)
    ls0 = torch.full((16,), -1.4)

    nqp = NativeQueryProjector((8, 8), key_dim=8, hidden_dim=16)
    qp_before = {k: v.detach().clone() for k, v in nqp.state_dict().items()}
    taps = [torch.randn(8), torch.randn(8)]
    with torch.no_grad():
        q0 = nqp([t.unsqueeze(0) for t in taps])[0]
    cand_keys = torch.stack([k0, k1], dim=0)
    scores0 = F.normalize(cand_keys, dim=-1) @ F.normalize(q0, dim=-1)
    ret_good = torch.tensor([0, 1], dtype=torch.long)
    ret_bad = torch.tensor([1, 0], dtype=torch.long)
    lp_ret_good = float(plackett_luce_log_prob(scores0, ret_good, temperature=0.25).item())
    lp_ret_bad = float(plackett_luce_log_prob(scores0, ret_bad, temperature=0.25).item())
    z_good = torch.ones(16) * 0.25
    z_bad = -torch.ones(16) * 0.25

    engine = _dummy_engine(24)
    writer = LiveExperienceWriter(24, value_dim=16, key_dim=8, hidden_dim=16, num_heads=2, variational=True)

    with ScopedExperienceKB(kb_path, admission=adm, key_dim=8, value_dim=16) as kb:
        kb.add(ExperienceEntry(
            record_id='e1', scope='natlang:global', key=k0, value=v0,
            text='guard empty dict before pop', task_ids=('t1',), log_sigma=ls0,
        ))
        rollouts = [
            {
                'scope': 'natlang:global', 'record_id': 'e1', 'split': 'student_train', 'group': 't2', 'reward': 1.0,
                'z_sample': z_good.tolist(), 'old_log_q': float(gaussian_log_prob(z_good, v0, ls0)),
                'query_key': q0.tolist(), 'query_taps': [t.tolist() for t in taps],
                'candidate_keys': cand_keys.tolist(), 'retrieved_indices': ret_good.tolist(),
                'entry_candidate_idx': 0, 'old_ret_log_p': lp_ret_good,
            },
            {
                'scope': 'natlang:global', 'record_id': 'e1', 'split': 'student_train', 'group': 't2', 'reward': 0.0,
                'z_sample': z_bad.tolist(), 'old_log_q': float(gaussian_log_prob(z_bad, v0, ls0)),
                'query_key': q0.tolist(), 'query_taps': [t.tolist() for t in taps],
                'candidate_keys': cand_keys.tolist(), 'retrieved_indices': ret_bad.tolist(),
                'entry_candidate_idx': 0, 'old_ret_log_p': lp_ret_bad,
            },
        ]
        for bad in (None, '', 'confirm', 'test', 'student_trian'):
            with pytest.raises(ValueError, match='hidden/eval split'):
                rl_mod.run_kb_only_forward_grpo(kb, [rollouts[0], {**rollouts[1], 'split': bad}])
        summary = rl_mod.run_kb_only_forward_grpo(
            kb, rollouts,
            steps_per_entry=3, lr=0.05, key_lr=0.05, query_lr=1e-2,
            query_projector=nqp, writer=writer, engine=engine,
            repro_steps=2, repro_lr=1e-2,
        )
        assert summary['entries_updated'] == 1
        assert summary['query_updates'] == 1
        assert summary['outcomes_recorded'] == 2
        assert 'reproduction' in summary and summary['reproduction']['entries'] == 1.0

        # NativeQueryProjector weights actually moved under Plackett-Luce RL!
        moved = any(not torch.allclose(v, qp_before[k]) for k, v in nqp.state_dict().items())
        assert moved, 'NativeQueryProjector parameters must receive Plackett-Luce RL updates'

        # experience_outcomes table is populated for NatlangLibrarian!
        inj, ema_lift = kb.get_entry_outcome('natlang:global', 'e1')
        assert inj == 2 and ema_lift is not None


def test_t3_server_live_kb_auto_reload_and_reload_endpoint(tmp_path):
    """Verify CompiledSiteService detects live external SQLite writes automatically AND serves POST /reload-kb."""
    kb_path = tmp_path / 'live-reload.sqlite'
    adm = HeldAdmission(known=frozenset({'t1', 't2'}), excluded=frozenset())
    k_a = F.normalize(torch.tensor([1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]), dim=-1)
    k_b = F.normalize(torch.tensor([0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]), dim=-1)

    with ScopedExperienceKB(kb_path, admission=adm, key_dim=8, value_dim=16) as wkb:
        wkb.add(ExperienceEntry(
            record_id='r1', scope='natlang:global', key=k_a, value=torch.ones(16),
            text='initial', task_ids=('t1',), log_sigma=torch.full((16,), -1.4),
        ))

    # Minimal stub compiler whose compile_call reads scoped_kb.retrieve_variational_slots(k_a) and returns value mean
    class _StubCompiler:
        def __init__(self, skb):
            self.scoped_kb = skb
            self.seed_kb = None
            self.basis_module = None
            self.head = SimpleNamespace(config=SimpleNamespace(variational_kb=True))
            self._cache = {}

        def compile_call(self, req, *, owner=None):
            z, _k, _w, v, _ls = self.scoped_kb.retrieve_variational_slots(
                k_a, scopes=list(req.scopes), max_slots=1, threshold=-1.0,
            )
            val_mean = float(z[0, 0].mean().item()) if bool(v.any()) else 0.0
            return {
                'artifacts': [{'artifact': f'ad_{val_mean:.2f}'}],
                'softStates': {'soft:instructions': {'state': 'nzs1_' + 'a' * 52}},
                'cacheKey': f'ck_{val_mean:.2f}',
                'kbHits': int(v.sum().item()),
                'releaseDir': str(tmp_path),
            }

    ro_kb = ScopedExperienceKB(kb_path, admission=adm, key_dim=8, value_dim=16, readonly=True)
    service = CompiledSiteService(_StubCompiler(ro_kb), compiler_sha='c1', policy_sha='p1')
    server = make_http_server(service, host='127.0.0.1', port=0)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        def _post(path: str, payload: dict) -> dict:
            req = urllib.request.Request(
                f'http://127.0.0.1:{port}{path}',
                data=json.dumps(payload).encode('utf-8'),
                headers={'Content-Type': 'application/json'},
                method='POST',
            )
            with urllib.request.urlopen(req, timeout=5) as resp:
                return json.loads(resp.read().decode('utf-8'))

        # 1. Initial compile sees value = +1.00
        r1 = _post('/v1/natlang/compile-site', {'site_id': 's1', 'header': 'h1'})
        assert r1['adapterId'] == 'ad_1.00'

        # 2. External writer updates record value -> +3.00 (simulating train_kb_only_rl.py!)
        with ScopedExperienceKB(kb_path, admission=adm, key_dim=8, value_dim=16) as wkb:
            wkb.update_entry_payload('natlang:global', 'r1', new_value=torch.full((16,), 3.0), mark_drifted=True)

        # 3. Next compile-site call AUTOMATICALLY detects disk update without restarting server!
        r2 = _post('/v1/natlang/compile-site', {'site_id': 's1', 'header': 'h1'})
        assert r2['adapterId'] == 'ad_3.00'
        assert service.health_payload()['kbReloadCount'] >= 1

        # 4. Explicit POST /v1/natlang/compile-site/reload-kb endpoint works too!
        with ScopedExperienceKB(kb_path, admission=adm, key_dim=8, value_dim=16) as wkb:
            wkb.update_entry_payload('natlang:global', 'r1', new_key=k_b, new_value=torch.full((16,), 5.0))
        rel = _post('/v1/natlang/compile-site/reload-kb', {})
        assert rel['ok'] is True and rel['reloaded'] is True
    finally:
        server.shutdown()
        server.server_close()
        service.close()
        ro_kb.close()


# ---------------------------------------------------------------------------
# 5. Inkling KB encoder privileged enforcement & 128-d key -> ScopedExperienceKB
# ---------------------------------------------------------------------------
def test_inkling_kb_encoder_privileged_gate_and_128d_key_bank_to_kb(tmp_path):
    tikb = _load_script_module('train_inkling_kb_encoder_test', 'scripts/neuralese_data/train_inkling_kb_encoder.py')

    # Refuses self-leaking experience_text / header fallback by default
    with pytest.raises(ValueError, match='missing genuine privileged context'):
        tikb.format_kb_encoding_messages({
            'task_id': 't1', 'header': 'You are inside this call: foo()', 'experience_text': 'foo()\nVerified reply: x',
        })
    with pytest.raises(ValueError, match='duplicates row'):
        tikb.format_kb_encoding_messages({
            'task_id': 't1', 'header': 'same text', 'source_text': 'same text',
        })

    # Explicit opt-out allows legacy smoke row
    legacy_msgs = tikb.format_kb_encoding_messages(
        {'task_id': 't1', 'header': 'hdr', 'experience_text': 'exp'}, require_privileged=False,
    )
    assert 'exp' in legacy_msgs[1]['content']

    # Genuine privileged kb_experience_text passes cleanly
    priv_msgs = tikb.format_kb_encoding_messages({
        'task_id': 't1', 'header': 'call foo()', 'kb_experience_text': 'Helper API spec: bar(x, strict=True)',
    })
    assert 'Helper API spec: bar(x, strict=True)' in priv_msgs[1]['content']

    # SteeringCodebook emits 128-d normalized key alongside multi-slot z_slots & writes EVERY slot into ScopedExperienceKB
    cfg = SteeringConfig(num_slots=2, codebook_size=6, d_lfm=16, key_dim=128)
    cb = SteeringCodebook(cfg)
    # Construct two distinct, orthogonal slots to prove write_bank_entries_to_scoped_kb does NOT average them!
    slot0 = torch.zeros(16)
    slot0[:8] = 1.0
    slot1 = torch.zeros(16)
    slot1[8:] = 1.0
    z_distinct = torch.stack([slot0, slot1], dim=0)
    z_distinct = z_distinct / z_distinct.pow(2).mean(dim=-1, keepdim=True).sqrt()

    _z, probs, _kl = cb(torch.randn(2, 6))
    k128 = cb.encode_key(probs)
    assert k128 is not None and k128.shape == (128,)
    assert float(torch.linalg.vector_norm(k128).item()) == pytest.approx(1.0, abs=1e-5)

    # compute_batch_target_keys works with LiveExperienceWriter in CPU tests
    engine = _dummy_engine(24)
    embed_writer = LiveExperienceWriter(24, value_dim=16, key_dim=128, hidden_dim=16, num_heads=2)
    tgt_keys = tikb.compute_batch_target_keys(
        [{'header': 'You are inside this call: foo()\nInstructions:\nSolve alpha.'}, {'query_text': 'Solve beta.'}],
        writer=embed_writer,
        engine=engine,
    )
    assert tgt_keys.shape == (2, 128)
    assert torch.allclose(torch.linalg.vector_norm(tgt_keys, dim=-1), torch.ones(2), atol=1e-5)

    # Untrained keys (key_trained=False or missing) are REFUSED by default!
    bank_untrained_path = tmp_path / 'bank-untrained.jsonl'
    untrained_rec = {
        'task_id': 't1', 'scope': 'natlang:global', 'z_slots': z_distinct, 'key': k128,
        'ablation_gain': 0.25, 'text': 'helper spec', 'key_trained': False,
    }
    assert bank_steering_vectors([untrained_rec], bank_untrained_path, min_ablation_gain=0.1) == 1
    stored_untrained = json.loads(bank_untrained_path.read_text(encoding='utf-8').splitlines()[0])
    assert stored_untrained['key_trained'] is False

    kb_path = tmp_path / 'ink-kb.sqlite'
    adm = HeldAdmission(known=frozenset({'t1', 't2'}), excluded=frozenset())
    with ScopedExperienceKB(kb_path, admission=adm, key_dim=128, value_dim=16) as kb:
        with pytest.raises(ValueError, match='untrained retrieval key'):
            tikb.write_bank_entries_to_scoped_kb([stored_untrained], kb, min_ablation_gain=0.1)

        # Explicit opt-out allow_untrained_keys=True still works for legacy files
        legacy_written = tikb.write_bank_entries_to_scoped_kb(
            [stored_untrained], kb, min_ablation_gain=0.1, allow_untrained_keys=True,
        )
        assert legacy_written == 2

    # Trained keys (key_trained=True) import EVERY slot m in 0..M-1 as its own ExperienceEntry preserving exact z_slots[m]
    bank_path = tmp_path / 'bank-trained.jsonl'
    bank_rec = {
        'task_id': 't1', 'scope': 'natlang:global', 'z_slots': z_distinct, 'key': k128,
        'key_trained': True, 'ablation_gain': 0.25, 'text': 'helper spec',
    }
    assert bank_steering_vectors([bank_rec], bank_path, min_ablation_gain=0.1) == 1
    stored = json.loads(bank_path.read_text(encoding='utf-8').splitlines()[0])
    assert len(stored['key']) == 128
    assert stored['key_trained'] is True

    kb_trained_path = tmp_path / 'ink-kb-trained.sqlite'
    with ScopedExperienceKB(kb_trained_path, admission=adm, key_dim=128, value_dim=16) as kb:
        written = tikb.write_bank_entries_to_scoped_kb([stored], kb, min_ablation_gain=0.1)
        assert written == 2
        hits, _ = kb.retrieve(k128, scopes=('natlang:global',), exclude_tasks=('t2',), top_k=4, threshold=0.5)
        assert len(hits) == 2
        by_slot = {h.slot_index: h for h in hits}
        assert set(by_slot.keys()) == {0, 1}
        assert by_slot[0].record_id.endswith('_s0')
        assert by_slot[1].record_id.endswith('_s1')
        assert by_slot[0].text == 'helper spec'
        assert torch.allclose(by_slot[0].value, z_distinct[0], atol=1e-5)
        assert torch.allclose(by_slot[1].value, z_distinct[1], atol=1e-5)
        # Confirm slots were NOT averaged together!
        assert not torch.allclose(by_slot[0].value, by_slot[1].value, atol=1e-2)


# ---------------------------------------------------------------------------
# 6. Privileged-knowledge bottleneck row builder: zero-leak + disjointness + held exclusion
# ---------------------------------------------------------------------------
def test_privileged_kb_row_builder_redaction_contrastive_and_held_exclusion(tmp_path):
    prep = _load_script_module('prepare_privileged_kb_rows_test', 'scripts/neuralese_data/prepare_privileged_kb_rows.py')

    header_a = 'You are inside this call: patch_config(path: string): boolean\nInstructions:\nFix config validation.'
    secret_tool_doc = (
        'def validate_schema_v3(payload, allow_legacy_flags=False):\n'
        '    if "retry_backoff_ms" not in payload:\n'
        '        raise SchemaValidationError("missing retry_backoff_ms")\n'
        '    return payload["retry_backoff_ms"] >= 50\n'
    )
    row_a = {
        'site': 'a' * 64, 'binding': 'patch_config(path: string): boolean', 'header': header_a,
        'scope_header': header_a.splitlines()[0], 'body_header': 'Instructions:\nFix config validation.',
        'key': 'k_a', 'task_id': 'task_a', 'family': 'config_fix', 'source_groups': ['grp_a'],
        'messages': [
            {'role': 'system', 'content': 'Execute the function.'},
            {'role': 'user', 'content': header_a},
            {'role': 'tool', 'content': secret_tool_doc},
        ],
        'tools': [],
        'target': {'role': 'assistant', 'content': 'Call validate_schema_v3(cfg) and ensure retry_backoff_ms >= 50.'},
    }
    row_b = {
        'site': 'a' * 64, 'binding': 'patch_config(path: string): boolean', 'header': header_a,
        'scope_header': header_a.splitlines()[0], 'body_header': 'Instructions:\nFix config validation.',
        'key': 'k_b', 'task_id': 'task_b', 'family': 'config_fix', 'source_groups': ['grp_b'],
        'messages': [
            {'role': 'system', 'content': 'Execute the function.'},
            {'role': 'user', 'content': header_a},
            {'role': 'tool', 'content': 'def normalize_timeout_window(cfg): return max(50, cfg["timeout_window_ms"]) # helper implementation details here'},
        ],
        'tools': [],
        'target': {'role': 'assistant', 'content': 'Use normalize_timeout_window with timeout_window_ms clamped to 50.'},
    }
    row_held = {
        **row_a, 'key': 'k_held', 'task_id': 'held_task_1', 'source_groups': ['held_grp'],
    }
    failed_rollout_a = {
        'task_id': 'task_a', 'family': 'config_fix', 'source_groups': ['grp_a'],
        'outcome': 'test_failure',
        'error': 'SchemaValidationError: missing retry_backoff_ms when saving default config',
        'turns': [],
    }

    # (a) Prompt-redaction moves secret_tool_doc out of messages and EXCLUSIVELY into kb_experience_text
    red = prep.build_prompt_redaction_row({**row_a, 'experience_query': secret_tool_doc})
    assert red is not None
    assert red['source_kind'] == 'privileged_redaction'
    assert 'validate_schema_v3' not in red['experience_query']
    assert 'validate_schema_v3' in red['kb_experience_text']
    assert 'retry_backoff_ms' in red['kb_experience_text']
    assert all('validate_schema_v3' not in str(m.get('content') or '') for m in red['messages'])
    assert sum(str(m.get('content') or '').count(header_a) for m in red['messages']) == 1

    # (b) Sibling contrastive pairs strictly disjoint tasks (task_b gets task_a's failure->fix lesson, NEVER its own!)
    contrastive = prep.build_sibling_contrastive_rows([row_a, row_b], [failed_rollout_a])
    assert len(contrastive) == 1
    c_row = contrastive[0]
    assert c_row['task_id'] == 'task_b'
    assert c_row['lesson_source_task_id'] == 'task_a'
    assert set(c_row['source_groups']).isdisjoint(set(c_row['lesson_source_groups']))
    assert 'Pitfall:' in c_row['kb_experience_text'] and 'Invariant & Fix:' in c_row['kb_experience_text']

    # (c) End-to-end CLI excludes held tasks & produces stratified train/dev-seen/dev-unseen splits
    rows_in = tmp_path / 'in_rows.jsonl'
    rows_in.write_text('\n'.join(json.dumps(r) for r in (row_a, row_b, row_held)) + '\n', encoding='utf-8')
    fails_in = tmp_path / 'fails.jsonl'
    fails_in.write_text(json.dumps(failed_rollout_a) + '\n', encoding='utf-8')
    manifest = tmp_path / 'held_manifest.json'
    manifest.write_text(json.dumps({'tasks': [{'id': 'held_task_1'}], 'excluded_split_groups': []}), encoding='utf-8')
    out_jsonl = tmp_path / 'privileged.jsonl'

    assert prep.main([
        '--rows', str(rows_in),
        '--failed-rollouts', str(fails_in),
        '--held-manifest', str(manifest),
        '--out', str(out_jsonl),
    ]) == 0

    out_rows = [json.loads(ln) for ln in out_jsonl.read_text(encoding='utf-8').splitlines() if ln.strip()]
    assert all(r['task_id'] != 'held_task_1' for r in out_rows)
    kinds = {r['source_kind'] for r in out_rows}
    assert kinds == {'privileged_redaction', 'sibling_contrastive'}
    splits = {r['split'] for r in out_rows}
    assert 'train' in splits and 'dev-seen' in splits


def test_prepare_privileged_kb_rows_preserves_split_group_and_source_ids_for_held_exclusion(tmp_path):
    """Regression test: filter_held_rows preserves curriculum.split_group & source_ids on rows & failed rollouts."""
    prep = _load_script_module('prepare_privileged_kb_rows_held_test', 'scripts/neuralese_data/prepare_privileged_kb_rows.py')
    manifest = tmp_path / 'held_manifest.json'
    manifest.write_text(json.dumps({
        'tasks': [{'id': 'held_direct_1'}],
        'excluded_split_groups': ['held_split_grp_42'],
    }), encoding='utf-8')
    reservations = tmp_path / 'held_reservations.json'
    reservations.write_text(json.dumps({
        'schema': 'natlang.rl-held-reservations/1',
        'groups': [],
        'patterns': [r'reserved_src_99'],
        'share_rules': [],
    }), encoding='utf-8')

    row_clean = {'task_id': 'clean_1', 'source_groups': ['grp_ok'], 'curriculum': {'split_group': 'clean_sg'}}
    row_split_sib = {
        'task_id': 'sib_by_split_group',
        'source_groups': ['grp_unrelated'],
        'curriculum': {'split_group': 'held_split_grp_42'},
    }
    row_reserved_src = {
        'task_id': 'sib_by_source_id',
        'source_groups': ['grp_unrelated_2'],
        'source_ids': ['reserved_src_99/item_1'],
    }
    row_via_extra_case = {
        'task_id': 'sib_enriched_via_extra_cases',
        'source_groups': ['grp_unrelated_3'],
    }
    extra_cases = [
        {'id': 'sib_enriched_via_extra_cases', 'curriculum': {'split_group': 'held_split_grp_42'}},
    ]

    kept, excluded = prep.filter_held_rows(
        [row_clean, row_split_sib, row_via_extra_case],
        held_manifest=manifest,
        extra_cases=extra_cases,
        enrich_from_default_pools=False,
    )
    assert [r['task_id'] for r in kept] == ['clean_1']
    assert {'sib_by_split_group', 'sib_enriched_via_extra_cases'} <= excluded

    # Also verify source_ids match against reservation manifests
    kept_res, excluded_res = prep.filter_held_rows(
        [row_clean, row_reserved_src],
        held_manifest=reservations,
        enrich_from_default_pools=False,
    )
    assert [r['task_id'] for r in kept_res] == ['clean_1']
    assert 'sib_by_source_id' in excluded_res


def test_retrieval_only_rollout_does_not_train_gaussian_latent_and_kl_cap_rolls_back_query(tmp_path):
    """(1) sample_retrieval=True, sample_variational=False must NOT mutate mu/log_sigma.
    (2) KL drift cap rejection must roll back shared query_projector weights atomically."""
    from natlang_neuralese.compiler.hkb_bridge import ExperienceEntry, HeldAdmission, ScopedExperienceKB, record_key
    from natlang_neuralese.compiler.native_query import NativeQueryProjector

    rl_mod = _load_script_module('train_kb_only_rl_review3', 'scripts/neuralese_data/train_kb_only_rl.py')
    kb_path = tmp_path / 'kb.sqlite'
    kb = ScopedExperienceKB(
        kb_path, admission=HeldAdmission(known=frozenset({'t0'}), excluded=frozenset()), key_dim=8, value_dim=16,
    )

    torch.manual_seed(3)
    mu_init = torch.randn(16)
    key_init = F.normalize(torch.randn(8), dim=-1)
    ls_init = torch.full((16,), -1.4)
    kb.add_many([ExperienceEntry(
        record_id='ent_ret_only', scope='natlang:global', key=key_init, value=mu_init,
        text='retrieval only entry', task_ids=('t0',), strength=1.0, kind='guidance', log_sigma=ls_init,
    )])

    nqp = NativeQueryProjector(tap_dims=(8,), key_dim=8)
    cand_keys = torch.stack([key_init, F.normalize(torch.randn(8), dim=-1)], dim=0)
    from natlang_neuralese.compiler.variational_kb import plackett_luce_log_prob
    with torch.no_grad():
        q0_a = nqp([torch.tensor([[0.5] * 8], dtype=torch.float32)])[0]
        q0_b = nqp([torch.tensor([[-0.5] * 8], dtype=torch.float32)])[0]
        lp0_a = float(plackett_luce_log_prob(F.normalize(cand_keys, dim=-1) @ F.normalize(q0_a, dim=-1), torch.tensor([0]), temperature=0.55))
        lp0_b = float(plackett_luce_log_prob(F.normalize(cand_keys, dim=-1) @ F.normalize(q0_b, dim=-1), torch.tensor([1]), temperature=0.8))
    # 1) Retrieval-only rollouts (sample_variational=False, old_log_q=None)
    ret_rollouts = [
        {
            'scope': 'natlang:global', 'record_id': 'ent_ret_only', 'split': 'student_train', 'group': 'g1', 'reward': 1.0,
            'sample_variational': False, 'z_sample': mu_init.tolist(), 'old_log_q': None,
            'query_taps': [[0.5] * 8], 'candidate_keys': cand_keys.tolist(),
            'retrieved_indices': [0], 'entry_candidate_idx': 0, 'old_ret_log_p': lp0_a,
            'retrieval_temperature': 0.55,
        },
        {
            'scope': 'natlang:global', 'record_id': 'ent_ret_only', 'split': 'student_train', 'group': 'g1', 'reward': 0.0,
            'sample_variational': False, 'z_sample': mu_init.tolist(), 'old_log_q': None,
            'query_taps': [[-0.5] * 8], 'candidate_keys': cand_keys.tolist(),
            'retrieved_indices': [1], 'entry_candidate_idx': 0, 'old_ret_log_p': lp0_b,
            'retrieval_temperature': 0.8,
        },
    ]
    nqp_before = [p.detach().clone() for p in nqp.parameters()]
    with pytest.raises(ValueError, match='finite old_ret_log_p'):
        rl_mod.run_kb_only_forward_grpo(kb, [{**ret_rollouts[0], 'old_ret_log_p': None}])
    rep1 = rl_mod.run_kb_only_forward_grpo(
        kb, ret_rollouts, query_projector=nqp, lr=0.2, sigma_lr=0.2, key_lr=0.2, query_lr=0.2,
        steps_per_entry=1, max_kl_drift=0.05,
    )
    assert rep1['entries_updated'] == 1
    assert rep1['entries'][0]['mean_ratio'] == pytest.approx(1.0, abs=1e-5)
    rec_after = kb.kb.fetch_records([record_key('natlang:global', 'ent_ret_only')], scope='natlang:global')[0]
    var_after = kb.get_entry_variational('natlang:global', 'ent_ret_only')
    # mu & log_sigma MUST remain untouched while key & query_projector DID update
    assert torch.allclose(rec_after.value.float(), mu_init, atol=1e-5)
    assert torch.allclose(var_after['log_sigma'].float(), ls_init, atol=1e-5)
    assert not torch.allclose(F.normalize(rec_after.key.float(), dim=-1), key_init, atol=1e-5)
    assert any(not torch.allclose(p, b, atol=1e-6) for p, b in zip(nqp.parameters(), nqp_before))

    # 2) KL drift cap rejection MUST roll back shared query_projector weights identically!
    nqp_snap = [p.detach().clone() for p in nqp.parameters()]
    var_rollouts = [
        {
            'scope': 'natlang:global', 'record_id': 'ent_ret_only', 'split': 'student_train', 'group': 'g2', 'reward': 1.0,
            'sample_variational': True, 'z_sample': (mu_init + 2.0).tolist(), 'old_log_q': -20.0,
            'query_taps': [[0.5] * 8], 'candidate_keys': cand_keys.tolist(),
            'retrieved_indices': [0], 'entry_candidate_idx': 0, 'old_ret_log_p': -0.7,
        },
        {
            'scope': 'natlang:global', 'record_id': 'ent_ret_only', 'split': 'student_train', 'group': 'g2', 'reward': 0.0,
            'sample_variational': True, 'z_sample': (mu_init - 2.0).tolist(), 'old_log_q': -20.0,
            'query_taps': [[-0.5] * 8], 'candidate_keys': cand_keys.tolist(),
            'retrieved_indices': [1], 'entry_candidate_idx': 0, 'old_ret_log_p': -0.7,
        },
    ]
    rep2 = rl_mod.run_kb_only_forward_grpo(
        kb, var_rollouts, query_projector=nqp, lr=0.5, sigma_lr=0.5, key_lr=0.2, query_lr=0.5,
        steps_per_entry=3, max_kl_drift=1e-6,
    )
    assert rep2['skipped_kl_cap'] == 1 and rep2['entries_updated'] == 0
    for p, snap in zip(nqp.parameters(), nqp_snap):
        assert torch.equal(p.detach(), snap), 'KL cap rejection leaked mutations into shared query_projector!'
    kb.close()


def test_t3_kb_worker_startup_failure_raises_immediately_without_hanging(tmp_path):
    """Injected SQLite open failure during KB worker startup must fail fast, not hang callers forever."""
    from types import SimpleNamespace
    from natlang_neuralese.compiler.t3_server import CompiledSiteService

    fake_kb = SimpleNamespace(
        kb=SimpleNamespace(path=tmp_path / 'does_not_exist_dir' / 'missing.sqlite', index_kind='exact', immutable=False),
        admission=None,
        key_dim=8,
        value_dim=16,
    )
    fake_compiler = SimpleNamespace(scoped_kb=fake_kb, seed_kb=None, _cache={})
    svc = CompiledSiteService(fake_compiler, compiler_sha='c', policy_sha='p')

    with pytest.raises(RuntimeError, match='T3 KB worker startup failed'):
        svc._ensure_kb_worker()
    # Dead queue must NOT remain registered
    assert svc._worker_queue is None
    assert svc._worker_thread is None
    # Second call also fails fast instead of hanging
    with pytest.raises(RuntimeError, match='T3 KB worker startup failed'):
        svc._ensure_kb_worker()


def test_t3_from_t2_state_reconstructs_writer_and_rejects_support_traces_without_writer(tmp_path):
    """from_t2_state reconstructs embed writer from saved state; missing writer + support_traces fails loudly."""
    from test_native_serving_adapters import engine_fixture
    from natlang_neuralese.compiler.compiled_site import (
        CompiledSiteConfig, CompiledSiteHead, create_compiler_adapter, init_header_state, state_layout,
    )
    from natlang_neuralese.compiler.live_kb_writer import LiveExperienceWriter, _engine_embedding_weight
    from natlang_neuralese.compiler.per_call_hkb import PerCallNeuralHKBCompiler
    from natlang_neuralese.compiler.t3_server import CompiledSiteService, compile_site_from_body
    from natlang_neuralese.model.native_adapters import target_parameters

    engine = engine_fixture(tmp_path, 'lfm', service_template=True)
    header = 'You are inside this call: sup_srv(x: string): string\nInstructions: Return x cleanly.'
    msgs = [
        {'role': 'system', 'content': 'You are executing a Natlang function call.'},
        {'role': 'user', 'content': f'{header}\n\nIn eval you can use x.'},
    ]
    sid = init_header_state(engine, msgs, [], header)
    blk = engine.store.get_native_state(sid).block
    cfg = CompiledSiteConfig(
        layout=tuple(state_layout(blk)),
        targets=tuple(sorted(target_parameters(engine.shared_model)))[:2],
        rank=2, num_slots=4, value_dim=16, key_dim=8, num_heads=2, adapter_heads=2,
        support_conditioning=True,
    )
    head = CompiledSiteHead(cfg)
    writer = LiveExperienceWriter(
        int(_engine_embedding_weight(engine).shape[-1]), value_dim=16, key_dim=8, num_heads=2, hidden_dim=16,
    )
    state_pt = tmp_path / 'best-compiler-state.pt'
    torch.save({
        'head': head.state_dict(),
        'writer': writer.state_dict(),
        'writer_backend': 'embed',
        'config': cfg.to_dict(),
        'learn_basis': False,
    }, state_pt)

    svc = CompiledSiteService.from_t2_state(
        state_path=state_pt, release_root=tmp_path / 'rel', engine=engine, policy_sha='psha', device='cpu',
    )
    assert svc.health_payload()['hasWriter'] is True
    res = compile_site_from_body(svc, {
        'site_id': 'sup_srv', 'header': header, 'messages': msgs, 'tools': [],
        'support_traces': ['sup_srv(x)\nVerified trace: ok'],
    })
    assert res['supportTracesUsed'] == 1

    # Without a writer, passing support_traces MUST raise ValueError instead of silently returning 0
    adapter_id = create_compiler_adapter(engine, cfg.targets, cfg.rank)
    compiler_no_w = PerCallNeuralHKBCompiler(engine, head, adapter_id=adapter_id, release_root=tmp_path / 'rel2', writer=None)
    svc_no_w = CompiledSiteService(compiler_no_w, compiler_sha='c', policy_sha='p')
    with pytest.raises(ValueError, match='no loaded experience writer'):
        compile_site_from_body(svc_no_w, {
            'site_id': 'sup_srv', 'header': header, 'messages': msgs, 'tools': [],
            'support_traces': ['sup_srv(x)\nVerified trace: ok'],
        })


def test_zero_warm_lr_freezes_warm_writer_params():
    from natlang_neuralese.compiler.run_t2 import _append_writer_param_groups

    class _DualWriter(torch.nn.Module):
        def __init__(self):
            super().__init__()
            self.fresh = torch.nn.Parameter(torch.randn(4, 4))
            self.sigma = torch.nn.Parameter(torch.randn(4))
            self.warm = torch.nn.Parameter(torch.randn(8, 8))

        def fresh_parameters(self):
            return [self.fresh, self.sigma]

        def sigma_parameters(self):
            return [self.sigma]

        def warm_parameters(self):
            return [self.warm]

    # Positive warm_lr includes writer_warm group and leaves requires_grad=True
    w1 = _DualWriter()
    g1: list[dict] = []
    _append_writer_param_groups(g1, w1, lr=2e-4, warm_lr=2e-5, kb_sigma_lr_scale=0.1)
    names1 = {g['name']: g for g in g1}
    assert set(names1) == {'writer_fresh', 'writer_sigma', 'writer_warm'}
    assert w1.warm.requires_grad is True
    assert names1['writer_warm']['lr'] == pytest.approx(2e-5)

    # Zero warm_lr omits writer_warm from optimizer (saving FP32 MasterAdamW memory) and freezes warm params
    w0 = _DualWriter()
    g0: list[dict] = []
    _append_writer_param_groups(g0, w0, lr=2e-4, warm_lr=0.0, kb_sigma_lr_scale=0.1)
    names0 = {g['name']: g for g in g0}
    assert set(names0) == {'writer_fresh', 'writer_sigma'}
    assert w0.warm.requires_grad is False
    assert w0.fresh.requires_grad is True
    assert w0.sigma.requires_grad is True


# ---------------------------------------------------------------------------
# Cross-Task Disjoint FO-MAML Episodes (run_t2.py)
# ---------------------------------------------------------------------------
def test_cross_task_disjoint_fo_maml_site_filtering_episode_step_and_opt_out(monkeypatch):
    from natlang_neuralese.compiler import compiled_site as cs_mod
    from natlang_neuralese.compiler import run_t2

    assert run_t2._group_key_set({'source_groups': ['g1', '  ', '', 'g2']}) == {'g1', 'g2'}
    assert run_t2._group_key_set({'source_groups': None}) == set()

    # Site A: single-task multi-call (must be excluded by default)
    site_single_task = [
        {'key': 'a1', 'site': 's_single', 'task_id': 't1', 'source_groups': ['g1']},
        {'key': 'a2', 'site': 's_single', 'task_id': 't1', 'source_groups': ['g1']},
    ]
    # Site B: different task_ids, but overlapping source_groups siblings (must be excluded by default)
    site_sibling_only = [
        {'key': 'b1', 'site': 's_sib', 'task_id': 't2', 'source_groups': ['shared_sg', 'g2']},
        {'key': 'b2', 'site': 's_sib', 'task_id': 't3', 'source_groups': ['shared_sg', 'g3']},
    ]
    # Site C: mixed — two calls of t4 (sg_x), one sibling t5 (sg_x), and two disjoint tasks t6 (sg_y), t7 (sg_z)
    site_cross_task = [
        {'key': 'c1', 'site': 's_cross', 'task_id': 't4', 'source_groups': ['sg_x']},
        {'key': 'c2', 'site': 's_cross', 'task_id': 't4', 'source_groups': ['sg_x']},
        {'key': 'c3', 'site': 's_cross', 'task_id': 't5', 'source_groups': ['sg_x']},
        {'key': 'c4', 'site': 's_cross', 'task_id': 't6', 'source_groups': ['sg_y']},
        {'key': 'c5', 'site': 's_cross', 'task_id': 't7', 'source_groups': ['sg_z']},
    ]
    # Site D: singleton (never multicall)
    site_singleton = [{'key': 'd1', 'site': 's_one', 'task_id': 't9', 'source_groups': ['sg_9']}]

    train_by_site = {
        's_single': site_single_task,
        's_sib': site_sibling_only,
        's_cross': site_cross_task,
        's_one': site_singleton,
    }

    # 1. Default (allow_same_task=False): excludes single-task and overlapping-source_groups sites
    eligible, stats = run_t2._filter_cross_task_maml_sites(train_by_site, allow_same_task=False)
    assert len(eligible) == 1
    assert eligible[0] is site_cross_task
    assert stats == {
        'maml_sites': 1,
        'maml_sites_total_multicall': 3,
        'maml_sites_single_task_excluded': 2,
        'maml_allow_same_task': False,
    }

    # 2. Opt-out (allow_same_task=True): keeps all 3 multicall sites
    eligible_opt, stats_opt = run_t2._filter_cross_task_maml_sites(train_by_site, allow_same_task=True)
    assert len(eligible_opt) == 3
    assert stats_opt == {
        'maml_sites': 3,
        'maml_sites_total_multicall': 3,
        'maml_sites_single_task_excluded': 0,
        'maml_allow_same_task': True,
    }

    # 3. _fo_maml_episode_step selects ONLY strictly task-disjoint & source_groups-disjoint support rows
    cfg = CompiledSiteConfig(
        layout=(('layers.0.gated_inputs', (4,)), ('layers.1.v', (4,))),
        targets=('w',), rank=2, num_slots=2, value_dim=8, key_dim=8, num_heads=2,
    )
    head = CompiledSiteHead(cfg)

    class _StubSites:
        def block(self, r):
            return {'key': r['key']}

        def row(self, r):
            return r

    monkeypatch.setattr(
        cs_mod,
        'init_block_values',
        lambda _blk: {'layers.0.gated_inputs': torch.ones(2, 4), 'layers.1.v': torch.ones(2, 4)},
    )

    recorded_calls: list[tuple[str, str, bool]] = []

    def _recording_site_loss(_eng, _head, row_obj, *, z_slots=None, backward=False, scale=1.0, **_kw):
        # Inner-loop support calls run with head frozen; outer query call runs with head unfrozen.
        is_query = next(_head.parameters()).requires_grad
        recorded_calls.append((row_obj['key'], row_obj['task_id'], is_query))
        loss = (z_slots - 0.5).pow(2).mean()
        if backward:
            (float(scale) * loss).backward()
        return float(loss.detach().item())

    monkeypatch.setattr(cs_mod, 'site_loss', _recording_site_loss)

    # Single-task and sibling-only sites return None by default (no valid disjoint episode)
    assert run_t2._fo_maml_episode_step(
        None, head, _StubSites(), site_single_task,
        adapter_id='ad', basis_module=None, inner_steps=1, inner_lr=0.05,
        prox_lambda=0.01, reptile_weight=0.0, scale=1.0, allow_same_task=False, rng=random.Random(0),
    ) is None
    assert run_t2._fo_maml_episode_step(
        None, head, _StubSites(), site_sibling_only,
        adapter_id='ad', basis_module=None, inner_steps=1, inner_lr=0.05,
        prox_lambda=0.01, reptile_weight=0.0, scale=1.0, allow_same_task=False, rng=random.Random(0),
    ) is None

    # Cross-task site: across 20 seeded draws, every query's support set is strictly disjoint in task_id & source_groups!
    by_key = {r['key']: r for r in site_cross_task}
    rng = random.Random(123)
    seen_queries: set[str] = set()
    for _ in range(20):
        recorded_calls.clear()
        head.zero_grad()
        q_loss = run_t2._fo_maml_episode_step(
            None, head, _StubSites(), site_cross_task,
            adapter_id='ad', basis_module=None, inner_steps=1, inner_lr=0.05,
            prox_lambda=0.01, reptile_weight=0.1, scale=1.0, allow_same_task=False, rng=rng,
        )
        assert q_loss is not None
        support_keys = [k for k, _tid, is_q in recorded_calls if not is_q]
        query_keys = [k for k, _tid, is_q in recorded_calls if is_q]
        assert len(query_keys) == 1 and len(support_keys) >= 1
        q_row = by_key[query_keys[0]]
        seen_queries.add(q_row['key'])
        q_groups = run_t2._group_key_set(q_row)
        for sk in support_keys:
            s_row = by_key[sk]
            assert s_row['task_id'] != q_row['task_id'], f'same-task leak: {q_row} vs {s_row}'
            assert not (q_groups & run_t2._group_key_set(s_row)), f'source_groups sibling leak: {q_row} vs {s_row}'
    assert len(seen_queries) >= 3

    # Opt-out allow_same_task=True runs on single-task site cleanly
    recorded_calls.clear()
    q_opt = run_t2._fo_maml_episode_step(
        None, head, _StubSites(), site_single_task,
        adapter_id='ad', basis_module=None, inner_steps=1, inner_lr=0.05,
        prox_lambda=0.01, reptile_weight=0.0, scale=1.0, allow_same_task=True, rng=random.Random(0),
    )
    assert q_opt is not None
    assert len(recorded_calls) == 2

    # CLI exposes --allow-same-task-maml defaulting to False and opting in cleanly
    def _parse_train(extra: list[str]):
        captured = {}

        def _fake_train(ns):
            captured['ns'] = ns
            return 0

        monkeypatch.setattr(run_t2, 'train', _fake_train)
        run_t2.main(['train', '--rows', 'r.jsonl', '--checkpoint', 'c.pt', '--base', 'b', '--out', 'o', *extra])
        return captured['ns']

    assert _parse_train([]).allow_same_task_maml is False
    assert _parse_train(['--allow-same-task-maml']).allow_same_task_maml is True




