"""CPU unit tests for the Modern System-1 Decision Head (Phases 1-3).

Covers:
  - Phase 1: 1-pass vs multi-pass scoring equivalence on Python native (`native_learning._score_rendered`)
    and mocked SGLang (`sglang_actor._sglang_score_bound` via `token_ids_logprob`), including duplicate
    token IDs, fallback when `output_token_ids_logprobs` is absent, and multi-token fallback.
  - Phase 2: Margin + Brier calibrated decision loss (`common/decision_objective.py`) and 1-pass vs
    multi-doc `exp0_sft.decision_backward` numerical & gradient equality.
  - Phase 3: Label alphabet, label prompt rendering + permutation, bucketed temperature calibration,
    split-conformal finite-sample margin threshold, and `decision_head.json` export.
"""
from __future__ import annotations

import json
import math
import sys
import threading
import types
from pathlib import Path

import numpy as np
import pytest
import torch
import torch.nn as nn
import torch.nn.functional as F

REPO = Path(__file__).resolve().parents[2]
for _p in (str(REPO / 'training' / 'neuralese'), str(REPO / 'scripts' / 'neuralese_data')):
    if _p not in sys.path:
        sys.path.insert(0, _p)


# --------------------------------------------------------------------------- Phase 1: Native single-pass scoring


class _FakeNativeEngine:
    """Minimal native engine stub with deterministic logits and forward call counter."""

    def __init__(self, vocab_size: int = 32, seed: int = 7):
        gen = torch.Generator().manual_seed(seed)
        self.base_logits = torch.randn(1, vocab_size, generator=gen, dtype=torch.float32)
        self.step_logits = torch.randn(vocab_size, vocab_size, generator=gen, dtype=torch.float32)
        self.actor_export_default = {'kind': 'exact', 'format': 'native-bf16', 'sha256': 'a' * 64}
        self.forward_calls = 0

    def _native_prefill(self, sequence):
        sequence.cache = {'pos': 3}
        sequence.logits = self.base_logits.clone()
        sequence.native_imports = []
        sequence.native_rl_policy = {'checkpoint_sha256': 'b' * 64}
        sequence.native_rl_adapter_binding = None
        sequence.native_guidance_receipt = None
        sequence.native_rl_prompt = [1, 2, 3]
        sequence.native_served_policy = None

    def _native_forward(self, tokens, cache):
        self.forward_calls += 1
        tok = int(tokens[-1])
        return {'cache': {'pos': cache['pos'] + len(tokens)}, 'h_final': self.step_logits[tok:tok + 1]}

    def _native_logits(self, h_final):
        return h_final


def test_native_single_pass_matches_multipass_with_zero_extra_forwards(monkeypatch):
    from natlang_neuralese.serve import native_learning

    plan = [('tokens', [1, 2, 3])]
    item = {'messages': [{'role': 'user', 'content': 'pick'}], 'native_recording': True}
    continuations = [[4], [9], [15], [9]]  # includes duplicate token ID 9
    alternatives = [[], [[12]], [], []]     # includes 1-token split alternative

    monkeypatch.setenv('NATLANG_NATIVE_SINGLE_PASS_SCORE', '0')
    eng_multi = _FakeNativeEngine()
    res_multi = native_learning._score_rendered(eng_multi, item, plan, continuations, None, alternatives=alternatives)
    assert eng_multi.forward_calls == 5

    monkeypatch.setenv('NATLANG_NATIVE_SINGLE_PASS_SCORE', '1')
    eng_single = _FakeNativeEngine()
    res_single = native_learning._score_rendered(eng_single, item, plan, continuations, None, alternatives=alternatives)
    assert eng_single.forward_calls == 0

    assert res_single['tokens'] == res_multi['tokens'] == [1, 1, 1, 1]
    assert res_single['native_decision_capture'] == res_multi['native_decision_capture']
    assert res_single['split_tokenization'] == res_multi['split_tokenization'] is True
    assert res_single['tokenizations'] == res_multi['tokenizations'] == [1, 2, 1, 1]
    for a, b in zip(res_single['log_probs'], res_multi['log_probs']):
        assert abs(a - b) < 1e-5


def test_native_multitoken_falls_back_to_step_loop(monkeypatch):
    from natlang_neuralese.serve import native_learning

    monkeypatch.setenv('NATLANG_NATIVE_SINGLE_PASS_SCORE', '1')
    eng = _FakeNativeEngine()
    res = native_learning._score_rendered(
        eng, {'messages': []}, [('tokens', [1, 2, 3])], [[4], [5, 6]], None
    )
    assert eng.forward_calls == 3  # 1 + 2 tokens stepped through _native_forward
    assert res['tokens'] == [1, 2]


# --------------------------------------------------------------------------- Phase 1: SGLang single-pass scoring


def _make_fake_sglang_engine(logprob_table: dict[int, float], *, return_output_ids_logprobs: bool = True):
    from natlang_neuralese.serve.sglang_actor import SglangEngine

    eng = object.__new__(SglangEngine)
    eng._sglang_lock = threading.Lock()
    eng.sglang_requests = 0
    eng.sglang_warm_openings = False
    eng.sglang_actor_export = {'kind': 'exact', 'format': 'sglang-hf-bf16', 'sha256': 'c' * 64}
    eng.rl_policy_binding = {'checkpoint_sha256': 'd' * 64}
    eng.sent_requests = []

    def _sglang_prompt(seq):
        seq.native_imports = []
        seq.sglang_imports = []
        seq.native_rl_policy = {'checkpoint_sha256': 'd' * 64}
        seq.native_rl_adapter_binding = None
        seq.native_guidance_receipt = None
        seq.native_rl_prompt = [10, 11, 12]
        return [10, 11, 12]

    def _sglang_generate(body):
        eng.sent_requests.append(body)
        if 'token_ids_logprob' in body:
            meta = {'prompt_tokens': len(body['input_ids']), 'cached_tokens': 0}
            if return_output_ids_logprobs:
                meta['output_token_ids_logprobs'] = [
                    [(logprob_table[tok], tok, None) for tok in body['token_ids_logprob']]
                ]
            return {'meta_info': meta}
        start = body['logprob_start_len']
        cont = body['input_ids'][start + 1:]
        return {
            'meta_info': {
                'prompt_tokens': len(body['input_ids']),
                'cached_tokens': start,
                'input_token_logprobs': [[None, body['input_ids'][start], None]]
                + [[logprob_table[tok], tok, None] for tok in cont],
            }
        }

    eng._sglang_prompt = _sglang_prompt
    eng._sglang_generate = _sglang_generate
    eng._map_threads = lambda fn, items: [fn(x) for x in items]
    return eng


def test_sglang_single_pass_one_request_and_exact_parity(monkeypatch):
    from natlang_neuralese.serve.native_learning import decision_request

    table = {20: -0.35, 21: -1.75, 22: -2.40, 23: -3.10}
    item = {'messages': [{'role': 'user', 'content': 'choose'}], 'native_recording': True}
    plan = [('tokens', [10, 11, 12])]
    continuations = [[20], [21], [20], [22]]  # duplicate token ID 20
    alternatives = [[], [[23]], [], []]       # 1-token alternative

    monkeypatch.setenv('NATLANG_SGLANG_SINGLE_PASS_SCORE', '0')
    eng_multi = _make_fake_sglang_engine(table)
    res_multi = eng_multi._sglang_score_bound(
        item, plan, continuations, decision_request(item, None), None, alternatives=alternatives
    )
    assert len(eng_multi.sent_requests) == 5

    monkeypatch.setenv('NATLANG_SGLANG_SINGLE_PASS_SCORE', '1')
    eng_single = _make_fake_sglang_engine(table)
    res_single = eng_single._sglang_score_bound(
        item, plan, continuations, decision_request(item, None), None, alternatives=alternatives
    )
    assert len(eng_single.sent_requests) == 1
    req = eng_single.sent_requests[0]
    assert req['input_ids'] == [10, 11, 12]
    assert req['return_logprob'] is True
    assert req['sampling_params']['max_new_tokens'] == 1
    assert req['token_ids_logprob'] == [20, 21, 22, 23]  # deduplicated in order

    assert res_single['tokens'] == res_multi['tokens'] == [1, 1, 1, 1]
    assert res_single['native_decision_capture'] == res_multi['native_decision_capture']
    for a, b in zip(res_single['log_probs'], res_multi['log_probs']):
        assert abs(a - b) < 1e-6


def test_sglang_single_pass_clean_fallback_when_output_token_ids_logprobs_missing(monkeypatch):
    from natlang_neuralese.serve.native_learning import decision_request

    table = {20: -0.4, 21: -1.9}
    item = {'messages': [{'role': 'user', 'content': 'choose'}]}
    plan = [('tokens', [10, 11, 12])]
    continuations = [[20], [21]]

    monkeypatch.setenv('NATLANG_SGLANG_SINGLE_PASS_SCORE', '1')
    eng = _make_fake_sglang_engine(table, return_output_ids_logprobs=False)
    res = eng._sglang_score_bound(item, plan, continuations, decision_request(item, None), None)
    assert len(eng.sent_requests) == 3  # 1 attempted single-pass + 2 multi-request fallback
    assert res['log_probs'] == pytest.approx([-0.4, -1.9])


# --------------------------------------------------------------------------- Phase 2: Margin + Brier objective & 1-pass backward


def test_decision_objective_margin_brier_and_metrics():
    from natlang_neuralese.common.decision_objective import decision_loss, decision_loss_to_goal, decision_metrics

    # Backwards-compatible default (margin_weight=0, brier_weight=0) equals pure CE
    scores = torch.tensor([1.0, 2.5, -0.5], dtype=torch.float32, requires_grad=True)
    ce_only = decision_loss(scores, rule='logLoss', probabilities=[1.0, 0.0, 0.0])
    ref_ce = -torch.log_softmax(scores, 0)[0]
    torch.testing.assert_close(ce_only, ref_ce, atol=1e-6, rtol=1e-6)

    # Margin + Brier loss matches exact formula on wrong confident prediction (true=0, hardest other=1)
    combined = decision_loss(
        scores, rule='logLoss', probabilities=[1.0, 0.0, 0.0],
        margin_weight=0.25, margin_target=2.0, brier_weight=0.10,
    )
    probs = torch.softmax(scores, 0)
    goal = torch.tensor([1.0, 0.0, 0.0])
    expected_margin = F.relu(torch.tensor(2.0) - (scores[0] - scores[1]))  # relu(2 - (1.0 - 2.5)) = 3.5
    expected_brier = ((probs - goal) ** 2).sum()
    expected = ref_ce + 0.25 * expected_margin + 0.10 * expected_brier
    torch.testing.assert_close(combined, expected, atol=1e-6, rtol=1e-6)

    # decision_loss_to_goal matches identically (including soft targets)
    soft_goal = torch.tensor([0.8, 0.15, 0.05])
    g_loss = decision_loss_to_goal(scores, soft_goal, rule='logLoss', margin_weight=0.25, margin_target=2.0, brier_weight=0.10)
    assert float(g_loss.detach()) > float(decision_loss_to_goal(scores, soft_goal, rule='logLoss').detach())

    # Gradients push true option UP and hardest distractor DOWN stronger than CE alone
    grad_ce = torch.autograd.grad(ce_only, scores, retain_graph=True)[0]
    grad_comb = torch.autograd.grad(combined, scores)[0]
    assert grad_comb[0] < grad_ce[0] < 0.0   # stronger negative grad => pushes true score higher
    assert grad_comb[1] > grad_ce[1] > 0.0   # stronger positive grad => pushes wrong top score lower

    # When margin >= margin_target, hinge term is 0
    confident_scores = torch.tensor([5.0, 1.0, 0.0], requires_grad=True)
    m_zero = decision_loss(confident_scores, rule='logLoss', probabilities=[1.0, 0.0, 0.0], margin_weight=0.5, margin_target=2.0)
    plain = decision_loss(confident_scores, rule='logLoss', probabilities=[1.0, 0.0, 0.0])
    torch.testing.assert_close(m_zero, plain, atol=1e-6, rtol=1e-6)

    # decision_metrics helper
    metrics = decision_metrics(scores, [1.0, 0.0, 0.0])
    assert metrics['correct'] == 0
    assert abs(metrics['margin'] - (-1.5)) < 1e-6
    assert abs(metrics['ce'] - float(ref_ce.detach())) < 1e-6
    assert abs(metrics['brier'] - float(expected_brier.detach())) < 1e-6


class _TinyCausalModel(nn.Module):
    """Tiny causal model (prefix-sum mixing + linear head) for exact 1-pass vs multi-doc gradient parity."""

    def __init__(self, vocab: int = 32, dim: int = 16, seed: int = 123):
        super().__init__()
        torch.manual_seed(seed)
        self.embed = nn.Embedding(vocab, dim)
        self.proj = nn.Linear(dim, dim, bias=False)
        self.lm_head = nn.Linear(dim, vocab, bias=False)

    def forward_packed(self, ids: torch.Tensor, lengths: list[int] | None = None) -> torch.Tensor:
        if lengths is None:
            lengths = [int(ids.numel())]
        chunks = []
        offset = 0
        for length in lengths:
            x = self.embed(ids[offset:offset + length])
            # Strictly causal prefix average so position t depends on 0..t only
            denom = torch.arange(1, length + 1, device=x.device, dtype=x.dtype).unsqueeze(-1)
            h = torch.tanh(self.proj(torch.cumsum(x, dim=0) / denom))
            chunks.append(h)
            offset += length
        return torch.cat(chunks, dim=0)


@pytest.mark.parametrize('fast', [True, False])
@pytest.mark.parametrize('with_reasoning', [False, True])
def test_decision_backward_single_pass_matches_multidoc_values_and_gradients(fast, with_reasoning):
    import exp0_sft

    prompt = [1, 2, 3, 4, 5, 6]
    options = [[10], [11], [12], [13]]
    label = 2
    chain = {
        'ids': np.asarray(prompt + options[label], dtype=np.int64),
        'segs': [(len(prompt), 1, {'id': 'd1', 'sample': np.asarray(options[label], dtype=np.int64)})],
        'decision': {
            'options': options,
            'label': label,
            **({'reasoning_span': [2, 5]} if with_reasoning else {}),
        },
        'decision_objective': True,
        'decision_reasoning': 3 if with_reasoning else 0,
    }
    chain2 = {
        'ids': np.asarray([2, 3, 7] + [14], dtype=np.int64),
        'segs': [(3, 1, {'id': 'd2', 'sample': np.asarray([14], dtype=np.int64)})],
        'decision': {'options': [[14], [15], [16]], 'probabilities': [0.7, 0.2, 0.1], 'label': 0},
        'decision_objective': True,
        'decision_reasoning': 0,
    }
    chains = [chain, chain2]

    m_multi = _TinyCausalModel(seed=99)
    m_single = _TinyCausalModel(seed=99)
    forward = lambda m, ids, lengths=None: m.forward_packed(ids, lengths)

    t_multi, c_multi, r_multi = exp0_sft.decision_backward(
        m_multi, forward, chains, 5.0, 64 if fast else 0, 0.0, fast=fast,
        margin_weight=0.25, margin_target=2.0, brier_weight=0.10, single_pass=False,
    )
    t_single, c_single, r_single = exp0_sft.decision_backward(
        m_single, forward, chains, 5.0, 64 if fast else 0, 0.0, fast=fast,
        margin_weight=0.25, margin_target=2.0, brier_weight=0.10, single_pass=True,
    )

    assert abs(t_single - t_multi) < 1e-5
    assert r_single['decisions'] == r_multi['decisions'] == 2
    assert r_single['correct'] == r_multi['correct']
    assert abs(r_single['ce'] - r_multi['ce']) < 1e-5
    assert abs(r_single['margin'] - r_multi['margin']) < 1e-5
    assert abs(r_single['brier'] - r_multi['brier']) < 1e-5
    assert r_single['reasoning_tokens'] == r_multi['reasoning_tokens'] == (3 if with_reasoning else 0)
    # Single-pass evaluates each prompt ONCE instead of K copies of (prompt + 1)
    assert c_single == len(prompt) + 3
    assert c_multi == 4 * (len(prompt) + 1) + 3 * (3 + 1)

    for p_s, p_m in zip(m_single.parameters(), m_multi.parameters()):
        torch.testing.assert_close(p_s.grad, p_m.grad, atol=1e-5, rtol=1e-5)


# --------------------------------------------------------------------------- Phase 3: Decision Head trainer & calibrator


class _StubTokenizer:
    unk_token_id = 0

    def __init__(self, single_codes: list[str]):
        self._map = {code: idx + 1 for idx, code in enumerate(single_codes)}

    def encode(self, text: str, add_special_tokens: bool = False) -> list[int]:
        if text in self._map:
            return [self._map[text]]
        # Multi-token fallback for anything not in the single-token table
        return [1000 + ord(c) for c in text]


def test_build_label_alphabet_and_prompt_permutation():
    import train_decision_head as tdh

    # Include A..Z plus AA..ZZ with a gap (skip "AB") to verify filtering of multi-token codes
    candidates = tdh.candidate_label_codes()
    single = [c for c in candidates[:300] if c != 'AB']
    tok = _StubTokenizer(single)

    alphabet = tdh.build_label_alphabet(tok, max_options=255)
    assert len(alphabet) == 255
    codes = [c for c, _ in alphabet]
    assert codes[:26] == [chr(ord('A') + i) for i in range(26)]
    assert codes[26] == 'AA'
    assert 'AB' not in codes
    assert codes[27] == 'AC'
    assert len({tid for _, tid in alphabet}) == 255

    msgs = [
        {'role': 'system', 'content': 'Decide.'},
        {'role': 'user', 'content': 'Ticket text'},
    ]
    opts = ['"billing"', '"refund"', '"spam"']
    rendered, used, order = tdh.render_label_decision_prompt(msgs, opts, alphabet, perm=[2, 0, 1])
    assert used == ['A', 'B', 'C']
    assert order == [2, 0, 1]
    assert len(rendered) == 3
    assert rendered[-1]['role'] == 'user'
    assert 'A: "spam"\nB: "billing"\nC: "refund"' in rendered[-1]['content']

    # Replacing an existing stock decisionPrompt user message in place
    msgs_with_stock = msgs + [{'role': 'user', 'content': 'Answer this call now, without tools. Reply with ...'}]
    rendered2, _, _ = tdh.render_label_decision_prompt(msgs_with_stock, opts, alphabet, perm=[0, 1, 2])
    assert len(rendered2) == 3
    assert 'A: "billing"\nB: "refund"\nC: "spam"' in rendered2[-1]['content']


def test_fit_bucketed_temperatures_improves_nll_across_buckets():
    import train_decision_head as tdh

    rng = torch.Generator().manual_seed(2026)
    logits_list = []
    targets_list = []
    # Bucket "2": strongly overconfident logits (need T > 1)
    for _ in range(80):
        true_logits = torch.randn(2, generator=rng) * 1.2
        y = int(torch.distributions.Categorical(logits=true_logits).sample().item())
        logits_list.append(true_logits * 3.5)
        targets_list.append(y)
    # Bucket "3_5": underconfident logits (need T < 1) across mixed K=3 and K=5
    for i in range(80):
        k = 3 if i % 2 == 0 else 5
        true_logits = torch.randn(k, generator=rng) * 2.0
        y = int(torch.distributions.Categorical(logits=true_logits).sample().item())
        logits_list.append(true_logits * 0.4)
        targets_list.append(y)
    # Bucket "6_10": K=8 overconfident (T > 1); bucket "11" left empty to test global fallback
    for _ in range(60):
        true_logits = torch.randn(8, generator=rng) * 1.5
        y = int(torch.distributions.Categorical(logits=true_logits).sample().item())
        logits_list.append(true_logits * 2.5)
        targets_list.append(y)

    temps, report = tdh.fit_bucketed_temperatures_report(logits_list, targets_list)
    assert set(temps.keys()) == {'2', '3_5', '6_10', '11'}
    assert temps['2'] > 2.0
    assert temps['3_5'] < 0.75
    assert temps['6_10'] > 1.5
    assert temps['11'] == pytest.approx(report['global']['temperature'])
    for b in ('2', '3_5', '6_10'):
        assert report['buckets'][b]['nll_after'] < report['buckets'][b]['nll_before']


def test_fit_conformal_margin_threshold_and_export(tmp_path):
    import train_decision_head as tdh

    # 100 calibration items: 94 correct with margins 0.30..0.96, 6 wrong with margins 0.05..0.50
    probs_list = []
    targets_list = []
    for i in range(94):
        p1 = 0.65 + 0.33 * (i / 93.0)
        probs_list.append([p1, 1.0 - p1])
        targets_list.append(0)
    for err_margin in (0.05, 0.10, 0.18, 0.25, 0.40, 0.50):
        p1 = 0.5 + err_margin / 2.0
        probs_list.append([p1, 1.0 - p1])
        targets_list.append(1)  # argmax is 0, true is 1 => error

    res = tdh.fit_conformal_margin_threshold(probs_list, targets_list, alpha=0.02)
    assert res['n_cal'] == 100
    assert res['n_errors'] == 6
    # Conformal Risk Control: (1 + settled_wrong) / 101 <= 0.02 => at most 1 error settled (the 0.50 one),
    # so threshold sits strictly above the 2nd largest error margin (0.40)
    assert res['threshold'] > 0.40
    assert res['threshold'] < 0.50
    assert res['finite_sample_bound'] <= 0.02 + 1e-12
    assert res['empirical_error'] <= 0.02
    assert res['coverage'] > 0.70

    # Small sample where alpha*(n+1) < 1 must conservatively abstain (threshold > 1)
    tiny = tdh.fit_conformal_margin_threshold([[0.9, 0.1], [0.8, 0.2]], [0, 0], alpha=0.02)
    assert tiny['threshold'] > 1.0
    assert tiny['n_settled'] == 0

    out_file = tmp_path / 'decision_head.json'
    cfg = tdh.export_decision_head_config(
        out_file,
        temperatures_by_options={'2': 1.2, '3_5': 1.0, '6_10': 0.9, '11': 1.1},
        margin_threshold=res['threshold'],
        fast_threshold=0.85,
        adapter='decision-head-v1',
        labels=['A', 'B', 'C'],
        calibration_metrics={'conformal': res},
    )
    loaded = json.loads(out_file.read_text(encoding='utf-8'))
    assert loaded == cfg
    assert loaded['mode'] == 'label'
    assert loaded['adapter'] == 'decision-head-v1'
    assert loaded['marginThreshold'] == pytest.approx(res['threshold'])
    assert loaded['fastThreshold'] == 0.85
    assert loaded['temperaturesByOptions']['2'] == 1.2
    assert loaded['labels'] == ['A', 'B', 'C']
    assert loaded['calibration_metrics']['conformal']['n_cal'] == 100


def test_export_decision_lora_formats_peft(tmp_path):
    from safetensors import safe_open
    from safetensors.torch import save_file
    import train_decision_head as tdh

    save_file(
        {
            'lora_A.model.layers.0.conv.in_proj.weight': torch.randn(4, 16),
            'lora_B.model.layers.0.conv.in_proj.weight': torch.randn(16, 4),
            'lora_A.model.layers.2.self_attn.q_proj.weight': torch.randn(4, 16),
            'lora_B.model.layers.2.self_attn.q_proj.weight': torch.randn(16, 4),
        },
        str(tmp_path / 'decision_lora.safetensors'),
    )
    (tmp_path / 'decision_lora_meta.json').write_text(
        json.dumps({'spec': {'rank': 4, 'alpha': 8.0}}), encoding='utf-8'
    )
    rep = tdh.export_decision_lora_formats(
        tmp_path, '/fake/base', export_peft=True, export_gguf=False
    )
    assert rep['peft_tensors'] == 4
    assert rep['peft_modules'] == 2
    peft_dir = tmp_path / 'peft'
    cfg = json.loads((peft_dir / 'adapter_config.json').read_text(encoding='utf-8'))
    assert cfg['r'] == 4 and cfg['lora_alpha'] == 8.0
    assert cfg['target_modules'] == ['model.layers.0.conv.in_proj', 'model.layers.2.self_attn.q_proj']
    with safe_open(str(peft_dir / 'adapter_model.safetensors'), framework='pt') as f:
        assert set(f.keys()) == {
            'base_model.model.model.layers.0.conv.in_proj.lora_A.weight',
            'base_model.model.model.layers.0.conv.in_proj.lora_B.weight',
            'base_model.model.model.layers.2.self_attn.q_proj.lora_A.weight',
            'base_model.model.model.layers.2.self_attn.q_proj.lora_B.weight',
        }


def test_http_decision_head_endpoint_and_server_loader(tmp_path):
    import threading
    import urllib.error
    import urllib.request
    from safetensors.torch import save_file
    from natlang_neuralese.serve.http import serve
    from natlang_neuralese.serve.store import TensorStore
    import serve_native_checkpoint as snc

    class _FakeLayer(torch.nn.Module):
        def __init__(self):
            super().__init__()
            self.self_attn = torch.nn.Module()
            self.self_attn.q_proj = torch.nn.Linear(16, 16, bias=False)

    class _FakeSharedModel(torch.nn.Module):
        def __init__(self):
            super().__init__()
            self.port = torch.nn.Module()
            self.port.hf = torch.nn.Module()
            self.port.hf.model = torch.nn.Module()
            self.port.hf.model.layers = torch.nn.ModuleList([_FakeLayer()])

    class _FakeEngine:
        dialect = 'test-dialect'
        width = 16
        max_block = 64
        context = 512
        model_name = 'test-lfm3'
        checkpoint_sha256 = 'a' * 64
        embedding_weight_sha256 = 'b' * 64
        prompt_rendering = 'full'
        model_config = {'architecture': 'lfm3', 'tokenizer_fingerprint': 'c' * 64}
        native_identity = {
            'architecture': 'lfm3',
            'checkpoint_sha256': 'a' * 64,
            'tokenizer_fingerprint': 'c' * 64,
            'embedding_weight_sha256': 'b' * 64,
        }
        role_tokens = type('R', (), {'ids': [1, 2, 3]})()
        backbone = type('B', (), {'embedding_weight': torch.zeros(4, 16, dtype=torch.bfloat16)})()
        def __init__(self, store_dir):
            self.store = TensorStore(store_dir)
            self.shared_model = _FakeSharedModel()
        def progress_metrics(self):
            return {}

    run_dir = tmp_path / 'dh-run'
    run_dir.mkdir()
    save_file(
        {
            'lora_A.model.layers.0.self_attn.q_proj.weight': torch.randn(4, 16),
            'lora_B.model.layers.0.self_attn.q_proj.weight': torch.randn(16, 4),
        },
        str(run_dir / 'decision_lora.safetensors'),
    )
    (run_dir / 'decision_lora_meta.json').write_text(json.dumps({'spec': {'rank': 4, 'alpha': 8.0}}))
    (run_dir / 'decision_head.json').write_text(json.dumps({
        'schema': 'natlang.decision-head/1',
        'mode': 'label',
        'adapter': 'decision-head-test',
        'marginThreshold': 0.55,
        'fastThreshold': 0.85,
        'temperaturesByOptions': {'2': 1.1},
    }))

    engine = _FakeEngine(tmp_path / 'store')
    loaded = snc.load_decision_head_for_engine(engine, run_dir)
    assert loaded['adapter'].startswith('nnt1_')
    assert loaded['adapterName'] == 'decision-head-test'
    rec = engine.store.get_native_tensor_artifact(loaded['adapter'])
    assert rec is not None and rec.artifact.kind == 'adapter-coefficients'

    srv = serve(engine, '127.0.0.1', 0, decision_head=loaded)
    port = srv.server_address[1]
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    try:
        with urllib.request.urlopen(f'http://127.0.0.1:{port}/v1/natlang/decision-head') as resp:
            dh = json.loads(resp.read().decode('utf-8'))
        assert dh['adapter'] == loaded['adapter']
        assert dh['marginThreshold'] == pytest.approx(0.55)
        with urllib.request.urlopen(f'http://127.0.0.1:{port}/v1/neuralese/info') as resp:
            info = json.loads(resp.read().decode('utf-8'))
        assert 'decision.head' in info['capabilities']
        assert info['decision_head']['adapter'] == loaded['adapter']
    finally:
        srv.shutdown()
        srv.server_close()

    # Without decision_head configured, /v1/natlang/decision-head returns 404
    srv_none = serve(engine, '127.0.0.1', 0)
    port_none = srv_none.server_address[1]
    t2 = threading.Thread(target=srv_none.serve_forever, daemon=True)
    t2.start()
    try:
        with pytest.raises(urllib.error.HTTPError) as exc:
            urllib.request.urlopen(f'http://127.0.0.1:{port_none}/v1/natlang/decision-head')
        assert exc.value.code == 404
    finally:
        srv_none.shutdown()
        srv_none.server_close()


def test_soft_margin_mode_zero_grad_on_ties_and_calibration_regret():
    from natlang_neuralese.common.decision_objective import decision_loss, decision_loss_to_goal
    import eval_decision_head as edh
    import exp0_sft
    import train_decision_head as tdh

    # 1. Exact tie [0.5, 0.5] with equal logits [0.0, 0.0]:
    #    - 'scale_by_gap' (default) and 'off' MUST have exact zero gradient (< 1e-7)
    #    - 'raw' reproduces the legacy [-0.25, +0.25] tie-break flip favoring label=0
    for mode in ('scale_by_gap', 'off'):
        s = torch.tensor([0.0, 0.0], dtype=torch.float32, requires_grad=True)
        loss = decision_loss(
            s, rule='logLoss', probabilities=[0.5, 0.5],
            margin_weight=0.25, margin_target=2.0, label=0, soft_margin_mode=mode,
        )
        grad = torch.autograd.grad(loss, s)[0]
        assert float(grad.abs().max().item()) < 1e-7, f'{mode}: expected zero grad on tie, got {grad}'

    s_raw = torch.tensor([0.0, 0.0], dtype=torch.float32, requires_grad=True)
    loss_raw = decision_loss(
        s_raw, rule='logLoss', probabilities=[0.5, 0.5],
        margin_weight=0.25, margin_target=2.0, label=0, soft_margin_mode='raw',
    )
    grad_raw = torch.autograd.grad(loss_raw, s_raw)[0]
    torch.testing.assert_close(grad_raw, torch.tensor([-0.25, 0.25]), atol=1e-6, rtol=1e-6)

    # 2. One-hot [1.0, 0.0] keeps eff_target == margin_target unchanged across all modes
    s_oh = torch.tensor([0.0, 0.0], dtype=torch.float32, requires_grad=True)
    l_gap = decision_loss(s_oh, rule='logLoss', probabilities=[1.0, 0.0], margin_weight=0.25, margin_target=2.0, soft_margin_mode='scale_by_gap')
    l_off = decision_loss(s_oh, rule='logLoss', probabilities=[1.0, 0.0], margin_weight=0.25, margin_target=2.0, soft_margin_mode='off')
    l_raw = decision_loss(s_oh, rule='logLoss', probabilities=[1.0, 0.0], margin_weight=0.25, margin_target=2.0, soft_margin_mode='raw')
    torch.testing.assert_close(l_gap, l_raw, atol=1e-6, rtol=1e-6)
    torch.testing.assert_close(l_off, l_raw, atol=1e-6, rtol=1e-6)

    # 3. Non-tied soft target [0.8, 0.2]: gap = log(4) ~= 1.3863 < 2.0
    #    When logit margin is 1.5 (> log(4), < 2.0), 'scale_by_gap' and 'off' have zero hinge while 'raw' fires!
    s_soft = torch.tensor([1.5, 0.0], dtype=torch.float32, requires_grad=True)
    l_plain = decision_loss_to_goal(s_soft, torch.tensor([0.8, 0.2]), rule='logLoss', margin_weight=0.0)
    l_scaled = decision_loss_to_goal(s_soft, torch.tensor([0.8, 0.2]), rule='logLoss', margin_weight=0.25, margin_target=2.0, soft_margin_mode='scale_by_gap')
    l_soft_off = decision_loss_to_goal(s_soft, torch.tensor([0.8, 0.2]), rule='logLoss', margin_weight=0.25, margin_target=2.0, soft_margin_mode='off')
    l_soft_raw = decision_loss_to_goal(s_soft, torch.tensor([0.8, 0.2]), rule='logLoss', margin_weight=0.25, margin_target=2.0, soft_margin_mode='raw')
    torch.testing.assert_close(l_scaled, l_plain, atol=1e-6, rtol=1e-6)
    torch.testing.assert_close(l_soft_off, l_plain, atol=1e-6, rtol=1e-6)
    torch.testing.assert_close(l_soft_raw, l_plain + 0.25 * 0.5, atol=1e-6, rtol=1e-6)

    # 4. exp0_sft.decision_backward propagates soft_margin_mode & train_decision_head CLI exposes --soft-margin-mode
    ns_def = tdh.parse_args(['--checkpoint', 'c', '--base', 'b', '--train-jsonl', 't', '--out-dir', 'o'])
    assert ns_def.soft_margin_mode == 'scale_by_gap'
    ns_raw = tdh.parse_args(['--checkpoint', 'c', '--base', 'b', '--train-jsonl', 't', '--out-dir', 'o', '--soft-margin-mode', 'raw'])
    assert ns_raw.soft_margin_mode == 'raw'

    chain_tie = {
        'ids': np.asarray([1, 2, 3, 10], dtype=np.int64),
        'segs': [(3, 1, {'id': 'tie', 'sample': np.asarray([10], dtype=np.int64)})],
        'decision': {'options': [[10], [11]], 'probabilities': [0.5, 0.5], 'label': 0},
        'decision_objective': True,
        'decision_reasoning': 0,
    }
    m1 = _TinyCausalModel(seed=17)
    m2 = _TinyCausalModel(seed=17)
    forward = lambda m, ids, lengths=None: m.forward_packed(ids, lengths)
    l_tie_scaled, _, _ = exp0_sft.decision_backward(
        m1, forward, [chain_tie], 1.0, 64, 0.0, fast=True,
        margin_weight=0.25, margin_target=2.0, soft_margin_mode='scale_by_gap',
    )
    l_tie_raw, _, _ = exp0_sft.decision_backward(
        m2, forward, [chain_tie], 1.0, 64, 0.0, fast=True,
        margin_weight=0.25, margin_target=2.0, soft_margin_mode='raw',
    )
    assert l_tie_raw > l_tie_scaled + 0.1

    # 5. Calibration / eval utility regret distinguishes tied-arm choice (~0 regret) from task-losing choice (~1.0 regret)
    rows = [
        {
            'id': 'tied-row',
            'source': 'matched_repair_fork',
            'options': ['continue_local', 'retrieve_kb', 'escalate_inkling'],
            'label': 0,
            'utilities': {'continue_local': 1.0, 'retrieve_kb': 1.0, 'escalate_inkling': 0.0},
        },
        {
            'id': 'lose-row',
            'source': 'matched_repair_fork',
            'options': ['continue_local', 'retrieve_kb', 'escalate_inkling'],
            'label': 2,
            'utilities': {'continue_local': 0.0, 'retrieve_kb': 0.0, 'escalate_inkling': 1.0},
        },
    ]
    # Choice on tied-row: picks retrieve_kb (index 1, utility 1.0 == max 1.0 -> regret 0.0 even though hard label=0!)
    # Choice on lose-row: picks continue_local (index 0, utility 0.0 vs max 1.0 -> regret 1.0!)
    tied_only_regret = tdh.compute_utility_regret_metrics([rows[0]], [torch.tensor([0.2, 0.7, 0.1])], is_probs=True)
    assert tied_only_regret is not None
    assert tied_only_regret['mean_utility_regret'] == pytest.approx(0.0, abs=1e-7)
    assert tied_only_regret['regret_rate'] == pytest.approx(0.0)

    lose_only_regret = tdh.compute_utility_regret_metrics([rows[1]], [torch.tensor([0.8, 0.1, 0.1])], is_probs=True)
    assert lose_only_regret is not None
    assert lose_only_regret['mean_utility_regret'] == pytest.approx(1.0, abs=1e-7)
    assert lose_only_regret['regret_rate'] == pytest.approx(1.0)

    # eval_decision_head._compute_metrics reports mean_utility_regret, regret_rate, acc, and ece_cal together
    eval_metrics = edh._compute_metrics(
        rows,
        [torch.tensor([0.0, 2.0, -2.0]), torch.tensor([2.0, 0.0, -2.0])],
        [0, 2],
        is_probs=False,
    )
    ov = eval_metrics['overall']
    assert ov['acc'] == pytest.approx(0.0)  # both disagree with hard label
    assert ov['n_utility_rows'] == 2
    assert ov['mean_utility_regret'] == pytest.approx(0.5, abs=1e-5)  # (0.0 + 1.0) / 2
    assert ov['regret_rate'] == pytest.approx(0.5, abs=1e-5)          # 1 of 2 incurred regret
    assert 'ece_cal' in ov and 0.0 <= ov['ece_cal'] <= 1.0



