#!/usr/bin/env python3
"""Local LFM3 1.7B Segmented Reasoning RL Trainer (distilling from verified Inkling teacher traces).

Implements ``plans/AI_AS_FUNCTION_COEVOLUTION_PLAN.md`` §5 locally on LFM3 1.7B LoRA+rows
checkpoints, reusing the trajectory segmentation, repair-turn hygiene, dense teacher-likelihood
reward, anti-echo penalty, leverage filtering, and two-pass masked array builder directly from
``scripts/neuralese_data/tinker_segmented_distill.py``:

  1. **Fail-Closed Teacher Trace Harvest:**
     Scans verified passing teacher trajectories across coding and broad domains
     (``converted/executor_rollouts.jsonl``, ``exports/executor_trajectories.jsonl``,
     ``exports/architect_trajectories.jsonl``, ``converted/opsd_twins.jsonl``), strictly requiring
     ``split == "train"``, passing outcome, teacher model match, and zero collision with
     ``load_held_exclusions()`` (held-v2/v3/v4 manifests + ``training/source-split-reservations.json``
     + ``training/public-10x-benchmark-exclusions.json``).
  2. **Local On-Policy E-Step:**
     Renders observable history ``h_t`` with LFM3's tokenizer & chat template ending at the
     assistant ``<think>`` prefix, samples ``K`` on-policy reasoning traces ``r_t^(k)`` from LFM3
     (stopping cleanly at ``</think>``), appends Inkling's verified teacher action tokens ``a_t*``,
     scores ``mean log P_LFM3(a_t* | h_t, r_t^(k))`` in one batched ``torch.no_grad()`` pass, and
     filters trivial actions and flat groups.
  3. **Local Exact Two-Pass Masked M-Step:**
     - **Pass 1 (GSPO on ``<think>`` tokens ONLY):** sequence-level clipped importance ratio with
       group-normalized advantages and optional KL anchor to the reference checkpoint, with
       strictly ``0.0`` loss weight on ``h_t`` and ``a_t*``.
     - **Pass 2 (Masked CE on ``a_t*`` tokens ONLY):** conditioned on top-1 highest-reward sampled
       thought ``r_t^(k*)``, scaled by ``--action-weight``, with strictly ``0.0`` loss weight on
       ``h_t`` and ``<think>``, applied only when ``seg.include_action_nll`` is True.
"""
from __future__ import annotations

import argparse
import contextlib
import copy
import glob
import gzip
import inspect
import json
import math
import random
import sys
import time
from pathlib import Path
from typing import Any, Mapping, Sequence

import torch
import torch.nn.functional as F

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
for _p in (str(REPO / 'training' / 'neuralese'), str(REPO / 'scripts'), str(REPO), str(HERE)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from convert_evolve_streams import _build_rollout_turns, _load_extra_exclusions  # noqa: E402
from ingest_evolve_tasks import load_held_exclusions  # noqa: E402
from natlang_neuralese.common.hashing import sha256_file_hex  # noqa: E402
from natlang_neuralese.common.jsonio import write_json_durable  # noqa: E402
from tinker_segmented_distill import (  # noqa: E402
    DEFAULT_CE_FALLBACK_MAX_LOGPROB,
    ScoredThought,
    SegmentedTurn,
    build_action_ce_specs,
    build_two_pass_masked_arrays,
    extract_segments_from_trajectory,
    filter_and_normalize_thought_group,
    load_visit_ledger,
    ngram_echo_overlap,
    resolve_sample_max_thought_tokens,
    save_visit_ledger,
    score_sampled_thought,
    segment_key,
    strip_reasoning_from_message,
)

MAX_ALLOWED_EPOCHS = 2
_RUN_SOURCE_RELPATHS: tuple[tuple[str, str], ...] = (
    ('converted/executor_rollouts.jsonl', 'converted_executor_rollouts'),
    ('converted/executor_teacher_distill_traces.jsonl', 'converted_teacher_distill'),
    ('converted/architect_distill_traces.jsonl', 'converted_architect_distill'),
    ('exports/executor_trajectories.jsonl', 'exports_executor_trajectories'),
    ('exports/architect_trajectories.jsonl', 'exports_architect_trajectories'),
    ('converted/opsd_twins.jsonl', 'converted_opsd_twins'),
    ('recorded-rollouts.jsonl', 'tinker_recorded_rollouts'),
    ('evolve-opsd-twins.jsonl', 'tinker_opsd_twins'),
)


def load_verified_exclusions(
    held_manifests: Sequence[str] = (),
    extra_exclusions_path: Path | None = None,
    *,
    allow_unverified: bool = False,
) -> tuple[frozenset[str], list[str]]:
    """Fail-closed union of held-v2/v3/v4 manifests, source-split reservations, and public-10x benchmark exclusions."""
    try:
        ids, sources = load_held_exclusions(list(held_manifests) if held_manifests else None)
        merged = {str(x) for x in ids if x}
        seen_sources = {str(Path(s).resolve()) for s in sources}

        # Also unite every registered held-eval* manifest & reservation (held-v2 via held-v3 also_excludes,
        # held-v3, held-inv, held-v4, and held-v4 reservations) via the canonical data registry.
        if not held_manifests:
            from natlang_neuralese.rl import held_eval

            for _role, mpath in held_eval.held_manifests():
                mp = Path(mpath)
                if not mp.is_file():
                    continue
                resolved = str(mp.resolve())
                if resolved in seen_sources:
                    continue
                seen_sources.add(resolved)
                raw = json.loads(mp.read_text(encoding='utf-8'))
                if raw.get('schema') == held_eval.RESERVATIONS_SCHEMA:
                    for g in raw.get('groups') or ():
                        if g:
                            merged.add(str(g))
                else:
                    merged.update(str(x) for x in held_eval.exclusion_ids(mp) if x)
                    for g in raw.get('excluded_split_groups') or ():
                        if g:
                            merged.add(str(g))
                sources.append(str(mp))

        if extra_exclusions_path is not None:
            merged.update(_load_extra_exclusions(Path(extra_exclusions_path)))
            sources.append(str(extra_exclusions_path))
        if not merged and not allow_unverified:
            raise RuntimeError('load_held_exclusions returned an empty exclusion set')
        return frozenset(merged), sources
    except Exception as exc:
        if allow_unverified:
            return frozenset(), []
        raise RuntimeError(
            f'Refusing local LFM3 segmented reasoning RL without verified held exclusions: {exc}'
        ) from exc


def _record_is_excluded(rec: Mapping[str, Any], excluded: frozenset[str]) -> tuple[bool, str]:
    """Fail-closed split and held-out exclusion check across snake_case and camelCase evolve schemas."""
    split_val = rec.get('split')
    norm_split = str(split_val).strip().lower() if split_val is not None else ''
    if norm_split != 'train':
        return True, 'non_train'
    if not excluded:
        return False, ''
    for key in (
        'task_id', 'taskId', 'id', 'episode_id', 'attemptId', 'workflow_id',
        'source_group', 'sourceGroup', 'group', 'task_family', 'taskFamily',
    ):
        val = rec.get(key)
        if val is not None and str(val) in excluded:
            return True, 'excluded'
    for list_key in ('source_groups', 'sourceGroups', 'source_ids', 'sourceIds', 'task_ids', 'taskIds'):
        vals = rec.get(list_key)
        if isinstance(vals, (list, tuple, set)) and any(str(v) in excluded for v in vals if v):
            return True, 'excluded'
    return False, ''


def _matches_teacher_filter(
    model_id: str | None,
    teacher_filter: str,
    *,
    stronger_assisted: bool = False,
    fallback_hint: str = '',
) -> bool:
    """Match a trajectory's model identifier against ``--teacher-filter``."""
    filt = str(teacher_filter or '').strip().lower()
    if filt in ('', '*', 'any', 'all'):
        return True
    mid = str(model_id or '').strip().lower()
    hint = str(fallback_hint or '').strip().lower()
    if filt in ('non-lfm3', 'not-lfm3', 'non_lfm3'):
        if stronger_assisted:
            return True
        probe = mid or hint
        return bool(probe) and ('lfm3' not in probe)
    tokens = [tok.strip() for tok in filt.split(',') if tok.strip()]
    if mid:
        if any(tok in mid for tok in tokens):
            return True
        if stronger_assisted and 'lfm3' not in mid:
            return True
        return False
    if stronger_assisted:
        return True
    return bool(hint) and any(tok in hint for tok in tokens)


def _discover_source_files(
    in_runs: Sequence[str | Path] = (),
    in_globs: Sequence[str] = (),
    in_jsonls: Sequence[str | Path] = (),
) -> list[Path]:
    """Expand ``--in-runs``, ``--in-glob``, and ``--in-jsonl`` into an ordered, deduplicated JSONL list."""
    candidates: list[Path] = []
    expanded: list[Path] = []
    for raw in in_runs:
        expanded.append(Path(raw))
    for pattern in in_globs:
        matches = sorted(glob.glob(str(pattern)))
        for match in matches:
            expanded.append(Path(match))

    def _collect_run_dir(run_dir: Path) -> None:
        for rel, _kind in _RUN_SOURCE_RELPATHS:
            fp = run_dir / rel
            if fp.parent.is_dir():
                for part in sorted(fp.parent.glob(f'{fp.stem}.part-*.jsonl.gz')):
                    if part.is_file():
                        candidates.append(part)
            for cand in (fp, Path(f'{fp}.gz')):
                if cand.is_file():
                    candidates.append(cand)
                    break

    def _is_run_leaf(d: Path) -> bool:
        return (
            (d / 'converted').is_dir()
            or (d / 'exports').is_dir()
            or (d / 'recorded-rollouts.jsonl').is_file()
            or (d / 'recorded-rollouts.jsonl.gz').is_file()
            or any(d.glob('recorded-rollouts.part-*.jsonl.gz'))
            or (d / 'evolve-opsd-twins.jsonl').is_file()
            or any(d.glob('evolve-opsd-twins.part-*.jsonl.gz'))
        )

    for item in expanded:
        if item.is_file():
            candidates.append(item)
            continue
        if not item.is_dir():
            continue
        if _is_run_leaf(item):
            _collect_run_dir(item)
        else:
            # Bounded 1-level scan of a batch parent directory (never recursive crawl).
            for child in sorted(item.iterdir()):
                if child.is_dir() and _is_run_leaf(child):
                    _collect_run_dir(child)

    for raw in in_jsonls:
        p = Path(raw)
        if p.is_file():
            candidates.append(p)

    seen: set[Path] = set()
    ordered: list[Path] = []
    for path in candidates:
        resolved = path.resolve()
        if resolved not in seen:
            seen.add(resolved)
            ordered.append(path)
    return ordered


def _normalize_record_to_rollout(
    rec: Mapping[str, Any],
    *,
    source_path: Path,
    attempt_model_map: Mapping[str, str],
) -> tuple[dict[str, Any] | None, str | None, bool, str]:
    """Convert any supported evolve JSONL record into a ``natlang.rollout/1`` episode (or None if non-passing).

    Returns ``(episode_dict, model_id, stronger_assisted, domain)``.
    """
    schema = str(rec.get('schema') or '').strip()
    domain = str(rec.get('domain') or rec.get('workflow_id') or rec.get('taskFamily') or 'unknown').strip() or 'unknown'

    # 1. Native converted rollout (`converted/executor_rollouts.jsonl`, `architect_distill_traces.jsonl`, etc.)
    if schema == 'natlang.rollout/1':
        model_id = (
            rec.get('model_id')
            or rec.get('teacher_model_id')
            or rec.get('architect_model_id')
            or rec.get('modelId')
            or rec.get('model')
        )
        stronger = bool(rec.get('stronger_model_assisted') or rec.get('strongerModelAssisted'))
        if not rec.get('passed') or rec.get('critical_failure') or rec.get('timed_out'):
            return None, str(model_id or ''), stronger, domain
        return dict(rec), str(model_id or ''), stronger, domain

    # 2. Raw Executor export (`exports/executor_trajectories.jsonl`)
    if schema == 'natlang.train.executor/v1' or ('trajectory' in rec and 'attemptId' in rec and 'admitted' not in rec):
        model_id = rec.get('modelId') or rec.get('model_id') or rec.get('model')
        stronger = bool(rec.get('strongerModelAssisted') or rec.get('stronger_model_assisted'))
        if not rec.get('passed') or rec.get('criticalFailure') or rec.get('timedOut'):
            return None, str(model_id or ''), stronger, domain
        raw_turns = rec.get('trajectory') or ()
        turns, _ = _build_rollout_turns(raw_turns, root_call_id=rec.get('callId'))
        if not turns:
            return None, str(model_id or ''), stronger, domain
        task_id = str(rec.get('taskId') or rec.get('task_id') or 'task')
        ep = {
            'schema': 'natlang.rollout/1',
            'episode_id': str(rec.get('attemptId') or rec.get('episode_id') or task_id),
            'task_id': task_id,
            'workflow_id': str(rec.get('taskFamily') or domain),
            'source_group': str(rec.get('sourceGroup') or rec.get('source_group') or task_id),
            'domain': domain,
            'split': rec.get('split'),
            'passed': True,
            'timed_out': False,
            'episode_val_score': float(rec['reward']) if rec.get('reward') is not None else 1.0,
            'model_id': str(model_id or ''),
            'turns': turns,
        }
        return ep, str(model_id or ''), stronger, domain

    # 3. Raw Architect export (`exports/architect_trajectories.jsonl`)
    if schema == 'natlang.train.architect/v1' or 'architectModelId' in rec:
        model_id = rec.get('architectModelId') or rec.get('modelId') or rec.get('model_id')
        stronger = bool(rec.get('usedStrongerModel'))
        if not rec.get('admitted') or rec.get('criticalFailure'):
            return None, str(model_id or ''), stronger, domain
        raw_turns = rec.get('trajectory') or ()
        turns, _ = _build_rollout_turns(raw_turns, root_call_id=rec.get('callId'))
        if not turns:
            return None, str(model_id or ''), stronger, domain
        task_id = str(rec.get('taskId') or rec.get('task_id') or 'task')
        ep_id = str(rec.get('attemptId') or rec.get('callId') or f'arch:{task_id}')
        score_raw = rec.get('afterScore')
        ep = {
            'schema': 'natlang.rollout/1',
            'episode_id': ep_id,
            'task_id': task_id,
            'workflow_id': f'{domain}:architect',
            'source_group': str(rec.get('sourceGroup') or rec.get('source_group') or task_id),
            'domain': domain,
            'split': rec.get('split'),
            'passed': True,
            'timed_out': False,
            'episode_val_score': float(score_raw) if score_raw is not None else 1.0,
            'model_id': str(model_id or ''),
            'turns': turns,
        }
        return ep, str(model_id or ''), stronger, domain

    # 4. OPSD verifier-diff twins (`converted/opsd_twins.jsonl`): ONLY verified passing retry turns!
    if schema == 'natlang.opsd-evolve-twin/1' or 'verified_retry_turns' in rec:
        retry_id = rec.get('verified_retry_attempt_id')
        raw_retry = rec.get('verified_retry_turns') or ()
        if not retry_id or not isinstance(raw_retry, list) or not raw_retry:
            return None, '', False, domain
        verified_turns: list[dict[str, Any]] = []
        for idx, t in enumerate(raw_retry):
            if not isinstance(t, Mapping) or t.get('verified') is not True:
                continue
            prompt_msgs = list(t.get('prompt') or t.get('messages') or ())
            target = t.get('target')
            if not prompt_msgs or not isinstance(target, Mapping):
                continue
            verified_turns.append({
                'turn_index': int(t.get('turn_index', idx)),
                'invocation_id': str(t.get('invocation_id') or 'root'),
                'invocation_role': 'root',
                'messages': prompt_msgs,
                'tools': list(t.get('tools') or ()),
                'target': dict(target),
                'truncated': False,
                'is_decision_score': False,
            })
        if not verified_turns:
            return None, '', False, domain
        model_id = (
            attempt_model_map.get(str(retry_id))
            or rec.get('model_id')
            or rec.get('teacher_model_id')
            or ''
        )
        task_id = str(rec.get('task_id') or 'task')
        ep = {
            'schema': 'natlang.rollout/1',
            'episode_id': str(retry_id),
            'task_id': task_id,
            'workflow_id': f'{domain}:opsd_retry',
            'source_group': str(rec.get('source_group') or task_id),
            'domain': domain,
            'split': rec.get('split'),
            'passed': True,
            'timed_out': False,
            'episode_val_score': 1.0,
            'model_id': str(model_id),
            'turns': verified_turns,
        }
        return ep, str(model_id), False, domain

    # 5. Generic chat-messages trajectory fallback (e.g. unit tests or distilled traces)
    if isinstance(rec.get('messages'), list) and rec['messages']:
        model_id = rec.get('model_id') or rec.get('teacher_model_id') or rec.get('modelId') or rec.get('model')
        stronger = bool(rec.get('stronger_model_assisted') or rec.get('strongerModelAssisted'))
        if rec.get('passed') is False or rec.get('timed_out'):
            return None, str(model_id or ''), stronger, domain
        return dict(rec), str(model_id or ''), stronger, domain

    return None, '', False, domain


def harvest_teacher_segments(
    *,
    in_runs: Sequence[str | Path] = (),
    in_globs: Sequence[str] = (),
    in_jsonls: Sequence[str | Path] = (),
    teacher_filter: str = 'inkling',
    min_val_score: float = 0.5,
    excluded: frozenset[str] = frozenset(),
    exclusion_sources: Sequence[str] = (),
) -> tuple[list[SegmentedTurn], dict[str, str], dict[str, Any]]:
    """Harvest verified passing teacher segments across coding & broad domains with fail-closed exclusions."""
    files = _discover_source_files(in_runs=in_runs, in_globs=in_globs, in_jsonls=in_jsonls)
    segments: list[SegmentedTurn] = []
    domain_by_key: dict[str, str] = {}
    seen_segment_keys: set[str] = set()
    seen_episodes: set[str] = set()
    attempt_model_map: dict[str, str] = {}

    segments_by_domain: dict[str, int] = {}
    episodes_by_domain: dict[str, int] = {}
    segments_by_model: dict[str, int] = {}
    counts: dict[str, int] = {
        'files_scanned': len(files),
        'rows_read': 0,
        'episodes_harvested': 0,
        'segments_total': 0,
        'action_nll_included': 0,
        'broken_edits_masked': 0,
        'repair_turns': 0,
        'dropped_excluded': 0,
        'dropped_non_train': 0,
        'dropped_failed': 0,
        'dropped_teacher_filter': 0,
        'dropped_duplicate_episode': 0,
        'dropped_low_score_or_empty': 0,
    }

    for path in files:
        # Infer run hint from path (useful for opsd_twins whose parent run is e.g. run-tinker-step39-*)
        path_hint = str(path.parent.parent.name if path.parent.name in ('converted', 'exports') else path.parent.name)
        if 'tinker' in path_hint.lower() and 'inkling' not in path_hint.lower():
            path_hint = f'{path_hint} inkling'
        opener = gzip.open if path.suffix.lower() == '.gz' else open
        with opener(path, 'rt', encoding='utf-8', newline='\n') as fh:
            for line in fh:
                line = line.strip()
                if not line:
                    continue
                counts['rows_read'] += 1
                rec = json.loads(line)

                # Index attemptId -> modelId for downstream opsd_twins lookup before filtering.
                rec_ep_id = rec.get('episode_id') or rec.get('attemptId')
                rec_model = rec.get('model_id') or rec.get('modelId') or rec.get('architectModelId')
                if rec_ep_id and rec_model:
                    attempt_model_map[str(rec_ep_id)] = str(rec_model)

                is_blocked, reason = _record_is_excluded(rec, excluded)
                if is_blocked:
                    if reason == 'non_train':
                        counts['dropped_non_train'] += 1
                    else:
                        counts['dropped_excluded'] += 1
                    continue

                ep, model_id, stronger, domain = _normalize_record_to_rollout(
                    rec,
                    source_path=path,
                    attempt_model_map=attempt_model_map,
                )
                if ep is None:
                    counts['dropped_failed'] += 1
                    continue

                if not _matches_teacher_filter(
                    model_id,
                    teacher_filter,
                    stronger_assisted=stronger,
                    fallback_hint=path_hint,
                ):
                    counts['dropped_teacher_filter'] += 1
                    continue

                ep_id = str(ep.get('episode_id') or ep.get('id') or '')
                if ep_id and ep_id in seen_episodes:
                    counts['dropped_duplicate_episode'] += 1
                    continue

                extracted = extract_segments_from_trajectory(
                    ep,
                    min_val_score=float(min_val_score),
                    excluded=excluded,
                )
                if not extracted:
                    counts['dropped_low_score_or_empty'] += 1
                    continue

                added_here = 0
                for seg in extracted:
                    skey = segment_key(seg)
                    if skey in seen_segment_keys:
                        continue
                    seen_segment_keys.add(skey)
                    segments.append(seg)
                    domain_by_key[skey] = domain
                    added_here += 1
                    counts['segments_total'] += 1
                    if seg.include_action_nll:
                        counts['action_nll_included'] += 1
                    else:
                        counts['broken_edits_masked'] += 1
                    if seg.is_repair_turn:
                        counts['repair_turns'] += 1
                    segments_by_domain[domain] = segments_by_domain.get(domain, 0) + 1
                    m_label = model_id or 'inferred-teacher'
                    segments_by_model[m_label] = segments_by_model.get(m_label, 0) + 1

                if added_here > 0:
                    if ep_id:
                        seen_episodes.add(ep_id)
                    counts['episodes_harvested'] += 1
                    episodes_by_domain[domain] = episodes_by_domain.get(domain, 0) + 1

    summary = {
        **counts,
        'teacher_filter': teacher_filter,
        'min_val_score': float(min_val_score),
        'exclusion_count': len(excluded),
        'exclusion_sources': list(exclusion_sources),
        'segments_by_domain': dict(sorted(segments_by_domain.items())),
        'episodes_by_domain': dict(sorted(episodes_by_domain.items())),
        'segments_by_model': dict(sorted(segments_by_model.items())),
    }
    return segments, domain_by_key, summary


def _normalize_chat_message_for_lfm3(msg: Mapping[str, Any]) -> dict[str, Any]:
    """Strip reasoning and parse JSON-encoded OpenAI tool call arguments into dicts for LFM3's Jinja template."""
    out = copy.deepcopy(strip_reasoning_from_message(msg))
    tcs = out.get('tool_calls')
    if isinstance(tcs, list):
        for tc in tcs:
            fn = tc.get('function') if isinstance(tc, dict) else None
            if isinstance(fn, dict) and isinstance(fn.get('arguments'), str):
                raw_args = fn['arguments']
                try:
                    parsed = json.loads(raw_args)
                    fn['arguments'] = parsed if isinstance(parsed, dict) else {'_value': parsed}
                except Exception:
                    fn['arguments'] = {'_raw': raw_args}
    return out


def _resolve_special_token_id(tokenizer: Any, token: str) -> int | None:
    if hasattr(tokenizer, 'get_vocab'):
        vocab = tokenizer.get_vocab()
        if isinstance(vocab, Mapping) and token in vocab:
            return int(vocab[token])
    if hasattr(tokenizer, 'convert_tokens_to_ids'):
        try:
            tid = tokenizer.convert_tokens_to_ids(token)
            if isinstance(tid, int) and tid >= 0:
                unk = getattr(tokenizer, 'unk_token_id', None)
                if unk is None or tid != unk or token == getattr(tokenizer, 'unk_token', None):
                    return int(tid)
        except Exception:
            pass
    return None


def _turn_end_ids(tokenizer: Any) -> set[int]:
    ends: set[int] = set()
    for tok in ('<|im_end|>', '<|endoftext|>'):
        tid = _resolve_special_token_id(tokenizer, tok)
        if tid is not None:
            ends.add(tid)
    eos = getattr(tokenizer, 'eos_token_id', None)
    if isinstance(eos, int) and eos >= 0:
        ends.add(eos)
    elif isinstance(eos, (list, tuple, set)):
        ends.update(int(x) for x in eos if isinstance(x, int) and x >= 0)
    return ends


def render_lfm3_segment(
    segment: SegmentedTurn,
    tokenizer: Any,
    *,
    max_prompt_tokens: int = 12288,
) -> tuple[list[int], list[int], str] | None:
    """Render ``h_t`` ending at LFM3's ``<think>`` prefix and extract post-``</think>`` teacher action ``a_t*``."""
    vocab_size = max(int(getattr(tokenizer, 'vocab_size', 0)), len(tokenizer) if hasattr(tokenizer, '__len__') else 0)
    think_open_id = _resolve_special_token_id(tokenizer, '<think>')
    think_close_id = _resolve_special_token_id(tokenizer, '</think>')
    end_ids = _turn_end_ids(tokenizer)

    msgs = [_normalize_chat_message_for_lfm3(m) for m in segment.history_messages]
    target = _normalize_chat_message_for_lfm3(segment.teacher_action)
    target.setdefault('role', 'assistant')
    tools = list(segment.tools) if segment.tools else None

    if hasattr(tokenizer, 'apply_chat_template') and getattr(tokenizer, 'chat_template', None):
        try:
            prompt_text = tokenizer.apply_chat_template(
                msgs,
                tools=tools,
                tokenize=False,
                add_generation_prompt=True,
            )
            full_text = tokenizer.apply_chat_template(
                [*msgs, target],
                tools=tools,
                tokenize=False,
                add_generation_prompt=False,
            )
        except Exception:
            return None
        if not isinstance(prompt_text, str) or not isinstance(full_text, str):
            return None
        if not full_text.startswith(prompt_text):
            return None
        completion_text = full_text[len(prompt_text):]
        # Ensure the generation prompt ends with `<think>` (LFM3 opens `<think>` in its template).
        if not prompt_text.rstrip('\n').endswith('<think>'):
            if completion_text.startswith('<think>'):
                prompt_text = prompt_text + '<think>'
                completion_text = completion_text[len('<think>'):]
            elif think_open_id is not None:
                prompt_text = prompt_text + '<think>'
        # Strip the template's empty `</think>` prefix from the teacher action (student supplies `r_t^(k)</think>`).
        if completion_text.startswith('</think>'):
            completion_text = completion_text[len('</think>'):]
        prompt_ids = [int(t) for t in tokenizer.encode(prompt_text, add_special_tokens=False)]
        action_ids = [int(t) for t in tokenizer.encode(completion_text, add_special_tokens=False)]
    else:
        prompt_text = json.dumps(
            {'messages': msgs, 'tools': tools or []},
            ensure_ascii=False,
            sort_keys=True,
        )
        action_text_raw = json.dumps(target, ensure_ascii=False, sort_keys=True)
        prompt_ids = [int(t) for t in tokenizer.encode(prompt_text, add_special_tokens=False)]
        if think_open_id is not None and (not prompt_ids or prompt_ids[-1] != think_open_id):
            prompt_ids.append(think_open_id)
        action_ids = [int(t) for t in tokenizer.encode(action_text_raw, add_special_tokens=False)]
        eos = getattr(tokenizer, 'eos_token_id', None)
        if isinstance(eos, int) and eos >= 0 and (not action_ids or action_ids[-1] != eos):
            action_ids.append(eos)

    # Strip leading `</think>` token if tokenizer emitted it separately.
    if think_close_id is not None and action_ids and action_ids[0] == think_close_id:
        action_ids = action_ids[1:]

    # Trim trailing template separators after the first turn-end token (matches exp0_sft.mask_after_end).
    if end_ids:
        for i, tid in enumerate(action_ids):
            if tid in end_ids:
                action_ids = action_ids[: i + 1]
                break

    if not prompt_ids or not action_ids:
        return None
    if vocab_size > 0 and (
        max(prompt_ids) >= vocab_size
        or max(action_ids) >= vocab_size
        or min(prompt_ids) < 0
        or min(action_ids) < 0
    ):
        return None
    if max_prompt_tokens > 0 and len(prompt_ids) + len(action_ids) > int(max_prompt_tokens):
        return None

    action_text = (
        tokenizer.decode(action_ids, skip_special_tokens=True)
        if hasattr(tokenizer, 'decode')
        else json.dumps(target, ensure_ascii=False, sort_keys=True)
    )
    return prompt_ids, action_ids, action_text


def _is_lfm3_learner(obj: Any) -> bool:
    return hasattr(obj, 'bundles') and hasattr(obj, 'target_map') and hasattr(obj, 'model')


def _resolve_module(root: torch.nn.Module, dotted_name: str) -> torch.nn.Module:
    cur: Any = root
    for part in dotted_name.split('.'):
        cur = getattr(cur, part)
    return cur


@contextlib.contextmanager
def attached_generation_policy(model_or_learner: Any):
    """Temporarily attach LFM3 LoRA forward hooks + trainable rows onto HF ``model`` for KV-cached sampling."""
    if not _is_lfm3_learner(model_or_learner):
        model = model_or_learner
        was_training = bool(model.training)
        model.eval()
        try:
            yield model
        finally:
            if was_training:
                model.train()
        return

    learner = model_or_learner
    model = learner.model
    was_training = bool(model.training)
    prev_use_cache = getattr(model.config, 'use_cache', False)
    handles: list[Any] = []
    saved_emb_rows: torch.Tensor | None = None
    saved_row_ids: torch.Tensor | None = None

    try:
        for param_name, (layer_idx, _kind, short_name) in learner.target_map.items():
            leaf = getattr(learner.bundles[layer_idx], short_name)
            if leaf is None:
                continue
            mod_name = param_name[:-len('.weight')] if param_name.endswith('.weight') else param_name
            mod = _resolve_module(model, mod_name)
            scale = float(leaf.scale)

            def _make_hook(a_t: torch.Tensor, b_t: torch.Tensor, s: float):
                def _hook(_module, inputs, output):
                    x = inputs[0]
                    a_cast = a_t.to(device=x.device, dtype=x.dtype)
                    b_cast = b_t.to(device=x.device, dtype=x.dtype)
                    delta = F.linear(F.linear(x, a_cast), b_cast)
                    return (output.float() + s * delta.float()).to(output.dtype)
                return _hook

            handles.append(mod.register_forward_hook(_make_hook(leaf.a.detach(), leaf.b.detach(), scale)))

        if learner.trainable_rows is not None:
            emb = model.model.embed_tokens.weight
            saved_row_ids = learner.trainable_rows.token_ids.to(device=emb.device, dtype=torch.long)
            saved_emb_rows = emb.detach().index_select(0, saved_row_ids).clone()
            with torch.no_grad():
                emb.index_copy_(0, saved_row_ids, learner.trainable_rows.rows.detach().to(device=emb.device, dtype=emb.dtype))

        model.config.use_cache = True
        model.eval()
        yield model
    finally:
        for h in handles:
            h.remove()
        if saved_emb_rows is not None and saved_row_ids is not None:
            with torch.no_grad():
                model.model.embed_tokens.weight.index_copy_(0, saved_row_ids, saved_emb_rows)
        model.config.use_cache = prev_use_cache
        if was_training:
            model.train()


def _sample_next_token_top_p(
    logits: torch.Tensor,
    *,
    temperature: float,
    top_p: float,
    generator: torch.Generator | None = None,
) -> torch.Tensor:
    """Sample one next token per row from ``logits`` ``[B, V]`` using temperature + top-p nucleus filtering."""
    if temperature <= 0.0:
        return torch.argmax(logits, dim=-1, keepdim=True)
    scaled = logits.float() / float(temperature)
    if 0.0 < float(top_p) < 1.0:
        sorted_logits, sorted_indices = torch.sort(scaled, descending=True, dim=-1)
        sorted_probs = F.softmax(sorted_logits, dim=-1)
        cum_probs = torch.cumsum(sorted_probs, dim=-1)
        remove = cum_probs > float(top_p)
        # Always keep at least the top-1 token and the token crossing top_p.
        remove[..., 1:] = remove[..., :-1].clone()
        remove[..., 0] = False
        sorted_logits = sorted_logits.masked_fill(remove, float('-inf'))
        probs_sorted = F.softmax(sorted_logits, dim=-1)
        sampled_sorted = torch.multinomial(probs_sorted, num_samples=1, generator=generator)
        return sorted_indices.gather(-1, sampled_sorted)
    probs = F.softmax(scaled, dim=-1)
    return torch.multinomial(probs, num_samples=1, generator=generator)


def _model_device(model_or_learner: Any) -> torch.device:
    if _is_lfm3_learner(model_or_learner):
        return model_or_learner.device
    return next(model_or_learner.parameters()).device


@torch.no_grad()
def sample_thoughts_local(
    model_or_learner: Any,
    prompt_ids: Sequence[int],
    tokenizer: Any,
    *,
    group_size: int = 4,
    temperature: float = 0.7,
    top_p: float = 0.95,
    max_thought_tokens: int = 512,
    sample_max_thought_tokens: int | None = None,
    require_closed_think: bool = True,
    generator: torch.Generator | None = None,
) -> tuple[list[tuple[list[int], list[float], str]], int]:
    """On-policy batched KV-cached E-step sampling of ``K`` ``<think>`` traces stopping cleanly at ``</think>``.

    Returns ``(sampled_thoughts, unclosed_count)`` where each item is
    ``(thought_token_ids, old_logprobs, thought_text_without_close_tag)``.
    """
    k = max(1, int(group_size))
    max_steps = max(
        1,
        int(sample_max_thought_tokens)
        if (sample_max_thought_tokens is not None and int(sample_max_thought_tokens) > 0)
        else int(max_thought_tokens),
    )
    think_close_id = _resolve_special_token_id(tokenizer, '</think>')
    end_ids = _turn_end_ids(tokenizer)
    if think_close_id is not None:
        end_ids.discard(think_close_id)
    pad_fill = think_close_id if think_close_id is not None else (next(iter(end_ids), 0))

    device = _model_device(model_or_learner)
    prompt_t = torch.tensor(list(prompt_ids), dtype=torch.long, device=device).unsqueeze(0).expand(k, -1).contiguous()

    thoughts_toks: list[list[int]] = [[] for _ in range(k)]
    thoughts_lps: list[list[float]] = [[] for _ in range(k)]
    closed = [False] * k
    finished = [False] * k

    with attached_generation_policy(model_or_learner) as model:
        fwd_params = inspect.signature(model.forward).parameters
        supports_cache = 'use_cache' in fwd_params and 'past_key_values' in fwd_params
        supports_logits_to_keep = 'logits_to_keep' in fwd_params

        past_kv = None
        cur_input = prompt_t
        for _step in range(max_steps):
            kwargs: dict[str, Any] = {'input_ids': cur_input}
            if supports_cache:
                kwargs['use_cache'] = True
                if past_kv is not None:
                    kwargs['past_key_values'] = past_kv
            if supports_logits_to_keep:
                kwargs['logits_to_keep'] = 1
            out = model(**kwargs)
            logits = out.logits[:, -1, :]
            if supports_cache:
                past_kv = getattr(out, 'past_key_values', None)

            # Exact T=1 policy log-probs so initial on-policy importance ratio is identically 1.0.
            full_logprobs = F.log_softmax(logits.float(), dim=-1)
            next_tok = _sample_next_token_top_p(
                logits,
                temperature=float(temperature),
                top_p=float(top_p),
                generator=generator,
            )
            chosen_lp = full_logprobs.gather(-1, next_tok).squeeze(-1).tolist()
            chosen_ids = next_tok.squeeze(-1).tolist()

            feed_ids: list[int] = []
            for i in range(k):
                if finished[i]:
                    feed_ids.append(int(pad_fill))
                    continue
                tid = int(chosen_ids[i])
                lp = float(chosen_lp[i])
                if think_close_id is not None and tid == think_close_id:
                    thoughts_toks[i].append(tid)
                    thoughts_lps[i].append(lp)
                    closed[i] = True
                    finished[i] = True
                elif tid in end_ids:
                    finished[i] = True
                else:
                    thoughts_toks[i].append(tid)
                    thoughts_lps[i].append(lp)
                feed_ids.append(tid)

            if all(finished):
                break
            next_col = torch.tensor(feed_ids, dtype=torch.long, device=device).unsqueeze(1)
            if supports_cache and past_kv is not None:
                cur_input = next_col
            else:
                cur_input = torch.cat([cur_input, next_col], dim=1)

    results: list[tuple[list[int], list[float], str]] = []
    unclosed_count = 0
    for i in range(k):
        toks = thoughts_toks[i]
        lps = thoughts_lps[i]
        if not toks or len(toks) != len(lps):
            unclosed_count += 1
            continue
        if require_closed_think and think_close_id is not None and not closed[i]:
            unclosed_count += 1
            continue
        body_toks = toks[:-1] if (think_close_id is not None and toks[-1] == think_close_id) else toks
        th_text = tokenizer.decode(body_toks, skip_special_tokens=True) if hasattr(tokenizer, 'decode') else ''
        results.append((toks, lps, th_text))
    return results, unclosed_count


@torch.no_grad()
def score_thoughts_local(
    model_or_learner: Any,
    prompt_ids: Sequence[int],
    sampled_thoughts: Sequence[tuple[Sequence[int], Sequence[float], str]],
    action_ids: Sequence[int],
    action_text: str,
    *,
    max_thought_tokens: int = 512,
    lambda_len: float = 0.002,
    lambda_echo: float = 1.5,
) -> list[ScoredThought]:
    """Score all ``K`` sampled thoughts in a single batched ``torch.no_grad()`` teacher-action forward pass."""
    if not sampled_thoughts or not action_ids:
        return []
    device = _model_device(model_or_learner)
    p_ids = [int(t) for t in prompt_ids]
    a_ids = [int(t) for t in action_ids]
    n_act = len(a_ids)
    seqs = [p_ids + [int(t) for t in th_toks] + a_ids for th_toks, _, _ in sampled_thoughts]

    action_lps_per_sample: list[list[float]] = []
    if _is_lfm3_learner(model_or_learner):
        from natlang_neuralese.train import lfm3_fast

        learner = model_or_learner
        lengths = [len(s) for s in seqs]
        packed_ids = torch.tensor([tok for s in seqs for tok in s], dtype=torch.long, device=device)
        positions: list[int] = []
        targets: list[int] = []
        offset = 0
        for s in seqs:
            act_start = len(s) - n_act
            positions.extend(range(offset + act_start - 1, offset + len(s) - 1))
            targets.extend(a_ids)
            offset += len(s)
        pos_t = torch.tensor(positions, dtype=torch.long, device=device)
        tgt_t = torch.tensor(targets, dtype=torch.long, device=device)
        flat_lps = lfm3_fast.token_logprobs(
            learner.model,
            packed_ids,
            pos_t,
            tgt_t,
            lengths=lengths,
            adapters=learner.bundles,
            trainable_rows=learner.trainable_rows,
            fp8_base=learner.fp8_base,
        ).tolist()
        for i in range(len(seqs)):
            action_lps_per_sample.append([float(x) for x in flat_lps[i * n_act : (i + 1) * n_act]])
    else:
        model = model_or_learner
        was_training = bool(model.training)
        model.eval()
        try:
            max_len = max(len(s) for s in seqs)
            batch_ids = torch.zeros((len(seqs), max_len), dtype=torch.long, device=device)
            attn_mask = torch.zeros((len(seqs), max_len), dtype=torch.long, device=device)
            for i, s in enumerate(seqs):
                batch_ids[i, : len(s)] = torch.tensor(s, dtype=torch.long, device=device)
                attn_mask[i, : len(s)] = 1
            fwd_params = inspect.signature(model.forward).parameters
            out = model(input_ids=batch_ids, attention_mask=attn_mask) if 'attention_mask' in fwd_params else model(input_ids=batch_ids)
            logits = out.logits.float()
            for i, s in enumerate(seqs):
                act_start = len(s) - n_act
                act_logits = logits[i, act_start - 1 : len(s) - 1, :]
                act_logprobs = F.log_softmax(act_logits, dim=-1)
                tgt = torch.tensor(a_ids, dtype=torch.long, device=device)
                gathered = act_logprobs.gather(-1, tgt.unsqueeze(-1)).squeeze(-1).tolist()
                action_lps_per_sample.append([float(x) for x in gathered])
        finally:
            if was_training:
                model.train()

    scored: list[ScoredThought] = []
    for (th_toks, th_lps, th_text), act_lps in zip(sampled_thoughts, action_lps_per_sample):
        if len(act_lps) != n_act or not all(math.isfinite(x) for x in act_lps):
            continue
        scored.append(
            score_sampled_thought(
                thought_tokens=th_toks,
                thought_logprobs=th_lps,
                thought_text=th_text,
                action_token_logprobs=act_lps,
                action_text=action_text,
                max_thought_tokens=max_thought_tokens,
                lambda_len=lambda_len,
                lambda_echo=lambda_echo,
            )
        )
    return scored


def compute_gspo_think_loss(
    new_logp: torch.Tensor,
    old_logp: torch.Tensor,
    advantage: float,
    *,
    clip_eps: float = 0.2,
    ref_logp: torch.Tensor | None = None,
    kl_beta: float = 0.02,
) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
    """Exact sequence-level GSPO clipped surrogate + optional k2 KL anchor on ``<think>`` tokens ONLY."""
    if new_logp.numel() == 0:
        zero = new_logp.new_zeros(())
        return zero, zero, zero
    log_diff = new_logp.float() - old_logp.detach().float()
    seq_log_ratio = torch.clamp(log_diff.mean(), min=-20.0, max=20.0)
    seq_ratio = torch.exp(seq_log_ratio)
    adv = float(advantage)
    unclipped = seq_ratio * adv
    clipped = torch.clamp(seq_ratio, 1.0 - float(clip_eps), 1.0 + float(clip_eps)) * adv
    pg_loss = -torch.minimum(unclipped, clipped)
    if float(kl_beta) > 0.0 and ref_logp is not None:
        kl_loss = 0.5 * (new_logp.float() - ref_logp.detach().float()).pow(2).mean()
        total = pg_loss + float(kl_beta) * kl_loss
    else:
        kl_loss = new_logp.new_zeros(())
        total = pg_loss
    return total, pg_loss, kl_loss


def compute_pass1_gspo_loss_from_logits(
    logits: torch.Tensor,
    spec: Mapping[str, Any],
    *,
    clip_eps: float = 0.2,
    ref_logits: torch.Tensor | None = None,
    kl_beta: float = 0.02,
) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
    """Compute Pass 1 GSPO loss directly from sequence ``logits`` ``[T, V]``, strictly masking non-``<think>`` positions."""
    device = logits.device
    mask = torch.tensor(spec['sequence_ratio_mask'], dtype=torch.float32, device=device)
    active = torch.nonzero(mask > 0.0, as_tuple=False).squeeze(-1)
    if active.numel() == 0:
        zero = logits.new_zeros((), dtype=torch.float32)
        return zero, zero, zero
    targets = torch.tensor(spec['target_ids'], dtype=torch.long, device=device)[active]
    old_lp = torch.tensor(spec['sampling_logprobs'], dtype=torch.float32, device=device)[active]
    active_logits = logits.index_select(0, active).float()
    new_lp = F.log_softmax(active_logits, dim=-1).gather(-1, targets.unsqueeze(-1)).squeeze(-1)
    ref_lp = None
    if float(kl_beta) > 0.0 and ref_logits is not None:
        with torch.no_grad():
            ref_active = ref_logits.index_select(0, active).float()
            ref_lp = F.log_softmax(ref_active, dim=-1).gather(-1, targets.unsqueeze(-1)).squeeze(-1)
    advs = spec['advantages']
    first_idx = int(active[0].item())
    adv = float(advs[first_idx])
    return compute_gspo_think_loss(
        new_lp,
        old_lp,
        adv,
        clip_eps=clip_eps,
        ref_logp=ref_lp,
        kl_beta=kl_beta,
    )


def compute_pass2_ce_loss_from_logits(
    logits: torch.Tensor,
    spec: Mapping[str, Any],
) -> torch.Tensor:
    """Compute Pass 2 masked action CE directly from sequence ``logits`` ``[T, V]``, strictly zeroing ``h_t`` and ``<think>``."""
    device = logits.device
    weights = torch.tensor(spec['weights'], dtype=torch.float32, device=device)
    active = torch.nonzero(weights > 0.0, as_tuple=False).squeeze(-1)
    if active.numel() == 0:
        return logits.new_zeros((), dtype=torch.float32)
    targets = torch.tensor(spec['target_ids'], dtype=torch.long, device=device)[active]
    active_weights = weights[active]
    active_logits = logits.index_select(0, active).float()
    nll = F.cross_entropy(active_logits, targets, reduction='none')
    return (nll * active_weights).sum() / float(active.numel())


def _forward_logp_at_positions(
    model_or_learner: Any,
    input_ids: Sequence[int],
    positions: Sequence[int],
    targets: Sequence[int],
    *,
    activation_gb: float = 8.0,
) -> torch.Tensor:
    """Differentiable per-token log-probabilities at ``positions`` predicting ``targets``."""
    device = _model_device(model_or_learner)
    pos_t = torch.tensor(list(positions), dtype=torch.long, device=device)
    tgt_t = torch.tensor(list(targets), dtype=torch.long, device=device)
    if _is_lfm3_learner(model_or_learner):
        from natlang_neuralese.train import lfm3_fast

        learner = model_or_learner
        ids_t = torch.tensor(list(input_ids), dtype=torch.long, device=device)
        lfm3_fast.set_checkpointing(learner.model, len(input_ids), float(activation_gb), parameterization='lora')
        h = lfm3_fast.hidden(
            learner.model,
            ids_t,
            adapters=learner.bundles,
            trainable_rows=learner.trainable_rows,
            fp8_base=learner.fp8_base,
        )
        nll = lfm3_fast.linear_nll(
            h.index_select(0, pos_t),
            learner.model.lm_head.weight,
            tgt_t,
            trainable_rows=learner.trainable_rows,
        )
        return -nll
    ids_2d = torch.tensor(list(input_ids), dtype=torch.long, device=device).unsqueeze(0)
    logits = model_or_learner(input_ids=ids_2d).logits[0]
    active_logits = logits.index_select(0, pos_t).float()
    return F.log_softmax(active_logits, dim=-1).gather(-1, tgt_t.unsqueeze(-1)).squeeze(-1)


@torch.no_grad()
def _reference_logp_at_positions(
    model_or_learner: Any,
    input_ids: Sequence[int],
    positions: Sequence[int],
    targets: Sequence[int],
    *,
    ref_bundles: tuple[Any, ...] = (),
    ref_rows: Any = None,
    ref_model: Any = None,
) -> torch.Tensor | None:
    """Compute frozen reference log-probabilities at ``positions`` predicting ``targets``."""
    device = _model_device(model_or_learner)
    pos_t = torch.tensor(list(positions), dtype=torch.long, device=device)
    tgt_t = torch.tensor(list(targets), dtype=torch.long, device=device)
    if _is_lfm3_learner(model_or_learner):
        from natlang_neuralese.train import lfm3_fast

        learner = model_or_learner
        ids_t = torch.tensor(list(input_ids), dtype=torch.long, device=device)
        with learner.reference_view(ref_bundles, ref_rows) as view:
            return lfm3_fast.token_logprobs(
                learner.model,
                ids_t,
                pos_t,
                tgt_t,
                adapters=view.adapters,
                trainable_rows=view.trainable_rows,
                fp8_base=learner.fp8_base,
            )
    if ref_model is None:
        return None
    ids_2d = torch.tensor(list(input_ids), dtype=torch.long, device=device).unsqueeze(0)
    logits = ref_model(input_ids=ids_2d).logits[0]
    active_logits = logits.index_select(0, pos_t).float()
    return F.log_softmax(active_logits, dim=-1).gather(-1, tgt_t.unsqueeze(-1)).squeeze(-1)


def two_pass_m_step(
    model_or_learner: Any,
    optimizer: torch.optim.Optimizer,
    trainable_params: Sequence[torch.Tensor],
    gspo_specs: Sequence[Mapping[str, Any]],
    em_nll_specs: Sequence[Mapping[str, Any]],
    *,
    kept_groups: int,
    clip_eps: float = 0.2,
    kl_beta: float = 0.02,
    ref_bundles: tuple[Any, ...] = (),
    ref_rows: Any = None,
    ref_model: Any = None,
    grad_clip_norm: float = 1.0,
    activation_gb: float = 8.0,
) -> dict[str, Any]:
    """Execute the exact local Two-Pass Masked M-step (Pass 1 GSPO on ``<think>`` + Pass 2 CE on ``a_t*``)."""
    if not gspo_specs and not em_nll_specs:
        return {
            'updated': False,
            'gspo_loss': 0.0,
            'kl_loss': 0.0,
            'action_ce_loss': 0.0,
            'total_loss': 0.0,
            'grad_norm': 0.0,
        }

    optimizer.zero_grad(set_to_none=True)
    device = _model_device(model_or_learner)
    use_autocast = device.type == 'cuda'
    ac_ctx = torch.amp.autocast(device_type='cuda', dtype=torch.bfloat16) if use_autocast else contextlib.nullcontext()

    gspo_denom = max(1, len(gspo_specs))
    ce_denom = max(1, int(kept_groups))
    gspo_loss_sum = 0.0
    kl_loss_sum = 0.0
    ce_loss_sum = 0.0

    # Pass 1: GSPO strictly on student's own `<think>` tokens (`0.0` on `h_t` and `a_t*`).
    for sp in gspo_specs:
        mask = sp['sequence_ratio_mask']
        positions = [i for i, m in enumerate(mask) if float(m) > 0.0]
        if not positions:
            continue
        targets = [int(sp['target_ids'][i]) for i in positions]
        old_lp = torch.tensor([float(sp['sampling_logprobs'][i]) for i in positions], dtype=torch.float32, device=device)
        adv = float(sp['advantages'][positions[0]])
        ref_lp = None
        if float(kl_beta) > 0.0:
            ref_lp = _reference_logp_at_positions(
                model_or_learner,
                sp['input_ids'],
                positions,
                targets,
                ref_bundles=ref_bundles,
                ref_rows=ref_rows,
                ref_model=ref_model,
            )
        with ac_ctx:
            new_lp = _forward_logp_at_positions(
                model_or_learner,
                sp['input_ids'],
                positions,
                targets,
                activation_gb=activation_gb,
            )
            tot_i, pg_i, kl_i = compute_gspo_think_loss(
                new_lp,
                old_lp,
                adv,
                clip_eps=clip_eps,
                ref_logp=ref_lp,
                kl_beta=kl_beta,
            )
            (tot_i / float(gspo_denom)).backward()
        gspo_loss_sum += float(pg_i.detach().item())
        kl_loss_sum += float(kl_i.detach().item())

    # Pass 2: Masked supervised NLL strictly on verified Inkling action `a_t*` (`0.0` on `h_t` and `<think>`).
    for sp in em_nll_specs:
        weights = sp['weights']
        positions = [i for i, w in enumerate(weights) if float(w) > 0.0]
        if not positions:
            continue
        targets = [int(sp['target_ids'][i]) for i in positions]
        w_t = torch.tensor([float(weights[i]) for i in positions], dtype=torch.float32, device=device)
        with ac_ctx:
            act_lp = _forward_logp_at_positions(
                model_or_learner,
                sp['input_ids'],
                positions,
                targets,
                activation_gb=activation_gb,
            )
            ce_i = ((-act_lp) * w_t).sum() / float(len(positions))
            (ce_i / float(ce_denom)).backward()
        ce_loss_sum += float(ce_i.detach().item())

    grad_norm = float(torch.nn.utils.clip_grad_norm_(list(trainable_params), max_norm=float(grad_clip_norm)).item())
    if not math.isfinite(grad_norm):
        optimizer.zero_grad(set_to_none=True)
        return {
            'updated': False,
            'gspo_loss': gspo_loss_sum / float(gspo_denom),
            'kl_loss': kl_loss_sum / float(gspo_denom),
            'action_ce_loss': ce_loss_sum / float(ce_denom),
            'total_loss': (gspo_loss_sum + float(kl_beta) * kl_loss_sum) / float(gspo_denom) + ce_loss_sum / float(ce_denom),
            'grad_norm': grad_norm,
            'skipped_nonfinite_grad': True,
        }
    optimizer.step()
    optimizer.zero_grad(set_to_none=True)

    mean_gspo = gspo_loss_sum / float(gspo_denom)
    mean_kl = kl_loss_sum / float(gspo_denom)
    mean_ce = ce_loss_sum / float(ce_denom)
    return {
        'updated': True,
        'gspo_loss': mean_gspo,
        'kl_loss': mean_kl,
        'action_ce_loss': mean_ce,
        'total_loss': mean_gspo + float(kl_beta) * mean_kl + mean_ce,
        'grad_norm': grad_norm,
    }


def _export_outputs(
    learner: Any,
    *,
    out_dir: Path,
    source_checkpoint: Path,
    source_sha256: str,
    step: int,
    export_factors_dir: Path | None = None,
    factors_only: bool = False,
    optimizer: torch.optim.Optimizer | None = None,
    ref_bundles: tuple[Any, ...] = (),
    ref_rows: Any = None,
    extra_meta: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Export merged ``checkpoint.pt`` + ``sha256.txt``, optional ``--export-factors-dir``, and resumable state."""
    from natlang_neuralese.train.learner_state import (
        export_adapter_factors,
        export_merged_checkpoint,
        save_learner_state,
    )

    out_dir.mkdir(parents=True, exist_ok=True)
    result: dict[str, Any] = {'step': int(step)}

    save_learner_state(
        out_dir / 'learner_state',
        learner,
        optimizer,
        learner_step=step,
        source_checkpoint_id=str(source_checkpoint),
        base_weights_sha256=source_sha256,
        objective_version='lfm3_segmented_reasoning_rl_v1',
        ref_bundles=ref_bundles,
        ref_rows=ref_rows,
        extra_meta=extra_meta,
    )

    if export_factors_dir is not None:
        finfo = export_adapter_factors(
            learner,
            export_factors_dir,
            base_checkpoint_sha256=source_sha256,
            learner_step=step,
            source_checkpoint_id=str(source_checkpoint),
            objective_version='lfm3_segmented_reasoning_rl_v1',
            extra_meta=extra_meta,
        )
        result['adapter_factors'] = finfo

    if not factors_only:
        ckpt_path = out_dir / 'checkpoint.pt'
        exported = export_merged_checkpoint(
            learner,
            learner.checkpoint_state,
            ckpt_path,
            source_sha256=source_sha256,
            learner_step=step,
        )
        (out_dir / 'sha256.txt').write_text(f"{exported['checkpoint_sha256']}  checkpoint.pt\n", encoding='utf-8')
        result['checkpoint'] = exported

    return result


def run_local_segmented_reasoning_rl(
    segments: Sequence[SegmentedTurn],
    *,
    model_or_learner: Any,
    tokenizer: Any,
    optimizer: torch.optim.Optimizer,
    trainable_params: Sequence[torch.Tensor],
    out_dir: Path,
    steps: int = 50,
    batch_segments: int = 4,
    group_size: int = 4,
    temperature: float = 0.7,
    top_p: float = 0.95,
    max_thought_tokens: int = 512,
    sample_max_thought_tokens: int | None = None,
    max_prompt_tokens: int = 12288,
    lambda_len: float = 0.002,
    lambda_echo: float = 1.5,
    min_action_tokens: int = 8,
    min_spread: float = 0.03,
    low_spread_ce_fallback: bool = True,
    ce_fallback_max_logprob: float = DEFAULT_CE_FALLBACK_MAX_LOGPROB,
    clip_eps: float = 0.2,
    kl_beta: float = 0.02,
    action_weight: float = 0.35,
    top_k_em: int = 1,
    repair_boost: float = 1.25,
    grad_clip_norm: float = 1.0,
    activation_gb: float = 8.0,
    max_epochs: int = 2,
    visit_ledger_path: Path | None = None,
    max_consecutive_zero_updates: int = 5,
    save_every: int = 25,
    seed: int = 42,
    ref_bundles: tuple[Any, ...] = (),
    ref_rows: Any = None,
    ref_model: Any = None,
    require_closed_think: bool = True,
    source_checkpoint: Path | None = None,
    source_sha256: str = '',
    export_factors_dir: Path | None = None,
    factors_only: bool = False,
) -> list[dict[str, Any]]:
    """Run local on-policy E-step + two-pass masked M-step segmented reasoning RL over ``segments``."""
    if not segments:
        return []
    epoch_cap = int(max_epochs)
    if epoch_cap < 1 or epoch_cap > MAX_ALLOWED_EPOCHS:
        raise ValueError(f'max_epochs must be in [1, {MAX_ALLOWED_EPOCHS}], got {epoch_cap}')

    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    metrics_path = out_dir / 'metrics.jsonl'
    ledger_path = visit_ledger_path if visit_ledger_path is not None else (out_dir / 'segment_visit_ledger.json')
    visits = load_visit_ledger(ledger_path)

    # Deduplicate by segment_key so no segment ever exceeds max_epochs.
    deduped: list[SegmentedTurn] = []
    seen_keys: set[str] = set()
    for seg in segments:
        sk = segment_key(seg)
        if sk not in seen_keys:
            seen_keys.add(sk)
            deduped.append(seg)

    rng = random.Random(int(seed))
    torch_gen = torch.Generator(device=_model_device(model_or_learner)).manual_seed(int(seed))
    history: list[dict[str, Any]] = []
    consecutive_zero_updates = 0
    last_updated_step = 0

    def _select_batch() -> list[SegmentedTurn]:
        eligible = [s for s in deduped if visits.get(segment_key(s), 0) < epoch_cap]
        if not eligible:
            return []
        by_tier: dict[int, list[SegmentedTurn]] = {}
        for s in eligible:
            by_tier.setdefault(visits.get(segment_key(s), 0), []).append(s)
        picked: list[SegmentedTurn] = []
        want = max(1, int(batch_segments))
        for tier in sorted(by_tier):
            pool = by_tier[tier]
            if len(pool) > 1:
                rng.shuffle(pool)
            picked.extend(pool[: want - len(picked)])
            if len(picked) >= want:
                break
        return picked

    for step in range(1, int(steps) + 1):
        t0 = time.time()
        batch = _select_batch()
        if not batch:
            stop_row = {
                'event': 'max_epochs_exhausted',
                'step': step,
                'max_epochs': epoch_cap,
                'segments_total': len(deduped),
                'updated': False,
            }
            with metrics_path.open('a', encoding='utf-8') as fh:
                fh.write(json.dumps(stop_row, sort_keys=True) + '\n')
            break

        for seg in batch:
            sk = segment_key(seg)
            visits[sk] = visits.get(sk, 0) + 1
        save_visit_ledger(ledger_path, visits, max_epochs=epoch_cap)

        all_gspo_specs: list[dict[str, Any]] = []
        all_ce_specs: list[dict[str, Any]] = []
        kept_groups = 0
        skipped_flat_groups = 0
        skipped_short_action = 0
        skipped_render = 0
        unclosed_total = 0
        repair_kept = 0
        broken_kept = 0

        rewards_all: list[float] = []
        spreads_all: list[float] = []
        act_lps_all: list[float] = []
        thought_lens_all: list[int] = []
        echo_all: list[float] = []

        eff_sample_max = resolve_sample_max_thought_tokens(max_thought_tokens, sample_max_thought_tokens)
        ce_only_kept = 0
        for seg in batch:
            rendered = render_lfm3_segment(seg, tokenizer, max_prompt_tokens=max_prompt_tokens)
            if rendered is None:
                skipped_render += 1
                continue
            prompt_ids, action_ids, action_text = rendered
            if len(action_ids) < int(min_action_tokens):
                skipped_short_action += 1
                continue

            sampled, n_unclosed = sample_thoughts_local(
                model_or_learner,
                prompt_ids,
                tokenizer,
                group_size=group_size,
                temperature=temperature,
                top_p=top_p,
                max_thought_tokens=max_thought_tokens,
                sample_max_thought_tokens=eff_sample_max,
                require_closed_think=require_closed_think,
                generator=torch_gen,
            )
            unclosed_total += n_unclosed
            if not sampled:
                skipped_flat_groups += 1
                continue

            scored = score_thoughts_local(
                model_or_learner,
                prompt_ids,
                sampled,
                action_ids,
                action_text,
                max_thought_tokens=max_thought_tokens,
                lambda_len=lambda_len,
                lambda_echo=lambda_echo,
            )
            if not scored:
                skipped_flat_groups += 1
                continue

            advs, kept = filter_and_normalize_thought_group(
                scored,
                action_token_count=len(action_ids),
                min_action_tokens=min_action_tokens,
                min_spread=min_spread,
            )
            if not kept:
                best_lp = max(s.mean_action_logprob for s in scored)
                if (
                    low_spread_ce_fallback
                    and seg.include_action_nll
                    and best_lp < float(ce_fallback_max_logprob)
                ):
                    c_specs = build_action_ce_specs(
                        prompt_ids=prompt_ids,
                        scored_thoughts=scored,
                        action_ids=action_ids,
                        include_action_nll=seg.include_action_nll,
                        top_k_em=1,
                        action_nll_weight=action_weight,
                        is_repair_turn=seg.is_repair_turn,
                        repair_boost=repair_boost,
                    )
                    if c_specs:
                        ce_only_kept += 1
                        if seg.is_repair_turn:
                            repair_kept += 1
                        rewards_all.extend(s.reward for s in scored)
                        act_lps_all.extend(s.mean_action_logprob for s in scored)
                        thought_lens_all.extend(len(s.thought_tokens) for s in scored)
                        echo_all.extend(s.echo_overlap for s in scored)
                        all_ce_specs.extend(c_specs)
                        continue
                skipped_flat_groups += 1
                continue

            kept_groups += 1
            if seg.is_repair_turn:
                repair_kept += 1
            if not seg.include_action_nll:
                broken_kept += 1

            grp_rewards = [s.reward for s in scored]
            rewards_all.extend(grp_rewards)
            spreads_all.append(max(grp_rewards) - min(grp_rewards))
            act_lps_all.extend(s.mean_action_logprob for s in scored)
            thought_lens_all.extend(len(s.thought_tokens) for s in scored)
            echo_all.extend(s.echo_overlap for s in scored)

            g_specs, c_specs = build_two_pass_masked_arrays(
                prompt_ids=prompt_ids,
                scored_thoughts=scored,
                advantages=advs,
                action_ids=action_ids,
                include_action_nll=seg.include_action_nll,
                top_k_em=top_k_em,
                action_nll_weight=action_weight,
                is_repair_turn=seg.is_repair_turn,
                repair_boost=repair_boost,
            )
            all_gspo_specs.extend(g_specs)
            all_ce_specs.extend(c_specs)

        step_res = two_pass_m_step(
            model_or_learner,
            optimizer,
            trainable_params,
            all_gspo_specs,
            all_ce_specs,
            kept_groups=kept_groups + ce_only_kept,
            clip_eps=clip_eps,
            kl_beta=kl_beta,
            ref_bundles=ref_bundles,
            ref_rows=ref_rows,
            ref_model=ref_model,
            grad_clip_norm=grad_clip_norm,
            activation_gb=activation_gb,
        )

        if step_res['updated']:
            last_updated_step = step
            consecutive_zero_updates = 0
        else:
            consecutive_zero_updates += 1

        row = {
            'step': step,
            'batch_segments': len(batch),
            'kept_groups': kept_groups,
            'ce_only_segments_kept': ce_only_kept,
            'skipped_flat_groups': skipped_flat_groups,
            'skipped_short_action': skipped_short_action,
            'skipped_render': skipped_render,
            'unclosed_thoughts': unclosed_total,
            'repair_groups_kept': repair_kept,
            'broken_edit_groups_kept': broken_kept,
            'gspo_specs': len(all_gspo_specs),
            'action_ce_specs': len(all_ce_specs),
            'mean_reward': (sum(rewards_all) / len(rewards_all)) if rewards_all else 0.0,
            'mean_spread': (sum(spreads_all) / len(spreads_all)) if spreads_all else 0.0,
            'mean_action_logprob': (sum(act_lps_all) / len(act_lps_all)) if act_lps_all else 0.0,
            'gspo_loss': step_res['gspo_loss'],
            'kl_loss': step_res['kl_loss'],
            'action_ce_loss': step_res['action_ce_loss'],
            'total_loss': step_res['total_loss'],
            'mean_thought_tokens': (sum(thought_lens_all) / len(thought_lens_all)) if thought_lens_all else 0.0,
            'mean_echo_overlap': (sum(echo_all) / len(echo_all)) if echo_all else 0.0,
            'grad_norm': step_res['grad_norm'],
            'lr': float(optimizer.param_groups[0]['lr']),
            'updated': bool(step_res['updated']),
            'max_segment_visits': max(visits.values(), default=0),
            'remaining_eligible_segments': sum(1 for s in deduped if visits.get(segment_key(s), 0) < epoch_cap),
            'elapsed_sec': round(time.time() - t0, 3),
        }
        with metrics_path.open('a', encoding='utf-8') as fh:
            fh.write(json.dumps(row, sort_keys=True) + '\n')
        print(json.dumps(row, sort_keys=True), flush=True)
        history.append(row)

        if (
            _is_lfm3_learner(model_or_learner)
            and source_checkpoint is not None
            and step_res['updated']
            and int(save_every) > 0
            and step % int(save_every) == 0
        ):
            _export_outputs(
                model_or_learner,
                out_dir=out_dir,
                source_checkpoint=source_checkpoint,
                source_sha256=source_sha256,
                step=step,
                export_factors_dir=export_factors_dir,
                factors_only=factors_only,
                optimizer=optimizer,
                ref_bundles=ref_bundles,
                ref_rows=ref_rows,
            )

        if int(max_consecutive_zero_updates) > 0 and consecutive_zero_updates >= int(max_consecutive_zero_updates):
            stop_row = {
                'event': 'consecutive_zero_updates_stop',
                'step': step,
                'consecutive_zero_updates': consecutive_zero_updates,
                'updated': False,
            }
            with metrics_path.open('a', encoding='utf-8') as fh:
                fh.write(json.dumps(stop_row, sort_keys=True) + '\n')
            break

    if _is_lfm3_learner(model_or_learner) and source_checkpoint is not None and last_updated_step > 0:
        _export_outputs(
            model_or_learner,
            out_dir=out_dir,
            source_checkpoint=source_checkpoint,
            source_sha256=source_sha256,
            step=last_updated_step,
            export_factors_dir=export_factors_dir,
            factors_only=factors_only,
            optimizer=optimizer,
            ref_bundles=ref_bundles,
            ref_rows=ref_rows,
        )

    return history


def build_arg_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        description='Local LFM3 1.7B Segmented Reasoning RL Trainer (distilling from verified Inkling teacher traces).'
    )
    # Harvest inputs
    p.add_argument('--in-runs', action='append', nargs='+', default=[],
                   help='Evolve run directory(ies) or parent batch directory(ies)')
    p.add_argument('--in-glob', action='append', default=[],
                   help='Glob pattern(s) matching evolve run directories or JSONL trace files')
    p.add_argument('--in-jsonl', action='append', default=[],
                   help='Explicit teacher JSONL trace file(s)')
    p.add_argument('--teacher-filter', default='inkling',
                   help='Teacher model filter: substring(s) like "inkling", "non-lfm3", or "any" (default: inkling)')
    p.add_argument('--min-val-score', type=float, default=0.5,
                   help='Minimum episode val score / reward to admit (default: 0.5)')
    p.add_argument('--held-manifest', action='append', default=[],
                   help='Optional explicit held_eval manifest.json path(s)')
    p.add_argument('--exclusions', type=Path, default=None,
                   help='Optional extra exclusions.json file')
    p.add_argument('--allow-unverified-held', action='store_true', default=False,
                   help='Allow running without verified held exclusions (unit tests only)')
    p.add_argument('--dry-run-audit', action='store_true', default=False,
                   help='CPU-only harvest & segment audit without loading LFM3 weights')

    # Model & LoRA configuration
    p.add_argument('--checkpoint', type=Path, default=None, help='Source native LFM3 checkpoint.pt')
    p.add_argument('--base', type=Path, default=None, help='HF LFM3 base model & tokenizer directory')
    p.add_argument('--out-dir', type=Path, default=None, help='Output directory for metrics.jsonl, checkpoint.pt, sha256.txt')
    p.add_argument('--export-factors-dir', type=Path, default=None,
                   help='Optional directory to export FP32 LoRA factors + policy_manifest.json')
    p.add_argument('--factors-only', action='store_true', default=False,
                   help='With --export-factors-dir: skip writing merged checkpoint.pt')
    p.add_argument('--resume', type=Path, default=None, help='Optional resumable learner_state directory')
    p.add_argument('--device', default='auto', help='Device (auto, cuda, cpu)')
    p.add_argument('--lora-rank', type=int, default=64, help='LoRA rank across all 9 LFM3 linear families (default: 64)')
    p.add_argument('--lora-alpha', type=float, default=64.0, help='LoRA alpha (default: 64.0)')
    p.add_argument('--no-trainable-rows', action='store_true', default=False,
                   help='Freeze Neuralese marker & token-override embedding rows')
    p.add_argument('--no-compile', action='store_true', default=False, help='Disable torch.compile in lfm3_fast')
    p.add_argument('--fp8-base', action='store_true', default=False, help='Use FP8 frozen-base GEMMs')
    p.add_argument('--activation-gb', type=float, default=8.0, help='Activation checkpointing budget in GiB')

    # On-policy E-step
    p.add_argument('--group-size', type=int, default=4, help='On-policy LFM3 <think> samples K per segment (default: 4)')
    p.add_argument('--temperature', type=float, default=0.7, help='Sampling temperature for <think> (default: 0.7)')
    p.add_argument('--top-p', type=float, default=0.95, help='Nucleus top-p for <think> (default: 0.95)')
    p.add_argument('--max-thought-tokens', type=int, default=512, help='Soft <think> token budget before excess length penalty (default: 512)')
    p.add_argument('--sample-max-thought-tokens', type=int, default=None, help='Hard <think> generation cap (default: max(1536, 2 * max_thought_tokens))')
    p.add_argument('--low-spread-ce-fallback', action=argparse.BooleanOptionalAction, default=True,
                   help='Keep Pass-2 masked Action CE on hard low-spread segments (default: on)')
    p.add_argument('--ce-fallback-max-logprob', type=float, default=DEFAULT_CE_FALLBACK_MAX_LOGPROB,
                   help=f'Max mean action logprob to treat a low-spread segment as hard for Pass-2 CE rescue (default: {DEFAULT_CE_FALLBACK_MAX_LOGPROB})')
    p.add_argument('--max-prompt-tokens', type=int, default=12288, help='Max prompt + action tokens (default: 12288)')
    p.add_argument('--lambda-len', type=float, default=0.002, help='Excess thought length penalty coefficient')
    p.add_argument('--lambda-echo', type=float, default=1.5, help='4-gram anti-echo penalty coefficient')
    p.add_argument('--min-action-tokens', type=int, default=8, help='Minimum teacher action tokens to train on')
    p.add_argument('--min-spread', type=float, default=0.03, help='Minimum reward spread max(R)-min(R) to keep group')

    # Two-pass M-step & optimization
    p.add_argument('--steps', type=int, default=50, help='Maximum optimizer steps (default: 50)')
    p.add_argument('--batch-segments', type=int, default=4, help='Segments sampled per optimizer step (default: 4)')
    p.add_argument('--max-epochs', type=int, default=2, help='Hard cap on visits per segment (1..2, default: 2)')
    p.add_argument('--visit-ledger', type=Path, default=None, help='Persistent JSON segment visit ledger path')
    p.add_argument('--clip-eps', type=float, default=0.2, help='GSPO sequence-level importance ratio clip epsilon')
    p.add_argument('--kl-beta', type=float, default=0.02, help='KL anchor weight to reference checkpoint (default: 0.02)')
    p.add_argument('--action-weight', type=float, default=0.35, help='Pass 2 masked action CE weight w_act (default: 0.35)')
    p.add_argument('--top-k-em', type=int, default=1, help='Top-k highest-reward thoughts used for Pass 2 action CE (default: 1)')
    p.add_argument('--repair-boost', type=float, default=1.25, help='Weight multiplier on verified repair turns')
    p.add_argument('--lr', type=float, default=5e-5, help='AdamW learning rate (default: 5e-5)')
    p.add_argument('--row-lr-scale', type=float, default=10.0, help='LR multiplier for Neuralese role-marker rows')
    p.add_argument('--token-override-lr-scale', type=float, default=0.5,
                   help='LR multiplier for pretrained token-override rows (<think>, </think>)')
    p.add_argument('--weight-decay', type=float, default=0.0, help='AdamW weight decay')
    p.add_argument('--grad-clip-norm', type=float, default=1.0, help='Gradient clipping L2 norm')
    p.add_argument('--save-every', type=int, default=25, help='Save merged checkpoint every N updated steps')
    p.add_argument('--max-consecutive-zero-updates', type=int, default=5,
                   help='Stop cleanly after this many consecutive zero-update steps')
    p.add_argument('--seed', type=int, default=42, help='Random seed')
    return p


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_arg_parser()
    args = parser.parse_args(argv)

    if int(args.max_epochs) < 1 or int(args.max_epochs) > MAX_ALLOWED_EPOCHS:
        parser.error(f'--max-epochs must be in [1, {MAX_ALLOWED_EPOCHS}], got {args.max_epochs}')

    flat_runs = [item for group in (args.in_runs or ()) for item in group]
    if not flat_runs and not args.in_glob and not args.in_jsonl:
        parser.error('Provide at least one input via --in-runs, --in-glob, or --in-jsonl')

    excluded, excl_sources = load_verified_exclusions(
        args.held_manifest,
        args.exclusions,
        allow_unverified=bool(args.allow_unverified_held),
    )
    segments, _domain_by_key, audit = harvest_teacher_segments(
        in_runs=flat_runs,
        in_globs=args.in_glob,
        in_jsonls=args.in_jsonl,
        teacher_filter=str(args.teacher_filter),
        min_val_score=float(args.min_val_score),
        excluded=excluded,
        exclusion_sources=excl_sources,
    )

    if args.dry_run_audit:
        print(json.dumps(audit, indent=2, sort_keys=True))
        return 0

    if args.checkpoint is None or args.base is None or args.out_dir is None:
        parser.error('--checkpoint, --base, and --out-dir are required unless --dry-run-audit is set')
    if not segments:
        raise RuntimeError(f'No eligible teacher segments harvested: {json.dumps(audit, sort_keys=True)}')

    from transformers import AutoTokenizer
    from natlang_neuralese.devices import resolve_device
    from natlang_neuralese.serve.chat import bind_history_reasoning
    from natlang_neuralese.third_party import lfm3
    from natlang_neuralese.train.learner_state import load_learner_state
    from natlang_neuralese.train.lfm3_learner import AdapterSpec, Lfm3Learner
    from natlang_neuralese.tune.targets import LFM3_LORA_FAMILIES

    lfm3.register()
    device = resolve_device(args.device)
    source_sha = sha256_file_hex(args.checkpoint)

    tokenizer = AutoTokenizer.from_pretrained(str(args.base), local_files_only=True, trust_remote_code=False)
    try:
        tokenizer = bind_history_reasoning(tokenizer, require_declared=False)
    except Exception:
        pass

    spec = AdapterSpec(
        target_families=LFM3_LORA_FAMILIES,
        rank=int(args.lora_rank),
        alpha=float(args.lora_alpha),
        trainable_rows=not bool(args.no_trainable_rows),
    )
    learner = Lfm3Learner.from_checkpoint(
        args.checkpoint,
        args.base,
        spec,
        device=device,
        compile_layers=not bool(args.no_compile),
        fp8_base=bool(args.fp8_base),
        seed=int(args.seed),
        base_weights_sha256=source_sha,
    )
    optimizer = learner.build_optimizer(
        float(args.lr),
        weight_decay=float(args.weight_decay),
        row_lr_scale=float(args.row_lr_scale),
        token_override_lr_scale=float(args.token_override_lr_scale),
    )

    ref_bundles, ref_rows = learner.snapshot_reference()
    if args.resume is not None:
        loaded = load_learner_state(
            args.resume,
            learner,
            optimizer=optimizer,
            restore_rng=True,
            verify_base_sha=source_sha,
        )
        if loaded.get('ref_bundles') or loaded.get('ref_rows') is not None:
            ref_bundles = loaded['ref_bundles']
            ref_rows = loaded['ref_rows']

    args.out_dir.mkdir(parents=True, exist_ok=True)
    write_json_durable(
        args.out_dir / 'run_config.json',
        {
            'schema': 'natlang.lfm3-segmented-reasoning-rl/1',
            'checkpoint': str(args.checkpoint),
            'source_sha256': source_sha,
            'base': str(args.base),
            'adapter_spec': spec.to_dict(),
            'parameter_summary': learner.parameter_summary(),
            'harvest_audit': audit,
            'hyperparams': {
                'steps': int(args.steps),
                'batch_segments': int(args.batch_segments),
                'group_size': int(args.group_size),
                'temperature': float(args.temperature),
                'top_p': float(args.top_p),
                'max_thought_tokens': int(args.max_thought_tokens),
                'max_prompt_tokens': int(args.max_prompt_tokens),
                'min_action_tokens': int(args.min_action_tokens),
                'min_spread': float(args.min_spread),
                'clip_eps': float(args.clip_eps),
                'kl_beta': float(args.kl_beta),
                'action_weight': float(args.action_weight),
                'top_k_em': int(args.top_k_em),
                'repair_boost': float(args.repair_boost),
                'lr': float(args.lr),
                'max_epochs': int(args.max_epochs),
                'seed': int(args.seed),
            },
        },
    )

    history = run_local_segmented_reasoning_rl(
        segments,
        model_or_learner=learner,
        tokenizer=tokenizer,
        optimizer=optimizer,
        trainable_params=learner.trainable_parameters(),
        out_dir=args.out_dir,
        steps=int(args.steps),
        batch_segments=int(args.batch_segments),
        group_size=int(args.group_size),
        temperature=float(args.temperature),
        top_p=float(args.top_p),
        max_thought_tokens=int(args.max_thought_tokens),
        sample_max_thought_tokens=args.sample_max_thought_tokens,
        max_prompt_tokens=int(args.max_prompt_tokens),
        lambda_len=float(args.lambda_len),
        lambda_echo=float(args.lambda_echo),
        min_action_tokens=int(args.min_action_tokens),
        min_spread=float(args.min_spread),
        low_spread_ce_fallback=bool(args.low_spread_ce_fallback),
        ce_fallback_max_logprob=float(args.ce_fallback_max_logprob),
        clip_eps=float(args.clip_eps),
        kl_beta=float(args.kl_beta),
        action_weight=float(args.action_weight),
        top_k_em=int(args.top_k_em),
        repair_boost=float(args.repair_boost),
        grad_clip_norm=float(args.grad_clip_norm),
        activation_gb=float(args.activation_gb),
        max_epochs=int(args.max_epochs),
        visit_ledger_path=args.visit_ledger,
        max_consecutive_zero_updates=int(args.max_consecutive_zero_updates),
        save_every=int(args.save_every),
        seed=int(args.seed),
        ref_bundles=ref_bundles,
        ref_rows=ref_rows,
        source_checkpoint=args.checkpoint,
        source_sha256=source_sha,
        export_factors_dir=args.export_factors_dir,
        factors_only=bool(args.factors_only),
    )

    summary_out = {
        'audit': audit,
        'steps_completed': len(history),
        'last': history[-1] if history else None,
    }
    print(json.dumps(summary_out, indent=2, sort_keys=True))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
