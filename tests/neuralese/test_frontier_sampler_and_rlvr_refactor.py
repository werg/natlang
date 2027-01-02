"""Tests for DomainBalancedFrontierSampler and clean RLVR defaults in tinker_rl_loop."""
from __future__ import annotations

import json
from pathlib import Path
import random
import sys

import pytest

REPO = Path(__file__).resolve().parents[2]
for _p in (str(REPO / 'training' / 'neuralese'), str(REPO / 'scripts' / 'neuralese_data'), str(REPO)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from natlang_neuralese.rl.frontier_sampler import (
    DomainBalancedFrontierSampler,
    bernoulli_frontier_weight,
    resolve_domain_and_family,
)
import natlang_neuralese.rl.tinker_rubrics as tr
import tinker_rl_loop as trl


def test_resolve_domain_and_family_collapses_micro_variants() -> None:
    assert resolve_domain_and_family({'id': 'da_bird_shipping_e9ef4bd261', 'domain': 'data-analytics'}) == (
        'data-analytics',
        'da_bird_sql',
    )
    assert resolve_domain_and_family({'id': 'dspy_banking77_train_64ae7fe329', 'domain': 'knowledge-operations'}) == (
        'knowledge-operations',
        'dspy_banking77',
    )
    assert resolve_domain_and_family({'id': 'le_cuad_11681c0c62', 'domain': 'legal-evidence'}) == (
        'legal-evidence',
        'le_cuad',
    )
    assert resolve_domain_and_family(
        {'id': 'game-arena:board-01', 'rubric_kind': 'evolve_game_arena', 'metadata': {'family': 'tactical-board-gauntlet'}}
    ) == ('game-arenas', 'tactical-board-gauntlet')


def test_bernoulli_frontier_weight_peaks_at_frontier_and_throttles_extremes() -> None:
    w_unseen = bernoulli_frontier_weight(0, 0)
    w_frontier = bernoulli_frontier_weight(10, 20)
    w_saturated = bernoulli_frontier_weight(20, 20)
    w_dead = bernoulli_frontier_weight(0, 20)
    assert w_unseen == pytest.approx(1.0)
    assert w_frontier > 0.95
    assert w_saturated < 0.25
    assert w_dead < 0.25


def test_domain_balanced_frontier_sampler_prevents_single_domain_hijack() -> None:
    pool = (
        [{'id': f'le_cuad_{i}', 'domain': 'legal-evidence', 'taskFamily': 'le_cuad'} for i in range(40)]
        + [{'id': f'se_code_{i}', 'domain': 'software-engineering', 'taskFamily': 'se_dolci_code'} for i in range(40)]
        + [{'id': f'da_sql_{i}', 'domain': 'data-analytics', 'taskFamily': 'da_sql'} for i in range(40)]
        + [{'id': f'ko_hotpot_{i}', 'domain': 'knowledge-operations', 'taskFamily': 'ko_hotpotqa'} for i in range(40)]
    )
    sampler = DomainBalancedFrontierSampler()
    rng = random.Random(7)
    visits: dict[str, int] = {}
    domain_counts: dict[str, int] = {}
    for _ in range(40):
        picked = sampler.select_candidate(pool, visits=visits, cap=1, rng=rng)
        assert picked is not None
        _, row = picked
        visits[row['id']] = visits.get(row['id'], 0) + 1
        d = row['domain']
        domain_counts[d] = domain_counts.get(d, 0) + 1

    # Exact deficit balancing keeps all 4 domains tightly balanced (10 each out of 40).
    assert domain_counts == {
        'legal-evidence': 10,
        'software-engineering': 10,
        'data-analytics': 10,
        'knowledge-operations': 10,
    }


def test_domain_balanced_frontier_sampler_throttles_saturated_family_within_domain() -> None:
    pool = (
        [{'id': f'ko_hotpot_{i}', 'domain': 'knowledge-operations'} for i in range(30)]
        + [{'id': f'ko_multidoc_{i}', 'domain': 'knowledge-operations'} for i in range(30)]
    )
    sampler = DomainBalancedFrontierSampler()
    # Mark ko_hotpot as 100% saturated (24/24) and ko_multidoc as 50% frontier (12/24).
    for g in range(6):
        sampler.record_episodes([
            {'group_id': f'sat-{g}', 'id': f'ko_hotpot_{g}', 'domain': 'knowledge-operations', 'passed': True, 'reward': 1.0}
            for _ in range(4)
        ])
        sampler.record_episodes([
            {'group_id': f'fr-{g}', 'id': f'ko_multidoc_{g}', 'domain': 'knowledge-operations', 'passed': (i < 2), 'reward': 1.0 if i < 2 else 0.0}
            for i in range(4)
        ])

    assert sampler.family_weight('knowledge-operations', 'ko_multidoc') > 3.0 * sampler.family_weight('knowledge-operations', 'ko_hotpotqa')

    rng = random.Random(13)
    picks = {'ko_multidoc': 0, 'ko_hotpotqa': 0}
    for _ in range(100):
        res = sampler.select_candidate(pool, rng=rng)
        assert res is not None
        _, fam = resolve_domain_and_family(res[1])
        picks[fam] += 1
    assert picks['ko_multidoc'] > picks['ko_hotpotqa'] * 2


def test_bloated_pass_penalty_never_manufactures_all_pass_spread_by_default() -> None:
    eps = [
        {
            'passed': True,
            'timed_out': False,
            'reward': 1.0,
            'model_calls': 6,
            'completion_tokens': 1200,
            'total_tokens': 130_000,
            'turns': [{'completion_tokens': 200, 'prompt_tokens': 20_000}] * 6,
        },
        {
            'passed': True,
            'timed_out': False,
            'reward': 1.0,
            'model_calls': 15,
            'completion_tokens': 3000,
            'total_tokens': 400_000,
            'turns': [{'completion_tokens': 200, 'prompt_tokens': 26_000}] * 15,
        },
    ]
    tr.apply_tinker_reward_shaping(eps, bloated_pass_penalty=0.12)
    assert eps[0]['reward'] == pytest.approx(1.0)
    assert eps[1]['reward'] == pytest.approx(1.0)
    assert eps[1]['bloated_pass_penalty'] == 0.0


def test_clean_rlvr_defaults_and_hof_helpers(tmp_path: Path) -> None:
    args = trl.parse_args(['--work', str(tmp_path)])
    assert args.train_opsd_twins is False
    assert args.hindsight_opsd_retry is False
    assert args.bloated_pass_penalty == 0.0
    assert args.concise_pass_bonus == 0.0
    assert args.idiomatic_bonus == 0.0
    assert args.budget_exhaustion_penalty == 0.0
    assert args.episode_mean_loss is False
    assert args.prompt_mean_loss is True
    assert args.rl_think_weight == pytest.approx(1.0)
    assert args.domain_balanced_frontier is True
    assert args.group_size == 8
    assert args.tasks_per_step == 6

    cap = tmp_path / 'cap1'
    cap.mkdir()
    (cap / 'doctrine.ts').write_text('return ctx.act("wait");\n', encoding='utf-8')
    (cap / 'worker_directives.json').write_text(json.dumps({'scout': 'prioritize recon'}), encoding='utf-8')
    champ = trl._record_game_arena_hof_champion(
        tmp_path / 'exp',
        'tactical-board-gauntlet',
        cap,
        reward=0.88,
        world_id='board-01',
    )
    assert champ is not None and (champ / 'doctrine.ts').is_file()
    hof_dir = trl._game_arena_hof_family_dir(tmp_path / 'exp', 'tactical-board-gauntlet')
    cmd = trl._rewrite_game_arena_verifier_cmd(
        ['node', 'verify-match.mjs', '--world', 'board-01'],
        opponent_pool_dir=hof_dir,
    )
    assert '--opponent-pool' in cmd
    assert str(hof_dir) in cmd


def test_frontier_sampler_reads_evolve_domain_weights_and_docker_terminal_family(tmp_path: Path) -> None:
    # 1. Episode dicts from tinker_rl_loop carry `evolve_domain` (not `domain`); record_episodes MUST match select_candidate!
    sampler = DomainBalancedFrontierSampler(
        domain_weights={
            'software-engineering': 3.0,
            'data-analytics': 1.0,
            'legal-evidence': 1.0,
            'knowledge-operations': 1.0,
        }
    )
    assert resolve_domain_and_family({'task_id': 'se_dolci_code_1', 'evolve_domain': 'software-engineering'}) == (
        'software-engineering',
        'se_dolci_code',
    )
    assert resolve_domain_and_family(
        {'id': 'task_00354', 'domain': 'software-engineering', 'taskFamily': 'general', 'sandbox': 'docker'}
    ) == ('software-engineering', 'terminal_docker')

    for g in range(6):
        sampler.record_episodes([
            {'group_id': f'sat-{g}', 'task_id': f'se_dolci_code_{g}', 'evolve_domain': 'software-engineering', 'passed': True, 'reward': 1.0}
            for _ in range(4)
        ])
    assert 'software-engineering::se_dolci_code' in sampler.family_stats
    assert 'general::se_dolci_code' not in sampler.family_stats
    assert sampler.family_weight('software-engineering', 'se_dolci_code') < 0.25

    # 2. Custom domain_weights delivers 50% SWE / 16.7% each for the 3 knowledge-work domains (3:1:1:1)
    pool = (
        [{'id': f'se_{i}', 'domain': 'software-engineering', 'taskFamily': 'terminal_docker'} for i in range(40)]
        + [{'id': f'da_{i}', 'domain': 'data-analytics', 'taskFamily': 'da_sql'} for i in range(40)]
        + [{'id': f'le_{i}', 'domain': 'legal-evidence', 'taskFamily': 'le_cuad'} for i in range(40)]
        + [{'id': f'ko_{i}', 'domain': 'knowledge-operations', 'taskFamily': 'ko_multidoc'} for i in range(40)]
    )
    rng = random.Random(19)
    visits: dict[str, int] = {}
    counts: dict[str, int] = {}
    for _ in range(60):
        picked = sampler.select_candidate(pool, visits=visits, cap=1, rng=rng)
        assert picked is not None
        _, row = picked
        visits[row['id']] = 1
        counts[row['domain']] = counts.get(row['domain'], 0) + 1
    assert counts['software-engineering'] == 30
    assert counts['data-analytics'] == 10
    assert counts['legal-evidence'] == 10
    assert counts['knowledge-operations'] == 10

    # 3. load_state_dict preserves caller-supplied domain_weights override
    saved = sampler.state_dict()
    saved['domain_weights'] = {'software-engineering': 1.0}
    sampler2 = DomainBalancedFrontierSampler(domain_weights={'software-engineering': 3.0})
    sampler2.load_state_dict(saved)
    assert sampler2.domain_weights['software-engineering'] == pytest.approx(3.0)

    # 4. CLI parses --domain-weights cleanly
    args = trl.parse_args(['--work', str(tmp_path), '--domain-weights', 'software-engineering=3,data-analytics=1'])
    assert args.domain_weights == 'software-engineering=3,data-analytics=1'

    # 5. Diverse multi-domain pool prefixes map cleanly to distinct frontier families across all 4 domains
    for tid, dom, exp_fam in (
        ('div_cpp_001', 'software-engineering', 'polyglot_cpp'),
        ('div_js_001', 'software-engineering', 'polyglot_js'),
        ('div_ts_001', 'software-engineering', 'polyglot_ts'),
        ('div_rust_001', 'software-engineering', 'polyglot_rust'),
        ('div_go_001', 'software-engineering', 'polyglot_go'),
        ('div_java_001', 'software-engineering', 'polyglot_java'),
        ('div_git_001', 'software-engineering', 'dev_git'),
        ('div_fin_001', 'data-analytics', 'da_dirty_finance'),
        ('div_stat_001', 'data-analytics', 'da_stat_ab'),
        ('div_legal_001', 'legal-evidence', 'le_contract_hierarchy'),
        ('div_sci_001', 'legal-evidence', 'le_sci_synthesis'),
        ('div_kops_inv_001', 'knowledge-operations', 'kops_invoicing'),
    ):
        assert resolve_domain_and_family({'id': tid, 'domain': dom}) == (dom, exp_fam)


