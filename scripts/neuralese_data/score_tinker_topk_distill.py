#!/usr/bin/env python3
"""Pre-score NatLang trajectory JSONLs with Tinker sparse top-K teacher logprobs aligned to student token IDs.

Supports both:
  1. Verified passing teacher/student trajectories (for soft-target SFT & package LoRA distillation).
  2. On-policy 1.7B student failure trajectories (``--on-policy-failures`` or ``--failures-only``),
     marked ``on_policy_only=True`` so ``exp0_sft.py`` applies PURE ``sparse_topk_kl_loss`` with
     strictly ZERO hard CE toward the student's wrong action.

Calls Tinker ``SamplingClient.sample(..., include_prompt_logprobs=True, topk_prompt_logprobs=K, max_tokens=1)``
concurrently with bounded in-flight futures, timeouts, and exponential backoff retries (clamping ``K <= 20``),
aligns teacher top-K distributions to student token boundaries/IDs (including ``H200kBaseChatTokenizer`` ->
``LFM3-1.7B``), and writes an enriched JSONL and/or compact sidecar ready for ``exp0_sft.py`` and
``sleep_compiler.py``.

If a turn already carries piggybacked ``topk_sample_logprobs`` + ``completion_ids`` captured live by
``tinker_rl_loop.py``, aligns directly on CPU with zero Tinker API calls (unless ``--rescore-existing``).
"""
from __future__ import annotations

import argparse
from collections import deque
import copy
import gzip
import json
import os
from pathlib import Path
import sys
import time
from typing import Any, Mapping, Sequence

import numpy as np

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[1]
for _p in (
    str(REPO_ROOT / 'training' / 'neuralese'),
    str(HERE),
    str(REPO_ROOT / 'scripts'),
    str(REPO_ROOT),
):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from natlang_neuralese.distill.tinker_topk import (  # noqa: E402
    DEFAULT_MIN_MAPPED_MASS,
    DEFAULT_TOPK,
    SIDECAR_SCHEMA,
    StudentVocabIndex,
    align_teacher_topk_to_student,
    clamp_topk,
    encode_text_plain,
    extract_tinker_topk_from_response,
    pack_aligned_topk,
    token_ids_sha256,
    tokenizer_vocab_size,
    unpack_raw_teacher_topk,
    write_topk_sidecar,
)
from score_decision_teacher import (  # noqa: E402
    TINKER_FREE_MODEL,
    load_tinker_api_key,
    load_tinker_renderer_and_tokenizer,
)
from tinker_natlang import (  # noqa: E402
    _normalize_message_for_renderer,
    await_tinker_future,
    close_tinker_client,
)


def _iter_jsonl(path: Path):
    if not path.is_file():
        return
    fh = gzip.open(path, 'rt', encoding='utf-8', newline='\n') if path.suffix == '.gz' else path.open('r', encoding='utf-8', newline='\n')
    with fh:
        for line in fh:
            s = line.strip()
            if s:
                yield json.loads(s)


def _extract_prompt_and_target(turn: Mapping[str, Any]) -> tuple[list[Any], dict[str, Any]] | None:
    raw_msgs = turn.get('messages')
    if not isinstance(raw_msgs, list) or not raw_msgs:
        return None
    tgt = _extract_target_message(turn)
    if tgt is not None:
        return raw_msgs, tgt
    last = raw_msgs[-1]
    if len(raw_msgs) >= 2 and isinstance(last, Mapping) and str(last.get('role') or '').lower() == 'assistant':
        return raw_msgs[:-1], copy.deepcopy(dict(last))
    return None


def _extract_target_message(turn: Mapping[str, Any]) -> dict[str, Any] | None:
    for key in ('target', 'assistant_message', 'completion', 'response', 'output'):
        val = turn.get(key)
        if isinstance(val, Mapping):
            msg = copy.deepcopy(dict(val))
            msg.setdefault('role', 'assistant')
            return msg
        if isinstance(val, str) and val.strip():
            return {'role': 'assistant', 'content': val}
    return None


def _normalize_student_message(msg: Mapping[str, Any]) -> dict[str, Any]:
    out = copy.deepcopy(dict(msg))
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


def render_student_turn_ids(
    turn: Mapping[str, Any],
    student_tokenizer: Any,
    vocab_size: int | None,
    *,
    allow_exact_ids: bool = False,
) -> tuple[list[int], list[int]] | None:
    """Resolve student ``(prompt_ids, sample_ids)`` matching ``build_evolve_lfm3_sft_chains``."""
    if allow_exact_ids:
        rp = turn.get('prompt_token_ids')
        rc = turn.get('completion_token_ids')
        if isinstance(rp, list) and rp and isinstance(rc, list) and rc:
            p_ids = [int(x) for x in rp]
            c_ids = [int(x) for x in rc]
            if min(p_ids) >= 0 and min(c_ids) >= 0 and (
                vocab_size is None or (max(p_ids) < vocab_size and max(c_ids) < vocab_size)
            ):
                return p_ids, c_ids

    pt = _extract_prompt_and_target(turn)
    if pt is None:
        return None
    raw_msgs, tgt = pt
    msgs = [_normalize_student_message(m) for m in raw_msgs if isinstance(m, Mapping)]
    tgt_norm = _normalize_student_message(tgt)
    if not msgs:
        return None
    tools = turn.get('tools') if isinstance(turn.get('tools'), list) and turn.get('tools') else None

    if hasattr(student_tokenizer, 'apply_chat_template'):
        try:
            prompt_text = student_tokenizer.apply_chat_template(
                msgs,
                tools=tools,
                tokenize=False,
                add_generation_prompt=True,
            )
            full_text = student_tokenizer.apply_chat_template(
                [*msgs, tgt_norm],
                tools=tools,
                tokenize=False,
                add_generation_prompt=False,
            )
        except Exception:
            prompt_text = None
            full_text = None
        if isinstance(prompt_text, str) and isinstance(full_text, str) and full_text.startswith(prompt_text):
            p_ids = encode_text_plain(student_tokenizer, prompt_text)
            f_ids = encode_text_plain(student_tokenizer, full_text)
            if len(f_ids) > len(p_ids) and f_ids[:len(p_ids)] == p_ids:
                c_ids = f_ids[len(p_ids):]
            else:
                c_ids = encode_text_plain(student_tokenizer, full_text[len(prompt_text):])
            if p_ids and c_ids and (
                vocab_size is None or (max(p_ids) < vocab_size and max(c_ids) < vocab_size)
            ):
                return p_ids, c_ids

    # Fallback for simple tokenizers / unit-test doubles without apply_chat_template.
    prompt_str = '\n'.join(f"{m.get('role', 'user')}: {m.get('content') or ''}" for m in msgs) + '\nassistant: '
    asst_str = str(tgt_norm.get('content') or '')
    if not asst_str and tgt_norm.get('tool_calls'):
        asst_str = json.dumps(tgt_norm['tool_calls'], ensure_ascii=False)
    p_ids = encode_text_plain(student_tokenizer, prompt_str)
    c_ids = encode_text_plain(student_tokenizer, asst_str)
    if not p_ids or not c_ids:
        return None
    if vocab_size is not None and (max(p_ids) >= vocab_size or max(c_ids) >= vocab_size):
        return None
    return p_ids, c_ids


def render_teacher_turn_ids(
    turn: Mapping[str, Any],
    teacher_tokenizer: Any,
    *,
    teacher_renderer: Any | None = None,
) -> tuple[list[int], list[int]] | None:
    """Render ``(teacher_prompt_ids, teacher_completion_ids)`` for Tinker prompt-logprob scoring."""
    pt = _extract_prompt_and_target(turn)
    if pt is None:
        return None
    raw_msgs, tgt = pt
    tools = turn.get('tools') if isinstance(turn.get('tools'), list) and turn.get('tools') else None

    if teacher_renderer is not None:
        from tml_renderers import chat as tr_chat, tinker as tr_tinker

        norm_msgs = [_normalize_message_for_renderer(m) for m in raw_msgs if isinstance(m, Mapping)]
        norm_tgt = _normalize_message_for_renderer(tgt)
        if not norm_msgs:
            return None
        try:
            ml_prompt = tr_chat.MessageList.from_openai_chat_dicts(norm_msgs, tools=list(tools) if tools else None)
            spans_p, _ = teacher_renderer.render_for_completion(ml_prompt)
            mi_p = tr_tinker.token_spans_to_tinker_model_input(spans_p)
            p_ids = [int(t) for ch in mi_p.chunks for t in ch.tokens]

            ml_full = tr_chat.MessageList.from_openai_chat_dicts(
                [*norm_msgs, norm_tgt],
                tools=list(tools) if tools else None,
            )
            examples = teacher_renderer.render_for_sft(ml_full)
            if examples:
                mi_f, weights_f = tr_tinker.training_example_to_tinker_model_input_and_weights(examples[-1])
                f_ids = [int(t) for ch in mi_f.chunks for t in ch.tokens]
                if len(f_ids) > len(p_ids) and f_ids[:len(p_ids)] == p_ids:
                    return p_ids, f_ids[len(p_ids):]
                nz = [i for i, w in enumerate(weights_f) if float(w) > 0.0]
                if nz and nz[0] > 0:
                    return f_ids[:nz[0]], f_ids[nz[0]:]
        except Exception:
            pass
        # Fallback: render completion prompt + encode target content directly.
        try:
            ml_prompt = tr_chat.MessageList.from_openai_chat_dicts(norm_msgs, tools=list(tools) if tools else None)
            spans_p, _ = teacher_renderer.render_for_completion(ml_prompt)
            mi_p = tr_tinker.token_spans_to_tinker_model_input(spans_p)
            p_ids = [int(t) for ch in mi_p.chunks for t in ch.tokens]
            body = str(norm_tgt.get('content') or '')
            if not body and norm_tgt.get('tool_calls'):
                body = json.dumps(norm_tgt['tool_calls'], ensure_ascii=False)
            c_ids = encode_text_plain(teacher_tokenizer, body)
            if p_ids and c_ids:
                return p_ids, c_ids
        except Exception:
            return None

    # Non-Inkling / HF / mock teacher tokenizer path.
    msgs = [_normalize_student_message(m) for m in raw_msgs if isinstance(m, Mapping)]
    tgt_norm = _normalize_student_message(tgt)
    if not msgs:
        return None
    if hasattr(teacher_tokenizer, 'apply_chat_template'):
        try:
            p_text = teacher_tokenizer.apply_chat_template(
                msgs, tools=tools, tokenize=False, add_generation_prompt=True,
            )
            f_text = teacher_tokenizer.apply_chat_template(
                [*msgs, tgt_norm], tools=tools, tokenize=False, add_generation_prompt=False,
            )
            if isinstance(p_text, str) and isinstance(f_text, str) and f_text.startswith(p_text):
                p_ids = encode_text_plain(teacher_tokenizer, p_text)
                f_ids = encode_text_plain(teacher_tokenizer, f_text)
                c_ids = f_ids[len(p_ids):] if f_ids[:len(p_ids)] == p_ids else encode_text_plain(
                    teacher_tokenizer, f_text[len(p_text):]
                )
                if p_ids and c_ids:
                    return p_ids, c_ids
        except Exception:
            pass
    p_text = '\n'.join(f"{m.get('role', 'user')}: {m.get('content') or ''}" for m in msgs) + '\nassistant: '
    a_text = str(tgt_norm.get('content') or '')
    if not a_text and tgt_norm.get('tool_calls'):
        a_text = json.dumps(tgt_norm['tool_calls'], ensure_ascii=False)
    p_ids = encode_text_plain(teacher_tokenizer, p_text)
    c_ids = encode_text_plain(teacher_tokenizer, a_text)
    return (p_ids, c_ids) if (p_ids and c_ids) else None


def _is_episode_excluded(rec: Mapping[str, Any], excluded: set[str], *, include_non_train: bool = False) -> bool:
    split = rec.get('split')
    if split is not None and not include_non_train:
        if str(split).strip().lower() != 'train':
            return True
    for key in ('task_id', 'taskId', 'id', 'source_group', 'sourceGroup', 'task_family', 'taskFamily'):
        val = rec.get(key)
        if val and str(val) in excluded:
            return True
    for key in ('task_ids', 'taskIds', 'source_groups', 'sourceGroups'):
        vals = rec.get(key) or ()
        if any(str(v) in excluded for v in vals if v):
            return True
    return False


def _submit_topk_sample(
    sampling_client: Any,
    full_ids: Sequence[int],
    *,
    k: int,
    last_n: int,
    model_input_cls: Any | None = None,
    sampling_params_cls: Any | None = None,
) -> Any:
    """Invoke Tinker ``sample(..., include_prompt_logprobs=True, topk_prompt_logprobs=K, max_tokens=1)``."""
    eff_k = clamp_topk(k)
    if model_input_cls is None or sampling_params_cls is None:
        import tinker

        if model_input_cls is None:
            model_input_cls = tinker.ModelInput
        if sampling_params_cls is None:
            sampling_params_cls = tinker.types.SamplingParams

    mi = model_input_cls.from_ints([int(t) for t in full_ids])
    sp = sampling_params_cls(max_tokens=1, temperature=0.0)
    try:
        return sampling_client.sample(
            mi,
            num_samples=1,
            sampling_params=sp,
            include_prompt_logprobs=True,
            topk_prompt_logprobs=eff_k,
            prompt_logprobs_last_n=int(last_n),
        )
    except TypeError:
        return sampling_client.sample(
            mi,
            num_samples=1,
            sampling_params=sp,
            include_prompt_logprobs=True,
            topk_prompt_logprobs=eff_k,
        )


def score_episodes_with_tinker_topk(
    episodes: Sequence[Mapping[str, Any]],
    *,
    sampling_client: Any,
    teacher_tokenizer: Any,
    student_tokenizer: Any,
    teacher_renderer: Any | None = None,
    teacher_model: str = TINKER_FREE_MODEL,
    k: int = DEFAULT_TOPK,
    min_mapped_mass: float = DEFAULT_MIN_MAPPED_MASS,
    allow_first_subtoken_fallback: bool = True,
    on_policy_failures: bool = False,
    failures_only: bool = False,
    max_in_flight: int = 16,
    timeout_s: float = 180.0,
    max_retries: int = 3,
    max_seq_len: int = 24576,
    rescore_existing: bool = False,
    excluded: set[str] | None = None,
    include_non_train: bool = False,
    limit_turns: int | None = None,
    model_input_cls: Any | None = None,
    sampling_params_cls: Any | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    """Score trajectory episodes via Tinker top-K prompt logprobs and align to student token IDs.

    Returns ``(enriched_episodes, sidecar_entries, summary_stats)``.
    """
    eff_k = clamp_topk(k)
    excl = set(excluded or ())
    s_vocab_size = tokenizer_vocab_size(student_tokenizer)
    s_index = StudentVocabIndex(student_tokenizer, vocab_size=s_vocab_size)
    t_decode_cache: dict[int, str] = {}

    enriched: list[dict[str, Any]] = []
    sidecar_entries: list[dict[str, Any]] = []

    stats: dict[str, Any] = {
        'teacher_model': str(teacher_model),
        'k': int(eff_k),
        'min_mapped_mass': float(min_mapped_mass),
        'episodes_in': len(episodes),
        'episodes_kept': 0,
        'episodes_skipped_excluded': 0,
        'episodes_skipped_filter': 0,
        'turns_total': 0,
        'turns_scored_api': 0,
        'turns_reused_piggyback': 0,
        'turns_failed_api': 0,
        'turns_skipped_length': 0,
        'turns_skipped_unrenderable': 0,
        'on_policy_failure_turns': 0,
        'aligned_positions_total': 0,
        'student_tokens_total': 0,
    }

    # Build turn work items while keeping references to enriched episode turn dicts.
    work_items: list[dict[str, Any]] = []
    for ep_idx, raw_ep in enumerate(episodes):
        if _is_episode_excluded(raw_ep, excl, include_non_train=include_non_train):
            stats['episodes_skipped_excluded'] += 1
            continue
        passed = bool(raw_ep.get('passed', True)) and not bool(
            raw_ep.get('criticalFailure') or raw_ep.get('critical_failure')
        )
        is_failure = not passed
        if failures_only and not is_failure:
            stats['episodes_skipped_filter'] += 1
            continue
        if is_failure and not (on_policy_failures or failures_only):
            stats['episodes_skipped_filter'] += 1
            continue

        ep_copy = copy.deepcopy(dict(raw_ep))
        if is_failure:
            ep_copy['on_policy_only'] = True
        turns = ep_copy.get('turns')
        if not isinstance(turns, list) or not turns:
            if isinstance(ep_copy.get('messages'), list):
                turns = [ep_copy]
            else:
                stats['episodes_skipped_filter'] += 1
                continue

        stats['episodes_kept'] += 1
        enriched.append(ep_copy)

        model_id = str(ep_copy.get('model_id') or '').lower()
        is_lfm3 = 'lfm3' in model_id
        task_id = str(ep_copy.get('task_id') or ep_copy.get('taskId') or ep_copy.get('episode_id') or f'ep_{ep_idx}')

        for t_idx, turn in enumerate(turns):
            if not isinstance(turn, dict):
                continue
            if limit_turns is not None and stats['turns_total'] >= int(limit_turns):
                break
            stats['turns_total'] += 1
            if is_failure:
                turn['on_policy_only'] = True
                stats['on_policy_failure_turns'] += 1

            s_rendered = render_student_turn_ids(
                turn,
                student_tokenizer,
                s_vocab_size,
                allow_exact_ids=is_lfm3,
            )
            if s_rendered is None:
                stats['turns_skipped_unrenderable'] += 1
                continue
            s_prompt_ids, s_sample_ids = s_rendered
            if len(s_prompt_ids) + len(s_sample_ids) > int(max_seq_len):
                stats['turns_skipped_length'] += 1
                continue

            # Fast path: reuse piggybacked topk_sample_logprobs captured live by tinker_rl_loop.py!
            piggy = turn.get('topk_sample_logprobs')
            t_comp_existing = turn.get('completion_ids')
            if (
                not rescore_existing
                and piggy is not None
                and isinstance(t_comp_existing, list)
                and t_comp_existing
            ):
                try:
                    raw_topk = unpack_raw_teacher_topk(piggy)
                    if len(raw_topk) == len(t_comp_existing):
                        aligned = align_teacher_topk_to_student(
                            t_comp_existing,
                            raw_topk,
                            teacher_tokenizer,
                            s_sample_ids,
                            student_tokenizer,
                            min_mapped_mass=min_mapped_mass,
                            max_k=eff_k,
                            allow_first_subtoken_fallback=allow_first_subtoken_fallback,
                            student_vocab_index=s_index,
                            teacher_decode_cache=t_decode_cache,
                        )
                        packed = pack_aligned_topk(aligned)
                        turn['teacher_topk'] = packed
                        stats['turns_reused_piggyback'] += 1
                        stats['aligned_positions_total'] += aligned.num_aligned
                        stats['student_tokens_total'] += len(s_sample_ids)
                        sidecar_entries.append({
                            'schema': SIDECAR_SCHEMA,
                            'teacher_model': str(teacher_model),
                            'task_id': task_id,
                            'invocation': str(turn.get('invocation_id') or 'root'),
                            'index': int(turn.get('turn_index', t_idx)),
                            'prompt_sha256': token_ids_sha256(s_prompt_ids),
                            'sample_sha256': token_ids_sha256(s_sample_ids),
                            'seq_len': len(s_sample_ids),
                            'on_policy_only': bool(turn.get('on_policy_only', False)),
                            'teacher_topk': packed,
                        })
                        continue
                except Exception:
                    pass

            t_rendered = render_teacher_turn_ids(
                turn,
                teacher_tokenizer,
                teacher_renderer=teacher_renderer,
            )
            if t_rendered is None:
                stats['turns_skipped_unrenderable'] += 1
                continue
            t_prompt_ids, t_comp_ids = t_rendered
            if len(t_prompt_ids) + len(t_comp_ids) > int(max_seq_len):
                stats['turns_skipped_length'] += 1
                continue

            work_items.append({
                'turn': turn,
                'task_id': task_id,
                'invocation': str(turn.get('invocation_id') or 'root'),
                'index': int(turn.get('turn_index', t_idx)),
                's_prompt_ids': s_prompt_ids,
                's_sample_ids': s_sample_ids,
                't_full_ids': t_prompt_ids + t_comp_ids,
                't_comp_ids': t_comp_ids,
                'on_policy_only': bool(turn.get('on_policy_only', False)),
                'attempt': 0,
            })

    inflight_limit = max(1, int(max_in_flight))
    pending: deque[dict[str, Any]] = deque(work_items)
    inflight: deque[tuple[dict[str, Any], Any]] = deque()

    def _submit_one(item: dict[str, Any]) -> bool:
        try:
            fut = _submit_topk_sample(
                sampling_client,
                item['t_full_ids'],
                k=eff_k,
                last_n=len(item['t_comp_ids']),
                model_input_cls=model_input_cls,
                sampling_params_cls=sampling_params_cls,
            )
            inflight.append((item, fut))
            return True
        except Exception as exc:
            item['attempt'] += 1
            if item['attempt'] <= int(max_retries):
                time.sleep(min(8.0, 0.5 * (2 ** (item['attempt'] - 1))))
                pending.append(item)
            else:
                stats['turns_failed_api'] += 1
                print(
                    json.dumps({
                        'event': 'tinker_topk_score_error',
                        'task_id': item['task_id'],
                        'index': item['index'],
                        'error': f'{type(exc).__name__}: {exc}',
                    }),
                    file=sys.stderr,
                    flush=True,
                )
            return False

    def _drain_one() -> None:
        item, fut = inflight.popleft()
        try:
            resp = await_tinker_future(fut, timeout_s=float(timeout_s), op_name='topk_prompt_logprobs')
            t_comp_ids = item['t_comp_ids']
            raw_topk = extract_tinker_topk_from_response(resp, prompt=True, last_n=len(t_comp_ids))
            if raw_topk is None or len(raw_topk) != len(t_comp_ids):
                raise RuntimeError(
                    f'Tinker returned topk_prompt_logprobs length '
                    f'{None if raw_topk is None else len(raw_topk)} != completion length {len(t_comp_ids)}'
                )
        except Exception as exc:
            item['attempt'] += 1
            if item['attempt'] <= int(max_retries):
                time.sleep(min(8.0, 0.5 * (2 ** (item['attempt'] - 1))))
                pending.append(item)
                return
            stats['turns_failed_api'] += 1
            print(
                json.dumps({
                    'event': 'tinker_topk_score_error',
                    'task_id': item['task_id'],
                    'index': item['index'],
                    'error': f'{type(exc).__name__}: {exc}',
                }),
                file=sys.stderr,
                flush=True,
            )
            return

        aligned = align_teacher_topk_to_student(
            item['t_comp_ids'],
            raw_topk,
            teacher_tokenizer,
            item['s_sample_ids'],
            student_tokenizer,
            min_mapped_mass=min_mapped_mass,
            max_k=eff_k,
            allow_first_subtoken_fallback=allow_first_subtoken_fallback,
            student_vocab_index=s_index,
            teacher_decode_cache=t_decode_cache,
        )
        packed = pack_aligned_topk(aligned)
        item['turn']['teacher_topk'] = packed
        stats['turns_scored_api'] += 1
        stats['aligned_positions_total'] += aligned.num_aligned
        stats['student_tokens_total'] += len(item['s_sample_ids'])
        sidecar_entries.append({
            'schema': SIDECAR_SCHEMA,
            'teacher_model': str(teacher_model),
            'task_id': item['task_id'],
            'invocation': item['invocation'],
            'index': item['index'],
            'prompt_sha256': token_ids_sha256(item['s_prompt_ids']),
            'sample_sha256': token_ids_sha256(item['s_sample_ids']),
            'seq_len': len(item['s_sample_ids']),
            'on_policy_only': bool(item['on_policy_only']),
            'teacher_topk': packed,
        })

    while pending or inflight:
        while pending and len(inflight) < inflight_limit:
            _submit_one(pending.popleft())
        if inflight:
            _drain_one()

    stats['aligned_token_rate'] = round(
        stats['aligned_positions_total'] / max(1, stats['student_tokens_total']),
        4,
    )
    stats['sidecar_entries'] = len(sidecar_entries)
    return enriched, sidecar_entries, stats


def score_jsonl_to_sidecar(
    *,
    in_paths: Sequence[Path],
    student_model: str | Path,
    out_sidecar: Path | None = None,
    out_jsonl: Path | None = None,
    sampler_path: str | None = None,
    base_model: str = TINKER_FREE_MODEL,
    key_file: str | Path | None = None,
    k: int = DEFAULT_TOPK,
    min_mapped_mass: float = DEFAULT_MIN_MAPPED_MASS,
    allow_first_subtoken_fallback: bool = True,
    on_policy_failures: bool = False,
    failures_only: bool = False,
    max_in_flight: int = 16,
    timeout_s: float = 180.0,
    max_retries: int = 3,
    max_seq_len: int = 24576,
    rescore_existing: bool = False,
    excluded: set[str] | None = None,
    include_non_train: bool = False,
    limit_turns: int | None = None,
    sampling_client: Any | None = None,
    teacher_tokenizer: Any | None = None,
    teacher_renderer: Any | None = None,
    student_tokenizer: Any | None = None,
) -> dict[str, Any]:
    """End-to-end helper loading tokenizers/Tinker client, scoring JSONLs, and writing sidecar/JSONL."""
    episodes: list[dict[str, Any]] = []
    for p in in_paths:
        for row in _iter_jsonl(Path(p)):
            if isinstance(row, dict):
                episodes.append(row)

    if student_tokenizer is None:
        from transformers import AutoTokenizer

        local_only = Path(student_model).exists()
        student_tokenizer = AutoTokenizer.from_pretrained(
            str(student_model),
            local_files_only=local_only,
            trust_remote_code=True,
        )

    owned_sc = None
    teacher_label = str(sampler_path or base_model or TINKER_FREE_MODEL)
    try:
        if sampling_client is None:
            import tinker

            os.environ['TINKER_API_KEY'] = load_tinker_api_key(key_file)
            sc = tinker.ServiceClient()
            owned_sc = sc
            if sampler_path and str(sampler_path).startswith('tinker://'):
                sampling_client = sc.create_sampling_client(model_path=str(sampler_path))
            else:
                sampling_client = sc.create_sampling_client(base_model=teacher_label)
            if hasattr(sampling_client, 'result') and not hasattr(sampling_client, 'sample'):
                sampling_client = sampling_client.result()
            elif hasattr(sampling_client, 'result') and callable(getattr(sampling_client, 'result')):
                try:
                    sampling_client = sampling_client.result()
                except Exception:
                    pass
        if teacher_tokenizer is None:
            resolved_model = teacher_label
            if hasattr(sampling_client, 'get_base_model'):
                try:
                    bm = sampling_client.get_base_model()
                    if bm:
                        resolved_model = str(bm)
                except Exception:
                    pass
            teacher_renderer, teacher_tokenizer = load_tinker_renderer_and_tokenizer(
                sampling_client,
                model_name=resolved_model,
            )

        enriched, sidecar_entries, stats = score_episodes_with_tinker_topk(
            episodes,
            sampling_client=sampling_client,
            teacher_tokenizer=teacher_tokenizer,
            student_tokenizer=student_tokenizer,
            teacher_renderer=teacher_renderer,
            teacher_model=teacher_label,
            k=k,
            min_mapped_mass=min_mapped_mass,
            allow_first_subtoken_fallback=allow_first_subtoken_fallback,
            on_policy_failures=on_policy_failures,
            failures_only=failures_only,
            max_in_flight=max_in_flight,
            timeout_s=timeout_s,
            max_retries=max_retries,
            max_seq_len=max_seq_len,
            rescore_existing=rescore_existing,
            excluded=excluded,
            include_non_train=include_non_train,
            limit_turns=limit_turns,
        )
    finally:
        if owned_sc is not None:
            close_tinker_client(owned_sc)

    if out_jsonl is not None:
        out_j = Path(out_jsonl)
        out_j.parent.mkdir(parents=True, exist_ok=True)
        tmp_j = out_j.with_name(f'.{out_j.name}.{os.getpid()}.tmp')
        with tmp_j.open('w', encoding='utf-8', newline='\n') as fh:
            for ep in enriched:
                fh.write(json.dumps(ep, ensure_ascii=False) + '\n')
        os.replace(tmp_j, out_j)
        stats['out_jsonl'] = str(out_j)

    if out_sidecar is not None:
        written = write_topk_sidecar(out_sidecar, sidecar_entries)
        stats['out_sidecar'] = str(written)

    return stats


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description='Pre-score NatLang trajectory JSONLs with Tinker sparse top-K logprobs aligned to LFM3.'
    )
    p.add_argument('--in-jsonl', action='append', type=Path, required=True,
                   help='Input trajectory JSONL (repeatable)')
    p.add_argument('--student-model', '--base-model', dest='student_model', required=True,
                   help='Student HF model/tokenizer path (e.g. LFM3-1.7B)')
    p.add_argument('--out-jsonl', type=Path, default=None,
                   help='Output enriched trajectory JSONL with inline compact teacher_topk')
    p.add_argument('--out-sidecar', type=Path, default=None,
                   help='Output compact aligned top-K sidecar (.jsonl or .pkl) for exp0_sft.py --tinker-topk-sidecar')
    p.add_argument('--sampler-path', default=None,
                   help=f'Optional Tinker sampler path (tinker://...) or base model (default: {TINKER_FREE_MODEL})')
    p.add_argument('--base-model-tinker', default=TINKER_FREE_MODEL,
                   help=f'Tinker base model when --sampler-path is omitted (default: {TINKER_FREE_MODEL})')
    p.add_argument('--key-file', type=Path, default=None,
                   help='Optional Tinker API key file (defaults to load_tinker_api_key discovery)')
    p.add_argument('--topk', type=int, default=DEFAULT_TOPK,
                   help='Teacher top-K per position (default 16, strictly clamped <= 20)')
    p.add_argument('--min-mapped-mass', type=float, default=DEFAULT_MIN_MAPPED_MASS,
                   help='Drop aligned positions with mapped teacher mass below this threshold (default 0.5)')
    p.add_argument('--no-first-subtoken-fallback', action='store_true', default=False,
                   help='Disable first-subtoken fallback for multi-token teacher pieces')
    p.add_argument('--on-policy-failures', action='store_true', default=False,
                   help='Also score failed student rollouts and mark them on_policy_only=True (pure KL, zero hard CE)')
    p.add_argument('--failures-only', action='store_true', default=False,
                   help='Score ONLY failed student rollouts marked on_policy_only=True')
    p.add_argument('--max-in-flight', type=int, default=16,
                   help='Concurrent in-flight Tinker sample calls (default 16)')
    p.add_argument('--timeout-s', type=float, default=180.0,
                   help='Per-call Tinker timeout in seconds (default 180)')
    p.add_argument('--max-retries', type=int, default=3,
                   help='Retries per turn on transient Tinker failure (default 3)')
    p.add_argument('--max-seq-len', type=int, default=24576,
                   help='Maximum sequence length in tokens (default 24576)')
    p.add_argument('--rescore-existing', action='store_true', default=False,
                   help='Ignore piggybacked topk_sample_logprobs on turns and re-score with Tinker')
    p.add_argument('--manifest', action='append', default=[],
                   help='Explicit held-out manifest.json path(s) for fail-closed exclusion')
    p.add_argument('--include-non-train', action='store_true', default=False,
                   help='Allow non-train splits (default: drop split != train)')
    p.add_argument('--limit-turns', type=int, default=None,
                   help='Optional cap on number of turns processed (for smokes)')
    args = p.parse_args(argv)
    if args.out_jsonl is None and args.out_sidecar is None:
        p.error('At least one of --out-jsonl or --out-sidecar is required')
    return args


def main(argv: Sequence[str] | None = None) -> int:
    args = parse_args(argv)
    excluded: set[str] = set()
    try:
        from ingest_evolve_tasks import load_held_exclusions

        excluded, _ = load_held_exclusions(list(args.manifest) if args.manifest else None)
    except Exception:
        excluded = set()

    stats = score_jsonl_to_sidecar(
        in_paths=args.in_jsonl,
        student_model=args.student_model,
        out_sidecar=args.out_sidecar,
        out_jsonl=args.out_jsonl,
        sampler_path=args.sampler_path,
        base_model=args.base_model_tinker,
        key_file=args.key_file,
        k=clamp_topk(args.topk),
        min_mapped_mass=float(args.min_mapped_mass),
        allow_first_subtoken_fallback=not bool(args.no_first_subtoken_fallback),
        on_policy_failures=bool(args.on_policy_failures),
        failures_only=bool(args.failures_only),
        max_in_flight=int(args.max_in_flight),
        timeout_s=float(args.timeout_s),
        max_retries=int(args.max_retries),
        max_seq_len=int(args.max_seq_len),
        rescore_existing=bool(args.rescore_existing),
        excluded=excluded,
        include_non_train=bool(args.include_non_train),
        limit_turns=args.limit_turns,
    )
    print(json.dumps({'event': 'tinker_topk_prescore_complete', **stats}), flush=True)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
