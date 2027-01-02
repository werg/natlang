"""Comprehensive unit tests for all 4 high-leverage training/distill/eval throughput fixes."""
from __future__ import annotations

import json
import sys
import threading
import time
from pathlib import Path
from types import SimpleNamespace

import pytest

REPO = Path(__file__).resolve().parents[2]
for _p in (str(REPO / 'scripts' / 'neuralese_data'), str(REPO / 'training' / 'neuralese'), str(REPO)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import eval_public_10x_benchmark as eval10x  # noqa: E402
import tinker_rl_loop as trl  # noqa: E402
import tinker_segmented_distill as tsd  # noqa: E402


# --------------------------------------------------------------------------- Helpers


class _FakeFuture:
    def __init__(self, value=None, exc: Exception | None = None, on_result=None):
        self._value = value
        self._exc = exc
        self._on_result = on_result

    def result(self, timeout=None):
        if self._on_result is not None:
            self._on_result()
        if self._exc is not None:
            raise self._exc
        return self._value


class _SimpleTokenizer:
    def encode(self, text: str) -> list[int]:
        return [10 + (ord(ch) % 50) for ch in str(text)]

    def decode(self, tokens) -> str:
        return ' '.join(f'tok{t}' for t in tokens)


class _FakeModelInput:
    def __init__(self, ints: list[int]):
        self._ints = list(ints)
        self.length = len(self._ints)

    @classmethod
    def from_ints(cls, ints):
        return cls(list(ints))

    def to_ints(self) -> list[int]:
        return list(self._ints)


class _FakeDatum:
    def __init__(self, model_input, loss_fn_inputs):
        self.model_input = model_input
        self.loss_fn_inputs = dict(loss_fn_inputs)


class _FakeAdamParams:
    def __init__(self, learning_rate: float, grad_clip_norm: float = 1.0, weight_decay: float = 0.0):
        self.learning_rate = learning_rate
        self.grad_clip_norm = grad_clip_norm
        self.weight_decay = weight_decay


class _FakeTensorData:
    def __init__(self, data):
        self.data = list(data)

    @classmethod
    def from_torch(cls, tensor):
        return cls(tensor.tolist())


class _FakeTinkerMod:
    ModelInput = _FakeModelInput
    Datum = _FakeDatum
    AdamParams = _FakeAdamParams
    TensorData = _FakeTensorData


def _make_seg(ep: str, turn: int, *, user_content: str = 'solve', action_content: str = 'action_payload_long_enough') -> tsd.SegmentedTurn:
    return tsd.SegmentedTurn(
        episode_id=ep,
        workflow_id='wf_test',
        turn_index=turn,
        history_messages=({'role': 'user', 'content': user_content},),
        tools=(),
        teacher_action={'role': 'assistant', 'content': action_content},
        include_action_nll=True,
        is_repair_turn=False,
        episode_val_score=1.0,
    )


# --------------------------------------------------------------------------- 1. tinker_segmented_distill.py


def test_segmented_distill_default_max_prompt_tokens_48000():
    assert tsd.DEFAULT_MAX_PROMPT_TOKENS == 48000


def test_render_segment_prompt_and_action_single_pass_no_double_render(monkeypatch):
    from score_decision_teacher import TINKER_FREE_MODEL, load_tinker_renderer_and_tokenizer

    renderer, tokenizer = load_tinker_renderer_and_tokenizer(None, TINKER_FREE_MODEL)
    seg = _make_seg('ep_single', 0, user_content='Inspect repo and fix bug', action_content='Fixed the bug.')

    # Compute ground-truth using render_oai_request_to_inkling before blocking it.
    _, expected_prefix, _ = trl.render_oai_request_to_inkling(seg.history_messages, None, renderer)
    special = tokenizer.encode_special
    expected_prompt = list(expected_prefix) + [special('message_model'), special('content_thinking')]

    # Now poison render_oai_request_to_inkling — single-pass render must NOT call it!
    def _must_not_call(*a, **k):
        raise AssertionError('Double prompt rendering detected: render_oai_request_to_inkling was called!')

    monkeypatch.setattr(trl, 'render_oai_request_to_inkling', _must_not_call)
    prompt_ids, action_ids, _ = tsd.render_segment_prompt_and_action(seg, renderer=renderer, tokenizer=tokenizer)
    assert prompt_ids == expected_prompt
    assert action_ids[:2] == [special('message_model'), special('content_text')]
    assert tokenizer.decode(action_ids[2:-2]) == 'Fixed the bug.'


def test_segmented_distill_parallel_batch_estep_prompt_logprobs_last_n_and_pipelined_mstep():
    tok = _SimpleTokenizer()
    segs = [_make_seg(f'ep{i}', 0, user_content=f'prompt_{i}') for i in range(4)]

    events: list[str] = []
    last_n_seen: list[int | None] = []

    class _RecordingSampler:
        def sample(self, *, prompt, num_samples, sampling_params):
            events.append('sample_submit')
            seqs = [
                SimpleNamespace(tokens=[101, 102], logprobs=[-0.2, -0.3]),
                SimpleNamespace(tokens=[103, 104], logprobs=[-0.4, -0.5]),
            ]
            return _FakeFuture(
                SimpleNamespace(sequences=seqs),
                on_result=lambda: events.append('sample_await'),
            )

        def compute_logprobs(self, prompt, prompt_logprobs_last_n=None):
            events.append('lp_submit')
            last_n_seen.append(prompt_logprobs_last_n)
            n = prompt.length
            # Vary logprobs based on thought token so spread > min_spread.
            is_first_thought = 101 in prompt.to_ints()
            val = -0.2 if is_first_thought else -0.8
            lps = [None] * (n - int(prompt_logprobs_last_n or 0)) + [val] * int(prompt_logprobs_last_n or n)
            return _FakeFuture(lps, on_result=lambda: events.append('lp_await'))

    outcomes = tsd.sample_and_score_batch(
        segs,
        sampling_client=_RecordingSampler(),
        tinker_mod=_FakeTinkerMod,
        renderer=None,
        tokenizer=tok,
        k_samples=2,
        max_prompt_tokens=48000,
    )
    assert len(outcomes) == 4
    assert all(o.drop_reason is None and len(o.scored) == 2 for o in outcomes)

    # Verify Stage A submitted ALL 4 sample() calls BEFORE the first sample_await!
    first_sample_await = events.index('sample_await')
    assert events[:first_sample_await].count('sample_submit') == 4

    # Verify Stage B submitted ALL 4*2 = 8 compute_logprobs() calls BEFORE the first lp_await!
    first_lp_await = events.index('lp_await')
    assert events[:first_lp_await].count('lp_submit') == 8

    # Verify prompt_logprobs_last_n == len(action_ids) on every call!
    assert len(last_n_seen) == 8
    assert all(v == len(outcomes[0].action_ids) for v in last_n_seen)

    # Verify run_two_pass_tinker_step pipelines fb(gspo) + fb(ce) + optim_step BEFORE awaiting any future!
    m_events: list[str] = []

    class _PipelinedTC:
        def forward_backward(self, datums, loss_fn):
            m_events.append(f'submit_{loss_fn}')
            return _FakeFuture(SimpleNamespace(metrics={'loss': 0.1}), on_result=lambda: m_events.append(f'await_{loss_fn}'))

        def optim_step(self, params):
            m_events.append('submit_optim')
            return _FakeFuture(SimpleNamespace(), on_result=lambda: m_events.append('await_optim'))

    step_res = tsd.run_two_pass_tinker_step(_PipelinedTC(), ['g'], ['c'], tinker_mod=_FakeTinkerMod)
    assert step_res['updated'] is True
    assert m_events[:3] == ['submit_gspo', 'submit_cross_entropy', 'submit_optim']
    assert m_events[3:] == ['await_gspo', 'await_cross_entropy', 'await_optim']


def test_segmented_distill_prefilter_does_not_burn_visits_and_logs_drop_reasons(tmp_path: Path):
    tok = _SimpleTokenizer()
    segs = [
        _make_seg('too_long', 0, user_content='x' * 500, action_content='short_action_ok'),
        _make_seg('good_seg', 0, user_content='short', action_content='good_action_content'),
        _make_seg('low_spread', 0, user_content='low', action_content='low_spread_action'),
        _make_seg('hard_flat', 0, user_content='hard', action_content='hard_flat_action_txt'),
        _make_seg('trunc_seg', 0, user_content='trunc', action_content='trunc_action_content'),
        _make_seg('rpc_fail', 0, user_content='rpcerr', action_content='rpc_action_content'),
    ]

    # Map rendered prompt lengths to segment roles so our fake sampler returns targeted outcomes.
    prompt_to_role: dict[tuple[int, ...], str] = {}
    for s in segs:
        p, _, _ = tsd.render_segment_prompt_and_action(s, renderer=None, tokenizer=tok)
        prompt_to_role[tuple(p)] = s.episode_id

    class _MixedSampler:
        def sample(self, *, prompt, num_samples, sampling_params):
            role = prompt_to_role[tuple(prompt.to_ints())]
            if role == 'rpc_fail':
                return _FakeFuture(exc=TimeoutError('sample rpc timeout'))
            if role == 'trunc_seg':
                return _FakeFuture(SimpleNamespace(sequences=[SimpleNamespace(tokens=[], logprobs=[])]))
            return _FakeFuture(
                SimpleNamespace(
                    sequences=[
                        SimpleNamespace(tokens=[201, 202], logprobs=[-0.2, -0.2]),
                        SimpleNamespace(tokens=[203, 204], logprobs=[-0.2, -0.2]),
                    ]
                )
            )

        def compute_logprobs(self, prompt, prompt_logprobs_last_n=None):
            toks = prompt.to_ints()
            n = len(toks)
            # Identify good_seg (high spread), hard_flat (hard low-spread -> CE rescue), vs low_spread (mastered -> drop).
            good_prefix = next(k for k, v in prompt_to_role.items() if v == 'good_seg')
            hard_prefix = next(k for k, v in prompt_to_role.items() if v == 'hard_flat')
            if tuple(toks[:len(good_prefix)]) == good_prefix:
                val = -0.2 if 201 in toks else -0.9
            elif tuple(toks[:len(hard_prefix)]) == hard_prefix:
                val = -0.65
            else:
                val = -0.02
            return _FakeFuture([val] * n)

    pruned_paths: list[str] = []

    class _DummyRest:
        def delete_checkpoint_from_tinker_path(self, path: str):
            pruned_paths.append(path)
            return _FakeFuture(None)

    class _DummyTC:
        def forward_backward(self, datums, loss_fn):
            return _FakeFuture(SimpleNamespace(metrics={}))

        def optim_step(self, params):
            return _FakeFuture(SimpleNamespace())

        def save_weights_for_sampler(self, name: str):
            return _FakeFuture(SimpleNamespace(path=f'tinker://run/sampler/{name}'))

        def save_state(self, name: str):
            return _FakeFuture(SimpleNamespace(path=f'tinker://run/state/{name}'))

    class _DummySC:
        def create_sampling_client(self, model_path: str):
            return _FakeFuture(_MixedSampler())

    work = tmp_path / 'distill_drops'
    hist = tsd.run_segmented_distill_loop(
        segs,
        training_client=_DummyTC(),
        sampling_client=_MixedSampler(),
        service_client=_DummySC(),
        tinker_mod=_FakeTinkerMod,
        renderer=None,
        tokenizer=tok,
        work_dir=work,
        steps=1,
        batch_segments=6,
        k_samples=2,
        max_prompt_tokens=200,
        min_action_tokens=4,
        min_spread=0.05,
        rest_client=_DummyRest(),
        init_sampler_path='tinker://run/sampler/init-0',
        max_epochs=2,
        seed=1,
    )
    assert len(hist) == 1
    row = hist[0]
    assert row['kept_segments'] == 1
    assert row['ce_only_segments_kept'] == 1
    assert row['dropped_too_long'] == 1
    assert row['dropped_truncated_thought'] == 1
    assert row['dropped_low_spread'] == 1
    assert row['dropped_rpc_error'] == 1

    # Critical check: too_long and rpc_fail did NOT burn visits in the visit ledger!
    ledger = tsd.load_visit_ledger(work / 'segment_visit_ledger.json')
    assert 'too_long#t0' not in ledger
    assert 'rpc_fail#t0' not in ledger
    assert ledger['good_seg#t0'] == 1
    assert ledger['low_spread#t0'] == 1
    assert ledger['trunc_seg#t0'] == 1

    # Background prune joined cleanly before return and pruned init sampler!
    assert 'tinker://run/sampler/init-0' in pruned_paths


# --------------------------------------------------------------------------- 2. tinker_rl_loop.py


def test_rl_loop_resolve_task_workers_and_case_seconds_default():
    # Previously 6 // 4 == 1 (serialized!). Now 3 groups overlap, gated by semaphore(6).
    tw, ep_lim = trl.resolve_task_workers(6, max_workers=6, group_size=4)
    assert tw == 3 and ep_lim == 6

    tw2, ep_lim2 = trl.resolve_task_workers(8, max_workers=16, group_size=4)
    assert tw2 == 8 and ep_lim2 == 16

    tw3, ep_lim3 = trl.resolve_task_workers(6, max_workers=12, group_size=4, max_concurrent_episodes=10)
    assert tw3 == 5 and ep_lim3 == 10

    args = trl.parse_args(['--work', '/tmp/test_rl_defaults'])
    assert args.case_seconds == 240
    assert args.async_hindsight_opsd_retry is True
    assert args.max_concurrent_episodes is None

    args_sync = trl.parse_args(['--work', '/tmp/test_rl_defaults', '--no-async-hindsight-opsd-retry', '--max-concurrent-episodes', '14'])
    assert args_sync.async_hindsight_opsd_retry is False
    assert args_sync.max_concurrent_episodes == 14


def test_streaming_backfill_starts_immediately_before_straggler_finishes():
    straggler_release = threading.Event()
    backfill_started = threading.Event()
    completed_callbacks: list[str] = []

    class _Sched:
        def __init__(self):
            self._q = [('evolve_swe', {'id': 'bf_0'}), ('evolve_swe', {'id': 'bf_1'})]

        def next_batch(self, n: int):
            out = self._q[:n]
            self._q = self._q[n:]
            return out

    initial = [
        ('evolve_swe', {'id': 'fast_zero_0'}),
        ('evolve_swe', {'id': 'fast_zero_1'}),
        ('evolve_swe', {'id': 'slow_straggler'}),
    ]

    def _run_group(idx: int, item):
        _, row = item
        tid = row['id']
        gid = f'g-{idx}'
        if tid == 'slow_straggler':
            # Block until we prove backfill has ALREADY started concurrently!
            assert backfill_started.wait(timeout=3.0), 'Backfill waited for slow straggler (wave barrier regression!)'
            straggler_release.wait(timeout=1.0)
            eps = [
                {'task_id': tid, 'group_id': gid, 'reward': 1.0, 'passed': True, 'timed_out': False},
                {'task_id': tid, 'group_id': gid, 'reward': 0.0, 'passed': False, 'timed_out': False},
            ]
            return [{'task_id': tid, 'group_id': gid}], eps
        if tid.startswith('bf_'):
            backfill_started.set()
            straggler_release.set()
            eps = [
                {'task_id': tid, 'group_id': gid, 'reward': 1.0, 'passed': True, 'timed_out': False},
                {'task_id': tid, 'group_id': gid, 'reward': 0.0, 'passed': False, 'timed_out': False},
            ]
            return [{'task_id': tid, 'group_id': gid}], eps
        # Fast 0-spread tasks
        eps = [
            {'task_id': tid, 'group_id': gid, 'reward': 0.0, 'passed': False, 'timed_out': False},
            {'task_id': tid, 'group_id': gid, 'reward': 0.0, 'passed': False, 'timed_out': False},
        ]
        return [{'task_id': tid, 'group_id': gid}], eps

    turns, eps, backfilled = trl.collect_step_with_spread_backfill(
        initial,
        scheduler=_Sched(),
        run_group_fn=_run_group,
        min_spread_groups=2,
        max_total_tasks=5,
        max_workers=3,
        on_group_complete=lambda t, e: completed_callbacks.append(e[0]['task_id']),
    )
    assert backfill_started.is_set()
    assert backfilled == 1
    assert trl._count_spread_groups_in_episodes(eps) == 2
    assert len(turns) == 4
    assert len(completed_callbacks) == 4


def test_async_hindsight_opsd_queue_adds_zero_wall_time_and_drains_twins():
    retry_gate = threading.Event()
    retry_ran = threading.Event()

    q = trl.AsyncHindsightOpsdQueue(excluded=frozenset(), max_workers=1)
    failed_eps = [{
        'task_id': 'task_async_1',
        'source_groups': ['sg1'],
        'group_id': 's0001-t00',
        'full_episode_key': 's0001-t00_evolve-s00',
        'passed': False,
        'timed_out': False,
        'critical_failure': False,
        'turns': [{'messages': [{'role': 'user', 'content': 'u'}], 'target': {'role': 'assistant', 'content': 'fail'}}],
    }]

    def _slow_retry():
        retry_gate.wait(timeout=3.0)
        retry_ran.set()
        return {
            'task_id': 'task_async_1',
            'source_groups': ['sg1'],
            'group_id': 's0001-t00',
            'full_episode_key': 's0001-t00_evolve-hindsight-s02',
            'attempt_id': 's0001-t00_evolve-hindsight-s02',
            'passed': True,
            'timed_out': False,
            'critical_failure': False,
            'hindsight_privileged': True,
            'hindsight_privileged_retry': True,
            'turns': [{'messages': [{'role': 'user', 'content': 'u'}], 'target': {'role': 'assistant', 'content': 'fixed!'}}],
        }

    t0 = time.monotonic()
    queued = q.submit(_slow_retry, failed_episodes=failed_eps, step=1, checkpoint_path='ckpt://s1')
    submit_elapsed = time.monotonic() - t0
    assert queued is True
    assert submit_elapsed < 0.2  # Non-blocking!

    retry_gate.set()
    twins, passed = q.shutdown(wait=True)
    assert retry_ran.is_set()
    assert passed == 1
    assert len(twins) == 1
    assert twins[0]['task_id'] == 'task_async_1'
    assert twins[0]['answers_withheld'] is True


def test_save_state_every_cadence_and_pipelined_fb_optim_order():
    # save_state_every=5 over steps 1..12 -> ONLY steps 5, 10, 12!
    saved = [
        s for s in range(1, 13)
        if trl.should_save_state_at_step(s, save_state_every=5, start_step=0, max_steps=12)
    ]
    assert saved == [5, 10, 12]
    assert trl.should_save_state_at_step(5, save_state_every=0, start_step=0, max_steps=12) is False
    # If step 20 was skipped (zero-variance), step 21 must catch up immediately rather than waiting until 30.
    assert trl.should_save_state_at_step(
        21, save_state_every=10, start_step=0, max_steps=40, last_state_step=10
    ) is True
    assert trl.should_save_state_at_step(
        19, save_state_every=10, start_step=0, max_steps=40, last_state_step=10
    ) is False

    # Verify _execute_tinker_fb_and_optim pipelines ALL chunks + aux_ce + optim_step BEFORE first await!
    events: list[str] = []

    class _PipelinedTC:
        def forward_backward(self, chunk, loss_fn):
            events.append(f'submit_{loss_fn}_{len(chunk)}')
            return _FakeFuture(
                SimpleNamespace(metrics={'loss:sum': 1.0}),
                on_result=lambda: events.append(f'await_{loss_fn}'),
            )

        def optim_step(self, adam_params):
            events.append('submit_optim')
            return _FakeFuture(SimpleNamespace(), on_result=lambda: events.append('await_optim'))

    c1 = [SimpleNamespace(model_input=SimpleNamespace(length=10))]
    c2 = [SimpleNamespace(model_input=SimpleNamespace(length=20))]
    ce1 = [SimpleNamespace(model_input=SimpleNamespace(length=15))]

    _, _, metrics = trl._execute_tinker_fb_and_optim(
        _PipelinedTC(),
        [c1, c2],
        loss_fn='gspo',
        adam_params=_FakeAdamParams(1e-5),
        step=7,
        aux_ce_chunks=[ce1],
    )
    assert events[:4] == ['submit_gspo_1', 'submit_gspo_1', 'submit_cross_entropy_1', 'submit_optim']
    assert events[4:] == ['await_gspo', 'await_gspo', 'await_cross_entropy', 'await_optim']
    assert metrics['fb_chunks'] == 2
    assert metrics['opsd_ce_chunks'] == 1


def test_overlapped_kl_ref_prefetch_reuses_in_flight_futures():
    calls = []

    class _RefClient:
        def compute_logprobs(self, model_input, prompt_logprobs_last_n=None):
            calls.append((tuple(model_input.to_ints()), prompt_logprobs_last_n))
            n = model_input.length
            return _FakeFuture([-0.4] * n)

    turns = [
        {
            'task_id': 't_kl',
            'group_id': 'g1',
            'episode_id': 'ep_win',
            'reward': 1.0,
            'passed': True,
            'timed_out': False,
            'prompt_ids': [1, 2, 3],
            'completion_ids': [4, 5],
            'sampling_logprobs': [-0.3, -0.3],
        },
        {
            'task_id': 't_kl',
            'group_id': 'g1',
            'episode_id': 'ep_lose',
            'reward': 0.0,
            'passed': False,
            'timed_out': False,
            'prompt_ids': [1, 2, 3],
            'completion_ids': [6, 7],
            'sampling_logprobs': [-0.5, -0.5],
        },
    ]
    eps = [
        {'task_id': 't_kl', 'group_id': 'g1', 'reward': 1.0, 'passed': True, 'timed_out': False},
        {'task_id': 't_kl', 'group_id': 'g1', 'reward': 0.0, 'passed': False, 'timed_out': False},
    ]

    ref = _RefClient()
    cache: dict = {}
    lock = threading.Lock()
    build_kwargs = {
        'loss_fn': 'gspo',
        'merge_prefix_chains': True,
        'prompt_mean_loss': True,
        'episode_mean_loss': True,
    }

    # 1. Mixed-spread group immediately prefetches KL futures!
    dispatched = trl.prefetch_reference_kl_for_group_turns(
        turns,
        eps,
        ref_client=ref,
        kl_coef=0.02,
        prefetched_futures=cache,
        cache_lock=lock,
        build_grpo_kwargs=build_kwargs,
        tinker_mod=_FakeTinkerMod,
    )
    assert dispatched == 2
    assert len(calls) == 2

    # 2. Zero-spread group must NOT prefetch!
    zero_eps = [
        {'task_id': 't_zero', 'group_id': 'g0', 'reward': 0.0, 'passed': False, 'timed_out': False},
        {'task_id': 't_zero', 'group_id': 'g0', 'reward': 0.0, 'passed': False, 'timed_out': False},
    ]
    assert trl.prefetch_reference_kl_for_group_turns(
        turns, zero_eps, ref_client=ref, kl_coef=0.02, prefetched_futures=cache, cache_lock=lock,
        build_grpo_kwargs=build_kwargs, tinker_mod=_FakeTinkerMod,
    ) == 0
    assert len(calls) == 2

    # 3. Final KL step consumes prefetched futures with ZERO additional compute_logprobs RPCs!
    datums, _ = trl.build_grpo_datums(turns, **build_kwargs, tinker_mod=_FakeTinkerMod)
    kl_stats, _ = trl.apply_reference_kl_with_recovery(
        datums,
        ref_client=ref,
        kl_coef=0.02,
        prefetched_futures=cache,
        tinker_mod=_FakeTinkerMod,
    )
    assert len(calls) == 2  # Zero duplicate RPCs!
    assert kl_stats['kl_datums_prefetched'] == 2
    assert kl_stats['kl_datums_scored'] == 2


# --------------------------------------------------------------------------- 4. eval_public_10x_benchmark.py


def test_eval_public_10x_concurrency_resolution_and_command_forwarding():
    # Fast-pulse defaults: 6 suites x 2 tasks = 12 <= 12
    assert eval10x.resolve_eval_concurrency(6, fast_pulse=True) == (6, 2)
    # Non-fast-pulse defaults: 1 x 1
    assert eval10x.resolve_eval_concurrency(6, fast_pulse=False) == (1, 1)
    # Cap enforcement: suite_workers * task_concurrency <= 12
    assert eval10x.resolve_eval_concurrency(6, fast_pulse=True, suite_workers=6, task_concurrency=4) == (6, 2)
    assert eval10x.resolve_eval_concurrency(6, fast_pulse=False, suite_workers=3, task_concurrency=5) == (3, 4)

    cmd_seq = eval10x.build_evolve_eval_command(
        node_bin='node',
        work_domain=Path('/tmp/d'),
        tasks_path=Path('/tmp/t.json'),
        out_dir=Path('/tmp/o'),
        concurrency=1,
    )
    assert '--concurrency' not in cmd_seq

    cmd_par = eval10x.build_evolve_eval_command(
        node_bin='node',
        work_domain=Path('/tmp/d'),
        tasks_path=Path('/tmp/t.json'),
        out_dir=Path('/tmp/o'),
        concurrency=2,
    )
    idx = cmd_par.index('--concurrency')
    assert cmd_par[idx + 1] == '2'
    assert '--no-architect' in cmd_par


def test_eval_public_10x_cmd_run_arm_parallel_suites_and_concurrency_flag(tmp_path: Path, monkeypatch):
    suite_dir = tmp_path / 'suites'
    suites = ['bigcodebench_hard', 'bird_sql_dev', 'aider_polyglot']
    for s in suites:
        (suite_dir / s).mkdir(parents=True)
        (suite_dir / s / 'tasks.json').write_text(
            json.dumps([{'id': f'{s}_t1', 'domain': 'software-engineering'}]),
            encoding='utf-8',
        )

    barrier = threading.Barrier(len(suites), timeout=3.0)
    seen_cmds: dict[str, list[str]] = {}
    lock = threading.Lock()

    def _fake_run(cmd, env=None, capture_output=True, text=True, check=False):
        # All 3 suites MUST reach the barrier simultaneously (proving real ThreadPoolExecutor concurrency!).
        barrier.wait()
        suite_name = Path(cmd[cmd.index('--tasks') + 1]).parent.name
        with lock:
            seen_cmds[suite_name] = list(cmd)
        payload = {
            'passed': 1,
            'total': 1,
            'results': [{'taskId': f'{suite_name}_t1', 'finalPassed': True, 'costs': {'initialTokens': 100, 'initialTurns': 1}}],
        }
        return SimpleNamespace(returncode=0, stdout=json.dumps(payload), stderr='')

    monkeypatch.setattr(eval10x, 'find_dev_node_bin', lambda: 'node')
    monkeypatch.setattr(eval10x.subprocess, 'run', _fake_run)

    out_dir = tmp_path / 'arm_out'
    rc = eval10x.main([
        'run-arm',
        '--arm', 'pulse_par',
        '--suite-dir', str(suite_dir),
        '--suites', ','.join(suites),
        '--server', 'http://127.0.0.1:9999/v1',
        '--model', 'test-model',
        '--out-dir', str(out_dir),
        '--empty-domain',
        '--fast-pulse',
    ])
    assert rc == 0
    assert set(seen_cmds.keys()) == set(suites)
    for s, cmd in seen_cmds.items():
        c_idx = cmd.index('--concurrency')
        assert cmd[c_idx + 1] == '2'

    summary = json.loads((out_dir / 'arm_summary.json').read_text(encoding='utf-8'))
    # Deterministic suite ordering preserved!
    assert list(summary['suites'].keys()) == suites
    assert summary['suite_workers'] == 3
    assert summary['task_concurrency'] == 2
