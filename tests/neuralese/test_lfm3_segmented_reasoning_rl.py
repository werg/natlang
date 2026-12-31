"""Targeted unit tests for scripts/neuralese_data/lfm3_segmented_reasoning_rl.py."""
from __future__ import annotations

import copy
import json
import math
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest
import torch
import torch.nn as nn
import torch.nn.functional as F

REPO = Path(__file__).resolve().parents[2]
for _p in (str(REPO / 'scripts' / 'neuralese_data'), str(REPO / 'scripts'), str(REPO / 'training' / 'neuralese')):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import lfm3_segmented_reasoning_rl as mod  # noqa: E402
from tinker_segmented_distill import (  # noqa: E402
    build_two_pass_masked_arrays,
    extract_segments_from_trajectory,
    filter_and_normalize_thought_group,
    score_sampled_thought,
)


class _TinyTokenizer:
    """Minimal deterministic word/char tokenizer with <think>, </think>, and <|im_end|>."""

    THINK_OPEN = 1
    THINK_CLOSE = 2
    EOS_ID = 3
    VOCAB_SIZE = 64

    def __init__(self) -> None:
        self.vocab_size = self.VOCAB_SIZE
        self.eos_token_id = self.EOS_ID
        self.unk_token_id = 0
        self.chat_template = None
        self._special = {
            '<think>': self.THINK_OPEN,
            '</think>': self.THINK_CLOSE,
            '<|im_end|>': self.EOS_ID,
        }

    def __len__(self) -> int:
        return self.VOCAB_SIZE

    def get_vocab(self) -> dict[str, int]:
        out = {f'tok_{i}': i for i in range(self.VOCAB_SIZE)}
        out.update(self._special)
        return out

    def convert_tokens_to_ids(self, token: str) -> int:
        return self._special.get(token, self.unk_token_id)

    def encode(self, text: str, add_special_tokens: bool = False) -> list[int]:
        del add_special_tokens
        ids: list[int] = []
        for ch in str(text):
            ids.append(4 + (ord(ch) % (self.VOCAB_SIZE - 4)))
        return ids or [4]

    def decode(self, ids, skip_special_tokens: bool = True) -> str:
        chars: list[str] = []
        for tid in ids:
            t = int(tid)
            if t in (self.THINK_OPEN, self.THINK_CLOSE, self.EOS_ID):
                if not skip_special_tokens:
                    chars.append({1: '<think>', 2: '</think>', 3: '<|im_end|>'}[t])
                continue
            chars.append(chr(ord('a') + ((t - 4) % 26)))
        return ''.join(chars)


class _FrozenBaseWithLoRALinear(nn.Module):
    """Frozen linear base with canonical FP32 LoRA leaves (A, B) mirroring Lfm3Learner."""

    def __init__(self, in_f: int, out_f: int, rank: int = 4, alpha: float = 4.0) -> None:
        super().__init__()
        self.base_weight = nn.Parameter(torch.randn(out_f, in_f) * 0.1, requires_grad=False)
        self.lora_A = nn.Parameter(torch.randn(rank, in_f) / math.sqrt(in_f), requires_grad=True)
        # Non-zero small init on lora_B in synthetic tests ensures immediate gradient on A too.
        self.lora_B = nn.Parameter(torch.randn(out_f, rank) * 0.02, requires_grad=True)
        self.scale = float(alpha) / float(rank)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        base = F.linear(x, self.base_weight)
        delta = F.linear(F.linear(x, self.lora_A), self.lora_B)
        return base + self.scale * delta


class _TinyLoRACausalLM(nn.Module):
    """Tiny causal transformer-like LM with frozen base weights and trainable FP32 LoRA adapters."""

    def __init__(self, vocab_size: int = 64, hidden: int = 32, rank: int = 4, *, close_bias: float = 1.5) -> None:
        super().__init__()
        self.embed = nn.Embedding(vocab_size, hidden)
        self.embed.weight.requires_grad_(False)
        self.proj1 = _FrozenBaseWithLoRALinear(hidden, hidden, rank=rank, alpha=float(rank))
        self.proj2 = _FrozenBaseWithLoRALinear(hidden, hidden, rank=rank, alpha=float(rank))
        self.lm_head = nn.Linear(hidden, vocab_size, bias=True)
        self.lm_head.weight.requires_grad_(False)
        self.lm_head.bias.requires_grad_(False)
        with torch.no_grad():
            self.lm_head.bias.zero_()
            # Encourage closing </think> cleanly within a few tokens during sampling.
            self.lm_head.bias[_TinyTokenizer.THINK_CLOSE] = close_bias

    def lora_parameters(self) -> list[torch.Tensor]:
        return [p for p in self.parameters() if p.requires_grad]

    def forward(self, input_ids: torch.Tensor, attention_mask: torch.Tensor | None = None):
        del attention_mask
        h = self.embed(input_ids)
        # Causal running-mean context mixer so different <think> prefixes produce distinct action log-probs!
        csum = torch.cumsum(h, dim=1)
        denom = torch.arange(1, h.shape[1] + 1, device=h.device, dtype=h.dtype).view(1, -1, 1)
        ctx = csum / denom
        h = h + F.silu(self.proj1(ctx))
        h = h + self.proj2(h)
        logits = self.lm_head(h)
        return SimpleNamespace(logits=logits)


def test_exact_gspo_and_action_ce_masks_zero_out_non_target_positions():
    """Pass 1 GSPO has zero gradient on h_t and a_t*; Pass 2 CE has zero gradient on h_t and <think>."""
    torch.manual_seed(7)
    vocab = 32
    prompt_ids = [10, 11, 12, 13, 1]  # len = 5 -> 4 prompt target positions
    thought_ids = [20, 21, 22, 2]     # len = 4 -> 4 think target positions
    action_ids = [25, 26, 27, 28, 29, 30, 31, 3]  # len = 8 -> 8 action target positions

    st_hi = score_sampled_thought(
        thought_tokens=thought_ids,
        thought_logprobs=[-1.0, -1.1, -0.9, -0.8],
        thought_text='plan alpha',
        action_token_logprobs=[-0.5] * len(action_ids),
        action_text='distinct action tokens',
    )
    st_lo = score_sampled_thought(
        thought_tokens=[18, 19, 2],
        thought_logprobs=[-1.2, -1.3, -0.9],
        thought_text='plan beta',
        action_token_logprobs=[-1.8] * len(action_ids),
        action_text='distinct action tokens',
    )
    advs, kept = filter_and_normalize_thought_group([st_hi, st_lo], action_token_count=len(action_ids))
    assert kept and len(advs) == 2

    gspo_specs, ce_specs = build_two_pass_masked_arrays(
        prompt_ids=prompt_ids,
        scored_thoughts=[st_hi, st_lo],
        advantages=advs,
        action_ids=action_ids,
        include_action_nll=True,
        top_k_em=1,
        action_nll_weight=0.35,
    )
    assert len(gspo_specs) == 2
    assert len(ce_specs) == 1

    # --- Pass 1: extend GSPO spec with explicit 0.0-masked trailing action positions to prove BOTH h_t and a_t* get 0 grad ---
    sp0 = dict(gspo_specs[0])
    n_prompt_targets = len(prompt_ids) - 1
    n_think = len(thought_ids)
    n_act = len(action_ids)
    sp0_ext = {
        'input_ids': sp0['input_ids'] + action_ids,
        'target_ids': sp0['target_ids'] + action_ids,
        'sampling_logprobs': sp0['sampling_logprobs'] + [0.0] * n_act,
        'sequence_ratio_mask': sp0['sequence_ratio_mask'] + [0.0] * n_act,
        'advantages': sp0['advantages'] + [0.0] * n_act,
    }
    logits_p1 = torch.randn(len(sp0_ext['target_ids']), vocab, requires_grad=True)
    ref_logits_p1 = torch.randn(len(sp0_ext['target_ids']), vocab)
    tot_p1, pg_p1, kl_p1 = mod.compute_pass1_gspo_loss_from_logits(
        logits_p1, sp0_ext, clip_eps=0.2, ref_logits=ref_logits_p1, kl_beta=0.02
    )
    assert torch.isfinite(tot_p1) and torch.isfinite(pg_p1) and torch.isfinite(kl_p1)
    tot_p1.backward()

    grad_p1 = logits_p1.grad
    assert grad_p1 is not None
    # Strictly zero gradient on prompt h_t positions
    assert float(grad_p1[:n_prompt_targets].abs().max().item()) == 0.0
    # Strictly nonzero gradient on <think> positions
    assert float(grad_p1[n_prompt_targets : n_prompt_targets + n_think].abs().max().item()) > 0.0
    # Strictly zero gradient on action a_t* positions
    assert float(grad_p1[n_prompt_targets + n_think :].abs().max().item()) == 0.0

    # --- Pass 2: CE strictly on a_t* positions, zero on h_t AND <think> ---
    ce0 = ce_specs[0]
    n_prefix_zero = len(prompt_ids) + len(thought_ids) - 1
    logits_p2 = torch.randn(len(ce0['target_ids']), vocab, requires_grad=True)
    loss_p2 = mod.compute_pass2_ce_loss_from_logits(logits_p2, ce0)
    assert torch.isfinite(loss_p2) and float(loss_p2.item()) > 0.0
    loss_p2.backward()

    grad_p2 = logits_p2.grad
    assert grad_p2 is not None
    # Strictly zero gradient on h_t AND <think>
    assert float(grad_p2[:n_prefix_zero].abs().max().item()) == 0.0
    # Strictly nonzero gradient on a_t*
    assert float(grad_p2[n_prefix_zero:].abs().max().item()) > 0.0


def test_leverage_filtering_flat_groups_and_broken_edit_turn_hygiene():
    """Flat groups are dropped; broken-edit turns get GSPO thought credit without broken-action CE."""
    torch.manual_seed(11)
    tok = _TinyTokenizer()
    model = _TinyLoRACausalLM(vocab_size=tok.VOCAB_SIZE, hidden=24, rank=4)
    opt = torch.optim.AdamW(model.lora_parameters(), lr=1e-3)

    # 1. Flat group (spread = 0.005 < min_spread = 0.03) -> dropped
    a_ids = [10, 11, 12, 13, 14, 15, 16, 17, 18, 3]
    flat_scored = [
        score_sampled_thought(
            thought_tokens=[5, 6, 2],
            thought_logprobs=[-1.0, -1.0, -0.5],
            thought_text='ab',
            action_token_logprobs=[-1.00] * len(a_ids),
            action_text='xyz',
        ),
        score_sampled_thought(
            thought_tokens=[7, 8, 2],
            thought_logprobs=[-1.0, -1.0, -0.5],
            thought_text='cd',
            action_token_logprobs=[-1.005] * len(a_ids),
            action_text='xyz',
        ),
    ]
    advs_flat, kept_flat = filter_and_normalize_thought_group(
        flat_scored, action_token_count=len(a_ids), min_action_tokens=8, min_spread=0.03
    )
    assert not kept_flat and advs_flat == []

    # 2. Broken-edit turn followed by recovery turn
    episode = {
        'episode_id': 'ep-broken-repair-1',
        'workflow_id': 'software-engineering',
        'split': 'train',
        'passed': True,
        'episode_val_score': 1.0,
        'messages': [
            {'role': 'user', 'content': 'Fix the parser bug'},
            {'role': 'assistant', 'content': '<think>bad edit</think>write broken syntax'},
            {'role': 'tool', 'content': '{"ok": false, "error": "syntax error at line 4"}'},
            {'role': 'assistant', 'content': '<think>recover cleanly</think>write valid syntax fix'},
            {'role': 'tool', 'content': '{"ok": true}'},
        ],
    }
    segs = extract_segments_from_trajectory(episode, min_val_score=0.5)
    assert len(segs) == 2
    broken_seg, repair_seg = segs[0], segs[1]
    assert broken_seg.include_action_nll is False
    assert repair_seg.include_action_nll is True
    assert repair_seg.is_repair_turn is True

    # Build specs for broken_seg with non-flat thought rewards
    prompt_ids, action_ids, _ = mod.render_lfm3_segment(broken_seg, tok)
    good_scored = [
        score_sampled_thought(
            thought_tokens=[5, 6, 7, 2],
            thought_logprobs=[-1.0, -1.0, -1.0, -0.5],
            thought_text='thought one',
            action_token_logprobs=[-0.4] * len(action_ids),
            action_text='unrelated action',
        ),
        score_sampled_thought(
            thought_tokens=[8, 9, 10, 2],
            thought_logprobs=[-1.0, -1.0, -1.0, -0.5],
            thought_text='thought two',
            action_token_logprobs=[-1.6] * len(action_ids),
            action_text='unrelated action',
        ),
    ]
    advs, kept = filter_and_normalize_thought_group(
        good_scored, action_token_count=len(action_ids), min_action_tokens=4, min_spread=0.03
    )
    assert kept
    g_specs, c_specs = build_two_pass_masked_arrays(
        prompt_ids=prompt_ids,
        scored_thoughts=good_scored,
        advantages=advs,
        action_ids=action_ids,
        include_action_nll=broken_seg.include_action_nll,
        top_k_em=1,
        action_nll_weight=0.35,
    )
    assert len(g_specs) == 2
    assert len(c_specs) == 0  # Broken edit action MUST NOT receive CE!

    res = mod.two_pass_m_step(
        model,
        opt,
        model.lora_parameters(),
        g_specs,
        c_specs,
        kept_groups=1,
        clip_eps=0.2,
        kl_beta=0.0,
    )
    assert res['updated'] is True
    assert res['action_ce_loss'] == 0.0
    assert math.isfinite(res['gspo_loss']) and res['grad_norm'] > 0.0


def test_fail_closed_held_exclusion_including_public_10x_and_multi_format_harvest(tmp_path: Path):
    """Fail-closed harvest drops public-10x held IDs, non-train splits, non-teacher rows, and unverified twin turns."""
    pub_path = REPO / 'training' / 'public-10x-benchmark-exclusions.json'
    assert pub_path.is_file(), 'Expected tracked public-10x-benchmark-exclusions.json'
    pub_data = json.loads(pub_path.read_text(encoding='utf-8'))
    sample_pub_id = None
    for binfo in (pub_data.get('benchmarks') or {}).values():
        if isinstance(binfo, dict):
            for k in ('excluded_ids', 'task_ids', 'slugs', 'db_ids', 'source_groups', 'doc_ids', 'question_ids'):
                vals = binfo.get(k) or []
                if vals:
                    sample_pub_id = str(vals[0])
                    break
        if sample_pub_id:
            break
    assert sample_pub_id is not None

    excluded, excl_sources = mod.load_verified_exclusions()
    assert sample_pub_id in excluded
    assert any('public-10x-benchmark-exclusions.json' in s for s in excl_sources)

    run_dir = tmp_path / 'run-tinker-step39-demo'
    (run_dir / 'converted').mkdir(parents=True)
    (run_dir / 'exports').mkdir(parents=True)

    # 1. converted/executor_rollouts.jsonl: 1 clean train Inkling, 1 public-10x excluded, 1 holdout split, 1 LFM3 row
    def _rollout(ep_id: str, task_id: str, *, split: str = 'train', model_id: str = 'external:inkling2-mini-evolve-rl-step39', domain: str = 'software-engineering'):
        return {
            'schema': 'natlang.rollout/1',
            'episode_id': ep_id,
            'task_id': task_id,
            'source_group': task_id,
            'domain': domain,
            'split': split,
            'passed': True,
            'episode_val_score': 1.0,
            'model_id': model_id,
            'turns': [
                {
                    'turn_index': 0,
                    'invocation_role': 'root',
                    'messages': [{'role': 'user', 'content': f'Solve {task_id}'}],
                    'tools': [],
                    'target': {'role': 'assistant', 'content': '<think>teacher secret</think>verified solution action'},
                    'truncated': False,
                    'is_decision_score': False,
                }
            ],
        }

    exec_rows = [
        _rollout('ep-clean-1', 'synthetic-train-task-001', domain='software-engineering'),
        _rollout('ep-pub-leak', sample_pub_id, domain='software-engineering'),
        _rollout('ep-holdout', 'synthetic-train-task-002', split='holdout'),
        _rollout('ep-student', 'synthetic-train-task-003', model_id='local:lfm3-1.7b-sft'),
    ]
    (run_dir / 'converted' / 'executor_rollouts.jsonl').write_text(
        '\n'.join(json.dumps(r) for r in exec_rows) + '\n', encoding='utf-8'
    )

    # 2. exports/architect_trajectories.jsonl: 1 admitted broad-domain Inkling architect trace
    arch_row = {
        'schema': 'natlang.train.architect/v1',
        'attemptId': 'arch-ep-1',
        'taskId': 'synthetic-kops-task-001',
        'sourceGroup': 'synthetic-kops-group-001',
        'domain': 'knowledge-operations',
        'split': 'train',
        'admitted': True,
        'criticalFailure': False,
        'afterScore': 1.0,
        'architectModelId': 'external:inkling2-mini-evolve-rl-step39-arch',
        'trajectory': [
            {
                'invocation_id': 'root',
                'context': [{'role': 'user', 'content': 'Update KB schema'}],
                'tools_offered': [],
                'assistant': {'content': 'applied verified kb patch', 'reasoning': 'internal thought'},
                'model_response': {'finish_reason': 'stop'},
            }
        ],
    }
    (run_dir / 'exports' / 'architect_trajectories.jsonl').write_text(json.dumps(arch_row) + '\n', encoding='utf-8')

    # 3. converted/opsd_twins.jsonl: failed student_turns MUST be ignored; verified_retry_turns harvested
    twin_row = {
        'schema': 'natlang.opsd-evolve-twin/1',
        'task_id': 'synthetic-retry-task-001',
        'source_group': 'synthetic-retry-group-001',
        'domain': 'software-engineering',
        'split': 'train',
        'failed_attempt_id': 'ep-failed-0',
        'verified_retry_attempt_id': 'ep-verified-retry-1',
        'student_turns': [
            {
                'turn_index': 0,
                'verified': False,
                'prompt': [{'role': 'user', 'content': 'failed prompt'}],
                'target': {'role': 'assistant', 'content': 'bad failed action'},
            }
        ],
        'verified_retry_turns': [
            {
                'turn_index': 0,
                'verified': True,
                'prompt': [{'role': 'user', 'content': 'retry prompt'}],
                'target': {'role': 'assistant', 'content': 'good verified retry action'},
            }
        ],
    }
    (run_dir / 'converted' / 'opsd_twins.jsonl').write_text(json.dumps(twin_row) + '\n', encoding='utf-8')

    segs, domain_by_key, audit = mod.harvest_teacher_segments(
        in_runs=[run_dir],
        teacher_filter='inkling',
        min_val_score=0.5,
        excluded=excluded,
        exclusion_sources=excl_sources,
    )

    harvested_eps = {s.episode_id for s in segs}
    assert 'ep-clean-1' in harvested_eps
    assert 'arch-ep-1' in harvested_eps
    assert 'ep-verified-retry-1' in harvested_eps
    assert 'ep-pub-leak' not in harvested_eps
    assert 'ep-holdout' not in harvested_eps
    assert 'ep-student' not in harvested_eps
    assert 'ep-failed-0' not in harvested_eps
    assert audit['dropped_excluded'] == 1
    assert audit['dropped_non_train'] == 1
    assert audit['dropped_teacher_filter'] == 1
    assert audit['segments_by_domain'] == {'knowledge-operations': 1, 'software-engineering': 2}
    # Teacher <think> must be stripped from teacher_action too!
    clean_seg = next(s for s in segs if s.episode_id == 'ep-clean-1')
    assert '<think>' not in str(clean_seg.teacher_action.get('content') or '')
    assert domain_by_key[mod.segment_key(clean_seg)] == 'software-engineering'


def test_full_end_to_end_forward_backward_step_updates_lora_weights_cleanly(tmp_path: Path):
    """One full on-policy E-step + two-pass M-step updates LoRA leaves cleanly with finite gradients."""
    torch.manual_seed(123)
    tok = _TinyTokenizer()
    model = _TinyLoRACausalLM(vocab_size=tok.VOCAB_SIZE, hidden=32, rank=4, close_bias=1.2)
    ref_model = copy.deepcopy(model)
    for p in ref_model.parameters():
        p.requires_grad_(False)

    lora_params = model.lora_parameters()
    base_params_before = [p.detach().clone() for p in model.parameters() if not p.requires_grad]
    lora_params_before = [p.detach().clone() for p in lora_params]

    optimizer = torch.optim.AdamW(lora_params, lr=5e-3)

    episode = {
        'episode_id': 'ep-e2e-1',
        'workflow_id': 'software-engineering',
        'split': 'train',
        'passed': True,
        'episode_val_score': 1.0,
        'messages': [
            {'role': 'user', 'content': 'Write a clean python helper to parse configuration'},
            {'role': 'assistant', 'content': 'def parse_config(raw_text): return raw_text.strip()'},
        ],
    }
    segs = extract_segments_from_trajectory(episode, min_val_score=0.5)
    assert len(segs) == 1

    # Also verify max_epochs > 2 is rejected.
    with pytest.raises(ValueError, match='max_epochs'):
        mod.run_local_segmented_reasoning_rl(
            segs,
            model_or_learner=model,
            tokenizer=tok,
            optimizer=optimizer,
            trainable_params=lora_params,
            out_dir=tmp_path / 'bad_epochs',
            steps=1,
            max_epochs=3,
        )

    out_dir = tmp_path / 'run_out'
    history = mod.run_local_segmented_reasoning_rl(
        segs,
        model_or_learner=model,
        tokenizer=tok,
        optimizer=optimizer,
        trainable_params=lora_params,
        out_dir=out_dir,
        steps=2,
        batch_segments=1,
        group_size=4,
        temperature=1.0,
        top_p=0.95,
        max_thought_tokens=16,
        min_action_tokens=4,
        min_spread=1e-5,
        clip_eps=0.2,
        kl_beta=0.02,
        action_weight=0.35,
        top_k_em=1,
        max_epochs=2,
        seed=42,
        ref_model=ref_model,
        require_closed_think=False,
    )

    assert len(history) == 2
    assert any(h['updated'] for h in history)
    for row in history:
        for key in (
            'mean_reward', 'mean_spread', 'kept_groups', 'skipped_flat_groups',
            'gspo_loss', 'action_ce_loss', 'mean_thought_tokens', 'mean_echo_overlap',
        ):
            assert key in row
        assert math.isfinite(row['grad_norm'])
        assert math.isfinite(row['total_loss'])

    # LoRA leaves moved cleanly and stay finite; frozen base parameters did NOT move.
    moved = sum(1 for before, after in zip(lora_params_before, lora_params) if not torch.allclose(before, after))
    assert moved > 0
    for p in lora_params:
        assert torch.isfinite(p).all()
    for before, after in zip(base_params_before, [p for p in model.parameters() if not p.requires_grad]):
        assert torch.equal(before, after)

    # Metrics JSONL & visit ledger persisted cleanly, respecting max_epochs == 2
    metrics_lines = [json.loads(line) for line in (out_dir / 'metrics.jsonl').read_text(encoding='utf-8').splitlines() if line.strip()]
    assert len(metrics_lines) == 2
    ledger = json.loads((out_dir / 'segment_visit_ledger.json').read_text(encoding='utf-8'))
    assert ledger['max_epochs'] == 2
    assert ledger['max_visits'] == 2


def test_local_seg_rl_gzip_and_tinker_shard_discovery(tmp_path: Path):
    import gzip

    gold_dir = tmp_path / 'free-nim-nemotron550b-gold-16' / 'converted'
    gold_dir.mkdir(parents=True)
    rl_dir = tmp_path / 'tinker-online-evolve-rl-v29'
    rl_dir.mkdir(parents=True)

    gold_row = {
        'schema': 'natlang.rollout/1',
        'episode_id': 'gold-ep-1',
        'task_id': 'se_gold_1',
        'source_group': 'sg_gold_1',
        'domain': 'software-engineering',
        'split': 'train',
        'passed': True,
        'reward': 1.0,
        'model_id': 'nvidia/nemotron-3-ultra-550b-a55b',
        'turns': [{'messages': [{'role': 'user', 'content': 'fix'}], 'target': {'role': 'assistant', 'content': 'fixed cleanly'}}],
    }
    rl_row = {
        'schema': 'natlang.rollout/1',
        'episode_id': 'rl-ep-1',
        'task_id': 'da_rl_1',
        'source_group': 'sg_rl_1',
        'domain': 'data-analytics',
        'split': 'train',
        'passed': True,
        'reward': 1.0,
        'model_id': 'inkling2-mini',
        'turns': [{'messages': [{'role': 'user', 'content': 'query'}], 'target': {'role': 'assistant', 'content': 'SELECT 1'}}],
    }
    with gzip.open(gold_dir / 'executor_rollouts.jsonl.gz', 'wt', encoding='utf-8') as fh:
        fh.write(json.dumps(gold_row) + '\n')
    with gzip.open(rl_dir / 'recorded-rollouts.part-001.jsonl.gz', 'wt', encoding='utf-8') as fh:
        fh.write(json.dumps(rl_row) + '\n')

    segs, _, audit = mod.harvest_teacher_segments(
        in_runs=[gold_dir.parent, rl_dir],
        teacher_filter='any',
        excluded=frozenset({'held_dummy'}),
    )
    assert audit['files_scanned'] == 2
    assert {s.episode_id for s in segs} == {'gold-ep-1', 'rl-ep-1'}
