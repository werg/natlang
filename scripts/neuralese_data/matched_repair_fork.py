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
import copy
from dataclasses import asdict, dataclass, field
import difflib
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from types import SimpleNamespace
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from typing import Any, Callable, Mapping, Sequence

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
for _p in (str(REPO / 'training' / 'neuralese'), str(REPO), str(HERE)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from natlang_neuralese.compiler.compiled_site import HEADER_OPEN, HEADER_STOPS  # noqa: E402
from natlang_neuralese.data.decision_graph import (  # noqa: E402
    decision_forms,
    decision_label,
    decision_replies,
    extract_decision_turn_metadata,
    is_scoring_probe_request,
)
from prepare_privileged_kb_rows import (  # noqa: E402
    _extract_failure_symptom,
    _iter_jsonl,
    _load_default_pool_cases_for_ids,
    _strip_think_block,
    _target_text,
    assign_stratified_splits,
    filter_held_rows,
)

ROUTING_OPTIONS: tuple[str, ...] = ('continue_local', 'retrieve_kb', 'escalate_inkling')
REPAIR_EPISODE_SCHEMA = 'natlang.rollout/1'
KB_HARD_NEGATIVE_SCHEMA = 'natlang.kb-hard-negative/1'
KB_CONTRASTIVE_SCHEMA = 'natlang.kb-contrastive-triplet/1'
KB_TRANSFER_SCHEMA = 'natlang.kb-transfer-row/1'
ROUTING_DECISION_SCHEMA = 'natlang.routing-decision/1'
PIPELINE_SUMMARY_SCHEMA = 'natlang.matched-repair-fork-summary/1'
BACKWARD_CHECKPOINT_SUMMARY_SCHEMA = 'natlang.backward-checkpoint-summary/1'
BACKWARD_CHECKPOINT_GROUP_SCHEMA = 'natlang.backward-checkpoint-group/1'
REPLAY_MODES: tuple[str, ...] = ('text_only', 'requires_native_state', 'requires_decision_scoring')
ADMISSION_REPLAY_BUCKETS: tuple[str, ...] = (
    'text_only',
    'native_state',
    'decision_scoring',
    'skipped_unaligned',
    'skipped_missing_endpoint',
    'skipped_missing_decision_scores',
)

_NATIVE_STATE_SENTINEL_ID_RE = re.compile(r'<__natlang_native_state:([A-Za-z0-9_.:-]+)>')
_NATIVE_STATE_DIRECT_PATHS = frozenset({'/tokenize', '/detokenize', '/apply-template'})
_LEXICAL_TOKEN_RE = re.compile(r'\w+|[^\w\s]', re.UNICODE)

_NATIVE_STATE_SENTINELS: tuple[str, ...] = (
    '<__natlang_native_state:',
    '<|neuralese_consume|>',
    '<|neuralese_produce|>',
    '<|neuralese_end|>',
    '"type":"native_state"',
    '"type": "native_state"',
)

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
    from natlang_neuralese.compiler.call_query import experience_query_text

    query = experience_query_text({**fork.failed_turn, 'messages': fork.fork_messages}, header=fork.header)
    if query:
        return query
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
    replay_mode: str = 'text_only'
    native_state_ids: tuple[str, ...] = ()

    @property
    def fork_call_idx(self) -> int:
        return int(self.fork_turn_index)

    @property
    def replay_bucket(self) -> str:
        return _replay_mode_bucket(self.replay_mode)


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
    prompt_tokens: int = 0
    completion_tokens: int = 0

    def __post_init__(self) -> None:
        if self.timed_out:
            self.oracle_reward = 0.0
            self.passed = False
        if self.tokens == 0 and (self.prompt_tokens > 0 or self.completion_tokens > 0):
            self.tokens = int(self.prompt_tokens) + int(self.completion_tokens)

    @property
    def total_tokens(self) -> int:
        if self.tokens > 0:
            return int(self.tokens)
        return int(self.prompt_tokens) + int(self.completion_tokens)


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


def _replay_mode_bucket(replay_mode: str) -> str:
    if replay_mode == 'requires_native_state':
        return 'native_state'
    if replay_mode == 'requires_decision_scoring':
        return 'decision_scoring'
    if replay_mode in ('native_state', 'decision_scoring', 'text_only'):
        return replay_mode
    return 'text_only'


def extract_native_state_ids(obj: Any) -> list[str]:
    """Collect ordered unique native-state artifact/handle IDs from messages, turns, or rollouts."""
    found: list[str] = []

    def _add(val: Any) -> None:
        if isinstance(val, str):
            s = val.strip()
            if s and s not in found:
                found.append(s)

    def _walk(node: Any) -> None:
        if isinstance(node, str):
            for match in _NATIVE_STATE_SENTINEL_ID_RE.finditer(node):
                _add(match.group(1))
            return
        if isinstance(node, Mapping):
            ntype = str(node.get('type') or node.get('kind') or '').strip().lower()
            if ntype in ('native_state', 'neuralese', 'neuralese_block'):
                _add(node.get('id') or node.get('native_state_id'))
            for key in ('native_state_id',):
                _add(node.get(key))
            ns = node.get('native_state')
            if isinstance(ns, Mapping):
                _add(ns.get('id') or ns.get('native_state_id'))
                for blk in (ns.get('blocks') or ()):
                    if isinstance(blk, Mapping):
                        _add(blk.get('id') or blk.get('native_state_id'))
                    elif isinstance(blk, str):
                        _add(blk)
                for imp in (ns.get('imports') or ()):
                    if isinstance(imp, Mapping):
                        _add(imp.get('id') or imp.get('native_state_id'))
                    elif isinstance(imp, str):
                        _add(imp)
            for list_key in ('native_imports', 'native_state_imports', 'consumed_native_states', 'native_states'):
                vals = node.get(list_key)
                if isinstance(vals, (list, tuple)):
                    for item in vals:
                        if isinstance(item, Mapping):
                            _add(item.get('id') or item.get('native_state_id'))
                        elif isinstance(item, str):
                            _add(item)
            rl_cap = node.get('x_natlang_rl_capture')
            if isinstance(rl_cap, Mapping):
                for seg in (rl_cap.get('prompt') or ()):
                    if isinstance(seg, Mapping) and str(seg.get('kind') or '') == 'native_state':
                        _add(seg.get('id') or seg.get('native_state_id'))
                for wr in (rl_cap.get('writes') or ()):
                    if isinstance(wr, Mapping):
                        _add(wr.get('id') or wr.get('native_state_id'))
                    elif isinstance(wr, str):
                        _add(wr)
            for key, val in node.items():
                if key in ('content', 'messages', 'turns', 'tool_calls', 'target', 'assistant_message', 'prompt', 'segments'):
                    _walk(val)
            return
        if isinstance(node, (list, tuple)):
            for item in node:
                _walk(item)

    _walk(obj)
    return found


def _has_native_state_in_message(msg: Mapping[str, Any]) -> bool:
    content = msg.get('content')
    if isinstance(content, list):
        for part in content:
            if not isinstance(part, Mapping):
                continue
            ptype = str(part.get('type') or '').strip().lower()
            if ptype in ('native_state', 'neuralese', 'neuralese_block'):
                return True
            ptxt = str(part.get('text') or '')
            if any(marker in ptxt for marker in _NATIVE_STATE_SENTINELS):
                return True
    elif isinstance(content, str):
        if any(marker in content for marker in _NATIVE_STATE_SENTINELS):
            return True
    for tc in (msg.get('tool_calls') or ()):
        if isinstance(tc, Mapping):
            fn = tc.get('function') if isinstance(tc.get('function'), Mapping) else {}
            args = str(fn.get('arguments') if 'arguments' in fn else tc.get('arguments') or '')
            if any(marker in args for marker in _NATIVE_STATE_SENTINELS):
                return True
    return False


def _is_nonempty_native_state_field(val: Any) -> bool:
    if val is True:
        return True
    if isinstance(val, Mapping):
        if val.get('blocks') or val.get('imports'):
            return True
        return bool(val.get('native_state_id') or val.get('id'))
    if isinstance(val, (list, tuple)):
        return len(val) > 0
    return False


def classify_rollout_replay_requirements(rollout: Mapping[str, Any]) -> str:
    """Classify a rollout's replay requirements: ``'text_only'``, ``'requires_native_state'``, or ``'requires_decision_scoring'``.

    Text-only ``ForkReplayProxy`` cannot faithfully replay Neuralese native-state blocks or decision-scoring
    readouts; callers quarantine non-text-only rollouts by default unless ``allow_degraded_replay=True``.
    """
    meta = rollout.get('metadata') if isinstance(rollout.get('metadata'), Mapping) else {}
    uses_native = False
    uses_decision = False

    for container in (rollout, meta):
        if (
            container.get('uses_neuralese') is True
            or _is_nonempty_native_state_field(container.get('native_state'))
            or bool(container.get('consumed_native_states'))
            or bool(container.get('native_states'))
            or bool(container.get('native_imports'))
        ):
            uses_native = True
        if (
            bool(container.get('decision_readout'))
            or bool(container.get('decision_scores'))
            or bool(container.get('decision_calls'))
            or bool(container.get('native_decision_capture'))
        ):
            uses_decision = True

    for turn in (rollout.get('turns') or ()):
        if not isinstance(turn, Mapping):
            continue
        if (
            _is_nonempty_native_state_field(turn.get('native_state'))
            or bool(turn.get('native_imports'))
            or bool(turn.get('native_state_imports'))
            or bool(turn.get('consumed_native_states'))
        ):
            uses_native = True

        rl_cap = turn.get('x_natlang_rl_capture')
        if isinstance(rl_cap, Mapping):
            if rl_cap.get('writes'):
                uses_native = True
            for seg in (rl_cap.get('prompt') or ()):
                if isinstance(seg, Mapping) and str(seg.get('kind') or '') == 'native_state':
                    uses_native = True
                    break

        for seg_key in ('prompt', 'segments'):
            segs = turn.get(seg_key)
            if isinstance(segs, (list, tuple)):
                for seg in segs:
                    if isinstance(seg, Mapping) and str(seg.get('kind') or '') in ('native_state', 'neuralese'):
                        uses_native = True
                        break

        for m in (turn.get('messages') or ()):
            if isinstance(m, Mapping) and _has_native_state_in_message(m):
                uses_native = True
                break
        target = turn.get('target') or turn.get('assistant_message')
        if isinstance(target, Mapping) and _has_native_state_in_message(target):
            uses_native = True

        tkind = str(turn.get('kind') or '').strip().lower()
        if (
            tkind in ('decision', 'decision_readout', 'decision_score')
            or str(turn.get('scoring_mode') or '').strip().lower() == 'decision'
            or bool(turn.get('decision_readout'))
            or bool(turn.get('decision_scores'))
            or bool(turn.get('decision_objective'))
            or bool(turn.get('native_decision_capture'))
            or ('prompt_logprobs' in turn and turn.get('prompt_logprobs') is not None and turn.get('prompt_logprobs') is not False)
        ):
            uses_decision = True
        dec = turn.get('decision')
        if isinstance(dec, Mapping) and (dec.get('options') or dec.get('scores') or dec.get('log_probs') or dec.get('field_steps')):
            uses_decision = True

    if uses_native:
        return 'requires_native_state'
    if uses_decision:
        return 'requires_decision_scoring'
    return 'text_only'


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
    replay_mode = classify_rollout_replay_requirements(rollout)
    ns_ids = tuple(extract_native_state_ids({'turns': turns[:fork_idx], 'messages': fork_messages}))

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
        replay_mode=replay_mode,
        native_state_ids=ns_ids,
    )


def choose_routing_target(
    arm0_local: ArmOutcome,
    arm1_kb: ArmOutcome,
    arm2_escalate: ArmOutcome,
    *,
    lambda_tok: float = 1e-4,
    lambda_lat: float = 1e-5,
    clamp_savings: bool = False,
) -> tuple[int, str, dict[str, float | None], dict[str, float], dict[str, float]]:
    """Select the calibrated 3-way routing label maximizing ``oracle_reward - lambda_tok * delta_tokens - lambda_lat * delta_latency_ms``.

    By default (``clamp_savings=False``), ``delta_tokens`` and ``delta_latency_ms`` are **signed** differences
    relative to Arm 0 (``continue_local``), so an arm that achieves the same reward with fewer total tokens or
    lower latency strictly earns higher utility. Set ``clamp_savings=True`` to opt out to non-negative clamping.
    Ties strictly prefer lower index (``continue_local`` < ``retrieve_kb`` < ``escalate_inkling``).
    Unavailable arms (e.g. ``arm1_kb.available is False``) are excluded from selection.
    """
    if not math.isfinite(lambda_tok) or float(lambda_tok) < 0.0:
        raise ValueError(f'lambda_tok must be >= 0 and finite, got {lambda_tok}')
    if not math.isfinite(lambda_lat) or float(lambda_lat) < 0.0:
        raise ValueError(f'lambda_lat must be >= 0 and finite, got {lambda_lat}')

    base_tok = max(0.0, float(arm0_local.total_tokens))
    base_lat = max(0.0, float(arm0_local.latency_ms))
    arms = (arm0_local, arm1_kb, arm2_escalate)

    utilities: dict[str, float | None] = {}
    extra_toks: dict[str, float] = {}
    extra_lats: dict[str, float] = {}

    best_idx = 0
    best_util = -float('inf')

    for idx, (opt_name, outcome) in enumerate(zip(ROUTING_OPTIONS, arms, strict=True)):
        raw_dt = float(outcome.total_tokens) - base_tok
        raw_dl = float(outcome.latency_ms) - base_lat
        et = max(0.0, raw_dt) if clamp_savings else raw_dt
        el = max(0.0, raw_dl) if clamp_savings else raw_dl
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
    clamp_savings: bool = False,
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

    # Arm 1: LFM3 + retrieved KB lesson from exact prefix & seed (optional)
    if kb_arm_runner is not None:
        arm1 = kb_arm_runner(fork, seed=fork.seed)
        arm1.arm = 'retrieve_kb'
    elif kb_retriever is not None:
        lesson = kb_retriever(fork)
        if lesson and str(lesson).strip():
            arm1 = local_runner(fork, seed=fork.seed, kb_lesson=str(lesson).strip(), injected_repair_turn=None)
            arm1.arm = 'retrieve_kb'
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
        inkling_prompt_toks = int(repair_turn.get('prompt_tokens') or 0)
        inkling_comp_toks = int(repair_turn.get('completion_tokens') or 0)
        inkling_total_toks = inkling_prompt_toks + inkling_comp_toks
        inkling_lat = float(repair_turn.get('latency_ms') or 0.0)
        tail_prompt_toks = int(tail_outcome.prompt_tokens or 0)
        tail_comp_toks = int(tail_outcome.completion_tokens or 0)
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
            tokens=inkling_total_toks + int(tail_outcome.total_tokens),
            latency_ms=inkling_lat + float(tail_outcome.latency_ms),
            timed_out=bool(tail_outcome.timed_out),
            available=tail_outcome.available,
            turns=stitched_arm2_turns,
            repair_turn=repair_turn,
            repair_rationale=rationale or str(repair_turn_raw.get('rationale') or ''),
            outcome=tail_outcome.outcome,
            metadata={
                'inkling_tokens': inkling_comp_toks,
                'inkling_prompt_tokens': inkling_prompt_toks,
                'inkling_latency_ms': inkling_lat,
                'lfm_tail_tokens': int(tail_outcome.total_tokens),
                'lfm_tail_latency_ms': float(tail_outcome.latency_ms),
                **dict(tail_outcome.metadata or {}),
            },
            prompt_tokens=inkling_prompt_toks + tail_prompt_toks,
            completion_tokens=inkling_comp_toks + (
                tail_comp_toks if (tail_prompt_toks > 0 or tail_comp_toks > 0) else int(tail_outcome.tokens)
            ),
        )
    else:
        raise ValueError('run_matched_counterfactual requires either inkling_repair_runner or escalate_arm_runner')

    # Ensure repair_rationale / repair_turn are normalized even when escalate_arm_runner was injected directly
    if arm2.repair_turn is None:
        arm2.repair_turn = next(
            (dict(t) for t in arm2.turns if t.get('actor_role') in ('teacher', 'teacher_repair')),
            None,
        )
    if arm2.repair_turn is not None:
        raw_t = arm2.repair_turn.get('target') or arm2.repair_turn.get('assistant_message') or {}
        rat, clean_t = _extract_reasoning_and_clean_target(raw_t)
        if rat and not arm2.repair_rationale:
            arm2.repair_rationale = rat
        arm2.repair_turn = {
            **arm2.repair_turn,
            'target': clean_t,
            'actor_role': str(arm2.repair_turn.get('actor_role') or 'teacher'),
            'teacher_reasoning': arm2.repair_rationale,
            'teacher_reasoning_weight': 0.0,
            'reasoning_as_context': True,
        }
        for idx, turn in enumerate(arm2.turns):
            if turn.get('actor_role') in ('teacher', 'teacher_repair'):
                arm2.turns[idx] = arm2.repair_turn
                break

    for arm in (arm0, arm1, arm2):
        if arm.metadata.get('prefix_replay_mismatch'):
            arm.available = False
            arm.outcome = 'prefix_replay_mismatch'
    if arm2.repair_turn is None:
        arm2.available = False
        if arm2.metadata.get('prefix_replay_mismatch'):
            arm2.outcome = 'prefix_replay_mismatch'
        elif arm2.outcome != 'infrastructure_error':
            arm2.outcome = 'missing_repair_turn'

    # Strictly verified counterfactual improvement: oracle_reward_2 > oracle_reward_0
    r0 = 0.0 if arm0.timed_out else float(arm0.oracle_reward)
    r2 = 0.0 if arm2.timed_out else float(arm2.oracle_reward)
    reward_gain = r2 - r0
    verified_repair = arm0.available and arm2.available and not arm2.timed_out and r2 > r0

    chosen_label, chosen_option, utilities, extra_toks, extra_lats = choose_routing_target(
        arm0, arm1, arm2, lambda_tok=lambda_tok, lambda_lat=lambda_lat, clamp_savings=clamp_savings,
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
    for t in arm2.turns:
        td = dict(t)
        if td.get('actor_role') in ('teacher', 'teacher_repair'):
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
            'replay_mode': fork.replay_bucket,
            'seed': fork.seed,
            'arm0_reward': float(res.arm0_local.oracle_reward),
            'arm2_reward': float(arm2.oracle_reward),
            'reward_gain': float(res.reward_gain),
            'teacher_think_as_context': True,
        },
    }


def _canonical_action_text(target: Mapping[str, Any] | None) -> str:
    """Canonical comparable action string (content + tool_calls) with teacher think blocks stripped."""
    if not isinstance(target, Mapping):
        return ''
    _rat, clean = _extract_reasoning_and_clean_target(target)
    parts: list[str] = []
    content = str(clean.get('content') or '').strip()
    if content:
        parts.append(content)
    tcs = clean.get('tool_calls') or ()
    if tcs:
        calls: list[str] = []
        for tc in tcs:
            if not isinstance(tc, Mapping):
                continue
            fn = tc.get('function') if isinstance(tc.get('function'), Mapping) else {}
            name = str(fn.get('name') or tc.get('name') or '').strip()
            raw_args = fn.get('arguments') if 'arguments' in fn else tc.get('arguments')
            if isinstance(raw_args, (dict, list)):
                args_s = json.dumps(raw_args, sort_keys=True, separators=(',', ':'), ensure_ascii=False)
            else:
                s = str(raw_args or '').strip()
                try:
                    args_s = json.dumps(json.loads(s), sort_keys=True, separators=(',', ':'), ensure_ascii=False)
                except Exception:
                    args_s = s
            calls.append(f'{name}({args_s})')
        if calls:
            parts.append('\n'.join(calls))
    return '\n'.join(parts).strip()


def compute_action_divergence(
    failed_target: Mapping[str, Any] | None,
    repair_target: Mapping[str, Any] | None,
    *,
    tokenizer: Any | None = None,
    divergence_boost: float = 4.0,
    base_weight: float = 1.0,
) -> dict[str, Any]:
    """Compute exact divergence spans and per-token weights where ``repair_target`` flips ``failed_target``.

    Marks every inserted or replaced token/span in the verified repair action so downstream KB trainers
    (``run_t2.py`` / ``compiled_site.py``) can upweight decisive action-flipping tokens rather than boilerplate.
    """
    boost = max(float(base_weight), float(divergence_boost))
    base_w = float(base_weight)
    failed_text = _canonical_action_text(failed_target)
    repair_text = _canonical_action_text(repair_target)

    char_spans: list[list[int]] = []
    sm_chars = difflib.SequenceMatcher(None, failed_text, repair_text, autojunk=False)
    for tag, _i1, _i2, j1, j2 in sm_chars.get_opcodes():
        if tag in ('replace', 'insert') and j2 > j1:
            char_spans.append([int(j1), int(j2)])

    if tokenizer is not None and hasattr(tokenizer, 'encode'):
        try:
            f_toks = [int(t) for t in tokenizer.encode(failed_text, add_special_tokens=False)]
            r_toks = [int(t) for t in tokenizer.encode(repair_text, add_special_tokens=False)]
        except TypeError:
            f_toks = [int(t) for t in tokenizer.encode(failed_text)]
            r_toks = [int(t) for t in tokenizer.encode(repair_text)]
        granularity = 'tokenizer'
    else:
        f_toks = _LEXICAL_TOKEN_RE.findall(failed_text)
        r_toks = _LEXICAL_TOKEN_RE.findall(repair_text)
        granularity = 'lexical'

    div_indices: list[int] = []
    sm_toks = difflib.SequenceMatcher(None, f_toks, r_toks, autojunk=False)
    for tag, _i1, _i2, j1, j2 in sm_toks.get_opcodes():
        if tag in ('replace', 'insert') and j2 > j1:
            div_indices.extend(range(int(j1), int(j2)))
    if not div_indices and r_toks and failed_text != repair_text:
        # Pure deletion/truncation flip: highlight the whole shortened repair action.
        div_indices = list(range(len(r_toks)))

    div_set = set(div_indices)
    token_weights = [boost if idx in div_set else base_w for idx in range(len(r_toks))]
    return {
        'failed_action_text': failed_text,
        'repair_action_text': repair_text,
        'action_flipped': bool(failed_text != repair_text),
        'granularity': granularity,
        'total_tokens': len(r_toks),
        'divergence_token_count': len(div_indices),
        'divergence_token_indices': div_indices,
        'divergence_token_weights': token_weights,
        'divergence_char_spans': char_spans,
        'divergence_boost': boost,
        'base_weight': base_w,
    }


def _format_privileged_repair_lesson(
    res: CounterfactualResult,
    *,
    include_repair_action: bool = False,
) -> tuple[str, str]:
    """Return ``(privileged_lesson, hard_negative_failed_attempt)`` from a verified counterfactual repair.

    By default (``include_repair_action=False``), self-row lessons omit the verbatim target ``repair_action``
    and keep only the failed-attempt pitfall + abstract Inkling rationale/precondition (zero verbatim target
    leakage into ``kb_experience_text``). Cross-document transfer donors pass ``include_repair_action=True``
    because their concrete repair strategy comes from a strictly disjoint document.
    """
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
    if include_repair_action and repair_action:
        lesson_parts.append(f'Verified repair action: {repair_action[:400]}')
    lesson = '\n'.join(lesson_parts)
    return lesson, hard_neg


def build_privileged_kb_row(
    res: CounterfactualResult,
    *,
    hard_negative_same_site_lesson: str | None = None,
    hard_negative_kind: str = 'same_site_counterfactual_rule_flip',
    divergence_boost: float = 4.0,
    tokenizer: Any | None = None,
    include_repair_action: bool = False,
    score_provenance: str | None = None,
) -> dict[str, Any]:
    """Build one ``privileged-kb-rows.jsonl`` row in ``train_inkling_kb_encoder.py`` / ``run_t2.py`` schema."""
    fork = res.fork
    arm2 = res.arm2_escalate
    lesson, hard_neg_fallback = _format_privileged_repair_lesson(
        res, include_repair_action=include_repair_action,
    )
    repair_target = dict((arm2.repair_turn or {}).get('target') or {})
    # Strip teacher reasoning from target content while keeping rationale strictly in privileged KB text.
    _rat, clean_target = _extract_reasoning_and_clean_target(repair_target)
    clean_target.pop('reasoning_content', None)

    raw_failed_target = fork.failed_turn.get('target') or fork.failed_turn.get('assistant_message') or {}
    _frat, clean_failed_target = _extract_reasoning_and_clean_target(raw_failed_target)
    clean_failed_target.pop('reasoning_content', None)

    divergence = compute_action_divergence(
        clean_failed_target,
        clean_target,
        tokenizer=tokenizer,
        divergence_boost=divergence_boost,
    )
    eff_same_site_neg = str(hard_negative_same_site_lesson or hard_neg_fallback)

    query_prefix = _extract_query_prefix(fork)
    row_key = _sha256_text(json.dumps([
        'matched_repair_fork', fork.site, fork.task_id, fork.episode_key, fork.fork_turn_index,
    ]))
    header = fork.header or query_prefix
    if lesson.strip() == header.strip():
        lesson = f'Repair lesson:\n{lesson}'

    counterfactual_meta: dict[str, Any] = {
        'arm0_reward': float(res.arm0_local.oracle_reward),
        'arm1_reward': float(res.arm1_kb.oracle_reward) if res.arm1_kb.available else None,
        'arm2_reward': float(arm2.oracle_reward),
        'reward_gain': float(res.reward_gain),
        'fork_turn_index': fork.fork_turn_index,
        'fork_reason': fork.fork_reason,
        'replay_mode': fork.replay_bucket,
        'seed': fork.seed,
        'include_repair_action_in_self_lesson': bool(include_repair_action),
    }
    if score_provenance is not None:
        counterfactual_meta['score_provenance'] = str(score_provenance)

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
        'failed_target': clean_failed_target,
        'divergence': divergence,
        'divergence_token_indices': list(divergence['divergence_token_indices']),
        'divergence_token_weights': list(divergence['divergence_token_weights']),
        'contrastive_lessons': {
            'positive_matched_repair_lesson': lesson,
            'hard_negative_same_site_lesson': eff_same_site_neg,
            'hard_negative_kind': str(hard_negative_kind),
            'null_no_lesson': '',
        },
        'replay_mode': fork.replay_bucket,
        'source_kind': 'matched_repair_fork',
        'kb_mode': 'privileged_direct',
        'kb_experience_text': lesson,
        'source_text': lesson,
        'experience_text': lesson,
        'counterfactual': counterfactual_meta,
    }


def build_kb_hard_negative_row(
    res: CounterfactualResult,
    *,
    hard_negative_same_site_lesson: str | None = None,
    hard_negative_kind: str = 'same_site_counterfactual_rule_flip',
    divergence_boost: float = 4.0,
    tokenizer: Any | None = None,
    include_repair_action: bool = False,
) -> dict[str, Any]:
    """Build one ``kb-hard-negatives.jsonl`` contrastive row with explicit divergence weights & same-site negative."""
    fork = res.fork
    arm2 = res.arm2_escalate
    lesson, hard_neg = _format_privileged_repair_lesson(
        res, include_repair_action=include_repair_action,
    )
    eff_same_site_neg = str(hard_negative_same_site_lesson or hard_neg)
    repair_target = (arm2.repair_turn or {}).get('target') or {}
    failed_target = fork.failed_turn.get('target') or fork.failed_turn.get('assistant_message') or {}
    divergence = compute_action_divergence(
        failed_target,
        repair_target,
        tokenizer=tokenizer,
        divergence_boost=divergence_boost,
    )
    return {
        'schema': KB_HARD_NEGATIVE_SCHEMA,
        'site': fork.site,
        'task_id': fork.task_id,
        'family': fork.family,
        'scope': fork.scope,
        'source_groups': list(fork.source_groups),
        'source_ids': list(fork.source_ids),
        'fork_turn_index': fork.fork_turn_index,
        'fork_reason': fork.fork_reason,
        'replay_mode': fork.replay_bucket,
        'seed': fork.seed,
        'query_prefix': _extract_query_prefix(fork),
        'positive_lesson': lesson,
        'positive_matched_repair_lesson': lesson,
        'hard_negative_failed_attempt': hard_neg,
        'hard_negative_same_site_lesson': eff_same_site_neg,
        'hard_negative_kind': str(hard_negative_kind),
        'null_no_lesson': '',
        'divergence_token_indices': list(divergence['divergence_token_indices']),
        'divergence_token_weights': list(divergence['divergence_token_weights']),
        'divergence_char_spans': list(divergence['divergence_char_spans']),
        'action_flipped': bool(divergence['action_flipped']),
        'divergence_boost': float(divergence['divergence_boost']),
        'reward_gain': float(res.reward_gain),
    }


def build_kb_contrastive_row(
    res: CounterfactualResult,
    *,
    hard_negative_same_site_lesson: str | None = None,
    hard_negative_kind: str = 'same_site_counterfactual_rule_flip',
    divergence_boost: float = 4.0,
    tokenizer: Any | None = None,
    include_repair_action: bool = False,
    score_provenance: str | None = None,
) -> dict[str, Any]:
    """Build one ``kb-contrastive-rows.jsonl`` 4-tuple training row:
    ``(query_prefix, positive_matched_repair_lesson, hard_negative_same_site_lesson, null_no_lesson)``
    with explicit divergence-token indices & weights marking where the repair flipped the student's action.
    """
    fork = res.fork
    arm2 = res.arm2_escalate
    lesson, hard_neg_fallback = _format_privileged_repair_lesson(
        res, include_repair_action=include_repair_action,
    )
    eff_same_site_neg = str(hard_negative_same_site_lesson or hard_neg_fallback)
    repair_target = dict((arm2.repair_turn or {}).get('target') or {})
    _rat, clean_target = _extract_reasoning_and_clean_target(repair_target)
    clean_target.pop('reasoning_content', None)

    raw_failed_target = fork.failed_turn.get('target') or fork.failed_turn.get('assistant_message') or {}
    _frat, clean_failed_target = _extract_reasoning_and_clean_target(raw_failed_target)
    clean_failed_target.pop('reasoning_content', None)

    divergence = compute_action_divergence(
        clean_failed_target,
        clean_target,
        tokenizer=tokenizer,
        divergence_boost=divergence_boost,
    )
    query_prefix = _extract_query_prefix(fork)
    row_key = _sha256_text(json.dumps([
        'kb_contrastive', fork.site, fork.task_id, fork.episode_key, fork.fork_turn_index,
    ]))
    row: dict[str, Any] = {
        'schema': KB_CONTRASTIVE_SCHEMA,
        'key': row_key,
        'site': fork.site,
        'header': fork.header or query_prefix,
        'task_id': fork.task_id,
        'family': fork.family,
        'scope': fork.scope,
        'source_groups': list(fork.source_groups),
        'source_ids': list(fork.source_ids),
        'fork_turn_index': fork.fork_turn_index,
        'fork_reason': fork.fork_reason,
        'replay_mode': fork.replay_bucket,
        'seed': fork.seed,
        'query_prefix': query_prefix,
        'positive_matched_repair_lesson': lesson,
        'hard_negative_same_site_lesson': eff_same_site_neg,
        'hard_negative_kind': str(hard_negative_kind),
        'null_no_lesson': '',
        'messages': [dict(m) for m in fork.fork_messages],
        'tools': [dict(tc) for tc in fork.fork_tools],
        'target': clean_target,
        'failed_target': clean_failed_target,
        'divergence': divergence,
        'divergence_token_indices': list(divergence['divergence_token_indices']),
        'divergence_token_weights': list(divergence['divergence_token_weights']),
        'reward_gain': float(res.reward_gain),
    }
    if score_provenance is not None:
        row['score_provenance'] = str(score_provenance)
    return row


def _fork_closure_ids(fork: ForkPoint) -> set[str]:
    """All task/source-group/source-id closure keys for ``fork``."""
    return {
        str(val).strip()
        for val in (fork.task_id, *fork.source_groups, *fork.source_ids)
        if val is not None and str(val).strip()
    }


def pair_cross_document_transfer_rows(
    verified_results: Sequence[CounterfactualResult],
    *,
    divergence_boost: float = 4.0,
    tokenizer: Any | None = None,
    max_donors_per_target: int = 1,
) -> list[dict[str, Any]]:
    """Pair verified repair lessons from Document A onto strictly ``task_id``-disjoint and ``source_groups``-disjoint
    Document B at the same site or family for clean cross-document experience transfer (``kb-transfer-rows.jsonl``).

    Because Document A is strictly disjoint from Document B, Document A's lesson safely includes its concrete
    ``Verified repair action`` strategy without leaking Document B's own target answer.
    """
    cap = max(1, int(max_donors_per_target))
    transfer_rows: list[dict[str, Any]] = []

    for target_res in verified_results:
        tfork = target_res.fork
        t_closure = _fork_closure_ids(tfork)
        candidates: list[tuple[int, float, str, str, CounterfactualResult, str]] = []
        for donor_res in verified_results:
            dfork = donor_res.fork
            if dfork.task_id == tfork.task_id:
                continue
            if t_closure & _fork_closure_ids(dfork):
                continue
            if dfork.site == tfork.site:
                match_kind = 'same_site'
                priority = 0
            elif dfork.family and dfork.family == tfork.family:
                match_kind = 'same_family'
                priority = 1
            else:
                continue
            candidates.append((priority, -float(donor_res.reward_gain), dfork.task_id, dfork.episode_key, donor_res, match_kind))

        if not candidates:
            continue
        candidates.sort(key=lambda item: item[:4])

        repair_target = dict((target_res.arm2_escalate.repair_turn or {}).get('target') or {})
        _rat, clean_target = _extract_reasoning_and_clean_target(repair_target)
        clean_target.pop('reasoning_content', None)

        raw_failed_target = tfork.failed_turn.get('target') or tfork.failed_turn.get('assistant_message') or {}
        _frat, clean_failed_target = _extract_reasoning_and_clean_target(raw_failed_target)
        clean_failed_target.pop('reasoning_content', None)

        divergence = compute_action_divergence(
            clean_failed_target,
            clean_target,
            tokenizer=tokenizer,
            divergence_boost=divergence_boost,
        )
        query_prefix = _extract_query_prefix(tfork)
        header = tfork.header or query_prefix

        for _prio, _ngain, _dtid, _dep, donor_res, match_kind in candidates[:cap]:
            dfork = donor_res.fork
            donor_lesson, _ = _format_privileged_repair_lesson(donor_res, include_repair_action=True)
            if donor_lesson.strip() == header.strip():
                donor_lesson = f'Cross-document transfer lesson:\n{donor_lesson}'
            row_key = _sha256_text(json.dumps([
                'matched_repair_transfer',
                tfork.site, tfork.task_id, tfork.episode_key, tfork.fork_turn_index,
                dfork.task_id, dfork.episode_key, dfork.fork_turn_index,
            ]))
            transfer_rows.append({
                'schema': KB_TRANSFER_SCHEMA,
                'key': row_key,
                'site': tfork.site,
                'task_id': tfork.task_id,
                'family': tfork.family,
                'scope': tfork.scope,
                'source_groups': list(tfork.source_groups),
                'source_ids': list(tfork.source_ids),
                'header': header,
                'experience_query': query_prefix,
                'messages': [dict(m) for m in tfork.fork_messages],
                'tools': [dict(tc) for tc in tfork.fork_tools],
                'target': clean_target,
                'failed_target': clean_failed_target,
                'divergence': divergence,
                'divergence_token_indices': list(divergence['divergence_token_indices']),
                'divergence_token_weights': list(divergence['divergence_token_weights']),
                'replay_mode': tfork.replay_bucket,
                'source_kind': 'matched_repair_cross_doc_transfer',
                'kb_mode': 'cross_document_transfer',
                'transfer_match_kind': match_kind,
                'transfer_source_task_id': dfork.task_id,
                'transfer_source_site': dfork.site,
                'transfer_source_family': dfork.family,
                'transfer_source_groups': list(dfork.source_groups),
                'transfer_source_ids': list(dfork.source_ids),
                'transfer_source_episode_key': dfork.episode_key,
                'lesson_source_task_id': dfork.task_id,
                'lesson_source_groups': list(dfork.source_groups),
                'lesson_source_ids': list(dfork.source_ids),
                'kb_experience_text': donor_lesson,
                'source_text': donor_lesson,
                'experience_text': donor_lesson,
                'donor_reward_gain': float(donor_res.reward_gain),
                'target_reward_gain': float(target_res.reward_gain),
            })
    return transfer_rows


def _select_same_site_hard_negative(
    target_res: CounterfactualResult,
    all_verified: Sequence[CounterfactualResult],
    *,
    include_repair_action: bool = False,
) -> tuple[str, str]:
    """Select the highest-contrast hard-negative lesson for ``target_res``.

    Prefers a verified repair lesson from a *disjoint* task/source-group at the **same site** whose repair
    action actually differs (forcing the KB reader to distinguish same-site rules/cases); falls back to a
    same-family disjoint lesson with a different action, else the formatted same-site failed-attempt counterfactual.
    """
    fork = target_res.fork
    own_ids = _fork_closure_ids(fork)
    own_action = _canonical_action_text((target_res.arm2_escalate.repair_turn or {}).get('target'))

    same_family_cand: str | None = None
    for other in all_verified:
        ofork = other.fork
        other_ids = _fork_closure_ids(ofork)
        if own_ids & other_ids:
            continue
        other_action = _canonical_action_text((other.arm2_escalate.repair_turn or {}).get('target'))
        if other_action == own_action:
            continue
        other_lesson, _ = _format_privileged_repair_lesson(
            other, include_repair_action=include_repair_action,
        )
        if ofork.site == fork.site:
            return other_lesson, 'same_site_sibling_lesson'
        if same_family_cand is None and ofork.family == fork.family:
            same_family_cand = other_lesson

    if same_family_cand is not None:
        return same_family_cand, 'same_family_sibling_lesson'

    _lesson, hard_neg_failed = _format_privileged_repair_lesson(
        target_res, include_repair_action=include_repair_action,
    )
    return hard_neg_failed, 'same_site_counterfactual_rule_flip'


def build_routing_decision_row(
    res: CounterfactualResult,
    *,
    lambda_tok: float = 1e-4,
    lambda_lat: float = 1e-5,
    score_provenance: str | None = None,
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
            'tokens': int(a.total_tokens),
            'prompt_tokens': int(a.prompt_tokens),
            'completion_tokens': int(a.completion_tokens),
            'latency_ms': float(a.latency_ms),
            'extra_tokens': float(res.extra_tokens[opt]),
            'extra_latency_ms': float(res.extra_latency_ms[opt]),
            'utility': res.utilities[opt],
            'outcome': a.outcome,
        }
        for opt, a in arms.items()
    }
    row: dict[str, Any] = {
        'schema': ROUTING_DECISION_SCHEMA,
        'messages': [dict(m) for m in fork.fork_messages],
        'options': list(ROUTING_OPTIONS),
        'label': int(res.chosen_label),
        'chosen_option': str(res.chosen_option),
        'utilities': dict(res.utilities),
        'task_id': fork.task_id,
        'family': fork.family,
        'source_groups': list(fork.source_groups),
        'source_ids': list(fork.source_ids),
        'episode_key': fork.episode_key,
        'fork_turn_index': fork.fork_turn_index,
        'fork_reason': fork.fork_reason,
        'replay_mode': fork.replay_bucket,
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
    if score_provenance is not None:
        row['score_provenance'] = str(score_provenance)
    return row


def _atomic_write_jsonl(path: Path, rows: Sequence[Mapping[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + '.tmp')
    with tmp.open('w', encoding='utf-8') as fh:
        for row in rows:
            fh.write(json.dumps(row, ensure_ascii=False) + '\n')
    os.replace(tmp, path)


def _replay_mode_admitted(
    replay_mode: str,
    *,
    native_replay_enabled: bool,
    decision_replay_enabled: bool,
    allow_degraded_replay: bool,
) -> bool:
    if replay_mode == 'text_only' or allow_degraded_replay:
        return True
    if replay_mode == 'requires_native_state':
        return bool(native_replay_enabled)
    if replay_mode == 'requires_decision_scoring':
        return bool(decision_replay_enabled)
    return False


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
    clamp_savings: bool = False,
    allow_degraded_replay: bool = False,
    allow_synthetic_decision_scores: bool = False,
    include_repair_action_in_self_lesson: bool = False,
    enable_native_state_replay: bool | None = None,
    enable_decision_replay: bool | None = None,
    native_state_endpoint: str | None = None,
    divergence_boost: float = 4.0,
    tokenizer: Any | None = None,
    dev_site_percent: int = 10,
    limit: int = 0,
    teacher_label: str = 'tinker:Inkling-2-Mini',
) -> dict[str, Any]:
    """Run the complete fail-closed matched failure->repair counterfactual pipeline and write all artifacts."""
    admitted_rollouts, excluded = filter_held_rows(
        failed_rollouts,
        held_manifest=held_manifest,
        extra_cases=extra_cases,
        unsafe_skip_held_check=unsafe_skip_held_check,
        enrich_from_default_pools=enrich_from_default_pools,
    )

    eff_native_replay = (
        bool(enable_native_state_replay)
        if enable_native_state_replay is not None
        else (bool(native_state_endpoint) or bool(getattr(local_runner, '_supports_native_state_replay', False)))
    )
    eff_decision_replay = (
        bool(enable_decision_replay)
        if enable_decision_replay is not None
        else bool(getattr(local_runner, '_supports_decision_replay', False))
    )

    forks: list[ForkPoint] = []
    skipped_non_failure = 0
    skipped_missing_decision_scores = 0
    replay_mode_counts: dict[str, int] = {m: 0 for m in REPLAY_MODES}
    admission_by_replay_mode: dict[str, int] = {k: 0 for k in ADMISSION_REPLAY_BUCKETS}
    decision_score_provenance_counts: dict[str, int] = {
        'archived_exact': 0,
        'synthetic_label_only': 0,
        'missing_scores': 0,
    }
    quarantined_by_replay_mode: dict[str, int] = {
        'requires_native_state': 0,
        'requires_decision_scoring': 0,
    }
    quarantined_degraded_replay = 0
    for r in admitted_rollouts:
        replay_mode = classify_rollout_replay_requirements(r)
        replay_mode_counts[replay_mode] = replay_mode_counts.get(replay_mode, 0) + 1
        if not _replay_mode_admitted(
            replay_mode,
            native_replay_enabled=eff_native_replay,
            decision_replay_enabled=eff_decision_replay,
            allow_degraded_replay=allow_degraded_replay,
        ):
            quarantined_degraded_replay += 1
            quarantined_by_replay_mode[replay_mode] = quarantined_by_replay_mode.get(replay_mode, 0) + 1
            admission_by_replay_mode['skipped_missing_endpoint'] += 1
            continue
        fp = select_fork_point(r, base_seed=base_seed)
        if fp is None:
            skipped_non_failure += 1
            continue
        prefix_provs = _prefix_decision_score_provenances(
            fp.prefix_turns, allow_synthetic_decision_scores=allow_synthetic_decision_scores,
        )
        if not allow_synthetic_decision_scores and 'missing_scores' in prefix_provs:
            skipped_missing_decision_scores += 1
            admission_by_replay_mode['skipped_missing_decision_scores'] += 1
            decision_score_provenance_counts['missing_scores'] += 1
            continue
        forks.append(fp)
        if int(limit) > 0 and len(forks) >= int(limit):
            break

    repair_episodes: list[dict[str, Any]] = []
    verified_results: list[CounterfactualResult] = []
    verified_provenances: list[str] = []
    routing_rows: list[dict[str, Any]] = []
    routing_counts = {opt: 0 for opt in ROUTING_OPTIONS}
    skipped_unmatched = 0

    for fp in forks:
        prefix_provs = _prefix_decision_score_provenances(
            fp.prefix_turns, allow_synthetic_decision_scores=allow_synthetic_decision_scores,
        )
        res = run_matched_counterfactual(
            fp,
            local_runner=local_runner,
            inkling_repair_runner=inkling_repair_runner,
            kb_retriever=kb_retriever,
            kb_arm_runner=kb_arm_runner,
            escalate_arm_runner=escalate_arm_runner,
            lambda_tok=lambda_tok,
            lambda_lat=lambda_lat,
            clamp_savings=clamp_savings,
        )
        missing_dec_scores = any(
            arm.outcome == 'missing_decision_scores'
            or arm.metadata.get('missing_decision_scores')
            or any(m.get('reason') == 'missing_decision_scores' for m in (arm.metadata.get('prefix_replay_mismatches') or ()))
            for arm in (res.arm0_local, res.arm1_kb, res.arm2_escalate)
        )
        prefix_mismatch = any(
            arm.metadata.get('prefix_replay_mismatch') or arm.outcome == 'prefix_replay_mismatch'
            for arm in (res.arm0_local, res.arm1_kb, res.arm2_escalate)
        )
        if missing_dec_scores:
            skipped_unmatched += 1
            skipped_missing_decision_scores += 1
            admission_by_replay_mode['skipped_missing_decision_scores'] += 1
            decision_score_provenance_counts['missing_scores'] += 1
            continue
        if not res.arm0_local.available or not res.arm2_escalate.available or prefix_mismatch:
            skipped_unmatched += 1
            if prefix_mismatch:
                admission_by_replay_mode['skipped_unaligned'] += 1
            continue
        arm_provs: list[str] = list(prefix_provs)
        for arm in (res.arm0_local, res.arm1_kb, res.arm2_escalate):
            for p in (arm.metadata.get('decision_score_provenances') or ()):
                if p:
                    arm_provs.append(str(p))
        fp_score_prov = _summarize_score_provenance(arm_provs)
        if fp_score_prov in decision_score_provenance_counts:
            decision_score_provenance_counts[fp_score_prov] += 1
        admission_by_replay_mode[fp.replay_bucket] += 1
        routing_rows.append(build_routing_decision_row(
            res, lambda_tok=lambda_tok, lambda_lat=lambda_lat, score_provenance=fp_score_prov,
        ))
        routing_counts[res.chosen_option] += 1

        if res.verified_repair:
            verified_results.append(res)
            verified_provenances.append(fp_score_prov)
            ep_row = build_repair_episode_row(res, teacher_label=teacher_label)
            if fp_score_prov != 'not_applicable':
                ep_row['score_provenance'] = fp_score_prov
            repair_episodes.append(ep_row)

    privileged_kb_rows: list[dict[str, Any]] = []
    kb_hard_negatives: list[dict[str, Any]] = []
    kb_contrastive_rows: list[dict[str, Any]] = []
    for res, sc_prov in zip(verified_results, verified_provenances, strict=True):
        same_site_neg, neg_kind = _select_same_site_hard_negative(
            res, verified_results, include_repair_action=include_repair_action_in_self_lesson,
        )
        privileged_kb_rows.append(build_privileged_kb_row(
            res,
            hard_negative_same_site_lesson=same_site_neg,
            hard_negative_kind=neg_kind,
            divergence_boost=divergence_boost,
            tokenizer=tokenizer,
            include_repair_action=include_repair_action_in_self_lesson,
            score_provenance=None if sc_prov == 'not_applicable' else sc_prov,
        ))
        kb_hard_negatives.append(build_kb_hard_negative_row(
            res,
            hard_negative_same_site_lesson=same_site_neg,
            hard_negative_kind=neg_kind,
            divergence_boost=divergence_boost,
            tokenizer=tokenizer,
            include_repair_action=include_repair_action_in_self_lesson,
        ))
        kb_contrastive_rows.append(build_kb_contrastive_row(
            res,
            hard_negative_same_site_lesson=same_site_neg,
            hard_negative_kind=neg_kind,
            divergence_boost=divergence_boost,
            tokenizer=tokenizer,
            include_repair_action=include_repair_action_in_self_lesson,
            score_provenance=None if sc_prov == 'not_applicable' else sc_prov,
        ))

    kb_transfer_rows = pair_cross_document_transfer_rows(
        verified_results,
        divergence_boost=divergence_boost,
        tokenizer=tokenizer,
    )

    privileged_kb_rows = assign_stratified_splits(privileged_kb_rows, dev_site_percent=int(dev_site_percent))
    split_by_key = {str(r.get('key') or ''): str(r.get('split') or 'train') for r in privileged_kb_rows}
    split_by_site_task = {
        (str(r.get('site') or ''), str(r.get('task_id') or '')): str(r.get('split') or 'train')
        for r in privileged_kb_rows
    }
    for crow, prow in zip(kb_contrastive_rows, privileged_kb_rows):
        crow['split'] = split_by_key.get(str(prow.get('key') or ''), 'train')
    if kb_transfer_rows:
        for trow in kb_transfer_rows:
            trow['split'] = split_by_site_task.get(
                (str(trow.get('site') or ''), str(trow.get('task_id') or '')), 'train',
            )

    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    p_repair = out / 'repair-episodes.jsonl'
    p_priv_kb = out / 'privileged-kb-rows.jsonl'
    p_hard_neg = out / 'kb-hard-negatives.jsonl'
    p_contrastive = out / 'kb-contrastive-rows.jsonl'
    p_transfer = out / 'kb-transfer-rows.jsonl'
    p_routing = out / 'routing-decision-rows.jsonl'

    _atomic_write_jsonl(p_repair, repair_episodes)
    _atomic_write_jsonl(p_priv_kb, privileged_kb_rows)
    _atomic_write_jsonl(p_hard_neg, kb_hard_negatives)
    _atomic_write_jsonl(p_contrastive, kb_contrastive_rows)
    _atomic_write_jsonl(p_transfer, kb_transfer_rows)
    _atomic_write_jsonl(p_routing, routing_rows)

    summary = {
        'schema': PIPELINE_SUMMARY_SCHEMA,
        'input_rollouts': len(failed_rollouts),
        'admitted_rollouts': len(admitted_rollouts),
        'held_excluded_ids': len(excluded),
        'replay_mode_counts': replay_mode_counts,
        'admission_by_replay_mode': admission_by_replay_mode,
        'decision_score_provenance_counts': decision_score_provenance_counts,
        'quarantined_degraded_replay': quarantined_degraded_replay,
        'quarantined_by_replay_mode': quarantined_by_replay_mode,
        'allow_degraded_replay': bool(allow_degraded_replay),
        'allow_synthetic_decision_scores': bool(allow_synthetic_decision_scores),
        'include_repair_action_in_self_lesson': bool(include_repair_action_in_self_lesson),
        'enable_native_state_replay': bool(eff_native_replay),
        'enable_decision_replay': bool(eff_decision_replay),
        'skipped_non_failure': skipped_non_failure,
        'skipped_missing_decision_scores': skipped_missing_decision_scores,
        'forks_evaluated': len(forks),
        'skipped_unmatched': skipped_unmatched,
        'verified_repairs': len(repair_episodes),
        'privileged_kb_rows': len(privileged_kb_rows),
        'kb_hard_negatives': len(kb_hard_negatives),
        'kb_contrastive_rows': len(kb_contrastive_rows),
        'kb_transfer_rows': len(kb_transfer_rows),
        'routing_decision_rows': len(routing_rows),
        'routing_label_counts': routing_counts,
        'lambda_tok': float(lambda_tok),
        'lambda_lat': float(lambda_lat),
        'clamp_savings': bool(clamp_savings),
        'divergence_boost': float(divergence_boost),
        'artifacts': {
            'repair_episodes': str(p_repair),
            'privileged_kb_rows': str(p_priv_kb),
            'kb_hard_negatives': str(p_hard_neg),
            'kb_contrastive_rows': str(p_contrastive),
            'kb_transfer_rows': str(p_transfer),
            'routing_decision_rows': str(p_routing),
        },
    }
    (out / 'summary.json').write_text(json.dumps(summary, indent=2, sort_keys=True) + '\n', encoding='utf-8')
    return summary


# --------------------------------------------------------------------------- Backward-Checkpoint Curriculum Mode


@dataclass(frozen=True)
class BackwardCheckpointAttempt:
    """Outcome of running live LFM3 execution from one backward checkpoint ``fork_call_idx = max(0, N - k)``."""

    backward_offset: int
    fork_call_idx: int
    fork: ForkPoint
    outcome: ArmOutcome
    verified_pass: bool
    rejected_reason: str | None = None
    episode_row: dict[str, Any] | None = None
    sample_idx: int = 0
    seed: int = 0


@dataclass(frozen=True)
class BackwardCheckpointEpisodeResult:
    """Curriculum stepping trace for one source trajectory across backward offsets ``k``."""

    task_id: str
    source_turn_count: int
    attempts: tuple[BackwardCheckpointAttempt, ...]
    verified_episodes: tuple[dict[str, Any], ...]
    max_passed_offset: int
    stopped_on_failure: bool
    group_rows: tuple[dict[str, Any], ...] = ()
    pass_rate_by_offset: dict[int, float] = field(default_factory=dict)


def parse_backward_offsets(raw: str | Sequence[int]) -> list[int]:
    """Parse backward turn offsets (e.g. ``'1,2,3'`` or ``[1, 2, 3]``) into sorted unique positive ints."""
    if isinstance(raw, str):
        parts = [p.strip() for p in raw.split(',') if p.strip()]
        vals = [int(p) for p in parts]
    else:
        vals = [int(v) for v in raw]
    if not vals:
        raise ValueError('backward offsets must be non-empty')
    if any(v < 1 for v in vals):
        raise ValueError(f'backward offsets must all be >= 1, got {vals!r}')
    return sorted(set(vals))


def _valid_rollout_turns(rollout: Mapping[str, Any]) -> list[dict[str, Any]]:
    if str(rollout.get('split') or 'train') != 'train':
        return []
    if rollout.get('unscored'):
        return []
    return [
        dict(t)
        for t in (rollout.get('turns') or ())
        if isinstance(t, Mapping) and (t.get('messages') or ())
    ]


def build_backward_checkpoint_fork(
    rollout: Mapping[str, Any],
    *,
    backward_offset: int,
    base_seed: int = 42,
) -> ForkPoint | None:
    """Construct a ``ForkPoint`` at ``fork_call_idx = max(0, N - backward_offset)`` from a passing or near-miss rollout."""
    k = int(backward_offset)
    if k < 1:
        raise ValueError(f'backward_offset must be >= 1, got {backward_offset}')
    turns = _valid_rollout_turns(rollout)
    if not turns:
        return None
    task_id = str(rollout.get('task_id') or rollout.get('id') or '').strip()
    if not task_id:
        return None
    meta = rollout.get('metadata') if isinstance(rollout.get('metadata'), Mapping) else {}
    family = str(rollout.get('family') or meta.get('family') or 'default').strip()
    source_groups = tuple(str(g) for g in (rollout.get('source_groups') or meta.get('source_groups') or ()) if str(g))
    source_ids = tuple(str(s) for s in (rollout.get('source_ids') or meta.get('source_ids') or ()) if str(s))
    ep_key = str(rollout.get('episode_key') or rollout.get('key') or _sha256_text(f'{task_id}:{len(turns)}')[:16])

    fork_idx = max(0, len(turns) - k)
    fork_turn = turns[fork_idx]
    fork_messages = [dict(m) for m in (fork_turn.get('messages') or ()) if isinstance(m, Mapping)]
    if not fork_messages:
        return None
    fork_tools = [dict(tc) for tc in (fork_turn.get('tools') or ()) if isinstance(tc, Mapping)]
    header = _extract_header_from_messages(fork_messages)
    site = _sha256_text(header or f'{family}:{task_id}')
    scope = str(rollout.get('scope') or (f'group:{family}' if family else 'natlang:global'))
    if not (scope == 'natlang:global' or scope.startswith(('group:', 'repo:', 'fn:'))):
        scope = f'group:{scope}'

    seed_hex = _sha256_text(f'backward-checkpoint:{int(base_seed)}:{task_id}:{ep_key}:{fork_idx}')[:8]
    seed = int(seed_hex, 16) % (2**31 - 1)
    replay_mode = classify_rollout_replay_requirements(rollout)
    ns_ids = tuple(extract_native_state_ids({'turns': turns[:fork_idx], 'messages': fork_messages}))

    return ForkPoint(
        task_id=task_id,
        family=family,
        source_groups=source_groups,
        source_ids=source_ids,
        episode_key=ep_key,
        fork_turn_index=int(fork_idx),
        fork_reason=f'backward_offset_{k}',
        prefix_turns=turns[:fork_idx],
        fork_messages=fork_messages,
        fork_tools=fork_tools,
        failed_turn=fork_turn,
        failed_tail_turns=turns[fork_idx:],
        failed_outcome=str(rollout.get('outcome') or ('task_success' if rollout.get('passed') else 'near_miss')),
        failed_error=_extract_failure_symptom(rollout) if not rollout.get('passed') else '',
        seed=seed,
        header=header,
        site=site,
        scope=scope,
        task=dict(rollout['task']) if isinstance(rollout.get('task'), Mapping) else None,
        replay_mode=replay_mode,
        native_state_ids=ns_ids,
    )


def build_backward_checkpoint_episode_row(
    fork: ForkPoint,
    arm_outcome: ArmOutcome,
    *,
    backward_offset: int,
    source_turn_count: int,
    student_label: str = 'lfm3:backward_checkpoint',
    sample_idx: int = 0,
    sample_seed: int | None = None,
) -> dict[str, Any]:
    """Export one verified backward-checkpoint pass in ``ingest_tinker_trajectories.py`` / ``natlang.rollout/1`` schema.

    Marks every replayed prefix turn (``call_idx < fork.fork_call_idx``) with ``train_target=False`` and
    ``context_only=True`` so downstream SFT/RL trains strictly on the student's own live suffix moves.
    """
    stitched_turns: list[dict[str, Any]] = []
    for idx, t in enumerate(fork.prefix_turns):
        pt = copy.deepcopy(dict(t))
        pt['call_idx'] = int(idx)
        pt['actor_role'] = str(pt.get('actor_role') or 'replayed_prefix')
        pt['train_target'] = False
        pt['context_only'] = True
        stitched_turns.append(pt)
    for offset_idx, t in enumerate(arm_outcome.turns):
        lt = copy.deepcopy(dict(t))
        lt.setdefault('call_idx', int(fork.fork_call_idx) + offset_idx)
        lt['actor_role'] = 'student'
        lt['train_target'] = True
        lt['context_only'] = False
        stitched_turns.append(lt)

    eff_seed = int(fork.seed if sample_seed is None else sample_seed)
    return {
        'schema': REPAIR_EPISODE_SCHEMA,
        'recorded_at': round(time.time(), 3),
        'task_id': fork.task_id,
        'family': fork.family,
        'source': 'backward_checkpoint',
        'teacher': str(student_label),
        'source_groups': list(fork.source_groups),
        'source_ids': list(fork.source_ids),
        'backward_offset': int(backward_offset),
        'fork_call_idx': int(fork.fork_call_idx),
        'source_turn_count': int(source_turn_count),
        'sample_idx': int(sample_idx),
        'outcome': arm_outcome.outcome or 'task_success',
        'reward': float(arm_outcome.oracle_reward),
        'passed': True,
        'timed_out': False,
        'turns': stitched_turns,
        'metadata': {
            'origin': 'backward_checkpoint',
            'source': 'backward_checkpoint',
            'episode_key': fork.episode_key,
            'backward_offset': int(backward_offset),
            'fork_call_idx': int(fork.fork_call_idx),
            'fork_turn_index': int(fork.fork_turn_index),
            'source_turn_count': int(source_turn_count),
            'prefix_turn_count': len(fork.prefix_turns),
            'live_turn_count': len(arm_outcome.turns),
            'sample_idx': int(sample_idx),
            'seed': eff_seed,
            'tokens': int(arm_outcome.total_tokens),
            'prompt_tokens': int(arm_outcome.prompt_tokens),
            'completion_tokens': int(arm_outcome.completion_tokens),
            'latency_ms': float(arm_outcome.latency_ms),
        },
    }


def _verify_backward_checkpoint_outcome(fork: ForkPoint, arm_outcome: ArmOutcome) -> str | None:
    """Return a rejection reason if ``arm_outcome`` is not a strictly aligned verified pass, else ``None``."""
    meta = arm_outcome.metadata if isinstance(arm_outcome.metadata, Mapping) else {}
    if meta.get('prefix_replay_mismatch') or arm_outcome.outcome == 'prefix_replay_mismatch':
        return 'prefix_replay_mismatch'
    if any(isinstance(t, Mapping) and t.get('prefix_replay_fallback') for t in (arm_outcome.turns or ())):
        return 'prefix_replay_mismatch'
    if not arm_outcome.available:
        return str(arm_outcome.outcome or 'unavailable')
    if arm_outcome.timed_out:
        return str(arm_outcome.outcome or 'timeout')
    if not arm_outcome.passed:
        return str(arm_outcome.outcome or 'failed')
    if not arm_outcome.turns:
        return 'empty_live_turns'
    first_live = arm_outcome.turns[0]
    if isinstance(first_live, Mapping):
        first_msgs = first_live.get('messages')
        if first_msgs and fork.fork_messages:
            mismatch = _check_prefix_alignment(fork.fork_messages, first_msgs, fork.fork_call_idx)
            if mismatch is not None:
                return 'prefix_replay_mismatch'
    return None


def _build_backward_checkpoint_group_row(
    fork: ForkPoint,
    *,
    backward_offset: int,
    source_turn_count: int,
    group_size: int,
    advance_pass_rate: float,
    pass_rate: float,
    advanced: bool,
    attempts: Sequence[BackwardCheckpointAttempt],
) -> dict[str, Any]:
    """Build one ``backward-checkpoint-groups.jsonl`` row preserving all passes + failures and sampling fields."""
    prefix_turns_marked: list[dict[str, Any]] = []
    for idx, t in enumerate(fork.prefix_turns):
        pt = copy.deepcopy(dict(t))
        pt['call_idx'] = int(idx)
        pt['actor_role'] = str(pt.get('actor_role') or 'replayed_prefix')
        pt['train_target'] = False
        pt['context_only'] = True
        prefix_turns_marked.append(pt)

    attempt_rows: list[dict[str, Any]] = []
    passed_count = 0
    prefix_div_count = 0
    failed_count = 0
    for att in attempts:
        outcome = att.outcome
        live_turns = []
        for offset_idx, t in enumerate(outcome.turns or ()):
            lt = copy.deepcopy(dict(t))
            lt.setdefault('call_idx', int(fork.fork_call_idx) + offset_idx)
            lt['actor_role'] = str(lt.get('actor_role') or 'student')
            lt['train_target'] = True
            lt['context_only'] = False
            live_turns.append(lt)
        if att.verified_pass:
            passed_count += 1
        elif att.rejected_reason == 'prefix_replay_mismatch':
            prefix_div_count += 1
        else:
            failed_count += 1
        attempt_rows.append({
            'sample_idx': int(att.sample_idx),
            'seed': int(att.seed),
            'verified_pass': bool(att.verified_pass),
            'passed': bool(outcome.passed) and not bool(outcome.timed_out),
            'oracle_reward': 0.0 if outcome.timed_out else float(outcome.oracle_reward),
            'timed_out': bool(outcome.timed_out),
            'available': bool(outcome.available),
            'outcome': str(outcome.outcome or ('task_success' if att.verified_pass else 'failed')),
            'rejected_reason': att.rejected_reason,
            'tokens': int(outcome.total_tokens),
            'prompt_tokens': int(outcome.prompt_tokens),
            'completion_tokens': int(outcome.completion_tokens),
            'latency_ms': float(outcome.latency_ms),
            'turns': live_turns,
            'metadata': copy.deepcopy(dict(outcome.metadata or {})),
        })

    return {
        'schema': BACKWARD_CHECKPOINT_GROUP_SCHEMA,
        'recorded_at': round(time.time(), 3),
        'task_id': fork.task_id,
        'family': fork.family,
        'source': 'backward_checkpoint',
        'episode_key': fork.episode_key,
        'source_groups': list(fork.source_groups),
        'source_ids': list(fork.source_ids),
        'backward_offset': int(backward_offset),
        'fork_call_idx': int(fork.fork_call_idx),
        'source_turn_count': int(source_turn_count),
        'group_size': int(group_size),
        'passed_attempts': int(passed_count),
        'failed_attempts': int(failed_count),
        'prefix_divergence_attempts': int(prefix_div_count),
        'pass_rate': float(pass_rate),
        'advance_pass_rate': float(advance_pass_rate),
        'advanced': bool(advanced),
        'has_within_prefix_spread': bool(passed_count > 0 and passed_count < len(attempt_rows)),
        'prefix_turns': prefix_turns_marked,
        'fork_messages': copy.deepcopy(fork.fork_messages),
        'fork_tools': copy.deepcopy(fork.fork_tools),
        'attempts': attempt_rows,
    }


def run_backward_checkpoint_episode(
    rollout: Mapping[str, Any],
    *,
    local_runner: Callable[..., ArmOutcome],
    offsets: str | Sequence[int] = (1, 2),
    advance_on_pass: bool = True,
    group_size: int = 4,
    advance_pass_rate: float = 0.5,
    base_seed: int = 42,
    student_label: str = 'lfm3:backward_checkpoint',
) -> BackwardCheckpointEpisodeResult:
    """Run backward-checkpoint curriculum stepping on one passing or near-miss trajectory.

    Starts at the smallest backward offset ``k`` (closest to episode end, ``fork_call_idx = max(0, N - k)``),
    replays turns ``0 .. fork_call_idx - 1``, and draws ``group_size`` live continuations from the exact same
    prefix with distinct deterministic seeds ``base_seed + offset * 1000 + sample_idx``.
    Retains ALL attempts (passes and failures) in ``group_rows`` for GRPO / within-prefix spread, exports
    verified passes in ``verified_episodes`` for SFT compatibility, and when ``advance_on_pass=True`` advances
    backward to the next offset iff measured ``pass_rate >= advance_pass_rate``.
    """
    sorted_offsets = parse_backward_offsets(offsets)
    eff_group_size = int(group_size)
    if eff_group_size < 1:
        raise ValueError(f'group_size must be >= 1, got {group_size}')
    eff_advance_rate = float(advance_pass_rate)
    if not math.isfinite(eff_advance_rate) or not (0.0 <= eff_advance_rate <= 1.0):
        raise ValueError(f'advance_pass_rate must lie in [0, 1], got {advance_pass_rate}')

    turns = _valid_rollout_turns(rollout)
    task_id = str(rollout.get('task_id') or rollout.get('id') or '').strip()
    if not turns or not task_id:
        return BackwardCheckpointEpisodeResult(
            task_id=task_id,
            source_turn_count=len(turns),
            attempts=(),
            verified_episodes=(),
            max_passed_offset=0,
            stopped_on_failure=False,
            group_rows=(),
            pass_rate_by_offset={},
        )

    attempts: list[BackwardCheckpointAttempt] = []
    verified_episodes: list[dict[str, Any]] = []
    group_rows: list[dict[str, Any]] = []
    pass_rate_by_offset: dict[int, float] = {}
    seen_fork_indices: set[int] = set()
    max_passed_offset = 0
    stopped_on_failure = False

    for k in sorted_offsets:
        fork = build_backward_checkpoint_fork(rollout, backward_offset=k, base_seed=base_seed)
        if fork is None:
            continue
        if fork.fork_call_idx in seen_fork_indices:
            continue
        seen_fork_indices.add(fork.fork_call_idx)

        offset_attempts: list[BackwardCheckpointAttempt] = []
        offset_passes = 0
        for sample_idx in range(eff_group_size):
            sample_seed = int(base_seed) + int(k) * 1000 + int(sample_idx)
            outcome = local_runner(fork, seed=sample_seed, kb_lesson=None, injected_repair_turn=None)
            outcome.arm = 'continue_local'
            rejected_reason = _verify_backward_checkpoint_outcome(fork, outcome)
            if rejected_reason is None:
                ep_row = build_backward_checkpoint_episode_row(
                    fork,
                    outcome,
                    backward_offset=k,
                    source_turn_count=len(turns),
                    student_label=student_label,
                    sample_idx=sample_idx,
                    sample_seed=sample_seed,
                )
                verified_episodes.append(ep_row)
                offset_passes += 1
                max_passed_offset = max(max_passed_offset, int(k))
                att = BackwardCheckpointAttempt(
                    backward_offset=int(k),
                    fork_call_idx=int(fork.fork_call_idx),
                    fork=fork,
                    outcome=outcome,
                    verified_pass=True,
                    rejected_reason=None,
                    episode_row=ep_row,
                    sample_idx=int(sample_idx),
                    seed=int(sample_seed),
                )
            else:
                att = BackwardCheckpointAttempt(
                    backward_offset=int(k),
                    fork_call_idx=int(fork.fork_call_idx),
                    fork=fork,
                    outcome=outcome,
                    verified_pass=False,
                    rejected_reason=rejected_reason,
                    episode_row=None,
                    sample_idx=int(sample_idx),
                    seed=int(sample_seed),
                )
            offset_attempts.append(att)
            attempts.append(att)

        pass_rate = float(offset_passes) / float(eff_group_size)
        pass_rate_by_offset[int(k)] = pass_rate
        should_advance = pass_rate >= eff_advance_rate - 1e-12
        group_rows.append(_build_backward_checkpoint_group_row(
            fork,
            backward_offset=int(k),
            source_turn_count=len(turns),
            group_size=eff_group_size,
            advance_pass_rate=eff_advance_rate,
            pass_rate=pass_rate,
            advanced=should_advance,
            attempts=offset_attempts,
        ))
        if advance_on_pass and not should_advance:
            stopped_on_failure = True
            break

    return BackwardCheckpointEpisodeResult(
        task_id=task_id,
        source_turn_count=len(turns),
        attempts=tuple(attempts),
        verified_episodes=tuple(verified_episodes),
        max_passed_offset=int(max_passed_offset),
        stopped_on_failure=bool(stopped_on_failure),
        group_rows=tuple(group_rows),
        pass_rate_by_offset=pass_rate_by_offset,
    )


def run_backward_checkpoint_pipeline(
    rollouts: Sequence[Mapping[str, Any]],
    out_dir: str | Path,
    *,
    local_runner: Callable[..., ArmOutcome],
    offsets: str | Sequence[int] = (1, 2, 3),
    advance_on_pass: bool = True,
    group_size: int = 4,
    advance_pass_rate: float = 0.5,
    held_manifest: str | Path | None = None,
    extra_cases: Sequence[Mapping[str, Any]] = (),
    enrich_from_default_pools: bool = True,
    unsafe_skip_held_check: bool = False,
    allow_degraded_replay: bool = False,
    allow_synthetic_decision_scores: bool = False,
    enable_native_state_replay: bool | None = None,
    enable_decision_replay: bool | None = None,
    native_state_endpoint: str | None = None,
    base_seed: int = 42,
    limit: int = 0,
    student_label: str = 'lfm3:backward_checkpoint',
) -> dict[str, Any]:
    """Run the fail-closed backward-checkpoint curriculum pipeline and export verified student-suffix episodes & groups."""
    sorted_offsets = parse_backward_offsets(offsets)
    admitted_rollouts, excluded = filter_held_rows(
        rollouts,
        held_manifest=held_manifest,
        extra_cases=extra_cases,
        unsafe_skip_held_check=unsafe_skip_held_check,
        enrich_from_default_pools=enrich_from_default_pools,
    )

    eff_native_replay = (
        bool(enable_native_state_replay)
        if enable_native_state_replay is not None
        else (bool(native_state_endpoint) or bool(getattr(local_runner, '_supports_native_state_replay', False)))
    )
    eff_decision_replay = (
        bool(enable_decision_replay)
        if enable_decision_replay is not None
        else bool(getattr(local_runner, '_supports_decision_replay', False))
    )

    verified_episodes: list[dict[str, Any]] = []
    group_rows: list[dict[str, Any]] = []
    passes_by_offset: dict[str, int] = {str(k): 0 for k in sorted_offsets}
    replay_mode_counts: dict[str, int] = {m: 0 for m in REPLAY_MODES}
    admission_by_replay_mode: dict[str, int] = {k: 0 for k in ADMISSION_REPLAY_BUCKETS}
    decision_score_provenance_counts: dict[str, int] = {
        'archived_exact': 0,
        'synthetic_label_only': 0,
        'missing_scores': 0,
    }
    quarantined_by_replay_mode: dict[str, int] = {
        'requires_native_state': 0,
        'requires_decision_scoring': 0,
    }
    quarantined_degraded_replay = 0
    trajectories_evaluated = 0
    skipped_empty_rollouts = 0
    skipped_missing_decision_scores = 0
    attempts_total = 0
    rejected_prefix_divergence = 0
    failed_attempts = 0

    for rollout in admitted_rollouts:
        replay_mode = classify_rollout_replay_requirements(rollout)
        replay_mode_counts[replay_mode] = replay_mode_counts.get(replay_mode, 0) + 1
        if not _replay_mode_admitted(
            replay_mode,
            native_replay_enabled=eff_native_replay,
            decision_replay_enabled=eff_decision_replay,
            allow_degraded_replay=allow_degraded_replay,
        ):
            quarantined_degraded_replay += 1
            quarantined_by_replay_mode[replay_mode] = quarantined_by_replay_mode.get(replay_mode, 0) + 1
            admission_by_replay_mode['skipped_missing_endpoint'] += 1
            continue
        turns = _valid_rollout_turns(rollout)
        if not turns:
            skipped_empty_rollouts += 1
            continue
        prefix_end = max(0, len(turns) - min(sorted_offsets))
        prefix_provs = _prefix_decision_score_provenances(
            turns[:prefix_end], allow_synthetic_decision_scores=allow_synthetic_decision_scores,
        )
        if not allow_synthetic_decision_scores and 'missing_scores' in prefix_provs:
            skipped_missing_decision_scores += 1
            admission_by_replay_mode['skipped_missing_decision_scores'] += 1
            decision_score_provenance_counts['missing_scores'] += 1
            continue
        rollout_score_prov = _summarize_score_provenance(prefix_provs)
        if rollout_score_prov in decision_score_provenance_counts:
            decision_score_provenance_counts[rollout_score_prov] += 1
        trajectories_evaluated += 1
        ep_res = run_backward_checkpoint_episode(
            rollout,
            local_runner=local_runner,
            offsets=sorted_offsets,
            advance_on_pass=advance_on_pass,
            group_size=group_size,
            advance_pass_rate=advance_pass_rate,
            base_seed=base_seed,
            student_label=student_label,
        )
        group_rows.extend(ep_res.group_rows)
        bucket = _replay_mode_bucket(replay_mode)
        for att in ep_res.attempts:
            attempts_total += 1
            if att.verified_pass and att.episode_row is not None:
                if rollout_score_prov != 'not_applicable':
                    att.episode_row['score_provenance'] = rollout_score_prov
                verified_episodes.append(att.episode_row)
                passes_by_offset[str(att.backward_offset)] = passes_by_offset.get(str(att.backward_offset), 0) + 1
                admission_by_replay_mode[bucket] += 1
            elif att.outcome.outcome == 'missing_decision_scores' or att.outcome.metadata.get('missing_decision_scores'):
                skipped_missing_decision_scores += 1
                admission_by_replay_mode['skipped_missing_decision_scores'] += 1
            elif att.rejected_reason == 'prefix_replay_mismatch':
                rejected_prefix_divergence += 1
                admission_by_replay_mode['skipped_unaligned'] += 1
            else:
                failed_attempts += 1
        if int(limit) > 0 and trajectories_evaluated >= int(limit):
            break

    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    p_episodes = out / 'backward-checkpoint-episodes.jsonl'
    p_groups = out / 'backward-checkpoint-groups.jsonl'
    _atomic_write_jsonl(p_episodes, verified_episodes)
    _atomic_write_jsonl(p_groups, group_rows)

    summary: dict[str, Any] = {
        'schema': BACKWARD_CHECKPOINT_SUMMARY_SCHEMA,
        'mode': 'backward-checkpoint',
        'input_rollouts': len(rollouts),
        'admitted_rollouts': len(admitted_rollouts),
        'held_excluded_ids': len(excluded),
        'replay_mode_counts': replay_mode_counts,
        'admission_by_replay_mode': admission_by_replay_mode,
        'decision_score_provenance_counts': decision_score_provenance_counts,
        'quarantined_degraded_replay': quarantined_degraded_replay,
        'quarantined_by_replay_mode': quarantined_by_replay_mode,
        'allow_degraded_replay': bool(allow_degraded_replay),
        'allow_synthetic_decision_scores': bool(allow_synthetic_decision_scores),
        'enable_native_state_replay': bool(eff_native_replay),
        'enable_decision_replay': bool(eff_decision_replay),
        'skipped_empty_rollouts': skipped_empty_rollouts,
        'skipped_missing_decision_scores': skipped_missing_decision_scores,
        'trajectories_evaluated': trajectories_evaluated,
        'group_size': int(group_size),
        'advance_pass_rate': float(advance_pass_rate),
        'groups_total': len(group_rows),
        'groups_with_spread': sum(1 for g in group_rows if g.get('has_within_prefix_spread')),
        'attempts_total': attempts_total,
        'verified_passes': len(verified_episodes),
        'rejected_prefix_divergence': rejected_prefix_divergence,
        'failed_attempts': failed_attempts,
        'offsets': sorted_offsets,
        'advance_on_pass': bool(advance_on_pass),
        'passes_by_offset': passes_by_offset,
        'artifacts': {
            'backward_checkpoint_episodes': str(p_episodes),
            'backward_checkpoint_groups': str(p_groups),
        },
    }
    (out / 'summary.json').write_text(json.dumps(summary, indent=2, sort_keys=True) + '\n', encoding='utf-8')
    return summary


# --------------------------------------------------------------------------- Replay-Prefix Fork Proxy & Oracle Harness


_TEMP_PATH_RE = re.compile(r'/(?:tmp|var/tmp)/[A-Za-z0-9_./-]+')
_ARM_WORKDIR_RE = re.compile(r'(?:/[A-Za-z0-9_.-]+)*/(?:continue_local|retrieve_kb|escalate_inkling)_[0-9a-f]{8,16}')
_UUID_RE = re.compile(r'\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b')


def _norm_prefix_text(text: str) -> str:
    s = _TEMP_PATH_RE.sub('<TMP>', str(text or ''))
    s = _ARM_WORKDIR_RE.sub('<WORKDIR>', s)
    s = _UUID_RE.sub('<UUID>', s)
    return ' '.join(s.split())


def _norm_json_value(val: Any) -> Any:
    if isinstance(val, str):
        return _norm_prefix_text(val)
    if isinstance(val, list):
        return [_norm_json_value(v) for v in val]
    if isinstance(val, dict):
        return {str(k): _norm_json_value(v) for k, v in val.items()}
    return val


def _canon_tool_args(raw: Any) -> str:
    """Canonicalize JSON tool_calls[].function.arguments so formatting/key-order/workdir diffs do not false-mismatch."""
    if isinstance(raw, (dict, list)):
        return json.dumps(_norm_json_value(raw), sort_keys=True, separators=(',', ':'), ensure_ascii=False)
    s = str(raw or '').strip()
    if not s:
        return ''
    try:
        parsed = json.loads(s)
    except Exception:
        return _norm_prefix_text(s)
    return json.dumps(_norm_json_value(parsed), sort_keys=True, separators=(',', ':'), ensure_ascii=False)


def _inject_kb_lesson_into_messages(
    messages: Sequence[Mapping[str, Any]],
    kb_lesson: str,
) -> list[dict[str, Any]]:
    """Return a fresh copy of ``messages`` with ``kb_lesson`` injected cleanly without mutating inputs."""
    lesson = str(kb_lesson).strip()
    copied = [copy.deepcopy(dict(m)) for m in messages]
    if not lesson:
        return copied
    note = f'Retrieved KB lesson:\n{lesson}'
    if copied and str(copied[0].get('role') or '') == 'system':
        existing = copied[0].get('content')
        if isinstance(existing, str):
            if note in existing:
                return copied
            copied[0]['content'] = f'{existing}\n\n{note}' if existing.strip() else note
            return copied
        if isinstance(existing, list):
            if any(isinstance(p, Mapping) and note in str(p.get('text') or '') for p in existing):
                return copied
            copied[0]['content'] = list(existing) + [{'type': 'text', 'text': f'\n\n{note}'}]
            return copied
    return [{'role': 'system', 'content': note}] + copied


def _check_prefix_alignment(
    expected_messages: Sequence[Mapping[str, Any]],
    actual_messages: Sequence[Mapping[str, Any]],
    call_idx: int,
    *,
    strict_content: bool = True,
) -> dict[str, Any] | None:
    """Return a ``prefix_replay_mismatch`` diagnostic dict if ``actual_messages`` drifted from ``expected_messages``."""
    if not expected_messages:
        return None
    exp_sys = [m for m in expected_messages if isinstance(m, Mapping) and str(m.get('role') or '') == 'system']
    act_sys = [m for m in actual_messages if isinstance(m, Mapping) and str(m.get('role') or '') == 'system']
    if exp_sys:
        if len(act_sys) != len(exp_sys):
            return {
                'call_idx': int(call_idx),
                'reason': 'system_message_count_mismatch',
                'expected_system_count': len(exp_sys),
                'actual_system_count': len(act_sys),
            }
        for s_pos, (es, as_) in enumerate(zip(exp_sys, act_sys)):
            et = _norm_prefix_text(_message_text(es))
            at = _norm_prefix_text(_message_text(as_))
            if et != at:
                return {
                    'call_idx': int(call_idx),
                    'reason': 'system_prefix_content_mismatch',
                    'message_pos': s_pos,
                    'expected_excerpt': et[:200],
                    'actual_excerpt': at[:200],
                }

    exp_ns = [m for m in expected_messages if isinstance(m, Mapping) and str(m.get('role') or '') != 'system']
    act_ns = [m for m in actual_messages if isinstance(m, Mapping) and str(m.get('role') or '') != 'system']
    exp_roles = [str(m.get('role') or '') for m in exp_ns]
    act_roles = [str(m.get('role') or '') for m in act_ns]
    if len(act_ns) != len(exp_ns) or act_roles != exp_roles:
        return {
            'call_idx': int(call_idx),
            'reason': 'message_count_or_role_mismatch',
            'expected_msg_count': len(exp_ns),
            'actual_msg_count': len(act_ns),
            'expected_roles': exp_roles,
            'actual_roles': act_roles,
        }
    exp_tool_ids = [str(m.get('tool_call_id') or '') for m in exp_ns if str(m.get('role') or '') == 'tool']
    act_tool_ids = [str(m.get('tool_call_id') or '') for m in act_ns if str(m.get('role') or '') == 'tool']
    if exp_tool_ids != act_tool_ids:
        return {
            'call_idx': int(call_idx),
            'reason': 'tool_call_id_mismatch',
            'expected_tool_call_ids': exp_tool_ids,
            'actual_tool_call_ids': act_tool_ids,
        }
    for pos, (em, am) in enumerate(zip(exp_ns, act_ns)):
        role = str(em.get('role') or '')
        if role in ('user', 'tool'):
            et = _norm_prefix_text(_message_text(em))
            at = _norm_prefix_text(_message_text(am))
            if et != at:
                return {
                    'call_idx': int(call_idx),
                    'reason': f'{role}_prefix_content_mismatch',
                    'message_pos': pos,
                    'expected_excerpt': et[:200],
                    'actual_excerpt': at[:200],
                }
        elif role == 'assistant':
            exp_tcs = em.get('tool_calls') or []
            act_tcs = am.get('tool_calls') or []
            exp_sig = [
                (str((tc.get('function') or {}).get('name') or ''), _canon_tool_args((tc.get('function') or {}).get('arguments')))
                for tc in exp_tcs if isinstance(tc, Mapping)
            ]
            act_sig = [
                (str((tc.get('function') or {}).get('name') or ''), _canon_tool_args((tc.get('function') or {}).get('arguments')))
                for tc in act_tcs if isinstance(tc, Mapping)
            ]
            if exp_sig != act_sig:
                return {
                    'call_idx': int(call_idx),
                    'reason': 'assistant_tool_calls_mismatch',
                    'message_pos': pos,
                }
            if strict_content:
                et = _norm_prefix_text(_message_text(em))
                at = _norm_prefix_text(_message_text(am))
                if et != at:
                    return {
                        'call_idx': int(call_idx),
                        'reason': 'assistant_prefix_content_mismatch',
                        'message_pos': pos,
                        'expected_excerpt': et[:200],
                        'actual_excerpt': at[:200],
                    }

    # Verify ordered native-state handle identity across messages (prevents silent state-ID drift).
    exp_ns = extract_native_state_ids(expected_messages)
    act_ns = extract_native_state_ids(actual_messages)
    if exp_ns or act_ns:
        if exp_ns != act_ns:
            return {
                'call_idx': int(call_idx),
                'reason': 'native_state_id_mismatch',
                'expected_native_state_ids': exp_ns,
                'actual_native_state_ids': act_ns,
            }
    return None


def _extract_archived_decision_replay(
    turn: Mapping[str, Any],
    *,
    allow_synthetic_decision_scores: bool = False,
) -> dict[str, Any] | None:
    """Extract canonical ``{options, log_probs, score_provenance, chosen_index, chosen_option, open_reply, reasoning,
    tokens, prompt_tokens, native_decision_capture}`` from an archived decision turn, or ``None`` if not a decision turn.

    Score provenance is always explicit:
      - ``'archived_exact'``: real finite archived ``log_probs`` / ``scores`` matching ``len(options)``.
      - ``'missing_scores'`` (default when archived scores are absent, ``allow_synthetic_decision_scores=False``):
        ``log_probs=None`` so confidence-sensitive forks fail closed instead of fabricating ``[0.0, -20.0]``.
      - ``'synthetic_label_only'`` (explicit opt-in ``allow_synthetic_decision_scores=True``):
        ``log_probs = [0.0 if i == chosen_idx else -20.0 ...]``, transparently flagged in receipts.
    """
    messages = list(turn.get('messages') or ())
    target = turn.get('target') or turn.get('assistant_message') or {}
    reply_text = str(target.get('content') or '').strip() if isinstance(target, Mapping) else ''

    options: list[str] | None = None
    log_probs: list[float] | None = None
    chosen_idx: int | None = None
    chosen_opt: str | None = None
    open_reply = bool(turn.get('open_reply'))
    reasoning = target.get('reasoning_content') if isinstance(target, Mapping) and isinstance(target.get('reasoning_content'), str) else None

    dec = turn.get('decision')
    if isinstance(dec, Mapping):
        if isinstance(dec.get('options'), list) and len(dec['options']) >= 2:
            options = [str(o) for o in dec['options']]
        elif isinstance(dec.get('values'), list) and len(dec['values']) >= 2:
            options = [str(o) for o in dec['values']]
        if isinstance(dec.get('log_probs'), list):
            log_probs = [float(x) for x in dec['log_probs']]
        elif isinstance(dec.get('scores'), list):
            log_probs = [float(x) for x in dec['scores']]
        elif isinstance(dec.get('scores'), Mapping) and options is not None:
            if all(opt in dec['scores'] for opt in options):
                log_probs = [float(dec['scores'][opt]) for opt in options]
        elif isinstance(dec.get('scores'), Mapping) and options is None and len(dec['scores']) >= 2:
            options = [str(k) for k in dec['scores'].keys()]
            log_probs = [float(dec['scores'][k]) for k in options]
        if dec.get('chosen_index') is not None:
            chosen_idx = int(dec['chosen_index'])
        elif dec.get('label') is not None:
            chosen_idx = int(dec['label'])
        if dec.get('chosen_option') is not None:
            chosen_opt = str(dec['chosen_option'])
        if dec.get('open_reply') is True:
            open_reply = True

    dscores = turn.get('decision_scores')
    if isinstance(dscores, Mapping) and len(dscores) >= 2:
        if options is None:
            options = [str(k) for k in dscores.keys()]
        if log_probs is None and all(opt in dscores for opt in options):
            log_probs = [float(dscores[opt]) for opt in options]
    elif isinstance(dscores, list) and len(dscores) >= 2 and log_probs is None:
        log_probs = [float(x) for x in dscores]

    if options is None:
        inferred = decision_replies(messages)
        if inferred is not None:
            options = list(inferred)

    if options is None or len(options) < 2:
        return None

    has_exact_scores = (
        log_probs is not None
        and len(log_probs) == len(options)
        and all(math.isfinite(float(x)) for x in log_probs)
    )

    if chosen_idx is None:
        if chosen_opt is not None:
            chosen_idx = decision_label(options, chosen_opt)
        if chosen_idx is None and reply_text:
            chosen_idx = decision_label(options, reply_text)
        if chosen_idx is None and has_exact_scores and log_probs is not None:
            chosen_idx = max(range(len(log_probs)), key=lambda i: log_probs[i])
    if chosen_idx is not None and (chosen_idx < 0 or chosen_idx >= len(options)):
        chosen_idx = None
    if chosen_opt is None and chosen_idx is not None:
        chosen_opt = options[chosen_idx]

    if has_exact_scores and log_probs is not None:
        score_provenance = 'archived_exact'
        eff_log_probs: list[float] | None = [float(x) for x in log_probs]
    else:
        if chosen_idx is None:
            return None
        if allow_synthetic_decision_scores:
            score_provenance = 'synthetic_label_only'
            eff_log_probs = [0.0 if i == chosen_idx else -20.0 for i in range(len(options))]
        else:
            score_provenance = 'missing_scores'
            eff_log_probs = None

    return {
        'options': options,
        'option_order': list(range(len(options))),
        'log_probs': eff_log_probs,
        'score_provenance': score_provenance,
        'chosen_index': chosen_idx,
        'chosen_option': chosen_opt,
        'open_reply': open_reply,
        'reasoning': reasoning,
        'tokens': list(turn.get('decision_tokens') or [1] * len(options)),
        'prompt_tokens': int(turn.get('prompt_tokens') or 0),
        'native_decision_capture': copy.deepcopy(turn['native_decision_capture']) if isinstance(turn.get('native_decision_capture'), Mapping) else None,
        'scored': bool(has_exact_scores or (dec.get('scored') if isinstance(dec, Mapping) else False) or dscores is not None or turn.get('native_decision_capture') is not None),
    }


def _prefix_decision_score_provenances(
    prefix_turns: Sequence[Mapping[str, Any]],
    *,
    allow_synthetic_decision_scores: bool = False,
) -> list[str]:
    """Collect ``score_provenance`` for every decision turn present in ``prefix_turns``."""
    provs: list[str] = []
    for turn in prefix_turns:
        if not isinstance(turn, Mapping):
            continue
        dec = _extract_archived_decision_replay(
            turn, allow_synthetic_decision_scores=allow_synthetic_decision_scores,
        )
        if dec is not None and dec.get('score_provenance'):
            provs.append(str(dec['score_provenance']))
    return provs


def _summarize_score_provenance(provs: Sequence[str]) -> str:
    """Summarize prefix decision score provenance into a single receipt label."""
    if not provs:
        return 'not_applicable'
    if 'missing_scores' in provs:
        return 'missing_scores'
    if 'synthetic_label_only' in provs:
        return 'synthetic_label_only'
    return 'archived_exact'


def _check_decision_alignment(
    expected_decision: Mapping[str, Any],
    actual_options: Sequence[str],
    *,
    actual_chosen_option: str | None = None,
    call_idx: int = 0,
) -> dict[str, Any] | None:
    """Verify exact decision option set, exact option ordering, and optional decision choice alignment."""
    exp_opts = [str(o) for o in (expected_decision.get('options') or ())]
    act_opts = [str(o) for o in actual_options]
    if set(exp_opts) != set(act_opts) or len(exp_opts) != len(act_opts):
        return {
            'call_idx': int(call_idx),
            'reason': 'decision_options_mismatch',
            'expected_options': exp_opts,
            'actual_options': act_opts,
        }
    if exp_opts != act_opts:
        return {
            'call_idx': int(call_idx),
            'reason': 'decision_order_mismatch',
            'expected_options': exp_opts,
            'actual_options': act_opts,
        }
    exp_chosen = expected_decision.get('chosen_option')
    if actual_chosen_option is not None and exp_chosen is not None:
        exp_lbl = decision_label(exp_opts, str(exp_chosen))
        act_lbl = decision_label(act_opts, str(actual_chosen_option))
        if exp_lbl != act_lbl:
            return {
                'call_idx': int(call_idx),
                'reason': 'decision_choice_mismatch',
                'expected_choice': exp_chosen,
                'actual_choice': actual_chosen_option,
            }
    return None


def _normalize_server_root_url(endpoint: str) -> str:
    ep = str(endpoint).strip().rstrip('/')
    for suffix in ('/v1/chat/completions', '/chat/completions', '/v1/natlang/score', '/v1'):
        if ep.endswith(suffix):
            ep = ep[:-len(suffix)]
            break
    return ep.rstrip('/')


def _is_native_state_proxy_path(path_only: str) -> bool:
    return (
        path_only == '/v1/neuralese/info'
        or path_only.startswith('/v1/neuralese/native-states')
        or path_only.startswith('/v1/neuralese/')
        or path_only in _NATIVE_STATE_DIRECT_PATHS
    )


def _extract_state_id_from_path(path_only: str) -> str | None:
    prefix = '/v1/neuralese/native-states/'
    if not path_only.startswith(prefix):
        return None
    rest = path_only[len(prefix):].strip('/')
    if not rest:
        return None
    head = rest.split('/', 1)[0]
    if head in ('write-text', 'meta'):
        return None
    return head


def _build_replay_assistant_message(target: Mapping[str, Any]) -> dict[str, Any]:
    msg: dict[str, Any] = {
        'role': str(target.get('role') or 'assistant'),
        'content': target.get('content') if target.get('content') is not None else '',
    }
    if target.get('tool_calls'):
        msg['tool_calls'] = copy.deepcopy(target['tool_calls'])
    if target.get('reasoning_content') is not None:
        msg['reasoning_content'] = target['reasoning_content']
    return msg


def _make_http_chat_fn(
    endpoint: str,
    *,
    api_key: str | None = None,
    timeout_s: float = 120.0,
) -> Callable[[Mapping[str, Any]], dict[str, Any]]:
    url = _normalize_chat_url(endpoint)

    def _call(payload: Mapping[str, Any]) -> dict[str, Any]:
        return _http_post_json(url, payload, api_key=api_key, timeout_s=timeout_s)

    return _call


def make_tinker_inkling_chat_fn(
    sampler_path: str | None,
    *,
    key_file: str | Path | None = None,
    base_model: str = 'thinkingmachines/Inkling-2-Mini:peft:65536:free',
    default_temperature: float = 0.2,
    default_top_p: float = 0.95,
    default_max_tokens: int = 2048,
    sample_timeout_s: float = 90.0,
    sampling_client: Any | None = None,
    renderer: Any | None = None,
    tokenizer: Any | None = None,
) -> Callable[[Mapping[str, Any]], dict[str, Any]]:
    """Build a chat-completion callable backed directly by Tinker ``SamplingClient`` via ``tinker_rl_loop.TinkerSamplingProxy``."""
    from score_decision_teacher import TINKER_FREE_MODEL, load_tinker_api_key, load_tinker_renderer_and_tokenizer
    from tinker_rl_loop import TinkerSamplingProxy

    eff_base = str(base_model or TINKER_FREE_MODEL)
    model_label = str(sampler_path or eff_base)

    refresh_client_fn: Callable[[], Any] | None = None
    if sampling_client is None:
        import tinker

        os.environ['TINKER_API_KEY'] = load_tinker_api_key(key_file)

        def _create_repair_sampling_client() -> Any:
            from tinker_natlang import await_tinker_future

            fresh_sc = tinker.ServiceClient()
            fut = fresh_sc.create_sampling_client(
                model_path=sampler_path,
                base_model=None if sampler_path else eff_base,
            )
            return await_tinker_future(fut, timeout_s=60.0, op_name='create_repair_sampling_client')

        sampling_client = _create_repair_sampling_client()
        refresh_client_fn = _create_repair_sampling_client

    if renderer is None or tokenizer is None:
        loaded_renderer, loaded_tok = load_tinker_renderer_and_tokenizer(sampling_client, eff_base)
        if renderer is None:
            renderer = loaded_renderer
        if tokenizer is None:
            tokenizer = loaded_tok

    tinker_proxy = TinkerSamplingProxy(
        sampling_client,
        renderer,
        tokenizer,
        model_label=model_label,
        default_temperature=float(default_temperature),
        default_top_p=float(default_top_p),
        default_max_tokens=int(default_max_tokens),
        sample_timeout_s=float(sample_timeout_s),
        refresh_client_fn=refresh_client_fn,
    )

    def _chat(payload: Mapping[str, Any]) -> dict[str, Any]:
        ep_key = f'repair-{uuid.uuid4().hex[:12]}'
        tinker_proxy.configure_episode(ep_key, delegate_children=False)
        try:
            return tinker_proxy._handle_chat_completion(ep_key, dict(payload))
        finally:
            tinker_proxy.clear_captures(ep_key)

    return _chat


class ForkReplayProxy:
    """Lightweight local ``127.0.0.1`` OpenAI-compatible HTTP proxy for one matched counterfactual arm of a ``ForkPoint``.

    - Calls ``0 .. fork.fork_call_idx - 1`` replay the exact archived assistant turn (``content``, ``tool_calls``,
      ``reasoning_content``) with ``0ms`` latency so ``run_bonsai_queue.py`` reconstructs the exact workspace state.
      Unexpected message-count/role/prefix drift during prefix replay records a ``prefix_replay_mismatch`` diagnostic
      and falls back cleanly to live LFM3 instead of silently corrupting the fork.
    - Call ``fork.fork_call_idx`` executes the counterfactual branch with exact ``seed``:
        * ``continue_local`` (Arm 0): forwards to LFM3.
        * ``retrieve_kb`` (Arm 1): injects ``kb_lesson`` cleanly into a fresh copy of messages and forwards to LFM3.
        * ``escalate_inkling`` (Arm 2): forwards ONLY this single repair turn to Inkling (HTTP or Tinker sampler),
          splitting ``<think>`` / ``reasoning_content`` out as context-only and tagging ``actor_role='teacher_repair'``.
    - Calls ``> fork.fork_call_idx`` forward ALL remaining turns back to the SAME LFM3 endpoint until episode completion.
    """

    def __init__(
        self,
        fork: ForkPoint,
        *,
        arm: str,
        seed: int | None = None,
        lfm_endpoint: str | None = None,
        lfm_model_id: str = 'lfm3',
        inkling_endpoint: str | None = None,
        inkling_model_id: str | None = None,
        inkling_api_key: str | None = None,
        lfm_chat_fn: Callable[[Mapping[str, Any]], dict[str, Any]] | None = None,
        inkling_chat_fn: Callable[[Mapping[str, Any]], dict[str, Any]] | None = None,
        kb_lesson: str | None = None,
        injected_repair_turn: Mapping[str, Any] | None = None,
        lfm_timeout_s: float = 120.0,
        inkling_timeout_s: float = 120.0,
        fallback_on_mismatch: bool = True,
        strict_content: bool = True,
        native_state_endpoint: str | None = None,
        native_state_timeout_s: float = 300.0,
        native_state_http_fn: Callable[[str, str, Mapping[str, str], bytes | None, float], tuple[int, str, bytes]] | None = None,
        native_state_store: Mapping[str, bytes] | None = None,
        decision_score_endpoint: str | None = None,
        lfm_score_fn: Callable[[Mapping[str, Any]], dict[str, Any]] | None = None,
        enable_decision_replay: bool = True,
        allow_synthetic_decision_scores: bool = False,
    ) -> None:
        if arm not in ROUTING_OPTIONS:
            raise ValueError(f'Unsupported counterfactual arm {arm!r}; expected one of {ROUTING_OPTIONS}')
        if lfm_chat_fn is None and not lfm_endpoint:
            raise ValueError('ForkReplayProxy requires either lfm_endpoint or lfm_chat_fn')
        if arm == 'escalate_inkling' and inkling_chat_fn is None and not inkling_endpoint and injected_repair_turn is None:
            raise ValueError('Arm escalate_inkling requires inkling_endpoint, inkling_chat_fn, or injected_repair_turn')

        self.fork = fork
        self.arm = str(arm)
        self.seed = int(fork.seed if seed is None else seed)
        self.fork_call_idx = int(fork.fork_turn_index)
        self.lfm_model_id = str(lfm_model_id)
        self.inkling_model_id = str(inkling_model_id) if inkling_model_id else None
        self.kb_lesson = str(kb_lesson).strip() if kb_lesson else None
        self.injected_repair_turn = copy.deepcopy(dict(injected_repair_turn)) if injected_repair_turn is not None else None
        self.fallback_on_mismatch = bool(fallback_on_mismatch)
        self.strict_content = bool(strict_content)
        self.enable_decision_replay = bool(enable_decision_replay)
        self.allow_synthetic_decision_scores = bool(allow_synthetic_decision_scores)
        self.native_state_endpoint = _normalize_server_root_url(native_state_endpoint) if native_state_endpoint else None
        self.native_state_timeout_s = float(native_state_timeout_s)
        self._native_state_http_fn = native_state_http_fn
        self._native_state_store: dict[str, bytes] | None = (
            {str(k): bytes(v) for k, v in native_state_store.items()} if native_state_store is not None else None
        )

        self._lfm_chat_fn = lfm_chat_fn or _make_http_chat_fn(str(lfm_endpoint), timeout_s=lfm_timeout_s)
        self._inkling_chat_fn = inkling_chat_fn or (
            _make_http_chat_fn(str(inkling_endpoint), api_key=inkling_api_key, timeout_s=inkling_timeout_s)
            if inkling_endpoint else None
        )
        if lfm_score_fn is not None:
            self._lfm_score_fn: Callable[[Mapping[str, Any]], dict[str, Any]] | None = lfm_score_fn
        elif decision_score_endpoint:
            score_url = str(decision_score_endpoint).strip().rstrip('/')
            if not score_url.endswith('/natlang/score'):
                score_url = _normalize_server_root_url(score_url) + '/v1/natlang/score'
            self._lfm_score_fn = lambda payload, _u=score_url: _http_post_json(_u, payload, timeout_s=lfm_timeout_s)
        elif lfm_endpoint:
            score_url = _normalize_server_root_url(str(lfm_endpoint)) + '/v1/natlang/score'
            self._lfm_score_fn = lambda payload, _u=score_url: _http_post_json(_u, payload, timeout_s=lfm_timeout_s)
        else:
            self._lfm_score_fn = None

        self._lock = threading.Lock()
        self.call_count: int = 0
        self.prefix_replayed: list[dict[str, Any]] = []
        self.decision_replays: list[dict[str, Any]] = []
        self.native_state_accesses: list[dict[str, Any]] = []
        self.missing_native_state_ids: list[str] = []
        self.live_turns: list[dict[str, Any]] = []
        self.prefix_replay_mismatches: list[dict[str, Any]] = []
        self.prefix_replay_mismatch: bool = False
        self.missing_decision_scores: bool = False
        self._prefix_diverged: bool = False
        self.repair_turn: dict[str, Any] | None = None
        self.repair_rationale: str = ''

        self._server: ThreadingHTTPServer | None = None
        self._thread: threading.Thread | None = None
        self.port: int = 0

    @property
    def base_url(self) -> str:
        return f'http://127.0.0.1:{self.port}'

    @property
    def chat_completions_url(self) -> str:
        return f'http://127.0.0.1:{self.port}/v1/chat/completions'

    @property
    def total_completion_tokens(self) -> int:
        with self._lock:
            return sum(int(t.get('completion_tokens') or 0) for t in self.live_turns)

    @property
    def total_prompt_tokens(self) -> int:
        with self._lock:
            return sum(int(t.get('prompt_tokens') or 0) for t in self.live_turns)

    @property
    def total_tokens(self) -> int:
        with self._lock:
            return sum(int(t.get('prompt_tokens') or 0) + int(t.get('completion_tokens') or 0) for t in self.live_turns)

    @property
    def total_latency_ms(self) -> float:
        with self._lock:
            return sum(float(t.get('latency_ms') or 0.0) for t in self.live_turns)

    def _call_upstream(
        self,
        fn: Callable[[Mapping[str, Any]], dict[str, Any]],
        body: Mapping[str, Any],
        *,
        messages: Sequence[Mapping[str, Any]],
        model_id: str | None,
        force_seed: bool,
    ) -> tuple[dict[str, Any], float]:
        fwd = copy.deepcopy(dict(body))
        fwd['messages'] = copy.deepcopy(list(messages))
        fwd['stream'] = False
        fwd.pop('stream_options', None)
        if model_id:
            fwd['model'] = model_id
        if force_seed or fwd.get('seed') is None:
            fwd['seed'] = int(self.seed)
        t0 = time.monotonic()
        resp = fn(fwd)
        lat_ms = (time.monotonic() - t0) * 1000.0
        return resp, lat_ms

    def _proxy_native_state_request(
        self,
        method: str,
        raw_path: str,
        req_headers: Mapping[str, str],
        body: bytes | None = None,
    ) -> tuple[int, str, bytes]:
        """Serve or reverse-proxy ``/v1/neuralese/*`` and tokenizer routes, tracking native-state handle identity."""
        path_only, sep, query = str(raw_path).partition('?')
        state_id = _extract_state_id_from_path(path_only)
        expected_ids = set(self.fork.native_state_ids)

        if self._native_state_store is not None and state_id is not None:
            if method == 'GET':
                if path_only.endswith('/meta'):
                    blob = self._native_state_store.get(state_id)
                    if blob is not None:
                        meta = {'id': state_id, 'bytes': len(blob)}
                        status, ctype, payload = 200, 'application/json', json.dumps(meta).encode('utf-8')
                    else:
                        status, ctype, payload = 404, 'application/json', json.dumps({'error': {'code': 'not-found', 'id': state_id}}).encode('utf-8')
                else:
                    blob = self._native_state_store.get(state_id)
                    if blob is not None:
                        status, ctype, payload = 200, 'application/octet-stream', blob
                    else:
                        status, ctype, payload = 404, 'application/json', json.dumps({'error': {'code': 'not-found', 'id': state_id}}).encode('utf-8')
                with self._lock:
                    self.native_state_accesses.append({'method': method, 'path': path_only, 'state_id': state_id, 'status': status})
                    if status != 200 and (state_id in expected_ids or self.call_count <= self.fork_call_idx):
                        if state_id not in self.missing_native_state_ids:
                            self.missing_native_state_ids.append(state_id)
                        self.prefix_replay_mismatch = True
                        self.prefix_replay_mismatches.append({
                            'call_idx': int(self.call_count),
                            'reason': 'native_state_missing',
                            'state_id': state_id,
                            'status': status,
                        })
                return status, ctype, payload
            if method == 'PUT' and body is not None:
                self._native_state_store[state_id] = bytes(body)
                payload = json.dumps({'id': state_id, 'bytes': len(body), 'stored': True}).encode('utf-8')
                with self._lock:
                    self.native_state_accesses.append({'method': method, 'path': path_only, 'state_id': state_id, 'status': 200})
                return 200, 'application/json', payload

        if self._native_state_http_fn is not None:
            status, ctype, payload = self._native_state_http_fn(method, raw_path, req_headers, body, self.native_state_timeout_s)
        elif self.native_state_endpoint:
            url = self.native_state_endpoint + path_only + (sep + query if sep else '')
            fwd_headers: dict[str, str] = {}
            for k, v in req_headers.items():
                kl = k.lower()
                if kl in ('content-type', 'accept', 'authorization') or kl.startswith('x-natlang-'):
                    fwd_headers[k] = v
            req = urllib.request.Request(
                url,
                data=body if method in ('POST', 'PUT') else None,
                headers=fwd_headers,
                method=method,
            )
            try:
                with urllib.request.urlopen(req, timeout=self.native_state_timeout_s) as resp:
                    status = int(getattr(resp, 'status', 200))
                    ctype = resp.headers.get('Content-Type') or 'application/octet-stream'
                    payload = resp.read()
            except urllib.error.HTTPError as exc:
                ctype = (exc.headers.get('Content-Type') if exc.headers else None) or 'application/json'
                try:
                    payload = exc.read()
                except Exception:
                    payload = json.dumps({'error': {'message': str(exc)}}).encode('utf-8')
                status = int(exc.code)
            except TimeoutError as exc:
                status, ctype, payload = 504, 'application/json', json.dumps({'error': {'message': f'{type(exc).__name__}: {exc}', 'type': 'proxy_timeout'}}).encode('utf-8')
            except Exception as exc:
                status, ctype, payload = 502, 'application/json', json.dumps({'error': {'message': f'{type(exc).__name__}: {exc}', 'type': 'proxy_bad_gateway'}}).encode('utf-8')
        else:
            status = 503
            ctype = 'application/json'
            payload = json.dumps({
                'error': {
                    'code': 'neuralese-unsupported-backend',
                    'message': 'No upstream native-state endpoint configured on ForkReplayProxy',
                },
            }).encode('utf-8')
            with self._lock:
                self.native_state_accesses.append({'method': method, 'path': path_only, 'state_id': state_id, 'status': status})
                self.prefix_replay_mismatch = True
                self.prefix_replay_mismatches.append({
                    'call_idx': int(self.call_count),
                    'reason': 'missing_native_state_endpoint',
                    'path': path_only,
                    'state_id': state_id,
                })
            return status, ctype, payload

        with self._lock:
            self.native_state_accesses.append({'method': method, 'path': path_only, 'state_id': state_id, 'status': status})
            if status >= 400 and state_id is not None and (state_id in expected_ids or self.call_count <= self.fork_call_idx):
                if state_id not in self.missing_native_state_ids:
                    self.missing_native_state_ids.append(state_id)
                self.prefix_replay_mismatch = True
                self.prefix_replay_mismatches.append({
                    'call_idx': int(self.call_count),
                    'reason': 'native_state_missing',
                    'state_id': state_id,
                    'status': status,
                })
        return status, ctype, payload

    def _handle_decision_score(self, body: Mapping[str, Any]) -> dict[str, Any]:
        """Exact replay of ``POST /v1/natlang/score`` decision-scoring turns during prefix replay, and live
        forwarding after the fork boundary. Verifies system prompt + messages + exact options & ordering."""
        items = list(body.get('items') or ())
        if not self.enable_decision_replay:
            return {
                'results': [
                    {'error': 'decision-unsupported: decision replay disabled on ForkReplayProxy'}
                    for _ in items
                ],
            }

        results: list[dict[str, Any]] = []
        live_items: list[tuple[int, dict[str, Any], int]] = []
        for idx_item, raw_item in enumerate(items):
            if not isinstance(raw_item, Mapping):
                results.append({'error': 'decision-unsupported: invalid score item'})
                continue
            item = copy.deepcopy(dict(raw_item))
            item_msgs = [copy.deepcopy(dict(m)) for m in (item.get('messages') or ()) if isinstance(m, Mapping)]
            item_opts = [str(o) for o in (item.get('continuations') or item.get('options') or ())]
            with self._lock:
                in_prefix = self.call_count < self.fork_call_idx and not self._prefix_diverged
                if in_prefix:
                    call_idx = self.call_count
                    self.call_count += 1
                    if call_idx >= len(self.fork.prefix_turns):
                        self.prefix_replay_mismatch = True
                        self.prefix_replay_mismatches.append({
                            'call_idx': call_idx,
                            'reason': 'missing_archived_prefix_turn',
                            'prefix_turns_len': len(self.fork.prefix_turns),
                        })
                        if self.fallback_on_mismatch:
                            self._prefix_diverged = True
                        results.append({'error': 'decision-unsupported: missing archived prefix turn'})
                        continue
                    prefix_turn = self.fork.prefix_turns[call_idx]
                    msg_mismatch = _check_prefix_alignment(
                        prefix_turn.get('messages') or (),
                        item_msgs,
                        call_idx,
                        strict_content=self.strict_content,
                    )
                    archived_dec = _extract_archived_decision_replay(
                        prefix_turn,
                        allow_synthetic_decision_scores=self.allow_synthetic_decision_scores,
                    )
                    dec_mismatch: dict[str, Any] | None = None
                    if msg_mismatch is None:
                        if archived_dec is None:
                            dec_mismatch = {
                                'call_idx': call_idx,
                                'reason': 'archived_turn_not_decision',
                                'actual_options': item_opts,
                            }
                        else:
                            dec_mismatch = _check_decision_alignment(archived_dec, item_opts, call_idx=call_idx)
                            if dec_mismatch is None and archived_dec.get('log_probs') is None:
                                self.missing_decision_scores = True
                                dec_mismatch = {
                                    'call_idx': call_idx,
                                    'reason': 'missing_decision_scores',
                                    'score_provenance': archived_dec.get('score_provenance', 'missing_scores'),
                                    'options': list(archived_dec['options']),
                                }
                    mismatch = msg_mismatch or dec_mismatch
                    if mismatch is not None:
                        self.prefix_replay_mismatch = True
                        self.prefix_replay_mismatches.append(mismatch)
                        if self.fallback_on_mismatch:
                            self._prefix_diverged = True
                        err_entry: dict[str, Any] = {
                            'error': f"decision-unsupported: prefix alignment mismatch ({mismatch['reason']})",
                        }
                        if mismatch.get('reason') == 'missing_decision_scores':
                            err_entry['score_provenance'] = 'missing_scores'
                        results.append(err_entry)
                        continue

                    assert archived_dec is not None and archived_dec['log_probs'] is not None
                    res_entry: dict[str, Any] = {
                        'log_probs': list(archived_dec['log_probs']),
                        'score_provenance': str(archived_dec.get('score_provenance') or 'archived_exact'),
                        'tokens': list(archived_dec['tokens']),
                        'prompt_tokens': int(archived_dec['prompt_tokens']),
                    }
                    if item.get('open_reply') is True:
                        res_entry['open_reply'] = True
                    if isinstance(item.get('reasoning'), str):
                        res_entry['reasoning'] = True
                    if archived_dec.get('native_decision_capture') is not None:
                        res_entry['native_decision_capture'] = copy.deepcopy(archived_dec['native_decision_capture'])
                    rec_entry = {
                        'call_idx': call_idx,
                        'kind': 'decision_scoring',
                        'options': list(archived_dec['options']),
                        'option_order': list(archived_dec['option_order']),
                        'log_probs': list(archived_dec['log_probs']),
                        'score_provenance': str(archived_dec.get('score_provenance') or 'archived_exact'),
                        'chosen_index': archived_dec['chosen_index'],
                        'chosen_option': archived_dec['chosen_option'],
                        'latency_ms': 0.0,
                        'replayed': True,
                    }
                    self.prefix_replayed.append(rec_entry)
                    self.decision_replays.append(rec_entry)
                    results.append(res_entry)
                    continue
                # At or after fork boundary: check boundary alignment on first live call if at fork_call_idx
                call_idx = self.call_count
                self.call_count += 1
                if call_idx == self.fork_call_idx and not self._prefix_diverged:
                    boundary_mm = _check_prefix_alignment(
                        self.fork.fork_messages, item_msgs, call_idx, strict_content=self.strict_content,
                    )
                    if boundary_mm is not None:
                        self.prefix_replay_mismatch = True
                        self.prefix_replay_mismatches.append(boundary_mm)
                        if self.fallback_on_mismatch:
                            self._prefix_diverged = True
                if call_idx >= self.fork_call_idx and not self._prefix_diverged and self.arm == 'retrieve_kb' and self.kb_lesson:
                    item['messages'] = _inject_kb_lesson_into_messages(item_msgs, self.kb_lesson)
                live_items.append((idx_item, item, call_idx))
                results.append({})

        if live_items:
            if self._lfm_score_fn is None:
                for idx_item, _item, _cidx in live_items:
                    results[idx_item] = {'error': 'decision-unsupported: no upstream decision scorer configured'}
            else:
                t0 = time.monotonic()
                try:
                    live_resp = self._lfm_score_fn({'items': [it for _, it, _ in live_items]})
                    lat_ms = (time.monotonic() - t0) * 1000.0
                    live_res = list(live_resp.get('results') or ())
                except Exception as exc:
                    lat_ms = (time.monotonic() - t0) * 1000.0
                    live_res = [{'error': f'decision-unsupported: {type(exc).__name__}: {exc}'} for _ in live_items]
                per_lat = lat_ms / max(1, len(live_items))
                for pos, (idx_item, item, cidx) in enumerate(live_items):
                    entry = live_res[pos] if pos < len(live_res) else {'error': 'decision-unsupported: missing score result'}
                    results[idx_item] = entry
                    if isinstance(entry, Mapping) and isinstance(entry.get('log_probs'), list):
                        opts = [str(o) for o in (item.get('continuations') or item.get('options') or ())]
                        lps = [float(x) for x in entry['log_probs']]
                        chosen_i = max(range(len(lps)), key=lambda i: lps[i]) if lps else None
                        chosen_o = opts[chosen_i] if (chosen_i is not None and chosen_i < len(opts)) else ''
                        turn_rec = {
                            'call_idx': cidx,
                            'kind': 'decision_score',
                            'messages': copy.deepcopy(item.get('messages') or []),
                            'tools': [],
                            'target': {'role': 'assistant', 'content': chosen_o},
                            'actor_role': 'student',
                            'prompt_tokens': int(entry.get('prompt_tokens') or 0),
                            'completion_tokens': 0,
                            'latency_ms': per_lat,
                            'truncated': False,
                            'decision': {
                                'kind': 'replies',
                                'options': opts,
                                'option_order': list(range(len(opts))),
                                'log_probs': lps,
                                'chosen_index': chosen_i,
                                'chosen_option': chosen_o,
                                'scored': True,
                            },
                        }
                        if isinstance(entry.get('native_decision_capture'), Mapping):
                            turn_rec['native_decision_capture'] = copy.deepcopy(entry['native_decision_capture'])
                        with self._lock:
                            self.live_turns.append(turn_rec)
        return {'results': results}

    def _handle_chat_completion(self, body: Mapping[str, Any]) -> dict[str, Any]:
        # Route explicit-batch /v1/natlang/score bodies to exact decision-score replay/forwarding.
        if 'items' in body and 'messages' not in body:
            return self._handle_decision_score(body)

        raw_messages = body.get('messages') or []
        messages = [copy.deepcopy(dict(m)) for m in raw_messages if isinstance(m, Mapping)]
        tools = [copy.deepcopy(dict(tc)) for tc in (body.get('tools') or ()) if isinstance(tc, Mapping)]

        with self._lock:
            # Intercept prompt_logprobs (including prompt_logprobs: 0!) / add_generation_prompt=false scoring probes.
            if is_scoring_probe_request(body) and self.call_count < self.fork_call_idx and not self._prefix_diverged:
                return {
                    'id': 'chatcmpl-replay-unscored',
                    'object': 'chat.completion',
                    'model': str(body.get('model') or self.lfm_model_id),
                    'choices': [{'index': 0, 'message': {'role': 'assistant', 'content': ''}, 'finish_reason': 'length'}],
                    'usage': {'prompt_tokens': 0, 'completion_tokens': 0, 'total_tokens': 0},
                }

            call_idx = self.call_count
            self.call_count += 1
            diverged = self._prefix_diverged

            # Phase 1: Prefix replay (0 .. fork_call_idx - 1)
            if call_idx < self.fork_call_idx and not diverged:
                if call_idx < len(self.fork.prefix_turns):
                    prefix_turn = self.fork.prefix_turns[call_idx]
                    expected_msgs = prefix_turn.get('messages') or ()
                    mismatch = _check_prefix_alignment(
                        expected_msgs, messages, call_idx, strict_content=self.strict_content
                    )
                    if mismatch is None:
                        act_opts = decision_replies(messages)
                        if act_opts is not None:
                            archived_dec = _extract_archived_decision_replay(
                                prefix_turn,
                                allow_synthetic_decision_scores=self.allow_synthetic_decision_scores,
                            )
                            if archived_dec is not None:
                                mismatch = _check_decision_alignment(archived_dec, act_opts, call_idx=call_idx)
                    if mismatch is not None:
                        self.prefix_replay_mismatch = True
                        self.prefix_replay_mismatches.append(mismatch)
                        if self.fallback_on_mismatch:
                            self._prefix_diverged = True
                            diverged = True
                    if not diverged:
                        raw_target = prefix_turn.get('target') or prefix_turn.get('assistant_message') or {}
                        msg = _build_replay_assistant_message(raw_target)
                        finish_reason = 'tool_calls' if msg.get('tool_calls') else 'stop'
                        rep_entry: dict[str, Any] = {
                            'call_idx': call_idx,
                            'latency_ms': 0.0,
                            'replayed': True,
                        }
                        archived_dec = _extract_archived_decision_replay(
                            prefix_turn,
                            allow_synthetic_decision_scores=self.allow_synthetic_decision_scores,
                        )
                        if archived_dec is not None:
                            rep_entry['kind'] = 'decision_generation'
                            rep_entry['options'] = list(archived_dec['options'])
                            rep_entry['chosen_option'] = archived_dec['chosen_option']
                            rep_entry['chosen_index'] = archived_dec['chosen_index']
                            rep_entry['score_provenance'] = str(archived_dec.get('score_provenance') or 'missing_scores')
                            self.decision_replays.append(rep_entry)
                        ns_ids = extract_native_state_ids(prefix_turn)
                        if ns_ids:
                            rep_entry['native_state_ids'] = ns_ids
                        self.prefix_replayed.append(rep_entry)
                        resp_out: dict[str, Any] = {
                            'id': f'chatcmpl-fork-replay-{call_idx}',
                            'object': 'chat.completion',
                            'created': int(time.time()),
                            'model': str(body.get('model') or self.lfm_model_id),
                            'choices': [{'index': 0, 'message': msg, 'finish_reason': finish_reason}],
                            'usage': {'prompt_tokens': 0, 'completion_tokens': 0, 'total_tokens': 0},
                        }
                        # Preserve archived native_state / x_natlang_rl_capture artifact identities verbatim.
                        if isinstance(prefix_turn.get('native_state'), Mapping):
                            resp_out['native_state'] = copy.deepcopy(prefix_turn['native_state'])
                        if isinstance(prefix_turn.get('x_natlang_rl_capture'), Mapping):
                            resp_out['x_natlang_rl_capture'] = copy.deepcopy(prefix_turn['x_natlang_rl_capture'])
                        return resp_out
                else:
                    self.prefix_replay_mismatch = True
                    self.prefix_replay_mismatches.append({
                        'call_idx': call_idx,
                        'reason': 'missing_archived_prefix_turn',
                        'prefix_turns_len': len(self.fork.prefix_turns),
                    })
                    if self.fallback_on_mismatch:
                        self._prefix_diverged = True
                        diverged = True

            if call_idx == self.fork_call_idx and not diverged:
                boundary_mismatch = _check_prefix_alignment(
                    self.fork.fork_messages, messages, call_idx, strict_content=self.strict_content
                )
                if boundary_mismatch is not None:
                    self.prefix_replay_mismatch = True
                    self.prefix_replay_mismatches.append(boundary_mismatch)
                    if self.fallback_on_mismatch:
                        self._prefix_diverged = True
                        diverged = True

        # Phase 2 & 3: Live execution (fork turn and post-fork continuation, or fallback after prefix drift)
        is_fork_turn = (call_idx == self.fork_call_idx) and not diverged

        # Arm 2 at fork_call_idx: route ONLY this single repair turn to Inkling
        if is_fork_turn and self.arm == 'escalate_inkling':
            if self.injected_repair_turn is not None:
                raw_msg = dict(
                    self.injected_repair_turn.get('target')
                    or self.injected_repair_turn.get('assistant_message')
                    or {'role': 'assistant', 'content': ''}
                )
                prompt_tokens = int(self.injected_repair_turn.get('prompt_tokens') or 0)
                completion_tokens = int(self.injected_repair_turn.get('completion_tokens') or 0)
                lat_ms = float(self.injected_repair_turn.get('latency_ms') or 0.0)
                finish_reason = 'tool_calls' if raw_msg.get('tool_calls') else 'stop'
                resp_model = str(self.inkling_model_id or body.get('model') or 'inkling')
            else:
                assert self._inkling_chat_fn is not None
                resp, lat_ms = self._call_upstream(
                    self._inkling_chat_fn,
                    body,
                    messages=messages,
                    model_id=self.inkling_model_id,
                    force_seed=True,
                )
                choice0 = (resp.get('choices') or [{}])[0]
                raw_msg = dict(choice0.get('message') or {'role': 'assistant', 'content': ''})
                usage = resp.get('usage') if isinstance(resp.get('usage'), Mapping) else {}
                prompt_tokens = int(usage.get('prompt_tokens') or 0)
                completion_tokens = int(usage.get('completion_tokens') or 0)
                finish_reason = str(choice0.get('finish_reason') or ('tool_calls' if raw_msg.get('tool_calls') else 'stop'))
                resp_model = str(resp.get('model') or self.inkling_model_id or 'inkling')

            rationale, clean_target = _extract_reasoning_and_clean_target(raw_msg)
            turn_rec: dict[str, Any] = {
                'call_idx': call_idx,
                'messages': messages,
                'tools': tools,
                'target': copy.deepcopy(clean_target),
                'actor_role': 'teacher_repair',
                'teacher_reasoning': rationale,
                'teacher_reasoning_weight': 0.0,
                'reasoning_as_context': True,
                'prompt_tokens': prompt_tokens,
                'completion_tokens': completion_tokens,
                'latency_ms': lat_ms,
                'truncated': finish_reason == 'length',
            }
            with self._lock:
                self.live_turns.append(turn_rec)
                self.repair_turn = copy.deepcopy(turn_rec)
                self.repair_rationale = rationale
            return {
                'id': f'chatcmpl-fork-repair-{uuid.uuid4().hex[:10]}',
                'object': 'chat.completion',
                'created': int(time.time()),
                'model': resp_model,
                'choices': [{'index': 0, 'message': clean_target, 'finish_reason': finish_reason}],
                'usage': {
                    'prompt_tokens': prompt_tokens,
                    'completion_tokens': completion_tokens,
                    'total_tokens': prompt_tokens + completion_tokens,
                },
            }

        # Arm 0 at fork_call_idx, Arm 1 at call_idx >= fork_call_idx (persistent KB injection), or ANY arm after fork
        kb_injected = False
        fwd_messages = messages
        if call_idx >= self.fork_call_idx and not diverged and self.arm == 'retrieve_kb' and self.kb_lesson:
            fwd_messages = _inject_kb_lesson_into_messages(messages, self.kb_lesson)
            kb_injected = True

        resp, lat_ms = self._call_upstream(
            self._lfm_chat_fn,
            body,
            messages=fwd_messages,
            model_id=self.lfm_model_id,
            force_seed=is_fork_turn,
        )
        choice0 = (resp.get('choices') or [{}])[0]
        msg = dict(choice0.get('message') or {'role': 'assistant', 'content': ''})
        usage = resp.get('usage') if isinstance(resp.get('usage'), Mapping) else {}
        prompt_tokens = int(usage.get('prompt_tokens') or 0)
        completion_tokens = int(usage.get('completion_tokens') or 0)
        finish_reason = str(choice0.get('finish_reason') or ('tool_calls' if msg.get('tool_calls') else 'stop'))

        turn_rec = {
            'call_idx': call_idx,
            'messages': fwd_messages,
            'tools': tools,
            'target': copy.deepcopy(msg),
            'actor_role': 'student',
            'prompt_tokens': prompt_tokens,
            'completion_tokens': completion_tokens,
            'latency_ms': lat_ms,
            'truncated': finish_reason == 'length',
        }
        if choice0.get('logprobs') is not None:
            turn_rec['logprobs'] = copy.deepcopy(choice0['logprobs'])
        for extra_k in ('x_natlang_rl_capture', 'x_natlang_sampling_seed', 'prompt_logprobs'):
            if resp.get(extra_k) is not None:
                turn_rec[extra_k] = copy.deepcopy(resp[extra_k])
        if body.get('temperature') is not None:
            turn_rec['temperature'] = float(body['temperature'])
        if body.get('top_p') is not None:
            turn_rec['top_p'] = float(body['top_p'])
        if body.get('seed') is not None or is_fork_turn:
            turn_rec['seed'] = int(self.seed if is_fork_turn or body.get('seed') is None else body['seed'])
        if kb_injected:
            turn_rec['kb_lesson_injected'] = True
        if diverged:
            turn_rec['prefix_replay_fallback'] = True
        with self._lock:
            self.live_turns.append(turn_rec)
        return resp

    def start(self) -> int:
        proxy = self

        class _Handler(BaseHTTPRequestHandler):
            def log_message(self, fmt: str, *args: Any) -> None:
                return

            def _send_json(self, status: int, payload: Mapping[str, Any]) -> None:
                data = json.dumps(payload, ensure_ascii=False).encode('utf-8')
                try:
                    self.send_response(status)
                    self.send_header('Content-Type', 'application/json')
                    self.send_header('Content-Length', str(len(data)))
                    self.end_headers()
                    self.wfile.write(data)
                except (BrokenPipeError, ConnectionResetError):
                    return

            def _send_raw(self, status: int, content_type: str, data: bytes) -> None:
                try:
                    self.send_response(int(status))
                    self.send_header('Content-Type', content_type)
                    self.send_header('Content-Length', str(len(data)))
                    self.end_headers()
                    self.wfile.write(data)
                except (BrokenPipeError, ConnectionResetError):
                    return

            def do_GET(self) -> None:  # noqa: N802
                path = self.path.split('?')[0].rstrip('/')
                if path == '/health':
                    self._send_json(200, {'status': 'ok'})
                    return
                if path.endswith('/models'):
                    self._send_json(200, {
                        'object': 'list',
                        'data': [{'id': proxy.lfm_model_id, 'object': 'model'}],
                    })
                    return
                if _is_native_state_proxy_path(path):
                    status, ctype, payload = proxy._proxy_native_state_request('GET', self.path, self.headers, None)
                    self._send_raw(status, ctype, payload)
                    return
                self._send_json(404, {'error': {'message': f'Unknown GET path: {path}', 'type': 'not_found'}})

            def do_PUT(self) -> None:  # noqa: N802
                try:
                    length = int(self.headers.get('Content-Length') or '0')
                    raw = self.rfile.read(length) if length > 0 else b''
                    path = self.path.split('?')[0].rstrip('/')
                    if _is_native_state_proxy_path(path):
                        status, ctype, payload = proxy._proxy_native_state_request('PUT', self.path, self.headers, raw)
                        self._send_raw(status, ctype, payload)
                        return
                    self._send_json(404, {'error': {'message': f'Unknown PUT path: {path}', 'type': 'not_found'}})
                except (BrokenPipeError, ConnectionResetError):
                    return
                except TimeoutError as exc:
                    self._send_json(504, {'error': {'message': f'{type(exc).__name__}: {exc}', 'type': 'proxy_timeout'}})
                except Exception as exc:
                    self._send_json(500, {'error': {'message': f'{type(exc).__name__}: {exc}', 'type': 'proxy_error'}})

            def do_POST(self) -> None:  # noqa: N802
                try:
                    length = int(self.headers.get('Content-Length') or '0')
                    raw = self.rfile.read(length) if length > 0 else b'{}'
                    path = self.path.split('?')[0].rstrip('/')
                    if path.endswith('/natlang/score') or path.endswith('/neuralese/decide_many'):
                        body = json.loads(raw.decode('utf-8') or '{}')
                        resp = proxy._handle_decision_score(body)
                        self._send_json(200, resp)
                        return
                    if _is_native_state_proxy_path(path):
                        status, ctype, payload = proxy._proxy_native_state_request('POST', self.path, self.headers, raw)
                        self._send_raw(status, ctype, payload)
                        return
                    body = json.loads(raw.decode('utf-8') or '{}')
                    if path.endswith('/chat/completions'):
                        resp = proxy._handle_chat_completion(body)
                        self._send_json(200, resp)
                        return
                    self._send_json(404, {'error': {'message': f'Unknown POST path: {path}', 'type': 'not_found'}})
                except (BrokenPipeError, ConnectionResetError):
                    return
                except TimeoutError as exc:
                    self._send_json(504, {'error': {'message': f'{type(exc).__name__}: {exc}', 'type': 'proxy_timeout'}})
                except Exception as exc:
                    self._send_json(500, {'error': {'message': f'{type(exc).__name__}: {exc}', 'type': 'proxy_error'}})

        self._server = ThreadingHTTPServer(('127.0.0.1', 0), _Handler)
        self._server.daemon_threads = True
        self.port = int(self._server.server_address[1])
        self._thread = threading.Thread(target=self._server.serve_forever, daemon=True)
        self._thread.start()
        return self.port

    def stop(self) -> None:
        if self._server is not None:
            self._server.shutdown()
            self._server.server_close()
            self._server = None
        if self._thread is not None:
            self._thread.join(timeout=5.0)
            self._thread = None

    def __enter__(self) -> 'ForkReplayProxy':
        self.start()
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        self.stop()


def _is_executable_task_row(row: Any) -> bool:
    if not isinstance(row, Mapping):
        return False
    tid = str(row.get('id') or row.get('task_id') or '').strip()
    if not tid:
        return False
    return isinstance(row.get('semantics'), Mapping) or isinstance(row.get('program_ir'), Mapping)


def resolve_task_index(
    rollouts: Sequence[Mapping[str, Any]],
    *,
    extra_cases: Sequence[Mapping[str, Any]] = (),
    enrich_from_default_pools: bool = True,
) -> dict[str, dict[str, Any]]:
    """Resolve full executable Natlang task rows by ``task_id`` from ``extra_cases``, ``rollouts``, and ``grpo`` pools."""
    index: dict[str, dict[str, Any]] = {}
    for row in extra_cases:
        if _is_executable_task_row(row):
            tid = str(row.get('id') or row.get('task_id') or '').strip()
            rec = copy.deepcopy(dict(row))
            rec.setdefault('id', tid)
            index[tid] = rec

    missing: set[str] = set()
    for r in rollouts:
        tid = str(r.get('task_id') or r.get('id') or '').strip()
        if not tid or tid in index:
            continue
        embedded = r.get('task')
        if _is_executable_task_row(embedded):
            rec = copy.deepcopy(dict(embedded))
            rec.setdefault('id', tid)
            index[tid] = rec
        else:
            missing.add(tid)

    if enrich_from_default_pools and missing:
        for pool_row in _load_default_pool_cases_for_ids(missing):
            if _is_executable_task_row(pool_row):
                tid = str(pool_row.get('id') or pool_row.get('task_id') or '').strip()
                if tid and tid not in index:
                    rec = copy.deepcopy(dict(pool_row))
                    rec.setdefault('id', tid)
                    index[tid] = rec
    return index


def make_harness_arm_runner(
    *,
    lfm_endpoint: str | None = None,
    lfm_model_id: str = 'lfm3',
    inkling_endpoint: str | None = None,
    inkling_model_id: str | None = None,
    inkling_api_key: str | None = None,
    lfm_chat_fn: Callable[[Mapping[str, Any]], dict[str, Any]] | None = None,
    inkling_chat_fn: Callable[[Mapping[str, Any]], dict[str, Any]] | None = None,
    task_index: Mapping[str, Mapping[str, Any]] | None = None,
    extra_cases: Sequence[Mapping[str, Any]] = (),
    enrich_from_default_pools: bool = True,
    case_seconds: int = 600,
    max_model_requests: int = 40,
    max_turns: int | None = None,
    temperature: float = 0.2,
    top_p: float = 0.95,
    context_tokens: int = 60000,
    request_retries: int = 1,
    lfm_timeout_s: float = 120.0,
    inkling_timeout_s: float = 120.0,
    native_state_endpoint: str | None = None,
    native_state_timeout_s: float = 300.0,
    native_state_store: Mapping[str, bytes] | None = None,
    decision_score_endpoint: str | None = None,
    lfm_score_fn: Callable[[Mapping[str, Any]], dict[str, Any]] | None = None,
    enable_decision_replay: bool = True,
    allow_synthetic_decision_scores: bool = False,
    work_dir: str | Path | None = None,
    bonsai_script: str | Path | None = None,
    runtime_dir: str | Path | None = None,
) -> Callable[..., ArmOutcome]:
    """Build an oracle-backed counterfactual arm runner executing real Natlang episodes via ``run_bonsai_queue.py``.

    Resolves each fork's full executable task row (failing fast if missing — never silently emitting
    ``oracle_reward=0.0``), serves prefix replay + fork routing through ``ForkReplayProxy``, executes the episode
    with ``scripts/run_bonsai_queue.py``, and scores the real Natlang oracle via ``task_rollouts.score``.
    """
    if lfm_chat_fn is None and not lfm_endpoint:
        raise ValueError('make_harness_arm_runner requires lfm_endpoint or lfm_chat_fn')

    resolved_tasks: dict[str, dict[str, Any]] = {}
    if task_index:
        for tid, row in task_index.items():
            if _is_executable_task_row(row):
                rec = copy.deepcopy(dict(row))
                rec.setdefault('id', str(tid))
                resolved_tasks[str(tid)] = rec
    for row in extra_cases:
        if _is_executable_task_row(row):
            tid = str(row.get('id') or row.get('task_id') or '').strip()
            if tid and tid not in resolved_tasks:
                rec = copy.deepcopy(dict(row))
                rec.setdefault('id', tid)
                resolved_tasks[tid] = rec

    eff_bonsai = Path(bonsai_script) if bonsai_script is not None else (REPO / 'scripts' / 'run_bonsai_queue.py')
    eff_runtime = Path(runtime_dir) if runtime_dir is not None else (REPO / 'ts-host')
    eff_max_turns = int(max_model_requests if max_turns is None else max_turns)

    def _resolve_task_for_fork(fork: ForkPoint) -> dict[str, Any]:
        cached = resolved_tasks.get(fork.task_id)
        if cached is not None:
            return copy.deepcopy(cached)
        if _is_executable_task_row(fork.task):
            rec = copy.deepcopy(dict(fork.task or {}))
            rec.setdefault('id', fork.task_id)
            resolved_tasks[fork.task_id] = rec
            return copy.deepcopy(rec)
        if enrich_from_default_pools:
            for pool_row in _load_default_pool_cases_for_ids({fork.task_id}):
                if _is_executable_task_row(pool_row):
                    rec = copy.deepcopy(dict(pool_row))
                    rec.setdefault('id', fork.task_id)
                    resolved_tasks[fork.task_id] = rec
                    return copy.deepcopy(rec)
        raise ValueError(
            f'Cannot execute oracle-backed matched repair for task_id={fork.task_id!r}: '
            f'full executable task row (with "semantics" or "program_ir") not found in rollout["task"], '
            f'--cases, or grpo default pools. Pass --cases <tasks.jsonl> or explicitly opt out with '
            f'--allow-unscored-http-fallback.'
        )

    def _run_arm(
        fork: ForkPoint,
        *,
        seed: int,
        arm: str | None = None,
        kb_lesson: str | None = None,
        injected_repair_turn: Mapping[str, Any] | None = None,
    ) -> ArmOutcome:
        from natlang_neuralese.common.jsonio import read_jsonl
        from natlang_neuralese.rl import task_rollouts

        if arm is not None:
            arm_name = str(arm)
        elif injected_repair_turn is not None:
            arm_name = 'escalate_inkling'
        elif kb_lesson:
            arm_name = 'retrieve_kb'
        else:
            arm_name = 'continue_local'
        if arm_name not in ROUTING_OPTIONS:
            raise ValueError(f'Unknown arm {arm_name!r}; expected one of {ROUTING_OPTIONS}')

        task_row = _resolve_task_for_fork(fork)
        temp_ctx: tempfile.TemporaryDirectory[str] | None = None
        if work_dir is not None:
            slug = _sha256_text(f'{fork.task_id}:{fork.episode_key}:{fork.fork_turn_index}:{arm_name}:{seed}')[:12]
            arm_dir = Path(work_dir) / f'{arm_name}_{slug}'
            if arm_dir.exists():
                shutil.rmtree(arm_dir)
            arm_dir.mkdir(parents=True, exist_ok=True)
        else:
            temp_ctx = tempfile.TemporaryDirectory(prefix=f'matched-repair-{arm_name}-')
            arm_dir = Path(temp_ctx.name)

        try:
            chat_cfg_path = arm_dir / 'chat-config.json'
            chat_cfg_path.write_text(json.dumps({'top_p': float(top_p)}) + '\n', encoding='utf-8')

            subproc_timed_out = False
            returncode = -1
            jfile: Path | None = None
            with ForkReplayProxy(
                fork,
                arm=arm_name,
                seed=int(seed),
                lfm_endpoint=lfm_endpoint,
                lfm_model_id=lfm_model_id,
                inkling_endpoint=inkling_endpoint,
                inkling_model_id=inkling_model_id,
                inkling_api_key=inkling_api_key,
                lfm_chat_fn=lfm_chat_fn,
                inkling_chat_fn=inkling_chat_fn,
                kb_lesson=kb_lesson,
                injected_repair_turn=injected_repair_turn,
                lfm_timeout_s=lfm_timeout_s,
                inkling_timeout_s=inkling_timeout_s,
                native_state_endpoint=native_state_endpoint,
                native_state_timeout_s=native_state_timeout_s,
                native_state_store=native_state_store,
                decision_score_endpoint=decision_score_endpoint,
                lfm_score_fn=lfm_score_fn,
                enable_decision_replay=enable_decision_replay,
                allow_synthetic_decision_scores=allow_synthetic_decision_scores,
            ) as proxy:
                prepared_row: dict[str, Any] = task_row
                sem = prepared_row.get('semantics') if isinstance(prepared_row.get('semantics'), Mapping) else {}
                world = sem.get('world') if isinstance(sem.get('world'), Mapping) else None
                if isinstance(world, Mapping) and str(world.get('kind') or '').strip() == 'memetic':
                    from tinker_rl_loop import bind_memetic_task_row

                    prepared_row = bind_memetic_task_row(
                        prepared_row,
                        arm_dir,
                        endpoint=str(lfm_endpoint or proxy.base_url),
                        sampling_config=chat_cfg_path,
                        case_seconds=int(case_seconds),
                    )

                cases_path = arm_dir / 'cases.jsonl'
                cases_path.write_text(json.dumps(prepared_row, ensure_ascii=False) + '\n', encoding='utf-8')
                task_rollouts.prepare(SimpleNamespace(
                    cases=cases_path,
                    out=arm_dir,
                    rows=1,
                    offset=0,
                    group=2,
                    temperature=max(0.05, float(temperature)),
                    case_seconds=int(case_seconds),
                    max_model_requests=int(max_model_requests),
                    max_turns=eff_max_turns,
                    seed_base=int(seed),
                    root_mode='student',
                    match_seeds_from=None,
                    policy_checkpoint_sha256=None,
                ))

                entries = list(read_jsonl(arm_dir / 'queue.jsonl'))[:1]
                if not entries:
                    raise RuntimeError(f'task_rollouts.prepare emitted zero queue entries for task_id={fork.task_id!r}')
                entry = dict(entries[0])
                entry.update(
                    seed=int(seed),
                    temperature=float(temperature),
                    case_seconds=int(case_seconds),
                    max_model_requests=int(max_model_requests),
                    max_turns=eff_max_turns,
                    prompt_rendering='full',
                    context_tokens=int(context_tokens),
                    request_retries=int(request_retries),
                )
                (arm_dir / 'queue.jsonl').write_text(json.dumps(entry, sort_keys=True) + '\n', encoding='utf-8')
                qfile = arm_dir / f"{entry['key']}.queue.jsonl"
                jfile = arm_dir / f"{entry['key']}.journal.jsonl"
                lfile = arm_dir / f"{entry['key']}.log"
                qfile.write_text(json.dumps(entry, sort_keys=True) + '\n', encoding='utf-8')

                cmd = [
                    sys.executable,
                    str(eff_bonsai),
                    str(qfile),
                    str(jfile),
                    '--runtime', str(eff_runtime),
                    '--case-seconds', str(int(case_seconds)),
                    '--model-concurrency', '1',
                    '--server', proxy.base_url,
                    '--chat-completions-url', proxy.chat_completions_url,
                    '--model-id', str(lfm_model_id),
                    '--chat-request-config', str(chat_cfg_path),
                ]
                sub_env = {**os.environ, 'NATLANG_MEMETIC_PYTHON': sys.executable}
                t_wall_start = time.monotonic()
                try:
                    with lfile.open('w', encoding='utf-8') as log_fh:
                        proc = subprocess.run(
                            cmd,
                            cwd=str(REPO),
                            env=sub_env,
                            stdout=log_fh,
                            stderr=subprocess.STDOUT,
                            timeout=int(case_seconds) + 120,
                        )
                    returncode = int(proc.returncode)
                except subprocess.TimeoutExpired:
                    subproc_timed_out = True
                    returncode = -1
                wall_lat_ms = (time.monotonic() - t_wall_start) * 1000.0

            # Read proxy state under proxy._lock after proxy.stop() has drained handlers, sorted by call_idx.
            with proxy._lock:
                live_turns = sorted(
                    copy.deepcopy(proxy.live_turns),
                    key=lambda t: int(t.get('call_idx', 0)),
                )
                total_comp_tokens = sum(int(t.get('completion_tokens') or 0) for t in live_turns)
                total_prompt_tokens = sum(int(t.get('prompt_tokens') or 0) for t in live_turns)
                total_all_tokens = total_prompt_tokens + total_comp_tokens
                total_lat_ms = sum(float(t.get('latency_ms') or 0.0) for t in live_turns)
                end_to_end_lat_ms = max(total_lat_ms, wall_lat_ms)
                prefix_replayed_calls = len(proxy.prefix_replayed)
                decision_replayed_calls = len(proxy.decision_replays)
                decision_score_provenances = [
                    str(d['score_provenance']) for d in proxy.decision_replays if d.get('score_provenance')
                ]
                missing_decision_scores = bool(proxy.missing_decision_scores)
                native_state_access_count = len(proxy.native_state_accesses)
                missing_native_state_ids = list(proxy.missing_native_state_ids)
                prefix_mismatch = bool(proxy.prefix_replay_mismatch)
                prefix_diverged = bool(proxy._prefix_diverged)
                prefix_mismatches = copy.deepcopy(proxy.prefix_replay_mismatches)
                repair_turn = copy.deepcopy(proxy.repair_turn) if proxy.repair_turn is not None else None
                repair_rationale = str(proxy.repair_rationale or '')
                resolved_kb_lesson = proxy.kb_lesson

            if jfile is not None and jfile.exists():
                (arm_dir / 'journal.jsonl').write_text(jfile.read_text(encoding='utf-8'), encoding='utf-8')
            else:
                (arm_dir / 'journal.jsonl').write_text('', encoding='utf-8')

            task_rollouts.score(arm_dir, emit=None, neuralese_bonus=0.0, efficiency_weight=0.0)
            rewards_path = arm_dir / 'rewards.jsonl'
            rewards_rows = list(read_jsonl(rewards_path)) if rewards_path.exists() else []
            rec = rewards_rows[0] if rewards_rows else {}

            outcome = str(rec.get('outcome') or ('timeout' if subproc_timed_out else 'unresolved'))
            finish_status = str(rec.get('finish_status') or '')
            raw_binary = rec.get('reward')
            raw_graded = rec.get('graded_reward')
            timed_out = bool(
                subproc_timed_out
                or finish_status in ('timeout', 'no_observation_limit')
                or outcome in ('timeout', 'timed_out', 'budget_exhaustion', 'budget_exceeded')
            )
            has_numeric_reward = (
                (isinstance(raw_graded, (int, float)) and not isinstance(raw_graded, bool) and math.isfinite(float(raw_graded)))
                or (isinstance(raw_binary, (int, float)) and not isinstance(raw_binary, bool) and math.isfinite(float(raw_binary)))
            )
            infra_error = bool(
                (not subproc_timed_out and returncode != 0)
                or (not rewards_rows and not subproc_timed_out)
                or (not has_numeric_reward and not timed_out)
                or outcome in ('infrastructure_error', 'provider_error', 'unresolved')
            )
            if infra_error:
                outcome = 'infrastructure_error'
                passed = False
                oracle_reward = 0.0
            else:
                if outcome == 'memetic_scored' and 'memetic_success' in rec:
                    passed = bool(rec.get('memetic_success')) and not timed_out
                else:
                    passed = (outcome == 'task_success') and not timed_out

                if timed_out:
                    oracle_reward = 0.0
                elif passed and outcome == 'task_success':
                    oracle_reward = 1.0
                elif isinstance(raw_graded, (int, float)) and not isinstance(raw_graded, bool) and math.isfinite(float(raw_graded)):
                    oracle_reward = float(raw_graded)
                elif isinstance(raw_binary, (int, float)) and not isinstance(raw_binary, bool) and math.isfinite(float(raw_binary)):
                    oracle_reward = float(raw_binary)
                else:
                    oracle_reward = 0.0

            missing_inkling_repair = (arm_name == 'escalate_inkling') and (repair_turn is None)
            if missing_decision_scores:
                outcome = 'missing_decision_scores'
                passed = False
            elif prefix_mismatch or prefix_diverged:
                outcome = 'prefix_replay_mismatch'
                passed = False
            elif missing_inkling_repair and not infra_error:
                outcome = 'missing_repair_turn'
                passed = False

            arm_available = (
                not infra_error
                and not missing_decision_scores
                and not prefix_mismatch
                and not prefix_diverged
                and not missing_inkling_repair
                and any(t['call_idx'] == fork.fork_call_idx for t in live_turns)
            )

            meta: dict[str, Any] = {
                'prompt_tokens': total_prompt_tokens,
                'completion_tokens': total_comp_tokens,
                'total_tokens': total_all_tokens,
                'model_latency_ms': total_lat_ms,
                'wall_latency_ms': wall_lat_ms,
                'live_calls': len(live_turns),
                'prefix_replayed_calls': prefix_replayed_calls,
                'decision_replayed_calls': decision_replayed_calls,
                'decision_score_provenances': decision_score_provenances,
                'score_provenance': _summarize_score_provenance(decision_score_provenances),
                'missing_decision_scores': missing_decision_scores,
                'native_state_access_count': native_state_access_count,
                'missing_native_state_ids': missing_native_state_ids,
                'replay_mode': fork.replay_bucket,
                'prefix_replay_mismatch': prefix_mismatch or prefix_diverged,
                'prefix_replay_mismatches': prefix_mismatches,
                'infrastructure_error': infra_error,
                'returncode': returncode,
                'finish_status': finish_status,
                'binary_reward': raw_binary,
                'graded_reward': raw_graded,
            }
            if arm_name == 'escalate_inkling':
                ink_turns = [t for t in live_turns if t.get('actor_role') in ('teacher_repair', 'teacher')]
                stu_turns = [t for t in live_turns if t.get('actor_role') == 'student']
                meta['inkling_tokens'] = sum(int(t.get('completion_tokens') or 0) for t in ink_turns)
                meta['inkling_prompt_tokens'] = sum(int(t.get('prompt_tokens') or 0) for t in ink_turns)
                meta['inkling_latency_ms'] = sum(float(t.get('latency_ms') or 0.0) for t in ink_turns)
                meta['lfm_tail_tokens'] = sum(int(t.get('completion_tokens') or 0) for t in stu_turns)
                meta['lfm_tail_prompt_tokens'] = sum(int(t.get('prompt_tokens') or 0) for t in stu_turns)
                meta['lfm_tail_latency_ms'] = sum(float(t.get('latency_ms') or 0.0) for t in stu_turns)

            return ArmOutcome(
                arm=arm_name,
                oracle_reward=oracle_reward,
                passed=passed,
                tokens=total_all_tokens,
                latency_ms=end_to_end_lat_ms,
                timed_out=timed_out,
                available=arm_available,
                turns=live_turns,
                kb_lesson=resolved_kb_lesson,
                repair_turn=repair_turn,
                repair_rationale=repair_rationale,
                outcome=outcome,
                metadata=meta,
                prompt_tokens=total_prompt_tokens,
                completion_tokens=total_comp_tokens,
            )
        finally:
            if temp_ctx is not None:
                temp_ctx.cleanup()

    setattr(_run_arm, '_supports_decision_replay', bool(enable_decision_replay))
    setattr(_run_arm, '_supports_native_state_replay', bool(native_state_endpoint or native_state_store is not None))
    return _run_arm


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


def make_jsonl_kb_retriever(
    lesson_paths: Sequence[str | Path],
    *,
    excluded_ids: set[str] | frozenset[str] | None = None,
    held_manifest: str | Path | None = None,
    extra_cases: Sequence[Mapping[str, Any]] = (),
    enrich_from_default_pools: bool = True,
    unsafe_skip_held_check: bool = False,
) -> Callable[[ForkPoint], str | None]:
    """Load offline KB lessons JSONL, filter held-set leakage fail-closed, and return the best disjoint lesson."""
    raw_rows: list[dict[str, Any]] = []
    for p in lesson_paths:
        for row in _iter_jsonl(Path(p)):
            raw_rows.append(dict(row))

    excluded: set[str] = {str(x) for x in (excluded_ids or ()) if str(x)}
    if not unsafe_skip_held_check and (excluded_ids is None or held_manifest is not None):
        kept_rows, held_excluded = filter_held_rows(
            raw_rows,
            held_manifest=held_manifest,
            extra_cases=extra_cases,
            unsafe_skip_held_check=False,
            enrich_from_default_pools=enrich_from_default_pools,
        )
        excluded |= held_excluded
        admitted_rows = kept_rows
    else:
        admitted_rows = raw_rows

    lessons: list[dict[str, Any]] = []
    for row in admitted_rows:
        txt = str(row.get('kb_experience_text') or row.get('positive_lesson') or row.get('lesson') or row.get('text') or '').strip()
        if not txt:
            continue
        curr = row.get('curriculum') if isinstance(row.get('curriculum'), Mapping) else {}
        closure = {
            str(value) for value in (
                row.get('id'), row.get('task_id'), row.get('lesson_source_task_id'),
                curr.get('split_group'),
                *(row.get('source_groups') or ()), *(row.get('lesson_source_groups') or ()),
                *(row.get('source_ids') or ()), *(row.get('lesson_source_ids') or ()),
            ) if value
        }
        if excluded and (closure & excluded):
            continue
        lessons.append({
            'family': str(row.get('family') or ''),
            'scope': str(row.get('scope') or ''),
            'closure': closure,
            'text': txt,
        })

    def _retrieve(fork: ForkPoint) -> str | None:
        fork_groups = {fork.task_id, *fork.source_groups, *fork.source_ids}
        best: str | None = None
        for item in lessons:
            if item['closure'] & fork_groups:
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
    ap = argparse.ArgumentParser(description='Matched failure->repair counterfactual forking, 3-way routing, and backward-checkpoint curriculum pipeline.')
    ap.add_argument('--mode', choices=('matched-repair', 'backward-checkpoint'), default='matched-repair',
                    help='Pipeline mode: matched-repair (default) or backward-checkpoint curriculum')
    ap.add_argument('--failed-rollouts', nargs='*', type=Path, default=[],
                    help='Archived LFM3 failure rollouts (.jsonl or .jsonl.zst)')
    ap.add_argument('--rollouts', nargs='*', type=Path, default=[],
                    help='Archived passing or near-miss rollouts (.jsonl or .jsonl.zst; alias for --failed-rollouts in backward-checkpoint mode)')
    ap.add_argument('--backward-offsets', default='1,2,3',
                    help='Comma-separated backward turn offsets k (fork at max(0, N-k)) for --mode backward-checkpoint (default: 1,2,3)')
    ap.add_argument('--backward-advance-on-pass', action=argparse.BooleanOptionalAction, default=True,
                    help='In backward-checkpoint mode, advance to earlier offsets only when current offset meets --backward-advance-pass-rate (default: True)')
    ap.add_argument('--backward-group-size', type=int, default=4,
                    help='Number of continuations drawn per backward offset prefix (default: 4; 1 opts out to single-draw)')
    ap.add_argument('--backward-advance-pass-rate', type=float, default=0.5,
                    help='Minimum measured pass rate at offset k required to advance backward to k+1 (default: 0.5)')
    ap.add_argument('--allow-degraded-replay', action='store_true', default=False,
                    help='Opt-out: allow rollouts requiring native-state or decision-scoring replay under text-only ForkReplayProxy')
    ap.add_argument('--native-state-endpoint', default=None,
                    help='Upstream native-state server root URL (e.g. llama-server / native engine) enabling exact native-state prefix replay & /v1/neuralese/native-states/* proxying')
    ap.add_argument('--decision-replay', action=argparse.BooleanOptionalAction, default=True,
                    help='Enable exact decision-scoring prefix replay in ForkReplayProxy (default: on; --no-decision-replay opts out)')
    ap.add_argument('--allow-synthetic-decision-scores', action='store_true', default=False,
                    help='Opt-in: synthesize [0.0, -20.0] log_probs for label-only archived decision turns missing scores '
                         '(default: fail closed into skipped_missing_decision_scores; marks score_provenance=synthetic_label_only)')
    ap.add_argument('--include-repair-action-in-self-lesson', action='store_true', default=False,
                    help='Opt-out: include verbatim Verified repair action inside self-row kb_experience_text '
                         '(default: off to prevent self-row target leakage; cross-document transfer rows always include donor actions)')
    ap.add_argument('--divergence-boost', type=float, default=4.0,
                    help='Token loss-weight boost applied to action-flipping divergence tokens in contrastive KB rows (default: 4.0; 1.0 opts out)')
    ap.add_argument('--clamp-routing-savings', action='store_true', default=False,
                    help='Opt-out: clamp negative token/latency savings to 0 in choose_routing_target (legacy behavior)')
    ap.add_argument('--out', type=Path, required=True, help='Output directory for artifacts + summary.json')
    ap.add_argument('--cases', nargs='*', type=Path, default=[],
                    help='Case JSONL files for full task-row resolution & held-closure metadata enrichment')
    ap.add_argument('--held-manifest', type=Path, default=None,
                    help='Held-eval manifest.json (defaults to canonical held-v3 exclusion set)')
    ap.add_argument('--no-default-pools', action='store_true', default=False,
                    help='Opt-out of enriching task metadata & task rows from grpo default pools')
    ap.add_argument('--unsafe-skip-held-check', action='store_true', default=False,
                    help='Opt-out for isolated offline tests without a local held manifest')
    ap.add_argument('--lfm-endpoint', default=None, help='Local LFM3 OpenAI-compatible endpoint for Arms 0/1/2 tail')
    ap.add_argument('--lfm-model-id', default='lfm3', help='Model ID for LFM3 endpoint')
    ap.add_argument('--inkling-endpoint', default=None, help='Inkling OpenAI-compatible endpoint for Arm 2 repair turn')
    ap.add_argument('--inkling-model-id', default='thinkingmachines/Inkling-2-Mini:peft:65536:free')
    ap.add_argument('--inkling-api-key-env', default='TINKER_API_KEY')
    ap.add_argument('--inkling-tinker-sampler', default=None,
                    help='Tinker sampler path (e.g. tinker://.../sampler_weights/rl-step-000200) for direct Arm 2 sampling')
    ap.add_argument('--key-file', type=Path, default=None,
                    help='Tinker API key file for --inkling-tinker-sampler (or fallback API key)')
    ap.add_argument('--inkling-base-model', default='thinkingmachines/Inkling-2-Mini:peft:65536:free',
                    help='Base model hint for tml_renderers when sampling via --inkling-tinker-sampler')
    ap.add_argument('--kb-lessons', nargs='*', type=Path, default=[],
                    help='Optional JSONL KB lessons file(s) enabling Arm 1 (retrieve_kb)')
    ap.add_argument('--case-seconds', type=int, default=600,
                    help='Per-arm wall-clock budget passed to scripts/run_bonsai_queue.py')
    ap.add_argument('--max-model-requests', type=int, default=40,
                    help='Per-arm model-call budget written into the single-task Natlang queue')
    ap.add_argument('--max-turns', type=int, default=40,
                    help='Per-arm turn ceiling written into the single-task Natlang queue')
    ap.add_argument('--temperature', type=float, default=0.2, help='Sampling temperature for counterfactual arms')
    ap.add_argument('--top-p', type=float, default=0.95, help='Sampling top_p written to chat-config.json')
    ap.add_argument('--max-tokens', type=int, default=2048, help='Default max_tokens for Inkling/fallback calls')
    ap.add_argument('--lfm-timeout-s', type=float, default=120.0, help='HTTP timeout (seconds) for LFM3 calls')
    ap.add_argument('--inkling-timeout-s', type=float, default=120.0, help='Timeout (seconds) for Inkling repair calls')
    ap.add_argument('--work-dir', type=Path, default=None,
                    help='Optional directory to retain per-arm harness working directories (default: temp dir)')
    ap.add_argument('--allow-unscored-http-fallback', action='store_true', default=False,
                    help='Explicit opt-out for quick offline HTTP smoke checks (skips real Natlang oracle execution)')
    ap.add_argument('--lambda-tok', type=float, default=1e-4, help='Token cost penalty weight for 3-way routing utility')
    ap.add_argument('--lambda-lat', type=float, default=1e-5, help='Latency (ms) cost penalty weight for 3-way routing utility')
    ap.add_argument('--seed', type=int, default=42)
    ap.add_argument('--dev-site-percent', type=int, default=10)
    ap.add_argument('--limit', type=int, default=0, help='Maximum number of fork points / trajectories to evaluate (0 = all)')
    ap.add_argument('--teacher-label', default='tinker:Inkling-2-Mini')
    ns = ap.parse_args(argv)
    if not ns.failed_rollouts and not ns.rollouts:
        ap.error('one of --failed-rollouts or --rollouts is required')
    return ns


def main(argv: Sequence[str] | None = None) -> int:
    args = parse_args(argv)
    input_rollouts: list[dict[str, Any]] = []
    for p in (*args.failed_rollouts, *args.rollouts):
        input_rollouts.extend(_iter_jsonl(p))
    extra_cases: list[dict[str, Any]] = []
    for p in args.cases:
        for r in _iter_jsonl(p):
            extra_cases.append(r['task'] if isinstance(r.get('task'), dict) else r)

    if args.mode == 'backward-checkpoint':
        if not args.lfm_endpoint:
            raise SystemExit(
                'CLI backward-checkpoint mode requires --lfm-endpoint '
                '(or invoke run_backward_checkpoint_pipeline() with custom/oracle runners in Python)'
            )
        offsets = parse_backward_offsets(args.backward_offsets)
        if not args.allow_unscored_http_fallback:
            task_index = resolve_task_index(
                input_rollouts,
                extra_cases=extra_cases,
                enrich_from_default_pools=not bool(args.no_default_pools),
            )
            arm_runner = make_harness_arm_runner(
                lfm_endpoint=args.lfm_endpoint,
                lfm_model_id=str(args.lfm_model_id),
                task_index=task_index,
                extra_cases=extra_cases,
                enrich_from_default_pools=not bool(args.no_default_pools),
                case_seconds=int(args.case_seconds),
                max_model_requests=int(args.max_model_requests),
                max_turns=int(args.max_turns),
                temperature=float(args.temperature),
                top_p=float(args.top_p),
                lfm_timeout_s=float(args.lfm_timeout_s),
                native_state_endpoint=args.native_state_endpoint,
                enable_decision_replay=bool(args.decision_replay),
                allow_synthetic_decision_scores=bool(args.allow_synthetic_decision_scores),
                work_dir=args.work_dir,
            )
        else:
            lfm_url = _normalize_chat_url(args.lfm_endpoint)

            def arm_runner(
                fork: ForkPoint,
                *,
                seed: int,
                kb_lesson: str | None = None,
                injected_repair_turn: Mapping[str, Any] | None = None,
            ) -> ArmOutcome:
                msgs = [dict(m) for m in fork.fork_messages]
                t0 = time.monotonic()
                payload: dict[str, Any] = {
                    'model': str(args.lfm_model_id),
                    'messages': msgs,
                    'temperature': float(args.temperature),
                    'max_tokens': int(args.max_tokens),
                    'seed': int(seed),
                    'stream': False,
                }
                if fork.fork_tools:
                    payload['tools'] = [dict(tc) for tc in fork.fork_tools]
                resp = _http_post_json(lfm_url, payload, timeout_s=float(args.lfm_timeout_s))
                lat_ms = (time.monotonic() - t0) * 1000.0
                choice0 = (resp.get('choices') or [{}])[0]
                msg = dict(choice0.get('message') or {'role': 'assistant', 'content': ''})
                usage = resp.get('usage') if isinstance(resp.get('usage'), Mapping) else {}
                p_toks = int(usage.get('prompt_tokens') or 0)
                c_toks = int(usage.get('completion_tokens') or 0)
                return ArmOutcome(
                    arm='continue_local',
                    oracle_reward=0.0,
                    passed=False,
                    tokens=p_toks + c_toks,
                    latency_ms=lat_ms,
                    timed_out=choice0.get('finish_reason') == 'length',
                    turns=[{
                        'messages': msgs,
                        'tools': fork.fork_tools,
                        'target': msg,
                        'actor_role': 'student',
                        'prompt_tokens': p_toks,
                        'completion_tokens': c_toks,
                    }],
                    outcome='unscored_http_completion',
                    prompt_tokens=p_toks,
                    completion_tokens=c_toks,
                )

        summary = run_backward_checkpoint_pipeline(
            input_rollouts,
            args.out,
            local_runner=arm_runner,
            offsets=offsets,
            advance_on_pass=bool(args.backward_advance_on_pass),
            group_size=int(args.backward_group_size),
            advance_pass_rate=float(args.backward_advance_pass_rate),
            held_manifest=args.held_manifest,
            extra_cases=extra_cases,
            enrich_from_default_pools=not bool(args.no_default_pools),
            unsafe_skip_held_check=bool(args.unsafe_skip_held_check),
            allow_degraded_replay=bool(args.allow_degraded_replay),
            allow_synthetic_decision_scores=bool(args.allow_synthetic_decision_scores),
            native_state_endpoint=args.native_state_endpoint,
            base_seed=int(args.seed),
            limit=int(args.limit),
            student_label=f'lfm3:{args.lfm_model_id}',
        )
        print(json.dumps(summary, indent=2, sort_keys=True))
        return 0

    failed_rollouts = input_rollouts
    has_inkling = bool(args.inkling_endpoint or args.inkling_tinker_sampler)
    if not args.lfm_endpoint or not has_inkling:
        raise SystemExit(
            'CLI live execution requires --lfm-endpoint and either --inkling-endpoint or --inkling-tinker-sampler '
            '(or invoke run_matched_repair_pipeline() with custom/oracle runners in Python)'
        )

    kb_ret = make_jsonl_kb_retriever(
        args.kb_lessons,
        held_manifest=args.held_manifest,
        extra_cases=extra_cases,
        enrich_from_default_pools=not bool(args.no_default_pools),
        unsafe_skip_held_check=bool(args.unsafe_skip_held_check),
    ) if args.kb_lessons else None
    inkling_api_key = os.environ.get(str(args.inkling_api_key_env))
    if not inkling_api_key and args.key_file is not None and not args.inkling_tinker_sampler:
        from score_decision_teacher import load_tinker_api_key

        inkling_api_key = load_tinker_api_key(args.key_file)

    inkling_chat_fn: Callable[[Mapping[str, Any]], dict[str, Any]] | None = None
    if args.inkling_tinker_sampler:
        inkling_chat_fn = make_tinker_inkling_chat_fn(
            args.inkling_tinker_sampler,
            key_file=args.key_file,
            base_model=str(args.inkling_base_model),
            default_temperature=float(args.temperature),
            default_top_p=float(args.top_p),
            default_max_tokens=int(args.max_tokens),
            sample_timeout_s=float(args.inkling_timeout_s),
        )

    if not args.allow_unscored_http_fallback:
        task_index = resolve_task_index(
            failed_rollouts,
            extra_cases=extra_cases,
            enrich_from_default_pools=not bool(args.no_default_pools),
        )
        arm_runner = make_harness_arm_runner(
            lfm_endpoint=args.lfm_endpoint,
            lfm_model_id=str(args.lfm_model_id),
            inkling_endpoint=None if inkling_chat_fn is not None else args.inkling_endpoint,
            inkling_model_id=str(args.inkling_tinker_sampler or args.inkling_model_id),
            inkling_api_key=inkling_api_key,
            inkling_chat_fn=inkling_chat_fn,
            task_index=task_index,
            extra_cases=extra_cases,
            enrich_from_default_pools=not bool(args.no_default_pools),
            case_seconds=int(args.case_seconds),
            max_model_requests=int(args.max_model_requests),
            max_turns=int(args.max_turns),
            temperature=float(args.temperature),
            top_p=float(args.top_p),
            lfm_timeout_s=float(args.lfm_timeout_s),
            inkling_timeout_s=float(args.inkling_timeout_s),
            native_state_endpoint=args.native_state_endpoint,
            enable_decision_replay=bool(args.decision_replay),
            allow_synthetic_decision_scores=bool(args.allow_synthetic_decision_scores),
            work_dir=args.work_dir,
        )
        summary = run_matched_repair_pipeline(
            failed_rollouts,
            args.out,
            local_runner=arm_runner,
            escalate_arm_runner=lambda fork, *, seed: arm_runner(fork, seed=seed, arm='escalate_inkling'),
            kb_retriever=kb_ret,
            held_manifest=args.held_manifest,
            extra_cases=extra_cases,
            enrich_from_default_pools=not bool(args.no_default_pools),
            unsafe_skip_held_check=bool(args.unsafe_skip_held_check),
            base_seed=int(args.seed),
            lambda_tok=float(args.lambda_tok),
            lambda_lat=float(args.lambda_lat),
            clamp_savings=bool(args.clamp_routing_savings),
            allow_degraded_replay=bool(args.allow_degraded_replay),
            allow_synthetic_decision_scores=bool(args.allow_synthetic_decision_scores),
            include_repair_action_in_self_lesson=bool(args.include_repair_action_in_self_lesson),
            native_state_endpoint=args.native_state_endpoint,
            divergence_boost=float(args.divergence_boost),
            dev_site_percent=int(args.dev_site_percent),
            limit=int(args.limit),
            teacher_label=str(args.teacher_label),
        )
        print(json.dumps(summary, indent=2, sort_keys=True))
        return 0

    # Explicit opt-out (--allow-unscored-http-fallback): single-turn offline HTTP smoke check only.
    lfm_url = _normalize_chat_url(args.lfm_endpoint)

    def _oai_local_runner(
        fork: ForkPoint,
        *,
        seed: int,
        kb_lesson: str | None = None,
        injected_repair_turn: Mapping[str, Any] | None = None,
    ) -> ArmOutcome:
        msgs = _inject_kb_lesson_into_messages(fork.fork_messages, kb_lesson) if kb_lesson else [dict(m) for m in fork.fork_messages]
        if injected_repair_turn is not None:
            msgs.append(dict(injected_repair_turn.get('target') or {'role': 'assistant', 'content': ''}))
            msgs.append({'role': 'user', 'content': 'Continue from this repair turn and finish the task.'})
        t0 = time.monotonic()
        payload: dict[str, Any] = {
            'model': str(args.lfm_model_id),
            'messages': msgs,
            'temperature': float(args.temperature),
            'max_tokens': int(args.max_tokens),
            'seed': int(seed),
            'stream': False,
        }
        if fork.fork_tools:
            payload['tools'] = [dict(tc) for tc in fork.fork_tools]
        resp = _http_post_json(lfm_url, payload, timeout_s=float(args.lfm_timeout_s))
        lat_ms = (time.monotonic() - t0) * 1000.0
        choice0 = (resp.get('choices') or [{}])[0]
        msg = dict(choice0.get('message') or {'role': 'assistant', 'content': ''})
        usage = resp.get('usage') if isinstance(resp.get('usage'), Mapping) else {}
        p_toks = int(usage.get('prompt_tokens') or 0)
        c_toks = int(usage.get('completion_tokens') or 0)
        return ArmOutcome(
            arm='continue_local',
            oracle_reward=0.0,
            passed=False,
            tokens=p_toks + c_toks,
            latency_ms=lat_ms,
            timed_out=choice0.get('finish_reason') == 'length',
            turns=[{
                'messages': msgs,
                'tools': fork.fork_tools,
                'target': msg,
                'actor_role': 'student',
                'prompt_tokens': p_toks,
                'completion_tokens': c_toks,
            }],
            outcome='unscored_http_completion',
            prompt_tokens=p_toks,
            completion_tokens=c_toks,
        )

    if inkling_chat_fn is not None:
        def _tinker_inkling_runner(fork: ForkPoint, *, seed: int) -> dict[str, Any]:
            t0 = time.monotonic()
            payload: dict[str, Any] = {
                'model': str(args.inkling_tinker_sampler or args.inkling_model_id),
                'messages': [dict(m) for m in fork.fork_messages],
                'temperature': float(args.temperature),
                'max_tokens': int(args.max_tokens),
                'seed': int(seed),
                'stream': False,
            }
            if fork.fork_tools:
                payload['tools'] = [dict(tc) for tc in fork.fork_tools]
            resp = inkling_chat_fn(payload)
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
        inkling_runner: Callable[..., dict[str, Any]] = _tinker_inkling_runner
    else:
        inkling_runner = make_oai_inkling_repair_runner(
            args.inkling_endpoint,
            args.inkling_model_id,
            api_key=inkling_api_key,
            temperature=float(args.temperature),
            max_tokens=int(args.max_tokens),
            timeout_s=float(args.inkling_timeout_s),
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
        clamp_savings=bool(args.clamp_routing_savings),
        allow_degraded_replay=bool(args.allow_degraded_replay),
        allow_synthetic_decision_scores=bool(args.allow_synthetic_decision_scores),
        include_repair_action_in_self_lesson=bool(args.include_repair_action_in_self_lesson),
        divergence_boost=float(args.divergence_boost),
        dev_site_percent=int(args.dev_site_percent),
        limit=int(args.limit),
        teacher_label=str(args.teacher_label),
    )
    print(json.dumps(summary, indent=2, sort_keys=True))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
