"""Targeted CPU unit tests for the four 2026-12-02 architecture & reward fixes:
  1. Sinusoidal positional encoding + typed segment structure & body-only compression in
     GeneralPromptBottleneck (general_train_hook.py) and sinusoidal positional encoding in
     LiveExperienceWriter (live_kb_writer.py).
  2. Avoiding double-attenuation (~w_k^2) of low-evidence KB/support slots in CompiledSiteHead
     (compiled_site.py, kb_evidence_weighting='attention_only' default, 'both' opt-out + legacy load).
  3. Steering slot batch-marginal KL load-balancing regularizer (kl_mode='batch_marginal' default,
     'per_slot' opt-out), distinct role slot anchors in build_steering_datum, and format_steering_prompt
     (tinker_steering.py).
  4. Non-gaming delegation reward monotonically non-increasing in worker_tokens (tinker_rubrics.py).
"""
from __future__ import annotations

import math

import numpy as np
import pytest
import tinker
import torch

from natlang_neuralese.compiler.compiled_site import (
    HEADER_OPEN,
    HEADER_STOPS,
    CompiledSiteConfig,
    CompiledSiteHead,
    sinusoidal_positional_encoding,
)
from natlang_neuralese.compiler.general_train_hook import (
    SEGMENT_BODY,
    SEGMENT_SIGNATURE,
    GeneralCompilerHook,
    GeneralCompilerHookConfig,
    GeneralPromptBottleneck,
    build_header_segment_ids,
    detect_header_span_and_split,
    detect_header_token_span,
)
from natlang_neuralese.compiler.live_kb_writer import LiveExperienceWriter
from natlang_neuralese.compiler.tinker_steering import (
    DEFAULT_SLOT_ROLES,
    SteeringCodebook,
    SteeringConfig,
    build_steering_datum,
    compute_batch_marginal_kl,
    format_steering_prompt,
    make_tinker_steering_loss_fn,
)
from natlang_neuralese.rl.tinker_rubrics import (
    score_delegation_steering_rubric,
    score_episode_by_rubric,
)


# --------------------------------------------------------------------------- 1. Positional encoding & header structure


def test_positional_encoding_breaks_permutation_invariance_in_both_token_encoders():
    """Reversing input tokens must produce a substantial output change in BOTH GeneralPromptBottleneck and
    LiveExperienceWriter by default, and use_positional_encoding=False must opt out cleanly."""
    torch.manual_seed(42)
    x = torch.randn(1, 16, 32, dtype=torch.float32)
    x_rev = torch.flip(x, dims=[1]).contiguous()

    # A. GeneralPromptBottleneck
    cfg_on = GeneralCompilerHookConfig(
        hidden_dim=32, compressed_tokens=4, num_slots=6, value_dim=32, num_heads=4,
        use_positional_encoding=True,
    )
    mod_on = GeneralPromptBottleneck(cfg_on).eval()
    with torch.no_grad():
        y_fwd, _ = mod_on(x)
        y_rev, _ = mod_on(x_rev)
    diff_on = float((y_fwd - y_rev).abs().max().item())
    assert diff_on > 1e-4, f'Expected substantial order sensitivity with positional encoding, got {diff_on}'

    # Opt-out use_positional_encoding=False restores permutation invariance
    cfg_off = GeneralCompilerHookConfig(
        hidden_dim=32, compressed_tokens=4, num_slots=6, value_dim=32, num_heads=4,
        use_positional_encoding=False,
    )
    mod_off = GeneralPromptBottleneck(cfg_off).eval()
    mod_off.load_state_dict(mod_on.state_dict())
    with torch.no_grad():
        y_fwd_off, _ = mod_off(x)
        y_rev_off, _ = mod_off(x_rev)
    diff_off = float((y_fwd_off - y_rev_off).abs().max().item())
    assert diff_off < 1e-5, f'Expected permutation invariance when use_positional_encoding=False, got {diff_off}'

    # Works for arbitrary sequence length T (e.g. T=300) without checkpoint shape fragility
    with torch.no_grad():
        y_long, _ = mod_on(torch.randn(1, 300, 32))
    assert y_long.shape == (1, 4, 32)
    assert torch.isfinite(y_long).all()

    # B. LiveExperienceWriter
    torch.manual_seed(7)
    writer_on = LiveExperienceWriter(
        embed_dim=32, value_dim=24, key_dim=16, num_heads=4, hidden_dim=32,
        use_positional_encoding=True,
    ).eval()
    with torch.no_grad():
        z_fwd, k_fwd = writer_on.encode_experience_embeds(x)
        z_rev, k_rev = writer_on.encode_experience_embeds(x_rev)
        q_fwd = writer_on.encode_query_embeds(x)
        q_rev = writer_on.encode_query_embeds(x_rev)
    z_diff_on = float((z_fwd - z_rev).abs().max().item())
    k_diff_on = float((k_fwd - k_rev).abs().max().item())
    q_diff_on = float((q_fwd - q_rev).abs().max().item())
    assert z_diff_on > 1e-3, f'LiveExperienceWriter value must be order-sensitive, got {z_diff_on}'
    assert k_diff_on > 1e-3, f'LiveExperienceWriter key must be order-sensitive, got {k_diff_on}'
    assert q_diff_on > 1e-3, f'LiveExperienceWriter query must be order-sensitive, got {q_diff_on}'

    # Opt-out use_positional_encoding=False restores permutation invariance AND shares exact state_dict (0 extra params!)
    writer_off = LiveExperienceWriter(
        embed_dim=32, value_dim=24, key_dim=16, num_heads=4, hidden_dim=32,
        use_positional_encoding=False,
    ).eval()
    writer_off.load_state_dict(writer_on.state_dict(), strict=True)
    with torch.no_grad():
        z_fwd_off, k_fwd_off = writer_off.encode_experience_embeds(x)
        z_rev_off, k_rev_off = writer_off.encode_experience_embeds(x_rev)
    assert float((z_fwd_off - z_rev_off).abs().max().item()) < 1e-5
    assert float((k_fwd_off - k_rev_off).abs().max().item()) < 1e-5

    # Sinusoidal PE helper handles odd dims & arbitrary lengths cleanly
    pe = sinusoidal_positional_encoding(128, 33)
    assert pe.shape == (1, 128, 33) and torch.isfinite(pe).all()


class _CharTokenizer:
    """Character-level tokenizer preserving newlines accurately for compositional header tests."""

    def __init__(self):
        self._id: dict[str, int] = {}
        self._tok: list[str] = []

    def encode(self, text: str, add_special_tokens: bool = False) -> list[int]:
        out = []
        for ch in text:
            if ch not in self._id:
                self._id[ch] = len(self._tok)
                self._tok.append(ch)
            out.append(self._id[ch])
        return out

    def decode(self, ids) -> str:
        return ''.join(self._tok[int(i)] for i in ids)


def test_general_prompt_bottleneck_segment_embeddings_and_compress_body_only():
    """Verify 2-way signature/body segment embeddings and compress_body_only=True (default) vs False opt-out."""
    tok = _CharTokenizer()
    sig_line = f'{HEADER_OPEN} solve(x: string): string'
    body_text = 'Instructions:\nAlways validate inputs and emit concise verified JSON.'
    prefix_text = 'SYS '
    tail_text = f'{HEADER_STOPS[0]} x.\nans'
    full_text = f'{prefix_text}{sig_line}\n\n{body_text}{tail_text}'
    ids = np.asarray(tok.encode(full_text), dtype=np.int32)

    # Full header span (default detect_header_token_span keeps backward-compatible full span)
    full_span = detect_header_token_span(ids, tok, min_header_tokens=8, compress_body_only=False)
    assert full_span is not None
    assert tok.decode(ids[full_span[0] : full_span[1]]).startswith(sig_line)

    # Body-only span keeps signature visible as text and compresses only the instructions body
    body_det = detect_header_span_and_split(ids, tok, min_header_tokens=8, compress_body_only=True)
    assert body_det is not None
    body_span, rel_body = body_det
    assert rel_body == 0
    assert body_span[0] > full_span[0] and body_span[1] == full_span[1]
    visible_sig = tok.decode(ids[full_span[0] : body_span[0]])
    compressed_body = tok.decode(ids[body_span[0] : body_span[1]])
    assert sig_line in visible_sig
    assert compressed_body.startswith('Instructions:')

    # Full-header split provides positive rel_body_start for 2-way segment embeddings
    full_det = detect_header_span_and_split(ids, tok, min_header_tokens=8, compress_body_only=False)
    assert full_det is not None
    f_span, f_rel = full_det
    assert f_span == full_span
    assert f_rel is not None and 0 < f_rel < (f_span[1] - f_span[0])
    seg_ids = build_header_segment_ids(f_span[1] - f_span[0], f_rel)
    assert int((seg_ids[:f_rel] == SEGMENT_SIGNATURE).all()) == 1
    assert int((seg_ids[f_rel:] == SEGMENT_BODY).all()) == 1

    # Segment embeddings measurably differentiate signature vs body tokens, and omitted segment_ids falls back to body
    torch.manual_seed(0)
    cfg_full = GeneralCompilerHookConfig(
        hidden_dim=16, compressed_tokens=4, num_slots=4, value_dim=16, num_heads=2,
        min_header_tokens=8, compress_body_only=False,
    )
    mod = GeneralPromptBottleneck(cfg_full).eval()
    # Amplify segment_emb with distinct non-constant directions so signature-vs-body effect is unmistakable
    with torch.no_grad():
        mod.segment_emb.weight[SEGMENT_SIGNATURE].copy_(torch.randn(16) * 0.5)
        mod.segment_emb.weight[SEGMENT_BODY].copy_(torch.randn(16) * 0.5)
    hdr_in = torch.randn(1, f_span[1] - f_span[0], 16)
    with torch.no_grad():
        y_default, _ = mod(hdr_in)
        y_all_body, _ = mod(hdr_in, segment_ids=torch.full((f_span[1] - f_span[0],), SEGMENT_BODY, dtype=torch.long))
        y_split, _ = mod(hdr_in, segment_ids=seg_ids)
    assert torch.allclose(y_default, y_all_body, atol=1e-6)
    assert float((y_split - y_default).abs().max().item()) > 1e-3

    # GeneralCompilerHook respects compress_body_only=True by default and False as opt-out
    chain = {'ids': ids, 'segs': [(len(ids) - 3, 3, {'sample': ids[-3:]})], 'imports': [], 'sources': {}}
    hook_body = GeneralCompilerHook(
        GeneralCompilerHookConfig(hidden_dim=16, compressed_tokens=4, num_slots=4, value_dim=16, num_heads=2, min_header_tokens=8),
        tok,
    )
    assert hook_body.config.compress_body_only is True
    assert hook_body.header_span_of(chain) == body_span

    hook_full = GeneralCompilerHook(cfg_full, tok)
    assert hook_full.header_span_of(chain) == full_span
    assert hook_full._split_cache[id(chain)] == f_rel

    # Legacy config dict without new fields loads cleanly with backward-compatible defaults
    legacy = GeneralCompilerHookConfig.from_dict({'hidden_dim': 16, 'compressed_tokens': 8})
    assert legacy.use_positional_encoding is False
    assert legacy.compress_body_only is False


# --------------------------------------------------------------------------- 2. Avoid double-attenuation of KB slots


def test_compiled_site_kb_evidence_weighting_attention_only_vs_legacy_both():
    """Under default kb_evidence_weighting='attention_only', low-weight KB/support slots are NOT value-shrunk by g_k
    while log(w_k) still competes against log(null_mass) in attention; legacy configs without the key load as 'both'."""
    layout = (('layers.0.gated_inputs', (8,)), ('layers.1.v', (2, 4)))
    targets = ('layers.0.self_attn.q_proj.weight',)

    cfg_new = CompiledSiteConfig(
        layout=layout, targets=targets, rank=4, num_slots=2, value_dim=16, key_dim=8,
        num_heads=2, adapter_heads=2, adapter_inner_rank=2, null_mass=0.5,
        support_conditioning=True,
    )
    assert cfg_new.kb_evidence_weighting == 'attention_only'
    assert CompiledSiteConfig.from_dict(cfg_new.to_dict()) == cfg_new

    # Legacy saved config dict missing kb_evidence_weighting MUST load as 'both' for bit-compatibility
    legacy_dict = cfg_new.to_dict()
    legacy_dict.pop('kb_evidence_weighting')
    cfg_legacy = CompiledSiteConfig.from_dict(legacy_dict)
    assert cfg_legacy.kb_evidence_weighting == 'both'

    # Invalid weighting value fails fast
    with pytest.raises(ValueError, match='kb_evidence_weighting'):
        CompiledSiteConfig(layout=layout, targets=targets, kb_evidence_weighting='invalid')

    torch.manual_seed(3)
    head_attn = CompiledSiteHead(cfg_new).eval()
    head_both = CompiledSiteHead(cfg_legacy).eval()
    head_both.load_state_dict(head_attn.state_dict())

    z_site = torch.randn(1, 2, 16)
    w_site = torch.ones(1, 2)
    z_sup = torch.ones(1, 1, 16) * 2.0
    w_sup = torch.tensor([[0.05]])  # low weight -> g_sup = 0.05 / 0.55 = 0.0909
    z_kb = torch.ones(1, 2, 16) * 3.0
    w_kb = torch.tensor([[0.05, 0.0]])  # slot 0 low weight, slot 1 invalid (weight 0)
    v_kb = torch.tensor([[True, False]])

    z_all_a, logw_a, pad_a = head_attn._assemble_unified_slots(
        z_site, w_site, z_support=z_sup, w_support=w_sup, z_kb=z_kb, w_kb=w_kb, kb_valid=v_kb,
    )
    z_all_b, logw_b, pad_b = head_both._assemble_unified_slots(
        z_site, w_site, z_support=z_sup, w_support=w_sup, z_kb=z_kb, w_kb=w_kb, kb_valid=v_kb,
    )

    # Attention logits log_w and padding masks are IDENTICAL between modes (evidence still competes via log_w!)
    assert torch.allclose(logw_a, logw_b)
    assert torch.equal(pad_a, pad_b)

    # Slot ordering: [0:2]=site, [2]=support, [3:5]=kb, [5]=null
    kb_emb = head_attn.slot_type_emb.weight[1].view(1, 1, 16)
    sup_emb = head_attn.support_type_emb
    g_low = 0.05 / (0.5 + 0.05)

    # Under 'attention_only', z_kb[0] and z_sup[0] are NOT shrunk by g_low; invalid slot 1 is still zeroed!
    assert torch.allclose(z_all_a[:, 2:3, :], z_sup + sup_emb, atol=1e-6)
    assert torch.allclose(z_all_a[:, 3:4, :], z_kb[:, 0:1, :] + kb_emb, atol=1e-6)
    assert torch.allclose(z_all_a[:, 4:5, :], kb_emb, atol=1e-6)  # invalid slot masked by v_k

    # Under 'both', z_kb[0] and z_sup[0] ARE shrunk by g_low (exact legacy behavior)
    assert torch.allclose(z_all_b[:, 2:3, :], z_sup * g_low + sup_emb, atol=1e-6)
    assert torch.allclose(z_all_b[:, 3:4, :], z_kb[:, 0:1, :] * g_low + kb_emb, atol=1e-6)


# --------------------------------------------------------------------------- 3. Steering batch-marginal KL & role anchors


def test_steering_batch_marginal_kl_distinct_vs_collapsed_and_single_item():
    """Sharp one-hot slots using distinct codes across a batch must have ~0 batch-marginal KL, whereas a collapsed
    single-code batch must have high KL (~log K); B==1 returns 0.0 cleanly without crashing."""
    k = 4
    # Sharp one-hot slots using all 4 distinct codes uniformly across B=2, M=2
    p_sharp_0 = torch.tensor([[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0]])
    p_sharp_1 = torch.tensor([[0.0, 0.0, 1.0, 0.0], [0.0, 0.0, 0.0, 1.0]])
    kl_distinct = compute_batch_marginal_kl([p_sharp_0, p_sharp_1])
    assert float(kl_distinct.item()) == pytest.approx(0.0, abs=1e-6)

    # Collapsed batch: every slot puts 1.0 on code 0 -> KL = log(K)
    p_col = torch.tensor([[1.0, 0.0, 0.0, 0.0], [1.0, 0.0, 0.0, 0.0]])
    kl_collapsed = compute_batch_marginal_kl([p_col, p_col])
    assert float(kl_collapsed.item()) == pytest.approx(math.log(k), rel=1e-4)
    assert float(kl_collapsed.item()) > 1.0

    # B == 1 returns 0.0 cleanly (does not crash or penalize sharp single-item slots)
    kl_single = compute_batch_marginal_kl([p_col])
    assert float(kl_single.item()) == 0.0

    # End-to-end inside make_tinker_steering_loss_fn: batch_marginal (default) vs per_slot (opt-out)
    cb_ids = [100, 101, 102, 103]
    d0, pos0 = build_steering_datum([10, 11], cb_ids, num_slots=2)
    d1, pos1 = build_steering_datum([20, 21], cb_ids, num_slots=2)

    lp_sharp_0 = torch.zeros(3, 4)
    lp_sharp_0[pos0[0]] = torch.tensor([20.0, -20.0, -20.0, -20.0])
    lp_sharp_0[pos0[1]] = torch.tensor([-20.0, 20.0, -20.0, -20.0])
    lp_sharp_1 = torch.zeros(3, 4)
    lp_sharp_1[pos1[0]] = torch.tensor([-20.0, -20.0, 20.0, -20.0])
    lp_sharp_1[pos1[1]] = torch.tensor([-20.0, -20.0, -20.0, 20.0])

    lp_col = torch.zeros(3, 4)
    lp_col[pos0[0]] = torch.tensor([20.0, -20.0, -20.0, -20.0])
    lp_col[pos0[1]] = torch.tensor([20.0, -20.0, -20.0, -20.0])

    def _zero_student(_idx: int, z: torch.Tensor) -> torch.Tensor:
        return z.sum() * 0.0

    cfg_marg = SteeringConfig(num_slots=2, codebook_size=4, d_lfm=8, kl_uniform_weight=1.0, ablation_check=False)
    assert cfg_marg.kl_mode == 'batch_marginal'
    cb_marg = SteeringCodebook(cfg_marg)
    loss_fn_marg = make_tinker_steering_loss_fn(cb_marg, _zero_student)

    l_dist, m_dist = loss_fn_marg([d0, d1], [lp_sharp_0, lp_sharp_1])
    l_coll, m_coll = loss_fn_marg([d0, d1], [lp_col, lp_col])
    l_one, m_one = loss_fn_marg([d0], [lp_col])

    assert float(l_dist.item()) < 1e-4
    assert float(m_dist['steering_kl_uniform']) < 1e-4
    assert float(m_dist['steering_kl_per_slot']) > 1.0  # per-slot KL would have fought sharp codes!
    assert float(l_coll.item()) == pytest.approx(math.log(4), rel=1e-3)
    assert float(l_one.item()) == 0.0 and float(m_one['steering_kl_uniform']) == 0.0

    # Opt-out kl_mode='per_slot' preserves legacy per-slot KL penalty
    cfg_ps = SteeringConfig(
        num_slots=2, codebook_size=4, d_lfm=8, kl_uniform_weight=1.0, kl_mode='per_slot', ablation_check=False,
    )
    cb_ps = SteeringCodebook(cfg_ps)
    loss_fn_ps = make_tinker_steering_loss_fn(cb_ps, _zero_student)
    l_dist_ps, m_dist_ps = loss_fn_ps([d0, d1], [lp_sharp_0, lp_sharp_1])
    assert float(l_dist_ps.item()) == pytest.approx(math.log(4), rel=1e-3)
    assert float(m_dist_ps['steering_kl_uniform']) == pytest.approx(math.log(4), rel=1e-3)


def test_steering_distinct_slot_anchors_and_format_steering_prompt():
    """Verify distinct slot_anchor_token_ids (len==M and len==M-1), backward compatibility, and format_steering_prompt."""
    assert DEFAULT_SLOT_ROLES == ('condition', 'evidence', 'invariant', 'next_action')

    prompt = format_steering_prompt(
        'Patch failed with KeyError on config.retry.',
        consumer_question='Which invariant prevents KeyError in load_config?',
    )
    assert 'Patch failed with KeyError' in prompt
    assert 'Consumer question:\nWhich invariant prevents KeyError in load_config?' in prompt
    for idx, role in enumerate(DEFAULT_SLOT_ROLES):
        assert f'slot_{idx} ({role})' in prompt

    cb_ids = [100, 101, 102, 103]
    prompt_ids = [10, 11, 12]

    # Case 1: len(slot_anchor_token_ids) == num_slots -> 1 distinct anchor appended per slot
    anchors_4 = [501, 502, 503, 504]
    d_full, pos_full = build_steering_datum(
        prompt_ids, cb_ids, num_slots=4, slot_anchor_token_ids=anchors_4, tinker_mod=tinker,
    )
    in_full = [int(t) for c in d_full.model_input.chunks for t in c.tokens]
    assert in_full == [10, 11, 12, 501, 502, 503, 504]
    assert pos_full == [3, 4, 5, 6]
    assert d_full.loss_fn_inputs['target_tokens'].shape == [7, 4]
    # Each slot position directly sits on its own distinct role anchor token!
    assert [in_full[p] for p in pos_full] == anchors_4

    # Case 2: len(slot_anchor_token_ids) == num_slots - 1 -> distinct anchors for slots 1..M-1
    anchors_3 = [601, 602, 603]
    d_m1, pos_m1 = build_steering_datum(
        prompt_ids, cb_ids, num_slots=4, slot_anchor_token_ids=anchors_3, tinker_mod=tinker,
    )
    in_m1 = [int(t) for c in d_m1.model_input.chunks for t in c.tokens]
    assert in_m1 == [10, 11, 12, 601, 602, 603]
    assert pos_m1 == [2, 3, 4, 5]

    # Case 3: legacy slot_anchor_token_id unchanged
    d_leg, pos_leg = build_steering_datum(
        prompt_ids, cb_ids, num_slots=4, slot_anchor_token_id=777, tinker_mod=tinker,
    )
    in_leg = [int(t) for c in d_leg.model_input.chunks for t in c.tokens]
    assert in_leg == [10, 11, 12, 777, 777, 777]
    assert pos_leg == [2, 3, 4, 5]

    # Invalid anchor count fails fast
    with pytest.raises(ValueError, match='slot_anchor_token_ids'):
        build_steering_datum(prompt_ids, cb_ids, num_slots=4, slot_anchor_token_ids=[1, 2], tinker_mod=tinker)


# --------------------------------------------------------------------------- 4. Delegation reward anti-verbosity gaming


def test_delegation_reward_monotonically_non_increasing_in_worker_tokens():
    """Holding inkling_tokens and task_passed=True fixed, increasing worker_tokens (200 -> 2000 -> 10000) must
    NEVER increase reward (eliminates worker-verbosity gaming)."""
    worker_token_levels = [200, 400, 800, 1500, 2000, 5000, 10000]
    rewards = []
    delegs = []
    for wt in worker_token_levels:
        sc = score_delegation_steering_rubric(
            task_passed=True,
            inkling_tokens=250,
            inkling_token_budget=1000,
            worker_tokens=wt,
            worker_calls_succeeded=2,
            worker_calls_total=2,
        )
        assert sc.passed is True
        rewards.append(sc.reward)
        delegs.append(sc.components['worker_delegation'])

    # Strictly non-increasing across the entire range, and strictly lower at 2000 than at 200!
    for prev_r, next_r in zip(rewards, rewards[1:]):
        assert next_r <= prev_r + 1e-12
    assert rewards[worker_token_levels.index(2000)] < rewards[worker_token_levels.index(200)]
    assert delegs[worker_token_levels.index(10000)] == 0.0  # extreme worker verbosity wipes delegation bonus

    # Also holds without an explicit inkling_token_budget
    r_no_bud_lo = score_delegation_steering_rubric(
        task_passed=True, inkling_tokens=250, inkling_token_budget=None,
        worker_tokens=200, worker_calls_succeeded=1, worker_calls_total=1,
    )
    r_no_bud_hi = score_delegation_steering_rubric(
        task_passed=True, inkling_tokens=250, inkling_token_budget=None,
        worker_tokens=2000, worker_calls_succeeded=1, worker_calls_total=1,
    )
    assert r_no_bud_hi.reward <= r_no_bud_lo.reward

    # Also holds through unified score_episode_by_rubric dispatch
    _, sc_200 = score_episode_by_rubric(
        'delegation_steering',
        scored_row={'outcome': 'task_success', 'reward': {'quality': 1.0, 'graded': 1.0}},
        inkling_tokens=250, inkling_token_budget=1000,
        worker_tokens=200, worker_calls_succeeded=2, worker_calls_total=2,
    )
    _, sc_2000 = score_episode_by_rubric(
        'delegation_steering',
        scored_row={'outcome': 'task_success', 'reward': {'quality': 1.0, 'graded': 1.0}},
        inkling_tokens=250, inkling_token_budget=1000,
        worker_tokens=2000, worker_calls_succeeded=2, worker_calls_total=2,
    )
    assert sc_2000.reward < sc_200.reward

    # Opt-out legacy_offload_share=True reproduces old behavior when explicitly requested
    sc_leg_200 = score_delegation_steering_rubric(
        task_passed=True, inkling_tokens=250, inkling_token_budget=1000,
        worker_tokens=200, worker_calls_succeeded=2, worker_calls_total=2,
        legacy_offload_share=True,
    )
    sc_leg_2000 = score_delegation_steering_rubric(
        task_passed=True, inkling_tokens=250, inkling_token_budget=1000,
        worker_tokens=2000, worker_calls_succeeded=2, worker_calls_total=2,
        legacy_offload_share=True,
    )
    assert sc_leg_2000.reward > sc_leg_200.reward


def test_t2_warmup_auto_scaling_and_freeze_site_flag():
    from natlang_neuralese.compiler.run_t2 import resolve_warmup_schedule

    # Short 100-step proof with default 200/250 warmups auto-scales to 10/20 so peak LR and adapter branch run.
    w, kb_w, scaled = resolve_warmup_schedule(100, 200, 250)
    assert (w, kb_w, scaled) == (10, 20, True)

    # Full 5000-step run keeps 200/250 untouched.
    assert resolve_warmup_schedule(5000, 200, 250) == (200, 250, False)

    # Opt-out preserves raw values.
    assert resolve_warmup_schedule(100, 200, 250, allow_unscaled=True) == (200, 250, False)

    # Explicit 0 kb_warmup_steps stays 0.
    assert resolve_warmup_schedule(100, 200, 0) == (10, 0, True)
