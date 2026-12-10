#!/usr/bin/env python3
"""Bridge utility connecting NatLang ``natlang.rollout/1`` trajectories and Python RL/eval drivers to ``chunky``.

Provides:
- ``extract_subagent_megachunk_records(rollout)``: extracts every verified parent/child subagent pair from a
  ``natlang.rollout/1`` record with ``parent_goal``, ``child_trace_text``, ``child_return_value`` and
  ``token_estimate`` ready for ``chunky``'s exporter or ``/v1/chunky/sessions/{id}/prefill_megachunk``.
- ``ChunkyHTTPClient``: Python HTTP client mirroring ``ts-host``'s ``ChunkySessionClient`` for session
  lifecycle, megachunk prefill (raw trace+goal and direct base64 latent tensor handoff), generation,
  local KB attachment and local adaptation.
- CLI ``--inspect-rollouts <path>`` reporting extractable multi-stage subagent megachunk statistics.
"""
from __future__ import annotations

import argparse
import io
import json
import math
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Iterator

DEFAULT_TOKENS_PER_MEGACHUNK_SLOT = 32
RETURN_TOOL_NAMES = frozenset({"return_result", "return", "return_value", "finish", "final_answer", "done"})


def is_verified_rollout(rollout: dict[str, Any]) -> bool:
    """Return True when a ``natlang.rollout/1`` record represents a verified passing episode."""
    if not isinstance(rollout, dict):
        return False
    if rollout.get("unscored"):
        return False
    outcome = rollout.get("outcome")
    if outcome == "memetic_scored":
        return bool(rollout.get("memetic_success"))
    reward = rollout.get("reward")
    if isinstance(reward, dict):
        quality = reward.get("quality")
        passed = reward.get("passed")
        score = quality if isinstance(quality, (int, float)) else passed
    elif isinstance(reward, (int, float)) and not isinstance(reward, bool):
        score = float(reward)
    else:
        score = None
    if outcome is not None:
        if outcome != "task_success":
            return False
        return score is None or float(score) >= 1.0
    return score is not None and float(score) >= 1.0


def _flatten_message_content(content: Any) -> str:
    if content is None:
        return ""
    if isinstance(content, str):
        return content.strip()
    if isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, str):
                parts.append(item)
            elif isinstance(item, dict):
                if item.get("type") == "text" and isinstance(item.get("text"), str):
                    parts.append(item["text"])
                elif item.get("type") == "native_state" and isinstance(item.get("id"), str):
                    parts.append(f"<native_state:{item['id']}>")
                elif "text" in item and isinstance(item["text"], str):
                    parts.append(item["text"])
        return "\n".join(part for part in parts if part).strip()
    return json.dumps(content, ensure_ascii=False)


def _compact_str(value: Any, max_chars: int = 2000) -> str:
    text = value.strip() if isinstance(value, str) else json.dumps(value, ensure_ascii=False, sort_keys=True)
    if len(text) <= max_chars:
        return text
    return f"{text[:max(0, max_chars - 15)]}...[truncated]"


def _extract_opening_user_prompt(turns: list[dict[str, Any]]) -> str:
    for turn in turns:
        messages = turn.get("messages")
        if not isinstance(messages, list):
            continue
        for msg in messages:
            if not isinstance(msg, dict):
                continue
            if msg.get("role") == "user":
                text = _flatten_message_content(msg.get("content"))
                if text:
                    return text
    return ""


def _extract_parent_goal(
    parent_turns: list[dict[str, Any]],
    parent_ledger: dict[str, Any] | None,
    child_turns: list[dict[str, Any]],
    rollout: dict[str, Any],
) -> str:
    if parent_turns:
        for turn in parent_turns:
            query = turn.get("experience_query")
            if isinstance(query, str) and query.strip():
                return query.strip()
        opening = _extract_opening_user_prompt(parent_turns)
        if opening:
            return opening
        fn = parent_turns[0].get("function")
        if isinstance(fn, str) and fn.strip():
            return f"Parent function: {fn.strip()}"
    if isinstance(parent_ledger, dict):
        for key in ("experience_query", "instructions", "goal", "name"):
            val = parent_ledger.get(key)
            if isinstance(val, str) and val.strip():
                return val.strip()
    if child_turns:
        query = child_turns[0].get("experience_query")
        if isinstance(query, str) and query.strip():
            return query.strip()
    task_id = rollout.get("task_id") or rollout.get("group") or "unknown-task"
    family = rollout.get("family")
    return f"Task {task_id}" + (f" ({family})" if isinstance(family, str) and family else "")


def _parse_tool_arguments(raw_args: Any) -> Any:
    if isinstance(raw_args, str):
        stripped = raw_args.strip()
        if not stripped:
            return {}
        try:
            return json.loads(stripped)
        except ValueError:
            return raw_args
    return raw_args


def _extract_child_return_value(
    child_turns: list[dict[str, Any]],
    child_ledger: dict[str, Any] | None,
) -> Any:
    # 1. Explicit return/finish tool call in the child's final assistant action (scanning backwards).
    for turn in reversed(child_turns):
        target = turn.get("target")
        if not isinstance(target, dict):
            continue
        tool_calls = target.get("tool_calls")
        if isinstance(tool_calls, list):
            for call in reversed(tool_calls):
                if not isinstance(call, dict):
                    continue
                fn_obj = call.get("function") if isinstance(call.get("function"), dict) else {}
                tool_name = str(fn_obj.get("name") or call.get("name") or "").strip()
                if tool_name.lower() in RETURN_TOOL_NAMES:
                    parsed = _parse_tool_arguments(fn_obj.get("arguments") if "arguments" in fn_obj else call.get("arguments"))
                    if isinstance(parsed, dict) and "value" in parsed and (len(parsed) <= 2 or "status" in parsed):
                        return parsed["value"]
                    if isinstance(parsed, dict) and "result" in parsed and (len(parsed) <= 2 or "status" in parsed):
                        return parsed["result"]
                    return parsed

    # 2. Host ledger return value when captured by the runtime.
    if isinstance(child_ledger, dict):
        for key in ("return_value", "output"):
            if key in child_ledger and child_ledger[key] is not None:
                return child_ledger[key]
        host_result = child_ledger.get("host_result")
        if isinstance(host_result, dict):
            for key in ("output", "value", "return_value"):
                if key in host_result and host_result[key] is not None:
                    return host_result[key]

    # 3. Fallback to the final assistant text content.
    for turn in reversed(child_turns):
        target = turn.get("target")
        if isinstance(target, dict):
            content = _flatten_message_content(target.get("content"))
            if content:
                try:
                    return json.loads(content)
                except ValueError:
                    return content
    return None


def _format_child_trace_text(
    child_function: str,
    child_definition_id: str | None,
    child_turns: list[dict[str, Any]],
    child_return_value: Any,
    *,
    max_step_chars: int = 2000,
    max_chars: int = 32000,
) -> str:
    sections: list[str] = [f"[Subagent] {child_function}"]
    if child_definition_id and child_definition_id != child_function:
        sections.append(f"[Definition] {child_definition_id}")

    opening = _extract_opening_user_prompt(child_turns)
    if opening:
        sections.append(f"[Input]\n{_compact_str(opening, max_step_chars)}")

    trace_lines: list[str] = []
    seen_message_count = 0
    for idx, turn in enumerate(child_turns, start=1):
        messages = turn.get("messages")
        if isinstance(messages, list):
            # Capture only newly appended non-system observations (e.g. tool outputs since the previous turn).
            new_messages = messages[seen_message_count:] if seen_message_count <= len(messages) else messages
            seen_message_count = len(messages)
            for msg in new_messages:
                if not isinstance(msg, dict):
                    continue
                role = str(msg.get("role") or "")
                if role == "system":
                    continue
                if idx == 1 and role == "user":
                    continue
                if role == "tool":
                    name = msg.get("name")
                    label = f"tool_result:{name}" if name else "tool_result"
                    obs = _flatten_message_content(msg.get("content"))
                    if obs:
                        trace_lines.append(f"  {label}: {_compact_str(obs, max_step_chars)}")
                elif role == "user":
                    text = _flatten_message_content(msg.get("content"))
                    if text:
                        trace_lines.append(f"  user: {_compact_str(text, max_step_chars)}")

        target = turn.get("target")
        if isinstance(target, dict):
            turn_parts: list[str] = []
            reasoning = target.get("reasoning_content") or target.get("reasoning")
            if isinstance(reasoning, str) and reasoning.strip():
                turn_parts.append(f"thought: {_compact_str(reasoning, max_step_chars)}")
            content = _flatten_message_content(target.get("content"))
            if content:
                turn_parts.append(f"assistant: {_compact_str(content, max_step_chars)}")
            tool_calls = target.get("tool_calls")
            if isinstance(tool_calls, list):
                for call in tool_calls:
                    if not isinstance(call, dict):
                        continue
                    fn_obj = call.get("function") if isinstance(call.get("function"), dict) else {}
                    tool_name = str(fn_obj.get("name") or call.get("name") or "tool")
                    raw_args = fn_obj.get("arguments") if "arguments" in fn_obj else call.get("arguments")
                    args_str = _compact_str(_parse_tool_arguments(raw_args), min(max_step_chars, 800))
                    turn_parts.append(f"tool {tool_name}({args_str})")
            if turn_parts:
                trace_lines.append(f"Turn {idx}:\n  " + "\n  ".join(turn_parts))

    if trace_lines:
        sections.append("[Trace]\n" + "\n".join(trace_lines))

    return_rendered = _compact_str(child_return_value, 4000) if child_return_value is not None else "(none)"
    sections.append(f"[Return]\n{return_rendered}")

    full = "\n\n".join(sections)
    if len(full) <= max_chars:
        return full
    ret_section = sections[-1]
    head_budget = max(256, max_chars - len(ret_section) - 32)
    head = "\n\n".join(sections[:-1])[:head_budget]
    return f"{head}\n...[trace truncated]\n\n{ret_section}"


def _estimate_tokens(text: str) -> int:
    if not text:
        return 0
    return max(1, (len(text) + 3) // 4)


def extract_subagent_megachunk_records(
    rollout: dict[str, Any],
    *,
    verified_only: bool = True,
    tokens_per_megachunk_slot: int = DEFAULT_TOKENS_PER_MEGACHUNK_SLOT,
) -> list[dict[str, Any]]:
    """Extract every verified parent/child subagent pair from a ``natlang.rollout/1`` record.

    Each returned dict contains ``parent_goal``, ``child_trace_text``, ``child_return_value``,
    ``token_estimate``, and structured lineage metadata ready for ``chunky``'s exporter or
    ``POST /v1/chunky/sessions/{id}/prefill_megachunk``.
    """
    if not isinstance(rollout, dict):
        return []
    if verified_only and not is_verified_rollout(rollout):
        return []

    turns = rollout.get("turns")
    if not isinstance(turns, list) or not turns:
        return []

    # Optional invocation ledger from collector/outcome metadata if present.
    ledger_by_id: dict[str, dict[str, Any]] = {}
    ledger_raw = rollout.get("invocation_ledger")
    if not isinstance(ledger_raw, list):
        outcome_obj = rollout.get("outcome")
        if isinstance(outcome_obj, dict):
            ledger_raw = outcome_obj.get("invocation_ledger")
    if isinstance(ledger_raw, list):
        for item in ledger_raw:
            if isinstance(item, dict) and isinstance(item.get("invocation_id"), str):
                ledger_by_id[item["invocation_id"]] = item

    # Group turns by invocation_id preserving chronological order.
    turns_by_inv: dict[str, list[dict[str, Any]]] = {}
    parent_by_inv: dict[str, str | None] = {}
    inv_order: list[str] = []

    for turn in turns:
        if not isinstance(turn, dict):
            continue
        inv_id = turn.get("invocation_id")
        if not isinstance(inv_id, str) or not inv_id:
            continue
        if inv_id not in turns_by_inv:
            turns_by_inv[inv_id] = []
            inv_order.append(inv_id)
        turns_by_inv[inv_id].append(turn)

        parent_id = turn.get("parent_invocation")
        if parent_id is None and "parent_invocation_id" in turn:
            parent_id = turn.get("parent_invocation_id")
        if parent_id is None and inv_id in ledger_by_id:
            parent_id = ledger_by_id[inv_id].get("parent_invocation_id")
        if inv_id not in parent_by_inv or parent_by_inv[inv_id] is None:
            parent_by_inv[inv_id] = parent_id if isinstance(parent_id, str) and parent_id else None

    slot_size = max(1, int(tokens_per_megachunk_slot))
    records: list[dict[str, Any]] = []

    for child_inv_id in inv_order:
        parent_inv_id = parent_by_inv.get(child_inv_id)
        if not parent_inv_id or parent_inv_id == child_inv_id:
            continue

        child_turns = turns_by_inv[child_inv_id]
        parent_turns = turns_by_inv.get(parent_inv_id, [])
        child_ledger = ledger_by_id.get(child_inv_id)
        parent_ledger = ledger_by_id.get(parent_inv_id)

        first_child = child_turns[0]
        child_function = str(first_child.get("function") or (child_ledger or {}).get("name") or "subagent")
        child_definition_id = first_child.get("definition_id") or (child_ledger or {}).get("definition_id")
        parent_function = (
            str(parent_turns[0].get("function") or "parent")
            if parent_turns
            else str((parent_ledger or {}).get("name") or "root")
        )

        parent_goal = _extract_parent_goal(parent_turns, parent_ledger, child_turns, rollout)
        child_return_value = _extract_child_return_value(child_turns, child_ledger)
        child_trace_text = _format_child_trace_text(
            child_function=child_function,
            child_definition_id=child_definition_id if isinstance(child_definition_id, str) else None,
            child_turns=child_turns,
            child_return_value=child_return_value,
        )

        token_estimate = _estimate_tokens(child_trace_text)
        reported_completion_tokens = 0
        has_usage = False
        for t in child_turns:
            usage = t.get("usage")
            if isinstance(usage, dict) and isinstance(usage.get("completion_tokens"), int):
                reported_completion_tokens += usage["completion_tokens"]
                has_usage = True

        estimated_chunks = max(1, math.ceil(token_estimate / slot_size))
        estimated_compression_ratio = round(token_estimate / estimated_chunks, 3)

        records.append({
            "schema": "natlang.chunky-subagent-megachunk/1",
            "task_id": rollout.get("task_id"),
            "family": rollout.get("family"),
            "parent_invocation_id": parent_inv_id,
            "child_invocation_id": child_inv_id,
            "parent_function": parent_function,
            "child_function": child_function,
            "child_definition_id": child_definition_id,
            "parent_goal": parent_goal,
            "child_trace_text": child_trace_text,
            "child_return_value": child_return_value,
            "token_estimate": token_estimate,
            "child_turns": len(child_turns),
            "child_chars": len(child_trace_text),
            "estimated_megachunk_chunks": estimated_chunks,
            "estimated_compression_ratio": estimated_compression_ratio,
            **({"reported_completion_tokens": reported_completion_tokens} if has_usage else {}),
        })

    return records


# ---------------------------------------------------------------------------
# Python HTTP Client mirroring ts-host's ChunkySessionClient
# ---------------------------------------------------------------------------


class ChunkyHTTPError(RuntimeError):
    """Raised when a ``chunky`` HTTP bridge call fails or returns an invalid response."""

    def __init__(self, message: str, *, status: int | None = None, url: str | None = None, body: str | None = None):
        super().__init__(message)
        self.status = status
        self.url = url
        self.body = body


def normalize_chunky_endpoint(endpoint: str) -> str:
    cleaned = endpoint.strip().rstrip("/")
    if cleaned.lower().endswith("/v1"):
        cleaned = cleaned[:-3].rstrip("/")
    if not cleaned:
        raise ValueError("chunky endpoint URL must be non-empty")
    return cleaned


class ChunkyHTTPClient:
    """Thin Python HTTP client for ``chunky``'s native session & megachunk Neuralese bridge."""

    def __init__(
        self,
        endpoint: str,
        *,
        api_key: str | None = None,
        headers: dict[str, str] | None = None,
        timeout_s: float = 30.0,
    ):
        self.endpoint = normalize_chunky_endpoint(endpoint)
        self.api_key = api_key
        self.headers = dict(headers or {})
        self.timeout_s = float(timeout_s)

    def _request(self, method: str, path: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
        url = f"{self.endpoint}{path}"
        req_headers = dict(self.headers)
        if self.api_key and "authorization" not in {k.lower() for k in req_headers}:
            req_headers["Authorization"] = f"Bearer {self.api_key}"
        data: bytes | None = None
        if payload is not None:
            data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            req_headers["Content-Type"] = "application/json"

        req = urllib.request.Request(url, data=data, headers=req_headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=self.timeout_s) as resp:
                raw = resp.read().decode("utf-8")
                status = getattr(resp, "status", 200)
        except urllib.error.HTTPError as exc:
            body = exc.read().decode("utf-8", errors="replace")[:1000]
            raise ChunkyHTTPError(
                f"{method} {path} failed ({exc.code}): {body or exc.reason}",
                status=exc.code,
                url=url,
                body=body,
            ) from exc
        except urllib.error.URLError as exc:
            raise ChunkyHTTPError(f"{method} {path} transport error: {exc.reason}", url=url) from exc

        try:
            parsed = json.loads(raw)
        except ValueError as exc:
            raise ChunkyHTTPError(f"{method} {path} returned invalid JSON", status=status, url=url, body=raw[:1000]) from exc
        if not isinstance(parsed, dict):
            raise ChunkyHTTPError(f"{method} {path} returned non-object JSON", status=status, url=url, body=raw[:1000])
        return parsed

    def health(self) -> dict[str, Any]:
        """``GET /health``"""
        return self._request("GET", "/health")

    def create_session(self, opts: dict[str, Any] | None = None) -> dict[str, Any]:
        """``POST /v1/chunky/sessions`` -> ``{"session_id": "..."}``"""
        result = self._request("POST", "/v1/chunky/sessions", dict(opts or {}))
        if not isinstance(result.get("session_id"), str) or not result["session_id"]:
            raise ChunkyHTTPError("POST /v1/chunky/sessions returned no session_id")
        return result

    def fork_session(self, session_id: str) -> dict[str, Any]:
        """``POST /v1/chunky/sessions/{id}/fork`` -> ``{"session_id": "...", "parent_id": "..."}``"""
        if not session_id:
            raise ValueError("session_id must be non-empty")
        encoded = urllib.parse.quote(session_id, safe="")
        return self._request("POST", f"/v1/chunky/sessions/{encoded}/fork", {})

    def delete_session(self, session_id: str) -> dict[str, Any]:
        """``DELETE /v1/chunky/sessions/{id}`` -> ``{"ok": true}``"""
        if not session_id:
            raise ValueError("session_id must be non-empty")
        encoded = urllib.parse.quote(session_id, safe="")
        return self._request("DELETE", f"/v1/chunky/sessions/{encoded}")

    def prefill_megachunk(
        self,
        session_id: str,
        *,
        trace_text: str | None = None,
        prompt_text: str | None = None,
        encoded_megachunk: dict[str, Any] | None = None,
        return_tensors: bool = False,
        write_to_kb: bool = False,
    ) -> dict[str, Any]:
        """``POST /v1/chunky/sessions/{id}/prefill_megachunk`` (supports raw trace+goal OR encoded latent tensor)."""
        if not session_id:
            raise ValueError("session_id must be non-empty")
        if encoded_megachunk is not None:
            payload: dict[str, Any] = {
                "encoded_megachunk": encoded_megachunk,
                "write_to_kb": bool(write_to_kb),
            }
            if return_tensors:
                payload["return_tensors"] = True
        elif trace_text is not None:
            payload = {
                "trace_text": trace_text,
                "prompt_text": prompt_text or "",
                "return_tensors": bool(return_tensors),
                "write_to_kb": bool(write_to_kb),
            }
        else:
            raise ValueError("prefill_megachunk requires either trace_text or encoded_megachunk")
        encoded = urllib.parse.quote(session_id, safe="")
        return self._request("POST", f"/v1/chunky/sessions/{encoded}/prefill_megachunk", payload)

    def generate(
        self,
        session_id: str,
        *,
        user_text: str,
        max_chunks: int | None = None,
        return_tensors: bool | None = None,
        **extra: Any,
    ) -> dict[str, Any]:
        """``POST /v1/chunky/sessions/{id}/generate``"""
        if not session_id:
            raise ValueError("session_id must be non-empty")
        payload: dict[str, Any] = {**extra, "user_text": user_text}
        if max_chunks is not None:
            payload["max_chunks"] = int(max_chunks)
        if return_tensors is not None:
            payload["return_tensors"] = bool(return_tensors)
        encoded = urllib.parse.quote(session_id, safe="")
        return self._request("POST", f"/v1/chunky/sessions/{encoded}/generate", payload)

    def attach_local_kb(self, session_id: str, documents: list[dict[str, Any]]) -> dict[str, Any]:
        """``POST /v1/chunky/sessions/{id}/kb/attach``"""
        if not session_id:
            raise ValueError("session_id must be non-empty")
        serialized = [
            {
                "text": str(doc["text"]),
                "source_id": str(doc.get("source_id") or doc.get("sourceId") or f"doc-{idx + 1}"),
                **({"metadata": doc["metadata"]} if isinstance(doc.get("metadata"), dict) else {}),
            }
            for idx, doc in enumerate(documents)
        ]
        encoded = urllib.parse.quote(session_id, safe="")
        return self._request("POST", f"/v1/chunky/sessions/{encoded}/kb/attach", {"documents": serialized})

    def adapt_local(
        self,
        session_id: str,
        *,
        task_prompt: str,
        support_episodes: list[dict[str, Any]],
    ) -> dict[str, Any]:
        """``POST /v1/chunky/sessions/{id}/adapt/local``"""
        if not session_id:
            raise ValueError("session_id must be non-empty")
        encoded = urllib.parse.quote(session_id, safe="")
        return self._request(
            "POST",
            f"/v1/chunky/sessions/{encoded}/adapt/local",
            {"task_prompt": task_prompt, "support_episodes": list(support_episodes)},
        )


# ---------------------------------------------------------------------------
# Rollout Inspection CLI
# ---------------------------------------------------------------------------


def _iter_rollout_lines(path: Path) -> Iterator[str]:
    if str(path).endswith(".zst"):
        import zstandard

        with path.open("rb") as raw:
            with zstandard.ZstdDecompressor().stream_reader(raw) as reader:
                yield from io.TextIOWrapper(reader, encoding="utf-8")
    else:
        with path.open("r", encoding="utf-8") as handle:
            yield from handle


def inspect_rollouts_file(
    path: str | Path,
    *,
    verified_only: bool = True,
    tokens_per_megachunk_slot: int = DEFAULT_TOKENS_PER_MEGACHUNK_SLOT,
) -> dict[str, Any]:
    """Scan a ``rollouts.jsonl`` (or ``.jsonl.zst``) file and summarize extractable subagent megachunks."""
    file_path = Path(path)
    total_rollouts = 0
    verified_rollouts = 0
    rollouts_with_subagents = 0
    records: list[dict[str, Any]] = []

    for line in _iter_rollout_lines(file_path):
        stripped = line.strip()
        if not stripped:
            continue
        row = json.loads(stripped)
        total_rollouts += 1
        if is_verified_rollout(row):
            verified_rollouts += 1
        extracted = extract_subagent_megachunk_records(
            row,
            verified_only=verified_only,
            tokens_per_megachunk_slot=tokens_per_megachunk_slot,
        )
        if extracted:
            rollouts_with_subagents += 1
            records.extend(extracted)

    count = len(records)
    avg_trace_chars = round(sum(r["child_chars"] for r in records) / count, 2) if count else 0.0
    avg_token_estimate = round(sum(r["token_estimate"] for r in records) / count, 2) if count else 0.0
    total_tokens = sum(r["token_estimate"] for r in records)
    total_chunks = sum(r["estimated_megachunk_chunks"] for r in records)
    est_compression_ratio = round(total_tokens / total_chunks, 2) if total_chunks else 0.0

    return {
        "path": str(file_path),
        "verified_only": verified_only,
        "total_rollouts": total_rollouts,
        "verified_rollouts": verified_rollouts,
        "rollouts_with_subagents": rollouts_with_subagents,
        "subagent_megachunks": count,
        "avg_trace_chars": avg_trace_chars,
        "avg_token_estimate": avg_token_estimate,
        "estimated_compression_ratio": est_compression_ratio,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="NatLang <-> chunky subagent megachunk bridge utilities")
    parser.add_argument("--inspect-rollouts", metavar="PATH", help="Inspect a natlang.rollout/1 JSONL(.zst) file")
    parser.add_argument("--all", action="store_true", help="Include unverified rollouts as well as verified passes")
    parser.add_argument("--json", action="store_true", dest="as_json", help="Print JSON summary")
    args = parser.parse_args(argv)

    if not args.inspect_rollouts:
        parser.print_help()
        return 1

    stats = inspect_rollouts_file(args.inspect_rollouts, verified_only=not args.all)
    if args.as_json:
        print(json.dumps(stats, indent=2))
    else:
        print(f"Rollouts file: {stats['path']}")
        print(f"  Total rollouts:              {stats['total_rollouts']}")
        print(f"  Verified rollouts:           {stats['verified_rollouts']}")
        print(f"  Rollouts with subagents:     {stats['rollouts_with_subagents']}")
        print(f"  Extractable subagent chunks: {stats['subagent_megachunks']}")
        print(f"  Avg child trace chars:       {stats['avg_trace_chars']}")
        print(f"  Avg token estimate:          {stats['avg_token_estimate']}")
        print(f"  Est. compression ratio:      {stats['estimated_compression_ratio']}x")
    return 0


if __name__ == "__main__":
    sys.exit(main())
