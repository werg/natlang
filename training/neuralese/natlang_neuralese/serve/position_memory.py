"""Live serving runtime for Shared Graded Lattice Position-Memory + 4-Channel KB Injection artifacts.

Loads a completed `train_lattice_position_memory.py` output directory (`position-memory.pt` +
`lattice_kb.pt` + `kv_editor.pt` + `control_projector.pt` + `source_writer.pt`, or auto-compiles
a sibling `SQLiteKB` source log into Shared Graded Lattice KB v4.6) onto a `natlang` native
`SharedStateModel`, wiring per-token `PositionReader` retrieval, rich ``Q * (L + P)`` multi-slot
KV-cache edits + direct KB KV prefix entries (`PositionMemoryKVEditor`), full-lattice multi-layer
residual steering/control vectors (`PositionMemoryControlProjector`), differentiable upper-layer
FFN/MLP HyperLoRA (`PositionMemoryFFNHyperLoRA`), and uncertainty-gated memory-token reads
directly into `native_step` and `native_step_batch`, with GPU-async hit counters and `/health`
diagnostics.
"""
from __future__ import annotations

from collections.abc import Mapping, Sequence
from contextlib import contextmanager
import contextvars
from dataclasses import dataclass, field
import hashlib
import math
import os
from pathlib import Path
import sys
import threading
from types import SimpleNamespace
from typing import Any

import torch
from torch import nn
import torch.nn.functional as F

from .fwem_memory import (
    MEMORY_TOKEN_READER_FILENAME,
    MemoryReadSessionState,
    UncertaintyGatedMemoryTokenReader,
    compute_embedding_rms_norm,
    load_memory_token_reader,
    match_embedding_rms_norm,
)
from .lattice_memory import (
    LATTICE_DELTA_SCHEMA,
    LATTICE_KB_FILENAMES,
    LatticeConfig,
    LatticePositionKB,
    LatticeReadout,
    LayeredLatticePositionKB,
    SparseLatticeDelta,
    _atomic_save,
    _empty_readout,
    compute_sqlite_kb_fingerprint,
    discover_lattice_artifact,
    ingest_sqlite_kb,
    is_lattice_stale_for_sqlite,
)

KV_EDITOR_SCHEMA = "natlang.position-memory-kv-editor/1"
KV_EDITOR_FILENAME = "kv_editor.pt"
KV_EDITOR_FILENAMES = ("kv_editor.pt", "kv-editor.pt")
CONTROL_PROJECTOR_SCHEMA = "natlang.position-memory-control-projector/1"
CONTROL_PROJECTOR_FILENAME = "control_projector.pt"
CONTROL_PROJECTOR_FILENAMES = ("control_projector.pt", "control-projector.pt")
SOURCE_WRITER_SCHEMA = "natlang.position-memory-source-writer/1"
SOURCE_WRITER_FILENAME = "source_writer.pt"
SOURCE_WRITER_FILENAMES = ("source_writer.pt", "source-writer.pt")


def _soft_rms_bound(x: torch.Tensor) -> torch.Tensor:
    """Smooth soft-RMS bound: exact ``0 -> 0`` on blanks/misses and RMS <= 1 everywhere."""
    xf = x.float()
    rms_scale = xf.pow(2).mean(dim=-1, keepdim=True).add(1.0).sqrt()
    return (xf / rms_scale).to(x.dtype)


def _rms_norm_last(x: torch.Tensor) -> torch.Tensor:
    xf = x.float()
    return xf * torch.rsqrt(xf.pow(2).mean(dim=-1, keepdim=True).add(1e-6))


def _slice_slot_prior(prior: torch.Tensor, k_slots: int) -> torch.Tensor:
    """Slice or zero-pad a learned per-slot prior ``(..., max_slots)`` to ``k_slots``."""
    max_s = int(prior.shape[-1])
    if k_slots <= max_s:
        return prior[..., :k_slots]
    pad = prior.new_zeros((*prior.shape[:-1], k_slots - max_s))
    return torch.cat((prior, pad), dim=-1)


def _cross_attend_rich_slots(
    q: torch.Tensor,
    k_s: torch.Tensor,
    v_s: torch.Tensor,
    scores: torch.Tensor,
    slot_prior: torch.Tensor,
    score_scale: torch.Tensor,
) -> torch.Tensor:
    """Differentiable cross-attention over all ``K = L + P`` lattice slots with exact ``0 -> 0`` abstention.

    Args:
        q: ``(..., context_dim)`` or ``(..., M, context_dim)`` query tensor.
        k_s: ``(..., K, context_dim)`` projected slot keys.
        v_s: ``(..., K, context_dim)`` projected slot values.
        scores: ``(..., K)`` slot confidence scores in ``[0, 1]``.
        slot_prior: ``(K,)`` or ``(M, K)`` learned per-slot logit biases.
        score_scale: scalar parameter weighting ``scores``.

    Returns:
        ``(..., context_dim)`` or ``(..., M, context_dim)`` cross-attended memory context in fp32.
    """
    q_f = q.float()
    k_f = k_s.float()
    v_f = v_s.float()
    scores_f = scores.float()
    inv_sqrt_d = float(q_f.shape[-1]) ** -0.5

    if q_f.ndim == k_f.ndim:
        # Multi-query mode: q is (..., M, D), k_s/v_s are (..., K, D) -> logits (..., M, K)
        logits = torch.einsum("...md,...kd->...mk", q_f, k_f) * inv_sqrt_d
        logits = logits + slot_prior.float() + score_scale.float() * scores_f.unsqueeze(-2)
        active = scores_f.unsqueeze(-2) > 0.0
        any_active = active.any(dim=-1, keepdim=True)
        masked_logits = logits.masked_fill(~active, -1e9)
        attn_w = F.softmax(masked_logits, dim=-1)
        slot_conf = scores_f.clamp(0.0, 1.0).unsqueeze(-2)
        weighted = torch.where(any_active, attn_w * slot_conf, torch.zeros_like(attn_w))
        denom = weighted.sum(dim=-1, keepdim=True).clamp(min=1e-6)
        peak_conf = slot_conf.amax(dim=-1, keepdim=True)
        eff_w = (weighted / denom) * peak_conf
        return torch.einsum("...mk,...kd->...md", eff_w, v_f)

    # Single-query mode: q is (..., D), k_s/v_s are (..., K, D) -> logits (..., K)
    logits = (q_f.unsqueeze(-2) * k_f).sum(dim=-1) * inv_sqrt_d
    logits = logits + slot_prior.float() + score_scale.float() * scores_f
    active = scores_f > 0.0
    any_active = active.any(dim=-1, keepdim=True)
    masked_logits = logits.masked_fill(~active, -1e9)
    attn_w = F.softmax(masked_logits, dim=-1)
    slot_conf = scores_f.clamp(0.0, 1.0)
    weighted = torch.where(any_active, attn_w * slot_conf, torch.zeros_like(attn_w))
    denom = weighted.sum(dim=-1, keepdim=True).clamp(min=1e-6)
    peak_conf = slot_conf.amax(dim=-1, keepdim=True)
    eff_w = (weighted / denom) * peak_conf
    return (eff_w.unsqueeze(-1) * v_f).sum(dim=-2)


def _module_state_fingerprint(module: nn.Module, header: str) -> str:
    h = hashlib.sha256()
    h.update(header.encode("utf-8"))
    for name, tensor in sorted(module.state_dict().items()):
        arr = tensor.detach().cpu().float().contiguous()
        h.update(name.encode("utf-8") + str(tuple(arr.shape)).encode("utf-8"))
        if arr.numel() > 0:
            h.update(arr.view(torch.uint8).numpy().tobytes())
    return h.hexdigest()[:32]


@dataclass
class KVEditorOutput:
    """Per-layer KV-cache edits ``(delta_k, delta_v)`` and direct KB KV prefix entries ``(prefix_k, prefix_v)``."""

    delta_k: dict[int, torch.Tensor] = field(default_factory=dict)
    delta_v: dict[int, torch.Tensor] = field(default_factory=dict)
    prefix_k: dict[int, torch.Tensor] = field(default_factory=dict)
    prefix_v: dict[int, torch.Tensor] = field(default_factory=dict)


class PositionMemoryKVEditor(nn.Module):
    """Rich multi-slot KV-cache editor + direct KB KV prefix generator over all ``K = L + P`` lattice slots.

    Cross-attends over ALL ``K = L + P`` retrieved lattice neighborhood slots (every consecutive depth
    ``d = 2..8`` AND every superposed curved walk) conditioned on the query hidden state ``h``, then
    projects through zero-initialized gated linear heads into:
      1. Per-target-layer additive pre-RoPE KV-cache edits ``(delta_k, delta_v)`` of shape
         ``(..., num_kv_heads, head_dim)``, AND
      2. Optional direct KB KV prefix entries ``(prefix_k, prefix_v)`` of shape
         ``(..., num_kv_prefix_tokens, num_kv_heads, head_dim)`` that attention layers attend to directly.

    Strict exact ``0.0`` at initialization (zero-init per-layer FP32 gates) guarantees 100% bit-exact
    invariance on existing checkpoints until trained, while bias-free slot projections + confidence
    masking preserve exact ``0 -> 0`` blank-memory abstention even after training.
    """

    def __init__(
        self,
        *,
        hidden_dim: int,
        value_dim: int,
        num_kv_heads: int,
        head_dim: int,
        target_layers: Sequence[int],
        num_kv_prefix_tokens: int = 4,
        context_dim: int | None = None,
        max_slots: int = 128,
        max_gate_scale: float = 0.25,
    ) -> None:
        super().__init__()
        if hidden_dim <= 0 or value_dim <= 0 or num_kv_heads <= 0 or head_dim <= 0:
            raise ValueError("PositionMemoryKVEditor requires positive hidden_dim, value_dim, num_kv_heads, head_dim")
        if int(num_kv_prefix_tokens) < 0:
            raise ValueError("num_kv_prefix_tokens must be >= 0")
        layers_tuple = tuple(sorted(set(int(i) for i in target_layers)))
        if not layers_tuple:
            raise ValueError("PositionMemoryKVEditor requires at least one target attention layer")

        self.hidden_dim = int(hidden_dim)
        self.value_dim = int(value_dim)
        self.num_kv_heads = int(num_kv_heads)
        self.head_dim = int(head_dim)
        self.target_layers: tuple[int, ...] = layers_tuple
        self._layer_to_slot: dict[int, int] = {idx: slot for slot, idx in enumerate(self.target_layers)}
        self.num_layers = len(self.target_layers)
        self.num_kv_prefix_tokens = int(num_kv_prefix_tokens)
        self.context_dim = (
            min(128, max(32, self.value_dim)) if context_dim is None else max(8, int(context_dim))
        )
        self.max_slots = max(1, int(max_slots))
        self.max_gate_scale = float(max_gate_scale)

        gen = torch.Generator(device="cpu").manual_seed(0x4B564544)
        self.q_proj = nn.Linear(self.hidden_dim, self.context_dim, bias=False)
        self.k_proj = nn.Linear(self.value_dim, self.context_dim, bias=False)
        self.v_proj = nn.Linear(self.value_dim, self.context_dim, bias=False)
        nn.init.normal_(self.q_proj.weight, std=1.0 / math.sqrt(self.hidden_dim), generator=gen)
        nn.init.normal_(self.k_proj.weight, std=1.0 / math.sqrt(self.value_dim), generator=gen)
        nn.init.normal_(self.v_proj.weight, std=1.0 / math.sqrt(self.value_dim), generator=gen)

        self.slot_attn_logits = nn.Parameter(torch.zeros(self.num_layers, self.max_slots, dtype=torch.float32))
        self.score_scale = nn.Parameter(torch.ones(1, dtype=torch.float32))

        kv_out_dim = 2 * self.num_kv_heads * self.head_dim
        proj_std = 1.0 / math.sqrt(self.context_dim)
        self.kv_projs = nn.ModuleDict()
        for layer_idx in self.target_layers:
            proj = nn.Linear(self.context_dim, kv_out_dim, bias=False)
            nn.init.normal_(proj.weight, std=proj_std, generator=gen)
            self.kv_projs[str(layer_idx)] = proj

        # Strict exact 0.0 at init -> 100% invariant on existing checkpoints; immediate non-zero gate grad at step 0.
        self.kv_gate_k = nn.Parameter(torch.zeros(self.num_layers, dtype=torch.float32))
        self.kv_gate_v = nn.Parameter(torch.zeros(self.num_layers, dtype=torch.float32))

        if self.num_kv_prefix_tokens > 0:
            self.prefix_queries = nn.Parameter(
                torch.randn(self.num_kv_prefix_tokens, self.context_dim, generator=gen) * proj_std
            )
            self.prefix_slot_attn_logits = nn.Parameter(
                torch.zeros(self.num_layers, self.num_kv_prefix_tokens, self.max_slots, dtype=torch.float32)
            )
            self.prefix_kv_projs = nn.ModuleDict()
            for layer_idx in self.target_layers:
                pproj = nn.Linear(self.context_dim, kv_out_dim, bias=False)
                nn.init.normal_(pproj.weight, std=proj_std, generator=gen)
                self.prefix_kv_projs[str(layer_idx)] = pproj
            self.prefix_gate_k = nn.Parameter(torch.zeros(self.num_layers, dtype=torch.float32))
            self.prefix_gate_v = nn.Parameter(torch.zeros(self.num_layers, dtype=torch.float32))
        else:
            self.prefix_queries = None
            self.prefix_slot_attn_logits = None
            self.prefix_kv_projs = nn.ModuleDict()
            self.prefix_gate_k = None
            self.prefix_gate_v = None

        self._last_delta_norm_tensor: torch.Tensor | None = None
        self._last_prefix_norm_tensor: torch.Tensor | None = None

    def has_layer(self, layer_idx: int) -> bool:
        return int(layer_idx) in self._layer_to_slot

    def effective_gate(self, gate: torch.Tensor) -> torch.Tensor:
        return float(self.max_gate_scale) * torch.tanh(gate.float())

    def gate_scale(self) -> float:
        parts = [self.kv_gate_k.detach().float(), self.kv_gate_v.detach().float()]
        if self.prefix_gate_k is not None and self.prefix_gate_v is not None:
            parts.extend([self.prefix_gate_k.detach().float(), self.prefix_gate_v.detach().float()])
        gates = torch.cat(parts)
        return float(self.effective_gate(gates).abs().mean().item())

    def last_delta_norm(self) -> float:
        return 0.0 if self._last_delta_norm_tensor is None else float(self._last_delta_norm_tensor.item())

    def last_prefix_norm(self) -> float:
        return 0.0 if self._last_prefix_norm_tensor is None else float(self._last_prefix_norm_tensor.item())

    def metrics(self) -> dict[str, float]:
        return {
            "kv_editor_gate_scale": self.gate_scale(),
            "kv_editor_delta_norm": self.last_delta_norm(),
            "kv_editor_prefix_norm": self.last_prefix_norm(),
        }

    def forward(
        self,
        slots: torch.Tensor,
        scores: torch.Tensor | None,
        hidden: torch.Tensor,
        *,
        layers: Sequence[int] | None = None,
    ) -> KVEditorOutput:
        """Compute per-layer additive KV edits and optional direct KB KV prefix entries.

        Args:
            slots: ``(..., K, value_dim)`` rich multi-slot lattice readout (all ``L`` depths + all ``P`` walks).
            scores: ``(..., K)`` per-slot confidence scores (inferred from nonzero slots when ``None``).
            hidden: ``(..., hidden_dim)`` query hidden state.
            layers: optional subset of target layers to compute.
        """
        if slots.ndim < 2 or slots.shape[-1] != self.value_dim:
            raise ValueError(f"Expected slots shape (..., K, {self.value_dim}), got {tuple(slots.shape)}")
        if hidden.shape[-1] != self.hidden_dim:
            raise ValueError(f"Expected hidden shape (..., {self.hidden_dim}), got {tuple(hidden.shape)}")
        lead_shape = hidden.shape[:-1]
        if tuple(slots.shape[:-2]) != tuple(lead_shape):
            raise ValueError(f"Leading shape mismatch: slots {tuple(slots.shape[:-2])} vs hidden {tuple(lead_shape)}")
        k_slots = int(slots.shape[-2])
        eff_scores = (
            (slots.detach().abs().amax(dim=-1) > 0.0).float()
            if scores is None
            else scores.to(device=slots.device, dtype=torch.float32)
        )
        if tuple(eff_scores.shape) != (*lead_shape, k_slots):
            raise ValueError(f"Expected scores shape {(*lead_shape, k_slots)}, got {tuple(eff_scores.shape)}")

        selected = (
            self.target_layers
            if layers is None
            else tuple(int(i) for i in layers if int(i) in self._layer_to_slot)
        )
        out_dtype = hidden.dtype if hidden.is_floating_point() else torch.float32
        w_dtype = self.q_proj.weight.dtype

        q_base = self.q_proj(_rms_norm_last(hidden).to(w_dtype))  # (..., D)
        s_bounded = _soft_rms_bound(slots).to(w_dtype)  # (..., K, value_dim)
        k_s = self.k_proj(s_bounded)  # (..., K, D)
        v_s = self.v_proj(s_bounded)  # (..., K, D)

        delta_k_map: dict[int, torch.Tensor] = {}
        delta_v_map: dict[int, torch.Tensor] = {}
        prefix_k_map: dict[int, torch.Tensor] = {}
        prefix_v_map: dict[int, torch.Tensor] = {}
        delta_norms: list[torch.Tensor] = []
        prefix_norms: list[torch.Tensor] = []

        if self.num_kv_prefix_tokens > 0 and self.prefix_queries is not None:
            q_pref = q_base.unsqueeze(-2) + self.prefix_queries.to(device=q_base.device, dtype=q_base.dtype)
        else:
            q_pref = None

        for layer_idx in selected:
            slot_i = self._layer_to_slot[layer_idx]
            name = str(layer_idx)
            gk = self.effective_gate(self.kv_gate_k[slot_i])
            gv = self.effective_gate(self.kv_gate_v[slot_i])
            prior = _slice_slot_prior(self.slot_attn_logits[slot_i], k_slots)
            ctx = _cross_attend_rich_slots(q_base, k_s, v_s, eff_scores, prior, self.score_scale)
            raw_kv = self.kv_projs[name](ctx.to(self.kv_projs[name].weight.dtype))
            raw_k, raw_v = raw_kv.view(*lead_shape, 2, self.num_kv_heads, self.head_dim).unbind(dim=-3)
            dk = (raw_k.float() * gk).to(out_dtype)
            dv = (raw_v.float() * gv).to(out_dtype)
            delta_norms.append((dk.detach().float().norm(dim=-1) + dv.detach().float().norm(dim=-1)).mean())
            delta_k_map[layer_idx] = dk
            delta_v_map[layer_idx] = dv

            if (
                self.num_kv_prefix_tokens > 0
                and q_pref is not None
                and self.prefix_slot_attn_logits is not None
                and self.prefix_gate_k is not None
                and self.prefix_gate_v is not None
            ):
                pgk = self.effective_gate(self.prefix_gate_k[slot_i])
                pgv = self.effective_gate(self.prefix_gate_v[slot_i])
                p_prior = _slice_slot_prior(self.prefix_slot_attn_logits[slot_i], k_slots)
                p_ctx = _cross_attend_rich_slots(q_pref, k_s, v_s, eff_scores, p_prior, self.score_scale)
                raw_pkv = self.prefix_kv_projs[name](p_ctx.to(self.prefix_kv_projs[name].weight.dtype))
                raw_pk, raw_pv = raw_pkv.view(
                    *lead_shape, self.num_kv_prefix_tokens, 2, self.num_kv_heads, self.head_dim
                ).unbind(dim=-3)
                pk = (raw_pk.float() * pgk).to(out_dtype)
                pv = (raw_pv.float() * pgv).to(out_dtype)
                prefix_norms.append((pk.detach().float().norm(dim=-1) + pv.detach().float().norm(dim=-1)).mean())
                prefix_k_map[layer_idx] = pk
                prefix_v_map[layer_idx] = pv

        if delta_norms:
            self._last_delta_norm_tensor = torch.stack(delta_norms).mean()
        elif not torch.is_grad_enabled():
            self._last_delta_norm_tensor = None
        if prefix_norms:
            self._last_prefix_norm_tensor = torch.stack(prefix_norms).mean()
        elif not torch.is_grad_enabled():
            self._last_prefix_norm_tensor = None

        return KVEditorOutput(
            delta_k=delta_k_map,
            delta_v=delta_v_map,
            prefix_k=prefix_k_map,
            prefix_v=prefix_v_map,
        )

    @staticmethod
    def attend_prefix(
        q: torch.Tensor,
        prefix_k: torch.Tensor,
        prefix_v: torch.Tensor,
        scale: float,
    ) -> torch.Tensor | None:
        """Vectorized GQA attention over per-position virtual KB KV prefix entries.

        Args:
            q: ``(B, Hq, T, head_dim)`` rotated or unrotated query tensor from the attention layer.
            prefix_k: ``(B, T, M, Hkv, head_dim)`` direct KB prefix keys.
            prefix_v: ``(B, T, M, Hkv, head_dim)`` direct KB prefix values.
            scale: attention logit scaling factor (``1 / sqrt(head_dim)``).

        Returns:
            ``(B, Hq, T, head_dim)`` additive attention output (exact ``0.0`` when ``prefix_v == 0``),
            or ``None`` when ``prefix_k``/``prefix_v`` is empty. Zero host-device syncs.
        """
        if prefix_v.numel() == 0 or prefix_k.numel() == 0:
            return None
        bsz, h_q, seq_len, hd = q.shape
        h_kv = int(prefix_k.shape[-2])
        if h_q % h_kv != 0:
            raise ValueError(f"Query heads ({h_q}) must be divisible by KV heads ({h_kv})")
        groups = h_q // h_kv
        q_g = q.float().view(bsz, h_kv, groups, seq_len, hd)
        pk = prefix_k.float().permute(0, 3, 1, 2, 4).unsqueeze(2)  # (B, Hkv, 1, T, M, hd)
        pv = prefix_v.float().permute(0, 3, 1, 2, 4).unsqueeze(2)  # (B, Hkv, 1, T, M, hd)
        logits = (q_g.unsqueeze(-2) * pk).sum(dim=-1) * float(scale)  # (B, Hkv, G, T, M)
        weights = F.softmax(logits, dim=-1)
        out = (weights.unsqueeze(-1) * pv).sum(dim=-2)  # (B, Hkv, G, T, hd)
        return out.reshape(bsz, h_q, seq_len, hd).to(q.dtype)

    def fingerprint(self) -> str:
        header = (
            f"{KV_EDITOR_SCHEMA}:{self.hidden_dim}:{self.value_dim}:{self.num_kv_heads}:"
            f"{self.head_dim}:{self.target_layers}:{self.num_kv_prefix_tokens}"
        )
        return _module_state_fingerprint(self, header)

    def to_payload(self) -> dict[str, Any]:
        return {
            "schema": KV_EDITOR_SCHEMA,
            "config": {
                "hidden_dim": self.hidden_dim,
                "value_dim": self.value_dim,
                "num_kv_heads": self.num_kv_heads,
                "head_dim": self.head_dim,
                "target_layers": list(self.target_layers),
                "num_kv_prefix_tokens": self.num_kv_prefix_tokens,
                "context_dim": self.context_dim,
                "max_slots": self.max_slots,
                "max_gate_scale": self.max_gate_scale,
            },
            "state_dict": {k: v.detach().cpu() for k, v in self.state_dict().items()},
        }

    @classmethod
    def from_payload(
        cls, payload: Mapping[str, Any], *, device: str | torch.device | None = None
    ) -> PositionMemoryKVEditor:
        if payload.get("schema") != KV_EDITOR_SCHEMA:
            raise ValueError(f"Unsupported PositionMemoryKVEditor schema: {payload.get('schema')!r}")
        cfg = dict(payload["config"])
        mod = cls(**cfg)
        mod.load_state_dict(payload["state_dict"], strict=True)
        if device is not None:
            mod = mod.to(torch.device(device))
        return mod

    def save(self, path: str | Path) -> Path:
        return _atomic_save(self.to_payload(), Path(path))

    @classmethod
    def load(
        cls, path_or_payload: str | Path | Mapping[str, Any], *, device: str | torch.device | None = None
    ) -> PositionMemoryKVEditor:
        payload = (
            torch.load(Path(path_or_payload), map_location="cpu", weights_only=True)
            if isinstance(path_or_payload, (str, Path))
            else path_or_payload
        )
        return cls.from_payload(payload, device=device)


class PositionMemoryControlProjector(nn.Module):
    """Full-lattice multi-layer control/steering vector projector over ALL ``K = L + P`` lattice slots.

    Cross-attends over **ALL ``K = L + P`` retrieved lattice neighborhood slots** (every consecutive
    layer ``d = 2..8`` AND every superposed curved walk — NOT restricted to coarse layers!) with
    learned per-layer, per-slot attention weights conditioned on the query hidden state ``h``, then
    projects through zero-initialized gated linear heads into per-layer steering/control vectors
    ``control_delta[layer]`` of shape ``(..., hidden_dim)`` added cleanly to the residual stream
    across backbone layers.
    """

    def __init__(
        self,
        *,
        hidden_dim: int,
        value_dim: int,
        target_layers: Sequence[int] | None = None,
        num_layers: int | None = None,
        query_layer: int = 0,
        context_dim: int | None = None,
        max_slots: int = 128,
        max_gate_scale: float = 0.25,
    ) -> None:
        super().__init__()
        if hidden_dim <= 0 or value_dim <= 0:
            raise ValueError("PositionMemoryControlProjector requires positive hidden_dim and value_dim")
        if target_layers is not None:
            layers_tuple = tuple(sorted(set(int(i) for i in target_layers)))
        elif num_layers is not None and int(num_layers) > int(query_layer):
            layers_tuple = tuple(range(int(query_layer), int(num_layers)))
        else:
            raise ValueError("PositionMemoryControlProjector requires target_layers or num_layers > query_layer")
        if not layers_tuple:
            raise ValueError("PositionMemoryControlProjector requires at least one target layer")

        self.hidden_dim = int(hidden_dim)
        self.value_dim = int(value_dim)
        self.target_layers: tuple[int, ...] = layers_tuple
        self._layer_to_slot: dict[int, int] = {idx: slot for slot, idx in enumerate(self.target_layers)}
        self.num_layers = len(self.target_layers)
        self.context_dim = (
            min(128, max(32, self.value_dim)) if context_dim is None else max(8, int(context_dim))
        )
        self.max_slots = max(1, int(max_slots))
        self.max_gate_scale = float(max_gate_scale)

        gen = torch.Generator(device="cpu").manual_seed(0x4354524C)
        self.q_proj = nn.Linear(self.hidden_dim, self.context_dim, bias=False)
        self.k_proj = nn.Linear(self.value_dim, self.context_dim, bias=False)
        self.v_proj = nn.Linear(self.value_dim, self.context_dim, bias=False)
        nn.init.normal_(self.q_proj.weight, std=1.0 / math.sqrt(self.hidden_dim), generator=gen)
        nn.init.normal_(self.k_proj.weight, std=1.0 / math.sqrt(self.value_dim), generator=gen)
        nn.init.normal_(self.v_proj.weight, std=1.0 / math.sqrt(self.value_dim), generator=gen)

        # Learned per-layer, per-slot attention biases covering ALL K = L + P slots (all depths + all walks).
        self.slot_attn_logits = nn.Parameter(torch.zeros(self.num_layers, self.max_slots, dtype=torch.float32))
        self.score_scale = nn.Parameter(torch.ones(1, dtype=torch.float32))

        proj_std = 1.0 / math.sqrt(self.context_dim)
        self.layer_projs = nn.ModuleDict()
        for layer_idx in self.target_layers:
            proj = nn.Linear(self.context_dim, self.hidden_dim, bias=False)
            nn.init.normal_(proj.weight, std=proj_std, generator=gen)
            self.layer_projs[str(layer_idx)] = proj

        # Strict exact 0.0 at init -> 100% invariant on existing checkpoints; immediate non-zero gate grad at step 0.
        self.control_gates = nn.Parameter(torch.zeros(self.num_layers, dtype=torch.float32))
        self._last_norm_tensor: torch.Tensor | None = None

    def has_layer(self, layer_idx: int) -> bool:
        return int(layer_idx) in self._layer_to_slot

    def effective_gate(self, gate: torch.Tensor) -> torch.Tensor:
        return float(self.max_gate_scale) * torch.tanh(gate.float())

    def gate_scale(self) -> float:
        return float(self.effective_gate(self.control_gates.detach().float()).abs().mean().item())

    def last_norm(self) -> float:
        return 0.0 if self._last_norm_tensor is None else float(self._last_norm_tensor.item())

    def metrics(self) -> dict[str, float]:
        return {
            "control_projector_gate_scale": self.gate_scale(),
            "control_projector_norm": self.last_norm(),
        }

    def forward(
        self,
        slots: torch.Tensor,
        scores: torch.Tensor | None,
        hidden: torch.Tensor,
        *,
        layers: Sequence[int] | None = None,
    ) -> dict[int, torch.Tensor]:
        """Project all ``K = L + P`` lattice slots into per-layer steering vectors ``control_delta[layer]``."""
        if slots.ndim < 2 or slots.shape[-1] != self.value_dim:
            raise ValueError(f"Expected slots shape (..., K, {self.value_dim}), got {tuple(slots.shape)}")
        if hidden.shape[-1] != self.hidden_dim:
            raise ValueError(f"Expected hidden shape (..., {self.hidden_dim}), got {tuple(hidden.shape)}")
        lead_shape = hidden.shape[:-1]
        if tuple(slots.shape[:-2]) != tuple(lead_shape):
            raise ValueError(f"Leading shape mismatch: slots {tuple(slots.shape[:-2])} vs hidden {tuple(lead_shape)}")
        k_slots = int(slots.shape[-2])
        eff_scores = (
            (slots.detach().abs().amax(dim=-1) > 0.0).float()
            if scores is None
            else scores.to(device=slots.device, dtype=torch.float32)
        )
        if tuple(eff_scores.shape) != (*lead_shape, k_slots):
            raise ValueError(f"Expected scores shape {(*lead_shape, k_slots)}, got {tuple(eff_scores.shape)}")

        selected = (
            self.target_layers
            if layers is None
            else tuple(int(i) for i in layers if int(i) in self._layer_to_slot)
        )
        out_dtype = hidden.dtype if hidden.is_floating_point() else torch.float32
        w_dtype = self.q_proj.weight.dtype

        q_base = self.q_proj(_rms_norm_last(hidden).to(w_dtype))
        s_bounded = _soft_rms_bound(slots).to(w_dtype)
        k_s = self.k_proj(s_bounded)
        v_s = self.v_proj(s_bounded)

        control_deltas: dict[int, torch.Tensor] = {}
        norms: list[torch.Tensor] = []
        for layer_idx in selected:
            slot_i = self._layer_to_slot[layer_idx]
            name = str(layer_idx)
            eff_g = self.effective_gate(self.control_gates[slot_i])
            prior = _slice_slot_prior(self.slot_attn_logits[slot_i], k_slots)
            ctx = _cross_attend_rich_slots(q_base, k_s, v_s, eff_scores, prior, self.score_scale)
            raw = self.layer_projs[name](ctx.to(self.layer_projs[name].weight.dtype))
            delta = (raw.float() * eff_g).to(out_dtype)
            norms.append(delta.detach().float().norm(dim=-1).mean())
            control_deltas[layer_idx] = delta

        if norms:
            self._last_norm_tensor = torch.stack(norms).mean()
        elif not torch.is_grad_enabled():
            self._last_norm_tensor = None
        return control_deltas

    @staticmethod
    def apply_layer(
        layer_idx: int,
        hidden: torch.Tensor,
        control_deltas: Mapping[int, torch.Tensor] | None,
    ) -> torch.Tensor:
        if control_deltas is None or layer_idx not in control_deltas:
            return hidden
        delta = control_deltas[layer_idx]
        return hidden + delta.to(device=hidden.device, dtype=hidden.dtype)

    def fingerprint(self) -> str:
        header = f"{CONTROL_PROJECTOR_SCHEMA}:{self.hidden_dim}:{self.value_dim}:{self.target_layers}"
        return _module_state_fingerprint(self, header)

    def to_payload(self) -> dict[str, Any]:
        return {
            "schema": CONTROL_PROJECTOR_SCHEMA,
            "config": {
                "hidden_dim": self.hidden_dim,
                "value_dim": self.value_dim,
                "target_layers": list(self.target_layers),
                "context_dim": self.context_dim,
                "max_slots": self.max_slots,
                "max_gate_scale": self.max_gate_scale,
            },
            "state_dict": {k: v.detach().cpu() for k, v in self.state_dict().items()},
        }

    @classmethod
    def from_payload(
        cls, payload: Mapping[str, Any], *, device: str | torch.device | None = None
    ) -> PositionMemoryControlProjector:
        if payload.get("schema") != CONTROL_PROJECTOR_SCHEMA:
            raise ValueError(f"Unsupported PositionMemoryControlProjector schema: {payload.get('schema')!r}")
        cfg = dict(payload["config"])
        mod = cls(**cfg)
        mod.load_state_dict(payload["state_dict"], strict=True)
        if device is not None:
            mod = mod.to(torch.device(device))
        return mod

    def save(self, path: str | Path) -> Path:
        return _atomic_save(self.to_payload(), Path(path))

    @classmethod
    def load(
        cls, path_or_payload: str | Path | Mapping[str, Any], *, device: str | torch.device | None = None
    ) -> PositionMemoryControlProjector:
        payload = (
            torch.load(Path(path_or_payload), map_location="cpu", weights_only=True)
            if isinstance(path_or_payload, (str, Path))
            else path_or_payload
        )
        return cls.from_payload(payload, device=device)


class LatticeSourceWriter(nn.Module):
    """Trainable pre-norm residual MLP mapping backbone hidden states -> lattice ``(keys, values)``.

    Distilled in Phase 2B (Data-Only Writer Catch-Up) from Seesaw's working-set optimized lattice
    ``M*`` so newly ingested corpora can be written into the Shared Graded Lattice strictly from
    raw source hidden states with high retention.
    """

    def __init__(
        self,
        *,
        hidden_dim: int,
        key_dim: int,
        value_dim: int,
        mlp_dim: int | None = None,
        seed: int = 0x53575254,
    ) -> None:
        super().__init__()
        if hidden_dim <= 0 or key_dim <= 0 or value_dim <= 0:
            raise ValueError("LatticeSourceWriter requires positive hidden_dim, key_dim, and value_dim")
        self.hidden_dim = int(hidden_dim)
        self.key_dim = int(key_dim)
        self.value_dim = int(value_dim)
        self.mlp_dim = int(mlp_dim) if mlp_dim is not None and int(mlp_dim) > 0 else max(
            self.hidden_dim, min(2048, max(self.key_dim, self.value_dim))
        )

        gen = torch.Generator(device="cpu").manual_seed(int(seed))
        self.fc1 = nn.Linear(self.hidden_dim, self.mlp_dim, bias=False)
        self.fc2 = nn.Linear(self.mlp_dim, self.mlp_dim, bias=False)
        self.skip = nn.Linear(self.hidden_dim, self.mlp_dim, bias=False)
        self.key_head = nn.Linear(self.mlp_dim, self.key_dim, bias=False)
        self.val_head = nn.Linear(self.mlp_dim, self.value_dim, bias=False)

        with torch.no_grad():
            nn.init.normal_(self.fc1.weight, std=1.0 / math.sqrt(self.hidden_dim), generator=gen)
            nn.init.normal_(self.fc2.weight, std=0.5 / math.sqrt(self.mlp_dim), generator=gen)
            nn.init.normal_(self.skip.weight, std=1.0 / math.sqrt(self.hidden_dim), generator=gen)
            nn.init.normal_(self.key_head.weight, std=1.0 / math.sqrt(self.mlp_dim), generator=gen)
            nn.init.normal_(self.val_head.weight, std=1.0 / math.sqrt(self.mlp_dim), generator=gen)

    def forward(self, hidden: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        """Map hidden states ``(..., hidden_dim)`` -> ``(unit_keys [..., key_dim], values [..., value_dim])``."""
        w_dtype = self.fc1.weight.dtype
        h_norm = _rms_norm_last(hidden).to(w_dtype)
        feat = self.skip(h_norm) + self.fc2(F.silu(self.fc1(h_norm)))
        feat = _rms_norm_last(feat).to(w_dtype)
        keys = F.normalize(self.key_head(feat).float(), dim=-1, eps=1e-6)
        values = self.val_head(feat).float()
        return keys, values

    def fingerprint(self) -> str:
        header = f"{SOURCE_WRITER_SCHEMA}:{self.hidden_dim}:{self.key_dim}:{self.value_dim}:{self.mlp_dim}"
        return _module_state_fingerprint(self, header)

    def to_payload(self) -> dict[str, Any]:
        return {
            "schema": SOURCE_WRITER_SCHEMA,
            "config": {
                "hidden_dim": self.hidden_dim,
                "key_dim": self.key_dim,
                "value_dim": self.value_dim,
                "mlp_dim": self.mlp_dim,
            },
            "state_dict": {k: v.detach().cpu() for k, v in self.state_dict().items()},
        }

    @classmethod
    def from_payload(
        cls, payload: Mapping[str, Any], *, device: str | torch.device | None = None
    ) -> LatticeSourceWriter:
        if payload.get("schema") != SOURCE_WRITER_SCHEMA:
            raise ValueError(f"Unsupported LatticeSourceWriter schema: {payload.get('schema')!r}")
        mod = cls(**dict(payload["config"]))
        mod.load_state_dict(payload["state_dict"], strict=True)
        if device is not None:
            mod = mod.to(torch.device(device))
        return mod

    def save(self, path: str | Path) -> Path:
        return _atomic_save(self.to_payload(), Path(path))

    @classmethod
    def load(
        cls, path_or_payload: str | Path | Mapping[str, Any], *, device: str | torch.device | None = None
    ) -> LatticeSourceWriter:
        payload = (
            torch.load(Path(path_or_payload), map_location="cpu", weights_only=True)
            if isinstance(path_or_payload, (str, Path))
            else path_or_payload
        )
        return cls.from_payload(payload, device=device)


def _discover_optional_kv_editor(
    saved: Mapping[str, Any],
    directory: Path,
    *,
    explicit: PositionMemoryKVEditor | None,
    device: torch.device,
) -> PositionMemoryKVEditor | None:
    if explicit is not None:
        return explicit.to(device).requires_grad_(False).eval()
    inline = saved.get("kv_editor")
    mod: PositionMemoryKVEditor | None = None
    if isinstance(inline, Mapping) and "state_dict" in inline:
        mod = PositionMemoryKVEditor.from_payload(inline, device=device)
    else:
        for fname in KV_EDITOR_FILENAMES:
            sidecar = directory / fname
            if sidecar.is_file():
                mod = PositionMemoryKVEditor.load(sidecar, device=device)
                break
    if mod is not None:
        mod = mod.to(device).requires_grad_(False).eval()
    return mod


def _discover_optional_source_writer(
    saved: Mapping[str, Any],
    directory: Path,
    *,
    explicit: LatticeSourceWriter | None,
    device: torch.device,
) -> LatticeSourceWriter | None:
    if explicit is not None:
        return explicit.to(device).requires_grad_(False).eval()
    inline = saved.get("source_writer")
    mod: LatticeSourceWriter | None = None
    if isinstance(inline, Mapping) and "state_dict" in inline:
        mod = LatticeSourceWriter.from_payload(inline, device=device)
    else:
        for fname in SOURCE_WRITER_FILENAMES:
            sidecar = directory / fname
            if sidecar.is_file():
                mod = LatticeSourceWriter.load(sidecar, device=device)
                break
    if mod is not None:
        mod = mod.to(device).requires_grad_(False).eval()
    return mod


def _discover_optional_control_projector(
    saved: Mapping[str, Any],
    directory: Path,
    *,
    explicit: PositionMemoryControlProjector | None,
    device: torch.device,
) -> PositionMemoryControlProjector | None:
    if explicit is not None:
        return explicit.to(device).requires_grad_(False).eval()
    inline = saved.get("control_projector")
    mod: PositionMemoryControlProjector | None = None
    if isinstance(inline, Mapping) and "state_dict" in inline:
        mod = PositionMemoryControlProjector.from_payload(inline, device=device)
    else:
        for fname in CONTROL_PROJECTOR_FILENAMES:
            sidecar = directory / fname
            if sidecar.is_file():
                mod = PositionMemoryControlProjector.load(sidecar, device=device)
                break
    if mod is not None:
        mod = mod.to(device).requires_grad_(False).eval()
    return mod


def _discover_optional_source_writer(
    saved: Mapping[str, Any],
    directory: Path,
    *,
    explicit: LatticeSourceWriter | None,
    device: torch.device,
) -> LatticeSourceWriter | None:
    if explicit is not None:
        return explicit.to(device).requires_grad_(False).eval()
    inline = saved.get("source_writer")
    mod: LatticeSourceWriter | None = None
    if isinstance(inline, Mapping) and "state_dict" in inline:
        mod = LatticeSourceWriter.from_payload(inline, device=device)
    else:
        for fname in SOURCE_WRITER_FILENAMES:
            sidecar = directory / fname
            if sidecar.is_file():
                mod = LatticeSourceWriter.load(sidecar, device=device)
                break
    if mod is not None:
        mod = mod.to(device).requires_grad_(False).eval()
    return mod


def _write_through_lattice_artifact(lkb: LatticePositionKB, target_path: Path) -> Path | None:
    """Persist a freshly compiled lattice artifact atomically, tolerating read-only dirs."""
    transient_keys = (
        "rebuilt_from_stale_artifact",
        "rebuilt_from_corrupt_artifact",
        "stale_reason",
    )
    saved_transient = {k: lkb.metadata.pop(k) for k in transient_keys if k in lkb.metadata}
    try:
        return lkb.save(target_path)
    except OSError:
        return None
    finally:
        lkb.metadata.update(saved_transient)


def _validate_sqlite_database_identity(saved: dict[str, Any], sqlite_path: Path) -> None:
    """Ensure a sibling SQLite KB matches the checkpoint's ``database_id`` when pinned."""
    saved_db_id = saved.get("database_id")
    if saved_db_id is None:
        return
    live_fp = compute_sqlite_kb_fingerprint(sqlite_path)
    live_db_id = live_fp.get("database_id")
    if live_db_id is not None and str(live_db_id) != str(saved_db_id):
        raise ValueError(
            f"Position memory KB mismatch: checkpoint expects database_id={saved_db_id!r}, "
            f"got {live_db_id!r}"
        )


def _ensure_hindsight_kb_importable() -> None:
    """Ensure `hindsight_kb` is importable from env or sibling checkout."""
    try:
        import hindsight_kb  # noqa: F401
        return
    except ImportError:
        pass
    candidates: list[Path] = []
    env_root = os.environ.get("NATLANG_HINDSIGHT_KB")
    if env_root:
        candidates.append(Path(env_root) / "src")
        candidates.append(Path(env_root))
    repo_root = Path(__file__).resolve().parents[4]
    candidates.append(repo_root.parent / "hindsight-kb" / "src")
    for cand in candidates:
        if (cand / "hindsight_kb").is_dir():
            s = str(cand)
            if s not in sys.path:
                sys.path.insert(0, s)
            return
    raise ImportError(
        "hindsight_kb package is required for --position-memory-dir; install it or set NATLANG_HINDSIGHT_KB"
    )


def _decoder_geometry_from_shared_model(shared_model, *, key_dim: int, value_dim: int):
    """Extract the `PositionReader` geometry namespace and raw layer types from a `SharedStateModel`."""
    port = shared_model.port
    hf = getattr(port, "hf", None)
    hf_cfg = getattr(hf, "config", None) or getattr(port, "config", None)
    if hf_cfg is None:
        raise ValueError("Cannot infer decoder geometry for PositionReader from shared_model")
    hidden_dim = int(getattr(hf_cfg, "hidden_size"))
    # Prefer the actual live FFN projection width (e.g., Lfm2's `block_auto_adjust_ff_dim` can differ
    # from `config.intermediate_size`), falling back to `config.intermediate_size`.
    ff_dim = 0
    if getattr(port, "layers", None):
        layer0 = port.layers[0]
        ff0 = getattr(layer0, "feed_forward", None) or getattr(layer0, "mlp", None)
        proj0 = getattr(ff0, "w3", None) or getattr(ff0, "up_proj", None)
        if proj0 is not None:
            ff_dim = int(proj0.out_features)
    if ff_dim <= 0:
        ff_dim = int(getattr(hf_cfg, "intermediate_size", 0) or 0)
    num_heads = int(getattr(hf_cfg, "num_attention_heads"))
    kv_heads = int(getattr(hf_cfg, "num_key_value_heads", num_heads))
    head_dim = int(getattr(hf_cfg, "head_dim", None) or (hidden_dim // num_heads))
    raw_layer_types = tuple(
        getattr(hf_cfg, "layer_types", None)
        or getattr(port, "layer_types", None)
        or ()
    )
    if not raw_layer_types:
        raw_layer_types = tuple(
            "full_attention" if port.is_attention(i) else "conv"
            for i in range(int(port.num_layers))
        )
    geometry = SimpleNamespace(
        hidden_dim=hidden_dim,
        ff_dim=ff_dim,
        kv_heads=kv_heads,
        head_dim=head_dim,
        key_dim=int(key_dim),
        value_dim=int(value_dim),
    )
    return geometry, raw_layer_types


_ACTIVE_PM_SCOPE: contextvars.ContextVar[str | tuple[str, ...] | None] = contextvars.ContextVar(
    "natlang_position_memory_active_scope", default=None
)
_ACTIVE_PM_DELTAS: contextvars.ContextVar[tuple[LatticePositionKB | SparseLatticeDelta, ...]] = contextvars.ContextVar(
    "natlang_position_memory_active_deltas", default=()
)
_ACTIVE_SPARSE_LEAVES: contextvars.ContextVar[list[tuple[int, torch.Tensor, torch.Tensor]] | None] = (
    contextvars.ContextVar("natlang_position_memory_sparse_leaves", default=None)
)
_ACTIVE_SWAP_MEMORY: contextvars.ContextVar[bool] = contextvars.ContextVar(
    "natlang_position_memory_swap_memory", default=False
)
_ACTIVE_BLANK_MEMORY: contextvars.ContextVar[bool] = contextvars.ContextVar(
    "natlang_position_memory_blank_memory", default=False
)


def _coerce_lattice_overlay(
    item: LatticePositionKB | SparseLatticeDelta | str | Path,
    *,
    device: torch.device | str | None = None,
) -> LatticePositionKB | SparseLatticeDelta:
    """Coerce a delta/layer object or checkpoint path into a live ``SparseLatticeDelta`` or ``LatticePositionKB``."""
    if isinstance(item, SparseLatticeDelta):
        return item.to(device) if device is not None else item
    if isinstance(item, LatticePositionKB):
        return item.to(torch.device(device)) if device is not None else item
    if isinstance(item, (str, Path)):
        p = Path(item)
        if p.is_dir():
            return LatticePositionKB.load(p, device=device)
        payload = torch.load(p, map_location="cpu", weights_only=True)
        schema = payload.get("schema") if isinstance(payload, dict) else None
        if schema == LATTICE_DELTA_SCHEMA:
            return SparseLatticeDelta.from_payload(payload, device=device)
        return LatticePositionKB.from_payload(payload, device=device)
    raise TypeError(f"Unsupported lattice overlay type: {type(item).__name__}")


def _normalize_scope_filter(scope: str | Sequence[str] | None) -> tuple[str, ...] | None:
    """Normalize a per-request or load-time scope filter.

    Returns ``None`` for wildcard / all-scopes (``None``, ``""``, ``"*"``, ``"all"``),
    or a deduplicated tuple of concrete scope strings otherwise.
    """
    if scope is None:
        return None
    if isinstance(scope, str):
        raw = [part.strip() for part in scope.split(",") if part.strip()]
    else:
        raw = [str(part).strip() for part in scope if str(part).strip()]
    if not raw or any(s in ("*", "all") for s in raw):
        return None
    return tuple(dict.fromkeys(raw))


class PositionMemoryRuntime:
    """Thread-safe live Position-Memory + FFN HyperLoRA runtime attached to a native serving engine."""

    def __init__(
        self,
        *,
        reader,
        kb,
        lookup_fn,
        directory: Path,
        checkpoint_path: Path,
        kb_path: Path,
        scope: str,
        top_k: int,
        threshold: float,
        kb_records: int,
        decoder_identity: str | None,
        cache_identity: str,
        embedding_rms: float | None = None,
        memory_token_reader: UncertaintyGatedMemoryTokenReader | None = None,
        kv_editor: PositionMemoryKVEditor | None = None,
        control_projector: PositionMemoryControlProjector | None = None,
        source_writer: LatticeSourceWriter | None = None,
        loaded_scopes: Sequence[str] | None = None,
        scope_to_id: dict[str, int] | None = None,
        lattice_kb: LatticePositionKB | LayeredLatticePositionKB | None = None,
        lattice_kb_path: Path | None = None,
    ) -> None:
        self.reader = reader
        self.kb = kb
        self.lattice_kb = lattice_kb
        self.lattice_kb_path = lattice_kb_path
        self._lookup_fn = lookup_fn
        self.directory = directory
        self.checkpoint_path = checkpoint_path
        self.kb_path = kb_path
        self.scope = scope
        self.loaded_scopes: tuple[str, ...] = tuple(loaded_scopes) if loaded_scopes else (scope,)
        self.scope_to_id: dict[str, int] = dict(scope_to_id) if scope_to_id is not None else {
            s: i for i, s in enumerate(self.loaded_scopes)
        }
        self.top_k = int(top_k)
        self.threshold = float(threshold)
        self.kb_records = int(kb_records)
        self.decoder_identity = decoder_identity
        self._base_cache_identity = str(cache_identity)
        self.embedding_rms = None if embedding_rms is None else float(embedding_rms)
        self.memory_token_reader = memory_token_reader
        self.kv_editor: PositionMemoryKVEditor | None = kv_editor
        self.control_projector: PositionMemoryControlProjector | None = control_projector
        self.source_writer: LatticeSourceWriter | None = source_writer
        self._mtr_uses_saved_rms: bool = False
        if self.memory_token_reader is not None:
            saved_mtr_rms = float(self.memory_token_reader.target_embed_rms.item())
            if self.embedding_rms is not None and saved_mtr_rms < 0.0:
                # Preserve an explicit trained target_embed_rms (e.g. post-final_norm h_final RMS ~1.0);
                # only bind backbone embedding RMS when the reader's target_embed_rms is unset (< 0).
                self.memory_token_reader.set_target_embed_rms(target_rms=self.embedding_rms)
                self._mtr_uses_saved_rms = True
            else:
                self._mtr_uses_saved_rms = saved_mtr_rms >= 0.0
        self._lock = threading.Lock()
        self._total_hits = 0
        self._device_hits_acc: torch.Tensor | None = None
        self._total_tokens = 0
        self._total_queries = 0
        self._total_memory_token_reads = 0
        self._last_hit_mask_local = threading.local()
        self._last_readout_local = threading.local()
        self._attached_deltas: list[tuple[str, LatticePositionKB | SparseLatticeDelta]] = []
        self._layered_view: LayeredLatticePositionKB | None = None
        if self._lookup_fn is None and self.lattice_kb is not None:
            self._lookup_fn = self._lattice_lookup

    @property
    def lattice_active(self) -> bool:
        return self.lattice_kb is not None

    @property
    def key_dim(self) -> int:
        if self.lattice_kb is not None:
            return int(self.lattice_kb.config.key_dim)
        return int(self.reader.address.weight.shape[0])

    @property
    def value_dim(self) -> int:
        if self.lattice_kb is not None:
            return int(self.lattice_kb.config.value_dim)
        raise ValueError("Cannot infer value_dim without an active lattice_kb")

    @staticmethod
    def _overlay_fingerprint(overlay: LatticePositionKB | SparseLatticeDelta) -> str:
        if hasattr(overlay, "state_fingerprint"):
            return str(overlay.state_fingerprint())
        if hasattr(overlay, "fingerprint"):
            return str(overlay.fingerprint())
        return str(id(overlay))

    def active_delta_fingerprints(self) -> list[str]:
        """Return deterministic fingerprints for all active persistent and per-request delta overlays (N2)."""
        with self._lock:
            attached = list(self._attached_deltas)
        fps: list[str] = [f"attached:{name}:{self._overlay_fingerprint(d)}" for name, d in attached]
        req_deltas = _ACTIVE_PM_DELTAS.get()
        for idx, d in enumerate(req_deltas):
            fps.append(f"req:{idx}:{self._overlay_fingerprint(d)}")
        return fps

    def kb_generation_token(self) -> str:
        """Return a deterministic live KB generation/revision token for prefix-cache invalidation (N2)."""
        if self.lattice_kb is not None:
            if hasattr(self.lattice_kb, "kb_generation_token"):
                return str(self.lattice_kb.kb_generation_token())
            return self._overlay_fingerprint(self.lattice_kb)
        return "none"

    def effective_cache_identity(self) -> str:
        """Live prefix-cache identity combining base config, KB generation/revision, deltas, and active injectors (N2)."""
        delta_fps = self.active_delta_fingerprints()
        has_extra = self.kv_editor is not None or self.control_projector is not None
        if self.lattice_kb is None and not delta_fps and not has_extra:
            return self._base_cache_identity
        from ..common.hashing import canonical_json_sha256_hex

        payload: dict[str, Any] = {
            "base_cache_identity": self._base_cache_identity,
            "kb_generation": self.kb_generation_token(),
            "active_deltas": delta_fps,
        }
        if self.kv_editor is not None:
            payload["kv_editor_fingerprint"] = self.kv_editor.fingerprint()
        if self.control_projector is not None:
            payload["control_projector_fingerprint"] = self.control_projector.fingerprint()
        return canonical_json_sha256_hex(payload)

    @property
    def cache_identity(self) -> str:
        return self.effective_cache_identity()

    def _lattice_device(self) -> torch.device | None:
        if self.lattice_kb is not None:
            return self.lattice_kb.device
        return None

    def _rebuild_layered_view_unlocked(self) -> None:
        if self.lattice_kb is None or not self._attached_deltas:
            self._layered_view = None
            return
        if isinstance(self.lattice_kb, LayeredLatticePositionKB):
            base_layers = list(self.lattice_kb.layers)
            base_names = list(self.lattice_kb.layer_names)
        else:
            base_layers = [self.lattice_kb]
            base_names = ["base"]
        extra_names = [n for n, _ in self._attached_deltas]
        extra_layers = [d for _, d in self._attached_deltas]
        self._layered_view = LayeredLatticePositionKB(
            [*base_layers, *extra_layers],
            layer_names=[*base_names, *extra_names],
        )

    def attach_delta(
        self,
        delta: LatticePositionKB | SparseLatticeDelta | str | Path,
        *,
        name: str | None = None,
    ) -> str:
        """Attach a non-mutating sparse delta or overlay lattice on top of the shared base lattice."""
        if self.lattice_kb is None:
            raise RuntimeError("attach_delta requires an active Differentiable Lattice Memory backend")
        overlay = _coerce_lattice_overlay(delta, device=self._lattice_device())
        with self._lock:
            dname = name or f"delta_{len(self._attached_deltas)}"
            self._attached_deltas = [(n, d) for n, d in self._attached_deltas if n != dname]
            self._attached_deltas.append((dname, overlay))
            self._rebuild_layered_view_unlocked()
        return dname

    def detach_delta(self, name: str | None = None) -> bool:
        """Detach a named delta overlay (or the most recently attached delta when ``name is None``)."""
        with self._lock:
            if not self._attached_deltas:
                return False
            if name is None:
                self._attached_deltas.pop()
                self._rebuild_layered_view_unlocked()
                return True
            before = len(self._attached_deltas)
            self._attached_deltas = [(n, d) for n, d in self._attached_deltas if n != name]
            changed = len(self._attached_deltas) != before
            if changed:
                self._rebuild_layered_view_unlocked()
            return changed

    def clear_deltas(self) -> None:
        with self._lock:
            self._attached_deltas.clear()
            self._layered_view = None

    def _active_lattice(self) -> LatticePositionKB | LayeredLatticePositionKB | None:
        if self.lattice_kb is None:
            return None
        with self._lock:
            current = self._layered_view if self._layered_view is not None else self.lattice_kb
        req_deltas = _ACTIVE_PM_DELTAS.get()
        if not req_deltas:
            return current
        if isinstance(current, LayeredLatticePositionKB):
            return current.with_extra_layers(req_deltas)
        return LayeredLatticePositionKB(
            [current, *req_deltas],
            layer_names=["base", *[f"req_delta_{i}" for i in range(len(req_deltas))]],
        )

    @contextmanager
    def scoped(
        self,
        scope: str | Sequence[str] | None = None,
        *,
        deltas: (
            LatticePositionKB
            | SparseLatticeDelta
            | str
            | Path
            | Sequence[LatticePositionKB | SparseLatticeDelta | str | Path]
            | None
        ) = None,
    ):
        """Temporarily bind a per-request Position-Memory scope filter and/or non-mutating lattice delta overlays."""
        norm = _normalize_scope_filter(scope)
        scope_token = _ACTIVE_PM_SCOPE.set(norm)
        delta_token = None
        if deltas is not None:
            if self.lattice_kb is None:
                _ACTIVE_PM_SCOPE.reset(scope_token)
                raise RuntimeError("scoped(..., deltas=...) requires an active Differentiable Lattice Memory backend")
            if isinstance(deltas, (LatticePositionKB, SparseLatticeDelta, str, Path)):
                raw_deltas = [deltas]
            else:
                raw_deltas = list(deltas)
            dev = self._lattice_device()
            coerced = tuple(_coerce_lattice_overlay(d, device=dev) for d in raw_deltas)
            prev = _ACTIVE_PM_DELTAS.get()
            delta_token = _ACTIVE_PM_DELTAS.set((*prev, *coerced))
        try:
            yield
        finally:
            if delta_token is not None:
                _ACTIVE_PM_DELTAS.reset(delta_token)
            _ACTIVE_PM_SCOPE.reset(scope_token)

    @contextmanager
    def collect_sparse_leaves(self):
        """Collect working-set sparse lattice leaves ``(lvl, uniq_idx, v_leaf)`` during Seesaw training."""
        leaves: list[tuple[int, torch.Tensor, torch.Tensor]] = []
        tok = _ACTIVE_SPARSE_LEAVES.set(leaves)
        try:
            yield leaves
        finally:
            _ACTIVE_SPARSE_LEAVES.reset(tok)

    @contextmanager
    def fact_swapped(self, enabled: bool = True):
        """Temporarily permute retrieved memory slots/values across positions for counterfactual fact-swap gating."""
        tok = _ACTIVE_SWAP_MEMORY.set(bool(enabled))
        try:
            yield
        finally:
            _ACTIVE_SWAP_MEMORY.reset(tok)

    @contextmanager
    def blank_memory(self, enabled: bool = True):
        """Temporarily return exact ``0 -> 0`` blank memory readouts for empty-call calibration."""
        tok = _ACTIVE_BLANK_MEMORY.set(bool(enabled))
        try:
            yield
        finally:
            _ACTIVE_BLANK_MEMORY.reset(tok)

    @classmethod
    def from_dir(
        cls,
        path: str | Path,
        shared_model,
        *,
        device: str | torch.device | None = None,
        scope: str | None = None,
        top_k: int | None = None,
        threshold: float | None = None,
        index: str | None = None,
        resident_max_bytes: int = 2 * 1024**3,
        expected_checkpoint_sha256: str | None = None,
        strict_identity: bool = False,
        memory_token_reader: UncertaintyGatedMemoryTokenReader | None = None,
        kv_editor: PositionMemoryKVEditor | None = None,
        control_projector: PositionMemoryControlProjector | None = None,
        source_writer: LatticeSourceWriter | None = None,
        lattice_backend: bool = True,
        lattice_kb_path: str | Path | None = None,
        lattice_config: LatticeConfig | None = None,
    ) -> "PositionMemoryRuntime":
        """Load an exported position-memory directory (or `position-memory.pt`) onto `shared_model`.

        ``LatticePositionKB`` is the sole live serving backend; SQLite is supported strictly as an
        optional source-of-truth ingest format (auto-compiled & written through via ``ingest_sqlite_kb``):
        - If a precompiled lattice artifact (`lattice_kb.pt` / `lattice-kb.pt`) exists and is fresh
          relative to any sibling live SQLite KB, loads it safely (``weights_only=True``).
        - If no lattice artifact exists yet or the on-disk artifact is stale/corrupt relative to
          SQLite, automatically compiles/refreshes the lattice index from the live SQLite KB.
        - If neither artifact nor SQLite KB exists, initializes cleanly with an empty ``0 -> 0``
          abstaining lattice state.
        """
        del index, resident_max_bytes
        if lattice_backend is False:
            raise ValueError(
                "Legacy SQLite resident-bank serving (lattice_backend=False) has been removed; "
                "PositionMemoryRuntime serves exclusively through LatticePositionKB "
                "(SQLite files are auto-ingested into LatticePositionKB via ingest_sqlite_kb)."
            )

        _ensure_hindsight_kb_importable()
        from hindsight_kb.models.position_reader import (
            PositionReader,
            _ffn_lora_kwargs_from_saved,
            _verifier_kwargs_from_saved,
        )
        from ..common.hashing import canonical_json_sha256_hex

        try:
            from hindsight_kb.models.position_reader import _fwem_kwargs_from_saved
        except ImportError:
            def _fwem_kwargs_from_saved(_saved: dict) -> dict:
                return {}

        resolved = Path(path).resolve(strict=True)
        if resolved.is_dir():
            ckpt_path = resolved / "position-memory.pt"
            directory = resolved
        else:
            ckpt_path = resolved
            directory = resolved.parent
        if not ckpt_path.is_file():
            raise FileNotFoundError(f"position-memory.pt not found at {ckpt_path}")

        saved = torch.load(ckpt_path, map_location="cpu", weights_only=True)
        if not isinstance(saved, dict) or "reader" not in saved:
            raise ValueError(f"{ckpt_path} is not a valid position-memory.pt export")

        saved_identity = saved.get("decoder_identity")
        if strict_identity and expected_checkpoint_sha256:
            if not saved_identity or expected_checkpoint_sha256 not in str(saved_identity):
                raise ValueError(
                    f"Position memory decoder_identity {saved_identity!r} does not match "
                    f"checkpoint SHA-256 {expected_checkpoint_sha256!r}"
                )

        # Infer key_dim / value_dim directly from the saved reader weights.
        reader_sd = saved["reader"]
        key_dim = int(reader_sd["address.weight"].shape[0])
        value_dim = None
        for k, v in reader_sd.items():
            if k.startswith("residual.") and k.endswith(".weight"):
                value_dim = int(v.shape[1])
                break
            if k.startswith("kv.") and k.endswith(".weight"):
                value_dim = int(v.shape[1])
                break
        if value_dim is None:
            raise ValueError(f"Could not infer value_dim from {ckpt_path} reader state_dict")

        if lattice_kb_path is not None:
            found_lattice_path: Path | None = Path(lattice_kb_path).resolve(strict=True)
        else:
            found_lattice_path = discover_lattice_artifact(directory, saved_meta=saved)

        geometry, raw_layer_types = _decoder_geometry_from_shared_model(
            shared_model, key_dim=key_dim, value_dim=value_dim
        )
        reader = PositionReader(
            geometry,
            raw_layer_types,
            query_layer=int(saved["query_layer"]),
            sliding=bool(saved.get("sliding", False)),
            pre_address_norm=bool(saved.get("pre_address_norm", False)),
            **_verifier_kwargs_from_saved(saved),
            **_ffn_lora_kwargs_from_saved(saved),
            **_fwem_kwargs_from_saved(saved),
        )
        reader.load_state_dict(reader_sd, strict=True)
        embed_weight = getattr(shared_model.port, "embedding_weight", None)
        target_device = torch.device(device) if device is not None else embed_weight.device
        reader = reader.to(target_device).requires_grad_(False).eval()
        embed_rms = compute_embedding_rms_norm(embed_weight) if embed_weight is not None else None

        # Locate any sibling live SQLite KB (optional lossless source-of-truth ingest log).
        sibling_sqlite_path: Path | None = None
        kb_name = saved.get("kb") or "kb.sqlite"
        cand_primary = (directory / kb_name).resolve()
        if cand_primary.is_file():
            sibling_sqlite_path = cand_primary
        else:
            for cand_name in ("knowledge-best.sqlite", "kb.sqlite"):
                cand = directory / cand_name
                if cand.is_file():
                    sibling_sqlite_path = cand.resolve()
                    break

        eff_top_k = int(saved.get("top_k", 4)) if top_k is None else int(top_k)
        eff_threshold = float(saved.get("threshold", 0.0)) if threshold is None else float(threshold)
        eff_lattice_cfg = lattice_config

        if found_lattice_path is not None:
            eff_kb_path = found_lattice_path
            try:
                lkb = LatticePositionKB.load(found_lattice_path, device=target_device)
            except Exception:
                if sibling_sqlite_path is None:
                    raise
                _validate_sqlite_database_identity(saved, sibling_sqlite_path)
                lkb = ingest_sqlite_kb(
                    sibling_sqlite_path,
                    key_dim=key_dim,
                    value_dim=value_dim,
                    scopes=scope,
                    config=eff_lattice_cfg,
                    device="cpu",
                ).to(target_device)
                written = _write_through_lattice_artifact(lkb, found_lattice_path)
                lkb.metadata["rebuilt_from_corrupt_artifact"] = True
                eff_kb_path = written or sibling_sqlite_path
            else:
                if sibling_sqlite_path is not None:
                    _validate_sqlite_database_identity(saved, sibling_sqlite_path)
                    stale, stale_reason = is_lattice_stale_for_sqlite(
                        lkb, sibling_sqlite_path, scopes=scope
                    )
                    if stale:
                        lkb = ingest_sqlite_kb(
                            sibling_sqlite_path,
                            key_dim=key_dim,
                            value_dim=value_dim,
                            scopes=scope,
                            config=eff_lattice_cfg,
                            device="cpu",
                        ).to(target_device)
                        written = _write_through_lattice_artifact(lkb, found_lattice_path)
                        lkb.metadata["rebuilt_from_stale_artifact"] = True
                        lkb.metadata["stale_reason"] = stale_reason
                        eff_kb_path = written or sibling_sqlite_path
                else:
                    saved_db_id = saved.get("database_id")
                    saved_gen = saved.get("generation")
                    art_db_id = lkb.metadata.get("database_id")
                    art_gen = lkb.metadata.get("generation")
                    if (
                        saved_db_id is not None
                        and saved_gen is not None
                        and art_db_id is not None
                        and art_gen is not None
                        and (art_db_id, art_gen) != (saved_db_id, saved_gen)
                    ):
                        raise ValueError(
                            f"Stale lattice artifact mismatch: checkpoint expects {(saved_db_id, saved_gen)!r}, "
                            f"got {(art_db_id, art_gen)!r}"
                        )
        elif sibling_sqlite_path is not None:
            _validate_sqlite_database_identity(saved, sibling_sqlite_path)
            lkb = ingest_sqlite_kb(
                sibling_sqlite_path,
                key_dim=key_dim,
                value_dim=value_dim,
                scopes=scope,
                config=eff_lattice_cfg,
                device="cpu",
            ).to(target_device)
            target_artifact = directory / LATTICE_KB_FILENAMES[0]
            written = _write_through_lattice_artifact(lkb, target_artifact)
            eff_kb_path = written or sibling_sqlite_path
        else:
            explicit_store = (
                saved.get("kb") or saved.get("lattice_kb") or saved.get("lattice_memory")
            )
            if explicit_store:
                raise FileNotFoundError(
                    f"Position memory KB file not found at {directory / str(explicit_store)} "
                    f"(checkpoint explicitly references {explicit_store!r})"
                )
            empty_cfg = eff_lattice_cfg or LatticeConfig(key_dim=key_dim, value_dim=value_dim)
            empty_scopes = _normalize_scope_filter(scope) or ("default",)
            lkb = LatticePositionKB(empty_cfg, scopes=empty_scopes, device=target_device)
            eff_kb_path = directory / LATTICE_KB_FILENAMES[0]

        lkb = lkb.to(target_device).requires_grad_(False).eval()
        if lkb.config.key_dim != key_dim or lkb.config.value_dim != value_dim:
            raise ValueError(
                f"Lattice KB dims ({lkb.config.key_dim}, {lkb.config.value_dim}) "
                f"do not match PositionReader dims ({key_dim}, {value_dim})"
            )

        req_scopes = _normalize_scope_filter(scope)
        if req_scopes is None:
            selected_scopes = tuple(lkb.scopes)
            chosen_scope = selected_scopes[0] if len(selected_scopes) == 1 else "*"
        else:
            selected_scopes = tuple(req_scopes)
            chosen_scope = selected_scopes[0] if len(selected_scopes) == 1 else ",".join(selected_scopes)

        mtr = memory_token_reader
        if mtr is None:
            inline_mtr = saved.get("memory_token_reader")
            sidecar_mtr = directory / MEMORY_TOKEN_READER_FILENAME
            if isinstance(inline_mtr, dict) and "state_dict" in inline_mtr:
                mtr = load_memory_token_reader(inline_mtr, device=target_device)
            elif sidecar_mtr.is_file():
                mtr = load_memory_token_reader(sidecar_mtr, device=target_device)
        if mtr is not None:
            mtr = mtr.to(target_device).requires_grad_(False).eval()
            if embed_rms is not None and float(mtr.target_embed_rms.item()) < 0.0:
                mtr.set_target_embed_rms(target_rms=embed_rms)

        resolved_kv_editor = _discover_optional_kv_editor(
            saved, directory, explicit=kv_editor, device=target_device
        )
        resolved_control_proj = _discover_optional_control_projector(
            saved, directory, explicit=control_projector, device=target_device
        )
        resolved_source_writer = _discover_optional_source_writer(
            saved, directory, explicit=source_writer, device=target_device
        )

        cache_identity_fields: dict[str, Any] = {
            "backend": "lattice",
            "checkpoint_path": str(ckpt_path),
            "lattice_kb_path": str(eff_kb_path),
            "lattice_router_fingerprint": lkb.router_fingerprint(),
            "lattice_kb_generation": lkb.kb_generation_token(),
            "source_sqlite_fingerprint": lkb.metadata.get("source_sqlite_fingerprint"),
            "scope": chosen_scope,
            "loaded_scopes": list(selected_scopes),
            "top_k": eff_top_k,
            "threshold": eff_threshold,
            "ffn_lora_rank": int(getattr(reader, "ffn_lora_rank", 0)),
            "embed_rms_target": getattr(reader, "embed_rms_target", None),
        }
        if mtr is not None:
            cache_identity_fields["memory_token_reader_active"] = True
        if resolved_kv_editor is not None:
            cache_identity_fields["kv_editor_fingerprint"] = resolved_kv_editor.fingerprint()
        if resolved_control_proj is not None:
            cache_identity_fields["control_projector_fingerprint"] = resolved_control_proj.fingerprint()
        cache_identity = canonical_json_sha256_hex(cache_identity_fields)

        runtime = cls(
            reader=reader,
            kb=None,
            lookup_fn=None,
            directory=directory,
            checkpoint_path=ckpt_path,
            kb_path=eff_kb_path,
            scope=chosen_scope,
            top_k=eff_top_k,
            threshold=eff_threshold,
            kb_records=int(lkb.num_records),
            decoder_identity=saved_identity,
            cache_identity=cache_identity,
            embedding_rms=embed_rms,
            memory_token_reader=mtr,
            kv_editor=resolved_kv_editor,
            control_projector=resolved_control_proj,
            source_writer=resolved_source_writer,
            loaded_scopes=selected_scopes,
            scope_to_id=dict(lkb.scope_to_id),
            lattice_kb=lkb,
            lattice_kb_path=eff_kb_path,
        )
        runtime._lookup_fn = runtime._lattice_lookup
        return runtime

    from_directory = from_dir

    def _flush_device_hits_locked(self) -> None:
        if self._device_hits_acc is not None:
            self._total_hits += int(self._device_hits_acc.item())
            self._device_hits_acc = None

    def _record_hits(self, hit_mask: torch.Tensor) -> None:
        mask_bool = hit_mask.detach().bool()
        self._last_hit_mask_local.mask = mask_bool
        n_tokens = int(mask_bool.numel())
        hit_sum = mask_bool.sum(dtype=torch.int64)
        with self._lock:
            if self._device_hits_acc is None:
                self._device_hits_acc = hit_sum
            elif self._device_hits_acc.device == hit_sum.device:
                self._device_hits_acc = self._device_hits_acc + hit_sum
            else:
                self._flush_device_hits_locked()
                self._device_hits_acc = hit_sum
            self._total_tokens += n_tokens
            self._total_queries += 1

    def _lattice_lookup(
        self,
        query: torch.Tensor,
        *,
        hidden: torch.Tensor | None = None,
        reader=None,
        scope: str | Sequence[str] | None = None,
        uncertainty: torch.Tensor | None = None,
        force_max_tier: int | None = None,
    ) -> torch.Tensor:
        """One-shot multi-path lookup over Shared Graded Lattice Memory (v4.5).

        Caches the full ``LatticeReadout`` (shallow/deep split + cumulative value + rich
        ``K = L + P`` or ``Q * (L + P)`` slots) on thread-local state for all 4 injection channels.
        """
        del hidden, reader, uncertainty, force_max_tier
        active_kb = self._active_lattice()
        if active_kb is None:
            raise RuntimeError("Lattice lookup invoked without an attached lattice_kb")

        if _ACTIVE_BLANK_MEMORY.get():
            readout = _empty_readout(
                query,
                active_kb.config.value_dim,
                num_levels=len(active_kb.config.dyadic_depths),
                num_paths=active_kb.config.num_paths,
            )
            self._last_readout_local.readout = readout
            self._record_hits(readout.hit_mask)
            return readout.deep_value

        sparse_leaves = _ACTIVE_SPARSE_LEAVES.get()
        eff_query = query
        if _ACTIVE_SWAP_MEMORY.get():
            # Deterministic fact-swap counterfactual: reverse & roll query vectors across positions (or negate for T==1).
            if eff_query.ndim >= 2 and eff_query.shape[-2] > 1:
                eff_query = torch.roll(eff_query.flip(dims=[-2]), shifts=1, dims=-2)
            else:
                eff_query = -eff_query

        if getattr(active_kb, "query_projector", None) is not None and hasattr(active_kb, "read_multi_query"):
            readout = active_kb.read_multi_query(eff_query, scope=scope, sparse_leaves=sparse_leaves)
        else:
            readout = active_kb.read(eff_query, scope=scope, sparse_leaves=sparse_leaves)
        self._last_readout_local.readout = readout
        self._record_hits(readout.hit_mask)
        return readout.deep_value

    def last_lattice_readout(self) -> LatticeReadout | None:
        return getattr(self._last_readout_local, "readout", None)

    def last_shallow_value(self) -> torch.Tensor | None:
        ro = self.last_lattice_readout()
        return None if ro is None else ro.shallow_value

    def last_deep_value(self) -> torch.Tensor | None:
        ro = self.last_lattice_readout()
        return None if ro is None else ro.deep_value

    def ffn_hyperlora_value(self, retrieved: torch.Tensor) -> torch.Tensor:
        """Select the value routed to ``PositionMemoryFFNHyperLoRA`` (N7).

        Feeds the **full cumulative multi-scale value** (``deep_value`` / ``combined_value``,
        matching the full retrieved value norm on which ``PositionMemoryFFNHyperLoRA`` was trained)
        instead of a shallow-only shard that loses ~90% of norm at scale. Scale-separated features
        remain accessible via ``last_shallow_value()``, ``last_deep_value()``, and ``lookup_split()``.
        """
        if self.lattice_kb is None:
            return retrieved
        ro = self.last_lattice_readout()
        if ro is not None and ro.deep_value.shape == retrieved.shape:
            return ro.deep_value.to(device=retrieved.device, dtype=retrieved.dtype)
        return retrieved

    def lookup(
        self,
        query: torch.Tensor,
        *,
        hidden: torch.Tensor | None = None,
        scope: str | Sequence[str] | None = None,
        uncertainty: torch.Tensor | None = None,
        force_max_tier: int | None = None,
        return_readout: bool = False,
    ) -> tuple[torch.Tensor, torch.Tensor] | tuple[torch.Tensor, torch.Tensor, LatticeReadout | None]:
        """Run live per-token KB retrieval and return ``(retrieved_values, hit_mask_bool)``."""
        self._last_hit_mask_local.mask = None
        self._last_readout_local.readout = None
        eff_scope = scope if scope is not None else _ACTIVE_PM_SCOPE.get()
        if self.lattice_kb is not None and self._lookup_fn == self._lattice_lookup:
            retrieved = self._lattice_lookup(
                query,
                hidden=hidden,
                reader=self.reader,
                scope=eff_scope,
                uncertainty=uncertainty,
                force_max_tier=force_max_tier,
            )
        elif getattr(self._lookup_fn, "accepts_context", False):
            retrieved = self._lookup_fn(query, hidden=hidden, reader=self.reader)
        else:
            retrieved = self._lookup_fn(query)
        mask = getattr(self._last_hit_mask_local, "mask", None)
        if mask is None:
            mask = torch.zeros(
                query.shape[:-1], dtype=torch.bool, device=query.device
            )
        else:
            mask = mask.reshape(*query.shape[:-1])
        if return_readout:
            return retrieved, mask, self.last_lattice_readout()
        return retrieved, mask

    def lookup_split(
        self,
        query: torch.Tensor,
        *,
        hidden: torch.Tensor | None = None,
        scope: str | Sequence[str] | None = None,
        uncertainty: torch.Tensor | None = None,
        force_max_tier: int | None = None,
    ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, LatticeReadout | None]:
        """Return ``(shallow_for_hyperlora, deep_for_residual, hit_mask, readout)``."""
        retrieved, mask, readout = self.lookup(
            query,
            hidden=hidden,
            scope=scope,
            uncertainty=uncertainty,
            force_max_tier=force_max_tier,
            return_readout=True,
        )
        if readout is not None:
            return readout.shallow_value, readout.deep_value, mask, readout
        return retrieved, retrieved, mask, None

    @property
    def query_layer(self) -> int:
        return int(self.reader.query_layer)

    @property
    def ffn_lora_rank(self) -> int:
        return int(getattr(self.reader, "ffn_lora_rank", 0))

    @property
    def ffn_lora_active(self) -> bool:
        return bool(getattr(self.reader, "has_ffn_hyperlora", False) and self.ffn_lora_rank > 0)

    @property
    def memory_token_reader_active(self) -> bool:
        return self.memory_token_reader is not None

    @property
    def kv_editor_active(self) -> bool:
        return self.kv_editor is not None

    @property
    def kv_prefix_tokens(self) -> int:
        return int(self.kv_editor.num_kv_prefix_tokens) if self.kv_editor is not None else 0

    @property
    def control_projector_active(self) -> bool:
        return self.control_projector is not None

    @property
    def source_writer_active(self) -> bool:
        return self.source_writer is not None

    def attach_kv_editor(self, kv_editor: PositionMemoryKVEditor | None) -> None:
        self.kv_editor = kv_editor

    def attach_control_projector(self, control_projector: PositionMemoryControlProjector | None) -> None:
        self.control_projector = control_projector

    def attach_source_writer(self, source_writer: LatticeSourceWriter | None) -> None:
        self.source_writer = source_writer

    @torch.no_grad()
    def encode_sources(self, hidden: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        """Encode query-layer hidden states ``(..., hidden_dim)`` into lattice ``(keys, values)`` via ``source_writer``."""
        if self.source_writer is None:
            raise RuntimeError("PositionMemoryRuntime has no loaded source_writer (source_writer.pt)")
        dev = self.source_writer.fc1.weight.device
        return self.source_writer(hidden.to(device=dev))

    @torch.no_grad()
    def ingest_source_hiddens(
        self,
        hidden_by_scope: Mapping[str, Sequence[torch.Tensor] | torch.Tensor],
        *,
        stride: int = 1,
        rebuild_two_pass: bool = False,
        coarse_levels: int | None = None,
    ) -> int:
        """Online/new-source ingestion using the distilled ``LatticeSourceWriter`` into the live ``LatticePositionKB``."""
        if self.source_writer is None:
            raise RuntimeError("ingest_source_hiddens requires a loaded source_writer (source_writer.pt)")
        if not isinstance(self.lattice_kb, LatticePositionKB):
            raise RuntimeError("ingest_source_hiddens requires a writable LatticePositionKB")
        step = max(1, int(stride))
        batches_by_scope: dict[str, list[tuple[torch.Tensor, torch.Tensor]]] = {}
        written = 0
        for raw_sc, items in hidden_by_scope.items():
            sc = str(raw_sc).strip() or "default"
            seq_list = [items] if isinstance(items, torch.Tensor) else list(items)
            for h_src in seq_list:
                if h_src.ndim == 3:
                    h_src = h_src.reshape(-1, h_src.shape[-1])
                if h_src.shape[0] == 0:
                    continue
                h_sub = h_src[::step]
                if h_sub.shape[0] == 0:
                    h_sub = h_src[:1]
                k_sub, v_sub = self.encode_sources(h_sub)
                batches_by_scope.setdefault(sc, []).append((k_sub.detach(), v_sub.detach()))
                written += int(k_sub.shape[0])
        if not batches_by_scope:
            return 0
        if rebuild_two_pass:
            written = self.lattice_kb.write_two_pass_scoped(
                batches_by_scope,
                coarse_levels=coarse_levels,
                clear_first=True,
                track_raw_log=True,
            )
        else:
            for sc, kv_list in batches_by_scope.items():
                ks = torch.cat([k for k, _ in kv_list], dim=0)
                vs = torch.cat([v for _, v in kv_list], dim=0)
                self.lattice_kb.append_kv(ks, vs, scopes=sc)
        self.loaded_scopes = tuple(self.lattice_kb.scopes)
        self.scope_to_id = dict(self.lattice_kb.scope_to_id)
        self.kb_records = int(self.lattice_kb.num_records)
        return written

    def rich_slots_for_lookup(
        self,
        retrieved: torch.Tensor,
        hit_mask: torch.Tensor | None = None,
        *,
        readout: LatticeReadout | None = None,
    ) -> tuple[torch.Tensor, torch.Tensor]:
        """Return ``(slots [..., K, value_dim], scores [..., K])`` from the latest rich lattice readout (or 1-slot fallback)."""
        ro = readout if readout is not None else self.last_lattice_readout()
        if ro is not None and tuple(ro.values.shape) == tuple(retrieved.shape):
            slots, scores = ro.rich_slots()
            return slots.to(device=retrieved.device, dtype=retrieved.dtype), scores.to(
                device=retrieved.device, dtype=torch.float32
            )
        slots = retrieved.unsqueeze(-2)
        if hit_mask is not None:
            scores = hit_mask.to(device=retrieved.device, dtype=torch.float32).reshape(*retrieved.shape[:-1], 1)
        else:
            scores = (retrieved.detach().abs().amax(dim=-1, keepdim=True) > 0.0).float()
        return slots, scores

    def compute_kv_edits(
        self,
        hidden: torch.Tensor,
        *,
        retrieved: torch.Tensor,
        hit_mask: torch.Tensor | None = None,
        readout: LatticeReadout | None = None,
        layers: Sequence[int] | None = None,
    ) -> KVEditorOutput | None:
        """Compute rich ``K = L + P`` KV-cache edits + optional direct KB KV prefix entries when ``kv_editor`` is attached."""
        if self.kv_editor is None:
            return None
        slots, scores = self.rich_slots_for_lookup(retrieved, hit_mask, readout=readout)
        return self.kv_editor(slots, scores, hidden, layers=layers)

    def compute_control_vectors(
        self,
        hidden: torch.Tensor,
        *,
        retrieved: torch.Tensor,
        hit_mask: torch.Tensor | None = None,
        readout: LatticeReadout | None = None,
        layers: Sequence[int] | None = None,
    ) -> dict[int, torch.Tensor] | None:
        """Compute full-lattice ``K = L + P`` per-layer steering/control vectors when ``control_projector`` is attached."""
        if self.control_projector is None:
            return None
        slots, scores = self.rich_slots_for_lookup(retrieved, hit_mask, readout=readout)
        return self.control_projector(slots, scores, hidden, layers=layers)

    def match_memory_rms(
        self,
        memory: torch.Tensor,
        *,
        embedding_weight: torch.Tensor | None = None,
    ) -> torch.Tensor:
        """Match any injected memory vector/token to the attached backbone's embedding RMS norm."""
        if embedding_weight is not None:
            return match_embedding_rms_norm(memory, embedding_weight=embedding_weight)
        if self.embedding_rms is not None:
            return match_embedding_rms_norm(memory, target_rms=self.embedding_rms)
        return memory

    def maybe_read_memory_token(
        self,
        hidden: torch.Tensor,
        *,
        state: MemoryReadSessionState | None = None,
        token_id: int | None = None,
        force_read: bool = False,
        scope: str | Sequence[str] | None = None,
    ) -> tuple[bool, torch.Tensor | None, float]:
        """Run uncertainty-gated sparse KB memory-token reading when active.

        Returns ``(did_read, memory_token_or_None, gate_score_float)``.
        Passes ``hidden=None`` into KB lookup so post-``final_norm`` layer-24 ``h_final`` is
        never fed into a layer-11 ``MatchVerifier`` (exact 4-engine parity with SGLang, llama.cpp,
        and ``train_fwem_memory_token_reader.py``).
        """
        if self.memory_token_reader is None:
            return False, None, 0.0

        fwem_unc = self.memory_token_reader.gate_score(hidden) if self.lattice_kb is not None else None

        def _mtr_lookup(q: torch.Tensor, *, hidden: torch.Tensor | None = None):
            if self.lattice_kb is not None:
                return self.lookup(q, hidden=None, scope=scope, uncertainty=fwem_unc)
            return self.lookup(q, hidden=None, scope=scope)

        eff_target_rms = None if self._mtr_uses_saved_rms else self.embedding_rms
        out = self.memory_token_reader(
            hidden,
            _mtr_lookup,
            state=state,
            token_id=token_id,
            target_rms=eff_target_rms,
            force_read=force_read,
        )
        # Coalesce triggered + hit_mask + gate_score into one host transfer (instead of 4 separate CUDA syncs).
        did_read_f = (out["triggered"].detach().any() & out["hit_mask"].detach().any()).float()
        score_f = out["gate_score"].detach().float().mean()
        did_read_val, score_val = torch.stack((did_read_f, score_f)).tolist()
        score = float(score_val)
        if did_read_val <= 0.0:
            return False, None, score
        with self._lock:
            self._total_memory_token_reads += 1
        return True, out["memory_token"], score

    def step_with_memory_reads(
        self,
        shared_model,
        hidden_last: torch.Tensor,
        cache,
        *,
        state: MemoryReadSessionState | None = None,
        token_id: int | None = None,
        max_reads: int | None = None,
        force_read: bool = False,
        scope: str | Sequence[str] | None = None,
        burst_per_token: bool = False,
    ) -> tuple[torch.Tensor, Any, int]:
        """Perform mid-generation post-``final_norm`` additive residual memory-token reads before ``lm_head``.

        Aligned across all 4 engines (Python native, SGLang, llama.cpp, and ``train_fwem_memory_token_reader.py``):
        defaults to at most 1 read per decode step (``burst_per_token=False``), tracking ``consecutive_reads``
        across decode tokens and only burning budget when ``hit_mask`` is True. Pass ``burst_per_token=True``
        to opt into multi-read bursts within a single token. Resets ``consecutive_reads`` via
        ``state.record_text_token()`` on non-read decode steps.
        """
        if self.memory_token_reader is None:
            return hidden_last, cache, 0

        session = state if state is not None else MemoryReadSessionState()
        if burst_per_token:
            limit = (
                min(int(max_reads), self.memory_token_reader.max_consecutive_reads)
                if max_reads is not None
                else self.memory_token_reader.max_consecutive_reads
            )
        else:
            limit = 0 if (max_reads is not None and int(max_reads) <= 0) else 1
        h_curr = hidden_last
        reads = 0
        for step_idx in range(limit):
            did_read, mem_token, _ = self.maybe_read_memory_token(
                h_curr,
                state=session,
                token_id=token_id if step_idx == 0 else None,
                force_read=force_read and step_idx == 0,
                scope=scope,
            )
            if not did_read or mem_token is None:
                break
            h_curr = h_curr + mem_token.reshape_as(h_curr).to(
                device=h_curr.device, dtype=h_curr.dtype
            )
            reads += 1
        if reads == 0:
            session.record_text_token()
        return h_curr, cache, reads

    def health_payload(self) -> dict[str, Any]:
        with self._lock:
            self._flush_device_hits_locked()
            hits = int(self._total_hits)
            tokens = int(self._total_tokens)
            queries = int(self._total_queries)
            mem_reads = int(self._total_memory_token_reads)
        ffn_metrics = (
            self.reader.ffn_lora_metrics()
            if hasattr(self.reader, "ffn_lora_metrics")
            else {"ffn_lora_norm": 0.0, "ffn_lora_gate_scale": 0.0}
        )
        kv_metrics = (
            self.kv_editor.metrics()
            if self.kv_editor is not None
            else {"kv_editor_gate_scale": 0.0, "kv_editor_delta_norm": 0.0, "kv_editor_prefix_norm": 0.0}
        )
        ctrl_metrics = (
            self.control_projector.metrics()
            if self.control_projector is not None
            else {"control_projector_gate_scale": 0.0, "control_projector_norm": 0.0}
        )
        payload: dict[str, Any] = {
            "position_memory_active": True,
            "backend": "lattice",
            "lattice_memory_active": self.lattice_kb is not None,
            "position_memory_dir": str(self.directory),
            "position_memory_hits": hits,
            "position_memory_tokens": tokens,
            "position_memory_queries": queries,
            "position_memory_hit_rate": (hits / tokens) if tokens > 0 else 0.0,
            "ffn_lora_active": self.ffn_lora_active,
            "ffn_lora_rank": self.ffn_lora_rank,
            "ffn_lora_gate_scale": float(ffn_metrics.get("ffn_lora_gate_scale", 0.0)),
            "ffn_lora_norm": float(ffn_metrics.get("ffn_lora_norm", 0.0)),
            "kv_editor_active": self.kv_editor_active,
            "kv_prefix_tokens": self.kv_prefix_tokens,
            "kv_editor_gate_scale": float(kv_metrics.get("kv_editor_gate_scale", 0.0)),
            "kv_editor_delta_norm": float(kv_metrics.get("kv_editor_delta_norm", 0.0)),
            "kv_editor_prefix_norm": float(kv_metrics.get("kv_editor_prefix_norm", 0.0)),
            "control_projector_active": self.control_projector_active,
            "control_projector_gate_scale": float(ctrl_metrics.get("control_projector_gate_scale", 0.0)),
            "control_projector_norm": float(ctrl_metrics.get("control_projector_norm", 0.0)),
            "source_writer_active": self.source_writer_active,
            "memory_token_reader_active": self.memory_token_reader_active,
            "memory_token_reads": mem_reads,
            "embedding_rms": self.embedding_rms,
            "embed_rms_target": getattr(self.reader, "embed_rms_target", None),
            "query_layer": self.query_layer,
            "scope": self.scope,
            "loaded_scopes": list(self.loaded_scopes),
            "top_k": self.top_k,
            "threshold": self.threshold,
            "kb_records": self.kb_records,
            "decoder_identity": self.decoder_identity,
        }
        if self.lattice_kb is not None:
            active_lkb = self._active_lattice()
            ltel = active_lkb.telemetry() if active_lkb is not None else self.lattice_kb.telemetry()
            with self._lock:
                attached_names = [n for n, _ in self._attached_deltas]
            ltel["attached_deltas"] = attached_names
            ltel["attached_delta_count"] = len(attached_names)
            payload["lattice_memory"] = ltel
            payload["lattice_schema"] = str(ltel.get("schema", "shared_graded_lattice_v4"))
            payload["lattice_num_queries"] = int(ltel.get("num_queries", 1))
            payload["active_slots"] = int(ltel.get("active_slots", 0))
            payload["total_slots"] = int(ltel.get("total_slots", 0))
            payload["miss_abstention_rate"] = float(ltel.get("miss_abstention_rate", 0.0))
        return payload

    def close(self) -> None:
        if isinstance(self.lattice_kb, LatticePositionKB):
            for tbl in getattr(self.lattice_kb.bank, "_mmap_tables", {}).values():
                try:
                    tbl.flush()
                except Exception:
                    pass
            for sb in getattr(self.lattice_kb, "_scope_banks", {}).values():
                for tbl in getattr(sb, "_mmap_tables", {}).values():
                    try:
                        tbl.flush()
                    except Exception:
                        pass
        if self.kb is not None:
            self.kb.close()
            self.kb = None
