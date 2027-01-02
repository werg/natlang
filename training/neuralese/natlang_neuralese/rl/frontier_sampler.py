"""Domain-balanced frontier task sampler for online NatLang Evolve RL.

Replaces stacked, conflicting scheduling layers (micro-family queues + weakness replay +
saturation rejection) with a single clean, first-principles mechanism:

1. Canonicalizes each task to ``(domain, parent_family)`` so micro-variant suffixes
   (e.g. ``bird_sqlite:<db>:<q>`` or ``le_cuad_*``) share signal without drowning out
   other domains.
2. Enforces domain-level balance via deficit-weighted selection across domains that still
   have eligible tasks, preventing any single medium-difficulty domain (e.g. CUAD legal)
   from hijacking the majority of RL gradient updates.
3. Within the chosen domain, scores each canonical parent family by its empirical
   Bernoulli variance ``4 * p * (1 - p)`` under a ``Beta(1, 1)`` prior, plus a modest
   exploration floor. Families near the 50% learning frontier receive maximum weight,
   while saturated (>90% pass) and dead-end (<5% pass) families are smoothly throttled.
"""
from __future__ import annotations

from collections import defaultdict
import random
import re
from typing import Any, Mapping, Sequence


_DSPY_RE = re.compile(r'^(dspy_[a-z0-9]+)_', re.I)
_PREFIX_FAMILIES: tuple[tuple[str, str], ...] = (
    ('le_cuad_', 'le_cuad'),
    ('le_utos_', 'le_utos'),
    ('le_ecthr_', 'le_ecthr'),
    ('le_chold_', 'le_chold'),
    ('le_pmed_', 'le_pubmedqa'),
    ('le_cnli_', 'le_contractnli'),
    ('da_bird_', 'da_bird_sql'),
    ('da_sql_', 'da_sql'),
    ('da_gsql_', 'da_gsql'),
    ('da_finqa_', 'da_finqa'),
    ('da_tatqa_', 'da_tatqa'),
    ('da_dolci_math_', 'da_dolci_math'),
    ('ko_hotpot_', 'ko_hotpotqa'),
    ('ko_musique_', 'ko_musique'),
    ('ko_ifmulti_', 'ko_ifmulti'),
    ('ko_multidoc_', 'ko_multidoc'),
    ('ko_syn_lc_', 'ko_syn_lc'),
    ('cf_em_wdc_', 'cf_em_wdc'),
    ('bcb_nh_', 'bigcodebench_nonhard'),
    ('se_dolci_code_', 'se_dolci_code'),
    ('se_kc_', 'se_kc'),
    ('se_pvc_', 'se_pvc'),
    ('se_seta_', 'se_seta'),
    ('ot5k_', 'ot5k'),
    ('polyglot_js_', 'polyglot_js'),
    ('polyglot_cpp_', 'polyglot_cpp'),
    ('scifact_', 'scifact'),
    ('div_cpp_', 'polyglot_cpp'),
    ('div_js_', 'polyglot_js'),
    ('div_ts_', 'polyglot_ts'),
    ('div_rust_', 'polyglot_rust'),
    ('div_go_', 'polyglot_go'),
    ('div_java_', 'polyglot_java'),
    ('div_git_', 'dev_git'),
    ('div_sys_', 'sys_forensics'),
    ('div_fin_', 'da_dirty_finance'),
    ('div_stat_', 'da_stat_ab'),
    ('div_ts_anom_', 'da_timeseries'),
    ('div_legal_', 'le_contract_hierarchy'),
    ('div_sci_', 'le_sci_synthesis'),
    ('div_comp_', 'le_compliance'),
    ('div_kops_inv_', 'kops_invoicing'),
    ('div_kops_inc_', 'kops_incident'),
    ('div_kops_cat_', 'kops_catalog'),
)


def resolve_domain_and_family(
    row: Mapping[str, Any],
    *,
    fallback_domain: str = 'general',
) -> tuple[str, str]:
    """Return ``(domain, canonical_parent_family)`` for an evolve or game-arena task row."""
    spec = row.get('evolve_spec') if isinstance(row.get('evolve_spec'), Mapping) else row
    meta = spec.get('metadata') if isinstance(spec.get('metadata'), Mapping) else {}
    rubric = str(row.get('rubric_kind') or row.get('rubric_family') or '').strip().lower()

    raw_domain = str(
        spec.get('domain')
        or row.get('domain')
        or row.get('evolve_domain')
        or spec.get('evolve_domain')
        or ('game-arenas' if rubric == 'evolve_game_arena' else '')
        or fallback_domain
    ).strip().lower()
    if '/' in raw_domain:
        raw_domain = raw_domain.rsplit('/', 1)[-1]
    domain = raw_domain or fallback_domain

    tid = str(row.get('id') or spec.get('id') or row.get('task_id') or spec.get('taskId') or '').strip()
    raw_fam = str(
        meta.get('family')
        or spec.get('taskFamily')
        or row.get('task_family')
        or row.get('family')
        or ''
    ).strip()

    if rubric == 'evolve_game_arena' or domain == 'game-arenas':
        fam = raw_fam.split(':', 1)[0] if raw_fam else 'game-arenas'
        return 'game-arenas', fam.lower()

    low_tid = tid.lower()
    m_dspy = _DSPY_RE.match(low_tid)
    if m_dspy:
        return domain, m_dspy.group(1).lower()
    for prefix, canon in _PREFIX_FAMILIES:
        if low_tid.startswith(prefix):
            return domain, canon

    if raw_fam:
        # Collapse colon-separated micro-families like `bird_sqlite:shipping:q1` -> `bird_sqlite`.
        head = raw_fam.split(':', 1)[0].strip().lower()
        if head:
            if head == 'general' and (
                str(spec.get('sandbox') or row.get('sandbox') or '').strip().lower() == 'docker'
                or bool(spec.get('dockerImage') or row.get('evolve_image'))
            ):
                return domain, 'terminal_docker'
            return domain, head

    # Fallback: first two underscore segments of task id or domain name.
    if '_' in low_tid:
        parts = [p for p in low_tid.split('_') if p]
        if len(parts) >= 2:
            return domain, f'{parts[0]}_{parts[1]}'
    return domain, domain


def bernoulli_frontier_weight(
    passes: float,
    total: float,
    *,
    exploration_floor: float = 0.08,
    prior_alpha: float = 1.0,
    prior_beta: float = 1.0,
) -> float:
    """Compute frontier sampling weight ``4 * p * (1 - p)`` with Beta prior and floor.

    - Unobserved family (0/0): ``p = 0.5 -> weight = 1.0`` (high exploration priority).
    - Frontier family (50% pass): ``weight = 1.0``.
    - Saturated family (20/20 pass): ``p = 21/22 -> 4p(1-p) ≈ 0.17`` (smoothly throttled).
    - Dead-end family (0/20 pass): ``p = 1/22 -> 4p(1-p) ≈ 0.17`` (smoothly throttled).
    """
    n = max(0.0, float(total))
    k = max(0.0, min(n, float(passes)))
    p = (k + float(prior_alpha)) / (n + float(prior_alpha) + float(prior_beta))
    variance_score = 4.0 * p * (1.0 - p)
    return max(float(exploration_floor), float(variance_score))


class DomainBalancedFrontierSampler:
    """Domain-balanced Bernoulli-frontier task selector with serializable state."""

    def __init__(
        self,
        *,
        exploration_floor: float = 0.08,
        domain_weights: Mapping[str, float] | None = None,
    ) -> None:
        self.exploration_floor = max(0.01, min(0.5, float(exploration_floor)))
        self.domain_weights: dict[str, float] = {
            str(k).strip().lower(): max(0.0, float(v))
            for k, v in (domain_weights or {}).items()
            if str(k).strip()
        }
        # family_key ("domain::family") -> {"passes": float, "total": float, "spread_groups": int, "groups": int}
        self.family_stats: dict[str, dict[str, float]] = {}
        # domain -> number of draws made so far (used for deficit-balanced domain rotation)
        self.domain_draws: dict[str, int] = defaultdict(int)

    @staticmethod
    def _fam_key(domain: str, family: str) -> str:
        return f'{domain}::{family}'

    def record_episodes(self, episodes: Sequence[Mapping[str, Any]]) -> int:
        """Update per-family pass/total/spread statistics from one step's episodes."""
        by_group: dict[tuple[str, str, str], list[Mapping[str, Any]]] = defaultdict(list)
        for ep in episodes:
            gid = str(ep.get('group_id') or ep.get('task_id') or '')
            if not gid:
                continue
            dom, fam = resolve_domain_and_family(ep)
            by_group[(dom, fam, gid)].append(ep)

        updated = 0
        for (dom, fam, _gid), eps in by_group.items():
            if not eps:
                continue
            fkey = self._fam_key(dom, fam)
            rec = self.family_stats.setdefault(
                fkey,
                {'passes': 0.0, 'total': 0.0, 'spread_groups': 0.0, 'groups': 0.0},
            )
            n = len(eps)
            # For continuous-reward rubrics (like game arenas), blend pass rate & reward variance.
            passes = sum(1.0 for e in eps if bool(e.get('passed')) and not bool(e.get('timed_out')))
            rewards = [float(e.get('reward') or 0.0) for e in eps]
            has_spread = (0.0 < passes < float(n)) or ((max(rewards) - min(rewards)) > 0.05)
            rec['passes'] = float(rec.get('passes', 0.0)) + float(passes)
            rec['total'] = float(rec.get('total', 0.0)) + float(n)
            rec['groups'] = float(rec.get('groups', 0.0)) + 1.0
            if has_spread:
                rec['spread_groups'] = float(rec.get('spread_groups', 0.0)) + 1.0
            updated += 1
        return updated

    def family_weight(self, domain: str, family: str) -> float:
        rec = self.family_stats.get(self._fam_key(domain, family))
        if not rec:
            return 1.0
        base = bernoulli_frontier_weight(
            rec.get('passes', 0.0),
            rec.get('total', 0.0),
            exploration_floor=self.exploration_floor,
        )
        groups = float(rec.get('groups', 0.0))
        if groups >= 3.0:
            spread_rate = float(rec.get('spread_groups', 0.0)) / groups
            # Blend empirical spread rate with Bernoulli variance (handles continuous-reward families too).
            return max(self.exploration_floor, 0.5 * base + 0.5 * max(self.exploration_floor, spread_rate))
        return base

    def select_candidate(
        self,
        pool: Sequence[Mapping[str, Any]],
        *,
        excluded: frozenset[str] = frozenset(),
        retired: frozenset[str] = frozenset(),
        visits: Mapping[str, int] | None = None,
        cap: int | None = None,
        rng: random.Random | None = None,
    ) -> tuple[int, Mapping[str, Any]] | None:
        """Select one eligible ``(index, row)`` balancing domains first, then frontier families."""
        rand = rng or random.Random()
        vis = visits or {}
        by_domain_family: dict[str, dict[str, list[tuple[int, Mapping[str, Any]]]]] = defaultdict(
            lambda: defaultdict(list)
        )
        for idx, row in enumerate(pool):
            tid = str(row.get('id') or row.get('task_id') or f'row:{idx}')
            if tid in excluded or tid in retired:
                continue
            if cap is not None and int(vis.get(tid, 0)) >= int(cap):
                continue
            dom, fam = resolve_domain_and_family(row)
            by_domain_family[dom][fam].append((idx, row))

        if not by_domain_family:
            return None

        domains = sorted(by_domain_family.keys())
        # Deficit-balanced domain choice: target share proportional to domain_weights (default equal).
        raw_targets = {d: self.domain_weights.get(d, 1.0) for d in domains}
        tot_target = sum(raw_targets.values()) or float(len(domains))
        tot_draws = sum(self.domain_draws.get(d, 0) for d in domains) + 1
        # Choose domain with largest positive target-share deficit (ties broken randomly).
        best_deficit = -1e9
        best_domains: list[str] = []
        for d in domains:
            target_share = raw_targets[d] / tot_target
            actual_share = float(self.domain_draws.get(d, 0)) / float(tot_draws)
            deficit = target_share - actual_share
            if deficit > best_deficit + 1e-9:
                best_deficit = deficit
                best_domains = [d]
            elif abs(deficit - best_deficit) <= 1e-9:
                best_domains.append(d)
        chosen_domain = rand.choice(best_domains) if len(best_domains) > 1 else best_domains[0]

        fam_map = by_domain_family[chosen_domain]
        families = sorted(fam_map.keys())
        weights = [self.family_weight(chosen_domain, f) for f in families]
        chosen_family = families[0] if len(families) == 1 else rand.choices(families, weights=weights, k=1)[0]

        candidates = fam_map[chosen_family]
        # Prefer least-visited tasks within the chosen frontier family.
        min_v = min(int(vis.get(str(r.get('id') or r.get('task_id') or f'row:{i}'), 0)) for i, r in candidates)
        fresh = [
            (i, r)
            for i, r in candidates
            if int(vis.get(str(r.get('id') or r.get('task_id') or f'row:{i}'), 0)) == min_v
        ]
        pick_idx, pick_row = rand.choice(fresh) if len(fresh) > 1 else fresh[0]
        self.domain_draws[chosen_domain] = int(self.domain_draws.get(chosen_domain, 0)) + 1
        return pick_idx, pick_row

    def state_dict(self) -> dict[str, Any]:
        return {
            'exploration_floor': self.exploration_floor,
            'domain_weights': dict(self.domain_weights),
            'family_stats': {k: dict(v) for k, v in sorted(self.family_stats.items())},
            'domain_draws': {k: int(v) for k, v in sorted(self.domain_draws.items())},
        }

    def load_state_dict(self, state: Mapping[str, Any]) -> None:
        if not isinstance(state, Mapping):
            return
        raw_fs = state.get('family_stats')
        if isinstance(raw_fs, Mapping):
            self.family_stats = {
                str(k): {
                    'passes': float(v.get('passes', 0.0)),
                    'total': float(v.get('total', 0.0)),
                    'spread_groups': float(v.get('spread_groups', 0.0)),
                    'groups': float(v.get('groups', 0.0)),
                }
                for k, v in raw_fs.items()
                if isinstance(v, Mapping)
            }
        raw_dw = state.get('domain_weights')
        if not self.domain_weights and isinstance(raw_dw, Mapping):
            self.domain_weights = {
                str(k).strip().lower(): max(0.0, float(v))
                for k, v in raw_dw.items()
                if str(k).strip()
            }
        raw_dd = state.get('domain_draws')
        if isinstance(raw_dd, Mapping):
            self.domain_draws = defaultdict(int, {str(k): int(v) for k, v in raw_dd.items()})
