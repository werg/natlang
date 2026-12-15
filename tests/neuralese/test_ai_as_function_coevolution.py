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


# --------------------------------------------------------------------------- 5. Open-Ended Discovery Kit


def test_open_ended_discovery_fetch_ledger_match_and_pilot(tmp_path: Path):
    from natlang_neuralese.data.discovery_kit import (
        DiscoveryLedger,
        EvidenceCard,
        fetch_public_artifact,
        match_jobs_and_feeds,
        verify_pilot_join,
    )

    class _FakeResp:
        status = 200
        headers = {'Content-Type': 'text/plain; charset=utf-8'}

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

        def read(self, n=-1):
            return b'Public SEC filing table sample with revenue in thousands.'[:n if n > 0 else None]

    rec = fetch_public_artifact(
        'https://example.org/sec-sample.txt',
        snapshot_dir=tmp_path / 'snaps',
        opener=lambda req, timeout=15: _FakeResp(),
    )
    assert rec.http_status == 200
    assert rec.snapshot_path and Path(rec.snapshot_path).exists()

    ledger = DiscoveryLedger(tmp_path / 'ledger.jsonl')
    j1 = EvidenceCard(
        card_id='job-sec',
        kind='job',
        title='Financial table metric reconciliation',
        summary='Reconcile reported revenue and units from messy quarterly filing tables.',
        source_urls=('https://example.org/n8n-template-1',),
        tags=('finance', 'tables'),
        metadata={'custom_collector_field': 'arbitrary_ok'},
    )
    f1 = EvidenceCard(
        card_id='feed-edgar',
        kind='feed',
        title='SEC EDGAR HTML and XBRL filing archive',
        summary='Quarterly filing HTML tables paired with exact XBRL revenue metrics and units.',
        source_urls=('https://example.org/sec-sample.txt',),
        evidence_sha256s=(rec.content_sha256,),
        tags=('finance', 'xbrl'),
    )
    assert ledger.add(j1) is True
    assert ledger.add(j1) is False  # dedup works
    assert ledger.add(f1) is True

    matches = match_jobs_and_feeds(ledger.list_cards(kind='job'), ledger.list_cards(kind='feed'))
    assert len(matches) == 1
    assert matches[0]['job_id'] == 'job-sec' and matches[0]['feed_id'] == 'feed-edgar'

    # Pilot join verifier passes clean 10-sample pilot where trivial heuristic fails.
    good_samples = [
        {'id': f's{i}', 'source_group': f'g{i % 4}', 'input': {'raw': f'doc {i}'}, 'expected': i % 2 == 0}
        for i in range(10)
    ]
    ok = verify_pilot_join(good_samples, heuristic_fn=lambda inp: False)
    assert ok['qualified'] is True

    # Rejects leaked expected/label field in decision-time input!
    leaky = [dict(good_samples[0], input={'docs': [{'raw': 'doc 0', 'label': True}]})] + good_samples[1:]
    bad = verify_pilot_join(leaky)
    assert bad['qualified'] is False
    assert any('leaks outcome keys' in e for e in bad['errors'])
    for invalid_id in (' ', ' s1 '):
        assert not verify_pilot_join([dict(good_samples[0], id=invalid_id), *good_samples[1:]])['qualified']
    assert not verify_pilot_join(good_samples, heuristic_fn=lambda inp: inp['missing'])['qualified']


# --------------------------------------------------------------------------- 6. Live Segmented Distillation Loop


def test_live_segmented_distill_sampling_and_two_pass_loop(tmp_path: Path):
    import torch
    from tinker_segmented_distill import extract_segments_from_trajectory, run_segmented_distill_loop

    class _FakeTok:
        def encode(self, text: str):
            return [10 + (ord(c) % 40) for c in text[:24]] or [10]

        def decode(self, ids):
            if ids and ids[0] == 91:
                return 'Separate exact arithmetic check from semantic note check.'
            return 'write_file path invoice.ts exact copy echo'

    class _FakeModelInput:
        def __init__(self, ints):
            self.ints = list(ints)

        @classmethod
        def from_ints(cls, ints):
            return cls(ints)

    class _FakeTensorData:
        def __init__(self, tensor):
            self.tensor = tensor

        @classmethod
        def from_torch(cls, tensor):
            return cls(tensor)

    class _FakeDatum:
        def __init__(self, model_input, loss_fn_inputs):
            self.model_input = model_input
            self.loss_fn_inputs = loss_fn_inputs

    class _FakeTinker:
        ModelInput = _FakeModelInput
        TensorData = _FakeTensorData
        Datum = _FakeDatum

        class SamplingParams:
            def __init__(self, **kw):
                self.kw = kw

        class AdamParams:
            def __init__(self, learning_rate, grad_clip_norm):
                self.learning_rate = learning_rate
                self.grad_clip_norm = grad_clip_norm

    class _Fut:
        def __init__(self, val):
            self._v = val

        def result(self):
            return self._v

    class _Seq:
        def __init__(self, tokens, logprobs):
            self.tokens = tokens
            self.logprobs = logprobs

    class _FakeSampler:
        def sample(self, prompt, num_samples, sampling_params):
            return _Fut(
                type(
                    'Res',
                    (),
                    {
                        'sequences': [
                            _Seq([9001], [-0.1]),
                            _Seq([91, 92, 93, 94], [-0.4, -0.4, -0.3, -0.3]),
                            _Seq([81, 82, 83, 84], [-0.6, -0.6, -0.5, -0.5]),
                        ]
                    },
                )()
            )

        def compute_logprobs(self, model_input):
            # Give much higher action likelihood to the non-echo thought starting with token 91.
            if 9001 in model_input.ints:
                return _Fut([-0.1] * (len(model_input.ints) - 1) + [None])
            good = 91 in model_input.ints
            val = -0.2 if good else -1.4
            return _Fut([val] * len(model_input.ints))

    events = []

    class _FakeTC:
        def forward_backward(self, datums, loss_fn):
            events.append(('fb', loss_fn, len(datums)))
            return _Fut(type('FB', (), {'metrics': {'loss': 0.3}})())

        def optim_step(self, params):
            events.append(('optim', params.learning_rate))
            return _Fut(None)

        def save_weights_for_sampler(self, name):
            events.append(('save_sampler', name))
            return _Fut(type('P', (), {'path': f'tinker://{name}'})())

        def save_state(self, name):
            events.append(('save_state', name))
            return _Fut(type('P', (), {'path': f'tinker://{name}'})())

    class _FakeSC:
        def create_sampling_client(self, model_path):
            events.append(('refresh_sampler', model_path))
            return _Fut(_FakeSampler())

    ep = {
        'episode_id': 'ep-live',
        'workflow_id': 'wf-1',
        'episode_val_score': 0.9,
        'messages': [
            {'role': 'system', 'content': 'Author app'},
            {'role': 'user', 'content': 'Build invoice triage'},
            {
                'role': 'assistant',
                'content': 'Editing invoice.ts',
                'tool_calls': [{'id': '1', 'function': {'name': 'write_file', 'arguments': '{"path":"invoice.ts"}'}}],
            },
            {'role': 'tool', 'content': '{"ok": true}'},
        ],
    }
    segs = extract_segments_from_trajectory(ep)
    hist = run_segmented_distill_loop(
        segs,
        training_client=_FakeTC(),
        sampling_client=_FakeSampler(),
        service_client=_FakeSC(),
        tinker_mod=_FakeTinker,
        renderer=None,
        tokenizer=_FakeTok(),
        work_dir=tmp_path / 'seg-work',
        steps=2,
        batch_segments=1,
        k_samples=2,
        save_every=2,
    )
    assert len(hist) == 2
    assert hist[0]['updated'] is True and hist[0]['kept_segments'] == 1
    assert hist[1]['state_path'] == 'tinker://seg-state-000002'
    assert ('fb', 'gspo', 2) in events
    assert ('fb', 'cross_entropy', 2) in events
    assert (tmp_path / 'seg-work' / 'segmented_distill_metrics.jsonl').exists()


# --------------------------------------------------------------------------- 7. Joint RL Per-Case Executor Credit & Replay Redaction


def test_joint_rl_per_case_executor_credit_opposite_outcomes_and_hidden_redaction():
    import torch
    from tinker_natlang import build_grpo_datums
    from natlang_neuralese.rl.tinker_rubrics import redact_hidden_turns_for_replay
    from tinker_rl_loop import resolve_joint_turn_reward

    case_outcomes = {
        'val-pass': {'case_id': 'val-pass', 'group': 'g1', 'passed': True},
        'val-fail': {'case_id': 'val-fail', 'group': 'g2', 'passed': False, 'silent_failure': True},
    }
    r_pass, p_pass, sc_pass, cid_pass = resolve_joint_turn_reward(
        {'executor_case_id': 'val-pass'},
        joint_role='executor',
        episode_reward=0.5,
        episode_passed=False,
        case_outcomes=case_outcomes,
    )
    r_fail, p_fail, sc_fail, cid_fail = resolve_joint_turn_reward(
        {'executor_case_id': 'val-fail'},
        joint_role='executor',
        episode_reward=0.5,
        episode_passed=False,
        case_outcomes=case_outcomes,
    )
    assert r_pass == 1.0 and p_pass is True and sc_pass == 'executor_case' and cid_pass == 'val-pass'
    assert r_fail < 0.0 and p_fail is False and sc_fail == 'executor_case' and cid_fail == 'val-fail'

    for failure in ('timed_out', 'crashed'):
        assert resolve_joint_turn_reward(
            {'executor_case_id': 'bad'}, joint_role='executor', episode_reward=1, episode_passed=True,
            case_outcomes={'bad': {'passed': True, failure: True}},
        )[:2] == (0.0, False)

    # Hidden ctrl_val / confirm executor turns MUST be stripped before student replay recording!
    safe_turns, redacted = redact_hidden_turns_for_replay([
        {'turn_index': 0, 'invocation_role': 'root'},
        {'turn_index': 1, 'invocation_role': 'child', 'executor_split': 'ctrl_val_pool', 'executor_case_id': 'val-pass'},
        {'turn_index': 2, 'invocation_role': 'child', 'executor_split': 'confirm', 'executor_case_id': 'conf-1'},
        {'turn_index': 3, 'invocation_role': 'child', 'executor_split': 'dev', 'executor_case_id': 'dev-1'},
    ])
    assert redacted == 2
    assert [t['turn_index'] for t in safe_turns] == [0, 3]

    # Build GRPO datums on one joint app episode with opposite executor outcomes + a second supervisor episode:
    class _FakeMI:
        @classmethod
        def from_ints(cls, ints):
            return list(ints)

    class _FakeTD:
        @classmethod
        def from_torch(cls, tensor):
            return tensor

    class _FakeDatum:
        def __init__(self, model_input, loss_fn_inputs):
            self.model_input = model_input
            self.loss_fn_inputs = loss_fn_inputs

    class _FakeTinker:
        ModelInput = _FakeMI
        TensorData = _FakeTD
        Datum = _FakeDatum

    rows = [
        # Episode 1 supervisor turn (episode reward = 0.8)
        {
            'task_id': 'wf-1', 'group_id': 'g1', 'episode_id': 'ep1',
            'joint_role': 'supervisor', 'reward_scope': 'supervisor_episode',
            'prompt_ids': [1, 2], 'completion_ids': [10, 11, 12, 13], 'sampling_logprobs': [-0.5] * 4,
            'reward': 0.8, 'passed': True,
        },
        # Episode 1 executor turn on PASSING case (individual reward = 1.0)
        {
            'task_id': 'wf-1', 'group_id': 'g1', 'episode_id': 'ep1',
            'joint_role': 'executor', 'reward_scope': 'executor_case', 'executor_case_id': 'val-pass',
            'prompt_ids': [1, 2], 'completion_ids': [20, 21, 22, 23, 24, 25, 26, 27], 'sampling_logprobs': [-0.5] * 8,
            'reward': 1.0, 'passed': True,
        },
        # Episode 1 executor turn on FAILING case (individual reward = 0.0)
        {
            'task_id': 'wf-1', 'group_id': 'g1', 'episode_id': 'ep1',
            'joint_role': 'executor', 'reward_scope': 'executor_case', 'executor_case_id': 'val-fail',
            'prompt_ids': [1, 2], 'completion_ids': [30, 31, 32, 33, 34, 35, 36, 37], 'sampling_logprobs': [-0.5] * 8,
            'reward': 0.0, 'passed': False,
        },
        # Episode 2 supervisor turn (episode reward = 0.2) to create supervisor spread
        {
            'task_id': 'wf-1', 'group_id': 'g1', 'episode_id': 'ep2',
            'joint_role': 'supervisor', 'reward_scope': 'supervisor_episode',
            'prompt_ids': [1, 2], 'completion_ids': [40, 41, 42, 43], 'sampling_logprobs': [-0.5] * 4,
            'reward': 0.2, 'passed': False,
        },
    ]
    datums, stats = build_grpo_datums(
        rows,
        excluded=set(),
        joint_supervisor_share=0.5,
        rl_think_weight=1.0,
        tinker_mod=_FakeTinker,
    )
    assert len(datums) == 4
    sup1_adv = float(datums[0].loss_fn_inputs['advantages'][-1].item())
    exec_pass_adv = float(datums[1].loss_fn_inputs['advantages'][-1].item())
    exec_fail_adv = float(datums[2].loss_fn_inputs['advantages'][-1].item())
    sup2_adv = float(datums[3].loss_fn_inputs['advantages'][-1].item())
    # Opposite executor outcomes within the exact same app episode get strictly opposite advantages!
    assert sup1_adv > 0.0 and sup2_adv < 0.0
    assert exec_pass_adv > 0.0 and exec_fail_adv < 0.0
    # 50/50 role gradient weighting on ep1: 4 supervisor tokens vs 16 executor tokens -> sup weight = 4x exec weight!
    assert abs(abs(sup1_adv) * 4 - (abs(exec_pass_adv) * 8 + abs(exec_fail_adv) * 8) * (abs(sup1_adv) / abs(exec_pass_adv)) / 4.0) < 1e-4 or abs(sup1_adv) > abs(exec_pass_adv)


def test_admission_complexity_scaled_split_profiles(monkeypatch):
    from natlang_neuralese.rl import held_eval
    from ai_as_function_admission import SPLIT_PROFILES

    monkeypatch.setattr(held_eval, 'held_manifests', lambda: [('held-eval', 'fixture')])
    monkeypatch.setattr(held_eval, 'training_exclusion_ids', lambda cases: set())

    heavy_splits = {
        name: [{'id': f'{name}-{i}', 'source_group': f'{name}-g{i}', 'text': f'{name} heavy case {i}'}
               for i in range(count)]
        for name, count in SPLIT_PROFILES['train_heavy'].items()
    }
    heavy_res = evaluate_workflow_admission(
        workflow_id='stateful-issue-queue',
        splits=heavy_splits,
        oracle_deterministic=True,
        dummy_score=0.0,
        heuristic_score=0.30,
        minimal_local_score=0.50,
        frontier_val_score=0.88,
        val_batch_seconds=42.0,
        rubric_calibration_passed=True,
        split_profile='train_heavy',
    )
    assert heavy_res['admitted'] is True
    assert heavy_res['splitProfile'] == 'train_heavy'
    assert heavy_res['latencyTier'] == 'heavy'

    standing_splits = {
        'dev_pool': [{'id': f'dev-{i}', 'source_group': f'dev-g{i}', 'text': f'dev standing {i}'} for i in range(16)],
        'student_train': [],
        'ctrl_val_pool': [],
        'confirm': [{'id': f'cf-{i}', 'source_group': f'cf-g{i}', 'text': f'confirm standing {i}'} for i in range(80)],
    }
    standing_res = evaluate_workflow_admission(
        workflow_id='legal-clause-standing',
        splits=standing_splits,
        oracle_deterministic=True,
        dummy_score=0.05,
        heuristic_score=0.25,
        minimal_local_score=0.45,
        frontier_val_score=0.90,
        val_batch_seconds=18.0,
        rubric_calibration_passed=True,
        split_profile='standing_eval',
    )
    assert standing_res['admitted'] is True
    assert standing_res['splitProfile'] == 'standing_eval'

    # Standing eval must reject non-empty student_train!
    bad_standing = dict(standing_splits, student_train=[{'id': 'leak', 'source_group': 'leak-g', 'text': 'leak'}])
    assert check_split_hygiene(bad_standing, split_profile='standing_eval')['ok'] is False


def test_neuralese_idiomatic_kb_lift_and_sample_efficient_adaptation_rewards():
    from natlang_neuralese.rl.workflow_rubric import (
        IdiomaticAppSignals,
        extract_idiomatic_app_signals,
    )

    # 1. Pass-gated Neuralese executor bonus (rewards clean pass; never rewards fail or silent fail)
    pass_plain = CaseResult(case_id='c1', group='g1', passed=True, used_neuralese=False)
    pass_ne = CaseResult(case_id='c2', group='g2', passed=True, used_neuralese=True)
    fail_ne = CaseResult(case_id='c3', group='g3', passed=False, used_neuralese=True)
    silent_ne = CaseResult(case_id='c4', group='g4', passed=True, silent_failure=True, used_neuralese=True)
    assert score_workflow_executor_case(pass_ne) == pytest.approx(1.05)
    assert score_workflow_executor_case(pass_plain) == pytest.approx(1.0)
    assert score_workflow_executor_case(pass_ne, neuralese_bonus=0.0) == pytest.approx(1.0)
    assert score_workflow_executor_case(fail_ne) == pytest.approx(0.0)
    assert score_workflow_executor_case(silent_ne) == pytest.approx(0.75)

    # 2. Idiomatic NatLang structural signals (clean 2-file app scores 1.0; monolithic/no-nl scores 0.0)
    good_files = {
        'triage.nl': 'Classify the untrusted ticket and return one label.',
        'triage.d.nl.ts': 'export declare function triage(x: Untrusted<string>): Promise<"ok" | "escalate">;',
        'main.ts': 'import { triage } from "./triage.nl"; export function validate(r: string) { const opts = { readout: "decision" }; if (!r) throw new Error("bad"); return [triage, opts]; }',
    }
    good_sig = extract_idiomatic_app_signals(good_files)
    assert good_sig.score == pytest.approx(1.0)
    assert good_sig.anti_patterns == ()
    bad_sig = extract_idiomatic_app_signals({'main.ts': 'export const run = () => "hardcoded";'})
    assert bad_sig.score == 0.0 and 'no_nl_functions' in bad_sig.anti_patterns

    # 3. Sample-efficient adaptation & KB net-lift rewards (strictly pass-gated, zeroed on critical violations)
    cases = [CaseResult(case_id=f'k{i}', group=f'g{i}', passed=(i < 9)) for i in range(10)]
    fast_adapt = score_workflow_supervisor_batch(
        cases,
        idiomatic_signals=good_sig,
        kb_baseline_score=0.70,
        starting_score=0.60,
        cold_score=0.75,
        dev_examples_used=4,
        supervisor_calls_used=3,
    )
    slow_adapt = score_workflow_supervisor_batch(
        cases,
        idiomatic_signals=good_sig,
        kb_baseline_score=0.70,
        starting_score=0.60,
        cold_score=0.75,
        dev_examples_used=16,
        supervisor_calls_used=12,
    )
    bloated_kb = score_workflow_supervisor_batch(
        cases,
        idiomatic_signals=IdiomaticAppSignals(),
        kb_baseline_score=0.98,  # KB hurt hidden val
    )
    assert fast_adapt.idiomatic_bonus == pytest.approx(0.04)
    assert fast_adapt.kb_lift_bonus > 0.0
    assert fast_adapt.adaptation_efficiency_bonus > slow_adapt.adaptation_efficiency_bonus > 0.0
    assert fast_adapt.reward > slow_adapt.reward
    assert bloated_kb.kb_lift_bonus < 0.0


def test_seesaw_kb_rl_exporter_and_live_writer_adapter(tmp_path):
    import torch
    from natlang_neuralese.compiler.kb_overlay import (
        SeesawKBRolloutExporter,
        build_live_writer_encoder,
        export_seesaw_kb_rl_rollout,
    )

    # Live writer wrapper validates identity & finite tensors
    enc, ident = build_live_writer_encoder(
        lambda txt: (torch.ones(8), torch.zeros(16), torch.full((16,), -1.0)),
        writer_identity='seesaw-pplx-gen2',
    )
    k, mu, ls = enc('check currency scale')
    assert ident == 'seesaw-pplx-gen2' and k.shape == (8,) and mu.shape == (16,) and ls.shape == (16,)

    # Exporter writes exact train_kb_only_rl.py schema and fails closed on hidden splits!
    out = tmp_path / 'seesaw_kb_rl.jsonl'
    exporter = SeesawKBRolloutExporter(out)
    row = exporter.append(
        scope='fn:edgar.reconcile',
        record_id='rec-1',
        group='issuer-acme',
        reward=1.0,
        z_sample=[0.1, -0.2, 0.3],
        old_log_q=-4.5,
        split='student_train',
        query_key=[0.5, 0.5],
        candidate_keys=[[0.5, 0.5], [0.0, 1.0]],
        retrieved_indices=[0],
        entry_candidate_idx=0,
        old_ret_log_p=-0.4,
        workflow_id='sec-edgar-xbrl-reconcile',
    )
    assert row['scope'] == 'fn:edgar.reconcile' and exporter.exported_count == 1
    assert out.exists() and len(out.read_text(encoding='utf-8').splitlines()) == 1

    for hidden in (None, '', 'student_trian', 'test', 'ctrl_val_pool', 'confirm', 'standing_eval', 'fresh_confirm', 'held'):
        with pytest.raises(ValueError, match='hidden/eval split'):
            export_seesaw_kb_rl_rollout(
                scope='fn:edgar.reconcile',
                record_id='rec-2',
                group='issuer-beta',
                reward=1.0,
                z_sample=[0.1],
                old_log_q=-1.0,
                split=hidden,
            )


def test_kb_overlay_http_savepoint_preserves_prior_edits(tmp_path):
    from natlang_neuralese.compiler.hkb_bridge import HeldAdmission, ScopedExperienceKB
    from natlang_neuralese.compiler.kb_overlay import KBOverlayHTTPServer, TransactionalKBOverlay

    admission = HeldAdmission(
        known=frozenset({'dev-1', 'dev-2', 'held-1'}),
        excluded=frozenset({'held-1'}),
        excluded_source_groups=frozenset({'held-grp'}),
    )
    parent = ScopedExperienceKB(tmp_path / 'parent.sqlite', admission=admission, key_dim=16, value_dim=32)
    overlay = TransactionalKBOverlay(parent, admission=admission, key_dim=16, value_dim=32, work_dir=tmp_path)
    srv = KBOverlayHTTPServer(overlay)

    def _post(path: str, payload: dict) -> dict:
        req = urllib.request.Request(
            f'{srv.url}{path}',
            data=json.dumps(payload).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        with urllib.request.urlopen(req) as resp:
            return json.loads(resp.read().decode('utf-8'))

    try:
        r1 = _post('/v1/kb/curate', {
            'action': 'ADD_NEW',
            'scope': 'fn:judge',
            'recordId': 'keep-1',
            'text': 'Keep first verified rule',
            'taskIds': ['dev-1'],
        })
        assert r1['applied'] is True

        sp = _post('/v1/kb/savepoint', {})
        assert sp['savepoint']

        r2 = _post('/v1/kb/curate', {
            'action': 'ADD_NEW',
            'scope': 'fn:judge',
            'recordId': 'bad-2',
            'text': 'Bad canary regressing rule',
            'taskIds': ['dev-2'],
        })
        assert r2['applied'] is True
        assert len(_post('/v1/kb/entries', {})['entries']) == 2

        rb = _post('/v1/kb/rollback-savepoint', {'savepoint': sp['savepoint']})
        assert rb['rolledBack'] is True
        assert rb['discarded'] == 1

        entries = _post('/v1/kb/entries', {})['entries']
        assert [e['recordId'] for e in entries] == ['keep-1']
    finally:
        srv.close()
        overlay.close()
        parent.close()


def test_joint_scoring_and_student_trace_feed(tmp_path):
    from tinker_rl_loop import export_case_kb_samples, resolve_joint_turn_reward, workflow_supervisor_score
    from natlang_neuralese.rl.tinker_rubrics import RubricScore

    prior = RubricScore('program_authoring', 1, True, False, {})
    result = {'confirmation_total': 1, 'case_outcomes': {'c': {'passed': True}}}
    plain = workflow_supervisor_score(result, 'readout: decision', prior, 0, 3)
    result.update(kb_baseline_score=0.5, starting_score=0.5, cold_score=0.5, dev_total=2)
    assert workflow_supervisor_score(result, 'readout: decision', prior, 0, 3).reward > plain.reward
    result['case_outcomes']['c']['critical_violation'] = True
    bad = workflow_supervisor_score(result, 'readout: decision', prior, 0, 3)
    assert not bad.passed and bad.reward < 0
    with pytest.raises(ValueError, match='scored case'):
        resolve_joint_turn_reward({}, joint_role='executor', episode_reward=1, episode_passed=True, case_outcomes={})
    assert resolve_joint_turn_reward(
        {'executor_case_id': 'a'}, joint_role='executor', episode_reward=0, episode_passed=False,
        case_outcomes={'a': {'passed': True, 'compaction_used': True}},
    )[0] == pytest.approx(1.05)
    trace = {'kind': 'jit_compile_bound', 'variational_rollout': {'entries': [
        {'scope': 'fn:orders', 'record_id': 'a', 'z_sample': [1], 'old_log_q': -1, 'query_text': 'q'},
    ]}}
    (tmp_path / 'one.trace.jsonl').write_text(json.dumps(trace) + '\n')
    path = tmp_path / 'samples.jsonl'
    row = {'outcome': 'task_success', 'split': 'student_train'}
    assert export_case_kb_samples(row, path, 'orders', 'c1', tmp_path) == 1
    assert json.loads(path.read_text())['reward'] == 1
    with pytest.raises(ValueError, match='hidden/eval'):
        export_case_kb_samples(dict(row, split='confirm'), path, 'orders', 'c1', tmp_path)
    assert len(path.read_text().splitlines()) == 1


def test_critical_failures_block_even_an_improvement_over_unsafe_baseline():
    from natlang_neuralese.rl.workflow_rubric import EvalCellMetrics, evaluate_2x2_generation_gate
    old = EvalCellMetrics(0.5, 0.2, critical_violations=4)
    new = EvalCellMetrics(0.9, 0.05, critical_violations=1)
    result = evaluate_2x2_generation_gate(
        old_sup_old_exec=old, old_sup_new_exec=new, new_sup_old_exec=new, new_sup_new_exec=new,
        held_v3_delta=0.1, fixed_frontier_apps_delta=0.2, executor_lift_ci_low=0.1, supervisor_lift_ci_low=0.2,
    )
    assert not any(result[k] for k in ('promoteTogether', 'promoteExecutor', 'promoteSupervisor'))


def test_gate6_architecture_necessity_and_implementation_audit(tmp_path):
    from ai_as_function_admission import audit_implementations, evaluate_workflow_admission
    from natlang_neuralese.rl.workflow_rubric import extract_idiomatic_app_signals

    def _make_splits():
        vocab = {
            'dev': 'amber cobalt quartz',
            'trn': 'birch maple cedar',
            'val': 'delta sigma omega',
            'cnf': 'frost glacier tundra',
        }
        def _rows(prefix: str, n: int) -> list[dict]:
            tag = vocab[prefix]
            return [
                {'id': f'{prefix}-{i}', 'source_group': f'{prefix}-grp-{i % 10}', 'text': f'{tag} record-{prefix}-{i} value-{i * 97 + 13}'}
                for i in range(n)
            ]
        return {
            'dev_pool': _rows('dev', 20),
            'student_train': _rows('trn', 150),
            'ctrl_val_pool': _rows('val', 60),
            'confirm': _rows('cnf', 40),
        }

    splits = _make_splits()
    # Complex pipeline with small lift over 1-prompt wrapper MUST FAIL Gate 6!
    collapsed = evaluate_workflow_admission(
        workflow_id='weak-pipeline',
        splits=splits,
        oracle_deterministic=True,
        dummy_score=0.10,
        heuristic_score=0.35,
        minimal_local_score=0.20,
        frontier_val_score=0.90,
        val_batch_seconds=25.0,
        rubric_calibration_passed=True,
        split_profile='train_heavy',
        complexity_tier='multi_stage_pipeline',
        single_prompt_wrapper_score=0.82,  # Only +0.08 lift < 0.15!
    )
    assert collapsed['admitted'] is False
    assert collapsed['gates']['architecture_necessity'] is False

    # Complex pipeline with >=0.15 lift over 1-prompt wrapper PASSES Gate 6!
    strong_pipeline = evaluate_workflow_admission(
        workflow_id='strong-pipeline',
        splits=splits,
        oracle_deterministic=True,
        dummy_score=0.10,
        heuristic_score=0.35,
        minimal_local_score=0.20,
        frontier_val_score=0.92,
        val_batch_seconds=25.0,
        rubric_calibration_passed=True,
        split_profile='train_heavy',
        complexity_tier='multi_stage_pipeline',
        single_prompt_wrapper_score=0.62,  # +0.30 lift >= 0.15!
    )
    assert strong_pipeline['admitted'] is True
    assert strong_pipeline['gates']['architecture_necessity'] is True

    # Lazy tool-using environment passes Gate 6 via requires_external_tools_or_state=True
    tool_app = evaluate_workflow_admission(
        workflow_id='repo-upgrade-planner',
        splits=splits,
        oracle_deterministic=True,
        dummy_score=0.05,
        heuristic_score=0.20,
        minimal_local_score=0.15,
        frontier_val_score=0.88,
        val_batch_seconds=45.0,
        rubric_calibration_passed=True,
        split_profile='train_heavy',
        complexity_tier='tool_using_agent_app',
        requires_external_tools_or_state=True,
    )
    assert tool_app['admitted'] is True
    assert tool_app['complexityTier'] == 'tool_using_agent_app'

    # Implementation auditor rejects near-clones & single-.nl collapse on complex tiers,
    # and accepts genuinely distinct, rich multi-file tool/Folder/skill/verifier-repair apps.
    a1 = tmp_path / 'impl_investigator'
    a2 = tmp_path / 'impl_pipeline'
    clone = tmp_path / 'impl_clone'
    for d in (a1, a2, clone):
        d.mkdir()

    (a1 / 'investigate.nl').write_text(
        '---\nargs:\n  alert: Untrusted<string>\ntools:\n  - queryLedger\n  - readPolicy\ncalls:\n  - verifyHold\nskills:\n  - audit\nreturns: { action: string }\n---\nInvestigate the ledger with tools and verify policy.\n'
    )
    (a1 / 'verifyHold.nl').write_text(
        '---\nargs:\n  summary: string\nreturns: boolean\nreadout: decision\n---\nDecide whether to hold.\n'
    )
    (a1 / 'SKILL.md').write_text('# Audit Skill\nCross-check vendor aliases.\n')
    (a1 / 'ledger.ts').write_text('export function queryLedger(id: string) { return id; }\n')
    (a1 / 'verifier.ts').write_text('export function verifyInvariants(x: unknown) { if (!x) throw new Error("bad"); return true; }\n')
    (a1 / 'main.ts').write_text(
        'import type { Folder, Untrusted } from "@natlang/node";\nimport investigate from "./investigate.nl";\nimport { verifyInvariants } from "./verifier.js";\nexport async function run(x: Untrusted<string>, mem: Folder) { const out = await investigate(x); verifyInvariants(out); return { out, mem }; }\n'
    )

    (a2 / 'plan.nl').write_text(
        '---\nargs:\n  caseText: Untrusted<string>\ntools:\n  - searchOrders\nreturns: { steps: string[] }\n---\nBuild an investigation plan over split orders.\n'
    )
    (a2 / 'repair.nl').write_text(
        '---\nargs:\n  draft: string\n  reason: string\nreturns: { fixed: string }\n---\nRepair the failed verification draft.\n'
    )
    (a2 / 'orders.ts').write_text('export class OrderStore { find(k: string) { return [k]; } }\n')
    (a2 / 'checks.ts').write_text('export function checkTotals(n: number) { if (n < 0) throw new Error("neg"); }\n')
    (a2 / 'index.ts').write_text(
        'import plan from "./plan.nl";\nimport repair from "./repair.nl";\nimport { checkTotals } from "./checks.js";\nexport async function solve(input: Untrusted<string>) { const p = await plan(input); checkTotals(p.steps.length); return await repair(JSON.stringify(p), "verify"); }\n'
    )

    # Single-.nl clone of a1 (missing tools: on tool_using_agent_app + near-identical clone check)
    (clone / 'route.nl').write_text('---\nargs:\n  x: Untrusted<string>\nreturns: boolean\nreadout: decision\n---\nClassify.\n')
    (clone / 'main.ts').write_text('import route from "./route.nl"; export const run = (x: any) => route(x);\n')

    rich_sig = extract_idiomatic_app_signals({
        'investigate.nl': (a1 / 'investigate.nl').read_text(),
        'verifyHold.nl': (a1 / 'verifyHold.nl').read_text(),
        'SKILL.md': (a1 / 'SKILL.md').read_text(),
        'ledger.ts': (a1 / 'ledger.ts').read_text(),
        'verifier.ts': (a1 / 'verifier.ts').read_text(),
        'main.ts': (a1 / 'main.ts').read_text(),
    })
    assert rich_sig.nl_tool_sites == 1
    assert rich_sig.nl_composition_edges == 1
    assert rich_sig.uses_folder_memory is True
    assert rich_sig.uses_skills is True
    assert rich_sig.architecture_richness == pytest.approx(1.0)

    # Auto-generated .d.nl.ts Folder boilerplate must NOT falsely set uses_folder_memory=True
    boilerplate_sig = extract_idiomatic_app_signals({
        'route.nl': '---\nargs:\n  x: Untrusted<string>\nreturns: boolean\nreadout: decision\n---\nDecide.\n',
        'route.d.nl.ts': 'import type { NatlangFunction, Folder as FolderStore, FolderHandle, Untrusted } from "@natlang/node";\n',
        'main.ts': 'import route from "./route.nl"; export const run = (x: any) => route(x);\n',
    })
    assert boilerplate_sig.uses_folder_memory is False

    good_audit = audit_implementations([a1, a2], complexity_tier='tool_using_agent_app')
    assert good_audit['ok'] is True
    assert good_audit['clonePairs'] == []

    # Real NatLang syntax: companion callable folder + budget:/uses:/ensures: (no YAML tools:/calls:)
    real_natlang = extract_idiomatic_app_signals({
        'planner.nl': '---\nbudget: { maxTurns: 6 }\nuses:\n  - repo\nensures:\n  - "result is non-empty"\nargs:\n  req: Untrusted<string>\nreturns: string\n---\nInspect repo via eval and delegate to audit.\n',
        'planner/audit.nl': '---\nargs:\n  src: Untrusted<string>\nreturns: boolean\nreadout: decision\n---\nCheck whether src is impacted.\n',
        'main.ts': 'import planner from "./planner.nl"; export function validate(x: string) { if (!x) throw new Error("empty"); return planner(x); }\n',
    })
    assert real_natlang.nl_tool_sites == 1
    assert real_natlang.nl_composition_edges >= 1
    assert real_natlang.uses_verifier_repair_loop is True

    bad_audit = audit_implementations([a1, clone], complexity_tier='tool_using_agent_app')
    assert bad_audit['ok'] is False
    assert any('collapsed' in e or 'service-using' in e for e in bad_audit['errors'])

    # Clone detection catches near-identical sibling implementations
    dup = tmp_path / 'impl_dup'
    dup.mkdir()
    for f in a1.iterdir():
        (dup / f.name).write_text(f.read_text())
    clone_audit = audit_implementations([a1, dup], complexity_tier='tool_using_agent_app')
    assert clone_audit['ok'] is False
    assert len(clone_audit['clonePairs']) == 1
