"""Targeted regression tests for the 2026-12-31 Engine Parity & True-Neuralese Protocol Audit."""

from __future__ import annotations

import json
import threading
import urllib.request
from types import SimpleNamespace

from natlang_neuralese.serve.append_only_renderer import AppendOnlySessionRenderer
from natlang_neuralese.serve.engine import Engine, GenerationRequest, Sequence
from natlang_neuralese.serve.http import serve
from natlang_neuralese.serve.sglang_actor import SglangEngine


class _SimpleChatMLTokenizer:
    SPECIALS = {
        "<|im_start|>": 100,
        "<|im_end|>": 101,
        "<think>": 102,
        "</think>": 103,
    }

    def __init__(self) -> None:
        self.all_special_tokens = list(self.SPECIALS.keys())
        self.all_special_ids = list(self.SPECIALS.values())
        self._rev = {v: k for k, v in self.SPECIALS.items()}

    def encode(self, text: str, add_special_tokens: bool = False) -> list[int]:
        del add_special_tokens
        out: list[int] = []
        i = 0
        while i < len(text):
            matched = False
            for tok, tid in self.SPECIALS.items():
                if text.startswith(tok, i):
                    out.append(tid)
                    i += len(tok)
                    matched = True
                    break
            if not matched:
                out.append(1000 + ord(text[i]))
                i += 1
        return out

    def decode(self, ids: list[int], skip_special_tokens: bool = False) -> str:
        parts: list[str] = []
        for tid in ids:
            if tid in self._rev:
                if not skip_special_tokens:
                    parts.append(self._rev[tid])
            elif tid >= 1000:
                parts.append(chr(tid - 1000))
        return "".join(parts)


def test_append_only_renderer_tito_close_turn_and_reasoning_alias_digest_parity() -> None:
    tok = _SimpleChatMLTokenizer()
    renderer = AppendOnlySessionRenderer(tok)

    msgs_t0 = [{"role": "user", "content": "Solve 6*7"}]
    prompt_t0 = renderer.render("sess-alias", msgs_t0)

    # Server builds assistant message with `reasoning_content` only, and calls record_assistant_reply(..., close_turn=True).
    sampled_body = [8801, 8802, 8803]
    server_msg = {"role": "assistant", "content": "42", "reasoning_content": "six times seven"}
    renderer.record_assistant_reply("sess-alias", sampled_body, assistant_message=server_msg, close_turn=True)

    # Client (ts-host chat-completion.ts) mirrors `reasoning_content` onto `reasoning` on turn t+1!
    client_echoed_msg = {
        "role": "assistant",
        "content": "42",
        "reasoning": "six times seven",
        "reasoning_content": "six times seven",
    }
    msgs_t1 = msgs_t0 + [client_echoed_msg, {"role": "user", "content": "Double it"}]
    prompt_t1 = renderer.render("sess-alias", msgs_t1)

    expected_closed_reply = sampled_body + [tok.SPECIALS["<|im_end|>"], 1000 + ord("\n")]
    assert prompt_t1[: len(prompt_t0)] == prompt_t0
    assert prompt_t1[len(prompt_t0) : len(prompt_t0) + len(expected_closed_reply)] == expected_closed_reply
    assert renderer.stats()["prefix_extensions"] == 1
    assert renderer.stats()["prefix_breaks"] == 0

    # When reply_ids already ends with <|im_end|>, close_turn=True appends only the trailing newline (never duplicates <|im_end|>).
    prompt_t2_base = renderer.render("sess-stop", msgs_t0)
    sampled_with_stop = [8810, 8811, tok.SPECIALS["<|im_end|>"]]
    renderer.record_assistant_reply("sess-stop", sampled_with_stop, assistant_message={"role": "assistant", "content": "ok"}, close_turn=True)
    prompt_t2 = renderer.render("sess-stop", msgs_t0 + [{"role": "assistant", "content": "ok"}, {"role": "user", "content": "next"}])
    expected_stop_closed = [8810, 8811, tok.SPECIALS["<|im_end|>"], 1000 + ord("\n")]
    assert prompt_t2[len(prompt_t2_base) : len(prompt_t2_base) + len(expected_stop_closed)] == expected_stop_closed


def test_engine_native_response_records_tito_reply_and_emits_sglang_position_memory_meta() -> None:
    tok = _SimpleChatMLTokenizer()
    renderer = AppendOnlySessionRenderer(tok)

    eng = object.__new__(Engine)
    eng.tokenizer = tok
    eng.model_name = "native-lfm3"
    eng.session_renderer = renderer
    eng.position_memory = None
    eng.sglang_position_memory_active = True
    eng.sglang_position_memory_info = {"ffn_lora_active": True, "ffn_lora_rank": 16}

    msgs_t0 = [{"role": "user", "content": "Hi"}]
    prompt_t0 = renderer.render("sess-eng-1", msgs_t0)

    req = GenerationRequest(messages=msgs_t0, session_id="sess-eng-1", temperature=0.0)
    req.request_id = "chatcmpl-test-1"
    seq = Sequence(req, None)
    seq.items = [1000 + ord("O"), 1000 + ord("K")]
    seq.finish_reason = "stop"
    seq.prompt_positions = len(prompt_t0)
    seq.generated_positions = 2

    resp = eng._native_response(seq)
    assert resp["choices"][0]["message"]["content"] == "OK"
    assert resp["x_natlang_position_memory"]["position_memory_active"] is True
    assert resp["x_natlang_position_memory"]["backend"] == "sglang"
    assert resp["x_natlang_position_memory"]["ffn_lora_active"] is True
    assert resp["x_natlang_position_memory"]["ffn_lora_rank"] == 16

    # Next turn must reuse exact sampled IDs [ord('O'), ord('K'), <|im_end|>, '\n'] with zero prefix breaks!
    msgs_t1 = msgs_t0 + [resp["choices"][0]["message"], {"role": "user", "content": "Again"}]
    prompt_t1 = renderer.render("sess-eng-1", msgs_t1)
    expected_reply = [1000 + ord("O"), 1000 + ord("K"), tok.SPECIALS["<|im_end|>"], 1000 + ord("\n")]
    assert prompt_t1[: len(prompt_t0)] == prompt_t0
    assert prompt_t1[len(prompt_t0) : len(prompt_t0) + len(expected_reply)] == expected_reply
    assert renderer.stats()["prefix_extensions"] == 1
    assert renderer.stats()["prefix_breaks"] == 0


def test_sglang_position_memory_health_preserves_lattice_backend_and_http_info_capabilities() -> None:
    # 1. SglangEngine.position_memory_health preserves lattice backend when running on native fallback.
    sgl = object.__new__(SglangEngine)
    sgl._sglang_lock = threading.Lock()
    sgl.sglang_url = ""
    sgl.sglang_position_memory_active = False
    sgl.sglang_position_memory_info = None
    sgl.position_memory = SimpleNamespace(
        kv_editor_active=True,
        kv_prefix_tokens=4,
        control_projector_active=True,
        health_payload=lambda: {
            "position_memory_active": True,
            "backend": "lattice",
            "lattice_memory_active": True,
            "ffn_lora_active": True,
            "kv_editor_active": True,
            "kv_prefix_tokens": 4,
            "kv_editor_delta_norm": 0.12,
            "kv_editor_prefix_norm": 0.08,
            "control_projector_active": True,
            "control_projector_norm": 0.15,
            "memory_token_reader_active": True,
            "position_memory_hits": 7,
        },
    )
    # When native runtime activates kv_editor or control_projector unsupported by SGLang worker, route to native fallback.
    sgl.sglang_position_memory_supported = True
    sgl.sglang_position_memory_active = True
    assert sgl._sglang_serves_position_memory() is False
    sgl.sglang_position_memory_active = False

    pm_health = sgl.position_memory_health()
    assert pm_health is not None
    assert pm_health["backend"] == "lattice"
    assert pm_health["kb_backend"] == "lattice"
    assert pm_health["engine_backend"] == "native"
    assert pm_health["lattice_memory_active"] is True
    assert pm_health["kv_editor_active"] is True
    assert pm_health["kv_prefix_tokens"] == 4
    assert pm_health["control_projector_active"] is True

    # 2. HTTP /v1/neuralese/info advertises lattice, mtr, and append-only capabilities + renderer stats.
    tok = _SimpleChatMLTokenizer()
    renderer = AppendOnlySessionRenderer(tok)
    fake_engine = SimpleNamespace(
        dialect="native-state/lfm3",
        width=2048,
        native_dtype="bfloat16",
        store=SimpleNamespace(directory=None, hold=lambda *a, **k: None),
        max_block=64,
        context=32768,
        prompt_rendering="full",
        checkpoint_sha256="a" * 64,
        embedding_weight_sha256="b" * 64,
        native_identity={"checkpoint_sha256": "a" * 64},
        model_config={"architecture": "lfm3", "tokenizer_fingerprint": "c" * 64},
        role_tokens=SimpleNamespace(ids=[1, 2, 3, 4]),
        model_name="native-lfm3",
        vision_bridge=None,
        position_memory_health=lambda: pm_health,
        session_renderer=renderer,
    )
    server = serve(fake_engine, host="127.0.0.1", port=0)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        port = server.server_address[1]
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/v1/neuralese/info", timeout=5) as resp:
            info = json.loads(resp.read().decode("utf-8"))
        caps = set(info["capabilities"])
        assert "native.position-memory" in caps
        assert "native.position-memory.ffn-hyperlora" in caps
        assert "native.position-memory.kv-editor" in caps
        assert "native.position-memory.control-projector" in caps
        assert "native.position-memory.lattice" in caps
        assert "native.position-memory.mtr" in caps
        assert "native.append-only" in caps
        assert isinstance(info["append_only_renderer"], dict)
        assert info["native.images"] is False
    finally:
        server.shutdown()
        server.server_close()
