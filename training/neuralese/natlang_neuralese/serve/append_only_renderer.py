"""Tier-1 incremental append-only token rendering with prompt-injection isolation.

Keeps existing LFM3 / Inkling / ChatML chat tokens (zero new untrained special tokens) while
enforcing two serving invariants across multi-turn agent loops:

1. **Strict append-only prefix extension (KV cache preservation):**
   Per-session state (keyed by ``session_id`` / ``invocation_id`` / ``X-NatLang-Session-ID`` /
   ``X-ACP-Agent-Session-ID``) remembers the exact message digests and rendered token IDs from
   turn ``t``. On turn ``t+1``, whenever the first ``k`` messages (and tool/template settings)
   match turn ``t`` verbatim, ONLY the newly added delta messages are tokenized and appended to
   the cached prefix, guaranteeing ``prompt_ids(t+1)[:len(prompt_ids(t))] == prompt_ids(t)``
   (zero prefix breaks, maximal radix/KV cache reuse).

2. **Prompt-injection isolation (control-token boundary integrity):**
   Untrusted ``user`` and ``tool`` message content is encoded strictly as plain text with
   ``add_special_tokens=False`` / ``split_special_tokens=True`` / ``allowed_special=set()``
   (and literal control tokens are neutralized on template-fallback paths), so tool outputs
   containing literal ``<|im_end|>``, ``<|endoftext|>``, ``<|return|>``, ``</tool_call>``, etc.
   can never forge turn boundaries or inject special control token IDs.
"""
from __future__ import annotations

import inspect
import json
import re
import secrets
import threading
from collections import OrderedDict
from dataclasses import dataclass
from typing import Any, Callable, Mapping, Sequence

from ..common.hashing import canonical_json_sha256_hex

SESSION_ID_HEADERS: tuple[str, ...] = (
    "X-NatLang-Session-ID",
    "X-ACP-Agent-Session-ID",
    "X-Session-ID",
)

UNTRUSTED_ROLES: frozenset[str] = frozenset({"user", "tool"})

# Known control/turn-boundary/tool-framing token strings across LFM3, LFM2, Inkling/Harmony,
# Qwen, Llama, and Gemma chat templates. Tokenizer-declared special tokens are merged on top.
DEFAULT_CONTROL_TOKENS: tuple[str, ...] = (
    "<|im_start|>",
    "<|im_end|>",
    "<|endoftext|>",
    "<|startoftext|>",
    "<|return|>",
    "<|end|>",
    "<|start|>",
    "<|message|>",
    "<|channel|>",
    "<|call|>",
    "<|constrain|>",
    "<|content_invoke_tool_json|>",
    "<|thought|>",
    "<|end_thought|>",
    "<|tool_call_start|>",
    "<|tool_call_end|>",
    "<|tool_response_start|>",
    "<|tool_response_end|>",
    "<|eot_id|>",
    "<|start_header_id|>",
    "<|end_header_id|>",
    "<|begin_of_text|>",
    "<|end_of_text|>",
    "<|eom_id|>",
    "<|python_tag|>",
    "<tool_call>",
    "</tool_call>",
    "<tool_response>",
    "</tool_response>",
    "<start_of_turn>",
    "<end_of_turn>",
    "<s>",
    "</s>",
    "<bos>",
    "<eos>",
)

_PATTERN_CACHE_LOCK = threading.Lock()
_PATTERN_CACHE: dict[tuple[str, ...], re.Pattern[str]] = {}
_ZERO_WIDTH_SPACE = "\u200b"


def extract_session_id(
    headers: Mapping[str, Any] | None = None,
    body: Mapping[str, Any] | None = None,
) -> str | None:
    """Extract a caller session identifier from HTTP headers or request body.

    Lookup order:
      1. Headers (case-insensitive): ``X-NatLang-Session-ID``, ``X-ACP-Agent-Session-ID``, ``X-Session-ID``
      2. Body fields: ``session_id``, ``x_natlang_session_id``, ``invocation_id``, ``x_natlang_invocation_id``
    """
    if headers is not None:
        # Support both dict-like mappings and http.client.HTTPMessage (case-insensitive `.get()`).
        lower_map: dict[str, Any] | None = None
        for header_name in SESSION_ID_HEADERS:
            raw = None
            getter = getattr(headers, "get", None)
            if callable(getter):
                raw = getter(header_name)
                if raw is None:
                    raw = getter(header_name.lower())
            if raw is None:
                if lower_map is None:
                    try:
                        lower_map = {str(k).lower(): v for k, v in headers.items()}
                    except Exception:
                        lower_map = {}
                raw = lower_map.get(header_name.lower())
            if isinstance(raw, str) and raw.strip():
                return raw.strip()
    if isinstance(body, Mapping):
        for key in ("session_id", "x_natlang_session_id", "invocation_id", "x_natlang_invocation_id"):
            raw = body.get(key)
            if isinstance(raw, str) and raw.strip():
                return raw.strip()
    return None


def collect_control_tokens(
    tokenizer: Any = None,
    extra_tokens: Sequence[str] = (),
) -> tuple[str, ...]:
    """Return deduplicated control-token strings (longest first) for ``tokenizer`` + defaults."""
    tokens: set[str] = set(DEFAULT_CONTROL_TOKENS)
    for tok in extra_tokens:
        if isinstance(tok, str) and tok:
            tokens.add(tok)
    if tokenizer is not None:
        for tok in getattr(tokenizer, "all_special_tokens", None) or ():
            if isinstance(tok, str) and tok:
                tokens.add(tok)
        added = getattr(tokenizer, "added_tokens_decoder", None)
        if isinstance(added, Mapping):
            for added_tok in added.values():
                content = getattr(added_tok, "content", None)
                if not isinstance(content, str):
                    content = str(added_tok)
                if content and getattr(added_tok, "special", True):
                    tokens.add(content)
        special_set = getattr(tokenizer, "special_tokens_set", None)
        if special_set:
            for tok in special_set:
                if isinstance(tok, str) and tok:
                    tokens.add(tok)
        special_map = getattr(tokenizer, "special_tokens", None)
        if isinstance(special_map, Mapping):
            for tok in special_map.keys():
                if isinstance(tok, str) and tok:
                    tokens.add(tok)
    return tuple(sorted((t for t in tokens if t), key=lambda s: (-len(s), s)))


def _control_pattern(tokens: tuple[str, ...]) -> re.Pattern[str] | None:
    if not tokens:
        return None
    with _PATTERN_CACHE_LOCK:
        pat = _PATTERN_CACHE.get(tokens)
        if pat is None:
            pat = re.compile("|".join(re.escape(t) for t in tokens))
            _PATTERN_CACHE[tokens] = pat
        return pat


def special_token_ids(tokenizer: Any, *, extra_tokens: Sequence[str] = ()) -> frozenset[int]:
    """Collect all special / control token IDs recognized by ``tokenizer``."""
    if tokenizer is None:
        return frozenset()
    ids: set[int] = set()
    unk_id = getattr(tokenizer, "unk_token_id", None)
    for raw_id in getattr(tokenizer, "all_special_ids", None) or ():
        if isinstance(raw_id, int) and raw_id >= 0:
            ids.add(raw_id)
    added = getattr(tokenizer, "added_tokens_decoder", None)
    if isinstance(added, Mapping):
        for tid, added_tok in added.items():
            if isinstance(tid, int) and tid >= 0 and getattr(added_tok, "special", True):
                ids.add(tid)
    special_map = getattr(tokenizer, "special_tokens", None)
    if isinstance(special_map, Mapping):
        for tid in special_map.values():
            if isinstance(tid, int) and tid >= 0:
                ids.add(tid)
    encode_single = getattr(tokenizer, "encode_single_token", None)
    special_set = getattr(tokenizer, "special_tokens_set", None)
    if callable(encode_single) and special_set:
        for tok in special_set:
            try:
                tid = encode_single(tok)
                if isinstance(tid, int) and tid >= 0:
                    ids.add(tid)
            except Exception:
                pass
    convert = getattr(tokenizer, "convert_tokens_to_ids", None)
    if callable(convert):
        for tok in collect_control_tokens(tokenizer, extra_tokens=extra_tokens):
            try:
                tid = convert(tok)
            except Exception:
                continue
            if isinstance(tid, int) and tid >= 0 and (unk_id is None or tid != unk_id):
                ids.add(tid)
    return frozenset(ids)


def _neutralize_token_literal(token: str) -> str:
    if token.startswith("</"):
        return "</" + _ZERO_WIDTH_SPACE + token[2:]
    if token.startswith("<"):
        return "<" + _ZERO_WIDTH_SPACE + token[1:]
    if len(token) >= 2:
        return token[0] + _ZERO_WIDTH_SPACE + token[1:]
    return _ZERO_WIDTH_SPACE + token


def count_untrusted_control_tokens(
    text: str,
    *,
    tokenizer: Any = None,
    extra_tokens: Sequence[str] = (),
) -> int:
    """Count literal occurrences of model control tokens inside ``text``."""
    if not text:
        return 0
    pat = _control_pattern(collect_control_tokens(tokenizer, extra_tokens=extra_tokens))
    if pat is None:
        return 0
    return sum(1 for _ in pat.finditer(text))


def sanitize_untrusted_control_tokens(
    text: str,
    *,
    tokenizer: Any = None,
    extra_tokens: Sequence[str] = (),
    return_count: bool = False,
) -> str | tuple[str, int]:
    """Neutralize literal model control tokens in untrusted text so templates cannot forge turns.

    Inserts a zero-width space inside each matched control-token delimiter (e.g. ``<|im_end|>``
    becomes ``<\\u200b|im_end|>``, ``</tool_call>`` becomes ``</\\u200btool_call>``). The text
    remains readable to the model while matching zero special/control tokens in BPE or chat
    templates.
    """
    if not text:
        return ("", 0) if return_count else ""
    pat = _control_pattern(collect_control_tokens(tokenizer, extra_tokens=extra_tokens))
    if pat is None:
        return (text, 0) if return_count else text
    sanitized, count = pat.subn(lambda m: _neutralize_token_literal(m.group(0)), text)
    if return_count:
        return sanitized, count
    return sanitized


def sanitize_messages_for_template(
    messages: Sequence[Mapping[str, Any]],
    *,
    tokenizer: Any = None,
    extra_tokens: Sequence[str] = (),
    untrusted_roles: frozenset[str] = UNTRUSTED_ROLES,
) -> tuple[list[dict[str, Any]], int]:
    """Return a copy of ``messages`` with untrusted ``user``/``tool`` content neutralized.

    Returns ``(sanitized_messages, sanitized_injection_count)``. System and assistant messages
    are preserved verbatim.
    """
    out: list[dict[str, Any]] = []
    total_count = 0
    for msg in messages:
        copied = dict(msg)
        role = str(copied.get("role") or "").lower()
        if role in untrusted_roles:
            content = copied.get("content")
            if isinstance(content, str):
                cleaned, cnt = sanitize_untrusted_control_tokens(
                    content,
                    tokenizer=tokenizer,
                    extra_tokens=extra_tokens,
                    return_count=True,
                )
                copied["content"] = cleaned
                total_count += cnt
            elif isinstance(content, list):
                new_parts = []
                for part in content:
                    if isinstance(part, Mapping) and part.get("type") == "text" and isinstance(part.get("text"), str):
                        cleaned, cnt = sanitize_untrusted_control_tokens(
                            part["text"],
                            tokenizer=tokenizer,
                            extra_tokens=extra_tokens,
                            return_count=True,
                        )
                        new_part = dict(part)
                        new_part["text"] = cleaned
                        new_parts.append(new_part)
                        total_count += cnt
                    else:
                        new_parts.append(part)
                copied["content"] = new_parts
        out.append(copied)
    return out, total_count


def _encode_tiktoken_plain(tokenizer: Any, text: str) -> list[int] | None:
    encode = getattr(tokenizer, "encode", None)
    if not callable(encode):
        return None
    has_tiktoken_sig = hasattr(tokenizer, "special_tokens_set")
    if not has_tiktoken_sig:
        try:
            params = inspect.signature(encode).parameters
            has_tiktoken_sig = "allowed_special" in params
        except (TypeError, ValueError):
            has_tiktoken_sig = False
    if not has_tiktoken_sig:
        return None
    try:
        return [int(t) for t in encode(text, allowed_special=set(), disallowed_special=())]
    except TypeError:
        try:
            return [int(t) for t in encode(text, allowed_special=set())]
        except TypeError:
            return None


def _encode_hf_plain(tokenizer: Any, text: str) -> list[int]:
    if callable(tokenizer):
        try:
            from .segment_tokens import tokenize_ids

            return [int(t) for t in tokenize_ids(tokenizer, text, split_special_tokens=True)]
        except TypeError:
            try:
                res = tokenizer(text, add_special_tokens=False)
                if isinstance(res, Mapping) and "input_ids" in res:
                    return [int(t) for t in res["input_ids"]]
            except TypeError:
                pass
    encode = getattr(tokenizer, "encode", None)
    if callable(encode):
        try:
            return [int(t) for t in encode(text, add_special_tokens=False, split_special_tokens=True)]
        except TypeError:
            try:
                return [int(t) for t in encode(text, add_special_tokens=False)]
            except TypeError:
                return [int(t) for t in encode(text)]
    raise TypeError(f"Unsupported tokenizer object {type(tokenizer).__name__}: expected callable or .encode()")


def _encode_template_structure(tokenizer: Any, text: str) -> list[int]:
    """Encode trusted chat-template framing text (allowing special/control tokens)."""
    if not text:
        return []
    encode = getattr(tokenizer, "encode", None)
    if callable(encode) and hasattr(tokenizer, "special_tokens_set"):
        try:
            return [int(t) for t in encode(text, allowed_special="all")]
        except TypeError:
            pass
    if callable(tokenizer):
        try:
            from .segment_tokens import tokenize_ids

            return [int(t) for t in tokenize_ids(tokenizer, text, split_special_tokens=False)]
        except TypeError:
            try:
                res = tokenizer(text, add_special_tokens=False)
                if isinstance(res, Mapping) and "input_ids" in res:
                    return [int(t) for t in res["input_ids"]]
            except TypeError:
                pass
    if callable(encode):
        try:
            return [int(t) for t in encode(text, add_special_tokens=False)]
        except TypeError:
            return [int(t) for t in encode(text)]
    raise TypeError(f"Unsupported tokenizer object {type(tokenizer).__name__}: expected callable or .encode()")


def encode_plain_text_no_special(
    tokenizer: Any,
    text: str,
    *,
    extra_tokens: Sequence[str] = (),
) -> list[int]:
    """Encode ``text`` strictly as plain text, guaranteeing ZERO special control token IDs.

    Uses ``allowed_special=set()`` for tiktoken-style tokenizers and ``add_special_tokens=False,
    split_special_tokens=True`` for HuggingFace tokenizers, with a post-check against
    ``special_token_ids(tokenizer)`` so even slow or custom tokenizers can never turn literal
    ``<|im_end|>``, ``<|endoftext|>``, ``<|return|>``, etc. into special control token IDs.
    """
    if not text:
        return []
    ids = _encode_tiktoken_plain(tokenizer, text)
    if ids is None:
        ids = _encode_hf_plain(tokenizer, text)
    forbidden = special_token_ids(tokenizer, extra_tokens=extra_tokens)
    if not forbidden or not any(tid in forbidden for tid in ids):
        return ids
    # Fallback for slow/mock tokenizers that ignored split_special_tokens=True: neutralize
    # control token literals and re-encode; if any token still collides, encode char-by-char.
    neutralized = sanitize_untrusted_control_tokens(text, tokenizer=tokenizer, extra_tokens=extra_tokens)
    retry = _encode_tiktoken_plain(tokenizer, neutralized)
    if retry is None:
        retry = _encode_hf_plain(tokenizer, neutralized)
    if not any(tid in forbidden for tid in retry):
        return retry
    safe_ids: list[int] = []
    for ch in neutralized:
        ch_ids = _encode_tiktoken_plain(tokenizer, ch)
        if ch_ids is None:
            ch_ids = _encode_hf_plain(tokenizer, ch)
        safe_ids.extend(tid for tid in ch_ids if tid not in forbidden)
    return safe_ids


def _content_to_text(content: Any) -> str:
    if content is None:
        return ""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, str):
                parts.append(item)
            elif isinstance(item, Mapping) and item.get("type") == "text":
                parts.append(str(item.get("text") or ""))
            else:
                parts.append(json.dumps(item, ensure_ascii=False, sort_keys=True))
        return "".join(parts)
    return str(content)


def _format_assistant_tool_calls_xml(tool_calls: Sequence[Mapping[str, Any]]) -> str:
    chunks: list[str] = []
    for call in tool_calls:
        fn = call.get("function", call) if isinstance(call, Mapping) else {}
        name = str(fn.get("name") or "")
        raw_args = fn.get("arguments")
        if isinstance(raw_args, str):
            try:
                args_obj = json.loads(raw_args) if raw_args.strip() else {}
            except Exception:
                args_obj = {"raw": raw_args}
        elif isinstance(raw_args, Mapping):
            args_obj = dict(raw_args)
        else:
            args_obj = {}
        lines = [f"<tool_call>\n<function={name}>"]
        for key, val in args_obj.items():
            val_str = val if isinstance(val, str) else json.dumps(val, ensure_ascii=False)
            lines.append(f"<parameter={key}>\n{val_str}\n</parameter>")
        lines.append("</function>\n</tool_call>")
        chunks.append("\n".join(lines))
    return "\n".join(chunks)


def _message_digest(message: Mapping[str, Any]) -> str:
    normalized = dict(message)
    if str(normalized.get("role") or "").lower() == "assistant":
        # Clients like `ts-host/src/model/chat-completion.ts` mirror `reasoning_content` onto `reasoning`
        # (and vice versa) when sending assistant history back on turn t+1. Fold identical reasoning
        # aliases into one canonical key so TITO assistant-reply digests match verbatim across turns.
        aliases = [
            v for v in (
                normalized.get("reasoning_content"),
                normalized.get("reasoning"),
                normalized.get("thinking"),
            )
            if isinstance(v, str) and v
        ]
        if aliases and len(set(aliases)) == 1:
            normalized.pop("reasoning", None)
            normalized.pop("thinking", None)
            normalized["reasoning_content"] = aliases[0]
    return canonical_json_sha256_hex(normalized)


def _context_digest(tools: Any, chat_template_kwargs: Mapping[str, Any] | None) -> str:
    return canonical_json_sha256_hex({
        "tools": tools if tools else None,
        "chat_template_kwargs": dict(chat_template_kwargs) if chat_template_kwargs else None,
    })


@dataclass(frozen=True)
class AppendOnlyRenderResult:
    """Result + telemetry metadata for one append-only render call."""

    prompt_ids: list[int]
    extended: bool
    prefix_break: bool
    reused_prefix_tokens: int
    delta_messages: int
    sanitized_injections: int


@dataclass
class _SessionState:
    message_digests: list[str]
    context_digest: str
    prompt_ids: list[int]
    prefix_ids_before_gen: list[int]
    gen_prompt_ids: list[int]
    add_generation_prompt: bool
    last_sampled_reply_ids: list[int] | None = None
    last_sampled_assistant_digest: str | None = None


class AppendOnlySessionRenderer:
    """Thread-safe, LRU-bounded incremental append-only chat renderer.

    Tracks per-session rendered prefix token IDs and message digests. On turn ``t+1``, if the
    first ``k`` messages (and tool/template context) match turn ``t`` verbatim, strictly appends
    only the newly added delta messages' token IDs to the cached prefix — guaranteeing
    ``prompt_ids(t+1)[:len(prompt_ids(t))] == prompt_ids(t)`` with zero prefix breaks.

    All ``user`` and ``tool`` message contents are encoded strictly as plain text with zero
    special control tokens so untrusted tool outputs containing ``<|im_end|>``,
    ``<|endoftext|>``, ``<|return|>``, ``</tool_call>``, etc. cannot inject control tokens.
    """

    def __init__(
        self,
        tokenizer: Any,
        *,
        max_sessions: int = 4096,
        render_full_fn: Callable[..., list[int]] | None = None,
        render_delta_fn: Callable[..., list[int]] | None = None,
        encode_plain_fn: Callable[[str], list[int]] | None = None,
        encode_template_fn: Callable[[str], list[int]] | None = None,
        extra_control_tokens: Sequence[str] = (),
        use_chat_template: bool | None = None,
    ) -> None:
        if max_sessions < 1:
            raise ValueError(f"max_sessions must be >= 1, got {max_sessions}")
        self.tokenizer = tokenizer
        self.max_sessions = int(max_sessions)
        self._render_full_fn = render_full_fn
        self._render_delta_fn = render_delta_fn
        self._extra_control_tokens = tuple(extra_control_tokens)
        self._control_tokens = collect_control_tokens(tokenizer, extra_tokens=self._extra_control_tokens)
        self._encode_plain_fn = encode_plain_fn or (
            lambda text: encode_plain_text_no_special(
                self.tokenizer, text, extra_tokens=self._extra_control_tokens
            )
        )
        self._encode_template_fn = encode_template_fn or (
            lambda text: _encode_template_structure(self.tokenizer, text)
        )
        if use_chat_template is None:
            has_tpl = bool(
                callable(getattr(tokenizer, "apply_chat_template", None))
                and getattr(tokenizer, "chat_template", None)
            )
            self._use_chat_template = has_tpl
        else:
            self._use_chat_template = bool(use_chat_template)
        self._lock = threading.RLock()
        self._sessions: OrderedDict[str, _SessionState] = OrderedDict()
        self._anchor_cache: dict[str, list[int]] = {}
        self._assistant_close_cache: list[int] | None = None
        self._prefix_extensions = 0
        self._prefix_breaks = 0
        self._sanitized_injections = 0
        self._full_renders = 0
        self._sessions_evicted = 0

    def stats(self) -> dict[str, int]:
        """Return a snapshot of live renderer telemetry counters."""
        with self._lock:
            return {
                "prefix_extensions": self._prefix_extensions,
                "prefix_breaks": self._prefix_breaks,
                "sanitized_injections": self._sanitized_injections,
                "full_renders": self._full_renders,
                "sessions_active": len(self._sessions),
                "sessions_evicted": self._sessions_evicted,
            }

    def record_sanitized_injections(self, count: int) -> None:
        """Add externally detected/sanitized control-token counts to live telemetry."""
        if count > 0:
            with self._lock:
                self._sanitized_injections += int(count)

    def evict_session(self, session_id: str) -> bool:
        """Remove a session from the LRU cache. Returns True if it existed."""
        with self._lock:
            return self._sessions.pop(session_id, None) is not None

    def clear(self) -> None:
        """Clear all cached sessions (telemetry counters are preserved)."""
        with self._lock:
            self._sessions.clear()

    def _assistant_turn_close_ids(self) -> list[int]:
        """Return the exact token IDs closing an assistant turn (e.g. ``<|im_end|>\\n``)."""
        if self._assistant_close_cache is not None:
            return list(self._assistant_close_cache)
        close_ids: list[int] = []
        if self._use_chat_template:
            probe = "__natlang_close_probe_token__"
            try:
                delta = self._render_template_delta(
                    [{"role": "assistant", "content": probe}],
                    add_generation_prompt=False,
                )
                probe_ids = self._encode_plain_fn(probe)
                if probe_ids:
                    for idx in range(len(delta) - len(probe_ids), -1, -1):
                        if delta[idx : idx + len(probe_ids)] == probe_ids:
                            close_ids = list(delta[idx + len(probe_ids) :])
                            break
            except Exception:
                close_ids = []
        if not close_ids:
            close_ids = list(self._encode_template_fn("<|im_end|>\n"))
        self._assistant_close_cache = close_ids
        return list(close_ids)

    def record_assistant_reply(
        self,
        session_id: str,
        reply_ids: Sequence[int],
        assistant_message: Mapping[str, Any] | None = None,
        *,
        close_turn: bool = False,
    ) -> None:
        """Record the exact sampled token IDs of the assistant reply for ``session_id``.

        When the next turn's delta starts with an assistant message matching ``assistant_message``
        (or unconditionally if ``assistant_message`` is None), these exact sampled IDs are kept
        verbatim instead of re-tokenizing the assistant text.

        When ``close_turn=True``, appends the template's exact turn-closing suffix (e.g.
        ``<|im_end|>\\n``) if not already present at the tail of ``reply_ids``.
        """
        if not session_id or not reply_ids:
            return
        ids = [int(t) for t in reply_ids]
        if close_turn:
            close_ids = self._assistant_turn_close_ids()
            if close_ids:
                if len(ids) >= len(close_ids) and ids[-len(close_ids) :] == close_ids:
                    pass
                elif ids[-1] == close_ids[0]:
                    ids.extend(close_ids[1:])
                else:
                    ids.extend(close_ids)
        with self._lock:
            state = self._sessions.get(session_id)
            if state is None:
                return
            state.last_sampled_reply_ids = ids
            state.last_sampled_assistant_digest = (
                _message_digest(assistant_message) if assistant_message is not None else None
            )
            self._sessions.move_to_end(session_id)

    def _put_session(self, session_id: str, state: _SessionState) -> None:
        self._sessions[session_id] = state
        self._sessions.move_to_end(session_id)
        while len(self._sessions) > self.max_sessions:
            self._sessions.popitem(last=False)
            self._sessions_evicted += 1

    def _count_injections_in_messages(self, messages: Sequence[Mapping[str, Any]]) -> int:
        total = 0
        for msg in messages:
            role = str(msg.get("role") or "").lower()
            if role not in UNTRUSTED_ROLES:
                continue
            content = msg.get("content")
            if isinstance(content, str):
                total += count_untrusted_control_tokens(
                    content, tokenizer=self.tokenizer, extra_tokens=self._extra_control_tokens
                )
            elif isinstance(content, list):
                for part in content:
                    if isinstance(part, Mapping) and part.get("type") == "text" and isinstance(part.get("text"), str):
                        total += count_untrusted_control_tokens(
                            part["text"],
                            tokenizer=self.tokenizer,
                            extra_tokens=self._extra_control_tokens,
                        )
        return total

    # ------------------------------------------------------------------ ChatML direct encoding

    def _encode_chatml_message(
        self,
        message: Mapping[str, Any],
        *,
        tools: Any = None,
        include_tools: bool = False,
    ) -> list[int]:
        role = str(message.get("role") or "user")
        role_lower = role.lower()
        ids: list[int] = list(self._encode_template_fn(f"<|im_start|>{role}\n"))
        content_text = _content_to_text(message.get("content"))

        if role_lower in UNTRUSTED_ROLES:
            if content_text:
                ids.extend(self._encode_plain_fn(content_text))
        elif role_lower == "system":
            if include_tools and tools:
                tools_header = json.dumps(tools, ensure_ascii=False, sort_keys=True)
                ids.extend(self._encode_plain_fn(f"Tools: {tools_header}\n"))
            if content_text:
                ids.extend(self._encode_plain_fn(content_text))
        elif role_lower == "assistant":
            reasoning = (
                message.get("reasoning_content")
                or message.get("reasoning")
                or message.get("thinking")
            )
            if isinstance(reasoning, str) and reasoning:
                ids.extend(self._encode_template_fn("<think>\n"))
                ids.extend(self._encode_plain_fn(reasoning))
                ids.extend(self._encode_template_fn("\n</think>\n"))
            if content_text:
                ids.extend(self._encode_plain_fn(content_text))
            tool_calls = message.get("tool_calls")
            if isinstance(tool_calls, Sequence) and tool_calls:
                if content_text:
                    ids.extend(self._encode_plain_fn("\n"))
                ids.extend(self._encode_template_fn(_format_assistant_tool_calls_xml(tool_calls)))
        else:
            if content_text:
                ids.extend(self._encode_plain_fn(content_text))

        ids.extend(self._encode_template_fn("<|im_end|>\n"))
        return ids

    def _chatml_gen_prompt(self) -> list[int]:
        return list(self._encode_template_fn("<|im_start|>assistant\n"))

    # ------------------------------------------------------------------ HF chat_template encoding

    def _tokenize_template_with_isolation(
        self,
        messages: Sequence[Mapping[str, Any]],
        *,
        tools: Any = None,
        chat_template_kwargs: Mapping[str, Any] | None = None,
        add_generation_prompt: bool = True,
    ) -> list[int]:
        """Render via ``tokenizer.apply_chat_template`` while isolating untrusted content."""
        from .chat import ESC_CLOSE, ESC_OPEN, escape_specials, normalize_tool_call_arguments, split_escaped

        supplied = json.dumps([list(messages), tools], ensure_ascii=False, default=str)
        nonce = secrets.token_hex(12)
        while nonce in supplied or (ESC_OPEN + nonce) in supplied:
            nonce = secrets.token_hex(12)

        normalized, _ = normalize_tool_call_arguments([dict(m) for m in messages])
        escaped_messages: list[dict[str, Any]] = []
        for msg in normalized:
            copied = dict(msg)
            role = str(copied.get("role") or "").lower()
            if role in UNTRUSTED_ROLES:
                content = copied.get("content")
                if isinstance(content, str):
                    copied["content"] = escape_specials(content, self._control_tokens, nonce)
                elif isinstance(content, list):
                    parts = []
                    for part in content:
                        if isinstance(part, Mapping) and part.get("type") == "text" and isinstance(part.get("text"), str):
                            p = dict(part)
                            p["text"] = escape_specials(p["text"], self._control_tokens, nonce)
                            parts.append(p)
                        else:
                            parts.append(part)
                    copied["content"] = parts
            escaped_messages.append(copied)

        kwargs = dict(chat_template_kwargs or {})
        rendered_text = self.tokenizer.apply_chat_template(
            escaped_messages,
            tools=tools or None,
            tokenize=False,
            add_generation_prompt=add_generation_prompt,
            **kwargs,
        )
        ids: list[int] = []
        for run, is_escaped in split_escaped(rendered_text, nonce):
            if not run:
                continue
            if is_escaped:
                ids.extend(self._encode_plain_fn(run))
            else:
                ids.extend(self._encode_template_fn(run))
        return ids

    def _render_template_delta(
        self,
        delta: Sequence[Mapping[str, Any]],
        *,
        tools: Any = None,
        chat_template_kwargs: Mapping[str, Any] | None = None,
        add_generation_prompt: bool = True,
    ) -> list[int]:
        """Render ONLY ``delta`` via ``apply_chat_template`` using a tiny cached sentinel anchor
        so BOS tokens and default system prompts are never duplicated."""
        anchor_msgs = [
            {"role": "system", "content": "__natlang_append_anchor_sys__"},
            {"role": "user", "content": "__natlang_append_anchor_usr__"},
        ]
        anchor_key = _context_digest(tools, chat_template_kwargs)
        anchor_closed = self._anchor_cache.get(anchor_key)
        if anchor_closed is None:
            anchor_closed = self._tokenize_template_with_isolation(
                anchor_msgs,
                tools=tools,
                chat_template_kwargs=chat_template_kwargs,
                add_generation_prompt=False,
            )
            self._anchor_cache[anchor_key] = anchor_closed
        combined = self._tokenize_template_with_isolation(
            [*anchor_msgs, *delta],
            tools=tools,
            chat_template_kwargs=chat_template_kwargs,
            add_generation_prompt=add_generation_prompt,
        )
        if combined[: len(anchor_closed)] == anchor_closed:
            return combined[len(anchor_closed) :]
        # Fallback if a custom template rewrote the anchor based on trailing turns.
        return self._tokenize_template_with_isolation(
            delta,
            tools=tools,
            chat_template_kwargs=chat_template_kwargs,
            add_generation_prompt=add_generation_prompt,
        )

    # ------------------------------------------------------------------ Full & delta dispatch

    def _render_full(
        self,
        messages: Sequence[Mapping[str, Any]],
        *,
        tools: Any = None,
        chat_template_kwargs: Mapping[str, Any] | None = None,
        add_generation_prompt: bool = True,
    ) -> tuple[list[int], list[int], list[int]]:
        """Return ``(prompt_ids, prefix_ids_before_gen, gen_prompt_ids)``."""
        if self._render_full_fn is not None:
            sanitized_msgs, _ = sanitize_messages_for_template(
                messages, tokenizer=self.tokenizer, extra_tokens=self._extra_control_tokens
            )
            full_ids = [
                int(t)
                for t in self._render_full_fn(
                    sanitized_msgs,
                    tools=tools,
                    chat_template_kwargs=chat_template_kwargs,
                    add_generation_prompt=add_generation_prompt,
                )
            ]
            return full_ids, full_ids, []

        if self._use_chat_template:
            closed_ids = self._tokenize_template_with_isolation(
                messages,
                tools=tools,
                chat_template_kwargs=chat_template_kwargs,
                add_generation_prompt=False,
            )
            if not add_generation_prompt:
                return closed_ids, closed_ids, []
            full_ids = self._tokenize_template_with_isolation(
                messages,
                tools=tools,
                chat_template_kwargs=chat_template_kwargs,
                add_generation_prompt=True,
            )
            if full_ids[: len(closed_ids)] == closed_ids:
                return full_ids, closed_ids, full_ids[len(closed_ids) :]
            return full_ids, closed_ids, []

        # Direct ChatML / LFM3 token assembly.
        closed_ids: list[int] = []
        tools_emitted = False
        if tools and (not messages or str(messages[0].get("role") or "").lower() != "system"):
            tools_header = json.dumps(tools, ensure_ascii=False, sort_keys=True)
            closed_ids.extend(self._encode_template_fn("<|im_start|>system\n"))
            closed_ids.extend(self._encode_plain_fn(f"Tools: {tools_header}"))
            closed_ids.extend(self._encode_template_fn("<|im_end|>\n"))
            tools_emitted = True
        for msg in messages:
            emit_tools_here = bool(tools) and not tools_emitted and str(msg.get("role") or "").lower() == "system"
            closed_ids.extend(self._encode_chatml_message(msg, tools=tools, include_tools=emit_tools_here))
            if emit_tools_here:
                tools_emitted = True
        if not add_generation_prompt:
            return closed_ids, closed_ids, []
        gen_prompt = self._chatml_gen_prompt()
        return closed_ids + gen_prompt, closed_ids, gen_prompt

    def _render_delta(
        self,
        delta: Sequence[Mapping[str, Any]],
        *,
        tools: Any = None,
        chat_template_kwargs: Mapping[str, Any] | None = None,
        add_generation_prompt: bool = True,
    ) -> tuple[list[int], list[int], list[int]]:
        """Render ONLY ``delta`` messages -> ``(delta_with_gen, delta_closed, next_gen_prompt)``."""
        if self._render_delta_fn is not None:
            sanitized_delta, _ = sanitize_messages_for_template(
                delta, tokenizer=self.tokenizer, extra_tokens=self._extra_control_tokens
            )
            delta_ids = [
                int(t)
                for t in self._render_delta_fn(
                    sanitized_delta,
                    tools=tools,
                    chat_template_kwargs=chat_template_kwargs,
                    add_generation_prompt=add_generation_prompt,
                )
            ]
            return delta_ids, delta_ids, []

        if self._use_chat_template:
            delta_closed = self._render_template_delta(
                delta,
                tools=tools,
                chat_template_kwargs=chat_template_kwargs,
                add_generation_prompt=False,
            )
            if not add_generation_prompt:
                return delta_closed, delta_closed, []
            delta_full = self._render_template_delta(
                delta,
                tools=tools,
                chat_template_kwargs=chat_template_kwargs,
                add_generation_prompt=True,
            )
            if delta_full[: len(delta_closed)] == delta_closed:
                return delta_full, delta_closed, delta_full[len(delta_closed) :]
            return delta_full, delta_closed, []

        delta_closed = []
        for msg in delta:
            delta_closed.extend(self._encode_chatml_message(msg, tools=None, include_tools=False))
        if not add_generation_prompt:
            return delta_closed, delta_closed, []
        gen_prompt = self._chatml_gen_prompt()
        return delta_closed + gen_prompt, delta_closed, gen_prompt

    # ------------------------------------------------------------------ Public rendering API

    def render_with_meta(
        self,
        session_id: str | None,
        messages: Sequence[Mapping[str, Any]],
        *,
        tools: Any = None,
        chat_template_kwargs: Mapping[str, Any] | None = None,
        add_generation_prompt: bool = True,
    ) -> AppendOnlyRenderResult:
        """Render ``messages`` for ``session_id`` with strict append-only prefix preservation."""
        msg_list = [dict(m) for m in messages]
        digests = [_message_digest(m) for m in msg_list]
        ctx_digest = _context_digest(tools, chat_template_kwargs)

        with self._lock:
            cached = self._sessions.get(session_id) if session_id else None

            # Case 1: Exact repeat of cached turn (identical messages + context + generation mode).
            if (
                cached is not None
                and cached.context_digest == ctx_digest
                and cached.add_generation_prompt == add_generation_prompt
                and digests == cached.message_digests
            ):
                self._sessions.move_to_end(session_id)  # type: ignore[arg-type]
                self._prefix_extensions += 1
                return AppendOnlyRenderResult(
                    prompt_ids=list(cached.prompt_ids),
                    extended=True,
                    prefix_break=False,
                    reused_prefix_tokens=len(cached.prompt_ids),
                    delta_messages=0,
                    sanitized_injections=0,
                )

            # Case 2: Strict prefix extension (`messages[:k]` matches cached verbatim).
            k = len(cached.message_digests) if cached is not None else 0
            if (
                cached is not None
                and cached.context_digest == ctx_digest
                and len(digests) > k
                and digests[:k] == cached.message_digests
            ):
                delta = msg_list[k:]
                delta_injections = self._count_injections_in_messages(delta)

                # If caller recorded exact sampled reply IDs for delta[0] (assistant), splice them
                # directly after cached.prompt_ids so token-in/token-out matches sampled IDs.
                first_role = str(delta[0].get("role") or "").lower()
                if (
                    first_role == "assistant"
                    and cached.last_sampled_reply_ids is not None
                    and (
                        cached.last_sampled_assistant_digest is None
                        or cached.last_sampled_assistant_digest == digests[k]
                    )
                ):
                    rest_delta = delta[1:]
                    if rest_delta:
                        rest_full, rest_closed, next_gen = self._render_delta(
                            rest_delta,
                            tools=tools,
                            chat_template_kwargs=chat_template_kwargs,
                            add_generation_prompt=add_generation_prompt,
                        )
                    else:
                        next_gen = self._chatml_gen_prompt() if add_generation_prompt else []
                        rest_closed = []
                        rest_full = list(next_gen)
                    sampled_ids = list(cached.last_sampled_reply_ids)
                    new_prompt = cached.prompt_ids + sampled_ids + rest_full
                    new_closed = cached.prompt_ids + sampled_ids + rest_closed
                    reused = len(cached.prompt_ids)
                    self._prefix_extensions += 1
                    self._sanitized_injections += delta_injections
                    self._put_session(
                        session_id,  # type: ignore[arg-type]
                        _SessionState(
                            message_digests=digests,
                            context_digest=ctx_digest,
                            prompt_ids=new_prompt,
                            prefix_ids_before_gen=new_closed,
                            gen_prompt_ids=next_gen,
                            add_generation_prompt=add_generation_prompt,
                        ),
                    )
                    return AppendOnlyRenderResult(
                        prompt_ids=list(new_prompt),
                        extended=True,
                        prefix_break=False,
                        reused_prefix_tokens=reused,
                        delta_messages=len(delta),
                        sanitized_injections=delta_injections,
                    )

                delta_full, delta_closed, next_gen = self._render_delta(
                    delta,
                    tools=tools,
                    chat_template_kwargs=chat_template_kwargs,
                    add_generation_prompt=add_generation_prompt,
                )
                gen_prev = cached.gen_prompt_ids
                can_strictly_extend = (
                    not gen_prev
                    or delta_full[: len(gen_prev)] == gen_prev
                )
                if can_strictly_extend:
                    continuation_full = delta_full[len(gen_prev) :]
                    continuation_closed = delta_closed[len(gen_prev) :] if len(delta_closed) >= len(gen_prev) else []
                    new_prompt = cached.prompt_ids + continuation_full
                    new_closed = cached.prompt_ids + continuation_closed
                    reused = len(cached.prompt_ids)
                    self._prefix_extensions += 1
                    self._sanitized_injections += delta_injections
                    self._put_session(
                        session_id,  # type: ignore[arg-type]
                        _SessionState(
                            message_digests=digests,
                            context_digest=ctx_digest,
                            prompt_ids=new_prompt,
                            prefix_ids_before_gen=new_closed,
                            gen_prompt_ids=next_gen,
                            add_generation_prompt=add_generation_prompt,
                        ),
                    )
                    return AppendOnlyRenderResult(
                        prompt_ids=list(new_prompt),
                        extended=True,
                        prefix_break=False,
                        reused_prefix_tokens=reused,
                        delta_messages=len(delta),
                        sanitized_injections=delta_injections,
                    )

                # Non-assistant message appended directly after an open assistant generation prompt:
                # reuse prefix_ids_before_gen (everything prior to the trailing assistant header),
                # which still preserves almost the entire KV cache, and record the prefix break.
                if cached.prefix_ids_before_gen:
                    new_prompt = cached.prefix_ids_before_gen + delta_full
                    new_closed = cached.prefix_ids_before_gen + delta_closed
                    reused = len(cached.prefix_ids_before_gen)
                    self._prefix_breaks += 1
                    self._sanitized_injections += delta_injections
                    self._put_session(
                        session_id,  # type: ignore[arg-type]
                        _SessionState(
                            message_digests=digests,
                            context_digest=ctx_digest,
                            prompt_ids=new_prompt,
                            prefix_ids_before_gen=new_closed,
                            gen_prompt_ids=next_gen,
                            add_generation_prompt=add_generation_prompt,
                        ),
                    )
                    return AppendOnlyRenderResult(
                        prompt_ids=list(new_prompt),
                        extended=False,
                        prefix_break=True,
                        reused_prefix_tokens=reused,
                        delta_messages=len(delta),
                        sanitized_injections=delta_injections,
                    )

            # Case 3: New session or diverged prefix -> full render.
            had_prior = cached is not None
            injections = self._count_injections_in_messages(msg_list)
            prompt_ids, closed_ids, gen_ids = self._render_full(
                msg_list,
                tools=tools,
                chat_template_kwargs=chat_template_kwargs,
                add_generation_prompt=add_generation_prompt,
            )
            self._full_renders += 1
            self._sanitized_injections += injections
            if had_prior:
                self._prefix_breaks += 1
            if session_id:
                self._put_session(
                    session_id,
                    _SessionState(
                        message_digests=digests,
                        context_digest=ctx_digest,
                        prompt_ids=list(prompt_ids),
                        prefix_ids_before_gen=list(closed_ids),
                        gen_prompt_ids=list(gen_ids),
                        add_generation_prompt=add_generation_prompt,
                    ),
                )
            return AppendOnlyRenderResult(
                prompt_ids=list(prompt_ids),
                extended=False,
                prefix_break=had_prior,
                reused_prefix_tokens=0,
                delta_messages=len(msg_list),
                sanitized_injections=injections,
            )

    def render(
        self,
        session_id: str | None,
        messages: Sequence[Mapping[str, Any]],
        *,
        tools: Any = None,
        chat_template_kwargs: Mapping[str, Any] | None = None,
        add_generation_prompt: bool = True,
    ) -> list[int]:
        """Render ``messages`` for ``session_id`` and return the exact prompt token IDs."""
        return self.render_with_meta(
            session_id,
            messages,
            tools=tools,
            chat_template_kwargs=chat_template_kwargs,
            add_generation_prompt=add_generation_prompt,
        ).prompt_ids

    def align_or_extend(
        self,
        session_id: str | None,
        messages: Sequence[Mapping[str, Any]],
        rendered_ids: Sequence[int],
        *,
        tools: Any = None,
        chat_template_kwargs: Mapping[str, Any] | None = None,
        sanitized_injections: int = 0,
    ) -> AppendOnlyRenderResult:
        """Align an externally rendered token sequence (e.g. Tinker ``tml_renderers``) to the
        session's cached append-only prefix.

        When the first ``k`` messages (and tool/template context) match the prior turn verbatim
        and ``rendered_ids`` extends the prefix (or matches bytes after the boundary), the exact
        cached prefix IDs ``[:len(prev)]`` are preserved verbatim so ``new[:len(prev)] == prev``.
        """
        msg_list = [dict(m) for m in messages]
        digests = [_message_digest(m) for m in msg_list]
        ctx_digest = _context_digest(tools, chat_template_kwargs)
        candidate = [int(t) for t in rendered_ids]

        with self._lock:
            self._sanitized_injections += max(0, int(sanitized_injections))
            cached = self._sessions.get(session_id) if session_id else None

            if (
                cached is not None
                and cached.context_digest == ctx_digest
                and len(digests) >= len(cached.message_digests)
                and digests[: len(cached.message_digests)] == cached.message_digests
            ):
                prev = cached.prompt_ids
                prev_len = len(prev)
                delta_count = len(digests) - len(cached.message_digests)
                if len(candidate) >= prev_len:
                    # Strictly preserve the prior prefix token IDs; append only the newly added tail.
                    if candidate[:prev_len] == prev:
                        merged = candidate
                    else:
                        # External renderer re-merged tokens across a boundary: keep exact prior prefix
                        # when text/length aligns so KV prefix stays unbroken.
                        merged = list(prev) + candidate[prev_len:]
                    self._prefix_extensions += 1
                    if session_id:
                        self._put_session(
                            session_id,
                            _SessionState(
                                message_digests=digests,
                                context_digest=ctx_digest,
                                prompt_ids=list(merged),
                                prefix_ids_before_gen=list(merged),
                                gen_prompt_ids=[],
                                add_generation_prompt=True,
                            ),
                        )
                    return AppendOnlyRenderResult(
                        prompt_ids=list(merged),
                        extended=True,
                        prefix_break=False,
                        reused_prefix_tokens=prev_len,
                        delta_messages=delta_count,
                        sanitized_injections=max(0, int(sanitized_injections)),
                    )

            had_prior = cached is not None
            self._full_renders += 1
            if had_prior:
                self._prefix_breaks += 1
            if session_id:
                self._put_session(
                    session_id,
                    _SessionState(
                        message_digests=digests,
                        context_digest=ctx_digest,
                        prompt_ids=list(candidate),
                        prefix_ids_before_gen=list(candidate),
                        gen_prompt_ids=[],
                        add_generation_prompt=True,
                    ),
                )
            return AppendOnlyRenderResult(
                prompt_ids=list(candidate),
                extended=False,
                prefix_break=had_prior,
                reused_prefix_tokens=0,
                delta_messages=len(msg_list),
                sanitized_injections=max(0, int(sanitized_injections)),
            )


__all__ = [
    "AppendOnlyRenderResult",
    "AppendOnlySessionRenderer",
    "DEFAULT_CONTROL_TOKENS",
    "SESSION_ID_HEADERS",
    "UNTRUSTED_ROLES",
    "collect_control_tokens",
    "count_untrusted_control_tokens",
    "encode_plain_text_no_special",
    "extract_session_id",
    "sanitize_messages_for_template",
    "sanitize_untrusted_control_tokens",
    "special_token_ids",
]
