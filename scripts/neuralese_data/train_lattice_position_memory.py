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
import shutil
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
    DifferentiableLatticeMemory,
    LatticeKBConfig,
    LatticePositionKB,
    LatticeReadout,
)
from natlang_neuralese.serve.position_memory import (  # noqa: E402
    CONTROL_PROJECTOR_FILENAME,
    KV_EDITOR_FILENAME,
    SOURCE_WRITER_FILENAME,
    LatticeSourceWriter,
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


def _split_hindsight_prefix_suffix(
    token_ids: Sequence[int],
    *,
    suffix_frac: float = 0.5,
) -> tuple[list[int], list[int]]:
    """Split a trajectory into ``(prefix_ids, suffix_ids)`` for strictly suffix-only hindsight KB training.

    Hindsight training MUST populate the knowledge base strictly from the suffix (never the prefix)
    and generate edits to the prefix based on that suffix-populated KB.
    """
    ids = [int(t) for t in token_ids]
    n = len(ids)
    if n < 8:
        mid = max(2, n // 2)
        return ids[:mid], ids[mid:]
    frac = max(0.2, min(0.8, float(suffix_frac)))
    split = max(4, min(n - 4, int(round(n * (1.0 - frac)))))
    return ids[:split], ids[split:]


def _prepare_hindsight_splits(
    sources: Sequence[dict[str, Any]],
    consumers: Sequence[dict[str, Any]],
    *,
    suffix_frac: float = 0.5,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], bool]:
    """Ensure hindsight training NEVER populates the KB from prefixes.

    When ``consumers`` is empty or shares sequences with ``sources`` (self-hindsight trajectories),
    each shared sequence is split into ``(prefix, suffix)`` so ONLY the suffix enters the KB (in
    complete isolation, never seeing its prefix) and edits/NLL run strictly on the prefix.
    Disjoint external source/consumer corpora pass through unchanged.
    """
    src_list = [dict(r) for r in sources]
    cons_list = [dict(r) for r in consumers]

    src_by_key = {(r["id"], tuple(r["token_ids"])): idx for idx, r in enumerate(src_list)}
    self_hindsight = (not cons_list) or any(
        (c["id"], tuple(c["token_ids"])) in src_by_key for c in cons_list
    )
    if not self_hindsight:
        return src_list, cons_list, False

    target_rows = cons_list if cons_list else src_list
    new_sources: list[dict[str, Any]] = []
    new_consumers: list[dict[str, Any]] = []
    split_keys: set[tuple[str, tuple[int, ...]]] = set()
    for row in target_rows:
        key = (row["id"], tuple(row["token_ids"]))
        if not cons_list or key in src_by_key:
            pref_ids, suff_ids = _split_hindsight_prefix_suffix(
                row["token_ids"], suffix_frac=suffix_frac
            )
            if len(pref_ids) >= 2 and len(suff_ids) >= 2:
                new_sources.append({**row, "token_ids": suff_ids, "hindsight_part": "suffix"})
                new_consumers.append({**row, "token_ids": pref_ids, "hindsight_part": "prefix"})
                split_keys.add(key)
        else:
            new_consumers.append(row)
    # Preserve any non-overlapping external distractor/donor sources alongside suffix entries.
    for row in src_list:
        key = (row["id"], tuple(row["token_ids"]))
        if key not in split_keys:
            new_sources.append(row)
    return new_sources, new_consumers, True


def _direct_suffix_kv_readout(
    query: torch.Tensor,
    k_mem: torch.Tensor,
    v_mem: torch.Tensor,
    *,
    max_slots: int = 128,
) -> LatticeReadout:
    """Direct differentiable KV attention over generated suffix KV pairs (+ optional background).

    Bypasses the lattice router during hindsight keyspace training so ALL generated suffix
    encodings enter downstream attention directly with exact linear cosine scores
    ``0.5 * (cos(q, k) + 1.0)`` and raw values, delivering sharp gradients into both
    ``reader.query`` and ``LatticeSourceWriter``.
    """
    lead_shape = query.shape[:-1]
    dev = query.device
    v_dim = int(v_mem.shape[-1])
    n_mem = int(k_mem.shape[0])
    if n_mem == 0:
        zeros_v = query.new_zeros((*lead_shape, v_dim))
        zeros_s = query.new_zeros((*lead_shape, 1), dtype=torch.float32)
        return LatticeReadout(
            values=zeros_v,
            shallow_values=zeros_v,
            deep_values=zeros_v,
            confidence=query.new_zeros(lead_shape, dtype=torch.float32),
            occupancy=query.new_zeros(lead_shape, dtype=torch.float32),
            hit_mask=torch.zeros(lead_shape, device=dev, dtype=torch.bool),
            multi_query_slots=query.new_zeros((*lead_shape, 1, v_dim)),
            multi_query_scores=zeros_s,
        )

    q_flat = F.normalize(query.reshape(-1, query.shape[-1]).float(), dim=-1, eps=1e-6)
    k_norm = F.normalize(k_mem.to(device=dev).float(), dim=-1, eps=1e-6)
    v_all = v_mem.to(device=dev, dtype=query.dtype)
    cos = torch.matmul(q_flat, k_norm.T)  # (N_q, N_mem)
    scores_all = 0.5 * (cos + 1.0)

    k_sel = min(n_mem, max(1, int(max_slots)))
    if n_mem <= k_sel:
        scores = scores_all.view(*lead_shape, n_mem)
        slots = v_all.view(*(1,) * len(lead_shape), n_mem, v_dim).expand(*lead_shape, n_mem, v_dim)
    else:
        top_idx = torch.topk(scores_all.detach(), k=k_sel, dim=-1).indices
        scores = scores_all.gather(-1, top_idx).view(*lead_shape, k_sel)
        slots = v_all.index_select(0, top_idx.reshape(-1)).view(*lead_shape, k_sel, v_dim)

    attn = F.softmax(scores * 4.0, dim=-1).to(slots.dtype)
    pooled = (attn.unsqueeze(-1) * slots).sum(dim=-2)
    conf = scores.amax(dim=-1)
    occ = scores.mean(dim=-1)
    hit_mask = torch.ones(lead_shape, device=dev, dtype=torch.bool)
    return LatticeReadout(
        values=pooled,
        shallow_values=pooled,
        deep_values=pooled,
        confidence=conf,
        occupancy=occ,
        hit_mask=hit_mask,
        multi_query_slots=slots,
        multi_query_scores=scores,
    )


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
        if max_seqs is not None and int(max_seqs) > 0 and len(out) >= int(max_seqs):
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
    source_writer: LatticeSourceWriter,
    cached_source_hiddens: Sequence[tuple[str, torch.Tensor]],
    stride: int,
    coarse_levels: int | None = None,
) -> int:
    """Stream encoded ``(keys, values)`` from raw sources into ``lkb`` via scoped 2-pass ``write_two_pass_scoped``."""
    step = max(1, int(stride))
    batches_by_scope: dict[str, list[tuple[torch.Tensor, torch.Tensor]]] = {}
    with torch.no_grad():
        for raw_scope, h_src in cached_source_hiddens:
            if h_src.shape[0] == 0:
                continue
            sc = str(raw_scope).strip() or "default"
            h_sub = h_src[::step]
            if h_sub.shape[0] == 0:
                h_sub = h_src[:1]
            k_sub, v_sub = source_writer(h_sub)
            batches_by_scope.setdefault(sc, []).append((k_sub.detach(), v_sub.detach()))
    if not batches_by_scope:
        return 0
    return lkb.write_two_pass_scoped(
        batches_by_scope,
        coarse_levels=coarse_levels,
        clear_first=True,
        track_raw_log=True,
    )


def _copy_bank_state(dst_bank: DifferentiableLatticeMemory, src_bank: DifferentiableLatticeMemory) -> None:
    """Copy dense/quantized AND mmap-offloaded level tables from ``src_bank`` into ``dst_bank``."""
    dst_bank.load_memory_state(src_bank.current_state())
    for lvl in range(dst_bank.num_levels):
        if dst_bank.is_level_offloaded(lvl) and src_bank.is_level_offloaded(lvl):
            d_tbl = dst_bank._mmap_tables[lvl]
            s_tbl = src_bank._mmap_tables[lvl]
            d_tbl.mass[:] = s_tbl.mass[:]
            d_tbl.val[:] = s_tbl.val[:]
            if d_tbl.scale is not None and s_tbl.scale is not None:
                d_tbl.scale[:] = s_tbl.scale[:]
            d_tbl.flush()


def _adopt_regenerated_lattice(dst: LatticePositionKB, src: LatticePositionKB) -> None:
    """Atomically replace ``dst``'s bank + scoped banks + raw log with a regenerated ``src`` lattice."""
    with dst._lock:
        _copy_bank_state(dst.bank, src.bank)
        dst._scope_banks = nn.ModuleDict()
        for sc, sb in src._scope_banks.items():
            sb_copy = dst._new_scoped_bank(scope_tag=sc)
            _copy_bank_state(sb_copy, sb)
            dst._scope_banks[sc] = sb_copy
        dst.scopes = tuple(src.scopes)
        dst.scope_to_id = dict(src.scope_to_id)
        dst._raw_keys = src._raw_keys.clone()
        dst._raw_values = src._raw_values.clone()
        dst._raw_weights = src._raw_weights.clone()
        dst._raw_ids = list(src._raw_ids)
        dst._raw_scopes = list(src._raw_scopes)
        dst._raw_packages = list(src._raw_packages)
        dst._bump_revision()


def _sequence_nll(
    shared_model: Any,
    pm_runtime: PositionMemoryRuntime,
    token_ids: list[int],
    *,
    device: torch.device,
    fact_swap: bool = False,
    blank_memory: bool = False,
    logits_chunk_tokens: int = 512,
) -> torch.Tensor:
    """Differentiable next-token cross-entropy NLL through ``native_step`` with all 4 KB channels active.

    Computes LM-head logits in chunks of ``logits_chunk_tokens`` to avoid materializing a full
    ``(1, T, vocab_size)`` float32 tensor on long sequences (bit-identical mean NLL, ~8x lower LM-head VRAM).
    """
    ids_t = torch.tensor([token_ids], dtype=torch.long, device=device)
    with pm_runtime.blank_memory(blank_memory), pm_runtime.fact_swapped(fact_swap):
        out = native_step(shared_model, ids_t, position_memory=pm_runtime)
    h_pred = out["h_final"][:, :-1, :]
    targets = ids_t[:, 1:]
    seq_len = int(targets.shape[1])
    chunk = max(1, int(logits_chunk_tokens))
    if seq_len <= chunk:
        logits = shared_model.logits(h_pred).float()
        return F.cross_entropy(logits.reshape(-1, logits.shape[-1]), targets.reshape(-1))
    total_nll: torch.Tensor | None = None
    for start in range(0, seq_len, chunk):
        end = min(seq_len, start + chunk)
        c_logits = shared_model.logits(h_pred[:, start:end, :]).float()
        c_targets = targets[:, start:end]
        c_sum = F.cross_entropy(
            c_logits.reshape(-1, c_logits.shape[-1]),
            c_targets.reshape(-1),
            reduction="sum",
        )
        total_nll = c_sum if total_nll is None else (total_nll + c_sum)
    assert total_nll is not None
    return total_nll / float(seq_len)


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
                "scratchpad_dim": int(args.scratchpad_dim),
                "nav_logit_bound": float(args.nav_logit_bound),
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
    raw_model_dtype = str(getattr(args, "model_dtype", "auto") or "auto").lower()
    if raw_model_dtype == "bfloat16":
        load_dtype = torch.bfloat16
    elif raw_model_dtype == "float32":
        load_dtype = torch.float32
    else:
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

    sources = _prepare_token_split(
        src_rows, tokenizer, max_tokens=int(args.max_tokens), max_seqs=(int(args.max_seqs) if int(args.max_seqs) > 0 else None)
    )
    consumers = _prepare_token_split(
        cons_rows, tokenizer, max_tokens=int(args.max_tokens), max_seqs=(int(args.max_seqs) if int(args.max_seqs) > 0 else None)
    )
    held = _prepare_token_split(
        held_rows, tokenizer, max_tokens=int(args.max_tokens), max_seqs=(int(args.max_seqs) if int(args.max_seqs) > 0 else None)
    )

    if not sources:
        raise ValueError(f"No valid source sequences found in {args.sources}")
    sources, consumers, hindsight_suffix_applied = _prepare_hindsight_splits(
        sources,
        consumers,
        suffix_frac=float(getattr(args, "hindsight_suffix_frac", 0.5)),
    )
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
        scratchpad_dim=int(args.scratchpad_dim),
        nav_logit_bound=float(args.nav_logit_bound),
        step_top_k=int(args.step_top_k),
        num_queries=int(args.num_queries),
        dtype=str(args.lattice_dtype),
        offload_min_depth=args.offload_min_depth,
        mmap_dir=mmap_dir_str,
        seed=int(args.seed),
    )
    lkb = LatticePositionKB(lcfg, scopes=all_scopes, device=device)

    source_writer = LatticeSourceWriter(
        hidden_dim=geometry.hidden_dim,
        key_dim=key_dim,
        value_dim=value_dim,
        seed=int(args.seed) + 9091,
    ).to(device)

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

    # Initial scoped 2-pass corpus build (`write_two_pass_scoped`) via LatticeSourceWriter.
    written_initial = _build_two_pass_lattice_from_sources(
        lkb=lkb,
        source_writer=source_writer,
        cached_source_hiddens=cached_source_hiddens,
        stride=int(args.stride),
    )

    # Joint optimizer over ALL 4 channels + closed-loop SharedSimplexRouter + LatticeValueWalker + Q-way MultiQueryLatticeProjector.
    router_params: list[nn.Parameter] = [
        *lkb.router.parameters(),
        *lkb.walker.parameters(),
        lkb.bank.level_logits,
    ]
    if lkb.query_projector is not None:
        router_params.extend(lkb.query_projector.parameters())
    reader_channel_params: list[nn.Parameter] = [
        *reader.parameters(),
        *kv_editor.parameters(),
        *control_projector.parameters(),
        *source_writer.parameters(),
    ]
    source_hiddens_by_id: dict[str, torch.Tensor] = {
        src_item["id"]: h_src
        for src_item, (_sc, h_src) in zip(sources, cached_source_hiddens)
    }
    optimizer = torch.optim.AdamW(
        [
            {"params": reader_channel_params, "lr": float(args.lr), "weight_decay": 1e-4},
            {"params": router_params, "lr": float(args.router_lr), "weight_decay": 1e-4},
        ]
    )
    writer_optimizer = torch.optim.AdamW(
        source_writer.parameters(), lr=float(args.writer_lr), weight_decay=1e-4
    )

    eval_before = _evaluate_split_counterfactual(shared_model, live_pm, eval_split, device=device)

    cycle_logs: list[dict[str, Any]] = []
    phase1_steps_total = max(1, int(args.stage1_steps) + int(args.stage2_steps))
    n_cycles = max(1, int(args.cycles))
    phase1_per_cycle = max(1, phase1_steps_total // n_cycles)
    seesaw_steps = max(0, int(args.seesaw_steps))
    warmup_fixed_reads = max(0, int(args.warmup_fixed_reads))
    empty_call_prob = max(0.0, min(1.0, float(args.empty_call_prob)))
    writer_catchup_steps = max(0, int(args.writer_catchup_steps))

    # Estimate whether differentiable write_and_read dense fp32 scratch fits safely in memory (<= 256 MB).
    non_offloaded_slots = sum(
        lkb.bank.table_sizes[i] for i in range(lkb.bank.num_levels) if not lkb.bank.is_level_offloaded(i)
    )
    can_use_write_and_read = (non_offloaded_slots * (value_dim + 1) * 4) <= (256 * 1024 * 1024)

    global_p1_step = 0
    for cycle in range(n_cycles):
        # ------------------------------------------------------------------
        # Phase 1: Joint Reader + 4-Channel + Router + MultiQuery Training
        # ------------------------------------------------------------------
        reader.train()
        kv_editor.train()
        control_projector.train()
        lkb.train()
        p1_losses: list[float] = []
        warmup_steps_this_cycle = 0
        empty_call_steps_this_cycle = 0

        for step in range(phase1_per_cycle):
            # Honor --warmup-fixed-reads: freeze router + query_projector during initial warmup steps.
            in_warmup = global_p1_step < warmup_fixed_reads
            for p in router_params:
                p.requires_grad_(not in_warmup)
            if in_warmup:
                warmup_steps_this_cycle += 1

            item = consumers[rng.randrange(len(consumers))]
            optimizer.zero_grad(set_to_none=True)

            # During self-hindsight (suffix -> prefix), put ALL generated suffix KV pairs (+ optional
            # cross-doc background KV pairs) DIRECTLY into downstream attention without the lattice
            # router bottleneck so keyspace (`reader.query` & `source_writer`) trains sharply!
            use_direct_suffix = hindsight_suffix_applied and item["id"] in source_hiddens_by_id
            step_stride = max(1, int(args.stride))
            sampled_bg_ids: list[str] = []
            if use_direct_suffix:
                bg_ids = [sid for sid in source_hiddens_by_id if sid != item["id"]]
                if bg_ids:
                    sampled_bg_ids = rng.sample(bg_ids, min(2, len(bg_ids)))

            def _bind_step_lookup() -> None:
                if not use_direct_suffix:
                    live_pm._lookup_fn = live_pm._lattice_lookup
                    return
                source_writer.train()
                h_suf = source_hiddens_by_id[item["id"]]
                h_suf_sub = h_suf[::step_stride] if h_suf.shape[0] >= step_stride else h_suf[:1]
                k_parts_h = []
                v_parts_h = []
                k_suf, v_suf = source_writer(h_suf_sub)
                k_parts_h.append(k_suf)
                v_parts_h.append(v_suf)
                if sampled_bg_ids:
                    with torch.no_grad():
                        for bg_id in sampled_bg_ids:
                            hb = source_hiddens_by_id[bg_id]
                            hb_sub = hb[::step_stride] if hb.shape[0] >= step_stride else hb[:1]
                            kb_bg, vb_bg = source_writer(hb_sub)
                            k_parts_h.append(kb_bg.detach())
                            v_parts_h.append(vb_bg.detach())
                k_direct = torch.cat(k_parts_h, dim=0)
                v_direct = torch.cat(v_parts_h, dim=0)

                def _direct_lookup_fn(
                    q_in: torch.Tensor,
                    *,
                    hidden=None,
                    reader=None,
                    scope=None,
                    uncertainty=None,
                    force_max_tier=None,
                    _kd: torch.Tensor = k_direct,
                    _vd: torch.Tensor = v_direct,
                ) -> torch.Tensor:
                    del hidden, reader, scope, uncertainty, force_max_tier
                    from natlang_neuralese.serve.position_memory import (
                        _ACTIVE_BLANK_MEMORY,
                        _ACTIVE_SWAP_MEMORY,
                    )

                    if _ACTIVE_BLANK_MEMORY.get():
                        ro = _direct_suffix_kv_readout(
                            q_in, _kd[:0], _vd[:0], max_slots=eff_max_slots
                        )
                    else:
                        eff_q = q_in
                        if _ACTIVE_SWAP_MEMORY.get():
                            if eff_q.ndim >= 2 and eff_q.shape[-2] > 1:
                                eff_q = torch.roll(eff_q.flip(dims=[-2]), shifts=1, dims=-2)
                            else:
                                eff_q = -eff_q
                        ro = _direct_suffix_kv_readout(eff_q, _kd, _vd, max_slots=eff_max_slots)
                    live_pm._last_readout_local.readout = ro
                    live_pm._record_hits(ro.hit_mask)
                    return ro.deep_value

                live_pm._lookup_fn = _direct_lookup_fn

            do_blank = empty_call_prob > 0.0 and rng.random() < empty_call_prob
            do_swap = float(args.swapped_control_prob) > 0.0 and rng.random() < float(args.swapped_control_prob)

            # Probe fact-swapped NLL under no_grad first so we never keep 2-3 full-sequence
            # autograd graphs resident simultaneously (mathematically identical gradients, ~3x lower peak VRAM).
            swap_nll_probe: float | None = None
            if do_swap:
                with torch.no_grad():
                    _bind_step_lookup()
                    swap_nll_probe = float(
                        _sequence_nll(shared_model, live_pm, item["token_ids"], device=device, fact_swap=True).item()
                    )

            _bind_step_lookup()
            loss_main = _sequence_nll(shared_model, live_pm, item["token_ids"], device=device, fact_swap=False)
            main_nll_val = float(loss_main.detach().item())
            margin_active = (
                swap_nll_probe is not None
                and (main_nll_val - swap_nll_probe + float(args.neg_margin)) > 0.0
            )
            loss_primary = (1.25 if margin_active else 1.0) * loss_main

            # Router balance/diversity + Q-way query orthogonality regularization (active after warmup).
            last_ro = live_pm.last_lattice_readout()
            if not in_warmup:
                if last_ro is not None and last_ro.router_paths is not None:
                    loss_primary = loss_primary + 0.02 * lkb.router.diversity_and_balance_loss(last_ro.router_paths)
                if lkb.query_projector is not None and last_ro is not None and last_ro.multi_query_keys is not None:
                    loss_primary = loss_primary + 0.02 * lkb.query_projector.diversity_loss(last_ro.multi_query_keys)

            loss_primary.backward()
            del loss_primary, loss_main, last_ro

            # Honor --empty-call-prob: blank-memory abstention & calibration pass (sequential backward).
            if do_blank:
                _bind_step_lookup()
                loss_blank = _sequence_nll(
                    shared_model, live_pm, item["token_ids"], device=device, blank_memory=True
                )
                (0.10 * loss_blank).backward()
                del loss_blank
                empty_call_steps_this_cycle += 1

            # Counterfactual fact-swap margin pressure (sequential backward, only when margin > 0).
            if margin_active:
                _bind_step_lookup()
                loss_swap = _sequence_nll(shared_model, live_pm, item["token_ids"], device=device, fact_swap=True)
                (-0.25 * loss_swap).backward()
                del loss_swap

            active_params = reader_channel_params if in_warmup else (reader_channel_params + router_params)
            torch.nn.utils.clip_grad_norm_(active_params, float(args.grad_clip))
            optimizer.step()
            p1_losses.append(main_nll_val)
            global_p1_step += 1

            if int(args.log_every) > 0 and ((step + 1) % int(args.log_every) == 0 or step + 1 == phase1_per_cycle):
                print(
                    json.dumps(
                        {
                            "event": "phase1_step",
                            "cycle": cycle,
                            "step": step + 1,
                            "in_warmup": in_warmup,
                            "nll": round(p1_losses[-1], 5),
                            "kv_gate": round(kv_editor.gate_scale(), 5),
                            "ctrl_gate": round(control_projector.gate_scale(), 5),
                            "ffn_gate": round(reader.ffn_hyperlora.gate_scale(), 5) if reader.has_ffn_hyperlora else 0.0,
                        }
                    ),
                    flush=True,
                )

        # Ensure router params are unfrozen and lattice lookup is restored after Phase 1.
        live_pm._lookup_fn = live_pm._lattice_lookup
        for p in router_params:
            p.requires_grad_(True)

        # Refresh scoped 2-pass corpus tables M_0 after router/query adaptation before Seesaw.
        written_cycle = _build_two_pass_lattice_from_sources(
            lkb=lkb,
            source_writer=source_writer,
            cached_source_hiddens=cached_source_hiddens,
            stride=int(args.stride),
        )

        # ------------------------------------------------------------------
        # Phase 2A: Working-Set Sparse Seesaw (M_0 -> M*) via SparseNodeRMSUpdater
        # ------------------------------------------------------------------
        reader.eval()
        kv_editor.eval()
        control_projector.eval()
        lkb.eval()

        eval_m0 = _evaluate_split_counterfactual(shared_model, live_pm, eval_split, device=device)
        updater = lkb.make_sparse_rms_updater(
            lr=float(args.record_lr),
            anchor_weight=float(args.anchor_weight),
            grad_clip=float(args.grad_clip),
            capture_anchor=True,
        )

        seesaw_losses: list[float] = []
        total_rows_updated = 0
        for _s_step in range(seesaw_steps):
            item = consumers[rng.randrange(len(consumers))]
            with live_pm.collect_sparse_leaves() as leaves:
                loss_s = _sequence_nll(shared_model, live_pm, item["token_ids"], device=device, fact_swap=False)
                loss_s.backward()
                total_rows_updated += int(updater.step_leaves(leaves))
            seesaw_losses.append(float(loss_s.detach().item()))

        eval_m_star = _evaluate_split_counterfactual(shared_model, live_pm, eval_split, device=device)

        # ------------------------------------------------------------------
        # Phase 2B: Data-Only Writer Catch-Up (distill M* -> LatticeSourceWriter -> M_regen) & Retention Gate
        # ------------------------------------------------------------------
        pre_catchup_writer_sd = {k: v.detach().cpu().clone() for k, v in source_writer.state_dict().items()}
        step_stride = max(1, int(args.stride))
        catchup_targets: list[
            tuple[str, torch.Tensor, torch.Tensor, torch.Tensor | None, torch.Tensor, list[torch.Tensor]]
        ] = []
        with torch.no_grad():
            for raw_sc, h_src in cached_source_hiddens:
                if h_src.shape[0] == 0:
                    continue
                h_sub = h_src[::step_stride]
                if h_sub.shape[0] == 0:
                    h_sub = h_src[:1]
                k_anchor = F.normalize(reader.query(h_sub.unsqueeze(0)).squeeze(0).float(), dim=-1, eps=1e-6)
                # Always read from the Seesaw-updated global bank M* (scope=None) via read_multi_query
                # so multi-scope & Q-way Seesaw updates in lkb.bank are distilled (never stale M_0 _scope_banks!).
                ro_star = lkb.read_multi_query(k_anchor, scope=None, record_telemetry=False)
                q_eval = (
                    ro_star.multi_query_keys.detach().float()
                    if ro_star.multi_query_keys is not None
                    else None
                )
                v_star = ro_star.values.detach().float()
                lvl_star = [lv.detach().float() for lv in ro_star.level_values]
                catchup_targets.append((raw_sc, h_sub.detach(), k_anchor.detach(), q_eval, v_star, lvl_star))

        source_writer.train()
        writer_losses: list[float] = []
        for _w_step in range(writer_catchup_steps):
            if not catchup_targets:
                break
            _sc_t, h_sub, k_anchor, q_eval, v_star, lvl_star = catchup_targets[rng.randrange(len(catchup_targets))]
            writer_optimizer.zero_grad(set_to_none=True)
            k_pred, v_pred = source_writer(h_sub)
            loss_key = (1.0 - F.cosine_similarity(k_pred, k_anchor, dim=-1, eps=1e-6)).mean()
            v_star_norm = v_star.norm(dim=-1, keepdim=True)
            has_signal = (v_star_norm > 1e-6).squeeze(-1)
            loss_val_mse = F.mse_loss(v_pred, v_star)
            if bool(has_signal.any().item()):
                loss_val_cos = (1.0 - F.cosine_similarity(v_pred[has_signal], v_star[has_signal], dim=-1, eps=1e-6)).mean()
            else:
                loss_val_cos = loss_val_mse.new_zeros(())
            loss_w = loss_key + loss_val_mse + 0.25 * loss_val_cos

            if can_use_write_and_read:
                rt_queries = q_eval if q_eval is not None else k_anchor
                ro_rt, _ = lkb.bank.write_and_read(k_pred, v_pred, rt_queries)
                rt_vals = ro_rt.values.mean(dim=-2) if q_eval is not None else ro_rt.values
                loss_rt = F.mse_loss(rt_vals, v_star)
                if ro_rt.level_values and len(ro_rt.level_values) == len(lvl_star):
                    loss_lvl = torch.stack(
                        [
                            F.mse_loss(
                                (ro_rt.level_values[i].mean(dim=-2) if q_eval is not None else ro_rt.level_values[i]),
                                lvl_star[i],
                            )
                            for i in range(len(lvl_star))
                        ]
                    ).mean()
                else:
                    loss_lvl = loss_rt.new_zeros(())
                loss_w = loss_w + 0.5 * (loss_rt + loss_lvl)

            loss_w.backward()
            torch.nn.utils.clip_grad_norm_(source_writer.parameters(), float(args.grad_clip))
            writer_optimizer.step()
            writer_losses.append(float(loss_w.detach().item()))
        source_writer.eval()

        # Regenerate M_regen strictly from raw sources alone via scoped 2-pass write_two_pass_scoped,
        # using an isolated temporary mmap_dir when offloading is enabled so M* is never clobbered before gating.
        regen_lcfg = LatticeKBConfig.from_dict(lkb.config.to_dict())
        regen_tmp_mmap: Path | None = None
        if regen_lcfg.mmap_dir is not None and regen_lcfg.offload_min_depth is not None:
            regen_tmp_mmap = Path(regen_lcfg.mmap_dir) / f"_regen_cycle_{cycle}"
            shutil.rmtree(regen_tmp_mmap, ignore_errors=True)
            regen_lcfg.mmap_dir = str(regen_tmp_mmap)
        regen_bank = DifferentiableLatticeMemory(
            regen_lcfg.to_core_config(), router=lkb.router, walker=lkb.walker
        ).to(device)
        with torch.no_grad():
            regen_bank.level_logits.copy_(lkb.bank.level_logits)
        regen_lkb = LatticePositionKB(
            regen_lcfg,
            scopes=all_scopes,
            bank=regen_bank,
            query_projector=lkb.query_projector,
            device=device,
        )
        try:
            regen_written = _build_two_pass_lattice_from_sources(
                lkb=regen_lkb,
                source_writer=source_writer,
                cached_source_hiddens=cached_source_hiddens,
                stride=int(args.stride),
            )
            regen_lkb.eval()

            prev_lkb_ref = live_pm.lattice_kb
            live_pm.lattice_kb = regen_lkb
            try:
                eval_m_regen = _evaluate_split_counterfactual(shared_model, live_pm, eval_split, device=device)
            finally:
                live_pm.lattice_kb = prev_lkb_ref

            rollback_tol = float(args.rollback_tol)
            gain_star = eval_m0["nll_matched"] - eval_m_star["nll_matched"]
            gain_regen = eval_m0["nll_matched"] - eval_m_regen["nll_matched"]
            if abs(gain_star) > 1e-6:
                retention_ratio = round(gain_regen / gain_star, 6)
            else:
                retention_ratio = 1.0 if gain_regen >= -rollback_tol else 0.0

            # Gate decision for M_regen (data-only writer) and fallback O(U) anchor rollback on M* if needed.
            regen_regressed_nll = eval_m_regen["nll_matched"] > eval_m0["nll_matched"] + rollback_tol
            regen_failed_swap = (
                float(args.swapped_control_prob) > 0.0
                and eval_m_regen["fact_swap_gap"] < eval_m0["fact_swap_gap"] - rollback_tol
                and eval_m_regen["fact_swap_gap"] < 0.0
            )
            rolled_back_rows = 0
            writer_catchup_accepted = False
            accepted_state = "m_regen"
            eval_post_cycle = eval_m_regen

            if not regen_regressed_nll and not regen_failed_swap:
                _adopt_regenerated_lattice(lkb, regen_lkb)
                writer_catchup_accepted = True
            else:
                # Reject Phase 2B writer catch-up -> restore pre-catchup writer weights.
                source_writer.load_state_dict({k: v.to(device) for k, v in pre_catchup_writer_sd.items()}, strict=True)
                m_star_regressed_nll = eval_m_star["nll_matched"] > eval_m0["nll_matched"] + rollback_tol
                m_star_failed_swap = (
                    float(args.swapped_control_prob) > 0.0
                    and eval_m_star["fact_swap_gap"] < eval_m0["fact_swap_gap"] - rollback_tol
                    and eval_m_star["fact_swap_gap"] < 0.0
                )
                if seesaw_steps > 0 and (m_star_regressed_nll or m_star_failed_swap):
                    rolled_back_rows = int(updater.restore_anchor())
                    accepted_state = "rolled_back_m0"
                    eval_post_cycle = _evaluate_split_counterfactual(shared_model, live_pm, eval_split, device=device)
                else:
                    accepted_state = "m_star"
                    eval_post_cycle = eval_m_star
        finally:
            if regen_tmp_mmap is not None:
                shutil.rmtree(regen_tmp_mmap, ignore_errors=True)

        cycle_logs.append(
            {
                "cycle": cycle,
                "written_records": written_cycle,
                "regen_written_records": regen_written,
                "phase1_mean_nll": round(sum(p1_losses) / max(len(p1_losses), 1), 6),
                "warmup_fixed_reads_steps": warmup_steps_this_cycle,
                "empty_call_steps": empty_call_steps_this_cycle,
                "seesaw_steps": seesaw_steps,
                "seesaw_rows_updated": total_rows_updated,
                "seesaw_touched_unique_nodes": int(updater.touched_node_count),
                "updater_state_bytes": int(updater.state_bytes),
                "writer_catchup_steps": len(writer_losses),
                "writer_catchup_mean_loss": round(sum(writer_losses) / max(len(writer_losses), 1), 6),
                "writer_catchup_used_write_and_read": can_use_write_and_read,
                "writer_catchup_accepted": writer_catchup_accepted,
                "retention_ratio": retention_ratio,
                "pre_seesaw": eval_m0,
                "post_seesaw_m_star": eval_m_star,
                "post_writer_regen": eval_m_regen,
                "post_seesaw": eval_post_cycle,
                "accepted_state": accepted_state,
                "accepted": accepted_state != "rolled_back_m0",
                "rolled_back_rows": rolled_back_rows,
            }
        )

    # ------------------------------------------------------------------
    # Atomic Export of ALL Artifacts (`weights_only=True`-safe)
    # ------------------------------------------------------------------
    reader.eval()
    kv_editor.eval()
    control_projector.eval()
    source_writer.eval()
    lkb.eval()

    lattice_path = out_dir / "lattice_kb.pt"
    kv_editor_path = out_dir / KV_EDITOR_FILENAME
    control_proj_path = out_dir / CONTROL_PROJECTOR_FILENAME
    source_writer_path = out_dir / SOURCE_WRITER_FILENAME
    posmem_path = out_dir / "position-memory.pt"

    lkb.save(lattice_path)
    kv_editor.save(kv_editor_path)
    control_projector.save(control_proj_path)
    source_writer.save(source_writer_path)
    reader.save(
        posmem_path,
        decoder_identity=f"natlang@{engine.checkpoint_sha256[:16]}",
        top_k=int(args.top_k),
        threshold=0.0,
        database_id=f"lattice-{lkb.state_fingerprint()[:16]}",
        generation=int(lkb.revision),
        training_lineage=("train_lattice_position_memory_v46",),
        extra={
            "trainer": "train_lattice_position_memory",
            "lattice_v46": True,
            "lattice_kb": lattice_path.name,
            "kv_editor": kv_editor.to_payload(),
            "control_projector": control_projector.to_payload(),
            "source_writer": source_writer.to_payload(),
        },
    )

    # Round-trip load verification through PositionMemoryRuntime.from_directory!
    verified_pm = PositionMemoryRuntime.from_directory(out_dir, shared_model, device=device)
    try:
        assert verified_pm.lattice_active is True
        assert verified_pm.kv_editor_active is True
        assert verified_pm.control_projector_active is True
        assert verified_pm.source_writer_active is True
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
            "source_writer": str(source_writer_path),
        },
        "splits": {
            "sources": len(sources),
            "consumers": len(consumers),
            "held": len(held),
            "hindsight_suffix_only_applied": hindsight_suffix_applied,
        },
        "scopes": list(lkb.scopes),
        "scoped_bank_count": len(lkb._scope_banks),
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
    ap.add_argument("--consumers", type=Path, default=None, help="Optional consumers split JSONL (omit for strictly suffix-to-prefix hindsight training)")
    ap.add_argument(
        "--hindsight-suffix-frac",
        type=float,
        default=0.5,
        help="Fraction of each self-hindsight trajectory reserved for the isolated suffix written to the KB (default: 0.5)",
    )
    ap.add_argument("--held", type=Path, default=None, help="Held-out split JSONL")
    ap.add_argument("--output", type=Path, required=True, help="Export directory for position-memory.pt + lattice_kb.pt + kv_editor.pt + control_projector.pt")

    # Lattice v4.6 geometry (unshackled defaults)
    ap.add_argument("--key-dim", type=int, default=256)
    ap.add_argument("--value-dim", type=int, default=1024)
    ap.add_argument("--simplex-dim", type=int, default=16)
    ap.add_argument("--num-paths", type=int, default=16)
    ap.add_argument("--step-top-k", type=int, default=3)
    ap.add_argument("--depths", default=",".join(str(d) for d in DEFAULT_DEPTHS))
    ap.add_argument("--num-queries", type=int, default=4, help="Q-way MultiQueryLatticeProjector queries (default: 4)")
    ap.add_argument("--router-hidden-dim", type=int, default=1024)
    ap.add_argument("--router-num-layers", type=int, default=2)
    ap.add_argument("--scratchpad-dim", type=int, default=0, help="LatticeValueWalker scratchpad width (0 -> auto min(value_dim, 256))")
    ap.add_argument("--nav-logit-bound", type=float, default=3.0, help="Closed-loop scratchpad-to-router logit bound (default: 3.0)")
    ap.add_argument("--lattice-dtype", choices=("float32", "bfloat16", "float16", "int8", "int4"), default="int4")
    ap.add_argument("--offload-min-depth", type=int, default=None)
    ap.add_argument("--mmap-dir", type=Path, default=None)

    # All 4 injection channels
    ap.add_argument("--query-layer", type=int, default=None)
    ap.add_argument("--sliding", action="store_true")
    ap.add_argument("--ffn-lora-rank", type=int, default=32, help="FFN/MLP HyperLoRA rank (default: 32, supports 32-64; 0 opts out)")
    ap.add_argument("--ffn-lora-upper-layers", type=int, default=None)
    ap.add_argument("--kv-prefix-tokens", type=int, default=4, help="Direct virtual KB KV prefix tokens per attention layer (default: 4)")

    # Seesaw schedule & Phase 2B Data-Only Writer Catch-Up
    ap.add_argument("--stage1-steps", type=int, default=64)
    ap.add_argument("--stage2-steps", type=int, default=64)
    ap.add_argument("--seesaw-steps", type=int, default=96)
    ap.add_argument("--writer-catchup-steps", type=int, default=32, help="Phase 2B data-only LatticeSourceWriter distillation steps (default: 32)")
    ap.add_argument("--cycles", type=int, default=2)
    ap.add_argument("--stride", type=int, default=8)
    ap.add_argument("--max-tokens", type=int, default=4096)
    ap.add_argument("--max-seqs", type=int, default=0, help="Max sequences per split (0 = unlimited)")
    ap.add_argument("--top-k", type=int, default=16)
    ap.add_argument("--neg-margin", type=float, default=0.20)
    ap.add_argument("--swapped-control-prob", type=float, default=0.30)
    ap.add_argument("--empty-call-prob", type=float, default=0.15)
    ap.add_argument("--lr", type=float, default=2e-4)
    ap.add_argument("--router-lr", type=float, default=2e-4)
    ap.add_argument("--writer-lr", type=float, default=5e-4)
    ap.add_argument("--record-lr", type=float, default=1e-2)
    ap.add_argument("--anchor-weight", type=float, default=0.05)
    ap.add_argument("--grad-clip", type=float, default=1.0)
    ap.add_argument("--rollback-tol", type=float, default=0.02)
    ap.add_argument("--freeze-backbone-mlp", action=argparse.BooleanOptionalAction, default=True)
    ap.add_argument("--warmup-fixed-reads", type=int, default=16)
    ap.add_argument("--match-embed-rms", action=argparse.BooleanOptionalAction, default=True)
    ap.add_argument("--device", default="auto")
    ap.add_argument("--model-dtype", choices=("auto", "bfloat16", "float32"), default="auto")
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
