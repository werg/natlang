"""Four-family task rubrics and mid-training trajectory recorder for Tinker Inkling-2-Mini hill-climbing.

All four rubrics enforce the same Natlang reward-hygiene invariants:
  1. Binary exact oracle pass (`1.0`) is strictly dominant over any partial credit.
  2. Timed-out and token-cap-truncated episodes ALWAYS score `0.0` (never dropped from RL batches).
  3. Efficiency / conciseness tie-breakers apply ONLY on passing rollouts so the model never truncates hard reasoning.
  4. Meta-skills (memetic guidance, Librarian KB edits) are scored strictly by counterfactual confirmation lift.

``TrajectoryRecorder`` archives EVERY scored episode (including mid-training trajectories while Inkling is still
learning) in standard ``natlang.rollout/1`` JSONL format so ``LFM3-1.7B`` Expert Iteration, SFT, and ``SleepInbox``
contrastive reflections can train on them directly.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass
import json
import math
import time
from pathlib import Path
from typing import Any, Mapping, Sequence


@dataclass(frozen=True)
class RubricScore:
    """Structured reward output from any Natlang Tinker rubric."""

    family: str
    reward: float
    passed: bool
    timed_out: bool
    components: dict[str, float]


def _clamp01(x: float) -> float:
    return max(0.0, min(1.0, float(x)))


def _efficiency_bonus(
    used: float | None,
    budget: float | None,
    max_bonus: float,
) -> float:
    """Pass-only efficiency bonus in ``[0, max_bonus]`` rewarding lower token/call/size usage."""
    if max_bonus <= 0.0 or used is None or budget is None or budget <= 0.0:
        return 0.0
    frac_saved = _clamp01(1.0 - (float(used) / float(budget)))
    return float(max_bonus) * frac_saved


# --------------------------------------------------------------------------- Rubric 1: Real-Repo SWE Call Trees


def score_repo_swe_rubric(
    *,
    all_tests_passed: bool,
    timed_out: bool = False,
    truncated: bool = False,
    newly_passing_tests: int = 0,
    total_target_tests: int = 0,
    regressed_tests: int = 0,
    model_calls: int | None = None,
    call_budget: int | None = None,
    max_partial_credit: float = 0.4,
    efficiency_bonus_cap: float = 0.05,
) -> RubricScore:
    """Rubric 1: Real-repo multi-file software engineering wrapped as Natlang subfunction call trees.

    - Timed-out / truncated -> ``0.0``.
    - Full pass (zero regressions) -> ``1.0 + pass-only efficiency bonus (<= 0.05)``.
    - Partial credit (``<= 0.4``) ONLY if ``regressed_tests == 0`` and ``newly_passing_tests > 0``.
    """
    is_to = bool(timed_out or truncated)
    if is_to:
        return RubricScore(
            family='repo_swe',
            reward=0.0,
            passed=False,
            timed_out=True,
            components={'base': 0.0, 'partial': 0.0, 'efficiency': 0.0},
        )
    if all_tests_passed and int(regressed_tests) == 0:
        eff = _efficiency_bonus(model_calls, call_budget, efficiency_bonus_cap)
        return RubricScore(
            family='repo_swe',
            reward=1.0 + eff,
            passed=True,
            timed_out=False,
            components={'base': 1.0, 'partial': 0.0, 'efficiency': eff},
        )
    partial = 0.0
    if int(regressed_tests) == 0 and int(total_target_tests) > 0 and int(newly_passing_tests) > 0:
        frac = _clamp01(float(newly_passing_tests) / float(total_target_tests))
        partial = min(float(max_partial_credit), float(max_partial_credit) * frac)
    return RubricScore(
        family='repo_swe',
        reward=partial,
        passed=False,
        timed_out=False,
        components={'base': 0.0, 'partial': partial, 'efficiency': 0.0},
    )


# --------------------------------------------------------------------------- Rubric 2: Natlang Program Authoring


def score_program_authoring_rubric(
    *,
    confirmation_passed: int,
    confirmation_total: int,
    dev_passed: int | None = None,
    dev_total: int | None = None,
    timed_out: bool = False,
    truncated: bool = False,
    program_chars: int | None = None,
    char_budget: int | None = None,
    pass_threshold: float = 1.0,
    compactness_bonus_cap: float = 0.05,
) -> RubricScore:
    """Rubric 2: Meta-Natlang program authoring & self-optimization.

    Scored strictly on the **separate hidden confirmation split** (never dev split!). Compactness bonus applies only
    when confirmation pass rate reaches ``pass_threshold``.
    """
    is_to = bool(timed_out or truncated)
    if is_to or int(confirmation_total) <= 0:
        return RubricScore(
            family='program_authoring',
            reward=0.0,
            passed=False,
            timed_out=is_to,
            components={'confirmation_rate': 0.0, 'compactness': 0.0},
        )
    conf_rate = _clamp01(float(confirmation_passed) / float(confirmation_total))
    passed = conf_rate >= float(pass_threshold)
    compact = _efficiency_bonus(program_chars, char_budget, compactness_bonus_cap) if passed else 0.0
    comps: dict[str, float] = {'confirmation_rate': conf_rate, 'compactness': compact}
    if dev_passed is not None and dev_total is not None and int(dev_total) > 0:
        comps['dev_rate_telemetry_only'] = _clamp01(float(dev_passed) / float(dev_total))
    return RubricScore(
        family='program_authoring',
        reward=conf_rate + compact,
        passed=passed,
        timed_out=False,
        components=comps,
    )


# --------------------------------------------------------------------------- Rubric 3: Big-Brain -> LFM3 Delegation


def score_delegation_steering_rubric(
    *,
    task_passed: bool,
    timed_out: bool = False,
    truncated: bool = False,
    inkling_tokens: int | None = None,
    inkling_token_budget: int | None = None,
    worker_calls_succeeded: int = 0,
    worker_calls_total: int = 0,
    efficiency_bonus_cap: float = 0.08,
    delegation_bonus_cap: float = 0.04,
) -> RubricScore:
    """Rubric 3: Heterogeneous orchestration where Inkling steers ``LFM3-1.7B`` child subfunction workers.

    Rewards exact final task oracle pass, plus pass-only bonuses for conserving Inkling tokens and successfully
    delegating child subfunction execution to ``LFM3-1.7B``.
    """
    is_to = bool(timed_out or truncated)
    if is_to or not task_passed:
        return RubricScore(
            family='delegation_steering',
            reward=0.0,
            passed=False,
            timed_out=is_to,
            components={'base': 0.0, 'inkling_efficiency': 0.0, 'worker_delegation': 0.0},
        )
    eff = _efficiency_bonus(inkling_tokens, inkling_token_budget, efficiency_bonus_cap)
    deleg = 0.0
    if int(worker_calls_total) > 0 and int(worker_calls_succeeded) > 0:
        deleg = float(delegation_bonus_cap) * _clamp01(float(worker_calls_succeeded) / float(worker_calls_total))
    return RubricScore(
        family='delegation_steering',
        reward=1.0 + eff + deleg,
        passed=True,
        timed_out=False,
        components={'base': 1.0, 'inkling_efficiency': eff, 'worker_delegation': deleg},
    )


# --------------------------------------------------------------------------- Rubric 4: Counterfactual Lift (Memetic / Librarian)


def score_counterfactual_lift_rubric(
    *,
    pass_rate_with: float,
    pass_rate_without: float,
    timed_out: bool = False,
    truncated: bool = False,
    regressions: int = 0,
    regression_penalty: float = 0.25,
    min_positive_lift: float = 0.01,
) -> RubricScore:
    """Rubric 4: Counterfactual confirmation lift for Memetic guidance and Librarian KB edits.

    ``reward = (pass_rate_with - pass_rate_without) - regression_penalty * regressions`` (clamped to ``[-1.0, 1.0]``).
    Timed-out / truncated attempts score ``-0.5`` (strictly worse than a safe no-op ``SKIP`` with lift ``0.0``).
    """
    is_to = bool(timed_out or truncated)
    if is_to:
        return RubricScore(
            family='counterfactual_lift',
            reward=-0.5,
            passed=False,
            timed_out=True,
            components={'lift': 0.0, 'regression_penalty': 0.0},
        )
    lift = _clamp01(pass_rate_with) - _clamp01(pass_rate_without)
    pen = max(0, int(regressions)) * float(regression_penalty)
    reward = max(-1.0, min(1.0, lift - pen))
    passed = lift >= float(min_positive_lift) and int(regressions) == 0
    return RubricScore(
        family='counterfactual_lift',
        reward=reward,
        passed=passed,
        timed_out=False,
        components={'lift': lift, 'regression_penalty': pen},
    )


# --------------------------------------------------------------------------- Trajectory Recorder (feeds LFM3-1.7B EI/SFT)


class TrajectoryRecorder:
    """Append-only ``natlang.rollout/1`` archive capturing Inkling episodes (even mid-training!) for ``LFM3-1.7B``.

    Rejects held-v3/v2 task IDs fail-closed so recorded trajectories can be ingested directly into ``LFM3-1.7B``
    SFT/Expert Iteration and ``SleepInbox`` contrastive post-mortems without contamination risk.
    """

    def __init__(
        self,
        out_path: str | Path,
        *,
        excluded_ids: frozenset[str] = frozenset(),
        model_id: str = 'thinkingmachines/Inkling-2-Mini:peft:65536:free',
        provider: str = 'tinker',
    ) -> None:
        self.out_path = Path(out_path)
        self.out_path.parent.mkdir(parents=True, exist_ok=True)
        self.excluded_ids = excluded_ids
        self.model_id = str(model_id)
        self.provider = str(provider)
        self.written = 0
        self.skipped_held = 0

    def record_episode(
        self,
        *,
        task_id: str,
        turns: Sequence[Mapping[str, Any]],
        score: RubricScore,
        step: int = 0,
        checkpoint_path: str | None = None,
        source_groups: Sequence[str] | None = None,
        metadata: Mapping[str, Any] | None = None,
    ) -> bool:
        """Persist one scored episode. Returns ``True`` if written, ``False`` if blocked by held exclusion."""
        if str(task_id) in self.excluded_ids:
            self.skipped_held += 1
            return False
        if source_groups and any(str(g) in self.excluded_ids for g in source_groups):
            self.skipped_held += 1
            return False
        if not math.isfinite(score.reward):
            raise ValueError(f'Non-finite rubric reward for {task_id}: {score.reward}')

        record = {
            'schema': 'natlang.rollout/1',
            'recorded_at': round(time.time(), 3),
            'task_id': str(task_id),
            'source': 'teacher',
            'teacher': f'{self.provider}:{self.model_id}',
            'checkpoint_path': checkpoint_path,
            'training_step': int(step),
            'rubric': asdict(score),
            'reward': float(score.reward),
            'passed': bool(score.passed),
            'timed_out': bool(score.timed_out),
            'turns': [dict(t) for t in turns],
            'metadata': dict(metadata or {}),
        }
        with self.out_path.open('a', encoding='utf-8') as fh:
            fh.write(json.dumps(record, ensure_ascii=False, sort_keys=True) + '\n')
        self.written += 1
        return True
