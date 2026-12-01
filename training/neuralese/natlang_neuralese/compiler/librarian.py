"""Natlang Librarian: discrete KB curation coupled with variational spatial memory & the Mode-P Compiler.

Splits long-term knowledge curation cleanly between what each component does best:
- **Fast index ("where"):** queries ``ScopedExperienceKB`` in the pre-warmed ``000000002`` 128-d key space (using
  either ``NativeQueryProjector`` on LFM3 taps or ``PplxWarmstartWriter``) to fetch the top-K nearest existing entries.
- **Discrete edit decision ("what"):** runs a 1-call Decision Head / finite-returns prompt choosing
  ``SKIP | ADD_NEW | MERGE:<idx> | REPLACE:<idx>`` (bootstrapped from real counterfactual sibling-task lift, never
  synthetic toy worlds).
- **Bayesian spatial update ("how"):** encodes the curated lesson via the variational writer /
  ``NativeExperienceProjector`` into ``(mu, log_sigma, key)``:
    - ``ADD_NEW`` admits a new variational entry + initial view in ``experience_views``.
    - ``MERGE`` applies exact closed-form Bayesian product-of-Gaussians fusion
      (``prec_new = prec_old + prec_obs``, ``mu_new = (prec_old * mu_old + prec_obs * mu_obs) / prec_new``) so
      consistent multi-episode evidence automatically tightens ``sigma`` (raising the entry's precision gate weight in
      ``CompiledSiteHead``) while appending the new changing view to ``experience_views``.
    - ``REPLACE`` updates an outdated/incorrect entry with the verified repair and records the repair view.
    - ``SKIP`` avoids KB clutter (optionally appending a view when positive lift confirms an existing entry).

Composed cleanly with ``PerCallNeuralHKBCompiler`` through the shared ``000000002`` variational KB space
``Z = [z_site, z_kb, null]`` — supporting both pure local-context KB updates (``adapter=False``) and full
compiled-site + KB specialization (``adapter=True``).
"""
from __future__ import annotations

import hashlib
import math
from dataclasses import dataclass
from typing import Callable

import torch
import torch.nn.functional as F

from .hkb_bridge import ExperienceEntry, RetrievedExperience, ScopedExperienceKB, record_key
from .variational_kb import clamp_log_sigma

LIBRARIAN_ACTIONS = ('SKIP', 'ADD_NEW', 'MERGE', 'REPLACE')


@dataclass(frozen=True)
class LibrarianDecision:
    action: str                                  # 'SKIP' | 'ADD_NEW' | 'MERGE' | 'REPLACE'
    lesson_text: str
    target_record_id: str | None = None
    target_scope: str | None = None
    confidence: float = 1.0
    neighbors: tuple[RetrievedExperience, ...] = ()


def bayesian_merge_gaussians(
    mu_old: torch.Tensor,
    log_sigma_old: torch.Tensor,
    mu_obs: torch.Tensor,
    log_sigma_obs: torch.Tensor,
    *,
    min_log_sigma: float = -6.0,
    max_log_sigma: float = 2.0,
) -> tuple[torch.Tensor, torch.Tensor]:
    """Exact closed-form product-of-Gaussians fusion for ``MERGE``.

    Consistent evidence adds precision (``prec_new = prec_old + prec_obs``), smoothly shrinking posterior variance
    ``sigma_new^2 = 1 / prec_new`` and raising the entry's Bayesian precision gate confidence in ``CompiledSiteHead``.
    """
    ls_a = clamp_log_sigma(log_sigma_old, min_log_sigma=min_log_sigma, max_log_sigma=max_log_sigma)
    ls_b = clamp_log_sigma(log_sigma_obs, min_log_sigma=min_log_sigma, max_log_sigma=max_log_sigma)
    prec_a = torch.exp(-2.0 * ls_a)
    prec_b = torch.exp(-2.0 * ls_b)
    prec_new = (prec_a + prec_b).clamp_min(1e-8)
    mu_new = (prec_a * mu_old.float() + prec_b * mu_obs.float()) / prec_new
    ls_new = clamp_log_sigma(-0.5 * torch.log(prec_new), min_log_sigma=min_log_sigma, max_log_sigma=max_log_sigma)
    return mu_new, ls_new


def librarian_choice_labels(num_neighbors: int) -> list[str]:
    """Exact finite-choice labels for Decision Head v2 routing."""
    labels = ['SKIP', 'ADD_NEW']
    for i in range(max(0, int(num_neighbors))):
        labels.append(f'MERGE:{i}')
        labels.append(f'REPLACE:{i}')
    return labels


def format_librarian_decision_prompt(trajectory_text: str, neighbors: list[RetrievedExperience]) -> tuple[str, list[str]]:
    """Build a concise pure-decision prompt and candidate choice list for Decision Head v2.

    Includes live empirical outcome telemetry (``uses``, ``observed_lift``) and Bayesian uncertainty (``sigma``)
    for each retrieved neighbor so the Librarian has direct runtime signal to ``REPLACE`` harmful/stale entries
    rather than blindly merging into them."""
    lines = [
        'You are curating a persistent coding Knowledge Base.',
        'Decide how the new verified lesson should update the KB given the nearest existing entries:',
        '- SKIP: redundant with existing knowledge or pure boilerplate.',
        '- ADD_NEW: genuinely new reusable fact/pattern not covered by any neighbor.',
        '- MERGE:<i>: refines or reinforces a healthy neighbor i with complementary evidence.',
        '- REPLACE:<i>: corrects or supersedes outdated, wrong, or negative-lift information in neighbor i.',
        '',
        f'New lesson:\n{trajectory_text.strip()[:1200]}',
        '',
        'Nearest existing KB entries:',
    ]
    if not neighbors:
        lines.append('(none)')
    else:
        for i, nb in enumerate(neighbors):
            tags = [f'sim={nb.similarity:.3f}', f'scope={nb.scope}', f'kind={nb.kind}']
            if nb.log_sigma is not None:
                mean_sig = float(torch.exp(nb.log_sigma.detach().float()).mean().item())
                tags.append(f'sigma={mean_sig:.2f}')
            if nb.injections > 0 and nb.ema_lift is not None:
                flag = ', HARMFUL' if (nb.injections >= 3 and nb.ema_lift < -0.02) else ''
                tags.append(f'uses={nb.injections}, observed_lift={nb.ema_lift:+.3f}{flag}')
            lines.append(f'[{i}] ({", ".join(tags)}) {nb.text.strip()[:300]}')
    return '\n'.join(lines), librarian_choice_labels(len(neighbors))


def parse_librarian_choice(
    choice: str,
    neighbors: list[RetrievedExperience],
) -> tuple[str, RetrievedExperience | None]:
    """Parse a Decision Head choice string into ``(action, target_neighbor)``."""
    raw = str(choice or 'SKIP').strip().upper()
    if raw == 'SKIP':
        return 'SKIP', None
    if raw == 'ADD_NEW':
        return 'ADD_NEW', None
    if ':' in raw:
        act, idx_s = raw.split(':', 1)
        if act in ('MERGE', 'REPLACE') and idx_s.isdigit():
            idx = int(idx_s)
            if 0 <= idx < len(neighbors):
                return act, neighbors[idx]
    return 'ADD_NEW', None


class NatlangLibrarian:
    """Discrete KB curator over ``ScopedExperienceKB`` in the shared ``000000002`` variational latent space."""

    def __init__(
        self,
        kb: ScopedExperienceKB,
        *,
        encode_query_fn: Callable[[str], torch.Tensor],
        encode_experience_fn: Callable[[str], tuple[torch.Tensor, torch.Tensor, torch.Tensor]],
        decide_fn: Callable[[str, list[str]], tuple[str, float]] | None = None,
        extract_fn: Callable[[str, RetrievedExperience | None, str], str] | None = None,
        merge_sim_threshold: float = 0.78,
        skip_sim_threshold: float = 0.94,
        default_log_sigma: float = -1.4,
    ):
        """
        - ``encode_query_fn(text) -> q [D_k]`` (``NativeQueryProjector`` or ``000000002`` ``query_Q``)
        - ``encode_experience_fn(text) -> (mu [D_v], log_sigma [D_v], key [D_k])`` (``NativeExperienceProjector`` or
          ``PplxWarmstartWriter``)
        - ``decide_fn(prompt, choices) -> (choice_label, confidence)`` (Decision Head v2; falls back to similarity
          thresholds when omitted)
        - ``extract_fn(trajectory_text, neighbor, action) -> lesson_text`` (Neuralese ``extract`` / merge operator;
          falls back to concise text merge when omitted)
        """
        self.kb = kb
        self.encode_query_fn = encode_query_fn
        self.encode_experience_fn = encode_experience_fn
        self.decide_fn = decide_fn
        self.extract_fn = extract_fn
        self.merge_sim_threshold = float(merge_sim_threshold)
        self.skip_sim_threshold = float(skip_sim_threshold)
        self.default_log_sigma = float(default_log_sigma)

    def _heuristic_decide(self, neighbors: list[RetrievedExperience]) -> tuple[str, float]:
        if not neighbors:
            return 'ADD_NEW', 1.0
        for i, nb in enumerate(neighbors):
            if nb.similarity >= self.merge_sim_threshold and nb.injections >= 3 and nb.ema_lift is not None and nb.ema_lift < -0.02:
                return f'REPLACE:{i}', float(min(1.0, max(0.5, nb.similarity)))
        top = neighbors[0]
        if top.similarity >= self.skip_sim_threshold:
            return 'SKIP', float(top.similarity)
        if top.similarity >= self.merge_sim_threshold:
            return 'MERGE:0', float(top.similarity)
        return 'ADD_NEW', float(1.0 - max(0.0, top.similarity))

    def _default_extract(self, trajectory_text: str, neighbor: RetrievedExperience | None, action: str) -> str:
        clean = str(trajectory_text or '').strip()
        if action == 'MERGE' and neighbor is not None and neighbor.text.strip():
            prev = neighbor.text.strip()
            if clean in prev:
                return prev
            return f'{prev}\n{clean}'[:1600]
        return clean[:1600]

    def propose_edit(
        self,
        trajectory_text: str,
        *,
        scopes: tuple[str, ...] = ('natlang:global',),
        exclude_tasks: tuple[str, ...] = (),
        top_k: int = 5,
        threshold: float = 0.0,
        decide_fn: Callable[[str, list[str]], tuple[str, float]] | None = None,
        extract_fn: Callable[[str, RetrievedExperience | None, str], str] | None = None,
    ) -> LibrarianDecision:
        """Retrieve nearest KB neighbors and propose one discrete curation edit."""
        q_vec = self.encode_query_fn(trajectory_text).detach().float().cpu()
        neighbors, _gate = self.kb.retrieve(
            q_vec, scopes=scopes, exclude_tasks=exclude_tasks, top_k=int(top_k), threshold=float(threshold),
        )
        prompt, choices = format_librarian_decision_prompt(trajectory_text, neighbors)
        decider = decide_fn if decide_fn is not None else self.decide_fn
        extractor = extract_fn if extract_fn is not None else self.extract_fn
        if decider is not None:
            choice, conf = decider(prompt, choices)
        else:
            choice, conf = self._heuristic_decide(neighbors)
        action, target = parse_librarian_choice(choice, neighbors)
        lesson = (
            extractor(trajectory_text, target, action)
            if extractor is not None
            else self._default_extract(trajectory_text, target, action)
        )
        return LibrarianDecision(
            action=action,
            lesson_text=lesson,
            target_record_id=None if target is None else target.record_id,
            target_scope=None if target is None else target.scope,
            confidence=float(conf),
            neighbors=tuple(neighbors),
        )

    def apply_edit(
        self,
        decision: LibrarianDecision,
        *,
        task_id: str,
        scope: str = 'natlang:global',
        kind: str = 'success',
        lift: float = 0.0,
        max_views: int = 8,
    ) -> dict:
        """Execute a proposed curation edit against ``ScopedExperienceKB``.

        Validates ``task_id`` against ``self.kb.admission`` BEFORE any mutation and propagates ``task_id`` into the
        record's provenance metadata on ``MERGE`` / ``REPLACE`` so ``exclude_tasks`` stays leak-free."""
        tid = str(task_id)
        self.kb.admission.check((tid,), what='librarian edit')
        act = decision.action
        if act == 'SKIP':
            if decision.target_record_id and decision.target_scope and lift > 0.0:
                self.kb.add_experience_view(
                    decision.target_scope, decision.target_record_id, decision.lesson_text,
                    task_id=tid, lift=lift, max_views=max_views,
                )
            return {'action': 'SKIP', 'record_id': decision.target_record_id, 'scope': decision.target_scope}

        mu_obs, ls_obs, key_obs = self.encode_experience_fn(decision.lesson_text)
        mu_obs = mu_obs.detach().float().cpu()
        ls_obs = clamp_log_sigma(ls_obs.detach().float().cpu())
        key_obs = F.normalize(key_obs.detach().float().cpu(), dim=-1)

        if act == 'ADD_NEW' or not decision.target_record_id or not decision.target_scope:
            rid = 'lib_' + hashlib.sha256(f'{scope}\x00{tid}\x00{decision.lesson_text}'.encode()).hexdigest()[:20]
            self.kb.add(ExperienceEntry(
                record_id=rid, scope=scope, key=key_obs, value=mu_obs,
                text=decision.lesson_text, task_ids=(tid,), strength=1.0, kind=kind,
                log_sigma=ls_obs,
            ))
            self.kb.add_experience_view(
                scope, rid, decision.lesson_text, task_id=tid, lift=lift, max_views=max_views,
            )
            return {'action': 'ADD_NEW', 'record_id': rid, 'scope': scope}

        t_scope = decision.target_scope
        t_rid = decision.target_record_id
        fetched = self.kb.kb.fetch_records([record_key(t_scope, t_rid)], scope=t_scope)
        if not fetched:
            return self.apply_edit(
                LibrarianDecision(action='ADD_NEW', lesson_text=decision.lesson_text, confidence=decision.confidence),
                task_id=tid, scope=scope, kind=kind, lift=lift, max_views=max_views,
            )
        rec = fetched[0]
        old_mu = rec.value.detach().float().cpu()
        old_key = rec.key.detach().float().cpu()
        var_info = self.kb.get_entry_variational(t_scope, t_rid)
        old_ls = (
            var_info['log_sigma'].detach().float().cpu()
            if (var_info is not None and var_info['log_sigma'] is not None)
            else torch.full_like(old_mu, self.default_log_sigma)
        )

        if act == 'MERGE':
            new_mu, new_ls = bayesian_merge_gaussians(old_mu, old_ls, mu_obs, ls_obs)
            new_key = F.normalize(0.5 * old_key + 0.5 * key_obs, dim=-1)
        else:  # REPLACE
            new_mu, new_ls, new_key = mu_obs, ls_obs, key_obs

        upd = self.kb.update_entry_payload(
            t_scope, t_rid, new_value=new_mu, new_key=new_key, new_log_sigma=new_ls,
            new_text=(decision.lesson_text if decision.lesson_text.strip() else None),
            add_task_ids=(tid,), mark_drifted=True,
        )
        self.kb.add_experience_view(
            t_scope, t_rid, decision.lesson_text, task_id=tid, lift=lift, max_views=max_views,
        )
        return {
            'action': act,
            'record_id': t_rid,
            'scope': t_scope,
            'drift_norm': float(upd['drift_norm']),
            'mean_sigma': float(torch.exp(new_ls).mean().item()),
        }


def build_counterfactual_librarian_example(
    trajectory_text: str,
    neighbors: list[RetrievedExperience],
    *,
    eval_candidate_fn: Callable[[str, RetrievedExperience | None], float],
    eval_guardrail_fn: Callable[[str, RetrievedExperience | None], float] | None = None,
    guardrail_weight: float = 0.5,
    min_gain: float = 1e-4,
) -> dict:
    """Label a real counterfactual Librarian training example from actual held-out sibling lift.

    ``eval_candidate_fn(action, neighbor) -> float`` returns held-out sibling score (higher is better, e.g., negative
    sibling CE or pass rate) for applying ``action`` (``SKIP``, ``ADD_NEW``, ``MERGE``, ``REPLACE``) to ``neighbor``.
    Optional ``eval_guardrail_fn(action, neighbor) -> float`` scores retention on existing tasks relying on
    ``neighbors`` so ``MERGE``/``REPLACE`` cannot overwrite unrelated useful memories.
    Produces a directly trainable Decision Head SFT row (zero synthetic toy worlds).
    """
    prompt, choices = format_librarian_decision_prompt(trajectory_text, neighbors)

    def _combined(action: str, nb: RetrievedExperience | None) -> float:
        s = float(eval_candidate_fn(action, nb))
        if eval_guardrail_fn is not None:
            s = s + float(guardrail_weight) * float(eval_guardrail_fn(action, nb))
        return s

    baseline = _combined('SKIP', None)
    scores: dict[str, float] = {'SKIP': baseline}
    scores['ADD_NEW'] = _combined('ADD_NEW', None)
    for i, nb in enumerate(neighbors):
        scores[f'MERGE:{i}'] = _combined('MERGE', nb)
        scores[f'REPLACE:{i}'] = _combined('REPLACE', nb)

    best_choice = 'SKIP'
    best_score = baseline
    for label in choices:
        if label == 'SKIP':
            continue
        sc = scores[label]
        if sc > best_score + float(min_gain):
            best_score = sc
            best_choice = label
    return {
        'prompt': prompt,
        'choices': choices,
        'label': best_choice,
        'baseline_score': baseline,
        'best_score': best_score,
        'lift': best_score - baseline,
        'all_scores': scores,
    }


def build_replace_counterfactual_example(
    verified_fix_text: str,
    stale_neighbor: RetrievedExperience,
    other_neighbors: list[RetrievedExperience],
    *,
    eval_candidate_fn: Callable[[str, RetrievedExperience | None], float],
    eval_guardrail_fn: Callable[[str, RetrievedExperience | None], float] | None = None,
    guardrail_weight: float = 0.5,
    stale_position: int = 0,
    min_gain: float = 1e-4,
) -> dict:
    """Build a real ``REPLACE``-eligible counterfactual example by placing a real failed-student or outdated-commit
    entry alongside clean neighbors and scoring all 4 actions on held-out siblings + guardrails.

    Unlike synthetic label flipping, the label is STILL chosen strictly by empirical held-out score — ``REPLACE``
    only wins when deleting the stale/buggy entry genuinely beats both ``MERGE`` and ``ADD_NEW``."""
    nbs = list(other_neighbors)
    pos = max(0, min(int(stale_position), len(nbs)))
    nbs.insert(pos, stale_neighbor)
    ex = build_counterfactual_librarian_example(
        verified_fix_text,
        nbs,
        eval_candidate_fn=eval_candidate_fn,
        eval_guardrail_fn=eval_guardrail_fn,
        guardrail_weight=guardrail_weight,
        min_gain=min_gain,
    )
    ex['stale_position'] = pos
    return ex
