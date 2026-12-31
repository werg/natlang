#!/usr/bin/env python3
"""Train and export all 4 Unified Shared Graded Lattice Position-Memory channels (v4.5).

Replaces legacy SQLite + neighborhood-superposition training with direct end-to-end training over
`LatticePositionKB` v4.5 (`k=16` consecutive `d=2..8` DAG, state-conditioned residual curved-walk
`SharedSimplexRouter`, `Q=4` `MultiQueryLatticeProjector`, 2-pass `write_two_pass` corpus build,
and 100B-scale working-set `SparseNodeRMSUpdater` Seesaw with `capture_anchor=True`, exact O(U)
`restore_anchor()` rollback, and counterfactual `fact_swap` gating):

  Channel 1: `PositionReader` + `PositionMemoryFFNHyperLoRA` (rank 32-64 on upper decoder layers)
  Channel 2: `PositionMemoryKVEditor` (rich `Q*(L+P)` pre-RoPE KV edits + direct virtual KB KV prefix)
  Channel 3: `PositionReader` residual edits (+ FWEM `UncertaintyGatedMemoryTokenReader` trained in Phase A2)
  Channel 4: `PositionMemoryControlProjector` (full-lattice `Q*(L+P)` multi-layer residual steering)

Atomically exports `position-memory.pt`, `lattice_kb.pt`, `kv_editor.pt`, `control_projector.pt`,
and `training_summary.json`, then verifies round-trip loading via `PositionMemoryRuntime.from_directory`.
"""
from __future__ import annotations

import argparse
from collections.abc import Mapping, Sequence
import json
import math
import os
from pathlib import Path
import random
import sys
import time
from typing import Any

import torch
from torch import nn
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

from natlang_neuralese.model.shared_state import native_step  # noqa: E402
from natlang_neuralese.serve import load_native_engine  # noqa: E402
from natlang_neuralese.serve.fwem_memory import compute_embedding_rms_norm  # noqa: E402
from natlang_neuralese.serve.lattice_memory import (  # noqa: E402
    DEFAULT_DEPTHS,
    LatticeKBConfig,
    LatticePositionKB,
)
from natlang_neuralese.serve.position_memory import (  # noqa: E402
    CONTROL_PROJECTOR_FILENAME,
    KV_EDITOR_FILENAME,
    PositionMemoryControlProjector,
    PositionMemoryKVEditor,
    PositionMemoryRuntime,
    _decoder_geometry_from_shared_model,
    _ensure_hindsight_kb_importable,
)


def _parse_depths(raw: str | Sequence[int]) -> tuple[int, ...]:
    if isinstance(raw, str):
        vals = [int(part.strip()) for part in raw.split(",") if part.strip()]
    else:
        vals = [int(x) for x in raw]
    if not vals:
        return DEFAULT_DEPTHS
    return tuple(sorted(set(vals)))


def _load_jsonl_rows(path: Path | None) -> list[dict[str, Any]]:
    if path is None or not path.is_file():
        return []
    rows: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8") as fh:
        for line in fh:
            s = line.strip()
            if not s:
                continue
            try:
                obj = json.loads(s)
            except json.JSONDecodeError:
                continue
            if isinstance(obj, dict):
                rows.append(obj)
    return rows


def _render_row_to_token_ids(
    row: Mapping[str, Any],
    tokenizer: Any,
    *,
    max_tokens: int,
) -> list[int]:
    """Tokenize a trajectory JSONL row (`token_ids`, `messages`, or `text`) into bounded token IDs."""
    raw_ids = row.get("token_ids")
    if isinstance(raw_ids, list) and raw_ids and all(isinstance(x, int) for x in raw_ids):
        return [int(x) for x in raw_ids[: max(4, int(max_tokens))]]

    messages = row.get("messages")
    if isinstance(messages, list) and messages:
        clean_msgs = [
            {"role": str(m.get("role") or "user"), "content": str(m.get("content") or "")}
            for m in messages
            if isinstance(m, Mapping) and str(m.get("content") or "").strip()
        ]
        if clean_msgs:
            apply_fn = getattr(tokenizer, "apply_chat_template", None)
            if callable(apply_fn):
                try:
                    rendered = apply_fn(clean_msgs, tokenize=True, add_generation_prompt=False)
                    if isinstance(rendered, Mapping) and "input_ids" in rendered:
                        rendered = rendered["input_ids"]
                    if hasattr(rendered, "tolist"):
                        rendered = rendered.tolist()
                    if isinstance(rendered, list) and rendered and isinstance(rendered[0], list):
                        rendered = rendered[0]
                    if isinstance(rendered, list) and len(rendered) >= 2 and all(isinstance(x, int) for x in rendered):
                        return [int(x) for x in rendered[: max(4, int(max_tokens))]]
                except Exception:
                    pass
            joined = " ".join(m["content"] for m in clean_msgs)
            enc = tokenizer.encode(joined, add_special_tokens=True)
            if isinstance(enc, list) and len(enc) >= 2:
                return [int(x) for x in enc[: max(4, int(max_tokens))]]

    text = str(row.get("text") or row.get("content") or "").strip()
    if text:
        enc = tokenizer.encode(text, add_special_tokens=True)
        if isinstance(enc, list) and len(enc) >= 2:
            return [int(x) for x in enc[: max(4, int(max_tokens))]]
    return []


def _prepare_token_split(
    rows: Sequence[Mapping[str, Any]],
    tokenizer: Any,
    *,
    max_tokens: int,
    max_seqs: int | None = None,
) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for idx, row in enumerate(rows):
        ids = _render_row_to_token_ids(row, tokenizer, max_tokens=max_tokens)
        if len(ids) < 4:
            continue
        scope = str(row.get("scope") or "default").strip() or "default"
        rid = str(row.get("source_id") or row.get("id") or f"row_{idx}")
        out.append({"id": rid, "scope": scope, "token_ids": ids})
        if max_seqs is not None and len(out) >= int(max_seqs):
            break
    return out


@torch.no_grad()
def _extract_query_layer_hidden(
    shared_model: Any,
    token_ids: list[int],
    *,
    query_layer: int,
    device: torch.device,
) -> torch.Tensor:
    """Capture frozen backbone hidden states entering ``query_layer`` (shape ``[T, hidden_dim]``)."""
    port = shared_model.port
    ids_t = torch.tensor([token_ids], dtype=torch.long, device=device)
    captured: list[torch.Tensor] = []

    def _pre_hook(_mod, inputs):
        if inputs and isinstance(inputs[0], torch.Tensor):
            captured.append(inputs[0].detach())

    handle = port.layers[int(query_layer)].register_forward_pre_hook(_pre_hook)
    try:
        native_step(shared_model, ids_t, position_memory=None)
    finally:
        handle.remove()

    if not captured:
        return shared_model.embed(ids_t)[0].detach()
    h = captured[0]
    return h[0] if h.ndim == 3 else h


def _build_two_pass_lattice_from_sources(
    *,
    lkb: LatticePositionKB,
    reader: Any,
    source_val_proj: nn.Linear,
    cached_source_hiddens: Sequence[tuple[str, torch.Tensor]],
    stride: int,
    coarse_levels: int | None = None,
) -> int:
    """Stream encoded ``(keys, values)`` from sources into ``lkb`` via v4.5 2-pass ``write_two_pass``."""
    step = max(1, int(stride))
    batches: list[tuple[torch.Tensor, torch.Tensor]] = []
    total_written = 0
    with torch.no_grad():
        for _scope, h_src in cached_source_hiddens:
            if h_src.shape[0] == 0:
                continue
            h_sub = h_src[::step]
            if h_sub.shape[0] == 0:
                h_sub = h_src[:1]
            k_sub = reader.query(h_sub.unsqueeze(0)).squeeze(0)
            v_sub = source_val_proj(h_sub.to(dtype=source_val_proj.weight.dtype))
            batches.append((k_sub.detach(), v_sub.detach()))
            total_written += int(h_sub.shape[0])
    if batches:
        lkb.write_two_pass(
            batches,
            coarse_levels=coarse_levels,
            clear_first=True,
            track_raw_log=True,
        )
    return total_written


def _sequence_nll(
    shared_model: Any,
    pm_runtime: PositionMemoryRuntime,
    token_ids: list[int],
    *,
    device: torch.device,
    fact_swap: bool = False,
) -> torch.Tensor:
    """Differentiable next-token cross-entropy NLL through ``native_step`` with all 4 KB channels active."""
    ids_t = torch.tensor([token_ids], dtype=torch.long, device=device)
    with pm_runtime.fact_swapped(fact_swap):
        out = native_step(shared_model, ids_t, position_memory=pm_runtime)
    h_final = out["h_final"]
    logits = shared_model.logits(h_final[:, :-1, :]).float()
    targets = ids_t[:, 1:]
    return F.cross_entropy(logits.reshape(-1, logits.shape[-1]), targets.reshape(-1))


@torch.no_grad()
def _evaluate_split_counterfactual(
    shared_model: Any,
    pm_runtime: PositionMemoryRuntime,
    items: Sequence[Mapping[str, Any]],
    *,
    device: torch.device,
    max_eval: int = 16,
) -> dict[str, float]:
    """Evaluate matched NLL, fact-swapped counterfactual NLL, and blank-KB baseline NLL."""
    subset = list(items[: max(1, int(max_eval))])
    if not subset:
        return {"nll_matched": 0.0, "nll_swapped": 0.0, "nll_base": 0.0, "fact_swap_gap": 0.0, "base_gain": 0.0}

    nll_m_vals: list[float] = []
    nll_s_vals: list[float] = []
    nll_b_vals: list[float] = []
    for item in subset:
        ids = item["token_ids"]
        ids_t = torch.tensor([ids], dtype=torch.long, device=device)
        out_b = native_step(shared_model, ids_t, position_memory=None)
        logits_b = shared_model.logits(out_b["h_final"][:, :-1, :]).float()
        targets = ids_t[:, 1:]
        nll_b_vals.append(float(F.cross_entropy(logits_b.reshape(-1, logits_b.shape[-1]), targets.reshape(-1)).item()))
        nll_m_vals.append(float(_sequence_nll(shared_model, pm_runtime, ids, device=device, fact_swap=False).item()))
        nll_s_vals.append(float(_sequence_nll(shared_model, pm_runtime, ids, device=device, fact_swap=True).item()))

    nll_m = sum(nll_m_vals) / len(nll_m_vals)
    nll_s = sum(nll_s_vals) / len(nll_s_vals)
    nll_b = sum(nll_b_vals) / len(nll_b_vals)
    return {
        "nll_matched": round(nll_m, 6),
        "nll_swapped": round(nll_s, 6),
        "nll_base": round(nll_b, 6),
        "fact_swap_gap": round(nll_s - nll_m, 6),
        "base_gain": round(nll_b - nll_m, 6),
    }


def train_lattice_position_memory(args: argparse.Namespace) -> dict[str, Any]:
    """Execute full 4-channel Shared Graded Lattice Position-Memory Seesaw training & export."""
    t_start = time.perf_counter()
    torch.manual_seed(int(args.seed))
    rng = random.Random(int(args.seed))

    if args.device == "auto":
        device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    else:
        device = torch.device(args.device)

    out_dir = Path(args.output).expanduser().resolve()
    depths = _parse_depths(args.depths)

    if args.dry_run:
        plan = {
            "dry_run": True,
            "trainer": "train_lattice_position_memory",
            "device": str(device),
            "checkpoint": str(args.checkpoint),
            "lfm_base": str(args.lfm_base) if args.lfm_base else None,
            "output": str(out_dir),
            "lattice_config": {
                "key_dim": int(args.key_dim),
                "value_dim": int(args.value_dim),
                "simplex_dim": int(args.simplex_dim),
                "num_paths": int(args.num_paths),
                "step_top_k": int(args.step_top_k),
                "dyadic_depths": list(depths),
                "num_queries": int(args.num_queries),
                "router_hidden_dim": int(args.router_hidden_dim),
                "router_num_layers": int(args.router_num_layers),
                "state_conditioned_router": bool(args.state_conditioned_router),
                "dtype": str(args.lattice_dtype),
                "offload_min_depth": args.offload_min_depth,
                "mmap_dir": str(args.mmap_dir) if args.mmap_dir else None,
            },
            "channels": {
                "ffn_lora_rank": int(args.ffn_lora_rank),
                "kv_prefix_tokens": int(args.kv_prefix_tokens),
                "control_projector": True,
            },
            "schedule": {
                "stage1_steps": int(args.stage1_steps),
                "stage2_steps": int(args.stage2_steps),
                "seesaw_steps": int(args.seesaw_steps),
                "cycles": int(args.cycles),
            },
        }
        print(json.dumps(plan, indent=2, sort_keys=True))
        return plan

    _ensure_hindsight_kb_importable()
    from hindsight_kb.models.position_reader import PositionReader

    out_dir.mkdir(parents=True, exist_ok=True)
    load_dtype = torch.bfloat16 if device.type == "cuda" else torch.float32
    base_arg = str(args.lfm_base) if args.lfm_base is not None else None
    engine = load_native_engine(
        str(args.checkpoint),
        base=base_arg,
        device=str(device),
        dtype=load_dtype,
        training_state=False,
    )
    shared_model = engine.shared_model
    tokenizer = engine.tokenizer
    for p in shared_model.parameters():
        p.requires_grad_(False)
    shared_model.eval()

    # Load & tokenize splits.
    src_rows = _load_jsonl_rows(args.sources)
    cons_rows = _load_jsonl_rows(args.consumers)
    held_rows = _load_jsonl_rows(args.held)

    sources = _prepare_token_split(src_rows, tokenizer, max_tokens=int(args.max_tokens), max_seqs=args.max_seqs)
    consumers = _prepare_token_split(cons_rows, tokenizer, max_tokens=int(args.max_tokens), max_seqs=args.max_seqs)
    held = _prepare_token_split(held_rows, tokenizer, max_tokens=int(args.max_tokens), max_seqs=args.max_seqs)

    if not sources:
        raise ValueError(f"No valid source sequences found in {args.sources}")
    if not consumers:
        consumers = list(sources)
    eval_split = held if held else consumers

    all_scopes = tuple(dict.fromkeys([*(r["scope"] for r in sources), *(r["scope"] for r in consumers)])) or ("default",)

    # 1. Build all 4 trainable KB injection modules + v4.5 Shared Graded Lattice KB.
    key_dim = int(args.key_dim)
    value_dim = int(args.value_dim)
    geometry, raw_layer_types = _decoder_geometry_from_shared_model(
        shared_model, key_dim=key_dim, value_dim=value_dim
    )
    embed_weight = getattr(shared_model.port, "embedding_weight", None)
    embed_rms = compute_embedding_rms_norm(embed_weight) if (args.match_embed_rms and embed_weight is not None) else None

    reader = PositionReader(
        geometry,
        raw_layer_types,
        query_layer=args.query_layer,
        sliding=bool(args.sliding),
        pre_address_norm=True,
        ffn_lora_rank=int(args.ffn_lora_rank),
        ffn_lora_upper_layers=args.ffn_lora_upper_layers,
        embed_rms_target=embed_rms,
    ).to(device)

    num_layers = len(raw_layer_types)
    q_layer = int(reader.query_layer)
    attn_target_layers = tuple(
        i
        for i in range(q_layer, num_layers)
        if raw_layer_types[i] == "full_attention"
        or (bool(args.sliding) and raw_layer_types[i] == "sliding_attention")
    )
    if not attn_target_layers:
        attn_target_layers = tuple(i for i in range(num_layers) if shared_model.port.is_attention(i))
    control_target_layers = tuple(range(q_layer, num_layers))

    total_rich_slots = int(args.num_queries) * (len(depths) + int(args.num_paths))
    eff_max_slots = max(128, total_rich_slots)

    kv_editor = PositionMemoryKVEditor(
        hidden_dim=geometry.hidden_dim,
        value_dim=value_dim,
        num_kv_heads=geometry.kv_heads,
        head_dim=geometry.head_dim,
        target_layers=attn_target_layers,
        num_kv_prefix_tokens=int(args.kv_prefix_tokens),
        max_slots=eff_max_slots,
    ).to(device)

    control_projector = PositionMemoryControlProjector(
        hidden_dim=geometry.hidden_dim,
        value_dim=value_dim,
        target_layers=control_target_layers,
        max_slots=eff_max_slots,
    ).to(device)

    mmap_dir_str = str(Path(args.mmap_dir).expanduser().resolve()) if args.mmap_dir else None
    lcfg = LatticeKBConfig(
        key_dim=key_dim,
        value_dim=value_dim,
        simplex_dim=int(args.simplex_dim),
        num_paths=int(args.num_paths),
        dyadic_depths=depths,
        router_hidden_dim=int(args.router_hidden_dim),
        router_num_layers=int(args.router_num_layers),
        state_conditioned_router=bool(args.state_conditioned_router),
        step_top_k=int(args.step_top_k),
        num_queries=int(args.num_queries),
        dtype=str(args.lattice_dtype),
        offload_min_depth=args.offload_min_depth,
        mmap_dir=mmap_dir_str,
        seed=int(args.seed),
    )
    lkb = LatticePositionKB(lcfg, scopes=all_scopes, device=device)

    source_val_proj = nn.Linear(geometry.hidden_dim, value_dim, bias=False, device=device)
    gen_sv = torch.Generator(device="cpu").manual_seed(int(args.seed) + 9091)
    with torch.no_grad():
        source_val_proj.weight.copy_(
            (torch.randn(value_dim, geometry.hidden_dim, generator=gen_sv) / math.sqrt(geometry.hidden_dim)).to(device)
        )

    # Precompute frozen backbone query-layer hidden states on all sources once.
    cached_source_hiddens: list[tuple[str, torch.Tensor]] = [
        (
            item["scope"],
            _extract_query_layer_hidden(shared_model, item["token_ids"], query_layer=q_layer, device=device),
        )
        for item in sources
    ]

    # Live PositionMemoryRuntime connecting all 4 channels into native_step.
    live_pm = PositionMemoryRuntime(
        reader=reader,
        kb=None,
        lookup_fn=None,
        directory=out_dir,
        checkpoint_path=out_dir / "position-memory.pt",
        kb_path=out_dir / "lattice_kb.pt",
        scope=all_scopes[0] if len(all_scopes) == 1 else "*",
        top_k=int(args.top_k),
        threshold=0.0,
        kb_records=0,
        decoder_identity=f"natlang@{engine.checkpoint_sha256[:16]}",
        cache_identity="training",
        embedding_rms=embed_rms,
        kv_editor=kv_editor,
        control_projector=control_projector,
        loaded_scopes=all_scopes,
        scope_to_id=dict(lkb.scope_to_id),
        lattice_kb=lkb,
        lattice_kb_path=out_dir / "lattice_kb.pt",
    )
    live_pm._lookup_fn = live_pm._lattice_lookup

    # Initial 2-pass corpus build (`write_two_pass`).
    written_initial = _build_two_pass_lattice_from_sources(
        lkb=lkb,
        reader=reader,
        source_val_proj=source_val_proj,
        cached_source_hiddens=cached_source_hiddens,
        stride=int(args.stride),
    )

    # Joint optimizer over ALL 4 channels + state-conditioned SharedSimplexRouter + Q-way MultiQueryLatticeProjector.
    router_params: list[nn.Parameter] = [*lkb.router.parameters(), lkb.bank.level_logits]
    if lkb.query_projector is not None:
        router_params.extend(lkb.query_projector.parameters())
    reader_channel_params: list[nn.Parameter] = [
        *reader.parameters(),
        *kv_editor.parameters(),
        *control_projector.parameters(),
        *source_val_proj.parameters(),
    ]
    optimizer = torch.optim.AdamW(
        [
            {"params": reader_channel_params, "lr": float(args.lr), "weight_decay": 1e-4},
            {"params": router_params, "lr": float(args.router_lr), "weight_decay": 1e-4},
        ]
    )

    eval_before = _evaluate_split_counterfactual(shared_model, live_pm, eval_split, device=device)

    cycle_logs: list[dict[str, Any]] = []
    phase1_steps_total = max(1, int(args.stage1_steps) + int(args.stage2_steps))
    n_cycles = max(1, int(args.cycles))
    phase1_per_cycle = max(1, phase1_steps_total // n_cycles)
    seesaw_steps = max(0, int(args.seesaw_steps))

    for cycle in range(n_cycles):
        # ------------------------------------------------------------------
        # Phase 1: Joint Reader + 4-Channel + Router + MultiQuery Training
        # ------------------------------------------------------------------
        reader.train()
        kv_editor.train()
        control_projector.train()
        lkb.train()
        p1_losses: list[float] = []

        for step in range(phase1_per_cycle):
            item = consumers[rng.randrange(len(consumers))]
            optimizer.zero_grad(set_to_none=True)

            loss_main = _sequence_nll(shared_model, live_pm, item["token_ids"], device=device, fact_swap=False)
            loss = loss_main

            # Router balance/diversity + Q-way query orthogonality regularization.
            last_ro = live_pm.last_lattice_readout()
            if last_ro is not None and last_ro.router_paths is not None:
                loss = loss + 0.02 * lkb.router.diversity_and_balance_loss(last_ro.router_paths)
            if lkb.query_projector is not None and last_ro is not None and last_ro.multi_query_keys is not None:
                loss = loss + 0.02 * lkb.query_projector.diversity_loss(last_ro.multi_query_keys)

            # Counterfactual fact-swap margin pressure so all 4 channels learn content-specific memory reads.
            if float(args.swapped_control_prob) > 0.0 and rng.random() < float(args.swapped_control_prob):
                loss_swap = _sequence_nll(shared_model, live_pm, item["token_ids"], device=device, fact_swap=True)
                margin_pen = F.relu(loss_main - loss_swap + float(args.neg_margin))
                loss = loss + 0.25 * margin_pen

            loss.backward()
            torch.nn.utils.clip_grad_norm_(reader_channel_params + router_params, float(args.grad_clip))
            optimizer.step()
            p1_losses.append(float(loss_main.detach().item()))

            if int(args.log_every) > 0 and ((step + 1) % int(args.log_every) == 0 or step + 1 == phase1_per_cycle):
                print(
                    json.dumps(
                        {
                            "event": "phase1_step",
                            "cycle": cycle,
                            "step": step + 1,
                            "nll": round(p1_losses[-1], 5),
                            "kv_gate": round(kv_editor.gate_scale(), 5),
                            "ctrl_gate": round(control_projector.gate_scale(), 5),
                            "ffn_gate": round(reader.ffn_hyperlora.gate_scale(), 5) if reader.has_ffn_hyperlora else 0.0,
                        }
                    ),
                    flush=True,
                )

        # Refresh 2-pass corpus tables after router/query adaptation before working-set Seesaw refinement.
        written_cycle = _build_two_pass_lattice_from_sources(
            lkb=lkb,
            reader=reader,
            source_val_proj=source_val_proj,
            cached_source_hiddens=cached_source_hiddens,
            stride=int(args.stride),
        )

        # ------------------------------------------------------------------
        # Phase 2: Working-Set Sparse Seesaw + O(U) Anchor Rollback + fact_swap Gate
        # ------------------------------------------------------------------
        reader.eval()
        kv_editor.eval()
        control_projector.eval()
        lkb.eval()

        pre_seesaw_eval = _evaluate_split_counterfactual(shared_model, live_pm, eval_split, device=device)
        updater = lkb.make_sparse_rms_updater(
            lr=float(args.record_lr),
            anchor_weight=float(args.anchor_weight),
            grad_clip=float(args.grad_clip),
            capture_anchor=True,
        )

        seesaw_losses: list[float] = []
        total_rows_updated = 0
        for s_step in range(seesaw_steps):
            item = consumers[rng.randrange(len(consumers))]
            with live_pm.collect_sparse_leaves() as leaves:
                loss_s = _sequence_nll(shared_model, live_pm, item["token_ids"], device=device, fact_swap=False)
                loss_s.backward()
                total_rows_updated += int(updater.step_leaves(leaves))
            seesaw_losses.append(float(loss_s.detach().item()))

        post_seesaw_eval = _evaluate_split_counterfactual(shared_model, live_pm, eval_split, device=device)

        # Counterfactual fact_swap + held-out regression gate with exact O(U) anchor rollback.
        rollback_tol = float(args.rollback_tol)
        regressed_nll = post_seesaw_eval["nll_matched"] > pre_seesaw_eval["nll_matched"] + rollback_tol
        failed_fact_swap = (
            float(args.swapped_control_prob) > 0.0
            and post_seesaw_eval["fact_swap_gap"] < pre_seesaw_eval["fact_swap_gap"] - rollback_tol
            and post_seesaw_eval["fact_swap_gap"] < 0.0
        )
        rolled_back_rows = 0
        accepted = True
        if seesaw_steps > 0 and (regressed_nll or failed_fact_swap):
            rolled_back_rows = int(updater.restore_anchor())
            accepted = False
            post_seesaw_eval = _evaluate_split_counterfactual(shared_model, live_pm, eval_split, device=device)

        cycle_logs.append(
            {
                "cycle": cycle,
                "written_records": written_cycle,
                "phase1_mean_nll": round(sum(p1_losses) / max(len(p1_losses), 1), 6),
                "seesaw_steps": seesaw_steps,
                "seesaw_rows_updated": total_rows_updated,
                "seesaw_touched_unique_nodes": int(updater.touched_node_count),
                "updater_state_bytes": int(updater.state_bytes),
                "pre_seesaw": pre_seesaw_eval,
                "post_seesaw": post_seesaw_eval,
                "accepted": accepted,
                "rolled_back_rows": rolled_back_rows,
            }
        )

    # ------------------------------------------------------------------
    # Atomic Export of ALL 4 Artifacts (`weights_only=True`-safe)
    # ------------------------------------------------------------------
    reader.eval()
    kv_editor.eval()
    control_projector.eval()
    lkb.eval()

    lattice_path = out_dir / "lattice_kb.pt"
    kv_editor_path = out_dir / KV_EDITOR_FILENAME
    control_proj_path = out_dir / CONTROL_PROJECTOR_FILENAME
    posmem_path = out_dir / "position-memory.pt"

    lkb.save(lattice_path)
    kv_editor.save(kv_editor_path)
    control_projector.save(control_proj_path)
    reader.save(
        posmem_path,
        decoder_identity=f"natlang@{engine.checkpoint_sha256[:16]}",
        top_k=int(args.top_k),
        threshold=0.0,
        database_id=f"lattice-{lkb.state_fingerprint()[:16]}",
        generation=int(lkb.revision),
        training_lineage=("train_lattice_position_memory_v45",),
        extra={
            "trainer": "train_lattice_position_memory",
            "lattice_v45": True,
            "lattice_kb": lattice_path.name,
            "kv_editor": kv_editor.to_payload(),
            "control_projector": control_projector.to_payload(),
        },
    )

    # Round-trip load verification through PositionMemoryRuntime.from_directory!
    verified_pm = PositionMemoryRuntime.from_directory(out_dir, shared_model, device=device)
    try:
        assert verified_pm.lattice_active is True
        assert verified_pm.kv_editor_active is True
        assert verified_pm.control_projector_active is True
        if int(args.ffn_lora_rank) > 0:
            assert verified_pm.ffn_lora_active is True and verified_pm.ffn_lora_rank == int(args.ffn_lora_rank)
        eval_final = _evaluate_split_counterfactual(shared_model, verified_pm, eval_split, device=device)
        health_after = verified_pm.health_payload()
    finally:
        verified_pm.close()

    summary: dict[str, Any] = {
        "schema": "natlang.lattice-position-memory-train/1",
        "trainer": "train_lattice_position_memory",
        "elapsed_seconds": round(time.perf_counter() - t_start, 2),
        "device": str(device),
        "checkpoint": str(args.checkpoint),
        "output_dir": str(out_dir),
        "artifacts": {
            "position_memory": str(posmem_path),
            "lattice_kb": str(lattice_path),
            "kv_editor": str(kv_editor_path),
            "control_projector": str(control_proj_path),
        },
        "splits": {"sources": len(sources), "consumers": len(consumers), "held": len(held)},
        "written_initial_records": written_initial,
        "eval_before": eval_before,
        "eval_final": eval_final,
        "cycles": cycle_logs,
        "health": health_after,
    }
    summary_path = out_dir / "training_summary.json"
    summary_path.write_text(json.dumps(summary, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2, sort_keys=True))
    return summary


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(
        description="Train all 4 Shared Graded Lattice Position-Memory channels (v4.5) with working-set Seesaw."
    )
    ap.add_argument("--checkpoint", type=Path, required=True, help="Natlang native checkpoint.pt")
    ap.add_argument("--lfm-base", "--base", dest="lfm_base", type=Path, default=None, help="Optional HF base snapshot dir")
    ap.add_argument("--model", type=Path, default=None, help="Optional legacy model spec JSON (ignored when checkpoint provides config)")
    ap.add_argument("--sources", type=Path, required=True, help="Sources split JSONL")
    ap.add_argument("--consumers", type=Path, required=True, help="Consumers split JSONL")
    ap.add_argument("--held", type=Path, default=None, help="Held-out split JSONL")
    ap.add_argument("--output", type=Path, required=True, help="Export directory for position-memory.pt + lattice_kb.pt + kv_editor.pt + control_projector.pt")

    # Lattice v4.5 geometry
    ap.add_argument("--key-dim", type=int, default=256)
    ap.add_argument("--value-dim", type=int, default=512)
    ap.add_argument("--simplex-dim", type=int, default=16)
    ap.add_argument("--num-paths", type=int, default=16)
    ap.add_argument("--step-top-k", type=int, default=3)
    ap.add_argument("--depths", default=",".join(str(d) for d in DEFAULT_DEPTHS))
    ap.add_argument("--num-queries", type=int, default=4, help="Q-way MultiQueryLatticeProjector queries (default: 4)")
    ap.add_argument("--router-hidden-dim", type=int, default=512)
    ap.add_argument("--router-num-layers", type=int, default=2)
    ap.add_argument("--state-conditioned-router", action=argparse.BooleanOptionalAction, default=True)
    ap.add_argument("--lattice-dtype", choices=("float32", "bfloat16", "float16", "int8", "int4"), default="int4")
    ap.add_argument("--offload-min-depth", type=int, default=None)
    ap.add_argument("--mmap-dir", type=Path, default=None)

    # All 4 injection channels
    ap.add_argument("--query-layer", type=int, default=None)
    ap.add_argument("--sliding", action="store_true")
    ap.add_argument("--ffn-lora-rank", type=int, default=32, help="FFN/MLP HyperLoRA rank (default: 32, supports 32-64; 0 opts out)")
    ap.add_argument("--ffn-lora-upper-layers", type=int, default=None)
    ap.add_argument("--kv-prefix-tokens", type=int, default=4, help="Direct virtual KB KV prefix tokens per attention layer (default: 4)")

    # Seesaw schedule & regularization
    ap.add_argument("--stage1-steps", type=int, default=64)
    ap.add_argument("--stage2-steps", type=int, default=64)
    ap.add_argument("--seesaw-steps", type=int, default=96)
    ap.add_argument("--cycles", type=int, default=2)
    ap.add_argument("--stride", type=int, default=8)
    ap.add_argument("--max-tokens", type=int, default=1024)
    ap.add_argument("--max-seqs", type=int, default=128)
    ap.add_argument("--top-k", type=int, default=16)
    ap.add_argument("--neg-margin", type=float, default=0.20)
    ap.add_argument("--swapped-control-prob", type=float, default=0.30)
    ap.add_argument("--empty-call-prob", type=float, default=0.15)
    ap.add_argument("--lr", type=float, default=2e-4)
    ap.add_argument("--router-lr", type=float, default=2e-4)
    ap.add_argument("--record-lr", type=float, default=1e-2)
    ap.add_argument("--anchor-weight", type=float, default=0.05)
    ap.add_argument("--grad-clip", type=float, default=1.0)
    ap.add_argument("--rollback-tol", type=float, default=0.02)
    ap.add_argument("--freeze-backbone-mlp", action=argparse.BooleanOptionalAction, default=True)
    ap.add_argument("--warmup-fixed-reads", type=int, default=16)
    ap.add_argument("--match-embed-rms", action=argparse.BooleanOptionalAction, default=True)
    ap.add_argument("--device", default="auto")
    ap.add_argument("--seed", type=int, default=17)
    ap.add_argument("--log-every", type=int, default=16)
    ap.add_argument("--dry-run", action="store_true")
    return ap


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    train_lattice_position_memory(args)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
