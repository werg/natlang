"""Exact finite decision proper scores shared by service objective backends."""
import math


def decision_loss(scores, *, rule, probabilities=None, rewards=None,
                  margin_weight=0.0, margin_target=2.0, brier_weight=0.0):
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
                                  brier_weight=brier_weight)


def decision_loss_to_goal(scores, goal, *, rule,
                          margin_weight=0.0, margin_target=2.0, brier_weight=0.0):
    """Same proper score with an already computed, stopped teacher target."""
    import torch
    if (not torch.is_tensor(goal) or goal.shape != scores.shape or not torch.isfinite(goal).all()
            or (goal < 0).any() or not (goal.sum() > 0)):
        raise ValueError('decision teacher needs finite nonnegative aligned probabilities with positive mass')
    return _proper_decision_score(scores, goal, rule,
                                  margin_weight=margin_weight, margin_target=margin_target,
                                  brier_weight=brier_weight)


def _proper_decision_score(scores, goal, rule, *,
                           margin_weight=0.0, margin_target=2.0, brier_weight=0.0):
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
        true_idx = int(goal.detach().argmax().item())
        other_mask = torch.arange(scores.numel(), device=scores.device) != true_idx
        margin = scores[true_idx] - scores[other_mask].max()
        loss = loss + float(margin_weight) * torch.relu(scores.new_tensor(float(margin_target)) - margin)
    if brier_weight > 0.0:
        probs = stable_softmax.softmax(scores, 0).to(scores.dtype)
        loss = loss + float(brier_weight) * ((probs - goal) ** 2).sum()
    return loss


def decision_metrics(scores, goal):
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
        true_idx = int(g.argmax().item())
        if s.numel() >= 2:
            other_max = float(s[torch.arange(s.numel(), device=s.device) != true_idx].max().item())
            margin = float(s[true_idx].item() - other_max)
        else:
            margin = 0.0
        correct = int(int(s.argmax().item()) == true_idx)
        return {'ce': ce, 'margin': margin, 'brier': brier, 'correct': correct}



def option_sequence_scores(sequence_scores, owner, options):
    """Per option the logsumexp of its sequences' log-probabilities (a split-tokenized readout scores an option as all
    the token sequences that write it, ``serve.native_learning.decision_sequences``). ``sequence_scores`` [n] (torch),
    ``owner`` the option index of each sequence, ``options`` the number of options. An option with one sequence keeps
    its score exactly."""
    import torch
    owner = torch.as_tensor(list(owner), dtype=torch.long, device=sequence_scores.device)
    if owner.numel() == options and bool((owner == torch.arange(options, device=owner.device)).all()):
        return sequence_scores
    high = torch.full((options,), float('-inf'), dtype=sequence_scores.dtype, device=sequence_scores.device)
    high = high.scatter_reduce(0, owner, sequence_scores.detach(), 'amax')
    mass = torch.zeros_like(high).index_add(0, owner, (sequence_scores - high[owner]).exp())
    return high + mass.log()


def sequence_owner(options, alternatives):
    """The option index of each sequence of ``options`` canonical continuations followed by their ``alternatives``
    (per option a list), the order the scorers and learners lay them out."""
    return list(range(options)) + [index for index, alts in enumerate(alternatives or ()) for _ in alts]
