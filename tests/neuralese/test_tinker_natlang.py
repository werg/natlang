"""Unit tests for Thinking Machines Tinker integration (teacher_gen, score_decision_teacher, tinker_natlang)."""
from __future__ import annotations

import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest
import torch

REPO = Path(__file__).resolve().parents[2]
SCRIPTS_DIR = REPO / 'scripts' / 'neuralese_data'
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import score_decision_teacher as sdt  # noqa: E402
import teacher_gen as tg  # noqa: E402
import tinker_natlang as tn  # noqa: E402


class _FakeFuture:
    def __init__(self, value):
        self._value = value

    def result(self):
        return self._value


class _CharTokenizer:
    """Deterministic character-level tokenizer stub for offline CPU tests."""

    def encode(self, text: str, add_special_tokens: bool = False) -> list[int]:
        return [ord(ch) for ch in text]

    def decode(self, ids: list[int], skip_special_tokens: bool = False) -> str:
        return ''.join(chr(int(i)) for i in ids)


class _FakeSamplingClient:
    def __init__(self, score_by_last_chars: dict[str, list[float]]):
        self.score_by_last_chars = score_by_last_chars
        self.calls: list[tuple[list[int], int | None]] = []

    def compute_logprobs(self, model_input, prompt_logprobs_last_n: int | None = None):
        ints = list(model_input.chunks[0].tokens)
        self.calls.append((ints, prompt_logprobs_last_n))
        n = int(prompt_logprobs_last_n or 1)
        tail_str = ''.join(chr(t) for t in ints[-n:])
        lps = self.score_by_last_chars[tail_str]
        return _FakeFuture([None] * (len(ints) - len(lps)) + list(lps))


def test_teacher_gen_recognizes_tinker_endpoint():
    url = tn.TINKER_OAI_BASE_URL
    assert tg.endpoint_provider(url) == 'tinker'
    spec = SimpleNamespace(provider=None, endpoint=url, model_id=sdt.TINKER_FREE_MODEL, reasoning=None, chat_config=None)
    assert tg.reasoning_kind(spec) == 'raw'


def test_load_tinker_api_key_env_and_file(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv('TINKER_API_KEY', raising=False)
    raw_file = tmp_path / 'tinker_raw'
    raw_file.write_text('# comment\nsecret-key-123\n', encoding='utf-8')
    assert sdt.load_tinker_api_key(raw_file) == 'secret-key-123'

    env_file = tmp_path / 'tinker_env'
    env_file.write_text('export TINKER_API_KEY="secret-key-456"\n', encoding='utf-8')
    assert sdt.load_tinker_api_key(env_file) == 'secret-key-456'

    monkeypatch.setenv('TINKER_API_KEY', 'env-wins-789')
    assert sdt.load_tinker_api_key(None) == 'env-wins-789'
    # Explicit --key-file must override TINKER_API_KEY so multi-account switching never leaks across accounts.
    assert sdt.load_tinker_api_key(raw_file) == 'secret-key-123'

    monkeypatch.delenv('TINKER_API_KEY', raising=False)
    with pytest.raises(FileNotFoundError):
        sdt.load_tinker_api_key(tmp_path / 'does_not_exist')


def test_score_rows_with_tinker_single_and_multitoken_labels():
    tok = _CharTokenizer()
    # Option 0 label 'A' -> logprob -0.2; Option 1 label 'BB' (2 tokens!) -> -1.0 + -1.2 = -2.2
    client = _FakeSamplingClient({'A': [-0.2], 'BB': [-1.0, -1.2]})
    rows = [
        {
            'messages': [{'role': 'user', 'content': 'Pick best action.'}],
            'options': ['keep', 'replace'],
        },
        {
            'messages': [{'role': 'user', 'content': 'Already scored.'}],
            'options': ['yes', 'no'],
            'probabilities': [0.8, 0.2],
        },
    ]
    scored = sdt.score_rows_with_tinker(
        rows,
        client,
        tok,
        labels=['A', 'BB'],
        temperature=1.0,
        max_in_flight=2,
        only_missing_probs=True,
    )
    assert len(scored) == 2
    expected = torch.softmax(torch.tensor([-0.2, -2.2]), dim=0).tolist()
    assert scored[0]['teacher_probabilities'] == pytest.approx(expected, rel=1e-5)
    assert scored[0]['teacher_model'] == sdt.TINKER_FREE_MODEL
    assert scored[1]['teacher_probabilities'] == pytest.approx([0.8, 0.2], rel=1e-6)
    assert scored[1]['teacher_model'] == 'upstream_soft_probs'
    # Only row 0 (2 options) hit Tinker; row 1 reused upstream probs.
    assert len(client.calls) == 2
    assert client.calls[0][1] == 1
    assert client.calls[1][1] == 2


def test_build_sft_datum_masks_prompt_and_teacher_reasoning():
    tok = _CharTokenizer()
    teacher_row = {
        'task_id': 'task-1',
        'source': 'teacher',
        'messages': [{'role': 'user', 'content': 'Solve X.'}],
        'target': {'role': 'assistant', 'content': '<think>secret chain</think>FINAL_ACT'},
    }
    datum, status = tn.build_sft_datum(teacher_row, tok, max_seq_len=512, train_teacher_reasoning=False)
    assert status == 'ok' and datum is not None
    weights = datum.loss_fn_inputs['weights'].to_torch()
    targets = datum.loss_fn_inputs['target_tokens'].to_torch().tolist()
    weighted_text = ''.join(chr(t) for t, w in zip(targets, weights.tolist()) if w > 0.0)
    assert weighted_text == 'FINAL_ACT'

    # Opt-in includes teacher reasoning
    datum_all, status_all = tn.build_sft_datum(teacher_row, tok, max_seq_len=512, train_teacher_reasoning=True)
    assert status_all == 'ok' and datum_all is not None
    w_all = datum_all.loss_fn_inputs['weights'].to_torch()
    t_all = datum_all.loss_fn_inputs['target_tokens'].to_torch().tolist()
    weighted_all = ''.join(chr(t) for t, w in zip(t_all, w_all.tolist()) if w > 0.0)
    assert '<think>secret chain</think>FINAL_ACT' in weighted_all

    # Pure-think teacher row has zero action tokens -> skipped
    pure_think = dict(teacher_row, target={'role': 'assistant', 'content': '<think>only thoughts</think>'})
    d_none, st = tn.build_sft_datum(pure_think, tok, max_seq_len=512, train_teacher_reasoning=False)
    assert d_none is None and st == 'teacher_reasoning_only'

    # Too-long row skipped cleanly
    d_long, st_long = tn.build_sft_datum(teacher_row, tok, max_seq_len=10)
    assert d_long is None and st_long == 'too_long'


def test_row_is_held_blocks_task_and_source_group():
    excluded = frozenset({'held-task-42', 'held-group-9'})
    assert tn.row_is_held({'task_id': 'held-task-42'}, excluded)
    assert tn.row_is_held({'task_id': 'other', 'source_groups': ['a', 'held-group-9']}, excluded)
    assert not tn.row_is_held({'task_id': 'train-task-1', 'source_groups': ['a']}, excluded)


def test_build_grpo_datums_scores_timed_out_zero_and_excludes_held():
    rollouts = [
        # Group 1: one passing rollout, one timed-out rollout (must score 0.0 -> negative advantage!)
        {
            'task_id': 'train-1',
            'group_id': 'g1',
            'prompt_ids': [10, 11, 12],
            'completion_ids': [20, 21],
            'sampling_logprobs': [-0.4, -0.5],
            'reward': 1.0,
            'timed_out': False,
        },
        {
            'task_id': 'train-1',
            'group_id': 'g1',
            'prompt_ids': [10, 11, 12],
            'completion_ids': [30, 31, 32],
            'sampling_logprobs': [-0.6, -0.7, -0.8],
            'reward': 0.9,  # ignored because timed_out=True
            'timed_out': True,
        },
        # Held rollout must be dropped
        {
            'task_id': 'held-99',
            'group_id': 'g2',
            'prompt_ids': [10, 11],
            'completion_ids': [20],
            'sampling_logprobs': [-0.1],
            'reward': 1.0,
            'timed_out': False,
        },
    ]
    datums, stats = tn.build_grpo_datums(
        rollouts,
        excluded=frozenset({'held-99'}),
        score_timed_out_zero=True,
    )
    assert stats['skipped_held'] == 1
    assert stats['scored_timed_out_zero'] == 1
    assert stats['groups_with_spread'] == 1
    assert len(datums) == 2

    # Pass rollout gets +1 advantage on completion tokens, 0 on prompt tokens
    adv_pass = datums[0].loss_fn_inputs['advantages'].to_torch().tolist()
    assert adv_pass[:2] == [0.0, 0.0]
    assert adv_pass[2:] == pytest.approx([1.0, 1.0], rel=1e-5)

    # Timed-out rollout gets -1 advantage on completion tokens
    adv_to = datums[1].loss_fn_inputs['advantages'].to_torch().tolist()
    assert adv_to[:2] == [0.0, 0.0]
    assert adv_to[2:] == pytest.approx([-1.0, -1.0, -1.0], rel=1e-5)


def test_build_grpo_datums_preserves_negative_counterfactual_timeout_penalty():
    rollouts = [
        # Safe no-op SKIP: reward = 0.0
        {
            'task_id': 'kb-1',
            'group_id': 'g_cf',
            'episode_id': 'ep_skip',
            'prompt_ids': [10, 11],
            'completion_ids': [20],
            'sampling_logprobs': [-0.3],
            'reward': 0.0,
            'timed_out': False,
        },
        # Timed-out counterfactual_lift: reward = -0.5 must stay -0.5 (strictly worse than SKIP 0.0!)
        {
            'task_id': 'kb-1',
            'group_id': 'g_cf',
            'episode_id': 'ep_to',
            'prompt_ids': [10, 11],
            'completion_ids': [30],
            'sampling_logprobs': [-0.4],
            'reward': -0.5,
            'timed_out': True,
        },
    ]
    datums, stats = tn.build_grpo_datums(rollouts, score_timed_out_zero=True)
    assert stats['groups_with_spread'] == 1
    assert stats['scored_timed_out_zero'] == 1
    assert len(datums) == 2
    assert datums[0].loss_fn_inputs['advantages'].to_torch().tolist()[-1] == pytest.approx(1.0, rel=1e-5)
    assert datums[1].loss_fn_inputs['advantages'].to_torch().tolist()[-1] == pytest.approx(-1.0, rel=1e-5)


def test_build_grpo_datums_min_std_and_all_pass_jitter_guards():
    # 1. 4/4 all-pass group with 0.0004 token jitter MUST be skipped (never Z-score amplified to ±1.73!)
    all_pass_jitter = [
        {
            'task_id': 'del-1', 'group_id': 'g_ap', 'episode_id': f'ep_{i}',
            'prompt_ids': [10, 11], 'completion_ids': [20 + i], 'sampling_logprobs': [-0.3],
            'reward': r, 'passed': True, 'timed_out': False,
        }
        for i, r in enumerate([1.0766, 1.0762, 1.0762, 1.0762])
    ]
    datums_ap, stats_ap = tn.build_grpo_datums(all_pass_jitter)
    assert datums_ap == []
    assert stats_ap['groups_with_spread'] == 0
    assert stats_ap['skipped_all_pass_small_spread'] == 1

    # Also skipped when `passed` flag is absent (inferred from all rewards >= 1.0)
    all_pass_no_flag = [{k: v for k, v in row.items() if k != 'passed'} for row in all_pass_jitter]
    datums_nf, stats_nf = tn.build_grpo_datums(all_pass_no_flag)
    assert datums_nf == []
    assert stats_nf['skipped_all_pass_small_spread'] == 1

    # 2. Sub-1e-4 jitter on non-all-pass group is skipped cleanly
    tiny_fail_jitter = [
        {
            'task_id': 'f-1', 'group_id': 'g_tiny', 'episode_id': f'ep_{i}',
            'prompt_ids': [10, 11], 'completion_ids': [20 + i], 'sampling_logprobs': [-0.3],
            'reward': r, 'passed': False, 'timed_out': False,
        }
        for i, r in enumerate([0.0, 5e-5])
    ]
    datums_tiny, stats_tiny = tn.build_grpo_datums(tiny_fail_jitter)
    assert datums_tiny == []
    assert stats_tiny['skipped_small_spread'] == 1

    # 3. Zero-pass group with a penalized failure uses min_std=0.25 floor AND clamps zero-reward failed
    # attempts to adv <= 0.0 so negative penalties can NEVER reinforce failed early-exit wrong answers!
    penalty_group = [
        {
            'task_id': 'f-2', 'group_id': 'g_pen', 'episode_id': f'ep_{i}',
            'prompt_ids': [10, 11], 'completion_ids': [20 + i], 'sampling_logprobs': [-0.3],
            'reward': r, 'passed': False, 'timed_out': (r < 0.0),
        }
        for i, r in enumerate([0.0, 0.0, 0.0, -0.10])
    ]
    datums_pen, stats_pen = tn.build_grpo_datums(penalty_group)
    assert stats_pen['groups_with_spread'] == 1
    assert stats_pen['min_std'] == pytest.approx(0.25)
    advs = [d.loss_fn_inputs['advantages'].to_torch().tolist()[-1] for d in datums_pen]
    # Penalized failure keeps -0.30, while zero-reward wrong answers are clamped to 0.0 (never +0.10!).
    assert advs == pytest.approx([0.0, 0.0, 0.0, -0.30], abs=1e-5)

    # 4. Explicit opt-out min_std=1e-6 keeps raw negative scale on penalized failure while still clamping failed 0.0
    datums_raw, _ = tn.build_grpo_datums(penalty_group, min_std=1e-6)
    advs_raw = [d.loss_fn_inputs['advantages'].to_torch().tolist()[-1] for d in datums_raw]
    assert advs_raw[:-1] == pytest.approx([0.0, 0.0, 0.0], abs=1e-5)
    assert advs_raw[-1] == pytest.approx(-1.73205, abs=1e-3)


def test_download_external_weights_atomic_and_safe(tmp_path: Path):
    urls = {'adapter_config.json': 'https://example/cfg', 'adapter_model.safetensors': 'https://example/w'}
    blobs = {'https://example/cfg': b'{"r": 64}', 'https://example/w': b'WEIGHTS'}
    recs = tn.download_external_weights(urls, tmp_path / 'out', fetch_fn=lambda u: blobs[u])
    assert len(recs) == 2
    assert (tmp_path / 'out' / 'adapter_config.json').read_bytes() == b'{"r": 64}'
    assert (tmp_path / 'out' / 'adapter_model.safetensors').read_bytes() == b'WEIGHTS'

    with pytest.raises(ValueError, match='unsafe'):
        tn.download_external_weights({'../escape.bin': 'https://example/bad'}, tmp_path / 'out', fetch_fn=lambda u: b'x')


def test_inkling2_renderer_masks_history_and_teacher_thinking():
    from tml_renderers.renderers import Inkling2

    renderer = Inkling2()
    row = {
        'task_id': 'train-inkling-1',
        'source': 'teacher',
        'messages': [
            {'role': 'system', 'content': 'Execute the tool.'},
            {'role': 'user', 'content': 'First step.'},
            {'role': 'assistant', 'content': 'OLD_ASSISTANT_TURN'},
            {'role': 'user', 'content': 'Second step.'},
        ],
        'target': {
            'role': 'assistant',
            'reasoning_content': 'SECRET_TEACHER_THOUGHT',
            'content': 'FINAL_ACTION_TEXT',
        },
    }
    datum, status = tn.build_sft_datum(row, renderer.tokenizer, renderer=renderer, train_teacher_reasoning=False)
    assert status == 'ok' and datum is not None
    targets = datum.loss_fn_inputs['target_tokens'].to_torch().tolist()
    weights = datum.loss_fn_inputs['weights'].to_torch().tolist()
    weighted_toks = [t for t, w in zip(targets, weights) if w > 0.0]
    weighted_text = renderer.tokenizer.decode(weighted_toks)
    assert 'OLD_ASSISTANT_TURN' not in weighted_text
    assert 'SECRET_TEACHER_THOUGHT' not in weighted_text
    assert 'FINAL_ACTION_TEXT' in weighted_text


def test_iter_shuffled_rows_preserves_all_elements():
    src = [{'i': i} for i in range(100)]
    out = list(tn.iter_shuffled_rows(src, buffer_size=16, seed=7))
    assert len(out) == 100
    assert sorted(r['i'] for r in out) == list(range(100))
    assert [r['i'] for r in out] != list(range(100))


def test_inkling2_decision_prompt_opens_assistant_text_channel():
    from tml_renderers.renderers import Inkling2

    r = Inkling2()
    ids = sdt._render_tinker_prompt_ids([{'role': 'user', 'content': 'Pick A or B.'}], r.tokenizer, renderer=r)
    assert ids[-2:] == [
        int(r.tokenizer.encode_special('message_model')),
        int(r.tokenizer.encode_special('content_text')),
    ]


def test_prune_old_checkpoints_keeps_newest():
    deleted: list[str] = []

    class _FakeRC:
        def delete_checkpoint_from_tinker_path(self, path: str):
            deleted.append(path)
            return _FakeFuture(None)

    history = ['tinker://r/w/1', 'tinker://r/w/2', 'tinker://r/w/3']
    out = tn._prune_old_checkpoints(_FakeRC(), history, keep=1)
    assert out == ['tinker://r/w/1', 'tinker://r/w/2']
    assert deleted == ['tinker://r/w/1', 'tinker://r/w/2']
    assert history == ['tinker://r/w/3']


def test_prune_old_checkpoints_skips_protected_paths(tmp_path, monkeypatch):
    deleted: list[str] = []

    class _FakeRC:
        def delete_checkpoint_from_tinker_path(self, path: str):
            deleted.append(path)
            return _FakeFuture(None)

    pin_file = tmp_path / 'protected.json'
    pin_file.write_text(json.dumps({'checkpoints': ['tinker://r/w/2']}), encoding='utf-8')
    monkeypatch.setenv('NATLANG_PROTECTED_TINKER_CHECKPOINTS', str(pin_file))
    history = ['tinker://r/w/1', 'tinker://r/w/2', 'tinker://r/w/3']
    out = tn._prune_old_checkpoints(_FakeRC(), history, keep=1)
    assert out == ['tinker://r/w/1']
    assert deleted == ['tinker://r/w/1']
    assert history == ['tinker://r/w/2', 'tinker://r/w/3']


def test_prune_old_checkpoints_fails_closed_on_corrupt_or_missing_protected_file(tmp_path, monkeypatch):
    deleted: list[str] = []

    class _FakeRC:
        def delete_checkpoint_from_tinker_path(self, path: str):
            deleted.append(path)
            return _FakeFuture(None)

    # 1. Corrupt JSON -> load raises, _prune_old_checkpoints refuses to prune ANY checkpoint!
    corrupt_file = tmp_path / 'corrupt_protected.json'
    corrupt_file.write_text('{not valid json', encoding='utf-8')
    monkeypatch.setenv('NATLANG_PROTECTED_TINKER_CHECKPOINTS', str(corrupt_file))
    with pytest.raises(Exception):
        tn.load_protected_tinker_checkpoints()
    history = ['tinker://r/w/1', 'tinker://r/w/2', 'tinker://r/w/3']
    out = tn._prune_old_checkpoints(_FakeRC(), history, keep=1)
    assert out == []
    assert deleted == []
    assert history == ['tinker://r/w/1', 'tinker://r/w/2', 'tinker://r/w/3']

    # 2. Invalid schema (dict without list under 'checkpoints') -> fail closed!
    bad_schema = tmp_path / 'bad_schema.json'
    bad_schema.write_text(json.dumps({'wrong_key': ['tinker://r/w/1']}), encoding='utf-8')
    monkeypatch.setenv('NATLANG_PROTECTED_TINKER_CHECKPOINTS', str(bad_schema))
    with pytest.raises(ValueError):
        tn.load_protected_tinker_checkpoints()
    out2 = tn._prune_old_checkpoints(_FakeRC(), history, keep=1)
    assert out2 == []
    assert deleted == []

    # 3. Missing explicit NATLANG_PROTECTED_TINKER_CHECKPOINTS path -> fail closed!
    monkeypatch.setenv('NATLANG_PROTECTED_TINKER_CHECKPOINTS', str(tmp_path / 'does_not_exist.json'))
    with pytest.raises(FileNotFoundError):
        tn.load_protected_tinker_checkpoints()
    out3 = tn._prune_old_checkpoints(_FakeRC(), history, keep=1)
    assert out3 == []
    assert deleted == []

    # 4. Dict containing both 'checkpoints' and 'protected' unions both lists!
    both_file = tmp_path / 'both_protected.json'
    both_file.write_text(
        json.dumps({'checkpoints': ['tinker://r/w/1'], 'protected': ['tinker://r/w/2']}),
        encoding='utf-8',
    )
    monkeypatch.setenv('NATLANG_PROTECTED_TINKER_CHECKPOINTS', str(both_file))
    loaded = tn.load_protected_tinker_checkpoints()
    assert loaded == {'tinker://r/w/1', 'tinker://r/w/2'}


def test_publish_recovery_pointer_retains_milestone_samplers_separately(tmp_path):
    deleted: list[str] = []

    class _FakeRC:
        def delete_checkpoint_from_tinker_path(self, path: str):
            deleted.append(path)
            return _FakeFuture(None)

    latest = tmp_path / 'latest.json'
    samplers = ['tinker://r/s/441', 'tinker://r/s/442', 'tinker://r/s/443', 'tinker://r/s/444']
    milestone_samplers = ['tinker://r/s/430', 'tinker://r/s/440']
    states = ['tinker://r/st/430', 'tinker://r/st/440']
    pruned = tn._publish_recovery_pointer(
        latest,
        {'step': 440, 'sampler_step': 444},
        _FakeRC(),
        samplers,
        states,
        keep=3,
        milestone_samplers=milestone_samplers,
    )
    assert pruned == ['tinker://r/s/441']
    assert samplers == ['tinker://r/s/442', 'tinker://r/s/443', 'tinker://r/s/444']
    # Milestone samplers survive rolling sampler pruning until >keep milestones exist.
    assert milestone_samplers == ['tinker://r/s/430', 'tinker://r/s/440']
    assert states == ['tinker://r/st/430', 'tinker://r/st/440']
    milestone_samplers.extend(['tinker://r/s/450', 'tinker://r/s/460'])
    pruned2 = tn._publish_recovery_pointer(
        latest,
        {'step': 460, 'sampler_step': 460},
        _FakeRC(),
        samplers,
        states,
        keep=3,
        milestone_samplers=milestone_samplers,
    )
    assert pruned2 == ['tinker://r/s/430']
    assert milestone_samplers == ['tinker://r/s/440', 'tinker://r/s/450', 'tinker://r/s/460']

    # keep_samplers=1 caps rolling non-milestone samplers to 1 while preserving keep=3 milestones/states.
    pruned3 = tn._publish_recovery_pointer(
        latest,
        {'step': 460, 'sampler_step': 464},
        _FakeRC(),
        samplers,
        states,
        keep=3,
        milestone_samplers=milestone_samplers,
        keep_samplers=1,
    )
    assert pruned3 == ['tinker://r/s/442', 'tinker://r/s/443']
    assert samplers == ['tinker://r/s/444']
    assert states == ['tinker://r/st/430', 'tinker://r/st/440']
    assert milestone_samplers == ['tinker://r/s/440', 'tinker://r/s/450', 'tinker://r/s/460']


def test_cmd_export_deletes_temporary_remote_external_weights_by_default(tmp_path, monkeypatch):
    """Exporting from --state-path must delete the temporary remote external_weights checkpoint after download."""
    deleted: list[str] = []

    class _FakeTC:
        def save_weights_external(self, name: str):
            return _FakeFuture(SimpleNamespace(path=f'tinker://exp/external_weights/{name}'))

    class _FakeSC:
        def create_training_client_from_state(self, _state_path: str):
            return _FakeFuture(_FakeTC())

    class _FakeRC:
        def get_external_weights_urls(self, _ext_path: str):
            return _FakeFuture(SimpleNamespace(urls={'adapter.safetensors': 'http://unused'}))

        def delete_checkpoint_from_tinker_path(self, path: str):
            deleted.append(path)
            return _FakeFuture(None)

    monkeypatch.setitem(sys.modules, 'tinker', SimpleNamespace(ServiceClient=_FakeSC, RestClient=_FakeRC))
    monkeypatch.setattr(tn, 'load_tinker_api_key', lambda _kf: 'k')
    monkeypatch.setattr(tn, 'download_external_weights', lambda _urls, out_dir: [{'file': 'adapter.safetensors', 'bytes': 4}])

    out1 = tmp_path / 'exp1'
    out1.mkdir()
    args1 = tn.build_parser().parse_args([
        'export', '--state-path', 'tinker://r/weights/st1', '--export-name', 'tmp-exp', '--out-dir', str(out1),
    ])
    m1 = tn.cmd_export(args1)
    assert m1['remote_deleted'] is True
    assert deleted == ['tinker://exp/external_weights/tmp-exp']

    # Opt-out (--keep-remote-export) preserves the remote external_weights checkpoint.
    deleted.clear()
    out2 = tmp_path / 'exp2'
    out2.mkdir()
    args2 = tn.build_parser().parse_args([
        'export', '--state-path', 'tinker://r/weights/st1', '--export-name', 'keep-exp',
        '--out-dir', str(out2), '--keep-remote-export',
    ])
    m2 = tn.cmd_export(args2)
    assert m2['remote_deleted'] is False
    assert deleted == []



def test_inkling2_renderer_normalizes_teacher_text_content_parts():
    from tml_renderers.renderers import Inkling2

    renderer = Inkling2()
    row = {
        'task_id': 'train-teacher-text-part',
        'source': 'teacher',
        'messages': [
            {
                'role': 'user',
                'content': [{'type': 'teacher_text', 'text': 'Context from teacher span.'}],
            },
        ],
        'target': {'role': 'assistant', 'content': 'SOLVED_OK'},
    }
    datum, status = tn.build_sft_datum(row, renderer.tokenizer, renderer=renderer)
    assert status == 'ok' and datum is not None


def test_cmd_sft_skip_examples_counts_only_rendered_datums_after_render_errors(tmp_path, monkeypatch):
    """Resuming with --skip-examples=<examples_trained> must not repeat rows after earlier render errors."""
    import argparse
    import types

    data_path = tmp_path / 'sft.jsonl'
    rows = [
        {'id': 'bad_render', 'task_id': 't_bad', 'messages': [], 'target': {'role': 'assistant', 'content': 'BAD'}},
        {'id': 'none_datum', 'task_id': 't_none', 'messages': [], 'target': {'role': 'assistant', 'content': 'NONE'}},
        {'id': 'good_1', 'task_id': 't1', 'messages': [], 'target': {'role': 'assistant', 'content': 'G1'}},
        {'id': 'good_2', 'task_id': 't2', 'messages': [], 'target': {'role': 'assistant', 'content': 'G2'}},
        {'id': 'good_3', 'task_id': 't3', 'messages': [], 'target': {'role': 'assistant', 'content': 'G3'}},
        {'id': 'good_4', 'task_id': 't4', 'messages': [], 'target': {'role': 'assistant', 'content': 'G4'}},
    ]
    data_path.write_text('\n'.join(json.dumps(r) for r in rows) + '\n', encoding='utf-8')
    key_file = tmp_path / 'key'
    key_file.write_text('fake-key\n', encoding='utf-8')

    trained_ids: list[str] = []

    class _FakeFuture:
        def __init__(self, val):
            self._val = val

        def result(self):
            return self._val

    class _FakeWeights:
        def to_torch(self):
            import torch
            return torch.ones(2)

    class _FakeDatum:
        def __init__(self, rid):
            self.rid = rid
            self.loss_fn_inputs = {'weights': _FakeWeights()}

    class _FakeTC:
        def forward_backward(self, batch, loss_fn):
            trained_ids.extend(d.rid for d in batch)
            return _FakeFuture(types.SimpleNamespace(metrics={'loss:sum': 1.0}))

        def optim_step(self, _params):
            return _FakeFuture(None)

        def save_weights_for_sampler(self, name):
            return _FakeFuture(types.SimpleNamespace(path=f'tinker://fake/sampler/{name}'))

        def save_state(self, name):
            return _FakeFuture(types.SimpleNamespace(path=f'tinker://fake/weights/{name}'))

    class _FakeSC:
        def create_lora_training_client(self, **_kw):
            return _FakeFuture(_FakeTC())

        def create_training_client_from_state_with_optimizer(self, *_a, **_kw):
            return _FakeFuture(_FakeTC())

        def create_rest_client(self):
            return types.SimpleNamespace(delete_checkpoint_from_tinker_path=lambda _p: _FakeFuture(None))

    fake_tinker = types.SimpleNamespace(
        ServiceClient=lambda: _FakeSC(),
        RestClient=lambda: types.SimpleNamespace(delete_checkpoint_from_tinker_path=lambda _p: _FakeFuture(None)),
        AdamParams=lambda **kw: kw,
        types=types.SimpleNamespace(AdamParams=lambda **kw: kw),
    )
    monkeypatch.setitem(sys.modules, 'tinker', fake_tinker)
    monkeypatch.setattr(tn, 'load_tinker_renderer_and_tokenizer', lambda _tc, _m: (None, None))
    monkeypatch.setattr(tn, 'load_held_exclusions', lambda *_a, **_kw: frozenset())

    def _fake_build(row, *_a, **_kw):
        if row['id'] == 'bad_render':
            raise ValueError('simulated render failure')
        if row['id'] == 'none_datum':
            return None, 'empty_target'
        return _FakeDatum(row['id']), 'ok'

    monkeypatch.setattr(tn, 'build_sft_datum', _fake_build)

    def _make_args(work_dir, *, max_steps, start_step=0, skip_examples=0):
        return argparse.Namespace(
            key_file=str(key_file),
            held_manifest=None,
            allow_unverified_held=True,
            work=str(work_dir),
            base_model='fake-model',
            lora_rank=8,
            train_unembed=False,
            resume_state=None,
            prune_resume_state=False,
            data=[str(data_path)],
            shuffle=False,
            shuffle_buffer=10,
            seed=1,
            start_step=start_step,
            max_steps=max_steps,
            skip_examples=skip_examples,
            keep_checkpoints=1,
            save_every=0,
            max_seq_len=1024,
            train_teacher_reasoning=False,
            batch_size=2,
            lr=1e-4,
            weight_decay=0.0,
            grad_clip_norm=1.0,
        )

    # First pass trains 1 step = 2 valid examples (good_1, good_2) after skipping bad_render & none_datum
    sum1 = tn.cmd_sft(_make_args(tmp_path / 'run1', max_steps=1, start_step=0, skip_examples=0))
    assert sum1['examples_trained'] == 2
    assert trained_ids == ['good_1', 'good_2']

    # Resume pass skips examples_trained=2 valid datums -> must train ONLY good_3, good_4 (zero repeats!)
    trained_ids.clear()
    sum2 = tn.cmd_sft(_make_args(tmp_path / 'run2', max_steps=2, start_step=1, skip_examples=sum1['examples_trained']))
    assert sum2['examples_trained'] == 2
    assert trained_ids == ['good_3', 'good_4']
    assert sum2['skipped']['skipped_for_resume'] == 2


def test_row_is_held_fail_closed_splits_and_camel_case_keys():
    # Non-train splits are blocked fail-closed even when excluded set is empty.
    for bad_split in ('held', 'holdout', 'confirm', 'confirmation', 'ctrl_val_pool', 'test', 'eval', 'val', 'dev'):
        assert tn.row_is_held({'id': 'ok', 'split': bad_split}, frozenset()) is True
    assert tn.row_is_held({'id': 'ok', 'executor_split': 'confirm'}, frozenset()) is True
    assert tn.row_is_held({'id': 'ok', 'split': 'train'}, frozenset()) is False
    assert tn.row_is_held({'id': 'ok', 'split': 'student_train'}, frozenset()) is False
    assert tn.row_is_held({'id': 'ok', 'split': 'confirm'}, frozenset(), check_split=False) is False

    excl = frozenset({'held_camel', 'sg_held'})
    assert tn.row_is_held({'taskId': 'held_camel'}, excl) is True
    assert tn.row_is_held({'sourceGroup': 'sg_held'}, excl) is True
    assert tn.row_is_held({'sourceGroups': ['ok', 'sg_held']}, excl) is True
    assert tn.row_is_held({'task_id': 'clean', 'source_group': 'clean_sg'}, excl) is False


def test_build_grpo_datums_rejects_nonfinite_and_isolates_gspo_merge_scopes_and_think_renorm():
    rows = [
        # Non-finite reward and non-finite logprob must be skipped as invalid, never entering Tinker FB!
        {
            'task_id': 't_guard', 'group_id': 'g1', 'episode_id': 'ep_nan_r',
            'reward': float('nan'), 'passed': False,
            'prompt_ids': [1, 2], 'completion_ids': [3, 4], 'sampling_logprobs': [-0.1, -0.2],
        },
        {
            'task_id': 't_guard', 'group_id': 'g1', 'episode_id': 'ep_inf_lp',
            'reward': 1.0, 'passed': True,
            'prompt_ids': [1, 2], 'completion_ids': [3, 4], 'sampling_logprobs': [-0.1, float('-inf')],
        },
        # Non-train split row must be skipped as held!
        {
            'task_id': 't_guard', 'group_id': 'g1', 'episode_id': 'ep_confirm',
            'split': 'confirm', 'reward': 1.0, 'passed': True,
            'prompt_ids': [1, 2], 'completion_ids': [3, 4], 'sampling_logprobs': [-0.1, -0.2],
        },
        # Valid supervisor + executor turns in ep_a and ep_b with matching prefixes but distinct GSPO scopes.
        {
            'task_id': 't_guard', 'group_id': 'g1', 'episode_id': 'ep_a',
            'joint_role': 'supervisor', 'reward_scope': 'episode',
            'reward': 1.0, 'passed': True,
            'prompt_ids': [1, 2, 3], 'completion_ids': [10, 99, 11], 'sampling_logprobs': [-0.1, -0.2, -0.3],
        },
        {
            'task_id': 't_guard', 'group_id': 'g1', 'episode_id': 'ep_a',
            'joint_role': 'executor', 'reward_scope': 'executor_case', 'executor_case_id': 'c1',
            'reward': 1.0, 'passed': True,
            'prompt_ids': [1, 2, 3, 10, 99, 11, 50], 'completion_ids': [12, 99, 13], 'sampling_logprobs': [-0.2, -0.3, -0.4],
        },
        {
            'task_id': 't_guard', 'group_id': 'g1', 'episode_id': 'ep_b',
            'joint_role': 'supervisor', 'reward_scope': 'episode',
            'reward': 0.0, 'passed': False,
            'prompt_ids': [1, 2, 3], 'completion_ids': [20, 99, 21], 'sampling_logprobs': [-0.5, -0.6, -0.7],
        },
        {
            'task_id': 't_guard', 'group_id': 'g1', 'episode_id': 'ep_b',
            'joint_role': 'executor', 'reward_scope': 'executor_case', 'executor_case_id': 'c2',
            'reward': 0.0, 'passed': False,
            'prompt_ids': [1, 2, 3, 20, 99, 21, 50], 'completion_ids': [22, 99, 23], 'sampling_logprobs': [-0.6, -0.7, -0.8],
        },
    ]
    datums, stats = tn.build_grpo_datums(
        rows,
        loss_fn='gspo',
        rl_think_weight=0.2,
        think_close_id=99,
        merge_prefix_chains=True,
    )
    assert stats['skipped_invalid'] == 2
    assert stats['skipped_held'] == 1
    # GSPO must NOT merge supervisor and executor_case turns across distinct advantage scopes.
    assert stats['turns_merged'] == 0
    assert len(datums) == 4


def test_close_tinker_client_handles_service_client_status_future_and_zero_arg() -> None:
    calls: list[tuple[str, str | None, float | None]] = []

    class _FakeFuture:
        def __init__(self, status: str, detail: str | None) -> None:
            self._status = status
            self._detail = detail

        def result(self, timeout: float | None = None) -> None:
            calls.append((self._status, self._detail, timeout))

    class _FakeServiceClient:
        def close(self, status: str, detail: str | None = None) -> _FakeFuture:
            return _FakeFuture(status, detail)

    zero_arg_closed = []

    class _FakeZeroArgClient:
        def close(self) -> None:
            zero_arg_closed.append(True)

    tn.close_tinker_client(_FakeServiceClient(), status='interrupted', detail='timeout', timeout_s=7.5)
    assert calls == [('interrupted', 'timeout', 7.5)]

    tn.close_tinker_client(_FakeZeroArgClient())
    assert zero_arg_closed == [True]

    # Child SamplingClient/TrainingClient sharing parent ServiceClient's `.holder` must NOT close it!
    shared_holder_closed = []

    class _SharedHolder:
        def close(self) -> None:
            shared_holder_closed.append(True)

    class _FakeSamplingClient:
        def __init__(self, holder: _SharedHolder) -> None:
            self.holder = holder

    tn.close_tinker_client(_FakeSamplingClient(_SharedHolder()))
    assert shared_holder_closed == []




