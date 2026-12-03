"""CPU unit tests for scripts/neuralese_data/ingest_tinker_trajectories.py."""
from __future__ import annotations

import json
import pickle
import sys
from pathlib import Path

import numpy as np
import pytest

_REPO = Path(__file__).resolve().parents[2]
for _p in (str(_REPO / 'scripts' / 'neuralese_data'), str(_REPO / 'training' / 'neuralese')):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import exp0_sft
import ingest_tinker_trajectories as itt


class _StubThinkTokenizer:
    """Minimal deterministic tokenizer exercising <think>, </think>, <tool_call>, and <|im_end|>."""

    vocab = [
        '<|im_start|>', '<think>', '</think>', '\n', '<tool_call>', '</tool_call>',
        '<|im_end|>', 'plan', 'narration', 'action_a', 'action_b', 'answer_ok', 'prompt_tok',
    ]

    def __init__(self):
        self._ids = {tok: idx for idx, tok in enumerate(self.vocab)}
        self.eos_token_id = self._ids['<|im_end|>']

    def get_vocab(self):
        return dict(self._ids)

    def convert_tokens_to_ids(self, token):
        return self._ids.get(token, None)

    def decode(self, ids):
        return ''.join(self.vocab[int(i)] for i in ids)


class _StubRenderer:
    """Tokenizer-backed renderer producing deterministic prompt/target IDs for unit tests."""

    def __init__(self):
        self.tokenizer = _StubThinkTokenizer()
        self._id = self.tokenizer._ids

    def render(self, messages, tools, target):
        prompt = [self._id['<|im_start|>'], self._id['prompt_tok']] * max(1, len(messages))
        target_ids: list[int] = []
        rc = target.get('reasoning_content') or ''
        content = target.get('content') or ''
        tool_calls = target.get('tool_calls') or ()

        # Mirror LFM3 thinking template: generation prompt opens <think>, completion closes </think>.
        if rc:
            target_ids.extend([self._id['plan'], self._id['</think>'], self._id['\n']])
        elif '<think>' in content and '</think>' in content:
            inner, rest = content.split('<think>', 1)[1].split('</think>', 1)
            if inner.strip():
                target_ids.append(self._id['plan'])
            target_ids.extend([self._id['</think>'], self._id['\n']])
            content = rest
        else:
            target_ids.extend([self._id['</think>'], self._id['\n']])

        if tool_calls:
            if content.strip():
                target_ids.append(self._id['narration'])
            target_ids.extend([self._id['<tool_call>'], self._id['action_a'], self._id['action_b'], self._id['</tool_call>']])
        elif content.strip():
            target_ids.extend([self._id['action_a'], self._id['answer_ok']])

        target_ids.append(self._id['<|im_end|>'])
        return prompt, target_ids


def _write_held_manifests(tmp_path: Path) -> Path:
    import hashlib
    held_v2 = tmp_path / 'held-v2.json'
    held_v2.write_text(json.dumps({
        'schema': 'natlang.held-eval-manifest/1',
        'tasks': [{'id': 'held_v2_task', 'split_group': 'sg_held_v2'}],
        'excluded_split_groups': ['sg_held_v2'],
    }))
    held_v2_sha = hashlib.sha256(held_v2.read_bytes()).hexdigest()
    held_v3 = tmp_path / 'held-v3.json'
    held_v3.write_text(json.dumps({
        'schema': 'natlang.held-eval-manifest/1',
        'tasks': [{'id': 'held_v3_task', 'split_group': 'sg_held_v3', 'source_groups': ['src_held_v3']}],
        'excluded_split_groups': ['sg_held_v3'],
        'also_excludes': [{'path': str(held_v2), 'sha256': held_v2_sha}],
    }))
    return held_v3


def _make_cases_pool(tmp_path: Path) -> Path:
    cases = [
        {'id': 'train_pass_1', 'family': 'fam_a', 'source_groups': ['sg_train_1'], 'curriculum': {'split_group': 'sg_train_1'}},
        {'id': 'train_pass_2', 'family': 'fam_b', 'source_groups': ['sg_train_2'], 'curriculum': {'split_group': 'sg_train_2'}},
        {'id': 'train_partial_1', 'family': 'fam_a', 'source_groups': ['sg_partial_1'], 'curriculum': {'split_group': 'sg_partial_1'}},
        {'id': 'train_pool_pass', 'family': 'fam_c', 'source_groups': ['sg_pool_1'], 'curriculum': {'split_group': 'sg_pool_1'}},
        {'id': 'held_v3_task', 'family': 'fam_h', 'source_groups': ['src_held_v3'], 'curriculum': {'split_group': 'sg_held_v3'}},
        {'id': 'held_v3_sibling', 'family': 'fam_h', 'source_groups': ['src_held_v3'], 'curriculum': {'split_group': 'sg_other'}},
        {'id': 'held_v2_sibling', 'family': 'fam_h', 'source_groups': ['sg_other_2'], 'curriculum': {'split_group': 'sg_held_v2'}},
    ]
    pool_path = tmp_path / 'cases_pool.jsonl'
    pool_path.write_text('\n'.join(json.dumps(c) for c in cases) + '\n')
    return pool_path


def test_strict_held_exclusion_and_teacher_reasoning_masking(tmp_path: Path):
    held_v3 = _write_held_manifests(tmp_path)
    cases_pool = _make_cases_pool(tmp_path)

    recorded_rows = [
        # 1. Valid pass with teacher reasoning_content AND narration before tool_call
        {
            'schema': 'natlang.rollout/1',
            'task_id': 'train_pass_1',
            'source': 'teacher',
            'teacher': 'tinker:Inkling-2-Mini',
            'training_step': 5,
            'reward': 1.0,
            'passed': True,
            'timed_out': False,
            'metadata': {'outcome': 'task_success'},
            'turns': [
                {
                    'messages': [{'role': 'user', 'content': 'solve it'}],
                    'tools': [],
                    'target': {
                        'role': 'assistant',
                        'reasoning_content': 'secret teacher chain of thought',
                        'content': 'Let me call eval now.',
                        'tool_calls': [{'id': 'c1', 'function': {'name': 'eval', 'arguments': '{"code": "1+1"}'}}],
                    },
                },
            ],
        },
        # 2. Valid pass with inline <think>...</think> AND empty-think turn
        {
            'schema': 'natlang.rollout/1',
            'task_id': 'train_pass_2',
            'source': 'teacher',
            'teacher': 'tinker:Inkling-2-Mini',
            'training_step': 6,
            'reward': 1.0,
            'passed': True,
            'timed_out': False,
            'metadata': {'outcome': 'task_success'},
            'turns': [
                {
                    'messages': [{'role': 'user', 'content': 'q1'}],
                    'tools': [],
                    'target': {'role': 'assistant', 'content': '<think>inline teacher reasoning</think>final answer'},
                },
                {
                    'messages': [{'role': 'user', 'content': 'q1'}, {'role': 'assistant', 'content': 'step1'}, {'role': 'user', 'content': 'q2'}],
                    'tools': [],
                    'target': {'role': 'assistant', 'content': 'direct empty think answer'},
                },
            ],
        },
        # 3. Direct held-v3 task -> MUST be excluded
        {
            'schema': 'natlang.rollout/1',
            'task_id': 'held_v3_task',
            'reward': 1.0,
            'passed': True,
            'timed_out': False,
            'turns': [{'messages': [{'role': 'user', 'content': 'x'}], 'tools': [], 'target': {'role': 'assistant', 'content': 'ok'}}],
        },
        # 4. Held-v3 source_group sibling -> MUST be excluded
        {
            'schema': 'natlang.rollout/1',
            'task_id': 'held_v3_sibling',
            'reward': 1.0,
            'passed': True,
            'timed_out': False,
            'turns': [{'messages': [{'role': 'user', 'content': 'x'}], 'tools': [], 'target': {'role': 'assistant', 'content': 'ok'}}],
        },
        # 5. Held-v2 split_group sibling -> MUST be excluded
        {
            'schema': 'natlang.rollout/1',
            'task_id': 'held_v2_sibling',
            'reward': 1.0,
            'passed': True,
            'timed_out': False,
            'turns': [{'messages': [{'role': 'user', 'content': 'x'}], 'tools': [], 'target': {'role': 'assistant', 'content': 'ok'}}],
        },
        # 6. Unknown task not in cases_pool -> MUST fail closed
        {
            'schema': 'natlang.rollout/1',
            'task_id': 'mystery_unverified_task',
            'reward': 1.0,
            'passed': True,
            'timed_out': False,
            'turns': [{'messages': [{'role': 'user', 'content': 'x'}], 'tools': [], 'target': {'role': 'assistant', 'content': 'ok'}}],
        },
        # 7. Truncated task_success (timed_out=True, passed=False) -> MUST be dropped by default
        {
            'schema': 'natlang.rollout/1',
            'task_id': 'train_pass_1',
            'reward': 0.0,
            'passed': False,
            'timed_out': True,
            'metadata': {'outcome': 'task_success'},
            'turns': [{'messages': [{'role': 'user', 'content': 'x'}], 'tools': [], 'target': {'role': 'assistant', 'content': 'ok'}}],
        },
    ]
    rec_path = tmp_path / 'recorded-rollouts.jsonl'
    rec_path.write_text('\n'.join(json.dumps(r) for r in recorded_rows) + '\n')

    # Also build a teacher_gen pool dir (manifest.jsonl + episodes/t000000/rollouts.jsonl + cases.jsonl)
    pool_dir = tmp_path / 'tinker-teacher-gen-test'
    ep_dir = pool_dir / 'episodes' / 't000000'
    ep_dir.mkdir(parents=True)
    (ep_dir / 'cases.jsonl').write_text(json.dumps({
        'id': 'train_pool_pass', 'family': 'fam_c', 'source_groups': ['sg_pool_1'],
    }) + '\n')
    (ep_dir / 'rollouts.jsonl').write_text(json.dumps({
        'task_id': 'train_pool_pass',
        'family': 'fam_c',
        'sample': 0,
        'outcome': 'task_success',
        'reward': {'quality': 1.0, 'graded': 1.0},
        'turns': [{
            'messages': [{'role': 'user', 'content': 'pool prompt'}],
            'tools': [],
            'target': {'role': 'assistant', 'content': 'pool answer'},
        }],
    }) + '\n')
    (pool_dir / 'manifest.jsonl').write_text(json.dumps({
        'task_id': 'train_pool_pass',
        'family': 'fam_c',
        'teacher': {'provider': 'tinker', 'model_id': 'Inkling-2-Mini'},
        'rollouts': str(ep_dir / 'rollouts.jsonl'),
    }) + '\n')

    out_dir = tmp_path / 'out'
    renderer = _StubRenderer()
    manifest = itt.ingest_tinker_trajectories(
        recorded=[rec_path],
        teacher_pools=[pool_dir],
        out_dir=out_dir,
        held_manifest=held_v3,
        cases_pools=[cases_pool],
        use_default_pools=False,
        include_partial=False,
        decision_objective=False,
        val_fraction=0.0,
        renderer=renderer,
    )

    assert manifest['funnel']['selected_pass'] == 3
    assert manifest['funnel']['blocked_held_task_id'] == 2        # held_v3_task + held_v2_sibling
    assert manifest['funnel']['blocked_held_source_group'] == 1   # held_v3_sibling via source_groups closure
    assert manifest['funnel']['blocked_unknown_case'] == 1
    assert manifest['funnel']['dropped_timed_out'] == 1
    assert (out_dir / 'chains.pkl').is_file()
    assert (out_dir / 'manifest.json').is_file()

    bundle = exp0_sft.load_chain_bundle(str(out_dir / 'chains.pkl'))
    assert bundle['schema'] == 'natlang.sft-chains/1'
    chains = bundle['chains']
    assert {c['task'] for c in chains} == {'train_pass_1', 'train_pass_2', 'train_pool_pass'}

    # Verify ZERO weight on every <think>/plan/</think>/newline/narration token across all chains!
    tok = renderer.tokenizer
    forbidden_positive = {tok._ids['plan'], tok._ids['</think>'], tok._ids['narration']}
    for ch in chains:
        assert ch['round'].startswith('teacher-inkling-pass:')
        assert ch['tier'] == 'pass'
        for _, _, seg_row in ch['segs']:
            ids = seg_row['sample']
            weights = seg_row['weight']
            assert len(ids) == len(weights)
            for tid, w in zip(ids, weights):
                if int(tid) in forbidden_positive:
                    assert float(w) == 0.0, f'Forbidden teacher reasoning/narration token {tok.vocab[int(tid)]} got weight {w}'
            # And positive action/answer tokens MUST exist
            assert float(weights.sum()) > 0.0

    # Verify exp0_sft.step_groups can schedule directly from the written chains!
    steps = exp0_sft.step_groups(chains, epochs=1, batch_loss_tokens=2, seed=0, grouped=False, stratified=True)
    assert len(steps) >= 1


def test_partial_trajectories_weighted_error_filtered_and_filled_replacement(tmp_path: Path):
    held_v3 = _write_held_manifests(tmp_path)
    cases_pool = _make_cases_pool(tmp_path)

    recorded_rows = [
        # Passing episode (will be replaced by filled_chains)
        {
            'schema': 'natlang.rollout/1',
            'task_id': 'train_pass_1',
            'reward': 1.0,
            'passed': True,
            'timed_out': False,
            'turns': [{'messages': [{'role': 'user', 'content': 'p1'}], 'tools': [], 'target': {'role': 'assistant', 'content': 'done'}}],
        },
        # Partial episode with 2 turns: turn 0 produces an Error tool result (filtered), turn 1 is clean (kept, weighted)
        {
            'schema': 'natlang.rollout/1',
            'task_id': 'train_partial_1',
            'reward': 0.4,
            'passed': False,
            'timed_out': False,
            'metadata': {'outcome': 'semantic_mismatch'},
            'turns': [
                {
                    'messages': [{'role': 'user', 'content': 'partial task'}],
                    'tools': [],
                    'target': {
                        'role': 'assistant',
                        'tool_calls': [{'id': 'bad_call', 'function': {'name': 'eval', 'arguments': '{"code": "bad()"}'}}],
                    },
                },
                {
                    'messages': [
                        {'role': 'user', 'content': 'partial task'},
                        {'role': 'tool', 'tool_call_id': 'bad_call', 'content': 'TypeError: bad is not a function'},
                    ],
                    'tools': [],
                    'target': {
                        'role': 'assistant',
                        'tool_calls': [{'id': 'good_call', 'function': {'name': 'eval', 'arguments': '{"code": "good()"}'}}],
                    },
                },
            ],
        },
        # Low-reward partial below min_partial_reward -> dropped
        {
            'schema': 'natlang.rollout/1',
            'task_id': 'train_partial_1',
            'reward': 0.1,
            'passed': False,
            'timed_out': False,
            'turns': [{'messages': [{'role': 'user', 'content': 'low'}], 'tools': [], 'target': {'role': 'assistant', 'content': 'meh'}}],
        },
    ]
    rec_path = tmp_path / 'recorded-rollouts.jsonl'
    rec_path.write_text('\n'.join(json.dumps(r) for r in recorded_rows) + '\n')

    # Filled reasoning chain matching train_pass_1's key + one held filled chain that must be blocked
    filled_path = tmp_path / 'filled.pkl'
    # archive name for tmp_path/recorded-rollouts.jsonl is tmp_path.name; key is "{archive}:line0:s0"
    ep0_key = f'{tmp_path.name}:line0:s0'
    filled_chains = [
        {
            'ids': np.asarray([0, 12, 7, 2, 3, 9, 11, 6], dtype=np.int32),
            'segs': [(2, 6, {'id': 'f0', 'invocation': '', 'index': 0,
                             'sample': np.asarray([7, 2, 3, 9, 11, 6], dtype=np.int32),
                             'weight': np.ones(6, dtype=np.float32)})],
            'imports': [], 'sources': {}, 'task': 'train_pass_1', 'round': f'filled:{ep0_key}',
            'part': 'filled', 'source_groups': ['sg_train_1'],
        },
        {
            'ids': np.asarray([0, 12, 9, 6], dtype=np.int32),
            'segs': [(2, 2, {'id': 'fh', 'invocation': '', 'index': 0,
                             'sample': np.asarray([9, 6], dtype=np.int32),
                             'weight': np.ones(2, dtype=np.float32)})],
            'imports': [], 'sources': {}, 'task': 'held_v3_task', 'round': 'filled:bad_held',
            'part': 'filled', 'source_groups': ['src_held_v3'],
        },
    ]
    filled_path.write_bytes(pickle.dumps({'chains': filled_chains, 'schema': 'natlang.sft-chains/1'}))

    out_dir = tmp_path / 'out_partial'
    renderer = _StubRenderer()
    manifest = itt.ingest_tinker_trajectories(
        recorded=[rec_path],
        out_dir=out_dir,
        held_manifest=held_v3,
        cases_pools=[cases_pool],
        use_default_pools=False,
        include_partial=True,
        min_partial_reward=0.25,
        partial_weight_mode='reward',
        partial_weight_scale=0.5,
        filter_partial_error_turns=True,
        decision_objective=False,
        filled_chains=[filled_path],
        val_fraction=0.0,
        renderer=renderer,
    )

    assert manifest['funnel']['selected_pass'] == 1
    assert manifest['funnel']['selected_partial'] == 1
    assert manifest['funnel']['dropped_partial_excluded'] == 1
    assert manifest['tokenized']['turns_partial_error_filtered'] == 1
    assert manifest['tokenized']['filled_replacement']['raw_replaced'] == 1
    assert manifest['tokenized']['filled_replacement']['filled_held_blocked'] == 1

    chains = pickle.loads((out_dir / 'chains.pkl').read_bytes())['chains']
    by_task = {c['task']: c for c in chains}
    assert set(by_task) == {'train_pass_1', 'train_partial_1'}
    # train_pass_1 was replaced by the filled student-reasoning chain
    assert by_task['train_pass_1']['round'].startswith('filled:')
    # train_partial_1 has weight = 0.4 * 0.5 = 0.2 on positive action tokens, 0.0 on masked tokens
    p_chain = by_task['train_partial_1']
    assert p_chain['round'].startswith('teacher-inkling-partial:')
    assert p_chain['tier'] == 'partial'
    assert p_chain['episode_weight'] == pytest.approx(0.2)
    seg_w = p_chain['segs'][0][2]['weight']
    pos_w = seg_w[seg_w > 0]
    assert len(pos_w) > 0
    assert np.allclose(pos_w, 0.2, atol=1e-6)


def test_dry_run_writes_nothing_and_deduplicates_with_per_task_cap(tmp_path: Path):
    held_v3 = _write_held_manifests(tmp_path)
    cases_pool = _make_cases_pool(tmp_path)

    # 3 episodes on train_pass_1: 2 exact duplicates + 1 distinct shorter + 1 distinct longer; cap=1 keeps shortest
    recorded_rows = [
        {
            'schema': 'natlang.rollout/1', 'task_id': 'train_pass_1', 'reward': 1.0, 'passed': True, 'timed_out': False,
            'turns': [
                {'messages': [{'role': 'user', 'content': 'u'}], 'tools': [], 'target': {'role': 'assistant', 'content': 'a1'}},
                {'messages': [{'role': 'user', 'content': 'u'}], 'tools': [], 'target': {'role': 'assistant', 'content': 'a2'}},
            ],
        },
        {
            'schema': 'natlang.rollout/1', 'task_id': 'train_pass_1', 'reward': 1.0, 'passed': True, 'timed_out': False,
            'turns': [
                {'messages': [{'role': 'user', 'content': 'u'}], 'tools': [], 'target': {'role': 'assistant', 'content': 'a1'}},
                {'messages': [{'role': 'user', 'content': 'u'}], 'tools': [], 'target': {'role': 'assistant', 'content': 'a2'}},
            ],
        },
        {
            'schema': 'natlang.rollout/1', 'task_id': 'train_pass_1', 'reward': 1.0, 'passed': True, 'timed_out': False,
            'turns': [
                {'messages': [{'role': 'user', 'content': 'u'}], 'tools': [], 'target': {'role': 'assistant', 'content': 'short'}},
            ],
        },
    ]
    rec_path = tmp_path / 'recorded-rollouts.jsonl'
    rec_path.write_text('\n'.join(json.dumps(r) for r in recorded_rows) + '\n')

    out_dir = tmp_path / 'should_not_exist'
    manifest = itt.ingest_tinker_trajectories(
        recorded=[rec_path],
        out_dir=out_dir,
        held_manifest=held_v3,
        cases_pools=[cases_pool],
        use_default_pools=False,
        max_per_task=1,
        dry_run=True,
        renderer=None,
    )
    assert not out_dir.exists()
    assert manifest['dry_run'] is True
    assert manifest['funnel']['dropped_exact_duplicate'] == 1
    assert manifest['funnel']['capped_pass'] == 1
    assert manifest['funnel']['selected_pass'] == 1
    assert manifest['funnel']['selected_turns'] == 1  # kept the 1-turn shorter trajectory


def test_strips_collection_only_system_suffix_and_refuses_actual_teacher_text_stubs(tmp_path: Path):
    held_v3 = _write_held_manifests(tmp_path)
    cases_pool = _make_cases_pool(tmp_path)

    sys_with_suffix = (
        'Base student system prompt.\n\n\n'
        'Explicit teacher text-Neuralese transport for this collection only:\n'
        'For a declared Neuralese<T> result...'
    )
    recorded_rows = [
        {
            'schema': 'natlang.rollout/1',
            'task_id': 'train_pass_1',
            'reward': 1.0,
            'passed': True,
            'timed_out': False,
            'turns': [
                # Clean turn with only the collection-only system suffix -> MUST render cleanly
                {
                    'messages': [{'role': 'system', 'content': sys_with_suffix}, {'role': 'user', 'content': 'ok'}],
                    'tools': [],
                    'target': {'role': 'assistant', 'content': 'clean answer'},
                },
                # Turn with actual teacher-text stub -> MUST be skipped fail-closed
                {
                    'messages': [
                        {'role': 'system', 'content': sys_with_suffix},
                        {'role': 'user', 'content': 'Here is [[teacher-text:nzt1_abc]]'},
                    ],
                    'tools': [],
                    'target': {'role': 'assistant', 'content': 'answer using stub'},
                },
            ],
        },
    ]
    rec_path = tmp_path / 'recorded-rollouts.jsonl'
    rec_path.write_text('\n'.join(json.dumps(r) for r in recorded_rows) + '\n')

    cleaned = itt.strip_teacher_text_collection_prompt([{'role': 'system', 'content': sys_with_suffix}])
    assert cleaned[0]['content'] == 'Base student system prompt.'

    manifest = itt.ingest_tinker_trajectories(
        recorded=[rec_path],
        held_manifest=held_v3,
        cases_pools=[cases_pool],
        use_default_pools=False,
        decision_objective=False,
        dry_run=True,
        renderer=_StubRenderer(),
    )
    assert manifest['tokenized']['turns_kept'] == 1
    assert manifest['tokenized']['turns_teacher_text_stub_skipped'] == 1
    assert manifest['tokenized']['turns_render_error'] == 0


def test_split_train_val_chains_full_task_and_source_group_closure():
    """Chains sharing ANY source_group (not just [0]) or sharing a task_id must never straddle train/val."""
    chains = [
        # Component A: c1 & c2 share source_groups[1]='g_shared'; c3 shares task='t1' with c1 despite different sgs[0]
        {'task': 't1', 'source_groups': ['g_a1', 'g_shared'], 'segs': []},
        {'task': 't2', 'source_groups': ['g_b1', 'g_shared'], 'segs': []},
        {'task': 't1', 'source_groups': ['g_c1'], 'segs': []},
        # Transitive bridge: c4 shares g_c1 with c3 -> must join Component A too
        {'task': 't4', 'source_groups': ['g_d1', 'g_c1'], 'segs': []},
        # Independent components so both splits are populated
        *[{'task': f'ind_{i}', 'source_groups': [f'ind_g_{i}'], 'segs': []} for i in range(30)],
    ]
    comp_a_tasks = {'t1', 't2', 't4'}
    saw_in_val = False
    saw_in_train = False
    for seed in range(25):
        train_ch, val_ch = itt.split_train_val_chains(chains, val_fraction=0.35, seed=seed)
        train_tasks = {c['task'] for c in train_ch}
        val_tasks = {c['task'] for c in val_ch}
        train_groups = {g for c in train_ch for g in (c.get('source_groups') or ())}
        val_groups = {g for c in val_ch for g in (c.get('source_groups') or ())}
        # Strictly zero task or source-group overlap across splits
        assert train_tasks.isdisjoint(val_tasks), f'seed={seed} leaked tasks {train_tasks & val_tasks}'
        assert train_groups.isdisjoint(val_groups), f'seed={seed} leaked groups {train_groups & val_groups}'
        in_train = comp_a_tasks <= train_tasks
        in_val = comp_a_tasks <= val_tasks
        assert in_train ^ in_val, f'seed={seed} split component A across train/val'
        saw_in_train = saw_in_train or in_train
        saw_in_val = saw_in_val or in_val
    assert saw_in_train and saw_in_val


def test_context_only_and_train_target_false_turns_are_skipped_cleanly(tmp_path: Path):
    """Backward-checkpoint replayed prefix turns (context_only=True or train_target=False) must never be trained."""
    held_v3 = _write_held_manifests(tmp_path)
    cases_pool = _make_cases_pool(tmp_path)

    recorded_rows = [
        {
            'schema': 'natlang.rollout/1',
            'task_id': 'train_pass_1',
            'source': 'backward_checkpoint',
            'backward_offset': 1,
            'fork_call_idx': 2,
            'reward': 1.0,
            'passed': True,
            'timed_out': False,
            'turns': [
                # Prefix turn 0: context_only=True -> MUST be skipped!
                {
                    'messages': [{'role': 'user', 'content': 'u0'}],
                    'tools': [],
                    'target': {'role': 'assistant', 'content': 'replayed_prefix_0'},
                    'context_only': True,
                },
                # Prefix turn 1: train_target=False -> MUST be skipped!
                {
                    'messages': [{'role': 'user', 'content': 'u0'}, {'role': 'assistant', 'content': 'replayed_prefix_0'}],
                    'tools': [],
                    'target': {'role': 'assistant', 'content': 'replayed_prefix_1'},
                    'train_target': False,
                },
                # Live student suffix turn 2: trainable -> MUST be kept!
                {
                    'messages': [
                        {'role': 'user', 'content': 'u0'},
                        {'role': 'assistant', 'content': 'replayed_prefix_0'},
                        {'role': 'assistant', 'content': 'replayed_prefix_1'},
                    ],
                    'tools': [],
                    'target': {'role': 'assistant', 'content': 'live student answer'},
                    'context_only': False,
                    'train_target': True,
                },
            ],
        },
        # Second backward-checkpoint episode on the same task with a different fork_call_idx (only turn 0 skipped)
        # Must NOT be deduplicated as an exact duplicate of the first episode!
        {
            'schema': 'natlang.rollout/1',
            'task_id': 'train_pass_1',
            'source': 'backward_checkpoint',
            'backward_offset': 2,
            'fork_call_idx': 1,
            'reward': 1.0,
            'passed': True,
            'timed_out': False,
            'turns': [
                {
                    'messages': [{'role': 'user', 'content': 'u0'}],
                    'tools': [],
                    'target': {'role': 'assistant', 'content': 'replayed_prefix_0'},
                    'context_only': True,
                    'train_target': False,
                },
                {
                    'messages': [{'role': 'user', 'content': 'u0'}, {'role': 'assistant', 'content': 'replayed_prefix_0'}],
                    'tools': [],
                    'target': {'role': 'assistant', 'content': 'replayed_prefix_1'},
                    'context_only': False,
                    'train_target': True,
                },
                {
                    'messages': [
                        {'role': 'user', 'content': 'u0'},
                        {'role': 'assistant', 'content': 'replayed_prefix_0'},
                        {'role': 'assistant', 'content': 'replayed_prefix_1'},
                    ],
                    'tools': [],
                    'target': {'role': 'assistant', 'content': 'live student answer'},
                    'context_only': False,
                    'train_target': True,
                },
            ],
        },
    ]
    rec_path = tmp_path / 'backward-checkpoint-episodes.jsonl'
    rec_path.write_text('\n'.join(json.dumps(r) for r in recorded_rows) + '\n', encoding='utf-8')

    out_dir = tmp_path / 'ingested'
    manifest = itt.ingest_tinker_trajectories(
        recorded=[rec_path],
        out_dir=out_dir,
        held_manifest=held_v3,
        cases_pools=[cases_pool],
        use_default_pools=False,
        decision_objective=False,
        val_fraction=0.0,
        write_sft_episodes=True,
        register=False,
        renderer=_StubRenderer(),
    )

    assert manifest['funnel']['selected_pass'] == 2
    assert manifest['raw_context_only_turns_in_selected'] == 3
    assert manifest['turns_context_only_skipped'] == 3
    assert manifest['tokenized']['turns_total'] == 6
    assert manifest['tokenized']['turns_context_only_skipped'] == 3
    assert manifest['tokenized']['turns_kept'] == 3  # 1 live turn from ep0 + 2 live turns from ep1

    chains = pickle.loads((out_dir / 'chains.pkl').read_bytes())['chains']
    total_segs = sum(len(ch['segs']) for ch in chains)
    assert total_segs == 3

    # Dry run without renderer also reports turns_context_only_skipped accurately
    dry_manifest = itt.ingest_tinker_trajectories(
        recorded=[rec_path],
        held_manifest=held_v3,
        cases_pools=[cases_pool],
        use_default_pools=False,
        decision_objective=False,
        dry_run=True,
        renderer=None,
    )
    assert dry_manifest['turns_context_only_skipped'] == 3


def test_recovers_probe_truncated_task_success_and_emits_decision_chains(tmp_path: Path, monkeypatch):
    """Verify legacy probe-truncated task_success episodes are recovered (default-on, opt-out via
    recover_probe_truncated_success=False), probe turns are stripped, genuine non-probe truncations stay rejected,
    and passing decision turns emit chain['decision'] with decision_chains > 0."""
    from natlang_neuralese.data.decision_graph import DECISION_SYSTEM_PROMPT, decision_prompt
    import sft_sources

    held_v3 = _write_held_manifests(tmp_path)
    cases_pool = _make_cases_pool(tmp_path)

    dec_msgs = [
        {'role': 'system', 'content': DECISION_SYSTEM_PROMPT},
        {'role': 'user', 'content': 'Classify this item.'},
        {'role': 'user', 'content': decision_prompt(['"yes"', '"no"'])},
    ]

    recorded_rows = [
        # Episode 1: legacy Tinker GSPO task_success falsely marked timed_out=True by prompt_logprobs=0 probes!
        {
            'schema': 'natlang.rollout/1',
            'task_id': 'train_pass_1',
            'reward': 0.0,
            'passed': False,
            'timed_out': True,
            'metadata': {'outcome': 'task_success'},
            'turns': [
                # Bogus prompt_logprobs=0 probe turns (trailing assistant message + foreign token + truncated=True)
                {
                    'messages': dec_msgs + [{'role': 'assistant', 'content': '"yes"', 'reasoning': '', 'reasoning_content': ''}],
                    'tools': [],
                    'target': {'role': 'assistant', 'content': '<|message_model|>'},
                    'truncated': True,
                    'completion_tokens': 1,
                },
                {
                    'messages': dec_msgs + [{'role': 'assistant', 'content': '"no"', 'reasoning': '', 'reasoning_content': ''}],
                    'tools': [],
                    'target': {'role': 'assistant', 'content': '<|content_model_end_sampling|>'},
                    'truncated': True,
                    'completion_tokens': 1,
                },
                # Real generated decision turn (not truncated!)
                {
                    'messages': dec_msgs,
                    'tools': [],
                    'target': {'role': 'assistant', 'content': '"yes"'},
                    'truncated': False,
                    'completion_tokens': 3,
                },
            ],
        },
        # Episode 2: genuinely truncated non-probe turn -> MUST remain dropped fail-closed!
        {
            'schema': 'natlang.rollout/1',
            'task_id': 'train_pass_2',
            'reward': 0.0,
            'passed': False,
            'timed_out': True,
            'metadata': {'outcome': 'task_success'},
            'turns': [
                {
                    'messages': dec_msgs + [{'role': 'assistant', 'content': '"yes"'}],
                    'tools': [],
                    'target': {'role': 'assistant', 'content': '<|message_model|>'},
                    'truncated': True,
                },
                {
                    'messages': dec_msgs,
                    'tools': [],
                    'target': {'role': 'assistant', 'content': '"yes"'},
                    'truncated': True,  # real turn genuinely truncated!
                },
            ],
        },
    ]
    rec_path = tmp_path / 'recorded-rollouts.jsonl'
    rec_path.write_text('\n'.join(json.dumps(r) for r in recorded_rows) + '\n', encoding='utf-8')

    # Stub render_decision cleanly on _StubRenderer so we don't need HF LFM3 tokenizer on CPU unit test
    orig_render_decision = sft_sources.render_decision

    def _stub_render_decision(renderer, turn, prompt, own=True):
        from natlang_neuralese.data.decision_graph import decision_label, decision_replies
        reps = decision_replies(turn.get('messages') or [])
        if reps is None:
            return None
        lbl = decision_label(reps, (turn.get('target') or {}).get('content', '').strip())
        if lbl is None:
            return {'error': 'reply-not-an-option'}
        return {
            'options': [np.asarray([10 + i], np.int32) for i in range(len(reps))],
            'label': int(lbl),
            'values': list(reps),
            'label_source': 'verified-trajectory',
        }

    monkeypatch.setattr(sft_sources, 'render_decision', _stub_render_decision)

    out_dir = tmp_path / 'ingested-dec'
    manifest = itt.ingest_tinker_trajectories(
        recorded=[rec_path],
        out_dir=out_dir,
        held_manifest=held_v3,
        cases_pools=[cases_pool],
        use_default_pools=False,
        decision_objective=True,
        val_fraction=0.0,
        register=False,
        renderer=_StubRenderer(),
    )
    assert manifest['funnel']['recovered_probe_truncated_pass'] == 1
    assert manifest['funnel']['selected_pass'] == 1
    assert manifest['funnel']['dropped_timed_out'] == 1  # Episode 2 genuinely truncated -> stayed dropped!
    assert manifest['turns_scoring_probe_skipped'] == 2
    assert manifest['tokenized']['turns_scoring_probe_skipped'] == 2
    assert manifest['tokenized']['turns_foreign_control_tokens_skipped'] == 0  # Probes skipped before foreign-token check!
    assert manifest['tokenized']['decision_chains'] == 1

    chains = pickle.loads((out_dir / 'chains.pkl').read_bytes())['chains']
    assert len(chains) == 1
    assert chains[0]['decision']['values'] == ['"yes"', '"no"']
    assert chains[0]['decision']['label'] == 0

    # Opt-out (--no-recover-probe-truncated-success): drops both as timed_out
    optout = itt.ingest_tinker_trajectories(
        recorded=[rec_path],
        held_manifest=held_v3,
        cases_pools=[cases_pool],
        use_default_pools=False,
        recover_probe_truncated_success=False,
        dry_run=True,
        renderer=None,
    )
    assert optout['funnel'].get('recovered_probe_truncated_pass', 0) == 0
    assert optout['funnel']['dropped_timed_out'] == 2
    assert optout['funnel'].get('selected_pass', 0) == 0

    monkeypatch.setattr(sft_sources, 'render_decision', orig_render_decision)




