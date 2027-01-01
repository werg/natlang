"""CPU end-to-end parity tests for multimodal inline images (`mmproj` GGUF + `llama-server` + `--visual-lora`).

Covers:
  1. `scripts/neuralese_data/export_vision_bridge_mmproj.py` exporting a synthetic LFM3-VL
     vision tower (conv + attention layers) + `vision-bridge.pt` projector + `visual_lora_state`
     into `mmproj.gguf` and `visual-lora.gguf`.
  2. Direct float32 numerical parity between PyTorch LFM3-VL vision encoder + projector and
     `llama.cpp-neuralese`'s `libmtmd` (`clip_graph_lfm3vl`) on the exact same 32x32 image.
  3. `llama-server` `/v1/neuralese/info` advertising `"native.images": false` when unloaded and
     `"native.images": true` + capability `"native.images"` + `"native.visual_lora"` when loaded.
  4. End-to-end OpenAI `image_url` (`data:image/png;base64,...`) chat completions on CPU:
     - Distinct images produce distinct first-token logprobs.
     - Text-only requests with `--mmproj --visual-lora` remain BIT-EXACT (`max_diff == 0.0`)
       relative to the text-only server without `--mmproj` / `--visual-lora`.
     - Multimodal `image_url` requests automatically activate `--visual-lora` at scale 1.0
       (measurably changing logprobs vs explicit `lora: [{id: 0, scale: 0.0}]`), and the very
       next text-only request returns to bit-exact scale 0.0.
"""
from __future__ import annotations

import base64
import ctypes
import io
import json
import math
import os
from pathlib import Path
import socket
import struct
import subprocess
import sys
import time
import urllib.error
import urllib.request
import zlib

import numpy as np
import pytest
import torch
import torch.nn.functional as F

REPO_ROOT = Path(__file__).resolve().parents[2]
_LLAMA_CANDIDATES = (
    Path(os.environ["NATLANG_LLAMA_CPP_DIR"]) if os.environ.get("NATLANG_LLAMA_CPP_DIR") else None,
    REPO_ROOT.parent / "llama.cpp-neuralese",
    Path.home() / "llama.cpp-neuralese",
)
LLAMA_CPP = next((p for p in _LLAMA_CANDIDATES if p is not None and p.is_dir()), REPO_ROOT.parent / "llama.cpp-neuralese")
LLAMA_SERVER = LLAMA_CPP / "build-cpu" / "bin" / "llama-server"
LIB_MTMD = LLAMA_CPP / "build-cpu" / "bin" / "libmtmd.so"
LIB_LLAMA = LLAMA_CPP / "build-cpu" / "bin" / "libllama.so"

if str(REPO_ROOT / "scripts" / "neuralese_data") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "scripts" / "neuralese_data"))
if (LLAMA_CPP / "gguf-py").is_dir() and str(LLAMA_CPP / "gguf-py") not in sys.path:
    sys.path.insert(0, str(LLAMA_CPP / "gguf-py"))

import export_vision_bridge_mmproj as exporter  # noqa: E402
gguf = pytest.importorskip("gguf")


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _encode_rgb_png(arr: np.ndarray) -> bytes:
    """Minimal zero-dependency RGB PNG encoder for uint8 (H, W, 3) arrays."""
    assert arr.dtype == np.uint8 and arr.ndim == 3 and arr.shape[2] == 3
    h, w, _ = arr.shape
    raw = b"".join(b"\x00" + arr[y].tobytes() for y in range(h))

    def _chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", ihdr) + _chunk(b"IDAT", zlib.compress(raw)) + _chunk(b"IEND", b"")


def _rms_norm(x: torch.Tensor, weight: torch.Tensor, eps: float) -> torch.Tensor:
    var = x.float().pow(2).mean(dim=-1, keepdim=True)
    return (x.float() * torch.rsqrt(var + eps)) * weight.float()


def _apply_vision_2d_rope(x: torch.Tensor, gh: int, gw: int, rope_theta: float = 1_000_000.0) -> torch.Tensor:
    """Match GGML_ROPE_TYPE_VISION with mrope_sections=[d_head/4, d_head/4, 0, 0] in clip_graph_lfm3vl."""
    # x: [n_pos, n_head, d_head]
    n_pos, _, d_head = x.shape
    assert n_pos == gh * gw
    half = d_head // 2
    quarter = d_head // 4
    ys = torch.arange(gh, dtype=torch.float32).repeat_interleave(gw)
    xs = torch.arange(gw, dtype=torch.float32).repeat(gh)
    idx = torch.arange(quarter, dtype=torch.float32)
    inv_freq = rope_theta ** (-2.0 * idx / float(half))
    angles_y = ys[:, None] * inv_freq[None, :]
    angles_x = xs[:, None] * inv_freq[None, :]
    angles = torch.cat([angles_y, angles_x], dim=-1)  # [n_pos, half]
    cos = torch.cos(angles)[:, None, :]
    sin = torch.sin(angles)[:, None, :]
    x0 = x[..., :half]
    x1 = x[..., half:]
    out0 = x0 * cos - x1 * sin
    out1 = x0 * sin + x1 * cos
    return torch.cat([out0, out1], dim=-1)


def _build_synthetic_lfm3vl(
    *,
    text_hidden_size: int = 64,
    vis_embd: int = 32,
    vis_ff: int = 64,
    vis_heads: int = 2,
    vis_heads_kv: int = 1,
    patch_size: int = 16,
    temporal_patch_size: int = 2,
    merge_size: int = 2,
    seed: int = 123,
) -> tuple[dict[str, torch.Tensor], dict[str, torch.Tensor], dict[str, object], dict[str, object], dict[str, object]]:
    """Build deterministic tiny 2-layer LFM3-VL (layer 0 = 2D conv, layer 1 = 2D-RoPE attn) + projector."""
    gen = torch.Generator().manual_seed(seed)

    def _randn(*shape: int, scale: float = 0.08) -> torch.Tensor:
        return torch.randn(shape, generator=gen, dtype=torch.float32) * scale

    d_head = vis_embd // vis_heads
    kv_dim = vis_heads_kv * d_head

    vision_state: dict[str, torch.Tensor] = {
        "patchifier.weight": _randn(vis_embd, 3 * temporal_patch_size * patch_size * patch_size, scale=0.04),
        "embedding_norm.weight": torch.ones(vis_embd, dtype=torch.float32) + _randn(vis_embd, scale=0.05),
        # Layer 0: 2D spatial conv + SwiGLU FFN
        "layers.0.operator_norm.weight": torch.ones(vis_embd, dtype=torch.float32) + _randn(vis_embd, scale=0.05),
        "layers.0.conv.in_proj.weight": _randn(3 * vis_embd, vis_embd),
        "layers.0.conv.spatial_conv.weight": _randn(vis_embd, 1, 3, 3, scale=0.1),
        "layers.0.conv.out_proj.weight": _randn(vis_embd, vis_embd),
        "layers.0.ffn_norm.weight": torch.ones(vis_embd, dtype=torch.float32) + _randn(vis_embd, scale=0.05),
        "layers.0.feed_forward.w1.weight": _randn(vis_ff, vis_embd),
        "layers.0.feed_forward.w3.weight": _randn(vis_ff, vis_embd),
        "layers.0.feed_forward.w2.weight": _randn(vis_embd, vis_ff),
        # Layer 1: 2D-RoPE GQA attention + SwiGLU FFN
        "layers.1.operator_norm.weight": torch.ones(vis_embd, dtype=torch.float32) + _randn(vis_embd, scale=0.05),
        "layers.1.self_attn.q_proj.weight": _randn(vis_embd, vis_embd),
        "layers.1.self_attn.k_proj.weight": _randn(kv_dim, vis_embd),
        "layers.1.self_attn.v_proj.weight": _randn(kv_dim, vis_embd),
        "layers.1.self_attn.out_proj.weight": _randn(vis_embd, vis_embd),
        "layers.1.self_attn.q_layernorm.weight": torch.ones(d_head, dtype=torch.float32) + _randn(d_head, scale=0.05),
        "layers.1.self_attn.k_layernorm.weight": torch.ones(d_head, dtype=torch.float32) + _randn(d_head, scale=0.05),
        "layers.1.ffn_norm.weight": torch.ones(vis_embd, dtype=torch.float32) + _randn(vis_embd, scale=0.05),
        "layers.1.feed_forward.w1.weight": _randn(vis_ff, vis_embd),
        "layers.1.feed_forward.w3.weight": _randn(vis_ff, vis_embd),
        "layers.1.feed_forward.w2.weight": _randn(vis_embd, vis_ff),
    }

    proj_in = vis_embd * merge_size * merge_size
    proj_mid = text_hidden_size
    projector_state: dict[str, torch.Tensor] = {
        "layer_norm.weight": torch.ones(vis_embd, dtype=torch.float32) + _randn(vis_embd, scale=0.05),
        "layer_norm.bias": _randn(vis_embd, scale=0.02),
        "linear_1.weight": _randn(proj_mid, proj_in),
        "linear_1.bias": _randn(proj_mid, scale=0.02),
        "linear_2.weight": _randn(text_hidden_size, proj_mid),
        "linear_2.bias": _randn(text_hidden_size, scale=0.02),
    }

    vision_config: dict[str, object] = {
        "hidden_size": vis_embd,
        "intermediate_size": vis_ff,
        "num_hidden_layers": 2,
        "num_attention_heads": vis_heads,
        "num_key_value_heads": vis_heads_kv,
        "patch_size": patch_size,
        "temporal_patch_size": temporal_patch_size,
        "spatial_merge_size": merge_size,
        "in_channels": 3,
        "conv_kernel_size": 3,
        "norm_eps": 1e-5,
        "rope_parameters": {"rope_theta": 1_000_000.0},
        "image_size": 32,
        "min_pixels": 1024,
        "max_pixels": 4096,
    }
    projector_config: dict[str, object] = {
        "projector_hidden_act": "gelu",
        "projector_bias": True,
        "projector_layer_norm_eps": 1e-6,
        "downsample_factor": merge_size,
    }
    preproc_config: dict[str, object] = {
        "size": {"shortest_edge": 1024, "longest_edge": 4096},
        "resample": 3,
        "image_mean": [0.5, 0.5, 0.5],
        "image_std": [0.5, 0.5, 0.5],
    }
    return vision_state, projector_state, vision_config, projector_config, preproc_config


def _pytorch_lfm3vl_forward(
    img_u8: np.ndarray,
    vision_state: dict[str, torch.Tensor],
    projector_state: dict[str, torch.Tensor],
    vision_config: dict[str, object],
) -> torch.Tensor:
    """Reference PyTorch forward matching `tools/mtmd/models/lfm3vl.cpp`."""
    p = int(vision_config["patch_size"])
    n_embd = int(vision_config["hidden_size"])
    n_head = int(vision_config["num_attention_heads"])
    n_head_kv = int(vision_config["num_key_value_heads"])
    eps = float(vision_config["norm_eps"])
    d_head = n_embd // n_head

    # img_u8: [H, W, 3] -> [1, 3, H, W] normalized by mean=0.5, std=0.5
    x = torch.from_numpy(img_u8.astype(np.float32)).permute(2, 0, 1).unsqueeze(0)
    x = (x / 255.0 - 0.5) / 0.5
    gh = x.shape[2] // p
    gw = x.shape[3] // p

    w = vision_state["patchifier.weight"].reshape(n_embd, 3, 2, p, p)
    inp = F.conv2d(x, w[:, :, 0], stride=p) + F.conv2d(x, w[:, :, 1], stride=p)
    inp = inp.squeeze(0).flatten(1).transpose(0, 1).contiguous()  # [gh*gw, n_embd]
    inpL = _rms_norm(inp, vision_state["embedding_norm.weight"], eps)

    # Layer 0: Conv block
    cur = _rms_norm(inpL, vision_state["layers.0.operator_norm.weight"], eps)
    proj = F.linear(cur, vision_state["layers.0.conv.in_proj.weight"])
    first, middle, third = proj.split(n_embd, dim=-1)
    gated = (first * third).reshape(1, gh, gw, n_embd).permute(0, 3, 1, 2).contiguous()
    conv_out = F.conv2d(gated, vision_state["layers.0.conv.spatial_conv.weight"], padding=1, groups=n_embd)
    conv_out = conv_out.permute(0, 2, 3, 1).reshape(gh * gw, n_embd)
    cur = F.linear(middle * conv_out, vision_state["layers.0.conv.out_proj.weight"])
    inpL = inpL + cur
    cur = _rms_norm(inpL, vision_state["layers.0.ffn_norm.weight"], eps)
    ffn = F.linear(
        F.silu(F.linear(cur, vision_state["layers.0.feed_forward.w1.weight"]))
        * F.linear(cur, vision_state["layers.0.feed_forward.w3.weight"]),
        vision_state["layers.0.feed_forward.w2.weight"],
    )
    inpL = inpL + ffn

    # Layer 1: Attention block
    cur = _rms_norm(inpL, vision_state["layers.1.operator_norm.weight"], eps)
    q = F.linear(cur, vision_state["layers.1.self_attn.q_proj.weight"]).reshape(gh * gw, n_head, d_head)
    k = F.linear(cur, vision_state["layers.1.self_attn.k_proj.weight"]).reshape(gh * gw, n_head_kv, d_head)
    v = F.linear(cur, vision_state["layers.1.self_attn.v_proj.weight"]).reshape(gh * gw, n_head_kv, d_head)
    q = _rms_norm(q, vision_state["layers.1.self_attn.q_layernorm.weight"], eps)
    k = _rms_norm(k, vision_state["layers.1.self_attn.k_layernorm.weight"], eps)
    q = _apply_vision_2d_rope(q, gh, gw)
    k = _apply_vision_2d_rope(k, gh, gw)
    if n_head_kv != n_head:
        repeat = n_head // n_head_kv
        k = k.repeat_interleave(repeat, dim=1)
        v = v.repeat_interleave(repeat, dim=1)
    q_t = q.transpose(0, 1)  # [n_head, n_pos, d_head]
    k_t = k.transpose(0, 1)
    v_t = v.transpose(0, 1)
    scores = torch.matmul(q_t, k_t.transpose(-2, -1)) / math.sqrt(d_head)
    attn = torch.matmul(F.softmax(scores, dim=-1), v_t).transpose(0, 1).reshape(gh * gw, n_embd)
    cur = F.linear(attn, vision_state["layers.1.self_attn.out_proj.weight"])
    inpL = inpL + cur
    cur = _rms_norm(inpL, vision_state["layers.1.ffn_norm.weight"], eps)
    ffn = F.linear(
        F.silu(F.linear(cur, vision_state["layers.1.feed_forward.w1.weight"]))
        * F.linear(cur, vision_state["layers.1.feed_forward.w3.weight"]),
        vision_state["layers.1.feed_forward.w2.weight"],
    )
    inpL = inpL + ffn

    # Projector: LayerNorm(1e-6) -> 2x2 spatial interleave -> linear_1 -> GELU(erf) -> linear_2
    emb = F.layer_norm(
        inpL,
        (n_embd,),
        weight=projector_state["layer_norm.weight"],
        bias=projector_state["layer_norm.bias"],
        eps=1e-6,
    )
    emb = emb.reshape(gh // 2, 2, gw // 2, 2, n_embd).permute(0, 2, 1, 3, 4).reshape((gh // 2) * (gw // 2), 4 * n_embd)
    emb = F.linear(emb, projector_state["linear_1.weight"], projector_state["linear_1.bias"])
    emb = F.gelu(emb, approximate="none")
    emb = F.linear(emb, projector_state["linear_2.weight"], projector_state["linear_2.bias"])
    return emb


def _build_synthetic_visual_lora(hidden_size: int = 64, intermediate_size: int = 128, rank: int = 4) -> dict[str, torch.Tensor]:
    """Non-zero visual LoRA targeting tiny_lfm3_gguf's conv, attention, and FFN layers."""
    gen = torch.Generator().manual_seed(777)

    def _pair(in_dim: int, out_dim: int) -> tuple[torch.Tensor, torch.Tensor]:
        # Make magnitude strong enough to produce clear logit shifts when active (scale=1.0).
        a = torch.randn((rank, in_dim), generator=gen, dtype=torch.float32) * 0.5
        b = torch.randn((out_dim, rank), generator=gen, dtype=torch.float32) * 0.5
        return a, b

    state: dict[str, torch.Tensor] = {}
    targets = [
        ("model.layers.0.conv.in_proj", hidden_size, 3 * hidden_size),
        ("model.layers.0.conv.out_proj", hidden_size, hidden_size),
        ("model.layers.1.self_attn.q_proj", hidden_size, hidden_size),
        ("model.layers.1.self_attn.o_proj", hidden_size, hidden_size),
        ("model.layers.1.feed_forward.w1", hidden_size, intermediate_size),
        ("model.layers.1.feed_forward.w2", intermediate_size, hidden_size),
        ("model.layers.1.feed_forward.w3", hidden_size, intermediate_size),
    ]
    for mod_name, in_d, out_d in targets:
        a, b = _pair(in_d, out_d)
        state[f"{mod_name}.lora_A"] = a
        state[f"{mod_name}.lora_B"] = b
    return state


def _find_cached_lfm3_tokenizer() -> Path | None:
    hub = Path(os.environ.get("HF_HUB_CACHE") or (Path.home() / ".cache" / "huggingface" / "hub"))
    base = hub / "models--LiquidAI--LFM3-1.7B" / "snapshots"
    if base.is_dir():
        for snap in sorted(base.iterdir()):
            if (snap / "tokenizer.json").is_file() and (snap / "config.json").is_file():
                return snap
    return None


def _http_json(url: str, payload: dict | None = None, timeout: float = 60.0) -> tuple[int, dict]:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Content-Type": "application/json"} if data is not None else {}
    req = urllib.request.Request(url, data=data, headers=headers, method="POST" if data is not None else "GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return int(resp.status), json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")
        try:
            parsed = json.loads(body)
        except Exception:
            parsed = {"raw": body}
        return int(exc.code), parsed


class _LlamaServerHandle:
    def __init__(self, args: list[str], port: int) -> None:
        self.port = port
        self.url = f"http://127.0.0.1:{port}"
        env = dict(os.environ)
        env["LD_LIBRARY_PATH"] = f"{LLAMA_SERVER.parent}:{env.get('LD_LIBRARY_PATH', '')}"
        env["OMP_NUM_THREADS"] = "1"
        env["MKL_NUM_THREADS"] = "1"
        self.proc = subprocess.Popen(
            [str(LLAMA_SERVER), "--host", "127.0.0.1", "--port", str(port), "--threads", "2", "--ctx-size", "512", "-ngl", "0", *args],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=env,
        )

    def wait_ready(self, timeout: float = 30.0) -> None:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if self.proc.poll() is not None:
                out = self.proc.stdout.read() if self.proc.stdout else ""
                raise RuntimeError(f"llama-server exited early ({self.proc.returncode}):\n{out[-2000:]}")
            try:
                status, body = _http_json(f"{self.url}/health", timeout=1.0)
                if status == 200 and body.get("status") == "ok":
                    return
            except Exception:
                pass
            time.sleep(0.1)
        self.close()
        raise TimeoutError("llama-server did not become healthy in time")

    def tail_output(self) -> str:
        self.close()
        if self.proc.stdout:
            return self.proc.stdout.read()[-3000:]
        return ""

    def close(self) -> None:
        if self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(timeout=5.0)
            except subprocess.TimeoutExpired:
                self.proc.kill()
                self.proc.wait(timeout=5.0)

    def __enter__(self) -> "_LlamaServerHandle":
        self.wait_ready()
        return self

    def __exit__(self, *args) -> None:
        self.close()


def test_export_vision_bridge_mmproj_and_visual_lora(tmp_path: Path) -> None:
    """Export synthetic LFM3-VL dir + vision-bridge.pt checkpoint into mmproj.gguf and visual-lora.gguf."""
    from safetensors.torch import save_file

    vision_state, projector_state, vision_cfg, proj_cfg, preproc_cfg = _build_synthetic_lfm3vl(text_hidden_size=64)

    # Create a minimal HF-style VL directory on disk
    vl_dir = tmp_path / "vl-base"
    vl_dir.mkdir()
    hf_tensors = {f"model.vision_tower.{k}": v for k, v in vision_state.items()}
    hf_tensors.update({f"model.multi_modal_projector.{k}": torch.zeros_like(v) for k, v in projector_state.items()})
    save_file(hf_tensors, str(vl_dir / "model.safetensors"))
    (vl_dir / "config.json").write_text(
        json.dumps({"model_type": "lfm3_vl", "vision_config": vision_cfg, **proj_cfg}),
        encoding="utf-8",
    )
    (vl_dir / "preprocessor_config.json").write_text(json.dumps(preproc_cfg), encoding="utf-8")

    # Save a natlang.vision-bridge/1 checkpoint with updated projector weights AND visual_lora_state
    vlora_state = _build_synthetic_visual_lora(hidden_size=64, intermediate_size=128, rank=4)
    ckpt_path = tmp_path / "vision-bridge.pt"
    torch.save(
        {
            "schema": "natlang.vision-bridge/1",
            "target_policy_sha256": "deadbeef" * 8,
            "trainable_mode": "projector_only_visual_lora_r4",
            "step": 42,
            "projector_state": projector_state,
            "vision_layer_state": {},
            "visual_lora_config": {"rank": 4, "alpha": 32.0},
            "visual_lora_state": vlora_state,
        },
        ckpt_path,
    )

    out_mmproj = tmp_path / "out" / "mmproj.gguf"
    out_vlora = tmp_path / "out" / "visual-lora.gguf"
    receipt = exporter.export_vision_bridge(
        out_mmproj=out_mmproj,
        vl_model=vl_dir,
        bridge_checkpoint=ckpt_path,
        out_visual_lora=out_vlora,
        outtype="f32",
        lora_outtype="f32",
        llama_cpp=LLAMA_CPP,
    )

    assert out_mmproj.is_file()
    assert out_vlora.is_file()
    assert receipt["mmproj"]["projector_type"] == "lfm3vl"
    assert receipt["mmproj"]["projection_dim"] == 64
    assert receipt["visual_lora"]["rank"] == 4
    assert receipt["visual_lora"]["alpha"] == 32.0
    assert receipt["visual_lora"]["num_modules"] == 7

    # Inspect mmproj.gguf metadata and tensors
    mm_reader = gguf.GGUFReader(str(out_mmproj))
    mm_fields = {k: v.contents() for k, v in mm_reader.fields.items()}
    assert mm_fields["general.architecture"] == "clip"
    assert mm_fields["clip.vision.projector_type"] == "lfm3vl"
    assert mm_fields["clip.has_vision_encoder"] is True
    assert mm_fields["clip.vision.projection_dim"] == 64
    assert mm_fields["natlang.vision_bridge.step"] == 42
    mm_names = {t.name for t in mm_reader.tensors}
    assert {
        "v.patch_embd.weight",
        "v.patch_embd.weight.1",
        "v.embedding_norm.weight",
        "v.blk.0.conv2d_in_proj.weight",
        "v.blk.0.conv2d_spatial.weight",
        "v.blk.0.conv2d_out_proj.weight",
        "v.blk.1.attn_q.weight",
        "v.blk.1.attn_q_norm.weight",
        "mm.input_norm.weight",
        "mm.input_norm.bias",
        "mm.0.weight",
        "mm.0.bias",
        "mm.2.weight",
        "mm.2.bias",
    }.issubset(mm_names)

    # Verify projector_state override actually replaced the zero base projector
    mm2_tensor = next(t for t in mm_reader.tensors if t.name == "mm.2.weight")
    np.testing.assert_allclose(mm2_tensor.data, projector_state["linear_2.weight"].numpy(), atol=1e-6)

    # Inspect visual-lora.gguf metadata and tensors
    lora_reader = gguf.GGUFReader(str(out_vlora))
    lora_fields = {k: v.contents() for k, v in lora_reader.fields.items()}
    assert lora_fields["general.architecture"] == "lfm3"
    assert lora_fields["general.type"] == "adapter"
    assert lora_fields["adapter.type"] == "lora"
    assert abs(float(lora_fields["adapter.lora.alpha"]) - 32.0) < 1e-6
    assert lora_fields["adapter.lora.visual_gated"] is True
    lora_names = {t.name for t in lora_reader.tensors}
    assert {
        "blk.0.shortconv.in_proj.weight.lora_a",
        "blk.0.shortconv.in_proj.weight.lora_b",
        "blk.1.attn_q.weight.lora_a",
        "blk.1.attn_q.weight.lora_b",
        "blk.1.attn_output.weight.lora_a",
        "blk.1.attn_output.weight.lora_b",
        "blk.1.ffn_gate.weight.lora_a",
        "blk.1.ffn_down.weight.lora_b",
    }.issubset(lora_names)


@pytest.mark.skipif(not LLAMA_SERVER.is_file(), reason="CPU llama-server binary not built")
def test_llama_server_multimodal_images_and_visual_lora_cpu(tmp_path: Path) -> None:
    """End-to-end CPU server test: /v1/neuralese/info, image_url inference, bit-exact text-only, visual LoRA gating, and projector parity."""
    import tiny_lfm3_gguf

    tok_dir = _find_cached_lfm3_tokenizer()
    if tok_dir is None:
        pytest.skip("LFM3-1.7B tokenizer not present in local HF cache")

    # 1. Build tiny 6-layer, 64-wide LFM3 GGUF on CPU
    model_gguf = tiny_lfm3_gguf.build(tmp_path / "tiny-lfm3", LLAMA_CPP, tokenizer=tok_dir, outtype="f32")
    assert model_gguf.is_file()

    # 2. Export synthetic LFM3-VL mmproj.gguf (f32) and visual-lora.gguf (f32)
    vision_state, projector_state, vision_cfg, proj_cfg, preproc_cfg = _build_synthetic_lfm3vl(text_hidden_size=64)
    mmproj_gguf = tmp_path / "mmproj.gguf"
    exporter.export_mmproj_from_state(
        vision_state,
        projector_state,
        mmproj_gguf,
        vision_config=vision_cfg,
        projector_config=proj_cfg,
        preprocessor_config=preproc_cfg,
        outtype="f32",
        llama_cpp=LLAMA_CPP,
    )
    vlora_state = _build_synthetic_visual_lora(hidden_size=64, intermediate_size=128, rank=4)
    vlora_gguf = tmp_path / "visual-lora.gguf"
    exporter.export_visual_lora_gguf(
        vlora_state,
        vlora_gguf,
        alpha=32.0,
        arch="lfm3",
        outtype="f32",
        llama_cpp=LLAMA_CPP,
    )

    # 3. Direct numerical parity check: PyTorch LFM3-VL forward vs C++ libmtmd (`clip_graph_lfm3vl`)
    img_red = np.zeros((32, 32, 3), dtype=np.uint8)
    img_red[:, :, 0] = 220
    img_red[:, :, 1] = 40
    img_red[:, :, 2] = 20
    img_blue = np.zeros((32, 32, 3), dtype=np.uint8)
    img_blue[:, :, 0] = 15
    img_blue[:, :, 1] = 60
    img_blue[:, :, 2] = 240

    if LIB_MTMD.is_file() and LIB_LLAMA.is_file():
        probe_cpp = tmp_path / "mtmd_parity_probe.cpp"
        probe_bin = tmp_path / "mtmd_parity_probe"
        probe_cpp.write_text(
            r"""
#include <cstdio>
#include <cstdlib>
#include <vector>
#include "llama.h"
#include "mtmd.h"
#include "mtmd-helper.h"

int main(int argc, char ** argv) {
    if (argc < 4) return 2;
    llama_backend_init();
    auto mparams = llama_model_default_params();
    mparams.n_gpu_layers = 0;
    llama_model * model = llama_model_load_from_file(argv[1], mparams);
    if (!model) return 3;
    auto cparams = mtmd_context_params_default();
    cparams.use_gpu = false;
    cparams.n_threads = 2;
    cparams.warmup = false;
    mtmd_context * mctx = mtmd_init_from_file(argv[2], model, cparams);
    if (!mctx) return 4;
    auto bmp_wrap = mtmd_helper_bitmap_init_from_file(mctx, argv[3], false, mtmd_helper_init_opt_default());
    mtmd_bitmap * bmp = bmp_wrap.bitmap;
    if (!bmp) return 5;
    std::string prompt = std::string(mtmd_default_marker());
    mtmd_input_text inp = { prompt.c_str(), prompt.size(), false, true };
    mtmd_input_chunks * chunks = mtmd_input_chunks_init();
    const mtmd_bitmap * bmps[1] = { bmp };
    if (mtmd_tokenize(mctx, chunks, &inp, bmps, 1) != 0) return 6;
    const size_t n_chunks = mtmd_input_chunks_size(chunks);
    const int n_embd = llama_model_n_embd(model);
    for (size_t i = 0; i < n_chunks; ++i) {
        const mtmd_input_chunk * ch = mtmd_input_chunks_get(chunks, i);
        if (mtmd_input_chunk_get_type(ch) == MTMD_INPUT_CHUNK_TYPE_IMAGE) {
            if (mtmd_encode_chunk(mctx, ch) != 0) return 7;
            const size_t n_tok = mtmd_input_chunk_get_n_tokens(ch);
            const float * emb = mtmd_get_output_embd(mctx);
            std::printf("%zu %d\n", n_tok, n_embd);
            for (size_t j = 0; j < n_tok * (size_t)n_embd; ++j) {
                std::printf("%.9g%s", emb[j], (j + 1 == n_tok * (size_t)n_embd) ? "\n" : " ");
            }
            break;
        }
    }
    mtmd_input_chunks_free(chunks);
    mtmd_bitmap_free(bmp);
    mtmd_free(mctx);
    llama_model_free(model);
    return 0;
}
""",
            encoding="utf-8",
        )
        compile_res = subprocess.run(
            [
                "g++",
                "-std=c++17",
                "-O2",
                str(probe_cpp),
                f"-I{LLAMA_CPP / 'include'}",
                f"-I{LLAMA_CPP / 'ggml' / 'include'}",
                f"-I{LLAMA_CPP / 'tools' / 'mtmd'}",
                f"-L{LLAMA_SERVER.parent}",
                f"-Wl,-rpath,{LLAMA_SERVER.parent}",
                "-lmtmd",
                "-lllama",
                "-o",
                str(probe_bin),
            ],
            capture_output=True,
            text=True,
        )
        assert compile_res.returncode == 0, f"probe compile failed:\n{compile_res.stderr}"

        png_path = tmp_path / "red.png"
        png_path.write_bytes(_encode_rgb_png(img_red))
        run_res = subprocess.run(
            [str(probe_bin), str(model_gguf), str(mmproj_gguf), str(png_path)],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            check=True,
        )
        lines = [ln.strip() for ln in run_res.stdout.strip().splitlines() if ln.strip()]
        n_tok_s, n_embd_s = lines[-2].split()
        cpp_emb = np.array([float(x) for x in lines[-1].split()], dtype=np.float32).reshape(int(n_tok_s), int(n_embd_s))
        pt_emb = _pytorch_lfm3vl_forward(img_red, vision_state, projector_state, vision_cfg).detach().numpy()
        assert cpp_emb.shape == pt_emb.shape == (1, 64)
        max_abs_diff = float(np.max(np.abs(cpp_emb - pt_emb)))
        cos_sim = float(
            np.dot(cpp_emb.ravel(), pt_emb.ravel())
            / (np.linalg.norm(cpp_emb.ravel()) * np.linalg.norm(pt_emb.ravel()) + 1e-12)
        )
        print(f"[parity] PyTorch vs libmtmd LFM3-VL projector: max_abs_diff={max_abs_diff:.6g}, cos_sim={cos_sim:.9f}")
        # ggml_conv_2d im2col uses F16 intermediates (~1.5e-4 max abs diff, >0.99999 cosine)
        assert max_abs_diff < 5e-4, f"PyTorch vs libmtmd LFM3-VL projector max_abs_diff={max_abs_diff}"
        assert cos_sim > 0.99999, f"PyTorch vs libmtmd LFM3-VL projector cos_sim={cos_sim}"

    text_req = {
        "messages": [{"role": "user", "content": "Hello world"}],
        "temperature": 0.0,
        "max_tokens": 4,
        "logprobs": True,
        "top_logprobs": 5,
    }
    red_b64 = base64.b64encode(_encode_rgb_png(img_red)).decode("ascii")
    blue_b64 = base64.b64encode(_encode_rgb_png(img_blue)).decode("ascii")
    img_req_red = {
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{red_b64}"}},
                    {"type": "text", "text": "What color is this?"},
                ],
            }
        ],
        "temperature": 0.0,
        "max_tokens": 4,
        "logprobs": True,
        "top_logprobs": 5,
    }
    img_req_blue = {
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{blue_b64}"}},
                    {"type": "text", "text": "What color is this?"},
                ],
            }
        ],
        "temperature": 0.0,
        "max_tokens": 4,
        "logprobs": True,
        "top_logprobs": 5,
    }

    # 4. Baseline server WITHOUT --mmproj or --visual-lora
    with _LlamaServerHandle(["-m", str(model_gguf)], _find_free_port()) as srv:
        status, info = _http_json(f"{srv.url}/v1/neuralese/info")
        assert status == 200
        assert info["native.images"] is False
        assert "native.images" not in info["capabilities"]
        assert info["native"]["images"] is False
        assert info["native"]["visual_lora"] is False

        # image_url must fail cleanly without --mmproj
        img_status, img_err = _http_json(f"{srv.url}/v1/chat/completions", img_req_red)
        assert img_status >= 400
        assert "mmproj" in json.dumps(img_err).lower() or "image" in json.dumps(img_err).lower()

        # Record baseline text-only output & first-token logprobs
        t_status, base_text_resp = _http_json(f"{srv.url}/v1/chat/completions", text_req)
        assert t_status == 200
        base_text_content = base_text_resp["choices"][0]["message"]["content"]
        base_text_lp = [
            (e["token"], e["logprob"])
            for e in base_text_resp["choices"][0]["logprobs"]["content"][0]["top_logprobs"]
        ]

    # 5. Multimodal server WITH --mmproj AND --visual-lora
    with _LlamaServerHandle(
        ["-m", str(model_gguf), "--mmproj", str(mmproj_gguf), "--visual-lora", str(vlora_gguf)],
        _find_free_port(),
    ) as srv:
        status, info = _http_json(f"{srv.url}/v1/neuralese/info")
        assert status == 200
        assert info["native.images"] is True
        assert "native.images" in info["capabilities"]
        assert "native.visual_lora" in info["capabilities"]
        assert info["native"]["images"] is True
        assert info["native"]["visual_lora"] is True
        assert info["vision_bridge"] == {"mmproj_loaded": True, "visual_lora_loaded": True}

        # 5a. Text-only BEFORE any image must be bit-exact identical to baseline (visual LoRA scale == 0.0)
        t_status, mm_text_resp_before = _http_json(f"{srv.url}/v1/chat/completions", text_req)
        assert t_status == 200
        assert mm_text_resp_before["choices"][0]["message"]["content"] == base_text_content
        mm_text_lp_before = [
            (e["token"], e["logprob"])
            for e in mm_text_resp_before["choices"][0]["logprobs"]["content"][0]["top_logprobs"]
        ]
        assert mm_text_lp_before == base_text_lp

        # 5b. Multimodal image_url requests (red vs blue) succeed and produce distinct logprobs
        r_status, red_resp = _http_json(f"{srv.url}/v1/chat/completions", img_req_red)
        assert r_status == 200, f"red image request failed: {red_resp}\nserver logs:\n{srv.tail_output()}"
        b_status, blue_resp = _http_json(f"{srv.url}/v1/chat/completions", img_req_blue)
        assert b_status == 200, f"blue image request failed: {blue_resp}"
        red_lp = [
            (e["token"], e["logprob"])
            for e in red_resp["choices"][0]["logprobs"]["content"][0]["top_logprobs"]
        ]
        blue_lp = [
            (e["token"], e["logprob"])
            for e in blue_resp["choices"][0]["logprobs"]["content"][0]["top_logprobs"]
        ]
        assert red_lp != blue_lp, "distinct inline images must change model logprobs"

        # 5c. Visual-LoRA activation proof: explicit scale=0.0 override on the SAME image produces different logprobs
        img_req_red_no_vlora = {**img_req_red, "lora": [{"id": 0, "scale": 0.0}]}
        r0_status, red_no_vlora_resp = _http_json(f"{srv.url}/v1/chat/completions", img_req_red_no_vlora)
        assert r0_status == 200
        red_no_vlora_lp = [
            (e["token"], e["logprob"])
            for e in red_no_vlora_resp["choices"][0]["logprobs"]["content"][0]["top_logprobs"]
        ]
        assert red_lp != red_no_vlora_lp, "visual LoRA must automatically activate at scale 1.0 for image requests"

        # 5d. Text-only AFTER image requests must return to BIT-EXACT baseline (visual LoRA cleanly deactivated to 0.0)
        t2_status, mm_text_resp_after = _http_json(f"{srv.url}/v1/chat/completions", text_req)
        assert t2_status == 200
        assert mm_text_resp_after["choices"][0]["message"]["content"] == base_text_content
        mm_text_lp_after = [
            (e["token"], e["logprob"])
            for e in mm_text_resp_after["choices"][0]["logprobs"]["content"][0]["top_logprobs"]
        ]
        assert mm_text_lp_after == base_text_lp
