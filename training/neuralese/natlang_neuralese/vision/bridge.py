"""Projector-only Vision Bridge attaching LFM3-VL-2B's vision encoder onto frozen LFM3-1.7B backbones.

Design guarantees:
- Zero torchvision dependency: ``smart_resize`` and ``patchify_image`` are pure PyTorch, matching
  ``Lfm3VlImageProcessor`` (patch=16, merge=2, temporal=2, mean=std=0.5, rescale=1/255).
- Zero text-only regression: when ``pixel_values is None``, ``splice_image_embeddings`` returns
  ``inputs_embeds`` unchanged (identity) and ``Lfm3WithVisionBridge`` executes the frozen language
  backbone unmodified (bit-exact ``max_diff == 0.0``).
- Vision special tokens (125009, 125010, 125029, 125030) sit strictly below Natlang's Neuralese
  row block (``FIRST_UNUSED_ROW = 125033``).
- Lightweight ``vision-bridge.pt`` (~50 MB in BF16) stores projector weights (plus optional unfrozen
  vision layers) with ``common.code_provenance`` commit/dirty metadata and ``target_policy_sha256``.
"""
from __future__ import annotations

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


class Lfm3VisionBridge(nn.Module):
    """Attachable LFM3-VL vision encoder (164M) + multimodal projector (25M) bridge."""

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
    ) -> None:
        super().__init__()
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
        self.trainable_mode = "frozen"
        self.train_vision_top_layers = 0
        self.configure_trainable(
            trainable_mode=trainable_mode,
            train_vision_top_layers=train_vision_top_layers,
            trainable_dtype=projector_dtype,
        )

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
        for param in self.vision_tower.parameters():
            param.requires_grad_(False)
        self.vision_tower.eval()

        if trainable_mode == "frozen":
            for param in self.multi_modal_projector.parameters():
                param.requires_grad_(False)
            self.multi_modal_projector.eval()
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

    @property
    def vision_tower_frozen(self) -> bool:
        return not any(p.requires_grad for p in self.vision_tower.parameters())

    def trainable_parameters(self) -> list[nn.Parameter]:
        return [p for p in self.parameters() if p.requires_grad]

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
        """Save a lightweight projector-only ``vision-bridge.pt`` checkpoint with code provenance."""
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
            "metadata": dict(extra_metadata or {}),
        }
        _atomic_torch_save(payload, Path(path))
        return {k: v for k, v in payload.items() if k not in ("projector_state", "vision_layer_state")}

    def load_checkpoint(
        self,
        path: str | Path,
        *,
        expected_policy_sha256: str | None = None,
        strict_policy_sha: bool = False,
    ) -> dict[str, Any]:
        """Load a ``vision-bridge.pt`` checkpoint, preserving current parameter dtypes and devices."""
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

        return {k: v for k, v in payload.items() if k not in ("projector_state", "vision_layer_state")}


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

    Text-only calls (``pixel_values=None``) bypass the bridge completely so text logits are bit-identical
    to the unmodified language backbone.
    """

    def __init__(self, language_model: nn.Module, vision_bridge: Lfm3VisionBridge) -> None:
        super().__init__()
        self.language_model = language_model
        self.vision_bridge = vision_bridge
        for param in self.language_model.parameters():
            param.requires_grad_(False)
        self.language_model.eval()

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
        return self.language_model.generate(
            inputs_embeds=spliced,
            attention_mask=attention_mask,
            **generate_kwargs,
        )
