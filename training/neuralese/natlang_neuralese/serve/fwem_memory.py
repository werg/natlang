"""FWEM-inspired training, alignment, and uncertainty-gated sparse memory-token reading.

Clean first-principles implementation combining Fast Weight External Memory (arXiv:2612.27029)
architectural and training lessons with NatLang / Hindsight-KB's sparse top-K external KB:

  1. ``match_embedding_rms_norm``: RMS-norm parity between injected continuous memory tokens /
     latent KB vectors and the backbone's input token embedding table (exact 0 -> 0 miss abstention).
  2. ``filter_counterfactual_memory_pairs``: strict counterfactual memory-necessity filter keeping
     only examples where the frozen base model succeeds with the source passage and fails without it.
  3. ``fwem_dual_prior_anchor_loss``: oracle-in-context forward KL distillation paired with dual
     prior-anchor KL regularizers on BOTH empty-KB and irrelevant/wrong-KB conditions.
  4. ``select_memory_adaptation_params`` & ``FixedReadWarmupSchedule``: freeze 100% of backbone
     FFN/MLP weights during memory adaptation (adapting only attention/conv/recurrence/routing +
     KB/gate projections) with optional fixed-read warmup before unlocking learned read gates.
  5. ``UncertaintyGatedMemoryTokenReader``: autoregressive mid-generation sparse KB memory-token
     reader with zero-initialized RMS-norm linear uncertainty gate, lookahead loss-reduction gate
     labeling + BCE loss, bounded consecutive/total read caps, optional ``<memory>`` RL trigger,
     1-step truncated BPTT across multi-read bursts, and per-example adaptive gradient clipping
     (clip at 4x EMA norm, skip >12x outliers).
"""
from __future__ import annotations

from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass
import math
from pathlib import Path
from typing import Any

import torch
from torch import nn
import torch.nn.functional as F


# ---------------------------------------------------------------------------
# 1. Embedding RMS-Norm Matching
# ---------------------------------------------------------------------------


def _embedding_rms_tensor(
    embedding_weight: torch.Tensor,
    *,
    eps: float = 1e-8,
    device: torch.device | None = None,
) -> torch.Tensor:
    """Compute scalar float32 mean per-token RMS norm of an embedding table without host sync."""
    if embedding_weight.ndim != 2 or embedding_weight.numel() == 0:
        raise ValueError(
            f"embedding_weight must be a non-empty 2D tensor [V, D], got {tuple(embedding_weight.shape)}"
        )
    if not math.isfinite(eps) or eps <= 0.0:
        raise ValueError(f"eps must be positive and finite, got {eps}")
    w = embedding_weight.detach().float()
    if device is not None and w.device != device:
        w = w.to(device=device)
    return w.pow(2).mean(dim=-1).add(float(eps)).sqrt().mean()


def compute_embedding_rms_norm(
    embedding_weight: torch.Tensor,
    *,
    eps: float = 1e-8,
) -> float:
    """Return the mean per-token RMS norm of a backbone token embedding table ``[V, D]``."""
    return float(_embedding_rms_tensor(embedding_weight, eps=eps).item())


def match_embedding_rms_norm(
    memory: torch.Tensor,
    embedding_weight: torch.Tensor | None = None,
    *,
    target_rms: float | torch.Tensor | None = None,
    eps: float = 1e-8,
) -> torch.Tensor:
    """Normalize and rescale continuous memory tokens / vectors to match backbone embedding RMS norm.

    For every non-zero vector ``v`` along the last dimension, computes:
        ``v_matched = (v / sqrt(mean(v^2) + eps)) * target_rms``
    so its RMS norm matches the backbone's input token embedding table while preserving
    exact ``0 -> 0`` abstention on zero vectors (KB misses) and clean, finite gradients everywhere.
    """
    if not math.isfinite(eps) or eps <= 0.0:
        raise ValueError(f"eps must be positive and finite, got {eps}")
    if target_rms is None and embedding_weight is None:
        raise ValueError("match_embedding_rms_norm requires either embedding_weight or target_rms")
    if target_rms is not None:
        if isinstance(target_rms, torch.Tensor):
            scale = target_rms.float().to(device=memory.device)
            if scale.ndim > 0:
                scale = scale.reshape(())
            scale_det = scale.detach()
            if not bool(torch.isfinite(scale_det).item()) or float(scale_det.item()) < 0.0:
                raise ValueError("target_rms must be finite and nonnegative")
        else:
            val = float(target_rms)
            if not math.isfinite(val) or val < 0.0:
                raise ValueError(f"target_rms must be finite and nonnegative, got {target_rms}")
            scale = torch.tensor(val, dtype=torch.float32, device=memory.device)
    else:
        assert embedding_weight is not None
        scale = _embedding_rms_tensor(embedding_weight, eps=eps, device=memory.device)

    xf = memory.float()
    inv_rms = torch.rsqrt(xf.pow(2).mean(dim=-1, keepdim=True).add(float(eps)))
    matched = xf * inv_rms * scale
    return matched.to(memory.dtype)


# ---------------------------------------------------------------------------
# 2. Counterfactual Memory-Necessity Filter
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class CounterfactualFilterStats:
    total: int
    kept: int
    dropped_failed_with_doc: int
    dropped_passed_without_doc: int
    dropped_insufficient_gap: int
    mean_nll_gap: float | None = None


def _extract_score_fields(
    raw: dict[str, Any] | float | int | bool | None,
    *,
    is_with_doc: bool,
) -> tuple[bool | None, float | None]:
    """Parse ``score_fn`` return value into ``(passed, nll)``."""
    if raw is None:
        return None, None
    if isinstance(raw, bool):
        return raw, None
    if isinstance(raw, (int, float)):
        return None, float(raw)
    if isinstance(raw, Mapping):
        if is_with_doc:
            passed = raw.get("pass_with_doc")
            nll = raw.get("nll_with_doc")
        else:
            passed = raw.get("pass_without_doc")
            if passed is None and raw.get("fail_without_doc") is not None:
                passed = not bool(raw["fail_without_doc"])
            nll = raw.get("nll_without_doc")
        if passed is None:
            for key in ("pass", "passed", "correct", "success"):
                if key in raw and raw[key] is not None:
                    passed = bool(raw[key])
                    break
        if nll is None:
            for key in ("nll", "loss", "ce"):
                if key in raw and raw[key] is not None:
                    nll = float(raw[key])
                    break
        return (None if passed is None else bool(passed)), (None if nll is None else float(nll))
    raise TypeError(f"Unsupported score_fn result type: {type(raw).__name__}")


def filter_counterfactual_memory_pairs(
    examples: Iterable[Mapping[str, Any]],
    *,
    min_gap_nats: float | None = None,
    max_nll_with_doc: float | None = None,
    require_pass_with_doc: bool = True,
    score_fn: Callable[[Mapping[str, Any], bool], dict[str, Any] | float | bool] | None = None,
    return_stats: bool = False,
) -> list[dict[str, Any]] | tuple[list[dict[str, Any]], CounterfactualFilterStats]:
    """Filter QA/continuation pairs to strictly retain counterfactual memory-necessary examples.

    Keeps an example iff:
      1. The frozen base model succeeds with the source passage in context
         (``pass_with_doc=True``, and ``nll_with_doc <= max_nll_with_doc`` when configured), AND
      2. The frozen base model fails without the source passage
         (``fail_without_doc=True`` / ``pass_without_doc=False``, and/or
         ``nll_without_doc - nll_with_doc >= min_gap_nats``).

    Fails closed on missing or non-finite measurements so 100% of memory training gradient
    genuinely requires external KB lookup.
    """
    if min_gap_nats is not None and (not math.isfinite(min_gap_nats) or min_gap_nats < 0.0):
        raise ValueError(f"min_gap_nats must be finite and nonnegative, got {min_gap_nats}")
    if max_nll_with_doc is not None and (not math.isfinite(max_nll_with_doc) or max_nll_with_doc < 0.0):
        raise ValueError(f"max_nll_with_doc must be finite and nonnegative, got {max_nll_with_doc}")

    kept: list[dict[str, Any]] = []
    total = 0
    dropped_failed_with_doc = 0
    dropped_passed_without_doc = 0
    dropped_insufficient_gap = 0
    kept_gaps: list[float] = []

    for raw_ex in examples:
        total += 1
        ex = dict(raw_ex)

        if score_fn is not None:
            p_with, nll_with = _extract_score_fields(score_fn(ex, True), is_with_doc=True)
            p_without, nll_without = _extract_score_fields(score_fn(ex, False), is_with_doc=False)
            if p_with is not None:
                ex["pass_with_doc"] = bool(p_with)
            if p_without is not None:
                ex["pass_without_doc"] = bool(p_without)
                ex["fail_without_doc"] = not bool(p_without)
            if nll_with is not None:
                ex["nll_with_doc"] = float(nll_with)
            if nll_without is not None:
                ex["nll_without_doc"] = float(nll_without)

        pass_with = ex.get("pass_with_doc")
        if pass_with is not None:
            pass_with = bool(pass_with)

        if "fail_without_doc" in ex and ex["fail_without_doc"] is not None:
            fail_without: bool | None = bool(ex["fail_without_doc"])
        elif "pass_without_doc" in ex and ex["pass_without_doc"] is not None:
            fail_without = not bool(ex["pass_without_doc"])
        else:
            fail_without = None

        raw_nll_with = ex.get("nll_with_doc")
        raw_nll_without = ex.get("nll_without_doc")
        nll_with_val = None if raw_nll_with is None else float(raw_nll_with)
        nll_without_val = None if raw_nll_without is None else float(raw_nll_without)
        if nll_with_val is not None and not math.isfinite(nll_with_val):
            nll_with_val = None
        if nll_without_val is not None and not math.isfinite(nll_without_val):
            nll_without_val = None
        gap = (
            (nll_without_val - nll_with_val)
            if (nll_with_val is not None and nll_without_val is not None)
            else None
        )

        # 1. Verify frozen base model succeeds with source document in context.
        if pass_with is False:
            dropped_failed_with_doc += 1
            continue
        if max_nll_with_doc is not None:
            if nll_with_val is None or nll_with_val > float(max_nll_with_doc):
                dropped_failed_with_doc += 1
                continue
        if require_pass_with_doc and pass_with is None:
            # Allow NLL-only continuation mode only when valid NLLs and an explicit min_gap_nats exist.
            if not (nll_with_val is not None and min_gap_nats is not None):
                dropped_failed_with_doc += 1
                continue

        # 2. Verify frozen base model fails without document (and/or satisfies NLL gap).
        if fail_without is False:
            dropped_passed_without_doc += 1
            continue

        if min_gap_nats is not None:
            if gap is not None:
                if gap < float(min_gap_nats):
                    dropped_insufficient_gap += 1
                    continue
            elif fail_without is not True:
                dropped_insufficient_gap += 1
                continue
        else:
            if fail_without is not True:
                dropped_insufficient_gap += 1
                continue

        if gap is not None:
            ex["nll_gap_nats"] = float(gap)
            kept_gaps.append(float(gap))
        kept.append(ex)

    stats = CounterfactualFilterStats(
        total=total,
        kept=len(kept),
        dropped_failed_with_doc=dropped_failed_with_doc,
        dropped_passed_without_doc=dropped_passed_without_doc,
        dropped_insufficient_gap=dropped_insufficient_gap,
        mean_nll_gap=(sum(kept_gaps) / len(kept_gaps)) if kept_gaps else None,
    )
    if return_stats:
        return kept, stats
    return kept


# ---------------------------------------------------------------------------
# 3. Oracle-in-Context Forward KL + Dual Prior-Anchor Loss
# ---------------------------------------------------------------------------


def _forward_kl_per_token(
    teacher_logits: torch.Tensor,
    student_logits: torch.Tensor,
    *,
    temperature: float = 1.0,
) -> torch.Tensor:
    """Compute exact per-token forward KL ``D_KL(p_teacher || p_student)`` in FP32."""
    if teacher_logits.shape != student_logits.shape:
        raise ValueError(
            f"Teacher logits shape {tuple(teacher_logits.shape)} != "
            f"student logits shape {tuple(student_logits.shape)}"
        )
    inv_t = 1.0 / float(temperature)
    log_p = F.log_softmax(teacher_logits.detach().float() * inv_t, dim=-1)
    log_q = F.log_softmax(student_logits.float() * inv_t, dim=-1)
    kl = (log_p.exp() * (log_p - log_q)).sum(dim=-1).clamp_min(0.0)
    if temperature != 1.0:
        kl = kl * (float(temperature) ** 2)
    return kl


def _masked_mean(values: torch.Tensor, mask: torch.Tensor | None) -> torch.Tensor:
    if mask is None:
        return values.mean()
    if mask.shape != values.shape:
        raise ValueError(f"mask shape {tuple(mask.shape)} != token shape {tuple(values.shape)}")
    weights = mask.to(device=values.device, dtype=values.dtype)
    total_w = weights.sum()
    if float(total_w.detach().item()) <= 0.0:
        return values.sum() * 0.0
    return (values * weights).sum() / total_w


def fwem_dual_prior_anchor_loss(
    oracle_logits: torch.Tensor,
    real_kb_logits: torch.Tensor,
    *,
    prior_logits: torch.Tensor | None = None,
    empty_kb_logits: torch.Tensor | None = None,
    wrong_kb_logits: torch.Tensor | None = None,
    mask: torch.Tensor | None = None,
    lambda_empty: float = 0.5,
    lambda_wrong: float = 0.5,
    temperature: float = 1.0,
    return_components: bool = False,
) -> torch.Tensor | tuple[torch.Tensor, dict[str, torch.Tensor]]:
    """Oracle-in-Context Forward KL + Dual Prior-Anchor regularizer:

        L = D_KL(p_0(a | doc, q) || p_theta(a | q; real_KB))
          + lambda_empty * D_KL(p_0(a | q) || p_theta(a | q; empty_KB))
          + lambda_wrong * D_KL(p_0(a | q) || p_theta(a | q; wrong_KB))

    Anchors empty-KB inference to the frozen base model (zero base-capability regression)
    AND anchors irrelevant/wrong-KB inference to ``p_0(a | q)`` (honest fallback / abstention
    without hallucination loops).
    """
    if not math.isfinite(lambda_empty) or lambda_empty < 0.0:
        raise ValueError(f"lambda_empty must be finite and nonnegative, got {lambda_empty}")
    if not math.isfinite(lambda_wrong) or lambda_wrong < 0.0:
        raise ValueError(f"lambda_wrong must be finite and nonnegative, got {lambda_wrong}")
    if not math.isfinite(temperature) or temperature <= 0.0:
        raise ValueError(f"temperature must be positive and finite, got {temperature}")

    needs_prior = (empty_kb_logits is not None and lambda_empty > 0.0) or (
        wrong_kb_logits is not None and lambda_wrong > 0.0
    )
    if needs_prior and prior_logits is None:
        raise ValueError(
            "prior_logits p_0(a | q) is required when empty_kb_logits or wrong_kb_logits is active"
        )

    kl_oracle = _masked_mean(
        _forward_kl_per_token(oracle_logits, real_kb_logits, temperature=temperature),
        mask,
    )
    zero = kl_oracle.new_zeros(())
    kl_empty = zero
    kl_wrong = zero
    total = kl_oracle

    if empty_kb_logits is not None and lambda_empty > 0.0:
        assert prior_logits is not None
        kl_empty = _masked_mean(
            _forward_kl_per_token(prior_logits, empty_kb_logits, temperature=temperature),
            mask,
        )
        total = total + float(lambda_empty) * kl_empty

    if wrong_kb_logits is not None and lambda_wrong > 0.0:
        assert prior_logits is not None
        kl_wrong = _masked_mean(
            _forward_kl_per_token(prior_logits, wrong_kb_logits, temperature=temperature),
            mask,
        )
        total = total + float(lambda_wrong) * kl_wrong

    if return_components:
        return total, {
            "total": total,
            "kl_oracle": kl_oracle,
            "kl_empty": kl_empty,
            "kl_wrong": kl_wrong,
        }
    return total


# ---------------------------------------------------------------------------
# 4. Frozen-MLP Backbone Adaptation & Fixed-Read Warmup
# ---------------------------------------------------------------------------

_MEMORY_AND_GATE_SEGMENTS = frozenset(
    {
        "position_reader",
        "memory_reader",
        "memory_token_reader",
        "memory_mlp",
        "mem_mlp_in",
        "mem_mlp_out",
        "value_in",
        "ffn_hyperlora",
        "hyperlora",
        "kb",
        "kb_proj",
        "kb_projector",
        "hindsight",
        "query_projector",
        "query_proj",
        "value_head",
        "value_proj",
        "projection",
        "address",
        "match_verifier",
        "read_gate",
        "uncertainty_gate",
        "memory_gates",
        "gates",
        "adapter_reader",
        "kv_reader",
        "memory_kv_bank",
        "residual",
        "kv",
    }
)

_READ_GATE_SEGMENTS = frozenset(
    {
        "uncertainty_gate",
        "read_gate",
    }
)

_BACKBONE_MLP_CONTAINER_SEGMENTS = frozenset(
    {
        "mlp",
        "feed_forward",
        "feedforward",
        "ffn",
        "ff",
        "moe",
        "experts",
        "shared_expert",
        "shared_experts",
        "block_sparse_moe",
    }
)

_BACKBONE_MLP_LEAF_SEGMENTS = frozenset(
    {
        "gate_proj",
        "up_proj",
        "down_proj",
        "gate_up_proj",
        "w1",
        "w2",
        "w3",
        "fc1",
        "fc2",
        "wi",
        "wo",
        "wi_0",
        "wi_1",
        "dense_h_to_4h",
        "dense_4h_to_h",
        "c_fc",
    }
)

_EMBEDDING_SEGMENTS = frozenset(
    {
        "embed_tokens",
        "embed",
        "embedding",
        "wte",
        "wpe",
        "lm_head",
        "output_embeddings",
        "tok_embeddings",
    }
)


def _name_segments(param_name: str) -> tuple[str, ...]:
    return tuple(seg.lower() for seg in param_name.split(".") if seg)


def is_memory_or_gate_param(param_name: str) -> bool:
    """Return True if ``param_name`` belongs to external KB, memory reader, HyperLoRA, or gate modules."""
    segs = _name_segments(param_name)
    return any(seg in _MEMORY_AND_GATE_SEGMENTS for seg in segs)


def is_read_gate_param(param_name: str) -> bool:
    """Return True if ``param_name`` belongs to the learned mid-generation uncertainty/read gate."""
    segs = _name_segments(param_name)
    return any(seg in _READ_GATE_SEGMENTS for seg in segs)


def is_backbone_mlp_param(param_name: str) -> bool:
    """Return True if ``param_name`` is a backbone FFN/MLP weight (including FFN-attached LoRA).

    External memory/KB/gate modules (including ``ffn_hyperlora`` and ``memory_token_reader``'s
    memory MLP) are explicitly excluded so only backbone FFN/MLP weights are frozen.
    """
    if is_memory_or_gate_param(param_name):
        return False
    segs = _name_segments(param_name)
    if any(seg in _BACKBONE_MLP_CONTAINER_SEGMENTS for seg in segs):
        return True
    if any(seg in _BACKBONE_MLP_LEAF_SEGMENTS for seg in segs):
        return True
    return False


def is_embedding_param(param_name: str) -> bool:
    if is_memory_or_gate_param(param_name):
        return False
    segs = _name_segments(param_name)
    return any(seg in _EMBEDDING_SEGMENTS for seg in segs)


def _iter_named_parameters(
    target: nn.Module | Mapping[str, nn.Module] | Sequence[nn.Module],
) -> Iterable[tuple[str, nn.Parameter]]:
    if isinstance(target, nn.Module):
        yield from target.named_parameters()
    elif isinstance(target, Mapping):
        for prefix, mod in target.items():
            for name, param in mod.named_parameters():
                yield f"{prefix}.{name}", param
    else:
        for idx, mod in enumerate(target):
            for name, param in mod.named_parameters():
                yield f"mod{idx}.{name}", param


def select_memory_adaptation_params(
    model: nn.Module | Mapping[str, nn.Module] | Sequence[nn.Module],
    *,
    freeze_backbone_mlp: bool = True,
    warmup_fixed_reads: bool = False,
    freeze_embeddings: bool = False,
    apply_freeze: bool = True,
    return_report: bool = False,
) -> list[nn.Parameter] | tuple[list[nn.Parameter], dict[str, Any]]:
    """Select trainable parameters for external-memory adaptation while freezing backbone FFN/MLP.

    When ``freeze_backbone_mlp=True`` (default), 100% of backbone FFN/MLP weights (including
    any LoRA layers attached to backbone MLPs) are frozen so the backbone cannot memorize
    training facts in its own MLP weights, leaving attention/conv/recurrence/routing + KB/reader/gate
    projections trainable.

    When ``warmup_fixed_reads=True``, learned read-gate parameters (``uncertainty_gate`` /
    ``read_gate``) are additionally held frozen so untrained memory noise cannot slam the gate shut.
    """
    trainable: list[nn.Parameter] = []
    seen_ids: set[int] = set()
    trainable_names: list[str] = []
    frozen_mlp_names: list[str] = []
    frozen_gate_warmup_names: list[str] = []
    frozen_embed_names: list[str] = []

    for name, param in _iter_named_parameters(model):
        pid = id(param)
        if pid in seen_ids:
            continue
        seen_ids.add(pid)

        freeze_reason: str | None = None
        if freeze_backbone_mlp and is_backbone_mlp_param(name):
            freeze_reason = "mlp"
        elif warmup_fixed_reads and is_read_gate_param(name):
            freeze_reason = "gate_warmup"
        elif freeze_embeddings and is_embedding_param(name):
            freeze_reason = "embed"

        if freeze_reason is not None:
            if apply_freeze:
                param.requires_grad_(False)
            if freeze_reason == "mlp":
                frozen_mlp_names.append(name)
            elif freeze_reason == "gate_warmup":
                frozen_gate_warmup_names.append(name)
            else:
                frozen_embed_names.append(name)
        else:
            if apply_freeze:
                param.requires_grad_(True)
            trainable.append(param)
            trainable_names.append(name)

    if return_report:
        report = {
            "freeze_backbone_mlp": bool(freeze_backbone_mlp),
            "warmup_fixed_reads": bool(warmup_fixed_reads),
            "freeze_embeddings": bool(freeze_embeddings),
            "trainable_count": len(trainable),
            "frozen_mlp_count": len(frozen_mlp_names),
            "frozen_gate_warmup_count": len(frozen_gate_warmup_names),
            "frozen_embed_count": len(frozen_embed_names),
            "trainable_names": trainable_names,
            "frozen_mlp_names": frozen_mlp_names,
            "frozen_gate_warmup_names": frozen_gate_warmup_names,
            "frozen_embed_names": frozen_embed_names,
        }
        return trainable, report
    return trainable


@dataclass(frozen=True)
class FixedReadWarmupSchedule:
    """Two-stage warmup controller: fixed memory reads first, learned uncertainty gate second."""

    warmup_steps: int = 0
    fixed_reads_per_step: int = 1

    def __post_init__(self) -> None:
        if int(self.warmup_steps) < 0:
            raise ValueError(f"warmup_steps must be >= 0, got {self.warmup_steps}")
        if int(self.fixed_reads_per_step) < 0:
            raise ValueError(
                f"fixed_reads_per_step must be >= 0, got {self.fixed_reads_per_step}"
            )

    def is_warmup(self, step: int) -> bool:
        return int(step) < int(self.warmup_steps)

    def configure_reader(self, reader: nn.Module, step: int) -> bool:
        """Toggle fixed-read warmup mode and freeze/unlock ``uncertainty_gate`` parameters."""
        in_warmup = self.is_warmup(step)
        if hasattr(reader, "fixed_read_warmup"):
            reader.fixed_read_warmup = in_warmup
        gate = getattr(reader, "uncertainty_gate", None)
        if gate is not None:
            gate.requires_grad_(not in_warmup)
        return in_warmup


# ---------------------------------------------------------------------------
# 5. Lookahead Loss-Reduction Gate Labeler & Adaptive Gradient Clipper
# ---------------------------------------------------------------------------


def gate_bce_loss(
    gate_scores: torch.Tensor,
    labels: torch.Tensor,
    *,
    mask: torch.Tensor | None = None,
    pos_weight: float | None = None,
) -> torch.Tensor:
    """Binary cross-entropy with logits for the linear uncertainty gate."""
    scores_f = gate_scores.float()
    labels_f = labels.detach().to(device=scores_f.device, dtype=torch.float32)
    if scores_f.shape != labels_f.shape:
        raise ValueError(
            f"gate_scores shape {tuple(scores_f.shape)} != labels shape {tuple(labels_f.shape)}"
        )
    pw = (
        torch.tensor(float(pos_weight), device=scores_f.device, dtype=torch.float32)
        if pos_weight is not None
        else None
    )
    per_pos = F.binary_cross_entropy_with_logits(scores_f, labels_f, pos_weight=pw, reduction="none")
    return _masked_mean(per_pos, mask)


def compute_lookahead_gate_labels(
    loss_no_read: torch.Tensor,
    losses_by_r: Mapping[int, torch.Tensor] | Sequence[tuple[int, torch.Tensor]],
    *,
    read_cost_nats: float = 0.05,
    gate_scores: torch.Tensor | None = None,
    mask: torch.Tensor | None = None,
    pos_weight: float | None = None,
    return_details: bool = False,
):
    """Compute lookahead loss-reduction gate labels (and optional BCE loss):

        y_t = 1[ max_{r in R} (l(0) - l(r)) / r > c ]

    Args:
        loss_no_read: ``l(0)`` tensor of per-position lookahead losses with 0 memory reads.
        losses_by_r: mapping ``{r: l(r)}`` (or sequence of ``(r, l(r))`` pairs) with ``r >= 1``.
        read_cost_nats: per-read cost threshold ``c`` in nats (default ``0.05``).
        gate_scores: optional predicted logits ``s_t``; when supplied, also returns BCE loss.
        mask: optional boolean/float mask for BCE loss reduction.
        pos_weight: optional positive-class weight for BCE loss.
        return_details: when True, returns a dict with ``labels``, ``best_gain``, ``best_r``,
            and (if ``gate_scores`` given) ``bce_loss``.
    """
    if not math.isfinite(read_cost_nats) or read_cost_nats < 0.0:
        raise ValueError(f"read_cost_nats must be finite and nonnegative, got {read_cost_nats}")
    items = list(losses_by_r.items()) if isinstance(losses_by_r, Mapping) else list(losses_by_r)
    if not items:
        raise ValueError("losses_by_r must contain at least one positive read count r")

    l0 = loss_no_read.detach().float()
    r_values: list[int] = []
    gains: list[torch.Tensor] = []
    for raw_r, loss_r in items:
        r = int(raw_r)
        if r <= 0:
            raise ValueError(f"Read count r must be positive, got {raw_r}")
        lr_f = loss_r.detach().to(device=l0.device, dtype=torch.float32)
        if lr_f.shape != l0.shape:
            raise ValueError(
                f"losses_by_r[{r}] shape {tuple(lr_f.shape)} != loss_no_read shape {tuple(l0.shape)}"
            )
        r_values.append(r)
        gains.append((l0 - lr_f) / float(r))

    stacked = torch.stack(gains, dim=0)
    best_gain, best_idx = stacked.max(dim=0)
    labels = (best_gain > float(read_cost_nats)).to(dtype=torch.float32)

    bce: torch.Tensor | None = None
    if gate_scores is not None:
        bce = gate_bce_loss(gate_scores, labels, mask=mask, pos_weight=pos_weight)

    if return_details:
        r_tensor = torch.tensor(r_values, device=l0.device, dtype=torch.long)
        best_r = torch.where(labels > 0.5, r_tensor[best_idx], torch.zeros_like(best_idx))
        out: dict[str, torch.Tensor] = {
            "labels": labels,
            "best_gain": best_gain,
            "best_r": best_r,
        }
        if bce is not None:
            out["bce_loss"] = bce
        return out

    if bce is not None:
        return labels, bce
    return labels


@dataclass(frozen=True)
class AdaptiveClipDecision:
    raw_norm: float
    ema_norm: float
    effective_scale: float
    clipped: bool
    skipped: bool


class AdaptiveGradientClipper:
    """Per-example adaptive gradient clipping (clip at 4x EMA norm, skip >12x outliers)."""

    def __init__(
        self,
        *,
        clip_mult: float = 4.0,
        skip_mult: float = 12.0,
        ema_decay: float = 0.95,
        warmup_steps: int = 8,
        max_init_norm: float | None = None,
        eps: float = 1e-8,
    ) -> None:
        if not math.isfinite(clip_mult) or clip_mult <= 0.0:
            raise ValueError(f"clip_mult must be positive and finite, got {clip_mult}")
        if not math.isfinite(skip_mult) or skip_mult < clip_mult:
            raise ValueError(f"skip_mult ({skip_mult}) must be >= clip_mult ({clip_mult})")
        if not math.isfinite(ema_decay) or not 0.0 <= ema_decay < 1.0:
            raise ValueError(f"ema_decay must be in [0, 1), got {ema_decay}")
        if int(warmup_steps) < 0:
            raise ValueError(f"warmup_steps must be >= 0, got {warmup_steps}")
        self.clip_mult = float(clip_mult)
        self.skip_mult = float(skip_mult)
        self.ema_decay = float(ema_decay)
        self.warmup_steps = int(warmup_steps)
        self.max_init_norm = None if max_init_norm is None else float(max_init_norm)
        self.eps = float(eps)
        self.ema_norm: float | None = None
        self.steps: int = 0
        self.clipped_count: int = 0
        self.skipped_count: int = 0

    def _grad_l2_norm(self, grads: Sequence[torch.Tensor]) -> float:
        if not grads:
            return 0.0
        sq_sum = 0.0
        for g in grads:
            gf = g.detach().float()
            val = float(gf.pow(2).sum().item())
            if not math.isfinite(val):
                return float("inf")
            sq_sum += val
        return math.sqrt(sq_sum)

    def clip_parameters(
        self,
        parameters: Iterable[nn.Parameter],
    ) -> AdaptiveClipDecision:
        """Inspect and adaptively clip or skip gradients on ``parameters`` in-place."""
        grads = [p.grad for p in parameters if p.grad is not None]
        raw_norm = self._grad_l2_norm(grads)

        # Fail closed on non-finite gradients.
        if not math.isfinite(raw_norm):
            for g in grads:
                g.zero_()
            self.skipped_count += 1
            return AdaptiveClipDecision(
                raw_norm=raw_norm,
                ema_norm=float(self.ema_norm or 0.0),
                effective_scale=0.0,
                clipped=False,
                skipped=True,
            )

        # Warmup phase: establish EMA baseline without spurious outlier skips.
        if self.ema_norm is None or self.steps < self.warmup_steps:
            scale = 1.0
            clipped = False
            eff_norm = raw_norm
            if self.max_init_norm is not None and raw_norm > self.max_init_norm:
                scale = self.max_init_norm / max(raw_norm, self.eps)
                for g in grads:
                    g.mul_(scale)
                clipped = True
                eff_norm = self.max_init_norm
                self.clipped_count += 1
            if self.ema_norm is None:
                self.ema_norm = max(eff_norm, self.eps)
            else:
                self.ema_norm = self.ema_decay * self.ema_norm + (1.0 - self.ema_decay) * eff_norm
            self.steps += 1
            return AdaptiveClipDecision(
                raw_norm=raw_norm,
                ema_norm=float(self.ema_norm),
                effective_scale=scale,
                clipped=clipped,
                skipped=False,
            )

        ema = max(float(self.ema_norm), self.eps)
        if raw_norm > self.skip_mult * ema:
            for g in grads:
                g.zero_()
            self.skipped_count += 1
            self.steps += 1
            return AdaptiveClipDecision(
                raw_norm=raw_norm,
                ema_norm=ema,
                effective_scale=0.0,
                clipped=False,
                skipped=True,
            )

        if raw_norm > self.clip_mult * ema:
            target = self.clip_mult * ema
            scale = target / max(raw_norm, self.eps)
            for g in grads:
                g.mul_(scale)
            self.ema_norm = self.ema_decay * ema + (1.0 - self.ema_decay) * target
            self.clipped_count += 1
            self.steps += 1
            return AdaptiveClipDecision(
                raw_norm=raw_norm,
                ema_norm=float(self.ema_norm),
                effective_scale=scale,
                clipped=True,
                skipped=False,
            )

        self.ema_norm = self.ema_decay * ema + (1.0 - self.ema_decay) * raw_norm
        self.steps += 1
        return AdaptiveClipDecision(
            raw_norm=raw_norm,
            ema_norm=float(self.ema_norm),
            effective_scale=1.0,
            clipped=False,
            skipped=False,
        )

    def state_dict(self) -> dict[str, Any]:
        return {
            "ema_norm": self.ema_norm,
            "steps": self.steps,
            "clipped_count": self.clipped_count,
            "skipped_count": self.skipped_count,
        }

    def load_state_dict(self, state: Mapping[str, Any]) -> None:
        self.ema_norm = state.get("ema_norm")
        self.steps = int(state.get("steps", 0))
        self.clipped_count = int(state.get("clipped_count", 0))
        self.skipped_count = int(state.get("skipped_count", 0))


# ---------------------------------------------------------------------------
# 6. Sparse Top-K KB Lookup & Uncertainty-Gated Mid-Generation Memory-Token Reader
# ---------------------------------------------------------------------------


def sparse_topk_lookup(
    query: torch.Tensor,
    bank_keys: torch.Tensor,
    bank_values: torch.Tensor,
    *,
    top_k: int = 4,
    threshold: float = 0.2,
    temperature: float = 0.1,
    null_mass: float = 1.0,
) -> tuple[torch.Tensor, torch.Tensor]:
    """Differentiable sparse top-K cosine lookup over external KB ``(bank_keys, bank_values)``.

    Returns ``(retrieved_values, hit_mask_bool)`` with exact zero payload on misses.
    """
    if bank_keys.ndim != 2 or bank_values.ndim != 2 or bank_keys.shape[0] != bank_values.shape[0]:
        raise ValueError("bank_keys [N, Dk] and bank_values [N, Dv] must be 2D with matching N")
    n_records = int(bank_keys.shape[0])
    out_prefix = query.shape[:-1]
    value_dim = int(bank_values.shape[1])
    if n_records == 0:
        return (
            query.new_zeros((*out_prefix, value_dim), dtype=torch.float32),
            torch.zeros(out_prefix, dtype=torch.bool, device=query.device),
        )
    qn = F.normalize(query.float(), dim=-1, eps=1e-6)
    kn = F.normalize(bank_keys.to(device=query.device, dtype=torch.float32), dim=-1, eps=1e-6)
    v_dev = bank_values.to(device=query.device, dtype=torch.float32)
    k_eff = min(max(1, int(top_k)), n_records)
    scores, idx = torch.matmul(qn, kn.T).topk(k_eff, dim=-1)
    scores = scores.clamp(-1.0, 1.0)
    hit_slots = scores > float(threshold)
    hit_mask = hit_slots.any(dim=-1)
    eff_temp = min(float(temperature), max(0.005, 0.25 * max(0.0, 1.0 - float(threshold))))
    evidence = (F.relu(scores - float(threshold)) / eff_temp).masked_fill(~hit_slots, 0.0)
    weights = evidence / (float(null_mass) + evidence.sum(dim=-1, keepdim=True))
    retrieved = (weights.unsqueeze(-1) * v_dev[idx]).sum(dim=-2)
    return retrieved, hit_mask


@dataclass
class MemoryReadSessionState:
    """Mutable per-sequence read budget state for mid-generation autoregressive memory reads."""

    consecutive_reads: int = 0
    total_reads: int = 0
    last_memory_token: torch.Tensor | None = None

    def record_read(self, memory_token: torch.Tensor | None = None) -> None:
        self.consecutive_reads += 1
        self.total_reads += 1
        self.last_memory_token = memory_token

    def record_text_token(self) -> None:
        self.consecutive_reads = 0

    def reset(self) -> None:
        self.consecutive_reads = 0
        self.total_reads = 0
        self.last_memory_token = None


class UncertaintyGatedMemoryTokenReader(nn.Module):
    """Uncertainty-gated mid-generation sparse KB memory-token reader.

    Combines FWEM's autoregressive continuous memory-token injection with NatLang / Hindsight-KB's
    sparse top-K external KB (avoiding dense MLP memory collision walls):

      1. Linear uncertainty gate: ``s_t = W_G * rms_norm(h_t) + b_G`` (zero-initialized,
         threshold ``tau = 0.0``), plus optional ``<memory>`` RL trigger token and strict
         consecutive (default 16) / total (default 64) read caps.
      2. Sparse KB query & retrieval: ``q_t = normalize(W_q * rms_norm(h_t) + b_q)`` retrieves
         top-K payloads ``v_t`` from the sparse KB (exact 0 on misses).
      3. Lightweight bias-free residual memory MLP + ``match_embedding_rms_norm`` emits a
         continuous memory token ``m_t`` matched to the backbone's input token embedding RMS norm
         for direct next-step injection via ``inputs_embeds``.
      4. Supports 1-step truncated BPTT across multi-read bursts and fixed-read warmup.
    """

    def __init__(
        self,
        hidden_dim: int,
        key_dim: int,
        value_dim: int,
        *,
        memory_mlp_dim: int | None = None,
        tau: float = 0.0,
        max_consecutive_reads: int = 16,
        max_total_reads: int = 64,
        memory_trigger_token_id: int | None = None,
        target_embed_rms: float | None = None,
        fixed_read_warmup: bool = False,
        eps: float = 1e-6,
    ) -> None:
        super().__init__()
        if hidden_dim <= 0 or key_dim <= 0 or value_dim <= 0:
            raise ValueError("hidden_dim, key_dim, and value_dim must be positive")
        if max_consecutive_reads < 1 or max_total_reads < 1:
            raise ValueError("max_consecutive_reads and max_total_reads must be >= 1")
        self.hidden_dim = int(hidden_dim)
        self.key_dim = int(key_dim)
        self.value_dim = int(value_dim)
        self.memory_mlp_dim = (
            int(memory_mlp_dim)
            if memory_mlp_dim is not None
            else max(self.hidden_dim, min(4 * self.hidden_dim, 2 * self.value_dim))
        )
        self.tau = float(tau)
        self.max_consecutive_reads = int(max_consecutive_reads)
        self.max_total_reads = int(max_total_reads)
        self.memory_trigger_token_id = (
            None if memory_trigger_token_id is None else int(memory_trigger_token_id)
        )
        self.fixed_read_warmup = bool(fixed_read_warmup)
        self.eps = float(eps)

        # 1. Zero-initialized linear uncertainty gate: s_t = W_G * rms_norm(h_t) + b_G
        self.uncertainty_gate = nn.Linear(self.hidden_dim, 1, bias=True)
        nn.init.zeros_(self.uncertainty_gate.weight)
        nn.init.zeros_(self.uncertainty_gate.bias)

        # 2. Sparse KB query projector: h_t -> normalized q_t in R^{key_dim}
        self.query_proj = nn.Linear(self.hidden_dim, self.key_dim, bias=True)
        nn.init.zeros_(self.query_proj.bias)

        # 3. Lightweight bias-free residual memory MLP (strictly preserves 0 -> 0 on KB misses)
        self.value_in = nn.Linear(self.value_dim, self.hidden_dim, bias=False)
        self.mem_mlp_in = nn.Linear(self.hidden_dim, self.memory_mlp_dim, bias=False)
        self.mem_mlp_out = nn.Linear(self.memory_mlp_dim, self.hidden_dim, bias=False)
        nn.init.normal_(self.mem_mlp_out.weight, std=0.02)

        # Optional cached target RMS norm of the backbone's input embedding table.
        self.register_buffer(
            "target_embed_rms",
            torch.tensor(
                float(target_embed_rms) if target_embed_rms is not None else -1.0,
                dtype=torch.float32,
            ),
        )

    def config_dict(self) -> dict[str, Any]:
        t_rms = float(self.target_embed_rms.item())
        return {
            "hidden_dim": self.hidden_dim,
            "key_dim": self.key_dim,
            "value_dim": self.value_dim,
            "memory_mlp_dim": self.memory_mlp_dim,
            "tau": self.tau,
            "max_consecutive_reads": self.max_consecutive_reads,
            "max_total_reads": self.max_total_reads,
            "memory_trigger_token_id": self.memory_trigger_token_id,
            "target_embed_rms": t_rms if t_rms >= 0.0 else None,
            "eps": self.eps,
        }

    @classmethod
    def from_config_dict(cls, cfg: Mapping[str, Any]) -> "UncertaintyGatedMemoryTokenReader":
        return cls(
            hidden_dim=int(cfg["hidden_dim"]),
            key_dim=int(cfg["key_dim"]),
            value_dim=int(cfg["value_dim"]),
            memory_mlp_dim=cfg.get("memory_mlp_dim"),
            tau=float(cfg.get("tau", 0.0)),
            max_consecutive_reads=int(cfg.get("max_consecutive_reads", 16)),
            max_total_reads=int(cfg.get("max_total_reads", 64)),
            memory_trigger_token_id=cfg.get("memory_trigger_token_id"),
            target_embed_rms=cfg.get("target_embed_rms"),
            eps=float(cfg.get("eps", 1e-6)),
        )

    def set_target_embed_rms(
        self,
        *,
        embedding_weight: torch.Tensor | None = None,
        target_rms: float | None = None,
    ) -> float:
        """Bind the backbone's input embedding RMS norm to this reader."""
        if target_rms is None:
            if embedding_weight is None:
                raise ValueError("Provide either embedding_weight or target_rms")
            val = compute_embedding_rms_norm(embedding_weight)
        else:
            val = float(target_rms)
            if not math.isfinite(val) or val < 0.0:
                raise ValueError(f"target_rms must be finite and nonnegative, got {target_rms}")
        self.target_embed_rms.fill_(val)
        return val

    def gate_score(self, hidden: torch.Tensor) -> torch.Tensor:
        """Compute linear uncertainty gate logit ``s_t = W_G * rms_norm(h_t) + b_G``."""
        h_norm = F.rms_norm(hidden.float(), (self.hidden_dim,), eps=self.eps)
        h_cast = h_norm.to(self.uncertainty_gate.weight.dtype)
        return self.uncertainty_gate(h_cast).float().squeeze(-1)

    def encode_query(self, hidden: torch.Tensor) -> torch.Tensor:
        """Project ``h_t`` to L2-normalized sparse KB query ``q_t``."""
        h_norm = F.rms_norm(hidden.float(), (self.hidden_dim,), eps=self.eps)
        q_raw = self.query_proj(h_norm.to(self.query_proj.weight.dtype)).float()
        return F.normalize(q_raw, dim=-1, eps=1e-6)

    def project_memory_token(
        self,
        retrieved_value: torch.Tensor,
        *,
        embedding_weight: torch.Tensor | None = None,
        target_rms: float | torch.Tensor | None = None,
    ) -> torch.Tensor:
        """Map sparse KB payload ``v_t`` through residual memory MLP + ``match_embedding_rms_norm``."""
        vf = retrieved_value.float()
        v_bounded = vf * torch.rsqrt(vf.pow(2).mean(dim=-1, keepdim=True).add(1.0))
        base = self.value_in(v_bounded.to(self.value_in.weight.dtype))
        resid = self.mem_mlp_out(F.silu(self.mem_mlp_in(base)))
        raw_token = base + resid

        eff_target_rms = target_rms
        if eff_target_rms is None and embedding_weight is None:
            buf_val = float(self.target_embed_rms.item())
            if buf_val >= 0.0:
                eff_target_rms = self.target_embed_rms
            else:
                eff_target_rms = 1.0
        return match_embedding_rms_norm(
            raw_token,
            embedding_weight=embedding_weight,
            target_rms=eff_target_rms,
        ).to(retrieved_value.dtype)

    def _call_lookup(
        self,
        lookup_fn: Callable,
        query: torch.Tensor,
        hidden: torch.Tensor,
    ) -> tuple[torch.Tensor, torch.Tensor]:
        try:
            res = lookup_fn(query, hidden=hidden)
        except TypeError:
            res = lookup_fn(query)
        if isinstance(res, tuple) and len(res) == 2:
            retrieved, hit_mask = res
            return retrieved, hit_mask.bool()
        retrieved = res
        hit_mask = retrieved.detach().abs().sum(dim=-1) > 0
        return retrieved, hit_mask

    def can_read(self, state: MemoryReadSessionState | None) -> bool:
        """Return True iff the session read state is strictly within consecutive and total caps."""
        if state is None:
            return True
        return (
            state.consecutive_reads < self.max_consecutive_reads
            and state.total_reads < self.max_total_reads
        )

    def should_trigger_read(
        self,
        hidden: torch.Tensor,
        *,
        state: MemoryReadSessionState | None = None,
        token_id: int | None = None,
        force_read: bool = False,
    ) -> tuple[torch.Tensor, torch.Tensor]:
        """Evaluate whether to trigger a memory read for ``hidden``.

        Returns ``(should_read_bool, gate_scores)``. Enforces consecutive & total read caps
        unconditionally when ``state`` is supplied.
        """
        scores = self.gate_score(hidden)
        if not self.can_read(state):
            return torch.zeros_like(scores, dtype=torch.bool), scores
        if force_read or self.fixed_read_warmup:
            return torch.ones_like(scores, dtype=torch.bool), scores
        if (
            self.memory_trigger_token_id is not None
            and token_id is not None
            and int(token_id) == self.memory_trigger_token_id
        ):
            return torch.ones_like(scores, dtype=torch.bool), scores
        return scores > self.tau, scores

    def emit_memory_token(
        self,
        hidden: torch.Tensor,
        lookup_fn: Callable,
        *,
        embedding_weight: torch.Tensor | None = None,
        target_rms: float | torch.Tensor | None = None,
    ) -> tuple[torch.Tensor, torch.Tensor]:
        """Unconditionally query the sparse KB from ``hidden`` and emit an RMS-matched memory token.

        Returns ``(memory_token, hit_mask)`` where ``memory_token`` has shape matching ``hidden``.
        """
        q = self.encode_query(hidden)
        retrieved, hit_mask = self._call_lookup(lookup_fn, q, hidden)
        mem_token = self.project_memory_token(
            retrieved,
            embedding_weight=embedding_weight,
            target_rms=target_rms,
        ).to(hidden.dtype)
        return mem_token, hit_mask

    def forward(
        self,
        hidden: torch.Tensor,
        lookup_fn: Callable,
        *,
        state: MemoryReadSessionState | None = None,
        token_id: int | None = None,
        embedding_weight: torch.Tensor | None = None,
        target_rms: float | torch.Tensor | None = None,
        force_read: bool = False,
    ) -> dict[str, torch.Tensor]:
        """Evaluate uncertainty gate + caps and emit RMS-matched continuous memory tokens where triggered."""
        triggered, scores = self.should_trigger_read(
            hidden,
            state=state,
            token_id=token_id,
            force_read=force_read,
        )
        if not bool(triggered.any().item()):
            zeros = torch.zeros_like(hidden)
            return {
                "triggered": triggered,
                "gate_score": scores,
                "hit_mask": torch.zeros_like(triggered, dtype=torch.bool),
                "memory_token": zeros,
            }

        mem_token, hit_mask = self.emit_memory_token(
            hidden,
            lookup_fn,
            embedding_weight=embedding_weight,
            target_rms=target_rms,
        )
        masked_token = torch.where(triggered.unsqueeze(-1), mem_token, torch.zeros_like(mem_token))
        eff_hit = triggered & hit_mask
        if state is not None and bool(eff_hit.any().item()):
            state.record_read(masked_token.detach())
        return {
            "triggered": triggered,
            "gate_score": scores,
            "hit_mask": eff_hit,
            "memory_token": masked_token,
        }

    def run_memory_read_burst(
        self,
        h_init: torch.Tensor,
        step_fn: Callable[[torch.Tensor, torch.Tensor, int], torch.Tensor],
        lookup_fn: Callable,
        *,
        state: MemoryReadSessionState | None = None,
        max_reads: int | None = None,
        force_reads: int | None = None,
        embedding_weight: torch.Tensor | None = None,
        target_rms: float | torch.Tensor | None = None,
        truncate_bptt_1step: bool = True,
    ) -> dict[str, Any]:
        """Run consecutive mid-generation memory-token reads with 1-step truncated BPTT.

        At read step ``r >= 1``, when ``truncate_bptt_1step=True`` (default), the hidden state
        entering step ``r`` is detached from step ``r - 1`` so gradients never compound across
        multi-read bursts while every read step retains clean 1-step gradients into the memory
        reader and backbone transition.

        ``step_fn(h_in, memory_token, read_step_idx) -> h_next`` advances the backbone by one
        continuous memory-token input embedding.
        """
        session = state if state is not None else MemoryReadSessionState()
        burst_limit = (
            min(int(max_reads), self.max_consecutive_reads)
            if max_reads is not None
            else self.max_consecutive_reads
        )
        h_curr = h_init
        memory_tokens: list[torch.Tensor] = []
        hidden_states: list[torch.Tensor] = []
        gate_scores: list[torch.Tensor] = []
        hit_masks: list[torch.Tensor] = []

        for step_idx in range(burst_limit):
            if not self.can_read(session):
                break
            # 1-step truncated BPTT across consecutive memory reads: detach recurrence edge at r >= 1.
            h_in = h_curr.detach() if (truncate_bptt_1step and step_idx > 0) else h_curr
            force_this = force_reads is not None and step_idx < int(force_reads)
            triggered, score = self.should_trigger_read(
                h_in,
                state=session,
                force_read=force_this,
            )
            gate_scores.append(score)
            if not bool(triggered.any().item()):
                break
            mem_tok, hit_mask = self.emit_memory_token(
                h_in,
                lookup_fn,
                embedding_weight=embedding_weight,
                target_rms=target_rms,
            )
            if not bool(hit_mask.any().item()):
                break
            h_curr = step_fn(h_in, mem_tok, step_idx)
            session.record_read(mem_tok.detach())
            memory_tokens.append(mem_tok)
            hidden_states.append(h_curr)
            hit_masks.append(hit_mask)

        return {
            "h_final": h_curr,
            "reads_performed": len(memory_tokens),
            "memory_tokens": memory_tokens,
            "hidden_states": hidden_states,
            "gate_scores": gate_scores,
            "hit_masks": hit_masks,
            "state": session,
        }

    def gate_supervision_loss(
        self,
        hidden: torch.Tensor,
        loss_no_read: torch.Tensor,
        losses_by_r: Mapping[int, torch.Tensor] | Sequence[tuple[int, torch.Tensor]],
        *,
        read_cost_nats: float = 0.05,
        mask: torch.Tensor | None = None,
        pos_weight: float | None = None,
    ) -> tuple[torch.Tensor, torch.Tensor]:
        """Compute ``(bce_loss, target_labels)`` for the linear uncertainty gate from lookahead losses."""
        scores = self.gate_score(hidden)
        labels, bce = compute_lookahead_gate_labels(
            loss_no_read,
            losses_by_r,
            read_cost_nats=read_cost_nats,
            gate_scores=scores,
            mask=mask,
            pos_weight=pos_weight,
        )
        return bce, labels


MEMORY_TOKEN_READER_FILENAME = "memory-token-reader.pt"


def save_memory_token_reader(
    reader: UncertaintyGatedMemoryTokenReader,
    path_or_dir: str | Path,
) -> Path:
    """Atomically save an ``UncertaintyGatedMemoryTokenReader`` checkpoint."""
    p = Path(path_or_dir)
    out_path = (p / MEMORY_TOKEN_READER_FILENAME) if p.is_dir() or not p.suffix else p
    out_path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "schema": "fwem_memory_token_reader_v1",
        "config": reader.config_dict(),
        "state_dict": {k: v.detach().cpu() for k, v in reader.state_dict().items()},
    }
    tmp = out_path.with_suffix(out_path.suffix + ".tmp")
    torch.save(payload, tmp)
    tmp.replace(out_path)
    return out_path


def load_memory_token_reader(
    payload_or_path: Mapping[str, Any] | str | Path,
    *,
    device: str | torch.device | None = None,
) -> UncertaintyGatedMemoryTokenReader:
    """Load an ``UncertaintyGatedMemoryTokenReader`` from a saved dict or ``.pt`` file."""
    if isinstance(payload_or_path, (str, Path)):
        p = Path(payload_or_path)
        if p.is_dir():
            p = p / MEMORY_TOKEN_READER_FILENAME
        saved = torch.load(p, map_location="cpu", weights_only=True)
    else:
        saved = payload_or_path
    if not isinstance(saved, Mapping) or "config" not in saved or "state_dict" not in saved:
        raise ValueError("Invalid memory_token_reader payload: expected {'config', 'state_dict'}")
    reader = UncertaintyGatedMemoryTokenReader.from_config_dict(saved["config"])
    reader.load_state_dict(saved["state_dict"], strict=True)
    if device is not None:
        reader = reader.to(torch.device(device))
    return reader
