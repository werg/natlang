"""Unit tests for Stream C GRPO fixes:
1. True think vs post-think gradient budget split (--rl-post-think-share).
2. Per-corpus replay normalization and think-budget balancing on think-bearing replay corpora.
3. Memetic bounded-graded bypass, saturated baseline skipping (--memetic-max-baseline), and nested worker cap.
4. Extra-actor (Pop) slot unblocking, LoRA factor shipping, rl_endpoint provenance, and per-task call budgets.
5. Priority warmup (min-groups=2), saturated decision backward skipping, teacher leak telemetry, and vacuous-fact filter.
"""
import collections
import json
import math
import queue
import sys
import threading
import time
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
import torch

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / 'scripts/neuralese_data'))
import grpo  # noqa: E402
from natlang_neuralese.rl import jolt, memetic_workspace as mw, privileged_context as pc, task_rollouts  # noqa: E402


THINK_CLOSE = 999


def _make_chain(episode, segs_samples, *, role='student', advantage=1.0, weights=None, replay_corpus=None):
    segs = []
    pos = 4
    for idx, sample in enumerate(segs_samples):
        row = {'sample': np.asarray(sample, dtype=np.int32)}
        if weights is not None and weights[idx] is not None:
            row['weight'] = np.asarray(weights[idx], dtype=np.float32)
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
    if replay_corpus is not None:
        out['replay_corpus'] = replay_corpus
    return out


# --------------------------------------------------------------------------- 1. Think vs Post-Think Budget Split


def test_rl_post_think_share_cli_defaults_and_validation():
    parsed = grpo.build_parser().parse_args(['train', '--work', '/tmp/w', '--checkpoint', '/tmp/c'])
    assert parsed.rl_post_think_share == pytest.approx(0.50)
    assert grpo.check_rl_post_think_share(0.0) == 0.0
    assert grpo.check_rl_post_think_share(0.5) == pytest.approx(0.5)
    for bad in (-0.01, 1.0, 1.5, float('nan'), float('inf')):
        with pytest.raises(ValueError):
            grpo.check_rl_post_think_share(bad)


def test_rl_post_think_budget_split_1000_think_80_post_preserves_norm_and_grad_mass():
    # 1000 think tokens (999 + </think>) and 80 post-think tokens (total 1080)
    seg = [10] * 999 + [THINK_CLOSE] + [20] * 80
    chain = _make_chain(0, [seg], role='student', advantage=1.0)
    n_think, n_post = 1000, 80
    n_tok = n_think + n_post

    renorms = grpo.episode_think_renorms([chain], THINK_CLOSE, 0.20, rl_post_think_share=0.50)
    m_think, m_post = renorms[0]
    assert m_think == pytest.approx(0.50 * n_tok / n_think, rel=1e-6)  # 0.54
    assert m_post == pytest.approx(0.50 * n_tok / n_post, rel=1e-6)    # 6.75
    assert grpo.RL_THINK_MULT_MIN <= m_think <= grpo.RL_THINK_MULT_MAX
    assert grpo.RL_THINK_MULT_MIN <= m_post <= grpo.RL_THINK_MULT_MAX

    # Give think tokens higher uncertainty (1 - p_think = 0.30) vs post-think (1 - p_post = 0.12 -> 2.5x ratio)
    logp = torch.tensor([math.log(0.70)] * n_think + [math.log(0.88)] * n_post, dtype=torch.float32, requires_grad=True)
    w = torch.ones(n_tok, dtype=torch.float32)
    sums = collections.Counter()
    loss, pg_w, thinking, _ = grpo.chain_pg_kl_terms(
        chain, logp, logp, w, 1.0, 1.0 / n_tok,
        think_close=THINK_CLOSE, rl_think_weight=0.20, think_renorms=renorms, sums=sums,
    )
    loss.backward()

    # Raw PG weight: exact 50% post-think and exact total episode weight == n_tok
    raw_think = float(pg_w[thinking].sum().item())
    raw_post = float(pg_w[~thinking].sum().item())
    assert raw_think + raw_post == pytest.approx(float(n_tok), rel=1e-5)
    assert raw_post / (raw_think + raw_post) == pytest.approx(0.50, rel=1e-5)

    # Effective (1 - p) grad mass share on post-think: 0.12 / (0.30 + 0.12) ≈ 28.6% (in 25%-40% target band)
    mass_share_post = sums['mass_post_think'] / (sums['mass_think'] + sums['mass_post_think'])
    assert 0.25 <= mass_share_post <= 0.40


def test_rl_post_think_budget_split_clamps_one_token_reply_and_preserves_total_weight():
    seg = [10] * 999 + [THINK_CLOSE] + [20]  # 1000 think, 1 post-think
    chain = _make_chain(0, [seg], role='student', advantage=1.0)
    renorms = grpo.episode_think_renorms([chain], THINK_CLOSE, 0.20, rl_post_think_share=0.50)
    m_think, m_post = renorms[0]
    assert m_post == pytest.approx(grpo.RL_THINK_MULT_MAX, rel=1e-6)  # safely capped, never 500x
    assert grpo.RL_THINK_MULT_MIN <= m_think <= grpo.RL_THINK_MULT_MAX
    assert m_think * 1000 + m_post * 1 == pytest.approx(1001.0, rel=1e-6)

    # Opt-out rl_post_think_share=0.0 restores legacy scalar renorm; rl_think_weight=1.0 disables reweighting
    legacy = grpo.episode_think_renorms([chain], THINK_CLOSE, 0.20, rl_post_think_share=0.0)
    assert isinstance(legacy[0], float) and legacy[0] == pytest.approx(1001.0 / (0.20 * 1000 + 1.0))
    assert grpo.episode_think_renorms([chain], THINK_CLOSE, 1.0, rl_post_think_share=0.50) == {}


# --------------------------------------------------------------------------- 2. Replay Corpus Balance & Think Balancing


def test_replay_corpora_get_balanced_step_pg_weight_independent_of_student_unit_floor():
    # 2 student episodes (~15,000 tokens each), 1 short sd_teacher episode (500 tokens),
    # 2 operators replay units (300 tokens each, weight=0.05), 2 bp_v14 replay units (25,000 tokens each, weight=0.05),
    # plus 1 tiny 4-token replay corpus to verify corpus_unit_floor caps tiny corpora safely.
    episodes = {
        0: [14000, 12, 0],   # student
        1: [16000, 14, 0],   # student (mean student = 15,000)
        2: [500, 4, 0],      # sd_teacher (floored to student mean 15,000)
        3: [300, 2, 0],      # replay: operators
        4: [300, 2, 0],      # replay: operators
        5: [25000, 10, 0],   # replay: bp_v14
        6: [25000, 10, 0],   # replay: bp_v14
        7: [4, 1, 0],        # replay: tiny_degenerate
    }
    replay_corpus_of = {3: 'operators', 4: 'operators', 5: 'bp_v14', 6: 'bp_v14', 7: 'tiny'}
    scales = grpo.loss_scales(
        episodes, 'episode', 'call',
        floor_keys={2},
        replay_corpus_of=replay_corpus_of,
    )
    trained = len(episodes)

    # Total step PG weight for operators vs bp_v14 with equal weight=0.05 and equal units=2
    w_replay = 0.05
    pg_operators = sum(episodes[k][0] * scales[k][0] * w_replay for k in (3, 4))
    pg_bp_v14 = sum(episodes[k][0] * scales[k][0] * w_replay for k in (5, 6))
    assert pg_operators == pytest.approx(2 * w_replay / trained, rel=1e-6)
    assert pg_bp_v14 == pytest.approx(2 * w_replay / trained, rel=1e-6)
    assert pg_operators == pytest.approx(pg_bp_v14, rel=1e-6)

    # sd_teacher still floors to the student-only mean (15,000), unpolluted by replay lengths
    assert scales[2][0] == pytest.approx(1.0 / (15000.0 * trained), rel=1e-6)

    # Tiny 4-token corpus is capped at corpus_unit_floor (64.0) so per-token scale never explodes
    assert scales[7][0] == pytest.approx(1.0 / (grpo.REPLAY_CORPUS_MIN_UNIT_FLOOR * trained), rel=1e-6)


def test_think_bearing_replay_gets_think_balance_while_think_masked_replay_skips():
    # bp_v14 replay chain: 1000 think + 80 post-think (all active)
    bp_chain = _make_chain(0, [[10] * 999 + [THINK_CLOSE] + [20] * 80], role='replay', advantage=0.05,
                           replay_corpus='bp_v14')
    # operators replay chain: empty think masked to weight=0.0, only post-think active
    op_chain = _make_chain(1, [[THINK_CLOSE] + [20] * 30], role='replay', advantage=0.05,
                           weights=[[0.0] + [1.0] * 30], replay_corpus='operators')
    # think-only replay chain: 0 post-think tokens
    think_only = _make_chain(2, [[10] * 40], role='replay', advantage=0.05, replay_corpus='truncated')

    renorms = grpo.episode_think_renorms([bp_chain, op_chain, think_only], THINK_CLOSE, 0.20, rl_post_think_share=0.50)
    assert 0 in renorms and 1 not in renorms and 2 not in renorms

    # bp_v14 gets 50% raw PG weight on post-think tokens
    lp_bp = torch.full((1080,), -0.5, dtype=torch.float32)
    _, pg_bp, thinking_bp, _ = grpo.chain_pg_kl_terms(
        bp_chain, lp_bp, lp_bp, torch.ones(1080), 0.05, 1.0 / 1080.0,
        think_close=THINK_CLOSE, rl_think_weight=0.20, think_renorms=renorms,
    )
    assert float(pg_bp[~thinking_bp].sum().item()) / float(pg_bp.sum().item()) == pytest.approx(0.50, rel=1e-5)

    # operators (0 active think) and think_only (0 post-think) get untouched 1.0 multipliers
    for ch, n in ((op_chain, 31), (think_only, 40)):
        lp = torch.full((n,), -0.5, dtype=torch.float32)
        _, pg_w, _, _ = grpo.chain_pg_kl_terms(
            ch, lp, lp, torch.ones(n), 0.05, 1.0 / n,
            think_close=THINK_CLOSE, rl_think_weight=0.20, think_renorms=renorms,
        )
        assert torch.allclose(pg_w, torch.ones(n))


# --------------------------------------------------------------------------- 3. Memetic Fixes


def test_memetic_bypasses_bounded_graded_so_winner_beats_anchor_with_positive_advantage(tmp_path):
    rows = [
        {'task_id': 'mem:1', 'outcome': 'memetic_scored',
         'reward': {'quality': 0.775, 'graded': 0.775, 'memetic': {'anchor': 0.50, 'query_success': 0.80, 'without': 0.50, 'committed': True}},
         'turns': []},
        {'task_id': 'mem:1', 'outcome': 'memetic_scored',
         'reward': {'quality': 0.45, 'graded': 0.45, 'memetic': {'anchor': 0.50, 'query_success': 0.475, 'without': 0.50, 'committed': True}},
         'turns': []},
        {'task_id': 'mem:1', 'outcome': 'memetic_scored',
         'reward': {'quality': 0.40, 'graded': 0.40, 'memetic': {'anchor': 0.50, 'query_success': 0.425, 'without': 0.50, 'committed': True}},
         'turns': []},
    ]
    (tmp_path / 'rollouts.jsonl').write_text(''.join(json.dumps(r) + '\n' for r in rows))
    collector = SimpleNamespace(
        args=SimpleNamespace(top_p=1.0, reward='bounded-graded', concise_pass_bonus=0.05, budget_exhaustion_penalty=0.10),
        groups={0: {'dir': tmp_path, 'task_id': 'mem:1', 'versions': [0, 0, 0]}},
        states=None, generated=0, episodes=0,
    )
    stats = collections.Counter()
    _, episodes, _ = grpo.load_group(collector, 0, stats)
    assert [e['reward'] for e in episodes] == pytest.approx([0.775, 0.45, 0.40])
    advs = grpo.episode_advantages(episodes, stats)
    assert advs is not None
    assert advs[0] > 0.0   # winning memetic rollout beats anchor=0.50 -> POSITIVE advantage!
    assert advs[1] < 0.0 and advs[2] < 0.0


def test_memetic_skips_saturated_baselines_and_caps_nested_worker_fanout(tmp_path, capsys):
    # 1. memetic_workspace.prepare rejects support_success >= max_baseline (including 1.0 and 0.90)
    spec_high = {'out': str(tmp_path / 'm_high'), 'support': [{'id': 'w1'}], 'max_baseline': 0.90}
    prep_10 = mw.prepare(spec_high, lambda *a, **k: {'success': 1.0, 'scored': 4, 'rollouts': 4, 'results': []})
    assert prep_10['admitted'] is False

    spec_90 = {'out': str(tmp_path / 'm_90'), 'support': [{'id': 'w1'}], 'max_baseline': 0.90}
    prep_90 = mw.prepare(spec_90, lambda *a, **k: {'success': 0.90, 'scored': 10, 'rollouts': 10, 'results': []})
    assert prep_90['admitted'] is False

    spec_75 = {'out': str(tmp_path / 'm_75'), 'support': [{'id': 'w1'}], 'max_baseline': 0.90}
    prep_75 = mw.prepare(spec_75, lambda *a, **k: {'success': 0.75, 'scored': 4, 'rollouts': 4, 'results': []})
    assert prep_75['admitted'] is True

    # 2. Collector._memetic_prepared also drops a prepared.json with without=1.0 even if admitted=True
    c = grpo.Collector.__new__(grpo.Collector)
    c.args = SimpleNamespace(memetic_max_baseline=0.90)
    c.lock, c.pending, c.outstanding = threading.Lock(), collections.deque(), 1
    gdir = tmp_path / 'g1'
    (gdir / 'memetic').mkdir(parents=True)
    c.groups = {1: {'dir': gdir, 'task_id': 'mem:sat', 'created': time.time(), 'held_back': [{'key': 's0'}]}}
    p = gdir / 'memetic' / 'prepared.json'
    p.write_text(json.dumps({'admitted': True, 'without': 1.0, 'support_success': 1.0, 'resolved_fraction': 1.0}))
    assert c._memetic_prepared(1, c.groups[1], p) is True
    assert 1 not in c.groups and c.outstanding == 0 and not c.pending
    dropped = [json.loads(line) for line in capsys.readouterr().out.splitlines() if 'dropped' in line]
    assert dropped[-1]['reason'] == 'baseline saturated'

    # 3. CLI default --memetic-max-nested-workers == 12 and caps concurrent nested runs
    parsed = grpo.build_parser().parse_args(['train', '--work', '/tmp/w', '--checkpoint', '/tmp/c'])
    assert parsed.memetic_max_baseline == pytest.approx(0.90)
    assert parsed.memetic_max_nested_workers == 12
    spec_capped = mw.bind_layout(
        {'budget': {'evaluations': 2}, 'eval': {'case_seconds': 900, 'workers': 56, 'samples': 4}},
        episode_seconds=7200, layout='staged', max_nested_workers=12,
    )
    assert spec_capped['eval']['workers'] == 12


# --------------------------------------------------------------------------- 4. Pop Unblock, Factors, Provenance, Budget


def test_extra_actor_slots_never_freeze_on_learner_phase_or_nested_runs_and_respect_staleness():
    c = grpo.Collector.__new__(grpo.Collector)
    c.args = SimpleNamespace(actor='http://primary:8460', max_staleness=2, memetic_nested_slots=True)
    c.actor_endpoints = [('http://primary:8460', 64), ('http://extra-worker:8460', 32)]
    c.memetic_rows = [{'id': 'm1'}]
    c.nested_seen = (time.time(), 20)   # 20 nested runs in flight on primary
    c.active_slots = 96
    c.version = 5
    c.actor_versions = {'http://extra-worker:8460': 5}
    c.learner_active = False

    # During collection with 20 nested runs: primary slots 0..43 open, 44..63 throttled; ALL extra slots 64..95 open!
    assert not c._slot_throttled(0) and not c._slot_throttled(43)
    assert c._slot_throttled(44) and c._slot_throttled(63)
    assert all(not c._slot_throttled(i) for i in range(64, 96))

    # During DGX learner phase (active_slots=0, learner_active=True): ALL primary slots throttled, ALL extra slots open!
    c.active_slots = 0
    c.learner_active = True
    assert all(c._slot_throttled(i) for i in range(0, 64))
    assert all(not c._slot_throttled(i) for i in range(64, 96))

    # Staleness respect during learner phase (target_version = 6, max_staleness = 2):
    # lag 0 (v=5) and lag 1 (v=4) stay runnable; lag 2 (v=3 -> would become staleness 3 > 2) pauses!
    c.actor_versions['http://extra-worker:8460'] = 5
    assert not c.actor_lagging('http://extra-worker:8460')
    c.actor_versions['http://extra-worker:8460'] = 4
    assert not c.actor_lagging('http://extra-worker:8460')
    c.actor_versions['http://extra-worker:8460'] = 3
    assert c.actor_lagging('http://extra-worker:8460')


def test_weight_sync_publish_extra_ships_factors_and_falls_back_to_export_dir(tmp_path, monkeypatch):
    import pop_rl_actor
    sync = grpo.WeightSync.__new__(grpo.WeightSync)
    served = []
    sync.extra_actors = [{'front': 'http://extra-worker:8460', 'sglang': 'http://127.0.0.1:9460',
                          'host': 'extra-worker', 'profile': 'pop'}]
    sync.on_actor = lambda front, version: served.append((front, version))

    fdir = tmp_path / 'factors'
    fdir.mkdir()
    (fdir / 'policy_manifest.json').write_text(json.dumps({'base_checkpoint_sha256': 'a' * 64}))
    target = {'dir': str(tmp_path / 'slot-a'), 'version': 4, 'policy_id': 'p4',
              'weights_sha256': 'w4', 'tensor_identity': {'t': 1}, 'factors_dir': str(fdir)}

    calls = []
    monkeypatch.setattr(pop_rl_actor, 'rebind_actor', lambda **kw: calls.append(kw) or {'export_dir': '/r/hf'})
    timing = {}
    sync._publish_extra(target, timing)
    assert len(calls) == 1
    assert calls[0]['factors_dir'] == str(fdir) and 'base_checkpoint' not in calls[0]
    assert timing['extra_actors']['http://extra-worker:8460']['transport'] == 'factors'
    assert served == [('http://extra-worker:8460', 4)]

    # Fallback to full export_dir if factor merge fails
    calls.clear()
    def flaky_rebind(**kw):
        calls.append(kw)
        if kw.get('factors_dir'):
            raise RuntimeError('base missing on remote')
        return {'export_dir': '/r/hf-full'}
    monkeypatch.setattr(pop_rl_actor, 'rebind_actor', flaky_rebind)
    timing2 = {}
    sync._publish_extra(target, timing2)
    assert len(calls) == 2 and calls[0].get('factors_dir') == str(fdir) and calls[1].get('factors_dir') is None
    assert timing2['extra_actors']['http://extra-worker:8460']['ok'] is True
    assert timing2['extra_actors']['http://extra-worker:8460']['transport'] == 'export_dir_fallback'


def test_task_rollouts_stamps_actual_worker_endpoint_and_honors_episode_model_calls(tmp_path, monkeypatch):
    case = {
        'id': 'oolong_chunk_decision:test-68',
        'family': 'oolong_chunk_decision',
        'split': 'train',
        'source_ids': ['oolong:test-68'],
        'source_groups': ['oolong:group-68'],
        'source_revisions': ['rev1'],
        'semantics': {
            'root': 'main.nl',
            'files': {'main.nl': 'Return ok.'},
            'inputs': {},
            'expected': 'ok',
            'episode_model_calls': 144,
        },
    }
    cases_path = tmp_path / 'cases.jsonl'
    cases_path.write_text(json.dumps(case) + '\n')
    out = tmp_path / 'g000001'
    task_rollouts.prepare(SimpleNamespace(
        cases=cases_path, out=out, rows=1, offset=0, group=2, temperature=1.0,
        case_seconds=600, max_model_requests=40, max_turns=128, seed_base=1,
        root_mode='student', match_seeds_from=None, policy_checkpoint_sha256='c' * 64,
    ))
    entries = [json.loads(line) for line in (out / 'queue.jsonl').read_text().splitlines()]
    # Per-task scaled episode_model_calls (144) overrides flat default 40!
    assert [e['max_model_requests'] for e in entries] == [144, 144]

    # Opt-out via NATLANG_CASE_MODEL_CALLS=0 keeps flat 40
    monkeypatch.setenv('NATLANG_CASE_MODEL_CALLS', '0')
    assert task_rollouts.case_model_request_budget(case, 40) == 40
    monkeypatch.delenv('NATLANG_CASE_MODEL_CALLS')
    assert task_rollouts.case_model_request_budget(case, 40) == 144

    # Stamp hardcoded primary in queue.jsonl, but write actual remote endpoint in workers/*.done.json & *.queue.jsonl
    for e in entries:
        e['rl_endpoint'] = 'http://primary:8460'
    (out / 'queue.jsonl').write_text(''.join(json.dumps(e) + '\n' for e in entries))
    workers = out / 'workers'
    workers.mkdir()
    (workers / f"{entries[0]['key']}.done.json").write_text(json.dumps({'endpoint': 'http://extra-worker:8460'}) + '\n')
    (workers / f"{entries[1]['key']}.queue.jsonl").write_text(json.dumps({'rl_endpoint': 'http://extra-worker-2:8460'}) + '\n')
    (out / 'journal.jsonl').write_text('')
    task_rollouts.score(out, out / 'rollouts.jsonl', neuralese_bonus=0.0, efficiency_weight=0.0)
    rollouts = [json.loads(line) for line in (out / 'rollouts.jsonl').read_text().splitlines()]
    assert [r['policy']['endpoint'] for r in rollouts] == ['http://extra-worker:8460', 'http://extra-worker-2:8460']


# --------------------------------------------------------------------------- 5. Warmup, Saturated Decisions, Teacher


def test_priority_adaptive_warmup_defaults_to_2_and_decision_saturated_skip():
    tracker = grpo.PriorityFamilyTracker()
    assert tracker.min_groups == 2
    assert tracker.record('fam_a', 8, 8, False, group_key='g0') is None
    assert tracker.family_info('fam_a')['status'] == 'warmup'
    ev = tracker.record('fam_a', 8, 8, False, group_key='g1')
    assert ev is not None and ev['status'] == 'saturated' and ev['weight'] == pytest.approx(0.1)

    # Saturated decision: 1 - pi < 1e-3 AND |log_pi_ref - log_pi| < 1e-2
    logpi_sat = math.log(0.9995)
    assert grpo.decision_is_saturated(logpi_sat, math.log(0.9992)) is True
    assert grpo.decision_is_saturated(logpi_sat, None) is True
    # Not saturated if 1 - pi >= 1e-3
    assert grpo.decision_is_saturated(math.log(0.99), math.log(0.99)) is False
    # Not saturated if KL drift >= 1e-2
    assert grpo.decision_is_saturated(logpi_sat, logpi_sat - 0.05) is False
    # Not saturated if chosen-option token KL drifted >= 1e-2
    assert grpo.decision_is_saturated(logpi_sat, logpi_sat, token_d=torch.tensor([0.001, 0.02])) is False
    assert grpo.decision_is_saturated(logpi_sat, logpi_sat, token_d=torch.tensor([0.001, -0.005])) is True


def test_leaked_teacher_attempts_counted_in_teacher_telemetry_and_vacuous_facts_skipped(tmp_path):
    # 1. Leaked teacher attempts are counted in teacher.episodes, teacher.leaked, and teacher.groups
    guide = 'Open evidence.json first, then compare each cohort separately before you decide the verdict.'
    leaked_teacher = {
        'task_id': 't1', 'jolt_role': 'teacher', 'reward': {'quality': 1.0}, 'outcome': 'task_success',
        'turns': [
            {'messages': [], 'target': {'tool_calls': [{'function': {'name': 'return_result', 'arguments': json.dumps(
                {'status': 'success', 'value': guide})}}]}, 'sampling': {'guidance_policy': {'function': 'writeGuidance'}}},
            {'messages': [{'role': 'user', 'content': 'Judge.'}],
             'target': {'reasoning_content': 'Per the guidance: compare each cohort separately before you decide.'},
             'sampling': {'prompt': [{'kind': 'tokens', 'token_ids': [1, 2]}]}},
        ],
    }
    student_fail = {'task_id': 't1', 'jolt_role': 'student', 'reward': {'quality': 0.0}, 'outcome': 'semantic_mismatch', 'turns': []}
    d = tmp_path / 'g_leak'
    d.mkdir()
    (d / 'rollouts.jsonl').write_text(''.join(json.dumps(r) + '\n' for r in [student_fail, student_fail, leaked_teacher, leaked_teacher]))
    collector = SimpleNamespace(
        args=SimpleNamespace(top_p=1.0, reward='bounded-graded', guidance_leaks='drop', base=None, teacher_attempts=2),
        groups={0: {'dir': d, 'task_id': 't1', 'versions': [0] * 4}},
        states=None, generated=0, episodes=0,
    )
    stats = collections.Counter()
    _, episodes, _ = grpo.load_group(collector, 0, stats)
    assert len(episodes) == 2   # leaked teachers did not enter training episodes
    grpo.episode_advantages(episodes, stats)
    tel = grpo.restore_telemetry(stats, SimpleNamespace(teacher_attempts=2, sd_weight=0.0))
    assert tel['teacher']['groups'] == 1
    assert tel['teacher']['episodes'] == 2
    assert tel['teacher']['leaked'] == 2
    assert tel['teacher']['episodes_trained'] == 0

    # 2. Vacuous withheld-fact shells (only return_result, failures=0, minimum_sequence=['return_result']) are skipped
    class _Custody:
        def check(self, case):
            return {'schema': 'natlang.world-custody/1', 'split': 'train', 'case_id': case['id']}

    vacuous_case = {
        'id': 'vac:1', 'family': 'f', 'split': 'train',
        'semantics': {'root': 'r.nl', 'files': {}, 'expected': 42},
        'curriculum': {
            'reference': {'root': [['return_result', {'status': 'success', 'value': 42}]], 'failures': 0},
            'minimum_sequence': ['return_result'],
        },
    }
    _, v_facts = pc.case_facts(vacuous_case, custody=_Custody(), answers='withhold')
    assert not any(f.kind == 'reference_solution' for f in v_facts)
    assert jolt.actionable_teacher_facts(jolt.kept_facts(v_facts, jolt.teacher_fact_kinds())) == ()

    # teacher_entries skips vacuous tasks instead of launching teacher attempts
    tdir = tmp_path / 't_vac'
    tdir.mkdir()
    (tdir / 'packet.jsonl').write_text(json.dumps(vacuous_case) + '\n')
    (tdir / 'config.json').write_text(json.dumps({'temperature': 1.0}))
    student_entries = [{'key': 's7-task-000-00', 'index': 0, 'group': 0, 'sample': 0, 'seed': 1, 'count': 1,
                        'task_id': 'vac:1', 'jobs': str(tdir / 'j'), 'output': str(tdir / 'r.jsonl')}]
    student_rows = [{'task_id': 'vac:1', 'group': 0, 'sample': 0, 'reward': {'quality': 0.0}}]
    res_vac = jolt.teacher_entries(
        student_entries, student_rows, cases=tdir / 'packet.jsonl', config=tdir / 'config.json',
        out=tdir, attempts=2, seed_base=100, custody=_Custody(), fact_kinds=jolt.teacher_fact_kinds(),
        answers='withhold',
    )
    assert res_vac['entries'] == []

    # Actionable procedure steps (non-return_result) still launch teacher attempts
    real_case = {
        'id': 'real:1', 'family': 'f', 'split': 'train',
        'semantics': {'root': 'r.nl', 'files': {}, 'expected': 42},
        'curriculum': {'reference': {'root': [['eval', {'code': 'readData()'}], ['return_result', {'status': 'success', 'value': 42}]]}},
    }
    (tdir / 'packet2.jsonl').write_text(json.dumps(real_case) + '\n')
    student_entries2 = [{**student_entries[0], 'task_id': 'real:1'}]
    student_rows2 = [{**student_rows[0], 'task_id': 'real:1'}]
    res_real = jolt.teacher_entries(
        student_entries2, student_rows2, cases=tdir / 'packet2.jsonl', config=tdir / 'config.json',
        out=tdir, attempts=2, seed_base=100, custody=_Custody(), fact_kinds=jolt.teacher_fact_kinds(),
        answers='withhold',
    )
    assert len(res_real['entries']) == 2


def test_remote_pop_repo_ignores_local_dgx_pin(monkeypatch):
    import pop_rl_actor
    monkeypatch.delenv('NATLANG_POP_REPO', raising=False)
    monkeypatch.setenv('NATLANG_REPO', '/tmp/local-pinned-checkout-abc123')
    monkeypatch.setattr(pop_rl_actor, 'path_profile', lambda: {'repo': '/srv/canonical/natlang'})
    assert pop_rl_actor._remote_pop_repo() == '/srv/canonical/natlang'

    monkeypatch.setenv('NATLANG_POP_REPO', '/srv/pop-override/natlang')
    assert pop_rl_actor._remote_pop_repo() == '/srv/pop-override/natlang'

