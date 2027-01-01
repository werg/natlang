#!/usr/bin/env python3
"""Trace audit CLI and masked training helpers for segmented distillation.

The CLI trains on Tinker unless --dry-run-audit is supplied.

Implements ``plans/AI_AS_FUNCTION_COEVOLUTION_PLAN.md`` §5:
  1. **History & repair-turn hygiene (``extract_segments_from_trajectory``):**
     Splits verified winning multi-turn trajectories (including repaired episodes) into independent
     single-turn segments ``(h_t, a_t*)``. Strips frontier ``<think>`` / ``reasoning_content`` from
     ``h_t`` so training conditions strictly on observable history, preserves failed edits and
     diagnostics inside ``h_t``, and masks out earlier broken edit turns from the supervised
     action-NLL target so the controller learns how to *recover* rather than how to break syntax.
  2. **On-policy thought sampling & dense teacher-likelihood reward (E-step):**
     Accepts ``K = 4..8`` on-policy thoughts ``r_t^(k)`` from Inkling-2-Mini given ``h_t`` and scores
     each thought by Inkling's mean per-token log-likelihood of generating the fixed teacher action
     ``a_t*`` immediately after ``r_t^(k)`` via Tinker ``compute_logprobs``, minus excess-length and
     n-gram anti-echo overlap penalties.
  3. **Automatic leverage filtering:**
     Drops trivial actions (``|a_t*| < min_action_tokens``) and low-sensitivity groups where
     ``max_k R_k - min_k R_k < min_spread``.
  4. **Exact Two-Pass Masked Tinker M-step:**
     - Pass 1 (``loss_fn="gspo"``): group-normalized advantages with nonzero loss weights ONLY on
       ``<think>`` tokens (``0.0`` on ``h_t`` and ``a_t*``).
     - Pass 2 (``loss_fn="cross_entropy"``): masked supervised NLL ONLY on ``a_t*`` tokens (``0.0``
       on ``h_t`` and ``<think>``), conditioned on top-1/top-2 highest-reward sampled thoughts,
       scaled by ``w_act`` (``0.25..0.5``), before a single ``optim_step``.
"""
from __future__ import annotations

import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
import glob as _glob
import gzip
import hashlib
import json
import math
from pathlib import Path
import random
import re
import secrets
import sys
import threading
from typing import Any, Mapping, Sequence


DEFAULT_MAX_PROMPT_TOKENS = 48000
DEFAULT_CE_FALLBACK_MAX_LOGPROB = -0.10
DEFAULT_MAX_EASY_ACTION_LOGPROB = -0.12
DEFAULT_RESAMPLE_LOW_SPREAD_K = 4
DEFAULT_RESAMPLE_TEMPERATURE = 1.05
DEFAULT_TRUNCATION_PENALTY = 0.50


@dataclass(frozen=True)
class ScoredThought:
    thought_tokens: tuple[int, ...]
    thought_logprobs: tuple[float, ...]
    thought_text: str
    mean_action_logprob: float
    echo_overlap: float
    excess_len_penalty: float
    reward: float
    is_truncated: bool = False


HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
for _p in (str(REPO / 'training' / 'neuralese'), str(REPO), str(HERE)):
    if _p not in sys.path:
        sys.path.insert(0, _p)


_THINK_TAG_RE = re.compile(r'<think>.*?(?:</think>|$)', re.DOTALL | re.IGNORECASE)
_PRIV_HINDSIGHT_RE = re.compile(
    r'<\|natlang_privileged_hindsight\|>.*?</\|natlang_privileged_hindsight\|>\s*',
    re.DOTALL,
)
_COLL_STEERING_RE = re.compile(
    r'<\|natlang_collection_steering\|>.*?</\|natlang_collection_steering\|>\s*',
    re.DOTALL,
)
_BROKEN_TURN_PATTERNS = (
    'syntax error',
    'syntaxerror',
    'type error',
    'typeerror',
    'compile-error',
    '"ok": false',
    '"ok":false',
    'no-such-path',
    'rejected',
    'traceback (most recent call last)',
    'assertionerror',
    'importerror',
    'modulenotfounderror',
    'nameerror',
    'attributeerror',
    'valueerror',
    'keyerror',
    'command failed',
    'exit_code": 1',
    'exit_code":1',
    'exitcode": 1',
    'exitcode":1',
    'exit status 1',
    'exit code 1',
    'verifier_failed',
)


@dataclass(frozen=True)
class SegmentedTurn:
    """One sanitized training segment ``(h_t, a_t*)`` extracted from a winning multi-turn trace."""

    episode_id: str
    workflow_id: str
    turn_index: int
    history_messages: tuple[dict[str, Any], ...]
    tools: tuple[dict[str, Any], ...]
    teacher_action: dict[str, Any]
    include_action_nll: bool
    is_repair_turn: bool
    episode_val_score: float
    teacher_demonstration: bool = False
    student_failed_prior: bool = False


def strip_reasoning_from_message(msg: Mapping[str, Any]) -> dict[str, Any]:
    """Strip frontier reasoning/think blocks and privileged/collection-steering tags so ``h_t`` is clean."""
    out = dict(msg)
    content = out.get('content')
    if isinstance(content, str):
        if '<|natlang_privileged_hindsight|>' in content:
            content = _PRIV_HINDSIGHT_RE.sub('', content).strip()
        if '<|natlang_collection_steering|>' in content:
            content = _COLL_STEERING_RE.sub('', content).strip()
        out['content'] = content
    elif isinstance(content, list):
        cleaned_blocks = []
        for block in content:
            if isinstance(block, Mapping) and isinstance(block.get('text'), str):
                txt = block['text']
                if '<|natlang_privileged_hindsight|>' in txt:
                    txt = _PRIV_HINDSIGHT_RE.sub('', txt).strip()
                if '<|natlang_collection_steering|>' in txt:
                    txt = _COLL_STEERING_RE.sub('', txt).strip()
                cleaned_blocks.append({**block, 'text': txt})
            else:
                cleaned_blocks.append(block)
        out['content'] = cleaned_blocks
    if out.get('role') != 'assistant':
        return out
    out.pop('broken_edit_turn', None)
    out.pop('reasoning_content', None)
    out.pop('reasoning', None)
    out.pop('thinking', None)
    content = out.get('content')
    if isinstance(content, list):
        out['content'] = [
            {**block, 'text': _THINK_TAG_RE.sub('', block['text'])}
            if isinstance(block, Mapping) and isinstance(block.get('text'), str) else block
            for block in content
            if not isinstance(block, Mapping) or block.get('type') not in ('thinking', 'reasoning', 'redacted_thinking')
        ]
    if isinstance(content, str):
        cleaned = _THINK_TAG_RE.sub('', content)
        out['content'] = cleaned if cleaned else (None if out.get('tool_calls') else '')
    return out


def _turn_triggered_syntax_or_check_error(tool_results_after_turn: Sequence[Mapping[str, Any]]) -> bool:
    for msg in tool_results_after_turn:
        text = str(msg.get('content') or '').lower()
        try:
            result = json.loads(text)
        except ValueError:
            result = None
        if isinstance(result, dict):
            if isinstance(result.get('ok'), bool) and not result['ok']:
                return True
            for ec_key in ('exit_code', 'exitcode', 'returncode', 'status_code'):
                ec = result.get(ec_key)
                if isinstance(ec, int) and ec != 0:
                    return True
            if isinstance(result.get('ok'), bool) and result['ok'] and not any(
                pat in text for pat in ('traceback (most recent call last)', 'assertionerror', 'syntaxerror')
            ):
                continue
        if re.search(r'\bts[0-9]{4}\b', text) or any(pat in text for pat in _BROKEN_TURN_PATTERNS):
            return True
    return False


def _episode_is_held_or_non_train(
    episode: Mapping[str, Any],
    excluded: frozenset[str] = frozenset(),
) -> bool:
    """Fail-closed guard blocking non-train splits (``split`` / ``custody_split``) and held-v2/v3/v4 task/source IDs."""
    for split_key in ('split', 'custody_split'):
        split_val = episode.get(split_key)
        if split_val is not None and str(split_val).strip().lower() not in ('', 'train', 'student_train'):
            return True
    if not excluded:
        return False
    for key in ('task_id', 'taskId', 'id', 'episode_id', 'rollout_id', 'row_id', 'workflow_id', 'source_group', 'sourceGroup', 'group'):
        val = episode.get(key)
        if val is not None and str(val) in excluded:
            return True
    for list_key in ('source_groups', 'sourceGroups', 'source_ids', 'sourceIds', 'task_ids', 'taskIds'):
        vals = episode.get(list_key)
        if isinstance(vals, (list, tuple, set)) and any(str(v) in excluded for v in vals if v):
            return True
    return False


def extract_segments_from_trajectory(
    episode: Mapping[str, Any],
    *,
    min_val_score: float = 0.0,
    excluded: frozenset[str] = frozenset(),
    max_episode_turns: int = 0,
) -> list[SegmentedTurn]:
    """Split a verified winning trajectory into sanitized ``(h_t, a_t*)`` segments with repair hygiene.

    - Enforces fail-closed train-split and held-out exclusion filtering.
    - Supports ``natlang.rollout/1``, ``natlang.opsd-evolve-twin/1`` (strictly ``answers_withheld=True``
      and ``verified=True`` retry turns only; never ``student_turns``), and raw OpenAI message logs.
    - Strips frontier reasoning, privileged hindsight, and collection-steering tags from all messages in ``h_t``.
    - Optionally filters bloated context-rot episodes exceeding ``max_episode_turns`` (> 0).
    - Keeps failed edits and diagnostics in ``h_t`` as context for subsequent turns.
    - Marks broken edit turns (whose immediate tool output reports a compile/edit rejection)
      with ``include_action_nll=False`` while marking subsequent recovery turns ``is_repair_turn=True``.
    """
    if _episode_is_held_or_non_train(episode, excluded):
        return []
    schema = str(episode.get('schema') or '')
    if schema == 'natlang.opsd-evolve-twin/1':
        if episode.get('answers_withheld') is not True:
            return []
        raw_retry = [
            t for t in (episode.get('verified_retry_turns') or ())
            if isinstance(t, Mapping) and t.get('verified') is True
        ]
        if not raw_retry:
            return []
        if int(max_episode_turns) > 0 and len(raw_retry) > int(max_episode_turns):
            return []
        ep_id = str(episode.get('verified_retry_attempt_id') or episode.get('task_id') or 'opsd_retry')
        wf_id = str(episode.get('task_id') or episode.get('source_group') or 'workflow')
        segments: list[SegmentedTurn] = []
        repair = False
        for index, turn in enumerate(raw_retry):
            if turn.get('truncated'):
                continue
            target = turn.get('target')
            if not isinstance(target, Mapping):
                continue
            msgs = [
                m for m in (turn.get('prompt') or turn.get('messages') or ())
                if isinstance(m, Mapping) and m.get('collection_steering') is not True
            ]
            ids = {c['id'] for c in target.get('tool_calls') or () if isinstance(c, Mapping) and c.get('id')}
            nxt_msgs = (raw_retry[index + 1].get('prompt') or raw_retry[index + 1].get('messages') or ()) if index + 1 < len(raw_retry) else ()
            replies = [
                m for m in nxt_msgs
                if isinstance(m, Mapping) and m.get('role') == 'tool' and m.get('tool_call_id') in ids
            ]
            broken = bool(target.get('broken_edit_turn') or _turn_triggered_syntax_or_check_error(replies))
            segments.append(SegmentedTurn(
                episode_id=ep_id,
                workflow_id=wf_id,
                turn_index=index,
                history_messages=tuple(strip_reasoning_from_message(m) for m in msgs),
                tools=tuple(dict(t) for t in (turn.get('tools') or ()) if isinstance(t, Mapping)),
                teacher_action=strip_reasoning_from_message(target),
                include_action_nll=not broken,
                is_repair_turn=bool((repair or index == len(raw_retry) - 1) and not broken),
                episode_val_score=1.0,
            ))
            repair = broken
        return segments

    if schema == 'natlang.train.executor/v1':
        if episode.get('passed') is not True or episode.get('criticalFailure') is True:
            return []
        raw_score = episode.get('reward', 1.0)
        val_score = float(raw_score) if raw_score is not None else 1.0
        if not math.isfinite(val_score) or val_score < float(min_val_score):
            return []
        traj = [t for t in (episode.get('trajectory') or ()) if isinstance(t, Mapping)]
        if not traj:
            return []
        if int(max_episode_turns) > 0 and len(traj) > int(max_episode_turns):
            return []
        ep_id = str(episode.get('attemptId') or episode.get('taskId') or 'evolve_exec')
        wf_id = str(episode.get('taskFamily') or episode.get('taskId') or episode.get('domain') or 'evolve')
        is_repaired_retry = bool(int(episode.get('attemptIndex') or 0) >= 1 or episode.get('pairedWithAttemptId'))
        is_teacher_demo = bool(episode.get('teacherDemonstration') or episode.get('strongerModelAssisted'))
        segments = []
        repair = False
        for index, turn in enumerate(traj):
            if turn.get('truncated'):
                continue
            target = turn.get('target') or turn.get('assistant') or turn.get('response')
            if not isinstance(target, Mapping):
                continue
            msgs = [
                m for m in (turn.get('messages') or turn.get('prompt') or ())
                if isinstance(m, Mapping) and m.get('collection_steering') is not True
            ]
            ids = {c['id'] for c in (target.get('tool_calls') or ()) if isinstance(c, Mapping) and c.get('id')}
            nxt_msgs = (traj[index + 1].get('messages') or traj[index + 1].get('prompt') or ()) if index + 1 < len(traj) else ()
            replies = [
                m for m in nxt_msgs
                if isinstance(m, Mapping) and m.get('role') == 'tool' and (not ids or m.get('tool_call_id') in ids)
            ]
            broken = bool(target.get('broken_edit_turn') or _turn_triggered_syntax_or_check_error(replies))
            segments.append(SegmentedTurn(
                episode_id=ep_id,
                workflow_id=wf_id,
                turn_index=index,
                history_messages=tuple(strip_reasoning_from_message(m) for m in msgs),
                tools=tuple(dict(t) for t in (turn.get('tools') or ()) if isinstance(t, Mapping)),
                teacher_action=strip_reasoning_from_message(target),
                include_action_nll=not broken,
                is_repair_turn=bool((repair or is_repaired_retry) and not broken),
                episode_val_score=val_score,
                teacher_demonstration=is_teacher_demo,
                student_failed_prior=is_repaired_retry,
            ))
            repair = broken
        return segments

    recorded = schema == 'natlang.rollout/1'
    if episode.get('timed_out') or episode.get('passed') is False or (recorded and episode.get('passed') is not True):
        return []
    is_trading_tool_schema = schema == 'natlang.trading.reasoning-rl-tool-sft/1'
    if schema == 'natlang.trading.opsd-verified-sft/1':
        raw_score = episode.get('verification_reward')
        score = 1.0 if raw_score is None else raw_score
        episode_id = str(episode.get('episode_id') or episode.get('id') or 'trading_opsd')
        workflow_id = str(episode.get('workflow_id') or episode.get('opsd_mode') or 'trading_opsd')
    elif schema == 'natlang.trading.opsd-execution-sft/1':
        raw_score = episode.get('verification_reward', episode.get('reward'))
        score = 1.0 if raw_score is None else raw_score
        episode_id = str(episode.get('episode_id') or episode.get('task_id') or episode.get('id') or 'trading_opsd_exec')
        workflow_id = str(episode.get('workflow_id') or f"opsd_exec_{episode.get('opsd_mode') or 'trade'}")
    elif is_trading_tool_schema:
        score = episode.get('total_reward', episode.get('reward'))
        episode_id = str(episode.get('rollout_id') or episode.get('episode_id') or episode.get('id') or 'trading_rrl')
        workflow_id = str(episode.get('workflow_id') or episode.get('strategy_name') or episode.get('opsd_mode') or 'trading_reasoning_rl')
    elif schema in ('natlang.trading.readout-sft/1', 'natlang.trading.readout-sft/2'):
        raw_score = episode.get('reward')
        score = 1.0 if raw_score is None else raw_score
        episode_id = str(episode.get('row_id') or episode.get('id') or episode.get('episode_id') or 'trading_readout')
        workflow_id = str(episode.get('workflow_id') or episode.get('task_kind') or 'trading_readout')
    else:
        score = episode.get('episode_val_score', episode.get('val_score', episode.get('reward')))
        raw_ep_id = (
            episode.get('episode_id')
            or episode.get('id')
            or episode.get('task_id')
            or episode.get('taskId')
            or episode.get('decision_id')
            or episode.get('attemptId')
            or episode.get('rollout_id')
            or episode.get('row_id')
        )
        if raw_ep_id:
            episode_id = str(raw_ep_id)
        else:
            # Never collapse distinct id-less SFT rows onto a shared 'ep#t0' key during deduplication.
            digest = hashlib.sha256(
                json.dumps(episode.get('messages') or (), sort_keys=True, ensure_ascii=False, default=str).encode('utf-8')
            ).hexdigest()[:12]
            episode_id = f'ep_{digest}'
        workflow_id = str(
            episode.get('workflow_id')
            or episode.get('source')
            or episode.get('taskFamily')
            or episode.get('strategy_tag')
            or episode.get('task_id')
            or episode.get('taskId')
            or 'workflow'
        )
    if score is None:
        return []
    val_score = float(score)
    if not math.isfinite(val_score) or val_score < float(min_val_score):
        return []
    messages = list(episode.get('messages') or ())
    tools = tuple(dict(t) for t in (episode.get('tools') or ()))

    if recorded:
        # Recorder snapshots contain the prompt and one target. Concatenating prompts
        # would duplicate history and leak child observations into the parent.
        meta = episode.get('metadata') if isinstance(episode.get('metadata'), Mapping) else {}
        ep_key = str(meta.get('episode_key') or '').strip()
        grp_id = str(meta.get('group_id') or '').strip()
        if ep_key and grp_id and not ep_key.startswith(grp_id):
            rec_ep_id = f'{grp_id}:{ep_key}'
        elif ep_key:
            rec_ep_id = ep_key
        else:
            rec_ep_id = episode_id
        turns = [t for t in episode['turns'] if t.get('invocation_role', 'root') == 'root'
                 and t.get('actor_role') != 'worker' and not t.get('is_decision_score')]
        if int(max_episode_turns) > 0 and len(turns) > int(max_episode_turns):
            return []
        segments = []
        repair = False
        for index, turn in enumerate(turns):
            if turn.get('truncated'):
                continue
            target = turn['target']
            ids = {c['id'] for c in target.get('tool_calls') or () if c.get('id')}
            replies = [m for m in turns[index+1]['messages'] if m.get('role') == 'tool'
                       and m.get('tool_call_id') in ids] if index+1 < len(turns) else []
            broken = bool(target.get('broken_edit_turn') or _turn_triggered_syntax_or_check_error(replies))
            clean_hist = [
                m for m in turn['messages']
                if isinstance(m, Mapping) and m.get('collection_steering') is not True
            ]
            segments.append(SegmentedTurn(
                rec_ep_id, workflow_id, index,
                tuple(strip_reasoning_from_message(m) for m in clean_hist),
                tuple(dict(t) for t in turn.get('tools') or ()), strip_reasoning_from_message(target),
                not broken, repair and not broken, val_score,
            ))
            repair = broken
        return segments

    asst_count = sum(1 for m in messages if str(m.get('role') or '') == 'assistant')
    if int(max_episode_turns) > 0 and asst_count > int(max_episode_turns):
        return []

    segments: list[SegmentedTurn] = []
    prior_had_error = False
    turn_idx = 0
    for idx, raw_msg in enumerate(messages):
        if str(raw_msg.get('role') or '') != 'assistant':
            continue
        history = tuple(strip_reasoning_from_message(m) for m in messages[:idx])
        action = strip_reasoning_from_message(raw_msg)
        # Collect immediate tool responses before the next assistant turn.
        following_tools: list[Mapping[str, Any]] = []
        for nxt in messages[idx + 1:]:
            if str(nxt.get('role') or '') == 'assistant':
                break
            if str(nxt.get('role') or '') == 'tool':
                following_tools.append(nxt)
        if is_trading_tool_schema:
            # In trading research tool traces, news headlines may legitimately contain words like "rejected";
            # only treat explicit JSON tool failures ({"ok": false}) as broken turns.
            caused_error = False
            for tmsg in following_tools:
                try:
                    tjson = json.loads(str(tmsg.get('content') or ''))
                except ValueError:
                    tjson = None
                if isinstance(tjson, dict) and tjson.get('ok') is False:
                    caused_error = True
                    break
        else:
            caused_error = _turn_triggered_syntax_or_check_error(following_tools)
        # Mask out broken edit turns from action-NLL while keeping them in subsequent h_t!
        explicit_broken = bool(raw_msg.get('broken_edit_turn', False)) or caused_error
        segments.append(
            SegmentedTurn(
                episode_id=episode_id,
                workflow_id=workflow_id,
                turn_index=turn_idx,
                history_messages=history,
                tools=tools,
                teacher_action=action,
                include_action_nll=not explicit_broken,
                is_repair_turn=prior_had_error and (not explicit_broken),
                episode_val_score=val_score,
            )
        )
        prior_had_error = explicit_broken
        turn_idx += 1
    return segments


def ngram_echo_overlap(thought_text: str, action_text: str, *, n: int = 4) -> float:
    """Fraction of action n-grams verbatim-echoed inside ``<think>`` (catches copy-paste reward hacking)."""
    t_toks = re.findall(r'\w+|[^\w\s]', str(thought_text or '').lower())
    a_toks = re.findall(r'\w+|[^\w\s]', str(action_text or '').lower())
    if len(a_toks) < n or len(t_toks) < n:
        return 0.0
    t_grams = {tuple(t_toks[i:i + n]) for i in range(len(t_toks) - n + 1)}
    a_grams = [tuple(a_toks[i:i + n]) for i in range(len(a_toks) - n + 1)]
    if not a_grams:
        return 0.0
    hits = sum(1 for g in a_grams if g in t_grams)
    return float(hits / len(a_grams))


def score_sampled_thought(
    *,
    thought_tokens: Sequence[int],
    thought_logprobs: Sequence[float],
    thought_text: str,
    action_token_logprobs: Sequence[float],
    action_text: str,
    max_thought_tokens: int = 768,
    lambda_len: float = 0.002,
    lambda_echo: float = 1.5,
) -> ScoredThought:
    """Compute dense teacher-likelihood reward minus length and anti-echo penalties."""
    if not thought_tokens or len(thought_tokens) != len(thought_logprobs):
        raise ValueError('Require one sampling log probability per thought token')
    if not action_token_logprobs or not all(math.isfinite(x) for x in (*thought_logprobs, *action_token_logprobs)):
        raise ValueError('Require finite thought and action log probabilities')
    mean_lp = sum(action_token_logprobs) / len(action_token_logprobs)
    excess = max(0, len(thought_tokens) - int(max_thought_tokens))
    len_pen = float(lambda_len) * float(excess)
    echo = ngram_echo_overlap(thought_text, action_text, n=4)
    reward = float(mean_lp - len_pen - float(lambda_echo) * echo)
    return ScoredThought(
        thought_tokens=tuple(int(t) for t in thought_tokens),
        thought_logprobs=tuple(float(lp) for lp in thought_logprobs),
        thought_text=str(thought_text),
        mean_action_logprob=float(mean_lp),
        echo_overlap=float(echo),
        excess_len_penalty=float(len_pen),
        reward=reward,
    )


def filter_and_normalize_thought_group(
    scored: Sequence[ScoredThought],
    *,
    action_token_count: int,
    min_action_tokens: int = 8,
    min_spread: float = 0.03,
) -> tuple[list[float], bool]:
    """Filter trivial actions and low-sensitivity groups; return ``(group_advantages, kept)``."""
    if int(action_token_count) < int(min_action_tokens) or len(scored) < 2:
        return [], False
    rewards = [s.reward for s in scored]
    spread = max(rewards) - min(rewards)
    if not math.isfinite(spread) or spread < float(min_spread):
        return [], False
    mean_r = sum(rewards) / len(rewards)
    var_r = sum((r - mean_r) ** 2 for r in rewards) / len(rewards)
    std_r = math.sqrt(max(var_r, 1e-8))
    advs = [(r - mean_r) / std_r for r in rewards]
    return advs, True


def build_action_ce_specs(
    *,
    prompt_ids: Sequence[int],
    scored_thoughts: Sequence[ScoredThought],
    action_ids: Sequence[int],
    include_action_nll: bool = True,
    top_k_em: int = 2,
    action_nll_weight: float = 0.35,
    is_repair_turn: bool = False,
    repair_boost: float = 1.25,
) -> list[dict[str, Any]]:
    """Build Pass-2 masked Action CE specs strictly on ``a_t*`` conditioned on non-truncated thoughts."""
    p_ids = [int(t) for t in prompt_ids]
    a_ids = [int(t) for t in action_ids]
    if not p_ids or not include_action_nll or not a_ids or float(action_nll_weight) <= 0.0:
        return []
    clean_thoughts = [s for s in scored_thoughts if not getattr(s, 'is_truncated', False) and s.thought_tokens]
    if not clean_thoughts:
        return []
    scale = float(repair_boost) if is_repair_turn else 1.0
    ranked = sorted(clean_thoughts, key=lambda s: s.reward, reverse=True)[:max(1, int(top_k_em))]
    per_weight = (float(action_nll_weight) * scale) / float(len(ranked))
    em_nll_specs: list[dict[str, Any]] = []
    for st in ranked:
        th_ids = list(st.thought_tokens)
        prefix = p_ids + th_ids
        full = prefix + a_ids
        input_ids = full[:-1]
        target_ids = full[1:]
        n_zero = max(0, len(prefix) - 1)
        weights = [0.0] * n_zero + [per_weight] * len(a_ids)
        em_nll_specs.append({
            'input_ids': input_ids,
            'target_ids': target_ids,
            'weights': weights,
            'role': 'action_em_nll',
        })
    return em_nll_specs


def build_two_pass_masked_arrays(
    *,
    prompt_ids: Sequence[int],
    scored_thoughts: Sequence[ScoredThought],
    advantages: Sequence[float],
    action_ids: Sequence[int],
    include_action_nll: bool = True,
    top_k_em: int = 2,
    action_nll_weight: float = 0.35,
    is_repair_turn: bool = False,
    repair_boost: float = 1.25,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Build exact masked datum specifications for Tinker's two-pass M-step:
      - Pass 1 (``gspo_specs``): nonzero advantages ONLY on ``<think>`` tokens (``0.0`` on prompt & action).
      - Pass 2 (``em_nll_specs``): nonzero CE weights ONLY on ``a_t*`` tokens (``0.0`` on prompt & thought),
        conditioned on the top-``top_k_em`` highest-reward non-truncated sampled thoughts (omitted for broken edits).
    """
    p_ids = [int(t) for t in prompt_ids]
    a_ids = [int(t) for t in action_ids]
    if not p_ids or len(scored_thoughts) != len(advantages):
        raise ValueError('Require a prompt and one advantage per sampled thought')
    scale = float(repair_boost) if is_repair_turn else 1.0

    gspo_specs: list[dict[str, Any]] = []
    for st, adv in zip(scored_thoughts, advantages):
        th_ids = list(st.thought_tokens)
        th_lps = list(st.thought_logprobs)
        if not th_ids or len(th_ids) != len(th_lps) or not all(math.isfinite(x) for x in (*th_lps, adv, st.reward)):
            raise ValueError('Invalid or misaligned sampled thought')
        full = p_ids + th_ids
        input_ids = full[:-1]
        target_ids = full[1:]
        n_prompt_targets = max(0, len(p_ids) - 1)
        logprobs = [0.0] * n_prompt_targets + th_lps
        adv_arr = [0.0] * n_prompt_targets + [float(adv) * scale] * len(th_ids)
        gspo_specs.append({
            'input_ids': input_ids,
            'target_ids': target_ids,
            'sampling_logprobs': logprobs,
            'sequence_ratio_mask': [0.0] * n_prompt_targets + [1.0] * len(th_ids),
            'advantages': adv_arr,
            'role': 'think_gspo',
        })

    em_nll_specs = build_action_ce_specs(
        prompt_ids=p_ids,
        scored_thoughts=scored_thoughts,
        action_ids=a_ids,
        include_action_nll=include_action_nll,
        top_k_em=top_k_em,
        action_nll_weight=action_nll_weight,
        is_repair_turn=is_repair_turn,
        repair_boost=repair_boost,
    )

    return gspo_specs, em_nll_specs


def specs_to_tinker_datums(
    gspo_specs: Sequence[Mapping[str, Any]],
    em_nll_specs: Sequence[Mapping[str, Any]],
    tinker_mod: Any,
) -> tuple[list[Any], list[Any]]:
    """Convert masked array specs into native ``tinker.Datum`` objects for two-pass ``forward_backward``."""
    gspo_datums: list[Any] = []
    for sp in gspo_specs:
        mi = tinker_mod.ModelInput.from_ints(sp['input_ids'])
        gspo_datums.append(
            tinker_mod.Datum(
                model_input=mi,
                loss_fn_inputs={
                    'target_tokens': sp['target_ids'],
                    'logprobs': sp['sampling_logprobs'],
                    'sequence_ratio_mask': sp['sequence_ratio_mask'],
                    'advantages': sp['advantages'],
                },
            )
        )
    ce_datums: list[Any] = []
    for sp in em_nll_specs:
        mi = tinker_mod.ModelInput.from_ints(sp['input_ids'])
        ce_datums.append(
            tinker_mod.Datum(
                model_input=mi,
                loss_fn_inputs={
                    'target_tokens': sp['target_ids'],
                    'weights': sp['weights'],
                },
            )
        )
    return gspo_datums, ce_datums


def run_two_pass_tinker_step(
    training_client: Any,
    gspo_datums: Sequence[Any],
    ce_datums: Sequence[Any],
    *,
    tinker_mod: Any,
    lr: float = 5e-5,
    grad_clip_norm: float = 1.0,
    rl_loss_fn: str = 'gspo',
) -> dict[str, Any]:
    """Execute Tinker's pipelined two-pass masked M-step (Pass 1 GSPO on think + Pass 2 CE on a_t*) + one optim_step."""
    metrics: dict[str, Any] = {'gspo_datums': len(gspo_datums), 'ce_datums': len(ce_datums), 'updated': False}
    if not gspo_datums and not ce_datums:
        return metrics
    futs = []
    if gspo_datums:
        futs.append(('gspo', training_client.forward_backward(list(gspo_datums), loss_fn=str(rl_loss_fn))))
    if ce_datums:
        futs.append(('ce', training_client.forward_backward(list(ce_datums), loss_fn='cross_entropy')))
    optim_fut = training_client.optim_step(
        tinker_mod.AdamParams(learning_rate=float(lr), grad_clip_norm=float(grad_clip_norm))
    )
    for name, fut in futs:
        res = _await_result(fut, 300.0)
        metrics[f'{name}_metrics'] = dict(getattr(res, 'metrics', None) or {})
    _await_result(optim_fut, 300.0)
    metrics['updated'] = True
    return metrics


def render_segment_prompt_and_action(
    segment: SegmentedTurn,
    *,
    renderer: Any | None,
    tokenizer: Any,
) -> tuple[list[int], list[int], str]:
    """Render ``h_t`` -> ``prompt_ids`` and encode fixed teacher action ``a_t*`` -> ``(action_ids, action_text)``."""
    action_text = json.dumps(segment.teacher_action, ensure_ascii=False, sort_keys=True)
    if renderer is not None:
        from tml_renderers import chat, tinker as tr_tinker
        from tinker_natlang import _normalize_message_for_renderer, _normalize_target_message

        messages = [_normalize_message_for_renderer(m) for m in segment.history_messages]
        messages.append(_normalize_target_message(segment.teacher_action))
        full = chat.MessageList.from_openai_chat_dicts(messages, tools=list(segment.tools) or None)
        example = renderer.render_for_sft(full)[-1]
        model_input, weights = tr_tinker.training_example_to_tinker_model_input_and_weights(example)
        ids = [int(t) for chunk in model_input.chunks for t in chunk.tokens]
        msg_model_tok = int(tokenizer.encode_special('message_model'))
        thinking_tok = int(tokenizer.encode_special('content_thinking'))

        # Single-pass split: render the full (history + action) conversation once and locate the exact
        # prompt/action boundary from the unshifted SFT loss mask whenever history ends with a non-assistant turn.
        prompt_ids: list[int] | None = None
        action_ids: list[int] = []
        if len(messages) >= 2 and str(messages[-2].get('role') or '') != 'assistant' and len(weights) == len(ids):
            last_zero = -1
            for idx in range(len(weights) - 1, -1, -1):
                if float(weights[idx]) <= 0.0:
                    last_zero = idx
                    break
            split_idx = last_zero + 1
            if 0 < split_idx < len(ids) and ids[split_idx] == msg_model_tok:
                prompt_ids = ids[:split_idx]
                action_ids = ids[split_idx:]

        if prompt_ids is None:
            from tinker_rl_loop import render_oai_request_to_inkling

            _, prompt_ids, _ = render_oai_request_to_inkling(
                segment.history_messages,
                segment.tools or None,
                renderer,
            )
            if ids[:len(prompt_ids)] != prompt_ids:
                raise ValueError('Teacher action does not extend the rendered prompt')
            action_ids = ids[len(prompt_ids):]

        prompt_ids.extend((msg_model_tok, thinking_tok))
    else:
        prompt_text = json.dumps(
            {'messages': list(segment.history_messages), 'tools': list(segment.tools)},
            ensure_ascii=False,
            sort_keys=True,
        )
        prompt_ids = [int(t) for t in tokenizer.encode(prompt_text)]
        action_ids = [int(t) for t in tokenizer.encode(action_text)]
    return prompt_ids, action_ids, action_text


def _await_result(fut: Any, timeout: float | None) -> Any:
    if not hasattr(fut, 'result'):
        return fut
    if timeout is None or timeout <= 0:
        return fut.result()
    try:
        return fut.result(timeout=timeout)
    except TypeError:
        return fut.result()


def _submit_compute_logprobs(
    sampling_client: Any,
    tinker_mod: Any,
    full_ids: Sequence[int],
    action_len: int,
) -> Any:
    """Submit ``compute_logprobs`` requesting only the trailing ``action_len`` tokens via ``prompt_logprobs_last_n``."""
    mi = tinker_mod.ModelInput.from_ints(list(full_ids))
    last_n = int(action_len) if 1 <= int(action_len) < len(full_ids) else None
    if last_n is not None:
        try:
            return sampling_client.compute_logprobs(mi, prompt_logprobs_last_n=last_n)
        except TypeError:
            pass
    return sampling_client.compute_logprobs(mi)


def _make_sampling_params(
    tinker_mod: Any,
    *,
    max_thought_tokens: int,
    temperature: float,
    top_p: float,
    stops: Sequence[Any],
) -> Any:
    sp_cls = getattr(tinker_mod, 'SamplingParams', None)
    eff_temp = float(temperature)
    # Do NOT pass a fixed integer `seed` into Tinker's `sample(..., num_samples=K)` —
    # Tinker reuses the same seed across all K sequences in one call, collapsing spread to 0!
    if sp_cls is not None:
        return sp_cls(
            max_tokens=int(max_thought_tokens),
            temperature=eff_temp,
            top_p=float(top_p),
            seed=None,
            stop=list(stops),
        )
    return {
        'max_tokens': int(max_thought_tokens),
        'temperature': eff_temp,
        'top_p': float(top_p),
        'seed': None,
        'stop': list(stops),
    }


@dataclass(frozen=True)
class RenderedSegment:
    segment: SegmentedTurn
    prompt_ids: list[int]
    action_ids: list[int]
    action_text: str


@dataclass(frozen=True)
class SegmentScoreOutcome:
    segment: SegmentedTurn
    prompt_ids: list[int]
    action_ids: list[int]
    scored: list[ScoredThought]
    drop_reason: str | None = None  # None | 'too_long' | 'truncated_thought' | 'rpc_error' | 'empty'
    truncated_rescued: bool = False


def resolve_sample_max_thought_tokens(
    max_thought_tokens: int,
    sample_max_thought_tokens: int | None = None,
) -> int:
    """Resolve hard generation cap decoupled from the soft ``max_thought_tokens`` penalty onset.

    Previously ``max_tokens == max_thought_tokens`` made ``excess_len_penalty`` identically 0.0 and
    hard-truncated every thought exceeding ``max_thought_tokens``. Defaulting the generation cap to
    ``max(1536, 2 * max_thought_tokens)`` lets longer thoughts terminate cleanly AND activates the
    smooth ``excess_len_penalty`` so GSPO teaches concise thinking.
    """
    if sample_max_thought_tokens is not None and int(sample_max_thought_tokens) > 0:
        return int(sample_max_thought_tokens)
    return max(1536, int(max_thought_tokens) * 2)


def sample_and_score_batch(
    items: Sequence[SegmentedTurn | RenderedSegment],
    *,
    sampling_client: Any,
    tinker_mod: Any,
    renderer: Any | None,
    tokenizer: Any,
    k_samples: int = 4,
    max_thought_tokens: int = 768,
    sample_max_thought_tokens: int | None = None,
    max_prompt_tokens: int = DEFAULT_MAX_PROMPT_TOKENS,
    rpc_timeout: float = 180.0,
    temperature: float = 0.7,
    top_p: float = 0.95,
    stop_sequences: Sequence[str] = ('</think>',),
    lambda_len: float = 0.002,
    lambda_echo: float = 1.5,
    penalize_truncated_thoughts: bool = True,
    truncation_penalty: float = DEFAULT_TRUNCATION_PENALTY,
    max_sample_concurrency: int = 16,
    max_logprob_concurrency: int = 64,
) -> list[SegmentScoreOutcome]:
    """Parallel batched E-step across ``items``:
      - Stage A: Render each prompt once and submit all ``sample(...)`` futures concurrently before awaiting.
      - Stage B: Submit all valid ``K x batch`` ``compute_logprobs(..., prompt_logprobs_last_n=len(action_ids))``
        futures concurrently before awaiting.
    """
    n_items = len(items)
    if n_items == 0:
        return []

    outcomes: list[SegmentScoreOutcome | None] = [None] * n_items
    rendered_valid: list[tuple[int, RenderedSegment]] = []
    for idx, raw in enumerate(items):
        if isinstance(raw, RenderedSegment):
            rseg = raw
        else:
            p_ids, a_ids, a_txt = render_segment_prompt_and_action(
                raw, renderer=renderer, tokenizer=tokenizer
            )
            rseg = RenderedSegment(raw, p_ids, a_ids, a_txt)
        if not rseg.prompt_ids or not rseg.action_ids:
            outcomes[idx] = SegmentScoreOutcome(
                rseg.segment, rseg.prompt_ids, rseg.action_ids, [], drop_reason='empty'
            )
            continue
        if max_prompt_tokens > 0 and len(rseg.prompt_ids) + len(rseg.action_ids) > max_prompt_tokens:
            outcomes[idx] = SegmentScoreOutcome(
                rseg.segment, rseg.prompt_ids, rseg.action_ids, [], drop_reason='too_long'
            )
            continue
        rendered_valid.append((idx, rseg))

    if not rendered_valid:
        return [o for o in outcomes if o is not None]

    end_token = int(tokenizer.encode_special('end_message')) if renderer is not None else None
    stops = [end_token] if end_token is not None else list(stop_sequences)
    eff_sample_max = resolve_sample_max_thought_tokens(max_thought_tokens, sample_max_thought_tokens)
    sampling_params = _make_sampling_params(
        tinker_mod,
        max_thought_tokens=eff_sample_max,
        temperature=temperature,
        top_p=top_p,
        stops=stops,
    )
    num_samples = max(2, int(k_samples))

    # Stage A: submit all sample() futures concurrently (respecting max_sample_concurrency), then await.
    sample_cap = max(1, int(max_sample_concurrency))
    sampled_rows: list[tuple[int, RenderedSegment, list[Any]]] = []
    for win_start in range(0, len(rendered_valid), sample_cap):
        window = rendered_valid[win_start:win_start + sample_cap]
        pending_samples: list[tuple[int, RenderedSegment, Any]] = []
        for idx, rseg in window:
            try:
                fut = sampling_client.sample(
                    prompt=tinker_mod.ModelInput.from_ints(rseg.prompt_ids),
                    num_samples=num_samples,
                    sampling_params=sampling_params,
                )
                pending_samples.append((idx, rseg, fut))
            except Exception as exc:
                print(
                    f"[tinker_segmented_distill] skipping segment {rseg.segment.episode_id}#t{rseg.segment.turn_index} "
                    f"(prompt_tokens={len(rseg.prompt_ids)}): sample RPC submit failed: {exc}",
                    file=sys.stderr,
                    flush=True,
                )
                outcomes[idx] = SegmentScoreOutcome(
                    rseg.segment, rseg.prompt_ids, rseg.action_ids, [], drop_reason='rpc_error'
                )
        for idx, rseg, fut in pending_samples:
            try:
                sample_res = _await_result(fut, rpc_timeout)
            except Exception as exc:
                print(
                    f"[tinker_segmented_distill] skipping segment {rseg.segment.episode_id}#t{rseg.segment.turn_index} "
                    f"(prompt_tokens={len(rseg.prompt_ids)}): sample RPC failed/timed out: {exc}",
                    file=sys.stderr,
                    flush=True,
                )
                outcomes[idx] = SegmentScoreOutcome(
                    rseg.segment, rseg.prompt_ids, rseg.action_ids, [], drop_reason='rpc_error'
                )
                continue
            seqs = list(getattr(sample_res, 'sequences', None) or ())
            sampled_rows.append((idx, rseg, seqs))

    # Stage B: submit all valid K x batch compute_logprobs futures concurrently, then await.
    valid_thought_jobs: list[tuple[int, RenderedSegment, list[int], list[float], str]] = []
    truncated_thoughts_by_idx: dict[int, list[tuple[list[int], list[float], str]]] = {}
    valid_thought_counts: dict[int, int] = {}
    rpc_errors_by_idx: dict[int, int] = {}
    scored_by_idx: dict[int, list[ScoredThought]] = {}
    rseg_by_idx: dict[int, RenderedSegment] = {}

    for idx, rseg, sequences in sampled_rows:
        rseg_by_idx[idx] = rseg
        scored_by_idx[idx] = []
        truncated_thoughts_by_idx[idx] = []
        valid_thought_counts[idx] = 0
        rpc_errors_by_idx[idx] = 0
        for seq in sequences:
            th_toks = [int(t) for t in (getattr(seq, 'tokens', None) or ())]
            th_lps = [
                float(lp)
                for lp in (getattr(seq, 'logprobs', None) or ())
                if lp is not None and math.isfinite(lp)
            ]
            if not th_toks or len(th_lps) != len(th_toks):
                continue
            is_trunc = bool(end_token is not None and th_toks[-1] != end_token)
            th_text = tokenizer.decode(th_toks) if hasattr(tokenizer, 'decode') else ''
            if is_trunc:
                if penalize_truncated_thoughts:
                    truncated_thoughts_by_idx[idx].append((th_toks, th_lps, th_text))
                continue
            valid_thought_counts[idx] += 1
            valid_thought_jobs.append((idx, rseg, th_toks, th_lps, th_text))

    lp_cap = max(1, int(max_logprob_concurrency))
    for win_start in range(0, len(valid_thought_jobs), lp_cap):
        window = valid_thought_jobs[win_start:win_start + lp_cap]
        lp_futs: list[tuple[int, RenderedSegment, list[int], list[float], str, Any]] = []
        for idx, rseg, th_toks, th_lps, th_text in window:
            full_ids = rseg.prompt_ids + th_toks + rseg.action_ids
            try:
                fut = _submit_compute_logprobs(
                    sampling_client, tinker_mod, full_ids, len(rseg.action_ids)
                )
                lp_futs.append((idx, rseg, th_toks, th_lps, th_text, fut))
            except Exception as exc:
                rpc_errors_by_idx[idx] = rpc_errors_by_idx.get(idx, 0) + 1
                print(
                    f"[tinker_segmented_distill] skipping logprob on {rseg.segment.episode_id}#t{rseg.segment.turn_index}: {exc}",
                    file=sys.stderr,
                    flush=True,
                )
        for idx, rseg, th_toks, th_lps, th_text, fut in lp_futs:
            n_act = len(rseg.action_ids)
            try:
                raw_lps = _await_result(fut, rpc_timeout)
            except Exception as exc:
                rpc_errors_by_idx[idx] = rpc_errors_by_idx.get(idx, 0) + 1
                print(
                    f"[tinker_segmented_distill] skipping logprob on {rseg.segment.episode_id}#t{rseg.segment.turn_index}: {exc}",
                    file=sys.stderr,
                    flush=True,
                )
                continue
            if raw_lps is None or len(raw_lps) != len(rseg.prompt_ids) + len(th_toks) + n_act:
                rpc_errors_by_idx[idx] = rpc_errors_by_idx.get(idx, 0) + 1
                continue
            action_lps = [float(x) for x in raw_lps[-n_act:] if x is not None and math.isfinite(x)]
            if len(action_lps) != n_act:
                rpc_errors_by_idx[idx] = rpc_errors_by_idx.get(idx, 0) + 1
                continue
            scored_by_idx[idx].append(
                score_sampled_thought(
                    thought_tokens=th_toks,
                    thought_logprobs=th_lps,
                    thought_text=th_text,
                    action_token_logprobs=action_lps,
                    action_text=rseg.action_text,
                    max_thought_tokens=max_thought_tokens,
                    lambda_len=lambda_len,
                    lambda_echo=lambda_echo,
                )
            )

    t_pen = max(0.05, float(truncation_penalty))
    for idx, rseg in rseg_by_idx.items():
        scored = scored_by_idx[idx]
        n_clean = len(scored)
        trunc_cands = truncated_thoughts_by_idx.get(idx) or []
        trunc_rescued = False
        if penalize_truncated_thoughts and n_clean >= 1 and trunc_cands:
            min_valid_reward = min(s.reward for s in scored)
            min_valid_lp = min(s.mean_action_logprob for s in scored)
            for th_toks, th_lps, th_text in trunc_cands:
                scored.append(
                    ScoredThought(
                        thought_tokens=tuple(int(t) for t in th_toks),
                        thought_logprobs=tuple(float(lp) for lp in th_lps),
                        thought_text=str(th_text),
                        mean_action_logprob=float(min_valid_lp),
                        echo_overlap=0.0,
                        excess_len_penalty=float(t_pen),
                        reward=float(min_valid_reward - t_pen),
                        is_truncated=True,
                    )
                )
            if n_clean < 2 and len(scored) >= 2:
                trunc_rescued = True
        if len(scored) >= 2:
            reason = None
        elif valid_thought_counts.get(idx, 0) < 2 and not trunc_rescued:
            reason = 'truncated_thought'
        elif rpc_errors_by_idx.get(idx, 0) > 0:
            reason = 'rpc_error'
        else:
            reason = 'truncated_thought'
        outcomes[idx] = SegmentScoreOutcome(
            rseg.segment,
            rseg.prompt_ids,
            rseg.action_ids,
            scored,
            drop_reason=reason,
            truncated_rescued=trunc_rescued,
        )

    return [o for o in outcomes if o is not None]


def sample_and_score_segment(
    segment: SegmentedTurn,
    *,
    sampling_client: Any,
    tinker_mod: Any,
    renderer: Any | None,
    tokenizer: Any,
    k_samples: int = 4,
    max_thought_tokens: int = 768,
    sample_max_thought_tokens: int | None = None,
    max_prompt_tokens: int = DEFAULT_MAX_PROMPT_TOKENS,
    rpc_timeout: float = 180.0,
    temperature: float = 0.7,
    top_p: float = 0.95,
    stop_sequences: Sequence[str] = ('</think>',),
    lambda_len: float = 0.002,
    lambda_echo: float = 1.5,
    penalize_truncated_thoughts: bool = True,
    truncation_penalty: float = DEFAULT_TRUNCATION_PENALTY,
) -> tuple[list[int], list[int], list[ScoredThought]]:
    """Live E-step for one segment ``(h_t, a_t*)``: sample ``K`` on-policy thoughts and score via ``compute_logprobs``."""
    outcomes = sample_and_score_batch(
        [segment],
        sampling_client=sampling_client,
        tinker_mod=tinker_mod,
        renderer=renderer,
        tokenizer=tokenizer,
        k_samples=k_samples,
        max_thought_tokens=max_thought_tokens,
        sample_max_thought_tokens=sample_max_thought_tokens,
        max_prompt_tokens=max_prompt_tokens,
        rpc_timeout=rpc_timeout,
        temperature=temperature,
        top_p=top_p,
        stop_sequences=stop_sequences,
        lambda_len=lambda_len,
        lambda_echo=lambda_echo,
        penalize_truncated_thoughts=penalize_truncated_thoughts,
        truncation_penalty=truncation_penalty,
    )
    out = outcomes[0]
    return out.prompt_ids, out.action_ids, out.scored


_ORIG_SAMPLE_AND_SCORE_SEGMENT = sample_and_score_segment


def segment_key(seg: SegmentedTurn) -> str:
    """Stable unique identity for cross-run segment visit / epoch accounting."""
    return f'{seg.episode_id}#t{seg.turn_index}'


def load_visit_ledger(path: Path | None) -> dict[str, int]:
    """Load persistent ``segment_key -> visit_count`` ledger (empty if missing)."""
    if path is None or not path.is_file():
        return {}
    raw = json.loads(path.read_text(encoding='utf-8'))
    counts = raw.get('visits', raw) if isinstance(raw, dict) else {}
    return {str(k): max(0, int(v)) for k, v in counts.items()}


def save_visit_ledger(path: Path | None, visits: Mapping[str, int], *, max_epochs: int) -> None:
    """Atomically persist ``segment_key -> visit_count`` ledger."""
    if path is None:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + '.tmp')
    payload = {
        'schema': 'natlang.tinker-segmented-distill-visits/1',
        'max_epochs': int(max_epochs),
        'total_segments_seen': len(visits),
        'max_visits': max(visits.values(), default=0),
        'visits': dict(sorted(visits.items())),
    }
    tmp.write_text(json.dumps(payload, indent=2, sort_keys=True) + '\n', encoding='utf-8')
    tmp.replace(path)


def run_segmented_distill_loop(
    segments: Sequence[SegmentedTurn],
    *,
    training_client: Any,
    sampling_client: Any,
    service_client: Any,
    tinker_mod: Any,
    renderer: Any | None,
    tokenizer: Any,
    work_dir: Path,
    steps: int = 20,
    batch_segments: int = 8,
    k_samples: int = 4,
    max_thought_tokens: int = 768,
    sample_max_thought_tokens: int | None = None,
    max_prompt_tokens: int = DEFAULT_MAX_PROMPT_TOKENS,
    rpc_timeout: float = 180.0,
    seed: int = 42,
    min_action_tokens: int = 8,
    min_spread: float = 0.03,
    top_k_em: int = 2,
    action_nll_weight: float = 0.35,
    lambda_len: float = 0.002,
    lambda_echo: float = 1.5,
    penalize_truncated_thoughts: bool = True,
    truncation_penalty: float = DEFAULT_TRUNCATION_PENALTY,
    low_spread_ce_fallback: bool = True,
    ce_fallback_max_logprob: float = DEFAULT_CE_FALLBACK_MAX_LOGPROB,
    max_easy_action_logprob: float = DEFAULT_MAX_EASY_ACTION_LOGPROB,
    resample_low_spread_k: int = DEFAULT_RESAMPLE_LOW_SPREAD_K,
    resample_temperature: float = DEFAULT_RESAMPLE_TEMPERATURE,
    eval_every_steps: int = 0,
    eval_cmd: str | None = None,
    lr: float = 5e-5,
    grad_clip_norm: float = 1.0,
    rl_loss_fn: str = 'gspo',
    save_every: int = 10,
    rest_client: Any | None = None,
    init_sampler_path: str | None = None,
    max_epochs: int = 2,
    visit_ledger_path: Path | None = None,
    max_consecutive_zero_updates: int = 5,
) -> list[dict[str, Any]]:
    """Run live Stage 2 segmented teacher-likelihood RL over ``segments`` with strict epoch & collapse caps."""
    if not segments:
        return []
    epoch_cap = max(1, int(max_epochs))
    work_dir.mkdir(parents=True, exist_ok=True)
    metrics_path = work_dir / 'segmented_distill_metrics.jsonl'
    ledger_path = visit_ledger_path if visit_ledger_path is not None else (work_dir / 'segment_visit_ledger.json')
    visits = load_visit_ledger(ledger_path)
    ckpts_ledger_path = work_dir / 'segmented_checkpoints.json'
    saved_samplers: list[str] = []
    saved_states: list[str] = []
    if ckpts_ledger_path.is_file():
        try:
            prev_ckpts = json.loads(ckpts_ledger_path.read_text(encoding='utf-8'))
            if isinstance(prev_ckpts, dict):
                saved_samplers = [str(p) for p in (prev_ckpts.get('samplers') or ()) if isinstance(p, str) and p.strip()]
                saved_states = [str(p) for p in (prev_ckpts.get('states') or ()) if isinstance(p, str) and p.strip()]
        except Exception:
            pass
    if init_sampler_path and init_sampler_path not in saved_samplers:
        saved_samplers.append(init_sampler_path)

    ckpt_lock = threading.Lock()
    prune_pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix='seg-prune')

    def _persist_ckpts() -> None:
        with ckpt_lock:
            snap = {'samplers': list(saved_samplers), 'states': list(saved_states)}
        try:
            ckpts_ledger_path.write_text(
                json.dumps(snap, indent=2, sort_keys=True) + '\n',
                encoding='utf-8',
            )
        except OSError:
            pass

    pinned_samplers_path = work_dir / 'pinned_samplers.json'

    def _read_pinned_samplers() -> set[str]:
        if not pinned_samplers_path.is_file():
            return set()
        try:
            raw = json.loads(pinned_samplers_path.read_text(encoding='utf-8'))
            if isinstance(raw, list):
                return {str(x).strip() for x in raw if str(x).strip()}
            if isinstance(raw, dict):
                vals = raw.get('pinned') or raw.get('samplers') or []
                return {str(x).strip() for x in vals if str(x).strip()}
        except Exception:
            pass
        return set()

    def _prune_history_async(ckpt_list: list[str], *, keep: int = 1, respect_pins: bool = False) -> None:
        if rest_client is None:
            return
        pinned = _read_pinned_samplers() if respect_pins else set()
        with ckpt_lock:
            prunable = [p for p in ckpt_list if p not in pinned]
            if len(prunable) <= keep:
                return
            candidates = list(prunable)

        def _do_prune() -> None:
            try:
                from tinker_natlang import _prune_old_checkpoints

                work_copy = list(candidates)
                deleted = _prune_old_checkpoints(rest_client, work_copy, keep=keep)
                if deleted:
                    deleted_set = set(deleted)
                    with ckpt_lock:
                        ckpt_list[:] = [p for p in ckpt_list if p not in deleted_set]
                    _persist_ckpts()
            except Exception as exc:
                print(
                    f'[tinker_segmented_distill] background checkpoint prune error: {exc}',
                    file=sys.stderr,
                    flush=True,
                )

        prune_pool.submit(_do_prune)

    cur_sampler = sampling_client
    history: list[dict[str, Any]] = []
    # Deduplicate by segment_key so duplicate rows in a merged JSONL never bypass max_epochs.
    deduped: list[SegmentedTurn] = []
    seen_keys: set[str] = set()
    for seg in segments:
        k = segment_key(seg)
        if k not in seen_keys:
            seen_keys.add(k)
            deduped.append(seg)
    rng = random.Random(int(seed)) if int(seed) >= 0 else random.Random()
    consecutive_zero_updates = 0
    last_updated_step = 0
    last_saved_state_step = 0
    # Permanently unusable segments for this run's max_prompt_tokens (never persisted to visit ledger!).
    skipped_unusable_keys: set[str] = set()
    use_batched_e_step = (sample_and_score_segment is _ORIG_SAMPLE_AND_SCORE_SEGMENT) and (tokenizer is not None)

    def _ordered_eligible_candidates() -> list[SegmentedTurn]:
        eligible = [
            s for s in deduped
            if segment_key(s) not in skipped_unusable_keys and visits.get(segment_key(s), 0) < epoch_cap
        ]
        if not eligible:
            return []
        # Always train lowest-visit-count segments first (epoch 1 before epoch 2, fresh traces first),
        # and within each tier prioritize repair turns, student-failed retries, and frontier teacher
        # demonstrations ahead of easy self-plays so the student focuses on hard examples first.
        by_tier: dict[int, list[SegmentedTurn]] = {}
        for s in eligible:
            by_tier.setdefault(visits.get(segment_key(s), 0), []).append(s)
        ordered: list[SegmentedTurn] = []
        for tier in sorted(by_tier):
            pool = by_tier[tier]
            hard_pool = [s for s in pool if s.is_repair_turn or s.student_failed_prior or s.teacher_demonstration]
            std_pool = [s for s in pool if not (s.is_repair_turn or s.student_failed_prior or s.teacher_demonstration)]
            if len(hard_pool) > 1:
                rng.shuffle(hard_pool)
            if len(std_pool) > 1:
                rng.shuffle(std_pool)
            ordered.extend(hard_pool)
            ordered.extend(std_pool)
        return ordered

    def _select_and_prepare_batch(
        want_override: int | None = None,
        exclude_keys: set[str] | None = None,
    ) -> tuple[list[RenderedSegment | SegmentedTurn], int]:
        want = max(1, int(want_override if want_override is not None else batch_segments))
        candidates = _ordered_eligible_candidates()
        if exclude_keys:
            candidates = [s for s in candidates if segment_key(s) not in exclude_keys]
        if not candidates:
            return [], 0
        if not use_batched_e_step:
            return list(candidates[:want]), 0

        ready: list[RenderedSegment | SegmentedTurn] = []
        prefilter_too_long = 0
        for seg in candidates:
            if len(ready) >= want:
                break
            k = segment_key(seg)
            p_ids, a_ids, a_txt = render_segment_prompt_and_action(
                seg, renderer=renderer, tokenizer=tokenizer
            )
            if not p_ids or not a_ids:
                skipped_unusable_keys.add(k)
                continue
            if max_prompt_tokens > 0 and len(p_ids) + len(a_ids) > max_prompt_tokens:
                prefilter_too_long += 1
                skipped_unusable_keys.add(k)
                continue
            ready.append(RenderedSegment(seg, p_ids, a_ids, a_txt))
        return ready, prefilter_too_long

    def _save_final_state_if_needed() -> str | None:
        nonlocal last_saved_state_step
        if int(save_every) <= 0 or last_updated_step <= last_saved_state_step:
            return None
        st_fut = training_client.save_state(f'seg-state-{last_updated_step:06d}')
        final_path = _await_result(st_fut, 300.0).path
        last_saved_state_step = last_updated_step
        with ckpt_lock:
            if final_path and final_path not in saved_states:
                saved_states.append(final_path)
        _persist_ckpts()
        _prune_history_async(saved_states, keep=1)
        for hrow in reversed(history):
            if hrow.get('step') == last_updated_step:
                hrow['state_path'] = final_path
                break
        return final_path

    try:
        for step in range(1, int(steps) + 1):
            batch, prefilter_too_long = _select_and_prepare_batch()
            if not batch:
                final_sp = _save_final_state_if_needed()
                stop_row = {
                    'event': 'max_epochs_exhausted',
                    'step': step,
                    'max_epochs': epoch_cap,
                    'segments_total': len(deduped),
                    'dropped_too_long': prefilter_too_long,
                    'updated': False,
                    **({'state_path': final_sp} if final_sp else {}),
                }
                with metrics_path.open('a', encoding='utf-8') as fh:
                    fh.write(json.dumps(stop_row, sort_keys=True) + '\n')
                break

            all_gspo_specs: list[dict[str, Any]] = []
            all_ce_specs: list[dict[str, Any]] = []
            kept_count = 0
            ce_only_kept = 0
            truncated_gspo_rescued = 0
            low_spread_rescued_by_resample = 0
            skipped_already_mastered = 0
            repair_kept = 0
            dropped_too_long = prefilter_too_long
            dropped_truncated_thought = 0
            dropped_low_spread = 0
            dropped_short_action = 0
            dropped_rpc_error = 0
            rewards_all: list[float] = []
            act_lps_all: list[float] = []
            echo_all: list[float] = []
            probed_keys_this_step: set[str] = set()
            total_batch_probed = 0
            min_active_target = max(2, int(batch_segments) // 2)
            max_refill_rounds = 2 if float(max_easy_action_logprob) < 0.0 else 0
            cur_batch = batch

            for refill_round in range(max_refill_rounds + 1):
                if not cur_batch:
                    break
                total_batch_probed += len(cur_batch)
                for item in cur_batch:
                    s_obj = item.segment if isinstance(item, RenderedSegment) else item
                    probed_keys_this_step.add(segment_key(s_obj))

                if use_batched_e_step:
                    outcomes = sample_and_score_batch(
                        cur_batch,
                        sampling_client=cur_sampler,
                        tinker_mod=tinker_mod,
                        renderer=renderer,
                        tokenizer=tokenizer,
                        k_samples=k_samples,
                        max_thought_tokens=max_thought_tokens,
                        sample_max_thought_tokens=sample_max_thought_tokens,
                        max_prompt_tokens=max_prompt_tokens,
                        rpc_timeout=rpc_timeout,
                        lambda_len=lambda_len,
                        lambda_echo=lambda_echo,
                        penalize_truncated_thoughts=penalize_truncated_thoughts,
                        truncation_penalty=truncation_penalty,
                    )
                else:
                    outcomes = []
                    for item in cur_batch:
                        seg = item.segment if isinstance(item, RenderedSegment) else item
                        prompt_ids, action_ids, scored = sample_and_score_segment(
                            seg,
                            sampling_client=cur_sampler,
                            tinker_mod=tinker_mod,
                            renderer=renderer,
                            tokenizer=tokenizer,
                            k_samples=k_samples,
                            max_thought_tokens=max_thought_tokens,
                            max_prompt_tokens=max_prompt_tokens,
                            rpc_timeout=rpc_timeout,
                            lambda_len=lambda_len,
                            lambda_echo=lambda_echo,
                        )
                        if not prompt_ids or not action_ids:
                            reason = 'empty'
                        elif max_prompt_tokens > 0 and len(prompt_ids) + len(action_ids) > max_prompt_tokens:
                            reason = 'too_long'
                        elif len(scored) < 2:
                            reason = 'truncated_thought'
                        else:
                            reason = None
                        outcomes.append(
                            SegmentScoreOutcome(seg, prompt_ids, action_ids, scored, drop_reason=reason)
                        )

                for outcome in outcomes:
                    seg = outcome.segment
                    k = segment_key(seg)
                    if outcome.drop_reason == 'too_long':
                        dropped_too_long += 1
                        skipped_unusable_keys.add(k)
                        continue
                    if outcome.drop_reason == 'empty':
                        skipped_unusable_keys.add(k)
                        continue
                    if outcome.drop_reason == 'rpc_error':
                        dropped_rpc_error += 1
                        continue
                    # Only bump visit ledger for segments that were actually eligible and scored.
                    visits[k] = visits.get(k, 0) + 1
                    if outcome.drop_reason == 'truncated_thought':
                        # If exactly 1 clean thought completed on a hard teacher action, rescue Pass-2 CE
                        # instead of throwing the segment away when low_spread_ce_fallback is enabled.
                        clean_single = [s for s in outcome.scored if not getattr(s, 'is_truncated', False)]
                        if (
                            low_spread_ce_fallback
                            and seg.include_action_nll
                            and len(outcome.action_ids) >= int(min_action_tokens)
                            and clean_single
                            and max(s.mean_action_logprob for s in clean_single) < float(ce_fallback_max_logprob)
                        ):
                            c_specs = build_action_ce_specs(
                                prompt_ids=outcome.prompt_ids,
                                scored_thoughts=clean_single,
                                action_ids=outcome.action_ids,
                                include_action_nll=seg.include_action_nll,
                                top_k_em=1,
                                action_nll_weight=action_nll_weight,
                                is_repair_turn=seg.is_repair_turn,
                            )
                            if c_specs:
                                ce_only_kept += 1
                                if seg.is_repair_turn:
                                    repair_kept += 1
                                rewards_all.extend(s.reward for s in clean_single)
                                act_lps_all.extend(s.mean_action_logprob for s in clean_single)
                                echo_all.extend(s.echo_overlap for s in clean_single)
                                all_ce_specs.extend(c_specs)
                                continue
                        dropped_truncated_thought += 1
                        continue

                    if len(outcome.action_ids) < int(min_action_tokens):
                        dropped_short_action += 1
                        dropped_low_spread += 1
                        continue

                    clean_scored = [s for s in outcome.scored if not getattr(s, 'is_truncated', False)]
                    min_act_lp = min((s.mean_action_logprob for s in clean_scored), default=-999.0)
                    if (
                        float(max_easy_action_logprob) < 0.0
                        and clean_scored
                        and min_act_lp > float(max_easy_action_logprob)
                        and not seg.is_repair_turn
                    ):
                        # Student already assigns very high probability to the teacher's action across
                        # every thought -> skip easy mastered segments rather than flattening updates.
                        skipped_already_mastered += 1
                        continue

                    active_scored = list(outcome.scored)
                    advs, kept = filter_and_normalize_thought_group(
                        active_scored,
                        action_token_count=len(outcome.action_ids),
                        min_action_tokens=min_action_tokens,
                        min_spread=min_spread,
                    )
                    if not kept and int(resample_low_spread_k) > 0:
                        # Low reward variance across initial thoughts: draw extra samples at higher
                        # temperature instead of throwing away 40% of examples or falling back to plain copy.
                        try:
                            if use_batched_e_step:
                                extra_outcomes = sample_and_score_batch(
                                    [RenderedSegment(seg, outcome.prompt_ids, outcome.action_ids, '')],
                                    sampling_client=cur_sampler,
                                    tinker_mod=tinker_mod,
                                    renderer=renderer,
                                    tokenizer=tokenizer,
                                    k_samples=int(resample_low_spread_k),
                                    max_thought_tokens=max_thought_tokens,
                                    sample_max_thought_tokens=sample_max_thought_tokens,
                                    max_prompt_tokens=max_prompt_tokens,
                                    rpc_timeout=rpc_timeout,
                                    temperature=float(resample_temperature),
                                    lambda_len=lambda_len,
                                    lambda_echo=lambda_echo,
                                    penalize_truncated_thoughts=penalize_truncated_thoughts,
                                    truncation_penalty=truncation_penalty,
                                )
                                extra_scored = list(extra_outcomes[0].scored) if extra_outcomes else []
                            else:
                                _, _, extra_scored = sample_and_score_segment(
                                    seg,
                                    sampling_client=cur_sampler,
                                    tinker_mod=tinker_mod,
                                    renderer=renderer,
                                    tokenizer=tokenizer,
                                    k_samples=int(resample_low_spread_k),
                                    max_thought_tokens=max_thought_tokens,
                                    max_prompt_tokens=max_prompt_tokens,
                                    rpc_timeout=rpc_timeout,
                                    temperature=float(resample_temperature),
                                    lambda_len=lambda_len,
                                    lambda_echo=lambda_echo,
                                )
                            if extra_scored:
                                active_scored = active_scored + list(extra_scored)
                                advs, kept = filter_and_normalize_thought_group(
                                    active_scored,
                                    action_token_count=len(outcome.action_ids),
                                    min_action_tokens=min_action_tokens,
                                    min_spread=min_spread,
                                )
                                if kept:
                                    low_spread_rescued_by_resample += 1
                        except Exception:
                            pass
                    if not kept:
                        # Distinguish mastered low-spread (student already assigns high prob to a_t*)
                        # from HARD low-spread (student misses a_t* across all K thoughts -> rescue Pass-2 Action CE!).
                        clean_scored = [s for s in active_scored if not getattr(s, 'is_truncated', False)]
                        best_act_lp = max((s.mean_action_logprob for s in clean_scored), default=0.0)
                        if (
                            low_spread_ce_fallback
                            and seg.include_action_nll
                            and clean_scored
                            and best_act_lp < float(ce_fallback_max_logprob)
                        ):
                            c_specs = build_action_ce_specs(
                                prompt_ids=outcome.prompt_ids,
                                scored_thoughts=clean_scored,
                                action_ids=outcome.action_ids,
                                include_action_nll=seg.include_action_nll,
                                top_k_em=1,
                                action_nll_weight=action_nll_weight,
                                is_repair_turn=seg.is_repair_turn,
                            )
                            if c_specs:
                                ce_only_kept += 1
                                if seg.is_repair_turn:
                                    repair_kept += 1
                                rewards_all.extend(s.reward for s in clean_scored)
                                act_lps_all.extend(s.mean_action_logprob for s in clean_scored)
                                echo_all.extend(s.echo_overlap for s in clean_scored)
                                all_ce_specs.extend(c_specs)
                                continue
                        dropped_low_spread += 1
                        continue
                    kept_count += 1
                    if outcome.truncated_rescued:
                        truncated_gspo_rescued += 1
                    if seg.is_repair_turn:
                        repair_kept += 1
                    rewards_all.extend(s.reward for s in active_scored)
                    act_lps_all.extend(s.mean_action_logprob for s in active_scored)
                    echo_all.extend(s.echo_overlap for s in active_scored)
                    g_specs, c_specs = build_two_pass_masked_arrays(
                        prompt_ids=outcome.prompt_ids,
                        scored_thoughts=active_scored,
                        advantages=advs,
                        action_ids=outcome.action_ids,
                        include_action_nll=seg.include_action_nll,
                        top_k_em=top_k_em,
                        action_nll_weight=action_nll_weight,
                        is_repair_turn=seg.is_repair_turn,
                    )
                    all_gspo_specs.extend(g_specs)
                    all_ce_specs.extend(c_specs)

                # Active minibatch backfill: if mastered/dropped skips starved this step below
                # `min_active_target` non-mastered segments, pull fresh unvisited segments so we
                # never waste a Tinker optimizer step on 0 GSPO datums.
                if (kept_count + ce_only_kept) >= min_active_target or refill_round >= max_refill_rounds:
                    break
                cur_batch, extra_too_long = _select_and_prepare_batch(
                    want_override=int(batch_segments),
                    exclude_keys=probed_keys_this_step,
                )
                dropped_too_long += extra_too_long

            save_visit_ledger(ledger_path, visits, max_epochs=epoch_cap)

            gspo_datums, ce_datums = specs_to_tinker_datums(all_gspo_specs, all_ce_specs, tinker_mod)
            step_res = run_two_pass_tinker_step(
                training_client,
                gspo_datums,
                ce_datums,
                tinker_mod=tinker_mod,
                lr=lr,
                grad_clip_norm=grad_clip_norm,
                rl_loss_fn=rl_loss_fn,
            )

            sampler_path = None
            state_path = None
            if step_res['updated']:
                last_updated_step = step
                s_fut = training_client.save_weights_for_sampler(f'seg-step-{step:06d}')
                sampler_path = _await_result(s_fut, 300.0).path
                c_fut = service_client.create_sampling_client(model_path=sampler_path)
                cur_sampler = _await_result(c_fut, 120.0)
                with ckpt_lock:
                    if sampler_path and sampler_path not in saved_samplers:
                        saved_samplers.append(sampler_path)
                _persist_ckpts()
                _prune_history_async(saved_samplers, keep=2, respect_pins=True)
                if int(save_every) > 0 and (step % int(save_every) == 0 or step == int(steps)):
                    st_fut = training_client.save_state(f'seg-state-{step:06d}')
                    state_path = _await_result(st_fut, 300.0).path
                    last_saved_state_step = step
                    with ckpt_lock:
                        if state_path and state_path not in saved_states:
                            saved_states.append(state_path)
                    _persist_ckpts()
                    _prune_history_async(saved_states, keep=1)

            row = {
                'step': step,
                'batch_segments': total_batch_probed,
                'kept_segments': kept_count,
                'ce_only_segments_kept': ce_only_kept,
                'truncated_gspo_rescued': truncated_gspo_rescued,
                'low_spread_rescued_by_resample': low_spread_rescued_by_resample,
                'skipped_already_mastered': skipped_already_mastered,
                'repair_segments_kept': repair_kept,
                'dropped_too_long': dropped_too_long,
                'dropped_truncated_thought': dropped_truncated_thought,
                'dropped_low_spread': dropped_low_spread,
                'dropped_short_action': dropped_short_action,
                'dropped_rpc_error': dropped_rpc_error,
                'gspo_datums': step_res['gspo_datums'],
                'ce_datums': step_res['ce_datums'],
                'updated': step_res['updated'],
                'mean_reward': (sum(rewards_all) / len(rewards_all)) if rewards_all else 0.0,
                'mean_action_logprob': (sum(act_lps_all) / len(act_lps_all)) if act_lps_all else 0.0,
                'mean_echo_overlap': (sum(echo_all) / len(echo_all)) if echo_all else 0.0,
                'max_segment_visits': max(visits.values(), default=0),
                'remaining_eligible_segments': sum(
                    1 for s in deduped
                    if segment_key(s) not in skipped_unusable_keys and visits.get(segment_key(s), 0) < epoch_cap
                ),
                'sampler_path': sampler_path,
                'state_path': state_path,
            }
            if eval_cmd and int(eval_every_steps) > 0 and sampler_path and (step % int(eval_every_steps) == 0 or step == int(steps)):
                import subprocess as _subproc
                cmd_str = str(eval_cmd).replace('{sampler_path}', str(sampler_path)).replace('{step}', str(step))
                try:
                    ev_proc = _subproc.run(cmd_str, shell=True, capture_output=True, text=True, timeout=3600)
                    row['heldout_eval_exit_code'] = int(ev_proc.returncode)
                    try:
                        ev_out = json.loads(ev_proc.stdout.strip().splitlines()[-1]) if ev_proc.stdout.strip() else None
                        if isinstance(ev_out, dict):
                            row['heldout_eval'] = ev_out
                    except Exception:
                        pass
                except Exception as exc:
                    row['heldout_eval_error'] = str(exc)

            with metrics_path.open('a', encoding='utf-8') as fh:
                fh.write(json.dumps(row, sort_keys=True) + '\n')
            history.append(row)
            if step_res['updated']:
                consecutive_zero_updates = 0
            else:
                consecutive_zero_updates += 1
                if int(max_consecutive_zero_updates) > 0 and consecutive_zero_updates >= int(max_consecutive_zero_updates):
                    final_sp = _save_final_state_if_needed()
                    stop_row = {
                        'event': 'consecutive_zero_updates_stop',
                        'step': step,
                        'consecutive_zero_updates': consecutive_zero_updates,
                        'updated': False,
                        **({'state_path': final_sp} if final_sp else {}),
                    }
                    with metrics_path.open('a', encoding='utf-8') as fh:
                        fh.write(json.dumps(stop_row, sort_keys=True) + '\n')
                    break
        _save_final_state_if_needed()
    finally:
        prune_pool.shutdown(wait=True)
    return history


def _segment_prefix(workflow_id: str) -> str:
    wf = str(workflow_id or '').strip()
    if ':' in wf:
        head = wf.split(':', 1)[0].strip()
        if head:
            return head
    if '_' in wf:
        parts = wf.split('_')
        return '_'.join(parts[:2]) if len(parts) >= 2 else parts[0]
    return wf or 'unknown'


def _expand_trace_paths(raw_paths: Sequence[Path | str]) -> list[Path]:
    out: list[Path] = []
    seen: set[Path] = set()
    for raw in raw_paths:
        s = str(raw)
        if any(ch in s for ch in ('*', '?', '[')):
            matches = sorted(Path(m) for m in _glob.glob(s))
        else:
            matches = [Path(s)]
        for p in matches:
            rp = p.resolve()
            if p.is_file() and rp not in seen:
                seen.add(rp)
                out.append(p)
    return out


def load_segments_from_jsonl(
    path: Path | Sequence[Path | str],
    *,
    min_val_score: float = 0.0,
    excluded: frozenset[str] = frozenset(),
    max_episode_turns: int = 0,
    target_prefixes: Sequence[str] = (),
    max_segments_per_prefix: int = 0,
    seed: int = 42,
) -> list[SegmentedTurn]:
    paths = [path] if isinstance(path, (Path, str)) else _expand_trace_paths(path)
    want_prefixes = {str(p).strip().lower() for p in (target_prefixes or ()) if str(p).strip()}
    segments: list[SegmentedTurn] = []
    for p in paths:
        pp = Path(p)
        opener = gzip.open if pp.suffix == '.gz' else open
        with opener(pp, 'rt', encoding='utf-8', newline='\n') as fh:
            for line in fh:
                line = line.strip()
                if not line:
                    continue
                extracted = extract_segments_from_trajectory(
                    json.loads(line),
                    min_val_score=min_val_score,
                    excluded=excluded,
                    max_episode_turns=max_episode_turns,
                )
                if want_prefixes:
                    extracted = [
                        s for s in extracted
                        if _segment_prefix(s.workflow_id).lower() in want_prefixes
                        or any(s.workflow_id.lower().startswith(tp) for tp in want_prefixes)
                    ]
                segments.extend(extracted)
    if int(max_segments_per_prefix) > 0 and segments:
        cap = int(max_segments_per_prefix)
        rng = random.Random(int(seed))
        by_pref: dict[str, list[SegmentedTurn]] = {}
        for seg in segments:
            by_pref.setdefault(_segment_prefix(seg.workflow_id), []).append(seg)
        balanced: list[SegmentedTurn] = []
        for pref in sorted(by_pref):
            pool = by_pref[pref]
            # Prioritize repair turns and shorter turn indices first, shuffled within tier.
            repairs = [s for s in pool if s.is_repair_turn]
            regular = [s for s in pool if not s.is_repair_turn]
            rng.shuffle(repairs)
            rng.shuffle(regular)
            balanced.extend((repairs + regular)[:cap])
        segments = balanced
    return segments


def _load_distill_exclusions(
    held_manifests: Sequence[str] = (),
    extra_exclusions_path: Path | None = None,
    *,
    allow_unverified: bool = False,
) -> frozenset[str]:
    """Fail-closed union of held-v2/v3/v4 manifests, game-arena holdouts, source-split reservations, and exclusions.json."""
    scripts_dir = str(REPO / 'scripts')
    if scripts_dir not in sys.path:
        sys.path.insert(0, scripts_dir)
    try:
        import convert_evolve_streams as ces
        import ingest_evolve_tasks as iet

        ids, _ = iet.load_held_exclusions(list(held_manifests) if held_manifests else None)
        merged = set(str(x) for x in ids if x)
        if extra_exclusions_path is not None:
            merged.update(ces._load_extra_exclusions(Path(extra_exclusions_path)))
        ga_holdout = REPO / 'domains' / 'game-arenas' / 'tasks' / 'holdout.json'
        if ga_holdout.is_file():
            import tinker_rl_loop as trl

            merged.update(trl.load_game_arena_holdout_exclusions(holdout_path=ga_holdout))
        return frozenset(merged)
    except Exception as exc:
        if allow_unverified:
            return frozenset()
        raise RuntimeError(f'Refusing segmented distillation without verified held exclusions: {exc}') from exc


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description='Stage 2 segmented teacher-likelihood warmup RL on Tinker.')
    parser.add_argument('--traces', nargs='+', required=True,
                        help='One or more JSONL / JSONL.GZ files (or globs) of winning multi-turn traces / OPSD twins')
    parser.add_argument('--min-val-score', type=float, default=0.5, help='Minimum episode val score to admit')
    parser.add_argument('--max-episode-turns', type=int, default=64,
                        help='Skip runaway episodes exceeding N turns (default 64 so complex 20-50 turn wins are preserved; 0 disables)')
    parser.add_argument('--target-prefixes', nargs='*', default=[],
                        help='Optional task-ID prefixes to include (e.g. da_bird le_nda le_sf bcb_nh ko_ifmulti se_trace game-arena)')
    parser.add_argument('--max-segments-per-prefix', type=int, default=0,
                        help='Optional cap on segments per task prefix for balanced multi-domain distillation (0 disables)')
    parser.add_argument('--held-manifest', action='append', default=[], help='Optional explicit held_eval manifest.json path(s)')
    parser.add_argument('--exclusions', type=Path, default=None, help='Optional extra exclusions.json file')
    parser.add_argument('--allow-unverified-held', action='store_true', default=False)
    parser.add_argument('--dry-run-audit', action='store_true', help='Audit extracted segments & repair masks without calling Tinker')
    parser.add_argument('--work', type=Path, default=Path('/tmp/tinker-segmented-distill'), help='Output work directory')
    parser.add_argument('--model', default=None, help='Tinker model identifier (defaults to TINKER_FREE_MODEL)')
    parser.add_argument('--resume-state', default=None, help='Optional Tinker training state path to warm-start from')
    parser.add_argument('--steps', type=int, default=20)
    parser.add_argument('--batch-segments', type=int, default=8)
    parser.add_argument('--k-samples', type=int, default=4)
    parser.add_argument('--max-thought-tokens', type=int, default=768,
                        help='Soft thought token budget where excess-length penalty begins (default: 768)')
    parser.add_argument('--sample-max-thought-tokens', type=int, default=None,
                        help='Hard thought generation cap (default: max(1536, 2 * max_thought_tokens))')
    parser.add_argument('--penalize-truncated-thoughts', action=argparse.BooleanOptionalAction, default=True,
                        help='Assign negative GSPO advantage to truncated runaway thoughts when >=1 thought finishes cleanly (default: on)')
    parser.add_argument('--truncation-penalty', type=float, default=DEFAULT_TRUNCATION_PENALTY,
                        help=f'Reward penalty below min clean thought for truncated runaway thoughts (default: {DEFAULT_TRUNCATION_PENALTY})')
    parser.add_argument('--low-spread-ce-fallback', action=argparse.BooleanOptionalAction, default=True,
                        help='Keep Pass-2 masked Action CE on hard low-spread segments where student fails across all K thoughts (default: on)')
    parser.add_argument('--ce-fallback-max-logprob', type=float, default=DEFAULT_CE_FALLBACK_MAX_LOGPROB,
                        help=f'Max mean action logprob to treat a low-spread segment as hard for Pass-2 CE rescue (default: {DEFAULT_CE_FALLBACK_MAX_LOGPROB})')
    parser.add_argument('--max-easy-action-logprob', type=float, default=DEFAULT_MAX_EASY_ACTION_LOGPROB,
                        help=f'Skip already-mastered non-repair segments whose min thought action logprob exceeds this threshold (default: {DEFAULT_MAX_EASY_ACTION_LOGPROB}; 0 disables)')
    parser.add_argument('--resample-low-spread-k', type=int, default=DEFAULT_RESAMPLE_LOW_SPREAD_K,
                        help=f'Extra thoughts to resample at higher temperature when initial K thoughts have low reward spread (default: {DEFAULT_RESAMPLE_LOW_SPREAD_K}; 0 disables)')
    parser.add_argument('--resample-temperature', type=float, default=DEFAULT_RESAMPLE_TEMPERATURE,
                        help=f'Sampling temperature for low-spread rescue resampling (default: {DEFAULT_RESAMPLE_TEMPERATURE})')
    parser.add_argument('--eval-every-steps', type=int, default=0,
                        help='Run held-out --eval-cmd every N steps on a single long merged-pool run (0 disables)')
    parser.add_argument('--eval-cmd', default=None,
                        help='Shell command template with {sampler_path} and {step} placeholders for periodic held-out checkpoint selection')
    parser.add_argument('--max-prompt-tokens', type=int, default=DEFAULT_MAX_PROMPT_TOKENS)
    parser.add_argument('--rpc-timeout', type=float, default=180.0)
    parser.add_argument('--seed', type=int, default=42)
    parser.add_argument('--min-action-tokens', type=int, default=8)
    parser.add_argument('--min-spread', type=float, default=0.03)
    parser.add_argument('--action-nll-weight', type=float, default=0.35)
    parser.add_argument('--lambda-echo', type=float, default=1.5)
    parser.add_argument('--lr', type=float, default=5e-5)
    parser.add_argument('--save-every', type=int, default=10)
    parser.add_argument('--max-epochs', type=int, default=2,
                        help='Hard maximum visits per segment across runs (default: 2; never wrap past cap)')
    parser.add_argument('--visit-ledger', type=Path, default=None,
                        help='Persistent JSON path tracking per-segment visits across resumed runs')
    parser.add_argument('--max-consecutive-zero-updates', type=int, default=5,
                        help='Stop cleanly if this many consecutive steps produce zero kept segments (default: 5)')
    args = parser.parse_args(argv)

    excluded = _load_distill_exclusions(
        args.held_manifest,
        args.exclusions,
        allow_unverified=bool(args.allow_unverified_held),
    )
    segs = load_segments_from_jsonl(
        args.traces,
        min_val_score=args.min_val_score,
        excluded=excluded,
        max_episode_turns=int(args.max_episode_turns),
        target_prefixes=args.target_prefixes,
        max_segments_per_prefix=int(args.max_segments_per_prefix),
        seed=int(args.seed),
    )
    prefix_counts = Counter(_segment_prefix(s.workflow_id) for s in segs)
    summary = {
        'segments_total': len(segs),
        'action_nll_included': sum(1 for s in segs if s.include_action_nll),
        'broken_edits_masked': sum(1 for s in segs if not s.include_action_nll),
        'repair_turns': sum(1 for s in segs if s.is_repair_turn),
        'prefixes': dict(prefix_counts.most_common(20)),
    }
    if args.dry_run_audit:
        print(json.dumps(summary, indent=2, sort_keys=True))
        return 0

    import tinker
    from score_decision_teacher import TINKER_FREE_MODEL, load_tinker_api_key, load_tinker_renderer_and_tokenizer

    api_key = load_tinker_api_key()
    model_id = str(args.model or TINKER_FREE_MODEL)
    sc = tinker.ServiceClient(api_key=api_key)
    try:
        rc = tinker.RestClient(api_key=api_key) if hasattr(tinker, 'RestClient') else None
    except Exception:
        rc = None
    if args.resume_state:
        tc = _await_result(sc.create_training_client_from_state_with_optimizer(args.resume_state), 300.0)
    else:
        tc = _await_result(sc.create_lora_training_client(base_model=model_id), 300.0)
    renderer, tokenizer = load_tinker_renderer_and_tokenizer(tc, model_id)
    if renderer is None:
        raise ValueError('Live segmented distillation requires an Inkling renderer')
    init_sampler_path = _await_result(tc.save_weights_for_sampler('seg-step-000000'), 300.0).path
    sampler = _await_result(sc.create_sampling_client(model_path=init_sampler_path), 120.0)
    hist = run_segmented_distill_loop(
        segs,
        training_client=tc,
        sampling_client=sampler,
        service_client=sc,
        tinker_mod=tinker,
        renderer=renderer,
        tokenizer=tokenizer,
        work_dir=args.work,
        steps=int(args.steps),
        batch_segments=int(args.batch_segments),
        k_samples=int(args.k_samples),
        max_thought_tokens=int(args.max_thought_tokens),
        sample_max_thought_tokens=args.sample_max_thought_tokens,
        max_prompt_tokens=int(args.max_prompt_tokens),
        rpc_timeout=float(args.rpc_timeout),
        seed=int(args.seed),
        min_action_tokens=int(args.min_action_tokens),
        min_spread=float(args.min_spread),
        action_nll_weight=float(args.action_nll_weight),
        lambda_echo=float(args.lambda_echo),
        penalize_truncated_thoughts=bool(args.penalize_truncated_thoughts),
        truncation_penalty=float(args.truncation_penalty),
        low_spread_ce_fallback=bool(args.low_spread_ce_fallback),
        ce_fallback_max_logprob=float(args.ce_fallback_max_logprob),
        max_easy_action_logprob=float(args.max_easy_action_logprob),
        resample_low_spread_k=int(args.resample_low_spread_k),
        resample_temperature=float(args.resample_temperature),
        eval_every_steps=int(args.eval_every_steps),
        eval_cmd=args.eval_cmd,
        lr=float(args.lr),
        save_every=int(args.save_every),
        rest_client=rc,
        init_sampler_path=init_sampler_path,
        max_epochs=int(args.max_epochs),
        visit_ledger_path=args.visit_ledger,
        max_consecutive_zero_updates=int(args.max_consecutive_zero_updates),
    )
    last_row = hist[-1] if hist else None
    latest_state = next((r['state_path'] for r in reversed(hist) if r.get('state_path')), None)
    latest_sampler = next((r['sampler_path'] for r in reversed(hist) if r.get('sampler_path')), None)
    latest_payload = {
        'schema': 'natlang.tinker-segmented-distill-latest/1',
        'audit': summary,
        'steps_completed': len(hist),
        'state_path': latest_state,
        'sampler_path': latest_sampler,
        'last': last_row,
    }
    args.work.mkdir(parents=True, exist_ok=True)
    (args.work / 'latest.json').write_text(json.dumps(latest_payload, indent=2, sort_keys=True) + '\n', encoding='utf-8')
    print(json.dumps(latest_payload, indent=2, sort_keys=True))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
