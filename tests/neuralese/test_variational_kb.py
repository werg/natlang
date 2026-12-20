"""Targeted CPU unit tests for the Variational Knowledge-Base bottleneck, Bayesian precision gating,
SQLite variational persistence, Mode-1/2 variational EM, Mode-3A forward-only GRPO, Mode-3B action-only
per-token distillation, and frozen-decoder KB-only training."""
from __future__ import annotations

import json
import math
from pathlib import Path
from types import SimpleNamespace

import pytest
import torch

from natlang_neuralese.compiler.compiled_site import CompiledSiteConfig, CompiledSiteHead
from natlang_neuralese.compiler.hkb_bridge import ExperienceEntry, HeldAdmission, ScopedExperienceKB
from natlang_neuralese.compiler.hkb_em import (
    EntryOptConfig,
    HindsightEncodeConfig,
    KBActionDistillConfig,
    KBForwardGRPOConfig,
    hindsight_encode_step,
    kb_action_distill_step,
    kb_forward_only_grpo_step,
    optimize_kb_entry,
    reproduction_loss,
)
from natlang_neuralese.compiler.live_kb_writer import KbIndex, LiveExperienceWriter, build_live_kb_slots_variational
from natlang_neuralese.compiler.variational_kb import (
    VariationalKBConfig,
    gaussian_log_prob,
    kl_divergence,
    plackett_luce_log_prob,
    precision_confidence,
    reparameterize,
    sample_stochastic_retrieval,
)


class _DummyTokenizer:
    def __call__(self, text: str, add_special_tokens: bool = False):
        ids = [(ord(ch) % 61) + 1 for ch in (text or 'x')]
        return {'input_ids': ids}


def _dummy_engine(embed_dim: int = 32):
    emb = torch.randn(64, embed_dim)
    port = SimpleNamespace(input_embedding_weight=emb)
    shared = SimpleNamespace(port=port, named_parameters=lambda: [])
    return SimpleNamespace(shared_model=shared, tokenizer=_DummyTokenizer())


def test_variational_primitives_exact_math_and_gradients():
    torch.manual_seed(0)
    mu = torch.randn(2, 4, 16, requires_grad=True)
    ls = torch.full((2, 4, 16), -1.5, requires_grad=True)

    # Eval/serving returns exact deterministic mean mu
    z_det, eps_det, lp_det = reparameterize(mu, ls, sample=False)
    assert torch.allclose(z_det, mu)
    assert torch.allclose(eps_det, torch.zeros_like(mu))

    # Training sample matches exact Normal log_prob and flows gradients to mu and log_sigma
    gen = torch.Generator().manual_seed(7)
    z_s, eps_s, lp_s = reparameterize(mu, ls, sample=True, generator=gen)
    ref_dist = torch.distributions.Normal(mu, torch.exp(ls))
    assert torch.allclose(lp_s, ref_dist.log_prob(z_s).sum(dim=-1), atol=1e-5)
    assert not torch.allclose(z_s, mu)

    # Exact analytical KL matches torch.distributions.kl_divergence
    prior_mu = torch.randn(2, 4, 16)
    prior_ls = torch.full((2, 4, 16), -0.5)
    kl = kl_divergence(mu, ls, prior_mu=prior_mu, prior_log_sigma=prior_ls, reduction='none')
    ref_kl = torch.distributions.kl_divergence(
        torch.distributions.Normal(mu, torch.exp(ls)),
        torch.distributions.Normal(prior_mu, torch.exp(prior_ls)),
    ).sum(dim=-1)
    assert torch.allclose(kl, ref_kl, atol=1e-5)

    # Free bits clamps from below without zeroing gradients above the budget
    kl_fb = kl_divergence(mu, ls, prior_sigma=1.0, free_bits=100.0, reduction='mean')
    assert float(kl_fb.item()) == pytest.approx(100.0)

    # Precision confidence decreases monotonically with uncertainty
    c_low = precision_confidence(torch.full((1, 2, 16), -4.0), ref_sigma=1.0)
    c_high = precision_confidence(torch.full((1, 2, 16), 1.5), ref_sigma=1.0)
    assert float(c_low.mean()) > 0.99
    assert float(c_high.mean()) < 0.1

    # Gradients flow cleanly into both mu and log_sigma
    (z_s.pow(2).sum() + kl.mean()).backward()
    assert mu.grad is not None and float(mu.grad.abs().sum()) > 0.0
    assert ls.grad is not None and float(ls.grad.abs().sum()) > 0.0


def test_stochastic_retrieval_plackett_luce_without_replacement_and_grad():
    scores = torch.tensor([0.1, 1.5, 0.8, -0.3, 2.0], requires_grad=True)
    gen = torch.Generator().manual_seed(11)
    idxs, lp = sample_stochastic_retrieval(scores, k=3, temperature=0.5, sample=True, generator=gen)
    assert idxs.shape == (3,)
    assert len(set(idxs.tolist())) == 3
    lp_re = plackett_luce_log_prob(scores, idxs, temperature=0.5)
    assert torch.allclose(lp, lp_re, atol=1e-6)
    lp.backward()
    assert scores.grad is not None and float(scores.grad.abs().sum()) > 0.0


def test_compiled_site_head_precision_gate_and_kb_only_parameters():
    layout = (('layers.0.gated_inputs', (8,)), ('layers.1.v', (2, 4)))
    targets = ('layers.0.self_attn.q_proj.weight',)
    cfg = CompiledSiteConfig(
        layout=layout, targets=targets, rank=4, num_slots=4, value_dim=16, key_dim=8,
        num_heads=2, adapter_heads=2, adapter_inner_rank=2,
        variational_kb=True, precision_gate=True, kb_prior_sigma=1.0,
    )
    head = CompiledSiteHead(cfg)
    # Give state_out non-zero weights so state residuals respond to KB slots
    for layer in head.state_out.values():
        torch.nn.init.normal_(layer.weight, std=0.2)

    init_vals = {
        'layers.0.gated_inputs': torch.randn(3, 8),
        'layers.1.v': torch.randn(3, 2, 4),
    }
    z_kb = torch.randn(1, 2, 16) * 2.0
    w_kb = torch.ones(1, 2)
    valid = torch.ones(1, 2, dtype=torch.bool)

    out_confident = head(
        init_vals, z_kb=z_kb, w_kb=w_kb, kb_valid=valid,
        log_sigma_kb=torch.full((1, 2, 16), -4.0), adapter=False, apply_dropout=False,
    )
    out_uncertain = head(
        init_vals, z_kb=z_kb, w_kb=w_kb, kb_valid=valid,
        log_sigma_kb=torch.full((1, 2, 16), 2.0), adapter=False, apply_dropout=False,
    )
    out_no_kb = head(init_vals, adapter=False, apply_dropout=False)

    # High-uncertainty KB slots must stay significantly closer to the no-KB (null_slot) baseline
    diff_conf = (out_confident.state_values['layers.0.gated_inputs'] - out_no_kb.state_values['layers.0.gated_inputs']).abs().mean()
    diff_unc = (out_uncertain.state_values['layers.0.gated_inputs'] - out_no_kb.state_values['layers.0.gated_inputs']).abs().mean()
    assert float(diff_unc) < float(diff_conf)

    # Opt-out precision_gate=False ignores log_sigma_kb
    cfg_no_gate = CompiledSiteConfig.from_dict({**cfg.to_dict(), 'precision_gate': False})
    head_no_gate = CompiledSiteHead(cfg_no_gate)
    head_no_gate.load_state_dict(head.state_dict())
    a = head_no_gate(init_vals, z_kb=z_kb, w_kb=w_kb, kb_valid=valid, log_sigma_kb=torch.full((1, 2, 16), -4.0), adapter=False, apply_dropout=False)
    b = head_no_gate(init_vals, z_kb=z_kb, w_kb=w_kb, kb_valid=valid, log_sigma_kb=torch.full((1, 2, 16), 2.0), adapter=False, apply_dropout=False)
    assert torch.allclose(a.state_values['layers.0.gated_inputs'], b.state_values['layers.0.gated_inputs'])

    # Legacy config dict without variational fields defaults to variational_kb=False
    legacy_dict = cfg.to_dict()
    for k in ('variational_kb', 'precision_gate', 'kb_kl_beta', 'kb_free_bits', 'kb_prior_sigma'):
        legacy_dict.pop(k)
    assert CompiledSiteConfig.from_dict(legacy_dict).variational_kb is False

    # kb_only_parameters excludes HeaderEncoder and AdapterReader
    kb_ids = {id(p) for p in head.kb_only_parameters()}
    assert all(id(p) not in kb_ids for p in head.encoder.parameters())
    assert id(head.family_queries) not in kb_ids
    assert all(id(p) not in kb_ids for p in head.core_out.parameters())
    assert all(id(p) in kb_ids for p in head.state_out.parameters())
    assert id(head.null_slot) not in kb_ids


def test_writer_variational_slots_and_hkb_sqlite_roundtrip(tmp_path):
    torch.manual_seed(3)
    engine = _dummy_engine(embed_dim=24)
    writer = LiveExperienceWriter(24, value_dim=16, key_dim=8, hidden_dim=16, num_heads=2, variational=True)

    pool = [
        {'key': 'k1', 'task_id': 't1', 'family': 'code', 'site': 's1', 'source_groups': ['g1'],
         'header': 'fix parser edge case', 'experience_text': 'check empty input before split'},
        {'key': 'k2', 'task_id': 't2', 'family': 'code', 'site': 's1', 'source_groups': ['g2'],
         'header': 'fix parser quoting', 'experience_text': 'handle escaped quotes in csv'},
        {'key': 'k3', 'task_id': 't3', 'family': 'other', 'site': 's2', 'source_groups': ['g3'],
         'header': 'sort list', 'experience_text': 'use stable key sort'},
    ]
    index = KbIndex(engine, writer, pool)
    vb_eval = build_live_kb_slots_variational(
        engine, writer, pool[0], pool, k_pos=1, k_neg=1, index=index, sample=False, stochastic_retrieval=True,
    )
    assert torch.allclose(vb_eval['z_kb'], vb_eval['mu_kb'])
    assert vb_eval['log_sigma_kb'].shape == vb_eval['z_kb'].shape
    assert float(vb_eval['kl_loss'].item()) >= 0.0

    vb_train = build_live_kb_slots_variational(
        engine, writer, pool[0], pool, k_pos=1, k_neg=1, index=index, sample=True, stochastic_retrieval=True,
    )
    assert not torch.allclose(vb_train['z_kb'], vb_train['mu_kb'])

    # ScopedExperienceKB variational persistence & retrieval
    mu, ls, key = writer.encode_experience_distribution(engine, ['check empty input before split'])
    kb_path = tmp_path / 'var-kb.sqlite'
    with ScopedExperienceKB(
        kb_path, admission=HeldAdmission(known=frozenset({'t1', 't2'}), excluded=frozenset()),
        key_dim=8, value_dim=16,
    ) as kb:
        kb.add(ExperienceEntry(
            record_id='rec-1', scope='fn:site1', key=key[0].detach(), value=mu[0].detach(),
            text='check empty input before split', task_ids=('t1',), log_sigma=ls[0].detach(),
        ))
        z_r, k_r, w_r, v_r, ls_r = kb.retrieve_variational_slots(
            key[0].detach(), scopes=['fn:site1'], exclude_tasks=('t2',), max_slots=4, threshold=-1.0,
        )
        assert int(v_r.sum()) == 1
        assert torch.allclose(ls_r[0, 0], ls[0].detach(), atol=1e-5)

        new_ls = ls[0].detach() - 0.5
        kb.update_entry_payload('fn:site1', 'rec-1', new_value=mu[0].detach() + 0.2, new_log_sigma=new_ls, mark_drifted=True)
        drifted = kb.iter_drifted_entries()
        assert len(drifted) == 1 and drifted[0]['log_sigma'] is not None
        assert torch.allclose(drifted[0]['log_sigma'], new_ls, atol=1e-5)

        # Variational M-step reproduction_loss backprops into both value_head and log_sigma_head
        # Default converge_tol=0.05 keeps unconverged drifted entries active; converge_tol=None opts out.
        r_loss, pairs, stats = reproduction_loss(writer, engine, kb)
        assert r_loss is not None and stats['variational'] == 1.0 and pairs == []
        _, opt_out_pairs, _ = reproduction_loss(writer, engine, kb, converge_tol=None)
        assert opt_out_pairs == [('fn:site1', 'rec-1')]
        r_loss.backward()
        assert writer.log_sigma_head.bias.grad is not None
        assert float(writer.log_sigma_head.bias.grad.abs().sum()) > 0.0


def test_variational_modes_1_2_3a_3b_and_cli(tmp_path):
    torch.manual_seed(5)
    engine = _dummy_engine(embed_dim=24)
    writer = LiveExperienceWriter(24, value_dim=16, key_dim=8, hidden_dim=16, num_heads=2, variational=True)
    opt = torch.optim.AdamW(writer.parameters(), lr=1e-2)

    # Mode 1: Variational Cross-Peer SFT
    target_vec = torch.randn(16)
    s1 = hindsight_encode_step(
        writer, engine, opt,
        pairs=[{
            'source_text': 'use dict.get with default',
            'query_text': 'avoid KeyError on missing key',
            'source_task_id': 't1', 'target_task_id': 't2',
            'target': target_vec,
        }],
        decoder_loss_fn=lambda z_kb, _k, tgts: (z_kb[0] - tgts[0]).pow(2).mean(),
        cfg=HindsightEncodeConfig(mode='cross_peer', variational=True, kl_beta=1e-2, free_bits=0.1),
    )
    assert s1['variational'] == 1.0 and s1['kl_loss'] >= 0.1 and s1['mean_sigma'] > 0.0

    # Mode 2: Variational E-step entry optimization on frozen decoder
    true_dir = torch.nn.functional.normalize(torch.randn(16), dim=-1)
    init_v = torch.zeros(16)
    init_k = torch.nn.functional.normalize(torch.randn(8), dim=-1)
    init_ls = torch.full((16,), -2.0)

    def _score_fn(v_cur, _k_cur, batch):
        pol = torch.stack([(v_cur * true_dir).sum() * (1.0 if ex['reward'] > 0.5 else -1.0) for ex in batch])
        ref = torch.zeros_like(pol)
        return pol, ref

    examples = [
        {'group': f'g{i // 2}', 'reward': 1.0 if i % 2 == 0 else 0.0}
        for i in range(8)
    ]
    kb_path = tmp_path / 'em.sqlite'
    with ScopedExperienceKB(
        kb_path, admission=HeldAdmission(known=frozenset({'t1'}), excluded=frozenset()),
        key_dim=8, value_dim=16,
    ) as kb:
        kb.add(ExperienceEntry(
            record_id='e1', scope='fn:s1', key=init_k, value=init_v,
            text='lesson', task_ids=('t1',), log_sigma=init_ls,
        ))
        res = optimize_kb_entry(
            init_v, init_k, _score_fn, examples,
            cfg=EntryOptConfig(steps=12, lr=0.1, variational=True, min_query_gain=1e-4),
            init_log_sigma=init_ls, kb=kb, scope='fn:s1', record_id='e1',
        )
        assert res.accepted is True and res.log_sigma_best is not None
        assert float((res.value_best * true_dir).sum()) > 0.2

    # Mode 3A: Pure Forward-Only Variational GRPO (zero decoder backprop!) + train_kb_only_rl.py CLI
    mu = torch.zeros(16, requires_grad=True)
    ls = torch.full((16,), -1.0, requires_grad=True)
    grpo_opt = torch.optim.AdamW([mu, ls], lr=0.1)
    good_z = true_dir * 0.5
    bad_z = -true_dir * 0.5
    rollouts = [
        {'group': 'task-a', 'reward': 1.0, 'z_sample': good_z, 'old_log_q': float(gaussian_log_prob(good_z, mu.detach(), ls.detach()))},
        {'group': 'task-a', 'reward': 0.0, 'z_sample': bad_z, 'old_log_q': float(gaussian_log_prob(bad_z, mu.detach(), ls.detach()))},
    ]
    for _ in range(5):
        st = kb_forward_only_grpo_step(
            mu, ls, grpo_opt, rollouts,
            prior_mu=torch.zeros(16), prior_log_sigma=torch.full((16,), -1.0),
            cfg=KBForwardGRPOConfig(kl_beta=0.01),
        )
        assert st['skipped_zero_spread'] == 0.0
    assert float((mu.detach() * true_dir).sum()) > 0.1

    # End-to-end CLI test for scripts/neuralese_data/train_kb_only_rl.py
    import importlib.util
    cli_path = Path(__file__).resolve().parents[2] / 'scripts' / 'neuralese_data' / 'train_kb_only_rl.py'
    spec = importlib.util.spec_from_file_location('train_kb_only_rl', cli_path)
    mod = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    spec.loader.exec_module(mod)
    rollout_file = tmp_path / 'kb_rollouts.jsonl'
    rollout_file.write_text('\n'.join([
        json.dumps({'scope': 'fn:s1', 'record_id': 'e1', 'group': 'task-a', 'split': 'student_train', 'reward': 1.0,
                    'z_sample': good_z.tolist(), 'old_log_q': rollouts[0]['old_log_q']}),
        json.dumps({'scope': 'fn:s1', 'record_id': 'e1', 'group': 'task-a', 'split': 'student_train', 'reward': 0.0,
                    'z_sample': bad_z.tolist(), 'old_log_q': rollouts[1]['old_log_q']}),
    ]) + '\n', encoding='utf-8')
    out_json = tmp_path / 'rl_summary.json'
    held_manifest = tmp_path / 'held_manifest.json'
    held_manifest.write_text(
        json.dumps({'tasks': [{'id': 'held-task-999'}], 'excluded_split_groups': []}),
        encoding='utf-8',
    )
    assert mod.main([
        '--kb', str(kb_path), '--rollouts', str(rollout_file),
        '--held-manifest', str(held_manifest),
        '--key-dim', '8', '--value-dim', '16', '--steps-per-entry', '3', '--out', str(out_json),
    ]) == 0
    cli_summary = json.loads(out_json.read_text(encoding='utf-8'))
    assert cli_summary['entries_updated'] == 1

    # Mode 3B: Per-token Action-Only Distillation NEVER leaks gradients from masked-out (<think>) positions
    proj = torch.nn.Linear(16, 6, bias=False)
    torch.manual_seed(99)
    w1 = LiveExperienceWriter(24, value_dim=16, key_dim=8, hidden_dim=16, num_heads=2, variational=True)
    w2 = LiveExperienceWriter(24, value_dim=16, key_dim=8, hidden_dim=16, num_heads=2, variational=True)
    w2.load_state_dict(w1.state_dict())

    # First 3 tokens are <think> (mask=0), last 3 tokens are code/action tokens (mask=1)
    action_mask = torch.tensor([0.0, 0.0, 0.0, 1.0, 1.0, 1.0])
    t_lp_a = torch.tensor([-9.0, -8.0, -7.0, -0.2, -0.3, -0.1])
    t_lp_b = torch.tensor([+5.0, +4.0, +3.0, -0.2, -0.3, -0.1])  # wildly different on <think>, identical on action!

    def _run_distill(w_mod, t_lp):
        torch.manual_seed(123)
        o = torch.optim.SGD(w_mod.parameters(), lr=0.05)
        return kb_action_distill_step(
            w_mod, engine, o,
            batch=[{'source_text': 'coding hint', 'teacher_token_logps': t_lp, 'action_mask': action_mask}],
            student_action_logps_fn=lambda z_kb, _ls, _k, _b: proj(z_kb),
            cfg=KBActionDistillConfig(mode='reverse_kl_pg', kl_beta=1e-3),
        )

    st_a = _run_distill(w1, t_lp_a)
    st_b = _run_distill(w2, t_lp_b)
    assert st_a['action_tokens'] == 3.0
    assert st_a['distill_loss'] == pytest.approx(st_b['distill_loss'], abs=1e-6)
    for p1, p2 in zip(w1.parameters(), w2.parameters()):
        assert torch.allclose(p1, p2, atol=1e-6)


def test_wake_sleep_changing_views_superposition_replay_and_zero_shot(tmp_path):
    torch.manual_seed(17)
    engine = _dummy_engine(embed_dim=24)
    writer = LiveExperienceWriter(24, value_dim=16, key_dim=8, hidden_dim=16, num_heads=2, variational=True)
    opt = torch.optim.AdamW(writer.parameters(), lr=1e-2)

    kb_path = tmp_path / 'sleep-kb.sqlite'
    known = frozenset({f't{i}' for i in range(12)})
    with ScopedExperienceKB(
        kb_path, admission=HeldAdmission(known=known, excluded=frozenset()), key_dim=8, value_dim=16,
    ) as kb:
        # Admit 5 drifted entries with multiple distinct views each (cap ring buffer at 4)
        for i in range(5):
            k = torch.nn.functional.normalize(torch.randn(8), dim=-1)
            v = torch.randn(16) * 0.5
            ls = torch.full((16,), -2.0)
            rid = f'r{i}'
            kb.add(ExperienceEntry(
                record_id=rid, scope='fn:code', key=k, value=v,
                text=f'base lesson {i} about python dict handling and edge cases',
                task_ids=(f't{i}',), log_sigma=ls,
            ))
            kb.update_entry_payload('fn:code', rid, new_value=v + 0.1, new_log_sigma=ls - 0.1, mark_drifted=True)
            for j in range(5):
                kb.add_experience_view(
                    'fn:code', rid,
                    f'view {j} for lesson {i} verifying empty input guard and fallback return value',
                    task_id=f't{i + 5}', lift=0.1 * j, max_views=4,
                )
            assert len(kb.get_experience_views('fn:code', rid)) == 4

        # Mark r0 as already reproduced so it enters the replay pool
        kb.mark_reproduced([('fn:code', 'r0')])
        assert len(kb.iter_replay_entries(limit=10)) == 1

        from natlang_neuralese.compiler.hkb_em import (
            ReproductionConfig,
            eval_encoder_zero_shot_generalization,
            reproduction_step,
        )
        # Run Sleep M-step with changing views, superposition, 70/30 replay, and 25% held-out zero-shot probe
        stats = reproduction_step(
            writer, engine, opt, kb,
            cfg=ReproductionConfig(
                steps=4, changing_views=True, replay_ratio=0.3, superposition_weight=0.25,
                held_fraction=0.25, converge_tol=None, mark_after=True, seed=7,
            ),
        )
        assert stats['entries'] == 3.0
        assert stats['replay_entries'] == 1.0
        assert stats['held_entries'] == 1.0
        assert 'held_kl_before' in stats and 'held_kl_after' in stats
        assert stats['final_loss'] < stats['initial_loss']

        zs = eval_encoder_zero_shot_generalization(writer, engine, kb.iter_drifted_entries(only_unreproduced=False))
        assert zs['entries'] == 5.0 and zs['held_kl'] >= 0.0


def test_native_experience_projector_seed_kb_and_librarian_bayesian_merge(tmp_path):
    torch.manual_seed(21)
    from hindsight_kb.kb.base import Record
    from hindsight_kb.kb.sqlite import SQLiteKB
    from natlang_neuralese.compiler.hkb_bridge import SeedKnowledgeBase
    from natlang_neuralese.compiler.librarian import (
        NatlangLibrarian,
        bayesian_merge_gaussians,
        build_counterfactual_librarian_example,
        parse_librarian_choice,
    )
    from natlang_neuralese.compiler.native_query import (
        NativeExperienceProjector,
        distill_native_experience_projector,
    )

    # 1. NativeExperienceProjector distills cleanly into 000000002's (mu, log_sigma, key) space
    proj = NativeExperienceProjector((16, 16), value_dim=16, key_dim=8, hidden_dim=32, variational=True)
    opt = torch.optim.AdamW(proj.parameters(), lr=3e-2)
    taps = [torch.randn(4, 5, 16), torch.randn(4, 5, 16)]
    t_mu = torch.randn(4, 16)
    t_key = torch.nn.functional.normalize(torch.randn(4, 8), dim=-1)
    t_ls = torch.full((4, 16), -1.5)
    first = distill_native_experience_projector(proj, opt, taps, t_mu, t_key, teacher_log_sigma=t_ls)
    for _ in range(15):
        last = distill_native_experience_projector(proj, opt, taps, t_mu, t_key, teacher_log_sigma=t_ls)
    assert last['loss'] < first['loss'] * 0.5
    assert last['mean_cosine'] > 0.8
    ks_b, mus_b, lss_b = proj.forward_blocks([taps[0][:1], taps[1][:1]], max_slots=3)
    assert ks_b.shape == (3, 8) and mus_b.shape == (3, 16) and lss_b.shape == (3, 16)

    # 2. SeedKnowledgeBase derives tighter empirical uncertainty for moderately reinforced records (support=16 vs 1)
    #    while IDF-penalizing extreme-support boilerplate hubs (support=39208) so hubs never dominate specific memories
    seed_path = tmp_path / 'seed-000000002.sqlite'
    raw_kb = SQLiteKB(seed_path, 8, 16, index='exact')
    q_dir = torch.nn.functional.normalize(torch.tensor([1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]), dim=-1)
    raw_kb.upsert([
        Record(1, q_dir, torch.ones(16), scope='agentic', metadata={'tier': 'consolidated'}),
        Record(2, torch.nn.functional.normalize(q_dir + 0.05 * torch.randn(8), dim=-1), -torch.ones(16), scope='agentic', metadata={}),
        Record(3, torch.nn.functional.normalize(q_dir + 0.06 * torch.randn(8), dim=-1), torch.ones(16) * 0.5, scope='agentic', metadata={}),
    ])
    raw_kb.conn.execute('UPDATE records SET support=16 WHERE id=1')
    raw_kb.conn.execute('UPDATE records SET support=1 WHERE id=2')
    raw_kb.conn.execute('UPDATE records SET support=39208 WHERE id=3')
    raw_kb.conn.commit()
    raw_kb.close()

    with SeedKnowledgeBase(seed_path, scopes=('agentic',), key_dim=8, value_dim=16, index='exact') as skb:
        sz, sk, sw, sv, sls, rids = skb.retrieve_variational_slots(q_dir, max_slots=3, prior_sigma=0.25, support_scale=2.0, return_ids=True)
        assert int(sv.sum()) == 3
        ls_by_id = {rid: float(sls[0, i].mean()) for i, rid in enumerate(rids)}
        # Moderate consolidation (support=16) is mildly tighter than episodic (support=1)
        assert ls_by_id[1] < ls_by_id[2]
        # Extreme boilerplate hub (support=39,208) must NOT be tighter than support=1!
        assert ls_by_id[3] > ls_by_id[2]

    # 3. NatlangLibrarian Bayesian MERGE shrinks variance and counterfactual builder labels best edit
    mu_m, ls_m = bayesian_merge_gaussians(
        torch.zeros(16), torch.full((16,), -1.0),
        torch.ones(16), torch.full((16,), -1.0),
    )
    assert torch.allclose(mu_m, torch.full((16,), 0.5), atol=1e-5)
    assert float(ls_m.mean()) < -1.0 - 0.3  # variance halved -> log_sigma drops by 0.5*ln(2) ≈ 0.3466

    lib_kb_path = tmp_path / 'librarian.sqlite'
    with ScopedExperienceKB(
        lib_kb_path, admission=HeldAdmission(known=frozenset({'t1', 't2', 't3'}), excluded=frozenset()),
        key_dim=8, value_dim=16,
    ) as lkb:
        lib = NatlangLibrarian(
            lkb,
            encode_query_fn=lambda _txt: q_dir,
            encode_experience_fn=lambda _txt: (torch.ones(16), torch.full((16,), -1.0), q_dir),
            merge_sim_threshold=0.7,
            skip_sim_threshold=0.999,
        )
        d1 = lib.propose_edit('always close sqlite connections in finally', scopes=('natlang:global',))
        assert d1.action == 'ADD_NEW'
        r1 = lib.apply_edit(d1, task_id='t1', scope='natlang:global', lift=0.2)
        assert r1['action'] == 'ADD_NEW'

        # Second similar lesson triggers MERGE and strictly shrinks posterior sigma
        d2 = lib.propose_edit('use context manager for sqlite cleanup', scopes=('natlang:global',), decide_fn=lambda _p, _c: ('MERGE:0', 0.9))
        assert d2.action == 'MERGE' and d2.target_record_id == r1['record_id']
        r2 = lib.apply_edit(d2, task_id='t2', scope='natlang:global', lift=0.3)
        assert r2['action'] == 'MERGE'
        assert r2['mean_sigma'] < math.exp(-1.0)
        assert len(lkb.get_experience_views('natlang:global', r1['record_id'])) == 2

        # Counterfactual SFT example labels MERGE:0 when it produces the highest held-out sibling score
        nbs, _ = lkb.retrieve(q_dir, scopes=('natlang:global',), top_k=3, threshold=0.0)
        cf = build_counterfactual_librarian_example(
            'another sqlite cleanup tip', nbs,
            eval_candidate_fn=lambda act, nb: 0.9 if (act == 'MERGE' and nb is not None) else 0.2,
        )
        assert cf['label'] == 'MERGE:0' and cf['lift'] == pytest.approx(0.7)
        act_p, nb_p = parse_librarian_choice(cf['label'], nbs)
        assert act_p == 'MERGE' and nb_p is not None


def test_empirical_log_sigma_distillation_replace_signal_and_clustered_sleep_inbox(tmp_path):
    torch.manual_seed(31)
    from natlang_neuralese.compiler.librarian import (
        NatlangLibrarian,
        build_replace_counterfactual_example,
        format_librarian_decision_prompt,
    )
    from natlang_neuralese.compiler.native_query import (
        NativeExperienceProjector,
        distill_native_experience_projector,
        empirical_log_sigma_from_support,
    )
    from natlang_neuralese.compiler.sleep_inbox import (
        DualLearningChunk,
        SleepInbox,
        cluster_chunks_by_key,
        cluster_key_alignment_loss,
        format_reflection_prompt,
        make_chunk_id,
        parse_dual_learning_chunk,
    )

    # 1. Empirical support + residual log_sigma calibration trains log_sigma_head (capped + IDF hub penalty!)
    ls_mod = empirical_log_sigma_from_support(torch.tensor([16.0]), value_dim=16, prior_sigma=0.25, support_scale=2.0)
    ls_lo = empirical_log_sigma_from_support(torch.tensor([0.0]), value_dim=16, prior_sigma=0.25, support_scale=2.0)
    ls_hub = empirical_log_sigma_from_support(torch.tensor([39208.0]), value_dim=16, prior_sigma=0.25, support_scale=2.0)
    assert float(ls_mod.mean()) < float(ls_lo.mean())
    assert float(ls_hub.mean()) > float(ls_lo.mean())

    proj = NativeExperienceProjector((16, 16), value_dim=16, key_dim=8, hidden_dim=32, variational=True)
    opt = torch.optim.AdamW(proj.parameters(), lr=3e-2)
    taps = [torch.randn(4, 3, 16), torch.randn(4, 3, 16)]
    t_mu = torch.randn(4, 16)
    t_key = torch.nn.functional.normalize(torch.randn(4, 8), dim=-1)
    supports = torch.tensor([16.0, 8.0, 1.0, 0.0])
    s0 = distill_native_experience_projector(proj, opt, taps, t_mu, t_key, teacher_support=supports)
    for _ in range(25):
        s_end = distill_native_experience_projector(proj, opt, taps, t_mu, t_key, teacher_support=supports)
    assert s0['log_sigma_loss'] > 0.0
    assert s_end['log_sigma_loss'] < s0['log_sigma_loss'] * 0.5
    _, pred_ls, _ = proj(taps)
    # Moderately reinforced item (support=16) learns strictly tighter sigma than zero-support item (index 3)
    assert float(pred_ls[0].detach().mean()) < float(pred_ls[3].detach().mean())

    # 2. Live empirical negative lift propagates into Librarian prompt & heuristic REPLACE + counterfactual REPLACE
    q_a = torch.nn.functional.normalize(torch.tensor([1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]), dim=-1)
    q_b = torch.nn.functional.normalize(torch.tensor([0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]), dim=-1)
    kb_path = tmp_path / 'replace-kb.sqlite'
    known = frozenset({'t_bad', 't_fix', 't_c1', 't_c2', 't_c3', 't_other'})
    with ScopedExperienceKB(kb_path, admission=HeldAdmission(known=known, excluded=frozenset()), key_dim=8, value_dim=16) as kb:
        kb.add(ExperienceEntry(
            record_id='bad_habit', scope='natlang:global', key=q_a, value=-torch.ones(16),
            text='always ignore return codes from subprocess', task_ids=('t_bad',), log_sigma=torch.full((16,), -1.0),
        ))
        # Record 4 harmful retrievals (reward 0.0 vs baseline 0.6 -> negative ema_lift)
        for _ in range(4):
            kb.record_outcomes([('natlang:global', 'bad_habit')], reward=0.0, baseline_reward=0.6)
        nbs, _ = kb.retrieve(q_a, scopes=('natlang:global',), top_k=3, threshold=0.0)
        assert len(nbs) == 1 and nbs[0].injections == 4 and nbs[0].ema_lift is not None and nbs[0].ema_lift < -0.2
        prompt, _ = format_librarian_decision_prompt('check subprocess.returncode and raise on failure', nbs)
        assert 'observed_lift=' in prompt and 'HARMFUL' in prompt

        lib = NatlangLibrarian(
            kb,
            encode_query_fn=lambda _txt: q_a,
            encode_experience_fn=lambda _txt: (torch.ones(16), torch.full((16,), -1.5), q_a),
            merge_sim_threshold=0.7,
            skip_sim_threshold=0.95,
        )
        # Heuristic sees HARMFUL neighbor -> chooses REPLACE:0 instead of SKIP/MERGE!
        dec = lib.propose_edit('check subprocess.returncode and raise on failure', scopes=('natlang:global',))
        assert dec.action == 'REPLACE' and dec.target_record_id == 'bad_habit'

        # Counterfactual REPLACE builder respects both sibling and guardrail scores
        cf_rep = build_replace_counterfactual_example(
            'check subprocess.returncode and raise on failure',
            nbs[0],
            [],
            eval_candidate_fn=lambda act, nb: 0.95 if (act == 'REPLACE' and nb is not None) else 0.4,
            eval_guardrail_fn=lambda act, nb: 0.8 if act != 'ADD_NEW' else 0.7,
        )
        assert cf_rep['label'] == 'REPLACE:0' and cf_rep['stale_position'] == 0

        # 3. Dual Learning Chunk reflection prompt/parser + InfoNCE key alignment + Clustered Sleep Inbox
        ref_prompt = format_reflection_prompt('Student failed test_foo', teacher_fix='Guard empty list before index 0')
        assert 'CLUSTER_CUE:' in ref_prompt and 'Verified teacher fix' in ref_prompt
        cue, payload = parse_dual_learning_chunk(
            'CLUSTER_CUE: python list indexing empty guard\nLEARNING_PAYLOAD: Always check len(xs) > 0 before xs[0].'
        )
        assert cue == 'python list indexing empty guard'
        assert 'len(xs) > 0' in payload

        k_pred = torch.randn(4, 8, requires_grad=True)
        k_pos = torch.nn.functional.normalize(torch.randn(4, 8), dim=-1)
        loss_align = cluster_key_alignment_loss(k_pred, k_pos)
        loss_align.backward()
        assert k_pred.grad is not None and float(k_pred.grad.abs().sum()) > 0.0

        inbox_path = tmp_path / 'sleep-inbox.sqlite'
        with SleepInbox(inbox_path, key_dim=8, value_dim=16) as inbox:
            # 2 chunks near q_a (same cluster) + 1 chunk near q_b (distinct cluster)
            c1 = DualLearningChunk(
                chunk_id=make_chunk_id('natlang:global', 't_c1', 'subprocess error check', 'check returncode'),
                task_id='t_c1', scope='natlang:global', cluster_cue='subprocess error check',
                learning_payload='always check subprocess returncode', cluster_key=q_a, reward=1.0, kind='repair',
            )
            c2 = DualLearningChunk(
                chunk_id=make_chunk_id('natlang:global', 't_c2', 'subprocess nonzero exit', 'raise CalledProcessError'),
                task_id='t_c2', scope='natlang:global', cluster_cue='subprocess nonzero exit',
                learning_payload='pass check=True to subprocess.run',
                cluster_key=torch.nn.functional.normalize(q_a + 0.05 * q_b, dim=-1), reward=1.0, kind='repair',
            )
            c3 = DualLearningChunk(
                chunk_id=make_chunk_id('natlang:global', 't_c3', 'json schema validation', 'validate required keys'),
                task_id='t_c3', scope='natlang:global', cluster_cue='json schema validation',
                learning_payload='validate required keys before parsing payload', cluster_key=q_b, reward=1.0, kind='success',
            )
            for ch in (c1, c2, c3):
                inbox.enqueue(ch)
            clusters = cluster_chunks_by_key(inbox.pending_chunks(), min_sim=0.7, max_cluster_size=8)
            assert [len(cl) for cl in clusters] == [2, 1]

            consolidated = inbox.consolidate_pending(lib, scopes=('natlang:global',), min_sim=0.7)
            assert len(consolidated) == 2
            assert inbox.pending_chunks() == []
            # Cluster 1 replaced bad_habit and added both cluster views into experience_views
            assert consolidated[0]['cluster_size'] == 2 and consolidated[0]['action'] == 'REPLACE'
            assert len(kb.get_experience_views('natlang:global', 'bad_habit')) >= 2

    # 4. Phase-2 000000002-matched agentic row converter produces valid unique run_t2 rows
    import importlib.util
    script_path = Path(__file__).resolve().parents[2] / 'scripts' / 'neuralese_data' / 'prepare_seed_kb_reader_rows.py'
    spec = importlib.util.spec_from_file_location('prepare_seed_kb_reader_rows', script_path)
    assert spec and spec.loader
    prep_mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(prep_mod)
    rows = prep_mod.convert_agentic_record({
        'source_id': 'src_abc',
        'scope': 'agentic',
        'group_id': 'coding/python-tools',
        'roles': ['system', 'user', 'assistant', 'tool', 'assistant'],
        'blocks': ['You are a coding assistant.', 'Fix foo()', 'call read_file', 'def foo(): pass', 'fixed foo()'],
        'train_blocks': [False, False, True, False, True],
    })
    assert len(rows) == 2
    assert rows[0]['source_kind'] == 'seed_kb_agentic'
    assert rows[0]['task_id'] == 'hkb000000002:src_abc'
    assert (rows[0]['site'], rows[0]['key']) != (rows[1]['site'], rows[1]['key'])


def test_review_fixes_provenance_convergence_scope_isolation_and_seed_kb_ablation(tmp_path):
    """Regression tests for:
      - Librarian MERGE/REPLACE provenance propagation + fail-closed admission check BEFORE payload mutation.
      - Wake-Sleep reproduction_loss NOT marking drifted entries converged after 1 step when error > converge_tol.
      - SleepInbox scope-isolated clustering (identical keys in different scopes never merge across scopes).
      - SeedKnowledgeBase return_ids + run_t2._merge_seed_kb_slots chosen_out for seed-backed shuffled_kb controls."""
    torch.manual_seed(43)
    from hindsight_kb.kb.base import Record
    from hindsight_kb.kb.sqlite import SQLiteKB
    from natlang_neuralese.compiler.hkb_bridge import SeedKnowledgeBase, record_key
    from natlang_neuralese.compiler.hkb_em import reproduction_loss
    from natlang_neuralese.compiler.librarian import LibrarianDecision, NatlangLibrarian
    from natlang_neuralese.compiler.run_t2 import _merge_seed_kb_slots
    from natlang_neuralese.compiler.sleep_inbox import (
        DualLearningChunk,
        SleepInbox,
        cluster_chunks_by_key,
        make_chunk_id,
    )

    q_a = torch.nn.functional.normalize(torch.tensor([1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]), dim=-1)
    q_b = torch.nn.functional.normalize(torch.tensor([0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]), dim=-1)

    # 1. Librarian MERGE/REPLACE: reject bad/held task BEFORE mutating payload, and add valid task to TASKS provenance
    kb_path = tmp_path / 'prov.sqlite'
    adm = HeldAdmission(known=frozenset({'t1', 't2', 't_a', 't_b'}), excluded=frozenset({'t_held'}))
    with ScopedExperienceKB(kb_path, admission=adm, key_dim=8, value_dim=16) as kb:
        orig_val = torch.ones(16)
        kb.add(ExperienceEntry(
            record_id='rec1', scope='natlang:global', key=q_a, value=orig_val,
            text='initial lesson', task_ids=('t1',), log_sigma=torch.full((16,), -1.0),
        ))
        lib = NatlangLibrarian(
            kb,
            encode_query_fn=lambda _t: q_a,
            encode_experience_fn=lambda _t: (-torch.ones(16), torch.full((16,), -1.0), q_a),
        )
        merge_dec = LibrarianDecision(
            action='MERGE', lesson_text='held task lesson', target_record_id='rec1', target_scope='natlang:global',
        )
        with pytest.raises(ValueError, match='refusing librarian edit'):
            lib.apply_edit(merge_dec, task_id='t_held', scope='natlang:global')
        # Record payload MUST be 100% untouched after rejected admission!
        rec_after_reject = kb.kb.fetch_records([record_key('natlang:global', 'rec1')], scope='natlang:global')[0]
        assert torch.allclose(rec_after_reject.value, orig_val)

        # Valid MERGE adds 't2' to record's TASKS so exclude_tasks=('t2',) excludes rec1!
        lib.apply_edit(merge_dec, task_id='t2', scope='natlang:global')
        hits_all, _ = kb.retrieve(q_a, scopes=('natlang:global',), top_k=5, threshold=0.0)
        hits_excl_t2, _ = kb.retrieve(q_a, scopes=('natlang:global',), exclude_tasks=('t2',), top_k=5, threshold=0.0)
        assert len(hits_all) == 1 and 't2' in hits_all[0].task_ids
        assert len(hits_excl_t2) == 0

        # 2. Wake-Sleep reproduction_loss defaults to converge_tol=0.05 (does NOT mark unconverged entries reproduced)
        engine = _dummy_engine(embed_dim=24)
        writer = LiveExperienceWriter(24, value_dim=16, key_dim=8, hidden_dim=16, num_heads=2, variational=True)
        kb.update_entry_payload('natlang:global', 'rec1', new_value=torch.full((16,), 5.0), mark_drifted=True)
        r_loss, repro_pairs, _ = reproduction_loss(writer, engine, kb, replay_ratio=0.0, superposition_weight=0.0)
        assert r_loss is not None and float(r_loss.item()) > 0.05
        assert repro_pairs == []  # must NOT prematurely mark converged after 1 step!

        # 3. SleepInbox isolates scopes even when two chunks have identical 128-d keys (cos=1.0)
        inbox_path = tmp_path / 'scoped-inbox.sqlite'
        with SleepInbox(inbox_path, key_dim=8, value_dim=16) as inbox:
            ch_alpha = DualLearningChunk(
                chunk_id=make_chunk_id('repo:alpha', 't_a', 'same cue', 'lesson alpha'),
                task_id='t_a', scope='repo:alpha', cluster_cue='same cue',
                learning_payload='lesson alpha', cluster_key=q_a, reward=1.0, kind='repair',
            )
            ch_beta = DualLearningChunk(
                chunk_id=make_chunk_id('repo:beta', 't_b', 'same cue', 'lesson beta'),
                task_id='t_b', scope='repo:beta', cluster_cue='same cue',
                learning_payload='lesson beta', cluster_key=q_a, reward=1.0, kind='repair',
            )
            inbox.enqueue(ch_alpha)
            inbox.enqueue(ch_beta)
            clusters = cluster_chunks_by_key(inbox.pending_chunks(), min_sim=0.5, max_cluster_size=8)
            assert len(clusters) == 2
            assert {cl[0].scope for cl in clusters} == {'repo:alpha', 'repo:beta'}
            res = inbox.consolidate_pending(lib, min_sim=0.5)
            assert {r['scope'] for r in res} == {'repo:alpha', 'repo:beta'}

    # 4. SeedKnowledgeBase return_ids + _merge_seed_kb_slots populates chosen_out for seed-backed shuffled_kb control
    seed_path = tmp_path / 'seed-ids.sqlite'
    raw_seed = SQLiteKB(seed_path, 8, 16, index='exact')
    raw_seed.upsert([
        Record(10, q_a, torch.ones(16), scope='agentic', metadata={}),
        Record(20, q_b, -torch.ones(16), scope='agentic', metadata={}),
    ])
    raw_seed.close()

    class _StubWriter:
        def encode_query_texts(self, _engine, texts):
            return torch.stack([q_a if 'alpha' in t else q_b for t in texts], dim=0)

    with SeedKnowledgeBase(seed_path, scopes=('agentic',), key_dim=8, value_dim=16, index='exact') as skb:
        c1, c2 = [], []
        m1 = _merge_seed_kb_slots(skb, _StubWriter(), None, {'header': 'alpha', 'task_id': 't1'}, {}, max_slots=1, chosen_out=c1)
        m2 = _merge_seed_kb_slots(skb, _StubWriter(), None, {'header': 'beta', 'task_id': 't2'}, {}, max_slots=1, chosen_out=c2)
        assert c1 == ['seed:10'] and c2 == ['seed:20']
        assert m1['z_kb'].shape == (1, 1, 16) and m2['z_kb'].shape == (1, 1, 16)


def test_variational_em_multi_support_rows_backward(tmp_path):
    """Regression test: variational EM E-step with >= 2 support rows must reparameterize fresh per support row
    so multiple site_loss(..., backward=True) calls never raise 'backward through the graph a second time'."""
    import random as _rnd
    torch.manual_seed(51)
    from natlang_neuralese.compiler.compiled_site import CompiledSiteConfig, CompiledSiteHead
    from natlang_neuralese.compiler.run_t2 import _em_entry_drift_and_repro

    # Minimal stub engine/sites/head where site_loss calls backward() through z_kb & log_sigma_kb
    engine = _dummy_engine(embed_dim=24)
    writer = LiveExperienceWriter(24, value_dim=16, key_dim=8, hidden_dim=16, num_heads=2, variational=True)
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
        {'key': f'k{i}', 'site': 'site000000000001', 'task_id': f't{i}', 'source_groups': [f'g{i}'],
         'header': f'header {i}', 'target': {'content': f'reply {i}'}}
        for i in range(5)
    ]

    # Patch site_loss inside compiled_site to execute real autograd backward() on z_kb & log_sigma_kb without retaining graph
    import natlang_neuralese.compiler.compiled_site as cs_mod
    orig_site_loss = cs_mod.site_loss
    backward_calls = 0

    def _fake_site_loss(_eng, _head, _site, *, z_kb=None, log_sigma_kb=None, backward=False, scale=1.0, **_kw):
        nonlocal backward_calls
        target = torch.ones_like(z_kb)
        loss = (z_kb - target).pow(2).mean()
        if log_sigma_kb is not None:
            loss = loss + 0.01 * log_sigma_kb.pow(2).mean()
        if backward:
            backward_calls += 1
            (float(scale) * loss).backward()
        return float(loss.detach().item())

    cs_mod.site_loss = _fake_site_loss
    try:
        kb_path = tmp_path / 'em-multi-sup.sqlite'
        adm = HeldAdmission(known=frozenset({r['task_id'] for r in rows}), excluded=frozenset())
        with ScopedExperienceKB(kb_path, admission=adm, key_dim=8, value_dim=16) as em_kb:
            report, _pairs = _em_entry_drift_and_repro(
                engine, head, writer, em_kb, _StubSites(), [rows],
                adapter_id='ad0', basis_module=None, rng=_rnd.Random(0),
                entry_steps=3, entry_lr=0.1, prox_lambda=0.01,
                support_batch=3, query_batch=1, repro_weight=0.1,
                variational=True, adapter=False,
            )
            assert report['e_support_tasks'] == 3
            assert backward_calls == 3 * 3  # 3 entry_steps x 3 support rows, zero double-backward error!
            assert report['e_accepted'] is True
    finally:
        cs_mod.site_loss = orig_site_loss


def test_variational_rms_scale_kb_only_null_freeze_replace_text_and_sleep_atomic_admission(tmp_path):
    """Regression tests for:
      - Unit-RMS normalization of high-norm 000000002 vectors (norm ~47 -> RMS=1.0) & per-dim free_bits VIB KL.
      - CompiledSiteHead.kb_only_parameters() freezing null_slot so --kb-only cannot shortcut through null_slot.
      - Librarian REPLACE updating record text + SleepInbox rejecting held tasks BEFORE any KB mutation."""
    torch.manual_seed(61)
    from hindsight_kb.kb.base import Record
    from hindsight_kb.kb.sqlite import SQLiteKB
    from natlang_neuralese.compiler.compiled_site import CompiledSiteConfig, CompiledSiteHead
    from natlang_neuralese.compiler.hkb_bridge import SeedKnowledgeBase
    from natlang_neuralese.compiler.librarian import LibrarianDecision, NatlangLibrarian
    from natlang_neuralese.compiler.sleep_inbox import DualLearningChunk, SleepInbox, make_chunk_id
    from natlang_neuralese.compiler.variational_kb import kl_divergence, rms_normalize_slots

    # 1. Unit-RMS normalization brings norm-47 000000002 vectors cleanly onto N(0, I) scale
    big = torch.randn(1, 256) * 3.0  # L2 norm ~48 (matches 000000002 knowledge.sqlite)
    normed = rms_normalize_slots(big)
    assert float(normed.pow(2).mean().sqrt()) == pytest.approx(1.0, abs=1e-4)
    ls = torch.full_like(normed, -1.4)
    kl_per_dim = kl_divergence(normed, ls, prior_sigma=1.0, free_bits=0.5, dim_reduction='mean')
    assert 0.5 <= float(kl_per_dim) < 3.0

    # SeedKnowledgeBase applies unit-RMS normalization by default
    seed_path = tmp_path / 'seed-norm47.sqlite'
    raw = SQLiteKB(seed_path, 8, 256, index='exact')
    q_dir = torch.nn.functional.normalize(torch.tensor([1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]), dim=-1)
    raw.upsert([Record(1, q_dir, torch.ones(256) * 3.0, scope='agentic', metadata={})])
    raw.close()
    with SeedKnowledgeBase(seed_path, scopes=('agentic',), key_dim=8, value_dim=256, index='exact') as skb:
        sz, _, _, sv, _ = skb.retrieve_variational_slots(q_dir, max_slots=1)
        assert int(sv.sum()) == 1
        assert float(sz[0, 0].pow(2).mean().sqrt()) == pytest.approx(1.0, abs=1e-4)

    # 2. kb_only_parameters freezes null_slot
    cfg = CompiledSiteConfig(
        layout=(('layers.0.gated_inputs', (4,)), ('layers.0.v', (4,))),
        targets=('w',), rank=2, num_slots=2, value_dim=16, key_dim=8, num_heads=2,
        variational_kb=True, precision_gate=True,
    )
    head = CompiledSiteHead(cfg)
    kb_param_ids = {id(p) for p in head.kb_only_parameters()}
    assert id(head.null_slot) not in kb_param_ids

    # 3. REPLACE updates stored text & first variational write preserves prior_log_sigma != drifted ls
    kb_path = tmp_path / 'rep-text.sqlite'
    adm = HeldAdmission(known=frozenset({'t1', 't2'}), excluded=frozenset({'t_held'}))
    with ScopedExperienceKB(kb_path, admission=adm, key_dim=8, value_dim=16) as kb:
        kb.add(ExperienceEntry(
            record_id='r1', scope='natlang:global', key=q_dir, value=torch.ones(16),
            text='old stale wrong rule', task_ids=('t1',),
        ))
        lib = NatlangLibrarian(
            kb,
            encode_query_fn=lambda _t: q_dir,
            encode_experience_fn=lambda _t: (torch.full((16,), -1.0), torch.full((16,), -2.5), q_dir),
        )
        rep_dec = LibrarianDecision(
            action='REPLACE', lesson_text='new verified fixed rule', target_record_id='r1', target_scope='natlang:global',
        )
        lib.apply_edit(rep_dec, task_id='t2', scope='natlang:global')
        hits, _ = kb.retrieve(q_dir, scopes=('natlang:global',), top_k=2, threshold=0.0)
        assert hits[0].text == 'new verified fixed rule'
        vi = kb.get_entry_variational('natlang:global', 'r1')
        assert vi is not None and not torch.allclose(vi['log_sigma'], vi['prior_log_sigma'])

        # 4. SleepInbox rejects a cluster containing a held task BEFORE mutating the KB
        inbox_path = tmp_path / 'atomic-inbox.sqlite'
        with SleepInbox(inbox_path, key_dim=8, value_dim=16) as inbox:
            inbox.enqueue(DualLearningChunk(
                chunk_id=make_chunk_id('natlang:global', 't1', 'cue', 'ok lesson'),
                task_id='t1', scope='natlang:global', cluster_cue='cue',
                learning_payload='ok lesson', cluster_key=q_dir, reward=1.0,
            ))
            inbox.enqueue(DualLearningChunk(
                chunk_id=make_chunk_id('natlang:global', 't_held', 'cue', 'held lesson'),
                task_id='t_held', scope='natlang:global', cluster_cue='cue',
                learning_payload='held lesson', cluster_key=q_dir, reward=1.0,
            ))
            with pytest.raises(ValueError, match='refusing sleep consolidate'):
                inbox.consolidate_pending(lib, min_sim=0.5)
            # Stored text MUST still be 'new verified fixed rule' (not overwritten!)
            hits_after, _ = kb.retrieve(q_dir, scopes=('natlang:global',), top_k=2, threshold=0.0)
            assert hits_after[0].text == 'new verified fixed rule'





