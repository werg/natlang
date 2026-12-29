"""Differentiable Lattice Memory (v2+) backing for NatLang Position-Memory & Hindsight-KB.

Implements a production-grade hierarchical multi-head simplicial lattice memory
bit-compatible with Chunky's ``chunky.kb.lattice`` triangulation & ranking math:

1. **Exact Freudenthal-Kuhn barycentric triangulation on the simplex ``Delta^{k-1}``**
   (``L_d = {x in N_0^k : sum(x) = d}``, ``k`` vertices per simplex, exact cardinality
   ``C(d + k - 1, k - 1)``) + **Pascal combinatorial ranking** (``combinatorial_rank`` /
   ``combinatorial_unrank``) packing shallow depths ``d in (1, 2, 4)`` into **153 contiguous
   nodes/head** (~2.5 MB in bf16 even at ``H=8, value_dim=1024`` — 107x smaller than a cube grid!).
2. **3-Stage Block-Recurrent Distributional Key-to-Simplex Router** (default ``H=8``,
   ``k=6``, ``num_sigma_points=2`` multi-path distributional routing, dyadic depths
   ``(1, 2, 4, 8, 16, 32, 64, 128)`` with NO smudged ``d=0`` root):
   - Stage 1 (Coarse ``{1, 2, 4}``): ``p_coarse ~ Dist_1(h)`` on ``Delta^{k-1}``
   - Stage 2 (Mid ``{8, 16}``): conditioned strictly on ``(h, p_coarse)`` (memory-independent)
   - Stage 3 (Deep ``{32, 64, 128}``): conditioned strictly on ``(h, p_coarse, p_mid)``
   - Stochastic reparameterized sampling (train), deterministic structured quasi-MC sigma points
     (serve/eval), spherical k-means geometric initialization, and differentiable load-balancing loss.
3. **Joint Multi-Depth FP32/FP64 Jacobi-PCG Solver with Monotone Depth Penalty & O(1)-Memory
   Implicit Adjoint Backward** (``ImplicitLatticeSolveFn``):
   - Solves ``(A^T A + diag(alpha)) M* = A^T Y`` with monotonically increasing geometric depth
     penalties ``alpha_d = alpha_0 * rho^{log2(d + 1)}`` so shared structure is pushed to shallow
     layers (``d <= 4``) while conflicting per-item residuals are placed into deep layers!
   - Exact ``float64``-gradcheckable implicit backward wrt ``weights``, ``targets``, and per-node
     ``node_alphas``.
4. **Hybrid 3-tier storage**:
   - Tier 0: dense contiguous Pascal-ranked shallow arrays (``d <= 4``: 153 nodes/head)
   - Tier 1/2: lossless packed-``uint64``/``int64`` open-addressed linear-probing deep hash table
     (``d in {8, 16, 32, 64, 128}``, dynamic growth up to ``4M+`` slots)
   - Exact overflow cache for probe overflows and high-conflict residuals.
5. **Per-node ``(M, c, s, v)``** (value, mass, 32D key signature, within-node conflict variance),
   exact ``0 -> 0`` miss abstention & signature collision rejection, uncollapsed
   ``[depth, head_group, value_dim]`` slot readout + lightweight learned slot-attention residual
   with explicit shallow-to-``PositionMemoryFFNHyperLoRA`` vs deep-to-factual residual split,
   conflict-driven iterative deepening wired to FWEM uncertainty, direct ``SQLiteKB`` /
   ``meta_bank.pt`` ingestion, layered linear composition, opaque mass-weighted merging, sparse
   package deltas (exact & depth-graded ``bf16``/``int8``/``int4``), exact unlearning, and
   Matryoshka ``d <= 4`` browser/wllama export.
"""
from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
import hashlib
import json
import math
from pathlib import Path
import threading
from typing import Any

import torch
from torch import nn
import torch.nn.functional as F


LATTICE_SCHEMA_V2 = "differentiable_lattice_memory_v2"
LATTICE_SCHEMA_MIXED = "differentiable_lattice_memory_v2_mixed"
LATTICE_SCHEMA_MATRYOSHKA = "differentiable_lattice_memory_v2_matryoshka"
LATTICE_DELTA_SCHEMA = "differentiable_lattice_delta_v2"
LATTICE_DELTA_SCHEMA_MIXED = "differentiable_lattice_delta_v2_mixed"

LATTICE_KB_FILENAMES = ("lattice-kb.pt", "lattice-memory.pt")
LATTICE_KB_DIRNAME = "lattice_kb"
DEFAULT_DEPTHS: tuple[int, ...] = (1, 2, 4, 8, 16, 32, 64, 128)

# Bit-62 occupied sentinel so every packed key is a strictly positive int64
# whose bit representation is identical to uint64 with empty == 0.
# 8 bits/coord x 6 coords = 48 bits (supports d <= 255, including d = 128)
# + 4 bits depth_idx (bits 48..51) + 8 bits head_idx (bits 52..59) + sentinel bit 62.
_OCCUPIED_BIT = 1 << 62
_COORD_BITS = 8
_COORD_MASK = (1 << _COORD_BITS) - 1
_DEPTH_SHIFT = 48
_HEAD_SHIFT = 52


# ---------------------------------------------------------------------------
# 1. Configuration & Readout Dataclasses
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class LatticeConfig:
    """Architecture and serving configuration for ``LatticePositionKB``."""

    key_dim: int
    value_dim: int = 1024
    num_heads: int = 8
    coord_dim: int = 6
    depths: tuple[int, ...] = DEFAULT_DEPTHS
    shallow_max_depth: int = 4
    tier1_max_depth: int = 16
    signature_dim: int = 32
    head_groups: int = 4
    num_sigma_points: int = 2
    alpha_0: float = 1e-3
    alpha_rho: float = 2.0
    pcg_max_iter: int = 48
    pcg_tol: float = 1e-6
    deep_table_capacity: int = 65536
    max_deep_table_capacity: int = 4_194_304
    deep_max_probe: int = 24
    overflow_capacity: int = 4096
    stage2_refine_bound: float = 0.35
    stage3_refine_bound: float = 0.20
    min_mass: float = 1e-4
    min_signature_cosine: float = 0.25
    conflict_threshold: float = 0.15
    uncertainty_threshold: float = 0.0
    high_uncertainty_threshold: float = 0.5
    high_confidence_signature: float = 0.78
    overflow_match_threshold: float = 0.72
    overflow_residual_tol: float = 0.25

    def __post_init__(self) -> None:
        if int(self.key_dim) <= 0 or int(self.value_dim) <= 0:
            raise ValueError("key_dim and value_dim must be positive")
        if int(self.num_heads) <= 0 or int(self.coord_dim) < 2:
            raise ValueError("num_heads must be >= 1 and coord_dim (simplex_dim) must be >= 2")
        depths = tuple(sorted(set(int(d) for d in self.depths)))
        if not depths or any(d < 0 or d > 255 for d in depths):
            raise ValueError(f"depths must be non-empty ints in [0, 255], got {self.depths}")
        object.__setattr__(self, "depths", depths)
        if int(self.signature_dim) <= 0:
            raise ValueError("signature_dim must be positive")
        if int(self.num_sigma_points) <= 0:
            raise ValueError("num_sigma_points must be >= 1")
        if float(self.alpha_0) <= 0.0 or float(self.alpha_rho) <= 0.0:
            raise ValueError("alpha_0 and alpha_rho must be > 0")
        if int(self.head_groups) <= 0:
            raise ValueError("head_groups must be positive")
        eff_groups = min(int(self.head_groups), int(self.num_heads))
        while int(self.num_heads) % eff_groups != 0 and eff_groups > 1:
            eff_groups -= 1
        object.__setattr__(self, "head_groups", eff_groups)
        cap = 1
        req_cap = max(256, int(self.deep_table_capacity))
        while cap < req_cap:
            cap <<= 1
        object.__setattr__(self, "deep_table_capacity", cap)

    @property
    def lambda_ridge(self) -> float:
        """Backwards-compatible alias for base penalty ``alpha_0``."""
        return float(self.alpha_0)

    @property
    def shallow_depths(self) -> tuple[int, ...]:
        return tuple(d for d in self.depths if d <= self.shallow_max_depth)

    @property
    def deep_depths(self) -> tuple[int, ...]:
        return tuple(d for d in self.depths if d > self.shallow_max_depth)

    @property
    def tier1_depths(self) -> tuple[int, ...]:
        return tuple(d for d in self.depths if self.shallow_max_depth < d <= self.tier1_max_depth)

    @property
    def tier2_depths(self) -> tuple[int, ...]:
        return tuple(d for d in self.depths if d > self.tier1_max_depth)

    @property
    def heads_per_group(self) -> int:
        return self.num_heads // self.head_groups

    def depth_alphas(self) -> tuple[float, ...]:
        """Monotone geometric depth penalty ``alpha_d = alpha_0 * rho^{log2(d + 1)}``."""
        return tuple(
            float(self.alpha_0 * (self.alpha_rho ** math.log2(float(d) + 1.0)))
            for d in self.depths
        )

    def shallow_nodes_per_depth(self) -> tuple[int, ...]:
        """Exact simplex lattice cardinality ``C(d + k - 1, k - 1)`` for each shallow depth."""
        return tuple(
            math.comb(d + self.coord_dim - 1, self.coord_dim - 1) for d in self.shallow_depths
        )

    def shallow_depth_offsets(self) -> dict[int, int]:
        offsets: dict[int, int] = {}
        cur = 0
        for d in self.shallow_depths:
            offsets[d] = cur
            cur += math.comb(d + self.coord_dim - 1, self.coord_dim - 1)
        return offsets

    @property
    def total_shallow_nodes_per_head(self) -> int:
        """Total contiguous dense shallow nodes per head (153 for k=6, depths=(1, 2, 4, ...))."""
        return sum(
            math.comb(d + self.coord_dim - 1, self.coord_dim - 1) for d in self.shallow_depths
        )

    def to_dict(self) -> dict[str, Any]:
        return {
            "key_dim": int(self.key_dim),
            "value_dim": int(self.value_dim),
            "num_heads": int(self.num_heads),
            "coord_dim": int(self.coord_dim),
            "depths": list(self.depths),
            "shallow_max_depth": int(self.shallow_max_depth),
            "tier1_max_depth": int(self.tier1_max_depth),
            "signature_dim": int(self.signature_dim),
            "head_groups": int(self.head_groups),
            "num_sigma_points": int(self.num_sigma_points),
            "alpha_0": float(self.alpha_0),
            "alpha_rho": float(self.alpha_rho),
            "pcg_max_iter": int(self.pcg_max_iter),
            "pcg_tol": float(self.pcg_tol),
            "deep_table_capacity": int(self.deep_table_capacity),
            "max_deep_table_capacity": int(self.max_deep_table_capacity),
            "deep_max_probe": int(self.deep_max_probe),
            "overflow_capacity": int(self.overflow_capacity),
            "stage2_refine_bound": float(self.stage2_refine_bound),
            "stage3_refine_bound": float(self.stage3_refine_bound),
            "min_mass": float(self.min_mass),
            "min_signature_cosine": float(self.min_signature_cosine),
            "conflict_threshold": float(self.conflict_threshold),
            "uncertainty_threshold": float(self.uncertainty_threshold),
            "high_uncertainty_threshold": float(self.high_uncertainty_threshold),
            "high_confidence_signature": float(self.high_confidence_signature),
            "overflow_match_threshold": float(self.overflow_match_threshold),
            "overflow_residual_tol": float(self.overflow_residual_tol),
        }

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> "LatticeConfig":
        # Interoperable with Chunky lattice.py config field aliases too.
        depths = data.get("depths") or data.get("dyadic_depths") or DEFAULT_DEPTHS
        coord_dim = int(data.get("coord_dim", data.get("simplex_dim", 6)))
        shallow_max = int(data.get("shallow_max_depth", data.get("dense_max_depth", 4)))
        head_groups = int(data.get("head_groups", data.get("num_slot_groups", 4)))
        num_paths = int(data.get("num_sigma_points", data.get("num_paths_per_head", 2)))
        alpha_0 = float(data.get("alpha_0", data.get("lambda_ridge", 1e-3)))
        alpha_rho = float(data.get("alpha_rho", 2.0))
        deep_cap = int(data.get("deep_table_capacity", data.get("deep_table_size", 65536)))
        return cls(
            key_dim=int(data["key_dim"]),
            value_dim=int(data.get("value_dim", 1024)),
            num_heads=int(data.get("num_heads", 8)),
            coord_dim=coord_dim,
            depths=tuple(int(d) for d in depths),
            shallow_max_depth=shallow_max,
            tier1_max_depth=int(data.get("tier1_max_depth", 16)),
            signature_dim=int(data.get("signature_dim", 32)),
            head_groups=head_groups,
            num_sigma_points=num_paths,
            alpha_0=alpha_0,
            alpha_rho=alpha_rho,
            pcg_max_iter=int(data.get("pcg_max_iter", 48)),
            pcg_tol=float(data.get("pcg_tol", 1e-6)),
            deep_table_capacity=deep_cap,
            max_deep_table_capacity=int(data.get("max_deep_table_capacity", 4_194_304)),
            deep_max_probe=int(data.get("deep_max_probe", 24)),
            overflow_capacity=int(data.get("overflow_capacity", 4096)),
            stage2_refine_bound=float(data.get("stage2_refine_bound", data.get("stage2_refine_scale", 0.35))),
            stage3_refine_bound=float(data.get("stage3_refine_bound", data.get("stage3_refine_scale", 0.20))),
            min_mass=float(data.get("min_mass", data.get("min_mass_threshold", 1e-4))),
            min_signature_cosine=float(data.get("min_signature_cosine", 0.25)),
            conflict_threshold=float(data.get("conflict_threshold", data.get("conflict_tier1_threshold", 0.15))),
            uncertainty_threshold=float(data.get("uncertainty_threshold", 0.0)),
            high_uncertainty_threshold=float(data.get("high_uncertainty_threshold", 0.5)),
            high_confidence_signature=float(data.get("high_confidence_signature", 0.78)),
            overflow_match_threshold=float(data.get("overflow_match_threshold", 0.72)),
            overflow_residual_tol=float(data.get("overflow_residual_tol", 0.25)),
        )


@dataclass
class LatticeReadout:
    """Uncollapsed and routed outputs from a Differentiable Lattice Memory query."""

    combined_value: torch.Tensor
    shallow_value: torch.Tensor
    deep_value: torch.Tensor
    hit_mask: torch.Tensor
    slots: torch.Tensor
    slot_valid: torch.Tensor
    slot_mass: torch.Tensor
    slot_sig_cos: torch.Tensor
    slot_conflict: torch.Tensor
    tier_used: torch.Tensor
    overflow_hit_mask: torch.Tensor


# ---------------------------------------------------------------------------
# 2. Exact Simplex Kuhn Triangulation, Pascal Ranking & Packed-uint64 Coords
# ---------------------------------------------------------------------------


def build_binomial_table(
    max_n: int,
    max_k: int,
    *,
    device: torch.device | str | None = None,
) -> torch.Tensor:
    """Build exact Pascal table ``table[n, k] = comb(n, k)`` as ``int64`` tensor."""
    if max_n < 0 or max_k < 0:
        raise ValueError("max_n and max_k must be >= 0")
    table = torch.zeros((max_n + 1, max_k + 1), dtype=torch.long, device="cpu")
    for n in range(max_n + 1):
        table[n, 0] = 1
        limit = min(n, max_k)
        for k in range(1, limit + 1):
            table[n, k] = math.comb(n, k)
    return table.to(device=device) if device is not None else table


def combinatorial_rank(
    coords: torch.Tensor,
    depth: int,
    simplex_dim: int,
    binom_table: torch.Tensor,
) -> torch.Tensor:
    """Exact algebraic bijection from ``L_d = {x >= 0 : sum(x) = d}`` to ``[0, C(d + k - 1, k - 1))``.

    Bit-identical to Chunky's ``combinatorial_rank``: stars-and-bars cumulative bar positions
    ``c_j = sum_{i<=j} x_i + j`` with colexicographic ranking ``sum_j C(c_j, j + 1)``.
    """
    if int(coords.shape[-1]) != int(simplex_dim):
        raise ValueError(f"Expected coords last dim {simplex_dim}, got {coords.shape[-1]}")
    if depth == 0 or simplex_dim == 1:
        return torch.zeros(coords.shape[:-1], dtype=torch.long, device=coords.device)
    table = binom_table.to(device=coords.device)
    s = coords[..., :-1].to(torch.long).cumsum(dim=-1)
    j = torch.arange(simplex_dim - 1, device=coords.device, dtype=torch.long)
    c = s + j
    return table[c, j + 1].sum(dim=-1)


def combinatorial_unrank(
    ranks: torch.Tensor,
    depth: int,
    simplex_dim: int,
    binom_table: torch.Tensor,
) -> torch.Tensor:
    """Exact inverse of ``combinatorial_rank``: maps ``[0, C(d + k - 1, k - 1))`` back to ``L_d``."""
    batch_shape = ranks.shape
    device = ranks.device
    if depth == 0:
        return torch.zeros((*batch_shape, simplex_dim), dtype=torch.long, device=device)
    if simplex_dim == 1:
        return torch.full((*batch_shape, 1), depth, dtype=torch.long, device=device)
    table = binom_table.to(device=device)
    rem = ranks.to(torch.long).clone()
    max_bar = depth + simplex_dim - 2
    bars: list[torch.Tensor] = [torch.empty(0, dtype=torch.long, device=device)] * (simplex_dim - 1)
    candidates = torch.arange(max_bar + 1, device=device, dtype=torch.long)
    for j in range(simplex_dim - 2, -1, -1):
        col = table[candidates, j + 1]
        valid = col <= rem.unsqueeze(-1)
        c_j = valid.sum(dim=-1) - 1
        bars[j] = c_j
        rem = rem - table[c_j, j + 1]
    c_stack = torch.stack(bars, dim=-1)
    j_idx = torch.arange(simplex_dim - 1, device=device, dtype=torch.long)
    s = c_stack - j_idx
    zeros = torch.zeros((*batch_shape, 1), dtype=torch.long, device=device)
    d_col = torch.full((*batch_shape, 1), depth, dtype=torch.long, device=device)
    s_pad = torch.cat((zeros, s, d_col), dim=-1)
    return s_pad[..., 1:] - s_pad[..., :-1]


def kuhn_barycentric_triangulate(
    p: torch.Tensor,
    depth: int,
) -> tuple[torch.Tensor, torch.Tensor]:
    """Exact Freudenthal-Kuhn barycentric triangulation on the simplex ``Delta^{k-1}``.

    Bit-identical to Chunky's ``kuhn_barycentric_triangulate``:
    Given ``p: (..., k)`` on ``Delta^{k-1}`` (non-negative, ``sum(p, dim=-1) == 1``) and ``depth >= 0``:
    - For ``depth == 0``: returns ``(zeros(..., 1, k), ones(..., 1))``.
    - For ``depth >= 1``: returns ``(vertices, weights)`` where:
        - ``vertices: (..., k, k)`` ``int64`` with EVERY vertex in ``L_d`` (non-negative integers
          summing to exact ``depth``).
        - ``weights: (..., k)`` (same dtype as ``p``), non-negative, summing to 1, piecewise-linear
          differentiable in ``p``, satisfying ``sum_i w_i * v_i == depth * p`` EXACTLY everywhere.
    """
    if p.ndim < 1:
        raise ValueError("p must have at least 1 dimension (..., k)")
    d = int(depth)
    if d < 0:
        raise ValueError(f"depth must be >= 0, got {depth}")
    k = int(p.shape[-1])
    batch_shape = p.shape[:-1]
    device = p.device

    if d == 0:
        vertices = torch.zeros((*batch_shape, 1, k), dtype=torch.long, device=device)
        weights = torch.ones((*batch_shape, 1), dtype=p.dtype, device=device) + 0.0 * p[..., :1]
        return vertices, weights

    if k == 1:
        vertices = torch.full((*batch_shape, 1, 1), d, dtype=torch.long, device=device)
        weights = torch.ones((*batch_shape, 1), dtype=p.dtype, device=device) + 0.0 * p[..., :1]
        return vertices, weights

    m = k - 1
    # Affine isomorphism to cumulative prefix coordinates z_j = sum_{i<=j} (d * p_i)
    # on the order simplex 0 <= z_0 <= z_1 <= ... <= z_{k-2} <= d.
    u = p * float(d)
    z = u[..., :-1].cumsum(dim=-1).clamp(0.0, float(d))

    # Clamp integer floor to [0, d - 1] so z_j == d maps to (g_j = d - 1, f_j = 1.0),
    # guaranteeing every vertex stays strictly inside L_d.
    g = torch.floor(z.detach()).clamp(0.0, float(d - 1)).to(torch.long)
    f = (z - g.to(z.dtype)).clamp(0.0, 1.0)

    # Sort f descending; break ties with LARGER index j first so Z_a <= Z_b holds everywhere.
    f_rev = torch.flip(f, dims=[-1])
    f_sorted, rev_order = torch.sort(f_rev, dim=-1, descending=True, stable=True)
    order = (m - 1) - rev_order  # (..., m)

    tri = torch.tril(torch.ones((k, m), dtype=torch.long, device=device), diagonal=-1)
    deltas = torch.zeros((*batch_shape, k, m), dtype=torch.long, device=device)
    deltas.scatter_(
        -1,
        order.unsqueeze(-2).expand(*batch_shape, k, m),
        tri.expand(*batch_shape, k, m),
    )
    z_verts = g.unsqueeze(-2) + deltas  # (..., k, m)

    zeros_col = torch.zeros((*batch_shape, k, 1), dtype=torch.long, device=device)
    d_col = torch.full((*batch_shape, k, 1), d, dtype=torch.long, device=device)
    z_pad = torch.cat((zeros_col, z_verts, d_col), dim=-1)  # (..., k, k + 1)
    vertices = z_pad[..., 1:] - z_pad[..., :-1]  # (..., k, k)

    ones_w = torch.ones((*batch_shape, 1), dtype=f_sorted.dtype, device=device)
    zeros_w = torch.zeros((*batch_shape, 1), dtype=f_sorted.dtype, device=device)
    f_pad = torch.cat((ones_w, f_sorted, zeros_w), dim=-1)  # (..., k + 1)
    weights = f_pad[..., :-1] - f_pad[..., 1:]  # (..., k)
    return vertices, weights


# Convenient alias matching earlier imports.
kuhn_triangulate = kuhn_barycentric_triangulate


def shallow_linear_index(
    vertices: torch.Tensor,
    depth: int,
    depth_offset: int,
    binom_table: torch.Tensor,
) -> torch.Tensor:
    """Map simplex vertices ``(..., k)`` in ``L_d`` to contiguous Pascal-ranked dense shallow indices."""
    k = int(vertices.shape[-1])
    return combinatorial_rank(vertices, depth, k, binom_table) + int(depth_offset)


def pack_coord_u64(
    head_idx: torch.Tensor | int,
    depth_idx: int,
    vertices: torch.Tensor,
) -> torch.Tensor:
    """Pack ``(head_idx, depth_idx, vertices)`` into collision-free 63-bit positive ``int64`` keys.

    For ``k <= 6`` and ``d <= 255`` (including canonical ``H=8, k=6, d in {8, 16, 32, 64, 128}``),
    the packing is 100% lossless/bijective with bit 62 set as occupied sentinel (``0`` = empty).
    """
    k = int(vertices.shape[-1])
    device = vertices.device
    prefix_shape = vertices.shape[:-1]
    if isinstance(head_idx, int):
        h_t = torch.full(prefix_shape, head_idx, dtype=torch.int64, device=device)
    else:
        h_t = head_idx.to(device=device, dtype=torch.int64).expand(prefix_shape)
    d_t = torch.full(prefix_shape, int(depth_idx) & 0xF, dtype=torch.int64, device=device)

    if k <= 6:
        shifts = torch.arange(k, device=device, dtype=torch.int64) * _COORD_BITS
        packed_coords = ((vertices.to(torch.int64) & _COORD_MASK) << shifts).sum(dim=-1)
        return (
            torch.full(prefix_shape, _OCCUPIED_BIT, dtype=torch.int64, device=device)
            | ((h_t & 0xFF) << _HEAD_SHIFT)
            | (d_t << _DEPTH_SHIFT)
            | packed_coords
        )

    acc = ((h_t & 0xFF) << 16) ^ (d_t << 8) ^ 0x13579BDF
    for j in range(k):
        acc = (acc * 0x100000001B3) ^ (vertices[..., j].to(torch.int64) + 0x9E3779B9 + j)
        acc = acc ^ ((acc >> 29) & 0x7FFFFFFFF)
    return (acc & ((1 << 62) - 1)) | _OCCUPIED_BIT


def _hash_packed_keys(keys: torch.Tensor, mask: int) -> torch.Tensor:
    """Vectorized 64-bit mixing hash mapping packed keys into ``[0, mask]``."""
    h = keys ^ ((keys >> 30) & 0x3FFFFFFFF)
    h = h * 0x1CE4E5B9
    h = h ^ ((h >> 27) & 0x1FFFFFFFFF)
    h = h * 0x2545F4914F6CDD1D
    h = h ^ ((h >> 31) & 0x1FFFFFFFF)
    return (h & int(mask)).to(torch.long)


# ---------------------------------------------------------------------------
# 3. FP32/FP64 Jacobi-PCG with Per-Node Monotone Depth Penalties + Implicit Backward
# ---------------------------------------------------------------------------


def _sparse_a_matmul(
    row_idx: torch.Tensor,
    col_idx: torch.Tensor,
    weights: torch.Tensor,
    x: torch.Tensor,
    num_rows: int,
) -> torch.Tensor:
    out = torch.zeros((num_rows, x.shape[1]), dtype=x.dtype, device=x.device)
    if row_idx.numel() == 0:
        return out
    out.index_add_(0, row_idx, x[col_idx] * weights.unsqueeze(-1))
    return out


def _sparse_at_matmul(
    row_idx: torch.Tensor,
    col_idx: torch.Tensor,
    weights: torch.Tensor,
    y: torch.Tensor,
    num_cols: int,
) -> torch.Tensor:
    out = torch.zeros((num_cols, y.shape[1]), dtype=y.dtype, device=y.device)
    if col_idx.numel() == 0:
        return out
    out.index_add_(0, col_idx, y[row_idx] * weights.unsqueeze(-1))
    return out


def _jacobi_pcg_solve(
    row_idx: torch.Tensor,
    col_idx: torch.Tensor,
    weights: torch.Tensor,
    rhs: torch.Tensor,
    num_rows: int,
    num_cols: int,
    node_alphas: torch.Tensor,
    *,
    max_iter: int = 48,
    tol: float = 1e-6,
) -> tuple[torch.Tensor, int]:
    """Per-column Jacobi-PCG solving ``(A^T A + diag(node_alphas)) X = rhs``.

    Supports per-node monotone depth penalties ``node_alphas: (num_cols,)`` (``alpha_d = alpha_0 * rho^{log2(d+1)}``)
    so the convex solver pushes shared structure into shallow layers and conflicting residuals into deep layers.
    """
    dtype = rhs.dtype
    device = rhs.device
    alphas = node_alphas.to(device=device, dtype=dtype)
    if alphas.ndim == 0:
        alphas = alphas.expand(num_cols)
    if alphas.shape != (num_cols,):
        raise ValueError(f"node_alphas must have shape ({num_cols},), got {tuple(alphas.shape)}")
    if bool((alphas <= 0.0).any().item()):
        raise ValueError("All entries of node_alphas must be strictly positive")

    diag = alphas.clone()
    if col_idx.numel() > 0:
        diag.index_add_(0, col_idx, weights * weights)
    inv_diag = 1.0 / diag.clamp_min(1e-30)
    alphas_col = alphas.unsqueeze(-1)

    def _matvec(v: torch.Tensor) -> torch.Tensor:
        av = _sparse_a_matmul(row_idx, col_idx, weights, v, num_rows)
        atav = _sparse_at_matmul(row_idx, col_idx, weights, av, num_cols)
        return atav + alphas_col * v

    x = rhs * inv_diag.unsqueeze(-1)
    r = rhs - _matvec(x)
    rhs_scale = float(rhs.abs().max().item()) if rhs.numel() > 0 else 0.0
    stop_abs = float(tol) * max(rhs_scale, 1e-12)
    if r.numel() == 0 or float(r.abs().max().item()) <= stop_abs:
        return x, 0

    z = r * inv_diag.unsqueeze(-1)
    p = z.clone()
    rz = (r * z).sum(dim=0)

    iters = 0
    for it in range(1, int(max_iter) + 1):
        iters = it
        ap = _matvec(p)
        pap = (p * ap).sum(dim=0)
        active = (pap > 1e-30) & (rz > 1e-30)
        if not bool(active.any().item()):
            break
        alpha = torch.where(active, rz / pap.clamp_min(1e-30), torch.zeros_like(rz))
        x = x + p * alpha.unsqueeze(0)
        r = r - ap * alpha.unsqueeze(0)
        if float(r.abs().max().item()) <= stop_abs:
            break
        z = r * inv_diag.unsqueeze(-1)
        rz_new = (r * z).sum(dim=0)
        beta = torch.where(active, rz_new / rz.clamp_min(1e-30), torch.zeros_like(rz))
        p = z + p * beta.unsqueeze(0)
        rz = rz_new
    return x, iters


class ImplicitLatticeSolveFn(torch.autograd.Function):
    """O(1)-memory implicitly differentiated sparse ridge solver with per-node depth penalties.

    Forward solves ``(A^T A + diag(node_alphas)) M* = A^T Y`` via Jacobi-PCG in fp32 (or fp64
    when inputs are fp64). Backward solves ``(A^T A + diag(node_alphas)) Z = dL/dM*`` and emits
    exact analytical gradients wrt ``weights``, ``targets``, and ``node_alphas`` without unrolling PCG.
    """

    @staticmethod
    def forward(
        ctx,
        row_idx: torch.Tensor,
        col_idx: torch.Tensor,
        weights: torch.Tensor,
        targets: torch.Tensor,
        num_nodes: int,
        node_alphas: torch.Tensor,
        max_iter: int,
        tol: float,
    ) -> torch.Tensor:
        work_dtype = (
            torch.float64
            if (
                weights.dtype == torch.float64
                or targets.dtype == torch.float64
                or node_alphas.dtype == torch.float64
            )
            else torch.float32
        )
        w_f = weights.detach().to(work_dtype)
        y_f = targets.detach().to(work_dtype)
        a_in = node_alphas.detach().to(work_dtype)
        a_vec = a_in.expand(int(num_nodes)) if a_in.ndim == 0 else a_in
        num_rows = int(y_f.shape[0])
        num_cols = int(num_nodes)

        rhs = _sparse_at_matmul(row_idx, col_idx, w_f, y_f, num_cols)
        m_star, _ = _jacobi_pcg_solve(
            row_idx,
            col_idx,
            w_f,
            rhs,
            num_rows,
            num_cols,
            a_vec,
            max_iter=int(max_iter),
            tol=float(tol),
        )
        ctx.save_for_backward(row_idx, col_idx, w_f, y_f, m_star, a_vec)
        ctx.num_rows = num_rows
        ctx.num_cols = num_cols
        ctx.max_iter = int(max_iter)
        ctx.tol = float(tol)
        ctx.alpha_was_scalar = a_in.ndim == 0
        ctx.orig_w_dtype = weights.dtype
        ctx.orig_y_dtype = targets.dtype
        ctx.orig_a_dtype = node_alphas.dtype
        return m_star.to(targets.dtype)

    @staticmethod
    def backward(ctx, grad_m: torch.Tensor):
        row_idx, col_idx, w_f, y_f, m_star, a_vec = ctx.saved_tensors
        work_dtype = m_star.dtype
        g_m = grad_m.detach().to(work_dtype)

        z, _ = _jacobi_pcg_solve(
            row_idx,
            col_idx,
            w_f,
            g_m,
            ctx.num_rows,
            ctx.num_cols,
            a_vec,
            max_iter=ctx.max_iter,
            tol=ctx.tol,
        )
        am = _sparse_a_matmul(row_idx, col_idx, w_f, m_star, ctx.num_rows)
        resid = y_f - am
        az = _sparse_a_matmul(row_idx, col_idx, w_f, z, ctx.num_rows)

        grad_w = None
        if ctx.needs_input_grad[2]:
            if row_idx.numel() > 0:
                gw = (z[col_idx] * resid[row_idx]).sum(dim=-1) - (az[row_idx] * m_star[col_idx]).sum(dim=-1)
            else:
                gw = torch.zeros_like(w_f)
            grad_w = gw.to(ctx.orig_w_dtype)

        grad_y = az.to(ctx.orig_y_dtype) if ctx.needs_input_grad[3] else None

        grad_a = None
        if ctx.needs_input_grad[5]:
            ga_vec = -(z * m_star).sum(dim=-1)  # (num_nodes,)
            grad_a = (ga_vec.sum() if ctx.alpha_was_scalar else ga_vec).to(ctx.orig_a_dtype)
        return None, None, grad_w, grad_y, None, grad_a, None, None


def solve_lattice_pcg(
    row_idx: torch.Tensor,
    col_idx: torch.Tensor,
    weights: torch.Tensor,
    targets: torch.Tensor,
    num_nodes: int,
    *,
    node_alphas: torch.Tensor | None = None,
    lambda_ridge: float | torch.Tensor = 1e-3,
    max_iter: int = 48,
    tol: float = 1e-6,
) -> torch.Tensor:
    """Differentiably solve ``(A^T A + diag(node_alphas)) M = A^T Y`` via Jacobi-PCG with exact implicit backward."""
    if node_alphas is not None:
        alpha_t = node_alphas
    elif isinstance(lambda_ridge, torch.Tensor):
        alpha_t = lambda_ridge
    else:
        alpha_t = torch.full((int(num_nodes),), float(lambda_ridge), dtype=weights.dtype, device=weights.device)
    return ImplicitLatticeSolveFn.apply(
        row_idx.to(torch.long),
        col_idx.to(torch.long),
        weights,
        targets,
        int(num_nodes),
        alpha_t,
        int(max_iter),
        float(tol),
    )


# ---------------------------------------------------------------------------
# 4. 3-Stage Block-Recurrent Distributional Key-to-Simplex Router
# ---------------------------------------------------------------------------


def _simplex_sigma_directions(coord_dim: int, num_sigma_points: int) -> tuple[torch.Tensor, torch.Tensor]:
    """Deterministic zero-mean orthogonal quasi-MC sigma points ``(offsets [S, k], weights [S])``."""
    s = int(num_sigma_points)
    k = int(coord_dim)
    if s <= 1:
        return torch.zeros((1, k), dtype=torch.float32), torch.ones((1,), dtype=torch.float32)

    n_basis = max(1, k - 1)
    gen = torch.Generator(device="cpu").manual_seed(20261228)
    raw = torch.randn((k, n_basis), generator=gen, dtype=torch.float32)
    raw = raw - raw.mean(dim=0, keepdim=True)
    q, _ = torch.linalg.qr(raw, mode="reduced")
    q = q - q.mean(dim=0, keepdim=True)
    q = F.normalize(q, dim=0, eps=1e-8)
    basis = q.transpose(0, 1)  # (n_basis, k)

    if s == 2:
        # Antithetic symmetric pair matching Chunky's default P=2 multi-path routing.
        offsets = torch.stack((basis[0], -basis[0]), dim=0)
        weights = torch.tensor([0.5, 0.5], dtype=torch.float32)
        return offsets, weights

    points: list[torch.Tensor] = []
    if s % 2 == 1:
        points.append(torch.zeros(k, dtype=torch.float32))
    pair_idx = 0
    while len(points) < s:
        d_vec = basis[pair_idx % n_basis]
        points.append(d_vec)
        if len(points) < s:
            points.append(-d_vec)
        pair_idx += 1
    offsets = torch.stack(points[:s], dim=0)
    weights = torch.full((s,), 1.0 / float(s), dtype=torch.float32)
    return offsets, weights


def _build_orthonormal_matrix(rows: int, cols: int, *, seed: int = 0x4C415454) -> torch.Tensor:
    """Deterministic orthonormal projection matrix ``[rows, cols]``."""
    gen = torch.Generator(device="cpu").manual_seed(seed)
    n = max(rows, cols)
    mat = torch.randn((n, n), generator=gen, dtype=torch.float32)
    q, r = torch.linalg.qr(mat)
    signs = torch.sign(torch.diag(r))
    signs[signs == 0] = 1.0
    q = q * signs.unsqueeze(0)
    return q[:rows, :cols].contiguous()


class DistributionalLatticeRouter(nn.Module):
    """3-stage block-recurrent distributional key-to-simplex router (``Delta^{k-1}``).

    Maps normalized keys ``q in R^{D_k}`` to simplex probability distributions ``p in Delta^{k-1}``
    across ``H`` heads and ``S`` paths (default ``S=2``):
    - Stage 1 (Coarse ``{1, 2, 4}``): ``p_coarse = softmax(mu_1 + sigma_1 * xi_1)``
    - Stage 2 (Mid ``{8, 16}``): bounded refinement conditioned strictly on ``(q, p_coarse)``
    - Stage 3 (Deep ``{32, 64, 128}``): bounded refinement conditioned strictly on ``(q, p_coarse, p_mid)``
    Because Stages 2 and 3 never depend on mutable memory ``M``, cross-KB alignment & merging stay
    100% exact while iterative deepening completely skips Stage 2/3 compute on early-exit tokens.
    """

    def __init__(self, config: LatticeConfig, *, stochastic_train: bool = True) -> None:
        super().__init__()
        self.config = config
        self.key_dim = int(config.key_dim)
        self.num_heads = int(config.num_heads)
        self.coord_dim = int(config.coord_dim)
        self.signature_dim = int(config.signature_dim)
        self.num_sigma_points = int(config.num_sigma_points)
        self.stochastic_train = bool(stochastic_train)

        out_dim = self.num_heads * self.coord_dim
        self.mu_proj = nn.Linear(self.key_dim, out_dim, bias=True)
        self.log_std_proj = nn.Linear(self.key_dim, out_dim, bias=True)

        self.stage2_refine_bound = float(config.stage2_refine_bound)
        self.stage3_refine_bound = float(config.stage3_refine_bound)
        stage_hid = max(32, min(128, self.coord_dim * 8))
        self.stage2_in = nn.Linear(self.key_dim + out_dim, stage_hid, bias=True)
        self.stage2_delta_mu = nn.Linear(stage_hid, out_dim, bias=True)
        self.stage2_log_std = nn.Linear(stage_hid, out_dim, bias=True)
        self.stage3_in = nn.Linear(self.key_dim + 2 * out_dim, stage_hid, bias=True)
        self.stage3_delta_mu = nn.Linear(stage_hid, out_dim, bias=True)
        self.stage3_log_std = nn.Linear(stage_hid, out_dim, bias=True)

        w_init = torch.empty((self.num_heads, self.coord_dim, self.key_dim), dtype=torch.float32)
        for h in range(self.num_heads):
            w_h = _build_orthonormal_matrix(self.coord_dim, self.key_dim, seed=0x4C415454 + h * 97)
            w_h = w_h - w_h.mean(dim=0, keepdim=True)
            w_init[h] = w_h * 2.0
        with torch.no_grad():
            self.mu_proj.weight.copy_(w_init.reshape(out_dim, self.key_dim))
            nn.init.zeros_(self.mu_proj.bias)
            nn.init.zeros_(self.log_std_proj.weight)
            nn.init.constant_(self.log_std_proj.bias, -2.2)
            nn.init.zeros_(self.stage2_delta_mu.weight)
            nn.init.zeros_(self.stage2_delta_mu.bias)
            nn.init.zeros_(self.stage2_log_std.weight)
            nn.init.constant_(self.stage2_log_std.bias, -3.5)
            nn.init.zeros_(self.stage3_delta_mu.weight)
            nn.init.zeros_(self.stage3_delta_mu.bias)
            nn.init.zeros_(self.stage3_log_std.weight)
            nn.init.constant_(self.stage3_log_std.bias, -4.0)

        sig_mat = _build_orthonormal_matrix(self.signature_dim, self.key_dim, seed=0x53494732)
        self.register_buffer("signature_proj", sig_mat)
        sigma_pts, sigma_w = _simplex_sigma_directions(self.coord_dim, self.num_sigma_points)
        self.register_buffer("sigma_offsets", sigma_pts)
        self.register_buffer("sigma_weights", sigma_w)

    def encode_signature(self, keys: torch.Tensor) -> torch.Tensor:
        """Project keys ``(..., D_k)`` to unit-normalized 32D signatures ``(..., D_sig)``."""
        kn = F.normalize(keys.float(), dim=-1, eps=1e-6)
        proj = self.signature_proj.to(device=kn.device, dtype=torch.float32)
        return F.normalize(F.linear(kn, proj), dim=-1, eps=1e-6)

    @staticmethod
    def _spherical_kmeans(
        kn: torch.Tensor,
        num_clusters: int,
        *,
        iters: int = 8,
        seed: int = 0x534B4D32,
    ) -> tuple[torch.Tensor, torch.Tensor]:
        """Vectorized spherical k-means on unit-norm keys ``[N, D_k]`` -> ``(centroids [K, D_k], weights [K])``."""
        n, d_k = int(kn.shape[0]), int(kn.shape[1])
        k_c = max(1, min(int(num_clusters), n))
        if k_c == n:
            return kn.clone(), torch.ones((n,), dtype=torch.float32)

        gen = torch.Generator(device="cpu").manual_seed(seed)
        first = int(torch.randint(0, n, (1,), generator=gen).item())
        cent_indices = [first]
        min_dist = 1.0 - (kn @ kn[first]).clamp(-1.0, 1.0)
        for _ in range(1, k_c):
            nxt = int(torch.argmax(min_dist).item())
            cent_indices.append(nxt)
            d_new = 1.0 - (kn @ kn[nxt]).clamp(-1.0, 1.0)
            min_dist = torch.minimum(min_dist, d_new)
        centroids = kn[cent_indices].clone()
        counts = torch.ones((k_c,), dtype=torch.float32)

        for _ in range(max(1, int(iters))):
            assign = torch.argmax(kn @ centroids.T, dim=-1)
            new_c = torch.zeros((k_c, d_k), dtype=torch.float32)
            new_c.index_add_(0, assign, kn)
            counts = torch.bincount(assign, minlength=k_c).float()
            alive = counts > 0
            if bool(alive.any().item()):
                new_c[alive] = F.normalize(new_c[alive], dim=-1, eps=1e-6)
                centroids = torch.where(alive.unsqueeze(-1), new_c, centroids)
        return centroids, counts.clamp_min(1.0)

    @torch.no_grad()
    def init_from_keys(
        self,
        keys: torch.Tensor,
        *,
        logit_spread: float = 1.55,
        kmeans_iters: int = 8,
    ) -> None:
        """Geometric spherical k-means initialization of simplex charts & 32D signature basis."""
        if keys.ndim != 2 or keys.shape[0] == 0:
            return
        kn = F.normalize(keys.detach().float().cpu(), dim=-1, eps=1e-6)
        n_keys, d_k = int(kn.shape[0]), int(kn.shape[1])

        if n_keys >= 2:
            sample = kn[:: max(1, n_keys // 8192)] if n_keys > 8192 else kn
            num_clusters = min(int(sample.shape[0]), max(self.num_heads * self.coord_dim, min(128, d_k * 2)))
            centroids, c_weights = self._spherical_kmeans(sample, num_clusters, iters=kmeans_iters)
            w_norm = c_weights / c_weights.sum().clamp_min(1e-6)
            c_mean = (centroids * w_norm.unsqueeze(-1)).sum(dim=0, keepdim=True)
            weighted_centered = (centroids - c_mean) * torch.sqrt(w_norm).unsqueeze(-1)
            _, _, vh = torch.linalg.svd(weighted_centered, full_matrices=False)
            rank = int(vh.shape[0])
            if rank < d_k:
                extra = _build_orthonormal_matrix(d_k, d_k, seed=0x50434131)
                q_full, _ = torch.linalg.qr(torch.cat((vh.T, extra), dim=1))
                basis = q_full[:, :d_k].T.contiguous()
            else:
                basis = vh[:d_k].contiguous()
        else:
            basis = torch.eye(d_k, dtype=torch.float32)

        if d_k >= self.signature_dim:
            sig_proj = basis[: self.signature_dim].contiguous()
        else:
            sig_proj = torch.zeros((self.signature_dim, d_k), dtype=torch.float32)
            sig_proj[:d_k, :d_k] = basis
        self.signature_proj.copy_(sig_proj.to(device=self.signature_proj.device, dtype=self.signature_proj.dtype))

        head_weights = []
        head_biases = []
        active_rank = max(1, min(d_k, n_keys))
        for h in range(self.num_heads):
            rot = _build_orthonormal_matrix(self.coord_dim, active_rank, seed=0x48454144 + h * 131)
            rot = rot - rot.mean(dim=0, keepdim=True)
            w_h = rot @ basis[:active_rank]  # [k, d_k]
            proj = kn @ w_h.T  # [N, k]
            mu_p = proj.mean(dim=0)
            std_p = proj.std(dim=0, unbiased=False).clamp_min(1e-3)
            scale = float(logit_spread) / std_p
            head_weights.append(w_h * scale.unsqueeze(-1))
            head_biases.append(-mu_p * scale)

        w_all = torch.cat(head_weights, dim=0)
        b_all = torch.cat(head_biases, dim=0)
        self.mu_proj.weight.copy_(w_all.to(device=self.mu_proj.weight.device, dtype=self.mu_proj.weight.dtype))
        self.mu_proj.bias.copy_(b_all.to(device=self.mu_proj.bias.device, dtype=self.mu_proj.bias.dtype))
        self.log_std_proj.weight.zero_()
        self.log_std_proj.bias.fill_(-2.2)

    def load_balancing_loss(self, probs: torch.Tensor) -> torch.Tensor:
        """Differentiable simplex load-balancing loss preventing corner collapse on ``Delta^{k-1}``."""
        flat = probs.reshape(-1, self.num_heads, self.coord_dim).float()
        if flat.shape[0] < 2:
            return flat.new_zeros(())
        # 1. Marginal usage per simplex vertex should balance around 1/k.
        mean_usage = flat.mean(dim=0)  # [H, k]
        uniform = 1.0 / float(self.coord_dim)
        balance_loss = (mean_usage - uniform).pow(2).mean() * float(self.coord_dim)
        # 2. Encourage batch-level diversity across keys (prevent collapsing all keys to uniform center).
        key_std = flat.std(dim=0, unbiased=False)
        target_std = 0.08
        diversity_loss = F.relu(target_std - key_std).pow(2).mean() * float(self.coord_dim)
        return balance_loss + diversity_loss

    def _sample_from_params(
        self,
        mu: torch.Tensor,
        sigma: torch.Tensor,
        *,
        stochastic: bool | None = None,
        stage_shift: int = 0,
    ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
        """Draw simplex paths ``(p_simplex, path_weights, logits)`` on ``Delta^{k-1}``."""
        prefix = mu.shape[:-2]
        use_stochastic = (self.training and self.stochastic_train) if stochastic is None else bool(stochastic)
        s_cnt = self.num_sigma_points
        if use_stochastic:
            eps = torch.randn((*prefix, s_cnt, self.num_heads, self.coord_dim), device=mu.device, dtype=mu.dtype)
            eps = eps - eps.mean(dim=-1, keepdim=True)
            logits = mu.unsqueeze(-3) + sigma.unsqueeze(-3) * eps
            path_w = torch.full((s_cnt,), 1.0 / float(s_cnt), device=mu.device, dtype=mu.dtype)
        else:
            offsets = self.sigma_offsets.to(device=mu.device, dtype=mu.dtype)
            if stage_shift > 0 and self.coord_dim > 1:
                offsets = torch.roll(offsets, shifts=int(stage_shift) % self.coord_dim, dims=-1)
            path_w = self.sigma_weights.to(device=mu.device, dtype=mu.dtype)
            logits = mu.unsqueeze(-3) + sigma.unsqueeze(-3) * offsets.unsqueeze(-2)
        return F.softmax(logits, dim=-1), path_w, logits

    def sample_stage1(
        self,
        keys: torch.Tensor,
        *,
        stochastic: bool | None = None,
    ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor]:
        """Stage 1 (Coarse ``{1, 2, 4}``): sample ``S`` coarse simplex paths ``p_coarse in Delta^{k-1}``."""
        prefix = keys.shape[:-1]
        kn = F.normalize(keys.float(), dim=-1, eps=1e-6)
        kn_w = kn.to(self.mu_proj.weight.dtype)

        mu1 = self.mu_proj(kn_w).float().reshape(*prefix, self.num_heads, self.coord_dim)
        raw_ls1 = self.log_std_proj(kn_w).float().reshape(*prefix, self.num_heads, self.coord_dim)
        sigma1 = 0.25 * torch.sigmoid(raw_ls1)
        p_coarse, path_w, logits1 = self._sample_from_params(mu1, sigma1, stochastic=stochastic, stage_shift=0)
        sig = self.encode_signature(kn)
        return p_coarse, path_w, sigma1, sig, logits1

    def sample_stage2(
        self,
        keys: torch.Tensor,
        p_coarse: torch.Tensor,
        logits1: torch.Tensor,
        *,
        stochastic: bool | None = None,
    ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
        """Stage 2 (Mid ``{8, 16}``): conditioned strictly on ``(h, p_coarse)`` (memory-independent!)."""
        prefix = keys.shape[:-1]
        s_cnt = int(p_coarse.shape[-3])
        kn = F.normalize(keys.float(), dim=-1, eps=1e-6)
        kn_exp = kn.unsqueeze(-2).expand(*prefix, s_cnt, self.key_dim)
        p_flat = p_coarse.reshape(*prefix, s_cnt, self.num_heads * self.coord_dim)
        inp = torch.cat((kn_exp, p_flat), dim=-1).to(self.stage2_in.weight.dtype)
        hid = F.silu(self.stage2_in(inp))
        delta_mu = self.stage2_refine_bound * torch.tanh(self.stage2_delta_mu(hid).float()).reshape(
            *prefix, s_cnt, self.num_heads, self.coord_dim
        )
        sigma2 = 0.18 * torch.sigmoid(self.stage2_log_std(hid).float()).reshape(
            *prefix, s_cnt, self.num_heads, self.coord_dim
        )
        use_stochastic = (self.training and self.stochastic_train) if stochastic is None else bool(stochastic)
        if use_stochastic:
            eps = torch.randn_like(sigma2)
            eps = eps - eps.mean(dim=-1, keepdim=True)
            logits2 = logits1 + delta_mu + sigma2 * eps
        else:
            offsets = torch.roll(
                self.sigma_offsets.to(device=logits1.device, dtype=logits1.dtype),
                shifts=1 % max(1, self.coord_dim),
                dims=-1,
            )
            logits2 = logits1 + delta_mu + sigma2 * offsets.unsqueeze(-2)
        return F.softmax(logits2, dim=-1), sigma2, logits2

    def sample_stage3(
        self,
        keys: torch.Tensor,
        p_coarse: torch.Tensor,
        p_mid: torch.Tensor,
        logits2: torch.Tensor,
        *,
        stochastic: bool | None = None,
    ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
        """Stage 3 (Deep ``{32, 64, 128}``): conditioned strictly on ``(h, p_coarse, p_mid)`` (memory-independent!)."""
        prefix = keys.shape[:-1]
        s_cnt = int(p_coarse.shape[-3])
        kn = F.normalize(keys.float(), dim=-1, eps=1e-6)
        kn_exp = kn.unsqueeze(-2).expand(*prefix, s_cnt, self.key_dim)
        pc_flat = p_coarse.reshape(*prefix, s_cnt, self.num_heads * self.coord_dim)
        pm_flat = p_mid.reshape(*prefix, s_cnt, self.num_heads * self.coord_dim)
        inp = torch.cat((kn_exp, pc_flat, pm_flat), dim=-1).to(self.stage3_in.weight.dtype)
        hid = F.silu(self.stage3_in(inp))
        delta_mu = self.stage3_refine_bound * torch.tanh(self.stage3_delta_mu(hid).float()).reshape(
            *prefix, s_cnt, self.num_heads, self.coord_dim
        )
        sigma3 = 0.12 * torch.sigmoid(self.stage3_log_std(hid).float()).reshape(
            *prefix, s_cnt, self.num_heads, self.coord_dim
        )
        use_stochastic = (self.training and self.stochastic_train) if stochastic is None else bool(stochastic)
        if use_stochastic:
            eps = torch.randn_like(sigma3)
            eps = eps - eps.mean(dim=-1, keepdim=True)
            logits3 = logits2 + delta_mu + sigma3 * eps
        else:
            offsets = torch.roll(
                self.sigma_offsets.to(device=logits2.device, dtype=logits2.dtype),
                shifts=2 % max(1, self.coord_dim),
                dims=-1,
            )
            logits3 = logits2 + delta_mu + sigma3 * offsets.unsqueeze(-2)
        return F.softmax(logits3, dim=-1), sigma3, logits3

    def sample_all_stages(
        self,
        keys: torch.Tensor,
        *,
        stochastic: bool | None = None,
    ) -> dict[str, torch.Tensor]:
        """Evaluate all 3 memory-independent hierarchical path stages for compilation/training."""
        p_coarse, path_w, sigma1, sig, logits1 = self.sample_stage1(keys, stochastic=stochastic)
        p_mid, sigma2, logits2 = self.sample_stage2(keys, p_coarse, logits1, stochastic=stochastic)
        p_deep, sigma3, logits3 = self.sample_stage3(keys, p_coarse, p_mid, logits2, stochastic=stochastic)
        return {
            "p_coarse": p_coarse,
            "p_mid": p_mid,
            "p_deep": p_deep,
            "path_weights": path_w,
            "sigma1": sigma1,
            "sigma2": sigma2,
            "sigma3": sigma3,
            "sig": sig,
            "logits1": logits1,
            "logits2": logits2,
            "logits3": logits3,
        }

    def forward(
        self,
        keys: torch.Tensor,
        *,
        stochastic: bool | None = None,
    ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor]:
        """Stage-1 coarse routing ``(p_coarse [..., S, H, k], path_weights [S], sigma1 [..., H, k], sig [..., D_sig])``."""
        p_coarse, path_w, sigma1, sig, _ = self.sample_stage1(keys, stochastic=stochastic)
        return p_coarse, path_w, sigma1, sig

    def fingerprint(self) -> str:
        """Deterministic SHA-256 fingerprint of all 3-stage router geometry & weights (for exact merge alignment)."""
        h = hashlib.sha256()
        h.update(json.dumps(self.config.to_dict(), sort_keys=True).encode("utf-8"))
        for name, param in sorted(self.named_parameters()):
            h.update(name.encode("utf-8"))
            h.update(param.detach().cpu().float().contiguous().numpy().tobytes())
        for name, buf in sorted(self.named_buffers()):
            h.update(name.encode("utf-8"))
            h.update(buf.detach().cpu().float().contiguous().numpy().tobytes())
        return h.hexdigest()


# ---------------------------------------------------------------------------
# 5. Lightweight Learned Slot-Attention Aggregator (Uncollapsed -> Split Readout)
# ---------------------------------------------------------------------------


class LatticeSlotAggregator(nn.Module):
    """Uncollapsed per-(depth, head_group) hierarchical aggregator + learned residual attention.

    Because the joint PCG solver with monotone depth penalties ``alpha_d = alpha_0 * rho^{log2(d+1)}``
    decomposes ``Y ~= sum_{d in D} A_d M_d`` (shared structure in shallow layers, conflicting
    residuals in deep layers):
    - Each depth ``d`` aggregates across valid head groups (weighted by learned group attention),
      keeping all ``[L, G, D_v]`` slots uncollapsed prior to scoring.
    - ``shallow_value`` sums the shallow depths (``d <= shallow_max_depth``) -> ``PositionMemoryFFNHyperLoRA``.
    - ``deep_value`` / ``combined_value`` sums across ALL active depths (``shallow_value + deep_residual``)
      with a zero-initialized learned query-slot attention refinement, so step-0 preserves the exact
      convex hierarchical reconstruction ``sum_d A_d M_d`` and exact linear layer additivity!
    - Strictly preserves exact ``0 -> 0`` abstention when no slots are valid.
    """

    def __init__(self, config: LatticeConfig) -> None:
        super().__init__()
        self.config = config
        self.num_depths = len(config.depths)
        self.head_groups = int(config.head_groups)
        self.value_dim = int(config.value_dim)
        self.key_dim = int(config.key_dim)

        self.group_bias = nn.Parameter(torch.zeros(self.head_groups, dtype=torch.float32))
        self.depth_gate = nn.Parameter(torch.zeros(self.num_depths, dtype=torch.float32))
        # Learnable per-depth mass half-saturation gate: softplus(log_mass_tau) ~= 0.20 at init.
        init_log_tau = math.log(math.expm1(0.20))
        self.log_mass_tau = nn.Parameter(torch.full((self.num_depths,), init_log_tau, dtype=torch.float32))
        # Quality weights for within-depth head-group weighting: [sig_cos, log1p(mass), -conflict].
        self.quality_weights = nn.Parameter(torch.tensor([2.5, 0.1, -1.5], dtype=torch.float32))

        # Lightweight query-to-slot cross-attention residual (zero-initialized -> exact convex sum at step 0).
        self.slot_dim = min(128, max(16, self.value_dim))
        self.q_proj = nn.Linear(self.key_dim, self.slot_dim, bias=False)
        self.s_proj = nn.Linear(self.value_dim, self.slot_dim, bias=False)
        nn.init.zeros_(self.q_proj.weight)
        nn.init.normal_(self.s_proj.weight, std=1.0 / math.sqrt(self.value_dim))

        shallow_mask = torch.tensor([d <= config.shallow_max_depth for d in config.depths], dtype=torch.bool)
        deep_mask = ~shallow_mask
        self.register_buffer("shallow_depth_mask", shallow_mask)
        self.register_buffer("deep_depth_mask", deep_mask)
        self._register_load_state_dict_pre_hook(self._ensure_mass_tau_on_load)

    def _ensure_mass_tau_on_load(
        self, state_dict, prefix, local_metadata, strict, missing_keys, unexpected_keys, error_msgs
    ) -> None:
        tau_key = prefix + "log_mass_tau"
        if tau_key not in state_dict:
            state_dict[tau_key] = self.log_mass_tau.detach().clone()

    def mass_half_saturation_gate(self, slot_mass: torch.Tensor) -> torch.Tensor:
        """Learnable per-depth half-saturation gate ``m / (m + softplus(log_mass_tau[d]))`` (exact ``0 -> 0``)."""
        num_l = int(slot_mass.shape[1])
        tau = F.softplus(self.log_mass_tau[:num_l].to(device=slot_mass.device, dtype=torch.float32)).view(1, num_l, 1)
        m_pos = slot_mass.float().clamp_min(0.0)
        return torch.where(m_pos > 0.0, m_pos / (m_pos + tau.clamp_min(1e-8)), torch.zeros_like(m_pos))

    def forward(
        self,
        query: torch.Tensor,
        slots: torch.Tensor,
        slot_valid: torch.Tensor,
        slot_mass: torch.Tensor,
        slot_sig_cos: torch.Tensor,
        slot_conflict: torch.Tensor,
    ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor]:
        """Combine uncollapsed slots ``[N, L, G, D_v]`` into ``(combined, shallow, deep, hit_mask)``."""
        n, num_l, num_g, d_v = slots.shape
        device = slots.device

        qw = self.quality_weights.to(device=device, dtype=torch.float32)
        g_bias = self.group_bias[:num_g].to(device=device, dtype=torch.float32).view(1, 1, num_g)

        qn = F.normalize(query.float(), dim=-1, eps=1e-6).to(self.q_proj.weight.dtype)
        q_emb = self.q_proj(qn).float().view(n, 1, 1, self.slot_dim)
        s_emb = self.s_proj(slots.to(self.s_proj.weight.dtype)).float()
        attn_res = (q_emb * s_emb).sum(dim=-1) / math.sqrt(float(self.slot_dim))

        # Score head groups within each depth independently (never collapsing depths before scoring!).
        group_logits = (
            qw[0] * slot_sig_cos.float()
            + qw[1] * torch.log1p(slot_mass.float().clamp_min(0.0))
            + qw[2] * slot_conflict.float().clamp_min(0.0)
            + g_bias
            + attn_res
        )
        safe_g = group_logits.masked_fill(~slot_valid, -1e9)
        g_attn = torch.softmax(safe_g, dim=-1)
        g_attn = torch.where(slot_valid, g_attn, torch.zeros_like(g_attn))
        g_denom = g_attn.sum(dim=-1, keepdim=True)
        g_attn = torch.where(g_denom > 0, g_attn / g_denom.clamp_min(1e-12), torch.zeros_like(g_attn))

        depth_has_valid = slot_valid.any(dim=-1)  # [N, L]
        # Apply learnable per-depth mass half-saturation gate (exact 0 -> 0 at mass == 0,
        # gentle proportional influence when mass << tau, full influence when mass >= 1).
        mass_gate = self.mass_half_saturation_gate(slot_mass)  # [N, L, G]
        gated_slots = slots * mass_gate.unsqueeze(-1)
        # Per-depth readout [N, L, D_v] (exact 0 where depth has no valid head groups).
        depth_vals = (g_attn.unsqueeze(-1) * gated_slots).sum(dim=-2)
        depth_vals = torch.where(depth_has_valid.unsqueeze(-1), depth_vals, torch.zeros_like(depth_vals))

        # Per-depth learned multiplicative gate centered at exact 1.0 (1 + tanh(0) = 1.0).
        d_scale = (1.0 + 0.5 * torch.tanh(self.depth_gate[:num_l].to(device=device, dtype=torch.float32))).view(
            1, num_l, 1
        )
        scaled_depth_vals = depth_vals * d_scale

        s_mask = self.shallow_depth_mask[:num_l].to(device=device).view(1, num_l, 1)
        d_mask = self.deep_depth_mask[:num_l].to(device=device).view(1, num_l, 1)

        shallow_val = (scaled_depth_vals * s_mask.float()).sum(dim=1)  # [N, D_v]
        deep_residual = (scaled_depth_vals * d_mask.float()).sum(dim=1)  # [N, D_v]
        combined = shallow_val + deep_residual  # Exact additive multi-scale reconstruction!

        any_hit = depth_has_valid.any(dim=-1)
        hit_u = any_hit.unsqueeze(-1)
        combined = torch.where(hit_u, combined, torch.zeros((n, d_v), dtype=slots.dtype, device=device))
        shallow_val = torch.where(hit_u, shallow_val, torch.zeros((n, d_v), dtype=slots.dtype, device=device))
        # Deep factual channel carries the full refined multi-scale readout (shallow + deep_residual).
        deep_val = combined
        return combined, shallow_val, deep_val, any_hit


# ---------------------------------------------------------------------------
# 6. Hybrid 3-Tier Storage (Pascal-Ranked Dense Shallow + Packed-u64 Deep + Overflow)
# ---------------------------------------------------------------------------


class HybridLatticeStorage(nn.Module):
    """Hybrid 3-tier lattice node store holding per-node ``(M, c, s, v)``.

    - Tier 0 (``d <= shallow_max_depth``): dense contiguous Pascal-ranked simplex buffers
      ``[H, 153, ...]`` (for ``k=6, depths=(1, 2, 4, ...)`` — ~2.5 MB in bf16 at ``D_v=1024``!).
    - Tier 1/2 (``d > shallow_max_depth``): packed-``uint64``/``int64`` open-addressed hash table.
    - Overflow cache: exact ``(keys, values, mass, signatures, scope_ids)`` for collisions/residuals.
    """

    def __init__(self, config: LatticeConfig) -> None:
        super().__init__()
        self.config = config
        self.depth_to_idx: dict[int, int] = {d: i for i, d in enumerate(config.depths)}
        self.shallow_offsets: dict[int, int] = config.shallow_depth_offsets()
        self.total_shallow_nodes = int(config.total_shallow_nodes_per_head)

        max_d_shallow = max(config.shallow_depths) if config.shallow_depths else 0
        self.register_buffer(
            "binom_table",
            build_binomial_table(max_d_shallow + config.coord_dim, config.coord_dim),
        )

        h = int(config.num_heads)
        dv = int(config.value_dim)
        dk = int(config.key_dim)
        ds = int(config.signature_dim)
        cap = int(config.deep_table_capacity)

        # Tier 0: compact dense contiguous shallow simplex buffers (153 nodes/head!).
        self.register_buffer("shallow_M", torch.zeros((h, self.total_shallow_nodes, dv), dtype=torch.float32))
        self.register_buffer("shallow_c", torch.zeros((h, self.total_shallow_nodes), dtype=torch.float32))
        self.register_buffer("shallow_s", torch.zeros((h, self.total_shallow_nodes, ds), dtype=torch.float32))
        self.register_buffer("shallow_v", torch.zeros((h, self.total_shallow_nodes), dtype=torch.float32))

        # Tier 1/2: packed-uint64 open-addressed deep table.
        self.register_buffer("deep_keys", torch.zeros((cap,), dtype=torch.int64))
        self.register_buffer("deep_M", torch.zeros((cap, dv), dtype=torch.float32))
        self.register_buffer("deep_c", torch.zeros((cap,), dtype=torch.float32))
        self.register_buffer("deep_s", torch.zeros((cap, ds), dtype=torch.float32))
        self.register_buffer("deep_v", torch.zeros((cap,), dtype=torch.float32))

        # Exact overflow cache.
        self.register_buffer("overflow_keys", torch.zeros((0, dk), dtype=torch.float32))
        self.register_buffer("overflow_values", torch.zeros((0, dv), dtype=torch.float32))
        self.register_buffer("overflow_mass", torch.zeros((0,), dtype=torch.float32))
        self.register_buffer("overflow_signatures", torch.zeros((0, ds), dtype=torch.float32))
        self.register_buffer("overflow_scope_ids", torch.zeros((0,), dtype=torch.int32))

    @property
    def deep_capacity(self) -> int:
        return int(self.deep_keys.shape[0])

    @property
    def deep_count(self) -> int:
        return int((self.deep_keys != 0).sum().item())

    @property
    def shallow_active_count(self) -> int:
        return int((self.shallow_c > 0).sum().item())

    @property
    def overflow_count(self) -> int:
        return int(self.overflow_keys.shape[0])

    def clone_storage(self) -> "HybridLatticeStorage":
        out = HybridLatticeStorage(self.config).to(self.shallow_M.device)
        out.shallow_M = self.shallow_M.clone()
        out.shallow_c = self.shallow_c.clone()
        out.shallow_s = self.shallow_s.clone()
        out.shallow_v = self.shallow_v.clone()
        out.deep_keys = self.deep_keys.clone()
        out.deep_M = self.deep_M.clone()
        out.deep_c = self.deep_c.clone()
        out.deep_s = self.deep_s.clone()
        out.deep_v = self.deep_v.clone()
        out.overflow_keys = self.overflow_keys.clone()
        out.overflow_values = self.overflow_values.clone()
        out.overflow_mass = self.overflow_mass.clone()
        out.overflow_signatures = self.overflow_signatures.clone()
        out.overflow_scope_ids = self.overflow_scope_ids.clone()
        return out

    def _resize_deep_table(self, new_capacity: int) -> None:
        cap = 256
        while cap < int(new_capacity):
            cap <<= 1
        old_occ = self.deep_keys != 0
        old_keys = self.deep_keys[old_occ]
        old_m = self.deep_M[old_occ]
        old_c = self.deep_c[old_occ]
        old_s = self.deep_s[old_occ]
        old_v = self.deep_v[old_occ]

        dev = self.deep_keys.device
        dv = int(self.config.value_dim)
        ds = int(self.config.signature_dim)
        self.deep_keys = torch.zeros((cap,), dtype=torch.int64, device=dev)
        self.deep_M = torch.zeros((cap, dv), dtype=torch.float32, device=dev)
        self.deep_c = torch.zeros((cap,), dtype=torch.float32, device=dev)
        self.deep_s = torch.zeros((cap, ds), dtype=torch.float32, device=dev)
        self.deep_v = torch.zeros((cap,), dtype=torch.float32, device=dev)

        if old_keys.numel() > 0:
            self.insert_deep_nodes(old_keys, old_m, old_c, old_s, old_v, allow_resize=False)

    def insert_deep_nodes(
        self,
        packed_keys: torch.Tensor,
        values_m: torch.Tensor,
        mass_c: torch.Tensor,
        sig_s: torch.Tensor,
        var_v: torch.Tensor,
        *,
        allow_resize: bool = True,
    ) -> torch.Tensor:
        """Insert/overwrite unique packed keys into the open-addressed deep table."""
        if packed_keys.numel() == 0:
            return torch.zeros((0,), dtype=torch.bool, device=self.deep_keys.device)
        dev = self.deep_keys.device
        pk = packed_keys.to(device=dev, dtype=torch.int64)
        vm = values_m.to(device=dev, dtype=torch.float32)
        mc = mass_c.to(device=dev, dtype=torch.float32)
        ss = sig_s.to(device=dev, dtype=torch.float32)
        vv = var_v.to(device=dev, dtype=torch.float32)

        if allow_resize:
            est_total = self.deep_count + int(pk.numel())
            max_cap = int(self.config.max_deep_table_capacity)
            if est_total > int(0.62 * self.deep_capacity) and self.deep_capacity < max_cap:
                target_cap = min(max_cap, max(self.deep_capacity * 2, int(est_total * 2.2) + 256))
                self._resize_deep_table(target_cap)

        cap = self.deep_capacity
        mask = cap - 1
        max_probe = int(self.config.deep_max_probe)
        n = int(pk.numel())
        base = _hash_packed_keys(pk, mask)
        inserted = torch.zeros((n,), dtype=torch.bool, device=dev)
        pending = torch.arange(n, device=dev, dtype=torch.long)

        for probe in range(max_probe):
            if pending.numel() == 0:
                break
            cand_slots = (base[pending] + probe) & mask
            cur_keys = self.deep_keys[cand_slots]
            can_place = (cur_keys == 0) | (cur_keys == pk[pending])
            if not bool(can_place.any().item()):
                continue

            elig_pending = pending[can_place]
            elig_slots = cand_slots[can_place]

            sorted_slots, order = torch.sort(elig_slots, stable=True)
            is_first = torch.ones_like(sorted_slots, dtype=torch.bool)
            if sorted_slots.numel() > 1:
                is_first[1:] = sorted_slots[1:] != sorted_slots[:-1]
            win_idx = elig_pending[order[is_first]]
            win_slots = sorted_slots[is_first]

            self.deep_keys[win_slots] = pk[win_idx]
            self.deep_M[win_slots] = vm[win_idx]
            self.deep_c[win_slots] = mc[win_idx]
            self.deep_s[win_slots] = ss[win_idx]
            self.deep_v[win_slots] = vv[win_idx]
            inserted[win_idx] = True

            pending = pending[~inserted[pending]]

        return inserted

    def lookup_deep_keys(self, query_keys: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        """Vectorized open-addressed linear-probing lookup returning ``(found_bool, slot_indices)``."""
        dev = self.deep_keys.device
        qk = query_keys.to(device=dev, dtype=torch.int64)
        q_shape = qk.shape
        flat_q = qk.reshape(-1)
        n = int(flat_q.numel())
        if n == 0:
            return (
                torch.zeros(q_shape, dtype=torch.bool, device=dev),
                torch.zeros(q_shape, dtype=torch.long, device=dev),
            )

        cap = self.deep_capacity
        mask = cap - 1
        max_probe = int(self.config.deep_max_probe)
        base = _hash_packed_keys(flat_q, mask)
        found = torch.zeros((n,), dtype=torch.bool, device=dev)
        out_slots = torch.zeros((n,), dtype=torch.long, device=dev)
        active = torch.arange(n, device=dev, dtype=torch.long)

        for probe in range(max_probe):
            if active.numel() == 0:
                break
            slots = (base[active] + probe) & mask
            t_keys = self.deep_keys[slots]
            hit = t_keys == flat_q[active]
            empty = t_keys == 0
            if bool(hit.any().item()):
                hit_pos = active[hit]
                out_slots[hit_pos] = slots[hit]
                found[hit_pos] = True
            active = active[~(hit | empty)]

        return found.reshape(q_shape), out_slots.reshape(q_shape)

    def append_overflow(
        self,
        keys: torch.Tensor,
        values: torch.Tensor,
        signatures: torch.Tensor,
        *,
        mass: torch.Tensor | None = None,
        scope_ids: torch.Tensor | None = None,
    ) -> None:
        if keys.numel() == 0:
            return
        dev = self.overflow_keys.device
        k_n = F.normalize(keys.to(device=dev, dtype=torch.float32), dim=-1, eps=1e-6)
        v_n = values.to(device=dev, dtype=torch.float32)
        s_n = F.normalize(signatures.to(device=dev, dtype=torch.float32), dim=-1, eps=1e-6)
        m_n = (
            torch.ones((k_n.shape[0],), dtype=torch.float32, device=dev)
            if mass is None
            else mass.to(device=dev, dtype=torch.float32)
        )
        sc_n = (
            torch.zeros((k_n.shape[0],), dtype=torch.int32, device=dev)
            if scope_ids is None
            else scope_ids.to(device=dev, dtype=torch.int32)
        )
        self.overflow_keys = torch.cat((self.overflow_keys, k_n), dim=0)
        self.overflow_values = torch.cat((self.overflow_values, v_n), dim=0)
        self.overflow_mass = torch.cat((self.overflow_mass, m_n), dim=0)
        self.overflow_signatures = torch.cat((self.overflow_signatures, s_n), dim=0)
        self.overflow_scope_ids = torch.cat((self.overflow_scope_ids, sc_n), dim=0)
        max_ov = int(self.config.overflow_capacity)
        if self.overflow_keys.shape[0] > max_ov:
            self.overflow_keys = self.overflow_keys[-max_ov:]
            self.overflow_values = self.overflow_values[-max_ov:]
            self.overflow_mass = self.overflow_mass[-max_ov:]
            self.overflow_signatures = self.overflow_signatures[-max_ov:]
            self.overflow_scope_ids = self.overflow_scope_ids[-max_ov:]

    def lookup_overflow(
        self,
        query: torch.Tensor,
        query_sig: torch.Tensor,
        *,
        allowed_scope_ids: Sequence[int] | None = None,
    ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
        """Exact cosine lookup over the overflow cache with signature & threshold verification."""
        n = int(query.shape[0])
        dv = int(self.config.value_dim)
        dev = query.device
        if n == 0 or self.overflow_keys.shape[0] == 0:
            return (
                torch.zeros((n, dv), dtype=torch.float32, device=dev),
                torch.zeros((n,), dtype=torch.bool, device=dev),
                torch.zeros((n,), dtype=torch.float32, device=dev),
            )
        ov_k = self.overflow_keys.to(device=dev)
        ov_v = self.overflow_values.to(device=dev)
        ov_s = self.overflow_signatures.to(device=dev)
        if allowed_scope_ids is not None:
            id_t = torch.tensor(list(allowed_scope_ids), dtype=self.overflow_scope_ids.dtype, device=dev)
            ov_sc = self.overflow_scope_ids.to(device=dev)
            mask = (ov_sc.unsqueeze(-1) == id_t).any(dim=-1)
            ov_k = ov_k[mask]
            ov_v = ov_v[mask]
            ov_s = ov_s[mask]
            if ov_k.shape[0] == 0:
                return (
                    torch.zeros((n, dv), dtype=torch.float32, device=dev),
                    torch.zeros((n,), dtype=torch.bool, device=dev),
                    torch.zeros((n,), dtype=torch.float32, device=dev),
                )

        qn = F.normalize(query.float(), dim=-1, eps=1e-6)
        qsn = F.normalize(query_sig.float(), dim=-1, eps=1e-6)
        sims = (qn @ ov_k.T).clamp(-1.0, 1.0)
        sig_sims = (qsn @ ov_s.T).clamp(-1.0, 1.0)
        best_sim, best_idx = sims.max(dim=-1)
        best_sig = sig_sims.gather(-1, best_idx.unsqueeze(-1)).squeeze(-1)
        hit = (best_sim >= float(self.config.overflow_match_threshold)) & (
            best_sig >= float(self.config.min_signature_cosine)
        )
        vals = torch.where(hit.unsqueeze(-1), ov_v[best_idx], torch.zeros((n, dv), dtype=torch.float32, device=dev))
        return vals, hit, best_sim


# ---------------------------------------------------------------------------
# 7. Sparse Delta Representation (Overlays, Mixed-Precision & Exact Unlearning)
# ---------------------------------------------------------------------------


@dataclass
class SparseLatticeDelta:
    """Compact sparse delta overlay between two ``LatticePositionKB`` states."""

    config: LatticeConfig
    router_fingerprint: str
    shallow_indices: torch.Tensor
    shallow_delta_M: torch.Tensor
    shallow_delta_c: torch.Tensor
    shallow_delta_s_weighted: torch.Tensor
    shallow_delta_v_m2: torch.Tensor
    deep_keys: torch.Tensor
    deep_delta_M: torch.Tensor
    deep_delta_c: torch.Tensor
    deep_delta_s_weighted: torch.Tensor
    deep_delta_v_m2: torch.Tensor
    added_overflow_keys: torch.Tensor
    added_overflow_values: torch.Tensor
    added_overflow_mass: torch.Tensor
    added_overflow_signatures: torch.Tensor
    added_overflow_scope_ids: torch.Tensor
    metadata: dict[str, Any] = field(default_factory=dict)

    def to(self, device: str | torch.device) -> "SparseLatticeDelta":
        dev = torch.device(device)
        return SparseLatticeDelta(
            config=self.config,
            router_fingerprint=self.router_fingerprint,
            shallow_indices=self.shallow_indices.to(dev),
            shallow_delta_M=self.shallow_delta_M.to(dev),
            shallow_delta_c=self.shallow_delta_c.to(dev),
            shallow_delta_s_weighted=self.shallow_delta_s_weighted.to(dev),
            shallow_delta_v_m2=self.shallow_delta_v_m2.to(dev),
            deep_keys=self.deep_keys.to(dev),
            deep_delta_M=self.deep_delta_M.to(dev),
            deep_delta_c=self.deep_delta_c.to(dev),
            deep_delta_s_weighted=self.deep_delta_s_weighted.to(dev),
            deep_delta_v_m2=self.deep_delta_v_m2.to(dev),
            added_overflow_keys=self.added_overflow_keys.to(dev),
            added_overflow_values=self.added_overflow_values.to(dev),
            added_overflow_mass=self.added_overflow_mass.to(dev),
            added_overflow_signatures=self.added_overflow_signatures.to(dev),
            added_overflow_scope_ids=self.added_overflow_scope_ids.to(dev),
            metadata=dict(self.metadata),
        )

    @property
    def num_touched_nodes(self) -> int:
        return int(self.shallow_indices.numel()) + int(self.deep_keys.numel())

    def state_dict_payload(self) -> dict[str, Any]:
        return {
            "schema": LATTICE_DELTA_SCHEMA,
            "config": self.config.to_dict(),
            "router_fingerprint": self.router_fingerprint,
            "shallow_indices": self.shallow_indices.detach().cpu(),
            "shallow_delta_M": self.shallow_delta_M.detach().cpu(),
            "shallow_delta_c": self.shallow_delta_c.detach().cpu(),
            "shallow_delta_s_weighted": self.shallow_delta_s_weighted.detach().cpu(),
            "shallow_delta_v_m2": self.shallow_delta_v_m2.detach().cpu(),
            "deep_keys": self.deep_keys.detach().cpu(),
            "deep_delta_M": self.deep_delta_M.detach().cpu(),
            "deep_delta_c": self.deep_delta_c.detach().cpu(),
            "deep_delta_s_weighted": self.deep_delta_s_weighted.detach().cpu(),
            "deep_delta_v_m2": self.deep_delta_v_m2.detach().cpu(),
            "added_overflow_keys": self.added_overflow_keys.detach().cpu(),
            "added_overflow_values": self.added_overflow_values.detach().cpu(),
            "added_overflow_mass": self.added_overflow_mass.detach().cpu(),
            "added_overflow_signatures": self.added_overflow_signatures.detach().cpu(),
            "added_overflow_scope_ids": self.added_overflow_scope_ids.detach().cpu(),
            "metadata": dict(self.metadata),
        }

    def save(self, path: str | Path) -> Path:
        out_path = Path(path)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        tmp = out_path.with_suffix(out_path.suffix + ".tmp")
        torch.save(self.state_dict_payload(), tmp)
        tmp.replace(out_path)
        return out_path

    def export_mixed_precision(self) -> dict[str, Any]:
        """Depth-graded mixed-precision sparse delta export (``bf16`` shallow, ``int8`` mid, ``int4`` deep)."""
        dk = self.deep_keys.detach().cpu()
        dm = self.deep_delta_M.detach().cpu().float()
        dc = self.deep_delta_c.detach().cpu().half()
        dsw = self.deep_delta_s_weighted.detach().cpu().float()
        dvm2 = self.deep_delta_v_m2.detach().cpu().half()

        depth_to_idx = {d: i for i, d in enumerate(self.config.depths)}
        mid_ids = {depth_to_idx[d] for d in self.config.tier1_depths}
        depth_indices = ((dk >> _DEPTH_SHIFT) & 0xF).to(torch.long) if dk.numel() > 0 else torch.zeros((0,), dtype=torch.long)
        is_mid = torch.zeros_like(depth_indices, dtype=torch.bool)
        for did in mid_ids:
            is_mid = is_mid | (depth_indices == did)
        is_deep = ~is_mid

        def _q8(x: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
            if x.numel() == 0:
                return torch.zeros(x.shape, dtype=torch.int8), torch.zeros((x.shape[0], 1), dtype=torch.float16)
            sc = x.abs().amax(dim=-1, keepdim=True).clamp_min(1e-8) / 127.0
            return torch.round(x / sc).clamp(-127, 127).to(torch.int8), sc.to(torch.float16)

        def _q4(x: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor, int]:
            orig_d = int(x.shape[-1])
            if x.numel() == 0:
                return (
                    torch.zeros((0, (orig_d + 1) // 2), dtype=torch.uint8),
                    torch.zeros((0, 1), dtype=torch.float16),
                    orig_d,
                )
            sc = x.abs().amax(dim=-1, keepdim=True).clamp_min(1e-8) / 7.0
            q = torch.round(x / sc).clamp(-8, 7).to(torch.int16) + 8
            if orig_d % 2 == 1:
                q = F.pad(q, (0, 1), value=8)
            packed = (q[:, 0::2].to(torch.uint8) & 0x0F) | ((q[:, 1::2].to(torch.uint8) & 0x0F) << 4)
            return packed, sc.to(torch.float16), orig_d

        mid_m_q, mid_m_s = _q8(dm[is_mid])
        deep_m_q4, deep_m_s, deep_orig_d = _q4(dm[is_deep])
        dsw_q, dsw_s = _q8(dsw)
        sh_sw_q, sh_sw_s = _q8(self.shallow_delta_s_weighted.detach().cpu().float())

        return {
            "schema": LATTICE_DELTA_SCHEMA_MIXED,
            "config": self.config.to_dict(),
            "router_fingerprint": self.router_fingerprint,
            "shallow_indices": self.shallow_indices.detach().cpu(),
            "shallow_delta_M_bf16": self.shallow_delta_M.detach().cpu().to(torch.bfloat16),
            "shallow_delta_c": self.shallow_delta_c.detach().cpu().to(torch.float16),
            "shallow_delta_sw_q8": sh_sw_q,
            "shallow_delta_sw_scale": sh_sw_s,
            "shallow_delta_v_m2": self.shallow_delta_v_m2.detach().cpu().to(torch.float16),
            "deep_mid_int8": {
                "keys": dk[is_mid],
                "delta_M_q8": mid_m_q,
                "delta_M_scale": mid_m_s,
                "delta_c": dc[is_mid],
                "delta_sw_q8": dsw_q[is_mid],
                "delta_sw_scale": dsw_s[is_mid],
                "delta_v_m2": dvm2[is_mid],
            },
            "deep_fine_int4": {
                "keys": dk[is_deep],
                "delta_M_q4_packed": deep_m_q4,
                "delta_M_scale": deep_m_s,
                "value_dim": deep_orig_d,
                "delta_c": dc[is_deep],
                "delta_sw_q8": dsw_q[is_deep],
                "delta_sw_scale": dsw_s[is_deep],
                "delta_v_m2": dvm2[is_deep],
            },
            "added_overflow_keys": self.added_overflow_keys.detach().cpu().to(torch.float16),
            "added_overflow_values": self.added_overflow_values.detach().cpu().to(torch.float16),
            "added_overflow_mass": self.added_overflow_mass.detach().cpu().to(torch.float16),
            "added_overflow_signatures": self.added_overflow_signatures.detach().cpu().to(torch.float16),
            "added_overflow_scope_ids": self.added_overflow_scope_ids.detach().cpu(),
            "metadata": dict(self.metadata),
        }

    def save_mixed_precision(self, path: str | Path) -> Path:
        out_path = Path(path)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        tmp = out_path.with_suffix(out_path.suffix + ".tmp")
        torch.save(self.export_mixed_precision(), tmp)
        tmp.replace(out_path)
        return out_path

    @classmethod
    def from_payload(
        cls,
        payload: Mapping[str, Any],
        *,
        device: str | torch.device | None = None,
    ) -> "SparseLatticeDelta":
        schema = payload.get("schema")
        if schema == LATTICE_DELTA_SCHEMA_MIXED:
            cfg = LatticeConfig.from_dict(payload["config"])
            mid = payload["deep_mid_int8"]
            fine = payload["deep_fine_int4"]
            dk_parts, dm_parts, dc_parts, dsw_parts, dv_parts = [], [], [], [], []
            if mid["keys"].numel() > 0:
                dk_parts.append(mid["keys"].to(torch.int64))
                dm_parts.append(mid["delta_M_q8"].float() * mid["delta_M_scale"].float())
                dc_parts.append(mid["delta_c"].float())
                dsw_parts.append(mid["delta_sw_q8"].float() * mid["delta_sw_scale"].float())
                dv_parts.append(mid["delta_v_m2"].float())
            if fine["keys"].numel() > 0:
                packed = fine["delta_M_q4_packed"]
                orig_d = int(fine["value_dim"])
                lo = (packed & 0x0F).to(torch.int16) - 8
                hi = ((packed >> 4) & 0x0F).to(torch.int16) - 8
                unpacked = torch.stack((lo, hi), dim=-1).reshape(packed.shape[0], -1)[:, :orig_d].float()
                dk_parts.append(fine["keys"].to(torch.int64))
                dm_parts.append(unpacked * fine["delta_M_scale"].float())
                dc_parts.append(fine["delta_c"].float())
                dsw_parts.append(fine["delta_sw_q8"].float() * fine["delta_sw_scale"].float())
                dv_parts.append(fine["delta_v_m2"].float())
            if dk_parts:
                dk_all = torch.cat(dk_parts, dim=0)
                dm_all = torch.cat(dm_parts, dim=0)
                dc_all = torch.cat(dc_parts, dim=0)
                dsw_all = torch.cat(dsw_parts, dim=0)
                dv_all = torch.cat(dv_parts, dim=0)
            else:
                dk_all = torch.zeros((0,), dtype=torch.int64)
                dm_all = torch.zeros((0, cfg.value_dim), dtype=torch.float32)
                dc_all = torch.zeros((0,), dtype=torch.float32)
                dsw_all = torch.zeros((0, cfg.signature_dim), dtype=torch.float32)
                dv_all = torch.zeros((0,), dtype=torch.float32)
            delta = cls(
                config=cfg,
                router_fingerprint=str(payload["router_fingerprint"]),
                shallow_indices=payload["shallow_indices"].to(torch.long),
                shallow_delta_M=payload["shallow_delta_M_bf16"].float(),
                shallow_delta_c=payload["shallow_delta_c"].float(),
                shallow_delta_s_weighted=payload["shallow_delta_sw_q8"].float() * payload["shallow_delta_sw_scale"].float(),
                shallow_delta_v_m2=payload["shallow_delta_v_m2"].float(),
                deep_keys=dk_all,
                deep_delta_M=dm_all,
                deep_delta_c=dc_all,
                deep_delta_s_weighted=dsw_all,
                deep_delta_v_m2=dv_all,
                added_overflow_keys=payload["added_overflow_keys"].float(),
                added_overflow_values=payload["added_overflow_values"].float(),
                added_overflow_mass=payload["added_overflow_mass"].float(),
                added_overflow_signatures=payload["added_overflow_signatures"].float(),
                added_overflow_scope_ids=payload["added_overflow_scope_ids"].to(torch.int32),
                metadata=dict(payload.get("metadata") or {}),
            )
            return delta.to(device) if device is not None else delta
        if schema != LATTICE_DELTA_SCHEMA:
            raise ValueError(f"Unsupported lattice delta schema: {schema!r}")
        delta = cls(
            config=LatticeConfig.from_dict(payload["config"]),
            router_fingerprint=str(payload["router_fingerprint"]),
            shallow_indices=payload["shallow_indices"].to(torch.long),
            shallow_delta_M=payload["shallow_delta_M"].float(),
            shallow_delta_c=payload["shallow_delta_c"].float(),
            shallow_delta_s_weighted=payload["shallow_delta_s_weighted"].float(),
            shallow_delta_v_m2=payload["shallow_delta_v_m2"].float(),
            deep_keys=payload["deep_keys"].to(torch.int64),
            deep_delta_M=payload["deep_delta_M"].float(),
            deep_delta_c=payload["deep_delta_c"].float(),
            deep_delta_s_weighted=payload["deep_delta_s_weighted"].float(),
            deep_delta_v_m2=payload["deep_delta_v_m2"].float(),
            added_overflow_keys=payload["added_overflow_keys"].float(),
            added_overflow_values=payload["added_overflow_values"].float(),
            added_overflow_mass=payload["added_overflow_mass"].float(),
            added_overflow_signatures=payload["added_overflow_signatures"].float(),
            added_overflow_scope_ids=payload["added_overflow_scope_ids"].to(torch.int32),
            metadata=dict(payload.get("metadata") or {}),
        )
        return delta.to(device) if device is not None else delta

    @classmethod
    def load(cls, path: str | Path, *, device: str | torch.device | None = None) -> "SparseLatticeDelta":
        saved = torch.load(Path(path), map_location="cpu", weights_only=True)
        return cls.from_payload(saved, device=device)


# ---------------------------------------------------------------------------
# 8. Core Differentiable Lattice Position KB
# ---------------------------------------------------------------------------


class LatticePositionKB(nn.Module):
    """Differentiable Simplicial Lattice Memory KB with joint depth-penalized PCG & iterative deepening."""

    def __init__(
        self,
        config: LatticeConfig,
        *,
        scopes: Sequence[str] = ("default",),
        metadata: Mapping[str, Any] | None = None,
    ) -> None:
        super().__init__()
        self.config = config
        self.router = DistributionalLatticeRouter(config)
        self.storage = HybridLatticeStorage(config)
        self.slot_aggregator = LatticeSlotAggregator(config)

        norm_scopes = tuple(dict.fromkeys(str(s) for s in scopes if str(s))) or ("default",)
        self.scopes: tuple[str, ...] = norm_scopes
        self.scope_to_id: dict[str, int] = {s: i for i, s in enumerate(norm_scopes)}
        self.metadata: dict[str, Any] = dict(metadata or {})
        self.num_records: int = int(self.metadata.get("num_records", 0))

        self._lock = threading.Lock()
        self._reset_telemetry_unlocked()

    def _reset_telemetry_unlocked(self) -> None:
        self._tel_queries = 0
        self._tel_tokens = 0
        self._tel_tier0_only = 0
        self._tel_tier1 = 0
        self._tel_tier2 = 0
        self._tel_hits = 0
        self._tel_misses = 0
        self._tel_overflow_hits = 0
        self._tel_collision_rejects = 0
        self._tel_deep_probes = 0
        self._tel_stage2_tokens = 0
        self._tel_stage3_tokens = 0

    def reset_telemetry(self) -> None:
        with self._lock:
            self._reset_telemetry_unlocked()

    def telemetry(self) -> dict[str, Any]:
        with self._lock:
            tokens = int(self._tel_tokens)
            queries = int(self._tel_queries)
            t0 = int(self._tel_tier0_only)
            t1 = int(self._tel_tier1)
            t2 = int(self._tel_tier2)
            hits = int(self._tel_hits)
            misses = int(self._tel_misses)
            ov_hits = int(self._tel_overflow_hits)
            col_rej = int(self._tel_collision_rejects)
            deep_probes = int(self._tel_deep_probes)
            st2_toks = int(self._tel_stage2_tokens)
            st3_toks = int(self._tel_stage3_tokens)
        denom = float(tokens) if tokens > 0 else 1.0
        deep_cap = max(1, self.storage.deep_capacity)
        deep_active = self.storage.deep_count
        return {
            "total_queries": queries,
            "total_tokens": tokens,
            "tier0_only_tokens": t0,
            "tier1_tokens": t1,
            "tier2_tokens": t2,
            "tier0_only_frac": (t0 / denom) if tokens > 0 else 0.0,
            "tier1_frac": (t1 / denom) if tokens > 0 else 0.0,
            "tier2_frac": (t2 / denom) if tokens > 0 else 0.0,
            "hits": hits,
            "misses": misses,
            "hit_rate": (hits / denom) if tokens > 0 else 0.0,
            "miss_abstention_rate": (misses / denom) if tokens > 0 else 0.0,
            "overflow_hits": ov_hits,
            "hash_collision_rejections": col_rej,
            "deep_table_probes": deep_probes,
            "stage2_router_tokens": st2_toks,
            "stage3_router_tokens": st3_toks,
            "shallow_nodes_per_head": self.config.total_shallow_nodes_per_head,
            "shallow_nodes_active": self.storage.shallow_active_count,
            "deep_nodes_active": deep_active,
            "deep_table_capacity": deep_cap,
            "deep_table_load_factor": deep_active / float(deep_cap),
            "overflow_entries": self.storage.overflow_count,
            "depths": list(self.config.depths),
            "num_heads": int(self.config.num_heads),
            "coord_dim": int(self.config.coord_dim),
            "num_sigma_points": int(self.config.num_sigma_points),
            "num_records": int(self.num_records),
        }

    def _record_telemetry(
        self,
        tier_used: torch.Tensor,
        hit_mask: torch.Tensor,
        overflow_hit_mask: torch.Tensor,
        collision_rejects: int,
        deep_probes: int = 0,
        stage2_tokens: int = 0,
        stage3_tokens: int = 0,
    ) -> None:
        n_tok = int(hit_mask.numel())
        n_hit = int(hit_mask.sum().item())
        n_t0 = int((tier_used == 0).sum().item())
        n_t1 = int((tier_used == 1).sum().item())
        n_t2 = int((tier_used == 2).sum().item())
        n_ov = int(overflow_hit_mask.sum().item())
        with self._lock:
            self._tel_queries += 1
            self._tel_tokens += n_tok
            self._tel_tier0_only += n_t0
            self._tel_tier1 += n_t1
            self._tel_tier2 += n_t2
            self._tel_hits += n_hit
            self._tel_misses += n_tok - n_hit
            self._tel_overflow_hits += n_ov
            self._tel_collision_rejects += int(collision_rejects)
            self._tel_deep_probes += int(deep_probes)
            self._tel_stage2_tokens += int(stage2_tokens)
            self._tel_stage3_tokens += int(stage3_tokens)

    def _read_depth_raw(
        self,
        p_simplex: torch.Tensor,
        path_weights: torch.Tensor,
        query_sig: torch.Tensor,
        depth: int,
        *,
        storage_override: HybridLatticeStorage | None = None,
    ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor, int]:
        """Read uncollapsed per-head linear readout ``w_d(q)^T M_d`` and ``(c, sig_cos, v, valid, col_rejects)``."""
        st = storage_override if storage_override is not None else self.storage
        n, s_cnt, h_cnt, k = p_simplex.shape
        dv = int(self.config.value_dim)
        ds = int(self.config.signature_dim)
        dev = p_simplex.device
        depth_idx = st.depth_to_idx[depth]

        vertices, bary_w = kuhn_barycentric_triangulate(p_simplex, depth)  # [N, S, H, V, k], [N, S, H, V]
        v_cnt = int(vertices.shape[-2])  # k for d >= 1, 1 for d == 0
        comb_w = bary_w * path_weights.view(1, s_cnt, 1, 1)
        m_pts = s_cnt * v_cnt
        verts_flat = vertices.permute(0, 2, 1, 3, 4).reshape(n, h_cnt, m_pts, k)
        w_flat = comb_w.permute(0, 2, 1, 3).reshape(n, h_cnt, m_pts)

        if depth <= self.config.shallow_max_depth:
            lin_idx = shallow_linear_index(verts_flat, depth, st.shallow_offsets[depth], st.binom_table)
            h_idx = torch.arange(h_cnt, device=dev, dtype=torch.long).view(1, h_cnt, 1).expand_as(lin_idx)
            node_m = st.shallow_M[h_idx, lin_idx]
            node_c = st.shallow_c[h_idx, lin_idx]
            node_s = st.shallow_s[h_idx, lin_idx]
            node_v = st.shallow_v[h_idx, lin_idx]
            present = node_c > float(self.config.min_mass)
        else:
            h_grid = torch.arange(h_cnt, device=dev, dtype=torch.int64).view(1, h_cnt, 1).expand(n, h_cnt, m_pts)
            pkeys = pack_coord_u64(h_grid, depth_idx, verts_flat)
            found, slots = st.lookup_deep_keys(pkeys)
            node_m = torch.where(
                found.unsqueeze(-1),
                st.deep_M[slots],
                torch.zeros((n, h_cnt, m_pts, dv), dtype=torch.float32, device=dev),
            )
            node_c = torch.where(
                found,
                st.deep_c[slots],
                torch.zeros((n, h_cnt, m_pts), dtype=torch.float32, device=dev),
            )
            node_s = torch.where(
                found.unsqueeze(-1),
                st.deep_s[slots],
                torch.zeros((n, h_cnt, m_pts, ds), dtype=torch.float32, device=dev),
            )
            node_v = torch.where(
                found,
                st.deep_v[slots],
                torch.zeros((n, h_cnt, m_pts), dtype=torch.float32, device=dev),
            )
            present = found & (node_c > float(self.config.min_mass))

        node_s_norm = F.normalize(node_s, dim=-1, eps=1e-6)
        q_sig_exp = query_sig.view(n, 1, 1, ds)
        vert_sig_cos = (node_s_norm * q_sig_exp).sum(dim=-1).clamp(-1.0, 1.0)
        sig_ok = vert_sig_cos >= float(self.config.min_signature_cosine)
        col_rejects = int((present & (~sig_ok) & (w_flat > 1e-4)).sum().item())

        vert_valid = present & sig_ok
        eff_w = torch.where(vert_valid, w_flat, torch.zeros_like(w_flat))
        w_sum = eff_w.sum(dim=-1)
        head_valid = w_sum > 1e-6
        # Exact linear barycentric readout w_d(q)^T M_d (matches joint hierarchical solve sum_d A_d M_d = Y!).
        val = (eff_w.unsqueeze(-1) * node_m).sum(dim=-2)
        val = torch.where(head_valid.unsqueeze(-1), val, torch.zeros_like(val))

        pres_w = torch.where(present, w_flat, torch.zeros_like(w_flat))
        pres_w_sum = pres_w.sum(dim=-1)
        # Dimensionless corroborated simplex mass: sum(present * w * c) / sum(w^2) == 1.0 for 1 full record
        # and scales strictly linearly with decay factor gamma (0.0 on empty cells).
        w_sq_sum = w_flat.pow(2).sum(dim=-1).clamp_min(1e-8)
        mass = (pres_w * node_c).sum(dim=-1) / w_sq_sum
        var = torch.where(
            pres_w_sum > 1e-6,
            (pres_w * node_v).sum(dim=-1) / pres_w_sum.clamp_min(1e-6),
            torch.zeros_like(pres_w_sum),
        )
        sig_cos = torch.where(
            head_valid,
            (eff_w * vert_sig_cos).sum(dim=-1) / w_sum.clamp_min(1e-6),
            torch.zeros_like(w_sum),
        )
        return val, mass, sig_cos, var, head_valid, col_rejects

    def _group_heads(
        self,
        val: torch.Tensor,
        mass: torch.Tensor,
        sig_cos: torch.Tensor,
        var: torch.Tensor,
        valid: torch.Tensor,
    ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor]:
        """Group per-head ``[N, H, ...]`` outputs into ``[N, G, ...]`` uncollapsed head-group slots."""
        n = int(val.shape[0])
        g = int(self.config.head_groups)
        hpg = int(self.config.heads_per_group)
        dv = int(val.shape[-1])

        val_g = val.reshape(n, g, hpg, dv)
        mass_g = mass.reshape(n, g, hpg)
        sig_g = sig_cos.reshape(n, g, hpg)
        var_g = var.reshape(n, g, hpg)
        valid_g = valid.reshape(n, g, hpg)

        w = torch.where(valid_g, sig_g.clamp_min(0.05), torch.zeros_like(sig_g))
        w_sum = w.sum(dim=-1)
        g_valid = valid_g.any(dim=-1)
        out_val = torch.where(
            g_valid.unsqueeze(-1),
            (w.unsqueeze(-1) * val_g).sum(dim=-2) / w_sum.clamp_min(1e-6).unsqueeze(-1),
            torch.zeros((n, g, dv), dtype=val.dtype, device=val.device),
        )
        out_mass = mass_g.mean(dim=-1)
        out_sig = torch.where(g_valid, (w * sig_g).sum(dim=-1) / w_sum.clamp_min(1e-6), torch.zeros_like(w_sum))
        out_var = var_g.mean(dim=-1)
        return out_val, out_mass, out_sig, out_var, g_valid

    def read(
        self,
        query: torch.Tensor,
        *,
        uncertainty: torch.Tensor | None = None,
        force_max_tier: int | None = None,
        scope: str | Sequence[str] | None = None,
        record_telemetry: bool = True,
    ) -> LatticeReadout:
        """Query the Differentiable Lattice Memory with 3-stage lazy routing & conflict-driven deepening."""
        orig_prefix = query.shape[:-1]
        dv = int(self.config.value_dim)
        num_l = len(self.config.depths)
        num_g = int(self.config.head_groups)
        dev = self.storage.shallow_M.device

        flat_q = query.reshape(-1, int(query.shape[-1])).to(device=dev, dtype=torch.float32)
        n = int(flat_q.shape[0])
        if n == 0:
            empty_v = torch.zeros((*orig_prefix, dv), dtype=torch.float32, device=query.device)
            empty_b = torch.zeros(orig_prefix, dtype=torch.bool, device=query.device)
            empty_s = torch.zeros((*orig_prefix, num_l, num_g, dv), dtype=torch.float32, device=query.device)
            empty_sb = torch.zeros((*orig_prefix, num_l, num_g), dtype=torch.bool, device=query.device)
            empty_sf = torch.zeros((*orig_prefix, num_l, num_g), dtype=torch.float32, device=query.device)
            empty_t = torch.zeros(orig_prefix, dtype=torch.int64, device=query.device)
            return LatticeReadout(
                combined_value=empty_v,
                shallow_value=empty_v.clone(),
                deep_value=empty_v.clone(),
                hit_mask=empty_b,
                slots=empty_s,
                slot_valid=empty_sb,
                slot_mass=empty_sf,
                slot_sig_cos=empty_sf.clone(),
                slot_conflict=empty_sf.clone(),
                tier_used=empty_t,
                overflow_hit_mask=empty_b.clone(),
            )

        flat_unc = uncertainty.reshape(-1).to(device=dev, dtype=torch.float32) if uncertainty is not None else None
        max_tier = 2 if force_max_tier is None else max(0, min(2, int(force_max_tier)))
        p_coarse, path_w, _, query_sig, logits1 = self.router.sample_stage1(flat_q, stochastic=False)

        slots = torch.zeros((n, num_l, num_g, dv), dtype=torch.float32, device=dev)
        slot_valid = torch.zeros((n, num_l, num_g), dtype=torch.bool, device=dev)
        slot_mass = torch.zeros((n, num_l, num_g), dtype=torch.float32, device=dev)
        slot_sig_cos = torch.zeros((n, num_l, num_g), dtype=torch.float32, device=dev)
        slot_conflict = torch.zeros((n, num_l, num_g), dtype=torch.float32, device=dev)
        tier_used = torch.zeros((n,), dtype=torch.int64, device=dev)
        overflow_hit_mask = torch.zeros((n,), dtype=torch.bool, device=dev)
        total_col_rejects = 0
        total_deep_probes = 0
        stage2_tokens = 0
        stage3_tokens = 0

        # ---- Tier 0: Pascal-ranked dense shallow simplex depths (d <= 4) via Stage 1 ----
        shallow_depths = self.config.shallow_depths
        finest_shallow_idx = self.storage.depth_to_idx[shallow_depths[-1]] if shallow_depths else -1
        for d in shallow_depths:
            l_idx = self.storage.depth_to_idx[d]
            val_h, mass_h, sig_h, var_h, valid_h, col_r = self._read_depth_raw(p_coarse, path_w, query_sig, d)
            total_col_rejects += col_r
            gv, gm, gs, gvar, gval = self._group_heads(val_h, mass_h, sig_h, var_h, valid_h)
            slots[:, l_idx] = gv
            slot_mass[:, l_idx] = gm
            slot_sig_cos[:, l_idx] = gs
            slot_conflict[:, l_idx] = gvar
            slot_valid[:, l_idx] = gval

        if finest_shallow_idx >= 0:
            t0_local_mass = slot_mass[:, finest_shallow_idx].max(dim=-1).values
            t0_groups_active = (slot_mass[:, finest_shallow_idx] > float(self.config.min_mass)).sum(dim=-1)
            t0_local_conflict = slot_conflict[:, finest_shallow_idx].median(dim=-1).values
            t0_local_sig = slot_sig_cos[:, finest_shallow_idx].max(dim=-1).values
            t0_local_valid = slot_valid[:, finest_shallow_idx].any(dim=-1)
        else:
            t0_local_mass = torch.ones((n,), dtype=torch.float32, device=dev)
            t0_groups_active = torch.full((n,), num_g, dtype=torch.long, device=dev)
            t0_local_conflict = torch.full((n,), float(self.config.conflict_threshold) + 1.0, device=dev)
            t0_local_sig = torch.zeros((n,), dtype=torch.float32, device=dev)
            t0_local_valid = torch.zeros((n,), dtype=torch.bool, device=dev)

        has_local_density = t0_local_mass > float(self.config.min_mass)
        high_conflict_t0 = t0_local_conflict > float(self.config.conflict_threshold)
        high_unc_t0 = (
            (flat_unc > float(self.config.uncertainty_threshold))
            if flat_unc is not None
            else torch.zeros((n,), dtype=torch.bool, device=dev)
        )
        # Escalate ONLY when local density is present AND signature-verified at Tier 0
        # (so orthogonal/OOD queries with zero signature match abstain immediately at Tier 0 with 0 deep probes!).
        verified_escalate = t0_local_valid & (
            high_conflict_t0 | high_unc_t0 | (t0_local_sig < float(self.config.high_confidence_signature))
        )

        # ---- Tier 1: Mid-depth packed-u64 deep table (d in {8, 16}) via lazy Stage 2 ----
        tier1_depths = self.config.tier1_depths
        need_t1 = (
            has_local_density & verified_escalate
            if (max_tier >= 1 and len(tier1_depths) > 0)
            else torch.zeros((n,), dtype=torch.bool, device=dev)
        )
        p_mid_sub = None
        logits2_sub = None
        if bool(need_t1.any().item()):
            idx_t1 = torch.nonzero(need_t1, as_tuple=False).squeeze(-1)
            tier_used[idx_t1] = 1
            stage2_tokens = int(idx_t1.numel())
            p_mid_sub, _, logits2_sub = self.router.sample_stage2(
                flat_q[idx_t1], p_coarse[idx_t1], logits1[idx_t1], stochastic=False
            )
            qsig_sub = query_sig[idx_t1]
            for d in tier1_depths:
                l_idx = self.storage.depth_to_idx[d]
                val_h, mass_h, sig_h, var_h, valid_h, col_r = self._read_depth_raw(p_mid_sub, path_w, qsig_sub, d)
                total_col_rejects += col_r
                total_deep_probes += stage2_tokens * self.config.num_heads * int(p_coarse.shape[1]) * self.config.coord_dim
                gv, gm, gs, gvar, gval = self._group_heads(val_h, mass_h, sig_h, var_h, valid_h)
                slots[idx_t1, l_idx] = gv
                slot_mass[idx_t1, l_idx] = gm
                slot_sig_cos[idx_t1, l_idx] = gs
                slot_conflict[idx_t1, l_idx] = gvar
                slot_valid[idx_t1, l_idx] = gval

            t1_indices = [self.storage.depth_to_idx[d] for d in tier1_depths]
            t1_mass = slot_mass[idx_t1][:, t1_indices].max(dim=-1).values.max(dim=-1).values
            t1_conflict = slot_conflict[idx_t1][:, t1_indices].max(dim=-1).values.max(dim=-1).values
            t1_sig = slot_sig_cos[idx_t1][:, t1_indices].max(dim=-1).values.max(dim=-1).values
            t1_valid = slot_valid[idx_t1][:, t1_indices].any(dim=-1).any(dim=-1)

            high_unc_t1 = (
                (flat_unc[idx_t1] > float(self.config.high_uncertainty_threshold))
                if flat_unc is not None
                else torch.zeros((idx_t1.numel(),), dtype=torch.bool, device=dev)
            )
            t1_needs_t2 = (
                (t1_mass > float(self.config.min_mass)) | (t0_local_conflict[idx_t1] > float(self.config.conflict_threshold))
            ) & (
                (t1_conflict > float(self.config.conflict_threshold))
                | high_unc_t1
                | (~t1_valid)
                | (t1_sig < float(self.config.high_confidence_signature))
            )
        else:
            idx_t1 = torch.zeros((0,), dtype=torch.long, device=dev)
            t1_needs_t2 = torch.zeros((0,), dtype=torch.bool, device=dev)

        # ---- Tier 2: Deep packed-u64 table (d in {32, 64, 128}) + Overflow Cache via lazy Stage 3 ----
        tier2_depths = self.config.tier2_depths
        ov_vals = torch.zeros((n, dv), dtype=torch.float32, device=dev)
        if max_tier >= 2 and (len(tier2_depths) > 0 or self.storage.overflow_count > 0):
            if len(tier1_depths) == 0:
                idx_t2 = torch.nonzero(
                    has_local_density & verified_escalate,
                    as_tuple=False,
                ).squeeze(-1)
                if idx_t2.numel() > 0:
                    p_mid_for_t2, _, l2_for_t2 = self.router.sample_stage2(
                        flat_q[idx_t2], p_coarse[idx_t2], logits1[idx_t2], stochastic=False
                    )
                else:
                    p_mid_for_t2, l2_for_t2 = None, None
            else:
                idx_t2 = idx_t1[t1_needs_t2]
                if idx_t2.numel() > 0 and p_mid_sub is not None and logits2_sub is not None:
                    p_mid_for_t2 = p_mid_sub[t1_needs_t2]
                    l2_for_t2 = logits2_sub[t1_needs_t2]
                else:
                    p_mid_for_t2, l2_for_t2 = None, None

            if idx_t2.numel() > 0:
                tier_used[idx_t2] = 2
                stage3_tokens = int(idx_t2.numel())
                assert p_mid_for_t2 is not None and l2_for_t2 is not None
                p_deep_sub, _, _ = self.router.sample_stage3(
                    flat_q[idx_t2], p_coarse[idx_t2], p_mid_for_t2, l2_for_t2, stochastic=False
                )
                qsig_sub = query_sig[idx_t2]
                for d in tier2_depths:
                    l_idx = self.storage.depth_to_idx[d]
                    val_h, mass_h, sig_h, var_h, valid_h, col_r = self._read_depth_raw(p_deep_sub, path_w, qsig_sub, d)
                    total_col_rejects += col_r
                    total_deep_probes += stage3_tokens * self.config.num_heads * int(p_coarse.shape[1]) * self.config.coord_dim
                    gv, gm, gs, gvar, gval = self._group_heads(val_h, mass_h, sig_h, var_h, valid_h)
                    slots[idx_t2, l_idx] = gv
                    slot_mass[idx_t2, l_idx] = gm
                    slot_sig_cos[idx_t2, l_idx] = gs
                    slot_conflict[idx_t2, l_idx] = gvar
                    slot_valid[idx_t2, l_idx] = gval

                if self.storage.overflow_count > 0:
                    allowed_ids = None
                    if scope is not None:
                        req = [scope] if isinstance(scope, str) else list(scope)
                        if not any(s in ("*", "all") for s in req):
                            allowed_ids = [self.scope_to_id[s] for s in req if s in self.scope_to_id]
                    ov_v_sub, ov_hit_sub, _ = self.storage.lookup_overflow(
                        flat_q[idx_t2], qsig_sub, allowed_scope_ids=allowed_ids
                    )
                    ov_vals[idx_t2] = ov_v_sub
                    overflow_hit_mask[idx_t2] = ov_hit_sub

        # Guard against spurious coarse-depth hits on OOD queries.
        if finest_shallow_idx >= 0 and num_l > 1:
            local_verified = slot_valid[:, finest_shallow_idx:].any(dim=-1).any(dim=-1) | overflow_hit_mask
            for d in shallow_depths[:-1]:
                l_idx = self.storage.depth_to_idx[d]
                homogeneous = slot_conflict[:, l_idx] <= float(self.config.conflict_threshold)
                allow_coarse = local_verified.unsqueeze(-1) | homogeneous
                slot_valid[:, l_idx] = slot_valid[:, l_idx] & allow_coarse
                slots[:, l_idx] = torch.where(
                    slot_valid[:, l_idx].unsqueeze(-1),
                    slots[:, l_idx],
                    torch.zeros_like(slots[:, l_idx]),
                )

        combined, shallow_val, deep_val, hit_mask = self.slot_aggregator(
            flat_q, slots, slot_valid, slot_mass, slot_sig_cos, slot_conflict
        )

        if bool(overflow_hit_mask.any().item()):
            ov_m = overflow_hit_mask.unsqueeze(-1)
            combined = torch.where(ov_m, ov_vals, combined)
            deep_val = torch.where(ov_m, ov_vals, deep_val)
            hit_mask = hit_mask | overflow_hit_mask

        hit_u = hit_mask.unsqueeze(-1)
        combined = torch.where(hit_u, combined, torch.zeros_like(combined))
        shallow_val = torch.where(hit_u, shallow_val, torch.zeros_like(shallow_val))
        deep_val = torch.where(hit_u, deep_val, torch.zeros_like(deep_val))

        if record_telemetry:
            self._record_telemetry(
                tier_used, hit_mask, overflow_hit_mask, total_col_rejects, total_deep_probes, stage2_tokens, stage3_tokens
            )

        out_dev = query.device
        return LatticeReadout(
            combined_value=combined.reshape(*orig_prefix, dv).to(out_dev),
            shallow_value=shallow_val.reshape(*orig_prefix, dv).to(out_dev),
            deep_value=deep_val.reshape(*orig_prefix, dv).to(out_dev),
            hit_mask=hit_mask.reshape(*orig_prefix).to(out_dev),
            slots=slots.reshape(*orig_prefix, num_l, num_g, dv).to(out_dev),
            slot_valid=slot_valid.reshape(*orig_prefix, num_l, num_g).to(out_dev),
            slot_mass=slot_mass.reshape(*orig_prefix, num_l, num_g).to(out_dev),
            slot_sig_cos=slot_sig_cos.reshape(*orig_prefix, num_l, num_g).to(out_dev),
            slot_conflict=slot_conflict.reshape(*orig_prefix, num_l, num_g).to(out_dev),
            tier_used=tier_used.reshape(*orig_prefix).to(out_dev),
            overflow_hit_mask=overflow_hit_mask.reshape(*orig_prefix).to(out_dev),
        )

    def forward(
        self,
        query: torch.Tensor,
        *,
        uncertainty: torch.Tensor | None = None,
        force_max_tier: int | None = None,
        scope: str | Sequence[str] | None = None,
    ) -> tuple[torch.Tensor, torch.Tensor]:
        ro = self.read(query, uncertainty=uncertainty, force_max_tier=force_max_tier, scope=scope)
        return ro.deep_value, ro.hit_mask

    # ---- Joint Multi-Depth Compilation with Monotone Depth Penalty alpha_d ----

    def compile_kv_bank(
        self,
        keys: torch.Tensor,
        values: torch.Tensor,
        *,
        scope_ids: torch.Tensor | None = None,
        init_router: bool = True,
        pcg_refine: bool = True,
        router_warmup_steps: int = 0,
        router_warmup_lr: float = 2e-2,
        populate_overflow_residuals: bool = True,
    ) -> dict[str, Any]:
        """Compile ``(keys, values)`` jointly across all depths with monotone penalty ``alpha_d = alpha_0 * rho^{log2(d+1)}``.

        Solves ``min_M || sum_d A_d M_d - Y ||_F^2 + sum_d alpha_d ||M_d||_F^2`` via batched
        per-node Jacobi-PCG so shared structure naturally flows into shallow dense layers (``d <= 4``)
        and conflicting per-item residuals are placed into deep hash layers (``d >= 8``).
        """
        if keys.ndim != 2 or values.ndim != 2 or keys.shape[0] != values.shape[0]:
            raise ValueError("keys [N, D_k] and values [N, D_v] must be 2D with matching N")
        if int(keys.shape[1]) != self.config.key_dim or int(values.shape[1]) != self.config.value_dim:
            raise ValueError(
                f"Expected dims ({self.config.key_dim}, {self.config.value_dim}), "
                f"got ({keys.shape[1]}, {values.shape[1]})"
            )
        dev = self.storage.shallow_M.device
        kn = F.normalize(keys.detach().to(device=dev, dtype=torch.float32), dim=-1, eps=1e-6)
        vf = values.detach().to(device=dev, dtype=torch.float32)
        n = int(kn.shape[0])
        self.num_records = n
        self.metadata["num_records"] = n
        if n == 0:
            return {"num_records": 0, "overflow_added": 0}

        if init_router:
            self.router.init_from_keys(kn)

        if int(router_warmup_steps) > 0:
            self._warmup_router_implicit_pcg(kn, vf, steps=int(router_warmup_steps), lr=float(router_warmup_lr))

        self.storage = HybridLatticeStorage(self.config).to(dev)

        with torch.no_grad():
            stages = self.router.sample_all_stages(kn, stochastic=False)
            p_coarse = stages["p_coarse"]
            p_mid = stages["p_mid"]
            p_deep = stages["p_deep"]
            path_w = stages["path_weights"]
            sigs = stages["sig"]
            s_cnt = int(p_coarse.shape[1])
            h_cnt = int(self.config.num_heads)
            k = int(self.config.coord_dim)
            dv = int(self.config.value_dim)
            ds = int(self.config.signature_dim)
            depth_alphas = self.config.depth_alphas()

            # Collect sparse incidence edges across ALL depths into ONE joint multi-depth problem
            # per head (batched across all H heads cleanly!).
            all_rows: list[torch.Tensor] = []
            all_cols: list[torch.Tensor] = []
            all_w: list[torch.Tensor] = []
            all_node_alphas: list[torch.Tensor] = []
            depth_meta: list[dict[str, Any]] = []
            col_offset = 0

            for l_idx, depth in enumerate(self.config.depths):
                alpha_d = depth_alphas[l_idx]
                if depth <= self.config.shallow_max_depth:
                    stage_p = p_coarse
                elif depth <= self.config.tier1_max_depth:
                    stage_p = p_mid
                else:
                    stage_p = p_deep
                vertices, bary_w = kuhn_barycentric_triangulate(stage_p, depth)  # [N, S, H, V, k]
                v_cnt = int(vertices.shape[-2])
                m_pts = s_cnt * v_cnt
                comb_w = bary_w * path_w.view(1, s_cnt, 1, 1)
                verts_h = vertices.permute(2, 0, 1, 3, 4).reshape(h_cnt, n, m_pts, k)
                w_h = comb_w.permute(2, 0, 1, 3).reshape(h_cnt, n, m_pts)

                if depth <= self.config.shallow_max_depth:
                    lin_h = shallow_linear_index(
                        verts_h, depth, self.storage.shallow_offsets[depth], self.storage.binom_table
                    )
                    head_base = (
                        torch.arange(h_cnt, device=dev, dtype=torch.long).view(h_cnt, 1, 1)
                        * self.storage.total_shallow_nodes
                    )
                    global_ids = (lin_h + head_base).reshape(-1)
                    unique_ids, inv_cols = torch.unique(global_ids, return_inverse=True)
                    num_u = int(unique_ids.numel())
                else:
                    h_ids = torch.arange(h_cnt, device=dev, dtype=torch.int64).view(h_cnt, 1, 1).expand(h_cnt, n, m_pts)
                    pkeys = pack_coord_u64(h_ids, l_idx, verts_h).reshape(-1)
                    unique_ids, inv_cols = torch.unique(pkeys, return_inverse=True)
                    num_u = int(unique_ids.numel())

                row_idx = (
                    (torch.arange(h_cnt, device=dev, dtype=torch.long).view(h_cnt, 1) * n)
                    + torch.arange(n, device=dev, dtype=torch.long).view(1, n)
                ).unsqueeze(-1).expand(h_cnt, n, m_pts).reshape(-1)
                w_flat = w_h.reshape(-1)
                nz = w_flat > 1e-8
                row_nz = row_idx[nz]
                col_nz_local = inv_cols[nz]
                w_nz = w_flat[nz]

                all_rows.append(row_nz)
                all_cols.append(col_nz_local + col_offset)
                all_w.append(w_nz)
                all_node_alphas.append(torch.full((num_u,), alpha_d, dtype=torch.float32, device=dev))
                depth_meta.append(
                    {
                        "depth": depth,
                        "is_shallow": depth <= self.config.shallow_max_depth,
                        "unique_ids": unique_ids,
                        "offset": col_offset,
                        "num_u": num_u,
                        "row_nz": row_nz,
                        "col_nz_local": col_nz_local,
                        "w_nz": w_nz,
                    }
                )
                col_offset += num_u

            joint_rows = torch.cat(all_rows, dim=0)
            joint_cols = torch.cat(all_cols, dim=0)
            joint_w = torch.cat(all_w, dim=0)
            joint_alphas = torch.cat(all_node_alphas, dim=0)
            total_u = int(col_offset)
            targets_all = vf.unsqueeze(0).expand(h_cnt, n, dv).reshape(h_cnt * n, dv)

            if pcg_refine:
                joint_m = solve_lattice_pcg(
                    joint_rows,
                    joint_cols,
                    joint_w,
                    targets_all,
                    total_u,
                    node_alphas=joint_alphas,
                    max_iter=self.config.pcg_max_iter,
                    tol=self.config.pcg_tol,
                )
            else:
                # Non-PCG fallback: distribute inversely proportional to alpha_d.
                inv_a = 1.0 / joint_alphas
                w_sum_row = torch.zeros((h_cnt * n,), dtype=torch.float32, device=dev)
                w_sum_row.index_add_(0, joint_rows, joint_w * inv_a[joint_cols])
                eff_w = joint_w * inv_a[joint_cols] / w_sum_row[joint_rows].clamp_min(1e-8)
                node_c_all = torch.zeros((total_u,), dtype=torch.float32, device=dev)
                node_c_all.index_add_(0, joint_cols, joint_w)
                node_m_sum = torch.zeros((total_u, dv), dtype=torch.float32, device=dev)
                node_m_sum.index_add_(0, joint_cols, vf[joint_rows % n] * eff_w.unsqueeze(-1))
                joint_m = node_m_sum / node_c_all.clamp_min(1e-8).unsqueeze(-1)

            overflow_item_mask = torch.zeros((n,), dtype=torch.bool, device=dev)

            for meta in depth_meta:
                off = int(meta["offset"])
                num_u = int(meta["num_u"])
                row_nz = meta["row_nz"]
                col_nz = meta["col_nz_local"]
                w_nz = meta["w_nz"]
                item_idx_nz = row_nz % n
                node_m = joint_m[off : off + num_u]

                # Per-node mass c, normalized signature s, and exact within-node target conflict variance v.
                node_c = torch.zeros((num_u,), dtype=torch.float32, device=dev)
                node_c.index_add_(0, col_nz, w_nz)

                node_s_sum = torch.zeros((num_u, ds), dtype=torch.float32, device=dev)
                node_s_sum.index_add_(0, col_nz, sigs[item_idx_nz] * w_nz.unsqueeze(-1))
                node_s = F.normalize(node_s_sum, dim=-1, eps=1e-6)

                node_y_sum = torch.zeros((num_u, dv), dtype=torch.float32, device=dev)
                node_y_sum.index_add_(0, col_nz, vf[item_idx_nz] * w_nz.unsqueeze(-1))
                node_y_mean = node_y_sum / node_c.clamp_min(1e-8).unsqueeze(-1)
                diff_sq = (vf[item_idx_nz] - node_y_mean[col_nz]).pow(2).mean(dim=-1)
                node_v_num = torch.zeros((num_u,), dtype=torch.float32, device=dev)
                node_v_num.index_add_(0, col_nz, w_nz * diff_sq)
                node_v = node_v_num / node_c.clamp_min(1e-8)

                if meta["is_shallow"]:
                    unique_cols = meta["unique_ids"]
                    u_h = unique_cols // self.storage.total_shallow_nodes
                    u_l = unique_cols % self.storage.total_shallow_nodes
                    self.storage.shallow_M[u_h, u_l] = node_m
                    self.storage.shallow_c[u_h, u_l] = node_c
                    self.storage.shallow_s[u_h, u_l] = node_s
                    self.storage.shallow_v[u_h, u_l] = node_v
                else:
                    unique_pkeys = meta["unique_ids"]
                    inserted = self.storage.insert_deep_nodes(unique_pkeys, node_m, node_c, node_s, node_v)
                    if not bool(inserted.all().item()):
                        failed_u = ~inserted
                        failed_edges = failed_u[col_nz]
                        if bool(failed_edges.any().item()):
                            overflow_item_mask[item_idx_nz[failed_edges]] = True

            # Check joint multi-depth reconstruction error for exact overflow promotion.
            if populate_overflow_residuals:
                joint_recon = _sparse_a_matmul(joint_rows, joint_cols, joint_w, joint_m, h_cnt * n).reshape(h_cnt, n, dv)
                pred_mean = joint_recon.mean(dim=0)
                rel_err = (pred_mean - vf).norm(dim=-1) / vf.norm(dim=-1).clamp_min(1e-4)
                overflow_item_mask = overflow_item_mask | (rel_err > float(self.config.overflow_residual_tol))

            ov_added = 0
            if bool(overflow_item_mask.any().item()):
                ov_idx = torch.nonzero(overflow_item_mask, as_tuple=False).squeeze(-1)
                ov_sc = scope_ids[ov_idx] if scope_ids is not None else None
                self.storage.append_overflow(kn[ov_idx], vf[ov_idx], sigs[ov_idx], scope_ids=ov_sc)
                ov_added = int(ov_idx.numel())

        return {
            "num_records": n,
            "shallow_nodes_per_head": self.config.total_shallow_nodes_per_head,
            "shallow_active": self.storage.shallow_active_count,
            "deep_active": self.storage.deep_count,
            "overflow_added": ov_added,
        }

    def _warmup_router_implicit_pcg(
        self,
        keys: torch.Tensor,
        values: torch.Tensor,
        *,
        steps: int = 8,
        lr: float = 2e-2,
    ) -> None:
        """Fast offline implicit-diff PCG warmup on ``(K, V)`` + noisy queries + hard negatives + load balancing."""
        n = int(keys.shape[0])
        if n < 2:
            return
        dev = keys.device
        warm_depths = tuple(d for d in self.config.depths if d in (2, 4, 8)) or (self.config.depths[0],)
        opt = torch.optim.Adam(self.router.parameters(), lr=float(lr))
        gen = torch.Generator(device="cpu").manual_seed(0x5741524D)

        h_cnt = int(self.config.num_heads)
        k = int(self.config.coord_dim)

        was_training = self.router.training
        self.router.train()
        try:
            for _ in range(int(steps)):
                opt.zero_grad(set_to_none=True)
                st_k = self.router.sample_all_stages(keys, stochastic=True)
                s_cnt = int(st_k["p_coarse"].shape[1])

                noise = torch.randn(keys.shape, generator=gen, dtype=torch.float32).to(dev) * 0.04
                q_noisy = F.normalize(keys + noise, dim=-1, eps=1e-6)
                st_q = self.router.sample_all_stages(q_noisy, stochastic=False)

                n_neg = min(n, 64)
                raw_neg = torch.randn((n_neg, keys.shape[1]), generator=gen, dtype=torch.float32).to(dev)
                ref_k = keys[:n_neg]
                raw_neg = raw_neg - (raw_neg * ref_k).sum(dim=-1, keepdim=True) * ref_k
                q_neg = F.normalize(raw_neg, dim=-1, eps=1e-6)
                st_neg = self.router.sample_all_stages(q_neg, stochastic=False)

                rows_all, cols_all, w_all_list, alphas_list = [], [], [], []
                q_inv_list, q_w_list = [], []
                neg_inv_list, neg_w_list = [], []
                col_off = 0

                for l_idx, d in enumerate(warm_depths):
                    alpha_d = float(self.config.alpha_0 * (self.config.alpha_rho ** math.log2(float(d) + 1.0)))
                    pk = st_k["p_coarse"] if d <= self.config.shallow_max_depth else st_k["p_mid"]
                    pq = st_q["p_coarse"] if d <= self.config.shallow_max_depth else st_q["p_mid"]
                    pn = st_neg["p_coarse"] if d <= self.config.shallow_max_depth else st_neg["p_mid"]

                    vk, bk = kuhn_barycentric_triangulate(pk, d)
                    vq, bq = kuhn_barycentric_triangulate(pq, d)
                    vn, bn = kuhn_barycentric_triangulate(pn, d)
                    v_cnt = int(vk.shape[-2])
                    m_pts = s_cnt * v_cnt

                    wk = (bk * st_k["path_weights"].view(1, s_cnt, 1, 1)).permute(2, 0, 1, 3).reshape(h_cnt, n, m_pts)
                    wq = (bq * st_q["path_weights"].view(1, s_cnt, 1, 1)).permute(2, 0, 1, 3).reshape(h_cnt, n, m_pts)
                    wn = (bn * st_neg["path_weights"].view(1, s_cnt, 1, 1)).permute(2, 0, 1, 3).reshape(h_cnt, n_neg, m_pts)

                    vk_h = vk.permute(2, 0, 1, 3, 4).reshape(h_cnt, n, m_pts, k)
                    vq_h = vq.permute(2, 0, 1, 3, 4).reshape(h_cnt, n, m_pts, k)
                    vn_h = vn.permute(2, 0, 1, 3, 4).reshape(h_cnt, n_neg, m_pts, k)

                    cat_v = torch.cat((vk_h, vq_h, vn_h), dim=1)
                    h_ids = torch.arange(h_cnt, device=dev, dtype=torch.int64).view(h_cnt, 1, 1).expand(
                        h_cnt, cat_v.shape[1], m_pts
                    )
                    p_packed = pack_coord_u64(h_ids, l_idx, cat_v).reshape(-1)
                    uniq, inv = torch.unique(p_packed, return_inverse=True)
                    num_u = int(uniq.numel())
                    inv_3d = inv.reshape(h_cnt, cat_v.shape[1], m_pts) + col_off

                    rows = (
                        (torch.arange(h_cnt, device=dev, dtype=torch.long).view(h_cnt, 1) * n)
                        + torch.arange(n, device=dev, dtype=torch.long).view(1, n)
                    ).unsqueeze(-1).expand(h_cnt, n, m_pts).reshape(-1)

                    rows_all.append(rows)
                    cols_all.append(inv_3d[:, :n, :].reshape(-1))
                    w_all_list.append(wk.reshape(-1))
                    alphas_list.append(torch.full((num_u,), alpha_d, dtype=torch.float32, device=dev))

                    q_inv_list.append(inv_3d[:, n : 2 * n, :])
                    q_w_list.append(wq)
                    neg_inv_list.append(inv_3d[:, 2 * n :, :])
                    neg_w_list.append(wn)
                    col_off += num_u

                targets_all = values.unsqueeze(0).expand(h_cnt, n, values.shape[-1]).reshape(h_cnt * n, values.shape[-1])
                m_sol = solve_lattice_pcg(
                    torch.cat(rows_all, dim=0),
                    torch.cat(cols_all, dim=0),
                    torch.cat(w_all_list, dim=0),
                    targets_all,
                    int(col_off),
                    node_alphas=torch.cat(alphas_list, dim=0),
                    max_iter=min(24, self.config.pcg_max_iter),
                    tol=1e-5,
                )

                pred_noisy = sum((qw.unsqueeze(-1) * m_sol[qi]).sum(dim=2) for qw, qi in zip(q_w_list, q_inv_list))
                pred_neg = sum((nw.unsqueeze(-1) * m_sol[ni]).sum(dim=2) for nw, ni in zip(neg_w_list, neg_inv_list))
                pos_loss = F.mse_loss(pred_noisy, values.unsqueeze(0).expand_as(pred_noisy))
                neg_loss = pred_neg.pow(2).mean() * 0.15
                lb_loss = self.router.load_balancing_loss(st_k["p_coarse"]) * 0.1
                loss = pos_loss + neg_loss + lb_loss
                loss.backward()
                torch.nn.utils.clip_grad_norm_(self.router.parameters(), 2.0)
                opt.step()
        finally:
            self.router.train(was_training)

    @torch.no_grad()
    def apply_drift_coupled_decay(
        self,
        probe_keys: torch.Tensor,
        prev_paths: torch.Tensor | None = None,
        *,
        drift_coeff: float = 2.0,
        min_mass: float | None = None,
    ) -> tuple[torch.Tensor, dict[str, float]]:
        """Depth-graded drift-coupled decay + dead-slot reclamation for online/co-training stability.

        Measures actual simplex path shift ``delta_p = (curr_paths - prev_paths).abs().sum(-1).mean()``
        across all 3 hierarchical router stages on ``probe_keys``, decays each depth ``d`` by
        ``gamma_d = exp(-drift_coeff * d * delta_p)`` (shedding stale deep coordinates rapidly while
        preserving general shallow layers, and auto-converging to ``gamma_d = 1.0`` once frozen), and
        reclaims dead deep hash-table slots whose decayed mass drops below ``min_mass``.
        """
        if float(drift_coeff) < 0.0:
            raise ValueError(f"drift_coeff must be >= 0, got {drift_coeff}")
        dev = self.storage.shallow_M.device
        eff_min_mass = float(self.config.min_mass) if min_mass is None else float(min_mass)

        pk = probe_keys.detach().to(device=dev, dtype=torch.float32)
        if pk.ndim == 1:
            pk = pk.unsqueeze(0)
        stages = self.router.sample_all_stages(pk, stochastic=False)
        # Stack all 3 hierarchical stages -> [N, 3, S, H, k] so drift in any stage is measured.
        curr_paths = torch.stack((stages["p_coarse"], stages["p_mid"], stages["p_deep"]), dim=1).detach()

        if prev_paths is None:
            delta_p = 0.0
        else:
            prev_t = prev_paths.detach().to(device=dev, dtype=curr_paths.dtype)
            if prev_t.shape != curr_paths.shape:
                raise ValueError(
                    f"prev_paths shape {tuple(prev_t.shape)} != curr_paths shape {tuple(curr_paths.shape)}"
                )
            delta_p = float((curr_paths - prev_t).abs().sum(dim=-1).mean().item())

        gammas: dict[int, float] = {
            d: float(math.exp(-float(drift_coeff) * float(d) * delta_p)) for d in self.config.depths
        }
        reclaimed_shallow = 0
        reclaimed_deep = 0

        if delta_p > 0.0:
            # 1. Decay shallow dense layers and reclaim dead cells below eff_min_mass.
            for d in self.config.shallow_depths:
                g_d = gammas[d]
                off = self.storage.shallow_offsets[d]
                cnt = math.comb(d + self.config.coord_dim - 1, self.config.coord_dim - 1)
                c_slice = self.storage.shallow_c[:, off : off + cnt]
                was_alive = c_slice > 0.0
                c_slice.mul_(g_d)
                dead_sh = was_alive & (c_slice < eff_min_mass)
                n_dead_sh = int(dead_sh.sum().item())
                if n_dead_sh > 0:
                    reclaimed_shallow += n_dead_sh
                    c_slice[dead_sh] = 0.0
                    self.storage.shallow_M[:, off : off + cnt][dead_sh] = 0.0
                    self.storage.shallow_s[:, off : off + cnt][dead_sh] = 0.0
                    self.storage.shallow_v[:, off : off + cnt][dead_sh] = 0.0

            # 2. Decay deep open-addressed hash table per depth and reclaim dead slots.
            occ = self.storage.deep_keys != 0
            if bool(occ.any().item()):
                occ_idx = torch.nonzero(occ, as_tuple=False).squeeze(-1)
                d_indices = ((self.storage.deep_keys[occ_idx] >> _DEPTH_SHIFT) & 0xF).to(torch.long)
                for d in self.config.deep_depths:
                    l_idx = self.storage.depth_to_idx[d]
                    sel = occ_idx[d_indices == l_idx]
                    if sel.numel() > 0:
                        self.storage.deep_c[sel] = self.storage.deep_c[sel] * float(gammas[d])

                dead_deep = occ & (self.storage.deep_c < eff_min_mass)
                reclaimed_deep = int(dead_deep.sum().item())
                if reclaimed_deep > 0:
                    self.storage.deep_keys[dead_deep] = 0
                    self.storage.deep_M[dead_deep] = 0.0
                    self.storage.deep_c[dead_deep] = 0.0
                    self.storage.deep_s[dead_deep] = 0.0
                    self.storage.deep_v[dead_deep] = 0.0
                    # Rehash live entries to keep open-addressed linear-probing chains intact with zero tombstones.
                    self.storage._resize_deep_table(self.storage.deep_capacity)

        stats: dict[str, float] = {
            "delta_p": float(delta_p),
            "drift_coeff": float(drift_coeff),
            "gamma_shallow": float(gammas[self.config.depths[0]]),
            "gamma_deep": float(gammas[self.config.depths[-1]]),
            "reclaimed_shallow_slots": float(reclaimed_shallow),
            "reclaimed_deep_slots": float(reclaimed_deep),
            "live_deep_slots": float(self.storage.deep_count),
            **{f"gamma_d{d}": float(g) for d, g in gammas.items()},
        }
        return curr_paths.clone(), stats

    # ---- Serialization, Mixed-Precision Export, and Matryoshka Truncation ----

    def checkpoint_payload(self) -> dict[str, Any]:
        return {
            "schema": LATTICE_SCHEMA_V2,
            "format_version": 2,
            "config": self.config.to_dict(),
            "router_state_dict": {k: v.detach().cpu() for k, v in self.router.state_dict().items()},
            "slot_aggregator_state_dict": {
                k: v.detach().cpu() for k, v in self.slot_aggregator.state_dict().items()
            },
            "shallow_dense": {
                "M": self.storage.shallow_M.detach().cpu(),
                "c": self.storage.shallow_c.detach().cpu(),
                "s": self.storage.shallow_s.detach().cpu(),
                "v": self.storage.shallow_v.detach().cpu(),
            },
            "deep_table": {
                "capacity": int(self.storage.deep_capacity),
                "keys": self.storage.deep_keys.detach().cpu(),
                "M": self.storage.deep_M.detach().cpu(),
                "c": self.storage.deep_c.detach().cpu(),
                "s": self.storage.deep_s.detach().cpu(),
                "v": self.storage.deep_v.detach().cpu(),
            },
            "overflow_cache": {
                "keys": self.storage.overflow_keys.detach().cpu(),
                "values": self.storage.overflow_values.detach().cpu(),
                "mass": self.storage.overflow_mass.detach().cpu(),
                "signatures": self.storage.overflow_signatures.detach().cpu(),
                "scope_ids": self.storage.overflow_scope_ids.detach().cpu(),
            },
            "scopes": list(self.scopes),
            "scope_to_id": dict(self.scope_to_id),
            "num_records": int(self.num_records),
            "metadata": dict(self.metadata),
        }

    def save(self, path_or_dir: str | Path) -> Path:
        p = Path(path_or_dir)
        out_path = (p / LATTICE_KB_FILENAMES[0]) if (p.is_dir() or not p.suffix) else p
        out_path.parent.mkdir(parents=True, exist_ok=True)
        tmp = out_path.with_suffix(out_path.suffix + ".tmp")
        torch.save(self.checkpoint_payload(), tmp)
        tmp.replace(out_path)
        return out_path

    def export_mixed_precision(self) -> dict[str, Any]:
        """Depth-graded mixed precision export: ``bf16`` shallow, ``int8`` mid (8/16), ``int4`` deep (32/64/128)."""
        occ = self.storage.deep_keys != 0
        occ_keys = self.storage.deep_keys[occ].detach().cpu()
        occ_m = self.storage.deep_M[occ].detach().cpu().float()
        occ_c = self.storage.deep_c[occ].detach().cpu().half()
        occ_s = self.storage.deep_s[occ].detach().cpu().float()
        occ_v = self.storage.deep_v[occ].detach().cpu().half()

        depth_indices = ((occ_keys >> _DEPTH_SHIFT) & 0xF).to(torch.long)
        mid_depth_ids = {self.storage.depth_to_idx[d] for d in self.config.tier1_depths}
        is_mid = torch.zeros_like(depth_indices, dtype=torch.bool)
        for did in mid_depth_ids:
            is_mid = is_mid | (depth_indices == did)
        is_deep = ~is_mid

        def _quantize_int8(x: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
            if x.numel() == 0:
                return torch.zeros(x.shape, dtype=torch.int8), torch.zeros((x.shape[0], 1), dtype=torch.float16)
            scale = x.abs().amax(dim=-1, keepdim=True).clamp_min(1e-8) / 127.0
            q = torch.round(x / scale).clamp(-127, 127).to(torch.int8)
            return q, scale.to(torch.float16)

        def _quantize_int4_packed(x: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor, int]:
            orig_d = int(x.shape[-1])
            if x.numel() == 0:
                packed_d = (orig_d + 1) // 2
                return (
                    torch.zeros((0, packed_d), dtype=torch.uint8),
                    torch.zeros((0, 1), dtype=torch.float16),
                    orig_d,
                )
            scale = x.abs().amax(dim=-1, keepdim=True).clamp_min(1e-8) / 7.0
            q = torch.round(x / scale).clamp(-8, 7).to(torch.int16) + 8
            if orig_d % 2 == 1:
                q = F.pad(q, (0, 1), value=8)
            lo = q[:, 0::2].to(torch.uint8)
            hi = q[:, 1::2].to(torch.uint8)
            packed = (lo & 0x0F) | ((hi & 0x0F) << 4)
            return packed, scale.to(torch.float16), orig_d

        mid_m_q, mid_m_s = _quantize_int8(occ_m[is_mid])
        deep_m_q4, deep_m_s, deep_orig_d = _quantize_int4_packed(occ_m[is_deep])
        occ_sig_q, occ_sig_s = _quantize_int8(occ_s)
        sh_sig_q, sh_sig_s = _quantize_int8(
            self.storage.shallow_s.detach().cpu().float().reshape(-1, self.config.signature_dim)
        )

        return {
            "schema": LATTICE_SCHEMA_MIXED,
            "format_version": 2,
            "config": self.config.to_dict(),
            "router_state_dict": {k: v.detach().cpu() for k, v in self.router.state_dict().items()},
            "slot_aggregator_state_dict": {
                k: v.detach().cpu() for k, v in self.slot_aggregator.state_dict().items()
            },
            "shallow_bf16": {
                "M": self.storage.shallow_M.detach().cpu().to(torch.bfloat16),
                "c": self.storage.shallow_c.detach().cpu().to(torch.float16),
                "s_q8": sh_sig_q.reshape(self.storage.shallow_s.shape),
                "s_scale": sh_sig_s.reshape(*self.storage.shallow_s.shape[:-1], 1),
                "v": self.storage.shallow_v.detach().cpu().to(torch.float16),
            },
            "deep_mid_int8": {
                "keys": occ_keys[is_mid],
                "M_q8": mid_m_q,
                "M_scale": mid_m_s,
                "c": occ_c[is_mid],
                "s_q8": occ_sig_q[is_mid],
                "s_scale": occ_sig_s[is_mid],
                "v": occ_v[is_mid],
            },
            "deep_fine_int4": {
                "keys": occ_keys[is_deep],
                "M_q4_packed": deep_m_q4,
                "M_scale": deep_m_s,
                "value_dim": deep_orig_d,
                "c": occ_c[is_deep],
                "s_q8": occ_sig_q[is_deep],
                "s_scale": occ_sig_s[is_deep],
                "v": occ_v[is_deep],
            },
            "overflow_cache": {
                "keys": self.storage.overflow_keys.detach().cpu().to(torch.float16),
                "values": self.storage.overflow_values.detach().cpu().to(torch.float16),
                "mass": self.storage.overflow_mass.detach().cpu().to(torch.float16),
                "signatures": self.storage.overflow_signatures.detach().cpu().to(torch.float16),
                "scope_ids": self.storage.overflow_scope_ids.detach().cpu(),
            },
            "scopes": list(self.scopes),
            "scope_to_id": dict(self.scope_to_id),
            "num_records": int(self.num_records),
            "metadata": dict(self.metadata),
        }

    def save_mixed_precision(self, path: str | Path) -> Path:
        out_path = Path(path)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        tmp = out_path.with_suffix(out_path.suffix + ".tmp")
        torch.save(self.export_mixed_precision(), tmp)
        tmp.replace(out_path)
        return out_path

    def export_matryoshka(self, *, max_depth: int = 4) -> "LatticePositionKB":
        """Matryoshka depth truncation (e.g. ``d <= 4`` -> 153 dense simplex nodes/head for browser/wllama)."""
        kept_depths = tuple(d for d in self.config.depths if d <= int(max_depth))
        if not kept_depths:
            raise ValueError(f"No configured depths <= max_depth={max_depth} in {self.config.depths}")
        cfg_dict = self.config.to_dict()
        cfg_dict["depths"] = list(kept_depths)
        cfg_dict["shallow_max_depth"] = min(int(self.config.shallow_max_depth), int(max_depth))
        if all(d <= cfg_dict["shallow_max_depth"] for d in kept_depths):
            cfg_dict["deep_table_capacity"] = 256
        new_cfg = LatticeConfig.from_dict(cfg_dict)
        dev = self.storage.shallow_M.device
        out = LatticePositionKB(
            new_cfg,
            scopes=self.scopes,
            metadata={**self.metadata, "matryoshka_max_depth": int(max_depth)},
        ).to(dev)
        out.num_records = self.num_records
        out.router.load_state_dict(self.router.state_dict(), strict=True)

        with torch.no_grad():
            kept_l_indices = [self.storage.depth_to_idx[d] for d in kept_depths]
            out.slot_aggregator.depth_gate.copy_(self.slot_aggregator.depth_gate[kept_l_indices])
            out.slot_aggregator.log_mass_tau.copy_(self.slot_aggregator.log_mass_tau[kept_l_indices])
            out.slot_aggregator.group_bias.copy_(self.slot_aggregator.group_bias)
            out.slot_aggregator.quality_weights.copy_(self.slot_aggregator.quality_weights)
            out.slot_aggregator.q_proj.weight.copy_(self.slot_aggregator.q_proj.weight)
            out.slot_aggregator.s_proj.weight.copy_(self.slot_aggregator.s_proj.weight)

            for d in new_cfg.shallow_depths:
                src_off = self.storage.shallow_offsets[d]
                dst_off = out.storage.shallow_offsets[d]
                cnt = math.comb(d + new_cfg.coord_dim - 1, new_cfg.coord_dim - 1)
                out.storage.shallow_M[:, dst_off : dst_off + cnt] = self.storage.shallow_M[:, src_off : src_off + cnt]
                out.storage.shallow_c[:, dst_off : dst_off + cnt] = self.storage.shallow_c[:, src_off : src_off + cnt]
                out.storage.shallow_s[:, dst_off : dst_off + cnt] = self.storage.shallow_s[:, src_off : src_off + cnt]
                out.storage.shallow_v[:, dst_off : dst_off + cnt] = self.storage.shallow_v[:, src_off : src_off + cnt]

            if new_cfg.deep_depths:
                occ = self.storage.deep_keys != 0
                occ_k = self.storage.deep_keys[occ]
                old_d_idx = ((occ_k >> _DEPTH_SHIFT) & 0xF).to(torch.long)
                keep_old_ids = {self.storage.depth_to_idx[d] for d in new_cfg.deep_depths}
                keep_mask = torch.zeros_like(old_d_idx, dtype=torch.bool)
                for oid in keep_old_ids:
                    keep_mask = keep_mask | (old_d_idx == oid)
                if bool(keep_mask.any().item()):
                    k_kept = occ_k[keep_mask].clone()
                    d_old_kept = old_d_idx[keep_mask]
                    for d in new_cfg.deep_depths:
                        oid = self.storage.depth_to_idx[d]
                        nid = out.storage.depth_to_idx[d]
                        sel = d_old_kept == oid
                        if bool(sel.any().item()):
                            k_kept[sel] = (k_kept[sel] & ~(0xF << _DEPTH_SHIFT)) | (nid << _DEPTH_SHIFT)
                    out.storage.insert_deep_nodes(
                        k_kept,
                        self.storage.deep_M[occ][keep_mask],
                        self.storage.deep_c[occ][keep_mask],
                        self.storage.deep_s[occ][keep_mask],
                        self.storage.deep_v[occ][keep_mask],
                    )
        return out

    @classmethod
    def from_payload(
        cls,
        payload: Mapping[str, Any],
        *,
        device: str | torch.device | None = None,
    ) -> "LatticePositionKB":
        schema = str(payload.get("schema") or LATTICE_SCHEMA_V2)
        if schema not in (LATTICE_SCHEMA_V2, LATTICE_SCHEMA_MIXED, LATTICE_SCHEMA_MATRYOSHKA):
            raise ValueError(f"Unsupported lattice checkpoint schema: {schema!r}")

        cfg = LatticeConfig.from_dict(payload["config"])
        kb = cls(
            cfg,
            scopes=payload.get("scopes") or ("default",),
            metadata=payload.get("metadata") or {},
        )
        kb.num_records = int(payload.get("num_records", kb.metadata.get("num_records", 0)))

        router_sd = payload.get("router_state_dict") or payload.get("router")
        if router_sd is not None:
            kb.router.load_state_dict(router_sd, strict=True)
        agg_sd = payload.get("slot_aggregator_state_dict") or payload.get("slot_aggregator")
        if agg_sd is not None:
            kb.slot_aggregator.load_state_dict(agg_sd, strict=True)

        if schema == LATTICE_SCHEMA_MIXED:
            sh = payload["shallow_bf16"]
            kb.storage.shallow_M.copy_(sh["M"].float())
            kb.storage.shallow_c.copy_(sh["c"].float())
            kb.storage.shallow_s.copy_(F.normalize(sh["s_q8"].float() * sh["s_scale"].float(), dim=-1, eps=1e-6))
            kb.storage.shallow_v.copy_(sh["v"].float())

            mid = payload["deep_mid_int8"]
            if mid["keys"].numel() > 0:
                mid_m = mid["M_q8"].float() * mid["M_scale"].float()
                mid_s = F.normalize(mid["s_q8"].float() * mid["s_scale"].float(), dim=-1, eps=1e-6)
                kb.storage.insert_deep_nodes(mid["keys"], mid_m, mid["c"].float(), mid_s, mid["v"].float())

            fine = payload["deep_fine_int4"]
            if fine["keys"].numel() > 0:
                packed = fine["M_q4_packed"]
                orig_d = int(fine["value_dim"])
                lo = (packed & 0x0F).to(torch.int16) - 8
                hi = ((packed >> 4) & 0x0F).to(torch.int16) - 8
                unpacked = torch.stack((lo, hi), dim=-1).reshape(packed.shape[0], -1)[:, :orig_d].float()
                fine_m = unpacked * fine["M_scale"].float()
                fine_s = F.normalize(fine["s_q8"].float() * fine["s_scale"].float(), dim=-1, eps=1e-6)
                kb.storage.insert_deep_nodes(fine["keys"], fine_m, fine["c"].float(), fine_s, fine["v"].float())
        else:
            sh = payload.get("shallow_dense") or payload.get("dense_shallow")
            if sh is not None:
                kb.storage.shallow_M.copy_(sh["M"].float())
                kb.storage.shallow_c.copy_(sh["c"].float())
                kb.storage.shallow_s.copy_(sh["s"].float())
                kb.storage.shallow_v.copy_(sh["v"].float())

            dt = payload.get("deep_table") or payload.get("sparse_deep")
            if dt is not None and dt["keys"].numel() > 0:
                cap = int(dt.get("capacity", dt["keys"].shape[0]))
                if cap != kb.storage.deep_capacity:
                    kb.storage._resize_deep_table(cap)
                if dt["keys"].shape[0] == kb.storage.deep_capacity:
                    kb.storage.deep_keys.copy_(dt["keys"].to(torch.int64))
                    kb.storage.deep_M.copy_(dt["M"].float())
                    kb.storage.deep_c.copy_(dt["c"].float())
                    kb.storage.deep_s.copy_(dt["s"].float())
                    kb.storage.deep_v.copy_(dt["v"].float())
                else:
                    occ = dt["keys"] != 0
                    kb.storage.insert_deep_nodes(
                        dt["keys"][occ],
                        dt["M"][occ].float(),
                        dt["c"][occ].float(),
                        dt["s"][occ].float(),
                        dt["v"][occ].float(),
                    )

        ov = payload.get("overflow_cache")
        if ov is not None and ov["keys"].numel() > 0:
            kb.storage.append_overflow(
                ov["keys"].float(),
                ov["values"].float(),
                ov["signatures"].float(),
                mass=ov["mass"].float(),
                scope_ids=ov["scope_ids"].to(torch.int32),
            )

        if device is not None:
            kb = kb.to(torch.device(device))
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
            for cand in (*LATTICE_KB_FILENAMES, "checkpoint.pt"):
                f = p / cand
                if f.is_file():
                    p = f
                    break
            else:
                raise FileNotFoundError(f"No lattice checkpoint found inside directory {p}")
        saved = torch.load(p, map_location="cpu", weights_only=True)
        return cls.from_payload(saved, device=device)


# ---------------------------------------------------------------------------
# 9. Layered Composition, Opaque Mass-Weighted Merging, Sparse Deltas & Unlearning
# ---------------------------------------------------------------------------


def extract_sparse_delta(
    updated_kb: LatticePositionKB,
    base_kb: LatticePositionKB,
    *,
    atol: float = 1e-7,
    metadata: Mapping[str, Any] | None = None,
) -> SparseLatticeDelta:
    """Extract a compact ``SparseLatticeDelta`` capturing exact changes ``updated_kb - base_kb``."""
    fp_base = base_kb.router.fingerprint()
    fp_upd = updated_kb.router.fingerprint()
    if fp_base != fp_upd:
        raise ValueError("Cannot extract sparse delta across lattices with different router weights/config")

    dev = base_kb.storage.shallow_M.device
    s_base = base_kb.storage
    s_upd = updated_kb.storage

    flat_bm = s_base.shallow_M.reshape(-1, base_kb.config.value_dim)
    flat_um = s_upd.shallow_M.to(dev).reshape(-1, base_kb.config.value_dim)
    flat_bc = s_base.shallow_c.reshape(-1)
    flat_uc = s_upd.shallow_c.to(dev).reshape(-1)
    flat_bs = s_base.shallow_s.reshape(-1, base_kb.config.signature_dim)
    flat_us = s_upd.shallow_s.to(dev).reshape(-1, base_kb.config.signature_dim)
    flat_bv = s_base.shallow_v.reshape(-1)
    flat_uv = s_upd.shallow_v.to(dev).reshape(-1)

    dm = flat_um - flat_bm
    dc = flat_uc - flat_bc
    dsw = flat_us * flat_uc.unsqueeze(-1) - flat_bs * flat_bc.unsqueeze(-1)
    dvm2 = flat_uv * flat_uc - flat_bv * flat_bc

    touched = (
        (dm.abs().amax(dim=-1) > atol)
        | (dc.abs() > atol)
        | (dsw.abs().amax(dim=-1) > atol)
        | (dvm2.abs() > atol)
    )
    sh_idx = torch.nonzero(touched, as_tuple=False).squeeze(-1)

    b_occ = s_base.deep_keys != 0
    u_occ = s_upd.deep_keys != 0
    all_keys = torch.cat((s_base.deep_keys[b_occ], s_upd.deep_keys[u_occ].to(dev)), dim=0)
    if all_keys.numel() > 0:
        uniq_keys = torch.unique(all_keys)
        bf, bslots = s_base.lookup_deep_keys(uniq_keys)
        uf, uslots = s_upd.lookup_deep_keys(uniq_keys.to(s_upd.deep_keys.device))
        uf = uf.to(dev)
        uslots = uslots.to(s_upd.deep_keys.device)

        z_m = torch.zeros((uniq_keys.numel(), base_kb.config.value_dim), dtype=torch.float32, device=dev)
        z_c = torch.zeros((uniq_keys.numel(),), dtype=torch.float32, device=dev)
        z_s = torch.zeros((uniq_keys.numel(), base_kb.config.signature_dim), dtype=torch.float32, device=dev)

        bm = torch.where(bf.unsqueeze(-1), s_base.deep_M[bslots], z_m)
        bc = torch.where(bf, s_base.deep_c[bslots], z_c)
        bs = torch.where(bf.unsqueeze(-1), s_base.deep_s[bslots], z_s)
        bv = torch.where(bf, s_base.deep_v[bslots], z_c)

        um = torch.where(uf.unsqueeze(-1), s_upd.deep_M[uslots].to(dev), z_m)
        uc = torch.where(uf, s_upd.deep_c[uslots].to(dev), z_c)
        us = torch.where(uf.unsqueeze(-1), s_upd.deep_s[uslots].to(dev), z_s)
        uv = torch.where(uf, s_upd.deep_v[uslots].to(dev), z_c)

        ddm = um - bm
        ddc = uc - bc
        ddsw = us * uc.unsqueeze(-1) - bs * bc.unsqueeze(-1)
        ddvm2 = uv * uc - bv * bc
        d_touched = (
            (ddm.abs().amax(dim=-1) > atol)
            | (ddc.abs() > atol)
            | (ddsw.abs().amax(dim=-1) > atol)
            | (ddvm2.abs() > atol)
        )
        dk_out = uniq_keys[d_touched]
        ddm_out = ddm[d_touched]
        ddc_out = ddc[d_touched]
        ddsw_out = ddsw[d_touched]
        ddvm2_out = ddvm2[d_touched]
    else:
        dk_out = torch.zeros((0,), dtype=torch.int64, device=dev)
        ddm_out = torch.zeros((0, base_kb.config.value_dim), dtype=torch.float32, device=dev)
        ddc_out = torch.zeros((0,), dtype=torch.float32, device=dev)
        ddsw_out = torch.zeros((0, base_kb.config.signature_dim), dtype=torch.float32, device=dev)
        ddvm2_out = torch.zeros((0,), dtype=torch.float32, device=dev)

    base_ov_n = s_base.overflow_count
    upd_ov_n = s_upd.overflow_count
    if upd_ov_n > base_ov_n:
        ov_k = s_upd.overflow_keys[base_ov_n:].to(dev).clone()
        ov_v = s_upd.overflow_values[base_ov_n:].to(dev).clone()
        ov_m = s_upd.overflow_mass[base_ov_n:].to(dev).clone()
        ov_s = s_upd.overflow_signatures[base_ov_n:].to(dev).clone()
        ov_sc = s_upd.overflow_scope_ids[base_ov_n:].to(dev).clone()
    else:
        ov_k = torch.zeros((0, base_kb.config.key_dim), dtype=torch.float32, device=dev)
        ov_v = torch.zeros((0, base_kb.config.value_dim), dtype=torch.float32, device=dev)
        ov_m = torch.zeros((0,), dtype=torch.float32, device=dev)
        ov_s = torch.zeros((0, base_kb.config.signature_dim), dtype=torch.float32, device=dev)
        ov_sc = torch.zeros((0,), dtype=torch.int32, device=dev)

    return SparseLatticeDelta(
        config=base_kb.config,
        router_fingerprint=fp_base,
        shallow_indices=sh_idx,
        shallow_delta_M=dm[sh_idx],
        shallow_delta_c=dc[sh_idx],
        shallow_delta_s_weighted=dsw[sh_idx],
        shallow_delta_v_m2=dvm2[sh_idx],
        deep_keys=dk_out,
        deep_delta_M=ddm_out,
        deep_delta_c=ddc_out,
        deep_delta_s_weighted=ddsw_out,
        deep_delta_v_m2=ddvm2_out,
        added_overflow_keys=ov_k,
        added_overflow_values=ov_v,
        added_overflow_mass=ov_m,
        added_overflow_signatures=ov_s,
        added_overflow_scope_ids=ov_sc,
        metadata=dict(metadata or {}),
    )


def _apply_signed_sparse_delta(
    kb: LatticePositionKB,
    delta: SparseLatticeDelta,
    *,
    sign: float,
    inplace: bool = False,
) -> LatticePositionKB:
    if kb.router.fingerprint() != delta.router_fingerprint:
        raise ValueError("SparseLatticeDelta router_fingerprint does not match target LatticePositionKB")

    if inplace:
        out = kb
    else:
        dev = kb.storage.shallow_M.device
        out = LatticePositionKB(kb.config, scopes=kb.scopes, metadata=dict(kb.metadata)).to(dev)
        out.num_records = kb.num_records
        out.router.load_state_dict(kb.router.state_dict(), strict=True)
        out.slot_aggregator.load_state_dict(kb.slot_aggregator.state_dict(), strict=True)
        out.storage = kb.storage.clone_storage()

    dev = out.storage.shallow_M.device
    d = delta.to(dev)
    sgn = float(sign)

    if d.shallow_indices.numel() > 0:
        idx = d.shallow_indices
        flat_m = out.storage.shallow_M.reshape(-1, out.config.value_dim)
        flat_c = out.storage.shallow_c.reshape(-1)
        flat_s = out.storage.shallow_s.reshape(-1, out.config.signature_dim)
        flat_v = out.storage.shallow_v.reshape(-1)

        old_c = flat_c[idx]
        old_sw = flat_s[idx] * old_c.unsqueeze(-1)
        old_vm2 = flat_v[idx] * old_c

        new_c = (old_c + sgn * d.shallow_delta_c).clamp_min(0.0)
        alive = new_c > 1e-9
        new_m = torch.where(alive.unsqueeze(-1), flat_m[idx] + sgn * d.shallow_delta_M, torch.zeros_like(flat_m[idx]))
        new_sw = old_sw + sgn * d.shallow_delta_s_weighted
        new_s = torch.where(alive.unsqueeze(-1), F.normalize(new_sw, dim=-1, eps=1e-6), torch.zeros_like(flat_s[idx]))
        new_v = torch.where(
            alive, ((old_vm2 + sgn * d.shallow_delta_v_m2) / new_c.clamp_min(1e-9)).clamp_min(0.0), torch.zeros_like(new_c)
        )

        flat_m[idx] = new_m
        flat_c[idx] = torch.where(alive, new_c, torch.zeros_like(new_c))
        flat_s[idx] = new_s
        flat_v[idx] = new_v

    if d.deep_keys.numel() > 0:
        found, slots = out.storage.lookup_deep_keys(d.deep_keys)
        z_m = torch.zeros_like(d.deep_delta_M)
        z_c = torch.zeros_like(d.deep_delta_c)
        z_s = torch.zeros_like(d.deep_delta_s_weighted)

        old_m = torch.where(found.unsqueeze(-1), out.storage.deep_M[slots], z_m)
        old_c = torch.where(found, out.storage.deep_c[slots], z_c)
        old_s = torch.where(found.unsqueeze(-1), out.storage.deep_s[slots], z_s)
        old_v = torch.where(found, out.storage.deep_v[slots], z_c)

        new_c = (old_c + sgn * d.deep_delta_c).clamp_min(0.0)
        alive = new_c > 1e-9
        new_m = torch.where(alive.unsqueeze(-1), old_m + sgn * d.deep_delta_M, z_m)
        new_sw = old_s * old_c.unsqueeze(-1) + sgn * d.deep_delta_s_weighted
        new_s = torch.where(alive.unsqueeze(-1), F.normalize(new_sw, dim=-1, eps=1e-6), z_s)
        new_v = torch.where(
            alive,
            ((old_v * old_c + sgn * d.deep_delta_v_m2) / new_c.clamp_min(1e-9)).clamp_min(0.0),
            z_c,
        )

        if bool(alive.any().item()):
            out.storage.insert_deep_nodes(
                d.deep_keys[alive], new_m[alive], new_c[alive], new_s[alive], new_v[alive]
            )
        dead_existing = found & (~alive)
        if bool(dead_existing.any().item()):
            dead_slots = slots[dead_existing]
            out.storage.deep_keys[dead_slots] = 0
            out.storage.deep_M[dead_slots] = 0.0
            out.storage.deep_c[dead_slots] = 0.0
            out.storage.deep_s[dead_slots] = 0.0
            out.storage.deep_v[dead_slots] = 0.0
            out.storage._resize_deep_table(out.storage.deep_capacity)

    n_ov_add = int(d.added_overflow_keys.shape[0])
    if n_ov_add > 0:
        if sgn > 0:
            out.storage.append_overflow(
                d.added_overflow_keys,
                d.added_overflow_values,
                d.added_overflow_signatures,
                mass=d.added_overflow_mass,
                scope_ids=d.added_overflow_scope_ids,
            )
        elif out.storage.overflow_count >= n_ov_add:
            keep = out.storage.overflow_count - n_ov_add
            out.storage.overflow_keys = out.storage.overflow_keys[:keep]
            out.storage.overflow_values = out.storage.overflow_values[:keep]
            out.storage.overflow_mass = out.storage.overflow_mass[:keep]
            out.storage.overflow_signatures = out.storage.overflow_signatures[:keep]
            out.storage.overflow_scope_ids = out.storage.overflow_scope_ids[:keep]

    return out


def apply_sparse_delta(
    base_kb: LatticePositionKB,
    delta: SparseLatticeDelta,
    *,
    inplace: bool = False,
) -> LatticePositionKB:
    """Apply a ``SparseLatticeDelta`` onto ``base_kb`` (non-mutating by default)."""
    return _apply_signed_sparse_delta(base_kb, delta, sign=1.0, inplace=inplace)


def subtract_sparse_delta(
    kb: LatticePositionKB,
    delta: SparseLatticeDelta,
    *,
    inplace: bool = False,
) -> LatticePositionKB:
    """Exact unlearning: subtract a ``SparseLatticeDelta`` from ``kb`` with zero residual trace."""
    return _apply_signed_sparse_delta(kb, delta, sign=-1.0, inplace=inplace)


def merge_mass_weighted(
    kb_a: LatticePositionKB,
    kb_b: LatticePositionKB,
    *,
    weight_a: float = 1.0,
    weight_b: float = 1.0,
) -> LatticePositionKB:
    """Opaque mass-weighted merge of two compatible ``LatticePositionKB`` instances."""
    if kb_a.router.fingerprint() != kb_b.router.fingerprint():
        raise ValueError("Cannot mass-weight merge lattices with different router weights/config")
    wa = float(weight_a)
    wb = float(weight_b)
    if wa < 0.0 or wb < 0.0 or (wa + wb) <= 0.0:
        raise ValueError("weight_a and weight_b must be non-negative with positive sum")

    dev = kb_a.storage.shallow_M.device
    merged_scopes = tuple(dict.fromkeys((*kb_a.scopes, *kb_b.scopes)))
    out = LatticePositionKB(
        kb_a.config,
        scopes=merged_scopes,
        metadata={**kb_a.metadata, **kb_b.metadata, "merged_mass_weighted": True},
    ).to(dev)
    out.num_records = int(kb_a.num_records) + int(kb_b.num_records)
    out.router.load_state_dict(kb_a.router.state_dict(), strict=True)
    out.slot_aggregator.load_state_dict(kb_a.slot_aggregator.state_dict(), strict=True)

    def _combine_node_stats(
        m1: torch.Tensor,
        c1: torch.Tensor,
        s1: torch.Tensor,
        v1: torch.Tensor,
        m2: torch.Tensor,
        c2: torch.Tensor,
        s2: torch.Tensor,
        v2: torch.Tensor,
    ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor]:
        wc1 = wa * c1
        wc2 = wb * c2
        c_tot = wc1 + wc2
        alive = c_tot > 1e-12
        denom = c_tot.clamp_min(1e-12)
        m_new = torch.where(
            alive.unsqueeze(-1),
            (wc1.unsqueeze(-1) * m1 + wc2.unsqueeze(-1) * m2) / denom.unsqueeze(-1),
            torch.zeros_like(m1),
        )
        s_sum = wc1.unsqueeze(-1) * s1 + wc2.unsqueeze(-1) * s2
        s_new = torch.where(alive.unsqueeze(-1), F.normalize(s_sum, dim=-1, eps=1e-6), torch.zeros_like(s1))
        d1 = (m1 - m_new).pow(2).mean(dim=-1)
        d2 = (m2 - m_new).pow(2).mean(dim=-1)
        v_new = torch.where(alive, (wc1 * (v1 + d1) + wc2 * (v2 + d2)) / denom, torch.zeros_like(v1))
        return m_new, c_tot, s_new, v_new

    sa = kb_a.storage
    sb = kb_b.storage
    sm, sc, ss, sv = _combine_node_stats(
        sa.shallow_M,
        sa.shallow_c,
        sa.shallow_s,
        sa.shallow_v,
        sb.shallow_M.to(dev),
        sb.shallow_c.to(dev),
        sb.shallow_s.to(dev),
        sb.shallow_v.to(dev),
    )
    out.storage.shallow_M.copy_(sm)
    out.storage.shallow_c.copy_(sc)
    out.storage.shallow_s.copy_(ss)
    out.storage.shallow_v.copy_(sv)

    ka = sa.deep_keys[sa.deep_keys != 0]
    kb_keys = sb.deep_keys[sb.deep_keys != 0].to(dev)
    all_k = torch.cat((ka, kb_keys), dim=0)
    if all_k.numel() > 0:
        uniq = torch.unique(all_k)
        fa, sl_a = sa.lookup_deep_keys(uniq)
        fb, sl_b = sb.lookup_deep_keys(uniq.to(sb.deep_keys.device))
        fb = fb.to(dev)
        z_m = torch.zeros((uniq.numel(), out.config.value_dim), dtype=torch.float32, device=dev)
        z_c = torch.zeros((uniq.numel(),), dtype=torch.float32, device=dev)
        z_s = torch.zeros((uniq.numel(), out.config.signature_dim), dtype=torch.float32, device=dev)

        dm, dc, ds, dv_t = _combine_node_stats(
            torch.where(fa.unsqueeze(-1), sa.deep_M[sl_a], z_m),
            torch.where(fa, sa.deep_c[sl_a], z_c),
            torch.where(fa.unsqueeze(-1), sa.deep_s[sl_a], z_s),
            torch.where(fa, sa.deep_v[sl_a], z_c),
            torch.where(fb.unsqueeze(-1), sb.deep_M[sl_b].to(dev), z_m),
            torch.where(fb, sb.deep_c[sl_b].to(dev), z_c),
            torch.where(fb.unsqueeze(-1), sb.deep_s[sl_b].to(dev), z_s),
            torch.where(fb, sb.deep_v[sl_b].to(dev), z_c),
        )
        out.storage.insert_deep_nodes(uniq, dm, dc, ds, dv_t)

    if sa.overflow_count > 0:
        out.storage.append_overflow(
            sa.overflow_keys,
            sa.overflow_values,
            sa.overflow_signatures,
            mass=sa.overflow_mass * wa,
            scope_ids=sa.overflow_scope_ids,
        )
    if sb.overflow_count > 0:
        out.storage.append_overflow(
            sb.overflow_keys.to(dev),
            sb.overflow_values.to(dev),
            sb.overflow_signatures.to(dev),
            mass=sb.overflow_mass.to(dev) * wb,
            scope_ids=sb.overflow_scope_ids.to(dev),
        )
    return out


class LayeredLatticePositionKB(nn.Module):
    """Non-mutating layered composition ``[base_kb, domain_kb, package_delta_kb, session_delta_kb]``.

    Evaluates the memory-independent 3-stage router lazily and computes exact linear readout
    addition ``w(h)^T sum_i M_i = sum_i w(h)^T M_i`` across all attached lattices & sparse deltas.
    """

    def __init__(
        self,
        layers: Sequence[LatticePositionKB | SparseLatticeDelta],
        *,
        layer_names: Sequence[str] | None = None,
    ) -> None:
        super().__init__()
        if not layers:
            raise ValueError("LayeredLatticePositionKB requires at least one base LatticePositionKB")
        if not isinstance(layers[0], LatticePositionKB):
            raise TypeError("First layer of LayeredLatticePositionKB must be a LatticePositionKB")
        self.base_kb: LatticePositionKB = layers[0]
        self.config: LatticeConfig = self.base_kb.config
        self._base_fp: str = self.base_kb.router.fingerprint()
        self.layers: list[LatticePositionKB | SparseLatticeDelta] = []
        self.layer_names: list[str] = []
        self._delta_lookup_caches: list[dict[str, Any] | None] = []
        self._lock = threading.Lock()
        self._tel_queries = 0
        self._tel_tokens = 0
        self._tel_tier0_only = 0
        self._tel_tier1 = 0
        self._tel_tier2 = 0
        self._tel_hits = 0
        self._tel_misses = 0
        self._tel_overflow_hits = 0
        self._tel_collision_rejects = 0

        for idx, layer in enumerate(layers):
            name = layer_names[idx] if (layer_names is not None and idx < len(layer_names)) else f"layer_{idx}"
            self.add_layer(layer, name=name)

    def _build_delta_cache(self, delta: SparseLatticeDelta) -> dict[str, Any]:
        dev = self.base_kb.storage.shallow_M.device
        d = delta.to(dev)
        if d.deep_keys.numel() > 0:
            cap = 64
            while cap < int(d.deep_keys.numel() * 2.2) + 16:
                cap <<= 1
            mask = cap - 1
            t_keys = torch.zeros((cap,), dtype=torch.int64, device=dev)
            t_idx = torch.full((cap,), -1, dtype=torch.long, device=dev)
            base = _hash_packed_keys(d.deep_keys, mask)
            pending = torch.arange(d.deep_keys.numel(), device=dev, dtype=torch.long)
            for probe in range(max(32, self.config.deep_max_probe)):
                if pending.numel() == 0:
                    break
                slots = (base[pending] + probe) & mask
                empty = t_keys[slots] == 0
                if not bool(empty.any().item()):
                    continue
                ep = pending[empty]
                es = slots[empty]
                ss, order = torch.sort(es, stable=True)
                first = torch.ones_like(ss, dtype=torch.bool)
                if ss.numel() > 1:
                    first[1:] = ss[1:] != ss[:-1]
                win_p = ep[order[first]]
                win_s = ss[first]
                t_keys[win_s] = d.deep_keys[win_p]
                t_idx[win_s] = win_p
                placed = torch.zeros((d.deep_keys.numel(),), dtype=torch.bool, device=dev)
                placed[win_p] = True
                pending = pending[~placed[pending]]
        else:
            t_keys = torch.zeros((0,), dtype=torch.int64, device=dev)
            t_idx = torch.zeros((0,), dtype=torch.long, device=dev)

        if d.shallow_indices.numel() > 0:
            sh_sorted, sh_order = torch.sort(d.shallow_indices)
        else:
            sh_sorted = torch.zeros((0,), dtype=torch.long, device=dev)
            sh_order = torch.zeros((0,), dtype=torch.long, device=dev)

        return {
            "delta": d,
            "sh_sorted": sh_sorted,
            "sh_order": sh_order,
            "deep_t_keys": t_keys,
            "deep_t_idx": t_idx,
        }

    def add_layer(self, layer: LatticePositionKB | SparseLatticeDelta, *, name: str | None = None) -> str:
        if isinstance(layer, LatticePositionKB):
            if layer.router.fingerprint() != self._base_fp:
                raise ValueError("LayeredLatticePositionKB requires all layers to share the same router geometry")
            cache = None
        elif isinstance(layer, SparseLatticeDelta):
            if layer.router_fingerprint != self._base_fp:
                raise ValueError("SparseLatticeDelta router_fingerprint does not match base LatticePositionKB")
            cache = self._build_delta_cache(layer)
        else:
            raise TypeError(f"Unsupported layer type: {type(layer).__name__}")
        lname = name or f"layer_{len(self.layers)}"
        self.layers.append(layer)
        self.layer_names.append(lname)
        self._delta_lookup_caches.append(cache)
        return lname

    def with_extra_layers(
        self,
        extra_layers: Sequence[LatticePositionKB | SparseLatticeDelta],
        *,
        extra_names: Sequence[str] | None = None,
    ) -> "LayeredLatticePositionKB":
        all_layers = [*self.layers, *extra_layers]
        all_names = [
            *self.layer_names,
            *(
                list(extra_names)
                if extra_names is not None
                else [f"overlay_{i}" for i in range(len(extra_layers))]
            ),
        ]
        return LayeredLatticePositionKB(all_layers, layer_names=all_names)

    def _query_delta_shallow(
        self,
        cache: dict[str, Any],
        flat_indices: torch.Tensor,
    ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor]:
        d: SparseLatticeDelta = cache["delta"]
        sh_sorted: torch.Tensor = cache["sh_sorted"]
        sh_order: torch.Tensor = cache["sh_order"]
        shape = flat_indices.shape
        dv = int(self.config.value_dim)
        ds = int(self.config.signature_dim)
        dev = flat_indices.device
        if sh_sorted.numel() == 0:
            return (
                torch.zeros((*shape, dv), dtype=torch.float32, device=dev),
                torch.zeros(shape, dtype=torch.float32, device=dev),
                torch.zeros((*shape, ds), dtype=torch.float32, device=dev),
                torch.zeros(shape, dtype=torch.float32, device=dev),
            )
        flat_q = flat_indices.reshape(-1)
        pos = torch.searchsorted(sh_sorted, flat_q)
        in_bounds = pos < sh_sorted.numel()
        safe_pos = pos.clamp(max=sh_sorted.numel() - 1)
        hit = in_bounds & (sh_sorted[safe_pos] == flat_q)
        orig_idx = sh_order[safe_pos]
        dm = torch.where(hit.unsqueeze(-1), d.shallow_delta_M[orig_idx], torch.zeros((flat_q.numel(), dv), device=dev))
        dc = torch.where(hit, d.shallow_delta_c[orig_idx], torch.zeros((flat_q.numel(),), device=dev))
        dsw = torch.where(
            hit.unsqueeze(-1), d.shallow_delta_s_weighted[orig_idx], torch.zeros((flat_q.numel(), ds), device=dev)
        )
        dvm2 = torch.where(hit, d.shallow_delta_v_m2[orig_idx], torch.zeros((flat_q.numel(),), device=dev))
        return dm.reshape(*shape, dv), dc.reshape(shape), dsw.reshape(*shape, ds), dvm2.reshape(shape)

    def _query_delta_deep(
        self,
        cache: dict[str, Any],
        pkeys: torch.Tensor,
    ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor]:
        d: SparseLatticeDelta = cache["delta"]
        t_keys: torch.Tensor = cache["deep_t_keys"]
        t_idx: torch.Tensor = cache["deep_t_idx"]
        shape = pkeys.shape
        dv = int(self.config.value_dim)
        ds = int(self.config.signature_dim)
        dev = pkeys.device
        if t_keys.numel() == 0:
            return (
                torch.zeros((*shape, dv), dtype=torch.float32, device=dev),
                torch.zeros(shape, dtype=torch.float32, device=dev),
                torch.zeros((*shape, ds), dtype=torch.float32, device=dev),
                torch.zeros(shape, dtype=torch.float32, device=dev),
            )
        flat_q = pkeys.reshape(-1)
        n = int(flat_q.numel())
        mask = int(t_keys.shape[0]) - 1
        base = _hash_packed_keys(flat_q, mask)
        found = torch.zeros((n,), dtype=torch.bool, device=dev)
        out_i = torch.zeros((n,), dtype=torch.long, device=dev)
        active = torch.arange(n, device=dev, dtype=torch.long)
        for probe in range(max(32, self.config.deep_max_probe)):
            if active.numel() == 0:
                break
            slots = (base[active] + probe) & mask
            tk = t_keys[slots]
            hit = tk == flat_q[active]
            empty = tk == 0
            if bool(hit.any().item()):
                hp = active[hit]
                out_i[hp] = t_idx[slots[hit]]
                found[hp] = True
            active = active[~(hit | empty)]
        dm = torch.where(found.unsqueeze(-1), d.deep_delta_M[out_i], torch.zeros((n, dv), device=dev))
        dc = torch.where(found, d.deep_delta_c[out_i], torch.zeros((n,), device=dev))
        dsw = torch.where(found.unsqueeze(-1), d.deep_delta_s_weighted[out_i], torch.zeros((n, ds), device=dev))
        dvm2 = torch.where(found, d.deep_delta_v_m2[out_i], torch.zeros((n,), device=dev))
        return dm.reshape(*shape, dv), dc.reshape(shape), dsw.reshape(*shape, ds), dvm2.reshape(shape)

    def _read_depth_layered(
        self,
        p_simplex: torch.Tensor,
        path_weights: torch.Tensor,
        query_sig: torch.Tensor,
        depth: int,
    ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor, int]:
        """Exact linear readout addition ``w(h)^T sum_i M_i`` across all layers at ``depth``."""
        n, s_cnt, h_cnt, k = p_simplex.shape
        dv = int(self.config.value_dim)
        ds = int(self.config.signature_dim)
        dev = p_simplex.device
        st0 = self.base_kb.storage
        depth_idx = st0.depth_to_idx[depth]

        vertices, bary_w = kuhn_barycentric_triangulate(p_simplex, depth)
        v_cnt = int(vertices.shape[-2])
        comb_w = bary_w * path_weights.view(1, s_cnt, 1, 1)
        m_pts = s_cnt * v_cnt
        verts_flat = vertices.permute(0, 2, 1, 3, 4).reshape(n, h_cnt, m_pts, k)
        w_flat = comb_w.permute(0, 2, 1, 3).reshape(n, h_cnt, m_pts)

        m_sum = torch.zeros((n, h_cnt, m_pts, dv), dtype=torch.float32, device=dev)
        c_sum = torch.zeros((n, h_cnt, m_pts), dtype=torch.float32, device=dev)
        sw_sum = torch.zeros((n, h_cnt, m_pts, ds), dtype=torch.float32, device=dev)
        vm2_sum = torch.zeros((n, h_cnt, m_pts), dtype=torch.float32, device=dev)

        is_shallow = depth <= self.config.shallow_max_depth
        if is_shallow:
            lin_idx = shallow_linear_index(verts_flat, depth, st0.shallow_offsets[depth], st0.binom_table)
            h_idx = torch.arange(h_cnt, device=dev, dtype=torch.long).view(1, h_cnt, 1).expand_as(lin_idx)
            flat_sh_idx = h_idx * st0.total_shallow_nodes + lin_idx
            pkeys = None
        else:
            h_grid = torch.arange(h_cnt, device=dev, dtype=torch.int64).view(1, h_cnt, 1).expand(n, h_cnt, m_pts)
            pkeys = pack_coord_u64(h_grid, depth_idx, verts_flat)
            lin_idx = None
            h_idx = None
            flat_sh_idx = None

        for layer, cache in zip(self.layers, self._delta_lookup_caches):
            if isinstance(layer, LatticePositionKB):
                st = layer.storage
                if is_shallow:
                    lm = st.shallow_M.to(dev)[h_idx, lin_idx]
                    lc = st.shallow_c.to(dev)[h_idx, lin_idx]
                    ls = st.shallow_s.to(dev)[h_idx, lin_idx]
                    lv = st.shallow_v.to(dev)[h_idx, lin_idx]
                else:
                    found, slots = st.lookup_deep_keys(pkeys.to(st.deep_keys.device))
                    found = found.to(dev)
                    lm = torch.where(found.unsqueeze(-1), st.deep_M[slots].to(dev), torch.zeros_like(m_sum))
                    lc = torch.where(found, st.deep_c[slots].to(dev), torch.zeros_like(c_sum))
                    ls = torch.where(found.unsqueeze(-1), st.deep_s[slots].to(dev), torch.zeros_like(sw_sum))
                    lv = torch.where(found, st.deep_v[slots].to(dev), torch.zeros_like(vm2_sum))
                m_sum = m_sum + lm
                c_sum = c_sum + lc
                sw_sum = sw_sum + ls * lc.unsqueeze(-1)
                vm2_sum = vm2_sum + lv * lc
            else:
                assert cache is not None
                if is_shallow:
                    dm, dc, dsw, dvm2 = self._query_delta_shallow(cache, flat_sh_idx)
                else:
                    dm, dc, dsw, dvm2 = self._query_delta_deep(cache, pkeys)
                m_sum = m_sum + dm
                c_sum = c_sum + dc
                sw_sum = sw_sum + dsw
                vm2_sum = vm2_sum + dvm2

        c_clamped = c_sum.clamp_min(0.0)
        present = c_clamped > float(self.config.min_mass)
        node_s_norm = F.normalize(sw_sum, dim=-1, eps=1e-6)
        node_v = torch.where(present, (vm2_sum / c_clamped.clamp_min(1e-8)).clamp_min(0.0), torch.zeros_like(c_clamped))

        q_sig_exp = query_sig.view(n, 1, 1, ds)
        vert_sig_cos = (node_s_norm * q_sig_exp).sum(dim=-1).clamp(-1.0, 1.0)
        sig_ok = vert_sig_cos >= float(self.config.min_signature_cosine)
        col_rejects = int((present & (~sig_ok) & (w_flat > 1e-4)).sum().item())

        vert_valid = present & sig_ok
        eff_w = torch.where(vert_valid, w_flat, torch.zeros_like(w_flat))
        w_sum = eff_w.sum(dim=-1)
        head_valid = w_sum > 1e-6
        val = (eff_w.unsqueeze(-1) * m_sum).sum(dim=-2)
        val = torch.where(head_valid.unsqueeze(-1), val, torch.zeros_like(val))

        pres_w = torch.where(present, w_flat, torch.zeros_like(w_flat))
        pres_w_sum = pres_w.sum(dim=-1)
        w_sq_sum = w_flat.pow(2).sum(dim=-1).clamp_min(1e-8)
        mass = (pres_w * c_clamped).sum(dim=-1) / w_sq_sum
        var = torch.where(
            pres_w_sum > 1e-6,
            (pres_w * node_v).sum(dim=-1) / pres_w_sum.clamp_min(1e-6),
            torch.zeros_like(pres_w_sum),
        )
        sig_cos = torch.where(
            head_valid,
            (eff_w * vert_sig_cos).sum(dim=-1) / w_sum.clamp_min(1e-6),
            torch.zeros_like(w_sum),
        )
        return val, mass, sig_cos, var, head_valid, col_rejects

    def _lookup_layered_overflow(
        self,
        flat_q: torch.Tensor,
        query_sig: torch.Tensor,
    ) -> tuple[torch.Tensor, torch.Tensor]:
        n = int(flat_q.shape[0])
        dv = int(self.config.value_dim)
        dev = flat_q.device
        out_v = torch.zeros((n, dv), dtype=torch.float32, device=dev)
        out_hit = torch.zeros((n,), dtype=torch.bool, device=dev)
        qn = F.normalize(flat_q.float(), dim=-1, eps=1e-6)
        qsn = F.normalize(query_sig.float(), dim=-1, eps=1e-6)

        for layer in self.layers:
            if isinstance(layer, LatticePositionKB):
                if layer.storage.overflow_count == 0:
                    continue
                lv, lhit, _ = layer.storage.lookup_overflow(flat_q, query_sig)
                out_v = torch.where(lhit.unsqueeze(-1), lv, out_v)
                out_hit = out_hit | lhit
            elif isinstance(layer, SparseLatticeDelta):
                if layer.added_overflow_keys.shape[0] == 0:
                    continue
                ov_k = layer.added_overflow_keys.to(dev)
                ov_v = layer.added_overflow_values.to(dev)
                ov_s = layer.added_overflow_signatures.to(dev)
                sims = (qn @ ov_k.T).clamp(-1.0, 1.0)
                sig_sims = (qsn @ ov_s.T).clamp(-1.0, 1.0)
                best_sim, best_idx = sims.max(dim=-1)
                best_sig = sig_sims.gather(-1, best_idx.unsqueeze(-1)).squeeze(-1)
                lhit = (best_sim >= float(self.config.overflow_match_threshold)) & (
                    best_sig >= float(self.config.min_signature_cosine)
                )
                out_v = torch.where(lhit.unsqueeze(-1), ov_v[best_idx], out_v)
                out_hit = out_hit | lhit
        return out_v, out_hit

    def read(
        self,
        query: torch.Tensor,
        *,
        uncertainty: torch.Tensor | None = None,
        force_max_tier: int | None = None,
        scope: str | Sequence[str] | None = None,
        record_telemetry: bool = True,
    ) -> LatticeReadout:
        del scope
        orig_prefix = query.shape[:-1]
        dv = int(self.config.value_dim)
        num_l = len(self.config.depths)
        num_g = int(self.config.head_groups)
        dev = self.base_kb.storage.shallow_M.device
        flat_q = query.reshape(-1, int(query.shape[-1])).to(device=dev, dtype=torch.float32)
        n = int(flat_q.shape[0])
        if n == 0:
            return self.base_kb.read(query, uncertainty=uncertainty, force_max_tier=force_max_tier, record_telemetry=False)

        flat_unc = uncertainty.reshape(-1).to(device=dev, dtype=torch.float32) if uncertainty is not None else None
        max_tier = 2 if force_max_tier is None else max(0, min(2, int(force_max_tier)))
        p_coarse, path_w, _, query_sig, logits1 = self.base_kb.router.sample_stage1(flat_q, stochastic=False)

        slots = torch.zeros((n, num_l, num_g, dv), dtype=torch.float32, device=dev)
        slot_valid = torch.zeros((n, num_l, num_g), dtype=torch.bool, device=dev)
        slot_mass = torch.zeros((n, num_l, num_g), dtype=torch.float32, device=dev)
        slot_sig_cos = torch.zeros((n, num_l, num_g), dtype=torch.float32, device=dev)
        slot_conflict = torch.zeros((n, num_l, num_g), dtype=torch.float32, device=dev)
        tier_used = torch.zeros((n,), dtype=torch.int64, device=dev)
        overflow_hit_mask = torch.zeros((n,), dtype=torch.bool, device=dev)
        total_col_rejects = 0
        total_deep_probes = 0
        stage2_tokens = 0
        stage3_tokens = 0

        shallow_depths = self.config.shallow_depths
        finest_shallow_idx = self.base_kb.storage.depth_to_idx[shallow_depths[-1]] if shallow_depths else -1
        for d in shallow_depths:
            l_idx = self.base_kb.storage.depth_to_idx[d]
            val_h, mass_h, sig_h, var_h, valid_h, col_r = self._read_depth_layered(p_coarse, path_w, query_sig, d)
            total_col_rejects += col_r
            gv, gm, gs, gvar, gval = self.base_kb._group_heads(val_h, mass_h, sig_h, var_h, valid_h)
            slots[:, l_idx] = gv
            slot_mass[:, l_idx] = gm
            slot_sig_cos[:, l_idx] = gs
            slot_conflict[:, l_idx] = gvar
            slot_valid[:, l_idx] = gval

        if finest_shallow_idx >= 0:
            t0_local_mass = slot_mass[:, finest_shallow_idx].max(dim=-1).values
            t0_groups_active = (slot_mass[:, finest_shallow_idx] > float(self.config.min_mass)).sum(dim=-1)
            t0_local_conflict = slot_conflict[:, finest_shallow_idx].median(dim=-1).values
            t0_local_sig = slot_sig_cos[:, finest_shallow_idx].max(dim=-1).values
            t0_local_valid = slot_valid[:, finest_shallow_idx].any(dim=-1)
        else:
            t0_local_mass = torch.ones((n,), dtype=torch.float32, device=dev)
            t0_groups_active = torch.full((n,), num_g, dtype=torch.long, device=dev)
            t0_local_conflict = torch.full((n,), float(self.config.conflict_threshold) + 1.0, device=dev)
            t0_local_sig = torch.zeros((n,), dtype=torch.float32, device=dev)
            t0_local_valid = torch.zeros((n,), dtype=torch.bool, device=dev)

        has_local_density = t0_local_mass > float(self.config.min_mass)
        high_conflict_t0 = t0_local_conflict > float(self.config.conflict_threshold)
        high_unc_t0 = (
            (flat_unc > float(self.config.uncertainty_threshold))
            if flat_unc is not None
            else torch.zeros((n,), dtype=torch.bool, device=dev)
        )
        verified_escalate = t0_local_valid & (
            high_conflict_t0 | high_unc_t0 | (t0_local_sig < float(self.config.high_confidence_signature))
        )

        tier1_depths = self.config.tier1_depths
        need_t1 = (
            has_local_density & verified_escalate
            if (max_tier >= 1 and len(tier1_depths) > 0)
            else torch.zeros((n,), dtype=torch.bool, device=dev)
        )
        p_mid_sub = None
        logits2_sub = None
        if bool(need_t1.any().item()):
            idx_t1 = torch.nonzero(need_t1, as_tuple=False).squeeze(-1)
            tier_used[idx_t1] = 1
            stage2_tokens = int(idx_t1.numel())
            p_mid_sub, _, logits2_sub = self.base_kb.router.sample_stage2(
                flat_q[idx_t1], p_coarse[idx_t1], logits1[idx_t1], stochastic=False
            )
            for d in tier1_depths:
                l_idx = self.base_kb.storage.depth_to_idx[d]
                val_h, mass_h, sig_h, var_h, valid_h, col_r = self._read_depth_layered(
                    p_mid_sub, path_w, query_sig[idx_t1], d
                )
                total_col_rejects += col_r
                total_deep_probes += stage2_tokens * self.config.num_heads * int(p_coarse.shape[1]) * self.config.coord_dim
                gv, gm, gs, gvar, gval = self.base_kb._group_heads(val_h, mass_h, sig_h, var_h, valid_h)
                slots[idx_t1, l_idx] = gv
                slot_mass[idx_t1, l_idx] = gm
                slot_sig_cos[idx_t1, l_idx] = gs
                slot_conflict[idx_t1, l_idx] = gvar
                slot_valid[idx_t1, l_idx] = gval

            t1_indices = [self.base_kb.storage.depth_to_idx[d] for d in tier1_depths]
            t1_mass = slot_mass[idx_t1][:, t1_indices].max(dim=-1).values.max(dim=-1).values
            t1_conflict = slot_conflict[idx_t1][:, t1_indices].max(dim=-1).values.max(dim=-1).values
            t1_sig = slot_sig_cos[idx_t1][:, t1_indices].max(dim=-1).values.max(dim=-1).values
            t1_valid = slot_valid[idx_t1][:, t1_indices].any(dim=-1).any(dim=-1)
            high_unc_t1 = (
                (flat_unc[idx_t1] > float(self.config.high_uncertainty_threshold))
                if flat_unc is not None
                else torch.zeros((idx_t1.numel(),), dtype=torch.bool, device=dev)
            )
            t1_needs_t2 = (
                (t1_mass > float(self.config.min_mass)) | (t0_local_conflict[idx_t1] > float(self.config.conflict_threshold))
            ) & (
                (t1_conflict > float(self.config.conflict_threshold))
                | high_unc_t1
                | (~t1_valid)
                | (t1_sig < float(self.config.high_confidence_signature))
            )
        else:
            idx_t1 = torch.zeros((0,), dtype=torch.long, device=dev)
            t1_needs_t2 = torch.zeros((0,), dtype=torch.bool, device=dev)

        tier2_depths = self.config.tier2_depths
        ov_vals = torch.zeros((n, dv), dtype=torch.float32, device=dev)
        has_any_ov = any(
            (l.storage.overflow_count > 0 if isinstance(l, LatticePositionKB) else l.added_overflow_keys.shape[0] > 0)
            for l in self.layers
        )
        if max_tier >= 2 and (len(tier2_depths) > 0 or has_any_ov):
            if len(tier1_depths) == 0:
                idx_t2 = torch.nonzero(
                    has_local_density & verified_escalate, as_tuple=False
                ).squeeze(-1)
                if idx_t2.numel() > 0:
                    p_mid_for_t2, _, l2_for_t2 = self.base_kb.router.sample_stage2(
                        flat_q[idx_t2], p_coarse[idx_t2], logits1[idx_t2], stochastic=False
                    )
                else:
                    p_mid_for_t2, l2_for_t2 = None, None
            else:
                idx_t2 = idx_t1[t1_needs_t2]
                if idx_t2.numel() > 0 and p_mid_sub is not None and logits2_sub is not None:
                    p_mid_for_t2 = p_mid_sub[t1_needs_t2]
                    l2_for_t2 = logits2_sub[t1_needs_t2]
                else:
                    p_mid_for_t2, l2_for_t2 = None, None
            if idx_t2.numel() > 0:
                tier_used[idx_t2] = 2
                stage3_tokens = int(idx_t2.numel())
                assert p_mid_for_t2 is not None and l2_for_t2 is not None
                p_deep_sub, _, _ = self.base_kb.router.sample_stage3(
                    flat_q[idx_t2], p_coarse[idx_t2], p_mid_for_t2, l2_for_t2, stochastic=False
                )
                for d in tier2_depths:
                    l_idx = self.base_kb.storage.depth_to_idx[d]
                    val_h, mass_h, sig_h, var_h, valid_h, col_r = self._read_depth_layered(
                        p_deep_sub, path_w, query_sig[idx_t2], d
                    )
                    total_col_rejects += col_r
                    total_deep_probes += stage3_tokens * self.config.num_heads * int(p_coarse.shape[1]) * self.config.coord_dim
                    gv, gm, gs, gvar, gval = self.base_kb._group_heads(val_h, mass_h, sig_h, var_h, valid_h)
                    slots[idx_t2, l_idx] = gv
                    slot_mass[idx_t2, l_idx] = gm
                    slot_sig_cos[idx_t2, l_idx] = gs
                    slot_conflict[idx_t2, l_idx] = gvar
                    slot_valid[idx_t2, l_idx] = gval
                if has_any_ov:
                    ov_v_sub, ov_hit_sub = self._lookup_layered_overflow(flat_q[idx_t2], query_sig[idx_t2])
                    ov_vals[idx_t2] = ov_v_sub
                    overflow_hit_mask[idx_t2] = ov_hit_sub

        if finest_shallow_idx >= 0 and num_l > 1:
            local_verified = slot_valid[:, finest_shallow_idx:].any(dim=-1).any(dim=-1) | overflow_hit_mask
            for d in shallow_depths[:-1]:
                l_idx = self.base_kb.storage.depth_to_idx[d]
                homogeneous = slot_conflict[:, l_idx] <= float(self.config.conflict_threshold)
                allow_coarse = local_verified.unsqueeze(-1) | homogeneous
                slot_valid[:, l_idx] = slot_valid[:, l_idx] & allow_coarse
                slots[:, l_idx] = torch.where(
                    slot_valid[:, l_idx].unsqueeze(-1),
                    slots[:, l_idx],
                    torch.zeros_like(slots[:, l_idx]),
                )

        combined, shallow_val, deep_val, hit_mask = self.base_kb.slot_aggregator(
            flat_q, slots, slot_valid, slot_mass, slot_sig_cos, slot_conflict
        )
        if bool(overflow_hit_mask.any().item()):
            ov_m = overflow_hit_mask.unsqueeze(-1)
            combined = torch.where(ov_m, ov_vals, combined)
            deep_val = torch.where(ov_m, ov_vals, deep_val)
            hit_mask = hit_mask | overflow_hit_mask

        hit_u = hit_mask.unsqueeze(-1)
        combined = torch.where(hit_u, combined, torch.zeros_like(combined))
        shallow_val = torch.where(hit_u, shallow_val, torch.zeros_like(shallow_val))
        deep_val = torch.where(hit_u, deep_val, torch.zeros_like(deep_val))

        if record_telemetry:
            self.base_kb._record_telemetry(
                tier_used, hit_mask, overflow_hit_mask, total_col_rejects, total_deep_probes, stage2_tokens, stage3_tokens
            )
            with self._lock:
                self._tel_queries += 1
                self._tel_tokens += int(hit_mask.numel())
                self._tel_tier0_only += int((tier_used == 0).sum().item())
                self._tel_tier1 += int((tier_used == 1).sum().item())
                self._tel_tier2 += int((tier_used == 2).sum().item())
                n_hit = int(hit_mask.sum().item())
                self._tel_hits += n_hit
                self._tel_misses += int(hit_mask.numel()) - n_hit
                self._tel_overflow_hits += int(overflow_hit_mask.sum().item())
                self._tel_collision_rejects += int(total_col_rejects)

        out_dev = query.device
        return LatticeReadout(
            combined_value=combined.reshape(*orig_prefix, dv).to(out_dev),
            shallow_value=shallow_val.reshape(*orig_prefix, dv).to(out_dev),
            deep_value=deep_val.reshape(*orig_prefix, dv).to(out_dev),
            hit_mask=hit_mask.reshape(*orig_prefix).to(out_dev),
            slots=slots.reshape(*orig_prefix, num_l, num_g, dv).to(out_dev),
            slot_valid=slot_valid.reshape(*orig_prefix, num_l, num_g).to(out_dev),
            slot_mass=slot_mass.reshape(*orig_prefix, num_l, num_g).to(out_dev),
            slot_sig_cos=slot_sig_cos.reshape(*orig_prefix, num_l, num_g).to(out_dev),
            slot_conflict=slot_conflict.reshape(*orig_prefix, num_l, num_g).to(out_dev),
            tier_used=tier_used.reshape(*orig_prefix).to(out_dev),
            overflow_hit_mask=overflow_hit_mask.reshape(*orig_prefix).to(out_dev),
        )

    def forward(
        self,
        query: torch.Tensor,
        *,
        uncertainty: torch.Tensor | None = None,
        force_max_tier: int | None = None,
        scope: str | Sequence[str] | None = None,
    ) -> tuple[torch.Tensor, torch.Tensor]:
        ro = self.read(query, uncertainty=uncertainty, force_max_tier=force_max_tier, scope=scope)
        return ro.deep_value, ro.hit_mask

    def telemetry(self) -> dict[str, Any]:
        base_tel = self.base_kb.telemetry()
        base_tel["layered"] = True
        base_tel["layer_count"] = len(self.layers)
        base_tel["layer_names"] = list(self.layer_names)
        return base_tel


# ---------------------------------------------------------------------------
# 10. Direct Existing-KB Ingestion Helpers
# ---------------------------------------------------------------------------


def ingest_kv_tensors(
    keys: torch.Tensor,
    values: torch.Tensor,
    *,
    config: LatticeConfig | None = None,
    scopes: Sequence[str] = ("default",),
    scope_ids: torch.Tensor | None = None,
    device: str | torch.device | None = None,
    pcg_refine: bool = True,
    router_warmup_steps: int = 0,
    router_warmup_lr: float = 2e-2,
    metadata: Mapping[str, Any] | None = None,
    **config_kwargs: Any,
) -> LatticePositionKB:
    """Compile raw ``(keys [N, D_k], values [N, D_v])`` tensors into a ``LatticePositionKB``."""
    if keys.ndim != 2 or values.ndim != 2 or keys.shape[0] != values.shape[0]:
        raise ValueError("keys [N, D_k] and values [N, D_v] must be 2D with matching N")
    key_dim = int(keys.shape[1])
    value_dim = int(values.shape[1])
    cfg = config if config is not None else LatticeConfig(key_dim=key_dim, value_dim=value_dim, **config_kwargs)
    kb = LatticePositionKB(cfg, scopes=scopes, metadata=metadata)
    if device is not None:
        kb = kb.to(torch.device(device))
    kb.compile_kv_bank(
        keys,
        values,
        scope_ids=scope_ids,
        init_router=True,
        pcg_refine=pcg_refine,
        router_warmup_steps=router_warmup_steps,
        router_warmup_lr=router_warmup_lr,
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
    pcg_refine: bool = True,
    router_warmup_steps: int = 0,
    **config_kwargs: Any,
) -> LatticePositionKB:
    """Directly ingest any existing Hindsight-KB ``SQLiteKB`` (instance or path) into ``LatticePositionKB``."""
    opened_here = False
    kb = kb_or_path
    if isinstance(kb_or_path, (str, Path)):
        from hindsight_kb.kb.sqlite import SQLiteKB

        if key_dim is None or value_dim is None:
            import sqlite3

            conn = sqlite3.connect(str(kb_or_path))
            try:
                tables = {
                    r[0]
                    for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
                }
                for meta_tbl in ("meta", "metadata"):
                    if meta_tbl in tables:
                        try:
                            meta_rows = dict(conn.execute(f"SELECT key, value FROM {meta_tbl}").fetchall())
                            if key_dim is None and "key_dim" in meta_rows:
                                key_dim = int(meta_rows["key_dim"])
                            if value_dim is None and "value_dim" in meta_rows:
                                value_dim = int(meta_rows["value_dim"])
                        except Exception:
                            pass
                if key_dim is None or value_dim is None:
                    row = conn.execute("SELECT key, value FROM records LIMIT 1").fetchone()
                    if row is None:
                        raise ValueError(f"Cannot infer key_dim/value_dim from empty SQLiteKB {kb_or_path}")
                    key_dim = len(row[0]) // 4
                    value_dim = len(row[1]) // 4
            finally:
                conn.close()
        kb = SQLiteKB(Path(kb_or_path), int(key_dim), int(value_dim), index="exact", readonly=True)
        opened_here = True

    try:
        all_scopes = tuple(kb.scopes())
        if scopes is None:
            selected_scopes = all_scopes
        elif isinstance(scopes, str):
            req = [s.strip() for s in scopes.split(",") if s.strip()]
            selected_scopes = all_scopes if (not req or any(s in ("*", "all") for s in req)) else tuple(req)
        else:
            req = [str(s).strip() for s in scopes if str(s).strip()]
            selected_scopes = all_scopes if (not req or any(s in ("*", "all") for s in req)) else tuple(req)

        scope_to_id = {s: i for i, s in enumerate(selected_scopes)}
        key_list: list[torch.Tensor] = []
        val_list: list[torch.Tensor] = []
        sc_list: list[torch.Tensor] = []

        with kb.read_snapshot():
            for sc_name in selected_scopes:
                sc_id = scope_to_id[sc_name]
                for records in kb.iter_records(scope=sc_name):
                    if not records:
                        continue
                    key_list.append(torch.stack([r.key for r in records]).float())
                    val_list.append(torch.stack([r.value for r in records]).float())
                    sc_list.append(torch.full((len(records),), sc_id, dtype=torch.int32))

        dk = int(kb.key_dim)
        dv = int(kb.value_dim)
        if key_list:
            keys_t = torch.cat(key_list, dim=0)
            vals_t = torch.cat(val_list, dim=0)
            sc_t = torch.cat(sc_list, dim=0)
        else:
            keys_t = torch.zeros((0, dk), dtype=torch.float32)
            vals_t = torch.zeros((0, dv), dtype=torch.float32)
            sc_t = torch.zeros((0,), dtype=torch.int32)

        meta = {
            "source": "sqlite_kb",
            "database_id": getattr(kb, "database_id", None),
            "generation": getattr(kb, "generation", None),
            "num_records": int(keys_t.shape[0]),
        }
        return ingest_kv_tensors(
            keys_t,
            vals_t,
            config=config,
            scopes=selected_scopes or ("default",),
            scope_ids=sc_t,
            device=device,
            pcg_refine=pcg_refine,
            router_warmup_steps=router_warmup_steps,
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
    pcg_refine: bool = True,
    router_warmup_steps: int = 0,
    **config_kwargs: Any,
) -> LatticePositionKB:
    """Directly ingest a NatLang ``meta_bank.pt`` or ``(K, V)`` bank dictionary into ``LatticePositionKB``."""
    if isinstance(meta_bank_or_path, (str, Path)):
        raw = torch.load(Path(meta_bank_or_path), map_location="cpu", weights_only=True)
    else:
        raw = meta_bank_or_path
    if not isinstance(raw, Mapping):
        raise TypeError(f"Expected Mapping or path to meta_bank.pt, got {type(raw).__name__}")

    keys_t: torch.Tensor | None = None
    vals_t: torch.Tensor | None = None
    for k_name, v_name in (("keys", "values"), ("bank_keys", "bank_values"), ("K", "V")):
        if k_name in raw and v_name in raw and isinstance(raw[k_name], torch.Tensor) and isinstance(raw[v_name], torch.Tensor):
            keys_t = raw[k_name].float()
            vals_t = raw[v_name].float()
            break

    if keys_t is None or vals_t is None:
        entries = raw.get("entries") or raw.get("records")
        if isinstance(entries, Sequence) and entries and isinstance(entries[0], Mapping):
            keys_t = torch.stack([torch.as_tensor(e["key"], dtype=torch.float32) for e in entries], dim=0)
            vals_t = torch.stack([torch.as_tensor(e["value"], dtype=torch.float32) for e in entries], dim=0)
        elif isinstance(raw.get("components"), Mapping):
            comp_keys = []
            comp_vals = []
            for name, tensor in sorted(raw["components"].items()):
                if isinstance(tensor, torch.Tensor) and tensor.ndim >= 2:
                    mat = tensor.float().reshape(tensor.shape[0], -1)
                    comp_keys.append(F.normalize(mat, dim=-1, eps=1e-6))
                    comp_vals.append(mat)
            if comp_keys:
                min_d = min(t.shape[1] for t in comp_keys)
                keys_t = torch.cat([t[:, :min_d] for t in comp_keys], dim=0)
                vals_t = torch.cat([t[:, :min_d] for t in comp_vals], dim=0)

    if keys_t is None or vals_t is None:
        raise ValueError("Could not locate (keys, values) tensors in meta_bank payload")

    scopes = tuple(raw.get("scopes") or ("meta_bank",))
    meta = {
        "source": "meta_bank",
        "num_records": int(keys_t.shape[0]),
        **({k: raw[k] for k in ("schema", "domain", "version") if k in raw}),
    }
    return ingest_kv_tensors(
        keys_t,
        vals_t,
        config=config,
        scopes=scopes,
        device=device,
        pcg_refine=pcg_refine,
        router_warmup_steps=router_warmup_steps,
        metadata=meta,
        **config_kwargs,
    )


def discover_lattice_artifact(directory: Path, *, saved_meta: Mapping[str, Any] | None = None) -> Path | None:
    """Auto-detect a lattice KB checkpoint inside a position-memory export directory."""
    if saved_meta is not None:
        hint = saved_meta.get("lattice_kb") or saved_meta.get("lattice_memory")
        if hint:
            p = (directory / str(hint)).resolve()
            if p.exists():
                return p
    for fname in LATTICE_KB_FILENAMES:
        cand = directory / fname
        if cand.is_file():
            return cand.resolve()
    cand_dir = directory / LATTICE_KB_DIRNAME
    if cand_dir.is_dir():
        for fname in (*LATTICE_KB_FILENAMES, "checkpoint.pt"):
            if (cand_dir / fname).is_file():
                return (cand_dir / fname).resolve()
    return None
