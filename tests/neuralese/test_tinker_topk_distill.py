from __future__ import annotations

import json
import math
from pathlib import Path
import subprocess
import sys
from types import SimpleNamespace
from unittest import mock

import numpy as np
import pytest
import torch
import torch.nn as nn

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (
    str(REPO_ROOT / 'training' / 'neuralese'),
    str(REPO_ROOT / 'scripts' / 'neuralese_data'),
    str(REPO_ROOT / 'scripts'),
):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import exp0_sft  # noqa: E402
from natlang_neuralese.distill.tinker_topk import (  # noqa: E402
    DEFAULT_TOPK,
    TINKER_MAX_TOPK,
    AlignedTopKTargets,
    StudentVocabIndex,
    align_teacher_topk_to_student,
    chunked_sparse_topk_loss,
    clamp_topk,
    collate_chain_batch_topk,
    combined_distill_loss,
    load_topk_sidecar,
    pack_aligned_topk,
    pack_raw_teacher_topk,
    sparse_topk_kl_loss,
    token_ids_sha256,
    unpack_aligned_topk,
    unpack_raw_teacher_topk,
    write_topk_sidecar,
)
from natlang_neuralese.rl.tinker_rubrics import RubricScore, TrajectoryRecorder  # noqa: E402
import score_tinker_topk_distill as stkd  # noqa: E402
import sleep_compiler  # noqa: E402
import tinker_rl_loop  # noqa: E402


# --------------------------------------------------------------------------- Mock Tokenizers


class _MockH200kTokenizer:
    """Mimics ``tml_renderers.tokenizers.H200kBaseChatTokenizer``: ``encode_ordinary``/``decode``, NO ``encode``/``__len__``."""

    def __init__(self) -> None:
        self._id_to_piece = {
            1: 'def',
            2: ' foo',
            3: '(',
            4: 'x',
            5: '):',
            6: '\n',
            7: '    return',
            8: ' x',
            9: ' +',
            10: ' 1',
            11: ' bar',
            12: ' y',
            13: ' 2',
            14: '    pass',
            15: 'unknown_rare_piece_zzz',
            200001: '<|message_model|>',
            200004: '<|content_text|>',
            200010: '<|end_message|>',
        }
        self._specials = {200001, 200004, 200010}
        self._ordered = sorted(
            ((piece, tid) for tid, piece in self._id_to_piece.items() if tid not in self._specials),
            key=lambda kv: -len(kv[0]),
        )

    def encode_ordinary(self, text: str) -> list[int]:
        out: list[int] = []
        pos = 0
        while pos < len(text):
            matched = False
            for piece, tid in self._ordered:
                if text.startswith(piece, pos):
                    out.append(tid)
                    pos += len(piece)
                    matched = True
                    break
            if not matched:
                # Single-char fallback
                ch = text[pos]
                tid = next((t for t, p in self._id_to_piece.items() if p == ch), 4)
                out.append(tid)
                pos += 1
        return out

    def decode(self, ids: list[int]) -> str:
        return ''.join(self._id_to_piece.get(int(i), '') for i in ids)

    def is_special_token(self, token_id: int) -> bool:
        return int(token_id) in self._specials


class _MockHFStudentTokenizer:
    """Mimics HF ``AutoTokenizer`` (e.g. LFM3) with slightly different token splits than H200k."""

    def __init__(self) -> None:
        self._id_to_piece = {
            0: '<pad>',
            1: '<think>',
            2: '</think>',
            3: '<|im_end|>',
            4: 'def',
            5: ' foo',
            6: '(',
            7: 'x',
            8: ')',
            9: ':',
            10: '\n',
            11: '   ',
            12: ' return',
            13: ' x',
            14: ' +',
            15: ' 1',
            16: ' bar',
            17: ' y',
            18: ' 2',
            19: ' pass',
            20: ' ',
        }
        self.all_special_ids = [0, 1, 2, 3]
        self._piece_to_id = {p: i for i, p in self._id_to_piece.items()}
        self._ordered = sorted(
            ((p, i) for i, p in self._id_to_piece.items() if i not in self.all_special_ids),
            key=lambda kv: -len(kv[0]),
        )
        self.vocab_size = len(self._id_to_piece)

    def __len__(self) -> int:
        return self.vocab_size

    def get_vocab(self) -> dict[str, int]:
        return dict(self._piece_to_id)

    def encode(self, text: str, add_special_tokens: bool = False) -> list[int]:
        out: list[int] = []
        pos = 0
        while pos < len(text):
            matched = False
            for piece, tid in self._ordered:
                if text.startswith(piece, pos):
                    out.append(tid)
                    pos += len(piece)
                    matched = True
                    break
            if not matched:
                pos += 1
        return out

    def decode(
        self,
        ids: list[int],
        skip_special_tokens: bool = False,
        clean_up_tokenization_spaces: bool = False,
    ) -> str:
        out = []
        for i in ids:
            ii = int(i)
            if skip_special_tokens and ii in self.all_special_ids:
                continue
            out.append(self._id_to_piece.get(ii, ''))
        return ''.join(out)


# --------------------------------------------------------------------------- 1. Alignment & Packing Tests


def test_clamp_topk_strict_bounds():
    assert TINKER_MAX_TOPK == 20
    assert DEFAULT_TOPK == 16
    assert clamp_topk(16) == 16
    assert clamp_topk(20) == 20
    assert clamp_topk(21) == 20
    assert clamp_topk(64) == 20
    assert clamp_topk(0) == 1
    assert clamp_topk(-5) == 1


def test_cross_tokenizer_alignment_h200k_to_hf_and_mass_filtering():
    t_tok = _MockH200kTokenizer()
    s_tok = _MockHFStudentTokenizer()
    assert not hasattr(t_tok, 'encode')
    with pytest.raises(TypeError):
        len(t_tok)  # type: ignore[arg-type]

    code = 'def foo(x):\n    return x + 1'
    # Wrap teacher with Inkling channel tokens and student with <think></think> + <|im_end|>.
    t_ids = [200001, 200004] + t_tok.encode_ordinary(code) + [200010]
    s_ids = [1, 2] + s_tok.encode(code) + [3]

    # Build synthetic teacher top-K for each position in t_ids.
    t_topk: list[list[tuple[int, float]] | None] = []
    for tid in t_ids:
        if t_tok.is_special_token(tid):
            t_topk.append([(tid, -0.01)])
        elif tid == 7:  # '    return' splits into ['   ', ' return'] in student!
            # Both '    return' (7) and '    pass' (14) share first subtoken '   ' (11) -> merge via logaddexp!
            t_topk.append([(7, math.log(0.6)), (14, math.log(0.3)), (15, math.log(0.1))])
        elif tid == 10:  # ' 1': put 0.7 mass on unmapped rare piece -> mapped mass 0.3 < 0.5 -> must be dropped!
            t_topk.append([(15, math.log(0.7)), (10, math.log(0.3))])
        else:
            # High-mass exact match + runner-up
            alt = 11 if tid == 2 else 12
            t_topk.append([(tid, math.log(0.8)), (alt, math.log(0.15))])

    aligned = align_teacher_topk_to_student(
        t_ids,
        t_topk,
        t_tok,
        s_ids,
        s_tok,
        min_mapped_mass=0.5,
        max_k=32,  # must clamp to <= 20
        allow_first_subtoken_fallback=True,
    )
    assert aligned.k <= TINKER_MAX_TOPK
    assert aligned.seq_len == len(s_ids)
    assert aligned.stats['dropped_low_mass'] >= 1

    # Find student index for '   ' (11) from '    return' -> should receive merged mass log(0.6 + 0.3) = log(0.9),
    # renormalized to log(1.0) = 0.0 since it's the sole mapped student token at that boundary!
    indent_s_idx = s_ids.index(11)
    assert indent_s_idx in aligned.positions.tolist()
    row_i = aligned.positions.tolist().index(indent_s_idx)
    assert int(aligned.ids[row_i, 0]) == 11
    assert abs(float(aligned.logprobs[row_i, 0]) - 0.0) < 1e-5

    # Token ' 1' (15) had mapped mass 0.3 < 0.5 and must have been dropped.
    one_s_idx = s_ids.index(15)
    assert one_s_idx not in aligned.positions.tolist()

    # Check exact match position (' foo' -> student id 5, alt ' bar' -> student id 16): renormalized probs sum to 1.
    foo_s_idx = s_ids.index(5)
    foo_row = aligned.positions.tolist().index(foo_s_idx)
    valid = aligned.valid_mask[foo_row]
    probs = np.exp(aligned.logprobs[foo_row, valid])
    assert abs(float(probs.sum()) - 1.0) < 1e-5
    assert list(aligned.ids[foo_row, valid]) == [5, 16]
    assert abs(float(probs[0]) - (0.8 / 0.95)) < 1e-4

    # With allow_first_subtoken_fallback=False, '    return' has 0 exact matches -> dropped.
    aligned_strict = align_teacher_topk_to_student(
        t_ids,
        t_topk,
        t_tok,
        s_ids,
        s_tok,
        min_mapped_mass=0.5,
        max_k=16,
        allow_first_subtoken_fallback=False,
    )
    assert indent_s_idx not in aligned_strict.positions.tolist()

    # Compact base64 pack/unpack round-trip preserves positions, ids, and logprobs within fp16 precision.
    packed = pack_aligned_topk(aligned)
    assert set(packed.keys()) >= {'schema', 'seq_len', 'n', 'k', 'pos_b64', 'ids_b64', 'lps_b64'}
    restored = unpack_aligned_topk(packed)
    assert np.array_equal(restored.positions, aligned.positions)
    assert np.array_equal(restored.ids, aligned.ids)
    assert np.array_equal(restored.valid_mask, aligned.valid_mask)
    np.testing.assert_allclose(
        restored.logprobs[restored.valid_mask],
        aligned.logprobs[aligned.valid_mask],
        atol=2e-3,
    )


def test_raw_topk_and_sidecar_roundtrip(tmp_path: Path):
    raw_rows = [
        [(10, -0.2), (11, -1.9), (12, -3.5)],
        None,
        [(5, -0.05), (9, -3.0)],
    ]
    packed = pack_raw_teacher_topk(raw_rows, k=16)
    restored = unpack_raw_teacher_topk(packed)
    assert len(restored) == 3
    assert restored[1] is None
    assert [tid for tid, _ in restored[0]] == [10, 11, 12]
    assert abs(restored[0][0][1] - (-0.2)) < 2e-3
    assert [tid for tid, _ in restored[2]] == [5, 9]

    # Plain human-readable list format also unpacks cleanly.
    plain = unpack_aligned_topk({'seq_len': 5, 'pos': [1, 3], 'ids': [[2, 4], [1]], 'lps': [[-0.2, -1.7], [0.0]]})
    assert plain.num_aligned == 2
    assert plain.k == 2
    assert plain.positions.tolist() == [1, 3]

    # Sidecar JSONL and pickle round-trip.
    entries = [{'sample_sha256': token_ids_sha256([1, 2, 3]), 'seq_len': 3, 'teacher_topk': packed}]
    for name in ('sidecar.jsonl', 'sidecar.pkl'):
        p = write_topk_sidecar(tmp_path / name, entries)
        loaded = load_topk_sidecar(p)
        assert len(loaded) == 1
        assert loaded[0]['sample_sha256'] == entries[0]['sample_sha256']


# --------------------------------------------------------------------------- 2. Loss Math & Gradient Tests


@pytest.mark.parametrize('mode', ['forward', 'reverse', 'jsd'])
def test_sparse_topk_kl_loss_exact_match_zero_and_mismatch_positive(mode: str):
    vocab = 16
    topk_ids = torch.tensor([[2, 5, 7, 0], [1, 3, 0, 0]], dtype=torch.long)
    topk_lps = torch.tensor(
        [
            [math.log(0.6), math.log(0.3), math.log(0.1), float('-inf')],
            [math.log(0.75), math.log(0.25), float('-inf'), float('-inf')],
        ],
        dtype=torch.float32,
    )
    topk_mask = torch.tensor(
        [
            [True, True, True, False],
            [True, True, False, False],
        ],
        dtype=torch.bool,
    )

    # Exact match: set off-support logits to -40 so full-vocab softmax matches teacher support exactly.
    exact_logits = torch.full((2, vocab), -40.0, dtype=torch.float32)
    exact_logits[0, 2] = math.log(0.6)
    exact_logits[0, 5] = math.log(0.3)
    exact_logits[0, 7] = math.log(0.1)
    exact_logits[1, 1] = math.log(0.75)
    exact_logits[1, 3] = math.log(0.25)

    loss_exact = sparse_topk_kl_loss(exact_logits, topk_ids, topk_lps, topk_mask, mode=mode)
    assert loss_exact.shape == (2,)
    assert torch.allclose(loss_exact, torch.zeros(2), atol=1e-5)

    # Mismatch: student puts peak probability on WRONG off-support token 12!
    wrong_logits = torch.zeros((2, vocab), dtype=torch.float32, requires_grad=True)
    with torch.no_grad():
        wrong_logits[:, 12] = 4.0
    loss_mis = sparse_topk_kl_loss(wrong_logits, topk_ids, topk_lps, topk_mask, mode=mode)
    assert bool((loss_mis > 0.1).all())
    assert bool(torch.isfinite(loss_mis).all())
    loss_mis.sum().backward()
    assert wrong_logits.grad is not None
    assert bool(torch.isfinite(wrong_logits.grad).all())
    # Off-support wrong token 12 must receive positive gradient (so gradient descent pushes its logit DOWN),
    # while teacher top-1 token (id 2 on row 0, id 1 on row 1) must receive negative gradient (pushed UP)!
    assert float(wrong_logits.grad[0, 12]) > 0.0
    assert float(wrong_logits.grad[0, 2]) < 0.0
    assert float(wrong_logits.grad[1, 12]) > 0.0
    assert float(wrong_logits.grad[1, 1]) < 0.0

    # All-invalid row returns exact 0.0 with zero NaN and zero gradient.
    empty_mask = torch.zeros_like(topk_mask)
    g_logits = torch.randn((2, vocab), dtype=torch.float32, requires_grad=True)
    loss_empty = sparse_topk_kl_loss(g_logits, topk_ids, topk_lps, empty_mask, mode=mode)
    assert torch.equal(loss_empty, torch.zeros(2))
    loss_empty.sum().backward()
    assert torch.equal(g_logits.grad, torch.zeros_like(g_logits))


def test_combined_distill_loss_zero_hard_ce_on_on_policy_failures():
    vocab = 12
    logits_base = torch.randn((4, vocab), dtype=torch.float32)
    # Row 0: passing aligned, Row 1: passing unaligned, Row 2: failure aligned, Row 3: failure unaligned
    topk_ids = torch.tensor([[1, 2], [0, 0], [3, 4], [0, 0]], dtype=torch.long)
    topk_lps = torch.tensor(
        [
            [math.log(0.7), math.log(0.3)],
            [float('-inf'), float('-inf')],
            [math.log(0.8), math.log(0.2)],
            [float('-inf'), float('-inf')],
        ],
        dtype=torch.float32,
    )
    topk_mask = torch.tensor([[True, True], [False, False], [True, True], [False, False]], dtype=torch.bool)
    on_policy = torch.tensor([False, False, True, True], dtype=torch.bool)

    targets_a = torch.tensor([1, 5, 9, 10], dtype=torch.long)
    targets_b = torch.tensor([1, 5, 7, 11], dtype=torch.long)  # different wrong actions on failure rows 2 & 3

    logits_a = logits_base.clone().requires_grad_(True)
    tot_a, kl_a, ce_a, al_a = combined_distill_loss(
        logits_a, targets_a, topk_ids, topk_lps, topk_mask, kl_weight=0.7, on_policy_only=on_policy,
    )
    tot_a.sum().backward()

    logits_b = logits_base.clone().requires_grad_(True)
    tot_b, kl_b, ce_b, al_b = combined_distill_loss(
        logits_b, targets_b, topk_ids, topk_lps, topk_mask, kl_weight=0.7, on_policy_only=on_policy,
    )
    tot_b.sum().backward()

    # Exact passing row formulas:
    assert torch.isclose(tot_a[0], 0.7 * kl_a[0] + 0.3 * ce_a[0], atol=1e-6)
    assert torch.isclose(tot_a[1], ce_a[1], atol=1e-6)
    # Exact failure row formulas: PURE sparse_kl on aligned row 2, exact 0.0 on unaligned row 3, ZERO hard CE!
    assert torch.isclose(tot_a[2], kl_a[2], atol=1e-6)
    assert float(tot_a[3].detach()) == 0.0
    assert float(ce_a[2].detach()) == 0.0 and float(ce_a[3].detach()) == 0.0
    # Changing the wrong action target on on_policy_only rows MUST NOT change loss or gradients at all!
    assert torch.allclose(tot_a, tot_b, atol=0.0)
    assert torch.allclose(logits_a.grad[2], logits_b.grad[2], atol=0.0)
    assert torch.equal(logits_a.grad[3], torch.zeros(vocab))


# --------------------------------------------------------------------------- 3. exp0_sft.py Integration Test


class _TinyCausalLM(nn.Module):
    def __init__(self, vocab_size: int = 32, hidden_size: int = 24) -> None:
        super().__init__()
        self.embed = nn.Embedding(vocab_size, hidden_size)
        self.proj = nn.Linear(hidden_size, hidden_size)
        self.lm_head = nn.Linear(hidden_size, vocab_size, bias=False)

    def forward_hidden(self, ids: torch.Tensor) -> torch.Tensor:
        return torch.tanh(self.proj(self.embed(ids)))


def test_exp0_sft_step_backward_and_sidecar_distillation_converges(tmp_path: Path):
    torch.manual_seed(42)
    vocab_size = 32
    model = _TinyCausalLM(vocab_size=vocab_size, hidden_size=24)

    # Passing episode + on-policy failure episode (student predicted wrong tokens [20, 21, 22],
    # while teacher top-K wants [5, 6, 7]).
    pass_prompt = np.asarray([1, 2, 3, 4], dtype=np.int64)
    pass_sample = np.asarray([5, 6, 7], dtype=np.int64)
    fail_prompt = np.asarray([1, 8, 9, 10], dtype=np.int64)
    fail_sample = np.asarray([20, 21, 22], dtype=np.int64)

    pass_aligned = AlignedTopKTargets(
        seq_len=3,
        k=2,
        positions=np.asarray([0, 1, 2], dtype=np.int32),
        ids=np.asarray([[5, 11], [6, 12], [7, 13]], dtype=np.int32),
        logprobs=np.asarray(
            [
                [math.log(0.8), math.log(0.2)],
                [math.log(0.75), math.log(0.25)],
                [math.log(0.9), math.log(0.1)],
            ],
            dtype=np.float32,
        ),
        valid_mask=np.ones((3, 2), dtype=bool),
    )
    fail_aligned = AlignedTopKTargets(
        seq_len=3,
        k=2,
        positions=np.asarray([0, 1], dtype=np.int32),  # pos 2 intentionally unaligned -> 0 loss, NOT hard CE!
        ids=np.asarray([[5, 6], [6, 7]], dtype=np.int32),
        logprobs=np.asarray(
            [
                [math.log(0.85), math.log(0.15)],
                [math.log(0.80), math.log(0.20)],
            ],
            dtype=np.float32,
        ),
        valid_mask=np.ones((2, 2), dtype=bool),
    )

    sidecar_path = write_topk_sidecar(
        tmp_path / 'topk_sidecar.jsonl',
        [
            {
                'prompt_sha256': token_ids_sha256(pass_prompt),
                'sample_sha256': token_ids_sha256(pass_sample),
                'seq_len': len(pass_sample),
                'on_policy_only': False,
                'teacher_topk': pack_aligned_topk(pass_aligned),
            },
            {
                'prompt_sha256': token_ids_sha256(fail_prompt),
                'sample_sha256': token_ids_sha256(fail_sample),
                'seq_len': len(fail_sample),
                'on_policy_only': True,
                'teacher_topk': pack_aligned_topk(fail_aligned),
            },
        ],
    )

    episodes = [
        {
            'task_id': 'task_pass',
            'round': 'teacher:0',
            'rows': [{'invocation': 'root', 'index': 0, 'prompt': pass_prompt, 'sample': pass_sample}],
        },
        {
            'task_id': 'task_fail',
            'round': 'student_fail:0',
            'rows': [{'invocation': 'root', 'index': 0, 'prompt': fail_prompt, 'sample': fail_sample}],
        },
    ]
    chains = exp0_sft.chains_of(episodes)
    attach_report = exp0_sft.attach_tinker_topk_sidecar(chains, sidecar_path)
    assert attach_report['matched_segments'] == 2
    assert attach_report['aligned_tokens'] == 5
    assert attach_report['on_policy_segments'] == 1
    assert exp0_sft.chains_have_tinker_topk(chains)

    # Verify chain_mass: passing chain = 3.0, on_policy_only chain = 2.0 (only 2 aligned positions, NOT 3!).
    assert exp0_sft.chain_mass(chains[0]) == 3.0
    assert exp0_sft.chain_mass(chains[1]) == 2.0

    opt = torch.optim.AdamW(model.parameters(), lr=5e-2)
    forward = lambda m, ids: m.forward_hidden(ids)
    denom = sum(exp0_sft.chain_mass(c) for c in chains)

    kl_history: list[float] = []
    for _ in range(12):
        opt.zero_grad(set_to_none=True)
        topk_step = {'kl_weight': 0.7, 'ce_weight': None, 'temperature': 1.0, 'mode': 'forward'}
        loss_sum, computed = exp0_sft.step_backward(
            model,
            forward,
            chains,
            denom,
            pack_tokens=0,
            activation_gb=0.0,
            share_prefix_tokens=0,
            fast=False,
            tinker_topk=topk_step,
        )
        assert math.isfinite(loss_sum)
        assert computed == len(chains[0]['ids']) + len(chains[1]['ids'])
        assert topk_step['aligned_tokens'] == 5
        assert topk_step['on_policy_tokens'] == 2
        mean_kl = topk_step['kl_loss'] / max(1e-9, topk_step['kl_weight_mass'])
        assert math.isfinite(mean_kl)
        kl_history.append(mean_kl)
        opt.step()

    assert kl_history[-1] < kl_history[0] * 0.4, f'Expected KL to drop sharply, got {kl_history}'

    # Verify failure chain learned teacher token 5 at position 0 (NOT wrong student token 20)!
    with torch.no_grad():
        h_fail = model.forward_hidden(torch.from_numpy(chains[1]['ids']))
        logits_pos0 = model.lm_head(h_fail[len(fail_prompt) - 1])
        assert float(logits_pos0[5]) > float(logits_pos0[20]) + 1.0


# --------------------------------------------------------------------------- 4. Pre-Scorer CLI Integration Test


class _FakeModelInput:
    def __init__(self, tokens: list[int]) -> None:
        self.tokens = list(tokens)

    @classmethod
    def from_ints(cls, tokens: list[int]) -> _FakeModelInput:
        return cls(tokens)


class _FakeSamplingParams:
    def __init__(self, **kwargs) -> None:
        self.kwargs = kwargs


class _FakeFuture:
    def __init__(self, val) -> None:
        self._val = val

    def result(self, timeout=None):
        return self._val


def test_prescorer_scores_passing_and_failures_and_reuses_piggyback():
    t_tok = _MockH200kTokenizer()
    s_tok = _MockHFStudentTokenizer()
    calls: list[dict] = []

    class _FakeSampler:
        def sample(
            self,
            prompt,
            num_samples=1,
            sampling_params=None,
            include_prompt_logprobs=False,
            topk_prompt_logprobs=0,
            prompt_logprobs_last_n=None,
        ):
            calls.append({
                'len': len(prompt.tokens),
                'include_prompt_logprobs': include_prompt_logprobs,
                'topk_prompt_logprobs': topk_prompt_logprobs,
                'last_n': prompt_logprobs_last_n,
            })
            # Return top-K prompt logprobs for each token in prompt.
            topk_rows = [None]
            for tid in prompt.tokens[1:]:
                topk_rows.append([(int(tid), math.log(0.85)), (11 if int(tid) != 11 else 12, math.log(0.15))])
            return _FakeFuture(SimpleNamespace(topk_prompt_logprobs=topk_rows))

    code = 'def foo(x):\n    return x + 1'
    t_comp_piggy = t_tok.encode_ordinary(code)
    raw_piggy = pack_raw_teacher_topk(
        [[(tid, math.log(0.9)), (11 if tid != 11 else 12, math.log(0.1))] for tid in t_comp_piggy],
        k=16,
    )

    episodes = [
        {
            'task_id': 'pass_api',
            'split': 'train',
            'passed': True,
            'turns': [{
                'turn_index': 0,
                'messages': [{'role': 'user', 'content': 'write foo'}],
                'target': {'role': 'assistant', 'content': code},
            }],
        },
        {
            'task_id': 'fail_on_policy',
            'split': 'train',
            'passed': False,
            'turns': [{
                'turn_index': 0,
                'messages': [{'role': 'user', 'content': 'write foo'}],
                'target': {'role': 'assistant', 'content': code},
            }],
        },
        {
            'task_id': 'pass_piggyback',
            'split': 'train',
            'passed': True,
            'turns': [{
                'turn_index': 0,
                'messages': [{'role': 'user', 'content': 'write foo'}],
                'target': {'role': 'assistant', 'content': code},
                'completion_ids': t_comp_piggy,
                'topk_sample_logprobs': raw_piggy,
            }],
        },
    ]

    enriched, sidecar, stats = stkd.score_episodes_with_tinker_topk(
        episodes,
        sampling_client=_FakeSampler(),
        teacher_tokenizer=t_tok,
        student_tokenizer=s_tok,
        teacher_renderer=None,
        k=32,  # must clamp to 20!
        on_policy_failures=True,
        model_input_cls=_FakeModelInput,
        sampling_params_cls=_FakeSamplingParams,
    )

    assert len(calls) == 2  # pass_piggyback reused piggybacked top-K with ZERO API calls!
    assert all(c['include_prompt_logprobs'] is True for c in calls)
    assert all(c['topk_prompt_logprobs'] == 20 for c in calls)
    assert stats['turns_scored_api'] == 2
    assert stats['turns_reused_piggyback'] == 1
    assert stats['on_policy_failure_turns'] == 1
    assert len(sidecar) == 3
    by_task = {e['task_id']: e for e in sidecar}
    assert by_task['pass_api']['on_policy_only'] is False
    assert by_task['fail_on_policy']['on_policy_only'] is True
    assert by_task['pass_piggyback']['on_policy_only'] is False
    assert enriched[1]['on_policy_only'] is True
    assert enriched[1]['turns'][0]['on_policy_only'] is True


# --------------------------------------------------------------------------- 5. sleep_compiler.py Wiring Tests


def _make_minimal_domain(tmp_path: Path) -> Path:
    domain = tmp_path / 'domains' / 'demo'
    pdir = domain / 'packages' / 'pkg-a'
    pdir.mkdir(parents=True)
    (pdir / 'SKILL.md').write_text('# pkg-a\n', encoding='utf-8')
    return domain


def _make_run_dir(tmp_path: Path, n_episodes: int = 10) -> Path:
    run_dir = tmp_path / 'run-01'
    run_dir.mkdir(parents=True)
    rows = [
        {
            'schema': 'natlang.rollout/1',
            'episode_id': f'ep_{i}',
            'task_id': f't_{i}',
            'source_group': f'sg_{i}',
            'domain': 'demo',
            'split': 'train',
            'passed': True,
            'mounted_packages': ['pkg-a'],
            'turns': [{
                'turn_index': 0,
                'messages': [{'role': 'user', 'content': f'q {i}'}],
                'target': {'role': 'assistant', 'content': f'a {i}'},
            }],
        }
        for i in range(n_episodes)
    ]
    (run_dir / 'executor_rollouts.jsonl').write_text(
        ''.join(json.dumps(r) + '\n' for r in rows),
        encoding='utf-8',
    )
    return run_dir


def _sample_identity() -> dict[str, str]:
    return {
        'architecture': 'lfm3-1.7b',
        'checkpoint_sha256': 'a' * 64,
        'embedding_weight_sha256': 'b' * 64,
        'tokenizer_fingerprint': 'c' * 64,
    }


def _write_fake_factors(fdir: Path, identity: dict[str, str]) -> None:
    fdir.mkdir(parents=True, exist_ok=True)
    tensors = {
        'lora_A.model.layers.0.self_attn.q_proj.weight': torch.randn(4, 8, dtype=torch.float32),
        'lora_B.model.layers.0.self_attn.q_proj.weight': torch.randn(8, 4, dtype=torch.float32),
    }
    torch.save({'tensors': tensors}, fdir / 'lora_factors.pt')
    (fdir / 'policy_manifest.json').write_text(
        json.dumps({
            'base_native_identity': identity,
            'adapter_factors_file': 'lora_factors.pt',
            'adapter_spec': {'rank': 4, 'alpha': 4.0},
        }),
        encoding='utf-8',
    )


def test_sleep_compiler_wires_tinker_topk_sidecar_and_cleans_up(tmp_path: Path):
    domain = _make_minimal_domain(tmp_path)
    run_dir = _make_run_dir(tmp_path, n_episodes=10)
    identity = _sample_identity()
    captured_cmds: list[list[str]] = []

    def _fake_scorer(*, dataset_path, sidecar_out, base_model, sampler, k, key_file):
        assert k == 16
        assert sampler == 'tinker://custom-inkling-sampler'
        write_topk_sidecar(sidecar_out, [{'sample_sha256': '0' * 64, 'seq_len': 2, 'teacher_topk': {'pos': [0], 'ids': [[1]], 'lps': [[0.0]]}}])
        return {'sidecar_entries': 1, 'aligned_positions_total': 10}

    def _fake_train(cmd, **kwargs):
        captured_cmds.append(list(cmd))
        fdir = Path(cmd[cmd.index('--export-factors-dir') + 1])
        _write_fake_factors(fdir, identity)
        return subprocess.CompletedProcess(args=cmd, returncode=0, stdout='ok', stderr='')

    with mock.patch.object(sleep_compiler.subprocess, 'run', side_effect=_fake_train):
        report = sleep_compiler.run_sleep_compile(
            domain_root=domain,
            run_dirs=[run_dir],
            train_adapters=True,
            lora_rank=4,
            base_model='models/base',
            checkpoint='models/ckpt.pt',
            base_native_identity=identity,
            hkb_test_trigram_encoder=True,
            run_consolidate=False,
            build_meta_bank=False,
            tinker_topk_distill=True,
            tinker_topk_sampler='tinker://custom-inkling-sampler',
            tinker_topk_scorer=_fake_scorer,
        )

    assert len(captured_cmds) == 1
    cmd = captured_cmds[0]
    assert '--tinker-topk-sidecar' in cmd
    assert '--tinker-topk-kl-weight' in cmd
    sidecar_arg = Path(cmd[cmd.index('--tinker-topk-sidecar') + 1])
    assert not sidecar_arg.exists(), 'sidecar scratch file must be cleaned up after .nnt release'
    assert report['packages_ready_for_lora'][0]['tinker_topk_distill']['used'] is True


def test_sleep_compiler_gracefully_skips_when_offline_or_opted_out(tmp_path: Path, capsys):
    domain = _make_minimal_domain(tmp_path)
    run_dir = _make_run_dir(tmp_path, n_episodes=10)
    identity = _sample_identity()
    captured_cmds: list[list[str]] = []

    def _failing_scorer(**kwargs):
        raise ConnectionError('offline test network')

    def _fake_train(cmd, **kwargs):
        captured_cmds.append(list(cmd))
        fdir = Path(cmd[cmd.index('--export-factors-dir') + 1])
        _write_fake_factors(fdir, identity)
        return subprocess.CompletedProcess(args=cmd, returncode=0, stdout='ok', stderr='')

    with mock.patch.object(sleep_compiler.subprocess, 'run', side_effect=_fake_train):
        report = sleep_compiler.run_sleep_compile(
            domain_root=domain,
            run_dirs=[run_dir],
            train_adapters=True,
            lora_rank=4,
            base_model='models/base',
            checkpoint='models/ckpt.pt',
            base_native_identity=identity,
            hkb_test_trigram_encoder=True,
            run_consolidate=False,
            build_meta_bank=False,
            tinker_topk_distill=True,
            tinker_topk_scorer=_failing_scorer,
        )

    assert len(captured_cmds) == 1
    assert '--tinker-topk-sidecar' not in captured_cmds[0]
    assert report['packages_ready_for_lora'][0]['status'] == 'trained'
    assert report['packages_ready_for_lora'][0]['tinker_topk_distill']['reason'] == 'prescore_error'
    err_out = capsys.readouterr().err
    assert 'sleep_tinker_topk_skipped' in err_out

    # Verify CLI --no-tinker-topk-distill opt-out parses cleanly.
    args = sleep_compiler.parse_args(['domains/demo', '--no-tinker-topk-distill'])
    assert args.tinker_topk_distill is False


# --------------------------------------------------------------------------- 6. tinker_rl_loop.py Piggyback Capture Tests


def test_tinker_rl_loop_proxy_piggyback_topk_capture_and_fallback(tmp_path: Path):
    sample_kwargs_seen: list[dict] = []

    class _FakeSamplerWithTopK:
        def sample(self, mi, num_samples=1, sampling_params=None, topk_sample_logprobs=0):
            sample_kwargs_seen.append({'topk_sample_logprobs': topk_sample_logprobs})
            seq = SimpleNamespace(
                tokens=[1, 2],
                logprobs=[-0.1, -0.2],
                stop_reason='stop',
                topk_logprobs=[
                    [(1, -0.1), (3, -2.3)],
                    [(2, -0.2), (4, -1.8)],
                ],
            )
            return _FakeFuture(SimpleNamespace(sequences=[seq]))

    class _LegacySamplerNoTopK:
        def sample(self, mi, num_samples=1, sampling_params=None):
            seq = SimpleNamespace(tokens=[1, 2], logprobs=[-0.1, -0.2], stop_reason='stop')
            return _FakeFuture(SimpleNamespace(sequences=[seq]))

    t_tok = _MockH200kTokenizer()
    fake_renderer = SimpleNamespace(stop=lambda: [200010])
    fake_mi = _FakeModelInput([10, 11])
    fake_parser = object()

    with (
        mock.patch.object(tinker_rl_loop, 'render_oai_request_to_inkling', return_value=(fake_mi, [10, 11], fake_parser)),
        mock.patch.object(
            tinker_rl_loop,
            'parse_inkling_tokens_to_oai_message',
            return_value={'role': 'assistant', 'content': 'def foo'},
        ),
    ):
        proxy = tinker_rl_loop.TinkerSamplingProxy(
            _FakeSamplerWithTopK(),
            fake_renderer,
            t_tok,
            capture_topk_logprobs=16,
        )
        resp = proxy._handle_chat_completion(
            'ep1',
            {
                'messages': [{'role': 'user', 'content': 'hi'}],
                'x_natlang_rl_capture': True,
            },
        )
        assert sample_kwargs_seen == [{'topk_sample_logprobs': 16}]
        turns = proxy.pop_captures('ep1')
        assert len(turns) == 1
        assert 'topk_sample_logprobs' in turns[0]
        assert 'topk_sample_logprobs' in resp['x_natlang_rl_capture']
        unpacked = unpack_raw_teacher_topk(turns[0]['topk_sample_logprobs'])
        assert len(unpacked) == 2
        assert unpacked[0][0][0] == 1 and unpacked[1][0][0] == 2

        # TrajectoryRecorder persists topk_sample_logprobs into recorded-rollouts.jsonl cleanly.
        rec_path = tmp_path / 'recorded-rollouts.jsonl'
        recorder = TrajectoryRecorder(rec_path)
        recorder.record_episode(
            task_id='t1',
            turns=turns,
            score=RubricScore(family='repo_swe', reward=1.0, passed=True, timed_out=False, components={}),
        )
        saved = json.loads(rec_path.read_text(encoding='utf-8').splitlines()[0])
        assert 'topk_sample_logprobs' in saved['turns'][0]

        # Legacy sampler without topk_sample_logprobs kwarg falls back without raising TypeError.
        legacy_proxy = tinker_rl_loop.TinkerSamplingProxy(
            _LegacySamplerNoTopK(),
            fake_renderer,
            t_tok,
            capture_topk_logprobs=16,
        )
        legacy_proxy._handle_chat_completion('ep2', {'messages': [{'role': 'user', 'content': 'hi'}]})
        legacy_turns = legacy_proxy.pop_captures('ep2')
        assert len(legacy_turns) == 1
        assert 'topk_sample_logprobs' not in legacy_turns[0]

    # Verify CLI default-off (avoids unused localhost JSON overhead) and --capture-topk-logprobs opt-in.
    args_default = tinker_rl_loop.parse_args(['--work', str(tmp_path)])
    assert args_default.capture_topk_logprobs is False
    assert args_default.topk_sample_logprobs == 16
    args_on = tinker_rl_loop.parse_args(['--work', str(tmp_path), '--capture-topk-logprobs'])
    assert args_on.capture_topk_logprobs is True
    args_off = tinker_rl_loop.parse_args(['--work', str(tmp_path), '--no-capture-topk-logprobs'])
    assert args_off.capture_topk_logprobs is False


def test_exp0_sft_validation_loss_excludes_on_policy_only_and_falls_back_cleanly():
    """exp0_sft validation_loss must exclude on_policy_only=True failure chains/segments and fall back cleanly if empty."""
    import exp0_sft

    torch.manual_seed(23)
    vocab, hidden = 24, 12

    class _ToyModel(torch.nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.embed = torch.nn.Embedding(vocab, hidden)
            self.lm_head = torch.nn.Linear(hidden, vocab, bias=False)

        def forward_hidden(self, ids: torch.Tensor, _lengths=None, _imports=None) -> torch.Tensor:
            return self.embed(ids)

    model = _ToyModel().eval()
    forward = lambda m, ids, lengths=None, imports=None: m.forward_hidden(ids, lengths, imports)

    p_pass = np.array([1, 2, 3], dtype=np.int32)
    s_pass = np.array([4, 5, 6], dtype=np.int32)
    p_fail = np.array([7, 8, 9], dtype=np.int32)
    s_fail_a = np.array([10, 11, 12], dtype=np.int32)
    s_fail_b = np.array([15, 16, 17], dtype=np.int32)

    pass_chain = {
        'ids': np.concatenate([p_pass, s_pass]),
        'segs': [(len(p_pass), len(s_pass), {'sample': s_pass})],
    }
    fail_chain_level = {
        'on_policy_only': True,
        'ids': np.concatenate([p_fail, s_fail_a]),
        'segs': [(len(p_fail), len(s_fail_a), {'sample': s_fail_a})],
    }
    fail_seg_level_a = {
        'ids': np.concatenate([p_pass, s_pass, s_fail_a]),
        'segs': [
            (len(p_pass), len(s_pass), {'sample': s_pass, 'on_policy_only': False}),
            (len(p_pass) + len(s_pass), len(s_fail_a), {'sample': s_fail_a, 'on_policy_only': True}),
        ],
    }
    fail_seg_level_b = {
        'ids': np.concatenate([p_pass, s_pass, s_fail_b]),
        'segs': [
            (len(p_pass), len(s_pass), {'sample': s_pass, 'on_policy_only': False}),
            (len(p_pass) + len(s_pass), len(s_fail_b), {'sample': s_fail_b, 'on_policy_only': True}),
        ],
    }

    pure_pass_loss = exp0_sft.validation_loss(model, forward, [pass_chain])
    stats_a: dict = {}
    mixed_loss_a = exp0_sft.validation_loss(
        model, forward, [pass_chain, fail_chain_level, fail_seg_level_a], stats=stats_a,
    )
    stats_b: dict = {}
    mixed_loss_b = exp0_sft.validation_loss(
        model, forward, [pass_chain, fail_chain_level, fail_seg_level_b], stats=stats_b,
    )

    # Validation loss matches pure passing segments exactly; mutating failure targets has ZERO effect.
    assert mixed_loss_a == pytest.approx(pure_pass_loss, abs=1e-6)
    assert mixed_loss_b == pytest.approx(pure_pass_loss, abs=1e-6)
    assert stats_a['val_skipped_on_policy_only'] == 2
    assert stats_a['val_skipped_on_policy_only_chains'] == 1
    assert stats_a['val_fallback_all_on_policy_only'] is False

    # _evaluate_val_sets logs val_skipped_on_policy_only cleanly and handles all-on_policy_only fallback.
    eval_rec = exp0_sft._evaluate_val_sets(
        model,
        forward,
        {
            'mixed': [pass_chain, fail_chain_level, fail_seg_level_a],
            'only_fail': [fail_chain_level],
        },
        pack_tokens=0,
        student_top_p=1.0,
    )
    assert eval_rec['val_loss:mixed'] == pytest.approx(pure_pass_loss, abs=1e-6)
    assert eval_rec['val_skipped_on_policy_only:mixed'] == 2
    assert 'val_fallback_all_on_policy_only:mixed' not in eval_rec
    assert math.isfinite(eval_rec['val_loss:only_fail']) and eval_rec['val_loss:only_fail'] > 0.0
    assert eval_rec['val_skipped_on_policy_only:only_fail'] == 1
    assert eval_rec['val_fallback_all_on_policy_only:only_fail'] is True
    assert eval_rec['val_skipped_on_policy_only'] == 3

