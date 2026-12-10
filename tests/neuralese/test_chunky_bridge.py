from __future__ import annotations

import base64
import http.server
import json
import socketserver
import sys
import threading
import urllib.parse
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts" / "neuralese_data"))

import chunky_bridge as cb  # noqa: E402


def _make_nested_rollout(*, outcome: str = "task_success", reward: float | dict = 1.0) -> dict:
    """Build a realistic nested natlang.rollout/1 episode (root -> child -> grandchild)."""
    return {
        "schema": "natlang.rollout/1",
        "task_id": "incident-triage-42",
        "family": "ops_triage",
        "outcome": outcome,
        "reward": reward,
        "turns": [
            {
                "invocation_id": "inv-root",
                "parent_invocation": None,
                "invocation_role": "root",
                "function": "triageIncident",
                "definition_id": "ops/triage.nl",
                "experience_query": "Triage checkout 504 spike and isolate root cause",
                "messages": [
                    {"role": "system", "content": "HOST_SYSTEM_BOILERPLATE_DO_NOT_LEAK"},
                    {"role": "user", "content": "Diagnose incident checkout-504-spike"},
                ],
                "tools": None,
                "target": {
                    "role": "assistant",
                    "content": "Delegating to inspectService",
                    "tool_calls": [
                        {
                            "id": "call_root_1",
                            "type": "function",
                            "function": {"name": "eval", "arguments": json.dumps({"code": "await inspectService('payments')"})},
                        }
                    ],
                },
                "usage": {"completion_tokens": 24},
            },
            {
                "invocation_id": "inv-child-1",
                "parent_invocation": "inv-root",
                "invocation_role": "child",
                "function": "inspectService",
                "definition_id": "ops/inspectService.nl",
                "messages": [
                    {"role": "system", "content": "HOST_SYSTEM_BOILERPLATE_DO_NOT_LEAK"},
                    {"role": "user", "content": "Inspect service payments for 504 root cause"},
                ],
                "tools": None,
                "target": {
                    "role": "assistant",
                    "reasoning_content": "First fetch error logs and pool saturation.",
                    "content": "",
                    "tool_calls": [
                        {
                            "id": "call_c1_1",
                            "type": "function",
                            "function": {"name": "eval", "arguments": json.dumps({"code": "logs.tail('payments', 20)"})},
                        }
                    ],
                },
                "usage": {"completion_tokens": 35},
            },
            {
                "invocation_id": "inv-child-1",
                "parent_invocation": "inv-root",
                "invocation_role": "child",
                "function": "inspectService",
                "definition_id": "ops/inspectService.nl",
                "messages": [
                    {"role": "system", "content": "HOST_SYSTEM_BOILERPLATE_DO_NOT_LEAK"},
                    {"role": "user", "content": "Inspect service payments for 504 root cause"},
                    {"role": "tool", "name": "eval", "content": "pool_saturated=true wait_ms=5020"},
                ],
                "tools": None,
                "target": {
                    "role": "assistant",
                    "content": "Found connection pool exhaustion.",
                    "tool_calls": [
                        {
                            "id": "call_c1_2",
                            "type": "function",
                            "function": {
                                "name": "return_result",
                                "arguments": json.dumps({"status": "success", "value": {"service": "payments", "cause": "pool_exhausted"}}),
                            },
                        }
                    ],
                },
                "usage": {"completion_tokens": 28},
            },
            {
                "invocation_id": "inv-grandchild-1",
                "parent_invocation": "inv-child-1",
                "invocation_role": "child",
                "function": "parsePoolMetric",
                "definition_id": "ops/parsePoolMetric.nl",
                "messages": [
                    {"role": "system", "content": "HOST_SYSTEM_BOILERPLATE_DO_NOT_LEAK"},
                    {"role": "user", "content": "Parse wait_ms from metric line"},
                ],
                "tools": None,
                "target": {
                    "role": "assistant",
                    "content": "",
                    "tool_calls": [
                        {
                            "id": "call_gc_1",
                            "type": "function",
                            "function": {"name": "return", "arguments": json.dumps({"value": 5020})},
                        }
                    ],
                },
                "usage": {"completion_tokens": 12},
            },
        ],
    }


def test_extract_subagent_megachunk_records_nested_verified_and_filtering():
    verified_rollout = _make_nested_rollout(outcome="task_success", reward={"quality": 1.0, "passed": 1.0})
    records = cb.extract_subagent_megachunk_records(verified_rollout)
    assert len(records) == 2

    first, second = records
    assert first["parent_invocation_id"] == "inv-root"
    assert first["child_invocation_id"] == "inv-child-1"
    assert first["parent_function"] == "triageIncident"
    assert first["child_function"] == "inspectService"
    assert first["parent_goal"] == "Triage checkout 504 spike and isolate root cause"
    assert first["child_return_value"] == {"service": "payments", "cause": "pool_exhausted"}
    assert "HOST_SYSTEM_BOILERPLATE_DO_NOT_LEAK" not in first["child_trace_text"]
    assert "pool_saturated=true wait_ms=5020" in first["child_trace_text"]
    assert "First fetch error logs" in first["child_trace_text"]
    assert first["child_turns"] == 2
    assert first["token_estimate"] > 0
    assert first["reported_completion_tokens"] == 63

    # Nested grandchild -> child pair
    assert second["parent_invocation_id"] == "inv-child-1"
    assert second["child_invocation_id"] == "inv-grandchild-1"
    assert second["parent_goal"] == "Inspect service payments for 504 root cause"
    assert second["child_return_value"] == 5020
    assert second["token_estimate"] > 0

    # Unverified / failed rollouts are skipped by default, included when verified_only=False.
    failed_rollout = _make_nested_rollout(outcome="semantic_mismatch", reward=0.0)
    assert cb.extract_subagent_megachunk_records(failed_rollout) == []
    assert len(cb.extract_subagent_megachunk_records(failed_rollout, verified_only=False)) == 2


def test_inspect_rollouts_cli(tmp_path: Path, capsys: pytest.CaptureFixture[str]):
    rollouts_path = tmp_path / "rollouts.jsonl"
    rows = [
        _make_nested_rollout(outcome="task_success", reward=1.0),
        _make_nested_rollout(outcome="semantic_mismatch", reward=0.0),
    ]
    rollouts_path.write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")

    exit_code = cb.main(["--inspect-rollouts", str(rollouts_path), "--json"])
    assert exit_code == 0
    summary = json.loads(capsys.readouterr().out)
    assert summary["total_rollouts"] == 2
    assert summary["verified_rollouts"] == 1
    assert summary["rollouts_with_subagents"] == 1
    assert summary["subagent_megachunks"] == 2
    assert summary["avg_trace_chars"] > 0
    assert summary["avg_token_estimate"] > 0
    assert summary["estimated_compression_ratio"] >= 1.0


class _MockChunkyState:
    def __init__(self) -> None:
        self.requests: list[dict] = []
        self.sessions: dict[str, dict] = {}
        self.seq = 0
        self.mc_seq = 0


def _start_python_mock_chunky_server():
    state = _MockChunkyState()

    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, format: str, *args) -> None:  # noqa: A002
            pass

        def _send(self, code: int, payload: dict) -> None:
            raw = json.dumps(payload).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def _read_json(self) -> dict | None:
            length = int(self.headers.get("Content-Length") or 0)
            if not length:
                return None
            return json.loads(self.rfile.read(length).decode("utf-8"))

        def do_GET(self) -> None:  # noqa: N802
            state.requests.append({"method": "GET", "path": self.path, "body": None})
            if self.path == "/health":
                self._send(200, {"ok": True, "status": "ready"})
                return
            self._send(404, {"error": "not found"})

        def do_POST(self) -> None:  # noqa: N802
            body = self._read_json()
            state.requests.append({"method": "POST", "path": self.path, "body": body})
            if self.path == "/v1/chunky/sessions":
                state.seq += 1
                sid = f"py_sess_{state.seq}"
                state.sessions[sid] = {"deleted": False, "prefills": [], "kb": [], "adapt": []}
                self._send(200, {"session_id": sid})
                return

            parts = [urllib.parse.unquote(p) for p in self.path.strip("/").split("/")]
            if len(parts) >= 4 and parts[:3] == ["v1", "chunky", "sessions"]:
                sid = parts[3]
                sess = state.sessions.get(sid)
                if not sess or sess["deleted"]:
                    self._send(404, {"error": f"unknown session {sid}"})
                    return
                tail = "/".join(parts[4:])
                if tail == "fork":
                    state.seq += 1
                    child = f"py_sess_{state.seq}"
                    state.sessions[child] = {"deleted": False, "prefills": [], "kb": [], "adapt": []}
                    self._send(200, {"session_id": child, "parent_id": sid})
                    return
                if tail == "prefill_megachunk":
                    state.mc_seq += 1
                    sess["prefills"].append(body)
                    if body and "encoded_megachunk" in body:
                        chunks = body["encoded_megachunk"]["code_shape"][0]
                        enc = body["encoded_megachunk"]
                    else:
                        chunks = 2
                        enc = {
                            "code_b64": base64.b64encode(b"\x01" * 128).decode("ascii"),
                            "code_shape": [2, 8, 4],
                            "pooled_b64": base64.b64encode(b"\x02" * 16).decode("ascii"),
                            "pooled_shape": [2, 4],
                            "dtype": "bfloat16",
                        }
                    resp = {
                        "ok": True,
                        "megachunk_id": f"py_mc_{state.mc_seq}",
                        "chunks_added": chunks,
                        "compression_ratio": 24.5,
                    }
                    if body and (body.get("return_tensors") or "encoded_megachunk" in body):
                        resp["encoded_megachunk"] = enc
                    self._send(200, resp)
                    return
                if tail == "generate":
                    self._send(200, {
                        "text": f"generated:{body['user_text']}",
                        "tool_calls": [],
                        "chunks_generated": 2,
                        "stop_reason": "stop",
                    })
                    return
                if tail == "kb/attach":
                    sess["kb"].extend(body["documents"])
                    self._send(200, {"ok": True, "attached": len(body["documents"])})
                    return
                if tail == "adapt/local":
                    sess["adapt"].append(body)
                    self._send(200, {"ok": True, "episodes": len(body["support_episodes"])})
                    return
            self._send(404, {"error": f"unhandled {self.path}"})

        def do_DELETE(self) -> None:  # noqa: N802
            state.requests.append({"method": "DELETE", "path": self.path, "body": None})
            parts = [urllib.parse.unquote(p) for p in self.path.strip("/").split("/")]
            if len(parts) == 4 and parts[:3] == ["v1", "chunky", "sessions"]:
                sid = parts[3]
                sess = state.sessions.get(sid)
                if sess:
                    sess["deleted"] = True
                    self._send(200, {"ok": True})
                    return
            self._send(404, {"error": "unknown session"})

    class ReusableTCPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
        allow_reuse_address = True
        daemon_threads = True

    server = ReusableTCPServer(("127.0.0.1", 0), Handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return f"http://127.0.0.1:{port}", state, server


def test_chunky_http_client_roundtrip():
    endpoint, state, server = _start_python_mock_chunky_server()
    try:
        client = cb.ChunkyHTTPClient(f"{endpoint}/v1", api_key="py-key")
        assert client.endpoint == endpoint
        assert client.health()["ok"] is True

        created = client.create_session({"metadata": {"run": "test"}})
        sid = created["session_id"]
        assert sid == "py_sess_1"

        forked = client.fork_session(sid)
        child_sid = forked["session_id"]
        assert forked["parent_id"] == sid

        # Raw trace + prompt prefill returning encoded tensor
        raw_res = client.prefill_megachunk(
            sid,
            trace_text="Step 1 -> pool_exhausted",
            prompt_text="Triage 504 spike",
            return_tensors=True,
            write_to_kb=True,
        )
        assert raw_res["ok"] is True
        assert raw_res["megachunk_id"] == "py_mc_1"
        assert "encoded_megachunk" in raw_res

        # Direct encoded tensor handoff into forked session
        direct_res = client.prefill_megachunk(
            child_sid,
            encoded_megachunk=raw_res["encoded_megachunk"],
            write_to_kb=False,
        )
        assert direct_res["ok"] is True
        assert direct_res["chunks_added"] == 2
        assert state.sessions[child_sid]["prefills"][0]["encoded_megachunk"] == raw_res["encoded_megachunk"]

        gen = client.generate(sid, user_text="Final verdict?", max_chunks=4)
        assert gen["text"] == "generated:Final verdict?"

        kb = client.attach_local_kb(sid, [{"text": "Runbook note", "sourceId": "rb-1"}])
        assert kb["attached"] == 1
        assert state.sessions[sid]["kb"][0]["source_id"] == "rb-1"

        adapt = client.adapt_local(sid, task_prompt="Ops triage", support_episodes=[{"ok": True}])
        assert adapt["episodes"] == 1

        assert client.delete_session(child_sid)["ok"] is True
        assert client.delete_session(sid)["ok"] is True
        assert state.sessions[sid]["deleted"] is True

        with pytest.raises(cb.ChunkyHTTPError) as exc_info:
            client.fork_session(sid)
        assert exc_info.value.status == 404
    finally:
        server.shutdown()
        server.server_close()
