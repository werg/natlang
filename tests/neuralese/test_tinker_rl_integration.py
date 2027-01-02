"""Targeted integration tests for default-on RL & SFT superpowers (Items 1-6).

Covers:
  - Item 1: Hindsight hint extraction (via ``rl.hindsight``), answer withholding, privileged injection on
    teacher/architect retry turns, and zero-leakage student-form stripping (matching ``rl.jolt``).
  - Item 2: Curriculum v2 family-frontier & rotating-breadth task selection default-on across
    ``evolve_swe``, ``evolve_architect``, ``natlang_grpo``, and ``repo_swe`` with legacy-state resume.
  - Item 3: Live OPSD twin masked action-NLL datum conversion (``answers_withheld=True``, ``verified=True``,
    zero CE on failed student turns or broken edit turns) folded into ``_execute_tinker_fb_and_optim``.
  - Item 4: Targeted weakness replay reusing ``build_targeted_weakness_replay.py`` while respecting
    fail-closed ``training/public-10x-benchmark-exclusions.json`` exclusions.
  - Item 5: ``exp0_sft.py`` ``--compiler-joint`` default-on with header auto-detection and warm-start
    legacy-resume safety.
  - Item 6: ``exp0_sft.maybe_train_decision_head_for_checkpoint`` auto-discovery & invocation of
    ``train_decision_head.py``.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest

REPO = Path(__file__).resolve().parents[2]
SCRIPTS_DIR = REPO / 'scripts' / 'neuralese_data'
for _p in (str(REPO / 'training' / 'neuralese'), str(REPO), str(REPO / 'scripts'), str(SCRIPTS_DIR)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import exp0_sft  # noqa: E402
import tinker_rl_loop as trl  # noqa: E402


class _FakeFuture:
    def __init__(self, value):
        self._value = value

    def result(self, timeout=None):
        _ = timeout
        return self._value


class _WordTokenizer:
    """Minimal deterministic tokenizer for header-detection and OPSD segment tests."""

    def __init__(self) -> None:
        self._vocab: dict[str, int] = {}
        self._inv: dict[int, str] = {}

    def _tok_id(self, piece: str) -> int:
        tid = self._vocab.get(piece)
        if tid is None:
            tid = len(self._vocab) + 10
            self._vocab[piece] = tid
            self._inv[tid] = piece
        return tid

    def encode(self, text: str, add_special_tokens: bool = False) -> list[int]:
        _ = add_special_tokens
        out: list[int] = []
        for token in str(text).replace('\n', ' \n ').split(' '):
            if token == '':
                continue
            piece = '\n' if token == '\n' else (token + ' ')
            out.append(self._tok_id(piece))
        return out

    def decode(self, ids) -> str:
        return ''.join(self._inv.get(int(i), '') for i in ids)


class _FakeTinkerMod:
    class ModelInput:
        def __init__(self, ints: list[int]) -> None:
            self._ints = list(ints)
            self.length = len(self._ints)

        @classmethod
        def from_ints(cls, ints):
            return cls([int(x) for x in ints])

        def to_ints(self) -> list[int]:
            return list(self._ints)

    class Datum:
        def __init__(self, model_input, loss_fn_inputs) -> None:
            self.model_input = model_input
            self.loss_fn_inputs = dict(loss_fn_inputs)


# --------------------------------------------------------------------------- CLI Defaults & Opt-Outs


def test_tinker_rl_and_exp0_sft_default_on_flags_and_opt_outs(tmp_path: Path):
    args = trl.parse_args(['--work', str(tmp_path)])
    assert args.curriculum_v2 is True
    assert args.domain_balanced_frontier is True
    # Clean RLVR defaults: OPSD twin CE and hindsight hints are opt-in so pure on-policy RL stays uncontaminated.
    assert args.train_opsd_twins is False
    assert args.opsd_max_datums_per_step == 8
    assert args.opsd_action_weight == pytest.approx(0.12)
    assert args.hindsight_hints is False
    assert args.weakness_replay is True
    assert args.weakness_replay_share == pytest.approx(0.15)

    opt_in_out = trl.parse_args([
        '--work', str(tmp_path),
        '--no-curriculum-v2',
        '--train-opsd-twins',
        '--opsd-max-datums-per-step', '4',
        '--opsd-action-weight', '0.2',
        '--hindsight-hints',
        '--no-weakness-replay',
        '--weakness-replay-share', '0.0',
    ])
    assert opt_in_out.curriculum_v2 is False
    assert opt_in_out.train_opsd_twins is True
    assert opt_in_out.opsd_max_datums_per_step == 4
    assert opt_in_out.opsd_action_weight == pytest.approx(0.2)
    assert opt_in_out.hindsight_hints is True
    assert opt_in_out.weakness_replay is False
    assert opt_in_out.weakness_replay_share == pytest.approx(0.0)

    sft_parser = exp0_sft.build_arg_parser()
    sft_def = sft_parser.parse_args([
        'train', '--checkpoint', 'c.pt', '--base', 'b', '--out-dir', str(tmp_path),
    ])
    assert sft_def.compiler_joint is True
    assert sft_def.train_decision_head is True
    assert sft_def.compiler_subspace_components == 0

    sft_off = sft_parser.parse_args([
        'train', '--checkpoint', 'c.pt', '--base', 'b', '--out-dir', str(tmp_path),
        '--no-compiler-joint', '--no-train-decision-head',
    ])
    assert sft_off.compiler_joint is False
    assert sft_off.train_decision_head is False


# --------------------------------------------------------------------------- Item 2: Curriculum v2


def test_curriculum_v2_frontier_promotion_rotating_breadth_and_legacy_resume():
    # Multi-domain buckets with distinct families & difficulty levels.
    def _make_pool(prefix: str) -> list[dict]:
        rows = []
        for fam in ('fam_alpha', 'fam_beta'):
            for lvl in (1, 2, 3):
                for j in range(2):
                    rows.append({
                        'id': f'{prefix}_{fam}_l{lvl}_{j}',
                        'family': fam,
                        'curriculum': {'rl': {'family': fam, 'level': lvl}},
                    })
        return rows

    buckets = {
        'evolve_swe': _make_pool('ev'),
        'evolve_architect': _make_pool('arch'),
        'natlang_grpo': _make_pool('grpo'),
        'repo_swe': _make_pool('swe'),
    }
    mix = {'evolve_swe': 0.25, 'evolve_architect': 0.25, 'natlang_grpo': 0.25, 'repo_swe': 0.25}
    sched = trl.RubricBatchScheduler(
        buckets,
        mix,
        seed=13,
        curriculum_v2=True,
        weakness_replay=False,
        domain_balanced_frontier=False,
    )
    assert sched.curriculum_v2 is True

    # Simulate passing all level-1 and level-2 tasks in fam_alpha for evolve_swe -> frontier promotes to level 3,
    # while fam_beta fails at level 1 -> fam_beta stays at level 1!
    outcomes = []
    for j in range(2):
        for lvl in (1, 2):
            outcomes.append({
                'task_id': f'ev_fam_alpha_l{lvl}_{j}',
                'rubric_kind': 'evolve_swe',
                'task_family': 'fam_alpha',
                'passed': True,
                'timed_out': False,
                'reward': 1.0,
            })
        outcomes.append({
            'task_id': f'ev_fam_beta_l1_{j}',
            'rubric_kind': 'evolve_swe',
            'task_family': 'fam_beta',
            'passed': False,
            'timed_out': False,
            'reward': 0.0,
        })
    # Add one mixed-spread group so difficulty_shift remains 0 (above spread_target=0.3).
    outcomes.append({
        'task_id': 'ev_fam_beta_l2_0',
        'rubric_kind': 'evolve_swe',
        'task_family': 'fam_beta',
        'passed': True,
        'timed_out': False,
        'reward': 1.0,
    })
    outcomes.append({
        'task_id': 'ev_fam_beta_l2_0',
        'rubric_kind': 'evolve_swe',
        'task_family': 'fam_beta',
        'passed': False,
        'timed_out': False,
        'reward': 0.0,
    })
    sched.record_step_outcomes(outcomes, step=1)

    # Draw 4 tasks directly from evolve_swe: must include fam_alpha at promoted level 3 AND rotating breadth!
    ev_draws = [sched._draw_from_bucket('evolve_swe') for _ in range(4)]
    ev_ids = [r['id'] for r in ev_draws if r is not None]
    assert len(ev_ids) == 4
    assert any('fam_alpha_l3_' in tid for tid in ev_ids), f'Expected fam_alpha promoted to L3, got {ev_ids}'
    assert sched.curriculum_breadth_draws >= 1
    assert sched.cursors['evolve_swe'] > 0

    # Rotating breadth across all 4 multi-domain buckets advances cursors smoothly.
    batch = sched.next_batch(24)
    seen_buckets = {k for k, _ in batch}
    assert seen_buckets == {'evolve_swe', 'evolve_architect', 'natlang_grpo', 'repo_swe'}

    # Round-trip save & load with v2 state matches next batch identically.
    saved_v2 = sched.state_dict(step=5)
    assert saved_v2['curriculum_v2'] is True
    assert 'curriculum_stats' in saved_v2
    expected_next = [(k, r['id']) for k, r in sched.next_batch(6)]

    resumed_v2 = trl.RubricBatchScheduler(buckets, mix, seed=13, curriculum_v2=True, weakness_replay=False, domain_balanced_frontier=False)
    assert resumed_v2.load_state_dict(saved_v2) == 5
    assert [(k, r['id']) for k, r in resumed_v2.next_batch(6)] == expected_next

    # Seamless fallback on legacy scheduler-state-*.json (no curriculum_* or weakness_state fields!).
    legacy_state = {
        'schema': 'natlang.tinker-scheduler-state/1',
        'step': 3,
        'cursors': {'evolve_swe': 2, 'evolve_architect': 1, 'natlang_grpo': 3, 'repo_swe': 4},
        'task_visits': {},
        'pending_contrast_partners': [],
    }
    resumed_legacy = trl.RubricBatchScheduler(buckets, mix, seed=99, curriculum_v2=True, weakness_replay=False)
    assert resumed_legacy.load_state_dict(legacy_state) == 3
    assert resumed_legacy.cursors['evolve_swe'] == 2
    legacy_batch = resumed_legacy.next_batch(8)
    assert len(legacy_batch) == 8

    # Opt-out (--no-curriculum-v2) uses deterministic sequential cursor order.
    seq_sched = trl.RubricBatchScheduler(
        {'repo_swe': buckets['repo_swe']},
        {'repo_swe': 1.0},
        seed=5,
        curriculum_v2=False,
        weakness_replay=False,
    )
    seq_ids = [r['id'] for _, r in seq_sched.next_batch(4)]
    assert seq_ids == [row['id'] for row in buckets['repo_swe'][:4]]


# --------------------------------------------------------------------------- Item 3: Live OPSD Twin Training


def test_live_opsd_twin_ce_datum_conversion_masking_and_fb_folding():
    tok = _WordTokenizer()
    fake_tinker = _FakeTinkerMod()

    # Passing episode has 2 turns: turn 0 is a broken edit (tool returned syntax error -> MUST be masked out!),
    # turn 1 is the verified recovery turn (MUST receive positive action CE, with 0.0 on prompt tokens!).
    passing_ep = {
        'task_id': 'task_opsd_ok',
        'rubric_kind': 'evolve_swe',
        'group_id': 'g1',
        'attempt_id': 'att_pass',
        'passed': True,
        'timed_out': False,
        'critical_failure': False,
        'reward': 1.0,
        'source_groups': ['sg_opsd_ok'],
        'turns': [
            {
                'turn_index': 0,
                'invocation_id': 'root',
                'messages': [
                    {'role': 'user', 'content': 'Fix parser bug in app.py'},
                ],
                'target': {
                    'role': 'assistant',
                    'reasoning_content': 'secret frontier reasoning must be stripped',
                    'content': '',
                    'tool_calls': [{'id': 'c0', 'type': 'function', 'function': {'name': 'edit', 'arguments': '{"bad":1}'}}],
                },
            },
            {
                'turn_index': 1,
                'invocation_id': 'root',
                'messages': [
                    {'role': 'user', 'content': 'Fix parser bug in app.py'},
                    {'role': 'assistant', 'reasoning_content': 'secret frontier reasoning', 'content': '', 'tool_calls': [{'id': 'c0', 'type': 'function', 'function': {'name': 'edit', 'arguments': '{"bad":1}'}}]},
                    {'role': 'tool', 'tool_call_id': 'c0', 'content': '{"ok": false, "error": "Syntax error on line 4"}'},
                ],
                'target': {
                    'role': 'assistant',
                    'reasoning_content': 'recover cleanly',
                    'content': '',
                    'tool_calls': [{'id': 'c1', 'type': 'function', 'function': {'name': 'edit', 'arguments': '{"fixed":true}'}}],
                },
            },
        ],
    }
    failing_ep = {
        'task_id': 'task_opsd_ok',
        'rubric_kind': 'evolve_swe',
        'group_id': 'g1',
        'attempt_id': 'att_fail',
        'passed': False,
        'timed_out': False,
        'critical_failure': False,
        'reward': 0.0,
        'source_groups': ['sg_opsd_ok'],
        'verifier_summary': 'AssertionError on line 9',
        'turns': [
            {
                'turn_index': 0,
                'invocation_id': 'root',
                'messages': [{'role': 'user', 'content': 'Fix parser bug in app.py'}],
                'target': {'role': 'assistant', 'content': 'FAILED_STUDENT_WRONG_ANSWER'},
            },
        ],
    }

    twins = trl.collect_evolve_opsd_twins([passing_ep, failing_ep], excluded=frozenset({'held_task'}), step=3)
    assert len(twins) == 1
    assert twins[0]['answers_withheld'] is True
    assert all(t['verified'] is False for t in twins[0]['student_turns'])
    assert all(t['verified'] is True for t in twins[0]['verified_retry_turns'])

    # Also add an invalid twin with answers_withheld=False and a held twin: both MUST be dropped!
    bad_twin = {**twins[0], 'task_id': 'task_leaked', 'answers_withheld': False}
    held_twin = {**twins[0], 'task_id': 'held_task', 'source_group': 'held_task'}
    # Duplicate twin with same (task_id, verified_retry_attempt_id) MUST be deduped!
    dup_twin = dict(twins[0])

    ce_datums, stats = trl.build_opsd_twin_ce_datums(
        [twins[0], dup_twin, bad_twin, held_twin],
        renderer=None,
        tokenizer=tok,
        excluded=frozenset({'held_task'}),
        max_datums=8,
        action_weight=0.35,
        tinker_mod=fake_tinker,
    )
    assert stats['skipped_answers_not_withheld'] == 1
    assert stats['skipped_held'] == 1
    assert stats['twins_deduped'] == 1
    assert stats['masked_broken_turns'] == 1  # Turn 0 syntax error masked out!
    assert stats['repair_turns_used'] == 1    # Turn 1 verified recovery kept!
    assert stats['datums_built'] == 1
    assert len(ce_datums) == 1

    datum = ce_datums[0]
    weights = datum.loss_fn_inputs['weights']
    target_tokens = datum.loss_fn_inputs['target_tokens']
    assert len(weights) == len(target_tokens)
    # Prompt prefix strictly has 0.0 weight; positive weight ONLY on verified recovery action tokens!
    assert weights[0] == 0.0
    pos_indices = [i for i, w in enumerate(weights) if w > 0.0]
    assert pos_indices
    assert all(w == pytest.approx(0.35 * 1.25) for w in (weights[i] for i in pos_indices))
    decoded_action = tok.decode([target_tokens[i] for i in pos_indices])
    assert 'fixed' in decoded_action
    assert 'FAILED_STUDENT_WRONG_ANSWER' not in decoded_action
    assert 'secret frontier reasoning' not in tok.decode(datum.model_input.to_ints())

    # Verify _execute_tinker_fb_and_optim folds aux_ce_chunks into the SAME step before ONE optim_step!
    calls: list[tuple[str, int]] = []

    class _FakeTC:
        def forward_backward(self, chunk, loss_fn):
            calls.append((str(loss_fn), len(chunk)))
            return _FakeFuture(SimpleNamespace(metrics={'loss:mean': 0.42}))

        def optim_step(self, adam_params):
            _ = adam_params
            calls.append(('optim_step', 1))
            return _FakeFuture(SimpleNamespace())

    rl_chunk = [fake_tinker.Datum(fake_tinker.ModelInput.from_ints([1, 2, 3]), {'target_tokens': [2, 3]})]
    _tc, _sc, metrics = trl._execute_tinker_fb_and_optim(
        _FakeTC(),
        [rl_chunk],
        loss_fn='gspo',
        adam_params={'lr': 1e-5},
        step=3,
        aux_ce_chunks=[ce_datums],
    )
    assert calls == [('gspo', 1), ('cross_entropy', 1), ('optim_step', 1)]
    assert metrics['opsd_ce_datums'] == 1
    assert metrics['opsd_ce_chunks'] == 1


def test_build_opsd_twin_ce_datums_filters_bloated_twins_and_caps_per_twin():
    tok = _WordTokenizer()
    fake_tinker = _FakeTinkerMod()

    def _mk_twin(tid: str, n_turns: int, tag: str) -> dict:
        turns = []
        for idx in range(n_turns):
            turns.append({
                'verified': True,
                'prompt': [{'role': 'user', 'content': f'Solve {tid} turn {idx}'}],
                'tools': [],
                'target': {'role': 'assistant', 'content': f'{tag}_turn_{idx}'},
            })
        return {
            'task_id': tid,
            'verified_retry_attempt_id': f'retry_{tid}',
            'source_group': f'sg_{tid}',
            'split': 'train',
            'answers_withheld': True,
            'student_turns': [],
            'verified_retry_turns': turns,
        }

    bloated = _mk_twin('bloated_25', 25, 'BLOATED')
    medium = _mk_twin('medium_6', 6, 'MEDIUM')
    concise = _mk_twin('concise_3', 3, 'CONCISE')

    ce_datums, stats = trl.build_opsd_twin_ce_datums(
        [bloated, medium, concise],
        renderer=None,
        tokenizer=tok,
        max_datums=4,
        action_weight=0.12,
        max_episode_turns=16,
        max_datums_per_twin=2,
        tinker_mod=fake_tinker,
    )
    assert stats['skipped_bloated_twins'] == 1
    assert stats['datums_built'] == 4
    decoded = [
        tok.decode([t for t, w in zip(d.loss_fn_inputs['target_tokens'], d.loss_fn_inputs['weights']) if w > 0.0])
        for d in ce_datums
    ]
    assert all('BLOATED' not in s for s in decoded)
    # Concise twin comes first (capped at 2 datums), then medium twin fills the remaining 2 slots.
    assert sum('CONCISE' in s for s in decoded) == 2
    assert sum('MEDIUM' in s for s in decoded) == 2
    assert 'CONCISE' in decoded[0]


def test_apply_reference_kl_to_grpo_datums_shapes_only_completion_tokens_and_logs_k3_kl():
    fake_tinker = _FakeTinkerMod()
    seen_calls: list[tuple[list[int], int | None]] = []

    class _FakeRefClient:
        def compute_logprobs(self, prompt, prompt_logprobs_last_n=None):
            ids = prompt.to_ints()
            seen_calls.append((ids, prompt_logprobs_last_n))
            # Return None for prefix tokens and exact ref_lp = -2.0 for completion tokens
            # full_ids = [10, 11, 20, 21] -> indices 2, 3 are completion targets (j=1, 2)
            return _FakeFuture([None, None, -2.0, -3.0])

    # input_ids=[10, 11, 20], target_ids=[11, 20, 21] -> full_ids=[10, 11, 20, 21]
    # j=0 is prompt token (mask=0, adv=0), j=1,2 are completion tokens (mask=1, samp_lp=-1.0,-1.0)
    datum = fake_tinker.Datum(
        fake_tinker.ModelInput.from_ints([10, 11, 20]),
        {
            'target_tokens': [11, 20, 21],
            'logprobs': [0.0, -1.0, -1.0],
            'advantages': [0.0, 1.0, 1.0],
            'sequence_ratio_mask': [0.0, 1.0, 1.0],
        },
    )
    stats = trl.apply_reference_kl_to_grpo_datums(
        [datum],
        ref_client=_FakeRefClient(),
        kl_coef=0.1,
        kl_clip=5.0,
        tinker_mod=fake_tinker,
    )
    assert seen_calls == [([10, 11, 20, 21], 2)]
    assert stats['kl_tokens_scored'] == 2
    assert stats['kl_datums_scored'] == 1
    assert stats['kl_datums_failed'] == 0
    assert stats['mean_kl_to_ref'] > 0.0
    assert stats['mean_log_ratio_to_ref'] == pytest.approx(1.5)
    # Prompt token j=0 stays 0.0; j=1,2 use zero-mean k3-gradient shaping:
    # adv + beta * (exp(log_ref - log_old) - 1)
    import math as _math
    exp_j1 = 1.0 + 0.1 * (_math.exp(-1.0) - 1.0)
    exp_j2 = 1.0 + 0.1 * (_math.exp(-2.0) - 1.0)
    assert stats['kl_estimator'] == 'k3_grad'
    assert stats['mean_kl_scale'] == pytest.approx(1.0)
    assert datum.loss_fn_inputs['advantages'] == pytest.approx([0.0, exp_j1, exp_j2])


# --------------------------------------------------------------------------- Item 1: Hindsight Hints


def test_hindsight_hint_extraction_privileged_injection_and_student_stripping():
    # Verified passing episode with a secret terminal return_result value that MUST be withheld!
    solved_ep = {
        'task_id': 'fam_math_solved_1',
        'task_family': 'repo_debug_family',
        'source_groups': ['sg_solved_1'],
        'passed': True,
        'timed_out': False,
        'critical_failure': False,
        'turns': [
            {
                'turn_index': 0,
                'invocation_id': 'root',
                'messages': [{'role': 'user', 'content': 'Find root cause in repo'}],
                'target': {
                    'role': 'assistant',
                    'tool_calls': [{'id': 'c1', 'type': 'function', 'function': {'name': 'grep_files', 'arguments': '{"q":"bug"}'}}],
                },
            },
            {
                'turn_index': 1,
                'invocation_id': 'root',
                'messages': [
                    {'role': 'user', 'content': 'Find root cause in repo'},
                    {'role': 'assistant', 'tool_calls': [{'id': 'c1', 'type': 'function', 'function': {'name': 'grep_files', 'arguments': '{"q":"bug"}'}}]},
                    {'role': 'tool', 'tool_call_id': 'c1', 'content': 'Error: path missing'},
                    {'role': 'assistant', 'tool_calls': [{'id': 'c2', 'type': 'function', 'function': {'name': 'run_pytest', 'arguments': '{"path":"tests/"}'}}]},
                    {'role': 'tool', 'tool_call_id': 'c2', 'content': '1 passed'},
                ],
                'target': {
                    'role': 'assistant',
                    'tool_calls': [{
                        'id': 'c3',
                        'type': 'function',
                        'function': {
                            'name': 'return_result',
                            'arguments': json.dumps({'status': 'success', 'value': 'SECRET_ORACLE_ANSWER_99182'}),
                        },
                    }],
                },
            },
        ],
    }

    hint = trl.extract_hindsight_hint_from_episode(solved_ep, step=2)
    assert hint is not None
    assert hint['answers_withheld'] is True
    assert 'run_pytest' in hint['procedure_tools']
    assert 'SECRET_ORACLE_ANSWER_99182' not in hint['hint_text']

    bank = trl.HindsightHintBank(excluded=frozenset({'held_secret_task'}))
    assert bank.record_episodes([solved_ep], step=2) == 1

    # Same-family sibling receives the hint; same task & held task do NOT.
    sibling_hints = bank.hints_for_task({'id': 'fam_math_sibling_2', 'family': 'repo_debug_family', 'source_groups': ['sg_sib_2']})
    assert len(sibling_hints) == 1
    assert sibling_hints[0]['task_id'] == 'fam_math_solved_1'
    assert bank.hints_for_task({'id': 'fam_math_solved_1', 'family': 'repo_debug_family'}) == []
    assert bank.hints_for_task({'id': 'held_secret_task', 'family': 'repo_debug_family'}) == []

    # Verify TinkerSamplingProxy injects ONLY on teacher/architect retry turns and strips on student turns/captures!
    from tml_renderers import chat as tr_chat, tinker as tr_tinker
    from tml_renderers.renderers import Inkling2

    renderer = Inkling2()
    base_msgs = [{'role': 'system', 'content': 'You are a SWE agent.'}, {'role': 'user', 'content': 'Fix test failure.'}]
    full_ml = tr_chat.MessageList.from_openai_chat_dicts(base_msgs + [{'role': 'assistant', 'content': 'ok'}])
    ex = renderer.render_for_sft(full_ml)[0]
    mi_full, _ = tr_tinker.training_example_to_tinker_model_input_and_weights(ex)
    full_toks = [int(t) for c in mi_full.chunks for t in c.tokens]
    _, base_prompt_ids, _ = trl.render_oai_request_to_inkling(base_msgs, None, renderer)
    comp_toks = full_toks[len(base_prompt_ids):]
    comp_lps = [-0.1] * len(comp_toks)

    seen_prompts: list[list[int]] = []

    class _FakeSampler:
        def sample(self, model_input, num_samples, sampling_params):
            _ = (num_samples, sampling_params)
            seen_prompts.append([int(t) for ch in model_input.chunks for t in ch.tokens])
            return _FakeFuture(SimpleNamespace(sequences=[SimpleNamespace(tokens=comp_toks, logprobs=comp_lps)]))

    proxy = trl.TinkerSamplingProxy(_FakeSampler(), renderer, renderer.tokenizer, model_label='tinker://test')
    proxy.configure_episode('ep_hint_test')
    proxy.set_episode_hindsight_hints('ep_hint_test', sibling_hints, inject_on_retry_only=True, rubric_kind='evolve_architect')

    # 1. Normal student turn -> hint MUST NOT be injected!
    proxy._handle_chat_completion('ep_hint_test', {'messages': base_msgs})
    # 2. Teacher / retry turn -> hint MUST be injected to sampler, AND stripped from recorded student messages!
    proxy._handle_chat_completion('ep_hint_test', {'messages': base_msgs, 'jolt_role': 'teacher'})

    turns = proxy.pop_captures('ep_hint_test')
    assert len(turns) == 2
    assert turns[0].get('privileged_hindsight_injected') is None
    assert turns[1].get('privileged_hindsight_injected') is True
    # Teacher prompt saw more tokens (the privileged hindsight block), student prompt did not!
    assert len(seen_prompts[1]) > len(seen_prompts[0])
    # Recorded messages and student_prompt_ids on the teacher turn MUST be stripped of privileged hints!
    assert all(trl.PRIVILEGED_HINDSIGHT_OPEN not in str(m.get('content') or '') for m in turns[1]['messages'])
    assert turns[1]['student_prompt_ids'] == base_prompt_ids

    # Rollout-level student-form stripping also strips JOLT privileged prompt segments!
    stripped = trl.strip_privileged_hindsight_from_rollout({
        'turns': [{
            'messages': trl.inject_privileged_hindsight_into_messages(base_msgs, trl.format_privileged_hindsight_block(sibling_hints)),
            'student_prompt_ids': base_prompt_ids,
            'sampling': {
                'prompt': [{'token_ids': [1, 2]}, {'token_ids': [99, 100], 'privileged': True}],
                'privileged': {'mode': 'text'},
            },
        }],
    })
    t0 = stripped['turns'][0]
    assert len(t0['messages']) == len(base_msgs)
    assert t0['sampling']['prompt'] == [{'token_ids': [1, 2]}]
    assert 'privileged' not in t0['sampling']
    assert t0['prompt_ids'] == base_prompt_ids


# --------------------------------------------------------------------------- Item 4: Targeted Weakness Replay


def test_weakness_replay_boosts_failing_families_and_respects_public_10x_exclusions(tmp_path: Path):
    pub_excl_path = REPO / 'training' / 'public-10x-benchmark-exclusions.json'
    assert pub_excl_path.is_file()
    pub_data = json.loads(pub_excl_path.read_text(encoding='utf-8'))
    sample_excluded_id = None
    for key in ('excludedIds', 'excluded_ids', 'task_ids', 'slugs', 'db_ids', 'source_groups'):
        vals = pub_data.get(key)
        if isinstance(vals, list) and vals:
            sample_excluded_id = str(vals[0])
            break
    if sample_excluded_id is None and isinstance(pub_data.get('benchmarks'), dict):
        for binfo in pub_data['benchmarks'].values():
            if not isinstance(binfo, dict):
                continue
            for key in ('excluded_ids', 'task_ids', 'slugs', 'db_ids', 'source_groups', 'doc_ids', 'question_ids'):
                vals = binfo.get(key)
                if isinstance(vals, list) and vals:
                    sample_excluded_id = str(vals[0])
                    break
            if sample_excluded_id:
                break
    assert sample_excluded_id, 'Expected at least one exclusion ID in public-10x-benchmark-exclusions.json'

    excluded = frozenset({sample_excluded_id, 'explicit_held_weak'})

    # Write a recorded-rollouts.jsonl showing strict_repo_pipeline failing repeatedly while easy_math passes!
    rec_path = tmp_path / 'recorded-rollouts.jsonl'
    rec_rows = [
        {'task_id': 'repo_fail_0', 'task_family': 'strict_repo_pipeline', 'passed': False, 'timed_out': False, 'outcome': 'task_failure'},
        {'task_id': 'repo_fail_0', 'task_family': 'strict_repo_pipeline', 'passed': False, 'timed_out': True, 'outcome': 'timeout'},
        {'task_id': 'math_ok_0', 'task_family': 'easy_math', 'passed': True, 'timed_out': False, 'outcome': 'task_success'},
        {'task_id': 'math_ok_1', 'task_family': 'easy_math', 'passed': True, 'timed_out': False, 'outcome': 'task_success'},
    ]
    rec_path.write_text('\n'.join(json.dumps(r) for r in rec_rows) + '\n', encoding='utf-8')

    pool = [
        {'id': sample_excluded_id, 'family': 'strict_repo_pipeline', 'source_groups': [sample_excluded_id]},
        {'id': 'explicit_held_weak', 'family': 'strict_repo_pipeline', 'source_groups': ['explicit_held_weak']},
        {'id': 'repo_fail_0', 'family': 'strict_repo_pipeline', 'source_groups': ['sg_rf0']},
        {'id': 'repo_sibling_1', 'family': 'strict_repo_pipeline', 'source_groups': ['sg_rs1']},
        {'id': 'math_ok_0', 'family': 'easy_math', 'source_groups': ['sg_m0']},
        {'id': 'math_ok_1', 'family': 'easy_math', 'source_groups': ['sg_m1']},
    ]
    sched = trl.RubricBatchScheduler(
        {'repo_swe': pool},
        {'repo_swe': 1.0},
        seed=42,
        curriculum_v2=False,
        weakness_replay=True,
        weakness_replay_share=1.0,  # Always trigger weakness replay to verify deterministic targeting + exclusion!
        excluded=excluded,
    )
    loaded_cnt = sched.weakness_tracker.load_from_recorded_rollouts(rec_path, excluded=excluded)
    assert loaded_cnt == 4
    assert 'strict_repo_pipeline' in sched.weakness_tracker.weak_families()
    assert 'easy_math' not in sched.weakness_tracker.weak_families()

    drawn = sched.next_batch(10)
    drawn_ids = [row['id'] for _, row in drawn]
    # Fail-closed: NEVER draw public-10x-benchmark-exclusions or explicit held IDs!
    assert sample_excluded_id not in drawn_ids
    assert 'explicit_held_weak' not in drawn_ids
    # Actively targets the weak family (and prioritizes unseen sibling repo_sibling_1 over solved easy_math)!
    assert all(row['family'] == 'strict_repo_pipeline' for _, row in drawn)
    assert 'repo_sibling_1' in drawn_ids
    assert sched.weakness_replay_draws == 10


# --------------------------------------------------------------------------- Items 5 & 6: exp0_sft.py


def test_exp0_sft_compiler_joint_auto_detection_and_legacy_resume_safety(tmp_path: Path):
    tok = _WordTokenizer()
    header_text = (
        'You are inside this call: solveTask(x)\n\n'
        'Instructions:\n'
        + ' '.join(f'rule_{i}' for i in range(40))
        + '\n\nIn eval you can use tools.\nAssistant answer'
    )
    h_ids = np.array(tok.encode(header_text), dtype=np.int64)
    chain_with_header = {
        'ids': h_ids,
        'segs': [(len(h_ids) - 2, 2, {'sample': np.array([1, 2], dtype=np.int64)})],
    }
    plain_ids = np.array(tok.encode('Just a plain prompt without any natlang header at all'), dtype=np.int64)
    chain_plain = {
        'ids': plain_ids,
        'segs': [(len(plain_ids) - 2, 2, {'sample': np.array([1, 2], dtype=np.int64)})],
    }

    args_on = SimpleNamespace(compiler_joint=True, compiler_compress_body_only=True, allow_fresh_compiler_on_resume=False)
    args_off = SimpleNamespace(compiler_joint=False, compiler_compress_body_only=True, allow_fresh_compiler_on_resume=False)

    # 1. Auto-enables when chains carry repeated Natlang call-site headers.
    en_hdr, info_hdr = exp0_sft.resolve_compiler_joint_enable(args_on, [chain_with_header], tokenizer=tok)
    assert en_hdr is True and info_hdr['matched_chains'] == 1

    # 2. Auto-skips cleanly on headerless corpora (zero wasted overhead).
    en_plain, info_plain = exp0_sft.resolve_compiler_joint_enable(args_on, [chain_plain], tokenizer=tok)
    assert en_plain is False and info_plain['reason'] == 'no_compressible_headers'

    # 3. Opt-out (--no-compiler-joint) always disables.
    en_off, info_off = exp0_sft.resolve_compiler_joint_enable(args_off, [chain_with_header], tokenizer=tok)
    assert en_off is False and info_off['reason'] == 'disabled_by_flag'

    # 4. Warm-start legacy --resume state (without compiler-hook-state.pt) skips safely when default-on,
    #    while explicit --compiler-joint still enters the strict resume path.
    legacy_state_dir = tmp_path / 'legacy-learner-state'
    legacy_state_dir.mkdir(parents=True, exist_ok=True)
    (legacy_state_dir / 'learner_manifest.json').write_text(
        json.dumps({'learner_step': 10, 'trainer_state': {'ambient_mode': 'additive'}}),
        encoding='utf-8',
    )
    en_leg_auto, info_leg_auto = exp0_sft.resolve_compiler_joint_enable(
        args_on, [chain_with_header], tokenizer=tok, state_dir=legacy_state_dir, resume=True, explicit_cli=False,
    )
    assert en_leg_auto is False and info_leg_auto['reason'] == 'legacy_resume_without_compiler_sidecar'

    en_leg_explicit, _ = exp0_sft.resolve_compiler_joint_enable(
        args_on, [chain_with_header], tokenizer=tok, state_dir=legacy_state_dir, resume=True, explicit_cli=True,
    )
    assert en_leg_explicit is True


def test_maybe_train_decision_head_for_checkpoint_auto_discovers_and_invokes_trainer(tmp_path: Path):
    ckpt_dir = tmp_path / 'sft-run'
    ckpt_dir.mkdir(parents=True, exist_ok=True)
    ckpt_file = ckpt_dir / 'checkpoint.pt'
    ckpt_file.write_bytes(b'stub')
    base_dir = tmp_path / 'base-model'
    base_dir.mkdir(parents=True, exist_ok=True)

    # 1. Skips cleanly when disabled or when no decision-rows file exists.
    assert exp0_sft.maybe_train_decision_head_for_checkpoint(ckpt_file, base_dir, enabled=False)['status'] == 'skipped'
    res_missing = exp0_sft.maybe_train_decision_head_for_checkpoint(ckpt_file, base_dir)
    assert res_missing['status'] == 'skipped' and res_missing['reason'] == 'no_decision_rows'

    # 2. Skips when fewer than min_rows valid decision rows exist.
    rows_file = ckpt_dir / 'decision-rows.jsonl'
    rows_file.write_text(
        json.dumps({'id': 'd0', 'options': ['yes', 'no'], 'label': 0}) + '\n',
        encoding='utf-8',
    )
    res_few = exp0_sft.maybe_train_decision_head_for_checkpoint(ckpt_file, base_dir, min_rows=4)
    assert res_few['status'] == 'skipped' and res_few['reason'] == 'insufficient_decision_rows' and res_few['rows'] == 1

    # 3. Auto-discovers sibling decision-rows.jsonl and invokes train_decision_head.py with exact args!
    rows_file.write_text(
        '\n'.join(json.dumps({'id': f'd{i}', 'options': ['a', 'b'], 'label': i % 2}) for i in range(10)) + '\n',
        encoding='utf-8',
    )
    invoked: list[list[str]] = []
    res_ok = exp0_sft.maybe_train_decision_head_for_checkpoint(
        ckpt_file,
        base_dir,
        min_rows=8,
        extra_args=['--epochs', '1'],
        runner=lambda cmd: invoked.append(list(cmd)),
    )
    assert res_ok['status'] == 'trained'
    assert res_ok['rows'] == 10
    assert len(invoked) == 1
    cmd = invoked[0]
    assert cmd[1].endswith('train_decision_head.py')
    assert '--checkpoint' in cmd and str(ckpt_file) in cmd
    assert '--base' in cmd and str(base_dir) in cmd
    assert '--train-jsonl' in cmd and str(rows_file) in cmd
    assert '--out-dir' in cmd and str(ckpt_dir / 'decision-head') in cmd
    assert '--epochs' in cmd and '1' in cmd


# --------------------------------------------------------------------------- Adversarial Audit Regression Tests


def test_evolve_swe_passes_no_architect_flag_when_architect_disabled(tmp_path: Path):
    """evolve_swe (use_architect=False) MUST pass --no-architect because ts-host defaults --architect ON."""
    domain_dir = tmp_path / 'domain'
    domain_dir.mkdir(parents=True)
    (domain_dir / 'natlang.json').write_text('{"name":"demo"}\n', encoding='utf-8')
    fake_cli = tmp_path / 'main.js'
    fake_cli.write_text('// stub\n', encoding='utf-8')

    seen_cmds: list[list[str]] = []

    class _StubProxy:
        worker_endpoint = None

        def configure_episode(self, *args, **kwargs):
            pass

        def get_sampling_client(self):
            return None, 'tinker://stub'

        def episode_server_root(self, ep_key: str) -> str:
            return f'http://127.0.0.1:9999/{ep_key}'

        def pop_episode_captures(self, ep_key: str):
            _ = ep_key
            return [], []

    def _fake_run(cmd, **kwargs):
        _ = kwargs
        seen_cmds.append(list(cmd))
        return SimpleNamespace(returncode=0, stdout='{"results":[{"initialPassed":true,"finalPassed":true}]}', stderr='')

    task_row = {'id': 'swe_task_1', 'family': 'swe_demo', 'source_groups': ['sg1']}
    trl.run_evolve_swe_group(
        task_row,
        group_id='g_swe',
        group_size=1,
        work_dir=tmp_path / 'work_swe',
        proxy=_StubProxy(),
        rubric_kind='evolve_swe',
        enable_architect=False,
        evolve_domain=domain_dir,
        evolve_cli_path=fake_cli,
        subprocess_run_fn=_fake_run,
    )
    assert len(seen_cmds) == 1
    assert '--no-architect' in seen_cmds[0]
    assert '--architect' not in seen_cmds[0]

    trl.run_evolve_swe_group(
        task_row,
        group_id='g_arch',
        group_size=1,
        work_dir=tmp_path / 'work_arch',
        proxy=_StubProxy(),
        rubric_kind='evolve_architect',
        enable_architect=True,
        evolve_domain=domain_dir,
        evolve_cli_path=fake_cli,
        subprocess_run_fn=_fake_run,
    )
    assert len(seen_cmds) == 2
    assert '--architect' in seen_cmds[1]
    assert '--no-architect' not in seen_cmds[1]


def test_family_extraction_from_metadata_and_curriculum_and_legacy_scheduler_resume(tmp_path: Path):
    """HindsightHintBank & WeaknessReplayTracker read metadata.task_family & curriculum.rl.family,
    and legacy scheduler-state.json resume preserves bootstrapped weakness_tracker state."""
    # 1. Episode recorded by TrajectoryRecorder stores task_family under metadata.task_family
    rec_pass_row = {
        'task_id': 'rec_meta_pass_1',
        'metadata': {'task_family': 'metadata_debug_fam'},
        'source_groups': ['sg_meta_1'],
        'passed': True,
        'timed_out': False,
        'turns': [
            {
                'turn_index': 0,
                'invocation_id': 'root',
                'messages': [{'role': 'user', 'content': 'Check files'}],
                'target': {
                    'role': 'assistant',
                    'tool_calls': [{'id': 'c1', 'type': 'function', 'function': {'name': 'inspect_repo', 'arguments': '{}'}}],
                },
            },
        ],
    }
    hint = trl.extract_hindsight_hint_from_episode(rec_pass_row, step=1)
    assert hint is not None
    assert hint['family'] == 'metadata_debug_fam'

    # 2. Task row with family only under curriculum.rl.family
    curr_task_row = {
        'id': 'rec_meta_sib_2',
        'curriculum': {'rl': {'family': 'metadata_debug_fam', 'level': 2}},
        'source_groups': ['sg_meta_2'],
    }
    assert trl._extract_task_family(curr_task_row) == 'metadata_debug_fam'
    bank = trl.HindsightHintBank()
    assert bank.record_episodes([rec_pass_row], step=1) == 1
    assert len(bank.hints_for_task(curr_task_row)) == 1

    # 3. WeaknessReplayTracker reads metadata.task_family from recorded-rollouts.jsonl & record_episodes
    rec_path = tmp_path / 'recorded-rollouts.jsonl'
    rec_rows = [
        {'task_id': 'fail_m1', 'metadata': {'task_family': 'meta_weak_fam'}, 'passed': False, 'timed_out': False},
        {'task_id': 'fail_m2', 'curriculum': {'rl': {'family': 'curr_weak_fam'}}, 'passed': False, 'timed_out': False},
    ]
    rec_path.write_text('\n'.join(json.dumps(r) for r in rec_rows) + '\n', encoding='utf-8')

    pool = [
        {'id': 'sib_m', 'curriculum': {'rl': {'family': 'meta_weak_fam'}}},
        {'id': 'sib_c', 'curriculum': {'rl': {'family': 'curr_weak_fam'}}},
    ]
    sched = trl.RubricBatchScheduler(
        {'repo_swe': pool},
        {'repo_swe': 1.0},
        seed=7,
        curriculum_v2=False,
        weakness_replay=True,
        weakness_replay_share=1.0,
    )
    assert sched.weakness_tracker.load_from_recorded_rollouts(rec_path) == 2
    assert 'meta_weak_fam' in sched.weakness_tracker.weak_families()
    assert 'curr_weak_fam' in sched.weakness_tracker.weak_families()

    # record_episodes also extracts metadata.task_family
    sched.weakness_tracker.record_episodes([
        {'task_id': 'live_fail_3', 'metadata': {'task_family': 'live_meta_fam'}, 'passed': False, 'timed_out': False},
    ])
    assert 'live_meta_fam' in sched.weakness_tracker.weak_families()

    # 4. Legacy scheduler-state.json (without weakness_state) MUST NOT wipe bootstrapped weakness_tracker!
    legacy_state = {
        'schema': 'natlang.tinker-scheduler-state/1',
        'step': 4,
        'cursors': {'repo_swe': 1},
        'task_visits': {},
        'pending_contrast_partners': [],
    }
    assert sched.load_state_dict(legacy_state) == 4
    assert 'meta_weak_fam' in sched.weakness_tracker.weak_families()
    assert 'curr_weak_fam' in sched.weakness_tracker.weak_families()
    assert 'live_meta_fam' in sched.weakness_tracker.weak_families()


def test_zero_privileged_hindsight_leakage_into_student_turns_and_grpo_exact_turns():
    """Ordinary user prompts mentioning architect/retry/diagnose/repair MUST NOT receive privileged hindsight,
    and privileged turns MUST NEVER enter on-policy GRPO exact_turns while keeping student_prompt_ids on rec_turns."""
    ep_cfg = {'hindsight_retry_only': True, 'rubric_kind': 'evolve_architect'}

    # Ordinary user task prompt containing trigger-like words MUST NOT inject hindsight!
    tricky_student_msgs = [
        {'role': 'system', 'content': 'You are a software engineering executor.'},
        {'role': 'user', 'content': 'Please diagnose and repair the architect retry logic after verifier failure.'},
    ]
    assert trl._should_inject_privileged_hindsight({}, tricky_student_msgs, ep_cfg) is False
    # Explicit student role always stays False even with extra flags
    assert trl._should_inject_privileged_hindsight({'jolt_role': 'student', 'is_retry': True}, tricky_student_msgs, ep_cfg) is False

    # On-policy evolve_architect phase tags MUST NOT auto-inject privileged hindsight so Architect & Retry
    # Executor turns remain trainable in GRPO even after the hindsight hint bank fills!
    assert trl._should_inject_privileged_hindsight({'x_natlang_phase': 'architect'}, tricky_student_msgs, ep_cfg) is False
    assert trl._should_inject_privileged_hindsight({'x_natlang_phase': 'retry_executor'}, tricky_student_msgs, ep_cfg) is False
    # Explicit privileged roles/flags still inject hindsight cleanly
    assert trl._should_inject_privileged_hindsight({'jolt_role': 'architect'}, tricky_student_msgs, ep_cfg) is True
    assert trl._should_inject_privileged_hindsight({'jolt_role': 'teacher'}, tricky_student_msgs, ep_cfg) is True
    assert trl._should_inject_privileged_hindsight({'is_retry': True}, tricky_student_msgs, ep_cfg) is True
    assert trl._should_inject_privileged_hindsight({'hindsight_privileged': True}, tricky_student_msgs, ep_cfg) is True
    # On-policy evolveDomainArchitect turns MUST NOT auto-inject privileged hindsight when hint bank fills,
    # otherwise extract_evolve_exact_id_turns drops every Architect turn from GRPO training!
    arch_sys_msgs = [
        {'role': 'system', 'content': 'You are inside this call: evolveDomainArchitect(taskPrompt)'},
        {'role': 'user', 'content': 'Inspect the failed attempt.'},
    ]
    assert trl._should_inject_privileged_hindsight({}, arch_sys_msgs, ep_cfg) is False

    # extract_evolve_exact_id_turns MUST exclude privileged turns from GRPO exact_turns (both proxy & exec_row paths)
    # while preserving student_prompt_ids on rec_turns for OPSD!
    priv_msg = {'role': 'system', 'content': f'{trl.PRIVILEGED_HINDSIGHT_OPEN}\nhint\n{trl.PRIVILEGED_HINDSIGHT_CLOSE}', 'privileged': True}
    proxy_turns = [
        {
            'turn_index': 0,
            'invocation_id': 'inv_student',
            'invocation_role': 'root',
            'prompt_ids': [10, 11, 12],
            'completion_ids': [20, 21],
            'sampling_logprobs': [-0.1, -0.2],
            'messages': tricky_student_msgs,
            'assistant_message': {'role': 'assistant', 'content': 'student step'},
        },
        {
            'turn_index': 1,
            'invocation_id': 'inv_priv',
            'invocation_role': 'root',
            'privileged_hindsight_injected': True,
            'prompt_ids': [99, 98, 97, 10, 11, 12],
            'student_prompt_ids': [10, 11, 12],
            'completion_ids': [30, 31],
            'sampling_logprobs': [-0.3, -0.4],
            'messages': [priv_msg, *tricky_student_msgs],
            'assistant_message': {'role': 'assistant', 'content': 'teacher step'},
        },
    ]
    exact_turns, rec_turns = trl.extract_evolve_exact_id_turns(None, proxy_turns)
    assert len(exact_turns) == 1
    assert exact_turns[0]['invocation_id'] == 'inv_student'
    assert exact_turns[0]['prompt_ids'] == [10, 11, 12]
    assert len(rec_turns) == 2
    assert rec_turns[1]['student_prompt_ids'] == [10, 11, 12]
    assert rec_turns[1]['prompt_token_ids'] == [10, 11, 12]
    assert all(trl.PRIVILEGED_HINDSIGHT_OPEN not in str(m.get('content') or '') for m in rec_turns[1]['messages'])

    # Same guarantee on exec_row trajectory path
    exec_row = {
        'callId': 'root_call',
        'trajectory': [
            {
                'invocation_id': 'root_call',
                'context': tricky_student_msgs,
                'tools_offered': [],
                'model_response': {
                    'content': 'clean turn',
                    'finish_reason': 'stop',
                    'rl_sampling': {
                        'prompt_ids': [1, 2],
                        'completion_ids': [3],
                        'sampling_logprobs': [-0.1],
                    },
                },
            },
            {
                'invocation_id': 'root_call',
                'context': [priv_msg, *tricky_student_msgs],
                'tools_offered': [],
                'model_response': {
                    'content': 'priv turn',
                    'finish_reason': 'stop',
                    'rl_sampling': {
                        'prompt_ids': [90, 91, 1, 2],
                        'student_prompt_ids': [1, 2],
                        'completion_ids': [4],
                        'sampling_logprobs': [-0.2],
                        'privileged_hindsight_injected': True,
                    },
                },
            },
        ],
    }
    ex2, rec2 = trl.extract_evolve_exact_id_turns(exec_row, [])
    assert len(ex2) == 1
    assert ex2[0]['prompt_ids'] == [1, 2]
    assert len(rec2) == 2
    assert rec2[1]['student_prompt_ids'] == [1, 2]
    assert rec2[1]['prompt_token_ids'] == [1, 2]
    assert all(trl.PRIVILEGED_HINDSIGHT_OPEN not in str(m.get('content') or '') for m in rec2[1]['messages'])


def test_opsd_twin_ce_datums_skips_renderer_error_without_raw_json_fallback():
    """When a renderer is supplied and raises an exception, build_opsd_twin_ce_datums MUST skip the segment
    and NEVER fall back to raw json.dumps CE datums (renderer=None)."""
    tok = _WordTokenizer()
    fake_tinker = _FakeTinkerMod()

    class _ExplodingRenderer:
        def render_for_completion(self, _ml):
            raise RuntimeError('renderer parse failure')

    twin = {
        'schema': 'natlang.opsd-evolve-twin/1',
        'task_id': 't_render_err',
        'source_group': 'sg_render_err',
        'verified_retry_attempt_id': 'att_1',
        'answers_withheld': True,
        'verified_retry_turns': [
            {
                'turn_index': 0,
                'invocation_id': 'root',
                'verified': True,
                'prompt': [{'role': 'user', 'content': 'Fix app.py'}],
                'target': {'role': 'assistant', 'content': 'fixed'},
            },
        ],
    }
    ce_datums, stats = trl.build_opsd_twin_ce_datums(
        [twin],
        renderer=_ExplodingRenderer(),
        tokenizer=tok,
        excluded=frozenset(),
        max_datums=4,
        action_weight=0.35,
        tinker_mod=fake_tinker,
    )
    assert ce_datums == []
    assert stats['datums_built'] == 0
    assert stats['skipped_renderer_errors'] == 1


def test_validate_memetic_native_state_args_allows_librarian_without_registry_memetic_file(tmp_path: Path):
    """--librarian-tasks foo.jsonl (non-memetic rows) with default --include-memetic-tasks MUST NOT crash
    when the registry memetic tasks file does not exist, yet MUST still fail fast when it exists."""
    lib_only = tmp_path / 'librarian-only.jsonl'
    lib_only.write_text(json.dumps({'id': 'kb_1', 'kb_task': True, 'lesson': 'Check exit code'}) + '\n', encoding='utf-8')
    args_lib = trl.parse_args(['--work', str(tmp_path), '--librarian-tasks', str(lib_only)])
    assert args_lib.include_memetic_tasks is True
    assert args_lib._include_memetic_tasks_explicit is False

    # Missing registry file -> MUST NOT raise!
    trl.validate_memetic_native_state_args(
        args_lib,
        {'counterfactual_lift': 1.0},
        default_memetic_tasks_fn=lambda: str(tmp_path / 'nonexistent-memetic.jsonl'),
    )

    # Present registry file -> MUST fail fast when no native-state backend is configured!
    reg_mem = tmp_path / 'registry-memetic.jsonl'
    reg_mem.write_text('{}\n', encoding='utf-8')
    with pytest.raises(ValueError, match='--native-state-endpoint'):
        trl.validate_memetic_native_state_args(
            args_lib,
            {'counterfactual_lift': 1.0},
            default_memetic_tasks_fn=lambda: str(reg_mem),
        )


def test_grpo_state_every_zero_disables_saving_even_with_default_branch_states(tmp_path: Path):
    """grpo --state-every 0 MUST disable periodic learner-state saving even with default --branch-states 2."""
    import grpo

    state_dir = tmp_path / 'learner-state'
    branch_root = tmp_path / 'branches'

    # Default --branch-states 2 with --state-every 0 -> NEVER saves!
    for step in (1, 2, 5, 10):
        target, is_branch = grpo.resolve_learner_state_save_target(
            step, state_every=0, branch_states=2, state_dir=state_dir, branch_root=branch_root,
        )
        assert target is None and is_branch is False

    # --state-every 5 with --branch-states 2 -> saves ONLY on multiples of 5 into branch dir
    assert grpo.resolve_learner_state_save_target(
        3, state_every=5, branch_states=2, state_dir=state_dir, branch_root=branch_root,
    ) == (None, False)
    assert grpo.resolve_learner_state_save_target(
        5, state_every=5, branch_states=2, state_dir=state_dir, branch_root=branch_root,
    ) == (branch_root / 'state-step-00005', True)

    # --state-every 2 with --branch-states 0 -> saves to state_dir on even steps
    assert grpo.resolve_learner_state_save_target(
        2, state_every=2, state_dir=state_dir, branch_states=0, branch_root=branch_root,
    ) == (state_dir, False)


def test_evolve_swe_degrades_gracefully_when_native_state_worker_offline(tmp_path: Path, monkeypatch):
    """When an optional remote native-state worker goes offline mid-run, run_evolve_swe_group MUST NOT
    emit neuraleseServer=True into natlang-config/config.json (which would crash rollouts with HTTP 502)."""
    domain_dir = tmp_path / 'domain'
    domain_dir.mkdir(parents=True)
    (domain_dir / 'natlang.json').write_text('{"name":"demo"}\n', encoding='utf-8')
    fake_cli = tmp_path / 'main.js'
    fake_cli.write_text('// stub\n', encoding='utf-8')

    class _OfflineWorkerProxy:
        worker_endpoint = 'http://127.0.0.1:1'
        native_state_endpoint = 'http://127.0.0.1:1'

        def configure_episode(self, *args, **kwargs):
            pass

        def get_sampling_client(self):
            return None, 'tinker://stub'

        def episode_server_root(self, ep_key: str) -> str:
            return f'http://127.0.0.1:9999/{ep_key}'

        def pop_episode_captures(self, ep_key: str):
            _ = ep_key
            return [], []

    seen_cfg_exists: list[bool] = []

    def _fake_run(cmd, **kwargs):
        _ = kwargs
        cfg_file = Path(cmd[4]).parent / 'natlang-config' / 'config.json'
        seen_cfg_exists.append(cfg_file.exists())
        return SimpleNamespace(returncode=0, stdout='{"results":[{"initialPassed":true,"finalPassed":true}]}', stderr='')

    monkeypatch.setattr(trl, '_probe_native_state_endpoint_alive', lambda ep, **kw: False)
    trl.run_evolve_swe_group(
        {'id': 'swe_offline_1', 'family': 'swe_demo', 'source_groups': ['sg1']},
        group_id='g_offline',
        group_size=1,
        work_dir=tmp_path / 'work_offline',
        proxy=_OfflineWorkerProxy(),
        rubric_kind='evolve_swe',
        enable_architect=False,
        evolve_domain=domain_dir,
        evolve_cli_path=fake_cli,
        subprocess_run_fn=_fake_run,
    )
    assert seen_cfg_exists == [False]

    monkeypatch.setattr(trl, '_probe_native_state_endpoint_alive', lambda ep, **kw: True)
    trl.run_evolve_swe_group(
        {'id': 'swe_online_1', 'family': 'swe_demo', 'source_groups': ['sg1']},
        group_id='g_online',
        group_size=1,
        work_dir=tmp_path / 'work_online',
        proxy=_OfflineWorkerProxy(),
        rubric_kind='evolve_swe',
        enable_architect=False,
        evolve_domain=domain_dir,
        evolve_cli_path=fake_cli,
        subprocess_run_fn=_fake_run,
    )
    assert seen_cfg_exists == [False, True]


def test_apply_reference_kl_with_recovery_rebuilds_closed_ref_client():
    import torch
    import tinker

    class _ClosedRefClient:
        def compute_logprobs(self, *_a, **_kw):
            raise RuntimeError('Internal client holder is closed')

    class _HealthyRefClient:
        def compute_logprobs(self, model_input, prompt_logprobs_last_n=None):
            _ = prompt_logprobs_last_n
            n = sum(len(ch.tokens) for ch in model_input.chunks)
            return _FakeFuture([-0.5] * n)

    datum = tinker.Datum(
        model_input=tinker.ModelInput.from_ints([1, 2, 3, 4]),
        loss_fn_inputs={
            'target_tokens': tinker.TensorData.from_torch(torch.tensor([2, 3, 4, 5], dtype=torch.long)),
            'logprobs': tinker.TensorData.from_torch(torch.tensor([0.0, 0.0, -0.2, -0.3], dtype=torch.float32)),
            'advantages': tinker.TensorData.from_torch(torch.tensor([0.0, 0.0, 0.5, 0.5], dtype=torch.float32)),
            'sequence_ratio_mask': tinker.TensorData.from_torch(torch.tensor([0.0, 0.0, 1.0, 1.0], dtype=torch.float32)),
        },
    )
    recovered_calls = [0]

    def _recover():
        recovered_calls[0] += 1
        return _HealthyRefClient()

    stats, new_client = trl.apply_reference_kl_with_recovery(
        [datum],
        ref_client=_ClosedRefClient(),
        kl_coef=0.04,
        recover_client_fn=_recover,
        tinker_mod=tinker,
    )
    assert recovered_calls == [1]
    assert isinstance(new_client, _HealthyRefClient)
    assert stats['kl_ref_recovered'] is True
    assert stats['kl_datums_scored'] == 1
    assert stats['kl_datums_failed'] == 0
    assert stats['kl_tokens_scored'] == 2
    assert stats['mean_kl_to_ref'] > 0.0


def test_reference_kl_k3_grad_zero_expectation_clamping_and_episode_scale_invariance():
    import math
    import tinker
    import tinker_natlang as tn

    # 1. Exact zero-expectation property under pi_old: E_{y~pi_old}[exp(log_ref - log_old) - 1] == 0.
    pi_old = [0.1, 0.3, 0.6]
    pi_ref = [0.25, 0.5, 0.25]
    expected_delta = sum(p * (math.exp(math.log(q) - math.log(p)) - 1.0) for p, q in zip(pi_old, pi_ref))
    assert expected_delta == pytest.approx(0.0, abs=1e-12)

    # 2. Scale-matching with build_grpo_datums (episode_mean_loss + prompt_mean_loss):
    # Short passing episode (2 tokens) vs long failing episode (10 tokens): ep_unit_scale differs by 5x,
    # so KL penalty MUST also scale by ep_unit_scale * g_scale so KL-to-RL ratio is identical on both!
    rollouts = [
        {
            'task_id': 'kl_scale_t', 'group_id': 'g1', 'episode_id': 'ep_short',
            'prompt_ids': [1, 2], 'completion_ids': [10, 11],
            'sampling_logprobs': [-1.0, -1.0], 'reward': 1.0, 'passed': True,
        },
        {
            'task_id': 'kl_scale_t', 'group_id': 'g1', 'episode_id': 'ep_long',
            'prompt_ids': [1, 2], 'completion_ids': [20] * 10,
            'sampling_logprobs': [-1.0] * 10, 'reward': 0.0, 'passed': False,
        },
    ]
    datums, _ = tn.build_grpo_datums(
        rollouts, loss_fn='gspo', rl_think_weight=1.0,
        prompt_mean_loss=True, episode_mean_loss=True, episode_mean_max_scale=8.0, tinker_mod=tinker,
    )
    assert len(datums) == 2
    sc_short = tn.get_datum_kl_scale(datums[0])
    sc_long = tn.get_datum_kl_scale(datums[1])
    assert sc_short == pytest.approx(5.0 * sc_long, rel=1e-5)

    adv_before_short = float(datums[0].loss_fn_inputs['advantages'].to_torch()[-1])
    adv_before_long = float(datums[1].loss_fn_inputs['advantages'].to_torch()[-1])

    class _ConstRefClient:
        def compute_logprobs(self, model_input, prompt_logprobs_last_n=None):
            _ = prompt_logprobs_last_n
            n = sum(len(ch.tokens) for ch in model_input.chunks)
            return _FakeFuture([-2.0] * n)

    kl_stats = trl.apply_reference_kl_to_grpo_datums(
        datums, ref_client=_ConstRefClient(), kl_coef=0.1, kl_clip=5.0, tinker_mod=tinker,
    )
    assert kl_stats['kl_datums_scored'] == 2
    adv_after_short = float(datums[0].loss_fn_inputs['advantages'].to_torch()[-1])
    adv_after_long = float(datums[1].loss_fn_inputs['advantages'].to_torch()[-1])
    delta_short = adv_after_short - adv_before_short
    delta_long = adv_after_long - adv_before_long
    # KL delta ratio matches RL advantage scale ratio (5x), keeping KL-to-RL ratio invariant!
    assert delta_short / delta_long == pytest.approx(5.0, rel=1e-5)
    assert abs(delta_short / adv_before_short) == pytest.approx(abs(delta_long / adv_before_long), rel=1e-5)

    # 3. Extreme negative log_old - log_ref is safely clamped to +kl_clip (never exp(+10) explosion!).
    fake_tinker = _FakeTinkerMod()
    d_ext = fake_tinker.Datum(
        fake_tinker.ModelInput.from_ints([1, 2]),
        {'target_tokens': [2, 3], 'logprobs': [0.0, -15.0], 'advantages': [0.0, 0.0], 'sequence_ratio_mask': [0.0, 1.0]},
    )

    class _ExtremeRef:
        def compute_logprobs(self, _mi, prompt_logprobs_last_n=None):
            _ = prompt_logprobs_last_n
            return _FakeFuture([None, None, -0.1])

    trl.apply_reference_kl_to_grpo_datums([d_ext], ref_client=_ExtremeRef(), kl_coef=0.1, kl_clip=5.0, tinker_mod=fake_tinker)
    assert d_ext.loss_fn_inputs['advantages'][1] == pytest.approx(0.5)  # 0.1 * clamped 5.0


def test_weakness_replay_frontier_band_and_family_saturation_downweighting():
    tracker = trl.WeaknessReplayTracker()
    # Record 12 outcomes per family (>= min_saturated_attempts=12):
    # - frontier_fam: 50% fail (6 pass, 6 fail) -> peak frontier score 1.0!
    # - zero_pass_repo: 100% fail (0 pass, 12 fail) -> saturated fail, downweighted to 0.05!
    # - easy_dolci: 0% fail (12 pass, 0 fail) -> saturated pass, score 0.0!
    eps = []
    for i in range(12):
        eps.append({'task_id': f'f_{i}', 'task_family': 'frontier_fam', 'passed': (i % 2 == 0), 'timed_out': False})
        eps.append({'task_id': f'z_{i}', 'task_family': 'zero_pass_repo', 'passed': False, 'timed_out': False})
        eps.append({'task_id': f'e_{i}', 'task_family': 'easy_dolci', 'passed': True, 'timed_out': False})
    tracker.record_episodes(eps)

    ff = tracker.frontier_families()
    assert ff['frontier_fam'] == pytest.approx(1.0)
    assert ff['zero_pass_repo'] < 0.10
    assert 'easy_dolci' not in ff
    assert tracker.family_saturation_weight('frontier_fam') == pytest.approx(1.0)
    assert tracker.family_saturation_weight('zero_pass_repo') < 0.25
    assert tracker.family_saturation_weight('easy_dolci') < 0.25

    pool = [
        {'id': 'z_new', 'family': 'zero_pass_repo'},
        {'id': 'f_new', 'family': 'frontier_fam'},
        {'id': 'e_new', 'family': 'easy_dolci'},
    ]
    pick = tracker.select_weakness_candidate(pool, kind='evolve_swe', rng=None)
    assert pick is not None and pick[1]['id'] == 'f_new'

    # Scheduler family saturation downweighting avoids wasting draws on saturated families!
    big_pool = (
        [{'id': f'e_{i}', 'family': 'easy_dolci'} for i in range(10)]
        + [{'id': f'z_{i}', 'family': 'zero_pass_repo'} for i in range(10)]
        + [{'id': f'f_{i}', 'family': 'frontier_fam'} for i in range(10)]
    )
    sched = trl.RubricBatchScheduler(
        {'evolve_swe': big_pool},
        {'evolve_swe': 1.0},
        seed=11,
        curriculum_v2=False,
        weakness_replay=True,
        weakness_replay_share=0.0,  # Isolate family-saturation downweighting on normal draws!
    )
    sched.weakness_tracker.record_episodes(eps)
    drawn = [row['family'] for _, row in sched.next_batch(20)]
    assert drawn.count('frontier_fam') > drawn.count('easy_dolci')
    assert drawn.count('frontier_fam') > drawn.count('zero_pass_repo')


def test_dapo_dynamic_spread_backfill_and_cap():
    tasks = [{'id': f't{i}', 'family': 'swe'} for i in range(10)]
    sched = trl.RubricBatchScheduler(
        {'evolve_swe': tasks},
        {'evolve_swe': 1.0},
        seed=3,
        curriculum_v2=False,
        weakness_replay=False,
        domain_balanced_frontier=False,
        bucket_max_epochs={'evolve_swe': 1},
    )
    initial = sched.next_batch(2)  # t0, t1

    # t0, t1 have 0 spread (all fail); t2 has spread; t3 has 0 spread; t4 has spread -> stops at 2 spread groups!
    spread_ids = {'t2', 't4'}
    seen_ids: list[str] = []

    def _run_group(idx: int, item):
        _k, row = item
        tid = row['id']
        seen_ids.append(tid)
        gid = f's0001-t{idx:02d}'
        if tid in spread_ids:
            eps = [
                {'task_id': tid, 'group_id': gid, 'reward': 1.0, 'passed': True, 'timed_out': False},
                {'task_id': tid, 'group_id': gid, 'reward': 0.0, 'passed': False, 'timed_out': False},
            ]
        else:
            eps = [
                {'task_id': tid, 'group_id': gid, 'reward': 0.0, 'passed': False, 'timed_out': False},
                {'task_id': tid, 'group_id': gid, 'reward': 0.0, 'passed': False, 'timed_out': False},
            ]
        return [{'task_id': tid, 'group_id': gid}], eps

    turns, eps, backfilled = trl.collect_step_with_spread_backfill(
        initial,
        scheduler=sched,
        run_group_fn=_run_group,
        min_spread_groups=2,
        max_total_tasks=6,
        max_workers=1,
    )
    assert len(seen_ids) == 5  # t0, t1 + backfill t2, t3, t4
    assert backfilled == 3
    assert trl._count_spread_groups_in_episodes(eps) == 2
    assert len(turns) == 5

    # Opt-out min_spread_groups=0 draws zero backfill tasks.
    seen_optout: list[str] = []
    _, _, bf_off = trl.collect_step_with_spread_backfill(
        [('evolve_swe', {'id': 'x0'})],
        scheduler=sched,
        run_group_fn=lambda i, it: (seen_optout.append(it[1]['id']) or [{'task_id': it[1]['id']}], [{'task_id': it[1]['id'], 'group_id': 'g', 'reward': 0.0, 'passed': False, 'timed_out': False}]),
        min_spread_groups=0,
        max_total_tasks=5,
    )
    assert bf_off == 0 and seen_optout == ['x0']


def test_opsd_turn_selection_prioritizes_solution_and_final_turns_over_read_boilerplate():
    tok = _WordTokenizer()
    fake_tinker = _FakeTinkerMod()
    twin = {
        'task_id': 'opsd_prio_1',
        'verified_retry_attempt_id': 'retry_p1',
        'source_group': 'sg_p1',
        'split': 'train',
        'answers_withheld': True,
        'student_turns': [],
        'verified_retry_turns': [
            {
                'verified': True,
                'prompt': [{'role': 'user', 'content': 'Fix bug'}],
                'target': {'role': 'assistant', 'content': '', 'tool_calls': [{'id': 'c0', 'type': 'function', 'function': {'name': 'read_file', 'arguments': '{"path":"READ_BOILERPLATE_0"}'}}]},
            },
            {
                'verified': True,
                'prompt': [{'role': 'user', 'content': 'Fix bug'}],
                'target': {'role': 'assistant', 'content': '', 'tool_calls': [{'id': 'c1', 'type': 'function', 'function': {'name': 'read_file', 'arguments': '{"path":"READ_BOILERPLATE_1"}'}}]},
            },
            {
                'verified': True,
                'prompt': [{'role': 'user', 'content': 'Fix bug'}],
                'target': {'role': 'assistant', 'content': '', 'tool_calls': [{'id': 'c2', 'type': 'function', 'function': {'name': 'write_file', 'arguments': '{"path":"SOLUTION_WRITE_2"}'}}]},
            },
            {
                'verified': True,
                'prompt': [{'role': 'user', 'content': 'Fix bug'}],
                'target': {'role': 'assistant', 'content': '', 'tool_calls': [{'id': 'c3', 'type': 'function', 'function': {'name': 'return_result', 'arguments': '{"value":"FINAL_RETURN_3"}'}}]},
            },
        ],
    }
    ce_datums, stats = trl.build_opsd_twin_ce_datums(
        [twin], renderer=None, tokenizer=tok, max_datums=2, max_datums_per_twin=2, tinker_mod=fake_tinker,
    )
    assert stats['datums_built'] == 2
    decoded = [
        tok.decode([t for t, w in zip(d.loss_fn_inputs['target_tokens'], d.loss_fn_inputs['weights']) if w > 0.0])
        for d in ce_datums
    ]
    assert 'FINAL_RETURN_3' in decoded[0]
    assert 'SOLUTION_WRITE_2' in decoded[1]
    assert all('READ_BOILERPLATE' not in s for s in decoded)


def test_capture_topk_logprobs_defaults_false_with_cli_opt_in(tmp_path: Path):
    args_def = trl.parse_args(['--work', str(tmp_path)])
    assert args_def.capture_topk_logprobs is False
    args_in = trl.parse_args(['--work', str(tmp_path), '--capture-topk-logprobs'])
    assert args_in.capture_topk_logprobs is True
    proxy = trl.TinkerSamplingProxy(object(), object(), object())
    assert proxy.capture_topk_logprobs == 0


def test_v23_parent_family_saturation_adaptive_buckets_backfill_and_lr_schedule(tmp_path: Path):
    # 1. Parent-family rollup throttles split easy micro-families (e.g. synth_long_context:*).
    tracker = trl.WeaknessReplayTracker()
    eps = []
    for sub in ('support_tickets:group_argmax', 'transaction_ledger:group_argmin', 'sensor_logs:count'):
        for i in range(4):
            eps.append({'task_id': f'ko_syn_{sub}_{i}', 'task_family': f'synth_long_context:{sub}', 'passed': True, 'timed_out': False})
    tracker.record_episodes(eps)
    # Each raw micro-family has only 4 obs (<12), yet parent `synth_long_context` has 12 obs at 100% pass -> 0.05!
    assert tracker.family_saturation_weight('synth_long_context:support_tickets:group_argmax') == pytest.approx(0.05)
    assert tracker.family_saturation_weight('synth_long_context:unseen_variant') == pytest.approx(0.05)

    # 2. Adaptive bucket weights throttle >=75% all-pass buckets and ~0% dead-end buckets, and persist across save/load.
    sched = trl.RubricBatchScheduler(
        {
            'evolve_swe': [{'id': f'swe_{i}', 'family': 'da_bird'} for i in range(20)],
            'program_authoring': [{'id': f'pa_{i}', 'family': 'inv'} for i in range(20)],
            'evolve_game_arena': [{'id': f'ga_{i}', 'family': 'fleet'} for i in range(20)],
        },
        {'evolve_swe': 0.6, 'program_authoring': 0.2, 'evolve_game_arena': 0.2},
        seed=5,
        curriculum_v2=False,
        weakness_replay=False,
        adaptive_bucket_weights=True,
    )
    for step in range(4):
        sched.record_step_outcomes([
            {'task_id': f'pa_{step}', 'rubric_kind': 'program_authoring', 'passed': True, 'timed_out': False, 'reward': 1.0},
            {'task_id': f'pa_{step}', 'rubric_kind': 'program_authoring', 'passed': True, 'timed_out': False, 'reward': 1.0},
            {'task_id': f'ga_{step}', 'rubric_kind': 'evolve_game_arena', 'passed': False, 'timed_out': False, 'reward': 0.1},
            {'task_id': f'ga_{step}', 'rubric_kind': 'evolve_game_arena', 'passed': False, 'timed_out': False, 'reward': 0.2},
            {'task_id': f'swe_{step}', 'rubric_kind': 'evolve_swe', 'passed': True, 'timed_out': False, 'reward': 1.0},
            {'task_id': f'swe_{step}', 'rubric_kind': 'evolve_swe', 'passed': False, 'timed_out': False, 'reward': 0.0},
        ], step=step + 1)
    assert sched.effective_bucket_weight('evolve_swe') == pytest.approx(0.6)
    assert sched.effective_bucket_weight('program_authoring') == pytest.approx(0.2 * 0.25)
    assert sched.effective_bucket_weight('evolve_game_arena') == pytest.approx(0.2 * 0.35)
    saved = sched.state_dict(step=4)
    sched2 = trl.RubricBatchScheduler(
        sched.buckets, sched.active_mix, seed=5, curriculum_v2=False, weakness_replay=False, adaptive_bucket_weights=True,
    )
    sched2.load_state_dict(saved)
    assert sched2.effective_bucket_weight('program_authoring') == pytest.approx(0.2 * 0.25)
    assert sched2.effective_bucket_weight('evolve_game_arena') == pytest.approx(0.2 * 0.35)

    # 3. 0/N-fail continuous evolve_game_arena groups do NOT satisfy DAPO backfill spread target.
    ga_all_fail = [
        {'task_id': 'ga_0', 'group_id': 'g0', 'rubric_kind': 'evolve_game_arena', 'reward': 0.10, 'passed': False, 'timed_out': False},
        {'task_id': 'ga_0', 'group_id': 'g0', 'rubric_kind': 'evolve_game_arena', 'reward': 0.25, 'passed': False, 'timed_out': False},
    ]
    assert trl._count_spread_groups_in_episodes(ga_all_fail) == 1
    assert trl._count_spread_groups_in_episodes(ga_all_fail, require_any_pass_for_continuous=True) == 0

    # 4. Cosine / linear LR cooldown schedule and CLI parsing.
    assert trl.compute_scheduled_lr(1e-6, step_idx=0, total_steps=10, schedule='cosine', min_ratio=0.25) == pytest.approx(1e-6)
    assert trl.compute_scheduled_lr(1e-6, step_idx=9, total_steps=10, schedule='cosine', min_ratio=0.25) == pytest.approx(2.5e-7)
    assert trl.compute_scheduled_lr(1e-6, step_idx=5, total_steps=11, schedule='linear', min_ratio=0.20) == pytest.approx(6e-7)
    assert trl.DEFAULT_OPSD_MAX_EPISODE_TURNS == 16
    args = trl.parse_args(['--work', str(tmp_path), '--lr-schedule', 'cosine', '--bloated-pass-penalty', '0.08'])
    assert args.lr_schedule == 'cosine'
    assert args.bloated_pass_penalty == pytest.approx(0.08)
    assert args.opsd_max_episode_turns == 16
    assert args.evolve_max_turns == 24
    assert args.game_arena_max_turns == 18

    # 5. OPSD CE builder filters bloated high-token twins even when turn count <= 16.
    tok = _WordTokenizer()
    fake_tinker = _FakeTinkerMod()
    bloated_tok_twin = {
        'task_id': 'bloated_tok',
        'verified_retry_attempt_id': 'r_bt',
        'source_group': 'sg_bt',
        'split': 'train',
        'answers_withheld': True,
        'student_turns': [],
        'verified_retry_turns': [
            {
                'verified': True,
                'prompt_tokens': 130_000,
                'completion_tokens': 500,
                'prompt': [{'role': 'user', 'content': 'Solve'}],
                'target': {'role': 'assistant', 'content': 'answer'},
            },
            {
                'verified': True,
                'prompt_tokens': 130_000,
                'completion_tokens': 500,
                'prompt': [{'role': 'user', 'content': 'Verify'}],
                'target': {'role': 'assistant', 'content': 'done'},
            },
        ],
    }
    ce_d, ce_st = trl.build_opsd_twin_ce_datums(
        [bloated_tok_twin], renderer=None, tokenizer=tok, max_episode_total_tokens=220_000, tinker_mod=fake_tinker,
    )
    assert ce_d == []
    assert ce_st['skipped_bloated_twins'] == 1


def test_opsd_ce_retains_clean_multiturn_twins_and_hindsight_combines_task_diagnostics():
    tok = _WordTokenizer()
    fake_tinker = _FakeTinkerMod()

    # 1. Clean 10-turn SQL/coding twin (28k static prompt/turn -> 282k cumulative, 28.2k peak turn, 2k comp)
    #    MUST be retained under default peak-turn & completion caps (NOT falsely dropped as bloated!).
    clean_10_twin = {
        'task_id': 'da_bird_clean_10',
        'verified_retry_attempt_id': 'r_clean_10',
        'source_group': 'sg_clean_10',
        'split': 'train',
        'answers_withheld': True,
        'student_turns': [],
        'verified_retry_turns': [
            {
                'verified': True,
                'prompt_tokens': 28_000,
                'completion_tokens': 200,
                'prompt': [{'role': 'user', 'content': f'Solve step {i}'}],
                'target': {'role': 'assistant', 'content': f'clean_action_{i}'},
            }
            for i in range(10)
        ],
    }
    ce_d, ce_st = trl.build_opsd_twin_ce_datums(
        [clean_10_twin], renderer=None, tokenizer=tok, tinker_mod=fake_tinker,
    )
    assert ce_st['skipped_bloated_twins'] == 0
    assert ce_st['datums_built'] == trl.DEFAULT_OPSD_MAX_DATUMS_PER_TWIN == 3
    assert len(ce_d) == 3

    # 2. Genuinely peak-turn-bloated twin (72k single turn > 64k) IS still rejected!
    peak_bloated_twin = {
        **clean_10_twin,
        'task_id': 'peak_bloated',
        'verified_retry_attempt_id': 'r_peak_bloat',
        'verified_retry_turns': [
            {
                'verified': True,
                'prompt_tokens': 72_000,
                'completion_tokens': 300,
                'prompt': [{'role': 'user', 'content': 'Huge context dump'}],
                'target': {'role': 'assistant', 'content': 'ok'},
            },
        ],
    }
    ce_b, st_b = trl.build_opsd_twin_ce_datums(
        [peak_bloated_twin], renderer=None, tokenizer=tok, tinker_mod=fake_tinker,
    )
    assert ce_b == [] and st_b['skipped_bloated_twins'] == 1

    # 3. _combine_hindsight_retry_hints ALWAYS keeps task-specific failure diagnostics from turns['prompt']
    #    even when same-family workflow hints already exist in hindsight_bank!
    failed_eps = [
        {
            'passed': False,
            'outcome': 'task_failure',
            'verifier_summary': 'AssertionError: expected 1 column, got 3',
            'turns': [
                {
                    'prompt': [
                        {'role': 'user', 'content': 'Write SQL'},
                        {'role': 'tool', 'content': 'Error: near "GROUP": syntax error'},
                    ],
                }
            ],
        }
    ]
    family_hints = [{'hint_text': 'Family bird_sqlite verified workflow: eval -> write_file', 'answers_withheld': True}]
    combined = trl._combine_hindsight_retry_hints(failed_eps, family_hints, max_total=3)
    texts = [c['hint_text'] if isinstance(c, dict) else str(c) for c in combined]
    assert len(combined) == 3
    assert any('AssertionError: expected 1 column' in t for t in texts)
    assert any('syntax error' in t for t in texts)
    assert any('Family bird_sqlite verified workflow' in t for t in texts)

    # 4. AsyncHindsightOpsdQueue exposes stats_snapshot observability
    q = trl.AsyncHindsightOpsdQueue(max_workers=1, max_pending=2)
    try:
        assert q.submit(lambda: None, failed_episodes=[], step=1, checkpoint_path='ckpt') is True
        tws, n_pass = q.shutdown(wait=True)
        assert tws == [] and n_pass == 0
        st = q.stats_snapshot()
        assert st['submitted'] == 1 and st['completed'] == 1 and st['errors'] == 0
    finally:
        pass



