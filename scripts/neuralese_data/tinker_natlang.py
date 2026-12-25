#!/usr/bin/env python3
"""Big-sibling Natlang LoRA training, offloaded GRPO, and export on Thinking Machines Tinker ($0.00 free tier).

Drives remote LoRA training on ``thinkingmachines/Inkling-2-Mini:peft:65536:free`` (or any Tinker model) from a
lightweight local CPU client without consuming local DGX GPU cycles:
  - ``check``:  Verify Tinker API credentials, available Inkling/free models, and optional logprob smoke test.
  - ``sft``:    Fine-tune a Natlang LoRA on verified per-call trajectories (e.g. ``aei1/r0014/mix/rows.jsonl.zst``),
                enforcing fail-closed held-v3 exclusion, action-only loss masking, and zero-weight teacher reasoning.
  - ``grpo``:   Offloaded RL (``importance_sampling`` / ``gspo`` / ``ppo`` / ``cispo`` / ``stable_reinforce``) over
                verified rollout groups, scoring timed-out/truncated episodes as 0.0 so runaway thinking gets negative
                advantage.
  - ``export``: Export and download Apache-2.0 LoRA adapter files locally via ``save_weights_external`` +
                ``RestClient.get_external_weights_urls`` for local DGX serving and continuous LFM3<->Inkling bridging.
"""
from __future__ import annotations

import argparse
import hashlib
import inspect
import json
import math
import os
import random
import re
import subprocess
import sys
import time
import urllib.request
import weakref
from collections import defaultdict
from pathlib import Path
from typing import Any, Callable, Iterable, Iterator, Mapping, Sequence

import torch

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
for _p in (str(REPO / 'training' / 'neuralese'), str(REPO), str(HERE)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from natlang_neuralese.common.jsonio import write_json_durable  # noqa: E402
from score_decision_teacher import (  # noqa: E402
    TINKER_FREE_MODEL,
    _encode_tinker_text,
    load_tinker_api_key,
    load_tinker_renderer_and_tokenizer,
)

TINKER_OAI_BASE_URL = 'https://tinker.thinkingmachines.dev/services/tinker-prod/oai/api/v1'
DEFAULT_MAX_SEQ_LEN = 61440  # Safely below the 65,536-token free-tier context cap.
DEFAULT_TINKER_OP_TIMEOUT_S = 300.0  # Upper bound for any Tinker RPC future wait (prevents infinite HTTP/2 hangs).
_THINK_CLOSE_MARKERS = ('</think>', '<|/think|>', '</thought>')
RL_THINK_WEIGHT_DEFAULT = 0.20

_DATUM_KL_SCALES: weakref.WeakKeyDictionary[Any, float] = weakref.WeakKeyDictionary()
_DATUM_KL_SCALES_BY_ID: dict[int, tuple[Any, float]] = {}
_DATUM_KL_SCALES_BY_ID_MAX = 4096


def register_datum_kl_scale(datum: Any, scale: float) -> None:
    """Attach a per-datum RL token scale (``ep_unit_scale * g_scale``) without mutating frozen ``tinker.Datum``."""
    sc = float(scale)
    if not (math.isfinite(sc) and sc > 0.0):
        return
    try:
        _DATUM_KL_SCALES[datum] = sc
        return
    except TypeError:
        pass
    # Pydantic/frozen tinker.Datum instances may be unhashable or non-weakrefable;
    # keep a bounded id-keyed fallback storing the object reference so id reuse cannot alias.
    if len(_DATUM_KL_SCALES_BY_ID) >= _DATUM_KL_SCALES_BY_ID_MAX:
        _DATUM_KL_SCALES_BY_ID.pop(next(iter(_DATUM_KL_SCALES_BY_ID)))
    _DATUM_KL_SCALES_BY_ID[id(datum)] = (datum, sc)


def get_datum_kl_scale(datum: Any, default: float = 1.0) -> float:
    """Retrieve the per-datum RL token scale attached by ``build_grpo_datums`` (defaults to ``1.0``)."""
    try:
        val = _DATUM_KL_SCALES.get(datum)
        if val is not None and math.isfinite(float(val)) and float(val) > 0.0:
            return float(val)
    except TypeError:
        pass
    hit = _DATUM_KL_SCALES_BY_ID.get(id(datum))
    if hit is not None and hit[0] is datum:
        sc = float(hit[1])
        if math.isfinite(sc) and sc > 0.0:
            return sc
    return float(default)


def await_tinker_future(
    fut: Any,
    *,
    timeout_s: float = DEFAULT_TINKER_OP_TIMEOUT_S,
    op_name: str = 'tinker_op',
) -> Any:
    """Wait on a Tinker APIFuture / Future with an explicit timeout so stale HTTP/2 sockets never hang forever.

    Never calls deprecated ``fut.cancel()`` on timeout, avoiding SDK cancel-and-resubmit thrash.
    """
    fut_getter = getattr(fut, 'future', None)
    wait_target = fut_getter() if callable(fut_getter) else fut
    if not hasattr(wait_target, 'result'):
        return wait_target
    try:
        if float(timeout_s) > 0.0:
            try:
                return wait_target.result(timeout=float(timeout_s))
            except TypeError as exc:
                if 'timeout' not in str(exc):
                    raise
                return wait_target.result()
        return wait_target.result()
    except TimeoutError as exc:
        raise TimeoutError(f'Tinker {op_name} timed out after {float(timeout_s):.1f}s') from exc


def close_tinker_client(
    client: Any,
    *,
    status: str = 'interrupted',
    detail: str | None = 'client closed',
    timeout_s: float = 15.0,
) -> None:
    """Best-effort close of a Tinker ServiceClient/RestClient so server-side training slots & heartbeats stop promptly."""
    if client is None:
        return
    closed_ok = False
    closer = getattr(client, 'close', None)
    if callable(closer):
        try:
            try:
                sig = inspect.signature(closer)
                params = list(sig.parameters.values())
                accepts_status = any(
                    p.name == 'status' or p.kind == inspect.Parameter.VAR_POSITIONAL
                    for p in params
                ) or (len(params) >= 1 and params[0].kind in (
                    inspect.Parameter.POSITIONAL_ONLY,
                    inspect.Parameter.POSITIONAL_OR_KEYWORD,
                ))
            except (TypeError, ValueError):
                accepts_status = False
            if accepts_status:
                try:
                    res = closer(status, detail=detail)
                except TypeError:
                    res = closer(status)
            else:
                res = closer()
            if res is not None and hasattr(res, 'result') and callable(res.result):
                try:
                    res.result(timeout=float(timeout_s))
                except TypeError:
                    res.result()
            closed_ok = True
        except Exception:
            closed_ok = False
    if not closed_ok:
        # Only close holders directly owned by a ServiceClient (_session_holder / _rest_holder);
        # never close child SamplingClient/TrainingClient `.holder`, which is shared with parent ServiceClient!
        for attr in ('_session_holder', '_rest_holder'):
            holder = getattr(client, attr, None)
            holder_close = getattr(holder, 'close', None)
            if callable(holder_close):
                try:
                    holder_close()
                except Exception:
                    pass


def check_rl_think_weight(value: float) -> float:
    """Validate ``--rl-think-weight`` in ``[0.0, 1.0]`` (default ``0.20``; ``1.0`` opts out)."""
    w = float(value)
    if not math.isfinite(w) or not (0.0 <= w <= 1.0):
        raise ValueError(f'--rl-think-weight must be a finite float in [0.0, 1.0], got {value!r}')
    return w


def _resolve_think_close_id(tokenizer: Any) -> int | None:
    """Resolve a single-token ``</think>`` (or equivalent) closing id from ``tokenizer``, if present."""
    if tokenizer is None:
        return None
    special = _encode_special_any(tokenizer, _THINK_CLOSE_MARKERS)
    if special is not None:
        return special
    if hasattr(tokenizer, 'token_to_id'):
        for marker in _THINK_CLOSE_MARKERS:
            try:
                tid = tokenizer.token_to_id(marker)
            except Exception:
                tid = None
            if isinstance(tid, int) and tid >= 0:
                return int(tid)
    if hasattr(tokenizer, 'convert_tokens_to_ids'):
        unk_id = getattr(tokenizer, 'unk_token_id', None)
        for marker in _THINK_CLOSE_MARKERS:
            try:
                tid = tokenizer.convert_tokens_to_ids(marker)
            except Exception:
                tid = None
            if isinstance(tid, int) and tid >= 0 and (unk_id is None or tid != unk_id):
                return int(tid)
    return None


def _completion_think_mask(
    completion_ids: Sequence[int],
    *,
    prompt_ids: Sequence[int] | None = None,
    tokenizer: Any | None = None,
    think_close_id: int | None = None,
) -> list[bool] | None:
    """Boolean mask over ``completion_ids``: True on thinking tokens, False on post-think action/answer tokens.

    Supports both explicit ``</think>`` token IDs (matching ``grpo.think_mask``: up to and including the first
    closing token, or all True when unclosed) and Inkling ``<|content_thinking|>...<|end_message|>`` spans.
    Returns ``None`` when neither ``think_close_id`` nor a tokenizer with recognizable thinking tokens is supplied.
    """
    n = len(completion_ids)
    if think_close_id is not None:
        close_int = int(think_close_id)
        mask = [True] * n
        for idx, tid in enumerate(completion_ids):
            if int(tid) == close_int:
                for j in range(idx + 1, n):
                    mask[j] = False
                break
        return mask
    if tokenizer is None:
        return None
    think_tok = _encode_special_any(tokenizer, ('content_thinking', '<|content_thinking|>'))
    end_tok = _encode_special_any(tokenizer, ('end_message', '<|end_message|>'))
    msg_model_tok = _encode_special_any(tokenizer, ('message_model', '<|message_model|>'))
    if think_tok is not None and end_tok is not None:
        in_think = False
        if prompt_ids:
            for tid in prompt_ids:
                t_int = int(tid)
                if t_int == think_tok:
                    in_think = True
                elif t_int == end_tok:
                    in_think = False
        mask = [False] * n
        for idx, tid in enumerate(completion_ids):
            t_int = int(tid)
            if t_int == think_tok:
                in_think = True
                mask[idx] = True
                if msg_model_tok is not None and idx > 0 and int(completion_ids[idx - 1]) == msg_model_tok:
                    mask[idx - 1] = True
            elif in_think:
                mask[idx] = True
                if t_int == end_tok:
                    in_think = False
        return mask
    resolved_close = _resolve_think_close_id(tokenizer)
    if resolved_close is not None:
        return _completion_think_mask(completion_ids, think_close_id=resolved_close)
    return None


# --------------------------------------------------------------------------- Held Exclusion & Provenance


def _git_commit() -> str:
    try:
        out = subprocess.check_output(['git', '-C', str(REPO), 'rev-parse', 'HEAD'], stderr=subprocess.DEVNULL)
        return out.decode('utf-8').strip()
    except Exception:
        return 'unknown'


def load_held_exclusions(
    held_manifest: str | os.PathLike[str] | None = None,
    *,
    allow_unverified: bool = False,
) -> frozenset[str]:
    """Fail-closed unified loader matching ``scripts/ingest_evolve_tasks.py:load_held_exclusions``.

    Loads the full exclusion union across ``training/source-split-reservations.json``,
    ``training/public-10x-benchmark-exclusions.json``, and all discovered/registered held manifests
    (``held-v2``, ``held-v3``, ``held-v4``, ``held-inv``, reservation manifests) plus any explicit
    ``held_manifest`` override.
    """
    try:
        scripts_dir = str(REPO / 'scripts')
        if scripts_dir not in sys.path:
            sys.path.insert(0, scripts_dir)
        import ingest_evolve_tasks as iet

        merged: set[str] = set()
        repo_ids, _ = iet.load_held_exclusions(None)
        merged.update(str(x) for x in repo_ids if x)
        if held_manifest is not None:
            extra_ids, _ = iet.load_held_exclusions([str(held_manifest)])
            merged.update(str(x) for x in extra_ids if x)
        try:
            import grpo as grpo_mod
            from natlang_neuralese.rl import held_eval

            default_manifest = grpo_mod.default_held()
            if default_manifest is not None:
                merged.update(str(x) for x in held_eval.exclusion_ids(default_manifest) if x)
        except Exception:
            pass
        if not merged:
            raise RuntimeError('Unified held exclusion loader returned an empty exclusion set')
        return frozenset(merged)
    except Exception as exc:
        if allow_unverified:
            return frozenset()
        raise RuntimeError(
            f'Refusing to train without verified held-eval exclusions ({exc}); pass --held-manifest PATH.'
        ) from exc


def row_is_held(row: Mapping[str, Any], excluded: frozenset[str], *, check_split: bool = True) -> bool:
    """Return True if a row carries a non-train split or its task/source identifiers intersect ``excluded``."""
    if check_split:
        for split_key in ('split', 'executor_split'):
            split_val = row.get(split_key)
            if split_val is not None and str(split_val).strip().lower() not in ('', 'train', 'student_train'):
                return True
    if not excluded:
        return False
    for key in ('task_id', 'taskId', 'id', 'case_id', 'source_group', 'sourceGroup', 'group'):
        val = row.get(key)
        if val is not None and str(val) in excluded:
            return True
    for list_key in ('source_groups', 'sourceGroups', 'source_ids', 'sourceIds', 'task_ids', 'taskIds'):
        vals = row.get(list_key)
        if isinstance(vals, (list, tuple, set)):
            if any(str(v) in excluded for v in vals if v):
                return True
    return False


# --------------------------------------------------------------------------- Row Loading (.jsonl / .jsonl.zst)


def iter_jsonl_rows(paths: Sequence[str | os.PathLike[str]]) -> Iterator[dict[str, Any]]:
    """Stream JSON objects from plain ``.jsonl`` or zstd-compressed ``.jsonl.zst`` files."""
    for raw_path in paths:
        path = Path(raw_path)
        if not path.is_file():
            raise FileNotFoundError(f'Input file not found: {path}')
        if path.suffix == '.zst':
            try:
                import zstandard  # type: ignore[import-not-found]
                with path.open('rb') as fh:
                    dctx = zstandard.ZstdDecompressor()
                    with dctx.stream_reader(fh) as reader:
                        import io
                        for line in io.TextIOWrapper(reader, encoding='utf-8'):
                            line = line.strip()
                            if line:
                                yield json.loads(line)
            except ImportError:
                proc = subprocess.Popen(
                    ['zstdcat', str(path)],
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    text=True,
                    encoding='utf-8',
                )
                assert proc.stdout is not None
                try:
                    for line in proc.stdout:
                        line = line.strip()
                        if line:
                            yield json.loads(line)
                finally:
                    proc.stdout.close()
                    rc = proc.wait()
                    if rc != 0:
                        err = proc.stderr.read() if proc.stderr else ''
                        raise RuntimeError(f'zstdcat failed on {path} (exit {rc}): {err}')
        else:
            with path.open('r', encoding='utf-8') as fh:
                for line in fh:
                    line = line.strip()
                    if line:
                        yield json.loads(line)


# --------------------------------------------------------------------------- Tokenization & Datum Building


def _apply_chat_ids(
    tokenizer: Any,
    messages: Sequence[dict[str, Any]],
    *,
    tools: Sequence[dict[str, Any]] | None = None,
    add_generation_prompt: bool = False,
) -> list[int]:
    """Render ``messages`` (+ optional ``tools``) into token IDs using ``tokenizer``."""
    if hasattr(tokenizer, 'apply_chat_template'):
        kwargs: dict[str, Any] = {
            'tokenize': True,
            'add_generation_prompt': bool(add_generation_prompt),
        }
        if tools:
            kwargs['tools'] = list(tools)
        try:
            out = tokenizer.apply_chat_template(list(messages), **kwargs)
        except TypeError:
            kwargs.pop('tools', None)
            out = tokenizer.apply_chat_template(list(messages), **kwargs)
        if isinstance(out, dict):
            out = out.get('input_ids', [])
        if hasattr(out, 'tolist'):
            out = out.tolist()
        if isinstance(out, list) and out and isinstance(out[0], list):
            out = out[0]
        return [int(t) for t in out]
    # Minimal fallback for unit-test stub tokenizers
    parts = []
    for m in messages:
        role = str(m.get('role') or 'user')
        content = m.get('content') or ''
        tc = m.get('tool_calls')
        if tc:
            content = (str(content) + '\n' + json.dumps(tc, ensure_ascii=False)).strip()
        parts.append(f'{role}: {content}')
    if add_generation_prompt:
        parts.append('assistant: ')
    text = '\n'.join(parts)
    if hasattr(tokenizer, 'encode'):
        try:
            return [int(t) for t in tokenizer.encode(text, add_special_tokens=False)]
        except TypeError:
            return [int(t) for t in tokenizer.encode(text)]
    return [ord(ch) for ch in text]


def _normalize_message_for_renderer(msg: Mapping[str, Any]) -> dict[str, Any]:
    """Normalize Natlang custom content parts (e.g. ``{"type": "teacher_text", "text": ...}``) to OpenAI ``text``."""
    out = dict(msg)
    content = out.get('content')
    if isinstance(content, list):
        norm_parts: list[Any] = []
        for part in content:
            if isinstance(part, Mapping):
                ptype = str(part.get('type') or '')
                if ptype in ('teacher_text', 'neuralese_text', 'input_text', 'output_text'):
                    norm_parts.append({'type': 'text', 'text': str(part.get('text') or part.get('content') or '')})
                else:
                    norm_parts.append(dict(part))
            elif isinstance(part, str):
                norm_parts.append({'type': 'text', 'text': part})
        out['content'] = norm_parts
    tool_calls = out.get('tool_calls')
    if isinstance(tool_calls, list):
        clean_calls: list[Any] = []
        for tc in tool_calls:
            if not isinstance(tc, Mapping):
                clean_calls.append(tc)
                continue
            tc_copy = dict(tc)
            fn = tc_copy.get('function')
            if isinstance(fn, Mapping):
                fn_copy = dict(fn)
                raw_args = fn_copy.get('arguments')
                if isinstance(raw_args, str):
                    try:
                        json.loads(raw_args)
                    except ValueError:
                        fn_copy['arguments'] = json.dumps({'_malformed_arguments': raw_args}, ensure_ascii=False)
                tc_copy['function'] = fn_copy
            clean_calls.append(tc_copy)
        out['tool_calls'] = clean_calls
    return out


def _normalize_target_message(target: Mapping[str, Any]) -> dict[str, Any]:
    """Normalize a Natlang rollout target dict into a standard assistant message."""
    msg: dict[str, Any] = {'role': str(target.get('role') or 'assistant')}
    content = target.get('content')
    if isinstance(content, list):
        chunks = [
            str(p.get('text') or p.get('content') or '') if isinstance(p, Mapping) else str(p)
            for p in content
        ]
        msg['content'] = ''.join(chunks)
    else:
        msg['content'] = '' if content is None else str(content)
    if target.get('tool_calls'):
        msg['tool_calls'] = list(target['tool_calls'])
    for rkey in ('reasoning_content', 'reasoning'):
        if target.get(rkey):
            msg[rkey] = str(target[rkey])
            break
    return msg


def _strip_empty_think(content: str) -> str:
    """Remove empty ``<think></think>`` blocks (never trained as targets)."""
    stripped = content.lstrip()
    for open_tag, close_tag in (('<think>', '</think>'), ('<|think|>', '<|/think|>')):
        if stripped.startswith(open_tag):
            end = stripped.find(close_tag)
            if end != -1 and not stripped[len(open_tag):end].strip():
                return stripped[end + len(close_tag):].lstrip()
    return content


def _find_action_start_token(
    tokenizer: Any,
    messages: Sequence[dict[str, Any]],
    target_msg: Mapping[str, Any],
    prompt_ids: Sequence[int],
    full_ids: Sequence[int],
    *,
    tools: Sequence[dict[str, Any]] | None = None,
) -> int:
    """Locate the token index where post-reasoning action/answer begins in ``full_ids``.

    Used on teacher rows so teacher reasoning stays zero-weight context while the action/tool_call/answer receives
    weight 1.0 (owner policy 2026-11-24).
    """
    prompt_len = len(prompt_ids)
    # Case 1: Structured reasoning_content field alongside action/tool_calls.
    reasoning = target_msg.get('reasoning_content') or target_msg.get('reasoning')
    if reasoning:
        only_reason = {'role': 'assistant', 'content': '', 'reasoning_content': str(reasoning)}
        try:
            prefix_ids = _apply_chat_ids(tokenizer, list(messages) + [only_reason], tools=tools, add_generation_prompt=False)
            lcp = prompt_len
            while lcp < min(len(prefix_ids), len(full_ids)) and prefix_ids[lcp] == full_ids[lcp]:
                lcp += 1
            if lcp > prompt_len:
                return lcp
        except Exception:
            pass

    # Case 2: Inline <think>...</think> in target content.
    content = str(target_msg.get('content') or '')
    for marker in _THINK_CLOSE_MARKERS:
        pos = content.find(marker)
        if pos != -1:
            after = content[pos + len(marker):]
            if not after.strip() and not target_msg.get('tool_calls'):
                # Pure-think target with no action/answer: zero weight all of it (caller drops empty-weight rows).
                return len(full_ids)
            if hasattr(tokenizer, 'decode'):
                # Scan completion tokens for the closing marker boundary.
                for idx in range(prompt_len + 1, len(full_ids) + 1):
                    decoded = tokenizer.decode(full_ids[prompt_len:idx], skip_special_tokens=False)
                    if marker in decoded:
                        return idx
            # Fallback: encode prefix up to marker.
            prefix_msg = {'role': 'assistant', 'content': content[:pos + len(marker)]}
            prefix_ids = _apply_chat_ids(tokenizer, list(messages) + [prefix_msg], tools=tools, add_generation_prompt=False)
            lcp = prompt_len
            while lcp < min(len(prefix_ids), len(full_ids)) and prefix_ids[lcp] == full_ids[lcp]:
                lcp += 1
            if lcp > prompt_len:
                return lcp
    return prompt_len


def _encode_special_any(tokenizer: Any, names: Sequence[str]) -> int | None:
    if not hasattr(tokenizer, 'encode_special'):
        return None
    for name in names:
        try:
            return int(tokenizer.encode_special(name))
        except Exception:
            continue
    return None


def _zero_inkling_thinking_weights(
    tokens: Sequence[int],
    weights: list[float],
    tokenizer: Any,
    start_pos: int,
) -> None:
    """Zero loss weights over Inkling ``<|message_model|><|content_thinking|>...<|end_message|>`` spans."""
    think_tok = _encode_special_any(tokenizer, ('content_thinking', '<|content_thinking|>'))
    end_tok = _encode_special_any(tokenizer, ('end_message', '<|end_message|>'))
    msg_model_tok = _encode_special_any(tokenizer, ('message_model', '<|message_model|>'))
    if think_tok is None or end_tok is None:
        return
    in_think = False
    for idx in range(start_pos, len(tokens)):
        tid = int(tokens[idx])
        if tid == think_tok:
            in_think = True
            weights[idx] = 0.0
            if msg_model_tok is not None and idx > start_pos and int(tokens[idx - 1]) == msg_model_tok:
                weights[idx - 1] = 0.0
        elif in_think:
            weights[idx] = 0.0
            if tid == end_tok:
                in_think = False


def build_sft_datum(
    row: Mapping[str, Any],
    tokenizer: Any,
    *,
    renderer: Any | None = None,
    max_seq_len: int = DEFAULT_MAX_SEQ_LEN,
    train_teacher_reasoning: bool = False,
    tinker_mod: Any | None = None,
) -> tuple[Any | None, str]:
    """Convert one per-call Natlang row into a shifted Tinker SFT ``Datum`` (or ``(None, reason)``).

    Returns ``(datum, 'ok')`` when valid, or ``(None, skip_reason)`` when skipped.
    """
    messages = row.get('messages')
    target_raw = row.get('target')
    if not isinstance(messages, list) or not messages or not isinstance(target_raw, Mapping):
        return None, 'missing_messages_or_target'

    tools = row.get('tools') if isinstance(row.get('tools'), list) else None
    target_msg = _normalize_target_message(target_raw)
    target_msg['content'] = _strip_empty_think(str(target_msg.get('content') or ''))
    if not target_msg['content'].strip() and not target_msg.get('tool_calls'):
        return None, 'empty_target'

    source = str(row.get('source') or '').strip().lower()
    is_teacher = source == 'teacher' or bool(row.get('teacher'))

    if tinker_mod is None:
        import tinker as tinker_mod

    if renderer is not None:
        from tml_renderers import chat as tr_chat, tinker as tr_tinker

        norm_messages = [_normalize_message_for_renderer(m) for m in messages]
        ml_prompt = tr_chat.MessageList.from_openai_chat_dicts(norm_messages, tools=tools)
        prompt_spans, _parser = renderer.render_for_completion(ml_prompt)
        prompt_mi = tr_tinker.token_spans_to_tinker_model_input(prompt_spans)
        prompt_ids = [int(t) for chunk in prompt_mi.chunks for t in chunk.tokens]

        ml_full = tr_chat.MessageList.from_openai_chat_dicts(norm_messages + [target_msg], tools=tools)
        examples = renderer.render_for_sft(ml_full)
        if not examples:
            return None, 'renderer_empty'
        full_mi, unshifted_weights = tr_tinker.training_example_to_tinker_model_input_and_weights(examples[0])
        full_ids = [int(t) for chunk in full_mi.chunks for t in chunk.tokens]
        if len(full_ids) > int(max_seq_len):
            return None, 'too_long'
        if len(full_ids) < 2 or len(full_ids) != len(unshifted_weights):
            return None, 'invalid_rendered_length'

        lcp = 0
        limit = min(len(prompt_ids), len(full_ids))
        while lcp < limit and prompt_ids[lcp] == full_ids[lcp]:
            lcp += 1
        if lcp < 1 or lcp >= len(full_ids):
            return None, 'invalid_prompt_boundary'

        # Per-call discipline: zero out all prompt/history tokens before the final target call.
        w_unshifted = [float(w) for w in unshifted_weights]
        for idx in range(lcp):
            w_unshifted[idx] = 0.0
        if is_teacher and not train_teacher_reasoning:
            _zero_inkling_thinking_weights(full_ids, w_unshifted, renderer.tokenizer, lcp)
        input_ids = full_ids[:-1]
        target_ids = full_ids[1:]
        weights = w_unshifted[1:]
        if sum(weights) <= 0.0:
            return None, 'teacher_reasoning_only' if is_teacher else 'zero_loss_tokens'
    else:
        prompt_ids = _apply_chat_ids(tokenizer, messages, tools=tools, add_generation_prompt=True)
        full_ids = _apply_chat_ids(tokenizer, list(messages) + [target_msg], tools=tools, add_generation_prompt=False)

        if len(full_ids) > int(max_seq_len):
            return None, 'too_long'

        # Find exact boundary where assistant completion begins.
        lcp = 0
        limit = min(len(prompt_ids), len(full_ids))
        while lcp < limit and prompt_ids[lcp] == full_ids[lcp]:
            lcp += 1
        prompt_len = lcp
        if prompt_len < 1 or prompt_len >= len(full_ids):
            return None, 'invalid_prompt_boundary'

        loss_start = prompt_len
        if is_teacher and not train_teacher_reasoning:
            loss_start = _find_action_start_token(
                tokenizer, messages, target_msg, full_ids[:prompt_len], full_ids, tools=tools,
            )
            if loss_start >= len(full_ids):
                return None, 'teacher_reasoning_only'

        # Next-token shift: input = full_ids[:-1], target = full_ids[1:].
        input_ids = full_ids[:-1]
        target_ids = full_ids[1:]
        n = len(input_ids)
        weights = [0.0] * n
        # Target token full_ids[j] sits at index j - 1 in target_ids.
        start_idx = max(0, loss_start - 1)
        for idx in range(start_idx, n):
            weights[idx] = 1.0
        if sum(weights) <= 0.0:
            return None, 'zero_loss_tokens'

    datum = tinker_mod.Datum(
        model_input=tinker_mod.ModelInput.from_ints(input_ids),
        loss_fn_inputs={
            'target_tokens': tinker_mod.TensorData.from_torch(torch.tensor(target_ids, dtype=torch.long)),
            'weights': tinker_mod.TensorData.from_torch(torch.tensor(weights, dtype=torch.float32)),
        },
    )
    return datum, 'ok'


DEFAULT_GRPO_MIN_STD = 0.25
DEFAULT_GRPO_MIN_REWARD_SPREAD = 1e-4
DEFAULT_GRPO_ALL_PASS_MIN_SPREAD = 0.05


def build_grpo_datums(
    rollouts: Sequence[Mapping[str, Any]],
    *,
    excluded: frozenset[str] = frozenset(),
    max_seq_len: int = DEFAULT_MAX_SEQ_LEN,
    score_timed_out_zero: bool = True,
    joint_supervisor_share: float = 0.5,
    adv_eps: float = 1e-6,
    min_std: float = DEFAULT_GRPO_MIN_STD,
    min_reward_spread: float = DEFAULT_GRPO_MIN_REWARD_SPREAD,
    all_pass_min_spread: float = DEFAULT_GRPO_ALL_PASS_MIN_SPREAD,
    loss_fn: str = 'importance_sampling',
    rl_think_weight: float = RL_THINK_WEIGHT_DEFAULT,
    tokenizer: Any | None = None,
    think_close_id: int | None = None,
    merge_prefix_chains: bool = True,
    prompt_mean_loss: bool = False,
    episode_mean_loss: bool | None = None,
    episode_mean_max_scale: float = 8.0,
    tinker_mod: Any | None = None,
) -> tuple[list[Any], dict[str, int | float]]:
    """Group rollouts by ``(task_id, group_id)``, compute group-normalized advantages, and emit Tinker RL ``Datum``s.

    Timed-out and truncated episodes are scored as ``0.0`` by default (never dropped), ensuring runaway reasoning
    receives negative advantage signal. When ``prompt_mean_loss=True`` (INTELLECT-4 / Dr. GRPO), advantages use
    centered ``r_i - mean(r_g)`` without std-dev division and each active prompt group ``g`` with ``T_g`` trained
    completion tokens is weighted by ``1 / T_g`` normalized to batch token-weighted mean ``1.0`` (``T_total / (G * T_g)``)
    so every prompt group contributes equal gradient mass regardless of trajectory length while preserving LR scale.
    When ``episode_mean_loss`` is enabled (default ``True`` whenever ``prompt_mean_loss=True``), each active episode
    within a group is additionally weighted by ``(T_g / K_g) / T_e`` (capped above by ``episode_mean_max_scale`` and
    renormalized to preserve ``T_g``) so long rambling passes cannot dominate crisp concise passes within the same
    group and within-group net advantage sum stays zero-bias.
    When ``prompt_mean_loss=False``, advantages divide by ``max(std_r, min_std, adv_eps)`` (default ``min_std=0.25``).
    In both modes, groups with ``max(r) - min(r) < min_reward_spread`` (default ``1e-4``) or all-pass groups with spread
    ``< all_pass_min_spread`` (default ``0.05``) are skipped so tiny token/call/floating jitter cannot be amplified.
    When ``tokenizer`` or ``think_close_id`` is provided and ``rl_think_weight < 1.0``, thinking tokens are multiplied
    by ``rl_think_weight * renorm`` and post-think tokens by ``1.0 * renorm`` (per-episode
    ``renorm = n_tokens / (w_think * n_think + n_post_think)``) so total episode PG weight stays invariant while
    boosting action/answer gradient share.
    """
    w_think = check_rl_think_weight(rl_think_weight)
    eff_min_std = float(min_std)
    eff_min_spread = float(min_reward_spread)
    eff_all_pass_spread = float(all_pass_min_spread)
    if not math.isfinite(eff_min_std) or eff_min_std < 0.0:
        raise ValueError(f'min_std must be finite and >= 0, got {min_std!r}')
    if not math.isfinite(eff_min_spread) or eff_min_spread < 0.0:
        raise ValueError(f'min_reward_spread must be finite and >= 0, got {min_reward_spread!r}')
    if not math.isfinite(eff_all_pass_spread) or eff_all_pass_spread < 0.0:
        raise ValueError(f'all_pass_min_spread must be finite and >= 0, got {all_pass_min_spread!r}')
    use_ep_mean = bool(prompt_mean_loss) if episode_mean_loss is None else bool(episode_mean_loss)
    max_ep_scale = float(episode_mean_max_scale)
    if not math.isfinite(max_ep_scale) or max_ep_scale < 1.0:
        raise ValueError(f'episode_mean_max_scale must be finite and >= 1.0, got {episode_mean_max_scale!r}')
    if tinker_mod is None:
        import tinker as tinker_mod

    groups: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    stats: dict[str, int | float] = {
        'total_rollouts': len(rollouts),
        'skipped_held': 0,
        'skipped_timed_out': 0,
        'scored_timed_out_zero': 0,
        'skipped_invalid': 0,
        'skipped_reanchor_failed': 0,
        'reanchor_failed_count': 0,
        'skipped_too_long': 0,
        'skipped_small_spread': 0,
        'skipped_all_pass_small_spread': 0,
        'groups_total': 0,
        'groups_with_spread': 0,
        'datums_before_merge': 0,
        'turns_merged': 0,
        'datums_built': 0,
        'reward_mean': 0.0,
        'min_std': eff_min_std,
        'rl_think_weight': float(w_think),
        'prompt_mean_loss': bool(prompt_mean_loss),
        'episode_mean_loss': use_ep_mean,
        'episode_mean_max_scale_applied': 1.0,
        'prompt_mean_token_weight_mean': 0.0,
        'think_tokens': 0,
        'post_think_tokens': 0,
    }

    for row in rollouts:
        if row.get('skip_rl') is True or row.get('reanchor_failed') is True:
            stats['skipped_reanchor_failed'] = int(stats['skipped_reanchor_failed']) + 1
            stats['reanchor_failed_count'] = int(stats['reanchor_failed_count']) + 1
            continue
        if row_is_held(row, excluded):
            stats['skipped_held'] = int(stats['skipped_held']) + 1
            continue
        is_to = bool(row.get('timed_out') or row.get('truncated'))
        if is_to and not score_timed_out_zero:
            stats['skipped_timed_out'] = int(stats['skipped_timed_out']) + 1
            continue
        prompt_ids = row.get('prompt_ids')
        comp_ids = row.get('completion_ids')
        comp_lps = row.get('sampling_logprobs')
        if (
            not isinstance(prompt_ids, list)
            or not prompt_ids
            or not isinstance(comp_ids, list)
            or not comp_ids
            or not isinstance(comp_lps, list)
            or len(comp_lps) != len(comp_ids)
        ):
            stats['skipped_invalid'] = int(stats['skipped_invalid']) + 1
            continue
        if len(prompt_ids) + len(comp_ids) > int(max_seq_len):
            stats['skipped_too_long'] = int(stats['skipped_too_long']) + 1
            continue
        try:
            raw_reward = float(row.get('reward', 0.0))
            clean_lps = [float(lp) for lp in comp_lps]
        except (TypeError, ValueError):
            stats['skipped_invalid'] = int(stats['skipped_invalid']) + 1
            continue
        if (not math.isfinite(raw_reward)) or any(not math.isfinite(lp) for lp in clean_lps):
            stats['skipped_invalid'] = int(stats['skipped_invalid']) + 1
            continue
        # Timed-out / truncated episodes can never earn positive credit (clamped <= 0.0), while preserving strictly
        # negative timeout penalties such as counterfactual_lift's -0.5 vs safe no-op SKIP (0.0).
        reward = min(0.0, raw_reward) if is_to else raw_reward
        if is_to:
            stats['scored_timed_out_zero'] = int(stats['scored_timed_out_zero']) + 1
        raw_passed = row.get('passed')
        passed_flag: bool | None = None if raw_passed is None else (False if is_to else bool(raw_passed))
        gkey = (str(row.get('task_id') or ''), str(row.get('group_id') or '0'))
        groups[gkey].append({
            'joint_role': row.get('joint_role'),
            'reward_scope': row.get('reward_scope'),
            'rubric_kind': str(row.get('rubric_kind') or ''),
            'executor_case_id': str(row.get('executor_case_id')) if row.get('executor_case_id') is not None else None,
            'episode_id': str(row.get('episode_id')) if row.get('episode_id') is not None else None,
            'prompt_ids': [int(t) for t in prompt_ids],
            'completion_ids': [int(t) for t in comp_ids],
            'sampling_logprobs': clean_lps,
            'reward': reward,
            'passed': passed_flag,
        })

    stats['groups_total'] = len(groups)
    datums: list[Any] = []
    all_rewards: list[float] = []
    grouped_pending_chains: list[tuple[int, list[dict[str, Any]]]] = []

    for items in groups.values():
        # Partition group baselines by reward scope so distinct credit scopes inside a single episode
        # (joint executor_case vs supervisor, or evolve_architect initial_executor vs architect/retry_executor)
        # never cross-contaminate advantages (e.g. failed initial attempts never earn positive advantage from repair).
        def _item_scope_and_unit(idx_i: int, x: Mapping[str, Any]) -> tuple[str, Any, str]:
            ekey_i = x['episode_id'] if x['episode_id'] is not None else f'__row_{idx_i}'
            raw_scope = x.get('reward_scope')
            if raw_scope == 'executor_case' and x.get('executor_case_id') is not None:
                return 'executor_case', (ekey_i, str(x['executor_case_id'])), ekey_i
            if isinstance(raw_scope, str) and raw_scope.strip():
                return raw_scope.strip(), ekey_i, ekey_i
            return '__ep__', ekey_i, ekey_i

        scope_rewards: dict[str, dict[Any, float]] = defaultdict(dict)
        scope_passed: dict[str, dict[Any, bool | None]] = defaultdict(dict)
        item_scopes: list[tuple[str, Any, str]] = []
        for idx_i, x in enumerate(items):
            skey, uid, ekey = _item_scope_and_unit(idx_i, x)
            item_scopes.append((skey, uid, ekey))
            if uid not in scope_rewards[skey]:
                scope_rewards[skey][uid] = x['reward']
                scope_passed[skey][uid] = x['passed']

        def _stats_for(r_map: Mapping[Any, float], p_map: Mapping[Any, bool | None]) -> tuple[bool, float, float]:
            vals = list(r_map.values())
            if len(vals) < 2:
                return False, 0.0, 1.0
            sp = max(vals) - min(vals)
            if sp < eff_min_spread:
                return False, 0.0, 1.0
            pvals = list(p_map.values())
            all_p = all(p is True for p in pvals) if all(p is not None for p in pvals) else all(r >= 1.0 for r in vals)
            if all_p and eff_all_pass_spread > 0.0 and sp < eff_all_pass_spread:
                return False, 0.0, 1.0
            mu = sum(vals) / len(vals)
            sd = math.sqrt(sum((r - mu) ** 2 for r in vals) / len(vals))
            if sd <= float(adv_eps):
                return False, 0.0, 1.0
            if prompt_mean_loss:
                return True, mu, 1.0
            return True, mu, max(sd, eff_min_std, float(adv_eps))

        for r_map in scope_rewards.values():
            all_rewards.extend(r_map.values())
        scope_stats: dict[str, tuple[bool, float, float]] = {
            skey: _stats_for(scope_rewards[skey], scope_passed[skey])
            for skey in scope_rewards
        }
        if not any(valid for valid, _, _ in scope_stats.values()):
            rewards = [r for r_map in scope_rewards.values() for r in r_map.values()]
            if len(rewards) >= 2 and (max(rewards) - min(rewards)) < eff_min_spread:
                stats['skipped_small_spread'] = int(stats['skipped_small_spread']) + 1
            elif len(rewards) >= 2:
                stats['skipped_all_pass_small_spread'] = int(stats['skipped_all_pass_small_spread']) + 1
            continue
        stats['groups_with_spread'] = int(stats['groups_with_spread']) + 1
        item_keys = [ekey for _, _, ekey in item_scopes]
        item_masks: list[list[bool] | None] = [
            _completion_think_mask(
                x['completion_ids'],
                prompt_ids=x['prompt_ids'],
                tokenizer=tokenizer,
                think_close_id=think_close_id,
            )
            if (tokenizer is not None or think_close_id is not None)
            else None
            for x in items
        ]
        ep_think_counts: dict[str, list[int]] = {}
        for (skey, _uid, ekey), x, tmask in zip(item_scopes, items, item_masks):
            if not scope_stats[skey][0]:
                continue
            if tmask is None:
                continue
            n_t = sum(1 for flag in tmask if flag)
            n_p = len(tmask) - n_t
            stats['think_tokens'] = int(stats['think_tokens']) + n_t
            stats['post_think_tokens'] = int(stats['post_think_tokens']) + n_p
            bucket = ep_think_counts.setdefault(ekey, [0, 0])
            bucket[0] += n_t
            bucket[1] += n_p
        ep_renorm: dict[str, float] = {}
        if w_think < 1.0:
            for ekey, (n_t, n_p) in ep_think_counts.items():
                n_tok = n_t + n_p
                eff = w_think * n_t + n_p
                ep_renorm[ekey] = (n_tok / eff) if (n_tok > 0 and eff > 0.0) else 0.0

        # Balance only actual trainable mass after filtering and think weighting.
        # Keep each episode's total weight unchanged.
        role_mass = defaultdict(lambda: [0.0, 0.0])
        roles = {'supervisor': 0, 'executor': 1}
        for (skey, _uid, ekey), x, mask in zip(item_scopes, items, item_masks):
            if not scope_stats[skey][0]:
                continue
            if x['joint_role'] in roles:
                n = len(x['completion_ids'])
                n_think = sum(mask or ())
                role_mass[ekey][roles[x['joint_role']]] += (n - n_think + w_think * n_think) * ep_renorm.get(ekey, 1.0)
        role_weights = {}
        if role_mass:
            from natlang_neuralese.rl.workflow_rubric import compute_split_joint_credit_weights
            for key, (sup, exe) in role_mass.items():
                role_weights[key] = compute_split_joint_credit_weights([sup], [exe], target_supervisor_share=joint_supervisor_share)
        # Per-episode token normalization within each active scope via exact iterative water-filling:
        # gives every episode equal gradient mass regardless of length while STRICTLY capping every
        # per-episode scale <= episode_mean_max_scale even after conserving total token mass.
        ep_unit_scale: dict[tuple[Any, ...], float] = {}
        if use_ep_mean:
            unit_tokens_by_scope: dict[str, dict[tuple[Any, ...], int]] = defaultdict(lambda: defaultdict(int))
            for (skey, uid, _ekey), x in zip(item_scopes, items):
                if not scope_stats[skey][0]:
                    continue
                ukey: tuple[Any, ...] = (skey, uid)
                unit_tokens_by_scope[skey][ukey] += len(x['completion_ids'])
            for unit_tokens in unit_tokens_by_scope.values():
                if len(unit_tokens) < 2:
                    continue
                group_tot = float(sum(unit_tokens.values()))
                uncapped: dict[tuple[Any, ...], int] = {
                    uk: toks for uk, toks in unit_tokens.items() if toks > 0
                }
                solved_scales: dict[tuple[Any, ...], float] = {}
                remaining_mass = group_tot
                while uncapped:
                    per_unit_mass = remaining_mass / float(len(uncapped))
                    newly_capped = [
                        uk for uk, toks in uncapped.items()
                        if (per_unit_mass / float(toks)) > (max_ep_scale + 1e-12)
                    ]
                    if not newly_capped:
                        for uk, toks in uncapped.items():
                            solved_scales[uk] = min(max_ep_scale, max(0.0, per_unit_mass / float(toks)))
                        break
                    for uk in newly_capped:
                        solved_scales[uk] = max_ep_scale
                        remaining_mass -= float(uncapped.pop(uk)) * max_ep_scale
                    if remaining_mass <= 0.0:
                        for uk in list(uncapped):
                            solved_scales[uk] = 0.0
                        break
                for ukey, final_sc in solved_scales.items():
                    clamped_sc = min(max_ep_scale, max(0.0, final_sc))
                    ep_unit_scale[ukey] = clamped_sc
                    if clamped_sc > float(stats['episode_mean_max_scale_applied']):
                        stats['episode_mean_max_scale_applied'] = round(clamped_sc, 4)

        pending_chains: list[dict[str, Any]] = []
        for (skey, uid, ekey), x, tmask in zip(item_scopes, items, item_masks):
            s_valid, s_mean, s_denom = scope_stats[skey]
            if not s_valid:
                continue
            adv = (x['reward'] - s_mean) / s_denom
            ukey = (skey, uid)
            # Never reinforce a zero-reward failed attempt with positive advantage (e.g. when a zero-pass
            # group contains negative penalties such as critical_failure or budget_exhaustion_penalty).
            # Counterfactual-lift safe no-op SKIP (reward=0.0 vs -0.5 timeout) is deliberately exempt.
            if (
                x.get('passed') is False
                and float(x['reward']) <= 0.0
                and adv > 0.0
                and x.get('rubric_kind') != 'counterfactual_lift'
            ):
                adv = 0.0
            unit_sc = ep_unit_scale.get(ukey, 1.0)
            if ukey in ep_unit_scale:
                adv *= unit_sc
            if x['joint_role'] in roles and ekey in role_weights:
                adv *= role_weights[ekey][roles[x['joint_role']]]
            if w_think < 1.0 and tmask is not None and ekey in ep_renorm:
                renorm = ep_renorm[ekey]
                comp_adv = [
                    float(adv) * ((w_think * renorm) if is_t else renorm)
                    for is_t in tmask
                ]
            else:
                comp_adv = [float(adv)] * len(x['completion_ids'])
            stats['datums_before_merge'] = int(stats['datums_before_merge']) + 1

            p_ids = x['prompt_ids']
            c_ids = x['completion_ids']
            c_lps = x['sampling_logprobs']
            chain_scope = (
                (x.get('joint_role'), skey, x.get('executor_case_id'))
                if str(loss_fn) == 'gspo'
                else (skey,)
            )
            merged_into_prev = False
            if merge_prefix_chains and pending_chains:
                # Exact causal prefix-chain merge: if a prior turn from the same episode is a bit-for-bit
                # prefix of this turn's prompt_ids and the combined sequence fits within max_seq_len,
                # append the unmasked gap (tool/user tokens with adv=0, mask=0) + this completion.
                # Always keep distinct reward_scope chains separate (and joint_role/executor_case_id for GSPO)
                # so distinct advantage baselines and per-episode scales never mix.
                for prev in reversed(pending_chains):
                    if prev['ekey'] != ekey or prev['scope'] != chain_scope:
                        continue
                    prev_full = prev['full_ids']
                    n_prev = len(prev_full)
                    if (
                        len(p_ids) >= n_prev
                        and (len(p_ids) + len(c_ids)) <= int(max_seq_len)
                        and p_ids[:n_prev] == prev_full
                    ):
                        gap = p_ids[n_prev:]
                        prev['full_ids'] = p_ids + c_ids
                        prev['logprobs'].extend([0.0] * len(gap))
                        prev['logprobs'].extend(c_lps)
                        prev['advantages'].extend([0.0] * len(gap))
                        prev['advantages'].extend(comp_adv)
                        prev['seq_mask'].extend([0.0] * len(gap))
                        prev['seq_mask'].extend([1.0] * len(c_ids))
                        stats['turns_merged'] = int(stats['turns_merged']) + 1
                        merged_into_prev = True
                        break
            if not merged_into_prev:
                pad_len = len(p_ids) - 1
                pending_chains.append({
                    'ekey': ekey,
                    'scope': chain_scope,
                    'ep_scale': float(unit_sc),
                    'full_ids': p_ids + c_ids,
                    'logprobs': [0.0] * pad_len + list(c_lps),
                    'advantages': [0.0] * pad_len + list(comp_adv),
                    'seq_mask': [0.0] * pad_len + [1.0] * len(c_ids),
                })

        group_comp_tokens = sum(int(sum(chain['seq_mask'])) for chain in pending_chains)
        if pending_chains and group_comp_tokens > 0:
            grouped_pending_chains.append((group_comp_tokens, pending_chains))

    if prompt_mean_loss and grouped_pending_chains:
        from natlang_neuralese.rl.grpo import prompt_mean_group_weights

        group_scales = prompt_mean_group_weights(
            [toks for toks, _ in grouped_pending_chains],
            normalize_mean=True,
        )
        total_tok = sum(toks for toks, _ in grouped_pending_chains)
        weighted_sum = sum(toks * scale for (toks, _), scale in zip(grouped_pending_chains, group_scales))
        stats['prompt_mean_token_weight_mean'] = (weighted_sum / float(total_tok)) if total_tok > 0 else 0.0
    else:
        group_scales = [1.0] * len(grouped_pending_chains)

    for (_toks, pending_chains), g_scale in zip(grouped_pending_chains, group_scales):
        for chain in pending_chains:
            full_ids = chain['full_ids']
            input_ids = full_ids[:-1]
            target_ids = full_ids[1:]
            chain_advs = (
                [float(a) * float(g_scale) for a in chain['advantages']]
                if g_scale != 1.0
                else chain['advantages']
            )
            lf_inputs: dict[str, Any] = {
                'target_tokens': tinker_mod.TensorData.from_torch(torch.tensor(target_ids, dtype=torch.long)),
                'logprobs': tinker_mod.TensorData.from_torch(torch.tensor(chain['logprobs'], dtype=torch.float32)),
                'advantages': tinker_mod.TensorData.from_torch(torch.tensor(chain_advs, dtype=torch.float32)),
            }
            if str(loss_fn) == 'gspo':
                lf_inputs['sequence_ratio_mask'] = tinker_mod.TensorData.from_torch(
                    torch.tensor(chain['seq_mask'], dtype=torch.float32)
                )
            datum = tinker_mod.Datum(
                model_input=tinker_mod.ModelInput.from_ints(input_ids),
                loss_fn_inputs=lf_inputs,
            )
            register_datum_kl_scale(datum, float(chain.get('ep_scale', 1.0)) * float(g_scale))
            datums.append(datum)

    stats['datums_built'] = len(datums)
    stats['reward_mean'] = (sum(all_rewards) / len(all_rewards)) if all_rewards else 0.0
    return datums, stats


# --------------------------------------------------------------------------- Subcommands


def cmd_check(args: argparse.Namespace) -> dict[str, Any]:
    import tinker

    os.environ['TINKER_API_KEY'] = load_tinker_api_key(args.key_file)
    rc = tinker.RestClient()
    who = await_tinker_future(rc.whoami(), timeout_s=60.0, op_name='whoami')
    caps = await_tinker_future(rc.get_server_capabilities(), timeout_s=60.0, op_name='get_server_capabilities')
    models = [getattr(m, 'model_name', str(m)) for m in getattr(caps, 'supported_models', [])]
    inkling = [m for m in models if 'inkling' in m.lower() or ':free' in m.lower()]

    smoke: dict[str, Any] | None = None
    if args.smoke:
        sc = tinker.ServiceClient()
        sampler = await_tinker_future(sc.create_sampling_client(base_model=args.base_model), timeout_s=60.0, op_name='create_sampling_client')
        renderer, tok = load_tinker_renderer_and_tokenizer(sampler, args.base_model)
        ids = _encode_tinker_text(tok, 'Hello world')
        lps = await_tinker_future(sampler.compute_logprobs(tinker.ModelInput.from_ints(ids), prompt_logprobs_last_n=1), timeout_s=60.0, op_name='compute_logprobs')
        smoke = {
            'base_model': args.base_model,
            'renderer': type(renderer).__name__ if renderer is not None else None,
            'tokens': len(ids),
            'last_logprob': lps[-1] if lps else None,
        }

    summary = {
        'event': 'tinker_check',
        'user_id': getattr(who, 'user_id', None),
        'total_models': len(models),
        'inkling_or_free_models': inkling,
        'oai_base_url': TINKER_OAI_BASE_URL,
        'smoke': smoke,
    }
    print(json.dumps(summary, indent=2, sort_keys=True), flush=True)
    return summary


def iter_shuffled_rows(
    rows_iter: Iterable[dict[str, Any]],
    *,
    buffer_size: int = 512,
    seed: int = 42,
) -> Iterator[dict[str, Any]]:
    """Streaming reservoir shuffle so multi-GB ``.jsonl.zst`` files stay under ~100 MB RAM."""
    if buffer_size <= 1:
        yield from rows_iter
        return
    rng = random.Random(int(seed))
    buf: list[dict[str, Any]] = []
    for row in rows_iter:
        if len(buf) < buffer_size:
            buf.append(row)
        else:
            idx = rng.randrange(len(buf))
            yield buf[idx]
            buf[idx] = row
    rng.shuffle(buf)
    yield from buf


def load_protected_tinker_checkpoints(path: str | os.PathLike[str] | None = None) -> set[str]:
    """Load Tinker checkpoint paths pinned against automatic pruning (fail-closed on unreadable/corrupt files)."""
    env_override = os.environ.get('NATLANG_PROTECTED_TINKER_CHECKPOINTS')
    explicit = path is not None or bool(env_override)
    cfg_path = Path(path) if path is not None else (
        Path(env_override) if env_override else (Path.home() / '.config' / 'natlang' / 'protected-tinker-checkpoints.json')
    )
    if not cfg_path.exists():
        if explicit:
            raise FileNotFoundError(f'Protected Tinker checkpoints file not found: {cfg_path}')
        return set()
    if not cfg_path.is_file():
        raise OSError(f'Protected Tinker checkpoints path is not a regular file: {cfg_path}')
    raw = json.loads(cfg_path.read_text(encoding='utf-8'))
    if isinstance(raw, dict):
        ckpts = raw.get('checkpoints')
        prot = raw.get('protected')
        if ckpts is not None and not isinstance(ckpts, list):
            raise ValueError(f'Protected Tinker checkpoints JSON "checkpoints" must be a list: {cfg_path}')
        if prot is not None and not isinstance(prot, list):
            raise ValueError(f'Protected Tinker checkpoints JSON "protected" must be a list: {cfg_path}')
        if ckpts is None and prot is None:
            raise ValueError(f'Protected Tinker checkpoints JSON dict must contain a list under "checkpoints" or "protected": {cfg_path}')
        items = list(ckpts or ()) + list(prot or ())
    elif isinstance(raw, list):
        items = raw
    else:
        raise ValueError(f'Protected Tinker checkpoints JSON must be a list or dict: {cfg_path}')
    out: set[str] = set()
    for x in items:
        if not isinstance(x, str):
            raise ValueError(f'Protected Tinker checkpoints entry must be a string, got {type(x).__name__}: {cfg_path}')
        s = x.strip()
        if s:
            out.add(s)
    return out


def _is_checkpoint_not_found_error(exc: BaseException) -> bool:
    """Return True iff ``exc`` indicates the remote Tinker checkpoint was already deleted (HTTP 404 / Not Found)."""
    for attr in ('status_code', 'code', 'http_status'):
        val = getattr(exc, attr, None)
        if val == 404 or str(val) == '404':
            return True
    msg = str(exc)
    return bool(re.search(r'\b404\b|not\s*found', msg, re.I))


def _prune_old_checkpoints(
    rest_client: Any,
    history: list[str],
    keep: int,
    *,
    protected: Iterable[str] | None = None,
) -> list[str]:
    """Delete oldest unprotected Tinker checkpoint paths in ``history`` beyond ``keep`` (fail-closed if pins unreadable).

    Only removes a path from ``history`` AFTER remote deletion succeeds or confirms 404 Not Found, so transient
    network/API errors leave unpruned paths persisted for retry on subsequent steps.
    """
    if keep < 0 or len(history) <= keep:
        return []
    try:
        pinned = load_protected_tinker_checkpoints()
    except Exception as exc:
        print(
            json.dumps(
                {
                    'event': 'tinker_prune_refused_protected_checkpoints_unreadable',
                    'error': f'{type(exc).__name__}: {exc}',
                },
                sort_keys=True,
            ),
            file=sys.stderr,
            flush=True,
        )
        return []
    if protected is not None:
        pinned.update(str(p).strip() for p in protected if p)
    deleted: list[str] = []
    idx = 0
    while len(history) > keep and idx < len(history) - keep:
        cand = history[idx]
        if cand in pinned:
            idx += 1
            continue
        try:
            fut = rest_client.delete_checkpoint_from_tinker_path(cand)
            await_tinker_future(fut, timeout_s=60.0, op_name='delete_checkpoint')
            history.pop(idx)
            deleted.append(cand)
        except Exception as exc:
            if _is_checkpoint_not_found_error(exc):
                history.pop(idx)
                deleted.append(cand)
            else:
                print(
                    json.dumps(
                        {
                            'event': 'tinker_prune_delete_failed',
                            'path': cand,
                            'error': f'{type(exc).__name__}: {exc}',
                        },
                        sort_keys=True,
                    ),
                    file=sys.stderr,
                    flush=True,
                )
                idx += 1
    return deleted


def _publish_recovery_pointer(
    path,
    metadata,
    rest_client,
    samplers,
    states,
    keep,
    milestone_samplers=None,
    *,
    keep_samplers: int | None = None,
    protected: Iterable[str] | None = None,
    external_weights: list[str] | None = None,
):
    """Make the new recovery pointer durable before deleting predecessors, then persist post-prune lists."""
    write_json_durable(path, metadata)
    retention = max(1, keep) if keep >= 0 else -1
    if keep >= 0 and keep_samplers is not None:
        # Allow keep_samplers=0 when the active sampler is separately retained in milestone_samplers
        # (e.g. pruning stale rl-init-step-* under --save-state-every 1).
        min_keep = 0 if milestone_samplers else 1
        sampler_retention = max(min_keep, int(keep_samplers))
    else:
        sampler_retention = retention
    deleted = (
        _prune_old_checkpoints(rest_client, samplers, sampler_retention, protected=protected)
        + _prune_old_checkpoints(rest_client, states, retention, protected=protected)
    )
    if milestone_samplers is not None:
        deleted += _prune_old_checkpoints(rest_client, milestone_samplers, retention, protected=protected)
    if external_weights is not None:
        deleted += _prune_old_checkpoints(rest_client, external_weights, retention, protected=protected)
    # Persist post-prune checkpoint lists (including any paths whose delete failed so they retry next step!).
    if isinstance(metadata, Mapping) and any(
        k in metadata for k in ('remote_samplers', 'remote_states', 'remote_milestone_samplers', 'remote_external_weights')
    ):
        updated_meta = dict(metadata)
        if 'remote_samplers' in updated_meta:
            updated_meta['remote_samplers'] = list(samplers)
        if 'remote_states' in updated_meta:
            updated_meta['remote_states'] = list(states)
        if 'remote_milestone_samplers' in updated_meta and milestone_samplers is not None:
            updated_meta['remote_milestone_samplers'] = list(milestone_samplers)
        if 'remote_external_weights' in updated_meta and external_weights is not None:
            updated_meta['remote_external_weights'] = list(external_weights)
        write_json_durable(path, updated_meta)
    return deleted


def cmd_sft(args: argparse.Namespace) -> dict[str, Any]:
    import tinker

    os.environ['TINKER_API_KEY'] = load_tinker_api_key(args.key_file)
    excluded = load_held_exclusions(args.held_manifest, allow_unverified=bool(args.allow_unverified_held))
    work = Path(args.work)
    work.mkdir(parents=True, exist_ok=True)
    log_path = work / 'train.jsonl'
    latest_path = work / 'latest.json'

    sc = tinker.ServiceClient()
    rc = tinker.RestClient()
    if args.resume_state:
        tc = await_tinker_future(sc.create_training_client_from_state_with_optimizer(args.resume_state), op_name='create_training_client_from_state')
    else:
        tc = await_tinker_future(sc.create_lora_training_client(
            base_model=args.base_model,
            rank=int(args.lora_rank),
            seed=int(args.seed),
            train_attn=True,
            train_mlp=True,
            train_unembed=bool(args.train_unembed),
            user_metadata={'project': 'natlang', 'mode': 'sft', 'commit': _git_commit()},
        ), op_name='create_lora_training_client')

    renderer, tokenizer = load_tinker_renderer_and_tokenizer(tc, args.base_model)
    raw_stream = iter_jsonl_rows(args.data)
    row_stream = (
        iter_shuffled_rows(raw_stream, buffer_size=int(args.shuffle_buffer), seed=int(args.seed))
        if args.shuffle
        else raw_stream
    )

    skip_counts: dict[str, int] = defaultdict(int)
    render_error_samples: list[str] = []
    batch: list[Any] = []
    batch_weighted_tokens = 0.0
    step = int(args.start_step)
    total_trained = 0
    seen_valid = 0
    skip_examples = max(0, int(args.skip_examples))
    keep_ckpts = int(args.keep_checkpoints)
    saved_samplers: list[str] = []
    saved_states: list[str] = [args.resume_state] if (args.resume_state and args.prune_resume_state) else []
    last_sampler_path: str | None = None
    last_state_path: str | None = None
    t0 = time.monotonic()

    def _save_checkpoint(tag: str) -> tuple[str, str, list[str]]:
        nonlocal last_sampler_path, last_state_path
        last_sampler_path = await_tinker_future(tc.save_weights_for_sampler(f'sft-{tag}'), op_name='save_weights_for_sampler').path
        last_state_path = await_tinker_future(tc.save_state(f'sft-state-{tag}'), op_name='save_state').path
        saved_samplers.append(last_sampler_path)
        saved_states.append(last_state_path)
        pruned = _publish_recovery_pointer(latest_path, {
            'mode': 'sft',
            'base_model': args.base_model,
            'step': step,
            'sampler_path': last_sampler_path,
            'state_path': last_state_path,
            'oai_base_url': TINKER_OAI_BASE_URL,
            'commit': _git_commit(),
        }, rc, saved_samplers, saved_states, keep_ckpts)
        return last_sampler_path, last_state_path, pruned

    def _run_step(step_batch: list[Any], weighted_toks: float) -> dict[str, Any]:
        nonlocal step, total_trained
        step += 1
        step_t0 = time.monotonic()
        # Pipeline forward_backward + optim_step so Tinker executes both in the same clock cycle.
        fb_fut = tc.forward_backward(step_batch, loss_fn='cross_entropy')
        opt_fut = tc.optim_step(
            tinker.AdamParams(
                learning_rate=float(args.lr),
                weight_decay=float(args.weight_decay),
                grad_clip_norm=float(args.grad_clip_norm),
            )
        )
        fb = await_tinker_future(fb_fut, op_name='forward_backward')
        await_tinker_future(opt_fut, op_name='optim_step')
        total_trained += len(step_batch)
        metrics = dict(getattr(fb, 'metrics', None) or {})
        loss_sum = metrics.get('loss:sum')
        mean_nll = (float(loss_sum) / weighted_toks) if (loss_sum is not None and weighted_toks > 0.0) else None
        rec: dict[str, Any] = {
            'event': 'tinker_sft_step',
            'step': step,
            'batch_size': len(step_batch),
            'weighted_tokens': int(round(weighted_toks)),
            'mean_nll': round(mean_nll, 4) if mean_nll is not None else None,
            'total_examples': total_trained,
            'step_s': round(time.monotonic() - step_t0, 2),
            'metrics': metrics,
        }
        if args.save_every > 0 and step % int(args.save_every) == 0:
            sp, stp, pruned = _save_checkpoint(f'step-{step:06d}')
            rec['sampler_path'] = sp
            rec['state_path'] = stp
            if pruned:
                rec['pruned_checkpoints'] = pruned
        with log_path.open('a', encoding='utf-8') as fh:
            fh.write(json.dumps(rec, sort_keys=True) + '\n')
        print(json.dumps(rec, sort_keys=True), flush=True)
        return rec

    for row in row_stream:
        if args.max_steps > 0 and step >= int(args.max_steps):
            break
        if row_is_held(row, excluded):
            skip_counts['held_excluded'] += 1
            continue
        try:
            datum, status = build_sft_datum(
                row,
                tokenizer,
                renderer=renderer,
                max_seq_len=int(args.max_seq_len),
                train_teacher_reasoning=bool(args.train_teacher_reasoning),
                tinker_mod=tinker,
            )
        except Exception as exc:
            skip_counts['render_error'] += 1
            if len(render_error_samples) < 5:
                render_error_samples.append(f'{type(exc).__name__}: {exc}')
            continue
        if datum is None:
            skip_counts[status] += 1
            continue
        if seen_valid < skip_examples:
            seen_valid += 1
            skip_counts['skipped_for_resume'] += 1
            continue
        batch.append(datum)
        batch_weighted_tokens += float(datum.loss_fn_inputs['weights'].to_torch().sum().item())
        if len(batch) >= int(args.batch_size):
            _run_step(batch, batch_weighted_tokens)
            batch = []
            batch_weighted_tokens = 0.0

    if batch and (args.max_steps <= 0 or step < int(args.max_steps)):
        _run_step(batch, batch_weighted_tokens)

    if step > int(args.start_step) and (args.save_every <= 0 or step % int(args.save_every) != 0):
        _save_checkpoint(f'final-step-{step:06d}')

    summary = {
        'event': 'tinker_sft_done',
        'base_model': args.base_model,
        'steps': step,
        'examples_trained': total_trained,
        'skipped': dict(skip_counts),
        'render_error_samples': render_error_samples,
        'sampler_path': last_sampler_path,
        'state_path': last_state_path,
        'elapsed_s': round(time.monotonic() - t0, 2),
    }
    print(json.dumps(summary, sort_keys=True), flush=True)
    return summary


def cmd_grpo(args: argparse.Namespace) -> dict[str, Any]:
    import tinker

    args.rl_think_weight = check_rl_think_weight(getattr(args, 'rl_think_weight', RL_THINK_WEIGHT_DEFAULT))
    os.environ['TINKER_API_KEY'] = load_tinker_api_key(args.key_file)
    excluded = load_held_exclusions(args.held_manifest, allow_unverified=bool(args.allow_unverified_held))
    work = Path(args.work)
    work.mkdir(parents=True, exist_ok=True)
    log_path = work / 'grpo.jsonl'
    latest_path = work / 'latest.json'

    rollouts = list(iter_jsonl_rows(args.rollouts))
    if not rollouts:
        summary = {'event': 'tinker_grpo_noop', 'stats': {'total_rollouts': 0, 'datums_built': 0}}
        print(json.dumps(summary, sort_keys=True), flush=True)
        return summary

    sc = tinker.ServiceClient()
    if args.resume_state:
        tc = await_tinker_future(sc.create_training_client_from_state_with_optimizer(args.resume_state), op_name='create_training_client_from_state')
    else:
        tc = await_tinker_future(sc.create_lora_training_client(
            base_model=args.base_model,
            rank=int(args.lora_rank),
            seed=int(args.seed),
            train_attn=True,
            train_mlp=True,
            train_unembed=bool(args.train_unembed),
            user_metadata={'project': 'natlang', 'mode': 'grpo', 'commit': _git_commit()},
        ), op_name='create_lora_training_client')

    _renderer, tokenizer = load_tinker_renderer_and_tokenizer(tc, args.base_model)
    datums, stats = build_grpo_datums(
        rollouts,
        excluded=excluded,
        max_seq_len=int(args.max_seq_len),
        score_timed_out_zero=not bool(args.drop_timed_out),
        loss_fn=str(args.loss_fn),
        rl_think_weight=float(args.rl_think_weight),
        tokenizer=tokenizer,
        prompt_mean_loss=bool(getattr(args, 'prompt_mean_loss', True)),
        tinker_mod=tinker,
    )
    if not datums:
        summary = {'event': 'tinker_grpo_noop', 'stats': stats}
        print(json.dumps(summary, sort_keys=True), flush=True)
        return summary

    step = int(args.start_step)
    bs = max(1, int(args.batch_size))
    last_sampler_path: str | None = None
    last_state_path: str | None = None
    for offset in range(0, len(datums), bs):
        if args.max_steps > 0 and step >= int(args.max_steps):
            break
        step += 1
        chunk = datums[offset:offset + bs]
        fb = await_tinker_future(tc.forward_backward(chunk, loss_fn=args.loss_fn), op_name='forward_backward')
        await_tinker_future(tc.optim_step(
            tinker.AdamParams(
                learning_rate=float(args.lr),
                weight_decay=float(args.weight_decay),
                grad_clip_norm=float(args.grad_clip_norm),
            )
        ), op_name='optim_step')
        rec: dict[str, Any] = {
            'event': 'tinker_grpo_step',
            'step': step,
            'loss_fn': args.loss_fn,
            'rl_think_weight': float(args.rl_think_weight),
            'batch_size': len(chunk),
            'metrics': dict(getattr(fb, 'metrics', None) or {}),
        }
        with log_path.open('a', encoding='utf-8') as fh:
            fh.write(json.dumps(rec, sort_keys=True) + '\n')
        print(json.dumps(rec, sort_keys=True), flush=True)

    last_sampler_path = await_tinker_future(tc.save_weights_for_sampler(f'grpo-step-{step:06d}'), op_name='save_weights_for_sampler').path
    last_state_path = await_tinker_future(tc.save_state(f'grpo-state-{step:06d}'), op_name='save_state').path
    latest_path.write_text(json.dumps({
        'mode': 'grpo',
        'base_model': args.base_model,
        'loss_fn': args.loss_fn,
        'step': step,
        'sampler_path': last_sampler_path,
        'state_path': last_state_path,
        'oai_base_url': TINKER_OAI_BASE_URL,
        'commit': _git_commit(),
    }, indent=2, sort_keys=True), encoding='utf-8')

    summary = {
        'event': 'tinker_grpo_done',
        'steps': step,
        'stats': stats,
        'sampler_path': last_sampler_path,
        'state_path': last_state_path,
    }
    print(json.dumps(summary, sort_keys=True), flush=True)
    return summary


def download_external_weights(
    urls: Mapping[str, str],
    out_dir: str | os.PathLike[str],
    *,
    fetch_fn: Callable[[str], bytes] | None = None,
) -> list[dict[str, Any]]:
    """Download signed external LoRA adapter files atomically into ``out_dir``."""
    dest = Path(out_dir)
    dest.mkdir(parents=True, exist_ok=True)
    records: list[dict[str, Any]] = []

    def _default_fetch(url: str) -> bytes:
        with urllib.request.urlopen(url, timeout=120.0) as resp:
            return resp.read()

    getter = fetch_fn or _default_fetch
    for rel_name, url in sorted(urls.items()):
        safe_rel = Path(rel_name)
        if safe_rel.is_absolute() or '..' in safe_rel.parts:
            raise ValueError(f'Refusing unsafe external weight filename: {rel_name!r}')
        target = dest / safe_rel
        target.parent.mkdir(parents=True, exist_ok=True)
        payload = getter(url)
        tmp = target.with_suffix(target.suffix + '.tmp')
        tmp.write_bytes(payload)
        tmp.replace(target)
        records.append({
            'file': str(safe_rel),
            'bytes': len(payload),
            'sha256': hashlib.sha256(payload).hexdigest(),
        })
    return records


def cmd_export(args: argparse.Namespace) -> dict[str, Any]:
    import tinker

    os.environ['TINKER_API_KEY'] = load_tinker_api_key(args.key_file)
    rc = tinker.RestClient()

    external_path = args.external_path
    created_remote = False
    if not external_path:
        if not args.state_path:
            raise ValueError('Specify either --external-path or --state-path')
        sc = tinker.ServiceClient()
        tc = await_tinker_future(sc.create_training_client_from_state(args.state_path), op_name='create_training_client_from_state')
        external_path = await_tinker_future(tc.save_weights_external(args.export_name), op_name='save_weights_external').path
        created_remote = True

    resp = await_tinker_future(rc.get_external_weights_urls(external_path), timeout_s=60.0, op_name='get_external_weights_urls')
    files = download_external_weights(resp.urls, args.out_dir)
    remote_deleted = False
    if created_remote and not bool(getattr(args, 'keep_remote_export', False)):
        try:
            fut = rc.delete_checkpoint_from_tinker_path(external_path)
            await_tinker_future(fut, timeout_s=60.0, op_name='delete_checkpoint')
            remote_deleted = True
        except Exception:
            remote_deleted = False
    manifest = {
        'event': 'tinker_weights_exported',
        'external_path': external_path,
        'remote_deleted': remote_deleted,
        'out_dir': str(Path(args.out_dir).resolve()),
        'files': files,
        'commit': _git_commit(),
    }
    (Path(args.out_dir) / 'tinker-export-manifest.json').write_text(
        json.dumps(manifest, indent=2, sort_keys=True), encoding='utf-8',
    )
    print(json.dumps(manifest, indent=2, sort_keys=True), flush=True)
    return manifest


# --------------------------------------------------------------------------- CLI


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description='Natlang Big-Sibling LoRA training & export on Thinking Machines Tinker.')
    p.add_argument('--key-file', default=None, help='Path to Tinker API key file (default: env TINKER_API_KEY or ~/tinker)')
    sub = p.add_subparsers(dest='cmd', required=True)

    pc = sub.add_parser('check', help='Verify API credentials and available Inkling/free models')
    pc.add_argument('--base-model', default=TINKER_FREE_MODEL)
    pc.add_argument('--smoke', action='store_true', help='Run a 1-call compute_logprobs smoke test')
    pc.set_defaults(func=cmd_check)

    ps = sub.add_parser('sft', help='Fine-tune a Natlang LoRA on Inkling-2-Mini from verified per-call JSONL/ZST rows')
    ps.add_argument('--data', nargs='+', required=True, help='Input .jsonl or .jsonl.zst per-call trajectory files')
    ps.add_argument('--work', required=True, help='Output directory for logs and checkpoint manifest')
    ps.add_argument('--base-model', default=TINKER_FREE_MODEL)
    ps.add_argument('--resume-state', default=None, help='Optional tinker:// state path to resume from')
    ps.add_argument('--lora-rank', type=int, default=64)
    ps.add_argument('--no-train-unembed', dest='train_unembed', action='store_false', default=True)
    ps.add_argument('--lr', type=float, default=5e-5)
    ps.add_argument('--weight-decay', type=float, default=0.01)
    ps.add_argument('--grad-clip-norm', type=float, default=1.0)
    ps.add_argument('--batch-size', type=int, default=16)
    ps.add_argument('--max-steps', type=int, default=0, help='Optional step cap (0 = full pass)')
    ps.add_argument('--start-step', type=int, default=0)
    ps.add_argument('--skip-examples', type=int, default=0,
                    help='Skip first N non-held examples from stream (use when resuming on same data)')
    ps.add_argument('--save-every', type=int, default=50)
    ps.add_argument('--keep-checkpoints', type=int, default=1,
                    help='Keep at most N rolling sampler/state checkpoints per run (-1 disables pruning, default 1)')
    ps.add_argument('--prune-resume-state', action='store_true', default=False,
                    help='Also prune --resume-state once the next checkpoint saves cleanly')
    ps.add_argument('--max-seq-len', type=int, default=DEFAULT_MAX_SEQ_LEN)
    ps.add_argument('--seed', type=int, default=42)
    ps.add_argument('--shuffle-buffer', type=int, default=512,
                    help='Streaming reservoir shuffle buffer size (default 512 rows, keeps RAM <150 MB)')
    ps.add_argument('--no-shuffle', dest='shuffle', action='store_false', default=True)
    ps.add_argument('--train-teacher-reasoning', action='store_true', default=False,
                    help='Opt-in to include teacher reasoning tokens in loss (off by default)')
    ps.add_argument('--held-manifest', default=None, help='Optional path to held-v3 manifest.json')
    ps.add_argument('--allow-unverified-held', action='store_true', default=False)
    ps.set_defaults(func=cmd_sft)

    pg = sub.add_parser('grpo', help='Run offloaded GRPO/GSPO on Tinker from verified rollout groups')
    pg.add_argument('--rollouts', nargs='+', required=True, help='Input .jsonl or .jsonl.zst rollout group files')
    pg.add_argument('--work', required=True, help='Output directory for logs and checkpoint manifest')
    pg.add_argument('--base-model', default=TINKER_FREE_MODEL)
    pg.add_argument('--resume-state', default=None, help='Optional tinker:// state path to start/resume from')
    pg.add_argument('--loss-fn', default='importance_sampling',
                    choices=('importance_sampling', 'gspo', 'ppo', 'cispo', 'stable_reinforce'))
    pg.add_argument('--lora-rank', type=int, default=64)
    pg.add_argument('--no-train-unembed', dest='train_unembed', action='store_false', default=True)
    pg.add_argument('--lr', type=float, default=2e-5)
    pg.add_argument('--weight-decay', type=float, default=0.01)
    pg.add_argument('--grad-clip-norm', type=float, default=1.0)
    pg.add_argument('--batch-size', type=int, default=16)
    pg.add_argument('--max-steps', type=int, default=0)
    pg.add_argument('--start-step', type=int, default=0)
    pg.add_argument('--max-seq-len', type=int, default=DEFAULT_MAX_SEQ_LEN)
    pg.add_argument('--seed', type=int, default=42)
    pg.add_argument('--drop-timed-out', action='store_true', default=False,
                    help='Opt-out of scoring timed-out/truncated episodes as reward=0.0')
    pg.add_argument('--rl-think-weight', type=float, default=RL_THINK_WEIGHT_DEFAULT,
                    help='Per-token PG multiplier on thinking tokens with per-episode renormalization '
                         '(default 0.20, 1.0 opts out; validated in [0.0, 1.0])')
    pg.add_argument('--prompt-mean-loss', action=argparse.BooleanOptionalAction, default=True,
                    help='INTELLECT-4 / Dr. GRPO prompt-mean 1/T_g weighting normalized to batch mean 1.0 and '
                         'centered r_i - mean(r_g) without std-dev division (default: on; --no-prompt-mean-loss opts out)')
    pg.add_argument('--held-manifest', default=None)
    pg.add_argument('--allow-unverified-held', action='store_true', default=False)
    pg.set_defaults(func=cmd_grpo)

    pe = sub.add_parser('export', help='Export and download Tinker LoRA adapter weights to local disk')
    pe.add_argument('--state-path', default=None, help='Tinker training state path (calls save_weights_external)')
    pe.add_argument('--external-path', default=None, help='Existing tinker://.../external_weights/... path')
    pe.add_argument('--export-name', default='natlang-inkling-lora')
    pe.add_argument('--out-dir', required=True, help='Local directory to save downloaded LoRA adapter files')
    pe.add_argument('--keep-remote-export', action='store_true', default=False,
                    help='Opt-out: keep the temporary remote external_weights checkpoint on Tinker after download')
    pe.set_defaults(func=cmd_export)

    return p


def main(argv: Sequence[str] | None = None) -> dict[str, Any]:
    parser = build_parser()
    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == '__main__':
    main()
