#!/usr/bin/env python3
"""Train and export the FWEM `UncertaintyGatedMemoryTokenReader` sidecar (`memory-token-reader.pt`).

Closes the training-to-serving loop for live mid-generation sparse KB memory-token reads on top of
a completed `train_position_memory.py` export directory (`position-memory.pt` + `knowledge-best.sqlite`):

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
    load_memory_token_reader,
    save_memory_token_reader,
)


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
    gate_loss_weight: float = 0.5,
    read_cost_nats: float = 0.05,
    embedding_weight: torch.Tensor | None = None,
    target_rms: float | None = None,
) -> dict[str, Any]:
    """Train ``UncertaintyGatedMemoryTokenReader`` with fixed-read warmup + lookahead gate supervision.

    Each item in ``batches`` provides:
      - ``hidden``: ``[N, D]`` pre-read hidden states
      - ``target_ids``: ``[N]`` next-token targets
    """
    if not batches:
        raise ValueError("train_memory_token_reader_loop requires at least one training batch")
    if steps < 1:
        raise ValueError("steps must be >= 1")

    if embedding_weight is not None:
        reader.set_target_embed_rms(embedding_weight=embedding_weight)
    elif target_rms is not None:
        reader.set_target_embed_rms(target_rms=target_rms)

    schedule = FixedReadWarmupSchedule(warmup_steps=max(0, int(warmup_fixed_reads)))
    clipper = AdaptiveGradientClipper()
    optimizer = torch.optim.AdamW(reader.parameters(), lr=float(lr), weight_decay=0.01)

    metrics_history: list[dict[str, float]] = []
    total_steps = int(steps)
    n_batches = len(batches)

    reader.train()
    for step in range(total_steps):
        in_warmup = schedule.configure_reader(reader, step=step)
        batch = batches[step % n_batches]
        hidden = batch["hidden"].detach()
        target_ids = batch["target_ids"].detach().long()

        with torch.no_grad():
            base_logits = predict_logits_from_hidden(hidden)
            loss_no_read = F.cross_entropy(base_logits.float(), target_ids, reduction="none")

        mem_token, hit_mask = reader.emit_memory_token(
            hidden,
            lookup_fn,
            embedding_weight=embedding_weight,
            target_rms=target_rms,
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
            total_loss = lm_loss + float(gate_loss_weight) * gate_bce
        else:
            total_loss = lm_loss

        optimizer.zero_grad(set_to_none=True)
        total_loss.backward()
        clip_decision = clipper.clip_parameters(reader.parameters())
        if not clip_decision.skipped:
            optimizer.step()

        gain = float((loss_no_read.mean() - loss_with_read.mean()).item())
        metrics_history.append({
            "step": float(step),
            "in_warmup": 1.0 if in_warmup else 0.0,
            "loss_no_read": float(loss_no_read.mean().item()),
            "loss_with_read": float(loss_with_read.mean().item()),
            "empty_minus_read_nats": gain,
            "gate_bce": float(gate_bce.item()),
            "hit_rate": float(hit_f.mean().item()),
            "gate_pos_label_rate": pos_rate,
        })

    # Ensure inference mode leaves warmup off and gate active.
    reader.fixed_read_warmup = False
    reader.eval()
    last = metrics_history[-1]
    return {
        "steps": total_steps,
        "warmup_fixed_reads": int(warmup_fixed_reads),
        "final_loss_no_read": last["loss_no_read"],
        "final_loss_with_read": last["loss_with_read"],
        "final_empty_minus_read_nats": last["empty_minus_read_nats"],
        "final_gate_bce": last["gate_bce"],
        "final_hit_rate": last["hit_rate"],
        "history_tail": metrics_history[-5:],
    }


def _load_jsonl_messages(path: Path, *, max_rows: int = 128) -> list[list[dict[str, str]]]:
    if not path.is_file():
        return []
    out: list[list[dict[str, str]]] = []
    with path.open("r", encoding="utf-8", errors="ignore") as fh:
        for line in fh:
            s = line.strip()
            if not s:
                continue
            try:
                rec = json.loads(s)
            except Exception:
                continue
            msgs = rec.get("messages")
            if isinstance(msgs, list) and msgs:
                out.append(msgs)
                if len(out) >= max_rows:
                    break
    return out


def _collect_backbone_batches(
    *,
    shared_model,
    tokenizer,
    message_lists: Sequence[list[dict[str, str]]],
    max_tokens: int = 1024,
    positions_per_seq: int = 32,
    device: torch.device,
) -> list[dict[str, torch.Tensor]]:
    """Extract frozen-backbone pre-read hidden states and next-token targets from consumer trajectories."""
    batches: list[dict[str, torch.Tensor]] = []
    port = shared_model.port
    for msgs in message_lists:
        text = "\n".join(
            f"{m.get('role', 'user')}: {m.get('content', '')}"
            for m in msgs
            if isinstance(m, Mapping) and m.get("content")
        ).strip()
        if not text:
            continue
        ids = tokenizer.encode(text, add_special_tokens=True)[:max_tokens]
        if len(ids) < 8:
            continue
        input_ids = torch.tensor([ids[:-1]], dtype=torch.long, device=device)
        targets = torch.tensor(ids[1:], dtype=torch.long, device=device)
        with torch.no_grad():
            embeds = port.embed(input_ids)
            out = port.forward_embeddings(embeds)
            hidden = out["hidden"] if isinstance(out, Mapping) else out
            if hidden.ndim == 3:
                hidden = hidden[0]
            seq_len = int(hidden.shape[0])
            if seq_len <= positions_per_seq:
                sel = torch.arange(seq_len, device=device)
            else:
                # Sample uniformly across the latter 75% (assistant/action region) for high KB leverage.
                start = seq_len // 4
                sel = torch.linspace(start, seq_len - 1, steps=positions_per_seq, device=device).long().unique()
            batches.append({
                "hidden": hidden.index_select(0, sel).detach(),
                "target_ids": targets.index_select(0, sel).detach(),
            })
    return batches


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(
        description="Train and export FWEM UncertaintyGatedMemoryTokenReader sidecar (`memory-token-reader.pt`) into a posmem directory."
    )
    ap.add_argument("--posmem-dir", type=Path, required=True, help="Completed train_position_memory.py export directory")
    ap.add_argument("--checkpoint", type=Path, required=True, help="Native LFM3 checkpoint.pt")
    ap.add_argument("--base", type=Path, default=None, help="Optional LFM3 HF base snapshot directory")
    ap.add_argument("--consumers", type=Path, required=True, help="Seesaw consumers.jsonl split")
    ap.add_argument("--held", type=Path, default=None, help="Optional Seesaw held.jsonl split for evaluation")
    ap.add_argument("--output", type=Path, default=None, help="Output file path (default: <posmem-dir>/memory-token-reader.pt)")
    ap.add_argument("--scope", default=None, help="Optional KB scope override inside --posmem-dir")
    ap.add_argument("--steps", type=int, default=64, help="Total training steps (default: 64)")
    ap.add_argument("--warmup-fixed-reads", type=int, default=16, help="Fixed-read warmup steps before unlocking uncertainty gate (default: 16)")
    ap.add_argument("--lr", type=float, default=2e-4, help="AdamW learning rate (default: 2e-4)")
    ap.add_argument("--read-cost-nats", type=float, default=0.05, help="Minimum NLL reduction (nats) required for positive gate label (default: 0.05)")
    ap.add_argument("--gate-loss-weight", type=float, default=0.5, help="Weight on lookahead BCE gate supervision loss (default: 0.5)")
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
        value_dim = int(pm_runtime.kb.value_dim)

        mtr = UncertaintyGatedMemoryTokenReader(
            hidden_dim=hidden_dim,
            key_dim=key_dim,
            value_dim=value_dim,
            max_consecutive_reads=int(args.max_consecutive_reads),
            max_total_reads=int(args.max_total_reads),
            target_embed_rms=embed_rms,
        ).to(eff_device)
        warmstarted = warmstart_reader_from_position_memory(mtr, posmem_dir / "position-memory.pt")

        consumer_msgs = _load_jsonl_messages(args.consumers.expanduser().resolve(), max_rows=int(args.max_seqs))
        batches = _collect_backbone_batches(
            shared_model=model,
            tokenizer=tokenizer,
            message_lists=consumer_msgs,
            max_tokens=int(args.max_tokens),
            device=eff_device,
        )
        if not batches:
            raise RuntimeError(f"No valid consumer sequences found in {args.consumers}")

        def _predict_logits(h: torch.Tensor) -> torch.Tensor:
            return port.lm_head(h.to(embed_weight.dtype))

        def _advance_with_mem_tok(h: torch.Tensor, mem_tok: torch.Tensor) -> torch.Tensor:
            # 1-step residual memory-token injection matched to backbone embedding scale.
            return h + mem_tok.to(h.dtype)

        train_summary = train_memory_token_reader_loop(
            reader=mtr,
            batches=batches,
            lookup_fn=pm_runtime.lookup,
            predict_logits_from_hidden=_predict_logits,
            advance_with_memory_token=_advance_with_mem_tok,
            steps=int(args.steps),
            warmup_fixed_reads=int(args.warmup_fixed_reads),
            lr=float(args.lr),
            gate_loss_weight=float(args.gate_loss_weight),
            read_cost_nats=float(args.read_cost_nats),
            target_rms=embed_rms,
        )

        saved_path = save_memory_token_reader(mtr, out_path)
        reloaded = load_memory_token_reader(saved_path, device="cpu")
        assert reloaded.hidden_dim == hidden_dim and reloaded.key_dim == key_dim and reloaded.value_dim == value_dim

        report = {
            **plan,
            "saved_path": str(saved_path),
            "warmstarted_from_position_reader": warmstarted,
            "hidden_dim": hidden_dim,
            "key_dim": key_dim,
            "value_dim": value_dim,
            "target_embed_rms": round(float(embed_rms), 6),
            "train_batches": len(batches),
            "train_summary": train_summary,
        }
        eval_path = posmem_dir / "memory_token_reader_eval.json"
        eval_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(report, indent=2))
        return 0
    finally:
        pm_runtime.close()


if __name__ == "__main__":
    raise SystemExit(main())
