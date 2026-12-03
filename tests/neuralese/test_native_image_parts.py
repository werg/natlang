"""Tests for inline `image_url` content-part parsing and capability gating in `natlang_neuralese.serve`."""

from __future__ import annotations

import base64
import json
import threading
import urllib.error
import urllib.request
from concurrent.futures import Future
from http.server import ThreadingHTTPServer
from types import SimpleNamespace

import pytest
import torch

from natlang_neuralese.serve.chat import (
    ParsedImagePart,
    RequestError,
    extract_image_parts,
    parse_image_url_part,
    render_messages,
)
from natlang_neuralese.serve.http import make_handler


PNG_BYTES = (
    b"\x89PNG\r\n\x1a\n"
    b"\x00\x00\x00\rIHDR"
    b"\x00\x00\x00\x10\x00\x00\x00\x08\x08\x02\x00\x00\x00"
)
PNG_DATA_URL = "data:image/png;base64," + base64.b64encode(PNG_BYTES).decode("ascii")


def test_parse_and_extract_image_url_parts():
    part = {"type": "image_url", "image_url": {"url": PNG_DATA_URL, "detail": "high"}}
    parsed = parse_image_url_part(part, message_index=0, part_index=1)
    assert isinstance(parsed, ParsedImagePart)
    assert parsed.mime_type == "image/png"
    assert parsed.data == PNG_BYTES
    assert parsed.detail == "high"
    assert parsed.message_index == 0
    assert parsed.part_index == 1

    # String shorthand also supported
    shorthand = parse_image_url_part({"type": "image_url", "image_url": PNG_DATA_URL})
    assert shorthand.mime_type == "image/png"
    assert shorthand.data == PNG_BYTES

    messages = [
        {"role": "user", "content": [{"type": "text", "text": "const img = "}, part, {"type": "text", "text": ";"}]},
        {
            "role": "assistant",
            "tool_calls": [
                {
                    "id": "c1",
                    "type": "function",
                    "function": {
                        "name": "eval",
                        "arguments": [{"type": "text", "text": '{"code":"x = '}, part, {"type": "text", "text": '"}'}],
                    },
                }
            ],
        },
    ]
    extracted = extract_image_parts(messages)
    assert len(extracted) == 2
    assert extracted[0].data == PNG_BYTES
    assert extracted[1].data == PNG_BYTES


@pytest.mark.parametrize(
    "bad_part",
    [
        {"type": "image_url", "image_url": {"url": "https://example.com/a.png"}},
        {"type": "image_url", "image_url": {"url": "data:text/plain;base64,SGVsbG8="}},
        {"type": "image_url", "image_url": {"url": "data:image/png;base64,!!!not-base64!!!"}},
        {"type": "image_url", "image_url": {"url": "data:image/png;base64,"}},
        {"type": "image_url", "image_url": {"url": PNG_DATA_URL, "detail": "ultra"}},
        {"type": "image_url", "image_url": 123},
    ],
)
def test_parse_image_url_part_rejects_malformed_inputs(bad_part):
    with pytest.raises(RequestError) as exc_info:
        parse_image_url_part(bad_part)
    assert exc_info.value.code == "native-bad-image-part"
    assert exc_info.value.status == 400


def test_render_messages_preserves_inline_image_and_native_state_positions():
    block_id = "nzs1_" + "a" * 52
    messages = [
        {
            "role": "user",
            "content": [
                {"type": "text", "text": "const img: Image = "},
                {"type": "image_url", "image_url": {"url": PNG_DATA_URL}},
                {"type": "text", "text": "; const note = "},
                {"type": "native_state", "id": block_id},
                {"type": "text", "text": ";"},
            ],
        }
    ]

    def fake_template(plain, _tools):
        return "".join(f"<{m['role']}>{m['content']}</{m['role']}>" for m in plain)

    rendered = render_messages(messages, None, fake_template)
    assert rendered.blocks == [block_id]
    assert len(rendered.images) == 1
    assert rendered.images[0].mime_type == "image/png"
    assert rendered.images[0].data == PNG_BYTES
    assert rendered.segments == [
        "<user>const img: Image = ",
        ("image", 0),
        "; const note = ",
        0,
        ";</user>",
    ]


class _StubEngine:
    def __init__(self, vision_bridge=None):
        self.dialect = "native-state/lfm3"
        self.width = 64
        self.max_block = 32
        self.context = 4096
        self.model_name = "lfm3-stub"
        self.prompt_rendering = "full"
        self.checkpoint_sha256 = "a" * 64
        self.embedding_weight_sha256 = "b" * 64
        self.model_config = {"architecture": "lfm3", "tokenizer_fingerprint": "c" * 64}
        self.native_identity = {
            "architecture": "lfm3",
            "checkpoint_sha256": self.checkpoint_sha256,
            "tokenizer_fingerprint": "c" * 64,
            "embedding_weight_sha256": self.embedding_weight_sha256,
        }
        self.backbone = SimpleNamespace(embedding_weight=torch.zeros(4, 64, dtype=torch.bfloat16))
        self.store = SimpleNamespace(directory=None)
        self.role_tokens = SimpleNamespace(ids=(1, 2, 3, 4))
        self.vision_bridge = vision_bridge
        self.submitted = []

    def template_kwargs(self, raw):
        return raw

    def submit(self, request):
        self.submitted.append(request)
        fut = Future()
        fut.set_result(
            {
                "id": "chatcmpl-stub",
                "object": "chat.completion",
                "created": 0,
                "model": self.model_name,
                "choices": [{"index": 0, "message": {"role": "assistant", "content": "ok"}, "finish_reason": "stop"}],
                "usage": {"prompt_tokens": 4, "completion_tokens": 1, "total_tokens": 5},
            }
        )
        return fut


def _start_server(engine):
    server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(engine))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, f"http://127.0.0.1:{server.server_port}"


def _http_json(url: str, body: dict | None = None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(
        url,
        data=data,
        headers={"content-type": "application/json"} if data is not None else {},
        method="POST" if data is not None else "GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read().decode("utf-8"))


def test_http_info_and_chat_gate_native_images_without_vision_bridge():
    engine = _StubEngine(vision_bridge=None)
    server, base = _start_server(engine)
    try:
        status, info = _http_json(f"{base}/v1/neuralese/info")
        assert status == 200
        assert info["native.images"] is False
        assert "native.images" not in info["capabilities"]

        # Valid image_url rejected with HTTP 501 native-images-unavailable
        image_messages = [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": "Inspect: "},
                    {"type": "image_url", "image_url": {"url": PNG_DATA_URL}},
                ],
            }
        ]
        status, err = _http_json(f"{base}/v1/chat/completions", {"messages": image_messages})
        assert status == 501
        assert err["error"]["code"] == "native-images-unavailable"

        # Malformed image_url rejected with HTTP 400 native-bad-image-part
        bad_messages = [{"role": "user", "content": [{"type": "image_url", "image_url": {"url": "http://bad"}}]}]
        status, err = _http_json(f"{base}/v1/chat/completions", {"messages": bad_messages})
        assert status == 400
        assert err["error"]["code"] == "native-bad-image-part"

        # Decision and score endpoints also enforce native-images-unavailable
        status, err = _http_json(f"{base}/v1/neuralese/decide", {"messages": image_messages, "options": ["yes", "no"]})
        assert status == 501
        assert err["error"]["code"] == "native-images-unavailable"

        status, err = _http_json(
            f"{base}/v1/natlang/score",
            {"items": [{"messages": image_messages, "continuations": ["yes", "no"]}]},
        )
        assert status == 501
        assert err["error"]["code"] == "native-images-unavailable"
        assert len(engine.submitted) == 0
    finally:
        server.shutdown()
        server.server_close()


def test_http_info_and_chat_accept_images_when_vision_bridge_is_loaded():
    class _StubVisionBridge:
        def encode_image(self, data: bytes, *, mime_type: str):
            return {"mime_type": mime_type, "bytes": len(data)}

    engine = _StubEngine(vision_bridge=_StubVisionBridge())
    server, base = _start_server(engine)
    try:
        status, info = _http_json(f"{base}/v1/neuralese/info")
        assert status == 200
        assert info["native.images"] is True
        assert "native.images" in info["capabilities"]

        image_messages = [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": "const img = "},
                    {"type": "image_url", "image_url": {"url": PNG_DATA_URL}},
                ],
            }
        ]
        status, resp = _http_json(f"{base}/v1/chat/completions", {"messages": image_messages})
        assert status == 200
        assert resp["choices"][0]["message"]["content"] == "ok"
        assert len(engine.submitted) == 1
        assert len(engine.submitted[0].images) == 1
        assert engine.submitted[0].images[0].mime_type == "image/png"
        assert engine.submitted[0].images[0].data == PNG_BYTES
    finally:
        server.shutdown()
        server.server_close()
