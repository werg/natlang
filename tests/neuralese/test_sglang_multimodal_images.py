"""CPU tests for SGLang Multimodal Inline Images (`image_url` + `Lfm3VisionBridge` + Visual-Presence-Gated LoRA)."""

from __future__ import annotations

import base64
import json
import os
import subprocess
import sys
import threading
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
import torch
from safetensors.torch import load_file

from natlang_neuralese.serve import load_native_engine
from natlang_neuralese.serve.chat import RequestError
from natlang_neuralese.serve.engine import GenerationRequest
from natlang_neuralese.serve.http import make_handler
from natlang_neuralese.serve.native_learning import decide_native
from natlang_neuralese.serve.sglang_actor import (
    HAS_VISION_EMBEDS_KEY,
    MULTIMODAL_IMAGES_MARKER,
    VISION_EMBEDS_KEY,
    SglangEngine,
    sglang_fork_supports_multimodal_images,
    sglang_visual_lora_launch_args,
    vision_cache_key,
)
from natlang_neuralese.vision import Lfm3VisionBridge, VisualGatedLoRALinear
from test_native_image_parts import (
    PNG_DATA_URL,
    _build_tiny_lfm3_engine,
    _build_tiny_real_vision_bridge,
    _ppm_data_url,
)
from test_vision_bridge import _TinyProjector, _TinyVisionTower

REPO_ROOT = Path(__file__).resolve().parents[2]
FORK_MANIFEST = REPO_ROOT / "training" / "neuralese" / "sglang-fork.json"


def _top_k_record(logp: float, ids: list[int], logps: list[float]) -> str:
    raw = (
        np.array([logp], "<f4").tobytes()
        + np.array(ids, "<i4").tobytes()
        + np.array(logps, "<f2").tobytes()
    )
    return base64.b64encode(raw).decode("ascii")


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


def _make_sglang_front(tmp_path: Path, *, vision_bridge=None, fork_supports_mm: bool = True):
    from test_native_serving_adapters import engine_fixture

    tmp_path.mkdir(parents=True, exist_ok=True)
    native = engine_fixture(tmp_path, "lfm")
    front = load_native_engine(
        str(tmp_path / "native.pt"),
        device="cpu",
        dtype=native.backbone.embedding_weight.dtype,
        vision_bridge=vision_bridge,
        engine_class=SglangEngine,
    )
    front.tokenizer.chat_template = (
        "{% for message in messages %}<|im_start|> {{ message['role'] }} "
        "{{ message['content'] }} <|im_end|> {% endfor %}"
        "{% if add_generation_prompt %}<|im_start|> assistant {% endif %}"
    )
    vocab = int(front.backbone.embedding_weight.shape[0])
    manifest = {
        "checkpoint_sha256": front.checkpoint_sha256,
        "weights_sha256": "0" * 64,
        "dtype": str(front.backbone.embedding_weight.dtype).replace("torch.", ""),
        "architecture": front.model_config.get("architecture", "lfm3"),
        "layer_kinds": list(front.backbone.layer_types),
        "serving": {"banned_token_ids": []},
        "producer_embedding": {"input_id_offset": vocab},
        "adapter_targets": {},
    }
    front.bind_sglang(
        "http://127.0.0.1:19999",
        export_manifest=manifest,
        fork={
            "repository": "https://github.com/werg/sglang-natlang",
            "branch": "natlang",
            "commit": "0" * 40,
            "multimodal_images": fork_supports_mm,
        },
        vision_bridge_path=str(tmp_path / "vision-bridge.pt") if vision_bridge is not None else None,
    )
    return front


def _build_visual_lora_bridge(tmp_path: Path, *, text_hidden: int, seed_engine) -> tuple[Lfm3VisionBridge, Path]:
    proj_only = _build_tiny_real_vision_bridge(text_hidden=text_hidden)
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
    bridge_src = Lfm3VisionBridge(
        _TinyVisionTower(patch_dim=patch_dim, hidden=16, num_layers=2).to(dtype=torch.float32),
        _TinyProjector(vision_hidden=16, merge_size=2, proj_hidden=24, text_hidden=text_hidden).to(dtype=torch.float32),
        cfg,
        base_vl_model="mock/LFM3-VL-tiny",
        trainable_mode="frozen",
        projector_dtype=torch.float32,
        visual_lora_rank=4,
        visual_lora_alpha=16.0,
    )
    bridge_src.vision_tower.load_state_dict(proj_only.vision_tower.state_dict(), strict=True)
    bridge_src.multi_modal_projector.load_state_dict(proj_only.multi_modal_projector.state_dict(), strict=True)
    bridge_src.attach_visual_lora(seed_engine.backbone.hf, trainable=False, use_native_linear=True)
    torch.manual_seed(2026)
    with torch.no_grad():
        for adapter in bridge_src.visual_lora_adapters.values():
            adapter.lora_A.copy_(torch.randn_like(adapter.lora_A) * 2.0)
            adapter.lora_B.copy_(torch.randn_like(adapter.lora_B) * 2.0)

    ckpt_path = tmp_path / "vision-bridge.pt"
    bridge_src.save_checkpoint(
        ckpt_path,
        target_policy_sha256=seed_engine.checkpoint_sha256,
        step=5,
        save_dtype=torch.float32,
    )
    bridge_loaded = _build_tiny_real_vision_bridge(text_hidden=text_hidden)
    bridge_loaded.load_checkpoint(
        ckpt_path,
        expected_policy_sha256=seed_engine.checkpoint_sha256,
        strict_policy_sha=True,
    )
    return bridge_loaded, ckpt_path


# ---- 1. Fork marker, launch args, and radix-cache key isolation ------------------------------------------------------


def test_fork_marker_detection_and_launch_args(tmp_path):
    assert sglang_fork_supports_multimodal_images(None) is False
    assert sglang_fork_supports_multimodal_images({"multimodal_images": True}) is True
    assert sglang_fork_supports_multimodal_images({"multimodal_images": False}) is False

    # Synthetic package tree with marker vs without marker.
    pkg_old = tmp_path / "old_sglang"
    (pkg_old / "srt" / "sampling").mkdir(parents=True)
    (pkg_old / "srt" / "sampling" / "natlang_params.py").write_text("NATLANG_TOP_K_KEY = 'natlang_top_k'\n")
    assert sglang_fork_supports_multimodal_images(pkg_old) is False
    assert sglang_visual_lora_launch_args(tmp_path / "vb.pt", {"package": str(pkg_old)}) == []

    pkg_new = tmp_path / "new_sglang"
    (pkg_new / "srt" / "models").mkdir(parents=True)
    (pkg_new / "srt" / "models" / "lfm3.py").write_text(f"{MULTIMODAL_IMAGES_MARKER}\n")
    assert sglang_fork_supports_multimodal_images(pkg_new) is True
    vb = tmp_path / "vb.pt"
    vb.write_bytes(b"pt")
    assert sglang_visual_lora_launch_args(vb, {"package": str(pkg_new)}) == [
        "--natlang-visual-lora-path",
        str(vb.resolve()),
    ]
    assert sglang_visual_lora_launch_args(None, {"package": str(pkg_new)}) == []

    # Verify our actual local sglang-natlang checkout advertises NATLANG_MULTIMODAL_IMAGES.
    local_fork = REPO_ROOT.parent / "sglang-natlang" / "python" / "sglang"
    if local_fork.is_dir():
        assert sglang_fork_supports_multimodal_images(local_fork) is True


def test_vision_cache_key_isolates_by_image_sha_and_has_vision(monkeypatch):
    # Text-only request: untouched default radix-cache namespace.
    text_body = {"input_ids": [1, 2, 3], "sampling_params": {"temperature": 0.0, "custom_params": {"natlang_top_k": 1}}}
    assert vision_cache_key(text_body) == text_body
    assert "extra_key" not in vision_cache_key(text_body)

    # Different image SHA-256 digests produce distinct extra_key values.
    body_a = {
        "input_ids": [1, 1000, 1001, 2],
        "sampling_params": {
            "custom_params": {
                VISION_EMBEDS_KEY: [{"path": "/tmp/a.safetensors", "start": 1, "count": 2, "sha256": "a" * 64}],
                HAS_VISION_EMBEDS_KEY: True,
            }
        },
    }
    body_b = {
        "input_ids": [1, 1000, 1001, 2],
        "sampling_params": {
            "custom_params": {
                VISION_EMBEDS_KEY: [{"path": "/tmp/b.safetensors", "start": 1, "count": 2, "sha256": "b" * 64}],
                HAS_VISION_EMBEDS_KEY: True,
            }
        },
    }
    body_a_no_vlora = {
        "input_ids": [1, 1000, 1001, 2],
        "sampling_params": {
            "custom_params": {
                VISION_EMBEDS_KEY: [{"path": "/tmp/a.safetensors", "start": 1, "count": 2, "sha256": "a" * 64}],
                HAS_VISION_EMBEDS_KEY: False,
            }
        },
    }
    keyed_a = vision_cache_key(body_a)
    keyed_b = vision_cache_key(body_b)
    keyed_a_off = vision_cache_key(body_a_no_vlora)
    assert keyed_a["extra_key"].startswith("natlang-vision:1:")
    assert keyed_b["extra_key"].startswith("natlang-vision:1:")
    assert keyed_a_off["extra_key"].startswith("natlang-vision:0:")
    assert keyed_a["extra_key"] != keyed_b["extra_key"]
    assert keyed_a["extra_key"] != keyed_a_off["extra_key"]
    # Repeated request with same image produces identical cache key (radix cache hit!).
    assert vision_cache_key(body_a)["extra_key"] == keyed_a["extra_key"]

    # Preserves existing extra_key (e.g. adapter or position-memory tag).
    combined = vision_cache_key({**body_a, "extra_key": "natlang-adapter:abc"})
    assert combined["extra_key"].startswith("natlang-adapter:abc|natlang-vision:1:")

    # Opt-out env var restores raw body.
    monkeypatch.setenv("NATLANG_SGLANG_VISION_CACHE_KEY", "0")
    assert vision_cache_key(body_a) == body_a


# ---- 2. SglangEngine handling image_url data URLs, HTTP /v1/neuralese/info, decide/score, 501 gating ----------------


def test_sglang_engine_multimodal_chat_decide_cache_keys_and_http_info(tmp_path, monkeypatch):
    # Build a tiny vision bridge matching the fixture's hidden width.
    probe_front = _make_sglang_front(tmp_path / "probe", vision_bridge=None, fork_supports_mm=True)
    hidden = int(probe_front.width)
    bridge, ckpt_path = _build_visual_lora_bridge(tmp_path / "bridge", text_hidden=hidden, seed_engine=probe_front)
    front = _make_sglang_front(tmp_path / "front", vision_bridge=bridge, fork_supports_mm=True)

    # Spy on every backend HTTP /generate payload sent by SglangEngine (after vision_cache_key).
    sent_bodies: list[dict] = []
    stop_tok = sorted(front.stop_ids)[0]

    def _fake_sglang_post(body):
        from natlang_neuralese.serve.sglang_actor import adapter_cache_key, position_memory_cache_key

        tagged = vision_cache_key(position_memory_cache_key(adapter_cache_key(body)))
        sent_bodies.append(tagged)
        if body.get("return_logprob") and body.get("token_ids_logprob"):
            toks = body["token_ids_logprob"]
            # Differentiate scores by image extra_key so we verify decide sees distinct vision inputs.
            bias = -0.1 if tagged.get("extra_key", "").endswith(sent_bodies[0].get("extra_key", "x")[-6:]) else -1.7
            return {
                "output_ids": [toks[0]],
                "meta_info": {
                    "prompt_tokens": len(body["input_ids"]),
                    "output_token_ids_logprobs": [[(bias - 0.2 * i, tok, "") for i, tok in enumerate(toks)]],
                },
            }
        if body.get("return_logprob"):
            start_len = int(body.get("logprob_start_len") or 0)
            tail = body["input_ids"][start_len:]
            return {
                "output_ids": [stop_tok],
                "meta_info": {
                    "prompt_tokens": len(body["input_ids"]),
                    "input_token_logprobs": [(None, int(tail[0]), "")]
                    + [(-0.4, int(t), "") for t in tail[1:]],
                },
            }
        out_toks = [4, stop_tok]
        return {
            "output_ids": out_toks,
            "meta_info": {
                "prompt_tokens": len(body["input_ids"]),
                "natlang_top_k": [_top_k_record(-0.2, [t, t + 1], [-0.2, -2.0]) for t in out_toks],
            },
        }

    front._sglang_post = _fake_sglang_post

    img_a = torch.full((3, 64, 64), 32, dtype=torch.uint8)
    img_b = torch.full((3, 64, 64), 224, dtype=torch.uint8)
    img_b[:, :32, :32] = 10
    msg_a = [
        {
            "role": "user",
            "content": [
                {"type": "text", "text": "t4 "},
                {"type": "image_url", "image_url": {"url": _ppm_data_url(img_a)}},
                {"type": "text", "text": " t5"},
            ],
        }
    ]
    msg_b = [
        {
            "role": "user",
            "content": [
                {"type": "text", "text": "t4 "},
                {"type": "image_url", "image_url": {"url": _ppm_data_url(img_b)}},
                {"type": "text", "text": " t5"},
            ],
        }
    ]
    msg_text = [{"role": "user", "content": "t4 t5"}]

    # 1. Chat completions on SGLang with two distinct images + text-only request.
    resp_a = front.generate(
        GenerationRequest(messages=msg_a, max_tokens=2, temperature=0.0, rl_capture=True, native_recording=True)
    )
    resp_b = front.generate(GenerationRequest(messages=msg_b, max_tokens=2, temperature=0.0))
    resp_text = front.generate(GenerationRequest(messages=msg_text, max_tokens=2, temperature=0.0))
    assert front.native_fallbacks == 0
    assert len(sent_bodies) == 3

    body_a, body_b, body_text = sent_bodies
    cp_a = body_a["sampling_params"]["custom_params"]
    cp_b = body_b["sampling_params"]["custom_params"]
    cp_text = body_text["sampling_params"]["custom_params"]

    assert cp_a[HAS_VISION_EMBEDS_KEY] is True
    assert cp_b[HAS_VISION_EMBEDS_KEY] is True
    assert HAS_VISION_EMBEDS_KEY not in cp_text
    assert VISION_EMBEDS_KEY not in cp_text

    # Radix-cache extra_key isolation: img A != img B, and text-only has no vision extra_key.
    assert body_a["extra_key"].startswith("natlang-vision:1:")
    assert body_b["extra_key"].startswith("natlang-vision:1:")
    assert body_a["extra_key"] != body_b["extra_key"]
    assert "extra_key" not in body_text

    # Encoded safetensors file exists and holds exact [4, hidden] finite vision embeddings.
    span_a = cp_a[VISION_EMBEDS_KEY][0]
    span_b = cp_b[VISION_EMBEDS_KEY][0]
    assert span_a["count"] == 4 and span_b["count"] == 4
    assert span_a["sha256"] != span_b["sha256"]
    emb_a = load_file(span_a["path"])["embeddings"]
    emb_b = load_file(span_b["path"])["embeddings"]
    assert emb_a.shape == (4, hidden)
    assert (emb_a - emb_b).abs().max().item() > 1e-4

    # Placeholder token IDs in input_ids sit >= 2*vocab and differ between image A and image B.
    vocab = int(front.sglang_export["producer_embedding"]["input_id_offset"])
    ph_a = body_a["input_ids"][span_a["start"] : span_a["start"] + span_a["count"]]
    ph_b = body_b["input_ids"][span_b["start"] : span_b["start"] + span_b["count"]]
    assert all(tok >= 2 * vocab for tok in ph_a)
    assert all(tok >= 2 * vocab for tok in ph_b)
    assert ph_a != ph_b

    # RL capture preserves exact vision_embeddings segment metadata matching Python native.
    rl_prompt = resp_a["x_natlang_rl_capture"]["prompt"]
    vis_segs = [s for s in rl_prompt if s.get("kind") == "vision_embeddings"]
    assert len(vis_segs) == 1
    assert vis_segs[0]["image_token_count"] == 4
    assert vis_segs[0]["token_count"] == 6
    assert vis_segs[0]["grid_thw"] == [1, 4, 4]

    # 2. Decision scoring on SGLang with inline images uses the exact same image SHA radix-cache key!
    sent_bodies.clear()
    dec_a = decide_native(front, {"messages": msg_a, "options": ["t4", "t5"], "open_reply": True})
    assert len(dec_a["log_probs"]) == 2
    assert front.native_fallbacks == 0
    assert len(sent_bodies) >= 1
    assert all(b["extra_key"] == body_a["extra_key"] for b in sent_bodies)
    assert all(b["sampling_params"]["custom_params"][HAS_VISION_EMBEDS_KEY] is True for b in sent_bodies)

    sent_bodies.clear()
    dec_multi = decide_native(front, {"messages": msg_a, "options": ["t4 t5", "t5 t4"]})
    assert len(dec_multi["log_probs"]) == 2
    assert front.native_fallbacks == 0
    assert len(sent_bodies) == 2
    assert all(b["extra_key"] == body_a["extra_key"] for b in sent_bodies)
    assert all(b["sampling_params"]["custom_params"][HAS_VISION_EMBEDS_KEY] is True for b in sent_bodies)

    # 3. HTTP /v1/neuralese/info on SglangEngine matches Python native identically, and NATLANG_INLINE_IMAGES=0 fails closed.
    front.start()
    server, base = _start_server(front)
    try:
        status, info = _http_json(f"{base}/v1/neuralese/info")
        assert status == 200
        assert info["native.images"] is True
        assert "native.images" in info["capabilities"]
        assert info["vision_bridge"] == {"visual_lora_rank": 4}
        assert info["routes"]["multimodal_images"]["supported"] is True

        # NATLANG_INLINE_IMAGES=0 disables native.images and returns 501 native-images-unavailable.
        monkeypatch.setenv("NATLANG_INLINE_IMAGES", "0")
        status_off, info_off = _http_json(f"{base}/v1/neuralese/info")
        assert status_off == 200
        assert info_off["native.images"] is False
        assert "native.images" not in info_off["capabilities"]

        for path, payload in (
            ("/v1/chat/completions", {"messages": msg_a, "max_tokens": 2}),
            ("/v1/neuralese/decide", {"messages": msg_a, "options": ["t4", "t5"]}),
            ("/v1/natlang/score", {"items": [{"messages": msg_a, "continuations": ["t4", "t5"]}]}),
        ):
            st, err = _http_json(f"{base}{path}", payload)
            assert st == 501
            assert err["error"]["code"] == "native-images-unavailable"

        # Direct SglangEngine.generate also fails closed with 501 when NATLANG_INLINE_IMAGES=0.
        with pytest.raises(RequestError) as exc_info:
            front.generate(GenerationRequest(messages=msg_a, max_tokens=2, temperature=0.0))
        assert exc_info.value.code == "native-images-unavailable"
        assert exc_info.value.status == 501
    finally:
        server.shutdown()
        server.server_close()
        front.stop()


def test_sglang_engine_without_vision_bridge_fails_closed_501_and_older_fork_falls_back_native(tmp_path):
    # 1. Without --vision-bridge: /v1/neuralese/info reports False, image requests fail 501 native-images-unavailable.
    front_unloaded = _make_sglang_front(tmp_path / "unloaded", vision_bridge=None, fork_supports_mm=True)
    server, base = _start_server(front_unloaded)
    try:
        status, info = _http_json(f"{base}/v1/neuralese/info")
        assert status == 200
        assert info["native.images"] is False
        assert "native.images" not in info["capabilities"]

        image_messages = [
            {"role": "user", "content": [{"type": "image_url", "image_url": {"url": PNG_DATA_URL}}]}
        ]
        st, err = _http_json(f"{base}/v1/chat/completions", {"messages": image_messages})
        assert st == 501
        assert err["error"]["code"] == "native-images-unavailable"
    finally:
        server.shutdown()
        server.server_close()

    # 2. Older SGLang fork without NATLANG_MULTIMODAL_IMAGES routes multimodal turns to co-hosted native engine cleanly.
    probe = _make_sglang_front(tmp_path / "probe2", vision_bridge=None, fork_supports_mm=False)
    bridge, _ = _build_visual_lora_bridge(tmp_path / "b2", text_hidden=int(probe.width), seed_engine=probe)
    front_old = _make_sglang_front(tmp_path / "old_fork", vision_bridge=bridge, fork_supports_mm=False)

    img = torch.full((3, 64, 64), 120, dtype=torch.uint8)
    vis_msg = [
        {
            "role": "user",
            "content": [
                {"type": "text", "text": "t4 "},
                {"type": "image_url", "image_url": {"url": _ppm_data_url(img)}},
            ],
        }
    ]
    plan = front_old._prompt_plan(vis_msg, None)
    reason = front_old._sglang_reason(GenerationRequest(messages=vis_msg), plan)
    assert reason == "multimodal_images"
    resp = front_old.generate(GenerationRequest(messages=vis_msg, max_tokens=2, temperature=0.0))
    assert front_old.native_fallbacks == 1
    assert resp["choices"][0]["message"]["role"] == "assistant"


# ---- 3. Cross-engine numerical parity: SGLang Lfm3Model/NatlangVisualLoRA vs Python native VisualGatedLoRALinear ----


def test_parity_sglang_lfm3_vision_splice_and_visual_lora_against_python_native(tmp_path):
    """Verify exact numerical parity between Python native ``Lfm3VisionBridge`` + ``VisualGatedLoRALinear`` and
    SGLang fork's ``NatlangVisionEmbeds`` + ``NatlangVisualLoRA`` + ``Lfm3Model.forward`` across all 9 canonical LFM3
    targets, plus bit-exact (``0.0`` diff) text-only invariance."""
    fork_cfg = json.loads(FORK_MANIFEST.read_text(encoding="utf-8"))
    sglang_python = Path(fork_cfg["python"])
    sglang_pkg = REPO_ROOT.parent / "sglang-natlang" / "python"
    if not sglang_python.is_file() or not (sglang_pkg / "sglang" / "srt" / "models" / "lfm3.py").is_file():
        pytest.skip("local sglang-natlang checkout or venv unavailable")

    # 1. Build real tiny_lfm3 + Lfm3VisionBridge with VisualGatedLoRALinear on CPU (Python native reference).
    engine_ref = _build_tiny_lfm3_engine(vision_bridge=None, context=128, prefill_tokens=64)
    hidden = int(engine_ref.width)
    bridge, ckpt_path = _build_visual_lora_bridge(tmp_path / "parity_bridge", text_hidden=hidden, seed_engine=engine_ref)
    engine_native = _build_tiny_lfm3_engine(vision_bridge=bridge, context=128, prefill_tokens=64)

    hf = engine_native.backbone.hf
    cfg = hf.config
    layer0 = hf.model.layers[0]
    assert any(isinstance(m, VisualGatedLoRALinear) for m in hf.modules())

    # Capture Python native VisualGatedLoRALinear outputs (text-only vs multimodal) on every canonical target.
    torch.manual_seed(999)
    x_hidden = torch.randn(5, hidden, dtype=torch.float32)
    x_inter = torch.randn(5, int(cfg.intermediate_size), dtype=torch.float32)

    native_ref: dict[str, torch.Tensor] = {"x_hidden": x_hidden, "x_inter": x_inter}
    layer_meta = []
    with torch.no_grad():
        for idx, layer in enumerate(hf.model.layers):
            kind = str(cfg.layer_types[idx])
            layer_meta.append(kind)
            # MLP w1, w3, w2
            with bridge.visual_lora_active(False):
                w1_off = layer.feed_forward.w1(x_hidden)
                w3_off = layer.feed_forward.w3(x_hidden)
                w2_off = layer.feed_forward.w2(x_inter)
            with bridge.visual_lora_active(True):
                w1_on = layer.feed_forward.w1(x_hidden)
                w3_on = layer.feed_forward.w3(x_hidden)
                w2_on = layer.feed_forward.w2(x_inter)
            native_ref[f"layers.{idx}.gate_up_proj.off"] = torch.cat([w1_off, w3_off], dim=-1)
            native_ref[f"layers.{idx}.gate_up_proj.on"] = torch.cat([w1_on, w3_on], dim=-1)
            native_ref[f"layers.{idx}.w2.off"] = w2_off
            native_ref[f"layers.{idx}.w2.on"] = w2_on

            if "attention" in kind:
                with bridge.visual_lora_active(False):
                    q_off = layer.self_attn.q_proj(x_hidden)
                    k_off = layer.self_attn.k_proj(x_hidden)
                    v_off = layer.self_attn.v_proj(x_hidden)
                    o_off = layer.self_attn.o_proj(x_hidden)
                with bridge.visual_lora_active(True):
                    q_on = layer.self_attn.q_proj(x_hidden)
                    k_on = layer.self_attn.k_proj(x_hidden)
                    v_on = layer.self_attn.v_proj(x_hidden)
                    o_on = layer.self_attn.o_proj(x_hidden)
                native_ref[f"layers.{idx}.qkv_proj.off"] = torch.cat([q_off, k_off, v_off], dim=-1)
                native_ref[f"layers.{idx}.qkv_proj.on"] = torch.cat([q_on, k_on, v_on], dim=-1)
                native_ref[f"layers.{idx}.o_proj.off"] = o_off
                native_ref[f"layers.{idx}.o_proj.on"] = o_on
            else:
                with bridge.visual_lora_active(False):
                    in_off = layer.conv.in_proj(x_hidden)
                    out_off = layer.conv.out_proj(x_hidden)
                with bridge.visual_lora_active(True):
                    in_on = layer.conv.in_proj(x_hidden)
                    out_on = layer.conv.out_proj(x_hidden)
                native_ref[f"layers.{idx}.in_proj.off"] = in_off
                native_ref[f"layers.{idx}.in_proj.on"] = in_on
                native_ref[f"layers.{idx}.out_proj.off"] = out_off
                native_ref[f"layers.{idx}.out_proj.on"] = out_on

    # Also encode a real image via Lfm3VisionBridge to verify NatlangVisionEmbeds splicing parity.
    img = torch.full((3, 64, 64), 175, dtype=torch.uint8)
    img[:, :32, :32] = 25
    from test_native_image_parts import _ppm_bytes

    enc = bridge.encode_image(_ppm_bytes(img), mime_type="image/x-portable-pixmap")
    native_ref["vision_embeddings"] = enc["embeddings"].detach().cpu().float()

    ref_bundle = tmp_path / "native_parity_ref.pt"
    torch.save(
        {
            "config": {
                "vocab_size": int(cfg.vocab_size),
                "hidden_size": int(cfg.hidden_size),
                "intermediate_size": int(cfg.intermediate_size),
                "num_attention_heads": int(cfg.num_attention_heads),
                "num_key_value_heads": int(cfg.num_key_value_heads),
                "head_dim": int(getattr(cfg, "head_dim", cfg.hidden_size // cfg.num_attention_heads)),
                "layer_types": layer_meta,
            },
            "bridge_ckpt": str(ckpt_path),
            "tensors": native_ref,
        },
        ref_bundle,
    )

    probe_script = r"""
import json, sys
from pathlib import Path
from types import SimpleNamespace
import torch
from safetensors.torch import save_file
from sglang.srt.models import lfm3

assert lfm3.NATLANG_MULTIMODAL_IMAGES is True
bundle = torch.load(sys.argv[1], map_location="cpu", weights_only=False)
cfg = SimpleNamespace(**bundle["config"])
ref = bundle["tensors"]
vlora = lfm3.NatlangVisualLoRA.from_vision_bridge(cfg, bundle["bridge_ckpt"], device="cpu", dtype=torch.float32)
assert vlora is not None and vlora.rank == 4

x_h = ref["x_hidden"]
x_i = ref["x_inter"]

class _Mode:
    def __init__(self, k): self.k = k
    def is_decode(self): return self.k == "decode"
    def is_extend(self): return self.k == "extend"
    def is_target_verify(self): return False
    def is_mixed(self): return False
    def is_idle(self): return False

# Mixed batch: rows [0, 1] text-only, rows [2, 3, 4] multimodal.
fb = SimpleNamespace(
    forward_mode=_Mode("extend"),
    req_pool_indices=torch.tensor([1, 2], dtype=torch.long),
    extend_seq_lens=torch.tensor([2, 3], dtype=torch.long),
    extend_seq_lens_cpu=[2, 3],
    sampling_info=SimpleNamespace(natlang_has_vision_embeds=[None, True], natlang_vision_embeds=None),
)
active, active_idx = vlora.prepare_batch(fb, torch.device("cpu"))
assert active is True and active_idx.tolist() == [2, 3, 4]

max_text_diff = 0.0
max_mm_diff = 0.0
checked = 0
lfm3._NATLANG_VISUAL_LORA = (vlora, active_idx)
try:
    for idx, kind in enumerate(cfg.layer_types):
        mods = [("gate_up_proj", x_h), ("w2", x_i)]
        if "attention" in kind:
            mods.extend([("qkv_proj", x_h), ("o_proj", x_h)])
        else:
            mods.extend([("in_proj", x_h), ("out_proj", x_h)])
        for mod, inp in mods:
            base_off = ref[f"layers.{idx}.{mod}.off"]
            want_on = ref[f"layers.{idx}.{mod}.on"]
            got = lfm3.natlang_adapt(idx, mod, inp, base_off)
            # Text rows [0, 1] must be BIT-EXACT (0.0 diff).
            td = float((got[:2] - base_off[:2]).abs().max().item())
            assert torch.equal(got[:2], base_off[:2]), f"{idx}.{mod} text diff {td}"
            # Multimodal rows [2, 3, 4] must match Python native VisualGatedLoRALinear.
            md = float((got[2:] - want_on[2:]).abs().max().item())
            assert md < 1e-4, f"{idx}.{mod} mm diff {md}"
            max_text_diff = max(max_text_diff, td)
            max_mm_diff = max(max_mm_diff, md)
            checked += 1
finally:
    lfm3._NATLANG_VISUAL_LORA = None

# Also verify NatlangVisionEmbeds splices exact Lfm3VisionBridge embeddings.
vis_emb = ref["vision_embeddings"]
vis_file = Path(sys.argv[1]).parent / "enc.safetensors"
save_file({"embeddings": vis_emb}, str(vis_file))
ve = lfm3.NatlangVisionEmbeds(
    [[{"path": str(vis_file), "start": 2, "count": int(vis_emb.shape[0])}]],
    SimpleNamespace(extend_prefix_lens_cpu=[0], extend_seq_lens_cpu=[10]),
    "cpu",
    hidden_size=cfg.hidden_size,
)
assert ve.rows.tolist() == [2, 3, 4, 5]
assert torch.equal(ve.embeddings, vis_emb)

print(json.dumps({"checked_modules": checked, "max_text_diff": max_text_diff, "max_mm_diff": max_mm_diff}))
"""
    env = {
        **os.environ,
        "CUDA_VISIBLE_DEVICES": "",
        "PYTHONPATH": os.pathsep.join([str(sglang_pkg), str(REPO_ROOT / "training" / "neuralese")]),
    }
    proc = subprocess.run(
        [str(sglang_python), "-c", probe_script, str(ref_bundle)],
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert proc.returncode == 0, f"SGLang parity probe failed:\nSTDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}"
    metrics = json.loads(proc.stdout.strip().splitlines()[-1])
    assert metrics["checked_modules"] > 0
    assert metrics["max_text_diff"] == 0.0
    assert metrics["max_mm_diff"] < 1e-4
