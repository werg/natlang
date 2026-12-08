"""Fast CPU unit tests for RL think-token weighting (--rl-think-weight) and priority task pool sampling
(--priority-pool / --priority-pool-share) across grpo.py, expert_iteration.py, remote_collect.py,
tinker_natlang.py, and tinker_rl_loop.py."""
from __future__ import annotations

import collections
import json
import sys
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
import torch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts/neuralese_data'))
import expert_iteration as ei  # noqa: E402
import grpo  # noqa: E402
import remote_collect  # noqa: E402
import tinker_natlang as tn  # noqa: E402
import tinker_rl_loop as trl  # noqa: E402


# --------------------------------------------------------------------------- Helpers


THINK_CLOSE = 999


def _make_chain(
    episode: int,
    segments: list[list[int]],
    *,
    role: str = 'student',
    advantage: float = 1.0,
    weights: list[list[float]] | None = None,
) -> dict:
    segs = []
    for idx, sample in enumerate(segments):
        row: dict = {
            'sample': np.asarray(sample, dtype=np.int32),
            'logp': np.full(len(sample), -0.5, dtype=np.float32),
        }
        if weights is not None:
            row['weights'] = np.asarray(weights[idx], dtype=np.float32)
        segs.append((0, len(sample), row))
    return {'episode': episode, 'role': role, 'advantage': advantage, 'segs': segs}


def _write_jsonl(path: Path, rows: list[dict]) -> Path:
    path.write_text(''.join(json.dumps(r) + '\n' for r in rows), encoding='utf-8')
    return path


def _task_row(
    tid: str,
    family: str = 'fam_a',
    *,
    split: str = 'train',
    split_group: str | None = None,
    source_groups: list[str] | None = None,
    qualification: str = 'qualified',
) -> dict:
    curriculum: dict = {'rl': {'qualification': qualification}}
    if split_group is not None:
        curriculum['split_group'] = split_group
    row: dict = {
        'id': tid,
        'family': family,
        'split': split,
        'curriculum': curriculum,
    }
    if source_groups is not None:
        row['source_groups'] = source_groups
    return row


def _held_manifest(tmp_path: Path, held_ids: list[str], split_groups: list[str] | None = None) -> Path:
    path = tmp_path / 'held-manifest.json'
    payload = {
        'tasks': [{'id': tid} for tid in held_ids],
        'excluded_split_groups': list(split_groups or ()),
    }
    path.write_text(json.dumps(payload), encoding='utf-8')
    return path


def _pool_args(
    tmp_path: Path,
    pools: list[Path],
    held_manifest: Path,
    *,
    priority_pool: list[Path] | None = None,
    priority_pool_share: float | None = None,
    seed: int = 20261205,
    explore: float = 0.4,
    explore_order: str = 'row',
    pass_rates: str = '',
    pass_band: tuple[float, float] = (0.1, 0.9),
    pass_min_scored: int = 2,
) -> SimpleNamespace:
    return SimpleNamespace(
        pool=[str(p) for p in pools],
        priority_pool=[str(p) for p in (priority_pool or ())],
        priority_pool_share=priority_pool_share,
        held_manifest=str(held_manifest),
        exclude_manifest=[],
        task_ids=None,
        exclude_family_regex='',
        exclude_ids=[],
        no_default_errata=True,
        include_unqualified=False,
        seed=seed,
        explore=explore,
        explore_order=explore_order,
        explore_wrapper_share=1.0,
        explore_held_weight=1.0,
        explore_shape_cap=0.0,
        pass_rates=pass_rates,
        pass_band=pass_band,
        pass_min_scored=pass_min_scored,
        max_model_requests=32,
        case_seconds=600,
        actor='http://127.0.0.1:9',
        extra_actor=[],
        slots=4,
        actor_store=str(tmp_path / 'actor'),
        memetic_tasks=None,
        memetic_share=0.0,
        teacher_attempts=0,
    )


# --------------------------------------------------------------------------- Improvement 1: --rl-think-weight (GRPO)


def test_rl_think_weight_cli_defaults_and_validation():
    parsed = grpo.build_parser().parse_args([
        'train', '--work', '/tmp/w', '--checkpoint', '/tmp/c',
    ])
    assert parsed.rl_think_weight == pytest.approx(0.20)
    assert grpo.check_rl_think_weight(0.20) == pytest.approx(0.20)
    assert grpo.check_rl_think_weight(1.0) == pytest.approx(1.0)
    assert grpo.check_rl_think_weight(0.0) == pytest.approx(0.0)
    for bad in (-0.01, 1.01, float('nan'), float('inf')):
        with pytest.raises(ValueError):
            grpo.check_rl_think_weight(bad)

    t_parsed = tn.build_parser().parse_args([
        'grpo', '--rollouts', '/tmp/r.jsonl', '--work', '/tmp/w',
    ])
    assert t_parsed.rl_think_weight == pytest.approx(0.20)

    trl_parsed = trl.parse_args(['--work', '/tmp/w'])
    assert trl_parsed.rl_think_weight == pytest.approx(0.20)
    trl_opt_out = trl.parse_args(['--work', '/tmp/w', '--rl-think-weight', '1.0'])
    assert trl_opt_out.rl_think_weight == pytest.approx(1.0)
    with pytest.raises(SystemExit):
        trl.parse_args(['--work', '/tmp/w', '--rl-think-weight', '1.5'])


def test_rl_think_weight_exact_math_invariance_and_post_think_boost():
    # Two-chain student episode: 1000 think tokens + 85 post-think tokens (exact grpo-v14 ratio).
    # Chain 0: 599 think + </think> (600 think) + 25 post_think = 625 tokens
    # Chain 1: 399 think + </think> (400 think) + 60 post_think = 460 tokens
    seg0 = [10] * 599 + [THINK_CLOSE] + [20] * 25
    seg1 = [11] * 399 + [THINK_CLOSE] + [21] * 60
    c0 = _make_chain(0, [seg0], role='student', advantage=1.25)
    c1 = _make_chain(0, [seg1], role='student', advantage=1.25)
    chains = [c0, c1]

    n_think, n_post = 1000, 85
    n_tok = n_think + n_post
    expected_renorm = n_tok / (0.20 * n_think + 1.0 * n_post)  # 1085 / 285 ≈ 3.8070175

    renorms_02 = grpo.episode_think_renorms(chains, THINK_CLOSE, 0.20)
    renorms_10 = grpo.episode_think_renorms(chains, THINK_CLOSE, 1.0)
    assert renorms_02[0] == pytest.approx(expected_renorm, rel=1e-6)
    assert renorms_10 == {}

    token_scale = 1.0 / n_tok
    sums_02: collections.Counter = collections.Counter()
    sums_10: collections.Counter = collections.Counter()

    total_pg_weight_02 = 0.0
    total_pg_weight_10 = 0.0
    grads_02 = []
    grads_10 = []

    for chain in chains:
        n = sum(length for _, length, _ in chain['segs'])
        lp_02 = torch.full((n,), -0.6, dtype=torch.float32, requires_grad=True)
        lp_10 = torch.full((n,), -0.6, dtype=torch.float32, requires_grad=True)
        w = torch.ones(n, dtype=torch.float32)

        loss_02, pg_w_02, thinking_02, _ = grpo.chain_pg_kl_terms(
            chain, lp_02, lp_02, w, chain['advantage'], token_scale,
            think_close=THINK_CLOSE, rl_think_weight=0.20, think_renorms=renorms_02,
            sums=sums_02,
        )
        loss_10, pg_w_10, thinking_10, _ = grpo.chain_pg_kl_terms(
            chain, lp_10, lp_10, w, chain['advantage'], token_scale,
            think_close=THINK_CLOSE, rl_think_weight=1.0, think_renorms=renorms_10,
            sums=sums_10,
        )
        loss_02.backward()
        loss_10.backward()
        grads_02.append((lp_02.grad.detach(), thinking_02))
        grads_10.append((lp_10.grad.detach(), thinking_10))
        total_pg_weight_02 += float(pg_w_02.sum().item())
        total_pg_weight_10 += float(pg_w_10.sum().item())

        # Exact per-token multiplier values
        assert torch.allclose(pg_w_02[thinking_02], torch.full((int(thinking_02.sum()),), 0.20 * expected_renorm))
        assert torch.allclose(pg_w_02[~thinking_02], torch.full((int((~thinking_02).sum()),), expected_renorm))
        assert torch.allclose(pg_w_10, torch.ones(n))

    # CRITICAL: Episode total PG weight and total gradient mass are strictly invariant!
    assert total_pg_weight_02 == pytest.approx(total_pg_weight_10, rel=1e-5)
    assert total_pg_weight_02 == pytest.approx(float(n_tok), rel=1e-5)
    assert (sums_02['mass_think'] + sums_02['mass_post_think']) == pytest.approx(
        sums_10['mass_think'] + sums_10['mass_post_think'], rel=1e-5
    )

    # Post-think gradient share is boosted by exact expected_renorm (~3.81x)
    share_post_10 = sums_10['mass_post_think'] / (sums_10['mass_think'] + sums_10['mass_post_think'])
    share_post_02 = sums_02['mass_post_think'] / (sums_02['mass_think'] + sums_02['mass_post_think'])
    assert share_post_02 / share_post_10 == pytest.approx(expected_renorm, rel=1e-5)

    # Autograd check: sum of token gradients across the whole episode is strictly invariant!
    total_grad_02 = sum(float(g.sum().item()) for g, _ in grads_02)
    total_grad_10 = sum(float(g.sum().item()) for g, _ in grads_10)
    assert total_grad_02 == pytest.approx(total_grad_10, rel=1e-5)
    # And post_think per-token grad is boosted by expected_renorm
    g0_02, t0_02 = grads_02[0]
    g0_10, t0_10 = grads_10[0]
    assert g0_02[~t0_02].mean().item() / g0_10[~t0_10].mean().item() == pytest.approx(expected_renorm, rel=1e-5)
    assert g0_02[t0_02].mean().item() / g0_10[t0_10].mean().item() == pytest.approx(0.20 * expected_renorm, rel=1e-5)


def test_rl_think_weight_keeps_reverse_kl_completely_unweighted():
    seg = [10] * 19 + [THINK_CLOSE] + [20] * 5  # 20 think, 5 post_think
    chain = _make_chain(0, [seg], role='student', advantage=0.0)
    renorms = grpo.episode_think_renorms([chain], THINK_CLOSE, 0.20)
    assert renorms[0] == pytest.approx(25.0 / (0.20 * 20 + 5.0))

    ref = torch.linspace(-1.5, -0.2, 25, dtype=torch.float32)
    lp_02 = torch.linspace(-1.0, -0.5, 25, dtype=torch.float32, requires_grad=True)
    lp_10 = torch.linspace(-1.0, -0.5, 25, dtype=torch.float32, requires_grad=True)
    w = torch.ones(25, dtype=torch.float32)

    loss_02, _, _, _ = grpo.chain_pg_kl_terms(
        chain, lp_02, lp_02, w, 0.0, 1.0 / 25.0,
        think_close=THINK_CLOSE, rl_think_weight=0.20, think_renorms=renorms,
        ref=ref, kl_beta=0.02, kl_estimator='k2',
    )
    loss_10, _, _, _ = grpo.chain_pg_kl_terms(
        chain, lp_10, lp_10, w, 0.0, 1.0 / 25.0,
        think_close=THINK_CLOSE, rl_think_weight=1.0, think_renorms={},
        ref=ref, kl_beta=0.02, kl_estimator='k2',
    )
    loss_02.backward()
    loss_10.backward()
    assert loss_02.item() == pytest.approx(loss_10.item(), rel=1e-6)
    assert torch.allclose(lp_02.grad, lp_10.grad, atol=1e-7)


def test_rl_think_weight_leaves_exempt_roles_unaffected():
    seg = [10] * 19 + [THINK_CLOSE] + [20] * 5
    exempt_chains = [
        _make_chain(i, [seg], role=role, advantage=0.5)
        for i, role in enumerate(('sd_teacher', 'teacher', grpo.RRL_ROLE))
    ]
    renorms = grpo.episode_think_renorms(exempt_chains, THINK_CLOSE, 0.20)
    assert renorms == {}
    for chain in exempt_chains:
        lp = torch.full((25,), -0.5, dtype=torch.float32, requires_grad=True)
        w = torch.ones(25, dtype=torch.float32)
        _, pg_w, _, _ = grpo.chain_pg_kl_terms(
            chain, lp, lp, w, 0.5, 1.0 / 25.0,
            think_close=THINK_CLOSE, rl_think_weight=0.20, think_renorms=renorms,
        )
        assert torch.allclose(pg_w, torch.ones(25))
    # Think-bearing replay chains ARE reweighted, while replay chains with 0 active think or 0 active post-think stay 1.0
    replay_think_bearing = _make_chain(10, [seg], role='replay', advantage=0.05)
    replay_post_only = _make_chain(11, [seg], role='replay', advantage=0.05, weights=[[0.0] * 20 + [1.0] * 5])
    replay_think_only = _make_chain(12, [[10] * 20], role='replay', advantage=0.05)
    r_renorms = grpo.episode_think_renorms([replay_think_bearing, replay_post_only, replay_think_only], THINK_CLOSE, 0.20)
    assert 10 in r_renorms and 11 not in r_renorms and 12 not in r_renorms


def test_rl_think_weight_edge_cases_none_close_all_think_and_zero_tokens():
    # 1. think_close is None -> exact no-op
    seg = [10] * 10 + [THINK_CLOSE] + [20] * 5
    chain = _make_chain(0, [seg], role='student', advantage=1.0)
    assert grpo.episode_think_renorms([chain], None, 0.20) == {}
    lp = torch.full((16,), -0.5, dtype=torch.float32)
    _, pg_w, _, _ = grpo.chain_pg_kl_terms(
        chain, lp, lp, torch.ones(16), 1.0, 1.0 / 16.0,
        think_close=None, rl_think_weight=0.20, think_renorms={},
    )
    assert torch.allclose(pg_w, torch.ones(16))

    # 2. All-think (truncated, no </think>) with rl_think_weight=0.20 -> renorm=5.0, every token gets 1.0!
    all_think_chain = _make_chain(1, [[10] * 20], role='student', advantage=-1.0)
    renorms = grpo.episode_think_renorms([all_think_chain], THINK_CLOSE, 0.20)
    assert renorms[1] == pytest.approx(5.0)
    lp2 = torch.full((20,), -0.5, dtype=torch.float32)
    _, pg_w2, _, _ = grpo.chain_pg_kl_terms(
        all_think_chain, lp2, lp2, torch.ones(20), -1.0, 1.0 / 20.0,
        think_close=THINK_CLOSE, rl_think_weight=0.20, think_renorms=renorms,
    )
    assert torch.allclose(pg_w2, torch.ones(20))

    # 3. All-think with rl_think_weight=0.0 -> renorm=0.0, zero PG weight, finite (no NaN/Inf)
    renorms_zero = grpo.episode_think_renorms([all_think_chain], THINK_CLOSE, 0.0)
    assert renorms_zero[1] == 0.0
    loss_z, pg_wz, _, _ = grpo.chain_pg_kl_terms(
        all_think_chain, lp2, lp2, torch.ones(20), -1.0, 1.0 / 20.0,
        think_close=THINK_CLOSE, rl_think_weight=0.0, think_renorms=renorms_zero,
    )
    assert torch.isfinite(loss_z) and torch.allclose(pg_wz, torch.zeros(20))

    # 4. Zero active tokens (all masked) -> renorm=0.0, finite
    masked_chain = _make_chain(2, [[10] * 5], role='student', weights=[[0.0] * 5])
    renorms_masked = grpo.episode_think_renorms([masked_chain], THINK_CLOSE, 0.20)
    assert renorms_masked[2] == 0.0


# --------------------------------------------------------------------------- Improvement 1: Tinker RL parity


class _FakeInklingTokenizer:
    def encode_special(self, name: str) -> int:
        table = {
            'message_model': 900,
            'content_thinking': 901,
            'end_message': 902,
        }
        if name not in table:
            raise KeyError(name)
        return table[name]


def test_tinker_build_grpo_datums_rl_think_weight_and_invariance():
    # Multi-turn episode with </think> token ID = 999
    rollouts = [
        {
            'task_id': 't1', 'group_id': 'g1', 'episode_id': 'ep_pass',
            'prompt_ids': [1, 2],
            'completion_ids': [10] * 19 + [THINK_CLOSE] + [20] * 5,   # 20 think, 5 post
            'sampling_logprobs': [-0.5] * 25,
            'reward': 1.0, 'timed_out': False,
        },
        {
            'task_id': 't1', 'group_id': 'g1', 'episode_id': 'ep_fail',
            'prompt_ids': [1, 2],
            'completion_ids': [10] * 10,                               # all-think truncated
            'sampling_logprobs': [-0.5] * 10,
            'reward': 0.0, 'timed_out': True,
        },
    ]
    datums_02, stats_02 = tn.build_grpo_datums(
        rollouts, loss_fn='gspo', rl_think_weight=0.20, think_close_id=THINK_CLOSE,
    )
    datums_10, stats_10 = tn.build_grpo_datums(
        rollouts, loss_fn='gspo', rl_think_weight=1.0, think_close_id=THINK_CLOSE,
    )
    assert stats_02['rl_think_weight'] == pytest.approx(0.20)
    assert stats_02['think_tokens'] == 30 and stats_02['post_think_tokens'] == 5

    adv_pass_02 = datums_02[0].loss_fn_inputs['advantages'].to_torch().tolist()[1:]  # skip pad_len=1
    adv_pass_10 = datums_10[0].loss_fn_inputs['advantages'].to_torch().tolist()[1:]
    expected_renorm = 25.0 / (0.20 * 20 + 5.0)
    assert sum(adv_pass_02) == pytest.approx(sum(adv_pass_10), rel=1e-5)
    assert adv_pass_02[:20] == pytest.approx([0.20 * expected_renorm] * 20, rel=1e-5)
    assert adv_pass_02[20:] == pytest.approx([expected_renorm] * 5, rel=1e-5)

    # All-think episode collapses to exact -1.0 per token (no shrinkage!)
    adv_fail_02 = datums_02[1].loss_fn_inputs['advantages'].to_torch().tolist()[1:]
    assert adv_fail_02 == pytest.approx([-1.0] * 10, rel=1e-5)

    # GSPO sequence_ratio_mask remains unweighted 1.0 on all completion tokens
    seq_mask = datums_02[0].loss_fn_inputs['sequence_ratio_mask'].to_torch().tolist()
    assert seq_mask == [0.0] + [1.0] * 25

    # Inkling tokenizer (<|content_thinking|>...<|end_message|>) path
    ink_rollouts = [
        {
            'task_id': 't2', 'group_id': 'g1', 'episode_id': 'e1',
            'prompt_ids': [1, 2],
            'completion_ids': [900, 901, 50, 51, 902, 900, 60, 61, 62, 902],  # 5 think, 5 post
            'sampling_logprobs': [-0.4] * 10,
            'reward': 1.0, 'timed_out': False,
        },
        {
            'task_id': 't2', 'group_id': 'g1', 'episode_id': 'e2',
            'prompt_ids': [1, 2],
            'completion_ids': [900, 901, 50, 902, 900, 60, 902],
            'sampling_logprobs': [-0.4] * 7,
            'reward': 0.0, 'timed_out': False,
        },
    ]
    ink_datums, ink_stats = tn.build_grpo_datums(
        ink_rollouts, rl_think_weight=0.20, tokenizer=_FakeInklingTokenizer(),
    )
    assert ink_stats['think_tokens'] == 9 and ink_stats['post_think_tokens'] == 8
    ink_adv = ink_datums[0].loss_fn_inputs['advantages'].to_torch().tolist()[1:]
    ink_renorm = 10.0 / (0.20 * 5 + 5.0)
    assert sum(ink_adv) == pytest.approx(10.0, rel=1e-5)
    assert ink_adv[:5] == pytest.approx([0.20 * ink_renorm] * 5, rel=1e-5)
    assert ink_adv[5:] == pytest.approx([ink_renorm] * 5, rel=1e-5)


# --------------------------------------------------------------------------- Improvement 2: --priority-pool & --priority-pool-share


def test_priority_pool_cli_defaults_and_validation():
    base = grpo.build_parser().parse_args(['train', '--work', '/tmp/w', '--checkpoint', '/tmp/c'])
    assert base.priority_pool == []
    assert grpo.resolve_priority_pool_share(base) == 0.0

    with_pp = grpo.build_parser().parse_args([
        'train', '--work', '/tmp/w', '--checkpoint', '/tmp/c',
        '--priority-pool', '/tmp/p1.jsonl', '--priority-pool', '/tmp/p2.jsonl',
    ])
    assert with_pp.priority_pool == ['/tmp/p1.jsonl', '/tmp/p2.jsonl']
    assert grpo.resolve_priority_pool_share(with_pp) == pytest.approx(0.25)

    opt_out = grpo.build_parser().parse_args([
        'train', '--work', '/tmp/w', '--checkpoint', '/tmp/c',
        '--priority-pool', '/tmp/p1.jsonl', '--priority-pool-share', '0.0',
    ])
    assert grpo.resolve_priority_pool_share(opt_out) == 0.0

    for bad in (-0.1, 1.1, float('nan'), float('inf')):
        with pytest.raises(ValueError):
            grpo.resolve_priority_pool_share(SimpleNamespace(priority_pool=['/tmp/p.jsonl'], priority_pool_share=bad))


def test_priority_pool_strict_held_exclusion_qualification_and_provenance(tmp_path: Path, monkeypatch):
    # Prevent reading real repo held-v4 manifests so this test is isolated to our synthetic manifest.
    monkeypatch.setattr(grpo, 'held_role_paths', lambda: [])
    import natlang_neuralese.rl.held_eval as held_eval_mod
    monkeypatch.setattr(held_eval_mod, 'training_exclusion_ids',
                        lambda cases, held_manifest=None, *, extra=(), repo=None: held_eval_mod.exclusion_ids(held_manifest, cases))

    held_manifest = _held_manifest(tmp_path, held_ids=['held-direct', 'held-in-main'], split_groups=['held-sg'])
    main_pool = _write_jsonl(tmp_path / 'main.jsonl', [
        _task_row('main-1', 'fam_main'),
        _task_row('held-in-main', 'fam_main', source_groups=['shared-held-src']),
    ])
    prio_pool = _write_jsonl(tmp_path / 'prio.jsonl', [
        _task_row('prio-ok-1', 'fam_small'),
        _task_row('prio-ok-2', 'fam_big'),
        _task_row('held-direct', 'fam_small'),                                      # direct held ID -> MUST exclude
        _task_row('held-split-sib', 'fam_small', split_group='held-sg'),            # split_group sibling -> MUST exclude
        _task_row('held-src-sib', 'fam_small', source_groups=['shared-held-src']),  # cross-pool source_group -> MUST exclude
        _task_row('prio-unqual', 'fam_small', qualification='source-only-live-pending'),  # unqualified -> MUST exclude
        _task_row('prio-val', 'fam_small', split='val'),                            # non-train split -> MUST exclude
    ])

    work = tmp_path / 'work'
    work.mkdir()
    args = _pool_args(tmp_path, [main_pool], held_manifest, priority_pool=[prio_pool])
    tasks, excluded_count = grpo.load_tasks(args, work)
    priority_tasks = grpo.load_priority_tasks(args, tasks)

    task_ids = {r['id'] for r in tasks}
    prio_ids = {r['id'] for r in priority_tasks}
    assert prio_ids == {'prio-ok-1', 'prio-ok-2'}
    assert task_ids == {'main-1', 'prio-ok-1', 'prio-ok-2'}
    assert excluded_count >= 4  # held-direct, held-in-main, held-split-sib, held-src-sib

    pool_json = json.loads((work / 'pool.json').read_text(encoding='utf-8'))
    assert len(pool_json['priority_pools']) == 1
    assert pool_json['priority_pools'][0]['path'] == str(prio_pool)
    assert len(pool_json['priority_pools'][0]['sha256']) == 64
    assert pool_json['priority_pool_share'] == pytest.approx(0.25)
    assert pool_json['priority_eligible'] == 2
    assert pool_json['priority_families'] == 2
    assert len(pool_json['priority_eligible_ids_sha256']) == 64


def test_priority_pool_family_balanced_round_robin_and_sampling_shares(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(grpo, 'held_role_paths', lambda: [])
    import natlang_neuralese.rl.held_eval as held_eval_mod
    monkeypatch.setattr(held_eval_mod, 'training_exclusion_ids',
                        lambda cases, held_manifest=None, *, extra=(), repo=None: held_eval_mod.exclusion_ids(held_manifest, cases))

    held_manifest = _held_manifest(tmp_path, held_ids=[])
    main_pool = _write_jsonl(tmp_path / 'main.jsonl', [
        _task_row(f'main-{i}', 'fam_main') for i in range(40)
    ])
    # Skewed priority pool: 10 rows in fam_large, 2 rows in fam_tiny, 2 rows in fam_mid
    prio_rows = (
        [_task_row(f'large-{i}', 'fam_large') for i in range(10)]
        + [_task_row(f'tiny-{i}', 'fam_tiny') for i in range(2)]
        + [_task_row(f'mid-{i}', 'fam_mid') for i in range(2)]
    )
    prio_pool = _write_jsonl(tmp_path / 'prio.jsonl', prio_rows)

    work = tmp_path / 'work'
    (work / 'groups').mkdir(parents=True)

    # 1. Family-balanced round-robin check
    args_rr = _pool_args(tmp_path, [main_pool], held_manifest, priority_pool=[prio_pool], priority_pool_share=1.0)
    tasks, _ = grpo.load_tasks(args_rr, work)
    priority_tasks = grpo.load_priority_tasks(args_rr, tasks)
    # First 3 draws must cover all 3 distinct families (round-robin!)
    assert {r['family'] for r in priority_tasks[:3]} == {'fam_large', 'fam_tiny', 'fam_mid'}
    assert {r['family'] for r in priority_tasks[3:6]} == {'fam_large', 'fam_tiny', 'fam_mid'}

    # 2. Share = 1.0 -> 100% priority draws, cycling cleanly past len(priority_tasks)
    c1 = grpo.Collector(args_rr, tasks, work, '0' * 64, tmp_path / 'ts-host', priority_tasks=priority_tasks)
    draws_1 = [c1._pick()['id'] for _ in range(len(priority_tasks) * 2)]
    prio_id_set = {r['id'] for r in priority_tasks}
    assert all(tid in prio_id_set for tid in draws_1)
    assert draws_1[:len(priority_tasks)] == [r['id'] for r in priority_tasks]
    assert draws_1[len(priority_tasks):] == [r['id'] for r in priority_tasks]

    # 3. Share = 0.0 opt-out -> 0 priority draws picked via _pick_priority
    args_0 = _pool_args(tmp_path, [main_pool], held_manifest, priority_pool=[prio_pool], priority_pool_share=0.0)
    c0 = grpo.Collector(args_0, tasks, work, '0' * 64, tmp_path / 'ts-host', priority_tasks=priority_tasks)
    for _ in range(50):
        c0._pick()
    assert c0.dynamic['priority_groups_picked'] == 0

    # 4. Share = 0.25 -> ~25% of picks come from priority pool
    args_25 = _pool_args(tmp_path, [main_pool], held_manifest, priority_pool=[prio_pool], priority_pool_share=0.25)
    c25 = grpo.Collector(args_25, tasks, work, '0' * 64, tmp_path / 'ts-host', priority_tasks=priority_tasks)
    n_draws = 1000
    for _ in range(n_draws):
        c25._pick()
    empirical_share = c25.dynamic['priority_groups_picked'] / n_draws
    assert 0.20 <= empirical_share <= 0.30


def test_priority_pool_pass_band_filtering_and_all_out_of_band_cycling(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(grpo, 'held_role_paths', lambda: [])
    import natlang_neuralese.rl.held_eval as held_eval_mod
    monkeypatch.setattr(held_eval_mod, 'training_exclusion_ids',
                        lambda cases, held_manifest=None, *, extra=(), repo=None: held_eval_mod.exclusion_ids(held_manifest, cases))

    held_manifest = _held_manifest(tmp_path, held_ids=[])
    main_pool = _write_jsonl(tmp_path / 'main.jsonl', [_task_row('main-1', 'fam_main')])
    prio_pool = _write_jsonl(tmp_path / 'prio.jsonl', [
        _task_row('p-unmeasured', 'fam_a'),
        _task_row('p-in-band', 'fam_b'),
        _task_row('p-all-fail', 'fam_c'),
        _task_row('p-all-pass', 'fam_d'),
    ])
    rates_path = tmp_path / 'rates.json'
    rates_path.write_text(json.dumps({
        'p-in-band': {'successes': 4, 'scored': 8},
        'p-all-fail': {'successes': 0, 'scored': 8},
        'p-all-pass': {'successes': 8, 'scored': 8},
    }), encoding='utf-8')

    work = tmp_path / 'work'
    (work / 'groups').mkdir(parents=True)
    args = _pool_args(
        tmp_path, [main_pool], held_manifest,
        priority_pool=[prio_pool], priority_pool_share=1.0,
        pass_rates=str(rates_path), pass_band=(0.1, 0.9), pass_min_scored=2,
    )
    tasks, _ = grpo.load_tasks(args, work)
    priority_tasks = grpo.load_priority_tasks(args, tasks)
    c = grpo.Collector(args, tasks, work, '0' * 64, tmp_path / 'ts-host', priority_tasks=priority_tasks)

    # Should only draw unmeasured + in-band priority tasks, skipping 0/8 and 8/8!
    drawn = [c._pick()['id'] for _ in range(10)]
    assert set(drawn) == {'p-unmeasured', 'p-in-band'}

    # Now mark the remaining two as out-of-band in c.own -> must cycle cleanly without stalling!
    c.own['p-unmeasured'] = (0, 8)
    c.own['p-in-band'] = (8, 8)
    c.rates_changed = True
    cycled = [c._pick()['id'] for _ in range(len(priority_tasks))]
    assert set(cycled) == {'p-unmeasured', 'p-in-band', 'p-all-fail', 'p-all-pass'}


def test_expert_iteration_frontier_collector_and_remote_collect_compatibility(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(grpo, 'held_role_paths', lambda: [])
    import natlang_neuralese.rl.held_eval as held_eval_mod
    monkeypatch.setattr(held_eval_mod, 'training_exclusion_ids',
                        lambda cases, held_manifest=None, *, extra=(), repo=None: held_eval_mod.exclusion_ids(held_manifest, cases))

    held_manifest = _held_manifest(tmp_path, held_ids=[])
    main_pool = _write_jsonl(tmp_path / 'main.jsonl', [
        _task_row('ei-1', 'fam_a'),
        _task_row('ei-2', 'fam_b'),
    ])
    prio_pool = _write_jsonl(tmp_path / 'prio.jsonl', [
        _task_row('ei-prio', 'fam_c'),
    ])

    # 1. expert_iteration.pool_args -> grpo.load_tasks works with no priority_pool attr
    ei_args = SimpleNamespace(
        pool=[str(main_pool)], held_manifest=str(held_manifest),
        exclude_family_regex='', seed=42, include_unqualified=False,
    )
    pargs = ei.pool_args(ei_args)
    pargs.no_default_errata = True
    rows, excluded = grpo.load_tasks(pargs, None)
    assert {r['id'] for r in rows} == {'ei-1', 'ei-2'} and excluded == 0

    # 2. FrontierCollector subclass of grpo.Collector remains 100% compatible (with or without priority_pool)
    work = tmp_path / 'ei-work'
    (work / 'groups').mkdir(parents=True)
    g = _pool_args(tmp_path, [main_pool], held_manifest, priority_pool=[prio_pool], priority_pool_share=0.5)
    tasks, _ = grpo.load_tasks(g, work)
    fc_cls = ei.frontier_collector(grpo.Collector)
    fc = fc_cls(g, tasks, work, '0' * 64, tmp_path / 'ts-host')
    fc.setup(['ei-2', 'ei-prio', 'ei-1'], deadline=1e18)
    assert [fc._pick()['id'] for _ in range(3)] == ['ei-2', 'ei-prio', 'ei-1']

    # 3. preflight_registry_inputs checks --priority-pool alongside --pool
    seen_preflight: list[str] = []
    monkeypatch.setattr(grpo.data_registry, 'require_registered', lambda paths: seen_preflight.extend(paths))
    grpo.preflight_registry_inputs(g)
    assert str(prio_pool) in seen_preflight and str(main_pool) in seen_preflight

    # 4. remote_collect.data_closure extracts --priority-pool via options()
    assert remote_collect.options(['--pool', str(main_pool), '--priority-pool', str(prio_pool)], '--priority-pool') == [
        str(prio_pool)
    ]
