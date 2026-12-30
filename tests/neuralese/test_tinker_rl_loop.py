"""Unit tests for the live online Tinker GRPO proxy & episode-level group advantages."""
from __future__ import annotations

import json
import sys
from pathlib import Path
from types import SimpleNamespace
import urllib.request

import pytest

REPO = Path(__file__).resolve().parents[2]
SCRIPTS_DIR = REPO / 'scripts' / 'neuralese_data'
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import tinker_natlang as tn  # noqa: E402
import tinker_rl_loop as trl  # noqa: E402


class _FakeFuture:
    def __init__(self, value):
        self._value = value

    def result(self):
        return self._value


def test_publish_tinker_recovery_pointer_before_pruning(tmp_path, monkeypatch):
    path = tmp_path / 'latest.json'
    samplers = ['sampler-1', 'sampler-2']
    states = ['state-1', 'state-2']
    metadata = {'step': 5, 'loop_step': 7, 'sampler_path': samplers[-1], 'state_path': states[-1]}
    deleted = []

    def delete(old):
        assert json.loads(path.read_text()) == metadata
        deleted.append(old)

    def fail(*args):
        raise OSError('recovery pointer write failed')

    rest = SimpleNamespace(delete_checkpoint_from_tinker_path=delete)
    with monkeypatch.context() as m:
        m.setattr(tn, 'write_json_durable', fail)
        with pytest.raises(OSError, match='write failed'):
            trl._publish_recovery_pointer(path, metadata, rest, samplers, states, 1)
    assert not deleted
    trl._publish_recovery_pointer(path, metadata, rest, samplers, states, 0)
    assert deleted == ['sampler-1', 'state-1']
    assert samplers == ['sampler-2'] and states == ['state-2']


def test_tinker_sampling_proxy_roundtrip_tool_call_and_exact_logprobs():
    from tml_renderers import chat as tr_chat, tinker as tr_tinker
    from tml_renderers.renderers import Inkling2

    renderer = Inkling2()
    tools = [{
        'type': 'function',
        'function': {
            'name': 'eval',
            'description': 'run code',
            'parameters': {'type': 'object', 'properties': {'code': {'type': 'string'}}},
        },
    }]
    # Pre-render a valid Inkling2 completion (thinking + tool call) to return from our fake sampler.
    msgs_in = [{'role': 'user', 'content': 'Compute 1+1.'}]
    full_ml = tr_chat.MessageList.from_openai_chat_dicts(
        msgs_in + [{
            'role': 'assistant',
            'reasoning_content': 'add one and one',
            'content': '',
            'tool_calls': [{'id': 'c0', 'type': 'function', 'function': {'name': 'eval', 'arguments': '{"code":"1+1"}'}}],
        }],
        tools=tools,
    )
    ex = renderer.render_for_sft(full_ml)[0]
    mi_full, _ = tr_tinker.training_example_to_tinker_model_input_and_weights(ex)
    full_toks = [int(t) for c in mi_full.chunks for t in c.tokens]
    _, prompt_ids, _ = trl.render_oai_request_to_inkling(msgs_in, tools, renderer)
    comp_toks = full_toks[len(prompt_ids):]
    comp_lps = [-0.25] * len(comp_toks)

    class _FakeSampler:
        def sample(self, model_input, num_samples, sampling_params):
            seq = SimpleNamespace(tokens=comp_toks, logprobs=comp_lps)
            return _FakeFuture(SimpleNamespace(sequences=[seq]))

    proxy = trl.TinkerSamplingProxy(_FakeSampler(), renderer, renderer.tokenizer, model_label='tinker://test')
    proxy.start()
    try:
        url = proxy.episode_url('ep42')
        req = urllib.request.Request(
            url,
            data=json.dumps({'messages': msgs_in, 'tools': tools, 'temperature': 1.0, 'top_p': 0.95}).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            body = json.loads(resp.read().decode('utf-8'))

        choice = body['choices'][0]
        assert choice['finish_reason'] == 'tool_calls'
        msg = choice['message']
        assert msg['reasoning_content'] == 'add one and one'
        assert msg['tool_calls'][0]['function']['name'] == 'eval'

        caps = proxy.pop_captures('ep42')
        assert len(caps) == 1
        assert caps[0]['prompt_ids'] == prompt_ids
        assert caps[0]['completion_ids'] == comp_toks
        assert caps[0]['sampling_logprobs'] == comp_lps
        # Isolated per episode key
        assert proxy.pop_captures('ep99') == []
    finally:
        proxy.stop()


def test_build_grpo_datums_computes_baseline_per_episode_not_per_turn():
    # Episode A (pass=1.0) has 3 turns; Episode B (fail=0.0) has 1 turn.
    # True episode mean = 0.5, std = 0.5 -> Ep A adv = +1.0, Ep B adv = -1.0 (NOT turn-weighted 0.75!).
    rollouts = [
        {'task_id': 't1', 'group_id': 'g1', 'episode_id': 'epA', 'prompt_ids': [1, 2], 'completion_ids': [3], 'sampling_logprobs': [-0.1], 'reward': 1.0},
        {'task_id': 't1', 'group_id': 'g1', 'episode_id': 'epA', 'prompt_ids': [1, 2], 'completion_ids': [4], 'sampling_logprobs': [-0.2], 'reward': 1.0},
        {'task_id': 't1', 'group_id': 'g1', 'episode_id': 'epA', 'prompt_ids': [1, 2], 'completion_ids': [5], 'sampling_logprobs': [-0.3], 'reward': 1.0},
        {'task_id': 't1', 'group_id': 'g1', 'episode_id': 'epB', 'prompt_ids': [1, 2], 'completion_ids': [6], 'sampling_logprobs': [-0.4], 'reward': 0.0},
    ]
    datums, stats = tn.build_grpo_datums(rollouts, loss_fn='gspo')
    assert stats['groups_with_spread'] == 1
    assert len(datums) == 4
    assert datums[0].loss_fn_inputs['advantages'].to_torch().tolist()[-1] == pytest.approx(1.0, rel=1e-5)
    assert datums[3].loss_fn_inputs['advantages'].to_torch().tolist()[-1] == pytest.approx(-1.0, rel=1e-5)
    # GSPO requires sequence_ratio_mask = 0 on prompt tokens, 1 on completion tokens
    assert datums[0].loss_fn_inputs['sequence_ratio_mask'].to_torch().tolist() == [0.0, 1.0]


def test_extract_rollout_score_handles_dict_reward_and_budget_exhaustion():
    # Exact task_rollouts.score dict reward format
    out_ok, r_ok, p_ok, to_ok = trl.extract_rollout_score(
        {'sample': 0, 'outcome': 'task_success', 'reward': {'quality': 1.0, 'graded': 1.0}}
    )
    assert (out_ok, r_ok, p_ok, to_ok) == ('task_success', 1.0, True, False)

    # Partial credit capped <= 0.4 on semantic_mismatch
    out_p, r_p, p_p, to_p = trl.extract_rollout_score(
        {'sample': 1, 'outcome': 'semantic_mismatch', 'reward': {'quality': 0.0, 'graded': 0.75}}
    )
    assert (out_p, r_p, p_p, to_p) == ('semantic_mismatch', 0.4, False, False)

    # Budget exhaustion / truncation ALWAYS scores 0.0
    out_b, r_b, p_b, to_b = trl.extract_rollout_score(
        {'sample': 2, 'outcome': 'budget_exhaustion', 'reward': {'quality': 0.0, 'graded': 0.5}}
    )
    assert (out_b, r_b, p_b, to_b) == ('budget_exhaustion', 0.0, False, True)


def test_tinker_sampling_proxy_routes_child_calls_to_lfm3_worker():
    from tml_renderers import chat as tr_chat, tinker as tr_tinker
    from tml_renderers.renderers import Inkling2

    renderer = Inkling2()
    root_msgs = [{'role': 'system', 'content': 'Root'}, {'role': 'user', 'content': 'Orchestrate task X'}]
    child_msgs = [{'role': 'system', 'content': 'Child'}, {'role': 'user', 'content': 'Subtask Y'}]

    full_ml = tr_chat.MessageList.from_openai_chat_dicts(
        root_msgs + [{'role': 'assistant', 'content': 'root plan'}],
    )
    ex = renderer.render_for_sft(full_ml)[0]
    mi_full, _ = tr_tinker.training_example_to_tinker_model_input_and_weights(ex)
    full_toks = [int(t) for c in mi_full.chunks for t in c.tokens]
    _, prompt_ids, _ = trl.render_oai_request_to_inkling(root_msgs, None, renderer)
    comp_toks = full_toks[len(prompt_ids):]
    comp_lps = [-0.2] * len(comp_toks)

    sampler_calls = []

    class _FakeSampler:
        def sample(self, model_input, num_samples, sampling_params):
            sampler_calls.append(len(model_input.chunks))
            seq = SimpleNamespace(tokens=comp_toks, logprobs=comp_lps)
            return _FakeFuture(SimpleNamespace(sequences=[seq]))

    worker_calls = []

    def _fake_worker_http(url, payload, timeout_s):
        worker_calls.append((url, payload['model'], payload['messages']))
        return {
            'id': 'chatcmpl-lfm3',
            'object': 'chat.completion',
            'choices': [{'index': 0, 'message': {'role': 'assistant', 'content': 'lfm3 child result'}, 'finish_reason': 'stop'}],
            'usage': {'prompt_tokens': 15, 'completion_tokens': 7, 'total_tokens': 22},
        }

    proxy = trl.TinkerSamplingProxy(
        _FakeSampler(),
        renderer,
        renderer.tokenizer,
        model_label='tinker://inkling',
        worker_endpoint='http://127.0.0.1:8081',
        worker_model_id='lfm3-1.7b',
        worker_http_fn=_fake_worker_http,
    )
    proxy.start()
    try:
        proxy.configure_episode('ep_del', delegate_children=True)
        url = proxy.episode_url('ep_del')

        # Turn 0 (root) -> served by Inkling on Tinker
        req0 = urllib.request.Request(
            url,
            data=json.dumps({'messages': root_msgs, 'temperature': 1.0}).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        with urllib.request.urlopen(req0, timeout=10) as resp0:
            body0 = json.loads(resp0.read().decode('utf-8'))
        assert 'root plan' in (body0['choices'][0]['message'].get('content') or '')

        # Turn 1 (child prompt signature differs) -> routed to local LFM3 worker!
        req1 = urllib.request.Request(
            url,
            data=json.dumps({'messages': child_msgs, 'temperature': 1.0}).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        with urllib.request.urlopen(req1, timeout=10) as resp1:
            body1 = json.loads(resp1.read().decode('utf-8'))
        assert body1['choices'][0]['message']['content'] == 'lfm3 child result'

        # Turn 2 (root follow-up shares messages[:2]) -> served by Inkling again!
        root_followup = root_msgs + [{'role': 'assistant', 'content': 'root plan'}, {'role': 'user', 'content': 'child returned'}]
        req2 = urllib.request.Request(
            url,
            data=json.dumps({'messages': root_followup, 'temperature': 1.0}).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        with urllib.request.urlopen(req2, timeout=10) as resp2:
            json.loads(resp2.read().decode('utf-8'))

        inkling_turns, worker_turns = proxy.pop_episode_captures('ep_del')
        assert len(inkling_turns) == 2  # Root Turn 0 and Root Turn 2 ONLY
        assert len(worker_turns) == 1   # Child Turn 1 routed to LFM3
        assert worker_turns[0]['succeeded'] is True
        assert worker_turns[0]['actor_role'] == 'worker'
        assert worker_turns[0]['turn_index'] == 1
        assert inkling_turns[0]['turn_index'] == 0 and inkling_turns[1]['turn_index'] == 2
        assert len(sampler_calls) == 2
        assert len(worker_calls) == 1 and worker_calls[0][0] == 'http://127.0.0.1:8081/v1/chat/completions'
    finally:
        proxy.stop()


def test_librarian_kb_group_counterfactual_lift_and_default_eval():
    from tml_renderers import chat as tr_chat, tinker as tr_tinker
    from tml_renderers.renderers import Inkling2

    renderer = Inkling2()
    task_row = {
        'id': 'kb-task-1',
        'family': 'librarian_kb',
        'source_groups': ['grp-a'],
        'kb_task': True,
        'scope': 'natlang:swe',
        'lesson': 'Always check subprocess.returncode before parsing stdout.',
        'neighbors': [{'text': 'Check file existence first', 'similarity': 0.55, 'ema_lift': 0.02}],
        'consumer_cases': [
            {'prompt': 'How to safely run subprocess?', 'expected': 'returncode'},
            {'prompt': 'What to check before parsing stdout?', 'expected': 'returncode'},
        ],
        'shuffled_kb_text': 'Unrelated note about CSS margins.',
    }
    msgs = trl.format_librarian_kb_messages(task_row)
    _, prompt_ids, _ = trl.render_oai_request_to_inkling(msgs, None, renderer)

    def _encode_reply(text: str) -> list[int]:
        ml = tr_chat.MessageList.from_openai_chat_dicts(msgs + [{'role': 'assistant', 'content': text}])
        ex = renderer.render_for_sft(ml)[0]
        mi_f, _ = tr_tinker.training_example_to_tinker_model_input_and_weights(ex)
        toks = [int(t) for c in mi_f.chunks for t in c.tokens]
        return toks[len(prompt_ids):]

    replies = [
        _encode_reply('ADD_NEW\nAlways verify subprocess.returncode == 0 before parsing stdout.'),
        _encode_reply('SKIP'),
    ]
    call_idx = {'i': 0}

    class _FakeSampler:
        def sample(self, model_input, num_samples, sampling_params):
            toks = replies[call_idx['i'] % len(replies)]
            call_idx['i'] += 1
            seq = SimpleNamespace(tokens=toks, logprobs=[-0.15] * len(toks))
            return _FakeFuture(SimpleNamespace(sequences=[seq]))

    def _mock_consumer_http(url, payload, timeout_s):
        sys_text = payload['messages'][0]['content']
        ans = 'Final answer: returncode' if 'returncode' in sys_text else 'Final answer: stdout'
        return {'choices': [{'message': {'role': 'assistant', 'content': ans}}]}

    # Verify default counterfactual consumer evaluator beats shuffled KB baseline
    cf_good = trl._default_eval_librarian_kb_lift(
        task_row,
        action='ADD_NEW',
        kb_entry_text='Always verify subprocess.returncode == 0.',
        consumer_endpoint='http://127.0.0.1:9999',
        http_fn=_mock_consumer_http,
    )
    assert cf_good['pass_rate_with'] == 1.0 and cf_good['pass_rate_without'] == 0.0
    assert cf_good['regressions'] == 0 and cf_good['baseline_kind'] == 'shuffled_kb'

    # End-to-end Librarian KB group through TinkerSamplingProxy
    proxy = trl.TinkerSamplingProxy(_FakeSampler(), renderer, renderer.tokenizer, model_label='tinker://test')
    grpo_turns, eps = trl.run_librarian_kb_group(
        task_row,
        group_id='s0001-t00',
        group_size=2,
        proxy=proxy,
        kb_lift_eval_fn=lambda row, *, action, kb_entry_text, sample_idx: trl._default_eval_librarian_kb_lift(
            row,
            action=action,
            kb_entry_text=kb_entry_text,
            consumer_endpoint='http://127.0.0.1:9999',
            http_fn=_mock_consumer_http,
        ),
    )
    assert len(eps) == 2 and len(grpo_turns) == 2
    assert eps[0]['rubric_kind'] == 'counterfactual_lift'
    assert eps[0]['passed'] is True and eps[0]['reward'] == pytest.approx(1.0)
    assert eps[1]['librarian_action'] == 'SKIP' and eps[1]['reward'] == pytest.approx(0.0)

    # Produces real non-zero GRPO spread between ADD_NEW (+1.0) and SKIP (0.0)
    datums, stats = tn.build_grpo_datums(grpo_turns, loss_fn='gspo')
    assert stats['groups_with_spread'] == 1 and len(datums) == 2


def test_confirmation_split_program_authoring_extract_and_scoring(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    from natlang_neuralese.rl import task_rollouts

    task_row = {
        'id': 'author-task-1',
        'family': 'program_authoring',
        'source_groups': ['auth-grp'],
        'rubric_kind': 'program_authoring',
        'confirmation_cases': [{'id': 'c1'}, {'id': 'c2'}],
        'dev_cases': [{'id': 'd1'}],
        'semantics': {'root': 'Author a reusable .nl program.', 'files': {}},
    }

    def _fake_prepare(ns):
        out = Path(ns.out)
        out.mkdir(parents=True, exist_ok=True)
        q = [
            {'key': 's7-task-000-00', 'sample': 0, 'index': 0},
            {'key': 's7-task-000-01', 'sample': 1, 'index': 0},
        ]
        (out / 'queue.jsonl').write_text(''.join(json.dumps(x) + '\n' for x in q), encoding='utf-8')
        return {}

    def _fake_score(gdir, out_path, **kwargs):
        rows = [
            {'sample': 0, 'outcome': 'task_success', 'reward': {'quality': 1.0, 'graded': 1.0},
             'authored_program': 'export default nl`clean reusable program`;'},
            {'sample': 1, 'outcome': 'task_success', 'reward': {'quality': 1.0, 'graded': 1.0},
             'authored_program': 'export default nl`overfit dev program` + ' + ('x' * 500)},
        ]
        Path(out_path).write_text(''.join(json.dumps(r) + '\n' for r in rows), encoding='utf-8')
        return {}

    monkeypatch.setattr(task_rollouts, 'prepare', _fake_prepare)
    monkeypatch.setattr(task_rollouts, 'score', _fake_score)

    class _FakeProxy:
        port = 12345
        worker_endpoint = None

        def configure_episode(self, ep_key, *, delegate_children=False):
            return None

        def get_sampling_client(self):
            return None, 'tinker://test'

        def episode_url(self, ep_key):
            return f'http://127.0.0.1:12345/ep/{ep_key}/v1/chat/completions'

        def pop_episode_captures(self, ep_key):
            return [{
                'turn_index': 0,
                'actor_role': 'inkling',
                'invocation_role': 'root',
                'prompt_ids': [1, 2, 3],
                'completion_ids': [4, 5],
                'sampling_logprobs': [-0.1, -0.2],
                'prompt_tokens': 3,
                'completion_tokens': 2,
                'messages': [{'role': 'user', 'content': 'author'}],
                'tools': None,
                'assistant_message': {'role': 'assistant', 'content': 'done'},
                'truncated': False,
            }], []

    monkeypatch.setattr(trl.subprocess, 'run', lambda *a, **k: SimpleNamespace(returncode=0))

    def _fake_confirm_eval(trow, authored_program, gdir, proxy, sample_idx):
        if 'clean reusable' in authored_program:
            return {'confirmation_passed': 2, 'confirmation_total': 2, 'dev_passed': 1, 'dev_total': 1}
        # Overfits dev (1/1) but fails unseen confirmation split (0/2)!
        return {'confirmation_passed': 0, 'confirmation_total': 2, 'dev_passed': 1, 'dev_total': 1}

    grpo_turns, eps = trl.run_task_group(
        task_row,
        group_id='s0001-t01',
        group_size=2,
        work_dir=tmp_path,
        proxy=_FakeProxy(),  # type: ignore[arg-type]
        step=1,
        rubric_kind='program_authoring',
        authoring_char_budget=1000,
        confirmation_eval_fn=_fake_confirm_eval,
    )
    assert len(eps) == 2
    assert eps[0]['rubric_kind'] == 'program_authoring'
    assert eps[0]['passed'] is True and eps[0]['reward'] > 1.0
    assert eps[1]['passed'] is False and eps[1]['reward'] == 0.0
    assert eps[1]['rubric_score'].components['dev_rate_telemetry_only'] == 1.0
    assert grpo_turns[0]['reward'] == pytest.approx(eps[0]['reward'])
    assert grpo_turns[1]['reward'] == pytest.approx(0.0)


def test_rubric_scheduler_held_exclusion_and_cli_opt_outs(tmp_path: Path):
    # Extra rubric loader must exclude held tasks AND tasks whose nested confirmation_cases contain a held ID
    extra_file = tmp_path / 'authoring.jsonl'
    extra_file.write_text(
        '\n'.join([
            json.dumps({'id': 'ok-1', 'confirmation_cases': [{'id': 'c-safe'}]}),
            json.dumps({'id': 'held-top', 'confirmation_cases': [{'id': 'c-safe'}]}),
            json.dumps({'id': 'ok-nested-leak', 'confirmation_cases': [{'id': 'held-nested'}]}),
        ]) + '\n',
        encoding='utf-8',
    )
    loaded = trl.load_extra_rubric_tasks(
        [extra_file],
        excluded=frozenset({'held-top', 'held-nested'}),
        rubric_kind='program_authoring',
    )
    assert [r['id'] for r in loaded] == ['ok-1']

    buckets = trl.partition_tasks_by_rubric(
        [
            {'id': 'swe-1', 'family': 'ext_git-history_git_churn'},
            {'id': 'del-1', 'family': 'ext_composed_neuralese_relay'},
            {'id': 'gen-1', 'family': 'ext_gsm8k_word_problem'},
        ],
        authoring_tasks=loaded,
        librarian_tasks=[{'id': 'kb-1', 'kb_task': True, 'lesson': 'L'}],
        rubric_mix={'repo_swe': 0.25, 'program_authoring': 0.25, 'delegation_steering': 0.25, 'counterfactual_lift': 0.25},
    )
    sched = trl.RubricBatchScheduler(
        buckets,
        {'repo_swe': 0.25, 'program_authoring': 0.25, 'delegation_steering': 0.25, 'counterfactual_lift': 0.25},
        seed=7,
    )
    drawn = sched.next_batch(40)
    seen_kinds = {k for k, _ in drawn}
    assert seen_kinds == {'repo_swe', 'program_authoring', 'delegation_steering', 'counterfactual_lift'}

    # CLI defaults and opt-outs override positive values
    args_def = trl.parse_args(['--work', str(tmp_path)])
    assert args_def.rubric_mix is None
    assert args_def.concise_pass_bonus == pytest.approx(0.05)
    assert args_def.idiomatic_bonus == pytest.approx(0.05)
    assert args_def.budget_exhaustion_penalty == pytest.approx(0.10)

    args_optin = trl.parse_args([
        '--work', str(tmp_path),
        '--rubric-mix', 'repo_swe=0.35,program_authoring=0.25,delegation_steering=0.25,counterfactual_lift=0.15',
        '--concise-pass-bonus', '0.05',
        '--idiomatic-bonus', '0.05',
        '--budget-exhaustion-penalty', '0.15',
    ])
    assert args_optin.concise_pass_bonus == pytest.approx(0.05)
    assert args_optin.idiomatic_bonus == pytest.approx(0.05)
    assert args_optin.budget_exhaustion_penalty == pytest.approx(0.15)

    args_optout = trl.parse_args([
        '--work', str(tmp_path),
        '--concise-pass-bonus', '0.05',
        '--no-concise-pass-bonus',
        '--idiomatic-bonus', '0.05',
        '--no-idiomatic-bonus',
        '--budget-exhaustion-penalty', '0.15',
        '--no-budget-exhaustion-penalty',
    ])
    assert args_optout.concise_pass_bonus == 0.0
    assert args_optout.idiomatic_bonus == 0.0
    assert args_optout.budget_exhaustion_penalty == 0.0


def test_run_task_group_repo_swe_shaping_delegation_and_rollout_recording(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    from natlang_neuralese.rl import task_rollouts
    from natlang_neuralese.rl.tinker_rubrics import TrajectoryRecorder

    def _fake_prepare(ns):
        out = Path(ns.out)
        out.mkdir(parents=True, exist_ok=True)
        q = [
            {'key': 's7-task-000-00', 'sample': 0, 'index': 0},
            {'key': 's7-task-000-01', 'sample': 1, 'index': 0},
            {'key': 's7-task-000-02', 'sample': 2, 'index': 0},
        ]
        (out / 'queue.jsonl').write_text(''.join(json.dumps(x) + '\n' for x in q), encoding='utf-8')
        return {}

    def _fake_score(gdir, out_path, **kwargs):
        rows = [
            {'sample': 0, 'outcome': 'task_success', 'reward': {'quality': 1.0, 'graded': 1.0, 'execution_efficiency': {'repeated_actions': 0}}},
            {'sample': 1, 'outcome': 'task_success', 'reward': {'quality': 1.0, 'graded': 1.0, 'execution_efficiency': {'repeated_actions': 0}}},
            {'sample': 2, 'outcome': 'semantic_mismatch', 'reward': {'quality': 0.0, 'graded': 0.25}},
        ]
        Path(out_path).write_text(''.join(json.dumps(r) + '\n' for r in rows), encoding='utf-8')
        return {}

    monkeypatch.setattr(task_rollouts, 'prepare', _fake_prepare)
    monkeypatch.setattr(task_rollouts, 'score', _fake_score)
    monkeypatch.setattr(trl.subprocess, 'run', lambda *a, **k: SimpleNamespace(returncode=0))

    class _MockProxy:
        port = 12346
        worker_endpoint = 'http://127.0.0.1:8081/v1/chat/completions'

        def __init__(self):
            self.configured = {}

        def configure_episode(self, ep_key, *, delegate_children=False):
            self.configured[ep_key] = delegate_children

        def get_sampling_client(self):
            return None, 'tinker://test'

        def episode_url(self, ep_key):
            return f'http://127.0.0.1:12346/ep/{ep_key}/v1/chat/completions'

        def pop_episode_captures(self, ep_key):
            if ep_key.endswith('-00'):
                # Sample 0: concise idiomatic Natlang pass (1 root Inkling turn + 1 delegated LFM3 child turn)
                inkling = [{
                    'turn_index': 0, 'actor_role': 'inkling', 'invocation_role': 'root',
                    'prompt_ids': [1, 2], 'completion_ids': [3, 4], 'sampling_logprobs': [-0.1, -0.2],
                    'prompt_tokens': 2, 'completion_tokens': 2,
                    'messages': [{'role': 'user', 'content': 'fix repo'}], 'tools': None,
                    'assistant_message': {
                        'role': 'assistant',
                        'tool_calls': [{'id': 'c1', 'type': 'function', 'function': {
                            'name': 'eval', 'arguments': json.dumps({'code': 'return await nl`patch file`();', 'finish': True})
                        }}],
                    },
                    'truncated': False,
                }]
                worker = [{
                    'turn_index': 1, 'actor_role': 'worker', 'invocation_role': 'child',
                    'executor_case_id': 'hidden-a', 'executor_split': 'ctrl_val_pool',
                    'prompt_tokens': 10, 'completion_tokens': 5,
                    'messages': [{'role': 'user', 'content': 'patch file'}], 'tools': None,
                    'assistant_message': {'role': 'assistant', 'content': 'patched'},
                    'truncated': False, 'succeeded': True,
                }] if self.configured.get(ep_key) else []
                return inkling, worker
            if ep_key.endswith('-01'):
                # Sample 1: verbose brute-force bash pass (longer completion, 2 calls, bash only)
                inkling = [
                    {
                        'turn_index': 0, 'actor_role': 'inkling', 'invocation_role': 'root',
                        'prompt_ids': [1, 2], 'completion_ids': list(range(10, 40)), 'sampling_logprobs': [-0.1] * 30,
                        'prompt_tokens': 2, 'completion_tokens': 30,
                        'messages': [{'role': 'user', 'content': 'fix repo'}], 'tools': None,
                        'assistant_message': {
                            'role': 'assistant',
                            'tool_calls': [{'id': 'b1', 'type': 'function', 'function': {'name': 'bash', 'arguments': '{"cmd":"ls"}'}}],
                        },
                        'truncated': False,
                    },
                    {
                        'turn_index': 1, 'actor_role': 'inkling', 'invocation_role': 'root',
                        'prompt_ids': [1, 2, 3], 'completion_ids': list(range(40, 70)), 'sampling_logprobs': [-0.1] * 30,
                        'prompt_tokens': 3, 'completion_tokens': 30,
                        'messages': [{'role': 'user', 'content': 'fix repo'}], 'tools': None,
                        'assistant_message': {
                            'role': 'assistant',
                            'tool_calls': [{'id': 'b2', 'type': 'function', 'function': {'name': 'bash', 'arguments': '{"cmd":"pytest"}'}}],
                        },
                        'truncated': False,
                    },
                ]
                return inkling, []
            # Sample 2: failing episode (partial credit)
            inkling = [{
                'turn_index': 0, 'actor_role': 'inkling', 'invocation_role': 'root',
                'prompt_ids': [1, 2], 'completion_ids': [9], 'sampling_logprobs': [-0.5],
                'prompt_tokens': 2, 'completion_tokens': 1,
                'messages': [{'role': 'user', 'content': 'fix repo'}], 'tools': None,
                'assistant_message': {'role': 'assistant', 'content': 'failed'},
                'truncated': False,
            }]
            return inkling, []

    proxy = _MockProxy()
    swe_row = {'id': 'swe-task-1', 'family': 'ext_git-history_git_churn', 'source_groups': ['sg1'], 'semantics': {'root': 'fix'}}
    grpo_turns, eps = trl.run_task_group(
        swe_row,
        group_id='s0001-t00',
        group_size=3,
        work_dir=tmp_path,
        proxy=proxy,  # type: ignore[arg-type]
        step=1,
        rubric_kind='repo_swe',
        concise_pass_bonus=0.05,
        idiomatic_bonus=0.05,
    )
    assert eps[0]['rubric_kind'] == 'repo_swe'
    # Concise idiomatic pass (sample 0) strictly beats verbose bash pass (sample 1), both beat failing sample 2
    assert eps[0]['reward'] > eps[1]['reward'] >= 1.0 > eps[2]['reward'] > 0.0
    # Shaped rewards synced onto grpo_turns!
    turn_rewards = {t['episode_id']: t['reward'] for t in grpo_turns}
    assert turn_rewards[eps[0]['full_episode_key']] == pytest.approx(eps[0]['reward'])
    assert turn_rewards[eps[1]['full_episode_key']] == pytest.approx(eps[1]['reward'])

    # Delegation steering: worker turns recorded in episode turns, EXCLUDED from Inkling grpo_turns
    del_row = {'id': 'del-task-1', 'family': 'ext_composed_neuralese_relay', 'source_groups': ['sg2'], 'semantics': {'root': 'orch'}}
    del_turns, del_eps = trl.run_task_group(
        del_row,
        group_id='s0001-t01',
        group_size=3,
        work_dir=tmp_path,
        proxy=proxy,  # type: ignore[arg-type]
        step=1,
        rubric_kind='delegation_steering',
        concise_pass_bonus=0.05,
        idiomatic_bonus=0.05,
    )
    assert del_eps[0]['rubric_kind'] == 'delegation_steering'
    assert del_eps[0]['worker_calls'] == 1 and del_eps[0]['inkling_calls'] == 1
    assert del_eps[0]['inkling_completion_tokens'] == 2
    assert del_eps[0]['worker_completion_tokens'] == 5
    assert del_eps[0]['rubric_score'].components['offload_share'] == pytest.approx(5.0 / 7.0)
    assert del_eps[0]['rubric_score'].components['worker_delegation'] > 0.0
    assert len(del_eps[0]['turns']) == 2  # Both calls count toward usage before redaction
    ep0_grpo_turns = [t for t in del_turns if t['episode_id'] == del_eps[0]['full_episode_key']]
    assert len(ep0_grpo_turns) == 1  # ONLY Inkling turn in GRPO datums!

    # Record ALL episodes (pass + fail) into recorded-rollouts.jsonl and verify schema provenance
    rec_path = tmp_path / 'recorded-rollouts.jsonl'
    recorder = TrajectoryRecorder(rec_path, excluded_ids=frozenset({'held-x'}))
    for ep in eps + del_eps:
        assert recorder.record_episode(
            task_id=ep['task_id'],
            turns=ep['turns'],
            score=ep['rubric_score'],
            step=1,
            checkpoint_path='tinker://ckpt/step-1',
            source_groups=ep['source_groups'],
            usage={
                'model_calls': ep['model_calls'],
                'inkling_calls': ep['inkling_calls'],
                'worker_calls': ep['worker_calls'],
                'prompt_tokens': ep['prompt_tokens'],
                'completion_tokens': ep['completion_tokens'],
                'total_tokens': ep['total_tokens'],
            },
            idiomatic_signals=ep['idiomatic_signals'],
            metadata={'group_id': ep['group_id'], 'outcome': ep['outcome'],
                      'confirmation_result': {'confirmation_total': 1, 'case_outcomes': {'hidden-a': {}}}},
        )
    saved = [json.loads(line) for line in rec_path.read_text(encoding='utf-8').splitlines()]
    assert len(saved) == 6
    assert saved[0]['rubric_kind'] == 'repo_swe'
    assert 'concise_pass_bonus' in saved[0]['reward_breakdown']
    assert 'idiomatic_bonus' in saved[0]['reward_breakdown']
    assert saved[0]['usage']['model_calls'] == 1
    assert saved[0]['idiomatic_signals']['natlang_eval_calls'] == 1
    assert saved[2]['passed'] is False  # Mid-training failures archived too!
    assert saved[3]['rubric_kind'] == 'delegation_steering'
    assert saved[3]['usage']['worker_calls'] == 1
    assert [t['actor_role'] for t in saved[3]['turns']] == ['inkling']
    assert saved[3]['metadata']['redacted_hidden_executor_turns'] == 1
    assert saved[3]['metadata']['confirmation_result'] == {'confirmation_total': 1}
    assert 'hidden-a' not in rec_path.read_text()


def test_sampling_proxy_rejects_missing_or_nonfinite_logprobs(monkeypatch):
    """Missing or non-finite sampling logprobs must raise loudly instead of silently substituting 0.0."""
    import types

    class _FakeFuture:
        def __init__(self, val):
            self._val = val

        def result(self):
            return self._val

    class _FakeClient:
        def __init__(self, tokens, logprobs):
            self._tokens = tokens
            self._logprobs = logprobs

        def sample(self, *_a, **_kw):
            seq = types.SimpleNamespace(tokens=self._tokens, logprobs=self._logprobs)
            return _FakeFuture(types.SimpleNamespace(sequences=[seq]))

    fake_tinker = types.SimpleNamespace(types=types.SimpleNamespace(SamplingParams=lambda **kw: kw))
    monkeypatch.setitem(sys.modules, 'tinker', fake_tinker)
    monkeypatch.setattr(trl, 'render_oai_request_to_inkling', lambda *_a, **_kw: ('mi', [1, 2], None))
    monkeypatch.setattr(
        trl, 'parse_inkling_tokens_to_oai_message',
        lambda *_a, **_kw: {'role': 'assistant', 'content': 'ok'},
    )

    body = {'messages': [{'role': 'user', 'content': 'hi'}]}

    # 1. Missing logprobs on non-empty completion MUST fail closed
    proxy_missing = trl.TinkerSamplingProxy(
        _FakeClient([10, 11], None),
        renderer=object(),
        tokenizer=object(),
    )
    with pytest.raises(RuntimeError, match='missing or mismatched per-token logprobs'):
        proxy_missing._handle_chat_completion('ep1', body)

    # 2. Non-finite logprobs MUST fail closed
    proxy_nan = trl.TinkerSamplingProxy(
        _FakeClient([10, 11], [-0.5, float('nan')]),
        renderer=object(),
        tokenizer=object(),
    )
    with pytest.raises(RuntimeError, match='non-finite logprobs'):
        proxy_nan._handle_chat_completion('ep2', body)

    # 3. Empty completion with logprobs=None is valid (empty list)
    proxy_empty = trl.TinkerSamplingProxy(
        _FakeClient([], None),
        renderer=object(),
        tokenizer=object(),
    )
    resp = proxy_empty._handle_chat_completion('ep3', body)
    assert resp['choices'][0]['message']['content'] == 'ok'


def test_librarian_default_evaluator_rejects_negated_substring_and_missing_expected():
    """Negated prose like 'The answer is not Paris' and missing expected oracles must never produce positive KB lift."""
    # 1. Negated answer containing 'Paris' as substring must score 0.0 (not positive lift!)
    def _fake_http(_url, payload, _timeout):
        sys_msg = payload['messages'][0]['content']
        if 'Helpful KB' in sys_msg:
            return {'choices': [{'message': {'content': 'The answer is not Paris.'}}]}
        return {'choices': [{'message': {'content': 'Lyon'}}]}

    res_neg = trl._default_eval_librarian_kb_lift(
        {'consumer_cases': [{'id': 'c1', 'prompt': 'Capital of France?', 'expected': 'Paris'}]},
        action='ADD_NEW',
        kb_entry_text='Helpful KB note',
        consumer_endpoint='http://127.0.0.1:9999',
        http_fn=_fake_http,
    )
    assert res_neg['pass_rate_with'] == 0.0
    assert res_neg['pass_rate_without'] == 0.0

    # 2. Exact normalized final answer (including Final answer: / <think> stripping) MUST score 1.0
    def _fake_http_good(_url, payload, _timeout):
        sys_msg = payload['messages'][0]['content']
        if 'Helpful KB' in sys_msg:
            return {'choices': [{'message': {'content': '<think>recall</think>\nFinal answer: Paris.'}}]}
        return {'choices': [{'message': {'content': 'Lyon'}}]}

    res_good = trl._default_eval_librarian_kb_lift(
        {'consumer_cases': [{'id': 'c1', 'prompt': 'Capital of France?', 'expected': 'Paris'}]},
        action='ADD_NEW',
        kb_entry_text='Helpful KB note',
        consumer_endpoint='http://127.0.0.1:9999',
        http_fn=_fake_http_good,
    )
    assert res_good['pass_rate_with'] == 1.0
    assert res_good['pass_rate_without'] == 0.0

    # 3. Missing expected oracle MUST fail closed with ValueError (never treat nonempty reply as correct)
    with pytest.raises(ValueError, match="missing a non-empty 'expected'"):
        trl._default_eval_librarian_kb_lift(
            {'consumer_cases': [{'id': 'c_no_exp', 'prompt': 'Say anything'}]},
            action='ADD_NEW',
            kb_entry_text='Helpful KB note',
            consumer_endpoint='http://127.0.0.1:9999',
            http_fn=_fake_http_good,
        )


def test_rubric_batch_scheduler_state_dict_and_advance_prevent_resume_replay():
    """Resuming a RubricBatchScheduler via state_dict or advance() must continue without replaying opening tasks."""
    buckets = {
        'repo_swe': [{'id': f'swe_{i}'} for i in range(10)],
        'program_authoring': [{'id': f'auth_{i}'} for i in range(10)],
        'natlang_grpo': [{'id': f'grpo_{i}'} for i in range(10)],
    }
    mix = {'repo_swe': 0.5, 'program_authoring': 0.5}

    # Uninterrupted reference schedule: 3 steps x 4 tasks = 12 draws
    ref = trl.RubricBatchScheduler(buckets, mix, seed=104)
    step1 = [(k, r['id']) for k, r in ref.next_batch(4)]
    step2 = [(k, r['id']) for k, r in ref.next_batch(4)]
    saved_after_step2 = ref.state_dict(step=2)
    step3_ref = [(k, r['id']) for k, r in ref.next_batch(4)]

    # Resume path A: restore from saved scheduler-state.json -> exact match to step3_ref!
    resumed_a = trl.RubricBatchScheduler(buckets, mix, seed=104)
    assert resumed_a.load_state_dict(saved_after_step2) == 2
    step3_a = [(k, r['id']) for k, r in resumed_a.next_batch(4)]
    assert step3_a == step3_ref
    assert step3_a != step1

    # Resume path B: no saved state file -> advance(start_step * tasks_per_step) -> exact match to step3_ref!
    resumed_b = trl.RubricBatchScheduler(buckets, mix, seed=104)
    resumed_b.advance(2 * 4)
    step3_b = [(k, r['id']) for k, r in resumed_b.next_batch(4)]
    assert step3_b == step3_ref
    assert step3_b != step1


def test_memetic_task_row_binding_and_fail_fast_without_native_endpoint(tmp_path: Path):
    """Memetic tasks must bind out/endpoint/runtime/sampling_config/spec_sha256 and fail fast without a native endpoint."""
    raw_spec = tmp_path / 'raw-memetic-spec.json'
    raw_spec.write_text(json.dumps({
        'schema': 'natlang.memetic-episode/1',
        'program': {'id': 'prog-1'},
        'out': None,
        'endpoint': None,
        'runtime': None,
        'sampling_config': None,
        'budget': {'evaluations': 2},
        'eval': {'samples': 2, 'case_seconds': 180, 'max_model_requests': 20, 'max_turns': 20, 'seed_base': 1},
    }), encoding='utf-8')
    mem_row = {
        'id': 'memetic:demo@1234',
        'family': 'memetic_improve',
        'semantics': {'world': {'kind': 'memetic', 'task': str(raw_spec), 'case_seconds': 300}},
    }
    assert trl.is_memetic_world_task(mem_row)

    # Binding rewrites memetic-spec.json inside gdir with exact sha256 and non-null paths
    # Even when world['case_seconds'] is huge (7200), bind_layout MUST size eval.case_seconds strictly inside case_seconds!
    mem_row['semantics']['world']['case_seconds'] = 7200
    gdir = tmp_path / 'g1'
    gdir.mkdir()
    cfg = gdir / 'chat-config.json'
    cfg.write_text('{"top_p": 0.95}\n', encoding='utf-8')
    bound = trl.bind_memetic_task_row(
        mem_row, gdir, endpoint='http://127.0.0.1:8123/', sampling_config=cfg, case_seconds=360,
    )
    bound_spec_path = Path(bound['semantics']['world']['task'])
    assert bound_spec_path == gdir / 'memetic-spec.json'
    assert bound_spec_path.is_file()
    spec_data = json.loads(bound_spec_path.read_text(encoding='utf-8'))
    assert spec_data['out'] == str(gdir / 'memetic')
    assert spec_data['endpoint'] == 'http://127.0.0.1:8123'
    assert spec_data['runtime'].endswith('ts-host')
    assert spec_data['sampling_config'] == str(cfg)
    assert spec_data['layout'] == 'staged'
    # 360 // (evaluations=2 + 3) == 72 (strictly inside 360, NOT 7200 // 5 == 1440!)
    assert spec_data['eval']['case_seconds'] == 72
    assert len(bound['semantics']['world']['spec_sha256']) == 64

    # Missing native-state endpoint fails fast instead of silently crashing every episode at 0 turns
    class _NoWorkerProxy:
        worker_endpoint = None
        port = 9999

    with pytest.raises(ValueError, match='native-state endpoint'):
        trl.run_task_group(
            mem_row,
            group_id='g-fail',
            group_size=2,
            work_dir=tmp_path,
            proxy=_NoWorkerProxy(),  # type: ignore[arg-type]
            step=1,
            rubric_kind='counterfactual_lift',
        )


def test_run_task_group_clears_stale_group_dir_on_resume(tmp_path: Path, monkeypatch):
    """Resuming from an earlier checkpoint must wipe stale post-checkpoint group dirs so rollouts run fresh."""
    stale_dir = tmp_path / 'groups' / 's0141-t00'
    stale_dir.mkdir(parents=True)
    stale_journal = stale_dir / 's7-task-000-00.journal.jsonl'
    stale_journal.write_text('{"event":"finish","status":"complete"}\n', encoding='utf-8')
    seen_stale_during_prepare = []

    from natlang_neuralese.rl import task_rollouts

    def _fake_prepare(ns):
        seen_stale_during_prepare.append(stale_journal.exists())
        (Path(ns.out) / 'queue.jsonl').write_text(
            json.dumps({'key': 's7-task-000-00', 'sample': 0, 'output': str(Path(ns.out) / 'r.jsonl')}) + '\n',
            encoding='utf-8',
        )

    def _fake_score(gdir, out_path, **_kw):
        Path(out_path).write_text(
            json.dumps({'sample': 0, 'outcome': 'task_success', 'reward': 1.0}) + '\n',
            encoding='utf-8',
        )

    class _FakeSubproc:
        returncode = 0

    class _FakeProxy:
        port = 12345
        worker_endpoint = None

        def configure_episode(self, *_a, **_kw):
            pass

        def get_sampling_client(self):
            return None, 'fake-model'

        def episode_url(self, ep_key):
            return f'http://127.0.0.1:{self.port}/ep/{ep_key}/v1/chat/completions'

        def pop_episode_captures(self, _ep_key):
            return ([{
                'messages': [{'role': 'user', 'content': 'hi'}],
                'assistant_message': {'role': 'assistant', 'content': 'ok'},
                'prompt_ids': [1, 2],
                'completion_ids': [3],
                'sampling_logprobs': [-0.1],
                'prompt_tokens': 2,
                'completion_tokens': 1,
                'truncated': False,
            }], [])

    monkeypatch.setattr(task_rollouts, 'prepare', _fake_prepare)
    monkeypatch.setattr(task_rollouts, 'score', _fake_score)
    monkeypatch.setattr(trl.subprocess, 'run', lambda *a, **kw: _FakeSubproc())

    turns, eps = trl.run_task_group(
        {'id': 'task-1', 'family': 'demo', 'semantics': {}},
        group_id='s0141-t00',
        group_size=1,
        work_dir=tmp_path,
        proxy=_FakeProxy(),  # type: ignore[arg-type]
        step=141,
        rubric_kind='repo_swe',
    )
    assert seen_stale_during_prepare == [False]
    assert len(turns) == 1 and len(eps) == 1 and eps[0]['passed']


def test_proxy_sample_timeout_uses_future_result_without_deprecated_cancel_and_returns_504(monkeypatch):
    """Hung Tinker APIFuture must time out via fut.future().result(timeout=...) without calling deprecated fut.cancel()."""
    import urllib.error
    import urllib.request
    import warnings

    events = []

    class _StdConcurrentFuture:
        def result(self, timeout=None):
            events.append(('future_result', timeout))
            assert timeout == pytest.approx(0.05)
            raise TimeoutError('simulated remote sampler hang')

        def cancel(self):
            events.append(('inner_cancel', None))
            return True

    class _TinkerStyleAPIFuture:
        def future(self):
            events.append(('future_getter', None))
            return _StdConcurrentFuture()

        def result(self, timeout=None):
            events.append(('direct_result', timeout))
            raise TimeoutError('should use future().result')

        def cancel(self):
            warnings.warn('DEPRECATED: .cancel()', FutureWarning)
            events.append(('deprecated_cancel', None))
            return True

    class _HungClient:
        def sample(self, *args, **kwargs):
            return _TinkerStyleAPIFuture()

    class _TinyTok:
        def decode(self, ids, skip_special_tokens=False):
            return ''

    class _TinyRenderer:
        def stop(self):
            return []

    monkeypatch.setattr(
        trl,
        'render_oai_request_to_inkling',
        lambda messages, tools, renderer: (SimpleNamespace(), [1, 2, 3], SimpleNamespace()),
    )

    proxy = trl.TinkerSamplingProxy(
        _HungClient(),
        _TinyRenderer(),
        _TinyTok(),
        sample_timeout_s=0.05,
    )
    port = proxy.start()
    try:
        req = urllib.request.Request(
            f'http://127.0.0.1:{port}/ep/ep-hang/v1/chat/completions',
            data=json.dumps({'messages': [{'role': 'user', 'content': 'hi'}]}).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter('always')
            with pytest.raises(urllib.error.HTTPError) as exc_info:
                urllib.request.urlopen(req, timeout=5.0)
        assert exc_info.value.code == 504
        assert events == [('future_getter', None), ('future_result', 0.05)]
        assert not any(issubclass(w.category, FutureWarning) for w in caught)
        assert proxy.pop_captures('ep-hang') == []
    finally:
        proxy.stop()


def test_proxy_caps_max_tokens_by_default_with_opt_out_and_zero_retries_on_timeout(tmp_path: Path, monkeypatch):
    """Client max_tokens=15000 must be capped to default_max_tokens by default (opt-out --no-cap-max-tokens),
    and run_task_group must set request_retries=0 when sample_timeout_s > 0."""
    seen_max_tokens: list[int] = []

    class _CapClient:
        def sample(self, _mi, *, num_samples, sampling_params):
            seen_max_tokens.append(int(sampling_params.max_tokens))
            return _FakeFuture(SimpleNamespace(sequences=[SimpleNamespace(tokens=[5], logprobs=[-0.1])]))

    monkeypatch.setattr(
        trl,
        'render_oai_request_to_inkling',
        lambda messages, tools, renderer: (SimpleNamespace(), [1, 2, 3], SimpleNamespace()),
    )
    monkeypatch.setattr(
        trl,
        'parse_inkling_tokens_to_oai_message',
        lambda *_a, **_kw: {'role': 'assistant', 'content': 'ok'},
    )

    # Default capped: request max_tokens=15000 -> capped to default_max_tokens=4096
    proxy_capped = trl.TinkerSamplingProxy(_CapClient(), SimpleNamespace(stop=lambda: []), object(), default_max_tokens=4096)
    proxy_capped._handle_chat_completion('e1', {'messages': [{'role': 'user', 'content': 'hi'}], 'max_tokens': 15000})
    proxy_capped._handle_chat_completion('e2', {'messages': [{'role': 'user', 'content': 'hi'}], 'max_completion_tokens': 15000})
    proxy_capped._handle_chat_completion('e3', {'messages': [{'role': 'user', 'content': 'hi'}], 'max_tokens': 1024})
    assert seen_max_tokens == [4096, 4096, 1024]

    # Opt-out (--no-cap-max-tokens / cap_max_tokens=False): honors 15000 (still clamped to avail)
    seen_max_tokens.clear()
    proxy_uncapped = trl.TinkerSamplingProxy(
        _CapClient(), SimpleNamespace(stop=lambda: []), object(), default_max_tokens=4096, cap_max_tokens=False,
    )
    proxy_uncapped._handle_chat_completion('e4', {'messages': [{'role': 'user', 'content': 'hi'}], 'max_tokens': 15000})
    assert seen_max_tokens == [15000]
    assert trl.parse_args(['--work', str(tmp_path)]).no_cap_max_tokens is False
    assert trl.parse_args(['--work', str(tmp_path), '--no-cap-max-tokens']).no_cap_max_tokens is True

    # run_task_group sets request_retries=0 when sample_timeout_s > 0 AND pre-runs memetic_workspace prepare once!
    from natlang_neuralese.rl import task_rollouts

    raw_spec = tmp_path / 'staged-spec.json'
    raw_spec.write_text(json.dumps({
        'schema': 'natlang.memetic-episode/1',
        'program': {'id': 'prog-staged'},
        'out': None, 'endpoint': None, 'runtime': None, 'sampling_config': None,
        'budget': {'evaluations': 2},
        'eval': {'samples': 2, 'case_seconds': 600, 'max_model_requests': 10, 'max_turns': 10, 'seed_base': 1},
    }), encoding='utf-8')
    mem_row = {
        'id': 'memetic:staged-prep',
        'family': 'memetic_improve',
        'semantics': {'world': {'kind': 'memetic', 'task': str(raw_spec), 'case_seconds': 7200}},
    }

    def _fake_prepare(ns):
        out = Path(ns.out)
        q = [
            {'key': 's7-task-000-00', 'sample': 0, 'index': 0},
            {'key': 's7-task-000-01', 'sample': 1, 'index': 0},
        ]
        (out / 'queue.jsonl').write_text(''.join(json.dumps(x) + '\n' for x in q), encoding='utf-8')
        return {}

    def _fake_score(gdir, out_path, **_kw):
        Path(out_path).write_text(
            '\n'.join(json.dumps({'sample': i, 'outcome': 'task_success', 'reward': 1.0}) for i in (0, 1)) + '\n',
            encoding='utf-8',
        )

    subproc_cmds: list[list[str]] = []
    seen_retries: list[int] = []

    def _fake_subproc_run(cmd, **_kw):
        subproc_cmds.append(list(cmd))
        if any('run_bonsai_queue.py' in str(c) for c in cmd):
            q_entry = json.loads(Path(cmd[2]).read_text(encoding='utf-8').splitlines()[0])
            seen_retries.append(int(q_entry['request_retries']))
        return SimpleNamespace(returncode=0)

    class _TimedProxy:
        port = 12349
        worker_endpoint = None
        native_state_endpoint = 'http://127.0.0.1:8088'
        sample_timeout_s = 120.0

        def configure_episode(self, *_a, **_kw):
            pass

        def get_sampling_client(self):
            return None, 'fake-model'

        def episode_url(self, ep_key):
            return f'http://127.0.0.1:{self.port}/ep/{ep_key}/v1/chat/completions'

        def pop_episode_captures(self, _ep_key):
            return ([{
                'turn_index': 0, 'messages': [{'role': 'user', 'content': 'hi'}],
                'assistant_message': {'role': 'assistant', 'content': 'ok'},
                'prompt_ids': [1], 'completion_ids': [2], 'sampling_logprobs': [-0.1],
                'prompt_tokens': 1, 'completion_tokens': 1, 'truncated': False,
            }], [])

    monkeypatch.setattr(task_rollouts, 'prepare', _fake_prepare)
    monkeypatch.setattr(task_rollouts, 'score', _fake_score)
    monkeypatch.setattr(trl.subprocess, 'run', _fake_subproc_run)

    trl.run_task_group(
        mem_row,
        group_id='s0001-t00',
        group_size=2,
        work_dir=tmp_path,
        proxy=_TimedProxy(),  # type: ignore[arg-type]
        step=1,
        rubric_kind='counterfactual_lift',
        case_seconds=360,
    )
    # First subprocess MUST be memetic_workspace prepare (once), followed by 2 parallel supervisor episodes!
    assert len(subproc_cmds) == 3
    assert 'natlang_neuralese.rl.memetic_workspace' in subproc_cmds[0] and 'prepare' in subproc_cmds[0]
    assert all('run_bonsai_queue.py' in str(c[1]) for c in subproc_cmds[1:])
    assert seen_retries == [0, 0]


def test_tinker_proxy_intercepts_prompt_logprobs_zero_and_records_decision_metadata(monkeypatch) -> None:
    """Verify TinkerSamplingProxy never samples/truncates prompt_logprobs=0 probes, handles /v1/natlang/score,
    and attaches exact options, ordering, and sampled/scored choice onto recorded decision turns."""
    import urllib.request
    from natlang_neuralese.data.decision_graph import DECISION_SYSTEM_PROMPT, decision_prompt

    sample_calls: list[dict] = []
    compute_calls: list[list[int]] = []

    class _FakeSeq:
        def __init__(self, tokens, logprobs):
            self.tokens = tokens
            self.logprobs = logprobs

    class _FakeResp:
        def __init__(self, tokens, logprobs):
            self.sequences = [_FakeSeq(tokens, logprobs)]

    class _FakeFuture:
        def __init__(self, val):
            self._val = val

        def result(self, timeout=None):
            return self._val

    class _FakeClient:
        def sample(self, mi, num_samples=1, sampling_params=None):
            sample_calls.append({'max_tokens': sampling_params.max_tokens})
            return _FakeFuture(_FakeResp([101, 102], [-0.1, -0.2]))

        def compute_logprobs(self, mi, prompt_logprobs_last_n=1):
            ids = [int(t) for ch in mi.chunks for t in ch.tokens]
            compute_calls.append(ids)
            # Make first option higher logprob than second
            score = -0.2 if len(compute_calls) % 2 == 1 else -1.5
            return _FakeFuture([score / max(1, prompt_logprobs_last_n)] * prompt_logprobs_last_n)

    class _FakeTok:
        def encode(self, text, add_special_tokens=False):
            return [ord(c) % 97 + 1 for c in str(text)] or [1]

        def decode(self, ids, skip_special_tokens=False):
            return '"yes"'

    monkeypatch.setattr(
        trl,
        'render_oai_request_to_inkling',
        lambda messages, tools, renderer: (SimpleNamespace(chunks=[SimpleNamespace(tokens=[1, 2, 3])]), [1, 2, 3], None),
    )
    monkeypatch.setattr(
        trl,
        'parse_inkling_tokens_to_oai_message',
        lambda comp_tokens, parser, tokenizer: {'role': 'assistant', 'content': '"yes"'},
    )

    # 1. Opt-out mode (score_decisions=False): decline scoring probes cleanly, record generated decision metadata
    proxy = trl.TinkerSamplingProxy(
        _FakeClient(), renderer=None, tokenizer=_FakeTok(), model_label='test-inkling', score_decisions=False,
    )
    port = proxy.start()
    try:
        proxy.configure_episode('ep_dec')
        dec_msgs = [
            {'role': 'system', 'content': DECISION_SYSTEM_PROMPT},
            {'role': 'user', 'content': 'Judge whether item qualifies.'},
            {'role': 'user', 'content': decision_prompt(['"yes"', '"no"'])},
        ]
        # Exact ts-host promptLogprobRequest: prompt_logprobs=0 (falsy!), add_generation_prompt=False, max_tokens=1.
        # Declining MUST return HTTP 400 (without 'decision-score-failed') so ts-host promptLogprobDecider maps it
        # cleanly to 'decision-unsupported' and falls back to generatedDecision!
        import urllib.error
        probe_body = {
            'messages': dec_msgs + [{'role': 'assistant', 'content': '"yes"', 'reasoning': '', 'reasoning_content': ''}],
            'add_generation_prompt': False,
            'continue_final_message': False,
            'prompt_logprobs': 0,
            'max_tokens': 1,
        }
        req = urllib.request.Request(
            f'http://127.0.0.1:{port}/ep/ep_dec/v1/chat/completions',
            data=json.dumps(probe_body).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        with pytest.raises(urllib.error.HTTPError) as exc_info:
            urllib.request.urlopen(req, timeout=5.0)
        assert exc_info.value.code == 400
        err_body = exc_info.value.read().decode('utf-8')
        assert 'decision-score-failed' not in err_body
        assert len(sample_calls) == 0  # MUST NOT call Tinker sampler!

        # Batch /v1/natlang/score route MUST also decline cleanly without calling sampler
        score_req = urllib.request.Request(
            f'http://127.0.0.1:{port}/ep/ep_dec/v1/natlang/score',
            data=json.dumps({'items': [{'messages': dec_msgs, 'continuations': ['"yes"', '"no"']}]}).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        with urllib.request.urlopen(score_req, timeout=5.0) as resp:
            score_resp = json.loads(resp.read().decode('utf-8'))
        assert score_resp['results'][0]['error'].startswith('decision-unsupported')
        assert len(sample_calls) == 0

        # Fallback generation turn MUST sample cleanly and attach exact decision metadata
        gen_req = urllib.request.Request(
            f'http://127.0.0.1:{port}/ep/ep_dec/v1/chat/completions',
            data=json.dumps({'messages': dec_msgs, 'max_tokens': 64}).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        with urllib.request.urlopen(gen_req, timeout=5.0) as resp:
            gen_resp = json.loads(resp.read().decode('utf-8'))
        assert gen_resp['choices'][0]['message']['content'] == '"yes"'
        assert len(sample_calls) == 1

        caps, _ = proxy.pop_episode_captures('ep_dec')
        assert len(caps) == 1  # Zero bogus probe turns recorded!
        assert caps[0]['truncated'] is False
        assert caps[0]['decision'] == {
            'kind': 'replies',
            'options': ['"yes"', '"no"'],
            'option_order': [0, 1],
            'chosen_option': '"yes"',
            'chosen_index': 0,
            'scored': False,
        }
    finally:
        proxy.stop()

    # 2. Default mode (score_decisions=True): /v1/natlang/score scores via compute_logprobs & records scored decision turn
    fake_tinker = SimpleNamespace(ModelInput=SimpleNamespace(from_ints=lambda ids: SimpleNamespace(chunks=[SimpleNamespace(tokens=list(ids))])))
    monkeypatch.setitem(sys.modules, 'tinker', fake_tinker)
    proxy_score = trl.TinkerSamplingProxy(
        _FakeClient(), renderer=None, tokenizer=_FakeTok(), model_label='test-inkling',
    )
    assert proxy_score.score_decisions is True
    assert trl.parse_args(['--work', '/tmp/tinker-test-parse']).no_score_decisions is False
    assert trl.parse_args(['--work', '/tmp/tinker-test-parse', '--no-score-decisions']).no_score_decisions is True
    port2 = proxy_score.start()
    try:
        proxy_score.configure_episode('ep_scored')
        dec_msgs = [
            {'role': 'system', 'content': DECISION_SYSTEM_PROMPT},
            {'role': 'user', 'content': decision_prompt(['"yes"', '"no"'])},
        ]
        score_req = urllib.request.Request(
            f'http://127.0.0.1:{port2}/ep/ep_scored/v1/natlang/score',
            data=json.dumps({'items': [{'messages': dec_msgs, 'continuations': ['"yes"', '"no"']}]}).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        with urllib.request.urlopen(score_req, timeout=5.0) as resp:
            sresp = json.loads(resp.read().decode('utf-8'))
        r0 = sresp['results'][0]
        assert len(r0['log_probs']) == 2 and r0['log_probs'][0] > r0['log_probs'][1]
        cap0 = r0['native_decision_capture']
        assert cap0['schema'] == 'natlang.native-decision-capture/1'
        assert isinstance(cap0['prompt'], list) and cap0['prompt'][0]['kind'] == 'tokens'
        assert isinstance(cap0['continuations'], list) and len(cap0['continuations']) == 2
        assert cap0['native_state_imports'] == []
        caps2, _ = proxy_score.pop_episode_captures('ep_scored')
        assert len(caps2) == 1
        assert caps2[0]['is_decision_score'] is True
        assert caps2[0]['truncated'] is False
        assert caps2[0]['decision']['scored'] is True
        assert caps2[0]['decision']['options'] == ['"yes"', '"no"']
        assert caps2[0]['decision']['chosen_option'] == '"yes"'
        assert caps2[0]['decision']['chosen_index'] == 0
        assert caps2[0]['native_decision_capture'] == cap0
    finally:
        proxy_score.stop()








@pytest.mark.parametrize('open_reply', [False, True])
@pytest.mark.parametrize('reasoning', [None, '', 'This fixed reasoning belongs to context.'])
def test_tinker_score_route_uses_native_answer_prefix_and_option_order(open_reply, reasoning):
    from tml_renderers import chat as tr_chat, tinker as tr_tinker
    from tml_renderers.renderers import Inkling2

    renderer = Inkling2()
    tokenizer = renderer.tokenizer
    messages = [{'role': 'user', 'content': 'Choose the suitable animal.'}]
    options = ['"zebra"', '"cat"', '"other two"']
    scores = [-0.7, -0.2, -1.2]
    calls = []

    class Sampler:
        def sample(self, *args, **kwargs):
            raise AssertionError('finite scoring must not generate an answer')

        def compute_logprobs(self, model_input, prompt_logprobs_last_n):
            ids = [int(token) for chunk in model_input.chunks for token in chunk.tokens]
            index = len(calls)
            calls.append((ids, prompt_logprobs_last_n))
            return _FakeFuture([scores[index] / prompt_logprobs_last_n] * prompt_logprobs_last_n)

    proxy = trl.TinkerSamplingProxy(Sampler(), renderer, tokenizer, score_decisions=True)
    port = proxy.start()
    try:
        item = {'messages': messages, 'continuations': options, 'open_reply': open_reply}
        if reasoning is not None:
            item['reasoning'] = reasoning
        request = urllib.request.Request(
            f'http://127.0.0.1:{port}/ep/frame/v1/natlang/score',
            data=json.dumps({'items': [item]}).encode(),
            headers={'Content-Type': 'application/json'}, method='POST')
        with urllib.request.urlopen(request, timeout=5) as response:
            result = json.load(response)['results'][0]
        assert result.get('error') is None, result
        assert result['log_probs'] == pytest.approx(scores)
        assert bool(result.get('open_reply')) is open_reply
        assert bool(result.get('reasoning')) is (reasoning is not None)
        assert len(calls) == len(options)
        assert result['prompt_tokens'] == sum(len(ids) for ids, _ in calls)
        assert result['model_requests'] == len(options)
        assert result['context_tokens'] < result['prompt_tokens']
        for index, option in enumerate(options):
            # Independently compare the HTTP scorer input with a full native SFT
            # rendering of that assistant response, excluding its closing marker.
            assistant = {'role': 'assistant', 'content': option}
            if reasoning is not None:
                assistant['reasoning_content'] = reasoning
            full = tr_chat.MessageList.from_openai_chat_dicts(messages + [assistant])
            example = renderer.render_for_sft(full)[-1]
            native, _ = tr_tinker.training_example_to_tinker_model_input_and_weights(example)
            native_ids = [int(token) for chunk in native.chunks for token in chunk.tokens]
            option_ids = trl._encode_tinker_text(tokenizer, option)
            answer_marker = int(tokenizer.encode_special('content_text'))
            start = max(i for i, token in enumerate(native_ids) if token == answer_marker) + 1
            expected = native_ids[:start + len(option_ids)]
            assert calls[index][0] == expected
            assert expected[-len(option_ids):] == option_ids
            assert calls[index][1] == len(option_ids)
            assert result['tokens'][index] == len(option_ids)
        capture = proxy.pop_captures('frame')[0]
        assert capture['decision']['options'] == options
        assert capture['decision']['chosen_index'] == 1
        assert capture['completion_ids'] == []
        assert capture['prompt_ids'][-1] == int(tokenizer.encode_special('content_text'))
    finally:
        proxy.stop()


def test_tinker_score_route_rejects_prompt_over_capacity_before_dispatch():
    from tml_renderers.renderers import Inkling2
    renderer = Inkling2()

    class Sampler:
        def compute_logprobs(self, *args, **kwargs):
            raise AssertionError('oversized scoring prompt must not reach the model')

    proxy = trl.TinkerSamplingProxy(Sampler(), renderer, renderer.tokenizer,
                                   score_decisions=True, max_prompt_tokens=1)
    result = proxy._handle_natlang_score('limit', {'items': [{
        'messages': [{'role': 'user', 'content': 'Choose yes or no.'}],
        'continuations': ['yes', 'no'],
    }]})['results'][0]
    assert 'exceeds max_prompt_tokens' in result['error']


@pytest.mark.parametrize('failure', [RuntimeError('benchmark-case-request-budget-exhausted'),
                                     TimeoutError('request timed out after dispatch')])
def test_tinker_score_partial_failure_keeps_work_and_is_not_capability_decline(failure):
    from tml_renderers.renderers import Inkling2
    renderer = Inkling2()
    completed = []

    class Sampler:
        def compute_logprobs(self, model_input, prompt_logprobs_last_n):
            if completed:
                raise failure
            ids = [int(token) for chunk in model_input.chunks for token in chunk.tokens]
            completed.append(ids)
            return _FakeFuture([-0.25] * prompt_logprobs_last_n)

    proxy = trl.TinkerSamplingProxy(Sampler(), renderer, renderer.tokenizer, score_decisions=True)
    port = proxy.start()
    try:
        request = urllib.request.Request(
            f'http://127.0.0.1:{port}/ep/partial/v1/natlang/score',
            data=json.dumps({'items': [{'messages': [{'role': 'user', 'content': 'Pick yes or no.'}],
                                       'continuations': ['"yes"', '"no"'], 'open_reply': True}]}).encode(),
            headers={'Content-Type': 'application/json'}, method='POST')
        with urllib.request.urlopen(request, timeout=5) as response:
            result = json.load(response)['results'][0]
        assert result['error'].startswith('decision-score-failed:')
        assert not result['error'].startswith('decision-unsupported')
        assert result['model_requests'] == 1
        assert result['attempted_requests'] == 2
        assert result['prompt_tokens'] == len(completed[0])
        assert result['usage_complete'] is False
        assert 'log_probs' not in result
        assert proxy.pop_captures('partial') == []
    finally:
        proxy.stop()


def test_tinker_score_invalid_later_option_is_declined_before_any_model_work():
    from tml_renderers.renderers import Inkling2
    renderer = Inkling2()

    class Sampler:
        def compute_logprobs(self, *args, **kwargs):
            raise AssertionError('all options must be validated before dispatch')

    proxy = trl.TinkerSamplingProxy(Sampler(), renderer, renderer.tokenizer, score_decisions=True)
    result = proxy._handle_natlang_score('invalid', {'items': [{
        'messages': [{'role': 'user', 'content': 'Choose.'}], 'continuations': ['yes', ''],
    }]})['results'][0]
    assert result['error'].startswith('decision-unsupported')
    assert result['prompt_tokens'] == 0
    assert result['model_requests'] == 0



@pytest.mark.parametrize("native_reason,token_count,requested", [("length", 1, 8), ("stop", 2, 2)])
def test_tinker_generation_preserves_native_stop_reason_after_budget_clamp(monkeypatch, native_reason, token_count, requested):
    class Client:
        def sample(self, _prompt, *, num_samples, sampling_params):
            return _FakeFuture(SimpleNamespace(sequences=[SimpleNamespace(
                tokens=[5] * token_count, logprobs=[-0.1] * token_count,
                stop_reason=native_reason)]))

    monkeypatch.setattr(trl, 'render_oai_request_to_inkling',
                        lambda *_: (SimpleNamespace(), [1, 2, 3], SimpleNamespace()))
    monkeypatch.setattr(trl, 'parse_inkling_tokens_to_oai_message',
                        lambda *_: {'role': 'assistant', 'content': 'sampled text'})
    proxy = trl.TinkerSamplingProxy(Client(), SimpleNamespace(stop=lambda: []), object(),
                                   default_max_tokens=8)
    response = proxy._handle_chat_completion('clamped', {
        'messages': [{'role': 'user', 'content': 'Reply.'}], 'max_tokens': requested})
    assert response['choices'][0]['finish_reason'] == native_reason
    capture = proxy.pop_captures('clamped')[0]
    assert capture['truncated'] == (native_reason == 'length')
    assert capture['completion_tokens'] == token_count


def test_tinker_prompt_logprobs_zero_probe_scores_single_decision_options_and_sanitizes_malformed_tool_args(monkeypatch):
    from tml_renderers.renderers import Inkling2
    from tinker_natlang import _normalize_message_for_renderer

    renderer = Inkling2()
    seen_inputs = []

    class Sampler:
        def compute_logprobs(self, model_input, prompt_logprobs_last_n):
            ids = [int(token) for chunk in model_input.chunks for token in chunk.tokens]
            seen_inputs.append((ids, prompt_logprobs_last_n))
            # Score option 0 ("yes") higher than option 1 ("no")
            lp = -0.2 if len(seen_inputs) == 1 else -1.5
            return _FakeFuture([lp] * prompt_logprobs_last_n)

    # Default score_prompt_logprobs=False declines prompt_logprobs=0 with HTTP 400 (collector.ts compatibility)
    proxy_default = trl.TinkerSamplingProxy(Sampler(), renderer, renderer.tokenizer, model_label='test-inkling')
    assert proxy_default.score_prompt_logprobs is False
    base_msgs = [
        {'role': 'system', 'content': 'Decide cleanly.'},
        {'role': 'user', 'content': 'Is 2+2=4?'},
    ]
    with pytest.raises(trl._ProxyHttpError) as exc_info:
        proxy_default._handle_chat_completion('ep_declined', {
            'messages': base_msgs + [{'role': 'assistant', 'content': '"yes"'}],
            'add_generation_prompt': False,
            'continue_final_message': False,
            'prompt_logprobs': 0,
            'max_tokens': 1,
        })
    assert exc_info.value.status == 400
    assert 'decision-score-failed' not in json.dumps(exc_info.value.payload)
    assert len(seen_inputs) == 0

    # Explicit opt-in score_prompt_logprobs=True scores single-item probes via compute_logprobs
    proxy = trl.TinkerSamplingProxy(
        Sampler(), renderer, renderer.tokenizer, model_label='test-inkling', score_prompt_logprobs=True,
    )
    proxy.configure_episode('ep_single')
    r0 = proxy._handle_chat_completion('ep_single', {
        'messages': base_msgs + [{'role': 'assistant', 'content': '"yes"'}],
        'add_generation_prompt': False,
        'continue_final_message': False,
        'prompt_logprobs': 0,
        'max_tokens': 1,
    })
    r1 = proxy._handle_chat_completion('ep_single', {
        'messages': base_msgs + [{'role': 'assistant', 'content': '"no"'}],
        'add_generation_prompt': False,
        'continue_final_message': False,
        'prompt_logprobs': 0,
        'max_tokens': 1,
    })
    assert len(seen_inputs) == 2
    assert r0['prompt_logprobs'][0] is None and r1['prompt_logprobs'][0] is None
    assert r0['usage']['completion_tokens'] == 0 and r1['usage']['completion_tokens'] == 0
    # Shared leading prefix token IDs match identically, and option tail carries exact Tinker logprobs
    assert r0['prompt_logprobs'][1:5] == r1['prompt_logprobs'][1:5]
    tail0 = sum(next(iter(row.values()))['logprob'] for row in r0['prompt_logprobs'][1:])
    tail1 = sum(next(iter(row.values()))['logprob'] for row in r1['prompt_logprobs'][1:])
    assert tail0 > tail1
    assert proxy.pop_captures('ep_single') == []

    # Malformed historical tool_call arguments MUST normalize to valid JSON so renderer never throws HTTP 500
    bad_msg = {
        'role': 'assistant',
        'content': '',
        'tool_calls': [{'id': 'tc_1', 'type': 'function', 'function': {'name': 'eval', 'arguments': '{"code": "x" "y"}'}}],
    }
    norm = _normalize_message_for_renderer(bad_msg)
    parsed = json.loads(norm['tool_calls'][0]['function']['arguments'])
    assert parsed == {'_malformed_arguments': '{"code": "x" "y"}'}
    # Must render cleanly through Inkling2 without raising JSONDecodeError
    _mi, ids, _parser = trl.render_oai_request_to_inkling(
        [{'role': 'user', 'content': 'Try again.'}, bad_msg, {'role': 'tool', 'tool_call_id': 'tc_1', 'content': 'Invalid JSON'}],
        [{'type': 'function', 'function': {'name': 'eval', 'parameters': {'type': 'object'}}}],
        renderer,
    )
    assert len(ids) > 0


def test_tinker_score_route_emits_exact_native_decision_capture_and_declines_collector_prompt_logprobs():
    """/v1/natlang/score emits natlang.native-decision-capture/1 matching collector.ts/neuralese-server.ts,
    while default /v1/chat/completions declines prompt_logprobs=0 with HTTP 400 so collector.ts never crashes."""
    import urllib.error
    from tml_renderers.renderers import Inkling2

    renderer = Inkling2()

    class Sampler:
        def compute_logprobs(self, model_input, prompt_logprobs_last_n):
            return _FakeFuture([-0.3] * prompt_logprobs_last_n)

    proxy = trl.TinkerSamplingProxy(Sampler(), renderer, renderer.tokenizer, model_label='tinker://inkling-v1')
    port = proxy.start()
    try:
        # 1. /v1/natlang/score with native_recording=True returns exact native_decision_capture payload
        req = urllib.request.Request(
            f'http://127.0.0.1:{port}/ep/cap1/v1/natlang/score',
            data=json.dumps({
                'items': [{
                    'messages': [{'role': 'user', 'content': 'Choose.'}],
                    'continuations': ['"yes"', '"no"'],
                    'open_reply': True,
                    'reasoning': 'checked inputs',
                    'native_recording': True,
                }],
            }).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        with urllib.request.urlopen(req, timeout=5.0) as resp:
            r0 = json.loads(resp.read().decode('utf-8'))['results'][0]
        cap = r0['native_decision_capture']
        assert cap['schema'] == 'natlang.native-decision-capture/1'
        assert cap['open_reply'] is True
        assert cap['reasoning'] == 'checked inputs'
        assert cap['policy'] == {'model': 'tinker://inkling-v1', 'provider': 'tinker'}
        assert cap['adapter_binding'] is None
        assert cap['native_state_imports'] == []
        assert len(cap['prompt']) == 1 and cap['prompt'][0]['kind'] == 'tokens' and len(cap['prompt'][0]['ids']) > 0
        assert len(cap['continuations']) == 2 and all(len(c) > 0 for c in cap['continuations'])

        # 2. Explicit native_recording=False omits native_decision_capture
        req_no = urllib.request.Request(
            f'http://127.0.0.1:{port}/ep/cap2/v1/natlang/score',
            data=json.dumps({
                'items': [{
                    'messages': [{'role': 'user', 'content': 'Choose.'}],
                    'continuations': ['"yes"', '"no"'],
                    'native_recording': False,
                }],
            }).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        with urllib.request.urlopen(req_no, timeout=5.0) as resp:
            r_no = json.loads(resp.read().decode('utf-8'))['results'][0]
        assert 'native_decision_capture' not in r_no

        # 3. Default /v1/chat/completions declines prompt_logprobs=0 with HTTP 400 (no 'decision-score-failed')
        probe = urllib.request.Request(
            f'http://127.0.0.1:{port}/ep/cap3/v1/chat/completions',
            data=json.dumps({
                'messages': [{'role': 'user', 'content': 'Choose.'}, {'role': 'assistant', 'content': '"yes"'}],
                'add_generation_prompt': False,
                'continue_final_message': False,
                'prompt_logprobs': 0,
                'max_tokens': 1,
            }).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        with pytest.raises(urllib.error.HTTPError) as exc_info:
            urllib.request.urlopen(probe, timeout=5.0)
        assert exc_info.value.code == 400
        err_text = exc_info.value.read().decode('utf-8')
        assert 'decision-score-failed' not in err_text
    finally:
        proxy.stop()


def test_resolve_auto_resume_advances_from_latest_json_and_respects_opt_out(tmp_path: Path) -> None:
    """Auto-resume advances to latest.json when state_step > start_step so preemption restarts never rewind."""
    (tmp_path / 'latest.json').write_text(json.dumps({
        'state_path': 'tinker://run/weights/rl-state-000460',
        'state_step': 460,
        'step': 460,
        'loop_step': 464,
    }), encoding='utf-8')

    # Default (auto_resume=True): advances 430 -> 460 while preserving target end step 510 (remaining=50)
    state, start, rem, info = trl.resolve_auto_resume(
        tmp_path, 'tinker://old/weights/rl-state-000430', 430, 80, auto_resume=True,
    )
    assert state == 'tinker://run/weights/rl-state-000460'
    assert start == 460
    assert rem == 50
    assert info is not None and info['from_latest_json'] is True and info['target_end_step'] == 510

    # Opt-out (--no-auto-resume): preserves explicit CLI start_step and resume_state
    state_no, start_no, rem_no, info_no = trl.resolve_auto_resume(
        tmp_path, 'tinker://old/weights/rl-state-000430', 430, 80, auto_resume=False,
    )
    assert state_no == 'tinker://old/weights/rl-state-000430'
    assert start_no == 430 and rem_no == 80 and info_no is None

    # Never rewinds when explicit start_step is already >= latest.json state_step
    state_eq, start_eq, rem_eq, info_eq = trl.resolve_auto_resume(
        tmp_path, 'tinker://new/weights/rl-state-000470', 470, 40, auto_resume=True,
    )
    assert state_eq == 'tinker://new/weights/rl-state-000470'
    assert start_eq == 470 and rem_eq == 40 and info_eq is None

    assert trl.parse_args(['--work', str(tmp_path)]).auto_resume is True
    assert trl.parse_args(['--work', str(tmp_path), '--no-auto-resume']).auto_resume is False


def test_load_persisted_remote_checkpoints_restores_prior_session_lists(tmp_path: Path) -> None:
    """Persisted remote checkpoint lists in latest.json allow restarts to prune prior-session weights."""
    (tmp_path / 'latest.json').write_text(json.dumps({
        'sampler_path': 'tinker://run1/sampler_weights/rl-step-000461',
        'remote_samplers': ['tinker://run1/sampler_weights/rl-step-000461'],
        'remote_states': ['tinker://run1/weights/rl-state-000460'],
        'remote_milestone_samplers': ['tinker://run1/sampler_weights/rl-step-000460'],
    }), encoding='utf-8')
    samplers, states, milestones = trl.load_persisted_remote_checkpoints(tmp_path)
    assert samplers == ['tinker://run1/sampler_weights/rl-step-000461']
    assert states == ['tinker://run1/weights/rl-state-000460']
    assert milestones == ['tinker://run1/sampler_weights/rl-step-000460']




def test_segmented_cli_resumes_with_client_and_renders_native_channels(tmp_path, monkeypatch):
    import tinker_segmented_distill as distill
    import score_decision_teacher as teacher
    pytest.importorskip('tml_renderers')
    sdk = pytest.importorskip('tinker')
    traces = tmp_path / 'traces.jsonl'
    traces.write_text(json.dumps({'reward': 1, 'messages': [
        {'role': 'user', 'content': 'hello'}, {'role': 'assistant', 'content': 'ok'},
    ]}))
    client = SimpleNamespace(save_weights_for_sampler=lambda name: _FakeFuture(SimpleNamespace(path=name)))
    service = SimpleNamespace(
        create_training_client_from_state_with_optimizer=lambda path: _FakeFuture(client),
        create_sampling_client=lambda model_path: _FakeFuture(None),
    )
    monkeypatch.setattr(sdk, 'ServiceClient', lambda **kwargs: service)
    monkeypatch.setattr(teacher, 'load_tinker_api_key', lambda: 'offline')
    load = teacher.load_tinker_renderer_and_tokenizer

    def checked_load(tc, model):
        assert tc is client and model == teacher.TINKER_FREE_MODEL
        return load(tc, model)

    def check_render(segments, *, renderer, tokenizer, **kwargs):
        prompt, action, _ = distill.render_segment_prompt_and_action(segments[0], renderer=renderer, tokenizer=tokenizer)
        special = tokenizer.encode_special
        assert prompt[-2:] == [special('message_model'), special('content_thinking')]
        assert action[:2] == [special('message_model'), special('content_text')]
        assert tokenizer.decode(action[2:-2]) == 'ok'
        return []

    monkeypatch.setattr(teacher, 'load_tinker_renderer_and_tokenizer', checked_load)
    monkeypatch.setattr(distill, 'run_segmented_distill_loop', check_render)
    assert distill.main(['--traces', str(traces), '--resume-state', 'offline']) == 0


def test_authored_case_verifier_keeps_only_student_captures(tmp_path, monkeypatch):
    from natlang_neuralese.rl import task_rollouts

    def prepare(ns):
        case = json.loads(ns.cases.read_text())
        entry = dict(sample=0, task_id=case['id'], key='one', jobs=str(ns.out / 'jobs'))
        (ns.out / 'queue.jsonl').write_text(json.dumps(entry) + '\n')

    def score(directory, out, **_):
        case = json.loads((directory / 'cases.jsonl').read_text())
        out.write_text(json.dumps(dict(task_id=case['id'], split=case.get('split'), outcome='task_success')) + '\n')

    cleared = []
    proxy = SimpleNamespace(
        port=1234, configure_episode=lambda *a, **k: None, get_sampling_client=lambda: (None, 'model'),
        episode_url=lambda key: key, clear_captures=cleared.append,
        pop_episode_captures=lambda key: ([{'completion_ids': [1]}], []),
    )
    monkeypatch.setattr(task_rollouts, 'prepare', prepare)
    monkeypatch.setattr(task_rollouts, 'score', score)
    monkeypatch.setattr(trl.subprocess, 'run', lambda *a, **k: SimpleNamespace(returncode=0))
    task = dict(id='author', confirmation_cases=[{'id': 'hidden', 'source_groups': ['held']}],
                student_train_cases=[{'id': 'train', 'split': 'student_train'}])
    run = trl._default_eval_authored_confirmation_split
    result = run(task, 'return 1', tmp_path, proxy, 0, collect_student=True)
    assert len(cleared) == 1 and 'confirm' in cleared[0]
    assert result['case_outcomes']['hidden']['passed']
    assert list(result['student_outcomes']) == ['train']
    assert [t['executor_case_id'] for t in result['student_turns']] == ['train']
    task['student_train_cases'][0]['source_groups'] = ['held']
    with pytest.raises(ValueError, match='separate IDs'):
        run(task, 'return 1', tmp_path, proxy, 1, collect_student=True)


def test_parse_inkling_tokens_fallback_handles_recipient_prefix_and_args():
    raw = (
        '<|message_model|><|content_thinking|>Already verified.<|end_message|>'
        '<|message_model|>return_result<|content_invoke_tool_json|>'
        '{"name":"return_result","args":{"status":"success","value":{"summary":"Done"}}}'
        '<|end_message|><|content_model_end_sampling|>'
    )

    class BrokenParser:
        def parse_tokens(self, _tokens):
            raise ValueError('unexpected recipient prefix before content_invoke_tool_json')

    class FakeTokenizer:
        def decode(self, _tokens):
            return raw

    msg = trl.parse_inkling_tokens_to_oai_message([1, 2, 3], BrokenParser(), FakeTokenizer())
    assert msg['role'] == 'assistant'
    assert msg['reasoning_content'] == 'Already verified.'
    assert msg['content'] is None
    assert len(msg['tool_calls']) == 1
    tc = msg['tool_calls'][0]
    assert tc['function']['name'] == 'return_result'
    assert json.loads(tc['function']['arguments']) == {'status': 'success', 'value': {'summary': 'Done'}}


def test_extract_bare_tool_calls_from_text_handles_missing_invoke_marker_without_false_positives():
    # Exact live failure mode from Batch 16b: Inkling dropped <|content_invoke_tool_json|>
    text = 'return_result{"name":"return_result","args":{"status":"success","value":{"summary":"Fixed nginx"}}}'
    calls, rem = trl._extract_bare_tool_calls_from_text(text)
    assert rem == ''
    assert len(calls) == 1
    assert calls[0]['function']['name'] == 'return_result'
    assert json.loads(calls[0]['function']['arguments']) == {
        'status': 'success',
        'value': {'summary': 'Fixed nginx'},
    }

    # Normal prose JSON without args/arguments/parameters must NOT be misparsed as a tool call
    prose = 'Config object is {"name": "demo", "port": 8080} in /etc/app.json.'
    calls_p, rem_p = trl._extract_bare_tool_calls_from_text(prose)
    assert calls_p == []
    assert rem_p == prose

    # ensure_sanity_split guarantees >=1 non-holdout sanity task when train >= 5
    import ingest_evolve_tasks as iet

    tasks = [{'id': f't{i}', 'split': 'train'} for i in range(6)] + [{'id': 'h0', 'split': 'holdout'}]
    iet.ensure_sanity_split(tasks, 0.1)
    assert sum(1 for t in tasks if t['split'] == 'sanity') == 1
    assert tasks[-1]['split'] == 'holdout'


def test_extract_bare_and_fallback_tool_calls_never_repair_truncated_missing_brace():
    # Cut-off / truncated JSON missing its final closing `}` MUST NOT be silently repaired into a rewarded tool call!
    missing_one = (
        'return_result{"name":"return_result","args":{"status":"success","value":'
        '{"editedFiles":["/app/task_file/oob_analysis.py"],"summary":"All checks passed."}}'
    )
    calls, rem = trl._extract_bare_tool_calls_from_text(missing_one)
    assert calls == []
    assert rem == missing_one

    # Same missing closing brace inside <|content_invoke_tool_json|> channel block MUST NOT fabricate tool_calls.
    channel_missing = (
        '<|message_model|><|content_thinking|>Done.<|end_message|>'
        '<|message_model|>return_result<|content_invoke_tool_json|>'
        '{"name":"return_result","args":{"status":"success","value":{"summary":"ok"}}'
        '<|end_message|><|content_model_end_sampling|>'
    )
    fb = trl._parse_inkling_raw_text_fallback(channel_missing)
    assert fb is not None
    assert not fb.get('tool_calls')

    # Mid-string truncated JSON (unclosed quote) must NOT be falsely repaired.
    mid_string_trunc = 'return_result{"name":"return_result","args":{"status":"succ'
    calls_t, rem_t = trl._extract_bare_tool_calls_from_text(mid_string_trunc)
    assert calls_t == []
    assert rem_t == mid_string_trunc

    # Explicit truncated=True in parse_inkling_tokens_to_oai_message MUST NEVER emit tool_calls even if JSON happened to balance.
    class FakeTokenizer:
        def decode(self, _tokens):
            return 'return_result{"name":"return_result","args":{"status":"success","value":"ok"}}'

    msg_trunc = trl.parse_inkling_tokens_to_oai_message(
        [1, 2, 3], object(), FakeTokenizer(), truncated=True, allow_missing_brace_repair=True
    )
    assert not msg_trunc.get('tool_calls')

    # Truncated thinking-only completions must NEVER duplicate raw `<|content_thinking|>` tokens into `content`.
    class FakeTruncatedThinkingTokenizer:
        def decode(self, _tokens):
            return '<|message_model|><|content_thinking|>Let me analyze the house class.' + (' Repeat.' * 200)

    msg_think = trl.parse_inkling_tokens_to_oai_message(
        [1, 2, 3], object(), FakeTruncatedThinkingTokenizer(), truncated=True
    )
    assert msg_think.get('content') == ''
    assert 'Let me analyze the house class.' in str(msg_think.get('reasoning_content') or '')
    assert '<|content_thinking|>' not in str(msg_think.get('content') or '')
    assert '<|content_thinking|>' not in str(msg_think.get('reasoning_content') or '')

    # Non-truncated EOS stop with 1 missing closing `}` on nested return_result IS rescued when enabled.
    class FakeMissingOneTokenizer:
        def decode(self, _tokens):
            return missing_one

    msg_eos = trl.parse_inkling_tokens_to_oai_message(
        [1, 2, 3], object(), FakeMissingOneTokenizer(), truncated=False, allow_missing_brace_repair=True
    )
    assert len(msg_eos.get('tool_calls') or ()) == 1
    assert msg_eos['tool_calls'][0]['function']['name'] == 'return_result'
    parsed_args = json.loads(msg_eos['tool_calls'][0]['function']['arguments'])
    assert parsed_args['status'] == 'success'
    assert parsed_args['value']['summary'] == 'All checks passed.'


def test_export_case_kb_samples_handles_real_per_call_hkb_entries_and_fails_closed(tmp_path):
    # Real per_call_hkb.py variational_rollout entries carry extra `entry_ids` and deterministic entries lack old_log_q.
    trace_lines = [
        {
            'kind': 'jit_compile_bound',
            'variational_rollout': {
                'entries': [
                    {
                        'scope': 'fn:orders',
                        'record_id': 'rec_var_1',
                        'sample_variational': True,
                        'z_sample': [0.1, 0.2],
                        'old_log_q': -1.25,
                        'query_key': [0.5, 0.5],
                        'query_text': 'parse order',
                        'entry_ids': ['rec_var_1', 'rec_det_2'],
                    },
                    {
                        # Deterministic capture_rollout_meta entry (no old_log_q or old_ret_log_p): must skip cleanly, not crash!
                        'scope': 'fn:orders',
                        'record_id': 'rec_det_2',
                        'sample_variational': False,
                        'z_sample': [0.3, 0.4],
                        'old_log_q': None,
                        'query_key': [0.5, 0.5],
                        'query_text': 'parse order',
                        'entry_ids': ['rec_var_1', 'rec_det_2'],
                    },
                ],
            },
        },
        {
            # camelCase variationalRollout from ts-host traces must also export cleanly!
            'kind': 'jit_compile_bound',
            'variationalRollout': {
                'entries': [
                    {
                        'scope': 'fn:orders',
                        'record_id': 'rec_camel_3',
                        'sample_variational': True,
                        'z_sample': [0.7, 0.8],
                        'old_log_q': -0.9,
                        'entry_ids': ['rec_camel_3'],
                    },
                ],
            },
        },
    ]
    (tmp_path / 'real.trace.jsonl').write_text(
        '\n'.join(json.dumps(x) for x in trace_lines) + '\n',
        encoding='utf-8',
    )
    out_path = tmp_path / 'kb_samples.jsonl'
    row = {'outcome': 'task_success', 'split': 'student_train'}
    exported = trl.export_case_kb_samples(row, out_path, 'orders', 'case_1', tmp_path)
    assert exported == 2
    rows_out = [json.loads(ln) for ln in out_path.read_text(encoding='utf-8').splitlines() if ln.strip()]
    assert [r['record_id'] for r in rows_out] == ['rec_var_1', 'rec_camel_3']
    # Confirm/hidden split MUST still fail closed even before reading trace entries.
    with pytest.raises(ValueError, match='hidden/eval'):
        trl.export_case_kb_samples({'outcome': 'task_success', 'split': 'confirm'}, out_path, 'orders', 'case_1', tmp_path)


def test_proxy_set_sampling_client_closes_previous_and_truncation_keeps_finish_reason_length():
    from types import SimpleNamespace
    from tml_renderers import chat as tr_chat, tinker as tr_tinker
    from tml_renderers.renderers import Inkling2

    closed: list[str] = []

    class _TrackedSampler:
        def __init__(self, name: str, tokens: list[int], stop_reason: str = 'length'):
            self.name = name
            self._tokens = tokens
            self._stop_reason = stop_reason

        def sample(self, _mi, num_samples=1, sampling_params=None):
            _ = (num_samples, sampling_params)
            seq = SimpleNamespace(tokens=self._tokens, logprobs=[-0.1] * len(self._tokens), stop_reason=self._stop_reason)
            return SimpleNamespace(result=lambda timeout=None: SimpleNamespace(sequences=[seq]))

        def close(self):
            closed.append(self.name)

    renderer = Inkling2()
    msgs = [{'role': 'user', 'content': 'Hi'}]
    full_ml = tr_chat.MessageList.from_openai_chat_dicts(msgs + [{'role': 'assistant', 'content': 'ok'}])
    ex = renderer.render_for_sft(full_ml)[0]
    mi_full, _ = tr_tinker.training_example_to_tinker_model_input_and_weights(ex)
    full_toks = [int(t) for c in mi_full.chunks for t in c.tokens]
    _, p_ids, _ = trl.render_oai_request_to_inkling(msgs, None, renderer)
    comp_toks = full_toks[len(p_ids):]

    s1 = _TrackedSampler('s1', comp_toks, stop_reason='length')
    s2 = _TrackedSampler('s2', comp_toks, stop_reason='length')
    proxy = trl.TinkerSamplingProxy(s1, renderer, renderer.tokenizer, model_label='tinker://m1')
    proxy.set_sampling_client(s2, model_label='tinker://m2')
    assert closed == ['s1']

    proxy.configure_episode('ep_trunc')
    resp = proxy._handle_chat_completion('ep_trunc', {'messages': msgs})
    assert resp['choices'][0]['finish_reason'] == 'length'
    assert not resp['choices'][0]['message'].get('tool_calls')
    turns = proxy.pop_captures('ep_trunc')
    assert len(turns) == 1 and turns[0]['truncated'] is True


def test_load_extra_rubric_tasks_drops_non_train_splits(tmp_path):
    p = tmp_path / 'cases.jsonl'
    p.write_text(
        '\n'.join([
            json.dumps({'id': 't_train', 'split': 'train', 'prompt': 'ok'}),
            json.dumps({'id': 't_none', 'prompt': 'ok'}),
            json.dumps({'id': 't_conf', 'split': 'confirmation', 'prompt': 'nope'}),
            json.dumps({'id': 't_held', 'split': 'held', 'prompt': 'nope'}),
            json.dumps({'id': 't_dev', 'split': 'dev', 'prompt': 'nope'}),
        ]) + '\n',
        encoding='utf-8',
    )
    loaded = trl.load_extra_rubric_tasks([str(p)], excluded=frozenset(), rubric_kind='repo_swe', seed=7)
    ids = {r['id'] for r in loaded}
    assert ids == {'t_train', 't_none'}


def test_explicit_child_only_keeps_evolve_phases_on_inkling():
    """Multi-phase evolve episodes must NOT divert architect/retry/transfer turns to worker_endpoint."""
    from tml_renderers import chat as tr_chat, tinker as tr_tinker
    from tml_renderers.renderers import Inkling2

    renderer = Inkling2()
    root_msgs = [{'role': 'system', 'content': 'executor'}, {'role': 'user', 'content': 'task A'}]
    full_ml = tr_chat.MessageList.from_openai_chat_dicts(
        root_msgs + [{'role': 'assistant', 'content': 'inkling reply'}],
    )
    ex = renderer.render_for_sft(full_ml)[0]
    mi_full, _ = tr_tinker.training_example_to_tinker_model_input_and_weights(ex)
    full_toks = [int(t) for c in mi_full.chunks for t in c.tokens]
    _, prompt_ids, _ = trl.render_oai_request_to_inkling(root_msgs, None, renderer)
    comp_toks = full_toks[len(prompt_ids):]
    comp_lps = [-0.2] * len(comp_toks)

    class _FakeSampler:
        def sample(self, model_input, num_samples, sampling_params):
            seq = SimpleNamespace(tokens=comp_toks, logprobs=comp_lps)
            return _FakeFuture(SimpleNamespace(sequences=[seq]))

    worker_calls = []

    def _fake_worker_http(_url, payload, _timeout_s):
        worker_calls.append(payload)
        return {
            'id': 'w-1',
            'choices': [{'index': 0, 'message': {'role': 'assistant', 'content': 'worker-reply'}, 'finish_reason': 'stop'}],
            'usage': {'prompt_tokens': 5, 'completion_tokens': 3},
        }

    proxy = trl.TinkerSamplingProxy(
        _FakeSampler(),
        renderer,
        renderer.tokenizer,
        model_label='tinker://inkling',
        worker_endpoint='http://127.0.0.1:8081',
        worker_model_id='lfm3-1.7b',
        worker_http_fn=_fake_worker_http,
    )
    proxy.start()
    try:
        proxy.configure_episode('ep_evolve', delegate_children=True, explicit_child_only=True)
        url = proxy.episode_url('ep_evolve')

        def _post(body):
            req = urllib.request.Request(
                url,
                data=json.dumps(body).encode('utf-8'),
                headers={'Content-Type': 'application/json'},
            )
            with urllib.request.urlopen(req, timeout=5) as resp:
                return json.loads(resp.read().decode('utf-8'))

        # Phase 1: initial executor (Task A) -> Inkling
        _post({'messages': root_msgs})
        # Phase 2: architect (distinct messages[:2], no invocation_role='child') -> MUST stay on Inkling!
        _post({'messages': [{'role': 'system', 'content': 'architect'}, {'role': 'user', 'content': 'diagnose A'}]})
        # Phase 3: transfer task (Task B, distinct messages[:2]) -> MUST stay on Inkling!
        _post({'messages': [{'role': 'system', 'content': 'executor'}, {'role': 'user', 'content': 'task B'}]})
        # Explicit nested child call -> delegates to worker!
        r_child = _post({
            'messages': [{'role': 'user', 'content': 'nested subcall'}],
            'invocation_role': 'child',
        })
        assert r_child['choices'][0]['message']['content'] == 'worker-reply'

        inkling_turns, worker_turns = proxy.pop_episode_captures('ep_evolve')
        assert len(inkling_turns) == 3
        assert len(worker_turns) == 1
        assert len(worker_calls) == 1
    finally:
        proxy.stop()


def test_select_joint_selfplay_mode_includes_natlang_grpo_and_repo_swe():
    # Without worker endpoint: always self-play
    assert trl.select_joint_selfplay_mode('g1', joint_selfplay_ratio=0.0, has_worker_endpoint=False, rubric_kind='natlang_grpo') is True
    assert trl.select_joint_selfplay_mode('g1', joint_selfplay_ratio=0.0, has_worker_endpoint=False, rubric_kind='repo_swe') is True
    # Legacy ratio=0.0 preserves delegation_steering-only delegation
    assert trl.select_joint_selfplay_mode('g1', joint_selfplay_ratio=0.0, has_worker_endpoint=True, rubric_kind='delegation_steering') is False
    assert trl.select_joint_selfplay_mode('g1', joint_selfplay_ratio=0.0, has_worker_endpoint=True, rubric_kind='repo_swe') is True
    # With ratio=0.5: deterministic mix across both modes for natlang_grpo & repo_swe
    for rk in ('delegation_steering', 'program_authoring', 'natlang_grpo', 'repo_swe'):
        vals = {trl.select_joint_selfplay_mode(f'g-{i}', joint_selfplay_ratio=0.5, has_worker_endpoint=True, rubric_kind=rk) for i in range(40)}
        assert vals == {True, False}


def test_tinker_sampling_proxy_auto_refreshes_after_consecutive_timeouts():
    from tml_renderers import chat as tr_chat, tinker as tr_tinker
    from tml_renderers.renderers import Inkling2

    renderer = Inkling2()
    msgs = [{'role': 'user', 'content': 'hi'}]
    full_ml = tr_chat.MessageList.from_openai_chat_dicts(msgs + [{'role': 'assistant', 'content': 'ok'}])
    ex = renderer.render_for_sft(full_ml)[0]
    mi_full, _ = tr_tinker.training_example_to_tinker_model_input_and_weights(ex)
    full_toks = [int(t) for c in mi_full.chunks for t in c.tokens]
    _, prompt_ids, _ = trl.render_oai_request_to_inkling(msgs, None, renderer)
    comp_toks = full_toks[len(prompt_ids):]
    comp_lps = [-0.2] * len(comp_toks)

    class _TimeoutFuture:
        def result(self, timeout=None):
            raise TimeoutError(f'simulated hang (timeout={timeout})')

    class _OkFuture:
        def result(self, timeout=None):
            return SimpleNamespace(sequences=[SimpleNamespace(tokens=comp_toks, logprobs=comp_lps, stop_reason='stop')])

    class _Client:
        def __init__(self, name: str, *, fail_mode: str = 'ok'):
            self.name = name
            self.fail_mode = fail_mode
            self.calls = 0

        def sample(self, mi, num_samples=1, sampling_params=None):
            self.calls += 1
            if self.fail_mode == 'timeout':
                return _TimeoutFuture()
            if self.fail_mode == 'once_timeout' and self.calls == 1:
                return _TimeoutFuture()
            return _OkFuture()

        def compute_logprobs(self, mi, prompt_logprobs_last_n=None):
            self.calls += 1
            if self.fail_mode == 'timeout':
                return _TimeoutFuture()
            return SimpleNamespace(result=lambda timeout=None: [-0.3] * int(prompt_logprobs_last_n or 1))

    # 1. Single timeout followed by a success resets consecutive counter -> NO refresh.
    c0 = _Client('c0', fail_mode='once_timeout')
    c_fresh = _Client('c_fresh', fail_mode='ok')
    refresh_calls = 0

    def _refresh():
        nonlocal refresh_calls
        refresh_calls += 1
        return c_fresh

    proxy = trl.TinkerSamplingProxy(
        c0,
        renderer,
        renderer.tokenizer,
        model_label='tinker://test',
        sample_timeout_s=1.0,
        refresh_client_fn=_refresh,
        refresh_after_consecutive_timeouts=2,
    )
    with pytest.raises(TimeoutError):
        proxy._handle_chat_completion('ep1', {'messages': [{'role': 'user', 'content': 'hi'}]})
    assert refresh_calls == 0
    ok_resp = proxy._handle_chat_completion('ep1', {'messages': [{'role': 'user', 'content': 'hi'}]})
    assert ok_resp['choices'][0]['finish_reason'] == 'stop'
    assert refresh_calls == 0

    # 2. Two consecutive timeouts on wedged client -> triggers refresh once; next call succeeds on fresh client.
    c_wedged = _Client('c_wedged', fail_mode='timeout')
    proxy.set_sampling_client(c_wedged)
    with pytest.raises(TimeoutError):
        proxy._handle_chat_completion('ep2', {'messages': [{'role': 'user', 'content': 'hi'}]})
    assert refresh_calls == 0
    with pytest.raises(TimeoutError):
        proxy._handle_chat_completion('ep2', {'messages': [{'role': 'user', 'content': 'hi'}]})
    assert refresh_calls == 1
    assert proxy.client_refreshes == 1
    assert proxy.get_sampling_client()[0] is c_fresh
    recovered = proxy._handle_chat_completion('ep2', {'messages': [{'role': 'user', 'content': 'hi'}]})
    assert recovered['choices'][0]['finish_reason'] == 'stop'
    assert c_fresh.calls == 1

    # 3. Concurrent timeout burst on the same generation coalesces to a single refresh.
    import threading as _threading
    import time as _time

    c_burst = _Client('c_burst', fail_mode='timeout')
    c_after_burst = _Client('c_after_burst', fail_mode='ok')
    burst_refreshes = 0
    gate = _threading.Barrier(4)

    def _burst_refresh():
        nonlocal burst_refreshes
        _time.sleep(0.05)
        burst_refreshes += 1
        return c_after_burst

    proxy2 = trl.TinkerSamplingProxy(
        c_burst,
        renderer,
        renderer.tokenizer,
        model_label='tinker://burst',
        sample_timeout_s=1.0,
        refresh_client_fn=_burst_refresh,
        refresh_after_consecutive_timeouts=2,
    )
    errs: list[Exception] = []

    def _worker():
        gate.wait()
        try:
            proxy2._handle_chat_completion('ep-burst', {'messages': [{'role': 'user', 'content': 'hi'}]})
        except TimeoutError as exc:
            errs.append(exc)

    threads = [_threading.Thread(target=_worker) for _ in range(4)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=5.0)
    assert len(errs) == 4
    assert burst_refreshes == 1
    assert proxy2.get_sampling_client()[0] is c_after_burst

    # 4. Refresh failure does not crash and allows recovery on subsequent timeouts; compute_logprobs honors timeout too.
    c_flaky = _Client('c_flaky', fail_mode='timeout')
    c_recovered = _Client('c_recovered', fail_mode='ok')
    attempts = 0

    def _flaky_refresh():
        nonlocal attempts
        attempts += 1
        if attempts == 1:
            raise RuntimeError('transient tinker outage')
        return c_recovered

    proxy3 = trl.TinkerSamplingProxy(
        c_flaky,
        renderer,
        renderer.tokenizer,
        model_label='tinker://score',
        sample_timeout_s=1.0,
        refresh_client_fn=_flaky_refresh,
        refresh_after_consecutive_timeouts=1,
    )
    score_body = {
        'items': [{
            'messages': [{'role': 'user', 'content': 'pick one'}],
            'continuations': ['yes', 'no'],
        }],
    }
    res1 = proxy3._handle_natlang_score('ep-score', score_body)
    assert 'TimeoutError' in res1['results'][0]['error']
    assert attempts == 1
    assert proxy3.get_sampling_client()[0] is c_flaky
    res2 = proxy3._handle_natlang_score('ep-score', score_body)
    assert 'TimeoutError' in res2['results'][0]['error']
    assert attempts == 2
    assert proxy3.get_sampling_client()[0] is c_recovered
    res3 = proxy3._handle_natlang_score('ep-score', score_body)
    assert 'error' not in res3['results'][0]
    assert len(res3['results'][0]['log_probs']) == 2


def test_wait_for_tinker_sampler_ready_backs_off_until_probe_succeeds():
    created_clients: list[object] = []
    sleeps: list[float] = []
    now = [0.0]

    def _monotonic() -> float:
        return now[0]

    def _sleep(sec: float) -> None:
        sleeps.append(sec)
        now[0] += sec

    def _create() -> object:
        c = object()
        created_clients.append(c)
        return c

    calls = [0]

    def _probe(client: object, timeout_s: float) -> None:
        calls[0] += 1
        assert timeout_s == 5.0
        if calls[0] < 3:
            raise TimeoutError('upstream tinker outage')

    ready = trl._wait_for_tinker_sampler_ready(
        _create,
        max_wait_s=100.0,
        probe_timeout_s=5.0,
        initial_backoff_s=10.0,
        max_backoff_s=30.0,
        sleep_fn=_sleep,
        monotonic_fn=_monotonic,
        probe_fn=_probe,
    )
    assert ready is created_clients[-1]
    assert len(created_clients) == 3
    assert sleeps == [10.0, 20.0]

    # When deadline expires before recovery, returns None cleanly without looping forever.
    sleeps2: list[float] = []
    now2 = [0.0]

    def _sleep2(sec: float) -> None:
        sleeps2.append(sec)
        now2[0] += sec

    never = trl._wait_for_tinker_sampler_ready(
        lambda: object(),
        max_wait_s=25.0,
        probe_timeout_s=5.0,
        initial_backoff_s=10.0,
        max_backoff_s=30.0,
        sleep_fn=_sleep2,
        monotonic_fn=lambda: now2[0],
        probe_fn=lambda _c, _t: (_ for _ in ()).throw(TimeoutError('still down')),
    )
    assert never is None
    assert sleeps2 == [10.0, 15.0]


def test_await_tinker_future_enforces_timeout_without_cancel():
    from tinker_natlang import await_tinker_future

    cancelled = [False]
    seen_timeouts: list[float] = []

    class HangingFuture:
        def result(self, timeout=None):
            seen_timeouts.append(timeout)
            raise TimeoutError('stalled http2')

        def cancel(self):
            cancelled[0] = True

    class Wrapper:
        def future(self):
            return HangingFuture()

    with pytest.raises(TimeoutError, match='forward_backward_step21.*12.5s'):
        await_tinker_future(Wrapper(), timeout_s=12.5, op_name='forward_backward_step21')
    assert seen_timeouts == [12.5]
    assert cancelled[0] is False


def test_execute_tinker_fb_and_optim_recovers_from_stalled_http2_client():
    sleeps: list[float] = []
    fb_calls: list[tuple[str, int]] = []
    opt_calls: list[str] = []

    class FakeFuture:
        def __init__(self, val=None, exc=None):
            self._val = val
            self._exc = exc

        def result(self, timeout=None):
            assert timeout == 30.0
            if self._exc is not None:
                raise self._exc
            return self._val

    class FakeTC:
        def __init__(self, name: str, fail_chunk: int | None = None):
            self.name = name
            self.fail_chunk = fail_chunk

        def forward_backward(self, chunk, loss_fn='gspo'):
            fb_calls.append((self.name, len(chunk)))
            if self.fail_chunk is not None and len(fb_calls) == self.fail_chunk:
                return FakeFuture(exc=TimeoutError('http2 wedge'))
            return FakeFuture(val=SimpleNamespace(metrics={'loss:sum': 2.0 * len(chunk)}))

        def optim_step(self, _adam):
            opt_calls.append(self.name)
            return FakeFuture(val=None)

    chunks = [
        [SimpleNamespace(model_input=SimpleNamespace(length=10))],
        [SimpleNamespace(model_input=SimpleNamespace(length=20))],
    ]
    stalled_tc = FakeTC('stalled', fail_chunk=1)
    fresh_sc = object()
    fresh_tc = FakeTC('fresh')

    out_tc, out_sc, metrics = trl._execute_tinker_fb_and_optim(
        stalled_tc,
        chunks,
        loss_fn='gspo',
        adam_params=object(),
        step=21,
        timeout_s=30.0,
        recover_tc_fn=lambda: (fresh_sc, fresh_tc),
        max_attempts=3,
        backoff_s=5.0,
        sleep_fn=sleeps.append,
    )
    assert out_tc is fresh_tc
    assert out_sc is fresh_sc
    assert sleeps == [5.0]
    # Pipelined submission enqueues all chunks + optim_step on stalled_tc before awaiting chunk 1's timeout,
    # then replays the full step cleanly on fresh_tc.
    assert fb_calls == [('stalled', 1), ('stalled', 1), ('fresh', 1), ('fresh', 1)]
    assert opt_calls == ['stalled', 'fresh']
    assert metrics['fb_chunks'] == 2
    assert metrics['loss:sum'] == pytest.approx(4.0)

    # Without recover_tc_fn (e.g. stale state checkpoint), fail fast on timeout instead of hanging or rolling back.
    fb_calls.clear()
    with pytest.raises(TimeoutError, match='forward_backward_step21'):
        trl._execute_tinker_fb_and_optim(
            FakeTC('stalled_no_rec', fail_chunk=1),
            chunks,
            loss_fn='gspo',
            adam_params=object(),
            step=21,
            timeout_s=30.0,
            recover_tc_fn=None,
            sleep_fn=sleeps.append,
        )


def test_retry_tinker_op_retries_transient_timeout():
    attempts = [0]
    sleeps: list[float] = []

    class FakeFut:
        def __init__(self, fail: bool):
            self._fail = fail

        def result(self, timeout=None):
            assert timeout == 20.0
            if self._fail:
                raise TimeoutError('transient')
            return SimpleNamespace(path='tinker://ok/rl-state-000021')

    def _op():
        attempts[0] += 1
        return FakeFut(fail=attempts[0] < 2)

    res = trl._retry_tinker_op(_op, timeout_s=20.0, op_name='save_state', max_attempts=3, backoff_s=2.0, sleep_fn=sleeps.append)
    assert res.path == 'tinker://ok/rl-state-000021'
    assert attempts[0] == 2
    assert sleeps == [2.0]


def test_create_training_client_with_clean_retry_closes_previous_session():
    created_scs: list[Any] = []
    closed_ids: list[int] = []
    sleeps: list[float] = []

    class FakeSC:
        def __init__(self, idx: int):
            self.idx = idx

        def close(self):
            closed_ids.append(self.idx)

    class FakeFut:
        def __init__(self, idx: int):
            self.idx = idx

        def result(self, timeout=None):
            assert timeout == 45.0
            if self.idx < 2:
                raise TimeoutError('rate limit wait')
            return f'tc-{self.idx}'

    def _make_sc():
        sc = FakeSC(len(created_scs))
        created_scs.append(sc)
        return sc

    sc, tc = trl._create_training_client_with_clean_retry(
        _make_sc,
        lambda c: FakeFut(c.idx),
        timeout_s=45.0,
        op_name='create_training_client_from_state',
        max_attempts=4,
        backoff_s=5.0,
        sleep_fn=sleeps.append,
    )
    assert sc is created_scs[2]
    assert tc == 'tc-2'
    # First two timed-out ServiceClients MUST be closed before opening the next session.
    assert closed_ids == [0, 1]
    assert sleeps == [5.0, 10.0]


def test_parse_args_default_temperature_avoids_multiturn_gibberish():
    args = trl.parse_args(['--work', '/tmp/tinker-rl-temp-check'])
    assert args.temperature == pytest.approx(0.6)


def test_sampling_proxy_generates_unique_seeds_for_stochastic_calls(monkeypatch):
    """Stochastic calls with seed=None must receive distinct 31-bit random seeds; explicit seed and T=0 stay intact."""
    import types

    seen_params: list[dict[str, Any]] = []

    class _FakeFuture:
        def __init__(self, val):
            self._val = val

        def result(self):
            return self._val

    class _RecordingClient:
        def sample(self, _mi, *, num_samples=1, sampling_params=None, **_kw):
            seen_params.append(dict(sampling_params))
            seq = types.SimpleNamespace(tokens=[10], logprobs=[-0.2], stop_reason='stop')
            return _FakeFuture(types.SimpleNamespace(sequences=[seq]))

    fake_tinker = types.SimpleNamespace(types=types.SimpleNamespace(SamplingParams=lambda **kw: kw))
    monkeypatch.setitem(sys.modules, 'tinker', fake_tinker)
    monkeypatch.setattr(trl, 'render_oai_request_to_inkling', lambda *_a, **_kw: ('mi', [1, 2], None))
    monkeypatch.setattr(
        trl, 'parse_inkling_tokens_to_oai_message',
        lambda *_a, **_kw: {'role': 'assistant', 'content': 'ok'},
    )

    proxy = trl.TinkerSamplingProxy(
        _RecordingClient(),
        renderer=object(),
        tokenizer=object(),
        default_temperature=0.6,
    )
    msg = [{'role': 'user', 'content': 'solve'}]

    # 1. Consecutive calls with seed=None and temperature > 0 (explicit and default) get unique 31-bit random seeds.
    for idx in range(6):
        req = {'messages': msg} if idx == 0 else {'messages': msg, 'temperature': 0.8}
        proxy._handle_chat_completion(f'ep-rand-{idx}', req)

    stoch_seeds = [p['seed'] for p in seen_params[:6]]
    assert all(isinstance(s, int) and 0 <= s < (1 << 31) for s in stoch_seeds)
    assert len(set(stoch_seeds)) >= 5, f'Expected unique stochastic seeds, got {stoch_seeds}'

    # 2. Explicit seed is preserved verbatim (even when temperature > 0).
    proxy._handle_chat_completion('ep-explicit', {'messages': msg, 'temperature': 0.8, 'seed': 123456})
    assert seen_params[-1]['seed'] == 123456

    # 3. Greedy temperature=0.0 with seed=None preserves seed=None.
    proxy._handle_chat_completion('ep-greedy', {'messages': msg, 'temperature': 0.0})
    assert seen_params[-1]['seed'] is None

    # 4. Greedy temperature=0.0 with explicit seed=7 preserves seed=7.
    proxy._handle_chat_completion('ep-greedy-seeded', {'messages': msg, 'temperature': 0.0, 'seed': 7})
    assert seen_params[-1]['seed'] == 7

    # 5. Configured sibling RL episodes sharing the same client-derived seed (e.g. ts-host root: 0)
    #    must receive distinct salted seeds when temperature > 0, while greedy stays exact.
    salted_seeds: list[int] = []
    for idx in range(4):
        ep = f'step233-task0-sample{idx}'
        proxy.configure_episode(ep)
        proxy._handle_chat_completion(ep, {'messages': msg, 'temperature': 0.85, 'seed': 987654321})
        salted_seeds.append(seen_params[-1]['seed'])
    assert len(set(salted_seeds)) == 4, f'Sibling RL episodes collided on derived seed: {salted_seeds}'
    assert all(isinstance(s, int) and 0 <= s < (1 << 31) for s in salted_seeds)
    proxy._handle_chat_completion('step233-task0-sample0', {'messages': msg, 'temperature': 0.0, 'seed': 987654321})
    assert seen_params[-1]['seed'] == 987654321







