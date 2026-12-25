"""Comprehensive unit tests for v15 Delegation/Effort Conditioning & Tinker-to-Local Native LFM3 Distillation."""
from __future__ import annotations

import json
import math
import pickle
import sys
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
import torch
import torch.nn as nn

REPO = Path(__file__).resolve().parents[2]
SCRIPTS_DIR = REPO / 'scripts' / 'neuralese_data'
for _p in (str(REPO / 'training' / 'neuralese'), str(SCRIPTS_DIR), str(REPO / 'scripts')):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import distill_tinker_evolve_to_native as dten  # noqa: E402
import tinker_natlang as tn  # noqa: E402
import tinker_rl_loop as trl  # noqa: E402
from natlang_neuralese.distill.tinker_topk import (  # noqa: E402
    AlignedTopKTargets,
    pack_aligned_topk,
)
from natlang_neuralese.rl.tinker_rubrics import (  # noqa: E402
    COLLECTION_STEERING_OPEN,
    apply_tinker_reward_shaping,
    extract_control_metadata_from_messages,
    extract_idiomatic_signals,
    format_control_metadata_tag,
    inject_conditioning_into_messages,
    is_multifile_or_long_context_task,
    parse_control_metadata_tag,
    parse_rubric_mix,
    score_delegation_steering_rubric,
    score_episode_by_rubric,
    select_conditioning_regime,
    strip_collection_steering_from_messages,
    strip_collection_steering_from_rollout,
)


# --------------------------------------------------------------------------- Helpers


class _WordTokenizer:
    """Minimal deterministic whitespace tokenizer with <think>, </think>, and <|im_end|> for CPU tests."""

    def __init__(self, extra_tokens: list[str] | None = None) -> None:
        base = [
            '<pad>', '<unk>', '<|im_start|>', '<|im_end|>', '<think>', '</think>',
            '<|nl_reserved_0|>', 'system:', 'user:', 'assistant:',
            '[effort=high,', 'delegation=heavy]', '[effort=low,', 'delegation=solo]',
            'fix', 'bug', 'in', 'app.py', 'done', 'ok', 'return', '42', 'edit_file',
            'askBatch', 'spawnInspector', 'read_file', 'reasoning', 'step', 'verify',
        ]
        if extra_tokens:
            base.extend(extra_tokens)
        self._vocab: dict[str, int] = {}
        for tok in base:
            if tok not in self._vocab:
                self._vocab[tok] = len(self._vocab)
        self._inv: dict[int, str] = {i: t for t, i in self._vocab.items()}
        self.vocab_size = len(self._vocab)
        self.unk_token_id = self._vocab['<unk>']
        self.eos_token_id = self._vocab['<|im_end|>']

    def get_vocab(self) -> dict[str, int]:
        return dict(self._vocab)

    def convert_tokens_to_ids(self, tok: str) -> int:
        return self._vocab.get(tok, self.unk_token_id)

    def encode(self, text: str, add_special_tokens: bool = False) -> list[int]:
        ids: list[int] = []
        for piece in str(text).split():
            if piece not in self._vocab:
                # Deterministic fallback hash into valid vocab range (never OOB!).
                ids.append(self._vocab['<unk>'])
            else:
                ids.append(self._vocab[piece])
        return ids or [self._vocab['<unk>']]

    def decode(self, ids: list[int], skip_special_tokens: bool = False) -> str:
        return ' '.join(self._inv.get(int(i), '<unk>') for i in ids)

    def __len__(self) -> int:
        return len(self._vocab)


class _TinyCausalLM(nn.Module):
    """Tiny 1-layer causal transformer/MLP LM for fast CPU distillation gradient tests."""

    def __init__(self, vocab_size: int, d_model: int = 24) -> None:
        super().__init__()
        self.embed = nn.Embedding(vocab_size, d_model)
        self.proj = nn.Sequential(
            nn.Linear(d_model, d_model),
            nn.GELU(),
            nn.Linear(d_model, vocab_size),
        )

    def forward(self, input_ids: torch.Tensor) -> SimpleNamespace:
        h = self.embed(input_ids)
        logits = self.proj(h)
        return SimpleNamespace(logits=logits)


# --------------------------------------------------------------------------- 1. Delegation Steering Rubric & Conditioning


def test_delegation_steering_heavy_solo_effort_and_idiomatic_fanout_scoring():
    # 1. Executed askBatch / spawnInspector extracted strictly from assistant tool calls (NOT system prompt).
    turns_prompt_only = [{
        'invocation_role': 'root',
        'messages': [{'role': 'system', 'content': 'You may call askBatch() or spawnInspector().'}],
        'target': {'role': 'assistant', 'tool_calls': [{'function': {'name': 'bash', 'arguments': '{"cmd":"ls"}'}}]},
    }]
    sig_none = extract_idiomatic_signals(turns_prompt_only)
    assert sig_none.ask_batch_calls == 0
    assert sig_none.spawn_inspector_calls == 0

    turns_fanout = [{
        'invocation_role': 'root',
        'messages': [{'role': 'user', 'content': 'Inspect 4 modules.'}],
        'target': {
            'role': 'assistant',
            'tool_calls': [
                {'function': {'name': 'eval', 'arguments': json.dumps({'code': 'const r = await askBatch(qs); return await spawnInspector(r);'})}},
                {'function': {'name': 'askBatch', 'arguments': json.dumps({'prompts': ['a', 'b']})}},
            ],
        },
    }]
    sig_fan = extract_idiomatic_signals(turns_fanout)
    assert sig_fan.ask_batch_calls == 2
    assert sig_fan.spawn_inspector_calls == 1
    assert sig_fan.uses_parallel is True

    # 2. delegation=heavy on multi-file/long-context work: real askBatch/spawnInspector fan-out strictly beats solo!
    s_heavy_fanout = score_delegation_steering_rubric(
        task_passed=True,
        inkling_tokens=1500,
        inkling_token_budget=12000,
        effort_level='high',
        delegation_mode='heavy',
        ask_batch_calls=1,
        spawn_inspector_calls=1,
        is_multifile_or_long_context=True,
    )
    s_heavy_solo = score_delegation_steering_rubric(
        task_passed=True,
        inkling_tokens=1500,
        inkling_token_budget=12000,
        effort_level='high',
        delegation_mode='heavy',
        ask_batch_calls=0,
        spawn_inspector_calls=0,
        is_multifile_or_long_context=True,
    )
    s_heavy_spam = score_delegation_steering_rubric(
        task_passed=True,
        inkling_tokens=1500,
        inkling_token_budget=12000,
        effort_level='high',
        delegation_mode='heavy',
        ask_batch_calls=3,
        repeated_actions=3,  # looping spam -> fanout_bonus MUST be 0.0!
        is_multifile_or_long_context=True,
    )
    s_heavy_fail = score_delegation_steering_rubric(
        task_passed=False,
        inkling_tokens=500,
        inkling_token_budget=12000,
        effort_level='high',
        delegation_mode='heavy',
        ask_batch_calls=2,
        spawn_inspector_calls=2,
        is_multifile_or_long_context=True,
    )
    assert s_heavy_fanout.components['fanout_bonus'] == pytest.approx(0.08)
    assert s_heavy_solo.components['fanout_bonus'] == 0.0
    assert s_heavy_spam.components['fanout_bonus'] == 0.0
    assert s_heavy_fanout.reward > s_heavy_solo.reward >= 1.0 > s_heavy_fail.reward == 0.0

    # 3. delegation=solo: concise direct execution strictly beats wasted delegation overhead!
    s_solo_clean = score_delegation_steering_rubric(
        task_passed=True,
        inkling_tokens=600,
        inkling_token_budget=12000,
        model_calls=2,
        call_budget=20,
        effort_level='low',
        delegation_mode='solo',
        worker_calls_total=0,
        worker_calls_succeeded=0,
        ask_batch_calls=0,
        spawn_inspector_calls=0,
        child_invocations=0,
    )
    s_solo_wasted = score_delegation_steering_rubric(
        task_passed=True,
        inkling_tokens=600,
        inkling_token_budget=12000,
        worker_tokens=500,
        worker_calls_total=2,
        worker_calls_succeeded=2,
        model_calls=4,
        call_budget=20,
        effort_level='low',
        delegation_mode='solo',
        ask_batch_calls=1,
    )
    assert s_solo_clean.components['solo_adherence'] == pytest.approx(0.06)
    assert s_solo_wasted.components['solo_adherence'] == 0.0
    assert s_solo_wasted.components['worker_delegation'] == 0.0
    assert s_solo_clean.reward > s_solo_wasted.reward >= 1.0

    # 4. effort=low applies stronger conciseness bonus than effort=high (which relaxes token pressure).
    s_eff_low = score_delegation_steering_rubric(
        task_passed=True, inkling_tokens=1000, inkling_token_budget=10000, effort_level='low', delegation_mode='balanced',
    )
    s_eff_high = score_delegation_steering_rubric(
        task_passed=True, inkling_tokens=1000, inkling_token_budget=10000, effort_level='high', delegation_mode='balanced',
    )
    assert s_eff_low.components['inkling_efficiency'] > s_eff_high.components['inkling_efficiency']

    # 5. All-pass group with differing heavy/solo adherence preserves discrete adherence spread (>= 0.05)
    #    while stripping continuous token-jitter micro-bonuses!
    ep_obey = {
        'passed': True, 'timed_out': False, 'rubric_kind': 'delegation_steering',
        'delegation_mode': 'heavy', 'rubric_score': s_heavy_fanout, 'reward': s_heavy_fanout.reward,
        'inkling_completion_tokens': 1500, 'worker_completion_tokens': 0, 'turns': [],
    }
    ep_ignore = {
        'passed': True, 'timed_out': False, 'rubric_kind': 'delegation_steering',
        'delegation_mode': 'heavy', 'rubric_score': s_heavy_solo, 'reward': s_heavy_solo.reward,
        'inkling_completion_tokens': 1400, 'worker_completion_tokens': 0, 'turns': [],
    }
    apply_tinker_reward_shaping([ep_obey, ep_ignore], concise_pass_bonus=0.0, idiomatic_bonus=0.0)
    assert ep_obey['rubric_score'].components['inkling_efficiency'] == 0.0
    assert ep_ignore['rubric_score'].components['inkling_efficiency'] == 0.0
    assert ep_obey['reward'] - ep_ignore['reward'] == pytest.approx(0.08)

    # Uniform adherence all-pass group -> ZERO spread (no jitter!)
    ep_obey_2 = dict(ep_obey, rubric_score=s_heavy_fanout, reward=s_heavy_fanout.reward)
    ep_obey_3 = dict(ep_obey, rubric_score=s_heavy_fanout, reward=s_heavy_fanout.reward)
    apply_tinker_reward_shaping([ep_obey_2, ep_obey_3], concise_pass_bonus=0.0, idiomatic_bonus=0.0)
    assert ep_obey_2['reward'] == pytest.approx(ep_obey_3['reward'])


# --------------------------------------------------------------------------- 2. INTELLECT-4 Steering-Prompt Stripping & Proxy


def test_collection_steering_stripped_keeping_only_clean_metadata_tag_in_proxy_and_rl_datums(monkeypatch):
    # 1. Message-level injection and stripping preserves ONLY [effort=..., delegation=...].
    base_msgs = [
        {'role': 'system', 'content': 'You are a Natlang agent.'},
        {'role': 'user', 'content': 'Analyze 5 repository files.'},
    ]
    injected = inject_conditioning_into_messages(
        base_msgs,
        effort='high',
        delegation='heavy',
        include_collection_steering=True,
        is_multifile_or_long_context=True,
    )
    assert any(COLLECTION_STEERING_OPEN in str(m.get('content') or '') for m in injected)
    assert any('[effort=high, delegation=heavy]' in str(m.get('content') or '') for m in injected)

    cleaned, n_removed = strip_collection_steering_from_messages(injected)
    assert n_removed == 1
    assert not any(COLLECTION_STEERING_OPEN in str(m.get('content') or '') for m in cleaned)
    assert not any(m.get('collection_steering') for m in cleaned)
    ctrl = extract_control_metadata_from_messages(cleaned)
    assert ctrl == {'effort': 'high', 'delegation': 'heavy', 'tag': '[effort=high, delegation=heavy]'}
    assert parse_control_metadata_tag(cleaned[0]['content'])['tag'] == '[effort=high, delegation=heavy]'

    # Rollout-level strip swaps prompt_ids -> clean_prompt_ids and strips steering prose.
    rollout_stripped = strip_collection_steering_from_rollout({
        'turns': [{
            'messages': injected,
            'prompt_ids': [1, 2, 3, 99, 100],
            'clean_prompt_ids': [1, 2, 3],
        }],
    })
    assert rollout_stripped['turns'][0]['prompt_ids'] == [1, 2, 3]
    assert COLLECTION_STEERING_OPEN not in json.dumps(rollout_stripped['turns'][0]['messages'])
    assert '[effort=high, delegation=heavy]' in json.dumps(rollout_stripped['turns'][0]['messages'])

    # 2. Live TinkerSamplingProxy._handle_chat_completion:
    #    - Tinker sampler receives steering prompt + control tag (collection prompt is longer),
    #    - Captured turn_rec & x_natlang_rl_capture store ONLY clean_prompt_ids + clean messages!
    rendered_calls: list[list[dict]] = []

    def _fake_render(messages, tools, renderer):
        rendered_calls.append([dict(m) for m in messages])
        # Produce distinct deterministic token IDs reflecting whether steering prose is present.
        has_steer = any(COLLECTION_STEERING_OPEN in str(m.get('content') or '') or m.get('collection_steering') for m in messages)
        has_tag = any('[effort=high, delegation=heavy]' in str(m.get('content') or '') for m in messages)
        ids = [10, 11] + ([20] if has_tag else []) + ([90, 91, 92, 93] if has_steer else [])
        return SimpleNamespace(tokens=ids), ids, None

    def _fake_parse(tokens, parser, tokenizer, **_kwargs):
        return {'role': 'assistant', 'content': 'done'}

    class _FakeSampler:
        def __init__(self):
            self.seen_inputs: list[list[int]] = []
            self.reanchor_inputs: list[tuple[list[int], int | None]] = []

        def sample(self, mi, num_samples=1, sampling_params=None, **_kwargs):
            self.seen_inputs.append(list(mi.tokens))
            seq = SimpleNamespace(tokens=[30, 31], logprobs=[-0.2, -0.3], stop_reason='stop')
            return SimpleNamespace(result=lambda timeout=None: SimpleNamespace(sequences=[seq]))

        def compute_logprobs(self, mi, prompt_logprobs_last_n=None):
            toks = list(mi.to_ints()) if hasattr(mi, 'to_ints') else list(getattr(mi, 'tokens', ()))
            self.reanchor_inputs.append((toks, prompt_logprobs_last_n))
            # Return clean-prompt logprobs distinct from steered sampling logprobs [-0.2, -0.3].
            out = [None] * max(0, len(toks) - 2) + [-0.55, -0.65]
            return SimpleNamespace(result=lambda timeout=None: out)

    monkeypatch.setattr(trl, 'render_oai_request_to_inkling', _fake_render)
    monkeypatch.setattr(trl, 'parse_inkling_tokens_to_oai_message', _fake_parse)

    sampler = _FakeSampler()
    proxy = trl.TinkerSamplingProxy(sampler, renderer=object(), tokenizer=_WordTokenizer())
    proxy.configure_episode('ep_steer_1', delegate_children=False)
    tag = proxy.set_episode_conditioning(
        'ep_steer_1',
        effort='high',
        delegation='heavy',
        include_collection_steering=True,
        is_multifile_or_long_context=True,
    )
    assert tag == '[effort=high, delegation=heavy]'

    resp = proxy._handle_chat_completion(
        'ep_steer_1',
        {'messages': base_msgs, 'temperature': 0.8, 'exact_ids': True},
    )
    inkling_turns, _ = proxy.pop_episode_captures('ep_steer_1')
    assert len(inkling_turns) == 1
    t0 = inkling_turns[0]

    # Sampler saw the full collection steering prompt [10, 11, 20, 90, 91, 92, 93].
    assert sampler.seen_inputs == [[10, 11, 20, 90, 91, 92, 93]]
    # Captured RL training datum & x_natlang_rl_capture keep ONLY clean tag prompt [10, 11, 20]!
    assert t0['prompt_ids'] == [10, 11, 20]
    assert t0['clean_prompt_ids'] == [10, 11, 20]
    assert t0['collection_prompt_ids'] == [10, 11, 20, 90, 91, 92, 93]
    assert t0['collection_steering_stripped'] is True
    assert t0['control_tag'] == '[effort=high, delegation=heavy]'
    assert COLLECTION_STEERING_OPEN not in json.dumps(t0['messages'])
    assert '[effort=high, delegation=heavy]' in t0['messages'][0]['content']
    assert resp['x_natlang_rl_capture']['prompt_ids'] == [10, 11, 20]
    assert resp['x_natlang_rl_capture']['collection_steering_stripped'] is True
    # Sampling logprobs are re-anchored under clean_prompt_ids [10, 11, 20] + comp_tokens [30, 31]
    # so GSPO importance ratios start at 1.0 instead of spuriously clipping 90%+ of tokens.
    assert sampler.reanchor_inputs == [([10, 11, 20, 30, 31], 2)]
    assert t0['sampling_logprobs'] == [-0.55, -0.65]
    assert t0['collection_sampling_logprobs'] == [-0.2, -0.3]
    assert t0['clean_logprobs_reanchored'] is True
    assert resp['x_natlang_rl_capture']['sampling_logprobs'] == [-0.55, -0.65]
    assert resp['x_natlang_rl_capture']['clean_logprobs_reanchored'] is True


def test_single_model_delegation_steering_keeps_inkling_child_turns_in_grpo_datums(tmp_path: Path, monkeypatch):
    """Regression check: single-model delegation_steering must NOT silently drop Inkling child subcall turns."""
    from natlang_neuralese.rl import task_rollouts

    def _fake_prepare(ns):
        out = Path(ns.out)
        out.mkdir(parents=True, exist_ok=True)
        entries = [{'key': f's{i}', 'sample': i, 'task_id': 'del_single_1'} for i in range(int(ns.group))]
        (out / 'queue.jsonl').write_text('\n'.join(json.dumps(e) for e in entries) + '\n', encoding='utf-8')

    def _fake_score(gdir, out_jsonl, **_kwargs):
        rows = [
            {'sample': 0, 'task_id': 'del_single_1', 'outcome': 'task_success', 'reward': {'quality': 1.0, 'graded': 1.0}},
            {'sample': 1, 'task_id': 'del_single_1', 'outcome': 'wrong_answer', 'reward': {'quality': 0.0, 'graded': 0.0}},
        ]
        Path(out_jsonl).write_text('\n'.join(json.dumps(r) for r in rows) + '\n', encoding='utf-8')

    monkeypatch.setattr(task_rollouts, 'prepare', _fake_prepare)
    monkeypatch.setattr(task_rollouts, 'score', _fake_score)
    monkeypatch.setattr(trl.subprocess, 'run', lambda *a, **kw: SimpleNamespace(returncode=0))

    class _CondProxy:
        port = 43211
        worker_endpoint = None
        score_prompt_logprobs = False
        sample_timeout_s = 30.0

        def __init__(self):
            self.conds: dict[str, dict] = {}

        def configure_episode(self, ep_key, **_kw):
            pass

        def set_episode_conditioning(self, ep_key, **kw):
            self.conds[ep_key] = kw
            return format_control_metadata_tag(effort=kw['effort'], delegation=kw['delegation'])

        def get_sampling_client(self):
            return object(), 'tinker://inkling-v15'

        def episode_url(self, ep_key):
            return f'http://127.0.0.1:{self.port}/ep/{ep_key}/v1/chat/completions'

        def pop_episode_captures(self, ep_key):
            tag = format_control_metadata_tag(
                effort=self.conds[ep_key]['effort'],
                delegation=self.conds[ep_key]['delegation'],
            )
            if ep_key.endswith('_s0'):
                return [
                    {
                        'turn_index': 0, 'actor_role': 'inkling', 'invocation_role': 'root',
                        'prompt_ids': [1, 2, 3], 'clean_prompt_ids': [1, 2, 3],
                        'completion_ids': [10, 11], 'sampling_logprobs': [-0.1, -0.1],
                        'prompt_tokens': 3, 'completion_tokens': 2,
                        'messages': [{'role': 'system', 'content': tag}, {'role': 'user', 'content': 'multi-file task'}],
                        'tools': None,
                        'assistant_message': {
                            'role': 'assistant',
                            'tool_calls': [{'function': {'name': 'askBatch', 'arguments': '{"prompts":["f1","f2"]}'}}],
                        },
                        'control_tag': tag, 'effort_level': self.conds[ep_key]['effort'],
                        'delegation_mode': self.conds[ep_key]['delegation'],
                        'collection_steering_stripped': True, 'truncated': False,
                    },
                    {
                        'turn_index': 1, 'actor_role': 'inkling', 'invocation_role': 'child',
                        'prompt_ids': [4, 5], 'completion_ids': [12, 13], 'sampling_logprobs': [-0.2, -0.2],
                        'prompt_tokens': 2, 'completion_tokens': 2,
                        'messages': [{'role': 'user', 'content': 'inspect f1'}], 'tools': None,
                        'assistant_message': {'role': 'assistant', 'content': 'f1 ok'},
                        'truncated': False,
                    },
                ], []
            return [
                {
                    'turn_index': 0, 'actor_role': 'inkling', 'invocation_role': 'root',
                    'prompt_ids': [1, 2, 3], 'clean_prompt_ids': [1, 2, 3],
                    'completion_ids': [15, 16], 'sampling_logprobs': [-0.3, -0.3],
                    'prompt_tokens': 3, 'completion_tokens': 2,
                    'messages': [{'role': 'system', 'content': tag}, {'role': 'user', 'content': 'multi-file task'}],
                    'tools': None,
                    'assistant_message': {'role': 'assistant', 'content': 'wrong'},
                    'control_tag': tag, 'effort_level': self.conds[ep_key]['effort'],
                    'delegation_mode': self.conds[ep_key]['delegation'],
                    'collection_steering_stripped': True, 'truncated': False,
                },
            ], []

    proxy = _CondProxy()
    task_row = {
        'id': 'del_single_1',
        'family': 'ext_composed_neuralese_fanin',
        'effort': 'high',
        'delegation': 'heavy',
        'semantics': {'root': 'solve', 'files': {'a.py': 'x', 'b.py': 'y', 'c.py': 'z'}},
    }
    grpo_turns, eps = trl.run_task_group(
        task_row,
        group_id='g_del_1',
        group_size=2,
        work_dir=tmp_path,
        proxy=proxy,  # type: ignore[arg-type]
        step=1,
        rubric_kind='delegation_steering',
        joint_selfplay_ratio=0.5,  # Auto-enabled in v15 when worker_endpoint is unset!
    )
    assert len(eps) == 2
    assert eps[0]['control_tag'] == '[effort=high, delegation=heavy]'
    assert eps[0]['ask_batch_calls'] == 1
    assert eps[0]['rubric_score'].components['fanout_bonus'] == pytest.approx(0.08)
    # BOTH root AND child Inkling turns of sample 0 MUST be present in grpo_turns!
    s0_turns = [t for t in grpo_turns if t['episode_id'] == eps[0]['full_episode_key']]
    assert len(s0_turns) == 2
    assert all(t['reward_scope'] == 'episode' for t in s0_turns)


# --------------------------------------------------------------------------- 3. v15 Rubric Mix & Phase/Reward Normalization


def test_v15_rubric_mix_zero_missing_buckets_scheduler_and_phase_normalization(tmp_path: Path):
    v15_spec = 'evolve_swe=0.65,evolve_architect=0.15,delegation_steering=0.10,repo_swe=0.05,program_authoring=0.05'
    args = trl.parse_args([
        '--work', str(tmp_path / 'v15_work'),
        '--rubric-mix', v15_spec,
        '--effort-delegation-conditioning', 'delegation',
        '--collection-steering-ratio', '0.75',
    ])
    mix = trl.resolve_rubric_mix(args)
    assert mix == pytest.approx({
        'evolve_swe': 0.65,
        'evolve_architect': 0.15,
        'delegation_steering': 0.10,
        'repo_swe': 0.05,
        'program_authoring': 0.05,
    })
    assert sum(mix.values()) == pytest.approx(1.0)
    assert args.effort_delegation_conditioning == 'delegation'
    assert args.collection_steering_ratio == pytest.approx(0.75)

    # Synthetic representative pool covering all 5 v15 buckets.
    evolve_tasks = [
        {'id': f'ev_{i}', 'rubric_kind': 'evolve_swe', 'family': 'swe_docker', 'evolve_spec': {'id': f'ev_{i}'}}
        for i in range(6)
    ]
    base_tasks = [
        {'id': f'del_{i}', 'family': 'ext_composed_neuralese_fanin', 'semantics': {'files': {'a': '1', 'b': '2', 'c': '3'}}}
        for i in range(4)
    ] + [
        {'id': f'swe_{i}', 'family': 'ext_codebase-py_codebase_callers'}
        for i in range(4)
    ] + [
        {'id': f'auth_{i}', 'family': 'inv_randomization_law_reconstructor', 'confirmation_cases': [{'id': 'c1'}]}
        for i in range(4)
    ]

    buckets = trl.partition_tasks_by_rubric(base_tasks, evolve_tasks=evolve_tasks, rubric_mix=mix)
    readiness = trl.validate_rubric_mix_buckets(mix, buckets, strict=True)
    assert readiness['ready'] is True
    assert readiness['missing_buckets'] == []
    assert all(readiness['bucket_sizes'][k] > 0 for k in mix)

    # Missing bucket must raise cleanly under strict=True.
    with pytest.raises(ValueError, match='delegation_steering'):
        trl.validate_rubric_mix_buckets(mix, {**buckets, 'delegation_steering': []}, strict=True)

    # Scheduler draws all 5 buckets cleanly without crashes across 40 steps.
    sched = trl.RubricBatchScheduler(
        buckets,
        mix,
        seed=15,
        curriculum_v2=True,
        weakness_replay=True,
        retire_saturated_after=2,
    )
    assert set(sched.active_mix.keys()) == set(mix.keys())
    drawn_kinds: set[str] = set()
    for _ in range(40):
        batch = sched.next_batch(4)
        assert len(batch) == 4
        for kind, _row in batch:
            drawn_kinds.add(kind)
    assert drawn_kinds == set(mix.keys())

    # Verify proper phase/reward normalization in build_grpo_datums across mixed v15 rubrics
    # (evolve_architect phase_initial_executor vs phase_architect_repair + delegation_steering).
    rollouts = [
        # evolve_architect group: ep0 direct pass (1.0), ep1 failed initial (0.0) -> repaired (0.85)
        {
            'task_id': 'ev_arch_1', 'group_id': 'g_arch', 'episode_id': 'ep0', 'rubric_kind': 'evolve_architect',
            'reward_scope': 'phase_initial_executor', 'prompt_ids': [1, 2], 'completion_ids': [10, 11],
            'sampling_logprobs': [-0.2, -0.2], 'reward': 1.0, 'passed': True,
        },
        {
            'task_id': 'ev_arch_1', 'group_id': 'g_arch', 'episode_id': 'ep1', 'rubric_kind': 'evolve_architect',
            'reward_scope': 'phase_initial_executor', 'prompt_ids': [1, 2], 'completion_ids': [12, 13],
            'sampling_logprobs': [-0.2, -0.2], 'reward': 0.0, 'passed': False,
        },
        {
            'task_id': 'ev_arch_1', 'group_id': 'g_arch', 'episode_id': 'ep1', 'rubric_kind': 'evolve_architect',
            'reward_scope': 'phase_architect_repair', 'prompt_ids': [1, 2, 9], 'completion_ids': [14, 15],
            'sampling_logprobs': [-0.2, -0.2], 'reward': 0.85, 'passed': True,
        },
        {
            'task_id': 'ev_arch_1', 'group_id': 'g_arch', 'episode_id': 'ep2', 'rubric_kind': 'evolve_architect',
            'reward_scope': 'phase_architect_repair', 'prompt_ids': [1, 2, 9], 'completion_ids': [16, 17],
            'sampling_logprobs': [-0.2, -0.2], 'reward': 0.0, 'passed': False,
        },
        # delegation_steering group: ep_del_pass (1.08) vs ep_del_fail (0.0)
        {
            'task_id': 'del_1', 'group_id': 'g_del', 'episode_id': 'ep_del_pass', 'rubric_kind': 'delegation_steering',
            'reward_scope': 'episode', 'prompt_ids': [3, 4], 'completion_ids': [20, 21, 22, 23],
            'sampling_logprobs': [-0.1] * 4, 'reward': 1.08, 'passed': True,
        },
        {
            'task_id': 'del_1', 'group_id': 'g_del', 'episode_id': 'ep_del_fail', 'rubric_kind': 'delegation_steering',
            'reward_scope': 'episode', 'prompt_ids': [3, 4], 'completion_ids': [24, 25],
            'sampling_logprobs': [-0.1] * 2, 'reward': 0.0, 'passed': False,
        },
    ]
    datums, dstats = tn.build_grpo_datums(
        rollouts,
        loss_fn='gspo',
        prompt_mean_loss=True,
        episode_mean_loss=True,
        merge_prefix_chains=False,
    )
    assert dstats['groups_with_spread'] == 2
    assert dstats['prompt_mean_token_weight_mean'] == pytest.approx(1.0, rel=1e-5)
    assert len(datums) == 6
    # Failed initial executor in evolve_architect MUST get negative advantage (never positive from repair!).
    assert float(datums[1].loss_fn_inputs['advantages'].to_torch()[-1]) < 0.0
    # Admitted architect repair MUST get positive advantage against failed repair!
    assert float(datums[2].loss_fn_inputs['advantages'].to_torch()[-1]) > 0.0


# --------------------------------------------------------------------------- 4. Distillation Harvesting & Strict Decontamination


def test_distill_harvesting_strict_decontamination_and_broken_turn_masking(tmp_path: Path):
    import ingest_evolve_tasks as iet

    # Build a realistic decontamination index combining real repo Public 10x + source-split-reservations + custom exclusions.json.
    custom_excl = tmp_path / 'exclusions.json'
    custom_excl.write_text(json.dumps({'excludedIds': ['custom_domain_held_42']}), encoding='utf-8')
    decontam = dten.load_decontamination_index(extra_exclusions=[custom_excl])
    assert len(decontam.polyglot_slugs) >= 225
    assert 'california_schools' in decontam.bird_dev_dbs
    assert len(decontam.oolong_windows) >= 100

    # Grab one real reserved prompt hash from source-split-reservations.json to verify prompt-hash blocking too.
    res_data = json.loads((REPO / 'training' / 'source-split-reservations.json').read_text(encoding='utf-8'))
    reserved_id = next(
        str(r.get('id') or r.get('source_id'))
        for r in res_data['records']
        if str(r.get('split') or '').lower() != 'train' and (r.get('id') or r.get('source_id'))
    )

    run_v13 = tmp_path / 'tinker-online-evolve-rl-v13'
    run_v13.mkdir()
    rollouts_path = run_v13 / 'recorded-rollouts.jsonl'
    twins_path = run_v13 / 'evolve-opsd-twins.jsonl'

    steering_injected_sys = (
        '[effort=high, delegation=heavy]\n'
        'You are a Natlang agent.\n'
        f'{COLLECTION_STEERING_OPEN}\nSecret collection steering prose.\n</|natlang_collection_steering|>'
    )

    # 1. Clean passing rollout WITH a recoverable broken turn 0 -> recovery turn 1!
    clean_rollout_with_repair = {
        'schema': 'natlang.rollout/1',
        'task_id': 'clean_swe_repair_001',
        'source_groups': ['sg_clean_001'],
        'split': 'train',
        'passed': True,
        'timed_out': False,
        'reward': 1.05,
        'turns': [
            {
                'turn_index': 0, 'actor_role': 'inkling', 'invocation_role': 'root',
                'messages': [
                    {'role': 'system', 'content': steering_injected_sys},
                    {'role': 'user', 'content': 'fix bug in app.py'},
                ],
                'target': {
                    'role': 'assistant',
                    'content': '<think> reasoning step </think> edit_file',
                    'tool_calls': [{'id': 'tc1', 'function': {'name': 'edit_file', 'arguments': '{"path":"app.py"}'}}],
                },
            },
            {
                'turn_index': 1, 'actor_role': 'inkling', 'invocation_role': 'root',
                'messages': [
                    {'role': 'system', 'content': steering_injected_sys},
                    {'role': 'user', 'content': 'fix bug in app.py'},
                    {'role': 'assistant', 'content': '<think> frontier thought </think> edit_file'},
                    {'role': 'tool', 'tool_call_id': 'tc1', 'content': '{"ok": false, "error": "Syntax Error at line 2"}'},
                ],
                'target': {'role': 'assistant', 'content': '<think> verify </think> return 42'},
            },
        ],
    }

    # 2. Contaminated & invalid rollouts that MUST ALL be rejected!
    rejected_rollouts = [
        {**clean_rollout_with_repair, 'task_id': 'custom_domain_held_42', 'source_groups': ['sg_x1']},
        {**clean_rollout_with_repair, 'task_id': reserved_id, 'source_groups': ['sg_x2']},
        {**clean_rollout_with_repair, 'task_id': 'polyglot_cpp_all-your-base', 'source_groups': ['sg_x3']},
        {**clean_rollout_with_repair, 'task_id': 'bird_sql:california_schools:q7', 'source_groups': ['sg_x4']},
        {**clean_rollout_with_repair, 'task_id': 'sql_task_99', 'source_groups': ['sg_x5'], 'prompt': 'Query /data/california_schools.sqlite'},
        {**clean_rollout_with_repair, 'task_id': 'oolong_test_213020034', 'source_groups': ['sg_x6']},
        {**clean_rollout_with_repair, 'task_id': 'oolong_custom_1', 'source_groups': ['oolong-window:agnews:30009']},
        {**clean_rollout_with_repair, 'task_id': 'non_train_dev_1', 'source_groups': ['sg_x8'], 'split': 'dev'},
        {**clean_rollout_with_repair, 'task_id': 'failed_ep_1', 'source_groups': ['sg_x9'], 'passed': False, 'reward': 0.2},
        {**clean_rollout_with_repair, 'task_id': 'timed_out_ep_1', 'source_groups': ['sg_x10'], 'passed': True, 'timed_out': True},
        {
            **clean_rollout_with_repair,
            'task_id': 'broken_final_ep_1',
            'source_groups': ['sg_x11'],
            'turns': [{
                'turn_index': 0, 'actor_role': 'inkling', 'invocation_role': 'root', 'truncated': True,
                'messages': [{'role': 'user', 'content': 'fix bug in app.py'}],
                'target': {'role': 'assistant', 'content': 'partial...'},
            }],
        },
    ]
    rollouts_path.write_text(
        '\n'.join(json.dumps(r) for r in [clean_rollout_with_repair, *rejected_rollouts]) + '\n',
        encoding='utf-8',
    )

    # 3. OPSD teacher twins: 1 verified clean twin + 1 leaked/unverified twin + 1 contaminated twin.
    clean_twin = {
        'schema': 'natlang.opsd-evolve-twin/1',
        'task_id': 'clean_opsd_002',
        'source_group': 'sg_clean_002',
        'split': 'train',
        'answers_withheld': True,
        'verified_retry_attempt_id': 'retry_clean_002',
        'student_turns': [{
            'turn_index': 0, 'verified': False,
            'prompt': [{'role': 'user', 'content': 'wrong student attempt'}],
            'target': {'role': 'assistant', 'content': 'wrong'},
        }],
        'verified_retry_turns': [{
            'turn_index': 0, 'verified': True,
            'prompt': [
                {'role': 'system', 'content': '[effort=low, delegation=solo]'},
                {'role': 'user', 'content': 'fix bug in app.py'},
            ],
            'target': {'role': 'assistant', 'content': '<think> verify </think> done ok'},
        }],
    }
    unverified_twin = {**clean_twin, 'task_id': 'unverified_opsd_003', 'source_group': 'sg_u3', 'answers_withheld': False}
    contaminated_twin = {**clean_twin, 'task_id': 'aider-polyglot:polyglot_cpp_allergies', 'source_group': 'sg_u4'}
    twins_path.write_text(
        '\n'.join(json.dumps(t) for t in [clean_twin, unverified_twin, contaminated_twin]) + '\n',
        encoding='utf-8',
    )

    episodes, stats = dten.harvest_tinker_evolve_episodes(
        run_dirs=[run_v13],
        decontam=decontam,
        min_reward=0.8,
    )
    assert stats['kept_rollout_episodes'] == 1
    assert stats['kept_opsd_twin_episodes'] == 1
    assert stats['kept_episodes_total'] == 2
    assert stats['dropped_contaminated'] == 9  # 8 contaminated rollouts + 1 contaminated OPSD twin
    assert stats['dropped_failed_or_timeout'] == 2
    assert stats['dropped_unverified_opsd'] == 1
    assert stats['dropped_broken_final'] == 1
    assert stats['masked_broken_turns'] == 1

    by_tid = {ep['task_id']: ep for ep in episodes}
    assert set(by_tid.keys()) == {'clean_swe_repair_001', 'clean_opsd_002'}

    # Verify turn 0 was masked as broken while recovery turn 1 is trainable, steering prose stripped, control tag kept!
    ep_rep = by_tid['clean_swe_repair_001']
    assert len(ep_rep['turns']) == 2
    assert ep_rep['turns'][0]['broken_turn'] is True
    assert ep_rep['turns'][0]['include_in_loss'] is False
    assert ep_rep['turns'][1]['broken_turn'] is False
    assert ep_rep['turns'][1]['include_in_loss'] is True
    assert ep_rep['turns'][1]['is_repair_turn'] is True
    # Steering prose stripped, clean control tag preserved, frontier <think> stripped from history!
    turn1_msgs_json = json.dumps(ep_rep['turns'][1]['messages'])
    assert COLLECTION_STEERING_OPEN not in turn1_msgs_json
    assert '[effort=high, delegation=heavy]' in turn1_msgs_json
    assert 'frontier thought' not in turn1_msgs_json
    assert 'Syntax Error at line 2' in turn1_msgs_json  # Error feedback kept in observable context!


# --------------------------------------------------------------------------- 5. Top-K KL + CE Action Loss & Tiny CPU Model


def test_action_topk_kl_plus_ce_loss_masking_and_tiny_cpu_model_training():
    torch.manual_seed(2026)
    tok = _WordTokenizer()
    vocab = tok.vocab_size

    # 1. Exact masking verification: zero-weight tokens (broken turns / <think>) MUST produce 0.0 gradient!
    logits = torch.randn(5, vocab, requires_grad=True)
    targets = torch.tensor([10, 11, 12, 13, 14], dtype=torch.long)
    # First 2 tokens masked (weight 0.0 = <think> or broken turn), last 3 tokens active action tokens (weight 1.0).
    action_w = torch.tensor([0.0, 0.0, 1.0, 1.0, 1.0], dtype=torch.float32)
    tk_ids = torch.stack([torch.tensor([10, 11, 12, 13]), torch.tensor([11, 12, 13, 14]),
                          torch.tensor([12, 13, 14, 15]), torch.tensor([13, 14, 15, 16]),
                          torch.tensor([14, 15, 16, 17])], dim=0)
    tk_lps = torch.log_softmax(torch.tensor([
        [2.0, 0.5, 0.1, -0.5],
        [2.0, 0.5, 0.1, -0.5],
        [2.5, 0.4, 0.1, -0.2],
        [2.2, 0.6, 0.2, -0.3],
        [2.8, 0.3, 0.0, -0.4],
    ], dtype=torch.float32), dim=-1)
    tk_mask = torch.ones((5, 4), dtype=torch.bool)

    loss, metrics = dten.compute_action_distill_loss(
        logits, targets, action_w,
        topk_ids=tk_ids, topk_lps=tk_lps, topk_mask=tk_mask,
        alpha=0.7, temperature=1.0, kl_mode='forward',
    )
    assert torch.isfinite(loss)
    assert metrics['active_tokens'] == 3.0
    assert metrics['aligned_tokens'] == 3.0
    assert metrics['kl_loss'] > 0.0 and metrics['ce_loss'] > 0.0
    loss.backward()
    assert logits.grad is not None and torch.isfinite(logits.grad).all()
    # Strictly ZERO gradient on masked rows 0 and 1; non-zero gradient on active action rows 2, 3, 4!
    assert float(logits.grad[:2].abs().max().item()) == 0.0
    assert float(logits.grad[2:].abs().max().item()) > 0.0

    # 2. Action-token weight builder masks <think>...</think> and zeros broken turns cleanly.
    comp_ids = tok.encode('<think> reasoning step </think> return 42 <|im_end|>')
    w_action = dten.compute_action_token_weights(comp_ids, tok, include_in_loss=True, action_only_loss=True)
    close_idx = comp_ids.index(tok.convert_tokens_to_ids('</think>'))
    assert np.all(w_action[:close_idx + 1] == 0.0)
    assert np.all(w_action[close_idx + 1:] == 1.0)
    w_broken = dten.compute_action_token_weights(comp_ids, tok, include_in_loss=False, action_only_loss=True)
    assert np.all(w_broken == 0.0)

    # 3. Build chains with attached top-K teacher targets and train tiny PyTorch LM on CPU!
    action_ids = comp_ids[close_idx + 1:]
    n_comp = len(comp_ids)
    # Attach top-K teacher targets on the action positions.
    pos_arr = np.arange(close_idx + 1, n_comp, dtype=np.int32)
    ids_arr = np.zeros((len(pos_arr), 3), dtype=np.int32)
    lps_arr = np.zeros((len(pos_arr), 3), dtype=np.float32)
    mask_arr = np.ones((len(pos_arr), 3), dtype=bool)
    for r_i, tgt_id in enumerate(action_ids):
        ids_arr[r_i] = [tgt_id, (tgt_id + 1) % vocab, (tgt_id + 2) % vocab]
        lps_arr[r_i] = [-0.15, -2.1, -3.5]
    packed_topk = pack_aligned_topk(AlignedTopKTargets(
        seq_len=n_comp,
        k=3,
        positions=pos_arr,
        ids=ids_arr,
        logprobs=lps_arr,
        valid_mask=mask_arr,
    ))

    ep = {
        'task_id': 'tiny_distill_task',
        'source_group': 'sg_tiny',
        'run_label': 'v14',
        'turns': [
            {
                'turn_index': 0, 'invocation_id': 'root', 'broken_turn': True, 'include_in_loss': False,
                'messages': [{'role': 'system', 'content': '[effort=high, delegation=heavy]'}, {'role': 'user', 'content': 'fix bug in app.py'}],
                'target': {'role': 'assistant', 'content': 'edit_file'},
            },
            {
                'turn_index': 1, 'invocation_id': 'root', 'broken_turn': False, 'include_in_loss': True,
                'messages': [{'role': 'system', 'content': '[effort=high, delegation=heavy]'}, {'role': 'user', 'content': 'fix bug in app.py'}],
                'target': {'role': 'assistant', 'content': '<think> reasoning step </think> return 42 <|im_end|>'},
                'teacher_topk': packed_topk,
            },
        ],
    }
    train_chains, _val_chains, b_stats = dten.build_distill_chain_bundles(
        [ep], tok, max_seq_len=256, val_mod=20, action_only_loss=True,
    )
    assert len(train_chains) >= 1
    assert b_stats['broken_turns_zero_weighted'] == 1
    assert b_stats['turns_with_teacher_topk'] == 1

    model = _TinyCausalLM(vocab_size=vocab, d_model=24)
    hist = dten.train_torch_distill_model(
        model,
        train_chains,
        alpha=0.7,
        temperature=1.0,
        kl_mode='forward',
        lr=2e-2,
        steps=12,
        device='cpu',
    )
    assert len(hist) == 12
    assert all(math.isfinite(h['loss']) and math.isfinite(h['grad_norm']) for h in hist)
    assert hist[0]['grad_norm'] > 0.0
    assert hist[0]['aligned_tokens'] == float(len(action_ids))
    assert hist[-1]['loss'] < hist[0]['loss'] * 0.5


# --------------------------------------------------------------------------- 6. End-to-End --dry-run CLI Smoke


def test_distill_tinker_evolve_to_native_dry_run_cli_smoke(tmp_path: Path):
    run_v14 = tmp_path / 'tinker-online-evolve-rl-v14'
    run_v14.mkdir()
    (run_v14 / 'recorded-rollouts.jsonl').write_text(
        json.dumps({
            'schema': 'natlang.rollout/1',
            'task_id': 'clean_v14_smoke_task',
            'source_groups': ['sg_v14_smoke'],
            'split': 'train',
            'passed': True,
            'timed_out': False,
            'reward': 1.04,
            'turns': [{
                'turn_index': 0, 'actor_role': 'inkling', 'invocation_role': 'root',
                'messages': [
                    {'role': 'system', 'content': '[effort=low, delegation=solo]'},
                    {'role': 'user', 'content': 'fix bug in app.py'},
                ],
                'target': {'role': 'assistant', 'content': '<think> verify </think> done ok <|im_end|>'},
            }],
        }) + '\n',
        encoding='utf-8',
    )

    out_dir = tmp_path / 'distill_out'
    args = dten.parse_args([
        '--run-dir', str(run_v14),
        '--out-dir', str(out_dir),
        '--teacher-sampler-path', 'tinker://inkling-v13/sampler_weights/step-63',
        '--alpha', '0.7',
        '--dry-run',
    ])
    tok = _WordTokenizer()
    plan = dten.run_pipeline(args, student_tokenizer=tok)

    assert plan['dry_run'] is True
    assert plan['train_executed'] is False
    assert plan['alpha_kl'] == pytest.approx(0.7)
    assert plan['beta_ce'] == pytest.approx(0.3)
    assert plan['harvest_stats']['kept_rollout_episodes'] == 1
    assert plan['chain_stats']['train_chains'] == 1
    assert plan['neuralese_compatibility']['trainable_rows_preserved'] is True
    assert '--no-trainable-rows' not in plan['gx10_exp0_sft_cmd']
    assert 'memory_ledger.py' in ' '.join(plan['gx10_memory_ledger_cmd'])
    assert (out_dir / 'distill-plan.json').is_file()
    assert (out_dir / 'harvested-episodes.jsonl').is_file()
    assert (out_dir / 'chains_train.pkl').is_file()
    loaded_bundle = pickle.loads((out_dir / 'chains_train.pkl').read_bytes())
    assert len(loaded_bundle['chains']) == 1

    # Also verify CLI main() entry point runs cleanly without injected tokenizer in --dry-run mode.
    out_cli = tmp_path / 'distill_cli_out'
    rc = dten.main([
        '--run-dir', str(run_v14),
        '--out-dir', str(out_cli),
        '--dry-run',
    ])
    assert rc == 0
    cli_plan = json.loads((out_cli / 'distill-plan.json').read_text(encoding='utf-8'))
    assert cli_plan['dry_run'] is True
    assert cli_plan['harvest_stats']['kept_episodes_total'] == 1
