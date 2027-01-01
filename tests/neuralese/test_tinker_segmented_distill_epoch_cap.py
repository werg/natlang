"""Tests for hard max-epoch cap, persistent cross-run visit ledger, and collapse stop in tinker_segmented_distill."""
from __future__ import annotations

import json
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / 'scripts/neuralese_data'), str(REPO / 'training/neuralese'), str(REPO)]

import tinker_segmented_distill as TSD  # noqa: E402


def _make_seg(ep: str, turn: int) -> TSD.SegmentedTurn:
    return TSD.SegmentedTurn(
        episode_id=ep,
        workflow_id='wf',
        turn_index=turn,
        history_messages=({'role': 'user', 'content': f'solve {ep} t{turn}'},),
        tools=(),
        teacher_action={'role': 'assistant', 'content': f'action {ep} t{turn}'},
        include_action_nll=True,
        is_repair_turn=False,
        episode_val_score=1.0,
    )


class _DummyFuture:
    def __init__(self, value):
        self._value = value

    def result(self):
        return self._value


class _DummyPath:
    def __init__(self, path: str):
        self.path = path


class _DummyTrainingClient:
    def __init__(self):
        self.calls = 0

    def save_weights_for_sampler(self, name: str):
        self.calls += 1
        return _DummyFuture(_DummyPath(f'tinker://run/sampler_weights/{name}'))

    def save_state(self, name: str):
        return _DummyFuture(_DummyPath(f'tinker://run/weights/{name}'))


class _DummyServiceClient:
    def create_sampling_client(self, model_path: str):
        return _DummyFuture(object())


def _stub_scoring(monkeypatch, *, spread: float = 0.2, base_lp: float = -0.4):
    def _fake_sample_and_score(seg, **kwargs):
        scored = [
            TSD.ScoredThought((1, 2), (-0.5, -0.5), 't1', base_lp, 0.0, 0.0, base_lp),
            TSD.ScoredThought((3, 4), (-0.5, -0.5), 't2', base_lp - spread, 0.0, 0.0, base_lp - spread),
        ]
        return [10, 11], list(range(20, 32)), scored

    def _fake_to_datums(g_specs, c_specs, tinker_mod):
        return list(g_specs), list(c_specs)

    def _fake_step(tc, g_datums, c_datums, **kwargs):
        updated = bool(g_datums or c_datums)
        return {'updated': updated, 'gspo_datums': len(g_datums), 'ce_datums': len(c_datums)}

    monkeypatch.setattr(TSD, 'sample_and_score_segment', _fake_sample_and_score)
    monkeypatch.setattr(TSD, 'specs_to_tinker_datums', _fake_to_datums)
    monkeypatch.setattr(TSD, 'run_two_pass_tinker_step', _fake_step)


def test_single_run_hard_max_epochs_never_wraps_past_cap(tmp_path: Path, monkeypatch):
    _stub_scoring(monkeypatch, spread=0.2)
    segs = [_make_seg('ep1', 0), _make_seg('ep1', 1), _make_seg('ep2', 0), _make_seg('ep2', 1)]
    work = tmp_path / 'run1'
    hist = TSD.run_segmented_distill_loop(
        segs,
        training_client=_DummyTrainingClient(),
        sampling_client=object(),
        service_client=_DummyServiceClient(),
        tinker_mod=None,
        renderer=None,
        tokenizer=None,
        work_dir=work,
        steps=50,
        batch_segments=2,
        max_epochs=2,
        seed=7,
    )
    # 4 segments * 2 epochs / 2 per step = strictly 4 steps, never 50!
    assert len(hist) == 4
    ledger = TSD.load_visit_ledger(work / 'segment_visit_ledger.json')
    assert len(ledger) == 4
    assert all(v == 2 for v in ledger.values())
    events = [json.loads(l) for l in (work / 'segmented_distill_metrics.jsonl').read_text().splitlines()]
    assert events[-1].get('event') == 'max_epochs_exhausted'


def test_cross_run_visit_ledger_enforces_cap_and_admits_new_segments(tmp_path: Path, monkeypatch):
    _stub_scoring(monkeypatch, spread=0.2)
    ledger_path = tmp_path / 'shared_visits.json'
    base_segs = [_make_seg('ep1', 0), _make_seg('ep1', 1)]

    # Run 1: epoch 1 (1 step of 2 segments)
    h1 = TSD.run_segmented_distill_loop(
        base_segs,
        training_client=_DummyTrainingClient(),
        sampling_client=object(),
        service_client=_DummyServiceClient(),
        tinker_mod=None,
        renderer=None,
        tokenizer=None,
        work_dir=tmp_path / 'r1',
        steps=1,
        batch_segments=2,
        max_epochs=2,
        visit_ledger_path=ledger_path,
        seed=1,
    )
    assert len(h1) == 1
    assert TSD.load_visit_ledger(ledger_path) == {'ep1#t0': 1, 'ep1#t1': 1}

    # Run 2: epoch 2 (1 step of 2 segments, then stops even though steps=10)
    h2 = TSD.run_segmented_distill_loop(
        base_segs,
        training_client=_DummyTrainingClient(),
        sampling_client=object(),
        service_client=_DummyServiceClient(),
        tinker_mod=None,
        renderer=None,
        tokenizer=None,
        work_dir=tmp_path / 'r2',
        steps=10,
        batch_segments=2,
        max_epochs=2,
        visit_ledger_path=ledger_path,
        seed=2,
    )
    assert len(h2) == 1
    assert TSD.load_visit_ledger(ledger_path) == {'ep1#t0': 2, 'ep1#t1': 2}

    # Run 3: same segments -> 0 steps (exhausted); add 2 brand-new segments -> trains ONLY the new ones!
    h3_empty = TSD.run_segmented_distill_loop(
        base_segs,
        training_client=_DummyTrainingClient(),
        sampling_client=object(),
        service_client=_DummyServiceClient(),
        tinker_mod=None,
        renderer=None,
        tokenizer=None,
        work_dir=tmp_path / 'r3_empty',
        steps=10,
        batch_segments=2,
        max_epochs=2,
        visit_ledger_path=ledger_path,
        seed=3,
    )
    assert len(h3_empty) == 0

    fresh_segs = [*base_segs, _make_seg('ep2', 0), _make_seg('ep2', 1)]
    h3_fresh = TSD.run_segmented_distill_loop(
        fresh_segs,
        training_client=_DummyTrainingClient(),
        sampling_client=object(),
        service_client=_DummyServiceClient(),
        tinker_mod=None,
        renderer=None,
        tokenizer=None,
        work_dir=tmp_path / 'r3_fresh',
        steps=10,
        batch_segments=2,
        max_epochs=2,
        visit_ledger_path=ledger_path,
        seed=4,
    )
    assert len(h3_fresh) == 2  # 2 new segments * 2 epochs / 2 per step
    assert TSD.load_visit_ledger(ledger_path) == {'ep1#t0': 2, 'ep1#t1': 2, 'ep2#t0': 2, 'ep2#t1': 2}


def test_consecutive_zero_updates_halts_saturated_run(tmp_path: Path, monkeypatch):
    # Mastered & saturated model: zero spread AND high teacher-action logprob (-0.02 >= -0.10).
    _stub_scoring(monkeypatch, spread=0.0, base_lp=-0.02)
    segs = [_make_seg(f'ep{i}', 0) for i in range(20)]
    work = tmp_path / 'sat'
    hist = TSD.run_segmented_distill_loop(
        segs,
        training_client=_DummyTrainingClient(),
        sampling_client=object(),
        service_client=_DummyServiceClient(),
        tinker_mod=None,
        renderer=None,
        tokenizer=None,
        work_dir=work,
        steps=20,
        batch_segments=2,
        max_epochs=2,
        max_consecutive_zero_updates=3,
        seed=9,
    )
    assert len(hist) == 3
    events = [json.loads(l) for l in (work / 'segmented_distill_metrics.jsonl').read_text().splitlines()]
    assert events[-1].get('event') == 'consecutive_zero_updates_stop'


def test_segmented_distill_blocks_held_disambiguates_group_keys_and_saves_final_state(tmp_path: Path, monkeypatch):
    # 1. Fail-closed non-train split and held exclusion filtering in extract_segments_from_trajectory & load_segments_from_jsonl.
    turn_stub = {
        'messages': [{'role': 'user', 'content': 'solve'}],
        'tools': [],
        'target': {'role': 'assistant', 'content': 'done'},
    }
    rows = [
        {
            'schema': 'natlang.rollout/1', 'task_id': 'ok_1', 'split': 'train', 'passed': True, 'reward': 1.0,
            'metadata': {'group_id': 's0001-t00', 'episode_key': 'evolve-s00'},
            'turns': [turn_stub],
        },
        {
            'schema': 'natlang.rollout/1', 'task_id': 'ok_2', 'split': 'train', 'passed': True, 'reward': 1.0,
            'metadata': {'group_id': 's0001-t01', 'episode_key': 'evolve-s00'},
            'turns': [turn_stub],
        },
        {
            'schema': 'natlang.rollout/1', 'task_id': 'leak_confirm', 'split': 'confirm', 'passed': True, 'reward': 1.0,
            'metadata': {'group_id': 's0001-t02', 'episode_key': 'evolve-s00'},
            'turns': [turn_stub],
        },
        {
            'schema': 'natlang.rollout/1', 'task_id': 'leak_ctrl', 'split': 'ctrl_val_pool', 'passed': True, 'reward': 1.0,
            'metadata': {'group_id': 's0001-t03', 'episode_key': 'evolve-s00'},
            'turns': [turn_stub],
        },
        {
            'schema': 'natlang.rollout/1', 'task_id': 'held_id_1', 'split': 'train', 'passed': True, 'reward': 1.0,
            'metadata': {'group_id': 's0001-t04', 'episode_key': 'evolve-s00'},
            'turns': [turn_stub],
        },
        {
            'schema': 'natlang.rollout/1', 'task_id': 'ok_3', 'source_groups': ['held_sg_1'], 'split': 'train',
            'passed': True, 'reward': 1.0,
            'metadata': {'group_id': 's0001-t05', 'episode_key': 'evolve-s00'},
            'turns': [turn_stub],
        },
    ]
    traces_path = tmp_path / 'recorded.jsonl'
    traces_path.write_text('\n'.join(json.dumps(r) for r in rows) + '\n', encoding='utf-8')
    segs = TSD.load_segments_from_jsonl(traces_path, min_val_score=0.5, excluded=frozenset({'held_id_1', 'held_sg_1'}))
    assert len(segs) == 2
    # Both ok_1 and ok_2 share episode_key='evolve-s00' but different group_id -> must produce DISTINCT segment keys!
    assert {TSD.segment_key(s) for s in segs} == {'s0001-t00:evolve-s00#t0', 's0001-t01:evolve-s00#t0'}

    # 2. Early exit on max_epochs_exhausted before save_every MUST still persist final state!
    _stub_scoring(monkeypatch, spread=0.2)
    tc = _DummyTrainingClient()
    saved_states: list[str] = []
    orig_save_state = tc.save_state

    def _track_save_state(name: str):
        saved_states.append(name)
        return orig_save_state(name)

    tc.save_state = _track_save_state
    work = tmp_path / 'early_save'
    hist = TSD.run_segmented_distill_loop(
        segs,
        training_client=tc,
        sampling_client=object(),
        service_client=_DummyServiceClient(),
        tinker_mod=None,
        renderer=None,
        tokenizer=None,
        work_dir=work,
        steps=20,
        batch_segments=2,
        save_every=10,
        max_epochs=2,
        seed=3,
    )
    assert len(hist) == 2  # 2 segments * 2 epochs / 2 per step -> exhausts at step 3 < save_every(10)
    assert saved_states == ['seg-state-000002']
    assert hist[-1]['state_path'] == 'tinker://run/weights/seg-state-000002'


def test_segmented_distill_gz_opsd_twins_max_turns_and_prefix_balance(tmp_path: Path):
    import gzip

    gz_path = tmp_path / 'opsd_twins.jsonl.gz'
    rows = [
        # Valid concise OPSD twin (with privileged hindsight tag that MUST be stripped)
        {
            'schema': 'natlang.opsd-evolve-twin/1',
            'task_id': 'da_bird_001',
            'source_group': 'sg_bird_1',
            'split': 'train',
            'answers_withheld': True,
            'verified_retry_attempt_id': 'att_bird_1',
            'student_turns': [{'verified': False, 'prompt': [{'role': 'user', 'content': 'BAD'}], 'target': {'role': 'assistant', 'content': 'BAD'}}],
            'verified_retry_turns': [
                {
                    'verified': True,
                    'prompt': [{'role': 'system', 'content': 'Solve\n<|natlang_privileged_hindsight|>SECRET HINT</|natlang_privileged_hindsight|>'}],
                    'target': {'role': 'assistant', 'content': 'SELECT 1;'},
                },
                {
                    'verified': True,
                    'prompt': [{'role': 'user', 'content': 'Check'}],
                    'target': {'role': 'assistant', 'content': 'Done'},
                },
            ],
        },
        # Held-out twin MUST be excluded fail-closed
        {
            'schema': 'natlang.opsd-evolve-twin/1',
            'task_id': 'held_bird_999',
            'source_group': 'sg_held',
            'split': 'train',
            'answers_withheld': True,
            'verified_retry_attempt_id': 'att_held',
            'verified_retry_turns': [
                {'verified': True, 'prompt': [{'role': 'user', 'content': 'Held'}], 'target': {'role': 'assistant', 'content': 'Nope'}},
            ],
        },
        # Bloated 20-turn twin MUST be filtered when max_episode_turns=16
        {
            'schema': 'natlang.opsd-evolve-twin/1',
            'task_id': 'da_bird_bloated',
            'source_group': 'sg_bloated',
            'split': 'train',
            'answers_withheld': True,
            'verified_retry_attempt_id': 'att_bloated',
            'verified_retry_turns': [
                {'verified': True, 'prompt': [{'role': 'user', 'content': f'T{i}'}], 'target': {'role': 'assistant', 'content': f'A{i}'}}
                for i in range(20)
            ],
        },
        # answers_withheld=False twin MUST be rejected
        {
            'schema': 'natlang.opsd-evolve-twin/1',
            'task_id': 'le_nda_unsafe',
            'source_group': 'sg_unsafe',
            'split': 'train',
            'answers_withheld': False,
            'verified_retry_attempt_id': 'att_unsafe',
            'verified_retry_turns': [
                {'verified': True, 'prompt': [{'role': 'user', 'content': 'X'}], 'target': {'role': 'assistant', 'content': 'Y'}},
            ],
        },
    ]
    with gzip.open(gz_path, 'wt', encoding='utf-8') as fh:
        for r in rows:
            fh.write(json.dumps(r) + '\n')

    segs = TSD.load_segments_from_jsonl(
        [gz_path],
        excluded=frozenset({'held_bird_999'}),
        max_episode_turns=16,
        target_prefixes=['da_bird', 'le_nda'],
        max_segments_per_prefix=1,
        seed=7,
    )
    assert len(segs) == 1
    assert segs[0].workflow_id == 'da_bird_001'
    assert segs[0].is_repair_turn is True
    # Confirm privileged hindsight tag was stripped!
    for m in segs[0].history_messages:
        assert 'SECRET HINT' not in str(m.get('content') or '')


def test_decoupled_sample_cap_truncated_gspo_rescue_and_hard_low_spread_ce(tmp_path: Path):
    from types import SimpleNamespace

    # 1. Hard sample cap decouples from soft max_thought_tokens so excess_len_penalty actually fires.
    assert TSD.resolve_sample_max_thought_tokens(768) == 1536
    assert TSD.resolve_sample_max_thought_tokens(768, 1024) == 1024

    class _FakeTok:
        def encode(self, text: str) -> list[int]:
            return [10 + (ord(ch) % 40) for ch in str(text)]

        def encode_special(self, name: str) -> int:
            return {'end_message': 999, 'message_model': 998, 'content_thinking': 997}[name]

        def decode(self, toks) -> str:
            return ' '.join(f't{t}' for t in toks)

    class _MI:
        def __init__(self, ints):
            self._ints = list(ints)
            self.length = len(self._ints)

        @classmethod
        def from_ints(cls, ints):
            return cls(ints)

        def to_ints(self):
            return list(self._ints)

    class _FakeTinker:
        ModelInput = _MI

        class Datum:
            def __init__(self, model_input, loss_fn_inputs):
                self.model_input = model_input
                self.loss_fn_inputs = dict(loss_fn_inputs)

        class AdamParams:
            def __init__(self, learning_rate, grad_clip_norm=1.0):
                self.learning_rate = learning_rate
                self.grad_clip_norm = grad_clip_norm

    seen_max_tokens: list[int] = []
    # 1 clean thought (length 12 > soft budget 8 -> excess_len_penalty > 0) + 1 truncated thought (missing end_message=999)
    # Build two segments: one partial-truncation rescue, one hard low-spread CE rescue, one mastered low-spread drop.
    tok = _FakeTok()
    seg_trunc = _make_seg('trunc_rescue', 0)
    seg_hard = _make_seg('hard_flat', 0)
    seg_mastered = _make_seg('mastered_flat', 0)
    # Render prompts directly (renderer=None uses encode, so test end_token via fake renderer=None + direct batch)
    # First test truncated-thought penalty & decoupled max_tokens via sample_and_score_batch with a fake renderer shim.
    r_trunc = TSD.RenderedSegment(seg_trunc, [1, 2, 3, 4], list(range(20, 32)), 'teacher action payload')
    r_hard = TSD.RenderedSegment(seg_hard, [5, 6, 7, 8], list(range(20, 32)), 'teacher action payload')
    r_mast = TSD.RenderedSegment(seg_mastered, [9, 10, 11, 12], list(range(20, 32)), 'teacher action payload')

    class _Sampler:
        def sample(self, *, prompt, num_samples, sampling_params):
            seen_max_tokens.append(int(sampling_params['max_tokens']))
            p = prompt.to_ints()
            if p == r_trunc.prompt_ids:
                # 1 clean ending with 999 (len 12 > soft max_thought_tokens=8), 1 truncated (missing 999)
                return _DummyFuture(SimpleNamespace(sequences=[
                    SimpleNamespace(tokens=[50] * 11 + [999], logprobs=[-0.2] * 12),
                    SimpleNamespace(tokens=[60] * 16, logprobs=[-0.2] * 16),
                ]))
            return _DummyFuture(SimpleNamespace(sequences=[
                SimpleNamespace(tokens=[70, 71, 999], logprobs=[-0.2, -0.2, -0.2]),
                SimpleNamespace(tokens=[72, 73, 999], logprobs=[-0.2, -0.2, -0.2]),
            ]))

        def compute_logprobs(self, prompt, prompt_logprobs_last_n=None):
            toks = prompt.to_ints()
            if toks[:4] == r_trunc.prompt_ids:
                val = -0.3
            elif toks[:4] == r_hard.prompt_ids:
                val = -0.65  # hard low-spread: student misses teacher action across all K thoughts!
            else:
                val = -0.02  # mastered low-spread: student already knows teacher action!
            return _DummyFuture([val] * len(toks))

    outcomes = TSD.sample_and_score_batch(
        [r_trunc, r_hard, r_mast],
        sampling_client=_Sampler(),
        tinker_mod=_FakeTinker,
        renderer=object(),  # non-None activates end_token=999 check without re-rendering RenderedSegment
        tokenizer=tok,
        k_samples=2,
        max_thought_tokens=8,
        sample_max_thought_tokens=None,
        lambda_len=0.01,
        penalize_truncated_thoughts=True,
        truncation_penalty=0.5,
    )
    assert all(mt == 1536 for mt in seen_max_tokens)
    o_trunc, o_hard, o_mast = outcomes
    assert o_trunc.drop_reason is None and o_trunc.truncated_rescued is True
    assert len(o_trunc.scored) == 2
    clean_st = [s for s in o_trunc.scored if not s.is_truncated]
    trunc_st = [s for s in o_trunc.scored if s.is_truncated]
    assert len(clean_st) == 1 and len(trunc_st) == 1
    # Excess length penalty ACTUALLY FIRED on len=12 > soft budget 8!
    assert clean_st[0].excess_len_penalty == 0.04
    assert trunc_st[0].reward == clean_st[0].reward - 0.5

    # Pass-1 GSPO gives positive adv to clean thought, negative adv to truncated thought;
    # Pass-2 Action CE uses ONLY the clean thought (never the truncated thought)!
    advs, kept = TSD.filter_and_normalize_thought_group(o_trunc.scored, action_token_count=12, min_action_tokens=8, min_spread=0.03)
    assert kept and advs[0] > 0.0 and advs[1] < 0.0
    g_specs, c_specs = TSD.build_two_pass_masked_arrays(
        prompt_ids=o_trunc.prompt_ids,
        scored_thoughts=o_trunc.scored,
        advantages=advs,
        action_ids=o_trunc.action_ids,
        include_action_nll=True,
        top_k_em=2,
        action_nll_weight=0.35,
    )
    assert len(g_specs) == 2
    assert len(c_specs) == 1  # Strictly 1 clean thought, truncated thought excluded from CE!
    assert 60 not in c_specs[0]['input_ids']

    # Now verify hard low-spread CE rescue vs mastered low-spread drop + opt-out in run_segmented_distill_loop.
    recorded_gspo: list[int] = []
    recorded_ce: list[int] = []

    class _TC(_DummyTrainingClient):
        def forward_backward(self, datums, loss_fn):
            if loss_fn == 'gspo':
                recorded_gspo.append(len(datums))
            else:
                recorded_ce.append(len(datums))
            return _DummyFuture(SimpleNamespace(metrics={}))

        def optim_step(self, params):
            return _DummyFuture(SimpleNamespace())

    class _SC:
        def create_sampling_client(self, model_path: str):
            return _DummyFuture(_Sampler())

    # Monkeypatch-free: test hard vs mastered low-spread via custom sampler with renderer=None
    p_hard, _, _ = TSD.render_segment_prompt_and_action(seg_hard, renderer=None, tokenizer=tok)
    p_mast, _, _ = TSD.render_segment_prompt_and_action(seg_mastered, renderer=None, tokenizer=tok)

    class _FlatSampler:
        def sample(self, *, prompt, num_samples, sampling_params):
            return _DummyFuture(SimpleNamespace(sequences=[
                SimpleNamespace(tokens=[70, 71], logprobs=[-0.2, -0.2]),
                SimpleNamespace(tokens=[72, 73], logprobs=[-0.2, -0.2]),
            ]))

        def compute_logprobs(self, prompt, prompt_logprobs_last_n=None):
            toks = prompt.to_ints()
            val = -0.65 if toks[:len(p_hard)] == p_hard else -0.02
            return _DummyFuture([val] * len(toks))

    hist_on = TSD.run_segmented_distill_loop(
        [seg_hard, seg_mastered],
        training_client=_TC(),
        sampling_client=_FlatSampler(),
        service_client=_SC(),
        tinker_mod=_FakeTinker,
        renderer=None,
        tokenizer=tok,
        work_dir=tmp_path / 'ce_rescue_on',
        steps=1,
        batch_segments=2,
        k_samples=2,
        min_action_tokens=4,
        min_spread=0.05,
        low_spread_ce_fallback=True,
        ce_fallback_max_logprob=-0.10,
        max_easy_action_logprob=0.0,
        resample_low_spread_k=0,
        max_epochs=1,
    )
    assert hist_on[0]['kept_segments'] == 0
    assert hist_on[0]['ce_only_segments_kept'] == 1
    assert hist_on[0]['dropped_low_spread'] == 1
    assert hist_on[0]['gspo_datums'] == 0
    assert hist_on[0]['ce_datums'] == 1
    assert hist_on[0]['updated'] is True

    # Opt-out (--no-low-spread-ce-fallback): both dropped, zero updates.
    hist_off = TSD.run_segmented_distill_loop(
        [seg_hard, seg_mastered],
        training_client=_TC(),
        sampling_client=_FlatSampler(),
        service_client=_SC(),
        tinker_mod=_FakeTinker,
        renderer=None,
        tokenizer=tok,
        work_dir=tmp_path / 'ce_rescue_off',
        steps=1,
        batch_segments=2,
        k_samples=2,
        min_action_tokens=4,
        min_spread=0.05,
        max_easy_action_logprob=0.0,
        resample_low_spread_k=0,
        low_spread_ce_fallback=False,
        max_epochs=1,
    )
    assert hist_off[0]['ce_only_segments_kept'] == 0
    assert hist_off[0]['dropped_low_spread'] == 2
    assert hist_off[0]['updated'] is False

