"""Thin NatLang serving adapter over standalone ``werg/lattice-memory`` v4.4.

Delegates 100% of core Shared-Parameter Multi-Path Graded Lattice Memory math to
``lattice_memory`` (exact contiguous dense algebraic-ranked parameter tables in
fp32/bf16/fp16/int8/packed int4, tiered disk-backed mmap offloading with zero-weight
Kuhn vertex skip for 1B -> 100B+ deep layers, state-conditioned residual curved-walk
``SharedSimplexRouter``, ``MultiQueryLatticeProjector`` Q-way specialized facet queries,
2-pass O(N) streaming corpus builds ``write_two_pass``, ``SparseNodeRMSUpdater``,
rich ``K = L + P`` / ``Q * (L + P)`` multi-slot neighborhood retrieval, analytical
dyadic pushdown merging + optional zero-init ``ResidualLatticeMerger``) while preserving
NatLang serving invariants:
- Monotonic ``_revision``, ``state_fingerprint()``, and ``kb_generation_token()``.
- Strict per-scope isolation (zero cross-scope and unscoped-delta leakage).
- Exact ``0 -> 0`` blank-memory abstention + staleness decay.
- Real ``delete`` / ``unlearn`` backed by lossless raw KV log + frozen-router single-pass rebuild.
- ``compute_sqlite_kb_fingerprint`` & ``is_lattice_stale_for_sqlite`` live freshness validation.
- Shallow/deep value split + full cumulative value + rich ``K = L + P`` / ``Q * (L + P)`` slots for
  ``PositionMemoryFFNHyperLoRA``, ``PositionMemoryKVEditor``, and ``PositionMemoryControlProjector``.
- Atomic concurrent ``weights_only=True`` save/load (``shared_graded_lattice_v4``).
"""
from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
import hashlib
import os
from pathlib import Path
import sqlite3
import threading
from typing import Any
import uuid

import numpy as np
import torch
from torch import nn
import torch.nn.functional as F

from lattice_memory.compression import (
    LatticeFootprint,
    PruningReport,
    SparseDeltaLattice,
    SparseLevelData,
    apply_sparse_delta as apply_core_sparse_delta,
    compute_lattice_footprint,
    extract_sparse_delta as extract_core_sparse_delta,
    load_compressed_lattice,
    prune_lattice_by_energy,
    save_compressed_lattice,
    subtract_sparse_delta as subtract_core_sparse_delta,
)
from lattice_memory.core import (
    DEFAULT_CONSECUTIVE_DEPTHS,
    LATTICE_V4_SCHEMA,
    DifferentiableLatticeMemory,
    LatticeConfig as CoreLatticeConfig,
    LatticeMemoryState,
    LatticeReadout as CoreLatticeReadout,
    LatticeValueWalker,
    LayeredLatticeBank,
    MultiOrderLatticeBank,
    MultiQueryLatticeProjector,
    SharedSimplexRouter,
    SparseNodeRMSUpdater,
    build_binomial_table,
    combinatorial_rank,
    combinatorial_unrank,
    dequantize_int4_rows,
    kuhn_barycentric_triangulate,
    kuhn_rank_and_weights_level,
    level_cardinality,
    promote_delta_into,
    quantize_int4_rows,
)
from lattice_memory.merger import (
    MergeDiagnostics,
    ResidualLatticeMerger,
    calibrate_merged_lattice,
    merge_many,
    merge_mass_weighted,
    merge_memories,
)
from lattice_memory.schema import RetrievedBank

kuhn_triangulate = kuhn_barycentric_triangulate
LATTICE_SCHEMA_V4 = LATTICE_V4_SCHEMA
LATTICE_DELTA_SCHEMA = "shared_graded_lattice_delta_v4"
LATTICE_KB_FILENAMES = ("lattice-kb.pt", "lattice_kb.pt", "lattice-memory.pt")
LATTICE_KB_DIRNAME = "lattice_kb"
DEFAULT_DEPTHS: tuple[int, ...] = DEFAULT_CONSECUTIVE_DEPTHS
_GLOBAL_SCOPE_TOKENS = ("*", "all")
_WRITE_CHUNK_SIZE = 512


# ---------------------------------------------------------------------------
# Helpers: scope normalization, atomic persistence, fingerprints
# ---------------------------------------------------------------------------


def _split_scope_items(scope: str | Sequence[str] | None) -> list[str]:
    if scope is None:
        return []
    if isinstance(scope, str):
        return [part.strip() for part in scope.split(",") if part.strip()]
    return [str(part).strip() for part in scope if str(part).strip()]


def _norm_scopes(scope: str | Sequence[str] | None) -> tuple[str, ...] | None:
    """Normalize a query scope filter: ``None`` means unscoped / wildcard."""
    raw = _split_scope_items(scope)
    if not raw or any(s in _GLOBAL_SCOPE_TOKENS for s in raw):
        return None
    return tuple(dict.fromkeys(raw))


def _norm_delta_scopes(scope: str | Sequence[str] | None) -> tuple[str, ...]:
    """Normalize a delta's scopes: ``()`` unscoped, ``('*',)`` global, else concrete tuple."""
    raw = _split_scope_items(scope)
    if not raw:
        return ()
    if any(s in _GLOBAL_SCOPE_TOKENS for s in raw):
        return ("*",)
    return tuple(dict.fromkeys(raw))


def _delta_matches_query(delta_scopes: tuple[str, ...], query_scopes: tuple[str, ...] | None) -> bool:
    """Strict isolation: unscoped deltas never leak into concrete scoped queries."""
    if query_scopes is None:
        return True
    if delta_scopes == ("*",):
        return True
    if not delta_scopes:
        return False
    return bool(set(delta_scopes).intersection(query_scopes))


def _atomic_save(payload: Mapping[str, Any], path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.parent / f".{path.name}.tmp.{os.getpid()}.{threading.get_ident()}.{uuid.uuid4().hex}"
    try:
        with open(tmp, "wb") as fh:
            torch.save(payload, fh)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, path)
    except BaseException:
        try:
            tmp.unlink(missing_ok=True)
        except OSError:
            pass
        raise
    return path


def _tensor_bytes(t: torch.Tensor) -> bytes:
    if t.numel() == 0:
        return b""
    return t.detach().cpu().contiguous().view(torch.uint8).numpy().tobytes()


def router_fingerprint(router: SharedSimplexRouter) -> str:
    h = hashlib.sha256()
    for name, tensor in sorted(router.state_dict().items()):
        arr = tensor.detach().cpu().float()
        h.update(name.encode("utf-8") + str(tuple(arr.shape)).encode("utf-8") + _tensor_bytes(arr))
    return h.hexdigest()


def _write_chunked(
    mem: DifferentiableLatticeMemory,
    keys: torch.Tensor,
    values: torch.Tensor,
    *,
    weights: torch.Tensor | None = None,
    apply_decay: bool = False,
    chunk_size: int | None = None,
) -> None:
    n = int(keys.shape[0])
    if n == 0:
        return
    dev = mem.level_logits.device
    if chunk_size is None:
        bytes_per_row = max(1, mem.config.num_paths * mem.config.simplex_dim * mem.config.value_dim * 4)
        eff_chunk = max(64, (256 * 1024 * 1024) // bytes_per_row)
    else:
        eff_chunk = int(chunk_size)
    if n <= eff_chunk:
        w = None if weights is None else weights.to(dev)
        mem.write(keys.to(dev), values.to(dev), weights=w, apply_decay=apply_decay)
        return
    for start in range(0, n, eff_chunk):
        stop = min(start + eff_chunk, n)
        w = None if weights is None else weights[start:stop].to(dev)
        mem.write(keys[start:stop].to(dev), values[start:stop].to(dev), weights=w, apply_decay=apply_decay)


# ---------------------------------------------------------------------------
# Config & Readout
# ---------------------------------------------------------------------------


@dataclass
class LatticeKBConfig:
    """NatLang serving configuration over ``lattice_memory.LatticeConfig`` (v4.5)."""

    key_dim: int = 128
    value_dim: int = 1024
    simplex_dim: int = 16
    num_paths: int = 8
    dyadic_depths: tuple[int, ...] = DEFAULT_DEPTHS
    alpha: float = 0.05
    level_decays: tuple[float, ...] | None = None
    router_hidden_dim: int = 512
    router_num_layers: int = 2
    router_temp: float = 0.5
    step_top_k: int = 2
    scratchpad_dim: int = 0  # 0 -> min(value_dim, 256)
    walker_ffn_mult: float = 2.0
    nav_logit_bound: float = 3.0
    num_node_facets: int = 4
    level_value_dims: tuple[int, ...] | None = None
    freeze_nav_levels: int = 0
    early_exit_threshold: float = 0.0
    num_queries: int = 1  # Q=1 default for backward compat; set Q=4 for multi-query Q*(L+P) retrieval
    dtype: str = "bfloat16"  # "float32" | "bfloat16" | "float16" | "int8" | "int4"
    offload_min_depth: int | None = None
    mmap_dir: str | None = None
    min_hit_confidence: float = 1e-4
    seed: int = 0

    def __post_init__(self) -> None:
        self.key_dim = int(self.key_dim)
        self.value_dim = int(self.value_dim)
        self.simplex_dim = int(self.simplex_dim)
        self.num_paths = int(self.num_paths)
        self.dyadic_depths = tuple(sorted(set(int(d) for d in self.dyadic_depths)))
        self.alpha = float(self.alpha)
        self.router_hidden_dim = int(self.router_hidden_dim)
        self.router_num_layers = max(1, int(self.router_num_layers))
        self.router_temp = float(self.router_temp)
        self.step_top_k = int(self.step_top_k)
        self.scratchpad_dim = max(0, int(self.scratchpad_dim))
        self.walker_ffn_mult = max(0.5, float(self.walker_ffn_mult))
        self.nav_logit_bound = max(0.0, float(self.nav_logit_bound))
        self.num_node_facets = max(0, int(self.num_node_facets))
        if self.level_value_dims is not None:
            self.level_value_dims = tuple(int(x) for x in self.level_value_dims)
        self.freeze_nav_levels = max(0, int(self.freeze_nav_levels))
        self.early_exit_threshold = max(0.0, float(self.early_exit_threshold))
        self.num_queries = max(1, int(self.num_queries))
        self.dtype = str(self.dtype)
        self.offload_min_depth = None if self.offload_min_depth is None else int(self.offload_min_depth)
        self.mmap_dir = None if self.mmap_dir is None else str(self.mmap_dir)
        self.min_hit_confidence = float(self.min_hit_confidence)
        self.seed = int(self.seed)
        if self.level_decays is not None:
            self.level_decays = tuple(float(x) for x in self.level_decays)

    @property
    def resolved_scratchpad_dim(self) -> int:
        return self.scratchpad_dim if self.scratchpad_dim > 0 else min(max(self.value_dim // 2, 32), 256)

    @classmethod
    def v44_multi_query(
        cls,
        *,
        key_dim: int = 256,
        value_dim: int = 2048,
        num_queries: int = 4,
        num_paths: int = 16,
        step_top_k: int = 3,
        router_hidden_dim: int = 1024,
        router_num_layers: int = 2,
        scratchpad_dim: int = 0,
        walker_ffn_mult: float = 2.0,
        nav_logit_bound: float = 3.0,
        dyadic_depths: tuple[int, ...] = DEFAULT_DEPTHS,
        dtype: str = "int4",
        offload_min_depth: int | None = None,
        mmap_dir: str | None = None,
        seed: int = 0,
    ) -> LatticeKBConfig:
        """Recommended 10B-100B+ multi-query preset (256D keys, Q=4, P=16, step_top_k=3, v4.5 neural walker)."""
        return cls(
            key_dim=key_dim,
            value_dim=value_dim,
            num_queries=num_queries,
            num_paths=num_paths,
            step_top_k=step_top_k,
            router_hidden_dim=router_hidden_dim,
            router_num_layers=router_num_layers,
            scratchpad_dim=scratchpad_dim,
            walker_ffn_mult=walker_ffn_mult,
            nav_logit_bound=nav_logit_bound,
            dyadic_depths=dyadic_depths,
            dtype=dtype,
            offload_min_depth=offload_min_depth,
            mmap_dir=mmap_dir,
            seed=seed,
        )

    @property
    def is_int4(self) -> bool:
        return self.dtype.lower() == "int4"

    def is_offloaded(self, depth: int) -> bool:
        return (
            self.offload_min_depth is not None
            and self.mmap_dir is not None
            and int(depth) >= self.offload_min_depth
        )

    def to_core_config(self) -> CoreLatticeConfig:
        return CoreLatticeConfig(
            key_dim=self.key_dim,
            value_dim=self.value_dim,
            simplex_dim=self.simplex_dim,
            num_paths=self.num_paths,
            dyadic_depths=self.dyadic_depths,
            alpha=self.alpha,
            level_decays=self.level_decays,
            router_hidden_dim=self.router_hidden_dim,
            router_num_layers=self.router_num_layers,
            router_temp=self.router_temp,
            step_top_k=self.step_top_k,
            scratchpad_dim=self.scratchpad_dim,
            walker_ffn_mult=self.walker_ffn_mult,
            nav_logit_bound=self.nav_logit_bound,
            num_node_facets=self.num_node_facets,
            level_value_dims=self.level_value_dims,
            freeze_nav_levels=self.freeze_nav_levels,
            early_exit_threshold=self.early_exit_threshold,
            dtype=self.dtype,
            offload_min_depth=self.offload_min_depth,
            mmap_dir=self.mmap_dir,
            seed=self.seed,
        )

    def to_dict(self) -> dict[str, Any]:
        return {
            "key_dim": self.key_dim,
            "value_dim": self.value_dim,
            "simplex_dim": self.simplex_dim,
            "num_paths": self.num_paths,
            "dyadic_depths": list(self.dyadic_depths),
            "alpha": self.alpha,
            "level_decays": None if self.level_decays is None else list(self.level_decays),
            "router_hidden_dim": self.router_hidden_dim,
            "router_num_layers": self.router_num_layers,
            "router_temp": self.router_temp,
            "step_top_k": self.step_top_k,
            "scratchpad_dim": self.scratchpad_dim,
            "walker_ffn_mult": self.walker_ffn_mult,
            "nav_logit_bound": self.nav_logit_bound,
            "num_node_facets": self.num_node_facets,
            "level_value_dims": None if self.level_value_dims is None else list(self.level_value_dims),
            "freeze_nav_levels": self.freeze_nav_levels,
            "early_exit_threshold": self.early_exit_threshold,
            "num_queries": self.num_queries,
            "dtype": self.dtype,
            "offload_min_depth": self.offload_min_depth,
            "mmap_dir": self.mmap_dir,
            "min_hit_confidence": self.min_hit_confidence,
            "seed": self.seed,
        }

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> LatticeKBConfig:
        d = dict(data)
        if "depths" in d and "dyadic_depths" not in d:
            d["dyadic_depths"] = d.pop("depths")
        if "dyadic_depths" in d and d["dyadic_depths"] is not None:
            d["dyadic_depths"] = tuple(int(x) for x in d["dyadic_depths"])
        if "level_decays" in d and d["level_decays"] is not None:
            d["level_decays"] = tuple(float(x) for x in d["level_decays"])
        if "level_value_dims" in d and d["level_value_dims"] is not None:
            d["level_value_dims"] = tuple(int(x) for x in d["level_value_dims"])
        valid = set(cls.__dataclass_fields__.keys())
        return cls(**{k: v for k, v in d.items() if k in valid})


LatticeConfig = LatticeKBConfig


@dataclass
class LatticeReadout:
    """NatLang serving readout wrapping ``lattice_memory.LatticeReadout`` (v4.4) with ``K = L + P`` or ``Q * (L + P)`` rich slots."""

    values: torch.Tensor
    shallow_values: torch.Tensor
    deep_values: torch.Tensor
    confidence: torch.Tensor
    occupancy: torch.Tensor
    hit_mask: torch.Tensor
    level_values: list[torch.Tensor] = field(default_factory=list)
    path_values: torch.Tensor | None = None
    level_confidences: torch.Tensor | None = None
    path_confidences: torch.Tensor | None = None
    router_paths: torch.Tensor | None = None
    multi_query_slots: torch.Tensor | None = None  # (..., Q * (L + P), value_dim) when Q > 1
    multi_query_scores: torch.Tensor | None = None  # (..., Q * (L + P)) when Q > 1
    multi_query_keys: torch.Tensor | None = None  # (..., Q, key_dim) when Q > 1
    scratchpad: torch.Tensor | None = None
    core_readout: CoreLatticeReadout | None = None

    @property
    def combined_value(self) -> torch.Tensor:
        return self.values

    @property
    def shallow_value(self) -> torch.Tensor:
        return self.shallow_values

    @property
    def deep_value(self) -> torch.Tensor:
        """Full cumulative multi-scale value (drives residual edits & PositionMemoryFFNHyperLoRA)."""
        return self.values

    def rich_slots(self) -> tuple[torch.Tensor, torch.Tensor]:
        """Return ``(slots [..., K_eff, value_dim], scores [..., K_eff])`` where ``K_eff = Q * (L + P)`` (or ``L + P``)."""
        if self.multi_query_slots is not None and self.multi_query_scores is not None:
            return self.multi_query_slots, self.multi_query_scores
        parts_v: list[torch.Tensor] = []
        parts_c: list[torch.Tensor] = []
        if self.level_values:
            parts_v.append(torch.stack(self.level_values, dim=-2))  # (..., L, value_dim)
            if self.level_confidences is not None:
                parts_c.append(self.level_confidences)
            else:
                parts_c.append(
                    self.confidence.unsqueeze(-1).expand(*self.confidence.shape, len(self.level_values))
                )
        if self.path_values is not None:
            parts_v.append(self.path_values)  # (..., P, value_dim)
            if self.path_confidences is not None:
                parts_c.append(self.path_confidences)
            else:
                parts_c.append(
                    self.confidence.unsqueeze(-1).expand(*self.confidence.shape, self.path_values.shape[-2])
                )
        if not parts_v:
            return self.values.unsqueeze(-2), self.confidence.unsqueeze(-1)
        return torch.cat(parts_v, dim=-2), torch.cat(parts_c, dim=-1)


def _empty_readout(
    query: torch.Tensor, value_dim: int, *, num_levels: int = 0, num_paths: int = 0
) -> LatticeReadout:
    lead = query.shape[:-1]
    out_dt = query.dtype if query.is_floating_point() else torch.float32
    zeros_v = torch.zeros((*lead, value_dim), device=query.device, dtype=out_dt)
    zeros_s = torch.zeros(lead, device=query.device, dtype=torch.float32)
    lvl_vals = [torch.zeros((*lead, value_dim), device=query.device, dtype=out_dt) for _ in range(num_levels)]
    lvl_confs = (
        torch.zeros((*lead, num_levels), device=query.device, dtype=torch.float32) if num_levels > 0 else None
    )
    path_vals = (
        torch.zeros((*lead, num_paths, value_dim), device=query.device, dtype=out_dt) if num_paths > 0 else None
    )
    path_confs = (
        torch.zeros((*lead, num_paths), device=query.device, dtype=torch.float32) if num_paths > 0 else None
    )
    return LatticeReadout(
        values=zeros_v,
        shallow_values=zeros_v.clone(),
        deep_values=zeros_v.clone(),
        confidence=zeros_s,
        occupancy=zeros_s.clone(),
        hit_mask=torch.zeros(lead, device=query.device, dtype=torch.bool),
        level_values=lvl_vals,
        path_values=path_vals,
        level_confidences=lvl_confs,
        path_confidences=path_confs,
    )


def _wrap_readout(core_ro: CoreLatticeReadout, min_hit_confidence: float) -> LatticeReadout:
    hit = (core_ro.occupancy > 0.0) & (core_ro.confidence >= float(min_hit_confidence))
    hit_u = hit.unsqueeze(-1)
    hit_u2 = hit.unsqueeze(-1).unsqueeze(-1)
    vals = torch.where(hit_u, core_ro.values, torch.zeros_like(core_ro.values))
    sh = torch.where(hit_u, core_ro.shallow_values, torch.zeros_like(core_ro.shallow_values))
    dp = torch.where(hit_u, core_ro.deep_values, torch.zeros_like(core_ro.deep_values))
    lvl_vals = [torch.where(hit_u, lv, torch.zeros_like(lv)) for lv in core_ro.level_values]
    path_vals = (
        None
        if core_ro.path_values is None
        else torch.where(hit_u2, core_ro.path_values, torch.zeros_like(core_ro.path_values))
    )
    lvl_confs = (
        None
        if core_ro.level_confidences is None
        else torch.where(hit_u, core_ro.level_confidences, torch.zeros_like(core_ro.level_confidences))
    )
    path_confs = (
        None
        if core_ro.path_confidences is None
        else torch.where(hit_u, core_ro.path_confidences, torch.zeros_like(core_ro.path_confidences))
    )
    return LatticeReadout(
        values=vals,
        shallow_values=sh,
        deep_values=dp,
        confidence=torch.where(hit, core_ro.confidence, torch.zeros_like(core_ro.confidence)),
        occupancy=torch.where(hit, core_ro.occupancy, torch.zeros_like(core_ro.occupancy)),
        hit_mask=hit,
        level_values=lvl_vals,
        path_values=path_vals,
        level_confidences=lvl_confs,
        path_confidences=path_confs,
        router_paths=core_ro.router_paths,
        scratchpad=core_ro.scratchpad,
        core_readout=core_ro,
    )


def _collapse_multi_query_readout(ro_q: LatticeReadout, multi_q: torch.Tensor) -> LatticeReadout:
    """Collapse a ``(..., Q, ...)`` multi-query readout into one ``LatticeReadout`` preserving all ``Q * (L + P)`` rich slots."""
    lead_shape = multi_q.shape[:-2]
    q_count = int(multi_q.shape[-2])
    slots_q, scores_q = ro_q.rich_slots()  # (..., Q, K, value_dim), (..., Q, K)
    k_per_q = int(slots_q.shape[-2])
    val_dim = int(slots_q.shape[-1])
    mq_slots = slots_q.reshape(*lead_shape, q_count * k_per_q, val_dim)
    mq_scores = scores_q.reshape(*lead_shape, q_count * k_per_q)
    return LatticeReadout(
        values=ro_q.values.mean(dim=-2),
        shallow_values=ro_q.shallow_values.mean(dim=-2),
        deep_values=ro_q.deep_values.mean(dim=-2),
        confidence=ro_q.confidence.amax(dim=-1),
        occupancy=ro_q.occupancy.amax(dim=-1),
        hit_mask=ro_q.hit_mask.any(dim=-1),
        level_values=[lv.mean(dim=-2) for lv in ro_q.level_values],
        path_values=None if ro_q.path_values is None else ro_q.path_values.mean(dim=-3),
        level_confidences=None if ro_q.level_confidences is None else ro_q.level_confidences.amax(dim=-2),
        path_confidences=None if ro_q.path_confidences is None else ro_q.path_confidences.amax(dim=-2),
        router_paths=ro_q.router_paths,
        multi_query_slots=mq_slots,
        multi_query_scores=mq_scores,
        multi_query_keys=multi_q,
        core_readout=ro_q.core_readout,
    )


def _readout_to_retrieved_bank(
    query_keys: torch.Tensor,
    ro: LatticeReadout,
    *,
    depths: tuple[int, ...],
    num_paths: int,
    ngram_order: int = 1,
    mode: str = "rich",
) -> RetrievedBank:
    """Convert a NatLang ``LatticeReadout`` into a ``RetrievedBank`` (``K = L + P`` or ``Q * (L + P)``)."""
    k_norm = F.normalize(query_keys.float(), dim=-1, eps=1e-6).to(query_keys.dtype)
    is_mq = mode == "rich" and ro.multi_query_slots is not None and ro.multi_query_scores is not None
    if is_mq:
        assert ro.multi_query_slots is not None and ro.multi_query_scores is not None
        payloads = ro.multi_query_slots
        scores = ro.multi_query_scores
        k_total = int(payloads.shape[-2])
        q_count = int(ro.multi_query_keys.shape[-2]) if ro.multi_query_keys is not None else 1
        base_k = max(1, k_total // max(1, q_count))
        base_depths: list[float] = []
        if ro.level_values:
            base_depths.extend(float(d) for d in depths[: len(ro.level_values)])
        if ro.path_values is not None:
            base_depths.extend([float(depths[-1])] * int(ro.path_values.shape[-2]))
        if len(base_depths) != base_k:
            base_depths = [float(depths[-1])] * base_k
        depths_vec = torch.tensor(base_depths * q_count, dtype=torch.float32, device=query_keys.device)
        if ro.multi_query_keys is not None:
            mq_norm = F.normalize(ro.multi_query_keys.float(), dim=-1, eps=1e-6).to(query_keys.dtype)
            keys_r = (
                mq_norm.unsqueeze(-2)
                .expand(*mq_norm.shape[:-1], base_k, mq_norm.shape[-1])
                .reshape(*query_keys.shape[:-1], k_total, query_keys.shape[-1])
            )
        else:
            keys_r = k_norm.unsqueeze(-2).expand(*k_norm.shape[:-1], k_total, k_norm.shape[-1])
    elif mode == "rich":
        payloads, scores = ro.rich_slots()
        depths_list: list[float] = []
        if ro.level_values:
            depths_list.extend(float(d) for d in depths[: len(ro.level_values)])
        if ro.path_values is not None:
            depths_list.extend([float(depths[-1])] * int(ro.path_values.shape[-2]))
        if not depths_list:
            depths_list = [float(depths[-1])]
        depths_vec = torch.tensor(depths_list, dtype=torch.float32, device=query_keys.device)
        k_total = int(payloads.shape[-2])
        keys_r = k_norm.unsqueeze(-2).expand(*k_norm.shape[:-1], k_total, k_norm.shape[-1])
    elif mode == "levels" and ro.level_values:
        payloads = torch.stack(ro.level_values, dim=-2)
        scores = (
            ro.level_confidences
            if ro.level_confidences is not None
            else ro.confidence.unsqueeze(-1).expand(*ro.confidence.shape, len(ro.level_values))
        )
        depths_vec = torch.tensor(
            [float(d) for d in depths[: len(ro.level_values)]], dtype=torch.float32, device=query_keys.device
        )
        k_total = int(payloads.shape[-2])
        keys_r = k_norm.unsqueeze(-2).expand(*k_norm.shape[:-1], k_total, k_norm.shape[-1])
    else:
        payloads = ro.values.unsqueeze(-2)
        scores = ro.confidence.unsqueeze(-1)
        depths_vec = torch.tensor([float(depths[-1])], dtype=torch.float32, device=query_keys.device)
        k_total = int(payloads.shape[-2])
        keys_r = k_norm.unsqueeze(-2).expand(*k_norm.shape[:-1], k_total, k_norm.shape[-1])

    valid = scores > 0.0
    slot_depths = depths_vec.view(*([1] * (scores.ndim - 1)), k_total).expand_as(scores)

    if query_keys.ndim == 2:
        keys_r = keys_r.unsqueeze(0)
        scores = scores.unsqueeze(0)
        payloads = payloads.unsqueeze(0)
        valid = valid.unsqueeze(0)
        slot_depths = slot_depths.unsqueeze(0)

    return RetrievedBank(
        keys_r=keys_r,
        scores=scores,
        shared_payloads=payloads,
        valid_mask=valid,
        ngram_order=int(ngram_order),
        slot_depths=slot_depths,
    )


# ---------------------------------------------------------------------------
# Portable Sparse Delta
# ---------------------------------------------------------------------------


@torch.no_grad()
def _extract_bank_sparse(
    target: DifferentiableLatticeMemory,
    base: DifferentiableLatticeMemory | None = None,
    *,
    eps: float = 1e-6,
    quantize: str | None = None,
    metadata: dict[str, Any] | None = None,
) -> SparseDeltaLattice:
    """Safe sparse delta extraction supporting ``int4`` and mmap-offloaded levels."""
    has_offload = any(target.is_level_offloaded(i) for i in range(target.num_levels)) or (
        base is not None and any(base.is_level_offloaded(i) for i in range(base.num_levels))
    )
    eff_quant = quantize if quantize is not None else ("bf16" if target.config.is_int4 else None)
    if not has_offload:
        return extract_core_sparse_delta(target, base, eps=eps, quantize=eff_quant, metadata=metadata)

    levels: list[SparseLevelData] = []
    dev = target.level_logits.device
    for lvl, (d, size) in enumerate(zip(target.depths, target.table_sizes)):
        v_dim_l = target.config.level_value_dim(lvl)
        if target.is_level_offloaded(lvl):
            tbl = target._mmap_tables[lvl]
            nz_np = np.flatnonzero(np.abs(tbl.mass) > eps)
            if nz_np.size > 0:
                idx_t = torch.from_numpy(nz_np.astype(np.int64)).to(dev)
                m_act, v_act = tbl.gather(idx_t, dev)
            else:
                idx_t = torch.empty(0, dtype=torch.int64, device=dev)
                m_act = torch.empty(0, dtype=torch.float32, device=dev)
                v_act = torch.empty((0, v_dim_l), dtype=torch.float32, device=dev)
            if base is not None and idx_t.numel() > 0:
                if base.is_level_offloaded(lvl):
                    bm, bv = base._mmap_tables[lvl].gather(idx_t, dev)
                else:
                    bm = base.mass_table(lvl)[idx_t].to(dev).float()
                    bv = base.val_sum_fp32(lvl)[idx_t].to(dev)
                m_act = m_act - bm
                v_act = v_act - bv
                keep = (m_act.abs() > eps) | (v_act.abs().amax(dim=-1) > eps)
                idx_t, m_act, v_act = idx_t[keep], m_act[keep], v_act[keep]
        else:
            m = target.mass_table(lvl).float()
            v = target.val_sum_fp32(lvl)
            if base is not None:
                m = m - base.mass_table(lvl).to(m.device).float()
                v = v - base.val_sum_fp32(lvl).to(v.device)
            idx_t = torch.nonzero((m.abs() > eps) | (v.abs().amax(dim=-1) > eps), as_tuple=False).squeeze(-1)
            m_act = m[idx_t]
            v_act = v[idx_t]

        scales: torch.Tensor | None = None
        if eff_quant == "int8":
            if idx_t.numel() > 0:
                x32 = v_act.float()
                max_abs = x32.abs().amax(dim=-1).clamp(min=1e-8)
                scales = (max_abs / 127.0).to(torch.float32)
                v_store = torch.round(x32 / scales.unsqueeze(-1)).clamp(-127.0, 127.0).to(torch.int8)
            else:
                v_store = torch.empty((0, v_dim_l), dtype=torch.int8, device=v_act.device)
                scales = torch.empty((0,), dtype=torch.float32, device=v_act.device)
        elif eff_quant in ("bf16", "bfloat16"):
            v_store = v_act.to(torch.bfloat16)
        elif eff_quant in ("fp16", "float16"):
            v_store = v_act.to(torch.float16)
        else:
            v_store = v_act.to(torch.float32)
        levels.append(
            SparseLevelData(
                depth=d,
                table_size=size,
                indices=idx_t.clone(),
                masses=m_act.clone(),
                val_sums=v_store.clone(),
                val_scales=scales,
            )
        )
    return SparseDeltaLattice(config=target.config, levels=tuple(levels), metadata=metadata)


@torch.no_grad()
def _apply_bank_sparse(
    target: DifferentiableLatticeMemory, delta: SparseDeltaLattice, *, scale: float = 1.0
) -> DifferentiableLatticeMemory:
    """O(active_slots) sparse delta application supporting fp32/bf16/fp16/int8/int4 and mmap-offloaded levels."""
    from lattice_memory.core import _quantize_int8_rows

    dev = target.level_logits.device
    scale_f = float(scale)
    for lvl, sp in enumerate(delta.levels):
        if sp.indices.numel() == 0:
            continue
        v_dim = target.config.level_value_dim(lvl)
        idx = sp.indices.to(dev)
        dm = sp.masses.to(dev).float() * scale_f
        dv = sp.dequantized_val_sums(torch.float32).to(dev) * scale_f
        if target.is_level_offloaded(lvl):
            target._mmap_tables[lvl].scatter_update(idx, dm, dv, decay=1.0)
            continue
        m_tbl = target.mass_table(lvl)
        v_tbl = target.val_sum_table(lvl)
        sc_tbl = target.val_scale_table(lvl)
        old_m = m_tbl[idx].float()
        raw_v = v_tbl[idx]
        if target.config.is_int4 and sc_tbl is not None:
            old_v = dequantize_int4_rows(raw_v, sc_tbl[idx], v_dim)
        elif target.config.is_int8 and sc_tbl is not None:
            old_v = raw_v.float() * sc_tbl[idx].float().unsqueeze(-1)
        else:
            old_v = raw_v.float()
        new_m = (old_m + dm).clamp(min=0.0)
        new_v = old_v + dv
        m_tbl[idx] = new_m
        if target.config.is_int4:
            q, sc = quantize_int4_rows(new_v)
            v_tbl[idx] = q
            assert sc_tbl is not None
            sc_tbl[idx] = sc
        elif target.config.is_int8:
            q, sc = _quantize_int8_rows(new_v)
            v_tbl[idx] = q
            assert sc_tbl is not None
            sc_tbl[idx] = sc
        else:
            v_tbl[idx] = new_v.to(target.storage_dtype)
    return target


@dataclass
class SparseLatticeDelta:
    """Portable sparse package/session delta backed by ``lattice_memory.SparseDeltaLattice``."""

    delta: SparseDeltaLattice
    router_fp: str
    scopes: tuple[str, ...] = ()
    metadata: dict[str, Any] = field(default_factory=dict)

    @property
    def active_slots(self) -> int:
        return self.delta.active_slots

    def to(self, device: torch.device | str) -> SparseLatticeDelta:
        return SparseLatticeDelta(
            delta=self.delta.to(device),
            router_fp=self.router_fp,
            scopes=self.scopes,
            metadata=dict(self.metadata),
        )

    def fingerprint(self) -> str:
        h = hashlib.sha256()
        h.update(LATTICE_DELTA_SCHEMA.encode("utf-8"))
        h.update(self.router_fp.encode("utf-8"))
        h.update(",".join(self.scopes).encode("utf-8"))
        for lvl in self.delta.levels:
            h.update(f"{lvl.depth}:{lvl.indices.numel()}".encode("utf-8"))
            h.update(_tensor_bytes(lvl.indices))
            h.update(_tensor_bytes(lvl.masses))
            h.update(_tensor_bytes(lvl.val_sums))
            if lvl.val_scales is not None:
                h.update(_tensor_bytes(lvl.val_scales))
        return h.hexdigest()

    def to_memory(self, base_bank: DifferentiableLatticeMemory) -> DifferentiableLatticeMemory:
        cfg = CoreLatticeConfig.from_dict(base_bank.config.to_dict())
        cfg.offload_min_depth = None
        cfg.mmap_dir = None
        mem = DifferentiableLatticeMemory(cfg, router=base_bank.router, walker=base_bank.walker).to(
            device=base_bank.level_logits.device
        )
        with torch.no_grad():
            mem.level_logits.copy_(base_bank.level_logits)
        _apply_bank_sparse(mem, self.delta, scale=1.0)
        return mem.eval()

    def to_payload(self) -> dict[str, Any]:
        return {
            "schema": LATTICE_DELTA_SCHEMA,
            "router_fp": self.router_fp,
            "scopes": list(self.scopes),
            "metadata": dict(self.metadata),
            "delta": self.delta.to_payload(),
        }

    @classmethod
    def from_payload(
        cls, payload: Mapping[str, Any], *, device: torch.device | str | None = None
    ) -> SparseLatticeDelta:
        if payload.get("schema") != LATTICE_DELTA_SCHEMA:
            raise ValueError(f"Unsupported SparseLatticeDelta schema: {payload.get('schema')!r}")
        return cls(
            delta=SparseDeltaLattice.from_payload(payload["delta"], device=device),
            router_fp=str(payload["router_fp"]),
            scopes=_norm_delta_scopes(payload.get("scopes")),
            metadata=dict(payload.get("metadata") or {}),
        )

    def save(self, path: str | Path) -> Path:
        return _atomic_save(self.to_payload(), Path(path))

    @classmethod
    def load(cls, path: str | Path, *, device: torch.device | str | None = None) -> SparseLatticeDelta:
        payload = torch.load(Path(path), map_location="cpu", weights_only=True)
        return cls.from_payload(payload, device=device)


# ---------------------------------------------------------------------------
# Primary NatLang Serving KB
# ---------------------------------------------------------------------------


class LatticePositionKB(nn.Module):
    """NatLang Position-Memory KB over Shared Graded Lattice Memory (v4.4)."""

    def __init__(
        self,
        config: LatticeKBConfig | CoreLatticeConfig,
        *,
        scopes: Sequence[str] = ("default",),
        metadata: Mapping[str, Any] | None = None,
        bank: DifferentiableLatticeMemory | None = None,
        query_projector: MultiQueryLatticeProjector | None = None,
        device: str | torch.device | None = None,
    ) -> None:
        super().__init__()
        if isinstance(config, CoreLatticeConfig):
            config = LatticeKBConfig.from_dict(config.to_dict())
        self.config: LatticeKBConfig = config
        self.bank: DifferentiableLatticeMemory = (
            bank if bank is not None else DifferentiableLatticeMemory(self.config.to_core_config())
        )
        if query_projector is not None:
            self.query_projector: MultiQueryLatticeProjector | None = query_projector
        elif self.config.num_queries > 1:
            self.query_projector = MultiQueryLatticeProjector(
                self.config.key_dim,
                self.config.key_dim,
                num_queries=self.config.num_queries,
                seed=self.config.seed,
            )
        else:
            self.query_projector = None
        self._scope_banks = nn.ModuleDict()
        self.scopes: tuple[str, ...] = tuple(dict.fromkeys(_split_scope_items(scopes) or ["default"]))
        self.scope_to_id: dict[str, int] = {s: i for i, s in enumerate(self.scopes)}
        self.metadata: dict[str, Any] = dict(metadata or {})

        # Lossless CPU raw KV log powering real delete()/unlearn() + frozen-router single-pass rebuild.
        self._raw_keys = torch.empty((0, self.config.key_dim), dtype=torch.float32)
        self._raw_values = torch.empty((0, self.config.value_dim), dtype=torch.float32)
        self._raw_weights = torch.empty((0,), dtype=torch.float32)
        self._raw_ids: list[str] = []
        self._raw_scopes: list[str] = []
        self._raw_packages: list[str] = []

        self._revision: int = 0
        self._total_queries: int = 0
        self._total_hits: int = 0
        self._device_hits_acc: torch.Tensor | None = None
        self._lock = threading.RLock()

        if device is not None:
            self.to(torch.device(device))

    @property
    def router(self) -> SharedSimplexRouter:
        return self.bank.router

    @property
    def walker(self) -> LatticeValueWalker:
        return self.bank.walker

    @property
    def device(self) -> torch.device:
        return self.bank.level_logits.device

    @property
    def num_records(self) -> int:
        return len(self._raw_ids)

    @property
    def revision(self) -> int:
        return self._revision

    def router_fingerprint(self) -> str:
        return router_fingerprint(self.router)

    def _bump_revision(self) -> None:
        self._revision += 1

    def state_fingerprint(self) -> str:
        h = hashlib.sha256()
        h.update(f"{LATTICE_SCHEMA_V4}:rev={self._revision}:n={self.num_records}:q={self.config.num_queries}".encode("utf-8"))
        h.update(self.router_fingerprint().encode("utf-8"))
        for name, tensor in sorted(self.walker.state_dict().items()):
            h.update(name.encode("utf-8") + _tensor_bytes(tensor.detach().cpu().float()))
        if self.query_projector is not None:
            for name, tensor in sorted(self.query_projector.state_dict().items()):
                h.update(name.encode("utf-8") + _tensor_bytes(tensor.detach().cpu().float()))
        for lvl in range(self.bank.num_levels):
            if self.bank.is_level_offloaded(lvl):
                d = self.bank.depths[lvl]
                cnt = self.bank._mmap_tables[lvl].active_count()
                h.update(f"mmap:{d}:{cnt}".encode("utf-8"))
            else:
                h.update(_tensor_bytes(self.bank.mass_table(lvl)))
                h.update(_tensor_bytes(self.bank.val_sum_table(lvl)))
        return h.hexdigest()[:32]

    def kb_generation_token(self) -> str:
        return f"{LATTICE_SCHEMA_V4}:r{self._revision}:{self.num_records}:{self.state_fingerprint()[:16]}"

    def _new_scoped_bank(self, scope_tag: str | None = None) -> DifferentiableLatticeMemory:
        cfg = CoreLatticeConfig.from_dict(self.bank.config.to_dict())
        if cfg.mmap_dir is not None and cfg.offload_min_depth is not None:
            tag = (
                hashlib.sha256(scope_tag.encode("utf-8")).hexdigest()[:16]
                if scope_tag is not None
                else uuid.uuid4().hex[:16]
            )
            cfg.mmap_dir = str(Path(cfg.mmap_dir) / "scoped" / tag)
        sb = DifferentiableLatticeMemory(cfg, router=self.router, walker=self.walker).to(self.device)
        with torch.no_grad():
            sb.level_logits.copy_(self.bank.level_logits)
        return sb.eval()

    def _rebuild_from_raw_log_unlocked(self) -> None:
        """Fast frozen-router single-pass rebuild from surviving raw KV log."""
        self.bank.clear()
        self._scope_banks = nn.ModuleDict()
        n = len(self._raw_ids)
        if n == 0:
            self._bump_revision()
            return

        _write_chunked(self.bank, self._raw_keys, self._raw_values, weights=self._raw_weights)
        unique_scopes = tuple(dict.fromkeys(self._raw_scopes))
        self.scopes = unique_scopes
        self.scope_to_id = {s: i for i, s in enumerate(self.scopes)}
        if len(unique_scopes) > 1:
            for sc in unique_scopes:
                idx = [i for i, s in enumerate(self._raw_scopes) if s == sc]
                sb = self._new_scoped_bank(scope_tag=sc)
                idx_t = torch.tensor(idx, dtype=torch.long)
                _write_chunked(
                    sb,
                    self._raw_keys.index_select(0, idx_t),
                    self._raw_values.index_select(0, idx_t),
                    weights=self._raw_weights.index_select(0, idx_t),
                )
                self._scope_banks[sc] = sb
        self._bump_revision()

    @torch.no_grad()
    def compile_kv_bank(
        self,
        keys: torch.Tensor,
        values: torch.Tensor,
        *,
        record_ids: Sequence[int | str] | None = None,
        scopes_per_record: Sequence[str] | None = None,
        packages: Sequence[str] | None = None,
        weights: torch.Tensor | None = None,
    ) -> None:
        """Compile ``(keys, values)`` into the shared graded lattice in one top-down pass."""
        if keys.ndim != 2 or values.ndim != 2 or keys.shape[0] != values.shape[0]:
            raise ValueError("keys [N, D_k] and values [N, D_v] must be 2D with matching N")
        n = int(keys.shape[0])
        default_sc = self.scopes[0] if self.scopes else "default"
        with self._lock:
            self._raw_keys = keys.detach().cpu().float().clone()
            self._raw_values = values.detach().cpu().float().clone()
            self._raw_weights = (
                torch.ones(n, dtype=torch.float32)
                if weights is None
                else weights.detach().cpu().float().reshape(n).clone()
            )
            self._raw_ids = [str(r) for r in record_ids] if record_ids is not None else [f"rec_{i}" for i in range(n)]
            self._raw_scopes = (
                [str(s) for s in scopes_per_record] if scopes_per_record is not None else [default_sc] * n
            )
            self._raw_packages = [str(p) for p in packages] if packages is not None else [""] * n
            self._rebuild_from_raw_log_unlocked()

    @torch.no_grad()
    def append_kv(
        self,
        keys: torch.Tensor,
        values: torch.Tensor,
        *,
        scopes: str | Sequence[str] | None = None,
        record_ids: Sequence[int | str] | None = None,
        packages: Sequence[str] | None = None,
        weights: torch.Tensor | None = None,
        apply_decay: bool = False,
    ) -> None:
        """Append or upsert records online without mutating the router."""
        if keys.ndim != 2 or values.ndim != 2 or keys.shape[0] != values.shape[0]:
            raise ValueError("keys [N, D_k] and values [N, D_v] must be 2D with matching N")
        n = int(keys.shape[0])
        if n == 0:
            return
        k_cpu = keys.detach().cpu().float()
        v_cpu = values.detach().cpu().float()
        w_cpu = torch.ones(n, dtype=torch.float32) if weights is None else weights.detach().cpu().float().reshape(n)
        default_sc = self.scopes[0] if self.scopes else "default"
        if scopes is None:
            sc_list = [default_sc] * n
        elif isinstance(scopes, str):
            sc_list = [scopes] * n
        else:
            sc_list = [str(s) for s in scopes]
            if len(sc_list) == 1:
                sc_list = sc_list * n
        pkg_list = [str(p) for p in packages] if packages is not None else [""] * n

        with self._lock:
            existing_pos = {rid: i for i, rid in enumerate(self._raw_ids)}
            rids = (
                [str(r) for r in record_ids]
                if record_ids is not None
                else [f"rec_{self.num_records + i}_{self._revision}" for i in range(n)]
            )
            overwrote = False
            add_k, add_v, add_w = [], [], []
            add_ids, add_sc, add_pkg = [], [], []
            for i in range(n):
                rid = rids[i]
                if rid in existing_pos:
                    pos = existing_pos[rid]
                    self._raw_keys[pos] = k_cpu[i]
                    self._raw_values[pos] = v_cpu[i]
                    self._raw_weights[pos] = w_cpu[i]
                    self._raw_scopes[pos] = sc_list[i]
                    self._raw_packages[pos] = pkg_list[i]
                    overwrote = True
                else:
                    existing_pos[rid] = len(self._raw_ids) + len(add_ids)
                    add_k.append(k_cpu[i])
                    add_v.append(v_cpu[i])
                    add_w.append(w_cpu[i])
                    add_ids.append(rid)
                    add_sc.append(sc_list[i])
                    add_pkg.append(pkg_list[i])

            if add_k:
                ak = torch.stack(add_k, dim=0)
                av = torch.stack(add_v, dim=0)
                aw = torch.stack(add_w, dim=0)
                self._raw_keys = torch.cat((self._raw_keys, ak), dim=0) if self._raw_keys.numel() else ak
                self._raw_values = torch.cat((self._raw_values, av), dim=0) if self._raw_values.numel() else av
                self._raw_weights = torch.cat((self._raw_weights, aw), dim=0) if self._raw_weights.numel() else aw
                self._raw_ids.extend(add_ids)
                self._raw_scopes.extend(add_sc)
                self._raw_packages.extend(add_pkg)

            all_scopes = tuple(dict.fromkeys(self._raw_scopes))
            need_rebuild = overwrote or (len(all_scopes) > 1 and len(self._scope_banks) == 0)
            if need_rebuild:
                self._rebuild_from_raw_log_unlocked()
            else:
                self.scopes = all_scopes
                self.scope_to_id = {s: i for i, s in enumerate(self.scopes)}
                if add_k:
                    ak = torch.stack(add_k, dim=0)
                    av = torch.stack(add_v, dim=0)
                    aw = torch.stack(add_w, dim=0)
                    _write_chunked(self.bank, ak, av, weights=aw, apply_decay=apply_decay)
                    if len(all_scopes) > 1:
                        for sc in set(add_sc):
                            if sc not in self._scope_banks:
                                self._scope_banks[sc] = self._new_scoped_bank(scope_tag=sc)
                            idx = [j for j, s in enumerate(add_sc) if s == sc]
                            idx_t = torch.tensor(idx, dtype=torch.long)
                            _write_chunked(
                                self._scope_banks[sc],
                                ak.index_select(0, idx_t),
                                av.index_select(0, idx_t),
                                weights=aw.index_select(0, idx_t),
                                apply_decay=apply_decay,
                            )
                self._bump_revision()

    @torch.no_grad()
    def delete(self, record_ids: Sequence[int | str]) -> int:
        """Permanently purge records by ID via lossless log filtering + frozen-router rebuild."""
        return self.unlearn(record_ids=record_ids)

    @torch.no_grad()
    def unlearn(
        self,
        *,
        scope: str | Sequence[str] | None = None,
        package: str | Sequence[str] | None = None,
        record_ids: Sequence[int | str] | None = None,
    ) -> int:
        """Permanently purge matching records from memory and rebuild tables with the frozen router."""
        del_ids = {str(r) for r in (record_ids or ())}
        del_scopes = set(_split_scope_items(scope))
        del_pkgs = set(_split_scope_items(package))
        if not del_ids and not del_scopes and not del_pkgs:
            return 0
        with self._lock:
            keep_idx: list[int] = []
            removed = 0
            for i in range(len(self._raw_ids)):
                if (
                    self._raw_ids[i] in del_ids
                    or self._raw_scopes[i] in del_scopes
                    or (self._raw_packages[i] and self._raw_packages[i] in del_pkgs)
                ):
                    removed += 1
                else:
                    keep_idx.append(i)
            if removed == 0:
                return 0
            if keep_idx:
                idx_t = torch.tensor(keep_idx, dtype=torch.long)
                self._raw_keys = self._raw_keys.index_select(0, idx_t).clone()
                self._raw_values = self._raw_values.index_select(0, idx_t).clone()
                self._raw_weights = self._raw_weights.index_select(0, idx_t).clone()
                self._raw_ids = [self._raw_ids[i] for i in keep_idx]
                self._raw_scopes = [self._raw_scopes[i] for i in keep_idx]
                self._raw_packages = [self._raw_packages[i] for i in keep_idx]
            else:
                self._raw_keys = torch.empty((0, self.config.key_dim), dtype=torch.float32)
                self._raw_values = torch.empty((0, self.config.value_dim), dtype=torch.float32)
                self._raw_weights = torch.empty((0,), dtype=torch.float32)
                self._raw_ids, self._raw_scopes, self._raw_packages = [], [], []
            self._rebuild_from_raw_log_unlocked()
            return removed

    @torch.no_grad()
    def write_two_pass(
        self,
        batches: Iterable[
            tuple[torch.Tensor, torch.Tensor] | tuple[torch.Tensor, torch.Tensor, torch.Tensor | None]
        ],
        *,
        coarse_levels: int | None = None,
        clear_first: bool = True,
        track_raw_log: bool = False,
        scope: str | None = None,
    ) -> None:
        """2-pass O(N) streaming corpus build eliminating coarse-drift mismatch at 10M+ facts (v4.4)."""
        dev = self.device
        default_sc = scope or (self.scopes[0] if self.scopes else "default")
        materialized = list(batches)
        with self._lock:
            if clear_first:
                self._scope_banks = nn.ModuleDict()
                self._raw_keys = torch.empty((0, self.config.key_dim), dtype=torch.float32)
                self._raw_values = torch.empty((0, self.config.value_dim), dtype=torch.float32)
                self._raw_weights = torch.empty((0,), dtype=torch.float32)
                self._raw_ids, self._raw_scopes, self._raw_packages = [], [], []

            dev_batches: list[tuple[torch.Tensor, torch.Tensor, torch.Tensor | None]] = []
            for item in materialized:
                k, v = item[0], item[1]
                w = item[2] if len(item) > 2 else None
                dev_batches.append((k.to(dev), v.to(dev), None if w is None else w.to(dev)))
                if track_raw_log and k.numel() > 0:
                    n_b = int(k.shape[0])
                    k_cpu = k.detach().cpu().float()
                    v_cpu = v.detach().cpu().float()
                    w_cpu = torch.ones(n_b, dtype=torch.float32) if w is None else w.detach().cpu().float().reshape(n_b)
                    base_idx = len(self._raw_ids)
                    self._raw_keys = torch.cat((self._raw_keys, k_cpu), dim=0) if self._raw_keys.numel() else k_cpu
                    self._raw_values = torch.cat((self._raw_values, v_cpu), dim=0) if self._raw_values.numel() else v_cpu
                    self._raw_weights = torch.cat((self._raw_weights, w_cpu), dim=0) if self._raw_weights.numel() else w_cpu
                    self._raw_ids.extend(f"rec_{base_idx + i}" for i in range(n_b))
                    self._raw_scopes.extend([default_sc] * n_b)
                    self._raw_packages.extend([""] * n_b)

            self.bank.write_two_pass(dev_batches, coarse_levels=coarse_levels, clear_first=clear_first)
            if default_sc not in self.scopes:
                self.scopes = tuple(dict.fromkeys([*self.scopes, default_sc]))
                self.scope_to_id = {s: i for i, s in enumerate(self.scopes)}
            self._bump_revision()

    @torch.no_grad()
    def write_two_pass_scoped(
        self,
        batches_by_scope: Mapping[
            str,
            Sequence[
                tuple[torch.Tensor, torch.Tensor] | tuple[torch.Tensor, torch.Tensor, torch.Tensor | None]
            ],
        ],
        *,
        coarse_levels: int | None = None,
        clear_first: bool = True,
        track_raw_log: bool = False,
    ) -> int:
        """Scoped 2-pass O(N) build populating both the global bank AND per-scope banks when >1 scope exists."""
        dev = self.device
        cleaned: dict[str, list[tuple[torch.Tensor, torch.Tensor, torch.Tensor | None]]] = {}
        all_dev_batches: list[tuple[torch.Tensor, torch.Tensor, torch.Tensor | None]] = []
        total_written = 0

        for raw_sc, items in batches_by_scope.items():
            sc = str(raw_sc).strip() or "default"
            sc_list: list[tuple[torch.Tensor, torch.Tensor, torch.Tensor | None]] = []
            for item in items:
                k, v = item[0], item[1]
                w = item[2] if len(item) > 2 else None
                if k.numel() == 0:
                    continue
                tup = (k.to(dev), v.to(dev), None if w is None else w.to(dev))
                sc_list.append(tup)
                all_dev_batches.append(tup)
                total_written += int(k.shape[0])
            if sc_list:
                cleaned[sc] = sc_list

        with self._lock:
            if clear_first:
                self._scope_banks = nn.ModuleDict()
                self._raw_keys = torch.empty((0, self.config.key_dim), dtype=torch.float32)
                self._raw_values = torch.empty((0, self.config.value_dim), dtype=torch.float32)
                self._raw_weights = torch.empty((0,), dtype=torch.float32)
                self._raw_ids, self._raw_scopes, self._raw_packages = [], [], []

            if not all_dev_batches:
                if clear_first:
                    self.bank.clear()
                    self._bump_revision()
                return 0

            if track_raw_log:
                for sc, sc_list in cleaned.items():
                    for k_dev, v_dev, w_dev in sc_list:
                        n_b = int(k_dev.shape[0])
                        k_cpu = k_dev.detach().cpu().float()
                        v_cpu = v_dev.detach().cpu().float()
                        w_cpu = (
                            torch.ones(n_b, dtype=torch.float32)
                            if w_dev is None
                            else w_dev.detach().cpu().float().reshape(n_b)
                        )
                        base_idx = len(self._raw_ids)
                        self._raw_keys = torch.cat((self._raw_keys, k_cpu), dim=0) if self._raw_keys.numel() else k_cpu
                        self._raw_values = (
                            torch.cat((self._raw_values, v_cpu), dim=0) if self._raw_values.numel() else v_cpu
                        )
                        self._raw_weights = (
                            torch.cat((self._raw_weights, w_cpu), dim=0) if self._raw_weights.numel() else w_cpu
                        )
                        self._raw_ids.extend(f"rec_{base_idx + i}" for i in range(n_b))
                        self._raw_scopes.extend([sc] * n_b)
                        self._raw_packages.extend([""] * n_b)

            self.bank.write_two_pass(all_dev_batches, coarse_levels=coarse_levels, clear_first=clear_first)

            present_scopes = tuple(dict.fromkeys(cleaned.keys()))
            self.scopes = tuple(dict.fromkeys([*present_scopes, *(s for s in self.scopes if not clear_first)]))
            self.scope_to_id = {s: i for i, s in enumerate(self.scopes)}

            if len(cleaned) > 1:
                for sc, sc_list in cleaned.items():
                    if sc in self._scope_banks and not clear_first:
                        sb = self._scope_banks[sc]
                    else:
                        sb = self._new_scoped_bank(scope_tag=sc)
                        self._scope_banks[sc] = sb
                    sb.write_two_pass(sc_list, coarse_levels=coarse_levels, clear_first=clear_first)

            self._bump_revision()
        return total_written

    def make_sparse_rms_updater(
        self,
        *,
        lr: float = 1e-2,
        beta: float = 0.99,
        eps: float = 1e-6,
        weight_decay: float = 0.0,
        anchor_weight: float = 0.0,
        grad_clip: float = 1.0,
        capture_anchor: bool = False,
    ) -> SparseNodeRMSUpdater:
        """Create a ``SparseNodeRMSUpdater`` (4 bytes/node -> 52 MB at 100B params) bound to this KB's bank."""
        return SparseNodeRMSUpdater(
            self.bank,
            lr=lr,
            beta=beta,
            eps=eps,
            weight_decay=weight_decay,
            anchor_weight=anchor_weight,
            grad_clip=grad_clip,
            capture_anchor=capture_anchor,
        )

    @torch.no_grad()
    def apply_staleness_decay(self, decays: Sequence[float] | None = None) -> None:
        with self._lock:
            self.bank.apply_staleness_decay(decays)
            for sb in self._scope_banks.values():
                sb.apply_staleness_decay(decays)
            self._bump_revision()

    def _select_banks_for_scope(self, norm_scopes: tuple[str, ...] | None) -> list[DifferentiableLatticeMemory]:
        if norm_scopes is None:
            return [self.bank]
        if len(self._scope_banks) == 0:
            return [self.bank] if any(s in self.scopes for s in norm_scopes) else []
        return [self._scope_banks[s] for s in norm_scopes if s in self._scope_banks]

    def read(
        self,
        query: torch.Tensor,
        *,
        scope: str | Sequence[str] | None = None,
        record_telemetry: bool = True,
        sparse_leaves: list[tuple[int, torch.Tensor, torch.Tensor]] | None = None,
        **_ignored: Any,
    ) -> LatticeReadout:
        """Read from the shared graded lattice with exact ``0 -> 0`` blank & scope abstention."""
        norm_sc = _norm_scopes(scope)
        with self._lock:
            banks = self._select_banks_for_scope(norm_sc)
            if not banks:
                ro = _empty_readout(
                    query,
                    self.config.value_dim,
                    num_levels=len(self.config.dyadic_depths),
                    num_paths=self.config.num_paths,
                )
            elif len(banks) == 1:
                ro = _wrap_readout(
                    banks[0].read(query, sparse_leaves=sparse_leaves), self.config.min_hit_confidence
                )
            else:
                ros = [
                    _wrap_readout(b.read(query, sparse_leaves=sparse_leaves), self.config.min_hit_confidence)
                    for b in banks
                ]
                vals = torch.stack([r.values for r in ros], dim=0).sum(dim=0)
                sh = torch.stack([r.shallow_values for r in ros], dim=0).sum(dim=0)
                dp = torch.stack([r.deep_values for r in ros], dim=0).sum(dim=0)
                conf = torch.stack([r.confidence for r in ros], dim=0).amax(dim=0)
                occ = torch.stack([r.occupancy for r in ros], dim=0).amax(dim=0)
                hit = torch.stack([r.hit_mask for r in ros], dim=0).any(dim=0)
                n_lvls = len(ros[0].level_values)
                lvl_vals = (
                    [torch.stack([r.level_values[i] for r in ros], dim=0).sum(dim=0) for i in range(n_lvls)]
                    if n_lvls > 0 and all(len(r.level_values) == n_lvls for r in ros)
                    else []
                )
                path_vals = (
                    torch.stack([r.path_values for r in ros], dim=0).sum(dim=0)
                    if all(r.path_values is not None for r in ros)
                    else None
                )
                lvl_confs = (
                    torch.stack([r.level_confidences for r in ros], dim=0).amax(dim=0)
                    if all(r.level_confidences is not None for r in ros)
                    else None
                )
                path_confs = (
                    torch.stack([r.path_confidences for r in ros], dim=0).amax(dim=0)
                    if all(r.path_confidences is not None for r in ros)
                    else None
                )
                ro = LatticeReadout(
                    values=vals,
                    shallow_values=sh,
                    deep_values=dp,
                    confidence=conf,
                    occupancy=occ,
                    hit_mask=hit,
                    level_values=lvl_vals,
                    path_values=path_vals,
                    level_confidences=lvl_confs,
                    path_confidences=path_confs,
                    router_paths=ros[0].router_paths,
                )
            if record_telemetry:
                self._total_queries += int(ro.hit_mask.numel())
                hit_sum = ro.hit_mask.detach().bool().sum(dtype=torch.int64)
                if self._device_hits_acc is None:
                    self._device_hits_acc = hit_sum
                elif self._device_hits_acc.device == hit_sum.device:
                    self._device_hits_acc = self._device_hits_acc + hit_sum
                else:
                    self._total_hits += int(self._device_hits_acc.item())
                    self._device_hits_acc = hit_sum
            return ro

    def read_multi_query(
        self,
        query: torch.Tensor,
        *,
        scope: str | Sequence[str] | None = None,
        record_telemetry: bool = True,
        sparse_leaves: list[tuple[int, torch.Tensor, torch.Tensor]] | None = None,
    ) -> LatticeReadout:
        """Vectorized Q-way multi-query lookup yielding ``Q * (L + P)`` rich slots when ``num_queries > 1``."""
        if self.query_projector is None:
            return self.read(query, scope=scope, record_telemetry=record_telemetry, sparse_leaves=sparse_leaves)
        proj_w = self.query_projector.proj.weight
        q_in = query.to(device=proj_w.device, dtype=proj_w.dtype)
        multi_q = self.query_projector(q_in)  # (..., Q, key_dim)
        if query.is_floating_point() and multi_q.dtype != query.dtype:
            multi_q = multi_q.to(dtype=query.dtype)
        ro_q = self.read(multi_q, scope=scope, record_telemetry=record_telemetry, sparse_leaves=sparse_leaves)
        return _collapse_multi_query_readout(ro_q, multi_q)

    def retrieve_bank(
        self,
        query_keys: torch.Tensor,
        *,
        scope: str | Sequence[str] | None = None,
        ngram_order: int = 1,
        mode: str = "rich",
        record_telemetry: bool = True,
        sparse_leaves: list[tuple[int, torch.Tensor, torch.Tensor]] | None = None,
    ) -> RetrievedBank:
        """Return a ``RetrievedBank`` with rich ``K = L + P`` (or ``Q * (L + P)`` when ``num_queries > 1``) slots."""
        ro = (
            self.read_multi_query(
                query_keys, scope=scope, record_telemetry=record_telemetry, sparse_leaves=sparse_leaves
            )
            if self.query_projector is not None
            else self.read(
                query_keys, scope=scope, record_telemetry=record_telemetry, sparse_leaves=sparse_leaves
            )
        )
        return _readout_to_retrieved_bank(
            query_keys,
            ro,
            depths=self.config.dyadic_depths,
            num_paths=self.config.num_paths,
            ngram_order=ngram_order,
            mode=mode,
        )

    def retrieve_multi_query_bank(
        self,
        multi_queries: torch.Tensor,
        *,
        scope: str | Sequence[str] | None = None,
        ngram_order: int = 1,
        mode: str = "rich",
        record_telemetry: bool = True,
        sparse_leaves: list[tuple[int, torch.Tensor, torch.Tensor]] | None = None,
    ) -> RetrievedBank:
        """Vectorized retrieval over pre-projected ``(..., Q, key_dim)`` queries -> ``Q * (L + P)`` rich slots."""
        if multi_queries.ndim < 3:
            raise ValueError(f"Expected multi_queries shape (..., Q, key_dim), got {tuple(multi_queries.shape)}")
        ro_q = self.read(
            multi_queries, scope=scope, record_telemetry=record_telemetry, sparse_leaves=sparse_leaves
        )
        collapsed = _collapse_multi_query_readout(ro_q, multi_queries)
        return _readout_to_retrieved_bank(
            multi_queries.mean(dim=-2),
            collapsed,
            depths=self.config.dyadic_depths,
            num_paths=self.config.num_paths,
            ngram_order=ngram_order,
            mode=mode,
        )

    def forward(self, query: torch.Tensor, *, scope: str | Sequence[str] | None = None) -> LatticeReadout:
        return self.read(query, scope=scope)

    @torch.no_grad()
    def fit_residual_delta(
        self,
        keys: torch.Tensor,
        values: torch.Tensor,
        *,
        scopes: str | Sequence[str] | None = None,
        weights: torch.Tensor | None = None,
        quantize: str | None = None,
        metadata: Mapping[str, Any] | None = None,
    ) -> SparseLatticeDelta:
        """Fit a non-mutating residual ``SparseLatticeDelta`` on top of this base KB."""
        delta_scopes = _norm_delta_scopes(scopes)
        dev = self.device
        k_dev = keys.to(dev)
        v_dev = values.to(dev).float()
        if delta_scopes and delta_scopes != ("*",) and not any(s in self.scopes for s in delta_scopes):
            residual = v_dev
        else:
            q_scope = None if (not delta_scopes or delta_scopes == ("*",)) else delta_scopes
            base_val = self.read(k_dev, scope=q_scope, record_telemetry=False).values.float()
            residual = v_dev - base_val
        tmp_mem = self._new_scoped_bank()
        _write_chunked(tmp_mem, k_dev, residual, weights=weights)
        sp = _extract_bank_sparse(tmp_mem, quantize=quantize, metadata=dict(metadata or {}))
        return SparseLatticeDelta(
            delta=sp,
            router_fp=self.router_fingerprint(),
            scopes=delta_scopes,
            metadata=dict(metadata or {}),
        )

    @torch.no_grad()
    def prune_by_energy(
        self, *, keep_fraction: float = 0.5, keep_coarsest: bool = True
    ) -> tuple[LatticePositionKB, PruningReport]:
        cloned = self.clone_detached()
        report = prune_lattice_by_energy(
            cloned.bank, keep_fraction=keep_fraction, keep_coarsest=keep_coarsest
        )
        for sb in cloned._scope_banks.values():
            prune_lattice_by_energy(sb, keep_fraction=keep_fraction, keep_coarsest=keep_coarsest)
        cloned._bump_revision()
        return cloned, report

    def clone_detached(self) -> LatticePositionKB:
        qp_copy = None
        if self.query_projector is not None:
            qp_copy = MultiQueryLatticeProjector(
                self.query_projector.in_dim,
                self.query_projector.key_dim,
                num_queries=self.query_projector.num_queries,
                seed=self.config.seed,
            ).to(self.device)
            qp_copy.load_state_dict(self.query_projector.state_dict())
        out = LatticePositionKB(
            LatticeKBConfig.from_dict(self.config.to_dict()),
            scopes=self.scopes,
            metadata=dict(self.metadata),
            bank=self.bank.clone_detached(),
            query_projector=qp_copy,
        )
        for sc, sb in self._scope_banks.items():
            sb_copy = DifferentiableLatticeMemory(out.bank.config, router=out.router, walker=out.walker).to(out.device)
            sb_copy.load_memory_state(sb.current_state())
            with torch.no_grad():
                sb_copy.level_logits.copy_(sb.level_logits)
            out._scope_banks[sc] = sb_copy
        out._raw_keys = self._raw_keys.clone()
        out._raw_values = self._raw_values.clone()
        out._raw_weights = self._raw_weights.clone()
        out._raw_ids = list(self._raw_ids)
        out._raw_scopes = list(self._raw_scopes)
        out._raw_packages = list(self._raw_packages)
        out._revision = self._revision
        return out

    def reset_telemetry(self) -> None:
        with self._lock:
            self._total_queries = 0
            self._total_hits = 0
            self._device_hits_acc = None

    def telemetry(self) -> dict[str, Any]:
        with self._lock:
            if self._device_hits_acc is not None:
                self._total_hits += int(self._device_hits_acc.item())
                self._device_hits_acc = None
            tel = self.bank.telemetry()
            fp = compute_lattice_footprint(self.bank)
            q = self._total_queries
            h = self._total_hits
            return {
                **tel,
                "num_queries": int(self.config.num_queries),
                "multi_query_active": self.query_projector is not None,
                "scopes": list(self.scopes),
                "scoped_banks": len(self._scope_banks),
                "num_records": self.num_records,
                "revision": self._revision,
                "router_fingerprint": self.router_fingerprint(),
                "total_queries": q,
                "total_hits": h,
                "miss_abstention_rate": ((q - h) / q) if q > 0 else 0.0,
                "dense_bytes": fp.dense_bytes,
                "sparse_bytes": fp.sparse_bytes,
                "sparsity": fp.sparsity,
            }

    def to_payload(self, *, quantize: str | None = "bf16") -> dict[str, Any]:
        with self._lock:
            bank_sp = _extract_bank_sparse(self.bank, quantize=quantize).to_payload()
            scope_sp = {
                sc: _extract_bank_sparse(sb, quantize=quantize).to_payload()
                for sc, sb in self._scope_banks.items()
            }
            payload: dict[str, Any] = {
                "schema": LATTICE_SCHEMA_V4,
                "config": self.config.to_dict(),
                "scopes": list(self.scopes),
                "revision": int(self._revision),
                "metadata": dict(self.metadata),
                "router_state_dict": {k: v.detach().cpu() for k, v in self.router.state_dict().items()},
                "walker_state_dict": {k: v.detach().cpu() for k, v in self.walker.state_dict().items()},
                "level_logits": self.bank.level_logits.detach().cpu(),
                "bank_sparse": bank_sp,
                "scope_banks_sparse": scope_sp,
                "raw_log": {
                    "keys": self._raw_keys.detach().cpu(),
                    "values": self._raw_values.detach().cpu(),
                    "weights": self._raw_weights.detach().cpu(),
                    "ids": list(self._raw_ids),
                    "scopes": list(self._raw_scopes),
                    "packages": list(self._raw_packages),
                },
            }
            if self.query_projector is not None:
                payload["query_projector_state_dict"] = {
                    k: v.detach().cpu() for k, v in self.query_projector.state_dict().items()
                }
            return payload

    @classmethod
    def from_payload(
        cls, payload: Mapping[str, Any], *, device: str | torch.device | None = None
    ) -> LatticePositionKB:
        if payload.get("schema") != LATTICE_SCHEMA_V4:
            raise ValueError(f"Unsupported LatticePositionKB schema: {payload.get('schema')!r}")
        cfg = LatticeKBConfig.from_dict(payload["config"])
        kb = cls(
            cfg,
            scopes=tuple(payload.get("scopes") or ("default",)),
            metadata=dict(payload.get("metadata") or {}),
            device=device,
        )
        if "router_state_dict" in payload and payload["router_state_dict"] is not None:
            kb.router.load_state_dict(payload["router_state_dict"], strict=False)
        if "walker_state_dict" in payload and payload["walker_state_dict"] is not None:
            kb.walker.load_state_dict(payload["walker_state_dict"], strict=False)
        if (
            kb.query_projector is not None
            and "query_projector_state_dict" in payload
            and payload["query_projector_state_dict"] is not None
        ):
            kb.query_projector.load_state_dict(payload["query_projector_state_dict"])
        if "level_logits" in payload and payload["level_logits"] is not None:
            with torch.no_grad():
                kb.bank.level_logits.copy_(payload["level_logits"].to(kb.device))
        if "bank_sparse" in payload:
            kb.bank.clear()
            sp = SparseDeltaLattice.from_payload(payload["bank_sparse"], device=kb.device)
            _apply_bank_sparse(kb.bank, sp, scale=1.0)
        elif "levels" in payload:
            kb.bank.clear()
            sp = SparseDeltaLattice.from_payload(dict(payload), device=kb.device)
            _apply_bank_sparse(kb.bank, sp, scale=1.0)
        for sc, sp_dict in (payload.get("scope_banks_sparse") or {}).items():
            sb = kb._new_scoped_bank(scope_tag=str(sc))
            sb.clear()
            _apply_bank_sparse(sb, SparseDeltaLattice.from_payload(sp_dict, device=kb.device), scale=1.0)
            kb._scope_banks[str(sc)] = sb
        rl = payload.get("raw_log")
        if isinstance(rl, Mapping) and isinstance(rl.get("keys"), torch.Tensor):
            kb._raw_keys = rl["keys"].cpu().float().clone()
            kb._raw_values = rl["values"].cpu().float().clone()
            kb._raw_weights = rl["weights"].cpu().float().clone()
            kb._raw_ids = [str(x) for x in rl.get("ids", ())]
            kb._raw_scopes = [str(x) for x in rl.get("scopes", ())]
            kb._raw_packages = [str(x) for x in rl.get("packages", ())]
        kb._revision = int(payload.get("revision", 0))
        return kb.eval()

    def save(self, path: str | Path, *, quantize: str | None = "bf16") -> Path:
        return _atomic_save(self.to_payload(quantize=quantize), Path(path))

    @classmethod
    def load(cls, path: str | Path, *, device: str | torch.device | None = None) -> LatticePositionKB:
        p = Path(path)
        if p.is_dir():
            cand = next((p / f for f in (*LATTICE_KB_FILENAMES, "checkpoint.pt") if (p / f).is_file()), None)
            if cand is None:
                raise FileNotFoundError(f"No lattice checkpoint found inside {p}")
            p = cand
        payload = torch.load(p, map_location="cpu", weights_only=True)
        return cls.from_payload(payload, device=device)


# ---------------------------------------------------------------------------
# Non-Mutating Layered Composition
# ---------------------------------------------------------------------------


class LayeredLatticePositionKB(nn.Module):
    """Non-mutating base + overlay stack with strict per-scope delta isolation."""

    def __init__(
        self,
        layers: Sequence[LatticePositionKB | SparseLatticeDelta],
        *,
        layer_names: Sequence[str] | None = None,
    ) -> None:
        super().__init__()
        if not layers or not isinstance(layers[0], LatticePositionKB):
            raise ValueError("LayeredLatticePositionKB requires a LatticePositionKB as layer 0")
        self.base_kb: LatticePositionKB = layers[0]
        self.layers: list[LatticePositionKB | SparseLatticeDelta] = list(layers)
        self.layer_names: list[str] = (
            list(layer_names)
            if layer_names is not None
            else ["base", *[f"overlay_{i}" for i in range(1, len(layers))]]
        )
        self._overlay_mems: list[tuple[tuple[str, ...], DifferentiableLatticeMemory | LatticePositionKB]] = []
        base_rfp = self.base_kb.router_fingerprint()
        for layer in self.layers[1:]:
            if isinstance(layer, SparseLatticeDelta):
                if layer.router_fp != base_rfp:
                    raise ValueError("SparseLatticeDelta router_fp does not match base_kb router")
                self._overlay_mems.append((layer.scopes, layer.to_memory(self.base_kb.bank)))
            elif isinstance(layer, LatticePositionKB):
                self._overlay_mems.append((layer.scopes, layer))
            else:
                raise TypeError(f"Unsupported layer type: {type(layer).__name__}")

    @property
    def config(self) -> LatticeKBConfig:
        return self.base_kb.config

    @property
    def device(self) -> torch.device:
        return self.base_kb.device

    @property
    def scopes(self) -> tuple[str, ...]:
        seen = list(self.base_kb.scopes)
        for layer in self.layers[1:]:
            for s in layer.scopes:
                if s != "*" and s not in seen:
                    seen.append(s)
        return tuple(seen)

    def with_extra_layers(
        self,
        extra: Sequence[LatticePositionKB | SparseLatticeDelta],
        extra_names: Sequence[str] | None = None,
    ) -> LayeredLatticePositionKB:
        names = list(extra_names) if extra_names is not None else [f"extra_{i}" for i in range(len(extra))]
        return LayeredLatticePositionKB([*self.layers, *extra], layer_names=[*self.layer_names, *names])

    def state_fingerprint(self) -> str:
        parts = [
            f"{n}:{l.state_fingerprint() if isinstance(l, LatticePositionKB) else l.fingerprint()}"
            for n, l in zip(self.layer_names, self.layers)
        ]
        return hashlib.sha256(";".join(parts).encode("utf-8")).hexdigest()[:32]

    def kb_generation_token(self) -> str:
        return f"layered:{self.base_kb.kb_generation_token()}:{self.state_fingerprint()[:16]}"

    def read(
        self,
        query: torch.Tensor,
        *,
        scope: str | Sequence[str] | None = None,
        record_telemetry: bool = True,
        **_ignored: Any,
    ) -> LatticeReadout:
        norm_sc = _norm_scopes(scope)
        out = self.base_kb.read(query, scope=scope, record_telemetry=record_telemetry)
        total_v = out.values
        total_sh = out.shallow_values
        total_dp = out.deep_values
        max_conf = out.confidence
        max_occ = out.occupancy
        any_hit = out.hit_mask
        lvl_vals = list(out.level_values)
        path_vals = out.path_values
        lvl_confs = out.level_confidences
        path_confs = out.path_confidences

        for ov_scopes, ov in self._overlay_mems:
            if not _delta_matches_query(ov_scopes, norm_sc):
                continue
            if isinstance(ov, LatticePositionKB):
                ov_ro = ov.read(query, scope=scope, record_telemetry=False)
            else:
                ov_ro = _wrap_readout(ov.read(query), self.base_kb.config.min_hit_confidence)
            total_v = total_v + ov_ro.values
            total_sh = total_sh + ov_ro.shallow_values
            total_dp = total_dp + ov_ro.deep_values
            max_conf = torch.maximum(max_conf, ov_ro.confidence)
            max_occ = torch.maximum(max_occ, ov_ro.occupancy)
            any_hit = any_hit | ov_ro.hit_mask
            if lvl_vals and len(ov_ro.level_values) == len(lvl_vals):
                lvl_vals = [a + b for a, b in zip(lvl_vals, ov_ro.level_values)]
            if path_vals is not None and ov_ro.path_values is not None:
                path_vals = path_vals + ov_ro.path_values
            if lvl_confs is not None and ov_ro.level_confidences is not None:
                lvl_confs = torch.maximum(lvl_confs, ov_ro.level_confidences)
            if path_confs is not None and ov_ro.path_confidences is not None:
                path_confs = torch.maximum(path_confs, ov_ro.path_confidences)

        return LatticeReadout(
            values=total_v,
            shallow_values=total_sh,
            deep_values=total_dp,
            confidence=max_conf,
            occupancy=max_occ,
            hit_mask=any_hit,
            level_values=lvl_vals,
            path_values=path_vals,
            level_confidences=lvl_confs,
            path_confidences=path_confs,
            router_paths=out.router_paths,
            core_readout=out.core_readout,
        )

    @property
    def query_projector(self) -> MultiQueryLatticeProjector | None:
        return self.base_kb.query_projector

    def read_multi_query(
        self,
        query: torch.Tensor,
        *,
        scope: str | Sequence[str] | None = None,
        record_telemetry: bool = True,
    ) -> LatticeReadout:
        """Vectorized Q-way multi-query lookup over the layered stack -> ``Q * (L + P)`` rich slots."""
        qp = self.base_kb.query_projector
        if qp is None:
            return self.read(query, scope=scope, record_telemetry=record_telemetry)
        proj_w = qp.proj.weight
        q_in = query.to(device=proj_w.device, dtype=proj_w.dtype)
        multi_q = qp(q_in)
        if query.is_floating_point() and multi_q.dtype != query.dtype:
            multi_q = multi_q.to(dtype=query.dtype)
        ro_q = self.read(multi_q, scope=scope, record_telemetry=record_telemetry)
        return _collapse_multi_query_readout(ro_q, multi_q)

    def retrieve_bank(
        self,
        query_keys: torch.Tensor,
        *,
        scope: str | Sequence[str] | None = None,
        ngram_order: int = 1,
        mode: str = "rich",
        record_telemetry: bool = True,
    ) -> RetrievedBank:
        """Return a ``RetrievedBank`` with rich ``K = L + P`` (or ``Q * (L + P)``) slots over the layered stack."""
        ro = (
            self.read_multi_query(query_keys, scope=scope, record_telemetry=record_telemetry)
            if self.base_kb.query_projector is not None
            else self.read(query_keys, scope=scope, record_telemetry=record_telemetry)
        )
        return _readout_to_retrieved_bank(
            query_keys,
            ro,
            depths=self.base_kb.config.dyadic_depths,
            num_paths=self.base_kb.config.num_paths,
            ngram_order=ngram_order,
            mode=mode,
        )

    forward = read

    def telemetry(self) -> dict[str, Any]:
        tel = self.base_kb.telemetry()
        tel["layer_names"] = list(self.layer_names)
        tel["num_layers"] = len(self.layers)
        return tel


# ---------------------------------------------------------------------------
# Delta Extraction, Application, Unlearning, Analytical & Residual Merging
# ---------------------------------------------------------------------------


def extract_sparse_delta(
    updated_kb: LatticePositionKB,
    base_kb: LatticePositionKB,
    *,
    scopes: str | Sequence[str] | None = None,
    quantize: str | None = None,
    metadata: Mapping[str, Any] | None = None,
) -> SparseLatticeDelta:
    if updated_kb.router_fingerprint() != base_kb.router_fingerprint():
        raise ValueError("extract_sparse_delta requires matching routers")
    sp = _extract_bank_sparse(updated_kb.bank, base_kb.bank, quantize=quantize, metadata=dict(metadata or {}))
    return SparseLatticeDelta(
        delta=sp,
        router_fp=base_kb.router_fingerprint(),
        scopes=_norm_delta_scopes(scopes),
        metadata=dict(metadata or {}),
    )


def apply_sparse_delta(
    base_kb: LatticePositionKB,
    delta: SparseLatticeDelta,
    *,
    scale: float = 1.0,
    inplace: bool = False,
) -> LatticePositionKB:
    if delta.router_fp != base_kb.router_fingerprint():
        raise ValueError("apply_sparse_delta requires matching router_fp")
    target = base_kb if inplace else base_kb.clone_detached()
    _apply_bank_sparse(target.bank, delta.delta, scale=scale)
    target._bump_revision()
    return target


def subtract_sparse_delta(
    kb: LatticePositionKB,
    delta: SparseLatticeDelta,
    *,
    scale: float = 1.0,
    inplace: bool = False,
) -> LatticePositionKB:
    return apply_sparse_delta(kb, delta, scale=-float(scale), inplace=inplace)


def fit_residual_delta(
    base_kb: LatticePositionKB,
    keys: torch.Tensor,
    values: torch.Tensor,
    *,
    scopes: str | Sequence[str] | None = None,
    weights: torch.Tensor | None = None,
    quantize: str | None = None,
    metadata: Mapping[str, Any] | None = None,
) -> SparseLatticeDelta:
    return base_kb.fit_residual_delta(
        keys, values, scopes=scopes, weights=weights, quantize=quantize, metadata=metadata
    )


@torch.no_grad()
def merge_kbs(
    kb_a: LatticePositionKB,
    kb_b: LatticePositionKB,
    *,
    weight_a: float = 1.0,
    weight_b: float = 1.0,
    pushdown: bool = True,
    residual_merger: ResidualLatticeMerger | None = None,
) -> LatticePositionKB:
    """Analytically merge two opaque ``LatticePositionKB`` banks (optionally with ``ResidualLatticeMerger``)."""
    if kb_a.router_fingerprint() != kb_b.router_fingerprint():
        raise ValueError("merge_kbs requires matching routers")
    if residual_merger is not None:
        merged_bank = residual_merger.merge(kb_a.bank, kb_b.bank, weight_a=weight_a, weight_b=weight_b)
    else:
        merged_bank = merge_memories(kb_a.bank, kb_b.bank, weight_a=weight_a, weight_b=weight_b, pushdown=pushdown)
    merged_scopes = tuple(dict.fromkeys([*kb_a.scopes, *kb_b.scopes]))
    out = LatticePositionKB(
        LatticeKBConfig.from_dict(kb_a.config.to_dict()),
        scopes=merged_scopes,
        metadata={**kb_a.metadata, **kb_b.metadata},
        bank=merged_bank,
    )
    out._bump_revision()
    return out


@torch.no_grad()
def merge_many_kbs(
    kbs: Sequence[LatticePositionKB],
    *,
    weights: Sequence[float] | None = None,
    pushdown: bool = True,
) -> LatticePositionKB:
    if not kbs:
        raise ValueError("merge_many_kbs requires at least one KB")
    rfp = kbs[0].router_fingerprint()
    if any(kb.router_fingerprint() != rfp for kb in kbs[1:]):
        raise ValueError("merge_many_kbs requires matching routers")
    merged_bank = merge_many([kb.bank for kb in kbs], weights=weights, pushdown=pushdown)
    merged_scopes = tuple(dict.fromkeys(s for kb in kbs for s in kb.scopes))
    out = LatticePositionKB(
        LatticeKBConfig.from_dict(kbs[0].config.to_dict()),
        scopes=merged_scopes,
        metadata=dict(kbs[0].metadata),
        bank=merged_bank,
    )
    out._bump_revision()
    return out


@torch.no_grad()
def promote_delta(
    base_kb: LatticePositionKB,
    delta: SparseLatticeDelta | LatticePositionKB,
    *,
    weight: float = 1.0,
) -> LatticePositionKB:
    out = base_kb.clone_detached()
    if isinstance(delta, SparseLatticeDelta):
        delta_mem = delta.to_memory(out.bank)
        merged = merge_memories(out.bank, delta_mem, weight_a=1.0, weight_b=weight)
        out.bank.load_memory_state(merged.current_state())
        extra_scopes = [s for s in delta.scopes if s != "*"]
    else:
        merged = merge_memories(out.bank, delta.bank, weight_a=1.0, weight_b=weight)
        out.bank.load_memory_state(merged.current_state())
        extra_scopes = list(delta.scopes)
    out.scopes = tuple(dict.fromkeys([*out.scopes, *extra_scopes]))
    out.scope_to_id = {s: i for i, s in enumerate(out.scopes)}
    out._bump_revision()
    return out


# ---------------------------------------------------------------------------
# SQLite Freshness Fingerprinting & KB Ingestion
# ---------------------------------------------------------------------------


def _read_sqlite_meta(conn: sqlite3.Connection) -> tuple[set[str], dict[str, Any]]:
    tables = {row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
    mr: dict[str, Any] = {}
    for mt in ("meta", "metadata"):
        if mt in tables:
            for c0, c1 in (("k", "v"), ("key", "value")):
                try:
                    mr.update({str(k): v for k, v in conn.execute(f"SELECT {c0}, {c1} FROM {mt}").fetchall()})
                    break
                except Exception:
                    pass
    return tables, mr


def compute_sqlite_kb_fingerprint(
    kb_or_path: Any, *, scopes: Sequence[str] | str | None = None
) -> dict[str, Any]:
    """Deterministic freshness fingerprint over ``SQLiteKB`` metadata and ``(scope, id, key, value)`` rows."""
    req_scopes = _norm_scopes(scopes)
    close_conn = isinstance(kb_or_path, (str, Path))
    db_id = getattr(kb_or_path, "database_id", None)
    generation = getattr(kb_or_path, "generation", None)
    raw_p = Path(kb_or_path) if close_conn else getattr(kb_or_path, "path", None)
    st = Path(raw_p).stat() if (raw_p is not None and Path(raw_p).is_file()) else None
    conn = sqlite3.connect(f"file:{Path(kb_or_path)}?mode=ro", uri=True) if close_conn else kb_or_path.conn
    try:
        tables, mr = _read_sqlite_meta(conn)
        if db_id is None and "database_id" in mr:
            db_id = str(mr["database_id"])
        elif db_id is not None:
            db_id = str(db_id)
        if generation is None and "generation" in mr:
            generation = mr["generation"]
        try:
            generation = int(generation) if generation is not None else None
        except (TypeError, ValueError):
            pass
        if "records" not in tables:
            rows: list[Any] = []
        elif req_scopes is None:
            rows = conn.execute("SELECT scope, id, key, value FROM records ORDER BY scope ASC, id ASC").fetchall()
        else:
            placeholders = ",".join("?" for _ in req_scopes)
            rows = conn.execute(
                f"SELECT scope, id, key, value FROM records WHERE scope IN ({placeholders}) "
                "ORDER BY scope ASC, id ASC",
                req_scopes,
            ).fetchall()
        h = hashlib.sha256()
        seen: set[str] = set()
        for sc, rid, kb_b, vb_b in rows:
            sc_s = str(sc)
            seen.add(sc_s)
            kb_raw = bytes(kb_b) if isinstance(kb_b, (bytes, bytearray, memoryview)) else str(kb_b).encode("utf-8")
            vb_raw = bytes(vb_b) if isinstance(vb_b, (bytes, bytearray, memoryview)) else str(vb_b).encode("utf-8")
            h.update(sc_s.encode("utf-8") + b"\x00" + str(rid).encode("utf-8") + b"\x00" + kb_raw + b"\x00" + vb_raw + b"\n")
        return {
            "database_id": db_id,
            "generation": generation,
            "scopes": sorted(seen),
            "record_count": len(rows),
            "content_sha256": h.hexdigest(),
            "mtime_ns": int(st.st_mtime_ns) if st else None,
            "file_size": int(st.st_size) if st else None,
        }
    finally:
        if close_conn:
            conn.close()


def is_lattice_stale_for_sqlite(
    lkb: LatticePositionKB, sqlite_path: str | Path, *, scopes: Sequence[str] | str | None = None
) -> tuple[bool, str]:
    saved_fp = lkb.metadata.get("source_sqlite_fingerprint")
    if not isinstance(saved_fp, Mapping):
        return True, "missing source_sqlite_fingerprint in lattice metadata"
    eff_scopes = scopes if scopes is not None else saved_fp.get("scopes")
    live_fp = compute_sqlite_kb_fingerprint(sqlite_path, scopes=eff_scopes)
    for field_name in ("database_id", "generation", "record_count", "content_sha256"):
        if saved_fp.get(field_name) != live_fp.get(field_name):
            return (
                True,
                f"SQLite {field_name} mismatch: lattice={saved_fp.get(field_name)!r} != live={live_fp.get(field_name)!r}",
            )
    return False, "fresh"


def ingest_kv_tensors(
    keys: torch.Tensor,
    values: torch.Tensor,
    *,
    config: LatticeKBConfig | None = None,
    scopes: Sequence[str] = ("default",),
    record_ids: Sequence[int | str] | None = None,
    scopes_per_record: Sequence[str] | None = None,
    packages: Sequence[str] | None = None,
    device: str | torch.device | None = None,
    metadata: Mapping[str, Any] | None = None,
    **config_kwargs: Any,
) -> LatticePositionKB:
    if keys.ndim != 2 or values.ndim != 2 or keys.shape[0] != values.shape[0]:
        raise ValueError("keys [N, D_k] and values [N, D_v] must be 2D with matching N")
    cfg = config if config is not None else LatticeKBConfig(key_dim=int(keys.shape[1]), value_dim=int(values.shape[1]), **config_kwargs)
    kb = LatticePositionKB(cfg, scopes=scopes, metadata=metadata, device=device)
    kb.compile_kv_bank(keys, values, record_ids=record_ids, scopes_per_record=scopes_per_record, packages=packages)
    return kb


def ingest_sqlite_kb(
    kb_or_path: Any,
    *,
    key_dim: int | None = None,
    value_dim: int | None = None,
    scopes: Sequence[str] | str | None = None,
    config: LatticeKBConfig | None = None,
    device: str | torch.device | None = None,
    **config_kwargs: Any,
) -> LatticePositionKB:
    opened_here = isinstance(kb_or_path, (str, Path))
    kb = kb_or_path
    if opened_here:
        from hindsight_kb.kb.sqlite import SQLiteKB

        if key_dim is None or value_dim is None:
            conn = sqlite3.connect(str(kb_or_path))
            try:
                _, mr = _read_sqlite_meta(conn)
                if key_dim is None and "key_dim" in mr:
                    key_dim = int(mr["key_dim"])
                if value_dim is None and "value_dim" in mr:
                    value_dim = int(mr["value_dim"])
                if key_dim is None or value_dim is None:
                    row = conn.execute("SELECT key, value FROM records LIMIT 1").fetchone()
                    if row is None:
                        raise ValueError(f"Cannot infer key_dim/value_dim from empty SQLiteKB {kb_or_path}")
                    key_dim, value_dim = len(row[0]) // 4, len(row[1]) // 4
            finally:
                conn.close()
        kb = SQLiteKB(Path(kb_or_path), int(key_dim), int(value_dim), index="exact", readonly=True)
    try:
        all_scopes = tuple(kb.scopes())
        req_scopes = _norm_scopes(scopes)
        if req_scopes is not None and all_scopes and any(s not in all_scopes for s in req_scopes):
            missing = [s for s in req_scopes if s not in all_scopes]
            raise ValueError(f"Requested position-memory scope {missing!r} not in KB scopes {list(all_scopes)}")
        selected = all_scopes if req_scopes is None else tuple(req_scopes)
        k_list, v_list, rid_list, rsc_list = [], [], [], []
        with kb.read_snapshot():
            sqlite_fp = compute_sqlite_kb_fingerprint(kb, scopes=selected if selected else None)
            for sc in selected:
                for recs in kb.iter_records(scope=sc):
                    if recs:
                        k_list.append(torch.stack([r.key for r in recs]).float())
                        v_list.append(torch.stack([r.value for r in recs]).float())
                        rid_list.extend(str(r.id) for r in recs)
                        rsc_list.extend(sc for _ in recs)
        keys_t = torch.cat(k_list, dim=0) if k_list else torch.zeros((0, int(kb.key_dim)))
        vals_t = torch.cat(v_list, dim=0) if v_list else torch.zeros((0, int(kb.value_dim)))
        meta = {
            "source": "sqlite_kb",
            "database_id": getattr(kb, "database_id", None),
            "generation": getattr(kb, "generation", None),
            "num_records": int(keys_t.shape[0]),
            "source_sqlite_fingerprint": sqlite_fp,
        }
        return ingest_kv_tensors(
            keys_t,
            vals_t,
            config=config,
            scopes=selected or ("default",),
            record_ids=rid_list,
            scopes_per_record=rsc_list,
            device=device,
            metadata=meta,
            **config_kwargs,
        )
    finally:
        if opened_here:
            kb.close()


def ingest_meta_bank(
    meta_bank_or_path: Mapping[str, Any] | str | Path,
    *,
    config: LatticeKBConfig | None = None,
    device: str | torch.device | None = None,
    **config_kwargs: Any,
) -> LatticePositionKB:
    raw = torch.load(Path(meta_bank_or_path), map_location="cpu", weights_only=True) if isinstance(meta_bank_or_path, (str, Path)) else meta_bank_or_path
    if not isinstance(raw, Mapping):
        raise TypeError(f"Expected Mapping or path to meta_bank.pt, got {type(raw).__name__}")
    keys_t = vals_t = None
    for kn, vn in (("keys", "values"), ("bank_keys", "bank_values"), ("K", "V")):
        if isinstance(raw.get(kn), torch.Tensor) and isinstance(raw.get(vn), torch.Tensor):
            keys_t, vals_t = raw[kn].float(), raw[vn].float()
            break
    if keys_t is None:
        entries = raw.get("entries") or raw.get("records")
        if isinstance(entries, Sequence) and entries and isinstance(entries[0], Mapping):
            keys_t = torch.stack([torch.as_tensor(e["key"], dtype=torch.float32) for e in entries])
            vals_t = torch.stack([torch.as_tensor(e["value"], dtype=torch.float32) for e in entries])
    if keys_t is None or vals_t is None:
        raise ValueError("Could not locate (keys, values) tensors in meta_bank payload")
    meta = {"source": "meta_bank", "num_records": int(keys_t.shape[0]), **{k: raw[k] for k in ("schema", "domain", "version") if k in raw}}
    return ingest_kv_tensors(
        keys_t, vals_t, config=config, scopes=tuple(raw.get("scopes") or ("meta_bank",)), device=device, metadata=meta, **config_kwargs
    )


def discover_lattice_artifact(directory: Path, *, saved_meta: Mapping[str, Any] | None = None) -> Path | None:
    hint = (saved_meta.get("lattice_kb") or saved_meta.get("lattice_memory")) if saved_meta else None
    cands: list[Path] = []
    if hint:
        cands.append(directory / str(hint))
    cands.extend(directory / f for f in LATTICE_KB_FILENAMES)
    cands.extend(directory / LATTICE_KB_DIRNAME / f for f in (*LATTICE_KB_FILENAMES, "checkpoint.pt"))
    return next((c.resolve() for c in cands if c.is_file()), None)


__all__ = [
    "CoreLatticeConfig",
    "CoreLatticeReadout",
    "DEFAULT_CONSECUTIVE_DEPTHS",
    "DEFAULT_DEPTHS",
    "DifferentiableLatticeMemory",
    "LATTICE_DELTA_SCHEMA",
    "LATTICE_KB_DIRNAME",
    "LATTICE_KB_FILENAMES",
    "LATTICE_SCHEMA_V4",
    "LATTICE_V4_SCHEMA",
    "LatticeConfig",
    "LatticeFootprint",
    "LatticeKBConfig",
    "LatticeMemoryState",
    "LatticePositionKB",
    "LatticeReadout",
    "LatticeValueWalker",
    "LayeredLatticeBank",
    "LayeredLatticePositionKB",
    "MergeDiagnostics",
    "MultiOrderLatticeBank",
    "MultiQueryLatticeProjector",
    "PruningReport",
    "ResidualLatticeMerger",
    "RetrievedBank",
    "SharedSimplexRouter",
    "SparseDeltaLattice",
    "SparseLatticeDelta",
    "SparseLevelData",
    "SparseNodeRMSUpdater",
    "apply_core_sparse_delta",
    "apply_sparse_delta",
    "build_binomial_table",
    "calibrate_merged_lattice",
    "combinatorial_rank",
    "combinatorial_unrank",
    "compute_lattice_footprint",
    "compute_sqlite_kb_fingerprint",
    "dequantize_int4_rows",
    "discover_lattice_artifact",
    "extract_core_sparse_delta",
    "extract_sparse_delta",
    "fit_residual_delta",
    "ingest_kv_tensors",
    "ingest_meta_bank",
    "ingest_sqlite_kb",
    "is_lattice_stale_for_sqlite",
    "kuhn_barycentric_triangulate",
    "kuhn_rank_and_weights_level",
    "kuhn_triangulate",
    "level_cardinality",
    "load_compressed_lattice",
    "merge_kbs",
    "merge_many",
    "merge_many_kbs",
    "merge_mass_weighted",
    "merge_memories",
    "promote_delta",
    "promote_delta_into",
    "prune_lattice_by_energy",
    "quantize_int4_rows",
    "router_fingerprint",
    "save_compressed_lattice",
    "subtract_core_sparse_delta",
    "subtract_sparse_delta",
]
