"""Tests for few-support / many-query multi-item prompt meta-learning pool curation."""
from __future__ import annotations

from pathlib import Path
import sys

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (str(REPO_ROOT / 'training' / 'neuralese'), str(REPO_ROOT / 'scripts' / 'neuralese_data'), str(REPO_ROOT / 'scripts')):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import build_multi_item_meta_pool as mimp  # noqa: E402
from natlang_neuralese.tune.learned import meta_bank as MB  # noqa: E402


class _FakeTokenizer:
    eos_token_id = 2

    def encode(self, text: str, add_special_tokens: bool = True) -> list[int]:
        toks = [10 + (ord(ch) % 50) for ch in text[:400]]
        return ([1] + toks) if add_special_tokens else toks


def test_natlang_call_formatting_and_output_only_supervision():
    tok = _FakeTokenizer()
    row = mimp.build_output_only_graph_row(
        tokenizer=tok,
        tokenizer_fingerprint='fp-test',
        family_id='ni_extract_dates',
        world_id='item_0001',
        prompt_definition='Extract all ISO dates from the passage.',
        argument_input='The meeting happened on 2026-11-04 in Berlin.',
        target_output='2026-11-04',
        source_name='test-source',
        max_tokens=512,
    )
    assert row is not None
    assert row['family'] == 'ni_extract_dates'
    node = row['graph']['nodes'][0]
    ids = node['token_ids']
    weights = node['target_weights']
    assert len(ids) == len(weights)
    # Prompt tokens strictly zero-weighted; target tokens (+ EOS) strictly 1.0.
    n_target = int(sum(1 for w in weights if w == 1.0))
    assert n_target == len('2026-11-04') + 1
    assert all(w == 0.0 for w in weights[:-n_target])
    assert all(w == 1.0 for w in weights[-n_target:])


def test_select_diverse_family_items_rejects_low_target_diversity():
    # Binary constant-label task (only 2 unique targets) must be rejected when min_unique_targets=10.
    binary_items = [(f'input {i}', 'yes' if i % 2 == 0 else 'no') for i in range(100)]
    assert mimp.select_diverse_family_items(binary_items, max_items=30, min_unique_targets=10) == []

    # Diverse extraction task with 40 distinct (input, target) pairs is accepted cleanly.
    rich_items = [(f'passage {i}', f'answer_{i}') for i in range(40)]
    picked = mimp.select_diverse_family_items(rich_items, max_items=24, min_unique_targets=16)
    assert len(picked) == 24
    assert len({t for _, t in picked}) == 24
    assert len({x for x, _ in picked}) == 24


def test_asymmetric_few_support_many_query_pool_roundtrips_with_meta_bank(tmp_path: Path):
    tok = _FakeTokenizer()
    family_rows: dict[str, tuple[str, list[dict]]] = {}
    for role, prefix, n_fam, n_items in (('meta-train', 'train_fam', 4, 20), ('held', 'held_fam', 2, 26)):
        for f_idx in range(n_fam):
            fid = f'{prefix}_{f_idx}'
            rows = []
            for i in range(n_items):
                row = mimp.build_output_only_graph_row(
                    tokenizer=tok,
                    tokenizer_fingerprint='fp-test',
                    family_id=fid,
                    world_id=f'item_{i:04d}',
                    prompt_definition=f'Transform argument for family {fid}.',
                    argument_input=f'argument payload {fid} item {i}',
                    target_output=f'result_{fid}_{i}',
                    source_name='unit-test',
                )
                assert row is not None
                rows.append(row)
            family_rows[fid] = (role, rows)

    pool = mimp.assemble_asymmetric_meta_pool(
        family_rows,
        support_worlds=3,
        query_worlds=12,
        dev_worlds=12,
        confirm_worlds=8,
        seed=7,
    )
    receipt = MB.write_pool(pool, tmp_path / 'pool')
    assert receipt['meta-train'] == 4
    assert receipt['held'] == 2
    loaded = MB.read_pool(tmp_path / 'pool')
    assert loaded['worlds'] == {'support': 3, 'query': 12, 'dev': 12, 'confirmation': 8}
    # Verify held family has exact 3 train (support), 12 dev, >=8 confirmation worlds.
    held_fam = loaded['families']['held_fam_0']
    splits = [w['split'] for w in held_fam['worlds']]
    assert splits.count('train') == 3
    assert splits.count('dev') == 12
    assert splits.count('confirmation') >= 8


def test_inverse_grouping_composes_several_tasks_into_one_lambda_and_handles_batch_encoding():
    class _DictChatTokenizer(_FakeTokenizer):
        def apply_chat_template(self, messages, tokenize=True, add_generation_prompt=True):
            return {'input_ids': [1, 11, 12, 13], 'attention_mask': [1, 1, 1, 1]}

    row = mimp.build_output_only_graph_row(
        tokenizer=_DictChatTokenizer(),
        tokenizer_fingerprint='fp-dict',
        family_id='composite_qa',
        world_id='item_0000',
        prompt_definition='Composite QA module.',
        argument_input='Question 1',
        target_output='Answer 1',
        source_name='unit-test',
    )
    assert row is not None
    assert row['graph']['nodes'][0]['token_ids'][:4] == [1, 11, 12, 13]

    single_tasks = [
        {
            'family_id': f'ni_extraction_task_{i}',
            'role': 'meta-train',
            'definition': f'Extract entity type {i} from passage.',
            'items': [(f'text_{i}_{j}', f'ent_{i}_{j}') for j in range(6)],
        }
        for i in range(5)
    ]
    composites = mimp.group_individual_tasks_into_composite_lambdas(
        single_tasks,
        tasks_per_lambda=5,
        items_per_subtask=5,
        seed=0,
    )
    assert len(composites) == 1
    comp = composites[0]
    assert comp['family_id'].startswith('composite_extraction_me_')
    assert len(comp['items']) == 25
    assert '[Subtask: ni_extraction_task_' in comp['items'][0][0]

