"""Exact finite decision proper scores shared by service objective backends."""
import math


SOFT_MARGIN_MODES = ('scale_by_gap', 'off', 'raw')


def decision_loss(scores, *, rule, probabilities=None, rewards=None,
                  margin_weight=0.0, margin_target=2.0, brier_weight=0.0, label=None,
                  soft_margin_mode: str = 'scale_by_gap'):
    """One finite-decision equation shared by native and legacy readouts."""
    if rule == 'expectedReward':
        if not isinstance(rewards, list) or len(rewards) != scores.numel() or any(
                type(value) not in (int, float) or not math.isfinite(value) for value in rewards):
            raise ValueError('expectedReward needs finite rewards, one per option')
        from .stable_softmax import softmax
        return -(softmax(scores, 0).to(scores.dtype) * scores.new_tensor(rewards)).sum()
    if not isinstance(probabilities, list) or len(probabilities) != scores.numel() or any(
            type(value) not in (int, float) or not math.isfinite(value) or value < 0 for value in probabilities
            ) or sum(probabilities) <= 0:
        raise ValueError('decision needs nonnegative finite target probabilities with positive total mass')
    return _proper_decision_score(scores, scores.new_tensor(probabilities), rule,
                                  margin_weight=margin_weight, margin_target=margin_target,
                                  brier_weight=brier_weight, label=label,
                                  soft_margin_mode=soft_margin_mode)


def decision_loss_to_goal(scores, goal, *, rule,
                          margin_weight=0.0, margin_target=2.0, brier_weight=0.0, label=None,
                          soft_margin_mode: str = 'scale_by_gap'):
    """Same proper score with an already computed, stopped teacher target."""
    import torch
    if (not torch.is_tensor(goal) or goal.shape != scores.shape or not torch.isfinite(goal).all()
            or (goal < 0).any() or not (goal.sum() > 0)):
        raise ValueError('decision teacher needs finite nonnegative aligned probabilities with positive mass')
    return _proper_decision_score(scores, goal, rule,
                                  margin_weight=margin_weight, margin_target=margin_target,
                                  brier_weight=brier_weight, label=label,
                                  soft_margin_mode=soft_margin_mode)


def _resolve_true_index(goal, num_options: int, label=None) -> int:
    if label is not None:
        idx = int(label)
        if not 0 <= idx < num_options:
            raise ValueError(f'decision label {idx} out of range for {num_options} options')
        return idx
    return int(goal.detach().argmax().item())


def _proper_decision_score(scores, goal, rule, *,
                           margin_weight=0.0, margin_target=2.0, brier_weight=0.0, label=None,
                           soft_margin_mode: str = 'scale_by_gap'):
    # Static public probabilities are already validated on CPU; do not add GPU
    # synchronization to that existing path for the dynamic-teacher mechanism.
    import torch
    from . import stable_softmax
    if margin_weight < 0 or not math.isfinite(margin_weight):
        raise ValueError('margin_weight must be finite and nonnegative')
    if brier_weight < 0 or not math.isfinite(brier_weight):
        raise ValueError('brier_weight must be finite and nonnegative')
    if not math.isfinite(margin_target):
        raise ValueError('margin_target must be finite')
    if soft_margin_mode not in SOFT_MARGIN_MODES:
        raise ValueError(f'soft_margin_mode must be one of {SOFT_MARGIN_MODES}, got {soft_margin_mode!r}')
    goal = goal / goal.sum()
    if rule == 'logLoss':
        if goal.requires_grad or stable_softmax.active_policy() != stable_softmax.POLICY:
            loss = -(goal * scores.log_softmax(0)).sum()
        else:
            # Soft-target CE with the cancellation-free gradient (teacher goals near agreement).
            loss = stable_softmax.soft_cross_entropy(scores[None], goal.log()[None])[0].to(scores.dtype)
    else:
        logp = stable_softmax.log_softmax(scores, 0).to(scores.dtype)
        if rule == 'brier':
            loss = ((logp.exp() - goal) ** 2).sum()
        elif rule == 'rps':
            loss = ((logp.exp().cumsum(0) - goal.cumsum(0))[:-1] ** 2).sum() / max(1, scores.numel() - 1)
        else:
            raise ValueError('decision rule must be logLoss, brier, rps or expectedReward')
    if margin_weight > 0.0 and scores.numel() >= 2:
        eff_target: float | None = float(margin_target)
        if soft_margin_mode != 'raw':
            top2 = torch.topk(goal.detach().float(), k=2).values
            p_top1 = float(top2[0].item())
            p_top2 = float(top2[1].item())
            if p_top1 < 1.0 - 1e-6:
                if soft_margin_mode == 'off':
                    eff_target = None
                else:
                    gap = math.log(p_top1 / max(p_top2, 1e-9))
                    scaled = min(float(margin_target), max(0.0, gap))
                    eff_target = scaled if scaled > 1e-6 else None
        if eff_target is not None:
            true_idx = _resolve_true_index(goal, scores.numel(), label=label)
            other_mask = torch.arange(scores.numel(), device=scores.device) != true_idx
            margin = scores[true_idx] - scores[other_mask].max()
            loss = loss + float(margin_weight) * torch.relu(scores.new_tensor(eff_target) - margin)
    if brier_weight > 0.0:
        probs = stable_softmax.softmax(scores, 0).to(scores.dtype)
        loss = loss + float(brier_weight) * ((probs - goal) ** 2).sum()
    return loss


def decision_metrics(scores, goal, *, label=None):
    """Detached decision quality & calibration metrics: CE, logit margin, Brier score, and top-1 correctness."""
    import torch
    from . import stable_softmax
    with torch.no_grad():
        s = scores.detach().float()
        g = (goal.detach().to(device=s.device, dtype=torch.float32) if torch.is_tensor(goal)
             else torch.as_tensor(goal, dtype=torch.float32, device=s.device))
        g = g / g.sum()
        logp = stable_softmax.log_softmax(s, 0)
        probs = logp.exp()
        ce = float(-(g * logp).sum().item())
        brier = float(((probs - g) ** 2).sum().item())
        true_idx = _resolve_true_index(g, s.numel(), label=label)
        if s.numel() >= 2:
            other_max = float(s[torch.arange(s.numel(), device=s.device) != true_idx].max().item())
            margin = float(s[true_idx].item() - other_max)
        else:
            margin = 0.0
        correct = int(int(s.argmax().item()) == true_idx)
        return {'ce': ce, 'margin': margin, 'brier': brier, 'correct': correct}


def hidden_distillation_loss(h_student, h_teacher, *, mse_weight: float = 0.1, eps: float = 1e-8):
    """FP32 feature distillation loss aligning student and teacher pre-lm_head hidden vectors.

    Computes ``(1 - cosine_similarity(h_student, h_teacher)) + mse_weight * mse(h_student, h_teacher)``
    in FP32 so both direction and norm match for the shared ``lm_head`` projection.
    Accepts 1D ``[D]`` or 2D ``[B, D]`` tensors and returns a scalar FP32 tensor.
    """
    import torch
    import torch.nn.functional as F
    if not torch.is_tensor(h_student):
        raise TypeError('h_student must be a torch.Tensor')
    s = h_student.float()
    t = (h_teacher.detach().to(device=s.device, dtype=torch.float32) if torch.is_tensor(h_teacher)
         else torch.as_tensor(h_teacher, dtype=torch.float32, device=s.device))
    if s.shape != t.shape:
        raise ValueError(f'hidden_distillation_loss shape mismatch: student {tuple(s.shape)} vs teacher {tuple(t.shape)}')
    if s.ndim == 1:
        s = s.unsqueeze(0)
        t = t.unsqueeze(0)
    elif s.ndim != 2:
        raise ValueError(f'hidden_distillation_loss expects 1D or 2D tensors, got shape {tuple(s.shape)}')
    if mse_weight < 0 or not math.isfinite(mse_weight):
        raise ValueError(f'mse_weight must be finite and nonnegative, got {mse_weight}')
    cos = F.cosine_similarity(s, t, dim=-1, eps=float(eps))
    cos_loss = (1.0 - cos).mean()
    mse_loss = F.mse_loss(s, t, reduction='mean')
    return cos_loss + float(mse_weight) * mse_loss



def decision_forward_key(row):
    """Only share a forward when tokenizations and imported state producers agree."""
    import numpy as np

    def tokens(value):
        if isinstance(value, list) and value and isinstance(value[0], (list, np.ndarray)):
            return tuple(tokens(seq) for seq in value)
        return np.asarray(value, dtype=np.int64).tobytes()

    def imports(value):
        return tuple((int(start), key) for start, key in value.get('imports') or ())

    sources = tuple((key, tokens(src['ids']), src['start'], src['stop'], bool(src.get('frozen')), imports(src))
                    for key, src in sorted((row.get('sources') or {}).items()))
    return (tokens(row['prompt']), tuple(tokens(o) for o in row['options']),
            tuple(tuple(tokens(a) for a in alts) for alts in row.get('alternatives') or ()),
            imports(row), sources)


def option_sequence_scores(sequence_scores, owner, options):
    """Per option the logsumexp of its sequences' log-probabilities (a split-tokenized readout scores an option as all
    the token sequences that write it, ``serve.native_learning.decision_sequences``). ``sequence_scores`` [n] (torch),
    ``owner`` the option index of each sequence, ``options`` the number of options. An option with one sequence keeps
    its score exactly."""
    import torch
    owner = list(owner)
    if owner == list(range(options)):
        return sequence_scores
    if sequence_scores.device.type == 'tpu':
        # Static slices avoid the TPU scatter backward for alternative tokenizations.
        return torch.stack([torch.logsumexp(torch.stack([sequence_scores[i] for i, k in enumerate(owner)
                                                        if k == option]), dim=0) for option in range(options)])
    owner = torch.as_tensor(owner, dtype=torch.long, device=sequence_scores.device)
    high = torch.full((options,), float('-inf'), dtype=sequence_scores.dtype, device=sequence_scores.device)
    high = high.scatter_reduce(0, owner, sequence_scores.detach(), 'amax')
    mass = torch.zeros_like(high).index_add(0, owner, (sequence_scores - high[owner]).exp())
    return high + mass.log()


def sequence_owner(options, alternatives):
    """The option index of each sequence of ``options`` canonical continuations followed by their ``alternatives``
    (per option a list), the order the scorers and learners lay them out."""
    return list(range(options)) + [index for index, alts in enumerate(alternatives or ()) for _ in alts]
