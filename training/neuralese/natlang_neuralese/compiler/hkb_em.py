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
    free_bits: float = 0.5
    prior_sigma: float = 1.0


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
        z_kb, _eps, _log_q = reparameterize(mu_kb, log_sigma_kb, sample=True)
        kl_loss = kl_divergence(
            mu_kb, log_sigma_kb, prior_sigma=cfg.prior_sigma, free_bits=cfg.free_bits, reduction='mean',
        )
        mean_sigma = float(torch.exp(log_sigma_kb.detach()).mean().item())
        mean_prec = float(precision_confidence(log_sigma_kb.detach(), ref_sigma=cfg.prior_sigma).mean().item())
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
    init_log_sigma: float = -2.0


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
                                     prior_log_sigma=ls0.unsqueeze(0), reduction='mean')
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


def reproduction_loss(
    writer,
    engine,
    kb,
    *,
    scope: str | None = None,
    only_unreproduced: bool = True,
    key_weight: float = 0.5,
    max_tokens: int = 128,
) -> tuple[torch.Tensor | None, list[tuple[str, str]], dict[str, float]]:
    """Differentiable M-step reproduction loss over unreproduced drifted KB entries.

    Returns ``(loss_tensor, pairs, stats)`` WITHOUT stepping any optimizer so callers like ``run_t2.py`` can
    backpropagate reproduction directly into their single ``MasterAdamW`` (avoiding dual FP32-master-copy conflicts).
    """
    entries = [e for e in kb.iter_drifted_entries(scope=scope, only_unreproduced=only_unreproduced) if e.get('text')]
    if not entries:
        return None, [], {'entries': 0.0, 'loss': 0.0}
    texts = [e['text'] for e in entries]
    device = next(writer.parameters()).device
    target_z = torch.stack([e['value'].to(device=device, dtype=torch.float32) for e in entries], dim=0)
    target_k = F.normalize(torch.stack([e['key'].to(device=device, dtype=torch.float32) for e in entries], dim=-1 if False else 0), dim=-1)
    weights = torch.tensor([max(1e-3, float(e.get('strength', 1.0))) for e in entries], dtype=torch.float32, device=device)
    weights = weights / weights.sum()
    has_var = (
        hasattr(writer, 'encode_experience_distribution')
        and bool(getattr(writer, 'variational', False))
        and any(e.get('log_sigma') is not None for e in entries)
    )
    if has_var:
        from .variational_kb import kl_divergence
        pred_mu, pred_ls, pred_k = writer.encode_experience_distribution(engine, texts, max_tokens=max_tokens)
        val_errs = []
        for idx, e in enumerate(entries):
            if e.get('log_sigma') is not None:
                t_ls = e['log_sigma'].to(device=device, dtype=torch.float32)
                # Forward KL(q_entry || q_writer) normalized per dimension so scale aligns with MSE/cosine
                kl_i = kl_divergence(
                    target_z[idx:idx + 1], t_ls.unsqueeze(0),
                    prior_mu=pred_mu[idx:idx + 1], prior_log_sigma=pred_ls[idx:idx + 1],
                    reduction='none',
                ).squeeze(0) / float(max(1, target_z.shape[-1]))
                val_errs.append(kl_i)
            else:
                val_errs.append((pred_mu[idx] - target_z[idx]).pow(2).mean())
        val_err = torch.stack(val_errs, dim=0)
    else:
        pred_z, pred_k = writer.encode_experience_texts(engine, texts, max_tokens=max_tokens)
        val_err = (pred_z - target_z).pow(2).mean(dim=-1)
    key_err = 1.0 - (F.normalize(pred_k, dim=-1) * target_k).sum(dim=-1)
    loss = (weights * (val_err + float(key_weight) * key_err)).sum()
    pairs = [(e['scope'], e['record_id']) for e in entries]
    return loss, pairs, {'entries': float(len(entries)), 'loss': float(loss.detach().item()), 'variational': float(1.0 if has_var else 0.0)}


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
    """Mode-2 M-step: train the hindsight encoder to reproduce drifted, execution-learned on-disk KB entries."""
    entries = [e for e in kb.iter_drifted_entries(scope=scope, only_unreproduced=only_unreproduced) if e.get('text')]
    if not entries:
        return {'entries': 0.0, 'steps': 0.0, 'initial_loss': 0.0, 'final_loss': 0.0, 'marked': 0.0}

    texts = [e['text'] for e in entries]
    device = next(writer.parameters()).device
    target_z = torch.stack([e['value'].to(device=device, dtype=torch.float32) for e in entries], dim=0)
    target_k = F.normalize(torch.stack([e['key'].to(device=device, dtype=torch.float32) for e in entries], dim=0), dim=-1)
    weights = torch.tensor([max(1e-3, float(e.get('strength', 1.0))) for e in entries], dtype=torch.float32, device=device)
    weights = weights / weights.sum()

    init_loss = final_loss = 0.0
    per_item = torch.zeros((len(entries),), dtype=torch.float32, device=device)
    for step in range(1, int(cfg.steps) + 1):
        optimizer.zero_grad(set_to_none=True)
        pred_z, pred_k = writer.encode_experience_texts(engine, texts, max_tokens=cfg.max_tokens)
        val_err = (pred_z - target_z).pow(2).mean(dim=-1)
        key_err = 1.0 - (F.normalize(pred_k, dim=-1) * target_k).sum(dim=-1)
        per_item = val_err + float(cfg.key_weight) * key_err
        loss = (weights * per_item).sum()
        if step == 1:
            init_loss = float(loss.detach().item())
        loss.backward()
        if cfg.clip_norm > 0:
            torch.nn.utils.clip_grad_norm_(writer.parameters(), cfg.clip_norm)
        optimizer.step()
        final_loss = float(loss.detach().item())

    marked = 0
    if cfg.mark_after:
        if cfg.converge_tol is None:
            done_pairs = [(e['scope'], e['record_id']) for e in entries]
        else:
            done_pairs = [
                (e['scope'], e['record_id'])
                for e, err in zip(entries, per_item.detach().cpu().tolist())
                if err <= float(cfg.converge_tol)
            ]
        if done_pairs:
            marked = kb.mark_reproduced(done_pairs)

    return {
        'entries': float(len(entries)),
        'steps': float(cfg.steps),
        'initial_loss': init_loss,
        'final_loss': final_loss,
        'marked': float(marked),
    }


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
    query_vec: torch.Tensor | None = None,
    candidate_keys: torch.Tensor | None = None,
    cfg: KBForwardGRPOConfig = KBForwardGRPOConfig(),
) -> dict[str, float]:
    """Mode-3A: Pure forward-only variational GRPO on the Knowledge Base (ZERO backprop through the 1.7B decoder!).

    Each rollout dict carries:
      - ``z_sample``: sampled KB latent vector ``[D_v]`` (or ``[M, D_v]``) used during forward inference
      - ``old_log_q``: scalar float ``log q_old(z_sample)`` recorded at rollout sampling time
      - ``reward``: scalar task outcome reward (binary pass/fail or graded partial credit)
      - ``group``: task ID for group-normalized advantage ``A_i``
      - optional ``retrieved_indices`` (1-D long tensor) + ``old_ret_log_p`` (float) for stochastic retrieval RL
    """
    from .variational_kb import clamp_log_sigma, gaussian_log_prob, kl_divergence, plackett_luce_log_prob

    if not rollouts:
        raise ValueError('kb_forward_only_grpo_step requires at least one rollout')
    device = mu.device
    adv = _group_advantages(rollouts, device)
    if float(adv.abs().max().item()) < 1e-8:
        return {'skipped_zero_spread': 1.0, 'pg_loss': 0.0, 'kl_loss': 0.0, 'mean_ratio': 1.0}

    optimizer.zero_grad(set_to_none=True)
    ls_clamped = clamp_log_sigma(log_sigma, min_log_sigma=cfg.min_log_sigma, max_log_sigma=cfg.max_log_sigma)
    new_lps = []
    old_lps = []
    for r in rollouts:
        z_i = r['z_sample'].detach().to(device=device, dtype=torch.float32)
        lp_z = gaussian_log_prob(
            z_i, mu, ls_clamped, min_log_sigma=cfg.min_log_sigma, max_log_sigma=cfg.max_log_sigma,
        ).sum()
        old_lp = float(r['old_log_q'])
        if (
            r.get('retrieved_indices') is not None
            and query_vec is not None
            and candidate_keys is not None
        ):
            scores = F.normalize(candidate_keys.float(), dim=-1) @ F.normalize(query_vec.float(), dim=-1)
            lp_ret = plackett_luce_log_prob(scores, r['retrieved_indices'], temperature=cfg.retrieval_temperature)
            lp_z = lp_z + lp_ret
            old_lp = old_lp + float(r.get('old_ret_log_p', 0.0))
        new_lps.append(lp_z)
        old_lps.append(old_lp)

    new_lp_t = torch.stack(new_lps, dim=0)
    old_lp_t = torch.tensor(old_lps, dtype=torch.float32, device=device)
    log_ratio = (new_lp_t - old_lp_t).clamp(-10.0, 10.0)
    ratio = torch.exp(log_ratio)
    clipped = torch.clamp(ratio, 1.0 - float(cfg.clip_eps), 1.0 + float(cfg.clip_eps))
    pg_loss = -torch.minimum(ratio * adv, clipped * adv).mean()

    kl_loss = torch.zeros((), dtype=torch.float32, device=device)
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
        log_sigma.copy_(clamp_log_sigma(log_sigma, min_log_sigma=cfg.min_log_sigma, max_log_sigma=cfg.max_log_sigma))
    return {
        'skipped_zero_spread': 0.0,
        'total_loss': float(total.detach().item()),
        'pg_loss': float(pg_loss.detach().item()),
        'kl_loss': float(kl_loss.detach().item()),
        'mean_ratio': float(ratio.detach().mean().item()),
        'mean_sigma': float(torch.exp(log_sigma.detach()).mean().item()),
    }


@dataclass(frozen=True)
class KBActionDistillConfig:
    kl_beta: float = 1e-3
    free_bits: float = 0.5
    prior_sigma: float = 1.0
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
        z_kb, _eps, _log_q = reparameterize(mu_kb, log_sigma_kb, sample=True)
        kl_loss = kl_divergence(
            mu_kb, log_sigma_kb, prior_sigma=cfg.prior_sigma, free_bits=cfg.free_bits, reduction='mean',
        )
        mean_sigma = float(torch.exp(log_sigma_kb.detach()).mean().item())
        mean_prec = float(precision_confidence(log_sigma_kb.detach(), ref_sigma=cfg.prior_sigma).mean().item())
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
