"""Thin NatLang domain adapter over the standalone ``lattice_memory`` library.

Delegates 100% of core Differentiable Lattice Memory math to ``lattice_memory`` while
preserving NatLang's serving invariants:
- N1: Strict overflow matching (``0.98-0.995``) and near-duplicate preservation.
- N2: Monotonic ``_revision``, ``state_fingerprint()``, and ``kb_generation_token()``.
- N3: Strict frozen-router per-scope isolation (cross-scope & unscoped delta leakage ``0.0``).
- N4: Exact ``0 -> 0`` blank-memory, cross-head signature, and high-conflict clustered OOD abstention.
- N5: Real ``delete`` / ``unlearn`` backed by lossless raw KV log + frozen-router rebuild,
      permanently stripping deleted records from memory and saved artifacts.
- N6: ``compute_sqlite_kb_fingerprint`` & ``is_lattice_stale_for_sqlite`` live validation.
- N7: Full cumulative multi-scale value for ``PositionMemoryFFNHyperLoRA`` + scale split.
- C1/C4/C11/C12: Precision-anchored ``append_kv`` with keyed overflow hygiene, mass-only decay,
  non-mutating ``fit_residual_delta``, compact allocation, atomic concurrent saves, and strict
  ``weights_only=True`` loads.
"""
from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import asdict, dataclass, field
import hashlib
import json
import math
import os
from pathlib import Path
import sqlite3
import threading
from typing import Any
import uuid

import torch
from torch import nn
import torch.nn.functional as F

from lattice_memory.compression import (
    DEFAULT_DYADIC_DEPTHS,
    LatticeFootprint,
    LatticeHeadTable,
    LatticeLevelTable,
    LatticeState,
    PruningReport,
    QuantizedHeadTable,
    QuantizedLatticeState,
    QuantizedLevelTable,
    SparseDeltaHead,
    SparseDeltaLattice,
    SparseDeltaLevel,
    apply_sparse_delta as apply_lattice_state_delta,
    compute_lattice_footprint,
    dequantize_lattice_graded,
    export_lattice_tier,
    extract_sparse_delta as extract_lattice_state_delta,
    from_lattice_memory_state,
    load_compressed_lattice,
    pack_coords,
    prune_lattice_by_energy,
    quantize_lattice_graded,
    save_compressed_lattice,
    subtract_sparse_delta as subtract_lattice_state_delta,
    to_lattice_memory_state,
    truncate_lattice_depth,
    unpack_coords,
)
from lattice_memory.core import (
    DifferentiableLatticeMemory,
    DistributionalLatticeRouter,
    HierarchicalPaths,
    LatticeConfig as CoreLatticeConfig,
    LatticeMemoryState,
    LatticePCGImplicitSolve,
    LatticeReadout as CoreLatticeReadout,
    LayeredLatticeBank,
    MultiOrderLatticeBank,
    build_binomial_table,
    combinatorial_rank,
    combinatorial_unrank,
    hash_packed_coords,
    kuhn_barycentric_triangulate,
    lattice_pcg_solve,
    merge_lattice_banks,
    pack_lattice_coords,
    parent_coords_dyadic,
    promote_delta_into,
    solve_pcg_fp32,
    solve_pcg_rhs,
    sparse_matvec_W,
    sparse_matvec_WT,
    unpack_lattice_coords,
)
from lattice_memory.merger import (
    ChainedMergeRolloutTrainer,
    MergeDiagnostics,
    VCycleLatticeMerger,
    build_dyadic_union_graph,
    merge_mass_weighted as merge_lattice_states_mass_weighted,
    merge_naive_average,
)

kuhn_triangulate = kuhn_barycentric_triangulate
DEFAULT_DEPTHS: tuple[int, ...] = DEFAULT_DYADIC_DEPTHS
LATTICE_SCHEMA_V3 = "differentiable_lattice_memory_v3"
LATTICE_SCHEMA_MIXED = "differentiable_lattice_memory_v3_mixed"
LATTICE_DELTA_SCHEMA = "differentiable_lattice_delta_v3"
LATTICE_DELTA_SCHEMA_MIXED = "differentiable_lattice_delta_v3_mixed"
LATTICE_KB_FILENAMES = ("lattice-kb.pt", "lattice-memory.pt")
LATTICE_KB_DIRNAME = "lattice_kb"

_GLOBAL_SCOPE_TOKENS = ("*", "all")
_CONFIG_ALIASES: dict[str, str] = {
    "coord_dim": "simplex_dim",
    "depths": "dyadic_depths",
    "shallow_max_depth": "dense_max_depth",
    "deep_table_capacity": "deep_table_size",
    "num_sigma_points": "num_paths_per_head",
    "head_groups": "num_slot_groups",
    "pcg_max_iter": "pcg_steps",
    "overflow_match_cos": "overflow_match_threshold",
    "min_signature_cosine": "signature_cos_threshold",
    "min_consensus_signature_cosine": "signature_cos_threshold",
    "min_mass": "min_mass_threshold",
    "conflict_threshold": "conflict_tier1_threshold",
}


def _next_pow2(n: int, *, minimum: int = 256, maximum: int = 524_288) -> int:
    val = max(int(minimum), int(n))
    return min(1 << (val - 1).bit_length(), int(maximum))


def _split_scope_items(scope: str | Sequence[str] | None) -> list[str]:
    if scope is None:
        return []
    if isinstance(scope, str):
        return [part.strip() for part in scope.split(",") if part.strip()]
    return [str(part).strip() for part in scope if str(part).strip()]


def _norm_scopes(scope: str | Sequence[str] | None) -> tuple[str, ...] | None:
    """Normalize a query scope filter: ``None`` means wildcard/unscoped query."""
    raw = _split_scope_items(scope)
    if not raw or any(s in _GLOBAL_SCOPE_TOKENS for s in raw):
        return None
    return tuple(dict.fromkeys(raw))


def _norm_delta_scopes(scope: str | Sequence[str] | None) -> tuple[str, ...]:
    """Normalize a delta's attached scope list.

    Distinguishes unscoped (``()`` -> does NOT match concrete scoped queries) from explicitly
    global (``("*",)`` -> matches any scoped query) and concrete scopes (``("A", ...)``).
    """
    raw = _split_scope_items(scope)
    if not raw:
        return ()
    if any(s in _GLOBAL_SCOPE_TOKENS for s in raw):
        return ("*",)
    return tuple(dict.fromkeys(raw))


def _atomic_save(payload: Mapping[str, Any], path: Path) -> Path:
    """Atomically persist a torch payload via unique same-directory temp file + fsync + replace."""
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


def _map_tensors(obj: Any, fn) -> Any:
    if isinstance(obj, torch.Tensor):
        return fn(obj)
    if isinstance(obj, dict):
        return {k: _map_tensors(v, fn) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return type(obj)(_map_tensors(v, fn) for v in obj)
    return obj


def _tensor_bytes(t: torch.Tensor) -> bytes:
    return t.detach().cpu().contiguous().view(torch.uint8).numpy().tobytes()


def _copy_bank_aux(dst: DifferentiableLatticeMemory, src: DifferentiableLatticeMemory) -> None:
    dev = dst.sig_proj.device
    with torch.no_grad():
        dst.sig_proj.copy_(src.sig_proj.to(dev))
        dst.log_mass_tau.copy_(src.log_mass_tau.to(dev))
        dst.sig_cos_tau.copy_(src.sig_cos_tau.to(dev))


def router_fingerprint(router: DistributionalLatticeRouter) -> str:
    h = hashlib.sha256()
    for name, tensor in sorted(router.state_dict().items()):
        arr = tensor.detach().cpu().float()
        raw = _tensor_bytes(arr) if arr.numel() > 0 else b""
        h.update(name.encode("utf-8") + str(tuple(arr.shape)).encode("utf-8") + raw)
    return h.hexdigest()


def _max_cosine_to_bank(q_norm: torch.Tensor, bank_norm: torch.Tensor, *, chunk: int = 8192) -> torch.Tensor:
    """Compute exact row-wise max cosine similarity ``max_j (q_i . bank_j)`` with bounded memory."""
    n_q = int(q_norm.shape[0])
    n_b = int(bank_norm.shape[0])
    if n_q == 0 or n_b == 0:
        return torch.full((n_q,), -1.0, device=q_norm.device, dtype=torch.float32)
    if n_b <= chunk:
        return (q_norm @ bank_norm.transpose(0, 1)).amax(dim=-1)
    best = torch.full((n_q,), -2.0, device=q_norm.device, dtype=torch.float32)
    for start in range(0, n_b, chunk):
        sims = (q_norm @ bank_norm[start : start + chunk].transpose(0, 1)).amax(dim=-1)
        best = torch.maximum(best, sims)
    return best


def _zero_readout_mask(ro: LatticeReadout, reject_flat: torch.Tensor) -> LatticeReadout:
    """Apply an exact ``0 -> 0`` abstention mask to rejected query rows of a ``LatticeReadout``."""
    if not bool(reject_flat.any().item()):
        return ro
    keep_shape = ro.hit_mask.shape
    keep = ~reject_flat.reshape(keep_shape)
    keep_u = keep.unsqueeze(-1)
    keep_s = keep.unsqueeze(-1)
    keep_sv = keep.unsqueeze(-1).unsqueeze(-1)
    return LatticeReadout(
        combined_value=torch.where(keep_u, ro.combined_value, torch.zeros_like(ro.combined_value)),
        shallow_value=torch.where(keep_u, ro.shallow_value, torch.zeros_like(ro.shallow_value)),
        deep_value=torch.where(keep_u, ro.deep_value, torch.zeros_like(ro.deep_value)),
        hit_mask=ro.hit_mask & keep,
        slots=torch.where(keep_sv, ro.slots, torch.zeros_like(ro.slots)),
        slot_valid=ro.slot_valid & keep_s,
        slot_scores=torch.where(keep_s, ro.slot_scores, torch.zeros_like(ro.slot_scores)),
        slot_conflict=torch.where(keep_s, ro.slot_conflict, torch.zeros_like(ro.slot_conflict)),
        tier_used=ro.tier_used,
        overflow_hit_mask=ro.overflow_hit_mask & keep,
        core_readout=ro.core_readout,
    )


def _core_overflow_cos(threshold: float) -> float:
    """Map NatLang's ``0.98`` lower overflow threshold to ``lattice_memory``'s ``0.98-0.995`` ramp."""
    thr = float(threshold)
    if abs(thr - 0.98) < 1e-6:
        return 0.995
    return thr


@dataclass
class LatticeConfig:
    """NatLang serving config translating cleanly to ``lattice_memory.LatticeConfig``."""

    key_dim: int
    value_dim: int = 1024
    num_heads: int = 8
    simplex_dim: int = 6
    dyadic_depths: tuple[int, ...] = DEFAULT_DEPTHS
    dense_max_depth: int = 4
    deep_table_size: int = 32768
    delta_table_size: int = 2048
    signature_dim: int = 64
    num_paths_per_head: int = 2
    num_slot_groups: int = 4
    alpha_0: float = 1e-3
    alpha_rho: float = 2.0
    pcg_steps: int = 48
    pcg_tol: float = 1e-6
    overflow_threshold: float = 0.35
    overflow_capacity: int = 4096
    overflow_match_threshold: float = 0.98
    signature_cos_threshold: float = 0.52
    clustered_ood_key_cos_threshold: float = 0.945
    min_mass_threshold: float = 1e-4
    max_probe_steps: int = 16
    conflict_tier1_threshold: float = 0.15
    conflict_tier2_threshold: float = 0.35
    stage2_refine_scale: float = 0.35
    stage3_refine_scale: float = 0.20
    storage_dtype: str = "auto"
    auto_compact_threshold: int = 512

    def __post_init__(self) -> None:
        self.dyadic_depths = tuple(sorted(set(int(d) for d in self.dyadic_depths)))
        self.deep_table_size = max(256, int(self.deep_table_size))
        self.delta_table_size = min(self.deep_table_size, max(256, int(self.delta_table_size)))
        self.num_slot_groups = min(int(self.num_slot_groups), int(self.num_heads))

    @property
    def depths(self) -> tuple[int, ...]:
        return self.dyadic_depths

    @property
    def coord_dim(self) -> int:
        return self.simplex_dim

    @property
    def head_groups(self) -> int:
        return self.num_slot_groups

    @property
    def num_sigma_points(self) -> int:
        return self.num_paths_per_head

    @property
    def resolved_storage_dtype(self) -> str:
        if self.storage_dtype.lower() == "auto":
            return "bfloat16" if self.value_dim >= 256 else "float32"
        return self.storage_dtype

    def depth_alphas(self) -> tuple[float, ...]:
        return tuple(
            float(self.alpha_0 * (self.alpha_rho ** math.log2(d + 1.0)))
            for d in self.dyadic_depths
        )

    def to_dict(self) -> dict[str, Any]:
        return {**asdict(self), "dyadic_depths": list(self.dyadic_depths)}

    def to_core_config(
        self,
        *,
        deep_table_size: int | None = None,
        delta_table_size: int | None = None,
    ) -> CoreLatticeConfig:
        t_deep = self.deep_table_size if deep_table_size is None else max(256, int(deep_table_size))
        t_delta = min(
            t_deep,
            self.delta_table_size if delta_table_size is None else max(256, int(delta_table_size)),
        )
        d = {
            **asdict(self),
            "shared_payload_dim": self.value_dim,
            "deep_table_size": t_deep,
            "delta_table_size": t_delta,
            "storage_dtype": self.resolved_storage_dtype,
        }
        d.pop("clustered_ood_key_cos_threshold", None)
        d["overflow_match_cos"] = _core_overflow_cos(d.pop("overflow_match_threshold"))
        return CoreLatticeConfig(**d)

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> "LatticeConfig":
        valid = set(cls.__dataclass_fields__)
        kw: dict[str, Any] = {}
        for k, v in data.items():
            c = _CONFIG_ALIASES.get(k, k)
            if c in valid and (c not in kw or k == c):
                kw[c] = tuple(int(x) for x in v) if c == "dyadic_depths" else v
        return cls(**kw)


@dataclass
class LatticeReadout:
    """NatLang serving readout wrapping ``lattice_memory.LatticeReadout`` with shallow/deep split (N7)."""

    combined_value: torch.Tensor
    shallow_value: torch.Tensor
    deep_value: torch.Tensor
    hit_mask: torch.Tensor
    slots: torch.Tensor
    slot_valid: torch.Tensor
    slot_scores: torch.Tensor
    slot_conflict: torch.Tensor
    tier_used: torch.Tensor
    overflow_hit_mask: torch.Tensor
    core_readout: CoreLatticeReadout | None = None


def _adapt_core_readout(
    core_ro: CoreLatticeReadout,
    *,
    dense_max_depth: int,
    overflow_hit_mask: torch.Tensor,
) -> LatticeReadout:
    hit_mask = core_ro.valid_mask.any(dim=-1)
    hit_u = hit_mask.unsqueeze(-1)
    deep_val = torch.where(hit_u, core_ro.reconstructed, torch.zeros_like(core_ro.reconstructed))
    sh_mask = core_ro.depth_indices <= int(dense_max_depth)
    if bool(sh_mask.any().item()):
        sh_v = core_ro.slot_values[..., sh_mask, :]
        sh_ok = core_ro.valid_mask[..., sh_mask]
        denom = sh_ok.sum(dim=-1, keepdim=True).to(sh_v.dtype).clamp_min(1.0)
        sh_mean = (sh_v * sh_ok.unsqueeze(-1).to(sh_v.dtype)).sum(dim=-2) / denom
        shallow_val = torch.where(hit_u, sh_mean, torch.zeros_like(sh_mean))
    else:
        shallow_val = torch.zeros_like(deep_val)
    return LatticeReadout(
        combined_value=deep_val,
        shallow_value=shallow_val,
        deep_value=deep_val,
        hit_mask=hit_mask,
        slots=core_ro.slot_values,
        slot_valid=core_ro.valid_mask,
        slot_scores=core_ro.scores,
        slot_conflict=core_ro.conflict_scores,
        tier_used=core_ro.tier_reached,
        overflow_hit_mask=overflow_hit_mask.reshape(hit_mask.shape),
        core_readout=core_ro,
    )


def _empty_readout(query: torch.Tensor, config: LatticeConfig) -> LatticeReadout:
    bs = query.shape[:-1]
    dev = query.device
    k_slots = config.to_core_config(deep_table_size=256, delta_table_size=256).num_readout_slots
    zv = torch.zeros((*bs, config.value_dim), device=dev)
    zh = torch.zeros(bs, device=dev, dtype=torch.bool)
    return LatticeReadout(
        combined_value=zv,
        shallow_value=zv.clone(),
        deep_value=zv.clone(),
        hit_mask=zh,
        slots=torch.zeros((*bs, k_slots, config.value_dim), device=dev),
        slot_valid=torch.zeros((*bs, k_slots), device=dev, dtype=torch.bool),
        slot_scores=torch.zeros((*bs, k_slots), device=dev),
        slot_conflict=torch.zeros((*bs, k_slots), device=dev),
        tier_used=torch.zeros(bs, device=dev, dtype=torch.long),
        overflow_hit_mask=zh.clone(),
    )


def _read_opts(
    cfg: LatticeConfig,
    force_max_tier: int | None,
    iterative_deepening: bool | None,
    uncertainty: torch.Tensor | None,
) -> tuple[int | None, bool]:
    if force_max_tier == 0:
        max_depth: int | None = cfg.dense_max_depth
    elif force_max_tier == 1:
        max_depth = 16
    else:
        max_depth = None
    use_id = (uncertainty is not None) if iterative_deepening is None else bool(iterative_deepening)
    return max_depth, use_id


def _signed_delta_to_memory_state(
    delta: SparseDeltaLattice,
    core_cfg: CoreLatticeConfig,
    *,
    device: torch.device,
    overflow_keys: torch.Tensor | None = None,
    overflow_values: torch.Tensor | None = None,
    overflow_omegas: torch.Tensor | None = None,
) -> LatticeMemoryState:
    total_deep = sum(
        lvl.num_touched
        for head in delta.heads
        for d, lvl in head.levels.items()
        if d > core_cfg.dense_max_depth
    )
    table_cap = _next_pow2(max(256, total_deep * 2 // max(1, core_cfg.num_heads) + 64))
    st = LatticeMemoryState.empty(core_cfg, device=device, deep_table_size=table_cap)
    k = core_cfg.simplex_dim
    d2i = {d: i for i, d in enumerate(core_cfg.dyadic_depths)}
    dense_layout = core_cfg.dense_level_layout()
    binom = build_binomial_table(max(core_cfg.dyadic_depths) + k, k, device=device)
    for h_idx, head in enumerate(delta.heads[: core_cfg.num_heads]):
        for d, dlvl in sorted(head.levels.items()):
            if dlvl.num_touched == 0 or d not in d2i:
                continue
            unp = unpack_coords(dlvl.packed_coords.to(device), k)
            dv = dlvl.decode_delta_values(dtype=torch.float32).to(
                device=device, dtype=st.dense_values.dtype
            )
            dm = dlvl.delta_mass.to(device=device, dtype=torch.float32)
            if dlvl.delta_weighted_sig is not None:
                dws = dlvl.delta_weighted_sig.to(device=device, dtype=torch.float32)
            else:
                dws = torch.zeros((dlvl.num_touched, core_cfg.signature_dim), device=device)
            if dlvl.delta_conflict is not None:
                dc = dlvl.delta_conflict.to(device=device, dtype=torch.float32)
            else:
                dc = torch.zeros(dlvl.num_touched, device=device)
            if d <= core_cfg.dense_max_depth:
                ranks = combinatorial_rank(unp, d, k, binom) + dense_layout[d][0]
                st.dense_values[h_idx, ranks] = dv
                st.dense_mass[h_idx, ranks] = dm
                st.dense_signatures[h_idx, ranks] = dws
                st.dense_conflict[h_idx, ranks] = dc
            else:
                di = d2i[d]
                packed = pack_lattice_coords(unp, di)
                depth_t = torch.full((dlvl.num_touched,), di, dtype=torch.int16, device=device)
                slots = st.allocate_deep_slots_head(h_idx, packed, depth_t, core_cfg.max_probe_steps)
                st.deep_values[h_idx, slots] = dv
                st.deep_mass[h_idx, slots] = dm
                st.deep_signatures[h_idx, slots] = dws
                st.deep_conflict[h_idx, slots] = dc
    if overflow_keys is not None and overflow_values is not None and overflow_keys.numel() > 0:
        if overflow_omegas is not None and overflow_omegas.numel() == overflow_keys.shape[0]:
            om = overflow_omegas
        else:
            om = torch.ones(overflow_keys.shape[0], device=device)
        st.upsert_overflow(
            overflow_keys.to(device),
            overflow_values.to(device),
            om.to(device),
            cos_threshold=0.99999,
        )
    st.has_writes = delta.total_touched > 0 or st.overflow_count > 0
    return st


@dataclass
class SparseLatticeDelta:
    """Portable sparse package/session delta backed by ``lattice_memory.SparseDeltaLattice``."""

    config: LatticeConfig
    delta_state: SparseDeltaLattice
    router_fingerprint: str = ""
    scopes: tuple[str, ...] = ()
    overflow_keys: torch.Tensor = field(default_factory=lambda: torch.zeros((0, 0)))
    overflow_values: torch.Tensor = field(default_factory=lambda: torch.zeros((0, 0)))
    overflow_omegas: torch.Tensor = field(default_factory=lambda: torch.zeros((0,)))
    raw_keys: torch.Tensor | None = None
    raw_values: torch.Tensor | None = None
    metadata: dict[str, Any] = field(default_factory=dict)

    @property
    def num_touched_nodes(self) -> int:
        return int(self.delta_state.total_touched)

    def resolved_scopes(self) -> tuple[str, ...]:
        if self.scopes:
            return _norm_delta_scopes(self.scopes)
        ms = self.metadata.get("scopes") or self.metadata.get("scope")
        if isinstance(ms, (str, Sequence)):
            return _norm_delta_scopes(ms)
        return ()

    def fingerprint(self) -> str:
        h = hashlib.sha256(self.router_fingerprint.encode("utf-8"))
        meta_blob = json.dumps(
            {
                "scopes": list(self.resolved_scopes()),
                "metadata": self.metadata,
                "touched": self.num_touched_nodes,
            },
            sort_keys=True,
            default=str,
        )
        h.update(meta_blob.encode("utf-8"))
        for head in self.delta_state.heads:
            for d, lvl in sorted(head.levels.items()):
                h.update(f"{head.head_id}:{d}:{lvl.num_touched}:".encode("utf-8"))
                if lvl.num_touched > 0:
                    h.update(_tensor_bytes(lvl.packed_coords))
                    h.update(_tensor_bytes(lvl.decode_delta_values(dtype=torch.float32)))
        if self.overflow_keys.numel() > 0:
            h.update(_tensor_bytes(self.overflow_keys.float()))
            h.update(_tensor_bytes(self.overflow_values.float()))
        return h.hexdigest()

    def to(self, device: torch.device | str) -> "SparseLatticeDelta":
        dev = torch.device(device)
        ds = self.delta_state

        def _mv(t: torch.Tensor) -> torch.Tensor:
            return t.to(dev)

        heads = [
            SparseDeltaHead(
                h.head_id,
                h.coord_dim,
                h.value_dim,
                h.sig_dim,
                {d: SparseDeltaLevel(**_map_tensors(lvl.__dict__, _mv)) for d, lvl in h.levels.items()},
            )
            for h in ds.heads
        ]
        new_ds = SparseDeltaLattice(
            heads,
            ds.coord_dim,
            ds.value_dim,
            ds.depths,
            ds.sig_dim,
            ds.eps,
            ds.router_fingerprint,
            dict(ds.metadata),
        )
        return SparseLatticeDelta(
            config=self.config,
            delta_state=new_ds,
            router_fingerprint=self.router_fingerprint,
            scopes=self.scopes,
            overflow_keys=self.overflow_keys.to(dev),
            overflow_values=self.overflow_values.to(dev),
            overflow_omegas=self.overflow_omegas.to(dev),
            raw_keys=self.raw_keys,
            raw_values=self.raw_values,
            metadata=dict(self.metadata),
        )

    def to_bank(self, base_bank: DifferentiableLatticeMemory) -> DifferentiableLatticeMemory:
        dev = base_bank.main_state.device
        layer = DifferentiableLatticeMemory(
            base_bank.config, router=base_bank.router, device=dev, allocate_state=False
        )
        _copy_bank_aux(layer, base_bank)
        layer.main_state = _signed_delta_to_memory_state(
            self.delta_state,
            base_bank.config,
            device=dev,
            overflow_keys=self.overflow_keys,
            overflow_values=self.overflow_values,
            overflow_omegas=self.overflow_omegas,
        )
        layer.delta_state = LatticeMemoryState.empty(
            base_bank.config, device=dev, deep_table_size=256
        )
        if self.raw_keys is not None and self.raw_values is not None and self.raw_keys.numel() > 0:
            layer.append_kv_log(
                self.raw_keys, self.raw_values, torch.ones(self.raw_keys.shape[0])
            )
        return layer

    def _payload(self, *, quantize_graded: bool = False) -> dict[str, Any]:
        delta_obj = self.delta_state

        def _cpu(t: torch.Tensor) -> torch.Tensor:
            return t.detach().cpu()

        if quantize_graded:
            empty_heads = [
                LatticeHeadTable(
                    h.head_id,
                    h.coord_dim,
                    h.value_dim,
                    {},
                    h.sig_dim,
                    self.config.dense_max_depth,
                    geometry="simplex",
                )
                for h in delta_obj.heads
            ]
            empty_st = LatticeState(
                empty_heads,
                delta_obj.coord_dim,
                delta_obj.value_dim,
                delta_obj.depths,
                delta_obj.sig_dim,
                self.config.dense_max_depth,
                self.router_fingerprint,
                geometry="simplex",
            )
            applied = apply_lattice_state_delta(empty_st, delta_obj, prune_zero_eps=0.0)
            delta_obj = extract_lattice_state_delta(
                applied,
                empty_st,
                eps=0.0,
                quantize_mode="graded",
                shallow_max_depth=self.config.dense_max_depth,
                mid_max_depth=16,
            )
        dt = torch.float16 if quantize_graded else torch.float32
        serialized_heads = [
            {
                "head_id": h.head_id,
                "coord_dim": h.coord_dim,
                "value_dim": h.value_dim,
                "sig_dim": h.sig_dim,
                "levels": {
                    int(d): _map_tensors(lvl.__dict__, _cpu)
                    for d, lvl in sorted(h.levels.items())
                },
            }
            for h in delta_obj.heads
        ]
        return {
            "schema": LATTICE_DELTA_SCHEMA_MIXED if quantize_graded else LATTICE_DELTA_SCHEMA,
            "config": self.config.to_dict(),
            "router_fingerprint": self.router_fingerprint,
            "scopes": list(self.scopes),
            "metadata": dict(self.metadata),
            "delta_state": {
                "coord_dim": delta_obj.coord_dim,
                "value_dim": delta_obj.value_dim,
                "depths": list(delta_obj.depths),
                "sig_dim": delta_obj.sig_dim,
                "eps": delta_obj.eps,
                "router_fingerprint": delta_obj.router_fingerprint,
                "heads": serialized_heads,
            },
            "overflow_keys": self.overflow_keys.detach().cpu().to(dt),
            "overflow_values": self.overflow_values.detach().cpu().to(dt),
            "overflow_omegas": self.overflow_omegas.detach().cpu(),
            "raw_keys": None if self.raw_keys is None else self.raw_keys.detach().cpu().to(torch.float16),
            "raw_values": None if self.raw_values is None else self.raw_values.detach().cpu().to(torch.float16),
        }

    def save(self, path: str | Path) -> Path:
        return _atomic_save(self._payload(quantize_graded=False), Path(path))

    def save_mixed_precision(self, path: str | Path) -> Path:
        return _atomic_save(self._payload(quantize_graded=True), Path(path))

    @classmethod
    def from_payload(
        cls,
        payload: Mapping[str, Any],
        *,
        device: str | torch.device | None = None,
    ) -> "SparseLatticeDelta":
        schema = str(payload.get("schema") or "")
        if schema not in (LATTICE_DELTA_SCHEMA, LATTICE_DELTA_SCHEMA_MIXED):
            raise ValueError(f"Unsupported sparse lattice delta schema: {payload.get('schema')!r}")
        rds = payload["delta_state"]
        heads = [
            SparseDeltaHead(
                int(rh["head_id"]),
                int(rh["coord_dim"]),
                int(rh["value_dim"]),
                int(rh["sig_dim"]),
                {int(d): SparseDeltaLevel(**rl) for d, rl in rh["levels"].items()},
            )
            for rh in rds["heads"]
        ]
        ds = SparseDeltaLattice(
            heads,
            int(rds["coord_dim"]),
            int(rds["value_dim"]),
            tuple(int(d) for d in rds["depths"]),
            int(rds["sig_dim"]),
            float(rds.get("eps", 1e-6)),
            str(rds.get("router_fingerprint", "")),
        )
        raw_k = payload.get("raw_keys")
        raw_v = payload.get("raw_values")
        delta = cls(
            config=LatticeConfig.from_dict(payload["config"]),
            delta_state=ds,
            router_fingerprint=str(payload.get("router_fingerprint", "")),
            scopes=tuple(str(s) for s in (payload.get("scopes") or ())),
            overflow_keys=payload["overflow_keys"].float(),
            overflow_values=payload["overflow_values"].float(),
            overflow_omegas=payload["overflow_omegas"].float(),
            raw_keys=None if raw_k is None else raw_k.float(),
            raw_values=None if raw_v is None else raw_v.float(),
            metadata=dict(payload.get("metadata") or {}),
        )
        return delta.to(device) if device is not None else delta

    @classmethod
    def load(
        cls,
        path: str | Path,
        *,
        device: str | torch.device | None = None,
    ) -> "SparseLatticeDelta":
        payload = torch.load(Path(path), map_location="cpu", weights_only=True)
        return cls.from_payload(payload, device=device)


class LatticePositionKB(nn.Module):
    """NatLang serving adapter over ``lattice_memory.DifferentiableLatticeMemory``."""

    def __init__(
        self,
        config: LatticeConfig,
        *,
        scopes: Sequence[str] = ("default",),
        metadata: Mapping[str, Any] | None = None,
        bank: DifferentiableLatticeMemory | None = None,
        device: torch.device | str | None = None,
    ) -> None:
        super().__init__()
        self.config = config
        if bank is not None:
            self.bank = bank
        else:
            core_cfg = config.to_core_config(
                deep_table_size=min(config.deep_table_size, 4096),
                delta_table_size=min(config.delta_table_size, 1024),
            )
            self.bank = DifferentiableLatticeMemory(core_cfg, device=device)
        self.scopes: tuple[str, ...] = ()
        self.scope_to_id: dict[str, int] = {}
        self._set_scopes(scopes)
        self.metadata: dict[str, Any] = dict(metadata or {})
        self.num_records: int = int(self.metadata.get("num_records", 0))
        self._revision = 0
        self._cached_state_fp: tuple[int, str] | None = None
        self._router_initialized = False
        self._scope_banks: dict[tuple[str, ...], DifferentiableLatticeMemory] = {}
        self._active_key_cache: dict[tuple[str, tuple[str, ...] | None], torch.Tensor] = {}
        self._log_keys = torch.zeros((0, int(config.key_dim)))
        self._log_values = torch.zeros((0, int(config.value_dim)))
        self._log_ids: list[str] = []
        self._log_scopes: list[str] = []
        self._log_packages: list[str] = []
        self._log_active: list[bool] = []
        self._lock = threading.Lock()
        self._tel: dict[str, int] = {}
        self.reset_telemetry()

    @property
    def router(self) -> DistributionalLatticeRouter:
        return self.bank.router

    @property
    def main_state(self) -> LatticeMemoryState:
        return self.bank.main_state

    @property
    def device(self) -> torch.device:
        return self.bank.main_state.device

    @property
    def revision(self) -> int:
        return int(self._revision)

    def router_fingerprint(self) -> str:
        return router_fingerprint(self.bank.router)

    def _set_scopes(self, scopes: Sequence[str]) -> None:
        self.scopes = tuple(dict.fromkeys(str(s) for s in scopes if str(s))) or ("default",)
        self.scope_to_id = {s: i for i, s in enumerate(self.scopes)}

    def _bump_revision(self, *, clear_scope_cache: bool = True) -> None:
        with self._lock:
            self._revision += 1
            self._cached_state_fp = None
            self._active_key_cache.clear()
            if clear_scope_cache:
                self._scope_banks.clear()

    def _reset_empty_bank(self) -> dict[str, Any]:
        self.bank.main_state.zero_()
        self.bank.delta_state.zero_()
        self.bank.clear_kv_log()
        self.bank._kv_log_complete = True
        self._bump_revision()
        return {"num_records": 0}

    def _ensure_bank_capacity(self, num_items: int) -> None:
        needed = _next_pow2(
            max(2048, int(num_items) * 8), minimum=2048, maximum=self.config.deep_table_size
        )
        if needed > int(self.bank.main_state.deep_packed_coords.shape[1]):
            old = self.bank
            self.bank = DifferentiableLatticeMemory(
                self.config.to_core_config(deep_table_size=needed),
                router=old.router,
                device=self.device,
            )
            _copy_bank_aux(self.bank, old)

    def _sync_threshold_to_bank(self, bank: DifferentiableLatticeMemory) -> None:
        bank.config.overflow_match_cos = _core_overflow_cos(self.config.overflow_match_threshold)
        bank.config.conflict_tier1_threshold = float(self.config.conflict_tier1_threshold)
        bank.config.conflict_tier2_threshold = float(self.config.conflict_tier2_threshold)
        sig_thr = float(self.config.signature_cos_threshold)
        bank.config.signature_cos_threshold = sig_thr - (0.1 if sig_thr < -0.5 else 0.0)

    def state_fingerprint(self) -> str:
        if self._cached_state_fp is not None and self._cached_state_fp[0] == self._revision:
            return self._cached_state_fp[1]
        h = hashlib.sha256(self.router_fingerprint().encode("utf-8"))
        meta_part = {
            "revision": self._revision,
            "num_records": self.num_records,
            "scopes": list(self.scopes),
            **{
                k: self.metadata.get(k)
                for k in ("source_sqlite_fingerprint", "database_id", "generation")
            },
        }
        h.update(json.dumps(meta_part, sort_keys=True, default=str).encode("utf-8"))
        st = self.bank.main_state
        for t in (st.dense_values, st.dense_mass):
            if t.numel() > 0:
                h.update(_tensor_bytes(t.float()))
        if st.overflow_count > 0:
            c = st.overflow_count
            h.update(_tensor_bytes(st.overflow_keys[:c].float()))
            h.update(_tensor_bytes(st.overflow_values[:c].float()))
        occ = st.deep_packed_coords != -1
        h.update(str(int(occ.sum().item())).encode("utf-8"))
        if bool(occ.any().item()):
            for arr in (
                st.deep_packed_coords[occ],
                st.deep_mass[occ].float(),
                st.deep_values[occ].float().sum(dim=0),
            ):
                h.update(_tensor_bytes(arr))
        fp = h.hexdigest()
        self._cached_state_fp = (self._revision, fp)
        return fp

    def kb_generation_token(self) -> str:
        return f"{self.state_fingerprint()[:24]}:rev{self._revision}:n{self.num_records}"

    def _compact_raw_log(self) -> None:
        """Physically strip all inactive/deleted entries from the in-memory raw KV log."""
        if all(self._log_active):
            return
        keep = [i for i, active in enumerate(self._log_active) if active]
        if not keep:
            self._log_keys = torch.zeros((0, int(self.config.key_dim)))
            self._log_values = torch.zeros((0, int(self.config.value_dim)))
            self._log_ids = []
            self._log_scopes = []
            self._log_packages = []
            self._log_active = []
            return
        idx = torch.tensor(keep, dtype=torch.long)
        self._log_keys = self._log_keys[idx].clone()
        self._log_values = self._log_values[idx].clone()
        self._log_ids = [self._log_ids[i] for i in keep]
        self._log_scopes = [self._log_scopes[i] for i in keep]
        self._log_packages = [self._log_packages[i] for i in keep]
        self._log_active = [True] * len(keep)

    def active_log_records(
        self,
        scopes: Sequence[str] | None = None,
    ) -> tuple[torch.Tensor, torch.Tensor, list[str], list[str], list[str]]:
        ss = set(scopes) if scopes is not None else None
        keep = [
            i
            for i, active in enumerate(self._log_active)
            if active and (ss is None or self._log_scopes[i] in ss)
        ]
        if not keep:
            return (
                torch.zeros((0, self.config.key_dim)),
                torch.zeros((0, self.config.value_dim)),
                [],
                [],
                [],
            )
        idx = torch.tensor(keep, dtype=torch.long)
        return (
            self._log_keys[idx].clone(),
            self._log_values[idx].clone(),
            [self._log_ids[i] for i in keep],
            [self._log_scopes[i] for i in keep],
            [self._log_packages[i] for i in keep],
        )

    def _active_keys_norm_on_device(
        self,
        device: torch.device,
        scopes: tuple[str, ...] | None = None,
    ) -> torch.Tensor:
        scope_key = tuple(sorted(scopes)) if scopes is not None else None
        cache_key = (str(device), scope_key)
        with self._lock:
            cached = self._active_key_cache.get(cache_key)
        if cached is not None:
            return cached
        k_act, _, _, _, _ = self.active_log_records(scopes=scope_key)
        if k_act.shape[0] == 0:
            normed = torch.zeros((0, int(self.config.key_dim)), device=device, dtype=torch.float32)
        else:
            normed = F.normalize(k_act.to(device=device, dtype=torch.float32), dim=-1, eps=1e-8)
        with self._lock:
            self._active_key_cache[cache_key] = normed
        return normed

    def _raw_log_payload(self, *, fp16: bool = False) -> dict[str, Any]:
        """Serialize ONLY active records — deleted secrets are never written to disk (Item 9d)."""
        k_act, v_act, ids_act, sc_act, pkg_act = self.active_log_records()
        dt = torch.float16 if fp16 else torch.float32
        return {
            "keys": k_act.detach().cpu().to(dt),
            "values": v_act.detach().cpu().to(dt),
            "ids": list(ids_act),
            "scopes": list(sc_act),
            "packages": list(pkg_act),
            "active": [True] * len(ids_act),
        }

    def _restore_raw_log(self, rl: Mapping[str, Any] | None) -> None:
        if not (isinstance(rl, Mapping) and "keys" in rl and "values" in rl):
            return
        self._log_keys = rl["keys"].detach().cpu().float()
        self._log_values = rl["values"].detach().cpu().float()
        n = int(self._log_keys.shape[0])
        self._log_ids = [str(x) for x in rl.get("ids", ())]
        self._log_scopes = [str(x) for x in rl.get("scopes", ())]
        self._log_packages = [str(x) for x in rl.get("packages", ())]
        raw_act = rl.get("active")
        self._log_active = [bool(x) for x in raw_act] if raw_act is not None else [True] * n
        self._compact_raw_log()

    @torch.no_grad()
    def _populate_batch_overflow(
        self,
        bank: DifferentiableLatticeMemory,
        state: LatticeMemoryState,
        kn: torch.Tensor,
        vf: torch.Tensor,
        om: torch.Tensor,
    ) -> int:
        """Populate exact overflow for a compiled batch while preserving distinct near-duplicates."""
        n_total = int(kn.shape[0])
        if n_total == 0 or bank.config.overflow_capacity <= 0:
            return 0
        pred_int = bank._raw_per_head_readout_on_states(
            [(state, 1.0)], kn, stochastic=False, chunk_size=4096
        ).mean(dim=1)
        pred_full = bank._project_up(pred_int).to(torch.float32)
        rel_res = (vf - pred_full).norm(dim=-1) / vf.norm(dim=-1).clamp_min(1.0)
        ovf_mask = rel_res > float(bank.config.overflow_threshold)
        if not bool(ovf_mask.any().item()):
            return 0
        # Ensure any distinct batch key within cos >= 0.98 of an overflow key is also stored in
        # overflow so a neighbor's overflow slot can never shadow a distinct key in the same batch.
        if n_total <= 8192 and not bool(ovf_mask.all().item()):
            ovf_k = kn[ovf_mask]
            near_ovf = torch.zeros(n_total, device=kn.device, dtype=torch.bool)
            for s in range(0, n_total, 2048):
                e = min(n_total, s + 2048)
                near_ovf[s:e] = (kn[s:e] @ ovf_k.transpose(0, 1)).amax(dim=-1) >= 0.98
            ovf_mask = ovf_mask | near_ovf
        # Use strict near-identity deduplication (0.99999) inside a single compiled batch so
        # distinct near-duplicate records (cos=0.9995, 0.998, 0.9936) never overwrite each other.
        return state.upsert_overflow(
            kn[ovf_mask], vf[ovf_mask], om[ovf_mask], cos_threshold=0.99999
        )

    def _get_bank_for_scopes(self, matched_scopes: tuple[str, ...]) -> DifferentiableLatticeMemory:
        cache_key = tuple(sorted(matched_scopes))
        with self._lock:
            cached = self._scope_banks.get(cache_key)
        if cached is not None:
            return cached
        k_sub, v_sub, _, _, _ = self.active_log_records(scopes=cache_key)
        dev = self.device
        cap = _next_pow2(
            max(512, int(k_sub.shape[0]) * 8), minimum=512, maximum=self.config.deep_table_size
        )
        sub = DifferentiableLatticeMemory(
            self.config.to_core_config(deep_table_size=cap, delta_table_size=min(cap, 1024)),
            router=self.bank.router,
            device=dev,
        )
        _copy_bank_aux(sub, self.bank)
        if k_sub.shape[0] > 0:
            kn = F.normalize(k_sub.to(device=dev, dtype=torch.float32), dim=-1, eps=1e-8)
            vf = v_sub.to(device=dev, dtype=torch.float32)
            om = torch.ones(kn.shape[0], device=dev)
            sub.main_state = sub._solve_state_from_kv(
                kn, vf, om, populate_overflow=False, target_state=sub.main_state
            )
            self._populate_batch_overflow(sub, sub.main_state, kn, vf, om)
        self._sync_threshold_to_bank(sub)
        with self._lock:
            self._scope_banks[cache_key] = sub
        return sub

    def reset_telemetry(self) -> None:
        with self._lock:
            self._tel = {
                k: 0
                for k in (
                    "queries",
                    "tokens",
                    "t0",
                    "t1",
                    "t2",
                    "hits",
                    "misses",
                    "ov_hits",
                    "deep_probes",
                )
            }

    def _record_telemetry(
        self,
        tier_used: torch.Tensor,
        hit_mask: torch.Tensor,
        ovf_mask: torch.Tensor,
        deep_probes: int,
    ) -> None:
        tf = tier_used.detach().reshape(-1)
        hf = hit_mask.detach().bool().reshape(-1)
        of = ovf_mask.detach().bool().reshape(-1)
        nt = int(hf.numel())
        nh = int(hf.sum().item())
        deltas = {
            "queries": 1,
            "tokens": nt,
            "t0": int((tf <= 0).sum().item()),
            "t1": int((tf == 1).sum().item()),
            "t2": int((tf >= 2).sum().item()),
            "hits": nh,
            "misses": nt - nh,
            "ov_hits": int(of.sum().item()),
            "deep_probes": int(deep_probes),
        }
        with self._lock:
            for k, v in deltas.items():
                self._tel[k] += v

    def telemetry(self) -> dict[str, Any]:
        with self._lock:
            t = dict(self._tel)
        denom = float(t["tokens"]) if t["tokens"] > 0 else 1.0
        tbl = self.bank.table_telemetry()

        def _rate(key: str) -> float:
            return (t[key] / denom) if t["tokens"] else 0.0

        return {
            "total_queries": t["queries"],
            "total_tokens": t["tokens"],
            "tier0_only_tokens": t["t0"],
            "tier1_tokens": t["t1"],
            "tier2_tokens": t["t2"],
            "tier0_only_frac": _rate("t0"),
            "tier1_frac": _rate("t1"),
            "tier2_frac": _rate("t2"),
            "hits": t["hits"],
            "misses": t["misses"],
            "hit_rate": _rate("hits"),
            "miss_abstention_rate": _rate("misses"),
            "overflow_hits": t["ov_hits"],
            "deep_table_probes": t["deep_probes"],
            "dense_populated_nodes": int(tbl["dense_populated_nodes"]),
            "deep_nodes_active": int(tbl["deep_populated_nodes"]),
            "deep_table_capacity": int(tbl["deep_capacity"]),
            "deep_table_load_factor": float(tbl["deep_load_factor"]),
            "overflow_entries": int(tbl["overflow_count"]),
            "depths": list(self.config.dyadic_depths),
            "num_heads": self.config.num_heads,
            "simplex_dim": self.config.simplex_dim,
            "num_records": self.num_records,
        }

    def _solve_into_main_state(
        self,
        kn: torch.Tensor,
        vf: torch.Tensor,
        rec_ids: list[str],
        *,
        pcg_steps: int | None,
        populate_overflow: bool,
    ) -> None:
        om = torch.ones(kn.shape[0], device=kn.device)
        steps = self.config.pcg_steps if pcg_steps is None else int(pcg_steps)
        self.bank.delta_state.zero_()
        self.bank.main_state = self.bank._solve_state_from_kv(
            kn,
            vf,
            om,
            pcg_steps=steps,
            populate_overflow=False,
            target_state=self.bank.main_state,
        )
        if populate_overflow:
            self._populate_batch_overflow(self.bank, self.bank.main_state, kn, vf, om)
        self.bank.clear_kv_log()
        self.bank.append_kv_log(
            kn, vf, om, source_ids=rec_ids, in_main=True, deduplicate=False
        )
        self.bank._kv_log_complete = True
        self._sync_threshold_to_bank(self.bank)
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
        init_router: bool = True,
        pcg_steps: int | None = None,
        populate_overflow: bool = True,
        **_: Any,
    ) -> dict[str, Any]:
        dev = self.device
        kn = F.normalize(keys.to(device=dev, dtype=torch.float32), dim=-1, eps=1e-8)
        vf = values.to(device=dev, dtype=torch.float32)
        n = int(kn.shape[0])
        rec_ids = (
            [str(x) for x in record_ids] if record_ids is not None else [f"rec_{i}" for i in range(n)]
        )
        rec_scopes = (
            [str(x) for x in scopes_per_record]
            if scopes_per_record is not None
            else [self.scopes[0]] * n
        )
        rec_pkgs = [str(x) for x in packages] if packages is not None else [""] * n
        if rec_scopes:
            self._set_scopes([*self.scopes, *rec_scopes])
        self._log_keys = kn.detach().cpu().clone()
        self._log_values = vf.detach().cpu().clone()
        self._log_ids = list(rec_ids)
        self._log_scopes = list(rec_scopes)
        self._log_packages = list(rec_pkgs)
        self._log_active = [True] * n
        self.num_records = self.metadata["num_records"] = n
        if n == 0:
            return self._reset_empty_bank()
        self._ensure_bank_capacity(n)
        if init_router:
            self.bank.router.init_from_keys(kn)
            self._router_initialized = True
        self._solve_into_main_state(
            kn, vf, rec_ids, pcg_steps=pcg_steps, populate_overflow=populate_overflow
        )
        return {
            "num_records": n,
            "deep_nodes_active": self.bank.main_state.num_populated_deep_nodes,
        }

    @torch.no_grad()
    def append_kv(
        self,
        keys: torch.Tensor,
        values: torch.Tensor,
        *,
        scopes: str | Sequence[str] | None = None,
        record_ids: Sequence[int | str] | None = None,
        packages: Sequence[str] | None = None,
        decay: float = 1.0,
        pcg_steps: int | None = None,
        **_: Any,
    ) -> dict[str, Any]:
        """Precision-anchored incremental upsert (C1/Item 1) with keyed overflow & log hygiene."""
        dev = self.device
        kn = F.normalize(keys.to(device=dev, dtype=torch.float32), dim=-1, eps=1e-8)
        vf = values.to(device=dev, dtype=torch.float32)
        n_new = int(kn.shape[0])
        if n_new == 0:
            return {"added": 0, "num_records": self.num_records}
        if not self._router_initialized and self.num_records == 0:
            self.bank.router.init_from_keys(kn)
            self._router_initialized = True

        base_idx = len(self._log_ids)
        rec_ids = (
            [str(x) for x in record_ids]
            if record_ids is not None
            else [f"rec_{base_idx + i}" for i in range(n_new)]
        )
        if scopes is None:
            rec_scopes = [self.scopes[0]] * n_new
        elif isinstance(scopes, str):
            rec_scopes = [scopes] * n_new
        elif len(scopes) == n_new:
            rec_scopes = [str(s) for s in scopes]
        else:
            rec_scopes = [str(scopes[0])] * n_new
        rec_pkgs = [str(x) for x in packages] if packages is not None else [""] * n_new
        self._set_scopes([*self.scopes, *rec_scopes])

        # Identify existing log rows superseded either by matching record_id OR by matching key
        # (cos >= 0.98 within the same scope) so rewriting a key deduplicates cleanly in-place!
        kn_cpu = kn.detach().cpu()
        vf_cpu = vf.detach().cpu()
        new_id_set = set(rec_ids)
        superseded: list[bool] = [False] * len(self._log_active)
        if self._log_active:
            for i, active in enumerate(self._log_active):
                if active and self._log_ids[i] in new_id_set:
                    superseded[i] = True
            if self._log_keys.shape[0] > 0:
                ex_norm = F.normalize(self._log_keys.float(), dim=-1, eps=1e-8)
                sims = ex_norm @ kn_cpu.transpose(0, 1)  # (N_ex, n_new)
                best_sim, best_j = sims.max(dim=-1)
                for i in (best_sim >= 0.98).nonzero(as_tuple=False).squeeze(-1).tolist():
                    if self._log_active[i] and self._log_scopes[i] == rec_scopes[int(best_j[i])]:
                        superseded[i] = True

        replaced_idx = [i for i, drop in enumerate(superseded) if drop]
        replaced_old_keys = (
            self._log_keys[torch.tensor(replaced_idx, dtype=torch.long)].to(dev)
            if replaced_idx
            else None
        )

        # Purge any stale overflow entries for both the incoming keys and any superseded old keys.
        self._sync_threshold_to_bank(self.bank)
        self.bank.main_state.purge_overflow_keys(kn, cos_threshold=0.98)
        self.bank.delta_state.purge_overflow_keys(kn, cos_threshold=0.98)
        if replaced_old_keys is not None and replaced_old_keys.numel() > 0:
            self.bank.main_state.purge_overflow_keys(replaced_old_keys, cos_threshold=0.98)
            self.bank.delta_state.purge_overflow_keys(replaced_old_keys, cos_threshold=0.98)

        steps = self.config.pcg_steps if pcg_steps is None else int(pcg_steps)
        self.bank.write_delta(
            kn, vf, check_overflow=True, record_for_compaction=True, source_ids=rec_ids
        )
        self.bank.compact_delta(
            decay=float(decay), pcg_steps=steps, populate_overflow=True
        )

        # Update lossless raw KV log in-place without keeping stale copies.
        for i in replaced_idx:
            self._log_active[i] = False
        self._compact_raw_log()
        self._log_keys = torch.cat((self._log_keys, kn_cpu), dim=0)
        self._log_values = torch.cat((self._log_values, vf_cpu), dim=0)
        self._log_ids.extend(rec_ids)
        self._log_scopes.extend(rec_scopes)
        self._log_packages.extend(rec_pkgs)
        self._log_active.extend([True] * n_new)
        self.num_records = self.metadata["num_records"] = len(self._log_active)
        self._bump_revision()
        return {"added": n_new, "num_records": self.num_records}

    @torch.no_grad()
    def add_overflow(
        self,
        keys: torch.Tensor,
        values: torch.Tensor,
        *,
        omegas: torch.Tensor | None = None,
    ) -> int:
        dev = self.device
        kn = F.normalize(keys.to(device=dev, dtype=torch.float32), dim=-1, eps=1e-8)
        om = (
            torch.ones(kn.shape[0], device=dev)
            if omegas is None
            else omegas.to(device=dev, dtype=torch.float32)
        )
        added = self.bank.main_state.upsert_overflow(
            kn, values.to(device=dev, dtype=torch.float32), om, cos_threshold=0.99999
        )
        self._bump_revision(clear_scope_cache=False)
        return added

    @torch.no_grad()
    def _rebuild_from_active_log(self, *, pcg_steps: int | None = None) -> dict[str, Any]:
        dev = self.device
        k_act, v_act, ids_act, sc_act, _ = self.active_log_records()
        n_act = int(k_act.shape[0])
        self.num_records = self.metadata["num_records"] = n_act
        if n_act == 0:
            return self._reset_empty_bank()
        self._set_scopes(sc_act)
        kn = F.normalize(k_act.to(device=dev, dtype=torch.float32), dim=-1, eps=1e-8)
        vf = v_act.to(device=dev, dtype=torch.float32)
        self._solve_into_main_state(
            kn, vf, ids_act, pcg_steps=pcg_steps, populate_overflow=True
        )
        return {"num_records": n_act}

    @torch.no_grad()
    def delete(
        self,
        record_ids: int | str | Sequence[int | str],
        *,
        pcg_steps: int | None = None,
        **_: Any,
    ) -> int:
        return self.unlearn(record_ids=record_ids, pcg_steps=pcg_steps)

    @torch.no_grad()
    def unlearn(
        self,
        *,
        scope: str | Sequence[str] | None = None,
        package: str | Sequence[str] | None = None,
        record_ids: int | str | Sequence[int | str] | None = None,
        keys: torch.Tensor | None = None,
        key_match_threshold: float = 0.98,
        pcg_steps: int | None = None,
        **_: Any,
    ) -> int:
        """Real delete & unlearn (N5/Item 9d): permanently strip from log & rebuild with frozen router."""
        if not self._log_active:
            return 0

        def _to_set(x: int | str | Sequence[int | str] | None) -> set[str] | None:
            if x is None:
                return None
            if isinstance(x, (int, str)):
                return {str(x)}
            return {str(v) for v in x}

        sc_set = _to_set(scope)
        pkg_set = _to_set(package)
        id_set = _to_set(record_ids)
        k_drop: list[bool] | None = None
        if keys is not None and keys.numel() > 0 and self._log_keys.shape[0] > 0:
            log_kn = F.normalize(self._log_keys.float(), dim=-1, eps=1e-8)
            q_kn = F.normalize(
                keys.detach().cpu().float().reshape(-1, self.config.key_dim), dim=-1, eps=1e-8
            )
            k_drop = ((log_kn @ q_kn.transpose(0, 1)).max(dim=-1).values >= float(key_match_threshold)).tolist()

        drop_idx = [
            i
            for i, active in enumerate(self._log_active)
            if active
            and (
                (sc_set is not None and self._log_scopes[i] in sc_set)
                or (pkg_set is not None and self._log_packages[i] in pkg_set)
                or (id_set is not None and self._log_ids[i] in id_set)
                or (k_drop is not None and k_drop[i])
            )
        ]
        if not drop_idx:
            return 0
        for i in drop_idx:
            self._log_active[i] = False
        self._compact_raw_log()
        self._rebuild_from_active_log(pcg_steps=pcg_steps)
        return len(drop_idx)

    @torch.no_grad()
    def apply_drift_coupled_decay(
        self,
        probe_keys: torch.Tensor,
        prev_paths: torch.Tensor | None = None,
        *,
        drift_coeff: float = 2.0,
    ) -> tuple[torch.Tensor, dict[str, float]]:
        curr_paths, metrics = self.bank.apply_drift_coupled_decay(
            probe_keys, prev_paths, drift_coeff=drift_coeff
        )
        if metrics.get("delta_p", 0.0) > 0.0:
            self._bump_revision(clear_scope_cache=False)
        return curr_paths, metrics

    def fit_residual_delta(
        self,
        keys: torch.Tensor,
        values: torch.Tensor,
        *,
        scopes: str | Sequence[str] | None = None,
        metadata: Mapping[str, Any] | None = None,
        pcg_steps: int | None = None,
        **_: Any,
    ) -> SparseLatticeDelta:
        return fit_residual_delta(
            self, keys, values, scopes=scopes, metadata=metadata, pcg_steps=pcg_steps
        )

    def _empty_with_telemetry(self, query: torch.Tensor, record_telemetry: bool) -> LatticeReadout:
        ro0 = _empty_readout(query, self.config)
        if record_telemetry:
            self._record_telemetry(ro0.tier_used, ro0.hit_mask, ro0.overflow_hit_mask, 0)
        return ro0

    def _apply_high_conflict_ood_gate(
        self,
        ro: LatticeReadout,
        q_flat: torch.Tensor,
        active_keys_norm: torch.Tensor | None,
    ) -> LatticeReadout:
        """Abstain cleanly on unseen keys inside high-conflict clusters (Item 5)."""
        if (
            float(self.config.signature_cos_threshold) < 0.0
            or float(self.config.clustered_ood_key_cos_threshold) <= 0.0
            or active_keys_norm is None
            or active_keys_norm.shape[0] == 0
        ):
            return ro
        hit_flat = ro.hit_mask.reshape(-1)
        ovf_flat = ro.overflow_hit_mask.reshape(-1)
        max_conf = ro.slot_conflict.reshape(-1, ro.slot_conflict.shape[-1]).amax(dim=-1)
        need_check = hit_flat & (~ovf_flat) & (max_conf > float(self.config.conflict_tier2_threshold))
        if not bool(need_check.any().item()):
            return ro
        check_idx = need_check.nonzero(as_tuple=False).squeeze(-1)
        q_sub = F.normalize(q_flat.index_select(0, check_idx), dim=-1, eps=1e-8)
        max_cos = _max_cosine_to_bank(q_sub, active_keys_norm)
        bad_sub = max_cos < float(self.config.clustered_ood_key_cos_threshold)
        if not bool(bad_sub.any().item()):
            return ro
        reject_flat = torch.zeros_like(hit_flat)
        reject_flat[check_idx[bad_sub]] = True
        return _zero_readout_mask(ro, reject_flat)

    def _read_bank(
        self,
        bank: DifferentiableLatticeMemory,
        query: torch.Tensor,
        *,
        uncertainty: torch.Tensor | None,
        force_max_tier: int | None,
        iterative_deepening: bool | None,
        active_keys_norm: torch.Tensor | None = None,
    ) -> tuple[LatticeReadout, int]:
        max_depth, use_id = _read_opts(
            self.config, force_max_tier, iterative_deepening, uncertainty
        )
        dev = bank.main_state.device
        q_in = query.to(device=dev, dtype=torch.float32)
        unc_in = None if uncertainty is None else uncertainty.to(device=dev, dtype=torch.float32)
        core_ro = bank.read_uncollapsed(
            q_in,
            max_depth=max_depth,
            iterative_deepening=use_id,
            uncertainty=unc_in,
            stochastic=False,
        )
        q_flat = q_in.reshape(-1, self.config.key_dim)
        ovf_hit = torch.zeros(q_flat.shape[0], device=dev, dtype=torch.bool)
        has_ovf = bank.main_state.overflow_count > 0 or bank.delta_state.overflow_count > 0
        tier2_allowed = (not use_id and (max_depth is None or max_depth > 16)) or (
            use_id and bool((core_ro.tier_reached >= 2).any().item())
        )
        if has_ovf and tier2_allowed:
            active_mask = (core_ro.tier_reached.reshape(-1) >= 2) if use_id else None
            _, ovf_gate = bank._query_overflow(q_flat, active_mask=active_mask)
            ovf_hit = ovf_gate.squeeze(-1) > 0.0
        ro = _adapt_core_readout(
            core_ro, dense_max_depth=self.config.dense_max_depth, overflow_hit_mask=ovf_hit
        )
        ro = self._apply_high_conflict_ood_gate(ro, q_flat, active_keys_norm)
        return ro, core_ro.deep_table_lookups

    def read(
        self,
        query: torch.Tensor,
        *,
        uncertainty: torch.Tensor | None = None,
        force_max_tier: int | None = None,
        scope: str | Sequence[str] | None = None,
        iterative_deepening: bool | None = None,
        record_telemetry: bool = True,
    ) -> LatticeReadout:
        req_scopes = _norm_scopes(scope)
        active_bank = self.bank
        key_scopes: tuple[str, ...] | None = None
        if req_scopes is not None:
            matched = tuple(s for s in req_scopes if s in self.scope_to_id)
            if not matched:
                return self._empty_with_telemetry(query, record_telemetry)
            if set(matched) != set(self.scopes):
                active_bank = self._get_bank_for_scopes(matched)
                key_scopes = matched
        if not active_bank.main_state.has_writes and not active_bank.delta_state.has_writes:
            return self._empty_with_telemetry(query, record_telemetry)
        self._sync_threshold_to_bank(active_bank)
        active_keys_norm = self._active_keys_norm_on_device(
            active_bank.main_state.device, scopes=key_scopes
        )
        ro, probes = self._read_bank(
            active_bank,
            query,
            uncertainty=uncertainty,
            force_max_tier=force_max_tier,
            iterative_deepening=iterative_deepening,
            active_keys_norm=active_keys_norm,
        )
        if record_telemetry:
            self._record_telemetry(ro.tier_used, ro.hit_mask, ro.overflow_hit_mask, probes)
        return ro

    forward = read

    def to_lattice_state(self) -> LatticeState:
        return from_lattice_memory_state(
            self.bank.main_state, self.bank.config, router_fingerprint=self.router_fingerprint()
        )

    def checkpoint_payload(self) -> dict[str, Any]:
        return {
            "schema": LATTICE_SCHEMA_V3,
            "config": self.config.to_dict(),
            "bank_payload": self.bank._serialize_payload(),
            "scopes": list(self.scopes),
            "num_records": self.num_records,
            "revision": self._revision,
            "router_initialized": self._router_initialized,
            "raw_log": self._raw_log_payload(),
            "metadata": dict(self.metadata),
        }

    def save(self, path_or_dir: str | Path) -> Path:
        p = Path(path_or_dir)
        target = (p / LATTICE_KB_FILENAMES[0]) if (p.is_dir() or not p.suffix) else p
        return _atomic_save(self.checkpoint_payload(), target)

    def export_matryoshka(self, *, max_depth: int = 4) -> "LatticePositionKB":
        kept = tuple(d for d in self.config.dyadic_depths if d <= int(max_depth))
        if not kept:
            raise ValueError(f"No configured depths <= max_depth={max_depth}")
        trunc_st, _ = truncate_lattice_depth(self.to_lattice_state(), max_depth=int(max_depth))
        cfg_d = {
            **self.config.to_dict(),
            "dyadic_depths": list(kept),
            "dense_max_depth": min(self.config.dense_max_depth, int(max_depth)),
        }
        if all(d <= cfg_d["dense_max_depth"] for d in kept):
            cfg_d["deep_table_size"] = 256
        out = LatticePositionKB(
            LatticeConfig.from_dict(cfg_d),
            scopes=self.scopes,
            metadata={**self.metadata, "matryoshka_max_depth": int(max_depth)},
            device=self.device,
        )
        out.bank.router.load_state_dict(self.bank.router.state_dict(), strict=True)
        k_idx = [self.config.dyadic_depths.index(d) for d in kept]
        with torch.no_grad():
            out.bank.sig_proj.copy_(self.bank.sig_proj)
            out.bank.log_mass_tau.copy_(self.bank.log_mass_tau[k_idx])
            out.bank.sig_cos_tau.copy_(self.bank.sig_cos_tau[k_idx])
        out.bank.main_state = to_lattice_memory_state(trunc_st, out.bank.config).to(
            device=self.device
        )
        out.num_records = self.num_records
        out._router_initialized = self._router_initialized
        out._restore_raw_log(self._raw_log_payload())
        return out

    def prune_by_energy(
        self,
        *,
        target_density: float = 0.5,
        absorb_to_parent: bool = True,
    ) -> tuple["LatticePositionKB", PruningReport]:
        pruned_st, report = prune_lattice_by_energy(
            self.to_lattice_state(),
            target_density=target_density,
            absorb_to_parent=absorb_to_parent,
        )
        out = LatticePositionKB(
            LatticeConfig.from_dict(self.config.to_dict()),
            scopes=self.scopes,
            metadata={**self.metadata, "pruning_report": report.to_dict()},
            bank=self.bank.clone_lattice(share_router=False),
        )
        out.bank.main_state = to_lattice_memory_state(
            pruned_st, out.bank.config, template=self.bank.main_state
        ).to(device=self.device)
        out.num_records = self.num_records
        out._router_initialized = self._router_initialized
        out._restore_raw_log(self._raw_log_payload())
        return out, report

    def save_mixed_precision(self, path: str | Path) -> Path:
        qstate = quantize_lattice_graded(
            self.to_lattice_state(),
            shallow_max_depth=self.config.dense_max_depth,
            mid_max_depth=16,
        )
        st = self.bank.main_state
        c = st.overflow_count

        def _cpu(t: torch.Tensor) -> torch.Tensor:
            return t.detach().cpu()

        qs_heads = [
            {
                **{k: v for k, v in qh.__dict__.items() if k != "levels"},
                "levels": {
                    int(d): _map_tensors(qt.__dict__, _cpu) for d, qt in sorted(qh.levels.items())
                },
            }
            for qh in qstate.heads
        ]
        qs_dict = {
            **{k: v for k, v in qstate.__dict__.items() if k not in ("heads", "metadata")},
            "depths": list(qstate.depths),
            "heads": qs_heads,
        }
        payload = {
            "schema": LATTICE_SCHEMA_MIXED,
            "config": self.config.to_dict(),
            "core_config": self.bank.config.to_dict(),
            "module_state_dict": _map_tensors(dict(self.bank.state_dict()), _cpu),
            "quantized_state": qs_dict,
            "overflow_keys": st.overflow_keys[:c].detach().cpu().to(torch.float16),
            "overflow_values": st.overflow_values[:c].detach().cpu().to(torch.float16),
            "overflow_omegas": st.overflow_omegas[:c].detach().cpu(),
            "scopes": list(self.scopes),
            "num_records": self.num_records,
            "revision": self._revision,
            "router_initialized": self._router_initialized,
            "raw_log": self._raw_log_payload(fp16=True),
            "metadata": dict(self.metadata),
        }
        return _atomic_save(payload, Path(path))

    @classmethod
    def from_payload(
        cls,
        payload: Mapping[str, Any],
        *,
        device: str | torch.device | None = None,
    ) -> "LatticePositionKB":
        schema = str(payload.get("schema") or "")
        dev = torch.device(device or "cpu")
        cfg = LatticeConfig.from_dict(payload["config"])
        if schema == LATTICE_SCHEMA_V3:
            bp = payload["bank_payload"]
            bank = DifferentiableLatticeMemory(CoreLatticeConfig.from_dict(bp["config"]), device=dev)
            bank.load_state_dict(bp["module_state_dict"], strict=True)
            bank.main_state = LatticeMemoryState.from_state_dict(bp["main_state"]).to(device=dev)
            bank.delta_state = LatticeMemoryState.from_state_dict(bp["delta_state"]).to(device=dev)
            bank.geometry_fingerprint = str(bp.get("geometry_fingerprint", ""))
            bank._restore_kv_log_from_payload(bp)
        elif schema == LATTICE_SCHEMA_MIXED:
            bank = DifferentiableLatticeMemory(
                CoreLatticeConfig.from_dict(payload["core_config"]), device=dev
            )
            bank.load_state_dict(payload["module_state_dict"], strict=True)
            qs = payload["quantized_state"]
            qheads = [
                QuantizedHeadTable(
                    int(rh["head_id"]),
                    int(rh["coord_dim"]),
                    int(rh["value_dim"]),
                    int(rh["sig_dim"]),
                    int(rh["dense_max_depth"]),
                    {int(k): float(v) for k, v in rh["level_scales"].items()},
                    {int(d): QuantizedLevelTable(**rt) for d, rt in rh["levels"].items()},
                    rh.get("geometry", "simplex"),
                )
                for rh in qs["heads"]
            ]
            qstate = QuantizedLatticeState(
                heads=qheads,
                coord_dim=int(qs["coord_dim"]),
                value_dim=int(qs["value_dim"]),
                depths=tuple(int(d) for d in qs["depths"]),
                sig_dim=int(qs["sig_dim"]),
                dense_max_depth=int(qs["dense_max_depth"]),
                shallow_max_depth=int(qs["shallow_max_depth"]),
                mid_max_depth=int(qs["mid_max_depth"]),
                router_fingerprint=str(qs["router_fingerprint"]),
                geometry=qs.get("geometry", "simplex"),
            )
            bank.main_state = to_lattice_memory_state(
                dequantize_lattice_graded(qstate, dtype=torch.float32), bank.config
            ).to(device=dev)
            ovf_k = payload.get("overflow_keys")
            if ovf_k is not None and ovf_k.numel() > 0:
                bank.main_state.upsert_overflow(
                    ovf_k.to(device=dev, dtype=torch.float32),
                    payload["overflow_values"].to(device=dev, dtype=torch.float32),
                    payload["overflow_omegas"].to(device=dev, dtype=torch.float32),
                    cos_threshold=0.99999,
                )
        else:
            raise ValueError(f"Unsupported lattice checkpoint schema: {schema!r}")

        kb = cls(
            cfg,
            scopes=payload.get("scopes") or ("default",),
            metadata=payload.get("metadata") or {},
            bank=bank,
        )
        kb.num_records = int(payload.get("num_records", kb.metadata.get("num_records", 0)))
        kb._revision = int(payload.get("revision", 0))
        kb._router_initialized = bool(payload.get("router_initialized", True))
        kb._restore_raw_log(payload.get("raw_log"))
        kb._sync_threshold_to_bank(kb.bank)
        return kb

    @classmethod
    def load(
        cls,
        path_or_dir: str | Path,
        *,
        device: str | torch.device | None = None,
    ) -> "LatticePositionKB":
        p = Path(path_or_dir)
        if p.is_dir():
            cand = next(
                (p / c for c in (*LATTICE_KB_FILENAMES, "checkpoint.pt") if (p / c).is_file()),
                None,
            )
            if cand is None:
                raise FileNotFoundError(f"No lattice checkpoint found inside directory {path_or_dir}")
            p = cand
        payload = torch.load(p, map_location="cpu", weights_only=True)
        return cls.from_payload(payload, device=device)


def _diff_overflow_rows(
    upd_st: LatticeMemoryState,
    base_st: LatticeMemoryState,
    *,
    key_dim: int,
    value_dim: int,
    eps: float,
) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
    """Return ONLY overflow rows in ``upd_st`` that are new or value-changed relative to ``base_st``."""
    c_upd = int(upd_st.overflow_count)
    if c_upd == 0:
        return (
            torch.zeros((0, key_dim)),
            torch.zeros((0, value_dim)),
            torch.zeros((0,)),
        )
    uk = upd_st.overflow_keys[:c_upd].float()
    uv = upd_st.overflow_values[:c_upd].float()
    uo = upd_st.overflow_omegas[:c_upd].float()
    c_base = int(base_st.overflow_count)
    if c_base == 0:
        return uk.clone(), uv.clone(), uo.clone()

    bk = base_st.overflow_keys[:c_base].to(device=uk.device, dtype=torch.float32)
    bv = base_st.overflow_values[:c_base].to(device=uv.device, dtype=torch.float32)
    keep = torch.ones(c_upd, device=uk.device, dtype=torch.bool)
    val_tol = max(float(eps), 1e-4)
    for start in range(0, c_upd, 1024):
        end = min(c_upd, start + 1024)
        sims = uk[start:end] @ bk.transpose(0, 1)
        best_sim, best_j = sims.max(dim=-1)
        matched = best_sim >= 0.98
        if bool(matched.any().item()):
            m_pos = matched.nonzero(as_tuple=False).squeeze(-1)
            bv_m = bv.index_select(0, best_j.index_select(0, m_pos))
            uv_m = uv[start:end].index_select(0, m_pos)
            rel_diff = (uv_m - bv_m).norm(dim=-1) / bv_m.norm(dim=-1).clamp_min(1.0)
            unchanged = rel_diff <= val_tol
            if bool(unchanged.any().item()):
                keep[start + m_pos[unchanged]] = False
    if not bool(keep.any().item()):
        return (
            torch.zeros((0, key_dim), device=uk.device),
            torch.zeros((0, value_dim), device=uv.device),
            torch.zeros((0,), device=uo.device),
        )
    return uk[keep].clone(), uv[keep].clone(), uo[keep].clone()


def _diff_raw_log_records(
    updated_kb: LatticePositionKB,
    base_kb: LatticePositionKB,
    *,
    eps: float,
) -> tuple[torch.Tensor | None, torch.Tensor | None]:
    """Return active ``(keys, values)`` present in ``updated_kb`` beyond ``base_kb``."""
    uk, uv, _, _, _ = updated_kb.active_log_records()
    if uk.shape[0] == 0:
        return None, None
    bk, bv, _, _, _ = base_kb.active_log_records()
    if bk.shape[0] == 0:
        return uk.clone(), uv.clone()
    uk_n = F.normalize(uk.float(), dim=-1, eps=1e-8)
    bk_n = F.normalize(bk.float(), dim=-1, eps=1e-8)
    keep = torch.ones(uk.shape[0], dtype=torch.bool)
    val_tol = max(float(eps), 1e-4)
    for start in range(0, uk.shape[0], 1024):
        end = min(uk.shape[0], start + 1024)
        sims = uk_n[start:end] @ bk_n.transpose(0, 1)
        best_sim, best_j = sims.max(dim=-1)
        matched = best_sim >= 0.98
        if bool(matched.any().item()):
            m_pos = matched.nonzero(as_tuple=False).squeeze(-1)
            bv_m = bv.index_select(0, best_j.index_select(0, m_pos))
            uv_m = uv[start:end].index_select(0, m_pos)
            rel_diff = (uv_m - bv_m).norm(dim=-1) / bv_m.norm(dim=-1).clamp_min(1.0)
            unchanged = rel_diff <= val_tol
            if bool(unchanged.any().item()):
                keep[start + m_pos[unchanged]] = False
    if not bool(keep.any().item()):
        return None, None
    return uk[keep].clone(), uv[keep].clone()


@torch.no_grad()
def extract_sparse_delta(
    updated_kb: LatticePositionKB,
    base_kb: LatticePositionKB,
    *,
    eps: float = 1e-6,
    scopes: Sequence[str] | str | None = None,
    metadata: Mapping[str, Any] | None = None,
) -> SparseLatticeDelta:
    """Extract a sparse package delta carrying ONLY changed lattice nodes & diff overflow rows."""
    delta_state = extract_lattice_state_delta(
        updated_kb.to_lattice_state(), base_kb.to_lattice_state(), eps=eps
    )
    ov_k, ov_v, ov_o = _diff_overflow_rows(
        updated_kb.bank.main_state,
        base_kb.bank.main_state,
        key_dim=updated_kb.config.key_dim,
        value_dim=updated_kb.config.value_dim,
        eps=eps,
    )
    raw_k, raw_v = _diff_raw_log_records(updated_kb, base_kb, eps=eps)
    norm_sc = _norm_delta_scopes(scopes)
    meta = dict(metadata or {})
    if norm_sc:
        meta["scopes"] = list(norm_sc)
    return SparseLatticeDelta(
        config=updated_kb.config,
        delta_state=delta_state,
        router_fingerprint=base_kb.router_fingerprint(),
        scopes=norm_sc,
        overflow_keys=ov_k,
        overflow_values=ov_v,
        overflow_omegas=ov_o,
        raw_keys=raw_k,
        raw_values=raw_v,
        metadata=meta,
    )


@torch.no_grad()
def _apply_signed_delta_to_kb(
    base_kb: LatticePositionKB,
    delta: SparseLatticeDelta,
    *,
    sign: float,
    inplace: bool = False,
) -> LatticePositionKB:
    delta_fn = apply_lattice_state_delta if sign > 0 else subtract_lattice_state_delta
    st_new = delta_fn(base_kb.to_lattice_state(), delta.delta_state)
    if inplace:
        target = base_kb
    else:
        target = LatticePositionKB(
            LatticeConfig.from_dict(base_kb.config.to_dict()),
            scopes=base_kb.scopes,
            metadata=dict(base_kb.metadata),
            bank=base_kb.bank.clone_lattice(share_router=False),
        )
        target._restore_raw_log(base_kb._raw_log_payload())
    target.bank.main_state = to_lattice_memory_state(
        st_new, target.bank.config, template=base_kb.bank.main_state
    ).to(device=target.device)

    if sign > 0:
        if delta.overflow_keys.numel() > 0:
            target.bank.main_state.upsert_overflow(
                delta.overflow_keys.to(target.device),
                delta.overflow_values.to(target.device),
                delta.overflow_omegas.to(target.device),
                cos_threshold=0.98,
            )
        add_k = delta.raw_keys if (delta.raw_keys is not None and delta.raw_keys.numel() > 0) else (
            delta.overflow_keys if delta.overflow_keys.numel() > 0 else None
        )
        add_v = delta.raw_values if (delta.raw_values is not None and delta.raw_values.numel() > 0) else (
            delta.overflow_values if delta.overflow_values.numel() > 0 else None
        )
        if add_k is not None and add_v is not None and add_k.shape[0] > 0:
            d_sc = delta.resolved_scopes()
            sc_label = d_sc[0] if (d_sc and d_sc[0] != "*") else target.scopes[0]
            n_add = int(add_k.shape[0])
            base_idx = len(target._log_ids)
            target._log_keys = torch.cat(
                (target._log_keys, F.normalize(add_k.detach().cpu().float(), dim=-1, eps=1e-8)),
                dim=0,
            )
            target._log_values = torch.cat(
                (target._log_values, add_v.detach().cpu().float()), dim=0
            )
            target._log_ids.extend(f"delta_{base_idx + i}" for i in range(n_add))
            target._log_scopes.extend([sc_label] * n_add)
            target._log_packages.extend([str(delta.metadata.get("package", ""))] * n_add)
            target._log_active.extend([True] * n_add)
    else:
        # ONLY purge overflow rows matching the subtracted delta (cos >= 0.98); NEVER wipe base!
        purge_parts: list[torch.Tensor] = []
        if delta.overflow_keys.numel() > 0:
            purge_parts.append(delta.overflow_keys.to(device=target.device, dtype=torch.float32))
        if delta.raw_keys is not None and delta.raw_keys.numel() > 0:
            purge_parts.append(delta.raw_keys.to(device=target.device, dtype=torch.float32))
        if purge_parts:
            purge_k = torch.cat(purge_parts, dim=0) if len(purge_parts) > 1 else purge_parts[0]
            if target.bank.main_state.overflow_count > 0:
                target.bank.main_state.purge_overflow_keys(purge_k, cos_threshold=0.98)
            if target._log_keys.shape[0] > 0:
                log_kn = F.normalize(target._log_keys.float(), dim=-1, eps=1e-8)
                pk_cpu = F.normalize(purge_k.detach().cpu().float(), dim=-1, eps=1e-8)
                drop = ((log_kn @ pk_cpu.transpose(0, 1)).amax(dim=-1) >= 0.98).tolist()
                for i, flag in enumerate(drop):
                    if flag:
                        target._log_active[i] = False
                target._compact_raw_log()

    target._router_initialized = base_kb._router_initialized
    target.num_records = len(target._log_active) if target._log_active else base_kb.num_records
    target._bump_revision()
    return target


def apply_sparse_delta(
    base_kb: LatticePositionKB,
    delta: SparseLatticeDelta,
    *,
    inplace: bool = False,
) -> LatticePositionKB:
    return _apply_signed_delta_to_kb(base_kb, delta, sign=1.0, inplace=inplace)


def subtract_sparse_delta(
    kb: LatticePositionKB,
    delta: SparseLatticeDelta,
    *,
    inplace: bool = False,
) -> LatticePositionKB:
    return _apply_signed_delta_to_kb(kb, delta, sign=-1.0, inplace=inplace)


@torch.no_grad()
def fit_residual_delta(
    base_kb: LatticePositionKB,
    keys: torch.Tensor,
    values: torch.Tensor,
    *,
    scopes: str | Sequence[str] | None = None,
    metadata: Mapping[str, Any] | None = None,
    pcg_steps: int | None = None,
    **_: Any,
) -> SparseLatticeDelta:
    dev = base_kb.device
    kn = F.normalize(keys.to(device=dev, dtype=torch.float32), dim=-1, eps=1e-8)
    vf = values.to(device=dev, dtype=torch.float32)
    norm_sc = _norm_delta_scopes(scopes)
    db = DifferentiableLatticeMemory(base_kb.bank.config, router=base_kb.bank.router, device=dev)
    _copy_bank_aux(db, base_kb.bank)
    steps = base_kb.config.pcg_steps if pcg_steps is None else int(pcg_steps)
    db.write_delta(kn, vf, base_layer=base_kb.bank, check_overflow=True, record_for_compaction=True)
    db.compact_delta(decay=1.0, pcg_steps=steps, base_layer=base_kb.bank, populate_overflow=True)
    rfp = base_kb.router_fingerprint()
    empty_st = from_lattice_memory_state(
        LatticeMemoryState.empty(base_kb.bank.config, device=dev, deep_table_size=256),
        base_kb.bank.config,
        router_fingerprint=rfp,
    )
    sparse_delta = extract_lattice_state_delta(
        from_lattice_memory_state(db.main_state, base_kb.bank.config, router_fingerprint=rfp),
        empty_st,
        eps=1e-7,
    )
    st_d = db.main_state
    c = st_d.overflow_count
    ov_k = (
        st_d.overflow_keys[:c].clone()
        if c > 0
        else torch.zeros((0, base_kb.config.key_dim), device=dev)
    )
    ov_v = (
        st_d.overflow_values[:c].clone()
        if c > 0
        else torch.zeros((0, base_kb.config.value_dim), device=dev)
    )
    ov_o = st_d.overflow_omegas[:c].clone() if c > 0 else torch.zeros((0,), device=dev)
    meta = dict(metadata or {})
    if norm_sc:
        meta["scopes"] = list(norm_sc)
    return SparseLatticeDelta(
        config=base_kb.config,
        delta_state=sparse_delta,
        router_fingerprint=rfp,
        scopes=norm_sc,
        overflow_keys=ov_k,
        overflow_values=ov_v,
        overflow_omegas=ov_o,
        raw_keys=kn.detach().cpu(),
        raw_values=vf.detach().cpu(),
        metadata=meta,
    )


@torch.no_grad()
def merge_mass_weighted(
    kb_a: LatticePositionKB,
    kb_b: LatticePositionKB,
    *,
    vcycle_merger: VCycleLatticeMerger | None = None,
    prefer_replay: bool = False,
) -> LatticePositionKB:
    merged_bank = merge_lattice_banks(
        kb_a.bank, kb_b.bank, vcycle_merger=vcycle_merger, prefer_replay=prefer_replay
    )
    out = LatticePositionKB(
        LatticeConfig.from_dict(kb_a.config.to_dict()),
        scopes=tuple(dict.fromkeys([*kb_a.scopes, *kb_b.scopes])),
        metadata={**kb_a.metadata, **kb_b.metadata, "merged": True},
        bank=merged_bank,
    )
    ka, va, ida, sca, pka = kb_a.active_log_records()
    kb_k, kb_v, idb, scb, pkb = kb_b.active_log_records()
    out._log_keys = torch.cat((ka, kb_k), dim=0)
    out._log_values = torch.cat((va, kb_v), dim=0)
    out._log_ids = [*ida, *idb]
    out._log_scopes = [*sca, *scb]
    out._log_packages = [*pka, *pkb]
    out._log_active = [True] * len(out._log_ids)
    out.num_records = kb_a.num_records + kb_b.num_records
    out._router_initialized = True
    return out


@torch.no_grad()
def promote_delta(
    base_kb: LatticePositionKB,
    delta: SparseLatticeDelta | LatticePositionKB,
    *,
    decay: float = 1.0,
    pcg_steps: int | None = None,
    vcycle_merger: VCycleLatticeMerger | None = None,
) -> LatticePositionKB:
    delta_bank = delta.to_bank(base_kb.bank) if isinstance(delta, SparseLatticeDelta) else delta.bank
    raw_extra = delta.resolved_scopes() if isinstance(delta, SparseLatticeDelta) else delta.scopes
    extra_sc = tuple(s for s in raw_extra if s not in _GLOBAL_SCOPE_TOKENS)
    promoted_bank = promote_delta_into(
        base_kb.bank,
        delta_bank,
        decay=decay,
        pcg_steps=pcg_steps,
        in_place=False,
        vcycle_merger=vcycle_merger,
    )
    out = LatticePositionKB(
        LatticeConfig.from_dict(base_kb.config.to_dict()),
        scopes=tuple(dict.fromkeys([*base_kb.scopes, *extra_sc])),
        metadata=dict(base_kb.metadata),
        bank=promoted_bank,
    )
    out._restore_raw_log(base_kb._raw_log_payload())
    if isinstance(delta, SparseLatticeDelta):
        if delta.raw_keys is not None and delta.raw_values is not None and delta.raw_keys.numel() > 0:
            n_d = int(delta.raw_keys.shape[0])
            sc_lbl = extra_sc[0] if extra_sc else out.scopes[0]
            base_idx = len(out._log_ids)
            out._log_keys = torch.cat(
                (out._log_keys, F.normalize(delta.raw_keys.detach().cpu().float(), dim=-1, eps=1e-8)),
                dim=0,
            )
            out._log_values = torch.cat(
                (out._log_values, delta.raw_values.detach().cpu().float()), dim=0
            )
            out._log_ids.extend(f"promoted_{base_idx + i}" for i in range(n_d))
            out._log_scopes.extend([sc_lbl] * n_d)
            out._log_packages.extend([str(delta.metadata.get("package", ""))] * n_d)
            out._log_active.extend([True] * n_d)
        added_n = int(delta.raw_keys.shape[0]) if delta.raw_keys is not None else 0
    else:
        kd, vd, idd, scd, pkd = delta.active_log_records()
        out._log_keys = torch.cat((out._log_keys, kd), dim=0)
        out._log_values = torch.cat((out._log_values, vd), dim=0)
        out._log_ids.extend(idd)
        out._log_scopes.extend(scd)
        out._log_packages.extend(pkd)
        out._log_active.extend([True] * len(idd))
        added_n = delta.num_records
    out._router_initialized = True
    out.num_records = base_kb.num_records + added_n
    return out


class LayeredLatticePositionKB(nn.Module):
    """Non-mutating multi-tenant layered composition delegating to ``lattice_memory.LayeredLatticeBank``."""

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
            else [f"layer_{i}" for i in range(len(self.layers))]
        )
        self._materialized_deltas: dict[int, DifferentiableLatticeMemory] = {}

    @property
    def device(self) -> torch.device:
        return self.base_kb.device

    @property
    def config(self) -> LatticeConfig:
        return self.base_kb.config

    @property
    def router(self) -> DistributionalLatticeRouter:
        return self.base_kb.router

    def _bank_for_layer(
        self,
        idx: int,
        layer: LatticePositionKB | SparseLatticeDelta,
        req_scopes: tuple[str, ...] | None,
    ) -> tuple[DifferentiableLatticeMemory | None, torch.Tensor | None]:
        if isinstance(layer, LatticePositionKB):
            key_scopes: tuple[str, ...] | None = None
            if req_scopes is not None:
                matched = tuple(s for s in req_scopes if s in layer.scope_to_id)
                if not matched:
                    return None, None
                if set(matched) != set(layer.scopes):
                    bank = layer._get_bank_for_scopes(matched)
                    key_scopes = matched
                else:
                    bank = layer.bank
            else:
                bank = layer.bank
            keys_norm = layer._active_keys_norm_on_device(self.device, scopes=key_scopes)
            if (
                bank.router is self.base_kb.bank.router
                or router_fingerprint(bank.router) != self.base_kb.router_fingerprint()
            ):
                return bank, keys_norm
            view = DifferentiableLatticeMemory(
                bank.config, router=self.base_kb.bank.router, device=self.device, allocate_state=False
            )
            _copy_bank_aux(view, self.base_kb.bank)
            view.main_state = bank.main_state
            view.delta_state = bank.delta_state
            return view, keys_norm

        # Strict delta scope isolation (Item 9e):
        # - Unscoped deltas (`resolved_scopes() == ()`) NEVER leak into concrete scoped queries!
        # - Explicitly global deltas (`"*"`) apply to any scoped query.
        # - Scoped deltas (`("A", ...)`) apply ONLY when intersecting `req_scopes`.
        if req_scopes is not None:
            d_scopes = layer.resolved_scopes()
            if not d_scopes:
                return None, None
            if "*" not in d_scopes and not (set(d_scopes) & set(req_scopes)):
                return None, None
        if idx not in self._materialized_deltas:
            self._materialized_deltas[idx] = layer.to_bank(self.base_kb.bank)
        d_keys: torch.Tensor | None = None
        if layer.raw_keys is not None and layer.raw_keys.numel() > 0:
            d_keys = F.normalize(
                layer.raw_keys.to(device=self.device, dtype=torch.float32), dim=-1, eps=1e-8
            )
        elif layer.overflow_keys.numel() > 0:
            d_keys = F.normalize(
                layer.overflow_keys.to(device=self.device, dtype=torch.float32), dim=-1, eps=1e-8
            )
        return self._materialized_deltas[idx], d_keys

    def with_extra_layers(
        self,
        extra: Sequence[LatticePositionKB | SparseLatticeDelta],
        *,
        names: Sequence[str] | None = None,
    ) -> "LayeredLatticePositionKB":
        el = list(extra)
        extra_names = (
            list(names) if names is not None else [f"req_delta_{i}" for i in range(len(el))]
        )
        return LayeredLatticePositionKB(
            [*self.layers, *el], layer_names=[*self.layer_names, *extra_names]
        )

    def state_fingerprint(self) -> str:
        parts = [
            f"{n}:{layer.state_fingerprint() if isinstance(layer, LatticePositionKB) else layer.fingerprint()};"
            for n, layer in zip(self.layer_names, self.layers)
        ]
        return hashlib.sha256("".join(parts).encode("utf-8")).hexdigest()

    def kb_generation_token(self) -> str:
        return f"layered:{self.state_fingerprint()[:24]}:L{len(self.layers)}"

    def read(
        self,
        query: torch.Tensor,
        *,
        uncertainty: torch.Tensor | None = None,
        force_max_tier: int | None = None,
        scope: str | Sequence[str] | None = None,
        iterative_deepening: bool | None = None,
        record_telemetry: bool = True,
    ) -> LatticeReadout:
        req_scopes = _norm_scopes(scope)
        active: list[DifferentiableLatticeMemory] = []
        key_banks: list[torch.Tensor] = []
        all_have_keys = True
        for idx, layer in enumerate(self.layers):
            b, k_norm = self._bank_for_layer(idx, layer, req_scopes)
            if b is not None and (b.main_state.has_writes or b.delta_state.has_writes):
                self.base_kb._sync_threshold_to_bank(b)
                active.append(b)
                if k_norm is not None and k_norm.shape[0] > 0:
                    key_banks.append(k_norm)
                else:
                    all_have_keys = False
        if not active:
            return self.base_kb._empty_with_telemetry(query, record_telemetry)
        max_depth, use_id = _read_opts(
            self.config, force_max_tier, iterative_deepening, uncertainty
        )
        q_in = query.to(device=self.device, dtype=torch.float32)
        unc_in = (
            None if uncertainty is None else uncertainty.to(device=self.device, dtype=torch.float32)
        )
        core_ro = LayeredLatticeBank(active).read_uncollapsed(
            q_in,
            max_depth=max_depth,
            iterative_deepening=use_id,
            uncertainty=unc_in,
            stochastic=False,
        )
        ro = _adapt_core_readout(
            core_ro,
            dense_max_depth=self.config.dense_max_depth,
            overflow_hit_mask=torch.zeros(q_in.shape[:-1], device=self.device, dtype=torch.bool),
        )
        if all_have_keys and key_banks:
            merged_keys = key_banks[0] if len(key_banks) == 1 else torch.cat(key_banks, dim=0)
            ro = self.base_kb._apply_high_conflict_ood_gate(
                ro, q_in.reshape(-1, self.config.key_dim), merged_keys
            )
        if record_telemetry:
            self.base_kb._record_telemetry(
                ro.tier_used, ro.hit_mask, ro.overflow_hit_mask, core_ro.deep_table_lookups
            )
        return ro

    forward = read

    def telemetry(self) -> dict[str, Any]:
        return {
            **self.base_kb.telemetry(),
            "layered": True,
            "layer_count": len(self.layers),
            "layer_names": list(self.layer_names),
        }


def _read_sqlite_meta(conn: sqlite3.Connection) -> tuple[set[str], dict[str, Any]]:
    tables = {
        r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
    }
    meta: dict[str, Any] = {}
    for mt in ("meta", "metadata"):
        if mt in tables:
            for c0, c1 in (("k", "v"), ("key", "value")):
                try:
                    meta.update(dict(conn.execute(f"SELECT {c0}, {c1} FROM {mt}").fetchall()))
                    break
                except Exception:
                    pass
    return tables, meta


def compute_sqlite_kb_fingerprint(
    kb_or_path: Any,
    *,
    scopes: Sequence[str] | str | None = None,
) -> dict[str, Any]:
    """Deterministic freshness fingerprint over ``SQLiteKB`` metadata and ``(scope, id, key, value)`` rows (N6)."""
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
            rows = conn.execute(
                "SELECT scope, id, key, value FROM records ORDER BY scope ASC, id ASC"
            ).fetchall()
        else:
            placeholders = ",".join("?" for _ in req_scopes)
            rows = conn.execute(
                f"SELECT scope, id, key, value FROM records WHERE scope IN ({placeholders}) "
                "ORDER BY scope ASC, id ASC",
                req_scopes,
            ).fetchall()
        h = hashlib.sha256()
        seen: set[str] = set()

        def _enc(v: Any) -> bytes:
            return bytes(v) if isinstance(v, (bytes, bytearray, memoryview)) else str(v).encode("utf-8")

        for sc, rid, kb_b, vb_b in rows:
            sc_s = str(sc)
            seen.add(sc_s)
            h.update(
                sc_s.encode("utf-8")
                + b"\x00"
                + str(rid).encode("utf-8")
                + b"\x00"
                + _enc(kb_b)
                + b"\x00"
                + _enc(vb_b)
                + b"\n"
            )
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
    lkb: LatticePositionKB,
    sqlite_path: str | Path,
    *,
    scopes: Sequence[str] | str | None = None,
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
                f"SQLite {field_name} mismatch: lattice={saved_fp.get(field_name)!r} != "
                f"live={live_fp.get(field_name)!r}",
            )
    return False, "fresh"


def ingest_kv_tensors(
    keys: torch.Tensor,
    values: torch.Tensor,
    *,
    config: LatticeConfig | None = None,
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
    cfg = (
        config
        if config is not None
        else LatticeConfig(key_dim=int(keys.shape[1]), value_dim=int(values.shape[1]), **config_kwargs)
    )
    kb = LatticePositionKB(cfg, scopes=scopes, metadata=metadata, device=device)
    kb.compile_kv_bank(
        keys,
        values,
        record_ids=record_ids,
        scopes_per_record=scopes_per_record,
        packages=packages,
        init_router=True,
    )
    return kb


def ingest_sqlite_kb(
    kb_or_path: Any,
    *,
    key_dim: int | None = None,
    value_dim: int | None = None,
    scopes: Sequence[str] | str | None = None,
    config: LatticeConfig | None = None,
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
                        raise ValueError(
                            f"Cannot infer key_dim/value_dim from empty SQLiteKB {kb_or_path}"
                        )
                    key_dim = len(row[0]) // 4
                    value_dim = len(row[1]) // 4
            finally:
                conn.close()
        kb = SQLiteKB(Path(kb_or_path), int(key_dim), int(value_dim), index="exact", readonly=True)
    try:
        all_scopes = tuple(kb.scopes())
        req_scopes = _norm_scopes(scopes)
        if req_scopes is not None and all_scopes and any(s not in all_scopes for s in req_scopes):
            missing = [s for s in req_scopes if s not in all_scopes]
            raise ValueError(
                f"Requested position-memory scope {missing!r} not in KB scopes {list(all_scopes)}"
            )
        selected = all_scopes if req_scopes is None else tuple(req_scopes)
        k_list: list[torch.Tensor] = []
        v_list: list[torch.Tensor] = []
        rid_list: list[str] = []
        rsc_list: list[str] = []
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
    config: LatticeConfig | None = None,
    device: str | torch.device | None = None,
    **config_kwargs: Any,
) -> LatticePositionKB:
    if isinstance(meta_bank_or_path, (str, Path)):
        raw = torch.load(Path(meta_bank_or_path), map_location="cpu", weights_only=True)
    else:
        raw = meta_bank_or_path
    if not isinstance(raw, Mapping):
        raise TypeError(f"Expected Mapping or path to meta_bank.pt, got {type(raw).__name__}")
    keys_t: torch.Tensor | None = None
    vals_t: torch.Tensor | None = None
    for kn, vn in (("keys", "values"), ("bank_keys", "bank_values"), ("K", "V")):
        if isinstance(raw.get(kn), torch.Tensor) and isinstance(raw.get(vn), torch.Tensor):
            keys_t = raw[kn].float()
            vals_t = raw[vn].float()
            break
    if keys_t is None:
        entries = raw.get("entries") or raw.get("records")
        if isinstance(entries, Sequence) and entries and isinstance(entries[0], Mapping):
            keys_t = torch.stack([torch.as_tensor(e["key"], dtype=torch.float32) for e in entries])
            vals_t = torch.stack(
                [torch.as_tensor(e["value"], dtype=torch.float32) for e in entries]
            )
    if keys_t is None or vals_t is None:
        raise ValueError("Could not locate (keys, values) tensors in meta_bank payload")
    meta = {
        "source": "meta_bank",
        "num_records": int(keys_t.shape[0]),
        **{k: raw[k] for k in ("schema", "domain", "version") if k in raw},
    }
    return ingest_kv_tensors(
        keys_t,
        vals_t,
        config=config,
        scopes=tuple(raw.get("scopes") or ("meta_bank",)),
        device=device,
        metadata=meta,
        **config_kwargs,
    )


def discover_lattice_artifact(
    directory: Path,
    *,
    saved_meta: Mapping[str, Any] | None = None,
) -> Path | None:
    hint = (saved_meta.get("lattice_kb") or saved_meta.get("lattice_memory")) if saved_meta else None
    cands: list[Path] = []
    if hint:
        cands.append(directory / str(hint))
    cands.extend(directory / f for f in LATTICE_KB_FILENAMES)
    cands.extend(directory / LATTICE_KB_DIRNAME / f for f in (*LATTICE_KB_FILENAMES, "checkpoint.pt"))
    return next((c.resolve() for c in cands if c.is_file()), None)


__all__ = [
    "ChainedMergeRolloutTrainer",
    "CoreLatticeConfig",
    "CoreLatticeReadout",
    "DEFAULT_DEPTHS",
    "DEFAULT_DYADIC_DEPTHS",
    "DifferentiableLatticeMemory",
    "DistributionalLatticeRouter",
    "HierarchicalPaths",
    "LATTICE_DELTA_SCHEMA",
    "LATTICE_DELTA_SCHEMA_MIXED",
    "LATTICE_KB_DIRNAME",
    "LATTICE_KB_FILENAMES",
    "LATTICE_SCHEMA_MIXED",
    "LATTICE_SCHEMA_V3",
    "LatticeConfig",
    "LatticeFootprint",
    "LatticeHeadTable",
    "LatticeLevelTable",
    "LatticeMemoryState",
    "LatticePCGImplicitSolve",
    "LatticePositionKB",
    "LatticeReadout",
    "LatticeState",
    "LayeredLatticeBank",
    "LayeredLatticePositionKB",
    "MergeDiagnostics",
    "MultiOrderLatticeBank",
    "PruningReport",
    "QuantizedHeadTable",
    "QuantizedLatticeState",
    "QuantizedLevelTable",
    "SparseDeltaHead",
    "SparseDeltaLattice",
    "SparseDeltaLevel",
    "SparseLatticeDelta",
    "VCycleLatticeMerger",
    "apply_lattice_state_delta",
    "apply_sparse_delta",
    "build_binomial_table",
    "build_dyadic_union_graph",
    "combinatorial_rank",
    "combinatorial_unrank",
    "compute_lattice_footprint",
    "compute_sqlite_kb_fingerprint",
    "dequantize_lattice_graded",
    "discover_lattice_artifact",
    "export_lattice_tier",
    "extract_lattice_state_delta",
    "extract_sparse_delta",
    "fit_residual_delta",
    "from_lattice_memory_state",
    "hash_packed_coords",
    "ingest_kv_tensors",
    "ingest_meta_bank",
    "ingest_sqlite_kb",
    "is_lattice_stale_for_sqlite",
    "kuhn_barycentric_triangulate",
    "kuhn_triangulate",
    "lattice_pcg_solve",
    "load_compressed_lattice",
    "merge_lattice_banks",
    "merge_lattice_states_mass_weighted",
    "merge_mass_weighted",
    "merge_naive_average",
    "pack_coords",
    "pack_lattice_coords",
    "parent_coords_dyadic",
    "promote_delta",
    "promote_delta_into",
    "prune_lattice_by_energy",
    "quantize_lattice_graded",
    "router_fingerprint",
    "save_compressed_lattice",
    "solve_pcg_fp32",
    "solve_pcg_rhs",
    "sparse_matvec_W",
    "sparse_matvec_WT",
    "subtract_lattice_state_delta",
    "subtract_sparse_delta",
    "to_lattice_memory_state",
    "truncate_lattice_depth",
    "unpack_coords",
    "unpack_lattice_coords",
]
