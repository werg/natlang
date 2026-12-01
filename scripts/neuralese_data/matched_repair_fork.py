#!/usr/bin/env python3
"""Matched Failure->Repair Forking & 3-Way Routing Decision Head Pipeline.

Takes archived LFM3 failure rollouts, enforces fail-closed held-set separation via
``held_eval.training_exclusion_ids()`` with full case-metadata enrichment (``curriculum.split_group``,
``source_groups``, ``source_ids``), selects real call-boundary fork points, and runs a matched 3-way
counterfactual from the **exact same call prefix and seed**:

  - **Arm 0 (``continue_local``):** unassisted LFM3 retry from the fork prefix -> ``(oracle_reward_0, tokens_0, latency_ms_0)``
  - **Arm 1 (``retrieve_kb``):** LFM3 + retrieved KB lesson from the fork prefix -> ``(oracle_reward_1, tokens_1, latency_ms_1)``
    (optional when a KB retriever / lesson bank is supplied)
  - **Arm 2 (``escalate_inkling``):** Inkling supplies 1 candidate repair turn -> hand control back to the SAME LFM3
    checkpoint to finish -> ``(oracle_reward_2, tokens_2, latency_ms_2)``

Keeps verified repairs strictly when ``oracle_reward_2 > oracle_reward_0`` (counterfactual improvement!), and from
ONE single experiment writes ALL FOUR downstream artifacts:
  1. ``repair-episodes.jsonl``: verified repair trajectories in ``ingest_tinker_trajectories.py`` / ``natlang.rollout/1``
     format (marking teacher ``<think>`` strictly as zero-weight context, never target).
  2. ``privileged-kb-rows.jsonl``: genuine privileged context (``failed attempt + Inkling repair rationale``) in
     ``train_inkling_kb_encoder.py`` / ``run_t2.py`` schema with stratified ``train`` / ``dev-seen`` / ``dev-unseen`` splits.
  3. ``kb-hard-negatives.jsonl``: ``(query_prefix, positive_lesson, hard_negative_failed_attempt)`` triples for
     contrastive KB retrieval-key training.
  4. ``routing-decision-rows.jsonl``: calibrated 3-way routing targets
     (``options: ["continue_local", "retrieve_kb", "escalate_inkling"]``, chosen by
     ``oracle_reward - lambda_tok * extra_tokens - lambda_lat * extra_latency_ms``, with full tokens/latency/reward
     provenance) in ``train_decision_head.py``'s exact JSONL schema.
"""
from __future__ import annotations

import argparse
from dataclasses import asdict, dataclass, field
import hashlib
import json
import math
import os
import re
import sys
import time
import urllib.request
from pathlib import Path
from typing import Any, Callable, Mapping, Sequence

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
for _p in (str(REPO / 'training' / 'neuralese'), str(REPO), str(HERE)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from natlang_neuralese.compiler.compiled_site import HEADER_OPEN, HEADER_STOPS  # noqa: E402
from prepare_privileged_kb_rows import (  # noqa: E402
    _extract_failure_symptom,
    _iter_jsonl,
    _strip_think_block,
    _target_text,
    assign_stratified_splits,
    filter_held_rows,
)

ROUTING_OPTIONS: tuple[str, ...] = ('continue_local', 'retrieve_kb', 'escalate_inkling')
REPAIR_EPISODE_SCHEMA = 'natlang.rollout/1'
KB_HARD_NEGATIVE_SCHEMA = 'natlang.kb-hard-negative/1'
ROUTING_DECISION_SCHEMA = 'natlang.routing-decision/1'
PIPELINE_SUMMARY_SCHEMA = 'natlang.matched-repair-fork-summary/1'

_ERROR_RESULT_RE = re.compile(
    r'(?:^\s*(?:[A-Z][A-Za-z]*Error\b|Error\b|\d+:\d+ [a-z][a-z-]*:|rejected\b|[A-Za-z_][\w.]*: failed:)'
    r'|\bTraceback \(most recent call last\)|\bAssertionError\b|\bException\b)',
    re.MULTILINE,
)
_THINK_RE = re.compile(r'<think>(.*?)</think>', re.DOTALL | re.IGNORECASE)


def _sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode('utf-8', errors='replace')).hexdigest()


def _message_text(msg: Mapping[str, Any]) -> str:
    content = msg.get('content')
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return ''.join(str(p.get('text') or '') for p in content if isinstance(p, Mapping))
    return ''


def _extract_reasoning_and_clean_target(target: Mapping[str, Any]) -> tuple[str, dict[str, Any]]:
    """Split teacher reasoning/think blocks out of ``target`` so teacher ``<think>`` is strictly context, never target."""
    reasoning_parts: list[str] = []
    for k in ('reasoning_content', 'reasoning', 'thinking'):
        v = target.get(k)
        if isinstance(v, str) and v.strip():
            reasoning_parts.append(v.strip())

    raw_content = target.get('content')
    clean_content = raw_content
    if isinstance(raw_content, str) and raw_content:
        for m in _THINK_RE.finditer(raw_content):
            inner = m.group(1).strip()
            if inner and inner not in reasoning_parts:
                reasoning_parts.append(inner)
        clean_content = _THINK_RE.sub('', raw_content).strip()

    reasoning = '\n'.join(reasoning_parts).strip()
    cleaned: dict[str, Any] = {'role': str(target.get('role') or 'assistant')}
    if clean_content is not None:
        cleaned['content'] = clean_content
    if target.get('tool_calls'):
        cleaned['tool_calls'] = target['tool_calls']
    if reasoning:
        cleaned['reasoning_content'] = reasoning
    return reasoning, cleaned


def _extract_header_from_messages(messages: Sequence[Mapping[str, Any]]) -> str:
    """Extract the unique Natlang call-site header from ``messages`` if present, else the opening user text."""
    for m in messages:
        if not isinstance(m, Mapping):
            continue
        txt = _message_text(m)
        if HEADER_OPEN in txt:
            c_start = txt.index(HEADER_OPEN)
            stops = [txt.find(s, c_start + len(HEADER_OPEN)) for s in HEADER_STOPS]
            stops = [s for s in stops if s > c_start]
            if stops:
                return txt[c_start : min(stops)].strip()
            return txt[c_start:].strip()
    for m in messages:
        if isinstance(m, Mapping) and m.get('role') == 'user':
            txt = _message_text(m).strip()
            if txt:
                return txt[:1200]
    return ''


def _extract_query_prefix(fork: 'ForkPoint') -> str:
    """Extract a clean consumer query prefix for KB retrieval & contrastive key training."""
    from natlang_neuralese.compiler.hkb_bridge import strip_seed_kb_query_boilerplate

    if fork.header:
        cleaned = strip_seed_kb_query_boilerplate(fork.header).strip()
        if cleaned:
            return cleaned[:1600]
    parts: list[str] = []
    for m in fork.fork_messages[-4:]:
        if not isinstance(m, Mapping):
            continue
        role = str(m.get('role') or '')
        txt = _message_text(m).strip()
        if txt:
            parts.append(f'{role}: {txt[:400]}')
    return '\n'.join(parts)[:1600] or f'{fork.family}:{fork.task_id}'


def _summarize_action(target: Mapping[str, Any] | None) -> str:
    if not isinstance(target, Mapping):
        return ''
    tcs = target.get('tool_calls') or ()
    if tcs:
        calls: list[str] = []
        for tc in tcs[:4]:
            if isinstance(tc, Mapping):
                fn = tc.get('function') if isinstance(tc.get('function'), Mapping) else {}
                name = str(fn.get('name') or tc.get('name') or '').strip()
                args = str(fn.get('arguments') if 'arguments' in fn else tc.get('arguments') or '').strip()
                calls.append(f'{name}({args[:240]})')
        if calls:
            return ' -> '.join(calls)
    return _strip_think_block(_target_text(target))[:400]


def _action_signature(turn: Mapping[str, Any]) -> str | None:
    target = turn.get('target') or turn.get('assistant_message') or {}
    if not isinstance(target, Mapping):
        return None
    tcs = target.get('tool_calls') or ()
    if not tcs:
        txt = _strip_think_block(str(target.get('content') or '')).strip()
        return f'text:{txt[:200]}' if txt else None
    sig = []
    for tc in tcs:
        if isinstance(tc, Mapping):
            fn = tc.get('function') if isinstance(tc.get('function'), Mapping) else {}
            sig.append((str(fn.get('name') or tc.get('name') or ''), str(fn.get('arguments') or '')))
    return json.dumps(sig, sort_keys=True, ensure_ascii=False)


def _turn_produces_tool_error(turns: Sequence[Mapping[str, Any]], idx: int) -> tuple[bool, str]:
    """Return ``(True, error_excerpt)`` if any tool call emitted at ``turns[idx]`` produced an error in later turns."""
    target = turns[idx].get('target') or turns[idx].get('assistant_message') or {}
    if not isinstance(target, Mapping):
        return False, ''
    tcs = target.get('tool_calls') or ()
    if not tcs:
        return False, ''
    later_tool_outputs: dict[str, str] = {}
    for later in turns[idx + 1 :]:
        for m in later.get('messages') or ():
            if isinstance(m, Mapping) and m.get('role') == 'tool' and m.get('tool_call_id') is not None:
                later_tool_outputs[str(m['tool_call_id'])] = _message_text(m)
    for tc in tcs:
        if isinstance(tc, Mapping) and tc.get('id') is not None:
            out = later_tool_outputs.get(str(tc['id']), '')
            if out and _ERROR_RESULT_RE.search(out):
                return True, out.strip()[:400]
    return False, ''


def _messages_contain_tool_error(messages: Sequence[Mapping[str, Any]]) -> str:
    for m in reversed(list(messages)):
        if isinstance(m, Mapping) and m.get('role') == 'tool':
            txt = _message_text(m).strip()
            if txt and _ERROR_RESULT_RE.search(txt):
                return txt[:400]
    return ''


@dataclass(frozen=True)
class ForkPoint:
    """Deterministic call-boundary fork point selected from an archived LFM3 failure rollout."""

    task_id: str
    family: str
    source_groups: tuple[str, ...]
    source_ids: tuple[str, ...]
    episode_key: str
    fork_turn_index: int
    fork_reason: str
    prefix_turns: list[dict[str, Any]]
    fork_messages: list[dict[str, Any]]
    fork_tools: list[dict[str, Any]]
    failed_turn: dict[str, Any]
    failed_tail_turns: list[dict[str, Any]]
    failed_outcome: str
    failed_error: str
    seed: int
    header: str
    site: str
    scope: str
    task: dict[str, Any] | None = None


@dataclass
class ArmOutcome:
    """Measured outcome of one counterfactual arm from the exact same ``ForkPoint`` & ``seed``."""

    arm: str
    oracle_reward: float
    passed: bool
    tokens: int = 0
    latency_ms: float = 0.0
    timed_out: bool = False
    available: bool = True
    turns: list[dict[str, Any]] = field(default_factory=list)
    kb_lesson: str | None = None
    repair_turn: dict[str, Any] | None = None
    repair_rationale: str = ''
    outcome: str = ''
    metadata: dict[str, Any] = field(default_factory=dict)

    def __post_init__(self) -> None:
        if self.timed_out:
            self.oracle_reward = 0.0
            self.passed = False


@dataclass(frozen=True)
class CounterfactualResult:
    """Matched 3-way counterfactual bundle for one ``ForkPoint``."""

    fork: ForkPoint
    arm0_local: ArmOutcome
    arm1_kb: ArmOutcome
    arm2_escalate: ArmOutcome
    verified_repair: bool
    reward_gain: float
    chosen_label: int
    chosen_option: str
    utilities: dict[str, float | None]
    extra_tokens: dict[str, float]
    extra_latency_ms: dict[str, float]


def is_failed_train_rollout(rollout: Mapping[str, Any]) -> bool:
    """Return True iff ``rollout`` is a non-passing train-split rollout suitable for failure->repair forking."""
    if str(rollout.get('split') or 'train') != 'train':
        return False
    if rollout.get('unscored'):
        return False
    if rollout.get('passed') is True:
        return False
    outcome = str(rollout.get('outcome') or '').strip()
    if outcome == 'task_success':
        return False
    rew = rollout.get('reward')
    if isinstance(rew, Mapping):
        if float(rew.get('quality') or 0.0) >= 1.0:
            return False
    elif rew is not None and float(rew) >= 1.0:
        return False
    turns = rollout.get('turns')
    return isinstance(turns, list) and len(turns) > 0


def select_fork_point(
    rollout: Mapping[str, Any],
    *,
    base_seed: int = 42,
) -> ForkPoint | None:
    """Select the most informative real call-boundary fork point in a failed LFM3 rollout.

    Priority order:
      1. Earliest turn whose tool call produced a runtime/checker error in a later tool message.
      2. Earliest repeated/looping action turn.
      3. Earliest turn whose input ``messages`` already contain a tool error (failed recovery site).
      4. Final turn with non-empty ``messages``.
    """
    if not is_failed_train_rollout(rollout):
        return None
    turns = [dict(t) for t in (rollout.get('turns') or ()) if isinstance(t, Mapping) and (t.get('messages') or ())]
    if not turns:
        return None

    task_id = str(rollout.get('task_id') or rollout.get('id') or '').strip()
    if not task_id:
        return None
    family = str(rollout.get('family') or (rollout.get('metadata') or {}).get('family') or 'default').strip()
    source_groups = tuple(str(g) for g in (rollout.get('source_groups') or ()) if str(g))
    source_ids = tuple(str(s) for s in (rollout.get('source_ids') or ()) if str(s))
    ep_key = str(rollout.get('episode_key') or rollout.get('key') or _sha256_text(f'{task_id}:{len(turns)}')[:16])
    failed_outcome = str(rollout.get('outcome') or 'failed')

    fork_idx: int | None = None
    fork_reason = 'final_turn'
    detected_err = ''

    # 1. Earliest turn causing a tool error in a subsequent turn
    for idx in range(len(turns)):
        has_err, excerpt = _turn_produces_tool_error(turns, idx)
        if has_err:
            fork_idx = idx
            fork_reason = 'error_tool_result'
            detected_err = excerpt
            break

    # 2. Earliest repeated/looping action turn
    if fork_idx is None:
        seen_sigs: set[str] = set()
        for idx, t in enumerate(turns):
            sig = _action_signature(t)
            if sig is not None:
                if sig in seen_sigs:
                    fork_idx = idx
                    fork_reason = 'repeated_action'
                    break
                seen_sigs.add(sig)

    # 3. Earliest turn observing a tool error in its messages (failed recovery)
    if fork_idx is None:
        for idx, t in enumerate(turns):
            excerpt = _messages_contain_tool_error(t.get('messages') or ())
            if excerpt:
                fork_idx = idx
                fork_reason = 'error_recovery'
                detected_err = excerpt
                break

    # 4. Fallback: final turn
    if fork_idx is None:
        fork_idx = len(turns) - 1
        fork_reason = 'final_turn'

    failed_turn = turns[fork_idx]
    fork_messages = [dict(m) for m in (failed_turn.get('messages') or ()) if isinstance(m, Mapping)]
    if not fork_messages:
        return None
    fork_tools = [dict(tc) for tc in (failed_turn.get('tools') or ()) if isinstance(tc, Mapping)]
    failed_err = detected_err or _extract_failure_symptom(rollout)

    header = _extract_header_from_messages(fork_messages)
    site = _sha256_text(header or f'{family}:{task_id}')
    scope = str(rollout.get('scope') or (f'group:{family}' if family else 'natlang:global'))
    if not (scope == 'natlang:global' or scope.startswith(('group:', 'repo:', 'fn:'))):
        scope = f'group:{scope}'

    seed_hex = _sha256_text(f'matched-fork:{int(base_seed)}:{task_id}:{ep_key}:{fork_idx}')[:8]
    seed = int(seed_hex, 16) % (2**31 - 1)

    return ForkPoint(
        task_id=task_id,
        family=family,
        source_groups=source_groups,
        source_ids=source_ids,
        episode_key=ep_key,
        fork_turn_index=int(fork_idx),
        fork_reason=fork_reason,
        prefix_turns=turns[:fork_idx],
        fork_messages=fork_messages,
        fork_tools=fork_tools,
        failed_turn=failed_turn,
        failed_tail_turns=turns[fork_idx:],
        failed_outcome=failed_outcome,
        failed_error=failed_err,
        seed=seed,
        header=header,
        site=site,
        scope=scope,
        task=dict(rollout['task']) if isinstance(rollout.get('task'), Mapping) else None,
    )


def choose_routing_target(
    arm0_local: ArmOutcome,
    arm1_kb: ArmOutcome,
    arm2_escalate: ArmOutcome,
    *,
    lambda_tok: float = 1e-4,
    lambda_lat: float = 1e-5,
) -> tuple[int, str, dict[str, float | None], dict[str, float], dict[str, float]]:
    """Select the calibrated 3-way routing label maximizing ``oracle_reward - lambda_tok * extra_tokens - lambda_lat * extra_latency_ms``.

    ``extra_tokens`` and ``extra_latency_ms`` are non-negative costs relative to Arm 0 (``continue_local``).
    Ties strictly prefer lower index (``continue_local`` < ``retrieve_kb`` < ``escalate_inkling``).
    Unavailable arms (e.g. ``arm1_kb.available is False``) are excluded from selection.
    """
    if not math.isfinite(lambda_tok) or float(lambda_tok) < 0.0:
        raise ValueError(f'lambda_tok must be >= 0 and finite, got {lambda_tok}')
    if not math.isfinite(lambda_lat) or float(lambda_lat) < 0.0:
        raise ValueError(f'lambda_lat must be >= 0 and finite, got {lambda_lat}')

    base_tok = max(0.0, float(arm0_local.tokens))
    base_lat = max(0.0, float(arm0_local.latency_ms))
    arms = (arm0_local, arm1_kb, arm2_escalate)

    utilities: dict[str, float | None] = {}
    extra_toks: dict[str, float] = {}
    extra_lats: dict[str, float] = {}

    best_idx = 0
    best_util = -float('inf')

    for idx, (opt_name, outcome) in enumerate(zip(ROUTING_OPTIONS, arms, strict=True)):
        et = max(0.0, float(outcome.tokens) - base_tok)
        el = max(0.0, float(outcome.latency_ms) - base_lat)
        extra_toks[opt_name] = et
        extra_lats[opt_name] = el
        if not outcome.available:
            utilities[opt_name] = None
            continue
        rew = 0.0 if outcome.timed_out else float(outcome.oracle_reward)
        util = rew - float(lambda_tok) * et - float(lambda_lat) * el
        utilities[opt_name] = util
        if util > best_util + 1e-12:
            best_util = util
            best_idx = idx

    return best_idx, ROUTING_OPTIONS[best_idx], utilities, extra_toks, extra_lats


def run_matched_counterfactual(
    fork: ForkPoint,
    *,
    local_runner: Callable[..., ArmOutcome],
    inkling_repair_runner: Callable[..., dict[str, Any]] | None = None,
    kb_retriever: Callable[[ForkPoint], str | None] | None = None,
    kb_arm_runner: Callable[..., ArmOutcome] | None = None,
    escalate_arm_runner: Callable[..., ArmOutcome] | None = None,
    lambda_tok: float = 1e-4,
    lambda_lat: float = 1e-5,
) -> CounterfactualResult:
    """Execute the matched 3-way counterfactual from the **exact same call prefix & seed**.

    All arms run with ``seed=fork.seed`` from ``fork``:
      - Arm 0 (``continue_local``): ``local_runner(fork, seed=fork.seed, kb_lesson=None)``
      - Arm 1 (``retrieve_kb``): ``kb_arm_runner(fork, seed=fork.seed)`` OR ``kb_retriever(fork)`` -> ``local_runner(fork, seed=fork.seed, kb_lesson=lesson)``
      - Arm 2 (``escalate_inkling``): ``escalate_arm_runner(fork, seed=fork.seed)`` OR
        ``inkling_repair_runner(fork, seed=fork.seed)`` (1 repair turn) -> hand back to ``local_runner(fork, seed=fork.seed, injected_repair_turn=repair_turn)``!
    """
    # Arm 0: unassisted LFM3 retry from exact prefix & seed
    arm0 = local_runner(fork, seed=fork.seed, kb_lesson=None, injected_repair_turn=None)
    arm0.arm = 'continue_local'
    arm0.available = True

    # Arm 1: LFM3 + retrieved KB lesson from exact prefix & seed (optional)
    if kb_arm_runner is not None:
        arm1 = kb_arm_runner(fork, seed=fork.seed)
        arm1.arm = 'retrieve_kb'
    elif kb_retriever is not None:
        lesson = kb_retriever(fork)
        if lesson and str(lesson).strip():
            arm1 = local_runner(fork, seed=fork.seed, kb_lesson=str(lesson).strip(), injected_repair_turn=None)
            arm1.arm = 'retrieve_kb'
            arm1.available = True
            arm1.kb_lesson = str(lesson).strip()
        else:
            arm1 = ArmOutcome(
                arm='retrieve_kb', oracle_reward=0.0, passed=False, tokens=0, latency_ms=0.0, available=False,
                outcome='no_kb_hit',
            )
    else:
        arm1 = ArmOutcome(
            arm='retrieve_kb', oracle_reward=0.0, passed=False, tokens=0, latency_ms=0.0, available=False,
            outcome='kb_not_configured',
        )

    # Arm 2: Inkling supplies 1 candidate repair turn -> hand control back to SAME LFM3 checkpoint to finish
    if escalate_arm_runner is not None:
        arm2 = escalate_arm_runner(fork, seed=fork.seed)
        arm2.arm = 'escalate_inkling'
        arm2.available = True
    elif inkling_repair_runner is not None:
        repair_turn_raw = dict(inkling_repair_runner(fork, seed=fork.seed))
        raw_target = repair_turn_raw.get('target') or repair_turn_raw.get('assistant_message') or {}
        rationale, clean_target = _extract_reasoning_and_clean_target(raw_target)
        repair_turn = {
            'messages': [dict(m) for m in fork.fork_messages],
            'tools': [dict(tc) for tc in fork.fork_tools],
            'target': clean_target,
            'actor_role': 'teacher',
            'teacher_reasoning': rationale,
            'teacher_reasoning_weight': 0.0,
            'reasoning_as_context': True,
            'prompt_tokens': int(repair_turn_raw.get('prompt_tokens') or 0),
            'completion_tokens': int(repair_turn_raw.get('completion_tokens') or 0),
            'latency_ms': float(repair_turn_raw.get('latency_ms') or 0.0),
        }
        tail_outcome = local_runner(
            fork, seed=fork.seed, kb_lesson=None, injected_repair_turn=repair_turn,
        )
        inkling_toks = int(repair_turn.get('completion_tokens') or 0)
        inkling_lat = float(repair_turn.get('latency_ms') or 0.0)
        # Ensure repair turn sits first (marked teacher), followed by LFM3 student continuation turns.
        tail_turns = [
            {**dict(t), 'actor_role': str(t.get('actor_role') or 'student')}
            for t in (tail_outcome.turns or ())
        ]
        stitched_arm2_turns = [repair_turn] + tail_turns
        arm2 = ArmOutcome(
            arm='escalate_inkling',
            oracle_reward=0.0 if tail_outcome.timed_out else float(tail_outcome.oracle_reward),
            passed=bool(tail_outcome.passed) and not bool(tail_outcome.timed_out),
            tokens=inkling_toks + int(tail_outcome.tokens),
            latency_ms=inkling_lat + float(tail_outcome.latency_ms),
            timed_out=bool(tail_outcome.timed_out),
            available=True,
            turns=stitched_arm2_turns,
            repair_turn=repair_turn,
            repair_rationale=rationale or str(repair_turn_raw.get('rationale') or ''),
            outcome=tail_outcome.outcome,
            metadata={
                'inkling_tokens': inkling_toks,
                'inkling_latency_ms': inkling_lat,
                'lfm_tail_tokens': int(tail_outcome.tokens),
                'lfm_tail_latency_ms': float(tail_outcome.latency_ms),
                **dict(tail_outcome.metadata or {}),
            },
        )
    else:
        raise ValueError('run_matched_counterfactual requires either inkling_repair_runner or escalate_arm_runner')

    # Ensure repair_rationale / repair_turn are normalized even when escalate_arm_runner was injected directly
    if arm2.repair_turn is None and arm2.turns:
        arm2.repair_turn = dict(arm2.turns[0])
    if arm2.repair_turn is not None:
        raw_t = arm2.repair_turn.get('target') or arm2.repair_turn.get('assistant_message') or {}
        rat, clean_t = _extract_reasoning_and_clean_target(raw_t)
        if rat and not arm2.repair_rationale:
            arm2.repair_rationale = rat
        arm2.repair_turn = {
            **arm2.repair_turn,
            'target': clean_t,
            'actor_role': 'teacher',
            'teacher_reasoning': arm2.repair_rationale,
            'teacher_reasoning_weight': 0.0,
            'reasoning_as_context': True,
        }
        if arm2.turns:
            arm2.turns[0] = arm2.repair_turn

    # Strictly verified counterfactual improvement: oracle_reward_2 > oracle_reward_0
    r0 = 0.0 if arm0.timed_out else float(arm0.oracle_reward)
    r2 = 0.0 if arm2.timed_out else float(arm2.oracle_reward)
    reward_gain = r2 - r0
    verified_repair = (not arm2.timed_out) and (r2 > r0)

    chosen_label, chosen_option, utilities, extra_toks, extra_lats = choose_routing_target(
        arm0, arm1, arm2, lambda_tok=lambda_tok, lambda_lat=lambda_lat,
    )

    return CounterfactualResult(
        fork=fork,
        arm0_local=arm0,
        arm1_kb=arm1,
        arm2_escalate=arm2,
        verified_repair=verified_repair,
        reward_gain=reward_gain,
        chosen_label=chosen_label,
        chosen_option=chosen_option,
        utilities=utilities,
        extra_tokens=extra_toks,
        extra_latency_ms=extra_lats,
    )


# --------------------------------------------------------------------------- Artifact Builders


def build_repair_episode_row(
    res: CounterfactualResult,
    *,
    teacher_label: str = 'tinker:Inkling-2-Mini',
) -> dict[str, Any]:
    """Build one ``repair-episodes.jsonl`` row in ``ingest_tinker_trajectories.py`` / ``natlang.rollout/1`` schema."""
    fork = res.fork
    arm2 = res.arm2_escalate
    stitched_turns: list[dict[str, Any]] = []
    for t in fork.prefix_turns:
        stitched_turns.append({**dict(t), 'actor_role': 'student'})
    for idx, t in enumerate(arm2.turns):
        td = dict(t)
        if idx == 0 or td.get('actor_role') == 'teacher':
            raw_target = td.get('target') or td.get('assistant_message') or {}
            rat, clean_target = _extract_reasoning_and_clean_target(raw_target)
            td['target'] = clean_target
            td['actor_role'] = 'teacher'
            td['teacher_reasoning'] = rat or arm2.repair_rationale
            td['teacher_reasoning_weight'] = 0.0
            td['reasoning_as_context'] = True
        else:
            td.setdefault('actor_role', 'student')
        stitched_turns.append(td)

    return {
        'schema': REPAIR_EPISODE_SCHEMA,
        'recorded_at': round(time.time(), 3),
        'task_id': fork.task_id,
        'family': fork.family,
        'source': 'teacher',
        'teacher': str(teacher_label),
        'source_groups': list(fork.source_groups),
        'source_ids': list(fork.source_ids),
        'outcome': arm2.outcome or ('task_success' if arm2.passed else 'repaired'),
        'reward': float(arm2.oracle_reward),
        'passed': bool(arm2.passed),
        'timed_out': bool(arm2.timed_out),
        'turns': stitched_turns,
        'metadata': {
            'origin': 'matched_repair_fork',
            'episode_key': fork.episode_key,
            'fork_turn_index': fork.fork_turn_index,
            'fork_reason': fork.fork_reason,
            'seed': fork.seed,
            'arm0_reward': float(res.arm0_local.oracle_reward),
            'arm2_reward': float(arm2.oracle_reward),
            'reward_gain': float(res.reward_gain),
            'teacher_think_as_context': True,
        },
    }


def _format_privileged_repair_lesson(res: CounterfactualResult) -> tuple[str, str]:
    """Return ``(privileged_lesson, hard_negative_failed_attempt)`` from a verified counterfactual repair."""
    fork = res.fork
    arm2 = res.arm2_escalate
    failed_action = _summarize_action(fork.failed_turn.get('target') or fork.failed_turn.get('assistant_message'))
    failed_err = fork.failed_error or fork.failed_outcome
    hard_neg = (
        f'Failed LFM3 attempt (outcome={fork.failed_outcome}):\n'
        f'Action: {failed_action or "<empty>"}\n'
        f'Symptom: {failed_err[:400]}'
    )

    repair_target = (arm2.repair_turn or {}).get('target') or {}
    repair_action = _summarize_action(repair_target)
    rationale = (arm2.repair_rationale or '').strip()

    lesson_parts = [
        f'Verified Counterfactual Repair Lesson ({fork.family}, gain={res.reward_gain:+.3f}):',
        f'Failed attempt pitfall: {failed_action or "<empty>"} -> {failed_err[:320]}',
    ]
    if rationale:
        lesson_parts.append(f'Inkling repair rationale: {rationale[:600]}')
    if repair_action:
        lesson_parts.append(f'Verified repair action: {repair_action[:400]}')
    lesson = '\n'.join(lesson_parts)
    return lesson, hard_neg


def build_privileged_kb_row(res: CounterfactualResult) -> dict[str, Any]:
    """Build one ``privileged-kb-rows.jsonl`` row in ``train_inkling_kb_encoder.py`` / ``run_t2.py`` schema."""
    fork = res.fork
    arm2 = res.arm2_escalate
    lesson, _hard_neg = _format_privileged_repair_lesson(res)
    repair_target = dict((arm2.repair_turn or {}).get('target') or {})
    # Strip teacher reasoning from target content while keeping rationale strictly in privileged KB text.
    _rat, clean_target = _extract_reasoning_and_clean_target(repair_target)
    clean_target.pop('reasoning_content', None)

    query_prefix = _extract_query_prefix(fork)
    row_key = _sha256_text(json.dumps([
        'matched_repair_fork', fork.site, fork.task_id, fork.episode_key, fork.fork_turn_index,
    ]))
    header = fork.header or query_prefix
    if lesson.strip() == header.strip():
        lesson = f'Repair lesson:\n{lesson}'

    return {
        'site': fork.site,
        'key': row_key,
        'task_id': fork.task_id,
        'family': fork.family,
        'scope': fork.scope,
        'source_groups': list(fork.source_groups),
        'source_ids': list(fork.source_ids),
        'header': header,
        'experience_query': query_prefix,
        'messages': [dict(m) for m in fork.fork_messages],
        'tools': [dict(tc) for tc in fork.fork_tools],
        'target': clean_target,
        'source_kind': 'matched_repair_fork',
        'kb_mode': 'privileged_direct',
        'kb_experience_text': lesson,
        'source_text': lesson,
        'experience_text': lesson,
        'counterfactual': {
            'arm0_reward': float(res.arm0_local.oracle_reward),
            'arm1_reward': float(res.arm1_kb.oracle_reward) if res.arm1_kb.available else None,
            'arm2_reward': float(arm2.oracle_reward),
            'reward_gain': float(res.reward_gain),
            'fork_turn_index': fork.fork_turn_index,
            'fork_reason': fork.fork_reason,
            'seed': fork.seed,
        },
    }


def build_kb_hard_negative_row(res: CounterfactualResult) -> dict[str, Any]:
    """Build one ``kb-hard-negatives.jsonl`` contrastive triple ``(query_prefix, positive_lesson, hard_negative_failed_attempt)``."""
    fork = res.fork
    lesson, hard_neg = _format_privileged_repair_lesson(res)
    return {
        'schema': KB_HARD_NEGATIVE_SCHEMA,
        'task_id': fork.task_id,
        'family': fork.family,
        'scope': fork.scope,
        'source_groups': list(fork.source_groups),
        'source_ids': list(fork.source_ids),
        'fork_turn_index': fork.fork_turn_index,
        'fork_reason': fork.fork_reason,
        'seed': fork.seed,
        'query_prefix': _extract_query_prefix(fork),
        'positive_lesson': lesson,
        'hard_negative_failed_attempt': hard_neg,
        'reward_gain': float(res.reward_gain),
    }


def build_routing_decision_row(
    res: CounterfactualResult,
    *,
    lambda_tok: float = 1e-4,
    lambda_lat: float = 1e-5,
) -> dict[str, Any]:
    """Build one ``routing-decision-rows.jsonl`` row in ``train_decision_head.py``'s exact JSONL schema."""
    fork = res.fork
    arms = {
        'continue_local': res.arm0_local,
        'retrieve_kb': res.arm1_kb,
        'escalate_inkling': res.arm2_escalate,
    }
    provenance = {
        opt: {
            'available': bool(a.available),
            'oracle_reward': 0.0 if a.timed_out else float(a.oracle_reward),
            'passed': bool(a.passed) and not bool(a.timed_out),
            'timed_out': bool(a.timed_out),
            'tokens': int(a.tokens),
            'latency_ms': float(a.latency_ms),
            'extra_tokens': float(res.extra_tokens[opt]),
            'extra_latency_ms': float(res.extra_latency_ms[opt]),
            'utility': res.utilities[opt],
            'outcome': a.outcome,
        }
        for opt, a in arms.items()
    }
    return {
        'schema': ROUTING_DECISION_SCHEMA,
        'messages': [dict(m) for m in fork.fork_messages],
        'options': list(ROUTING_OPTIONS),
        'label': int(res.chosen_label),
        'chosen_option': str(res.chosen_option),
        'task_id': fork.task_id,
        'family': fork.family,
        'source_groups': list(fork.source_groups),
        'source_ids': list(fork.source_ids),
        'episode_key': fork.episode_key,
        'fork_turn_index': fork.fork_turn_index,
        'fork_reason': fork.fork_reason,
        'seed': fork.seed,
        'verified_repair': bool(res.verified_repair),
        'reward_gain': float(res.reward_gain),
        'calibration': {
            'lambda_tok': float(lambda_tok),
            'lambda_lat': float(lambda_lat),
            'kb_arm_available': bool(res.arm1_kb.available),
            'utilities': dict(res.utilities),
        },
        'provenance': provenance,
    }


def _atomic_write_jsonl(path: Path, rows: Sequence[Mapping[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + '.tmp')
    with tmp.open('w', encoding='utf-8') as fh:
        for row in rows:
            fh.write(json.dumps(row, ensure_ascii=False) + '\n')
    os.replace(tmp, path)


def run_matched_repair_pipeline(
    failed_rollouts: Sequence[Mapping[str, Any]],
    out_dir: str | Path,
    *,
    local_runner: Callable[..., ArmOutcome],
    inkling_repair_runner: Callable[..., dict[str, Any]] | None = None,
    kb_retriever: Callable[[ForkPoint], str | None] | None = None,
    kb_arm_runner: Callable[..., ArmOutcome] | None = None,
    escalate_arm_runner: Callable[..., ArmOutcome] | None = None,
    held_manifest: str | Path | None = None,
    extra_cases: Sequence[Mapping[str, Any]] = (),
    enrich_from_default_pools: bool = True,
    unsafe_skip_held_check: bool = False,
    base_seed: int = 42,
    lambda_tok: float = 1e-4,
    lambda_lat: float = 1e-5,
    dev_site_percent: int = 10,
    limit: int = 0,
    teacher_label: str = 'tinker:Inkling-2-Mini',
) -> dict[str, Any]:
    """Run the complete fail-closed matched failure->repair counterfactual pipeline and write all 4 artifacts."""
    admitted_rollouts, excluded = filter_held_rows(
        failed_rollouts,
        held_manifest=held_manifest,
        extra_cases=extra_cases,
        unsafe_skip_held_check=unsafe_skip_held_check,
        enrich_from_default_pools=enrich_from_default_pools,
    )

    forks: list[ForkPoint] = []
    skipped_non_failure = 0
    for r in admitted_rollouts:
        fp = select_fork_point(r, base_seed=base_seed)
        if fp is None:
            skipped_non_failure += 1
            continue
        forks.append(fp)
        if int(limit) > 0 and len(forks) >= int(limit):
            break

    repair_episodes: list[dict[str, Any]] = []
    privileged_kb_rows: list[dict[str, Any]] = []
    kb_hard_negatives: list[dict[str, Any]] = []
    routing_rows: list[dict[str, Any]] = []
    routing_counts = {opt: 0 for opt in ROUTING_OPTIONS}

    for fp in forks:
        res = run_matched_counterfactual(
            fp,
            local_runner=local_runner,
            inkling_repair_runner=inkling_repair_runner,
            kb_retriever=kb_retriever,
            kb_arm_runner=kb_arm_runner,
            escalate_arm_runner=escalate_arm_runner,
            lambda_tok=lambda_tok,
            lambda_lat=lambda_lat,
        )
        routing_rows.append(build_routing_decision_row(res, lambda_tok=lambda_tok, lambda_lat=lambda_lat))
        routing_counts[res.chosen_option] += 1

        if res.verified_repair:
            repair_episodes.append(build_repair_episode_row(res, teacher_label=teacher_label))
            privileged_kb_rows.append(build_privileged_kb_row(res))
            kb_hard_negatives.append(build_kb_hard_negative_row(res))

    privileged_kb_rows = assign_stratified_splits(privileged_kb_rows, dev_site_percent=int(dev_site_percent))

    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    p_repair = out / 'repair-episodes.jsonl'
    p_priv_kb = out / 'privileged-kb-rows.jsonl'
    p_hard_neg = out / 'kb-hard-negatives.jsonl'
    p_routing = out / 'routing-decision-rows.jsonl'

    _atomic_write_jsonl(p_repair, repair_episodes)
    _atomic_write_jsonl(p_priv_kb, privileged_kb_rows)
    _atomic_write_jsonl(p_hard_neg, kb_hard_negatives)
    _atomic_write_jsonl(p_routing, routing_rows)

    summary = {
        'schema': PIPELINE_SUMMARY_SCHEMA,
        'input_rollouts': len(failed_rollouts),
        'admitted_rollouts': len(admitted_rollouts),
        'held_excluded_ids': len(excluded),
        'skipped_non_failure': skipped_non_failure,
        'forks_evaluated': len(forks),
        'verified_repairs': len(repair_episodes),
        'privileged_kb_rows': len(privileged_kb_rows),
        'kb_hard_negatives': len(kb_hard_negatives),
        'routing_decision_rows': len(routing_rows),
        'routing_label_counts': routing_counts,
        'lambda_tok': float(lambda_tok),
        'lambda_lat': float(lambda_lat),
        'artifacts': {
            'repair_episodes': str(p_repair),
            'privileged_kb_rows': str(p_priv_kb),
            'kb_hard_negatives': str(p_hard_neg),
            'routing_decision_rows': str(p_routing),
        },
    }
    (out / 'summary.json').write_text(json.dumps(summary, indent=2, sort_keys=True) + '\n', encoding='utf-8')
    return summary


# --------------------------------------------------------------------------- Production HTTP / KB Adapters


def _http_post_json(url: str, payload: Mapping[str, Any], *, api_key: str | None = None, timeout_s: float = 120.0) -> dict[str, Any]:
    headers = {'Content-Type': 'application/json'}
    if api_key:
        headers['Authorization'] = f'Bearer {api_key}'
    req = urllib.request.Request(
        url,
        data=json.dumps(dict(payload), ensure_ascii=False).encode('utf-8'),
        headers=headers,
        method='POST',
    )
    with urllib.request.urlopen(req, timeout=float(timeout_s)) as resp:
        return json.loads(resp.read().decode('utf-8'))


def _normalize_chat_url(endpoint: str) -> str:
    ep = str(endpoint).strip().rstrip('/')
    if ep.endswith('/chat/completions'):
        return ep
    if ep.endswith('/v1'):
        return ep + '/chat/completions'
    return ep + '/v1/chat/completions'


def make_jsonl_kb_retriever(lesson_paths: Sequence[str | Path]) -> Callable[[ForkPoint], str | None]:
    """Load offline KB lessons JSONL and return the best same-family/scope lesson strictly disjoint from ``fork``."""
    lessons: list[dict[str, Any]] = []
    for p in lesson_paths:
        for row in _iter_jsonl(Path(p)):
            txt = str(row.get('kb_experience_text') or row.get('positive_lesson') or row.get('lesson') or row.get('text') or '').strip()
            if txt:
                lessons.append({
                    'task_id': str(row.get('task_id') or ''),
                    'family': str(row.get('family') or ''),
                    'scope': str(row.get('scope') or ''),
                    'source_groups': {str(g) for g in (row.get('source_groups') or ()) if str(g)},
                    'text': txt,
                })

    def _retrieve(fork: ForkPoint) -> str | None:
        fork_groups = set(fork.source_groups) | {fork.task_id}
        best: str | None = None
        for item in lessons:
            if item['task_id'] == fork.task_id:
                continue
            if item['source_groups'] & fork_groups:
                continue
            if item['family'] and item['family'] == fork.family:
                return item['text']
            if best is None and item['scope'] == fork.scope:
                best = item['text']
        return best

    return _retrieve


def make_oai_inkling_repair_runner(
    endpoint: str,
    model_id: str,
    *,
    api_key: str | None = None,
    temperature: float = 0.2,
    max_tokens: int = 2048,
    timeout_s: float = 120.0,
) -> Callable[..., dict[str, Any]]:
    """Build an OpenAI-compatible Inkling single-turn candidate repair runner for Arm 2."""
    url = _normalize_chat_url(endpoint)

    def _run(fork: ForkPoint, *, seed: int) -> dict[str, Any]:
        t0 = time.monotonic()
        payload: dict[str, Any] = {
            'model': str(model_id),
            'messages': [dict(m) for m in fork.fork_messages],
            'temperature': float(temperature),
            'max_tokens': int(max_tokens),
            'seed': int(seed),
            'stream': False,
        }
        if fork.fork_tools:
            payload['tools'] = [dict(tc) for tc in fork.fork_tools]
        resp = _http_post_json(url, payload, api_key=api_key, timeout_s=timeout_s)
        lat_ms = (time.monotonic() - t0) * 1000.0
        choice0 = (resp.get('choices') or [{}])[0]
        msg = dict(choice0.get('message') or {'role': 'assistant', 'content': ''})
        usage = resp.get('usage') if isinstance(resp.get('usage'), Mapping) else {}
        return {
            'target': msg,
            'prompt_tokens': int(usage.get('prompt_tokens') or 0),
            'completion_tokens': int(usage.get('completion_tokens') or 0),
            'latency_ms': lat_ms,
        }

    return _run


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    ap = argparse.ArgumentParser(description='Matched failure->repair counterfactual forking and 3-way routing pipeline.')
    ap.add_argument('--failed-rollouts', nargs='+', type=Path, required=True,
                    help='Archived LFM3 failure rollouts (.jsonl or .jsonl.zst)')
    ap.add_argument('--out', type=Path, required=True, help='Output directory for all 4 artifacts + summary.json')
    ap.add_argument('--cases', nargs='*', type=Path, default=[],
                    help='Optional case JSONL files for full held-closure metadata enrichment')
    ap.add_argument('--held-manifest', type=Path, default=None,
                    help='Held-eval manifest.json (defaults to canonical held-v3 exclusion set)')
    ap.add_argument('--no-default-pools', action='store_true', default=False,
                    help='Opt-out of enriching task metadata from grpo default pools')
    ap.add_argument('--unsafe-skip-held-check', action='store_true', default=False,
                    help='Opt-out for isolated offline tests without a local held manifest')
    ap.add_argument('--lfm-endpoint', default=None, help='Local LFM3 OpenAI-compatible endpoint for Arms 0/1/2 tail')
    ap.add_argument('--lfm-model-id', default='lfm3', help='Model ID for LFM3 endpoint')
    ap.add_argument('--inkling-endpoint', default=None, help='Inkling OpenAI-compatible endpoint for Arm 2 repair turn')
    ap.add_argument('--inkling-model-id', default='thinkingmachines/Inkling-2-Mini:peft:65536:free')
    ap.add_argument('--inkling-api-key-env', default='TINKER_API_KEY')
    ap.add_argument('--kb-lessons', nargs='*', type=Path, default=[],
                    help='Optional JSONL KB lessons file(s) enabling Arm 1 (retrieve_kb)')
    ap.add_argument('--lambda-tok', type=float, default=1e-4, help='Token cost penalty weight for 3-way routing utility')
    ap.add_argument('--lambda-lat', type=float, default=1e-5, help='Latency (ms) cost penalty weight for 3-way routing utility')
    ap.add_argument('--seed', type=int, default=42)
    ap.add_argument('--dev-site-percent', type=int, default=10)
    ap.add_argument('--limit', type=int, default=0, help='Maximum number of fork points to evaluate (0 = all)')
    ap.add_argument('--teacher-label', default='tinker:Inkling-2-Mini')
    return ap.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> int:
    args = parse_args(argv)
    failed_rollouts: list[dict[str, Any]] = []
    for p in args.failed_rollouts:
        failed_rollouts.extend(_iter_jsonl(p))
    extra_cases: list[dict[str, Any]] = []
    for p in args.cases:
        for r in _iter_jsonl(p):
            extra_cases.append(r['task'] if isinstance(r.get('task'), dict) else r)

    if not args.lfm_endpoint or not args.inkling_endpoint:
        raise SystemExit(
            'CLI live execution requires --lfm-endpoint and --inkling-endpoint '
            '(or invoke run_matched_repair_pipeline() with custom/oracle runners in Python)'
        )

    lfm_url = _normalize_chat_url(args.lfm_endpoint)

    def _oai_local_runner(
        fork: ForkPoint,
        *,
        seed: int,
        kb_lesson: str | None = None,
        injected_repair_turn: Mapping[str, Any] | None = None,
    ) -> ArmOutcome:
        msgs = [dict(m) for m in fork.fork_messages]
        if kb_lesson:
            msgs = [{'role': 'system', 'content': f'Retrieved KB lesson:\n{kb_lesson}'}] + msgs
        if injected_repair_turn is not None:
            msgs.append(dict(injected_repair_turn.get('target') or {'role': 'assistant', 'content': ''}))
            msgs.append({'role': 'user', 'content': 'Continue from this repair turn and finish the task.'})
        t0 = time.monotonic()
        payload: dict[str, Any] = {
            'model': str(args.lfm_model_id),
            'messages': msgs,
            'temperature': 0.2,
            'max_tokens': 2048,
            'seed': int(seed),
            'stream': False,
        }
        if fork.fork_tools:
            payload['tools'] = [dict(tc) for tc in fork.fork_tools]
        resp = _http_post_json(lfm_url, payload)
        lat_ms = (time.monotonic() - t0) * 1000.0
        choice0 = (resp.get('choices') or [{}])[0]
        msg = dict(choice0.get('message') or {'role': 'assistant', 'content': ''})
        usage = resp.get('usage') if isinstance(resp.get('usage'), Mapping) else {}
        return ArmOutcome(
            arm='continue_local',
            oracle_reward=0.0,
            passed=False,
            tokens=int(usage.get('completion_tokens') or 0),
            latency_ms=lat_ms,
            timed_out=choice0.get('finish_reason') == 'length',
            turns=[{
                'messages': msgs,
                'tools': fork.fork_tools,
                'target': msg,
                'actor_role': 'student',
                'prompt_tokens': int(usage.get('prompt_tokens') or 0),
                'completion_tokens': int(usage.get('completion_tokens') or 0),
            }],
            outcome='unscored_http_completion',
        )

    kb_ret = make_jsonl_kb_retriever(args.kb_lessons) if args.kb_lessons else None
    inkling_runner = make_oai_inkling_repair_runner(
        args.inkling_endpoint,
        args.inkling_model_id,
        api_key=os.environ.get(str(args.inkling_api_key_env)),
    )
    summary = run_matched_repair_pipeline(
        failed_rollouts,
        args.out,
        local_runner=_oai_local_runner,
        inkling_repair_runner=inkling_runner,
        kb_retriever=kb_ret,
        held_manifest=args.held_manifest,
        extra_cases=extra_cases,
        enrich_from_default_pools=not bool(args.no_default_pools),
        unsafe_skip_held_check=bool(args.unsafe_skip_held_check),
        base_seed=int(args.seed),
        lambda_tok=float(args.lambda_tok),
        lambda_lat=float(args.lambda_lat),
        dev_site_percent=int(args.dev_site_percent),
        limit=int(args.limit),
        teacher_label=str(args.teacher_label),
    )
    print(json.dumps(summary, indent=2, sort_keys=True))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
