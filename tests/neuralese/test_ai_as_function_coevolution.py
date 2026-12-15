"""Comprehensive tests for AI-as-Function co-evolution infrastructure:
  - TransactionalKBOverlay & KBOverlayHTTPServer (copy-on-write, dual-view, writer compatibility, re-encode)
  - Two-layer workflow reward rubric (business invariants, critical-violation dominance, incumbent anchor,
    split joint credit weights, competing-implementation rank calibration, 2x2 generation gate)
  - 4-way split hygiene, 5 admission gates, and latency tiering
  - Stage 2 two-pass segmented teacher-likelihood RL (history sanitization, repair-turn masking,
    anti-echo penalty, spread filtering, exact masked Tinker two-pass update)
  - Stage 3 mixed joint/heterogeneous scheduling & scalar-only PortabilityGapTracker
"""
from __future__ import annotations

import json
from pathlib import Path
import sys
import urllib.request

import pytest

REPO = Path(__file__).resolve().parents[2]
for _p in (str(REPO / 'training' / 'neuralese'), str(REPO / 'scripts'), str(REPO / 'scripts' / 'neuralese_data')):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from natlang_neuralese.rl.tinker_rubrics import PortabilityGapTracker
from natlang_neuralese.rl.workflow_rubric import (
    CRITICAL_VIOLATION_REWARD,
    CaseResult,
    EvalCellMetrics,
    aggregate_cluster_f1,
    aggregate_cost_weighted_utility,
    aggregate_exact_pass_rate,
    aggregate_pooled_macro_f1,
    check_rubric_rank_agreement,
    compute_split_joint_credit_weights,
    evaluate_2x2_generation_gate,
    score_workflow_executor_case,
    score_workflow_supervisor_batch,
    validate_business_aggregator_invariants,
)
from ai_as_function_admission import (
    check_split_hygiene,
    classify_latency_tier,
    evaluate_workflow_admission,
)
from tinker_segmented_distill import (
    build_two_pass_masked_arrays,
    extract_segments_from_trajectory,
    filter_and_normalize_thought_group,
    ngram_echo_overlap,
    run_two_pass_tinker_step,
    score_sampled_thought,
)
from tinker_rl_loop import select_joint_selfplay_mode


# --------------------------------------------------------------------------- 1. Two-Layer Reward Contract & Calibration


def test_business_aggregators_and_invariant_validator():
    perfect = [
        CaseResult(case_id='c1', group='g1', passed=True, expected_label='pos', predicted_label='pos', tokens=100),
        CaseResult(case_id='c2', group='g2', passed=True, expected_label='neg', predicted_label='neg', tokens=120),
    ]
    dummy = [
        CaseResult(case_id='c1', group='g1', passed=False, expected_label='pos', predicted_label='neg'),
        CaseResult(case_id='c2', group='g2', passed=False, expected_label='neg', predicted_label='pos'),
    ]
    partial = [
        CaseResult(case_id='c1', group='g1', passed=True, expected_label='pos', predicted_label='pos'),
        CaseResult(case_id='c2', group='g2', passed=False, expected_label='neg', predicted_label='pos'),
    ]
    for agg in (aggregate_exact_pass_rate, aggregate_pooled_macro_f1, aggregate_cost_weighted_utility, aggregate_cluster_f1):
        res = validate_business_aggregator_invariants(
            agg,
            perfect_cases=perfect,
            dummy_cases=dummy,
            monotonic_pairs=[(dummy, partial), (partial, perfect)],
            minibatch_slices=[[perfect[0]], partial],
        )
        assert res['ok'], f'{agg.__name__} failed invariants: {res["errors"]}'

    # An aggregator that leaks token cost must be rejected by the invariant validator!
    def leaky_agg(cases):
        base = aggregate_exact_pass_rate(cases)
        pen = sum(c.tokens for c in cases) * 1e-6
        from natlang_neuralese.rl.workflow_rubric import BusinessScore
        return BusinessScore(score=max(0.0, base.score - pen), exact_pass_rate=base.exact_pass_rate, metric_name='leaky')

    bad = validate_business_aggregator_invariants(leaky_agg, perfect_cases=perfect, dummy_cases=dummy)
    assert not bad['ok']
    assert any('leaked cost/latency' in e for e in bad['errors'])


def test_supervisor_reward_critical_dominance_and_incumbent_anchor():
    # Program B gets 19/20 right but causes 1 critical duplicate payment -> disqualified strictly below eligible attempts!
    cases_b = [CaseResult(case_id=f'c{i}', group=f'g{i}', passed=True) for i in range(19)] + [
        CaseResult(case_id='c19', group='g19', passed=False, critical_violation=True, critical_reason='duplicate_payment')
    ]
    rep_b = score_workflow_supervisor_batch(cases_b, serving_cost_multiplier=0.5, incumbent_score=0.80)
    assert rep_b.disqualified_critical is True
    assert rep_b.eligible is False
    assert rep_b.cost_bonus == 0.0
    assert rep_b.incumbent_bonus == 0.0
    assert rep_b.reward == CRITICAL_VIOLATION_REWARD

    # Program A gets 18/20 right, 1 silent failure, 1 timeout -> eligible, beats B strictly.
    cases_a = (
        [CaseResult(case_id=f'c{i}', group=f'g{i}', passed=True) for i in range(18)]
        + [CaseResult(case_id='c18', group='g18', passed=False, silent_failure=True)]
        + [CaseResult(case_id='c19', group='g19', passed=False, timed_out=True)]
    )
    rep_a = score_workflow_supervisor_batch(
        cases_a,
        serving_cost_multiplier=0.6,
        incumbent_score=0.85,
        incumbent_cost_multiplier=1.0,
    )
    assert rep_a.eligible is True
    assert rep_a.reward > rep_b.reward
    assert rep_a.incumbent_bonus > 0.0  # beats incumbent 0.85 with 0.90 and silent_rate=0.05
    assert rep_a.cost_bonus > 0.0

    # Per-record executor reward
    assert score_workflow_executor_case(cases_a[0]) == 1.0
    assert score_workflow_executor_case(cases_b[-1]) == CRITICAL_VIOLATION_REWARD
    assert score_workflow_executor_case(cases_a[0], app_compiled=False) == 0.0


def test_split_joint_credit_weights_exact_50_50_balance():
    sup_w, exec_w = compute_split_joint_credit_weights([300, 200], [500, 500, 500, 500], target_supervisor_share=0.5)
    sup_mass = sup_w * 500
    exec_mass = exec_w * 2000
    assert abs(sup_mass - exec_mass) < 1e-6


def test_competing_implementation_rank_calibration_and_held_out_check():
    scores = {
        'strong_ref': 0.92,
        'strong_alt': 0.91,
        'flawed': 0.72,
        'shortcut': 0.40,
        'critical_bug': -0.25,
        'held_good': 0.88,
        'held_weak': 0.50,
    }
    tiers = {
        'strong_ref': 4,
        'strong_alt': 4,  # justified tie
        'held_good': 3,
        'flawed': 2,
        'held_weak': 1,
        'shortcut': 1,
        'critical_bug': 0,
    }
    ok = check_rubric_rank_agreement(
        scores,
        tiers,
        rubric_critical={'critical_bug': True},
        blinded_critical={'critical_bug': True},
        held_out_names=['held_good', 'held_weak'],
    )
    assert ok['passed'] is True
    assert ok['all']['kendallTau'] == 1.0
    assert ok['heldOutInversions'] == []

    # Introduce an inversion on a held-out contender -> must fail!
    bad_scores = dict(scores, held_good=0.60)
    bad = check_rubric_rank_agreement(bad_scores, tiers, held_out_names=['held_good', 'held_weak'])
    assert bad['passed'] is False
    assert len(bad['heldOutInversions']) >= 1


def test_2x2_generation_gate_catches_masked_executor_regression():
    # Supervisor improved +0.10 while executor regressed -0.04 on fixed codebases -> combined looks +0.06,
    # but 2x2 gate MUST reject executor promotion and flag masked regression!
    report = evaluate_2x2_generation_gate(
        old_sup_old_exec=EvalCellMetrics(score=0.70, silent_failure_rate=0.05),
        old_sup_new_exec=EvalCellMetrics(score=0.66, silent_failure_rate=0.05),
        new_sup_old_exec=EvalCellMetrics(score=0.80, silent_failure_rate=0.04),
        new_sup_new_exec=EvalCellMetrics(score=0.76, silent_failure_rate=0.04),
        held_v3_delta=0.01, fixed_frontier_apps_delta=0.01,
        executor_lift_ci_low=-0.06, supervisor_lift_ci_low=0.05,
    )
    assert report['promoteSupervisor'] is True
    assert report['promoteExecutor'] is False
    assert report['executorMaskedRegressionDetected'] is True


# --------------------------------------------------------------------------- 2. Admission, Splits & Latency Tiering


def test_4way_split_hygiene_and_latency_tier_not_rejecting_heavy_apps(monkeypatch):
    from natlang_neuralese.rl import held_eval
    from ai_as_function_admission import TRAIN_MINIMUMS
    monkeypatch.setattr(held_eval, 'held_manifests', lambda: [('held-eval', 'fixture')])
    monkeypatch.setattr(held_eval, 'training_exclusion_ids', lambda cases: set())
    splits = {
        name: [{'id': f'{name}{i}', 'source_group': f'{name}-g{i}', 'text': f'{name} {i}'}
               for i in range(count)]
        for name, count in TRAIN_MINIMUMS.items()
    }
    # Heavy stateful app taking 45s MUST still be admitted with latencyTier='heavy'!
    admitted = evaluate_workflow_admission(
        workflow_id='stateful-tracker',
        splits=splits,
        oracle_deterministic=True,
        dummy_score=0.05,
        heuristic_score=0.35,
        minimal_local_score=0.52,
        frontier_val_score=0.88,
        val_batch_seconds=45.0,
        rubric_calibration_passed=True,
    )
    assert admitted['admitted'] is True
    assert admitted['latencyTier'] == 'heavy'
    assert classify_latency_tier(8.0) == 'fast'
    assert classify_latency_tier(20.0) == 'standard'

    # Cross-split source-group leakage must fail!
    leaky = dict(splits, ctrl_val_pool=[{'id': 'v0', 'source_group': 'dev_pool-g0', 'text': 'distinct text'}])
    hyg = check_split_hygiene(leaky)
    assert hyg['ok'] is False
    assert any('source_group overlap' in e for e in hyg['errors'])


# --------------------------------------------------------------------------- 3. Stage 2 Segmented Distillation & Stage 3 Joint Mode


def test_stage2_segmented_distill_repair_masking_anti_echo_and_two_pass():
    episode = {
        'episode_id': 'ep-1',
        'workflow_id': 'wf-1',
        'episode_val_score': 0.90,
        'messages': [
            {'role': 'system', 'content': 'Build app'},
            {'role': 'user', 'content': 'Solve invoice triage'},
            {
                'role': 'assistant',
                'reasoning_content': 'FRONTIER SECRET THOUGHT THAT MUST BE STRIPPED',
                'content': '<think>also strip this</think>Writing broken file',
                'tool_calls': [{'id': '1', 'function': {'name': 'write_file', 'arguments': '{"path":"a.ts"}'}}],
            },
            {'role': 'tool', 'content': '{"ok": false, "error": "TS2304 syntax error"}'},
            {
                'role': 'assistant',
                'reasoning_content': 'Now fix the syntax error',
                'content': 'Fixing a.ts',
                'tool_calls': [{'id': '2', 'function': {'name': 'edit_file', 'arguments': '{"path":"a.ts"}'}}],
            },
            {'role': 'tool', 'content': '{"ok": true}'},
        ],
    }
    segs = extract_segments_from_trajectory(episode, min_val_score=0.5)
    assert len(segs) == 2
    # Turn 0 triggered TS2304 -> masked from action-NLL, kept in Turn 1's h_t!
    assert segs[0].include_action_nll is False
    assert segs[1].include_action_nll is True
    assert segs[1].is_repair_turn is True
    # Frontier reasoning completely stripped from h_t!
    hist_blob = json.dumps(segs[1].history_messages)
    assert 'FRONTIER SECRET THOUGHT' not in hist_blob
    assert 'also strip this' not in hist_blob
    assert 'TS2304' in hist_blob

    # Anti-echo penalty punishes copying action verbatim into <think>
    action_txt = 'write_file path invoice_triage.ts export async function triageInvoice return verdict'
    good_thought = score_sampled_thought(
        thought_tokens=[10, 11, 12],
        thought_logprobs=[-0.5, -0.4, -0.3],
        thought_text='Need to separate arithmetic check from semantic note check.',
        action_token_logprobs=[-0.4, -0.3, -0.4, -0.3, -0.4, -0.3, -0.4, -0.3],
        action_text=action_txt,
    )
    echo_thought = score_sampled_thought(
        thought_tokens=[20, 21, 22],
        thought_logprobs=[-0.5, -0.4, -0.3],
        thought_text=action_txt,
        action_token_logprobs=[-0.1, -0.1, -0.1, -0.1, -0.1, -0.1, -0.1, -0.1],
        action_text=action_txt,
    )
    assert ngram_echo_overlap(echo_thought.thought_text, action_txt) > 0.9
    assert good_thought.reward > echo_thought.reward

    advs, kept = filter_and_normalize_thought_group([good_thought, echo_thought], action_token_count=12)
    assert kept is True
    assert advs[0] > 0.0 and advs[1] < 0.0

    # Two-pass masked arrays: GSPO nonzero ONLY on think; CE nonzero ONLY on action!
    gspo_specs, ce_specs = build_two_pass_masked_arrays(
        prompt_ids=[1, 2, 3, 4],
        scored_thoughts=[good_thought, echo_thought],
        advantages=advs,
        action_ids=[50, 51, 52, 53],
        include_action_nll=True,
        top_k_em=1,
        action_nll_weight=0.4,
        is_repair_turn=True,
    )
    assert len(gspo_specs) == 2 and len(ce_specs) == 1
    assert gspo_specs[0]['advantages'][:3] == [0.0, 0.0, 0.0]
    assert gspo_specs[0]['sequence_ratio_mask'] == [0, 0, 0, 1, 1, 1]
    assert all(a != 0.0 for a in gspo_specs[0]['advantages'][3:])
    assert ce_specs[0]['weights'][:6] == [0.0] * 6  # 4 prompt + 3 thought - 1 shift = 6 zero weights
    assert all(w > 0.0 for w in ce_specs[0]['weights'][6:])

    # Verify two-pass Tinker runner calls forward_backward(gspo) + forward_backward(cross_entropy) before optim_step!
    calls = []

    class _Fut:
        def __init__(self, metrics=None):
            self._m = metrics or {}

        def result(self):
            return type('R', (), {'metrics': self._m})()

    class _FakeTC:
        def forward_backward(self, datums, loss_fn):
            calls.append(('fb', loss_fn, len(datums)))
            return _Fut({'loss': 0.5})

        def optim_step(self, params):
            calls.append(('optim', params.learning_rate))
            return _Fut()

    class _FakeTinker:
        class AdamParams:
            def __init__(self, learning_rate, grad_clip_norm):
                self.learning_rate = learning_rate
                self.grad_clip_norm = grad_clip_norm

    res = run_two_pass_tinker_step(_FakeTC(), ['g1'], ['c1'], tinker_mod=_FakeTinker)
    assert res['updated'] is True
    assert calls == [('fb', 'gspo', 1), ('fb', 'cross_entropy', 1), ('optim', 5e-5)]


def test_stage3_mixed_joint_schedule_and_scalar_portability_gap_tracker():
    # Legacy default (ratio=0.0): delegation_steering delegates to worker, program_authoring stays on Inkling.
    assert select_joint_selfplay_mode('g1', joint_selfplay_ratio=0.0, has_worker_endpoint=True, rubric_kind='delegation_steering') is False
    # Mixed 50/50 mode yields both joint and heterogeneous groups deterministically.
    modes = {
        select_joint_selfplay_mode(f's0001-t{i:02d}', joint_selfplay_ratio=0.5, has_worker_endpoint=True, rubric_kind='program_authoring')
        for i in range(20)
    }
    assert modes == {True, False}

    tracker = PortabilityGapTracker()
    entry = tracker.record_scalar_gap(
        workflow_id='wf-invoice',
        app_digest='abc123',
        inkling_score=0.90,
        lfm3_score=0.62,
        cases_evaluated=20,
    )
    assert entry['distillation_source_split'] == 'student_train_only'
    assert 'case_ids' not in entry
    assert tracker.top_gap_apps(limit=1)[0]['app_digest'] == 'abc123'


# --------------------------------------------------------------------------- 4. Transactional KB Overlay & HTTP Bridge


def test_transactional_kb_overlay_dual_view_reencode_and_http(tmp_path: Path):
    hkb_mod = pytest.importorskip('natlang_neuralese.compiler.hkb_bridge')
    overlay_mod = pytest.importorskip('natlang_neuralese.compiler.kb_overlay')

    admission = hkb_mod.HeldAdmission(
        known=frozenset({'dev-1', 'dev-2', 'held-task-1'}),
        excluded=frozenset({'held-task-1'}),
        excluded_source_groups=frozenset({'held-group-1'}),
    )
    parent_path = tmp_path / 'parent.sqlite'
    parent_kb = hkb_mod.ScopedExperienceKB(parent_path, admission=admission, key_dim=32, value_dim=64)
    try:
        # 1. Speculative overlay rollback leaves parent untouched.
        ov_rb = overlay_mod.TransactionalKBOverlay(
            parent_kb,
            admission=admission,
            writer_identity='writer-v1',
            key_dim=32,
            value_dim=64,
        )
        with pytest.raises(PermissionError):
            ov_rb.curate(action='ADD_NEW', scope='natlang:global', lesson_text='unconfirmed', task_ids=['dev-1'])
        with pytest.raises(ValueError):
            ov_rb.curate(action='ADD_NEW', scope='fn:triage', lesson_text='held leak', task_ids=['held-task-1'])
        ov_rb.curate(action='ADD_NEW', scope='fn:triage', lesson_text='Temporary dev rule', task_ids=['dev-1'], record_id='tmp1')
        assert len(ov_rb.overlay_kb) == 1
        ov_rb.rollback()
        assert len(parent_kb) == 0

        # 2. HTTP bridge + dual-view ADD/MERGE + writer compatibility + re-encoding + commit.
        ov = overlay_mod.TransactionalKBOverlay(
            parent_kb,
            admission=admission,
            writer_identity='writer-v1',
            key_dim=32,
            value_dim=64,
        )
        srv = overlay_mod.KBOverlayHTTPServer(ov)
        try:
            def _post(route: str, body: dict):
                req = urllib.request.Request(
                    f'{srv.url}{route}',
                    data=json.dumps(body).encode('utf-8'),
                    headers={'Content-Type': 'application/json'},
                    method='POST',
                )
                with urllib.request.urlopen(req, timeout=5) as resp:
                    return json.loads(resp.read().decode('utf-8'))

            add_res = _post('/v1/kb/curate', {
                'action': 'ADD_NEW',
                'scope': 'fn:triage',
                'text': 'Inspect receiver notes for concealed damage.',
                'taskIds': ['dev-1'],
                'recordId': 'r1',
            })
            assert add_res['applied'] is True

            # Pre-top-k excludeTasks hides dev-1 entry when querying for dev-1.
            self_hits = _post('/v1/kb/retrieve', {
                'query': 'concealed damage',
                'scopes': ['fn:triage'],
                'excludeTasks': ['dev-1'],
            })
            assert self_hits['entries'] == []

            other_hits = _post('/v1/kb/retrieve', {
                'query': 'concealed damage',
                'scopes': ['fn:triage'],
                'excludeTasks': ['dev-2'],
            })
            assert len(other_hits['entries']) == 1

            # Bayesian MERGE tightens posterior & preserves views.
            _post('/v1/kb/curate', {
                'action': 'MERGE',
                'scope': 'fn:triage',
                'targetRecordId': 'r1',
                'text': 'Inspect receiver notes for concealed damage and split invoices.',
                'taskIds': ['dev-2'],
            })
            assert ov.overlay_kb.get_entry_variational('fn:triage', 'r1')['log_sigma'].max() < -1
            before = ov.digest
            assert ov.record_outcome([('fn:triage', 'r1')], reward=0.5) == 1
            assert ov.digest != before
            compat_bad = ov.check_writer_compatibility('writer-v2')
            assert compat_bad['compatible'] is False

            reenc = ov.reencode_text_lessons(overlay_mod.default_deterministic_text_encoder(32, 64), 'writer-v2')
            assert reenc['reencoded'] == 1
            assert ov.check_writer_compatibility('writer-v2')['compatible'] is True

            commit_res = _post('/v1/kb/commit', {'promoteToParent': True})
            assert commit_res['committed'] is True
            assert len(parent_kb) == 1
            assert parent_kb.get_entry_outcome("fn:triage", "r1")[0] == 1
            assert len(parent_kb.get_experience_views("fn:triage", "r1")) == 2
            assert parent_kb.kb.conn.execute("SELECT writer_identity FROM experience_writer_provenance").fetchone()[0] == "writer-v2"
        finally:
            srv.close()
    finally:
        parent_kb.close()


def test_admission_fails_closed_on_missing_splits_and_evidence(monkeypatch):
    from ai_as_function_admission import TRAIN_MINIMUMS
    from natlang_neuralese.rl import held_eval
    args = dict(workflow_id='jobs', oracle_deterministic=True, dummy_score=0, heuristic_score=0.1,
                minimal_local_score=0.4, frontier_val_score=0.9, val_batch_seconds=4)
    assert not evaluate_workflow_admission(splits={}, **args)['admitted']
    splits = {s: [dict(id=f'{s}{i}', source_group=f'{s}{i}', text=f'{s} {i}') for i in range(n)]
              for s, n in TRAIN_MINIMUMS.items()}
    monkeypatch.setattr(held_eval, 'held_manifests', lambda: [('held-eval', 'fixture')])
    monkeypatch.setattr(held_eval, 'training_exclusion_ids', lambda cases: set())
    assert not evaluate_workflow_admission(splits=splits, **args)['admitted']
    args['rubric_calibration_passed'] = True
    args['oracle_deterministic'] = 'false'
    assert not evaluate_workflow_admission(splits=splits, **args)['admitted']
    args['oracle_deterministic'] = True
    def exclusions(cases):
        assert cases[0]['curriculum']['split_group'] == 'dev_pool0'
        return {cases[0]['id']}
    monkeypatch.setattr(held_eval, 'training_exclusion_ids', exclusions)
    assert not evaluate_workflow_admission(splits=splits, **args)['admitted']
    splits['confirm'][0].pop('text')
    assert not check_split_hygiene(splits)['ok']
    splits['confirm'] = [dict(id=str(i), source_group='one', text='example') for i in range(10)]
    assert any('largest source group' in error for error in check_split_hygiene(splits)['errors'])


def test_missing_competitors_and_timeout_after_critical_action():
    assert not check_rubric_rank_agreement({}, {})['passed']
    scores = {str(i): i / 10 for i in range(7)}
    tiers = {str(i): i for i in range(7)}
    flags = dict(rubric_critical={}, blinded_critical={}, held_out_names=['6'])
    assert check_rubric_rank_agreement(scores, tiers, **flags)['passed']
    del scores['6']
    assert not check_rubric_rank_agreement(scores, tiers, **flags)['passed']
    failed = CaseResult('a', 'g', False, timed_out=True, critical_violation=True, metric_stats={'tp': 10})
    assert aggregate_cluster_f1([failed]).score == 0
    assert score_workflow_executor_case(failed) == CRITICAL_VIOLATION_REWARD
    assert score_workflow_supervisor_batch([failed], timed_out=True).disqualified_critical


def test_distillation_handles_actual_recorder_format_and_incomplete_samples():
    user = {'role': 'user', 'content': '  <think>literal input</think>  '}
    action = {'role': 'assistant', 'content': '<think>private</think>edit', 'tool_calls': [{'id': 'e'}]}
    tool = {'role': 'tool', 'tool_call_id': 'e', 'content': '{"ok":false}'}
    record = dict(schema='natlang.rollout/1', task_id='job', passed=True, reward=0.8, turns=[
        dict(messages=[user], target=action),
        dict(messages=[user], target=action, invocation_role='child'),
        dict(messages=[user, action, tool], target={'role': 'assistant', 'content': 'repair'}),
    ])
    broken, repair = extract_segments_from_trajectory(record)
    assert not broken.include_action_nll and repair.is_repair_turn
    assert repair.history_messages == (user, broken.teacher_action, tool)
    assert broken.teacher_action['content'] == 'edit'
    assert extract_segments_from_trajectory(dict(record, passed=False)) == []
    assert extract_segments_from_trajectory(dict(record, reward=float('nan'))) == []
    with pytest.raises(ValueError):
        score_sampled_thought(thought_tokens=[1], thought_logprobs=[], thought_text='x',
                              action_token_logprobs=[-0.1], action_text='a')
    with pytest.raises(ValueError):
        build_two_pass_masked_arrays(prompt_ids=[1], scored_thoughts=[], advantages=[1], action_ids=[2])


def test_joint_weights_reach_actual_training_arrays_after_filtering():
    from tinker_natlang import build_grpo_datums
    from types import SimpleNamespace
    stub = SimpleNamespace(ModelInput=SimpleNamespace(from_ints=list),
                           TensorData=SimpleNamespace(from_torch=lambda t: t), Datum=SimpleNamespace)
    rows = [dict(task_id='t', group_id='g', episode_id=ep, reward=reward, joint_role=role,
                 prompt_ids=[1, 2], completion_ids=[3]*n, sampling_logprobs=[-1.0]*n)
            for ep, reward in [('a', 1), ('b', 0)]
            for role, n in [('supervisor', 2), ('executor', 8), ('executor', 99)]]
    data, stats = build_grpo_datums(rows, joint_supervisor_share=0.3, max_seq_len=20, tinker_mod=stub)
    assert stats['skipped_too_long'] == 2
    assert [float(d.loss_fn_inputs['advantages'].sum()) for d in data] == pytest.approx([3, 7, -3, -7])


def test_stale_overlay_cannot_overwrite_and_failed_reencoding_is_retryable(tmp_path):
    hkb = pytest.importorskip('natlang_neuralese.compiler.hkb_bridge')
    overlay = pytest.importorskip('natlang_neuralese.compiler.kb_overlay')
    admission = hkb.HeldAdmission(known=frozenset({'dev'}), excluded=frozenset(),
                                  excluded_source_groups=frozenset())
    with hkb.ScopedExperienceKB(tmp_path / 'db.sqlite', admission=admission, key_dim=32, value_dim=64) as parent:
        first = overlay.TransactionalKBOverlay(parent, admission=admission)
        stale = overlay.TransactionalKBOverlay(parent, admission=admission)
        try:
            for branch in [first, stale]:
                for rid in ['one', 'two']:
                    branch.curate(action='ADD_NEW', scope='fn:job', lesson_text=rid,
                                  record_id=rid, task_ids=['dev'])
            initial = first.digest
            def encoder(text):
                if text == 'two':
                    raise ValueError('invalid encoding')
                return first.encode_fn(text)
            with pytest.raises(ValueError, match='invalid encoding'):
                first.reencode_text_lessons(encoder, 'new')
            assert first.digest == initial
            assert first.commit()['applied'] == 2
            with pytest.raises(RuntimeError, match='Parent KB changed'):
                stale.commit()
            assert len(parent) == 2
        finally:
            first.close()
            stale.close()


def test_promotion_requires_paired_evidence_and_checks_combined_outcomes():
    cells = dict(old_sup_old_exec=EvalCellMetrics(0.7, 0.1), old_sup_new_exec=EvalCellMetrics(0.8, 0.1),
                 new_sup_old_exec=EvalCellMetrics(0.8, 0.1), new_sup_new_exec=EvalCellMetrics(0.9, 0.2))
    report = evaluate_2x2_generation_gate(**cells)
    assert not report['promoteExecutor'] and not report['promoteSupervisor']
    cells.update(held_v3_delta=0, fixed_frontier_apps_delta=0, executor_lift_ci_low=0.02,
                 supervisor_lift_ci_low=0.03)
    report = evaluate_2x2_generation_gate(**cells)
    assert report['promoteExecutor'] and report['promoteSupervisor']
    assert not report['promoteTogether']
    cells['new_sup_new_exec'] = EvalCellMetrics(0.9, 0.05)
    assert evaluate_2x2_generation_gate(**cells)['promoteTogether']
    cells['executor_lift_ci_low'] = -0.02
    assert not evaluate_2x2_generation_gate(**cells)['promoteExecutor']


def test_admission_cli_checks_rank_evidence(tmp_path, capsys):
    from ai_as_function_admission import main
    path = tmp_path / 'admission.json'
    payload = dict(workflow_id='jobs', splits={}, oracle_deterministic=True, dummy_score=0,
                   heuristic_score=0, minimal_local_score=0, frontier_val_score=1,
                   val_batch_seconds=2, rubric_calibration_passed=True,
                   rank_evidence=dict(rubric_scores={}, blinded_tiers={}))
    path.write_text(json.dumps(payload))
    assert main(['--spec', str(path)]) == 1
    assert not json.loads(capsys.readouterr().out)['gates']['rubric_rank_calibration']
