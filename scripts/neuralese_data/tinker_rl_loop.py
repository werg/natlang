#!/usr/bin/env python3
"""Live online GRPO / GSPO RL loop on Thinking Machines Tinker ($0.00 free tier) over real Natlang tasks.

Bridges Natlang's real ``ts-host`` / ``task_rollouts`` / exact-oracle harness to Tinker's native
``SamplingClient.sample`` via a lightweight local ``127.0.0.1`` OpenAI-compatible proxy so every model turn captures
100% exact ``(prompt_ids, completion_ids, sampling_logprobs)`` for Tinker's ``importance_sampling`` / ``gspo`` loss:
  1. Per-episode URL path ``/ep/<episode_key>/v1/chat/completions`` isolates concurrent rollouts cleanly, and supports
     optional heterogeneous ``Inkling -> LFM3`` child-call delegation via ``--worker-endpoint``.
  2. Timed-out / truncated episodes NEVER earn positive credit (``0.0`` normally, ``-0.5`` on counterfactual lift vs
     safe no-op ``SKIP``) and are never dropped from advantage groups.
  3. Supports all 4 advanced Natlang rubrics via ``--rubric-mix`` (``repo_swe``, confirmation-split
     ``program_authoring``, ``delegation_steering``, and Librarian/memetic ``counterfactual_lift``) plus pass-only
     concise-pass and idiomatic-Natlang reward shaping with explicit opt-out switches.
  4. Every scored episode (even mid-training!) is archived via ``TrajectoryRecorder`` in ``natlang.rollout/1`` format
     with full rubric breakdown, token/call usage, and idiomatic signals so ``LFM3-1.7B`` can distill from them.
  5. Rolling checkpoint pruning (``--keep-checkpoints 1``) keeps free-tier Tinker storage bounded automatically.
"""
from __future__ import annotations

import argparse
import collections
from collections import Counter
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, as_completed, wait as cf_wait
from datetime import datetime, timezone
import gzip
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import os
from pathlib import Path
import random
import re
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import threading
import time
from types import SimpleNamespace
from typing import Any, Callable, Mapping, Sequence
import urllib.error
import urllib.request
import uuid

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
for _p in (str(REPO / 'training' / 'neuralese'), str(REPO), str(HERE)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from natlang_neuralese.common.jsonio import write_json_durable  # noqa: E402
from natlang_neuralese.data.decision_graph import (  # noqa: E402
    extract_decision_turn_metadata,
    is_scoring_probe_request,
)
from natlang_neuralese.distill.tinker_topk import (  # noqa: E402
    DEFAULT_TOPK as DEFAULT_TOPK_SAMPLE_LOGPROBS,
    clamp_topk as clamp_tinker_topk,
    extract_tinker_topk_from_response,
    pack_raw_teacher_topk,
)
from natlang_neuralese.rl import curriculum as rl_curriculum  # noqa: E402
from natlang_neuralese.rl.frontier_sampler import DomainBalancedFrontierSampler  # noqa: E402
from natlang_neuralese.rl import hindsight as rl_hindsight  # noqa: E402
from natlang_neuralese.rl.tinker_rubrics import (  # noqa: E402
    COLLECTION_STEERING_OPEN,
    DEFAULT_BLOATED_PASS_PENALTY,
    DEFAULT_RUBRIC_MIX,
    HIGH_COMPLETION_ROT_TOKENS,
    HIGH_PEAK_TURN_ROT_TOKENS,
    HIGH_TOKEN_ROT_TOKENS,
    RubricScore,
    TrajectoryRecorder,
    apply_tinker_reward_shaping,
    classify_task_rubric,
    extract_control_metadata_from_messages,
    extract_idiomatic_signals,
    format_control_metadata_tag,
    inject_conditioning_into_messages,
    is_multifile_or_long_context_task,
    normalize_delegation_mode,
    normalize_effort_level,
    parse_rubric_mix,
    score_episode_by_rubric,
    select_conditioning_regime,
    strip_collection_steering_from_messages,
    strip_collection_steering_from_rollout,
)
from score_decision_teacher import (  # noqa: E402
    TINKER_FREE_MODEL,
    _encode_tinker_text,
    _render_tinker_prompt_ids,
    load_tinker_api_key,
    load_tinker_renderer_and_tokenizer,
)
from tinker_natlang import (  # noqa: E402
    DEFAULT_MAX_SEQ_LEN,
    DEFAULT_TINKER_OP_TIMEOUT_S,
    RL_THINK_WEIGHT_DEFAULT,
    TINKER_OAI_BASE_URL,
    _git_commit,
    _normalize_message_for_renderer,
    _prune_old_checkpoints,
    _publish_recovery_pointer,
    await_tinker_future,
    build_grpo_datums,
    check_rl_think_weight,
    close_tinker_client,
    get_datum_kl_scale,
    iter_jsonl_rows,
    load_held_exclusions,
    row_is_held,
)


DEFAULT_EVOLVE_DOMAIN = 'domains/software-engineering'
DEFAULT_GAME_ARENA_DOMAIN = 'domains/game-arenas'
DEFAULT_GAME_ARENA_TRAIN_TASKS = 'domains/game-arenas/tasks/train.json'
DEFAULT_GAME_ARENA_HOLDOUT_TASKS = 'domains/game-arenas/tasks/holdout.json'
DEFAULT_GAME_ARENA_HOLDOUT_FAMILIES: tuple[str, ...] = (
    'bio-lab-crisis',
    'cyber-grid-wars',
    'rail-barons',
    'causal-alchemy-lab',
)
DEFAULT_GAME_ARENA_SANITY_TASKS = 'domains/game-arenas/tasks/sanity.json'
DEFAULT_EVOLVE_IMAGE = 'natlang-swe-py312:v4'
DEFAULT_EVOLVE_MAX_SECONDS = 240
DEFAULT_CASE_SECONDS = 240
DEFAULT_EVOLVE_MAX_TURNS = 24
DEFAULT_GAME_ARENA_MAX_TURNS = 18
DEFAULT_EVOLVE_MAX_EPOCHS = 1
DEFAULT_OPSD_MAX_DATUMS_PER_STEP = 8
DEFAULT_OPSD_ACTION_WEIGHT = 0.12
DEFAULT_OPSD_MAX_EPISODE_TURNS = 16
DEFAULT_OPSD_MAX_EPISODE_TOTAL_TOKENS = 600_000
DEFAULT_OPSD_MAX_PEAK_TURN_TOKENS = 64_000
DEFAULT_OPSD_MAX_EPISODE_COMPLETION_TOKENS = 16_000
DEFAULT_OPSD_MAX_DATUMS_PER_TWIN = 3
DEFAULT_KL_COEF = 0.02
DEFAULT_KL_LOG_RATIO_CLIP = 5.0
DEFAULT_WEIGHT_DECAY = 0.01
DEFAULT_WEAKNESS_REPLAY_SHARE = 0.15

CURRICULUM_V2_BUCKETS = frozenset({
    'evolve_swe',
    'evolve_architect',
    'evolve_game_arena',
    'natlang_grpo',
    'repo_swe',
    'program_authoring',
    'delegation_steering',
    'counterfactual_lift',
})
PRIVILEGED_HINDSIGHT_OPEN = '<|natlang_privileged_hindsight|>'
PRIVILEGED_HINDSIGHT_CLOSE = '</|natlang_privileged_hindsight|>'
_PRIVILEGED_HINDSIGHT_RE = re.compile(
    r'<\|natlang_privileged_hindsight\|>.*?</\|natlang_privileged_hindsight\|>\s*',
    re.DOTALL,
)
_EVOLVE_ARCHITECT_SYSTEM_MARKERS = (
    'evolveDomainArchitect',
    'You are the Architect growing a modular, NatLang-native living domain codebase',
)


# --------------------------------------------------------------------------- Local OpenAI -> Tinker Sampling Proxy


def render_oai_request_to_inkling(
    messages: Sequence[Mapping[str, Any]],
    tools: Sequence[Mapping[str, Any]] | None,
    renderer: Any,
) -> tuple[Any, list[int], Any]:
    """Render an OpenAI chat-completions request using ``tml_renderers`` ``Inkling2`` -> ``(ModelInput, ids, parser)``."""
    from tml_renderers import chat as tr_chat, tinker as tr_tinker

    norm_msgs = [_normalize_message_for_renderer(m) for m in messages]
    ml = tr_chat.MessageList.from_openai_chat_dicts(norm_msgs, tools=list(tools) if tools else None)
    spans, parser = renderer.render_for_completion(ml)
    mi = tr_tinker.token_spans_to_tinker_model_input(spans)
    ids = [int(t) for ch in mi.chunks for t in ch.tokens]
    return mi, ids, parser


_BARE_TOOL_CALL_PREFIX_RE = re.compile(r'(?:^|\s)([A-Za-z_][A-Za-z0-9_.-]*)\s*(?=\{)')


def _try_decode_tool_json_with_missing_braces(
    text: str,
    start: int,
    max_missing_braces: int = 2,
    *,
    require_name: bool = True,
) -> tuple[dict[str, Any], int] | None:
    """Repair a tool-call JSON object truncated at EOF by 1-2 missing closing ``}`` braces.

    Inkling occasionally drops the final closing ``}`` on 3-deep nested ``return_result`` calls
    (e.g. ``return_result{"name":"return_result","args":{"status":"success","value":{...}}``),
    which otherwise causes ``ts-host`` to see zero tool calls and loop 4 turns into ``model_incomplete``.
    Only repairs when quotes and ``[]`` brackets are balanced and the missing braces are strictly at EOF.
    """
    tail = text[start:].rstrip()
    if not tail.startswith('{') or (require_name and '"name"' not in tail):
        return None
    in_str = False
    escaped = False
    brace_depth = 0
    bracket_depth = 0
    for ch in tail:
        if in_str:
            if escaped:
                escaped = False
            elif ch == '\\':
                escaped = True
            elif ch == '"':
                in_str = False
            continue
        if ch == '"':
            in_str = True
        elif ch == '{':
            brace_depth += 1
        elif ch == '}':
            brace_depth -= 1
            if brace_depth < 0:
                return None
        elif ch == '[':
            bracket_depth += 1
        elif ch == ']':
            bracket_depth -= 1
            if bracket_depth < 0:
                return None
    if in_str or bracket_depth != 0 or not (1 <= brace_depth <= max_missing_braces):
        return None
    try:
        obj = json.loads(tail + ('}' * brace_depth))
    except Exception:
        return None
    if not isinstance(obj, dict):
        return None
    return obj, len(text)


def _extract_bare_tool_calls_from_text(
    text: str,
    *,
    allow_missing_brace_repair: bool = False,
) -> tuple[list[dict[str, Any]], str]:
    """Extract bare ``tool_name{"name":"...","args":{...}}`` or ``{"name":"...","args":{...}}`` tool calls from text.

    Inkling occasionally drops the ``<|content_invoke_tool_json|>`` channel marker and emits
    ``return_result{"name":"return_result","args":{"status":"success",...}}`` in plain text.
    Only extracts complete, valid JSON objects that explicitly carry both ``"name"`` (valid tool identifier)
    and one of ``"args"`` / ``"arguments"`` / ``"parameters"``. Missing-brace repair is disabled by default
    so cut-off/truncated outputs are never silently repaired into rewarded tool calls.
    """
    if '{' not in text or '"name"' not in text:
        return [], text
    dec = json.JSONDecoder()
    tool_calls: list[dict[str, Any]] = []
    keep_spans: list[tuple[int, int]] = []
    pos = 0
    n = len(text)
    while pos < n:
        brace = text.find('{', pos)
        if brace < 0:
            keep_spans.append((pos, n))
            break
        try:
            obj, end = dec.raw_decode(text, brace)
        except Exception:
            repaired = (
                _try_decode_tool_json_with_missing_braces(text, brace)
                if allow_missing_brace_repair
                else None
            )
            if repaired is None:
                keep_spans.append((pos, brace + 1))
                pos = brace + 1
                continue
            obj, end = repaired
        if (
            isinstance(obj, dict)
            and isinstance(obj.get('name'), str)
            and re.fullmatch(r'[A-Za-z_][A-Za-z0-9_.-]*', obj['name'].strip())
            and any(k in obj for k in ('args', 'arguments', 'parameters'))
        ):
            name = obj['name'].strip()
            raw_args = obj['arguments'] if 'arguments' in obj else (
                obj['args'] if 'args' in obj else obj['parameters']
            )
            if isinstance(raw_args, (dict, str)):
                args_str = raw_args if isinstance(raw_args, str) else json.dumps(raw_args, ensure_ascii=False)
                # Strip an immediately preceding matching tool-name prefix like `return_result{...}`.
                prefix_start = brace
                prefix_chunk = text[pos:brace]
                m_pref = re.search(r'(?:^|\s)([A-Za-z_][A-Za-z0-9_.-]*)\s*$', prefix_chunk)
                if m_pref and m_pref.group(1) == name:
                    prefix_start = pos + m_pref.start(1)
                if prefix_start > pos:
                    keep_spans.append((pos, prefix_start))
                tool_calls.append({
                    'id': f'call_inkling_bare_{len(tool_calls) + 1}',
                    'type': 'function',
                    'function': {'name': name, 'arguments': args_str},
                })
                pos = end
                continue
        keep_spans.append((pos, end))
        pos = end
    if not tool_calls:
        return [], text
    remaining = ''.join(text[a:b] for a, b in keep_spans).strip()
    return tool_calls, remaining


def _parse_inkling_raw_text_fallback(
    text: str,
    *,
    allow_missing_brace_repair: bool = False,
) -> dict[str, Any] | None:
    """Fallback parser for Inkling channel blocks when ``tml_renderers`` rejects minor syntax drift.

    Handles outputs like ``<|message_model|><|content_thinking|>...<|end_message|><|message_model|>return_result
    <|content_invoke_tool_json|>{"name":"return_result","args":{...}}<|end_message|><|content_model_end_sampling|>``
    where a tool-name prefix or ``"args"`` key causes strict renderer parsing to raise and otherwise leak raw
    special tokens into ``content`` with zero ``tool_calls``. Missing-brace repair is disabled by default so
    truncated/cut-off outputs are never fabricated into rewarded tool calls.
    """
    if '<|message_model|>' not in text and '<|content_invoke_tool_json|>' not in text and '<|content_thinking|>' not in text:
        return None
    cleaned = text.replace('<|content_model_end_sampling|>', '')
    raw_blocks = re.split(r'<\|message_model\|>', cleaned)
    reasoning_parts: list[str] = []
    content_parts: list[str] = []
    tool_calls: list[dict[str, Any]] = []

    for blk in raw_blocks:
        seg = blk.split('<|end_message|>', 1)[0]
        if not seg.strip():
            continue
        if '<|content_thinking|>' in seg:
            body = seg.split('<|content_thinking|>', 1)[1].strip()
            if body:
                reasoning_parts.append(body)
            continue
        if '<|content_invoke_tool_json|>' in seg:
            prefix, payload_raw = seg.split('<|content_invoke_tool_json|>', 1)
            payload_str = payload_raw.strip()
            try:
                obj = json.loads(payload_str)
            except Exception:
                # Try balanced JSON object slice in case trailing garbage appeared.
                start = payload_str.find('{')
                end = payload_str.rfind('}')
                obj = None
                if start >= 0 and end > start:
                    try:
                        obj = json.loads(payload_str[start:end + 1])
                    except Exception:
                        obj = None
                if obj is None and allow_missing_brace_repair and start >= 0:
                    repaired = _try_decode_tool_json_with_missing_braces(
                        payload_str,
                        start,
                        require_name=not bool(prefix.strip()),
                    )
                    if repaired is not None:
                        obj = repaired[0]
            if isinstance(obj, dict):
                name = str(obj.get('name') or prefix.strip() or '').strip()
                if 'arguments' in obj:
                    raw_args = obj['arguments']
                elif 'args' in obj:
                    raw_args = obj['args']
                elif 'parameters' in obj:
                    raw_args = obj['parameters']
                else:
                    raw_args = {k: v for k, v in obj.items() if k != 'name'}
                args_str = raw_args if isinstance(raw_args, str) else json.dumps(raw_args, ensure_ascii=False)
                if name:
                    tool_calls.append({
                        'id': f'call_inkling_fb_{len(tool_calls) + 1}',
                        'type': 'function',
                        'function': {'name': name, 'arguments': args_str},
                    })
                    continue
        if '<|content_text|>' in seg:
            body = seg.split('<|content_text|>', 1)[1].strip()
            if body:
                content_parts.append(body)
            continue
        stripped = re.sub(r'<\|[^|]+\|>', '', seg).strip()
        if stripped:
            content_parts.append(stripped)

    if not reasoning_parts and not content_parts and not tool_calls:
        return None
    merged: dict[str, Any] = {'role': 'assistant', 'content': '\n'.join(content_parts) if content_parts else None}
    if reasoning_parts:
        merged['reasoning_content'] = '\n'.join(reasoning_parts)
    if tool_calls:
        merged['tool_calls'] = tool_calls
    return merged


def parse_inkling_tokens_to_oai_message(
    comp_tokens: Sequence[int],
    parser: Any,
    tokenizer: Any,
    *,
    truncated: bool = False,
    allow_missing_brace_repair: bool = False,
    allow_bare_tool_calls: bool = True,
) -> dict[str, Any]:
    """Parse sampled Inkling token IDs back into an OpenAI-compatible assistant message dict.

    When ``truncated=True``, never repairs incomplete JSON and never emits ``tool_calls`` so cut-off
    outputs cannot execute or earn rewards.
    """
    from tml_renderers import chat as tr_chat

    eff_repair = bool(allow_missing_brace_repair and not truncated)
    if truncated:
        text = tokenizer.decode([int(t) for t in comp_tokens]) if hasattr(tokenizer, 'decode') else ''
        fb = _parse_inkling_raw_text_fallback(text, allow_missing_brace_repair=False)
        if fb is not None:
            fb.pop('tool_calls', None)
            # Never duplicate raw decoded `<|content_thinking|>` / control tokens into `content`
            # when `reasoning_content` was already extracted; doing so leaks special tokens into
            # assistant content and doubles thinking loops across subsequent turns.
            if fb.get('content') is None:
                fb['content'] = ''
            return fb
        cleaned = re.sub(r'<\|[^|]+\|>', '', text).strip()
        return {'role': 'assistant', 'content': cleaned}

    try:
        parsed = parser.parse_tokens([int(t) for t in comp_tokens])
        oai_list = tr_chat.MessageList.from_messages(parsed.messages).to_openai_chat_dicts()
        if oai_list:
            # Merge multiple Inkling channel blocks (e.g. thinking + text/tool_calls) into one OpenAI assistant message.
            merged: dict[str, Any] = {'role': 'assistant', 'content': None}
            content_parts: list[str] = []
            reasoning_parts: list[str] = []
            tool_calls: list[dict[str, Any]] = []
            for item in oai_list:
                if item.get('reasoning_content'):
                    reasoning_parts.append(str(item['reasoning_content']))
                if item.get('content'):
                    content_parts.append(str(item['content']))
                if item.get('tool_calls'):
                    tool_calls.extend(item['tool_calls'])
            if reasoning_parts:
                merged['reasoning_content'] = '\n'.join(reasoning_parts)
            if content_parts:
                merged['content'] = '\n'.join(content_parts)
            if tool_calls:
                merged['tool_calls'] = tool_calls
            elif allow_bare_tool_calls and merged.get('content'):
                bare_calls, remaining = _extract_bare_tool_calls_from_text(
                    str(merged['content']),
                    allow_missing_brace_repair=eff_repair,
                )
                if bare_calls:
                    merged['tool_calls'] = bare_calls
                    merged['content'] = remaining or None
                    tool_calls = bare_calls
            if tool_calls or not any('<|content_invoke_tool_json|>' in p for p in content_parts):
                return merged
    except Exception:
        pass
    text = tokenizer.decode([int(t) for t in comp_tokens]) if hasattr(tokenizer, 'decode') else ''
    fb = _parse_inkling_raw_text_fallback(text, allow_missing_brace_repair=eff_repair)
    if fb is not None:
        if allow_bare_tool_calls and not fb.get('tool_calls') and fb.get('content'):
            bare_calls, remaining = _extract_bare_tool_calls_from_text(
                str(fb['content']),
                allow_missing_brace_repair=eff_repair,
            )
            if bare_calls:
                fb['tool_calls'] = bare_calls
                fb['content'] = remaining or None
        return fb
    if allow_bare_tool_calls:
        bare_calls, remaining = _extract_bare_tool_calls_from_text(text, allow_missing_brace_repair=eff_repair)
        if bare_calls:
            return {'role': 'assistant', 'content': remaining or None, 'tool_calls': bare_calls}
    return {'role': 'assistant', 'content': text}


def _http_post_json(url: str, payload: Mapping[str, Any], timeout_s: float) -> dict[str, Any]:
    raw = json.dumps(dict(payload), ensure_ascii=False).encode('utf-8')
    req = urllib.request.Request(
        url,
        data=raw,
        headers={'Content-Type': 'application/json'},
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


def _normalize_server_root_url(endpoint: str) -> str:
    """Normalize an endpoint URL (possibly ending in ``/v1/chat/completions`` or ``/v1``) to its server root."""
    ep = str(endpoint).strip().rstrip('/')
    for suffix in ('/v1/chat/completions', '/chat/completions', '/v1'):
        if ep.endswith(suffix):
            ep = ep[:-len(suffix)]
            break
    return ep.rstrip('/')


_NATIVE_STATE_DIRECT_PATHS = frozenset({'/tokenize', '/detokenize', '/apply-template'})


def _is_native_state_proxy_path(path_only: str) -> bool:
    """Whether ``path_only`` should be reverse-proxied to the configured local native-state backend."""
    return (
        path_only == '/v1/neuralese/info'
        or path_only.startswith('/v1/neuralese/')
        or path_only in _NATIVE_STATE_DIRECT_PATHS
    )


def _resolve_native_state_forward_path(raw_path: str) -> str | None:
    """Return the backend path (with query string) if ``raw_path`` is a native-state or tokenizer route, else None."""
    path_only, sep, query = str(raw_path).partition('?')
    rel = path_only
    if rel.startswith('/ep/'):
        parts = rel.split('/', 3)
        if len(parts) == 4:
            candidate = '/' + parts[3]
            if _is_native_state_proxy_path(candidate):
                rel = candidate
    if not _is_native_state_proxy_path(rel):
        return None
    return rel + (sep + query if sep else '')


_NATIVE_STATE_PROBE_CACHE: dict[str, tuple[float, bool]] = {}
_NATIVE_STATE_PROBE_LOCK = threading.Lock()


def _probe_native_state_endpoint_alive(
    endpoint: str | None,
    *,
    timeout_s: float = 1.5,
    cache_ttl_s: float = 15.0,
) -> bool:
    """Fast cached liveness check for an optional remote native-state worker (e.g. Pop laptop).

    Prevents ``evolve`` rollouts from setting ``neuraleseServer: true`` and failing with HTTP 502
    on ``/v1/neuralese/info`` whenever the remote worker goes offline mid-run.
    """
    ep = str(endpoint or '').strip()
    if not ep:
        return False
    root = _normalize_server_root_url(ep)
    now = time.monotonic()
    with _NATIVE_STATE_PROBE_LOCK:
        cached = _NATIVE_STATE_PROBE_CACHE.get(root)
        if cached is not None and (now - cached[0]) < cache_ttl_s:
            return cached[1]
    alive = False
    try:
        req = urllib.request.Request(root + '/v1/neuralese/info', method='GET')
        with urllib.request.urlopen(req, timeout=float(timeout_s)) as resp:
            alive = 200 <= int(getattr(resp, 'status', 0) or 0) < 300
    except Exception:
        alive = False
    with _NATIVE_STATE_PROBE_LOCK:
        _NATIVE_STATE_PROBE_CACHE[root] = (time.monotonic(), alive)
    return alive


def find_free_port() -> int:
    """Bind an ephemeral localhost TCP port and return its port number."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(('127.0.0.1', 0))
        return int(sock.getsockname()[1])


def resolve_llama_server_bin(explicit: str | None = None) -> str:
    """Resolve the local ``llama-server`` executable for ``--memetic-llama-model``."""
    if explicit:
        return str(explicit)
    env_bin = os.environ.get('NATLANG_LLAMA_SERVER')
    if env_bin and Path(env_bin).is_file():
        return env_bin
    for candidate in (
        Path.home() / 'llama.cpp-neuralese' / 'build-cuda' / 'bin' / 'llama-server',
        Path.home() / 'llama.cpp-neuralese' / 'build' / 'bin' / 'llama-server',
        REPO.parent / 'llama.cpp-neuralese' / 'build-cuda' / 'bin' / 'llama-server',
        REPO.parent / 'llama.cpp-neuralese' / 'build' / 'bin' / 'llama-server',
    ):
        if candidate.is_file():
            return str(candidate)
    found = shutil.which('llama-server')
    if found:
        return found
    raise FileNotFoundError(
        'Could not locate llama-server binary; set --memetic-llama-bin or NATLANG_LLAMA_SERVER, '
        'or ensure llama-server is on PATH.'
    )


def build_llama_server_command(
    model_path: str | os.PathLike[str],
    *,
    port: int,
    ctx_size: int = 16384,
    llama_bin: str | None = None,
    ngl: int | None = None,
) -> list[str]:
    """Construct the ``llama-server`` argv for local native-state serving."""
    binary = resolve_llama_server_bin(llama_bin)
    cmd = [
        binary,
        '--host', '127.0.0.1',
        '--port', str(int(port)),
        '--model', str(model_path),
        '--ctx-size', str(int(ctx_size)),
        '--jinja',
    ]
    if ngl is not None:
        cmd += ['-ngl', str(int(ngl))]
    return cmd


def _file_sha256_hex(path: str | os.PathLike[str]) -> str:
    try:
        from natlang_neuralese.common.hashing import sha256_file_hex_cached
        return str(sha256_file_hex_cached(Path(path)))
    except Exception:
        h = hashlib.sha256()
        with Path(path).open('rb') as fh:
            for chunk in iter(lambda: fh.read(1 << 20), b''):
                h.update(chunk)
        return h.hexdigest()


def build_native_checkpoint_command(
    checkpoint_path: str | os.PathLike[str],
    *,
    port: int,
    base_path: str | os.PathLike[str] | None = None,
    backend: str = 'native',
    store_dir: str | os.PathLike[str] | None = None,
    checkpoint_sha256: str | None = None,
    python_bin: str | None = None,
) -> list[str]:
    """Construct the ``serve_native_checkpoint.py`` argv for local Python native or SGLang serving."""
    if backend not in ('native', 'sglang'):
        raise ValueError(f'--memetic-backend must be "native" or "sglang", got {backend!r}')
    sha = str(checkpoint_sha256) if checkpoint_sha256 else _file_sha256_hex(checkpoint_path)
    cmd = [
        python_bin or sys.executable,
        str(REPO / 'scripts' / 'neuralese_data' / 'serve_native_checkpoint.py'),
        '--checkpoint', str(checkpoint_path),
        '--checkpoint-sha256', sha,
        '--engine', str(backend),
        '--host', '127.0.0.1',
        '--port', str(int(port)),
    ]
    if base_path:
        cmd += ['--base', str(base_path)]
    if store_dir:
        cmd += ['--store-dir', str(store_dir)]
    return cmd


def wait_for_native_state_ready(
    endpoint: str,
    proc: Any,
    *,
    timeout_s: float = 180.0,
    poll_interval_s: float = 0.25,
    log_path: Path | None = None,
) -> dict[str, Any]:
    """Poll ``GET <endpoint>/v1/neuralese/info`` until the auto-launched native-state server is ready."""
    url = _normalize_server_root_url(endpoint) + '/v1/neuralese/info'
    deadline = time.monotonic() + float(timeout_s)
    last_error: str | None = None
    while time.monotonic() < deadline:
        rc = proc.poll() if proc is not None and hasattr(proc, 'poll') else None
        if rc is not None:
            tail = ''
            if log_path is not None and log_path.is_file():
                tail = '\n' + log_path.read_text(encoding='utf-8', errors='replace')[-1000:]
            raise RuntimeError(f'Local native-state server exited early with code {rc} before readiness.{tail}')
        try:
            with urllib.request.urlopen(url, timeout=2.0) as resp:
                if int(getattr(resp, 'status', 200)) == 200:
                    info = json.loads(resp.read().decode('utf-8'))
                    if isinstance(info, dict):
                        ns = info.get('native_state') if isinstance(info.get('native_state'), Mapping) else {}
                        raw_caps = info.get('capabilities')
                        caps = list(raw_caps) if isinstance(raw_caps, Sequence) and not isinstance(raw_caps, (str, bytes)) else []
                        can_write = ('native.text-write' in caps) or (ns.get('production') is True)
                        if ns.get('enabled') is True and can_write:
                            return info
                        last_error = (
                            'native_state missing enabled/write capability in /v1/neuralese/info: '
                            f'enabled={ns.get("enabled")!r}, production={ns.get("production")!r}, capabilities={caps!r}'
                        )
                    else:
                        last_error = f'non-dict /v1/neuralese/info payload: {info!r}'
        except Exception as exc:
            last_error = f'{type(exc).__name__}: {exc}'
        time.sleep(float(poll_interval_s))
    raise TimeoutError(
        f'Timed out after {timeout_s:.1f}s waiting for local native-state server at {url} (last error: {last_error})'
    )


class LocalNativeStateServer:
    """Lifecycle manager for an auto-launched local ``llama-server`` or ``serve_native_checkpoint.py`` process."""

    def __init__(
        self,
        command: Sequence[str],
        *,
        port: int,
        log_path: Path,
        startup_timeout_s: float = 180.0,
        cwd: Path = REPO,
        popen_fn: Callable[..., Any] = subprocess.Popen,
    ) -> None:
        self.command = [str(x) for x in command]
        self.port = int(port)
        self.endpoint = f'http://127.0.0.1:{self.port}'
        self.log_path = Path(log_path)
        self.startup_timeout_s = float(startup_timeout_s)
        self.cwd = Path(cwd)
        self._popen_fn = popen_fn
        self.proc: Any = None
        self._log_fh: Any = None
        self.info: dict[str, Any] | None = None

    def start(self) -> dict[str, Any]:
        self.log_path.parent.mkdir(parents=True, exist_ok=True)
        self._log_fh = self.log_path.open('w', encoding='utf-8')
        try:
            self.proc = self._popen_fn(
                self.command,
                cwd=str(self.cwd),
                stdout=self._log_fh,
                stderr=subprocess.STDOUT,
                start_new_session=True,
            )
            self.info = wait_for_native_state_ready(
                self.endpoint,
                self.proc,
                timeout_s=self.startup_timeout_s,
                log_path=self.log_path,
            )
            return self.info
        except BaseException:
            self.stop()
            raise

    def stop(self) -> None:
        proc = self.proc
        self.proc = None
        if proc is not None:
            try:
                if proc.poll() is None:
                    pid = getattr(proc, 'pid', None)
                    pgid: int | None = None
                    if isinstance(pid, int) and pid > 0 and hasattr(os, 'getpgid') and hasattr(os, 'killpg'):
                        try:
                            pgid = os.getpgid(pid)
                            os.killpg(pgid, signal.SIGTERM)
                        except (ProcessLookupError, PermissionError, OSError):
                            pgid = None
                    if pgid is None:
                        proc.terminate()
                    try:
                        proc.wait(timeout=15)
                    except Exception:
                        if pgid is not None:
                            try:
                                os.killpg(pgid, signal.SIGKILL)
                            except (ProcessLookupError, PermissionError, OSError):
                                proc.kill()
                        else:
                            proc.kill()
                        try:
                            proc.wait(timeout=5)
                        except Exception:
                            pass
            except Exception:
                pass
        if self._log_fh is not None:
            try:
                self._log_fh.close()
            except Exception:
                pass
            self._log_fh = None

    def __enter__(self) -> LocalNativeStateServer:
        self.start()
        return self

    def __exit__(self, *_exc: Any) -> None:
        self.stop()


def launch_local_native_state_server_from_args(
    args: argparse.Namespace,
    work_dir: Path,
    *,
    popen_fn: Callable[..., Any] = subprocess.Popen,
    port: int | None = None,
) -> LocalNativeStateServer | None:
    """Create and start a ``LocalNativeStateServer`` when ``--memetic-llama-model`` or ``--memetic-student-checkpoint`` is set."""
    llama_model = getattr(args, 'memetic_llama_model', None)
    student_ckpt = getattr(args, 'memetic_student_checkpoint', None)
    if not llama_model and not student_ckpt:
        return None
    chosen_port = int(port) if port is not None else find_free_port()
    timeout_s = float(getattr(args, 'memetic_server_startup_timeout_s', 180.0))
    if llama_model:
        cmd = build_llama_server_command(
            llama_model,
            port=chosen_port,
            ctx_size=int(getattr(args, 'memetic_llama_ctx_size', 16384)),
            llama_bin=getattr(args, 'memetic_llama_bin', None),
            ngl=getattr(args, 'memetic_llama_ngl', None),
        )
        log_path = work_dir / 'memetic-llama-server.log'
    else:
        cmd = build_native_checkpoint_command(
            student_ckpt,
            port=chosen_port,
            base_path=getattr(args, 'memetic_student_base', None),
            backend=str(getattr(args, 'memetic_backend', 'native')),
            store_dir=work_dir / 'memetic-native-store',
        )
        log_path = work_dir / 'memetic-native-server.log'
    server = LocalNativeStateServer(
        cmd,
        port=chosen_port,
        log_path=log_path,
        startup_timeout_s=timeout_s,
        popen_fn=popen_fn,
    )
    server.start()
    return server


def resolve_rubric_mix(args: argparse.Namespace) -> dict[str, float]:
    """Resolve effective rubric mix: explicit ``--rubric-mix`` if given, else auto-derive balanced weights across
    any explicitly supplied specialized task pools (``--evolve-tasks``, ``--swe-tasks``, ``--authoring-tasks``,
    ``--delegation-tasks``, ``--librarian-tasks``). Returns ``{}`` (legacy ``natlang_grpo``) when none are given."""
    explicit = parse_rubric_mix(getattr(args, 'rubric_mix', None))
    if explicit:
        return explicit
    pool_to_rubric = (
        ('evolve_tasks', 'evolve_swe'),
        ('game_arena_tasks', 'evolve_game_arena'),
        ('swe_tasks', 'repo_swe'),
        ('authoring_tasks', 'program_authoring'),
        ('delegation_tasks', 'delegation_steering'),
        ('librarian_tasks', 'counterfactual_lift'),
    )
    active = [rubric for attr, rubric in pool_to_rubric if getattr(args, attr, None)]
    if not active:
        return {}
    weight = 1.0 / float(len(active))
    return {rubric: weight for rubric in active}


def _rubric_mix_needs_base_pool(rubric_mix: Mapping[str, float] | None) -> bool:
    """Return True when the active rubric mix requires loading the base ``natlang_grpo`` task queue."""
    if not rubric_mix:
        return True
    standalone_evolve_rubrics = ('evolve_swe', 'evolve_architect', 'evolve_game_arena')
    return any(
        k not in standalone_evolve_rubrics and float(w) > 0.0
        for k, w in rubric_mix.items()
    )


def resolve_joint_selfplay_ratio(
    args: argparse.Namespace,
    rubric_mix: Mapping[str, float] | None = None,
) -> float:
    """Resolve effective ``--joint-selfplay-ratio``: explicit value if provided (``0`` opts out); otherwise
    auto-enable ``0.5`` when ``program_authoring`` or ``delegation_steering`` is active and ``--worker-endpoint``
    is unset."""
    explicit = getattr(args, 'joint_selfplay_ratio', None)
    if explicit is not None:
        return float(explicit)
    mix = dict(rubric_mix) if rubric_mix is not None else resolve_rubric_mix(args)
    if (
        (float(mix.get('program_authoring', 0.0)) > 0.0 or float(mix.get('delegation_steering', 0.0)) > 0.0)
        and not getattr(args, 'worker_endpoint', None)
    ):
        return 0.5
    return 0.0


def _default_memetic_tasks_exists(
    default_memetic_tasks_fn: Callable[[], str | os.PathLike[str] | None] | None = None,
) -> bool:
    """Return True iff the default registry memetic tasks file actually exists on disk."""
    try:
        if default_memetic_tasks_fn is not None:
            mem_path = default_memetic_tasks_fn()
        else:
            import grpo as grpo_mod

            mem_path = grpo_mod.default_memetic_tasks()
    except Exception:
        return False
    return bool(mem_path and Path(mem_path).is_file())


def validate_memetic_native_state_args(
    args: argparse.Namespace,
    rubric_mix: Mapping[str, float] | None = None,
    *,
    default_memetic_tasks_fn: Callable[[], str | os.PathLike[str] | None] | None = None,
) -> None:
    """Validate mutually exclusive local native-state launcher flags and fail-fast memetic requirements."""
    llama_model = getattr(args, 'memetic_llama_model', None)
    student_ckpt = getattr(args, 'memetic_student_checkpoint', None)
    explicit_native = getattr(args, 'native_state_endpoint', None)
    if llama_model and student_ckpt:
        raise ValueError('Specify at most one local native-state auto-launcher: --memetic-llama-model or --memetic-student-checkpoint.')
    if explicit_native and (llama_model or student_ckpt):
        raise ValueError('Do not combine --native-state-endpoint with --memetic-llama-model or --memetic-student-checkpoint.')
    mix = dict(rubric_mix or {})
    needs_memetic_backend = False
    if mix.get('counterfactual_lift', 0.0) > 0.0:
        if bool(getattr(args, 'include_memetic_tasks', False)):
            if bool(getattr(args, '_include_memetic_tasks_explicit', False)) or _default_memetic_tasks_exists(default_memetic_tasks_fn):
                needs_memetic_backend = True
        if not needs_memetic_backend:
            for lib_path in (getattr(args, 'librarian_tasks', None) or ()):
                p = Path(lib_path)
                if p.is_file():
                    for row in iter_jsonl_rows([p]):
                        if is_memetic_world_task(row):
                            needs_memetic_backend = True
                            break
                if needs_memetic_backend:
                    break
    if needs_memetic_backend:
        has_backend = bool(
            explicit_native
            or getattr(args, 'kb_consumer_endpoint', None)
            or getattr(args, 'worker_endpoint', None)
            or llama_model
            or student_ckpt
        )
        if not has_backend:
            raise ValueError(
                'Memetic tasks (--include-memetic-tasks or memetic rows in --librarian-tasks) require a native-state '
                'backend (--native-state-endpoint, --kb-consumer-endpoint, --worker-endpoint, --memetic-llama-model, or '
                '--memetic-student-checkpoint) because memetic_workspace.guidance_binding writes native '
                'guidance states; otherwise every memetic episode crashes at 0 turns. Omit '
                'memetic tasks or configure one of those options.'
            )


class _ProxyHttpError(Exception):
    """Structured HTTP error returned directly by ``TinkerSamplingProxy`` with its exact status code."""

    def __init__(self, status: int, payload: Mapping[str, Any]) -> None:
        super().__init__(str(payload))
        self.status = int(status)
        self.payload = dict(payload)


def _executor_tags(source: Mapping[str, Any]) -> dict[str, str]:
    return {k: str(source[k]) for k in ('executor_case_id', 'executor_split') if source.get(k) is not None}


def _wait_for_tinker_sampler_ready(
    create_client_fn: Callable[[], Any],
    *,
    max_wait_s: float = 1800.0,
    probe_timeout_s: float = 20.0,
    initial_backoff_s: float = 15.0,
    max_backoff_s: float = 120.0,
    sleep_fn: Callable[[float], None] = time.sleep,
    monotonic_fn: Callable[[], float] = time.monotonic,
    probe_fn: Callable[[Any, float], Any] | None = None,
) -> Any | None:
    """Wait until a fresh Tinker SamplingClient answers a minimal 1-token probe, with bounded backoff.

    Prevents spinning up 16 Docker/episode workers repeatedly into an upstream Tinker outage.
    Returns the verified working ``SamplingClient``, or ``None`` if ``max_wait_s`` elapses.
    """
    def _default_probe(client: Any, timeout_s: float) -> Any:
        import tinker

        mi = tinker.ModelInput.from_ints([1, 2, 3])
        fut = client.sample(
            mi,
            num_samples=1,
            sampling_params=tinker.types.SamplingParams(max_tokens=1, temperature=0.0),
        )
        fut_getter = getattr(fut, 'future', None)
        wait_target = fut_getter() if callable(fut_getter) else fut
        if hasattr(wait_target, 'result'):
            return wait_target.result(timeout=timeout_s)
        return wait_target

    run_probe = probe_fn or _default_probe
    deadline = monotonic_fn() + max(0.0, float(max_wait_s))
    backoff = max(0.0, float(initial_backoff_s))
    attempt = 0
    while True:
        attempt += 1
        client: Any = None
        try:
            created = create_client_fn()
            client = await_tinker_future(created, timeout_s=float(probe_timeout_s), op_name='create_sampling_client')
            run_probe(client, float(probe_timeout_s))
            print(
                json.dumps(
                    {'event': 'tinker_sampler_probe_ready', 'attempt': attempt},
                    sort_keys=True,
                ),
                flush=True,
            )
            return client
        except Exception as exc:
            close_tinker_client(client)
            remaining = deadline - monotonic_fn()
            print(
                json.dumps(
                    {
                        'event': 'tinker_sampler_probe_waiting',
                        'attempt': attempt,
                        'error': f'{type(exc).__name__}: {exc}',
                        'remaining_s': round(max(0.0, remaining), 1),
                    },
                    sort_keys=True,
                ),
                flush=True,
            )
            if remaining <= 0.0:
                return None
            wait_now = min(backoff, remaining)
            if wait_now > 0.0:
                sleep_fn(wait_now)
            backoff = min(float(max_backoff_s), max(backoff * 2.0, 1.0))


def _create_training_client_with_clean_retry(
    service_client_factory: Callable[[], Any],
    create_tc_fn: Callable[[Any], Any],
    *,
    timeout_s: float = DEFAULT_TINKER_OP_TIMEOUT_S,
    op_name: str = 'create_training_client',
    max_attempts: int = 6,
    backoff_s: float = 30.0,
    sleep_fn: Callable[[float], None] = time.sleep,
) -> tuple[Any, Any]:
    """Create a ``(ServiceClient, TrainingClient)`` without leaking duplicate training sessions on retry.

    Each failed/timed-out attempt closes its ``ServiceClient`` before sleeping and opening a fresh session,
    preventing self-inflicted ``concurrent training clients rate limit hit`` loops on Tinker.
    """
    last_exc: Exception | None = None
    attempts = max(1, int(max_attempts))
    for attempt in range(1, attempts + 1):
        sc = service_client_factory()
        try:
            tc = await_tinker_future(create_tc_fn(sc), timeout_s=float(timeout_s), op_name=op_name)
            return sc, tc
        except Exception as exc:
            close_tinker_client(sc)
            last_exc = exc
            if attempt >= attempts:
                raise
            delay = float(backoff_s) * attempt
            print(
                json.dumps(
                    {
                        'event': 'tinker_op_retrying',
                        'op': op_name,
                        'attempt': attempt,
                        'max_attempts': attempts,
                        'backoff_s': round(delay, 1),
                        'closed_previous_session': True,
                        'error': f'{type(exc).__name__}: {exc}',
                    },
                    sort_keys=True,
                ),
                flush=True,
            )
            if delay > 0.0:
                sleep_fn(delay)
    assert last_exc is not None
    raise last_exc


def _retry_tinker_op(
    op_fn: Callable[[], Any],
    *,
    timeout_s: float = DEFAULT_TINKER_OP_TIMEOUT_S,
    op_name: str = 'tinker_op',
    max_attempts: int = 3,
    backoff_s: float = 10.0,
    sleep_fn: Callable[[float], None] = time.sleep,
) -> Any:
    """Run an idempotent Tinker RPC future with explicit timeout and bounded retry on transient failures."""
    last_exc: Exception | None = None
    attempts = max(1, int(max_attempts))
    for attempt in range(1, attempts + 1):
        try:
            return await_tinker_future(op_fn(), timeout_s=float(timeout_s), op_name=op_name)
        except Exception as exc:
            last_exc = exc
            if attempt >= attempts:
                raise
            delay = float(backoff_s) * attempt
            print(
                json.dumps(
                    {
                        'event': 'tinker_op_retrying',
                        'op': op_name,
                        'attempt': attempt,
                        'max_attempts': attempts,
                        'backoff_s': round(delay, 1),
                        'error': f'{type(exc).__name__}: {exc}',
                    },
                    sort_keys=True,
                ),
                flush=True,
            )
            if delay > 0.0:
                sleep_fn(delay)
    assert last_exc is not None
    raise last_exc


def _tensor_data_to_list(val: Any) -> list[Any]:
    if isinstance(val, list):
        return list(val)
    if isinstance(val, tuple):
        return list(val)
    if hasattr(val, 'to_torch'):
        return val.to_torch().detach().cpu().tolist()
    if hasattr(val, 'data'):
        return list(val.data)
    return list(val)


def _model_input_to_ints(mi: Any) -> list[int]:
    if hasattr(mi, 'to_ints'):
        return [int(t) for t in mi.to_ints()]
    chunks = getattr(mi, 'chunks', None) or ()
    return [int(t) for ch in chunks for t in getattr(ch, 'tokens', ())]


def _extract_kl_datum_request(
    datum: Any,
) -> tuple[list[int], list[int], list[float], list[float], list[int], int | None] | None:
    """Extract ``(full_ids, active_indices, samp_lps, advs, target_ids, last_n)`` for reference-KL scoring."""
    lf = getattr(datum, 'loss_fn_inputs', None)
    if not isinstance(lf, dict):
        return None
    input_ids = _model_input_to_ints(datum.model_input)
    target_ids = [int(t) for t in _tensor_data_to_list(lf['target_tokens'])]
    samp_lps = [float(x) for x in _tensor_data_to_list(lf['logprobs'])]
    advs = [float(x) for x in _tensor_data_to_list(lf['advantages'])]
    if not input_ids or not target_ids or len(target_ids) != len(advs) or len(samp_lps) != len(advs):
        return None
    seq_mask = (
        [float(x) for x in _tensor_data_to_list(lf['sequence_ratio_mask'])]
        if 'sequence_ratio_mask' in lf
        else None
    )
    active = [
        j
        for j in range(len(advs))
        if (seq_mask[j] > 0.0 if (seq_mask is not None and len(seq_mask) == len(advs)) else (advs[j] != 0.0 or samp_lps[j] != 0.0))
    ]
    if not active:
        return None
    full_ids = input_ids + [int(target_ids[-1])]
    first_j = active[0]
    last_n: int | None = len(target_ids) - first_j
    if last_n < 1 or last_n >= len(full_ids):
        last_n = None
    return full_ids, active, samp_lps, advs, target_ids, last_n


def _kl_prefetch_key(full_ids: Sequence[int], last_n: int | None) -> tuple[tuple[int, ...], int | None]:
    return (tuple(int(t) for t in full_ids), None if last_n is None else int(last_n))


def prefetch_reference_kl_for_group_turns(
    group_turns: Sequence[Mapping[str, Any]],
    group_episodes: Sequence[Mapping[str, Any]],
    *,
    ref_client: Any | None,
    kl_coef: float,
    prefetched_futures: dict[tuple[tuple[int, ...], int | None], Any],
    cache_lock: threading.Lock | None = None,
    build_grpo_kwargs: Mapping[str, Any] | None = None,
    tinker_mod: Any | None = None,
) -> int:
    """Overlap ``kl_ref_client.compute_logprobs`` dispatch with remaining rollouts as soon as a mixed-spread group finishes."""
    if float(kl_coef) <= 0.0 or ref_client is None or not group_turns or not group_episodes:
        return 0
    if _count_spread_groups_in_episodes(group_episodes) <= 0:
        return 0
    if tinker_mod is None:
        import tinker as tinker_mod
    kwargs = dict(build_grpo_kwargs or {})
    kwargs['tinker_mod'] = tinker_mod
    group_datums, _ = build_grpo_datums(group_turns, **kwargs)
    if not group_datums:
        return 0
    dispatched = 0
    for datum in group_datums:
        parsed = _extract_kl_datum_request(datum)
        if parsed is None:
            continue
        full_ids, _active, _samp_lps, _advs, _target_ids, last_n = parsed
        key = _kl_prefetch_key(full_ids, last_n)
        if cache_lock is not None:
            with cache_lock:
                if key in prefetched_futures:
                    continue
        elif key in prefetched_futures:
            continue
        try:
            fut = ref_client.compute_logprobs(
                tinker_mod.ModelInput.from_ints(full_ids),
                prompt_logprobs_last_n=last_n,
            )
        except Exception:
            continue
        if cache_lock is not None:
            with cache_lock:
                prefetched_futures.setdefault(key, fut)
        else:
            prefetched_futures.setdefault(key, fut)
        dispatched += 1
    return dispatched


def apply_reference_kl_to_grpo_datums(
    datums: Sequence[Any],
    *,
    ref_client: Any | None,
    kl_coef: float = DEFAULT_KL_COEF,
    kl_clip: float = DEFAULT_KL_LOG_RATIO_CLIP,
    timeout_s: float = 90.0,
    datum_scales: Sequence[float] | None = None,
    prefetched_futures: dict[tuple[tuple[int, ...], int | None], Any] | None = None,
    tinker_mod: Any | None = None,
) -> dict[str, Any]:
    """Apply variance-reduced, scale-matched reverse-KL regularization against a frozen reference policy.

    Uses Tinker's prefix-cached ``ref_client.compute_logprobs(..., prompt_logprobs_last_n=last_n)``
    to score only completion tokens on each datum concurrently (reusing any futures prefetched during
    rollouts via ``prefetched_futures``), then shapes each active completion token's advantage via the
    zero-mean Schulman k3-gradient-equivalent estimator
    ``adv_t <- adv_t + kl_coef * datum_scale * clamp(exp(log pi_ref(y_t) - log pi_old(y_t)) - 1, -kl_clip, kl_clip)``,
    where ``datum_scale = ep_unit_scale * g_scale`` keeps the KL-to-RL ratio invariant across episode
    and group lengths. Returns diagnostic KL telemetry without mutating non-completion tokens.
    """
    beta = float(kl_coef)
    clip = max(0.1, float(kl_clip))
    stats: dict[str, Any] = {
        'kl_coef': beta,
        'kl_estimator': 'k3_grad',
        'kl_tokens_scored': 0,
        'kl_datums_scored': 0,
        'kl_datums_prefetched': 0,
        'kl_datums_failed': 0,
        'mean_kl_to_ref': 0.0,
        'mean_log_ratio_to_ref': 0.0,
        'mean_kl_scale': 1.0,
    }
    if beta <= 0.0 or ref_client is None or not datums:
        return stats
    if tinker_mod is None:
        import tinker as tinker_mod

    import torch

    pending: list[tuple[Any, list[int], list[float], list[float], float, Any]] = []
    for d_idx, datum in enumerate(datums):
        parsed = _extract_kl_datum_request(datum)
        if parsed is None:
            continue
        full_ids, active, samp_lps, advs, _target_ids, last_n = parsed
        if datum_scales is not None and d_idx < len(datum_scales):
            d_scale = float(datum_scales[d_idx])
        else:
            d_scale = get_datum_kl_scale(datum, default=1.0)
        if not math.isfinite(d_scale) or d_scale <= 0.0:
            d_scale = 1.0
        fut = None
        if prefetched_futures is not None:
            key = _kl_prefetch_key(full_ids, last_n)
            fut = prefetched_futures.pop(key, None)
            if fut is not None:
                stats['kl_datums_prefetched'] += 1
        if fut is None:
            try:
                fut = ref_client.compute_logprobs(
                    tinker_mod.ModelInput.from_ints(full_ids),
                    prompt_logprobs_last_n=last_n,
                )
            except Exception:
                stats['kl_datums_failed'] += 1
                continue
        pending.append((datum, active, samp_lps, advs, d_scale, fut))

    sum_k3_kl = 0.0
    sum_log_ratio = 0.0
    sum_scale = 0.0
    total_scored = 0
    for datum, active, samp_lps, advs, d_scale, fut in pending:
        try:
            ref_lps = await_tinker_future(fut, timeout_s=float(timeout_s), op_name='kl_ref_compute_logprobs')
        except Exception:
            stats['kl_datums_failed'] += 1
            continue
        if not isinstance(ref_lps, Sequence) or len(ref_lps) < (len(advs) + 1):
            stats['kl_datums_failed'] += 1
            continue
        scored_here = 0
        new_advs = list(advs)
        for j in active:
            rlp = ref_lps[j + 1]
            if rlp is None:
                continue
            rlp_f = float(rlp)
            if not math.isfinite(rlp_f):
                continue
            diff = float(samp_lps[j]) - rlp_f
            neg_diff_raw = rlp_f - float(samp_lps[j])
            # Zero-mean Schulman k3-gradient-equivalent shaping: E_{y~pi_old}[exp(log_ref - log_old) - 1] = 0,
            # clamped safely to [-clip, clip] and scaled by the datum's RL token weight (ep_unit_scale * g_scale).
            k3_adv_delta = max(-clip, min(clip, math.exp(max(-20.0, min(20.0, neg_diff_raw))) - 1.0))
            new_advs[j] = float(new_advs[j]) + beta * d_scale * k3_adv_delta
            neg_diff = max(-10.0, min(10.0, neg_diff_raw))
            sum_k3_kl += max(0.0, math.exp(neg_diff) - neg_diff - 1.0)
            sum_log_ratio += diff
            sum_scale += d_scale
            scored_here += 1
        if scored_here > 0:
            orig_adv = datum.loss_fn_inputs['advantages']
            if isinstance(orig_adv, list):
                datum.loss_fn_inputs['advantages'] = new_advs
            else:
                datum.loss_fn_inputs['advantages'] = tinker_mod.TensorData.from_torch(
                    torch.tensor(new_advs, dtype=torch.float32)
                )
            stats['kl_datums_scored'] += 1
            total_scored += scored_here

    stats['kl_tokens_scored'] = total_scored
    if total_scored > 0:
        stats['mean_kl_to_ref'] = round(sum_k3_kl / float(total_scored), 5)
        stats['mean_log_ratio_to_ref'] = round(sum_log_ratio / float(total_scored), 5)
        stats['mean_kl_scale'] = round(sum_scale / float(total_scored), 5)
    return stats


def apply_reference_kl_with_recovery(
    datums: Sequence[Any],
    *,
    ref_client: Any | None,
    kl_coef: float = DEFAULT_KL_COEF,
    kl_clip: float = DEFAULT_KL_LOG_RATIO_CLIP,
    timeout_s: float = 90.0,
    recover_client_fn: Callable[[], Any] | None = None,
    prefetched_futures: dict[tuple[tuple[int, ...], int | None], Any] | None = None,
    tinker_mod: Any | None = None,
) -> tuple[dict[str, Any], Any | None]:
    """Run ``apply_reference_kl_to_grpo_datums`` and auto-rebuild ``ref_client`` once if all datums fail.

    Guards against a closed Tinker ServiceClient / InternalClientHolder silently disabling KL
    regularization for the remainder of a long RL run.
    """
    stats = apply_reference_kl_to_grpo_datums(
        datums,
        ref_client=ref_client,
        kl_coef=kl_coef,
        kl_clip=kl_clip,
        timeout_s=timeout_s,
        prefetched_futures=prefetched_futures,
        tinker_mod=tinker_mod,
    )
    if (
        recover_client_fn is not None
        and float(kl_coef) > 0.0
        and datums
        and int(stats.get('kl_datums_scored') or 0) == 0
        and int(stats.get('kl_datums_failed') or 0) > 0
    ):
        fresh_client = recover_client_fn()
        if fresh_client is not None:
            ref_client = fresh_client
            stats = apply_reference_kl_to_grpo_datums(
                datums,
                ref_client=ref_client,
                kl_coef=kl_coef,
                kl_clip=kl_clip,
                timeout_s=timeout_s,
                prefetched_futures=None,
                tinker_mod=tinker_mod,
            )
            stats['kl_ref_recovered'] = True
    return stats, ref_client


def _execute_tinker_fb_and_optim(
    tc: Any,
    chunks: Sequence[Sequence[Any]],
    *,
    loss_fn: str,
    adam_params: Any,
    step: int,
    aux_ce_chunks: Sequence[Sequence[Any]] = (),
    timeout_s: float = DEFAULT_TINKER_OP_TIMEOUT_S,
    recover_tc_fn: Callable[[], tuple[Any, Any]] | None = None,
    max_attempts: int = 3,
    backoff_s: float = 15.0,
    sleep_fn: Callable[[float], None] = time.sleep,
) -> tuple[Any, Any | None, dict[str, Any]]:
    """Run pipelined chunked ``forward_backward`` (RL + optional auxiliary masked CE chunks) + ``optim_step`` with recovery.

    Submits all ``forward_backward`` chunks, auxiliary CE chunks, and ``optim_step`` into Tinker's ordered
    server queue before awaiting their futures (eliminating per-chunk round-trip bubbles). When ``recover_tc_fn``
    is provided, a stalled HTTP/2 connection or transient error rebuilds a fresh ``ServiceClient`` +
    ``TrainingClient`` from the saved checkpoint and replays the full step cleanly.
    """
    cur_tc = tc
    new_sc: Any | None = None
    ce_chunks = [list(c) for c in aux_ce_chunks if c]
    attempts = max(1, int(max_attempts)) if recover_tc_fn is not None else 1
    for attempt in range(1, attempts + 1):
        chunk_metrics_list: list[dict[str, Any]] = []
        chunk_weights_list: list[float] = []
        ce_metrics_list: list[dict[str, Any]] = []
        ce_weights_list: list[float] = []
        try:
            # Pipeline all forward_backward chunks + aux_ce chunks + optim_step onto Tinker's FIFO queue
            # before awaiting results so there are zero inter-chunk round-trip bubbles.
            fb_futs: list[tuple[int, Sequence[Any], int, Any]] = []
            for c_idx, chunk in enumerate(chunks, 1):
                c_toks = sum(_datum_token_count(d) for d in chunk)
                fb_futs.append((c_idx, chunk, c_toks, cur_tc.forward_backward(chunk, loss_fn=loss_fn)))

            ce_futs: list[tuple[int, Sequence[Any], int, Any]] = []
            for ce_idx, ce_chunk in enumerate(ce_chunks, 1):
                ce_toks = sum(_datum_token_count(d) for d in ce_chunk)
                ce_futs.append((ce_idx, ce_chunk, ce_toks, cur_tc.forward_backward(ce_chunk, loss_fn='cross_entropy')))

            optim_fut = cur_tc.optim_step(adam_params)

            for c_idx, chunk, c_toks, fut in fb_futs:
                fb_chunk = await_tinker_future(
                    fut,
                    timeout_s=float(timeout_s),
                    op_name=f'forward_backward_step{step}_chunk{c_idx}',
                )
                cm = dict(getattr(fb_chunk, 'metrics', None) or {})
                chunk_metrics_list.append(cm)
                chunk_weights_list.append(float(max(1, c_toks)))
                if len(chunks) > 1:
                    print(
                        json.dumps(
                            {
                                'event': 'tinker_fb_chunk',
                                'step': step,
                                'chunk': c_idx,
                                'chunks': len(chunks),
                                'chunk_datums': len(chunk),
                                'chunk_tokens': c_toks,
                            },
                            sort_keys=True,
                        ),
                        flush=True,
                    )
            for ce_idx, _ce_chunk, ce_toks, fut in ce_futs:
                fb_ce = await_tinker_future(
                    fut,
                    timeout_s=float(timeout_s),
                    op_name=f'forward_backward_opsd_ce_step{step}_chunk{ce_idx}',
                )
                ce_metrics_list.append(dict(getattr(fb_ce, 'metrics', None) or {}))
                ce_weights_list.append(float(max(1, ce_toks)))
            await_tinker_future(
                optim_fut,
                timeout_s=float(timeout_s),
                op_name=f'optim_step_step{step}',
            )
            fb_metrics = _merge_fb_metrics(chunk_metrics_list, chunk_weights=chunk_weights_list)
            fb_metrics['fb_chunks'] = len(chunks)
            if ce_chunks:
                fb_metrics['opsd_ce_chunks'] = len(ce_chunks)
                fb_metrics['opsd_ce_datums'] = sum(len(c) for c in ce_chunks)
                fb_metrics['opsd_ce_metrics'] = _merge_fb_metrics(ce_metrics_list, chunk_weights=ce_weights_list)
            return cur_tc, new_sc, fb_metrics
        except Exception as exc:
            if recover_tc_fn is None or attempt >= attempts:
                print(
                    json.dumps(
                        {
                            'event': 'tinker_train_step_failed',
                            'step': step,
                            'attempt': attempt,
                            'recoverable': recover_tc_fn is not None,
                            'error': f'{type(exc).__name__}: {exc}',
                        },
                        sort_keys=True,
                    ),
                    flush=True,
                )
                raise
            delay = float(backoff_s) * attempt
            print(
                json.dumps(
                    {
                        'event': 'tinker_train_client_recovering',
                        'step': step,
                        'attempt': attempt,
                        'max_attempts': attempts,
                        'backoff_s': round(delay, 1),
                        'error': f'{type(exc).__name__}: {exc}',
                    },
                    sort_keys=True,
                ),
                flush=True,
            )
            if delay > 0.0:
                sleep_fn(delay)
            new_sc, cur_tc = recover_tc_fn()
    raise RuntimeError('unreachable')


def resolve_sampling_seed(
    seed: Any,
    temperature: float,
    *,
    episode_salt: str | None = None,
) -> int | None:
    """Resolve ``SamplingParams.seed`` for one Tinker completion call.

    Tinker samples deterministically when ``seed=None``, which collapses concurrent rollouts
    in a same-prompt RL group to bit-for-bit identical completions. Whenever the caller omits
    ``seed`` and ``temperature > 0.0``, draw a fresh 31-bit random integer seed per call.
    When an RL episode passes ``episode_salt`` (e.g. a unique per-rollout ``episode_key``)
    at ``temperature > 0.0``, mix any caller-supplied deterministic seed with ``episode_salt``
    so sibling rollouts cannot collapse onto a shared client-derived seed (e.g. ``root: 0``).
    Un-salted explicit caller seeds and ``temperature == 0.0`` stay intact.
    """
    if seed is not None:
        base_seed = int(seed)
        if episode_salt and float(temperature) > 0.0:
            digest = hashlib.sha256(f'{episode_salt}:{base_seed}'.encode('utf-8')).digest()
            return int.from_bytes(digest[:4], 'big') & 0x7FFFFFFF
        return base_seed
    if float(temperature) > 0.0:
        return secrets.randbits(31)
    return None


class TinkerSamplingProxy:
    """Thread-safe local ``127.0.0.1`` OpenAI chat proxy recording exact Tinker token IDs & logprobs per episode.

    When ``worker_endpoint`` is configured and an episode is registered with ``delegate_children=True``, child
    subfunction turns (detected via ``invocation_role == 'child'`` or a new ``messages[:2]`` prompt signature distinct
    from the episode's root invocation) are forwarded to the local worker (e.g. ``LFM3-1.7B``) and recorded separately
    so Inkling's GRPO datums never train on worker tokens while full heterogeneous trajectories are preserved.
    """

    def __init__(
        self,
        sampling_client: Any,
        renderer: Any,
        tokenizer: Any,
        *,
        model_label: str = TINKER_FREE_MODEL,
        default_temperature: float = 1.0,
        default_top_p: float = 0.95,
        default_max_tokens: int = 8192,
        cap_max_tokens: bool = True,
        max_prompt_tokens: int = 56000,
        worker_endpoint: str | None = None,
        worker_model_id: str | None = None,
        worker_fallback_to_inkling: bool = True,
        worker_timeout_s: float = 120.0,
        worker_http_fn: Callable[[str, Mapping[str, Any], float], dict[str, Any]] | None = None,
        native_state_endpoint: str | None = None,
        native_state_timeout_s: float = 300.0,
        sample_timeout_s: float = 180.0,
        intercept_scoring_probes: bool = True,
        score_decisions: bool = True,
        score_prompt_logprobs: bool = False,
        capture_topk_logprobs: int = 0,
        record_captures: bool = True,
        refresh_client_fn: Callable[[], Any] | None = None,
        refresh_after_consecutive_timeouts: int = 2,
    ) -> None:
        self._lock = threading.Lock()
        self._refresh_lock = threading.Lock()
        self._sampling_client = sampling_client
        self._client_generation: int = 0
        self._consecutive_timeouts: int = 0
        self._refresh_client_fn = refresh_client_fn
        self._refresh_after_consecutive_timeouts = max(1, int(refresh_after_consecutive_timeouts))
        self.client_refreshes: int = 0
        self.renderer = renderer
        self.tokenizer = tokenizer
        self.model_label = str(model_label)
        self.default_temperature = float(default_temperature)
        self.default_top_p = float(default_top_p)
        self.default_max_tokens = int(default_max_tokens)
        self.cap_max_tokens = bool(cap_max_tokens)
        self.max_prompt_tokens = int(max_prompt_tokens)
        self.worker_endpoint = _normalize_chat_url(worker_endpoint) if worker_endpoint else None
        self.worker_model_id = str(worker_model_id) if worker_model_id else None
        self.worker_fallback_to_inkling = bool(worker_fallback_to_inkling)
        self.worker_fallback_count: int = 0
        self._step_worker_fallback_count: int = 0
        self.worker_timeout_s = float(worker_timeout_s)
        raw_ns_ep = native_state_endpoint or worker_endpoint
        self.native_state_endpoint = _normalize_server_root_url(raw_ns_ep) if raw_ns_ep else None
        self.native_state_timeout_s = float(native_state_timeout_s)
        self.sample_timeout_s = float(sample_timeout_s)
        self.intercept_scoring_probes = bool(intercept_scoring_probes)
        self.score_decisions = bool(score_decisions)
        self.score_prompt_logprobs = bool(score_prompt_logprobs)
        self.capture_topk_logprobs: int = (
            clamp_tinker_topk(capture_topk_logprobs)
            if int(capture_topk_logprobs or 0) > 0
            else 0
        )
        self.record_captures = bool(record_captures)
        self._worker_http_fn = worker_http_fn or _http_post_json
        self._captures: dict[str, list[dict[str, Any]]] = {}
        self._worker_captures: dict[str, list[dict[str, Any]]] = {}
        self._scoring_probes_declined: dict[str, int] = {}
        self._episode_configs: dict[str, dict[str, Any]] = {}
        self._root_signatures: dict[str, str] = {}
        self._turn_counters: dict[str, int] = {}
        self._server: ThreadingHTTPServer | None = None
        self._thread: threading.Thread | None = None
        self._step_reanchor_failed_count: int = 0
        self.port: int = 0

    def consume_worker_fallback_count(self) -> int:
        with self._lock:
            cnt = int(self._step_worker_fallback_count)
            self._step_worker_fallback_count = 0
            return cnt

    def consume_reanchor_failed_count(self) -> int:
        with self._lock:
            cnt = int(self._step_reanchor_failed_count)
            self._step_reanchor_failed_count = 0
            return cnt

    def set_sampling_client(self, sampling_client: Any, *, model_label: str | None = None) -> None:
        old_client = None
        with self._lock:
            if self._sampling_client is not sampling_client:
                old_client = self._sampling_client
            self._sampling_client = sampling_client
            self._client_generation += 1
            self._consecutive_timeouts = 0
            if model_label is not None:
                self.model_label = str(model_label)
        if old_client is not None:
            close_tinker_client(old_client)

    def get_sampling_client(self) -> tuple[Any, str]:
        with self._lock:
            return self._sampling_client, self.model_label

    def _get_sampling_client_with_gen(self) -> tuple[Any, str, int]:
        with self._lock:
            return self._sampling_client, self.model_label, self._client_generation

    def _note_tinker_success(self, client_generation: int) -> None:
        with self._lock:
            if client_generation == self._client_generation:
                self._consecutive_timeouts = 0

    def _note_tinker_timeout(self, client_generation: int, *, reason: str) -> bool:
        """Track consecutive Tinker timeouts and auto-refresh a wedged SamplingClient.

        Serializes refresh outside ``self._lock`` and coalesces concurrent timeouts on the
        same client generation so a burst of failing requests creates at most one fresh client.
        """
        with self._lock:
            if client_generation != self._client_generation:
                return False
            self._consecutive_timeouts += 1
            if (
                self._refresh_client_fn is None
                or self._consecutive_timeouts < self._refresh_after_consecutive_timeouts
            ):
                return False
            model_label = self.model_label
            timeouts_seen = self._consecutive_timeouts
        with self._refresh_lock:
            with self._lock:
                if client_generation != self._client_generation:
                    return False
                refresh_fn = self._refresh_client_fn
            if refresh_fn is None:
                return False
            try:
                created = refresh_fn()
                new_client = await_tinker_future(created, timeout_s=60.0, op_name='refresh_sampling_client')
            except Exception as exc:
                with self._lock:
                    if client_generation == self._client_generation:
                        self._consecutive_timeouts = 0
                print(
                    json.dumps(
                        {
                            'event': 'tinker_sampling_client_refresh_failed',
                            'model': model_label,
                            'reason': reason,
                            'consecutive_timeouts': timeouts_seen,
                            'error': f'{type(exc).__name__}: {exc}',
                        },
                        sort_keys=True,
                    ),
                    flush=True,
                )
                return False
            with self._lock:
                if client_generation != self._client_generation:
                    return False
                self._sampling_client = new_client
                self._client_generation += 1
                self._consecutive_timeouts = 0
                self.client_refreshes += 1
                new_gen = self._client_generation
                total_refreshes = self.client_refreshes
            print(
                json.dumps(
                    {
                        'event': 'tinker_sampling_client_refreshed',
                        'model': model_label,
                        'reason': reason,
                        'consecutive_timeouts': timeouts_seen,
                        'generation': new_gen,
                        'client_refreshes': total_refreshes,
                    },
                    sort_keys=True,
                ),
                flush=True,
            )
            return True

    def _await_tinker_future(self, fut: Any, *, timeout_s: float, op_name: str, client_generation: int) -> Any:
        try:
            res = await_tinker_future(fut, timeout_s=float(timeout_s), op_name=op_name)
        except TimeoutError:
            self._note_tinker_timeout(client_generation, reason=f'{op_name}_timeout_{timeout_s:.1f}s')
            raise
        self._note_tinker_success(client_generation)
        return res

    def configure_episode(
        self,
        episode_key: str,
        *,
        delegate_children: bool = False,
        explicit_child_only: bool = False,
        episode_seed_salt: str | None = None,
    ) -> None:
        with self._lock:
            self._captures.pop(episode_key, None)
            self._worker_captures.pop(episode_key, None)
            self._scoring_probes_declined.pop(episode_key, None)
            self._root_signatures.pop(episode_key, None)
            self._turn_counters.pop(episode_key, None)
            self._episode_configs[episode_key] = {
                'delegate_children': bool(delegate_children),
                'explicit_child_only': bool(explicit_child_only),
                'seed_salt': episode_key if episode_seed_salt is None else str(episode_seed_salt),
            }

    def set_episode_hindsight_hints(
        self,
        episode_key: str,
        hints: Sequence[Mapping[str, Any] | str],
        *,
        inject_on_retry_only: bool = True,
        rubric_kind: str | None = None,
    ) -> None:
        """Attach sanitized, answer-withheld hindsight hints for teacher/architect retry turns on ``episode_key``."""
        block = format_privileged_hindsight_block(hints)
        if not block:
            return
        with self._lock:
            cfg = self._episode_configs.setdefault(episode_key, {})
            cfg['hindsight_block'] = block
            cfg['hindsight_retry_only'] = bool(inject_on_retry_only)
            if rubric_kind is not None:
                cfg['rubric_kind'] = str(rubric_kind)

    def set_episode_conditioning(
        self,
        episode_key: str,
        *,
        effort: str = 'medium',
        delegation: str = 'balanced',
        include_collection_steering: bool = True,
        is_multifile_or_long_context: bool = False,
    ) -> str:
        """Configure clean ``[effort=..., delegation=...]`` conditioning + optional collection-only steering prompt.

        Per INTELLECT-4, when ``include_collection_steering=True`` the steering guidance is injected ONLY during
        rollout collection and stripped before RL training / archiving, keeping ONLY the clean system metadata
        control tag ``[effort=..., delegation=...]`` in ``prompt_ids`` and recorded ``messages``.
        """
        tag = format_control_metadata_tag(effort=effort, delegation=delegation)
        eff_norm = normalize_effort_level(effort) or 'medium'
        del_norm = normalize_delegation_mode(delegation) or 'balanced'
        with self._lock:
            cfg = self._episode_configs.setdefault(episode_key, {})
            cfg['conditioning_effort'] = eff_norm
            cfg['conditioning_delegation'] = del_norm
            cfg['conditioning_control_tag'] = tag
            cfg['include_collection_steering'] = bool(include_collection_steering)
            cfg['conditioning_multifile'] = bool(is_multifile_or_long_context)
        return tag

    def pop_captures(self, episode_key: str) -> list[dict[str, Any]]:
        inkling_turns, _worker_turns = self.pop_episode_captures(episode_key)
        return inkling_turns

    def pop_episode_captures(self, episode_key: str) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        with self._lock:
            inkling_turns = self._captures.pop(episode_key, [])
            worker_turns = self._worker_captures.pop(episode_key, [])
            self._scoring_probes_declined.pop(episode_key, None)
            self._episode_configs.pop(episode_key, None)
            self._root_signatures.pop(episode_key, None)
            self._turn_counters.pop(episode_key, None)
            return inkling_turns, worker_turns

    def clear_captures(self, episode_key: str) -> None:
        with self._lock:
            self._captures.pop(episode_key, None)
            self._worker_captures.pop(episode_key, None)
            self._scoring_probes_declined.pop(episode_key, None)
            self._episode_configs.pop(episode_key, None)
            self._root_signatures.pop(episode_key, None)
            self._turn_counters.pop(episode_key, None)

    def _classify_invocation_role(
        self,
        episode_key: str,
        body: Mapping[str, Any],
        messages: Sequence[Mapping[str, Any]],
        *,
        explicit_only: bool = False,
    ) -> str:
        explicit = str(body.get('invocation_role') or '').strip().lower()
        if explicit in ('root', 'child'):
            return explicit
        if explicit_only or (not self.record_captures and not self.worker_endpoint):
            return 'root'
        sig = json.dumps(list(messages[:2]), sort_keys=True, ensure_ascii=False, default=str)
        with self._lock:
            root_sig = self._root_signatures.get(episode_key)
            if root_sig is None:
                self._root_signatures[episode_key] = sig
                return 'root'
            return 'root' if sig == root_sig else 'child'

    def _next_turn_index(self, episode_key: str) -> int:
        if not self.record_captures:
            return 0
        with self._lock:
            idx = self._turn_counters.get(episode_key, 0)
            self._turn_counters[episode_key] = idx + 1
            return idx

    def _delegate_to_worker(
        self,
        episode_key: str,
        body: Mapping[str, Any],
        messages: Sequence[Mapping[str, Any]],
        tools: Sequence[Mapping[str, Any]] | None,
        turn_index: int,
    ) -> dict[str, Any]:
        assert self.worker_endpoint is not None
        fwd = dict(body)
        for key in _executor_tags(body):
            fwd.pop(key)
        fwd['stream'] = False
        fwd.pop('stream_options', None)
        if self.worker_model_id:
            fwd['model'] = self.worker_model_id
        try:
            resp = self._worker_http_fn(self.worker_endpoint, fwd, self.worker_timeout_s)
            choices = resp.get('choices') or []
            if not choices or not isinstance(choices[0], Mapping):
                raise RuntimeError('Worker returned empty choices')
            choice0 = choices[0]
            msg = dict(choice0.get('message') or {'role': 'assistant', 'content': ''})
            usage = resp.get('usage') if isinstance(resp.get('usage'), Mapping) else {}
            worker_rec = {
                **_executor_tags(body),
                'turn_index': turn_index,
                'actor_role': 'worker',
                'invocation_role': 'child',
                'messages': list(messages),
                'tools': list(tools) if tools else None,
                'assistant_message': msg,
                'prompt_tokens': int(usage.get('prompt_tokens') or 0),
                'completion_tokens': int(usage.get('completion_tokens') or 0),
                'truncated': choice0.get('finish_reason') == 'length',
                'succeeded': True,
            }
            worker_dec = extract_decision_turn_metadata(list(messages), tools, msg, scored=False)
            if worker_dec is not None:
                worker_rec['decision'] = worker_dec
            if self.record_captures:
                with self._lock:
                    self._worker_captures.setdefault(episode_key, []).append(worker_rec)
            return resp
        except Exception as exc:
            worker_rec = {
                **_executor_tags(body),
                'turn_index': turn_index,
                'actor_role': 'worker',
                'invocation_role': 'child',
                'messages': list(messages),
                'tools': list(tools) if tools else None,
                'assistant_message': {'role': 'assistant', 'content': ''},
                'prompt_tokens': 0,
                'completion_tokens': 0,
                'truncated': False,
                'succeeded': False,
                'error': f'{type(exc).__name__}: {exc}',
            }
            if self.record_captures:
                with self._lock:
                    self._worker_captures.setdefault(episode_key, []).append(worker_rec)
            raise

    def _handle_natlang_score(self, episode_key: str, body: Mapping[str, Any]) -> dict[str, Any]:
        """Score ordered continuations in the assistant answer channel.

        Unsupported capability or malformed input is declined before dispatch.
        Operational errors retain their completed work and never masquerade as
        a capability decline. Prompt usage sums each physical forward pass.
        """
        items = list(body.get('items') or ())
        client, _model_label, client_gen = self._get_sampling_client_with_gen()
        compute_fn = getattr(client, 'compute_logprobs', None)
        if not self.score_decisions or not callable(compute_fn):
            if self.record_captures:
                with self._lock:
                    self._scoring_probes_declined[episode_key] = self._scoring_probes_declined.get(episode_key, 0) + max(1, len(items))
            return {'results': [
                {'error': 'decision-unsupported: Tinker continuation scoring is not available',
                 'prompt_tokens': 0, 'completion_tokens': 0, 'model_requests': 0}
                for _ in items
            ]}

        import tinker
        results: list[dict[str, Any]] = []
        for item in items:
            try:
                if not isinstance(item, Mapping):
                    raise ValueError('invalid score item')
                messages = list(item.get('messages') or ())
                options = list(item.get('continuations') or item.get('options') or ())
                if len(options) < 2 or not all(isinstance(opt, str) for opt in options):
                    raise ValueError('score item requires at least 2 string continuations')
                reasoning = item.get('reasoning')
                if reasoning is not None and not isinstance(reasoning, str):
                    raise ValueError('reasoning must be a fixed string')
                open_reply = bool(item.get('open_reply'))
                prompt_ids = _render_tinker_prompt_ids(
                    [_normalize_message_for_renderer(message) for message in messages],
                    self.tokenizer, renderer=self.renderer, reasoning=reasoning,
                )
                if len(prompt_ids) > self.max_prompt_tokens:
                    raise ValueError(f'Prompt length {len(prompt_ids)} exceeds max_prompt_tokens {self.max_prompt_tokens}')
                option_ids = [[int(token) for token in _encode_tinker_text(self.tokenizer, opt)] for opt in options]
                if any(not ids for ids in option_ids):
                    raise ValueError('an option tokenized to an empty sequence')
                if any(len(prompt_ids) + len(ids) > DEFAULT_MAX_SEQ_LEN for ids in option_ids):
                    raise ValueError('option plus prompt exceeds model context capacity')
            except Exception as exc:
                results.append({'error': f'decision-unsupported: invalid score input: {type(exc).__name__}: {exc}',
                                'prompt_tokens': 0, 'completion_tokens': 0, 'model_requests': 0})
                continue

            log_probs: list[float] = []
            tok_counts: list[int] = []
            physical_prompt_tokens = 0
            completed_requests = 0
            attempted_requests = 0
            try:
                pending: list[tuple[list[int], list[int], Any]] = []
                dispatch_exc: Exception | None = None
                for opt_ids in option_ids:
                    full_ids = list(prompt_ids) + opt_ids
                    attempted_requests += 1
                    try:
                        fut = compute_fn(tinker.ModelInput.from_ints(full_ids), prompt_logprobs_last_n=len(opt_ids))
                    except Exception as exc:
                        dispatch_exc = exc
                        break
                    pending.append((full_ids, opt_ids, fut))
                for full_ids, opt_ids, fut in pending:
                    lps = self._await_tinker_future(
                        fut,
                        timeout_s=float(self.sample_timeout_s),
                        op_name='compute_logprobs',
                        client_generation=client_gen,
                    )
                    physical_prompt_tokens += len(full_ids)
                    completed_requests += 1
                    opt_lps = [float(x) for x in lps[-len(opt_ids):] if x is not None]
                    if len(opt_lps) != len(opt_ids) or any(not math.isfinite(x) for x in opt_lps):
                        raise ValueError('non-finite or incomplete logprobs from compute_logprobs')
                    log_probs.append(float(sum(opt_lps)))
                    tok_counts.append(len(opt_ids))
                if dispatch_exc is not None:
                    raise dispatch_exc
                max_lp = max(log_probs)
                exps = [math.exp(lp - max_lp) for lp in log_probs]
                z = sum(exps) or 1.0
                probs = [value / z for value in exps]
                chosen_idx = max(range(len(log_probs)), key=lambda index: log_probs[index])
                chosen_opt = options[chosen_idx]
                assistant_msg: dict[str, Any] = {'role': 'assistant', 'content': chosen_opt}
                if reasoning is not None:
                    assistant_msg['reasoning_content'] = reasoning
                turn_index = self._next_turn_index(episode_key)
                with self._lock:
                    ep_cfg = dict(self._episode_configs.get(episode_key) or {})
                inv_role = self._classify_invocation_role(
                    episode_key,
                    item,
                    messages,
                    explicit_only=bool(ep_cfg.get('explicit_child_only', False)),
                )
                dec_meta = extract_decision_turn_metadata(
                    messages, None, assistant_msg, log_probs=log_probs, probabilities=probs, scored=True,
                ) or {
                    'kind': 'replies', 'options': list(options), 'option_order': list(range(len(options))),
                    'chosen_option': chosen_opt, 'chosen_index': int(chosen_idx),
                    'log_probs': list(log_probs), 'probabilities': list(probs), 'scored': True,
                }
                native_capture: dict[str, Any] = {
                    'schema': 'natlang.native-decision-capture/1',
                    'policy': {'model': str(_model_label or self.model_label), 'provider': 'tinker'},
                    'adapter_binding': None,
                    'prompt': [{'kind': 'tokens', 'ids': [int(tok) for tok in prompt_ids]}],
                    'continuations': [[int(tok) for tok in ids] for ids in option_ids],
                    'native_state_imports': [],
                }
                if open_reply:
                    native_capture['open_reply'] = True
                if reasoning is not None:
                    native_capture['reasoning'] = reasoning
                turn_rec = {
                    'turn_index': turn_index, 'actor_role': 'inkling', 'invocation_role': inv_role,
                    **_executor_tags(body), **_executor_tags(item),
                    'is_decision_score': True, 'prompt_ids': prompt_ids, 'completion_ids': [],
                    'sampling_logprobs': [], 'prompt_tokens': physical_prompt_tokens,
                    'context_tokens': len(prompt_ids), 'model_requests': completed_requests,
                    'completion_tokens': 0, 'messages': messages, 'tools': None,
                    'assistant_message': assistant_msg, 'truncated': False, 'decision': dec_meta,
                    'native_decision_capture': native_capture,
                }
                if 'executor_split' in body and 'executor_split' in item and body['executor_split'] != item['executor_split']:
                    turn_rec['executor_split'] = 'conflicting'
                if self.record_captures:
                    with self._lock:
                        self._captures.setdefault(episode_key, []).append(turn_rec)
                res_entry: dict[str, Any] = {
                    'log_probs': log_probs, 'tokens': tok_counts, 'prompt_tokens': physical_prompt_tokens,
                    'context_tokens': len(prompt_ids), 'completion_tokens': 0, 'model_requests': completed_requests,
                }
                if open_reply:
                    res_entry['open_reply'] = True
                if reasoning is not None:
                    res_entry['reasoning'] = True
                if item.get('native_recording') is not False:
                    res_entry['native_decision_capture'] = native_capture
                results.append(res_entry)
            except Exception as exc:
                results.append({
                    'error': f'decision-score-failed: {type(exc).__name__}: {exc}',
                    'prompt_tokens': physical_prompt_tokens, 'context_tokens': len(prompt_ids),
                    'completion_tokens': 0, 'model_requests': completed_requests,
                    'attempted_requests': attempted_requests, 'usage_complete': False,
                })
        return {'results': results}

    def _handle_prompt_logprob_probe(
        self,
        episode_key: str,
        body: Mapping[str, Any],
        compute_fn: Any,
        *,
        client_generation: int = 0,
    ) -> dict[str, Any]:
        """Score a single ``prompt_logprobs: 0`` option probe on ``/v1/chat/completions`` via Tinker ``compute_logprobs``.

        ``ts-host/src/model/openai-compatible.ts`` uses ``/v1/chat/completions`` with ``prompt_logprobs: 0`` whenever
        only a single decision call arrives in a tick (below batch ``minItems``). Returning exact ``prompt_logprobs``
        rows (identical shared prefix token IDs + real option token logprobs) gives full parity with ``/v1/natlang/score``.
        """
        import tinker

        messages = list(body.get('messages') or ())
        if len(messages) < 2 or str((messages[-1] or {}).get('role') or '') != 'assistant':
            raise ValueError('decision-score-failed: prompt_logprobs probe requires a final assistant option message')
        prefix_messages = messages[:-1]
        final_msg = messages[-1]
        reply = str(final_msg.get('content') or '')
        raw_reasoning = final_msg.get('reasoning_content')
        if raw_reasoning is None:
            raw_reasoning = final_msg.get('reasoning')
        reasoning = str(raw_reasoning) if isinstance(raw_reasoning, str) and raw_reasoning else None

        prompt_ids = _render_tinker_prompt_ids(
            [_normalize_message_for_renderer(m) for m in prefix_messages],
            self.tokenizer, renderer=self.renderer, reasoning=reasoning,
        )
        if len(prompt_ids) > self.max_prompt_tokens:
            raise ValueError(f'decision-score-failed: Prompt length {len(prompt_ids)} exceeds max_prompt_tokens {self.max_prompt_tokens}')
        opt_ids = [int(tok) for tok in _encode_tinker_text(self.tokenizer, reply)]
        if not opt_ids:
            raise ValueError('decision-score-failed: option tokenized to an empty sequence')
        full_ids = list(prompt_ids) + opt_ids
        if len(full_ids) > DEFAULT_MAX_SEQ_LEN:
            raise ValueError('decision-score-failed: option plus prompt exceeds model context capacity')

        fut = compute_fn(tinker.ModelInput.from_ints(full_ids), prompt_logprobs_last_n=len(opt_ids))
        lps = self._await_tinker_future(
            fut,
            timeout_s=float(self.sample_timeout_s),
            op_name='compute_logprobs',
            client_generation=client_generation,
        )
        opt_lps = [float(x) for x in lps[-len(opt_ids):] if x is not None]
        if len(opt_lps) != len(opt_ids) or any(not math.isfinite(x) for x in opt_lps):
            raise ValueError('decision-score-failed: non-finite or incomplete logprobs from compute_logprobs')

        # Build vLLM/SGLang-compatible prompt_logprobs rows: None at BOS (idx 0), 0.0 on shared prefix (identical
        # token IDs cancel across options in scoresFromPromptLogprobs), and exact Tinker logprobs on option tokens.
        prompt_logprobs: list[dict[str, dict[str, float]] | None] = [None]
        for tok_id in prompt_ids[1:]:
            prompt_logprobs.append({str(tok_id): {'logprob': 0.0}})
        for tok_id, lp in zip(opt_ids, opt_lps):
            prompt_logprobs.append({str(tok_id): {'logprob': float(lp)}})

        return {
            'id': 'chatcmpl-tinker-decision-scored',
            'object': 'chat.completion',
            'created': int(time.time()),
            'model': str(body.get('model') or self.model_label),
            'choices': [{'index': 0, 'message': {'role': 'assistant', 'content': ''}, 'finish_reason': 'length'}],
            'prompt_logprobs': prompt_logprobs,
            'usage': {'prompt_tokens': len(full_ids), 'completion_tokens': 0, 'total_tokens': len(full_ids)},
        }

    def _handle_chat_completion(self, episode_key: str, body: dict[str, Any]) -> dict[str, Any]:
        import tinker

        # Intercept ts-host decision-scoring prompt_logprobs probes BEFORE sampling or capturing:
        # promptLogprobRequest sends {prompt_logprobs: 0, add_generation_prompt: false, max_tokens: 1}.
        # ts-host/src/teacher/collector.ts requires ``native_decision_capture`` on any scored decision, which
        # ``scoresFromPromptLogprobs`` never produces; returning HTTP 200 with ``prompt_logprobs`` therefore crashes
        # collector.ts:1566 ("decision collection needs its exact native capture"), while HTTP 200 without
        # ``prompt_logprobs`` throws non-fallback ``decision-score-failed``. Declining with HTTP 400 (without
        # "decision-score-failed") lets ``promptLogprobDecider`` map the refusal to ``decision-unsupported`` so
        # ``agent.ts`` falls back cleanly to generated decision turns with real Tinker sampling logprobs.
        # Opt-in ``score_prompt_logprobs=True`` enables direct ``prompt_logprobs`` scoring for standalone hosts.
        if self.intercept_scoring_probes and is_scoring_probe_request(body):
            client, _model_label, client_gen = self._get_sampling_client_with_gen()
            compute_fn = getattr(client, 'compute_logprobs', None)
            if self.score_decisions and self.score_prompt_logprobs and callable(compute_fn):
                return self._handle_prompt_logprob_probe(episode_key, body, compute_fn, client_generation=client_gen)
            if self.record_captures:
                with self._lock:
                    self._scoring_probes_declined[episode_key] = self._scoring_probes_declined.get(episode_key, 0) + 1
            raise _ProxyHttpError(
                400,
                {
                    'error': {
                        'message': (
                            'prompt_logprobs scoring is not supported on chat completions without '
                            'native_decision_capture; use /v1/natlang/score or generated decision readout'
                        ),
                        'type': 'invalid_request_error',
                        'code': 'prompt_logprobs_unsupported',
                    },
                },
            )

        messages = body.get('messages') or []
        tools = body.get('tools') or None
        with self._lock:
            ep_cfg = dict(self._episode_configs.get(episode_key) or {})
        inv_role = self._classify_invocation_role(
            episode_key,
            body,
            messages,
            explicit_only=bool(ep_cfg.get('explicit_child_only', False)),
        )
        turn_index = self._next_turn_index(episode_key)

        if ep_cfg.get('delegate_children') and self.worker_endpoint and inv_role == 'child':
            try:
                return self._delegate_to_worker(episode_key, body, messages, tools, turn_index)
            except Exception:
                if not self.worker_fallback_to_inkling:
                    raise
                with self._lock:
                    self.worker_fallback_count += 1
                    self._step_worker_fallback_count += 1

        raw_temp = body.get('temperature')
        temperature = float(self.default_temperature if raw_temp is None else raw_temp)
        raw_top_p = body.get('top_p')
        top_p = float(self.default_top_p if raw_top_p is None else raw_top_p)
        req_max = int(body.get('max_tokens') or body.get('max_completion_tokens') or self.default_max_tokens)
        max_tokens = min(req_max, self.default_max_tokens) if self.cap_max_tokens else req_max
        seed = resolve_sampling_seed(
            body.get('seed'),
            temperature,
            episode_salt=str(ep_cfg.get('seed_salt') or '') or None,
        )

        student_messages, stripped_inbound_hindsight = strip_privileged_hindsight_from_messages(messages)
        student_messages, stripped_inbound_steering = strip_collection_steering_from_messages(student_messages)
        stripped_inbound = stripped_inbound_hindsight + stripped_inbound_steering

        cond_effort = normalize_effort_level(ep_cfg.get('conditioning_effort'))
        cond_deleg = normalize_delegation_mode(ep_cfg.get('conditioning_delegation'))
        cond_tag: str | None = None
        steering_injected = False
        if cond_effort is not None and cond_deleg is not None and inv_role == 'root':
            cond_tag = format_control_metadata_tag(effort=cond_effort, delegation=cond_deleg)
            clean_messages = inject_conditioning_into_messages(
                student_messages,
                effort=cond_effort,
                delegation=cond_deleg,
                include_collection_steering=False,
                is_multifile_or_long_context=bool(ep_cfg.get('conditioning_multifile', False)),
            )
            if bool(ep_cfg.get('include_collection_steering', False)):
                steering_injected = True
                collection_base_messages = inject_conditioning_into_messages(
                    student_messages,
                    effort=cond_effort,
                    delegation=cond_deleg,
                    include_collection_steering=True,
                    is_multifile_or_long_context=bool(ep_cfg.get('conditioning_multifile', False)),
                )
            else:
                collection_base_messages = clean_messages
        else:
            clean_messages = student_messages if stripped_inbound else messages
            collection_base_messages = clean_messages

        hindsight_block = str(ep_cfg.get('hindsight_block') or '').strip()
        inject_hindsight = bool(
            hindsight_block
            and _should_inject_privileged_hindsight(body, clean_messages, ep_cfg)
        )
        if inject_hindsight:
            model_messages = inject_privileged_hindsight_into_messages(collection_base_messages, hindsight_block)
        else:
            model_messages = collection_base_messages

        mi, prompt_ids, parser = render_oai_request_to_inkling(model_messages, tools, self.renderer)
        if len(prompt_ids) > self.max_prompt_tokens:
            raise ValueError(f'Prompt length {len(prompt_ids)} exceeds max_prompt_tokens {self.max_prompt_tokens}')
        avail = max(64, DEFAULT_MAX_SEQ_LEN - len(prompt_ids))
        eff_max_tokens = max(1, min(max_tokens, avail))

        stop_ids = list(self.renderer.stop()) if hasattr(self.renderer, 'stop') else None
        sampling_params = tinker.types.SamplingParams(
            max_tokens=eff_max_tokens,
            temperature=temperature,
            top_p=top_p,
            seed=seed,
            stop=stop_ids,
        )
        client, model_label, client_gen = self._get_sampling_client_with_gen()
        if self.capture_topk_logprobs > 0:
            try:
                fut = client.sample(
                    mi,
                    num_samples=1,
                    sampling_params=sampling_params,
                    topk_sample_logprobs=self.capture_topk_logprobs,
                )
            except TypeError:
                fut = client.sample(mi, num_samples=1, sampling_params=sampling_params)
        else:
            fut = client.sample(mi, num_samples=1, sampling_params=sampling_params)
        timeout_s = float(self.sample_timeout_s)
        resp = self._await_tinker_future(
            fut,
            timeout_s=timeout_s,
            op_name='sample',
            client_generation=client_gen,
        )
        seq = resp.sequences[0]
        comp_tokens = [int(t) for t in seq.tokens]
        if comp_tokens:
            raw_lps = seq.logprobs
            if raw_lps is None or len(raw_lps) != len(comp_tokens):
                raise RuntimeError(
                    f'Sampler response missing or mismatched per-token logprobs '
                    f'(got {None if raw_lps is None else len(raw_lps)}, expected {len(comp_tokens)})'
                )
            comp_logprobs = [float(lp) for lp in raw_lps]
            if any(not math.isfinite(lp) for lp in comp_logprobs):
                raise RuntimeError('Sampler response contained non-finite logprobs')
        else:
            comp_logprobs = []

        packed_topk_sample: dict[str, Any] | None = None
        if self.capture_topk_logprobs > 0 and comp_tokens:
            raw_seq_topk = extract_tinker_topk_from_response(seq, prompt=False)
            if raw_seq_topk:
                packed_topk_sample = pack_raw_teacher_topk(raw_seq_topk, k=self.capture_topk_logprobs)

        native_stop = getattr(seq, 'stop_reason', None)
        is_length_truncated = bool(
            native_stop == 'length'
            or (native_stop != 'stop' and len(comp_tokens) >= eff_max_tokens)
        )
        try:
            assistant_msg = parse_inkling_tokens_to_oai_message(
                comp_tokens,
                parser,
                self.tokenizer,
                truncated=is_length_truncated,
                allow_missing_brace_repair=(not is_length_truncated and native_stop == 'stop'),
                allow_bare_tool_calls=bool(tools),
            )
        except TypeError:
            # Backward compatibility with monkeypatched 3-arg test doubles.
            assistant_msg = parse_inkling_tokens_to_oai_message(comp_tokens, parser, self.tokenizer)
        if is_length_truncated:
            assistant_msg = dict(assistant_msg)
            assistant_msg.pop('tool_calls', None)
            finish_reason = 'length'
        else:
            finish_reason = 'tool_calls' if assistant_msg.get('tool_calls') else (
                native_stop if native_stop in ('length', 'stop') else 'stop'
            )
        recorded_messages = clean_messages
        clean_prompt_ids: list[int] | None = None
        if steering_injected or inject_hindsight:
            _, clean_prompt_ids, _ = render_oai_request_to_inkling(clean_messages, tools, self.renderer)
        # Per INTELLECT-4, collection-only steering is stripped from RL training prompt_ids while keeping ONLY
        # the clean [effort=..., delegation=...] metadata control tag (privileged hindsight remains excluded from RL).
        # Whenever steering is stripped so `eff_prompt_ids != prompt_ids`, re-anchor `eff_comp_logprobs` under
        # `clean_prompt_ids` via the same sampling client's `compute_logprobs` so GSPO importance ratios start at
        # 1.0 (preventing spurious 90%+ sequence-level clipping from steered-vs-clean prompt shift) and reverse-KL
        # compares `log pi_ref(y | clean)` against `log pi_old(y | clean)` on the exact same conditioning prompt.
        steering_stripped = bool(steering_injected and not inject_hindsight and clean_prompt_ids)
        needs_reanchor = bool(steering_stripped and comp_tokens and clean_prompt_ids != prompt_ids)
        eff_prompt_ids = clean_prompt_ids if steering_stripped else prompt_ids
        eff_comp_logprobs = comp_logprobs
        clean_logprobs_reanchored = False
        reanchor_failed = False
        if needs_reanchor:
            if len(clean_prompt_ids) + len(comp_tokens) <= DEFAULT_MAX_SEQ_LEN:
                compute_fn = getattr(client, 'compute_logprobs', None)
                if callable(compute_fn):
                    try:
                        full_clean_ids = list(clean_prompt_ids) + list(comp_tokens)
                        reanchor_fut = compute_fn(
                            tinker.ModelInput.from_ints(full_clean_ids),
                            prompt_logprobs_last_n=len(comp_tokens),
                        )
                        raw_clean_lps = self._await_tinker_future(
                            reanchor_fut,
                            timeout_s=timeout_s,
                            op_name='reanchor_clean_logprobs',
                            client_generation=client_gen,
                        )
                        if isinstance(raw_clean_lps, Sequence) and len(raw_clean_lps) >= len(comp_tokens):
                            tail_lps = raw_clean_lps[-len(comp_tokens):]
                            if all(x is not None and math.isfinite(float(x)) for x in tail_lps):
                                eff_comp_logprobs = [float(x) for x in tail_lps]
                                clean_logprobs_reanchored = True
                    except Exception:
                        pass
            if not clean_logprobs_reanchored:
                # Fail closed: NEVER silently mix `clean_prompt_ids` with steered `comp_logprobs`!
                # Keep the exact prompt_ids under which `comp_logprobs` were sampled and mark `skip_rl=True`.
                reanchor_failed = True
                eff_prompt_ids = prompt_ids
                eff_comp_logprobs = comp_logprobs
                with self._lock:
                    self._step_reanchor_failed_count += 1
        turn_rec = {
            'turn_index': turn_index,
            'actor_role': 'inkling',
            'invocation_role': inv_role,
            'prompt_ids': eff_prompt_ids,
            'completion_ids': comp_tokens,
            'sampling_logprobs': eff_comp_logprobs,
            'prompt_tokens': len(eff_prompt_ids),
            'completion_tokens': len(comp_tokens),
            'messages': recorded_messages,
            'tools': tools,
            'assistant_message': assistant_msg,
            'truncated': finish_reason == 'length',
        }
        if cond_tag is not None:
            turn_rec['control_tag'] = cond_tag
            turn_rec['effort_level'] = cond_effort
            turn_rec['delegation_mode'] = cond_deleg
        if steering_injected and clean_prompt_ids:
            turn_rec['collection_steering_stripped'] = bool(clean_logprobs_reanchored or not needs_reanchor)
            turn_rec['clean_prompt_ids'] = clean_prompt_ids
            turn_rec['collection_prompt_ids'] = prompt_ids
            if clean_logprobs_reanchored:
                turn_rec['clean_logprobs_reanchored'] = True
                turn_rec['collection_sampling_logprobs'] = comp_logprobs
            if reanchor_failed:
                turn_rec['reanchor_failed'] = True
                turn_rec['skip_rl'] = True
        if packed_topk_sample is not None:
            turn_rec['topk_sample_logprobs'] = packed_topk_sample
        req_phase = str(body.get('x_natlang_phase') or '').strip().lower()
        if not req_phase and _is_evolve_architect_system_message(messages):
            req_phase = 'architect'
        if req_phase:
            turn_rec['phase'] = req_phase
        if inject_hindsight:
            turn_rec['privileged_hindsight_injected'] = True
            turn_rec['hindsight_privileged'] = True
            turn_rec['skip_rl'] = True
            turn_rec['student_prompt_ids'] = clean_prompt_ids if clean_prompt_ids else prompt_ids
        turn_rec.update(_executor_tags(body))
        decision_meta = extract_decision_turn_metadata(recorded_messages, tools, assistant_msg, scored=False)
        if decision_meta is not None:
            turn_rec['decision'] = decision_meta
        if self.record_captures:
            with self._lock:
                self._captures.setdefault(episode_key, []).append(turn_rec)

        response: dict[str, Any] = {
            'id': f'chatcmpl-tinker-{uuid.uuid4().hex[:12]}',
            'object': 'chat.completion',
            'created': int(time.time()),
            'model': model_label,
            'choices': [
                {
                    'index': 0,
                    'message': assistant_msg,
                    'finish_reason': finish_reason,
                }
            ],
            'usage': {
                'prompt_tokens': len(prompt_ids),
                'completion_tokens': len(comp_tokens),
                'total_tokens': len(prompt_ids) + len(comp_tokens),
            },
        }
        if body.get('exact_ids') or body.get('x_natlang_rl_capture'):
            capture_payload: dict[str, Any] = {
                'schema': 'natlang.tinker-rl-capture/v1',
                'model': model_label,
                'prompt': [{'kind': 'tokens', 'token_ids': eff_prompt_ids}],
                'prompt_ids': eff_prompt_ids,
                'completion_ids': comp_tokens,
                'sampling_logprobs': eff_comp_logprobs,
                'samples': [
                    {'token_id': int(tok), 'logprob': float(lp)}
                    for tok, lp in zip(comp_tokens, eff_comp_logprobs)
                ],
            }
            if cond_tag is not None:
                capture_payload['control_tag'] = cond_tag
                capture_payload['effort_level'] = cond_effort
                capture_payload['delegation_mode'] = cond_deleg
            if steering_injected and clean_prompt_ids:
                capture_payload['collection_steering_stripped'] = bool(clean_logprobs_reanchored or not needs_reanchor)
                capture_payload['clean_prompt_ids'] = clean_prompt_ids
                if clean_logprobs_reanchored:
                    capture_payload['clean_logprobs_reanchored'] = True
                if reanchor_failed:
                    capture_payload['reanchor_failed'] = True
                    capture_payload['skip_rl'] = True
            if inject_hindsight:
                capture_payload['privileged_hindsight_injected'] = True
                capture_payload['hindsight_privileged'] = True
                capture_payload['skip_rl'] = True
                capture_payload['student_prompt_ids'] = turn_rec['student_prompt_ids']
            if packed_topk_sample is not None:
                capture_payload['topk_sample_logprobs'] = packed_topk_sample
            response['x_natlang_rl_capture'] = capture_payload
        return response

    def _proxy_native_state_request(
        self,
        method: str,
        target_path: str,
        req_headers: Mapping[str, str],
        body: bytes | None = None,
    ) -> tuple[int, str, bytes]:
        if not self.native_state_endpoint:
            err = json.dumps({
                'error': {
                    'code': 'neuralese-unsupported-backend',
                    'message': 'No local native-state backend configured on TinkerSamplingProxy',
                },
            }).encode('utf-8')
            return 503, 'application/json', err

        url = self.native_state_endpoint + target_path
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
                return status, ctype, resp.read()
        except urllib.error.HTTPError as exc:
            ctype = (exc.headers.get('Content-Type') if exc.headers else None) or 'application/json'
            try:
                payload = exc.read()
            except Exception:
                payload = json.dumps({'error': {'message': str(exc)}}).encode('utf-8')
            return int(exc.code), ctype, payload
        except TimeoutError as exc:
            err = json.dumps({'error': {'message': f'{type(exc).__name__}: {exc}', 'type': 'proxy_timeout'}}).encode('utf-8')
            return 504, 'application/json', err
        except Exception as exc:
            err = json.dumps({'error': {'message': f'{type(exc).__name__}: {exc}', 'type': 'proxy_bad_gateway'}}).encode('utf-8')
            return 502, 'application/json', err

    def start(self, *, host: str = '127.0.0.1', port: int = 0) -> int:
        proxy = self

        class _Handler(BaseHTTPRequestHandler):
            def log_message(self, fmt: str, *args: Any) -> None:
                return

            def _send_raw(self, status: int, content_type: str, payload: bytes) -> None:
                try:
                    self.send_response(int(status))
                    self.send_header('Content-Type', content_type)
                    self.send_header('Content-Length', str(len(payload)))
                    self.end_headers()
                    self.wfile.write(payload)
                except (BrokenPipeError, ConnectionResetError):
                    return

            def do_GET(self) -> None:  # noqa: N802
                try:
                    path_only = self.path.split('?')[0].rstrip('/') or '/'
                    ep_stripped = path_only
                    if ep_stripped.startswith('/ep/'):
                        ep_parts = ep_stripped.split('/', 3)
                        if len(ep_parts) == 4:
                            ep_stripped = '/' + ep_parts[3]
                    if ep_stripped in ('/health', '/v1/health'):
                        _, label = proxy.get_sampling_client()
                        payload = json.dumps({'status': 'ok', 'model': label, 'context_length': proxy.max_prompt_tokens}).encode('utf-8')
                        self._send_raw(200, 'application/json', payload)
                        return
                    if ep_stripped in ('/v1/models', '/models'):
                        _, label = proxy.get_sampling_client()
                        payload = json.dumps({
                            'object': 'list',
                            'data': [{
                                'id': label,
                                'object': 'model',
                                'max_model_len': proxy.max_prompt_tokens,
                                'context_length': proxy.max_prompt_tokens,
                            }],
                        }).encode('utf-8')
                        self._send_raw(200, 'application/json', payload)
                        return
                    fwd = _resolve_native_state_forward_path(self.path)
                    if fwd is None:
                        self._send_raw(404, 'application/json', json.dumps({'error': {'message': f'Not found: {self.path}'}}).encode('utf-8'))
                        return
                    status, ctype, payload = proxy._proxy_native_state_request('GET', fwd, self.headers, None)
                    self._send_raw(status, ctype, payload)
                except (BrokenPipeError, ConnectionResetError):
                    return
                except _ProxyHttpError as exc:
                    err = json.dumps(exc.payload, ensure_ascii=False).encode('utf-8')
                    self._send_raw(exc.status, 'application/json', err)
                except TimeoutError as exc:
                    err = json.dumps({'error': {'message': f'{type(exc).__name__}: {exc}', 'type': 'proxy_timeout'}}).encode('utf-8')
                    self._send_raw(504, 'application/json', err)
                except Exception as exc:
                    err = json.dumps({'error': {'message': f'{type(exc).__name__}: {exc}', 'type': 'proxy_error'}}).encode('utf-8')
                    self._send_raw(500, 'application/json', err)

            def do_PUT(self) -> None:  # noqa: N802
                try:
                    length = int(self.headers.get('Content-Length') or '0')
                    raw = self.rfile.read(length) if length > 0 else b''
                    fwd = _resolve_native_state_forward_path(self.path)
                    if fwd is None:
                        self._send_raw(404, 'application/json', json.dumps({'error': {'message': f'Not found: {self.path}'}}).encode('utf-8'))
                        return
                    status, ctype, payload = proxy._proxy_native_state_request('PUT', fwd, self.headers, raw)
                    self._send_raw(status, ctype, payload)
                except (BrokenPipeError, ConnectionResetError):
                    return
                except _ProxyHttpError as exc:
                    err = json.dumps(exc.payload, ensure_ascii=False).encode('utf-8')
                    self._send_raw(exc.status, 'application/json', err)
                except TimeoutError as exc:
                    err = json.dumps({'error': {'message': f'{type(exc).__name__}: {exc}', 'type': 'proxy_timeout'}}).encode('utf-8')
                    self._send_raw(504, 'application/json', err)
                except Exception as exc:
                    err = json.dumps({'error': {'message': f'{type(exc).__name__}: {exc}', 'type': 'proxy_error'}}).encode('utf-8')
                    self._send_raw(500, 'application/json', err)

            def do_POST(self) -> None:  # noqa: N802
                try:
                    length = int(self.headers.get('Content-Length') or '0')
                    raw = self.rfile.read(length) if length > 0 else b''
                    fwd = _resolve_native_state_forward_path(self.path)
                    if fwd is not None:
                        status, ctype, payload = proxy._proxy_native_state_request('POST', fwd, self.headers, raw)
                        self._send_raw(status, ctype, payload)
                        return
                    body = json.loads(raw.decode('utf-8'))
                    # Path: /ep/<episode_key>/v1/chat/completions or /ep/<episode_key>/case/<case_id>/v1/chat/completions
                    path_only = self.path.split('?')[0].rstrip('/')
                    parts = [p for p in path_only.split('/') if p]
                    if len(parts) >= 2 and parts[0] == 'ep':
                        ep_key = parts[1]
                        if len(parts) >= 4 and parts[2] == 'case':
                            body.setdefault('executor_case_id', parts[3])
                            body.setdefault('invocation_role', 'child')
                    else:
                        ep_key = 'default'
                    hdr_case = self.headers.get('X-Natlang-Case-Id')
                    hdr_split = self.headers.get('X-Natlang-Split')
                    if hdr_case:
                        body.setdefault('executor_case_id', str(hdr_case).strip())
                        body.setdefault('invocation_role', 'child')
                    if hdr_split:
                        body.setdefault('executor_split', str(hdr_split).strip())
                    if path_only.endswith('/natlang/score') or path_only.endswith('/neuralese/decide_many') or (
                        'items' in body and 'messages' not in body
                    ):
                        resp = proxy._handle_natlang_score(ep_key, body)
                    else:
                        resp = proxy._handle_chat_completion(ep_key, body)
                    payload = json.dumps(resp, ensure_ascii=False).encode('utf-8')
                    self._send_raw(200, 'application/json', payload)
                except (BrokenPipeError, ConnectionResetError):
                    return
                except _ProxyHttpError as exc:
                    err = json.dumps(exc.payload, ensure_ascii=False).encode('utf-8')
                    self._send_raw(exc.status, 'application/json', err)
                except TimeoutError as exc:
                    err = json.dumps({'error': {'message': f'{type(exc).__name__}: {exc}', 'type': 'proxy_timeout'}}).encode('utf-8')
                    self._send_raw(504, 'application/json', err)
                except Exception as exc:
                    err = json.dumps({'error': {'message': f'{type(exc).__name__}: {exc}', 'type': 'proxy_error'}}).encode('utf-8')
                    self._send_raw(500, 'application/json', err)

        self._server = ThreadingHTTPServer((str(host), int(port)), _Handler)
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

    def episode_url(self, episode_key: str) -> str:
        return f'http://127.0.0.1:{self.port}/ep/{episode_key}/v1/chat/completions'

    def episode_server_root(self, episode_key: str) -> str:
        return f'http://127.0.0.1:{self.port}/ep/{episode_key}'


# --------------------------------------------------------------------------- Task Loading & Rubric Mix Scheduler


def _row_or_nested_is_held(row: Mapping[str, Any], excluded: frozenset[str]) -> bool:
    """Fail-closed held exclusion check covering both the task row and nested confirmation/support/query cases."""
    if row_is_held(row, excluded):
        return True
    if not excluded:
        return False
    sem = row.get('semantics') if isinstance(row.get('semantics'), Mapping) else {}
    for container in (row, sem):
        for list_key in ('confirmation_cases', 'student_train_cases', 'dev_cases', 'consumer_cases', 'support_worlds', 'query_worlds'):
            items = container.get(list_key)
            if isinstance(items, Sequence) and not isinstance(items, (str, bytes)):
                for item in items:
                    if isinstance(item, Mapping) and row_is_held(item, excluded, check_split=False):
                        return True
    return False


def load_extra_rubric_tasks(
    paths: Sequence[str | os.PathLike[str]] | None,
    *,
    excluded: frozenset[str],
    rubric_kind: str,
    seed: int = 42,
) -> list[dict[str, Any]]:
    """Load optional rubric-specific JSONL/ZST task rows with fail-closed held-v3 exclusion."""
    if not paths:
        return []
    rows: list[dict[str, Any]] = []
    for raw in iter_jsonl_rows(paths):
        if _row_or_nested_is_held(raw, excluded):
            continue
        split_val = raw.get('split')
        if split_val is not None and str(split_val).strip().lower() not in ('', 'train'):
            continue
        item = dict(raw)
        item.setdefault('rubric_kind', rubric_kind)
        if not item.get('id'):
            item['id'] = str(item.get('task_id') or f'{rubric_kind}:{len(rows)}')
        rows.append(item)
    random.Random(int(seed)).shuffle(rows)
    return rows


def load_rl_task_queue(
    *,
    student_rates_path: str | None = None,
    held_manifest: str | None = None,
    seed: int = 42,
    pool: Sequence[str] | None = None,
    prioritize_hard: bool = True,
) -> tuple[list[dict[str, Any]], frozenset[str]]:
    """Load real Natlang ``grpo-pool`` tasks (fail-closed held-v3 excluded), prioritizing hard/in-band tasks."""
    import grpo as grpo_mod

    excluded = load_held_exclusions(held_manifest, allow_unverified=False)
    args_stub = SimpleNamespace(
        pool=list(pool) if pool else grpo_mod.default_pools(),
        held_manifest=held_manifest or grpo_mod.default_held(),
        exclude_manifest=[],
        exclude_ids=[],
        no_default_errata=False,
        task_ids=None,
        exclude_family_regex=None,
        errata=None,
        include_unqualified=False,
        seed=int(seed),
        explore_order='family',
    )
    loaded_tasks, _excluded_count = grpo_mod.load_tasks(args_stub)
    tasks = [
        r for r in loaded_tasks
        if not _row_or_nested_is_held(r, excluded)
        and (r.get('split') is None or str(r.get('split')).strip().lower() in ('', 'train'))
    ]
    rates: dict[str, Any] = {}
    if student_rates_path and Path(student_rates_path).is_file():
        rates = json.loads(Path(student_rates_path).read_text(encoding='utf-8'))

    rng = random.Random(int(seed))
    rng.shuffle(tasks)
    if prioritize_hard and rates:
        def _tier(row: Mapping[str, Any]) -> int:
            r = rates.get(row.get('id'))
            if not r or not r.get('scored'):
                return 2  # unmeasured
            p = float(r.get('successes', 0)) / float(r['scored'])
            if 0.0 < p < 0.9:
                return 0  # student pass band (highest immediate spread!)
            if p == 0.0:
                return 1  # LFM3 0% hard tasks (Inkling pass band!)
            return 3  # already solved >= 90% by LFM3
        tasks.sort(key=_tier)
    return tasks, excluded


def _evolve_row_is_held(row: Mapping[str, Any], excluded: frozenset[str]) -> bool:
    """Fail-closed held exclusion check for ``evolve_swe`` task specs across all ID/group/family keys."""
    if not excluded:
        return False
    if _row_or_nested_is_held(row, excluded):
        return True
    for key in ('id', 'task_id', 'taskId', 'case_id', 'sourceGroup', 'source_group', 'taskFamily', 'task_family', 'family'):
        val = row.get(key)
        if val is not None and str(val) in excluded:
            return True
    for list_key in ('source_groups', 'sourceGroups', 'source_ids', 'sourceIds', 'taskIds', 'task_ids'):
        vals = row.get(list_key)
        if isinstance(vals, (list, tuple, set)) and any(str(v) in excluded for v in vals if v):
            return True
    return False


def load_evolve_held_exclusions(
    *,
    base_excluded: frozenset[str] = frozenset(),
    held_manifest: str | os.PathLike[str] | None = None,
    extra_exclusions_path: str | os.PathLike[str] | None = None,
    include_repo_held_manifests: bool = True,
) -> frozenset[str]:
    """Fail-closed union of held-v2/v3/v4 manifests, source-split reservations, and domain exclusions.json."""
    scripts_dir = str(REPO / 'scripts')
    if scripts_dir not in sys.path:
        sys.path.insert(0, scripts_dir)
    import convert_evolve_streams as ces
    import ingest_evolve_tasks as iet

    merged: set[str] = set(str(x) for x in base_excluded if x)
    if held_manifest is not None:
        m_ids, _ = iet.load_held_exclusions([str(held_manifest)])
        merged.update(m_ids)
    if include_repo_held_manifests:
        repo_ids, _ = iet.load_held_exclusions(None)
        merged.update(repo_ids)
    if extra_exclusions_path is not None:
        merged.update(ces._load_extra_exclusions(Path(extra_exclusions_path)))
    return frozenset(merged)


def _iter_evolve_task_records(paths: Sequence[str | os.PathLike[str]]) -> list[tuple[Path, dict[str, Any]]]:
    """Read ``DomainTaskSpec`` rows from ``tasks.json`` arrays/objects or ``cases.jsonl``/``.jsonl.zst`` files."""
    out: list[tuple[Path, dict[str, Any]]] = []
    for raw_path in paths:
        path = Path(raw_path)
        if not path.is_file():
            raise FileNotFoundError(f'Evolve tasks file not found: {path}')
        if path.suffix.lower() == '.json':
            parsed = json.loads(path.read_text(encoding='utf-8'))
            if isinstance(parsed, list):
                for item in parsed:
                    if isinstance(item, Mapping):
                        out.append((path, dict(item)))
            elif isinstance(parsed, Mapping):
                tasks_list = parsed.get('tasks')
                if isinstance(tasks_list, list):
                    for item in tasks_list:
                        if isinstance(item, Mapping):
                            out.append((path, dict(item)))
                else:
                    out.append((path, dict(parsed)))
            else:
                raise ValueError(f'Expected JSON list or object in {path}, got {type(parsed).__name__}')
        else:
            for item in iter_jsonl_rows([path]):
                if isinstance(item, Mapping):
                    out.append((path, dict(item)))
    return out


def _resolve_evolve_path_field(raw_val: Any, base_dir: Path) -> str | None:
    if not isinstance(raw_val, str) or not raw_val.strip():
        return None
    p = Path(raw_val.strip())
    if p.is_absolute():
        return str(p)
    cand = (base_dir / p).resolve()
    if cand.exists():
        return str(cand)
    return str((REPO / p).resolve())


def load_evolve_tasks(
    paths: Sequence[str | os.PathLike[str]] | None,
    *,
    excluded: frozenset[str],
    extra_exclusions_path: str | os.PathLike[str] | None = None,
    domain: str = DEFAULT_EVOLVE_DOMAIN,
    image: str = DEFAULT_EVOLVE_IMAGE,
    seed: int = 42,
    audit_verifiers: bool = True,
    audit_run_subprocess: bool = False,
    audit_receipt_out: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Load ``evolve_swe`` tasks from ``tasks.json`` / ``cases.jsonl`` with fail-closed held-v2/v3/v4 filtering
    and optional 3-check verifier admission auditing (default-on, opt-out via ``audit_verifiers=False``)."""
    if not paths:
        return []
    import convert_evolve_streams as ces

    eff_excluded = set(str(x) for x in excluded if x)
    if extra_exclusions_path is not None:
        eff_excluded.update(ces._load_extra_exclusions(Path(extra_exclusions_path)))
    eff_excluded_frozen = frozenset(eff_excluded)
    default_domain_name = Path(str(domain)).name or 'software-engineering'

    rows: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    for src_path, raw in _iter_evolve_task_records(paths):
        # Fail-closed split check: any explicitly non-train split (holdout, sanity, test, eval, val, etc.) is dropped.
        split_val = raw.get('split')
        if split_val is not None and str(split_val).strip().lower() != 'train':
            continue
        if _evolve_row_is_held(raw, eff_excluded_frozen):
            continue
        tid = str(raw.get('id') or raw.get('taskId') or raw.get('task_id') or '').strip()
        if not tid:
            tid = f'evolve_swe:{len(rows)}'
        if tid in seen_ids:
            continue
        seen_ids.add(tid)

        src_group = str(raw.get('sourceGroup') or raw.get('source_group') or tid)
        task_family = str(raw.get('taskFamily') or raw.get('task_family') or raw.get('family') or 'evolve_swe')
        spec: dict[str, Any] = {
            k: v
            for k, v in raw.items()
            if k not in ('rubric_kind', 'rubric_family', 'evolve_spec', 'source_groups')
        }
        spec['id'] = tid
        spec['domain'] = str(raw.get('domain') or default_domain_name)
        spec['taskFamily'] = task_family
        spec['sourceGroup'] = src_group
        spec['split'] = 'train'
        spec.setdefault('sandbox', 'docker')
        spec.setdefault('dockerImage', str(image))
        src_dir = _resolve_evolve_path_field(spec.get('sourceDir'), src_path.parent)
        if src_dir is not None:
            spec['sourceDir'] = src_dir
        ver_dir = _resolve_evolve_path_field(spec.get('verifierDir'), src_path.parent)
        if ver_dir is not None:
            spec['verifierDir'] = ver_dir

        sg_list = sorted({
            str(g)
            for g in (
                *(raw.get('source_groups') or ()),
                *(raw.get('sourceGroups') or ()),
                src_group,
                tid,
            )
            if g
        })
        item = {
            **spec,
            'id': tid,
            'rubric_kind': 'evolve_swe',
            'family': task_family,
            'source_groups': sg_list,
            'evolve_spec': spec,
        }
        rows.append(item)

    if audit_verifiers and rows:
        import audit_task_verifiers as atv

        rows, receipt = atv.filter_admitted_tasks(
            rows,
            excluded=eff_excluded_frozen,
            require_train_split=True,
            require_verifier=True,
            run_subprocess_verifiers=bool(audit_run_subprocess),
        )
        if audit_receipt_out is not None:
            audit_receipt_out.clear()
            audit_receipt_out.update(receipt)

    random.Random(int(seed)).shuffle(rows)
    return rows


def load_game_arena_holdout_exclusions(
    holdout_path: str | os.PathLike[str] | None = None,
    *,
    domain_dir: str | os.PathLike[str] = DEFAULT_GAME_ARENA_DOMAIN,
    require_holdout_file: bool = True,
) -> frozenset[str]:
    """Fail-closed loader for ``domains/game-arenas/tasks/holdout.json`` + domain ``exclusions.json``.

    Returns every holdout task ``id``, ``worldId``, ``game-arena:<worldId>``, and ``sourceGroup`` so
    holdout worlds can NEVER enter RL training or procedural world mutation.
    """
    dom = Path(domain_dir)
    if not dom.is_absolute():
        dom = (REPO / dom).resolve()
    hp = Path(holdout_path) if holdout_path is not None else (dom / 'tasks' / 'holdout.json')
    if not hp.is_absolute():
        hp = (REPO / hp).resolve()
    if require_holdout_file and not hp.is_file():
        raise FileNotFoundError(
            f'Fail-closed game-arena holdout file missing: {hp}. '
            'Run applications/selfplay-arenas/core/build-tasks.mjs or pass --game-arena-holdout.'
        )

    out: set[str] = set()
    if hp.is_file():
        raw_list = json.loads(hp.read_text(encoding='utf-8'))
        if not isinstance(raw_list, list) or not raw_list:
            raise ValueError(f'Fail-closed game-arena holdout file {hp} must be a non-empty JSON list.')
        for row in raw_list:
            if not isinstance(row, Mapping):
                continue
            tid = str(row.get('id') or '').strip()
            sg = str(row.get('sourceGroup') or row.get('source_group') or '').strip()
            meta = row.get('metadata') if isinstance(row.get('metadata'), Mapping) else {}
            wid = str(meta.get('worldId') or row.get('worldId') or '').strip()
            for tok in (tid, sg, wid, f'game-arena:{wid}' if wid else ''):
                if tok:
                    out.add(tok)
    dom_excl = dom / '.natlang' / 'exclusions.json'
    if dom_excl.is_file():
        import convert_evolve_streams as ces

        out.update(ces._load_extra_exclusions(dom_excl))
    return frozenset(out)


def generate_mutated_game_arena_tasks(
    out_dir: str | os.PathLike[str],
    *,
    count: int = 15,
    epoch: int = 0,
    seed: int = 42,
    excluded: frozenset[str] = frozenset(),
    holdout_families: Sequence[str] = (),
    worker_mode: str = 'sim',
    intensity: str = 'medium',
    node_bin: str | None = None,
) -> list[dict[str, Any]]:
    """Synthesize fresh unseen mutated worlds across engine families via ``world-generator.mjs``.

    Strictly excludes any base world whose ``id``, ``game-arena:<id>``, or ``<family>:<id>`` is in
    ``excluded`` (e.g. ``holdout.json``), any engine in ``holdout_families``, or any non-``train``
    world, and materializes self-contained workspaces with ``types.d.ts`` and ``API_REFERENCE.md``.
    """
    n_req = max(0, int(count))
    if n_req <= 0:
        return []
    import tinker_game_selfplay as tgs

    node = str(node_bin or tgs.find_dev_node_bin())
    target_dir = Path(out_dir).resolve() / f'epoch-{int(epoch):04d}'
    target_dir.mkdir(parents=True, exist_ok=True)
    held_fams = {str(f).strip() for f in (holdout_families or ()) if str(f).strip()}
    excl_file = target_dir / '_exclusions.json'
    excl_file.write_text(json.dumps({'excluded': sorted(excluded), 'holdoutFamilies': sorted(held_fams)}), encoding='utf-8')
    verify_script = str((REPO / 'applications' / 'selfplay-arenas' / 'core' / 'verify-match.mjs').resolve())
    js_code = r"""
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ENGINE_FAMILIES } from './applications/selfplay-arenas/core/registry.mjs';
import { generateNovelBatch, renderApiReferenceMarkdown, renderEngineContractDts } from './applications/selfplay-arenas/core/world-generator.mjs';

const outDir = resolve(process.argv[1]);
const count = Number(process.argv[2] || 15);
const seed = Number(process.argv[3] || 42);
const intensity = process.argv[4] || 'medium';
const workerMode = process.argv[5] || 'sim';
const verifyScript = resolve(process.argv[6]);
const exclPayload = JSON.parse(readFileSync(process.argv[7], 'utf8') || '{}');
const excluded = new Set(Array.isArray(exclPayload) ? exclPayload : (exclPayload.excluded || []));
const holdoutFamilies = new Set(Array.isArray(exclPayload) ? [] : (exclPayload.holdoutFamilies || []));

const filteredEngines = ENGINE_FAMILIES.filter((engine) => !holdoutFamilies.has(engine.FAMILY_ID)).map((engine) => ({
  ...engine,
  WORLDS: (engine.WORLDS || []).filter((world) => {
    if ((world.split || 'train') !== 'train') return false;
    if (excluded.has(world.id) || excluded.has(`game-arena:${world.id}`) || excluded.has(`${engine.FAMILY_ID}:${world.id}`)) return false;
    return true;
  }),
})).filter((e) => e.WORLDS.length > 0);
if (!filteredEngines.length) {
  process.stdout.write(JSON.stringify([]));
  process.exit(0);
}
const batch = generateNovelBatch(
  filteredEngines,
  count,
  seed,
  { intensities: [intensity] },
);
const FAMILY_PACKAGES = {
  'grand-strategy-hex': ['spatial-grand-strategy', 'swarm-delegation'],
  'guild-markets': ['market-and-colony-economy', 'swarm-delegation'],
  'fleet-armada': ['spatial-grand-strategy', 'swarm-delegation'],
  'colony-frontier': ['market-and-colony-economy', 'swarm-delegation'],
  'syndicate-espionage': ['stealth-and-info-warfare', 'swarm-delegation'],
  'dungeon-lords': ['asymmetric-coalition-politics', 'swarm-delegation'],
  'ecological-dominion': ['market-and-colony-economy', 'swarm-delegation'],
  'maritime-archipelago': ['spatial-grand-strategy', 'swarm-delegation'],
  'cyber-grid-wars': ['stealth-and-info-warfare', 'swarm-delegation'],
  'civic-chronicle': ['asymmetric-coalition-politics', 'swarm-delegation'],
  'rail-barons': ['market-and-colony-economy', 'swarm-delegation'],
  'arcane-conclave': ['asymmetric-coalition-politics', 'swarm-delegation'],
  'orbital-megastructure': ['spatial-grand-strategy', 'swarm-delegation'],
  'nomad-steppe': ['spatial-grand-strategy', 'swarm-delegation'],
  'bio-lab-crisis': ['asymmetric-coalition-politics', 'swarm-delegation'],
  'causal-alchemy-lab': ['scientific-causal-discovery', 'swarm-delegation'],
  'forensic-syndicate': ['formal-deduction-and-consensus', 'swarm-delegation'],
  'oracle-exchange': ['mechanism-design-and-negotiation', 'swarm-delegation'],
  'byzantine-mesh': ['formal-deduction-and-consensus', 'swarm-delegation'],
  'treaty-tribunal': ['mechanism-design-and-negotiation', 'swarm-delegation'],
  'tactical-board-gauntlet': ['algorithmic-search-and-optimization', 'swarm-delegation'],
  'foundry-scheduler': ['algorithmic-search-and-optimization', 'swarm-delegation'],
  'bug-bounty-duel': ['formal-deduction-and-consensus', 'swarm-delegation'],
  'drone-swarm-control': ['algorithmic-search-and-optimization', 'swarm-delegation'],
  'spectrum-auction-house': ['mechanism-design-and-negotiation', 'swarm-delegation'],
  'kepler-observatory': ['scientific-causal-discovery', 'swarm-delegation'],
};
const specs = [];
for (const entry of batch) {
  const { family, engine, world, baseWorldId } = entry;
  const targetFaction = world.factions[0];
  const wsDir = join(outDir, 'workspaces', world.id);
  const worldFile = join(outDir, 'worlds', `${world.id}.json`);
  mkdirSync(wsDir, { recursive: true });
  mkdirSync(join(outDir, 'worlds'), { recursive: true });
  writeFileSync(worldFile, JSON.stringify({ family, world }, null, 2) + '\n', 'utf8');
  const weakBase = engine.baselineCodebase(world, targetFaction.id, 'weak_baseline');
  const brief = [
    `# ${world.title} (${world.id})`,
    '',
    `- **Engine Family**: ${engine.FAMILY_META.title} (\`${family}\` · ${engine.FAMILY_META.genre})`,
    `- **Your Faction**: **${targetFaction.name}** (\`${targetFaction.id}\`) — *${targetFaction.personality}*`,
    `- **Objective**: ${world.objective}`,
    `- **Match Length**: ${world.maxTicks} ticks`,
    `- **Specialist Worker Roles**: ${(engine.FAMILY_META.roles || []).join(', ')}`,
    '',
    '## World Lore',
    world.story,
    '',
    '## Your Task',
    'Edit `doctrine.ts` and `worker_directives.json` so your faction beats `weak_baseline` and outperforms rivals while delegating via `await ctx.delegate(...)`.',
    '',
    'Verify anytime by running:',
    '```sh',
    `node ${verifyScript} --world ${world.id} --world-file ${worldFile} --workspace . --worker ${workerMode}`,
    '```',
  ].join('\n');
  writeFileSync(join(wsDir, 'BRIEF.md'), brief + '\n', 'utf8');
  writeFileSync(join(wsDir, 'API_REFERENCE.md'), renderApiReferenceMarkdown(engine, world).trim() + '\n', 'utf8');
  writeFileSync(join(wsDir, 'types.d.ts'), renderEngineContractDts(engine, world).trim() + '\n', 'utf8');
  writeFileSync(join(wsDir, 'doctrine.ts'), weakBase.doctrine.trim() + '\n', 'utf8');
  writeFileSync(join(wsDir, 'worker_directives.json'), JSON.stringify(weakBase.directives || {}, null, 2) + '\n', 'utf8');
  writeFileSync(join(wsDir, 'strategy.md'), (weakBase.strategy || `# Strategy for ${world.title}\n`) + '\n', 'utf8');
  specs.push({
    id: `game-arena:${world.id}`,
    domain: 'game-arenas',
    taskFamily: family,
    sourceGroup: `${family}:${world.id}`,
    split: 'train',
    sourceDir: wsDir,
    packages: FAMILY_PACKAGES[family] || ['swarm-delegation'],
    tags: [family, 'multi-agent', 'self-play', 'weak-model-delegation', 'mutated'],
    capabilities: ['diagnose-match-replay', 'evolve-faction-doctrine', 'direct-weak-worker-swarm', 'verify-doctrine-in-match'],
    sandbox: 'git',
    verifierCommand: ['node', verifyScript, '--world', world.id, '--world-file', worldFile, '--workspace', '.', '--worker', workerMode],
    prompt: `You are the Commander Architect for ${targetFaction.name} in "${world.title}" (${engine.FAMILY_META.title}). Read BRIEF.md, doctrine.ts, and worker_directives.json. Run the match verifier to diagnose why the current weak baseline loses, then upgrade doctrine.ts and author sharp, concise worker_directives.json rubrics (<360 chars per role) so weaker worker specialists collaborate effectively to win the game objective: ${world.objective}. Re-run the verifier until ok=true.`,
    metadata: {
      worldId: world.id,
      baseWorldId,
      worldFile,
      mutated: true,
      title: world.title,
      family,
      factionId: targetFaction.id,
      factionCount: world.factions.length,
      maxTicks: world.maxTicks,
    },
  });
}
process.stdout.write(JSON.stringify(specs));
"""
    proc = subprocess.run(
        [node, '--input-type=module', '-e', js_code, str(target_dir), str(n_req), str(int(seed) + int(epoch) * 997), str(intensity), str(worker_mode), verify_script, str(excl_file)],
        cwd=str(REPO),
        capture_output=True,
        text=True,
        timeout=60,
        check=True,
    )
    raw_specs = json.loads(proc.stdout or '[]')
    rows: list[dict[str, Any]] = []
    for raw in raw_specs:
        if not isinstance(raw, Mapping):
            continue
        tid = str(raw['id'])
        sg = str(raw['sourceGroup'])
        meta = raw.get('metadata') if isinstance(raw.get('metadata'), Mapping) else {}
        wid = str(meta.get('worldId') or '')
        bwid = str(meta.get('baseWorldId') or '')
        if any(tok and tok in excluded for tok in (tid, sg, wid, bwid, f'game-arena:{bwid}' if bwid else '')):
            continue
        rows.append({
            **dict(raw),
            'id': tid,
            'rubric_kind': 'evolve_game_arena',
            'family': str(raw.get('taskFamily') or 'game-arenas'),
            'source_groups': sorted({sg, tid, *(x for x in (wid,) if x)}),
            'evolve_spec': dict(raw),
            'collection': 'experimental/game-selfplay-arenas',
        })
    return rows


def generate_composed_game_arena_tasks(
    out_dir: str | os.PathLike[str],
    *,
    count: int = 4,
    epoch: int = 0,
    seed: int = 42,
    excluded: frozenset[str] = frozenset(),
    holdout_recipe_ids: Sequence[str] = (),
    worker_mode: str = 'sim',
    node_bin: str | None = None,
) -> list[dict[str, Any]]:
    """Synthesize fresh, anti-cheese-audited composed game engines via ``mechanic-composer.mjs``.

    Reserves a deterministic 64-recipe holdout set (plus any explicit ``holdout_recipe_ids``)
    so RL training can stream from up to 960 genuinely distinct 5-axis rulesets while keeping
    64 unseen composed rulesets strictly eval-only.
    """
    import tinker_game_selfplay as tgs

    n_engines = max(1, int(count))
    epoch_dir = (Path(out_dir) / f'composed_epoch_{int(epoch):04d}_s{int(seed)}').resolve()
    epoch_dir.mkdir(parents=True, exist_ok=True)
    node_exec = str(node_bin or tgs.find_dev_node_bin())
    verify_script = (REPO / 'applications/selfplay-arenas/core/verify-match.mjs').resolve()
    excl_json = epoch_dir / 'composed_exclusions.json'
    excl_json.write_text(
        json.dumps(
            {
                'excluded': sorted(str(x) for x in excluded if x),
                'holdoutRecipeIds': sorted(str(x) for x in holdout_recipe_ids if x),
            },
            sort_keys=True,
        ),
        encoding='utf-8',
    )
    js_driver = r"""
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { materializeComposedBatch, sampleNovelRecipes } from './applications/selfplay-arenas/core/mechanic-composer.mjs';

const [, outDir, countStr, seedStr, workerMode, verifyScript, exclFile] = process.argv;
const exclPayload = JSON.parse(readFileSync(exclFile, 'utf8'));
const excluded = new Set(exclPayload.excluded || []);
const explicitHoldoutRecipes = new Set(exclPayload.holdoutRecipeIds || []);
// Deterministic 64-recipe eval-only holdout slice out of the 1,024-recipe space.
const reservedHoldout = sampleNovelRecipes({ count: 64, seed: 99991 });
for (const r of reservedHoldout) explicitHoldoutRecipes.add(r.recipeId);
for (const tok of excluded) {
  if (typeof tok === 'string' && tok.includes('|')) explicitHoldoutRecipes.add(tok);
}

const batch = await materializeComposedBatch({
  count: Math.max(1, Number(countStr) || 4),
  seed: Number(seedStr) || 42,
  outDir: resolve(outDir),
  excludeRecipeIds: [...explicitHoldoutRecipes],
  worldsCount: 6,
  maxWorkspacesPerEngine: 1,
});

const tasks = [];
for (const eng of batch.engines) {
  for (const ws of eng.workspaces) {
    const worldJsonPath = join(ws.workspaceDir, 'world.json');
    const world = JSON.parse(readFileSync(worldJsonPath, 'utf8'));
    if (excluded.has(world.id) || excluded.has(`game-arena:${world.id}`) || explicitHoldoutRecipes.has(eng.recipeId)) {
      continue;
    }
    const targetFaction = world.factions[0];
    tasks.push({
      id: `game-arena:${world.id}`,
      domain: 'game-arenas',
      taskFamily: eng.familyId,
      sourceGroup: `game-arena:composed:${eng.recipeId}`,
      split: 'train',
      sandbox: 'git',
      sourceDir: ws.workspaceDir,
      prompt: [
        `Evolve the faction doctrine and subordinate worker directives for the procedurally composed game world "${world.title}" (${world.id}, family=${eng.familyId}).`,
        `Your faction is ${targetFaction.name} (${targetFaction.id}). Objective: ${world.objective}`,
        'Inspect BRIEF.md, types.d.ts, API_REFERENCE.md, doctrine.ts, and worker_directives.json. Upgrade doctrine.ts and worker_directives.json using ctx.state and await ctx.delegate(...), then run the verifier until ok=true with strong positive improvement over baseline.',
      ].join('\n\n'),
      verifierCommand: [
        process.execPath,
        verifyScript,
        '--world-file',
        worldJsonPath,
        '--workspace',
        '.',
        '--faction',
        targetFaction.id,
        '--seeds',
        '11,29',
        '--worker',
        workerMode,
      ],
      metadata: {
        worldId: world.id,
        recipeId: eng.recipeId,
        family: eng.familyId,
        factionId: targetFaction.id,
        composed: true,
        epochSeed: Number(seedStr) || 42,
      },
    });
  }
}
process.stdout.write(JSON.stringify(tasks));
"""
    proc = subprocess.run(
        [
            node_exec,
            '--input-type=module',
            '-e',
            js_driver,
            str(epoch_dir),
            str(n_engines),
            str(int(seed) + int(epoch) * 131),
            str(worker_mode or 'sim'),
            str(verify_script),
            str(excl_json),
        ],
        cwd=str(REPO),
        capture_output=True,
        text=True,
        timeout=180,
    )
    if proc.returncode != 0:
        raise RuntimeError(
            f'Composed game-arena generation failed (rc={proc.returncode}): {(proc.stderr or proc.stdout)[:800]}'
        )
    raw_list = json.loads(proc.stdout or '[]')
    rows: list[dict[str, Any]] = []
    for raw in raw_list:
        meta = raw.get('metadata') if isinstance(raw.get('metadata'), Mapping) else {}
        wid = str(meta.get('worldId') or '').strip()
        rid = str(meta.get('recipeId') or '').strip()
        tid = str(raw.get('id') or '').strip()
        sg = str(raw.get('sourceGroup') or tid).strip()
        if any(tok and tok in excluded for tok in (tid, sg, wid, rid)):
            continue
        rows.append({
            **dict(raw),
            'id': tid,
            'rubric_kind': 'evolve_game_arena',
            'family': str(raw.get('taskFamily') or 'game-arenas'),
            'source_groups': sorted({sg, tid, *(x for x in (wid, rid) if x)}),
            'evolve_spec': dict(raw),
            'collection': 'experimental/game-selfplay-arenas',
        })
    return rows


def load_game_arena_tasks(
    paths: Sequence[str | os.PathLike[str]] | None,
    *,
    excluded: frozenset[str],
    holdout_path: str | os.PathLike[str] | None = None,
    holdout_families: Sequence[str] = (),
    domain: str = DEFAULT_GAME_ARENA_DOMAIN,
    allow_sanity: bool = False,
    seed: int = 42,
    mutate_worlds: bool = False,
    mutated_per_epoch: int = 0,
    mutate_out_dir: str | os.PathLike[str] | None = None,
    compose_engines: bool = False,
    composed_per_epoch: int = 0,
    compose_out_dir: str | os.PathLike[str] | None = None,
    include_generalization: bool = False,
    epoch: int = 0,
    worker_mode: str = 'sim',
    node_bin: str | None = None,
) -> list[dict[str, Any]]:
    """Load ``evolve_game_arena`` world tasks with fail-closed ``holdout.json``, unseen-family, & split isolation."""
    if not paths and not (mutate_worlds and int(mutated_per_epoch) > 0) and not (compose_engines and int(composed_per_epoch) > 0):
        return []
    holdout_excl = load_game_arena_holdout_exclusions(
        holdout_path=holdout_path,
        domain_dir=domain,
        require_holdout_file=True,
    )
    eff_excluded = frozenset(set(str(x) for x in excluded if x) | set(holdout_excl))
    held_fams = {str(f).strip() for f in (holdout_families or ()) if str(f).strip()}
    allowed_splits = {'train', 'sanity'} if bool(allow_sanity) else {'train'}

    rows: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    for src_path, raw in _iter_evolve_task_records(paths or ()):
        split_val = str(raw.get('split') or 'train').strip().lower()
        if split_val not in allowed_splits:
            continue
        meta = raw.get('metadata') if isinstance(raw.get('metadata'), Mapping) else {}
        wid = str(meta.get('worldId') or raw.get('worldId') or '').strip()
        bwid = str(meta.get('baseWorldId') or '').strip()
        tid = str(raw.get('id') or (f'game-arena:{wid}' if wid else '')).strip()
        src_group = str(raw.get('sourceGroup') or raw.get('source_group') or tid).strip()
        check_tokens = {tok for tok in (tid, src_group, wid, bwid, f'game-arena:{wid}' if wid else '', f'game-arena:{bwid}' if bwid else '') if tok}
        raw_for_held_check = ({**raw, 'split': 'train'} if (bool(allow_sanity) and split_val == 'sanity') else raw)
        if check_tokens & eff_excluded or _evolve_row_is_held(raw_for_held_check, eff_excluded):
            continue
        if not tid or tid in seen_ids:
            continue
        seen_ids.add(tid)

        task_family = str(raw.get('taskFamily') or meta.get('family') or 'game-arenas').strip()
        if held_fams and task_family in held_fams:
            continue
        spec: dict[str, Any] = {
            k: v
            for k, v in raw.items()
            if k not in ('rubric_kind', 'rubric_family', 'evolve_spec', 'source_groups')
        }
        spec['id'] = tid
        spec['domain'] = 'game-arenas'
        spec['taskFamily'] = task_family
        spec['sourceGroup'] = src_group
        spec['split'] = 'train'  # normalized after fail-closed split admission
        spec['sandbox'] = 'git'
        src_dir = _resolve_evolve_path_field(spec.get('sourceDir'), src_path.parent)
        if src_dir is not None:
            spec['sourceDir'] = src_dir
        sg_list = sorted({
            str(g)
            for g in (
                *(raw.get('source_groups') or ()),
                *(raw.get('sourceGroups') or ()),
                src_group,
                tid,
                *(x for x in (wid,) if x),
            )
            if g
        })
        rows.append({
            **spec,
            'id': tid,
            'rubric_kind': 'evolve_game_arena',
            'family': task_family,
            'source_groups': sg_list,
            'evolve_spec': spec,
            'original_split': split_val,
            'collection': 'experimental/game-selfplay-arenas',
        })

    if mutate_worlds and int(mutated_per_epoch) > 0 and mutate_out_dir is not None:
        mutated = generate_mutated_game_arena_tasks(
            mutate_out_dir,
            count=int(mutated_per_epoch),
            epoch=int(epoch),
            seed=int(seed) + 17,
            excluded=eff_excluded,
            holdout_families=sorted(held_fams),
            worker_mode=worker_mode,
            node_bin=node_bin,
        )
        for mrow in mutated:
            if mrow['id'] not in seen_ids:
                seen_ids.add(mrow['id'])
                rows.append(mrow)

    if compose_engines and int(composed_per_epoch) > 0 and (compose_out_dir is not None or mutate_out_dir is not None):
        composed = generate_composed_game_arena_tasks(
            compose_out_dir or mutate_out_dir,
            count=int(composed_per_epoch),
            epoch=int(epoch),
            seed=int(seed) + 53,
            excluded=eff_excluded,
            worker_mode=worker_mode,
            node_bin=node_bin,
        )
        for crow in composed:
            if crow['id'] not in seen_ids:
                seen_ids.add(crow['id'])
                rows.append(crow)

    # Optionally mix multi-world generalization_train.json (~25% share) when training on train.json
    # so RL doctrines must generalize across distinct worlds instead of overfitting single-world constants.
    dom_path = Path(domain)
    if not dom_path.is_absolute():
        dom_path = (REPO / dom_path).resolve()
    gen_train_path = dom_path / 'tasks' / 'generalization_train.json'
    if bool(include_generalization) and not bool(allow_sanity) and gen_train_path.is_file() and rows:
        loaded_paths_resolved = {
            (Path(p) if Path(p).is_absolute() else (REPO / p)).resolve()
            for p in (paths or ())
        }
        if gen_train_path.resolve() not in loaded_paths_resolved:
            gen_added = 0
            gen_cap = max(4, len(rows) // 3)
            for src_path, raw in _iter_evolve_task_records([gen_train_path]):
                if gen_added >= gen_cap:
                    break
                split_val = str(raw.get('split') or 'train').strip().lower()
                if split_val != 'train':
                    continue
                meta = dict(raw.get('metadata')) if isinstance(raw.get('metadata'), Mapping) else {}
                wids = meta.get('worldIds') if isinstance(meta.get('worldIds'), list) else []
                wid = str(meta.get('worldId') or raw.get('worldId') or (wids[0] if wids else '')).strip()
                if wid and not meta.get('worldId'):
                    meta['worldId'] = wid
                tid = str(raw.get('id') or '').strip()
                src_group = str(raw.get('sourceGroup') or raw.get('source_group') or tid).strip()
                task_family = str(raw.get('taskFamily') or meta.get('family') or 'game-arenas').strip()
                if held_fams and task_family in held_fams:
                    continue
                check_tokens = {tok for tok in (tid, src_group, wid, f'game-arena:{wid}' if wid else '') if tok}
                if not tid or tid in seen_ids or (check_tokens & eff_excluded) or _evolve_row_is_held(raw, eff_excluded):
                    continue
                seen_ids.add(tid)
                spec = {
                    k: v
                    for k, v in raw.items()
                    if k not in ('rubric_kind', 'rubric_family', 'evolve_spec', 'source_groups')
                }
                spec['id'] = tid
                spec['domain'] = 'game-arenas'
                spec['taskFamily'] = task_family
                spec['sourceGroup'] = src_group
                spec['split'] = 'train'
                spec['sandbox'] = 'git'
                spec['metadata'] = meta
                src_dir = _resolve_evolve_path_field(spec.get('sourceDir'), src_path.parent)
                if src_dir is not None:
                    spec['sourceDir'] = src_dir
                rows.append({
                    **spec,
                    'id': tid,
                    'rubric_kind': 'evolve_game_arena',
                    'family': task_family,
                    'source_groups': sorted({src_group, tid, *(x for x in (wid,) if x)}),
                    'evolve_spec': spec,
                    'original_split': 'train',
                    'collection': 'experimental/game-selfplay-arenas',
                })
                gen_added += 1

    random.Random(int(seed)).shuffle(rows)
    return rows


def _game_arena_hof_family_dir(exp_dir: Path, family: str) -> Path:
    safe_fam = re.sub(r'[^a-zA-Z0-9._-]+', '_', str(family or 'general')).strip('_') or 'general'
    return Path(exp_dir) / 'hall_of_fame' / safe_fam


def _record_game_arena_hof_champion(
    exp_dir: Path,
    family: str,
    capture_dir: Path,
    *,
    reward: float,
    world_id: str,
    max_champions: int = 8,
) -> Path | None:
    """Persist a verified passing game-arena champion into the family Hall-of-Fame pool for --opponent-pool."""
    doc_path = Path(capture_dir) / 'doctrine.ts'
    if not doc_path.is_file():
        return None
    wd_path = Path(capture_dir) / 'worker_directives.json'
    h = hashlib.sha256()
    h.update(doc_path.read_bytes())
    if wd_path.is_file():
        h.update(b'\n---\n')
        h.update(wd_path.read_bytes())
    digest = h.hexdigest()[:12]
    hof_dir = _game_arena_hof_family_dir(exp_dir, family)
    hof_dir.mkdir(parents=True, exist_ok=True)
    champ_dir = hof_dir / f'champ-{digest}'
    champ_dir.mkdir(parents=True, exist_ok=True)
    shutil.copy2(doc_path, champ_dir / 'doctrine.ts')
    if wd_path.is_file():
        shutil.copy2(wd_path, champ_dir / 'worker_directives.json')
    meta_path = champ_dir / 'champion.json'
    prev_reward = -1.0
    if meta_path.is_file():
        try:
            prev_reward = float(json.loads(meta_path.read_text(encoding='utf-8')).get('reward', -1.0))
        except Exception:
            prev_reward = -1.0
    write_json_durable(
        meta_path,
        {
            'id': f'champ-{digest}',
            'family': str(family),
            'world_id': str(world_id),
            'reward': round(max(float(reward), prev_reward), 6),
            'updated_at': datetime.now(timezone.utc).isoformat(),
        },
    )
    # Prune to top-K highest-reward champions so opponent pool stays crisp and fast.
    champs: list[tuple[float, Path]] = []
    for child in sorted(hof_dir.iterdir()):
        if not child.is_dir() or not (child / 'doctrine.ts').is_file():
            continue
        r_val = 0.0
        mp = child / 'champion.json'
        if mp.is_file():
            try:
                r_val = float(json.loads(mp.read_text(encoding='utf-8')).get('reward', 0.0))
            except Exception:
                r_val = 0.0
        champs.append((r_val, child))
    champs.sort(key=lambda pair: (-pair[0], pair[1].name))
    for _r, stale in champs[max(1, int(max_champions)):]:
        shutil.rmtree(stale, ignore_errors=True)
    return champ_dir


def _rewrite_game_arena_verifier_cmd(
    raw_cmd: Any,
    *,
    worker_mode: str = 'sim',
    report_file: Path | None = None,
    capture_dir: Path | None = None,
    opponent_pool_dir: Path | None = None,
    node_bin: str | None = None,
) -> list[str] | Any:
    """Inject ``--worker``, ``--report-file``, ``--capture-dir``, and optional ``--opponent-pool`` into ``verifierCommand``."""
    if isinstance(raw_cmd, str):
        import shlex

        tokens = shlex.split(raw_cmd)
    elif isinstance(raw_cmd, Sequence) and not isinstance(raw_cmd, (bytes, bytearray)):
        tokens = [str(x) for x in raw_cmd]
    else:
        return raw_cmd
    if not tokens:
        return raw_cmd
    if node_bin and tokens[0] == 'node':
        tokens[0] = str(node_bin)

    def _set_flag(flag: str, value: str) -> None:
        if flag in tokens:
            idx = tokens.index(flag)
            if idx + 1 < len(tokens):
                tokens[idx + 1] = value
                return
        tokens.extend([flag, value])

    _set_flag('--worker', str(worker_mode or 'sim'))
    if report_file is not None:
        _set_flag('--report-file', str(report_file))
    if capture_dir is not None:
        _set_flag('--capture-dir', str(capture_dir))
    if opponent_pool_dir is not None and Path(opponent_pool_dir).is_dir():
        has_champs = any(
            (c / 'doctrine.ts').is_file()
            for c in Path(opponent_pool_dir).iterdir()
            if c.is_dir()
        )
        if has_champs:
            _set_flag('--opponent-pool', str(opponent_pool_dir))
    return tokens


def _run_game_arena_peer_elo_tournament(
    *,
    world_id: str,
    family: str,
    world_file: str | None,
    faction_id: str,
    valid_candidates: Sequence[tuple[str, Path]],
    league_state_path: Path,
    worker_mode: str = 'sim',
    seeds: Sequence[int] = (17, 43),
    node_bin: str | None = None,
) -> dict[str, dict[str, float]]:
    """Run paired peer-vs-peer + frozen-anchor matches across valid doctrines in a group and update Elo."""
    if not valid_candidates:
        return {}
    import tinker_game_selfplay as tgs

    node = str(node_bin or tgs.find_dev_node_bin())
    league_state = (
        json.loads(league_state_path.read_text(encoding='utf-8'))
        if league_state_path.is_file()
        else {'schema': tgs.SCHEMA_LEAGUE_STATE, 'competitors': {}, 'matches_played': 0}
    )
    competitors: dict[str, dict[str, Any]] = dict(league_state.get('competitors') or {})

    # Load frozen baseline anchor + valid peer workspaces into a fast multi-faction match script.
    cand_payload = [{'id': cid, 'dir': str(cdir)} for cid, cdir in valid_candidates]
    js_code = r"""
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ENGINE_BY_ID, findWorld } from './applications/selfplay-arenas/core/registry.mjs';
import { composeEngine } from './applications/selfplay-arenas/core/mechanic-composer.mjs';
import { loadFactionWorkspace, runMatch } from './applications/selfplay-arenas/core/harness.mjs';

const cfg = JSON.parse(process.argv[1]);
let found = null;
if (cfg.worldFile) {
  const payload = JSON.parse(readFileSync(resolve(cfg.worldFile), 'utf8'));
  const fam = payload.family || payload.world?.family;
  let engine = ENGINE_BY_ID.get(fam);
  if (!engine && payload.recipe) {
    engine = composeEngine(payload.recipe, { seed: Number(payload.composeSeed || payload.world?.seed || 11) });
  }
  const world = payload.world || payload;
  if (engine && world) found = { engine, world };
} else {
  found = findWorld(cfg.worldId);
}
if (!found) {
  process.stdout.write(JSON.stringify({ matches: [] }));
  process.exit(0);
}
const { engine, world } = found;
const factions = world.factions;
const targetFaction = factions.find((f) => f.id === cfg.factionId) || factions[0];
const targetRole = targetFaction?.side || targetFaction?.role || null;
const compatibleSlots = factions
  .map((f, idx) => ({ f, idx }))
  .filter(({ f }) => !targetRole || (f.side || f.role || null) === targetRole);
const seatSlots = compatibleSlots.length > 0 ? compatibleSlots.map((x) => x.idx) : factions.map((_, i) => i);
const weakBase = engine.baselineCodebase(world, targetFaction.id, 'weak_baseline');
const loaded = cfg.candidates.map((c) => ({
  id: c.id,
  codebase: loadFactionWorkspace(c.dir, weakBase),
}));

const matchStandings = [];
for (const seed of cfg.seeds) {
  // Seat valid evolved candidates only in role-compatible slots (so asymmetric Blue SOC / Overlord
  // doctrines never get slotted into Red APT / Hero Guild seats), filling remaining slots with frozen anchors.
  const nSlots = factions.length;
  const nCompat = seatSlots.length;
  const nCands = loaded.length;
  if (nCompat === 1) {
    // Strictly asymmetric single-seat role (e.g. Overlord vs Hero Guilds): evaluate each candidate
    // symmetrically in that exact seat against identical frozen anchors on the same seed.
    const seatIdx = seatSlots[0];
    for (const cand of loaded) {
      const codebases = {};
      const slotToCompetitor = {};
      for (let s = 0; s < nSlots; s++) {
        const f = factions[s];
        if (s === seatIdx) {
          codebases[f.id] = cand.codebase;
          slotToCompetitor[f.id] = cand.id;
        } else {
          const anchorStyle = f.style || 'balanced';
          codebases[f.id] = engine.baselineCodebase(world, f.id, anchorStyle);
          slotToCompetitor[f.id] = `anchor:${cfg.family}:${anchorStyle}`;
        }
      }
      const res = await runMatch(engine, world, { codebases, seed: Number(seed), workerMode: cfg.workerMode });
      matchStandings.push(
        res.standings.map((row) => ({
          competitor_id: slotToCompetitor[row.factionId] || row.factionId,
          score: Number(row.score || 0),
          rank: Number(row.rank || nSlots),
        })),
      );
    }
  } else {
    const rotCount = Math.max(1, Math.min(nCands, nCompat));
    for (let offset = 0; offset < rotCount; offset++) {
      const codebases = {};
      const slotToCompetitor = {};
      const assigned = new Map();
      for (let k = 0; k < Math.min(nCands, nCompat); k++) {
        assigned.set(seatSlots[k], loaded[(k + offset) % nCands]);
      }
      for (let s = 0; s < nSlots; s++) {
        const f = factions[s];
        const cand = assigned.get(s);
        if (cand) {
          codebases[f.id] = cand.codebase;
          slotToCompetitor[f.id] = cand.id;
        } else {
          const anchorStyle = f.style || 'balanced';
          codebases[f.id] = engine.baselineCodebase(world, f.id, anchorStyle);
          slotToCompetitor[f.id] = `anchor:${cfg.family}:${anchorStyle}`;
        }
      }
      // Use the exact same seed across all seat rotations so map/event randomness cancels symmetrically.
      const res = await runMatch(engine, world, { codebases, seed: Number(seed), workerMode: cfg.workerMode });
      matchStandings.push(
        res.standings.map((row) => ({
          competitor_id: slotToCompetitor[row.factionId] || row.factionId,
          score: Number(row.score || 0),
          rank: Number(row.rank || nSlots),
        })),
      );
    }
  }
}
process.stdout.write(JSON.stringify({ matches: matchStandings }));
"""
    payload = {
        'worldId': world_id,
        'family': family,
        'worldFile': world_file,
        'factionId': faction_id,
        'candidates': cand_payload,
        'seeds': [int(s) for s in seeds],
        'workerMode': str(worker_mode or 'sim'),
    }
    try:
        proc = subprocess.run(
            [node, '--input-type=module', '-e', js_code, json.dumps(payload)],
            cwd=str(REPO),
            capture_output=True,
            text=True,
            timeout=90,
            check=True,
        )
        parsed = json.loads(proc.stdout or '{}')
    except Exception:
        return {
            cid: {'elo_before': float(tgs.DEFAULT_ELO_RATING), 'elo_after': float(tgs.DEFAULT_ELO_RATING), 'elo_delta': 0.0}
            for cid, _ in valid_candidates
        }

    # Initialize policy rating from shared persistent family Elo so every sample starts on equal footing.
    # Evaluate every match in the group against frozen pre-group ratings (batch Elo update) so two
    # identical doctrines ALWAYS receive the exact same elo_delta regardless of seat/evaluation order.
    policy_key = f'rl_policy:{family}'
    base_elo = float(competitors.get(policy_key, {}).get('elo', tgs.DEFAULT_ELO_RATING))
    pre_map: dict[str, float] = {cid: base_elo for cid, _ in valid_candidates}
    delta_accum: dict[str, float] = {cid: 0.0 for cid, _ in valid_candidates}
    anchor_delta_accum: dict[str, float] = {}
    anchor_matches_accum: dict[str, int] = {}
    for st_rows in parsed.get('matches') or ():
        if not isinstance(st_rows, list) or len(st_rows) < 2:
            continue
        match_pre: dict[str, float] = {}
        standings_for_elo: list[dict[str, Any]] = []
        seen_cids: dict[str, int] = {}
        for row in st_rows:
            base_cid = str(row.get('competitor_id') or '')
            if not base_cid:
                continue
            occ = seen_cids.get(base_cid, 0)
            seen_cids[base_cid] = occ + 1
            cid = base_cid if occ == 0 else f'{base_cid}#{occ + 1}'
            r0 = pre_map.get(base_cid, float(competitors.get(base_cid, {}).get('elo', tgs.DEFAULT_ELO_RATING)))
            match_pre[cid] = r0
            standings_for_elo.append({'factionId': cid, 'score': float(row.get('score') or 0.0)})
        if len(standings_for_elo) >= 2:
            post = tgs.compute_elo_update(match_pre, standings_for_elo, k_factor=tgs.DEFAULT_ELO_K_FACTOR)
            for cid, val in post.items():
                delta = float(val) - float(match_pre[cid])
                if cid in delta_accum:
                    delta_accum[cid] += delta
                elif cid.startswith('anchor:') and '#' not in cid:
                    anchor_delta_accum[cid] = anchor_delta_accum.get(cid, 0.0) + delta
                    anchor_matches_accum[cid] = anchor_matches_accum.get(cid, 0) + 1

    for cid, d_sum in anchor_delta_accum.items():
        rec = competitors.setdefault(cid, {'elo': tgs.DEFAULT_ELO_RATING, 'matches': 0})
        rec['elo'] = round(float(rec.get('elo', tgs.DEFAULT_ELO_RATING)) + float(d_sum), 2)
        rec['matches'] = int(rec.get('matches', 0)) + int(anchor_matches_accum.get(cid, 0))

    out: dict[str, dict[str, float]] = {}
    post_vals: list[float] = []
    for cid, _ in valid_candidates:
        eb = round(pre_map[cid], 2)
        ea = round(pre_map[cid] + delta_accum.get(cid, 0.0), 2)
        post_vals.append(ea)
        out[cid] = {'elo_before': eb, 'elo_after': ea, 'elo_delta': round(ea - eb, 2)}

    if post_vals:
        mean_post = round(sum(post_vals) / float(len(post_vals)), 2)
        rec = competitors.setdefault(policy_key, {'elo': tgs.DEFAULT_ELO_RATING, 'matches': 0, 'family': family})
        rec['elo'] = mean_post
        rec['matches'] = int(rec.get('matches', 0)) + len(parsed.get('matches') or ())
        league_state['competitors'] = competitors
        league_state['matches_played'] = int(league_state.get('matches_played', 0)) + len(parsed.get('matches') or ())
        league_state['updated_at'] = datetime.now(timezone.utc).isoformat()
        try:
            league_state_path.parent.mkdir(parents=True, exist_ok=True)
            write_json_durable(league_state_path, league_state)
        except Exception:
            pass
    return out


def validate_rubric_mix_buckets(
    rubric_mix: Mapping[str, float],
    buckets: Mapping[str, Sequence[Any]],
    *,
    strict: bool = False,
) -> dict[str, Any]:
    """Validate that every positive-weight rubric in ``rubric_mix`` has a non-empty task bucket."""
    req = {str(k): float(w) for k, w in rubric_mix.items() if float(w) > 0.0}
    missing = sorted(k for k in req if not buckets.get(k))
    sizes = {k: len(buckets.get(k) or ()) for k in sorted(req)}
    report = {
        'requested_mix': req,
        'missing_buckets': missing,
        'bucket_sizes': sizes,
        'ready': len(missing) == 0,
    }
    if strict and missing:
        raise ValueError(
            f'Requested rubric_mix has empty/missing task bucket(s): {missing}; '
            f'bucket_sizes={sizes}'
        )
    return report


def partition_tasks_by_rubric(
    base_tasks: Sequence[dict[str, Any]],
    *,
    swe_tasks: Sequence[dict[str, Any]] = (),
    authoring_tasks: Sequence[dict[str, Any]] = (),
    delegation_tasks: Sequence[dict[str, Any]] = (),
    librarian_tasks: Sequence[dict[str, Any]] = (),
    cognitive_tasks: Sequence[dict[str, Any]] = (),
    evolve_tasks: Sequence[dict[str, Any]] = (),
    evolve_architect_tasks: Sequence[dict[str, Any]] = (),
    game_arena_tasks: Sequence[dict[str, Any]] = (),
    rubric_mix: Mapping[str, float] | None = None,
) -> dict[str, list[dict[str, Any]]]:
    """Partition ``base_tasks`` into canonical rubric buckets, prepending any explicit rubric-specific pools."""
    mix = dict(rubric_mix or {})
    arch_pool = list(evolve_architect_tasks)
    if not arch_pool and mix.get('evolve_architect', 0.0) > 0.0 and evolve_tasks:
        n_ev = len(evolve_tasks)
        offset = n_ev // 2 if n_ev > 1 else 0
        rotated = list(evolve_tasks[offset:]) + list(evolve_tasks[:offset])
        arch_pool = [
            {**dict(row), 'rubric_kind': 'evolve_architect'}
            for row in rotated
        ]
    buckets: dict[str, list[dict[str, Any]]] = {
        'natlang_grpo': [],
        'repo_swe': list(swe_tasks),
        'program_authoring': list(authoring_tasks),
        'delegation_steering': list(delegation_tasks),
        'counterfactual_lift': list(librarian_tasks),
        'evolve_swe': list(evolve_tasks),
        'evolve_architect': arch_pool,
        'evolve_game_arena': list(game_arena_tasks),
    }
    if cognitive_tasks:
        buckets['cognitive_contrasts'] = list(cognitive_tasks)
    seen_ids: dict[str, set[str]] = {
        k: {str(r.get('id') or r.get('task_id') or '') for r in v}
        for k, v in buckets.items()
    }
    for row in base_tasks:
        kind = classify_task_rubric(row)
        tid = str(row.get('id') or row.get('task_id') or '')
        if not tid or tid not in seen_ids[kind]:
            buckets[kind].append(row)
            if tid:
                seen_ids[kind].add(tid)
        # Keep every non-evolve base task available in natlang_grpo as well for mixed pools.
        if kind not in ('natlang_grpo', 'evolve_swe', 'evolve_architect', 'evolve_game_arena') and (not tid or tid not in seen_ids['natlang_grpo']):
            buckets['natlang_grpo'].append(row)
            if tid:
                seen_ids['natlang_grpo'].add(tid)

    # Any multi-call task can exercise delegation_steering if no dedicated composed tasks were present.
    if mix.get('delegation_steering', 0.0) > 0.0 and not buckets['delegation_steering'] and base_tasks:
        buckets['delegation_steering'] = list(base_tasks)
    return buckets


# --------------------------------------------------------------------------- Hindsight Hints, Curriculum v2 & Weakness Replay


def _btwr_module() -> Any:
    """Lazy import of ``build_targeted_weakness_replay`` (reuses canonical weakness classifiers without eager torch load)."""
    import build_targeted_weakness_replay as btwr

    return btwr


def _collect_scalar_answer_leaves(value: Any, *, max_leaves: int = 32) -> list[str]:
    """Collect non-trivial scalar strings from a terminal ``return_result`` value for answer-withholding scrubs."""
    out: list[str] = []
    stack = [value]
    while stack and len(out) < max_leaves:
        cur = stack.pop()
        if cur is None or isinstance(cur, bool):
            continue
        if isinstance(cur, (int, float)):
            s = str(cur)
            if len(s) >= 2:
                out.append(s)
        elif isinstance(cur, str):
            s = cur.strip()
            if len(s) >= 3:
                out.append(s)
        elif isinstance(cur, Mapping):
            stack.extend(cur.values())
        elif isinstance(cur, (list, tuple, set)):
            stack.extend(cur)
    return list(dict.fromkeys(out))


def _scrub_withheld_values(text: str, withheld: Sequence[str]) -> str:
    """Redact any withheld answer leaves and guidance self-references so hints stay strictly procedural."""
    cleaned = str(text or '')
    for leaf in sorted((str(v).strip() for v in withheld if str(v).strip()), key=len, reverse=True):
        if len(leaf) < 3:
            continue
        cleaned = re.sub(re.escape(leaf), '[redacted]', cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(
        r'\b(?:guidance|training only|the hint|hint says|as hinted|the note says)\b',
        'procedure',
        cleaned,
        flags=re.IGNORECASE,
    )
    return cleaned


def _extract_task_family(row: Mapping[str, Any], *, fallback: str = '') -> str:
    """Extract canonical task family across live episode dicts, ``TrajectoryRecorder`` rows, and task rows."""
    meta = row.get('metadata') if isinstance(row.get('metadata'), Mapping) else {}
    curr = row.get('curriculum') if isinstance(row.get('curriculum'), Mapping) else {}
    curr_rl = curr.get('rl') if isinstance(curr.get('rl'), Mapping) else {}
    evolve_spec = row.get('evolve_spec') if isinstance(row.get('evolve_spec'), Mapping) else {}
    for cand in (
        row.get('task_family'),
        meta.get('task_family'),
        meta.get('family'),
        curr_rl.get('family'),
        row.get('family'),
        row.get('taskFamily'),
        evolve_spec.get('taskFamily'),
        fallback,
    ):
        if isinstance(cand, str) and cand.strip():
            return cand.strip()
    return str(fallback or '').strip()


def extract_hindsight_hint_from_episode(
    episode: Mapping[str, Any],
    *,
    max_chars: int = 600,
    step: int = 0,
) -> dict[str, Any] | None:
    """Extract a concise, answer-withheld procedural hint from a verified passing episode via ``rl.hindsight``."""
    if not bool(episode.get('passed')) or bool(episode.get('timed_out')) or bool(episode.get('critical_failure')):
        return None
    turns = episode.get('turns') or ()
    if not turns:
        return None
    try:
        traj = rl_hindsight.trajectory_value(episode)
    except ValueError:
        return None

    import convert_evolve_streams as ces

    steps = list(traj.get('steps') or ())
    if not steps:
        return None
    withheld = _collect_scalar_answer_leaves((traj.get('result') or {}).get('value'))
    for child in traj.get('children') or ():
        withheld.extend(_collect_scalar_answer_leaves((child.get('result') or {}).get('value')))
    withheld = list(dict.fromkeys(withheld))

    procedure_tools: list[str] = []
    recovery_notes: list[str] = []
    prev_error_tool: str | None = None
    for st in steps:
        tool = str(st.get('tool') or '').strip()
        if not tool or tool in ('return_result', 'reply'):
            continue
        status = str(st.get('status') or 'ok')
        if status == 'error':
            prev_error_tool = tool
            continue
        if not procedure_tools or procedure_tools[-1] != tool:
            procedure_tools.append(tool)
        if prev_error_tool is not None:
            recovery_notes.append(f'recovered after {prev_error_tool} error using {tool}')
            prev_error_tool = None

    child_fns = [
        str(c.get('function') or '').strip()
        for c in (traj.get('children') or ())
        if str(c.get('function') or '').strip()
    ]
    if not procedure_tools and not child_fns:
        return None

    family = _extract_task_family(
        episode,
        fallback=str(traj.get('function') or 'unspecified'),
    ) or 'unspecified'
    parts = [f'Family {family} verified workflow:']
    if procedure_tools:
        parts.append('tools ' + ' -> '.join(procedure_tools[:8]))
    if child_fns:
        parts.append('subcalls ' + ', '.join(dict.fromkeys(child_fns[:4])))
    if recovery_notes:
        parts.append('; '.join(dict.fromkeys(recovery_notes[:2])))
    raw_hint = '; '.join(parts)
    sanitized = ces._sanitize_diagnostic_text(raw_hint)
    sanitized = _scrub_withheld_values(sanitized, withheld).strip()
    if not sanitized:
        return None
    if len(sanitized) > int(max_chars):
        sanitized = sanitized[: max(32, int(max_chars) - 3)].rstrip() + '...'
    task_id = str(episode.get('task_id') or episode.get('id') or '')
    sgs = [str(g) for g in (episode.get('source_groups') or ()) if g]
    return {
        'task_id': task_id,
        'family': family,
        'source_groups': sgs,
        'hint_text': sanitized,
        'procedure_tools': procedure_tools[:8],
        'size': int(rl_hindsight.size_of(episode)),
        'answers_withheld': True,
        'step': int(step),
    }


def format_privileged_hindsight_block(hints: Sequence[Mapping[str, Any] | str]) -> str:
    """Wrap sanitized hindsight hints in a privileged sentinel block stripped before student scoring."""
    lines: list[str] = []
    for item in hints:
        if isinstance(item, Mapping):
            if item.get('answers_withheld') is False:
                continue
            txt = str(item.get('hint_text') or '').strip()
        else:
            txt = str(item or '').strip()
        if txt:
            lines.append(f'- {txt}')
    if not lines:
        return ''
    body = '\n'.join(lines[:3])
    return (
        f'{PRIVILEGED_HINDSIGHT_OPEN}\n'
        'Procedural diagnostics from recently solved same-family tasks (answers withheld; do not cite verbatim):\n'
        f'{body}\n'
        f'{PRIVILEGED_HINDSIGHT_CLOSE}'
    )


def inject_privileged_hindsight_into_messages(
    messages: Sequence[Mapping[str, Any]],
    hindsight_block: str,
) -> list[dict[str, Any]]:
    """Insert a tagged privileged hindsight message after leading system messages (never mutates input)."""
    out = [dict(m) for m in messages]
    if not hindsight_block:
        return out
    insert_at = 0
    while insert_at < len(out) and str(out[insert_at].get('role') or '') == 'system':
        insert_at += 1
    out.insert(insert_at, {'role': 'system', 'content': hindsight_block, 'privileged': True})
    return out


def strip_privileged_hindsight_from_messages(
    messages: Sequence[Mapping[str, Any]],
) -> tuple[list[dict[str, Any]], int]:
    """Remove privileged hindsight messages and sentinel spans so student scoring sees zero privileged context."""
    cleaned: list[dict[str, Any]] = []
    removed = 0
    for raw in messages:
        if not isinstance(raw, Mapping):
            continue
        if raw.get('privileged') is True:
            removed += 1
            continue
        msg = dict(raw)
        content = msg.get('content')
        if isinstance(content, str) and PRIVILEGED_HINDSIGHT_OPEN in content:
            stripped = _PRIVILEGED_HINDSIGHT_RE.sub('', content).strip()
            removed += 1
            if not stripped and not msg.get('tool_calls') and msg.get('role') == 'system':
                continue
            msg['content'] = stripped
        elif isinstance(content, list):
            new_parts = []
            for part in content:
                if isinstance(part, Mapping) and part.get('privileged') is True:
                    removed += 1
                    continue
                if isinstance(part, Mapping) and isinstance(part.get('text'), str) and PRIVILEGED_HINDSIGHT_OPEN in part['text']:
                    part_clean = _PRIVILEGED_HINDSIGHT_RE.sub('', part['text']).strip()
                    removed += 1
                    if part_clean:
                        new_parts.append({**dict(part), 'text': part_clean})
                else:
                    new_parts.append(part)
            msg['content'] = new_parts
        cleaned.append(msg)
    return cleaned, removed


def strip_privileged_hindsight_from_rollout(rollout: Mapping[str, Any]) -> dict[str, Any]:
    """Return a student-form copy of ``rollout`` with all privileged hindsight hints and JOLT segments stripped."""
    from natlang_neuralese.rl import jolt as rl_jolt

    row = rl_jolt.student_form(dict(rollout))
    if isinstance(row.get('turns'), list):
        clean_turns: list[dict[str, Any]] = []
        for turn in row['turns']:
            if not isinstance(turn, Mapping):
                continue
            t = dict(turn)
            if isinstance(t.get('messages'), list):
                t['messages'], _ = strip_privileged_hindsight_from_messages(t['messages'])
            if isinstance(t.get('prompt'), list):
                t['prompt'], _ = strip_privileged_hindsight_from_messages(t['prompt'])
            if 'student_prompt_ids' in t and isinstance(t['student_prompt_ids'], list):
                t['prompt_ids'] = list(t['student_prompt_ids'])
                t['prompt_token_ids'] = list(t['student_prompt_ids'])
            t.pop('privileged_hindsight_injected', None)
            clean_turns.append(t)
        row['turns'] = clean_turns
    return row


def _message_text(msg: Mapping[str, Any]) -> str:
    content = msg.get('content')
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts = [
            str(part.get('text') or '')
            for part in content
            if isinstance(part, Mapping) and isinstance(part.get('text'), str)
        ]
        return '\n'.join(parts)
    return ''


def _messages_have_privileged_hindsight(messages: Sequence[Mapping[str, Any]] | None) -> bool:
    for msg in (messages or ()):
        if not isinstance(msg, Mapping):
            continue
        if msg.get('privileged') is True:
            return True
        if PRIVILEGED_HINDSIGHT_OPEN in _message_text(msg):
            return True
    return False


def _is_evolve_architect_system_message(messages: Sequence[Mapping[str, Any]]) -> bool:
    """Return True iff ``messages[0]`` is a system message explicitly identifying ``evolveDomainArchitect``."""
    if not messages or not isinstance(messages[0], Mapping):
        return False
    if str(messages[0].get('role') or '').strip().lower() != 'system':
        return False
    sys_text = _message_text(messages[0])
    return any(marker in sys_text for marker in _EVOLVE_ARCHITECT_SYSTEM_MARKERS)


def _should_inject_privileged_hindsight(
    body: Mapping[str, Any],
    messages: Sequence[Mapping[str, Any]],
    ep_cfg: Mapping[str, Any],
) -> bool:
    """Return True iff this request is an explicitly privileged teacher/retry turn eligible for hindsight hints.

    On-policy ``evolve_architect`` Architect and Retry Executor calls (``x_natlang_phase`` in
    ``('architect', 'retry_executor')``) are NEVER auto-flagged as privileged so architect and retry turns
    always remain trainable in GRPO even after the hindsight hint bank fills.
    """
    _ = messages
    jolt_role = str(body.get('jolt_role') or '').strip().lower()
    if jolt_role == 'student':
        return False
    if jolt_role in ('teacher', 'architect'):
        return True
    if bool(body.get('is_retry')) or bool(body.get('hindsight_privileged')):
        return True
    if not bool(ep_cfg.get('hindsight_retry_only', True)):
        return True
    return False


class HindsightHintBank:
    """Bounded per-family bank of concise, answer-withheld procedural hints from verified RL passes."""

    def __init__(
        self,
        *,
        excluded: frozenset[str] = frozenset(),
        max_per_family: int = 16,
        max_hint_chars: int = 600,
    ) -> None:
        self.excluded: frozenset[str] = frozenset(str(x) for x in excluded if x)
        self.max_per_family = max(1, int(max_per_family))
        self.max_hint_chars = max(64, int(max_hint_chars))
        self.by_family: dict[str, dict[str, dict[str, Any]]] = {}

    def _is_excluded(self, item: Mapping[str, Any], extra_excluded: frozenset[str]) -> bool:
        eff = self.excluded | extra_excluded
        if not eff:
            return False
        if row_is_held(item, eff, check_split=False) or _evolve_row_is_held(item, eff):
            return True
        return False

    def record_episodes(
        self,
        episodes: Sequence[Mapping[str, Any]],
        *,
        excluded: frozenset[str] = frozenset(),
        step: int = 0,
    ) -> int:
        added = 0
        for ep in episodes:
            if self._is_excluded(ep, excluded):
                continue
            hint = extract_hindsight_hint_from_episode(ep, max_chars=self.max_hint_chars, step=step)
            if hint is None or not hint.get('task_id'):
                continue
            fam = hint['family']
            tid = hint['task_id']
            fam_map = self.by_family.setdefault(fam, {})
            prev = fam_map.get(tid)
            if prev is None or int(hint['size']) <= int(prev.get('size', 1 << 30)):
                fam_map[tid] = hint
                added += 1
            if len(fam_map) > self.max_per_family:
                ordered = sorted(
                    fam_map.values(),
                    key=lambda h: (-int(h.get('step', 0)), int(h.get('size', 1 << 30)), str(h.get('task_id', ''))),
                )[: self.max_per_family]
                self.by_family[fam] = {h['task_id']: h for h in ordered}
        return added

    def load_from_recorded_rollouts(
        self,
        path: str | os.PathLike[str],
        *,
        excluded: frozenset[str] = frozenset(),
        max_rows: int = 2000,
    ) -> int:
        p = Path(path)
        if not p.is_file():
            return 0
        # Stream one row at a time so multi-GB recorded-rollouts.jsonl never materializes
        # token-id/logprob arrays in RAM; keep only the compact extracted hints.
        recent_hints: collections.deque[dict[str, Any]] = (
            collections.deque(maxlen=max_rows) if max_rows > 0 else collections.deque()
        )
        for row in iter_jsonl_rows([p]):
            if not isinstance(row, dict) or row.get('passed') is not True:
                continue
            if self._is_excluded(row, excluded):
                continue
            hint = extract_hindsight_hint_from_episode(row, max_chars=self.max_hint_chars, step=0)
            if hint is not None and hint.get('task_id'):
                recent_hints.append(hint)
        added = 0
        for hint in recent_hints:
            fam = hint['family']
            tid = hint['task_id']
            fam_map = self.by_family.setdefault(fam, {})
            prev = fam_map.get(tid)
            if prev is None or int(hint['size']) <= int(prev.get('size', 1 << 30)):
                fam_map[tid] = hint
                added += 1
            if len(fam_map) > self.max_per_family:
                ordered = sorted(
                    fam_map.values(),
                    key=lambda h: (-int(h.get('step', 0)), int(h.get('size', 1 << 30)), str(h.get('task_id', ''))),
                )[: self.max_per_family]
                self.by_family[fam] = {h['task_id']: h for h in ordered}
        return added

    def hints_for_task(
        self,
        task_row: Mapping[str, Any],
        *,
        excluded: frozenset[str] = frozenset(),
        max_hints: int = 2,
        allow_same_task: bool = False,
    ) -> list[dict[str, Any]]:
        if max_hints <= 0:
            return []
        eff_excl = self.excluded | excluded
        if self._is_excluded(task_row, eff_excl):
            return []
        tid = str(task_row.get('id') or task_row.get('task_id') or task_row.get('taskId') or '')
        fam = _extract_task_family(task_row)
        if not fam:
            return []
        target_sgs = {str(g) for g in (task_row.get('source_groups') or ()) if g}
        if task_row.get('sourceGroup'):
            target_sgs.add(str(task_row['sourceGroup']))

        def _collect_from_map(fam_map: Mapping[str, Mapping[str, Any]], seen_tids: set[str]) -> list[dict[str, Any]]:
            out: list[dict[str, Any]] = []
            for h in fam_map.values():
                if not h.get('answers_withheld'):
                    continue
                if self._is_excluded(h, eff_excl):
                    continue
                h_tid = str(h.get('task_id') or '')
                if h_tid and h_tid in seen_tids:
                    continue
                if not allow_same_task and tid and h_tid == tid:
                    continue
                h_sgs = {str(g) for g in (h.get('source_groups') or ()) if g}
                if not allow_same_task and target_sgs and (target_sgs & h_sgs):
                    continue
                if h_tid:
                    seen_tids.add(h_tid)
                out.append(dict(h))
            out.sort(
                key=lambda h: (-int(h.get('step', 0)), int(h.get('size', 1 << 30)), str(h.get('task_id', ''))),
            )
            return out

        seen_tids: set[str] = set()
        candidates: list[dict[str, Any]] = []
        if fam in self.by_family:
            candidates.extend(_collect_from_map(self.by_family[fam], seen_tids))
        if len(candidates) < int(max_hints):
            # Parent-family prefix fallback (e.g. `bird_sqlite:*` or `bird_sqlite:soccer` matches `bird_sqlite:hockey`).
            parent = fam.split(':', 1)[0].strip()
            if parent:
                fallback_pool: dict[str, Mapping[str, Any]] = {}
                prefix = f'{parent}:'
                for k, fam_map in sorted(self.by_family.items()):
                    if k == fam:
                        continue
                    if k == parent or k.startswith(prefix):
                        for h_tid, h in fam_map.items():
                            fallback_pool.setdefault(f'{k}:{h_tid}', h)
                if fallback_pool:
                    candidates.extend(_collect_from_map(fallback_pool, seen_tids))
        return [dict(c) for c in candidates[: int(max_hints)]]

    def total_hints(self) -> int:
        return sum(len(v) for v in self.by_family.values())

    def state_dict(self) -> dict[str, Any]:
        return {
            'by_family': {
                fam: {tid: dict(h) for tid, h in items.items()}
                for fam, items in sorted(self.by_family.items())
            }
        }

    def load_state_dict(self, state: Mapping[str, Any]) -> None:
        raw = state.get('by_family')
        if not isinstance(raw, Mapping):
            return
        self.by_family = {}
        for fam, items in raw.items():
            if not isinstance(items, Mapping):
                continue
            kept: dict[str, dict[str, Any]] = {}
            for tid, h in items.items():
                if isinstance(h, Mapping) and h.get('answers_withheld') is True and not self._is_excluded(h, frozenset()):
                    kept[str(tid)] = dict(h)
            if kept:
                self.by_family[str(fam)] = kept


_MICRO_FAMILY_PARENT_PREFIXES = (
    'bigcodebench_nonhard',
    'bigcodebench_hard',
    'bigcodebench',
    'bird_sqlite',
    'bird_sql',
    'real_repo',
    'aider_polyglot',
    'polyglot_js',
    'polyglot_cpp',
    'polyglot',
    'terminal_bench',
    'terminal_lego',
    'oolong',
    'contractnli',
    'scifact',
    'synth_long_context',
    'dolci_rl',
    'openthoughts_rl',
    'context_folding',
    'deep_research',
    'strict_multidoc',
)
_TRAILING_ID_SUFFIX_RE = re.compile(r'[-_]\d+$')
_DIAGNOSTIC_ERROR_LINE_RE = re.compile(
    r'(?:AssertionError|SyntaxError|TypeError|ValueError|KeyError|AttributeError|ImportError|'
    r'ModuleNotFoundError|NameError|RuntimeError|IndexError|ZeroDivisionError|'
    r'sqlite3\.\w*Error|OperationalError|Traceback|FAILED|ERROR:|exit code [1-9])',
    re.IGNORECASE,
)


def _canonical_parent_family(family: str) -> str:
    """Map micro-families (e.g. ``bigcodebench_nonhard:task_42``, ``bird_sqlite:california``) to parent prefix."""
    raw = str(family or '').strip()
    if not raw:
        return 'unknown'
    low = raw.lower()
    for prefix in _MICRO_FAMILY_PARENT_PREFIXES:
        if low == prefix or low.startswith((f'{prefix}:', f'{prefix}_', f'{prefix}-', f'{prefix}/')):
            return prefix
    for sep in (':', '/'):
        if sep in raw:
            head = raw.split(sep, 1)[0].strip()
            if head:
                return head
    stripped = _TRAILING_ID_SUFFIX_RE.sub('', raw).strip('_-')
    return stripped or raw


def _synthesize_group_diagnostic_hints(
    episodes: Sequence[Mapping[str, Any]],
    *,
    max_hints: int = 2,
) -> list[dict[str, Any]]:
    """Synthesize sanitized, strictly answer-withheld verifier-diagnostic hints from 0-pass group attempts."""
    diagnostics: list[str] = []
    seen: set[str] = set()

    def _add_diag(text: str) -> None:
        clean = re.sub(r'\s+', ' ', str(text or '')).strip()
        if not clean:
            return
        # Never embed long raw code/answer dumps; keep concise procedural error diagnostics only.
        clean = clean[:240]
        sig = clean.lower()[:96]
        if sig in seen:
            return
        seen.add(sig)
        diagnostics.append(clean)

    for ep in episodes:
        if bool(ep.get('passed')):
            continue
        outcome = str(ep.get('outcome') or '').strip()
        vs = ep.get('verifier_summary') or ep.get('verifierSummary')
        if isinstance(vs, Mapping):
            for k in ('summary', 'error', 'reason', 'message', 'failure'):
                if vs.get(k):
                    _add_diag(f'Prior attempt failed verifier check ({outcome or "failure"}): {vs[k]}')
                    break
        elif isinstance(vs, str) and vs.strip():
            _add_diag(f'Prior attempt failed verifier check ({outcome or "failure"}): {vs}')

        # Inspect trailing tool/error messages from the attempt's turns for concrete runtime/assertion errors.
        turns = ep.get('turns')
        if isinstance(turns, Sequence) and not isinstance(turns, (str, bytes)):
            for t in reversed(turns):
                if not isinstance(t, Mapping):
                    continue
                msgs = t.get('messages') or t.get('prompt') or t.get('context') or ()
                if not isinstance(msgs, list):
                    continue
                for m in reversed(msgs):
                    if not isinstance(m, Mapping) or str(m.get('role') or '').lower() != 'tool':
                        continue
                    content = str(m.get('content') or '')
                    for line in reversed(content.splitlines()):
                        ls = line.strip()
                        if ls and _DIAGNOSTIC_ERROR_LINE_RE.search(ls):
                            _add_diag(f'Avoid repeating prior tool/test error: {ls}')
                            break
                    if len(diagnostics) >= max_hints:
                        break
                if len(diagnostics) >= max_hints:
                    break

        if len(diagnostics) < max_hints:
            if outcome in ('timeout', 'timed_out', 'budget_exhaustion', 'high_turn_context_rot'):
                _add_diag(
                    f'Prior attempt ended in {outcome}; work concisely, avoid redundant loops, '
                    'and run one targeted verification check before returning.'
                )
            elif int(ep.get('repeated_actions') or 0) >= 2:
                _add_diag(
                    'Prior attempt repeated failing actions; diagnose the root error from tool output '
                    'and change strategy before editing again.'
                )
        if len(diagnostics) >= max_hints:
            break

    if not diagnostics and episodes:
        _add_diag(
            'All prior attempts failed verification; inspect exact specification edge cases, '
            'verify outputs directly before returning, and avoid repeating failed approaches.'
        )

    return [
        {
            'hint_text': d,
            'answers_withheld': True,
            'source': 'group_verifier_diagnostic',
        }
        for d in diagnostics[:max_hints]
    ]


def _combine_hindsight_retry_hints(
    episodes: Sequence[Mapping[str, Any]],
    family_hints: Sequence[Mapping[str, Any] | str] | None,
    *,
    max_total: int = 3,
) -> list[dict[str, Any] | str]:
    """Always prioritize concrete task-specific failure diagnostics from the 0-pass group, supplemented by
    verified same-family workflow hints (never discarding task failure diagnostics when a family hint exists).
    """
    diag = _synthesize_group_diagnostic_hints(episodes, max_hints=min(2, max(1, int(max_total))))
    out: list[dict[str, Any] | str] = []
    seen: set[str] = set()
    for item in [*diag, *list(family_hints or ())]:
        txt = str(item.get('hint_text') if isinstance(item, Mapping) else item or '').strip()
        if not txt:
            continue
        sig = txt.lower()[:96]
        if sig in seen:
            continue
        seen.add(sig)
        out.append(item)
        if len(out) >= int(max_total):
            break
    return out


class WeaknessReplayTracker:
    """Online tracker of failing task families & weakness modes (reusing ``build_targeted_weakness_replay.py``).

    Tracks recent failing families and failure modes from ``recorded-rollouts.jsonl`` / live step outcomes
    and selects verified non-held sibling tasks from the pool to hammer weak failure modes while enforcing
    fail-closed exclusions (including ``training/public-10x-benchmark-exclusions.json``).
    """

    def __init__(
        self,
        *,
        excluded: frozenset[str] = frozenset(),
        window: int = 64,
    ) -> None:
        self.excluded: frozenset[str] = frozenset(str(x) for x in excluded if x)
        self.window = max(4, int(window))
        self.family_outcomes: dict[str, list[bool]] = {}
        self.mode_outcomes: dict[str, list[bool]] = {}
        self.recent_failed_ids: list[str] = []

    def _classify_failure_modes(self, ep: Mapping[str, Any], family: str, task_id: str) -> list[str]:
        btwr = _btwr_module()
        modes: list[str] = []
        if bool(ep.get('timed_out')) or str(ep.get('outcome') or '') in ('timeout', 'timed_out', 'budget_exhaustion', 'truncated'):
            modes.append('timeout_budget')
        if btwr.CODEBASE_TOKEN_RE.search(family) or btwr.CODEBASE_TOKEN_RE.search(task_id):
            modes.append(btwr.BUCKET_B)
        if btwr.MULTISTAGE_NAME_RE.search(family) or btwr.MULTISTAGE_NAME_RE.search(task_id):
            modes.append(btwr.BUCKET_C)
        turns = ep.get('turns') or ()
        if turns:
            try:
                analysis = btwr.analyze_episode(ep)
                if analysis.get('rr_errors', 0) > 0 or analysis.get('blocked_rr_count', 0) > 0 or analysis.get('bucket_a'):
                    modes.append(btwr.BUCKET_A)
                if (analysis.get('scope_errors', 0) > 0 or analysis.get('read_code_calls', 0) > 0) and btwr.BUCKET_B not in modes:
                    modes.append(btwr.BUCKET_B)
                if analysis.get('is_native_blind_parent') and btwr.BUCKET_C not in modes:
                    modes.append(btwr.BUCKET_C)
            except Exception:
                pass
        return list(dict.fromkeys(modes))

    @staticmethod
    def _episode_effective_passed(ep: Mapping[str, Any]) -> bool:
        """Compute whether an episode counts as passing for weakness-replay tracking.

        Continuous-reward rubrics such as ``evolve_game_arena`` routinely emit ``passed=False``
        even on strong positive-Elo / positive-objective rollouts. Treating those as binary
        failures causes weakness replay to snowball game arenas and starve real-domain tasks.
        """
        if bool(ep.get('timed_out')):
            return False
        if bool(ep.get('passed')):
            return True
        rubric = ep.get('rubric')
        rubric_fam = str(rubric.get('family') or '') if isinstance(rubric, Mapping) else str(rubric or '')
        if rubric_fam == 'evolve_game_arena':
            comps = rubric.get('components') if isinstance(rubric, Mapping) else None
            if isinstance(comps, Mapping):
                if float(comps.get('has_type_or_json_error') or 0.0) > 0.0:
                    return False
                if float(comps.get('zero_delegation_gate') or 0.0) > 0.0:
                    return False
                game_reward = float(comps.get('game_reward') or 0.0)
                elo_delta = float(comps.get('elo_delta') or 0.0)
                if game_reward >= 0.35 or elo_delta > 0.0:
                    return True
            raw_rew = ep.get('reward')
            if raw_rew is None and isinstance(rubric, Mapping):
                raw_rew = rubric.get('reward')
            return float(raw_rew or 0.0) >= 0.35
        return False

    def record_episodes(
        self,
        episodes: Sequence[Mapping[str, Any]],
        *,
        excluded: frozenset[str] = frozenset(),
        step: int = 0,
    ) -> int:
        _ = step
        btwr = _btwr_module()
        eff_excl = self.excluded | excluded
        recorded = 0
        for ep in episodes:
            if row_is_held(ep, eff_excl, check_split=False) or _evolve_row_is_held(ep, eff_excl):
                continue
            tid = str(ep.get('task_id') or ep.get('id') or '')
            fam = _extract_task_family(ep, fallback=str(btwr.get_episode_family(ep) or 'unknown')) or 'unknown'
            passed = self._episode_effective_passed(ep)
            hist = self.family_outcomes.setdefault(fam, [])
            hist.append(passed)
            if len(hist) > self.window:
                del hist[:-self.window]
            for mode in self._classify_failure_modes(ep, fam, tid):
                mhist = self.mode_outcomes.setdefault(mode, [])
                mhist.append(passed)
                if len(mhist) > self.window:
                    del mhist[:-self.window]
            if not passed and tid:
                if tid in self.recent_failed_ids:
                    self.recent_failed_ids.remove(tid)
                self.recent_failed_ids.append(tid)
                if len(self.recent_failed_ids) > 128:
                    del self.recent_failed_ids[:-128]
            recorded += 1
        return recorded

    def load_from_recorded_rollouts(
        self,
        path: str | os.PathLike[str],
        *,
        excluded: frozenset[str] = frozenset(),
        max_rows: int = 2000,
    ) -> int:
        p = Path(path)
        if not p.is_file():
            return 0
        # Stream rows into a bounded deque of compact outcome tuples so multi-GB
        # recorded-rollouts.jsonl never accumulates raw token/logprob arrays in RAM.
        btwr = _btwr_module()
        eff_excl = self.excluded | excluded
        recent: collections.deque[tuple[str, str, bool, list[str]]] = (
            collections.deque(maxlen=max_rows) if max_rows > 0 else collections.deque()
        )
        for row in iter_jsonl_rows([p]):
            if not isinstance(row, dict):
                continue
            if row_is_held(row, eff_excl, check_split=False) or _evolve_row_is_held(row, eff_excl):
                continue
            tid = str(row.get('task_id') or row.get('id') or '')
            fam = _extract_task_family(row, fallback=str(btwr.get_episode_family(row) or 'unknown')) or 'unknown'
            passed = self._episode_effective_passed(row)
            modes = self._classify_failure_modes(row, fam, tid)
            recent.append((tid, fam, passed, modes))
        recorded = 0
        for tid, fam, passed, modes in recent:
            hist = self.family_outcomes.setdefault(fam, [])
            hist.append(passed)
            if len(hist) > self.window:
                del hist[:-self.window]
            for mode in modes:
                mhist = self.mode_outcomes.setdefault(mode, [])
                mhist.append(passed)
                if len(mhist) > self.window:
                    del mhist[:-self.window]
            if not passed and tid:
                if tid in self.recent_failed_ids:
                    self.recent_failed_ids.remove(tid)
                self.recent_failed_ids.append(tid)
                if len(self.recent_failed_ids) > 128:
                    del self.recent_failed_ids[:-128]
            recorded += 1
        return recorded

    @staticmethod
    def _frontier_band_score(
        fail_rate: float,
        attempts: int,
        *,
        min_saturated_attempts: int = 12,
    ) -> float:
        """Score a family by Bernoulli GRPO learning-frontier variance ``4 * p * (1 - p)``.

        Peaks at ``fail_rate == 0.5`` (high across ``[0.25, 0.75]``), zeroes solved ``>90%``-pass
        families, and sharply downweights saturated ``<10%``-pass families once
        ``attempts >= min_saturated_attempts`` (default 12) so a single failed 4-sample group
        never throttles coding replay.
        """
        f = max(0.0, min(1.0, float(fail_rate)))
        p = 1.0 - f
        if p > 0.90 or (int(attempts) >= 12 and p > 0.85):
            return 0.0
        if p < 0.10:
            return 0.05 if int(attempts) >= int(min_saturated_attempts) else 0.20
        return 4.0 * f * p

    def _parent_family_outcomes(self) -> dict[str, list[bool]]:
        """Aggregate recorded outcomes under canonical parent prefixes for micro-family rollups."""
        grouped: dict[str, list[bool]] = {}
        for fam, hist in self.family_outcomes.items():
            parent = _canonical_parent_family(fam)
            grouped.setdefault(parent, []).extend(hist)
        return {k: v[-self.window:] for k, v in grouped.items()}

    def frontier_families(self, *, min_attempts: int = 1) -> dict[str, float]:
        """Return families ranked by frontier-band score (peaking at ``fail_rate in [0.25, 0.75]``)."""
        scored: dict[str, float] = {}
        for fam, hist in self.family_outcomes.items():
            if len(hist) < int(min_attempts):
                continue
            fail_rate = sum(1 for ok in hist if not ok) / float(len(hist))
            fscore = self._frontier_band_score(fail_rate, len(hist))
            if fscore > 0.0:
                scored[fam] = fscore
        return dict(sorted(scored.items(), key=lambda kv: (-kv[1], kv[0])))

    def family_saturation_weight(self, family: str, *, min_attempts: int = 12) -> float:
        """Return a draw-retention weight in ``(0, 1]`` throttling saturated families.

        - If a family's rolling pass rate over its last ``>= 12`` episodes exceeds ``0.85``,
          cap its draw weight at ``0.05`` so easy families stop crowding out frontier families.
        - Otherwise, downweight ``<10%``-pass or ``>90%``-pass families over ``>= min_attempts``
          (default 12) to ``0.15``.
        - When a micro-family has fewer than ``min_attempts`` observations, rolls up to its
          canonical parent family (e.g., ``synth_long_context:*``) so split easy families cannot
          evade saturation throttling.
        """
        fam_str = str(family or '')
        hist = self.family_outcomes.get(fam_str)
        if not hist or len(hist) < int(min_attempts):
            parent = _canonical_parent_family(fam_str)
            if parent and parent != fam_str:
                parent_hist = self._parent_family_outcomes().get(parent)
                if parent_hist and len(parent_hist) >= int(min_attempts):
                    hist = parent_hist
        if not hist:
            return 1.0
        n_obs = len(hist)
        pass_rate = sum(1 for ok in hist if ok) / float(n_obs)
        if n_obs >= 12 and pass_rate > 0.85:
            return 0.05
        if n_obs < int(min_attempts):
            return 1.0
        if pass_rate < 0.10 or pass_rate > 0.90:
            return 0.15
        return 1.0

    def weak_families(self, *, min_fail_rate: float = 0.5, min_attempts: int = 1) -> dict[str, float]:
        weak: dict[str, float] = {}
        for fam, hist in self.family_outcomes.items():
            if len(hist) < int(min_attempts):
                continue
            fail_rate = sum(1 for ok in hist if not ok) / float(len(hist))
            if fail_rate >= float(min_fail_rate):
                weak[fam] = fail_rate
        return dict(sorted(weak.items(), key=lambda kv: (-kv[1], kv[0])))

    def weak_modes(self, *, min_fail_rate: float = 0.5, min_attempts: int = 1) -> set[str]:
        modes: set[str] = set()
        for mode, hist in self.mode_outcomes.items():
            if len(hist) < int(min_attempts):
                continue
            fail_rate = sum(1 for ok in hist if not ok) / float(len(hist))
            if fail_rate >= float(min_fail_rate):
                modes.add(mode)
        return modes

    def has_weaknesses(self) -> bool:
        return bool(self.frontier_families() or self.weak_modes())

    def select_weakness_candidate(
        self,
        pool: Sequence[dict[str, Any]],
        *,
        kind: str,
        excluded: frozenset[str] = frozenset(),
        visits: Mapping[str, int] | None = None,
        cap: int | None = None,
        rng: random.Random | None = None,
        micro_family_threshold: int = 8,
        max_per_family_in_top_band: int = 2,
    ) -> tuple[int, dict[str, Any]] | None:
        frontier_fams = self.frontier_families()
        parent_outcomes = self._parent_family_outcomes()
        parent_frontier: dict[str, float] = {}
        for pfam, phist in parent_outcomes.items():
            if not phist:
                continue
            p_fail = sum(1 for ok in phist if not ok) / float(len(phist))
            pscore = self._frontier_band_score(p_fail, len(phist))
            if pscore > 0.0:
                parent_frontier[pfam] = pscore
        weak_ms = self.weak_modes()
        if not frontier_fams and not parent_frontier and not weak_ms:
            return None
        btwr = _btwr_module()
        eff_excl = self.excluded | excluded
        failed_set = set(self.recent_failed_ids)

        # Pre-count pool tasks per raw family so micro-families (<8 tasks) aggregate up to parent prefix.
        raw_family_counts: dict[str, int] = {}
        eligible_rows: list[tuple[int, dict[str, Any], str, str, int]] = []
        for idx, row in enumerate(pool):
            if _row_or_nested_is_held(row, eff_excl) or _evolve_row_is_held(row, eff_excl):
                continue
            tkey = str(row.get('id') or row.get('task_id') or f'{kind}:{idx}')
            v_cnt = int((visits or {}).get(tkey, 0))
            if cap is not None and v_cnt >= int(cap):
                continue
            raw_fam = _extract_task_family(row, fallback=str(btwr.get_episode_family(row) or 'unknown')) or 'unknown'
            raw_family_counts[raw_fam] = raw_family_counts.get(raw_fam, 0) + 1
            eligible_rows.append((idx, row, tkey, raw_fam, v_cnt))

        def _hist_saturation_weight(hist: Sequence[bool] | None) -> float:
            if not hist:
                return 1.0
            n_obs = len(hist)
            pass_rate = sum(1 for ok in hist if ok) / float(n_obs)
            if n_obs >= 12 and pass_rate > 0.85:
                return 0.05
            if n_obs < 12:
                return 1.0
            if pass_rate < 0.10 or pass_rate > 0.90:
                return 0.15
            return 1.0

        scored: list[tuple[float, int, dict[str, Any], str]] = []
        for idx, row, tkey, raw_fam, v_cnt in eligible_rows:
            is_micro = raw_family_counts.get(raw_fam, 0) < int(micro_family_threshold)
            parent_fam = _canonical_parent_family(raw_fam)
            eff_fam = parent_fam if (is_micro and parent_fam != raw_fam) else raw_fam
            if eff_fam != raw_fam and eff_fam in parent_outcomes:
                f_score = parent_frontier.get(eff_fam, 0.0)
                sat_w = _hist_saturation_weight(parent_outcomes.get(eff_fam))
            else:
                f_score = frontier_fams.get(raw_fam, 0.0)
                if f_score <= 0.0 and parent_fam in parent_frontier and raw_fam not in self.family_outcomes:
                    f_score = parent_frontier[parent_fam]
                    sat_w = _hist_saturation_weight(parent_outcomes.get(parent_fam))
                else:
                    sat_w = self.family_saturation_weight(raw_fam)
            score = 0.0
            if f_score > 0.0:
                score += 2.0 * f_score
            if btwr.BUCKET_B in weak_ms and (btwr.CODEBASE_TOKEN_RE.search(raw_fam) or btwr.CODEBASE_TOKEN_RE.search(tkey)):
                score += 1.0 * sat_w
            if btwr.BUCKET_C in weak_ms and (btwr.MULTISTAGE_NAME_RE.search(raw_fam) or btwr.MULTISTAGE_NAME_RE.search(tkey)):
                score += 1.0 * sat_w
            if score <= 0.0:
                continue
            # Prefer verified sibling tasks (distinct from the exact failed task_id) and lower visit counts.
            if tkey not in failed_set:
                score += 0.35 * sat_w
            score /= (1.0 + 0.5 * v_cnt)
            scored.append((score, idx, row, eff_fam))
        if not scored:
            return None
        scored.sort(key=lambda item: (-item[0], item[1]))
        # Diversify top_band across distinct families (round-robin up to max_per_family_in_top_band per family,
        # capped at 8) so one giant family never fills all 8 top_band slots.
        band_limit = min(8, len(scored))
        max_per_fam = max(1, int(max_per_family_in_top_band))
        top_band: list[tuple[float, int, dict[str, Any], str]] = []
        picked_indices: set[int] = set()
        for round_cap in range(1, max_per_fam + 1):
            fam_seen: dict[str, int] = {}
            for item in top_band:
                fam_seen[item[3]] = fam_seen.get(item[3], 0) + 1
            for item in scored:
                if len(top_band) >= band_limit:
                    break
                if item[1] in picked_indices:
                    continue
                if fam_seen.get(item[3], 0) >= round_cap:
                    continue
                top_band.append(item)
                picked_indices.add(item[1])
                fam_seen[item[3]] = fam_seen.get(item[3], 0) + 1
            if len(top_band) >= band_limit:
                break
        if rng is not None and len(top_band) > 1:
            weights = [max(1e-6, s) for s, _, _, _ in top_band]
            chosen = rng.choices(top_band, weights=weights, k=1)[0]
            return chosen[1], chosen[2]
        return top_band[0][1], top_band[0][2]

    def state_dict(self) -> dict[str, Any]:
        return {
            'family_outcomes': {k: list(v[-self.window:]) for k, v in sorted(self.family_outcomes.items())},
            'mode_outcomes': {k: list(v[-self.window:]) for k, v in sorted(self.mode_outcomes.items())},
            'recent_failed_ids': list(self.recent_failed_ids[-128:]),
        }

    def load_state_dict(self, state: Mapping[str, Any]) -> None:
        raw_fam = state.get('family_outcomes')
        self.family_outcomes = (
            {str(k): [bool(x) for x in v[-self.window:]] for k, v in raw_fam.items() if isinstance(v, list)}
            if isinstance(raw_fam, Mapping)
            else {}
        )
        raw_mode = state.get('mode_outcomes')
        self.mode_outcomes = (
            {str(k): [bool(x) for x in v[-self.window:]] for k, v in raw_mode.items() if isinstance(v, list)}
            if isinstance(raw_mode, Mapping)
            else {}
        )
        raw_failed = state.get('recent_failed_ids')
        self.recent_failed_ids = [str(x) for x in raw_failed[-128:] if x] if isinstance(raw_failed, list) else []


def _curriculum_case_view(row: Mapping[str, Any], idx: int, kind: str) -> dict[str, Any]:
    """Adapt any task row (``evolve_swe``, ``repo_swe``, ``natlang_grpo``, etc.) to ``rl.curriculum`` metadata."""
    tid = str(row.get('id') or row.get('task_id') or f'{kind}:{idx}')
    raw_curr = row.get('curriculum') if isinstance(row.get('curriculum'), Mapping) else {}
    raw_rl = raw_curr.get('rl') if isinstance(raw_curr.get('rl'), Mapping) else {}
    raw_level = raw_rl.get('level', row.get('difficulty_level', row.get('level', 3)))
    if isinstance(raw_level, bool):
        level = 3
    elif isinstance(raw_level, int) and raw_level >= 0:
        level = raw_level
    elif isinstance(raw_level, str):
        lvl_map = {'easy': 1, 'medium': 3, 'hard': 5}
        level = lvl_map.get(raw_level.strip().lower(), int(raw_level) if raw_level.strip().isdigit() else 3)
    else:
        level = 3
    family = (
        raw_rl.get('family')
        or row.get('family')
        or row.get('taskFamily')
        or row.get('task_family')
        or kind
    )
    family_str = str(family).strip() if family is not None and str(family).strip() else kind
    rl_meta: dict[str, Any] = {'level': level, 'family': family_str}
    mix_class = raw_rl.get('mix_class')
    if isinstance(mix_class, str) and mix_class.strip():
        rl_meta['mix_class'] = mix_class.strip()
    if raw_rl.get('qualification') is not None:
        rl_meta['qualification'] = raw_rl['qualification']
    return {'id': tid, 'family': family_str, 'curriculum': {'rl': rl_meta}}


class RubricBatchScheduler:
    """Deterministic weighted scheduler picking ``(rubric_kind, task_row)`` batches for each RL step.

    Governs multi-domain buckets (``evolve_swe``, ``evolve_architect``, ``natlang_grpo``, ``repo_swe``, ...)
    with ``natlang_neuralese.rl.curriculum`` v2 family-frontier & rotating-breadth scheduling (default-on),
    live targeted weakness replay (default-on), cognitive-contrast co-scheduling, and per-bucket
    ``bucket_max_epochs`` hard caps. Seamlessly resumes from both legacy and v2 ``scheduler-state-*.json`` files.
    """

    def __init__(
        self,
        buckets: Mapping[str, Sequence[dict[str, Any]]],
        rubric_mix: Mapping[str, float] | None,
        *,
        seed: int = 101,
        cognitive_contrast_share: float = 0.15,
        bucket_max_epochs: Mapping[str, int | None] | None = None,
        curriculum_v2: bool = True,
        curriculum_config: Mapping[str, Any] | None = None,
        curriculum_round_size: int = 4,
        weakness_replay: bool = True,
        weakness_replay_share: float = DEFAULT_WEAKNESS_REPLAY_SHARE,
        domain_balanced_frontier: bool = True,
        domain_weights: Mapping[str, float] | None = None,
        retire_saturated_after: int = rl_curriculum.DEFAULT_RETIRE_SATURATED_AFTER,
        adaptive_bucket_weights: bool = True,
        bucket_outcome_window: int = 8,
        excluded: frozenset[str] = frozenset(),
    ) -> None:
        from natlang_neuralese.rl.cognitive_contrasts import extract_contrast_meta

        self.rng = random.Random(int(seed))
        self.buckets: dict[str, list[dict[str, Any]]] = {k: list(v) for k, v in buckets.items()}
        self.cursors: dict[str, int] = {k: 0 for k in self.buckets}
        self.bucket_max_epochs: dict[str, int] = {}
        for k, cap in (bucket_max_epochs or {}).items():
            if cap is not None and int(cap) > 0:
                self.bucket_max_epochs[str(k)] = int(cap)
        self.task_visits: dict[str, dict[str, int]] = {k: {} for k in self.buckets}
        self.cognitive_contrast_share = max(0.0, min(1.0, float(cognitive_contrast_share)))
        self.pending_contrast_partners: list[tuple[str, str]] = []  # [(rubric_kind, partner_task_id)]

        # Curriculum v2 frontier & rotating-breadth state (default-on; --no-curriculum-v2 opts out).
        self.curriculum_v2 = bool(curriculum_v2)
        self.curriculum_config: dict[str, Any] = rl_curriculum.policy_options(
            dict(curriculum_config) if curriculum_config is not None else dict(rl_curriculum.DEFAULT)
        )
        self.curriculum_round_size = max(2, int(curriculum_round_size))
        self.curriculum_stats: dict[str, dict[str, dict[str, Any]]] = {k: {} for k in self.buckets}
        self._curriculum_queues: dict[str, list[tuple[int, bool]]] = {k: [] for k in self.buckets}
        self._practice_since_breadth: dict[str, int] = {k: 0 for k in self.buckets}
        self._curriculum_views: dict[str, list[dict[str, Any]]] = {
            k: [_curriculum_case_view(row, idx, k) for idx, row in enumerate(rows)]
            for k, rows in self.buckets.items()
        }

        # Targeted weakness replay tracker (default-on; --no-weakness-replay opts out).
        self.excluded: frozenset[str] = frozenset(str(x) for x in excluded if x)
        self.weakness_replay = bool(weakness_replay)
        self.weakness_replay_share = max(0.0, min(1.0, float(weakness_replay_share)))
        self.weakness_tracker = WeaknessReplayTracker(excluded=self.excluded)
        self.weakness_replay_draws: int = 0
        self.curriculum_breadth_draws: int = 0
        # Unified domain-balanced Bernoulli-frontier sampler for evolve_swe & evolve_game_arena.
        self.domain_balanced_frontier: bool = bool(domain_balanced_frontier)
        self.frontier_sampler = DomainBalancedFrontierSampler(domain_weights=domain_weights)

        # Saturated-task auto-retirement (default: retire after 2 consecutive 100% all-pass draws; 0 disables).
        self.retire_saturated_after: int = max(0, int(retire_saturated_after))
        self.consecutive_all_pass: dict[str, int] = {}
        self.retired_saturated_tasks: set[str] = set()

        # Bucket-level adaptive saturation throttling: downweights buckets whose recent groups are
        # mostly 100% all-pass (saturated easy) or ~0% pass (dead-end) without zeroing coverage.
        self.adaptive_bucket_weights: bool = bool(adaptive_bucket_weights)
        self.bucket_outcome_window: int = max(4, int(bucket_outcome_window))
        self.bucket_group_history: dict[str, list[dict[str, bool]]] = {k: [] for k in self.buckets}

        # Index all tasks and contrast partners across buckets.
        self._row_by_id: dict[str, dict[str, Any]] = {}
        self._bucket_by_id: dict[str, str] = {}
        contrast_groups: dict[str, list[tuple[str, str, dict[str, Any]]]] = {}
        for bkind, rows in self.buckets.items():
            eff_kind = 'natlang_grpo' if bkind == 'cognitive_contrasts' else bkind
            for row in rows:
                rid = str(row.get('id') or '')
                if rid:
                    self._row_by_id[rid] = row
                    self._bucket_by_id.setdefault(rid, bkind)
                    if bkind == 'cognitive_contrasts':
                        self._bucket_by_id[rid] = 'cognitive_contrasts'
                cmeta = extract_contrast_meta(row)
                if cmeta is not None:
                    contrast_groups.setdefault(cmeta['contrast_id'], []).append((cmeta['branch'], eff_kind, row))
        self.contrast_partner_of: dict[str, tuple[str, str]] = {}
        self.contrast_pairs: list[tuple[str, list[tuple[str, dict[str, Any]]]]] = []
        for cid, items in sorted(contrast_groups.items()):
            by_branch: dict[str, tuple[str, dict[str, Any]]] = {}
            for br, eff_kind, row in items:
                by_branch.setdefault(br, (eff_kind, row))
            if len(by_branch) >= 2:
                ordered = [by_branch[b] for b in sorted(by_branch)]
                self.contrast_pairs.append((cid, ordered))
                for idx_b, (_ek, row) in enumerate(ordered):
                    partner_kind, partner_row = ordered[(idx_b + 1) % len(ordered)]
                    self.contrast_partner_of[str(row['id'])] = (partner_kind, str(partner_row['id']))

        mix = dict(rubric_mix or {})
        if not mix:
            # Default-safe legacy schedule: plain natlang_grpo queue.
            self.active_mix: dict[str, float] = {'natlang_grpo': 1.0} if self.buckets.get('natlang_grpo') else {}
        else:
            avail = {k: float(w) for k, w in mix.items() if float(w) > 0.0 and self.buckets.get(k)}
            total = sum(avail.values())
            self.active_mix = {k: v / total for k, v in avail.items()} if total > 0.0 else {}

        if not self.active_mix:
            raise RuntimeError(
                f'No eligible non-held tasks available for requested rubric_mix={mix!r}; '
                f'bucket sizes={{k: len(v) for k, v in buckets.items()}}'
            )

    @staticmethod
    def _task_key(kind: str, idx: int, row: Mapping[str, Any]) -> str:
        return str(row.get('id') or row.get('task_id') or f'{kind}:{idx}')

    def is_task_retired(self, task_id: str) -> bool:
        """Whether ``task_id`` has been auto-retired after consecutive 100% all-pass draws."""
        return self.retire_saturated_after > 0 and str(task_id) in self.retired_saturated_tasks

    def retired_saturated_count(self) -> int:
        return len(self.retired_saturated_tasks) if self.retire_saturated_after > 0 else 0

    def bucket_exhausted(self, kind: str) -> bool:
        pool = self.buckets.get(kind) or []
        if not pool:
            return True
        cap = self.bucket_max_epochs.get(kind)
        visits = self.task_visits.get(kind) or {}
        for idx, row in enumerate(pool):
            tkey = self._task_key(kind, idx, row)
            if self.is_task_retired(tkey):
                continue
            if cap is None or visits.get(tkey, 0) < cap:
                return False
        return True

    def exhausted_buckets(self) -> set[str]:
        return {k for k in self.active_mix if self.bucket_exhausted(k)}

    def effective_bucket_weight(self, kind: str) -> float:
        """Return effective draw weight for ``kind`` with rolling bucket-level saturation throttling."""
        base_w = float(self.active_mix.get(kind, 0.0))
        if base_w <= 0.0 or not self.adaptive_bucket_weights:
            return base_w
        hist = self.bucket_group_history.get(kind) or []
        if len(hist) < 4:
            return base_w
        n = float(len(hist))
        all_pass_rate = sum(1 for h in hist if h.get('all_pass')) / n
        any_pass_rate = sum(1 for h in hist if h.get('any_pass')) / n
        if all_pass_rate >= 0.75:
            return base_w * 0.25
        if any_pass_rate <= 0.125:
            return base_w * 0.35
        return base_w

    def effective_mix(self) -> dict[str, float]:
        """Return normalized active rubric sampling weights after bucket saturation throttling."""
        raw = {
            k: self.effective_bucket_weight(k)
            for k in sorted(self.active_mix)
            if not self.bucket_exhausted(k)
        }
        tot = sum(raw.values())
        if tot <= 0.0:
            return dict(self.active_mix)
        return {k: round(v / tot, 4) for k, v in raw.items()}

    def remaining_draws(self, kind: str) -> int | None:
        cap = self.bucket_max_epochs.get(kind)
        if cap is None:
            return None
        pool = self.buckets.get(kind) or []
        visits = self.task_visits.get(kind) or {}
        return sum(
            0 if self.is_task_retired(self._task_key(kind, idx, row))
            else max(0, cap - visits.get(self._task_key(kind, idx, row), 0))
            for idx, row in enumerate(pool)
        )

    def record_step_outcomes(
        self,
        episodes: Sequence[Mapping[str, Any]],
        *,
        step: int = 0,
    ) -> dict[str, Any]:
        """Update Curriculum v2 per-task stats (visit decay, frontiers, spread shift) and weakness replay."""
        by_bucket_task: dict[tuple[str, str], list[Mapping[str, Any]]] = {}
        for ep in episodes:
            tid = str(ep.get('task_id') or ep.get('id') or '')
            if not tid:
                continue
            bkind = str(ep.get('rubric_kind') or self._bucket_by_id.get(tid) or 'natlang_grpo')
            if bkind not in self.buckets:
                bkind = self._bucket_by_id.get(tid, 'natlang_grpo')
            if bkind in self.buckets:
                by_bucket_task.setdefault((bkind, tid), []).append(ep)

        touched_buckets: set[str] = set()
        newly_retired: list[str] = []
        for (bkind, tid), eps in by_bucket_task.items():
            scored = len(eps)
            if scored <= 0:
                continue
            passes = [1.0 if (bool(e.get('passed')) and not bool(e.get('timed_out'))) else 0.0 for e in eps]
            rewards = [float(e.get('reward') or 0.0) for e in eps]
            mean_val = sum(passes) / float(scored)
            all_passed = all(p >= 1.0 for p in passes)
            has_spread = (0.0 < mean_val < 1.0) or ((max(rewards) - min(rewards)) > 1e-4)
            bstats = self.curriculum_stats.setdefault(bkind, {})
            prior_obs = dict(bstats.get(tid) or {})
            if 'consecutive_all_pass' not in prior_obs and tid in self.consecutive_all_pass:
                prior_obs['consecutive_all_pass'] = int(self.consecutive_all_pass[tid])
            visit_info = rl_curriculum.record_visit(prior_obs or None, int(step))
            sat_info = rl_curriculum.record_saturation(
                prior_obs or None,
                all_passed=all_passed,
                round_number=int(step),
                retire_after=self.retire_saturated_after,
            )
            bstats[tid] = {
                'task_id': tid,
                'scored': int(scored),
                'mean': float(mean_val),
                'spread': bool(has_spread),
                'observed_round': int(step),
                **visit_info,
                **sat_info,
            }
            streak = int(sat_info['consecutive_all_pass'])
            if streak > 0:
                self.consecutive_all_pass[tid] = streak
            else:
                self.consecutive_all_pass.pop(tid, None)
            if sat_info['retired_saturated']:
                if tid not in self.retired_saturated_tasks:
                    newly_retired.append(tid)
                self.retired_saturated_tasks.add(tid)
            else:
                self.retired_saturated_tasks.discard(tid)
            bhist = self.bucket_group_history.setdefault(bkind, [])
            bhist.append({
                'all_pass': bool(all_passed),
                'any_pass': bool(any(p >= 1.0 for p in passes)),
                'mixed': bool(0.0 < mean_val < 1.0),
            })
            if len(bhist) > self.bucket_outcome_window:
                del bhist[:-self.bucket_outcome_window]
            touched_buckets.add(bkind)

        # Invalidate buffered practice selections so next draw immediately reflects updated family frontiers.
        # Cursors only advance when rotating-breadth items are actually drawn, so no breadth row is skipped.
        for bkind in touched_buckets:
            self._curriculum_queues[bkind] = []

        weak_recorded = self.weakness_tracker.record_episodes(episodes, excluded=self.excluded, step=step)
        if self.domain_balanced_frontier:
            self.frontier_sampler.record_episodes(episodes)
        return {
            'updated_tasks': len(by_bucket_task),
            'touched_buckets': sorted(touched_buckets),
            'newly_retired_tasks': sorted(newly_retired),
            'retired_saturated_total': self.retired_saturated_count(),
            'weakness_episodes_recorded': weak_recorded,
            'weak_families': self.weakness_tracker.weak_families(),
        }

    def _refill_curriculum_queue(self, kind: str) -> list[tuple[int, bool]]:
        pool = self.buckets.get(kind) or []
        views = self._curriculum_views.get(kind) or []
        if not pool or not views:
            return []
        cap = self.bucket_max_epochs.get(kind)
        visits = self.task_visits.get(kind) or {}
        exclude_ids: set[str] = set(self.excluded)
        if self.retire_saturated_after > 0:
            exclude_ids.update(self.retired_saturated_tasks)
        eligible_count = 0
        for idx, row in enumerate(pool):
            tkey = self._task_key(kind, idx, row)
            if (
                self.is_task_retired(tkey)
                or (cap is not None and visits.get(tkey, 0) >= cap)
                or rl_curriculum.selection_refusal(views[idx]) is not None
            ):
                exclude_ids.add(views[idx]['id'])
            else:
                eligible_count += 1
        if eligible_count <= 0:
            return []
        round_rows = min(eligible_count, max(1, self.curriculum_round_size))
        budget = {
            'rows': round_rows,
            'offset': int(self.cursors[kind]) % len(pool),
            'group': 2,
        }
        stats_list = list((self.curriculum_stats.get(kind) or {}).values())
        chosen = rl_curriculum.select_tasks(
            views,
            stats_list,
            budget,
            curriculum=self.curriculum_config,
            exclude_ids=exclude_ids or None,
            retire_saturated_after=self.retire_saturated_after,
        )
        if not chosen:
            return []
        b_count = min(
            len(chosen),
            max(1, math.ceil(len(chosen) * float(self.curriculum_config['breadth_fraction']))),
        )
        split_at = len(chosen) - b_count
        queue = [(int(item['row']), i >= split_at) for i, item in enumerate(chosen)]
        self._curriculum_queues[kind] = queue
        return queue

    def _draw_from_bucket_curriculum_v2(self, kind: str) -> dict[str, Any] | None:
        pool = self.buckets.get(kind) or []
        if not pool:
            return None
        n = len(pool)
        cap = self.bucket_max_epochs.get(kind)
        visits = self.task_visits.setdefault(kind, {})
        breadth_frac = float(self.curriculum_config.get('breadth_fraction', 0.25))
        practice_before_breadth = max(0, int(round(1.0 / max(1e-6, breadth_frac))) - 1)

        for _attempt in range(2):
            queue = self._curriculum_queues.get(kind) or []
            if not queue:
                queue = self._refill_curriculum_queue(kind)
            if not queue:
                return None
            # Enforce rotating-breadth cadence even when a bucket draws 1-2 tasks per step.
            pick_pos = 0
            if self._practice_since_breadth.get(kind, 0) >= practice_before_breadth:
                for q_idx, (_r_idx, is_b) in enumerate(queue):
                    if is_b:
                        pick_pos = q_idx
                        break
            while queue:
                if pick_pos >= len(queue):
                    pick_pos = 0
                row_idx, is_breadth = queue.pop(pick_pos)
                pick_pos = 0
                if not (0 <= row_idx < n):
                    continue
                row = pool[row_idx]
                tkey = self._task_key(kind, row_idx, row)
                if self.is_task_retired(tkey):
                    continue
                if cap is not None and visits.get(tkey, 0) >= cap:
                    continue
                if cap is not None:
                    visits[tkey] = visits.get(tkey, 0) + 1
                if is_breadth:
                    self.cursors[kind] = (row_idx + 1) % n
                    self._practice_since_breadth[kind] = 0
                    self.curriculum_breadth_draws += 1
                else:
                    self._practice_since_breadth[kind] = self._practice_since_breadth.get(kind, 0) + 1
                return row
        return None

    def _maybe_downweight_saturated_family(
        self,
        kind: str,
        picked: dict[str, Any],
    ) -> dict[str, Any]:
        """Downweight draws from saturated (<10%-pass or >90%-pass) families when non-saturated tasks exist."""
        if not self.weakness_replay or kind not in CURRICULUM_V2_BUCKETS:
            return picked
        fam = _extract_task_family(picked, fallback=kind) or kind
        sat_w = self.weakness_tracker.family_saturation_weight(fam)
        if sat_w >= 0.5 or self.rng.random() < sat_w:
            return picked
        pool = self.buckets.get(kind) or []
        cap = self.bucket_max_epochs.get(kind)
        visits = self.task_visits.setdefault(kind, {})
        picked_key = str(picked.get('id') or picked.get('task_id') or '')
        alternatives: list[tuple[float, int, dict[str, Any]]] = []
        for idx, row in enumerate(pool):
            tkey = self._task_key(kind, idx, row)
            if tkey == picked_key or self.is_task_retired(tkey):
                continue
            if cap is not None and visits.get(tkey, 0) >= cap:
                continue
            rfam = _extract_task_family(row, fallback=kind) or kind
            rw = self.weakness_tracker.family_saturation_weight(rfam)
            if rw >= 0.5:
                v_cnt = visits.get(tkey, 0)
                alternatives.append((rw / (1.0 + 0.5 * v_cnt), idx, row))
        if not alternatives:
            return picked
        # Refund the visit on the skipped saturated-family task and consume on the frontier alternative.
        if cap is not None and picked_key and visits.get(picked_key, 0) > 0:
            visits[picked_key] = visits[picked_key] - 1
        alternatives.sort(key=lambda item: (-item[0], item[1]))
        top_band = alternatives[: min(8, len(alternatives))]
        chosen = self.rng.choice(top_band) if len(top_band) > 1 else top_band[0]
        if self._consume_task_visit(kind, chosen[2]):
            return chosen[2]
        if cap is not None and picked_key:
            visits[picked_key] = visits.get(picked_key, 0) + 1
        return picked

    def _draw_from_bucket(self, kind: str) -> dict[str, Any] | None:
        pool = self.buckets.get(kind) or []
        if not pool:
            return None
        cap = self.bucket_max_epochs.get(kind)
        visits = self.task_visits.setdefault(kind, {})

        # Unified domain-balanced Bernoulli-frontier selector for evolve_swe & evolve_game_arena:
        # enforces domain balance (preventing single-domain hijacking) and weights parent families by 4p(1-p).
        if self.domain_balanced_frontier and kind in ('evolve_swe', 'evolve_game_arena'):
            retired_set = (
                frozenset(self.retired_saturated_tasks)
                if self.retire_saturated_after > 0
                else frozenset()
            )
            picked_pair = self.frontier_sampler.select_candidate(
                pool,
                excluded=self.excluded,
                retired=retired_set,
                visits=visits,
                cap=cap,
                rng=self.rng,
            )
            if picked_pair is not None:
                _p_idx, p_row = picked_pair
                if self._consume_task_visit(kind, p_row):
                    return dict(p_row) if not isinstance(p_row, dict) else p_row

        # Targeted weakness replay (Item 4): prioritize frontier-band sibling tasks (peaking at 25-75% fail rate).
        if (
            self.weakness_replay
            and self.weakness_replay_share > 0.0
            and kind in CURRICULUM_V2_BUCKETS
            and self.weakness_tracker.has_weaknesses()
            and self.rng.random() < self.weakness_replay_share
        ):
            weak_excl = (
                self.excluded | frozenset(self.retired_saturated_tasks)
                if self.retire_saturated_after > 0
                else self.excluded
            )
            weak_pick = self.weakness_tracker.select_weakness_candidate(
                pool,
                kind=kind,
                excluded=weak_excl,
                visits=visits,
                cap=cap,
                rng=self.rng,
            )
            if weak_pick is not None:
                _w_idx, w_row = weak_pick
                if self._consume_task_visit(kind, w_row):
                    self.weakness_replay_draws += 1
                    return w_row

        # Curriculum v2 frontier & rotating-breadth selector (Item 2; default-on across active buckets).
        if self.curriculum_v2 and kind in CURRICULUM_V2_BUCKETS:
            picked = self._draw_from_bucket_curriculum_v2(kind)
            if picked is not None:
                return self._maybe_downweight_saturated_family(kind, picked)

        # Legacy sequential cursor draw (used when --no-curriculum-v2 or non-curriculum buckets).
        n = len(pool)
        start = self.cursors[kind] % n
        for offset in range(n):
            idx = (start + offset) % n
            row = pool[idx]
            tkey = self._task_key(kind, idx, row)
            if self.is_task_retired(tkey):
                continue
            if cap is None or visits.get(tkey, 0) < cap:
                if cap is not None:
                    visits[tkey] = visits.get(tkey, 0) + 1
                self.cursors[kind] = (idx + 1) % n
                return self._maybe_downweight_saturated_family(kind, row)
        return None

    def _consume_task_visit(self, kind: str, row: Mapping[str, Any]) -> bool:
        """Check and record one epoch visit for ``row`` in ``kind`` (returns False if at cap)."""
        cap = self.bucket_max_epochs.get(kind)
        if cap is None:
            return True
        tkey = str(row.get('id') or row.get('task_id') or '')
        if not tkey:
            return True
        visits = self.task_visits.setdefault(kind, {})
        if visits.get(tkey, 0) >= cap:
            return False
        visits[tkey] = visits.get(tkey, 0) + 1
        return True

    def next_batch(self, count: int) -> list[tuple[str, dict[str, Any]]]:
        all_kinds = sorted(self.active_mix.keys())
        cog_pool = self.buckets.get('cognitive_contrasts') or []
        batch: list[tuple[str, dict[str, Any]]] = []
        while len(batch) < int(count):
            if self.pending_contrast_partners:
                pkind, pid = self.pending_contrast_partners.pop(0)
                if self.is_task_retired(pid):
                    continue
                prow = self._row_by_id.get(pid)
                visit_bucket = self._bucket_by_id.get(pid, pkind)
                if prow is not None and self._consume_task_visit(visit_bucket, prow):
                    batch.append((pkind, prow))
                    continue
                continue
            elig_kinds = [k for k in all_kinds if not self.bucket_exhausted(k)]
            if not elig_kinds:
                break
            elig_weights = [self.effective_bucket_weight(k) for k in elig_kinds]
            if sum(elig_weights) <= 0.0:
                elig_weights = [self.active_mix[k] for k in elig_kinds]
            kind = elig_kinds[0] if len(elig_kinds) == 1 else self.rng.choices(elig_kinds, weights=elig_weights, k=1)[0]
            if (
                kind == 'natlang_grpo'
                and cog_pool
                and self.cognitive_contrast_share > 0.0
                and not self.bucket_exhausted('cognitive_contrasts')
                and self.rng.random() < self.cognitive_contrast_share
            ):
                if self.contrast_pairs:
                    picked_pair = None
                    for offset in range(len(self.contrast_pairs)):
                        p_idx = (self.cursors['cognitive_contrasts'] + offset) % len(self.contrast_pairs)
                        _cid, pair_sides = self.contrast_pairs[p_idx]
                        eff_k0, row0 = pair_sides[0]
                        if self.is_task_retired(str(row0.get('id') or '')):
                            continue
                        if self._consume_task_visit('cognitive_contrasts', row0):
                            self.cursors['cognitive_contrasts'] = (p_idx + 1) % len(self.contrast_pairs)
                            picked_pair = pair_sides
                            break
                    if picked_pair is not None:
                        eff_kind, chosen = picked_pair[0]
                        if len(picked_pair) >= 2:
                            partner = (picked_pair[1][0], str(picked_pair[1][1]['id']))
                            if partner not in self.pending_contrast_partners:
                                self.pending_contrast_partners.append(partner)
                        batch.append((eff_kind, chosen))
                        continue
                drawn_cog = self._draw_from_bucket('cognitive_contrasts')
                if drawn_cog is not None:
                    chosen = drawn_cog
                    eff_kind = 'natlang_grpo'
                else:
                    drawn = self._draw_from_bucket(kind)
                    if drawn is None:
                        continue
                    chosen = drawn
                    eff_kind = kind
            else:
                drawn = self._draw_from_bucket(kind)
                if drawn is None:
                    continue
                chosen = drawn
                eff_kind = kind
            batch.append((eff_kind, chosen))
            if self.cognitive_contrast_share > 0.0:
                partner = self.contrast_partner_of.get(str(chosen.get('id') or ''))
                if partner is not None and partner not in self.pending_contrast_partners:
                    self.pending_contrast_partners.append(partner)
        return batch

    def advance(self, count: int) -> None:
        """Deterministically fast-forward ``count`` task draws (used when resuming without a saved scheduler state)."""
        if int(count) > 0:
            self.next_batch(int(count))

    def state_dict(
        self,
        *,
        step: int = 0,
        hindsight_bank: HindsightHintBank | None = None,
    ) -> dict[str, Any]:
        """Serialize cursors, Curriculum v2 stats/queues, weakness state, hindsight bank, visit counts, and exact RNG state."""
        ver, internal, gauss = self.rng.getstate()
        out: dict[str, Any] = {
            'schema': 'natlang.tinker-scheduler-state/1',
            'step': int(step),
            'cursors': {k: int(v) for k, v in self.cursors.items()},
            'active_mix': dict(self.active_mix),
            'bucket_max_epochs': {k: int(v) for k, v in self.bucket_max_epochs.items()},
            'task_visits': {k: {str(tk): int(cnt) for tk, cnt in v.items()} for k, v in self.task_visits.items() if v},
            'exhausted_buckets': sorted(self.exhausted_buckets()),
            'pending_contrast_partners': [[k, pid] for k, pid in self.pending_contrast_partners],
            'curriculum_v2': bool(self.curriculum_v2),
            'curriculum_stats': {
                k: {tid: dict(obs) for tid, obs in bstats.items()}
                for k, bstats in self.curriculum_stats.items()
                if bstats
            },
            'curriculum_queues': {
                k: [[int(r_idx), bool(is_b)] for r_idx, is_b in q]
                for k, q in self._curriculum_queues.items()
                if q
            },
            'practice_since_breadth': {k: int(v) for k, v in self._practice_since_breadth.items() if v},
            'weakness_replay': bool(self.weakness_replay),
            'weakness_state': self.weakness_tracker.state_dict(),
            'domain_balanced_frontier': bool(self.domain_balanced_frontier),
            'frontier_sampler_state': self.frontier_sampler.state_dict(),
            'retire_saturated_after': int(self.retire_saturated_after),
            'consecutive_all_pass': {
                str(tid): int(cnt) for tid, cnt in sorted(self.consecutive_all_pass.items()) if int(cnt) > 0
            },
            'retired_saturated_tasks': sorted(self.retired_saturated_tasks),
            'adaptive_bucket_weights': bool(self.adaptive_bucket_weights),
            'bucket_group_history': {
                k: list(v[-self.bucket_outcome_window:])
                for k, v in sorted(self.bucket_group_history.items())
                if v
            },
            'rng_state': [int(ver), [int(x) for x in internal], gauss],
        }
        if hindsight_bank is not None:
            out['hindsight_bank'] = hindsight_bank.state_dict()
        return out

    def load_state_dict(
        self,
        state: Mapping[str, Any],
        *,
        hindsight_bank: HindsightHintBank | None = None,
    ) -> int:
        """Restore scheduler state, falling back seamlessly on legacy ``scheduler-state-*.json`` files."""
        if state.get('schema') != 'natlang.tinker-scheduler-state/1':
            raise ValueError(f'Unexpected scheduler state schema: {state.get("schema")!r}')
        saved_cursors = state.get('cursors') or {}
        for k in self.cursors:
            if k in saved_cursors and self.buckets.get(k):
                self.cursors[k] = int(saved_cursors[k]) % len(self.buckets[k])
        saved_visits = state.get('task_visits')
        if isinstance(saved_visits, Mapping):
            for k in self.buckets:
                raw_v = saved_visits.get(k)
                if isinstance(raw_v, Mapping):
                    self.task_visits[k] = {str(tk): max(0, int(cnt)) for tk, cnt in raw_v.items()}
                else:
                    self.task_visits[k] = {}
        saved_partners = state.get('pending_contrast_partners')
        if isinstance(saved_partners, list):
            self.pending_contrast_partners = [
                (str(item[0]), str(item[1]))
                for item in saved_partners
                if isinstance(item, (list, tuple)) and len(item) == 2 and str(item[1]) in self._row_by_id
            ]
        # Curriculum v2 state (optional for seamless backward-compatible resume from legacy state files).
        self.curriculum_stats = {k: {} for k in self.buckets}
        saved_cstats = state.get('curriculum_stats')
        if isinstance(saved_cstats, Mapping):
            for k in self.buckets:
                raw_cs = saved_cstats.get(k)
                if isinstance(raw_cs, Mapping):
                    self.curriculum_stats[k] = {
                        str(tid): dict(obs) for tid, obs in raw_cs.items() if isinstance(obs, Mapping)
                    }
        self._curriculum_queues = {k: [] for k in self.buckets}
        saved_cqueues = state.get('curriculum_queues')
        if isinstance(saved_cqueues, Mapping):
            for k in self.buckets:
                n = len(self.buckets[k])
                raw_q = saved_cqueues.get(k)
                if isinstance(raw_q, list):
                    self._curriculum_queues[k] = [
                        (int(item[0]), bool(item[1]))
                        for item in raw_q
                        if isinstance(item, (list, tuple)) and len(item) == 2 and 0 <= int(item[0]) < n
                    ]
        self._practice_since_breadth = {k: 0 for k in self.buckets}
        saved_psb = state.get('practice_since_breadth')
        if isinstance(saved_psb, Mapping):
            for k in self.buckets:
                if k in saved_psb:
                    self._practice_since_breadth[k] = max(0, int(saved_psb[k]))
        saved_weak = state.get('weakness_state')
        if isinstance(saved_weak, Mapping):
            self.weakness_tracker.load_state_dict(saved_weak)
        saved_fs = state.get('frontier_sampler_state')
        if isinstance(saved_fs, Mapping):
            self.frontier_sampler.load_state_dict(saved_fs)
        if hindsight_bank is not None:
            saved_hb = state.get('hindsight_bank')
            if isinstance(saved_hb, Mapping):
                hindsight_bank.load_state_dict(saved_hb)
        self.consecutive_all_pass = {}
        saved_cap = state.get('consecutive_all_pass')
        if isinstance(saved_cap, Mapping):
            for tid, cnt in saved_cap.items():
                ival = max(0, int(cnt))
                if ival > 0:
                    self.consecutive_all_pass[str(tid)] = ival
        # Also recover consecutive_all_pass from curriculum_stats if saved_cap was absent.
        if not self.consecutive_all_pass:
            for bstats in self.curriculum_stats.values():
                for tid, obs in bstats.items():
                    c_val = obs.get('consecutive_all_pass')
                    if isinstance(c_val, int) and not isinstance(c_val, bool) and c_val > 0:
                        self.consecutive_all_pass[str(tid)] = c_val
        self.retired_saturated_tasks = set()
        saved_retired = state.get('retired_saturated_tasks')
        if isinstance(saved_retired, list):
            self.retired_saturated_tasks.update(str(x) for x in saved_retired if x)
        if self.retire_saturated_after > 0:
            for tid, cnt in self.consecutive_all_pass.items():
                if cnt >= self.retire_saturated_after:
                    self.retired_saturated_tasks.add(tid)
        self.bucket_group_history = {k: [] for k in self.buckets}
        saved_bgh = state.get('bucket_group_history')
        if isinstance(saved_bgh, Mapping):
            for k in self.buckets:
                raw_bh = saved_bgh.get(k)
                if isinstance(raw_bh, list):
                    self.bucket_group_history[k] = [
                        {
                            'all_pass': bool(item.get('all_pass')),
                            'any_pass': bool(item.get('any_pass')),
                            'mixed': bool(item.get('mixed')),
                        }
                        for item in raw_bh[-self.bucket_outcome_window:]
                        if isinstance(item, Mapping)
                    ]
        rs = state.get('rng_state')
        if isinstance(rs, (list, tuple)) and len(rs) == 3:
            self.rng.setstate((int(rs[0]), tuple(int(x) for x in rs[1]), rs[2]))
        return int(state.get('step', 0))


# --------------------------------------------------------------------------- Scoring & Advanced Rubric Evaluators


def extract_rollout_score(
    scored_row: Mapping[str, Any] | None,
    *,
    any_truncated: bool = False,
    reward_mode: str = 'bounded-graded',
    max_partial_credit: float = 0.4,
) -> tuple[str, float, bool, bool]:
    """Parse ``task_rollouts.score`` row into ``(outcome, eff_reward, passed, timed_out)``."""
    outcome, score = score_episode_by_rubric(
        'natlang_grpo',
        scored_row=scored_row,
        any_truncated=any_truncated,
        reward_mode=reward_mode,
        max_partial_credit=max_partial_credit,
    )
    return outcome, float(score.reward), bool(score.passed), bool(score.timed_out)


_FENCED_CODE_RE = re.compile(r'```(?:nl|natlang|ts|typescript|js|javascript)?\s*\n(.*?)```', re.DOTALL)


def extract_authored_program_source(
    scored_row: Mapping[str, Any] | None,
    turns: Sequence[Mapping[str, Any]],
) -> str:
    """Extract the authored ``.nl`` / Natlang program text from an authoring episode's files or turns."""
    # 1. Prefer .nl files written into the workspace outcome if present.
    if isinstance(scored_row, Mapping):
        for key in ('authored_program', 'program_source'):
            val = scored_row.get(key)
            if isinstance(val, str) and val.strip():
                return val
        out_files = scored_row.get('files')
        if isinstance(out_files, Mapping):
            nl_parts = [str(v) for k, v in sorted(out_files.items()) if str(k).endswith('.nl') and isinstance(v, str)]
            if nl_parts:
                return '\n\n'.join(nl_parts)

    # 2. Scan turns in reverse for write_file(.nl) / return_result / fenced code / final content.
    for t in reversed(list(turns)):
        target = t.get('target') or t.get('assistant_message') or {}
        if not isinstance(target, Mapping):
            continue
        for tc in reversed(list(target.get('tool_calls') or ())):
            fn = tc.get('function') if isinstance(tc, Mapping) and isinstance(tc.get('function'), Mapping) else {}
            name = str(fn.get('name') or '')
            raw_args = fn.get('arguments')
            args: dict[str, Any] = {}
            if isinstance(raw_args, Mapping):
                args = dict(raw_args)
            elif isinstance(raw_args, str):
                try:
                    parsed = json.loads(raw_args)
                    if isinstance(parsed, Mapping):
                        args = dict(parsed)
                except (ValueError, TypeError):
                    pass
            if name == 'write_file' and str(args.get('path') or '').endswith('.nl') and isinstance(args.get('content'), str):
                return args['content']
            if name == 'return_result':
                val = args.get('value')
                if isinstance(val, str) and val.strip():
                    return val
                if isinstance(val, Mapping):
                    for k in ('program', 'source', 'code', 'nl'):
                        if isinstance(val.get(k), str) and val[k].strip():
                            return val[k]
        content = str(target.get('content') or '').strip()
        if content:
            m = _FENCED_CODE_RE.search(content)
            return m.group(1).strip() if m else content
    return ''


def _case_outcome(row):
    outcome = row.get('outcome')
    reward = row.get('reward') or {}
    return {
        'passed': bool(not row.get('unscored') and (outcome == 'task_success' or reward.get('quality') == 1)),
        'timed_out': outcome in ('timeout', 'timed_out', 'budget_exhaustion'),
        'crashed': bool(not row or row.get('unscored')),
        'silent_failure': bool(row.get('silent_failure')),
        'critical_violation': bool(row.get('critical_violation')),
        'used_neuralese': bool(row.get('neuralese_exchanges')),
        'compaction_used': bool(row.get('compaction_used')),
    }


def export_case_kb_samples(row, path, workflow_id, case_id, jobs):
    import inspect
    from natlang_neuralese.compiler.kb_overlay import (
        SeesawKBRolloutExporter,
        export_seesaw_kb_rl_rollout,
        training_split,
    )
    from natlang_neuralese.rl.workflow_rubric import CaseResult, score_workflow_executor_case
    from natlang_neuralese.common.jsonio import read_jsonl

    # Fail closed on hidden/eval splits before inspecting trace entries.
    norm_split = training_split(row.get('split'))
    exporter = SeesawKBRolloutExporter(path)
    traces = list(jobs.glob('*.trace.jsonl'))
    if len(traces) > 1:
        raise ValueError('Expected one execution trace per scored student case.')
    allowed_keys = set(inspect.signature(export_seesaw_kb_rl_rollout).parameters) - {
        'workflow_id', 'group', 'split', 'reward',
    }
    reward_val = score_workflow_executor_case(CaseResult(case_id, workflow_id, **_case_outcome(row)))
    for event in read_jsonl(traces[0]) if traces else ():
        if event.get('kind') != 'jit_compile_bound':
            continue
        vroll = event.get('variational_rollout') or event.get('variationalRollout')
        if not isinstance(vroll, Mapping):
            continue
        for entry in vroll.get('entries') or ():
            if not isinstance(entry, Mapping):
                continue
            filtered = {k: v for k, v in entry.items() if k in allowed_keys}
            sample_var = bool(filtered.get('sample_variational', True))
            if sample_var and filtered.get('old_log_q') is None:
                continue
            if not sample_var and filtered.get('old_ret_log_p') is None:
                continue
            exporter.append(
                **filtered,
                workflow_id=workflow_id,
                group=case_id,
                split=norm_split,
                reward=reward_val,
            )
    return exporter.exported_count


def _default_eval_authored_confirmation_split(
    task_row: Mapping[str, Any],
    authored_program: str,
    gdir: Path,
    proxy: TinkerSamplingProxy,
    sample_idx: int,
    *,
    case_seconds: int = 240,
    max_model_requests: int = 20,
    temperature: float = 0.2,
    top_p: float = 0.95,
    seed_base: int = 9000,
    collect_student: bool = False,
) -> dict[str, Any]:
    """Run an authored ``.nl`` program on hidden ``confirmation_cases`` (and optional ``dev_cases`` telemetry)."""
    from natlang_neuralese.common.jsonio import read_jsonl
    from natlang_neuralese.rl import task_rollouts

    sem = task_row.get('semantics') if isinstance(task_row.get('semantics'), Mapping) else {}
    conf_cases = list(task_row.get('confirmation_cases') or sem.get('confirmation_cases') or ())
    dev_cases = list(task_row.get('dev_cases') or sem.get('dev_cases') or ())
    program_path = str(task_row.get('program_file') or sem.get('program_file') or 'main.nl')

    if not authored_program.strip():
        return {
            'confirmation_passed': 0,
            'confirmation_total': len(conf_cases),
            'dev_passed': 0 if dev_cases else None,
            'dev_total': len(dev_cases) if dev_cases else None,
            'program_chars': 0,
            'outcome': 'empty_authored_program',
        }

    outcomes = {}
    student_outcomes = {}
    student_turns = []
    train_cases = list(task_row.get('student_train_cases') or sem.get('student_train_cases') or ())
    if train_cases:
        from natlang_neuralese.rl.held_eval import _row_groups
        protected = {key for c in conf_cases for key in _row_groups(c) | {c.get('id')} if key}
        if any(protected.intersection(_row_groups(c) | {c.get('id')}) for c in train_cases):
            raise ValueError('Student and confirmation cases must have separate IDs and source groups.')

    def _run_split(split_name: str, cases: list[dict[str, Any]]) -> tuple[int, int]:
        if not cases:
            return 0, 0
        sdir = gdir / f'author_eval_s{sample_idx:02d}_{split_name}'
        sdir.mkdir(parents=True, exist_ok=True)
        bound_cases: list[dict[str, Any]] = []
        for c_idx, c in enumerate(cases):
            cc = json.loads(json.dumps(c))
            c_sem = cc.setdefault('semantics', {})
            c_files = dict(c_sem.get('files') or {})
            c_files[program_path] = authored_program
            c_sem['files'] = c_files
            if not cc.get('id'):
                cc['id'] = f"{task_row.get('id', 'author')}:{split_name}:{c_idx}"
            if split_name == 'student_train' and cc.get('split') != split_name:
                raise ValueError('Student cases require the student_train split.')
            bound_cases.append(cc)
        if len({c['id'] for c in bound_cases}) != len(bound_cases):
            raise ValueError('Duplicate case IDs in workflow split.')
        (sdir / 'cases.jsonl').write_text(
            ''.join(json.dumps(c, ensure_ascii=False) + '\n' for c in bound_cases),
            encoding='utf-8',
        )
        task_rollouts.prepare(SimpleNamespace(
            cases=sdir / 'cases.jsonl',
            out=sdir,
            rows=len(bound_cases),
            offset=0,
            group=2,
            temperature=max(0.05, float(temperature)),
            case_seconds=int(case_seconds),
            max_model_requests=int(max_model_requests),
            max_turns=int(max_model_requests),
            seed_base=int(seed_base) + sample_idx * 50,
            root_mode='student',
            match_seeds_from=None,
            policy_checkpoint_sha256=None,
        ))
        # Run 1 evaluation episode per confirmation case (sample 0 of each case).
        entries = [e for e in read_jsonl(sdir / 'queue.jsonl') if int(e.get('sample', 0)) == 0]
        (sdir / 'queue.jsonl').write_text(
            ''.join(json.dumps(e, sort_keys=True) + '\n' for e in entries),
            encoding='utf-8',
        )
        chat_cfg_path = sdir / 'chat-config.json'
        chat_cfg_path.write_text(json.dumps({'top_p': float(top_p)}) + '\n', encoding='utf-8')
        _, model_label = proxy.get_sampling_client()
        for e in entries:
            eval_ep_key = f'confirm_{gdir.name}_s{sample_idx:02d}_{split_name}_{e["key"]}'
            proxy.configure_episode(eval_ep_key, delegate_children=False)
            conf_retries = 0 if float(getattr(proxy, 'sample_timeout_s', 0.0) or 0.0) > 0.0 else 1
            e_run = dict(e, prompt_rendering='full', context_tokens=60000, request_retries=conf_retries)
            qf = sdir / f"{e['key']}.queue.jsonl"
            jf = sdir / f"{e['key']}.journal.jsonl"
            lf = sdir / f"{e['key']}.log"
            qf.write_text(json.dumps(e_run, sort_keys=True) + '\n', encoding='utf-8')
            cmd = [
                sys.executable,
                str(REPO / 'scripts' / 'run_bonsai_queue.py'),
                str(qf),
                str(jf),
                '--runtime', str(REPO / 'ts-host'),
                '--model-concurrency', '1',
                '--server', f'http://127.0.0.1:{proxy.port}',
                '--chat-completions-url', proxy.episode_url(eval_ep_key),
                '--model-id', model_label,
                '--chat-request-config', str(chat_cfg_path),
            ]
            try:
                with lf.open('w', encoding='utf-8') as log_fh:
                    subprocess.run(cmd, cwd=str(REPO), stdout=log_fh, stderr=subprocess.STDOUT, timeout=case_seconds + 60)
            finally:
                if split_name == 'student_train':
                    turns, _ = proxy.pop_episode_captures(eval_ep_key)
                    student_turns.extend(dict(t, executor_case_id=e['task_id'], executor_split=split_name)
                                         for t in turns)
                else:
                    proxy.clear_captures(eval_ep_key)

        with (sdir / 'journal.jsonl').open('w', encoding='utf-8') as merged:
            for jf in sorted(sdir.glob('*.journal.jsonl')):
                if jf.name != 'journal.jsonl':
                    merged.write(jf.read_text(encoding='utf-8'))
        task_rollouts.score(sdir, sdir / 'rollouts.jsonl', neuralese_bonus=0.0, efficiency_weight=0.0)
        scored = list(read_jsonl(sdir / 'rollouts.jsonl')) if (sdir / 'rollouts.jsonl').exists() else []
        if split_name in ('confirm', 'student_train'):
            target = outcomes if split_name == 'confirm' else student_outcomes
            by_id = {r['task_id']: r for r in scored}
            jobs = {e['task_id']: Path(e['jobs']) for e in entries}
            for c in bound_cases:
                row = by_id.get(c['id'], {})
                target[c['id']] = _case_outcome(row)
                if split_name == 'student_train' and row and not row.get('unscored'):
                    export_case_kb_samples(row, gdir / 'kb-rollouts.jsonl', task_row['id'], c['id'], jobs[c['id']])
        passed_cnt = sum(
            1 for r in scored
            if not r.get('unscored') and (
                r.get('outcome') == 'task_success'
                or (isinstance(r.get('reward'), Mapping) and float(r['reward'].get('quality') or 0.0) >= 1.0)
            )
        )
        return passed_cnt, len(bound_cases)

    c_pass, c_tot = _run_split('confirm', conf_cases)
    if collect_student:
        _run_split('student_train', train_cases)
    d_pass, d_tot = _run_split('dev', dev_cases) if dev_cases else (None, None)
    return {
        'case_outcomes': outcomes,
        'student_outcomes': student_outcomes,
        'student_turns': student_turns,
        'confirmation_passed': c_pass,
        'confirmation_total': c_tot,
        'dev_passed': d_pass,
        'dev_total': d_tot,
        'program_chars': len(authored_program),
        'outcome': 'confirmation_pass' if (c_tot > 0 and c_pass == c_tot) else 'confirmation_partial',
    }


def is_librarian_kb_task(task_row: Mapping[str, Any]) -> bool:
    """Return True if ``task_row`` is a direct Librarian counterfactual KB lift task (not a ts-host world task)."""
    sem = task_row.get('semantics') if isinstance(task_row.get('semantics'), Mapping) else {}
    if sem.get('root') is not None:
        return False
    return bool(
        task_row.get('kb_task')
        or task_row.get('lesson')
        or task_row.get('source_text')
        or task_row.get('experience_text')
        or task_row.get('consumer_cases')
    )


def format_librarian_kb_messages(task_row: Mapping[str, Any]) -> list[dict[str, str]]:
    """Format the Librarian KB encoding / curation prompt for a counterfactual KB lift task."""
    lesson = str(
        task_row.get('lesson')
        or task_row.get('source_text')
        or task_row.get('experience_text')
        or task_row.get('prompt')
        or ''
    ).strip()
    neighbors = task_row.get('neighbors') or ()
    scope = str(task_row.get('scope') or 'natlang:global')
    lines = [
        'You are the Natlang Neuralese Knowledge-Base Librarian.',
        f'Scope: {scope}',
        'Choose ONE action on the first line (`SKIP`, `ADD_NEW`, `MERGE:<i>`, or `REPLACE:<i>`) and, unless `SKIP`, '
        'write a compact, reusable Neuralese KB entry on the following lines that helps a downstream consumer solve '
        'related unseen tasks without overfitting to one example or introducing regressions.',
        '',
        f'Observed trajectory / lesson:\n{lesson[:2400]}',
    ]
    if neighbors:
        lines.append('')
        lines.append('Nearest existing KB entries:')
        for i, nb in enumerate(neighbors):
            if isinstance(nb, Mapping):
                nb_text = str(nb.get('text') or nb.get('lesson') or '')[:300]
                sim = nb.get('similarity')
                lift = nb.get('ema_lift')
                meta = [f'sim={float(sim):.3f}'] if sim is not None else []
                if lift is not None:
                    meta.append(f'observed_lift={float(lift):+.3f}')
                tag = f' ({", ".join(meta)})' if meta else ''
                lines.append(f'[{i}]{tag} {nb_text}')
            else:
                lines.append(f'[{i}] {str(nb)[:300]}')
    return [
        {'role': 'system', 'content': 'Curate compact, high-lift Natlang Knowledge Base entries.'},
        {'role': 'user', 'content': '\n'.join(lines)},
    ]


def parse_librarian_response(text: str) -> tuple[str, str]:
    """Parse ``(action_label, kb_entry_text)`` from a Librarian completion."""
    raw = str(text or '').strip()
    if not raw:
        return 'SKIP', ''
    first, *rest = raw.splitlines()
    first_up = first.strip().upper()
    m = re.match(r'^(SKIP|ADD_NEW|MERGE:\d+|REPLACE:\d+)\b', first_up)
    if m:
        act = m.group(1)
        body = '\n'.join(rest).strip()
        if not body and len(first.strip()) > len(act):
            body = first.strip()[len(act):].lstrip(' :-')
        return act, body
    return 'ADD_NEW', raw


_THINK_TAG_RE = re.compile(r'<think>.*?</think>', re.DOTALL | re.IGNORECASE)
_FINAL_ANSWER_LINE_RE = re.compile(
    r'(?im)^(?:final\s+answer|answer|result|output)\s*[:=-]\s*(.+?)\s*$'
)


def _normalize_librarian_answer(text: str) -> str:
    """Normalize a final answer string for exact-oracle comparison (strips think tags, surrounding punctuation/space)."""
    s = _THINK_TAG_RE.sub(' ', str(text or '')).strip()
    s = re.sub(r'^["\'`*_\[\(]+|["\'`*_\.\!\?\,\;\:\]\)]+$', '', s).strip()
    return re.sub(r'\s+', ' ', s).lower()


def _librarian_answer_matches(reply: str, expected_answers: Sequence[str]) -> bool:
    """Exact, negation-safe answer checker for Librarian counterfactual consumer cases.

    Never treats raw substring occurrence inside arbitrary prose as correct (so e.g.
    ``"The answer is not Paris"`` never matches ``"Paris"``), and requires a non-empty expected target.
    """
    targets = [_normalize_librarian_answer(e) for e in expected_answers if _normalize_librarian_answer(e)]
    if not targets:
        raise ValueError('Librarian consumer case must provide a non-empty expected answer oracle')
    cleaned = _THINK_TAG_RE.sub(' ', str(reply or '')).strip()
    if not cleaned:
        return False
    # Check candidate answer spans: explicit "Answer: ..." / "Final answer: ..." lines, final non-empty line, whole reply
    candidates: list[str] = []
    explicit = _FINAL_ANSWER_LINE_RE.findall(cleaned)
    if explicit:
        candidates.append(explicit[-1])
    non_empty_lines = [ln.strip() for ln in cleaned.splitlines() if ln.strip()]
    if non_empty_lines:
        candidates.append(non_empty_lines[-1])
    candidates.append(cleaned)
    for cand in candidates:
        norm = _normalize_librarian_answer(cand)
        if not norm:
            continue
        if norm in targets:
            return True
    return False


def _default_eval_librarian_kb_lift(
    task_row: Mapping[str, Any],
    *,
    action: str,
    kb_entry_text: str,
    consumer_endpoint: str | None = None,
    consumer_model_id: str | None = None,
    http_fn: Callable[[str, Mapping[str, Any], float], dict[str, Any]] = _http_post_json,
    timeout_s: float = 90.0,
) -> dict[str, Any]:
    """Evaluate counterfactual KB lift on unseen ``consumer_cases`` against a shuffled/no-KB baseline.

    If ``action == 'SKIP'`` (or empty KB entry), returns zero lift with zero regressions (safe no-op).
    Otherwise evaluates each unseen consumer case with ``kb_entry_text`` vs a shuffled distractor / empty KB baseline
    through ``consumer_endpoint`` (local ``LFM3-1.7B``) and computes ``(pass_rate_with, pass_rate_without, regressions)``.
    Every consumer case MUST carry a non-empty exact-answer oracle (``expected`` or ``expected_answers``).
    """
    cases = list(task_row.get('consumer_cases') or task_row.get('confirmation_cases') or ())
    shuffled_text = str(task_row.get('shuffled_kb_text') or '')
    baseline_kind = 'shuffled_kb' if shuffled_text else 'no_kb'

    if action == 'SKIP' or not kb_entry_text.strip():
        base_rate = float(task_row.get('baseline_pass_rate') or 0.0)
        return {
            'pass_rate_with': base_rate,
            'pass_rate_without': base_rate,
            'regressions': 0,
            'baseline_kind': baseline_kind,
            'action': 'SKIP',
            'outcome': 'librarian_skip',
        }

    if not cases or not consumer_endpoint:
        raise RuntimeError(
            'Live Librarian counterfactual KB evaluation requires consumer_cases and --kb-consumer-endpoint '
            '(or an injected kb_lift_eval_fn).'
        )

    url = _normalize_chat_url(consumer_endpoint)

    def _case_targets(case: Mapping[str, Any]) -> list[str]:
        raw = case.get('expected_answers')
        if isinstance(raw, Sequence) and not isinstance(raw, (str, bytes)):
            out = [str(x).strip() for x in raw if str(x).strip()]
            if out:
                return out
        exp = str(case.get('expected') or '').strip()
        if exp:
            return [exp]
        raise ValueError(
            f"Librarian consumer case {case.get('id') or case.get('prompt', '')[:40]!r} is missing a non-empty "
            "'expected' (or 'expected_answers') oracle"
        )

    def _check_case(case: Mapping[str, Any], kb_context: str) -> bool:
        prompt = str(case.get('prompt') or case.get('question') or '')
        targets = _case_targets(case)
        sys_parts = ['Solve the task accurately and reply with the final answer concisely on the last line.']
        if kb_context.strip():
            sys_parts.append(f'Retrieved Neuralese KB note:\n{kb_context.strip()[:1600]}')
        payload: dict[str, Any] = {
            'messages': [
                {'role': 'system', 'content': '\n\n'.join(sys_parts)},
                {'role': 'user', 'content': prompt},
            ],
            'temperature': 0.0,
            'max_tokens': int(case.get('max_tokens') or 512),
            'stream': False,
        }
        if consumer_model_id:
            payload['model'] = consumer_model_id
        resp = http_fn(url, payload, timeout_s)
        ans = str((((resp.get('choices') or [{}])[0].get('message') or {}).get('content')) or '').strip()
        return _librarian_answer_matches(ans, targets)

    with_hits = 0
    without_hits = 0
    regressions = 0
    for case in cases:
        ok_without = _check_case(case, shuffled_text)
        ok_with = _check_case(case, kb_entry_text)
        without_hits += int(ok_without)
        with_hits += int(ok_with)
        if ok_without and not ok_with:
            regressions += 1
    n = max(1, len(cases))
    return {
        'pass_rate_with': with_hits / float(n),
        'pass_rate_without': without_hits / float(n),
        'regressions': regressions,
        'baseline_kind': baseline_kind,
        'action': action,
        'outcome': 'counterfactual_lift_scored',
    }


def run_librarian_kb_group(
    task_row: Mapping[str, Any],
    *,
    group_id: str,
    group_size: int,
    proxy: TinkerSamplingProxy,
    temperature: float = 1.0,
    top_p: float = 0.95,
    max_tokens: int = 1024,
    seed_base: int = 1000,
    kb_consumer_endpoint: str | None = None,
    kb_consumer_model_id: str | None = None,
    kb_lift_eval_fn: Callable[..., dict[str, Any]] | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Run ``group_size`` Librarian counterfactual KB lift episodes directly via ``TinkerSamplingProxy``."""
    messages = format_librarian_kb_messages(task_row)
    task_id = str(task_row.get('id') or task_row.get('task_id') or '')
    source_groups = task_row.get('source_groups')
    grpo_turns: list[dict[str, Any]] = []
    episodes_out: list[dict[str, Any]] = []

    for sample_idx in range(int(group_size)):
        ekey = f'kb-s{sample_idx:02d}'
        ep_key = f'{group_id}_{ekey}'
        proxy.configure_episode(ep_key, delegate_children=False)
        try:
            proxy._handle_chat_completion(
                ep_key,
                {
                    'messages': messages,
                    'temperature': float(temperature),
                    'top_p': float(top_p),
                    'max_tokens': int(max_tokens),
                    'seed': int(seed_base) + sample_idx,
                },
            )
            inkling_turns, _ = proxy.pop_episode_captures(ep_key)
        except Exception:
            inkling_turns, _ = proxy.pop_episode_captures(ep_key)

        any_trunc = any(bool(t.get('truncated')) for t in inkling_turns)
        timed_out_sample = (not inkling_turns) or any_trunc
        reply_text = ''
        if inkling_turns:
            reply_text = str((inkling_turns[-1].get('assistant_message') or {}).get('content') or '')
        action, kb_entry = parse_librarian_response(reply_text)

        if timed_out_sample:
            cf_res: dict[str, Any] = {
                'pass_rate_with': 0.0,
                'pass_rate_without': 0.0,
                'regressions': 0,
                'timed_out': True,
                'truncated': any_trunc,
                'action': action,
                'outcome': 'truncated' if any_trunc else 'timeout',
            }
        elif kb_lift_eval_fn is not None:
            cf_res = dict(kb_lift_eval_fn(task_row, action=action, kb_entry_text=kb_entry, sample_idx=sample_idx))
        else:
            cf_res = _default_eval_librarian_kb_lift(
                task_row,
                action=action,
                kb_entry_text=kb_entry,
                consumer_endpoint=kb_consumer_endpoint,
                consumer_model_id=kb_consumer_model_id,
            )

        outcome, rubric_score = score_episode_by_rubric(
            'counterfactual_lift',
            scored_row=None,
            any_truncated=any_trunc,
            counterfactual_result=cf_res,
        )
        p_toks = sum(int(t.get('prompt_tokens') or len(t.get('prompt_ids') or ())) for t in inkling_turns)
        c_toks = sum(int(t.get('completion_tokens') or len(t.get('completion_ids') or ())) for t in inkling_turns)
        rec_turns = [
            {
                **_executor_tags(t),
                'messages': t['messages'],
                'tools': t.get('tools'),
                'target': t['assistant_message'],
                'prompt_tokens': int(t.get('prompt_tokens') or len(t.get('prompt_ids') or ())),
                'completion_tokens': int(t.get('completion_tokens') or len(t.get('completion_ids') or ())),
                'actor_role': 'inkling',
                'invocation_role': 'root',
                'truncated': bool(t.get('truncated')),
            }
            for t in inkling_turns
        ]
        sig = extract_idiomatic_signals(rec_turns)

        episodes_out.append({
            'task_id': task_id,
            'task_family': str(task_row.get('family') or 'librarian_kb'),
            'rubric_kind': 'counterfactual_lift',
            'rubric_score': rubric_score,
            'source_groups': source_groups,
            'group_id': group_id,
            'episode_key': ekey,
            'full_episode_key': ep_key,
            'outcome': outcome,
            'reward': float(rubric_score.reward),
            'passed': bool(rubric_score.passed),
            'timed_out': bool(rubric_score.timed_out),
            'model_calls': len(rec_turns),
            'inkling_calls': len(rec_turns),
            'worker_calls': 0,
            'prompt_tokens': p_toks,
            'completion_tokens': c_toks,
            'total_tokens': p_toks + c_toks,
            'idiomatic_signals': sig.to_dict(),
            'librarian_action': action,
            'counterfactual_details': cf_res,
            'turns': rec_turns,
        })
        for t in inkling_turns:
            grpo_turns.append({
                'task_id': task_id,
                'source_groups': source_groups,
                'group_id': group_id,
                'episode_id': ep_key,
                'rubric_kind': 'counterfactual_lift',
                'prompt_ids': t['prompt_ids'],
                'completion_ids': t['completion_ids'],
                'sampling_logprobs': t['sampling_logprobs'],
                'reward': float(rubric_score.reward),
                'timed_out': bool(rubric_score.timed_out),
                'truncated': any_trunc,
            })

    return grpo_turns, episodes_out


# --------------------------------------------------------------------------- Real Natlang Task Execution


def is_memetic_world_task(task_row: Mapping[str, Any]) -> bool:
    """Return True if ``task_row`` is a ``memetic_improve`` task requiring a bound ``memetic-spec.json``."""
    sem = task_row.get('semantics')
    world = sem.get('world') if isinstance(sem, Mapping) else None
    return isinstance(world, Mapping) and str(world.get('kind') or '').strip() == 'memetic'


def bind_memetic_task_row(
    task_row: Mapping[str, Any],
    directory: Path,
    *,
    endpoint: str,
    sampling_config: Path,
    case_seconds: int = 600,
    layout: str = 'staged',
) -> dict[str, Any]:
    """Bind a ``memetic_improve`` row's episode spec into ``directory`` (mirrors ``grpo.py:_bind_memetic``).

    Raw memetic rows in ``cases.jsonl`` leave ``out``, ``endpoint``, ``runtime``, and ``sampling_config`` unset
    (``None``); running them unbound crashes ``memetic_workspace`` on ``Path(None)`` before a single model call.
    """
    import copy
    import hashlib
    from natlang_neuralese.rl.memetic_workspace import bind_layout

    if not endpoint or not str(endpoint).strip():
        raise ValueError(
            'Memetic counterfactual_lift tasks require a native-state endpoint '
            '(--native-state-endpoint, --kb-consumer-endpoint, --worker-endpoint, '
            '--memetic-llama-model, or --memetic-student-checkpoint) for memetic_workspace.guidance_binding.'
        )
    row = copy.deepcopy(dict(task_row))
    world = dict(row['semantics']['world'])
    spec_src = Path(world['task'])
    spec = json.loads(spec_src.read_text(encoding='utf-8'))
    spec.update(
        out=str(directory / 'memetic'),
        endpoint=_normalize_server_root_url(endpoint),
        runtime=str(REPO / 'ts-host'),
        sampling_config=str(sampling_config),
    )
    if spec.get('budget') and spec.get('eval'):
        seconds = int(case_seconds) if int(case_seconds or 0) > 0 else int(world.get('case_seconds') or 600)
        spec = bind_layout(spec, episode_seconds=seconds, layout=str(layout))
    directory.mkdir(parents=True, exist_ok=True)
    spec_path = directory / 'memetic-spec.json'
    spec_path.write_text(json.dumps(spec, ensure_ascii=False, sort_keys=True) + '\n', encoding='utf-8')
    world['task'] = str(spec_path)
    world['spec_sha256'] = hashlib.sha256(spec_path.read_bytes()).hexdigest()
    row['semantics']['world'] = world
    return row


def prepare_memetic_group(
    spec_path: Path,
    *,
    case_seconds: int = 600,
    env: Mapping[str, str] | None = None,
) -> dict[str, Any] | None:
    """Pre-run ``memetic_workspace prepare`` once per staged group so ``baseline-support`` never eats supervisor wall clock."""
    spec = json.loads(Path(spec_path).read_text(encoding='utf-8'))
    if spec.get('layout') != 'staged':
        return None
    out_dir = Path(str(spec['out']))
    out_dir.mkdir(parents=True, exist_ok=True)
    nested_s = int((spec.get('eval') or {}).get('case_seconds') or 60)
    prep_timeout = max(int(case_seconds), 3 * nested_s) + 120
    sub_env = dict(env) if env is not None else dict(os.environ)
    sub_env.setdefault('NATLANG_MEMETIC_PYTHON', sys.executable)
    extra_py = [str(REPO / 'training' / 'neuralese'), str(REPO)]
    cur_py = sub_env.get('PYTHONPATH', '')
    sub_env['PYTHONPATH'] = os.pathsep.join([p for p in (*extra_py, cur_py) if p])
    cmd = [
        sys.executable,
        '-m',
        'natlang_neuralese.rl.memetic_workspace',
        'prepare',
        str(spec_path),
    ]
    log_path = out_dir / 'prepare.log'
    try:
        with log_path.open('w', encoding='utf-8') as log_fh:
            subprocess.run(
                cmd,
                cwd=str(REPO),
                env=sub_env,
                stdout=log_fh,
                stderr=subprocess.STDOUT,
                timeout=prep_timeout,
            )
    except subprocess.TimeoutExpired:
        return None
    prepared_path = out_dir / 'prepared.json'
    if prepared_path.is_file():
        try:
            return json.loads(prepared_path.read_text(encoding='utf-8'))
        except Exception:
            return None
    return None


def workflow_supervisor_score(result, source, prior, repeated_actions, calls):
    from natlang_neuralese.rl.workflow_rubric import (
        CaseResult, extract_idiomatic_app_signals, score_workflow_supervisor_batch,
    )
    raw = result['case_outcomes']
    items = raw.items() if isinstance(raw, Mapping) else ((r['case_id'], r) for r in raw)
    cases = [CaseResult(str(cid), str(r.get('group') or ''), **{
        k: bool(r.get(k)) for k in ('passed', 'critical_violation', 'silent_failure', 'timed_out', 'crashed')
    }) for cid, r in items]
    if len(cases) != result['confirmation_total']:
        raise ValueError('Every confirmation case requires a verifier outcome.')
    report = score_workflow_supervisor_batch(
        cases, app_compiled=result.get('compiled', True), timed_out=prior.timed_out,
        repeated_actions=repeated_actions, supervisor_calls_used=calls,
        dev_examples_used=result.get('dev_total'), idiomatic_signals=extract_idiomatic_app_signals({'main.nl': source}),
        **{k: result[k] for k in ('kb_baseline_score', 'starting_score', 'cold_score',
                                   'incumbent_score', 'incumbent_cost_multiplier', 'serving_cost_multiplier') if k in result},
    )
    return RubricScore(prior.family, report.reward, prior.passed and report.eligible and report.exact_pass_rate == 1,
                       prior.timed_out, dict(report.components))


def resolve_joint_turn_reward(
    turn: Mapping[str, Any],
    *,
    joint_role: str | None,
    episode_reward: float,
    episode_passed: bool,
    case_outcomes: Mapping[str, Mapping[str, Any]] | None,
    app_compiled: bool = True,
) -> tuple[float, bool, str, str | None]:
    """Assign individual per-case oracle reward to joint executor turns when case outcomes are available.

    Returns ``(reward, passed, reward_scope, executor_case_id)``.
    """
    case_id = str(turn.get('executor_case_id')) if turn.get('executor_case_id') is not None else None
    if joint_role == 'executor' and case_id and case_outcomes and case_id in case_outcomes:
        from natlang_neuralese.rl.workflow_rubric import CaseResult, score_workflow_executor_case

        raw = case_outcomes[case_id]
        cr = (
            raw
            if isinstance(raw, CaseResult)
            else CaseResult(
                case_id=case_id,
                group=str(raw.get('group') or ''),
                passed=bool(raw.get('passed', False)),
                silent_failure=bool(raw.get('silent_failure', False)),
                critical_violation=bool(raw.get('critical_violation', False)),
                timed_out=bool(raw.get('timed_out', False)),
                crashed=bool(raw.get('crashed', False)),
                used_neuralese=bool(raw.get('used_neuralese')),
                compaction_used=bool(raw.get('compaction_used')),
            )
        )
        r = score_workflow_executor_case(cr, app_compiled=app_compiled)
        return float(r), bool(cr.passed and app_compiled and not (cr.critical_violation or cr.timed_out or cr.crashed)), 'executor_case', case_id
    if joint_role == 'executor':
        raise ValueError('Executor credit requires a scored case ID.')
    return float(episode_reward), bool(episode_passed), ('supervisor_episode' if joint_role else 'episode'), case_id


def select_joint_selfplay_mode(
    group_id: str,
    *,
    joint_selfplay_ratio: float,
    has_worker_endpoint: bool,
    rubric_kind: str,
) -> bool:
    """Deterministically select joint Inkling->Inkling self-play vs. heterogeneous Inkling->LFM3 delegation.

    When ``joint_selfplay_ratio <= 0.0``, preserves legacy routing (only ``delegation_steering`` delegates to
    ``--worker-endpoint``). When ``joint_selfplay_ratio > 0.0`` (Stage 3 co-evolution), mixes joint self-play
    and heterogeneous ``--worker-endpoint`` groups across ``program_authoring`` and ``delegation_steering``.
    """
    if not has_worker_endpoint:
        return True
    ratio = max(0.0, min(1.0, float(joint_selfplay_ratio)))
    if ratio <= 0.0:
        return rubric_kind != 'delegation_steering'
    if rubric_kind not in ('delegation_steering', 'program_authoring', 'natlang_grpo', 'repo_swe'):
        return True
    if ratio >= 1.0:
        return True
    bucket = int(hashlib.sha256(str(group_id).encode('utf-8')).hexdigest()[:8], 16) / float(0xFFFFFFFF)
    return bucket < ratio


def _extract_sampling_ids_and_logprobs(
    sampling: Any,
) -> tuple[list[int] | None, list[int] | None, list[float] | None]:
    """Extract ``(prompt_ids, completion_ids, sampling_logprobs)`` from an expanded ``rl_sampling`` receipt."""
    if not isinstance(sampling, Mapping):
        return None, None, None

    prompt_ids: list[int] = []
    if isinstance(sampling.get('prompt_ids'), list) and sampling['prompt_ids']:
        prompt_ids = [int(t) for t in sampling['prompt_ids']]
    else:
        for seg in sampling.get('prompt') or ():
            if isinstance(seg, Mapping) and isinstance(seg.get('token_ids'), list):
                prompt_ids.extend(int(t) for t in seg['token_ids'])
        if not prompt_ids and isinstance(sampling.get('prompt_token_ids'), list):
            prompt_ids = [int(t) for t in sampling['prompt_token_ids']]

    completion_ids: list[int] = []
    samples = sampling.get('samples')
    cols = sampling.get('samples_columns')
    if isinstance(sampling.get('completion_ids'), list) and sampling['completion_ids']:
        completion_ids = [int(t) for t in sampling['completion_ids']]
    elif isinstance(samples, list) and samples:
        completion_ids = [int(s['token_id']) for s in samples if isinstance(s, Mapping) and 'token_id' in s]
    elif isinstance(cols, Mapping) and isinstance(cols.get('token_id'), list):
        completion_ids = [int(t) for t in cols['token_id']]
    elif isinstance(sampling.get('reply_token_ids'), list):
        completion_ids = [int(t) for t in sampling['reply_token_ids']]

    logprobs: list[float] = []
    if isinstance(sampling.get('sampling_logprobs'), list) and sampling['sampling_logprobs']:
        logprobs = [float(lp) for lp in sampling['sampling_logprobs']]
    elif isinstance(samples, list) and samples:
        for s in samples:
            if not isinstance(s, Mapping):
                continue
            if 'logprob' in s and s['logprob'] is not None:
                logprobs.append(float(s['logprob']))
            elif 'logp' in s and s['logp'] is not None:
                logprobs.append(float(s['logp']))
    elif isinstance(cols, Mapping):
        raw_lps = cols.get('logprob') if isinstance(cols.get('logprob'), list) else cols.get('logp')
        if isinstance(raw_lps, list):
            logprobs = [float(lp) for lp in raw_lps]

    if not prompt_ids or not completion_ids or len(logprobs) != len(completion_ids):
        return (prompt_ids or None), (completion_ids or None), None
    if any(not math.isfinite(lp) for lp in logprobs):
        return (prompt_ids or None), (completion_ids or None), None
    return prompt_ids, completion_ids, logprobs


def _expand_evolve_trajectory(raw_turns: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    """Expand compacted ``rl_sampling`` delta/column receipts from an ``evolve run`` trajectory."""
    copied = [dict(t) for t in raw_turns]
    try:
        from natlang_neuralese.rl.task_rollouts import expand_captures

        expanded = expand_captures(copied)
        if isinstance(expanded, list):
            return expanded
    except Exception:
        pass
    # Clean fallback for delta-compacted prompt segments if expand_captures is unavailable.
    full_prompts: dict[int, list[int]] = {}
    out: list[dict[str, Any]] = []
    for idx, step in enumerate(copied):
        mr = step.get('model_response')
        sampling = mr.get('rl_sampling') if isinstance(mr, Mapping) else None
        if not isinstance(sampling, Mapping):
            out.append(step)
            continue
        exp = dict(sampling)
        prompt = exp.get('prompt')
        if isinstance(prompt, list) and len(prompt) == 1 and isinstance(prompt[0], Mapping):
            seg = prompt[0]
            if seg.get('kind') == 'tokens_delta':
                base = full_prompts.get(int(seg.get('turn', -1)))
                keep = int(seg.get('keep', 0))
                if base is not None and len(base) >= keep:
                    rebuilt = list(base[:keep]) + [int(t) for t in (seg.get('token_ids') or ())]
                    exp['prompt'] = [{'kind': 'tokens', 'token_ids': rebuilt}]
                    exp.setdefault('prompt_ids', rebuilt)
                    full_prompts[idx] = rebuilt
            elif seg.get('kind') == 'tokens' and isinstance(seg.get('token_ids'), list):
                ids = [int(t) for t in seg['token_ids']]
                full_prompts[idx] = ids
                exp.setdefault('prompt_ids', ids)
        out.append({**step, 'model_response': {**dict(mr), 'rl_sampling': exp}})
    return out


def extract_evolve_exact_id_turns(
    exec_row: Mapping[str, Any] | None,
    proxy_turns: Sequence[Mapping[str, Any]] = (),
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Extract exact-ID RL turns and ``natlang.rollout/1`` recorded turns from an ``evolve run`` attempt.

    Reads compacted ``rl_sampling`` receipts from ``executor_trajectories.jsonl`` first and falls back to
    live ``TinkerSamplingProxy`` captures when an attempt aborted/timed out before flushing its export.
    Returns ``(exact_id_turns, recorded_turns)``.
    """
    import convert_evolve_streams as ces

    exact_turns: list[dict[str, Any]] = []
    rec_turns: list[dict[str, Any]] = []

    raw_traj = (exec_row or {}).get('trajectory') if isinstance(exec_row, Mapping) else None
    root_call_id = (exec_row or {}).get('callId') if isinstance(exec_row, Mapping) else None
    if isinstance(raw_traj, Sequence) and not isinstance(raw_traj, (str, bytes)) and raw_traj:
        expanded = _expand_evolve_trajectory(raw_traj)
        for idx, t in enumerate(expanded):
            inv_id = str(t.get('invocation_id') or root_call_id or f'inv_{idx}')
            inv_role = 'root' if (not root_call_id or inv_id == root_call_id) else 'child'
            model_resp = t.get('model_response') if isinstance(t.get('model_response'), Mapping) else {}
            sampling = model_resp.get('rl_sampling')
            p_ids, c_ids, lps = _extract_sampling_ids_and_logprobs(sampling)
            raw_prompt_msgs = list(t.get('context') or ())
            has_privileged = bool(
                (isinstance(sampling, Mapping) and sampling.get('privileged_hindsight_injected'))
                or _messages_have_privileged_hindsight(raw_prompt_msgs)
            )
            skip_rl_turn = bool(
                isinstance(sampling, Mapping)
                and (sampling.get('skip_rl') or sampling.get('reanchor_failed'))
            )
            prompt_msgs, _ = strip_privileged_hindsight_from_messages(raw_prompt_msgs)
            prompt_msgs, _ = strip_collection_steering_from_messages(prompt_msgs)
            raw_clean_p = sampling.get('clean_prompt_ids') if isinstance(sampling, Mapping) else None
            can_use_clean_p = bool(
                isinstance(raw_clean_p, list)
                and raw_clean_p
                and not skip_rl_turn
                and (
                    sampling.get('clean_logprobs_reanchored') is True
                    or sampling.get('collection_steering_stripped') is True
                    or not sampling.get('reanchor_failed')
                )
            )
            if can_use_clean_p:
                p_ids = [int(x) for x in raw_clean_p]
            raw_student_p = sampling.get('student_prompt_ids') if isinstance(sampling, Mapping) else None
            student_p_ids = (
                [int(x) for x in raw_student_p]
                if isinstance(raw_student_p, list) and raw_student_p
                else None
            )
            tools = list(t.get('tools_offered') or ())
            target = ces._assistant_to_target(t)
            truncated = str(model_resp.get('finish_reason') or '') == 'length'
            eff_rec_p_ids = student_p_ids if student_p_ids else (p_ids if (p_ids and not has_privileged) else None)
            p_toks = len(eff_rec_p_ids) if eff_rec_p_ids else int((model_resp.get('usage') or {}).get('prompt_tokens') or 0)
            c_toks = len(c_ids) if c_ids else int((model_resp.get('usage') or {}).get('completion_tokens') or 0)
            rec_item: dict[str, Any] = {
                'turn_index': idx,
                'invocation_id': inv_id,
                'invocation_role': inv_role,
                'messages': prompt_msgs,
                'prompt': prompt_msgs,
                'tools': tools,
                'target': target,
                'prompt_tokens': p_toks,
                'completion_tokens': c_toks,
                'actor_role': 'inkling',
                'truncated': truncated,
            }
            if student_p_ids:
                rec_item['student_prompt_ids'] = student_p_ids
            if eff_rec_p_ids:
                rec_item['prompt_token_ids'] = eff_rec_p_ids
            if c_ids:
                rec_item['completion_token_ids'] = c_ids
            raw_phase = str(t.get('x_natlang_phase') or '').strip().lower()
            if not raw_phase and _is_evolve_architect_system_message(raw_prompt_msgs):
                raw_phase = 'architect'
            if raw_phase:
                rec_item['phase'] = raw_phase
            rec_turns.append(rec_item)
            if p_ids and c_ids and lps is not None and not has_privileged and not skip_rl_turn:
                ex_item: dict[str, Any] = {
                    'turn_index': idx,
                    'invocation_id': inv_id,
                    'invocation_role': inv_role,
                    'prompt_ids': p_ids,
                    'completion_ids': c_ids,
                    'sampling_logprobs': lps,
                    'truncated': truncated,
                }
                if raw_phase:
                    ex_item['phase'] = raw_phase
                exact_turns.append(ex_item)

    if not exact_turns and proxy_turns:
        for idx, pt in enumerate(proxy_turns):
            if pt.get('is_decision_score') or pt.get('skip_rl') or pt.get('reanchor_failed'):
                continue
            if pt.get('privileged_hindsight_injected') or _messages_have_privileged_hindsight(pt.get('messages') or ()):
                continue
            p_ids = (
                pt.get('clean_prompt_ids')
                if (pt.get('clean_logprobs_reanchored') and isinstance(pt.get('clean_prompt_ids'), list) and pt.get('clean_prompt_ids'))
                else pt.get('prompt_ids')
            )
            c_ids = pt.get('completion_ids')
            lps = pt.get('sampling_logprobs')
            if (
                isinstance(p_ids, list) and p_ids
                and isinstance(c_ids, list) and c_ids
                and isinstance(lps, list) and len(lps) == len(c_ids)
                and all(math.isfinite(float(x)) for x in lps)
            ):
                pt_phase = str(pt.get('phase') or pt.get('x_natlang_phase') or '').strip().lower()
                if not pt_phase and _is_evolve_architect_system_message(list(pt.get('messages') or ())):
                    pt_phase = 'architect'
                ex_item = {
                    'turn_index': int(pt.get('turn_index', idx)),
                    'invocation_id': str(pt.get('invocation_id') or f'proxy_{idx}'),
                    'invocation_role': str(pt.get('invocation_role') or 'root'),
                    'prompt_ids': [int(x) for x in p_ids],
                    'completion_ids': [int(x) for x in c_ids],
                    'sampling_logprobs': [float(x) for x in lps],
                    'truncated': bool(pt.get('truncated')),
                }
                if pt_phase:
                    ex_item['phase'] = pt_phase
                exact_turns.append(ex_item)

    if not rec_turns and proxy_turns:
        for idx, pt in enumerate(proxy_turns):
            raw_msgs = list(pt.get('messages') or ())
            has_privileged = bool(
                pt.get('privileged_hindsight_injected')
                or _messages_have_privileged_hindsight(raw_msgs)
            )
            clean_msgs, _ = strip_privileged_hindsight_from_messages(raw_msgs)
            clean_msgs, _ = strip_collection_steering_from_messages(clean_msgs)
            p_ids = pt.get('clean_prompt_ids') or pt.get('prompt_ids') or []
            raw_student_p = pt.get('student_prompt_ids')
            student_p_ids = (
                [int(x) for x in raw_student_p]
                if isinstance(raw_student_p, list) and raw_student_p
                else None
            )
            eff_rec_p_ids = student_p_ids if student_p_ids else ([int(x) for x in p_ids] if (p_ids and not has_privileged) else None)
            c_ids = pt.get('completion_ids') or []
            pt_phase = str(pt.get('phase') or pt.get('x_natlang_phase') or '').strip().lower()
            if not pt_phase and _is_evolve_architect_system_message(raw_msgs):
                pt_phase = 'architect'
            rec_item = {
                'turn_index': int(pt.get('turn_index', idx)),
                'invocation_id': str(pt.get('invocation_id') or f'proxy_{idx}'),
                'invocation_role': str(pt.get('invocation_role') or 'root'),
                'messages': clean_msgs,
                'prompt': clean_msgs,
                'tools': list(pt.get('tools') or ()),
                'target': dict(pt.get('assistant_message') or {'role': 'assistant', 'content': ''}),
                'prompt_tokens': int(len(eff_rec_p_ids) if eff_rec_p_ids else (pt.get('prompt_tokens') or 0)),
                'completion_tokens': int(pt.get('completion_tokens') or len(c_ids)),
                'actor_role': str(pt.get('actor_role') or 'inkling'),
                'truncated': bool(pt.get('truncated')),
            }
            if pt_phase:
                rec_item['phase'] = pt_phase
            if student_p_ids:
                rec_item['student_prompt_ids'] = student_p_ids
            if eff_rec_p_ids:
                rec_item['prompt_token_ids'] = eff_rec_p_ids
            if c_ids:
                rec_item['completion_token_ids'] = [int(x) for x in c_ids]
            rec_turns.append(rec_item)

    return exact_turns, rec_turns


def _seed_missing_tracked_packages(
    tracked_domain_src: Path,
    dst_domain_dir: Path,
) -> list[str]:
    """Copy any tracked packages from ``tracked_domain_src/packages/*`` missing in ``dst_domain_dir/packages``."""
    from natlang_neuralese.common.domain_copy import (
        DEFAULT_IGNORE_PATTERNS,
        HEAVY_ADAPTATION_SUBDIRS,
    )

    src_pkgs = tracked_domain_src / 'packages'
    if not src_pkgs.is_dir():
        return []
    dst_pkgs = dst_domain_dir / 'packages'
    dst_pkgs.mkdir(parents=True, exist_ok=True)
    seeded: list[str] = []
    ignore_fn = shutil.ignore_patterns(*DEFAULT_IGNORE_PATTERNS, *HEAVY_ADAPTATION_SUBDIRS)
    for pkg_src in sorted(src_pkgs.iterdir()):
        if not pkg_src.is_dir() or pkg_src.name.startswith('.'):
            continue
        pkg_dst = dst_pkgs / pkg_src.name
        if pkg_dst.exists():
            continue
        shutil.copytree(pkg_src, pkg_dst, ignore=ignore_fn, symlinks=True)
        src_nl = pkg_src / '.natlang'
        if src_nl.is_dir():
            dst_nl = pkg_dst / '.natlang'
            for sub in sorted(HEAVY_ADAPTATION_SUBDIRS):
                heavy_src = src_nl / sub
                heavy_dst = dst_nl / sub
                if heavy_src.exists() and not heavy_dst.exists() and not heavy_dst.is_symlink():
                    dst_nl.mkdir(parents=True, exist_ok=True)
                    try:
                        heavy_dst.symlink_to(heavy_src.resolve())
                    except OSError:
                        pass
        seeded.append(pkg_src.name)
    return seeded


def _copy_isolated_evolve_domain(
    domain_src: Path,
    dst_dir: Path,
    *,
    dropout_mode: str = 'full',
    dropout_seed: str = '',
    tracked_domain_src: Path | None = None,
) -> Path:
    """Create a fresh per-attempt copy of the domain directory so concurrent rollouts never race on ``.natlang/``.

    Seeds any missing tracked packages from ``domains/<domain>/packages/*`` into arena copies
    (without overwriting arena-modified packages) before applying structured externalization dropout.
    """
    from natlang_neuralese.common.domain_copy import (
        apply_externalization_dropout,
        copy_domain_for_ephemeral_run,
    )

    copied = copy_domain_for_ephemeral_run(
        domain_src,
        dst_dir,
        include_adaptation=True,
        dropout_mode='full',
        dropout_seed=dropout_seed,
    )

    eff_tracked = tracked_domain_src
    if eff_tracked is None:
        inferred = REPO / 'domains' / domain_src.parent.name
        if (inferred / 'packages').is_dir():
            eff_tracked = inferred
    if eff_tracked is not None:
        try:
            same_dir = eff_tracked.resolve() == domain_src.resolve()
        except OSError:
            same_dir = str(eff_tracked) == str(domain_src)
        if not same_dir and (eff_tracked / 'packages').is_dir():
            _seed_missing_tracked_packages(eff_tracked, copied)

    if dropout_mode and dropout_mode != 'full':
        apply_externalization_dropout(copied, mode=dropout_mode, seed_key=dropout_seed)
    return copied


def _read_evolve_jsonl_rows(export_dir: Path, filename: str, task_id: str | None = None) -> list[dict[str, Any]]:
    path = export_dir / filename
    if not path.is_file():
        return []
    matched: list[dict[str, Any]] = []
    with path.open('r', encoding='utf-8', newline='\n') as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            try:
                row = json.loads(line)
            except Exception:
                continue
            if isinstance(row, dict) and (not task_id or str(row.get('taskId') or '') == task_id):
                matched.append(row)
    return matched


def _read_evolve_executor_row(export_dir: Path, task_id: str) -> dict[str, Any] | None:
    matched = _read_evolve_jsonl_rows(export_dir, 'executor_trajectories.jsonl', task_id)
    if not matched:
        return None
    for row in matched:
        if int(row.get('attemptIndex', 0)) == 0:
            return row
    return matched[-1]


def _select_evolve_transfer_partner(
    task_row: Mapping[str, Any],
    pool: Sequence[Mapping[str, Any]] | None,
    *,
    seed: int = 0,
) -> dict[str, Any] | None:
    """Pick a distinct-id, distinct-sourceGroup sibling task from the same tag/domain cluster for transfer testing."""
    if not pool:
        return None
    tid = str(task_row.get('id') or task_row.get('taskId') or '')
    sgs = {str(g) for g in (task_row.get('source_groups') or ()) if g}
    if task_row.get('sourceGroup'):
        sgs.add(str(task_row['sourceGroup']))
    if tid:
        sgs.add(tid)
    raw_spec = task_row.get('evolve_spec') if isinstance(task_row.get('evolve_spec'), Mapping) else task_row
    tags = {str(t).lower() for t in (raw_spec.get('tags') or ()) if t}
    fam = str(task_row.get('family') or raw_spec.get('taskFamily') or '').lower()

    scored: list[tuple[int, str, Mapping[str, Any]]] = []
    for cand in pool:
        cid = str(cand.get('id') or cand.get('taskId') or '')
        if not cid or cid == tid:
            continue
        csgs = {str(g) for g in (cand.get('source_groups') or ()) if g}
        if cand.get('sourceGroup'):
            csgs.add(str(cand['sourceGroup']))
        csgs.add(cid)
        if sgs & csgs:
            continue
        cspec = cand.get('evolve_spec') if isinstance(cand.get('evolve_spec'), Mapping) else cand
        ctags = {str(t).lower() for t in (cspec.get('tags') or ()) if t}
        overlap = len(tags & ctags)
        cfam = str(cand.get('family') or cspec.get('taskFamily') or '').lower()
        score = overlap * 4 + (2 if (fam and cfam == fam) else 0)
        scored.append((score, cid, cand))
    if not scored:
        return None
    scored.sort(key=lambda x: (-x[0], x[1]))
    top_score = scored[0][0]
    top_band = [c for s, _, c in scored if s == top_score][:8]
    tid_hash = int.from_bytes(hashlib.blake2b(tid.encode('utf-8'), digest_size=8).digest(), 'little')
    rng = random.Random(int(seed) ^ tid_hash)
    return dict(rng.choice(top_band))


def _append_verified_evolve_kb(
    kb_rows: Sequence[Mapping[str, Any]],
    out_path: Path,
    *,
    excluded: frozenset[str],
    step: int,
    checkpoint_path: str | None = None,
) -> int:
    """Persist verified positive-lift KB entries discovered during online RL (fail-closed against excluded IDs)."""
    written = 0
    to_write: list[dict[str, Any]] = []
    for row in kb_rows:
        action = str(row.get('action') or '').upper()
        if action not in ('ADD', 'MERGE', 'REPLACE'):
            continue
        lift = float(row.get('observedLift') or 0.0)
        if lift <= 0.0:
            continue
        text = str(row.get('text') or '').strip()
        if not text:
            continue
        tids = [str(x) for x in (row.get('taskIds') or ()) if x]
        if row.get('taskId'):
            tids.append(str(row['taskId']))
        sgs = [str(x) for x in (row.get('sourceGroups') or ()) if x]
        if row.get('sourceGroup'):
            sgs.append(str(row['sourceGroup']))
        if any(x in excluded for x in (*tids, *sgs)):
            continue
        to_write.append({
            **dict(row),
            'rl_step': int(step),
            'checkpoint_path': checkpoint_path,
        })
    if not to_write:
        return 0
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open('a', encoding='utf-8', newline='\n') as fh:
        for item in to_write:
            fh.write(json.dumps(item, ensure_ascii=False, sort_keys=True) + '\n')
            written += 1
    return written


def _parse_evolve_json_stdout(stdout_text: str) -> dict[str, Any] | None:
    text = str(stdout_text or '').strip()
    if not text:
        return None
    try:
        parsed = json.loads(text)
        if isinstance(parsed, dict):
            return parsed
    except Exception:
        pass
    start = text.find('{')
    end = text.rfind('}')
    if start >= 0 and end > start:
        try:
            parsed = json.loads(text[start:end + 1])
            if isinstance(parsed, dict):
                return parsed
        except Exception:
            pass
    return None


class AsyncHindsightOpsdQueue:
    """Background worker pool for privileged-hindsight OPSD retries (0s added to step critical path).

    Runs 0-pass frontier retry episodes asynchronously and collects verified passing OPSD twins
    for the next step's ``evolve-opsd-twins.jsonl`` and OPSD masked-CE datums.
    """

    def __init__(
        self,
        *,
        excluded: frozenset[str] = frozenset(),
        max_workers: int = 2,
        max_pending: int = 4,
    ) -> None:
        self.excluded = excluded
        self._max_pending = max(1, int(max_pending))
        self._pool = ThreadPoolExecutor(max_workers=max(1, int(max_workers)), thread_name_prefix='opsd-retry')
        self._lock = threading.Lock()
        self._in_flight: set[Any] = set()
        self._completed_twins: list[dict[str, Any]] = []
        self._retries_passed = 0
        self._submitted = 0
        self._completed = 0
        self._dropped_full = 0
        self._errors = 0
        self._closed = False

    def submit(
        self,
        retry_fn: Callable[[], dict[str, Any] | None],
        *,
        failed_episodes: Sequence[Mapping[str, Any]],
        step: int,
        checkpoint_path: str,
    ) -> bool:
        with self._lock:
            if self._closed or len(self._in_flight) >= self._max_pending:
                if not self._closed:
                    self._dropped_full += 1
                return False
            self._submitted += 1
            failed_snap = [dict(ep) for ep in failed_episodes]

            def _worker() -> None:
                try:
                    retry_ep = retry_fn()
                    with self._lock:
                        self._completed += 1
                    if not isinstance(retry_ep, Mapping) or not bool(retry_ep.get('passed')):
                        return
                    twins = collect_evolve_opsd_twins(
                        [*failed_snap, dict(retry_ep)],
                        excluded=self.excluded,
                        step=int(step),
                        checkpoint_path=str(checkpoint_path),
                    )
                    with self._lock:
                        self._retries_passed += 1
                        if twins:
                            self._completed_twins.extend(twins)
                except Exception as exc:
                    with self._lock:
                        self._errors += 1
                    print(
                        json.dumps(
                            {
                                'event': 'async_hindsight_opsd_retry_failed',
                                'step': int(step),
                                'error': f'{type(exc).__name__}: {exc}',
                            },
                            sort_keys=True,
                        ),
                        file=sys.stderr,
                        flush=True,
                    )

            fut = self._pool.submit(_worker)
            self._in_flight.add(fut)
            fut.add_done_callback(lambda f: self._discard_future(f))
            return True

    def _discard_future(self, fut: Any) -> None:
        with self._lock:
            self._in_flight.discard(fut)

    def pending_count(self) -> int:
        with self._lock:
            return len(self._in_flight)

    def stats_snapshot(self) -> dict[str, int]:
        with self._lock:
            return {
                'submitted': int(self._submitted),
                'completed': int(self._completed),
                'pending': len(self._in_flight),
                'dropped_full': int(self._dropped_full),
                'errors': int(self._errors),
            }

    def drain_twins(self) -> tuple[list[dict[str, Any]], int]:
        with self._lock:
            twins = list(self._completed_twins)
            passed = int(self._retries_passed)
            self._completed_twins.clear()
            self._retries_passed = 0
        return twins, passed

    def shutdown(self, *, wait: bool = True) -> tuple[list[dict[str, Any]], int]:
        with self._lock:
            self._closed = True
        self._pool.shutdown(wait=wait)
        return self.drain_twins()


def run_evolve_swe_group(
    task_row: Mapping[str, Any],
    *,
    group_id: str,
    group_size: int,
    work_dir: Path,
    proxy: TinkerSamplingProxy,
    rubric_kind: str = 'evolve_swe',
    enable_architect: bool = False,
    architect_rounds: int = 1,
    transfer_task_row: Mapping[str, Any] | None = None,
    evolve_domain: str | os.PathLike[str] = DEFAULT_EVOLVE_DOMAIN,
    evolve_arena_root: str | os.PathLike[str] | None = None,
    evolve_domain_dropout: bool = True,
    evolve_image: str = DEFAULT_EVOLVE_IMAGE,
    evolve_max_seconds: int = DEFAULT_EVOLVE_MAX_SECONDS,
    evolve_max_turns: int = DEFAULT_EVOLVE_MAX_TURNS,
    game_arena_max_turns: int = DEFAULT_GAME_ARENA_MAX_TURNS,
    evolve_exclusions: str | os.PathLike[str] | None = None,
    evolve_weights: str | os.PathLike[str] | None = None,
    evolve_compile_site_url: str | None = None,
    verified_kb_out: Path | None = None,
    step: int = 0,
    excluded: frozenset[str] = frozenset(),
    temperature: float = 1.0,
    max_workers: int = 4,
    episode_semaphore: threading.Semaphore | None = None,
    reward_mode: str = 'bounded-graded',
    max_partial_credit: float = 0.4,
    concise_pass_bonus: float = 0.0,
    idiomatic_bonus: float = 0.0,
    concise_all_pass: bool = False,
    budget_exhaustion_penalty: float = 0.10,
    bloated_pass_penalty: float = 0.0,
    max_model_requests: int = 30,
    inkling_token_budget: int = 12000,
    hindsight_hints: Sequence[Mapping[str, Any] | str] | None = None,
    hindsight_opsd_retry: bool = True,
    async_opsd_queue: AsyncHindsightOpsdQueue | None = None,
    checkpoint_path: str = '',
    effort_delegation_conditioning: str = 'delegation',
    collection_steering_ratio: float = 0.75,
    game_arena_worker: str = 'sim',
    game_arena_experimental_dir: str | os.PathLike[str] | None = None,
    node_bin: str = 'node',
    evolve_cli_path: str | os.PathLike[str] | None = None,
    subprocess_run_fn: Callable[..., Any] = subprocess.run,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Run ``group_size`` live on-policy ``natlang evolve run`` rollouts against ``proxy``.

    Supports ``evolve_swe``, ``evolve_architect`` (``enable_architect=True``), and ``evolve_game_arena``
    (180-world multi-agent competitive game arena self-play with continuous ``[0, 1]`` verifier reward,
    peer+anchor Elo updates, and split-isolated experimental episode export).
    Returns ``(grpo_turn_rows, scored_episode_records)``.
    """
    import convert_evolve_streams as ces

    is_game_arena = (str(rubric_kind) == 'evolve_game_arena')
    eff_rubric = (
        'evolve_game_arena'
        if is_game_arena
        else ('evolve_architect' if (rubric_kind == 'evolve_architect' or enable_architect) else 'evolve_swe')
    )
    use_architect = bool(enable_architect or eff_rubric == 'evolve_architect')
    if is_game_arena and node_bin == 'node':
        try:
            import tinker_game_selfplay as tgs

            node_bin = tgs.find_dev_node_bin()
        except Exception:
            pass

    gdir = work_dir / 'groups' / group_id
    if gdir.exists():
        shutil.rmtree(gdir)
    gdir.mkdir(parents=True, exist_ok=True)

    domain_src = Path(evolve_domain)
    if not domain_src.is_absolute():
        domain_src = (REPO / domain_src).resolve()
    else:
        domain_src = domain_src.resolve()
    default_domain_resolved = (REPO / DEFAULT_EVOLVE_DOMAIN).resolve()
    explicit_custom_domain = (domain_src != default_domain_resolved)
    raw_task_sp = task_row.get('evolve_spec') if isinstance(task_row.get('evolve_spec'), Mapping) else task_row
    raw_task_domain = str(raw_task_sp.get('domain') or '').strip()
    if raw_task_domain and (not explicit_custom_domain or not domain_src.is_dir()):
        cand_dom = (REPO / 'domains' / raw_task_domain).resolve()
        if cand_dom.is_dir() and (cand_dom / 'natlang.json').is_file():
            domain_src = cand_dom

    # Anti-burn-in: resolve all active parallel codebase arenas for this domain and choose ONE arena
    # + ONE structured externalization dropout mode at the GROUP level so all group_size attempts
    # compete fairly on the exact same codebase lineage and memory/package visibility!
    from natlang_neuralese.common.domain_copy import (
        choose_arena_for_group,
        choose_group_dropout_mode,
        resolve_arena_domain_pool,
    )

    raw_tid_for_seed = str(task_row.get('id') or task_row.get('taskId') or task_row.get('task_id') or '')
    group_anti_burnin_seed = f'step={step}|group={group_id}|task={raw_tid_for_seed}'
    arena_pool = resolve_arena_domain_pool(
        domain_src,
        arenas_root=(Path(evolve_arena_root) if evolve_arena_root else None),
    )
    selected_arena_src = choose_arena_for_group(arena_pool, group_anti_burnin_seed)
    group_dropout_mode = choose_group_dropout_mode(
        group_anti_burnin_seed,
        enabled=bool(evolve_domain_dropout),
    )
    selected_arena_label = (
        'alpha'
        if selected_arena_src.resolve() == domain_src.resolve()
        else selected_arena_src.name
    )
    cli_js = Path(evolve_cli_path) if evolve_cli_path is not None else (REPO / 'ts-host' / 'dist' / 'cli' / 'main.js')

    # Merge held-v2/v3/v4 exclusions with domain exclusions.json into one group exclusions file.
    merged_excl = set(str(x) for x in excluded if x)
    default_domain_excl = domain_src / '.natlang' / 'exclusions.json'
    excl_src = Path(evolve_exclusions) if evolve_exclusions is not None else default_domain_excl
    if not excl_src.is_absolute():
        excl_src = (REPO / excl_src).resolve()
    if excl_src.is_file():
        merged_excl.update(ces._load_extra_exclusions(excl_src))
    merged_excl_path = gdir / 'exclusions.json'
    merged_excl_path.write_text(
        json.dumps({'excludedIds': sorted(merged_excl)}, indent=2) + '\n',
        encoding='utf-8',
    )

    def _normalize_task_spec(row: Mapping[str, Any]) -> tuple[str, dict[str, Any]]:
        tid_val = str(row.get('id') or row.get('taskId') or row.get('task_id') or '')
        sgs_val = row.get('source_groups')
        raw_sp = row.get('evolve_spec') if isinstance(row.get('evolve_spec'), Mapping) else row
        sp: dict[str, Any] = {
            k: v
            for k, v in dict(raw_sp).items()
            if k not in ('rubric_kind', 'rubric_family', 'evolve_spec', 'source_groups')
        }
        sp['id'] = tid_val
        sp['domain'] = str(sp.get('domain') or domain_src.name or 'software-engineering')
        sp['split'] = 'train'
        sp.setdefault('sandbox', 'docker' if evolve_image else 'git')
        if str(sp.get('sandbox') or '').strip().lower() == 'docker' or not sp.get('dockerImage'):
            sp['dockerImage'] = str(evolve_image)
        if not sp.get('sourceGroup'):
            sp['sourceGroup'] = str(
                (sgs_val[0] if isinstance(sgs_val, Sequence) and not isinstance(sgs_val, (str, bytes)) and sgs_val else None)
                or tid_val
            )
        return tid_val, sp

    task_id, task_spec = _normalize_task_spec(task_row)
    source_groups = task_row.get('source_groups')
    transfer_task_id: str | None = None
    task_specs_list: list[dict[str, Any]] = [task_spec]
    if transfer_task_row is not None:
        t_tid, t_spec = _normalize_task_spec(transfer_task_row)
        if t_tid and t_tid != task_id and t_tid not in merged_excl:
            transfer_task_id = t_tid
            task_specs_list.append(t_spec)

    eff_temp = max(0.05, float(temperature))

    ev_cond_scope = str(effort_delegation_conditioning or 'delegation').strip().lower()
    ev_explicit_cond = (
        normalize_effort_level(task_row.get('effort') or task_row.get('effort_level')) is not None
        or normalize_delegation_mode(task_row.get('delegation') or task_row.get('delegation_mode')) is not None
    )
    ev_proxy_supports_cond = hasattr(proxy, 'set_episode_conditioning')
    ev_conditioning_regime: dict[str, Any] | None = (
        select_conditioning_regime(
            task_row,
            rubric_kind=eff_rubric,
            group_id=group_id,
            seed=int(step),
            collection_steering_ratio=float(collection_steering_ratio),
        )
        if (ev_cond_scope != 'off' and (ev_proxy_supports_cond or ev_explicit_cond) and (ev_cond_scope == 'all' or ev_explicit_cond))
        else None
    )

    def _run_attempt(
        sample_idx: int,
        *,
        force_privileged_hindsight: bool = False,
        override_hindsight_hints: Sequence[Mapping[str, Any] | str] | None = None,
        attempt_parent_dir: Path | None = None,
    ) -> dict[str, Any]:
        ekey = f'evolve-hindsight-s{sample_idx:02d}' if force_privileged_hindsight else f'evolve-s{sample_idx:02d}'
        ep_key = f'{group_id}_{ekey}'
        base_parent = attempt_parent_dir if attempt_parent_dir is not None else gdir
        attempt_dir = base_parent / ekey
        attempt_out = attempt_dir / 'export'
        attempt_cfg = attempt_dir / 'natlang-config'
        attempt_dir.mkdir(parents=True, exist_ok=True)
        attempt_out.mkdir(parents=True, exist_ok=True)
        attempt_cfg.mkdir(parents=True, exist_ok=True)
        excl_file = merged_excl_path
        if attempt_parent_dir is not None:
            excl_file = attempt_dir / 'exclusions.json'
            excl_file.write_text(
                json.dumps({'excludedIds': sorted(merged_excl)}, indent=2) + '\n',
                encoding='utf-8',
            )
        attempt_domain = _copy_isolated_evolve_domain(
            selected_arena_src,
            attempt_dir / 'domain',
            dropout_mode=group_dropout_mode,
            dropout_seed=group_anti_burnin_seed,
            tracked_domain_src=domain_src,
        )
        attempt_specs = [dict(sp) for sp in task_specs_list]
        game_report_path = attempt_dir / 'game_report.json' if is_game_arena else None
        game_capture_dir = attempt_dir / 'captured_workspace' if is_game_arena else None
        if is_game_arena and attempt_specs:
            orig_vcmd = attempt_specs[0].get('verifierCommand')
            meta_for_hof = attempt_specs[0].get('metadata') if isinstance(attempt_specs[0].get('metadata'), Mapping) else {}
            fam_for_hof = str(meta_for_hof.get('family') or attempt_specs[0].get('taskFamily') or 'game-arenas')
            exp_root_for_hof: Path | None = None
            if game_arena_experimental_dir is not None:
                exp_root_for_hof = Path(game_arena_experimental_dir)
            else:
                try:
                    import tinker_game_selfplay as tgs

                    exp_root_for_hof = tgs.default_experimental_root()
                except Exception:
                    exp_root_for_hof = work_dir / 'experimental' / 'game-selfplay-arenas'
            hof_pool_dir = _game_arena_hof_family_dir(exp_root_for_hof, fam_for_hof) if exp_root_for_hof is not None else None
            rewritten_vcmd = _rewrite_game_arena_verifier_cmd(
                orig_vcmd,
                worker_mode=game_arena_worker,
                report_file=game_report_path,
                capture_dir=game_capture_dir,
                opponent_pool_dir=hof_pool_dir,
                node_bin=str(node_bin),
            )
            attempt_specs[0]['verifierCommand'] = rewritten_vcmd
            # Build clean agent-callable verifier command (with --world-file, without internal report/capture flags)
            # and attach a concise contract reminder so the model never thrashes on Unknown worldId, top-level
            # `import` syntax errors inside vm-body `doctrine.ts`, or reading outside workspace root.
            agent_vcmd_parts: list[str] = []
            skip_next = False
            for tok in rewritten_vcmd:
                if skip_next:
                    skip_next = False
                    continue
                if tok in ('--report-file', '--capture-dir'):
                    skip_next = True
                    continue
                agent_vcmd_parts.append(str(tok))
            agent_vcmd_str = ' '.join(agent_vcmd_parts)
            cur_prompt = str(attempt_specs[0].get('prompt') or '')
            if 'DO NOT use top-level import/export' not in cur_prompt:
                attempt_specs[0]['prompt'] = (
                    f'{cur_prompt}\n\n'
                    f'Execution contract (strict):\n'
                    f'1. Run this EXACT verifier command from workspace root (do NOT omit --world-file):\n'
                    f'   {agent_vcmd_str}\n'
                    f'2. `doctrine.ts` executes as an async function body: DO NOT use top-level import/export statements, '
                    f'do NOT reassign `const` variables, and stay strictly inside workspace-relative files '
                    f'(`BRIEF.md`, `types.d.ts`, `API_REFERENCE.md`, `doctrine.ts`, `worker_directives.json`).\n'
                    f'3. Always modify `doctrine.ts` and `worker_directives.json` using `await ctx.delegate(...)` '
                    f'and iterate crisply (diagnose -> edit -> verify -> finish cleanly).'
                )
        task_json_path = attempt_dir / 'task.json'
        task_json_path.write_text(json.dumps(attempt_specs, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')

        # Multi-phase evolve runs invoke distinct top-level prompts (initial executor, diagnosis,
        # architect, retry executor, transfer task) inside one episode; only explicit child calls
        # may delegate to the worker so architect/retry/transfer stay on-policy on Inkling.
        proxy.configure_episode(
            ep_key,
            delegate_children=bool(getattr(proxy, 'worker_endpoint', None)),
            explicit_child_only=True,
        )
        if ev_conditioning_regime is not None and ev_proxy_supports_cond:
            proxy.set_episode_conditioning(
                ep_key,
                effort=ev_conditioning_regime['effort'],
                delegation=ev_conditioning_regime['delegation'],
                include_collection_steering=bool(ev_conditioning_regime['include_collection_steering']),
                is_multifile_or_long_context=bool(ev_conditioning_regime['is_multifile_or_long_context']),
            )
        eff_attempt_hints = override_hindsight_hints if override_hindsight_hints is not None else hindsight_hints
        if eff_attempt_hints and hasattr(proxy, 'set_episode_hindsight_hints'):
            proxy.set_episode_hindsight_hints(
                ep_key,
                eff_attempt_hints,
                inject_on_retry_only=(not force_privileged_hindsight),
                rubric_kind=eff_rubric,
            )
        _, model_label = proxy.get_sampling_client()
        sub_env = dict(os.environ)
        for strip_key in (
            'NATLANG_PROFILE',
            'NATLANG_PROVIDER',
            'NATLANG_LOCAL',
            'NATLANG_MODEL_PATH',
            'NATLANG_TEMPLATE',
            'NATLANG_DECISION_MODEL',
            'NATLANG_MODEL_CONTEXT_TOKENS',
        ):
            sub_env.pop(strip_key, None)
        ep_server_root = proxy.episode_server_root(ep_key)
        # Keep Neuralese active in evolve rollouts whenever the proxy's native-state endpoint is reachable;
        # if a remote worker (e.g. Pop) goes offline mid-run, gracefully fall back to Tinker Cloud instead of 502.
        native_ep = getattr(proxy, 'native_state_endpoint', None)
        if native_ep and _probe_native_state_endpoint_alive(native_ep):
            (attempt_cfg / 'config.json').write_text(
                json.dumps(
                    {
                        'defaultProfile': 'tinker-native',
                        'profiles': {
                            'tinker-native': {
                                'endpoint': ep_server_root,
                                'model': str(model_label),
                                'apiKeyEnv': 'NATLANG_API_KEY',
                                'neuraleseServer': True,
                            },
                        },
                    },
                    indent=2,
                ) + '\n',
                encoding='utf-8',
            )
        has_compile_site = bool(evolve_compile_site_url or sub_env.get('NATLANG_COMPILE_SITE_URL'))
        sub_env.update({
            'NATLANG_SERVER': ep_server_root,
            'NATLANG_MODEL': str(model_label),
            'NATLANG_API_KEY': 'tinker-proxy',
            'NATLANG_CONFIG_HOME': str(attempt_cfg),
            'NATLANG_COMPILE_SITE': '1' if has_compile_site else '0',
            'NATLANG_DECISION_HEAD': '0',
            'NATLANG_ESCALATION_EXAMPLES': 'off',
        })
        eff_sandbox = str(task_spec.get('sandbox') or ('docker' if evolve_image else 'git')).strip() or (
            'docker' if evolve_image else 'git'
        )
        eff_max_turns = (
            min(max(1, int(evolve_max_turns)), max(1, int(game_arena_max_turns)))
            if is_game_arena
            else max(1, int(evolve_max_turns))
        )
        cmd = [
            str(node_bin),
            str(cli_js),
            'evolve',
            'run',
            str(attempt_domain),
            '--tasks', str(task_json_path),
            '--rl-capture',
            '--no-reference-executor',
            '--causal-note-probe-rate', '0',
            '--consolidate-every', '0',
            '--sandbox', eff_sandbox,
            '--image', str(task_spec.get('dockerImage') or evolve_image),
            '--max-turns', str(eff_max_turns),
            '--max-seconds', str(int(evolve_max_seconds)),
            '--executor-temperature', f'{eff_temp:.4f}',
            '--exclusions', str(excl_file),
            '--out', str(attempt_out),
            '--json',
        ]
        if use_architect:
            cmd.extend([
                '--architect',
                '--architect-rounds', str(max(1, int(architect_rounds))),
                '--architect-temperature', f'{eff_temp:.4f}',
            ])
        else:
            cmd.append('--no-architect')
        if evolve_weights:
            cmd.extend(['--weights', str(evolve_weights)])
        if evolve_compile_site_url:
            cmd.extend(['--compile-site-url', str(evolve_compile_site_url)])

        timeout_mult = (2 if use_architect else 1) + (1 if transfer_task_id else 0)
        sub_timeout_s = int(evolve_max_seconds) * timeout_mult + 120
        log_path = attempt_dir / 'evolve.log'
        proc_timed_out = False
        stdout_text = ''
        stderr_text = ''
        returncode: int | None = None
        # Never let background privileged-hindsight retries acquire the primary RL episode_semaphore
        # and steal scarce live rollout concurrency slots.
        use_main_sem = episode_semaphore is not None and not force_privileged_hindsight
        if use_main_sem:
            episode_semaphore.acquire()
        try:
            proc = subprocess_run_fn(
                cmd,
                cwd=str(REPO),
                env=sub_env,
                capture_output=True,
                text=True,
                timeout=sub_timeout_s,
            )
            returncode = int(getattr(proc, 'returncode', 0))
            stdout_text = str(getattr(proc, 'stdout', '') or '')
            stderr_text = str(getattr(proc, 'stderr', '') or '')
        except subprocess.TimeoutExpired as exc:
            proc_timed_out = True
            stdout_text = (exc.stdout.decode('utf-8', errors='replace') if isinstance(exc.stdout, bytes) else str(exc.stdout or ''))
            stderr_text = (exc.stderr.decode('utf-8', errors='replace') if isinstance(exc.stderr, bytes) else str(exc.stderr or ''))
        finally:
            if use_main_sem and episode_semaphore is not None:
                episode_semaphore.release()
            proxy_turns, worker_turns = proxy.pop_episode_captures(ep_key)

        log_path.write_text(
            f'cmd={cmd!r}\nreturncode={returncode}\ntimed_out={proc_timed_out}\n'
            f'--- stdout ---\n{stdout_text}\n--- stderr ---\n{stderr_text}\n',
            encoding='utf-8',
        )
        exec_rows = _read_evolve_jsonl_rows(attempt_out, 'executor_trajectories.jsonl', task_id)
        exec_row = _read_evolve_executor_row(attempt_out, task_id)
        arch_rows = _read_evolve_jsonl_rows(attempt_out, 'architect_trajectories.jsonl', None)
        kb_rows = _read_evolve_jsonl_rows(attempt_out, 'kb_curation_episodes.jsonl', None)
        stdout_summary = _parse_evolve_json_stdout(stdout_text)
        return {
            'sample_idx': sample_idx,
            'ekey': ekey,
            'ep_key': ep_key,
            'proc_timed_out': proc_timed_out,
            'returncode': returncode,
            'exec_row': exec_row,
            'exec_rows': exec_rows,
            'arch_rows': arch_rows,
            'kb_rows': kb_rows,
            'stdout_summary': stdout_summary,
            'proxy_turns': proxy_turns,
            'worker_turns': worker_turns,
            'model_label': str(model_label),
            'game_report_path': str(game_report_path) if game_report_path is not None else None,
            'game_capture_dir': str(game_capture_dir) if game_capture_dir is not None else None,
        }

    results_by_idx: dict[int, dict[str, Any]] = {}
    n_samples = max(1, int(group_size))
    with ThreadPoolExecutor(max_workers=max(1, min(int(max_workers), n_samples))) as pool:
        futs = [pool.submit(_run_attempt, s_idx) for s_idx in range(n_samples)]
        for fut in as_completed(futs):
            res = fut.result()
            results_by_idx[int(res['sample_idx'])] = res

    # For evolve_game_arena: load structured verify-match.mjs reports and run peer+anchor Elo self-play
    # across all valid delegating doctrines captured in this group.
    game_reports_by_idx: dict[int, dict[str, Any]] = {}
    game_elo_by_ep: dict[str, dict[str, float]] = {}
    game_exp_dir: Path | None = None
    if is_game_arena:
        if game_arena_experimental_dir is not None:
            game_exp_dir = Path(game_arena_experimental_dir)
        else:
            try:
                import tinker_game_selfplay as tgs

                game_exp_dir = tgs.default_experimental_root()
            except Exception:
                game_exp_dir = work_dir / 'experimental' / 'game-selfplay-arenas'
        valid_cands: list[tuple[str, Path]] = []
        for s_idx in range(n_samples):
            r = results_by_idx[s_idx]
            rp = Path(r['game_report_path']) if r.get('game_report_path') else None
            rep: dict[str, Any] = {}
            if rp is not None and rp.is_file():
                try:
                    loaded_rep = json.loads(rp.read_text(encoding='utf-8'))
                    if isinstance(loaded_rep, Mapping):
                        rep = dict(loaded_rep)
                except Exception:
                    rep = {}
            game_reports_by_idx[s_idx] = rep
            cap = Path(r['game_capture_dir']) if r.get('game_capture_dir') else None
            # Detect untouched weak baseline (agent left doctrine.ts & worker_directives.json identical
            # with <= 0 improvement and 0 wins). Handled right after collecting all attempts in the group:
            # zeroed completely if no sibling improved (so giving up never beats genuine upgrade attempts),
            # or discounted 0.25x if a sibling improved (sharpening advantage for genuine upgrades).
            src_ws_dir = Path(str(task_spec.get('sourceDir') or '')) if task_spec.get('sourceDir') else None
            if (
                rep
                and not bool(rep.get('ok'))
                and float(rep.get('winRate') or 0.0) <= 0.0
                and float(rep.get('improvementOverBaseline') or 0.0) <= 0.0
                and src_ws_dir is not None
                and src_ws_dir.is_dir()
                and cap is not None
                and (cap / 'doctrine.ts').is_file()
                and (src_ws_dir / 'doctrine.ts').is_file()
            ):
                try:
                    doc_same = (cap / 'doctrine.ts').read_bytes() == (src_ws_dir / 'doctrine.ts').read_bytes()
                    wd_src = src_ws_dir / 'worker_directives.json'
                    wd_cap = cap / 'worker_directives.json'
                    wd_same = (
                        wd_src.read_bytes() == wd_cap.read_bytes()
                        if (wd_src.is_file() and wd_cap.is_file())
                        else True
                    )
                    if doc_same and wd_same:
                        rep = dict(rep)
                        rep['untouchedBaseline'] = True
                        game_reports_by_idx[s_idx] = rep
                except OSError:
                    pass
        any_game_improved = any(
            bool(gr.get('ok'))
            or float(gr.get('winRate') or 0.0) > 0.0
            or float(gr.get('improvementOverBaseline') or 0.0) > 0.0
            for gr in game_reports_by_idx.values()
        )
        for s_idx in range(n_samples):
            r = results_by_idx[s_idx]
            rep = game_reports_by_idx[s_idx]
            if rep.get('untouchedBaseline'):
                rep = dict(rep)
                rep['reward'] = (float(rep.get('reward') or 0.0) * 0.25) if any_game_improved else 0.0
                rep['untouchedZeroed'] = not any_game_improved
                game_reports_by_idx[s_idx] = rep
            cap = Path(r['game_capture_dir']) if r.get('game_capture_dir') else None
            is_valid_cand = (
                bool(rep)
                and not bool(rep.get('untouchedZeroed'))
                and not bool(rep.get('hasTypeOrJsonError'))
                and int(rep.get('totalRuntimeErrors') or 0) == 0
                and int(rep.get('totalDelegations') or 0) > 0
                and cap is not None
                and (cap / 'doctrine.ts').is_file()
            )
            if is_valid_cand and cap is not None:
                valid_cands.append((str(r['ep_key']), cap))
        meta_sp = task_spec.get('metadata') if isinstance(task_spec.get('metadata'), Mapping) else {}
        wid_sp = str(meta_sp.get('worldId') or task_id.removeprefix('game-arena:'))
        fam_sp = str(meta_sp.get('family') or task_spec.get('taskFamily') or 'game-arenas')
        wfile_sp = str(meta_sp.get('worldFile')) if meta_sp.get('worldFile') else None
        fac_sp = str(meta_sp.get('factionId') or '')
        if valid_cands and game_exp_dir is not None:
            game_elo_by_ep = _run_game_arena_peer_elo_tournament(
                world_id=wid_sp,
                family=fam_sp,
                world_file=wfile_sp,
                faction_id=fac_sp,
                valid_candidates=valid_cands,
                league_state_path=game_exp_dir / 'rl_league_state.json',
                worker_mode=game_arena_worker,
                node_bin=str(node_bin),
            )
            # Persist verified passing doctrines into the family Hall-of-Fame pool for Fictitious Self-Play.
            for s_idx in range(n_samples):
                rep_hof = game_reports_by_idx.get(s_idx) or {}
                cap_raw = results_by_idx[s_idx].get('game_capture_dir')
                if bool(rep_hof.get('ok')) and cap_raw and Path(cap_raw).is_dir():
                    try:
                        _record_game_arena_hof_champion(
                            game_exp_dir,
                            fam_sp,
                            Path(cap_raw),
                            reward=float(rep_hof.get('reward') or 0.0),
                            world_id=wid_sp,
                        )
                    except Exception:
                        pass

    grpo_turns: list[dict[str, Any]] = []
    episodes_out: list[dict[str, Any]] = []

    for sample_idx in range(n_samples):
        res = results_by_idx[sample_idx]
        ekey = str(res['ekey'])
        ep_key = str(res['ep_key'])
        exec_row = res['exec_row']
        exec_rows: list[dict[str, Any]] = list(res.get('exec_rows') or ())
        arch_rows: list[dict[str, Any]] = list(res.get('arch_rows') or ())
        kb_rows: list[dict[str, Any]] = list(res.get('kb_rows') or ())
        stdout_summary = res['stdout_summary']
        proxy_turns = res['proxy_turns']
        worker_turns = list(res.get('worker_turns') or ())
        proc_timed_out = bool(res['proc_timed_out'])

        # In multi-turn end-to-end architect/transfer runs, proxy_turns captures EVERY on-policy turn
        # (initial executor, architect KB/codebase curation, retry executor, transfer task) with exact IDs.
        if (use_architect or transfer_task_id) and proxy_turns:
            exact_turns, rec_turns = extract_evolve_exact_id_turns(None, proxy_turns)
            if not exact_turns and exec_row is not None:
                exact_turns, rec_turns = extract_evolve_exact_id_turns(exec_row, proxy_turns)
        else:
            exact_turns, rec_turns = extract_evolve_exact_id_turns(exec_row, proxy_turns)
        any_trunc = any(bool(t.get('truncated')) for t in exact_turns) or any(bool(t.get('truncated')) for t in rec_turns)

        step_res = None
        transfer_step_res = None
        if isinstance(stdout_summary, Mapping):
            s_results = stdout_summary.get('results')
            if isinstance(s_results, list) and s_results:
                if isinstance(s_results[0], Mapping):
                    step_res = s_results[0]
                if transfer_task_id and len(s_results) > 1 and isinstance(s_results[1], Mapping):
                    transfer_step_res = s_results[1]

        # Aggregate telemetry across all executor attempts in this episode (initial + retry).
        all_exec_rows = exec_rows if exec_rows else ([exec_row] if isinstance(exec_row, dict) else [])
        last_exec_row = all_exec_rows[-1] if all_exec_rows else None
        called_procs: list[str] = sorted({
            str(p)
            for er in all_exec_rows
            for p in (er.get('calledProcedures') or ())
            if p
        })
        nested_child_calls = sum(int(er.get('nestedChildCalls') or 0) for er in all_exec_rows)
        applied_kb_ids: list[str] = sorted({
            str(k)
            for er in all_exec_rows
            for k in (er.get('appliedKbIds') or ())
            if k
        })
        active_adapters: list[str] = sorted({
            str(a)
            for er in all_exec_rows
            for a in (er.get('activeWeightAdapters') or ())
            if a
        })
        active_soft_states: list[str] = sorted({
            str(s)
            for er in all_exec_rows
            for s in (er.get('activeSoftStates') or ())
            if s
        })
        changed_files: list[str] = sorted({
            str(f)
            for ar in arch_rows
            for f in (ar.get('changedFiles') or ())
            if f
        })
        sanity_regressed = any(
            ('sanity regression' in str(ar.get('reason') or '').lower())
            or (bool(ar.get('sanityCheckRan')) and not bool(ar.get('admitted')) and 'sanity' in str(ar.get('reason') or '').lower())
            for ar in arch_rows
        )

        t1_arch_rows = [
            ar for ar in arch_rows
            if not ar.get('taskId') or str(ar.get('taskId')) == task_id
        ]
        if isinstance(step_res, Mapping) and (use_architect or exec_row is None):
            initial_passed = bool(step_res.get('initialPassed', False))
            raw_passed = bool(step_res.get('finalPassed', initial_passed))
            initial_score = float(step_res.get('initialScore', 1.0 if initial_passed else 0.0) or 0.0)
            raw_reward = float(step_res.get('finalScore', 1.0 if raw_passed else initial_score) or 0.0)
            critical_failure = bool(step_res.get('criticalFailure', False))
            architect_intervened = bool(step_res.get('architectIntervened', bool(t1_arch_rows)))
            architect_admitted = bool(step_res.get('architectAdmitted', any(bool(ar.get('admitted')) for ar in t1_arch_rows)))
            src_row = last_exec_row if isinstance(last_exec_row, Mapping) else {}
            trace_summary = str(src_row.get('traceSummary') or step_res.get('traceSummary') or '')
            verifier_summary = str(step_res.get('verifierSummary') or src_row.get('verifierSummary') or '')
            workspace_diff = str(src_row.get('workspaceDiff') or '')
            milestones = list(src_row.get('milestones') or step_res.get('milestones') or ())
            execution_graph = list(src_row.get('executionGraph') or ())
            attempt_id = str(src_row.get('attemptId') or ep_key)
            call_id = src_row.get('callId')
            provenance = dict(src_row.get('provenance') or {})
        elif isinstance(exec_row, Mapping):
            final_row = last_exec_row if isinstance(last_exec_row, Mapping) else exec_row
            initial_passed = bool(exec_row.get('passed', False))
            initial_score = float(exec_row.get('reward', 1.0 if initial_passed else 0.0))
            raw_passed = bool(final_row.get('passed', False))
            raw_reward = float(final_row.get('reward', 1.0 if raw_passed else 0.0))
            critical_failure = bool(final_row.get('criticalFailure', False) or exec_row.get('criticalFailure', False))
            architect_intervened = bool(arch_rows)
            architect_admitted = any(
                bool(ar.get('admitted')) and (not ar.get('taskId') or str(ar.get('taskId')) == task_id)
                for ar in arch_rows
            )
            trace_summary = str(final_row.get('traceSummary') or '')
            verifier_summary = str(final_row.get('verifierSummary') or '')
            workspace_diff = str(final_row.get('workspaceDiff') or '')
            milestones = list(final_row.get('milestones') or ())
            execution_graph = list(final_row.get('executionGraph') or ())
            attempt_id = str(final_row.get('attemptId') or ep_key)
            call_id = final_row.get('callId')
            provenance = dict(final_row.get('provenance') or {})
        else:
            initial_passed = False
            raw_passed = False
            initial_score = 0.0
            raw_reward = 0.0
            critical_failure = False
            architect_intervened = False
            architect_admitted = False
            trace_summary = 'evolve_run_no_export'
            verifier_summary = ''
            workspace_diff = ''
            milestones = []
            execution_graph = []
            attempt_id = ep_key
            call_id = None
            provenance = {}

        transfer_passed: bool | None = None
        transfer_architect_admitted = False
        if transfer_step_res is not None:
            transfer_passed = bool(transfer_step_res.get('finalPassed', transfer_step_res.get('initialPassed', False)))
            transfer_architect_admitted = bool(transfer_step_res.get('architectAdmitted', False))
        if not transfer_architect_admitted and transfer_task_id:
            transfer_architect_admitted = any(
                bool(ar.get('admitted')) and str(ar.get('taskId') or '') == transfer_task_id
                for ar in arch_rows
            )

        if verified_kb_out is not None and kb_rows and (architect_admitted or transfer_architect_admitted or raw_passed):
            _append_verified_evolve_kb(
                kb_rows,
                verified_kb_out,
                excluded=frozenset(merged_excl),
                step=int(step),
                checkpoint_path=res.get('model_label'),
            )

        # Task-1 truncation vs Task-2/recovered truncation hygiene:
        #   - If Task 1 independently PASSED the Docker verifier (with no critical failure/sanity regression),
        #     neither a recovered intermediate length-hit nor a paired Task-2 truncation/timeout may erase
        #     Task 1's verified Docker pass.
        #   - Likewise, in evolve_architect, if Task 2 achieved a verified admitted 0->1 Architect repair
        #     (without subprocess timeout, critical failure, or sanity regression), an intermediate length-hit
        #     must not erase the verified Task-2 repair credit.
        #   - If Task 1 FAILED (and no verified Task-2 repair occurred) and hit truncation, keep
        #     effective_trunc=True so truncated failures strictly score 0.0 (zero partial credit).
        game_rep = game_reports_by_idx.get(sample_idx) or {}
        game_elo = game_elo_by_ep.get(ep_key) or {'elo_before': 1200.0, 'elo_after': 1200.0, 'elo_delta': 0.0}
        if is_game_arena and game_rep:
            raw_passed = bool(game_rep.get('ok', raw_passed))
            raw_reward = float(game_rep.get('reward', raw_reward) or 0.0)
        verified_t1_pass = bool(
            raw_passed
            and not critical_failure
            and not sanity_regressed
            and (not proc_timed_out or (transfer_task_id is not None and exec_row is not None))
        )
        verified_t2_repair = bool(
            eff_rubric == 'evolve_architect'
            and transfer_passed is True
            and transfer_architect_admitted
            and not proc_timed_out
            and not critical_failure
            and not sanity_regressed
        )
        # For evolve_game_arena, an intermediate recovered length-hit or soft wall-clock turn-limit
        # MUST NOT zero out a workspace that the independent match verifier actually type-checked
        # and simulated cleanly with zero runtime errors and positive worker delegation — otherwise
        # untouched fast baselines beat doctrines that spent real turns improving the code.
        # Hard subprocess timeouts (proc_timed_out), type/JSON errors, simulation runtime errors,
        # and zero-delegation doctrines still strictly score 0.0.
        verified_game_arena = bool(
            is_game_arena
            and game_rep
            and not bool(game_rep.get('untouchedZeroed'))
            and not proc_timed_out
            and not critical_failure
            and not bool(game_rep.get('hasTypeOrJsonError'))
            and int(game_rep.get('totalRuntimeErrors') or 0) == 0
            and int(game_rep.get('totalDelegations') or 0) > 0
        )
        effective_trunc = bool(any_trunc and not (verified_t1_pass or verified_t2_repair or verified_game_arena))
        effective_proc_timeout = bool(proc_timed_out and not verified_t1_pass)
        timed_out_ep = bool(
            effective_proc_timeout
            or effective_trunc
            or (exec_row is None and step_res is None)
            or (
                not raw_passed
                and not verified_t2_repair
                and not verified_game_arena
                and bool(re.search(r'aborted due to timeout|timed out|TimeoutError', trace_summary, re.I))
            )
        )
        p_toks = sum(int(t.get('prompt_tokens') or len(t.get('prompt_token_ids') or ())) for t in rec_turns)
        c_toks = sum(int(t.get('completion_tokens') or len(t.get('completion_token_ids') or ())) for t in rec_turns)
        peak_turn_toks = max(
            (
                int(t.get('prompt_tokens') or len(t.get('prompt_token_ids') or ()))
                + int(t.get('completion_tokens') or len(t.get('completion_token_ids') or ()))
                for t in rec_turns
            ),
            default=0,
        )
        high_turn_rot = bool(
            not raw_passed
            and not verified_t2_repair
            and not verified_game_arena
            and not critical_failure
            and (
                len(rec_turns) >= 20
                or (
                    peak_turn_toks >= HIGH_PEAK_TURN_ROT_TOKENS
                    if peak_turn_toks > 0
                    else (p_toks + c_toks) >= HIGH_TOKEN_ROT_TOKENS
                )
                or c_toks >= HIGH_COMPLETION_ROT_TOKENS
            )
        )
        outcome_label = (
            'timeout' if timed_out_ep
            else (
                'critical_failure' if critical_failure
                else ('task_success' if raw_passed else ('high_turn_context_rot' if high_turn_rot else 'task_failure'))
            )
        )
        scored_stub = {
            'outcome': outcome_label,
            'reward': {'quality': 1.0 if (raw_passed and not timed_out_ep and not critical_failure) else 0.0, 'graded': raw_reward},
            'timed_out': timed_out_ep,
            'critical_failure': critical_failure,
            'execution_graph': execution_graph,
            'initial_passed': initial_passed,
            'initial_score': initial_score,
            'final_score': raw_reward,
            'architect_intervened': architect_intervened,
            'architect_admitted': architect_admitted,
            'changed_files': changed_files,
            'sanity_regressed': sanity_regressed,
            'called_procedures_count': len(called_procs),
            'nested_child_calls': nested_child_calls,
            'applied_kb_count': len(applied_kb_ids),
            'transfer_passed': transfer_passed,
            'transfer_architect_admitted': transfer_architect_admitted,
            'evolve_arena': selected_arena_label,
            'evolve_dropout_mode': group_dropout_mode,
            **({
                'game_arena_report': game_rep,
                'elo_before': game_elo['elo_before'],
                'elo_after': game_elo['elo_after'],
            } if is_game_arena else {}),
        }
        outcome, rubric_score = score_episode_by_rubric(
            eff_rubric,
            scored_row=scored_stub,
            any_truncated=effective_trunc,
            reward_mode=reward_mode,
            max_partial_credit=max_partial_credit,
            model_calls=len(rec_turns),
            call_budget=int(max_model_requests),
            completion_tokens=c_toks,
            token_budget=int(inkling_token_budget),
            efficiency_bonus_cap=0.0 if float(concise_pass_bonus) <= 0.0 else None,
        )
        idiomatic_sig = extract_idiomatic_signals(rec_turns, scored_row=scored_stub)

        ep_record: dict[str, Any] = {
            'task_id': task_id,
            'task_family': _extract_task_family(task_row, fallback=str(task_spec.get('taskFamily') or eff_rubric)),
            'rubric_kind': eff_rubric,
            'rubric_score': rubric_score,
            'source_groups': source_groups,
            'group_id': group_id,
            'episode_key': ekey,
            'full_episode_key': ep_key,
            'attempt_id': attempt_id,
            'call_id': call_id,
            'outcome': outcome,
            'reward': float(rubric_score.reward),
            'passed': bool(rubric_score.passed),
            'initial_passed': initial_passed,
            'architect_intervened': architect_intervened,
            'architect_admitted': architect_admitted,
            'changed_files': changed_files,
            'sanity_regressed': sanity_regressed,
            'transfer_task_id': transfer_task_id,
            'transfer_passed': transfer_passed,
            'called_procedures': called_procs,
            'nested_child_calls': nested_child_calls,
            'applied_kb_ids': applied_kb_ids,
            'active_weight_adapters': active_adapters,
            'active_soft_states': active_soft_states,
            'timed_out': bool(rubric_score.timed_out),
            'critical_failure': critical_failure,
            'model_calls': len(rec_turns) + len(worker_turns),
            'inkling_calls': len(rec_turns),
            'worker_calls': len(worker_turns),
            'worker_calls_total': len(worker_turns),
            'worker_calls_succeeded': sum(1 for wt in worker_turns if wt.get('succeeded', True)),
            'worker_endpoint_active': bool(getattr(proxy, 'worker_endpoint', None)),
            'prompt_tokens': p_toks + sum(int(wt.get('prompt_tokens') or 0) for wt in worker_turns),
            'completion_tokens': c_toks + sum(int(wt.get('completion_tokens') or 0) for wt in worker_turns),
            'inkling_completion_tokens': c_toks,
            'worker_completion_tokens': sum(int(wt.get('completion_tokens') or 0) for wt in worker_turns),
            'total_tokens': p_toks + c_toks + sum(int(wt.get('prompt_tokens') or 0) + int(wt.get('completion_tokens') or 0) for wt in worker_turns),
            'repeated_actions': int(idiomatic_sig.repeated_actions),
            'idiomatic_signals': idiomatic_sig.to_dict(),
            'exact_id_turns': len(exact_turns),
            'verifier_summary': verifier_summary,
            'workspace_diff': workspace_diff,
            'milestones': milestones,
            'execution_graph': execution_graph,
            'evolve_domain': str(task_spec['domain']),
            'evolve_image': str(evolve_image),
            'provenance': provenance,
            'turns': rec_turns,
            **({
                'collection': 'experimental/game-selfplay-arenas',
                'synthetic_game_arena': True,
                'game_arena_worker': str(game_arena_worker),
                'game_arena_report': game_rep,
                'win_rate': float(game_rep.get('winRate') or 0.0),
                'improvement_over_baseline': float(game_rep.get('improvementOverBaseline') or 0.0),
                'total_delegations': int(game_rep.get('totalDelegations') or 0),
                'total_runtime_errors': int(game_rep.get('totalRuntimeErrors') or 0),
                'elo_before': float(game_elo['elo_before']),
                'elo_after': float(game_elo['elo_after']),
                'elo_delta': float(game_elo['elo_delta']),
            } if is_game_arena else {}),
        }
        if ev_conditioning_regime is not None:
            ep_record['effort_level'] = ev_conditioning_regime['effort']
            ep_record['delegation_mode'] = ev_conditioning_regime['delegation']
            ep_record['control_tag'] = ev_conditioning_regime['control_tag']
            ep_record['collection_steering_stripped'] = any(
                bool(t.get('collection_steering_stripped')) for t in proxy_turns
            )
        episodes_out.append(ep_record)

        # Split evolve_architect turn credit cleanly by phase so failed initial attempts NEVER earn
        # positive advantage from a subsequent Architect repair or Task-2 transfer.
        has_phase_tags = (
            eff_rubric == 'evolve_architect'
            and any(
                str(et.get('phase') or '').strip().lower() in ('initial_executor', 'architect', 'retry_executor')
                for et in exact_turns
            )
        )
        for et in exact_turns:
            if et.get('skip_rl') or et.get('reanchor_failed') or et.get('privileged_hindsight_injected'):
                continue
            et_phase = str(et.get('phase') or '').strip().lower()
            turn_scope: str | None = None
            turn_reward = float(rubric_score.reward)
            turn_passed = bool(rubric_score.passed)
            if has_phase_tags:
                if et_phase == 'initial_executor':
                    turn_scope = 'phase_initial_executor'
                    if initial_passed and not timed_out_ep and not critical_failure and not sanity_regressed:
                        turn_reward = float(rubric_score.reward)
                        turn_passed = True
                    else:
                        turn_reward = 0.0
                        turn_passed = False
                elif et_phase in ('architect', 'retry_executor'):
                    turn_scope = 'phase_architect_repair'
                    turn_reward = float(rubric_score.reward)
                    turn_passed = bool(rubric_score.passed)
            gt_row: dict[str, Any] = {
                'task_id': task_id,
                'source_groups': source_groups,
                'group_id': group_id,
                'episode_id': ep_key,
                'rubric_kind': eff_rubric,
                'prompt_ids': et['prompt_ids'],
                'completion_ids': et['completion_ids'],
                'sampling_logprobs': et['sampling_logprobs'],
                'reward': turn_reward,
                'passed': turn_passed,
                'timed_out': bool(rubric_score.timed_out),
                'truncated': bool(
                    effective_trunc
                    or (et.get('truncated') and not rubric_score.passed and not verified_t2_repair)
                ),
            }
            if turn_scope is not None:
                gt_row['reward_scope'] = turn_scope
            if et_phase:
                gt_row['phase'] = et_phase
            grpo_turns.append(gt_row)

    apply_tinker_reward_shaping(
        episodes_out,
        concise_pass_bonus=float(concise_pass_bonus),
        idiomatic_bonus=float(idiomatic_bonus),
        concise_all_pass=bool(concise_all_pass),
        budget_exhaustion_penalty=float(budget_exhaustion_penalty),
        bloated_pass_penalty=float(bloated_pass_penalty),
    )
    reward_by_ep = {ep['full_episode_key']: float(ep['reward']) for ep in episodes_out}
    for gt in grpo_turns:
        eid = gt['episode_id']
        if eid in reward_by_ep:
            if gt.get('reward_scope') == 'phase_initial_executor' and gt.get('passed') is False:
                # Never leak positive Architect repair / transfer reward back onto a failed initial attempt;
                # preserve 0.0 (or any negative penalty if the episode itself failed with penalty).
                gt['reward'] = min(0.0, reward_by_ep[eid])
            else:
                gt['reward'] = reward_by_ep[eid]

    # Privileged-hindsight OPSD retry pass for 0-pass frontier groups (strictly excluded from GRPO `grpo_turns`,
    # feeding ONLY verified passing retry turns with hindsight stripped into `collect_evolve_opsd_twins` -> CE).
    # Even when `hindsight_bank` has no sibling pass yet, synthesize a sanitized verifier-diagnostic hint from
    # the group's failed attempts so 0-pass frontier groups still produce verified OPSD repair trajectories.
    if (
        bool(hindsight_opsd_retry)
        and episodes_out
        and not any(bool(ep.get('passed')) for ep in episodes_out)
        and task_id not in excluded
    ):
        eff_retry_hints = _combine_hindsight_retry_hints(episodes_out, hindsight_hints, max_total=3)
        if eff_retry_hints:
            def _execute_evolve_hindsight_retry(*, async_mode: bool = False) -> dict[str, Any] | None:
                async_dir = (work_dir / 'hindsight_opsd_async' / group_id) if async_mode else None
                try:
                    retry_res = _run_attempt(
                        n_samples,
                        force_privileged_hindsight=True,
                        override_hindsight_hints=eff_retry_hints,
                        attempt_parent_dir=async_dir,
                    )
                    retry_exec_rows: list[dict[str, Any]] = list(retry_res.get('exec_rows') or ())
                    retry_exec_row = retry_res.get('exec_row')
                    retry_proxy_turns = list(retry_res.get('proxy_turns') or ())
                    retry_stdout = retry_res.get('stdout_summary')
                    retry_timed_out = bool(retry_res.get('proc_timed_out'))
                    retry_passed = False
                    retry_crit = False
                    if isinstance(retry_stdout, Mapping):
                        sr = retry_stdout.get('results')
                        if isinstance(sr, list) and sr and isinstance(sr[0], Mapping):
                            retry_passed = bool(sr[0].get('finalPassed', sr[0].get('initialPassed', False)))
                            retry_crit = bool(sr[0].get('criticalFailure', False))
                    elif isinstance(retry_exec_row, Mapping):
                        last_r = retry_exec_rows[-1] if retry_exec_rows else retry_exec_row
                        retry_passed = bool(last_r.get('passed', False))
                        retry_crit = bool(last_r.get('criticalFailure', False))
                    if retry_passed and not retry_timed_out and not retry_crit:
                        _, retry_rec_turns = extract_evolve_exact_id_turns(retry_exec_row, retry_proxy_turns)
                        if retry_rec_turns:
                            return {
                                'task_id': task_id,
                                'source_groups': source_groups,
                                'group_id': group_id,
                                'full_episode_key': str(retry_res['ep_key']),
                                'episode_key': str(retry_res['ekey']),
                                'attempt_id': str(retry_res['ep_key']),
                                'rubric_kind': eff_rubric,
                                'evolve_domain': str(task_spec['domain']),
                                'evolve_image': str(task_spec.get('dockerImage') or evolve_image),
                                'passed': True,
                                'timed_out': False,
                                'critical_failure': False,
                                'reward': 1.0,
                                'outcome': 'hindsight_opsd_pass',
                                'hindsight_privileged': True,
                                'hindsight_privileged_retry': True,
                                'hindsight_hint_source': 'hindsight_bank' if hindsight_hints else 'group_verifier_diagnostic',
                                'skip_rl': True,
                                'turns': retry_rec_turns,
                                'provenance': {'hindsight_privileged': True},
                            }
                except Exception as exc:
                    print(
                        json.dumps(
                            {
                                'event': 'hindsight_opsd_retry_failed',
                                'task_id': task_id,
                                'group_id': group_id,
                                'error': f'{type(exc).__name__}: {exc}',
                            },
                            sort_keys=True,
                        ),
                        file=sys.stderr,
                        flush=True,
                    )
                finally:
                    if async_dir is not None and async_dir.exists():
                        shutil.rmtree(async_dir, ignore_errors=True)
                return None

            if async_opsd_queue is not None:
                async_opsd_queue.submit(
                    lambda: _execute_evolve_hindsight_retry(async_mode=True),
                    failed_episodes=episodes_out,
                    step=step,
                    checkpoint_path=checkpoint_path,
                )
            else:
                retry_ep = _execute_evolve_hindsight_retry(async_mode=False)
                if retry_ep is not None:
                    episodes_out.append(retry_ep)

    if is_game_arena and game_exp_dir is not None and episodes_out:
        try:
            import tinker_game_selfplay as tgs

            exp_rows = []
            for ep in episodes_out:
                rep = ep.get('game_arena_report') if isinstance(ep.get('game_arena_report'), Mapping) else {}
                meta_sp = task_spec.get('metadata') if isinstance(task_spec.get('metadata'), Mapping) else {}
                exp_rows.append({
                    'schema': tgs.SCHEMA_SELFPLAY_EPISODE,
                    'collection': 'experimental/game-selfplay-arenas',
                    'split': str(task_row.get('original_split') or 'train'),
                    'step': int(step),
                    'group_id': group_id,
                    'episode_id': ep['full_episode_key'],
                    'task_id': task_id,
                    'world_id': str(meta_sp.get('worldId') or task_id.removeprefix('game-arena:')),
                    'family': str(ep.get('task_family') or 'game-arenas'),
                    'faction_id': str(meta_sp.get('factionId') or ''),
                    'worker_mode': str(game_arena_worker),
                    'passed': bool(ep['passed']),
                    'reward': float(ep['reward']),
                    'game_reward': float(rep.get('reward') or 0.0),
                    'win_rate': float(ep.get('win_rate') or 0.0),
                    'improvement_over_baseline': float(ep.get('improvement_over_baseline') or 0.0),
                    'total_delegations': int(ep.get('total_delegations') or 0),
                    'total_runtime_errors': int(ep.get('total_runtime_errors') or 0),
                    'elo_before': float(ep.get('elo_before') or 1200.0),
                    'elo_after': float(ep.get('elo_after') or 1200.0),
                    'elo_delta': float(ep.get('elo_delta') or 0.0),
                    'timestamp': datetime.now(timezone.utc).isoformat(),
                })
            tgs.append_jsonl(game_exp_dir / 'rl_game_arena_episodes.jsonl', exp_rows)
        except Exception:
            pass

    return grpo_turns, episodes_out


def collect_evolve_opsd_twins(
    episodes: Sequence[Mapping[str, Any]],
    *,
    excluded: frozenset[str] = frozenset(),
    step: int = 0,
    checkpoint_path: str | None = None,
) -> list[dict[str, Any]]:
    """Build ``natlang.opsd-evolve-twin/1`` pairs whenever an ``evolve_swe``/``evolve_architect`` group
    (or any 0-pass frontier group with a verified ``hindsight_privileged_retry`` pass) has BOTH passing & failing attempts.

    Fail-closed against ``excluded``. Answers are strictly withheld; failed student attempts always carry
    ``verified=False`` and verified passing sibling/hindsight-retry attempts carry ``verified=True`` (with any
    privileged hindsight segments stripped) so live OPSD training and ``LFM3-1.7B`` distillation stay strictly
    zero-leakage.
    """
    import convert_evolve_streams as ces

    by_group: dict[tuple[str, str], list[Mapping[str, Any]]] = {}
    has_hindsight_retry_groups: set[tuple[str, str]] = set()
    for ep in episodes:
        tid = str(ep.get('task_id') or '')
        if not tid or tid in excluded:
            continue
        sgs = ep.get('source_groups') or ()
        if any(str(g) in excluded for g in sgs if g):
            continue
        gid = str(ep.get('group_id') or '0')
        if bool(ep.get('hindsight_privileged_retry')) or bool(ep.get('hindsight_privileged')):
            has_hindsight_retry_groups.add((tid, gid))
        by_group.setdefault((tid, gid), []).append(ep)

    twins_out: list[dict[str, Any]] = []
    for (tid, gid), grp in sorted(by_group.items()):
        is_hindsight_grp = (tid, gid) in has_hindsight_retry_groups
        if not is_hindsight_grp:
            grp = [ep for ep in grp if str(ep.get('rubric_kind') or '') in ('evolve_swe', 'evolve_architect')]
        if not grp:
            continue
        passing = [
            ep for ep in grp
            if bool(ep.get('passed'))
            and not bool(ep.get('timed_out'))
            and not bool(ep.get('critical_failure'))
            and bool(ep.get('turns'))
        ]
        failing = [ep for ep in grp if not bool(ep.get('passed'))]
        if not passing or not failing:
            continue
        def _is_opsd_concise(ep: Mapping[str, Any]) -> int:
            turns = list(ep.get('turns') or ())
            n_t = len(turns)
            peak_t = max(
                (
                    int(rt.get('prompt_tokens') or len(rt.get('prompt_token_ids') or ()))
                    + int(rt.get('completion_tokens') or len(rt.get('completion_token_ids') or ()))
                    for rt in turns
                    if isinstance(rt, Mapping)
                ),
                default=0,
            )
            comp_t = sum(
                int(rt.get('completion_tokens') or len(rt.get('completion_token_ids') or ()))
                for rt in turns
                if isinstance(rt, Mapping)
            )
            tot = int(ep.get('total_tokens') or 0)
            ok_t = n_t <= DEFAULT_OPSD_MAX_EPISODE_TURNS
            ok_peak = peak_t <= 0 or peak_t <= DEFAULT_OPSD_MAX_PEAK_TURN_TOKENS
            ok_comp = comp_t <= 0 or comp_t <= DEFAULT_OPSD_MAX_EPISODE_COMPLETION_TOKENS
            ok_tot = tot <= 0 or tot <= DEFAULT_OPSD_MAX_EPISODE_TOTAL_TOKENS
            return 1 if (ok_t and ok_peak and ok_comp and ok_tot) else 0

        best_pass = max(
            passing,
            key=lambda e: (
                0 if bool(e.get('hindsight_privileged_retry')) else 1,
                _is_opsd_concise(e),
                float(e.get('reward') or 0.0),
                -int(e.get('completion_tokens') or 0),
                -int(e.get('model_calls') or 0),
            ),
        )
        used_hindsight = bool(best_pass.get('hindsight_privileged_retry') or best_pass.get('hindsight_privileged'))
        retry_turns = []
        for idx, t in enumerate(best_pass.get('turns') or ()):
            clean_prompt, _ = strip_privileged_hindsight_from_messages(list(t.get('prompt') or t.get('messages') or ()))
            p_tok_ids = t.get('student_prompt_ids') or t.get('prompt_token_ids')
            retry_turns.append({
                'turn_index': int(t.get('turn_index', idx)),
                'invocation_id': str(t.get('invocation_id') or f'inv_{idx}'),
                'verified': True,
                'prompt': clean_prompt,
                'tools': list(t.get('tools') or ()),
                'target': dict(t.get('target') or {}),
                **({'prompt_token_ids': list(p_tok_ids)} if p_tok_ids else {}),
                **({'completion_token_ids': list(t['completion_token_ids'])} if t.get('completion_token_ids') else {}),
            })
        for fail_ep in failing:
            facts: list[dict[str, str]] = []
            vs = ces._sanitize_diagnostic_text(str(fail_ep.get('verifier_summary') or ''))
            if vs:
                facts.append({'kind': 'attempt_feedback', 'text': f'Verifier failure on initial attempt: {vs}'})
            ms = fail_ep.get('milestones') or ()
            if ms:
                ms_txt = ', '.join(
                    f"{m.get('name')}:{m.get('status')}"
                    for m in ms
                    if isinstance(m, Mapping) and m.get('name')
                )
                if ms_txt:
                    facts.append({'kind': 'attempt_feedback', 'text': f'Observed milestones before failure: {ms_txt}'})
            if not facts:
                out_lbl = str(fail_ep.get('outcome') or 'task_failure')
                facts.append({'kind': 'attempt_feedback', 'text': f'Initial attempt failed verification ({out_lbl}).'})

            fail_turns = [
                {
                    'turn_index': int(t.get('turn_index', idx)),
                    'invocation_id': str(t.get('invocation_id') or f'inv_{idx}'),
                    'verified': False,
                    'prompt': strip_privileged_hindsight_from_messages(list(t.get('prompt') or t.get('messages') or ()))[0],
                    'tools': list(t.get('tools') or ()),
                    'target': dict(t.get('target') or {}),
                    **({'prompt_token_ids': list(t['prompt_token_ids'])} if t.get('prompt_token_ids') else {}),
                    **({'completion_token_ids': list(t['completion_token_ids'])} if t.get('completion_token_ids') else {}),
                }
                for idx, t in enumerate(fail_ep.get('turns') or ())
            ]
            sgs = fail_ep.get('source_groups') or ()
            src_group = str(sgs[0]) if isinstance(sgs, Sequence) and not isinstance(sgs, (str, bytes)) and sgs else tid
            prov = dict(fail_ep.get('provenance') or {})
            prov.update({
                'source': 'tinker_online_evolve_rl',
                'group_id': gid,
                'training_step': int(step),
                'checkpoint_path': checkpoint_path,
                'evolve_image': fail_ep.get('evolve_image'),
                **({'hindsight_privileged': True} if used_hindsight else {}),
            })
            twins_out.append({
                'schema': 'natlang.opsd-evolve-twin/1',
                'task_id': tid,
                'source_group': src_group,
                'domain': fail_ep.get('evolve_domain') or 'software-engineering',
                'split': 'train',
                'failed_attempt_id': str(fail_ep.get('attempt_id') or fail_ep.get('full_episode_key') or ''),
                'verified_retry_attempt_id': str(best_pass.get('attempt_id') or best_pass.get('full_episode_key') or ''),
                'answers_withheld': True,
                'hindsight_privileged': used_hindsight,
                'fact_kinds': sorted({f['kind'] for f in facts}),
                'diagnostic_facts': facts,
                'student_turns': fail_turns,
                'verified_retry_turns': retry_turns,
                'provenance': prov,
            })
    return twins_out


def archive_evolve_opsd_twins(
    episodes: Sequence[Mapping[str, Any]],
    out_path: str | os.PathLike[str],
    *,
    excluded: frozenset[str] = frozenset(),
    step: int = 0,
    checkpoint_path: str | None = None,
) -> int:
    """Archive ``natlang.opsd-evolve-twin/1`` pairs whenever an ``evolve_swe`` group has BOTH passing & failing attempts."""
    twins_to_write = collect_evolve_opsd_twins(
        episodes,
        excluded=excluded,
        step=step,
        checkpoint_path=checkpoint_path,
    )
    if not twins_to_write:
        return 0
    dest = Path(out_path)
    dest.parent.mkdir(parents=True, exist_ok=True)
    with dest.open('a', encoding='utf-8', newline='\n') as fh:
        for twin in twins_to_write:
            fh.write(json.dumps(twin, ensure_ascii=False) + '\n')
    return len(twins_to_write)


def build_opsd_twin_ce_datums(
    twins: Sequence[Mapping[str, Any]],
    *,
    renderer: Any | None = None,
    tokenizer: Any | None = None,
    excluded: frozenset[str] = frozenset(),
    max_datums: int = DEFAULT_OPSD_MAX_DATUMS_PER_STEP,
    action_weight: float = DEFAULT_OPSD_ACTION_WEIGHT,
    max_episode_turns: int = DEFAULT_OPSD_MAX_EPISODE_TURNS,
    max_episode_total_tokens: int = DEFAULT_OPSD_MAX_EPISODE_TOTAL_TOKENS,
    max_episode_peak_turn_tokens: int = DEFAULT_OPSD_MAX_PEAK_TURN_TOKENS,
    max_episode_completion_tokens: int = DEFAULT_OPSD_MAX_EPISODE_COMPLETION_TOKENS,
    max_datums_per_twin: int = DEFAULT_OPSD_MAX_DATUMS_PER_TWIN,
    max_seq_len: int = DEFAULT_MAX_SEQ_LEN,
    tinker_mod: Any | None = None,
) -> tuple[list[Any], dict[str, Any]]:
    """Convert concise verified passing OPSD retry turns into masked action-NLL Tinker CE datums (Item 3).

    Enforces strict invariants:
      - Fail-closed held-out exclusion (zero held-out leakage).
      - Requires ``answers_withheld=True`` on every twin and ``verified=True`` on every retry turn.
      - NEVER trains CE on ``student_turns`` (``verified=False``) or bloated context-rot episodes
        exceeding ``max_episode_turns`` (default 16).
      - Reuses ``tinker_segmented_distill.extract_segments_from_trajectory`` to strip reasoning from history
        and mask out broken edit turns (``include_action_nll=False``).
      - Prioritizes verified repair turns and shortest clean trajectories (capped per twin so one episode
        cannot monopolize the step CE budget).
      - Applies ``0.0`` CE weight on prompt/history tokens and ``action_weight`` ONLY on verified action tokens.
    """
    import tinker_segmented_distill as tsd

    stats: dict[str, Any] = {
        'twins_in': len(twins),
        'twins_deduped': 0,
        'skipped_held': 0,
        'skipped_answers_not_withheld': 0,
        'skipped_bloated_twins': 0,
        'skipped_unverified_turns': 0,
        'skipped_renderer_errors': 0,
        'masked_broken_turns': 0,
        'repair_turns_used': 0,
        'datums_built': 0,
    }
    cap = int(max_datums)
    base_weight = float(action_weight)
    max_ep_turns = int(max_episode_turns)
    per_twin_cap = max(1, int(max_datums_per_twin))
    if not twins or cap <= 0 or base_weight <= 0.0:
        return [], stats
    if tinker_mod is None:
        import tinker as tinker_mod

    candidate_segments: list[tuple[bool, int, int, str, Any, Mapping[str, Any]]] = []
    seen_retry_keys: set[tuple[str, str]] = set()
    for twin_idx, twin in enumerate(twins):
        if not isinstance(twin, Mapping):
            continue
        if twin.get('answers_withheld') is not True:
            stats['skipped_answers_not_withheld'] += 1
            continue
        if row_is_held(twin, excluded) or _evolve_row_is_held(twin, excluded):
            stats['skipped_held'] += 1
            continue
        tid = str(twin.get('task_id') or '')
        retry_id = str(twin.get('verified_retry_attempt_id') or '')
        dedup_key = (tid, retry_id)
        if tid and retry_id and dedup_key in seen_retry_keys:
            stats['twins_deduped'] += 1
            continue
        if tid and retry_id:
            seen_retry_keys.add(dedup_key)

        raw_retry = list(twin.get('verified_retry_turns') or ())
        if max_ep_turns > 0 and len(raw_retry) > max_ep_turns:
            stats['skipped_bloated_twins'] += 1
            continue
        est_peak_turn = max(
            (
                int(rt.get('prompt_tokens') or len(rt.get('prompt_token_ids') or ()))
                + int(rt.get('completion_tokens') or len(rt.get('completion_token_ids') or ()))
                for rt in raw_retry
                if isinstance(rt, Mapping)
            ),
            default=0,
        )
        est_comp_toks = sum(
            int(rt.get('completion_tokens') or len(rt.get('completion_token_ids') or ()))
            for rt in raw_retry
            if isinstance(rt, Mapping)
        )
        if int(max_episode_peak_turn_tokens) > 0 and est_peak_turn > int(max_episode_peak_turn_tokens):
            stats['skipped_bloated_twins'] += 1
            continue
        if int(max_episode_completion_tokens) > 0 and est_comp_toks > int(max_episode_completion_tokens):
            stats['skipped_bloated_twins'] += 1
            continue
        if int(max_episode_total_tokens) > 0:
            est_twin_toks = sum(
                int(rt.get('prompt_tokens') or len(rt.get('prompt_token_ids') or ()))
                + int(rt.get('completion_tokens') or len(rt.get('completion_token_ids') or ()))
                for rt in raw_retry
                if isinstance(rt, Mapping)
            )
            if est_twin_toks > int(max_episode_total_tokens):
                stats['skipped_bloated_twins'] += 1
                continue
        verified_turns: list[dict[str, Any]] = []
        for rt in raw_retry:
            if not isinstance(rt, Mapping) or rt.get('verified') is not True:
                stats['skipped_unverified_turns'] += 1
                continue
            clean_msgs, _ = strip_privileged_hindsight_from_messages(list(rt.get('prompt') or rt.get('messages') or ()))
            verified_turns.append({
                'invocation_role': 'root',
                'actor_role': 'inkling',
                'is_decision_score': False,
                'truncated': False,
                'messages': clean_msgs,
                'tools': list(rt.get('tools') or ()),
                'target': dict(rt.get('target') or {}),
                'prompt_token_ids': rt.get('prompt_token_ids'),
                'completion_token_ids': rt.get('completion_token_ids'),
            })
        if not verified_turns:
            continue

        ep_for_seg = {
            'schema': 'natlang.rollout/1',
            'id': retry_id or tid or 'opsd_retry',
            'task_id': tid,
            'source_group': twin.get('source_group'),
            'split': twin.get('split', 'train'),
            'passed': True,
            'timed_out': False,
            'reward': 1.0,
            'turns': verified_turns,
        }
        twin_key = f'{tid}:{retry_id or twin_idx}'
        ep_len = len(verified_turns)
        segments = tsd.extract_segments_from_trajectory(ep_for_seg, min_val_score=0.0, excluded=excluded)
        for seg in segments:
            if not seg.include_action_nll:
                stats['masked_broken_turns'] += 1
                continue
            src_turn = verified_turns[seg.turn_index] if 0 <= seg.turn_index < len(verified_turns) else {}
            candidate_segments.append((bool(seg.is_repair_turn), ep_len, int(seg.turn_index), twin_key, seg, src_turn))

    _opsd_high_value_tools = frozenset({
        'write_file', 'edit_file', 'edit', 'eval', 'return_result', 'submit', 'apply_patch',
    })
    _opsd_boilerplate_tools = frozenset({
        'read_file', 'list_files', 'grep_files', 'search_files', 'glob', 'ls',
    })

    def _opsd_action_tier(seg_obj: Any, src_t: Mapping[str, Any], ep_n: int) -> int:
        if bool(seg_obj.is_repair_turn):
            return 0
        target = getattr(seg_obj, 'teacher_action', None)
        if not isinstance(target, Mapping):
            target = src_t.get('target') if isinstance(src_t.get('target'), Mapping) else {}
        tool_names: set[str] = set()
        for tc in (target.get('tool_calls') or ()):
            if not isinstance(tc, Mapping):
                continue
            fn = tc.get('function') if isinstance(tc.get('function'), Mapping) else {}
            tname = str(fn.get('name') or tc.get('name') or '').strip()
            if tname:
                tool_names.add(tname)
        is_final = ep_n > 0 and int(seg_obj.turn_index) >= (ep_n - 1)
        if (tool_names & _opsd_high_value_tools) or is_final:
            return 1
        if tool_names and tool_names.issubset(_opsd_boilerplate_tools):
            return 3
        return 2

    # Prioritize verified repair turns first, then shortest clean episodes, and within each episode
    # prioritize solution/verification/final turns (write_file/eval/return_result, descending turn_index)
    # over Turn 0-1 read_file exploration boilerplate.
    candidate_segments.sort(
        key=lambda item: (
            not item[0],
            item[1],
            _opsd_action_tier(item[4], item[5], item[1]),
            -item[2],
        )
    )

    ce_specs: list[dict[str, Any]] = []
    used_per_twin: dict[str, int] = {}
    for is_repair, _ep_len, _t_idx, twin_key, seg, src_turn in candidate_segments:
        if len(ce_specs) >= cap:
            break
        if used_per_twin.get(twin_key, 0) >= per_twin_cap:
            continue
        prompt_ids: list[int] = []
        action_ids: list[int] = []
        if renderer is not None:
            try:
                from tml_renderers import chat as tr_chat, tinker as tr_tinker
                from tinker_natlang import _normalize_target_message

                _, p_ids, _ = render_oai_request_to_inkling(seg.history_messages, seg.tools or None, renderer)
                norm_msgs = [_normalize_message_for_renderer(m) for m in seg.history_messages]
                norm_msgs.append(_normalize_target_message(seg.teacher_action))
                full_ml = tr_chat.MessageList.from_openai_chat_dicts(norm_msgs, tools=list(seg.tools) or None)
                ex = renderer.render_for_sft(full_ml)[-1]
                mi_full, _ = tr_tinker.training_example_to_tinker_model_input_and_weights(ex)
                full_ids = [int(t) for ch in mi_full.chunks for t in ch.tokens]
                if full_ids[:len(p_ids)] == p_ids and len(full_ids) > len(p_ids):
                    prompt_ids = p_ids
                    action_ids = full_ids[len(p_ids):]
            except Exception as exc:
                stats['skipped_renderer_errors'] += 1
                print(
                    f'[opsd] skipping segment turn={seg.turn_index} due to renderer error: {exc!r}',
                    file=sys.stderr,
                    flush=True,
                )
                continue
            if not prompt_ids or not action_ids:
                stats['skipped_renderer_errors'] += 1
                continue
        else:
            if tokenizer is not None and hasattr(tokenizer, 'encode'):
                try:
                    prompt_ids, action_ids, _ = tsd.render_segment_prompt_and_action(seg, renderer=None, tokenizer=tokenizer)
                except Exception:
                    prompt_ids, action_ids = [], []
            if not prompt_ids or not action_ids:
                raw_p = src_turn.get('student_prompt_ids') or src_turn.get('prompt_token_ids')
                raw_c = src_turn.get('completion_token_ids')
                if isinstance(raw_p, list) and raw_p and isinstance(raw_c, list) and raw_c:
                    prompt_ids = [int(x) for x in raw_p]
                    action_ids = [int(x) for x in raw_c]

        if not prompt_ids or not action_ids:
            continue
        full = prompt_ids + action_ids
        if len(full) < 2 or len(full) > int(max_seq_len):
            continue
        n_zero = max(0, len(prompt_ids) - 1)
        eff_weight = base_weight * (1.25 if is_repair else 1.0)
        weights = [0.0] * n_zero + [float(eff_weight)] * len(action_ids)
        ce_specs.append({
            'input_ids': full[:-1],
            'target_ids': full[1:],
            'weights': weights,
            'role': 'opsd_verified_action_nll',
        })
        used_per_twin[twin_key] = used_per_twin.get(twin_key, 0) + 1
        if is_repair:
            stats['repair_turns_used'] += 1

    # Normalize CE weights by total action tokens across the batch so auxiliary CE loss cannot
    # overwhelm RL policy-gradient steps when opted into (--train-opsd-twins).
    total_ce_action_tokens = sum(sum(1 for w in sp['weights'] if w > 0.0) for sp in ce_specs)
    if total_ce_action_tokens > 0:
        norm_div = max(1.0, float(total_ce_action_tokens) / 32.0)
        for sp in ce_specs:
            sp['weights'] = [float(w) / norm_div if w > 0.0 else 0.0 for w in sp['weights']]

    _, ce_datums = tsd.specs_to_tinker_datums([], ce_specs, tinker_mod)
    stats['datums_built'] = len(ce_datums)
    return ce_datums, stats


def run_task_group(
    task_row: Mapping[str, Any],
    *,
    group_id: str,
    group_size: int,
    work_dir: Path,
    proxy: TinkerSamplingProxy,
    step: int,
    rubric_kind: str = 'natlang_grpo',
    case_seconds: int = DEFAULT_CASE_SECONDS,
    max_model_requests: int = 40,
    max_turns: int = 40,
    temperature: float = 1.0,
    top_p: float = 0.95,
    seed_base: int = 1000,
    max_workers: int = 4,
    episode_semaphore: threading.Semaphore | None = None,
    reward_mode: str = 'bounded-graded',
    max_partial_credit: float = 0.4,
    concise_pass_bonus: float = 0.0,
    idiomatic_bonus: float = 0.0,
    concise_all_pass: bool = False,
    budget_exhaustion_penalty: float = 0.10,
    bloated_pass_penalty: float = 0.0,
    inkling_token_budget: int = 12000,
    authoring_char_budget: int = 4000,
    native_state_endpoint: str | None = None,
    kb_consumer_endpoint: str | None = None,
    kb_consumer_model_id: str | None = None,
    confirmation_eval_fn: Callable[..., dict[str, Any]] | None = None,
    kb_lift_eval_fn: Callable[..., dict[str, Any]] | None = None,
    joint_selfplay_ratio: float = 0.0,
    evolve_domain: str | os.PathLike[str] = DEFAULT_EVOLVE_DOMAIN,
    evolve_arena_root: str | os.PathLike[str] | None = None,
    evolve_domain_dropout: bool = True,
    evolve_image: str = DEFAULT_EVOLVE_IMAGE,
    evolve_max_seconds: int = DEFAULT_EVOLVE_MAX_SECONDS,
    evolve_max_turns: int = DEFAULT_EVOLVE_MAX_TURNS,
    game_arena_max_turns: int = DEFAULT_GAME_ARENA_MAX_TURNS,
    evolve_exclusions: str | os.PathLike[str] | None = None,
    evolve_architect_rounds: int = 1,
    evolve_transfer_task: Mapping[str, Any] | None = None,
    evolve_weights: str | os.PathLike[str] | None = None,
    evolve_compile_site_url: str | None = None,
    verified_kb_out: Path | None = None,
    excluded: frozenset[str] = frozenset(),
    hindsight_hints: Sequence[Mapping[str, Any] | str] | None = None,
    hindsight_opsd_retry: bool = True,
    async_opsd_queue: AsyncHindsightOpsdQueue | None = None,
    checkpoint_path: str = '',
    effort_delegation_conditioning: str = 'delegation',
    collection_steering_ratio: float = 0.75,
    game_arena_worker: str = 'sim',
    game_arena_experimental_dir: str | os.PathLike[str] | None = None,
    evolve_cli_path: str | os.PathLike[str] | None = None,
    evolve_subprocess_fn: Callable[..., Any] = subprocess.run,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Run ``group_size`` real Natlang episodes for one task, dispatch its rubric, and apply pass-only shaping.

    Returns ``(grpo_turn_rows, scored_episode_records)``.
    """
    if rubric_kind in ('evolve_swe', 'evolve_architect', 'evolve_game_arena'):
        return run_evolve_swe_group(
            task_row,
            group_id=group_id,
            group_size=group_size,
            work_dir=work_dir,
            proxy=proxy,
            rubric_kind=rubric_kind,
            enable_architect=(rubric_kind == 'evolve_architect'),
            architect_rounds=evolve_architect_rounds,
            transfer_task_row=evolve_transfer_task,
            evolve_domain=(DEFAULT_GAME_ARENA_DOMAIN if rubric_kind == 'evolve_game_arena' else evolve_domain),
            evolve_arena_root=evolve_arena_root,
            evolve_domain_dropout=evolve_domain_dropout,
            evolve_image=evolve_image,
            evolve_max_seconds=evolve_max_seconds,
            evolve_max_turns=evolve_max_turns,
            game_arena_max_turns=game_arena_max_turns,
            evolve_exclusions=evolve_exclusions,
            evolve_weights=evolve_weights,
            evolve_compile_site_url=evolve_compile_site_url,
            verified_kb_out=verified_kb_out,
            step=step,
            excluded=excluded,
            temperature=temperature,
            max_workers=max_workers,
            episode_semaphore=episode_semaphore,
            reward_mode=reward_mode,
            max_partial_credit=max_partial_credit,
            concise_pass_bonus=concise_pass_bonus,
            idiomatic_bonus=idiomatic_bonus,
            concise_all_pass=concise_all_pass,
            budget_exhaustion_penalty=budget_exhaustion_penalty,
            bloated_pass_penalty=bloated_pass_penalty,
            max_model_requests=max_model_requests,
            inkling_token_budget=int(inkling_token_budget),
            hindsight_hints=hindsight_hints,
            hindsight_opsd_retry=hindsight_opsd_retry,
            async_opsd_queue=async_opsd_queue,
            checkpoint_path=checkpoint_path,
            effort_delegation_conditioning=effort_delegation_conditioning,
            collection_steering_ratio=collection_steering_ratio,
            game_arena_worker=game_arena_worker,
            game_arena_experimental_dir=game_arena_experimental_dir,
            evolve_cli_path=evolve_cli_path,
            subprocess_run_fn=evolve_subprocess_fn,
        )

    if rubric_kind == 'counterfactual_lift' and is_librarian_kb_task(task_row):
        return run_librarian_kb_group(
            task_row,
            group_id=group_id,
            group_size=group_size,
            proxy=proxy,
            temperature=temperature,
            top_p=top_p,
            seed_base=seed_base,
            kb_consumer_endpoint=kb_consumer_endpoint or native_state_endpoint,
            kb_consumer_model_id=kb_consumer_model_id,
            kb_lift_eval_fn=kb_lift_eval_fn,
        )

    from natlang_neuralese.common.jsonio import read_jsonl
    from natlang_neuralese.rl import task_rollouts

    gdir = work_dir / 'groups' / group_id
    if gdir.exists():
        # Never reuse stale journal/row outputs left behind by an interrupted run after an earlier checkpoint:
        # on-policy RL requires fresh rollouts sampled from the current policy at every step.
        shutil.rmtree(gdir)
    gdir.mkdir(parents=True, exist_ok=True)
    chat_cfg_path = gdir / 'chat-config.json'
    chat_cfg_path.write_text(json.dumps({'top_p': float(top_p)}) + '\n', encoding='utf-8')
    prepared_row: Mapping[str, Any] = task_row
    memetic_spec_path: Path | None = None
    if is_memetic_world_task(task_row):
        memetic_endpoint = (
            native_state_endpoint
            or kb_consumer_endpoint
            or getattr(proxy, 'native_state_endpoint', None)
            or proxy.worker_endpoint
        )
        if not memetic_endpoint:
            raise ValueError(
                'Memetic counterfactual_lift tasks require a native-state endpoint '
                '(--native-state-endpoint, --kb-consumer-endpoint, --worker-endpoint, '
                '--memetic-llama-model, or --memetic-student-checkpoint) for memetic_workspace.guidance_binding.'
            )
        prepared_row = bind_memetic_task_row(
            task_row,
            gdir,
            endpoint=memetic_endpoint,
            sampling_config=chat_cfg_path,
            case_seconds=int(case_seconds),
        )
        memetic_spec_path = Path(prepared_row['semantics']['world']['task'])
    (gdir / 'cases.jsonl').write_text(json.dumps(dict(prepared_row)) + '\n', encoding='utf-8')
    task_rollouts.prepare(SimpleNamespace(
        cases=gdir / 'cases.jsonl',
        out=gdir,
        rows=1,
        offset=0,
        group=max(2, int(group_size)),
        temperature=float(temperature),
        case_seconds=int(case_seconds),
        max_model_requests=int(max_model_requests),
        max_turns=int(max_turns),
        seed_base=int(seed_base),
        root_mode='student',
        match_seeds_from=None,
        policy_checkpoint_sha256=None,
    ))
    entries = list(read_jsonl(gdir / 'queue.jsonl'))[:int(group_size)]
    (gdir / 'queue.jsonl').write_text(''.join(json.dumps(e, sort_keys=True) + '\n' for e in entries), encoding='utf-8')

    is_joint_selfplay = select_joint_selfplay_mode(
        group_id,
        joint_selfplay_ratio=joint_selfplay_ratio,
        has_worker_endpoint=bool(proxy.worker_endpoint),
        rubric_kind=rubric_kind,
    )
    delegate_children = (not is_joint_selfplay) and bool(proxy.worker_endpoint)
    sub_env = {**os.environ, 'NATLANG_MEMETIC_PYTHON': sys.executable}
    if memetic_spec_path is not None:
        prepare_memetic_group(memetic_spec_path, case_seconds=int(case_seconds), env=sub_env)
    req_retries = 0 if float(getattr(proxy, 'sample_timeout_s', 0.0) or 0.0) > 0.0 else 2

    cond_scope = str(effort_delegation_conditioning or 'delegation').strip().lower()
    explicit_task_cond = (
        normalize_effort_level(task_row.get('effort') or task_row.get('effort_level')) is not None
        or normalize_delegation_mode(task_row.get('delegation') or task_row.get('delegation_mode')) is not None
    )
    proxy_supports_cond = hasattr(proxy, 'set_episode_conditioning')
    should_condition = (
        cond_scope != 'off'
        and (proxy_supports_cond or explicit_task_cond)
        and (
            cond_scope == 'all'
            or rubric_kind == 'delegation_steering'
            or explicit_task_cond
        )
    )
    conditioning_regime: dict[str, Any] | None = (
        select_conditioning_regime(
            task_row,
            rubric_kind=rubric_kind,
            group_id=group_id,
            seed=int(seed_base),
            collection_steering_ratio=float(collection_steering_ratio),
        )
        if should_condition
        else None
    )

    def _run_one(
        entry: dict[str, Any],
        *,
        force_privileged_hindsight: bool = False,
        override_hindsight_hints: Sequence[Mapping[str, Any] | str] | None = None,
        run_dir: Path | None = None,
    ) -> tuple[str, int]:
        ep_key = f"{group_id}_{entry['key']}"
        target_dir = run_dir if run_dir is not None else gdir
        target_dir.mkdir(parents=True, exist_ok=True)
        cfg_file = chat_cfg_path
        if run_dir is not None:
            cfg_file = target_dir / 'chat-config.json'
            cfg_file.write_text(json.dumps({'top_p': float(top_p)}) + '\n', encoding='utf-8')
        proxy.configure_episode(ep_key, delegate_children=delegate_children)
        if conditioning_regime is not None and proxy_supports_cond:
            proxy.set_episode_conditioning(
                ep_key,
                effort=conditioning_regime['effort'],
                delegation=conditioning_regime['delegation'],
                include_collection_steering=bool(conditioning_regime['include_collection_steering']),
                is_multifile_or_long_context=bool(conditioning_regime['is_multifile_or_long_context']),
            )
        eff_one_hints = override_hindsight_hints if override_hindsight_hints is not None else hindsight_hints
        if eff_one_hints and hasattr(proxy, 'set_episode_hindsight_hints'):
            proxy.set_episode_hindsight_hints(
                ep_key,
                eff_one_hints,
                inject_on_retry_only=(not force_privileged_hindsight),
                rubric_kind=rubric_kind,
            )
        entry = dict(entry)
        entry.update(prompt_rendering='full', context_tokens=60000, request_retries=req_retries)
        if not bool(getattr(proxy, 'score_prompt_logprobs', False)):
            entry.setdefault('decision_samples', 0)
        qfile = target_dir / f"{entry['key']}.queue.jsonl"
        jfile = target_dir / f"{entry['key']}.journal.jsonl"
        lfile = target_dir / f"{entry['key']}.log"
        qfile.write_text(json.dumps(entry, sort_keys=True) + '\n', encoding='utf-8')
        _, model_label = proxy.get_sampling_client()
        cmd = [
            sys.executable,
            str(REPO / 'scripts' / 'run_bonsai_queue.py'),
            str(qfile),
            str(jfile),
            '--runtime', str(REPO / 'ts-host'),
            '--model-concurrency', '1',
            '--server', f'http://127.0.0.1:{proxy.port}',
            '--chat-completions-url', proxy.episode_url(ep_key),
            '--model-id', model_label,
            '--chat-request-config', str(cfg_file),
        ]
        if episode_semaphore is not None:
            episode_semaphore.acquire()
        try:
            with lfile.open('w', encoding='utf-8') as log_fh:
                proc = subprocess.run(
                    cmd, cwd=str(REPO), env=sub_env, stdout=log_fh, stderr=subprocess.STDOUT, timeout=case_seconds + 120,
                )
            return entry['key'], int(proc.returncode)
        finally:
            if episode_semaphore is not None:
                episode_semaphore.release()

    with ThreadPoolExecutor(max_workers=max(1, min(int(max_workers), len(entries)))) as pool:
        futs = [pool.submit(_run_one, e) for e in entries]
        for f in as_completed(futs):
            try:
                f.result()
            except Exception:
                pass

    with (gdir / 'journal.jsonl').open('w', encoding='utf-8') as merged:
        for jf in sorted(gdir.glob('*.journal.jsonl')):
            if jf.name != 'journal.jsonl':
                merged.write(jf.read_text(encoding='utf-8'))

    task_rollouts.score(gdir, gdir / 'rollouts.jsonl', neuralese_bonus=0.0, efficiency_weight=0.0)
    scored_rows = list(read_jsonl(gdir / 'rollouts.jsonl')) if (gdir / 'rollouts.jsonl').exists() else []
    by_sample = {int(r['sample']): r for r in scored_rows if r.get('sample') is not None}

    grpo_turns: list[dict[str, Any]] = []
    episodes_out: list[dict[str, Any]] = []
    task_id = str(task_row.get('id') or '')
    source_groups = task_row.get('source_groups')
    sem = task_row.get('semantics') if isinstance(task_row.get('semantics'), Mapping) else {}
    has_confirm_split = bool(task_row.get('confirmation_cases') or sem.get('confirmation_cases'))

    for idx_e, entry in enumerate(entries):
        ekey = str(entry['key'])
        sample_idx = int(entry.get('sample', idx_e))
        ep_key = f'{group_id}_{ekey}'
        inkling_turns, worker_turns = proxy.pop_episode_captures(ep_key)
        sc = by_sample.get(sample_idx)
        any_trunc = any(bool(t.get('truncated')) for t in inkling_turns) or any(bool(t.get('truncated')) for t in worker_turns)

        # Combine Inkling + worker turns in chronological order for full distillation provenance.
        combined_raw = sorted(
            list(inkling_turns) + list(worker_turns),
            key=lambda x: int(x.get('turn_index', 0)),
        )
        rec_turns = [
            {
                **_executor_tags(t),
                'messages': strip_collection_steering_from_messages(list(t.get('messages') or ()))[0],
                'tools': t.get('tools'),
                'target': t['assistant_message'],
                'prompt_tokens': int(t.get('prompt_tokens') or len(t.get('prompt_ids') or ())),
                'completion_tokens': int(t.get('completion_tokens') or len(t.get('completion_ids') or ())),
                'actor_role': str(t.get('actor_role') or 'inkling'),
                'invocation_role': str(t.get('invocation_role') or 'root'),
                'truncated': bool(t.get('truncated')),
                **({'control_tag': str(t['control_tag'])} if t.get('control_tag') else {}),
                **({'collection_steering_stripped': True} if t.get('collection_steering_stripped') else {}),
                **({'student_prompt_ids': list(t['student_prompt_ids'])} if isinstance(t.get('student_prompt_ids'), list) and t.get('student_prompt_ids') else {}),
                **({'decision': dict(t['decision'])} if isinstance(t.get('decision'), Mapping) else {}),
                **({'is_decision_score': True} if t.get('is_decision_score') else {}),
            }
            for t in combined_raw
        ]
        idiomatic_sig = extract_idiomatic_signals(rec_turns, scored_row=sc)

        inkling_prompt_toks = sum(int(t.get('prompt_tokens') or len(t.get('prompt_ids') or ())) for t in inkling_turns)
        inkling_comp_toks = sum(int(t.get('completion_tokens') or len(t.get('completion_ids') or ())) for t in inkling_turns)
        worker_prompt_toks = sum(int(t.get('prompt_tokens') or 0) for t in worker_turns)
        worker_comp_toks = sum(int(t.get('completion_tokens') or 0) for t in worker_turns)
        total_prompt_toks = inkling_prompt_toks + worker_prompt_toks
        total_comp_toks = inkling_comp_toks + worker_comp_toks
        total_calls = len(rec_turns)

        if delegate_children:
            w_total = len(worker_turns)
            w_succ = sum(1 for wt in worker_turns if bool(wt.get('succeeded')))
            eff_inkling_tokens = inkling_comp_toks
            eff_worker_tokens = worker_comp_toks
        else:
            # Single-model fallback telemetry for delegation_steering: treat child invocations as delegated subcalls.
            w_total = int(idiomatic_sig.child_invocations)
            w_succ = w_total if (sc and sc.get('outcome') == 'task_success') else 0
            root_comp_toks = sum(
                int(t.get('completion_tokens') or len(t.get('completion_ids') or ()))
                for t in inkling_turns
                if str(t.get('invocation_role') or 'root') == 'root'
            )
            child_comp_toks = sum(
                int(t.get('completion_tokens') or len(t.get('completion_ids') or ()))
                for t in inkling_turns
                if str(t.get('invocation_role') or 'root') != 'root'
            )
            eff_inkling_tokens = root_comp_toks if root_comp_toks > 0 else inkling_comp_toks
            eff_worker_tokens = child_comp_toks

        confirm_res: dict[str, Any] | None = None
        prog_chars: int | None = None
        ep_raw_outcome = str((sc or {}).get('outcome') or '')
        ep_timed_out_pre = any_trunc or ep_raw_outcome in ('timeout', 'timed_out', 'budget_exhaustion', 'budget_exceeded')
        if rubric_kind == 'program_authoring':
            authored_src = extract_authored_program_source(sc, rec_turns)
            prog_chars = len(authored_src) if authored_src else None
            if has_confirm_split and not ep_timed_out_pre:
                if confirmation_eval_fn is not None:
                    confirm_res = dict(confirmation_eval_fn(task_row, authored_src, gdir, proxy, sample_idx))
                else:
                    confirm_res = _default_eval_authored_confirmation_split(
                        task_row,
                        authored_src,
                        gdir,
                        proxy,
                        sample_idx,
                        case_seconds=min(int(case_seconds), 240),
                        max_model_requests=min(int(max_model_requests), 20),
                        top_p=float(top_p),
                        seed_base=int(seed_base) + 5000,
                        collect_student=joint_selfplay_ratio > 0 and is_joint_selfplay,
                    )

        outcome, rubric_score = score_episode_by_rubric(
            rubric_kind,
            scored_row=sc,
            any_truncated=any_trunc,
            reward_mode=reward_mode,
            max_partial_credit=max_partial_credit,
            model_calls=total_calls,
            call_budget=int(max_model_requests),
            inkling_tokens=eff_inkling_tokens,
            inkling_token_budget=int(inkling_token_budget),
            worker_tokens=eff_worker_tokens,
            worker_calls_succeeded=w_succ,
            worker_calls_total=w_total,
            effort_level=(conditioning_regime['effort'] if conditioning_regime is not None else None),
            delegation_mode=(conditioning_regime['delegation'] if conditioning_regime is not None else None),
            ask_batch_calls=int(idiomatic_sig.ask_batch_calls),
            spawn_inspector_calls=int(idiomatic_sig.spawn_inspector_calls),
            child_invocations=int(idiomatic_sig.child_invocations),
            repeated_actions=int(idiomatic_sig.repeated_actions),
            is_multifile_or_long_context=(
                bool(conditioning_regime['is_multifile_or_long_context'])
                if conditioning_regime is not None
                else is_multifile_or_long_context_task(task_row)
            ),
            confirmation_result=confirm_res,
            program_chars=prog_chars,
            char_budget=int(authoring_char_budget),
            efficiency_bonus_cap=0.0 if float(concise_pass_bonus) <= 0.0 else None,
        )

        if confirm_res and confirm_res.get('case_outcomes') and joint_selfplay_ratio > 0:
            rubric_score = workflow_supervisor_score(
                confirm_res, authored_src, rubric_score, idiomatic_sig.repeated_actions, len(inkling_turns)
            )
        ep_record: dict[str, Any] = {
            'task_id': task_id,
            'task_family': _extract_task_family(task_row),
            'rubric_kind': rubric_score.family,
            'rubric_score': rubric_score,
            'source_groups': source_groups,
            'group_id': group_id,
            'episode_key': ekey,
            'full_episode_key': ep_key,
            'outcome': outcome,
            'reward': float(rubric_score.reward),
            'passed': bool(rubric_score.passed),
            'timed_out': bool(rubric_score.timed_out),
            'model_calls': total_calls,
            'inkling_calls': len(inkling_turns),
            'worker_calls': len(worker_turns),
            'worker_calls_total': w_total,
            'worker_calls_succeeded': w_succ,
            'worker_endpoint_active': delegate_children,
            'prompt_tokens': total_prompt_toks,
            'completion_tokens': total_comp_toks,
            'inkling_completion_tokens': eff_inkling_tokens,
            'worker_completion_tokens': eff_worker_tokens,
            'total_tokens': total_prompt_toks + total_comp_toks,
            'repeated_actions': int(idiomatic_sig.repeated_actions),
            'ask_batch_calls': int(idiomatic_sig.ask_batch_calls),
            'spawn_inspector_calls': int(idiomatic_sig.spawn_inspector_calls),
            'idiomatic_signals': idiomatic_sig.to_dict(),
            'turns': rec_turns,
        }
        if conditioning_regime is not None:
            ep_record['effort_level'] = conditioning_regime['effort']
            ep_record['delegation_mode'] = conditioning_regime['delegation']
            ep_record['control_tag'] = conditioning_regime['control_tag']
            ep_record['collection_steering_stripped'] = any(
                bool(t.get('collection_steering_stripped')) for t in inkling_turns
            )
            ep_record['is_multifile_or_long_context'] = bool(conditioning_regime['is_multifile_or_long_context'])
        if confirm_res is not None:
            ep_record['confirmation_result'] = confirm_res
        episodes_out.append(ep_record)

        # Extract optional per-case outcomes map (for exact per-record executor credit assignment in joint RL).
        case_outcomes_map: dict[str, Mapping[str, Any]] | None = None
        if isinstance(confirm_res, Mapping):
            student_turns = confirm_res.pop('student_turns', [])
            inkling_turns.extend(student_turns)
            combined_raw.extend(student_turns)
            raw_co = confirm_res.pop('student_outcomes', None)
            if raw_co is None and confirm_res.get('executor_split') == 'student_train':
                raw_co = confirm_res.get('per_case')
            if isinstance(raw_co, Mapping):
                case_outcomes_map = {str(k): v for k, v in raw_co.items() if isinstance(v, Mapping)}
            elif isinstance(raw_co, list):
                case_outcomes_map = {
                    str(item.get('case_id') or item.get('id')): item
                    for item in raw_co
                    if isinstance(item, Mapping) and (item.get('case_id') or item.get('id'))
                }
        app_compiled_ok = bool(confirm_res.get('compiled', True)) if isinstance(confirm_res, Mapping) else True

        truncated_cases = {
            str(t['executor_case_id']) for t in combined_raw if t.get('truncated') and t.get('executor_case_id') is not None
        }
        # Only Inkling sampled turns enter Tinker's GRPO batch (worker LFM3, scored-only decision turns,
        # and privileged-hindsight turns have no on-policy student Tinker logprobs).
        # Note: joint executor case-splitting applies ONLY when separate student_train case_outcomes exist
        # (program_authoring confirmation split); single-model delegation_steering keeps root + child Inkling
        # turns together under the episode oracle so askBatch/spawnInspector subcalls are never silently dropped!
        has_joint_executor_split = bool(
            joint_selfplay_ratio > 0
            and is_joint_selfplay
            and (
                rubric_kind == 'program_authoring'
                or bool(case_outcomes_map)
            )
        )
        for t in inkling_turns:
            if (
                t.get('is_decision_score')
                or t.get('privileged_hindsight_injected')
                or t.get('skip_rl')
                or t.get('reanchor_failed')
                or not t.get('completion_ids')
            ):
                continue
            j_role = (
                ('executor' if (t.get('invocation_role') == 'child' or t.get('executor_case_id') is not None) else 'supervisor')
                if has_joint_executor_split
                else None
            )
            if j_role == 'executor':
                if (t.get('executor_case_id') is None or t.get('executor_split') != 'student_train'
                        or str(t['executor_case_id']) not in (case_outcomes_map or {})):
                    continue  # No oracle for this case. Never borrow the supervisor's reward.
            turn_reward, turn_passed, reward_scope, exec_cid = resolve_joint_turn_reward(
                t,
                joint_role=j_role,
                episode_reward=float(rubric_score.reward),
                episode_passed=bool(rubric_score.passed),
                case_outcomes=case_outcomes_map,
                app_compiled=app_compiled_ok,
            )
            train_prompt_ids = (
                list(t['clean_prompt_ids'])
                if (t.get('clean_logprobs_reanchored') and isinstance(t.get('clean_prompt_ids'), list) and t.get('clean_prompt_ids'))
                else t['prompt_ids']
            )
            grpo_turns.append({
                'task_id': task_id,
                'source_groups': source_groups,
                'group_id': group_id,
                'episode_id': ep_key,
                'joint_role': j_role,
                'reward_scope': reward_scope,
                'executor_case_id': exec_cid,
                'rubric_kind': rubric_score.family,
                'prompt_ids': train_prompt_ids,
                'completion_ids': t['completion_ids'],
                'sampling_logprobs': t['sampling_logprobs'],
                'reward': float(turn_reward),
                'passed': bool(turn_passed),
                'timed_out': (bool(case_outcomes_map[exec_cid].get('timed_out'))
                              if reward_scope == 'executor_case' else bool(rubric_score.timed_out)),
                'truncated': exec_cid in truncated_cases if reward_scope == 'executor_case' else any_trunc,
                **({'control_tag': str(t['control_tag'])} if t.get('control_tag') else {}),
                **({'effort_level': str(t['effort_level'])} if t.get('effort_level') else {}),
                **({'delegation_mode': str(t['delegation_mode'])} if t.get('delegation_mode') else {}),
                **({'collection_steering_stripped': True} if t.get('collection_steering_stripped') else {}),
            })

    # Apply pass-only concise & idiomatic Natlang shaping and budget-exhaustion penalty at group level, then sync back into grpo_turns.
    apply_tinker_reward_shaping(
        episodes_out,
        concise_pass_bonus=float(concise_pass_bonus),
        idiomatic_bonus=float(idiomatic_bonus),
        concise_all_pass=bool(concise_all_pass),
        budget_exhaustion_penalty=float(budget_exhaustion_penalty),
        bloated_pass_penalty=float(bloated_pass_penalty),
    )
    reward_by_ep = {ep['full_episode_key']: float(ep['reward']) for ep in episodes_out}
    for gt in grpo_turns:
        # Preserve individual per-case oracle rewards on joint executor turns!
        if gt.get('reward_scope') == 'executor_case':
            continue
        eid = gt['episode_id']
        if eid in reward_by_ep:
            gt['reward'] = reward_by_ep[eid]

    # Privileged-hindsight OPSD retry pass for 0-pass frontier groups (strictly excluded from GRPO `grpo_turns`,
    # feeding ONLY verified passing retry turns with hindsight stripped into `collect_evolve_opsd_twins` -> CE).
    # Synthesizes a sanitized verifier-diagnostic hint when `hindsight_bank` has no sibling pass yet.
    if (
        bool(hindsight_opsd_retry)
        and entries
        and episodes_out
        and not any(bool(ep.get('passed')) for ep in episodes_out)
        and task_id not in excluded
    ):
        eff_retry_hints = _combine_hindsight_retry_hints(episodes_out, hindsight_hints, max_total=3)
        if eff_retry_hints:
            cases_jsonl_snapshot = (gdir / 'cases.jsonl').read_text(encoding='utf-8') if (gdir / 'cases.jsonl').is_file() else (json.dumps(dict(prepared_row)) + '\n')

            def _execute_task_hindsight_retry(*, async_mode: bool = False) -> dict[str, Any] | None:
                async_dir = (work_dir / 'hindsight_opsd_async' / group_id) if async_mode else None
                work_base = async_dir if async_dir is not None else gdir
                try:
                    work_base.mkdir(parents=True, exist_ok=True)
                    retry_entry = dict(entries[0])
                    retry_entry['key'] = f"{retry_entry['key']}_hindsight_opsd"
                    retry_entry['sample'] = len(entries)
                    retry_ep_key = f"{group_id}_{retry_entry['key']}"
                    _run_one(
                        retry_entry,
                        force_privileged_hindsight=True,
                        override_hindsight_hints=eff_retry_hints,
                        run_dir=async_dir,
                    )
                    retry_inkling_turns, _ = proxy.pop_episode_captures(retry_ep_key)
                    retry_jfile = work_base / f"{retry_entry['key']}.journal.jsonl"
                    retry_rfile = work_base / f"{retry_entry['key']}.rollouts.jsonl"
                    if retry_jfile.is_file():
                        retry_dir = work_base / '_hindsight_opsd_score'
                        retry_dir.mkdir(parents=True, exist_ok=True)
                        (retry_dir / 'cases.jsonl').write_text(cases_jsonl_snapshot, encoding='utf-8')
                        shutil.copy2(retry_jfile, retry_dir / 'journal.jsonl')
                        task_rollouts.score(retry_dir, retry_rfile, neuralese_bonus=0.0, efficiency_weight=0.0)
                        r_rows = list(read_jsonl(retry_rfile)) if retry_rfile.is_file() else []
                        r_sc = r_rows[0] if r_rows else None
                        if isinstance(r_sc, Mapping) and bool(r_sc.get('passed')) and not bool(r_sc.get('timed_out')) and retry_inkling_turns:
                            clean_retry_turns = [
                                {
                                    **_executor_tags(t),
                                    'messages': strip_privileged_hindsight_from_messages(
                                        strip_collection_steering_from_messages(list(t.get('messages') or ()))[0]
                                    )[0],
                                    'tools': list(t.get('tools') or ()),
                                    'target': t['assistant_message'],
                                    'prompt_tokens': int(t.get('prompt_tokens') or len(t.get('prompt_ids') or ())),
                                    'completion_tokens': int(t.get('completion_tokens') or len(t.get('completion_ids') or ())),
                                    'actor_role': str(t.get('actor_role') or 'inkling'),
                                    'invocation_role': str(t.get('invocation_role') or 'root'),
                                    'truncated': bool(t.get('truncated')),
                                    **({'student_prompt_ids': list(t['student_prompt_ids'])} if isinstance(t.get('student_prompt_ids'), list) and t.get('student_prompt_ids') else {}),
                                    **({'completion_token_ids': list(t['completion_ids'])} if isinstance(t.get('completion_ids'), list) and t.get('completion_ids') else {}),
                                }
                                for t in retry_inkling_turns
                            ]
                            return {
                                'task_id': task_id,
                                'source_groups': source_groups,
                                'group_id': group_id,
                                'full_episode_key': retry_ep_key,
                                'episode_key': retry_entry['key'],
                                'attempt_id': retry_ep_key,
                                'rubric_kind': rubric_kind,
                                'passed': True,
                                'timed_out': False,
                                'critical_failure': False,
                                'reward': 1.0,
                                'outcome': 'hindsight_opsd_pass',
                                'hindsight_privileged': True,
                                'hindsight_privileged_retry': True,
                                'hindsight_hint_source': 'hindsight_bank' if hindsight_hints else 'group_verifier_diagnostic',
                                'skip_rl': True,
                                'turns': clean_retry_turns,
                                'provenance': {'hindsight_privileged': True},
                            }
                except Exception:
                    pass
                finally:
                    if async_dir is not None and async_dir.exists():
                        shutil.rmtree(async_dir, ignore_errors=True)
                return None

            if async_opsd_queue is not None:
                async_opsd_queue.submit(
                    lambda: _execute_task_hindsight_retry(async_mode=True),
                    failed_episodes=episodes_out,
                    step=step,
                    checkpoint_path=checkpoint_path,
                )
            else:
                retry_ep = _execute_task_hindsight_retry(async_mode=False)
                if retry_ep is not None:
                    episodes_out.append(retry_ep)

    return grpo_turns, episodes_out


# --------------------------------------------------------------------------- Main Online RL Loop


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description='Live online GRPO/GSPO on Tinker Inkling-2-Mini over real Natlang tasks.')
    p.add_argument('--work', required=True, help='Output directory for RL logs, checkpoints, and recorded trajectories')
    p.add_argument('--base-model', default=TINKER_FREE_MODEL)
    p.add_argument('--resume-state', default=None, help='Tinker state path to start/resume from (e.g. sft-step-000250)')
    p.add_argument('--key-file', default=None)
    p.add_argument('--student-rates', default=None, help='Optional LFM3 tasks.rates.json to prioritize hard/in-band tasks')
    p.add_argument('--held-manifest', default=None)
    p.add_argument('--loss-fn', default='importance_sampling',
                   choices=('importance_sampling', 'gspo', 'ppo', 'cispo', 'stable_reinforce'))
    p.add_argument('--rl-think-weight', type=float, default=RL_THINK_WEIGHT_DEFAULT,
                   help='Per-token PG multiplier on thinking tokens with per-episode renormalization '
                        '(default 1.0 standard RLVR; validated in [0.0, 1.0])')
    p.add_argument('--lora-rank', type=int, default=64)
    p.add_argument('--lr', type=float, default=5e-6)
    p.add_argument('--lr-schedule', default='cosine', choices=('constant', 'cosine', 'linear'),
                   help='Learning-rate cooldown schedule across --max-steps (default cosine; decay to --lr * --lr-min-ratio)')
    p.add_argument('--lr-min-ratio', type=float, default=0.25,
                   help='Minimum LR floor as a fraction of --lr for cosine/linear --lr-schedule (default 0.25)')
    p.add_argument('--weight-decay', type=float, default=DEFAULT_WEIGHT_DECAY,
                   help=f'AdamW weight decay on LoRA parameters (default {DEFAULT_WEIGHT_DECAY}; 0.0 opts out)')
    p.add_argument('--kl-coef', type=float, default=DEFAULT_KL_COEF,
                   help=f'Exact per-token reverse-KL regularization coefficient against the frozen reference sampler '
                        f'(default {DEFAULT_KL_COEF}; 0.0 opts out)')
    p.add_argument('--kl-ref-sampler', default=None,
                   help='Optional explicit Tinker sampler path for KL reference policy (defaults to initial starting checkpoint when --kl-coef > 0)')
    p.add_argument('--grad-clip-norm', type=float, default=1.0)
    p.add_argument('--group-size', type=int, default=8, help='Episodes sampled per task per step (default 8)')
    p.add_argument('--tasks-per-step', type=int, default=6, help='Tasks rolled out per GRPO step (default 6)')
    p.add_argument('--max-workers', type=int, default=16, help='Concurrent local Natlang episode workers')
    p.add_argument('--max-concurrent-episodes', type=int, default=None,
                   help='Global cap on simultaneously executing episode subprocesses across overlapping task groups '
                        '(default: --max-workers)')
    p.add_argument('--max-steps', type=int, default=50)
    p.add_argument('--start-step', type=int, default=0)
    p.add_argument('--auto-resume', action=argparse.BooleanOptionalAction, default=True,
                   help='Automatically resume from <work>/latest.json when it records a saved state ahead of '
                        '--start-step (prevents preemption restarts from rewinding training; --no-auto-resume opts out)')
    p.add_argument('--scheduler-state', default=None,
                   help='Optional path to scheduler-state.json (defaults to <work>/scheduler-state.json on resume)')
    p.add_argument('--seed-scheduler-state', default=None,
                   help='Optional prior-wave scheduler-state.json whose retired tasks & family stats seed a fresh wave at --start-step 0')
    p.add_argument('--no-advance-scheduler', action='store_true', default=False,
                   help='Opt-out: when resuming with --start-step > 0 without scheduler-state.json, do not fast-forward cursors')
    p.add_argument('--save-state-every', type=int, default=5)
    p.add_argument('--save-external-milestones', action=argparse.BooleanOptionalAction, default=True,
                   help='Also save external_weights at each state milestone on the active TrainingClient so champion '
                        'Hugging Face exports download directly over REST without needing a second TrainingClient')
    p.add_argument('--keep-checkpoints', type=int, default=1)
    p.add_argument('--prune-resume-state', action='store_true', default=False)
    p.add_argument('--case-seconds', type=int, default=DEFAULT_CASE_SECONDS)
    p.add_argument('--max-model-requests', type=int, default=30)
    p.add_argument(
        '--temperature',
        type=float,
        default=0.6,
        help='Sampling temperature for on-policy RL rollouts (default 0.6; 1.0 degrades Inkling-2-Mini into token gibberish after ~15-20 SWE turns)',
    )
    p.add_argument('--top-p', type=float, default=0.95)
    p.add_argument('--max-tokens-per-call', type=int, default=4096)
    p.add_argument('--no-cap-max-tokens', action='store_true', default=False,
                   help='Opt-out: allow client request max_tokens to exceed --max-tokens-per-call (default: capped)')
    p.add_argument('--capture-topk-logprobs', action=argparse.BooleanOptionalAction, default=False,
                   help='Opt-in to piggyback top-K per-token logprobs during live rollout sampling for soft '
                        'distillation targets (default: off to avoid wasted per-token localhost JSON payload; '
                        '--capture-topk-logprobs opts in)')
    p.add_argument('--topk-sample-logprobs', type=int, default=DEFAULT_TOPK_SAMPLE_LOGPROBS,
                   help='Number of top-K sample logprobs captured per generated token when --capture-topk-logprobs '
                        'is enabled (default 16, strictly clamped <= 20)')
    p.add_argument('--seed', type=int, default=101)

    # Reward shaping (clean RLVR default: pure exact-verifier reward with explicit opt-in switches)
    p.add_argument('--reward-mode', default='bounded-graded', choices=('bounded-graded', 'binary'))
    p.add_argument('--max-partial-credit', type=float, default=0.4)
    p.add_argument('--concise-pass-bonus', type=float, default=0.0,
                   help='Optional pass-only tie-breaker bonus for fewer calls & completion tokens (default 0.0 clean RLVR)')
    p.add_argument('--no-concise-pass-bonus', action='store_true', default=False,
                   help='Explicit opt-out switch forcing concise-pass-bonus to 0.0')
    p.add_argument('--concise-all-pass', action='store_true', default=False,
                   help='Opt-in to apply concise pass bonus on all-pass groups (default: mixed pass+fail groups only)')
    p.add_argument('--idiomatic-bonus', type=float, default=0.0,
                   help='Optional pass-only capped bonus for idiomatic Natlang / Neuralese / sub-call usage (default 0.0 clean RLVR)')
    p.add_argument('--no-idiomatic-bonus', action='store_true', default=False,
                   help='Explicit opt-out switch forcing idiomatic-bonus to 0.0')
    p.add_argument('--budget-exhaustion-penalty', type=float, default=0.0,
                   help='Optional penalty subtracted from failing budget_exhaustion/repetition episodes (default 0.0 clean RLVR)')
    p.add_argument('--no-budget-exhaustion-penalty', action='store_true', default=False,
                   help='Explicit opt-out switch forcing budget-exhaustion-penalty to 0.0')
    p.add_argument('--bloated-pass-penalty', type=float, default=0.0,
                   help='Optional context-rot discount on rambling passing rollouts (default 0.0 clean RLVR; opt-in e.g. 0.12)')
    p.add_argument('--no-bloated-pass-penalty', action='store_true', default=False,
                   help='Explicit opt-out switch forcing bloated-pass-penalty to 0.0')

    # Rubric mix & specialized task pools (default-safe: unset = legacy natlang_grpo; evolve_swe weight 0.0 by default)
    p.add_argument('--rubric-mix', default=None,
                   help='Comma-separated rubric weights, e.g. repo_swe=0.35,program_authoring=0.25,'
                        'delegation_steering=0.25,counterfactual_lift=0.15,evolve_swe=0.25 or "all" '
                        '(default: unset/natlang_grpo)')
    p.add_argument('--swe-tasks', nargs='+', default=None,
                   help='Optional JSONL/ZST task file(s) for repo_swe call-tree rubric')
    p.add_argument('--authoring-tasks', nargs='+', default=None,
                   help='Optional JSONL/ZST task file(s) for confirmation-split program_authoring rubric')
    p.add_argument('--delegation-tasks', nargs='+', default=None,
                   help='Optional JSONL/ZST task file(s) for Inkling->LFM3 delegation_steering rubric')
    p.add_argument('--librarian-tasks', nargs='+', default=None,
                   help='Optional JSONL/ZST task file(s) for Librarian/memetic counterfactual_lift rubric')
    p.add_argument('--cognitive-tasks', nargs='+', default=None,
                   help='Optional JSONL/ZST paired cognitive-contrast task file(s) co-scheduled as separate per-prompt groups')
    p.add_argument('--evolve-tasks', nargs='+', default=None,
                   help='Optional tasks.json / cases.jsonl file(s) (e.g. from ingest_evolve_tasks.py from-hf-terminal-lego) '
                        'for live online Docker evolve_swe RL')
    p.add_argument('--game-arena-tasks', nargs='+', default=None,
                   help=f'Optional game-arena tasks.json file(s) for opt-in evolve_game_arena RL '
                        f'(auto-defaults to {DEFAULT_GAME_ARENA_TRAIN_TASKS} when evolve_game_arena > 0 in --rubric-mix)')
    p.add_argument('--game-arena-holdout', default=DEFAULT_GAME_ARENA_HOLDOUT_TASKS,
                   help=f'Fail-closed eval-only holdout world manifest excluded from evolve_game_arena RL '
                        f'(default {DEFAULT_GAME_ARENA_HOLDOUT_TASKS})')
    p.add_argument('--game-arena-holdout-families', default=','.join(DEFAULT_GAME_ARENA_HOLDOUT_FAMILIES),
                   help='Comma-separated entire unseen engine families excluded from evolve_game_arena RL '
                        f'for zero-shot unseen-game transfer eval (default: {",".join(DEFAULT_GAME_ARENA_HOLDOUT_FAMILIES)}; '
                        'pass "none" or "" to opt out)')
    p.add_argument('--game-arena-worker', default='sim', choices=('sim', 'tinker'),
                   help='Subordinate tactical worker mode passed to verify-match.mjs (--worker sim|tinker; default sim)')
    p.add_argument('--game-arena-mutate-worlds', action=argparse.BooleanOptionalAction, default=False,
                   help='Procedurally generate fresh unseen mutated train worlds across all 20 engine families via world-generator.mjs')
    p.add_argument('--game-arena-mutated-per-epoch', type=int, default=20,
                   help='Number of mutated worlds generated when --game-arena-mutate-worlds is enabled (default 20)')
    p.add_argument('--game-arena-compose-engines', action=argparse.BooleanOptionalAction, default=False,
                   help='Procedurally synthesize fresh anti-cheese-audited 5-axis composed game engines from the 1,024-recipe factory (64 recipes strictly held out)')
    p.add_argument('--game-arena-composed-per-epoch', type=int, default=4,
                   help='Number of novel composed engines synthesized when --game-arena-compose-engines is enabled (default 4)')
    p.add_argument('--game-arena-include-generalization', action=argparse.BooleanOptionalAction, default=True,
                   help='Mix multi-world generalization_train.json tasks alongside train.json in live game-arena RL '
                        '(default: on; --no-game-arena-include-generalization opts out)')
    p.add_argument('--game-arena-allow-sanity', action='store_true', default=False,
                   help='Explicit opt-in ONLY for sanity.json smoke tests (never use for production training)')
    p.add_argument('--game-arena-experimental-dir', default=None,
                   help='Separate experimental output directory for game-arena Elo league & episode JSONL '
                        '(default: <data_nvme>/experimental/game-selfplay-arenas)')
    p.add_argument('--evolve-domain', default=DEFAULT_EVOLVE_DOMAIN,
                   help=f'Living domain directory for evolve_swe rollouts (default {DEFAULT_EVOLVE_DOMAIN})')
    p.add_argument('--evolve-arena-root', default=None,
                   help='Root directory holding parallel independently-evolving codebase arenas '
                        '(default: auto-discover <data_nvme>/evolve-arenas/<domain>/* alongside primary domain)')
    p.add_argument('--evolve-domain-dropout', action=argparse.BooleanOptionalAction, default=True,
                   help='Apply group-level structured externalization dropout (full/partial/channel/cold_start) '
                        'on ephemeral domain copies to prevent codebase burn-in (default: on; --no-evolve-domain-dropout opts out)')
    p.add_argument('--evolve-image', default=DEFAULT_EVOLVE_IMAGE,
                   help=f'Docker image for evolve_swe rollouts (default {DEFAULT_EVOLVE_IMAGE})')
    p.add_argument('--evolve-max-seconds', type=int, default=DEFAULT_EVOLVE_MAX_SECONDS,
                   help=f'Per-attempt wall-clock cap in seconds for evolve_swe rollouts (default {DEFAULT_EVOLVE_MAX_SECONDS})')
    p.add_argument('--evolve-max-turns', type=int, default=DEFAULT_EVOLVE_MAX_TURNS,
                   help=f'Hard per-attempt turn budget passed via --max-turns to natlang evolve run (default {DEFAULT_EVOLVE_MAX_TURNS})')
    p.add_argument('--game-arena-max-turns', type=int, default=DEFAULT_GAME_ARENA_MAX_TURNS,
                   help=f'Hard per-attempt turn cap for evolve_game_arena rollouts (default {DEFAULT_GAME_ARENA_MAX_TURNS})')
    p.add_argument('--evolve-exclusions', default=None,
                   help='Optional extra exclusions.json for evolve_swe (defaults to <evolve-domain>/.natlang/exclusions.json '
                        'merged with held-v2/v3/v4 manifests)')
    p.add_argument('--evolve-architect-rounds', type=int, default=1,
                   help='Architect rounds per attempt in evolve_architect end-to-end RL (default 1)')
    p.add_argument('--evolve-transfer-pairs', action=argparse.BooleanOptionalAction, default=True,
                   help='Pair each evolve_architect task with a same-tag sibling task in the same '
                        'isolated domain copy to measure and reward cross-task KB/codebase transfer '
                        '(default: on; --no-evolve-transfer-pairs opts out)')
    p.add_argument('--evolve-weights', default=None,
                   help='Optional program weights / LoRA / soft-state directory passed via --weights to evolve run')
    p.add_argument('--evolve-compile-site-url', default=None,
                   help='Optional Mode-P T3 live compile-site JIT endpoint URL passed via --compile-site-url to evolve run')
    p.add_argument('--fb-chunk-datums', type=int, default=24,
                   help='Max datums per Tinker forward_backward micro-batch chunk before optim_step (default 24; 0 disables chunking)')
    p.add_argument('--fb-chunk-tokens', type=int, default=200000,
                   help='Max total tokens per Tinker forward_backward micro-batch chunk before optim_step (default 200000; 0 disables)')
    p.add_argument('--merge-prefix-chains', action=argparse.BooleanOptionalAction, default=True,
                   help='Merge consecutive exact-prefix multi-turn datums per episode into one masked sequence '
                        '(5-10x faster Tinker forward_backward with exact causal equivalence; --no-merge-prefix-chains opts out)')
    p.add_argument('--max-epochs', type=int, default=DEFAULT_EVOLVE_MAX_EPOCHS,
                   help=f'Hard epoch cap across the evolve_swe task queue, persisted in scheduler state '
                        f'(default {DEFAULT_EVOLVE_MAX_EPOCHS}; 0 disables)')
    p.add_argument('--cognitive-contrast-share', type=float, default=0.15,
                   help='Share of natlang_grpo draws sourced from --cognitive-tasks when provided (default 0.15; 0.0 opts out)')
    p.add_argument('--include-memetic-tasks', action=argparse.BooleanOptionalAction, default=True,
                   help='Include default registry memetic counterfactual tasks when counterfactual_lift is active '
                        '(default: on, auto-skips if registry file absent; --no-include-memetic-tasks opts out)')
    p.add_argument('--native-state-endpoint', default=None,
                   help='Explicit local native-state server root URL (Python native, SGLang, or llama-server) for '
                        '/v1/neuralese/* reverse-proxy forwarding and memetic guidance binding')
    p.add_argument('--memetic-llama-model', default=None,
                   help='Auto-launch local llama-server on a free localhost port serving this natlang GGUF model')
    p.add_argument('--memetic-llama-bin', default=None,
                   help='Optional explicit llama-server binary path for --memetic-llama-model')
    p.add_argument('--memetic-llama-ctx-size', type=int, default=16384,
                   help='Context size (--ctx-size) for auto-launched --memetic-llama-model (default 16384)')
    p.add_argument('--memetic-llama-ngl', type=int, default=None,
                   help='Optional GPU layers (-ngl) for auto-launched --memetic-llama-model')
    p.add_argument('--memetic-student-checkpoint', default=None,
                   help='Auto-launch serve_native_checkpoint.py on a free localhost port for this student checkpoint')
    p.add_argument('--memetic-student-base', default=None,
                   help='Optional --base source snapshot path for --memetic-student-checkpoint')
    p.add_argument('--memetic-backend', default='native', choices=('native', 'sglang'),
                   help='Engine passed to serve_native_checkpoint.py --engine (default native)')
    p.add_argument('--memetic-server-startup-timeout-s', type=float, default=180.0,
                   help='Startup timeout in seconds waiting for auto-launched server /v1/neuralese/info')
    p.add_argument('--worker-endpoint', default=None,
                   help='Optional OpenAI-compat URL for local LFM3-1.7B child delegation worker')
    p.add_argument('--worker-model-id', default=None,
                   help='Optional model ID sent to --worker-endpoint for child calls')
    p.add_argument('--worker-fallback-to-inkling', action=argparse.BooleanOptionalAction, default=True,
                   help='Fall back to Inkling if --worker-endpoint errors on a delegated child call '
                        '(default: on; --no-worker-fallback-to-inkling opts out)')
    p.add_argument('--joint-selfplay-ratio', type=float, default=None,
                   help='Fraction [0..1] of program_authoring/delegation groups run as joint Inkling->Inkling self-play '
                        '(default: auto 0.5 when program_authoring/delegation_steering active and --worker-endpoint unset; '
                        '0 opts out)')
    p.add_argument('--joint-supervisor-grad-share', type=float, default=0.5,
                   help='Target gradient mass share for supervisor vs. executor turns in joint self-play episodes (default 0.5)')
    p.add_argument('--kb-consumer-endpoint', default=None,
                   help='Optional local LFM3-1.7B OpenAI-compat URL for live Librarian counterfactual KB evaluation')
    p.add_argument('--kb-consumer-model-id', default=None,
                   help='Optional model ID sent to --kb-consumer-endpoint')
    p.add_argument('--inkling-token-budget', type=int, default=12000,
                   help='Reference Inkling token budget for delegation_steering efficiency bonus')
    p.add_argument('--authoring-char-budget', type=int, default=4000,
                   help='Reference authored program character budget for program_authoring compactness bonus')
    p.add_argument('--sample-timeout-s', type=float, default=180.0,
                   help='Per-turn Tinker sample() timeout in seconds; returns HTTP 504 cleanly without deprecated cancel/resubmit thrash (0 disables)')
    p.add_argument('--train-timeout-s', type=float, default=DEFAULT_TINKER_OP_TIMEOUT_S,
                   help='Per-RPC timeout in seconds for Tinker training/checkpoint futures (forward_backward, optim_step, save_state, save_weights_for_sampler)')
    p.add_argument('--no-retry-empty-step', action='store_true', default=False,
                   help='Opt-out of refreshing SamplingClient and retrying once if a step captures zero model turns')
    p.add_argument('--no-score-decisions', action='store_true', default=False,
                   help='Opt-out of Tinker compute_logprobs continuation scoring on /v1/natlang/score (enabled by default)')

    # Integrated RL options (clean RLVR defaults: pure on-policy Dr. GRPO + domain-balanced frontier)
    p.add_argument('--domain-balanced-frontier', action=argparse.BooleanOptionalAction, default=True,
                   help='Use unified domain-balanced Bernoulli-variance frontier sampler for evolve_swe and '
                        'evolve_game_arena (default: on; --no-domain-balanced-frontier opts out)')
    p.add_argument('--domain-weights', default=None,
                   help='Optional per-domain target weights for the domain-balanced frontier sampler '
                        '(e.g. "software-engineering=3,data-analytics=1,legal-evidence=1,knowledge-operations=1" '
                        'or JSON object; default equal weights across active domains)')
    p.add_argument('--curriculum-v2', action=argparse.BooleanOptionalAction, default=True,
                   help='Use Curriculum v2 family-frontier & rotating-breadth task selection across active buckets '
                        '(default: on; --no-curriculum-v2 opts out)')
    p.add_argument('--train-opsd-twins', action=argparse.BooleanOptionalAction, default=False,
                   help='Opt-in: fold verified passing OPSD retry turns into each RL step as normalized CE datums '
                        '(default: off to avoid unregularized CE spikes colliding with on-policy RL)')
    p.add_argument('--opsd-max-datums-per-step', type=int, default=DEFAULT_OPSD_MAX_DATUMS_PER_STEP,
                   help=f'Max live OPSD masked action-NLL CE datums folded per RL step '
                        f'(default {DEFAULT_OPSD_MAX_DATUMS_PER_STEP}; 0 disables)')
    p.add_argument('--opsd-action-weight', type=float, default=DEFAULT_OPSD_ACTION_WEIGHT,
                   help=f'Per-token CE weight applied to verified OPSD retry action tokens '
                        f'(default {DEFAULT_OPSD_ACTION_WEIGHT}; 0.0 disables)')
    p.add_argument('--opsd-max-episode-turns', type=int, default=DEFAULT_OPSD_MAX_EPISODE_TURNS,
                   help=f'Maximum retry turn count eligible for OPSD CE training (default {DEFAULT_OPSD_MAX_EPISODE_TURNS}; '
                        f'skips bloated context-rot retries)')
    p.add_argument('--adaptive-bucket-weights', action=argparse.BooleanOptionalAction, default=True,
                   help='Dynamically throttle rubric buckets whose recent groups are >=75%% all-pass saturated or '
                        '<=12.5%% any-pass dead ends (default: on; --no-adaptive-bucket-weights opts out)')
    p.add_argument('--hindsight-hints', action=argparse.BooleanOptionalAction, default=False,
                   help='Opt-in: extract procedural hints from solved tasks for privileged retries (default: off)')
    p.add_argument('--hindsight-opsd-retry', action=argparse.BooleanOptionalAction, default=False,
                   help='Opt-in: run privileged-hindsight OPSD retry passes on 0-pass groups (default: off)')
    p.add_argument('--async-hindsight-opsd-retry', action=argparse.BooleanOptionalAction, default=True,
                   help='Run privileged-hindsight OPSD retries asynchronously in a background thread pool feeding the '
                        'next step evolve-opsd-twins.jsonl so 0s is added to step wall time (default: on; '
                        '--no-async-hindsight-opsd-retry runs synchronously for deterministic tests)')
    p.add_argument('--weakness-replay', action=argparse.BooleanOptionalAction, default=True,
                   help='Track failing families/failure modes from recorded rollouts and prioritize verified sibling '
                        'tasks & targeted weakness cases (default: on; --no-weakness-replay opts out)')
    p.add_argument('--weakness-replay-share', type=float, default=DEFAULT_WEAKNESS_REPLAY_SHARE,
                   help=f'Share of bucket draws prioritized for active failing families/weakness modes '
                        f'(default {DEFAULT_WEAKNESS_REPLAY_SHARE}; 0.0 opts out)')
    p.add_argument('--prompt-mean-loss', action=argparse.BooleanOptionalAction, default=True,
                   help='INTELLECT-4 / Dr. GRPO prompt-mean 1/T_g weighting normalized to batch mean 1.0 and '
                        'centered r_i - mean(r_g) without std-dev division (default: on; --no-prompt-mean-loss opts out)')
    p.add_argument('--episode-mean-loss', action=argparse.BooleanOptionalAction, default=False,
                   help='Opt-in: per-episode 1/T_e token normalization within each GRPO group (default: off to '
                        'avoid upweighting short lucky/wrong trajectories over thorough multi-step solves)')
    p.add_argument('--retire-saturated-after', type=int, default=None,
                   help=f'Auto-retire a task_id after N consecutive 100%% all-pass draws so rollout compute stays '
                        f'focused on the learning frontier (default: 1 when --max-epochs 1, else '
                        f'{rl_curriculum.DEFAULT_RETIRE_SATURATED_AFTER}; 0 disables)')
    p.add_argument('--audit-task-verifiers', action=argparse.BooleanOptionalAction, default=True,
                   help='Run the 3-check Verifier Admission Gate on newly loaded evolve task specs '
                        '(default: on; --no-audit-task-verifiers opts out)')
    p.add_argument('--min-spread-groups', type=int, default=None,
                   help='DAPO-style dynamic spread backfill target: if a step yields fewer than this many '
                        'spread groups, backfill extra tasks (up to --max-backfill-tasks) until met or '
                        'scheduler exhausts (default: max(2, tasks_per_step // 2); 0 opts out)')
    p.add_argument('--max-backfill-tasks', type=int, default=None,
                   help='Hard cap on total tasks rolled out in a single step including DAPO spread backfill '
                        '(default: tasks_per_step + 4)')
    p.add_argument('--effort-delegation-conditioning', choices=('delegation', 'all', 'off'), default='delegation',
                   help='INTELLECT-4 style [effort=..., delegation=...] conditioning scope: "delegation" '
                        '(default, conditions delegation_steering groups), "all" (every rubric), or "off"')
    p.add_argument('--collection-steering-ratio', type=float, default=0.75,
                   help='Fraction [0..1] of conditioned groups that inject a collection-only steering prompt '
                        'stripped before RL training while keeping only [effort=..., delegation=...] (default 0.75; 0 opts out)')

    raw_argv = list(sys.argv[1:]) if argv is None else list(argv)
    args = p.parse_args(argv)
    args._include_memetic_tasks_explicit = '--include-memetic-tasks' in raw_argv
    if args.no_concise_pass_bonus:
        args.concise_pass_bonus = 0.0
    if args.no_idiomatic_bonus:
        args.idiomatic_bonus = 0.0
    if args.no_budget_exhaustion_penalty:
        args.budget_exhaustion_penalty = 0.0
    if args.no_bloated_pass_penalty:
        args.bloated_pass_penalty = 0.0
    if float(args.concise_pass_bonus) < 0.0:
        p.error('--concise-pass-bonus must be >= 0')
    if float(args.idiomatic_bonus) < 0.0:
        p.error('--idiomatic-bonus must be >= 0')
    if float(args.budget_exhaustion_penalty) < 0.0:
        p.error('--budget-exhaustion-penalty must be >= 0')
    if float(args.bloated_pass_penalty) < 0.0:
        p.error('--bloated-pass-penalty must be >= 0')
    if not (0.0 <= float(args.lr_min_ratio) <= 1.0):
        p.error('--lr-min-ratio must be in [0, 1]')
    if int(args.evolve_max_turns) <= 0:
        p.error('--evolve-max-turns must be > 0')
    if int(args.game_arena_max_turns) <= 0:
        p.error('--game-arena-max-turns must be > 0')
    if int(args.opsd_max_episode_turns) < 0:
        p.error('--opsd-max-episode-turns must be >= 0')
    # Validate --rubric-mix and resolve auto defaults (balanced specialized pools, joint self-play ratio).
    resolved_mix = resolve_rubric_mix(args)
    args.joint_selfplay_ratio = resolve_joint_selfplay_ratio(args, resolved_mix)
    if not (0.0 <= float(args.joint_selfplay_ratio) <= 1.0):
        p.error('--joint-selfplay-ratio must be in [0, 1]')
    if not (0.05 <= float(args.joint_supervisor_grad_share) <= 0.95):
        p.error('--joint-supervisor-grad-share must be in [0.05, 0.95]')
    if int(args.evolve_max_seconds) <= 0:
        p.error('--evolve-max-seconds must be > 0')
    if int(args.max_epochs) < 0:
        p.error('--max-epochs must be >= 0')
    if int(args.opsd_max_datums_per_step) < 0:
        p.error('--opsd-max-datums-per-step must be >= 0')
    if not math.isfinite(float(args.opsd_action_weight)) or not (0.0 <= float(args.opsd_action_weight) <= 2.0):
        p.error('--opsd-action-weight must be finite and in [0, 2]')
    if not math.isfinite(float(args.weakness_replay_share)) or not (0.0 <= float(args.weakness_replay_share) <= 1.0):
        p.error('--weakness-replay-share must be finite and in [0, 1]')
    if args.retire_saturated_after is None:
        args.retire_saturated_after = (
            1 if int(args.max_epochs) == 1 else int(rl_curriculum.DEFAULT_RETIRE_SATURATED_AFTER)
        )
    if int(args.retire_saturated_after) < 0:
        p.error('--retire-saturated-after must be >= 0')
    if getattr(args, 'max_concurrent_episodes', None) is not None and int(args.max_concurrent_episodes) < 1:
        p.error('--max-concurrent-episodes must be >= 1')
    if getattr(args, 'min_spread_groups', None) is not None and int(args.min_spread_groups) < 0:
        p.error('--min-spread-groups must be >= 0')
    if getattr(args, 'max_backfill_tasks', None) is not None and int(args.max_backfill_tasks) < 1:
        p.error('--max-backfill-tasks must be >= 1')
    if not math.isfinite(float(args.collection_steering_ratio)) or not (0.0 <= float(args.collection_steering_ratio) <= 1.0):
        p.error('--collection-steering-ratio must be finite and in [0, 1]')
    try:
        args.rl_think_weight = check_rl_think_weight(args.rl_think_weight)
    except ValueError as exc:
        p.error(str(exc))
    if args.memetic_llama_model and args.memetic_student_checkpoint:
        p.error('Specify at most one of --memetic-llama-model or --memetic-student-checkpoint')
    if args.native_state_endpoint and (args.memetic_llama_model or args.memetic_student_checkpoint):
        p.error('Do not combine --native-state-endpoint with --memetic-llama-model or --memetic-student-checkpoint')
    return args


_GROUP_STEP_DIR_RE = re.compile(r'^s(\d+)-')
_ROTATED_PART_RE = re.compile(r'\.part-(\d+)\.jsonl(?:\.gz|\.rotating)$')
DEFAULT_JSONL_ROTATE_BYTES = 256 * 1024 * 1024  # 256 MiB


def _prune_old_group_dirs(
    work_dir: Path,
    *,
    current_step: int,
    keep_steps: int = 2,
) -> list[str]:
    """Prune completed ``<work>/groups/sXXXX-*`` directories older than the last ``keep_steps`` steps."""
    groups_root = Path(work_dir) / 'groups'
    if not groups_root.is_dir() or int(keep_steps) < 1:
        return []
    cutoff = int(current_step) - int(keep_steps)
    removed: list[str] = []
    for child in sorted(groups_root.iterdir()):
        m = _GROUP_STEP_DIR_RE.match(child.name)
        if not m:
            continue
        old_step = int(m.group(1))
        if old_step <= cutoff:
            try:
                if child.is_dir() and not child.is_symlink():
                    shutil.rmtree(child, ignore_errors=True)
                else:
                    child.unlink(missing_ok=True)
                removed.append(child.name)
            except OSError:
                pass
    return removed


def _rotate_and_gzip_jsonl_if_needed(
    path: Path,
    *,
    max_bytes: int = DEFAULT_JSONL_ROTATE_BYTES,
) -> Path | None:
    """Atomically rotate and gzip ``path`` to ``<stem>.part-NNN.jsonl.gz`` once it exceeds ``max_bytes``."""
    p = Path(path)
    if int(max_bytes) <= 0 or not p.is_file():
        return None
    try:
        size = p.stat().st_size
    except OSError:
        return None
    if size < int(max_bytes):
        return None

    stem = p.stem
    max_part = 0
    for sibling in p.parent.glob(f'{stem}.part-*.jsonl*'):
        m = _ROTATED_PART_RE.search(sibling.name)
        if m:
            max_part = max(max_part, int(m.group(1)))
    next_part = max_part + 1
    rotating = p.with_name(f'{stem}.part-{next_part:03d}.jsonl.rotating')
    final_gz = p.with_name(f'{stem}.part-{next_part:03d}.jsonl.gz')
    tmp_gz = p.with_name(f'.{stem}.part-{next_part:03d}.jsonl.gz.{os.getpid()}.tmp')

    os.replace(p, rotating)
    try:
        with rotating.open('rb') as src_fh, gzip.open(tmp_gz, 'wb', compresslevel=1) as dst_fh:
            while True:
                chunk = src_fh.read(1024 * 1024)
                if not chunk:
                    break
                dst_fh.write(chunk)
        os.replace(tmp_gz, final_gz)
    except Exception:
        try:
            tmp_gz.unlink(missing_ok=True)
        except OSError:
            pass
        raise
    rotating.unlink(missing_ok=True)
    return final_gz


def _datum_token_count(datum: Any) -> int:
    """Estimate sequence token length of a Tinker Datum for micro-batch chunking."""
    mi = getattr(datum, 'model_input', None)
    length = getattr(mi, 'length', None)
    if isinstance(length, (int, float)) and length > 0:
        return int(length)
    lfi = getattr(datum, 'loss_fn_inputs', None)
    if isinstance(lfi, Mapping):
        tt = lfi.get('target_tokens')
        data = getattr(tt, 'data', None)
        if data is not None:
            try:
                return len(data)
            except Exception:
                pass
    if mi is not None and hasattr(mi, 'to_ints'):
        try:
            return len(mi.to_ints())
        except Exception:
            pass
    return 1


def _chunk_datums_for_fb(
    datums: Sequence[Any],
    *,
    max_datums: int = 24,
    max_tokens: int = 200000,
) -> list[list[Any]]:
    """Partition datums into gradient-accumulation micro-batches respecting datum and token caps."""
    items = list(datums)
    if not items:
        return []
    cap_d = int(max_datums)
    cap_t = int(max_tokens)
    if cap_d <= 0 and cap_t <= 0:
        return [items]
    chunks: list[list[Any]] = []
    cur: list[Any] = []
    cur_toks = 0
    for d in items:
        dt = _datum_token_count(d)
        would_exceed_d = cap_d > 0 and len(cur) >= cap_d
        would_exceed_t = cap_t > 0 and cur and (cur_toks + dt > cap_t)
        if cur and (would_exceed_d or would_exceed_t):
            chunks.append(cur)
            cur = []
            cur_toks = 0
        cur.append(d)
        cur_toks += dt
    if cur:
        chunks.append(cur)
    return chunks


def _merge_fb_metrics(
    chunks_metrics: Sequence[Mapping[str, Any]],
    chunk_weights: Sequence[float] | None = None,
) -> dict[str, Any]:
    """Aggregate numeric metrics across chunked forward_backward calls (sum counts/sums, weighted-mean scalars)."""
    if not chunks_metrics:
        return {}
    if len(chunks_metrics) == 1:
        return dict(chunks_metrics[0])
    sum_keys = ('num_tokens', 'tokens', 'n_tokens', 'num_datums', 'count', ':sum')
    weights: list[float] = (
        [max(0.0, float(w)) for w in chunk_weights]
        if (chunk_weights is not None and len(chunk_weights) == len(chunks_metrics))
        else [1.0] * len(chunks_metrics)
    )
    buckets: dict[str, list[tuple[float, float]]] = {}
    other: dict[str, Any] = {}
    for cm, w in zip(chunks_metrics, weights):
        for k, v in cm.items():
            if isinstance(v, (int, float)) and not isinstance(v, bool):
                buckets.setdefault(str(k), []).append((float(v), w))
            else:
                other[str(k)] = v
    out: dict[str, Any] = dict(other)
    for k, pairs in buckets.items():
        kl = k.lower()
        if any(sk in kl for sk in sum_keys) or kl.endswith('_sum'):
            out[k] = float(sum(v for v, _ in pairs))
        else:
            w_sum = sum(w for _, w in pairs)
            if w_sum > 0.0:
                out[k] = float(sum(v * w for v, w in pairs) / w_sum)
            else:
                out[k] = float(sum(v for v, _ in pairs) / len(pairs))
    return out


def resolve_auto_resume(
    work: Path,
    resume_state: str | None,
    start_step: int,
    max_steps: int,
    *,
    auto_resume: bool = True,
) -> tuple[str | None, int, int, dict[str, Any] | None]:
    """Advance ``(resume_state, start_step, max_steps)`` from ``work/latest.json`` when a newer state exists.

    Preserves the original target end step (``start_step + max_steps``) so a preempted/restarted unit resumes
    forward from the latest persisted checkpoint instead of rewinding to its launch-time ``--start-step``.
    """
    init_start = int(start_step)
    init_max = int(max_steps)
    target_end = init_start + init_max
    latest_path = Path(work) / 'latest.json'
    if not auto_resume or not latest_path.is_file():
        return resume_state, init_start, init_max, None
    try:
        payload = json.loads(latest_path.read_text(encoding='utf-8'))
    except Exception:
        return resume_state, init_start, init_max, None
    if not isinstance(payload, dict):
        return resume_state, init_start, init_max, None
    saved_state = payload.get('state_path')
    saved_step = payload.get('state_step', payload.get('step'))
    if (
        isinstance(saved_state, str)
        and saved_state.strip()
        and isinstance(saved_step, int)
        and not isinstance(saved_step, bool)
        and saved_step > init_start
    ):
        resumed_state = saved_state.strip()
        remaining_steps = max(0, target_end - saved_step)
        return resumed_state, saved_step, remaining_steps, {
            'from_latest_json': True,
            'previous_start_step': init_start,
            'resumed_state_step': saved_step,
            'resumed_state_path': resumed_state,
            'target_end_step': target_end,
            'remaining_steps': remaining_steps,
        }
    return resume_state, init_start, init_max, None


def load_persisted_remote_checkpoints(work: Path) -> tuple[list[str], list[str], list[str]]:
    """Load persisted Tinker checkpoint lists from ``work/latest.json`` so restarts prune prior-session weights."""
    latest_path = Path(work) / 'latest.json'
    if not latest_path.is_file():
        return [], [], []
    try:
        payload = json.loads(latest_path.read_text(encoding='utf-8'))
    except Exception:
        return [], [], []
    if not isinstance(payload, dict):
        return [], [], []

    def _clean_list(key: str) -> list[str]:
        raw = payload.get(key)
        if not isinstance(raw, list):
            return []
        out: list[str] = []
        for item in raw:
            if isinstance(item, str) and item.strip() and item.strip() not in out:
                out.append(item.strip())
        return out

    samplers = _clean_list('remote_samplers')
    states = _clean_list('remote_states')
    milestones = _clean_list('remote_milestone_samplers')
    legacy_sampler = payload.get('sampler_path')
    if isinstance(legacy_sampler, str) and legacy_sampler.strip():
        ls = legacy_sampler.strip()
        if ls not in samplers and ls not in milestones:
            samplers.append(ls)
    return samplers, states, milestones


def _count_jsonl_lines(path: Path) -> int:
    """Count existing non-empty JSONL records in ``path`` so cumulative counters survive ``--auto-resume``."""
    if not path.is_file():
        return 0
    try:
        with path.open('r', encoding='utf-8', newline='\n') as fh:
            return sum(1 for ln in fh if ln.strip())
    except OSError:
        return 0


def compute_scheduled_lr(
    base_lr: float,
    *,
    step_idx: int,
    total_steps: int,
    schedule: str = 'constant',
    min_ratio: float = 0.25,
) -> float:
    """Compute step learning rate under ``constant``, ``cosine``, or ``linear`` cooldown schedules."""
    lr0 = float(base_lr)
    sched = str(schedule or 'constant').strip().lower()
    if sched == 'constant' or int(total_steps) <= 1:
        return lr0
    floor_ratio = max(0.0, min(1.0, float(min_ratio)))
    prog = max(0.0, min(1.0, float(step_idx) / float(max(1, int(total_steps) - 1))))
    if sched == 'linear':
        factor = 1.0 - prog * (1.0 - floor_ratio)
    else:
        # Smooth cosine annealing from 1.0 -> floor_ratio.
        factor = floor_ratio + 0.5 * (1.0 - floor_ratio) * (1.0 + math.cos(math.pi * prog))
    return lr0 * factor


def _count_spread_groups_in_episodes(
    episodes: Sequence[Mapping[str, Any]],
    *,
    min_spread: float = 1e-4,
    all_pass_min_spread: float = 0.05,
    require_any_pass_for_continuous: bool = False,
) -> int:
    """Count distinct ``(task_id, group_id)`` groups in ``episodes`` that exhibit non-trivial reward spread.

    When ``require_any_pass_for_continuous=True`` (used during DAPO backfill), ``0/N``-failing
    continuous-reward ``evolve_game_arena`` groups do not satisfy the backfill target so they cannot
    starve real multi-domain ``evolve_swe`` frontier groups.
    """
    by_g: dict[tuple[str, str], list[float]] = {}
    by_p: dict[tuple[str, str], list[bool]] = {}
    by_rk: dict[tuple[str, str], set[str]] = {}
    for ep in episodes:
        gkey = (str(ep.get('task_id') or ''), str(ep.get('group_id') or '0'))
        by_g.setdefault(gkey, []).append(float(ep.get('reward') or 0.0))
        by_p.setdefault(gkey, []).append(bool(ep.get('passed')) and not bool(ep.get('timed_out')))
        by_rk.setdefault(gkey, set()).add(str(ep.get('rubric_kind') or ''))
    spread_cnt = 0
    for gkey, rews in by_g.items():
        if len(rews) < 2:
            continue
        sp = max(rews) - min(rews)
        if sp < float(min_spread):
            continue
        pvals = by_p.get(gkey) or []
        if pvals and all(pvals) and sp < float(all_pass_min_spread):
            continue
        if (
            require_any_pass_for_continuous
            and pvals
            and (not any(pvals))
            and 'evolve_game_arena' in (by_rk.get(gkey) or ())
        ):
            continue
        spread_cnt += 1
    return spread_cnt


def resolve_task_workers(
    num_items: int,
    *,
    max_workers: int,
    group_size: int,
    max_concurrent_episodes: int | None = None,
) -> tuple[int, int]:
    """Resolve ``(task_workers, episode_limit)`` so multiple task groups overlap straggler tails without
    exceeding the global episode concurrency cap ``episode_limit``.
    """
    _ = group_size
    episode_limit = (
        max(1, int(max_concurrent_episodes))
        if max_concurrent_episodes is not None
        else max(1, int(max_workers))
    )
    if int(num_items) <= 1 or episode_limit <= 1:
        return 1, episode_limit
    task_workers = max(1, min(int(num_items), max(2, episode_limit // 2)))
    return task_workers, episode_limit


def should_save_state_at_step(
    step: int,
    *,
    save_state_every: int,
    start_step: int,
    max_steps: int,
    last_state_step: int | None = None,
) -> bool:
    """Return True iff ``step`` is a ``save_state_every`` cadence milestone, catches up after a skipped milestone, or is the final scheduled step."""
    every = int(save_state_every)
    if every <= 0:
        return False
    final_step = int(start_step) + int(max_steps)
    if (int(step) % every == 0) or (int(step) >= final_step):
        return True
    if last_state_step is not None and (int(step) - int(last_state_step)) >= every:
        return True
    return False


class _AsyncCheckpointPruner:
    """Non-blocking background checkpoint pruning worker that keeps recovery pointers durable first."""

    def __init__(self) -> None:
        self._pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix='ckpt-prune')
        self.lock = threading.Lock()

    def submit_prune(self, fn: Callable[[], Any]) -> Any:
        return self._pool.submit(fn)

    def wait(self) -> None:
        self._pool.shutdown(wait=True)


def collect_step_with_spread_backfill(
    initial_items: Sequence[tuple[str, dict[str, Any]]],
    *,
    scheduler: Any,
    run_group_fn: Callable[[int, tuple[str, dict[str, Any]]], tuple[list[dict[str, Any]], list[dict[str, Any]]]],
    min_spread_groups: int = 0,
    max_total_tasks: int | None = None,
    max_workers: int = 1,
    on_group_complete: Callable[[list[dict[str, Any]], list[dict[str, Any]]], None] | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], int]:
    """Roll out ``initial_items`` with a streaming completion pool and dynamically backfill extra tasks
    (DAPO-style) as soon as any completed 0-spread group causes ``spread_now + in_flight + pending < min_spread_groups``,
    up to ``max_total_tasks`` or until ``scheduler`` is exhausted.

    Returns ``(all_turns, all_episodes, backfill_tasks_drawn)``.
    """
    items = list(initial_items)
    if not items:
        return [], [], 0
    cap_total = max(len(items), int(max_total_tasks)) if max_total_tasks is not None else (len(items) + 4)
    target_spread = max(0, int(min_spread_groups))
    w_workers = max(1, min(cap_total, int(max_workers)))

    all_turns: list[dict[str, Any]] = []
    all_eps: list[dict[str, Any]] = []
    pending_queue: collections.deque[tuple[int, tuple[str, dict[str, Any]]]] = collections.deque(enumerate(items))
    next_idx = len(items)
    backfilled = 0

    def _maybe_enqueue_backfill(in_flight_count: int) -> None:
        nonlocal next_idx, backfilled
        if target_spread <= 0 or next_idx >= cap_total or not all_turns:
            return
        spread_now = _count_spread_groups_in_episodes(all_eps, require_any_pass_for_continuous=True)
        optimistic_possible = spread_now + int(in_flight_count) + len(pending_queue)
        if optimistic_possible >= target_spread:
            return
        need = min(target_spread - optimistic_possible, cap_total - next_idx)
        if need <= 0:
            return
        extra_items = list(scheduler.next_batch(need))
        for ex in extra_items:
            pending_queue.append((next_idx, ex))
            next_idx += 1
            backfilled += 1

    def _handle_completed(turns: list[dict[str, Any]], eps: list[dict[str, Any]], in_flight_count: int) -> None:
        all_turns.extend(turns)
        all_eps.extend(eps)
        if on_group_complete is not None:
            try:
                on_group_complete(turns, eps)
            except Exception:
                pass
        _maybe_enqueue_backfill(in_flight_count)

    if w_workers <= 1:
        while pending_queue:
            idx, item = pending_queue.popleft()
            turns, eps = run_group_fn(idx, item)
            _handle_completed(turns, eps, 0)
        return all_turns, all_eps, backfilled

    with ThreadPoolExecutor(max_workers=w_workers) as tpool:
        in_flight: dict[Any, int] = {}

        def _fill_slots() -> None:
            while pending_queue and len(in_flight) < w_workers:
                idx, item = pending_queue.popleft()
                fut = tpool.submit(run_group_fn, idx, item)
                in_flight[fut] = idx

        _fill_slots()
        while in_flight:
            done_set, _ = cf_wait(in_flight.keys(), return_when=FIRST_COMPLETED)
            for done_fut in done_set:
                in_flight.pop(done_fut, None)
                turns, eps = done_fut.result()
                _handle_completed(turns, eps, len(in_flight))
            _fill_slots()

    return all_turns, all_eps, backfilled


def _rotate_scheduler_state_files(work: Path, *, keep: int = 3) -> list[Path]:
    """Keep at most the newest ``keep`` ``scheduler-state-*.json`` milestone snapshots in ``work``."""
    if int(keep) < 0:
        return []
    snap_re = re.compile(r'^scheduler-state-\d+\.json$')
    files = sorted(p for p in Path(work).glob('scheduler-state-*.json') if snap_re.match(p.name))
    if len(files) <= int(keep):
        return []
    to_remove = files[:-int(keep)] if int(keep) > 0 else files
    removed: list[Path] = []
    for p in to_remove:
        try:
            p.unlink()
            removed.append(p)
        except OSError:
            pass
    return removed


def load_persisted_external_checkpoints(work: Path) -> tuple[list[str], str | None]:
    """Load persisted Tinker ``remote_external_weights`` list and latest ``external_path`` from ``work/latest.json``."""
    latest_path = Path(work) / 'latest.json'
    if not latest_path.is_file():
        return [], None
    try:
        payload = json.loads(latest_path.read_text(encoding='utf-8'))
    except Exception:
        return [], None
    if not isinstance(payload, dict):
        return [], None
    out: list[str] = []
    raw = payload.get('remote_external_weights')
    if isinstance(raw, list):
        for item in raw:
            if isinstance(item, str) and item.strip() and item.strip() not in out:
                out.append(item.strip())
    raw_ext = payload.get('external_path')
    cur_ext = raw_ext.strip() if isinstance(raw_ext, str) and raw_ext.strip() else None
    if cur_ext and cur_ext not in out:
        out.append(cur_ext)
    return out, cur_ext


def main(argv: Sequence[str] | None = None) -> dict[str, Any]:
    import tinker

    args = parse_args(argv)
    os.environ['TINKER_API_KEY'] = load_tinker_api_key(args.key_file)
    work = Path(args.work)
    work.mkdir(parents=True, exist_ok=True)
    log_path = work / 'rl-train.jsonl'
    latest_path = work / 'latest.json'

    args.resume_state, args.start_step, args.max_steps, auto_resume_info = resolve_auto_resume(
        work,
        args.resume_state,
        int(args.start_step),
        int(args.max_steps),
        auto_resume=bool(getattr(args, 'auto_resume', True)),
    )

    rubric_mix = resolve_rubric_mix(args)
    args.joint_selfplay_ratio = resolve_joint_selfplay_ratio(args, rubric_mix)
    validate_memetic_native_state_args(args, rubric_mix)
    needs_base_pool = _rubric_mix_needs_base_pool(rubric_mix)
    if needs_base_pool:
        tasks, excluded = load_rl_task_queue(
            student_rates_path=args.student_rates,
            held_manifest=args.held_manifest,
            seed=int(args.seed),
        )
    else:
        tasks = []
        excluded = load_held_exclusions(args.held_manifest, allow_unverified=False)

    evolve_excl_path: Path | None = None
    if args.evolve_exclusions:
        evolve_excl_path = Path(args.evolve_exclusions)
    else:
        dom_path = Path(args.evolve_domain)
        if not dom_path.is_absolute():
            dom_path = (REPO / dom_path).resolve()
        cand_excl = dom_path / '.natlang' / 'exclusions.json'
        if cand_excl.is_file():
            evolve_excl_path = cand_excl

    if (
        args.evolve_tasks
        or rubric_mix.get('evolve_swe', 0.0) > 0.0
        or rubric_mix.get('evolve_architect', 0.0) > 0.0
        or evolve_excl_path is not None
    ):
        excluded = load_evolve_held_exclusions(
            base_excluded=excluded,
            held_manifest=args.held_manifest,
            extra_exclusions_path=evolve_excl_path,
        )

    swe_extra = load_extra_rubric_tasks(args.swe_tasks, excluded=excluded, rubric_kind='repo_swe', seed=int(args.seed) + 1)
    auth_extra = load_extra_rubric_tasks(args.authoring_tasks, excluded=excluded, rubric_kind='program_authoring', seed=int(args.seed) + 2)
    deleg_extra = load_extra_rubric_tasks(args.delegation_tasks, excluded=excluded, rubric_kind='delegation_steering', seed=int(args.seed) + 3)
    lib_extra = load_extra_rubric_tasks(args.librarian_tasks, excluded=excluded, rubric_kind='counterfactual_lift', seed=int(args.seed) + 4)
    cog_extra = load_extra_rubric_tasks(args.cognitive_tasks, excluded=excluded, rubric_kind='natlang_grpo', seed=int(args.seed) + 6)
    evolve_audit_receipt: dict[str, Any] = {}
    evolve_extra = load_evolve_tasks(
        args.evolve_tasks,
        excluded=excluded,
        extra_exclusions_path=evolve_excl_path,
        domain=args.evolve_domain,
        image=args.evolve_image,
        seed=int(args.seed) + 7,
        audit_verifiers=bool(getattr(args, 'audit_task_verifiers', True)),
        audit_receipt_out=evolve_audit_receipt,
    )
    if evolve_audit_receipt:
        write_json_durable(work / 'verifier-audit-receipt.json', evolve_audit_receipt)

    game_arena_extra: list[dict[str, Any]] = []
    if args.game_arena_tasks or rubric_mix.get('evolve_game_arena', 0.0) > 0.0:
        ga_holdout_excl = load_game_arena_holdout_exclusions(
            holdout_path=args.game_arena_holdout,
            domain_dir=DEFAULT_GAME_ARENA_DOMAIN,
            require_holdout_file=True,
        )
        excluded = frozenset(set(excluded) | set(ga_holdout_excl))
        raw_hf = str(getattr(args, 'game_arena_holdout_families', '') or '').strip()
        ga_holdout_fams = (
            []
            if raw_hf.lower() in ('', 'none', 'off')
            else [x.strip() for x in raw_hf.split(',') if x.strip()]
        )
        ga_paths = args.game_arena_tasks or [str((REPO / DEFAULT_GAME_ARENA_TRAIN_TASKS).resolve())]
        game_arena_extra = load_game_arena_tasks(
            ga_paths,
            excluded=excluded,
            holdout_path=args.game_arena_holdout,
            holdout_families=ga_holdout_fams,
            domain=DEFAULT_GAME_ARENA_DOMAIN,
            allow_sanity=bool(getattr(args, 'game_arena_allow_sanity', False)),
            seed=int(args.seed) + 11,
            mutate_worlds=bool(getattr(args, 'game_arena_mutate_worlds', False)),
            mutated_per_epoch=int(getattr(args, 'game_arena_mutated_per_epoch', 20)),
            mutate_out_dir=(work / 'mutated-game-arenas'),
            compose_engines=bool(getattr(args, 'game_arena_compose_engines', False)),
            composed_per_epoch=int(getattr(args, 'game_arena_composed_per_epoch', 4)),
            compose_out_dir=(work / 'composed-game-arenas'),
            include_generalization=bool(getattr(args, 'game_arena_include_generalization', True)),
            epoch=int(args.start_step),
            worker_mode=str(getattr(args, 'game_arena_worker', 'sim')),
        )

    if rubric_mix.get('counterfactual_lift', 0.0) > 0.0 and args.include_memetic_tasks:
        import grpo as grpo_mod

        try:
            mem_path = grpo_mod.default_memetic_tasks()
        except Exception:
            mem_path = None
        if mem_path and Path(mem_path).is_file():
            lib_extra.extend(
                load_extra_rubric_tasks([mem_path], excluded=excluded, rubric_kind='counterfactual_lift', seed=int(args.seed) + 5)
            )

    buckets = partition_tasks_by_rubric(
        tasks,
        swe_tasks=swe_extra,
        authoring_tasks=auth_extra,
        delegation_tasks=deleg_extra,
        librarian_tasks=lib_extra,
        cognitive_tasks=cog_extra,
        evolve_tasks=evolve_extra,
        game_arena_tasks=game_arena_extra,
        rubric_mix=rubric_mix,
    )
    bucket_max_epochs = (
        {k: int(args.max_epochs) for k in buckets}
        if int(args.max_epochs) > 0
        else {}
    )
    raw_dw_arg = getattr(args, 'domain_weights', None)
    parsed_domain_weights: dict[str, float] | None = None
    if isinstance(raw_dw_arg, Mapping):
        parsed_domain_weights = {str(k).strip().lower(): float(v) for k, v in raw_dw_arg.items() if str(k).strip()}
    elif isinstance(raw_dw_arg, str) and raw_dw_arg.strip():
        s_dw = raw_dw_arg.strip()
        if s_dw.startswith('{'):
            obj_dw = json.loads(s_dw)
            parsed_domain_weights = {str(k).strip().lower(): float(v) for k, v in obj_dw.items() if str(k).strip()}
        else:
            parsed_domain_weights = {}
            for part in s_dw.split(','):
                if '=' in part:
                    dk, dv = part.split('=', 1)
                    if dk.strip():
                        parsed_domain_weights[dk.strip().lower()] = float(dv.strip())

    scheduler = RubricBatchScheduler(
        buckets,
        rubric_mix,
        seed=int(args.seed),
        cognitive_contrast_share=float(getattr(args, 'cognitive_contrast_share', 0.15)),
        bucket_max_epochs=bucket_max_epochs,
        curriculum_v2=bool(getattr(args, 'curriculum_v2', True)),
        curriculum_round_size=max(4, int(args.tasks_per_step)),
        weakness_replay=bool(getattr(args, 'weakness_replay', True)),
        weakness_replay_share=float(getattr(args, 'weakness_replay_share', DEFAULT_WEAKNESS_REPLAY_SHARE)),
        domain_balanced_frontier=bool(getattr(args, 'domain_balanced_frontier', True)),
        domain_weights=parsed_domain_weights,
        retire_saturated_after=int(getattr(args, 'retire_saturated_after', rl_curriculum.DEFAULT_RETIRE_SATURATED_AFTER)),
        adaptive_bucket_weights=bool(getattr(args, 'adaptive_bucket_weights', True)),
        excluded=excluded,
    )
    hindsight_bank = HindsightHintBank(excluded=excluded)
    recorded_rollouts_path = work / 'recorded-rollouts.jsonl'
    explicit_seed_sched = Path(args.seed_scheduler_state) if getattr(args, 'seed_scheduler_state', None) else None
    explicit_sched = Path(args.scheduler_state) if getattr(args, 'scheduler_state', None) else None
    step_sched_path = work / f'scheduler-state-{int(args.start_step):06d}.json'
    latest_sched_path = work / 'scheduler-state.json'
    cand_sched_path = (
        explicit_sched if explicit_sched is not None
        else (step_sched_path if step_sched_path.is_file() else latest_sched_path)
    )
    scheduler_resumed_from: str | None = None
    if (args.resume_state or int(args.start_step) > 0) and cand_sched_path.is_file():
        sched_payload = json.loads(cand_sched_path.read_text(encoding='utf-8'))
        saved_sched_step = int(sched_payload.get('step', -1))
        if saved_sched_step == int(args.start_step):
            scheduler.load_state_dict(sched_payload, hindsight_bank=hindsight_bank)
            scheduler_resumed_from = f'state:{cand_sched_path}'
        else:
            # Never restore cursors/RNG ahead of a resumed checkpoint, BUT when starting a fresh wave
            # at start_step == 0 from a prior wave's scheduler state, carry over retired saturated tasks
            # and family frontier statistics so already-saturated tasks are not wasted again.
            if int(args.start_step) == 0:
                saved_retired = sched_payload.get('retired_saturated_tasks')
                if isinstance(saved_retired, list):
                    scheduler.retired_saturated_tasks.update(str(x) for x in saved_retired if x)
                saved_cap = sched_payload.get('consecutive_all_pass')
                if isinstance(saved_cap, Mapping):
                    for tid, cnt in saved_cap.items():
                        if int(cnt) > 0:
                            scheduler.consecutive_all_pass[str(tid)] = int(cnt)
                saved_fs = sched_payload.get('frontier_sampler_state')
                if isinstance(saved_fs, Mapping):
                    scheduler.frontier_sampler.load_state_dict(saved_fs)
                saved_weak = sched_payload.get('weakness_state')
                if isinstance(saved_weak, Mapping):
                    scheduler.weakness_tracker.load_state_dict(saved_weak)
                scheduler_resumed_from = (
                    f'seeded_prior_wave:saved={saved_sched_step},retired={len(scheduler.retired_saturated_tasks)}'
                )
            elif not bool(getattr(args, 'no_advance_scheduler', False)) and int(args.start_step) > 0:
                scheduler.advance(int(args.start_step) * int(args.tasks_per_step))
                scheduler_resumed_from = (
                    f'step_mismatch_advanced:saved={saved_sched_step},start={int(args.start_step)}'
                )
            else:
                scheduler_resumed_from = (
                    f'step_mismatch_ignored:saved={saved_sched_step},start={int(args.start_step)}'
                )
            if isinstance(sched_payload.get('hindsight_bank'), Mapping):
                hindsight_bank.load_state_dict(sched_payload['hindsight_bank'])
    elif explicit_seed_sched is not None and explicit_seed_sched.is_file():
        seed_payload = json.loads(explicit_seed_sched.read_text(encoding='utf-8'))
        saved_retired = seed_payload.get('retired_saturated_tasks')
        if isinstance(saved_retired, list):
            scheduler.retired_saturated_tasks.update(str(x) for x in saved_retired if x)
        saved_cap = seed_payload.get('consecutive_all_pass')
        if isinstance(saved_cap, Mapping):
            for tid, cnt in saved_cap.items():
                if int(cnt) > 0:
                    scheduler.consecutive_all_pass[str(tid)] = int(cnt)
        saved_fs = seed_payload.get('frontier_sampler_state')
        if isinstance(saved_fs, Mapping):
            scheduler.frontier_sampler.load_state_dict(saved_fs)
        saved_weak = seed_payload.get('weakness_state')
        if isinstance(saved_weak, Mapping):
            scheduler.weakness_tracker.load_state_dict(saved_weak)
        scheduler_resumed_from = f'seed_file:{explicit_seed_sched},retired={len(scheduler.retired_saturated_tasks)}'
    elif int(args.start_step) > 0 and not bool(getattr(args, 'no_advance_scheduler', False)):
        # No saved scheduler state at start_step yet: fast-forward past start_step so resuming with the same seed
        # and pool never replays the opening task schedule.
        scheduler.advance(int(args.start_step) * int(args.tasks_per_step))
        scheduler_resumed_from = f'advanced:{int(args.start_step) * int(args.tasks_per_step)}'
    if recorded_rollouts_path.is_file():
        if bool(getattr(args, 'weakness_replay', True)) and not scheduler.weakness_tracker.family_outcomes:
            scheduler.weakness_tracker.load_from_recorded_rollouts(recorded_rollouts_path, excluded=excluded)
        if bool(getattr(args, 'hindsight_hints', True)):
            hindsight_bank.load_from_recorded_rollouts(recorded_rollouts_path, excluded=excluded)
    # Also recover saturated-task streaks/retirements from latest.json if scheduler-state was not restored directly.
    if (
        (args.resume_state or int(args.start_step) > 0)
        and not scheduler.consecutive_all_pass
        and not scheduler.retired_saturated_tasks
        and latest_path.is_file()
    ):
        try:
            latest_payload = json.loads(latest_path.read_text(encoding='utf-8'))
        except Exception:
            latest_payload = None
        if isinstance(latest_payload, Mapping):
            raw_cap = latest_payload.get('consecutive_all_pass')
            if isinstance(raw_cap, Mapping):
                for tid, cnt in raw_cap.items():
                    if int(cnt) > 0:
                        scheduler.consecutive_all_pass[str(tid)] = int(cnt)
            raw_ret = latest_payload.get('retired_saturated_tasks')
            if isinstance(raw_ret, list):
                scheduler.retired_saturated_tasks.update(str(x) for x in raw_ret if x)
            if scheduler.retire_saturated_after > 0:
                for tid, cnt in scheduler.consecutive_all_pass.items():
                    if cnt >= scheduler.retire_saturated_after:
                        scheduler.retired_saturated_tasks.add(tid)
    mix_readiness = validate_rubric_mix_buckets(rubric_mix, buckets, strict=False)
    missing_buckets = list(mix_readiness['missing_buckets'])
    local_native_server: LocalNativeStateServer | None = None
    proxy: TinkerSamplingProxy | None = None
    sc: Any = None
    sampler_sc: Any = None
    rc: Any = None
    prev_sigterm: Any = None
    installed_sigterm = False
    if threading.current_thread() is threading.main_thread():
        def _handle_sigterm(_signum: int, _frame: Any) -> None:
            raise SystemExit(143)
        prev_sigterm = signal.signal(signal.SIGTERM, _handle_sigterm)
        installed_sigterm = True
    try:
        local_native_server = launch_local_native_state_server_from_args(args, work)
        effective_native_state_endpoint: str | None = (
            _normalize_server_root_url(args.native_state_endpoint)
            if args.native_state_endpoint
            else (
                local_native_server.endpoint
                if local_native_server is not None
                else (
                    _normalize_server_root_url(args.kb_consumer_endpoint)
                    if args.kb_consumer_endpoint
                    else (_normalize_server_root_url(args.worker_endpoint) if args.worker_endpoint else None)
                )
            )
        )
        print(json.dumps({
            'event': 'tinker_rl_pool_ready',
            'requested_rubric_mix': rubric_mix or {'natlang_grpo': 1.0},
            'active_rubric_mix': scheduler.active_mix,
            'missing_rubric_buckets': missing_buckets,
            'bucket_sizes': {k: len(v) for k, v in buckets.items()},
            'auto_resume': auto_resume_info,
            'scheduler_resumed_from': scheduler_resumed_from,
            'curriculum_v2': bool(getattr(args, 'curriculum_v2', True)),
            'train_opsd_twins': bool(getattr(args, 'train_opsd_twins', True)),
            'opsd_max_datums_per_step': int(getattr(args, 'opsd_max_datums_per_step', DEFAULT_OPSD_MAX_DATUMS_PER_STEP)),
            'opsd_action_weight': float(getattr(args, 'opsd_action_weight', DEFAULT_OPSD_ACTION_WEIGHT)),
            'hindsight_hints': bool(getattr(args, 'hindsight_hints', True)),
            'hindsight_hints_bootstrapped': int(hindsight_bank.total_hints()),
            'weakness_replay': bool(getattr(args, 'weakness_replay', True)),
            'weakness_replay_share': float(getattr(args, 'weakness_replay_share', DEFAULT_WEAKNESS_REPLAY_SHARE)),
            'concise_pass_bonus': float(args.concise_pass_bonus),
            'idiomatic_bonus': float(args.idiomatic_bonus),
            'budget_exhaustion_penalty': float(args.budget_exhaustion_penalty),
            'worker_endpoint': bool(args.worker_endpoint),
            'kb_consumer_endpoint': bool(args.kb_consumer_endpoint),
            'native_state_endpoint': bool(effective_native_state_endpoint),
            'local_native_state_launcher': (
                'llama-server' if args.memetic_llama_model
                else (f'serve_native_checkpoint:{args.memetic_backend}' if args.memetic_student_checkpoint else None)
            ),
        }, sort_keys=True), flush=True)

        train_timeout_s = float(getattr(args, 'train_timeout_s', DEFAULT_TINKER_OP_TIMEOUT_S))
        rc = tinker.RestClient()
        sampler_sc: Any = None
        sampler_sc_lock = threading.Lock()
        kl_ref_sc: Any = None
        kl_ref_sc_lock = threading.Lock()

        def _create_kl_ref_client_managed(
            model_path: str | None,
            *,
            reset_session: bool = False,
            op_name: str = 'create_kl_ref_sampling_client',
            timeout_s: float = 60.0,
        ) -> Any:
            """Keep the frozen KL reference sampler on its own isolated ServiceClient.

            Never share ``sampler_sc`` with ``kl_ref_client``: resetting ``sampler_sc`` during
            rollout retries otherwise closes ``kl_ref_client``'s InternalClientHolder and
            silently disables KL regularization on all subsequent steps.
            """
            nonlocal kl_ref_sc
            with kl_ref_sc_lock:
                if reset_session and kl_ref_sc is not None:
                    close_tinker_client(kl_ref_sc)
                    kl_ref_sc = None
                if kl_ref_sc is None:
                    kl_ref_sc = tinker.ServiceClient()
                cur_kl_sc = kl_ref_sc
            try:
                if model_path and str(model_path).startswith('tinker://'):
                    created = cur_kl_sc.create_sampling_client(model_path=str(model_path))
                else:
                    created = cur_kl_sc.create_sampling_client(base_model=args.base_model)
                return await_tinker_future(created, timeout_s=float(timeout_s), op_name=op_name)
            except Exception:
                with kl_ref_sc_lock:
                    if kl_ref_sc is cur_kl_sc:
                        close_tinker_client(kl_ref_sc)
                        kl_ref_sc = None
                raise

        def _create_sampling_client_managed(
            model_path: str | None,
            *,
            reset_session: bool = False,
            op_name: str = 'create_sampling_client',
            timeout_s: float = 60.0,
        ) -> Any:
            """Reuse one dedicated Tinker ServiceClient for sampling to prevent per-step session leaks.

            On ``reset_session=True`` or if the cached session fails, closes the previous ServiceClient
            before opening a replacement.
            """
            nonlocal sampler_sc
            with sampler_sc_lock:
                if reset_session and sampler_sc is not None:
                    close_tinker_client(sampler_sc)
                    sampler_sc = None
                if sampler_sc is None:
                    sampler_sc = tinker.ServiceClient()
                cur_sampler_sc = sampler_sc
            try:
                if model_path and str(model_path).startswith('tinker://'):
                    created = cur_sampler_sc.create_sampling_client(model_path=str(model_path))
                else:
                    created = cur_sampler_sc.create_sampling_client(base_model=args.base_model)
                return await_tinker_future(created, timeout_s=float(timeout_s), op_name=op_name)
            except Exception:
                with sampler_sc_lock:
                    if sampler_sc is cur_sampler_sc:
                        close_tinker_client(sampler_sc)
                        sampler_sc = None
                raise

        if args.resume_state:
            sc, tc = _create_training_client_with_clean_retry(
                tinker.ServiceClient,
                lambda client: client.create_training_client_from_state_with_optimizer(args.resume_state),
                timeout_s=train_timeout_s,
                op_name='create_training_client_from_state',
            )
        else:
            sc, tc = _create_training_client_with_clean_retry(
                tinker.ServiceClient,
                lambda client: client.create_lora_training_client(
                    base_model=args.base_model,
                    rank=int(args.lora_rank),
                    seed=int(args.seed),
                    train_attn=True,
                    train_mlp=True,
                    train_unembed=True,
                    user_metadata={'project': 'natlang', 'mode': 'online_grpo', 'commit': _git_commit()},
                ),
                timeout_s=train_timeout_s,
                op_name='create_lora_training_client',
            )

        renderer, tokenizer = load_tinker_renderer_and_tokenizer(tc, args.base_model)
        init_sampler_path = _retry_tinker_op(
            lambda: tc.save_weights_for_sampler(f'rl-init-step-{int(args.start_step):06d}'),
            timeout_s=train_timeout_s,
            op_name='init_save_weights_for_sampler',
        ).path
        sampling_client = _retry_tinker_op(
            lambda: _create_sampling_client_managed(
                init_sampler_path,
                reset_session=False,
                op_name='init_create_sampling_client',
                timeout_s=min(120.0, train_timeout_s),
            ),
            timeout_s=min(120.0, train_timeout_s),
            op_name='init_create_sampling_client',
        )
        kl_coef = float(getattr(args, 'kl_coef', DEFAULT_KL_COEF))
        kl_ref_sampler_path: str | None = None
        kl_ref_client: Any | None = None
        if kl_coef > 0.0:
            kl_ref_sampler_path = str(getattr(args, 'kl_ref_sampler', None) or init_sampler_path)
            kl_ref_client = _retry_tinker_op(
                lambda: _create_kl_ref_client_managed(
                    kl_ref_sampler_path,
                    reset_session=False,
                    op_name='init_kl_ref_sampling_client',
                    timeout_s=min(120.0, train_timeout_s),
                ),
                timeout_s=min(120.0, train_timeout_s),
                op_name='init_kl_ref_sampling_client',
            )
        prev_samplers, prev_states, prev_milestones = load_persisted_remote_checkpoints(work)
        prev_external_weights, prev_external_path = load_persisted_external_checkpoints(work)
        # When starting a new RL wave from --resume-state (not --auto-resume and not
        # --prune-resume-state), preserve the prior wave's final sampler checkpoint so a
        # concurrent held-out pulse eval is never 404'd when the new wave saves step+1.
        preserve_prior_wave = bool(
            args.resume_state and not args.prune_resume_state and auto_resume_info is None
        )
        prior_wave_protected: set[str] = set()
        if preserve_prior_wave:
            if prev_milestones:
                prior_wave_protected.add(prev_milestones[-1])
            elif prev_samplers:
                prior_wave_protected.add(prev_samplers[-1])
        saved_samplers: list[str] = [
            p for p in prev_samplers
            if p != init_sampler_path and p != kl_ref_sampler_path and p not in prior_wave_protected
        ]
        if init_sampler_path != kl_ref_sampler_path:
            saved_samplers.append(init_sampler_path)
        saved_milestone_samplers: list[str] = [
            p for p in prev_milestones if p not in prior_wave_protected
        ]
        saved_states: list[str] = list(prev_states)
        saved_external_weights: list[str] = list(prev_external_weights)
        cur_external_path: str | None = prev_external_path
        if args.resume_state and args.prune_resume_state and args.resume_state not in saved_states:
            saved_states.append(args.resume_state)
        elif args.resume_state and not args.prune_resume_state and auto_resume_info is None:
            saved_states = [p for p in saved_states if p != args.resume_state]
        pinned_samplers_path = work / 'pinned_samplers.json'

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

        if int(args.keep_checkpoints) >= 0 and len(saved_samplers) > 1:
            startup_protected = set(prior_wave_protected) | _read_pinned_samplers()
            _prune_old_checkpoints(rc, saved_samplers, keep=1, protected=startup_protected or None)
        cur_sampler_path = init_sampler_path
        cur_state_path = args.resume_state

        def _refresh_rl_sampling_client() -> Any:
            _, label = proxy.get_sampling_client()
            return _create_sampling_client_managed(
                label if label.startswith('tinker://') else None,
                reset_session=True,
                op_name='refresh_rl_sampling_client',
                timeout_s=60.0,
            )

        proxy = TinkerSamplingProxy(
            sampling_client,
            renderer,
            tokenizer,
            model_label=init_sampler_path,
            default_temperature=float(args.temperature),
            default_top_p=float(args.top_p),
            default_max_tokens=int(args.max_tokens_per_call),
            cap_max_tokens=not bool(args.no_cap_max_tokens),
            worker_endpoint=args.worker_endpoint,
            worker_model_id=args.worker_model_id,
            worker_fallback_to_inkling=bool(args.worker_fallback_to_inkling),
            native_state_endpoint=effective_native_state_endpoint,
            sample_timeout_s=float(args.sample_timeout_s),
            score_decisions=not bool(args.no_score_decisions),
            capture_topk_logprobs=(
                clamp_tinker_topk(args.topk_sample_logprobs)
                if bool(getattr(args, 'capture_topk_logprobs', False))
                else 0
            ),
            refresh_client_fn=_refresh_rl_sampling_client,
        )
        proxy.start()
        recorder = TrajectoryRecorder(
            work / 'recorded-rollouts.jsonl',
            excluded_ids=excluded,
            model_id=args.base_model,
            provider='tinker',
        )

        evolve_opsd_twins_path = work / 'evolve-opsd-twins.jsonl'
        evolve_opsd_twins_total = _count_jsonl_lines(evolve_opsd_twins_path)
        async_opsd_queue: AsyncHindsightOpsdQueue | None = (
            AsyncHindsightOpsdQueue(excluded=excluded, max_workers=2, max_pending=4)
            if (
                bool(getattr(args, 'hindsight_opsd_retry', True))
                and bool(getattr(args, 'async_hindsight_opsd_retry', True))
            )
            else None
        )
        ckpt_pruner = _AsyncCheckpointPruner()
        global_episode_limit = (
            max(1, int(args.max_concurrent_episodes))
            if getattr(args, 'max_concurrent_episodes', None) is not None
            else max(1, int(args.max_workers))
        )
        global_episode_sem = threading.Semaphore(global_episode_limit)

        step = int(args.start_step)
        last_updated_step = step
        last_state_step = step
        last_updated_sched_state: dict[str, Any] | None = None
        t0 = time.monotonic()

        def publish_recovery(*, sync_prune: bool = False):
            # Write durable recovery metadata synchronously first, then run remote REST checkpoint
            # pruning in a background thread so slow Tinker DELETE RPCs never block the next step.
            protected_ckpts: set[str] = set(prior_wave_protected)
            if kl_coef > 0.0 and kl_ref_sampler_path:
                protected_ckpts.add(kl_ref_sampler_path)
            with ckpt_pruner.lock:
                keep_non_milestone_samplers = 0 if (cur_sampler_path in saved_milestone_samplers) else 1
                meta_snap = {
                    'mode': 'online_grpo',
                    'base_model': args.base_model,
                    'loss_fn': args.loss_fn,
                    'rubric_mix': scheduler.active_mix,
                    'concise_pass_bonus': float(args.concise_pass_bonus),
                    'idiomatic_bonus': float(args.idiomatic_bonus),
                    'budget_exhaustion_penalty': float(args.budget_exhaustion_penalty),
                    'step': last_state_step,
                    'state_step': last_state_step,
                    'loop_step': step,
                    'sampler_step': last_updated_step,
                    'sampler_path': cur_sampler_path,
                    'state_path': cur_state_path,
                    'external_path': cur_external_path,
                    'remote_samplers': list(saved_samplers),
                    'remote_states': list(saved_states),
                    'remote_external_weights': list(saved_external_weights),
                    'remote_milestone_samplers': list(saved_milestone_samplers),
                    'oai_base_url': TINKER_OAI_BASE_URL,
                    'recorded_rollouts': str(work / 'recorded-rollouts.jsonl'),
                    'recorded_total': int(recorder.written),
                    'evolve_opsd_twins': str(evolve_opsd_twins_path),
                    'evolve_opsd_twins_total': int(evolve_opsd_twins_total),
                    'evolve_remaining_draws': scheduler.remaining_draws('evolve_swe'),
                    'evolve_architect_remaining_draws': scheduler.remaining_draws('evolve_architect'),
                    'remaining_draws_by_bucket': {
                        k: scheduler.remaining_draws(k) for k in sorted(scheduler.active_mix)
                    },
                    'prompt_mean_loss': bool(getattr(args, 'prompt_mean_loss', True)),
                    'episode_mean_loss': bool(getattr(args, 'episode_mean_loss', True)),
                    'retire_saturated_after': int(getattr(args, 'retire_saturated_after', rl_curriculum.DEFAULT_RETIRE_SATURATED_AFTER)),
                    'retired_saturated_count': scheduler.retired_saturated_count(),
                    'retired_saturated_tasks': sorted(scheduler.retired_saturated_tasks),
                    'consecutive_all_pass': {
                        str(tid): int(cnt) for tid, cnt in sorted(scheduler.consecutive_all_pass.items()) if int(cnt) > 0
                    },
                    'commit': _git_commit(),
                }
                samplers_copy = list(saved_samplers)
                states_copy = list(saved_states)
                milestones_copy = list(saved_milestone_samplers)
                externals_copy = list(saved_external_weights)

            write_json_durable(latest_path, meta_snap)
            if rc is None or int(args.keep_checkpoints) < 0:
                return

            def _do_prune_remote() -> None:
                try:
                    # Re-read pinned_samplers.json dynamically right before remote deletion so
                    # any concurrent auto-promoter eval started after publish_recovery() is protected.
                    live_protected = set(protected_ckpts) | _read_pinned_samplers()
                    retention = max(1, int(args.keep_checkpoints))
                    min_keep = 0 if milestones_copy else 1
                    sampler_retention = max(min_keep, int(keep_non_milestone_samplers))
                    del_s = _prune_old_checkpoints(rc, samplers_copy, sampler_retention, protected=live_protected or None)
                    del_st = _prune_old_checkpoints(rc, states_copy, retention, protected=live_protected or None)
                    del_m = _prune_old_checkpoints(rc, milestones_copy, retention, protected=live_protected or None)
                    del_e = _prune_old_checkpoints(rc, externals_copy, retention, protected=live_protected or None)
                    deleted_all = set(del_s + del_st + del_m + del_e)
                    if deleted_all:
                        with ckpt_pruner.lock:
                            saved_samplers[:] = [p for p in saved_samplers if p not in deleted_all]
                            saved_states[:] = [p for p in saved_states if p not in deleted_all]
                            saved_milestone_samplers[:] = [p for p in saved_milestone_samplers if p not in deleted_all]
                            saved_external_weights[:] = [p for p in saved_external_weights if p not in deleted_all]
                            post_meta = dict(meta_snap)
                            post_meta['remote_samplers'] = list(saved_samplers)
                            post_meta['remote_states'] = list(saved_states)
                            post_meta['remote_milestone_samplers'] = list(saved_milestone_samplers)
                            post_meta['remote_external_weights'] = list(saved_external_weights)
                            write_json_durable(latest_path, post_meta)
                except Exception as exc:
                    print(
                        json.dumps(
                            {'event': 'tinker_async_prune_failed', 'error': f'{type(exc).__name__}: {exc}'},
                            sort_keys=True,
                        ),
                        file=sys.stderr,
                        flush=True,
                    )

            if sync_prune:
                _do_prune_remote()
            else:
                ckpt_pruner.submit_prune(_do_prune_remote)

        while step < int(args.start_step) + int(args.max_steps):
            step += 1
            st0 = time.monotonic()
            step_items = scheduler.next_batch(int(args.tasks_per_step))
            if not step_items:
                exhaust_rec = {
                    'event': 'tinker_rl_max_epochs_exhausted',
                    'step': step - 1,
                    'max_epochs': int(args.max_epochs),
                    'exhausted_buckets': sorted(scheduler.exhausted_buckets()),
                }
                with log_path.open('a', encoding='utf-8') as fh:
                    fh.write(json.dumps(exhaust_rec, sort_keys=True) + '\n')
                write_json_durable(
                    work / 'scheduler-state.json',
                    scheduler.state_dict(step=step - 1, hindsight_bank=hindsight_bank),
                )
                step -= 1
                publish_recovery()
                print(json.dumps(exhaust_rec, sort_keys=True), flush=True)
                break

            all_turns: list[dict[str, Any]] = []
            all_eps: list[dict[str, Any]] = []

            def _do_group(idx_item: tuple[int, tuple[str, dict[str, Any]]]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
                idx, (r_kind, trow) = idx_item
                gid = f's{step:04d}-t{idx:02d}'
                assert proxy is not None
                task_hindsight_hints = (
                    hindsight_bank.hints_for_task(trow, excluded=excluded)
                    if bool(getattr(args, 'hindsight_hints', True))
                    else None
                )
                return run_task_group(
                    trow,
                    group_id=gid,
                    group_size=int(args.group_size),
                    work_dir=work,
                    proxy=proxy,
                    step=step,
                    rubric_kind=r_kind,
                    case_seconds=int(args.case_seconds),
                    max_model_requests=int(args.max_model_requests),
                    temperature=float(args.temperature),
                    top_p=float(args.top_p),
                    seed_base=int(args.seed) * 1000 + step * 100 + idx * 10,
                    max_workers=max(1, min(int(args.group_size), global_episode_limit)),
                    episode_semaphore=global_episode_sem,
                    reward_mode=str(args.reward_mode),
                    max_partial_credit=float(args.max_partial_credit),
                    concise_pass_bonus=float(args.concise_pass_bonus),
                    idiomatic_bonus=float(args.idiomatic_bonus),
                    concise_all_pass=bool(args.concise_all_pass),
                    budget_exhaustion_penalty=float(args.budget_exhaustion_penalty),
                    bloated_pass_penalty=float(getattr(args, 'bloated_pass_penalty', DEFAULT_BLOATED_PASS_PENALTY)),
                    inkling_token_budget=int(args.inkling_token_budget),
                    authoring_char_budget=int(args.authoring_char_budget),
                    native_state_endpoint=effective_native_state_endpoint,
                    kb_consumer_endpoint=args.kb_consumer_endpoint or effective_native_state_endpoint,
                    kb_consumer_model_id=args.kb_consumer_model_id,
                    joint_selfplay_ratio=float(args.joint_selfplay_ratio),
                    evolve_domain=args.evolve_domain,
                    evolve_arena_root=getattr(args, 'evolve_arena_root', None),
                    evolve_domain_dropout=bool(getattr(args, 'evolve_domain_dropout', True)),
                    evolve_image=args.evolve_image,
                    evolve_max_seconds=int(args.evolve_max_seconds),
                    evolve_max_turns=int(getattr(args, 'evolve_max_turns', DEFAULT_EVOLVE_MAX_TURNS)),
                    game_arena_max_turns=int(getattr(args, 'game_arena_max_turns', DEFAULT_GAME_ARENA_MAX_TURNS)),
                    evolve_exclusions=evolve_excl_path,
                    evolve_architect_rounds=int(getattr(args, 'evolve_architect_rounds', 1)),
                    evolve_transfer_task=(
                        _select_evolve_transfer_partner(
                            trow,
                            evolve_extra,
                            seed=int(args.seed) + step * 31 + idx,
                        )
                        if (bool(getattr(args, 'evolve_transfer_pairs', True)) and r_kind == 'evolve_architect')
                        else None
                    ),
                    evolve_weights=getattr(args, 'evolve_weights', None),
                    evolve_compile_site_url=getattr(args, 'evolve_compile_site_url', None),
                    verified_kb_out=(work / 'evolved-kb' / 'verified_admitted_kb.jsonl'),
                    excluded=excluded,
                    hindsight_hints=task_hindsight_hints,
                    hindsight_opsd_retry=bool(getattr(args, 'hindsight_opsd_retry', True)),
                    async_opsd_queue=async_opsd_queue,
                    checkpoint_path=cur_sampler_path,
                    effort_delegation_conditioning=str(getattr(args, 'effort_delegation_conditioning', 'delegation')),
                    collection_steering_ratio=float(getattr(args, 'collection_steering_ratio', 0.75)),
                    game_arena_worker=str(getattr(args, 'game_arena_worker', 'sim')),
                    game_arena_experimental_dir=getattr(args, 'game_arena_experimental_dir', None),
                )

            task_workers, _ = resolve_task_workers(
                len(step_items),
                max_workers=int(args.max_workers),
                group_size=int(args.group_size),
                max_concurrent_episodes=global_episode_limit,
            )
            min_spread_target = (
                max(2, int(args.tasks_per_step) // 2)
                if getattr(args, 'min_spread_groups', None) is None
                else int(args.min_spread_groups)
            )
            max_backfill_total = (
                int(args.tasks_per_step) + 4
                if getattr(args, 'max_backfill_tasks', None) is None
                else max(int(args.tasks_per_step), int(args.max_backfill_tasks))
            )
            grpo_build_kwargs = {
                'joint_supervisor_share': args.joint_supervisor_grad_share,
                'excluded': excluded,
                'max_seq_len': DEFAULT_MAX_SEQ_LEN,
                'score_timed_out_zero': True,
                'loss_fn': str(args.loss_fn),
                'rl_think_weight': float(args.rl_think_weight),
                'tokenizer': tokenizer,
                'merge_prefix_chains': bool(getattr(args, 'merge_prefix_chains', True)),
                'prompt_mean_loss': bool(getattr(args, 'prompt_mean_loss', True)),
                'episode_mean_loss': bool(getattr(args, 'episode_mean_loss', True)),
            }
            prefetched_kl_futs: dict[tuple[tuple[int, ...], int | None], Any] = {}
            prefetched_kl_lock = threading.Lock()

            def _on_group_done(g_turns: list[dict[str, Any]], g_eps: list[dict[str, Any]]) -> None:
                if kl_coef > 0.0 and kl_ref_client is not None:
                    prefetch_reference_kl_for_group_turns(
                        g_turns,
                        g_eps,
                        ref_client=kl_ref_client,
                        kl_coef=kl_coef,
                        prefetched_futures=prefetched_kl_futs,
                        cache_lock=prefetched_kl_lock,
                        build_grpo_kwargs=grpo_build_kwargs,
                        tinker_mod=tinker,
                    )

            backfill_tasks_drawn = 0
            max_attempts = 1 if bool(getattr(args, 'no_retry_empty_step', False)) else 4
            for attempt in range(max_attempts):
                prefetched_kl_futs.clear()
                all_turns, all_eps, backfill_tasks_drawn = collect_step_with_spread_backfill(
                    step_items,
                    scheduler=scheduler,
                    run_group_fn=lambda i, it: _do_group((i, it)),
                    min_spread_groups=min_spread_target,
                    max_total_tasks=max_backfill_total,
                    max_workers=task_workers,
                    on_group_complete=_on_group_done if (kl_coef > 0.0 and kl_ref_client is not None) else None,
                )
                if all_turns or attempt + 1 >= max_attempts:
                    break
                print(json.dumps({
                    'event': 'tinker_empty_step_retry',
                    'step': step,
                    'attempt': attempt + 1,
                    'max_attempts': max_attempts,
                    'sampler_path': cur_sampler_path,
                }, sort_keys=True), flush=True)
                refreshed = _wait_for_tinker_sampler_ready(
                    lambda: _create_sampling_client_managed(
                        cur_sampler_path,
                        reset_session=True,
                        op_name='empty_step_refresh_sampling_client',
                        timeout_s=20.0,
                    ),
                    max_wait_s=1800.0,
                    probe_timeout_s=20.0,
                    initial_backoff_s=15.0,
                    max_backoff_s=120.0,
                )
                if refreshed is None:
                    break
                proxy.set_sampling_client(refreshed, model_label=cur_sampler_path)

            if not all_turns:
                sample_logs = sorted((work / 'groups').glob(f's{step:04d}-*/*.log')) + sorted(
                    (work / 'groups').glob(f's{step:04d}-*/*/*.log')
                )
                preview = sample_logs[0].read_text(encoding='utf-8', errors='replace')[:400] if sample_logs else ''
                raise RuntimeError(f'Zero model turns captured at step {step}; check episode log:\n{preview}')

            # Archive EVERY scored episode (even mid-training!) for LFM3-1.7B SFT/EI & SleepInbox.
            for ep in all_eps:
                sc_obj = ep.get('rubric_score')
                if not isinstance(sc_obj, RubricScore):
                    sc_obj = RubricScore(
                        family=str(ep.get('rubric_kind') or 'natlang_grpo'),
                        reward=float(ep['reward']),
                        passed=bool(ep['passed']),
                        timed_out=bool(ep['timed_out']),
                        components={'reward': float(ep['reward'])},
                    )
                usage_rec = {
                    'model_calls': int(ep.get('model_calls') or len(ep.get('turns') or ())),
                    'inkling_calls': int(ep.get('inkling_calls') or len(ep.get('turns') or ())),
                    'worker_calls': int(ep.get('worker_calls') or 0),
                    'prompt_tokens': int(ep.get('prompt_tokens') or 0),
                    'completion_tokens': int(ep.get('completion_tokens') or 0),
                    'inkling_completion_tokens': int(ep.get('inkling_completion_tokens') or 0),
                    'worker_completion_tokens': int(ep.get('worker_completion_tokens') or 0),
                    'total_tokens': int(ep.get('total_tokens') or 0),
                }
                meta = {
                    'group_id': ep['group_id'],
                    'episode_key': ep.get('episode_key'),
                    'outcome': ep['outcome'],
                    'task_family': ep.get('task_family'),
                    'worker_endpoint_active': bool(ep.get('worker_endpoint_active', False)),
                    'worker_calls_total': int(ep.get('worker_calls_total') or 0),
                    'worker_calls_succeeded': int(ep.get('worker_calls_succeeded') or 0),
                }
                if ep.get('confirmation_result') is not None:
                    meta['confirmation_result'] = ep['confirmation_result']
                if ep.get('counterfactual_details') is not None:
                    meta['counterfactual_details'] = ep['counterfactual_details']
                if ep.get('librarian_action') is not None:
                    meta['librarian_action'] = ep['librarian_action']
                if ep.get('control_tag') is not None:
                    meta['control_tag'] = ep['control_tag']
                    meta['effort_level'] = ep.get('effort_level')
                    meta['delegation_mode'] = ep.get('delegation_mode')
                    meta['collection_steering_stripped'] = bool(ep.get('collection_steering_stripped', False))
                    meta['ask_batch_calls'] = int(ep.get('ask_batch_calls') or 0)
                    meta['spawn_inspector_calls'] = int(ep.get('spawn_inspector_calls') or 0)
                if ep.get('rubric_kind') in ('evolve_swe', 'evolve_architect', 'evolve_game_arena'):
                    meta['evolve_domain'] = ep.get('evolve_domain')
                    meta['evolve_image'] = ep.get('evolve_image')
                    meta['attempt_id'] = ep.get('attempt_id')
                    meta['exact_id_turns'] = int(ep.get('exact_id_turns') or 0)
                    if ep.get('game_arena'):
                        meta['game_arena'] = ep['game_arena']
                    if ep.get('called_procedures'):
                        meta['called_procedures'] = ep['called_procedures']
                    if ep.get('nested_child_calls'):
                        meta['nested_child_calls'] = int(ep['nested_child_calls'])
                    if ep.get('applied_kb_ids'):
                        meta['applied_kb_ids'] = ep['applied_kb_ids']
                    if ep.get('active_weight_adapters'):
                        meta['active_weight_adapters'] = ep['active_weight_adapters']
                    if ep.get('active_soft_states'):
                        meta['active_soft_states'] = ep['active_soft_states']
                    if ep.get('rubric_kind') == 'evolve_architect':
                        meta['initial_passed'] = bool(ep.get('initial_passed'))
                        meta['architect_intervened'] = bool(ep.get('architect_intervened'))
                        meta['architect_admitted'] = bool(ep.get('architect_admitted'))
                        meta['changed_files'] = list(ep.get('changed_files') or ())
                        meta['sanity_regressed'] = bool(ep.get('sanity_regressed'))
                    if ep.get('transfer_task_id'):
                        meta['transfer_task_id'] = ep['transfer_task_id']
                        meta['transfer_passed'] = ep.get('transfer_passed')
                    if ep.get('verifier_summary'):
                        meta['verifier_summary'] = ep['verifier_summary']
                    if ep.get('milestones'):
                        meta['milestones'] = ep['milestones']
                    if ep.get('workspace_diff'):
                        meta['workspace_diff'] = ep['workspace_diff']
                recorder.record_episode(
                    task_id=ep['task_id'],
                    turns=ep['turns'],
                    score=sc_obj,
                    step=step,
                    checkpoint_path=cur_sampler_path,
                    source_groups=ep.get('source_groups'),
                    metadata=meta,
                    usage=usage_rec,
                    idiomatic_signals=ep.get('idiomatic_signals'),
                )

            step_twins_list = collect_evolve_opsd_twins(
                all_eps,
                excluded=excluded,
                step=step,
                checkpoint_path=cur_sampler_path,
            )
            async_retries_passed = 0
            if async_opsd_queue is not None:
                async_twins, async_retries_passed = async_opsd_queue.drain_twins()
                if async_twins:
                    step_twins_list.extend(async_twins)
            step_evolve_twins = len(step_twins_list)
            if step_twins_list:
                evolve_opsd_twins_path.parent.mkdir(parents=True, exist_ok=True)
                with evolve_opsd_twins_path.open('a', encoding='utf-8', newline='\n') as fh:
                    for tw in step_twins_list:
                        fh.write(json.dumps(tw, ensure_ascii=False) + '\n')
            evolve_opsd_twins_total += step_evolve_twins

            opsd_ce_datums: list[Any] = []
            opsd_ce_stats: dict[str, Any] = {'datums_built': 0}
            if bool(getattr(args, 'train_opsd_twins', True)) and step_twins_list:
                opsd_ce_datums, opsd_ce_stats = build_opsd_twin_ce_datums(
                    step_twins_list,
                    renderer=renderer,
                    tokenizer=tokenizer,
                    excluded=excluded,
                    max_datums=int(getattr(args, 'opsd_max_datums_per_step', DEFAULT_OPSD_MAX_DATUMS_PER_STEP)),
                    action_weight=float(getattr(args, 'opsd_action_weight', DEFAULT_OPSD_ACTION_WEIGHT)),
                    max_episode_turns=int(getattr(args, 'opsd_max_episode_turns', DEFAULT_OPSD_MAX_EPISODE_TURNS)),
                    max_seq_len=DEFAULT_MAX_SEQ_LEN,
                    tinker_mod=tinker,
                )

            # Update Curriculum v2 frontiers/visit decay, weakness replay tracker, and hindsight hint bank
            # using strictly unassisted student episodes (excluding privileged-hindsight OPSD retry passes).
            student_eps = [e for e in all_eps if not bool(e.get('hindsight_privileged_retry'))]
            outcome_sched_summary = scheduler.record_step_outcomes(student_eps, step=step)
            hindsight_added = (
                hindsight_bank.record_episodes(student_eps, excluded=excluded, step=step)
                if bool(getattr(args, 'hindsight_hints', True))
                else 0
            )

            datums, stats = build_grpo_datums(
                all_turns,
                joint_supervisor_share=args.joint_supervisor_grad_share,
                excluded=excluded,
                max_seq_len=DEFAULT_MAX_SEQ_LEN,
                score_timed_out_zero=True,
                loss_fn=str(args.loss_fn),
                rl_think_weight=float(args.rl_think_weight),
                tokenizer=tokenizer,
                merge_prefix_chains=bool(getattr(args, 'merge_prefix_chains', True)),
                prompt_mean_loss=bool(getattr(args, 'prompt_mean_loss', True)),
                episode_mean_loss=bool(getattr(args, 'episode_mean_loss', True)),
                tinker_mod=tinker,
            )

            kl_stats: dict[str, Any] = {'kl_coef': kl_coef, 'kl_tokens_scored': 0, 'mean_kl_to_ref': 0.0}
            if datums and kl_coef > 0.0 and kl_ref_client is not None:
                with prefetched_kl_lock:
                    step_prefetched = dict(prefetched_kl_futs)
                    prefetched_kl_futs.clear()
                kl_stats, kl_ref_client = apply_reference_kl_with_recovery(
                    datums,
                    ref_client=kl_ref_client,
                    kl_coef=kl_coef,
                    timeout_s=min(90.0, train_timeout_s),
                    recover_client_fn=lambda: _retry_tinker_op(
                        lambda: _create_kl_ref_client_managed(
                            kl_ref_sampler_path,
                            reset_session=True,
                            op_name='recover_kl_ref_sampling_client',
                            timeout_s=min(120.0, train_timeout_s),
                        ),
                        timeout_s=min(120.0, train_timeout_s),
                        op_name='recover_kl_ref_sampling_client',
                    ),
                    prefetched_futures=step_prefetched,
                    tinker_mod=tinker,
                )

            fb_metrics: dict[str, Any] = {}
            updated = False
            if datums or opsd_ce_datums:
                chunks = _chunk_datums_for_fb(
                    datums,
                    max_datums=int(getattr(args, 'fb_chunk_datums', 24)),
                    max_tokens=int(getattr(args, 'fb_chunk_tokens', 200000)),
                )
                aux_ce_chunks = _chunk_datums_for_fb(
                    opsd_ce_datums,
                    max_datums=int(getattr(args, 'fb_chunk_datums', 24)),
                    max_tokens=int(getattr(args, 'fb_chunk_tokens', 200000)),
                )
                # Training-client recovery MUST work on EVERY step (not only 1 step in 5):
                # - If cur_state_path matches pre-step weights, rebuild from cur_state_path.
                # - On step 1 of a fresh run (no prior updates and no resume_state), rebuild the fresh LoRA client.
                # - Otherwise (e.g. --save-state-every 0 with an older state), still recover from cur_state_path.
                _state_to_recover = str(cur_state_path) if cur_state_path else None
                _is_fresh_initial = (_state_to_recover is None and last_updated_step == int(args.start_step))
                recover_tc_fn: Callable[[], tuple[Any, Any]] | None = None
                if _state_to_recover is not None or _is_fresh_initial:
                    def _recover_tc(
                        _recover_path: str | None = _state_to_recover,
                    ) -> tuple[Any, Any]:
                        nonlocal sc
                        close_tinker_client(sc)
                        sc = None
                        if _recover_path is not None:
                            fresh_sc, fresh_tc = _create_training_client_with_clean_retry(
                                tinker.ServiceClient,
                                lambda client: client.create_training_client_from_state_with_optimizer(_recover_path),
                                timeout_s=train_timeout_s,
                                op_name='recover_training_client_from_state',
                                max_attempts=6,
                                backoff_s=20.0,
                            )
                        else:
                            fresh_sc, fresh_tc = _create_training_client_with_clean_retry(
                                tinker.ServiceClient,
                                lambda client: client.create_lora_training_client(
                                    base_model=args.base_model,
                                    rank=int(args.lora_rank),
                                    seed=int(args.seed),
                                    train_attn=True,
                                    train_mlp=True,
                                    train_unembed=True,
                                    user_metadata={'project': 'natlang', 'mode': 'online_grpo', 'commit': _git_commit()},
                                ),
                                timeout_s=train_timeout_s,
                                op_name='recover_fresh_lora_training_client',
                                max_attempts=6,
                                backoff_s=20.0,
                            )
                        sc = fresh_sc
                        return fresh_sc, fresh_tc

                    recover_tc_fn = _recover_tc

                step_lr = compute_scheduled_lr(
                    float(args.lr),
                    step_idx=max(0, step - int(args.start_step) - 1),
                    total_steps=max(1, int(args.max_steps)),
                    schedule=str(getattr(args, 'lr_schedule', 'constant')),
                    min_ratio=float(getattr(args, 'lr_min_ratio', 0.25)),
                )
                tc, recovered_sc, fb_metrics = _execute_tinker_fb_and_optim(
                    tc,
                    chunks,
                    loss_fn=str(args.loss_fn),
                    adam_params=tinker.AdamParams(
                        learning_rate=step_lr,
                        weight_decay=float(getattr(args, 'weight_decay', DEFAULT_WEIGHT_DECAY)),
                        grad_clip_norm=float(args.grad_clip_norm),
                    ),
                    step=step,
                    aux_ce_chunks=aux_ce_chunks,
                    timeout_s=train_timeout_s,
                    recover_tc_fn=recover_tc_fn,
                )
                if recovered_sc is not None:
                    sc = recovered_sc
                updated = True
                last_updated_step = step
                last_updated_sched_state = scheduler.state_dict(step=step, hindsight_bank=hindsight_bank)

                # Refresh on-policy sampler weights. Prune only after publishing the recovery pointer.
                # Retain milestone samplers (at save_state_every steps) on the slower state retention cadence
                # so held-out champion evaluations never lose their sampler weights mid-run.
                is_state_milestone = should_save_state_at_step(
                    step,
                    save_state_every=int(args.save_state_every),
                    start_step=int(args.start_step),
                    max_steps=int(args.max_steps),
                    last_state_step=last_state_step,
                )
                cur_sampler_path = _retry_tinker_op(
                    lambda: tc.save_weights_for_sampler(f'rl-step-{step:06d}'),
                    timeout_s=train_timeout_s,
                    op_name=f'save_weights_for_sampler_step{step}',
                ).path
                with ckpt_pruner.lock:
                    if is_state_milestone:
                        saved_milestone_samplers.append(cur_sampler_path)
                    else:
                        saved_samplers.append(cur_sampler_path)

                new_client = _retry_tinker_op(
                    lambda: _create_sampling_client_managed(
                        cur_sampler_path,
                        reset_session=False,
                        op_name=f'create_sampling_client_step{step}',
                        timeout_s=min(120.0, train_timeout_s),
                    ),
                    timeout_s=min(120.0, train_timeout_s),
                    op_name=f'create_sampling_client_step{step}',
                )
                proxy.set_sampling_client(new_client, model_label=cur_sampler_path)

                # Save optimizer/training state strictly on save_state_every cadence (or final step).
                if is_state_milestone:
                    cur_state_path = _retry_tinker_op(
                        lambda: tc.save_state(f'rl-state-{step:06d}'),
                        timeout_s=train_timeout_s,
                        op_name=f'save_state_step{step}',
                    ).path
                    last_state_step = step
                    with ckpt_pruner.lock:
                        saved_states.append(cur_state_path)
                    if bool(getattr(args, 'save_external_milestones', True)) and hasattr(tc, 'save_weights_external'):
                        try:
                            cur_external_path = _retry_tinker_op(
                                lambda: tc.save_weights_external(f'rl-external-{step:06d}'),
                                timeout_s=train_timeout_s,
                                op_name=f'save_weights_external_step{step}',
                                max_attempts=2,
                            ).path
                            with ckpt_pruner.lock:
                                saved_external_weights.append(cur_external_path)
                        except Exception:
                            pass
                    write_json_durable(work / f'scheduler-state-{step:06d}.json', last_updated_sched_state)
                    _rotate_scheduler_state_files(work, keep=3)

            pass_cnt = sum(1 for e in student_eps if e['passed'])
            to_cnt = sum(1 for e in student_eps if e['timed_out'])
            rubric_counts = Counter(str(e.get('rubric_kind') or 'natlang_grpo') for e in student_eps)
            rubric_passes = Counter(str(e.get('rubric_kind') or 'natlang_grpo') for e in student_eps if e['passed'])
            from natlang_neuralese.rl.frontier_sampler import resolve_domain_and_family as _canon_dom_fam
            domain_counts = Counter(_canon_dom_fam(e)[0] for e in student_eps)
            domain_passes = Counter(_canon_dom_fam(e)[0] for e in student_eps if e['passed'])
            n_eps = max(1, len(student_eps))
            rec = {
                'event': 'tinker_online_grpo_step',
                'step': step,
                'updated': updated,
                'loss_fn': args.loss_fn,
                'prompt_mean_loss': bool(getattr(args, 'prompt_mean_loss', True)),
                'episode_mean_loss': bool(getattr(args, 'episode_mean_loss', True)),
                'episode_mean_max_scale_applied': float(stats.get('episode_mean_max_scale_applied', 1.0)),
                'rl_think_weight': float(args.rl_think_weight),
                'retired_saturated_total': scheduler.retired_saturated_count(),
                'newly_retired_tasks': list(outcome_sched_summary.get('newly_retired_tasks') or []),
                'episodes': len(all_eps),
                'passed': pass_cnt,
                'pass_rate': round(pass_cnt / n_eps, 4),
                'timed_out': to_cnt,
                'rubric_counts': dict(sorted(rubric_counts.items())),
                'rubric_pass_rates': {
                    k: round(rubric_passes[k] / float(cnt), 4) for k, cnt in sorted(rubric_counts.items())
                },
                'domain_counts': dict(sorted(domain_counts.items())),
                'domain_pass_rates': {
                    k: round(domain_passes[k] / float(cnt), 4) for k, cnt in sorted(domain_counts.items())
                },
                'mean_reward': round(sum(float(e['reward']) for e in all_eps) / n_eps, 4),
                'mean_concise_bonus': round(sum(float(e.get('concise_pass_bonus') or 0.0) for e in all_eps) / n_eps, 5),
                'mean_idiomatic_bonus': round(sum(float(e.get('idiomatic_bonus') or 0.0) for e in all_eps) / n_eps, 5),
                'mean_exoskeleton_leverage_bonus': round(
                    sum(float(e.get('exoskeleton_leverage_bonus') or 0.0) for e in all_eps) / n_eps, 5
                ),
                'mean_budget_exhaustion_penalty': round(
                    sum(float(e.get('budget_exhaustion_penalty') or 0.0) for e in all_eps) / n_eps, 5
                ),
                'mean_bloated_pass_penalty': round(
                    sum(float(e.get('bloated_pass_penalty') or 0.0) for e in all_eps) / n_eps, 5
                ),
                'lr': compute_scheduled_lr(
                    float(args.lr),
                    step_idx=max(0, step - int(args.start_step) - 1),
                    total_steps=max(1, int(args.max_steps)),
                    schedule=str(getattr(args, 'lr_schedule', 'constant')),
                    min_ratio=float(getattr(args, 'lr_min_ratio', 0.25)),
                ),
                'effective_rubric_mix': scheduler.effective_mix(),
                'worker_fallback_count': proxy.consume_worker_fallback_count(),
                'reanchor_failed_count': (
                    proxy.consume_reanchor_failed_count() + int(stats.get('reanchor_failed_count', 0))
                ),
                'hindsight_opsd_retries_passed': (
                    sum(1 for e in all_eps if bool(e.get('hindsight_privileged_retry')) and bool(e.get('passed')))
                    + int(async_retries_passed)
                ),
                **(
                    {'hindsight_opsd_queue_stats': async_opsd_queue.stats_snapshot()}
                    if async_opsd_queue is not None
                    else {}
                ),
                'mean_calls': round(sum(int(e.get('model_calls') or 0) for e in all_eps) / n_eps, 2),
                'mean_completion_tokens': round(sum(int(e.get('completion_tokens') or 0) for e in all_eps) / n_eps, 1),
                'worker_calls': sum(int(e.get('worker_calls') or 0) for e in all_eps),
                'turns_trained': len(datums),
                'kl_stats': kl_stats,
                'opsd_ce_datums_trained': len(opsd_ce_datums),
                'opsd_ce_stats': opsd_ce_stats,
                'hindsight_hints_added': int(hindsight_added),
                'hindsight_hints_bank_size': int(hindsight_bank.total_hints()),
                'weakness_replay_draws_total': int(scheduler.weakness_replay_draws),
                'weak_families_count': len(outcome_sched_summary.get('weak_families') or {}),
                'curriculum_breadth_draws_total': int(scheduler.curriculum_breadth_draws),
                'backfill_tasks_drawn': int(backfill_tasks_drawn),
                'groups_with_spread': stats.get('groups_with_spread', 0),
                'recorded_total': recorder.written,
                'evolve_opsd_twins_step': step_evolve_twins,
                'evolve_opsd_twins_total': evolve_opsd_twins_total,
                'sampler_path': cur_sampler_path,
                'state_path': cur_state_path,
                'external_path': cur_external_path,
                'step_s': round(time.monotonic() - st0, 1),
                'metrics': fb_metrics,
            }
            with log_path.open('a', encoding='utf-8') as fh:
                fh.write(json.dumps(rec, sort_keys=True) + '\n')
            write_json_durable(
                work / 'scheduler-state.json',
                scheduler.state_dict(step=step, hindsight_bank=hindsight_bank),
            )
            _prune_old_group_dirs(work, current_step=step, keep_steps=2)
            _rotate_and_gzip_jsonl_if_needed(work / 'recorded-rollouts.jsonl')
            _rotate_and_gzip_jsonl_if_needed(evolve_opsd_twins_path)
            publish_recovery()
            print(json.dumps(rec, sort_keys=True), flush=True)

        if int(args.save_state_every) > 0 and last_updated_step > last_state_step:
            cur_state_path = _retry_tinker_op(
                lambda: tc.save_state(f'rl-state-{last_updated_step:06d}'),
                timeout_s=train_timeout_s,
                op_name=f'final_save_state_step{last_updated_step}',
            ).path
            last_state_step = last_updated_step
            with ckpt_pruner.lock:
                saved_states.append(cur_state_path)
            if last_updated_sched_state is not None:
                write_json_durable(work / f'scheduler-state-{last_updated_step:06d}.json', last_updated_sched_state)
                _rotate_scheduler_state_files(work, keep=3)
            publish_recovery(sync_prune=True)
    finally:
        if 'async_opsd_queue' in locals() and async_opsd_queue is not None:
            final_async_twins, _ = async_opsd_queue.shutdown(wait=True)
            if final_async_twins:
                evolve_opsd_twins_path.parent.mkdir(parents=True, exist_ok=True)
                with evolve_opsd_twins_path.open('a', encoding='utf-8', newline='\n') as fh:
                    for tw in final_async_twins:
                        fh.write(json.dumps(tw, ensure_ascii=False) + '\n')
                evolve_opsd_twins_total += len(final_async_twins)
        if 'ckpt_pruner' in locals():
            ckpt_pruner.wait()
        if proxy is not None:
            proxy.stop()
        if local_native_server is not None:
            local_native_server.stop()
        close_tinker_client(kl_ref_sc)
        close_tinker_client(sampler_sc)
        close_tinker_client(sc)
        close_tinker_client(rc)
        if installed_sigterm:
            signal.signal(signal.SIGTERM, prev_sigterm)

    summary = {
        'event': 'tinker_online_grpo_done',
        'steps': step,
        'rubric_mix': scheduler.active_mix,
        'recorded_episodes': recorder.written,
        'evolve_opsd_twins': evolve_opsd_twins_total,
        'sampler_path': cur_sampler_path,
        'state_path': cur_state_path,
        'state_step': last_state_step,
        'elapsed_s': round(time.monotonic() - t0, 1),
    }
    print(json.dumps(summary, sort_keys=True), flush=True)
    return summary


if __name__ == '__main__':
    main()
