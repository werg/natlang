"""Targeted unit tests for the 6 RL signal & saturation fixes in scripts/neuralese_data/grpo.py
and training/neuralese/natlang_neuralese/rl/memetic_workspace.py:

1. load_priority_tasks() & load_tasks() preserve updated semantics (e.g. episode_model_calls=128) over stale
   --pool duplicates while keeping held-out exclusion invariants 100% strict.
2. grad_mass_share separates decision_reasoning from general think (keys: think, post_think, decision_reasoning,
   decision summing to 1.0).
3. --rl-decision-temperature CLI flag validation & collector-only NATLANG_RL_UNREASONED_DECISION_TEMPERATURE env.
4. Thinking-block close_ratio drift levers:
   (a) decision_reasoning chains obey rl_think_weight when n_post == 0 and rl_think_weight < 1.0;
   (b) --sd-max-own-tokens caps own SD tokens per step (default 65536, 0=unlimited) while leaving sd_teacher untouched.
5. --priority-adaptive-high-pass default lowered from 0.92 to 0.85.
6. Memetic support-vs-query saturation gate (max(support_success, query without) >= max_baseline) and
   --memetic-min-baseline floor.
"""
from __future__ import annotations

import collections
import json
import math
import random
import sys
import threading
import time
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
import torch

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / 'scripts/neuralese_data'), str(REPO / 'training/neuralese')]

import exp0_sft  # noqa: E402
import grpo  # noqa: E402
from lower_rollout_turns import decision_reasoning_turns  # noqa: E402
from natlang_neuralese.common.sampling import rl_sampling_controls  # noqa: E402
from natlang_neuralese.rl import memetic_workspace as mw, task_rollouts  # noqa: E402

THINK_CLOSE = 999


def _write_jsonl(path: Path, rows: list[dict]) -> Path:
    path.write_text(''.join(json.dumps(r) + '\n' for r in rows), encoding='utf-8')
    return path


def _held_manifest(tmp_path: Path, held_ids: list[str], split_groups: list[str] = ()) -> Path:
    path = tmp_path / 'held.json'
    path.write_text(json.dumps({
        'task_ids': list(held_ids),
        'excluded_split_groups': list(split_groups),
        'tasks': [{'id': tid} for tid in held_ids],
    }), encoding='utf-8')
    return path


def _task_row(
    task_id: str,
    family: str = 'oolong_chunk_decision',
    *,
    episode_model_calls: int | None = None,
    split: str = 'train',
    split_group: str | None = None,
    source_groups: list[str] | None = None,
    extra_sem: dict | None = None,
) -> dict:
    sem = {
        'root': 'main.nl',
        'files': {'main.nl': 'Return ok.'},
        'inputs': {},
        'expected': 'ok',
        **(extra_sem or {}),
    }
    if episode_model_calls is not None:
        sem['episode_model_calls'] = episode_model_calls
    row = {
        'version': 'natlang.program/2',
        'id': task_id,
        'family': family,
        'kind': 'lambda_source',
        'split': split,
        'source_ids': [task_id],
        'source_groups': list(source_groups) if source_groups is not None else [f'sg:{task_id}'],
        'source_revisions': ['rev1'],
        'semantics': sem,
    }
    if split_group is not None:
        row['curriculum'] = {'split_group': split_group}
    return row


def _pool_args(tmp_path: Path, pools: list[Path], held_manifest: Path, *, priority_pool: list[Path] = ()) -> SimpleNamespace:
    return SimpleNamespace(
        pool=[str(p) for p in pools],
        priority_pool=[str(p) for p in priority_pool],
        priority_pool_share=0.25 if priority_pool else 0.0,
        priority_adaptive_spread=True,
        priority_adaptive_min_groups=2,
        priority_adaptive_high_pass=grpo.PRIORITY_ADAPTIVE_HIGH_PASS_DEFAULT,
        priority_adaptive_floor_weight=0.1,
        priority_adaptive_window=20,
        held_manifest=str(held_manifest),
        exclude_manifest=[],
        task_ids=None,
        exclude_family_regex='',
        exclude_ids=[],
        no_default_errata=True,
        include_unqualified=False,
        seed=20261209,
        explore=0.4,
        explore_order='row',
        explore_wrapper_share=1.0,
        explore_held_weight=1.0,
        explore_shape_cap=0.0,
        pass_rates='',
        pass_band=(0.1, 0.9),
        pass_min_scored=2,
        max_model_requests=40,
        case_seconds=600,
        max_turns=128,
        seed_base=1000,
        group=2,
        memetic_group=2,
        memetic_model_requests=64,
        memetic_share=0.0,
        memetic_tasks=None,
        neuralese_variant_share=0.0,
        context_tokens=131072,
        max_sequence_tokens=65536,
        rollout_context_tokens='0',
        rl_decision_reasoning_samples='1',
        rl_decision_temperature=None,
        soft_instruction_share=0.0,
        actor='http://127.0.0.1:9',
        extra_actor=[],
        slots=4,
        actor_store=str(tmp_path / 'actor'),
        teacher_attempts=0,
    )


def _make_chain(
    episode: int,
    segs_samples: list[list[int]],
    *,
    role: str = 'student',
    advantage: float = 1.0,
    weights: list[list[float] | None] | None = None,
    decision_reasoning: bool = False,
    chain_level_dr: bool = False,
) -> dict:
    segs = []
    pos = 4
    for idx, sample in enumerate(segs_samples):
        row: dict = {'sample': np.asarray(sample, dtype=np.int32)}
        if weights is not None and weights[idx] is not None:
            row['weight'] = np.asarray(weights[idx], dtype=np.float32)
        if decision_reasoning:
            row['decision_reasoning'] = True
        segs.append((pos, len(sample), row))
        pos += len(sample) + 2
    out = {
        'episode': episode,
        'role': role,
        'advantage': advantage,
        'ids': np.zeros(pos, dtype=np.int32),
        'segs': segs,
        'imports': [],
        'sources': {},
    }
    if chain_level_dr:
        out['decision_reasoning'] = True
    return out


# --------------------------------------------------------------------------- 1. Priority-pool budget clobber fix


def test_priority_pool_preserves_updated_episode_model_calls_over_stale_pool_duplicate(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(grpo, 'held_role_paths', lambda: [])
    import natlang_neuralese.rl.held_eval as held_eval_mod
    monkeypatch.setattr(
        held_eval_mod, 'training_exclusion_ids',
        lambda cases, held_manifest=None, *, extra=(), repo=None: held_eval_mod.exclusion_ids(held_manifest, cases),
    )

    held_manifest = _held_manifest(tmp_path, held_ids=[])
    # Stale main pool rows: episode_model_calls=40, omitted, and 160 (higher than priority)
    main_pool = _write_jsonl(tmp_path / 'main.jsonl', [
        _task_row('oolong_chunk_decision:1', episode_model_calls=40, extra_sem={'note': 'stale'}),
        _task_row('oolong_chunk_decision:2', episode_model_calls=None),
        _task_row('oolong_chunk_decision:3', episode_model_calls=160),
        _task_row('main_only:1', family='other_fam', episode_model_calls=40),
    ])
    # Priority pool raises episode_model_calls to 128 on duplicates
    prio_pool = _write_jsonl(tmp_path / 'prio.jsonl', [
        _task_row('oolong_chunk_decision:1', episode_model_calls=128, extra_sem={'note': 'updated'}),
        _task_row('oolong_chunk_decision:2', episode_model_calls=128),
        _task_row('oolong_chunk_decision:3', episode_model_calls=128),
    ])

    work = tmp_path / 'work'
    (work / 'groups').mkdir(parents=True)
    args = _pool_args(tmp_path, [main_pool], held_manifest, priority_pool=[prio_pool])

    tasks, _ = grpo.load_tasks(args, work)
    by_id = {r['id']: r for r in tasks}
    assert by_id['oolong_chunk_decision:1']['semantics']['episode_model_calls'] == 128
    assert by_id['oolong_chunk_decision:1']['semantics']['note'] == 'updated'
    assert by_id['oolong_chunk_decision:2']['semantics']['episode_model_calls'] == 128
    assert by_id['oolong_chunk_decision:3']['semantics']['episode_model_calls'] == 160

    prio_tasks = grpo.load_priority_tasks(args, tasks)
    prio_by_id = {r['id']: r for r in prio_tasks}
    assert prio_by_id['oolong_chunk_decision:1']['semantics']['episode_model_calls'] == 128
    assert prio_by_id['oolong_chunk_decision:2']['semantics']['episode_model_calls'] == 128
    assert prio_by_id['oolong_chunk_decision:3']['semantics']['episode_model_calls'] == 160

    # Even if load_priority_tasks() is called directly with stale eligible_tasks, it must NOT clobber back to 40!
    stale_eligible = [
        _task_row('oolong_chunk_decision:1', episode_model_calls=40),
        _task_row('oolong_chunk_decision:2', episode_model_calls=None),
        _task_row('oolong_chunk_decision:3', episode_model_calls=160),
    ]
    direct_prio = {r['id']: r for r in grpo.load_priority_tasks(args, stale_eligible)}
    assert direct_prio['oolong_chunk_decision:1']['semantics']['episode_model_calls'] == 128
    assert direct_prio['oolong_chunk_decision:2']['semantics']['episode_model_calls'] == 128
    assert direct_prio['oolong_chunk_decision:3']['semantics']['episode_model_calls'] == 160

    # End-to-end: Collector._new_group() queues max_model_requests=128 (never clobbered to 40)
    args.priority_pool_share = 1.0
    c = grpo.Collector(args, tasks, work, 'a' * 64, tmp_path / 'ts-host', priority_tasks=prio_tasks)
    assert c.by_id['oolong_chunk_decision:1']['semantics']['episode_model_calls'] == 128
    c._pick = lambda: prio_by_id['oolong_chunk_decision:1']
    c._wave = lambda _tid, _n: None
    c._new_group()
    entries = [json.loads(line) for line in (work / 'groups/g000000/queue.jsonl').read_text().splitlines() if line.strip()]
    assert entries and all(e['max_model_requests'] == 128 for e in entries)


def test_priority_pool_merge_keeps_strict_held_exclusion_and_split_guards(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(grpo, 'held_role_paths', lambda: [])
    import natlang_neuralese.rl.held_eval as held_eval_mod
    monkeypatch.setattr(
        held_eval_mod, 'training_exclusion_ids',
        lambda cases, held_manifest=None, *, extra=(), repo=None: held_eval_mod.exclusion_ids(held_manifest, cases),
    )

    held_manifest = _held_manifest(tmp_path, held_ids=['held-direct', 'held-anchor'], split_groups=['held-sg'])
    main_pool = _write_jsonl(tmp_path / 'main.jsonl', [
        _task_row('held-anchor', source_groups=['shared-held-src']),
        # Pool row carries held source_group / held split_group / val split; priority row omits them -> MUST STILL EXCLUDE
        _task_row('dup-pool-held-src', episode_model_calls=40, source_groups=['shared-held-src']),
        _task_row('dup-pool-held-sg', episode_model_calls=40, split_group='held-sg'),
        _task_row('dup-pool-val', episode_model_calls=40, split='val'),
        # Pool row is clean; priority row carries held source_group / val split -> MUST STILL EXCLUDE
        _task_row('dup-prio-held-src', episode_model_calls=40, source_groups=['clean-src']),
        _task_row('dup-prio-val', episode_model_calls=40, split='train'),
        _task_row('clean-dup', episode_model_calls=40),
    ])
    prio_pool = _write_jsonl(tmp_path / 'prio.jsonl', [
        _task_row('held-direct', episode_model_calls=128),
        _task_row('dup-pool-held-src', episode_model_calls=128, source_groups=['other-src']),
        _task_row('dup-pool-held-sg', episode_model_calls=128),
        _task_row('dup-pool-val', episode_model_calls=128, split='train'),
        _task_row('dup-prio-held-src', episode_model_calls=128, source_groups=['shared-held-src']),
        _task_row('dup-prio-val', episode_model_calls=128, split='val'),
        _task_row('clean-dup', episode_model_calls=128),
    ])

    work = tmp_path / 'work'
    work.mkdir()
    args = _pool_args(tmp_path, [main_pool], held_manifest, priority_pool=[prio_pool])
    tasks, _ = grpo.load_tasks(args, work)
    prio_tasks = grpo.load_priority_tasks(args, tasks)

    assert [r['id'] for r in tasks] == ['clean-dup']
    assert [r['id'] for r in prio_tasks] == ['clean-dup']
    assert prio_tasks[0]['semantics']['episode_model_calls'] == 128


# --------------------------------------------------------------------------- 2. Separate decision_reasoning in grad_mass_share


def test_grad_mass_share_separates_decision_reasoning_from_general_think():
    # Episode 0: ordinary chain with 20 think tokens + 10 post-think tokens
    ordinary = _make_chain(0, [[10] * 19 + [THINK_CLOSE] + [20] * 10], role='student', advantage=1.0)
    # Episode 1: decision_reasoning chain (lowered through </think>, no post-think tokens)
    dr_chain = _make_chain(1, [[11] * 29 + [THINK_CLOSE]], role='student', advantage=1.0, decision_reasoning=True)

    sums = collections.Counter()
    lp_ord = torch.full((30,), math.log(0.75), dtype=torch.float32)
    grpo.chain_pg_kl_terms(
        ordinary, lp_ord, lp_ord, torch.ones(30), 1.0, 1.0 / 30.0,
        think_close=THINK_CLOSE, rl_think_weight=1.0, think_renorms={}, sums=sums,
    )
    lp_dr = torch.full((30,), math.log(0.75), dtype=torch.float32)
    grpo.chain_pg_kl_terms(
        dr_chain, lp_dr, lp_dr, torch.ones(30), 1.0, 1.0 / 30.0,
        think_close=THINK_CLOSE, rl_think_weight=1.0, think_renorms={}, sums=sums,
    )
    # Simulate a post-</think> decision readout term
    sums['mass_decision'] += 0.25

    assert sums['mass_think'] == pytest.approx(20 * (1.0 / 30.0) * 0.25, rel=1e-5)
    assert sums['mass_post_think'] == pytest.approx(10 * (1.0 / 30.0) * 0.25, rel=1e-5)
    assert sums['mass_decision_reasoning'] == pytest.approx(30 * (1.0 / 30.0) * 0.25, rel=1e-5)
    assert sums['mass_decision'] == pytest.approx(0.25, rel=1e-5)

    share = grpo.format_grad_mass_share(sums, THINK_CLOSE)
    assert share is not None
    assert set(share.keys()) == {'think', 'post_think', 'decision_reasoning', 'decision'}
    assert share['decision_reasoning'] > 0.0
    assert share['decision'] > 0.0
    assert share['think'] > 0.0
    assert share['post_think'] > 0.0
    assert sum(share.values()) == pytest.approx(1.0, abs=1e-3)

    # Without </think> id or with zero mass, returns None
    assert grpo.format_grad_mass_share(sums, None) is None
    assert grpo.format_grad_mass_share(collections.Counter(), THINK_CLOSE) is None


def test_lowered_decision_reasoning_turns_flow_into_mass_decision_reasoning():
    prompt = [1, 2, 3]
    sampled = [8, 9, 10, THINK_CLOSE, 43]
    capture = {
        'schema': 'natlang.native-rl-sampling/2',
        'policy': {'checkpoint_sha256': 'p'},
        'actor_export': {'sha256': 'e'},
        'finish_reason': 'stop',
        'prompt': [{'kind': 'tokens', 'token_ids': prompt, 'producing': [False] * len(prompt)}],
        'sampling_law': {'temperature': 1, 'top_p': 0.95, 'probabilities': 'post-temperature-untruncated'},
        'samples': [{'index': i, 'token_id': t, 'logp': -0.2, 'input_role': 'ordinary', 'terminal': False,
                     'query_own_position': len(prompt) + i} for i, t in enumerate(sampled)],
        'generated_inputs': [{'sample_index': i, 'token_id': t, 'input_role': 'ordinary'} for i, t in enumerate(sampled)],
    }
    scored_prompt = prompt + [8, 9, 10, THINK_CLOSE]
    dec_capture = {
        'schema': 'natlang.native-decision-capture/1',
        'policy': {'checkpoint_sha256': 'p'},
        'prompt': [{'kind': 'tokens', 'token_ids': scored_prompt, 'producing': [False] * len(scored_prompt)}],
    }
    traj = {'trajectory': [
        {'phase': 'decision_reasoning', 'invocation_id': 'c1', 'context': [],
         'decision_reasoning': {'index': 0, 'samples': 1},
         'assistant': {'content': '"a"', 'reasoning': 'r0', 'calls': []},
         'model_response': {'calls': [], 'raw_calls': [], 'rl_sampling': capture}},
        {'phase': 'action', 'invocation_id': 'c1', 'context': [], 'tools_offered': [],
         'decision_reasoning': {'index': 0, 'samples': 1, 'action': True},
         'assistant': {'content': '"a"', 'reasoning': 'r0', 'calls': []},
         'model_response': {'calls': [], 'raw_calls': [], 'text': '"a"', 'rl_sampling': dec_capture}},
    ]}
    turns = task_rollouts.rollout_turns(traj)
    stats = collections.Counter()
    dr_rows = decision_reasoning_turns({'turns': turns}, stats, think_close=THINK_CLOSE)
    ep = {'task_id': 't1', 'round': 0, 'rows': dr_rows}
    chains = exp0_sft.chains_of([ep])
    assert len(chains) == 1
    chains[0]['episode'] = 0
    chains[0]['role'] = 'student'

    sums = collections.Counter()
    lp = torch.full((4,), math.log(0.6), dtype=torch.float32)
    renorms = grpo.episode_think_renorms(chains, THINK_CLOSE, 0.20, rl_post_think_share=0.50)
    assert renorms[0] == (0.20, 1.0)
    _, pg_w, _, _ = grpo.chain_pg_kl_terms(
        chains[0], lp, lp, torch.ones(4), 1.0, 0.25,
        think_close=THINK_CLOSE, rl_think_weight=0.20, think_renorms=renorms, sums=sums,
    )
    assert torch.allclose(pg_w, torch.full((4,), 0.20))
    assert sums['mass_decision_reasoning'] > 0.0
    assert sums['mass_think'] == 0.0
    assert sums['mass_post_think'] == 0.0
    share = grpo.format_grad_mass_share(sums, THINK_CLOSE)
    assert share == {'think': 0.0, 'post_think': 0.0, 'decision_reasoning': 1.0, 'decision': 0.0}


# --------------------------------------------------------------------------- 3. --rl-decision-temperature CLI & env


def test_rl_decision_temperature_cli_validation_and_collector_env_only(tmp_path: Path, monkeypatch):
    monkeypatch.delenv('NATLANG_RL_UNREASONED_DECISION_TEMPERATURE', raising=False)
    parser = grpo.build_parser()
    parsed_default = parser.parse_args(['train', '--work', '/tmp/w', '--checkpoint', '/tmp/c'])
    assert parsed_default.rl_decision_temperature is None
    assert grpo.check_rl_decision_temperature(None) is None

    parsed_set = parser.parse_args(['train', '--work', '/tmp/w', '--checkpoint', '/tmp/c', '--rl-decision-temperature', '0.75'])
    assert parsed_set.rl_decision_temperature == pytest.approx(0.75)
    assert grpo.check_rl_decision_temperature(0.75) == pytest.approx(0.75)

    for bad in (0.0, -0.5, float('nan'), float('inf'), True, False):
        with pytest.raises(ValueError, match='--rl-decision-temperature'):
            grpo.check_rl_decision_temperature(bad)

    held_manifest = _held_manifest(tmp_path, held_ids=[])
    pool = _write_jsonl(tmp_path / 'p.jsonl', [_task_row('t1')])
    work_default = tmp_path / 'w_def'
    (work_default / 'groups').mkdir(parents=True)
    args_def = _pool_args(tmp_path, [pool], held_manifest)
    c_def = grpo.Collector(args_def, [_task_row('t1')], work_default, '0' * 64, tmp_path / 'ts-host')
    assert 'NATLANG_RL_UNREASONED_DECISION_TEMPERATURE' not in c_def.env

    work_temp = tmp_path / 'w_temp'
    (work_temp / 'groups').mkdir(parents=True)
    args_temp = _pool_args(tmp_path, [pool], held_manifest)
    args_temp.rl_decision_temperature = 1.5
    c_temp = grpo.Collector(args_temp, [_task_row('t1')], work_temp, '0' * 64, tmp_path / 'ts-host')
    assert c_temp.env['NATLANG_RL_UNREASONED_DECISION_TEMPERATURE'] == '1.5'
    assert grpo.slot_env(c_temp.env, 0)['NATLANG_RL_UNREASONED_DECISION_TEMPERATURE'] == '1.5'

    # Serving / held_eval env (pinned_env) and chatRequestControls (rl_sampling_controls) remain completely untouched!
    assert 'NATLANG_RL_UNREASONED_DECISION_TEMPERATURE' not in grpo.pinned_env()
    controls = rl_sampling_controls(0.95, capture=True)
    assert 'rl_decision_temperature' not in controls and 'temperature' not in controls


# --------------------------------------------------------------------------- 4a. Decision-reasoning think weighting


def test_decision_reasoning_chain_obeys_rl_think_weight_in_budget_split_and_legacy_modes():
    dr_row_chain = _make_chain(0, [[10] * 19 + [THINK_CLOSE]], role='student', advantage=1.0, decision_reasoning=True)
    dr_chain_flag = _make_chain(1, [[10] * 19 + [THINK_CLOSE]], role='student', advantage=1.0, chain_level_dr=True)
    non_dr_all_think = _make_chain(2, [[10] * 20], role='student', advantage=-1.0, decision_reasoning=False)

    # Budget-split mode (rl_post_think_share = 0.50, rl_think_weight = 0.20)
    renorms_split = grpo.episode_think_renorms(
        [dr_row_chain, dr_chain_flag, non_dr_all_think], THINK_CLOSE, 0.20, rl_post_think_share=0.50,
    )
    assert renorms_split[0] == (0.20, 1.0)
    assert renorms_split[1] == (0.20, 1.0)
    assert renorms_split[2] == (1.0, 1.0)  # non-DR truncated episode keeps total weight

    for dr_ch in (dr_row_chain, dr_chain_flag):
        lp = torch.full((20,), -0.5, dtype=torch.float32, requires_grad=True)
        ref = torch.full((20,), -0.2, dtype=torch.float32)
        loss, pg_w, _, _ = grpo.chain_pg_kl_terms(
            dr_ch, lp, lp, torch.ones(20), 1.0, 1.0 / 20.0,
            think_close=THINK_CLOSE, rl_think_weight=0.20, think_renorms=renorms_split,
            ref=ref, kl_beta=0.02, kl_estimator='k2',
        )
        assert torch.allclose(pg_w, torch.full((20,), 0.20))
        # Reverse-KL remains unweighted (1.0): verify with advantage=0
        lp_kl_02 = torch.full((20,), -0.5, dtype=torch.float32, requires_grad=True)
        lp_kl_10 = torch.full((20,), -0.5, dtype=torch.float32, requires_grad=True)
        l02, _, _, _ = grpo.chain_pg_kl_terms(
            dr_ch, lp_kl_02, lp_kl_02, torch.ones(20), 0.0, 1.0 / 20.0,
            think_close=THINK_CLOSE, rl_think_weight=0.20, think_renorms=renorms_split,
            ref=ref, kl_beta=0.02, kl_estimator='k2',
        )
        l10, _, _, _ = grpo.chain_pg_kl_terms(
            dr_ch, lp_kl_10, lp_kl_10, torch.ones(20), 0.0, 1.0 / 20.0,
            think_close=THINK_CLOSE, rl_think_weight=1.0, think_renorms={},
            ref=ref, kl_beta=0.02, kl_estimator='k2',
        )
        l02.backward()
        l10.backward()
        assert torch.allclose(lp_kl_02.grad, lp_kl_10.grad, atol=1e-7)

    # Legacy fixed-ratio mode (rl_post_think_share = 0.0, rl_think_weight = 0.20)
    renorms_legacy = grpo.episode_think_renorms(
        [dr_row_chain, non_dr_all_think], THINK_CLOSE, 0.20, rl_post_think_share=0.0,
    )
    assert renorms_legacy[0] == pytest.approx(1.0)
    assert renorms_legacy[2] == pytest.approx(5.0)
    lp = torch.full((20,), -0.5, dtype=torch.float32)
    _, pg_w_leg, _, _ = grpo.chain_pg_kl_terms(
        dr_row_chain, lp, lp, torch.ones(20), 1.0, 1.0 / 20.0,
        think_close=THINK_CLOSE, rl_think_weight=0.20, think_renorms=renorms_legacy,
    )
    assert torch.allclose(pg_w_leg, torch.full((20,), 0.20))

    # Zero think weight -> 0.0 PG weight, finite loss; 1.0 -> opt-out
    renorms_zero = grpo.episode_think_renorms([dr_row_chain], THINK_CLOSE, 0.0, rl_post_think_share=0.50)
    loss_z, pg_wz, _, _ = grpo.chain_pg_kl_terms(
        dr_row_chain, lp, lp, torch.ones(20), 1.0, 1.0 / 20.0,
        think_close=THINK_CLOSE, rl_think_weight=0.0, think_renorms=renorms_zero,
    )
    assert torch.isfinite(loss_z) and torch.allclose(pg_wz, torch.zeros(20))
    assert grpo.episode_think_renorms([dr_row_chain], THINK_CLOSE, 1.0, rl_post_think_share=0.50) == {}


# --------------------------------------------------------------------------- 4b. --sd-max-own-tokens cap


def _sd_ep(name: str, n_tokens: int, *, sd_source: str = 'own') -> dict:
    ep = {
        'task_id': name,
        'quality': 1.0,
        'role': 'student',
        'sampled_tokens': n_tokens,
        'rows': [{'sample': np.ones(n_tokens, dtype=np.int32)}],
    }
    if sd_source != 'own':
        ep['sd_source'] = sd_source
    return ep


def test_sd_max_own_tokens_caps_own_sd_shortest_first_round_robin_and_leaves_non_own_untouched():
    parser = grpo.build_parser()
    parsed_default = parser.parse_args(['train', '--work', '/tmp/w', '--checkpoint', '/tmp/c'])
    assert parsed_default.sd_max_own_tokens == 65536
    assert grpo.check_sd_max_own_tokens(0) == 0
    for bad in (-1, -100, True, False):
        with pytest.raises(ValueError, match='--sd-max-own-tokens'):
            grpo.check_sd_max_own_tokens(bad)

    # 16 ultra-long own SD episodes (12k tokens each -> 192k total if uncapped)
    buf = [{'episode': _sd_ep(f'long-{i}', 12000), 'version': 0, 'uses': 0} for i in range(16)]
    args = SimpleNamespace(sd_window=4, sd_episodes=16, sd_max_own_tokens=65536)
    stats = collections.Counter()

    step1 = grpo.sd_take(buf, step=1, args=args, stats=stats)
    assert len(step1) == 5
    assert sum(e['sampled_tokens'] for e in step1) == 60000 <= 65536
    assert stats['sd_own_token_cap_skipped'] == 11

    # Next step round-robins to unused episodes (uses=0 before uses=1)
    step2 = grpo.sd_take(buf, step=2, args=args, stats=stats)
    assert len(step2) == 5
    assert {e['task_id'] for e in step1}.isdisjoint({e['task_id'] for e in step2})

    # Shortest-first packs concise episodes alongside long ones within cap
    mixed_buf = (
        [{'episode': _sd_ep(f'huge-{i}', 25000), 'version': 0, 'uses': 0} for i in range(4)]
        + [{'episode': _sd_ep(f'short-{i}', 2000), 'version': 0, 'uses': 0} for i in range(6)]
    )
    stats_m = collections.Counter()
    taken_m = grpo.sd_take(mixed_buf, step=1, args=args, stats=stats_m)
    short_ids = [e['task_id'] for e in taken_m if e['task_id'].startswith('short-')]
    huge_ids = [e['task_id'] for e in taken_m if e['task_id'].startswith('huge-')]
    assert len(short_ids) == 6 and len(huge_ids) == 2
    assert sum(e['sampled_tokens'] for e in taken_m) == 62000 <= 65536

    # Non-own search episodes in sd_buffer do NOT count against sd_max_own_tokens (and sd_teacher is separate)
    buf_non_own = [
        {'episode': _sd_ep('own-1', 60000, sd_source='own'), 'version': 0, 'uses': 0},
        {'episode': _sd_ep('own-2', 60000, sd_source='own'), 'version': 0, 'uses': 0},
        {'episode': _sd_ep('search-1', 50000, sd_source='search'), 'version': 0, 'uses': 0},
    ]
    taken_no = grpo.sd_take(buf_non_own, step=1, args=args, stats=collections.Counter())
    assert {e['task_id'] for e in taken_no} == {'own-1', 'search-1'}

    # Opt-out: --sd-max-own-tokens 0 allows all 16 episodes (192k tokens)
    buf_uncapped = [{'episode': _sd_ep(f'u-{i}', 12000), 'version': 0, 'uses': 0} for i in range(16)]
    args_uncapped = SimpleNamespace(sd_window=4, sd_episodes=16, sd_max_own_tokens=0)
    taken_uncapped = grpo.sd_take(buf_uncapped, step=1, args=args_uncapped, stats=collections.Counter())
    assert len(taken_uncapped) == 16 and sum(e['sampled_tokens'] for e in taken_uncapped) == 192000


# --------------------------------------------------------------------------- 5. --priority-adaptive-high-pass default 0.80


def test_priority_adaptive_high_pass_default_is_080_and_throttles_earlier():
    parsed = grpo.build_parser().parse_args(['train', '--work', '/tmp/w', '--checkpoint', '/tmp/c'])
    assert parsed.priority_adaptive_high_pass == pytest.approx(0.80)
    assert grpo.resolve_priority_adaptive_config(SimpleNamespace())['high_pass'] == pytest.approx(0.80)

    tracker = grpo.PriorityFamilyTracker(**grpo.resolve_priority_adaptive_config(parsed))
    # 13/16 = 81.25% across 2 groups -> throttled as saturated under 0.80 (catches chunk-decision families)
    tracker.record('fam_8125', 7, 8, True, group_key='g1')
    ev = tracker.record('fam_8125', 6, 8, True, group_key='g2')
    assert ev is not None and ev['status'] == 'saturated'
    assert tracker.family_info('fam_8125')['status'] == 'saturated'
    assert tracker.weight('fam_8125') == pytest.approx(0.1)

    # 6/8 = 75.0% across 2 groups -> stays active
    tracker.record('fam_750', 6, 8, True, group_key='g3')
    tracker.record('fam_750', 6, 8, True, group_key='g4')
    assert tracker.family_info('fam_750')['status'] == 'active'
    assert tracker.weight('fam_750') == pytest.approx(1.0)


# --------------------------------------------------------------------------- 6. Memetic support-vs-query gate & min-baseline


def _dummy_memetic_collector(tmp_path: Path, *, max_baseline: float = 0.90, min_baseline: float = 0.0):
    c = grpo.Collector.__new__(grpo.Collector)
    c.args = SimpleNamespace(memetic_max_baseline=max_baseline, memetic_min_baseline=min_baseline)
    c.lock, c.pending, c.outstanding = threading.Lock(), collections.deque(), 1
    gdir = tmp_path / 'g000228'
    (gdir / 'memetic').mkdir(parents=True, exist_ok=True)
    c.groups = {
        228: {
            'dir': gdir,
            'task_id': 'mem:prog',
            'created': time.time(),
            'held_back': [{'key': f's{i}'} for i in range(4)],
        }
    }
    return c, gdir / 'memetic'


def test_memetic_blocks_query_without_saturation_leak_like_g000228(tmp_path: Path, capsys):
    # Reproduce g000228: support_success=0.667 < 0.90, yet query baselines.json has none.success=1.0!
    c, mdir = _dummy_memetic_collector(tmp_path / 'leak', max_baseline=0.90)
    prep_path = mdir / 'prepared.json'
    base_path = mdir / 'baselines.json'
    prep_path.write_text(json.dumps({
        'admitted': True, 'support_success': 0.667, 'resolved_fraction': 1.0,
    }))

    # 1. While baselines.json is not written yet and require_baselines=True, supervisors are held back (NOT released!)
    assert c._memetic_prepared(228, c.groups[228], prep_path, baselines_path=base_path, require_baselines=True) is False
    assert 228 in c.groups and not c.pending and len(c.groups[228]['held_back']) == 4

    # 2. Once baselines.json lands with without=1.0, group is dropped as 'baseline saturated' -> 0 supervisors launched!
    base_path.write_text(json.dumps({'none': {'success': 1.0, 'dir': 'd'}, 'default': None}))
    assert c._memetic_prepared(228, c.groups[228], prep_path, baselines_path=base_path, require_baselines=True) is True
    assert 228 not in c.groups and c.outstanding == 0 and not c.pending
    dropped = [json.loads(line) for line in capsys.readouterr().out.splitlines() if 'dropped' in line]
    assert dropped[-1]['reason'] == 'baseline saturated'
    assert dropped[-1]['without'] == pytest.approx(1.0)
    assert dropped[-1]['support_success'] == pytest.approx(0.667)

    # 3. Direct call without require_baselines also discovers sibling baselines.json and drops it
    c_direct, mdir_direct = _dummy_memetic_collector(tmp_path / 'direct', max_baseline=0.90)
    (mdir_direct / 'prepared.json').write_text(json.dumps({'admitted': True, 'support_success': 0.667, 'resolved_fraction': 1.0}))
    (mdir_direct / 'baselines.json').write_text(json.dumps({'none': {'success': 0.95}, 'default': None}))
    assert c_direct._memetic_prepared(228, c_direct.groups[228], mdir_direct / 'prepared.json') is True
    assert 228 not in c_direct.groups and not c_direct.pending

    # 4. Converse: support_success=0.95 >= 0.90 drops immediately even before baselines.json exists
    c_sup, mdir_sup = _dummy_memetic_collector(tmp_path / 'sup_sat', max_baseline=0.90)
    (mdir_sup / 'prepared.json').write_text(json.dumps({'admitted': True, 'support_success': 0.95, 'resolved_fraction': 1.0}))
    assert c_sup._memetic_prepared(228, c_sup.groups[228], mdir_sup / 'prepared.json', require_baselines=True) is True
    assert 228 not in c_sup.groups and not c_sup.pending

    # 5. Healthy non-saturated group (support=0.50, without=0.60) releases all 4 supervisors once baselines.json exists
    c_ok, mdir_ok = _dummy_memetic_collector(tmp_path / 'healthy', max_baseline=0.90)
    (mdir_ok / 'prepared.json').write_text(json.dumps({'admitted': True, 'support_success': 0.50, 'resolved_fraction': 1.0}))
    (mdir_ok / 'baselines.json').write_text(json.dumps({'none': {'success': 0.60}, 'default': None}))
    assert c_ok._memetic_prepared(228, c_ok.groups[228], mdir_ok / 'prepared.json', require_baselines=True) is True
    assert len(c_ok.pending) == 4 and c_ok.groups[228]['held_back'] == []


def test_memetic_min_baseline_cli_validation_and_floor_gating(tmp_path: Path, capsys):
    parser = grpo.build_parser()
    parsed = parser.parse_args(['train', '--work', '/tmp/w', '--checkpoint', '/tmp/c'])
    assert parsed.memetic_min_baseline == pytest.approx(0.05)
    opt_out = parser.parse_args(['train', '--work', '/tmp/w', '--checkpoint', '/tmp/c', '--memetic-min-baseline', '0'])
    assert opt_out.memetic_min_baseline == 0.0
    assert grpo.check_memetic_min_baseline(0.0, 0.90) == 0.0
    assert grpo.check_memetic_min_baseline(0.05, 0.90) == pytest.approx(0.05)

    for bad in (-0.01, 1.0, 1.5, float('nan'), True, False):
        with pytest.raises(ValueError, match='--memetic-min-baseline'):
            grpo.check_memetic_min_baseline(bad, 0.90)
    with pytest.raises(ValueError, match='< --memetic-max-baseline'):
        grpo.check_memetic_min_baseline(0.90, 0.90)

    # 1. Default min_baseline=0.0 still admits 0% baseline tasks
    spec_zero_ok = {'out': str(tmp_path / 'mw_zero_ok'), 'support': [{'id': 'w1'}], 'max_baseline': 0.90, 'min_baseline': 0.0}
    prep_zero_ok = mw.prepare(spec_zero_ok, lambda *a, **k: {'success': 0.0, 'scored': 4, 'rollouts': 4, 'results': []})
    assert prep_zero_ok['admitted'] is True

    # 2. Configured min_baseline=0.05 rejects 0% support in memetic_workspace.prepare
    spec_zero_drop = {'out': str(tmp_path / 'mw_zero_drop'), 'support': [{'id': 'w1'}], 'max_baseline': 0.90, 'min_baseline': 0.05}
    prep_zero_drop = mw.prepare(spec_zero_drop, lambda *a, **k: {'success': 0.0, 'scored': 4, 'rollouts': 4, 'results': []})
    assert prep_zero_drop['admitted'] is False

    # 3. Collector._memetic_prepared drops tasks where max(support, without) < min_baseline
    c_low, mdir_low = _dummy_memetic_collector(tmp_path / 'low', max_baseline=0.90, min_baseline=0.05)
    (mdir_low / 'prepared.json').write_text(json.dumps({'admitted': True, 'support_success': 0.02, 'resolved_fraction': 1.0}))
    (mdir_low / 'baselines.json').write_text(json.dumps({'none': {'success': 0.04}, 'default': None}))
    assert c_low._memetic_prepared(228, c_low.groups[228], mdir_low / 'prepared.json', require_baselines=True) is True
    assert 228 not in c_low.groups and not c_low.pending
    dropped = [json.loads(line) for line in capsys.readouterr().out.splitlines() if 'dropped' in line]
    assert dropped[-1]['reason'] == 'baseline below floor'

    # 4. Support foothold (0.25) with 0.0 query baseline passes min_baseline=0.05 (max(0.25, 0.0) >= 0.05, maximum headroom!)
    c_foot, mdir_foot = _dummy_memetic_collector(tmp_path / 'foothold', max_baseline=0.90, min_baseline=0.05)
    (mdir_foot / 'prepared.json').write_text(json.dumps({'admitted': True, 'support_success': 0.25, 'resolved_fraction': 1.0}))
    (mdir_foot / 'baselines.json').write_text(json.dumps({'none': {'success': 0.0}, 'default': None}))
    assert c_foot._memetic_prepared(228, c_foot.groups[228], mdir_foot / 'prepared.json', require_baselines=True) is True
    assert len(c_foot.pending) == 4

    # 5. _bind_memetic writes both max_baseline and min_baseline into memetic-spec.json
    c_bind = grpo.Collector.__new__(grpo.Collector)
    c_bind.args = SimpleNamespace(
        actor='http://127.0.0.1:8460', memetic_max_baseline=0.85, memetic_min_baseline=0.05,
        memetic_max_nested_workers=12, memetic_layout='staged', case_seconds=7200,
    )
    c_bind.runtime = tmp_path / 'ts-host'
    c_bind.work = tmp_path / 'work_bind'
    spec_in = tmp_path / 'orig-spec.json'
    spec_in.write_text(json.dumps({'schema': mw.SPEC_SCHEMA, 'support': [], 'query': []}))
    row = {'id': 'mem:1', 'semantics': {'world': {'kind': 'memetic', 'task': str(spec_in)}}}
    gdir = tmp_path / 'g_bind'
    gdir.mkdir()
    bound = c_bind._bind_memetic(row, gdir)
    written_spec = json.loads(Path(bound['semantics']['world']['task']).read_text())
    assert written_spec['max_baseline'] == pytest.approx(0.85)
    assert written_spec['min_baseline'] == pytest.approx(0.05)
