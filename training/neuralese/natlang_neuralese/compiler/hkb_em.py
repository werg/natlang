"""Two-mode Hindsight-KB training: Hindsight Encoding + Alternating Direct Entry Optimization <-> Reproduction.

Mode 1 — Hindsight Encoding (``hindsight_encode_step``):
  Trains the hindsight encoder (``LiveExperienceWriter`` / ``PplxWarmstartWriter``) directly from static sources and
  trajectories using either:
  - ``local_masked``: encode a hindsight source span of a trajectory into ``(z_kb, k_kb)`` to predict masked targets
    in the same trajectory without exposing the raw source text; or
  - ``cross_peer``: encode source doc/trajectory A into ``(z_kb, k_kb)`` and train it to help a *distinct* similar
    peer target B (strictly refusing ``source_task_id == target_task_id`` to prevent self-leakage), plus query-key
    alignment.

Mode 2 — Alternating Direct Entry Training <-> Reproduction (EM / wake-sleep):
  - E-step (``optimize_kb_entry``): directly optimize an on-disk KB entry's ``(value, key)`` (and optional ``.nzs``
    state tensors) using KL-anchored execution-grounded advantages + contrastive key pull/push + proximal L2 anchor
    + mandatory held-out query split gate. Accepted drifted entries are written straight back to ``ScopedExperienceKB``.
  - M-step (``reproduction_step``): train the hindsight encoder to reproduce the drifted, execution-learned on-disk
    encodings (``strength``-weighted value MSE + cosine key loss), then mark converged entries reproduced.
"""
from __future__ import annotations

import math
from dataclasses import dataclass

import torch
import torch.nn.functional as F

from ..tune.latent_ttt import split_support_and_query
from ..tune.low_dof import _group_advantages


@dataclass(frozen=True)
class HindsightEncodeConfig:
    mode: str = 'cross_peer'      # 'local_masked' | 'cross_peer'
    key_align_weight: float = 0.25
    clip_norm: float = 1.0
    variational: bool = True
    kl_beta: float = 1e-3
    free_bits: float = 0.002
    prior_sigma: float = 0.25


def hindsight_encode_step(
    writer,
    engine,
    optimizer: torch.optim.Optimizer,
    pairs: list[dict],
    decoder_loss_fn,
    *,
    cfg: HindsightEncodeConfig = HindsightEncodeConfig(),
    max_tokens: int = 128,
) -> dict[str, float]:
    """One Mode-1 hindsight encoding step over ``pairs`` (supports variational VIB bottleneck by default).

    Each item in ``pairs`` carries:
      - ``source_text``: text encoded by ``writer`` into ``(z_kb, k_kb)`` (or ``(mu, log_sigma, k_kb)``)
      - ``target``: target payload passed to ``decoder_loss_fn(z_kb, k_kb, targets)``
      - ``query_text`` (optional): context text whose query key ``q`` aligns with ``k_kb``
      - ``source_task_id`` / ``target_task_id`` (required in ``cross_peer`` mode; must differ to prevent leakage)
    """
    from .variational_kb import kl_divergence, precision_confidence, reparameterize

    if cfg.mode not in ('local_masked', 'cross_peer'):
        raise ValueError(f"mode must be 'local_masked' or 'cross_peer', got {cfg.mode!r}")
    if not pairs:
        raise ValueError('hindsight_encode_step requires at least one pair')
    if cfg.mode == 'cross_peer':
        for item in pairs:
            src_id = item.get('source_task_id')
            tgt_id = item.get('target_task_id')
            if not src_id or not tgt_id:
                raise ValueError('cross_peer mode requires source_task_id and target_task_id on every pair')
            if str(src_id) == str(tgt_id):
                raise ValueError(f'cross_peer leakage: source_task_id == target_task_id ({src_id!r})')

    optimizer.zero_grad(set_to_none=True)
    source_texts = [str(p['source_text']) for p in pairs]
    use_var = bool(cfg.variational) and hasattr(writer, 'encode_experience_distribution') and bool(getattr(writer, 'variational', False))
    kl_loss = torch.zeros((), dtype=torch.float32)
    mean_sigma = 0.0
    mean_prec = 1.0
    if use_var:
        mu_kb, log_sigma_kb, k_kb = writer.encode_experience_distribution(engine, source_texts, max_tokens=max_tokens)
        eff_max_ls = float(getattr(writer, 'max_log_sigma', -0.5))
        z_kb, _eps, _log_q = reparameterize(mu_kb, log_sigma_kb, sample=True, max_log_sigma=eff_max_ls)
        kl_loss = kl_divergence(
            mu_kb, log_sigma_kb, prior_sigma=cfg.prior_sigma, free_bits=cfg.free_bits,
            max_log_sigma=eff_max_ls, reduction='mean', dim_reduction='mean', unit_rms_mu=True,
        )
        mean_sigma = float(torch.exp(log_sigma_kb.detach()).mean().item())
        mean_prec = float(precision_confidence(log_sigma_kb.detach(), ref_sigma=1.0).mean().item())
    else:
        z_kb, k_kb = writer.encode_experience_texts(engine, source_texts, max_tokens=max_tokens)
        kl_loss = torch.zeros((), dtype=torch.float32, device=z_kb.device)

    dec_loss = decoder_loss_fn(z_kb, k_kb, [p['target'] for p in pairs])

    key_loss = torch.zeros((), dtype=torch.float32, device=z_kb.device)
    if cfg.key_align_weight > 0.0 and all(p.get('query_text') for p in pairs):
        q = writer.encode_query_texts(engine, [str(p['query_text']) for p in pairs], max_tokens=max_tokens)
        key_loss = (1.0 - (F.normalize(q, dim=-1) * F.normalize(k_kb, dim=-1)).sum(dim=-1)).mean()

    total = dec_loss + float(cfg.key_align_weight) * key_loss + (float(cfg.kl_beta) * kl_loss if use_var else 0.0)
    total.backward()
    if cfg.clip_norm > 0:
        torch.nn.utils.clip_grad_norm_(writer.parameters(), cfg.clip_norm)
    optimizer.step()
    return {
        'mode': cfg.mode,
        'variational': float(1.0 if use_var else 0.0),
        'total_loss': float(total.detach().item()),
        'decoder_loss': float(dec_loss.detach().item()),
        'key_align_loss': float(key_loss.detach().item()),
        'kl_loss': float(kl_loss.detach().item()),
        'mean_sigma': mean_sigma,
        'mean_precision': mean_prec,
        'pairs': float(len(pairs)),
    }


@dataclass(frozen=True)
class EntryOptConfig:
    steps: int = 24
    lr: float = 0.05
    key_lr: float = 0.02
    sigma_lr: float = 0.02
    kl_beta: float = 0.01
    prox_lambda: float = 0.05
    prior_kl_beta: float = 0.01
    key_contrast_weight: float = 0.2
    clip_norm: float = 1.0
    eval_every: int = 4
    min_query_gain: float = 1e-4
    query_fraction: float = 0.25
    variational: bool = True
    init_log_sigma: float = -1.4


@dataclass
class EntryOptResult:
    accepted: bool
    best_step: int
    base_query_score: float
    best_query_score: float
    value_best: torch.Tensor
    key_best: torch.Tensor
    drift_norm: float
    history: list[dict[str, float]]
    log_sigma_best: torch.Tensor | None = None


def optimize_kb_entry(
    init_value: torch.Tensor,
    init_key: torch.Tensor,
    score_fn,
    examples: list[dict],
    *,
    cfg: EntryOptConfig = EntryOptConfig(),
    init_log_sigma: torch.Tensor | None = None,
    kb=None,
    scope: str | None = None,
    record_id: str | None = None,
) -> EntryOptResult:
    """Mode-2 E-step: directly optimize one KB entry's ``(mu, log_sigma, key)`` on execution outcomes with held-query gate.

    When ``cfg.variational`` is True, optimizes a diagonal Gaussian posterior ``N(mu, sigma^2)`` anchored by exact
    analytical ``KL(N(mu, sigma^2) || N(mu_0, sigma_0^2))`` — exploring via reparameterized samples on support steps
    and evaluating the deterministic mean ``mu`` on the held-out query split.
    """
    from .variational_kb import clamp_log_sigma, kl_divergence, reparameterize

    support, query = split_support_and_query(examples, query_fraction=cfg.query_fraction)
    v0 = init_value.detach().float().clone()
    k0 = F.normalize(init_key.detach().float().clone(), dim=-1)
    use_var = bool(cfg.variational) or (init_log_sigma is not None)
    ls0 = (
        clamp_log_sigma(init_log_sigma.detach().float().clone().to(v0.device))
        if init_log_sigma is not None
        else torch.full_like(v0, float(cfg.init_log_sigma))
    )

    v = v0.clone().requires_grad_(True)
    k_raw = k0.clone().requires_grad_(True)
    ls = ls0.clone().requires_grad_(True) if use_var else None
    param_groups = [
        {'params': [v], 'lr': cfg.lr, 'weight_decay': 0.0},
        {'params': [k_raw], 'lr': cfg.key_lr, 'weight_decay': 0.0},
    ]
    if ls is not None:
        param_groups.append({'params': [ls], 'lr': cfg.sigma_lr, 'weight_decay': 0.0})
    opt = torch.optim.AdamW(param_groups)

    def _objective(v_cur: torch.Tensor, k_cur: torch.Tensor, batch: list[dict]) -> tuple[torch.Tensor, float]:
        k_unit = F.normalize(k_cur, dim=-1)
        pol_lp, ref_lp = score_fn(v_cur, k_unit, batch)
        adv = _group_advantages(batch, pol_lp.device)
        dlogp = pol_lp - ref_lp.detach()
        kl_k2 = 0.5 * dlogp.pow(2).mean()
        score = (adv * dlogp).mean() - float(cfg.kl_beta) * kl_k2
        if cfg.key_contrast_weight > 0.0 and all(ex.get('query_key') is not None for ex in batch):
            q_mat = F.normalize(
                torch.stack([ex['query_key'].detach().float().to(k_unit.device) for ex in batch], dim=0),
                dim=-1,
            )
            sims = q_mat @ k_unit
            score = score + float(cfg.key_contrast_weight) * (adv * sims).mean()
        return score, float(kl_k2.detach().item())

    with torch.no_grad():
        base_q_t, base_kl = _objective(v0, k0, query)
        base_q = float(base_q_t.item())

    best_q = base_q
    best_step = 0
    best_v = v0.clone()
    best_k = k0.clone()
    best_ls = ls0.clone() if use_var else None
    history: list[dict[str, float]] = [{'step': 0.0, 'query_score': base_q, 'query_kl': base_kl, 'drift_norm': 0.0}]

    for step in range(1, cfg.steps + 1):
        opt.zero_grad(set_to_none=True)
        if use_var and ls is not None:
            v_eval, _eps, _log_q = reparameterize(v, ls, sample=True)
        else:
            v_eval = v
        sup_score, sup_kl = _objective(v_eval, k_raw, support)
        k_unit = F.normalize(k_raw, dim=-1)
        prox = 0.5 * float(cfg.prox_lambda) * ((v - v0).pow(2).sum() + (k_unit - k0).pow(2).sum())
        if use_var and ls is not None and float(cfg.prior_kl_beta) > 0.0:
            prior_kl = kl_divergence(v.unsqueeze(0), ls.unsqueeze(0), prior_mu=v0.unsqueeze(0),
                                     prior_log_sigma=ls0.unsqueeze(0), reduction='mean', dim_reduction='mean')
            prox = prox + float(cfg.prior_kl_beta) * prior_kl
        loss = -sup_score + prox
        loss.backward()
        if cfg.clip_norm > 0:
            clip_params = [v, k_raw] + ([ls] if ls is not None else [])
            torch.nn.utils.clip_grad_norm_(clip_params, cfg.clip_norm)
        opt.step()
        if ls is not None:
            with torch.no_grad():
                ls.copy_(clamp_log_sigma(ls))

        if step % cfg.eval_every == 0 or step == cfg.steps:
            with torch.no_grad():
                k_eval = F.normalize(k_raw, dim=-1)
                q_t, q_kl = _objective(v, k_eval, query)
                q_score = float(q_t.item())
                dnorm = float(torch.linalg.vector_norm(v - v0).item() + torch.linalg.vector_norm(k_eval - k0).item())
                if use_var and ls is not None:
                    dnorm += float(torch.linalg.vector_norm(ls - ls0).item())
            history.append({
                'step': float(step),
                'support_loss': float(loss.detach().item()),
                'support_kl': sup_kl,
                'query_score': q_score,
                'query_kl': q_kl,
                'drift_norm': dnorm,
            })
            if q_score > best_q + cfg.min_query_gain:
                best_q = q_score
                best_step = step
                best_v = v.detach().clone()
                best_k = k_eval.detach().clone()
                if use_var and ls is not None:
                    best_ls = ls.detach().clone()

    accepted = best_step > 0 and best_q > base_q + cfg.min_query_gain
    final_v = best_v if accepted else v0.clone()
    final_k = best_k if accepted else k0.clone()
    final_ls = (best_ls if accepted else ls0.clone()) if use_var else None
    drift_norm = float(torch.linalg.vector_norm(final_v - v0).item() + torch.linalg.vector_norm(final_k - k0).item())
    if final_ls is not None:
        drift_norm += float(torch.linalg.vector_norm(final_ls - ls0).item())

    if accepted and kb is not None and scope is not None and record_id is not None:
        kb.update_entry_payload(
            scope, record_id, new_value=final_v, new_key=final_k, new_log_sigma=final_ls, mark_drifted=True,
        )

    return EntryOptResult(
        accepted=accepted,
        best_step=best_step,
        base_query_score=base_q,
        best_query_score=best_q,
        value_best=final_v,
        key_best=final_k,
        drift_norm=drift_norm,
        history=history,
        log_sigma_best=final_ls,
    )


@dataclass(frozen=True)
class ReproductionConfig:
    steps: int = 20
    key_weight: float = 0.5
    clip_norm: float = 1.0
    max_tokens: int = 128
    converge_tol: float | None = None
    mark_after: bool = True
    changing_views: bool = True
    span_drop_prob: float = 0.25
    replay_ratio: float = 0.3
    superposition_weight: float = 0.25
    superposition_pairs: int = 2
    held_fraction: float = 0.0
    seed: int = 0
    min_repro_sigma: float = 0.5


def _variational_repro_val_loss(
    target_mu: torch.Tensor,
    target_log_sigma: torch.Tensor,
    pred_mu: torch.Tensor,
    pred_log_sigma: torch.Tensor,
    *,
    min_repro_sigma: float = 0.5,
) -> torch.Tensor:
    """Scale-stabilized variational M-step reproduction loss (per-dim mean).

    When ``min_repro_sigma <= 0.0`` (opt-out), computes raw analytical forward KL ``KL(target || pred) / D``.
    When ``min_repro_sigma > 0.0`` (default ``0.5``), clamps the mean-term variance denominator at
    ``sigma_eff = sigma_pred.clamp(min=min_repro_sigma)`` and applies a C1-smooth linear tail on the variance KL
    above ``ls_t - ls_p = 1.0`` so small ``sigma_pred`` cannot cause ``1/sigma^2`` (16x..100x+) gradient explosions
    that drown main CE gradients, while preserving live gradients to both ``pred_mu`` and ``log_sigma_head``.
    """
    from .variational_kb import clamp_log_sigma, kl_divergence

    if float(min_repro_sigma) <= 0.0:
        return kl_divergence(
            target_mu.unsqueeze(0), target_log_sigma.unsqueeze(0),
            prior_mu=pred_mu.unsqueeze(0), prior_log_sigma=pred_log_sigma.unsqueeze(0),
            reduction='none',
        ).squeeze(0) / float(max(1, target_mu.shape[-1]))

    ls_p = clamp_log_sigma(pred_log_sigma)
    ls_t = clamp_log_sigma(target_log_sigma)
    sigma_eff = torch.exp(ls_p).clamp(min=float(min_repro_sigma))
    mean_term = 0.5 * (target_mu.float() - pred_mu.float()).pow(2) / sigma_eff.pow(2)
    x = ls_t - ls_p
    x_quad = x.clamp(max=1.0)
    e2 = math.exp(2.0)
    var_term = torch.where(
        x <= 1.0,
        0.5 * (torch.exp(2.0 * x_quad) - 1.0 - 2.0 * x_quad),
        0.5 * (e2 - 3.0) + (e2 - 1.0) * (x - 1.0),
    )
    return (mean_term + var_term).mean().clamp_min(0.0)


def _sample_changing_view(entry: dict, rng, *, span_drop_prob: float = 0.25) -> str:
    """Draw a changing view from an entry's rolling ``views`` buffer (with optional span cropping / 2-view mix)."""
    views = [str(v).strip() for v in (entry.get('views') or ()) if str(v).strip()]
    if not views:
        views = [str(entry.get('text') or '').strip()]
    if len(views) == 1:
        chosen = views[0]
    elif rng.random() < 0.35:
        v1, v2 = rng.sample(views, 2)
        chosen = f'{v1}\n\n{v2}'
    else:
        chosen = rng.choice(views)
    words = chosen.split()
    if float(span_drop_prob) > 0.0 and len(words) >= 12 and rng.random() < float(span_drop_prob):
        keep = max(8, int(len(words) * rng.uniform(0.65, 0.9)))
        start = rng.randint(0, len(words) - keep)
        chosen = ' '.join(words[start:start + keep])
    return chosen


def superposition_reproduction_loss(
    writer,
    engine,
    entries: list[dict],
    *,
    rng=None,
    pairs_count: int = 2,
    key_weight: float = 0.5,
    max_tokens: int = 256,
    min_repro_sigma: float = 0.5,
) -> torch.Tensor | None:
    """Multi-doc superposition M-step term: concatenate 2 distinct entries' changing views into one combined document,
    run multi-block encoding, and match each entry's target ``(mu, log_sigma, key)`` to its best-matching output slot.

    Directly trains the encoder to pack multiple facts cleanly into separate/superposed memory blocks from one
    realistic multi-fact document (code file, PR diff, or multi-turn trace).
    """
    import random as _rnd
    if len(entries) < 2 or int(pairs_count) <= 0:
        return None
    if not hasattr(writer, 'encode_experience_blocks_distribution'):
        return None
    r = rng if rng is not None else _rnd.Random(0)
    device = next(writer.parameters()).device
    has_var = bool(getattr(writer, 'variational', False))

    pair_losses = []
    n_pairs = min(int(pairs_count), len(entries) // 2)
    idxs = list(range(len(entries)))
    r.shuffle(idxs)
    for p_i in range(n_pairs):
        ea = entries[idxs[2 * p_i]]
        eb = entries[idxs[2 * p_i + 1]]
        va = _sample_changing_view(ea, r, span_drop_prob=0.15)
        vb = _sample_changing_view(eb, r, span_drop_prob=0.15)
        combined = f'{va}\n\n---\n\n{vb}'
        blocks = writer.encode_experience_blocks_distribution(engine, [combined], max_tokens=max_tokens, max_slots=8)
        ks, mus, lss = blocks[0]  # [M, Dk], [M, Dv], [M, Dv]
        if ks.shape[0] == 0:
            continue
        k_norm = F.normalize(ks.float(), dim=-1)
        for target_e in (ea, eb):
            tk = F.normalize(target_e['key'].to(device=device, dtype=torch.float32), dim=-1)
            tz = target_e['value'].to(device=device, dtype=torch.float32)
            sims = k_norm @ tk  # [M]
            best_idx = int(torch.argmax(sims).item())
            key_err = 1.0 - sims[best_idx]
            if has_var and target_e.get('log_sigma') is not None:
                tls = target_e['log_sigma'].to(device=device, dtype=torch.float32)
                val_err = _variational_repro_val_loss(
                    tz, tls, mus[best_idx], lss[best_idx], min_repro_sigma=min_repro_sigma,
                )
            else:
                val_err = (mus[best_idx] - tz).pow(2).mean()
            pair_losses.append(val_err + float(key_weight) * key_err)
    return torch.stack(pair_losses, dim=0).mean() if pair_losses else None


def _entry_repro_weights(entries: list[dict], device: torch.device) -> torch.Tensor:
    """Precision-aware entry weighting: ``strength * mean_precision`` so battle-tested low-variance entries
    carry higher weight in Wake-Sleep catchup than tentative high-variance entries."""
    from .variational_kb import precision_confidence
    vals = []
    for e in entries:
        w = max(1e-3, float(e.get('strength', 1.0)))
        if e.get('log_sigma') is not None:
            w *= float(precision_confidence(e['log_sigma'].detach().float()).mean().item())
        vals.append(w)
    wt = torch.tensor(vals, dtype=torch.float32, device=device)
    return wt / wt.sum().clamp_min(1e-8)


def _eval_repro_batch(
    writer,
    engine,
    entries: list[dict],
    texts: list[str],
    *,
    key_weight: float = 0.5,
    max_tokens: int = 128,
    min_repro_sigma: float = 0.5,
) -> tuple[torch.Tensor, bool]:
    """Return ``(per_item_loss [N], used_variational)`` for a batch of drifted/replay entries."""
    device = next(writer.parameters()).device
    target_z = torch.stack([e['value'].to(device=device, dtype=torch.float32) for e in entries], dim=0)
    target_k = F.normalize(torch.stack([e['key'].to(device=device, dtype=torch.float32) for e in entries], dim=0), dim=-1)
    has_var = (
        hasattr(writer, 'encode_experience_distribution')
        and bool(getattr(writer, 'variational', False))
        and any(e.get('log_sigma') is not None for e in entries)
    )
    if has_var:
        pred_mu, pred_ls, pred_k = writer.encode_experience_distribution(engine, texts, max_tokens=max_tokens)
        val_errs = []
        for idx, e in enumerate(entries):
            if e.get('log_sigma') is not None:
                t_ls = e['log_sigma'].to(device=device, dtype=torch.float32)
                kl_i = _variational_repro_val_loss(
                    target_z[idx], t_ls, pred_mu[idx], pred_ls[idx], min_repro_sigma=min_repro_sigma,
                )
                val_errs.append(kl_i)
            else:
                val_errs.append((pred_mu[idx] - target_z[idx]).pow(2).mean())
        val_err = torch.stack(val_errs, dim=0)
    else:
        pred_z, pred_k = writer.encode_experience_texts(engine, texts, max_tokens=max_tokens)
        val_err = (pred_z - target_z).pow(2).mean(dim=-1)
    key_err = 1.0 - (F.normalize(pred_k, dim=-1) * target_k).sum(dim=-1)
    return val_err + float(key_weight) * key_err, has_var


@torch.no_grad()
def eval_encoder_zero_shot_generalization(
    writer,
    engine,
    held_entries: list[dict],
    *,
    max_tokens: int = 128,
) -> dict[str, float]:
    """Held-out zero-shot M-step generalization probe: measures how accurately the encoder predicts drifted
    ``(mu*, log_sigma*, key*)`` on entries it was NOT trained to reproduce."""
    if not held_entries:
        return {'entries': 0.0, 'held_mse': 0.0, 'held_kl': 0.0, 'held_key_cos': 0.0}
    was_training = writer.training
    writer.eval()
    try:
        from .variational_kb import kl_divergence
        device = next(writer.parameters()).device
        texts = [str((e.get('views') or [e.get('text', '')])[0]) for e in held_entries]
        target_z = torch.stack([e['value'].to(device=device, dtype=torch.float32) for e in held_entries], dim=0)
        target_k = F.normalize(torch.stack([e['key'].to(device=device, dtype=torch.float32) for e in held_entries], dim=0), dim=-1)
        has_var = hasattr(writer, 'encode_experience_distribution') and bool(getattr(writer, 'variational', False))
        if has_var:
            pred_mu, pred_ls, pred_k = writer.encode_experience_distribution(engine, texts, max_tokens=max_tokens)
        else:
            pred_mu, pred_k = writer.encode_experience_texts(engine, texts, max_tokens=max_tokens)
            pred_ls = None
        mse = float((pred_mu - target_z).pow(2).mean().item())
        key_cos = float((F.normalize(pred_k, dim=-1) * target_k).sum(dim=-1).mean().item())
        kls = []
        if has_var and pred_ls is not None:
            for idx, e in enumerate(held_entries):
                if e.get('log_sigma') is not None:
                    tls = e['log_sigma'].to(device=device, dtype=torch.float32)
                    kls.append(float(kl_divergence(
                        target_z[idx:idx + 1], tls.unsqueeze(0),
                        prior_mu=pred_mu[idx:idx + 1], prior_log_sigma=pred_ls[idx:idx + 1],
                        reduction='none',
                    ).item()) / float(max(1, target_z.shape[-1])))
        return {
            'entries': float(len(held_entries)),
            'held_mse': mse,
            'held_kl': (sum(kls) / len(kls)) if kls else mse,
            'held_key_cos': key_cos,
        }
    finally:
        writer.train(was_training)


def reproduction_loss(
    writer,
    engine,
    kb,
    *,
    scope: str | None = None,
    only_unreproduced: bool = True,
    key_weight: float = 0.5,
    max_tokens: int = 128,
    changing_views: bool = True,
    span_drop_prob: float = 0.25,
    replay_ratio: float = 0.3,
    superposition_weight: float = 0.25,
    superposition_pairs: int = 2,
    converge_tol: float | None = 0.05,
    min_repro_sigma: float = 0.5,
    rng=None,
) -> tuple[torch.Tensor | None, list[tuple[str, str]], dict[str, float]]:
    """Differentiable Wake-Sleep M-step loss with changing multi-views, replay, and multi-doc superposition.

    Returns ``(loss_tensor, converged_pairs, stats)`` WITHOUT stepping any optimizer so callers like ``run_t2.py`` can
    backpropagate reproduction directly into their single ``MasterAdamW``.
    """
    import random as _rnd
    r = rng if rng is not None else _rnd.Random(0)
    drifted = [e for e in kb.iter_drifted_entries(scope=scope, only_unreproduced=only_unreproduced) if e.get('text')]
    if not drifted:
        return None, [], {'entries': 0.0, 'replay_entries': 0.0, 'loss': 0.0}

    replay: list[dict] = []
    if float(replay_ratio) > 0.0 and hasattr(kb, 'iter_replay_entries'):
        n_rep = max(1, int(round(len(drifted) * float(replay_ratio) / max(1e-3, 1.0 - float(replay_ratio)))))
        drifted_ids = {(e['scope'], e['record_id']) for e in drifted}
        replay = [
            e for e in kb.iter_replay_entries(limit=n_rep, scope=scope)
            if e.get('text') and (e['scope'], e['record_id']) not in drifted_ids
        ][:n_rep]

    all_entries = drifted + replay
    texts = [
        _sample_changing_view(e, r, span_drop_prob=span_drop_prob) if changing_views else e['text']
        for e in all_entries
    ]
    device = next(writer.parameters()).device
    weights = _entry_repro_weights(all_entries, device)
    per_item, has_var = _eval_repro_batch(
        writer, engine, all_entries, texts, key_weight=key_weight, max_tokens=max_tokens,
        min_repro_sigma=min_repro_sigma,
    )
    loss = (weights * per_item).sum()

    sup_val = 0.0
    if float(superposition_weight) > 0.0 and len(all_entries) >= 2:
        sup_loss = superposition_reproduction_loss(
            writer, engine, all_entries, rng=r, pairs_count=superposition_pairs,
            key_weight=key_weight, max_tokens=max(max_tokens, 256), min_repro_sigma=min_repro_sigma,
        )
        if sup_loss is not None:
            loss = loss + float(superposition_weight) * sup_loss
            sup_val = float(sup_loss.detach().item())

    drifted_errs = per_item[:len(drifted)].detach().cpu().tolist()
    if converge_tol is None:
        pairs = [(e['scope'], e['record_id']) for e in drifted]
    else:
        pairs = [
            (e['scope'], e['record_id'])
            for e, err in zip(drifted, drifted_errs)
            if err <= float(converge_tol)
        ]
    return loss, pairs, {
        'entries': float(len(drifted)),
        'replay_entries': float(len(replay)),
        'loss': float(loss.detach().item()),
        'superposition_loss': sup_val,
        'variational': float(1.0 if has_var else 0.0),
    }


def reproduction_step(
    writer,
    engine,
    optimizer: torch.optim.Optimizer,
    kb,
    *,
    scope: str | None = None,
    only_unreproduced: bool = True,
    cfg: ReproductionConfig = ReproductionConfig(),
) -> dict[str, float]:
    """Mode-2 Sleep M-step: train the encoder on changing views + replay + multi-doc superposition, with optional
    held-out zero-shot encoder generalization check and convergence gating."""
    import random as _rnd
    r = _rnd.Random(int(cfg.seed))
    drifted = [e for e in kb.iter_drifted_entries(scope=scope, only_unreproduced=only_unreproduced) if e.get('text')]
    if not drifted:
        return {'entries': 0.0, 'steps': 0.0, 'initial_loss': 0.0, 'final_loss': 0.0, 'marked': 0.0}

    held_entries: list[dict] = []
    train_drifted = list(drifted)
    if float(cfg.held_fraction) > 0.0 and len(drifted) >= 3:
        n_held = max(1, int(round(len(drifted) * float(cfg.held_fraction))))
        order = list(range(len(drifted)))
        r.shuffle(order)
        held_set = set(order[:n_held])
        held_entries = [drifted[i] for i in sorted(held_set)]
        train_drifted = [drifted[i] for i in range(len(drifted)) if i not in held_set]

    replay: list[dict] = []
    if float(cfg.replay_ratio) > 0.0 and hasattr(kb, 'iter_replay_entries'):
        n_rep = max(1, int(round(len(train_drifted) * float(cfg.replay_ratio) / max(1e-3, 1.0 - float(cfg.replay_ratio)))))
        taken_ids = {(e['scope'], e['record_id']) for e in drifted}
        replay = [
            e for e in kb.iter_replay_entries(limit=n_rep, scope=scope)
            if e.get('text') and (e['scope'], e['record_id']) not in taken_ids
        ][:n_rep]

    all_entries = train_drifted + replay
    device = next(writer.parameters()).device
    weights = _entry_repro_weights(all_entries, device)

    held_before = eval_encoder_zero_shot_generalization(writer, engine, held_entries, max_tokens=cfg.max_tokens) if held_entries else None
    init_loss = final_loss = 0.0
    per_item = torch.zeros((len(all_entries),), dtype=torch.float32, device=device)
    for step in range(1, int(cfg.steps) + 1):
        optimizer.zero_grad(set_to_none=True)
        texts = [
            _sample_changing_view(e, r, span_drop_prob=cfg.span_drop_prob) if cfg.changing_views else e['text']
            for e in all_entries
        ]
        per_item, _has_var = _eval_repro_batch(
            writer, engine, all_entries, texts, key_weight=cfg.key_weight, max_tokens=cfg.max_tokens,
            min_repro_sigma=cfg.min_repro_sigma,
        )
        loss = (weights * per_item).sum()
        if float(cfg.superposition_weight) > 0.0 and len(all_entries) >= 2:
            sup_loss = superposition_reproduction_loss(
                writer, engine, all_entries, rng=r, pairs_count=cfg.superposition_pairs,
                key_weight=cfg.key_weight, max_tokens=max(cfg.max_tokens, 256),
                min_repro_sigma=cfg.min_repro_sigma,
            )
            if sup_loss is not None:
                loss = loss + float(cfg.superposition_weight) * sup_loss
        if step == 1:
            init_loss = float(loss.detach().item())
        loss.backward()
        if cfg.clip_norm > 0:
            torch.nn.utils.clip_grad_norm_(writer.parameters(), cfg.clip_norm)
        optimizer.step()
        final_loss = float(loss.detach().item())

    held_after = eval_encoder_zero_shot_generalization(writer, engine, held_entries, max_tokens=cfg.max_tokens) if held_entries else None

    marked = 0
    if cfg.mark_after:
        train_errs = per_item[:len(train_drifted)].detach().cpu().tolist()
        if cfg.converge_tol is None:
            done_pairs = [(e['scope'], e['record_id']) for e in train_drifted]
        else:
            done_pairs = [
                (e['scope'], e['record_id'])
                for e, err in zip(train_drifted, train_errs)
                if err <= float(cfg.converge_tol)
            ]
        if done_pairs:
            marked = kb.mark_reproduced(done_pairs)

    out = {
        'entries': float(len(train_drifted)),
        'replay_entries': float(len(replay)),
        'held_entries': float(len(held_entries)),
        'steps': float(cfg.steps),
        'initial_loss': init_loss,
        'final_loss': final_loss,
        'marked': float(marked),
    }
    if held_before is not None and held_after is not None:
        out['held_kl_before'] = float(held_before['held_kl'])
        out['held_kl_after'] = float(held_after['held_kl'])
        out['held_key_cos_after'] = float(held_after['held_key_cos'])
    return out


@dataclass(frozen=True)
class KBForwardGRPOConfig:
    clip_eps: float = 0.2
    kl_beta: float = 0.02
    entropy_bonus: float = 1e-4
    retrieval_temperature: float = 0.25
    clip_norm: float = 1.0
    min_log_sigma: float = -6.0
    max_log_sigma: float = 2.0


def kb_forward_only_grpo_step(
    mu: torch.Tensor,
    log_sigma: torch.Tensor,
    optimizer: torch.optim.Optimizer,
    rollouts: list[dict],
    *,
    prior_mu: torch.Tensor | None = None,
    prior_log_sigma: torch.Tensor | None = None,
    entry_key: torch.Tensor | None = None,
    query_vec: torch.Tensor | None = None,
    query_fn=None,
    candidate_keys: torch.Tensor | None = None,
    cfg: KBForwardGRPOConfig = KBForwardGRPOConfig(),
) -> dict[str, float]:
    """Mode-3A: Pure forward-only variational GRPO on the Knowledge Base (ZERO backprop through the 1.7B decoder!).

    Each rollout dict carries:
      - ``z_sample``: sampled KB latent vector ``[D_v]`` (or ``[M, D_v]``) used during forward inference
      - ``old_log_q``: scalar float ``log q_old(z_sample)`` recorded at rollout sampling time
      - ``reward``: scalar task outcome reward (binary pass/fail or graded partial credit)
      - ``group``: task ID for group-normalized advantage ``A_i``
      - optional ``retrieved_indices`` (1-D long tensor), ``old_ret_log_p`` (float), per-rollout ``query_key``
        (``[D_k]``), ``candidate_keys`` (``[N, D_k]``), and ``entry_candidate_idx`` (int) for stochastic retrieval RL
        that backpropagates directly into ``entry_key`` and (via ``query_fn``) into ``NativeQueryProjector`` / ``query_Q``.
    """
    from .variational_kb import clamp_log_sigma, gaussian_log_prob, kl_divergence, plackett_luce_log_prob

    if not rollouts:
        raise ValueError('kb_forward_only_grpo_step requires at least one rollout')
    device = mu.device
    adv = _group_advantages(rollouts, device)
    if float(adv.abs().max().item()) < 1e-8:
        return {'skipped_zero_spread': 1.0, 'pg_loss': 0.0, 'kl_loss': 0.0, 'mean_ratio': 1.0, 'retrieval_rollouts': 0.0}

    optimizer.zero_grad(set_to_none=True)
    ls_clamped = clamp_log_sigma(log_sigma, min_log_sigma=cfg.min_log_sigma, max_log_sigma=cfg.max_log_sigma)
    new_lps = []
    old_lps = []
    retrieval_rollouts = 0
    variational_rollouts = 0
    for r in rollouts:
        use_var_r = bool(r.get('sample_variational', True)) and (r.get('old_log_q') is not None)
        lp_total: torch.Tensor | None = None
        old_lp = 0.0
        if use_var_r:
            z_i = r['z_sample'].detach().to(device=device, dtype=torch.float32)
            lp_total = gaussian_log_prob(
                z_i, mu, ls_clamped, min_log_sigma=cfg.min_log_sigma, max_log_sigma=cfg.max_log_sigma,
            ).sum()
            old_lp = float(r['old_log_q'])
            variational_rollouts += 1
        q_i = query_fn(r) if query_fn is not None else None
        if q_i is None:
            q_i = r.get('query_key') if r.get('query_key') is not None else query_vec
        ck_i = r.get('candidate_keys') if r.get('candidate_keys') is not None else candidate_keys
        if (
            r.get('retrieved_indices') is not None
            and q_i is not None
            and ck_i is not None
        ):
            q_t = q_i.to(device=device, dtype=torch.float32)
            ck_t = ck_i.to(device=device, dtype=torch.float32)
            cand_idx = r.get('entry_candidate_idx')
            if entry_key is not None and cand_idx is not None:
                c_idx = int(cand_idx)
                if 0 <= c_idx < int(ck_t.shape[0]):
                    parts = []
                    if c_idx > 0:
                        parts.append(ck_t[:c_idx])
                    parts.append(entry_key.to(device=device, dtype=torch.float32).reshape(1, -1))
                    if c_idx + 1 < int(ck_t.shape[0]):
                        parts.append(ck_t[c_idx + 1:])
                    ck_t = torch.cat(parts, dim=0)
            scores = F.normalize(ck_t, dim=-1) @ F.normalize(q_t, dim=-1)
            ret_idx = r['retrieved_indices'].to(device=device, dtype=torch.long)
            temperature = float(r.get('retrieval_temperature', cfg.retrieval_temperature))
            if not math.isfinite(temperature) or temperature <= 0.0:
                raise ValueError('KB retrieval replay requires positive finite retrieval_temperature')
            old_ret_log_p = r.get('old_ret_log_p')
            if old_ret_log_p is None or not math.isfinite(float(old_ret_log_p)):
                raise ValueError('KB retrieval replay requires finite old_ret_log_p')
            lp_ret = plackett_luce_log_prob(scores, ret_idx, temperature=temperature)
            lp_total = lp_ret if lp_total is None else (lp_total + lp_ret)
            old_lp = old_lp + float(old_ret_log_p)
            retrieval_rollouts += 1
        if lp_total is None:
            raise ValueError(
                'Rollout has neither variational sampling (sample_variational=True with old_log_q) '
                'nor retrieval sampling (retrieved_indices + query + candidate_keys)'
            )
        new_lps.append(lp_total)
        old_lps.append(old_lp)

    new_lp_t = torch.stack(new_lps, dim=0)
    old_lp_t = torch.tensor(old_lps, dtype=torch.float32, device=device)
    log_ratio = (new_lp_t - old_lp_t).clamp(-10.0, 10.0)
    ratio = torch.exp(log_ratio)
    clipped = torch.clamp(ratio, 1.0 - float(cfg.clip_eps), 1.0 + float(cfg.clip_eps))
    pg_loss = -torch.minimum(ratio * adv, clipped * adv).mean()

    kl_loss = torch.zeros((), dtype=torch.float32, device=device)
    entropy = torch.zeros((), dtype=torch.float32, device=device)
    if variational_rollouts > 0:
        if float(cfg.kl_beta) > 0.0:
            kl_loss = kl_divergence(
                mu.unsqueeze(0) if mu.ndim == 1 else mu,
                ls_clamped.unsqueeze(0) if ls_clamped.ndim == 1 else ls_clamped,
                prior_mu=None if prior_mu is None else (prior_mu.unsqueeze(0) if prior_mu.ndim == 1 else prior_mu),
                prior_log_sigma=(
                    None if prior_log_sigma is None
                    else (prior_log_sigma.unsqueeze(0) if prior_log_sigma.ndim == 1 else prior_log_sigma)
                ),
                reduction='mean',
                dim_reduction='mean',
            )
        entropy = (ls_clamped + 0.5 * (1.0 + torch.log(torch.tensor(2.0 * 3.141592653589793, device=device)))).mean()
    total = pg_loss + float(cfg.kl_beta) * kl_loss - float(cfg.entropy_bonus) * entropy
    total.backward()
    if cfg.clip_norm > 0:
        params = [p for g in optimizer.param_groups for p in g['params'] if p.grad is not None]
        if params:
            torch.nn.utils.clip_grad_norm_(params, cfg.clip_norm)
    optimizer.step()
    with torch.no_grad():
        if variational_rollouts > 0:
            log_sigma.copy_(clamp_log_sigma(log_sigma, min_log_sigma=cfg.min_log_sigma, max_log_sigma=cfg.max_log_sigma))
        if entry_key is not None:
            entry_key.copy_(F.normalize(entry_key, dim=-1))
    return {
        'skipped_zero_spread': 0.0,
        'total_loss': float(total.detach().item()),
        'pg_loss': float(pg_loss.detach().item()),
        'kl_loss': float(kl_loss.detach().item()),
        'mean_ratio': float(ratio.detach().mean().item()),
        'mean_sigma': float(torch.exp(log_sigma.detach()).mean().item()),
        'variational_rollouts': float(variational_rollouts),
        'retrieval_rollouts': float(retrieval_rollouts),
    }


@dataclass(frozen=True)
class KBActionDistillConfig:
    kl_beta: float = 1e-3
    free_bits: float = 0.002
    prior_sigma: float = 0.25
    adv_clip: float = 5.0
    mode: str = 'reverse_kl_pg'   # 'reverse_kl_pg' | 'logp_mse'
    clip_norm: float = 1.0


def kb_action_distill_step(
    writer,
    engine,
    optimizer: torch.optim.Optimizer,
    batch: list[dict],
    student_action_logps_fn,
    *,
    cfg: KBActionDistillConfig = KBActionDistillConfig(),
    max_tokens: int = 128,
) -> dict[str, float]:
    """Mode-3B: Per-token on-policy distillation on ACTION / CODE tokens ONLY into the variational KB.

    Explicitly enforces ``action_mask`` so teacher log-probabilities NEVER score or penalize student ``<think>``
    reasoning tokens (preventing surface-style mismatch while providing dense per-token coding knowledge signal).

    Each batch item carries:
      - ``source_text``: KB source text encoded into variational ``(mu, log_sigma, k)``
      - ``teacher_token_logps``: ``[T]`` teacher log-probs on the student's own rollout tokens
      - ``action_mask``: ``[T]`` bool/float mask (1.0 on code/tool/answer tokens, 0.0 on prompt & ``<think>``)
      - ``target``: opaque payload forwarded to ``student_action_logps_fn(z_kb, log_sigma_kb, k_kb, batch) -> [B, T]``
    """
    from .variational_kb import kl_divergence, precision_confidence, reparameterize

    if not batch:
        raise ValueError('kb_action_distill_step requires a non-empty batch')
    if cfg.mode not in ('reverse_kl_pg', 'logp_mse'):
        raise ValueError(f"mode must be 'reverse_kl_pg' or 'logp_mse', got {cfg.mode!r}")

    optimizer.zero_grad(set_to_none=True)
    source_texts = [str(item['source_text']) for item in batch]
    if hasattr(writer, 'encode_experience_distribution') and bool(getattr(writer, 'variational', False)):
        mu_kb, log_sigma_kb, k_kb = writer.encode_experience_distribution(engine, source_texts, max_tokens=max_tokens)
        eff_max_ls = float(getattr(writer, 'max_log_sigma', -0.5))
        z_kb, _eps, _log_q = reparameterize(mu_kb, log_sigma_kb, sample=True, max_log_sigma=eff_max_ls)
        kl_loss = kl_divergence(
            mu_kb, log_sigma_kb, prior_sigma=cfg.prior_sigma, free_bits=cfg.free_bits,
            max_log_sigma=eff_max_ls, reduction='mean', dim_reduction='mean', unit_rms_mu=True,
        )
        mean_sigma = float(torch.exp(log_sigma_kb.detach()).mean().item())
        mean_prec = float(precision_confidence(log_sigma_kb.detach(), ref_sigma=1.0).mean().item())
    else:
        z_kb, k_kb = writer.encode_experience_texts(engine, source_texts, max_tokens=max_tokens)
        log_sigma_kb = None
        kl_loss = torch.zeros((), dtype=torch.float32, device=z_kb.device)
        mean_sigma = 0.0
        mean_prec = 1.0

    student_lps = student_action_logps_fn(z_kb, log_sigma_kb, k_kb, batch)  # list[Tensor[T_i]] or Tensor[B, T]
    per_item_losses = []
    total_action_tokens = 0.0
    for idx, item in enumerate(batch):
        s_lp = student_lps[idx].float()
        t_lp = item['teacher_token_logps'].detach().to(device=s_lp.device, dtype=torch.float32)
        mask = item['action_mask'].detach().to(device=s_lp.device, dtype=torch.float32)
        if s_lp.shape != t_lp.shape or s_lp.shape != mask.shape:
            raise ValueError(f'shape mismatch at item {idx}: student={tuple(s_lp.shape)} teacher={tuple(t_lp.shape)} mask={tuple(mask.shape)}')
        mass = mask.sum()
        if float(mass.item()) <= 0.0:
            raise ValueError(f'item {idx} has zero active action tokens (check action_mask)')
        total_action_tokens += float(mass.item())
        if cfg.mode == 'logp_mse':
            item_loss = ((s_lp - t_lp).pow(2) * mask).sum() / mass
        else:
            # Per-token on-policy advantage: positive when teacher rates the student's action token higher than
            # the frozen student did (missing coding/API knowledge!), zero gradient on already-known boilerplate.
            tok_adv = (t_lp - s_lp.detach()).clamp(-float(cfg.adv_clip), float(cfg.adv_clip))
            item_loss = (-(tok_adv * s_lp) * mask).sum() / mass
        per_item_losses.append(item_loss)

    distill_loss = torch.stack(per_item_losses, dim=0).mean()
    total = distill_loss + float(cfg.kl_beta) * kl_loss
    total.backward()
    if cfg.clip_norm > 0:
        params = [p for g in optimizer.param_groups for p in g['params'] if p.grad is not None]
        if params:
            torch.nn.utils.clip_grad_norm_(params, cfg.clip_norm)
    optimizer.step()
    return {
        'total_loss': float(total.detach().item()),
        'distill_loss': float(distill_loss.detach().item()),
        'kl_loss': float(kl_loss.detach().item()),
        'action_tokens': total_action_tokens,
        'mean_sigma': mean_sigma,
        'mean_precision': mean_prec,
    }
