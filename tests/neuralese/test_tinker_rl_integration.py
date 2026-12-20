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
    assert args.train_opsd_twins is True
    assert args.opsd_max_datums_per_step == 8
    assert args.opsd_action_weight == pytest.approx(0.35)
    assert args.hindsight_hints is True
    assert args.weakness_replay is True
    assert args.weakness_replay_share == pytest.approx(0.15)

    opt_out = trl.parse_args([
        '--work', str(tmp_path),
        '--no-curriculum-v2',
        '--no-train-opsd-twins',
        '--opsd-max-datums-per-step', '4',
        '--opsd-action-weight', '0.2',
        '--no-hindsight-hints',
        '--no-weakness-replay',
        '--weakness-replay-share', '0.0',
    ])
    assert opt_out.curriculum_v2 is False
    assert opt_out.train_opsd_twins is False
    assert opt_out.opsd_max_datums_per_step == 4
    assert opt_out.opsd_action_weight == pytest.approx(0.2)
    assert opt_out.hindsight_hints is False
    assert opt_out.weakness_replay is False
    assert opt_out.weakness_replay_share == pytest.approx(0.0)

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

    resumed_v2 = trl.RubricBatchScheduler(buckets, mix, seed=13, curriculum_v2=True, weakness_replay=False)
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
