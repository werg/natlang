#!/usr/bin/env python3
"""Export a NatLang LFM3 Vision Bridge (`vision-bridge.pt` + LFM3-VL vision tower) to llama.cpp GGUF.

Produces:
  1. `mmproj.gguf` (`general.architecture = "clip"`, `clip.vision.projector_type = "lfm3vl"`):
     Compatible with `llama-server --mmproj` and `wllama` (`tools/mtmd/models/lfm3vl.cpp`).
     Merges the base LFM3-VL vision tower with any fine-tuned `projector_state` and optional
     `vision_layer_state` overrides from a `natlang.vision-bridge/1` checkpoint.
  2. Optional companion `visual-lora.gguf` (`general.type = "adapter"`, `adapter.type = "lora"`):
     When `visual_lora_state` is present in `vision-bridge.pt`, exports it for `llama-server --visual-lora`
     (scale 0.0 on text-only prompts for bit-exact text logits, scale 1.0 automatically on requests
     containing inline images).

Works both on full `LiquidAI/LFM3-VL-2B` snapshots and on synthetic/tiny checkpoints for CPU parity tests.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import sys
from typing import Any, Mapping
import uuid

import numpy as np
import torch


def _ensure_gguf_importable(llama_cpp: str | Path | None = None) -> Any:
    candidates: list[Path] = []
    if llama_cpp is not None:
        candidates.append(Path(llama_cpp).expanduser().resolve() / "gguf-py")
    repo_root = Path(__file__).resolve().parents[2]
    candidates.extend(
        [
            repo_root.parent / "llama.cpp-neuralese" / "gguf-py",
            repo_root / "third_party" / "llama.cpp" / "gguf-py",
        ]
    )
    for cand in candidates:
        if cand.is_dir() and str(cand) not in sys.path:
            sys.path.insert(0, str(cand))
    import gguf  # noqa: PLC0415

    return gguf


_HF_LORA_LAYER_RE = re.compile(r"^(?:port\.hf\.)?(?:model\.)?layers\.(\d+)\.(.+?)(?:\.weight)?$")

_HF_LORA_TO_GGUF: dict[str, str] = {
    "self_attn.q_proj": "attn_q",
    "self_attn.k_proj": "attn_k",
    "self_attn.v_proj": "attn_v",
    "self_attn.out_proj": "attn_output",
    "self_attn.o_proj": "attn_output",
    "self_attn.gate": "attn_gate",
    "self_attn.gate_proj": "attn_gate",
    "conv.in_proj": "shortconv.in_proj",
    "shortconv.in_proj": "shortconv.in_proj",
    "conv.out_proj": "shortconv.out_proj",
    "shortconv.out_proj": "shortconv.out_proj",
    "feed_forward.w1": "ffn_gate",
    "mlp.gate_proj": "ffn_gate",
    "feed_forward.w3": "ffn_up",
    "mlp.up_proj": "ffn_up",
    "feed_forward.w2": "ffn_down",
    "mlp.down_proj": "ffn_down",
}

_VISION_LAYER_RE = re.compile(r"^layers\.(\d+)\.(.+)$")

_VISION_SUB_TO_GGUF: dict[str, str] = {
    "operator_norm.weight": "ln1.weight",
    "ffn_norm.weight": "ln2.weight",
    "conv.in_proj.weight": "conv2d_in_proj.weight",
    "conv.spatial_conv.weight": "conv2d_spatial.weight",
    "conv.out_proj.weight": "conv2d_out_proj.weight",
    "self_attn.q_proj.weight": "attn_q.weight",
    "self_attn.k_proj.weight": "attn_k.weight",
    "self_attn.v_proj.weight": "attn_v.weight",
    "self_attn.out_proj.weight": "attn_out.weight",
    "self_attn.o_proj.weight": "attn_out.weight",
    "self_attn.q_layernorm.weight": "attn_q_norm.weight",
    "self_attn.k_layernorm.weight": "attn_k_norm.weight",
    "feed_forward.w1.weight": "ffn_gate.weight",
    "feed_forward.w3.weight": "ffn_up.weight",
    "feed_forward.w2.weight": "ffn_down.weight",
}

_PROJECTOR_TO_GGUF: dict[str, str] = {
    "layer_norm.weight": "mm.input_norm.weight",
    "layer_norm.bias": "mm.input_norm.bias",
    "linear_1.weight": "mm.0.weight",
    "linear_1.bias": "mm.0.bias",
    "linear_2.weight": "mm.2.weight",
    "linear_2.bias": "mm.2.bias",
}


def map_lora_target_to_gguf(name: str) -> str:
    """Map a PyTorch LFM3 module path (e.g. ``model.layers.0.conv.in_proj``) to its GGUF weight name."""
    if name.startswith("blk."):
        return name if name.endswith(".weight") else f"{name}.weight"
    m = _HF_LORA_LAYER_RE.fullmatch(name)
    if m is None:
        raise ValueError(f"Unsupported visual LoRA target module: {name!r}")
    layer, sub = m.group(1), m.group(2)
    mapped = _HF_LORA_TO_GGUF.get(sub)
    if mapped is None:
        raise ValueError(f"Unsupported visual LoRA submodule {sub!r} in {name!r}")
    return f"blk.{layer}.{mapped}.weight"


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while True:
            chunk = f.read(1 << 20)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def _to_gguf_array(gguf_mod: Any, tensor: torch.Tensor, qtype: Any) -> tuple[np.ndarray, Any]:
    arr = tensor.detach().cpu().to(torch.float32).contiguous().numpy()
    if qtype == gguf_mod.GGMLQuantizationType.F32:
        return arr.astype(np.float32, copy=False), qtype
    if qtype == gguf_mod.GGMLQuantizationType.F16:
        return arr.astype(np.float16), qtype
    if qtype == gguf_mod.GGMLQuantizationType.BF16:
        return gguf_mod.quants.quantize(arr, qtype), qtype
    if qtype == gguf_mod.GGMLQuantizationType.Q8_0:
        if arr.ndim >= 2 and arr.shape[-1] % 32 == 0:
            return gguf_mod.quants.quantize(arr, qtype), qtype
        return arr.astype(np.float16), gguf_mod.GGMLQuantizationType.F16
    return gguf_mod.quants.quantize(arr, qtype), qtype


def _resolve_outtype(gguf_mod: Any, outtype: str) -> tuple[Any, Any]:
    key = outtype.lower()
    mapping = {
        "f32": (gguf_mod.GGMLQuantizationType.F32, gguf_mod.LlamaFileType.ALL_F32),
        "f16": (gguf_mod.GGMLQuantizationType.F16, gguf_mod.LlamaFileType.MOSTLY_F16),
        "bf16": (gguf_mod.GGMLQuantizationType.BF16, gguf_mod.LlamaFileType.MOSTLY_BF16),
        "q8_0": (gguf_mod.GGMLQuantizationType.Q8_0, gguf_mod.LlamaFileType.MOSTLY_Q8_0),
    }
    if key not in mapping:
        raise ValueError(f"Unsupported outtype {outtype!r}; expected one of {sorted(mapping)}")
    return mapping[key]


def _atomic_write_gguf(writer_fn, out_path: Path) -> Path:
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_path.parent / f".{out_path.name}.{os.getpid()}.{uuid.uuid4().hex}.tmp"
    try:
        writer_fn(tmp)
        os.replace(tmp, out_path)
    except BaseException:
        if tmp.exists():
            tmp.unlink(missing_ok=True)
        raise
    return out_path


def _load_vl_dir_state_and_config(
    vl_dir: Path,
) -> tuple[dict[str, torch.Tensor], dict[str, torch.Tensor], dict[str, Any], dict[str, Any]]:
    from safetensors import safe_open

    config_path = vl_dir / "config.json"
    if not config_path.is_file():
        raise FileNotFoundError(f"missing config.json in {vl_dir}")
    config = json.loads(config_path.read_text(encoding="utf-8"))

    preproc_path = vl_dir / "preprocessor_config.json"
    preproc = json.loads(preproc_path.read_text(encoding="utf-8")) if preproc_path.is_file() else {}

    vision_prefix = "model.vision_tower."
    projector_prefix = "model.multi_modal_projector."

    index_path = vl_dir / "model.safetensors.index.json"
    if index_path.is_file():
        weight_map = json.loads(index_path.read_text(encoding="utf-8")).get("weight_map") or {}
        shard_files = sorted(
            {
                vl_dir / shard
                for key, shard in weight_map.items()
                if key.startswith((vision_prefix, projector_prefix))
            }
        )
    else:
        single = vl_dir / "model.safetensors"
        if not single.is_file():
            raise FileNotFoundError(f"missing model.safetensors or index in {vl_dir}")
        shard_files = [single]

    vision_state: dict[str, torch.Tensor] = {}
    projector_state: dict[str, torch.Tensor] = {}
    for shard in shard_files:
        with safe_open(str(shard), framework="pt", device="cpu") as handle:
            for key in handle.keys():
                if key.startswith(vision_prefix):
                    vision_state[key[len(vision_prefix) :]] = handle.get_tensor(key)
                elif key.startswith(projector_prefix):
                    projector_state[key[len(projector_prefix) :]] = handle.get_tensor(key)
    if not vision_state or not projector_state:
        raise ValueError(
            f"expected both {vision_prefix}* and {projector_prefix}* tensors in {vl_dir}, "
            f"got {len(vision_state)} vision and {len(projector_state)} projector tensors"
        )
    return vision_state, projector_state, config, preproc


def export_visual_lora_gguf(
    visual_lora_state: Mapping[str, torch.Tensor],
    out_path: str | Path,
    *,
    alpha: float,
    arch: str = "lfm3",
    outtype: str = "f32",
    llama_cpp: str | Path | None = None,
    metadata: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """Export NatLang ``visual_lora_state`` (``{mod.lora_A, mod.lora_B}``) to a llama.cpp LoRA GGUF."""
    if not visual_lora_state:
        raise ValueError("visual_lora_state is empty; nothing to export")
    gguf_mod = _ensure_gguf_importable(llama_cpp)
    qtype, ftype = _resolve_outtype(gguf_mod, outtype)
    if qtype == gguf_mod.GGMLQuantizationType.Q8_0:
        # LoRA matrices are low-rank and small; keep at least F16 for accuracy.
        qtype = gguf_mod.GGMLQuantizationType.F16
        ftype = gguf_mod.LlamaFileType.MOSTLY_F16

    pairs: dict[str, dict[str, torch.Tensor]] = {}
    for key, tensor in sorted(visual_lora_state.items()):
        if key.endswith(".lora_A"):
            mod_name = key[: -len(".lora_A")]
            pairs.setdefault(mod_name, {})["A"] = tensor
        elif key.endswith(".lora_B"):
            mod_name = key[: -len(".lora_B")]
            pairs.setdefault(mod_name, {})["B"] = tensor
        else:
            raise ValueError(f"Unexpected visual_lora_state key {key!r}; expected *.lora_A or *.lora_B")

    rank: int | None = None
    tensors_to_write: list[tuple[str, np.ndarray, Any]] = []
    for mod_name in sorted(pairs):
        pair = pairs[mod_name]
        if "A" not in pair or "B" not in pair:
            raise ValueError(f"Incomplete visual LoRA pair for {mod_name!r}: {sorted(pair)}")
        a_t = pair["A"]
        b_t = pair["B"]
        if a_t.ndim != 2 or b_t.ndim != 2 or a_t.shape[0] != b_t.shape[1]:
            raise ValueError(
                f"Invalid visual LoRA shapes for {mod_name!r}: A={tuple(a_t.shape)}, B={tuple(b_t.shape)}"
            )
        r = int(a_t.shape[0])
        if rank is None:
            rank = r
        gguf_base = map_lora_target_to_gguf(mod_name)
        arr_a, qt_a = _to_gguf_array(gguf_mod, a_t, qtype)
        arr_b, qt_b = _to_gguf_array(gguf_mod, b_t, qtype)
        tensors_to_write.append((f"{gguf_base}.lora_a", arr_a, qt_a))
        tensors_to_write.append((f"{gguf_base}.lora_b", arr_b, qt_b))

    def _write(dst: Path) -> None:
        w = gguf_mod.GGUFWriter(str(dst), arch=arch)
        w.add_type(gguf_mod.GGUFType.ADAPTER)
        w.add_file_type(ftype)
        w.add_string(gguf_mod.Keys.Adapter.TYPE, "lora")
        w.add_float32(gguf_mod.Keys.Adapter.LORA_ALPHA, float(alpha))
        w.add_bool("adapter.lora.visual_gated", True)
        if metadata:
            for k, v in sorted(metadata.items()):
                if v is None:
                    continue
                if isinstance(v, bool):
                    w.add_bool(f"natlang.visual_lora.{k}", v)
                elif isinstance(v, int):
                    w.add_uint64(f"natlang.visual_lora.{k}", int(v)) if v >= 0 else w.add_int64(f"natlang.visual_lora.{k}", int(v))
                elif isinstance(v, float):
                    w.add_float32(f"natlang.visual_lora.{k}", float(v))
                else:
                    w.add_string(f"natlang.visual_lora.{k}", str(v))
        for name, arr, qt in tensors_to_write:
            w.add_tensor(name, arr, raw_dtype=qt)
        w.write_header_to_file()
        w.write_kv_data_to_file()
        w.write_tensors_to_file()
        w.close()

    final_path = _atomic_write_gguf(_write, Path(out_path))
    return {
        "path": str(final_path),
        "sha256": _sha256_file(final_path),
        "bytes": final_path.stat().st_size,
        "alpha": float(alpha),
        "rank": int(rank or 0),
        "num_modules": len(pairs),
        "num_tensors": len(tensors_to_write),
        "outtype": outtype,
    }


def export_mmproj_from_state(
    vision_state: Mapping[str, torch.Tensor],
    projector_state: Mapping[str, torch.Tensor],
    out_path: str | Path,
    *,
    vision_config: Mapping[str, Any],
    projector_config: Mapping[str, Any] | None = None,
    preprocessor_config: Mapping[str, Any] | None = None,
    outtype: str = "f16",
    llama_cpp: str | Path | None = None,
    metadata: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """Write an LFM3-VL ``mmproj.gguf`` directly from ``vision_state`` and ``projector_state``."""
    gguf_mod = _ensure_gguf_importable(llama_cpp)
    qtype, ftype = _resolve_outtype(gguf_mod, outtype)
    proj_cfg = dict(projector_config or {})
    preproc = dict(preprocessor_config or {})

    # Validate assumptions shared with tools/mtmd/models/lfm3vl.cpp
    hidden_act = proj_cfg.get("projector_hidden_act", "gelu")
    proj_bias = proj_cfg.get("projector_bias", True)
    proj_ln_eps = float(proj_cfg.get("projector_layer_norm_eps", 1e-6))
    if hidden_act != "gelu" or not proj_bias or abs(proj_ln_eps - 1e-6) > 1e-12:
        raise ValueError(
            f"Unsupported LFM3-VL projector settings for mtmd: hidden_act={hidden_act!r}, "
            f"projector_bias={proj_bias!r}, projector_layer_norm_eps={proj_ln_eps!r}"
        )

    patch_size = int(vision_config.get("patch_size", 16))
    temporal_patch_size = int(vision_config.get("temporal_patch_size", 2))
    merge_size = int(
        proj_cfg.get("downsample_factor", vision_config.get("spatial_merge_size", 2))
    )
    if merge_size != 2:
        raise ValueError(f"LFM3-VL mtmd requires spatial_merge_size=2, got {merge_size}")
    in_channels = int(vision_config.get("in_channels", 3))
    if in_channels != 3:
        raise ValueError(f"LFM3-VL mtmd requires in_channels=3, got {in_channels}")
    conv_kernel_size = int(vision_config.get("conv_kernel_size", 3))
    if conv_kernel_size != 3:
        raise ValueError(f"LFM3-VL mtmd requires conv_kernel_size=3, got {conv_kernel_size}")
    rope_params = vision_config.get("rope_parameters") or {}
    rope_theta = float(rope_params.get("rope_theta", vision_config.get("rope_theta", 1_000_000.0)))
    if abs(rope_theta - 1_000_000.0) > 1.0:
        raise ValueError(f"LFM3-VL mtmd hardcodes vision rope_theta=1e6, got {rope_theta}")

    n_embd = int(vision_config["hidden_size"])
    n_ff = int(vision_config["intermediate_size"])
    n_layer = int(vision_config["num_hidden_layers"])
    n_head = int(vision_config["num_attention_heads"])
    n_head_kv = int(vision_config.get("num_key_value_heads", n_head))
    norm_eps = float(vision_config.get("norm_eps", 1e-5))

    if "linear_2.weight" not in projector_state:
        raise ValueError("projector_state is missing 'linear_2.weight'")
    projection_dim = int(projector_state["linear_2.weight"].shape[0])

    size_cfg = preproc.get("size") or {}
    min_pixels = int(size_cfg.get("shortest_edge", vision_config.get("min_pixels", 65_536)))
    max_pixels = int(size_cfg.get("longest_edge", vision_config.get("max_pixels", 16_777_216)))
    image_size = int(vision_config.get("image_size", min(512, max(patch_size * merge_size, int(max_pixels**0.5)))))

    resample = preproc.get("resample", 3)
    if isinstance(resample, str):
        resize_algo = resample.lower()
    else:
        resize_algo = {2: "bilinear", 3: "bicubic"}.get(int(resample))
    if resize_algo not in ("bilinear", "bicubic"):
        raise ValueError(f"Unsupported image resize algo {resample!r}; expected bilinear or bicubic")

    image_mean = [float(x) for x in preproc.get("image_mean", (0.5, 0.5, 0.5))]
    image_std = [float(x) for x in preproc.get("image_std", (0.5, 0.5, 0.5))]

    tensors_to_write: list[tuple[str, np.ndarray, Any]] = []

    def _pick_dtype(gguf_name: str, tensor: torch.Tensor) -> Any:
        if "conv2d_spatial" in gguf_name:
            # CUDA CONV_2D_DW requires f32; tiny tensor
            return gguf_mod.GGMLQuantizationType.F32
        if "patch_embd" in gguf_name:
            return (
                gguf_mod.GGMLQuantizationType.F32
                if qtype == gguf_mod.GGMLQuantizationType.F32
                else gguf_mod.GGMLQuantizationType.F16
            )
        if tensor.ndim <= 1 or gguf_name.endswith(".bias") or "norm" in gguf_name or ".ln1." in gguf_name or ".ln2." in gguf_name:
            return gguf_mod.GGMLQuantizationType.F32
        return qtype

    # 1. Vision tower tensors
    for raw_name in sorted(vision_state):
        tensor = vision_state[raw_name]
        name = raw_name[len("model.vision_tower.") :] if raw_name.startswith("model.vision_tower.") else raw_name
        if name == "patchifier.weight":
            # [n_embd, 3 * T * p * p] -> [n_embd, 3, T, p, p]
            expected_in = 3 * temporal_patch_size * patch_size * patch_size
            if tensor.ndim == 2:
                if int(tensor.shape[1]) != expected_in:
                    raise ValueError(
                        f"patchifier.weight shape {tuple(tensor.shape)} does not match 3*T*p*p={expected_in}"
                    )
                w = tensor.reshape(int(tensor.shape[0]), 3, temporal_patch_size, patch_size, patch_size)
            elif tensor.ndim == 5:
                w = tensor
            else:
                raise ValueError(f"Unsupported patchifier.weight ndim={tensor.ndim}, shape={tuple(tensor.shape)}")
            w0 = w[:, :, 0].contiguous()
            qt0 = _pick_dtype("v.patch_embd.weight", w0)
            arr0, qt0 = _to_gguf_array(gguf_mod, w0, qt0)
            tensors_to_write.append(("v.patch_embd.weight", arr0, qt0))
            if temporal_patch_size == 2:
                w1 = w[:, :, 1].contiguous()
                qt1 = _pick_dtype("v.patch_embd.weight.1", w1)
                arr1, qt1 = _to_gguf_array(gguf_mod, w1, qt1)
                tensors_to_write.append(("v.patch_embd.weight.1", arr1, qt1))
            elif temporal_patch_size != 1:
                raise ValueError(f"Unsupported temporal_patch_size={temporal_patch_size}; expected 1 or 2")
            continue

        if name == "embedding_norm.weight":
            arr, qt = _to_gguf_array(gguf_mod, tensor, gguf_mod.GGMLQuantizationType.F32)
            tensors_to_write.append(("v.embedding_norm.weight", arr, qt))
            continue

        m = _VISION_LAYER_RE.fullmatch(name)
        if m is None:
            raise ValueError(f"Unrecognized vision_tower tensor key: {raw_name!r}")
        bid = int(m.group(1))
        sub = m.group(2)
        mapped_sub = _VISION_SUB_TO_GGUF.get(sub)
        if mapped_sub is None:
            raise ValueError(f"Unrecognized vision_tower layer tensor {sub!r} in {raw_name!r}")
        gguf_name = f"v.blk.{bid}.{mapped_sub}"
        qt = _pick_dtype(gguf_name, tensor)
        arr, qt = _to_gguf_array(gguf_mod, tensor, qt)
        tensors_to_write.append((gguf_name, arr, qt))

    # 2. Multimodal projector tensors
    for raw_name in sorted(projector_state):
        tensor = projector_state[raw_name]
        name = (
            raw_name[len("model.multi_modal_projector.") :]
            if raw_name.startswith("model.multi_modal_projector.")
            else raw_name
        )
        gguf_name = _PROJECTOR_TO_GGUF.get(name)
        if gguf_name is None:
            raise ValueError(f"Unrecognized multi_modal_projector tensor key: {raw_name!r}")
        qt = _pick_dtype(gguf_name, tensor)
        arr, qt = _to_gguf_array(gguf_mod, tensor, qt)
        tensors_to_write.append((gguf_name, arr, qt))

    required = {"v.patch_embd.weight", "v.embedding_norm.weight", "mm.input_norm.weight", "mm.input_norm.bias", "mm.0.weight", "mm.0.bias", "mm.2.weight", "mm.2.bias"}
    present = {name for name, _, _ in tensors_to_write}
    missing = sorted(required - present)
    if missing:
        raise ValueError(f"Missing required LFM3-VL mmproj tensors: {missing}")

    def _write(dst: Path) -> None:
        w = gguf_mod.GGUFWriter(str(dst), arch="clip")
        w.add_type(gguf_mod.GGUFType.MMPROJ)
        w.add_file_type(ftype)
        w.add_clip_has_vision_encoder(True)
        w.add_clip_has_audio_encoder(False)
        w.add_clip_vision_projector_type(gguf_mod.VisionProjectorType.LFM3VL)
        w.add_vision_embedding_length(n_embd)
        w.add_vision_feed_forward_length(n_ff)
        w.add_vision_block_count(n_layer)
        w.add_vision_projection_dim(projection_dim)
        w.add_vision_head_count(n_head)
        w.add_vision_head_count_kv(n_head_kv)
        w.add_vision_attention_layernorm_eps(norm_eps)
        w.add_vision_use_silu(True)
        w.add_vision_image_size(image_size)
        w.add_vision_patch_size(patch_size)
        w.add_vision_spatial_merge_size(merge_size)
        w.add_vision_min_pixels(min_pixels)
        w.add_vision_max_pixels(max_pixels)
        w.add_vision_image_resize_algo(resize_algo)
        w.add_vision_image_mean(image_mean)
        w.add_vision_image_std(image_std)
        if metadata:
            for k, v in sorted(metadata.items()):
                if v is None:
                    continue
                if isinstance(v, bool):
                    w.add_bool(f"natlang.vision_bridge.{k}", v)
                elif isinstance(v, int):
                    w.add_uint64(f"natlang.vision_bridge.{k}", int(v)) if v >= 0 else w.add_int64(f"natlang.vision_bridge.{k}", int(v))
                elif isinstance(v, float):
                    w.add_float32(f"natlang.vision_bridge.{k}", float(v))
                else:
                    w.add_string(f"natlang.vision_bridge.{k}", str(v))
        for name, arr, qt in tensors_to_write:
            w.add_tensor(name, arr, raw_dtype=qt)
        w.write_header_to_file()
        w.write_kv_data_to_file()
        w.write_tensors_to_file()
        w.close()

    final_path = _atomic_write_gguf(_write, Path(out_path))
    return {
        "path": str(final_path),
        "sha256": _sha256_file(final_path),
        "bytes": final_path.stat().st_size,
        "projector_type": "lfm3vl",
        "n_layer": n_layer,
        "n_embd": n_embd,
        "projection_dim": projection_dim,
        "patch_size": patch_size,
        "merge_size": merge_size,
        "min_pixels": min_pixels,
        "max_pixels": max_pixels,
        "num_tensors": len(tensors_to_write),
        "outtype": outtype,
    }


def export_vision_bridge(
    *,
    out_mmproj: str | Path,
    vl_model: str | Path | None = None,
    bridge_checkpoint: str | Path | None = None,
    out_visual_lora: str | Path | None = None,
    outtype: str = "f16",
    lora_outtype: str = "f32",
    arch: str = "lfm3",
    llama_cpp: str | Path | None = None,
) -> dict[str, Any]:
    """High-level export combining an LFM3-VL base directory and optional ``vision-bridge.pt``."""
    if vl_model is None:
        from natlang_neuralese.vision.bridge import resolve_vl_base

        vl_dir = Path(resolve_vl_base(None))
    else:
        vl_dir = Path(vl_model).expanduser().resolve()

    vision_state, projector_state, config, preproc = _load_vl_dir_state_and_config(vl_dir)
    vision_config = dict(config.get("vision_config") or config)
    projector_config = {
        k: config[k]
        for k in ("projector_hidden_act", "projector_bias", "projector_layer_norm_eps", "downsample_factor")
        if k in config
    }

    bridge_meta: dict[str, Any] = {"base_vl_dir": str(vl_dir)}
    visual_lora_state: dict[str, torch.Tensor] = {}
    visual_lora_cfg: dict[str, Any] = {}

    if bridge_checkpoint is not None:
        ckpt_path = Path(bridge_checkpoint).expanduser().resolve()
        payload = torch.load(ckpt_path, map_location="cpu", weights_only=False)
        if not isinstance(payload, dict) or payload.get("schema") != "natlang.vision-bridge/1":
            raise ValueError(
                f"Invalid vision-bridge checkpoint schema in {ckpt_path}: "
                f"{payload.get('schema') if isinstance(payload, dict) else type(payload).__name__!r}"
            )
        proj_override = payload.get("projector_state")
        if not isinstance(proj_override, dict) or not proj_override:
            raise ValueError(f"vision-bridge checkpoint {ckpt_path} is missing projector_state")
        if set(proj_override.keys()) != set(projector_state.keys()):
            missing = sorted(set(projector_state.keys()) - set(proj_override.keys()))
            unexpected = sorted(set(proj_override.keys()) - set(projector_state.keys()))
            raise ValueError(
                f"projector_state key mismatch in {ckpt_path}: missing={missing}, unexpected={unexpected}"
            )
        projector_state = dict(proj_override)

        vision_override = payload.get("vision_layer_state") or {}
        for k, v in vision_override.items():
            if k not in vision_state:
                raise ValueError(f"Unexpected vision_layer_state key {k!r} in {ckpt_path}")
            vision_state[k] = v

        visual_lora_state = dict(payload.get("visual_lora_state") or {})
        visual_lora_cfg = dict(payload.get("visual_lora_config") or {})

        bridge_meta.update(
            {
                "schema": payload.get("schema"),
                "target_policy_sha256": payload.get("target_policy_sha256"),
                "trainable_mode": payload.get("trainable_mode"),
                "step": payload.get("step"),
                "checkpoint_sha256": _sha256_file(ckpt_path),
            }
        )

    mmproj_receipt = export_mmproj_from_state(
        vision_state,
        projector_state,
        out_mmproj,
        vision_config=vision_config,
        projector_config=projector_config,
        preprocessor_config=preproc,
        outtype=outtype,
        llama_cpp=llama_cpp,
        metadata=bridge_meta,
    )

    result: dict[str, Any] = {
        "schema": "natlang.vision-bridge-gguf-export/1",
        "mmproj": mmproj_receipt,
        "visual_lora": None,
    }

    if visual_lora_state:
        lora_dst = (
            Path(out_visual_lora)
            if out_visual_lora is not None
            else Path(out_mmproj).with_name("visual-lora.gguf")
        )
        alpha = float(visual_lora_cfg.get("alpha", 64.0))
        result["visual_lora"] = export_visual_lora_gguf(
            visual_lora_state,
            lora_dst,
            alpha=alpha,
            arch=arch,
            outtype=lora_outtype,
            llama_cpp=llama_cpp,
            metadata={
                "target_policy_sha256": bridge_meta.get("target_policy_sha256"),
                "step": bridge_meta.get("step"),
                "checkpoint_sha256": bridge_meta.get("checkpoint_sha256"),
            },
        )

    return result


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--bridge-checkpoint", help="Path to natlang vision-bridge.pt checkpoint (optional)")
    ap.add_argument("--vl-model", help="Path to LFM3-VL HF directory (default: pinned local Hub snapshot)")
    ap.add_argument("--out-mmproj", required=True, help="Output path for mmproj.gguf")
    ap.add_argument("--out-visual-lora", help="Optional output path for companion visual-lora.gguf")
    ap.add_argument("--outtype", default="f16", choices=("f32", "f16", "bf16", "q8_0"))
    ap.add_argument("--lora-outtype", default="f32", choices=("f32", "f16", "bf16"))
    ap.add_argument("--arch", default="lfm3", help="Target LLM GGUF architecture for visual-lora.gguf")
    ap.add_argument("--llama-cpp", help="Path to llama.cpp-neuralese checkout (for gguf-py)")
    ap.add_argument("--manifest-out", help="Optional JSON file to write export receipt")
    args = ap.parse_args(argv)

    receipt = export_vision_bridge(
        out_mmproj=args.out_mmproj,
        vl_model=args.vl_model,
        bridge_checkpoint=args.bridge_checkpoint,
        out_visual_lora=args.out_visual_lora,
        outtype=args.outtype,
        lora_outtype=args.lora_outtype,
        arch=args.arch,
        llama_cpp=args.llama_cpp,
    )
    rendered = json.dumps(receipt, indent=2)
    if args.manifest_out:
        out_m = Path(args.manifest_out)
        out_m.parent.mkdir(parents=True, exist_ok=True)
        out_m.write_text(rendered + "\n", encoding="utf-8")
    print(rendered)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
