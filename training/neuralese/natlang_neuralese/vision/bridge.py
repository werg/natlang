"""Vision Bridge attaching LFM3-VL-2B's vision encoder onto frozen LFM3-1.7B backbones.

Design guarantees:
- Zero torchvision dependency: ``smart_resize`` and ``patchify_image`` are pure PyTorch, matching
  ``Lfm3VlImageProcessor`` (patch=16, merge=2, temporal=2, mean=std=0.5, rescale=1/255).
- Zero text-only regression: when ``pixel_values is None`` (or no vision embeddings are consumed),
  ``splice_image_embeddings`` returns ``inputs_embeds`` unchanged (identity) and any attached
  visual-presence-gated LoRA adapters are strictly bypassed with zero extra arithmetic, so the frozen
  language backbone produces bit-exact text logits (``max_diff == 0.0``).
- Vision special tokens (125009, 125010, 125029, 125030) sit strictly below Natlang's Neuralese
  row block (``FIRST_UNUSED_ROW = 125033``).
- Lightweight ``vision-bridge.pt`` stores projector weights plus optional visual-gated LoRA weights
  and optional unfrozen vision layers with ``common.code_provenance`` commit/dirty metadata and
  ``target_policy_sha256``.
"""
from __future__ import annotations

from contextlib import contextmanager
import io
import json
import math
import os
import sys
import uuid
from pathlib import Path
from typing import Any, Sequence

import numpy as np
import torch
import torch.nn.functional as F
from torch import nn

from ..common.code_provenance import code_provenance
from ..common.hashing import sha256_file_hex_cached
from ..common.jsonio import utc_now_iso
from ..model.lfm3_port import FIRST_UNUSED_ROW, load_lfm3_backbone, resolve_base
from ..model.native_backbone_restore import restore_backbone

DEFAULT_VL_MODEL = "LiquidAI/LFM3-VL-2B"
DEFAULT_VL_REVISION = "2c4698d322e04fd09df81e41d9a21dbe88b438ea"

VISION_START_TOKEN_ID = 125009
VISION_END_TOKEN_ID = 125010
VIDEO_TOKEN_ID = 125029
IMAGE_TOKEN_ID = 125030

# Guard invariant: VL special tokens must never collide with Natlang Neuralese rows.
assert max(VISION_START_TOKEN_ID, VISION_END_TOKEN_ID, VIDEO_TOKEN_ID, IMAGE_TOKEN_ID) < FIRST_UNUSED_ROW

DEFAULT_PATCH_SIZE = 16
DEFAULT_MERGE_SIZE = 2
DEFAULT_TEMPORAL_PATCH_SIZE = 2
DEFAULT_IMAGE_MEAN = (0.5, 0.5, 0.5)
DEFAULT_IMAGE_STD = (0.5, 0.5, 0.5)
DEFAULT_RESCALE_FACTOR = 1.0 / 255.0
DEFAULT_MIN_PIXELS = 65_536
DEFAULT_MAX_PIXELS = 16_777_216

VISION_BRIDGE_SCHEMA = "natlang.vision-bridge/1"
VISION_PREFIX = "model.vision_tower."
PROJECTOR_PREFIX = "model.multi_modal_projector."

# Canonical 9 LFM3 linear projection targets (verified against third_party/lfm3/modeling_lfm3.py & tune/targets.py):
# - Attention: self_attn.{q_proj, k_proj, v_proj, o_proj} (16-head gate_proj excluded by default)
# - Short-conv: conv.{in_proj, out_proj}
# - MLP: feed_forward.{w1, w2, w3}
DEFAULT_VISUAL_LORA_TARGETS: tuple[str, ...] = (
    "q_proj",
    "k_proj",
    "v_proj",
    "o_proj",
    "in_proj",
    "out_proj",
    "w1",
    "w2",
    "w3",
)
DEFAULT_VISUAL_LORA_ALPHA = 64.0

_SYSTEM_DIST_PACKAGES = (
    "/usr/lib/python3/dist-packages",
    f"/usr/lib/python{sys.version_info.major}.{sys.version_info.minor}/dist-packages",
)


def resolve_vl_base(path: str | Path | None = None) -> str:
    """Resolve a local snapshot directory of ``LiquidAI/LFM3-VL-2B`` without implicit network downloads."""
    if path is not None:
        resolved = Path(path).expanduser()
        if not resolved.exists():
            raise FileNotFoundError(f"LFM3-VL model path does not exist: {resolved}")
        return str(resolved)
    hub = Path(
        os.environ.get("HF_HUB_CACHE")
        or str(Path(os.environ.get("HF_HOME", str(Path.home() / ".cache" / "huggingface"))) / "hub")
    )
    snapshot = hub / "models--LiquidAI--LFM3-VL-2B" / "snapshots" / DEFAULT_VL_REVISION
    if not snapshot.exists():
        raise FileNotFoundError(
            f"pinned LFM3-VL-2B snapshot {DEFAULT_VL_REVISION} is not in local Hub cache ({snapshot})"
        )
    return str(snapshot)


def _import_pil_image():
    """Import ``PIL.Image``, falling back to system dist-packages when Pillow is absent from the venv."""
    try:
        from PIL import Image

        return Image
    except ImportError:
        for site in _SYSTEM_DIST_PACKAGES:
            if os.path.isdir(site) and site not in sys.path:
                sys.path.append(site)
        try:
            from PIL import Image

            return Image
        except ImportError:
            return None


def _decode_ppm_bytes(data: bytes) -> torch.Tensor:
    """Pure-Python binary PPM (P6) decoder used as a zero-dependency fallback when Pillow is unavailable."""
    if not data.startswith(b"P6"):
        raise RuntimeError(
            "Pillow is not installed (and image bytes are not P6 PPM). "
            "Install Pillow or ensure /usr/lib/python3/dist-packages provides PIL."
        )
    pos = 2
    tokens: list[bytes] = []
    n = len(data)
    while len(tokens) < 3 and pos < n:
        ch = data[pos : pos + 1]
        if ch in b" \t\r\n":
            pos += 1
        elif ch == b"#":
            nl = data.find(b"\n", pos)
            pos = n if nl == -1 else nl + 1
        else:
            start = pos
            while pos < n and data[pos : pos + 1] not in b" \t\r\n#":
                pos += 1
            tokens.append(data[start:pos])
    if len(tokens) != 3:
        raise ValueError("malformed P6 PPM header")
    width, height, maxval = int(tokens[0]), int(tokens[1]), int(tokens[2])
    if maxval != 255:
        raise ValueError(f"unsupported PPM maxval={maxval}; expected 255")
    # Skip the single whitespace delimiter after maxval.
    pos += 1
    expected = height * width * 3
    payload = data[pos : pos + expected]
    if len(payload) != expected:
        raise ValueError(f"truncated PPM payload: got {len(payload)} bytes, expected {expected}")
    arr = np.frombuffer(payload, dtype=np.uint8).reshape(height, width, 3).copy()
    return torch.from_numpy(arr).permute(2, 0, 1).contiguous()


def _normalize_array_to_chw(arr: torch.Tensor) -> torch.Tensor:
    """Convert a 2D/3D/4D image tensor into ``(3, H, W)`` RGB layout."""
    if arr.ndim == 4:
        if arr.shape[0] != 1:
            raise ValueError(f"load_image_tensor expects a single image, got batch shape {tuple(arr.shape)}")
        arr = arr[0]
    if arr.ndim == 2:
        arr = arr.unsqueeze(0).expand(3, -1, -1).contiguous()
    elif arr.ndim == 3:
        if arr.shape[0] in (1, 3, 4) and arr.shape[-1] not in (1, 3, 4):
            pass
        elif arr.shape[-1] in (1, 3, 4) and arr.shape[0] not in (1, 3, 4):
            arr = arr.permute(2, 0, 1).contiguous()
        elif arr.shape[0] == 3:
            pass
        elif arr.shape[-1] == 3:
            arr = arr.permute(2, 0, 1).contiguous()
        else:
            raise ValueError(f"cannot infer channel dimension from shape {tuple(arr.shape)}")
        if arr.shape[0] == 1:
            arr = arr.expand(3, -1, -1).contiguous()
        elif arr.shape[0] == 4:
            arr = arr[:3].contiguous()
    else:
        raise ValueError(f"expected 2D/3D/4D image tensor, got shape {tuple(arr.shape)}")
    return arr


def load_image_tensor(source: Any) -> torch.Tensor:
    """Load an image from tensor, numpy array, PIL Image, bytes, or path into a ``(3, H, W)`` tensor."""
    if torch.is_tensor(source):
        return _normalize_array_to_chw(source)
    if isinstance(source, np.ndarray):
        return _normalize_array_to_chw(torch.from_numpy(np.ascontiguousarray(source)))
    if isinstance(source, (bytes, bytearray, memoryview)):
        raw = bytes(source)
        pil_image = _import_pil_image()
        if pil_image is not None:
            with pil_image.open(io.BytesIO(raw)) as img:
                rgb = img.convert("RGB")
                arr = np.asarray(rgb, dtype=np.uint8).copy()
            return torch.from_numpy(arr).permute(2, 0, 1).contiguous()
        return _decode_ppm_bytes(raw)
    if isinstance(source, (str, os.PathLike)):
        path = Path(source)
        suffix = path.suffix.lower()
        if suffix == ".pt":
            loaded = torch.load(path, map_location="cpu", weights_only=True)
            return _normalize_array_to_chw(loaded)
        if suffix == ".npy":
            return _normalize_array_to_chw(torch.from_numpy(np.ascontiguousarray(np.load(path))))
        return load_image_tensor(path.read_bytes())
    # Duck-typed PIL.Image.Image without requiring PIL import at module load time.
    if hasattr(source, "convert") and hasattr(source, "size"):
        rgb = source.convert("RGB")
        arr = np.asarray(rgb, dtype=np.uint8).copy()
        return torch.from_numpy(arr).permute(2, 0, 1).contiguous()
    raise TypeError(f"unsupported image input type: {type(source).__name__}")


def smart_resize(
    height: int,
    width: int,
    factor: int = DEFAULT_PATCH_SIZE * DEFAULT_MERGE_SIZE,
    min_pixels: int = DEFAULT_MIN_PIXELS,
    max_pixels: int = DEFAULT_MAX_PIXELS,
) -> tuple[int, int]:
    """Match ``Lfm3VlImageProcessor`` dynamic aspect-preserving resize dimensions.

    Guarantees:
    1. ``resized_height`` and ``resized_width`` are divisible by ``factor`` (``patch_size * merge_size`` = 32).
    2. Total pixels lie within ``[min_pixels, max_pixels]`` (within rounding to multiples of ``factor``).
    3. Aspect ratio is preserved as closely as possible.
    """
    if height <= 0 or width <= 0:
        raise ValueError(f"height and width must be positive, got ({height}, {width})")
    if factor <= 0:
        raise ValueError(f"factor must be positive, got {factor}")
    if max(height, width) / min(height, width) > 200:
        raise ValueError(
            f"absolute aspect ratio must be smaller than 200, got {max(height, width) / min(height, width)}"
        )
    h_bar = round(height / factor) * factor
    w_bar = round(width / factor) * factor
    if h_bar * w_bar > max_pixels:
        beta = math.sqrt((height * width) / max_pixels)
        h_bar = max(factor, math.floor(height / beta / factor) * factor)
        w_bar = max(factor, math.floor(width / beta / factor) * factor)
    elif h_bar * w_bar < min_pixels:
        beta = math.sqrt(min_pixels / (height * width))
        h_bar = math.ceil(height * beta / factor) * factor
        w_bar = math.ceil(width * beta / factor) * factor
    return int(h_bar), int(w_bar)


def resize_image_tensor(
    images: torch.Tensor,
    target_height: int,
    target_width: int,
    *,
    clamp_range: tuple[float, float] | None = None,
) -> torch.Tensor:
    """Pure-PyTorch bicubic antialias resize matching torchvision ``BICUBIC``."""
    if images.ndim != 4:
        raise ValueError(f"expected (B, C, H, W) tensor, got {tuple(images.shape)}")
    if images.shape[-2] == target_height and images.shape[-1] == target_width:
        return images
    resized = F.interpolate(
        images.to(torch.float32),
        size=(target_height, target_width),
        mode="bicubic",
        align_corners=False,
        antialias=True,
    )
    if clamp_range is not None:
        resized = resized.clamp(clamp_range[0], clamp_range[1])
    return resized


def patchify_image(
    image: Any,
    *,
    patch_size: int = DEFAULT_PATCH_SIZE,
    merge_size: int = DEFAULT_MERGE_SIZE,
    temporal_patch_size: int = DEFAULT_TEMPORAL_PATCH_SIZE,
    min_pixels: int = DEFAULT_MIN_PIXELS,
    max_pixels: int = DEFAULT_MAX_PIXELS,
    do_resize: bool = True,
    do_rescale: bool = True,
    rescale_factor: float = DEFAULT_RESCALE_FACTOR,
    do_normalize: bool = True,
    image_mean: Sequence[float] = DEFAULT_IMAGE_MEAN,
    image_std: Sequence[float] = DEFAULT_IMAGE_STD,
) -> tuple[torch.Tensor, torch.Tensor]:
    """Pure-PyTorch image preprocessing and patchification matching ``Lfm3VlImageProcessor``.

    Accepts a single image (``(3, H, W)``, ``(H, W, 3)``, PIL Image, bytes, or path) or a 4D batch
    ``(B, 3, H, W)``. Returns ``(pixel_values, image_grid_thw)`` where:
    - ``pixel_values`` has shape ``(B * grid_h * grid_w, 3 * temporal_patch_size * patch_size * patch_size)``
    - ``image_grid_thw`` has shape ``(B, 3)`` with rows ``[1, grid_h, grid_w]``.
    """
    if torch.is_tensor(image) and image.ndim == 4:
        batch = image
    else:
        batch = load_image_tensor(image).unsqueeze(0)

    if batch.shape[1] != 3:
        raise ValueError(f"expected 3 RGB channels in dim 1, got shape {tuple(batch.shape)}")

    was_uint8 = batch.dtype == torch.uint8
    x = batch.to(torch.float32)

    factor = patch_size * merge_size
    if do_resize:
        height, width = int(x.shape[-2]), int(x.shape[-1])
        resized_height, resized_width = smart_resize(
            height,
            width,
            factor=factor,
            min_pixels=min_pixels,
            max_pixels=max_pixels,
        )
        clamp = (0.0, 255.0) if (was_uint8 or do_rescale) else (0.0, 1.0)
        x = resize_image_tensor(x, resized_height, resized_width, clamp_range=clamp)
        if was_uint8:
            # Match PIL/torchvision uint8 bicubic resize rounding before float rescaling.
            x = x.round()

    batch_size, channels, resized_height, resized_width = x.shape
    if resized_height % factor != 0 or resized_width % factor != 0:
        raise ValueError(
            f"image spatial size ({resized_height}, {resized_width}) must be divisible by "
            f"patch_size * merge_size = {factor}"
        )

    if do_rescale:
        x = x * float(rescale_factor)
    if do_normalize:
        mean = torch.tensor(image_mean, dtype=torch.float32, device=x.device).view(1, channels, 1, 1)
        std = torch.tensor(image_std, dtype=torch.float32, device=x.device).view(1, channels, 1, 1)
        x = (x - mean) / std

    grid_h = resized_height // patch_size
    grid_w = resized_width // patch_size
    # Exact layout from image_processing_lfm3_vl.Lfm3VlImageProcessor.patchify:
    # [B, C, grid_h/merge, merge, patch, grid_w/merge, merge, patch]
    # -> permute -> [B, grid_h/merge, grid_w/merge, merge, merge, C, patch, patch]
    # -> expand temporal_patch_size at dim 6 -> [B * grid_h * grid_w, C * T * patch * patch]
    patches = x.reshape(
        batch_size,
        channels,
        grid_h // merge_size,
        merge_size,
        patch_size,
        grid_w // merge_size,
        merge_size,
        patch_size,
    )
    patches = patches.permute(0, 2, 5, 3, 6, 1, 4, 7)
    flatten_patches = (
        patches.unsqueeze(6)
        .expand(-1, -1, -1, -1, -1, -1, temporal_patch_size, -1, -1)
        .reshape(
            batch_size * grid_h * grid_w,
            channels * temporal_patch_size * patch_size * patch_size,
        )
        .contiguous()
    )
    image_grid_thw = torch.tensor([[1, grid_h, grid_w]] * batch_size, dtype=torch.long, device=x.device)
    return flatten_patches, image_grid_thw


def preprocess_images(
    images: Any,
    **patchify_kwargs,
) -> tuple[torch.Tensor, torch.Tensor]:
    """Preprocess one or more (possibly differently sized) images into concatenated ``(pixel_values, image_grid_thw)``."""
    if not isinstance(images, (list, tuple)):
        return patchify_image(images, **patchify_kwargs)
    if not images:
        raise ValueError("images list must be non-empty; pass None for text-only inputs")
    pv_list: list[torch.Tensor] = []
    grid_list: list[torch.Tensor] = []
    for item in images:
        pv, grid = patchify_image(item, **patchify_kwargs)
        pv_list.append(pv)
        grid_list.append(grid)
    return torch.cat(pv_list, dim=0), torch.cat(grid_list, dim=0)


def count_image_tokens(image_grid_thw: torch.Tensor, merge_size: int = DEFAULT_MERGE_SIZE) -> list[int]:
    """Return the number of merged multimodal tokens per image described by ``image_grid_thw``."""
    if image_grid_thw.ndim != 2 or image_grid_thw.shape[1] != 3:
        raise ValueError(f"image_grid_thw must have shape (num_images, 3), got {tuple(image_grid_thw.shape)}")
    merge_area = merge_size * merge_size
    counts: list[int] = []
    for row in image_grid_thw.tolist():
        patches = int(row[0]) * int(row[1]) * int(row[2])
        if patches % merge_area != 0:
            raise ValueError(f"grid {row} patch count {patches} is not divisible by merge_size**2={merge_area}")
        counts.append(patches // merge_area)
    return counts


def splice_image_features(
    input_ids: torch.LongTensor,
    inputs_embeds: torch.Tensor,
    image_features: torch.Tensor | None,
    *,
    image_token_id: int = IMAGE_TOKEN_ID,
) -> torch.Tensor:
    """Replace ``image_token_id`` positions in ``inputs_embeds`` with ``image_features``.

    Guaranteed bit-exact zero-change identity when ``image_features is None``.
    """
    if image_features is None:
        return inputs_embeds
    if input_ids.ndim != 2:
        raise ValueError(f"input_ids must have shape (B, S), got {tuple(input_ids.shape)}")
    if inputs_embeds.ndim != 3:
        raise ValueError(f"inputs_embeds must have shape (B, S, D), got {tuple(inputs_embeds.shape)}")
    if tuple(input_ids.shape) != tuple(inputs_embeds.shape[:2]):
        raise ValueError(
            f"input_ids shape {tuple(input_ids.shape)} does not match inputs_embeds batch/seq {tuple(inputs_embeds.shape[:2])}"
        )
    if image_features.ndim != 2:
        raise ValueError(f"image_features must have shape (N, D), got {tuple(image_features.shape)}")
    if image_features.shape[-1] != inputs_embeds.shape[-1]:
        raise ValueError(
            f"image_features hidden dim {image_features.shape[-1]} != inputs_embeds hidden dim {inputs_embeds.shape[-1]}"
        )
    image_mask = input_ids.to(device=inputs_embeds.device) == int(image_token_id)
    num_placeholders = int(image_mask.sum().item())
    num_features = int(image_features.shape[0])
    if num_placeholders != num_features:
        raise ValueError(
            f"image placeholder count ({num_placeholders}) does not match encoded image tokens ({num_features}) "
            f"for image_token_id={image_token_id}"
        )
    if num_placeholders == 0:
        return inputs_embeds
    features = image_features.to(device=inputs_embeds.device, dtype=inputs_embeds.dtype)
    return inputs_embeds.masked_scatter(image_mask.unsqueeze(-1), features)


def _load_vl_tensors_from_dir(vl_dir: Path) -> tuple[dict[str, torch.Tensor], dict[str, torch.Tensor]]:
    """Read ONLY the 138 vision_tower + multi_modal_projector tensors from an LFM3-VL safetensors checkpoint."""
    from safetensors import safe_open

    index_path = vl_dir / "model.safetensors.index.json"
    if index_path.is_file():
        weight_map = json.loads(index_path.read_text(encoding="utf-8")).get("weight_map") or {}
        shard_files = sorted(
            {
                vl_dir / shard
                for key, shard in weight_map.items()
                if key.startswith((VISION_PREFIX, PROJECTOR_PREFIX))
            }
        )
    else:
        single = vl_dir / "model.safetensors"
        if not single.is_file():
            raise FileNotFoundError(f"no model.safetensors or index found in {vl_dir}")
        shard_files = [single]

    vision_state: dict[str, torch.Tensor] = {}
    projector_state: dict[str, torch.Tensor] = {}
    for shard in shard_files:
        with safe_open(str(shard), framework="pt", device="cpu") as handle:
            for key in handle.keys():
                if key.startswith(VISION_PREFIX):
                    vision_state[key[len(VISION_PREFIX) :]] = handle.get_tensor(key)
                elif key.startswith(PROJECTOR_PREFIX):
                    projector_state[key[len(PROJECTOR_PREFIX) :]] = handle.get_tensor(key)
    if not vision_state or not projector_state:
        raise ValueError(
            f"expected both {VISION_PREFIX}* and {PROJECTOR_PREFIX}* tensors in {vl_dir}, "
            f"got {len(vision_state)} vision and {len(projector_state)} projector tensors"
        )
    return vision_state, projector_state


def _atomic_torch_save(payload: dict[str, Any], path: Path) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.parent / f".{path.name}.{os.getpid()}.{uuid.uuid4().hex}.tmp"
    try:
        torch.save(payload, tmp)
        os.replace(tmp, path)
    except BaseException:
        if tmp.exists():
            tmp.unlink(missing_ok=True)
        raise


def parse_visual_lora_targets(targets: str | Sequence[str] | None) -> tuple[str, ...]:
    """Normalize visual-LoRA target names from CLI string or sequence into an ordered unique tuple."""
    if targets is None:
        return DEFAULT_VISUAL_LORA_TARGETS
    if isinstance(targets, str):
        raw = [part.strip() for part in targets.split(",")]
    else:
        raw = [str(part).strip() for part in targets]
    cleaned = tuple(dict.fromkeys(part for part in raw if part))
    if not cleaned:
        raise ValueError("visual_lora_targets must contain at least one target module name")
    return cleaned


def _module_matches_target(module_name: str, targets: Sequence[str]) -> bool:
    for pat in targets:
        if module_name == pat or module_name.endswith("." + pat):
            return True
    return False


def _sanitize_lora_key(module_name: str) -> str:
    # nn.ModuleDict forbids '.' in keys; escape '_' first so mapping is strictly injective.
    return module_name.replace("_", "_u").replace(".", "__")


class _VisualLoRAGate:
    """Mutable visual-presence gate shared between an ``Lfm3VisionBridge`` and wrapped linear layers."""

    __slots__ = ("active",)

    def __init__(self, active: bool = False) -> None:
        self.active = bool(active)


class VisualLoRAAdapter(nn.Module):
    """Lightweight pure-PyTorch LoRA residual owned by ``Lfm3VisionBridge`` (FP32 master precision)."""

    def __init__(
        self,
        in_features: int,
        out_features: int,
        rank: int,
        alpha: float = DEFAULT_VISUAL_LORA_ALPHA,
        *,
        device: torch.device | str | None = None,
        dtype: torch.dtype = torch.float32,
    ) -> None:
        super().__init__()
        if int(rank) <= 0:
            raise ValueError(f"visual LoRA rank must be positive, got {rank}")
        if float(alpha) <= 0.0:
            raise ValueError(f"visual LoRA alpha must be positive, got {alpha}")
        self.in_features = int(in_features)
        self.out_features = int(out_features)
        self.rank = int(rank)
        self.alpha = float(alpha)
        self.scaling = self.alpha / float(self.rank)
        self.lora_A = nn.Parameter(torch.empty((self.rank, self.in_features), device=device, dtype=dtype))
        self.lora_B = nn.Parameter(torch.zeros((self.out_features, self.rank), device=device, dtype=dtype))
        nn.init.kaiming_uniform_(self.lora_A, a=math.sqrt(5))
        nn.init.zeros_(self.lora_B)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        if torch.is_autocast_enabled(x.device.type):
            low = F.linear(x, self.lora_A)
            return F.linear(low, self.lora_B) * self.scaling
        w_dtype = self.lora_A.dtype
        x_in = x if x.dtype == w_dtype else x.to(dtype=w_dtype)
        low = F.linear(x_in, self.lora_A)
        b_w = self.lora_B if self.lora_B.dtype == w_dtype else self.lora_B.to(dtype=w_dtype)
        return F.linear(low, b_w) * self.scaling


class VisualGatedLoRALinear(nn.Linear):
    """Wrap a frozen ``nn.Linear`` so text-only calls execute ``base(x)`` with ZERO extra arithmetic.

    Subclasses ``nn.Linear`` (for compatibility with ``FactoredLoRALinear`` / ``isinstance(..., nn.Linear)``)
    while keeping ``type(self) is not nn.Linear`` so ``SharedStateModel._linear`` dispatches through
    ``self.forward``. Neither ``base`` nor ``_adapter`` is registered as a child submodule, and
    ``weight``/``bias`` alias the original parameter objects, leaving ``language_model.named_parameters()``
    and ``language_model.state_dict()`` 100% unchanged and frozen.
    """

    def __init__(
        self,
        base: nn.Linear,
        adapter: VisualLoRAAdapter,
        gate: _VisualLoRAGate,
        *,
        use_native_linear: bool = False,
    ) -> None:
        nn.Module.__init__(self)
        object.__setattr__(self, "base", base)
        object.__setattr__(self, "_adapter", adapter)
        object.__setattr__(self, "_gate", gate)
        object.__setattr__(self, "_use_native_linear", bool(use_native_linear))
        self.in_features = base.in_features
        self.out_features = base.out_features
        self.register_parameter("weight", base.weight)
        self.register_parameter("bias", base.bias)

    def _base_forward(self, x: torch.Tensor) -> torch.Tensor:
        if self._use_native_linear and not hasattr(self.base, "_native_shared_source_forward"):
            from ..model.shared_state import _linear

            return _linear(self.base, x)
        return self.base(x)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        if not self._gate.active:
            return self._base_forward(x)
        base_out = self._base_forward(x)
        delta = self._adapter(x)
        return base_out + (delta if delta.dtype == base_out.dtype else delta.to(dtype=base_out.dtype))

    def extra_repr(self) -> str:
        return (
            f"in_features={self.in_features}, out_features={self.out_features}, "
            f"bias={self.bias is not None}, visual_lora_rank={self._adapter.rank}"
        )


def _set_submodule(root: nn.Module, path: str, module: nn.Module) -> None:
    parent_name, _, child_name = path.rpartition(".")
    parent = root.get_submodule(parent_name) if parent_name else root
    parent._modules[child_name] = module


class Lfm3VisionBridge(nn.Module):
    """Attachable LFM3-VL vision encoder (164M) + multimodal projector (25M) + optional visual-gated LoRA."""

    def __init__(
        self,
        vision_tower: nn.Module,
        multi_modal_projector: nn.Module,
        config: Any,
        *,
        base_vl_model: str = DEFAULT_VL_MODEL,
        trainable_mode: str = "projector_only",
        train_vision_top_layers: int = 0,
        projector_dtype: torch.dtype = torch.float32,
        visual_lora_rank: int = 0,
        visual_lora_alpha: float = DEFAULT_VISUAL_LORA_ALPHA,
        visual_lora_targets: str | Sequence[str] | None = None,
    ) -> None:
        super().__init__()
        if int(visual_lora_rank) < 0:
            raise ValueError(f"visual_lora_rank must be >= 0, got {visual_lora_rank}")
        if float(visual_lora_alpha) <= 0.0:
            raise ValueError(f"visual_lora_alpha must be > 0, got {visual_lora_alpha}")
        self.vision_tower = vision_tower
        self.multi_modal_projector = multi_modal_projector
        self.config = config
        self.base_vl_model = str(base_vl_model)
        self.image_token_id = int(getattr(config, "image_token_id", IMAGE_TOKEN_ID))
        self.vision_start_token_id = int(getattr(config, "vision_start_token_id", VISION_START_TOKEN_ID))
        self.vision_end_token_id = int(getattr(config, "vision_end_token_id", VISION_END_TOKEN_ID))
        self.video_token_id = int(getattr(config, "video_token_id", VIDEO_TOKEN_ID))
        vision_cfg = getattr(config, "vision_config", config)
        self.patch_size = int(getattr(vision_cfg, "patch_size", DEFAULT_PATCH_SIZE))
        self.merge_size = int(getattr(vision_cfg, "spatial_merge_size", DEFAULT_MERGE_SIZE))
        self.temporal_patch_size = int(getattr(vision_cfg, "temporal_patch_size", DEFAULT_TEMPORAL_PATCH_SIZE))
        self.min_pixels = int(getattr(vision_cfg, "min_pixels", DEFAULT_MIN_PIXELS))
        self.max_pixels = int(getattr(vision_cfg, "max_pixels", DEFAULT_MAX_PIXELS))
        text_cfg = getattr(config, "text_config", None)
        self.text_hidden_size = int(
            getattr(text_cfg, "hidden_size", getattr(multi_modal_projector.linear_2, "out_features", 2048))
        )
        self.visual_lora_rank = int(visual_lora_rank)
        self.visual_lora_alpha = float(visual_lora_alpha)
        self.visual_lora_targets: tuple[str, ...] = parse_visual_lora_targets(visual_lora_targets)
        self.visual_lora_adapters: nn.ModuleDict = nn.ModuleDict()
        self._visual_lora_module_to_key: dict[str, str] = {}
        self._visual_lora_key_to_module: dict[str, str] = {}
        self._visual_lora_gate = _VisualLoRAGate(active=False)
        self._pending_visual_lora_state: dict[str, torch.Tensor] | None = None
        self._trainable_dtype: torch.dtype = projector_dtype
        self.trainable_mode = "frozen"
        self.train_vision_top_layers = 0
        self.configure_trainable(
            trainable_mode=trainable_mode,
            train_vision_top_layers=train_vision_top_layers,
            trainable_dtype=projector_dtype,
        )

    def _refresh_trainable_mode_label(self) -> None:
        if self.trainable_mode == "frozen":
            return
        has_vlora = self.visual_lora_rank > 0 and any(
            p.requires_grad for p in self.visual_lora_adapters.parameters()
        )
        if self.train_vision_top_layers > 0:
            base = f"projector_and_vision_top_{self.train_vision_top_layers}"
        else:
            base = "projector_only"
        self.trainable_mode = f"{base}_visual_lora_r{self.visual_lora_rank}" if has_vlora else base

    def configure_trainable(
        self,
        trainable_mode: str = "projector_only",
        train_vision_top_layers: int = 0,
        *,
        trainable_dtype: torch.dtype = torch.float32,
    ) -> None:
        """Freeze vision tower by default; keep trainable parameters in FP32 master precision."""
        if train_vision_top_layers < 0:
            raise ValueError(f"train_vision_top_layers must be >= 0, got {train_vision_top_layers}")
        self._trainable_dtype = trainable_dtype
        for param in self.vision_tower.parameters():
            param.requires_grad_(False)
        self.vision_tower.eval()

        if trainable_mode == "frozen":
            for param in self.multi_modal_projector.parameters():
                param.requires_grad_(False)
            self.multi_modal_projector.eval()
            for param in self.visual_lora_adapters.parameters():
                param.requires_grad_(False)
            self.visual_lora_adapters.eval()
            self.trainable_mode = "frozen"
            self.train_vision_top_layers = 0
            return

        if trainable_mode not in ("projector_only", "projector_and_vision_top"):
            raise ValueError(
                f"unknown trainable_mode {trainable_mode!r}; expected 'frozen', 'projector_only', or 'projector_and_vision_top'"
            )

        self.multi_modal_projector.to(dtype=trainable_dtype)
        for param in self.multi_modal_projector.parameters():
            param.requires_grad_(True)
        self.multi_modal_projector.train()

        if len(self.visual_lora_adapters) > 0:
            self.visual_lora_adapters.to(dtype=trainable_dtype)
            for param in self.visual_lora_adapters.parameters():
                param.requires_grad_(True)
            self.visual_lora_adapters.train()

        if train_vision_top_layers > 0:
            layers = getattr(self.vision_tower, "layers", None)
            if layers is None or train_vision_top_layers > len(layers):
                n_layers = 0 if layers is None else len(layers)
                raise ValueError(
                    f"train_vision_top_layers={train_vision_top_layers} exceeds vision_tower layers ({n_layers})"
                )
            for layer in layers[-train_vision_top_layers:]:
                layer.to(dtype=trainable_dtype)
                for param in layer.parameters():
                    param.requires_grad_(True)
                layer.train()
            self.trainable_mode = f"projector_and_vision_top_{train_vision_top_layers}"
            self.train_vision_top_layers = int(train_vision_top_layers)
        else:
            self.trainable_mode = "projector_only"
            self.train_vision_top_layers = 0
        self._refresh_trainable_mode_label()

    @property
    def vision_tower_frozen(self) -> bool:
        return not any(p.requires_grad for p in self.vision_tower.parameters())

    @property
    def has_visual_lora(self) -> bool:
        return self.visual_lora_rank > 0 and (
            len(self.visual_lora_adapters) > 0 or bool(self._pending_visual_lora_state)
        )

    @property
    def visual_lora_enabled(self) -> bool:
        return bool(self._visual_lora_gate.active)

    @contextmanager
    def visual_lora_active(self, active: bool = True):
        """Strictly gate visual LoRA on/off; restores previous state in ``finally``."""
        prev = self._visual_lora_gate.active
        self._visual_lora_gate.active = bool(active) and self.has_visual_lora
        try:
            yield
        finally:
            self._visual_lora_gate.active = prev

    def visual_lora_config(self) -> dict[str, Any]:
        if self._visual_lora_module_to_key:
            modules = sorted(self._visual_lora_module_to_key.keys())
        elif self._pending_visual_lora_state:
            modules = sorted({k.rsplit(".", 1)[0] for k in self._pending_visual_lora_state})
        else:
            modules = []
        return {
            "rank": int(self.visual_lora_rank),
            "alpha": float(self.visual_lora_alpha),
            "targets": list(self.visual_lora_targets),
            "modules": modules,
        }

    def visual_lora_state_dict(self, save_dtype: torch.dtype | None = None) -> dict[str, torch.Tensor]:
        """Return canonical ``{module_path.lora_A, module_path.lora_B}`` detached CPU clones."""
        if len(self.visual_lora_adapters) > 0:
            out: dict[str, torch.Tensor] = {}
            for mod_name in sorted(self._visual_lora_module_to_key.keys()):
                adapter: VisualLoRAAdapter = self.visual_lora_adapters[self._visual_lora_module_to_key[mod_name]]
                a_t = adapter.lora_A.detach().cpu()
                b_t = adapter.lora_B.detach().cpu()
                if save_dtype is not None:
                    a_t = a_t.to(dtype=save_dtype)
                    b_t = b_t.to(dtype=save_dtype)
                out[f"{mod_name}.lora_A"] = a_t.clone()
                out[f"{mod_name}.lora_B"] = b_t.clone()
            return out
        if self._pending_visual_lora_state:
            return {
                k: (
                    v.detach().cpu().to(dtype=save_dtype).clone()
                    if save_dtype is not None
                    else v.detach().cpu().clone()
                )
                for k, v in sorted(self._pending_visual_lora_state.items())
            }
        return {}

    def load_visual_lora_state_dict(
        self,
        state: dict[str, torch.Tensor],
        *,
        alpha: float | None = None,
        strict: bool = True,
    ) -> None:
        """Copy visual LoRA tensors into attached adapters preserving device & master dtype."""
        if not state:
            return
        if len(self.visual_lora_adapters) == 0:
            self._pending_visual_lora_state = {k: v.detach().cpu() for k, v in state.items()}
            if alpha is not None:
                self.visual_lora_alpha = float(alpha)
            return
        expected_keys = {
            f"{mod}.{suffix}"
            for mod in self._visual_lora_module_to_key
            for suffix in ("lora_A", "lora_B")
        }
        actual_keys = set(state.keys())
        if strict and expected_keys != actual_keys:
            missing = sorted(expected_keys - actual_keys)
            unexpected = sorted(actual_keys - expected_keys)
            raise ValueError(f"visual_lora_state key mismatch: missing={missing[:5]}, unexpected={unexpected[:5]}")
        with torch.no_grad():
            for mod_name, safe_key in self._visual_lora_module_to_key.items():
                adapter: VisualLoRAAdapter = self.visual_lora_adapters[safe_key]
                a_key = f"{mod_name}.lora_A"
                b_key = f"{mod_name}.lora_B"
                if a_key in state:
                    src_a = state[a_key]
                    if tuple(src_a.shape) != tuple(adapter.lora_A.shape):
                        raise ValueError(
                            f"visual_lora_state shape mismatch for {a_key}: got {tuple(src_a.shape)}, "
                            f"expected {tuple(adapter.lora_A.shape)}"
                        )
                    adapter.lora_A.copy_(src_a.to(device=adapter.lora_A.device, dtype=adapter.lora_A.dtype))
                if b_key in state:
                    src_b = state[b_key]
                    if tuple(src_b.shape) != tuple(adapter.lora_B.shape):
                        raise ValueError(
                            f"visual_lora_state shape mismatch for {b_key}: got {tuple(src_b.shape)}, "
                            f"expected {tuple(adapter.lora_B.shape)}"
                        )
                    adapter.lora_B.copy_(src_b.to(device=adapter.lora_B.device, dtype=adapter.lora_B.dtype))
                if alpha is not None:
                    adapter.alpha = float(alpha)
                    adapter.scaling = adapter.alpha / float(adapter.rank)
        if alpha is not None:
            self.visual_lora_alpha = float(alpha)

    def attach_visual_lora(
        self,
        language_model: nn.Module,
        *,
        rank: int | None = None,
        alpha: float | None = None,
        targets: str | Sequence[str] | None = None,
        dtype: torch.dtype | None = None,
        trainable: bool | None = None,
        use_native_linear: bool = False,
    ) -> list[str]:
        """Wrap targeted ``nn.Linear`` modules on ``language_model`` with ``VisualGatedLoRALinear``.

        Idempotent on re-attachment and safe when one ``Lfm3VisionBridge`` is shared across multiple
        language-model instances of identical architecture. Keeps ``language_model`` parameters 100% frozen.
        """
        eff_rank = self.visual_lora_rank if rank is None else int(rank)
        if eff_rank < 0:
            raise ValueError(f"visual_lora_rank must be >= 0, got {eff_rank}")
        if eff_rank == 0 and not self._pending_visual_lora_state:
            return []
        eff_alpha = self.visual_lora_alpha if alpha is None else float(alpha)
        eff_targets = self.visual_lora_targets if targets is None else parse_visual_lora_targets(targets)
        eff_dtype = self._trainable_dtype if dtype is None else dtype
        eff_trainable = (self.trainable_mode != "frozen") if trainable is None else bool(trainable)

        self.visual_lora_rank = eff_rank
        self.visual_lora_alpha = eff_alpha
        self.visual_lora_targets = eff_targets

        pending = self._pending_visual_lora_state
        explicit_modules: list[str] | None = None
        if pending:
            explicit_modules = sorted({k.rsplit(".", 1)[0] for k in pending})
        elif self._visual_lora_module_to_key:
            explicit_modules = sorted(self._visual_lora_module_to_key.keys())

        matched: list[tuple[str, nn.Linear]] = []
        for mod_name, mod in list(language_model.named_modules()):
            if not mod_name:
                continue
            raw_linear = mod.base if isinstance(mod, VisualGatedLoRALinear) else mod
            if not isinstance(raw_linear, nn.Linear):
                continue
            if explicit_modules is not None:
                if mod_name in explicit_modules:
                    matched.append((mod_name, raw_linear))
            elif _module_matches_target(mod_name, eff_targets):
                matched.append((mod_name, raw_linear))

        if explicit_modules is not None:
            found_names = {name for name, _ in matched}
            missing = sorted(set(explicit_modules) - found_names)
            if missing:
                raise ValueError(
                    f"visual LoRA modules missing from {type(language_model).__name__}: {missing[:8]}"
                )
        elif not matched:
            raise ValueError(
                f"visual_lora_targets={list(eff_targets)} matched no nn.Linear modules on {type(language_model).__name__}"
            )

        attached_names: list[str] = []
        for mod_name, base_linear in matched:
            safe_key = _sanitize_lora_key(mod_name)
            if safe_key in self.visual_lora_adapters:
                adapter: VisualLoRAAdapter = self.visual_lora_adapters[safe_key]
                if adapter.in_features != base_linear.in_features or adapter.out_features != base_linear.out_features:
                    raise ValueError(
                        f"visual LoRA shape mismatch on {mod_name}: adapter=({adapter.in_features}, {adapter.out_features}) "
                        f"vs linear=({base_linear.in_features}, {base_linear.out_features})"
                    )
            else:
                adapter = VisualLoRAAdapter(
                    base_linear.in_features,
                    base_linear.out_features,
                    rank=eff_rank,
                    alpha=eff_alpha,
                    device=base_linear.weight.device,
                    dtype=eff_dtype,
                )
                self.visual_lora_adapters[safe_key] = adapter
                self._visual_lora_module_to_key[mod_name] = safe_key
                self._visual_lora_key_to_module[safe_key] = mod_name
            adapter.requires_grad_(eff_trainable)
            adapter.train(eff_trainable)
            wrapper = VisualGatedLoRALinear(
                base_linear,
                adapter,
                self._visual_lora_gate,
                use_native_linear=use_native_linear,
            )
            _set_submodule(language_model, mod_name, wrapper)
            attached_names.append(mod_name)

        if pending:
            self.load_visual_lora_state_dict(pending, alpha=eff_alpha, strict=True)
            self._pending_visual_lora_state = None
            for adapter in self.visual_lora_adapters.values():
                adapter.requires_grad_(eff_trainable)
                adapter.train(eff_trainable)

        self._refresh_trainable_mode_label()
        return attached_names

    @staticmethod
    def detach_visual_lora(language_model: nn.Module) -> list[str]:
        """Restore every ``VisualGatedLoRALinear`` on ``language_model`` back to its unwrapped ``nn.Linear``."""
        restored: list[str] = []
        for mod_name, mod in list(language_model.named_modules()):
            if isinstance(mod, VisualGatedLoRALinear):
                _set_submodule(language_model, mod_name, mod.base)
                restored.append(mod_name)
        return restored

    def trainable_parameters(self) -> list[nn.Parameter]:
        return [p for p in self.parameters() if p.requires_grad]

    def visual_lora_trainable_parameters(self) -> list[nn.Parameter]:
        return [p for p in self.visual_lora_adapters.parameters() if p.requires_grad]

    def projector_and_vision_trainable_parameters(self) -> list[nn.Parameter]:
        vlora_ids = {id(p) for p in self.visual_lora_adapters.parameters()}
        return [p for p in self.parameters() if p.requires_grad and id(p) not in vlora_ids]

    @classmethod
    def from_vl_pretrained(
        cls,
        vl_model_path: str | Path | None = None,
        *,
        bridge_checkpoint: str | Path | None = None,
        device: str | torch.device = "cpu",
        vision_dtype: torch.dtype = torch.bfloat16,
        projector_dtype: torch.dtype = torch.float32,
        trainable_mode: str = "projector_only",
        train_vision_top_layers: int = 0,
        visual_lora_rank: int = 0,
        visual_lora_alpha: float = DEFAULT_VISUAL_LORA_ALPHA,
        visual_lora_targets: str | Sequence[str] | None = None,
        expected_policy_sha256: str | None = None,
        strict_policy_sha: bool = False,
    ) -> "Lfm3VisionBridge":
        """Load the 138 vision tower + projector weights from an ``LFM3-VL-2B`` directory."""
        from transformers import AutoConfig
        from transformers.dynamic_module_utils import get_class_from_dynamic_module

        resolved = Path(resolve_vl_base(vl_model_path))
        config = AutoConfig.from_pretrained(str(resolved), trust_remote_code=True)
        if getattr(config, "model_type", None) != "lfm3_vl":
            raise ValueError(f"expected lfm3_vl config in {resolved}, got {getattr(config, 'model_type', None)!r}")

        vision_cls = get_class_from_dynamic_module("modeling_lfm3_vl.Lfm3VlVisionModel", str(resolved))
        projector_cls = get_class_from_dynamic_module("modeling_lfm3_vl.Lfm3VlMultiModalProjector", str(resolved))

        vision_state, projector_state = _load_vl_tensors_from_dir(resolved)
        vision_tower = vision_cls(config.vision_config)
        projector = projector_cls(config)
        vision_tower.load_state_dict(vision_state, strict=True)
        projector.load_state_dict(projector_state, strict=True)

        vision_tower.to(device=device, dtype=vision_dtype)
        projector.to(device=device, dtype=projector_dtype)

        bridge = cls(
            vision_tower=vision_tower,
            multi_modal_projector=projector,
            config=config,
            base_vl_model=str(vl_model_path or DEFAULT_VL_MODEL),
            trainable_mode=trainable_mode,
            train_vision_top_layers=train_vision_top_layers,
            projector_dtype=projector_dtype,
            visual_lora_rank=visual_lora_rank,
            visual_lora_alpha=visual_lora_alpha,
            visual_lora_targets=visual_lora_targets,
        )
        if bridge_checkpoint is not None:
            bridge.load_checkpoint(
                bridge_checkpoint,
                expected_policy_sha256=expected_policy_sha256,
                strict_policy_sha=strict_policy_sha,
            )
        return bridge

    def encode_images(
        self,
        pixel_values: torch.Tensor,
        image_grid_thw: torch.LongTensor,
    ) -> torch.Tensor:
        """Encode flattened image patches into language-space embeddings ``[num_image_tokens, text_hidden_size]``."""
        if pixel_values.ndim != 2:
            raise ValueError(f"pixel_values must have shape (num_patches, patch_dim), got {tuple(pixel_values.shape)}")
        if image_grid_thw.ndim != 2 or image_grid_thw.shape[1] != 3:
            raise ValueError(f"image_grid_thw must have shape (num_images, 3), got {tuple(image_grid_thw.shape)}")
        expected_patches = int(image_grid_thw.prod(dim=-1).sum().item())
        if pixel_values.shape[0] != expected_patches:
            raise ValueError(
                f"pixel_values patch count ({pixel_values.shape[0]}) != sum(prod(image_grid_thw)) ({expected_patches})"
            )

        vis_param = next(self.vision_tower.parameters())
        device = vis_param.device
        pv = pixel_values.to(device=device)
        grid = image_grid_thw.to(device=device, dtype=torch.long)

        if self.vision_tower_frozen:
            with torch.no_grad():
                vis_out = self.vision_tower(pv, grid_thw=grid, return_dict=True)
                vis_hidden = vis_out.last_hidden_state
        else:
            vis_out = self.vision_tower(pv, grid_thw=grid, return_dict=True)
            vis_hidden = vis_out.last_hidden_state

        proj_param = next(self.multi_modal_projector.parameters())
        autocast_active = torch.is_autocast_enabled(device.type)
        if not autocast_active and vis_hidden.dtype != proj_param.dtype:
            vis_hidden = vis_hidden.to(dtype=proj_param.dtype)
        projected = self.multi_modal_projector(vis_hidden)

        expected_tokens = sum(count_image_tokens(image_grid_thw, merge_size=self.merge_size))
        if tuple(projected.shape) != (expected_tokens, self.text_hidden_size):
            raise RuntimeError(
                f"unexpected projected shape {tuple(projected.shape)}; expected ({expected_tokens}, {self.text_hidden_size})"
            )
        return projected

    @torch.no_grad()
    def encode_image(
        self,
        raw_bytes: bytes,
        *,
        mime_type: str | None = None,
        min_pixels: int | None = None,
        max_pixels: int | None = None,
    ) -> dict[str, Any]:
        """Decode raw image bytes and project them into language-space embeddings for native serving.

        Runs ``patchify_image`` + ``vision_tower`` + ``multi_modal_projector`` under ``torch.no_grad()``
        on the bridge's device/dtype and returns a structured ``vision_embeddings`` payload consumed by
        ``serve.engine.Engine``.
        """
        if not isinstance(raw_bytes, (bytes, bytearray, memoryview)) or len(raw_bytes) == 0:
            raise ValueError("encode_image requires non-empty raw image bytes")
        pixel_values, image_grid_thw = patchify_image(
            bytes(raw_bytes),
            patch_size=self.patch_size,
            merge_size=self.merge_size,
            temporal_patch_size=self.temporal_patch_size,
            min_pixels=self.min_pixels if min_pixels is None else int(min_pixels),
            max_pixels=self.max_pixels if max_pixels is None else int(max_pixels),
        )
        embeddings = self.encode_images(pixel_values, image_grid_thw).detach()
        return {
            "kind": "vision_embeddings",
            "embeddings": embeddings,
            "vision_start_token_id": self.vision_start_token_id,
            "vision_end_token_id": self.vision_end_token_id,
            "image_token_id": self.image_token_id,
            "grid_thw": tuple(int(v) for v in image_grid_thw[0].tolist()),
            **({"mime_type": str(mime_type)} if mime_type is not None else {}),
        }

    def splice_image_embeddings(
        self,
        input_ids: torch.LongTensor,
        inputs_embeds: torch.Tensor,
        pixel_values: torch.Tensor | None,
        image_grid_thw: torch.LongTensor | None,
        image_token_id: int | None = None,
    ) -> torch.Tensor:
        """Encode images and replace ``image_token_id`` embeddings; bit-exact identity if ``pixel_values is None``."""
        if pixel_values is None:
            if image_grid_thw is not None:
                raise ValueError("image_grid_thw was provided with pixel_values=None")
            return inputs_embeds
        if image_grid_thw is None:
            raise ValueError("pixel_values was provided without image_grid_thw")
        image_features = self.encode_images(pixel_values, image_grid_thw)
        token_id = self.image_token_id if image_token_id is None else int(image_token_id)
        return splice_image_features(input_ids, inputs_embeds, image_features, image_token_id=token_id)

    def _trainable_vision_state(self, save_dtype: torch.dtype) -> dict[str, torch.Tensor]:
        if self.train_vision_top_layers <= 0:
            return {}
        out: dict[str, torch.Tensor] = {}
        for name, param in self.vision_tower.named_parameters():
            if param.requires_grad:
                out[name] = param.detach().cpu().to(dtype=save_dtype)
        return out

    def save_checkpoint(
        self,
        path: str | Path,
        *,
        target_policy_sha256: str | None = None,
        step: int = 0,
        save_dtype: torch.dtype = torch.bfloat16,
        extra_metadata: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """Save a lightweight ``vision-bridge.pt`` checkpoint (projector + optional visual LoRA) with code provenance."""
        vlora_state = self.visual_lora_state_dict(save_dtype=save_dtype)
        payload = {
            "schema": VISION_BRIDGE_SCHEMA,
            "code_provenance": code_provenance(),
            "created_at": utc_now_iso(),
            "base_vl_model": self.base_vl_model,
            "target_policy_sha256": target_policy_sha256,
            "trainable_mode": self.trainable_mode,
            "train_vision_top_layers": self.train_vision_top_layers,
            "image_token_id": self.image_token_id,
            "vision_start_token_id": self.vision_start_token_id,
            "vision_end_token_id": self.vision_end_token_id,
            "video_token_id": self.video_token_id,
            "step": int(step),
            "weight_dtype": str(save_dtype),
            "projector_state": {
                k: v.detach().cpu().to(dtype=save_dtype)
                for k, v in self.multi_modal_projector.state_dict().items()
            },
            "vision_layer_state": self._trainable_vision_state(save_dtype),
            "visual_lora_config": self.visual_lora_config(),
            "visual_lora_state": vlora_state,
            "metadata": dict(extra_metadata or {}),
        }
        _atomic_torch_save(payload, Path(path))
        return {
            k: v
            for k, v in payload.items()
            if k not in ("projector_state", "vision_layer_state", "visual_lora_state")
        }

    def load_checkpoint(
        self,
        path: str | Path,
        *,
        expected_policy_sha256: str | None = None,
        strict_policy_sha: bool = False,
    ) -> dict[str, Any]:
        """Load a ``vision-bridge.pt`` checkpoint, preserving current parameter dtypes and devices.

        Backward-compatible with existing projector-only checkpoints where ``visual_lora_state`` is absent or empty.
        """
        payload = torch.load(Path(path), map_location="cpu", weights_only=False)
        if not isinstance(payload, dict) or payload.get("schema") != VISION_BRIDGE_SCHEMA:
            raise ValueError(
                f"invalid vision-bridge checkpoint schema in {path}: "
                f"got {payload.get('schema') if isinstance(payload, dict) else type(payload).__name__!r}, "
                f"expected {VISION_BRIDGE_SCHEMA!r}"
            )
        recorded_sha = payload.get("target_policy_sha256")
        if strict_policy_sha and expected_policy_sha256 and recorded_sha != expected_policy_sha256:
            raise ValueError(
                f"vision-bridge target_policy_sha256 mismatch: checkpoint has {recorded_sha!r}, "
                f"expected {expected_policy_sha256!r}"
            )
        proj_state = payload.get("projector_state")
        if not isinstance(proj_state, dict):
            raise ValueError(f"vision-bridge checkpoint {path} is missing projector_state")

        # Preserve master-weight dtypes/devices on load (e.g. FP32 master weights on GPU/CPU).
        with torch.no_grad():
            current_params = dict(self.multi_modal_projector.named_parameters())
            current_buffers = dict(self.multi_modal_projector.named_buffers())
            expected_keys = set(current_params) | set(current_buffers)
            actual_keys = set(proj_state)
            if expected_keys != actual_keys:
                missing = sorted(expected_keys - actual_keys)
                unexpected = sorted(actual_keys - expected_keys)
                raise ValueError(
                    f"projector_state key mismatch in {path}: missing={missing}, unexpected={unexpected}"
                )
            for name, param in current_params.items():
                param.copy_(proj_state[name].to(device=param.device, dtype=param.dtype))
            for name, buf in current_buffers.items():
                buf.copy_(proj_state[name].to(device=buf.device, dtype=buf.dtype))

            vision_override = payload.get("vision_layer_state") or {}
            if vision_override:
                vis_params = dict(self.vision_tower.named_parameters())
                for name, tensor in vision_override.items():
                    if name not in vis_params:
                        raise ValueError(f"unexpected vision_layer_state key {name!r} in {path}")
                    vis_params[name].copy_(tensor.to(device=vis_params[name].device, dtype=vis_params[name].dtype))

        vlora_state = payload.get("visual_lora_state") or {}
        vlora_cfg = payload.get("visual_lora_config") or {}
        if vlora_state:
            if not isinstance(vlora_state, dict):
                raise ValueError(f"vision-bridge checkpoint {path} has malformed visual_lora_state")
            inferred_rank = None
            for k, tensor in vlora_state.items():
                if k.endswith(".lora_A") and isinstance(tensor, torch.Tensor) and tensor.ndim == 2:
                    inferred_rank = int(tensor.shape[0])
                    break
            ckpt_rank = int(vlora_cfg.get("rank") or inferred_rank or 0)
            if ckpt_rank <= 0:
                raise ValueError(f"vision-bridge checkpoint {path} has visual_lora_state with invalid rank {ckpt_rank}")
            ckpt_alpha = float(vlora_cfg.get("alpha", self.visual_lora_alpha))
            ckpt_targets = vlora_cfg.get("targets")
            self.visual_lora_rank = ckpt_rank
            self.visual_lora_alpha = ckpt_alpha
            if ckpt_targets:
                self.visual_lora_targets = parse_visual_lora_targets(ckpt_targets)
            self.load_visual_lora_state_dict(vlora_state, alpha=ckpt_alpha, strict=True)
        elif len(self.visual_lora_adapters) > 0:
            # Loading a projector-only checkpoint into a bridge with already-attached visual LoRA resets B to zero.
            with torch.no_grad():
                for adapter in self.visual_lora_adapters.values():
                    adapter.lora_B.zero_()

        return {
            k: v
            for k, v in payload.items()
            if k not in ("projector_state", "vision_layer_state", "visual_lora_state")
        }


def load_language_backbone_frozen(
    base_model_path: str | Path | None = None,
    *,
    checkpoint_path: str | Path | None = None,
    device: str | torch.device = "cpu",
    dtype: torch.dtype = torch.bfloat16,
) -> tuple[nn.Module, Any, str]:
    """Load an LFM3-1.7B base or Natlang ``checkpoint.pt`` (``backbone_state``) 100% frozen.

    Returns ``(language_model, tokenizer, target_policy_sha256)``.
    """
    resolved_base = resolve_base(str(base_model_path) if base_model_path is not None else None)

    if checkpoint_path is None:
        model, tokenizer = load_lfm3_backbone(resolved_base, dtype=dtype, device=device)
        weights_file = Path(resolved_base) / "model.safetensors"
        policy_sha = sha256_file_hex_cached(weights_file) if weights_file.is_file() else "unknown"
        return model, tokenizer, policy_sha

    ckpt = Path(checkpoint_path).expanduser()
    if not ckpt.exists():
        raise FileNotFoundError(f"target checkpoint does not exist: {ckpt}")

    if ckpt.is_dir():
        model, tokenizer = load_lfm3_backbone(str(ckpt), dtype=dtype, device=device)
        weights_file = ckpt / "model.safetensors"
        policy_sha = sha256_file_hex_cached(weights_file) if weights_file.is_file() else "unknown"
        return model, tokenizer, policy_sha

    policy_sha = sha256_file_hex_cached(ckpt)
    if ckpt.suffix == ".safetensors":
        from safetensors.torch import load_file

        state = load_file(str(ckpt), device="cpu")
        model, tokenizer = restore_backbone(resolved_base, "lfm3", state, device=device, dtype=dtype)
        return model, tokenizer, policy_sha

    raw = torch.load(ckpt, map_location="cpu", weights_only=False)
    if isinstance(raw, dict) and "backbone_state" in raw:
        backbone_state = raw["backbone_state"]
    elif isinstance(raw, dict) and "model.embed_tokens.weight" in raw:
        backbone_state = raw
    else:
        raise ValueError(
            f"checkpoint {ckpt} does not contain 'backbone_state' or LFM3 state_dict keys"
        )
    model, tokenizer = restore_backbone(resolved_base, "lfm3", backbone_state, device=device, dtype=dtype)
    return model, tokenizer, policy_sha


class Lfm3WithVisionBridge(nn.Module):
    """Compose a 100%-frozen LFM3 language backbone with an attachable ``Lfm3VisionBridge``.

    Text-only calls (``pixel_values=None``) bypass both image splicing and visual-gated LoRA completely
    so text logits remain bit-identical (``max_diff == 0.0``) to the unmodified language backbone.
    """

    def __init__(self, language_model: nn.Module, vision_bridge: Lfm3VisionBridge) -> None:
        super().__init__()
        self.language_model = language_model
        self.vision_bridge = vision_bridge
        for param in self.language_model.parameters():
            param.requires_grad_(False)
        self.language_model.eval()
        if self.vision_bridge.visual_lora_rank > 0 or self.vision_bridge._pending_visual_lora_state:
            self.vision_bridge.attach_visual_lora(
                self.language_model,
                dtype=self.vision_bridge._trainable_dtype,
                trainable=(self.vision_bridge.trainable_mode != "frozen"),
                use_native_linear=False,
            )

    def train(self, mode: bool = True) -> "Lfm3WithVisionBridge":
        super().train(mode)
        # Keep the frozen language backbone and frozen vision tower permanently in eval mode.
        self.language_model.eval()
        if self.vision_bridge.vision_tower_frozen:
            self.vision_bridge.vision_tower.eval()
        return self

    def forward(
        self,
        input_ids: torch.LongTensor | None = None,
        attention_mask: torch.Tensor | None = None,
        position_ids: torch.LongTensor | None = None,
        past_key_values: Any = None,
        inputs_embeds: torch.Tensor | None = None,
        pixel_values: torch.Tensor | None = None,
        image_grid_thw: torch.LongTensor | None = None,
        labels: torch.LongTensor | None = None,
        use_cache: bool | None = None,
        **kwargs,
    ):
        if pixel_values is None:
            if image_grid_thw is not None:
                raise ValueError("image_grid_thw was provided with pixel_values=None")
            with self.vision_bridge.visual_lora_active(False):
                return self.language_model(
                    input_ids=input_ids,
                    attention_mask=attention_mask,
                    position_ids=position_ids,
                    past_key_values=past_key_values,
                    inputs_embeds=inputs_embeds,
                    labels=labels,
                    use_cache=use_cache,
                    **kwargs,
                )

        if input_ids is None:
            raise ValueError("input_ids must be provided when pixel_values is not None")
        if inputs_embeds is None:
            inputs_embeds = self.language_model.get_input_embeddings()(input_ids)
        spliced = self.vision_bridge.splice_image_embeddings(
            input_ids=input_ids,
            inputs_embeds=inputs_embeds,
            pixel_values=pixel_values,
            image_grid_thw=image_grid_thw,
        )
        with self.vision_bridge.visual_lora_active(True):
            return self.language_model(
                attention_mask=attention_mask,
                position_ids=position_ids,
                past_key_values=past_key_values,
                inputs_embeds=spliced,
                labels=labels,
                use_cache=use_cache,
                **kwargs,
            )

    @torch.no_grad()
    def generate(
        self,
        input_ids: torch.LongTensor,
        *,
        pixel_values: torch.Tensor | None = None,
        image_grid_thw: torch.LongTensor | None = None,
        attention_mask: torch.Tensor | None = None,
        **generate_kwargs,
    ):
        if pixel_values is None:
            if image_grid_thw is not None:
                raise ValueError("image_grid_thw was provided with pixel_values=None")
            with self.vision_bridge.visual_lora_active(False):
                return self.language_model.generate(
                    input_ids=input_ids,
                    attention_mask=attention_mask,
                    **generate_kwargs,
                )
        inputs_embeds = self.language_model.get_input_embeddings()(input_ids)
        spliced = self.vision_bridge.splice_image_embeddings(
            input_ids=input_ids,
            inputs_embeds=inputs_embeds,
            pixel_values=pixel_values,
            image_grid_thw=image_grid_thw,
        )
        # Keep visual LoRA active across BOTH the visual prefill AND all autoregressive decode steps;
        # `visual_lora_active` guarantees restoration in its `finally` block.
        with self.vision_bridge.visual_lora_active(True):
            return self.language_model.generate(
                inputs_embeds=spliced,
                attention_mask=attention_mask,
                **generate_kwargs,
            )
