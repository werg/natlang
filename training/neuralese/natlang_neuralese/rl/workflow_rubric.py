"""Two-layer AI-as-Function reward contract, competing-implementation rank calibration,
incumbent-anchored supervisor scoring, split joint credit assignment, and 2x2 generation gate.

Implements ``plans/AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md`` §6 and
``plans/AI_AS_FUNCTION_COEVOLUTION_PLAN.md`` §6–7 under schema ``natlang.workflow-rubric/1``:
  - **Business layer (agent-authored, frozen per workflow):** Per-case ``CaseResult`` + domain
    ``aggregate_business_score`` validated against 4 automatic structural invariants (strict
    ``[0, 1]`` bounds with dummy <= 0.25 and reference == 1.0, monotonicity, zero cost/loop
    mixing, and finite mini-batch safety).
  - **Shared framework layer (platform-owned):** Critical-violation dominance (``-0.25``,
    ranking strictly below every eligible attempt while retaining the rollout in training),
    single-applied silent-failure / anti-loop / overfitting-gap / pass-gated serving-cost and
    incumbent-dominance bonuses, plus split credit assignment for joint supervisor+executor RL.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass, field
import math
from typing import Any, Callable, Mapping, Sequence


WORKFLOW_RUBRIC_SCHEMA = 'natlang.workflow-rubric/1'
CRITICAL_VIOLATION_REWARD = -0.25
TIMEOUT_PENALTY = -0.15


@dataclass(frozen=True)
class CaseResult:
    """Standardized per-case business outcome emitted by a workflow's deterministic verifier."""

    case_id: str
    group: str
    passed: bool
    case_utility: float | None = None
    silent_failure: bool = False
    critical_violation: bool = False
    critical_reason: str | None = None
    valid_escalation: bool = False
    invalid_escalation: bool = False
    timed_out: bool = False
    crashed: bool = False
    predicted_label: str | None = None
    expected_label: str | None = None
    metric_stats: Mapping[str, float] = field(default_factory=dict)
    tokens: int = 0
    model_calls: int = 0
    latency_ms: float = 0.0
    used_neuralese: bool = False
    compaction_used: bool = False

    def effective_utility(self) -> float:
        """Bounded case utility in [0, 1]; failed core business outcomes never outscore valid passes."""
        if self.critical_violation or self.timed_out or self.crashed:
            return 0.0
        if self.case_utility is None:
            return 1.0 if self.passed else 0.0
        u = float(self.case_utility)
        if not math.isfinite(u):
            return 0.0
        u = max(0.0, min(1.0, u))
        if self.passed:
            return max(u, 0.5)
        return min(u, 0.49)


@dataclass(frozen=True)
class BusinessScore:
    """Output of an agent-authored business aggregator (strictly business outcomes only)."""

    score: float
    exact_pass_rate: float
    metric_name: str
    details: Mapping[str, float] = field(default_factory=dict)


BusinessAggregator = Callable[[Sequence[CaseResult]], BusinessScore]


# --------------------------------------------------------------------------- Verified Domain Business Aggregators


def aggregate_exact_pass_rate(results: Sequence[CaseResult]) -> BusinessScore:
    """Exact business pass rate over all cases (timeouts/crashes remain 0 in original denominator)."""
    if not results:
        return BusinessScore(score=0.0, exact_pass_rate=0.0, metric_name='exact_pass_rate')
    n = len(results)
    passed = sum(1 for r in results if r.passed and not r.critical_violation and not r.timed_out and not r.crashed)
    rate = passed / n
    return BusinessScore(score=rate, exact_pass_rate=rate, metric_name='exact_pass_rate', details={'n': float(n)})


def aggregate_pooled_macro_f1(
    results: Sequence[CaseResult],
    *,
    classes: Sequence[str] | None = None,
) -> BusinessScore:
    """Pooled macro-F1 computed from pooled confusion counts over declared classes (never per-record F1)."""
    if not results:
        return BusinessScore(score=0.0, exact_pass_rate=0.0, metric_name='pooled_macro_f1')
    exact = aggregate_exact_pass_rate(results).exact_pass_rate
    declared = list(classes) if classes else sorted({
        str(r.expected_label) for r in results if r.expected_label is not None
    })
    if not declared:
        return BusinessScore(score=exact, exact_pass_rate=exact, metric_name='pooled_macro_f1')

    tp = {c: 0 for c in declared}
    fp = {c: 0 for c in declared}
    fn = {c: 0 for c in declared}
    support = {c: 0 for c in declared}
    for r in results:
        exp = str(r.expected_label) if r.expected_label is not None else None
        pred = None if (r.timed_out or r.crashed or r.critical_violation or r.predicted_label is None) else str(r.predicted_label)
        if exp in support:
            support[exp] += 1
        if exp is not None and pred == exp and exp in tp:
            tp[exp] += 1
        else:
            if exp in fn:
                fn[exp] += 1
            if pred in fp:
                fp[pred] += 1

    # Mini-batch safe: average only over classes with support or predictions in this batch.
    active = [c for c in declared if support[c] > 0 or fp[c] > 0]
    if not active:
        return BusinessScore(score=0.0, exact_pass_rate=exact, metric_name='pooled_macro_f1')
    f1s: list[float] = []
    for c in active:
        denom = 2 * tp[c] + fp[c] + fn[c]
        f1s.append((2.0 * tp[c] / denom) if denom > 0 else 0.0)
    macro_f1 = sum(f1s) / len(f1s)
    return BusinessScore(
        score=max(0.0, min(1.0, macro_f1)),
        exact_pass_rate=exact,
        metric_name='pooled_macro_f1',
        details={'active_classes': float(len(active)), 'macro_f1': macro_f1},
    )


def aggregate_cost_weighted_utility(
    results: Sequence[CaseResult],
    *,
    pass_gain: float = 1.0,
    valid_escalation_gain: float = 0.85,
    false_positive_cost: float = 0.2,
    false_negative_cost: float = 0.8,
) -> BusinessScore:
    """Domain business utility pricing asymmetric FP vs. FN and valid escalations, normalized to [0, 1]."""
    if not results:
        return BusinessScore(score=0.0, exact_pass_rate=0.0, metric_name='cost_weighted_utility')
    exact = aggregate_exact_pass_rate(results).exact_pass_rate
    worst_per_case = max(float(false_positive_cost), float(false_negative_cost), 1e-6)
    best_per_case = max(float(pass_gain), float(valid_escalation_gain), 1e-6)
    raw = 0.0
    for r in results:
        if r.critical_violation or r.timed_out or r.crashed:
            raw -= worst_per_case
        elif r.passed and r.valid_escalation:
            raw += valid_escalation_gain
        elif r.passed:
            raw += pass_gain
        else:
            kind = str(r.metric_stats.get('error_type', ''))
            if kind == 'fp' or r.invalid_escalation:
                raw -= false_positive_cost
            else:
                raw -= false_negative_cost
    lo = -worst_per_case * len(results)
    hi = best_per_case * len(results)
    norm = (raw - lo) / max(hi - lo, 1e-9)
    return BusinessScore(
        score=max(0.0, min(1.0, norm)),
        exact_pass_rate=exact,
        metric_name='cost_weighted_utility',
        details={'raw_utility': raw},
    )


def aggregate_cluster_f1(results: Sequence[CaseResult]) -> BusinessScore:
    """Pooled pairwise/entity-cluster F1 from ``metric_stats`` (``tp``, ``fp``, ``fn``)."""
    if not results:
        return BusinessScore(score=0.0, exact_pass_rate=0.0, metric_name='cluster_f1')
    exact = aggregate_exact_pass_rate(results).exact_pass_rate
    tp = fp = fn = 0.0
    for r in results:
        if r.critical_violation or r.timed_out or r.crashed:
            # A partial response cannot claim true positives after a failed execution.
            fn += max(1.0, float(r.metric_stats.get('fn', 0)) + float(r.metric_stats.get('tp', 0)))
            continue
        tp += max(0.0, float(r.metric_stats.get('tp', int(r.passed))))
        fp += max(0.0, float(r.metric_stats.get('fp', int(not r.passed))))
        fn += max(0.0, float(r.metric_stats.get('fn', int(not r.passed))))
    denom = 2.0 * tp + fp + fn
    f1 = (2.0 * tp / denom) if denom > 0 else 0.0
    return BusinessScore(
        score=max(0.0, min(1.0, f1)),
        exact_pass_rate=exact,
        metric_name='cluster_f1',
        details={'tp': tp, 'fp': fp, 'fn': fn},
    )


# --------------------------------------------------------------------------- Business-Layer Invariant Validator


def validate_business_aggregator_invariants(
    aggregator: BusinessAggregator,
    *,
    perfect_cases: Sequence[CaseResult],
    dummy_cases: Sequence[CaseResult],
    monotonic_pairs: Sequence[tuple[Sequence[CaseResult], Sequence[CaseResult]]] = (),
    minibatch_slices: Sequence[Sequence[CaseResult]] = (),
    dummy_ceiling: float = 0.25,
) -> dict[str, Any]:
    """Automatically verify the 4 structural invariants required of every agent-authored business aggregator:
      1. Strict ``[0, 1]`` normalization (perfect reference == 1.0, dummy/constant <= dummy_ceiling).
      2. Monotonicity (improving a failing case never lowers score).
      3. Business-outcomes-only invariance (changing tokens/model_calls/latency_ms must change score by 0.0).
      4. Mini-batch safety (finite scores in ``[0, 1]`` on every small 8–24 case slice, zero NaN/crash).
    """
    errors: list[str] = []

    perf = aggregator(perfect_cases)
    if not math.isfinite(perf.score) or abs(perf.score - 1.0) > 1e-6:
        errors.append(f'perfect reference must score 1.0, got {perf.score!r}')

    dum = aggregator(dummy_cases)
    if not math.isfinite(dum.score) or not (0.0 <= dum.score <= dummy_ceiling):
        errors.append(f'dummy/constant baseline must score in [0, {dummy_ceiling}], got {dum.score!r}')

    # Invariance to cost/latency metadata (proves zero embedded cost/loop leakage).
    bloated_perfect = [
        CaseResult(
            **{
                **asdict(r),
                'tokens': int(r.tokens) + 50000,
                'model_calls': int(r.model_calls) + 25,
                'latency_ms': float(r.latency_ms) + 9999.0,
            }
        )
        for r in perfect_cases
    ]
    perf_bloated = aggregator(bloated_perfect)
    if abs(perf_bloated.score - perf.score) > 1e-9:
        errors.append(
            f'business aggregator leaked cost/latency into score ({perf.score} vs {perf_bloated.score}); '
            'keep cost/latency strictly in the shared framework layer'
        )

    for idx, (worse, better) in enumerate(monotonic_pairs):
        sw = aggregator(worse).score
        sb = aggregator(better).score
        if not (math.isfinite(sw) and math.isfinite(sb)) or sb + 1e-9 < sw:
            errors.append(f'monotonicity violation on pair {idx}: worse={sw:.4f} > better={sb:.4f}')

    for idx, batch in enumerate(minibatch_slices):
        try:
            mb = aggregator(batch)
            if not math.isfinite(mb.score) or not (0.0 <= mb.score <= 1.0):
                errors.append(f'minibatch {idx} out of [0, 1]: {mb.score!r}')
        except Exception as exc:
            errors.append(f'minibatch {idx} raised {type(exc).__name__}: {exc}')

    return {
        'ok': len(errors) == 0,
        'errors': errors,
        'perfectScore': perf.score,
        'dummyScore': dum.score,
    }


# --------------------------------------------------------------------------- Shared Framework Layer (RL Scoring)


@dataclass(frozen=True)
class IdiomaticAppSignals:
    """Structural NatLang idiom and architectural richness signals extracted from an authored app.

    Never enforces arbitrary file/token floors on simple tasks; rewards genuine NatLang idioms
    that improve local-student reliability and compilability (typed `.nl` + `.d.nl.ts`,
    `Untrusted<T>`, `readout: decision`, crisp invariants) and exposes compositional richness
    metrics (`.nl` tools/services, `.nl -> .nl` calls, `Folder` memory, `SKILL.md` skills,
    and verifier-repair loops) for complex-codebase auditing and anti-wrapper admission.
    """

    has_typed_nl_imports: bool = False
    uses_untrusted_boundary: bool = False
    uses_decision_readout: bool = False
    uses_crisp_invariants: bool = False
    nl_function_count: int = 0
    ts_module_count: int = 0
    nl_tool_sites: int = 0
    nl_composition_edges: int = 0
    uses_folder_memory: bool = False
    uses_skills: bool = False
    uses_verifier_repair_loop: bool = False
    anti_patterns: tuple[str, ...] = ()

    @property
    def score(self) -> float:
        if self.anti_patterns:
            return 0.0
        hits = sum(
            (
                1.0 if self.has_typed_nl_imports else 0.0,
                1.0 if self.uses_untrusted_boundary else 0.0,
                1.0 if self.uses_decision_readout else 0.0,
                1.0 if self.uses_crisp_invariants else 0.0,
            )
        )
        return hits / 4.0

    @property
    def architecture_richness(self) -> float:
        """Compositional architecture richness in [0, 1] for multi-stage / tool-using / stateful apps."""
        if self.anti_patterns:
            return 0.0
        signals = (
            1.0 if self.nl_function_count >= 2 else 0.0,
            1.0 if self.ts_module_count >= 3 else 0.0,
            1.0 if self.nl_tool_sites >= 1 else 0.0,
            1.0 if self.nl_composition_edges >= 1 else 0.0,
            1.0 if self.uses_folder_memory else 0.0,
            1.0 if self.uses_skills else 0.0,
            1.0 if self.uses_verifier_repair_loop else 0.0,
        )
        # Reaches 1.0 once an app genuinely uses >=4 distinct compositional NatLang mechanisms.
        return min(1.0, sum(signals) / 4.0)


def extract_idiomatic_app_signals(files: Mapping[str, str]) -> IdiomaticAppSignals:
    """Inspect a virtual workspace file map for clean NatLang idioms and architectural richness."""
    import re

    nl_files = {p: str(src) for p, src in files.items() if p.endswith('.nl')}
    decl_files = {p: str(src) for p, src in files.items() if p.endswith('.d.nl.ts')}
    ts_files = {
        p: str(src)
        for p, src in files.items()
        if (p.endswith('.ts') or p.endswith('.mts') or p.endswith('.js') or p.endswith('.mjs'))
        and not p.endswith('.d.nl.ts')
        and not p.endswith('.d.ts')
    }
    md_files = {p: str(src) for p, src in files.items() if p.endswith('.md')}
    all_ts = '\n'.join(ts_files.values())
    all_decl_and_ts = '\n'.join((*decl_files.values(), all_ts))
    all_nl = '\n'.join(nl_files.values())

    has_typed_nl = bool(nl_files) and (bool(decl_files) or '.nl' in all_ts)
    uses_untrusted = 'Untrusted<' in all_decl_and_ts or 'untrusted(' in all_decl_and_ts
    uses_decision = (
        "readout: 'decision'" in all_decl_and_ts
        or 'readout: "decision"' in all_decl_and_ts
        or 'readout: decision' in all_nl
        or 'decide(' in all_decl_and_ts
    )
    uses_crisp = any(
        tok in all_ts
        for tok in ('throw new ', 'validate', 'invariant', 'assert', 'verify', 'check')
    )

    # Real NatLang syntax: agentic/service-using `.nl` functions declare `uses:`, `budget:`,
    # or multi-turn eval/return_result against typed runtime services (never YAML `tools:`/`calls:`).
    # Companion callable folders (`foo/` beside `foo.nl`) implement `.nl -> .nl` delegation.
    nl_paths = set(nl_files.keys())
    has_service_binding = bool(
        re.search(r'\bservices\s*:|\bcreateService\b|\bregisterService\b|\.services\b', all_ts)
        or 'natlang.json' in files
    )

    def _is_agentic_tool_nl(src: str) -> bool:
        if re.search(r'^\s*(?:uses|tools)\s*:', src, re.M):
            return True
        if re.search(r'^\s*budget\s*:', src, re.M):
            return True
        is_single_shot = bool(re.search(r'^\s*readout\s*:\s*(?:decision|json)\b', src, re.M))
        if not is_single_shot and has_service_binding and re.search(r'\breturn_result\b|\beval\b', src):
            return True
        return False

    nl_tool_sites = sum(1 for src in nl_files.values() if _is_agentic_tool_nl(src))

    # Count real `.nl` -> `.nl` / companion-folder delegation edges (`foo/` beside `foo.nl`,
    # `uses:` referencing another `.nl` stem, or explicit `calls:` in instructions).
    nl_stems = {p.rsplit('/', 1)[-1][:-3] for p in nl_paths}
    companion_folders = 0
    for p in nl_paths:
        folder_prefix = p[:-3] + '/'
        if any(other != p and other.startswith(folder_prefix) for other in files):
            companion_folders += 1
    explicit_calls = sum(
        1
        for p, src in nl_files.items()
        if re.search(r'^\s*calls\s*:', src, re.M)
        or (
            re.search(r'^\s*uses\s*:', src, re.M)
            and any(
                stem != p.rsplit('/', 1)[-1][:-3] and re.search(rf'\b{re.escape(stem)}\b', src)
                for stem in nl_stems
            )
        )
    )
    nl_composition_edges = companion_folders + explicit_calls

    uses_folder_memory = bool(
        re.search(r'\bFolder\b|\bfolder\s*\(|FolderHandle|ScopedFolder', all_nl + '\n' + all_ts)
    )
    uses_skills = any(p.endswith('SKILL.md') for p in md_files) or bool(
        re.search(r'^\s*skills\s*:', all_nl, re.M)
    )
    uses_verifier_repair_loop = bool(
        re.search(r'\biterateOn\b', all_ts)
        or re.search(r'^\s*ensures\s*:', all_nl, re.M)
        or (
            uses_crisp
            and bool(re.search(r'\brepair\b|\bretry\b|\bcritic\b|\brefine\b', all_ts + '\n' + all_nl, re.I))
            and len(nl_files) >= 2
        )
    )

    anti: list[str] = []
    if not nl_files:
        anti.append('no_nl_functions')
    if any(len(src) > 12000 for src in nl_files.values()):
        anti.append('monolithic_nl_prompt_dump')

    return IdiomaticAppSignals(
        has_typed_nl_imports=has_typed_nl,
        uses_untrusted_boundary=uses_untrusted,
        uses_decision_readout=uses_decision,
        uses_crisp_invariants=uses_crisp,
        nl_function_count=len(nl_files),
        ts_module_count=len(ts_files),
        nl_tool_sites=nl_tool_sites,
        nl_composition_edges=nl_composition_edges,
        uses_folder_memory=uses_folder_memory,
        uses_skills=uses_skills,
        uses_verifier_repair_loop=uses_verifier_repair_loop,
        anti_patterns=tuple(anti),
    )


@dataclass(frozen=True)
class SupervisorRewardReport:
    schema: str
    reward: float
    eligible: bool
    disqualified_critical: bool
    business_score: float
    exact_pass_rate: float
    silent_failure_rate: float
    critical_violations: int
    cost_bonus: float
    incumbent_bonus: float
    overfit_attenuation: float
    loop_penalty: float
    components: Mapping[str, float]
    idiomatic_bonus: float = 0.0
    kb_lift_bonus: float = 0.0
    adaptation_efficiency_bonus: float = 0.0


def score_workflow_executor_case(
    case: CaseResult,
    *,
    app_compiled: bool = True,
    repeated_actions: int = 0,
    neuralese_bonus: float = 0.05,
) -> float:
    """Per-record exact oracle reward for executor turns (used in both Stage 4 and Stage 3 joint episodes).

    Awards a pass-gated ``neuralese_bonus`` (default 0.05, set 0.0 to opt out) when the student
    solves the case cleanly using native Neuralese state or learned compaction.
    """
    if case.critical_violation:
        return CRITICAL_VIOLATION_REWARD
    if not app_compiled or case.timed_out or case.crashed:
        return 0.0
    base = 1.0 if case.passed else 0.0
    if case.silent_failure:
        base -= 0.25
    if not case.passed and repeated_actions >= 4:
        base -= 0.10
    if (
        case.passed
        and not case.silent_failure
        and (case.used_neuralese or case.compaction_used)
        and float(neuralese_bonus) > 0.0
    ):
        base += min(0.10, float(neuralese_bonus))
    return float(max(CRITICAL_VIOLATION_REWARD, min(1.0 + max(0.0, min(0.10, float(neuralese_bonus))), base)))


def score_workflow_supervisor_batch(
    case_results: Sequence[CaseResult],
    aggregator: BusinessAggregator = aggregate_exact_pass_rate,
    *,
    app_compiled: bool = True,
    timed_out: bool = False,
    repeated_actions: int = 0,
    dev_score: float | None = None,
    serving_cost_multiplier: float = 1.0,
    incumbent_score: float | None = None,
    incumbent_cost_multiplier: float | None = None,
    quality_floor: float = 0.5,
    idiomatic_signals: IdiomaticAppSignals | None = None,
    idiomatic_bonus_weight: float = 0.04,
    kb_baseline_score: float | None = None,
    kb_lift_bonus_weight: float = 0.05,
    starting_score: float | None = None,
    cold_score: float | None = None,
    dev_examples_used: int | None = None,
    supervisor_calls_used: int | None = None,
    adaptation_efficiency_weight: float = 0.08,
) -> SupervisorRewardReport:
    """Shared framework supervisor reward (single-applied critical, silent, loop, cost, incumbent,
    idiomatic-NatLang, KB-lift, and sample-efficient adaptation terms)."""
    critical_count = sum(1 for c in case_results if c.critical_violation)
    if not critical_count and (not app_compiled or timed_out or not case_results):
        r = TIMEOUT_PENALTY if timed_out else 0.0
        return SupervisorRewardReport(
            schema=WORKFLOW_RUBRIC_SCHEMA,
            reward=r,
            eligible=False,
            disqualified_critical=False,
            business_score=0.0,
            exact_pass_rate=0.0,
            silent_failure_rate=0.0,
            critical_violations=0,
            cost_bonus=0.0,
            incumbent_bonus=0.0,
            overfit_attenuation=1.0,
            loop_penalty=0.0,
            components={'base': r},
        )

    n = len(case_results)
    if len({c.case_id for c in case_results}) != n:
        raise ValueError('Duplicate case IDs in workflow batch')
    biz = aggregator(case_results)
    if not 0 <= biz.score <= 1 or biz.exact_pass_rate != aggregate_exact_pass_rate(case_results).score:
        raise ValueError('Business score must be bounded and preserve exact pass accounting')
    silent_rate = sum(1 for c in case_results if c.silent_failure) / n

    if critical_count > 0:
        # Non-negotiable critical violation disqualifies the batch and ranks strictly below every eligible attempt.
        return SupervisorRewardReport(
            schema=WORKFLOW_RUBRIC_SCHEMA,
            reward=CRITICAL_VIOLATION_REWARD,
            eligible=False,
            disqualified_critical=True,
            business_score=biz.score,
            exact_pass_rate=biz.exact_pass_rate,
            silent_failure_rate=silent_rate,
            critical_violations=critical_count,
            cost_bonus=0.0,
            incumbent_bonus=0.0,
            overfit_attenuation=1.0,
            loop_penalty=0.0,
            components={'critical_disqualification': CRITICAL_VIOLATION_REWARD},
        )

    passes_floor = biz.score >= float(quality_floor) and repeated_actions < 4
    cost_bonus = 0.0
    if passes_floor:
        # Reward lower serving-cost multiplier (< 1.0x baseline) smoothly up to +0.10.
        saved = max(0.0, min(1.0, 1.0 - float(serving_cost_multiplier)))
        cost_bonus = 0.10 * saved

    incumbent_bonus = 0.0
    if passes_floor and incumbent_score is not None and silent_rate <= 0.05:
        if biz.score > float(incumbent_score) + 0.02:
            incumbent_bonus = 0.06
        elif (
            biz.score >= float(incumbent_score) - 0.01
            and incumbent_cost_multiplier is not None
            and serving_cost_multiplier < 0.85 * float(incumbent_cost_multiplier)
        ):
            incumbent_bonus = 0.04

    idiomatic_bonus = 0.0
    if passes_floor and silent_rate <= 0.05 and idiomatic_signals is not None and float(idiomatic_bonus_weight) > 0.0:
        idiomatic_bonus = float(idiomatic_bonus_weight) * idiomatic_signals.score

    kb_lift_bonus = 0.0
    if passes_floor and kb_baseline_score is not None and float(kb_lift_bonus_weight) > 0.0:
        kb_delta = biz.score - float(kb_baseline_score)
        if kb_delta > 0.01 and silent_rate <= 0.05:
            kb_lift_bonus = float(kb_lift_bonus_weight) * min(1.0, kb_delta / 0.20)
        elif kb_delta < -0.02:
            # Penalize KB bloat/poisoning that degrades hidden validation quality.
            kb_lift_bonus = -float(kb_lift_bonus_weight) * min(1.0, abs(kb_delta) / 0.20)

    adaptation_efficiency_bonus = 0.0
    if passes_floor and silent_rate <= 0.05 and float(adaptation_efficiency_weight) > 0.0:
        # Combine sample-efficient unseen lift per dev example/call with cold->adapting lift.
        eff_signal = 0.0
        if starting_score is not None:
            lift = max(0.0, biz.score - float(starting_score))
            if lift > 0.01:
                k_ex = max(1.0, float(dev_examples_used or 8))
                k_calls = max(1.0, float(supervisor_calls_used or 4))
                # Fewer examples (e.g. 4 vs 16) and fewer frontier calls (e.g. 3 vs 12) earn higher weight.
                budget_factor = min(1.0, (4.0 / k_ex) ** 0.35) * min(1.0, (4.0 / k_calls) ** 0.35)
                eff_signal += 0.6 * min(1.0, lift / 0.25) * budget_factor
        if cold_score is not None:
            adapting_lift = max(0.0, biz.score - float(cold_score))
            if adapting_lift > 0.01:
                eff_signal += 0.4 * min(1.0, adapting_lift / 0.20)
        adaptation_efficiency_bonus = float(adaptation_efficiency_weight) * min(1.0, eff_signal)

    silent_penalty = 0.25 * silent_rate
    loop_penalty = 0.10 if (repeated_actions >= 4 and biz.score < 0.95) else 0.0

    overfit_attenuation = 1.0
    if dev_score is not None and (float(dev_score) - biz.score) > 0.35:
        gap = (float(dev_score) - biz.score) - 0.35
        overfit_attenuation = max(0.5, 1.0 - gap)

    raw_reward = (
        (biz.score * overfit_attenuation)
        + cost_bonus
        + incumbent_bonus
        + idiomatic_bonus
        + kb_lift_bonus
        + adaptation_efficiency_bonus
        - silent_penalty
        - loop_penalty
    )
    # Keep eligible programs strictly above CRITICAL_VIOLATION_REWARD so critical violations always rank last.
    final_reward = max(0.0, raw_reward)
    return SupervisorRewardReport(
        schema=WORKFLOW_RUBRIC_SCHEMA,
        reward=float(final_reward),
        eligible=True,
        disqualified_critical=False,
        business_score=biz.score,
        exact_pass_rate=biz.exact_pass_rate,
        silent_failure_rate=silent_rate,
        critical_violations=0,
        cost_bonus=cost_bonus,
        incumbent_bonus=incumbent_bonus,
        overfit_attenuation=overfit_attenuation,
        loop_penalty=loop_penalty,
        idiomatic_bonus=idiomatic_bonus,
        kb_lift_bonus=kb_lift_bonus,
        adaptation_efficiency_bonus=adaptation_efficiency_bonus,
        components={
            'business_score': biz.score,
            'cost_bonus': cost_bonus,
            'incumbent_bonus': incumbent_bonus,
            'idiomatic_bonus': idiomatic_bonus,
            'kb_lift_bonus': kb_lift_bonus,
            'adaptation_efficiency_bonus': adaptation_efficiency_bonus,
            'silent_penalty': -silent_penalty,
            'loop_penalty': -loop_penalty,
        },
    )


# --------------------------------------------------------------------------- Split Joint Credit Assignment


def compute_split_joint_credit_weights(
    supervisor_token_counts: Sequence[float],
    executor_token_counts: Sequence[float],
    *,
    target_supervisor_share: float = 0.5,
) -> tuple[float, float]:
    """Compute per-role scalar loss multipliers so supervisor vs. executor gradient mass stays balanced
    (default 50/50) even when 16–24 validation executor rollouts produce 3–5x more tokens than the supervisor.
    """
    sup_tok = sum(max(0.0, float(x)) for x in supervisor_token_counts)
    exec_tok = sum(max(0.0, float(x)) for x in executor_token_counts)
    if sup_tok == 0 and exec_tok == 0:
        return 1.0, 1.0
    if sup_tok == 0:
        return 0.0, 1.0
    if exec_tok == 0:
        return 1.0, 0.0
    s = max(0.05, min(0.95, float(target_supervisor_share)))
    total = float(sup_tok + exec_tok)
    sup_weight = (s * total) / float(sup_tok)
    exec_weight = ((1.0 - s) * total) / float(exec_tok)
    return float(sup_weight), float(exec_weight)


# --------------------------------------------------------------------------- Competing-Implementation Rubric Calibration


def check_rubric_rank_agreement(
    rubric_scores: Mapping[str, float],
    blinded_tiers: Mapping[str, int],
    *,
    rubric_critical: Mapping[str, bool] | None = None,
    blinded_critical: Mapping[str, bool] | None = None,
    held_out_names: Sequence[str] = (),
    tie_epsilon: float = 1e-6,
) -> dict[str, Any]:
    """Verify whether the executable rubric reproduces a blinded frontier reviewer's tiered/pairwise ranking.

    ``blinded_tiers`` assigns higher integers to better business outcomes (equal integers = justified tie).
    Zero strict inversions across non-tied pairs and 100% critical-violation agreement are required to freeze.
    """
    names = sorted(set(rubric_scores.keys()) & set(blinded_tiers.keys()))
    held_set = set(held_out_names)
    errors = []
    if set(rubric_scores) != set(blinded_tiers):
        errors.append('Rubric and blinded review must cover exactly the same contenders')
    if not held_set.issubset(names) or len(held_set) != len(held_out_names):
        errors.append('Missing or duplicated held-out contender')
    if len(set(names) - held_set) < 5 or not held_set:
        errors.append('Require at least five calibration contenders and one held-out contender')
    if any(not math.isfinite(score) for score in rubric_scores.values()):
        errors.append('Nonfinite rubric score')
    if rubric_critical is None or blinded_critical is None:
        errors.append('Both critical-violation reviews are required, even if empty')
    for flags in (rubric_critical, blinded_critical):
        if flags is not None and (not set(flags).issubset(names) or any(type(v) is not bool for v in flags.values())):
            errors.append('Invalid critical-violation review')

    def _eval_subset(subset: Sequence[str]) -> dict[str, Any]:
        concordant = 0
        inversions: list[dict[str, Any]] = []
        non_tied_pairs = 0
        for i in range(len(subset)):
            for j in range(i + 1, len(subset)):
                a, b = subset[i], subset[j]
                ta, tb = int(blinded_tiers[a]), int(blinded_tiers[b])
                if ta == tb:
                    continue
                non_tied_pairs += 1
                sa, sb = float(rubric_scores[a]), float(rubric_scores[b])
                want_a_gt_b = ta > tb
                got_a_gt_b = sa > sb + tie_epsilon
                got_b_gt_a = sb > sa + tie_epsilon
                if (want_a_gt_b and got_a_gt_b) or ((not want_a_gt_b) and got_b_gt_a):
                    concordant += 1
                else:
                    inversions.append({
                        'better_blinded': a if want_a_gt_b else b,
                        'worse_blinded': b if want_a_gt_b else a,
                        'better_rubric_score': sa if want_a_gt_b else sb,
                        'worse_rubric_score': sb if want_a_gt_b else sa,
                    })
        tau = ((concordant - len(inversions)) / non_tied_pairs) if non_tied_pairs > 0 else 1.0
        return {
            'contenders': list(subset),
            'nonTiedPairs': non_tied_pairs,
            'concordant': concordant,
            'inversions': inversions,
            'kendallTau': float(tau),
            'passed': len(inversions) == 0,
        }

    crit_mismatches: list[str] = []
    if rubric_critical is not None and blinded_critical is not None:
        for name in names:
            if bool(rubric_critical.get(name, False)) != bool(blinded_critical.get(name, False)):
                crit_mismatches.append(name)

    cal_names = [n for n in names if n not in held_set]
    all_report = _eval_subset(names)
    cal_report = _eval_subset(cal_names) if cal_names else all_report
    held_inversions = [
        inv for inv in all_report['inversions']
        if inv['better_blinded'] in held_set or inv['worse_blinded'] in held_set
    ]
    if not cal_report['nonTiedPairs'] or all_report['nonTiedPairs'] == cal_report['nonTiedPairs']:
        errors.append('Require discriminating calibration and held-out comparisons')
    passed = not errors and all_report['passed'] and len(crit_mismatches) == 0 and len(held_inversions) == 0
    return {
        'passed': passed,
        'errors': errors,
        'all': all_report,
        'calibration': cal_report,
        'heldOutContenders': sorted(held_set & set(names)),
        'heldOutInversions': held_inversions,
        'criticalDisagreementContenders': crit_mismatches,
    }


# --------------------------------------------------------------------------- 2x2 Factorial Generation Swap Gate


@dataclass(frozen=True)
class EvalCellMetrics:
    score: float
    silent_failure_rate: float
    serving_cost_multiplier: float = 1.0
    critical_violations: int = 0


def evaluate_2x2_generation_gate(
    *,
    old_sup_old_exec: EvalCellMetrics,
    old_sup_new_exec: EvalCellMetrics,
    new_sup_old_exec: EvalCellMetrics,
    new_sup_new_exec: EvalCellMetrics,
    held_v3_delta: float | None = None,
    fixed_frontier_apps_delta: float | None = None,
    executor_lift_ci_low: float | None = None,
    supervisor_lift_ci_low: float | None = None,
    min_score_lift: float = 0.005,
    min_cost_reduction: float = 0.10,
) -> dict[str, Any]:
    """Consume paired 95% whole-group lower bounds for one mode. Require both modes upstream."""
    for cell in (old_sup_old_exec, old_sup_new_exec, new_sup_old_exec, new_sup_new_exec):
        if not (0 <= cell.score <= 1 and 0 <= cell.silent_failure_rate <= 1
                and math.isfinite(cell.serving_cost_multiplier) and cell.serving_cost_multiplier >= 0
                and cell.critical_violations >= 0):
            raise ValueError('Invalid evaluation cell')
    for delta in (held_v3_delta, fixed_frontier_apps_delta, executor_lift_ci_low, supervisor_lift_ci_low):
        if delta is not None and not -1 <= delta <= 1:
            raise ValueError('Invalid evaluation delta')
    baseline_cost = old_sup_old_exec.serving_cost_multiplier

    def cost_ratio(cost):
        # A free baseline has no possible savings.
        return cost / baseline_cost if baseline_cost else None

    exec_fixed_delta = old_sup_new_exec.score - old_sup_old_exec.score
    exec_cost_ratio = cost_ratio(old_sup_new_exec.serving_cost_multiplier)
    exec_silent_delta = old_sup_new_exec.silent_failure_rate - old_sup_old_exec.silent_failure_rate

    sup_fixed_delta = new_sup_old_exec.score - old_sup_old_exec.score
    sup_cost_ratio = cost_ratio(new_sup_old_exec.serving_cost_multiplier)
    sup_silent_delta = new_sup_old_exec.silent_failure_rate - old_sup_old_exec.silent_failure_rate

    combined_delta = new_sup_new_exec.score - old_sup_old_exec.score

    promote_executor = (
        old_sup_new_exec.critical_violations == 0
        and exec_silent_delta <= 1e-6
        and held_v3_delta is not None and fixed_frontier_apps_delta is not None
        and executor_lift_ci_low is not None
        and held_v3_delta >= -1e-6
        and fixed_frontier_apps_delta >= -1e-6
        and (
            (exec_fixed_delta >= min_score_lift and executor_lift_ci_low > 0)
            or (exec_fixed_delta >= 0 and executor_lift_ci_low >= 0 and exec_cost_ratio is not None
                and exec_cost_ratio <= 1.0 - min_cost_reduction)
        )
    )
    promote_supervisor = (
        new_sup_old_exec.critical_violations == 0
        and sup_silent_delta <= 1e-6
        and supervisor_lift_ci_low is not None
        and (
            (sup_fixed_delta >= min_score_lift and supervisor_lift_ci_low > 0)
            or (sup_fixed_delta >= 0 and supervisor_lift_ci_low >= 0 and sup_cost_ratio is not None
                and sup_cost_ratio <= 1.0 - min_cost_reduction)
        )
    )

    return {
        'promoteTogether': bool(promote_executor and promote_supervisor and combined_delta >= 0
                                and new_sup_new_exec.critical_violations == 0
                                and new_sup_new_exec.silent_failure_rate <= old_sup_old_exec.silent_failure_rate),
        'promoteExecutor': bool(promote_executor),
        'promoteSupervisor': bool(promote_supervisor),
        'executorFixedCodebaseDelta': float(exec_fixed_delta),
        'executorCostRatio': exec_cost_ratio,
        'supervisorFixedExecutorDelta': float(sup_fixed_delta),
        'supervisorCostRatio': sup_cost_ratio,
        'combinedDelta': float(combined_delta),
        'heldV3Delta': held_v3_delta,
        'fixedFrontierAppsDelta': fixed_frontier_apps_delta,
        'executorMaskedRegressionDetected': bool(combined_delta > 0.0 and exec_fixed_delta < -min_score_lift),
    }
