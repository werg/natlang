#!/usr/bin/env python3
"""Train and export the FWEM `UncertaintyGatedMemoryTokenReader` sidecar (`memory-token-reader.pt`).

Closes the training-to-serving loop for live mid-generation sparse KB memory-token reads on top of
a completed `train_lattice_position_memory.py` export directory (`position-memory.pt` + `lattice_kb.pt`,
or a legacy `SQLiteKB` directory auto-compiled via `PositionMemoryRuntime.from_dir`):

  1. Loads the frozen native LFM3 checkpoint and the existing `posmem` KB + calibrated threshold.
  2. Warm-starts `UncertaintyGatedMemoryTokenReader.query_proj` from the trained `PositionReader.address`
     projection (exact key-space alignment on step 0) and binds `target_embed_rms` to the backbone's
     input embedding table RMS norm.
  3. Runs `FixedReadWarmupSchedule` (`--warmup-fixed-reads`, default 16) with the linear uncertainty
     gate frozen while training `query_proj`, `value_in`, `mem_mlp_in`, and `mem_mlp_out` on next-token
     cross-entropy via 1-step truncated BPTT continuous memory-token injection.
  4. Unlocks `uncertainty_gate` and jointly trains memory-token projection + lookahead BCE gate
     supervision (`gate_supervision_loss`, firing only when reading reduces NLL by `>= --read-cost-nats`)
     with `AdaptiveGradNormClipper` and frozen backbone MLPs.
  5. Atomically writes `<posmem_dir>/memory-token-reader.pt` via `save_memory_token_reader`, verifies
     round-trip reload, and records held-out diagnostics in `<posmem_dir>/memory_token_reader_eval.json`.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
from pathlib import Path
from typing import Any, Callable, Mapping, Sequence

import torch
import torch.nn.functional as F

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (
    str(REPO_ROOT / "training" / "neuralese"),
    str(REPO_ROOT / "scripts" / "neuralese_data"),
    str(REPO_ROOT / "scripts"),
    str(REPO_ROOT),
):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from natlang_neuralese.serve.fwem_memory import (  # noqa: E402
    MEMORY_TOKEN_READER_FILENAME,
    AdaptiveGradientClipper,
    FixedReadWarmupSchedule,
    UncertaintyGatedMemoryTokenReader,
    compute_embedding_rms_norm,
    filter_counterfactual_memory_pairs,
    fwem_dual_prior_anchor_loss,
    load_memory_token_reader,
    save_memory_token_reader,
)


def compute_hidden_rms_norm(
    batches: Sequence[Mapping[str, torch.Tensor]],
    *,
    default_rms: float = 1.0,
    min_rms: float = 0.25,
    max_rms: float = 4.0,
    eps: float = 1e-8,
) -> float:
    """Compute mean per-token RMS norm of post-``final_norm`` ``h_final`` hidden states (~1.0).

    Used to scale continuous memory tokens added directly to ``h_final`` before ``lm_head``
    (matching the post-``final_norm`` residual scale across all 4 engines rather than the much
    smaller layer-0 input embedding table RMS ~0.03).
    """
    vals: list[float] = []
    for b in batches:
        h = b.get("hidden")
        if isinstance(h, torch.Tensor) and h.numel() > 0:
            rms = float(h.detach().float().pow(2).mean(dim=-1).add(float(eps)).sqrt().mean().item())
            if math.isfinite(rms) and rms > 0.0:
                vals.append(rms)
    if not vals:
        return float(default_rms)
    mean_rms = sum(vals) / len(vals)
    return float(max(min_rms, min(max_rms, mean_rms)))


def render_messages_with_chat_template(
    tokenizer: Any,
    messages: Sequence[Mapping[str, Any]],
    *,
    max_tokens: int = 1024,
) -> list[int]:
    """Tokenize conversation messages with LFM3's real chat template (with ``<|im_start|>`` fallback)."""
    clean_msgs = [
        {"role": str(m.get("role") or "user"), "content": str(m.get("content") or "")}
        for m in messages
        if isinstance(m, Mapping) and str(m.get("content") or "").strip()
    ]
    if not clean_msgs:
        return []
    apply_fn = getattr(tokenizer, "apply_chat_template", None)
    if callable(apply_fn):
        try:
            rendered = apply_fn(
                clean_msgs,
                tokenize=True,
                add_generation_prompt=False,
            )
            if isinstance(rendered, Mapping) and "input_ids" in rendered:
                rendered = rendered["input_ids"]
            if hasattr(rendered, "tolist"):
                rendered = rendered.tolist()
            if isinstance(rendered, list) and rendered and isinstance(rendered[0], list):
                rendered = rendered[0]
            if isinstance(rendered, list) and rendered and all(isinstance(x, int) for x in rendered):
                return [int(x) for x in rendered[: int(max_tokens)]]
        except Exception:
            pass
    # LFM3 / ChatML canonical fallback when a minimal tokenizer lacks chat_template metadata.
    chatml = "".join(
        f"<|im_start|>{m['role']}\n{m['content']}<|im_end|>\n"
        for m in clean_msgs
    )
    ids = tokenizer.encode(chatml, add_special_tokens=True)
    return [int(x) for x in ids[: int(max_tokens)]]


DEFAULT_INIT_RESIDUAL_SCALE = 0.15
DEFAULT_MAX_RESIDUAL_SCALE = 0.50
DEFAULT_QUERY_LR = 5e-4
DEFAULT_QUERY_ALIGN_WEIGHT = 0.5


def select_counterfactual_positions(
    loss_base: torch.Tensor,
    *,
    nll_gap: torch.Tensor | None = None,
    hit_mask: torch.Tensor | None = None,
    positions_per_seq: int = 32,
    min_gap_nats: float = 0.05,
    start_offset: int | None = None,
) -> tuple[torch.Tensor, dict[str, Any]]:
    """Select memory-dependent token positions prioritizing positive counterfactual NLL gaps & real KB hits.

    Priority tiers (up to ``positions_per_seq`` unique sorted indices):
      1. Positions with real KB hit (when ``hit_mask`` supplied) and ``nll_gap >= min_gap_nats``,
         ranked by descending ``nll_gap``.
      2. Remaining positions with real KB hit (or positive ``nll_gap``), ranked by descending ``loss_base``.
      3. Remaining high-uncertainty / entity-token positions in ``[start_offset, seq_len)``, ranked by
         descending ``loss_base``.
    """
    seq_len = int(loss_base.shape[0])
    device = loss_base.device
    k = min(seq_len, max(1, int(positions_per_seq)))
    start = (seq_len // 4) if start_offset is None else max(0, min(seq_len - 1, int(start_offset)))

    lb = loss_base.detach().float()
    gap = nll_gap.detach().float() if isinstance(nll_gap, torch.Tensor) else None
    hm = hit_mask.detach().bool() if isinstance(hit_mask, torch.Tensor) else None

    picked: list[int] = []
    seen: set[int] = set()

    def _add_ranked(mask: torch.Tensor, score: torch.Tensor) -> int:
        added = 0
        cand_idx = torch.nonzero(mask, as_tuple=False).reshape(-1)
        if cand_idx.numel() == 0:
            return 0
        order = torch.argsort(score.index_select(0, cand_idx), descending=True)
        for idx_t in cand_idx.index_select(0, order).tolist():
            ii = int(idx_t)
            if ii in seen:
                continue
            seen.add(ii)
            picked.append(ii)
            added += 1
            if len(picked) >= k:
                break
        return added

    cf_hit_count = 0
    kb_hit_count = 0
    if gap is not None:
        t1_mask = (gap >= float(min_gap_nats)) & (hm if hm is not None else torch.ones_like(gap, dtype=torch.bool))
        cf_hit_count = _add_ranked(t1_mask, gap)
    if len(picked) < k and hm is not None:
        kb_hit_count = _add_ranked(hm, lb)
    if len(picked) < k and gap is not None:
        _add_ranked(gap > 0.0, gap)
    if len(picked) < k:
        tail_mask = torch.zeros(seq_len, dtype=torch.bool, device=device)
        tail_mask[start:] = True
        _add_ranked(tail_mask, lb)
    if len(picked) < k:
        _add_ranked(torch.ones(seq_len, dtype=torch.bool, device=device), lb)

    sel = torch.tensor(sorted(picked), dtype=torch.long, device=device)
    mean_gap = float(gap.index_select(0, sel).mean().item()) if (gap is not None and sel.numel() > 0) else 0.0
    hit_frac = float(hm.index_select(0, sel).float().mean().item()) if (hm is not None and sel.numel() > 0) else 0.0
    return sel, {
        "selected": int(sel.numel()),
        "cf_positive_positions": cf_hit_count,
        "kb_hit_positions": int(hm.index_select(0, sel).sum().item()) if (hm is not None and sel.numel() > 0) else 0,
        "kb_hit_rate": round(hit_frac, 4),
        "mean_nll_gap": round(mean_gap, 5),
        "mean_base_loss": round(float(lb.index_select(0, sel).mean().item()), 4) if sel.numel() > 0 else 0.0,
    }


def filter_counterfactual_consumer_records(
    records: Sequence[Mapping[str, Any]],
    *,
    min_gap_nats: float = 0.05,
    score_fn: Callable[[Mapping[str, Any], bool], dict[str, Any] | float | bool] | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Filter consumer rows with ``filter_counterfactual_memory_pairs`` when counterfactual signals exist.

    Rows carrying explicit counterfactual measurements (``pass_with_doc``, ``fail_without_doc``,
    ``pass_without_doc``, ``nll_with_doc``, ``nll_without_doc``) or scored via ``score_fn`` are
    strictly filtered so memory-token training concentrates on memory-critical examples.
    """
    raw_list = [dict(r) for r in records if isinstance(r, Mapping)]
    if not raw_list:
        return [], {"total": 0, "kept": 0, "applied": False}
    has_cf_fields = score_fn is not None or any(
        any(
            k in r
            for k in (
                "pass_with_doc",
                "fail_without_doc",
                "pass_without_doc",
                "nll_with_doc",
                "nll_without_doc",
            )
        )
        for r in raw_list
    )
    if not has_cf_fields:
        return raw_list, {"total": len(raw_list), "kept": len(raw_list), "applied": False}
    kept, stats = filter_counterfactual_memory_pairs(
        raw_list,
        min_gap_nats=min_gap_nats,
        score_fn=score_fn,
        return_stats=True,
    )
    return kept, {
        "applied": True,
        "total": stats.total,
        "kept": stats.kept,
        "dropped_failed_with_doc": stats.dropped_failed_with_doc,
        "dropped_passed_without_doc": stats.dropped_passed_without_doc,
        "dropped_insufficient_gap": stats.dropped_insufficient_gap,
        "mean_nll_gap": stats.mean_nll_gap,
    }


def warmstart_reader_from_position_memory(
    reader: UncertaintyGatedMemoryTokenReader,
    posmem_ckpt_path: Path,
) -> bool:
    """Copy `PositionReader.address` weights into `reader.query_proj` when dimensions match."""
    if not posmem_ckpt_path.is_file():
        return False
    saved = torch.load(posmem_ckpt_path, map_location="cpu", weights_only=True)
    if not isinstance(saved, Mapping):
        return False
    reader_sd = saved.get("reader")
    if not isinstance(reader_sd, Mapping):
        return False
    addr_w = reader_sd.get("address.weight")
    if not isinstance(addr_w, torch.Tensor) or tuple(addr_w.shape) != tuple(reader.query_proj.weight.shape):
        return False
    with torch.no_grad():
        reader.query_proj.weight.copy_(addr_w.to(device=reader.query_proj.weight.device, dtype=reader.query_proj.weight.dtype))
        addr_b = reader_sd.get("address.bias")
        if isinstance(addr_b, torch.Tensor) and tuple(addr_b.shape) == tuple(reader.query_proj.bias.shape):
            reader.query_proj.bias.copy_(addr_b.to(device=reader.query_proj.bias.device, dtype=reader.query_proj.bias.dtype))
    return True


def train_memory_token_reader_loop(
    *,
    reader: UncertaintyGatedMemoryTokenReader,
    batches: Sequence[Mapping[str, torch.Tensor]],
    lookup_fn: Callable,
    predict_logits_from_hidden: Callable[[torch.Tensor], torch.Tensor],
    advance_with_memory_token: Callable[[torch.Tensor, torch.Tensor], torch.Tensor],
    steps: int = 64,
    warmup_fixed_reads: int = 16,
    lr: float = 2e-4,
    query_lr: float | None = None,
    query_align_weight: float = DEFAULT_QUERY_ALIGN_WEIGHT,
    gate_loss_weight: float = 0.5,
    read_cost_nats: float = 0.05,
    dual_prior_weight: float = 0.25,
    lambda_empty: float = 0.5,
    lambda_wrong: float = 0.5,
    embedding_weight: torch.Tensor | None = None,
    target_rms: float | None = None,
    base_hidden_rms: float | None = None,
    learnable_residual_scale: bool = True,
    init_residual_scale: float = DEFAULT_INIT_RESIDUAL_SCALE,
    max_residual_scale: float = DEFAULT_MAX_RESIDUAL_SCALE,
) -> dict[str, Any]:
    """Train ``UncertaintyGatedMemoryTokenReader`` with fixed-read warmup + lookahead gate supervision
    + ``fwem_dual_prior_anchor_loss`` + layer-11->layer-24 query alignment + bounded learnable residual scale.

    Each item in ``batches`` provides:
      - ``hidden``: ``[N, D]`` pre-read post-``final_norm`` hidden states
      - ``target_ids``: ``[N]`` next-token targets
      - optional ``target_queries``: ``[N, K]`` detached ``PositionReader.query(h_layer11)`` targets
      - optional ``oracle_logits``: ``[N, V]`` teacher oracle-in-context logits
    """
    if not batches:
        raise ValueError("train_memory_token_reader_loop requires at least one training batch")
    if steps < 1:
        raise ValueError("steps must be >= 1")

    use_learnable_scale = (
        bool(learnable_residual_scale)
        and embedding_weight is None
        and (base_hidden_rms is not None or target_rms is None)
    )
    eff_base_rms: float | None = None
    residual_scale_param: torch.nn.Parameter | None = None
    eff_target_rms = target_rms

    if use_learnable_scale:
        eff_base_rms = float(base_hidden_rms) if base_hidden_rms is not None else compute_hidden_rms_norm(batches)
        init_sc = max(0.01, min(float(max_residual_scale), float(init_residual_scale)))
        first_dev = batches[0]["hidden"].device
        residual_scale_param = torch.nn.Parameter(
            torch.tensor(init_sc, device=first_dev, dtype=torch.float32)
        )
        reader.set_target_embed_rms(target_rms=init_sc * eff_base_rms)
    else:
        if eff_target_rms is None and embedding_weight is None:
            saved_rms = float(reader.target_embed_rms.item())
            eff_target_rms = saved_rms if saved_rms >= 0.0 else (
                float(init_residual_scale) * compute_hidden_rms_norm(batches)
            )
        if embedding_weight is not None:
            reader.set_target_embed_rms(embedding_weight=embedding_weight)
        elif eff_target_rms is not None:
            reader.set_target_embed_rms(target_rms=eff_target_rms)

    # Never pass post-final_norm layer-24 h_final into a layer-11 MatchVerifier.
    def _clean_lookup(q: torch.Tensor, *, hidden: torch.Tensor | None = None):
        try:
            return lookup_fn(q, hidden=None)
        except TypeError:
            return lookup_fn(q)

    schedule = FixedReadWarmupSchedule(warmup_steps=max(0, int(warmup_fixed_reads)))
    clipper = AdaptiveGradientClipper()

    eff_query_lr = float(query_lr) if query_lr is not None else max(float(lr), DEFAULT_QUERY_LR)
    query_param_ids = {id(p) for p in reader.query_proj.parameters()}
    query_params = [p for p in reader.parameters() if id(p) in query_param_ids]
    other_params = [p for p in reader.parameters() if id(p) not in query_param_ids]
    if residual_scale_param is not None:
        other_params.append(residual_scale_param)
    param_groups = [
        {"params": query_params, "lr": eff_query_lr, "weight_decay": 0.01},
        {"params": other_params, "lr": float(lr), "weight_decay": 0.01},
    ]
    optimizer = torch.optim.AdamW(param_groups)
    all_opt_params = query_params + other_params

    metrics_history: list[dict[str, float]] = []
    total_steps = int(steps)
    n_batches = len(batches)

    reader.train()
    for step in range(total_steps):
        in_warmup = schedule.configure_reader(reader, step=step)
        batch = batches[step % n_batches]
        hidden = batch["hidden"].detach()
        target_ids = batch["target_ids"].detach().long()
        oracle_logits = batch.get("oracle_logits")
        target_queries = batch.get("target_queries")

        if residual_scale_param is not None and eff_base_rms is not None:
            cur_scale = residual_scale_param.clamp(0.01, float(max_residual_scale))
            step_target_rms: float | torch.Tensor | None = cur_scale * eff_base_rms
        else:
            step_target_rms = eff_target_rms

        with torch.no_grad():
            base_logits = predict_logits_from_hidden(hidden)
            loss_no_read = F.cross_entropy(base_logits.float(), target_ids, reduction="none")

        mem_token, hit_mask = reader.emit_memory_token(
            hidden,
            _clean_lookup,
            embedding_weight=embedding_weight,
            target_rms=step_target_rms,
        )
        h_after = advance_with_memory_token(hidden, mem_token)
        read_logits = predict_logits_from_hidden(h_after)
        loss_with_read = F.cross_entropy(read_logits.float(), target_ids, reduction="none")

        # Train reader projections on positions where the sparse KB returned a real hit.
        hit_f = hit_mask.float()
        if float(hit_f.sum().item()) > 0.0:
            lm_loss = (loss_with_read * hit_f).sum() / hit_f.sum().clamp_min(1.0)
        else:
            lm_loss = loss_with_read.mean()

        # Layer-11 -> Layer-24 query alignment toward PositionReader.query(h_layer11).detach().
        query_align_loss = torch.zeros((), device=hidden.device, dtype=torch.float32)
        if float(query_align_weight) > 0.0 and isinstance(target_queries, torch.Tensor) and target_queries.numel() > 0:
            q_mtr = reader.encode_query(hidden)
            q_tgt = F.normalize(
                target_queries.detach().to(device=hidden.device, dtype=torch.float32),
                dim=-1,
                eps=1e-6,
            )
            if q_mtr.shape == q_tgt.shape:
                query_align_loss = (1.0 - (q_mtr * q_tgt).sum(dim=-1)).mean()

        # FWEM dual prior-anchor regularizer (empty-KB + wrong/mismatched-KB anchored to frozen base p_0).
        dual_prior_loss = torch.zeros((), device=hidden.device, dtype=torch.float32)
        kl_oracle_val = 0.0
        kl_empty_val = 0.0
        kl_wrong_val = 0.0
        if float(dual_prior_weight) > 0.0 and (float(lambda_empty) > 0.0 or float(lambda_wrong) > 0.0):
            # Exact zero memory-token vector matching inference empty-KB miss abstention (0 -> 0).
            mem_empty = torch.zeros_like(hidden)
            empty_kb_logits = predict_logits_from_hidden(advance_with_memory_token(hidden, mem_empty))
            # Wrong-KB counterfactual: shift memory tokens across positions (irrelevant KB payload)
            # weighted by gate probability on non-beneficial positions so wrong reads stay anchored to p_0.
            if mem_token.shape[0] >= 2:
                wrong_mem = torch.roll(mem_token, shifts=1, dims=0)
            else:
                wrong_mem = -mem_token
            gate_prob = torch.sigmoid(reader.gate_score(hidden)).unsqueeze(-1).to(hidden.dtype)
            wrong_kb_logits = predict_logits_from_hidden(
                advance_with_memory_token(hidden, gate_prob * wrong_mem)
            )
            oracle_hidden = batch.get("oracle_hidden")
            if isinstance(oracle_logits, torch.Tensor):
                ref_oracle = oracle_logits.detach().to(device=hidden.device)
            elif isinstance(oracle_hidden, torch.Tensor):
                with torch.no_grad():
                    ref_oracle = predict_logits_from_hidden(oracle_hidden.detach().to(device=hidden.device, dtype=hidden.dtype))
            else:
                ref_oracle = read_logits.detach()
            dual_prior_loss, dual_comps = fwem_dual_prior_anchor_loss(
                ref_oracle,
                read_logits,
                prior_logits=base_logits.detach(),
                empty_kb_logits=empty_kb_logits,
                wrong_kb_logits=wrong_kb_logits,
                lambda_empty=float(lambda_empty),
                lambda_wrong=float(lambda_wrong),
                return_components=True,
            )
            kl_oracle_val = float(dual_comps["kl_oracle"].detach().item())
            kl_empty_val = float(dual_comps["kl_empty"].detach().item())
            kl_wrong_val = float(dual_comps["kl_wrong"].detach().item())

        gate_bce = torch.zeros((), device=hidden.device, dtype=torch.float32)
        pos_rate = 0.0
        if not in_warmup:
            bce, labels = reader.gate_supervision_loss(
                hidden,
                loss_no_read.detach(),
                {1: loss_with_read.detach()},
                read_cost_nats=float(read_cost_nats),
                mask=hit_mask,
            )
            gate_bce = bce
            pos_rate = float(labels.float().mean().item()) if labels.numel() else 0.0
            total_loss = (
                lm_loss
                + float(gate_loss_weight) * gate_bce
                + float(dual_prior_weight) * dual_prior_loss
                + float(query_align_weight) * query_align_loss
            )
        else:
            total_loss = (
                lm_loss
                + float(dual_prior_weight) * dual_prior_loss
                + float(query_align_weight) * query_align_loss
            )

        optimizer.zero_grad(set_to_none=True)
        total_loss.backward()
        clip_decision = clipper.clip_parameters(all_opt_params)
        if not clip_decision.skipped:
            optimizer.step()
            if residual_scale_param is not None:
                with torch.no_grad():
                    residual_scale_param.clamp_(0.01, float(max_residual_scale))

        gain = float((loss_no_read.mean() - loss_with_read.mean()).item())
        cur_scale_f = (
            float(residual_scale_param.detach().clamp(0.01, float(max_residual_scale)).item())
            if residual_scale_param is not None
            else 1.0
        )
        metrics_history.append({
            "step": float(step),
            "in_warmup": 1.0 if in_warmup else 0.0,
            "loss_no_read": float(loss_no_read.mean().item()),
            "loss_with_read": float(loss_with_read.mean().item()),
            "empty_minus_read_nats": gain,
            "gate_bce": float(gate_bce.item()),
            "dual_prior_loss": float(dual_prior_loss.item()),
            "kl_oracle": kl_oracle_val,
            "kl_empty": kl_empty_val,
            "kl_wrong": kl_wrong_val,
            "query_align_loss": float(query_align_loss.item()),
            "residual_scale": cur_scale_f,
            "hit_rate": float(hit_f.mean().item()),
            "gate_pos_label_rate": pos_rate,
        })

    # Fold learned residual_scale directly into exported target_embed_rms so all 4 engines match identically.
    final_residual_scale = 1.0
    if residual_scale_param is not None and eff_base_rms is not None:
        final_residual_scale = float(
            residual_scale_param.detach().clamp(0.01, float(max_residual_scale)).item()
        )
        reader.set_target_embed_rms(target_rms=final_residual_scale * eff_base_rms)

    # Ensure inference mode leaves warmup off and gate active.
    reader.fixed_read_warmup = False
    reader.eval()
    last = metrics_history[-1]
    oracle_teacher_batches = sum(
        1
        for b in batches
        if isinstance(b.get("oracle_logits"), torch.Tensor) or isinstance(b.get("oracle_hidden"), torch.Tensor)
    )
    return {
        "steps": total_steps,
        "warmup_fixed_reads": int(warmup_fixed_reads),
        "target_rms": float(reader.target_embed_rms.item()),
        "query_lr": eff_query_lr,
        "initial_residual_scale": float(init_residual_scale) if use_learnable_scale else 1.0,
        "final_residual_scale": final_residual_scale,
        "oracle_teacher_batches": oracle_teacher_batches,
        "final_loss_no_read": last["loss_no_read"],
        "final_loss_with_read": last["loss_with_read"],
        "final_empty_minus_read_nats": last["empty_minus_read_nats"],
        "final_gate_bce": last["gate_bce"],
        "final_dual_prior_loss": last["dual_prior_loss"],
        "final_kl_oracle": last["kl_oracle"],
        "final_kl_empty": last["kl_empty"],
        "final_kl_wrong": last["kl_wrong"],
        "final_query_align_loss": last["query_align_loss"],
        "final_hit_rate": last["hit_rate"],
        "history_tail": metrics_history[-5:],
    }


@torch.no_grad()
def evaluate_memory_token_reader(
    *,
    reader: UncertaintyGatedMemoryTokenReader,
    batches: Sequence[Mapping[str, torch.Tensor]],
    lookup_fn: Callable,
    predict_logits_from_hidden: Callable[[torch.Tensor], torch.Tensor],
    advance_with_memory_token: Callable[[torch.Tensor, torch.Tensor], torch.Tensor],
    embedding_weight: torch.Tensor | None = None,
    target_rms: float | None = None,
) -> dict[str, Any]:
    """Evaluate a trained ``UncertaintyGatedMemoryTokenReader`` on held-out batches."""
    if not batches:
        return {"evaluated": False, "batches": 0, "tokens": 0}

    def _clean_lookup(q: torch.Tensor, *, hidden: torch.Tensor | None = None):
        try:
            return lookup_fn(q, hidden=None)
        except TypeError:
            return lookup_fn(q)

    prev_mode = reader.training
    prev_warmup = reader.fixed_read_warmup
    reader.eval()
    reader.fixed_read_warmup = False
    try:
        total_tokens = 0
        sum_loss_no_read = 0.0
        sum_loss_always = 0.0
        sum_loss_gated = 0.0
        sum_loss_empty = 0.0
        sum_loss_wrong = 0.0
        sum_hits = 0.0
        sum_triggers = 0.0
        sum_eff_reads = 0.0
        for batch in batches:
            hidden = batch["hidden"].detach()
            target_ids = batch["target_ids"].detach().long()
            n_tok = int(target_ids.numel())
            if n_tok == 0:
                continue
            base_logits = predict_logits_from_hidden(hidden)
            loss_no_read = F.cross_entropy(base_logits.float(), target_ids, reduction="sum")

            mem_always, hit_mask = reader.emit_memory_token(
                hidden,
                _clean_lookup,
                embedding_weight=embedding_weight,
                target_rms=target_rms,
            )
            always_logits = predict_logits_from_hidden(advance_with_memory_token(hidden, mem_always))
            loss_always = F.cross_entropy(always_logits.float(), target_ids, reduction="sum")

            gated_out = reader(
                hidden,
                _clean_lookup,
                embedding_weight=embedding_weight,
                target_rms=target_rms,
                force_read=False,
            )
            gated_logits = predict_logits_from_hidden(advance_with_memory_token(hidden, gated_out["memory_token"]))
            loss_gated = F.cross_entropy(gated_logits.float(), target_ids, reduction="sum")

            empty_logits = predict_logits_from_hidden(advance_with_memory_token(hidden, torch.zeros_like(hidden)))
            loss_empty = F.cross_entropy(empty_logits.float(), target_ids, reduction="sum")

            wrong_mem = torch.roll(mem_always, shifts=1, dims=0) if mem_always.shape[0] >= 2 else -mem_always
            wrong_logits = predict_logits_from_hidden(advance_with_memory_token(hidden, wrong_mem))
            loss_wrong = F.cross_entropy(wrong_logits.float(), target_ids, reduction="sum")

            total_tokens += n_tok
            sum_loss_no_read += float(loss_no_read.item())
            sum_loss_always += float(loss_always.item())
            sum_loss_gated += float(loss_gated.item())
            sum_loss_empty += float(loss_empty.item())
            sum_loss_wrong += float(loss_wrong.item())
            sum_hits += float(hit_mask.float().sum().item())
            sum_triggers += float(gated_out["triggered"].float().sum().item())
            sum_eff_reads += float(gated_out["hit_mask"].float().sum().item())

        if total_tokens == 0:
            return {"evaluated": False, "batches": len(batches), "tokens": 0}
        mean_no_read = sum_loss_no_read / total_tokens
        mean_always = sum_loss_always / total_tokens
        mean_gated = sum_loss_gated / total_tokens
        mean_empty = sum_loss_empty / total_tokens
        mean_wrong = sum_loss_wrong / total_tokens
        return {
            "evaluated": True,
            "batches": len(batches),
            "tokens": total_tokens,
            "mean_loss_no_read": round(mean_no_read, 6),
            "mean_loss_always_read": round(mean_always, 6),
            "mean_loss_gated_read": round(mean_gated, 6),
            "mean_loss_empty_kb": round(mean_empty, 6),
            "mean_loss_wrong_kb": round(mean_wrong, 6),
            "always_read_gain_nats": round(mean_no_read - mean_always, 6),
            "gated_read_gain_nats": round(mean_no_read - mean_gated, 6),
            "empty_kb_drift_nats": round(abs(mean_empty - mean_no_read), 6),
            "kb_hit_rate": round(sum_hits / total_tokens, 4),
            "gate_trigger_rate": round(sum_triggers / total_tokens, 4),
            "effective_read_rate": round(sum_eff_reads / total_tokens, 4),
        }
    finally:
        reader.fixed_read_warmup = prev_warmup
        reader.train(prev_mode)


def _load_jsonl_records(path: Path, *, max_rows: int = 128) -> list[dict[str, Any]]:
    if not path.is_file():
        return []
    out: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8", errors="ignore") as fh:
        for line in fh:
            s = line.strip()
            if not s:
                continue
            try:
                rec = json.loads(s)
            except Exception:
                continue
            if isinstance(rec, dict) and isinstance(rec.get("messages"), list) and rec["messages"]:
                out.append(rec)
                if len(out) >= max_rows:
                    break
    return out


def _load_jsonl_messages(path: Path, *, max_rows: int = 128) -> list[list[dict[str, str]]]:
    return [r["messages"] for r in _load_jsonl_records(path, max_rows=max_rows)]


def _collect_backbone_batches(
    *,
    shared_model,
    tokenizer,
    message_lists: Sequence[list[dict[str, str]]],
    max_tokens: int = 1024,
    positions_per_seq: int = 32,
    device: torch.device,
    pm_runtime: Any = None,
    use_counterfactual_positions: bool = True,
    counterfactual_min_gap_nats: float = 0.05,
    cf_stats_out: dict[str, Any] | None = None,
) -> list[dict[str, torch.Tensor]]:
    """Extract frozen-backbone post-``final_norm`` hidden states, layer-11 target queries, and counterfactual positions."""
    batches: list[dict[str, torch.Tensor]] = []
    port = shared_model.port
    query_layer = int(pm_runtime.query_layer) if pm_runtime is not None else None
    embed_dtype = getattr(getattr(port, "embedding_weight", None), "dtype", None)
    cf_seq_summaries: list[dict[str, Any]] = []

    try:
        from natlang_neuralese.model.shared_state import native_step as _native_step
    except Exception:
        _native_step = None

    for msgs in message_lists:
        ids = render_messages_with_chat_template(tokenizer, msgs, max_tokens=max_tokens)
        if len(ids) < 8:
            continue
        input_ids = torch.tensor([ids[:-1]], dtype=torch.long, device=device)
        targets = torch.tensor(ids[1:], dtype=torch.long, device=device)
        captured_q_layer: list[torch.Tensor] = []
        hook_handle = None
        if (
            query_layer is not None
            and hasattr(port, "layers")
            and 0 <= query_layer < len(port.layers)
        ):
            def _capture_pre_hook(_mod, args):
                if args and isinstance(args[0], torch.Tensor):
                    captured_q_layer.append(args[0].detach())
            hook_handle = port.layers[query_layer].register_forward_pre_hook(_capture_pre_hook)
        try:
            with torch.no_grad():
                if hasattr(port, "forward_embeddings"):
                    embeds = port.embed(input_ids)
                    out = port.forward_embeddings(embeds)
                    hidden = out["hidden"] if isinstance(out, Mapping) else out
                elif _native_step is not None:
                    out = _native_step(shared_model, input_ids, position_memory=None)
                    hidden = out["h_final"]
                elif hasattr(port, "forward_embeds"):
                    embeds = port.embed(input_ids)
                    out = port.forward_embeds(embeds)
                    hidden = out["hidden"] if isinstance(out, Mapping) else out[0]
                else:
                    raise AttributeError(f"{type(port).__name__} provides neither forward_embeddings nor forward_embeds")
                if hidden.ndim == 3:
                    hidden = hidden[0]
                seq_len = int(hidden.shape[0])

                h_q_layer: torch.Tensor | None = None
                target_queries_all: torch.Tensor | None = None
                kb_hit_mask_all: torch.Tensor | None = None
                if captured_q_layer and pm_runtime is not None:
                    hq = captured_q_layer[0]
                    if hq.ndim == 3:
                        hq = hq[0]
                    if int(hq.shape[0]) == seq_len:
                        h_q_layer = hq
                        target_queries_all = pm_runtime.reader.query(hq).detach()
                        _, kb_hit_mask_all = pm_runtime.lookup(target_queries_all, hidden=hq)

                def _head_logits(h_in: torch.Tensor) -> torch.Tensor:
                    h_cast = h_in.to(embed_dtype) if embed_dtype is not None else h_in
                    if hasattr(port, "lm_head"):
                        return port.lm_head(h_cast)
                    return shared_model.logits(h_cast)

                pm_logits_all: torch.Tensor | None = None
                h_pm_all: torch.Tensor | None = None
                if pm_runtime is not None and _native_step is not None and (hasattr(port, "lm_head") or hasattr(shared_model, "logits")):
                    try:
                        pm_out = _native_step(shared_model, input_ids, position_memory=pm_runtime)
                        h_pm = pm_out["h_final"]
                        if h_pm.ndim == 3:
                            h_pm = h_pm[0]
                        if int(h_pm.shape[0]) == seq_len:
                            h_pm_all = h_pm
                            pm_logits_all = _head_logits(h_pm)
                    except Exception:
                        pm_logits_all = None
                        h_pm_all = None

                if use_counterfactual_positions and (hasattr(port, "lm_head") or hasattr(shared_model, "logits")):
                    base_logits = _head_logits(hidden)
                    loss_base = F.cross_entropy(base_logits.float(), targets, reduction="none")
                    nll_gap: torch.Tensor | None = None
                    if pm_logits_all is not None:
                        loss_pm = F.cross_entropy(pm_logits_all.float(), targets, reduction="none")
                        nll_gap = loss_base - loss_pm
                    sel, pos_stats = select_counterfactual_positions(
                        loss_base,
                        nll_gap=nll_gap,
                        hit_mask=kb_hit_mask_all,
                        positions_per_seq=positions_per_seq,
                        min_gap_nats=counterfactual_min_gap_nats,
                    )
                    cf_seq_summaries.append(pos_stats)
                elif seq_len <= positions_per_seq:
                    sel = torch.arange(seq_len, device=device)
                else:
                    start = seq_len // 4
                    sel = torch.linspace(start, seq_len - 1, steps=positions_per_seq, device=device).long().unique()

                item: dict[str, torch.Tensor] = {
                    "hidden": hidden.index_select(0, sel).detach(),
                    "target_ids": targets.index_select(0, sel).detach(),
                }
                if target_queries_all is not None:
                    item["target_queries"] = target_queries_all.index_select(0, sel).detach()
                if h_pm_all is not None:
                    item["oracle_hidden"] = h_pm_all.index_select(0, sel).detach()
                if pm_logits_all is not None:
                    sel_oracle = pm_logits_all.index_select(0, sel).detach()
                    # Keep large-vocab teacher logits compact in CPU half/bf16 to avoid GPU VRAM pressure.
                    if int(sel_oracle.shape[-1]) > 8192:
                        compact_dt = torch.bfloat16 if sel_oracle.dtype == torch.bfloat16 else torch.float16
                        item["oracle_logits"] = sel_oracle.to(device="cpu", dtype=compact_dt)
                    else:
                        item["oracle_logits"] = sel_oracle
                batches.append(item)
        finally:
            if hook_handle is not None:
                hook_handle.remove()

    if cf_stats_out is not None and cf_seq_summaries:
        n_s = len(cf_seq_summaries)
        cf_stats_out.update({
            "position_counterfactual_applied": True,
            "sequences_scored": n_s,
            "total_selected_positions": sum(s["selected"] for s in cf_seq_summaries),
            "total_cf_positive_positions": sum(s["cf_positive_positions"] for s in cf_seq_summaries),
            "total_kb_hit_positions": sum(s["kb_hit_positions"] for s in cf_seq_summaries),
            "mean_selected_kb_hit_rate": round(sum(s["kb_hit_rate"] for s in cf_seq_summaries) / n_s, 4),
            "mean_selected_nll_gap": round(sum(s["mean_nll_gap"] for s in cf_seq_summaries) / n_s, 5),
        })
    return batches


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(
        description="Train and export FWEM UncertaintyGatedMemoryTokenReader sidecar (`memory-token-reader.pt`) into a posmem directory."
    )
    ap.add_argument("--posmem-dir", type=Path, required=True, help="Completed train_lattice_position_memory.py export directory")
    ap.add_argument("--checkpoint", type=Path, required=True, help="Native LFM3 checkpoint.pt")
    ap.add_argument("--base", type=Path, default=None, help="Optional LFM3 HF base snapshot directory")
    ap.add_argument("--consumers", type=Path, required=True, help="Seesaw consumers.jsonl split")
    ap.add_argument("--held", type=Path, default=None, help="Optional Seesaw held.jsonl split for evaluation")
    ap.add_argument("--output", type=Path, default=None, help="Output file path (default: <posmem-dir>/memory-token-reader.pt)")
    ap.add_argument("--scope", default=None, help="Optional KB scope override inside --posmem-dir (None/'*'/'all' loads ALL scopes)")
    ap.add_argument("--steps", type=int, default=64, help="Total training steps (default: 64)")
    ap.add_argument("--warmup-fixed-reads", type=int, default=16, help="Fixed-read warmup steps before unlocking uncertainty gate (default: 16)")
    ap.add_argument("--lr", type=float, default=2e-4, help="AdamW learning rate (default: 2e-4)")
    ap.add_argument("--query-lr", type=float, default=DEFAULT_QUERY_LR, help=f"AdamW learning rate for mtr.query_proj layer-24->layer-11 alignment (default: {DEFAULT_QUERY_LR})")
    ap.add_argument("--query-align-weight", type=float, default=DEFAULT_QUERY_ALIGN_WEIGHT, help=f"Auxiliary cosine alignment weight toward PositionReader.query(h_layer11) (default: {DEFAULT_QUERY_ALIGN_WEIGHT})")
    ap.add_argument("--init-residual-scale", type=float, default=DEFAULT_INIT_RESIDUAL_SCALE, help=f"Initial bounded residual scale multiplier on h_final RMS (default: {DEFAULT_INIT_RESIDUAL_SCALE})")
    ap.add_argument("--max-residual-scale", type=float, default=DEFAULT_MAX_RESIDUAL_SCALE, help=f"Upper clamp on learnable residual scale multiplier (default: {DEFAULT_MAX_RESIDUAL_SCALE})")
    ap.add_argument("--read-cost-nats", type=float, default=0.05, help="Minimum NLL reduction (nats) required for positive gate label (default: 0.05)")
    ap.add_argument("--gate-loss-weight", type=float, default=0.5, help="Weight on lookahead BCE gate supervision loss (default: 0.5)")
    ap.add_argument("--dual-prior-weight", type=float, default=0.25, help="Weight on FWEM dual-prior anchor KL loss (default: 0.25; 0 to disable)")
    ap.add_argument("--counterfactual-min-gap-nats", type=float, default=0.05, help="Minimum NLL gap for counterfactual memory-necessity filter (default: 0.05)")
    ap.add_argument("--no-counterfactual-filter", action="store_true", help="Disable counterfactual memory-necessity filtering on consumer rows")
    ap.add_argument("--max-consecutive-reads", type=int, default=16, help="Consecutive mid-generation read cap (default: 16)")
    ap.add_argument("--max-total-reads", type=int, default=64, help="Total per-session read cap (default: 64)")
    ap.add_argument("--max-seqs", type=int, default=96, help="Maximum consumer sequences sampled per training pass (default: 96)")
    ap.add_argument("--max-tokens", type=int, default=1024, help="Max tokens per sequence during reader training (default: 1024)")
    ap.add_argument("--device", default="auto", help="Device (auto, cuda, cpu)")
    ap.add_argument("--seed", type=int, default=17)
    ap.add_argument("--dry-run", action="store_true", help="Validate inputs and print planned config JSON without training")
    return ap


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    posmem_dir = args.posmem_dir.expanduser().resolve()
    out_path = (
        args.output.expanduser().resolve()
        if args.output is not None
        else (posmem_dir / MEMORY_TOKEN_READER_FILENAME)
    )
    plan = {
        "schema": "natlang.fwem-memory-token-reader-train/1",
        "posmem_dir": str(posmem_dir),
        "checkpoint": str(args.checkpoint.expanduser().resolve()),
        "base": str(args.base.expanduser().resolve()) if args.base is not None else None,
        "consumers": str(args.consumers.expanduser().resolve()),
        "held": str(args.held.expanduser().resolve()) if args.held is not None else None,
        "output": str(out_path),
        "steps": int(args.steps),
        "warmup_fixed_reads": int(args.warmup_fixed_reads),
        "lr": float(args.lr),
        "read_cost_nats": float(args.read_cost_nats),
        "gate_loss_weight": float(args.gate_loss_weight),
        "max_consecutive_reads": int(args.max_consecutive_reads),
        "max_total_reads": int(args.max_total_reads),
        "device": str(args.device),
    }
    if args.dry_run:
        print(json.dumps({"dry_run": True, **plan}, indent=2))
        return 0

    torch.manual_seed(int(args.seed))
    eff_device = (
        torch.device("cuda" if torch.cuda.is_available() else "cpu")
        if str(args.device) == "auto"
        else torch.device(str(args.device))
    )

    from natlang_neuralese.model.native_model import load_native_checkpoint
    from natlang_neuralese.serve.position_memory import PositionMemoryRuntime

    model, tokenizer, _roles, _cfg, _state = load_native_checkpoint(
        str(args.checkpoint.expanduser().resolve()),
        base=str(args.base.expanduser().resolve()) if args.base is not None else None,
        device=str(eff_device),
        allow_weights_only=True,
    )
    model.eval()
    for p in model.parameters():
        p.requires_grad_(False)

    pm_runtime = PositionMemoryRuntime.from_dir(
        posmem_dir,
        model,
        device=eff_device,
        scope=args.scope,
    )
    try:
        port = model.port
        embed_weight = port.embedding_weight
        embed_rms = compute_embedding_rms_norm(embed_weight)
        hidden_dim = int(embed_weight.shape[1])
        key_dim = int(pm_runtime.reader.address.weight.shape[0])
        value_dim = int(pm_runtime.value_dim)

        consumer_records = _load_jsonl_records(args.consumers.expanduser().resolve(), max_rows=int(args.max_seqs))
        if args.no_counterfactual_filter:
            filtered_records, cf_stats = consumer_records, {"applied": False, "total": len(consumer_records), "kept": len(consumer_records)}
        else:
            filtered_records, cf_stats = filter_counterfactual_consumer_records(
                consumer_records,
                min_gap_nats=float(args.counterfactual_min_gap_nats),
            )
            if not filtered_records and consumer_records:
                filtered_records = consumer_records
                cf_stats["fallback_to_unfiltered"] = True
        consumer_msgs = [r["messages"] for r in filtered_records]
        batches = _collect_backbone_batches(
            shared_model=model,
            tokenizer=tokenizer,
            message_lists=consumer_msgs,
            max_tokens=int(args.max_tokens),
            device=eff_device,
            pm_runtime=pm_runtime,
            use_counterfactual_positions=not bool(args.no_counterfactual_filter),
            counterfactual_min_gap_nats=float(args.counterfactual_min_gap_nats),
            cf_stats_out=cf_stats,
        )
        if not batches:
            raise RuntimeError(f"No valid consumer sequences found in {args.consumers}")

        # Scale initial target_rms to 0.15 * h_final_rms (bounded learnable residual_scale <= 0.5 folded into
        # exported target_embed_rms) so step-0 memory-token injection never perturbs h_final by 100%.
        h_final_rms = compute_hidden_rms_norm(batches, default_rms=1.0)
        init_target_rms = float(args.init_residual_scale) * h_final_rms

        mtr = UncertaintyGatedMemoryTokenReader(
            hidden_dim=hidden_dim,
            key_dim=key_dim,
            value_dim=value_dim,
            max_consecutive_reads=int(args.max_consecutive_reads),
            max_total_reads=int(args.max_total_reads),
            target_embed_rms=init_target_rms,
        ).to(eff_device)
        warmstarted = warmstart_reader_from_position_memory(mtr, posmem_dir / "position-memory.pt")

        def _predict_logits(h: torch.Tensor) -> torch.Tensor:
            h_cast = h.to(embed_weight.dtype)
            if hasattr(port, "lm_head"):
                return port.lm_head(h_cast)
            return model.logits(h_cast)

        def _advance_with_mem_tok(h: torch.Tensor, mem_tok: torch.Tensor) -> torch.Tensor:
            # 1-step post-final_norm additive residual memory-token injection matched to bounded residual_scale * h_final_rms.
            return h + mem_tok.to(h.dtype)

        def _cosine_lookup_no_verifier(q: torch.Tensor, *, hidden: torch.Tensor | None = None):
            # Never feed post-final_norm layer-24 h_final into layer-11 MatchVerifier.
            return pm_runtime.lookup(q, hidden=None)

        train_summary = train_memory_token_reader_loop(
            reader=mtr,
            batches=batches,
            lookup_fn=_cosine_lookup_no_verifier,
            predict_logits_from_hidden=_predict_logits,
            advance_with_memory_token=_advance_with_mem_tok,
            steps=int(args.steps),
            warmup_fixed_reads=int(args.warmup_fixed_reads),
            lr=float(args.lr),
            query_lr=float(args.query_lr),
            query_align_weight=float(args.query_align_weight),
            gate_loss_weight=float(args.gate_loss_weight),
            read_cost_nats=float(args.read_cost_nats),
            dual_prior_weight=float(args.dual_prior_weight),
            base_hidden_rms=h_final_rms,
            learnable_residual_scale=True,
            init_residual_scale=float(args.init_residual_scale),
            max_residual_scale=float(args.max_residual_scale),
        )

        saved_path = save_memory_token_reader(mtr, out_path)
        reloaded = load_memory_token_reader(saved_path, device="cpu")
        assert reloaded.hidden_dim == hidden_dim and reloaded.key_dim == key_dim and reloaded.value_dim == value_dim

        held_eval: dict[str, Any] | None = None
        held_batches_count = 0
        if args.held is not None:
            held_path = args.held.expanduser().resolve()
            held_records = _load_jsonl_records(held_path, max_rows=int(args.max_seqs))
            held_msgs = [r["messages"] for r in held_records]
            held_batches = _collect_backbone_batches(
                shared_model=model,
                tokenizer=tokenizer,
                message_lists=held_msgs,
                max_tokens=int(args.max_tokens),
                device=eff_device,
                pm_runtime=pm_runtime,
                use_counterfactual_positions=False,
            )
            held_batches_count = len(held_batches)
            held_eval = evaluate_memory_token_reader(
                reader=mtr,
                batches=held_batches,
                lookup_fn=_cosine_lookup_no_verifier,
                predict_logits_from_hidden=_predict_logits,
                advance_with_memory_token=_advance_with_mem_tok,
            )

        report = {
            **plan,
            "saved_path": str(saved_path),
            "warmstarted_from_position_reader": warmstarted,
            "hidden_dim": hidden_dim,
            "key_dim": key_dim,
            "value_dim": value_dim,
            "loaded_scopes": list(pm_runtime.loaded_scopes),
            "embedding_rms": round(float(embed_rms), 6),
            "h_final_rms": round(float(h_final_rms), 6),
            "target_embed_rms": round(float(mtr.target_embed_rms.item()), 6),
            "counterfactual_filter": cf_stats,
            "train_batches": len(batches),
            "held_batches": held_batches_count,
            "train_summary": train_summary,
            "held_eval": held_eval,
        }
        eval_path = posmem_dir / "memory_token_reader_eval.json"
        eval_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(report, indent=2))
        return 0
    finally:
        pm_runtime.close()


if __name__ == "__main__":
    raise SystemExit(main())
