"""CPU unit tests for the System-1 Decision data pipeline and LiquidAI/d1-2B transfer/distillation.

Covers:
  - Dataset row parsers matching verified live HF schemas & local Natlang formats:
    TypeSafe `/v1/systemone`, `ZefanCai/Open-Jev`, `fastino/fast-decisions`,
    `jgeuter/OpenDecisions`, `tasksource/tasksource-jev-typed-decisions`,
    local Natlang `grpo-pool` finite-return tasks & trajectories, and
    external-only `LocalLLaMA/typed-decisions`.
  - Anti-leakage guards: `held-v3` (+ `also_excludes` + `source_groups` siblings),
    refusal of `LocalLLaMA/typed-decisions` in training, refusal of
    `tasksource/procedural-typed-decisions`, deduplication, and disjoint
    `train`/`cal`/`val` splitting.
  - `LiquidAI/d1-2B` SVD weight-diff warm-start (`svd_lora_from_weight_diff`):
    exact low-rank reconstruction (`< 1e-5`), prefix alignment
    (`model.language_model.layers...` / `language_model.model.layers...` vs
    `model.layers...`), vision-tower exclusion, variance explained, and
    shape-mismatch safety.
  - Soft-probability teacher distillation + offline HF / `llama-server` teacher
    scoring + final-layer hidden-state feature distillation
    (`hidden_distillation_loss` and compact FP16/BF16 `teacher_hidden_b64`),
    verifying loss decreases and gradients stay finite on CPU.
"""
from __future__ import annotations

import hashlib
import json
import math
import random
import sys
from pathlib import Path

import numpy as np
import pytest
import torch
import torch.nn as nn

REPO = Path(__file__).resolve().parents[2]
for _p in (str(REPO / 'training' / 'neuralese'), str(REPO / 'scripts' / 'neuralese_data')):
    if _p not in sys.path:
        sys.path.insert(0, _p)


# --------------------------------------------------------------------------- 1. Dataset Row Parsers


def test_parse_all_verified_dataset_schemas():
    import prepare_decision_data as pdd

    # (a) Generic TypeSafe /v1/systemone (choice + score + noul in one multi-question record)
    sys1_row = {
        'id': 'sys1-42',
        'state': {'ticket': 'Charged twice on invoice #901', 'vip': True},
        'questions': {
            'route': {
                'type': 'choice',
                'instructions': 'Which queue should own this ticket?',
                'criteria': {'billing': 'Charges & refunds', 'support': 'General help'},
            },
            'urgency': {
                'type': 'score',
                'instructions': 'Rate urgency 0..2',
                'criteria': ['Low', 'Medium', 'High'],
            },
            'escalate': {
                'type': 'noul',
                'instructions': 'Should a manager review immediately?',
            },
        },
        'answers': {
            'route': {'label': 'billing', 'probabilities': {'billing': 0.9, 'support': 0.1}},
            'urgency': {'label': 2, 'probabilities': {'0': 0.05, '1': 0.25, '2': 0.70}},
            'escalate': {'noul': 0.82},
        },
    }
    parsed_sys1 = {r['id']: r for r in pdd.parse_systemone_row(sys1_row)}
    assert set(parsed_sys1.keys()) == {'sys1-42:route', 'sys1-42:urgency', 'sys1-42:escalate'}
    assert parsed_sys1['sys1-42:route']['question_type'] == 'choice'
    assert parsed_sys1['sys1-42:route']['label'] == 0
    assert parsed_sys1['sys1-42:route']['probabilities'] == pytest.approx([0.9, 0.1])
    assert parsed_sys1['sys1-42:urgency']['question_type'] == 'score'
    assert parsed_sys1['sys1-42:urgency']['label'] == 2
    assert parsed_sys1['sys1-42:urgency']['option_count'] == 3
    assert parsed_sys1['sys1-42:escalate']['question_type'] == 'noul'
    assert parsed_sys1['sys1-42:escalate']['options'] == ['no', 'yes']
    assert parsed_sys1['sys1-42:escalate']['label'] == 1
    assert parsed_sys1['sys1-42:escalate']['probabilities'] == pytest.approx([0.18, 0.82])

    # (b) ZefanCai/Open-Jev (choice, score, noul with JSON-encoded state_json)
    open_jev_choice = {
        'id': 'customer-control-v1:42:1:category',
        'group_id': 'customer-control-v1:42:1',
        'split': 'train',
        'source': 'customer-control-v1',
        'kind': 'choice',
        'question': 'Determine the broad category.',
        'options': ['account: Login', 'billing: Charges'],
        'target': [1.0, 0.0],
        'state_json': json.dumps('Customer: I cannot sign in after changing my email.'),
    }
    open_jev_noul = {
        'id': 'customer-control-v1:42:1:repro',
        'group_id': 'customer-control-v1:42:1',
        'split': 'calibration',
        'source': 'customer-control-v1',
        'kind': 'noul',
        'question': 'Are reproducible steps provided?',
        'options': ['no', 'yes'],
        'target': [0.85, 0.15],
        'state_json': json.dumps('Customer: It crashed.'),
    }
    r_oj1 = pdd.parse_open_jev_row(open_jev_choice)[0]
    assert r_oj1['source'] == 'open-jev:customer-control-v1'
    assert r_oj1['question_type'] == 'choice'
    assert r_oj1['label'] == 0
    assert r_oj1['probabilities'] == pytest.approx([1.0, 0.0])
    assert 'cannot sign in' in r_oj1['messages'][-1]['content']
    r_oj2 = pdd.parse_open_jev_row(open_jev_noul)[0]
    assert r_oj2['question_type'] == 'noul'
    assert r_oj2['label'] == 0
    assert r_oj2['probabilities'] == pytest.approx([0.85, 0.15])
    assert r_oj2['upstream_split'] == 'calibration'

    # (c) fastino/fast-decisions (single-label choice + multi-label expansion into noul)
    fast_row = {
        'input': 'A family drama series about two kids in a coastal town.',
        'output': {
            'classifications': [
                {'task': 'format', 'true_label': ['series'], 'labels': ['film', 'series'], 'multi_label': False},
                {'task': 'genres', 'true_label': ['kids', 'drama'], 'labels': ['comedy', 'drama', 'kids'], 'multi_label': True},
            ]
        },
    }
    r_fast = pdd.parse_fast_decisions_row(fast_row, config='screen_tags', row_index=7)
    assert len(r_fast) == 4  # 1 single-label + 3 binary multi-label tags
    assert r_fast[0]['question_type'] == 'choice'
    assert r_fast[0]['options'] == ['film', 'series']
    assert r_fast[0]['label'] == 1
    by_id = {r['id']: r for r in r_fast[1:]}
    assert by_id['fast-decisions:screen_tags:7:genres:comedy']['question_type'] == 'noul'
    assert by_id['fast-decisions:screen_tags:7:genres:comedy']['label'] == 0
    assert by_id['fast-decisions:screen_tags:7:genres:drama']['label'] == 1
    assert by_id['fast-decisions:screen_tags:7:genres:kids']['label'] == 1

    # (d) jgeuter/OpenDecisions (with criteria & panel.mean soft probs)
    od_row = {
        'id': 'jb16-llm_router-9a24706d03',
        'family': 'llm_router',
        'state': 'Turn these expense lines into a JSON list.',
        'question': {
            'type': 'choice',
            'instructions': 'Classify the task type.',
            'criteria': {'chitchat': 'Small talk.', 'extraction_json': 'Structured extraction.'},
        },
        'labels': ['chitchat', 'extraction_json'],
        'expected': 'extraction_json',
        'group': None,
        'panel': {'mean': [0.02, 0.98], 'status': 'unanimous'},
        'target_probs': None,
    }
    r_od = pdd.parse_open_decisions_row(od_row)[0]
    assert r_od['source'] == 'open-decisions:llm_router'
    assert r_od['label'] == 1
    assert r_od['probabilities'] == pytest.approx([0.02, 0.98])
    assert r_od['options'] == ['chitchat: Small talk.', 'extraction_json: Structured extraction.']

    # (e) tasksource/tasksource-jev-typed-decisions (score + empty-options 1-element noul)
    ts_score = {
        'id': 'AES2:train:10',
        'state': 'Student essay text...',
        'kind': 'score',
        'question': 'What holistic score?',
        'options': ['1 out of 6', '2 out of 6', '3 out of 6'],
        'target': [0.0, 0.0, 1.0],
        'source': 'AES2-essay-scoring',
        'group_id': 'AES2:train:10',
        'split': 'train',
    }
    ts_noul = {
        'id': 'AdjectiveScaleProbe:train:76:noul',
        'state': 'text_A: hot. text_B: cold.',
        'kind': 'noul',
        'question': 'Is "entailment" the correct answer?',
        'options': [],
        'target': [1.0],
        'source': 'AdjectiveScaleProbe-nli',
        'group_id': 'AdjectiveScaleProbe:train:76',
        'split': 'train',
    }
    r_ts_s = pdd.parse_tasksource_jev_row(ts_score)[0]
    assert r_ts_s['question_type'] == 'score'
    assert r_ts_s['label'] == 2
    assert r_ts_s['option_count'] == 3
    r_ts_n = pdd.parse_tasksource_jev_row(ts_noul)[0]
    assert r_ts_n['question_type'] == 'noul'
    assert r_ts_n['options'] == ['no', 'yes']
    assert r_ts_n['label'] == 1
    assert r_ts_n['probabilities'] == pytest.approx([0.0, 1.0])

    # (f) Local Natlang grpo-pool finite-return tasks (boolean + string literal union)
    nl_union = {
        'id': 'ext:bgkit:scan:1',
        'source': 'external-rl:bgkit',
        'split_group': 'pubmedqa:1',
        'semantics': {
            'root': 'decide.nl',
            'files': {'decide.nl': '---\nargs:\n  q: string\nreturns: "\\"yes\\" | \\"no\\" | \\"maybe\\""\n---\nAnswer the question.'},
            'inputs': {'q': 'Does X help Y?'},
            'expected': 'maybe',
            'oracle': 'exact',
        },
    }
    nl_bool = {
        'id': 'ext:databench:bool:2',
        'source': 'external-rl:databench',
        'split_group': 'databench:2',
        'semantics': {
            'root': 'check.nl',
            'files': {'check.nl': '---\nargs:\n  x: number\nreturns: boolean\n---\nIs x positive?'},
            'inputs': {'x': 5},
            'expected': True,
            'oracle': 'exact',
        },
    }
    nl_open = {
        'id': 'ext:open:3',
        'semantics': {
            'root': 'free.nl',
            'files': {'free.nl': '---\nreturns: string\n---\nSummarize.'},
            'inputs': {},
            'expected': 'summary',
        },
    }
    r_nl_u = pdd.parse_natlang_local_row(nl_union)[0]
    assert r_nl_u['question_type'] == 'choice'
    assert r_nl_u['options'] == ['yes', 'no', 'maybe']
    assert r_nl_u['label'] == 2
    r_nl_b = pdd.parse_natlang_local_row(nl_bool)[0]
    assert r_nl_b['question_type'] == 'noul'
    assert r_nl_b['options'] == ['false', 'true']
    assert r_nl_b['label'] == 1
    assert pdd.parse_natlang_local_row(nl_open) == []  # non-finite return type skipped


# --------------------------------------------------------------------------- 2. Anti-Leakage, Dedup & Splits


def test_external_eval_refusal_procedural_block_and_export(tmp_path):
    import prepare_decision_data as pdd

    # Procedural dataset blocked everywhere
    with pytest.raises(ValueError, match='forbidden'):
        pdd.check_dataset_allowed('tasksource/procedural-typed-decisions', for_training=True)
    with pytest.raises(ValueError, match='forbidden'):
        pdd.check_dataset_allowed('tasksource/procedural-typed-decisions', for_training=False)

    # LocalLLaMA/typed-decisions blocked from training, allowed only in external eval export
    with pytest.raises(ValueError, match='external-only'):
        pdd.check_dataset_allowed('LocalLLaMA/typed-decisions', for_training=True)
    pdd.check_dataset_allowed('LocalLLaMA/typed-decisions', for_training=False)

    ll_row = {
        'id': 'agent_trace_observability_000000',
        'workflow': 'agent_trace_observability',
        'split': 'test',
        'state': json.dumps({'task': 'Rotate expired TLS cert'}),
        'questions': json.dumps({
            'action': {
                'type': 'choice',
                'instructions': 'What should the system do?',
                'criteria': {'continue': 'Proceed.', 'stop': 'Halt.'},
            },
            'needs_review': {
                'type': 'noul',
                'instructions': 'Requires human review.',
                'criteria': {'false': 'No.', 'true': 'Yes.'},
            },
        }),
        'gold': json.dumps({
            'action': {'type': 'choice', 'label': 'continue', 'probabilities': {'continue': 0.75, 'stop': 0.25}},
            'needs_review': {'type': 'noul', 'label': 'false', 'noul': 0.2, 'probabilities': {'false': 0.8, 'true': 0.2}},
        }),
        'factors': json.dumps({}),
        'label_agreement': json.dumps({}),
        'n_questions': 2,
    }

    # Refused by direct parser & auto dispatcher for training
    with pytest.raises(ValueError, match='external-only'):
        pdd.parse_localllama_typed_decisions_row(ll_row, allow_external_eval=False)
    with pytest.raises(ValueError, match='external-only'):
        pdd.parse_decision_row(ll_row, adapter='auto', allow_external_eval=False)

    # Refused when passed as a local file to prepare_training_splits
    ll_jsonl = tmp_path / 'raw_ll.jsonl'
    ll_jsonl.write_text(json.dumps(ll_row) + '\n', encoding='utf-8')
    with pytest.raises(ValueError, match='External-only'):
        pdd.prepare_training_splits(
            out_dir=tmp_path / 'train_out',
            local_inputs=[('auto', str(ll_jsonl))],
            use_registry=False,
        )

    # Refused if external export tries to write train.jsonl
    with pytest.raises(ValueError, match='train.jsonl'):
        pdd.export_external_eval(out_file=tmp_path / 'train.jsonl', local_jsonl=ll_jsonl)

    # Succeeds cleanly when writing to external_eval.jsonl
    ext_out = tmp_path / 'external_eval.jsonl'
    res = pdd.export_external_eval(out_file=ext_out, local_jsonl=ll_jsonl)
    assert res['rows'] == 2
    assert not (tmp_path / 'train.jsonl').exists()
    exported = [json.loads(line) for line in ext_out.read_text(encoding='utf-8').splitlines() if line.strip()]
    assert len(exported) == 2
    assert all(r['source'].startswith('external-eval:localllama-typed-decisions:') for r in exported)


def test_held_v3_exclusion_guard_blocks_held_ids_siblings_and_predecessor(tmp_path):
    import prepare_decision_data as pdd

    # Create a synthetic held-v2 predecessor manifest + held-v3 manifest with also_excludes & cases source_groups
    pool_rows = [
        {'id': 'task-held-v3', 'split_group': 'sg-v3', 'source_groups': ['src-v3']},
        {'id': 'task-v3-split-sibling', 'split_group': 'sg-v3', 'source_groups': ['src-other']},
        {'id': 'task-v3-source-sibling', 'split_group': 'sg-clean-a', 'source_groups': ['src-v3-case']},
        {'id': 'task-held-v2', 'split_group': 'sg-v2', 'source_groups': ['src-v2']},
        {'id': 'task-v2-sibling', 'split_group': 'sg-v2', 'source_groups': ['src-other2']},
        {'id': 'task-clean-train', 'split_group': 'sg-train', 'source_groups': ['src-train']},
    ]
    pool_path = tmp_path / 'pool.jsonl'
    pool_path.write_text('\n'.join(json.dumps(r) for r in pool_rows) + '\n', encoding='utf-8')
    pool_sha = hashlib.sha256(pool_path.read_bytes()).hexdigest()

    v2_manifest_path = tmp_path / 'held_v2.json'
    v2_manifest = {
        'pool': {'path': str(pool_path), 'sha256': pool_sha},
        'tasks': [{'id': 'task-held-v2'}],
        'excluded_split_groups': ['sg-v2'],
    }
    v2_manifest_path.write_text(json.dumps(v2_manifest), encoding='utf-8')
    v2_sha = hashlib.sha256(v2_manifest_path.read_bytes()).hexdigest()

    v3_cases_path = tmp_path / 'held_v3_cases.jsonl'
    v3_cases_path.write_text(
        json.dumps({'id': 'task-held-v3', 'split_group': 'sg-v3', 'source_groups': ['src-v3-case']}) + '\n',
        encoding='utf-8',
    )
    v3_manifest_path = tmp_path / 'held_v3.json'
    v3_manifest = {
        'pool': {'path': str(pool_path), 'sha256': pool_sha},
        'cases': {'path': 'held_v3_cases.jsonl'},
        'tasks': [{'id': 'task-held-v3'}],
        'excluded_split_groups': ['sg-v3'],
        'also_excludes': [{'path': str(v2_manifest_path), 'sha256': v2_sha}],
    }
    v3_manifest_path.write_text(json.dumps(v3_manifest), encoding='utf-8')

    kept, excluded = pdd.filter_held_excluded_local_rows(
        pool_rows, held_manifest=v3_manifest_path, use_registry=False,
    )
    assert [r['id'] for r in kept] == ['task-clean-train']
    assert excluded == frozenset({
        'task-held-v3',
        'task-v3-split-sibling',
        'task-v3-source-sibling',
        'task-held-v2',
        'task-v2-sibling',
    })


def test_dedup_and_disjoint_train_cal_val_splits(tmp_path):
    import prepare_decision_data as pdd

    rows = []
    for i in range(20):
        rows.append(pdd.make_decision_row(
            row_id=f'item-{i}',
            source='synthetic-test',
            question_type='choice',
            messages=[{'role': 'user', 'content': f'State {i}\nQuestion: choose class'}],
            options=['alpha', 'beta', 'gamma'],
            label=i % 3,
            group_id=f'grp-{i}',
            upstream_split='calibration' if i in (0, 1) else None,
        ))
    # Add whitespace/case duplicate of item-5
    rows.append(pdd.make_decision_row(
        row_id='item-5-dup',
        source='synthetic-test',
        question_type='choice',
        messages=[{'role': 'user', 'content': '  state   5   question: choose CLASS '}],
        options=['ALPHA', ' beta ', 'gamma'],
        label=2,
        group_id='grp-dup',
    ))

    unique, dups = pdd.deduplicate_rows(rows)
    assert dups == 1
    assert len(unique) == 20

    train, cal, val = pdd.split_decision_rows(unique, cal_fraction=0.15, val_fraction=0.15, seed=7)
    assert len(train) + len(cal) + len(val) == 20
    assert len(train) > 0 and len(cal) >= 2 and len(val) >= 1

    # Upstream calibration rows must stay in cal and NEVER leak into train
    cal_ids = {r['id'] for r in cal}
    train_ids = {r['id'] for r in train}
    val_ids = {r['id'] for r in val}
    assert {'item-0', 'item-1'}.issubset(cal_ids)
    assert not (train_ids & cal_ids)
    assert not (train_ids & val_ids)
    assert not (cal_ids & val_ids)

    train_keys = {pdd.dedup_key(r) for r in train}
    cal_keys = {pdd.dedup_key(r) for r in cal}
    val_keys = {pdd.dedup_key(r) for r in val}
    assert not (train_keys & cal_keys)
    assert not (train_keys & val_keys)
    assert not (cal_keys & val_keys)


# --------------------------------------------------------------------------- 3. SVD Weight-Diff Warm-Start


def test_svd_lora_from_weight_diff_exact_low_rank_prefix_alignment_and_mismatch_safety():
    import train_decision_head as tdh

    gen = torch.Generator().manual_seed(2026)
    out_f, in_f = 64, 48
    true_rank = 6
    lora_rank = 8
    lora_alpha = 16.0  # non-trivial scale = alpha / rank = 2.0

    w_base_q = torch.randn(out_f, in_f, generator=gen, dtype=torch.float32)
    delta_q_true = torch.randn(out_f, true_rank, generator=gen) @ torch.randn(true_rank, in_f, generator=gen)
    w_d1_q = w_base_q + delta_q_true

    w_base_in = torch.randn(32, 24, generator=gen, dtype=torch.float32)
    delta_in_true = torch.randn(32, 24, generator=gen)  # full-rank diff to check variance explained < 1
    w_d1_in = w_base_in + delta_in_true

    # Simulate exact LiquidAI/d1-2B multimodal prefix (`model.language_model.layers...`),
    # alternate VLM prefix (`language_model.model.layers...`), vision tower distractor,
    # and a shape-mismatching tensor.
    base_sd = {
        'model.layers.2.self_attn.q_proj.weight': w_base_q,
        'model.layers.0.conv.in_proj.weight': w_base_in,
        'model.layers.2.self_attn.o_proj.weight': torch.randn(32, 32, generator=gen),
    }
    d1_sd = {
        'model.language_model.layers.2.self_attn.q_proj.weight': w_d1_q,
        'language_model.model.layers.0.conv.in_proj.weight': w_d1_in,
        'model.vision_tower.layers.0.conv.in_proj.weight': torch.randn(16, 12, generator=gen),  # must be ignored!
        'model.language_model.layers.2.self_attn.o_proj.weight': torch.randn(16, 32, generator=gen),  # shape mismatch
    }

    target_modules = [
        'model.layers.2.self_attn.q_proj.weight',
        'model.layers.0.conv.in_proj.weight',
        'model.layers.2.self_attn.o_proj.weight',
    ]
    factors, report = tdh.svd_lora_from_weight_diff(
        base_sd, d1_sd, target_modules, rank=lora_rank, alpha=lora_alpha,
    )

    assert report['matched'] == 2
    assert 'model.layers.2.self_attn.o_proj.weight' in report['shape_mismatches']
    assert 'model.layers.2.self_attn.o_proj.weight' not in factors

    # Exact low-rank reconstruction error < 1e-5 when true diff rank (6) <= lora_rank (8)
    a_q, b_q = factors['model.layers.2.self_attn.q_proj.weight']
    assert a_q.shape == (lora_rank, in_f) and a_q.dtype == torch.float32
    assert b_q.shape == (out_f, lora_rank) and b_q.dtype == torch.float32
    recon_q = (b_q @ a_q) * (lora_alpha / lora_rank)
    err_q = float((recon_q - delta_q_true).abs().max().item())
    assert err_q < 1e-5
    assert report['per_module']['model.layers.2.self_attn.q_proj.weight']['fro_ratio'] == pytest.approx(1.0, abs=1e-5)

    # Full-rank diff: variance explained strictly in (0, 1) and matches ||Delta_r||_F / ||Delta||_F
    a_in, b_in = factors['model.layers.0.conv.in_proj.weight']
    recon_in = (b_in @ a_in) * (lora_alpha / lora_rank)
    expected_fro_ratio = float(recon_in.norm() / delta_in_true.norm())
    mod_in = report['per_module']['model.layers.0.conv.in_proj.weight']
    assert 0.0 < mod_in['fro_ratio'] < 1.0
    assert mod_in['fro_ratio'] == pytest.approx(expected_fro_ratio, abs=1e-5)
    assert 0.0 < report['global_fro_ratio'] <= 1.0


# --------------------------------------------------------------------------- 4. Teacher Scoring, Soft Blending & Hidden Distillation


class _TinyDecisionModel(nn.Module):
    """Tiny CPU causal model with embedding, linear layer, and tied/untied lm_head."""

    def __init__(self, vocab: int = 64, dim: int = 32, seed: int = 7):
        super().__init__()
        torch.manual_seed(seed)
        self.embed = nn.Embedding(vocab, dim)
        self.proj = nn.Linear(dim, dim, bias=False)
        self.lm_head = nn.Linear(dim, vocab, bias=False)

    def forward_hidden(self, ids: torch.Tensor, lengths: list[int] | None = None) -> torch.Tensor:
        if lengths is None:
            lengths = [int(ids.numel())]
        chunks = []
        offset = 0
        for length in lengths:
            x = self.embed(ids[offset:offset + length])
            denom = torch.arange(1, length + 1, device=x.device, dtype=x.dtype).unsqueeze(-1)
            h = torch.tanh(self.proj(torch.cumsum(x, dim=0) / denom))
            chunks.append(h)
            offset += length
        return torch.cat(chunks, dim=0)

    def forward(self, input_ids: torch.Tensor, output_hidden_states: bool = False, use_cache: bool = False):
        h = self.forward_hidden(input_ids[0]).unsqueeze(0)
        logits = self.lm_head(h)
        out = {'logits': logits}
        if output_hidden_states:
            out['hidden_states'] = (h,)
        return out


class _MinimalChatTokenizer:
    unk_token_id = 0

    def __init__(self):
        codes = [chr(ord('A') + i) for i in range(26)]
        self._code_ids = {c: i + 1 for i, c in enumerate(codes)}

    def apply_chat_template(self, messages, tokenize=False, add_generation_prompt=True):
        return ' | '.join(f"{m['role']}:{m['content']}" for m in messages)

    def encode(self, text: str, add_special_tokens: bool = False) -> list[int]:
        if text in self._code_ids:
            return [self._code_ids[text]]
        # Deterministic 8-token signature derived from full text hash inside vocab [27..61]
        digest = hashlib.sha256(text.encode('utf-8')).digest()
        return [27 + (b % 35) for b in digest[:8]]


def test_offline_teacher_scoring_hf_and_llama_server_and_hidden_codec():
    import score_decision_teacher as sdt
    import train_decision_head as tdh

    tok = _MinimalChatTokenizer()
    teacher_model = _TinyDecisionModel(vocab=64, dim=32, seed=11)
    rows = [
        {
            'id': 'r1',
            'source': 'unit',
            'question_type': 'choice',
            'messages': [{'role': 'user', 'content': 'Ticket about double charge.'}],
            'options': ['billing', 'account', 'bug'],
            'label': 0,
            'option_count': 3,
        },
        {
            'id': 'r2',
            'source': 'unit',
            'question_type': 'noul',
            'messages': [{'role': 'user', 'content': 'Does it include repro steps?'}],
            'options': ['no', 'yes'],
            'label': 1,
            'option_count': 2,
        },
    ]

    # HF backend with compact FP16 hidden saving
    scored_hf = sdt.score_rows_with_hf_teacher(
        rows, teacher_model, tok, temperature=1.2, save_hidden=True, hidden_dtype='float16', teacher_model='LiquidAI/d1-2B',
    )
    assert len(scored_hf) == 2
    for row, orig in zip(scored_hf, rows):
        assert len(row['teacher_probabilities']) == len(orig['options'])
        assert sum(row['teacher_probabilities']) == pytest.approx(1.0, abs=1e-6)
        assert 'teacher_hidden_b64' in row
        h = sdt.extract_row_teacher_hidden(row, expected_dim=32)
        assert h is not None and h.shape == (32,) and h.dtype == torch.float32
        assert torch.isfinite(h).all()

    # BF16 codec round-trip
    vec = torch.randn(32, dtype=torch.float32)
    b64_bf16 = sdt.encode_hidden_b64(vec, dtype='bfloat16')
    dec_bf16 = sdt.decode_hidden_b64(b64_bf16, dtype='bfloat16', expected_dim=32)
    torch.testing.assert_close(dec_bf16, vec.to(torch.bfloat16).float(), atol=0.0, rtol=0.0)

    # Mocked llama-server backend
    def _fake_post(_url, _body):
        return {
            'choices': [{
                'logprobs': {
                    'content': [{
                        'top_logprobs': [
                            {'token': 'A', 'logprob': -0.2},
                            {'token': 'B', 'logprob': -1.5},
                            {'token': 'C', 'logprob': -2.8},
                        ]
                    }]
                }
            }]
        }

    scored_srv = sdt.score_rows_with_llama_server(rows[:1], 'http://127.0.0.1:8080', request_fn=_fake_post)
    probs_srv = scored_srv[0]['teacher_probabilities']
    assert len(probs_srv) == 3
    assert sum(probs_srv) == pytest.approx(1.0, abs=1e-6)
    assert probs_srv[0] > probs_srv[1] > probs_srv[2]


def test_hidden_distillation_loss_drives_student_toward_teacher_and_stays_finite():
    import train_decision_head as tdh

    torch.manual_seed(123)
    h_teacher = torch.randn(64, dtype=torch.float32) * 2.0
    h_student = nn.Parameter(torch.randn(64, dtype=torch.float32) * 0.5)
    opt = torch.optim.Adam([h_student], lr=0.1)

    loss_0 = float(tdh.hidden_distillation_loss(h_student, h_teacher).item())
    for _ in range(80):
        opt.zero_grad()
        loss = tdh.hidden_distillation_loss(h_student, h_teacher)
        assert torch.isfinite(loss)
        loss.backward()
        assert torch.isfinite(h_student.grad).all()
        opt.step()
    loss_final = float(tdh.hidden_distillation_loss(h_student, h_teacher).item())
    assert loss_final < loss_0 * 0.05
    cos = float(torch.nn.functional.cosine_similarity(h_student.detach().unsqueeze(0), h_teacher.unsqueeze(0)).item())
    assert cos > 0.99

    # Zero-vector numerical stability check
    zero_loss = tdh.hidden_distillation_loss(torch.zeros(16, requires_grad=True), torch.ones(16))
    assert torch.isfinite(zero_loss)
    zero_loss.backward()


def test_soft_blended_and_hidden_distillation_training_step_on_cpu():
    import exp0_sft
    import score_decision_teacher as sdt
    import train_decision_head as tdh
    from natlang_neuralese.common.decision_objective import decision_loss, decision_metrics

    # 1. Verify ground-truth label is preserved for hinge margin & accuracy even when teacher disagrees at alpha > 0.5
    blended = tdh.blend_decision_target(hard_label=0, num_options=3, teacher_probs=[0.1, 0.8, 0.1], alpha=0.7)
    assert blended == pytest.approx([0.37, 0.56, 0.07], abs=1e-6)
    scores = torch.tensor([2.5, 0.5, -1.0], dtype=torch.float32)
    m_with_label = decision_metrics(scores, blended, label=0)
    assert m_with_label['correct'] == 1
    assert m_with_label['margin'] == pytest.approx(2.0, abs=1e-6)
    # Hinge margin with label=0 is relu(2.0 - 2.0) = 0, whereas wrong argmax (1) would have positive hinge penalty
    l_gt = decision_loss(scores, rule='logLoss', probabilities=blended, margin_weight=0.5, margin_target=2.0, label=0)
    l_no_margin = decision_loss(scores, rule='logLoss', probabilities=blended, margin_weight=0.0, label=0)
    torch.testing.assert_close(l_gt, l_no_margin, atol=1e-6, rtol=1e-6)

    # 2. Full CPU training loop with soft teacher probabilities + compact FP16 teacher hidden state
    tok = _MinimalChatTokenizer()
    alphabet = tdh.build_label_alphabet(tok, max_options=26)
    teacher = _TinyDecisionModel(vocab=64, dim=32, seed=41)
    student = _TinyDecisionModel(vocab=64, dim=32, seed=77)
    forward = lambda m, ids, lengths=None: m.forward_hidden(ids, lengths)

    base_rows = [
        {
            'id': f'ex-{i}',
            'source': 'unit',
            'question_type': 'choice',
            'messages': [{'role': 'user', 'content': f'Example state number {i} for routing.'}],
            'options': ['billing', 'refund', 'spam'],
            'label': i % 3,
            'option_count': 3,
        }
        for i in range(4)
    ]
    distilled_rows = sdt.score_rows_with_hf_teacher(
        base_rows, teacher, tok, save_hidden=True, hidden_dtype='float16',
    )

    opt = torch.optim.Adam(student.parameters(), lr=5e-2)
    rng = random.Random(9)
    losses: list[float] = []
    hidden_losses: list[float] = []
    for _step in range(20):
        chains = [
            tdh._row_to_label_chain(
                r, tok, alphabet, rng=rng, permute=False,
                teacher_distill_alpha=0.5, include_teacher_hidden=True,
            )
            for r in distilled_rows
        ]
        opt.zero_grad(set_to_none=True)
        total, _computed, report = exp0_sft.decision_backward(
            student, forward, chains, float(len(chains)),
            pack_tokens=512, activation_gb=0.0, fast=True,
            margin_weight=0.25, margin_target=2.0, brier_weight=0.10,
            hidden_distill_weight=0.5, single_pass=True,
        )
        assert math.isfinite(total)
        assert report['decisions'] == 4
        assert report['hidden_count'] == 4
        assert math.isfinite(report['hidden_loss'])
        for p in student.parameters():
            assert p.grad is not None and torch.isfinite(p.grad).all()
        opt.step()
        losses.append(total / len(chains))
        hidden_losses.append(report['hidden_loss'] / report['hidden_count'])

    assert losses[-1] < losses[0] * 0.6
    assert hidden_losses[-1] < hidden_losses[0] * 0.25


def test_apply_svd_lora_init_and_cli_flags():
    import train_decision_head as tdh
    from natlang_neuralese.train.lfm3_learner import AdapterSpec, LayerAdapterBundle, LinearFactorLeaf

    gen = torch.Generator().manual_seed(55)
    out_f, in_f, r = 16, 12, 4
    w_base = torch.randn(out_f, in_f, generator=gen)
    delta = torch.randn(out_f, 3, generator=gen) @ torch.randn(3, in_f, generator=gen)
    w_d1 = w_base + delta

    class _StubLearner:
        spec = AdapterSpec.for_rl(rank=r, alpha=8.0, trainable_rows=False)
        target_map = {'model.layers.0.self_attn.q_proj.weight': (0, 'attn', 'q_proj')}
        bundles = (
            LayerAdapterBundle(
                layer_idx=0,
                layer_kind='attn',
                q_proj=LinearFactorLeaf(
                    a=torch.zeros((r, in_f), dtype=torch.float32, requires_grad=True),
                    b=torch.zeros((out_f, r), dtype=torch.float32, requires_grad=True),
                    scale=8.0 / r,
                ),
            ),
        )

    learner = _StubLearner()
    rep = tdh.apply_svd_lora_init(
        learner,
        {'model.layers.0.self_attn.q_proj.weight': w_base},
        {'model.language_model.layers.0.self_attn.q_proj.weight': w_d1},
    )
    assert rep['applied_to_learner'] == 1
    leaf = learner.bundles[0].q_proj
    recon = (leaf.b.detach() @ leaf.a.detach()) * leaf.scale
    torch.testing.assert_close(recon, delta, atol=1e-5, rtol=1e-5)

    defaults = tdh.parse_args([
        '--checkpoint', '/tmp/ckpt',
        '--base', '/tmp/base',
        '--train-jsonl', '/tmp/train.jsonl',
        '--out-dir', '/tmp/out',
    ])
    assert defaults.teacher_distill_alpha == pytest.approx(0.5)
    assert defaults.hidden_distill_weight == pytest.approx(0.0)
    assert defaults.init_lora_from_diff is None

    parsed = tdh.parse_args([
        '--checkpoint', '/tmp/ckpt',
        '--base', '/tmp/base',
        '--train-jsonl', '/tmp/train.jsonl',
        '--out-dir', '/tmp/out',
        '--teacher-distill-alpha', '0.6',
        '--hidden-distill-weight', '0.4',
        '--init-lora-from-diff', '/tmp/base_hf', '/tmp/d1_hf',
    ])
    assert parsed.teacher_distill_alpha == pytest.approx(0.6)
    assert parsed.hidden_distill_weight == pytest.approx(0.4)
    assert parsed.init_lora_from_diff == ['/tmp/base_hf', '/tmp/d1_hf']
    assert defaults.utility_temperature == pytest.approx(0.15)
    assert defaults.hard_labels_only is False

    parsed_hard = tdh.parse_args([
        '--checkpoint', '/tmp/ckpt',
        '--base', '/tmp/base',
        '--train-jsonl', '/tmp/train.jsonl',
        '--out-dir', '/tmp/out',
        '--utility-temperature', '0.25',
        '--hard-labels-only',
    ])
    assert parsed_hard.utility_temperature == pytest.approx(0.25)
    assert parsed_hard.hard_labels_only is True


def test_soft_utility_targets_near_ties_none_arms_fallback_and_opt_out(tmp_path: Path):
    import exp0_sft
    import train_decision_head as tdh

    options = ['continue_local', 'retrieve_kb', 'escalate_inkling']

    # (a) Nearly tied utilities (0.80 vs 0.79 vs 0.0) yield near-50/50 soft targets rather than 1-hot argmax
    row_near_tie = {
        'id': 'route-near-tie',
        'messages': [{'role': 'user', 'content': 'Choose routing arm for near-tied fork.'}],
        'options': options,
        'label': 0,
        'utilities': {'continue_local': 0.80, 'retrieve_kb': 0.79, 'escalate_inkling': 0.0},
    }
    probs_tie, spread_tie = tdh.compute_soft_utility_target(row_near_tie, temperature=0.15)
    assert probs_tie is not None
    assert spread_tie == pytest.approx(0.80, abs=1e-9)
    assert sum(probs_tie) == pytest.approx(1.0, abs=1e-9)
    assert 0.48 < probs_tie[0] < 0.55
    assert 0.45 < probs_tie[1] < 0.52
    assert probs_tie[0] > probs_tie[1]
    assert probs_tie[2] < 0.01

    # Exact tie also works cleanly with 50/50 probabilities and zero spread
    row_exact_tie = {
        'id': 'route-exact-tie',
        'messages': [{'role': 'user', 'content': 'Exact tie routing fork.'}],
        'options': options,
        'label': 0,
        'utilities': [0.80, 0.80, None],
    }
    probs_exact, spread_exact = tdh.compute_soft_utility_target(row_exact_tie, temperature=0.15)
    assert probs_exact is not None
    assert spread_exact == pytest.approx(0.0, abs=1e-9)
    assert probs_exact == pytest.approx([0.5, 0.5, 0.0], abs=1e-9)

    # (b) Unavailable / None arms get exact 0.0 probability; < 2 finite utilities fall back to None
    row_none_arm = {
        'id': 'route-none-arm',
        'messages': [{'role': 'user', 'content': 'KB arm unavailable.'}],
        'options': options,
        'label': 0,
        'utilities': {'continue_local': 0.80, 'retrieve_kb': None, 'escalate_inkling': 0.79},
    }
    probs_none, spread_none = tdh.compute_soft_utility_target(row_none_arm, temperature=0.15)
    assert probs_none is not None
    assert probs_none[1] == 0.0
    assert probs_none[0] + probs_none[2] == pytest.approx(1.0, abs=1e-9)
    assert 0.48 < probs_none[0] < 0.55 and 0.45 < probs_none[2] < 0.52
    assert spread_none == pytest.approx(0.01, abs=1e-9)

    row_one_finite = {
        'id': 'route-one-finite',
        'messages': [{'role': 'user', 'content': 'Only one arm available.'}],
        'options': options,
        'label': 0,
        'utilities': {'continue_local': 0.80, 'retrieve_kb': None, 'escalate_inkling': None},
    }
    assert tdh.compute_soft_utility_target(row_one_finite, temperature=0.15) == (None, 0.0)

    # (c) Rows without 'utilities' fall back to None; (d) hard_labels_only=True opts out cleanly
    row_no_util = {
        'id': 'route-no-util',
        'messages': [{'role': 'user', 'content': 'Plain labeled decision.'}],
        'options': options,
        'label': 1,
    }
    assert tdh.compute_soft_utility_target(row_no_util, temperature=0.15) == (None, 0.0)
    assert tdh.compute_soft_utility_target(row_near_tie, temperature=0.15, hard_labels_only=True) == (None, 0.0)
    assert tdh.compute_soft_utility_target(row_near_tie, temperature=0.0) == (None, 0.0)

    # _load_decision_rows preserves top-level utilities and lifts legacy calibration.utilities
    row_cal_util = {
        'id': 'route-cal-util',
        'messages': [{'role': 'user', 'content': 'Legacy calibration utilities row.'}],
        'options': options,
        'label': 2,
        'calibration': {'utilities': {'continue_local': 0.0, 'retrieve_kb': None, 'escalate_inkling': 0.9}},
    }
    jsonl_path = tmp_path / 'routing.jsonl'
    jsonl_path.write_text(
        '\n'.join(json.dumps(r) for r in [row_near_tie, row_none_arm, row_no_util, row_cal_util]) + '\n',
        encoding='utf-8',
    )
    loaded = tdh._load_decision_rows(jsonl_path)
    assert len(loaded) == 4
    assert loaded[0]['utilities'] == row_near_tie['utilities']
    assert loaded[1]['utilities'] == row_none_arm['utilities']
    assert loaded[2].get('utilities') is None
    assert loaded[3]['utilities'] == {'continue_local': 0.0, 'retrieve_kb': None, 'escalate_inkling': 0.9}

    # Verify training step in exp0_sft.decision_backward:
    # - Exact soft CE + Brier + margin loss runs cleanly on near ties, exact ties, and None arms (finite grads)
    # - Option permutation permutes the soft utility probabilities consistently with option display order
    # - Rows without utilities produce IDENTICAL loss & gradients with hard_labels_only=False vs True
    # - hard_labels_only=True opts out cleanly on utility rows
    tok = _MinimalChatTokenizer()
    alphabet = tdh.build_label_alphabet(tok, max_options=26)
    forward = lambda m, ids, lengths=None: m.forward_hidden(ids, lengths)

    # Permutation alignment check
    perm_rng = random.Random(1234)
    chain_perm = tdh._row_to_label_chain(
        row_none_arm, tok, alphabet, rng=perm_rng, permute=True,
        teacher_distill_alpha=0.0, include_teacher_hidden=False,
        utility_temperature=0.15, hard_labels_only=False,
    )
    assert chain_perm['decision']['soft_utility_target'] is True
    perm_probs = chain_perm['decision']['probabilities']
    assert sum(perm_probs) == pytest.approx(1.0, abs=1e-9)
    assert perm_probs.count(0.0) == 1  # unavailable retrieve_kb stays exact 0.0 after permutation

    # Exact fallback equivalence for rows without utilities
    m_a = _TinyDecisionModel(vocab=64, dim=32, seed=99)
    m_b = _TinyDecisionModel(vocab=64, dim=32, seed=99)
    c_no_u_default = tdh._row_to_label_chain(
        row_no_util, tok, alphabet, permute=False, teacher_distill_alpha=0.0,
        include_teacher_hidden=False, utility_temperature=0.15, hard_labels_only=False,
    )
    c_no_u_hard = tdh._row_to_label_chain(
        row_no_util, tok, alphabet, permute=False, teacher_distill_alpha=0.0,
        include_teacher_hidden=False, utility_temperature=0.15, hard_labels_only=True,
    )
    assert 'probabilities' not in c_no_u_default['decision']
    assert 'probabilities' not in c_no_u_hard['decision']
    loss_a, _, rep_a = exp0_sft.decision_backward(
        m_a, forward, [c_no_u_default], 1.0, pack_tokens=512, activation_gb=0.0,
        fast=True, margin_weight=0.25, margin_target=2.0, brier_weight=0.10, single_pass=True,
    )
    loss_b, _, rep_b = exp0_sft.decision_backward(
        m_b, forward, [c_no_u_hard], 1.0, pack_tokens=512, activation_gb=0.0,
        fast=True, margin_weight=0.25, margin_target=2.0, brier_weight=0.10, single_pass=True,
    )
    assert loss_a == pytest.approx(loss_b, abs=1e-7)
    assert rep_a == rep_b
    for pa, pb in zip(m_a.parameters(), m_b.parameters()):
        torch.testing.assert_close(pa.grad, pb.grad, atol=1e-7, rtol=1e-7)

    # Soft utility training step vs --hard-labels-only opt-out on near-tied + exact-tied + None-arm rows
    m_soft = _TinyDecisionModel(vocab=64, dim=32, seed=71)
    m_hard = _TinyDecisionModel(vocab=64, dim=32, seed=71)
    soft_chains = [
        tdh._row_to_label_chain(
            r, tok, alphabet, permute=False, teacher_distill_alpha=0.0,
            include_teacher_hidden=False, utility_temperature=0.15, hard_labels_only=False,
        )
        for r in (row_near_tie, row_exact_tie, row_none_arm)
    ]
    hard_chains = [
        tdh._row_to_label_chain(
            r, tok, alphabet, permute=False, teacher_distill_alpha=0.0,
            include_teacher_hidden=False, utility_temperature=0.15, hard_labels_only=True,
        )
        for r in (row_near_tie, row_exact_tie, row_none_arm)
    ]
    assert all('probabilities' in c['decision'] for c in soft_chains)
    assert all('probabilities' not in c['decision'] for c in hard_chains)

    soft_total, _, soft_rep = exp0_sft.decision_backward(
        m_soft, forward, soft_chains, float(len(soft_chains)), pack_tokens=512, activation_gb=0.0,
        fast=True, margin_weight=0.25, margin_target=2.0, brier_weight=0.10, single_pass=True,
    )
    hard_total, _, hard_rep = exp0_sft.decision_backward(
        m_hard, forward, hard_chains, float(len(hard_chains)), pack_tokens=512, activation_gb=0.0,
        fast=True, margin_weight=0.25, margin_target=2.0, brier_weight=0.10, single_pass=True,
    )
    assert math.isfinite(soft_total) and math.isfinite(hard_total)
    assert soft_rep['decisions'] == 3 and hard_rep['decisions'] == 3
    assert soft_total != pytest.approx(hard_total, abs=1e-4)
    for p in m_soft.parameters():
        assert p.grad is not None and torch.isfinite(p.grad).all()
    for p in m_hard.parameters():
        assert p.grad is not None and torch.isfinite(p.grad).all()
