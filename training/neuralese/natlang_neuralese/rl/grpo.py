"""INTELLECT-4 / Dr. GRPO RL weighting and lean top-K IcePop exact score centering.

Provides two composable, self-contained mechanisms shared across local GRPO and Tinker RL:
  1. Prompt-mean group loss weighting (``1 / T_g`` normalized to batch mean ``1.0`` so LR scale is
     preserved) and Dr. GRPO centered advantages (``r_i - mean(r_g)`` without std-dev division) so
     long rambling trajectories never drown out concise wins.
  2. Lean truncated top-K IcePop exact score centering (INTELLECT-4 Sec. 3.4.1 / Appendix M):
     over a captured sampling support ``S`` (``K=16..512``) with IcePop band ``[0.2, 5.0]``,
     uses exact algebraic ``q`` cancellation (``q(v) * (p(v) / q(v)) = p(v)``) to subtract the
     stop-grad expected score over in-band support tokens, guaranteeing ``E_{y~q}[grad L] == 0``
     with ``O(N * K)`` memory instead of dense ``O(N * V)`` vocabulary tensors.
"""
from __future__ import annotations

import math
from typing import Any, Mapping, Sequence, overload

import torch

DEFAULT_ICEPOP_LOW = 0.2
DEFAULT_ICEPOP_HIGH = 5.0


def dr_grpo_advantages(
    rewards: Sequence[float | None],
    *,
    eps: float = 1e-6,
    min_spread: float = 1e-6,
) -> list[float | None] | None:
    """Dr. GRPO centered group advantages ``r_i - mean(r_g)`` without std-dev division.

    Returns ``None`` when fewer than 2 finite scored rewards exist or ``max(r) - min(r) < min_spread``
    (or std <= ``eps``), preventing zero-spread groups from emitting dead updates.
    """
    scored = [float(r) for r in rewards if r is not None and math.isfinite(float(r))]
    if len(scored) < 2:
        return None
    if (max(scored) - min(scored)) < float(min_spread):
        return None
    mean = sum(scored) / float(len(scored))
    var = sum((r - mean) ** 2 for r in scored) / float(len(scored))
    if math.sqrt(var) <= float(eps):
        return None
    return [
        None if (r is None or not math.isfinite(float(r))) else (float(r) - mean)
        for r in rewards
    ]


@overload
def prompt_mean_group_weights(
    group_token_counts: Mapping[Any, int | float],
    *,
    normalize_mean: bool = True,
) -> dict[Any, float]: ...


@overload
def prompt_mean_group_weights(
    group_token_counts: Sequence[int | float],
    *,
    normalize_mean: bool = True,
) -> list[float]: ...


def prompt_mean_group_weights(
    group_token_counts: Mapping[Any, int | float] | Sequence[int | float],
    *,
    normalize_mean: bool = True,
) -> dict[Any, float] | list[float]:
    """Compute per-group ``1 / T_g`` prompt-mean token weights across a batch of prompt groups.

    For active groups ``g = 1..G`` with positive total trained token counts ``T_g > 0``:
      - Each token in group ``g`` receives weight proportional to ``1 / T_g``, so every active prompt
        group contributes the exact same total gradient mass regardless of trajectory length (e.g. a
        30-turn group and a 2-turn group receive identical total group weight).
      - When ``normalize_mean=True`` (default), weights are scaled so the token-weighted batch mean
        is identically ``1.0``:
            ``w_g = (1 / T_g) / (G / T_total) = T_total / (G * T_g)``
        preserving the optimizer's learning-rate scale across batches.
      - When ``normalize_mean=False``, returns ``1 / (G * T_g)`` so the sum of token weights across
        the entire batch is ``1.0`` (``1 / G`` per active group).
      - Groups with ``T_g <= 0`` receive weight ``0.0`` without raising.
    """
    is_mapping = isinstance(group_token_counts, Mapping)
    items: list[tuple[Any, float]] = (
        [(k, float(v)) for k, v in group_token_counts.items()]
        if is_mapping
        else [(idx, float(v)) for idx, v in enumerate(group_token_counts)]
    )
    for key, val in items:
        if not math.isfinite(val) or val < 0.0:
            raise ValueError(f'group token count must be finite and >= 0 for {key!r}, got {val!r}')
    active = [(k, t) for k, t in items if t > 0.0]
    if not active:
        return {k: 0.0 for k, _ in items} if is_mapping else [0.0 for _ in items]

    n_groups = float(len(active))
    total_tokens = sum(t for _, t in active)
    numerator = (total_tokens / n_groups) if normalize_mean else (1.0 / n_groups)
    weights = [(k, (numerator / t) if t > 0.0 else 0.0) for k, t in items]
    if is_mapping:
        return {k: w for k, w in weights}
    return [w for _, w in weights]


def prompt_mean_episode_scales(
    episode_units: Mapping[Any, tuple[float, float]],
    episode_groups: Mapping[Any, Any] | None = None,
    *,
    normalize_mean: bool = False,
) -> dict[Any, tuple[float, float]]:
    """Map ``episode_key -> (total_units, decision_unit)`` into prompt-mean ``(token_scale, decision_scale)``.

    Episodes sharing the same ``episode_groups[key]`` are summed into group total units ``T_g`` and
    weighted via ``prompt_mean_group_weights``. Episodes without an entry in ``episode_groups`` each
    form their own singleton group (matching per-episode normalization).
    """
    group_of: dict[Any, Any] = {}
    group_totals: dict[Any, float] = {}
    for key, (total, _dec_unit) in episode_units.items():
        grp = episode_groups.get(key, ('__singleton__', key)) if episode_groups is not None else ('__singleton__', key)
        group_of[key] = grp
        if total > 0.0:
            group_totals[grp] = group_totals.get(grp, 0.0) + float(total)
        else:
            group_totals.setdefault(grp, 0.0)
    g_weights = prompt_mean_group_weights(group_totals, normalize_mean=normalize_mean)
    scales: dict[Any, tuple[float, float]] = {}
    for key, (total, dec_unit) in episode_units.items():
        if total <= 0.0:
            scales[key] = (0.0, 0.0)
        else:
            gw = g_weights[group_of[key]]
            scales[key] = (gw, float(dec_unit) * gw)
    return scales


def icepop_exact_score_centering_loss(
    log_probs: torch.Tensor | None,
    labels: torch.Tensor,
    behavior_logp: torch.Tensor | None,
    top_ids: torch.Tensor,
    top_logq: torch.Tensor,
    advantage: torch.Tensor | float,
    *,
    icepop_low: float = DEFAULT_ICEPOP_LOW,
    icepop_high: float = DEFAULT_ICEPOP_HIGH,
    renormalize_q: bool = False,
    token_weights: torch.Tensor | None = None,
    support_log_probs: torch.Tensor | None = None,
    sampled_log_probs: torch.Tensor | None = None,
) -> tuple[torch.Tensor, dict[str, torch.Tensor]]:
    """INTELLECT-4 Sec. 3.4.1 / Appendix M exact score centering over a captured top-K support.

    For each position ``t`` with sampled token ``y_t`` (sampler log-prob ``behavior_logp[t]``) and
    captured truncated top-K sampling support ``S_t`` (``top_ids[t]``, ``top_logq[t]``):

        r(v)   = sg[exp(log p_theta(v) - log q(v))]
        m(v)   = I[icepop_low <= r(v) <= icepop_high]          (IcePop band, default [0.2, 5.0])
        w_y    = r(y_t) * m(y_t)
        c(v)   = sg[p_theta(v)] * m(v)                         (exact algebraic q cancellation:
                                                                q(v) * (p(v)/q(v)) * m(v) == p(v) * m(v))
        U_t    = w_y * log p_theta(y_t) - sum_{v in S_t} c(v) * log p_theta(v)
        L_t    = -A_t * U_t

    When ``y_t ~ q`` on ``S_t`` (``sum_{v in S_t} q(v) = 1``), the expected gradient under ``q`` is
    identically zero for any constant baseline ``A``:
        E_{y~q}[grad U_t] = sum_{v in S_t} q(v) w(v) grad log p(v) - sum_{v in S_t} c(v) grad log p(v) == 0.

    Accepts either:
      - full-vocab differentiable ``log_probs`` of shape ``[N, V]`` (gathers only ``y`` and ``top_ids``
        in ``O(N * K)`` memory), OR
      - ``log_probs=None`` with pre-gathered lean differentiable ``sampled_log_probs`` ``[N]`` and
        ``support_log_probs`` ``[N, K]`` (e.g. computed from hidden states + ``lm_head[top_ids]``
        without ever materializing ``[N, V]`` logits).

    Returns ``(loss [N], diagnostics)``.
    """
    low = float(icepop_low)
    high = float(icepop_high)
    if not (math.isfinite(low) and math.isfinite(high) and 0.0 < low <= high):
        raise ValueError(f'icepop band must satisfy 0 < icepop_low <= icepop_high, got [{icepop_low!r}, {icepop_high!r}]')

    if top_ids.ndim != 2 or top_logq.shape != top_ids.shape:
        raise ValueError(f'top_ids {tuple(top_ids.shape)} and top_logq {tuple(top_logq.shape)} must be matching 2D [N, K]')
    n_pos = int(top_ids.shape[0])
    if labels.shape != (n_pos,):
        raise ValueError(f'labels shape {tuple(labels.shape)} does not match top_ids batch size {n_pos}')

    valid = (top_ids >= 0) & torch.isfinite(top_logq.float())

    if log_probs is not None:
        if log_probs.ndim != 2 or log_probs.shape[0] != n_pos:
            raise ValueError(f'log_probs shape {tuple(log_probs.shape)} must be [N={n_pos}, V]')
        vocab = int(log_probs.shape[1])
        if bool((labels < 0).any() or (labels >= vocab).any()):
            raise ValueError('labels contain out-of-vocabulary token indices')
        if bool((top_ids >= vocab).any()):
            raise ValueError('top_ids contain out-of-vocabulary token indices')
        lp = log_probs.float()
        safe_ids = top_ids.clamp(0, vocab - 1)
        logp_y = lp.gather(1, labels[:, None]).squeeze(1)
        logp_s = lp.gather(1, safe_ids)
    else:
        if sampled_log_probs is None or support_log_probs is None:
            raise ValueError('provide either log_probs [N, V] or both sampled_log_probs [N] and support_log_probs [N, K]')
        if sampled_log_probs.shape != (n_pos,) or support_log_probs.shape != top_ids.shape:
            raise ValueError(
                f'sampled_log_probs {tuple(sampled_log_probs.shape)} / support_log_probs '
                f'{tuple(support_log_probs.shape)} mismatch top_ids {tuple(top_ids.shape)}'
            )
        logp_y = sampled_log_probs.float()
        logp_s = support_log_probs.float()

    device = logp_y.device
    top_logq_f = top_logq.to(device=device, dtype=torch.float32)
    valid = valid.to(device=device)
    labels_dev = labels.to(device=device)
    top_ids_dev = top_ids.to(device=device)

    match_y = valid & (top_ids_dev == labels_dev[:, None])
    y_in_support = match_y.any(dim=-1)
    if behavior_logp is None:
        if not bool(y_in_support.all()):
            raise ValueError('behavior_logp is None but some labels are absent from valid top_ids support')
        y_pos = match_y.to(torch.int64).argmax(dim=-1, keepdim=True)
        beh_logp_f = top_logq_f.gather(1, y_pos).squeeze(1)
    else:
        if behavior_logp.shape != (n_pos,):
            raise ValueError(f'behavior_logp shape {tuple(behavior_logp.shape)} must match [N={n_pos}]')
        beh_logp_f = behavior_logp.to(device=device, dtype=torch.float32)

    if renormalize_q:
        neg_inf = torch.full_like(top_logq_f, float('-inf'))
        masked_q = torch.where(valid, top_logq_f, neg_inf)
        has_valid = valid.any(dim=-1)
        safe_masked_q = torch.where(has_valid[:, None], masked_q, torch.zeros_like(masked_q))
        log_zq = torch.where(has_valid, torch.logsumexp(safe_masked_q, dim=-1), torch.zeros(n_pos, device=device))
        top_logq_f = torch.where(valid, top_logq_f - log_zq[:, None], neg_inf)
        beh_logp_f = torch.where(y_in_support, beh_logp_f - log_zq, beh_logp_f)

    with torch.no_grad():
        logp_y_det = logp_y.detach()
        logp_s_det = logp_s.detach()

        finite_y = torch.isfinite(logp_y_det) & torch.isfinite(beh_logp_f)
        safe_diff_y = torch.where(finite_y, logp_y_det - beh_logp_f, torch.zeros_like(logp_y_det))
        ratio_y = safe_diff_y.clamp(-20.0, 20.0).exp()
        in_band_y = finite_y & (ratio_y >= low) & (ratio_y <= high)
        w_y = torch.where(in_band_y, ratio_y, torch.zeros_like(ratio_y))

        # Exact algebraic q-cancellation over truncated top-K support:
        #   q(v) * w(v) = q(v) * (p(v) / q(v)) * I[low <= p(v)/q(v) <= high] = p(v) * I[in band].
        finite_s = valid & torch.isfinite(logp_s_det)
        safe_diff_s = torch.where(finite_s, logp_s_det - top_logq_f, torch.zeros_like(logp_s_det))
        ratio_s = safe_diff_s.clamp(-20.0, 20.0).exp()
        in_band_s = finite_s & (ratio_s >= low) & (ratio_s <= high)
        p_s = torch.where(in_band_s, logp_s_det.clamp(max=0.0).exp(), torch.zeros_like(logp_s_det))
        c_s = p_s

    # NaN-safe backward: zero out non-participating/masked log-probs via torch.where before multiplying.
    safe_logp_y = torch.where(in_band_y, logp_y, torch.zeros_like(logp_y))
    safe_logp_s = torch.where(in_band_s, logp_s, torch.zeros_like(logp_s))
    surrogate = w_y * safe_logp_y - (c_s * safe_logp_s).sum(dim=-1)

    adv = torch.as_tensor(advantage, dtype=torch.float32, device=device)
    if not bool(torch.isfinite(adv).all()):
        raise ValueError('nonfinite advantage')
    loss = -adv * surrogate

    if token_weights is not None:
        tw = torch.as_tensor(token_weights, dtype=torch.float32, device=device)
        if not bool(torch.isfinite(tw).all()):
            raise ValueError('nonfinite token_weights')
        loss = loss * tw

    diagnostics = {
        'w_y': w_y,
        'ratio_y': torch.where(finite_y, ratio_y, torch.zeros_like(ratio_y)),
        'in_band_y': in_band_y,
        'support_in_band_frac': in_band_s.float().sum(dim=-1) / valid.float().sum(dim=-1).clamp(min=1.0),
        'centering_mass': c_s.sum(dim=-1),
        'y_in_support': y_in_support,
    }
    return loss, diagnostics
