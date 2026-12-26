"""Comprehensive unit tests for FWEM x Sparse Position-Memory / Hindsight-KB suite.

Verifies:
  1. ``match_embedding_rms_norm`` exact RMS norm parity, 0->0 abstention, and clean gradients
     (plus ``PositionReader(embed_rms_target=...)`` residual injection in ``hindsight-kb``).
  2. ``filter_counterfactual_memory_pairs`` strict doc-necessity retention across bool, NLL-gap,
     and live ``score_fn`` modes.
  3. ``fwem_dual_prior_anchor_loss`` mini optimization loop pushing real-KB toward oracle
     ``p_0(a | doc, q)`` while anchoring BOTH empty-KB and wrong-KB to frozen ``p_0(a | q)``.
  4. ``select_memory_adaptation_params`` freezing 100% of backbone MLP/FFN params (including MLP
     LoRA adapters) while keeping attention/conv/recurrence/routing/KB/HyperLoRA/gate trainable,
     plus ``FixedReadWarmupSchedule`` and default-on ``--freeze-backbone-mlp`` CLI flags in
     ``train_kb_only_rl.py`` and ``hindsight-kb/scripts/train_position_memory.py``.
  5. ``UncertaintyGatedMemoryTokenReader``: zero-init gate, firing on uncertain states & skipping
     confident ones, sparse top-K KB memory-token emission with RMS-norm matching, consecutive &
     total read caps, ``<memory>`` RL trigger token, exact lookahead gate labeling + BCE loss,
     exact 1-step truncated BPTT across multi-read bursts, and ``AdaptiveGradientClipper``
     (4x EMA clip, >12x outlier skip, NaN fail-closed).
  6. ``PositionMemoryRuntime`` backward-compatible loading of ``posmem-v5`` checkpoints AND
     seamless auto-activation of ``UncertaintyGatedMemoryTokenReader`` (sidecar & inline) with
     live ``native_step`` continuous ``inputs_embeds`` reads and ``/health`` telemetry.
"""
from __future__ import annotations

import importlib.util
import math
from pathlib import Path
import sys
from types import SimpleNamespace

import pytest
import torch
from torch import nn
import torch.nn.functional as F
from tokenizers import Tokenizer
from tokenizers.models import WordLevel
from tokenizers.pre_tokenizers import WhitespaceSplit
from transformers import Lfm2Config, Lfm2ForCausalLM, PreTrainedTokenizerFast

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (
    str(REPO_ROOT / "training" / "neuralese"),
    str(REPO_ROOT / "scripts" / "neuralese_data"),
    str(REPO_ROOT.parent / "hindsight-kb" / "src"),
):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from natlang_neuralese.model.native_model import CHECKPOINT_SCHEMA, load_native_model, model_state  # noqa: E402
from natlang_neuralese.model.shared_state import native_step  # noqa: E402
from natlang_neuralese.serve import load_native_engine  # noqa: E402
from natlang_neuralese.serve.fwem_memory import (  # noqa: E402
    AdaptiveGradientClipper,
    FixedReadWarmupSchedule,
    MEMORY_TOKEN_READER_FILENAME,
    MemoryReadSessionState,
    UncertaintyGatedMemoryTokenReader,
    compute_embedding_rms_norm,
    compute_lookahead_gate_labels,
    filter_counterfactual_memory_pairs,
    fwem_dual_prior_anchor_loss,
    load_memory_token_reader,
    match_embedding_rms_norm,
    save_memory_token_reader,
    select_memory_adaptation_params,
    sparse_topk_lookup,
)
from natlang_neuralese.serve.position_memory import PositionMemoryRuntime  # noqa: E402


# ---------------------------------------------------------------------------
# 1. RMS-Norm Matching
# ---------------------------------------------------------------------------


def test_match_embedding_rms_norm_exact_parity_zero_abstention_and_clean_gradients() -> None:
    torch.manual_seed(11)
    # Deliberately scaled embedding table (RMS ~ 0.043, typical of real LLM embeddings).
    embed_weight = torch.randn(128, 32) * 0.043
    expected_rms = compute_embedding_rms_norm(embed_weight)
    assert math.isfinite(expected_rms) and 0.03 < expected_rms < 0.06

    # Arbitrary-scale memory vectors (huge & tiny) should all match exact embedding RMS norm.
    raw = torch.stack(
        [
            torch.randn(32) * 25.0,
            torch.randn(32) * 0.002,
            torch.zeros(32),  # Exact KB miss must stay exact 0 -> 0
        ]
    ).requires_grad_(True)

    matched = match_embedding_rms_norm(raw, embedding_weight=embed_weight)
    assert matched.shape == raw.shape
    assert matched.dtype == raw.dtype

    row_rms = matched.detach().pow(2).mean(dim=-1).sqrt()
    assert row_rms[0].item() == pytest.approx(expected_rms, rel=1e-4)
    assert row_rms[1].item() == pytest.approx(expected_rms, rel=1e-3)
    assert torch.equal(matched[2], torch.zeros(32))

    # Clean, finite gradients flow through non-zero and zero rows without NaN/Inf.
    loss = (matched * torch.randn_like(matched)).sum()
    loss.backward()
    assert raw.grad is not None
    assert torch.isfinite(raw.grad).all()
    assert float(raw.grad[0].abs().sum().item()) > 0.0
    assert float(raw.grad[1].abs().sum().item()) > 0.0

    # Positional embedding_weight and explicit target_rms must agree identically.
    matched_pos = match_embedding_rms_norm(raw.detach(), embed_weight)
    matched_tgt = match_embedding_rms_norm(raw.detach(), target_rms=expected_rms)
    assert torch.allclose(matched_pos, matched_tgt, atol=1e-6)

    # Verify hindsight_kb.fwem.match_embedding_rms_norm + PositionReader(embed_rms_target=...) parity.
    from hindsight_kb.fwem import match_embedding_rms_norm as hkb_match_rms
    from hindsight_kb.models.position_reader import PositionReader

    assert torch.allclose(hkb_match_rms(raw.detach(), embed_weight), matched_pos, atol=1e-6)

    geom = SimpleNamespace(hidden_dim=32, ff_dim=64, kv_heads=2, head_dim=8, key_dim=16, value_dim=12)
    reader = PositionReader(
        geom,
        ("conv", "full_attention", "conv", "full_attention"),
        query_layer=2,
        ffn_lora_rank=0,
        embed_rms_target=expected_rms,
    )
    h = torch.abs(torch.randn(1, 3, 32)) + 0.5
    v = torch.abs(torch.randn(1, 3, 12)) * 10.0 + 1.0
    # Step-0 zero gate still guarantees exact identity.
    h_step0, _ = reader.apply_layer(2, h, v)
    assert torch.equal(h_step0, h)
    # With an open gate and nonzero value, residual edit is RMS-matched before gating (|tanh| -> 1).
    reader.gates["2"].weight.data.fill_(10.0)
    reader.memory_gates["2"].weight.data.fill_(10.0)
    h_open, _ = reader.apply_layer(2, h, v)
    edit = h_open - h
    edit_rms = edit.pow(2).mean(dim=-1).sqrt()
    assert torch.allclose(edit_rms, torch.full_like(edit_rms, expected_rms), rtol=1e-3)
    # Zero value still guarantees exact 0 -> 0 miss abstention!
    h_miss, _ = reader.apply_layer(2, h, torch.zeros_like(v))
    assert torch.equal(h_miss, h)


# ---------------------------------------------------------------------------
# 2. Counterfactual Memory-Necessity Filter
# ---------------------------------------------------------------------------


def test_filter_counterfactual_memory_pairs_strictly_retains_doc_necessary_examples() -> None:
    examples = [
        # Keep: passes with doc AND fails without doc
        {"id": "need_bool", "pass_with_doc": True, "fail_without_doc": True},
        # Keep: passes with doc AND pass_without_doc=False
        {"id": "need_inv_bool", "pass_with_doc": True, "pass_without_doc": False},
        # Drop: base model already passes without doc (no memory needed!)
        {"id": "already_known", "pass_with_doc": True, "fail_without_doc": False},
        # Drop: base model fails even WITH doc (unlearnable/noisy oracle!)
        {"id": "oracle_fails", "pass_with_doc": False, "fail_without_doc": True},
        # Drop: missing necessity signal (fail closed)
        {"id": "missing_signal", "pass_with_doc": True},
    ]
    kept, stats = filter_counterfactual_memory_pairs(examples, return_stats=True)
    assert [r["id"] for r in kept] == ["need_bool", "need_inv_bool"]
    assert stats.total == 5
    assert stats.kept == 2
    assert stats.dropped_failed_with_doc == 1
    assert stats.dropped_passed_without_doc == 1
    assert stats.dropped_insufficient_gap == 1

    # Continuous NLL gap mode (nll_without_doc - nll_with_doc >= min_gap_nats).
    nll_rows = [
        {"id": "big_gap", "pass_with_doc": True, "nll_with_doc": 0.3, "nll_without_doc": 1.9},
        {"id": "small_gap", "pass_with_doc": True, "nll_with_doc": 0.6, "nll_without_doc": 0.9},
        {"id": "cont_only", "nll_with_doc": 0.2, "nll_without_doc": 1.5},
        {"id": "nan_row", "pass_with_doc": True, "nll_with_doc": float("nan"), "nll_without_doc": 2.0},
        {"id": "bad_oracle_nll", "pass_with_doc": True, "nll_with_doc": 2.5, "nll_without_doc": 4.0},
    ]
    kept_nll, nll_stats = filter_counterfactual_memory_pairs(
        nll_rows,
        min_gap_nats=1.0,
        max_nll_with_doc=1.5,
        return_stats=True,
    )
    assert [r["id"] for r in kept_nll] == ["big_gap", "cont_only"]
    assert kept_nll[0]["nll_gap_nats"] == pytest.approx(1.6)
    assert nll_stats.mean_nll_gap == pytest.approx((1.6 + 1.3) / 2.0)

    # Live score_fn callback mode.
    raw_qa = [{"id": "q1"}, {"id": "q2"}, {"id": "q3"}]

    def _score(ex, with_doc: bool):
        if ex["id"] == "q1":
            return {"passed": with_doc, "nll": 0.2 if with_doc else 2.4}
        if ex["id"] == "q2":
            return {"passed": True, "nll": 0.3 if with_doc else 0.35}
        return {"passed": False, "nll": 3.0}

    kept_cb = filter_counterfactual_memory_pairs(raw_qa, min_gap_nats=0.5, score_fn=_score)
    assert [r["id"] for r in kept_cb] == ["q1"]


# ---------------------------------------------------------------------------
# 3. Oracle-in-Context Forward KL + Dual Prior-Anchor Loss (Mini Opt Loop!)
# ---------------------------------------------------------------------------


def test_fwem_dual_prior_anchor_loss_mini_optimization_loop() -> None:
    """Verify mini optimization loop drives real-KB -> oracle while anchoring empty & wrong KB -> prior."""
    torch.manual_seed(42)
    vocab = 16
    dim = 12
    seq_len = 5

    # Frozen teacher distributions: oracle p_0(a | doc, q) vs prior p_0(a | q).
    oracle_logits = torch.randn(1, seq_len, vocab) * 2.0
    prior_logits = torch.randn(1, seq_len, vocab) * 2.0
    mask = torch.tensor([[0, 0, 1, 1, 1]], dtype=torch.bool)

    # Simple toy student conditioned on (real_kb_vec, empty_kb_vec=0, wrong_kb_vec).
    base_bias = nn.Parameter(prior_logits.clone() + torch.randn_like(prior_logits) * 1.5)
    mem_proj = nn.Linear(dim, seq_len * vocab, bias=False)
    wrong_gate = nn.Linear(dim, 1, bias=True)
    nn.init.normal_(mem_proj.weight, std=0.4)
    nn.init.normal_(wrong_gate.weight, std=0.4)
    nn.init.zeros_(wrong_gate.bias)

    real_vec = F.normalize(torch.randn(1, dim), dim=-1)
    empty_vec = torch.zeros(1, dim)
    # Orthogonal wrong KB vector simulating irrelevant retrieval.
    raw_wrong = torch.randn(1, dim)
    wrong_vec = F.normalize(raw_wrong - (raw_wrong @ real_vec.T) * real_vec, dim=-1)

    def _student_logits(kb_vec: torch.Tensor) -> torch.Tensor:
        g = torch.sigmoid(wrong_gate(kb_vec))
        delta = (g * mem_proj(kb_vec)).reshape(1, seq_len, vocab)
        # Preserve exact 0 -> 0 for empty_vec so base_bias alone controls empty_kb_logits.
        is_nonempty = (kb_vec.abs().sum(dim=-1, keepdim=True) > 0).float().unsqueeze(-1)
        return base_bias + is_nonempty * delta

    opt = torch.optim.Adam([base_bias, *mem_proj.parameters(), *wrong_gate.parameters()], lr=0.1)

    _, init_comp = fwem_dual_prior_anchor_loss(
        oracle_logits,
        _student_logits(real_vec),
        prior_logits=prior_logits,
        empty_kb_logits=_student_logits(empty_vec),
        wrong_kb_logits=_student_logits(wrong_vec),
        mask=mask,
        lambda_empty=1.0,
        lambda_wrong=1.0,
        return_components=True,
    )
    init_oracle = float(init_comp["kl_oracle"].item())
    init_empty = float(init_comp["kl_empty"].item())
    init_wrong = float(init_comp["kl_wrong"].item())
    assert init_oracle > 0.2 and init_empty > 0.2 and init_wrong > 0.2

    for _ in range(180):
        opt.zero_grad()
        loss = fwem_dual_prior_anchor_loss(
            oracle_logits,
            _student_logits(real_vec),
            prior_logits=prior_logits,
            empty_kb_logits=_student_logits(empty_vec),
            wrong_kb_logits=_student_logits(wrong_vec),
            mask=mask,
            lambda_empty=1.0,
            lambda_wrong=1.0,
        )
        loss.backward()
        opt.step()

    with torch.no_grad():
        _, final_comp = fwem_dual_prior_anchor_loss(
            oracle_logits,
            _student_logits(real_vec),
            prior_logits=prior_logits,
            empty_kb_logits=_student_logits(empty_vec),
            wrong_kb_logits=_student_logits(wrong_vec),
            mask=mask,
            lambda_empty=1.0,
            lambda_wrong=1.0,
            return_components=True,
        )
    assert float(final_comp["kl_oracle"].item()) < 0.02
    assert float(final_comp["kl_empty"].item()) < 0.02
    assert float(final_comp["kl_wrong"].item()) < 0.02

    # Validate fail-closed when prior_logits is omitted for active anchor terms.
    with pytest.raises(ValueError, match="prior_logits"):
        fwem_dual_prior_anchor_loss(oracle_logits, oracle_logits, empty_kb_logits=oracle_logits)


# ---------------------------------------------------------------------------
# 4. Frozen-MLP Backbone Adaptation & Fixed-Read Warmup & CLI Defaults
# ---------------------------------------------------------------------------


class _HybridBackboneWithMemory(nn.Module):
    """Representative LFM/Qwen hybrid backbone + MLP LoRA + external KB/HyperLoRA/gate modules."""

    def __init__(self) -> None:
        super().__init__()
        self.embed_tokens = nn.Embedding(32, 16)
        self.layers = nn.ModuleList(
            [
                nn.ModuleDict(
                    {
                        "self_attn": nn.ModuleDict(
                            {
                                "q_proj": nn.Linear(16, 16, bias=False),
                                "k_proj": nn.Linear(16, 16, bias=False),
                                "o_proj": nn.Linear(16, 16, bias=False),
                            }
                        ),
                        "conv": nn.ModuleDict({"in_proj": nn.Linear(16, 48, bias=False)}),
                        "feed_forward": nn.ModuleDict(
                            {
                                "w1": nn.Linear(16, 32, bias=False),
                                "w2": nn.Linear(32, 16, bias=False),
                                "w3": nn.Linear(16, 32, bias=False),
                                "lora_A": nn.Linear(16, 4, bias=False),
                            }
                        ),
                        "mlp": nn.ModuleDict(
                            {
                                "gate_proj": nn.Linear(16, 32, bias=False),
                                "up_proj": nn.Linear(16, 32, bias=False),
                                "down_proj": nn.Linear(32, 16, bias=False),
                            }
                        ),
                    }
                )
            ]
        )
        self.kb_proj = nn.Linear(12, 16, bias=False)
        self.ffn_hyperlora = nn.ModuleDict({"value_proj": nn.Linear(12, 8, bias=False)})
        self.memory_token_reader = UncertaintyGatedMemoryTokenReader(16, 8, 12)


def test_select_memory_adaptation_params_freezes_100pct_backbone_mlp_and_supports_warmup() -> None:
    model = _HybridBackboneWithMemory()
    trainable, report = select_memory_adaptation_params(
        model,
        freeze_backbone_mlp=True,
        warmup_fixed_reads=False,
        return_report=True,
    )
    assert report["frozen_mlp_count"] == 7  # w1, w2, w3, lora_A, gate_proj, up_proj, down_proj
    assert len(trainable) == report["trainable_count"]

    # 100% of backbone MLP/FFN params must be frozen.
    for name, p in model.named_parameters():
        if ".feed_forward." in name or ".mlp." in name:
            assert p.requires_grad is False, f"Backbone MLP param {name} was not frozen"
        elif any(
            tok in name
            for tok in (".self_attn.", ".conv.", "kb_proj", "ffn_hyperlora", "memory_token_reader")
        ):
            assert p.requires_grad is True, f"Adaptation param {name} should stay trainable"

    # Fixed-read warmup stage freezes learned uncertainty_gate while keeping KB/reader/attn trainable.
    _, warm_report = select_memory_adaptation_params(
        model,
        freeze_backbone_mlp=True,
        warmup_fixed_reads=True,
        return_report=True,
    )
    assert warm_report["frozen_gate_warmup_count"] == 2  # uncertainty_gate.weight + bias
    assert model.memory_token_reader.uncertainty_gate.weight.requires_grad is False
    assert model.memory_token_reader.uncertainty_gate.bias.requires_grad is False
    assert model.memory_token_reader.query_proj.weight.requires_grad is True
    assert model.memory_token_reader.mem_mlp_in.weight.requires_grad is True

    # FixedReadWarmupSchedule transitions cleanly from warmup -> unlocked learned gate.
    sched = FixedReadWarmupSchedule(warmup_steps=3)
    assert sched.configure_reader(model.memory_token_reader, step=0) is True
    assert model.memory_token_reader.fixed_read_warmup is True
    assert model.memory_token_reader.uncertainty_gate.weight.requires_grad is False

    assert sched.configure_reader(model.memory_token_reader, step=3) is False
    assert model.memory_token_reader.fixed_read_warmup is False
    assert model.memory_token_reader.uncertainty_gate.weight.requires_grad is True

    # Verify default-on --freeze-backbone-mlp flags in both train_kb_only_rl.py and hindsight-kb trainer!
    kb_rl_path = REPO_ROOT / "scripts" / "neuralese_data" / "train_kb_only_rl.py"
    spec_rl = importlib.util.spec_from_file_location("train_kb_only_rl_fwem_test", kb_rl_path)
    mod_rl = importlib.util.module_from_spec(spec_rl)
    assert spec_rl is not None and spec_rl.loader is not None
    spec_rl.loader.exec_module(mod_rl)
    q_params = mod_rl._writer_query_parameters(model, freeze_backbone_mlp=True)
    frozen_ids = {
        id(p)
        for n, p in model.named_parameters()
        if ".feed_forward." in n or ".mlp." in n
    }
    assert all(id(p) not in frozen_ids for p in q_params)

    hkb_cli_path = REPO_ROOT.parent / "hindsight-kb" / "scripts" / "train_position_memory.py"
    spec_hkb = importlib.util.spec_from_file_location("train_posmem_fwem_test", hkb_cli_path)
    mod_hkb = importlib.util.module_from_spec(spec_hkb)
    assert spec_hkb is not None and spec_hkb.loader is not None
    spec_hkb.loader.exec_module(mod_hkb)
    hkb_parser = mod_hkb.build_parser()
    parsed_def = hkb_parser.parse_args(
        ["--model", "m.json", "--sources", "s", "--consumers", "c", "--held", "h", "--output", "o"]
    )
    assert parsed_def.freeze_backbone_mlp is True
    assert parsed_def.warmup_fixed_reads == 0
    parsed_off = hkb_parser.parse_args(
        [
            "--model", "m.json", "--sources", "s", "--consumers", "c", "--held", "h", "--output", "o",
            "--no-freeze-backbone-mlp", "--warmup-fixed-reads", "16", "--match-embed-rms",
        ]
    )
    assert parsed_off.freeze_backbone_mlp is False
    assert parsed_off.warmup_fixed_reads == 16
    assert parsed_off.match_embed_rms is True


# ---------------------------------------------------------------------------
# 5. UncertaintyGatedMemoryTokenReader, Lookahead Labels, 1-Step BPTT, Adaptive Clip
# ---------------------------------------------------------------------------


def test_uncertainty_gated_reader_firing_rms_matching_caps_and_rl_trigger() -> None:
    torch.manual_seed(7)
    hidden_dim, key_dim, value_dim = 24, 16, 12
    embed_weight = torch.randn(64, hidden_dim) * 0.08
    target_rms = compute_embedding_rms_norm(embed_weight)

    reader = UncertaintyGatedMemoryTokenReader(
        hidden_dim=hidden_dim,
        key_dim=key_dim,
        value_dim=value_dim,
        tau=0.0,
        max_consecutive_reads=3,
        max_total_reads=5,
        memory_trigger_token_id=99,
        target_embed_rms=target_rms,
    )
    # Zero-initialized gate produces exact s_t == 0.0 and stays closed (s_t > tau is False).
    h_any = torch.randn(1, hidden_dim)
    assert torch.equal(reader.gate_score(h_any), torch.zeros(1))
    trig0, _ = reader.should_trigger_read(h_any)
    assert bool(trig0.item()) is False

    # Train/set linear gate to fire on positive dim-0 (uncertain) and skip negative dim-0 (confident).
    with torch.no_grad():
        reader.uncertainty_gate.weight.zero_()
        reader.uncertainty_gate.weight[0, 0] = 2.0
        reader.uncertainty_gate.bias.zero_()

    h_uncertain = torch.zeros(1, hidden_dim)
    h_uncertain[0, 0] = 3.0
    h_confident = torch.zeros(1, hidden_dim)
    h_confident[0, 0] = -3.0

    # Sparse KB bank with 8 orthogonal-ish entries; align entry 0 to query(h_uncertain).
    bank_keys = F.normalize(torch.randn(8, key_dim), dim=-1)
    bank_values = torch.randn(8, value_dim) * 5.0
    with torch.no_grad():
        bank_keys[0] = reader.encode_query(h_uncertain)[0]

    def _lookup(q: torch.Tensor, *, hidden=None):
        return sparse_topk_lookup(q, bank_keys, bank_values, top_k=2, threshold=0.2)

    # 1. Confident hidden state -> skipped (zero memory token, no read counted).
    state = MemoryReadSessionState()
    out_conf = reader(h_confident, _lookup, state=state, embedding_weight=embed_weight)
    assert bool(out_conf["triggered"].item()) is False
    assert torch.equal(out_conf["memory_token"], torch.zeros_like(h_confident))
    assert state.consecutive_reads == 0 and state.total_reads == 0

    # 2. Uncertain hidden state -> fires, retrieves from sparse KB, matches embedding RMS norm!
    out_unc = reader(h_uncertain, _lookup, state=state, embedding_weight=embed_weight)
    assert bool(out_unc["triggered"].item()) is True
    assert bool(out_unc["hit_mask"].item()) is True
    tok_rms = out_unc["memory_token"].pow(2).mean(dim=-1).sqrt().item()
    assert tok_rms == pytest.approx(target_rms, rel=1e-4)
    assert state.consecutive_reads == 1 and state.total_reads == 1

    # 3. <memory> RL trigger token fires even on a confident hidden state!
    #    On a KB miss, read budget is NOT burned; align entry 1 to h_confident to verify real hits increment caps.
    out_tok_miss = reader(h_confident, _lookup, state=state, token_id=99, embedding_weight=embed_weight)
    assert bool(out_tok_miss["triggered"].item()) is True
    assert bool(out_tok_miss["hit_mask"].item()) is False
    assert state.consecutive_reads == 1 and state.total_reads == 1

    with torch.no_grad():
        bank_keys[1] = reader.encode_query(h_confident)[0]
    out_tok = reader(h_confident, _lookup, state=state, token_id=99, embedding_weight=embed_weight)
    assert bool(out_tok["triggered"].item()) is True
    assert bool(out_tok["hit_mask"].item()) is True
    assert state.consecutive_reads == 2 and state.total_reads == 2

    # 4. Consecutive read cap (3) blocks the 4th consecutive read until a text token resets it.
    out_3 = reader(h_uncertain, _lookup, state=state)
    assert bool(out_3["triggered"].item()) is True
    assert state.consecutive_reads == 3 and state.total_reads == 3

    out_blocked_consec = reader(h_uncertain, _lookup, state=state)
    assert bool(out_blocked_consec["triggered"].item()) is False
    assert state.consecutive_reads == 3 and state.total_reads == 3

    # Text token resets consecutive counter while preserving total_reads.
    state.record_text_token()
    assert state.consecutive_reads == 0 and state.total_reads == 3
    assert bool(reader(h_uncertain, _lookup, state=state)["triggered"].item()) is True
    assert bool(reader(h_uncertain, _lookup, state=state)["triggered"].item()) is True
    assert state.total_reads == 5

    # Total read cap (5) blocks all further reads even after a text token!
    state.record_text_token()
    assert bool(reader(h_uncertain, _lookup, state=state, force_read=True)["triggered"].item()) is False
    assert state.total_reads == 5

    # 5. Sparse KB miss produces exact 0 -> 0 memory token even when gate fires!
    def _empty_lookup(q: torch.Tensor, *, hidden=None):
        return (
            torch.zeros((*q.shape[:-1], value_dim), dtype=q.dtype, device=q.device),
            torch.zeros(q.shape[:-1], dtype=torch.bool, device=q.device),
        )

    out_miss = reader(h_uncertain, _empty_lookup, embedding_weight=embed_weight)
    assert bool(out_miss["triggered"].item()) is True
    assert bool(out_miss["hit_mask"].item()) is False
    assert torch.equal(out_miss["memory_token"], torch.zeros_like(h_uncertain))


def test_lookahead_gate_labels_exact_formula_and_bce_gradient() -> None:
    # Formula: y_t = 1[ max_{r in R} (l(0) - l(r)) / r > c ] with c = 0.05
    l0 = torch.tensor([2.00, 2.00, 2.00, 2.00])
    # pos 0: r=1 gain = 0.20 > 0.05 -> 1 (best r=1)
    # pos 1: r=1 gain = 0.02, r=2 gain = (2.00 - 1.80)/2 = 0.10 > 0.05 -> 1 (best r=2)
    # pos 2: r=1 gain = 0.05 (not strictly > 0.05), r=2 gain = 0.04 -> 0
    # pos 3: r=1 gain = -0.10, r=2 gain = -0.05 -> 0
    losses_by_r = {
        1: torch.tensor([1.80, 1.98, 1.95, 2.10]),
        2: torch.tensor([1.70, 1.80, 1.92, 2.10]),
    }
    reader = UncertaintyGatedMemoryTokenReader(16, 8, 8)
    hidden = torch.randn(4, 16)
    details = compute_lookahead_gate_labels(
        l0,
        losses_by_r,
        read_cost_nats=0.05,
        gate_scores=reader.gate_score(hidden),
        return_details=True,
    )
    assert torch.equal(details["labels"], torch.tensor([1.0, 1.0, 0.0, 0.0]))
    assert torch.equal(details["best_r"], torch.tensor([1, 2, 0, 0]))
    assert details["bce_loss"].requires_grad
    details["bce_loss"].backward()
    assert reader.uncertainty_gate.weight.grad is not None
    assert float(reader.uncertainty_gate.weight.grad.abs().sum().item()) > 0.0


def test_one_step_truncated_bptt_and_adaptive_gradient_clipper() -> None:
    torch.manual_seed(21)
    hidden_dim, key_dim, value_dim = 16, 8, 8
    reader = UncertaintyGatedMemoryTokenReader(hidden_dim, key_dim, value_dim, target_embed_rms=0.5)
    bank_keys = F.normalize(torch.randn(4, key_dim), dim=-1)
    bank_values = torch.randn(4, value_dim)

    def _lookup(q, *, hidden=None):
        return sparse_topk_lookup(q, bank_keys, bank_values, top_k=2, threshold=-1.0)

    # Amplifying recurrent transition (gain=2.5x per read step) to verify exact 1-step BPTT truncation!
    def _step_fn(h_in: torch.Tensor, mem_tok: torch.Tensor, _step_idx: int) -> torch.Tensor:
        return 2.5 * h_in + mem_tok

    h0 = torch.randn(1, hidden_dim, requires_grad=True)
    # 1. With truncate_bptt_1step=True over a 4-read burst:
    out_trunc = reader.run_memory_read_burst(
        h0, _step_fn, _lookup, max_reads=4, force_reads=4, truncate_bptt_1step=True
    )
    assert out_trunc["reads_performed"] == 4
    for m in out_trunc["memory_tokens"]:
        m.retain_grad()
    out_trunc["h_final"].pow(2).sum().backward()

    # Exact 1-step BPTT: ONLY the final read m_3 receives gradient from h_final; m_0..m_2 are detached!
    assert out_trunc["memory_tokens"][3].grad is not None
    assert float(out_trunc["memory_tokens"][3].grad.abs().sum().item()) > 0.0
    for early_idx in (0, 1, 2):
        g = out_trunc["memory_tokens"][early_idx].grad
        assert g is None or float(g.abs().sum().item()) == 0.0

    # Compare gradient norm vs full BPTT across 8 reads: full BPTT explodes (~2.5^7), 1-step stays O(1).
    reader.zero_grad()
    out_t8 = reader.run_memory_read_burst(
        torch.randn(1, hidden_dim), _step_fn, _lookup, max_reads=8, force_reads=8, truncate_bptt_1step=True
    )
    out_t8["h_final"].pow(2).sum().backward()
    trunc_grad_norm = math.sqrt(
        sum(float(p.grad.pow(2).sum().item()) for p in reader.parameters() if p.grad is not None)
    )

    reader.zero_grad()
    out_f8 = reader.run_memory_read_burst(
        torch.randn(1, hidden_dim), _step_fn, _lookup, max_reads=8, force_reads=8, truncate_bptt_1step=False
    )
    out_f8["h_final"].pow(2).sum().backward()
    full_grad_norm = math.sqrt(
        sum(float(p.grad.pow(2).sum().item()) for p in reader.parameters() if p.grad is not None)
    )
    assert full_grad_norm > 50.0 * trunc_grad_norm

    # 2. Per-example AdaptiveGradientClipper (clip at 4x EMA norm, skip >12x outliers, NaN fail-closed).
    clipper = AdaptiveGradientClipper(clip_mult=4.0, skip_mult=12.0, ema_decay=0.9, warmup_steps=3)
    p = nn.Parameter(torch.zeros(4))

    for _ in range(5):
        p.grad = torch.tensor([0.5, 0.5, 0.5, 0.5])  # exact L2 norm = 1.0
        dec = clipper.clip_parameters([p])
        assert not dec.clipped and not dec.skipped
    assert clipper.ema_norm == pytest.approx(1.0, abs=1e-5)

    # 6x EMA norm -> clipped cleanly down to 4x EMA norm!
    p.grad = torch.tensor([3.0, 3.0, 3.0, 3.0])  # L2 norm = 6.0
    dec_clip = clipper.clip_parameters([p])
    assert dec_clip.clipped is True and dec_clip.skipped is False
    assert float(p.grad.norm().item()) == pytest.approx(4.0, abs=1e-4)

    # >12x EMA norm -> outlier skipped & gradients zeroed without exploding EMA!
    ema_before_skip = clipper.ema_norm
    p.grad = torch.tensor([20.0, 20.0, 20.0, 20.0])  # L2 norm = 40.0 > 12x EMA
    dec_skip = clipper.clip_parameters([p])
    assert dec_skip.skipped is True and dec_skip.clipped is False
    assert torch.equal(p.grad, torch.zeros_like(p.grad))
    assert clipper.ema_norm == pytest.approx(ema_before_skip)

    # Non-finite NaN gradient -> fail-closed skip & zeroed.
    p.grad = torch.tensor([float("nan"), 1.0, 0.0, 0.0])
    dec_nan = clipper.clip_parameters([p])
    assert dec_nan.skipped is True
    assert torch.equal(p.grad, torch.zeros_like(p.grad))


# ---------------------------------------------------------------------------
# 6. PositionMemoryRuntime Backward-Compat (posmem-v5) + Auto-Activation
# ---------------------------------------------------------------------------


def _build_tiny_lfm2_checkpoint(tmp_path: Path) -> Path:
    base = tmp_path / "base"
    base.mkdir()
    config = Lfm2Config(
        vocab_size=64,
        hidden_size=32,
        intermediate_size=64,
        num_hidden_layers=4,
        num_attention_heads=4,
        num_key_value_heads=2,
        layer_types=["conv", "full_attention", "conv", "full_attention"],
        conv_L_cache=4,
        max_position_embeddings=128,
    )
    torch.manual_seed(55)
    Lfm2ForCausalLM(config).save_pretrained(base)
    tokenizer = PreTrainedTokenizerFast(
        tokenizer_object=Tokenizer(WordLevel({f"t{i}": i for i in range(64)}, unk_token="t0")),
        unk_token="t0",
        bos_token="t1",
        eos_token="t2",
        pad_token="t3",
    )
    tokenizer.backend_tokenizer.pre_tokenizer = WhitespaceSplit()
    tokenizer.chat_template = (
        "{% for message in messages %}"
        "{% if message['role'] == 'assistant' and message.get('reasoning_content') and loop.last %}"
        "{{ message['reasoning_content'] }}{% endif %}{{ message['content'] }}{% endfor %}assistant:"
    )
    tokenizer.save_pretrained(base)
    model, _, _, model_cfg = load_native_model(base, dtype=torch.float32, rank=4)
    ckpt = tmp_path / "native.pt"
    torch.save({"schema": CHECKPOINT_SCHEMA, "model_config": model_cfg, **model_state(model)}, ckpt)
    return ckpt


def _export_posmem_v5_dir(out_dir: Path, *, ff_dim: int) -> Path:
    from hindsight_kb.kb.base import Record
    from hindsight_kb.kb.sqlite import SQLiteKB
    from hindsight_kb.models.position_reader import PositionReader

    out_dir.mkdir(parents=True, exist_ok=True)
    key_dim, value_dim = 16, 12
    geom = SimpleNamespace(
        hidden_dim=32, ff_dim=int(ff_dim), kv_heads=2, head_dim=8, key_dim=key_dim, value_dim=value_dim
    )
    torch.manual_seed(99)
    reader = PositionReader(
        geom,
        ("conv", "full_attention", "conv", "full_attention"),
        query_layer=2,
        ffn_lora_rank=4,
        ffn_lora_upper_layers=2,
    )
    kb_path = out_dir / "kb.sqlite"
    with SQLiteKB(kb_path, key_dim, value_dim) as kb:
        kb.upsert(
            [
                Record(0, torch.randn(key_dim), torch.randn(value_dim), scope="agentic"),
                Record(1, torch.randn(key_dim), torch.randn(value_dim), scope="agentic"),
            ]
        )
        reader.save(
            out_dir / "position-memory.pt",
            decoder_identity="tiny-lfm2@posmem-v5",
            top_k=2,
            threshold=-1.0,
            database_id=kb.database_id,
            generation=kb.generation,
            training_lineage=("t0",),
            extra={"kb": kb_path.name, "index": "exact"},
        )
    return out_dir


def test_position_memory_runtime_posmem_v5_compat_and_memory_token_reader_activation(
    tmp_path: Path,
) -> None:
    ckpt = _build_tiny_lfm2_checkpoint(tmp_path)
    engine = load_native_engine(str(ckpt), device="cpu", dtype=torch.float32)
    actual_ff_dim = int(engine.shared_model.port.layers[0].feed_forward.w3.out_features)
    expected_emb_rms = compute_embedding_rms_norm(engine.shared_model.port.embedding_weight)

    # 1. Existing posmem-v5 directory (no memory_token_reader weights) loads 100% backward-compatibly!
    v5_dir = _export_posmem_v5_dir(tmp_path / "posmem_v5", ff_dim=actual_ff_dim)
    ids = torch.tensor([[4, 5, 6]], dtype=torch.long)

    with torch.inference_mode():
        base_out = native_step(engine.shared_model, ids)
        rt_v5 = PositionMemoryRuntime.from_dir(v5_dir, engine.shared_model, device="cpu")
        try:
            assert rt_v5.memory_token_reader is None
            assert rt_v5.memory_token_reader_active is False
            assert rt_v5.embedding_rms == pytest.approx(expected_emb_rms, rel=1e-5)
            health_v5 = rt_v5.health_payload()
            assert health_v5["memory_token_reader_active"] is False
            assert health_v5["memory_token_reads"] == 0

            # Exact step-0 identity with posmem-v5 zero-initialized gates.
            v5_out = native_step(engine.shared_model, ids, position_memory=rt_v5)
            assert torch.equal(v5_out["h_final"], base_out["h_final"])

            # maybe_read_memory_token is a clean no-op when inactive.
            did_read, tok, _ = rt_v5.maybe_read_memory_token(base_out["h_final"][:, -1:, :])
            assert did_read is False and tok is None
        finally:
            rt_v5.close()

    # 2. Add memory-token-reader.pt sidecar into the posmem directory -> seamless auto-activation!
    mtr = UncertaintyGatedMemoryTokenReader(
        hidden_dim=32,
        key_dim=16,
        value_dim=12,
        tau=0.0,
        max_consecutive_reads=2,
        max_total_reads=4,
    )
    with torch.no_grad():
        # Set gate bias positive so uncertainty gate fires immediately on test hidden state.
        mtr.uncertainty_gate.bias.fill_(1.5)
    saved_mtr_path = save_memory_token_reader(mtr, v5_dir)
    assert saved_mtr_path == v5_dir / MEMORY_TOKEN_READER_FILENAME
    reloaded_mtr = load_memory_token_reader(saved_mtr_path)
    assert reloaded_mtr.max_consecutive_reads == 2

    with torch.inference_mode():
        rt_fwem = PositionMemoryRuntime.from_dir(v5_dir, engine.shared_model, device="cpu")
        try:
            assert rt_fwem.memory_token_reader_active is True
            assert rt_fwem.memory_token_reader is not None
            assert float(rt_fwem.memory_token_reader.target_embed_rms.item()) == pytest.approx(
                expected_emb_rms, rel=1e-5
            )

            # Single memory-token read matches backbone embedding RMS norm!
            prefill = native_step(engine.shared_model, ids, position_memory=rt_fwem)
            state = MemoryReadSessionState()
            did_read, mem_tok, score = rt_fwem.maybe_read_memory_token(
                prefill["h_final"][:, -1:, :], state=state
            )
            assert did_read is True and mem_tok is not None and score > 0.0
            mem_rms = mem_tok.pow(2).mean(dim=-1).sqrt().item()
            assert mem_rms == pytest.approx(expected_emb_rms, rel=1e-4)

            # Live mid-generation post-final_norm additive residual memory-token reads (exact 4-engine parity):
            # default burst_per_token=False performs at most 1 read per decode token and tracks consecutive_reads
            # across tokens (matching SGLang & llama.cpp); explicit burst_per_token=True opts into multi-read bursts.
            state.reset()
            h_after1, cache_after, n_reads1 = rt_fwem.step_with_memory_reads(
                engine.shared_model,
                prefill["h_final"][:, -1:, :],
                prefill["cache"],
                state=state,
            )
            assert n_reads1 == 1
            assert state.consecutive_reads == 1 and state.total_reads == 1
            h_after2, _, n_reads2 = rt_fwem.step_with_memory_reads(
                engine.shared_model,
                prefill["h_final"][:, -1:, :],
                prefill["cache"],
                state=state,
            )
            assert n_reads2 == 1
            assert state.consecutive_reads == 2 and state.total_reads == 2
            # 3rd consecutive decode token hits max_consecutive_reads=2 cap -> 0 reads and resets consecutive_reads
            h_after3, _, n_reads3 = rt_fwem.step_with_memory_reads(
                engine.shared_model,
                prefill["h_final"][:, -1:, :],
                prefill["cache"],
                state=state,
            )
            assert n_reads3 == 0 and state.consecutive_reads == 0 and state.total_reads == 2
            assert cache_after.lengths[0] == ids.shape[1]  # post-final_norm additive residual does not pollute KV cache
            assert torch.isfinite(h_after2).all()
            assert not torch.equal(h_after1, prefill["h_final"][:, -1:, :])

            health_fwem = rt_fwem.health_payload()
            assert health_fwem["memory_token_reader_active"] is True
            assert health_fwem["memory_token_reads"] == 3  # 1 direct + 2 decode-step reads

            # Explicit burst_per_token=True still runs multi-read burst up to max_consecutive_reads=2.
            state.reset()
            _, _, n_burst = rt_fwem.step_with_memory_reads(
                engine.shared_model,
                prefill["h_final"][:, -1:, :],
                prefill["cache"],
                state=state,
                burst_per_token=True,
            )
            assert n_burst == 2
        finally:
            rt_fwem.close()

    # 3. Also verify inline memory_token_reader inside position-memory.pt auto-activates cleanly!
    inline_dir = _export_posmem_v5_dir(tmp_path / "posmem_inline", ff_dim=actual_ff_dim)
    pm_pt = inline_dir / "position-memory.pt"
    saved_blob = torch.load(pm_pt, map_location="cpu", weights_only=True)
    saved_blob["memory_token_reader"] = {
        "schema": "fwem_memory_token_reader_v1",
        "config": mtr.config_dict(),
        "state_dict": {k: v.detach().cpu() for k, v in mtr.state_dict().items()},
    }
    torch.save(saved_blob, pm_pt)
    with torch.inference_mode():
        rt_inline = PositionMemoryRuntime.from_dir(inline_dir, engine.shared_model, device="cpu")
        try:
            assert rt_inline.memory_token_reader_active is True
            assert rt_inline.cache_identity != rt_v5.cache_identity
        finally:
            rt_inline.close()

    # 4. Verify SGLang NatlangPositionMemory hook loads posmem-v5 + auto-activates memory-token-reader.pt!
    sglang_pm_path = (
        REPO_ROOT.parent
        / "sglang-natlang"
        / "python"
        / "sglang"
        / "srt"
        / "models"
        / "natlang_position_memory.py"
    )
    if sglang_pm_path.is_file():
        spec_sg = importlib.util.spec_from_file_location("sglang_natlang_pm_fwem_test", sglang_pm_path)
        assert spec_sg is not None and spec_sg.loader is not None
        mod_sg = importlib.util.module_from_spec(spec_sg)
        spec_sg.loader.exec_module(mod_sg)
        sg_cfg = SimpleNamespace(
            hidden_size=32,
            intermediate_size=actual_ff_dim,
            num_attention_heads=4,
            num_key_value_heads=2,
            head_dim=8,
            layer_types=("conv", "full_attention", "conv", "full_attention"),
        )
        sg_pm = mod_sg.NatlangPositionMemory.from_dir(v5_dir, sg_cfg, device="cpu")
        sg_pm.set_embedding_weight(engine.shared_model.port.embedding_weight)
        assert sg_pm.memory_token_reader_active is True
        assert sg_pm.embedding_rms == pytest.approx(expected_emb_rms, rel=1e-5)
        with torch.inference_mode():
            did_r, sg_tok, sg_score = sg_pm.maybe_read_memory_token(torch.randn(1, 32))
            assert did_r is True and sg_tok is not None and sg_score > 0.0
            assert sg_tok.pow(2).mean(dim=-1).sqrt().item() == pytest.approx(expected_emb_rms, rel=1e-4)
            assert sg_pm.health_payload()["memory_token_reader_active"] is True
            assert sg_pm.health_payload()["memory_token_reads"] == 1
            assert "embed_rms_target" in sg_pm.health_payload()

    # 5. Regression: embed_rms_target round-trips in both native and SGLang loaders & Lfm3ShortConv has no kv_edit bug.
    rms_dir = _export_posmem_v5_dir(tmp_path / "posmem_rms", ff_dim=actual_ff_dim)
    rms_pt = rms_dir / "position-memory.pt"
    rms_blob = torch.load(rms_pt, map_location="cpu", weights_only=True)
    rms_blob["embed_rms_target"] = 0.0205
    torch.save(rms_blob, rms_pt)
    with torch.inference_mode():
        rt_rms = PositionMemoryRuntime.from_dir(rms_dir, engine.shared_model, device="cpu")
        try:
            assert rt_rms.reader.embed_rms_target == pytest.approx(0.0205, rel=1e-6)
            assert rt_rms.health_payload()["embed_rms_target"] == pytest.approx(0.0205, rel=1e-6)
        finally:
            rt_rms.close()
    if sglang_pm_path.is_file():
        sg_rms = mod_sg.NatlangPositionMemory.from_dir(rms_dir, sg_cfg, device="cpu")
        assert sg_rms.reader.embed_rms_target == pytest.approx(0.0205, rel=1e-6)
        assert sg_rms.health_payload()["embed_rms_target"] == pytest.approx(0.0205, rel=1e-6)
        lfm3_src = (sglang_pm_path.parent / "lfm3.py").read_text(encoding="utf-8")
        conv_idx = lfm3_src.index("class Lfm3ShortConv")
        dec_idx = lfm3_src.index("class Lfm3DecoderLayer")
        assert "_NATLANG_POSITION_MEMORY.kv_edit" not in lfm3_src[conv_idx:dec_idx]


