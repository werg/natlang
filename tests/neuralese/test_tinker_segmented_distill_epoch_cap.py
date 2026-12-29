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


def _stub_scoring(monkeypatch, *, spread: float = 0.2):
    def _fake_sample_and_score(seg, **kwargs):
        scored = [
            TSD.ScoredThought((1, 2), (-0.5, -0.5), 't1', -0.4, 0.0, 0.0, -0.4),
            TSD.ScoredThought((3, 4), (-0.5, -0.5), 't2', -0.4 - spread, 0.0, 0.0, -0.4 - spread),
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
    _stub_scoring(monkeypatch, spread=0.0)  # zero spread -> kept_segments == 0 every step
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

