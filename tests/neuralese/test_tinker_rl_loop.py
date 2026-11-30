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
