"""NativeQueryProjector: zero-extra-backbone 128-d query projector tapping LFM3-1.7B hidden states.

Projects LFM3's tapped hidden states (~25%, ~60%, ~85% depth + final norm) directly into 000000002's normalized
128-d Hindsight-KB query space so online call-time HKB retrieval needs ZERO separate 0.6B PPLX query model in VRAM.
Distilled directly from 000000002's 45k-step ``query_Q.pt`` (``distill_native_query_projector``).
"""
from __future__ import annotations

import torch
from torch import nn
import torch.nn.functional as F


@torch.no_grad()
def call_query_block(engine, text):
    """Ephemeral policy features of the actual lookup query; never archive live argument text in TensorStore."""
    from ..model.shared_state import native_step
    from ..model.state_block import NativeStateBlock

    from ..serve.segment_tokens import tokenize_ids
    ids = tokenize_ids(engine.tokenizer, text, split_special_tokens=True)
    if not ids:
        raise ValueError('empty native retrieval query')
    capture = getattr(engine, 'compiler_query_block', None)
    if callable(capture) and getattr(engine, 'sglang_url', None):
        return capture(ids[:engine.context])

    def encode():
        tokens = torch.tensor([ids[:engine.context]], device=engine.device)
        result = native_step(engine.shared_model, tokens)
        return NativeStateBlock(text='', **engine.native_identity,
                                **{k: result[k] for k in ('token_ids', 'positions', 'embeddings', 'layers')})

    return engine._native_run(encode, adapters=[])


class NativeQueryProjector(nn.Module):
    """3-tap FP32 SwiGLU projector mapping pooled LFM3 taps -> normalized 128-d HKB query vector."""

    def __init__(
        self,
        tap_dims: tuple[int, ...],
        *,
        key_dim: int = 128,
        hidden_dim: int = 512,
        tap_source: str = 'state',
        tap_names: tuple[str, ...] = (),
        input_text: str = 'header',
    ):
        super().__init__()
        if not tap_dims or any(int(d) <= 0 for d in tap_dims):
            raise ValueError(f'tap_dims must be non-empty positive ints, got {tap_dims!r}')
        if tap_source not in ('state', 'hidden'):
            raise ValueError(f"tap_source must be 'state' or 'hidden', got {tap_source!r}")
        if input_text not in ('header', 'call-query'):
            raise ValueError(f'unknown native query projector input {input_text!r}')
        self.input_text = input_text
        self.tap_dims = tuple(int(d) for d in tap_dims)
        self.tap_source = str(tap_source)
        self.tap_names = tuple(str(n) for n in tap_names)
        self.key_dim = int(key_dim)
        self.hidden_dim = int(hidden_dim)
        self.tap_norms = nn.ModuleList([nn.LayerNorm(d) for d in self.tap_dims])
        self.tap_projs = nn.ModuleList([nn.Linear(d, self.hidden_dim) for d in self.tap_dims])
        self.in_norm = nn.LayerNorm(self.hidden_dim)
        # 2-layer SwiGLU FFN (~3M params for hidden_dim=512, tap_dims=(2048,)*4)
        self.w_gate = nn.Linear(self.hidden_dim, self.hidden_dim * 2)
        self.w_up = nn.Linear(self.hidden_dim, self.hidden_dim * 2)
        self.w_down = nn.Linear(self.hidden_dim * 2, self.hidden_dim)
        self.out_norm = nn.LayerNorm(self.hidden_dim)
        self.key_head = nn.Linear(self.hidden_dim, self.key_dim)
        self.float()

    def forward(self, taps: list[torch.Tensor] | tuple[torch.Tensor, ...]) -> torch.Tensor:
        """Accepts ``taps`` where each tensor is ``[B, d_i]`` (pooled) or ``[B, T, d_i]`` (mean-pooled).
        Returns L2-normalized FP32 query keys ``[B, key_dim]``.
        """
        if len(taps) != len(self.tap_projs):
            raise ValueError(f'expected {len(self.tap_projs)} taps, got {len(taps)}')
        accum = None
        for t, norm, proj in zip(taps, self.tap_norms, self.tap_projs):
            x = t.float()
            if x.ndim == 3:
                x = x.mean(dim=1)
            term = proj(norm(x))
            accum = term if accum is None else (accum + term)
        h = self.in_norm(accum)
        h = h + self.w_down(F.silu(self.w_gate(h)) * self.w_up(h))
        return F.normalize(self.key_head(self.out_norm(h)), dim=-1)


def distill_native_query_projector(
    projector: NativeQueryProjector,
    optimizer: torch.optim.Optimizer,
    taps_batch: list[torch.Tensor] | tuple[torch.Tensor, ...],
    teacher_queries: torch.Tensor,
    *,
    clip_norm: float = 1.0,
) -> dict[str, float]:
    """One distillation step aligning ``NativeQueryProjector(lfm3_taps)`` to 000000002's ``query_Q`` targets."""
    optimizer.zero_grad(set_to_none=True)
    pred = projector(taps_batch)
    target = F.normalize(teacher_queries.detach().float().to(pred.device), dim=-1)
    cos = (pred * target).sum(dim=-1)
    loss = (1.0 - cos).mean()
    loss.backward()
    if clip_norm > 0:
        torch.nn.utils.clip_grad_norm_(projector.parameters(), clip_norm)
    optimizer.step()
    return {
        'loss': float(loss.detach().item()),
        'mean_cosine': float(cos.detach().mean().item()),
    }


class NativeExperienceProjector(nn.Module):
    """Mirror of ``NativeQueryProjector``: zero-extra-backbone variational experience writer tapping LFM3-1.7B.

    Projects LFM3's tapped hidden/state rows directly into ``000000002``'s 128-d key space and 256-d variational
    semantic value space ``(mu, log_sigma, key)`` so both KB querying AND KB writing run natively on LFM3-1.7B
    without keeping a separate 0.6B PPLX encoder in VRAM.
    """

    def __init__(
        self,
        tap_dims: tuple[int, ...],
        *,
        value_dim: int = 256,
        key_dim: int = 128,
        hidden_dim: int = 512,
        tap_source: str = 'state',
        tap_names: tuple[str, ...] = (),
        variational: bool = True,
        init_log_sigma: float = -1.4,
    ):
        super().__init__()
        if not tap_dims or any(int(d) <= 0 for d in tap_dims):
            raise ValueError(f'tap_dims must be non-empty positive ints, got {tap_dims!r}')
        if tap_source not in ('state', 'hidden'):
            raise ValueError(f"tap_source must be 'state' or 'hidden', got {tap_source!r}")
        self.tap_dims = tuple(int(d) for d in tap_dims)
        self.tap_source = str(tap_source)
        self.tap_names = tuple(str(n) for n in tap_names)
        self.value_dim = int(value_dim)
        self.key_dim = int(key_dim)
        self.hidden_dim = int(hidden_dim)
        self.variational = bool(variational)
        self.init_log_sigma = float(init_log_sigma)

        self.tap_norms = nn.ModuleList([nn.LayerNorm(d) for d in self.tap_dims])
        self.tap_projs = nn.ModuleList([nn.Linear(d, self.hidden_dim) for d in self.tap_dims])
        self.in_norm = nn.LayerNorm(self.hidden_dim)
        self.w_gate = nn.Linear(self.hidden_dim, self.hidden_dim * 2)
        self.w_up = nn.Linear(self.hidden_dim, self.hidden_dim * 2)
        self.w_down = nn.Linear(self.hidden_dim * 2, self.hidden_dim)
        self.out_norm = nn.LayerNorm(self.hidden_dim)
        self.key_head = nn.Linear(self.hidden_dim, self.key_dim)
        self.mu_head = nn.Linear(self.hidden_dim, self.value_dim)
        self.log_sigma_head: nn.Module | None = None
        if self.variational:
            self.log_sigma_head = nn.Linear(self.hidden_dim, self.value_dim)
            nn.init.zeros_(self.log_sigma_head.weight)
            nn.init.constant_(self.log_sigma_head.bias, self.init_log_sigma)
        self.float()

    def _pool_taps(self, taps: list[torch.Tensor] | tuple[torch.Tensor, ...]) -> torch.Tensor:
        if len(taps) != len(self.tap_projs):
            raise ValueError(f'expected {len(self.tap_projs)} taps, got {len(taps)}')
        accum = None
        for t, norm, proj in zip(taps, self.tap_norms, self.tap_projs):
            x = t.float()
            if x.ndim == 3:
                x = x.mean(dim=1)
            term = proj(norm(x))
            accum = term if accum is None else (accum + term)
        h = self.in_norm(accum)
        return self.out_norm(h + self.w_down(F.silu(self.w_gate(h)) * self.w_up(h)))

    def forward(
        self,
        taps: list[torch.Tensor] | tuple[torch.Tensor, ...],
    ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
        """Return ``(mu [B, value_dim], log_sigma [B, value_dim], key [B, key_dim])`` in FP32."""
        from .variational_kb import clamp_log_sigma
        h = self._pool_taps(taps)
        key = F.normalize(self.key_head(h), dim=-1)
        mu = self.mu_head(h)
        if self.log_sigma_head is not None:
            log_sigma = clamp_log_sigma(self.log_sigma_head(h))
        else:
            log_sigma = torch.full_like(mu, self.init_log_sigma)
        return mu, log_sigma, key

    def forward_blocks(
        self,
        taps: list[torch.Tensor] | tuple[torch.Tensor, ...],
        *,
        max_slots: int = 8,
    ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
        """Token-chunk multi-block output ``(keys [M, Dk], mu [M, Dv], log_sigma [M, Dv])`` for superposition."""
        from .variational_kb import clamp_log_sigma
        if any(t.ndim != 3 for t in taps):
            mu, ls, k = self.forward(taps)
            return k, mu, ls
        seq_len = int(taps[0].shape[1])
        chunks = min(max(1, int(max_slots)), max(1, seq_len))
        edges = [round(i * seq_len / chunks) for i in range(chunks + 1)]
        ks, mus, lss = [], [], []
        for s, e in zip(edges[:-1], edges[1:]):
            if e <= s:
                continue
            sub_taps = [t[:, s:e, :] for t in taps]
            mu, ls, k = self.forward(sub_taps)
            ks.append(k[0])
            mus.append(mu[0])
            lss.append(clamp_log_sigma(ls[0]))
        return torch.stack(ks, dim=0), torch.stack(mus, dim=0), torch.stack(lss, dim=0)


def empirical_log_sigma_from_support(
    support: torch.Tensor,
    *,
    value_dim: int,
    prior_sigma: float = 0.25,
    support_scale: float = 2.0,
    max_effective_support: float = 16.0,
    hub_support_threshold: float = 64.0,
    hub_idf_weight: float = 1.0,
    residual_abs: torch.Tensor | None = None,
    min_log_sigma: float = -6.0,
    max_log_sigma: float = 2.0,
) -> torch.Tensor:
    """Derive calibrated target ``log_sigma`` from ``000000002`` consolidation ``support`` counts (and optional
    per-dimension prediction residual), matching ``SeedKnowledgeBase``'s capped + IDF-hub-penalized formula:

      - Moderate support ``[0, max_effective_support]`` gently tightens ``sigma`` via log-bounded confidence.
      - Extreme-support boilerplate hubs (``support > hub_support_threshold``, e.g. ``support=39,208``) receive an
        IDF-style variance inflation so generic hubs never get 2x higher precision than specific episodic memories.
    """
    from .variational_kb import clamp_log_sigma
    sup = support.detach().float().reshape(-1, 1).clamp_min(0.0)
    scale = max(1e-3, float(support_scale))
    prior = max(1e-6, float(prior_sigma))
    if float(max_effective_support) > 0.0:
        sup_eff = sup.clamp_max(float(max_effective_support))
        var = (prior * prior) / (1.0 + torch.log1p(sup_eff) / scale)
    else:
        var = (prior * prior) / (1.0 + sup / scale)
    if float(hub_support_threshold) > 0.0 and float(hub_idf_weight) > 0.0:
        hub_excess = (sup - float(hub_support_threshold)).clamp_min(0.0) / max(1.0, float(hub_support_threshold))
        var = var * (1.0 + float(hub_idf_weight) * torch.log1p(hub_excess))
    var = var.expand(-1, int(value_dim))
    if residual_abs is not None:
        res = residual_abs.detach().float().to(var.device)
        if res.ndim == 1:
            res = res.unsqueeze(0)
        var = var + res.pow(2)
    log_sigma = 0.5 * torch.log(var.clamp_min(1e-12))
    return clamp_log_sigma(log_sigma, min_log_sigma=min_log_sigma, max_log_sigma=max_log_sigma)


def distill_native_experience_projector(
    projector: NativeExperienceProjector,
    optimizer: torch.optim.Optimizer,
    taps_batch: list[torch.Tensor] | tuple[torch.Tensor, ...],
    teacher_mu: torch.Tensor,
    teacher_key: torch.Tensor,
    *,
    teacher_log_sigma: torch.Tensor | None = None,
    teacher_support: torch.Tensor | None = None,
    prior_sigma: float = 0.25,
    support_scale: float = 2.0,
    include_residual_sigma: bool = True,
    log_sigma_weight: float = 0.25,
    key_weight: float = 0.5,
    clip_norm: float = 1.0,
) -> dict[str, float]:
    """Distill ``NativeExperienceProjector(lfm3_taps)`` directly into ``000000002``'s frozen ``writer_H`` space
    (preserving exact compatibility with the 1,020,503 pre-embedded spatial KB records).

    When ``teacher_log_sigma`` is absent (distilling from deterministic ``000000002`` ``writer_H``), passing
    ``teacher_support`` (consolidation support counts from ``knowledge.sqlite``) calibrates ``log_sigma_head``
    from empirical support + detached prediction residual instead of leaving uncertainty flat."""
    from .variational_kb import kl_divergence
    optimizer.zero_grad(set_to_none=True)
    pred_mu, pred_ls, pred_key = projector(taps_batch)
    t_mu = teacher_mu.detach().float().to(pred_mu.device)
    t_key = F.normalize(teacher_key.detach().float().to(pred_key.device), dim=-1)
    ls_loss_val = 0.0
    if teacher_log_sigma is not None and projector.variational:
        t_ls = teacher_log_sigma.detach().float().to(pred_ls.device)
        val_loss = kl_divergence(
            t_mu, t_ls, prior_mu=pred_mu, prior_log_sigma=pred_ls, reduction='mean', dim_reduction='mean',
        )
        ls_loss = torch.zeros((), device=pred_mu.device, dtype=pred_mu.dtype)
    else:
        val_loss = (pred_mu - t_mu).pow(2).mean()
        if teacher_support is not None and projector.variational and projector.log_sigma_head is not None:
            res_abs = (pred_mu.detach() - t_mu).abs() if include_residual_sigma else None
            target_ls = empirical_log_sigma_from_support(
                teacher_support.to(pred_mu.device),
                value_dim=int(t_mu.shape[-1]),
                prior_sigma=prior_sigma,
                support_scale=support_scale,
                residual_abs=res_abs,
            )
            ls_loss = F.smooth_l1_loss(pred_ls, target_ls)
            ls_loss_val = float(ls_loss.detach().item())
        else:
            ls_loss = torch.zeros((), device=pred_mu.device, dtype=pred_mu.dtype)
    cos = (pred_key * t_key).sum(dim=-1)
    key_loss = (1.0 - cos).mean()
    loss = val_loss + float(key_weight) * key_loss + float(log_sigma_weight) * ls_loss
    loss.backward()
    if clip_norm > 0:
        torch.nn.utils.clip_grad_norm_(projector.parameters(), clip_norm)
    optimizer.step()
    return {
        'loss': float(loss.detach().item()),
        'val_loss': float(val_loss.detach().item()),
        'log_sigma_loss': ls_loss_val,
        'mean_cosine': float(cos.detach().mean().item()),
        'mean_sigma': float(torch.exp(pred_ls.detach()).mean().item()),
    }
