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


def _ppm_bytes(rgb_chw: torch.Tensor) -> bytes:
    assert rgb_chw.dtype == torch.uint8 and rgb_chw.ndim == 3 and rgb_chw.shape[0] == 3
    _, h, w = rgb_chw.shape
    header = f"P6\n{w} {h}\n255\n".encode("ascii")
    payload = rgb_chw.permute(1, 2, 0).contiguous().numpy().tobytes()
    return header + payload


def _ppm_data_url(rgb_chw: torch.Tensor) -> str:
    return "data:image/x-portable-pixmap;base64," + base64.b64encode(_ppm_bytes(rgb_chw)).decode("ascii")


def _build_tiny_lfm3_engine(*, vision_bridge=None, context: int = 128, prefill_tokens: int = 64):
    from tokenizers import Tokenizer
    from tokenizers.models import WordLevel
    from tokenizers.pre_tokenizers import WhitespaceSplit
    from transformers import PreTrainedTokenizerFast

    from natlang_neuralese.data.text_corpus import tokenizer_fingerprint
    from natlang_neuralese.model.native_model import native_identity
    from natlang_neuralese.model.shared_state import ROLE_MARKERS, RoleTokens, SharedStateModel
    from natlang_neuralese.serve.engine import Engine
    from natlang_neuralese.serve.store import TensorStore
    from test_lfm3_port import tiny_lfm3

    port = tiny_lfm3(seed=31)
    model = SharedStateModel(port, (60, 61, 62, 63), rank=4).eval()
    for parameter in model.parameters():
        parameter.requires_grad_(False)

    vocab = {f"t{i}": i for i in range(port.embedding_weight.shape[0])}
    for marker, tok_id in zip(ROLE_MARKERS, model.marker_ids):
        del vocab[f"t{tok_id}"]
        vocab[marker] = tok_id
    for spelling, tok_id in (("<|im_start|>", 4), ("<|im_end|>", 10), ("user", 11), ("assistant", 12)):
        del vocab[f"t{tok_id}"]
        vocab[spelling] = tok_id
    raw_tok = Tokenizer(WordLevel(vocab, unk_token="t0"))
    raw_tok.pre_tokenizer = WhitespaceSplit()
    tokenizer = PreTrainedTokenizerFast(
        tokenizer_object=raw_tok,
        unk_token="t0",
        bos_token="t1",
        eos_token="t2",
        pad_token="t3",
        additional_special_tokens=list(ROLE_MARKERS) + ["<|im_start|>", "<|im_end|>"],
    )
    tokenizer.chat_template = (
        "{% for message in messages %}<|im_start|> {{ message['role'] }} "
        "{% if message['role'] == 'assistant' and message.get('reasoning_content') %}{{ message['reasoning_content'] }} {% endif %}"
        "{{ message['content'] }} <|im_end|> {% endfor %}"
        "{% if add_generation_prompt %}<|im_start|> assistant {% endif %}"
    )
    config = {"architecture": port.config.model_type, "tokenizer_fingerprint": tokenizer_fingerprint(tokenizer)}
    identity = native_identity(model, config, checkpoint_sha256="1" * 64)
    engine = Engine(
        port,
        tokenizer,
        TensorStore(),
        f"native-state/{config['architecture']}",
        device="cpu",
        prefill_tokens=prefill_tokens,
        context=context,
        shared_model=model,
        role_tokens=RoleTokens(*model.marker_ids),
        model_config=config,
        checkpoint_sha256=identity["checkpoint_sha256"],
        embedding_weight_sha256=identity["embedding_weight_sha256"],
        vision_bridge=vision_bridge,
    )
    engine.native_identity = identity
    return engine


def _build_tiny_real_vision_bridge(text_hidden: int = 32):
    from natlang_neuralese.vision import Lfm3VisionBridge
    from test_vision_bridge import _TinyProjector, _TinyVisionTower

    torch.manual_seed(17)
    patch_dim = 3 * 2 * 16 * 16
    cfg = SimpleNamespace(
        image_token_id=8,
        vision_start_token_id=6,
        vision_end_token_id=7,
        video_token_id=9,
        vision_config=SimpleNamespace(
            patch_size=16,
            spatial_merge_size=2,
            temporal_patch_size=2,
            min_pixels=4096,
            max_pixels=64 * 64,
        ),
        text_config=SimpleNamespace(hidden_size=text_hidden),
    )
    vt = _TinyVisionTower(patch_dim=patch_dim, hidden=16, num_layers=2).to(dtype=torch.float32)
    proj = _TinyProjector(vision_hidden=16, merge_size=2, proj_hidden=24, text_hidden=text_hidden).to(dtype=torch.float32)
    return Lfm3VisionBridge(
        vt,
        proj,
        cfg,
        base_vl_model="mock/LFM3-VL-tiny",
        trainable_mode="frozen",
        projector_dtype=torch.float32,
    )


def test_engine_end_to_end_vision_bridge_chat_logits_text_invariance_and_overflow():
    from natlang_neuralese.serve.engine import GenerationRequest, Sequence

    bridge = _build_tiny_real_vision_bridge(text_hidden=32)
    engine_with = _build_tiny_lfm3_engine(vision_bridge=bridge, context=128, prefill_tokens=64)
    engine_without = _build_tiny_lfm3_engine(vision_bridge=None, context=128, prefill_tokens=64)
    engine_chunked = _build_tiny_lfm3_engine(vision_bridge=bridge, context=128, prefill_tokens=2)

    img_a = torch.full((3, 64, 64), 32, dtype=torch.uint8)
    img_b = torch.full((3, 64, 64), 220, dtype=torch.uint8)
    img_b[:, :32, :32] = 10
    url_a = _ppm_data_url(img_a)
    url_b = _ppm_data_url(img_b)

    # 1. Text-only invariance: bit-identical logits with vs without vision_bridge (max_diff == 0.0).
    text_messages = [{"role": "user", "content": "t15 t16 t17"}]
    req_text = GenerationRequest(messages=text_messages, max_tokens=2, temperature=0.0)
    seq_with_text = Sequence(req_text, None, prompt_plan=engine_with._prompt_plan(text_messages, None))
    seq_without_text = Sequence(req_text, None, prompt_plan=engine_without._prompt_plan(text_messages, None))
    with torch.inference_mode():
        engine_with._native_prefill(seq_with_text)
        engine_without._native_prefill(seq_without_text)
    assert torch.equal(seq_with_text.logits, seq_without_text.logits)
    assert (seq_with_text.logits - seq_without_text.logits).abs().max().item() == 0.0

    # 2. Direct prefill with two different images produces different next-token logits, exact position accounting,
    #    and identical logits under chunked prefill (prefill_tokens=2 vs 64).
    msg_a = [
        {
            "role": "user",
            "content": [
                {"type": "text", "text": "t15 "},
                {"type": "image_url", "image_url": {"url": url_a}},
                {"type": "text", "text": " t16"},
            ],
        }
    ]
    msg_b = [
        {
            "role": "user",
            "content": [
                {"type": "text", "text": "t15 "},
                {"type": "image_url", "image_url": {"url": url_b}},
                {"type": "text", "text": " t16"},
            ],
        }
    ]
    req_a = GenerationRequest(messages=msg_a, max_tokens=2, temperature=0.0, rl_capture=True, native_recording=True)
    req_b = GenerationRequest(messages=msg_b, max_tokens=2, temperature=0.0)
    plan_a = engine_with._prompt_plan(msg_a, None)
    plan_b = engine_with._prompt_plan(msg_b, None)
    text_only_tok_count = sum(len(v) for k, v in plan_a if k == "tokens")

    seq_a = Sequence(req_a, None, prompt_plan=plan_a)
    seq_b = Sequence(req_b, None, prompt_plan=plan_b)
    seq_a_chunked = Sequence(req_a, None, prompt_plan=engine_chunked._prompt_plan(msg_a, None))
    with torch.inference_mode():
        engine_with._native_prefill(seq_a)
        engine_with._native_prefill(seq_b)
        engine_chunked._native_prefill(seq_a_chunked)

    # 64x64 with patch=16, merge=2 -> 4 image embeddings + vision_start + vision_end = 6 vision positions.
    expected_positions = text_only_tok_count + 6
    assert seq_a.prompt_positions == expected_positions
    assert seq_a.native_own_position == expected_positions
    assert engine_with.prompt_positions(msg_a, None) == expected_positions
    assert (seq_a.logits - seq_b.logits).abs().max().item() > 1e-4
    torch.testing.assert_close(seq_a_chunked.logits, seq_a.logits, atol=1e-5, rtol=1e-5)

    vision_rl_segments = [seg for seg in seq_a.native_rl_prompt if seg.get("kind") == "vision_embeddings"]
    assert len(vision_rl_segments) == 1
    assert vision_rl_segments[0]["token_count"] == 6
    assert vision_rl_segments[0]["image_token_count"] == 4
    assert vision_rl_segments[0]["vision_start_token_id"] == 6
    assert vision_rl_segments[0]["vision_end_token_id"] == 7
    assert vision_rl_segments[0]["grid_thw"] == [1, 4, 4]
    json.dumps(seq_a.native_rl_prompt)

    # 3. End-to-end HTTP /v1/neuralese/info, /v1/chat/completions, and /v1/neuralese/decide.
    engine_with.start()
    server, base = _start_server(engine_with)
    try:
        status, info = _http_json(f"{base}/v1/neuralese/info")
        assert status == 200
        assert info["native.images"] is True
        assert "native.images" in info["capabilities"]

        status, resp = _http_json(
            f"{base}/v1/chat/completions",
            {
                "messages": msg_a,
                "max_tokens": 2,
                "temperature": 0.0,
                "x_natlang_native_recording": True,
            },
        )
        assert status == 200
        assert resp["usage"]["prompt_tokens"] == expected_positions
        capture_segments = resp["x_natlang_rl_capture"]["prompt"]
        assert any(seg.get("kind") == "vision_embeddings" and seg["token_count"] == 6 for seg in capture_segments)

        # Decision scoring with inline images also works and distinguishes the two images.
        status_da, dec_a = _http_json(f"{base}/v1/neuralese/decide", {"messages": msg_a, "options": ["t15", "t16"]})
        status_db, dec_b = _http_json(f"{base}/v1/neuralese/decide", {"messages": msg_b, "options": ["t15", "t16"]})
        assert status_da == 200 and status_db == 200
        assert dec_a["log_probs"] != dec_b["log_probs"]

        # Context overflow fails cleanly with 400 context-length.
        prev_ctx = engine_with.context
        engine_with.context = text_only_tok_count + 3
        try:
            status_ov, err_ov = _http_json(f"{base}/v1/chat/completions", {"messages": msg_a, "max_tokens": 2})
            assert status_ov == 400
            assert err_ov["error"]["code"] == "context-length"
        finally:
            engine_with.context = prev_ctx
    finally:
        server.shutdown()
        server.server_close()
        engine_with.stop()


def test_engine_preserves_legacy_native_state_id_image_bridge_payload():
    from natlang_neuralese.serve.engine import GenerationRequest, Sequence

    engine = _build_tiny_lfm3_engine(vision_bridge=None, context=128)
    written = engine.native_write_text("t15 t16")
    state_id = written["id"]

    for payload in (state_id, {"id": state_id}):
        engine.vision_bridge = SimpleNamespace(encode_image=lambda _raw, *, mime_type=None, _p=payload: _p)
        messages = [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": "t17 "},
                    {"type": "image_url", "image_url": {"url": PNG_DATA_URL}},
                ],
            }
        ]
        req = GenerationRequest(messages=messages, max_tokens=2, temperature=0.0)
        seq = Sequence(req, None, prompt_plan=engine._prompt_plan(messages, None))
        with torch.inference_mode():
            engine._native_prefill(seq)
        assert any(imp["id"] == state_id for imp in seq.native_imports)


def test_serve_native_checkpoint_vision_bridge_flags_and_sglang_fail_closed(tmp_path):
    import os
    import subprocess
    import sys
    from pathlib import Path

    repo = Path(__file__).resolve().parents[2]
    scripts_dir = str(repo / "scripts" / "neuralese_data")
    if scripts_dir not in sys.path:
        sys.path.insert(0, scripts_dir)
    import serve_native_checkpoint as snc

    fake_ckpt = tmp_path / "ckpt.pt"
    fake_ckpt.write_bytes(b"ckpt")
    fake_bridge = tmp_path / "vision-bridge.pt"
    fake_bridge.write_bytes(b"bridge")

    parser = snc.build_parser()
    parsed = parser.parse_args(
        [
            "--checkpoint",
            str(fake_ckpt),
            "--checkpoint-sha256",
            "0" * 64,
            "--engine",
            "native",
            "--vision-bridge",
            str(fake_bridge),
            "--vl-base",
            str(tmp_path),
            "--vision-bridge-strict-sha",
        ]
    )
    assert parsed.vision_bridge == fake_bridge
    assert parsed.vl_base == tmp_path
    assert parsed.vision_bridge_strict_sha is True

    sglang_args = parser.parse_args(
        [
            "--checkpoint",
            str(fake_ckpt),
            "--checkpoint-sha256",
            "0" * 64,
            "--engine",
            "sglang",
            "--vision-bridge",
            str(fake_bridge),
        ]
    )
    with pytest.raises(ValueError, match="SGLang multimodal vision bridge forwarding is not yet wired"):
        snc.load_vision_bridge_for_args(sglang_args)

    env = {**os.environ, "CUDA_VISIBLE_DEVICES": ""}
    proc = subprocess.run(
        [
            sys.executable,
            str(repo / "scripts" / "neuralese_data" / "serve_native_checkpoint.py"),
            "--checkpoint",
            str(fake_ckpt),
            "--checkpoint-sha256",
            "0" * 64,
            "--engine",
            "sglang",
            "--vision-bridge",
            str(fake_bridge),
        ],
        capture_output=True,
        text=True,
        env=env,
        timeout=30,
    )
    assert proc.returncode == 2
    assert "SGLang multimodal vision bridge forwarding is not yet wired" in proc.stderr


def test_engine_visual_gated_lora_strict_multimodal_activation_batched_isolation_and_bit_exact_text(tmp_path):
    from natlang_neuralese.serve import configure_native_prefix_cache
    from natlang_neuralese.serve.engine import GenerationRequest, Sequence
    from natlang_neuralese.serve.native_learning import decide_native
    from natlang_neuralese.vision import Lfm3VisionBridge, VisualGatedLoRALinear
    from test_vision_bridge import _TinyProjector, _TinyVisionTower

    # 1. Build a visual-LoRA bridge with large randomized A & B, save to vision-bridge.pt, then load into a fresh
    #    frozen bridge (matching the exact `serve_native_checkpoint.py` load order before Engine.__init__).
    proj_only_bridge = _build_tiny_real_vision_bridge(text_hidden=32)

    engine_seed = _build_tiny_lfm3_engine(vision_bridge=None, context=128, prefill_tokens=64)
    torch.manual_seed(17)
    patch_dim = 3 * 2 * 16 * 16
    cfg = SimpleNamespace(
        image_token_id=8,
        vision_start_token_id=6,
        vision_end_token_id=7,
        video_token_id=9,
        vision_config=SimpleNamespace(
            patch_size=16,
            spatial_merge_size=2,
            temporal_patch_size=2,
            min_pixels=4096,
            max_pixels=64 * 64,
        ),
        text_config=SimpleNamespace(hidden_size=32),
    )
    bridge_src = Lfm3VisionBridge(
        _TinyVisionTower(patch_dim=patch_dim, hidden=16, num_layers=2).to(dtype=torch.float32),
        _TinyProjector(vision_hidden=16, merge_size=2, proj_hidden=24, text_hidden=32).to(dtype=torch.float32),
        cfg,
        base_vl_model="mock/LFM3-VL-tiny",
        trainable_mode="frozen",
        projector_dtype=torch.float32,
        visual_lora_rank=4,
        visual_lora_alpha=16.0,
    )
    # Copy exact projector/vision weights from proj_only_bridge so the ONLY difference is visual LoRA.
    bridge_src.vision_tower.load_state_dict(proj_only_bridge.vision_tower.state_dict(), strict=True)
    bridge_src.multi_modal_projector.load_state_dict(proj_only_bridge.multi_modal_projector.state_dict(), strict=True)
    bridge_src.attach_visual_lora(engine_seed.backbone.hf, trainable=False, use_native_linear=True)
    torch.manual_seed(123)
    with torch.no_grad():
        for adapter in bridge_src.visual_lora_adapters.values():
            adapter.lora_A.copy_(torch.randn_like(adapter.lora_A) * 2.5)
            adapter.lora_B.copy_(torch.randn_like(adapter.lora_B) * 2.5)

    ckpt_path = tmp_path / "vision-bridge.pt"
    bridge_src.save_checkpoint(ckpt_path, target_policy_sha256="1" * 64, step=10, save_dtype=torch.float32)

    bridge_loaded = _build_tiny_real_vision_bridge(text_hidden=32)
    bridge_loaded.load_checkpoint(ckpt_path, expected_policy_sha256="1" * 64, strict_policy_sha=True)
    assert bridge_loaded.has_visual_lora is True
    assert bridge_loaded.visual_lora_rank == 4

    engine_vlora = _build_tiny_lfm3_engine(vision_bridge=bridge_loaded, context=128, prefill_tokens=64)
    engine_proj = _build_tiny_lfm3_engine(vision_bridge=proj_only_bridge, context=128, prefill_tokens=64)
    engine_plain = _build_tiny_lfm3_engine(vision_bridge=None, context=128, prefill_tokens=64)
    configure_native_prefix_cache(engine_vlora, budget_gb=0.05, block=4)

    assert any(isinstance(m, VisualGatedLoRALinear) for m in engine_vlora.backbone.hf.modules())
    assert bridge_loaded.visual_lora_enabled is False

    img = torch.full((3, 64, 64), 180, dtype=torch.uint8)
    img[:, :32, :32] = 20
    img_url = _ppm_data_url(img)
    text_messages = [{"role": "user", "content": "t15 t16 t17 t18"}]
    vis_messages = [
        {
            "role": "user",
            "content": [
                {"type": "text", "text": "t15 t16 "},
                {"type": "image_url", "image_url": {"url": img_url}},
                {"type": "text", "text": " t17"},
            ],
        }
    ]

    # 2. Run a multimodal prefill FIRST (with prefix cache enabled), then verify text-only prefill is BIT-EXACT (0.0).
    seq_vis_vlora = Sequence(
        GenerationRequest(messages=vis_messages, max_tokens=3, temperature=0.0),
        Future(),
        prompt_plan=engine_vlora._prompt_plan(vis_messages, None),
    )
    seq_vis_proj = Sequence(
        GenerationRequest(messages=vis_messages, max_tokens=3, temperature=0.0),
        Future(),
        prompt_plan=engine_proj._prompt_plan(vis_messages, None),
    )
    with torch.inference_mode():
        engine_vlora._native_prefill(seq_vis_vlora)
        engine_proj._native_prefill(seq_vis_proj)
    assert seq_vis_vlora.has_vision_embeddings is True
    assert bridge_loaded.visual_lora_enabled is False
    # Multimodal prefill MUST reflect the non-zero visual LoRA delta.
    assert (seq_vis_vlora.logits - seq_vis_proj.logits).abs().max().item() > 1e-2

    seq_text_vlora = Sequence(
        GenerationRequest(messages=text_messages, max_tokens=3, temperature=0.0),
        Future(),
        prompt_plan=engine_vlora._prompt_plan(text_messages, None),
    )
    seq_text_plain = Sequence(
        GenerationRequest(messages=text_messages, max_tokens=3, temperature=0.0),
        Future(),
        prompt_plan=engine_plain._prompt_plan(text_messages, None),
    )
    with torch.inference_mode():
        engine_vlora._native_prefill(seq_text_vlora)
        engine_plain._native_prefill(seq_text_plain)
    assert seq_text_vlora.has_vision_embeddings is False
    assert torch.equal(seq_text_vlora.logits, seq_text_plain.logits)
    assert (seq_text_vlora.logits - seq_text_plain.logits).abs().max().item() == 0.0

    # 3. Interleaved decode round (`_native_round`) running BOTH a text-only sequence AND a multimodal sequence
    #    in the same round: text-only decode stays bit-exact (0.0), multimodal decode uses visual LoRA!
    with torch.inference_mode():
        for _ in range(3):
            engine_vlora._native_round([seq_text_vlora, seq_vis_vlora])
            engine_plain._native_round([seq_text_plain])
            engine_proj._native_round([seq_vis_proj])
            if seq_text_vlora.logits is not None and seq_text_plain.logits is not None:
                assert torch.equal(seq_text_vlora.logits, seq_text_plain.logits)
                assert (seq_text_vlora.logits - seq_text_plain.logits).abs().max().item() == 0.0
    assert bridge_loaded.visual_lora_enabled is False
    assert seq_text_vlora.items == seq_text_plain.items
    assert (seq_vis_vlora.logits - seq_vis_proj.logits).abs().max().item() > 1e-2

    # 4. Multi-token decision scoring: text-only is bit-exact (0.0); multimodal activates visual LoRA.
    multi_options = ["t15 t16", "t17 t18"]
    dec_text_vlora = decide_native(engine_vlora, {"messages": text_messages, "options": multi_options})
    dec_text_plain = decide_native(engine_plain, {"messages": text_messages, "options": multi_options})
    assert dec_text_vlora["log_probs"] == dec_text_plain["log_probs"]

    dec_vis_vlora = decide_native(engine_vlora, {"messages": vis_messages, "options": multi_options})
    dec_vis_proj = decide_native(engine_proj, {"messages": vis_messages, "options": multi_options})
    assert dec_vis_vlora["log_probs"] != dec_vis_proj["log_probs"]
    assert bridge_loaded.visual_lora_enabled is False

    # 5. HTTP `/v1/neuralese/info` reports `vision_bridge.visual_lora_rank == 4`.
    engine_vlora.start()
    server, base = _start_server(engine_vlora)
    try:
        status, info = _http_json(f"{base}/v1/neuralese/info")
        assert status == 200
        assert info["native.images"] is True
        assert info["vision_bridge"] == {"visual_lora_rank": 4}
    finally:
        server.shutdown()
        server.server_close()
        engine_vlora.stop()
