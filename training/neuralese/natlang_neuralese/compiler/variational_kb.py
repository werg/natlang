"""Variational Knowledge-Base bottleneck primitives for frozen-decoder KB-only learning.

Models each KB memory slot as a diagonal Gaussian posterior ``q(z | entry) = N(mu, sigma^2 I)`` rather than a
deterministic point vector:

- **Training / RL exploration:** ``reparameterize`` samples ``z = mu + sigma * eps`` with exact closed-form
  ``log q(z)`` (supporting both pathwise backprop through a frozen decoder and pure forward-only GRPO on ``log q(z)``).
- **Serving / evaluation:** returns the deterministic mean ``mu`` with zero sampling noise, while
  ``precision_confidence`` smoothly attenuates high-uncertainty slots toward the learned ``null_slot``.
- **Anti-hack information bottleneck:** ``kl_divergence`` computes exact analytical KL against either a standard
  prior ``N(0, prior_sigma^2 I)`` (VIB during cross-peer SFT) or a writer prior ``N(mu_0, sigma_0^2 I)`` (variational
  EM / KB-only RL), with optional per-slot free-bits so useful facts aren't collapsed to zero.
- **Stochastic retrieval:** ``sample_stochastic_retrieval`` performs without-replacement Plackett-Luce sampling over
  key-match logits with exact log-probability for RL updates directly on retriever keys/queries.
"""
from __future__ import annotations

import math
from dataclasses import dataclass

import torch
import torch.nn.functional as F


@dataclass(frozen=True)
class VariationalKBConfig:
    enabled: bool = True
    kl_beta: float = 1e-3
    free_bits: float = 0.002
    init_log_sigma: float = -1.4
    min_log_sigma: float = -6.0
    max_log_sigma: float = -0.5
    prior_sigma: float = 0.25
    precision_gate: bool = True
    detach_precision_gate: bool = True
    stochastic_retrieval: bool = False
    retrieval_temperature: float = 0.25

    def to_dict(self) -> dict:
        return {
            'enabled': bool(self.enabled),
            'kl_beta': float(self.kl_beta),
            'free_bits': float(self.free_bits),
            'init_log_sigma': float(self.init_log_sigma),
            'min_log_sigma': float(self.min_log_sigma),
            'max_log_sigma': float(self.max_log_sigma),
            'prior_sigma': float(self.prior_sigma),
            'precision_gate': bool(self.precision_gate),
            'detach_precision_gate': bool(self.detach_precision_gate),
            'stochastic_retrieval': bool(self.stochastic_retrieval),
            'retrieval_temperature': float(self.retrieval_temperature),
        }

    @classmethod
    def from_dict(cls, data: dict | None) -> 'VariationalKBConfig':
        if not data:
            return cls(enabled=False)
        return cls(
            enabled=bool(data.get('enabled', False)),
            kl_beta=float(data.get('kl_beta', 1e-3)),
            free_bits=float(data.get('free_bits', 0.002)),
            init_log_sigma=float(data.get('init_log_sigma', -1.4)),
            min_log_sigma=float(data.get('min_log_sigma', -6.0)),
            max_log_sigma=float(data.get('max_log_sigma', -0.5)),
            prior_sigma=float(data.get('prior_sigma', 0.25)),
            precision_gate=bool(data.get('precision_gate', True)),
            detach_precision_gate=bool(data.get('detach_precision_gate', True)),
            stochastic_retrieval=bool(data.get('stochastic_retrieval', False)),
            retrieval_temperature=float(data.get('retrieval_temperature', 0.25)),
        )


def clamp_log_sigma(
    log_sigma: torch.Tensor,
    *,
    min_log_sigma: float = -6.0,
    max_log_sigma: float = 2.0,
) -> torch.Tensor:
    return log_sigma.float().clamp(min=float(min_log_sigma), max=float(max_log_sigma))


def rms_normalize_slots(z: torch.Tensor, *, eps: float = 1e-6) -> torch.Tensor:
    """Scale each slot vector along its last dimension to unit RMS (``mean(z_j^2) = 1``).

    Brings high-norm ``000000002`` spatial vectors (L2 norm ~47, per-dim RMS ~2.9) and freshly written vectors onto
    the exact unit-variance scale assumed by isotropic ``N(0, I)`` VIB priors and ``sigma ~ 0.25`` RL exploration."""
    zf = z.float()
    rms = torch.sqrt(zf.pow(2).mean(dim=-1, keepdim=True) + float(eps))
    return zf / rms


def gaussian_log_prob(
    z: torch.Tensor,
    mu: torch.Tensor,
    log_sigma: torch.Tensor,
    *,
    min_log_sigma: float = -6.0,
    max_log_sigma: float = 2.0,
) -> torch.Tensor:
    """Exact diagonal Gaussian log-density summed over the last (value) dimension."""
    ls = clamp_log_sigma(log_sigma, min_log_sigma=min_log_sigma, max_log_sigma=max_log_sigma)
    inv_var = torch.exp(-2.0 * ls)
    diff = z.float() - mu.float()
    per_dim = -0.5 * (math.log(2.0 * math.pi) + 2.0 * ls + diff.pow(2) * inv_var)
    return per_dim.sum(dim=-1)


def reparameterize(
    mu: torch.Tensor,
    log_sigma: torch.Tensor,
    *,
    sample: bool = True,
    min_log_sigma: float = -6.0,
    max_log_sigma: float = 2.0,
    generator: torch.Generator | None = None,
) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
    """Return ``(z, eps, log_q)`` in FP32. When ``sample=False`` (eval/serving), ``z = mu`` and ``eps = 0``."""
    mu_f = mu.float()
    ls = clamp_log_sigma(log_sigma, min_log_sigma=min_log_sigma, max_log_sigma=max_log_sigma)
    sigma = torch.exp(ls)
    if sample:
        if generator is not None:
            eps = torch.randn(mu_f.shape, dtype=torch.float32, device=generator.device, generator=generator).to(mu_f.device)
        else:
            eps = torch.randn_like(mu_f)
        z = mu_f + sigma * eps
    else:
        eps = torch.zeros_like(mu_f)
        z = mu_f
    log_q = gaussian_log_prob(z, mu_f, ls, min_log_sigma=min_log_sigma, max_log_sigma=max_log_sigma)
    return z, eps, log_q


def kl_divergence(
    mu: torch.Tensor,
    log_sigma: torch.Tensor,
    *,
    prior_mu: torch.Tensor | None = None,
    prior_log_sigma: torch.Tensor | None = None,
    prior_sigma: float = 1.0,
    free_bits: float = 0.0,
    min_log_sigma: float = -6.0,
    max_log_sigma: float = 2.0,
    reduction: str = 'mean',
    dim_reduction: str = 'sum',
    unit_rms_mu: bool = False,
) -> torch.Tensor:
    """Exact analytical ``KL(N(mu, sigma^2) || N(prior_mu, prior_sigma^2))`` over value_dim.

    ``dim_reduction='sum'`` returns total nats per slot (exact analytical KL); ``dim_reduction='mean'`` returns
    nats per dimension (matching per-dim ``free_bits`` during VIB SFT so 256-d slots are not over-penalized).

    When ``unit_rms_mu=True`` and ``prior_mu is None``, ``mu`` is already constrained onto the unit-RMS sphere
    (``mean(mu^2) == 1``), so ``mu^2 / prior_sigma^2`` is a constant with zero gradient on ``mu``; we anchor the
    scale cleanly via ``0.5 * (sigma^2 / prior_sigma^2 - 1 - 2 * log(sigma / prior_sigma))``, whose unique minimum
    is ``sigma == prior_sigma`` (e.g. ``0.25`` high-SNR exploration band rather than exploding to ``1.0+``).
    """
    mu_f = mu.float()
    ls_q = clamp_log_sigma(log_sigma, min_log_sigma=min_log_sigma, max_log_sigma=max_log_sigma)
    var_q = torch.exp(2.0 * ls_q)
    if prior_log_sigma is None:
        ls_p = torch.full_like(ls_q, math.log(max(1e-6, float(prior_sigma))))
    else:
        ls_p = clamp_log_sigma(
            prior_log_sigma.to(device=mu_f.device, dtype=torch.float32),
            min_log_sigma=min_log_sigma,
            max_log_sigma=max_log_sigma,
        )
    var_p = torch.exp(2.0 * ls_p)
    if unit_rms_mu and prior_mu is None:
        kl_dim = 0.5 * (var_q / var_p - 1.0 + 2.0 * (ls_p - ls_q))
    else:
        mu_p = torch.zeros_like(mu_f) if prior_mu is None else prior_mu.to(device=mu_f.device, dtype=torch.float32)
        # 0.5 * (var_q / var_p + (mu_p - mu_q)^2 / var_p - 1 + 2*(ls_p - ls_q))
        kl_dim = 0.5 * ((var_q + (mu_f - mu_p).pow(2)) / var_p - 1.0 + 2.0 * (ls_p - ls_q))
    if dim_reduction == 'mean':
        kl_slot = kl_dim.mean(dim=-1).clamp_min(0.0)
    else:
        kl_slot = kl_dim.sum(dim=-1).clamp_min(0.0)
    if float(free_bits) > 0.0:
        kl_slot = torch.clamp(kl_slot, min=float(free_bits))
    if reduction == 'none':
        return kl_slot
    if reduction == 'sum':
        return kl_slot.sum()
    return kl_slot.mean()


def precision_confidence(
    log_sigma: torch.Tensor,
    *,
    ref_sigma: float = 1.0,
    min_log_sigma: float = -6.0,
    max_log_sigma: float = 2.0,
) -> torch.Tensor:
    """Per-slot Bayesian precision confidence ``1 / (1 + mean(sigma^2) / ref_sigma^2) in (0, 1]``.

    Low-variance (battle-tested) KB slots approach confidence ``1.0``; high-uncertainty slots smoothly attenuate
    their evidence weight toward the ``null_slot`` without any hard cutoff.
    """
    ls = clamp_log_sigma(log_sigma, min_log_sigma=min_log_sigma, max_log_sigma=max_log_sigma)
    mean_var = torch.exp(2.0 * ls).mean(dim=-1)
    ref_var = max(1e-6, float(ref_sigma) ** 2)
    return 1.0 / (1.0 + mean_var / ref_var)


def sample_stochastic_retrieval(
    scores: torch.Tensor,
    k: int,
    *,
    temperature: float = 0.25,
    sample: bool = True,
    generator: torch.Generator | None = None,
) -> tuple[torch.Tensor, torch.Tensor]:
    """Without-replacement top-k retrieval under Plackett-Luce ``softmax(scores / temperature)``.

    Returns ``(indices [k_eff], total_log_prob scalar)`` where ``total_log_prob`` is differentiable with respect to
    ``scores`` — enabling exact policy-gradient / GRPO updates directly on retriever keys and queries.
    """
    if scores.ndim != 1:
        raise ValueError(f'sample_stochastic_retrieval expects 1-D scores, got shape {tuple(scores.shape)}')
    n = int(scores.shape[0])
    k_eff = min(int(k), n)
    if k_eff <= 0:
        return (
            torch.zeros((0,), dtype=torch.long, device=scores.device),
            torch.zeros((), dtype=torch.float32, device=scores.device),
        )
    logits = scores.float() / max(1e-4, float(temperature))
    if not sample:
        indices = torch.topk(logits, k_eff).indices
        log_prob = _plackett_luce_log_prob(logits, indices)
        return indices, log_prob

    chosen: list[torch.Tensor] = []
    mask = torch.zeros((n,), dtype=torch.bool, device=scores.device)
    total_lp = torch.zeros((), dtype=torch.float32, device=scores.device)
    for _ in range(k_eff):
        masked = logits.masked_fill(mask, float('-inf'))
        log_probs = F.log_softmax(masked, dim=0)
        probs = log_probs.exp()
        if generator is not None:
            idx = torch.multinomial(probs.cpu(), 1, generator=generator).to(scores.device).squeeze(0)
        else:
            idx = torch.multinomial(probs, 1).squeeze(0)
        total_lp = total_lp + log_probs[idx]
        chosen.append(idx)
        mask = mask.clone()
        mask[idx] = True
    return torch.stack(chosen, dim=0), total_lp


def _plackett_luce_log_prob(logits: torch.Tensor, indices: torch.Tensor) -> torch.Tensor:
    """Exact differentiable without-replacement Plackett-Luce log-probability for a given ``indices`` sequence."""
    n = int(logits.shape[0])
    mask = torch.zeros((n,), dtype=torch.bool, device=logits.device)
    total_lp = torch.zeros((), dtype=torch.float32, device=logits.device)
    for idx in indices:
        masked = logits.masked_fill(mask, float('-inf'))
        log_probs = F.log_softmax(masked, dim=0)
        total_lp = total_lp + log_probs[idx]
        mask = mask.clone()
        mask[idx] = True
    return total_lp


def plackett_luce_log_prob(scores: torch.Tensor, indices: torch.Tensor, *, temperature: float = 0.25) -> torch.Tensor:
    """Evaluate exact differentiable log-probability of an already-sampled retrieval list under new ``scores``."""
    logits = scores.float() / max(1e-4, float(temperature))
    return _plackett_luce_log_prob(logits, indices.to(device=scores.device, dtype=torch.long))
